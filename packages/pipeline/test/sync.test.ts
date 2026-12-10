import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import type { AudioPlan } from "../src/schemas.ts";
import { snapKeep } from "../src/stages/cuts-plan.ts";

const _audio: AudioPlan = {
  music: null,
  duck: { threshold: 0.05, ratio: 8, attackMs: 20, releaseMs: 300 },
  targetLufs: -14,
  truePeakDb: -1.5,
};

function _streamDurations(file: string) {
  const s = JSON.parse(
    execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_type,duration", "-of", "json", file], {
      encoding: "utf8",
    }),
  ).streams;
  return {
    video: Number(s.find((x: { codec_type: string }) => x.codec_type === "video").duration),
    audio: Number(s.find((x: { codec_type: string }) => x.codec_type === "audio").duration),
  };
}

describe("snapKeep", () => {
  it("rounds to the frame grid, merges touching ranges and drops empty ones", () => {
    expect(
      snapKeep(
        [
          { start: 0.01, end: 0.49 },
          { start: 0.5, end: 1.01 },
          { start: 2.0, end: 2.01 },
        ],
        30,
      ),
    ).toEqual([{ start: 0, end: 1 }]);
  });
});
