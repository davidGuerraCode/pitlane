import { readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { updateState } from "@pitlane/pipeline";
import { describe, expect, it } from "vitest";
import { setup } from "./agent-setup.ts";

/** The fake pipeline's media is 10 s long; story tests need a minute of footage. */
async function minuteLong(s: { project: string }) {
  const file = join(s.project, "02_work", "media.json");
  await writeFile(file, JSON.stringify({ ...JSON.parse(await readFile(file, "utf8")), durationSec: 60 }));
}

const beat = (role: string, start: number, end: number) => ({ role, start, end, onScreenText: "t", narration: null });
const STORY = {
  title: "La subida",
  logline: "Del valle al puerto",
  beats: [beat("gancho", 5, 12), beat("desarrollo", 30, 40), beat("cierre", 50, 58)],
  approved: false,
};

async function withStory(script: object = {}) {
  const s = await setup(script);
  await minuteLong(s);
  const storyFile = join(s.project, "02_work", "story.json");
  const editsFile = join(s.project, "02_work", "edits.json");
  return { ...s, storyFile, editsFile };
}

describe("story task", () => {
  it("rejects an out-of-order story and keeps the previous one", async () => {
    const s = await withStory();
    await writeFile(s.storyFile, JSON.stringify(STORY));
    const bad = { ...STORY, beats: [beat("gancho", 30, 40), beat("desarrollo", 5, 12), beat("cierre", 50, 58)] };
    await s.setScript({ writes: [{ path: `projects/${s.id}/02_work/story.json`, content: JSON.stringify(bad) }] });
    const card = (await s.agents.task(s.id, "story"))!;
    expect(card.run).toBe("failed");
    expect(card.error).toMatch("los momentos deben ir en el orden del video");
    expect(JSON.parse(await readFile(s.storyFile, "utf8"))).toEqual(STORY);
  });

  it("does not run Claude on a video too short for a story", async () => {
    const s = await setup({});
    const res = await s.json(`/api/projects/${s.id}/story/suggest`, "POST", {});
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: string }).error).toMatch("el video es demasiado corto para una historia");
    await expect(s.argv()).rejects.toThrow(); // claude never started
  });
});

describe("story on a new clip", () => {
  it("can be suggested before the clip is processed: its footage is its ranges", async () => {
    const s = await setup({});
    await rm(join(s.project, "02_work", "media.json"));
    await updateState(s.project, (st) => ({
      ...st,
      clip: { parentId: "x", kind: "momento", ranges: [{ start: 100, end: 130 }], hook: "h", title: "t" },
    }));
    const beats = [beat("gancho", 101, 106), beat("desarrollo", 110, 118), beat("cierre", 122, 129)];
    await s.setScript({
      writes: [{ path: `projects/${s.id}/02_work/story.json`, content: JSON.stringify({ ...STORY, beats }) }],
    });
    expect((await s.json(`/api/projects/${s.id}/story/suggest`, "POST", {})).status).toBe(202);
    const card = await s.agents.task(s.id, "story");
    expect(card?.error ?? null).toBeNull();
  });
});

describe("applying a story", () => {
  it("records the beats as the reel's ranges and Quitar historia removes them, keeping the user's cuts", async () => {
    const s = await withStory();
    await writeFile(s.editsFile, JSON.stringify({ removed: [{ start: 1, end: 2 }], restored: [], captionText: [] }));
    await writeFile(s.storyFile, JSON.stringify({ ...STORY, approved: true }));
    expect((await s.json(`/api/projects/${s.id}/story/apply`, "POST", {})).status).toBe(202);
    await s.jobs.idle(s.id);
    const edits = JSON.parse(await readFile(s.editsFile, "utf8"));
    expect(edits.storyRanges).toEqual(STORY.beats.map((b) => ({ start: b.start, end: b.end })));
    expect(edits.removed).toEqual([{ start: 1, end: 2 }]); // the user's own cuts survive

    expect(
      (
        await s.req(`/api/projects/${s.id}/story/apply`, {
          method: "DELETE",
          headers: { origin: "http://127.0.0.1:4310" },
        })
      ).status,
    ).toBe(202);
    await s.jobs.idle(s.id);
    const after = JSON.parse(await readFile(s.editsFile, "utf8"));
    expect(after.storyRanges).toBeNull();
    expect(after.removed).toEqual([{ start: 1, end: 2 }]);
  });

  it("needs an approved story", async () => {
    const s = await withStory();
    await writeFile(s.storyFile, JSON.stringify(STORY));
    const res = await s.json(`/api/projects/${s.id}/story/apply`, "POST", {});
    expect(res.status).toBe(409);
  });

  it("does not make a historia reel from a clip", async () => {
    const s = await withStory();
    await writeFile(s.storyFile, JSON.stringify({ ...STORY, approved: true }));
    await updateState(s.project, (st) => ({
      ...st,
      clip: { parentId: "x", kind: "momento", ranges: [{ start: 0, end: 60 }], hook: "h", title: "t" },
    }));
    const res = await s.json(`/api/projects/${s.id}/story/clip`, "POST", {});
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: string }).error).toMatch("aplica la historia a este clip");
  });
});
