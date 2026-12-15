import { join, resolve } from "node:path";
import { parentOf } from "../clips.ts";
import { run } from "../exec.ts";
import { readJson, writeJson } from "../io.ts";
import { presetSkip } from "../presets.ts";
import type { Stage, StageContext } from "../runner.ts";
import { type Range, type Transcript, TranscriptSchema } from "../schemas.ts";
import { readState } from "../state.ts";
import { loadMedia, mediaFile } from "./ingest.ts";

export const DEFAULT_WHISPER_MODEL = "mlx-community/whisper-large-v3-turbo";

export const workersDir = () => process.env.PITLANE_WORKERS_DIR ?? resolve(import.meta.dirname, "../../../../workers");
const model = () => process.env.PITLANE_WHISPER_MODEL ?? DEFAULT_WHISPER_MODEL;

export const transcriptFile = (ctx: StageContext) => join(ctx.paths.work, "transcript.json");
export const loadTranscript = (ctx: StageContext) => readJson(transcriptFile(ctx), TranscriptSchema);

/** Arguments for `pitlane-transcribe`; brand vocabulary becomes Whisper's initial prompt. */
export function transcribeArgs(ctx: StageContext, audio: string, out: string, language: "es" | "en" = "es"): string[] {
  const args = ["--audio", audio, "--out", out, "--language", language, "--model", model()];
  const vocab = ctx.brand.brand.vocabulary;
  // Whisper needs a sentence-like prompt: a bare word list ("Madrid") makes whisper-base stop after the first
  // pause and large-v3-turbo hallucinate trailing text, so speech gets cut downstream.
  if (vocab.length > 0) args.push("--prompt", `Vocabulario: ${vocab.join(", ")}.`);
  return args;
}

/** A clip's transcript: the parent's words that lie entirely inside its ranges (times stay in source seconds). */
export function sliceTranscript(t: Transcript, ranges: Range[]): Transcript {
  const inside = (start: number, end: number) => ranges.some((r) => start >= r.start && end <= r.end);
  return {
    ...t,
    words: t.words.filter((w) => inside(w.start, w.end)),
    dropped: t.dropped.filter((d) => inside(d.start, d.end)),
  };
}

async function parentTranscript(ctx: StageContext): Promise<string> {
  const parent = await parentOf(ctx.projectDir);
  return join(parent!, "02_work", "transcript.json");
}

export const transcribeStage: Stage = {
  name: "transcribe",
  version: 2,
  skip: (ctx) => presetSkip(ctx, "transcribe"),
  async inputs(ctx) {
    const { language, clip } = await readState(ctx.projectDir);
    if (clip) return [{ file: await parentTranscript(ctx) }, JSON.stringify(clip.ranges)];
    const media = await loadMedia(ctx);
    return [
      { file: mediaFile(ctx) },
      { file: media.audioWav },
      model(),
      language,
      ctx.brand.brand.vocabulary.join("|"),
    ];
  },
  async run(ctx) {
    const out = transcriptFile(ctx);
    const { language, clip } = await readState(ctx.projectDir);
    if (clip) {
      const parent = await readJson(await parentTranscript(ctx), TranscriptSchema);
      await writeJson(out, TranscriptSchema, sliceTranscript(parent, clip.ranges));
      return [out];
    }
    const media = await loadMedia(ctx);
    await run(
      "uv",
      [
        "run",
        "--quiet",
        "--project",
        workersDir(),
        "pitlane-transcribe",
        ...transcribeArgs(ctx, media.audioWav, out, language),
      ],
      {
        log: ctx.log,
      },
    );
    // Re-validate what the worker wrote.
    const transcript = await readJson(out, TranscriptSchema);
    await writeJson(out, TranscriptSchema, transcript);
    if (transcript.dropped.length > 0) {
      const list = transcript.dropped.map((d) => `"${d.text}" ${d.start.toFixed(1)} s`).join(", ");
      ctx.warn(`se descartaron ${transcript.dropped.length} frases que Whisper suele inventar: ${list}`);
    }
    return [out];
  },
};
