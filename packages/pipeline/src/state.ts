import { createHash } from "node:crypto";
import fs from "node:fs";
import { open, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { resolve, sep } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { parse, stringify } from "yaml";
import { type ProjectState, ProjectStateSchema } from "./schemas.ts";
import { projectPaths } from "./workspace.ts";

export async function readState(projectDir: string): Promise<ProjectState> {
  const file = projectPaths(projectDir).stateFile;
  const parsed = ProjectStateSchema.safeParse(parse(await readFile(file, "utf8")));
  if (!parsed.success) throw new Error(`invalid ${file}: ${parsed.error.message}`);
  return parsed.data;
}

let tmpSeq = 0;
const STALE_LOCK_MS = 30_000;

/** Run `fn` holding project.yaml's lock file (works across processes: server, CLI, agent's `pitlane set`). */
async function withStateLock<T>(projectDir: string, fn: () => Promise<T>): Promise<T> {
  const lock = `${projectPaths(projectDir).stateFile}.lock`;
  for (;;) {
    try {
      await (await open(lock, "wx")).close();
      break;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
      const age = await stat(lock).then(
        (s) => Date.now() - s.mtimeMs,
        () => 0,
      );
      if (age > STALE_LOCK_MS)
        await rm(lock, { force: true }); // holder crashed
      else await sleep(5 + Math.random() * 10);
    }
  }
  try {
    return await fn();
  } finally {
    await rm(lock, { force: true });
  }
}

/**
 * Read-modify-write project.yaml atomically with respect to every other writer. `mutate` edits the fresh state in
 * place or returns a replacement. Use this instead of readState + writeState.
 */
export async function updateState(
  projectDir: string,
  mutate: (s: ProjectState) => ProjectState | undefined,
): Promise<ProjectState> {
  return withStateLock(projectDir, async () => {
    const current = await readState(projectDir);
    const next = mutate(current) ?? current;
    await writeState(projectDir, next);
    return next;
  });
}

export async function writeState(projectDir: string, state: ProjectState): Promise<void> {
  const file = projectPaths(projectDir).stateFile;
  const tmp = `${file}.${process.pid}.${++tmpSeq}.tmp`;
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
