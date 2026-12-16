import { join } from "node:path";
import { NO_EDITS, saveEdits } from "./edits.ts";
import { readJson, readJsonIfExists } from "./io.ts";
import {
  EditsSchema,
  type Media,
  MediaSchema,
  type ProjectState,
  type Range,
  type Story,
  StorySchema,
} from "./schemas.ts";
import { readState } from "./state.ts";
import { projectPaths } from "./workspace.ts";

/** Reel length bounds for a story (s). */
export const STORY_SEC = { min: 15, max: 90 } as const;

const ROLE_LABEL: Record<Story["beats"][number]["role"], string> = {
  gancho: "Gancho",
  inicio: "Inicio",
  desarrollo: "Desarrollo",
  climax: "Clímax",
  cierre: "Cierre",
};

const total = (ranges: Range[]) => ranges.reduce((s, r) => s + (r.end - r.start), 0);

/** The footage a story may use: a clip's own ranges, else the whole video. */
export function footageOf(state: ProjectState, media: Media): Range[] {
  return state.clip?.ranges ?? [{ start: 0, end: media.durationSec }];
}

/** This project's footage: a clip's ranges (no processing needed), else the whole ingested video. */
export async function projectFootage(projectDir: string): Promise<Range[]> {
  const state = await readState(projectDir);
  if (state.clip) return state.clip.ranges;
  return footageOf(state, await readJson(join(projectPaths(projectDir).work, "media.json"), MediaSchema));
}

/** Total seconds of footage, to refuse a story on a video that is too short for one. */
export const footageSeconds = total;

/** Why the story cannot be played as a reel of this footage (Spanish), or null. */
export function validateStory(story: Story, footage: Range[]): string | null {
  const { beats } = story;
  for (const b of beats) {
    if (b.end <= b.start || !footage.some((f) => b.start >= f.start && b.end <= f.end))
      return `el momento ${b.start}–${b.end} s está fuera del video`;
  }
  for (let i = 1; i < beats.length; i++) {
    if (beats[i]!.start < beats[i - 1]!.end) return "los momentos deben ir en el orden del video, sin solaparse";
  }
  const seconds = total(beats);
  if (seconds > STORY_SEC.max) return `la historia dura más de ${STORY_SEC.max} s (${Math.round(seconds)} s)`;
  if (seconds < STORY_SEC.min) return `la historia dura menos de ${STORY_SEC.min} s (${Math.round(seconds)} s)`;
  if (beats[0]?.role !== "gancho" || beats.filter((b) => b.role === "gancho").length !== 1)
    return "el gancho debe ser el primer momento, y solo uno";
  return null;
}

const time = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

/** historia.md for 05_final: the beats with their on-screen text and the voice-over to record. */
export function storyMarkdown(story: Story): string {
  const parts = [`# ${story.title}`, story.logline];
  for (const [i, b] of story.beats.entries()) {
    const lines = [`## ${i + 1}. ${ROLE_LABEL[b.role]} (${time(b.start)}–${time(b.end)})`];
    if (b.onScreenText) lines.push(`Texto en pantalla: ${b.onScreenText}`);
    if (b.narration) lines.push(`Voz en off: ${b.narration}`);
    parts.push(lines.join("\n\n"));
  }
  return `${parts.join("\n\n")}\n`;
}

export const storyFile = (projectDir: string) => join(projectPaths(projectDir).work, "story.json");
const editsPath = (projectDir: string) => join(projectPaths(projectDir).work, "edits.json");

/** "Aplicar a este video": the reel keeps only the approved story's beats; the user's own edits stay. */
export async function applyStory(projectDir: string, footage: Range[]): Promise<void> {
  const story = await readJsonIfExists(storyFile(projectDir), StorySchema);
  if (!story?.approved) throw new Error("aprueba la historia antes de aplicarla");
  const invalid = validateStory(story, footage);
  if (invalid) throw new Error(invalid);
  const edits = (await readJsonIfExists(editsPath(projectDir), EditsSchema)) ?? NO_EDITS;
  await saveEdits(projectDir, { ...edits, storyRanges: story.beats.map((b) => ({ start: b.start, end: b.end })) });
}

/** "Quitar historia": back to the full cut. */
export async function removeStory(projectDir: string): Promise<void> {
  const edits = (await readJsonIfExists(editsPath(projectDir), EditsSchema)) ?? NO_EDITS;
  await saveEdits(projectDir, { ...edits, storyRanges: null });
}
