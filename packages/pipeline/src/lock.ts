import { randomUUID } from "node:crypto";
import { link, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

/**
 * One pipeline run per project at a time, across processes (the CLI, the server, a second server). Unlike
 * project.yaml's short write lock, a run lasts minutes, so a lock is stale only when the process holding it is gone.
 */
export interface RunLock {
  pid: number;
  /** Who is running, for the message the other side sees ("la app", "la terminal"). */
  owner: string;
  startedAt: string;
  token?: string;
}

export const runLockFile = (projectDir: string) => join(projectDir, ".pitlane-run.lock");

export class ProjectBusyError extends Error {
  readonly holder: RunLock;
  constructor(holder: RunLock) {
    super(
      `el proyecto está en uso por ${holder.owner} (PID ${holder.pid}); espera a que termine y vuelve a intentarlo`,
    );
    this.name = "ProjectBusyError";
    this.holder = holder;
  }
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM"; // exists, owned by another user
  }
}

async function readLock(projectDir: string): Promise<RunLock | null> {
  try {
    return JSON.parse(await readFile(runLockFile(projectDir), "utf8")) as RunLock;
  } catch {
    return null;
  }
}

/** The live run holding the project, or null (no lock, or its process died). */
export async function lockHolder(projectDir: string): Promise<RunLock | null> {
  const lock = await readLock(projectDir);
  return lock && Number.isInteger(lock.pid) && alive(lock.pid) ? lock : null;
}

/** Run `fn` holding the project's run lock; throws ProjectBusyError if another run holds it. */
export async function withRunLock<T>(projectDir: string, owner: string, fn: () => Promise<T>): Promise<T> {
  const file = runLockFile(projectDir);
  const mine: RunLock = { pid: process.pid, owner, startedAt: new Date().toISOString(), token: randomUUID() };
  // Written whole to a private file, then linked into place: link fails if the lock exists, and readers never see
  // a half-written lock.
  const tmp = `${file}.${mine.token}`;
  await writeFile(tmp, JSON.stringify(mine));
  try {
    for (let attempt = 0; ; attempt++) {
      try {
        await link(tmp, file);
        break;
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
        const holder = await lockHolder(projectDir);
        if (holder) throw new ProjectBusyError(holder);
        if (attempt > 0) throw e;
        await rm(file, { force: true }); // its process died mid-run
      }
    }
  } finally {
    await rm(tmp, { force: true });
  }
  try {
    return await fn();
  } finally {
    if ((await readLock(projectDir))?.token === mine.token) await rm(file, { force: true });
  }
}
