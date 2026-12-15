import { execFileSync, spawnSync } from "node:child_process";
import { copyFile, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { fixtureClip } from "../../../packages/pipeline/test/helpers/fixture.ts";

const MAIN = resolve(import.meta.dirname, "../src/main.ts");
const LUT = resolve(import.meta.dirname, "../../../packages/pipeline/test/fixtures/warm.cube");

function pitlane(ws: string, ...args: string[]): string {
  const r = spawnSync("node", [MAIN, ...args], {
    encoding: "utf8",
    env: {
      ...process.env,
      PITLANE_WORKSPACE: ws,
      PITLANE_WHISPER_MODEL: process.env.PITLANE_WHISPER_MODEL ?? "mlx-community/whisper-base-mlx",
    },
  });
  if (r.status !== 0) throw new Error(`pitlane ${args.join(" ")} failed (${r.status}):\n${r.stdout}\n${r.stderr}`);
  return r.stdout;
}

function lines(out: string, mark: string): string[] {
  return out
    .split("\n")
    .filter((l) => l.startsWith(mark))
    .map((l) => l.slice(mark.length).trim().split(/\s+/)[0]!.replace(/:$/, ""));
}

describe("pitlane CLI end to end", () => {
  it("turns a raw clip into a social-ready reel, reproducibly and incrementally", async () => {
    const ws = await mkdtemp(join(tmpdir(), "pitlane-e2e-"));
    pitlane(ws, "init");
    const dir = pitlane(ws, "new", "Ruta Ejemplo").trim().split("\n").at(-1)!;
    expect(dir.endsWith("ruta-ejemplo")).toBe(true);
    const project = dir.split("/").at(-1)!;
    pitlane(ws, "import", project, fixtureClip());

    const t0 = Date.now();
    const first = pitlane(ws, "run", project);
    const runSec = (Date.now() - t0) / 1000;
    expect(lines(first, "✓")).toEqual([
      "ingest",
      "transcribe",
      "highlights",
      "cut-silences",
      "captions",
      "audio",
      "preview",
    ]);
    // Fixture camera is unknown and the default brand has no creative LUT; reframe is a placeholder until Fase 2 Task 8.
    expect(lines(first, "↷")).toEqual(["reframe", "color"]);
    console.log(`pitlane run on fixture: ${runSec.toFixed(1)} s`);

    expect(() => pitlane(ws, "render", project)).toThrow(/not approved/);
    pitlane(ws, "approve", project);
    pitlane(ws, "render", project);

    const final = join(dir, "05_final", "ruta-ejemplo.mp4");
    const probe = JSON.parse(
      execFileSync(
        "ffprobe",
        ["-v", "error", "-show_entries", "stream=codec_type,codec_name,width,height", "-of", "json", final],
        { encoding: "utf8" },
      ),
    );
    const v = probe.streams.find((s: { codec_type: string }) => s.codec_type === "video");
    const a = probe.streams.find((s: { codec_type: string }) => s.codec_type === "audio");
    expect([v.codec_name, v.width, v.height, a.codec_name]).toEqual(["h264", 1080, 1920, "aac"]);
    const bytes = await readFile(final);
    expect(bytes.indexOf("moov")).toBeGreaterThan(-1);
    expect(bytes.indexOf("moov")).toBeLessThan(bytes.indexOf("mdat"));
    const ebur = execFileSync(
      "sh",
      ["-c", `ffmpeg -hide_banner -i '${final}' -af ebur128=framelog=quiet -f null - 2>&1`],
      { encoding: "utf8" },
    );
    const lufs = Number(/I:\s+(-?[\d.]+) LUFS/.exec(ebur)?.[1]);
    expect(Math.abs(lufs + 14)).toBeLessThanOrEqual(1.0);
    await readFile(join(dir, "05_final", "ruta-ejemplo.jpg"));

    const again = pitlane(ws, "run", project);
    expect(lines(again, "↷")).toEqual([
      "ingest",
      "transcribe",
      "highlights",
      "cut-silences",
      "reframe",
      "color",
      "captions",
      "audio",
      "preview",
    ]);

    pitlane(ws, "render", project, "--force");
    expect((await readFile(final)).equals(bytes)).toBe(true);

    await copyFile(LUT, join(ws, "brand-kit", "luts", "warm.cube"));
    const brandFile = join(ws, "brand-kit", "brand.yaml");
    await writeFile(
      brandFile,
      (await readFile(brandFile, "utf8")).replace(/^creativeLut: .*$/m, "creativeLut: luts/warm.cube"),
    );
    const afterLut = pitlane(ws, "run", project);
    expect(lines(afterLut, "✓")).toEqual(["color", "preview"]);
    expect(lines(afterLut, "↷")).toEqual([
      "ingest",
      "transcribe",
      "highlights",
      "cut-silences",
      "reframe",
      "captions",
      "audio",
    ]);

    const status = pitlane(ws, "status", project);
    expect(status).toContain("preview");
    expect(status).toMatch(/v2/);
  });
});
