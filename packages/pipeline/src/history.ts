import { copyFile, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { readState, writeState } from "./state.ts";
import { projectPaths } from "./workspace.ts";

/** project.yaml fields a user or the agent can change; stage state is never snapshotted. */
const SETTINGS = ["preset", "language", "wind", "musicBalanceDb"] as const;
/** Bookkeeping files that must not roll back with the decisions. */
const EXCLUDE = new Set(["agent-cards.json"]);
const SETTINGS_FILE = "_settings.json";
const ID = /^[0-9TZ-]+-[\w-]+$/;

const historyDir = (projectDir: string) => join(projectPaths(projectDir).work, "history");

async function decisionFiles(work: string): Promise<string[]> {
  const entries = await readdir(work, { withFileTypes: true });
  return entries.filter((e) => e.isFile() && e.name.endsWith(".json") && !EXCLUDE.has(e.name)).map((e) => e.name);
}

async function settingsOf(projectDir: string): Promise<Record<string, unknown>> {
  const st = await readState(projectDir);
  return Object.fromEntries(SETTINGS.map((k) => [k, st[k]]));
}

function snapshotPath(projectDir: string, id: string): string {
  if (!ID.test(id)) throw new Error(`unknown snapshot: ${id}`);
  return join(historyDir(projectDir), id);
}

/** Copy every decision JSON in 02_work and the editable settings. Returns the snapshot id. */
export async function snapshot(projectDir: string, label: string): Promise<string> {
  const work = projectPaths(projectDir).work;
  const id = `${new Date().toISOString().replace(/[:.]/g, "-")}-${label.replace(/[^\w-]/g, "_")}`;
  const dir = snapshotPath(projectDir, id);
  await mkdir(dir, { recursive: true });
  for (const f of await decisionFiles(work)) await copyFile(join(work, f), join(dir, f));
  await writeFile(join(dir, SETTINGS_FILE), JSON.stringify(await settingsOf(projectDir)));
  return id;
}

/** Decision files and settings that differ from the snapshot, e.g. ["edits.json", "project.yaml#wind"]. */
export async function diff(projectDir: string, id: string): Promise<string[]> {
  const dir = snapshotPath(projectDir, id);
  const work = projectPaths(projectDir).work;
  const before = (await readdir(dir)).filter((f) => f !== SETTINGS_FILE);
  const now = await decisionFiles(work);
  const changed: string[] = [];
  for (const f of new Set([...before, ...now])) {
    const a = before.includes(f) ? await readFile(join(dir, f), "utf8") : null;
    const b = now.includes(f) ? await readFile(join(work, f), "utf8") : null;
    if (a !== b) changed.push(f);
  }
  const saved = JSON.parse(await readFile(join(dir, SETTINGS_FILE), "utf8")) as Record<string, unknown>;
  const current = await settingsOf(projectDir);
  for (const k of SETTINGS) {
    if (JSON.stringify(saved[k]) !== JSON.stringify(current[k])) changed.push(`project.yaml#${k}`);
  }
  return changed;
}

/** Put decisions and settings back as they were; files created since are removed. Media and stage state stay. */
export async function restore(projectDir: string, id: string): Promise<void> {
  const dir = snapshotPath(projectDir, id);
  const work = projectPaths(projectDir).work;
  let saved: string[];
  try {
    saved = (await readdir(dir)).filter((f) => f !== SETTINGS_FILE);
  } catch {
    throw new Error(`unknown snapshot: ${id}`);
  }
  for (const f of await decisionFiles(work)) if (!saved.includes(f)) await rm(join(work, f));
  for (const f of saved) await copyFile(join(dir, f), join(work, f));
  const settings = JSON.parse(await readFile(join(dir, SETTINGS_FILE), "utf8"));
  await writeState(projectDir, { ...(await readState(projectDir)), ...settings });
}

export async function listSnapshots(projectDir: string): Promise<{ id: string; label: string }[]> {
  const ids = await readdir(historyDir(projectDir)).catch(() => [] as string[]);
  return ids
    .filter((id) => ID.test(id))
    .sort()
    .map((id) => ({ id, label: id.replace(/^[0-9TZ-]+?-(?=[^0-9])/, "") }));
}
