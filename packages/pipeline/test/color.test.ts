import { describe, expect, it } from "vitest";
import type { Brand, Media } from "../src/schemas.ts";
import { gradeFor, lutFilter } from "../src/stages/color.ts";

const brand = {
  creativeLut: null,
  cameras: [{ id: "dji-action4-dlogm", match: { encoder: "DJI" }, technicalLut: "luts/dlogm.cube" }],
} as unknown as Brand;
const resolve = (p: string) => `/kit/${p}`;
const media = (bitDepth: number, transfer?: string, camera = "dji-action4-dlogm") =>
  ({ camera, bitDepth, transfer }) as Media;
const HLG_LUT = "/work/hlg-to-rec709.cube";

describe("gradeFor", () => {
  it("applies the camera's log LUT to 10-bit footage", () => {
    const { grade, warning } = gradeFor(media(10), brand, resolve, HLG_LUT);
    expect(grade.technicalLut).toBe("/kit/luts/dlogm.cube");
    expect(warning).toBeNull();
  });

  it("does not apply a log LUT to 8-bit footage from a log camera and says why", () => {
    // videoTest1: an Action 4 clip exported from Mimo is 8-bit Rec.709, already graded. The D-Log LUT would wreck it.
    const { grade, warning } = gradeFor(media(8), brand, resolve, HLG_LUT);
    expect(grade.technicalLut).toBeNull();
    expect(warning).toMatch(/8 bits/);
  });

  it("converts HLG footage to Rec.709 instead of applying the log LUT, whatever the camera", () => {
    // TestVideo1: an iPhone 15 Pro clip in its default HDR mode is 10-bit HLG, not Apple Log.
    for (const camera of ["dji-action4-dlogm", "unknown"]) {
      const { grade, warning } = gradeFor(media(10, "arib-std-b67", camera), brand, resolve, HLG_LUT);
      expect(grade.technicalLut).toBe(HLG_LUT);
      expect(grade.toSdr).toBe(true);
      expect(warning).toBeNull();
    }
  });

  it("does not apply a log LUT to PQ footage and says it stays unconverted", () => {
    const { grade, warning } = gradeFor(media(10, "smpte2084"), brand, resolve, HLG_LUT);
    expect(grade.technicalLut).toBeNull();
    expect(warning).toMatch(/HDR/);
  });
});

describe("lutFilter", () => {
  it("tags converted HDR footage as Rec.709 so the encode and players treat it as SDR", () => {
    // Without the tags the reel stayed labelled HLG/BT.2020 after the conversion.
    const f = lutFilter({ camera: "unknown", technicalLut: HLG_LUT, creativeLut: null, toSdr: true });
    expect(f).toMatch(/lut3d=file='\/work\/hlg-to-rec709\.cube'/);
    expect(f).toMatch(/setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709$/);
    expect(lutFilter({ camera: "unknown", technicalLut: "/k/log.cube", creativeLut: null, toSdr: false })).not.toMatch(
      /setparams/,
    );
  });
});
