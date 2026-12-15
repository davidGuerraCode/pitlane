import type { Cuts, Edits, Range, Word } from "@pitlane/pipeline";

export type WordState = "kept" | "auto-cut" | "manual-cut" | "restored";

const mid = (w: Word) => (w.start + w.end) / 2;
const inside = (t: number, ranges: Range[]) => ranges.some((r) => r.start <= t && t < r.end);
const overlaps = (a: Range, b: Range) => a.start < b.end && b.start < a.end;

/**
 * Per word: is it in the reel, and who decided. A word counts by its midpoint. The user's edits apply on top of
 * the last automatic cut, so a pending edit shows before the pipeline re-runs (a manual cut wins, as in the
 * pipeline).
 */
export function wordStates(words: Word[], cuts: Cuts | null, edits: Edits): { word: Word; state: WordState }[] {
  return words.map((word) => {
    const t = mid(word);
    if (inside(t, edits.removed)) return { word, state: "manual-cut" };
    if (inside(t, edits.restored)) return { word, state: "restored" };
    return { word, state: cuts === null || inside(t, cuts.keep) ? "kept" : "auto-cut" };
  });
}

/** Source-time span of a word selection (either direction), first word's start to last word's end. */
export function rangeForSelection(words: Word[], from: number, to: number): Range {
  const [a, b] = from <= to ? [from, to] : [to, from];
  return { start: words[a]!.start, end: words[b]!.end };
}

/**
 * Cut a kept span (adds `removed`), or bring back a cut span: a manual cut is undone by dropping its `removed`
 * entries, an automatic cut is overridden with `restored`.
 */
export function toggleCut(edits: Edits, range: Range, currentlyKept: boolean): Edits {
  if (currentlyKept) {
    return {
      ...edits,
      removed: [...edits.removed, range],
      restored: edits.restored.filter((r) => !overlaps(r, range)),
    };
  }
  const manual = edits.removed.filter((r) => overlaps(r, range));
  if (manual.length > 0) return { ...edits, removed: edits.removed.filter((r) => !overlaps(r, range)) };
  return { ...edits, restored: [...edits.restored, range] };
}

/**
 * Source-time key (ms) of each caption in captions.json: captions are one per kept word, in order. Same rule as
 * the pipeline's keptWords/sourceKey (duplicated: the pipeline package is not browser code).
 */
export function captionSourceKeys(words: Word[], cuts: Cuts | null): number[] {
  const keep = cuts?.keep;
  return words
    .filter((w) => !keep || keep.some((k) => w.start >= k.start && w.end <= k.end))
    .map((w) => Math.round(w.start * 1000));
}
