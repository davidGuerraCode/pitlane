import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { applyCaptionText, applyEditsToKeep, saveEdits } from "../src/edits.ts";
import { computeInputHash, makeContext } from "../src/runner.ts";
import type { Caption, Edits } from "../src/schemas.ts";
import { captionsStage } from "../src/stages/captions.ts";
import { cutSilencesStage } from "../src/stages/cut-silences.ts";
import { emptyProject } from "./helpers/fixture.ts";

const edits = (e: Partial<Edits>): Edits => ({ removed: [], restored: [], captionText: [], ...e });
const r = (start: number, end: number) => ({ start, end });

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

  it("replaces the text of the caption with that startMs and keeps its highlight", () => {
    const out = applyCaptionText(
      [cap(0, " Hola"), cap(300, " madrid", true)],
      edits({
        captionText: [
          { startMs: 300, text: " Madrid" },
          { startMs: 999, text: " nada" },
        ],
      }),
    );
    expect(out.map((c) => [c.text, c.highlight])).toEqual([
      [" Hola", false],
      [" Madrid", true],
    ]);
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
