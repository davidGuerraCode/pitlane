import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { applyEditsToKeep, editsInput, footageKeep, loadEdits } from "../edits.ts";
import { run } from "../exec.ts";
import { readJson, writeJson } from "../io.ts";
import { presetSkip } from "../presets.ts";
import type { Stage, StageContext } from "../runner.ts";
import { type ClipInfo, type Cuts, CutsSchema, type Edits } from "../schemas.ts";
import { readState } from "../state.ts";
import { parseAutoEditorV1, planCuts } from "./cuts-plan.ts";
import { loadMedia, mediaFile } from "./ingest.ts";
import { loadTranscript, transcriptFile } from "./transcribe.ts";

export const cutsFile = (ctx: StageContext) => join(ctx.paths.work, "cuts.json");
export const loadCuts = (ctx: StageContext) => readJson(cutsFile(ctx), CutsSchema);

/** A clip's ranges as a stage input; nothing for a project that is not a clip (keeps its hash unchanged). */
export const clipInput = (clip: { ranges: unknown } | null) => (clip ? [JSON.stringify(clip.ranges)] : []);

/**
 * The automatic plan with the user's edits applied, limited to this project's footage (a clip's ranges, an applied
 * story). The untranscribed-audio report is limited the same way, so a clip only warns about its own seconds.
 */
export function finalCuts(auto: Cuts, edits: Edits, clip: ClipInfo | null): Cuts {
  const keep = footageKeep(applyEditsToKeep(auto.keep, edits), clip, edits);
  return {
    ...auto,
    keep,
    removed: [
      ...auto.removed.filter((r) => !edits.restored.some((x) => x.start < r.range.end && x.end > r.range.start)),
      ...edits.removed.map((range) => ({ range, reason: "manual" as const })),
    ].sort((a, b) => a.range.start - b.range.start),
    outputDurationSec: keep.reduce((s, k) => s + (k.end - k.start), 0),
    untranscribed: footageKeep(auto.untranscribed, clip, edits),
  };
}

export const cutSilencesStage: Stage = {
  name: "cut-silences",
  version: 2,
  skip: (ctx) => presetSkip(ctx, "cut-silences"),
  async inputs(ctx) {
    return [
      { file: mediaFile(ctx) },
      { file: transcriptFile(ctx) },
      ctx.brand.brand.fillers.join("|"),
      await editsInput(ctx),
      ...clipInput((await readState(ctx.projectDir)).clip),
    ];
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
    const auto = planCuts({
      words: transcript.words,
      loud,
      durationSec: media.durationSec,
      fillers: ctx.brand.brand.fillers,
    });
    const cuts = finalCuts(auto, await loadEdits(ctx), (await readState(ctx.projectDir)).clip);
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
