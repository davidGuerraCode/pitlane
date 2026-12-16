import { execFileSync } from "node:child_process";
import { copyFile, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { listSnapshots } from "../src/history.ts";
import { runPipeline } from "../src/runner.ts";
import { type AudioPlan, CutsSchema, type Media } from "../src/schemas.ts";
import { approve, renderStage } from "../src/stages/compose.ts";
import { STAGES } from "../src/stages/index.ts";
import { readState } from "../src/state.ts";
import { fixtureProject } from "./helpers/fixture.ts";

process.env.PITLANE_WHISPER_MODEL ??= "mlx-community/whisper-base-mlx";

const _media: Media = {
  source: "/p/01_raw/clip.mov",
  proxy: "/p/02_work/proxy.mp4",
  audioWav: "/p/02_work/audio.wav",
  thumbnail: "/p/02_work/thumb.jpg",
  camera: "unknown",
  width: 1920,
  height: 1080,
  fps: 30,
  vfr: false,
  bitDepth: 8,
  durationSec: 4,
  videoCodec: "h264",
};
const _audio: AudioPlan = {
  music: null,
  duck: { threshold: 0.05, ratio: 8, attackMs: 20, releaseMs: 300 },
  targetLufs: -14,
  truePeakDb: -1.5,
  mix: "duck",
  wind: "off",
  musicBalanceDb: 0,
};
const _cuts = {
  keep: [
    { start: 0, end: 1 },
    { start: 2, end: 3 },
  ],
  removed: [],
  outputDurationSec: 2,
};
const _grade = { camera: "unknown" as const, technicalLut: null, creativeLut: null, toSdr: false };

function probeVideo(file: string) {
  return JSON.parse(
    execFileSync(
      "ffprobe",
      ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height,duration", "-of", "json", file],
      {
        encoding: "utf8",
      },
    ),
  ).streams[0] as { width: number; height: number; duration: string };
}

describe("preview input hash", () => {
  it("changes when the brand font file bytes change", async () => {
    const { root, dir } = await fixtureProject();
    await runPipeline(
      dir,
      STAGES.filter((s) => s.name !== "preview"),
      { retries: 0 },
    );
    const { computeInputHash, makeContext } = await import("../src/runner.ts");
    const { previewStage } = await import("../src/stages/compose.ts");
    const font = join(root, "brand-kit", "fonts", "Brand.ttf");
    await writeFile(font, "v1");
    const style = join(root, "brand-kit", "caption-styles", "default.json");
    await writeFile(style, (await readFile(style, "utf8")).replace('"fontFile": ""', '"fontFile": "fonts/Brand.ttf"'));
    const before = await computeInputHash(previewStage, await makeContext(dir, "preview"));
    await writeFile(font, "v2");
    expect(await computeInputHash(previewStage, await makeContext(dir, "preview"))).not.toBe(before);
  });
});

describe("preview, approve and render on the fixture", () => {
  it("guards render behind an approved, current preview", async () => {
    const { root, dir } = await fixtureProject();
    await expect(approve(dir)).rejects.toThrow("approve: no preview to approve");

    const state = await runPipeline(dir, STAGES, { retries: 0 });
    expect(Object.values(state.stages).filter((s) => s.status === "failed")).toEqual([]);
    const review = (await readState(dir)).review!;
    expect(review).toMatchObject({ version: 1, approved: false });
    expect(review.file).toBe(join(dir, "04_review", "v1.mp4"));
    // "Volver a v1" in the UI restores the decisions this preview was made from.
    expect((await listSnapshots(dir)).map((s) => s.id)).toContain(review.snapshot);

    const cutsJson = CutsSchema.parse(JSON.parse(await readFile(join(dir, "02_work", "cuts.json"), "utf8")));
    const v = probeVideo(review.file);
    expect([v.width, v.height]).toEqual([540, 960]);
    expect(Math.abs(Number(v.duration) - cutsJson.outputDurationSec)).toBeLessThanOrEqual(1 / 30 + 0.001);

    let r = await runPipeline(dir, [renderStage], { retries: 0 });
    expect(r.stages.render?.error).toBe("render: latest preview not approved");

    await approve(dir);
    expect((await readState(dir)).review?.approved).toBe(true);

    await copyFile(join(import.meta.dirname, "fixtures", "warm.cube"), join(root, "brand-kit", "luts", "warm.cube"));
    const brandFile = join(root, "brand-kit", "brand.yaml");
    await writeFile(
      brandFile,
      (await readFile(brandFile, "utf8")).replace(/^creativeLut: .*$/m, "creativeLut: luts/warm.cube"),
    );
    r = await runPipeline(dir, [renderStage], { retries: 0 });
    expect(r.stages.render?.error).toBe("render: preview is stale, run preview again");
  });
});
