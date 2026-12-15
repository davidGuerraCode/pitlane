import type { Cuts, Edits, Word } from "@pitlane/pipeline";
import { describe, expect, it } from "vitest";
import { rangeForSelection, toggleCut, wordStates } from "../src/model/transcript.ts";

const w = (text: string, start: number, end: number): Word => ({ text, start, end, probability: 1 });
const words = [w("Eh,", 0, 0.4), w("la", 1, 1.2), w("ruta", 1.2, 1.6), w("de", 1.6, 1.8), w("hoy", 1.8, 2.2)];
const cuts = (keep: { start: number; end: number }[]): Cuts => ({
  keep,
  removed: [],
  outputDurationSec: 0,
  untranscribed: [],
});
const none: Edits = { removed: [], restored: [], captionText: [], reframe: { offsetX: 0 }, storyRanges: null };

describe("wordStates", () => {
  it("tells apart words the pipeline cut, words the user cut and words the user brought back", () => {
    const edits: Edits = {
      removed: [{ start: 1.6, end: 1.8 }],
      restored: [{ start: 0, end: 0.4 }],
      captionText: [],
      reframe: { offsetX: 0 },
      storyRanges: null,
    };
    const states = wordStates(
      words,
      cuts([
        { start: 0, end: 0.4 },
        { start: 1, end: 1.6 },
        { start: 1.8, end: 2.2 },
      ]),
      edits,
    );
    expect(states.map((s) => s.state)).toEqual(["restored", "kept", "kept", "manual-cut", "kept"]);
    expect(wordStates(words, cuts([{ start: 1, end: 2.2 }]), none)[0]!.state).toBe("auto-cut");
  });

  it("treats every word as kept before cut-silences has run", () => {
    expect(new Set(wordStates(words, null, none).map((s) => s.state))).toEqual(new Set(["kept"]));
  });
});

describe("cutting and restoring", () => {
  it("cuts a selection from the first word's start to the last word's end, across keep ranges", () => {
    const r = rangeForSelection(words, 3, 1);
    expect(r).toEqual({ start: 1, end: 1.8 });
    expect(toggleCut(none, r, true).removed).toEqual([{ start: 1, end: 1.8 }]);
  });

  it("undoes a manual cut by removing it, and keeps an automatic cut by adding a restore", () => {
    const manual: Edits = { ...none, removed: [{ start: 1, end: 1.8 }] };
    expect(toggleCut(manual, { start: 1.2, end: 1.6 }, false).removed).toEqual([]);
    const restored = toggleCut(none, { start: 0, end: 0.4 }, false);
    expect(restored.restored).toEqual([{ start: 0, end: 0.4 }]);
    expect(restored.removed).toEqual([]);
  });
});
