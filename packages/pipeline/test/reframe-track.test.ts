import { describe, expect, it } from "vitest";
import { centerTrack, reduceKeyframes } from "../src/reframe/track.ts";
import type { FaceTrack } from "../src/schemas.ts";

type Box = { x: number; w: number; score?: number };
/** 5 samples a second; `faceAt(t)` gives the boxes (center x and width) seen at time t. */
function track(seconds: number, faceAt: (t: number) => Box[]): FaceTrack {
  const samples = Array.from({ length: seconds * 5 }, (_, i) => {
    const t = Math.round(i * 20) / 100;
    return { t, boxes: faceAt(t).map((b) => ({ x: b.x - b.w / 2, y: 0.3, w: b.w, h: b.w, score: b.score ?? 0.9 })) };
  });
  return { fps: 5, width: 1920, height: 1080, samples };
}
const at = (points: { t: number; x: number }[], t: number) => points.find((p) => Math.abs(p.t - t) < 1e-6)!.x;

describe("centerTrack", () => {
  it("follows a speaker who stays off-center", () => {
    const points = centerTrack(track(3, () => [{ x: 0.7, w: 0.2 }]));
    expect(at(points, 2.8)).toBeCloseTo(0.7, 3);
  });

  it("holds the last position for a second when the face is lost, then eases back to the center", () => {
    const points = centerTrack(track(7, (t) => (t < 3 ? [{ x: 0.7, w: 0.2 }] : [])));
    expect(at(points, 4)).toBeCloseTo(0.7, 2);
    expect(at(points, 4.6)).toBeLessThan(0.7);
    expect(at(points, 6.8)).toBeLessThan(at(points, 4.6));
    expect(at(points, 6.8)).toBeGreaterThanOrEqual(0.5);
  });

  it("follows the larger of two faces", () => {
    const points = centerTrack(
      track(3, () => [
        { x: 0.25, w: 0.1 },
        { x: 0.75, w: 0.2 },
      ]),
    );
    expect(at(points, 2.8)).toBeCloseTo(0.75, 3);
  });

  it("never pans faster than 15 % of the frame per second, even when the face jumps", () => {
    const points = centerTrack(track(6, (t) => [{ x: t < 2 ? 0.2 : 0.8, w: 0.2 }]));
    for (let i = 1; i < points.length; i++) {
      const dt = points[i]!.t - points[i - 1]!.t;
      expect(Math.abs(points[i]!.x - points[i - 1]!.x)).toBeLessThanOrEqual(0.15 * dt + 1e-9);
    }
    expect(points.at(-1)!.x).toBeGreaterThan(0.5); // it does get there
  });

  it("stays centered when no face is ever seen", () => {
    expect(centerTrack(track(2, () => [])).every((p) => p.x === 0.5)).toBe(true);
  });
});

describe("reduceKeyframes", () => {
  it("keeps only the ends of a straight pan", () => {
    const line = Array.from({ length: 1000 }, (_, i) => ({ t: i / 5, x: 0.3 + (0.4 * i) / 999 }));
    expect(reduceKeyframes(line)).toEqual([line[0], line[999]]);
  });

  it("keeps the corner of a pan that stops", () => {
    const pts = Array.from({ length: 21 }, (_, i) => ({ t: i, x: i <= 10 ? 0.3 + i * 0.02 : 0.5 }));
    expect(reduceKeyframes(pts).map((p) => p.t)).toEqual([0, 10, 20]);
  });

  it("caps a long, busy track at 120 keyframes", () => {
    const busy = Array.from({ length: 3000 }, (_, i) => ({ t: i / 5, x: 0.5 + 0.2 * Math.sin(i / 3) }));
    expect(reduceKeyframes(busy).length).toBeLessThanOrEqual(120);
  });
});
