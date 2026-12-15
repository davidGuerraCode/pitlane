import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { CandidatesSchema, HighlightsSchema, readJson, validateHighlights } from "@pitlane/pipeline";
import type { z } from "zod";
import { readTools, type TurnSpec } from "./agent.ts";

export type TaskKind = "highlights";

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

export function taskSpec(kind: TaskKind, projectId: string): TurnSpec {
  switch (kind) {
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
