import { run, STAGES, type Stage } from "@pitlane/pipeline";
import { Hono } from "hono";
import { Agents } from "./agent.ts";
import { localOnly } from "./guard.ts";
import { ProjectJobs } from "./jobs.ts";
import { agentRoutes } from "./routes/agent.ts";
import { brandRoutes } from "./routes/brand.ts";
import { clipRoutes } from "./routes/clips.ts";
import { copyRoutes } from "./routes/copy.ts";
import { type Exec, fileRoutes, waveformRoutes, webRoutes } from "./routes/files.ts";
import { ideaRoutes } from "./routes/idea.ts";
import { projectRoutes } from "./routes/projects.ts";
import { runRoutes } from "./routes/run.ts";
import { storyRoutes } from "./routes/story.ts";

export type AppOptions = {
  workspace: string;
  /** Claude Code binary for the agent (default `claude`). */
  claudeBin?: string;
  /** Built web app to serve at `/`. */
  webDist?: string;
  /** Pipeline stages; tests inject fakes. */
  stages?: Stage[];
  /** Runs ffmpeg for server-side helpers (waveform); tests inject a fake. */
  exec?: Exec;
};

export function createApp(opts: AppOptions) {
  const stages = opts.stages ?? STAGES;
  const jobs = new ProjectJobs(opts.workspace, stages);
  const agents = new Agents(opts.workspace, jobs, opts.claudeBin);
  const app = new Hono();
  app.use("*", localOnly);
  app.route("/api/projects", projectRoutes(opts.workspace, stages));
  app.route("/api/projects", runRoutes(opts.workspace, jobs));
  app.route("/api/projects", agentRoutes(opts.workspace, agents));
  app.route("/api/projects", clipRoutes(opts.workspace, agents));
  app.route("/api/projects", ideaRoutes(opts.workspace, agents));
  app.route("/api/projects", copyRoutes(opts.workspace, agents));
  app.route("/api/projects", storyRoutes(opts.workspace, agents, jobs));
  app.route(
    "/api/projects",
    waveformRoutes(opts.workspace, opts.exec ?? ((cmd, args) => run(cmd, args, { log: "/dev/null" }))),
  );
  app.route("/api/brand", brandRoutes(opts.workspace));
  app.route("/files", fileRoutes(opts.workspace));
  if (opts.webDist) app.route("/", webRoutes(opts.webDist));
  return { app, jobs, agents, ready: jobs.recover() };
}
