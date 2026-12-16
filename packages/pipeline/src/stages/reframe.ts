import { join } from "node:path";
import { run } from "../exec.ts";
import { readJsonIfExists, writeJson } from "../io.ts";
import { presetSkip } from "../presets.ts";
import { centerTrack, reduceKeyframes } from "../reframe/track.ts";
import type { Stage, StageContext } from "../runner.ts";
import { FaceTrackSchema, type Reframe, ReframeSchema } from "../schemas.ts";
import { readState } from "../state.ts";
import { clipInput } from "./cut-silences.ts";
import { loadMedia, mediaFile } from "./ingest.ts";
import { workersDir } from "./transcribe.ts";

/** Below this share of samples with a face, a talking video keeps the centered crop. */
const MIN_FACE_SHARE = 0.2;

export const reframeFile = (ctx: StageContext) => join(ctx.paths.work, "reframe.json");
export const loadReframe = (ctx: StageContext) => readJsonIfExists(reframeFile(ctx), ReframeSchema);

/** 9:16 crop that follows the speaker's face (rides skip it and stay centered). */
export const reframeStage: Stage = {
  name: "reframe",
  version: 1,
  skip: (ctx) => presetSkip(ctx, "reframe"),
  async inputs(ctx) {
    return [{ file: mediaFile(ctx) }, ...clipInput((await readState(ctx.projectDir)).clip)];
  },
  async run(ctx) {
    const media = await loadMedia(ctx);
    const { clip } = await readState(ctx.projectDir);
    const ranges = (clip?.ranges ?? []).flatMap((r) => ["--range", `${r.start}:${r.end}`]);
    const { stdout } = await run(
      "uv",
      ["run", "--quiet", "--project", workersDir(), "pitlane-faces", "--video", media.proxy, ...ranges],
      { log: ctx.log },
    );
    const track = FaceTrackSchema.parse(JSON.parse(stdout));
    const seen = track.samples.filter((s) => s.boxes.length > 0).length;
    const reframe: Reframe =
      track.samples.length > 0 && seen / track.samples.length >= MIN_FACE_SHARE
        ? { mode: "face", keyframes: reduceKeyframes(centerTrack(track)) }
        : { mode: "center", keyframes: [] };
    if (reframe.mode === "center" && seen > 0)
      ctx.warn(`apenas se ve una cara (${seen} de ${track.samples.length} muestras): encuadre centrado`);
    await writeJson(reframeFile(ctx), ReframeSchema, reframe);
    return [reframeFile(ctx)];
  },
};
