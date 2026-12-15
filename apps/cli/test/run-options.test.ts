import { spawnSync } from "node:child_process";
import { mkdtemp } from "node:fs/promises";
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
