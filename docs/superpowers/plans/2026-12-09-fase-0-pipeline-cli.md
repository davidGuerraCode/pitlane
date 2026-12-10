# Fase 0 — Pipeline CLI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A `pitlane` CLI that takes one raw log-profile video in a project folder and produces a 1080×1920 reel in `05_final/` through the stages ingest → transcribe → cut-silences → color → captions → audio → preview → approve → render, each re-runnable on its own.

**Architecture:** pnpm monorepo. `packages/pipeline` holds the Zod stage contracts, workspace/project layout, `project.yaml` state with input hashes, the runner and every stage (pure planning functions + thin ffmpeg/worker wrappers). `packages/render` is a Remotion project that renders **only the caption layer** as a transparent ProRes 4444 overlay; one ffmpeg graph then applies cuts, LUTs, 9:16 crop, the overlay, music ducking and loudnorm in a single pass. `workers/` is a uv Python project for mlx-whisper. `apps/cli` wires it together. Stages never touch `01_raw/`; they write JSON decisions to `02_work/`, and only `preview`/`render` write media.

**Tech Stack:** Node 24 (native TS type stripping, no build step), pnpm 10, TypeScript 5 (`erasableSyntaxOnly`), Zod 4, `yaml` 2, Vitest 4, Remotion 4.0.x (`remotion`, `@remotion/bundler`, `@remotion/renderer`, `@remotion/captions`, `@remotion/fonts`), React 19, ffmpeg 9.1 / ffprobe (Homebrew), auto-editor 31.12 (uv tool), Python 3.12 via uv + `mlx-whisper`.

**Spec:** `docs/PRD.md` (sections "Línea de producción", "Estructura de carpetas", "Agente y skills", "Requisitos", "Arquitectura", "Roadmap → Fase 0").

## Global Constraints

- Coste 0 $: no paid dependency, no network at run time except first-time model download from Hugging Face (RNF4).
- Files never leave the machine (RNF5).
- `01_raw/` is read-only; no stage writes there (non-destructive editing).
- Final export: 1080×1920, H.264 (`libx264`, deterministic) + AAC, MP4 `+faststart`, integrated loudness −14 LUFS (RNF7).
- Same inputs + same preset ⇒ same video (RNF2): final encode uses `libx264`, never VideoToolbox; VideoToolbox only for proxies and previews.
- A stage failure must not lose earlier stages' outputs (RNF3).
- Spanish first (`language: es`), English supported (RNF6).
- Imports between TS files use explicit `.ts`/`.tsx` extensions (Node type stripping).
- Every stage's output file is validated with its Zod schema before it is written and after it is read.
- Phase 0 scope: **one source clip per project** (first file in `01_raw/`); reframe is a fixed center crop (subject tracking is Fase 2); highlights/graphics/qa/copy are out of scope.

## Review Focus

1. **Variable frame rate iPhone footage** — cuts must land on the same words in the output; the graph forces CFR (`fps=` before `select`) and a test asserts output duration = Σ keep ranges ± 1 frame (Task 10).
2. **Cuts at word boundaries** — no cut may fall inside a word's `[start,end]`; padding 80 ms; test in Task 6 asserts every boundary is outside all kept words.
3. **Unknown camera / missing LUT file** — ingest must still succeed with `camera: "unknown"`; color must fail with a clear message naming the missing `.cube` path rather than ffmpeg's error (Task 4, Task 7).
4. **Editing an upstream file invalidates downstream only** — changing `brand.yaml` LUT re-runs `color`, `preview`, `render` but not `transcribe`/`cut-silences` (Task 3 test with fake stages, Task 11 e2e assertion).
5. **Render without approval / approval of a stale preview** — `render` refuses unless the latest preview is approved and its input hash still matches (Task 10).

---

## File Structure

