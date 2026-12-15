import { computeInputHash, makeContext, type Stage } from "./runner.ts";
import type { StageStatus } from "./schemas.ts";
import { readState } from "./state.ts";

export type StageView = {
  name: string;
  status: StageStatus;
  /** The stage's recorded result still matches its inputs (false = stale, needs a re-run). */
  current: boolean;
  skipReason: string | null;
  error: string | null;
};

export async function projectStatus(projectDir: string, stages: Stage[]): Promise<StageView[]> {
  const state = await readState(projectDir);
  return Promise.all(
    stages.map(async (stage) => {
      const st = state.stages[stage.name];
      const status = st?.status ?? "pending";
      let current = false;
      if (status === "done" || status === "approved" || status === "skipped") {
        try {
          current = st?.inputHash === (await computeInputHash(stage, await makeContext(projectDir, stage.name)));
        } catch {
          current = false;
        }
      }
      return { name: stage.name, status, current, skipReason: st?.skipReason ?? null, error: st?.error ?? null };
    }),
  );
}
