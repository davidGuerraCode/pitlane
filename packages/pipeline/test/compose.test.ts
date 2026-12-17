import { describe, expect, it } from "vitest";
import type { AudioPlan, Media } from "../src/schemas.ts";
import { buildGraph } from "../src/stages/compose.ts";

process.env.PITLANE_WHISPER_MODEL ??= "mlx-community/whisper-base-mlx";

const media: Media = {
  source: "/p/01_raw/clip.mov",
  proxy: "/p/02_work/proxy.mp4",
  audioWav: "/p/02_work/audio.wav",
  thumbnail: "/p/02_work/thumb.jpg",
  camera: "unknown",
  width: 1920,
  height: 1080,
  fps: 30,
  vfr: false,
  bitDepth: 8,
  durationSec: 4,
  videoCodec: "h264",
};
const audio: AudioPlan = {
  music: null,
  duck: { threshold: 0.05, ratio: 8, attackMs: 20, releaseMs: 300 },
  targetLufs: -14,
  truePeakDb: -1.5,
  mix: "duck",
  wind: "off",
  musicBalanceDb: 0,
};
const cuts = {
  keep: [
    { start: 0, end: 1 },
    { start: 2, end: 3 },
  ],
  removed: [],
  outputDurationSec: 2,
  untranscribed: [],
};
const grade = { camera: "unknown" as const, technicalLut: null, creativeLut: null, toSdr: false };

describe("buildGraph", () => {
  it("selects the keep ranges in video and audio, final quality uses libx264 + faststart", () => {
    const g = buildGraph({
      media,
      cuts,
      grade,
      audio,
      quality: "final",
      overlay: "/o.mov",
      music: null,
      out: "/f.mp4",
      scriptPath: "/g.txt",
    });
    expect(g.filterScript).toContain("select='gte(t,-0.016667)*lt(t,0.983333)+gte(t,1.983333)*lt(t,2.983333)'");
    expect(g.filterScript).toContain("aselect='gte(t,0)*lt(t,1)+gte(t,2)*lt(t,3)'");
    expect(g.filterScript).toContain("crop=1080:1920");
    expect(g.args).toContain("libx264");
    expect(g.args).toContain("+faststart");
    expect(g.args.at(-1)).toBe("/f.mp4");
  });

  it("without captions there is no overlay input and music becomes input 1", () => {
    const g = buildGraph({
      media,
      cuts,
      grade,
      audio: { ...audio, music: { file: "/m.mp3", gainDb: -18 } },
      quality: "final",
      overlay: null,
      music: "/m.mp3",
      out: "/f.mp4",
      scriptPath: "/g.txt",
    });
    expect(g.filterScript).not.toContain("overlay=");
    expect(g.filterScript).toContain("[1:a]");
    expect(g.args.filter((a) => a === "-i")).toHaveLength(2);
    expect(g.args[g.args.indexOf("/m.mp3") - 1]).toBe("-i");
  });

  it("preview quality scales to 540x960 with VideoToolbox", () => {
    const g = buildGraph({
      media,
      cuts,
      grade,
      audio,
      quality: "preview",
      overlay: "/o.mov",
      music: null,
      out: "/p.mp4",
      scriptPath: "/g.txt",
    });
    expect(g.args).toContain("h264_videotoolbox");
    expect(g.filterScript).toContain("scale=540:960");
  });

  it("loops music input when present", () => {
    const g = buildGraph({
      media,
      cuts,
      grade,
      audio: { ...audio, music: { file: "/m.mp3", gainDb: -18 } },
      quality: "final",
      overlay: "/o.mov",
      music: "/m.mp3",
      out: "/f.mp4",
      scriptPath: "/g.txt",
    });
    const i = g.args.indexOf("/m.mp3");
    expect(g.args.slice(i - 3, i)).toEqual(["-stream_loop", "-1", "-i"]);
    expect(g.filterScript).toContain("[2:a]");
  });
});
