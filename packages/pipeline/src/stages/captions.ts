import { join } from "node:path";
import { applyCaptionText, editsInput, loadEdits } from "../edits.ts";
import { readJson, writeJson } from "../io.ts";
import { presetSkip } from "../presets.ts";
import type { Stage, StageContext } from "../runner.ts";
import { CaptionsSchema } from "../schemas.ts";
import { cutsFile, loadCuts } from "./cut-silences.ts";
import { snapKeep } from "./cuts-plan.ts";
import { loadMedia, mediaFile } from "./ingest.ts";
import { buildCaptions, keptWords, remapWords } from "./remap.ts";
import { loadTranscript, transcriptFile } from "./transcribe.ts";

export const captionsFile = (ctx: StageContext) => join(ctx.paths.work, "captions.json");
export const loadCaptions = (ctx: StageContext) => readJson(captionsFile(ctx), CaptionsSchema);

export const captionsStage: Stage = {
  name: "captions",
  version: 2,
  skip: (ctx) => presetSkip(ctx, "captions"),
  async inputs(ctx) {
    return [
      { file: transcriptFile(ctx) },
      { file: cutsFile(ctx) },
      { file: mediaFile(ctx) },
      JSON.stringify(ctx.brand.captionStyle),
      ctx.brand.brand.vocabulary.join("|"),
      await editsInput(ctx),
    ];
  },
  async run(ctx) {
    const transcript = await loadTranscript(ctx);
    const cuts = await loadCuts(ctx);
    const { fps } = await loadMedia(ctx);
    const kept = keptWords(transcript.words, cuts.keep);
    const words = remapWords(kept, cuts.keep, fps);
    const captions = buildCaptions(
      words,
      ctx.brand.captionStyle,
      ctx.brand.brand.vocabulary,
      outputDuration(cuts.keep, fps),
    );
    const edited = { ...captions, captions: applyCaptionText(captions.captions, kept, await loadEdits(ctx)) };
    await writeJson(captionsFile(ctx), CaptionsSchema, edited);
    return [captionsFile(ctx)];
  },
};

/** Duration of the rendered reel: the frame-snapped keep ranges. */
export function outputDuration(keep: { start: number; end: number }[], fps: number): number {
  return snapKeep(keep, fps).reduce((s, k) => s + (k.end - k.start), 0);
}
