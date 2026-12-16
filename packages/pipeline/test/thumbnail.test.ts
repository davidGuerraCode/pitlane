import { describe, expect, it } from "vitest";
import { thumbnailFrameTime } from "../src/thumbnail.ts";

describe("thumbnailFrameTime", () => {
  it("takes the hook frame one second into the reel", () => {
    expect(
      thumbnailFrameTime([
        { start: 12, end: 20 },
        { start: 40, end: 50 },
      ]),
    ).toBe(13);
  });

  it("stays inside a first range shorter than a second, never on footage the reel cut", () => {
    const t = thumbnailFrameTime([
      { start: 12, end: 12.6 },
      { start: 40, end: 50 },
    ]);
    expect(t).toBeGreaterThanOrEqual(12);
    expect(t).toBeLessThan(12.6);
  });
});
