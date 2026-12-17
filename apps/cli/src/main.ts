#!/usr/bin/env node
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readdirSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import {
  applyStory,
  approve,
  createClips,
  createProject,
  createStory,
  importRaw,
  initWorkspace,
  type Preset,
  type ProjectState,
  projectFootage,
  projectPaths,
  RENDER,
  type RunnerEvent,
  readState,
  runPipeline,
  STAGES,
  updateState,
} from "@pitlane/pipeline";

const USAGE = `pitlane — línea de producción de reels

  pitlane init
  pitlane new "<título>" [--preset reel-hablado|rodada-con-musica] [--language es|en]
  pitlane import <proyecto> <archivo> [--link]
  pitlane run <proyecto> [--only <etapa>] [--from <etapa>] [--force] [--language es|en]
              [--wind off|low|high] [--music on|off|preset] [--music-balance <dB>]
    (--language, --wind, --music y --music-balance se guardan en project.yaml para las siguientes ejecuciones;
     --music: música de fondo; por defecto las rodadas llevan y los reels hablados no;
     --music-balance: dB de la música sobre el audio de la moto, p. ej. 6; "brand" vuelve al valor del Brand Kit)
  pitlane set <proyecto> [--language es|en] [--wind off|low|high] [--music on|off|preset] [--music-balance <dB>|brand]
    (guarda ajustes sin ejecutar etapas)
  pitlane status <proyecto>
  pitlane approve <proyecto>
  pitlane render <proyecto> [--force]
  pitlane clips <proyecto>       crea un proyecto por cada momento aprobado (videos largos)
  pitlane historia <proyecto> [--aplicar]
    (crea el reel historia con la historia aprobada; --aplicar la usa en este mismo video)
  pitlane open <proyecto>
  pitlane ui [--no-open]        abre el espacio de trabajo en el navegador (http://127.0.0.1:4310)

Workspace: --workspace <dir> | $PITLANE_WORKSPACE | ~/Pitlane
Etapas: ${STAGES.map((s) => s.name).join(", ")}, render`;

/** `--music-balance -4` → `--music-balance=-4`: parseArgs refuses a value that starts with a dash. */
const argv = process.argv.slice(2).reduce<string[]>((out, a) => {
  const prev = out.at(-1);
  if (prev === "--music-balance" && /^-\d/.test(a)) out[out.length - 1] = `${prev}=${a}`;
  else out.push(a);
  return out;
}, []);

const { values, positionals } = parseArgs({
  args: argv,
  allowPositionals: true,
  allowNegative: true,
  options: {
    workspace: { type: "string" },
    preset: { type: "string" },
    link: { type: "boolean" },
    aplicar: { type: "boolean" },
    only: { type: "string" },
    from: { type: "string" },
    force: { type: "boolean" },
    language: { type: "string" },
    wind: { type: "string" },
    "music-balance": { type: "string" },
    music: { type: "string" },
    open: { type: "boolean", default: true },
    help: { type: "boolean", short: "h" },
  },
});

const workspace = resolve(values.workspace ?? process.env.PITLANE_WORKSPACE ?? join(homedir(), "Pitlane"));

function projectDir(arg: string | undefined): string {
  if (!arg) throw new Error("falta <proyecto>");
  const candidates = isAbsolute(arg) ? [arg] : [join(workspace, "projects", arg), join(workspace, arg), resolve(arg)];
  const found = candidates.find((c) => existsSync(join(c, "project.yaml")));
  if (!found) throw new Error(`proyecto no encontrado: ${arg} (buscado en ${join(workspace, "projects")})`);
  // Set by the server for an agent turn: the agent may only act on the project it was opened for.
  const pinned = process.env.PITLANE_PROJECT;
  if (pinned && realpathSync(found) !== realpathSync(join(workspace, "projects", pinned)))
    throw new Error(`este agente solo puede usar el proyecto ${pinned}`);
  return found;
}

function parseLanguage(): "es" | "en" | undefined {
  const l = values.language;
  if (l === undefined) return undefined;
  if (l !== "es" && l !== "en") throw new Error(`idioma no soportado: ${l} (usa es o en)`);
  return l;
}

