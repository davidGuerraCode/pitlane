import { execFileSync } from "node:child_process";
import { copyFile, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { computeInputHash, makeContext, runPipeline } from "../src/runner.ts";
import { GradeSchema, type Media } from "../src/schemas.ts";
import { colorStage, lutFilter } from "../src/stages/color.ts";
import { ingestStage } from "../src/stages/ingest.ts";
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

describe("lutFilter escaping", () => {
  it("works in ffmpeg for a path with an apostrophe and spaces", async () => {
    const { mkdtemp, mkdir } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    const d = join(await mkdtemp(join(tmpdir(), "pitlane-esc-")), "it's my dir");
    await mkdir(d);
    const lut = join(d, "Kodak D'Light.cube");
    await copyFile(fx("warm.cube"), lut);
    const f = lutFilter({ camera: "unknown", technicalLut: null, creativeLut: lut, toSdr: false });
    const script = join(d, "g.txt");
    await writeFile(script, `[0:v]${f}[v]`);
    for (const graphArgs of [
      ["-filter_complex", `[0:v]${f}[v]`],
      ["-/filter_complex", script],
    ]) {
      execFileSync("ffmpeg", [
        "-loglevel",
        "error",
        "-f",
        "lavfi",
        "-i",
        "testsrc2=size=64x64:rate=1",
        "-t",
        "1",
        ...graphArgs,
        "-map",
        "[v]",
        "-f",
        "null",
        "-",
      ]);
    }
  });
});

describe("colorStage", () => {
  it("skips color for an unknown camera without creative LUT", async () => {
    const { dir } = await fixtureProject();
    const state = await runPipeline(dir, [ingestStage, colorStage], { retries: 0 });
    expect(state.stages.color?.status).toBe("skipped");
    expect(state.stages.color?.skipReason).toBe("sin LUT que aplicar");
  });

  it("uses the brand creative LUT and writes a 1080 px before/after image", async () => {
    const { root, dir } = await fixtureProject();
    await installWarm(root);
    await runPipeline(dir, [ingestStage, colorStage], { retries: 0 });
    const grade = GradeSchema.parse(JSON.parse(await readFile(join(dir, "02_work", "grade.json"), "utf8")));
    expect(grade.creativeLut).toBe(join(root, "brand-kit", "luts", "warm.cube"));
    expect(lutFilter(grade).match(/lut3d/g)).toHaveLength(1);
    const width = execFileSync(
      "ffprobe",
      ["-v", "error", "-show_entries", "stream=width", "-of", "csv=p=0", join(dir, "02_work", "grade-compare.jpg")],
      {
        encoding: "utf8",
      },
    ).trim();
    expect(width).toBe("1080");
  });

  it("fails naming the missing technical LUT for a known camera", async () => {
    const { root, dir } = await fixtureProject();
    await runPipeline(dir, [ingestStage], {});
    const mediaFile = join(dir, "02_work", "media.json");
    const media = JSON.parse(await readFile(mediaFile, "utf8")) as Media;
    await writeFile(mediaFile, JSON.stringify({ ...media, camera: "dji-action4-dlogm", bitDepth: 10 }));
    const state = await runPipeline(dir, [colorStage], { retries: 0 });
    expect(state.stages.color?.error).toBe(
      `color: LUT not found: ${join(root, "brand-kit", "luts", "dji-action4-dlogm-to-rec709.cube")}`,
    );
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

describe("HLG to Rec.709 in ffmpeg", () => {
  it("brightens HLG mid-grey towards SDR and labels the result Rec.709", async () => {
    // TestVideo1 is iPhone HLG: before the conversion the reel stayed flat and labelled BT.2020/HLG.
    const { mkdtemp } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    const { hlgToRec709Cube } = await import("../src/hlg.ts");
    const d = await mkdtemp(join(tmpdir(), "pitlane-hlg-"));
    const lut = join(d, "hlg.cube");
    await writeFile(lut, hlgToRec709Cube());
    const src = join(d, "hlg.mov");
    // 10-bit HLG mid-grey (50 % signal ≈ 8-bit 128), tagged the way an iPhone tags it.
    execFileSync("ffmpeg", [
      "-loglevel",
      "error",
      "-y",
      "-f",
      "lavfi",
      "-i",
      "color=c=0x808080:s=64x64:d=0.2",
      "-vf",
      "format=yuv420p10le",
      "-color_primaries",
      "bt2020",
      "-color_trc",
      "arib-std-b67",
      "-colorspace",
      "bt2020nc",
      "-c:v",
      "libx265",
      "-x265-params",
      "log-level=error",
      src,
    ]);
    const out = join(d, "sdr.mp4");
    const f = lutFilter({ camera: "unknown", technicalLut: lut, creativeLut: null, toSdr: true });
    execFileSync("ffmpeg", [
      "-loglevel",
      "error",
      "-y",
      "-i",
      src,
      "-vf",
      `${f},format=yuv420p`,
      "-c:v",
      "libx264",
      out,
    ]);
    const tags = execFileSync("ffprobe", [
      "-v",
      "error",
      "-select_streams",
      "v:0",
      "-show_entries",
      "stream=color_primaries,color_transfer,color_space",
      "-of",
      "csv=p=0",
      out,
    ])
      .toString()
      .trim();
    expect(tags).toBe("bt709,bt709,bt709");
    const y = execFileSync("ffmpeg", [
      "-loglevel",
      "error",
      "-i",
      out,
      "-frames:v",
      "1",
      "-vf",
      "extractplanes=y,scale=1:1",
      "-f",
      "rawvideo",
      "-",
    ])[0]!;
    // Mid-grey HLG is ~26 % of reference white; in Rec.709 gamma 2.4 that is ~57 % — clearly brighter than 50 %.
    expect(y).toBeGreaterThan(130);
    expect(y).toBeLessThan(160);
  });
});
