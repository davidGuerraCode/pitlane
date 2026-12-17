import { copyFile, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { readState, updateState } from "./state.ts";
import { projectPaths } from "./workspace.ts";

/** project.yaml fields a user or the agent can change; stage state is never snapshotted. */
const SETTINGS = ["preset", "language", "wind", "musicBalanceDb", "music"] as const;
/**
 * The 02_work files a user or the agent edits. Stage outputs (transcript, cuts, captions…) are not snapshotted:
 * they are regenerated from these decisions, and rolling them back mid-run would delete fresh work.
 */
const EDITABLE = ["edits.json", "highlights.json", "story.json", "copy.json"];
/** 00_idea files (brief, script, shot list) the user and the agent write, kept under IDEA_DIR. */
const IDEA = ["brief.md", "guion.md", "shotlist.md"];
const IDEA_DIR = "_idea";
const SETTINGS_FILE = "_settings.json";
/** Brand Kit files (relative to brand-kit/) captured by snapshots that ask for them, under BRAND_DIR. */
const BRAND_DIR = "_brand";

async function brandFiles(kit: string): Promise<string[]> {
  const styles = await readdir(join(kit, "caption-styles")).catch(() => [] as string[]);
  return ["brand.yaml", ...styles.filter((f) => f.endsWith(".json")).map((f) => `caption-styles/${f}`)];
}
const readOrNull = (f: string) => readFile(f, "utf8").catch(() => null);
const ID = /^[0-9TZ-]+-[\w-]+$/;

const historyDir = (projectDir: string) => join(projectPaths(projectDir).work, "history");

async function decisionFiles(work: string): Promise<string[]> {
  const names = await readdir(work).catch(() => [] as string[]);
  return EDITABLE.filter((f) => names.includes(f));
}

async function ideaFiles(ideaDir: string): Promise<string[]> {
  const names = await readdir(ideaDir).catch(() => [] as string[]);
  return IDEA.filter((f) => names.includes(f));
}

async function settingsOf(projectDir: string): Promise<Record<string, unknown>> {
  const st = await readState(projectDir);
  return Object.fromEntries(SETTINGS.map((k) => [k, st[k]]));
}

function snapshotPath(projectDir: string, id: string): string {
  if (!ID.test(id)) throw new Error(`unknown snapshot: ${id}`);
  return join(historyDir(projectDir), id);
}

/**
 * Copy the editable decisions (edits.json) and settings, plus — with `brandKit` — the Brand Kit's
 * brand.yaml and caption styles (an agent turn may change those). Returns the snapshot id.
 */
export async function snapshot(projectDir: string, label: string, opts: { brandKit?: string } = {}): Promise<string> {
  const work = projectPaths(projectDir).work;
  const id = `${new Date().toISOString().replace(/[:.]/g, "-")}-${label.replace(/[^\w-]/g, "_")}`;
  const dir = snapshotPath(projectDir, id);
  await mkdir(dir, { recursive: true });
  for (const f of await decisionFiles(work)) await copyFile(join(work, f), join(dir, f));
  const idea = projectPaths(projectDir).idea;
  await mkdir(join(dir, IDEA_DIR));
  for (const f of await ideaFiles(idea)) await copyFile(join(idea, f), join(dir, IDEA_DIR, f));
  await writeFile(join(dir, SETTINGS_FILE), JSON.stringify(await settingsOf(projectDir)));
  if (opts.brandKit) {
    const files: Record<string, string | null> = {};
    for (const f of await brandFiles(opts.brandKit)) files[f] = await readOrNull(join(opts.brandKit, f));
    await mkdir(join(dir, BRAND_DIR));
    await writeFile(join(dir, BRAND_DIR, "files.json"), JSON.stringify({ kit: opts.brandKit, files }));
  }
  return id;
}

/** Decision files and settings that differ from the snapshot, e.g. ["edits.json", "project.yaml#wind"]. */
export async function diff(projectDir: string, id: string): Promise<string[]> {
  const dir = snapshotPath(projectDir, id);
  const work = projectPaths(projectDir).work;
  const before = (await readdir(dir)).filter((f) => EDITABLE.includes(f));
  const now = await decisionFiles(work);
  const changed: string[] = [];
  for (const f of new Set([...before, ...now])) {
    const a = before.includes(f) ? await readFile(join(dir, f), "utf8") : null;
    const b = now.includes(f) ? await readFile(join(work, f), "utf8") : null;
    if (a !== b) changed.push(f);
  }
  const idea = projectPaths(projectDir).idea;
  const ideaBefore = await ideaFiles(join(dir, IDEA_DIR));
  for (const f of new Set([...ideaBefore, ...(await ideaFiles(idea))])) {
    if ((await readOrNull(join(dir, IDEA_DIR, f))) !== (await readOrNull(join(idea, f)))) changed.push(`00_idea/${f}`);
  }
  const saved = JSON.parse(await readFile(join(dir, SETTINGS_FILE), "utf8")) as Record<string, unknown>;
  const current = await settingsOf(projectDir);
  for (const k of SETTINGS) {
    if (JSON.stringify(saved[k]) !== JSON.stringify(current[k])) changed.push(`project.yaml#${k}`);
  }
  const brand = await savedBrand(dir);
  if (brand) {
    for (const f of new Set([...Object.keys(brand.files), ...(await brandFiles(brand.kit))])) {
      if ((brand.files[f] ?? null) !== (await readOrNull(join(brand.kit, f)))) changed.push(`brand-kit/${f}`);
    }
  }
  return changed;
}

async function savedBrand(dir: string): Promise<{ kit: string; files: Record<string, string | null> } | null> {
  const raw = await readOrNull(join(dir, BRAND_DIR, "files.json"));
  return raw === null ? null : JSON.parse(raw);
}

/** Put decisions and settings back as they were; files created since are removed. Media and stage state stay. */
export async function restore(projectDir: string, id: string): Promise<void> {
  const dir = snapshotPath(projectDir, id);
  const work = projectPaths(projectDir).work;
  let saved: string[];
  try {
    saved = (await readdir(dir)).filter((f) => EDITABLE.includes(f)); // older snapshots also hold stage outputs
  } catch {
    throw new Error(`unknown snapshot: ${id}`);
  }
  for (const f of await decisionFiles(work)) if (!saved.includes(f)) await rm(join(work, f));
  for (const f of saved) await copyFile(join(dir, f), join(work, f));
  const idea = projectPaths(projectDir).idea;
  const savedIdea = await ideaFiles(join(dir, IDEA_DIR));
  // Snapshots older than idea support have no _idea/: leave the idea files alone.
  if (
    await readdir(join(dir, IDEA_DIR)).then(
      () => true,
      () => false,
    )
  ) {
    for (const f of await ideaFiles(idea)) if (!savedIdea.includes(f)) await rm(join(idea, f));
    for (const f of savedIdea) await copyFile(join(dir, IDEA_DIR, f), join(idea, f));
  }
  const settings = JSON.parse(await readFile(join(dir, SETTINGS_FILE), "utf8"));
  await updateState(projectDir, (s) => ({ ...s, ...settings }));
  const brand = await savedBrand(dir);
  if (brand) {
    for (const f of await brandFiles(brand.kit)) if (!(f in brand.files)) await rm(join(brand.kit, f));
    for (const [f, content] of Object.entries(brand.files)) {
      if (content === null) await rm(join(brand.kit, f), { force: true });
      else {
        await mkdir(dirname(join(brand.kit, f)), { recursive: true });
        await writeFile(join(brand.kit, f), content);
      }
    }
  }
}

/**
 * Put back only some files (as `diff` names them: `edits.json`, `00_idea/guion.md`) — an agent task's own file —
 * leaving everything the user changed since the snapshot alone. A file absent from the snapshot is removed.
 */
export async function restoreFiles(projectDir: string, id: string, files: string[]): Promise<void> {
  const dir = snapshotPath(projectDir, id);
  const { work, idea } = projectPaths(projectDir);
  for (const f of files) {
    const [from, to] = f.startsWith("00_idea/")
      ? [join(dir, IDEA_DIR, f.slice(8)), join(idea, f.slice(8))]
      : [join(dir, f), join(work, f)];
    if (!(IDEA.includes(f.slice(8)) || EDITABLE.includes(f))) throw new Error(`not a restorable file: ${f}`);
    if ((await readOrNull(from)) === null) await rm(to, { force: true });
    else await copyFile(from, to);
  }
}

export async function listSnapshots(projectDir: string): Promise<{ id: string; label: string }[]> {
  const ids = await readdir(historyDir(projectDir)).catch(() => [] as string[]);
  return ids
    .filter((id) => ID.test(id))
    .sort()
    .map((id) => ({ id, label: id.replace(/^[0-9TZ-]+?-(?=[^0-9])/, "") }));
}
