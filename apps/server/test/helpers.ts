import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { initWorkspace } from "@pitlane/pipeline";
import { createApp } from "../src/app.ts";

export const ORIGIN = "http://127.0.0.1:4310";

export async function server(opts: Partial<Parameters<typeof createApp>[0]> = {}) {
  const workspace = await mkdtemp(join(tmpdir(), "pitlane-srv-"));
  await initWorkspace(workspace);
  const { app, jobs, agents, ready } = createApp({ workspace, ...opts });
  await ready;
  const req = (path: string, init: RequestInit = {}) => app.request(`${ORIGIN}${path}`, init);
  const json = (path: string, method: string, body: unknown) =>
    req(path, { method, headers: { "content-type": "application/json", origin: ORIGIN }, body: JSON.stringify(body) });
  return { workspace, app, jobs, agents, req, json };
}
