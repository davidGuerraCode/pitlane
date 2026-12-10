import fs from "node:fs";
import { mkdir, mkdtemp, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { ExecError, run } from "../src/exec.ts";
import { hashInputs } from "../src/state.ts";

describe("hashInputs", () => {
  it("hashes regular files by content", async () => {
    const d = await mkdtemp(join(tmpdir(), "pitlane-hash-"));
    const f = join(d, "x.json");
    await writeFile(f, "1");
    const h1 = await hashInputs(["s", { file: f }]);
    await writeFile(f, "2");
    expect(await hashInputs(["s", { file: f }])).not.toBe(h1);
  });

  it("hashes 01_raw files by size and mtime without reading bytes", async () => {
    const d = await mkdtemp(join(tmpdir(), "pitlane-hash-"));
    await mkdir(join(d, "01_raw"));
    const f = join(d, "01_raw", "clip.mov");
    await writeFile(f, "video");
    const spy = vi.spyOn(fs, "createReadStream");
    const h1 = await hashInputs([{ file: f }]);
    expect(spy).not.toHaveBeenCalled();
    await utimes(f, new Date(2000, 1, 1), new Date(2000, 1, 1));
    expect(await hashInputs([{ file: f }])).not.toBe(h1);
    spy.mockRestore();
  });

  it("hashes a missing file deterministically", async () => {
    const h1 = await hashInputs([{ file: "/nope/missing.json" }]);
    expect(await hashInputs([{ file: "/nope/missing.json" }])).toBe(h1);
  });
});

describe("run", () => {
  it("returns stdout and appends the command to the log", async () => {
    const d = await mkdtemp(join(tmpdir(), "pitlane-exec-"));
    const log = join(d, "x.log");
    const { stdout } = await run("echo", ["hola"], { log });
    expect(stdout.trim()).toBe("hola");
    expect(fs.readFileSync(log, "utf8")).toContain("echo hola");
  });

  it("rejects with ExecError carrying stderr", async () => {
    const d = await mkdtemp(join(tmpdir(), "pitlane-exec-"));
    await expect(run("sh", ["-c", "echo boom >&2; exit 3"], { log: join(d, "x.log") })).rejects.toSatisfy(
      (e: unknown) => e instanceof ExecError && e.message.includes("boom") && e.code === 3,
    );
  });
});
