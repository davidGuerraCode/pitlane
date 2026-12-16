import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { cropXExpr } from "../src/reframe/crop.ts";

describe("crop expression in real ffmpeg", () => {
  it("accepts a long face track (TestVideo1: ~100 keyframes broke ffmpeg's expression parser)", () => {
    const track = Array.from({ length: 300 }, (_, i) => ({ t: i * 0.2, x: 0.3 + (0.4 * ((i * 7) % 10)) / 10 }));
    const expr = cropXExpr(track, 0.05)!;
    // Exits non-zero ("Missing ')' or too many args") if the parser rejects the expression.
    execFileSync("ffmpeg", [
      ...["-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=size=640x360:rate=5:duration=60"],
      ...["-vf", `crop=200:360:'${expr}':0`, "-f", "null", "-"],
    ]);
    expect(expr.length).toBeGreaterThan(0);
  });
});
