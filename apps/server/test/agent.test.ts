import { realpathSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { AgentEvent } from "../src/agent.ts";
import { setup } from "./agent-setup.ts";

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
    // Absolute (//path) rules: a relative rule stops matching once Claude runs `cd` (seen with real Claude Code).
    const ws = realpathSync(s.workspace);
    expect(allowed).toContain(`Edit(/${ws}/projects/${s.id}/02_work/edits.json)`);
    expect(allowed).toContain(`Edit(/${ws}/brand-kit/caption-styles/**)`);
    expect(allowed).toContain(`Read(/${ws}/projects/${s.id}/**)`);
    expect(allowed.filter((t) => /^(Edit|Write|Read)\((?!\/\/)/.test(t))).toEqual([]);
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
