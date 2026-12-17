import { spawn, spawnSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { lockHolder, runLockFile } from "../src/lock.ts";
import { runPipeline, type Stage } from "../src/runner.ts";
import { emptyProject } from "./helpers/fixture.ts";

/** A stage that writes a file and waits for `release` before finishing, so a run can be held open. */
function slowStage(release: Promise<void>, calls: string[]): Stage {
  return {
    name: "slow",
    version: 1,
    inputs: async () => [],
    run: async (ctx) => {
      calls.push("run");
      await release;
      const f = join(ctx.paths.work, "slow.txt");
      await writeFile(f, "x");
      return [f];
    },
  };
}

/** PID of a process that has already exited. */
const deadPid = () => {
  const r = spawnSync(process.execPath, ["-e", "process.stdout.write(String(process.pid))"]);
  return Number(r.stdout.toString());
};

describe("project run lock", () => {
  it("refuses a second run of the same project while one is running, naming who holds it", async () => {
    // clip-1's v2.mp4 was corrupted: the CLI and the server's queued job both wrote the preview at once.
    const { dir } = await emptyProject();
    let release!: () => void;
    const calls: string[] = [];
    const first = runPipeline(dir, [slowStage(new Promise((r) => (release = r)), calls)], { owner: "la app" });
    while (calls.length === 0) await new Promise((r) => setTimeout(r, 5));
    await expect(runPipeline(dir, [slowStage(Promise.resolve(), calls)], { owner: "la terminal" })).rejects.toThrow(
      /en uso por la app/,
    );
    expect(calls).toEqual(["run"]);
    release();
    expect((await first).stages.slow?.status).toBe("done");
  });

  it("releases the lock after a run, even one whose stage failed", async () => {
    const { dir } = await emptyProject();
    const boom: Stage = {
      name: "boom",
      version: 1,
      inputs: async () => [],
      run: async () => Promise.reject(new Error("x")),
    };
    await runPipeline(dir, [boom], { retries: 0 });
    expect(await lockHolder(dir)).toBeNull();
    expect((await runPipeline(dir, [slowStage(Promise.resolve(), [])], {})).stages.slow?.status).toBe("done");
  });

  it("takes over a lock left by a process that died mid-run", async () => {
    const { dir } = await emptyProject();
    await writeFile(runLockFile(dir), JSON.stringify({ pid: deadPid(), owner: "la terminal", startedAt: "x" }));
    expect(await lockHolder(dir)).toBeNull();
    expect((await runPipeline(dir, [slowStage(Promise.resolve(), [])], {})).stages.slow?.status).toBe("done");
  });

  it("treats a lock held by another live process as busy", async () => {
    const child = spawn(process.execPath, ["-e", "setTimeout(() => {}, 30000)"]);
    try {
      const { dir } = await emptyProject();
      await writeFile(runLockFile(dir), JSON.stringify({ pid: child.pid, owner: "la terminal", startedAt: "x" }));
      expect((await lockHolder(dir))?.owner).toBe("la terminal");
      await expect(runPipeline(dir, [slowStage(Promise.resolve(), [])], {})).rejects.toThrow(/en uso por la terminal/);
      expect(JSON.parse(await readFile(runLockFile(dir), "utf8")).pid).toBe(child.pid);
    } finally {
      child.kill();
    }
  });
});
