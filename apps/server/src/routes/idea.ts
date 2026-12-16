import { isIdeaName, MAX_IDEA_BYTES, readIdea, writeIdeaFile } from "@pitlane/pipeline";
import { Hono } from "hono";
import { z } from "zod";
import type { Agents } from "../agent.ts";
import { projectDirOf } from "../projects.ts";

const Markdown = z.object({ markdown: z.string().max(MAX_IDEA_BYTES) });
/** Agent tasks per action, and the file each needs first. */
const TASKS = {
  script: { kind: "idea-script", needs: "brief", missing: "escribe la idea primero" },
  shotlist: { kind: "idea-shotlist", needs: "guion", missing: "escribe o genera el guion primero" },
} as const;

/** 00_idea: the brief, Claude's script and shot list, and the user's edits of each. */
export function ideaRoutes(workspace: string, agents: Agents) {
  const app = new Hono<{ Variables: { dir: string } }>();

  app.use("/:id/idea/*", async (c, next) => {
    const dir = await projectDirOf(workspace, c.req.param("id"));
    if (!dir) return c.json({ error: "proyecto no encontrado" }, 404);
    c.set("dir", dir);
    await next();
  });

  app.get("/:id/idea", async (c) => {
    const dir = await projectDirOf(workspace, c.req.param("id"));
    if (!dir) return c.json({ error: "proyecto no encontrado" }, 404);
    return c.json(await readIdea(dir));
  });

  app.put("/:id/idea/:name", async (c) => {
    const name = c.req.param("name");
    if (!isIdeaName(name)) return c.json({ error: "archivo de idea desconocido" }, 404);
    const body = Markdown.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: "texto inválido o mayor de 50 kB" }, 400);
    await writeIdeaFile(c.get("dir"), name, body.data.markdown);
    return c.json({ saved: name });
  });

  app.post("/:id/idea/:action", async (c) => {
    const action = c.req.param("action");
    if (action !== "script" && action !== "shotlist") return c.json({ error: "acción desconocida" }, 404);
    const task = TASKS[action];
    const id = c.req.param("id");
    if (!(await readIdea(c.get("dir")))[task.needs]?.trim()) return c.json({ error: task.missing }, 409);
    if (agents.busy(id)) return c.json({ error: "el agente sigue trabajando" }, 409);
    void agents.task(id, task.kind);
    return c.json({ accepted: true }, 202);
  });

  return app;
}
