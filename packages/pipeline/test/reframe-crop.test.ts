import { describe, expect, it } from "vitest";
import { cropXExpr, objectPositionX, toOutputKeyframes, xAt } from "../src/reframe/crop.ts";

const r = (start: number, end: number) => ({ start, end });

/** Evaluate the ffmpeg crop x expression the way ffmpeg would, for one frame. */
function evalCropX(expr: string, t: number, iw: number, ow: number): number {
  const fn = new Function("t", "iw", "ow", "IF", "lt", "clip", `return ${expr.replace(/\bif\(/g, "IF(")};`);
  return fn(
    t,
    iw,
    ow,
    (c: number, a: number, b: number) => (c ? a : b),
    (a: number, b: number) => (a < b ? 1 : 0),
    (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v)),
  );
}

describe("xAt", () => {
  const kf = [
    { t: 1, x: 0.2 },
    { t: 3, x: 0.6 },
  ];
  it("interpolates between keyframes and holds the ends", () => {
    expect(xAt(kf, 2)).toBeCloseTo(0.4);
    expect(xAt(kf, 0)).toBe(0.2);
    expect(xAt(kf, 9)).toBe(0.6);
    expect(xAt([], 5)).toBe(0.5);
  });
});

describe("toOutputKeyframes", () => {
  it("moves keyframes onto the reel's timeline and drops the ones in cut spans", () => {
    const kf = [
      { t: 0, x: 0.2 },
      { t: 3, x: 0.5 },
      { t: 6, x: 0.8 },
    ];
    const out = toOutputKeyframes(kf, [r(0, 2), r(5, 7)]);
    expect(xAt(out, 3)).toBeCloseTo(xAt(kf, 6)); // source 6 s plays at output 3 s
    expect(out.some((p) => Math.abs(p.x - 0.5) < 1e-9)).toBe(false); // source 3 s was cut
    expect(xAt(out, 2)).toBeCloseTo(xAt(kf, 5)); // second range starts where its own track is
  });
});

describe("cropXExpr", () => {
  it("keeps Fase 1's centered crop when there is no track and no offset", () => {
    expect(cropXExpr([], 0)).toBeNull();
    expect(cropXExpr([{ t: 0, x: 0.5 }], 0)).toBeNull();
  });

  it("shifts the crop by the manual offset, as a share of the source width", () => {
    // 3840-wide scaled source, 1080-wide crop: centered x = 1380; +10 % of the width = +384 px.
    expect(evalCropX(cropXExpr([], 0.1)!, 0, 3840, 1080)).toBeCloseTo(1380 + 384);
  });

  it("follows the track over time and never leaves the frame", () => {
    const expr = cropXExpr(
      [
        { t: 0, x: 0.3 },
        { t: 2, x: 0.7 },
      ],
      0,
    )!;
    expect(evalCropX(expr, 1, 3413, 1080)).toBeCloseTo(0.5 * 3413 - 540);
    expect(evalCropX(cropXExpr([{ t: 0, x: 0.99 }], 0.3)!, 0, 3413, 1080)).toBe(3413 - 1080);
    expect(evalCropX(cropXExpr([{ t: 0, x: 0.01 }], -0.3)!, 0, 3413, 1080)).toBe(0);
  });
});

describe("cropXExpr on a long track", () => {
  it("gives the same positions as the track, with shallow nesting ffmpeg can parse", () => {
    const track = Array.from({ length: 300 }, (_, i) => ({ t: i * 0.2, x: 0.3 + (0.4 * ((i * 7) % 10)) / 10 }));
    const expr = cropXExpr(track, 0)!;
    for (const t of [-1, 0, 0.1, 13.37, 30, 59.7, 59.8, 70]) {
      expect(evalCropX(expr, t, 3840, 1080)).toBeCloseTo(Math.min(2760, Math.max(0, xAt(track, t) * 3840 - 540)), 2);
    }
    let depth = 0;
    let max = 0;
    for (const c of expr) {
      if (c === "(") max = Math.max(max, ++depth);
      if (c === ")") depth--;
    }
    // ffmpeg's expression parser stops at about 100 nested levels.
    expect(max).toBeLessThan(40);
  });
});

describe("objectPositionX", () => {
  it("matches the render's crop for a 16:9 source", () => {
    // Scaled width 3413 px, crop 1080: center 0.5 → 50 %; crop at the far left → 0 %.
    expect(objectPositionX(0.5, 16 / 9)).toBeCloseTo(50);
    expect(objectPositionX(0.1, 16 / 9)).toBe(0);
  });
});
