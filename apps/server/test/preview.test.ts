import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { saveEdits, snapshot } from "@pitlane/pipeline";
import { describe, expect, it, vi } from "vitest";
import { fakeStages } from "./fake-stages.ts";
import { server } from "./helpers.ts";

async function project(exec?: (cmd: string, args: string[]) => Promise<void>) {
  const { stages } = fakeStages();
  const s = await server({ stages, exec });
  const r = await s.json("/api/projects", "POST", { title: "Ruta", preset: "rodada-con-musica" });
  const id = ((await r.json()) as { id: string }).id;
  return { ...s, id, dir: join(s.workspace, "projects", id) };
}

describe("waveform", () => {
  it("draws the waveform once from audio.wav and serves the cached image after that", async () => {
    const exec = vi.fn(async (_cmd: string, args: string[]) => writeFile(args.at(-1)!, "PNG"));
    const s = await project(exec);
    await writeFile(join(s.dir, "02_work", "audio.wav"), "wav");
    const first = await s.req(`/api/projects/${s.id}/waveform.png`);
    expect(first.status).toBe(200);
    expect(first.headers.get("content-type")).toBe("image/png");
    await s.req(`/api/projects/${s.id}/waveform.png`);
    expect(exec).toHaveBeenCalledTimes(1);
    // A new clip (re-ingest rewrites audio.wav) gets a new waveform.
    await new Promise((r) => setTimeout(r, 20));
    await writeFile(join(s.dir, "02_work", "audio.wav"), "wav2");
    await s.req(`/api/projects/${s.id}/waveform.png`);
    expect(exec).toHaveBeenCalledTimes(2);
    expect(exec.mock.calls[0]![1]).toContain(join(s.dir, "02_work", "audio.wav"));
  });

  it("redraws a waveform cached before the colour changed instead of serving the old picture", async () => {
    // Projects from before the Night Session theme have a gold waveform.png in 02_work.
    const exec = vi.fn(async (_cmd: string, args: string[]) => writeFile(args.at(-1)!, "NEW"));
    const s = await project(exec);
    await writeFile(join(s.dir, "02_work", "audio.wav"), "wav");
    await new Promise((r) => setTimeout(r, 20));
    await writeFile(join(s.dir, "02_work", "waveform.png"), "OLD-GOLD");
    expect(await (await s.req(`/api/projects/${s.id}/waveform.png`)).text()).toBe("NEW");
    expect(exec.mock.calls[0]![1].join(" ")).toContain("colors=#2dd4bf");
  });

  it("answers 404 before ingest has produced audio", async () => {
    const s = await project(vi.fn());
    expect((await s.req(`/api/projects/${s.id}/waveform.png`)).status).toBe(404);
  });
});

describe("volver a vN", () => {
  it("restores the decisions of an earlier preview and re-runs", async () => {
    const s = await project();
    const snap = await snapshot(s.dir, "v1");
    await saveEdits(s.dir, {
      removed: [{ start: 1, end: 2 }],
      restored: [],
      captionText: [],
      reframe: { offsetX: 0 },
      storyRanges: null,
    });
    expect((await s.json(`/api/projects/${s.id}/restore`, "POST", { snapshotId: snap })).status).toBe(202);
    await s.jobs.idle(s.id);
    const p = (await (await s.req(`/api/projects/${s.id}`)).json()) as { edits: unknown };
    expect(p.edits).toBeNull();
    expect((await s.json(`/api/projects/${s.id}/restore`, "POST", { snapshotId: "../../x" })).status).toBe(404);
  });
});
