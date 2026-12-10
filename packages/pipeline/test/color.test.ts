import { copyFile, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { lutFilter } from "../src/stages/color.ts";

const fx = (n: string) => join(import.meta.dirname, "fixtures", n);

async function setCreativeLut(root: string, rel: string | null) {
  const file = join(root, "brand-kit", "brand.yaml");
  const text = (await readFile(file, "utf8")).replace(/^creativeLut: .*$/m, `creativeLut: ${rel ?? "null"}`);
  await writeFile(file, text);
}

async function _installWarm(root: string) {
  await copyFile(fx("warm.cube"), join(root, "brand-kit", "luts", "warm.cube"));
  await setCreativeLut(root, "luts/warm.cube");
}

describe("lutFilter", () => {
  it("is empty without LUTs", () => {
    expect(lutFilter({ camera: "unknown", technicalLut: null, creativeLut: null })).toBe("");
  });
  it("chains technical then creative", () => {
    const f = lutFilter({ camera: "dji-action4-dlogm", technicalLut: "/k/t.cube", creativeLut: "/k/c.cube" });
    expect(f).toBe("lut3d=file='/k/t.cube':interp=tetrahedral,lut3d=file='/k/c.cube':interp=tetrahedral");
  });
});
