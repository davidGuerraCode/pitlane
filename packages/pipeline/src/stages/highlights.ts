import { access } from "node:fs/promises";
import { join } from "node:path";
import { run } from "../exec.ts";
import { pickCandidates, scoreSeconds, speechDensity } from "../highlights/score.ts";
import { readJsonIfExists, writeJson } from "../io.ts";
import { presetSkip } from "../presets.ts";
import type { Stage, StageContext } from "../runner.ts";
import { type Candidate, CandidatesSchema, type Signals, SignalsSchema, TranscriptSchema } from "../schemas.ts";
import type { HashPart } from "../state.ts";
import { readState } from "../state.ts";
import { loadMedia, mediaFile } from "./ingest.ts";
import { transcriptFile, workersDir } from "./transcribe.ts";

export const signalsFile = (ctx: StageContext) => join(ctx.paths.work, "signals.json");
export const candidatesFile = (ctx: StageContext) => join(ctx.paths.work, "candidates.json");

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);

/** Why a window scored well, in the words the UI shows. */
function reasonsFor(c: Candidate, s: Signals, speech: number[] | null, preset: string): string[] {
  const span = <T>(xs: T[]) => xs.slice(Math.floor(c.start), Math.ceil(c.end));
  const out: string[] = [];
  if (mean(span(s.energy)) >= 0.6) out.push(preset === "rodada-con-musica" ? "motor fuerte" : "audio fuerte");
  if (mean(span(s.motion)) >= 0.5) out.push("mucho movimiento");
  if (s.scenes.some((t) => t > c.start && t < c.end)) out.push("cambio de escena");
  if (speech && mean(span(speech)) >= 0.4) out.push("habla");
  return out;
}

async function transcriptInput(ctx: StageContext): Promise<HashPart> {
  return access(transcriptFile(ctx)).then(
    () => ({ file: transcriptFile(ctx) }),
    () => "sin transcript",
  );
}

/** Deterministic candidate moments for clips, from scenes, motion, audio energy and (when there is one) speech. */
export const highlightsStage: Stage = {
  name: "highlights",
  version: 1,
  skip: (ctx) => presetSkip(ctx, "highlights"),
  async inputs(ctx) {
    const { preset } = await readState(ctx.projectDir);
    return [{ file: mediaFile(ctx) }, await transcriptInput(ctx), preset];
  },
  async run(ctx) {
    const media = await loadMedia(ctx);
    const { preset } = await readState(ctx.projectDir);
    const { stdout } = await run(
      "uv",
      [
        "run",
        "--quiet",
        "--project",
        workersDir(),
        "pitlane-signals",
        "--video",
        media.proxy,
        "--audio",
        media.audioWav,
      ],
      { log: ctx.log },
    );
    const signals = SignalsSchema.parse(JSON.parse(stdout));
    const transcript = await readJsonIfExists(transcriptFile(ctx), TranscriptSchema);
    const speech = transcript ? speechDensity(transcript.words, signals.energy.length) : null;
    const candidates = pickCandidates(scoreSeconds(signals, speech, preset), {
      durationSec: Math.min(signals.durationSec, media.durationSec),
      scenes: signals.scenes,
    }).map((c) => ({ ...c, reasons: reasonsFor(c, signals, speech, preset) }));
    return [
      await writeJson(signalsFile(ctx), SignalsSchema, signals),
      await writeJson(candidatesFile(ctx), CandidatesSchema, { candidates }),
    ];
  },
};
