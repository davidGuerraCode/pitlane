import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { setup } from "./agent-setup.ts";

const ideaPath = (s: { project: string }, f: string) => join(s.project, "00_idea", f);

describe("idea files", () => {
  it("saves the brief and reads all three back", async () => {
    const s = await setup({});
    const put = await s.json(`/api/projects/${s.id}/idea/brief`, "PUT", { markdown: "Subida al puerto al amanecer" });
    expect(put.status).toBe(200);
    const idea = await (await s.req(`/api/projects/${s.id}/idea`)).json();
    expect(idea).toEqual({ brief: "Subida al puerto al amanecer", guion: null, shotlist: null });
  });

  it("only writes the three idea files", async () => {
    const s = await setup({});
    expect((await s.json(`/api/projects/${s.id}/idea/..%2Fproject`, "PUT", { markdown: "x" })).status).toBe(404);
    expect((await s.json(`/api/projects/${s.id}/idea/notas`, "PUT", { markdown: "x" })).status).toBe(404);
  });

  it("asks for the idea before writing a script", async () => {
    const s = await setup({});
    const res = await s.json(`/api/projects/${s.id}/idea/script`, "POST", {});
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: string }).error).toMatch(/idea/);
  });
});

describe("script task", () => {
  it("lets Claude write only the script, and Deshacer brings the previous one back", async () => {
    const s = await setup({});
    await writeFile(ideaPath(s, "brief.md"), "Subida al puerto");
    await writeFile(ideaPath(s, "guion.md"), "guion v1");
    await s.setScript({ writes: [{ path: `projects/${s.id}/00_idea/guion.md`, content: "guion v2" }] });
    const card = (await s.agents.task(s.id, "idea-script"))!;
    expect(card.changed).toEqual(["00_idea/guion.md"]);
    expect(card.run).toBe("none");
    const argv = (await s.argv()).at(-1)!;
    const writable = argv[argv.indexOf("--allowedTools") + 1]!.split(",").filter((t) => /^(Edit|Write)\(/.test(t));
    expect(writable.sort()).toEqual([
      `Edit(projects/${s.id}/00_idea/guion.md)`,
      `Write(projects/${s.id}/00_idea/guion.md)`,
    ]);
    await s.json(`/api/projects/${s.id}/cards/${card.id}/undo`, "POST", {});
    expect(await readFile(ideaPath(s, "guion.md"), "utf8")).toBe("guion v1");
  });

  it("writes the shot list from the script", async () => {
    const s = await setup({});
    await writeFile(ideaPath(s, "guion.md"), "guion");
    await s.setScript({ writes: [{ path: `projects/${s.id}/00_idea/shotlist.md`, content: "| toma |" }] });
    const card = (await s.agents.task(s.id, "idea-shotlist"))!;
    expect(card.changed).toEqual(["00_idea/shotlist.md"]);
  });
});
