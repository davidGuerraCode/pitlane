import { spawn, spawnSync } from "node:child_process";
import { mkdtemp, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { runLockFile } from "../../../packages/pipeline/src/lock.ts";
import { readState } from "../../../packages/pipeline/src/state.ts";

const MAIN = resolve(import.meta.dirname, "../src/main.ts");

function pitlane(ws: string, ...args: string[]) {
  return spawnSync("node", [MAIN, ...args], { encoding: "utf8", env: { ...process.env, PITLANE_WORKSPACE: ws } });
}

async function project() {
  const ws = await mkdtemp(join(tmpdir(), "pitlane-cli-"));
  pitlane(ws, "init");
  const dir = pitlane(ws, "new", "Ruta").stdout.trim().split("\n").at(-1)!;
  return { ws, dir };
}

describe("pitlane run options", () => {
  it("persists --wind and --music-balance for later runs, and 'brand' resets the balance", async () => {
    const { ws, dir } = await project();
    // audio needs no footage, so this runs on an empty project.
    expect(pitlane(ws, "run", dir, "--only", "audio", "--wind", "high", "--music-balance", "6").status).toBe(0);
    let st = await readState(dir);
    expect([st.wind, st.musicBalanceDb]).toEqual(["high", 6]);
    pitlane(ws, "run", dir, "--only", "audio");
    st = await readState(dir);
    expect([st.wind, st.musicBalanceDb]).toEqual(["high", 6]);
    pitlane(ws, "run", dir, "--only", "audio", "--music-balance", "brand");
    expect((await readState(dir)).musicBalanceDb).toBeNull();
  });

  it("rejects invalid values without touching project.yaml", async () => {
    const { ws, dir } = await project();
    const r = pitlane(ws, "run", dir, "--only", "audio", "--music-balance", "loud");
    expect(r.status).not.toBe(0);
    expect(r.stderr + r.stdout).toMatch(/--music-balance no válido: loud/);
    expect((await readState(dir)).musicBalanceDb).toBeNull();
  });
});

describe("pitlane ui", () => {
  it("says Pitlane is probably already open when the port is taken, instead of a stack trace", async () => {
    const ws = await mkdtemp(join(tmpdir(), "pitlane-cli-"));
    // Occupy the port; if something (e.g. a running Pitlane) already holds it, that serves the same purpose.
    const busy = createServer().listen(4310, "127.0.0.1");
    await new Promise((done) => busy.once("listening", done).once("error", done));
    try {
      const r = spawnSync("node", [MAIN, "ui", "--no-open"], {
        encoding: "utf8",
        env: { ...process.env, PITLANE_WORKSPACE: ws },
        timeout: 20_000,
      });
      expect(r.status).toBe(1);
      expect(r.stderr).toContain("el puerto 4310 está ocupado (¿ya está abierto Pitlane?)");
    } finally {
      if (busy.listening) busy.close();
    }
  });
});

describe("busy project", () => {
  it("refuses to run a project the app is processing, and says so", async () => {
    // clip-1's v2.mp4 was corrupted by a terminal run writing the preview the app was writing.
    const child = spawn(process.execPath, ["-e", "setTimeout(() => {}, 30000)"]);
    try {
      const { ws, dir } = await project();
      await writeFile(
        runLockFile(dir),
        JSON.stringify({ pid: child.pid, owner: "la app (pitlane ui)", startedAt: "x" }),
      );
      const r = pitlane(ws, "run", dir, "--only", "audio");
      expect(r.status).not.toBe(0);
      expect(r.stderr + r.stdout).toMatch(/en uso por la app \(pitlane ui\)/);
      expect((await readState(dir)).stages.audio?.status).toBe("pending");
    } finally {
      child.kill();
    }
  });
});

describe("pitlane set", () => {
  it("saves wind and music balance without running any stage", async () => {
    const { ws, dir } = await project();
    const r = pitlane(ws, "set", dir, "--wind", "off", "--music-balance", "-4");
    expect(r.status).toBe(0);
    const st = await readState(dir);
    expect([st.wind, st.musicBalanceDb]).toEqual(["off", -4]);
    expect(Object.values(st.stages).every((s) => s.status === "pending")).toBe(true);
  });

  it("turns background music on or off, and 'preset' goes back to the preset's default", async () => {
    // How a talking reel opts into music (the agent uses this too).
    const { ws, dir } = await project();
    expect(pitlane(ws, "set", dir, "--music", "on").status).toBe(0);
    expect((await readState(dir)).music).toBe(true);
    pitlane(ws, "set", dir, "--music", "preset");
    expect((await readState(dir)).music).toBeNull();
    const r = pitlane(ws, "set", dir, "--music", "maybe");
    expect(r.status).not.toBe(0);
    expect(r.stderr + r.stdout).toMatch(/--music no válido: maybe/);
  });
});

describe("agent scoping", () => {
  it("refuses another project when PITLANE_PROJECT pins the agent to one", async () => {
    // The agent of project A must not change project B's settings through the pitlane shim.
    const { ws, dir } = await project();
    const other = pitlane(ws, "new", "Otra").stdout.trim().split("\n").at(-1)!;
    const run = (target: string) =>
      spawnSync("node", [MAIN, "set", target, "--wind", "off"], {
        encoding: "utf8",
        env: { ...process.env, PITLANE_WORKSPACE: ws, PITLANE_PROJECT: dir.split("/").at(-1)! },
      });
    const refused = run(other);
    expect(refused.status).toBe(1);
    expect(refused.stderr).toContain("solo puede usar el proyecto");
    expect((await readState(other)).wind).toBe("low");
    expect(run(`projects/${dir.split("/").at(-1)}`).status).toBe(0);
  });
});
