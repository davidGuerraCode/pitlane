import { join } from "node:path";
import { renderThumbnail as renderStill } from "@pitlane/render";
import { run } from "./exec.ts";
import { readJsonIfExists, sourceFile } from "./io.ts";
import { xAt } from "./reframe/crop.ts";
import type { StageContext } from "./runner.ts";
import { CopySchema, type Grade, type Range } from "./schemas.ts";
import { lutFilter } from "./stages/color.ts";
import { readState } from "./state.ts";

const OUT_W = 1080;
const OUT_H = 1920;
const HOOK_SEC = 1;

/** Source time of the cover frame: one second into the reel, or the middle of a shorter first range. */
export function thumbnailFrameTime(keep: Range[]): number {
  const first = keep[0];
  if (!first) return 0;
  return first.start + Math.min(HOOK_SEC, (first.end - first.start) / 2);
}

/** The cover's title: the YouTube title, else the clip's, else the project's. */
export async function thumbnailTitle(ctx: StageContext): Promise<string> {
  const copy = await readJsonIfExists(join(ctx.paths.work, "copy.json"), CopySchema);
  const state = await readState(ctx.projectDir);
  return copy?.youtube.title ?? state.clip?.title ?? state.title;
}

const num = (n: number) => Number(n.toFixed(6)).toString();

/** Cover jpg: the hook frame graded and cropped like the final, with the title in the brand caption style. */
export async function renderThumbnail(
  ctx: StageContext,
  o: { keep: Range[]; grade: Grade; track: { t: number; x: number }[]; offsetX: number; out: string },
): Promise<void> {
  const t = thumbnailFrameTime(o.keep);
  const cx = Math.min(1, Math.max(0, xAt(o.track, t) + o.offsetX));
  const lut = lutFilter(o.grade);
  const frame = join(ctx.paths.work, "thumbnail-frame.png");
  const vf = [
    ...(lut ? [lut] : []),
    `scale=${OUT_W}:${OUT_H}:force_original_aspect_ratio=increase`,
    `crop=${OUT_W}:${OUT_H}:x='clip(${num(cx)}*iw-ow/2,0,iw-ow)'`,
    "setsar=1",
  ].join(",");
  await run(
    "ffmpeg",
    [
      "-hide_banner",
      "-loglevel",
      "error",
      "-y",
      "-ss",
      num(t),
      "-i",
      await sourceFile(ctx.paths.raw),
      "-frames:v",
      "1",
      "-vf",
      vf,
      "-an",
      "-bitexact",
      frame,
    ],
    { log: ctx.log },
  );
  const style = ctx.brand.captionStyle;
  await renderStill({
    framePng: frame,
    title: await thumbnailTitle(ctx),
    style,
    fontPath: style.fontFile ? ctx.brand.resolve(style.fontFile) : "",
    out: o.out,
  });
}
