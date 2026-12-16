import { execFileSync, spawnSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { type Candidates, type Copy, type Highlights, type Range, readState, type Story } from "@pitlane/pipeline";
import { describe, expect, it } from "vitest";
import { longRide } from "../../../packages/pipeline/test/helpers/fixture.ts";
import { server } from "../../server/test/helpers.ts";

const MAIN = resolve(import.meta.dirname, "../src/main.ts");
const FAKE = resolve(import.meta.dirname, "../../server/test/fake-claude.mjs");
/** The three loud, fast moments make-long-ride.sh puts in the ride (s). */
const EVENTS: Range[] = [
  { start: 180, end: 220 },
  { start: 550, end: 585 },
  { start: 930, end: 970 },
];
const overlaps = (a: Range, b: Range) => a.start < b.end && b.start < a.end;
const FRAME = 1 / 30;

function pitlane(ws: string, ...args: string[]): string {
  const r = spawnSync("node", [MAIN, ...args], { encoding: "utf8", env: { ...process.env, PITLANE_WORKSPACE: ws } });
  if (r.status !== 0) throw new Error(`pitlane ${args.join(" ")} failed (${r.status}):\n${r.stdout}\n${r.stderr}`);
  return r.stdout;
}

function probe(file: string) {
  const p = JSON.parse(
    execFileSync(
      "ffprobe",
      [
        "-v",
        "error",
        "-show_entries",
        "stream=codec_type,codec_name,width,height:format=duration",
        "-of",
        "json",
        file,
      ],
      { encoding: "utf8" },
    ),
  ) as {
    streams: { codec_type: string; codec_name: string; width?: number; height?: number }[];
    format: { duration: string };
  };
  const v = p.streams.find((s) => s.codec_type === "video")!;
  const a = p.streams.find((s) => s.codec_type === "audio");
  return { codecs: [v.codec_name, a?.codec_name], size: [v.width, v.height], duration: Number(p.format.duration) };
}

function lufs(file: string): number {
  const out = execFileSync("sh", ["-c", `ffmpeg -hide_banner -i '${file}' -af ebur128=framelog=quiet -f null - 2>&1`], {
    encoding: "utf8",
  });
  return Number(/I:\s+(-?[\d.]+) LUFS/.exec(out)?.[1]);
}

const beat = (role: Story["beats"][number]["role"], start: number, end: number, text: string) => ({
  role,
  start,
  end,
  onScreenText: text,
  narration: null,
});
const sum = (beats: Range[]) => beats.reduce((s, b) => s + (b.end - b.start), 0);

describe("Fase 2 exit criterion", () => {
  it("turns a 20-minute ride into three publish-ready clips and a historia reel", async () => {
    const t0 = Date.now();
    const s = await server({ claudeBin: FAKE });
    const ws = s.workspace;
    const scriptFile = join(ws, "fake-script.json");
    process.env.FAKE_CLAUDE_SCRIPT = scriptFile;
    process.env.FAKE_CLAUDE_ARGV = join(ws, "fake-argv.jsonl");
    // Claude writes one file per task.
    const claude = async (projectId: string, file: string, content: unknown, kind: "highlights" | "story" | "copy") => {
      await writeFile(
        scriptFile,
        JSON.stringify({ writes: [{ path: `projects/${projectId}/${file}`, content: JSON.stringify(content) }] }),
      );
      const card = (await s.agents.task(projectId, kind))!;
      expect(card.error).toBeNull();
    };
    // Rides need a music bed from the Brand Kit.
    execFileSync("ffmpeg", [
      "-loglevel",
      "error",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=220:duration=8",
      join(ws, "brand-kit", "music", "pista.mp3"),
    ]);
    const brand = join(ws, "brand-kit", "brand.yaml");
    await writeFile(brand, (await readFile(brand, "utf8")).replace(/default: null.*$/m, "default: music/pista.mp3"));

    // Parent: analysis only (ingest + highlights).
    const parentDir = pitlane(ws, "new", "Ruta Larga", "--preset", "rodada-con-musica").trim().split("\n").at(-1)!;
    const parent = parentDir.split("/").at(-1)!;
    pitlane(ws, "import", parent, longRide(), "--link");
    pitlane(ws, "run", parent, "--only", "ingest");
    pitlane(ws, "run", parent, "--only", "highlights");
    console.log(`parent analysis: ${((Date.now() - t0) / 1000).toFixed(0)} s`);
    const { candidates } = JSON.parse(
      await readFile(join(parentDir, "02_work", "candidates.json"), "utf8"),
    ) as Candidates;
    const atEvent = EVENTS.map((e) => candidates.find((c) => overlaps(c, e)));
    expect(atEvent.every(Boolean)).toBe(true);

    // Claude picks the three moments; the user approves and makes the clips.
    const picks: Highlights = {
      approved: false,
      picks: atEvent.map((c, i) => ({
        candidateId: c!.id,
        start: c!.start,
        end: c!.end,
        hook: `Momento ${i + 1} a fondo`,
        title: `Curva ${i + 1}`,
      })),
    };
    await claude(parent, "02_work/highlights.json", picks, "highlights");
    expect((await s.json(`/api/projects/${parent}/highlights`, "PUT", { ...picks, approved: true })).status).toBe(200);
    pitlane(ws, "clips", parent);
    const clips = [1, 2, 3].map((n) => `${parent}-clip-${n}`);

    // A story across the whole ride becomes its own historia reel.
    const rideStory: Story = {
      title: "La ruta larga",
      logline: "Tres curvas en veinte minutos",
      approved: false,
      beats: [
        beat("gancho", 181, 185, "Primera curva"),
        beat("desarrollo", 200, 215, "Subiendo"),
        beat("climax", 555, 575, "La mejor"),
        beat("cierre", 940, 950, "Final"),
      ],
    };
    await claude(parent, "02_work/story.json", rideStory, "story");
    expect((await s.json(`/api/projects/${parent}/story`, "PUT", { ...rideStory, approved: true })).status).toBe(200);
    pitlane(ws, "historia", parent);
    const historia = `${parent}-historia`;

    // Clip 1 tells its own short story, applied in place.
    const clip1Dir = join(ws, "projects", clips[0]!);
    const [r] = (await readState(clip1Dir)).clip!.ranges;
    const L = r!.end - r!.start;
    expect(L).toBeGreaterThanOrEqual(22);
    const at = (f: number) => Number((r!.start + f * L).toFixed(1));
    const clipStory: Story = {
      title: "Curva uno",
      logline: "Entrada, apoyo y salida",
      approved: false,
      beats: [
        beat("gancho", at(0.05), at(0.2), "Entrada"),
        beat("desarrollo", at(0.3), at(0.6), "Apoyo"),
        beat("cierre", at(0.7), at(0.95), "Salida"),
      ],
    };
    await claude(clips[0]!, "02_work/story.json", clipStory, "story");
    expect((await s.json(`/api/projects/${clips[0]}/story`, "PUT", { ...clipStory, approved: true })).status).toBe(200);
    pitlane(ws, "historia", clips[0]!, "--aplicar");

    // Every reel: run, approve, copy, render.
    const expected: Record<string, { min: number; max: number }> = {
      [clips[0]!]: { min: sum(clipStory.beats) - FRAME, max: sum(clipStory.beats) + FRAME },
      [clips[1]!]: { min: 15, max: 60 },
      [clips[2]!]: { min: 15, max: 60 },
      [historia]: { min: sum(rideStory.beats) - FRAME, max: sum(rideStory.beats) + FRAME },
    };
    for (const [id, length] of Object.entries(expected)) {
      const dir = join(ws, "projects", id);
      pitlane(ws, "run", id);
      pitlane(ws, "approve", id);
      const copy: Copy = {
        instagram: { caption: `Así fue ${id}`, hashtags: ["moto", "ruta"] },
        tiktok: { caption: "¿La harías?", hashtags: ["moto"] },
        youtube: {
          title: `Ruta larga en moto: ${id.slice(-8)}`,
          description: "Un momento de la ruta.",
          tags: ["moto"],
        },
      };
      await claude(id, "02_work/copy.json", copy, "copy");
      pitlane(ws, "render", id);

      const name = id.replace(/^\d{4}-\d{2}-\d{2}-/, "");
      const final = join(dir, "05_final", `${name}.mp4`);
      const p = probe(final);
      expect(p.codecs).toEqual(["h264", "aac"]);
      expect(p.size).toEqual([1080, 1920]);
      expect(p.duration).toBeGreaterThanOrEqual(length.min);
      expect(p.duration).toBeLessThanOrEqual(length.max);
      const bytes = await readFile(final);
      expect(bytes.indexOf("moov")).toBeLessThan(bytes.indexOf("mdat"));
      expect(Math.abs(lufs(final) + 14)).toBeLessThanOrEqual(1);
      expect(probe(join(dir, "05_final", `${name}.jpg`)).size).toEqual([1080, 1920]);
      const md = await readFile(join(dir, "05_final", "copy.md"), "utf8");
      expect(md.match(/^## .+$/gm)).toEqual(["## Instagram Reels", "## TikTok", "## YouTube Shorts"]);
      if (id === historia || id === clips[0]) {
        expect(await readFile(join(dir, "05_final", "historia.md"), "utf8")).toMatch(/^# /);
      }
    }
    console.log(`Fase 2 exit flow: ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  }, 1_800_000);
});
