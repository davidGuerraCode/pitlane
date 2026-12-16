import { describe, expect, it } from "vitest";
import { cropPosition, frameToSource, sequencesFor, sourceToFrame } from "../src/LivePreview.tsx";

describe("sequencesFor", () => {
  it("plays each keep range back to back from its own place in the proxy", () => {
    expect(
      sequencesFor(
        [
          { start: 0, end: 1 },
          { start: 2, end: 3 },
        ],
        30,
      ),
    ).toEqual([
      { from: 0, durationInFrames: 30, trimBefore: 0, trimAfter: 30 },
      { from: 30, durationInFrames: 30, trimBefore: 60, trimAfter: 90 },
    ]);
  });

  it("snaps to the frame grid like the final render, dropping ranges shorter than a frame", () => {
    // Same rounding as snapKeep, so captions (timed on the snapped grid) stay on their words.
    const s = sequencesFor(
      [
        { start: 0.51, end: 1.49 },
        { start: 2, end: 2.01 },
      ],
      25,
    );
    expect(s).toEqual([{ from: 0, durationInFrames: 24, trimBefore: 13, trimAfter: 37 }]);
  });
});

describe("cropPosition", () => {
  const keep = [
    { start: 0, end: 2 },
    { start: 5, end: 7 },
  ];

  it("centers the window when there is no track and no offset", () => {
    expect(cropPosition(null, keep, 30, 0)).toBe("50% 50%");
  });

  it("moves the window with the manual offset, like the render", () => {
    expect(cropPosition({ keyframes: [], offsetX: -0.5, aspect: 16 / 9 }, keep, 30, 0)).toBe("0% 50%");
  });

  it("follows the source-time track through the cuts", () => {
    // Output frame 90 (3 s) plays source 6 s, where the face is at the far right.
    const crop = {
      keyframes: [
        { t: 0, x: 0.5 },
        { t: 6, x: 0.95 },
      ],
      offsetX: 0,
      aspect: 16 / 9,
    };
    expect(cropPosition(crop, keep, 30, 90)).toBe("100% 50%");
  });
});

describe("frameToSource / sourceToFrame", () => {
  // Two kept ranges: 10–20 s and 40–50 s, so reel frame 300 (10 s in) is source 40 s.
  const keep = [
    { start: 10, end: 20 },
    { start: 40, end: 50 },
  ];

  it("places a reel frame at its source time, across a cut", () => {
    expect(frameToSource(keep, 30, 0)).toBe(10);
    expect(frameToSource(keep, 30, 315)).toBeCloseTo(40.5);
  });

  it("seeks a source time inside a cut to the next kept frame", () => {
    expect(sourceToFrame(keep, 30, 45)).toBe(450);
    expect(sourceToFrame(keep, 30, 30)).toBe(300);
    expect(sourceToFrame(keep, 30, 99)).toBe(599);
  });
});
