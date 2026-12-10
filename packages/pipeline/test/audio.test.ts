import { readFile, writeFile, mkdtemp } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { audioFilter, audioStage } from "../src/stages/audio.ts";
import { runPipeline } from "../src/runner.ts";
import { readState, writeState } from "../src/state.ts";
import { AudioPlanSchema, type AudioPlan } from "../src/schemas.ts";
import { createProject, initWorkspace } from "../src/workspace.ts";

async function setup(preset: "reel-hablado" | "rodada-con-musica", music: string | null) {
  const root = await mkdtemp(join(tmpdir(), "pitlane-audio-"));
  await initWorkspace(root);
  const dir = await createProject(root, { title: "a", date: "2026-12-09", preset });
  if (music) {
    execFileSync("ffmpeg", ["-loglevel", "error", "-f", "lavfi", "-i", "sine=frequency=220:duration=3", join(root, "brand-kit", "music", "pista.mp3")]);
    const f = join(root, "brand-kit", "brand.yaml");
    await writeFile(f, (await readFile(f, "utf8")).replace(/default: null.*$/m, `default: ${music}`));
  }
  return { root, dir };
}

const plan = (dir: string) => readFile(join(dir, "02_work", "audio.json"), "utf8").then((t) => AudioPlanSchema.parse(JSON.parse(t)));

describe("audioStage", () => {
  it("reel-hablado without default music plans voice only", async () => {
    const { dir } = await setup("reel-hablado", null);
    await runPipeline(dir, [audioStage], { retries: 0 });
    const p = await plan(dir);
    expect(p.music).toBeNull();
    expect(p.targetLufs).toBe(-14);
    expect(p.truePeakDb).toBe(-1.5);
  });

  it("reel-hablado with default music uses it at the brand gain", async () => {
    const { root, dir } = await setup("reel-hablado", "music/pista.mp3");
    await runPipeline(dir, [audioStage], { retries: 0 });
    expect((await plan(dir)).music).toEqual({ file: join(root, "brand-kit", "music", "pista.mp3"), gainDb: -18 });
  });

  it("rodada-con-musica fails without default music", async () => {
    const { dir } = await setup("rodada-con-musica", null);
    const state = await runPipeline(dir, [audioStage], { retries: 0 });
    expect(state.stages.audio?.error).toBe("audio: preset rodada-con-musica needs brand.music.default");
  });

  it("fails naming a missing music file", async () => {
    const { root, dir } = await setup("reel-hablado", "music/pista.mp3");
    const f = join(root, "brand-kit", "brand.yaml");
    await writeFile(f, (await readFile(f, "utf8")).replace("music/pista.mp3", "music/nope.mp3"));
    const state = await runPipeline(dir, [audioStage], { retries: 0 });
    expect(state.stages.audio?.error).toBe(`audio: music file not found: ${join(root, "brand-kit", "music", "nope.mp3")}`);
  });

  it("re-plans when the project preset changes", async () => {
    const { dir } = await setup("reel-hablado", null);
    await runPipeline(dir, [audioStage], {});
    const s = await readState(dir);
    await writeState(dir, { ...s, preset: "rodada-con-musica" });
    const state = await runPipeline(dir, [audioStage], { retries: 0 });
    expect(state.stages.audio?.status).toBe("failed");
  });
});

describe("audioFilter", () => {
  const base: AudioPlan = { music: null, duck: { threshold: 0.05, ratio: 8, attackMs: 20, releaseMs: 300 }, targetLufs: -14, truePeakDb: -1.5 };

  it("normalizes voice only without music", () => {
    const f = audioFilter(base, null, 5);
    expect(f).toContain("[va]");
    expect(f).toContain("loudnorm=I=-14:TP=-1.5");
    expect(f).not.toContain("sidechaincompress");
    expect(f.endsWith("[aout]")).toBe(true);
  });

  it("ducks music under the voice", () => {
    const f = audioFilter({ ...base, music: { file: "/m.mp3", gainDb: -18 } }, 2, 5);
    expect(f).toContain("[2:a]");
    expect(f).toContain("volume=-18dB");
    expect(f).toContain("sidechaincompress=threshold=0.05:ratio=8:attack=20:release=300");
    expect(f).toContain("atrim=duration=5");
    expect(f).toContain("loudnorm=I=-14");
  });

  it("is a valid ffmpeg graph that lands near -14 LUFS", async () => {
    const d = await mkdtemp(join(tmpdir(), "pitlane-af-"));
    const voice = join(d, "v.wav");
    const music = join(d, "m.wav");
    execFileSync("ffmpeg", ["-loglevel", "error", "-f", "lavfi", "-i", "sine=frequency=440:duration=6", "-af", "volume=-25dB", voice]);
    execFileSync("ffmpeg", ["-loglevel", "error", "-f", "lavfi", "-i", "sine=frequency=110:duration=2", music]);
    const graph = `[0:a]anull[va];` + audioFilter({ ...base, music: { file: music, gainDb: -18 } }, 1, 6);
    const out = join(d, "o.wav");
    execFileSync("ffmpeg", ["-loglevel", "error", "-i", voice, "-stream_loop", "-1", "-i", music, "-filter_complex", graph, "-map", "[aout]", out]);
    const stderr = execFileSync("sh", ["-c", `ffmpeg -hide_banner -i '${out}' -af ebur128=framelog=quiet -f null - 2>&1`], { encoding: "utf8" });
    const lufs = Number(/I:\s+(-?[\d.]+) LUFS/.exec(stderr)?.[1]);
    expect(Math.abs(lufs + 14)).toBeLessThan(1.5);
  });
});
