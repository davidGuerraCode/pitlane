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

describe("project files", () => {
  it("never serves a project file as a page that runs script on the app's origin", async () => {
    const s = await server();
    const r = await s.json("/api/projects", "POST", { title: "Ruta", preset: "reel-hablado" });
    const id = ((await r.json()) as { id: string }).id;
    await writeFile(join(s.workspace, "projects", id, "01_raw", "x.html"), "<script>alert(1)</script>");
    await writeFile(join(s.workspace, "projects", id, "01_raw", "x.svg"), "<svg onload=alert(1)/>");
    for (const f of ["x.html", "x.svg"]) {
      const res = await s.req(`/files/${id}/01_raw/${f}`);
      expect(res.headers.get("content-type")).toBe("application/octet-stream");
      expect(res.headers.get("x-content-type-options")).toBe("nosniff");
      expect(res.headers.get("content-security-policy")).toContain("sandbox");
    }
  });

  it("cannot be framed by another site", async () => {
    const s = await server();
    const res = await s.req("/api/projects");
    expect(res.headers.get("x-frame-options")).toBe("DENY");
    expect(res.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
  });
});
