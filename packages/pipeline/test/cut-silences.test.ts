import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ingestStage } from "../src/stages/ingest.ts";
import { transcribeStage } from "../src/stages/transcribe.ts";
import { cutSilencesStage } from "../src/stages/cut-silences.ts";
import { runPipeline } from "../src/runner.ts";
import { CutsSchema, MediaSchema } from "../src/schemas.ts";
import { fixtureProject } from "./helpers/fixture.ts";

process.env.PITLANE_WHISPER_MODEL ??= "mlx-community/whisper-base-mlx";

describe("cutSilencesStage on the fixture", () => {
  it("removes the filler-led abandoned take and the long silences", async () => {
    const { dir } = await fixtureProject();
    const state = await runPipeline(dir, [ingestStage, transcribeStage, cutSilencesStage], { retries: 0 });
    expect(state.stages["cut-silences"]?.error ?? null).toBeNull();
    const work = join(dir, "02_work");
    const cuts = CutsSchema.parse(JSON.parse(await readFile(join(work, "cuts.json"), "utf8")));
    const media = MediaSchema.parse(JSON.parse(await readFile(join(work, "media.json"), "utf8")));
    expect(cuts.removed.some((r) => r.reason === "retake")).toBe(true);
    expect(cuts.outputDurationSec).toBeLessThan(media.durationSec - 3);
    // The retake ("E, este, la ruta de hoy" ≈ 3.6–5.5 s) is entirely cut.
    expect(cuts.keep.some((k) => k.start < 5.0 && k.end > 4.0)).toBe(false);
    await expect(readFile(join(work, "loudness.json"), "utf8")).resolves.toContain('"chunks"');
  });
});
