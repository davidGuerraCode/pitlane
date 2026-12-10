import { copyFile, readFile, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { colorStage, lutFilter } from "../src/stages/color.ts";
import { ingestStage } from "../src/stages/ingest.ts";
import { computeInputHash, makeContext, runPipeline } from "../src/runner.ts";
import { GradeSchema, type Media } from "../src/schemas.ts";
import { fixtureProject } from "./helpers/fixture.ts";

const fx = (n: string) => join(import.meta.dirname, "fixtures", n);

async function setCreativeLut(root: string, rel: string | null) {
  const file = join(root, "brand-kit", "brand.yaml");
  const text = (await readFile(file, "utf8")).replace(/^creativeLut: .*$/m, `creativeLut: ${rel ?? "null"}`);
  await writeFile(file, text);
}

async function installWarm(root: string) {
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

describe("lutFilter escaping", () => {
  it("works in ffmpeg for a path with an apostrophe and spaces", async () => {
    const { mkdtemp, mkdir } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    const d = join(await mkdtemp(join(tmpdir(), "pitlane-esc-")), "it's my dir");
    await mkdir(d);
    const lut = join(d, "Kodak D'Light.cube");
    await copyFile(fx("warm.cube"), lut);
    const f = lutFilter({ camera: "unknown", technicalLut: null, creativeLut: lut });
    const script = join(d, "g.txt");
    await writeFile(script, `[0:v]${f}[v]`);
    for (const graphArgs of [["-filter_complex", `[0:v]${f}[v]`], ["-/filter_complex", script]]) {
      execFileSync("ffmpeg", ["-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=size=64x64:rate=1", "-t", "1", ...graphArgs, "-map", "[v]", "-f", "null", "-"]);
    }
  });
});

describe("colorStage", () => {
  it("writes null LUTs for an unknown camera without creative LUT", async () => {
    const { dir } = await fixtureProject();
    const state = await runPipeline(dir, [ingestStage, colorStage], { retries: 0 });
    expect(state.stages.color?.error ?? null).toBeNull();
    const grade = GradeSchema.parse(JSON.parse(await readFile(join(dir, "02_work", "grade.json"), "utf8")));
    expect(grade).toEqual({ camera: "unknown", technicalLut: null, creativeLut: null });
  });

  it("uses the brand creative LUT and writes a 1080 px before/after image", async () => {
    const { root, dir } = await fixtureProject();
    await installWarm(root);
    await runPipeline(dir, [ingestStage, colorStage], { retries: 0 });
    const grade = GradeSchema.parse(JSON.parse(await readFile(join(dir, "02_work", "grade.json"), "utf8")));
    expect(grade.creativeLut).toBe(join(root, "brand-kit", "luts", "warm.cube"));
    expect(lutFilter(grade).match(/lut3d/g)).toHaveLength(1);
    const width = execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=width", "-of", "csv=p=0", join(dir, "02_work", "grade-compare.jpg")], {
      encoding: "utf8",
    }).trim();
    expect(width).toBe("1080");
  });

  it("fails naming the missing technical LUT for a known camera", async () => {
    const { root, dir } = await fixtureProject();
    await runPipeline(dir, [ingestStage], {});
    const mediaFile = join(dir, "02_work", "media.json");
    const media = JSON.parse(await readFile(mediaFile, "utf8")) as Media;
    await writeFile(mediaFile, JSON.stringify({ ...media, camera: "dji-action4-dlogm" }));
    const state = await runPipeline(dir, [colorStage], { retries: 0 });
    expect(state.stages.color?.error).toBe(`color: LUT not found: ${join(root, "brand-kit", "luts", "dji-action4-dlogm-to-rec709.cube")}`);
  });

  it("changes its input hash when the creative LUT changes", async () => {
    const { root, dir } = await fixtureProject();
    await runPipeline(dir, [ingestStage], {});
    const before = await computeInputHash(colorStage, await makeContext(dir, "color"));
    await installWarm(root);
    const after = await computeInputHash(colorStage, await makeContext(dir, "color"));
    expect(after).not.toBe(before);
  });
});
