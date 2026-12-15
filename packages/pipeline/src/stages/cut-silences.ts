import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { run } from "../exec.ts";
import { readJson, writeJson } from "../io.ts";
import { presetSkip } from "../presets.ts";
import type { Stage, StageContext } from "../runner.ts";
import { CutsSchema } from "../schemas.ts";
import { parseAutoEditorV1, planCuts } from "./cuts-plan.ts";
import { loadMedia, mediaFile } from "./ingest.ts";
import { loadTranscript, transcriptFile } from "./transcribe.ts";

export const cutsFile = (ctx: StageContext) => join(ctx.paths.work, "cuts.json");
export const loadCuts = (ctx: StageContext) => readJson(cutsFile(ctx), CutsSchema);

export const cutSilencesStage: Stage = {
  name: "cut-silences",
  version: 1,
  skip: (ctx) => presetSkip(ctx, "cut-silences"),
  async inputs(ctx) {
    return [{ file: mediaFile(ctx) }, { file: transcriptFile(ctx) }, ctx.brand.brand.fillers.join("|")];
  },
  async run(ctx) {
    const media = await loadMedia(ctx);
    const transcript = await loadTranscript(ctx);
    const loudFile = join(ctx.paths.work, "loudness.json");
    // Proxy has the same timeline as the source at constant frame rate.
    await run(
      "auto-editor",
      [media.proxy, "--edit", "audio:threshold=4%", "--export", "v1", "-o", loudFile, "--no-open"],
      {
        log: ctx.log,
      },
    );
    const loud = parseAutoEditorV1(JSON.parse(await readFile(loudFile, "utf8")));
    const cuts = planCuts({
      words: transcript.words,
      loud,
      durationSec: media.durationSec,
      fillers: ctx.brand.brand.fillers,
    });
    if (cuts.untranscribed.length > 0) {
      const total = cuts.untranscribed.reduce((t, r) => t + (r.end - r.start), 0);
      const where = cuts.untranscribed.map((r) => `${r.start.toFixed(1)}–${r.end.toFixed(1)} s`).join(", ");
      ctx.warn(
        `se conservaron ${total.toFixed(1)} s de audio sin transcribir (${where}); revisa transcript.json o el vocabulario`,
      );
    }
    if (cuts.keep.length === 0) throw new Error("cut-silences: nothing left to keep (no speech or sound detected)");
    await writeJson(cutsFile(ctx), CutsSchema, cuts);
    return [cutsFile(ctx), loudFile];
  },
};
