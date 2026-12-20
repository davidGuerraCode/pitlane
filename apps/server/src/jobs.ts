import { EventEmitter } from "node:events";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { lockHolder, RENDER, type RunnerEvent, runPipeline, type Stage, updateState } from "@pitlane/pipeline";

/** How a terminal run names the server when it finds the project busy. */
const OWNER = "la app (pitlane ui)";

export type RunRequest = { only?: string; from?: string; force?: boolean; render?: boolean };
export type JobState = "queued" | "running" | "idle";

type Slot = { running: Promise<void> | null; pending: { req: RunRequest; done: Promise<void> } | null };

/** One job at a time per project; requests made while it runs merge into a single follow-up job. */
export class ProjectJobs {
  private slots = new Map<string, Slot>();
  private buses = new Map<string, EventEmitter>();

  private workspace: string;
  private stages: Stage[];

  constructor(workspace: string, stages: Stage[]) {
    this.workspace = workspace;
    this.stages = stages;
  }

  events(projectId: string): EventEmitter {
    let bus = this.buses.get(projectId);
    if (!bus) {
      bus = new EventEmitter();
      bus.setMaxListeners(50);
      this.buses.set(projectId, bus);
    }
    return bus;
  }

  busy(projectId: string): boolean {
    return this.slots.get(projectId)?.running != null;
  }

  /** Resolves when nothing is running or queued for the project. */
  async idle(projectId: string): Promise<void> {
    for (let s = this.slots.get(projectId); s?.running || s?.pending; s = this.slots.get(projectId)) {
      await (s.pending?.done ?? s.running);
    }
  }

  /** Resolves when the job that carries this request has finished (it may have been merged with others). */
  enqueue(projectId: string, req: RunRequest): Promise<void> {
    const slot = this.slots.get(projectId) ?? { running: null, pending: null };
    this.slots.set(projectId, slot);
    if (!slot.running) {
      slot.running = this.execute(projectId, req);
      return slot.running;
    }
    if (slot.pending) {
      slot.pending.req = this.merge(slot.pending.req, req);
      return slot.pending.done;
    }
    const pending = { req, done: Promise.resolve() };
    pending.done = slot.running.then(() => {
      slot.pending = null;
      slot.running = this.execute(projectId, pending.req);
      return slot.running;
    });
    slot.pending = pending;
    this.emit(projectId, "job", { state: "queued" });
    return pending.done;
  }

  private startIndex(req: RunRequest): number {
    const name = req.only ?? req.from;
    const i = name ? this.stages.findIndex((s) => s.name === name) : 0;
    return Math.max(0, i);
  }

  /**
   * Two requests become one run. `only`/`from` already force from their stage in the runner, so a merged job
   * becomes `from` the earliest such stage (earlier stages run incrementally). A global force survives only
   * when one request asked for it without naming a stage.
   */
  private merge(a: RunRequest, b: RunRequest): RunRequest {
    const render = a.render || b.render || undefined;
    if (a.only !== undefined && a.only === b.only)
      return { only: a.only, force: a.force || b.force || undefined, render };
    const globalForce = [a, b].some((r) => r.force && r.only === undefined && r.from === undefined);
    if (globalForce) return { force: true, render };
    const named = [a, b].filter((r) => r.only !== undefined || r.from !== undefined);
    if (named.length === 0) return { render };
    const from = this.stages[Math.min(...named.map((r) => this.startIndex(r)))]?.name;
    return { from, render };
  }

  /** Publish an SSE event to everyone watching the project. */
  emit(projectId: string, event: string, data: unknown) {
    this.events(projectId).emit("event", event, data);
  }

  private async execute(projectId: string, req: RunRequest): Promise<void> {
    const dir = join(this.workspace, "projects", projectId);
    const onEvent = (e: RunnerEvent) => this.emit(projectId, "runner", e);
    this.emit(projectId, "job", { state: "running" });
    try {
      const owner = OWNER; // both runs of a job
      const state = await runPipeline(dir, this.stages, {
        only: req.only,
        from: req.from,
        force: req.force,
        onEvent,
        owner,
      });
      // Only the line's own stages: an earlier failed render must not block the next try.
      const failed = this.stages.some((s) => state.stages[s.name]?.status === "failed");
      if (req.render && !failed) await runPipeline(dir, [RENDER], { force: req.force, onEvent, owner });
    } catch (e) {
      this.emit(projectId, "runner", { stage: "-", type: "fail", detail: e instanceof Error ? e.message : String(e) });
    } finally {
      const slot = this.slots.get(projectId)!;
      slot.running = null;
      if (!slot.pending) this.emit(projectId, "job", { state: "idle" });
    }
  }

  /** A stage left "running" means the server died mid-run: mark it failed so the UI does not spin forever. */
  async recover(): Promise<void> {
    const ids = await readdir(join(this.workspace, "projects")).catch(() => [] as string[]);
    for (const id of ids) {
      const dir = join(this.workspace, "projects", id);
      if (await lockHolder(dir)) continue; // a terminal run is still on it: its stages really are running
      await updateState(dir, (st) => {
        for (const s of Object.values(st.stages)) {
          if (s.status === "running") {
            s.status = "failed";
            s.error = "interrumpido: el servidor se reinició";
          }
        }
      }).catch(() => null); // not a valid project: leave it alone
    }
  }
}
