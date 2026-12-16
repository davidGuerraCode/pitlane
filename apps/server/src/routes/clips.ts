import { basename, join } from "node:path";
import {
  CandidatesSchema,
  createClips,
  fallbackHighlights,
  HighlightsSchema,
  readJsonIfExists,
  readState,
  validateHighlights,
  writeJson,
} from "@pitlane/pipeline";
import { Hono } from "hono";
import type { Agents } from "../agent.ts";
import { projectDirOf } from "../projects.ts";
import { schemaError } from "../tasks.ts";

const NO_CANDIDATES = "analiza el video primero: la etapa highlights aún no ha propuesto momentos";

/** Highlight picking: Claude's pick (task), the no-Claude fallback and the user's edits. */
export function clipRoutes(workspace: string, agents: Agents) {
  const app = new Hono<{ Variables: { dir: string } }>();

  app.use("/:id/*", async (c, next) => {
    const dir = await projectDirOf(workspace, c.req.param("id"));
    if (!dir) return c.json({ error: "proyecto no encontrado" }, 404);
    c.set("dir", dir);
    await next();
  });

  const work = (dir: string) => join(dir, "02_work");
  const candidates = (dir: string) => readJsonIfExists(join(work(dir), "candidates.json"), CandidatesSchema);
  const highlightsFile = (dir: string) => join(work(dir), "highlights.json");

  app.get("/:id/highlights", async (c) => {
    const dir = c.get("dir");
    return c.json({
      candidates: await candidates(dir),
      highlights: await readJsonIfExists(highlightsFile(dir), HighlightsSchema),
    });
  });

  app.post("/:id/highlights/pick", async (c) => {
    const id = c.req.param("id");
    if (!(await candidates(c.get("dir")))) return c.json({ error: NO_CANDIDATES }, 409);
    if (agents.busy(id)) return c.json({ error: "el agente sigue trabajando" }, 409);
    void agents.task(id, "highlights");
    return c.json({ accepted: true }, 202);
  });

  app.post("/:id/highlights/fallback", async (c) => {
    if (agents.busy(c.req.param("id"))) return c.json({ error: "el agente sigue trabajando" }, 409);
    const dir = c.get("dir");
    const cs = await candidates(dir);
    if (!cs) return c.json({ error: NO_CANDIDATES }, 409);
    const h = fallbackHighlights(cs, (await readState(dir)).title);
    await writeJson(highlightsFile(dir), HighlightsSchema, h);
    return c.json(h);
  });

  app.put("/:id/highlights", async (c) => {
    if (agents.busy(c.req.param("id"))) return c.json({ error: "el agente sigue trabajando" }, 409);
    const dir = c.get("dir");
    const cs = await candidates(dir);
    if (!cs) return c.json({ error: NO_CANDIDATES }, 409);
    const parsed = HighlightsSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: schemaError(parsed.error) }, 400);
    const invalid = validateHighlights(parsed.data, cs);
    if (invalid) return c.json({ error: invalid }, 400);
    await writeJson(highlightsFile(dir), HighlightsSchema, parsed.data);
    return c.json(parsed.data);
  });

  app.post("/:id/clips", async (c) => {
    try {
      const { created, existing } = await createClips(workspace, c.get("dir"));
      return c.json({ created: created.map((d) => basename(d)), existing: existing.map((d) => basename(d)) }, 201);
    } catch (e) {
      return c.json({ error: e instanceof Error ? e.message : String(e) }, 409);
    }
  });

  return app;
}
