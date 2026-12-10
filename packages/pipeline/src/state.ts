import { createHash } from "node:crypto";
import fs from "node:fs";
import { readFile, rename, stat, writeFile } from "node:fs/promises";
import { resolve, sep } from "node:path";
import { parse, stringify } from "yaml";
import { type ProjectState, ProjectStateSchema } from "./schemas.ts";
import { projectPaths } from "./workspace.ts";

export async function readState(projectDir: string): Promise<ProjectState> {
  const file = projectPaths(projectDir).stateFile;
  const parsed = ProjectStateSchema.safeParse(parse(await readFile(file, "utf8")));
  if (!parsed.success) throw new Error(`invalid ${file}: ${parsed.error.message}`);
  return parsed.data;
}

export async function writeState(projectDir: string, state: ProjectState): Promise<void> {
  const file = projectPaths(projectDir).stateFile;
  const tmp = `${file}.${process.pid}.tmp`;
  await writeFile(tmp, stringify(ProjectStateSchema.parse(state)));
  await rename(tmp, file);
}

export type HashPart = string | { file: string };

function isRaw(file: string): boolean {
  return resolve(file).includes(`${sep}01_raw${sep}`);
}

async function hashFileBytes(file: string): Promise<string> {
  const h = createHash("sha256");
  await new Promise<void>((ok, fail) => {
    fs.createReadStream(file)
      .on("data", (chunk) => h.update(chunk))
      .on("end", () => ok())
      .on("error", fail);
  });
  return h.digest("hex");
}

/**
 * sha256 over the parts. Files under 01_raw/ (multi-GB, immutable) hash as path|size|mtime;
 * other files hash their bytes; a missing file hashes as `missing:<path>`.
 */
export async function hashInputs(parts: HashPart[]): Promise<string> {
  const h = createHash("sha256");
  for (const part of parts) {
    if (typeof part === "string") {
      h.update(`s:${part}\n`);
      continue;
    }
    const file = resolve(part.file);
    let st: Awaited<ReturnType<typeof stat>>;
    try {
      st = await stat(file);
    } catch {
      h.update(`missing:${file}\n`);
      continue;
    }
    if (isRaw(file)) h.update(`raw:${file}|${st.size}|${st.mtimeMs}\n`);
    else h.update(`file:${file}|${await hashFileBytes(file)}\n`);
  }
  return h.digest("hex");
}
