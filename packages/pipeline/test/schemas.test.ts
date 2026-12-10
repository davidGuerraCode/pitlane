import { describe, expect, it } from "vitest";
import { AudioPlanSchema, CutsSchema, TranscriptSchema } from "../src/schemas.ts";

describe("CutsSchema", () => {
  it("rejects a range with end <= start", () => {
    const r = CutsSchema.safeParse({
      keep: [{ start: 1, end: 1 }],
      removed: [],
      outputDurationSec: 0,
    });
    expect(r.success).toBe(false);
  });

  it("rejects overlapping keep ranges", () => {
    const r = CutsSchema.safeParse({
      keep: [
        { start: 0, end: 2 },
        { start: 1.5, end: 3 },
      ],
      removed: [],
      outputDurationSec: 3.5,
    });
    expect(r.success).toBe(false);
  });

  it("rejects unsorted keep ranges", () => {
    const r = CutsSchema.safeParse({
      keep: [
        { start: 4, end: 5 },
        { start: 0, end: 1 },
      ],
      removed: [],
      outputDurationSec: 2,
    });
    expect(r.success).toBe(false);
  });

  it("accepts sorted, disjoint keep ranges", () => {
    const r = CutsSchema.safeParse({
      keep: [
        { start: 0, end: 1 },
        { start: 2, end: 3 },
      ],
      removed: [{ range: { start: 1, end: 2 }, reason: "silence" }],
      outputDurationSec: 2,
    });
    expect(r.success).toBe(true);
  });
});

describe("TranscriptSchema", () => {
  it("parses a minimal Spanish transcript", () => {
    const t = TranscriptSchema.parse({
      language: "es",
      model: "x",
      words: [{ text: "hola", start: 0, end: 0.4, probability: 0.9 }],
    });
    expect(t.words[0]?.text).toBe("hola");
  });
});

describe("AudioPlanSchema", () => {
  it("defaults targetLufs to -14 and truePeakDb to -1.5", () => {
    const a = AudioPlanSchema.parse({
      music: null,
      duck: { threshold: 0.05, ratio: 8, attackMs: 20, releaseMs: 300 },
    });
    expect(a.targetLufs).toBe(-14);
    expect(a.truePeakDb).toBe(-1.5);
  });
});