```
package.json                      pnpm workspace root, scripts: test, test:e2e, typecheck
pnpm-workspace.yaml
tsconfig.base.json
scripts/make-fixture.sh           synthetic Spanish talking-head clip (say + ffmpeg)
packages/pipeline/
  src/schemas.ts                  all Zod contracts
  src/workspace.ts                initWorkspace, createProject, importRaw, projectPaths
  src/brand.ts                    loadBrand (+ defaults written by initWorkspace)
  src/state.ts                    readState, writeState, hashInputs
  src/exec.ts                     run(), ffprobe()
  src/runner.ts                   Stage type, runPipeline()
  src/stages/ingest.ts            + detectCamera() pure
  src/stages/transcribe.ts
  src/stages/cut-silences.ts      + planCuts() pure in cuts-plan.ts
  src/stages/color.ts
  src/stages/captions.ts          + remapWords() pure in remap.ts
  src/stages/audio.ts
  src/stages/compose.ts           buildGraph() pure, preview / render stages, approve()
  src/stages/index.ts             ordered STAGES list
  src/index.ts                    public API
  test/…                          vitest, one file per src file
packages/render/
  src/index.ts                    registerRoot
  src/Root.tsx                    <Composition id="CaptionsOverlay">
  src/CaptionsOverlay.tsx
  src/render-overlay.ts           renderOverlay()
workers/
  pyproject.toml                  pitlane-workers, script pitlane-transcribe
  src/pitlane_workers/transcribe.py
  tests/test_transcribe.py
apps/cli/src/main.ts              `pitlane` command (node:util parseArgs)
skills/<stage>/SKILL.md           ingest, transcribe, cut-silences, color, captions, audio, render
```

---

### Task 1: Monorepo scaffold + stage contracts

