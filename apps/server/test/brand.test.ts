import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { loadBrand } from "@pitlane/pipeline";
import { describe, expect, it } from "vitest";
import { server } from "./helpers.ts";

describe("Brand Kit API", () => {
  it("saves vocabulary without losing the comments that document brand.yaml", async () => {
    const s = await server();
    const r = await s.json("/api/brand", "PATCH", {
      vocabulary: ["Navacerrada", "Tracer 9"],
      music: { balanceDb: -3 },
    });
    expect(r.status).toBe(200);
    const yaml = await readFile(join(s.workspace, "brand-kit", "brand.yaml"), "utf8");
    expect(yaml).toContain("# Muletillas que cut-silences elimina");
    const { brand } = await loadBrand(s.workspace);
    expect(brand.vocabulary).toEqual(["Navacerrada", "Tracer 9"]);
    expect(brand.music).toMatchObject({ balanceDb: -3, gainDb: -18 });
    const got = (await (await s.req("/api/brand")).json()) as { brand: { vocabulary: string[] } };
    expect(got.brand.vocabulary).toEqual(["Navacerrada", "Tracer 9"]);
  });

  it("refuses a creative LUT path outside the Brand Kit or that does not exist", async () => {
    const s = await server();
    expect((await s.json("/api/brand", "PATCH", { creativeLut: "../../etc/passwd" })).status).toBe(400);
    expect((await s.json("/api/brand", "PATCH", { creativeLut: "luts/nope.cube" })).status).toBe(400);
  });

  it("adds a song to brand-kit/music and lists it, but refuses a non-LUT as a LUT", async () => {
    const s = await server();
    const song = join(s.workspace, "ruta.mp3");
    await writeFile(song, "ID3");
    expect((await s.json("/api/brand/files", "POST", { kind: "lut", path: join(s.workspace, "x.exe") })).status).toBe(
      400,
    );
    const r = await s.json("/api/brand/files", "POST", { kind: "music", path: song });
    expect(r.status).toBe(201);
    expect(await readFile(join(s.workspace, "brand-kit", "music", "ruta.mp3"), "utf8")).toBe("ID3");
    const got = (await (await s.req("/api/brand")).json()) as { files: { music: string[] } };
    expect(got.files.music).toEqual(["music/ruta.mp3"]);
  });

  it("updates the active caption style and rejects invalid values", async () => {
    const s = await server();
    expect((await s.json("/api/brand/caption-style", "PATCH", { fontSize: -4 })).status).toBe(400);
    expect((await s.json("/api/brand/caption-style", "PATCH", { fontSize: 96, color: "#FFEE00" })).status).toBe(200);
    const { captionStyle } = await loadBrand(s.workspace);
    expect(captionStyle).toMatchObject({ fontSize: 96, color: "#FFEE00" });
  });
});
