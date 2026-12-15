import { describe, expect, it } from "vitest";
import type { Brand, Media } from "../src/schemas.ts";
import { gradeFor } from "../src/stages/color.ts";

const brand = {
  creativeLut: null,
  cameras: [{ id: "dji-action4-dlogm", match: { encoder: "DJI" }, technicalLut: "luts/dlogm.cube" }],
} as unknown as Brand;
const resolve = (p: string) => `/kit/${p}`;
const media = (bitDepth: number) => ({ camera: "dji-action4-dlogm", bitDepth }) as Media;

describe("gradeFor", () => {
  it("applies the camera's log LUT to 10-bit footage", () => {
    const { grade, warning } = gradeFor(media(10), brand, resolve);
    expect(grade.technicalLut).toBe("/kit/luts/dlogm.cube");
    expect(warning).toBeNull();
  });

  it("does not apply a log LUT to 8-bit footage from a log camera and says why", () => {
    // videoTest1: an Action 4 clip exported from Mimo is 8-bit Rec.709, already graded. The D-Log LUT would wreck it.
    const { grade, warning } = gradeFor(media(8), brand, resolve);
    expect(grade.technicalLut).toBeNull();
    expect(warning).toMatch(/8 bits/);
  });
});
