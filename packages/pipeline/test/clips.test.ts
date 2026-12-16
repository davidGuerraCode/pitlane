import { mkdtemp, readFile, readlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { describe, expect, it } from "vitest";
import { createClips, createStory, parentOf } from "../src/clips.ts";
import type { Highlights, Story } from "../src/schemas.ts";
import { readState, updateState } from "../src/state.ts";
import { createProject, initWorkspace } from "../src/workspace.ts";

async function parent(preset: "reel-hablado" | "rodada-con-musica" = "rodada-con-musica") {
  const root = await mkdtemp(join(tmpdir(), "pitlane-clips-"));
  await initWorkspace(root);
  const dir = await createProject(root, { title: "Rodada Navacerrada", preset, date: "2026-12-15" });
  await writeFile(join(dir, "01_raw", "ride.mp4"), "raw");
  await updateState(dir, (s) => ({ ...s, wind: "high", musicBalanceDb: -3 }));
  const work = join(dir, "02_work");
  const write = (f: string, o: unknown) => writeFile(join(work, f), JSON.stringify(o));
  return { root, dir, id: basename(dir), write };
}

const pick = (n: number, start: number): Highlights["picks"][number] => ({
  candidateId: `c${n}`,
  start,
  end: start + 30,
  hook: `Gancho ${n}`,
  title: `Clip ${n}`,
});
const approved = (picks: Highlights["picks"]): Highlights => ({ picks, approved: true });

describe("createClips", () => {
  it("makes one project per approved pick, linked to the parent's video", async () => {
    const p = await parent();
    await p.write("highlights.json", approved([pick(1, 60), pick(2, 400), pick(3, 900)]));
    const { created, existing } = await createClips(p.root, p.dir);
    expect(created.map((d) => basename(d))).toEqual([1, 2, 3].map((n) => `${p.id}-clip-${n}`));
    expect(existing).toEqual([]);
    const clip2 = created[1]!;
    const st = await readState(clip2);
    expect(st.clip).toEqual({
      parentId: p.id,
      kind: "momento",
      ranges: [{ start: 400, end: 430 }],
      hook: "Gancho 2",
      title: "Clip 2",
    });
    expect(st).toMatchObject({ title: "Clip 2", preset: "rodada-con-musica", wind: "high", musicBalanceDb: -3 });
    expect(await readlink(join(clip2, "01_raw", "ride.mp4"))).toBe(join(p.dir, "01_raw", "ride.mp4"));
    expect(await parentOf(clip2)).toBe(p.dir);
    expect(await parentOf(p.dir)).toBeNull();
  });

  it("never duplicates a clip, leaves edited clips alone, and makes clips for new picks", async () => {
    const p = await parent();
    await p.write("highlights.json", approved([pick(1, 60), pick(2, 400), pick(3, 900)]));
    const first = await createClips(p.root, p.dir);
    const edits = join(first.created[1]!, "02_work", "edits.json");
    await writeFile(edits, '{"removed":[{"start":410,"end":412}]}');
    // Same picks again: nothing new.
    expect((await createClips(p.root, p.dir)).created).toEqual([]);
    // The user drops pick 1 and Claude adds a new moment: the kept pick maps to its clip, the new one gets a clip.
    await p.write("highlights.json", approved([pick(2, 400), pick(3, 900), pick(4, 1100)]));
    const again = await createClips(p.root, p.dir);
    expect(again.existing).toEqual([first.created[1], first.created[2]]);
    expect(again.created).toHaveLength(1);
    expect(again.created[0]!.endsWith("-clip-4")).toBe(true);
    expect((await readState(again.created[0]!)).clip?.ranges).toEqual([{ start: 1100, end: 1130 }]);
    expect(await readFile(edits, "utf8")).toBe('{"removed":[{"start":410,"end":412}]}');
  });

  it("asks for approval before creating clips", async () => {
    const p = await parent();
    await p.write("highlights.json", { picks: [pick(1, 60)], approved: false });
    await expect(createClips(p.root, p.dir)).rejects.toThrow("aprueba los momentos antes de crear clips");
  });
});

describe("createStory", () => {
  const story = (approvedStory: boolean): Story => ({
    title: "La subida",
    logline: "De la gasolinera al puerto",
    beats: [
      { role: "gancho", start: 10, end: 14, onScreenText: "1.860 m", narration: null },
      { role: "inicio", start: 60, end: 70, onScreenText: "Salida", narration: "Arrancamos temprano" },
      { role: "climax", start: 400, end: 415, onScreenText: "La curva", narration: null },
      { role: "cierre", start: 900, end: 910, onScreenText: "", narration: null },
    ],
    approved: approvedStory,
  });

  it("makes one historia project whose ranges are the beats", async () => {
    const p = await parent();
    await p.write("story.json", story(true));
    const { created } = await createStory(p.root, p.dir);
    expect(basename(created!)).toBe(`${p.id}-historia`);
    expect((await readState(created!)).clip).toEqual({
      parentId: p.id,
      kind: "historia",
      ranges: [
        { start: 10, end: 14 },
        { start: 60, end: 70 },
        { start: 400, end: 415 },
        { start: 900, end: 910 },
      ],
      hook: "1.860 m",
      title: "La subida",
    });
    expect(await createStory(p.root, p.dir)).toEqual({ created: null, existing: created });
  });

  it("asks for approval first, and refuses a clip (its story is applied in place)", async () => {
    const p = await parent();
    await p.write("story.json", story(false));
    await expect(createStory(p.root, p.dir)).rejects.toThrow("aprueba la historia");
    await p.write("highlights.json", approved([pick(1, 60)]));
    const [clip] = (await createClips(p.root, p.dir)).created;
    await writeFile(join(clip!, "02_work", "story.json"), JSON.stringify(story(true)));
    await expect(createStory(p.root, clip!)).rejects.toThrow("aplica la historia a este clip");
  });
});
