import { readFile } from "node:fs/promises";
import { basename, join } from "node:path";
import {
  CandidatesSchema,
  CopySchema,
  HighlightsSchema,
  projectFootage,
  readJson,
  readState,
  StorySchema,
  validateHighlights,
  validateStory,
  writeFinalTexts,
} from "@pitlane/pipeline";
import type { z } from "zod";
import { readTools, rule, type TurnSpec } from "./agent.ts";

export type TaskKind = "highlights" | "idea-script" | "idea-shotlist" | "story" | "copy";

/** The first schema problem, in a line the card can show. */
export function schemaError(error: z.ZodError): string {
  const issue = error.issues[0];
  return issue ? `${issue.path.join(".") || "archivo"}: ${issue.message}` : error.message;
}

/** Edit/Write of exactly one file of the project. */
const writeOnly = (workspace: string, projectId: string, file: string) => [
  rule("Edit", workspace, `projects/${projectId}/${file}`),
];

/** The file Claude wrote, parsed with its schema, or the reason it cannot be used. */
async function parseWritten<S extends z.ZodType>(
  file: string,
  schema: S,
): Promise<{ data: z.infer<S> } | { error: string }> {
  const raw = await readFile(file, "utf8").catch(() => null);
  if (raw === null) return { error: `falta ${basename(file)}` };
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return { error: `${basename(file)} no es JSON válido` };
  }
  const parsed = schema.safeParse(json);
  return parsed.success ? { data: parsed.data } : { error: schemaError(parsed.error) };
}

async function checkHighlights(projectDir: string): Promise<string | null> {
  const work = join(projectDir, "02_work");
  const h = await parseWritten(join(work, "highlights.json"), HighlightsSchema);
  if ("error" in h) return h.error;
  return validateHighlights(h.data, await readJson(join(work, "candidates.json"), CandidatesSchema));
}

/** The footage a story may use in this project (clip ranges or the whole video). */
export const footage = projectFootage;

async function checkStory(projectDir: string): Promise<string | null> {
  const story = await parseWritten(join(projectDir, "02_work", "story.json"), StorySchema);
  if ("error" in story) return story.error;
  return validateStory(story.data, await footage(projectDir));
}

async function checkCopy(projectDir: string): Promise<string | null> {
  const copy = await parseWritten(join(projectDir, "02_work", "copy.json"), CopySchema);
  return "error" in copy ? copy.error : null;
}

const seconds = (ranges: { start: number; end: number }[]) => ranges.map((r) => `${r.start}–${r.end} s`).join(", ");

/** A task that writes one markdown file and needs no check. */
function writeTask(workspace: string, projectId: string, file: string, prompt: string): TurnSpec {
  return {
    prompt,
    tools: [...readTools(workspace, projectId), ...writeOnly(workspace, projectId, file)].join(","),
    files: [file],
    resume: false,
    brandKit: false,
    rerun: false,
  };
}

export async function taskSpec(kind: TaskKind, projectId: string, workspace: string): Promise<TurnSpec> {
  const dir = join(workspace, "projects", projectId);
  switch (kind) {
    case "copy": {
      const { clip } = await readState(dir);
      const parentRead = clip ? [rule("Read", workspace, `projects/${clip.parentId}/**`)] : [];
      return {
        prompt:
          "Escribe el copy para Instagram Reels, TikTok y YouTube Shorts en 02_work/copy.json siguiendo la skill copy. No ejecutes nada: Pitlane valida y muestra el resultado.",
        tools: [
          ...readTools(workspace, projectId),
          ...parentRead,
          ...writeOnly(workspace, projectId, "02_work/copy.json"),
        ].join(","),
        files: ["copy.json"],
        resume: false,
        brandKit: false,
        rerun: false,
        check: checkCopy,
        after: writeFinalTexts,
      };
    }
    case "story": {
      const { clip } = await readState(dir);
      const parentRead = clip ? [rule("Read", workspace, `projects/${clip.parentId}/02_work/**`)] : [];
      return {
        prompt: `Propón una historia para este video y escríbela en 02_work/story.json siguiendo la skill story. Usa solo estos tramos del video: ${seconds(await footage(dir))}.${clip ? ` Es un clip de projects/${clip.parentId}: sus señales y candidatos están en su 02_work.` : ""} No ejecutes nada: Pitlane valida y muestra el resultado.`,
        tools: [
          ...readTools(workspace, projectId),
          ...parentRead,
          ...writeOnly(workspace, projectId, "02_work/story.json"),
        ].join(","),
        files: ["story.json"],
        resume: false,
        brandKit: false,
        rerun: false,
        check: checkStory,
        after: writeFinalTexts,
      };
    }
    case "idea-script":
      return writeTask(
        workspace,
        projectId,
        "00_idea/guion.md",
        "Escribe el guion del video en 00_idea/guion.md a partir de 00_idea/brief.md, siguiendo la skill idea.",
      );
    case "idea-shotlist":
      return writeTask(
        workspace,
        projectId,
        "00_idea/shotlist.md",
        "Escribe la lista de tomas en 00_idea/shotlist.md a partir de 00_idea/guion.md, siguiendo la skill idea.",
      );
    case "highlights": {
      const n = (await readJson(join(dir, "02_work", "candidates.json"), CandidatesSchema)).candidates.length;
      // A short video can have fewer candidates than the usual 3–5 picks: ask for all of them.
      const count = n < 3 ? `los ${n} momentos` : `entre 3 y ${Math.min(5, n)} momentos`;
      return {
        prompt: `Elige ${count} de 02_work/candidates.json para clips y escribe 02_work/highlights.json siguiendo la skill highlights. No ejecutes nada: Pitlane valida y muestra el resultado.`,
        tools: [...readTools(workspace, projectId), ...writeOnly(workspace, projectId, "02_work/highlights.json")].join(
          ",",
        ),
        files: ["highlights.json"],
        resume: false,
        brandKit: false,
        rerun: false,
        check: checkHighlights,
      };
    }
  }
}
