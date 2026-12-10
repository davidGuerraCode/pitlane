import { join } from "node:path";
import { readJson, writeJson } from "../io.ts";
import type { Stage, StageContext } from "../runner.ts";
import { CaptionsSchema } from "../schemas.ts";
import { cutsFile, loadCuts } from "./cut-silences.ts";
import { buildCaptions, remapWords } from "./remap.ts";
import { loadTranscript, transcriptFile } from "./transcribe.ts";

export const captionsFile = (ctx: StageContext) => join(ctx.paths.work, "captions.json");
export const loadCaptions = (ctx: StageContext) => readJson(captionsFile(ctx), CaptionsSchema);

export const captionsStage: Stage = {
  name: "captions",
  version: 1,
  async inputs(ctx) {
    return [
      { file: transcriptFile(ctx) },
      { file: cutsFile(ctx) },
      JSON.stringify(ctx.brand.captionStyle),
      ctx.brand.brand.vocabulary.join("|"),
    ];
  },
  async run(ctx) {
    const transcript = await loadTranscript(ctx);
    const cuts = await loadCuts(ctx);
    const words = remapWords(transcript.words, cuts.keep);
    const captions = buildCaptions(words, ctx.brand.captionStyle, ctx.brand.brand.vocabulary, cuts.outputDurationSec);
    await writeJson(captionsFile(ctx), CaptionsSchema, captions);
    return [captionsFile(ctx)];
  },
};
