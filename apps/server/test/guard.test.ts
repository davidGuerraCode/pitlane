import { mkdir, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { server } from "./helpers.ts";

describe("local API guard", () => {
  it("rejects requests addressed to another host (DNS rebinding)", async () => {
    const { app } = await server();
    expect((await app.request("http://evil.com/api/projects")).status).toBe(403);
    expect((await app.request("http://127.0.0.1:4310/api/projects")).status).toBe(200);
    expect((await app.request("http://localhost:4310/api/projects")).status).toBe(200);
  });

  it("rejects writes coming from another website", async () => {
    const { req } = await server();
    const post = (origin: string) =>
      req("/api/projects", {
        method: "POST",
        headers: { "content-type": "application/json", origin },
        body: JSON.stringify({ title: "x", preset: "reel-hablado", language: "es" }),
      });
    expect((await post("http://evil.com")).status).toBe(403);
    expect((await post("http://127.0.0.1:4310")).status).toBe(201);
  });
});

describe("/files", () => {
  it("serves files inside the project and nothing outside it", async () => {
    const { workspace, req, json } = await server();
    const { id } = (await (await json("/api/projects", "POST", { title: "Ruta", preset: "reel-hablado" })).json()) as {
      id: string;
    };
    const dir = join(workspace, "projects", id);
    await writeFile(join(dir, "02_work", "edits.json"), "{}");
    await mkdir(join(workspace, "secret"));
    await writeFile(join(workspace, "secret", "key.txt"), "secret");
    await symlink(join(workspace, "secret"), join(dir, "02_work", "out"));

    expect((await req(`/files/${id}/02_work/edits.json`)).status).toBe(200);
    expect((await req(`/files/${id}/../../brand-kit/brand.yaml`)).status).toBe(404);
    expect((await req(`/files/${id}/%2e%2e/%2e%2e/brand-kit/brand.yaml`)).status).toBe(404);
    expect((await req(`/files/${id}/02_work/out/key.txt`)).status).toBe(404);
    expect((await req(`/files/nope/02_work/edits.json`)).status).toBe(404);
  });

  it("answers byte ranges so the browser can seek in video", async () => {
    const { workspace, req, json } = await server();
    const { id } = (await (await json("/api/projects", "POST", { title: "Ruta", preset: "reel-hablado" })).json()) as {
      id: string;
    };
    await writeFile(join(workspace, "projects", id, "02_work", "proxy.mp4"), "0123456789");
    const r = await req(`/files/${id}/02_work/proxy.mp4`, { headers: { range: "bytes=2-5" } });
    expect(r.status).toBe(206);
    expect(r.headers.get("content-range")).toBe("bytes 2-5/10");
    expect(await r.text()).toBe("2345");
  });
});
