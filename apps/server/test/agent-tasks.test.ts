import { realpathSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { setup } from "./agent-setup.ts";

const CANDIDATES = {
  candidates: [
    { id: "c1", start: 1, end: 4, score: 0.9, reasons: [] },
    { id: "c2", start: 5, end: 8, score: 0.5, reasons: [] },
  ],
};
const pick = (candidateId: string, start: number, end: number) => ({
  candidateId,
  start,
  end,
  hook: "¡Mira la curva!",
  title: "Curva",
});

async function withCandidates(script: object = {}) {
  const s = await setup(script);
  await writeFile(join(s.project, "02_work", "candidates.json"), JSON.stringify(CANDIDATES));
  const file = join(s.project, "02_work", "highlights.json");
  const writes = (content: object | string) =>
    s.setScript({
      writes: [
        {
          path: `projects/${s.id}/02_work/highlights.json`,
          content: typeof content === "string" ? content : JSON.stringify(content),
        },
      ],
      text: "Elegí los momentos.",
    });
  return { ...s, file, writes };
}

describe("highlights task", () => {
  it("saves Claude's picks without re-running the pipeline", async () => {
    const s = await withCandidates();
    await s.writes({ picks: [pick("c1", 1, 4)], approved: false });
    const card = (await s.agents.task(s.id, "highlights"))!;
    expect(card.run).toBe("none");
    expect(card.changed).toEqual(["highlights.json"]);
    expect(s.started).toEqual([]);
    expect(JSON.parse(await readFile(s.file, "utf8")).picks[0].candidateId).toBe("c1");
  });

  it("rejects picks outside the candidates and keeps the previous file", async () => {
    const s = await withCandidates();
    const previous = JSON.stringify({ picks: [pick("c2", 5, 8)], approved: false });
    await writeFile(s.file, previous);
    await s.writes({ picks: [pick("c1", 1, 30)], approved: false });
    const card = (await s.agents.task(s.id, "highlights"))!;
    expect(card.run).toBe("failed");
    expect(card.error).toMatch(/fuera de los candidatos/);
    expect(await readFile(s.file, "utf8")).toBe(previous);
  });

  it("rejects more than five picks with the schema's reason", async () => {
    const s = await withCandidates();
    await s.writes({ picks: Array.from({ length: 6 }, () => pick("c1", 1, 4)), approved: false });
    const card = (await s.agents.task(s.id, "highlights"))!;
    expect(card.run).toBe("failed");
    expect(card.error).toMatch(/5/);
    await expect(readFile(s.file, "utf8")).rejects.toThrow();
  });

  it("lets Claude write only highlights.json, in a fresh session", async () => {
    const s = await withCandidates({ sessionId: "chat-1" });
    await s.agents.turn(s.id, "hola"); // the chat session must not be resumed or replaced by a task
    await s.writes({ picks: [pick("c1", 1, 4)], approved: false });
    await s.agents.task(s.id, "highlights");
    const argv = (await s.argv()).at(-1)!;
    const allowed = argv[argv.indexOf("--allowedTools") + 1]!.split(",");
    const writable = allowed.filter((t) => /^(Edit|Write)\(/.test(t));
    // Absolute (//path) rules: a relative rule stops matching once Claude runs `cd` (seen with real Claude Code).
    expect(writable).toEqual([`Edit(/${realpathSync(s.project)}/02_work/highlights.json)`]);
    expect(allowed.some((t) => t.startsWith("Bash("))).toBe(false);
    expect(argv).not.toContain("--resume");
    const state = await readFile(join(s.project, "project.yaml"), "utf8");
    expect(state).toContain("agentSessionId: chat-1");
  });
});

describe("a task touches only its own file", () => {
  const editsFile = (s: { project: string }) => join(s.project, "02_work", "edits.json");
  const userEdit = JSON.stringify({ removed: [{ start: 1, end: 2 }], restored: [], captionText: [] });

  it("keeps a user's edit made while Claude worked when the task is rejected", async () => {
    // Scenario: the user moves the Encuadre slider during "Elegir con Claude"; the rejected task must not wipe it.
    const s = await withCandidates();
    await s.setScript({
      writes: [
        { path: `projects/${s.id}/02_work/edits.json`, content: userEdit },
        { path: `projects/${s.id}/02_work/highlights.json`, content: "{nope" },
      ],
    });
    const card = (await s.agents.task(s.id, "highlights"))!;
    expect(card.run).toBe("failed");
    expect(card.changed).toEqual(["highlights.json"]);
    expect(await readFile(editsFile(s), "utf8")).toBe(userEdit);
    await expect(readFile(s.file, "utf8")).rejects.toThrow();
  });

  it("does not fail a task that wrote nothing just because the user edited something meanwhile", async () => {
    const s = await withCandidates();
    await s.setScript({ writes: [{ path: `projects/${s.id}/02_work/edits.json`, content: userEdit }] });
    const card = (await s.agents.task(s.id, "highlights"))!;
    expect(card.error).toBeNull();
    expect(card.changed).toEqual([]);
  });

  it("Deshacer on a task card restores only that task's file", async () => {
    const s = await withCandidates();
    await s.writes({ picks: [pick("c1", 1, 4)], approved: false });
    const card = (await s.agents.task(s.id, "highlights"))!;
    // Written after the task (e.g. Generar copy): must survive undoing the picks.
    const copy = join(s.project, "02_work", "copy.json");
    await writeFile(copy, "{}");
    await s.json(`/api/projects/${s.id}/cards/${card.id}/undo`, "POST", {});
    await expect(readFile(s.file, "utf8")).rejects.toThrow();
    expect(await readFile(copy, "utf8")).toBe("{}");
  });

  it("refuses manual picks while Claude is choosing them", async () => {
    const s = await withCandidates();
    await s.writes({ picks: [pick("c1", 1, 4)], approved: false });
    const running = s.agents.task(s.id, "highlights");
    expect((await s.json(`/api/projects/${s.id}/highlights/fallback`, "POST", {})).status).toBe(409);
    await running;
  });
});

describe("highlights task on a short video", () => {
  it("asks for every candidate when there are fewer than three, instead of an impossible count", async () => {
    // Real run on a 98 s ride: 2 candidates, the prompt asked for 3–5 and Claude refused to write anything.
    const s = await withCandidates();
    await s.agents.task(s.id, "highlights");
    const argv = (await s.argv()).at(-1)!;
    const prompt = argv[argv.indexOf("-p") + 1] ?? argv.find((a) => a.includes("candidates.json"))!;
    expect(prompt).toContain("los 2 momentos");
    expect(prompt).not.toMatch(/entre 3 y 5/);
  });
});

describe("highlights routes", () => {
  it("picks the best three candidates without Claude", async () => {
    const s = await withCandidates();
    const res = await s.json(`/api/projects/${s.id}/highlights/fallback`, "POST", {});
    expect(res.status).toBe(200);
    const saved = JSON.parse(await readFile(s.file, "utf8"));
    expect(saved.picks.map((p: { candidateId: string }) => p.candidateId)).toEqual(["c1", "c2"]);
  });

  it("asks to analyse the video first when there are no candidates", async () => {
    const s = await setup({});
    const res = await s.json(`/api/projects/${s.id}/highlights/pick`, "POST", {});
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: string }).error).toMatch(/analiza/);
  });

  it("refuses a user edit that moves a pick outside its candidate", async () => {
    const s = await withCandidates();
    const res = await s.json(`/api/projects/${s.id}/highlights`, "PUT", {
      picks: [pick("c1", 1, 30)],
      approved: true,
    });
    expect(res.status).toBe(400);
    await expect(readFile(s.file, "utf8")).rejects.toThrow();
  });
});

describe("clips route", () => {
  it("creates the clip projects from approved picks and lists them under the parent", async () => {
    const s = await withCandidates();
    await writeFile(s.file, JSON.stringify({ picks: [pick("c1", 1, 4), pick("c2", 5, 8)], approved: true }));
    const res = await s.json(`/api/projects/${s.id}/clips`, "POST", {});
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ created: [`${s.id}-clip-1`, `${s.id}-clip-2`], existing: [] });
    const list = (await (await s.req("/api/projects")).json()) as { id: string; clip: { parentId: string } | null }[];
    expect(
      list
        .filter((p) => p.clip?.parentId === s.id)
        .map((p) => p.id)
        .sort(),
    ).toEqual([`${s.id}-clip-1`, `${s.id}-clip-2`]);
  });

  it("explains that the picks need approval first", async () => {
    const s = await withCandidates();
    await writeFile(s.file, JSON.stringify({ picks: [pick("c1", 1, 4)], approved: false }));
    const res = await s.json(`/api/projects/${s.id}/clips`, "POST", {});
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: string }).error).toMatch(/aprueba los momentos/);
  });
});
