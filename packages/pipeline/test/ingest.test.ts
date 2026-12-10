import { execFileSync } from "node:child_process";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadBrand } from "../src/brand.ts";
import { detectCamera } from "../src/stages/ingest.ts";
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
