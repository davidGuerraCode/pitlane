import type { StageContext } from "./runner.ts";
import { readState } from "./state.ts";

/** Stages a preset does not need. Rides have no speech: no transcript, no silence cuts, no captions. */
const SKIPS: Record<string, readonly string[]> = {
  "rodada-con-musica": ["transcribe", "cut-silences", "captions"],
};

/** Skip reason for `stage` under the project's preset, or null when it applies. */
export async function presetSkip(ctx: StageContext, stage: string): Promise<string | null> {
  const { preset } = await readState(ctx.projectDir);
  return SKIPS[preset]?.includes(stage) ? `no aplica a ${preset}` : null;
}
