import { execFileSync } from "node:child_process";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadBrand } from "../src/brand.ts";
import { detectCamera, snapFps } from "../src/stages/ingest.ts";
import { initWorkspace } from "../src/workspace.ts";

const fx = (n: string) => join(import.meta.dirname, "fixtures", n);

async function defaultRules() {
  const root = await mkdtemp(join(tmpdir(), "pitlane-rules-"));
  await initWorkspace(root);
  return (await loadBrand(root)).brand.cameras;
}

function _probe(file: string, entries: string): string {
  return execFileSync(
    "ffprobe",
    ["-v", "error", "-select_streams", "v:0", "-show_entries", entries, "-of", "csv=p=0", file],
    {
      encoding: "utf8",
    },
  ).trim();
}

describe("detectCamera", () => {
  it("detects iPhone 15 Pro from quicktime model tag", async () => {
    const probeJson = JSON.parse(await readFile(fx("ffprobe-iphone.json"), "utf8"));
    expect(detectCamera(probeJson, await defaultRules())).toBe("iphone15pro-applelog");
  });
  it("detects DJI Action 4 from stream encoder tag", async () => {
    const probeJson = JSON.parse(await readFile(fx("ffprobe-dji.json"), "utf8"));
    expect(detectCamera(probeJson, await defaultRules())).toBe("dji-action4-dlogm");
  });
  it("returns unknown for empty probe", async () => {
    expect(detectCamera({}, await defaultRules())).toBe("unknown");
  });
});

describe("snapFps", () => {
  it("snaps a VFR average to the standard rate it was shot at", () => {
    // videoTest1 (iPhone/Mimo export of an Action 4 clip) averaged 25.01 fps; the preview came out at 2501/100.
    expect(snapFps(25.01)).toBe(25);
    expect(snapFps(29.97)).toBeCloseTo(30000 / 1001, 9);
    expect(snapFps(59.88)).toBeCloseTo(60000 / 1001, 9);
  });

  it("keeps rates that are not near a standard one", () => {
    expect(snapFps(12)).toBe(12);
    expect(snapFps(27.5)).toBe(27.5);
  });
});