function parseWind(): "off" | "low" | "high" | undefined {
  const w = values.wind;
  if (w === undefined) return undefined;
  if (w !== "off" && w !== "low" && w !== "high") throw new Error(`--wind no válido: ${w} (usa off, low o high)`);
  return w;
}

/** undefined = not given, null = back to the preset's default. */
function parseMusic(): boolean | null | undefined {
  const m = values.music;
  if (m === undefined) return undefined;
  if (m === "on") return true;
  if (m === "off") return false;
  if (m === "preset") return null;
  throw new Error(`--music no válido: ${m} (usa on, off o preset)`);
}

/** undefined = not given, null = back to the brand default. */
function parseMusicBalance(): number | null | undefined {
  const b = values["music-balance"];
  if (b === undefined) return undefined;
  if (b === "brand") return null;
  const n = Number(b);
  if (b.trim() === "" || !Number.isFinite(n) || Math.abs(n) > 24)
    throw new Error(`--music-balance no válido: ${b} (dB entre -24 y 24, o "brand")`);
  return n;
}

function printEvent(e: RunnerEvent): void {
  const secs = e.durationMs !== undefined ? `${(e.durationMs / 1000).toFixed(1)}s` : "";
  if (e.type === "start") process.stdout.write(`… ${e.stage}\n`);
  if (e.type === "done") console.log(`✓ ${e.stage.padEnd(13)} ${secs}`);
  if (e.type === "skip") console.log(`↷ ${e.stage.padEnd(13)} (${e.detail ?? "sin cambios"})`);
  if (e.type === "retry") console.log(`↻ ${e.stage}: reintento (${e.detail?.split("\n")[0]})`);
  if (e.type === "warn") console.log(`⚠ ${e.stage}: ${e.detail}`);
  if (e.type === "fail") console.log(`✗ ${e.stage}: ${e.detail}`);
}

function failed(state: ProjectState): boolean {
  return Object.values(state.stages).some((s) => s.status === "failed");
}

function printStatus(state: ProjectState): void {
  console.log(`${state.title} · preset ${state.preset}`);
  for (const [name, s] of Object.entries(state.stages)) {
    console.log(
      `  ${name.padEnd(13)} ${s.status.padEnd(9)} ${s.updatedAt ?? ""}${s.error ? `  ${s.error.split("\n")[0]}` : ""}`,
    );
  }
  const r = state.review;
  console.log(
    r
      ? `  revisión     v${r.version} ${r.approved ? "aprobada" : "pendiente de aprobar"} · ${r.file}`
      : "  revisión     sin preview",
  );
}

/** Persist --language / --wind / --music / --music-balance in project.yaml (for this and later runs). */
async function saveSettings(dir: string): Promise<void> {
  const language = parseLanguage();
  const wind = parseWind();
  const musicBalanceDb = parseMusicBalance();
  const music = parseMusic();
  if (!language && !wind && musicBalanceDb === undefined && music === undefined) return;
  await updateState(dir, (st) => ({
    ...st,
    language: language ?? st.language,
    wind: wind ?? st.wind,
    musicBalanceDb: musicBalanceDb === undefined ? st.musicBalanceDb : musicBalanceDb,
    music: music === undefined ? st.music : music,
  }));
}

/** How the server (or another terminal) names this run when it finds the project busy. */
const OWNER = "la terminal (pitlane run)";

const WEB = resolve(import.meta.dirname, "../../web");

/** Newest mtime under `dir` (recursive), 0 if missing. */
function newest(dir: string): number {
  if (!existsSync(dir)) return 0;
  return readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((e) => e.isFile())
    .reduce((m, e) => Math.max(m, statSync(join(e.parentPath, e.name)).mtimeMs), 0);
}

