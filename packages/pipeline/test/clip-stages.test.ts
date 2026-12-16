import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createClips } from "../src/clips.ts";
import { footageKeep, restrictTo } from "../src/edits.ts";
import { computeInputHash, makeContext, runPipeline } from "../src/runner.ts";
import type { Edits, Media, Transcript } from "../src/schemas.ts";
import { finalCuts } from "../src/stages/cut-silences.ts";
import { ingestStage } from "../src/stages/ingest.ts";
import { sliceTranscript } from "../src/stages/transcribe.ts";
import { createProject, initWorkspace } from "../src/workspace.ts";

const r = (start: number, end: number) => ({ start, end });
const noEdits: Edits = { removed: [], restored: [], captionText: [], reframe: { offsetX: 0 }, storyRanges: null };

describe("finalCuts for a clip", () => {
  it("reports only the untranscribed audio inside the clip", () => {
    // TestVideo1 clip 1 (9.2–24 s) warned about 43.5 s of untranscribed audio across the whole parent.
    const clip = { parentId: "p", kind: "momento" as const, ranges: [r(9.2, 24)], hook: "h", title: "t" };
    const auto = {
      keep: [r(0, 75)],
      removed: [],
      outputDurationSec: 75,
      untranscribed: [r(1.4, 3.1), r(23, 27.6), r(29.3, 33.5)],
    };
    const cuts = finalCuts(auto, noEdits, clip);
    expect(cuts.keep).toEqual([r(9.2, 24)]);
    expect(cuts.untranscribed).toEqual([r(23, 24)]);
  });
});

describe("restrictTo", () => {
  it("keeps only what lies inside the clip", () => {
    expect(restrictTo([r(0, 100)], [r(40, 70)])).toEqual([r(40, 70)]);
  });

  it("intersects several kept ranges with several story beats", () => {
    expect(restrictTo([r(0, 50), r(60, 100)], [r(40, 55), r(90, 95)])).toEqual([r(40, 50), r(90, 95)]);
  });
});

describe("footageKeep", () => {
  const clip = { parentId: "p", kind: "historia" as const, ranges: [r(10, 20), r(30, 40)], hook: "", title: "" };

  it("plays a ride clip's own ranges, not the whole parent video", () => {
    expect(footageKeep([r(0, 1200)], clip, noEdits)).toEqual([r(10, 20), r(30, 40)]);
  });

  it("narrows to an applied story", () => {
    expect(footageKeep([r(0, 60)], null, { ...noEdits, storyRanges: [r(5, 12), r(50, 58)] })).toEqual([
      r(5, 12),
      r(50, 58),
    ]);
  });
});

describe("sliceTranscript", () => {
  it("keeps the words inside the clip, in source time", () => {
    const w = (text: string, start: number) => ({ text, start, end: start + 0.4, probability: 1 });
    const t: Transcript = {
      language: "es",
      model: "m",
      words: [w("a", 1), w("b", 5), w("c", 9.8), w("d", 12)],
      dropped: [],
    };
    expect(sliceTranscript(t, [r(4, 10)]).words.map((x) => x.text)).toEqual(["b"]);
  });
});

const MEDIA = (dir: string): Media => ({
  source: join(dir, "01_raw", "ride.mp4"),
  proxy: join(dir, "02_work", "proxy.mp4"),
  audioWav: join(dir, "02_work", "audio.wav"),
  thumbnail: join(dir, "02_work", "thumb.jpg"),
  camera: "unknown",
  width: 1920,
  height: 1080,
  fps: 30,
  vfr: false,
  bitDepth: 8,
  durationSec: 1200,
  videoCodec: "h264",
});

async function parentWithClip() {
  const root = await mkdtemp(join(tmpdir(), "pitlane-clipstage-"));
  await initWorkspace(root);
  const parent = await createProject(root, { title: "Rodada", preset: "rodada-con-musica", date: "2026-12-15" });
  await writeFile(join(parent, "01_raw", "ride.mp4"), "raw");
  await writeFile(join(parent, "02_work", "media.json"), JSON.stringify(MEDIA(parent)));
  await writeFile(
    join(parent, "02_work", "highlights.json"),
    JSON.stringify({ picks: [{ candidateId: "c1", start: 60, end: 90, hook: "h", title: "t" }], approved: true }),
  );
  const [clip] = (await createClips(root, parent)).created;
  return { root, parent, clip: clip! };
}

describe("clip ingest", () => {
  it("reuses the parent's media instead of re-proxying the long video", async () => {
    const { parent, clip } = await parentWithClip();
    const state = await runPipeline(clip, [ingestStage], { retries: 0 });
    expect(state.stages.ingest?.status).toBe("done");
    expect(state.stages.ingest?.outputs).toEqual([join(clip, "02_work", "media.json")]);
    expect(JSON.parse(await readFile(join(clip, "02_work", "media.json"), "utf8")).proxy).toBe(
      join(parent, "02_work", "proxy.mp4"),
    );
  });

  it("re-runs when the parent is ingested again", async () => {
    const { parent, clip } = await parentWithClip();
    const ctx = await makeContext(clip, "ingest");
    const before = await computeInputHash(ingestStage, ctx);
    await writeFile(join(parent, "02_work", "media.json"), JSON.stringify({ ...MEDIA(parent), fps: 60 }));
    expect(await computeInputHash(ingestStage, ctx)).not.toBe(before);
  });

  it("says the parent's video is gone instead of failing obscurely", async () => {
    const { parent, clip } = await parentWithClip();
    await rm(join(parent, "01_raw", "ride.mp4"));
    const state = await runPipeline(clip, [ingestStage], { retries: 0 });
    expect(state.stages.ingest?.error).toContain("el video original del proyecto padre ya no está");
  });

  it("says the parent's video is gone even when the clip was already ingested", async () => {
    // Without this, ingest stayed "done" and preview/render failed later with a raw ffmpeg "No such file".
    const { parent, clip } = await parentWithClip();
    expect((await runPipeline(clip, [ingestStage], { retries: 0 })).stages.ingest?.status).toBe("done");
    await rm(join(parent, "01_raw", "ride.mp4"));
    const state = await runPipeline(clip, [ingestStage], { retries: 0 });
    expect(state.stages.ingest?.error).toContain("el video original del proyecto padre ya no está");
  });

  it("asks to process the parent first when it has no media yet", async () => {
    const { parent, clip } = await parentWithClip();
    await rm(join(parent, "02_work", "media.json"));
    const state = await runPipeline(clip, [ingestStage], { retries: 0 });
    expect(state.stages.ingest?.error).toContain("procesa primero el proyecto padre");
  });
});
