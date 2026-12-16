import type { Range } from "../schemas.ts";
import type { CropPoint } from "./track.ts";

/** Output frame of the reel (keep in sync with compose OUT_W/OUT_H). */
const OUT_W = 1080;
const OUT_H = 1920;
/** A range's last keyframe sits this far before its end, so the next range can start at a new position. */
const EDGE = 0.001;
const CENTER = 0.5;

const num = (n: number) => Number(n.toFixed(6)).toString();

/** Crop center at time t: linear between keyframes, held before the first and after the last; centered if none. */
export function xAt(keyframes: CropPoint[], t: number): number {
  if (keyframes.length === 0) return CENTER;
  if (t <= keyframes[0]!.t) return keyframes[0]!.x;
  for (let i = 1; i < keyframes.length; i++) {
    const a = keyframes[i - 1]!;
    const b = keyframes[i]!;
    if (t < b.t) return a.x + ((b.x - a.x) * (t - a.t)) / (b.t - a.t);
  }
  return keyframes.at(-1)!.x;
}

/** Source-time keyframes on the reel's timeline: only what `keep` plays, with a point at each range's edges. */
export function toOutputKeyframes(keyframes: CropPoint[], keep: Range[]): CropPoint[] {
  if (keyframes.length === 0) return [];
  const out: CropPoint[] = [];
  let offset = 0;
  for (const k of keep) {
    const len = k.end - k.start;
    out.push({ t: offset, x: xAt(keyframes, k.start) });
    for (const p of keyframes) if (p.t > k.start && p.t < k.end - EDGE) out.push({ t: offset + p.t - k.start, x: p.x });
    out.push({ t: offset + len - EDGE, x: xAt(keyframes, k.end) });
    offset += len;
  }
  return out;
}

/**
 * x from keyframe `lo` on, for t in [k[lo].t, k[hi].t): a balanced tree of if() splitting at the middle keyframe, each
 * leaf the line to the next keyframe (the last one holds). ffmpeg's expression parser stops at ~100 nested levels, so
 * the old linear chain broke on real face tracks (~100 keyframes in 75 s); a tree needs only log2(n) levels.
 */
function segments(k: CropPoint[], lo: number, hi: number): string {
  if (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    return `if(lt(t,${num(k[mid]!.t)}),${segments(k, lo, mid)},${segments(k, mid, hi)})`;
  }
  const a = k[lo]!;
  const b = k[lo + 1];
  return b ? `${num(a.x)}+${num((b.x - a.x) / (b.t - a.t))}*(t-${num(a.t)})` : num(a.x);
}

/**
 * ffmpeg `crop` x for the output-time track plus the manual offset (share of the source width), clamped to the
 * frame. Null when the crop is simply centered, so compose keeps its plain `crop=W:H`.
 */
export function cropXExpr(keyframes: CropPoint[], offsetX: number): string | null {
  const moving = keyframes.some((p) => Math.abs(p.x - CENTER) > 1e-6);
  if (!moving && offsetX === 0) return null;
  const first = keyframes[0];
  const center = first
    ? `if(lt(t,${num(first.t)}),${num(first.x)},${segments(keyframes, 0, keyframes.length)})`
    : num(CENTER);
  return `clip((${center}+${num(offsetX)})*iw-ow/2,0,iw-ow)`;
}

/** CSS object-position x (%) that shows the same crop as the render, for a source of this aspect (w/h). */
export function objectPositionX(centerX: number, aspect: number): number {
  const iw = OUT_H * aspect;
  if (iw <= OUT_W) return 50;
  return Math.min(1, Math.max(0, (centerX * iw - OUT_W / 2) / (iw - OUT_W))) * 100;
}
