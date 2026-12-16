import { spawn } from "node:child_process";
import { realpathSync } from "node:fs";
import { chmod, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { diff, readState, restore, restoreFiles, snapshot, updateState } from "@pitlane/pipeline";
import type { ProjectJobs } from "./jobs.ts";
import { type TaskKind, taskSpec } from "./tasks.ts";

export type ResultCard = {
  id: string;
  snapshotId: string;
  summary: string;
  changed: string[];
  /** A task's own files: Deshacer restores only these. Absent for chat turns (the whole snapshot). */
  files?: string[];
  run: "ok" | "failed" | "none";
  error: string | null;
  status: "pending" | "approved" | "undone";
};

export type AgentEvent =
  | { type: "text"; text: string }
  | { type: "tool"; name: string; input: unknown }
  | { type: "card"; card: ResultCard }
  | { type: "error"; message: string };

const CLI = resolve(import.meta.dirname, "../../cli/src/main.ts");
const NOT_INSTALLED = "No encuentro Claude Code (claude). Instálalo e inicia sesión.";
/** Never, whatever other settings say: Pitlane re-runs after the turn, and nothing leaves the machine. */
const DENIED_TOOLS = ["Bash(pitlane run:*)", "WebFetch", "WebSearch"].join(",");

/**
 * A file permission rule for a workspace path. Absolute (`//abs/path`): Claude Code matches a relative rule
 * against its current directory, so after a `cd projects/<id>` it stopped matching and writes were refused.
 * `Edit(...)` rules cover Write too. The workspace is resolved (e.g. /tmp → /private/tmp) as Claude resolves files.
 */
export function rule(tool: "Read" | "Edit", workspace: string, rel: string): string {
  return `${tool}(/${join(realpathSync(workspace), rel)})`;
}

/** What every turn may read: this project, the Brand Kit and the workspace's agent context. */
export function readTools(workspace: string, projectId: string): string[] {
  return [
    rule("Read", workspace, `projects/${projectId}/**`),
    rule("Read", workspace, "brand-kit/**"),
    rule("Read", workspace, "CLAUDE.md"),
    rule("Read", workspace, ".claude/skills/**"),
    "Glob",
    "Grep",
  ];
}

/**
 * Everything the chat agent may do; in `-p` mode anything else is denied. No blanket Edit/Write and no
 * acceptEdits: the agent must not touch 01_raw, other projects or anything that runs.
 */
export function allowedTools(workspace: string, projectId: string): string {
  const p = `projects/${projectId}`;
  return [
    ...readTools(workspace, projectId),
    rule("Edit", workspace, `${p}/02_work/edits.json`),
    rule("Edit", workspace, "brand-kit/brand.yaml"),
    rule("Edit", workspace, "brand-kit/caption-styles/**"),
    `Bash(pitlane set ${projectId}:*)`,
    `Bash(pitlane set ${p}:*)`,
    `Bash(pitlane status ${projectId}:*)`,
    `Bash(pitlane status ${p}:*)`,
  ].join(",");
}

type StreamLine = {
  type?: string;
  session_id?: string;
  result?: string;
  message?: { content?: { type: string; text?: string; name?: string; input?: unknown }[] };
};

/** One Claude Code run: the chat (resumed session, re-run after) or a one-shot task with its own tools and check. */
export type TurnSpec = {
  prompt: string;
  tools: string;
  /** Continue the project's chat session and remember it. */
  resume: boolean;
  /** Snapshot the Brand Kit too (the chat agent may edit it). */
  brandKit: boolean;
  /** Re-run the pipeline when decisions changed. */
  rerun: boolean;
  /** After the turn, when files changed: a Spanish error makes the card fail and puts the files back. */
  check?: (projectDir: string, changed: string[]) => Promise<string | null>;
  /** The only files a task may write, as `diff` names them; null/absent for chat turns. */
  files?: string[];
  /** After accepted changes (e.g. refresh the text next to the final video). */
  after?: (projectDir: string) => Promise<unknown>;
};

/** Runs Claude Code turns for projects: snapshot → agent edits decisions → re-run → result card. */
export class Agents {
  private running = new Map<string, Promise<ResultCard | null>>();
  private shimDir: Promise<string> | null = null;
  private workspace: string;
  private jobs: ProjectJobs;
  private claudeBin: string;

  constructor(workspace: string, jobs: ProjectJobs, claudeBin = process.env.PITLANE_CLAUDE_BIN ?? "claude") {
    this.workspace = workspace;
    this.jobs = jobs;
    this.claudeBin = claudeBin;
  }

  busy(projectId: string): boolean {
    return this.running.has(projectId);
  }

  async idle(projectId: string): Promise<void> {
    await this.running.get(projectId);
  }

  on(projectId: string, fn: (e: AgentEvent) => void): void {
    this.jobs.events(projectId).on("event", (name: string, e: AgentEvent) => name === "agent" && fn(e));
  }

  /** A chat message: may edit decisions and the Brand Kit; Pitlane re-runs what changed. */
  turn(projectId: string, message: string): Promise<ResultCard | null> {
    return this.start(projectId, {
      prompt: message,
      tools: allowedTools(this.workspace, projectId),
      resume: true,
      brandKit: true,
      rerun: true,
    });
  }

  /** A one-shot job (e.g. pick highlights) that may write only its own file, checked before it is kept. */
  task(projectId: string, kind: TaskKind): Promise<ResultCard | null> {
    return this.start(projectId, taskSpec(kind, projectId, this.workspace));
  }

  /** The project is busy from the first moment (also while the spec is built), so a second start waits on it. */
  private start(projectId: string, spec: TurnSpec | Promise<TurnSpec>): Promise<ResultCard | null> {
    const existing = this.running.get(projectId);
    if (existing) {
      if (spec instanceof Promise) spec.catch(() => {});
      return existing;
    }
    const p = Promise.resolve(spec)
      .then((s) => this.runTurn(projectId, s))
      .catch((e: unknown) => {
        // Never let a failed turn reject: routes fire turns without awaiting them.
        this.emit(projectId, {
          type: "error",
          message: `El agente falló: ${e instanceof Error ? e.message : String(e)}`,
        });
        return null;
      })
      .finally(() => this.running.delete(projectId));
    this.running.set(projectId, p);
    return p;
  }

  private dir = (projectId: string) => join(this.workspace, "projects", projectId);
  private cardsFile = (projectId: string) => join(this.dir(projectId), "02_work", "agent-cards.json");
  private emit = (projectId: string, e: AgentEvent) => this.jobs.emit(projectId, "agent", e);

  async cards(projectId: string): Promise<ResultCard[]> {
    return JSON.parse(await readFile(this.cardsFile(projectId), "utf8").catch(() => "[]")) as ResultCard[];
  }

  private async saveCard(projectId: string, card: ResultCard): Promise<void> {
    const cards = (await this.cards(projectId)).filter((c) => c.id !== card.id);
    await writeFile(this.cardsFile(projectId), JSON.stringify([...cards, card], null, 2));
  }

  async setStatus(projectId: string, cardId: string, status: "approved" | "undone"): Promise<ResultCard | null> {
    const card = (await this.cards(projectId)).find((c) => c.id === cardId);
    if (!card) return null;
    if (status === "undone") {
      if (card.files) await restoreFiles(this.dir(projectId), card.snapshotId, card.files);
      else await restore(this.dir(projectId), card.snapshotId);
      void this.jobs.enqueue(projectId, {});
    }
    const updated = { ...card, status };
    await this.saveCard(projectId, updated);
    return updated;
  }

  /** `pitlane` on PATH for the agent, bound to this workspace; read-only, outside the workspace the agent can edit. */
  private shim(): Promise<string> {
    this.shimDir ??= (async () => {
      const dir = await mkdtemp(join(tmpdir(), "pitlane-shim-"));
      const bin = join(dir, "pitlane");
      await writeFile(bin, `#!/bin/sh\nexec node "${CLI}" --workspace "${this.workspace}" "$@"\n`);
      await chmod(bin, 0o555);
      await chmod(dir, 0o555);
      return dir;
    })();
    return this.shimDir;
  }

  private async runTurn(projectId: string, spec: TurnSpec): Promise<ResultCard | null> {
    const dir = this.dir(projectId);
    await mkdir(join(dir, "02_work"), { recursive: true });
    const snapshotId = await snapshot(
      dir,
      "agent",
      spec.brandKit ? { brandKit: join(this.workspace, "brand-kit") } : {},
    );
    const agentSessionId = spec.resume ? (await readState(dir)).agentSessionId : null;
    const args = [
      "-p",
      `Proyecto: projects/${projectId}\n${spec.prompt}`,
      "--output-format",
      "stream-json",
      "--verbose",
      "--allowedTools",
      spec.tools,
      "--disallowedTools",
      DENIED_TOOLS,
      // Ask-by-default; in -p mode anything not allowed is refused. Ignore the user's own settings (their allow
      // rules would widen this sandbox) and MCP servers; the workspace's project settings still apply.
      "--permission-mode",
      "default",
      "--setting-sources",
      "project",
      "--strict-mcp-config",
      ...(agentSessionId ? ["--resume", agentSessionId] : []),
    ];
    // PITLANE_PROJECT pins the pitlane CLI to this project (it refuses any other), whatever the allow rules say.
    const env = {
      ...process.env,
      PATH: `${await this.shim()}:${process.env.PATH ?? ""}`,
      PITLANE_PROJECT: projectId,
    };

    let summary = "";
    let sessionId: string | null = null;
    const exit = await new Promise<{ code: number | null; error?: NodeJS.ErrnoException; stderr: string }>((done) => {
      const child = spawn(this.claudeBin, args, { cwd: this.workspace, env, stdio: ["ignore", "pipe", "pipe"] });
      let stderr = "";
      child.stderr.on("data", (d: Buffer) => {
        stderr = (stderr + d.toString()).slice(-4000);
      });
      child.on("error", (error: NodeJS.ErrnoException) => done({ code: null, error, stderr }));
      createInterface({ input: child.stdout }).on("line", (line) => {
        let msg: StreamLine;
        try {
          msg = JSON.parse(line) as StreamLine;
        } catch {
          return;
        }
        if (msg.session_id) sessionId = msg.session_id;
        if (msg.type === "assistant") {
          for (const block of msg.message?.content ?? []) {
            if (block.type === "text" && block.text) this.emit(projectId, { type: "text", text: block.text });
            if (block.type === "tool_use")
              this.emit(projectId, { type: "tool", name: block.name ?? "?", input: block.input });
          }
        }
        if (msg.type === "result" && typeof msg.result === "string") summary = msg.result;
      });
      child.on("close", (code) => done({ code, stderr }));
    });

    if (exit.error) {
      const message = exit.error.code === "ENOENT" ? NOT_INSTALLED : exit.error.message;
      this.emit(projectId, { type: "error", message });
      return null;
    }
    if (sessionId && spec.resume) await updateState(dir, (s) => ({ ...s, agentSessionId: sessionId }));
    if (exit.code !== 0 && !summary) {
      this.emit(projectId, {
        type: "error",
        message: `Claude Code terminó con código ${exit.code}: ${exit.stderr.trim()}`,
      });
    }

    // A task owns its files: what the user changed meanwhile neither triggers its check nor is rolled back.
    const all = await diff(dir, snapshotId);
    const changed = spec.files ? all.filter((f) => spec.files!.includes(f)) : all;
    let run: ResultCard["run"] = "none";
    let error: string | null = null;
    const rejected = changed.length > 0 && spec.check ? await spec.check(dir, changed) : null;
    if (rejected) {
      if (spec.files) await restoreFiles(dir, snapshotId, spec.files);
      else await restore(dir, snapshotId);
      run = "failed";
      error = rejected;
    } else if (changed.length > 0 && spec.after) {
      await spec.after(dir);
    }
    if (!rejected && changed.length > 0 && spec.rerun) {
      await this.jobs.enqueue(projectId, {});
      const failed = Object.values((await readState(dir)).stages).find((s) => s.status === "failed");
      run = failed ? "failed" : "ok";
      error = failed?.error ?? null;
    }
    const card: ResultCard = {
      id: snapshotId,
      snapshotId,
      summary,
      changed,
      ...(spec.files ? { files: spec.files } : {}),
      run,
      error,
      status: "pending",
    };
    await this.saveCard(projectId, card);
    this.emit(projectId, { type: "card", card });
    return card;
  }
}
