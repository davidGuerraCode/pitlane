import { join, resolve } from "node:path";
import { run } from "../exec.ts";
import { readJson, writeJson } from "../io.ts";
import type { Stage, StageContext } from "../runner.ts";
import { TranscriptSchema } from "../schemas.ts";
import { loadMedia, mediaFile } from "./ingest.ts";

export const DEFAULT_WHISPER_MODEL = "mlx-community/whisper-large-v3-turbo";

const workersDir = () => process.env.PITLANE_WORKERS_DIR ?? resolve(import.meta.dirname, "../../../../workers");
const model = () => process.env.PITLANE_WHISPER_MODEL ?? DEFAULT_WHISPER_MODEL;
const language = (ctx: StageContext) => (ctx.options.language === "en" ? "en" : "es");

export const transcriptFile = (ctx: StageContext) => join(ctx.paths.work, "transcript.json");
export const loadTranscript = (ctx: StageContext) => readJson(transcriptFile(ctx), TranscriptSchema);

/** Arguments for `pitlane-transcribe`; brand vocabulary becomes Whisper's initial prompt. */
export function transcribeArgs(ctx: StageContext, audio: string, out: string): string[] {
  const args = ["--audio", audio, "--out", out, "--language", language(ctx), "--model", model()];
  const vocab = ctx.brand.brand.vocabulary;
  if (vocab.length > 0) args.push("--prompt", vocab.join(", "));
  return args;
}

export const transcribeStage: Stage = {
  name: "transcribe",
  version: 1,
  async inputs(ctx) {
    const media = await loadMedia(ctx);
    return [{ file: mediaFile(ctx) }, { file: media.audioWav }, model(), language(ctx), ctx.brand.brand.vocabulary.join("|")];
  },
  async run(ctx) {
    const media = await loadMedia(ctx);
    const out = transcriptFile(ctx);
    await run("uv", ["run", "--quiet", "--project", workersDir(), "pitlane-transcribe", ...transcribeArgs(ctx, media.audioWav, out)], {
      log: ctx.log,
    });
    // Re-validate what the worker wrote.
    await writeJson(out, TranscriptSchema, await readJson(out, TranscriptSchema));
    return [out];
  },
};