**Files:**
- Create: `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `packages/pipeline/package.json`, `packages/pipeline/tsconfig.json`, `packages/pipeline/src/schemas.ts`, `packages/pipeline/src/index.ts`
- Test: `packages/pipeline/test/schemas.test.ts`

**Interfaces:**
- Produces (all exported from `schemas.ts` as Zod schema `XSchema` + inferred type `X`):
  - `Media { source: string; proxy: string; audioWav: string; thumbnail: string; camera: "iphone15pro-applelog" | "dji-action4-dlogm" | "unknown"; width: number; height: number; fps: number; vfr: boolean; durationSec: number; videoCodec: string }`
  - `Word { text: string; start: number; end: number; probability: number }`, `Transcript { language: "es" | "en"; model: string; words: Word[] }`
  - `Range { start: number; end: number }`, `Cuts { keep: Range[]; removed: { range: Range; reason: "silence" | "filler" | "retake" }[]; outputDurationSec: number }`
  - `Grade { camera: Media["camera"]; technicalLut: string | null; creativeLut: string | null }`
  - `CaptionStyle { fontFamily: string; fontFile: string; fontSize: number; color: string; highlightColor: string; strokeColor: string; strokeWidth: number; bottomOffset: number; combineWithinMs: number }`
  - `Captions { style: CaptionStyle; captions: { text: string; startMs: number; endMs: number; timestampMs: number; confidence: number; highlight: boolean }[] }` (caption fields match `@remotion/captions` `Caption`)
  - `AudioPlan { music: { file: string; gainDb: number } | null; duck: { threshold: number; ratio: number; attackMs: number; releaseMs: number }; targetLufs: number; truePeakDb: number }`
  - `StageStatus = "pending" | "running" | "done" | "approved" | "failed"`, `ProjectState { title: string; preset: string; createdAt: string; stages: Record<string, { status: StageStatus; inputHash: string | null; outputs: string[]; updatedAt: string | null; error: string | null; attempts: number }>; review: { version: number; file: string; inputHash: string; approved: boolean } | null }`
  - `Brand { name: string; vocabulary: string[]; fillers: string[]; captionStyle: string; creativeLut: string | null; cameras: { id: Media["camera"]; match: Record<string, string>; technicalLut: string }[]; music: { default: string | null; gainDb: number }; loudness: { targetLufs: number; truePeakDb: number } }`

- [ ] **Step 1: Scaffold** root `package.json` (`"type": "module"`, `"packageManager": "pnpm@10.27.0"`, scripts `test: vitest run`, `test:e2e: vitest run --project e2e`, `typecheck: tsc -b`), `pnpm-workspace.yaml` (`packages/*`, `apps/*`), `tsconfig.base.json` (`strict`, `module: nodenext`, `allowImportingTsExtensions`, `erasableSyntaxOnly`, `noEmit`, `jsx: react-jsx`). `pnpm add -w -D typescript vitest @types/node`; in pipeline `pnpm add zod yaml`. Package `exports` points at `./src/index.ts`.
- [ ] **Step 2: Write failing tests** in `schemas.test.ts`:
  - `CutsSchema` rejects a range with `end <= start`.
  - `CutsSchema` rejects overlapping or unsorted `keep` ranges.
  - `TranscriptSchema` parses `{language:"es", model:"x", words:[{text:"hola",start:0,end:0.4,probability:0.9}]}`.
  - `AudioPlanSchema` default `targetLufs` is `-14` and `truePeakDb` is `-1.5` when omitted.
- [ ] **Step 3: Run** `pnpm test` — Expected: FAIL (module not found).
- [ ] **Step 4: Implement** `schemas.ts` with the types above; ordering/overlap check via `.superRefine` on `keep`.
- [ ] **Step 5: Run** `pnpm test && pnpm typecheck` — Expected: PASS.
- [ ] **Step 6: Commit** `feat(pipeline): scaffold monorepo and stage contracts`

### Task 2: Workspace, projects and Brand Kit

**Files:**
- Create: `packages/pipeline/src/workspace.ts`, `packages/pipeline/src/brand.ts`
- Test: `packages/pipeline/test/workspace.test.ts`, `packages/pipeline/test/brand.test.ts`

**Interfaces:**
- Consumes: `BrandSchema`, `ProjectStateSchema`, `CaptionStyleSchema` (Task 1).
- Produces:
  - `initWorkspace(root: string): Promise<void>` — creates `brand-kit/{luts,fonts,caption-styles,music,sfx,overlays,intro-outro}`, `projects/`, writes default `brand-kit/brand.yaml` and `brand-kit/caption-styles/default.json`; never overwrites existing files.
  - `createProject(root: string, opts: { title: string; preset?: "reel-hablado" | "rodada-con-musica"; date?: string }): Promise<string>` → project dir `projects/<YYYY-MM-DD>-<slug>` with `00_idea … 05_final, logs` and `project.yaml`.
  - `importRaw(projectDir: string, file: string, mode: "copy" | "link"): Promise<string>` → path in `01_raw/`, file mode `0o444`.
  - `projectPaths(projectDir: string): { root; raw; work; assets; review; final; logs; stateFile; workspaceRoot; brandKit }`
  - `loadBrand(workspaceRoot: string): Promise<{ brand: Brand; captionStyle: CaptionStyle; resolve(rel: string): string }>`
- Default `brand.yaml` values: `fillers: [eh, ehh, em, este, mmm, "o sea", pues]`, `captionStyle: default`, `creativeLut: null`, `cameras`: `iphone15pro-applelog` matched on `{ "com.apple.quicktime.model": "iPhone 15 Pro" }` → `luts/apple-log-to-rec709.cube`; `dji-action4-dlogm` matched on `{ "encoder": "DJI" }` → `luts/dji-action4-dlogm-to-rec709.cube`; `music: {default: null, gainDb: -18}`; `loudness: {targetLufs: -14, truePeakDb: -1.5}`.

- [ ] **Step 1: Write failing tests** (use `fs.mkdtemp`):
  - `createProject(root,{title:"Ruta Ejemplo", date:"2026-12-09"})` returns `…/projects/2026-12-09-ruta-ejemplo` and all 8 folders exist; `project.yaml` parses with every stage `pending`.
  - creating the same title twice yields `…-ruta-ejemplo-2`.
  - `importRaw(dir, file, "copy")` result has mode `0o444`; `"link"` yields a symlink.
  - `initWorkspace` twice keeps a user-edited `brand.yaml` unchanged.
  - `loadBrand` on a `brand.yaml` with `loudness.targetLufs: "loud"` throws an error whose message contains `brand.yaml`.
- [ ] **Step 2: Run** `pnpm test packages/pipeline/test/workspace.test.ts packages/pipeline/test/brand.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** the functions; slug = NFD-normalized, accents stripped, lowercase, `[^a-z0-9]+` → `-`.
- [ ] **Step 4: Run** tests — Expected: PASS.
- [ ] **Step 5: Commit** `feat(pipeline): workspace, project layout and brand kit loader`

### Task 3: State, input hashing and runner

**Files:**
- Create: `packages/pipeline/src/state.ts`, `packages/pipeline/src/exec.ts`, `packages/pipeline/src/runner.ts`
- Test: `packages/pipeline/test/runner.test.ts`, `packages/pipeline/test/state.test.ts`

**Interfaces:**
- Consumes: `projectPaths`, `loadBrand` (Task 2), `ProjectState` (Task 1).
- Produces:
  - `readState(projectDir): Promise<ProjectState>`, `writeState(projectDir, s): Promise<void>` (write to temp + rename).
  - `hashInputs(parts: (string | { file: string })[]): Promise<string>` — sha256; a `{file}` under `01_raw/` hashes `path|size|mtimeMs` (multi-GB ProRes), any other file hashes its bytes; missing file hashes as `missing:<path>`.
  - `run(cmd: string, args: string[], opts: { log: string; cwd?: string }): Promise<{ stdout: string }>` — appends command line + stderr to `log`; rejects with `ExecError` carrying last 20 stderr lines.
  - `ffprobe(file: string): Promise<unknown>` — `-print_format json -show_streams -show_format`.
  - `interface StageContext { projectDir: string; paths: ReturnType<typeof projectPaths>; brand: Awaited<ReturnType<typeof loadBrand>>; log: string; options: Record<string, string> }`
  - `interface Stage { name: string; version: number; inputs(ctx: StageContext): Promise<(string | { file: string })[]>; run(ctx: StageContext): Promise<string[]> /* output paths */ }`
  - `runPipeline(projectDir: string, stages: Stage[], opts: { only?: string; from?: string; force?: boolean; retries?: number /* default 2 */; onEvent?: (e: { stage: string; type: "skip" | "start" | "done" | "fail" | "retry"; detail?: string }) => void }): Promise<ProjectState>`
- Runner rules: for each stage in order compute `inputHash = hashInputs([stage.name, String(stage.version), ...await stage.inputs(ctx)])`; skip when status is `done`/`approved`, hash unchanged, outputs exist and not `force`; otherwise run, persisting `running` → `done` (or `failed` + `error`, then stop). Downstream staleness falls out naturally because stage inputs include upstream output files. Log file: `logs/<ISO timestamp>-<stage>.log`.

- [ ] **Step 1: Write failing tests** with three fake stages `a → b → c` where `b` reads `a`'s output file and `c` reads `b`'s:
  - first run: events `start/done` ×3; second run: `skip` ×3.
  - rewrite `a`'s output with new content, run again: `a` skipped, `b` and `c` re-run.
  - `only: "c"` runs only `c`; `from: "b"` runs `b` and `c` regardless of hash.
  - stage `b` throwing twice then succeeding with `retries: 2` ends `done` with `attempts: 3`; throwing always ends `failed`, `c` not run, `a` still `done` and its output file still exists.
  - `hashInputs` of a raw file changes when its mtime changes, and does not read its bytes (spy on `fs.createReadStream`).
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement** `state.ts`, `exec.ts` (`child_process.spawn`, no shell), `runner.ts`.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `feat(pipeline): project state, input hashing and stage runner`

### Task 4: Test fixture + ingest

**Files:**
- Create: `scripts/make-fixture.sh`, `packages/pipeline/src/stages/ingest.ts`
- Test: `packages/pipeline/test/ingest.test.ts`, `packages/pipeline/test/fixtures/ffprobe-*.json`

**Interfaces:**
- Consumes: `Stage`, `run`, `ffprobe` (Task 3).
- Produces: `detectCamera(probe: unknown, rules: Brand["cameras"]): Media["camera"]` — matches each `rules[i].match` key against `format.tags` and every `streams[].tags` (case-insensitive substring); first rule fully matched wins; else `"unknown"`. `ingestStage: Stage` writing `02_work/media.json`, `02_work/proxy.mp4`, `02_work/audio.wav`, `02_work/thumb.jpg`.

- [ ] **Step 1: Write** `scripts/make-fixture.sh <out.mp4>`: `say -v "Eddy (Español (México))"` three sentences separated by 1.5 s silence, the second sentence starting with "eh, este," and the third repeating the start of the second (a retake: "La ruta de hoy… La ruta de hoy sale desde Madrid"); video = `testsrc2=size=1920x1080:rate=30`; mux to H.264/AAC MP4. Commit the script, not the output; tests generate it into a temp dir once (`globalSetup`).
- [ ] **Step 2: Write failing tests**:
  - `detectCamera` on `fixtures/ffprobe-iphone.json` (tags `com.apple.quicktime.model: "iPhone 15 Pro"`) → `iphone15pro-applelog`; on `ffprobe-dji.json` (`encoder: "DJI AVC encoder"`) → `dji-action4-dlogm`; on `{}` → `unknown`.
  - running `ingestStage` on the fixture project: `media.json` has `camera: "unknown"`, `fps: 30`, `durationSec` within 0.1 of ffprobe's; `proxy.mp4` height 720 and constant frame rate; `audio.wav` is 16 kHz mono; `thumb.jpg` exists.
  - a file with no audio stream fails with message `ingest: source has no audio stream`.
- [ ] **Step 3: Run** — Expected: FAIL.
- [ ] **Step 4: Implement**: proxy `-vf fps=<fps>,scale=-2:720 -c:v h264_videotoolbox -b:v 4M -c:a aac`; audio `-ac 1 -ar 16000 -c:a pcm_s16le`; thumbnail at 10 % of duration; `vfr` = `r_frame_rate != avg_frame_rate`; `fps` = rounded `avg_frame_rate`.
- [ ] **Step 5: Run** — Expected: PASS.
- [ ] **Step 6: Commit** `feat(pipeline): ingest stage with camera detection and proxies`

### Task 5: Transcription worker + transcribe stage

**Files:**
- Create: `workers/pyproject.toml`, `workers/src/pitlane_workers/__init__.py`, `workers/src/pitlane_workers/transcribe.py`, `packages/pipeline/src/stages/transcribe.ts`
- Test: `workers/tests/test_transcribe.py`, `packages/pipeline/test/transcribe.test.ts`

**Interfaces:**
- Consumes: `media.json` (Task 4), `brand.vocabulary`.
- Produces: CLI `uv run --project workers pitlane-transcribe --audio <wav> --out <json> --language es --model <hf repo> [--prompt <text>]` writing `Transcript` JSON; `transcribeStage: Stage` → `02_work/transcript.json`. Model default `mlx-community/whisper-large-v3-turbo`, overridable by `PITLANE_WHISPER_MODEL` (tests use `mlx-community/whisper-base-mlx`). Vocabulary passed as `initial_prompt` = `", ".join(vocabulary)`.

- [ ] **Step 1: Write** `pyproject.toml` (`requires-python = ">=3.11"`, deps `mlx-whisper`, dev `pytest`, script `pitlane-transcribe = "pitlane_workers.transcribe:main"`), then `uv sync --project workers`.
- [ ] **Step 2: Write failing tests**:
  - Python: `to_transcript(result: dict, language, model) -> dict` flattens `segments[].words[]` into `words`, strips whitespace from `word`, drops empty words, keeps order — tested on a hand-written mlx-whisper result dict.
  - TS (fixture, base model): transcript words are sorted, `start < end`, and the joined lowercase text contains `"madrid"`.
  - vocabulary from `brand.yaml` reaches the CLI as `--prompt` (spy on `run`).
- [ ] **Step 3: Run** `uv run --project workers pytest` and `pnpm test transcribe` — Expected: FAIL.
- [ ] **Step 4: Implement** `transcribe.py` with `mlx_whisper.transcribe(audio, path_or_hf_repo=model, language=language, word_timestamps=True, initial_prompt=prompt)`; stage validates output with `TranscriptSchema`.
- [ ] **Step 5: Run** — Expected: PASS.
- [ ] **Step 6: Commit** `feat: mlx-whisper transcription worker and stage`

### Task 6: cut-silences

**Files:**
- Create: `packages/pipeline/src/stages/cuts-plan.ts`, `packages/pipeline/src/stages/cut-silences.ts`
- Test: `packages/pipeline/test/cuts-plan.test.ts`, `packages/pipeline/test/cut-silences.test.ts`

**Interfaces:**
- Consumes: `transcript.json`, `media.json`, `brand.fillers`.
- Produces: `planCuts(input: { words: Word[]; loud: Range[]; durationSec: number; fillers: string[]; padSec?: number /*0.08*/; minGapSec?: number /*0.35*/ }): Cuts` and `cutSilencesStage: Stage` → `02_work/cuts.json`. `loud` comes from auto-editor 31.12 audio analysis: `auto-editor <proxy> --edit audio:threshold=4% --export v1 -o 02_work/loudness.json`, which writes `{ "version": "1", "timebase": "30/1", "chunks": [[startFrame, endFrame, speed], …] }`; chunks with `speed === 1` are loud, `speed === 99999` are silent. Convert frames to seconds with `timebase`. Export `parseAutoEditorV1(json: unknown): Range[]`.
- Algorithm (not determined by the tests alone):
  1. Mark filler words: normalized text (lowercase, strip punctuation) ∈ `fillers`; multi-word fillers ("o sea") match consecutive words.
  2. Retakes: split words into sentences at gaps > 0.7 s; if sentence *k+1* starts with the same first 3 normalized words as sentence *k*, remove sentence *k* (reason `retake`).
  3. Keep ranges = each remaining word `[start−pad, end+pad]`, clipped to neighbours' midpoints so no padding enters a removed word, intersected with `loud` only where it does not shorten a word; merge ranges whose gap < `minGapSec`.

- [ ] **Step 1: Write failing tests** for `planCuts`:
  - words `hola(0–0.4) eh(1.0–1.2) amigos(2.5–3.0)` → `keep` = `[{start:0,end:0.48},{start:2.42,end:3.0}]` (padding clipped at 0 and at `durationSec: 3.0`); `removed` contains `filler` and `silence`.
  - multi-word filler `o sea` removed, `osea` alone kept.
  - retake: `la ruta de hoy` (0–1.0) gap 1.0 s `la ruta de hoy sale desde madrid` (2.0–4.0) → first sentence removed with reason `retake`.
  - property: for random word lists, no keep boundary lies strictly inside a kept word, and keeps are sorted and non-overlapping.
  - `outputDurationSec` equals the sum of keep lengths.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement** `planCuts`, `parseAutoEditorV1` (test: `{timebase:"30/1",chunks:[[0,27,1],[27,73,99999],[73,132,1]]}` → `[{start:0,end:0.9},{start:2.4333,end:4.4}]` to 3 decimals), then the stage.
- [ ] **Step 4: Run** unit + fixture test (fixture: `cuts.json` removes the "eh, este" filler and the first "La ruta de hoy"; `outputDurationSec` < source duration − 3 s).
- [ ] **Step 5: Commit** `feat(pipeline): cut-silences stage with filler and retake rules`

### Task 7: color

**Files:**
- Create: `packages/pipeline/src/stages/color.ts`
- Test: `packages/pipeline/test/color.test.ts`, `packages/pipeline/test/fixtures/identity.cube`, `packages/pipeline/test/fixtures/warm.cube`

**Interfaces:**
- Consumes: `media.json`, `brand.cameras[].technicalLut`, `brand.creativeLut`.
- Produces: `colorStage: Stage` → `02_work/grade.json` + `02_work/grade-compare.jpg` (thumbnail frame, left half original, right half graded, 1080 px wide). Exports `lutFilter(grade: Grade): string` → `""` or `lut3d=file='<abs>':interp=tetrahedral[,lut3d=…]` (technical first, then creative); used again in Task 10.

- [ ] **Step 1: Write failing tests**:
  - camera `unknown` + no creative LUT → `grade.json` both `null`, `lutFilter` returns `""`.
  - creative LUT `warm.cube` set → `lutFilter` contains exactly one `lut3d`, path absolute.
  - camera `dji-action4-dlogm` whose `.cube` file is missing → stage fails with `color: LUT not found: <abs path>` (message includes the path).
  - changing `creativeLut` in `brand.yaml` changes `colorStage.inputs` hash.
  - `grade-compare.jpg` exists and is 1080 px wide.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement**; LUT paths go into `inputs()` as `{file}` so editing a `.cube` invalidates color.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `feat(pipeline): color stage with technical + creative LUT chain`

### Task 8: captions

**Files:**
- Create: `packages/pipeline/src/stages/remap.ts`, `packages/pipeline/src/stages/captions.ts`
- Test: `packages/pipeline/test/remap.test.ts`, `packages/pipeline/test/captions.test.ts`

**Interfaces:**
- Consumes: `transcript.json`, `cuts.json`, caption style JSON from `brand-kit/caption-styles/<brand.captionStyle>.json`, `brand.vocabulary`.
- Produces: `remapWords(words: Word[], keep: Range[]): Word[]` (source time → output time; words not fully inside a keep range are dropped) and `captionsStage: Stage` → `02_work/captions.json`. Caption `text` has a leading space except the first (Remotion `createTikTokStyleCaptions` convention); `highlight` true when the normalized word is in `vocabulary`.

- [ ] **Step 1: Write failing tests**:
  - keep `[{0,1},{3,4}]`, word at 3.2–3.5 → output 1.2–1.5.
  - word straddling 0.9–1.1 dropped.
  - `vocabulary: ["Madrid"]` → caption `" madrid,"` … with `highlight: true` (match ignores case and punctuation).
  - every caption `endMs <= cuts.outputDurationSec*1000`.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement**.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `feat(pipeline): captions stage remapped to cut timeline`

### Task 9: audio plan

**Files:**
- Create: `packages/pipeline/src/stages/audio.ts`
- Test: `packages/pipeline/test/audio.test.ts`

**Interfaces:**
- Consumes: `project.yaml` `preset`, `brand.music`, `brand.loudness`.
- Produces: `audioStage: Stage` → `02_work/audio.json` (`AudioPlan`); `audioFilter(plan: AudioPlan, musicInputIndex: number | null): string` — filter_complex fragment reading `[va]` (cut voice) and producing `[aout]`. With music: `[m]volume=<gainDb>dB,aloop=-1:size=2e9,atrim=duration=<out>` → `sidechaincompress=threshold=0.05:ratio=8:attack=20:release=300` keyed by voice → `amix=inputs=2:duration=first` → `loudnorm=I=-14:TP=-1.5:LRA=11`. Without music: `[va]loudnorm=…[aout]`.
- Preset rule: `reel-hablado` → music only if `brand.music.default` set; `rodada-con-musica` → music required, stage fails `audio: preset rodada-con-musica needs brand.music.default` if unset.

- [ ] **Step 1: Write failing tests** for both presets, the failure message, and that `audioFilter` with music contains `sidechaincompress` and `loudnorm=I=-14`.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement**.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `feat(pipeline): audio plan with ducking and loudness target`

### Task 10: Caption overlay (Remotion) + compose / preview / approve / render

**Files:**
- Create: `packages/render/package.json`, `packages/render/src/index.ts`, `packages/render/src/Root.tsx`, `packages/render/src/CaptionsOverlay.tsx`, `packages/render/src/render-overlay.ts`, `packages/pipeline/src/stages/compose.ts`, `packages/pipeline/src/stages/index.ts`
- Test: `packages/pipeline/test/compose.test.ts`, `packages/render/test/render-overlay.test.ts`

**Interfaces:**
- Consumes: `Captions`, `Cuts`, `Grade` + `lutFilter`, `AudioPlan` + `audioFilter`, `Media`.
- Produces:
  - `renderOverlay(opts: { captions: Captions; durationSec: number; width: number; height: number; fps: number; out: string }): Promise<void>` — `bundle()` once per process (cached), font file copied into a temp `publicDir` and loaded with `@remotion/fonts` `loadFont`; `renderMedia` with `codec: "prores"`, `proResProfile: "4444"`, `pixelFormat: "yuva444p10le"`, `imageFormat: "png"`. Pages built with `createTikTokStyleCaptions({ combineTokensWithinMilliseconds: style.combineWithinMs })`; active word in `highlightColor`, `highlight` words always `highlightColor`.
  - `buildGraph(opts: { media: Media; cuts: Cuts; grade: Grade; audio: AudioPlan; quality: "preview" | "final"; overlay: string; music: string | null }): { args: string[]; filterScript: string }` — inputs: `0` source, `1` overlay, `2` music (optional). Video: `[0:v]fps=<fps>,select='between(t,a,b)+…',setpts=N/FRAME_RATE/TB,<lutFilter>,scale=-2:1920,crop=1080:1920[v0];[v0][1:v]overlay=format=auto[vout]` (preview appends `scale=540:960`). Audio: `[0:a]aselect='…',asetpts=N/SR/TB[va]` + `audioFilter`. Final: `-c:v libx264 -preset medium -crf 18 -pix_fmt yuv420p -c:a aac -b:a 192k -ar 48000 -movflags +faststart`; preview: `-c:v h264_videotoolbox -b:v 3M`. Filter passed via `-filter_complex_script`.
  - `previewStage: Stage` → `04_review/v<N>.mp4` and sets `state.review = { version: N, file, inputHash, approved: false }`.
  - `approve(projectDir): Promise<void>` — sets `review.approved = true`; throws `approve: no preview to approve` if none.
  - `renderStage: Stage` → `05_final/<slug>.mp4` + `05_final/<slug>.jpg`; throws `render: latest preview not approved` when `review` is null/unapproved, and `render: preview is stale, run preview again` when preview's `inputHash` ≠ current hash of the preview stage inputs.
  - `STAGES: Stage[] = [ingest, transcribe, cutSilences, color, captions, audio, preview]` (render is run explicitly).

- [ ] **Step 1: Write failing tests**:
  - `buildGraph` with keep `[{0,1},{2,3}]` → filter contains `between(t,0,1)+between(t,2,3)` in both `select` and `aselect`; `final` args contain `libx264` and `+faststart`; `preview` args contain `h264_videotoolbox` and `540:960`.
  - `renderOverlay` on 2 captions, 2 s, 1080×1920 → ffprobe shows `prores`, `pix_fmt` with alpha (`yuva444p10le`/`yuva444p12le`), duration 2 s ± 1 frame.
  - `render` before `approve` throws `render: latest preview not approved`; after `approve` and then editing `brand.yaml` creative LUT throws `…stale…`.
  - fixture end-to-end through `preview`: `04_review/v1.mp4` exists, 540×960, duration = `cuts.outputDurationSec` ± 1/30 s (VFR/CFR guard).
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement** Remotion package (`pnpm add remotion @remotion/bundler @remotion/renderer @remotion/captions @remotion/fonts react react-dom`, versions pinned to the same `4.0.x`), then `compose.ts`. Overlay output goes to `02_work/captions-overlay.mov` and is reused by preview and render when captions/cuts are unchanged (hash its inputs).
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `feat: caption overlay render and ffmpeg compose for preview and final`

### Task 11: CLI + end-to-end acceptance

**Files:**
- Create: `apps/cli/package.json` (`bin: { pitlane: "./src/main.ts" }`, shebang `#!/usr/bin/env node`), `apps/cli/src/main.ts`, `vitest.config.ts` (projects `unit`, `e2e`)
- Test: `apps/cli/test/e2e.test.ts`

