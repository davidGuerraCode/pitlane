import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ingestStage } from "../src/stages/ingest.ts";
import { transcribeArgs, transcribeStage } from "../src/stages/transcribe.ts";
import { makeContext, runPipeline } from "../src/runner.ts";
import { TranscriptSchema } from "../src/schemas.ts";
import { fixtureProject } from "./helpers/fixture.ts";

process.env.PITLANE_WHISPER_MODEL ??= "mlx-community/whisper-base-mlx";

describe("transcribeArgs", () => {
  it("passes brand vocabulary as --prompt and the model from env", async () => {
    const { root, dir } = await fixtureProject();
    const brandFile = join(root, "brand-kit", "brand.yaml");
    await writeFile(brandFile, (await readFile(brandFile, "utf8")).replace("vocabulary: []", "vocabulary: [Tracer 9, Navacerrada]"));
    const ctx = await makeContext(dir, "transcribe");
    const args = transcribeArgs(ctx, "/w/audio.wav", "/w/transcript.json");
    expect(args).toContain("--prompt");
    expect(args[args.indexOf("--prompt") + 1]).toBe("Tracer 9, Navacerrada");
    expect(args[args.indexOf("--model") + 1]).toBe("mlx-community/whisper-base-mlx");
    expect(args[args.indexOf("--language") + 1]).toBe("es");
  });

  it("omits --prompt when vocabulary is empty", async () => {
    const { dir } = await fixtureProject();
    const ctx = await makeContext(dir, "transcribe");
    expect(transcribeArgs(ctx, "/a.wav", "/t.json")).not.toContain("--prompt");
  });
});

describe("transcribe language", () => {
  it("comes from project.yaml, not from per-run options", async () => {
    const { dir } = await fixtureProject();
    await runPipeline(dir, [ingestStage], {});
    const { readState, writeState } = await import("../src/state.ts");
    expect((await readState(dir)).language).toBe("es");
    await writeState(dir, { ...(await readState(dir)), language: "en" });
    const parts = await transcribeStage.inputs(await makeContext(dir, "transcribe"));
    expect(parts).toContain("en");
    expect(parts).not.toContain("es");
  });
});

describe("transcribeStage", () => {
  it("writes sorted word timestamps that contain the spoken words", async () => {
    const { dir } = await fixtureProject();
    const state = await runPipeline(dir, [ingestStage, transcribeStage], { retries: 0 });
    expect(state.stages.transcribe?.error ?? null).toBeNull();
    const t = TranscriptSchema.parse(JSON.parse(await readFile(join(dir, "02_work", "transcript.json"), "utf8")));
    expect(t.words.length).toBeGreaterThan(10);
    for (const [i, w] of t.words.entries()) {
      expect(w.start).toBeLessThan(w.end);
      if (i > 0) expect(w.start).toBeGreaterThanOrEqual(t.words[i - 1]!.start);
    }
    expect(t.words.map((w) => w.text).join(" ").toLowerCase()).toContain("madrid");
  });
});
