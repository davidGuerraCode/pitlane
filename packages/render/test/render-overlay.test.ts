import { execFileSync } from "node:child_process";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { Captions } from "../../pipeline/src/schemas.ts";
import { renderOverlay } from "../src/render-overlay.ts";

const captions: Captions = {
  style: {
    fontFamily: "Helvetica Neue", fontFile: "", fontSize: 84, color: "#FFFFFF", highlightColor: "#FFD400",
    strokeColor: "#000000", strokeWidth: 10, bottomOffset: 420, combineWithinMs: 900,
  },
  captions: [
    { text: "Hola", startMs: 0, endMs: 600, timestampMs: 0, confidence: 0.9, highlight: false },
    { text: " Madrid", startMs: 700, endMs: 1500, timestampMs: 700, confidence: 0.9, highlight: true },
  ],
};

describe("renderOverlay", () => {
  it("renders a transparent ProRes 4444 caption layer of the requested length", async () => {
    const out = join(await mkdtemp(join(tmpdir(), "pitlane-ov-")), "overlay.mov");
    await renderOverlay({ captions, durationSec: 2, width: 1080, height: 1920, fps: 30, out });
    const probe = JSON.parse(
      execFileSync(
        "ffprobe",
        ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=codec_name,pix_fmt,width,height:format=duration", "-of", "json", out],
        { encoding: "utf8" },
      ),
    );
    const { codec_name: codec, pix_fmt: pix, width: w, height: h } = probe.streams[0];
    const dur = probe.format.duration;
    expect(codec).toBe("prores");
    expect(pix).toMatch(/^yuva444p1[02]le$/);
    expect([w, h]).toEqual([1080, 1920]);
    expect(Math.abs(Number(dur) - 2)).toBeLessThanOrEqual(1 / 30 + 1e-6);
  });
});
