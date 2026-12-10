import { readFile, access, mkdtemp } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { detectCamera, ingestStage } from "../src/stages/ingest.ts";
import { runPipeline } from "../src/runner.ts";
import { MediaSchema } from "../src/schemas.ts";
import { loadBrand } from "../src/brand.ts";
import { createProject, importRaw, initWorkspace } from "../src/workspace.ts";
import { fixtureProject } from "./helpers/fixture.ts";

const fx = (n: string) => join(import.meta.dirname, "fixtures", n);

async function defaultRules() {
  const root = await mkdtemp(join(tmpdir(), "pitlane-rules-"));
  await initWorkspace(root);
  return (await loadBrand(root)).brand.cameras;
}

function probe(file: string, entries: string): string {
  return execFileSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", entries, "-of", "csv=p=0", file], {
    encoding: "utf8",
  }).trim();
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

describe("ingest input hash", () => {
  it("ignores technicalLut edits (only camera match rules matter)", async () => {
    const { root, dir } = await fixtureProject();
    const { computeInputHash, makeContext } = await import("../src/runner.ts");
    const { writeFile } = await import("node:fs/promises");
    const before = await computeInputHash(ingestStage, await makeContext(dir, "ingest"));
    const f = join(root, "brand-kit", "brand.yaml");
    await writeFile(f, (await readFile(f, "utf8")).replace("luts/apple-log-to-rec709.cube", "luts/otra.cube"));
    expect(await computeInputHash(ingestStage, await makeContext(dir, "ingest"))).toBe(before);
  });
});

describe("ingestStage", () => {
  it("writes media.json, CFR 720p proxy, 16k mono wav and thumbnail", async () => {
    const { dir } = await fixtureProject();
    const state = await runPipeline(dir, [ingestStage], {});
    expect(state.stages.ingest?.status).toBe("done");
    const work = join(dir, "02_work");
    const media = MediaSchema.parse(JSON.parse(await readFile(join(work, "media.json"), "utf8")));
    expect(media.camera).toBe("unknown");
    expect(media.fps).toBe(30);
    expect(media.width).toBe(1920);
    const probed = Number(
      execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", media.source], { encoding: "utf8" }),
    );
    expect(Math.abs(media.durationSec - probed)).toBeLessThan(0.1);
    expect(probe(media.proxy, "stream=height")).toBe("720");
    const [r, avg] = probe(media.proxy, "stream=r_frame_rate,avg_frame_rate").split(",");
    expect(r).toBe(avg);
    const wav = execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=sample_rate,channels", "-of", "csv=p=0", media.audioWav], {
      encoding: "utf8",
    }).trim();
    expect(wav).toBe("16000,1");
    await expect(access(media.thumbnail)).resolves.toBeUndefined();
  });

  it("fails clearly when the source has no audio", async () => {
    const root = await mkdtemp(join(tmpdir(), "pitlane-noaudio-"));
    await initWorkspace(root);
    const dir = await createProject(root, { title: "mute", date: "2026-12-09" });
    const mute = join(root, "mute.mp4");
    execFileSync("ffmpeg", ["-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=size=320x240:rate=30", "-t", "1", "-c:v", "libx264", mute]);
    await importRaw(dir, mute, "copy");
    const state = await runPipeline(dir, [ingestStage], { retries: 0 });
    expect(state.stages.ingest?.status).toBe("failed");
    expect(state.stages.ingest?.error).toBe("ingest: source has no audio stream");
  });

  it("fails clearly when 01_raw is empty", async () => {
    const root = await mkdtemp(join(tmpdir(), "pitlane-empty-"));
    await initWorkspace(root);
    const dir = await createProject(root, { title: "empty", date: "2026-12-09" });
    const state = await runPipeline(dir, [ingestStage], { retries: 0 });
    expect(state.stages.ingest?.error).toBe("ingest: no video in 01_raw/");
  });
});
