import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ffprobe } from "../src/exec.ts";
import { runPipeline } from "../src/runner.ts";
import { approve, RENDER, STAGES } from "../src/stages/index.ts";
import { fixtureProject } from "./helpers/fixture.ts";

process.env.PITLANE_WHISPER_MODEL ??= "mlx-community/whisper-base-mlx";

const sha = async (f: string) =>
  createHash("sha256")
    .update(await readFile(f))
    .digest("hex");

describe("thumbnail", () => {
  it("is a 1080×1920 jpg with the title, identical for the same inputs and new when the YouTube title changes", async () => {
    const { dir } = await fixtureProject();
    await runPipeline(dir, STAGES, { retries: 0 });
    await approve(dir);
    const render = async () => {
      const st = await runPipeline(dir, [RENDER], { retries: 0, force: true });
      expect(st.stages.render?.error ?? null).toBeNull();
      return join(dir, "05_final", "ruta-ejemplo.jpg");
    };
    const thumb = await render();
    const probe = (await ffprobe(thumb, "/dev/null")) as { streams: { width: number; height: number }[] };
    expect([probe.streams[0]!.width, probe.streams[0]!.height]).toEqual([1080, 1920]);
    const first = await sha(thumb);
    expect(await sha(await render())).toBe(first);

    const copy = {
      instagram: { caption: "x", hashtags: [] },
      tiktok: { caption: "x", hashtags: [] },
      youtube: { title: "Subida al puerto", description: "", tags: [] },
    };
    await writeFile(join(dir, "02_work", "copy.json"), JSON.stringify(copy));
    expect(await sha(await render())).not.toBe(first);
  });
});
