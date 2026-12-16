import { access } from "node:fs/promises";
import { join } from "node:path";
import { parentOf } from "../clips.ts";
import { ffprobe, run } from "../exec.ts";
import { readJson, readJsonIfExists, sourceFile, writeJson } from "../io.ts";
import type { Stage, StageContext } from "../runner.ts";
import { type Brand, type Camera, type Media, MediaSchema } from "../schemas.ts";
import { readState } from "../state.ts";

type ProbeStream = {
  codec_type?: string;
  codec_name?: string;
  width?: number;
  height?: number;
  r_frame_rate?: string;
  avg_frame_rate?: string;
  pix_fmt?: string;
  color_transfer?: string;
  tags?: Record<string, string>;
};
type Probe = { streams?: ProbeStream[]; format?: { duration?: string; tags?: Record<string, string> } };

function tagSets(probe: Probe): Record<string, string>[] {
  return [probe.format?.tags ?? {}, ...(probe.streams ?? []).map((s) => s.tags ?? {})];
}

/** First rule whose every match key is found (case-insensitive substring) in format or any stream tags. */
export function detectCamera(probe: unknown, rules: Brand["cameras"]): Camera {
  const sets = tagSets(probe as Probe).map(
    (t) => new Map(Object.entries(t).map(([k, v]) => [k.toLowerCase(), String(v).toLowerCase()])),
  );
  for (const rule of rules) {
    const ok = Object.entries(rule.match).every(([k, v]) =>
      sets.some((s) => s.get(k.toLowerCase())?.includes(v.toLowerCase())),
    );
    if (ok) return rule.id;
  }
  return "unknown";
}

/** "yuv420p10le" → 10, "yuv420p" → 8. */
export function bitDepthOf(pixFmt: string | undefined): number {
  const m = /p(\d+)(le|be)?$/.exec(pixFmt ?? "");
  return m ? Number(m[1]) : 8;
}

const STANDARD_FPS = [24000 / 1001, 24, 25, 30000 / 1001, 30, 48, 50, 60000 / 1001, 60, 100, 120000 / 1001, 120];

/** VFR phone/app exports average slightly off (25.01); output must be constant frame rate at the shot rate. */
export function snapFps(fps: number): number {
  const near = STANDARD_FPS.filter((s) => Math.abs(fps - s) / s <= 0.01);
  if (near.length === 0) return fps;
  return near.reduce((a, b) => (Math.abs(fps - a) <= Math.abs(fps - b) ? a : b));
}

function rate(r: string | undefined): number {
  const [n, d] = (r ?? "0/1").split("/").map(Number);
  return d ? n! / d : 0;
}

export const mediaFile = (ctx: StageContext) => join(ctx.paths.work, "media.json");
export const loadMedia = (ctx: StageContext) => readJson(mediaFile(ctx), MediaSchema);

const parentMedia = async (ctx: StageContext) => join((await parentOf(ctx.projectDir))!, "02_work", "media.json");

/** A clip plays the parent's proxy and audio: copy its media.json (no new proxy of the long video). */
async function ingestClip(ctx: StageContext): Promise<string[]> {
  const raw = await sourceFile(ctx.paths.raw);
  await access(raw).catch(() => {
    throw new Error(`el video original del proyecto padre ya no está: ${raw}`);
  });
  const media = await readJsonIfExists(await parentMedia(ctx), MediaSchema);
  if (!media) throw new Error("procesa primero el proyecto padre: aún no tiene proxy ni audio");
  await writeJson(mediaFile(ctx), MediaSchema, media);
  return [mediaFile(ctx)];
}

export const ingestStage: Stage = {
  name: "ingest",
  version: 4,
  async inputs(ctx) {
    const { clip } = await readState(ctx.projectDir);
    // The raw link is hashed too (stat follows it): a deleted parent video re-runs ingest, which says so.
    if (clip)
      return [{ file: await parentMedia(ctx) }, JSON.stringify(clip.ranges), { file: await sourceFile(ctx.paths.raw) }];
    // Only detection rules matter here; technicalLut belongs to color.
    const rules = ctx.brand.brand.cameras.map(({ id, match }) => ({ id, match }));
    return [{ file: await sourceFile(ctx.paths.raw) }, JSON.stringify(rules)];
  },
  async run(ctx) {
    if ((await readState(ctx.projectDir)).clip) return ingestClip(ctx);
    const source = await sourceFile(ctx.paths.raw);
    const probe = (await ffprobe(source, ctx.log)) as Probe;
    const video = probe.streams?.find((s) => s.codec_type === "video");
    if (!video) throw new Error("ingest: source has no video stream");
    if (!probe.streams?.some((s) => s.codec_type === "audio")) throw new Error("ingest: source has no audio stream");

    const avg = rate(video.avg_frame_rate);
    const fps = snapFps(avg || rate(video.r_frame_rate));
    const durationSec = Number(probe.format?.duration);
    const w = ctx.paths.work;
    const media: Media = {
      source,
      proxy: join(w, "proxy.mp4"),
      audioWav: join(w, "audio.wav"),
      thumbnail: join(w, "thumb.jpg"),
      camera: detectCamera(probe, ctx.brand.brand.cameras),
      width: video.width ?? 0,
      height: video.height ?? 0,
      fps,
      vfr: video.r_frame_rate !== video.avg_frame_rate,
      bitDepth: bitDepthOf(video.pix_fmt),
      ...(video.color_transfer ? { transfer: video.color_transfer } : {}),
      durationSec,
      videoCodec: video.codec_name ?? "unknown",
    };

    const q = ["-hide_banner", "-loglevel", "error", "-y"];
    await run(
      "ffmpeg",
      [
        ...q,
        "-i",
        source,
        "-vf",
        `fps=${fps},scale=-2:720`,
        "-c:v",
        "h264_videotoolbox",
        "-b:v",
        "4M",
        "-c:a",
        "aac",
        "-b:a",
        "128k",
        media.proxy,
      ],
      { log: ctx.log },
    );
    await run("ffmpeg", [...q, "-i", source, "-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", media.audioWav], {
      log: ctx.log,
    });
    await run(
      "ffmpeg",
      [...q, "-ss", String(durationSec * 0.1), "-i", source, "-frames:v", "1", "-q:v", "3", media.thumbnail],
      { log: ctx.log },
    );

    await writeJson(mediaFile(ctx), MediaSchema, media);
    return [mediaFile(ctx), media.proxy, media.audioWav, media.thumbnail];
  },
};
