import { describe, expect, it } from "vitest";
import { sequencesFor } from "../src/LivePreview.tsx";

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
