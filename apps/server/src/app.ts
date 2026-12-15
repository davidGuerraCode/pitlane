import { STAGES, type Stage } from "@pitlane/pipeline";
import { Hono } from "hono";
import { localOnly } from "./guard.ts";
import { ProjectJobs } from "./jobs.ts";
import { fileRoutes } from "./routes/files.ts";
import { projectRoutes } from "./routes/projects.ts";
import { runRoutes } from "./routes/run.ts";

export type AppOptions = {
  workspace: string;
  /** Claude Code binary for the agent (default `claude`). */
  claudeBin?: string;
  /** Built web app to serve at `/`. */
  webDist?: string;
  /** Pipeline stages; tests inject fakes. */
  stages?: Stage[];
};

export function createApp(opts: AppOptions) {
  const stages = opts.stages ?? STAGES;
  const jobs = new ProjectJobs(opts.workspace, stages);
  const app = new Hono();
  app.use("*", localOnly);
  app.route("/api/projects", projectRoutes(opts.workspace, stages));
  app.route("/api/projects", runRoutes(opts.workspace, jobs));
  app.route("/files", fileRoutes(opts.workspace));
  return { app, jobs, ready: jobs.recover() };
}
