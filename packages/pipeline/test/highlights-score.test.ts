import { describe, expect, it } from "vitest";
import { pickCandidates, scoreSeconds, speechDensity } from "../src/highlights/score.ts";
import type { Candidate, Signals } from "../src/schemas.ts";

/** Per-second scores: `base` everywhere, `value` inside each [start, end) plateau. */
function scores(seconds: number, plateaus: [number, number][], base = 0.1, value = 0.9): number[] {
  return Array.from({ length: seconds }, (_, s) => (plateaus.some(([a, b]) => s >= a && s < b) ? value : base));
}

/** Share of the candidate that lies inside [a, b). */
const inside = (c: Candidate, [a, b]: [number, number]) =>
  Math.max(0, Math.min(c.end, b) - Math.max(c.start, a)) / (c.end - c.start);

const byScore = (cs: Candidate[]) => [...cs].sort((x, y) => y.score - x.score);

describe("pickCandidates", () => {
  it("finds the three loud stretches of a 20-min ride and keeps them apart", () => {
    const plateaus: [number, number][] = [
      [60, 90],
      [400, 430],
      [900, 940],
    ];
    const cs = pickCandidates(scores(1200, plateaus), { durationSec: 1200, scenes: [] });
    const top = byScore(cs).slice(0, 3);
    for (const p of plateaus) expect(top.some((c) => inside(c, p) >= 0.8)).toBe(true);
    const sorted = [...cs].sort((a, b) => a.start - b.start);
    for (let i = 1; i < sorted.length; i++) expect(sorted[i]!.start).toBeGreaterThanOrEqual(sorted[i - 1]!.end + 5);
    for (const c of cs) {
      expect(c.end - c.start).toBeGreaterThanOrEqual(15);
      expect(c.end - c.start).toBeLessThanOrEqual(60);
    }
  });

  it("numbers candidates c1..cN in time order", () => {
    const cs = pickCandidates(
      scores(600, [
        [400, 430],
        [60, 90],
      ]),
      { durationSec: 600, scenes: [] },
    );
    expect(cs.map((c) => c.id)).toEqual(cs.map((_, i) => `c${i + 1}`));
    expect(cs.map((c) => c.start)).toEqual([...cs.map((c) => c.start)].sort((a, b) => a - b));
  });

  it("clamps a peak at the very start to the video and still gives a full-length clip", () => {
    const cs = pickCandidates(scores(300, [[0, 4]], 0.1, 1), { durationSec: 300, scenes: [] });
    const best = byScore(cs)[0]!;
    expect(best.start).toBe(0);
    expect(best.end - best.start).toBeGreaterThanOrEqual(15);
  });

  it("clamps a peak at the very end to the video's duration", () => {
    const cs = pickCandidates(scores(300, [[297, 300]], 0.1, 1), { durationSec: 299.4, scenes: [] });
    const best = byScore(cs)[0]!;
    expect(best.end).toBe(299.4);
    expect(best.end - best.start).toBeGreaterThanOrEqual(15);
  });

  it("returns the whole video as the one candidate when it is shorter than a clip", () => {
    const cs = pickCandidates(scores(9, [[2, 4]]), { durationSec: 8.6, scenes: [] });
    expect(cs).toEqual([expect.objectContaining({ id: "c1", start: 0, end: 8.6 })]);
  });

  it("starts a clip on a scene cut just inside it rather than mid-shot", () => {
    const cs = pickCandidates(scores(300, [[60, 90]]), { durationSec: 300, scenes: [61.5] });
    expect(byScore(cs)[0]!.start).toBe(61.5);
  });
});

const signals = (energy: number[], motion: number[], scenes: number[] = []): Signals => ({
  fps: 1,
  durationSec: energy.length,
  scenes,
  energy,
  motion,
});

describe("scoreSeconds", () => {
  it("scores a ride with no transcript from engine and motion alone", () => {
    const s = scoreSeconds(signals([0, 1, 1], [0, 0, 1]), null, "rodada-con-musica");
    expect(s[0]).toBe(0);
    expect(s[2]).toBeGreaterThan(s[1]!);
    expect(s[1]).toBeGreaterThan(0);
  });

  it("weights speech for a talking reel", () => {
    const quietTalk = scoreSeconds(signals([0.2, 0.2], [0, 0]), [1, 0], "reel-hablado");
    expect(quietTalk[0]).toBeGreaterThan(quietTalk[1]!);
  });

  it("rewards seconds near a scene cut", () => {
    const s = scoreSeconds(
      signals([0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5], [0, 0, 0, 0, 0, 0, 0], [1]),
      null,
      "rodada-con-musica",
    );
    expect(s[2]).toBeGreaterThan(s[6]!);
  });
});

describe("speechDensity", () => {
  it("counts words per second, scaled to the busiest second", () => {
    const w = (start: number) => ({ text: "a", start, end: start + 0.2, probability: 1 });
    expect(speechDensity([w(0.1), w(0.5), w(2.2)], 4)).toEqual([1, 0, 0.5, 0]);
  });
});
