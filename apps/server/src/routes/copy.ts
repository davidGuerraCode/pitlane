import { join } from "node:path";
import { CopySchema, readJsonIfExists, writeFinalTexts, writeJson } from "@pitlane/pipeline";
import { Hono } from "hono";
import type { Agents } from "../agent.ts";
import { projectDirOf } from "../projects.ts";
import { schemaError } from "../tasks.ts";

/** Copy for Instagram Reels, TikTok and YouTube Shorts: Claude's draft and the user's edits. */
export function copyRoutes(workspace: string, agents: Agents) {
  const app = new Hono<{ Variables: { dir: string } }>();

  app.use("/:id/copy/*", async (c, next) => {
    const dir = await projectDirOf(workspace, c.req.param("id"));
    if (!dir) return c.json({ error: "proyecto no encontrado" }, 404);
    c.set("dir", dir);
    await next();
  });
  const dirOf = (id: string) => projectDirOf(workspace, id);
  const file = (dir: string) => join(dir, "02_work", "copy.json");

  app.get("/:id/copy", async (c) => {
    const dir = await dirOf(c.req.param("id"));
    if (!dir) return c.json({ error: "proyecto no encontrado" }, 404);
    return c.json(await readJsonIfExists(file(dir), CopySchema));
  });

  app.put("/:id/copy", async (c) => {
    if (agents.busy(c.req.param("id"))) return c.json({ error: "el agente sigue trabajando" }, 409);
    const dir = await dirOf(c.req.param("id"));
    if (!dir) return c.json({ error: "proyecto no encontrado" }, 404);
    const parsed = CopySchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: schemaError(parsed.error) }, 400);
    await writeJson(file(dir), CopySchema, parsed.data);
    await writeFinalTexts(dir);
    return c.json(parsed.data);
  });

  app.post("/:id/copy/generate", async (c) => {
    const id = c.req.param("id");
    if (agents.busy(id)) return c.json({ error: "el agente sigue trabajando" }, 409);
    void agents.task(id, "copy");
    return c.json({ accepted: true }, 202);
  });

  return app;
}
