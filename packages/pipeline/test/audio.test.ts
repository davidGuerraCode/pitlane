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

describe("audioStage", () => {
  it("reel-hablado without default music plans voice only", async () => {
    const { dir } = await setup("reel-hablado", null);
    await runPipeline(dir, [audioStage], { retries: 0 });
    const p = await plan(dir);
    expect(p.music).toBeNull();
    expect(p.targetLufs).toBe(-14);
    expect(p.truePeakDb).toBe(-1.5);
  });

  it("rodada-con-musica fails without default music", async () => {
    const { dir } = await setup("rodada-con-musica", null);
    const state = await runPipeline(dir, [audioStage], { retries: 0 });
    expect(state.stages.audio?.error).toBe("audio: preset rodada-con-musica needs brand.music.default");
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

describe("music is opt-in for talking reels", () => {
  /** A Brand Kit with default music (the file only has to exist for the plan). */
  async function withMusic(preset: "reel-hablado" | "rodada-con-musica") {
    const { root, dir } = await setup(preset, null);
    await writeFile(join(root, "brand-kit", "music", "pista.mp3"), "mp3");
    const f = join(root, "brand-kit", "brand.yaml");
    await writeFile(f, (await readFile(f, "utf8")).replace(/default: null.*$/m, "default: music/pista.mp3"));
    return dir;
  }

  it("a talking reel has no music by default, and gets it once the project turns it on", async () => {
    // TestVideo1's review had the Brand Kit's lofi track under the voice although nobody asked for music.
    const dir = await withMusic("reel-hablado");
    await runPipeline(dir, [audioStage], { retries: 0 });
    expect((await plan(dir)).music).toBeNull();
    await writeState(dir, { ...(await readState(dir)), music: true });
    await runPipeline(dir, [audioStage], { retries: 0 });
    expect((await plan(dir)).music?.file).toMatch(/pista\.mp3$/);
  });

  it("a ride keeps its music by default and can drop it, even with no music in the Brand Kit", async () => {
    expect(
      (await runPipeline(await withMusic("rodada-con-musica"), [audioStage], { retries: 0 })).stages.audio?.error,
    ).toBeFalsy();
    const { dir } = await setup("rodada-con-musica", null);
    await writeState(dir, { ...(await readState(dir)), music: false });
    const state = await runPipeline(dir, [audioStage], { retries: 0 });
    expect(state.stages.audio?.error).toBeFalsy();
    expect((await plan(dir)).music).toBeNull();
  });
});

describe("audioFilter", () => {
  const base: AudioPlan = {
    music: null,
    duck: { threshold: 0.05, ratio: 8, attackMs: 20, releaseMs: 300 },
    targetLufs: -14,
    truePeakDb: -1.5,
    mix: "duck",
    wind: "off",
    musicBalanceDb: 0,
  };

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
});
