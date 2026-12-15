import { describe, expect, it } from "vitest";
import {
  ClipInfoSchema,
  CopySchema,
  EditsSchema,
  HighlightsSchema,
  ProjectStateSchema,
  StorySchema,
} from "../src/schemas.ts";
import { STAGES } from "../src/stages/index.ts";

const pick = (n: number) => ({
  candidateId: `c${n}`,
  start: n * 100,
  end: n * 100 + 30,
  hook: "¡Mira esto!",
  title: "T",
});
const beat = (n: number, role = "desarrollo") => ({
  role,
  start: n * 10,
  end: n * 10 + 5,
  onScreenText: "Puerto",
  narration: null,
});

describe("Fase 2 contracts", () => {
  it("caps a highlights pick list at 5 and requires a hook", () => {
    expect(HighlightsSchema.safeParse({ picks: [1, 2, 3, 4, 5, 6].map(pick), approved: false }).success).toBe(false);
    expect(HighlightsSchema.safeParse({ picks: [{ ...pick(1), hook: "" }], approved: false }).success).toBe(false);
    expect(HighlightsSchema.safeParse({ picks: [pick(1)], approved: false }).success).toBe(true);
  });

  it("keeps Fase 1 edits.json valid, with no reframe offset and no story applied", () => {
    const e = EditsSchema.parse({});
    expect(e.reframe.offsetX).toBe(0);
    expect(e.storyRanges).toBeNull();
  });

  it("reads a Fase 1 project.yaml as a non-clip project", () => {
    const fase1 = {
      title: "Ruta",
      preset: "reel-hablado",
      createdAt: "2026-12-14T00:00:00.000Z",
      stages: {},
      review: null,
    };
    expect(ProjectStateSchema.parse(fase1).clip).toBeNull();
  });

  it("rejects clip ranges that are unsorted or overlap", () => {
    const clip = (ranges: { start: number; end: number }[]) =>
      ClipInfoSchema.safeParse({ parentId: "p", kind: "historia", ranges, hook: "h", title: "t" }).success;
    expect(clip([{ start: 10, end: 20 }])).toBe(true);
    expect(clip([])).toBe(false);
    expect(
      clip([
        { start: 30, end: 40 },
        { start: 10, end: 20 },
      ]),
    ).toBe(false);
    expect(
      clip([
        { start: 10, end: 20 },
        { start: 15, end: 25 },
      ]),
    ).toBe(false);
  });

  it("needs at least 3 story beats", () => {
    const story = (beats: unknown[]) =>
      StorySchema.safeParse({ title: "Ruta", logline: "Subida al puerto", beats, approved: false }).success;
    expect(story([beat(0, "gancho"), beat(1)])).toBe(false);
    expect(story([beat(0, "gancho"), beat(1), beat(2, "cierre")])).toBe(true);
  });

  it("limits a YouTube Shorts title to 100 characters", () => {
    const copy = (title: string) => ({
      instagram: { caption: "c", hashtags: [] },
      tiktok: { caption: "c", hashtags: [] },
      youtube: { title, description: "d #Shorts", tags: [] },
    });
    expect(CopySchema.safeParse(copy("x".repeat(100))).success).toBe(true);
    expect(CopySchema.safeParse(copy("x".repeat(101))).success).toBe(false);
  });

  it("runs highlights after transcribe and reframe before color", () => {
    expect(STAGES.map((s) => s.name)).toEqual([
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
  });
});
