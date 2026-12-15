import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { runPipeline } from "../src/runner.ts";
import { ReframeSchema } from "../src/schemas.ts";
import { STAGES } from "../src/stages/index.ts";
import { fixtureProject } from "./helpers/fixture.ts";

process.env.PITLANE_WHISPER_MODEL ??= "mlx-community/whisper-base-mlx";

/** Mean RGB of the left 10 % of the preview at 1 s. */
function leftEdgeColour(file: string): number[] {
  const rgb = execFileSync("ffmpeg", [
    ...["-loglevel", "error", "-ss", "1", "-i", file],
    ...["-vf", "crop=iw*0.1:ih:0:0,scale=1:1", "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"],
  ]);
  return [...rgb];
}

describe("reframe on the fixture", () => {
  it("finds no face in the test pattern, and the manual offset moves the 9:16 window", async () => {
    const { dir } = await fixtureProject();
    const first = await runPipeline(dir, STAGES, { retries: 0 });
    expect(Object.values(first.stages).filter((s) => s.error)).toEqual([]);
    const reframe = ReframeSchema.parse(JSON.parse(await readFile(join(dir, "02_work", "reframe.json"), "utf8")));
    expect(reframe).toEqual({ mode: "center", keyframes: [] });

    const withOffset = async (offsetX: number) => {
      const edits = { removed: [], restored: [], captionText: [], reframe: { offsetX }, storyRanges: null };
      await writeFile(join(dir, "02_work", "edits.json"), JSON.stringify(edits));
      const st = await runPipeline(dir, STAGES, { retries: 0 });
      expect(Object.values(st.stages).filter((s) => s.error)).toEqual([]);
      return leftEdgeColour(st.review!.file);
    };
    const left = await withOffset(-0.4);
    const right = await withOffset(0.4);
    const difference = left.reduce((d, v, i) => d + Math.abs(v - right[i]!), 0);
    expect(difference).toBeGreaterThan(30);
  });
});
