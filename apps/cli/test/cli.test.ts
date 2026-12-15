import { spawnSync } from "node:child_process";
import { mkdtemp } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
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

describe("pitlane set", () => {
  it("saves wind and music balance without running any stage", async () => {
    const { ws, dir } = await project();
    const r = pitlane(ws, "set", dir, "--wind", "off", "--music-balance", "-4");
    expect(r.status).toBe(0);
    const st = await readState(dir);
    expect([st.wind, st.musicBalanceDb]).toEqual(["off", -4]);
    expect(Object.values(st.stages).every((s) => s.status === "pending")).toBe(true);
  });
});