async function ui(): Promise<number> {
  const { startServer } = await import("@pitlane/server/main");
  const { PORT } = await import("@pitlane/server/guard");
  await initWorkspace(workspace);
  const dist = join(WEB, "dist");
  try {
    await startServer(workspace, dist);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "EADDRINUSE") {
      console.error(`el puerto ${PORT} está ocupado (¿ya está abierto Pitlane?)`);
      return 1;
    }
    throw e;
  }
  // Built after listening so a second `pitlane ui` fails fast on the port instead of rebuilding first.
  if (newest(dist) < newest(join(WEB, "src"))) {
    console.log("Compilando la interfaz…");
    const b = spawnSync("pnpm", ["--filter", "@pitlane/web", "build"], {
      cwd: resolve(WEB, "../.."),
      stdio: "inherit",
    });
    if (b.status !== 0) throw new Error("no se pudo compilar la interfaz web");
  }
  const url = `http://127.0.0.1:${PORT}`;
  console.log(`Pitlane en ${url}`);
  if (values.open) execFileSync("open", [url]);
  return new Promise<number>(() => {}); // serve until Ctrl+C
}

async function main(): Promise<number> {
  const [cmd, ...args] = positionals;
  if (!cmd || values.help) {
    console.log(USAGE);
    return cmd ? 0 : 1;
  }
  switch (cmd) {
    case "init":
      await initWorkspace(workspace);
      console.log(workspace);
      return 0;
    case "new": {
      if (!args[0]) throw new Error('falta "<título>"');
      await initWorkspace(workspace);
      const preset = (values.preset ?? "reel-hablado") as Preset;
      if (preset !== "reel-hablado" && preset !== "rodada-con-musica") throw new Error(`preset desconocido: ${preset}`);
      console.log(await createProject(workspace, { title: args[0], preset, language: parseLanguage() }));
      return 0;
    }
    case "import": {
      if (!args[1]) throw new Error("falta <archivo>");
      console.log(await importRaw(projectDir(args[0]), args[1], values.link ? "link" : "copy"));
      return 0;
    }
    case "set":
      await saveSettings(projectDir(args[0]));
      return 0;
    case "run": {
      const dir = projectDir(args[0]);
      await saveSettings(dir);
      const state = await runPipeline(dir, STAGES, {
        owner: OWNER,
        only: values.only,
        from: values.from,
        force: values.force,
        onEvent: printEvent,
      });
      if (!failed(state) && state.review && !state.review.approved) {
        console.log(`\nPreview listo: ${state.review.file}\nRevisa y ejecuta: pitlane approve ${args[0]}`);
      }
      return failed(state) ? 1 : 0;
    }
    case "status":
      printStatus(await readState(projectDir(args[0])));
      return 0;
    case "approve": {
      const dir = projectDir(args[0]);
      await approve(dir);
      console.log(`Aprobado. Ejecuta: pitlane render ${args[0]}`);
      return 0;
    }
    case "render": {
      const dir = projectDir(args[0]);
      const state = await runPipeline(dir, [RENDER], {
        force: values.force,
        retries: 0,
        onEvent: printEvent,
        owner: OWNER,
      });
      if (!failed(state)) console.log(`\nListo en ${projectPaths(dir).final}`);
      return failed(state) ? 1 : 0;
    }
    case "clips": {
      const { created, existing } = await createClips(workspace, projectDir(args[0]));
      for (const d of created) console.log(`✓ ${d}`);
      for (const d of existing) console.log(`↷ ${d} (ya existía)`);
      return 0;
    }
    case "historia": {
      const dir = projectDir(args[0]);
      if (values.aplicar) {
        await applyStory(dir, await projectFootage(dir));
        console.log(`Historia aplicada. Ejecuta: pitlane run ${args[0]}`);
        return 0;
      }
      const { created, existing } = await createStory(workspace, dir);
      console.log(created ? `✓ ${created}` : `↷ ${existing} (ya existía)`);
      return 0;
    }
    case "open":
      execFileSync("open", [projectPaths(projectDir(args[0])).final]);
      return 0;
    case "ui":
      return ui();
    default:
      console.error(`comando desconocido: ${cmd}\n\n${USAGE}`);
      return 1;
  }
}

main().then(
  (code) => process.exit(code),
  (e: unknown) => {
    console.error(`error: ${e instanceof Error ? e.message : String(e)}`);
    process.exit(1);
  },
);
