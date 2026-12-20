import { spawn } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { readState, runLockFile, type Stage, writeState } from "@pitlane/pipeline";
import { describe, expect, it } from "vitest";
import { fakeStages } from "./fake-stages.ts";
import { server } from "./helpers.ts";

async function newProject(json: (p: string, m: string, b: unknown) => Response | Promise<Response>) {
  const r = await json("/api/projects", "POST", { title: "Ruta", preset: "reel-hablado" });
  return ((await r.json()) as { id: string }).id;
}

describe("project job queue", () => {
  it("never runs the same project twice at once and coalesces requests made while it runs", async () => {
    // The user keeps deleting words while a run is going: one follow-up run, not one per keystroke.
    const { stages, log } = fakeStages({ ms: 150 });
    const { jobs, json } = await server({ stages });
    const id = await newProject(json);
    await Promise.all([jobs.enqueue(id, {}), jobs.enqueue(id, {}), jobs.enqueue(id, {}), jobs.enqueue(id, {})]);
    const runsOfA = log.filter((l) => l.stage === "a");
    expect(runsOfA).toHaveLength(2);
    expect(runsOfA[1]!.start).toBeGreaterThanOrEqual(log.filter((l) => l.stage === "b")[0]!.end);
  });

  it("a queued ↻ on one stage merged with an edit does not force every stage to re-run", async () => {
    // ↻ captions + deleting a word during a run must not re-transcribe (minutes) the whole clip.
    const ran: string[] = [];
    let hold = Promise.resolve();
    const stage = (name: string): Stage => ({
      name,
      version: 1,
      inputs: async () => ["fixed"],
      run: async () => {
        ran.push(name);
        await hold;
        return [];
      },
    });
    const stages = ["ingest", "transcribe", "captions", "preview"].map(stage);
    const { jobs, json } = await server({ stages });
    const id = await newProject(json);
    await jobs.enqueue(id, {});
    ran.length = 0;
    let release = () => {};
    hold = new Promise((r) => {
      release = r;
    });
    const busy = jobs.enqueue(id, { only: "preview", force: true });
    const merged = Promise.all([jobs.enqueue(id, { only: "captions", force: true }), jobs.enqueue(id, {})]);
    release();
    await busy;
    await merged;
    expect(ran).toEqual(["preview", "captions", "preview"]);
  });

  it("marks a stage left running by a crashed server as interrupted", async () => {
    const { stages } = fakeStages();
    const first = await server({ stages });
    const id = await newProject(first.json);
    const dir = join(first.workspace, "projects", id);
    const st = await readState(dir);
    st.stages.a = { ...st.stages.ingest!, status: "running" };
    await writeState(dir, st);
    const { ready } = (await import("../src/app.ts")).createApp({ workspace: first.workspace, stages });
    await ready;
    const after = (await readState(dir)).stages.a!;
    expect([after.status, after.error]).toEqual(["failed", "interrumpido: el servidor se reinició"]);
  });

  it("leaves a project alone that a terminal run is still processing when the server starts", async () => {
    // `pitlane run` in a terminal, then `pitlane ui`: its running stages are not interrupted, they are in progress.
    const child = spawn(process.execPath, ["-e", "setTimeout(() => {}, 30000)"]);
    try {
      const { stages } = fakeStages();
      const first = await server({ stages });
      const id = await newProject(first.json);
      const dir = join(first.workspace, "projects", id);
      const st = await readState(dir);
      st.stages.a = { ...st.stages.ingest!, status: "running" };
      await writeState(dir, st);
      await writeFile(runLockFile(dir), JSON.stringify({ pid: child.pid, owner: "la terminal", startedAt: "x" }));
      const { ready } = (await import("../src/app.ts")).createApp({ workspace: first.workspace, stages });
      await ready;
      expect((await readState(dir)).stages.a!.status).toBe("running");
    } finally {
      child.kill();
    }
  });

  it("reports a project busy in the terminal instead of running over it", async () => {
    const child = spawn(process.execPath, ["-e", "setTimeout(() => {}, 30000)"]);
    try {
      const { stages, log } = fakeStages();
      const { jobs, json, workspace } = await server({ stages });
      const id = await newProject(json);
      const dir = join(workspace, "projects", id);
      await writeFile(runLockFile(dir), JSON.stringify({ pid: child.pid, owner: "la terminal", startedAt: "x" }));
      const events: unknown[] = [];
      jobs.events(id).on("event", (_e: string, d: unknown) => events.push(d));
      await jobs.enqueue(id, {});
      expect(log).toHaveLength(0);
      expect(JSON.stringify(events)).toMatch(/en uso por la terminal/);
    } finally {
      child.kill();
    }
  });

  async function renderAfterFailedRender(stages: Stage[]) {
    const { jobs, json, workspace } = await server({ stages });
    const id = await newProject(json);
    const dir = join(workspace, "projects", id);
    const st = await readState(dir);
    st.stages.render = { ...st.stages.ingest!, status: "failed", error: "disco lleno" };
    await writeState(dir, st);
    const reached: string[] = [];
    jobs.events(id).on("event", (e: string, d: { stage: string }) => {
      if (e === "runner") reached.push(d.stage);
    });
    await jobs.enqueue(id, { render: true });
    return reached;
  }

  it("tries the render again after an earlier render failed", async () => {
    // Disk full during a render: once there is room, the Render button must work without going to the terminal.
    expect(await renderAfterFailedRender(fakeStages().stages)).toContain("render");
  });

  it("does not render when a stage of the line fails", async () => {
    const broken: Stage = {
      name: "preview",
      version: 1,
      inputs: async () => [],
      run: async () => {
        throw new Error("ffmpeg");
      },
    };
    const reached = await renderAfterFailedRender([broken]);
    expect(reached).toContain("preview");
    expect(reached).not.toContain("render");
  });
});

