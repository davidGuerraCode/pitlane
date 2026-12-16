/**
 * HLG (BT.2100, BT.2020 primaries) to SDR Rec.709 — the conversion an iPhone's default HDR video needs to look right
 * in an SDR reel. Generated as a 3D LUT so ffmpeg's lut3d can apply it (this ffmpeg has no zscale/tonemap path).
 *
 * Per pixel: HLG inverse OETF → OOTF for a 1000-nit display (γ 1.2) → scale so 203-nit reference white (BT.2408) is
 * 1.0 → soft-knee highlight roll-off on luminance (hue kept) → BT.2020 → BT.709 primaries, clipped → 2.4 gamma.
 */

type RGB = [number, number, number];

const A = 0.17883277;
const B = 1 - 4 * A;
const C = 0.5 - A * Math.log(4 * A);
/** BT.2100 HLG system gamma for a 1000-nit display. */
const GAMMA = 1.2;
const PEAK_NITS = 1000;
const REF_WHITE_NITS = 203;
/** Below this (in reference-white units) light passes unchanged; above it rolls off towards 1. */
const KNEE = 0.75;

/** BT.2087 linear BT.2020 → BT.709; each row's last term makes it sum to exactly 1 so greys stay grey. */
const M: [number, number, number][] = [
  [1.660491, -0.587641],
  [-0.12455, 1.1329],
  [-0.018151, -0.100579],
].map(([a, b]) => [a!, b!, 1 - a! - b!]);

const hlgInverseOetf = (e: number) => (e <= 0.5 ? (e * e) / 3 : (Math.exp((e - C) / A) + B) / 12);
const luma2020 = (c: RGB) => 0.2627 * c[0] + 0.678 * c[1] + 0.0593 * c[2];
const rollOff = (x: number) => (x <= KNEE ? x : KNEE + (1 - KNEE) * (1 - Math.exp(-(x - KNEE) / (1 - KNEE))));
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** One HLG-encoded R'G'B' (0–1) to Rec.709 gamma-2.4 R'G'B' (0–1). */
export function hlgToRec709(signal: RGB): RGB {
  const scene = signal.map((e) => hlgInverseOetf(clamp01(e))) as RGB;
  const ys = luma2020(scene);
  const display = scene.map((v) => (ys > 0 ? ys ** (GAMMA - 1) * v : 0)) as RGB;
  const rel = display.map((v) => (v * PEAK_NITS) / REF_WHITE_NITS) as RGB;
  const y = luma2020(rel);
  const k = y > 0 ? rollOff(y) / y : 0;
  return M.map(
    (row) => clamp01(row[0]! * rel[0] * k + row[1]! * rel[1] * k + row[2]! * rel[2] * k) ** (1 / 2.4),
  ) as RGB;
}

/** The conversion as a `.cube` 3D LUT (red varies fastest), ready for ffmpeg `lut3d`. */
export function hlgToRec709Cube(size = 33): string {
  const lines = ['TITLE "Pitlane HLG to Rec.709"', `LUT_3D_SIZE ${size}`];
  const step = 1 / (size - 1);
  for (let b = 0; b < size; b++) {
    for (let g = 0; g < size; g++) {
      for (let r = 0; r < size; r++) {
        lines.push(
          hlgToRec709([r * step, g * step, b * step])
            .map((v) => v.toFixed(6))
            .join(" "),
        );
      }
    }
  }
  return `${lines.join("\n")}\n`;
}
