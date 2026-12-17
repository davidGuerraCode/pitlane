# Pitlane

Local-first reel production pipeline. Spec: `docs/PRD.md`. Current phase plan: `docs/superpowers/plans/2026-12-15-fase-2-clips-ideas.md` (Fase 1: `2026-12-14-fase-1-workspace-ui-agent.md`, Fase 0: `2026-12-09-fase-0-pipeline-cli.md`).

## Layout

- `packages/pipeline` — Zod contracts (`src/schemas.ts`), workspace/project layout, `project.yaml` state + input hashing, runner, stages (`src/stages/*`). Fase 2: `highlights/` (signal scoring, candidates, picks), `reframe/` (face track, crop), `clips.ts` (clip and historia child projects), `story.ts`, `idea.ts`, `copy.ts` (05_final copy.md / historia.md), `thumbnail.ts`.
- `packages/render` — Remotion project; renders the transparent caption layer and the cover (`Thumbnail`).
- `workers/` — uv Python project: `pitlane-transcribe` (mlx-whisper), `pitlane-signals` (PySceneDetect scenes/motion + audio energy), `pitlane-faces` (OpenCV YuNet, model vendored in `workers/models/`).
- `apps/cli` — `pitlane` command (`node apps/cli/src/main.ts`).
- `apps/server` — Hono API on 127.0.0.1:4310 (Host/Origin guard, per-project job queue + SSE, Claude Code agent bridge with result cards, Brand Kit API); serves the built web app.
- `apps/web` — Vite + React + Tailwind/DaisyUI UI: stage rail, transcript editor, live preview (Remotion Player via `@pitlane/render/player`), ride timeline, agent drawer, Brand Kit panel; Fase 2 tabs Momentos / Historia / Idea, Encuadre slider on clips, Copy and Final panels.
- `skills/<stage>/SKILL.md` — how an agent operates each stage.

## Commands

- `pnpm check` — lint + format check (Biome), typecheck, unit tests. Run before committing.
- `pnpm format` — apply Biome formatting and safe fixes.
- `pnpm test` — unit tests (pure logic, run anywhere).
- `pnpm test:media` — `*.media.test.ts`: need macOS + ffmpeg 7.1+, auto-editor, `say`, mlx-whisper, Remotion.
- `pnpm ui` — `pitlane ui`: server + built web app at http://127.0.0.1:4310 (rebuilds the web app when stale). `pnpm dev:web` for Vite on :5173 against a running server.
- `pnpm build:web` — production build of the UI (CI runs it).
- `pnpm test:e2e` — full CLI flow on the synthetic fixture, and the Fase 2 exit flow on a generated 20-minute ride (`scripts/make-long-ride.sh`, cached via `PITLANE_FIXTURE_CACHE`) (macOS).
- `uv run --project workers ruff check workers && uv run --project workers ruff format --check workers && uv run --project workers pytest -q -m "not media" workers/tests` (`-m media`: worker tests that need ffmpeg, macOS)

CI (`.github/workflows/ci.yml`): Linux jobs run lint/typecheck/unit and the Python checks; a macOS job runs media + the CLI e2e, skipped on PRs that only touch `apps/web/`, docs or Markdown. The ~19-minute Fase 2 exit flow (`fase2.e2e.test.ts`) runs on pushes to main, weekly, on demand, or on a PR labelled `full-e2e`.
A new test that shells out to ffmpeg/say/mlx/Remotion belongs in a `*.media.test.ts` file.

## Rules

- Node 24 runs TS directly: erasable syntax only, explicit `.ts`/`.tsx` import extensions.
- Stages never write to `01_raw/`; they write JSON decisions to `02_work/`, validated with their schema on read and write. Only preview/render produce media from the source.
- A stage's `inputs()` must list every file/value it depends on — that is what makes re-runs incremental.
- A stage that does not apply (preset table in `src/presets.ts`, or nothing to do) returns a reason from `skip()`: the runner deletes its old outputs and marks it `skipped`; downstream stages must work without its JSON.
- One run per project at a time: `runPipeline` holds `<project>/.pitlane-run.lock` (`src/lock.ts`, PID-based, stale when the holder died); a second run (CLI or server) gets `ProjectBusyError`. Pass `owner` so the message names who holds it.
- Final encode uses libx264 with bitexact flags (deterministic); VideoToolbox only for proxies/previews.
- Manual edits (UI or agent) go to `02_work/edits.json`, never to stage outputs; every agent turn and preview takes a snapshot (`src/history.ts`) so Deshacer / Volver a vN can restore it.
- The agent is the user's own `claude -p`, run in the workspace with an allowlist (`allowedTools` in `apps/server/src/agent.ts`): read the project and Brand Kit, edit `edits.json`/brand files, `pitlane set|status`. Pitlane re-runs after the turn. Agent tasks (`apps/server/src/tasks.ts`: highlights, story, idea, copy) may each write only their one file and are validated after the turn. Path rules are absolute `Edit(//abs/path)`: relative rules stop matching after Claude runs `cd`.
- Zero paid dependencies; nothing leaves the machine.
