import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadBrand } from "../src/brand.ts";
import { initWorkspace } from "../src/workspace.ts";

describe("loadBrand", () => {
  it("loads defaults written by initWorkspace", async () => {
    const root = await mkdtemp(join(tmpdir(), "pitlane-brand-"));
    await initWorkspace(root);
    const { brand, captionStyle, resolve } = await loadBrand(root);
    expect(brand.fillers).toContain("o sea");
    expect(brand.loudness).toEqual({ targetLufs: -14, truePeakDb: -1.5 });
    expect(brand.cameras.map((c) => c.id)).toEqual(["iphone15pro-applelog", "dji-action4-dlogm"]);
    expect(captionStyle.combineWithinMs).toBeGreaterThan(0);
    expect(resolve("luts/a.cube")).toBe(join(root, "brand-kit", "luts", "a.cube"));
  });

  it("names brand.yaml when it is invalid", async () => {
    const root = await mkdtemp(join(tmpdir(), "pitlane-brand-"));
    await initWorkspace(root);
    const file = join(root, "brand-kit", "brand.yaml");
    const text = (await readFile(file, "utf8")).replace("targetLufs: -14", 'targetLufs: "loud"');
    await writeFile(file, text);
    await expect(loadBrand(root)).rejects.toThrow(/brand\.yaml/);
  });
});
