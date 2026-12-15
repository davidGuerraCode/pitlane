import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { server } from "./helpers.ts";

describe("web app", () => {
  it("serves the built app, and index.html for client routes like a project page", async () => {
    const dist = await mkdtemp(join(tmpdir(), "pitlane-dist-"));
    await mkdir(join(dist, "assets"));
    await writeFile(join(dist, "index.html"), "<!doctype html>app");
    await writeFile(join(dist, "assets", "a.js"), "js");
    const s = await server({ webDist: dist });
    expect(await (await s.req("/p/2026-12-14-ruta")).text()).toBe("<!doctype html>app");
    const js = await s.req("/assets/a.js");
    expect(js.headers.get("content-type")).toBe("text/javascript");
    expect((await s.req("/api/nope")).status).toBe(404);
    expect(await (await s.req("/assets/../../../etc/passwd")).text()).toBe("<!doctype html>app");
  });
});
