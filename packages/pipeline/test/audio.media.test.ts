import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { runPipeline } from "../src/runner.ts";
import { type AudioPlan, AudioPlanSchema } from "../src/schemas.ts";
import { audioFilter, audioStage } from "../src/stages/audio.ts";
import { readState, writeState } from "../src/state.ts";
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
  it("reel-hablado with music turned on uses the default track at the brand gain", async () => {
    const { root, dir } = await setup("reel-hablado", "music/pista.mp3");
    await writeState(dir, { ...(await readState(dir)), music: true });
    await runPipeline(dir, [audioStage], { retries: 0 });
    expect((await plan(dir)).music).toEqual({ file: join(root, "brand-kit", "music", "pista.mp3"), gainDb: -18 });
  });

  it("rodada-con-musica balances music with the ride audio instead of ducking it", async () => {
    const { dir } = await setup("rodada-con-musica", "music/pista.mp3");
    await runPipeline(dir, [audioStage], { retries: 0 });
    expect((await plan(dir)).mix).toBe("balance");
  });

  it("a project's music balance overrides the brand default", async () => {
    const { dir } = await setup("rodada-con-musica", "music/pista.mp3");
    await writeState(dir, { ...(await readState(dir)), musicBalanceDb: 4 });
    await runPipeline(dir, [audioStage], { retries: 0 });
    expect((await plan(dir)).musicBalanceDb).toBe(4);
  });

  it("fails naming a missing music file", async () => {
    const { root, dir } = await setup("rodada-con-musica", "music/pista.mp3");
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
    wind: "off",
    musicBalanceDb: 0,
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

  it("wind reduction removes low rumble from the clip audio and leaves the mids alone", async () => {
    const d = await mkdtemp(join(tmpdir(), "pitlane-wind-"));
    const rumble = join(d, "rumble.wav");
    const tone = join(d, "tone.wav");
    const clip = join(d, "clip.wav");
    ff(["-f", "lavfi", "-i", "anoisesrc=d=6:c=brown:a=0.6", "-af", "lowpass=f=100,lowpass=f=100,volume=12dB", rumble]);
    ff(["-f", "lavfi", "-i", "sine=frequency=1000:duration=6", "-af", "volume=-12dB", tone]);
    ff(["-i", rumble, "-i", tone, "-filter_complex", "amix=inputs=2:normalize=0", clip]);
    const levels = (wind: AudioPlan["wind"]) => {
      const out = join(d, `o-${wind}.wav`);
      // No loudnorm here: compare the clip chain itself.
      const graph = `[0:a]anull[va];${audioFilter({ ...base, wind }, null, 6).replace(/,loudnorm=[^[]+/, "")}`;
      ff(["-i", clip, "-filter_complex", graph, "-map", "[aout]", out]);
      return { rumble: bandLufs(out, "lowpass=f=100"), tone: bandLufs(out, "bandpass=f=1000:w=200") };
    };
    const off = levels("off");
    const low = levels("low");
    expect(off.rumble - low.rumble).toBeGreaterThan(10);
    expect(Math.abs(off.tone - low.tone)).toBeLessThan(1);
  });

  it("music balance puts the music the chosen number of dB over the ride audio", async () => {
    const d = await mkdtemp(join(tmpdir(), "pitlane-bal6-"));
    const engine = join(d, "engine.wav");
    const music = join(d, "music.wav");
    ff(["-f", "lavfi", "-i", "anoisesrc=d=8:c=white:a=0.8", "-af", "highpass=f=3000,highpass=f=3000", engine]);
    ff(["-f", "lavfi", "-i", "sine=frequency=220:duration=8", "-af", "volume=-20dB", music]);
    const out = join(d, "o.wav");
    const plan6: AudioPlan = { ...base, mix: "balance", musicBalanceDb: 6, music: { file: music, gainDb: -18 } };
    const graph = `[0:a]anull[va];${audioFilter(plan6, 1, 8)}`;
    ff(["-i", engine, "-stream_loop", "-1", "-i", music, "-filter_complex", graph, "-map", "[aout]", out]);
    const diff = bandLufs(out, "lowpass=f=500,lowpass=f=500") - bandLufs(out, "highpass=f=3000,highpass=f=3000");
    expect(Math.abs(diff - 6)).toBeLessThan(1.5);
  });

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
