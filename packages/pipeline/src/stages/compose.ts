import { access, readFile, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { renderOverlay } from "@pitlane/render";
import { writeFinalTexts } from "../copy.ts";
import { footageKeep, loadEdits } from "../edits.ts";
import { run } from "../exec.ts";
import { snapshot } from "../history.ts";
import { readJsonIfExists, sourceFile } from "../io.ts";
import { cropXExpr, toOutputKeyframes } from "../reframe/crop.ts";
import { computeInputHash, type Stage, type StageContext } from "../runner.ts";
import { type AudioPlan, type Cuts, CutsSchema, type Grade, GradeSchema, type Media } from "../schemas.ts";
import { type HashPart, hashInputs, readState, updateState } from "../state.ts";
import { renderThumbnail, thumbnailTitle } from "../thumbnail.ts";
import { audioFile, audioFilter, audioStage, loadAudio } from "./audio.ts";
import { captionsFile, captionsStage, loadCaptions, outputDuration } from "./captions.ts";
import { colorStage, gradeFile, lutFilter } from "./color.ts";
import { clipInput, cutSilencesStage, cutsFile } from "./cut-silences.ts";
import { snapKeep } from "./cuts-plan.ts";
import { ingestStage, loadMedia, mediaFile } from "./ingest.ts";
import { loadReframe, reframeFile } from "./reframe.ts";
import { transcribeStage } from "./transcribe.ts";

export const OUT_W = 1080;
export const OUT_H = 1920;

export interface GraphOptions {
  media: Media;
  cuts: Cuts;
  grade: Grade;
  audio: AudioPlan;
  quality: "preview" | "final";
  /** Transparent caption layer, or null when the project has no captions. */
  overlay: string | null;
  music: string | null;
  out: string;
  /** Where the caller writes `filterScript`; passed to ffmpeg as `-/filter_complex`. */
  scriptPath: string;
  /** ffmpeg crop x expression (reframe track + manual offset); null = centered. */
  cropX?: string | null;
}

const num = (n: number) => Number(n.toFixed(6)).toString();

/** One ffmpeg pass: cuts → CFR → LUTs → 9:16 crop → caption overlay; voice cut → music duck → loudnorm. */
export function buildGraph(o: GraphOptions): { args: string[]; filterScript: string } {
  // Frame-grid ranges; video keeps frames with start ≤ t < end, audio is cut in 64-sample chunks.
  const keep = snapKeep(o.cuts.keep, o.media.fps);
  const outDur = keep.reduce((s, k) => s + (k.end - k.start), 0);
  const half = 0.5 / o.media.fps;
  const vexpr = keep.map((k) => `gte(t,${num(k.start - half)})*lt(t,${num(k.end - half)})`).join("+");
  const aexpr = keep.map((k) => `gte(t,${num(k.start)})*lt(t,${num(k.end)})`).join("+");
  const lut = lutFilter(o.grade);
  const video = [
    `fps=${o.media.fps}`,
    `select='${vexpr}'`,
    "setpts=N/FRAME_RATE/TB",
    ...(lut ? [lut] : []),
    `scale=${OUT_W}:${OUT_H}:force_original_aspect_ratio=increase`,
    o.cropX ? `crop=${OUT_W}:${OUT_H}:x='${o.cropX}'` : `crop=${OUT_W}:${OUT_H}`,
    "setsar=1",
  ].join(",");
  const post = o.quality === "preview" ? ",scale=540:960" : "";
  const musicIndex = o.music ? (o.overlay ? 2 : 1) : null;
  const filterScript = [
    o.overlay
      ? `[0:v]${video}[v0];\n[v0][1:v]overlay=format=auto:shortest=0${post},format=yuv420p[vout]`
      : `[0:v]${video}${post},format=yuv420p[vout]`,
    `[0:a]asetnsamples=n=64:p=0,aselect='${aexpr}',asetpts=N/SR/TB[va]`,
    audioFilter(o.audio, musicIndex, Number(outDur.toFixed(6))),
  ].join(";\n");

  const codec =
    o.quality === "final"
      ? [
          "-c:v",
          "libx264",
          "-preset",
          "medium",
          "-crf",
          "18",
          "-c:a",
          "aac",
          "-b:a",
          "192k",
          "-ar",
          "48000",
          "-fflags",
          "+bitexact",
          "-flags:v",
          "+bitexact",
          "-flags:a",
          "+bitexact",
        ]
      : ["-c:v", "h264_videotoolbox", "-b:v", "3M", "-c:a", "aac", "-b:a", "128k", "-ar", "48000"];
  const args = [
    "-hide_banner",
    "-loglevel",
    "error",
    "-y",
    "-i",
    o.media.source,
    ...(o.overlay ? ["-i", o.overlay] : []),
    ...(o.music ? ["-stream_loop", "-1", "-i", o.music] : []),
    "-/filter_complex",
    o.scriptPath,
    "-map",
    "[vout]",
    "-map",
    "[aout]",
    "-r",
    String(o.media.fps),
    ...codec,
    "-map_metadata",
    "-1",
    "-movflags",
    "+faststart",
    "-t",
    num(outDur),
    o.out,
  ];
  return { args, filterScript };
}

/** Decisions of skipped stages are absent: whole clip, no LUT, no captions. */
async function loadCutsOrWhole(ctx: StageContext, media: Media): Promise<Cuts> {
  const cuts = await readJsonIfExists(cutsFile(ctx), CutsSchema);
  if (cuts) return cuts;
  const { clip } = await readState(ctx.projectDir);
  const keep = footageKeep([{ start: 0, end: media.durationSec }], clip, await loadEdits(ctx));
  return { keep, removed: [], outputDurationSec: keep.reduce((s, k) => s + (k.end - k.start), 0), untranscribed: [] };
}

async function loadGradeOrNone(ctx: StageContext, media: Media): Promise<Grade> {
  const grade = await readJsonIfExists(gradeFile(ctx), GradeSchema);
  return grade ?? { camera: media.camera, technicalLut: null, creativeLut: null, toSdr: false };
}

const exists = (f: string) =>
  access(f).then(
    () => true,
    () => false,
  );

/** Everything that changes the picture or sound of the reel. */
async function composeInputs(ctx: StageContext): Promise<HashPart[]> {
  const {
    storyRanges,
    reframe: { offsetX },
  } = await loadEdits(ctx);
  const grade = await loadGradeOrNone(ctx, await loadMedia(ctx));
  const audio = await loadAudio(ctx);
  const font = ctx.brand.captionStyle.fontFile ? ctx.brand.resolve(ctx.brand.captionStyle.fontFile) : null;
  const files = [grade.technicalLut, grade.creativeLut, audio.music?.file ?? null, font].filter(
    (f): f is string => f !== null,
  );
  return [
    { file: await sourceFile(ctx.paths.raw) },
    { file: mediaFile(ctx) },
    { file: audioFile(ctx) },
    // Optional decisions: hash the file when present, a marker when the stage was skipped.
    ...(await Promise.all(
      [cutsFile, gradeFile, captionsFile].map(async (f) =>
        (await exists(f(ctx))) ? { file: f(ctx) } : `absent:${basename(f(ctx))}`,
      ),
    )),
    ...files.map((file) => ({ file })),
    JSON.stringify(ctx.brand.captionStyle),
    // Without cuts.json the footage is the clip's ranges and the applied story (added only when set).
    ...clipInput((await readState(ctx.projectDir)).clip),
    ...(storyRanges ? [JSON.stringify(storyRanges)] : []),
    // Reframe track and manual offset, only when present (centered projects keep their hash).
    ...((await exists(reframeFile(ctx))) ? [{ file: reframeFile(ctx) }] : []),
    ...(offsetX !== 0 ? [`offsetX:${offsetX}`] : []),
  ];
}

/** Caption layer is reused across preview/render while captions and duration are unchanged. */
async function ensureOverlay(ctx: StageContext, durationSec: number, fps: number): Promise<string> {
  const out = join(ctx.paths.work, "captions-overlay.mov");
  const stamp = join(ctx.paths.work, "captions-overlay.hash");
  const fontFile = ctx.brand.captionStyle.fontFile ? ctx.brand.resolve(ctx.brand.captionStyle.fontFile) : "";
  const hash = await hashInputs([
    { file: captionsFile(ctx) },
    String(durationSec),
    String(fps),
    ...(fontFile ? [{ file: fontFile }] : []),
  ]);
  const previous = await readFile(stamp, "utf8").catch(() => "");
  if (previous !== hash) {
    await renderOverlay({
      captions: await loadCaptions(ctx),
      durationSec,
      width: OUT_W,
      height: OUT_H,
      fps,
      out,
      fontPath: fontFile,
    });
    await writeFile(stamp, hash);
  }
  return out;
}

async function compose(ctx: StageContext, quality: GraphOptions["quality"], out: string): Promise<void> {
  const media = await loadMedia(ctx);
  const [cuts, grade, audio] = await Promise.all([
    loadCutsOrWhole(ctx, media),
    loadGradeOrNone(ctx, media),
    loadAudio(ctx),
  ]);
  const overlay = (await exists(captionsFile(ctx)))
    ? await ensureOverlay(ctx, outputDuration(cuts.keep, media.fps), media.fps)
    : null;
  const scriptPath = join(ctx.paths.work, `graph-${quality}.txt`);
  const track = (await loadReframe(ctx))?.keyframes ?? [];
  const cropX = cropXExpr(
    toOutputKeyframes(track, snapKeep(cuts.keep, media.fps)),
    (await loadEdits(ctx)).reframe.offsetX,
  );
  const g = buildGraph({
    media,
    cuts,
    grade,
    audio,
    quality,
    overlay,
    music: audio.music?.file ?? null,
    out,
    scriptPath,
    cropX,
  });
  await writeFile(scriptPath, g.filterScript);
  await run("ffmpeg", g.args, { log: ctx.log });
}

export const previewStage: Stage = {
  name: "preview",
  version: 1,
  inputs: composeInputs,
  async run(ctx) {
    const state = await readState(ctx.projectDir);
    const version = (state.review?.version ?? 0) + 1;
    const out = join(ctx.paths.review, `v${version}.mp4`);
    await compose(ctx, "preview", out);
    const inputHash = await computeInputHash(previewStage, ctx);
    const snap = await snapshot(ctx.projectDir, `v${version}`);
    await updateState(ctx.projectDir, (fresh) => ({
      ...fresh,
      review: { version, file: out, inputHash, approved: false, snapshot: snap },
    }));
    return [out];
  },
};

export async function approve(projectDir: string): Promise<void> {
  await updateState(projectDir, (state) => {
    if (!state.review) throw new Error("approve: no preview to approve");
    state.review.approved = true;
    const preview = state.stages.preview;
    if (preview) state.stages.preview = { ...preview, status: "approved", updatedAt: new Date().toISOString() };
  });
}

const UPSTREAM: Stage[] = [ingestStage, transcribeStage, cutSilencesStage, colorStage, captionsStage, audioStage];

/** The approved preview still matches its inputs, and no upstream stage has pending changes (e.g. Brand Kit edits). */
async function previewIsCurrent(ctx: StageContext, approvedHash: string): Promise<boolean> {
  if (approvedHash !== (await computeInputHash(previewStage, ctx))) return false;
  const { stages } = await readState(ctx.projectDir);
  for (const stage of UPSTREAM) {
    if (stages[stage.name]?.inputHash !== (await computeInputHash(stage, ctx))) return false;
  }
  return true;
}

const finalName = (ctx: StageContext) => basename(ctx.paths.root).replace(/^\d{4}-\d{2}-\d{2}-/, "");

export const renderStage: Stage = {
  name: "render",
  version: 1,
  async inputs(ctx) {
    const { review } = await readState(ctx.projectDir);
    // The cover's title (YouTube copy, clip or project title) is part of the render.
    return [...(await composeInputs(ctx)), JSON.stringify(review), `title:${await thumbnailTitle(ctx)}`];
  },
  async run(ctx) {
    const { review } = await readState(ctx.projectDir);
    if (!review?.approved) throw new Error("render: latest preview not approved");
    if (!(await previewIsCurrent(ctx, review.inputHash)))
      throw new Error("render: preview is stale, run preview again");
    const name = finalName(ctx);
    const out = join(ctx.paths.final, `${name}.mp4`);
    const thumb = join(ctx.paths.final, `${name}.jpg`);
    await compose(ctx, "final", out);
    const media = await loadMedia(ctx);
    await renderThumbnail(ctx, {
      keep: snapKeep((await loadCutsOrWhole(ctx, media)).keep, media.fps),
      grade: await loadGradeOrNone(ctx, media),
      track: (await loadReframe(ctx))?.keyframes ?? [],
      offsetX: (await loadEdits(ctx)).reframe.offsetX,
      out: thumb,
    });
    return [out, thumb, ...(await writeFinalTexts(ctx.projectDir))];
  },
};
