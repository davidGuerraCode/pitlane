import type { RunnerEvent } from "@pitlane/pipeline";
import { describe, expect, it } from "vitest";
import { jobError } from "../src/jobError.ts";

const busy: RunnerEvent = { stage: "-", type: "fail", detail: "el proyecto está en uso por la terminal (pitlane run)" };

describe("jobError", () => {
  it("surfaces a run refused before any stage started (project busy in the terminal)", () => {
    // Without it the app did nothing visible: the refusal has no stage to mark failed.
    expect(jobError([{ stage: "ingest", type: "done" }, busy])).toMatch(/en uso por la terminal/);
  });

  it("clears once a later run gets going", () => {
    expect(jobError([busy, { stage: "ingest", type: "skip" }])).toBeNull();
    expect(jobError([{ stage: "color", type: "fail", detail: "LUT" }])).toBeNull();
  });
});
