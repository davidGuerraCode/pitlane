import { describe, expect, it } from "vitest";
import { hlgToRec709, hlgToRec709Cube } from "../src/hlg.ts";

const grey = (v: number) => hlgToRec709([v, v, v]);

describe("hlgToRec709", () => {
  it("keeps black black and greys neutral", () => {
    expect(grey(0)).toEqual([0, 0, 0]);
    for (const v of [0.1, 0.3, 0.5, 0.75, 1]) {
      const [r, g, b] = grey(v);
      expect(Math.abs(r - g)).toBeLessThan(1e-6);
      expect(Math.abs(g - b)).toBeLessThan(1e-6);
    }
  });

  it("puts HLG reference white (75 %) near the top of SDR without clipping highlights", () => {
    // BT.2408: 75 % HLG is 203-nit reference white; it should read as white in SDR, with room above for highlights.
    expect(grey(0.75)[0]).toBeGreaterThan(0.93);
    expect(grey(0.75)[0]).toBeLessThan(0.99);
    expect(grey(1)[0]).toBeGreaterThan(grey(0.75)[0]);
    expect(grey(1)[0]).toBeLessThanOrEqual(1);
  });

  it("gets brighter as the signal does", () => {
    let last = -1;
    for (let v = 0; v <= 1.0001; v += 0.02) {
      const y = grey(v)[0];
      expect(y).toBeGreaterThanOrEqual(last);
      last = y;
    }
  });

  it("brings BT.2020 colours outside Rec.709 back into range", () => {
    for (const c of [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
      [0.9, 0.1, 0.6],
    ] as [number, number, number][]) {
      for (const x of hlgToRec709(c)) {
        expect(x).toBeGreaterThanOrEqual(0);
        expect(x).toBeLessThanOrEqual(1);
      }
    }
  });
});

describe("hlgToRec709Cube", () => {
  it("writes a .cube ffmpeg's lut3d reads: size header, red varying fastest", () => {
    const lines = hlgToRec709Cube(5).trim().split("\n");
    expect(lines).toContain("LUT_3D_SIZE 5");
    const data = lines.filter((l) => /^[\d.]+ [\d.]+ [\d.]+$/.test(l));
    expect(data).toHaveLength(125);
    expect(data[0]).toBe("0.000000 0.000000 0.000000");
    // Second entry: red = 0.25, green = blue = 0 → a red, so red is the largest channel.
    const [r, g, b] = data[1]!.split(" ").map(Number) as [number, number, number];
    expect(r).toBeGreaterThan(g);
    expect(r).toBeGreaterThan(b);
  });
});
