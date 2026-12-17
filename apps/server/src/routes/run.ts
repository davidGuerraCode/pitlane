import { spawn } from "node:child_process";
import { approve, EditsSchema, restore, saveEdits, updateState } from "@pitlane/pipeline";
import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { z } from "zod";
import type { ProjectJobs } from "../jobs.ts";
import { projectDirOf } from "../projects.ts";

const RunBody = z.object({
  only: z.string().optional(),
  from: z.string().optional(),
  force: z.boolean().optional(),
});
const Settings = z
  .object({
    preset: z.enum(["reel-hablado", "rodada-con-musica"]),
    language: z.enum(["es", "en"]),
    wind: z.enum(["off", "low", "high"]),
    musicBalanceDb: z.number().min(-24).max(24).nullable(),
    music: z.boolean().nullable(),
  })
  .partial()
  .strict();

export function runRoutes(workspace: string, jobs: ProjectJobs) {
  const app = new Hono<{ Variables: { dir: string } }>();

  app.use("/:id/*", async (c, next) => {
    const dir = await projectDirOf(workspace, c.req.param("id"));
    if (!dir) return c.json({ error: "proyecto no encontrado" }, 404);
    c.set("dir", dir);
    await next();
  });

  const body = async (c: { req: { json(): Promise<unknown> } }) => c.req.json().catch(() => ({}));

  app.post("/:id/run", async (c) => {
    const r = RunBody.safeParse(await body(c));
    if (!r.success) return c.json({ error: r.error.message }, 400);
    void jobs.enqueue(c.req.param("id"), r.data);
    return c.json({ queued: true }, 202);
  });

  app.post("/:id/approve", async (c) => {
    try {
      await approve(c.get("dir"));
      return c.json({ approved: true });
    } catch (e) {
      return c.json({ error: e instanceof Error ? e.message : String(e) }, 409);
    }
  });

  app.post("/:id/render", (c) => {
    void jobs.enqueue(c.req.param("id"), { render: true });
    return c.json({ queued: true }, 202);
  });

  app.post("/:id/open", (c) => {
    spawn("open", [c.get("dir")], { stdio: "ignore", detached: true }).unref();
    return c.json({ opened: true });
  });

  app.patch("/:id/settings", async (c) => {
    const r = Settings.safeParse(await body(c));
    if (!r.success) return c.json({ error: r.error.message }, 400);
    const dir = c.get("dir");
    await updateState(dir, (s) => ({ ...s, ...r.data }));
    void jobs.enqueue(c.req.param("id"), {});
    return c.json({ queued: true }, 202);
  });

  // "Volver a vN": bring back the decisions an earlier preview was made from, then re-run.
  app.post("/:id/restore", async (c) => {
    const r = z.object({ snapshotId: z.string() }).safeParse(await body(c));
    if (!r.success) return c.json({ error: r.error.message }, 400);
    try {
      await restore(c.get("dir"), r.data.snapshotId);
    } catch {
      return c.json({ error: "versión no encontrada" }, 404);
    }
    void jobs.enqueue(c.req.param("id"), {});
    return c.json({ queued: true }, 202);
  });

  app.put("/:id/edits", async (c) => {
    const r = EditsSchema.safeParse(await body(c));
    if (!r.success) return c.json({ error: r.error.message }, 400);
    await saveEdits(c.get("dir"), r.data);
    void jobs.enqueue(c.req.param("id"), {});
    return c.json({ queued: true }, 202);
  });

  app.get("/:id/events", (c) =>
    streamSSE(c, async (stream) => {
      const bus = jobs.events(c.req.param("id"));
      const send = (event: string, data: unknown) => void stream.writeSSE({ event, data: JSON.stringify(data) });
      bus.on("event", send);
      await stream.writeSSE({
        event: "job",
        data: JSON.stringify({ state: jobs.busy(c.req.param("id")) ? "running" : "idle" }),
      });
      await new Promise<void>((done) => stream.onAbort(done));
      bus.off("event", send);
    }),
  );

  return app;
}
