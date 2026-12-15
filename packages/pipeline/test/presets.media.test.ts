import { execFileSync } from "node:child_process";
import { access, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { runPipeline } from "../src/runner.ts";
import { STAGES } from "../src/stages/index.ts";
import { readState, writeState } from "../src/state.ts";
import { fixtureProject } from "./helpers/fixture.ts";

const durationOf = (file: string) =>
  Number(
    execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file]).toString(),
  );

describe("rodada-con-musica on a clip", () => {
  it("skips transcript, cuts and captions and previews the whole clip with music", async () => {
    // videoTest1: Whisper invented "¡Suscríbete al canal!" over engine noise and it ended up as captions.
    const { root, dir } = await fixtureProject();
    await writeState(dir, { ...(await readState(dir)), preset: "rodada-con-musica" });
    execFileSync("ffmpeg", [
      "-loglevel",
      "error",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=220:duration=4",
      join(root, "brand-kit", "music", "pista.mp3"),
    ]);
    const brandFile = join(root, "brand-kit", "brand.yaml");
    await writeFile(
      brandFile,
      (await readFile(brandFile, "utf8")).replace(/default: null.*$/m, "default: music/pista.mp3"),
    );

    const state = await runPipeline(dir, STAGES, { retries: 0 });

    for (const name of ["transcribe", "cut-silences", "captions"]) {
      expect(state.stages[name]?.status, name).toBe("skipped");
    }
    expect(state.stages.preview?.status).toBe("done");
    await expect(access(join(dir, "02_work", "transcript.json"))).rejects.toThrow();
    const source = durationOf(join(dir, "02_work", "proxy.mp4"));
    expect(Math.abs(durationOf(state.review!.file) - source)).toBeLessThan(0.15);
  });
});
