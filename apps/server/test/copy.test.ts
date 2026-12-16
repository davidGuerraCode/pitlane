import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { setup } from "./agent-setup.ts";

const COPY = {
  instagram: { caption: "Subida al puerto", hashtags: ["moto"] },
  tiktok: { caption: "Niebla", hashtags: ["moto"] },
  youtube: { title: "Navacerrada en moto", description: "La subida.", tags: [] },
};

describe("copy", () => {
  it("rejects Claude's copy with too many hashtags and keeps none", async () => {
    const s = await setup({});
    const bad = { ...COPY, instagram: { caption: "x", hashtags: Array.from({ length: 31 }, (_, i) => `t${i}`) } };
    await s.setScript({ writes: [{ path: `projects/${s.id}/02_work/copy.json`, content: JSON.stringify(bad) }] });
    const card = (await s.agents.task(s.id, "copy"))!;
    expect(card.run).toBe("failed");
    expect(card.error).toMatch(/instagram\.hashtags.*30/);
    await expect(readFile(join(s.project, "02_work", "copy.json"), "utf8")).rejects.toThrow();
  });

  it("updates copy.md next to an already rendered reel when Claude writes the copy", async () => {
    const s = await setup({});
    await writeFile(join(s.project, "05_final", "ruta.mp4"), "video");
    await s.setScript({ writes: [{ path: `projects/${s.id}/02_work/copy.json`, content: JSON.stringify(COPY) }] });
    expect((await s.agents.task(s.id, "copy"))!.run).toBe("none");
    expect(await readFile(join(s.project, "05_final", "copy.md"), "utf8")).toContain("Subida al puerto");
  });

  it("saves the user's edit, refusing a YouTube title over 100 characters", async () => {
    const s = await setup({});
    const long = { ...COPY, youtube: { ...COPY.youtube, title: "x".repeat(101) } };
    expect((await s.json(`/api/projects/${s.id}/copy`, "PUT", long)).status).toBe(400);
    expect((await s.json(`/api/projects/${s.id}/copy`, "PUT", COPY)).status).toBe(200);
    expect(await (await s.req(`/api/projects/${s.id}/copy`)).json()).toEqual(COPY);
  });
});
