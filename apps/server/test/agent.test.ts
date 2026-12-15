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
import { describe, expect, it } from "vitest";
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
function recordedStages(started: string[]): Stage[] {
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

async function setup(script: object) {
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

describe("agent turn", () => {
  it("a cut made by chat re-runs only cut-silences, captions and preview (Fase 1 exit criterion)", async () => {
    const edits = { removed: [{ start: 2, end: 3 }], restored: [], captionText: [] };
    const s = await setup({});
    await s.setScript({
      writes: [{ path: `projects/${s.id}/02_work/edits.json`, content: JSON.stringify(edits) }],
      text: "Quité w1.",
    });
    const card = await s.agents.turn(s.id, "quita la palabra w1");
    expect(card?.changed).toEqual(["edits.json"]);
    expect(card?.run).toBe("ok");
    expect(card?.summary).toBe("Quité w1.");
    expect(s.started).toEqual(["cut-silences", "captions", "preview"]);
    expect(s.events.map((e) => e.type)).toEqual(["tool", "text", "card"]);
  });

  it("a Brand Kit caption-style change re-runs captions and preview, and Deshacer puts the style back", async () => {
    const s = await setup({});
    const styleFile = join(s.workspace, "brand-kit", "caption-styles", "default.json");
    const before = await readFile(styleFile, "utf8");
    const bigger = JSON.stringify({ ...JSON.parse(before), fontSize: 100 });
    await s.setScript({ writes: [{ path: "brand-kit/caption-styles/default.json", content: bigger }] });
    const card = (await s.agents.turn(s.id, "subtítulos más grandes"))!;
    expect(card.changed).toEqual(["brand-kit/caption-styles/default.json"]);
    expect(s.started).toEqual(["captions", "preview"]);
    await s.json(`/api/projects/${s.id}/cards/${card.id}/undo`, "POST", {});
    await s.jobs.idle(s.id);
    expect(await readFile(styleFile, "utf8")).toBe(before);
  });

  it("shows a broken decision file as a failed card that Deshacer repairs", async () => {
    const s = await setup({});
    await s.setScript({
      writes: [{ path: `projects/${s.id}/02_work/edits.json`, content: '{"removed":[{"start":5,"end":2}]}' }],
    });
    const card = (await s.agents.turn(s.id, "corta"))!;
    expect(card.run).toBe("failed");
    expect(card.error).toMatch(/range end must be greater than start/);
    const undo = await s.json(`/api/projects/${s.id}/cards/${card.id}/undo`, "POST", {});
    expect(undo.status).toBe(202);
    await s.jobs.idle(s.id);
    const st = (await (await s.req(`/api/projects/${s.id}`)).json()) as {
      status: { status: string }[];
      edits: unknown;
    };
    expect(st.edits).toBeNull();
    expect(st.status.filter((x) => x.status === "failed")).toEqual([]);
  });

  it("continues the same Claude Code session on the next turn", async () => {
    const s = await setup({ sessionId: "sess-42" });
    await s.agents.turn(s.id, "hola");
    await s.agents.turn(s.id, "otra cosa");
    const [first, second] = await s.argv();
    expect(first).not.toContain("--resume");
    expect(second!.slice(second!.indexOf("--resume"), second!.indexOf("--resume") + 2)).toEqual([
      "--resume",
      "sess-42",
    ]);
    expect(first!.slice(0, 2)).toEqual(["-p", `Proyecto: projects/${s.id}\nhola`]);
  });

  it("lets the agent touch only this project's decisions and the Brand Kit", async () => {
    // acceptEdits would let it rewrite any workspace file, including scripts that run later.
    const s = await setup({});
    await s.agents.turn(s.id, "hola");
    const [argv] = await s.argv();
    expect(argv).not.toContain("acceptEdits");
    const allowed = argv![argv!.indexOf("--allowedTools") + 1]!.split(",");
    expect(allowed).toContain(`Edit(projects/${s.id}/02_work/edits.json)`);
    expect(allowed).toContain("Edit(brand-kit/caption-styles/**)");
    expect(allowed.filter((t) => /^(Edit|Write|Read)$/.test(t))).toEqual([]);
    expect(allowed.some((t) => t.startsWith("Write(") && t.includes("01_raw"))).toBe(false);
    // Pitlane re-runs after the turn; an agent-started run doubles the wait and can force unrelated stages.
    expect(allowed.some((t) => t.startsWith("Bash(pitlane run"))).toBe(false);
    // Allow rules only add permissions: deny what must never happen, and do not inherit the user's own
    // settings (e.g. a global Bash(*) allow) or MCP servers.
    expect(allowed).toContain(`Bash(pitlane set ${s.id}:*)`);
    expect(allowed).not.toContain("Bash(pitlane set:*)");
    const denied = argv![argv!.indexOf("--disallowedTools") + 1]!.split(",");
    expect(denied).toEqual(expect.arrayContaining(["Bash(pitlane run:*)", "WebFetch", "WebSearch"]));
    expect(argv!.slice(argv!.indexOf("--permission-mode"), argv!.indexOf("--permission-mode") + 2)).toEqual([
      "--permission-mode",
      "default",
    ]);
    expect(argv!.slice(argv!.indexOf("--setting-sources"), argv!.indexOf("--setting-sources") + 2)).toEqual([
      "--setting-sources",
      "project",
    ]);
    expect(argv).toContain("--strict-mcp-config");
  });

  it("reports a turn that fails inside Pitlane as an error instead of crashing the server", async () => {
    // An unhandled rejection in a fire-and-forget turn kills `pitlane ui` mid-job (Node 24 default).
    const s = await setup({});
    await writeFile(join(s.project, "project.yaml"), "not: [valid");
    const errors: string[] = [];
    s.agents.on(s.id, (e) => e.type === "error" && errors.push(e.message));
    await expect(s.agents.turn(s.id, "hola")).resolves.toBeNull();
    expect(errors).toHaveLength(1);
  });

  it("says how to fix it when Claude Code is not installed", async () => {
    const s = await setup({});
    const { agents } = (await import("../src/app.ts")).createApp({ workspace: s.workspace, claudeBin: "/nope/claude" });
    const events: AgentEvent[] = [];
    agents.on(s.id, (e) => events.push(e));
    expect(await agents.turn(s.id, "hola")).toBeNull();
    expect(events).toContainEqual({
      type: "error",
      message: "No encuentro Claude Code (claude). Instálalo e inicia sesión.",
    });
  });

  it("refuses a second message while the agent is still working on the first", async () => {
    const s = await setup({});
    const first = s.json(`/api/projects/${s.id}/agent`, "POST", { message: "uno" });
    const second = s.json(`/api/projects/${s.id}/agent`, "POST", { message: "dos" });
    expect([(await first).status, (await second).status].sort()).toEqual([202, 409]);
    await s.agents.idle(s.id);
  });
});
