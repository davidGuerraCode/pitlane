import { describe, expect, it } from "vitest";
import { server } from "./helpers.ts";

describe("projects API", () => {
  it("creates a project and shows it with its stage status", async () => {
    const { req, json } = await server();
    const created = await json("/api/projects", "POST", { title: "Ruta Sierra", preset: "rodada-con-musica" });
    expect(created.status).toBe(201);
    const { id } = (await created.json()) as { id: string };
    const list = (await (await req("/api/projects")).json()) as { id: string; preset: string }[];
    expect(list.map((p) => [p.id, p.preset])).toEqual([[id, "rodada-con-musica"]]);
    const p = (await (await req(`/api/projects/${id}`)).json()) as {
      state: { title: string };
      status: { name: string; status: string }[];
      edits: unknown;
    };
    expect(p.state.title).toBe("Ruta Sierra");
    expect(p.status.map((s) => s.name)).toContain("captions");
    expect(p.edits).toBeNull();
  });

  it("rejects an invalid preset and answers 404 for unknown projects", async () => {
    const { req, json } = await server();
    expect((await json("/api/projects", "POST", { title: "x", preset: "nope" })).status).toBe(400);
    expect((await req("/api/projects/nope")).status).toBe(404);
  });
});
