import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  applyEditsToKeep,
  audioStage,
  captionsStage,
  colorStage,
  cutSilencesStage,
  ingestStage,
  loadEdits,
  previewStage,
  type Stage,
  transcribeStage,
} from "@pitlane/pipeline";
import type { AgentEvent } from "../src/agent.ts";
import { server } from "./helpers.ts";

const FAKE = join(import.meta.dirname, "fake-claude.mjs");
const MEDIA = {
  proxy: "/x/proxy.mp4",
  audioWav: "",
  thumbnail: "/x/thumb.jpg",
  camera: "unknown",
  width: 1920,
  height: 1080,
  fps: 30,
  vfr: false,
  bitDepth: 8,
  durationSec: 10,
  videoCodec: "h264",
};

/**
 * Real stages with their real inputs() — that is what decides what re-runs — and recording run()s that write
 * plausible outputs, so this runs without ffmpeg/auto-editor/Whisper.
 */
export function recordedStages(started: string[]): Stage[] {
  const w = (ctx: { paths: { work: string } }, f: string) => join(ctx.paths.work, f);
  const fake = (stage: Stage, run: Stage["run"]): Stage => ({
    ...stage,
    run: async (ctx) => {
      started.push(stage.name);
      return run(ctx);
    },
  });
  return [
    fake(ingestStage, async (ctx) => {
      const audioWav = w(ctx, "audio.wav");
      await writeFile(audioWav, "wav");
      const source = join(ctx.paths.raw, "clip.mp4");
      await writeFile(w(ctx, "media.json"), JSON.stringify({ ...MEDIA, source, audioWav }));
      return [w(ctx, "media.json")];
    }),
    fake(transcribeStage, async (ctx) => {
      const words = [0, 1, 2, 3].map((i) => ({ text: `w${i}`, start: i * 2, end: i * 2 + 1, probability: 1 }));
      await writeFile(w(ctx, "transcript.json"), JSON.stringify({ language: "es", model: "m", words }));
      return [w(ctx, "transcript.json")];
    }),
    fake(cutSilencesStage, async (ctx) => {
      const keep = applyEditsToKeep([{ start: 0, end: 8 }], await loadEdits(ctx));
      await writeFile(w(ctx, "cuts.json"), JSON.stringify({ keep, removed: [], outputDurationSec: 1 }));
      return [w(ctx, "cuts.json")];
    }),
    fake(colorStage, async () => []),
    fake(captionsStage, async (ctx) => {
      await writeFile(w(ctx, "captions.json"), await readFile(w(ctx, "cuts.json")));
      return [w(ctx, "captions.json")];
    }),
    fake(audioStage, audioStage.run),
    fake(previewStage, async () => []),
  ];
}

export async function setup(script: object) {
  const started: string[] = [];
  const dir = await mkdtemp(join(tmpdir(), "pitlane-fake-"));
  const scriptFile = join(dir, "script.json");
  const argvFile = join(dir, "argv.jsonl");
  process.env.FAKE_CLAUDE_SCRIPT = scriptFile;
  process.env.FAKE_CLAUDE_ARGV = argvFile;
  const s = await server({ stages: recordedStages(started), claudeBin: FAKE });
  const created = await s.json("/api/projects", "POST", { title: "Ruta", preset: "reel-hablado" });
  const id = ((await created.json()) as { id: string }).id;
  const project = join(s.workspace, "projects", id);
  await writeFile(join(project, "01_raw", "clip.mp4"), "raw");
  await s.jobs.enqueue(id, {});
  started.length = 0;
  const setScript = (o: object) => writeFile(scriptFile, JSON.stringify(o));
  await setScript(script);
  const events: AgentEvent[] = [];
  s.jobs.events(id).on("event", (name: string, e: AgentEvent) => name === "agent" && events.push(e));
  return {
    ...s,
    id,
    project,
    started,
    events,
    setScript,
    argv: async () =>
      (await readFile(argvFile, "utf8"))
        .trim()
        .split("\n")
        .map((l) => JSON.parse(l) as string[]),
  };
}
