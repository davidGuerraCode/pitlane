import { describe, expect, it } from "vitest";
import { buildCaptions, remapWords } from "../src/stages/remap.ts";
import type { CaptionStyle, Word } from "../src/schemas.ts";

const w = (text: string, start: number, end: number): Word => ({ text, start, end, probability: 0.8 });
const style: CaptionStyle = {
  fontFamily: "Helvetica Neue", fontFile: "", fontSize: 84, color: "#fff", highlightColor: "#ff0",
  strokeColor: "#000", strokeWidth: 10, bottomOffset: 420, combineWithinMs: 900,
};

describe("remapWords", () => {
  it("shifts words into the cut timeline", () => {
    const out = remapWords([w("hola", 0.2, 0.6), w("ruta", 3.2, 3.5)], [{ start: 0, end: 1 }, { start: 3, end: 4 }]);
    expect(out.map((x) => [x.text, +x.start.toFixed(3), +x.end.toFixed(3)])).toEqual([
      ["hola", 0.2, 0.6],
      ["ruta", 1.2, 1.5],
    ]);
  });

  it("drops words that straddle a cut", () => {
    expect(remapWords([w("corte", 0.9, 1.1)], [{ start: 0, end: 1 }, { start: 3, end: 4 }])).toEqual([]);
  });

  it("drops words that were cut", () => {
    expect(remapWords([w("eh", 1.5, 1.8)], [{ start: 0, end: 1 }, { start: 3, end: 4 }])).toEqual([]);
  });
});

describe("buildCaptions", () => {
  it("formats Remotion-style tokens and highlights vocabulary ignoring case and punctuation", () => {
    const c = buildCaptions([w("Sale", 0, 0.3), w("desde", 0.3, 0.6), w("Madrid,", 0.6, 1.0)], style, ["madrid", "Tracer 9"], 1.0);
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
