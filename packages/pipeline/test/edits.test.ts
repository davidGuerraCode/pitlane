import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { applyCaptionText, applyEditsToKeep, saveEdits } from "../src/edits.ts";
import { computeInputHash, makeContext } from "../src/runner.ts";
import type { Caption, Edits, Word } from "../src/schemas.ts";
import { captionsStage } from "../src/stages/captions.ts";
import { cutSilencesStage } from "../src/stages/cut-silences.ts";
import { keptWords, remapWords } from "../src/stages/remap.ts";
import { emptyProject } from "./helpers/fixture.ts";

const edits = (e: Partial<Edits>): Edits => ({
  removed: [],
  restored: [],
  captionText: [],
  reframe: { offsetX: 0 },
  storyRanges: null,
  ...e,
});
const r = (start: number, end: number) => ({ start, end });
const w = (text: string, start: number, end: number): Word => ({ text, start, end, probability: 1 });

describe("applyEditsToKeep", () => {
  it("cuts a manually deleted span out of a kept range", () => {
    expect(applyEditsToKeep([r(0, 10)], edits({ removed: [r(2, 3)] }))).toEqual([r(0, 2), r(3, 10)]);
  });

  it("brings back a span the automatic cut removed (a retake the user wants)", () => {
    expect(applyEditsToKeep([r(0, 2), r(5, 8)], edits({ restored: [r(2, 5)] }))).toEqual([r(0, 8)]);
  });

  it("lets a manual cut win over a restore where they overlap", () => {
    expect(applyEditsToKeep([], edits({ removed: [r(4, 6)], restored: [r(3, 7)] }))).toEqual([r(3, 4), r(6, 7)]);
  });
});

describe("applyCaptionText", () => {
  const cap = (startMs: number, text: string, highlight = false): Caption => ({
    text,
    startMs,
    endMs: startMs + 300,
    timestampMs: startMs,
    confidence: 0.9,
    highlight,
  });

  it("keeps a caption fix on the same word after a later cut moves the captions", () => {
    // Fix " madrid" at source 12.3 s, then cut a word at 5 s: every caption shifts earlier in the output.
    const words = [w("Hola", 1, 1.3), w("ruta", 5, 5.4), w("madrid", 12.3, 12.8)];
    const fix = edits({ captionText: [{ sourceMs: 12300, text: " Madrid" }] });
    const render = (keep: { start: number; end: number }[]) => {
      const kept = keptWords(words, keep);
      const caps = remapWords(kept, keep).map((x, i) => cap(Math.round(x.start * 1000), ` ${x.text}`, i === 2));
      return applyCaptionText(caps, kept, fix).map((c) => c.text);
    };
    expect(render([r(0, 20)])).toEqual([" Hola", " ruta", " Madrid"]);
    expect(render([r(0, 4.9), r(5.5, 20)])).toEqual([" Hola", " Madrid"]);
  });
});

describe("edits.json as a stage input", () => {
  it("re-runs cut-silences and captions when the user edits, and only then", async () => {
    const { dir } = await emptyProject();
    const work = join(dir, "02_work");
    await writeFile(join(work, "media.json"), "{}");
    await writeFile(join(work, "transcript.json"), "{}");
    await writeFile(join(work, "cuts.json"), "{}");
    const hashes = async () =>
      Promise.all(
        [cutSilencesStage, captionsStage].map(async (s) => computeInputHash(s, await makeContext(dir, s.name))),
      );
    const before = await hashes();
    expect(await hashes()).toEqual(before);
    await saveEdits(dir, edits({ removed: [r(1, 2)] }));
    const after = await hashes();
    expect(after[0]).not.toBe(before[0]);
    expect(after[1]).not.toBe(before[1]);
  });
});
