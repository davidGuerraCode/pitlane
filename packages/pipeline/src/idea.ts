import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { projectPaths } from "./workspace.ts";

/** The idea → script → shot list files in 00_idea/. */
export const IDEA_FILES = { brief: "brief.md", guion: "guion.md", shotlist: "shotlist.md" } as const;
export type IdeaName = keyof typeof IDEA_FILES;
export const MAX_IDEA_BYTES = 50_000;

export const isIdeaName = (n: string): n is IdeaName => Object.hasOwn(IDEA_FILES, n);

export async function readIdea(projectDir: string): Promise<Record<IdeaName, string | null>> {
  const read = (n: IdeaName) => readFile(join(projectPaths(projectDir).idea, IDEA_FILES[n]), "utf8").catch(() => null);
  return { brief: await read("brief"), guion: await read("guion"), shotlist: await read("shotlist") };
}

export async function writeIdeaFile(projectDir: string, name: IdeaName, markdown: string): Promise<void> {
  if (Buffer.byteLength(markdown) > MAX_IDEA_BYTES) throw new Error("el texto supera 50 kB");
  await writeFile(join(projectPaths(projectDir).idea, IDEA_FILES[name]), markdown);
}
