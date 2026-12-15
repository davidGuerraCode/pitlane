import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { runPipeline, type Stage } from "../src/runner.ts";
import { projectStatus } from "../src/status.ts";
import { emptyProject } from "./helpers/fixture.ts";

describe("projectStatus", () => {
  it("marks a done stage stale when its inputs changed since it ran", async () => {
    // Brand Kit edits in the UI must show which stages need a re-run before anything runs.
    const { root, dir } = await emptyProject();
    const style = join(root, "style.txt");
    await writeFile(style, "big");
    const styled: Stage = {
      name: "styled",
      version: 1,
      inputs: async () => [await readFile(style, "utf8")],
      run: async () => [],
    };
    const skipped: Stage = { ...styled, name: "skipped", skip: async () => "no aplica" };
    const broken: Stage = {
      ...styled,
      name: "broken",
      inputs: async () => {
        throw new Error("missing input");
      },
    };
    await runPipeline(dir, [styled, skipped]);
    expect((await projectStatus(dir, [styled, skipped])).map((s) => [s.name, s.status, s.current])).toEqual([
      ["styled", "done", true],
      ["skipped", "skipped", true],
    ]);
    await writeFile(style, "bigger");
    const after = await projectStatus(dir, [styled, skipped, broken]);
    expect(after.map((s) => [s.name, s.current])).toEqual([
      ["styled", false],
      ["skipped", true],
      ["broken", false],
    ]);
    expect(after[1]!.skipReason).toBe("no aplica");
  });

  it("keeps a skipped stage current when only the stage's version changed", async () => {
    // Upgrading Pitlane bumps stage versions; a ride's skipped cut/captions stages would still skip for the
    // same reason, so they must not show as stale or re-run.
    const { dir } = await emptyProject();
    const v1: Stage = {
      name: "cuts",
      version: 1,
      inputs: async () => [],
      run: async () => [],
      skip: async () => "preset",
    };
    await runPipeline(dir, [v1]);
    const v2 = { ...v1, version: 2 };
    expect((await projectStatus(dir, [v2]))[0]!.current).toBe(true);
  });
});
