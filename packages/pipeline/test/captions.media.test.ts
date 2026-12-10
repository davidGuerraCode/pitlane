import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { runPipeline } from "../src/runner.ts";
import { CaptionsSchema, CutsSchema } from "../src/schemas.ts";
import { captionsStage } from "../src/stages/captions.ts";
import { cutSilencesStage } from "../src/stages/cut-silences.ts";
import { ingestStage } from "../src/stages/ingest.ts";
import { transcribeStage } from "../src/stages/transcribe.ts";
import { fixtureProject } from "./helpers/fixture.ts";

process.env.PITLANE_WHISPER_MODEL ??= "mlx-community/whisper-base-mlx";

describe("captionsStage on the fixture", () => {
  it("writes captions inside the cut timeline with brand vocabulary highlighted", async () => {
    const { root, dir } = await fixtureProject();
    const brandFile = join(root, "brand-kit", "brand.yaml");
    await writeFile(brandFile, (await readFile(brandFile, "utf8")).replace("vocabulary: []", "vocabulary: [Madrid]"));
    const state = await runPipeline(dir, [ingestStage, transcribeStage, cutSilencesStage, captionsStage], {
      retries: 0,
    });
    expect(state.stages.captions?.error ?? null).toBeNull();
    const work = join(dir, "02_work");
    const cuts = CutsSchema.parse(JSON.parse(await readFile(join(work, "cuts.json"), "utf8")));
    const c = CaptionsSchema.parse(JSON.parse(await readFile(join(work, "captions.json"), "utf8")));
    for (const cap of c.captions) expect(cap.endMs).toBeLessThanOrEqual(cuts.outputDurationSec * 1000);
    // Whisper casing varies by voice/model ("Madrid" vs "madrid"); highlighting is case-insensitive.
    const madrid = c.captions.find((x) => x.text.toLowerCase().includes("madrid"));
    expect(madrid, c.captions.map((x) => x.text).join("")).toBeDefined();
    expect(madrid?.highlight).toBe(true);
    // the cut retake "E, este" never reaches the captions
    expect(c.captions.some((x) => x.text.trim().toLowerCase().startsWith("este"))).toBe(false);
  });
});
