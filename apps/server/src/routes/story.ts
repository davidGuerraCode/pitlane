import { basename } from "node:path";
import {
  applyStory,
  createStory,
  footageSeconds,
  readJsonIfExists,
  removeStory,
  STORY_SEC,
  StorySchema,
  snapshot,
  storyFile,
  validateStory,
  writeFinalTexts,
  writeJson,
} from "@pitlane/pipeline";
import { Hono } from "hono";
import type { Agents } from "../agent.ts";
import type { ProjectJobs } from "../jobs.ts";
import { projectDirOf } from "../projects.ts";
import { footage, schemaError } from "../tasks.ts";

const NO_MEDIA = "procesa el video primero: aún no hay ingesta";
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** A story for this video: Claude's suggestion, the user's edits, applying it here or as a historia reel. */
export function storyRoutes(workspace: string, agents: Agents, jobs: ProjectJobs) {
  const app = new Hono<{ Variables: { dir: string } }>();

  app.use("/:id/story/*", async (c, next) => {
    const dir = await projectDirOf(workspace, c.req.param("id"));
    if (!dir) return c.json({ error: "proyecto no encontrado" }, 404);
    c.set("dir", dir);
    await next();
  });
  const footageOrNull = (dir: string) => footage(dir).catch(() => null);

  app.get("/:id/story", async (c) => {
    const dir = await projectDirOf(workspace, c.req.param("id"));
    if (!dir) return c.json({ error: "proyecto no encontrado" }, 404);
    return c.json({ story: await readJsonIfExists(storyFile(dir), StorySchema), footage: await footageOrNull(dir) });
  });

  app.post("/:id/story/suggest", async (c) => {
    const id = c.req.param("id");
    const f = await footageOrNull(c.get("dir"));
    if (!f) return c.json({ error: NO_MEDIA }, 409);
    if (footageSeconds(f) < STORY_SEC.min)
      return c.json({ error: "el video es demasiado corto para una historia" }, 409);
    if (agents.busy(id)) return c.json({ error: "el agente sigue trabajando" }, 409);
    void agents.task(id, "story");
    return c.json({ accepted: true }, 202);
  });

  app.put("/:id/story", async (c) => {
    if (agents.busy(c.req.param("id"))) return c.json({ error: "el agente sigue trabajando" }, 409);
    const dir = c.get("dir");
    const f = await footageOrNull(dir);
    if (!f) return c.json({ error: NO_MEDIA }, 409);
    const parsed = StorySchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: schemaError(parsed.error) }, 400);
    const invalid = validateStory(parsed.data, f);
    if (invalid) return c.json({ error: invalid }, 400);
    await writeJson(storyFile(dir), StorySchema, parsed.data);
    await writeFinalTexts(dir);
    return c.json(parsed.data);
  });

  app.post("/:id/story/apply", async (c) => {
    if (agents.busy(c.req.param("id"))) return c.json({ error: "el agente sigue trabajando" }, 409);
    const dir = c.get("dir");
    const f = await footageOrNull(dir);
    if (!f) return c.json({ error: NO_MEDIA }, 409);
    await snapshot(dir, "historia");
    try {
      await applyStory(dir, f);
    } catch (e) {
      return c.json({ error: message(e) }, 409);
    }
    void jobs.enqueue(c.req.param("id"), {});
    return c.json({ queued: true }, 202);
  });

  app.delete("/:id/story/apply", async (c) => {
    await removeStory(c.get("dir"));
    void jobs.enqueue(c.req.param("id"), {});
    return c.json({ queued: true }, 202);
  });

  app.post("/:id/story/clip", async (c) => {
    try {
      const { created, existing } = await createStory(workspace, c.get("dir"));
      const id = (d: string | null) => (d ? basename(d) : null);
      return c.json({ created: id(created), existing: id(existing) }, 201);
    } catch (e) {
      return c.json({ error: message(e) }, 409);
    }
  });

  return app;
}
