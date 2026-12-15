import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { serve } from "@hono/node-server";
import { createApp } from "./app.ts";
import { PORT } from "./guard.ts";

/** Start the local workspace server on 127.0.0.1 only; resolves once it is listening. */
export function startServer(workspace: string, webDist?: string): Promise<ReturnType<typeof serve>> {
  const { app, ready } = createApp({ workspace, webDist });
  return ready.then(
    () =>
      new Promise((ok, fail) => {
        const server = serve({ fetch: app.fetch, hostname: "127.0.0.1", port: PORT }, () => ok(server));
        server.once("error", fail);
      }),
  );
}

if (import.meta.main) {
  const workspace = resolve(process.env.PITLANE_WORKSPACE ?? join(homedir(), "Pitlane"));
  await startServer(workspace, resolve(import.meta.dirname, "../../web/dist"));
  console.log(`Pitlane en http://127.0.0.1:${PORT}`);
}
