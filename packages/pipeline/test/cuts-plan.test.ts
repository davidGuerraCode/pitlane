import { describe, expect, it } from "vitest";
import { CutsSchema, type Word } from "../src/schemas.ts";
import { parseAutoEditorV1, planCuts } from "../src/stages/cuts-plan.ts";

const w = (text: string, start: number, end: number): Word => ({ text, start, end, probability: 0.9 });
const FILLERS = ["eh", "ehh", "em", "este", "mmm", "o sea", "pues"];
const round = (r: { start: number; end: number }[]) =>
  r.map((x) => ({ start: +x.start.toFixed(3), end: +x.end.toFixed(3) }));

describe("planCuts", () => {
  it("removes fillers and silences with padding clipped to the clip", () => {
    const cuts = planCuts({
      words: [w("hola", 0, 0.4), w("eh", 1.0, 1.2), w("amigos", 2.5, 3.0)],
      loud: [{ start: 0, end: 3 }],
      durationSec: 3.0,
      fillers: FILLERS,
    });
    expect(round(cuts.keep)).toEqual([
      { start: 0, end: 0.48 },
      { start: 2.42, end: 3.0 },
    ]);
    const reasons = cuts.removed.map((r) => r.reason);
    expect(reasons).toContain("filler");
    expect(reasons).toContain("silence");
    expect(CutsSchema.safeParse(cuts).success).toBe(true);
  });

  it("removes the multi-word filler 'o sea' but keeps the word 'osea'", () => {
    const words = [
      w("Bueno,", 0, 0.4),
      w("o", 0.5, 0.6),
      w("sea,", 0.6, 0.8),
      w("osea", 0.9, 1.2),
      w("vamos", 1.3, 1.7),
    ];
    const cuts = planCuts({ words, loud: [{ start: 0, end: 2 }], durationSec: 2, fillers: FILLERS });
    const filler = cuts.removed.filter((r) => r.reason === "filler");
    expect(filler).toHaveLength(1);
    expect(filler[0]!.range.start).toBeCloseTo(0.5, 2);
    expect(filler[0]!.range.end).toBeCloseTo(0.8, 2);
    const kept = (t: number) => cuts.keep.some((k) => k.start <= t && t <= k.end);
    expect(kept(1.0)).toBe(true); // osea
  });

  it("drops an abandoned take whose words the next sentence repeats", () => {
    const words = [
      w("la", 0, 0.2),
      w("ruta", 0.2, 0.5),
      w("de", 0.5, 0.7),
      w("hoy", 0.7, 1.0),
      w("la", 2.0, 2.2),
      w("ruta", 2.2, 2.5),
      w("de", 2.5, 2.7),
      w("hoy", 2.7, 3.0),
      w("sale", 3.0, 3.3),
      w("desde", 3.3, 3.6),
      w("madrid", 3.6, 4.0),
    ];
    const cuts = planCuts({ words, loud: [{ start: 0, end: 4 }], durationSec: 4, fillers: FILLERS });
    const retake = cuts.removed.filter((r) => r.reason === "retake");
    expect(retake).toHaveLength(1);
    expect(retake[0]!.range.start).toBeCloseTo(0, 2);
    expect(retake[0]!.range.end).toBeCloseTo(1.0, 2);
    expect(cuts.keep[0]!.start).toBeGreaterThan(1.0);
  });

  it("detects a retake when the abandoned take starts with a stray token and a filler", () => {
    const words = [
      w("E,", 3.62, 4.14),
      w("este,", 4.32, 4.6),
      w("la", 4.82, 4.94),
      w("ruta", 4.94, 5.16),
      w("de", 5.16, 5.32),
      w("hoy.", 5.32, 5.48),
      w("La", 6.98, 7.5),
      w("ruta", 7.5, 7.76),
      w("de", 7.76, 7.92),
      w("hoy", 7.92, 8.02),
      w("sale", 8.02, 8.28),
    ];
    const cuts = planCuts({
      words,
      loud: [
        { start: 3.6, end: 5.5 },
        { start: 6.95, end: 8.3 },
      ],
      durationSec: 9,
      fillers: FILLERS,
    });
    expect(cuts.keep).toHaveLength(1);
    expect(cuts.keep[0]!.start).toBeGreaterThan(6.8);
  });

  it("keeps parallel sentences that only share their opening words", () => {
    const words = [
      w("Vamos", 0, 0.3),
      w("a", 0.3, 0.4),
      w("la", 0.4, 0.5),
      w("sierra.", 0.5, 1.0),
      w("Vamos", 2.0, 2.3),
      w("a", 2.3, 2.4),
      w("la", 2.4, 2.5),
      w("playa.", 2.5, 3.0),
    ];
    const cuts = planCuts({ words, loud: [{ start: 0, end: 3 }], durationSec: 3, fillers: FILLERS });
    expect(cuts.removed.filter((r) => r.reason === "retake")).toEqual([]);
  });

  it("treats a take cut off mid-word as a retake", () => {
    const words = [
      w("la", 0, 0.2),
      w("ruta", 0.2, 0.5),
      w("de", 0.5, 0.7),
      w("ho-", 0.7, 0.85),
      w("la", 2.0, 2.2),
      w("ruta", 2.2, 2.5),
      w("de", 2.5, 2.7),
      w("hoy", 2.7, 3.0),
      w("sale", 3.0, 3.3),
    ];
    const cuts = planCuts({ words, loud: [{ start: 0, end: 3.4 }], durationSec: 3.4, fillers: FILLERS });
    expect(cuts.removed.filter((r) => r.reason === "retake")).toHaveLength(1);
  });

  it("keeps long loud stretches Whisper did not transcribe and reports them", () => {
    // Whisper stopped after the first sentence; the speech at 3.6–5.5 s and 7.0–9.6 s has no words.
    const words = [w("Hola", 0, 0.2), w("a", 0.2, 0.34), w("todos,", 0.34, 0.56), w("canal.", 1.62, 2.2)];
    const loud = [
      { start: 0, end: 2.2 },
      { start: 3.6, end: 5.5 },
      { start: 7.0, end: 9.6 },
    ];
    const cuts = planCuts({ words, loud, durationSec: 10.8, fillers: FILLERS });
    expect(round(cuts.untranscribed)).toEqual([
      { start: 3.6, end: 5.5 },
      { start: 7.0, end: 9.6 },
    ]);
    const kept = (t: number) => cuts.keep.some((k) => k.start <= t && t <= k.end);
    expect(kept(4.5)).toBe(true);
    expect(kept(8.0)).toBe(true);
    expect(CutsSchema.safeParse(cuts).success).toBe(true);
  });

  it("still cuts short untranscribed noise and never restores removed fillers or retakes", () => {
    const words = [
      w("E,", 3.62, 4.14),
      w("este,", 4.32, 4.6),
      w("la", 4.82, 4.94),
      w("ruta", 4.94, 5.16),
      w("de", 5.16, 5.32),
      w("hoy.", 5.32, 5.48),
      w("La", 6.98, 7.5),
      w("ruta", 7.5, 7.76),
      w("de", 7.76, 7.92),
      w("hoy", 7.92, 8.02),
      w("sale", 8.02, 8.28),
    ];
    const loud = [
      { start: 1.0, end: 1.4 }, // a cough: below the 1 s threshold
      { start: 3.62, end: 5.48 }, // the abandoned take: has words, stays removed
      { start: 6.98, end: 8.28 },
    ];
    const cuts = planCuts({ words, loud, durationSec: 9, fillers: FILLERS });
    expect(cuts.untranscribed).toEqual([]);
    expect(cuts.keep.some((k) => k.start < 1.4 && k.end > 1.0)).toBe(false);
    expect(cuts.keep.some((k) => k.start < 5.4 && k.end > 4.0)).toBe(false);
  });

  it("keeps loud regions when there is no speech", () => {
    const cuts = planCuts({ words: [], loud: [{ start: 1, end: 3 }], durationSec: 5, fillers: FILLERS });
    expect(cuts.keep).toEqual([{ start: 1, end: 3 }]);
    expect(cuts.outputDurationSec).toBe(2);
  });

  it("trims silent padding down to a 30 ms minimum so soft word starts survive", () => {
    const cuts = planCuts({
      words: [w("hola", 1.0, 1.5)],
      loud: [{ start: 1.0, end: 1.5 }],
      durationSec: 3,
      fillers: FILLERS,
    });
    expect(round(cuts.keep)).toEqual([{ start: 0.97, end: 1.53 }]);
  });

  it("outputDurationSec equals the sum of keep lengths", () => {
    const cuts = planCuts({
      words: [w("uno", 0, 0.3), w("dos", 1.5, 1.8), w("tres", 3, 3.4)],
      loud: [{ start: 0, end: 4 }],
      durationSec: 4,
      fillers: FILLERS,
    });
    const sum = cuts.keep.reduce((s, k) => s + (k.end - k.start), 0);
    expect(cuts.outputDurationSec).toBeCloseTo(sum, 6);
  });

  it("property: keep is sorted, disjoint, never splits or includes a removed word", () => {
    let seed = 42;
    const rand = () => {
      seed = (seed * 1103515245 + 12345) % 2 ** 31;
      return seed / 2 ** 31;
    };
    const vocab = ["hola", "ruta", "eh", "este", "moto", "curva", "o", "sea", "pues", "sierra"];
    for (let iter = 0; iter < 200; iter++) {
      const words: Word[] = [];
      let t = rand() * 0.5;
      const n = 1 + Math.floor(rand() * 25);
      for (let i = 0; i < n; i++) {
        const d = 0.05 + rand() * 0.5;
        words.push(w(vocab[Math.floor(rand() * vocab.length)]!, t, t + d));
        t += d + (rand() < 0.2 ? 0.4 + rand() * 1.5 : rand() * 0.1);
      }
      const durationSec = t + 0.3;
      const cuts = planCuts({ words, loud: [{ start: 0, end: durationSec }], durationSec, fillers: FILLERS });
      expect(CutsSchema.safeParse(cuts).success).toBe(true);
      const removedWords = cuts.removed.filter((r) => r.reason !== "silence").map((r) => r.range);
      for (const k of cuts.keep) {
        for (const word of words) {
          // no boundary strictly inside any word
          expect(k.start > word.start && k.start < word.end).toBe(false);
          expect(k.end > word.start && k.end < word.end).toBe(false);
        }
        for (const r of removedWords) {
          const overlap = Math.min(k.end, r.end) - Math.max(k.start, r.start);
          expect(overlap).toBeLessThanOrEqual(1e-9);
        }
      }
    }
  });
});

describe("parseAutoEditorV1", () => {
  it("converts speed-1 chunks to loud ranges in seconds", () => {
    const r = parseAutoEditorV1({
      version: "1",
      timebase: "30/1",
      chunks: [
        [0, 27, 1],
        [27, 73, 99999],
        [73, 132, 1],
      ],
    });
    expect(round(r)).toEqual([
      { start: 0, end: 0.9 },
      { start: 2.433, end: 4.4 },
    ]);
  });

  it("rejects an unknown format", () => {
    expect(() => parseAutoEditorV1({ version: "3" })).toThrow(/auto-editor/);
  });
});
