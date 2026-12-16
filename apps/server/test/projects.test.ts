import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createClips } from "@pitlane/pipeline";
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

  it("tells idea-only projects apart from ones with a video, for the Solo ideas filter", async () => {
    const { req, json, workspace } = await server();
    const { id } = (await (await json("/api/projects", "POST", { title: "Idea", preset: "reel-hablado" })).json()) as {
      id: string;
    };
    const hasVideo = async () => ((await (await req("/api/projects")).json()) as { hasVideo: boolean }[])[0]!.hasVideo;
    expect(await hasVideo()).toBe(false);
    await writeFile(join(workspace, "projects", id, "01_raw", "clip.mov"), "x");
    expect(await hasVideo()).toBe(true);
  });

  it("rejects an invalid preset and answers 404 for unknown projects", async () => {
    const { req, json } = await server();
    expect((await json("/api/projects", "POST", { title: "x", preset: "nope" })).status).toBe(400);
    expect((await req("/api/projects/nope")).status).toBe(404);
  });

  it("tells the preview to play only a ride clip's own ranges, not the whole parent", async () => {
    // A ride clip has no cuts.json (cut-silences skips rides); the web would otherwise play 20 min of parent.
    const { req, json, workspace } = await server();
    const { id } = (await (
      await json("/api/projects", "POST", { title: "Rodada", preset: "rodada-con-musica" })
    ).json()) as {
      id: string;
    };
    const parent = join(workspace, "projects", id);
    await writeFile(join(parent, "01_raw", "ride.mp4"), "raw");
    await writeFile(
      join(parent, "02_work", "highlights.json"),
      JSON.stringify({ picks: [{ candidateId: "c1", start: 60, end: 90, hook: "h", title: "t" }], approved: true }),
    );
    const [clip] = (await createClips(workspace, parent)).created;
    const media = { proxy: "p", audioWav: "a", thumbnail: "t", source: "s", camera: "unknown", width: 1, height: 1 };
    await writeFile(
      join(clip!, "02_work", "media.json"),
      JSON.stringify({ ...media, fps: 30, vfr: false, bitDepth: 8, durationSec: 1200, videoCodec: "h264" }),
    );
    const view = (await (await req(`/api/projects/${id}-clip-1`)).json()) as { keep: unknown };
    expect(view.keep).toEqual([{ start: 60, end: 90 }]);
  });
});
