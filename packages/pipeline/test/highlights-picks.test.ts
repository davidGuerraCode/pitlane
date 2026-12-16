import { describe, expect, it } from "vitest";
import { fallbackHighlights, validateHighlights } from "../src/highlights/picks.ts";
import type { Candidates, Highlights } from "../src/schemas.ts";

const candidates: Candidates = {
  candidates: [
    { id: "c1", start: 10, end: 40, score: 0.4, reasons: ["motor fuerte"] },
    { id: "c2", start: 100, end: 130, score: 0.9, reasons: [] },
    { id: "c3", start: 300, end: 345, score: 0.7, reasons: ["mucho movimiento"] },
    { id: "c4", start: 500, end: 520, score: 0.8, reasons: [] },
  ],
};
const pick = (candidateId: string, start: number, end: number) => ({ candidateId, start, end, hook: "h", title: "t" });
const picks = (...p: Highlights["picks"]): Highlights => ({ picks: p, approved: false });

describe("validateHighlights", () => {
  it("accepts picks inside their candidate, trimmed or nudged by up to 2 s", () => {
    expect(validateHighlights(picks(pick("c2", 98, 120), pick("c3", 310, 345)), candidates)).toBeNull();
  });

  it("rejects a pick that strays outside its candidate", () => {
    expect(validateHighlights(picks(pick("c2", 100, 160)), candidates)).toMatch(/fuera de los candidatos/);
  });

  it("rejects a pick naming a candidate that does not exist", () => {
    expect(validateHighlights(picks(pick("c9", 0, 20)), candidates)).toMatch(/c9/);
  });

  it("rejects the same candidate picked twice", () => {
    expect(validateHighlights(picks(pick("c2", 100, 115), pick("c2", 115, 130)), candidates)).toMatch(/repetido/);
  });
});

describe("fallbackHighlights", () => {
  it("picks the three best-scored candidates in time order, unapproved", () => {
    const h = fallbackHighlights(candidates, "Ruta");
    expect(h.approved).toBe(false);
    expect(h.picks.map((p) => p.candidateId)).toEqual(["c2", "c3", "c4"]);
    expect(h.picks[0]).toMatchObject({ start: 100, end: 130, title: "Ruta — 1" });
    expect(validateHighlights(h, candidates)).toBeNull();
  });
});
