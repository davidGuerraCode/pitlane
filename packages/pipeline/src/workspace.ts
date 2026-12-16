import { access, chmod, copyFile, lstat, mkdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { stringify } from "yaml";
import { type ProjectState, STAGE_NAMES } from "./schemas.ts";

export type Preset = "reel-hablado" | "rodada-con-musica";

const BRAND_KIT_DIRS = ["luts", "fonts", "caption-styles", "music", "sfx", "overlays", "intro-outro"];
const PROJECT_DIRS = ["00_idea", "01_raw", "02_work", "03_assets", "04_review", "05_final", "logs"];

const DEFAULT_BRAND_YAML = `# Pitlane Brand Kit — identidad compartida por todos los proyectos
name: Mi marca
# Palabras que Whisper debe reconocer (modelos de moto, marcas, lugares) y que se resaltan en subtítulos
vocabulary: []
# Muletillas que cut-silences elimina
fillers: [eh, ehh, em, este, mmm, "o sea", pues]
# Preset de subtítulos en caption-styles/<nombre>.json
captionStyle: default
# LUT creativo aplicado después del LUT técnico de la cámara (ruta relativa a brand-kit/), o null
creativeLut: null
# Detección de cámara por metadatos (ffprobe tags) y su LUT técnico log -> Rec.709
cameras:
  - id: iphone15pro-applelog
    match: { "com.apple.quicktime.model": "iPhone 15 Pro" }
    technicalLut: luts/apple-log-to-rec709.cube
  - id: dji-action4-dlogm
    match: { encoder: DJI }
    technicalLut: luts/dji-action4-dlogm-to-rec709.cube
music:
  default: null   # p. ej. music/lofi-ruta.mp3
  gainDb: -18          # reel-hablado: música bajo la voz
  balanceDb: 0         # rodada-con-musica: dB de la música sobre el audio de la moto (por proyecto: pitlane run --music-balance)
loudness:
  targetLufs: -14
  truePeakDb: -1.5
`;

const DEFAULT_CAPTION_STYLE = {
  fontFamily: "Helvetica Neue",
  fontFile: "",
  fontSize: 84,
  color: "#FFFFFF",
  highlightColor: "#FFD400",
  strokeColor: "#000000",
  strokeWidth: 10,
  bottomOffset: 420,
  combineWithinMs: 900,
};

async function exists(p: string): Promise<boolean> {
  try {
    await access(p);
    return true;
  } catch {
    return false;
  }
}

async function writeIfMissing(file: string, content: string): Promise<void> {
  if (!(await exists(file))) await writeFile(file, content);
}

const DEFAULT_SKILLS_DIR = resolve(import.meta.dirname, "../../../skills");
const AGENT_CONTEXT = join(import.meta.dirname, "agent-context.md");

/** Claude Code reads CLAUDE.md and .claude/skills from its working directory, the workspace root. */
async function linkAgentContext(root: string, skillsDir: string): Promise<void> {
  await writeIfMissing(join(root, "CLAUDE.md"), await readFile(AGENT_CONTEXT, "utf8"));
  await mkdir(join(root, ".claude"), { recursive: true });
  const link = join(root, ".claude", "skills");
  const current = await lstat(link).catch(() => null);
  if (current && !current.isSymbolicLink()) return; // the user's own skills folder
  if (current) await rm(link);
  await symlink(skillsDir, link);
}

export async function initWorkspace(root: string, opts: { skillsDir?: string } = {}): Promise<void> {
  const kit = join(root, "brand-kit");
  for (const d of BRAND_KIT_DIRS) await mkdir(join(kit, d), { recursive: true });
  await mkdir(join(root, "projects"), { recursive: true });
  await writeIfMissing(join(kit, "brand.yaml"), DEFAULT_BRAND_YAML);
  await writeIfMissing(
    join(kit, "caption-styles", "default.json"),
    `${JSON.stringify(DEFAULT_CAPTION_STYLE, null, 2)}\n`,
  );
  await linkAgentContext(root, opts.skillsDir ?? DEFAULT_SKILLS_DIR);
}

export function slugify(title: string): string {
  return title
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function initialState(title: string, preset: Preset, language: "es" | "en" = "es"): ProjectState {
  const stages: ProjectState["stages"] = {};
  for (const name of STAGE_NAMES) {
    stages[name] = {
      status: "pending",
      inputHash: null,
      outputs: [],
      updatedAt: null,
      error: null,
      attempts: 0,
      skipReason: null,
    };
  }
  return {
    title,
    preset,
    language,
    wind: "low",
    musicBalanceDb: null,
    music: null,
    createdAt: new Date().toISOString(),
    stages,
    review: null,
    agentSessionId: null,
    clip: null,
  };
}

export async function createProject(
  root: string,
  opts: { title: string; preset?: Preset; language?: "es" | "en"; date?: string },
): Promise<string> {
  const date = opts.date ?? new Date().toISOString().slice(0, 10);
  const base = join(root, "projects", `${date}-${slugify(opts.title) || "proyecto"}`);
  let dir = base;
  for (let n = 2; await exists(dir); n++) dir = `${base}-${n}`;
  await createProjectDir(dir, initialState(opts.title, opts.preset ?? "reel-hablado", opts.language));
  return dir;
}

/** The standard folders and project.yaml at `dir` (which must not exist yet). */
export async function createProjectDir(dir: string, state: ProjectState): Promise<void> {
  for (const d of PROJECT_DIRS) await mkdir(join(dir, d), { recursive: true });
  await writeFile(join(dir, "project.yaml"), stringify(state));
}

export async function importRaw(projectDir: string, file: string, mode: "copy" | "link"): Promise<string> {
  const dest = join(projectPaths(projectDir).raw, basename(file));
  if (await exists(dest)) throw new Error(`import: ${dest} already exists`);
  if (mode === "link") {
    await symlink(resolve(file), dest);
  } else {
    await copyFile(file, dest);
    await chmod(dest, 0o444);
  }
  return dest;
}

export function projectPaths(projectDir: string) {
  const root = resolve(projectDir);
  const workspaceRoot = dirname(dirname(root));
  return {
    root,
    idea: join(root, "00_idea"),
    raw: join(root, "01_raw"),
    work: join(root, "02_work"),
    assets: join(root, "03_assets"),
    review: join(root, "04_review"),
    final: join(root, "05_final"),
    logs: join(root, "logs"),
    stateFile: join(root, "project.yaml"),
    workspaceRoot,
    brandKit: join(workspaceRoot, "brand-kit"),
  };
}
export type ProjectPaths = ReturnType<typeof projectPaths>;
