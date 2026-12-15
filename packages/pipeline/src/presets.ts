import type { StageContext } from "./runner.ts";
import { readState } from "./state.ts";

/**
 * Stages a preset does not need. Rides have no speech (no transcript, silence cuts or captions) and keep a centered
 * crop (no face to follow).
 */
const SKIPS: Record<string, readonly string[]> = {
  "rodada-con-musica": ["transcribe", "cut-silences", "captions", "reframe"],
};

/** Skip reason for `stage` under the project's preset (or because it is a clip), or null when it applies. */
export async function presetSkip(ctx: StageContext, stage: string): Promise<string | null> {
  const { preset, clip } = await readState(ctx.projectDir);
  if (clip && stage === "highlights") return "los clips no buscan momentos";
  if (SKIPS[preset]?.includes(stage))
    return stage === "reframe" ? "encuadre centrado en rodadas" : `no aplica a ${preset}`;
  return null;
}
