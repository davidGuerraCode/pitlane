import type { Cuts, Range, Word } from "../schemas.ts";

type Reason = Cuts["removed"][number]["reason"];

export interface PlanCutsInput {
  words: Word[];
  /** Non-silent regions from audio analysis (auto-editor). */
  loud: Range[];
  durationSec: number;
  fillers: string[];
  padSec?: number;
  minGapSec?: number;
}

const SENTENCE_GAP_SEC = 0.7;
const RETAKE_WORDS = 3;
const RETAKE_MAX_OFFSET = 2;
const MIN_SILENCE_SEC = 0.01;
const MIN_PAD_SEC = 0.03;
/** Loud audio farther than this from any word counts as untranscribed. */
const WORD_MARGIN_SEC = 0.3;
/** Untranscribed loud stretches at least this long are kept instead of cut. */
const UNTRANSCRIBED_MIN_SEC = 1.0;

export function normalizeWord(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "");
}

function markFillers(norm: string[], fillers: string[]): boolean[] {
  const marks = norm.map(() => false);
  const patterns = fillers
    .map((f) => f.split(/\s+/).map(normalizeWord).filter(Boolean))
    .filter((p) => p.length > 0)
    .sort((a, b) => b.length - a.length);
  for (let i = 0; i < norm.length; i++) {
    for (const p of patterns) {
      if (p.every((tok, j) => norm[i + j] === tok)) {
        for (let j = 0; j < p.length; j++) marks[i + j] = true;
        i += p.length - 1;
        break;
      }
    }
  }
  return marks;
}

/**
 * Sentence k is an abandoned take when, after skipping at most 2 leading tokens, all of its remaining content
 * words (at least 3) are the opening of sentence k+1 — the last one may be cut off mid-word ("ho-" → "hoy").
 * "Vamos a la sierra. Vamos a la playa." shares only an opening, so both sentences stay.
 */
function markRetakes(words: Word[], norm: string[], filler: boolean[]): boolean[] {
  const sentences: number[][] = [];
  for (let i = 0; i < words.length; i++) {
    if (i === 0 || words[i]!.start - words[i - 1]!.end > SENTENCE_GAP_SEC) sentences.push([]);
    sentences.at(-1)!.push(i);
  }
  const content = (s: number[]) =>
    s
      .filter((i) => !filler[i])
      .map((i) => norm[i]!)
      .filter(Boolean);
  const isRetakeOf = (a: string[], b: string[]) => {
    for (let p = 0; p <= RETAKE_MAX_OFFSET; p++) {
      const rest = a.slice(p);
      if (rest.length < RETAKE_WORDS || rest.length > b.length) continue;
      const last = rest.length - 1;
      if (rest.every((tok, j) => tok === b[j] || (j === last && b[j]!.startsWith(tok)))) return true;
    }
    return false;
  };
  const marks = words.map(() => false);
  for (let k = 0; k + 1 < sentences.length; k++) {
    if (isRetakeOf(content(sentences[k]!), content(sentences[k + 1]!))) for (const i of sentences[k]!) marks[i] = true;
  }
  return marks;
}

const overlapsLoud = (loud: Range[], s: number, e: number) => loud.some((l) => l.start < e && l.end > s);

function mergeRanges(ranges: Range[]): Range[] {
  const out: Range[] = [];
  for (const r of [...ranges].sort((x, y) => x.start - y.start)) {
    const last = out.at(-1);
    if (last && r.start <= last.end) last.end = Math.max(last.end, r.end);
    else out.push({ ...r });
  }
  return out;
}

function sum(ranges: Range[]): number {
  return ranges.reduce((s, r) => s + (r.end - r.start), 0);
}

