import type { CaptionStyle, Captions, Range, Word } from "../schemas.ts";
import { normalizeWord } from "./cuts-plan.ts";

/** Source words that survive the cut: fully inside one keep range (the ones remapWords keeps, in order). */
export function keptWords(words: Word[], keep: Range[]): Word[] {
  return words.filter((w) => keep.some((k) => w.start >= k.start && w.end <= k.end));
}

/**
 * Map words from source time to the cut (output) timeline. Words not fully inside one keep range are dropped.
 * With `fps`, range offsets follow the frame-snapped ranges compose actually renders (see snapKeep).
 */
export function remapWords(words: Word[], keep: Range[], fps?: number): Word[] {
  const snap = (t: number) => (fps ? Math.round(t * fps) / fps : t);
  const out: Word[] = [];
  let offset = 0;
  const offsets = keep.map((k) => {
    const o = offset;
    offset += Math.max(0, snap(k.end) - snap(k.start));
    return o;
  });
  for (const w of words) {
    const i = keep.findIndex((k) => w.start >= k.start && w.end <= k.end);
    if (i < 0) continue;
    const shift = offsets[i]! - snap(keep[i]!.start);
    out.push({ ...w, start: w.start + shift, end: w.end + shift });
  }
  return out;
}

/** Caption tokens in @remotion/captions shape: leading space on every token but the first. */
export function buildCaptions(words: Word[], style: CaptionStyle, vocabulary: string[], durationSec: number): Captions {
  const vocab = new Set(
    vocabulary
      .flatMap((v) => v.split(/\s+/))
      .map(normalizeWord)
      .filter(Boolean),
  );
  const maxMs = Math.floor(durationSec * 1000);
  return {
    style,
    captions: words.map((w, i) => {
      const startMs = Math.min(Math.round(w.start * 1000), maxMs);
      return {
        text: (i === 0 ? "" : " ") + w.text,
        startMs,
        endMs: Math.max(startMs, Math.min(Math.round(w.end * 1000), maxMs)),
        timestampMs: startMs,
        confidence: w.probability,
        highlight: vocab.has(normalizeWord(w.text)),
      };
    }),
  };
}
