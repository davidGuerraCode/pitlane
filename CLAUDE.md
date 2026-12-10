# Pitlane

Local-first reel production pipeline. Spec: `docs/PRD.md`. Current phase plan: `docs/superpowers/plans/2026-12-09-fase-0-pipeline-cli.md`.

## Layout
- `packages/pipeline` — Zod contracts (`src/schemas.ts`), workspace/project layout, `project.yaml` state + input hashing, runner, stages (`src/stages/*`).
- `packages/render` — Remotion project; renders only the transparent caption layer.
- `workers/` — uv Python project (`pitlane-transcribe`, mlx-whisper).
- `apps/cli` — `pitlane` command (`node apps/cli/src/main.ts`).
- `skills/<stage>/SKILL.md` — how an agent operates each stage.

## Commands
- `pnpm test` — unit + fixture tests (needs ffmpeg, auto-editor, uv; first run downloads whisper-base).
- `pnpm test:e2e` — full CLI flow on the synthetic fixture.
- `pnpm typecheck`
- `uv run --project workers pytest -q workers/tests`

## Rules
- Node 24 runs TS directly: erasable syntax only, explicit `.ts`/`.tsx` import extensions.
- Stages never write to `01_raw/`; they write JSON decisions to `02_work/`, validated with their schema on read and write. Only preview/render produce media from the source.
- A stage's `inputs()` must list every file/value it depends on — that is what makes re-runs incremental.
- Final encode uses libx264 with bitexact flags (deterministic); VideoToolbox only for proxies/previews.
- Zero paid dependencies; nothing leaves the machine.
