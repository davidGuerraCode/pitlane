import { access } from "node:fs/promises";
import { join } from "node:path";
import { readJson, writeJson } from "../io.ts";
import type { Stage, StageContext } from "../runner.ts";
import { type AudioPlan, AudioPlanSchema, type ProjectState } from "../schemas.ts";
import { readState } from "../state.ts";

export const audioFile = (ctx: StageContext) => join(ctx.paths.work, "audio.json");
export const loadAudio = (ctx: StageContext) => readJson(audioFile(ctx), AudioPlanSchema);

const DUCK = { threshold: 0.05, ratio: 8, attackMs: 20, releaseMs: 300 };
const FORMAT = "aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo";
/** In balance mode each stem is normalized to this loudness before mixing, so neither buries the other. */
const STEM_LUFS = -23;
/** Wind buffeting is mostly rumble under ~100 Hz: two stacked high-passes (24 dB/oct) + FFT denoise for the hiss. */
const WIND: Record<AudioPlan["wind"], string> = {
  off: "",
  low: ",highpass=f=90,highpass=f=90,afftdn=nr=10:tn=1",
  high: ",highpass=f=150,highpass=f=150,afftdn=nr=20:tn=1",
};

/** Background music: what the project chose, else the preset's default (rides have music, talking reels don't). */
export const musicOn = (s: Pick<ProjectState, "preset" | "music">) => s.music ?? s.preset === "rodada-con-musica";

async function planAudio(ctx: StageContext): Promise<AudioPlan> {
  const state = await readState(ctx.projectDir);
  const { preset, wind, musicBalanceDb } = state;
  const { brand, resolve } = ctx.brand;
  const musicRel = musicOn(state) ? brand.music.default : null;
  if (musicOn(state) && !musicRel)
    throw new Error(
      preset === "rodada-con-musica"
        ? "audio: preset rodada-con-musica needs brand.music.default"
        : "audio: la música está activada pero el Brand Kit no tiene música por defecto",
    );
  return {
    music: musicRel ? { file: resolve(musicRel), gainDb: brand.music.gainDb } : null,
    duck: DUCK,
    targetLufs: brand.loudness.targetLufs,
    truePeakDb: brand.loudness.truePeakDb,
    mix: preset === "rodada-con-musica" ? "balance" : "duck",
    wind,
    musicBalanceDb: musicBalanceDb ?? brand.music.balanceDb,
  };
}

/**
 * filter_complex fragment: reads [va] (voice on the cut timeline), writes [aout].
 * Music input must be opened with `-stream_loop -1`; it is trimmed to `durationSec`.
 */
export function audioFilter(plan: AudioPlan, musicInputIndex: number | null, durationSec: number): string {
  const loudnorm = `loudnorm=I=${plan.targetLufs}:TP=${plan.truePeakDb}:LRA=11`;
  const clip = `[va]${FORMAT}${WIND[plan.wind]}`;
  if (!plan.music || musicInputIndex === null) return `${clip},${loudnorm}[aout]`;
  const musicIn = `[${musicInputIndex}:a]${FORMAT},atrim=duration=${durationSec},asetpts=N/SR/TB`;
  if (plan.mix === "balance") {
    // Ride footage: engine/wind is constant, so ducking would keep the music down the whole video.
    const stem = (lufs: number) => `loudnorm=I=${lufs}:TP=-2:LRA=11,${FORMAT}`;
    return [
      `${clip},${stem(STEM_LUFS)}[vbal]`,
      `${musicIn},${stem(STEM_LUFS + plan.musicBalanceDb)}[mbal]`,
      `[vbal][mbal]amix=inputs=2:duration=first:normalize=0,${loudnorm}[aout]`,
    ].join(";");
  }
  const d = plan.duck;
  return [
    `${clip},asplit=2[vmix][vkey]`,
    `${musicIn},volume=${plan.music.gainDb}dB[m]`,
    `[m][vkey]sidechaincompress=threshold=${d.threshold}:ratio=${d.ratio}:attack=${d.attackMs}:release=${d.releaseMs}[mduck]`,
    `[vmix][mduck]amix=inputs=2:duration=first:normalize=0,${loudnorm}[aout]`,
  ].join(";");
}

export const audioStage: Stage = {
  name: "audio",
  version: 3,
  async inputs(ctx) {
    const state = await readState(ctx.projectDir);
    const { preset, wind, musicBalanceDb } = state;
    const { brand, resolve } = ctx.brand;
    const music = musicOn(state) && brand.music.default ? [{ file: resolve(brand.music.default) }] : [];
    return [
      preset,
      wind,
      String(musicBalanceDb),
      `music:${musicOn(state)}`,
      JSON.stringify(brand.music),
      JSON.stringify(brand.loudness),
      ...music,
    ];
  },
  async run(ctx) {
    const plan = await planAudio(ctx);
    if (plan.music) {
      try {
        await access(plan.music.file);
      } catch {
        throw new Error(`audio: music file not found: ${plan.music.file}`);
      }
    }
    await writeJson(audioFile(ctx), AudioPlanSchema, plan);
    return [audioFile(ctx)];
  },
};
