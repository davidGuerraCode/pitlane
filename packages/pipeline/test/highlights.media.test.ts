import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { runPipeline } from "../src/runner.ts";
import { CandidatesSchema, SignalsSchema } from "../src/schemas.ts";
import { highlightsStage } from "../src/stages/highlights.ts";
import { ingestStage } from "../src/stages/ingest.ts";
import { transcribeStage } from "../src/stages/transcribe.ts";
import { fixtureProject } from "./helpers/fixture.ts";

process.env.PITLANE_WHISPER_MODEL ??= "mlx-community/whisper-base-mlx";

describe("highlightsStage on the fixture", () => {
  it("writes valid signals and candidates, then is up to date on a second run", async () => {
    const { dir } = await fixtureProject();
    const stages = [ingestStage, transcribeStage, highlightsStage];
    const state = await runPipeline(dir, stages, { retries: 0 });
    expect(state.stages.highlights?.error ?? null).toBeNull();
    const work = join(dir, "02_work");
    const signals = SignalsSchema.parse(JSON.parse(await readFile(join(work, "signals.json"), "utf8")));
    const { candidates } = CandidatesSchema.parse(JSON.parse(await readFile(join(work, "candidates.json"), "utf8")));
    expect(signals.energy.length).toBe(Math.ceil(signals.durationSec));
    expect(candidates.length).toBeGreaterThan(0);
    for (const c of candidates) expect(c.end).toBeLessThanOrEqual(signals.durationSec);

    const events: string[] = [];
    await runPipeline(dir, stages, { retries: 0, onEvent: (e) => e.stage === "highlights" && events.push(e.type) });
    expect(events).toEqual(["skip"]);
  });
});
