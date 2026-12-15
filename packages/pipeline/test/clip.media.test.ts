import { execFileSync } from "node:child_process";
import { access, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createClips } from "../src/clips.ts";
import { ffprobe } from "../src/exec.ts";
import { runPipeline } from "../src/runner.ts";
import { CutsSchema } from "../src/schemas.ts";
import { STAGES } from "../src/stages/index.ts";
import { updateState } from "../src/state.ts";
import { fixtureProject } from "./helpers/fixture.ts";

process.env.PITLANE_WHISPER_MODEL ??= "mlx-community/whisper-base-mlx";

async function clipOf(preset: "reel-hablado" | "rodada-con-musica") {
  const { root, dir } = await fixtureProject();
  await updateState(dir, (s) => ({ ...s, preset }));
  if (preset === "rodada-con-musica") {
    // Rides need a music bed from the Brand Kit.
    const music = join(root, "brand-kit", "music", "pista.mp3");
    execFileSync("ffmpeg", ["-loglevel", "error", "-f", "lavfi", "-i", "sine=frequency=220:duration=4", music]);
    const brand = join(root, "brand-kit", "brand.yaml");
    await writeFile(brand, (await readFile(brand, "utf8")).replace(/default: null.*$/m, "default: music/pista.mp3"));
  }
  const parent = await runPipeline(dir, STAGES.slice(0, 2), { retries: 0 }); // ingest + transcribe
  expect(parent.stages.ingest?.error ?? null).toBeNull();
  await writeFile(
    join(dir, "02_work", "highlights.json"),
    JSON.stringify({ picks: [{ candidateId: "c1", start: 1, end: 4, hook: "h", title: "Clip" }], approved: true }),
  );
  const [clip] = (await createClips(root, dir)).created;
  const state = await runPipeline(clip!, STAGES, { retries: 0 });
  expect(Object.values(state.stages).filter((s) => s.error)).toEqual([]);
  return { clip: clip!, preview: state.review!.file };
}

describe("a clip project on the fixture", () => {
  it("previews exactly its range of a ride, using the parent's proxy", async () => {
    const { clip, preview } = await clipOf("rodada-con-musica");
    const probe = (await ffprobe(preview, "/dev/null")) as { format: { duration: string } };
    expect(Math.abs(Number(probe.format.duration) - 3.0)).toBeLessThanOrEqual(1 / 30 + 0.03);
    await expect(access(join(clip, "02_work", "proxy.mp4"))).rejects.toThrow();
  });

  it("keeps a talking clip's cuts inside its range", async () => {
    const { clip } = await clipOf("reel-hablado");
    const cuts = CutsSchema.parse(JSON.parse(await readFile(join(clip, "02_work", "cuts.json"), "utf8")));
    expect(cuts.keep.length).toBeGreaterThan(0);
    for (const k of cuts.keep) {
      expect(k.start).toBeGreaterThanOrEqual(1);
      expect(k.end).toBeLessThanOrEqual(4);
    }
  });
});
