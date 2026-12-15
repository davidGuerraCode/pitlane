import { Hono } from "hono";
import { z } from "zod";
import type { Agents } from "../agent.ts";
import { projectDirOf } from "../projects.ts";

const Message = z.object({ message: z.string().trim().min(1).max(4000) });

export function agentRoutes(workspace: string, agents: Agents) {
  const app = new Hono();

  app.use("/:id/*", async (c, next) => {
    if (!(await projectDirOf(workspace, c.req.param("id")))) return c.json({ error: "proyecto no encontrado" }, 404);
    await next();
  });

  app.post("/:id/agent", async (c) => {
    const r = Message.safeParse(await c.req.json().catch(() => null));
    if (!r.success) return c.json({ error: r.error.message }, 400);
    const id = c.req.param("id");
    if (agents.busy(id)) return c.json({ error: "el agente sigue trabajando en el mensaje anterior" }, 409);
    void agents.turn(id, r.data.message);
    return c.json({ accepted: true }, 202);
  });

  app.get("/:id/cards", async (c) => c.json(await agents.cards(c.req.param("id"))));

  for (const [action, status] of [
    ["undo", "undone"],
    ["approve", "approved"],
  ] as const) {
    app.post(`/:id/cards/:cardId/${action}`, async (c) => {
      const card = await agents.setStatus(c.req.param("id"), c.req.param("cardId"), status);
      return card ? c.json(card, 202) : c.json({ error: "tarjeta no encontrada" }, 404);
    });
  }

  return app;
}