export function planCuts(input: PlanCutsInput): Cuts {
  const { words, loud, durationSec, fillers } = input;
  const pad = input.padSec ?? 0.08;
  const minGap = input.minGapSec ?? 0.35;

  if (words.length === 0) {
    const keep = mergeRanges(
      loud
        .map((l) => ({ start: Math.max(0, l.start), end: Math.min(durationSec, l.end) }))
        .filter((l) => l.end > l.start),
    );
    return { keep, removed: removedFor(keep, [], durationSec), outputDurationSec: sum(keep), untranscribed: [] };
  }

  const norm = words.map((w) => normalizeWord(w.text));
  const filler = markFillers(norm, fillers);
  const retake = markRetakes(words, norm, filler);
  const reason = (i: number): Reason | null => (retake[i] ? "retake" : filler[i] ? "filler" : null);

  // One padded range per kept word, never reaching past the midpoint to a neighbour.
  const keep: Range[] = [];
  let prevKept = -2;
  for (let i = 0; i < words.length; i++) {
    if (reason(i)) continue;
    const w = words[i]!;
    const prev = words[i - 1];
    const next = words[i + 1];
    let s = Math.max(0, w.start - pad, prev ? (prev.end + w.start) / 2 : 0);
    let e = Math.min(durationSec, w.end + pad, next ? (w.end + next.start) / 2 : Infinity);
    s = Math.min(s, w.start);
    e = Math.max(e, w.end);
    // Silent padding shrinks to MIN_PAD_SEC, never to zero: soft onsets (s, f, h) sit below the loudness threshold.
    if (s < w.start && !overlapsLoud(loud, s, w.start)) s = Math.max(s, w.start - MIN_PAD_SEC);
    if (e > w.end && !overlapsLoud(loud, w.end, e)) e = Math.min(e, w.end + MIN_PAD_SEC);
    const last = keep.at(-1);
    if (last && prevKept === i - 1 && s - last.end < minGap) last.end = e;
    else keep.push({ start: s, end: e });
    prevKept = i;
  }

  const groups: { range: Range; reason: Reason }[] = [];
  for (let i = 0; i < words.length; i++) {
    const r = reason(i);
    if (!r) continue;
    const last = groups.at(-1);
    if (last && last.reason === r && reason(i - 1) === r) last.range.end = words[i]!.end;
    else groups.push({ range: { start: words[i]!.start, end: words[i]!.end }, reason: r });
  }

  // Safeguard: never cut long loud audio that has no words near it — Whisper may have missed speech.
  const untranscribed = untranscribedLoud(loud, words, durationSec);
  const finalKeep = untranscribed.length > 0 ? mergeRanges([...keep, ...untranscribed]) : keep;
  return {
    keep: finalKeep,
    removed: removedFor(finalKeep, groups, durationSec),
    outputDurationSec: sum(finalKeep),
    untranscribed,
  };
}

/** Loud ranges minus every word (kept or removed) widened by WORD_MARGIN_SEC; pieces ≥ UNTRANSCRIBED_MIN_SEC. */
function untranscribedLoud(loud: Range[], words: Word[], durationSec: number): Range[] {
  const near = mergeRanges(
    words.map((w) => ({
      start: Math.max(0, w.start - WORD_MARGIN_SEC),
      end: Math.min(durationSec, w.end + WORD_MARGIN_SEC),
    })),
  );
  const out: Range[] = [];
  for (const l of loud) {
    let cursor = Math.max(0, l.start);
    const end = Math.min(durationSec, l.end);
    for (const n of near) {
      if (n.end <= cursor || n.start >= end) continue;
      if (n.start - cursor >= UNTRANSCRIBED_MIN_SEC) out.push({ start: cursor, end: n.start });
      cursor = Math.max(cursor, n.end);
    }
    if (end - cursor >= UNTRANSCRIBED_MIN_SEC) out.push({ start: cursor, end });
  }
  return out;
}

/** Label every gap between keep ranges: removed word groups by their reason, the rest as silence. */
function removedFor(keep: Range[], groups: { range: Range; reason: Reason }[], durationSec: number): Cuts["removed"] {
  const gaps: Range[] = [];
  let t = 0;
  for (const k of keep) {
    if (k.start - t >= MIN_SILENCE_SEC) gaps.push({ start: t, end: k.start });
    t = k.end;
  }
  if (durationSec - t >= MIN_SILENCE_SEC) gaps.push({ start: t, end: durationSec });

  const removed: Cuts["removed"] = [];
  for (const gap of gaps) {
    let cursor = gap.start;
    for (const g of groups) {
      const s = Math.max(g.range.start, gap.start);
      const e = Math.min(g.range.end, gap.end);
      if (e <= s) continue;
      if (s - cursor >= MIN_SILENCE_SEC) removed.push({ range: { start: cursor, end: s }, reason: "silence" });
      removed.push({ range: { start: s, end: e }, reason: g.reason });
      cursor = e;
    }
    if (gap.end - cursor >= MIN_SILENCE_SEC)
      removed.push({ range: { start: cursor, end: gap.end }, reason: "silence" });
  }
  return removed;
}

/** auto-editor 31.x `--export v1`: { version: "1", timebase: "30/1", chunks: [[startFrame, endFrame, speed]] }; speed 1 = loud, 99999 = cut. */
export function parseAutoEditorV1(json: unknown): Range[] {
  const j = json as { version?: string; timebase?: string; chunks?: [number, number, number][] };
  if (j?.version !== "1" || typeof j.timebase !== "string" || !Array.isArray(j.chunks)) {
    throw new Error("cut-silences: unexpected auto-editor output (expected --export v1 format)");
  }
  const [num, den] = j.timebase.split("/").map(Number);
  const fps = num! / (den || 1);
  return mergeRanges(j.chunks.filter(([, , speed]) => speed === 1).map(([a, b]) => ({ start: a / fps, end: b / fps })));
}

/**
 * Round keep ranges to the output frame grid so video (frame-accurate) and audio (sample-accurate)
 * cut the same instants; merges ranges that touch and drops ranges shorter than a frame.
 */
export function snapKeep(keep: Range[], fps: number): Range[] {
  const snapped = keep
    .map((k) => ({ start: Math.round(k.start * fps) / fps, end: Math.round(k.end * fps) / fps }))
    .filter((k) => k.end > k.start);
  return mergeRanges(snapped);
}
