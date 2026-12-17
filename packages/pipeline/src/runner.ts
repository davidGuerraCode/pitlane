import { appendFileSync } from "node:fs";
import { access, appendFile, rm } from "node:fs/promises";
import { join, relative, resolve, sep } from "node:path";
import { type LoadedBrand, loadBrand } from "./brand.ts";
import { withRunLock } from "./lock.ts";
import type { ProjectState, StageState } from "./schemas.ts";
import { type HashPart, hashInputs, readState, updateState } from "./state.ts";
import { type ProjectPaths, projectPaths } from "./workspace.ts";

export interface StageContext {
  projectDir: string;
  paths: ProjectPaths;
  brand: LoadedBrand;
  log: string;
  options: Record<string, string>;
  /** Report something the user should know about a successful run (also written to the log). */
  warn(message: string): void;
}

export interface Stage {
  name: string;
  version: number;
  inputs(ctx: StageContext): Promise<HashPart[]>;
  /** Returns the output paths it wrote. */
  run(ctx: StageContext): Promise<string[]>;
  /**
   * A reason when the stage does not apply to this project (e.g. captions on a music-only ride). Checked before
   * inputs(), which may depend on files a skipped upstream stage never wrote.
   */
  skip?(ctx: StageContext): Promise<string | null>;
}

export type RunnerEvent = {
  stage: string;
  type: "skip" | "start" | "done" | "fail" | "retry" | "warn";
  detail?: string;
  durationMs?: number;
};

export interface RunOptions {
  only?: string;
  from?: string;
  force?: boolean;
  retries?: number;
  options?: Record<string, string>;
  onEvent?: (e: RunnerEvent) => void;
  /** Who runs, shown to whoever finds the project busy (see lock.ts). */
  owner?: string;
}

const EMPTY: StageState = {
  status: "pending",
  inputHash: null,
  outputs: [],
  updatedAt: null,
  error: null,
  attempts: 0,
  skipReason: null,
};

export async function makeContext(
  projectDir: string,
  stageName: string,
  options: Record<string, string> = {},
  onWarn: (message: string) => void = () => {},
): Promise<StageContext> {
  const paths = projectPaths(projectDir);
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  return {
    projectDir: paths.root,
    paths,
    brand: await loadBrand(paths.workspaceRoot),
    log: join(paths.logs, `${stamp}-${stageName}.log`),
    options,
    warn: onWarn,
  };
}

export async function computeInputHash(stage: Stage, ctx: StageContext): Promise<string> {
  const reason = (await stage.skip?.(ctx)) ?? null;
  // A skip depends only on its reason, not on how the stage would run: a version bump must not re-skip it.
  if (reason !== null) return hashInputs([stage.name, "skipped", reason]);
  return hashInputs([stage.name, String(stage.version), ...(await stage.inputs(ctx))]);
}

/** Stage outputs come from hand-editable project.yaml: only delete inside the project, never source footage. */
function isDeletable(paths: ProjectPaths, file: string): boolean {
  const rel = relative(paths.root, resolve(file));
  return rel !== "" && !rel.startsWith("..") && !rel.startsWith(`01_raw${sep}`) && rel !== "01_raw";
}

async function allExist(files: string[]): Promise<boolean> {
  try {
    await Promise.all(files.map((f) => access(f)));
    return true;
  } catch {
    return false;
  }
}

async function updateStage(projectDir: string, name: string, patch: Partial<StageState>): Promise<ProjectState> {
  // Re-read so writes a stage made to state (e.g. preview's review entry) are kept.
  return updateState(projectDir, (state) => {
    state.stages[name] = { ...EMPTY, ...state.stages[name], ...patch, updatedAt: new Date().toISOString() };
  });
}

/** Runs `stages` holding the project's run lock: a second run of the same project (CLI or server) is refused. */
export async function runPipeline(projectDir: string, stages: Stage[], opts: RunOptions = {}): Promise<ProjectState> {
  return withRunLock(projectDir, opts.owner ?? "otro proceso de pitlane", () => runStages(projectDir, stages, opts));
}

async function runStages(projectDir: string, stages: Stage[], opts: RunOptions): Promise<ProjectState> {
  const retries = opts.retries ?? 2;
  const emit = opts.onEvent ?? (() => {});
  const names = stages.map((s) => s.name);
  for (const n of [opts.only, opts.from]) {
    if (n !== undefined && !names.includes(n)) throw new Error(`unknown stage "${n}" (stages: ${names.join(", ")})`);
  }
  const fromIndex = opts.from ? names.indexOf(opts.from) : -1;
  let state = await readState(projectDir);

  for (const [i, stage] of stages.entries()) {
    if (opts.only && stage.name !== opts.only) continue;
    const ctx = await makeContext(projectDir, stage.name, opts.options, (detail) => {
      appendFileSync(ctx.log, `# warning: ${detail}\n`);
      emit({ stage: stage.name, type: "warn", detail });
    });
    let inputHash: string;
    let skipReason: string | null;
    try {
      skipReason = (await stage.skip?.(ctx)) ?? null;
      inputHash = await computeInputHash(stage, ctx);
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      state = await updateStage(projectDir, stage.name, { status: "failed", error: message });
      emit({ stage: stage.name, type: "fail", detail: message });
      return state;
    }
    const prev = state.stages[stage.name] ?? EMPTY;
    if (skipReason !== null) {
      if (prev.status !== "skipped" || prev.inputHash !== inputHash) {
        // Outputs of an earlier run (e.g. before a preset change) must not reach later stages.
        await Promise.all(prev.outputs.filter((f) => isDeletable(ctx.paths, f)).map((f) => rm(f, { force: true })));
        state = await updateStage(projectDir, stage.name, {
          status: "skipped",
          inputHash,
          outputs: [],
          error: null,
          attempts: 0,
          skipReason,
        });
      }
      emit({ stage: stage.name, type: "skip", detail: skipReason });
      continue;
    }
    const forced = opts.force || opts.only === stage.name || (fromIndex >= 0 && i >= fromIndex);
    const upToDate =
      (prev.status === "done" || prev.status === "approved") &&
      prev.inputHash === inputHash &&
      (await allExist(prev.outputs));
    if (upToDate && !forced) {
      emit({ stage: stage.name, type: "skip" });
      continue;
    }

    emit({ stage: stage.name, type: "start" });
    await appendFile(ctx.log, `# stage ${stage.name} v${stage.version} inputHash=${inputHash}\n`);
    const started = Date.now();
    let attempts = 0;
    for (;;) {
      attempts++;
      state = await updateStage(projectDir, stage.name, { status: "running", error: null, attempts });
      try {
        const outputs = await stage.run(ctx);
        state = await updateStage(projectDir, stage.name, {
          status: "done",
          inputHash,
          outputs,
          attempts,
          skipReason: null,
        });
        emit({ stage: stage.name, type: "done", durationMs: Date.now() - started });
        break;
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        await appendFile(ctx.log, `# attempt ${attempts} failed: ${message}\n`);
        if (attempts <= retries) {
          emit({ stage: stage.name, type: "retry", detail: message });
          continue;
        }
        state = await updateStage(projectDir, stage.name, { status: "failed", error: message, attempts });
        emit({ stage: stage.name, type: "fail", detail: message });
        return state;
      }
    }
  }
  return state;
}
