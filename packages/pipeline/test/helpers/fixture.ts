import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createProject, importRaw, initWorkspace } from "../../src/workspace.ts";

const SCRIPT = resolve(import.meta.dirname, "../../../../scripts/make-fixture.sh");
const CACHE = join(tmpdir(), "pitlane-fixture");

/** Generated once per machine (say + ffmpeg); ~11 s Spanish talking-head clip. */
export function fixtureClip(): string {
  const out = join(CACHE, "talk.mp4");
  if (!existsSync(out)) {
    mkdirSync(CACHE, { recursive: true });
    execFileSync(SCRIPT, [out]);
  }
  return out;
}

/** Fresh workspace + project with the fixture imported into 01_raw. */
export async function fixtureProject(title = "Ruta Ejemplo"): Promise<{ root: string; dir: string }> {
  const root = await mkdtemp(join(tmpdir(), "pitlane-fx-"));
  await initWorkspace(root);
  const dir = await createProject(root, { title, date: "2026-12-09" });
  await importRaw(dir, fixtureClip(), "copy");
  return { root, dir };
}

/** Fresh workspace + empty project (no clip, no media tools needed). */
export async function emptyProject(title = "Ruta Ejemplo"): Promise<{ root: string; dir: string }> {
  const root = await mkdtemp(join(tmpdir(), "pitlane-p-"));
  await initWorkspace(root);
  return { root, dir: await createProject(root, { title, date: "2026-12-09" }) };
}
