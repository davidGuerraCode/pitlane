import { readdir, readFile } from "node:fs/promises";
import { basename, join } from "node:path";
import {
  type Cuts,
  createProject,
  type Edits,
  footageKeep,
  importRaw,
  type Media,
  NO_EDITS,
  projectStatus,
  readState,
  type Stage,
} from "@pitlane/pipeline";
import { Hono } from "hono";
import { z } from "zod";
import { projectDirOf } from "../projects.ts";

const NewProject = z.object({
  title: z.string().min(1),
  preset: z.enum(["reel-hablado", "rodada-con-musica"]).default("reel-hablado"),
  language: z.enum(["es", "en"]).default("es"),
});
const Import = z.object({ path: z.string().min(1), mode: z.enum(["copy", "link"]).default("copy") });
const DECISIONS = ["media", "transcript", "cuts", "captions", "grade", "audio", "edits", "reframe"] as const;

async function readOptionalJson(file: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(file, "utf8"));
  } catch {
    return null;
  }
}

export function projectRoutes(workspace: string, stages: Stage[]) {
  const app = new Hono();

  app.get("/", async (c) => {
    const ids = await readdir(join(workspace, "projects")).catch(() => [] as string[]);
    const list = [];
    for (const id of ids.sort().reverse()) {
      const dir = await projectDirOf(workspace, id);
      if (!dir) continue;
      const st = await readState(dir);
      // A clip's video is its parent's; otherwise a project with an empty 01_raw is still only an idea.
      const raw = await readdir(join(dir, "01_raw")).catch(() => [] as string[]);
      const hasVideo = !!st.clip || raw.some((f) => !f.startsWith("."));
      list.push({ id, title: st.title, preset: st.preset, createdAt: st.createdAt, clip: st.clip, hasVideo });
    }
    return c.json(list);
  });

  app.post("/", async (c) => {
    const body = NewProject.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: body.error.message }, 400);
    const dir = await createProject(workspace, body.data);
    return c.json({ id: basename(dir) }, 201);
  });

  app.get("/:id", async (c) => {
    const dir = await projectDirOf(workspace, c.req.param("id"));
    if (!dir) return c.json({ error: "proyecto no encontrado" }, 404);
    const decisions = Object.fromEntries(
      await Promise.all(
        DECISIONS.map(async (d) => [d, await readOptionalJson(join(dir, "02_work", `${d}.json`))] as const),
      ),
    );
    const state = await readState(dir);
    const media = decisions.media as Media | null;
    // What the preview plays: the cut timeline, or for skipped cuts (rides) the clip's ranges and applied story.
    const keep =
      (decisions.cuts as Cuts | null)?.keep ??
      (media
        ? footageKeep([{ start: 0, end: media.durationSec }], state.clip, (decisions.edits as Edits | null) ?? NO_EDITS)
        : null);
    return c.json({
      id: c.req.param("id"),
      state,
      keep,
      status: await projectStatus(dir, stages),
      ...decisions,
    });
  });

  app.post("/:id/import", async (c) => {
    const dir = await projectDirOf(workspace, c.req.param("id"));
    if (!dir) return c.json({ error: "proyecto no encontrado" }, 404);
    const body = Import.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: body.error.message }, 400);
    try {
      return c.json({ file: await importRaw(dir, body.data.path, body.data.mode) }, 201);
    } catch (e) {
      return c.json({ error: e instanceof Error ? e.message : String(e) }, 400);
    }
  });

  return app;
}
