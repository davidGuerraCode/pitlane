import type { Candidate, Signals, Word } from "../schemas.ts";

/** Clip length bounds (s) and spacing between candidates. */
export const CLIP = { minSec: 15, maxSec: 60, targetSec: 30, gapSec: 5, count: 8 } as const;
/** A window keeps growing while its mean score stays at least this share of its peak. */
const KEEP_SHARE = 0.6;
/** Seconds within this distance of a scene cut count as "near a cut"; window edges snap to cuts this close. */
const SCENE_NEAR_SEC = 2;

const round = (n: number) => Math.round(n * 1e4) / 1e4;

/** Words starting in each second, scaled so the busiest second is 1. */
export function speechDensity(words: Word[], durationSec: number): number[] {
  const counts = new Array<number>(Math.ceil(durationSec)).fill(0);
  for (const w of words) {
    const s = Math.floor(w.start);
    if (s < counts.length) counts[s]! += 1;
  }
  const max = Math.max(0, ...counts);
  return counts.map((c) => (max > 0 ? round(c / max) : 0));
}

/**
 * Interest of each second, 0..1. Rides (or any video without a transcript): engine/wind energy, motion and scene
 * cuts. Talking videos: speech density first, then energy and cuts.
 */
export function scoreSeconds(signals: Signals, speech: number[] | null, preset: string): number[] {
  const near = (s: number) => (signals.scenes.some((t) => Math.abs(t - s) <= SCENE_NEAR_SEC) ? 1 : 0);
  const talking = speech !== null && preset !== "rodada-con-musica";
  return signals.energy.map((e, s) => {
    const m = signals.motion[s] ?? 0;
    return round(talking ? 0.5 * (speech[s] ?? 0) + 0.3 * e + 0.2 * near(s) : 0.4 * e + 0.4 * m + 0.2 * near(s));
  });
}

export interface PickOptions {
  durationSec: number;
  /** Scene-cut times; window edges snap to a cut within 2 s. */
  scenes: number[];
  minSec?: number;
  maxSec?: number;
  targetSec?: number;
  gapSec?: number;
  count?: number;
}

/**
 * Best non-overlapping windows around local peaks, ids c1..cN in time order. A source shorter than a clip is one
 * candidate covering all of it.
 */
export function pickCandidates(perSecond: number[], o: PickOptions): Candidate[] {
  const { minSec, maxSec, targetSec, gapSec, count } = { ...CLIP, ...o };
  const n = perSecond.length;
  const mean = (a: number, b: number) => perSecond.slice(a, b).reduce((x, y) => x + y, 0) / Math.max(1, b - a);
  if (o.durationSec < minSec) {
    return [{ id: "c1", start: 0, end: round(o.durationSec), score: round(mean(0, n)), reasons: [] }];
  }

  const peaks = perSecond.map((_, s) => s).sort((a, b) => perSecond[b]! - perSecond[a]! || a - b);
  const chosen: Candidate[] = [];
  const clash = (start: number, end: number) => chosen.some((c) => start < c.end + gapSec && c.start < end + gapSec);

  for (const p of peaks) {
    if (chosen.length >= count) break;
    if (chosen.some((c) => p >= c.start && p < c.end)) continue;
    let a = p;
    let b = p + 1;
    const floor = perSecond[p]! * KEEP_SHARE;
    const goal = Math.min(targetSec, maxSec);
    while (b - a < goal) {
      const left = a > 0 ? perSecond[a - 1]! : -1;
      const right = b < n ? perSecond[b]! : -1;
      if (left < 0 && right < 0) break;
      const [na, nb] = right >= left ? [a, b + 1] : [a - 1, b];
      if (b - a >= minSec && mean(na, nb) < floor) break;
      [a, b] = [na, nb];
    }
    let { start, end } = fit(a, Math.min(b, o.durationSec), o.durationSec, minSec);
    start = snap(start, o.scenes, (s) => end - s >= minSec && end - s <= maxSec);
    end = snap(end, o.scenes, (e) => e - start >= minSec && e - start <= maxSec && e <= o.durationSec);
    if (clash(start, end)) continue;
    chosen.push({
      id: "",
      start: round(start),
      end: round(end),
      score: round(mean(Math.floor(start), Math.ceil(end))),
      reasons: [],
    });
  }
  return chosen.sort((x, y) => x.start - y.start).map((c, i) => ({ ...c, id: `c${i + 1}` }));
}

/** Clamp [start, end] to the video and stretch it to the minimum length. */
function fit(start: number, end: number, duration: number, minSec: number): { start: number; end: number } {
  let s = Math.max(0, start);
  let e = Math.min(duration, end);
  if (e - s < minSec) s = Math.max(0, e - minSec);
  if (e - s < minSec) e = Math.min(duration, s + minSec);
  return { start: s, end: e };
}

/** The nearest scene cut within reach of `t` that keeps the window valid, else `t`. */
function snap(t: number, scenes: number[], ok: (t: number) => boolean): number {
  let best = t;
  let dist = SCENE_NEAR_SEC + 1e-9;
  for (const c of scenes) {
    const d = Math.abs(c - t);
    if (d <= dist && d > 0 && ok(c)) [best, dist] = [c, d];
  }
  return best;
}