**Interfaces:**
- Consumes: everything above via `@pitlane/pipeline` public API.
- Produces commands (workspace = `--workspace` | `$PITLANE_WORKSPACE` | `~/Pitlane`):
  - `pitlane init` · `pitlane new "<title>" [--preset reel-hablado|rodada-con-musica]` · `pitlane import <project> <file> [--link]`
  - `pitlane run <project> [--only <stage>] [--from <stage>] [--force]` — prints one line per runner event: `✓ transcribe  12.4s`, `↷ ingest (sin cambios)`, `✗ color: <error>`.
  - `pitlane status <project>` — table of stage, status, updatedAt; plus review version/approved.
  - `pitlane approve <project>` · `pitlane render <project>` · `pitlane open <project>` (`open <05_final>`).
  - `<project>` accepts the folder name or an absolute path. Exit code 1 with the error message on failure.

- [ ] **Step 1: Write failing e2e test** (temp workspace, fixture, `PITLANE_WHISPER_MODEL=mlx-community/whisper-base-mlx`): `init` → `new "Ruta Ejemplo"` → `import` → `run` → `approve` → `render`; then assert on `05_final/ruta-ejemplo.mp4` via ffprobe/ffmpeg:
  - 1080×1920, `h264`, `aac`, `moov` atom before `mdat` (faststart).
  - integrated loudness from `ffmpeg -af ebur128=framelog=quiet -f null -` within −14 ± 1.0 LUFS.
  - second `run` prints `↷` for every stage; after replacing `brand-kit/luts` creative LUT and setting it in `brand.yaml`, `run` re-runs only `color` and `preview` (and `transcribe` stays `↷`).
  - rendering twice produces byte-identical MP4s (RNF2).
