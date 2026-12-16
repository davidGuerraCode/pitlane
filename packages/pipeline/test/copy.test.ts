import { mkdtemp, readFile, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createStory } from "../src/clips.ts";
import { copyMarkdown, writeFinalTexts } from "../src/copy.ts";
import type { Copy } from "../src/schemas.ts";
import { createProject, initWorkspace } from "../src/workspace.ts";

const COPY: Copy = {
  instagram: { caption: "Subida al puerto al amanecer", hashtags: ["moto", "navacerrada"] },
  tiktok: { caption: "4 °C y niebla", hashtags: ["motoviaje"] },
  youtube: { title: "Navacerrada en moto", description: "La subida completa.", tags: ["moto", "sierra"] },
};

describe("copyMarkdown", () => {
  it("has one section per network, hashtags as #tags, and #Shorts for YouTube", () => {
    const md = copyMarkdown(COPY);
    expect(md.match(/^## (.+)$/gm)).toEqual(["## Instagram Reels", "## TikTok", "## YouTube Shorts"]);
    expect(md).toContain("#moto #navacerrada");
    expect(md).toContain("La subida completa. #Shorts");
  });

  it("does not add #Shorts twice", () => {
    const md = copyMarkdown({ ...COPY, youtube: { ...COPY.youtube, description: "Ya lo tiene #Shorts" } });
    expect(md.match(/#Shorts/g)).toHaveLength(1);
  });
});

async function rendered() {
  const root = await mkdtemp(join(tmpdir(), "pitlane-copy-"));
  await initWorkspace(root);
  const dir = await createProject(root, { title: "Ruta", preset: "rodada-con-musica", date: "2026-12-15" });
  return { root, dir, final: join(dir, "05_final"), work: join(dir, "02_work") };
}

describe("writeFinalTexts", () => {
  it("rewrites copy.md after an edit without touching the rendered video", async () => {
    const p = await rendered();
    const video = join(p.final, "ruta.mp4");
    await writeFile(video, "video");
    const before = (await stat(video)).mtimeMs;
    await writeFile(join(p.work, "copy.json"), JSON.stringify(COPY));
    await writeFinalTexts(p.dir);
    const edited = { ...COPY, tiktok: { caption: "Nuevo texto", hashtags: [] } };
    await writeFile(join(p.work, "copy.json"), JSON.stringify(edited));
    expect(await writeFinalTexts(p.dir)).toEqual([join(p.final, "copy.md")]);
    expect(await readFile(join(p.final, "copy.md"), "utf8")).toContain("Nuevo texto");
    expect((await stat(video)).mtimeMs).toBe(before);
  });

  it("writes nothing before the final render exists", async () => {
    const p = await rendered();
    await writeFile(join(p.work, "copy.json"), JSON.stringify(COPY));
    expect(await writeFinalTexts(p.dir)).toEqual([]);
  });

  it("writes historia.md for a historia reel from its parent's story", async () => {
    const p = await rendered();
    await writeFile(join(p.dir, "01_raw", "ride.mp4"), "raw");
    const beat = (role: string, start: number) => ({
      role,
      start,
      end: start + 6,
      onScreenText: role,
      narration: null,
    });
    const story = {
      title: "La subida",
      logline: "Del valle",
      beats: [beat("gancho", 0), beat("climax", 10), beat("cierre", 20)],
      approved: true,
    };
    await writeFile(join(p.work, "story.json"), JSON.stringify(story));
    const { created } = await createStory(p.root, p.dir);
    await writeFile(join(created!, "05_final", "historia.mp4"), "video");
    expect(await writeFinalTexts(created!)).toEqual([join(created!, "05_final", "historia.md")]);
    expect(await readFile(join(created!, "05_final", "historia.md"), "utf8")).toMatch(/^# La subida/);
  });
});
