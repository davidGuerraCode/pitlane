import { access } from "node:fs/promises";
import { join } from "node:path";
import { readJsonIfExists, writeJson } from "./io.ts";
import type { StageContext } from "./runner.ts";
import { type Caption, type ClipInfo, type Edits, EditsSchema, type Range, type Word } from "./schemas.ts";
import type { HashPart } from "./state.ts";
import { projectPaths } from "./workspace.ts";

export const NO_EDITS: Edits = {
  removed: [],
  restored: [],
  captionText: [],
  reframe: { offsetX: 0 },
  storyRanges: null,
};

export const editsFile = (ctx: StageContext) => join(ctx.paths.work, "edits.json");

/** Manual decisions by the user or the agent; empty when none were made. */
export async function loadEdits(ctx: StageContext): Promise<Edits> {
  return (await readJsonIfExists(editsFile(ctx), EditsSchema)) ?? NO_EDITS;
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

/** The parts of sorted `keep` that lie inside sorted `ranges`. */
export function restrictTo(keep: Range[], ranges: Range[]): Range[] {
  const out: Range[] = [];
  for (const k of keep) {
    for (const r of ranges) {
      const start = Math.max(k.start, r.start);
      const end = Math.min(k.end, r.end);
      if (end > start) out.push({ start, end });
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

/** What a project plays out of `keep`: a clip only its own ranges, and an applied story only its beats. */
export function footageKeep(keep: Range[], clip: ClipInfo | null, edits: Edits): Range[] {
  const inClip = clip ? restrictTo(keep, clip.ranges) : keep;
  return edits.storyRanges ? restrictTo(inClip, edits.storyRanges) : inClip;
}

/** Source-time key of a word for caption text overrides (stable across cuts, unlike output time). */
export const sourceKey = (w: Word) => Math.round(w.start * 1000);

/**
 * Replace caption text by the source start of its word. `kept[i]` is the source word of `captions[i]`
 * (keptWords order); overrides for words that are cut are ignored and come back if the word does.
 */
export function applyCaptionText(captions: Caption[], kept: Word[], edits: Edits): Caption[] {
  const text = new Map(edits.captionText.map((c) => [c.sourceMs, c.text]));
  return captions.map((c, i) => {
    const key = kept[i] ? sourceKey(kept[i]) : undefined;
    return key !== undefined && text.has(key) ? { ...c, text: text.get(key)! } : c;
  });
}
