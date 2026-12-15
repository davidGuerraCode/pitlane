import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { runPipeline } from "../src/runner.ts";
import { type AudioPlan, AudioPlanSchema } from "../src/schemas.ts";
import { audioFilter, audioStage } from "../src/stages/audio.ts";
import { createProject, initWorkspace } from "../src/workspace.ts";

async function setup(preset: "reel-hablado" | "rodada-con-musica", music: string | null) {
  const root = await mkdtemp(join(tmpdir(), "pitlane-audio-"));
  await initWorkspace(root);
  const dir = await createProject(root, { title: "a", date: "2026-12-09", preset });
  if (music) {
    execFileSync("ffmpeg", [
      "-loglevel",
      "error",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=220:duration=3",
      join(root, "brand-kit", "music", "pista.mp3"),
    ]);
    const f = join(root, "brand-kit", "brand.yaml");
    await writeFile(f, (await readFile(f, "utf8")).replace(/default: null.*$/m, `default: ${music}`));
  }
  return { root, dir };
}

const plan = (dir: string) =>
  readFile(join(dir, "02_work", "audio.json"), "utf8").then((t) => AudioPlanSchema.parse(JSON.parse(t)));

describe("audioStage with music files", () => {
  it("reel-hablado with default music uses it at the brand gain", async () => {
    const { root, dir } = await setup("reel-hablado", "music/pista.mp3");
    await runPipeline(dir, [audioStage], { retries: 0 });
    expect((await plan(dir)).music).toEqual({ file: join(root, "brand-kit", "music", "pista.mp3"), gainDb: -18 });
  });

  it("rodada-con-musica balances music with the ride audio instead of ducking it", async () => {
    const { dir } = await setup("rodada-con-musica", "music/pista.mp3");
    await runPipeline(dir, [audioStage], { retries: 0 });
    expect((await plan(dir)).mix).toBe("balance");
  });

  it("fails naming a missing music file", async () => {
    const { root, dir } = await setup("reel-hablado", "music/pista.mp3");
    const f = join(root, "brand-kit", "brand.yaml");
    await writeFile(f, (await readFile(f, "utf8")).replace("music/pista.mp3", "music/nope.mp3"));
    const state = await runPipeline(dir, [audioStage], { retries: 0 });
    expect(state.stages.audio?.error).toBe(
      `audio: music file not found: ${join(root, "brand-kit", "music", "nope.mp3")}`,
    );
  });
});

describe("audioFilter in ffmpeg", () => {
  const base: AudioPlan = {
    music: null,
    duck: { threshold: 0.05, ratio: 8, attackMs: 20, releaseMs: 300 },
    targetLufs: -14,
    truePeakDb: -1.5,
    mix: "duck",
  };

  const ff = (args: string[]) => execFileSync("ffmpeg", ["-loglevel", "error", "-y", ...args]);
  /** Perceived loudness (LUFS) of one frequency band of the mix. */
  const bandLufs = (file: string, band: string) => {
    const out = execFileSync(
      "sh",
      ["-c", `ffmpeg -hide_banner -i '${file}' -af ${band},ebur128=framelog=quiet -f null - 2>&1`],
      { encoding: "utf8" },
    );
    return Number(/I:\s+(-?[\d.]+) LUFS/.exec(out)?.[1]);
  };

  it("balance mix keeps quiet music as loud as constant engine/wind noise", async () => {
    // Real case: engine at about -10 dB mean, music at -16 dB. Duck mode buried the music 40 dB under the engine.
    const d = await mkdtemp(join(tmpdir(), "pitlane-bal-"));
    const engine = join(d, "engine.wav");
    const music = join(d, "music.wav");
    ff(["-f", "lavfi", "-i", "anoisesrc=d=8:c=white:a=0.8", "-af", "highpass=f=3000,highpass=f=3000", engine]);
    ff(["-f", "lavfi", "-i", "sine=frequency=220:duration=8", "-af", "volume=-20dB", music]);
    const out = join(d, "o.wav");
    const graph = `[0:a]anull[va];${audioFilter({ ...base, mix: "balance", music: { file: music, gainDb: -18 } }, 1, 8)}`;
    ff(["-i", engine, "-stream_loop", "-1", "-i", music, "-filter_complex", graph, "-map", "[aout]", out]);
    const musicLufs = bandLufs(out, "lowpass=f=500,lowpass=f=500");
    const engineLufs = bandLufs(out, "highpass=f=3000,highpass=f=3000");
    expect(Math.abs(musicLufs - engineLufs)).toBeLessThan(4);
  });

  it("is a valid ffmpeg graph that lands near -14 LUFS", async () => {
    const d = await mkdtemp(join(tmpdir(), "pitlane-af-"));
    const voice = join(d, "v.wav");
    const music = join(d, "m.wav");
    execFileSync("ffmpeg", [
      "-loglevel",
      "error",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=440:duration=6",
      "-af",
      "volume=-25dB",
      voice,
    ]);
    execFileSync("ffmpeg", ["-loglevel", "error", "-f", "lavfi", "-i", "sine=frequency=110:duration=2", music]);
    const graph = `[0:a]anull[va];${audioFilter({ ...base, music: { file: music, gainDb: -18 } }, 1, 6)}`;
    const out = join(d, "o.wav");
    execFileSync("ffmpeg", [
      "-loglevel",
      "error",
      "-i",
      voice,
      "-stream_loop",
      "-1",
      "-i",
      music,
      "-filter_complex",
      graph,
      "-map",
      "[aout]",
      out,
    ]);
    const stderr = execFileSync(
      "sh",
      ["-c", `ffmpeg -hide_banner -i '${out}' -af ebur128=framelog=quiet -f null - 2>&1`],
      { encoding: "utf8" },
    );
    const lufs = Number(/I:\s+(-?[\d.]+) LUFS/.exec(stderr)?.[1]);
    expect(Math.abs(lufs + 14)).toBeLessThan(1.5);
  });
});