describe("settings and edits", () => {
  it("rejects an inverted cut range with the schema message and leaves edits.json alone", async () => {
    const { stages } = fakeStages();
    const { json, workspace } = await server({ stages });
    const id = await newProject(json);
    const r = await json(`/api/projects/${id}/edits`, "PUT", { removed: [{ start: 5, end: 2 }] });
    expect(r.status).toBe(400);
    expect(await r.text()).toMatch(/range end must be greater than start/);
    await expect(readFile(join(workspace, "projects", id, "02_work", "edits.json"))).rejects.toThrow();
  });

  it("saves settings and edits and queues a run", async () => {
    const { stages, log } = fakeStages();
    const { json, jobs, workspace } = await server({ stages });
    const id = await newProject(json);
    expect(
      (await json(`/api/projects/${id}/settings`, "PATCH", { wind: "high", musicBalanceDb: 4, music: true })).status,
    ).toBe(202);
    expect((await json(`/api/projects/${id}/settings`, "PATCH", { wind: "huracán" })).status).toBe(400);
    await jobs.idle(id);
    const st = await readState(join(workspace, "projects", id));
    expect([st.wind, st.musicBalanceDb, st.music]).toEqual(["high", 4, true]);
    expect(log.length).toBeGreaterThan(0);
    expect((await json(`/api/projects/${id}/edits`, "PUT", { removed: [{ start: 1, end: 2 }] })).status).toBe(202);
  });
});

describe("events", () => {
  it("streams runner events of a run over SSE", async () => {
    const { stages } = fakeStages();
    const { req, json, jobs } = await server({ stages });
    const id = await newProject(json);
    const res = await req(`/api/projects/${id}/events`);
    expect(res.headers.get("content-type")).toMatch(/text\/event-stream/);
    const reader = res.body!.getReader();
    const run = jobs.enqueue(id, {});
    let text = "";
    while ((text.match(/event: runner/g) ?? []).length < 3) {
      const { value, done } = await reader.read();
      if (done) break;
      text += new TextDecoder().decode(value);
    }
    await reader.cancel();
    await run;
    expect(text).toContain('"stage":"a"');
    expect(text).toContain('"type":"done"');
  });
});
