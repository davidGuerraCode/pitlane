import { access, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { runPipeline, type Stage, type StageContext } from "../src/runner.ts";
import { readState, writeState } from "../src/state.ts";
import { createProject, initWorkspace } from "../src/workspace.ts";

async function project() {
  const root = await mkdtemp(join(tmpdir(), "pitlane-run-"));
  await initWorkspace(root);
  return createProject(root, { title: "t", date: "2026-12-09" });
}

/** a writes a.txt; b reads a.txt writes b.txt; c reads b.txt writes c.txt */
function fakeStages(opts: { bFailures?: number } = {}) {
  let bCalls = 0;
  const out = (ctx: StageContext, n: string) => join(ctx.paths.work, `${n}.txt`);
  const a: Stage = {
    name: "a",
    version: 1,
    inputs: async () => [],
    run: async (ctx) => {
      await writeFile(out(ctx, "a"), "A");
      return [out(ctx, "a")];
    },
  };
  const b: Stage = {
    name: "b",
    version: 1,
    inputs: async (ctx) => [{ file: out(ctx, "a") }],
    run: async (ctx) => {
      bCalls++;
      if (bCalls <= (opts.bFailures ?? 0)) throw new Error(`b failed ${bCalls}`);
      await writeFile(out(ctx, "b"), `B${await readFile(out(ctx, "a"), "utf8")}`);
      return [out(ctx, "b")];
    },
  };
  const c: Stage = {
    name: "c",
    version: 1,
    inputs: async (ctx) => [{ file: out(ctx, "b") }],
    run: async (ctx) => {
      await writeFile(out(ctx, "c"), "C");
      return [out(ctx, "c")];
    },
  };
  return [a, b, c];
}

function recorder() {
  const events: string[] = [];
  return { events, onEvent: (e: { stage: string; type: string }) => events.push(`${e.type}:${e.stage}`) };
}

describe("runPipeline", () => {
  it("runs every stage first, then skips all when nothing changed", async () => {
    const dir = await project();
    const r1 = recorder();
    await runPipeline(dir, fakeStages(), { onEvent: r1.onEvent });
    expect(r1.events).toEqual(["start:a", "done:a", "start:b", "done:b", "start:c", "done:c"]);
    const r2 = recorder();
    await runPipeline(dir, fakeStages(), { onEvent: r2.onEvent });
    expect(r2.events).toEqual(["skip:a", "skip:b", "skip:c"]);
  });

  it("re-runs only downstream stages when an intermediate file changes", async () => {
    const dir = await project();
    await runPipeline(dir, fakeStages(), {});
    await writeFile(join(dir, "02_work", "a.txt"), "A-edited");
    const r = recorder();
    await runPipeline(dir, fakeStages(), { onEvent: r.onEvent });
    expect(r.events).toEqual(["skip:a", "start:b", "done:b", "start:c", "done:c"]);
  });

  it("only runs the named stage", async () => {
    const dir = await project();
    await runPipeline(dir, fakeStages(), {});
    const r = recorder();
    await runPipeline(dir, fakeStages(), { only: "c", onEvent: r.onEvent });
    expect(r.events).toEqual(["start:c", "done:c"]);
  });

  it("from re-runs that stage and everything after it", async () => {
    const dir = await project();
    await runPipeline(dir, fakeStages(), {});
    const r = recorder();
    await runPipeline(dir, fakeStages(), { from: "b", onEvent: r.onEvent });
    expect(r.events).toEqual(["skip:a", "start:b", "done:b", "start:c", "done:c"]);
  });

  it("retries a flaky stage and records attempts", async () => {
    const dir = await project();
    const state = await runPipeline(dir, fakeStages({ bFailures: 2 }), { retries: 2 });
    expect(state.stages.b?.status).toBe("done");
    expect(state.stages.b?.attempts).toBe(3);
  });

  it("stops on a failing stage and keeps earlier outputs", async () => {
    const dir = await project();
    const r = recorder();
    const state = await runPipeline(dir, fakeStages({ bFailures: 99 }), { retries: 2, onEvent: r.onEvent });
    expect(state.stages.b?.status).toBe("failed");
    expect(state.stages.b?.error).toContain("b failed 3");
    expect(state.stages.a?.status).toBe("done");
    expect(r.events).not.toContain("start:c");
    await expect(access(join(dir, "02_work", "a.txt"))).resolves.toBeUndefined();
    const persisted = await readState(dir);
    expect(persisted.stages.b?.status).toBe("failed");
  });

  it("marks a stage failed when computing its inputs throws", async () => {
    const dir = await project();
    const bad: Stage = {
      name: "bad",
      version: 1,
      inputs: async () => {
        throw new Error("bad: no input");
      },
      run: async () => [],
    };
    const r = recorder();
    const state = await runPipeline(dir, [bad], { onEvent: r.onEvent });
    expect(state.stages.bad?.status).toBe("failed");
    expect(state.stages.bad?.error).toBe("bad: no input");
    expect(r.events).toEqual(["fail:bad"]);
  });

  it("a skipped stage does not run, records why, and removes outputs from an earlier run", async () => {
    // Switching a project from reel-hablado to rodada-con-musica must not leave the old cuts.json for compose to use.
    const dir = await project();
    let reason: string | null = null;
    let runs = 0;
    const file = (ctx: StageContext) => join(ctx.paths.work, "x.txt");
    const x: Stage = {
      name: "x",
      version: 1,
      inputs: async () => [],
      skip: async () => reason,
      run: async (ctx) => {
        runs++;
        await writeFile(file(ctx), "X");
        return [file(ctx)];
      },
    };
    await runPipeline(dir, [x]);
    const written = (await readState(dir)).stages.x!.outputs[0]!;
    reason = "no aplica a rodada-con-musica";
    const events: { type: string; detail?: string }[] = [];
    await runPipeline(dir, [x], { onEvent: (e) => events.push(e) });
    const st = (await readState(dir)).stages.x!;
    expect(runs).toBe(1);
    expect(st.status).toBe("skipped");
    expect(st.skipReason).toBe("no aplica a rodada-con-musica");
    expect(st.outputs).toEqual([]);
    await expect(access(written)).rejects.toThrow();
    expect(events).toContainEqual({ stage: "x", type: "skip", detail: "no aplica a rodada-con-musica" });
    reason = null;
    await runPipeline(dir, [x]);
    expect(runs).toBe(2);
    expect((await readState(dir)).stages.x!.status).toBe("done");
  });

  it("never deletes listed outputs outside the project or in 01_raw when skipping", async () => {
    // project.yaml is hand-editable; a bad outputs entry must not delete footage or files elsewhere.
    const dir = await project();
    const outside = join(await mkdtemp(join(tmpdir(), "pitlane-out-")), "keep.txt");
    const raw = join(dir, "01_raw", "clip.mov");
    await writeFile(outside, "x");
    await writeFile(raw, "x");
    const st = await readState(dir);
    st.stages.x = {
      ...st.stages.ingest!,
      status: "done",
      outputs: [outside, raw, join(dir, "02_work", "..", "01_raw", "clip.mov")],
    };
    await writeState(dir, st);
    const x: Stage = {
      name: "x",
      version: 1,
      inputs: async () => [],
      skip: async () => "no aplica",
      run: async () => [],
    };
    await runPipeline(dir, [x]);
    await expect(access(outside)).resolves.toBeUndefined();
    await expect(access(raw)).resolves.toBeUndefined();
  });

  it("forwards stage warnings to the caller", async () => {
    const dir = await project();
    const warner: Stage = {
      name: "warner",
      version: 1,
      inputs: async () => [],
      run: async (ctx) => {
        ctx.warn("kept 3.5 s of untranscribed audio");
        return [];
      },
    };
    const events: { type: string; detail?: string }[] = [];
    await runPipeline(dir, [warner], { onEvent: (e) => events.push(e) });
    expect(events).toContainEqual({ stage: "warner", type: "warn", detail: "kept 3.5 s of untranscribed audio" });
  });

  it("writes a log file per stage run", async () => {
    const dir = await project();
    const state = await runPipeline(dir, fakeStages(), {});
    expect(state.stages.a?.outputs).toEqual([join(dir, "02_work", "a.txt")]);
    const { readdir } = await import("node:fs/promises");
    const logs = await readdir(join(dir, "logs"));
    expect(logs.some((f) => f.endsWith("-a.log"))).toBe(true);
  });
});
