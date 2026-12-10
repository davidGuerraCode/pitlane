import { describe, expect, it } from "vitest";
import type { CaptionStyle, Word } from "../src/schemas.ts";
import { buildCaptions, remapWords } from "../src/stages/remap.ts";

const w = (text: string, start: number, end: number): Word => ({ text, start, end, probability: 0.8 });
const style: CaptionStyle = {
  fontFamily: "Helvetica Neue",
  fontFile: "",
  fontSize: 84,
  color: "#fff",
  highlightColor: "#ff0",
  strokeColor: "#000",
  strokeWidth: 10,
  bottomOffset: 420,
  combineWithinMs: 900,
};

describe("remapWords", () => {
  it("shifts words into the cut timeline", () => {
    const out = remapWords(
      [w("hola", 0.2, 0.6), w("ruta", 3.2, 3.5)],
      [
        { start: 0, end: 1 },
        { start: 3, end: 4 },
      ],
    );
    expect(out.map((x) => [x.text, +x.start.toFixed(3), +x.end.toFixed(3)])).toEqual([
      ["hola", 0.2, 0.6],
      ["ruta", 1.2, 1.5],
    ]);
  });

  it("drops words that straddle a cut", () => {
    expect(
      remapWords(
        [w("corte", 0.9, 1.1)],
        [
          { start: 0, end: 1 },
          { start: 3, end: 4 },
        ],
      ),
    ).toEqual([]);
  });

  it("places words on the frame-snapped output timeline when fps is given", () => {
    // keep 0–1.01 snaps to 0–1.0 (30 fps); 3.01–4 snaps to 3.0–4.0 → second range starts at output 1.0
    const out = remapWords(
      [w("ruta", 3.2, 3.5)],
      [
        { start: 0, end: 1.01 },
        { start: 3.01, end: 4 },
      ],
      30,
    );
    expect(+out[0]!.start.toFixed(3)).toBe(1.2);
  });

  it("drops words that were cut", () => {
    expect(
      remapWords(
        [w("eh", 1.5, 1.8)],
        [
          { start: 0, end: 1 },
          { start: 3, end: 4 },
        ],
      ),
    ).toEqual([]);
  });
});

describe("buildCaptions", () => {
  it("formats Remotion-style tokens and highlights vocabulary ignoring case and punctuation", () => {
    const c = buildCaptions(
      [w("Sale", 0, 0.3), w("desde", 0.3, 0.6), w("Madrid,", 0.6, 1.0)],
      style,
      ["madrid", "Tracer 9"],
      1.0,
    );
    expect(c.captions.map((x) => x.text)).toEqual(["Sale", " desde", " Madrid,"]);
    expect(c.captions.map((x) => x.highlight)).toEqual([false, false, true]);
    expect(c.captions[2]).toMatchObject({ startMs: 600, endMs: 1000, timestampMs: 600, confidence: 0.8 });
    expect(c.style).toEqual(style);
  });

  it("clamps every caption to the output duration", () => {
    const c = buildCaptions([w("fin", 0.9, 1.2)], style, [], 1.0);
    expect(c.captions[0]!.endMs).toBeLessThanOrEqual(1000);
  });
});
