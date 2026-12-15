import { access } from "node:fs/promises";
import { join } from "node:path";
import { readJson, writeJson } from "../io.ts";
import type { Stage, StageContext } from "../runner.ts";
import { type AudioPlan, AudioPlanSchema } from "../schemas.ts";
import { readState } from "../state.ts";

export const audioFile = (ctx: StageContext) => join(ctx.paths.work, "audio.json");
export const loadAudio = (ctx: StageContext) => readJson(audioFile(ctx), AudioPlanSchema);

const DUCK = { threshold: 0.05, ratio: 8, attackMs: 20, releaseMs: 300 };
const FORMAT = "aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo";
/** In balance mode each stem is normalized to this loudness before mixing, so neither buries the other. */
const STEM_LUFS = -23;

async function planAudio(ctx: StageContext): Promise<AudioPlan> {
  const { preset } = await readState(ctx.projectDir);
  const { brand, resolve } = ctx.brand;
  const musicRel = brand.music.default;
  if (preset === "rodada-con-musica" && !musicRel)
    throw new Error("audio: preset rodada-con-musica needs brand.music.default");
  return {
    music: musicRel ? { file: resolve(musicRel), gainDb: brand.music.gainDb } : null,
    duck: DUCK,
    targetLufs: brand.loudness.targetLufs,
    truePeakDb: brand.loudness.truePeakDb,
    mix: preset === "rodada-con-musica" ? "balance" : "duck",
  };
}

/**
 * filter_complex fragment: reads [va] (voice on the cut timeline), writes [aout].
 * Music input must be opened with `-stream_loop -1`; it is trimmed to `durationSec`.
 */
export function audioFilter(plan: AudioPlan, musicInputIndex: number | null, durationSec: number): string {
  const loudnorm = `loudnorm=I=${plan.targetLufs}:TP=${plan.truePeakDb}:LRA=11`;
  if (!plan.music || musicInputIndex === null) return `[va]${FORMAT},${loudnorm}[aout]`;
  const musicIn = `[${musicInputIndex}:a]${FORMAT},atrim=duration=${durationSec},asetpts=N/SR/TB`;
  if (plan.mix === "balance") {
    // Ride footage: engine/wind is constant, so ducking would keep the music down the whole video.
    const stem = `loudnorm=I=${STEM_LUFS}:TP=-2:LRA=11,${FORMAT}`;
    return [
      `[va]${FORMAT},${stem}[vbal]`,
      `${musicIn},${stem}[mbal]`,
      `[vbal][mbal]amix=inputs=2:duration=first:normalize=0,${loudnorm}[aout]`,
    ].join(";");
  }
  const d = plan.duck;
  return [
    `[va]${FORMAT},asplit=2[vmix][vkey]`,
    `${musicIn},volume=${plan.music.gainDb}dB[m]`,
    `[m][vkey]sidechaincompress=threshold=${d.threshold}:ratio=${d.ratio}:attack=${d.attackMs}:release=${d.releaseMs}[mduck]`,
    `[vmix][mduck]amix=inputs=2:duration=first:normalize=0,${loudnorm}[aout]`,
  ].join(";");
}

export const audioStage: Stage = {
  name: "audio",
  version: 2,
  async inputs(ctx) {
    const { preset } = await readState(ctx.projectDir);
    const { brand, resolve } = ctx.brand;
    const music = brand.music.default ? [{ file: resolve(brand.music.default) }] : [];
    return [preset, JSON.stringify(brand.music), JSON.stringify(brand.loudness), ...music];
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
