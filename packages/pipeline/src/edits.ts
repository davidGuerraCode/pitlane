import { access } from "node:fs/promises";
import { join } from "node:path";
import { readJsonIfExists, writeJson } from "./io.ts";
import type { StageContext } from "./runner.ts";
import { type Caption, type Edits, EditsSchema, type Range } from "./schemas.ts";
import type { HashPart } from "./state.ts";
import { projectPaths } from "./workspace.ts";

const EMPTY: Edits = { removed: [], restored: [], captionText: [] };

export const editsFile = (ctx: StageContext) => join(ctx.paths.work, "edits.json");

/** Manual decisions by the user or the agent; empty when none were made. */
export async function loadEdits(ctx: StageContext): Promise<Edits> {
  return (await readJsonIfExists(editsFile(ctx), EditsSchema)) ?? EMPTY;
}

export async function saveEdits(projectDir: string, edits: Edits): Promise<void> {
  await writeJson(join(projectPaths(projectDir).work, "edits.json"), EditsSchema, edits);
}

/** Stage input for edits.json: its content when present, a marker otherwise. */
export async function editsInput(ctx: StageContext): Promise<HashPart> {
  return access(editsFile(ctx)).then(
    () => ({ file: editsFile(ctx) }),
    () => "no-edits",
  );
}

function merge(ranges: Range[]): Range[] {
  const out: Range[] = [];
  for (const r of [...ranges].sort((a, b) => a.start - b.start)) {
    const last = out.at(-1);
    if (last && r.start <= last.end) last.end = Math.max(last.end, r.end);
    else out.push({ ...r });
  }
  return out;
}

function subtract(ranges: Range[], cut: Range[]): Range[] {
  let out = ranges;
  for (const c of cut) {
    out = out.flatMap((r) =>
      [
        { start: r.start, end: Math.min(r.end, c.start) },
        { start: Math.max(r.start, c.end), end: r.end },
      ].filter((p) => p.end > p.start),
    );
  }
  return out;
}

/** Automatic keep ranges + restored spans − removed spans (a manual cut wins). Sorted, merged. */
export function applyEditsToKeep(keep: Range[], edits: Edits): Range[] {
  return subtract(merge([...keep, ...edits.restored]), merge(edits.removed));
}

/** Replace caption text by output startMs; unknown startMs are ignored. */
export function applyCaptionText(captions: Caption[], edits: Edits): Caption[] {
  const text = new Map(edits.captionText.map((c) => [c.startMs, c.text]));
  return captions.map((c) => (text.has(c.startMs) ? { ...c, text: text.get(c.startMs)! } : c));
}
