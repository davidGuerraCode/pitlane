import { execFileSync } from "node:child_process";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { AudioPlan, Media, Range } from "../src/schemas.ts";
import { buildGraph } from "../src/stages/compose.ts";
import { snapKeep } from "../src/stages/cuts-plan.ts";

const audio: AudioPlan = {
  music: null,
  duck: { threshold: 0.05, ratio: 8, attackMs: 20, releaseMs: 300 },
  targetLufs: -14,
  truePeakDb: -1.5,
  mix: "duck",
  wind: "off",
  musicBalanceDb: 0,
};

function streamDurations(file: string) {
  const s = JSON.parse(
    execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_type,duration", "-of", "json", file], {
      encoding: "utf8",
    }),
  ).streams;
  return {
    video: Number(s.find((x: { codec_type: string }) => x.codec_type === "video").duration),
    audio: Number(s.find((x: { codec_type: string }) => x.codec_type === "audio").duration),
  };
}

describe("audio/video sync across many cuts", () => {
  it("keeps audio and video within one frame after 40 off-grid cuts at 29.97 fps", async () => {
    const d = await mkdtemp(join(tmpdir(), "pitlane-sync-"));
    const src = join(d, "src.mp4");
    const overlay = join(d, "ov.mov");
    execFileSync("ffmpeg", [
      "-loglevel",
      "error",
      "-f",
      "lavfi",
      "-i",
      "testsrc2=size=320x180:rate=30000/1001",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=300:sample_rate=48000",
      "-t",
      "60",
      "-c:v",
      "libx264",
      "-preset",
      "ultrafast",
      "-c:a",
      "aac",
      src,
    ]);
    const keep: Range[] = [];
    for (let i = 0; i < 40; i++)
      keep.push({ start: i * 1.47 + 0.013 * (i % 7), end: i * 1.47 + 0.9 + 0.011 * (i % 5) });
    const snapped = snapKeep(keep, 29.97);
    const outDur = snapped.reduce((s, k) => s + k.end - k.start, 0);
    execFileSync("ffmpeg", [
      "-loglevel",
      "error",
      "-f",
      "lavfi",
      "-i",
      "color=c=black@0.0:s=1080x1920:r=29.97,format=yuva444p10le",
      "-t",
      String(outDur + 1),
      "-c:v",
      "prores_ks",
      "-profile:v",
      "4444",
      overlay,
    ]);
    const media: Media = {
      source: src,
      proxy: "",
      audioWav: "",
      thumbnail: "",
      camera: "unknown",
      width: 320,
      height: 180,
      fps: 29.97,
      vfr: false,
      bitDepth: 8,
      durationSec: 60,
      videoCodec: "h264",
    };
    const out = join(d, "out.mp4");
    const scriptPath = join(d, "g.txt");
    const g = buildGraph({
      media,
      cuts: { keep, removed: [], outputDurationSec: 0, untranscribed: [] },
      grade: { camera: "unknown", technicalLut: null, creativeLut: null, toSdr: false },
      audio,
      quality: "preview",
      overlay,
      music: null,
      out,
      scriptPath,
    });
    await writeFile(scriptPath, g.filterScript);
    execFileSync("ffmpeg", g.args);
    const dur = streamDurations(out);
    const frame = 1 / 29.97;
    expect(Math.abs(dur.video - dur.audio)).toBeLessThanOrEqual(frame);
    expect(Math.abs(dur.video - outDur)).toBeLessThanOrEqual(frame);
  });
});
