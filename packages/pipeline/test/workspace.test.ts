import { access, lstat, mkdtemp, readFile, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { sourceFile } from "../src/io.ts";
import { ProjectStateSchema, STAGE_NAMES } from "../src/schemas.ts";
import { createProject, importRaw, initWorkspace, projectPaths } from "../src/workspace.ts";

async function tmpWorkspace() {
  const root = await mkdtemp(join(tmpdir(), "pitlane-ws-"));
  await initWorkspace(root);
  return root;
}

describe("createProject", () => {
  it("creates dated slug folder with all subfolders and pending state", async () => {
    const root = await tmpWorkspace();
    const dir = await createProject(root, { title: "Ruta Ejemplo", date: "2026-12-09" });
    expect(dir).toBe(join(root, "projects", "2026-12-09-ruta-ejemplo"));
    for (const sub of ["00_idea", "01_raw", "02_work", "03_assets", "04_review", "05_final", "logs"]) {
      await expect(access(join(dir, sub))).resolves.toBeUndefined();
    }
    const state = ProjectStateSchema.parse(parse(await readFile(join(dir, "project.yaml"), "utf8")));
    expect(state.title).toBe("Ruta Ejemplo");
    expect(state.preset).toBe("reel-hablado");
    expect(Object.keys(state.stages)).toEqual([...STAGE_NAMES]);
    expect(Object.values(state.stages).every((s) => s.status === "pending")).toBe(true);
    expect(state.review).toBeNull();
  });

  it("strips accents in the slug", async () => {
    const root = await tmpWorkspace();
    const dir = await createProject(root, { title: "Subida al Puerto de Navacerrada ¡Épica!", date: "2026-12-09" });
    expect(dir.endsWith("2026-12-09-subida-al-puerto-de-navacerrada-epica")).toBe(true);
  });

  it("suffixes -2 when the same title is created twice", async () => {
    const root = await tmpWorkspace();
    await createProject(root, { title: "Ruta Ejemplo", date: "2026-12-09" });
    const second = await createProject(root, { title: "Ruta Ejemplo", date: "2026-12-09" });
    expect(second.endsWith("2026-12-09-ruta-ejemplo-2")).toBe(true);
  });
});

describe("importRaw", () => {
  it("copies into 01_raw as read-only", async () => {
    const root = await tmpWorkspace();
    const dir = await createProject(root, { title: "x", date: "2026-12-09" });
    const src = join(root, "clip.mp4");
    await writeFile(src, "data");
    const dest = await importRaw(dir, src, "copy");
    expect(dest).toBe(join(projectPaths(dir).raw, "clip.mp4"));
    expect((await stat(dest)).mode & 0o777).toBe(0o444);
  });

  it("links into 01_raw as a symlink", async () => {
    const root = await tmpWorkspace();
    const dir = await createProject(root, { title: "x", date: "2026-12-09" });
    const src = join(root, "clip.mp4");
    await writeFile(src, "data");
    const dest = await importRaw(dir, src, "link");
    expect((await lstat(dest)).isSymbolicLink()).toBe(true);
  });
});

describe("initWorkspace", () => {
  it("does not overwrite a user-edited brand.yaml", async () => {
    const root = await tmpWorkspace();
    const brandFile = join(root, "brand-kit", "brand.yaml");
    await writeFile(brandFile, "name: mine\n");
    await initWorkspace(root);
    expect(await readFile(brandFile, "utf8")).toBe("name: mine\n");
  });

  it("creates every brand-kit folder", async () => {
    const root = await tmpWorkspace();
    for (const sub of ["luts", "fonts", "caption-styles", "music", "sfx", "overlays", "intro-outro"]) {
      await expect(access(join(root, "brand-kit", sub))).resolves.toBeUndefined();
    }
    await expect(access(join(root, "brand-kit", "caption-styles", "default.json"))).resolves.toBeUndefined();
  });
});

describe("projectPaths", () => {
  it("resolves workspace root and brand kit from a project dir", () => {
    const p = projectPaths("/ws/projects/2026-12-09-x");
    expect(p.workspaceRoot).toBe("/ws");
    expect(p.brandKit).toBe("/ws/brand-kit");
    expect(p.stateFile).toBe("/ws/projects/2026-12-09-x/project.yaml");
    expect(p.work).toBe("/ws/projects/2026-12-09-x/02_work");
  });
});

describe("initWorkspace agent context", () => {
  it("gives Claude Code the workspace rules and the Pitlane skills, without clobbering user edits", async () => {
    const root = await mkdtemp(join(tmpdir(), "pitlane-ws-agent-"));
    await initWorkspace(root);
    expect(await readFile(join(root, "CLAUDE.md"), "utf8")).toMatch(/02_work\/edits\.json/);
    await expect(access(join(root, ".claude", "skills", "edits", "SKILL.md"))).resolves.toBeUndefined();
    await writeFile(join(root, "CLAUDE.md"), "mis reglas");
    await initWorkspace(root);
    expect(await readFile(join(root, "CLAUDE.md"), "utf8")).toBe("mis reglas");
  });
});

describe("a project with only an idea", () => {
  it("tells the user to import a clip instead of failing with a path error", async () => {
    const dir = await mkdtemp(join(tmpdir(), "pitlane-raw-"));
    await expect(sourceFile(dir)).rejects.toThrow("importa un clip para procesar");
  });
});
