import { access, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { z } from "zod";

/** Read and validate a stage JSON file; the error names the file. */
/** Like readJson, but null when the file does not exist (its stage was skipped). */
export async function readJsonIfExists<S extends z.ZodType>(file: string, schema: S): Promise<z.infer<S> | null> {
  try {
    await access(file);
  } catch {
    return null;
  }
  return readJson(file, schema);
}

export async function readJson<S extends z.ZodType>(file: string, schema: S): Promise<z.infer<S>> {
  let raw: unknown;
  try {
    raw = JSON.parse(await readFile(file, "utf8"));
  } catch (e) {
    throw new Error(`cannot read ${file}: ${e instanceof Error ? e.message : String(e)}`);
  }
  const r = schema.safeParse(raw);
  if (!r.success) throw new Error(`invalid ${file}: ${r.error.message}`);
  return r.data;
}

/** Validate then write a stage JSON file. */
export async function writeJson<S extends z.ZodType>(file: string, schema: S, data: z.input<S>): Promise<string> {
  const parsed = schema.parse(data);
  await writeFile(file, `${JSON.stringify(parsed, null, 2)}\n`);
  return file;
}

const VIDEO_EXT = /\.(mov|mp4|m4v|mkv|mts|avi)$/i;

/** Phase 0: one source clip per project — the first video in 01_raw/ by name. */
export async function sourceFile(rawDir: string): Promise<string> {
  const files = (await readdir(rawDir)).filter((f) => !f.startsWith(".") && VIDEO_EXT.test(f)).sort();
  if (files.length === 0) throw new Error("no hay video en 01_raw/: importa un clip para procesar");
  return join(rawDir, files[0]!);
}
