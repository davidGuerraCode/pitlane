import type { FaceTrack } from "../schemas.ts";

/** Crop center at source time t, as a fraction of the source width. */
export type CropPoint = { t: number; x: number };

export interface TrackOptions {
  /** Keep the last position this long after the face is lost (s). */
  holdSec: number;
  /** Fastest pan, in source widths per second. */
  maxSpeed: number;
  /** Exponential smoothing toward the target (0..1 per sample). */
  alpha: number;
}

const DEFAULTS: TrackOptions = { holdSec: 1, maxSpeed: 0.15, alpha: 0.3 };
const CENTER = 0.5;
const MAX_KEYFRAMES = 120;

/**
 * Smooth crop centers that follow the largest face: hold briefly when it is lost, then ease to the center; never
 * pan faster than `maxSpeed`.
 */
export function centerTrack(track: FaceTrack, opts: Partial<TrackOptions> = {}): CropPoint[] {
  const o = { ...DEFAULTS, ...opts };
  const out: CropPoint[] = [];
  let x: number | null = null;
  let last = CENTER;
  let lostAt: number | null = null;
  let prevT = 0;
  for (const s of track.samples) {
    const face = s.boxes.reduce<(typeof s.boxes)[number] | null>((a, b) => (!a || b.w * b.h > a.w * a.h ? b : a), null);
    let target: number;
    if (face) {
      target = face.x + face.w / 2;
      last = target;
      lostAt = null;
    } else {
      lostAt ??= s.t;
      target = s.t - lostAt <= o.holdSec ? last : CENTER;
    }
    if (x === null) x = target;
    else {
      const step = o.alpha * (target - x);
      const max = o.maxSpeed * (s.t - prevT);
      x += Math.max(-max, Math.min(max, step));
    }
    prevT = s.t;
    out.push({ t: s.t, x: Math.min(1, Math.max(0, x)) });
  }
  return out;
}

/** Fewest points whose straight segments stay within `toleranceX` of the track (Ramer–Douglas–Peucker), ≤ 120. */
export function reduceKeyframes(points: CropPoint[], toleranceX = 0.01): CropPoint[] {
  if (points.length <= 2) return points;
  let tol = toleranceX;
  for (;;) {
    const keep = new Set<number>([0, points.length - 1]);
    rdp(points, 0, points.length - 1, tol, keep);
    if (keep.size <= MAX_KEYFRAMES) return [...keep].sort((a, b) => a - b).map((i) => points[i]!);
    tol *= 2;
  }
}

function rdp(p: CropPoint[], a: number, b: number, tol: number, keep: Set<number>): void {
  let worst = -1;
  let dist = tol;
  const pa = p[a]!;
  const pb = p[b]!;
  for (let i = a + 1; i < b; i++) {
    const pi = p[i]!;
    const onLine = pa.x + ((pb.x - pa.x) * (pi.t - pa.t)) / (pb.t - pa.t);
    const d = Math.abs(pi.x - onLine);
    if (d > dist) [worst, dist] = [i, d];
  }
  if (worst < 0) return;
  keep.add(worst);
  rdp(p, a, worst, tol, keep);
  rdp(p, worst, b, tol, keep);
}