- [ ] **Step 2: Run** `pnpm test:e2e` — Expected: FAIL.
- [ ] **Step 3: Implement** `main.ts` with `node:util` `parseArgs`.
- [ ] **Step 4: Run** `pnpm test && pnpm test:e2e` — Expected: PASS. Also time `run` on the fixture and record it in the commit message body.
- [ ] **Step 5: Commit** `feat(cli): pitlane command and end-to-end acceptance test`

### Task 12: Agent skills

**Files:**
- Create: `skills/{ingest,transcribe,cut-silences,color,captions,audio,render}/SKILL.md`, `CLAUDE.md` (repo: how to run tests, stage contract rules)

**Interfaces:**
- Consumes: CLI commands (Task 11), schemas (Task 1).
- Produces: one `SKILL.md` per stage with frontmatter `name`, `description` (when the agent should use it, in English, mention Spanish trigger phrases e.g. "la música más baja" → audio), and body: what it reads, what it writes (schema name + path), the exact CLI to re-run it (`pitlane run <p> --only <stage>`), and which JSON fields the agent may edit by hand (e.g. `audio.json music.gainDb`, `captions.json captions[i].text`) followed by which downstream stages then need re-running.

- [ ] **Step 1: Write** the seven files and `CLAUDE.md`.
- [ ] **Step 2: Verify** each frontmatter parses (`pnpm dlx yaml-lint` or a 5-line vitest reading `skills/*/SKILL.md`) and every CLI command in them matches `main.ts`'s commands.
- [ ] **Step 3: Commit** `docs: agent skills for each pipeline stage`

---

## Phase 0 exit criterion (from PRD)

Run the CLI on **one real raw clip from the user's iPhone 15 Pro or Action 4** (not only the fixture) with the official Apple Log / DJI D-Log M LUTs placed in `brand-kit/luts/`; the result in `05_final/` must be acceptable without opening an editor. The user must supply the clip and download the two LUTs (license terms forbid redistributing them in the repo). Calibrate `brand.yaml` camera `match` rules against that clip's real ffprobe tags.
