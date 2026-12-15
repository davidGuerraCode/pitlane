# Fase 1 — Workspace local + agente Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A web app on localhost where the user opens a project, edits the transcript (deleting text cuts video), adjusts captions/audio/LUT, chats with a Claude Code agent that changes decisions, and every change re-runs only the affected stages.

**Architecture:** Two new apps on top of the existing `packages/pipeline`.
- `apps/server` is a Hono server bound to `127.0.0.1`. It owns a per-project job queue around `runPipeline`, streams runner and agent events over SSE, and spawns `claude -p` (the user's own Claude Code login) as the agent.
- `apps/web` is a Vite + React SPA in the chosen layout: transcript editor in the center, a 9:16 live preview (Remotion Player over the proxy) on the left, the Brand Kit panel on the right, the stage rail on top, and the agent drawer on ⌘K.
- User and agent changes land in one new file, `02_work/edits.json`. It is an input of `cut-silences` and `captions`, so manual edits survive re-runs and the runner's input hashing decides what re-runs.
- Decision snapshots under `02_work/history/` back the agent's Aprobar/Deshacer cards and "volver a vN" (RF7).

**Tech Stack:** existing (Node 24 type stripping, pnpm, TS strict, Zod 4, Vitest 4, Biome, Remotion 4.0.549) plus Hono 4 + `@hono/node-server`, Vite 7 + `@vitejs/plugin-react`, React 19, Tailwind CSS 4 (`@tailwindcss/vite`) + DaisyUI 5 (theme `luxury`, as in the mockup), `@remotion/player` 4.0.549, `@testing-library/react` + `jsdom` for component tests, Claude Code CLI ≥ 2.1 (`claude -p --output-format stream-json`).

**Spec:**
- `docs/PRD.md`: "Agente y skills", RF3–RF10, "Arquitectura", "Roadmap → Fase 1".
- UI direction chosen 2026-12-09 in `.lavish/ui-options.html`: option C plus A's stage rail, B's cards and magic chips, and A's LUT compare.
- Fase 0.5 decisions (2026-12-14): rides skip transcript/cuts/captions; wind `low` by default; music balance per project with a brand default.

## Deliberate deviations from the PRD

- No SQLite/Drizzle: `project.yaml` + `02_work/*.json` already are the source of truth, and a second store would have to be kept in sync. Revisit only if listing many projects gets slow.
- RF9's copy/hashtags file and RF8's SFX/overlays are Fase 2 (roadmap: "copy y miniatura en `05_final/`"); Fase 1's Brand Kit covers vocabulary, caption style, LUTs, music and fonts.

## Global Constraints

- Coste 0 $ (RNF4): the agent is the user's installed Claude Code CLI with their own login (PRD: "Claude Code … usando la suscripción de Claude del usuario (decidido)"). No API keys, no hosted services.
- Nothing leaves the machine (RNF5): server listens on `127.0.0.1` only; footage is never uploaded; import takes a local path.
- Non-destructive: UI and agent write only JSON decisions (`02_work/edits.json`, settings in `project.yaml`, Brand Kit files); `01_raw/` stays read-only.
- Exit criterion (PRD Fase 1): *ajustar subtítulos o cortes por chat re-ejecuta solo la etapa afectada* — proven by an automated test with a fake agent (Task 6) and once manually with real Claude Code (Task 13).
- UI copy in Spanish (RNF6); code, identifiers and commit messages in English.
- Node 24 type stripping in `apps/server` (no build step, `.ts` import extensions). `apps/web` is built by Vite; it imports pipeline **types only**, never runtime code.
- Server port `4310`; web dev server `5173` proxies `/api` and `/files` to it; production: server serves `apps/web/dist`.
- Tests that spawn ffmpeg/mlx/Remotion stay in `*.media.test.ts`; server and web tests must run on Linux CI.

## Review Focus

1. **Another website calling the local API** (DNS rebinding / CSRF from the user's browser): requests whose `Host` is not `127.0.0.1:4310`/`localhost:4310`, or a mutating request whose `Origin` is not the app's own, get 403 (Task 3 test).
2. **Path traversal on `/files`** (`../../`, absolute paths, symlinks out of the project): only files inside the project (and `brand-kit/` for the Brand Kit routes) are served; anything else is 404 (Task 3 test).
3. **Edits during a running job** (user deletes words while the agent's run is going): writes to `edits.json` are accepted, and one follow-up run is queued and coalesced, never two runs of the same project in parallel (Task 4 test).
4. **Agent writes an invalid decision file** (bad JSON or schema violation in `edits.json`): the follow-up run fails with the schema error, the card shows it with Deshacer, and Deshacer restores the snapshot and re-runs cleanly (Task 6 test).
5. **Server restarted mid-run**: a stage left `running` in `project.yaml` is marked `failed` ("interrumpido") on startup so the rail does not spin forever (Task 4 test).

---

## File Structure

```
packages/pipeline/src/
  edits.ts                 EditsSchema use: loadEdits/saveEdits, applyEditsToKeep, applyCaptionText
  history.ts               snapshot/restore/diff of decision files under 02_work/history/
  status.ts                projectStatus(): per-stage status + current (inputHash still matches)
  schemas.ts               + EditsSchema, ProjectState.agentSessionId
  stages/cut-silences.ts   applies edits; edits.json is an input
  stages/captions.ts       applies caption text overrides; edits.json is an input
  stages/compose.ts        preview stores a snapshot id per version
  workspace.ts             initWorkspace also writes agent files (CLAUDE.md, .claude/skills link)
packages/render/src/
  LivePreview.tsx          Player composition: proxy video per keep range + CaptionsOverlay
  player.ts                web entry: exports LivePreview + props type (no Node APIs)
apps/server/
  src/main.ts              start server (PITLANE_WORKSPACE, port 4310), serve web dist
  src/app.ts               createApp({ workspace, claudeBin }) → Hono app (testable)
  src/guard.ts             Host/Origin middleware, safeJoin()
  src/jobs.ts              ProjectJobs: per-project queue, coalescing, event bus
  src/agent.ts             runAgentTurn(): spawn claude -p, parse stream-json, snapshot/diff, card
  src/routes/*.ts          projects, files, run, settings, edits, agent, brand
  test/*.test.ts           Hono app.request() tests with temp workspaces + fake claude
apps/web/
  index.html, vite.config.ts, src/main.tsx, src/app.css (tailwind + daisyui luxury)
  src/api.ts               typed fetch client + useProjectEvents() SSE hook
  src/pages/Projects.tsx   list/create/import
  src/pages/Project.tsx    layout shell: rail, preview, center, brand panel, agent drawer
  src/components/StageRail.tsx, TranscriptEditor.tsx, RideTimeline.tsx, PreviewPane.tsx,
                 AgentDrawer.tsx, ResultCard.tsx, MagicChips.tsx, BrandPanel.tsx, LutCompare.tsx
  src/model/transcript.ts  pure: word states from words+cuts+edits, selection → ranges
  test/*.test.ts(x)
apps/cli/src/main.ts       + `pitlane ui` (starts server, opens browser)
skills/edits/SKILL.md      how the agent edits edits.json and captions/audio settings
```

---

### Task 1: Edits layer — manual decisions survive re-runs

**Files:**
- Create: `packages/pipeline/src/edits.ts`, `packages/pipeline/test/edits.test.ts`
- Modify: `packages/pipeline/src/schemas.ts`, `packages/pipeline/src/stages/cut-silences.ts`, `packages/pipeline/src/stages/captions.ts`, `skills/cut-silences/SKILL.md`, `skills/captions/SKILL.md`
- Create: `skills/edits/SKILL.md`

**Interfaces:**
- Produces:
  - `EditsSchema = z.object({ removed: z.array(RangeSchema).default([]), restored: z.array(RangeSchema).default([]), captionText: z.array(z.object({ startMs: z.number().int().nonnegative(), text: z.string() })).default([]) })`, `type Edits`. Times are **source** seconds, captionText keys are **output** `startMs` of a caption.
  - `editsFile(ctx): string` → `02_work/edits.json`
  - `loadEdits(ctx): Promise<Edits>` (empty edits when the file is missing)
  - `saveEdits(projectDir: string, edits: Edits): Promise<void>`
  - `applyEditsToKeep(keep: Range[], edits: Edits): Range[]`, which returns sorted, merged ranges.
  - `applyCaptionText(captions: Caption[], edits: Edits): Caption[]`

- [ ] **Step 1: Write failing tests** in `edits.test.ts`:
  - `applyEditsToKeep([{0,10}], {removed:[{2,3}], restored:[]})` → `[{0,2},{3,10}]`
  - `applyEditsToKeep([{0,2},{5,8}], {removed:[], restored:[{2,5}]})` → `[{0,8}]` (user restores an auto-cut retake)
  - removed wins over restored on overlap: removed `{4,6}`, restored `{3,7}` over keep `[]` → `[{3,4},{6,7}]`
  - `applyCaptionText` replaces text by `startMs`, keeps `highlight`, ignores unknown `startMs`
  - `computeInputHash(cutSilencesStage, ctx)` changes after `saveEdits` (temp project with minimal `media.json`/`transcript.json`/`loudness.json` written by the test).
- [ ] **Step 2: Run** `pnpm test packages/pipeline/test/edits.test.ts` → FAIL (module missing).
- [ ] **Step 3: Implement** `edits.ts`. Wire it in: `cut-silences` adds `{ file: editsFile(ctx) }` or `"no-edits"` to `inputs()`, and applies `applyEditsToKeep` after `planCuts`. `removed` entries go into `cuts.removed` with a new reason `"manual"`, so add `"manual"` to the reason enum. `captions` adds the same input and applies `applyCaptionText` after `buildCaptions`. Bump both stage versions.
- [ ] **Step 4: Run** `pnpm check` → PASS.
- [ ] **Step 5: Write `skills/edits/SKILL.md`.** It covers the file shape, source vs. output times, "delete words = add a `removed` range from the first word's start to the last word's end", "after editing run `pitlane run <p>`", and "never edit `cuts.json`/`captions.json` directly: they are regenerated".
- [ ] **Step 6: Commit** `feat(pipeline): edits.json layer for manual cuts and caption text`

### Task 2: History snapshots and live status

**Files:**
- Create: `packages/pipeline/src/history.ts`, `packages/pipeline/src/status.ts`, tests `history.test.ts`, `status.test.ts`
- Modify: `packages/pipeline/src/stages/compose.ts` (preview records `review.snapshot`), `schemas.ts` (`review.snapshot: z.string().nullable().default(null)`, `ProjectState.agentSessionId: z.string().nullable().default(null)`)

**Interfaces:**
- Produces:
  - `snapshot(projectDir: string, label: string): Promise<string>` copies `02_work/*.json` (decisions only, not media), `edits.json` and the settings fields of `project.yaml` (`preset, language, wind, musicBalanceDb`) to `02_work/history/<id>/`. Returns `id` (`<ISO-timestamp>-<label>`).
  - `restore(projectDir: string, id: string): Promise<void>` restores decision files, deletes those that did not exist in the snapshot, and restores the settings. It does not touch media.
  - `diff(projectDir: string, id: string): Promise<string[]>` returns the decision files that changed since the snapshot, as names like `edits.json` or `project.yaml#musicBalanceDb`.
  - `listSnapshots(projectDir: string): Promise<{ id: string; label: string }[]>`
  - `projectStatus(projectDir: string, stages: Stage[]): Promise<{ name: string; status: StageStatus; current: boolean; skipReason: string | null; error: string | null }[]>`. Here `current` means the status is `done`, `approved` or `skipped` **and** `computeInputHash` equals the stored hash. If computing the hash throws, `current` is false.

- [ ] **Step 1: Write failing tests:**
  - snapshot → edit `edits.json` and `musicBalanceDb` → `diff` lists both → `restore` → `diff` is `[]`
  - restore deletes a decision file created after the snapshot
  - `projectStatus` reports `current:false` for `captions` after the caption style JSON changes (fake stages pattern from `runner.test.ts`)
  - preview writes `review.snapshot` (media test, in `compose.media.test.ts`)
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.** `restore` must refuse ids with `/` or `..` (throw).
- [ ] **Step 4: Run** `pnpm check && pnpm test:media packages/pipeline/test/compose.media.test.ts` → PASS.
- [ ] **Step 5: Commit** `feat(pipeline): decision snapshots and live stage status`

### Task 3: Server skeleton — guarded, read-only API

**Files:**
- Create: `apps/server/package.json` (`@pitlane/server`, deps `hono`, `@hono/node-server`, `@pitlane/pipeline` workspace), `apps/server/src/{main,app,guard}.ts`, `apps/server/src/routes/{projects,files}.ts`, `apps/server/test/{guard,projects}.test.ts`
- Modify: root `vitest.config.ts` unit project includes `apps/server/test/**/*.test.ts`

**Interfaces:**
- Produces:
  - `createApp(opts: { workspace: string; claudeBin?: string; webDist?: string; stages?: Stage[] }): { app: Hono; jobs: ProjectJobs }`. `stages` defaults to `STAGES` (tests inject fakes); the `jobs` part is stubbed until Task 4.
  - `safeJoin(root: string, rel: string): Promise<string | null>` realpaths both and returns null when the result is outside `root`.
  - Routes:
    - `GET /api/projects` → `[{ id, title, preset, createdAt, thumbnail: string|null }]`
    - `POST /api/projects {title, preset, language}` → `{ id }`
    - `POST /api/projects/:id/import {path, mode:"copy"|"link"}`
    - `GET /api/projects/:id` → `{ state, status: projectStatus(...), media, transcript, cuts, captions, grade, audio, edits }`. Absent files come back as null.
    - `GET /files/:id/*` serves files inside the project with Range support, so `<video>` can seek.

- [ ] **Step 1: Write failing tests** with `app.request()` on a temp workspace:
  - `Host: evil.com` → 403. `POST` with `Origin: http://evil.com` → 403. `Host: 127.0.0.1:4310` with no Origin → 200.
  - `/files/<id>/../../brand-kit/brand.yaml` → 404. `/files/<id>/02_work/edits.json` → 200. A symlink in the project pointing outside → 404.
  - create project → appears in list. `GET` an unknown id → 404.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.** The Host/Origin guard is a middleware applied to everything. Allowed origins are `http://127.0.0.1:4310`, `http://localhost:4310` and the Vite dev server `http://localhost:5173`. `main.ts` calls `serve({ fetch: app.fetch, hostname: "127.0.0.1", port: 4310 })`.
- [ ] **Step 4: Run** `pnpm check` → PASS.
- [ ] **Step 5: Commit** `feat(server): local API with host/origin guard and project files`

### Task 4: Job queue, SSE events, settings and edits endpoints

**Files:**
- Create: `apps/server/src/jobs.ts`, `apps/server/src/routes/run.ts`, `apps/server/test/jobs.test.ts`
- Modify: `apps/server/src/app.ts`

**Interfaces:**
- Consumes: `runPipeline`, `STAGES`, `RENDER`, `approve` (pipeline); `saveEdits` (Task 1); `projectStatus` (Task 2)
- Produces:
  - `class ProjectJobs { enqueue(projectId: string, req: RunRequest): Promise<void>; events(projectId): EventEmitter; busy(projectId): boolean }`, with `RunRequest = { only?: string; from?: string; force?: boolean; render?: boolean }`. At most one running job per project. While one is running, extra requests coalesce into a single pending job: the latest request wins, and `from` becomes the earliest of the requested stages.
  - SSE `GET /api/projects/:id/events` sends `event: runner` (RunnerEvent JSON), `event: job` (`{state:"queued"|"running"|"idle"}`), `event: agent` (Task 6).
  - `POST /api/projects/:id/run`, `POST …/approve`, `POST …/render` (enqueues `{render:true}`), `POST …/open` (runs `open <dir>`, macOS).
  - `PATCH /api/projects/:id/settings {preset?, language?, wind?, musicBalanceDb?}` validates with `ProjectStateSchema.pick(...)`, writes the state, then enqueues a run. `PUT /api/projects/:id/edits` validates with `EditsSchema`, saves, then enqueues a run.
  - On `createApp`, every project with a stage `running` gets it set to `failed` with error `"interrumpido: el servidor se reinició"`.

- [ ] **Step 1: Write failing tests** using fake stages (inject `stages` through `createApp({..., stages})` for tests):
  - two `enqueue` calls while the first runs → exactly 2 executions, never concurrent; 3 calls while running → still 2 executions
  - `PUT edits` with `removed:[{start:5,end:2}]` → 400 with the Zod message
  - a stale `running` stage becomes `failed` with the "interrumpido" message after `createApp`
  - the SSE stream emits `runner` events of a run (read 3 events from `app.request` body stream)
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** `pnpm check` → PASS.
- [ ] **Step 5: Commit** `feat(server): per-project job queue, SSE events, settings and edits API`

### Task 5: Workspace agent context

**Files:**
- Modify: `packages/pipeline/src/workspace.ts` (`initWorkspace`), `packages/pipeline/test/workspace.test.ts`
- Create: `packages/pipeline/src/agent-context.md` (template copied to `<workspace>/CLAUDE.md`)

**Interfaces:**
- Produces: `initWorkspace(root, { skillsDir?: string })` writes `<root>/CLAUDE.md` if it is missing and makes `<root>/.claude/skills` a symlink to the repo's `skills/` (`skillsDir`, which defaults to `resolve(import.meta.dirname, "../../../skills")`). It is idempotent, and an existing user CLAUDE.md is never overwritten.
  - CLAUDE.md content, in Spanish and short:
    - the workspace layout;
    - "trabaja solo sobre el proyecto indicado";
    - change decisions only via `02_work/edits.json`, `project.yaml` settings and `brand-kit/`;
    - never touch `01_raw/`;
    - after changes run `pitlane run <proyecto>`;
    - explain the change in one or two sentences.

- [ ] **Step 1: Failing test:** after `initWorkspace` → `CLAUDE.md` exists, `.claude/skills/edits/SKILL.md` resolves, and a second call keeps a user-modified CLAUDE.md intact.
- [ ] **Step 2–4:** run → FAIL, implement, `pnpm check` → PASS.
- [ ] **Step 5: Commit** `feat(workspace): agent CLAUDE.md and skills link in the workspace`

### Task 6: Agent bridge with result cards (exit criterion)

**Files:**
- Create: `apps/server/src/agent.ts`, `apps/server/src/routes/agent.ts`, `apps/server/test/agent.test.ts`, `apps/server/test/fake-claude.mjs`
- Modify: `apps/server/src/app.ts`

**Interfaces:**
- Consumes: `snapshot`/`diff`/`restore` (Task 2), `ProjectJobs.enqueue` (Task 4), `ProjectState.agentSessionId`
- Produces:
  - `POST /api/projects/:id/agent {message}` → 202. It streams `event: agent` items: `{type:"text", text}`, `{type:"tool", name, input}`, `{type:"card", card: ResultCard}` and `{type:"error", message}`.
  - `type ResultCard = { id: string; snapshotId: string; summary: string; changed: string[]; run: "ok" | "failed"; error: string | null }`
  - `POST /api/projects/:id/cards/:cardId/undo` → `restore(snapshotId)` + enqueue run. `POST …/approve-card` → mark kept (cards stored in `02_work/agent-cards.json`).
  - Turn algorithm:
    1. `snapshotId = snapshot(dir, "agent")`.
    2. Spawn `claudeBin` (default `claude`, override `PITLANE_CLAUDE_BIN`) with args `-p <prompt> --output-format stream-json --verbose --permission-mode acceptEdits --allowedTools "Read,Edit,Write,Glob,Grep,Bash(pitlane run:*),Bash(pitlane status:*)"`, plus `--resume <agentSessionId>` when it is set. Run it with `cwd = workspace` and `PATH` prefixed with a shim dir whose `pitlane` runs `node apps/cli/src/main.ts`.
    3. The prompt is `Proyecto: projects/<id>\n<message>`.
    4. Parse each stdout line as JSON. Forward assistant text and tool_use blocks, and store `session_id` from the `system`/`result` message into `agentSessionId`.
    5. On exit, `changed = diff(snapshotId)`. If `changed` is non-empty, `await jobs.enqueue(id, {})` and set `run` from the resulting state.
    6. Emit the card, with `summary` set to the final `result` text.
  - The agent may itself call `pitlane run`. The server's run afterwards is then a no-op (input hashes match), which is fine.

- [ ] **Step 1: Write `fake-claude.mjs`.** It reads `FAKE_CLAUDE_SCRIPT` (JSON: list of `{writeFile, content}` and the text to print), applies the writes relative to cwd, and prints valid stream-json lines (`system` with `session_id`, `assistant` text, `result`).
- [ ] **Step 2: Write failing tests:**
  - **Exit criterion:** fixture-free temp project with precomputed `media.json`, `transcript.json`, `loudness.json` and real pipeline stages except ingest/transcribe/preview, which are faked by injecting `stages`. The fake agent writes `edits.json` with a `removed` range. The card lists `edits.json`, and the runner events show exactly `cut-silences`, `captions` and `preview` started, while `color`/`audio` were skipped as up to date.
  - The fake agent writes `{ "removed": [{"start": 5, "end": 2}] }`. The card has `run:"failed"` with the Zod error. `undo` restores and the next run is ok.
  - The second turn passes `--resume <session_id>` from the first turn (the fake records its argv).
  - When the claude binary is missing, the `agent` event is `{type:"error", message:"No encuentro Claude Code (claude). Instálalo e inicia sesión."}`.
- [ ] **Step 3: Run** → FAIL. **Step 4: Implement.** **Step 5: Run** `pnpm check` → PASS.
- [ ] **Step 6: Commit** `feat(server): Claude Code agent bridge with result cards and undo`

### Task 7: Web app shell, projects page and stage rail

**Files:**
- Create: `apps/web/{package.json,index.html,vite.config.ts,tsconfig.json}`, `apps/web/src/{main.tsx,app.css,api.ts}`, `src/pages/{Projects,Project}.tsx`, `src/components/StageRail.tsx`, `apps/web/test/StageRail.test.tsx`
- Modify: root `vitest.config.ts` adds a `web` project (`environment: "jsdom"`, `apps/web/test/**`); `biome.json` includes `apps/web/src`; `.github/workflows/ci.yml` node job runs `pnpm --filter @pitlane/web build`

**Interfaces:**
- Consumes: the HTTP API of Tasks 3–6 (types imported with `import type` from `@pitlane/pipeline`)
- Produces:
  - `api.ts`: `getProjects()`, `createProject()`, `importClip()`, `getProject(id)`, `run(id, req)`, `patchSettings(id, s)`, `putEdits(id, e)`, `approve(id)`, `render(id)`, `openFolder(id)`, `sendAgent(id, msg)`, `undoCard(id, cardId)`, and `useProjectEvents(id): { runner: RunnerEvent[]; job: JobState; agent: AgentEvent[] }`. The hook refetches the project on every `done`/`skip`/`fail`.
  - Routes: `/` (Projects) and `/p/:id` (Project), with no router library: a tiny `location.pathname` switch.
  - Project layout from the mockup:
    - the rail on top;
    - a three-column grid of preview (left, 9:16), work area (center) and Brand panel (right, collapsible);
    - the agent drawer on ⌘K/Ctrl+K.
    The work area shows `TranscriptEditor` for `reel-hablado` and `RideTimeline` for `rodada-con-musica`. Both are stubs until Tasks 8–9.
  - `StageRail({ status, onRun(stage) })` shows each stage as a chip.
    - `done` and current: ✓.
    - `skipped`: ↷ with `skipReason` in the title.
    - `!current`: amber "desactualizada".
    - `running`: spinner.
    - `failed`: red, with the error on hover.
    - Each chip has a "re-ejecutar" button that calls `run({only: stage})`.

- [ ] **Step 1: Failing component test:** a status with captions `current:false` renders "desactualizada" on captions only, and clicking its re-run calls `onRun("captions")`. A skipped stage shows its reason.
- [ ] **Step 2–4:** run → FAIL, implement, `pnpm check && pnpm --filter @pitlane/web build` → PASS.
- [ ] **Step 5: Commit** `feat(web): app shell, projects page and stage rail`

### Task 8: Transcript editor (RF5: borrar texto = cortar video)

**Files:**
- Create: `apps/web/src/model/transcript.ts`, `apps/web/test/transcript.test.ts`, `apps/web/src/components/TranscriptEditor.tsx`, `apps/web/test/TranscriptEditor.test.tsx`

**Interfaces:**
- Consumes: `Transcript`, `Cuts`, `Captions`, `Edits` types; `putEdits`
- Produces:
  - `wordStates(words: Word[], cuts: Cuts | null, edits: Edits): { word: Word; state: "kept" | "auto-cut" | "manual-cut" | "restored" }[]`. A word counts as `kept` when its midpoint is inside a keep range.
  - `rangeForSelection(words: Word[], from: number, to: number): Range` spans the first word's start to the last word's end, inclusive.
  - `toggleCut(edits: Edits, range: Range, currentlyKept: boolean): Edits`. Cutting a kept span adds a `removed` range. Clicking a cut span removes a matching `removed` range, or for an auto-cut adds `restored`.
  - Editor behaviour:
    - Words render as inline spans. Auto-cut words are struck through and dim, manual cuts struck through in red.
    - Select words and press Backspace/Delete to cut. Click a struck span to restore it.
    - Each caption line has an inline "editar texto" field that writes `captionText` for that caption's `startMs`.
    - Saving is debounced 600 ms, then `putEdits`. The server queues the run, and the rail shows progress.
    - `transcript.dropped` segments show as greyed chips labelled "descartado (Whisper)".

- [ ] **Step 1: Failing unit tests** for the three pure functions, including restoring an auto-cut retake (adds `restored`) and cutting words that span two keep ranges.
- [ ] **Step 2: Failing component test:** select 2 words + Delete → `putEdits` called once (fake timers, 600 ms) with the expected `removed` range.
- [ ] **Step 3–4:** implement; `pnpm check` → PASS.
- [ ] **Step 5: Commit** `feat(web): transcript editor writes cuts and caption text to edits.json`

### Task 9: Live preview, review and ride timeline

**Files:**
- Create: `packages/render/src/LivePreview.tsx`, `packages/render/src/player.ts`, `packages/render/test/live-preview.test.tsx`, `apps/web/src/components/{PreviewPane,RideTimeline,LutCompare}.tsx`
- Modify: `apps/server/src/routes/run.ts` (`POST /api/projects/:id/restore {snapshotId}` → `restore` + enqueue run); `packages/render/package.json` exports `"./player": "./src/player.ts"`; `apps/server/src/routes/files.ts` adds `GET /api/projects/:id/waveform.png`, made once with `ffmpeg showwavespic` from `audio.wav` and cached in `02_work/waveform.png`

**Interfaces:**
- Produces:
  - `LivePreview` props: `{ proxyUrl: string; keep: Range[]; fps: number; captions: Captions | null; fontDataUrl: string | null }`. It uses one `<Sequence>` per keep range with `<OffthreadVideo src={proxyUrl} trimBefore={round(start*fps)} trimAfter={round(end*fps)}>`, then `CaptionsOverlay` on top. The 1080×1920 composition has center-crop styling (`objectFit: cover`).
  - `PreviewPane` has two tabs:
    - **"En vivo":** a Player on `LivePreview`, fed from the current `cuts`/`captions`. Its footnote says "sin LUT ni mezcla final".
    - **"Preview vN":** a `<video>` of `review.file`, with the buttons "Generar preview" (`run({})`), "Aprobar" (`approve`), "Render final" (`render`), "Volver a vN", which calls `restore(review.snapshot)` through `POST /api/projects/:id/restore {snapshotId}` and then runs, and "Abrir carpeta" (`openFolder`).
  - `RideTimeline`, for rides, shows:
    - the waveform image across the full width;
    - a wind `<select>` (off/low/high);
    - a balance slider from −12 to +12 dB in steps of 1, labelled "Música ↔ Moto". It debounces 500 ms, then `patchSettings`.
  - `LutCompare` shows `grade-compare.jpg` with a draggable split. When color is skipped, it shows "sin LUT: {skipReason}".

- [ ] **Step 1: Failing test** (`live-preview.test.tsx`, jsdom): rendering `LivePreview` with keep `[{0,1},{2,3}]` at 30 fps produces 2 sequences with `from` 0 and 30 and `durationInFrames` 30. Inspect the Sequence props through a test renderer.
- [ ] **Step 2: Failing server test:** `waveform.png` route returns `image/png` and the second call doesn't spawn ffmpeg (inject the runner). Put it in `*.media.test.ts` if it really calls ffmpeg.
- [ ] **Step 3–4:** implement; `pnpm check && pnpm --filter @pitlane/web build` → PASS.
- [ ] **Step 5: Commit** `feat(web): live preview player, review actions, ride timeline and LUT compare`

### Task 10: Agent drawer, result cards and magic chips

**Files:**
- Create: `apps/web/src/components/{AgentDrawer,ResultCard,MagicChips}.tsx`, `apps/web/test/AgentDrawer.test.tsx`

**Interfaces:**
- Consumes: `sendAgent`, `undoCard`, the `agent` SSE events (Task 6)
- Produces:
  - Drawer opens with ⌘K/Ctrl+K and closes with Esc. It renders streamed text, tool calls as one-line chips (`Edit 02_work/edits.json`) and the `ResultCard`s.
  - `ResultCard` shows `summary`, the changed files as tags, and a run status. It has two buttons: "Aprobar" (`approve-card`) and "Deshacer" (`undoCard`). A failed run shows the error and highlights Deshacer.
  - `MagicChips` are canned Spanish prompts sent with `sendAgent`, defined as data in the component. The set depends on the preset:
    - **reel-hablado:** "Quita muletillas que queden", "Subtítulos más grandes", "Resalta las marcas y lugares", "Hazlo más corto (≤ 60 s)".
    - **rodada-con-musica:** "Más música", "Menos viento", "Más sonido de moto".

- [ ] **Step 1: Failing component test:** feed a scripted event sequence (text, tool, card with `run:"failed"`). The drawer shows the error and Deshacer is the primary button, and clicking it calls `undoCard` with the card id. A chip click calls `sendAgent` with its prompt.
- [ ] **Step 2–4:** implement; `pnpm check` → PASS.
- [ ] **Step 5: Commit** `feat(web): agent drawer with result cards and magic chips`

### Task 11: Brand Kit panel (RF8)

**Files:**
- Create: `apps/server/src/routes/brand.ts`, `apps/server/test/brand.test.ts`, `apps/web/src/components/BrandPanel.tsx`

**Interfaces:**
- Produces:
  - `GET /api/brand` → `{ brand, captionStyle, files: { luts: string[]; music: string[]; fonts: string[] } }`.
  - `PATCH /api/brand {vocabulary?, fillers?, creativeLut?, music?: {default?, gainDb?, balanceDb?}}` validates with `BrandSchema` and keeps the comments in `brand.yaml`, using the `yaml` Document API.
  - `PATCH /api/brand/caption-style` takes a partial `CaptionStyle`.
  - `POST /api/brand/files {kind:"lut"|"music"|"font", path}` copies a local file into the right `brand-kit/` folder. Allowed extensions: `.cube`, `.mp3/.wav/.m4a`, `.ttf/.otf/.woff2`.
  - `BrandPanel` has three sections:
    - **Vocabulario:** a tag input.
    - **Subtítulos:** size, colors and bottom offset.
    - **LUT creativo, Música por defecto, Fuentes:** a select plus "añadir desde archivo…" with a path input.
    - After a change it refetches the project, so the rail shows which stages became stale. It never runs anything automatically, because brand changes affect every project.

- [ ] **Step 1: Failing tests:**
  - `PATCH /api/brand` vocabulary round-trips, and a comment line in `brand.yaml` survives.
  - Adding a `.exe` as a LUT → 400.
  - Adding `music` copies the file into `brand-kit/music/`.
- [ ] **Step 2–4:** implement; `pnpm check` → PASS.
- [ ] **Step 5: Commit** `feat: Brand Kit API and panel`

### Task 12: `pitlane ui`

**Files:**
- Modify: `apps/cli/src/main.ts`, `apps/cli/test/run-options.test.ts` (rename to `cli.test.ts`), root `package.json` scripts `dev:web` (vite) and `ui` (`node apps/cli/src/main.ts ui`)

**Interfaces:**
- Produces: `pitlane ui [--no-open]`:
  - builds the web app if `apps/web/dist` is missing or older than `apps/web/src`;
  - starts the server;
  - prints `Pitlane en http://127.0.0.1:4310`;
  - opens the browser (`open`) unless `--no-open`.
  - If the port is in use, it exits 1 with "el puerto 4310 está ocupado (¿ya está abierto Pitlane?)".

- [ ] **Step 1: Failing test:** with the port already occupied by a dummy server → exit 1 and the message above.
- [ ] **Step 2–4:** implement; `pnpm check` → PASS.
- [ ] **Step 5: Commit** `feat(cli): pitlane ui starts the local workspace`

### Task 13: End-to-end check with the real app and real Claude Code

**Files:**
- Modify: `CLAUDE.md` (layout + commands for server/web), `docs/PRD.md` is untouched

- [ ] **Step 1:** Run `pitlane ui --no-open` and drive it with `chrome-devtools-axi`:
  1. Create a "reel-hablado" project.
  2. Import the fixture clip and run.
  3. Delete 3 words in the transcript. The rail shows only cut-silences → captions → preview re-running, and the live preview updates.
  4. Restore them.
  5. Open the agent: "Haz los subtítulos un poco más grandes". A card appears with the changed files, and only captions → preview re-run.
  6. Press Deshacer, and the previous state is back.
  7. Take screenshots of each step into `.lavish/` for the review.
- [ ] **Step 2:** In the same browser session, open `videoTest1`. The ride timeline shows the waveform. Moving the balance slider to +4 makes only audio → preview re-run.
- [ ] **Step 3:** Record the results (times, any failure) in the PR description. Fix the failures in their owning task's files with a test first.
- [ ] **Step 4: Commit** docs, then open the PR.
