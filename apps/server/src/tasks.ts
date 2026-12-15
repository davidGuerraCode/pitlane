import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { CandidatesSchema, HighlightsSchema, readJson, validateHighlights } from "@pitlane/pipeline";
import type { z } from "zod";
import { readTools, type TurnSpec } from "./agent.ts";

export type TaskKind = "highlights" | "idea-script" | "idea-shotlist";

/** The first schema problem, in a line the card can show. */
export function schemaError(error: z.ZodError): string {
  const issue = error.issues[0];
  return issue ? `${issue.path.join(".") || "archivo"}: ${issue.message}` : error.message;
}

/** Edit/Write of exactly one file of the project. */
const writeOnly = (projectId: string, file: string) => [
  `Edit(projects/${projectId}/${file})`,
  `Write(projects/${projectId}/${file})`,
];

async function checkHighlights(projectDir: string): Promise<string | null> {
  const work = join(projectDir, "02_work");
  const raw = await readFile(join(work, "highlights.json"), "utf8");
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return "highlights.json no es JSON válido";
  }
  const parsed = HighlightsSchema.safeParse(json);
  if (!parsed.success) return schemaError(parsed.error);
  return validateHighlights(parsed.data, await readJson(join(work, "candidates.json"), CandidatesSchema));
}

/** A task that writes one markdown file and needs no check. */
function writeTask(projectId: string, file: string, prompt: string): TurnSpec {
  return {
    prompt,
    tools: [...readTools(projectId), ...writeOnly(projectId, file)].join(","),
    resume: false,
    brandKit: false,
    rerun: false,
  };
}

export function taskSpec(kind: TaskKind, projectId: string): TurnSpec {
  switch (kind) {
    case "idea-script":
      return writeTask(
        projectId,
        "00_idea/guion.md",
        "Escribe el guion del video en 00_idea/guion.md a partir de 00_idea/brief.md, siguiendo la skill idea.",
      );
    case "idea-shotlist":
      return writeTask(
        projectId,
        "00_idea/shotlist.md",
        "Escribe la lista de tomas en 00_idea/shotlist.md a partir de 00_idea/guion.md, siguiendo la skill idea.",
      );
    case "highlights":
      return {
        prompt:
          "Elige entre 3 y 5 momentos de 02_work/candidates.json para clips y escribe 02_work/highlights.json siguiendo la skill highlights. No ejecutes nada: Pitlane valida y muestra el resultado.",
        tools: [...readTools(projectId), ...writeOnly(projectId, "02_work/highlights.json")].join(","),
        resume: false,
        brandKit: false,
        rerun: false,
        check: checkHighlights,
      };
  }
}
