# Fase 2 — Clips desde video largo e ideas Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** From one long video (a 20-min ride), Pitlane proposes the best moments, the user approves them, and each becomes a clip project that is reframed to 9:16, edited, approved and rendered to `05_final/` with a thumbnail and copy for Instagram Reels, TikTok and YouTube Shorts. On any project (a long ride, a reel or a clip), Claude can suggest a story: an arc across moments of the video, with on-screen texts and a voice-over script, applied to that video or turned into a new "historia" reel. An idea can also be turned into a script and a shot list before anything is filmed.

**Architecture:**
- **Highlights** run in two layers:
  - A deterministic `highlights` stage. A new Python worker reads scene changes, motion and audio energy; the stage adds speech density from the transcript, scores sliding windows and writes `candidates.json`.
  - A Claude pass then picks 3–5 of those candidates and writes a 3-second hook for each in `highlights.json`. It is the user's own `claude -p`, run as an agent "task" with write access to that one file only.
- **Clips are child projects.** "Crear clips" makes one project per approved highlight. Each links the parent's raw file and records `clip: {parentId, kind, ranges, hook, title}` in `project.yaml`. A highlight clip has one range; a story clip has one range per beat.
  - Clip-aware stages reuse the parent's ingest and transcript, so a 20-min source is never re-proxied or re-transcribed.
  - Everything else (cuts, color, captions, audio, preview, approval, render, the Fase 1 UI and agent) works per clip unchanged, because all decisions are already in source time.
- **Reframe** is a stage that writes the crop track to `reframe.json`:
  - Talking heads: a MediaPipe face track, smoothed.
  - Rides: skipped, so the crop stays centered.
  - The user's manual horizontal offset lives in `edits.json` (the one user-editable decision file, as in Fase 1).
  - The final compose and the live preview both apply the track plus the offset.
- **Story for any video ("Sugerir historia"):** available on every project — a long ride, a reel or a clip.
  - An agent task reads what the project has (transcript, signals and candidates — a clip reads its parent's — and the brief) and writes `02_work/story.json`: a title, a logline and 3–8 beats (gancho, inicio, desarrollo, clímax, cierre), each a time range of this video, with on-screen text and an optional voice-over line.
  - The user edits and approves it, then either:
    - "Aplicar a este video": `edits.json.storyRanges` = the beats' ranges, so this project's reel keeps only those parts (undoable like any edit); or
    - "Crear reel historia" (long videos, not clips): a new clip project whose ranges are the beats.
  - Render writes `05_final/historia.md`: the beats, on-screen texts and voice-over script, to record or add by hand.
- **Idea, copy and thumbnail:**
  - Idea → guion → shot list: agent tasks write `00_idea/guion.md` and `00_idea/shotlist.md` from `00_idea/brief.md`.
  - Copy: an agent task writes `02_work/copy.json`.
  - Render adds `05_final/copy.md` and a deterministic `05_final/thumbnail.jpg`: the hook frame plus the title, drawn by Remotion `renderStill`.

**Tech Stack:**
- Existing: Node 24 type stripping, pnpm, TS strict, Zod 4, Vitest 4, Biome, Hono 5, React 19 + Vite 8 + DaisyUI 5, Remotion 4.0.549, uv Python workers.
- New Python dependencies:
  - `scenedetect[opencv]` (PySceneDetect, BSD-3) for scene changes and content/motion scores.
  - `mediapipe` (Apache-2.0) for face detection; macOS arm64 wheels.
  - `numpy` for audio energy.
- New Remotion use: `@remotion/renderer` `renderStill`.

**Spec:**
- `docs/PRD.md`: "Usuarios y casos de uso" 2, 3 and 5; the skills table rows highlights, reframe and copy; RF9; "Material de motos" in the risk table; "Roadmap → Fase 2".
- Decisions taken 2026-12-15 (AskUserQuestion):
  - clips are child projects;
  - highlights = signals + the user's Claude;
  - reframe = face tracking + manual offset (rides: center + offset);
  - copy for Instagram Reels, TikTok and YouTube Shorts.

## Deliberate deviations from the PRD

- `graphics` (Remotion titles, arrows, maps) and `qa` are not in this phase; the roadmap's Fase 2 line does not list them. They get their own plan.
- `highlights` runs as a stage of the long parent project only. Clips skip it, and reframe runs per clip.
- Story beats play in video order. A flash-forward teaser (the climax shown first) is out: compose cuts with a time-select filter, which keeps source order. It needs a trim+concat compose and goes with `graphics`.
- Story on-screen texts are not drawn on the video in this phase (that is `graphics`); they go to `historia.md` and into the copy task's context.

## Global Constraints

- **Cost and privacy:** 0 $, and nothing leaves the machine (RNF4/RNF5).
  - The LLM is the user's Claude Code via `claude -p` (no API keys).
  - New Python dependencies must be free and open source and run offline.
  - The MediaPipe face model ships inside the wheel or is vendored under `workers/models/`, never downloaded at run time.
- **Non-destructive:**
  - Stages write JSON to `02_work/`. User and agent edits go to `edits.json`, `00_idea/*.md` and `02_work/copy.json` only.
  - `01_raw/` is read-only. A clip's `01_raw/` is a symlink to the parent's raw file, never a copy.
- **Exit criterion (PRD Fase 2):** *una rodada de 20 min genera 3 clips listos para publicar.*
  - "Listo para publicar" = `05_final/<clip>.mp4` (1080×1920, H.264/AAC, faststart, ≈ −14 LUFS) + `thumbnail.jpg` + `copy.md` for each clip.
  - Proved automatically on a synthetic 20-min ride with a fake Claude (Task 14), and manually on a real ride with real Claude Code (Task 15).
- **Determinism (RNF2):** same inputs → same `candidates.json`, `reframe.json`, crop and thumbnail. Only the Claude tasks are non-deterministic, and their output is validated with a Zod schema before use.
- **Copy and code language:** UI copy and generated copy/hooks/scripts in Spanish (RNF6); code, identifiers and commits in English.
- **Clip length:**
  - Defaults: 15–60 s, target 30 s.
  - Highlight candidates never overlap (≥ 5 s gap).
  - Constants live in `packages/pipeline/src/highlights/score.ts`.
- **Tests:** tests that run ffmpeg, PySceneDetect, MediaPipe or Remotion go in `*.media.test.ts` or `workers/tests/*_media.py` (marked `@pytest.mark.media`). Everything else runs on Linux CI.
- **Agent tasks:** they reuse Fase 1's sandbox flags (`--disallowedTools`, `--setting-sources project`, `--strict-mcp-config`, `PITLANE_PROJECT`), each with a task-specific `--allowedTools`.

## Review Focus

1. **A music-only ride with no transcript:** highlights must still produce candidates from scenes, motion and audio alone (transcribe is skipped for rides). Test in Task 3.
2. **Candidates at the video edges, overlapping peaks, or a source shorter than the minimum clip:** clamp to the source, keep candidates non-overlapping, and return one whole-video candidate when the source is under 15 s. Test in Task 3.
3. **Claude writes an invalid `highlights.json`** (bad JSON, ranges not taken from candidates, more than 5 picks, no hook): reject it with the Zod error on the task card and keep the previous file. "Usar los mejores sin Claude" picks the top 3 candidates deterministically. Test in Task 4.
4. **The face is lost, there are two faces, or none at all:** hold the last position for up to 1 s, then ease to the center. Never jump more than 15 % of the frame width per second. With two faces, follow the larger. Test in Task 7.
5. **The parent changes after clips exist** (its highlights re-run, or the parent raw is moved or deleted): existing clip projects keep their range and edits, and re-running "Crear clips" never duplicates a clip. A clip whose parent raw is gone fails ingest with "el video original del proyecto padre ya no está: <path>". Tests in Task 5.
6. **A story that does not fit the video:** beats overlapping, out of order, outside this project's footage (a clip's ranges, or the whole source), or a total outside 15–90 s. Reject it with a Spanish error on the card and keep the previous `story.json`. A video shorter than 15 s answers "el video es demasiado corto para una historia" without running the agent. Tests in Task 10.

---

## File Structure

```
workers/src/pitlane_workers/
  signals.py              # pitlane-signals: scenes + motion + audio energy per second → JSON (stdout)
  faces.py                # pitlane-faces: MediaPipe face boxes sampled at 5 fps → JSON (stdout)
workers/tests/
  test_signals.py, test_faces.py            # pure parts (energy, sampling, box selection)
  test_signals_media.py, test_faces_media.py

packages/pipeline/src/
  schemas.ts              # + Signals, Candidates, Highlights, FaceTrack, Reframe, Copy, ClipInfo; Edits.reframe
  highlights/score.ts     # pure: windows, scoring, non-overlap selection
  reframe/track.ts        # pure: smoothing, hold/ease, keyframe reduction, crop-x expression, source→output remap
  clips.ts                # createClips / createStory → child projects
  story.ts                # validateStory, storyMarkdown
  stages/highlights.ts    # runs pitlane-signals + score → signals.json, candidates.json
  stages/reframe.ts       # runs pitlane-faces → reframe.json (skips rides)
  stages/ingest.ts        # clip-aware (reuse parent media)
  stages/transcribe.ts    # clip-aware (slice parent transcript)
  stages/cut-silences.ts  # clip-aware (intersect with clip ranges)
  stages/compose.ts       # clip ranges as "whole"; crop track + offset; copy.md, historia.md + thumbnail on render
  thumbnail.ts            # frame pick + renderStill title card
  idea.ts                 # 00_idea read/write helpers
packages/render/src/
  Thumbnail.tsx           # Remotion still: frame + title in the brand caption style
  LivePreview.tsx         # + crop track/offset (objectPosition per frame)
skills/
  highlights/SKILL.md, reframe/SKILL.md, idea/SKILL.md, story/SKILL.md, copy/SKILL.md
apps/server/src/
  agent.ts                # + task(projectId, kind) with per-kind tools/prompts
  routes/clips.ts         # highlights actions + POST clips
  routes/idea.ts          # GET/PUT 00_idea files
  routes/copy.ts          # GET/PUT copy.json
apps/web/src/
  components/HighlightsPanel.tsx, StoryPanel.tsx, ReframeControl.tsx, IdeaPanel.tsx, CopyPanel.tsx, FinalPanel.tsx
  pages/Project.tsx       # parent vs clip vs idea-only layouts
apps/cli/src/main.ts      # + pitlane clips <proyecto>
```

---

### Task 1: Contracts for Fase 2

**Files:**
- Modify: `packages/pipeline/src/schemas.ts`, `packages/pipeline/src/stages/index.ts`, `packages/pipeline/src/presets.ts`, `packages/pipeline/src/workspace.ts` (`initialState`)
- Test: `packages/pipeline/test/schemas.fase2.test.ts`

**Interfaces:**
- Produces:
  - **Signals** `SignalsSchema = { fps: 1, durationSec, scenes: number[] /* cut times, s */, motion: number[] /* 0..1 per second */, energy: number[] /* 0..1 per second, loudness relative to the clip */ }`.
  - **Candidates** `CandidatesSchema = { candidates: { id: string /* "c1".. */, start, end, score: number /* 0..1 */, reasons: string[] }[] }`.
  - **Highlights** `HighlightsSchema = { picks: { candidateId: string, start, end, hook: string /* ≤ 90 chars, Spanish */, title: string /* ≤ 60 chars */ }[] /* 1..5 */, approved: boolean }`.
  - **Face track** `FaceTrackSchema = { fps: 5, width, height, samples: { t, boxes: { x, y, w, h, score }[] }[] }`.
  - **Reframe** `ReframeSchema = { mode: "face" | "center", keyframes: { t /* source s */, x /* crop center, 0..1 of width */ }[] }`.
  - **Copy** `CopySchema = { instagram: { caption, hashtags: string[] }, tiktok: { caption, hashtags: string[] }, youtube: { title /* ≤ 100 */, description, tags: string[] } }`.
  - **ClipInfo** `ClipInfoSchema = { parentId: string, kind: "momento" | "historia", ranges: Range[] /* sorted, non-overlapping, ≥ 1 */, hook: string, title: string }`. `ProjectState.clip: ClipInfo | null` (default null).
  - **Story** `StorySchema = { title /* ≤ 60 */, logline /* ≤ 140 */, beats: { role: "gancho" | "inicio" | "desarrollo" | "climax" | "cierre", start, end, onScreenText /* ≤ 60 */, narration: string | null }[] /* 3..8 */, approved: boolean }`.
  - **Edits:** `EditsSchema.storyRanges: Range[] | null` (default null; sorted, non-overlapping).
  - **Edits:** `EditsSchema.reframe: { offsetX: number /* −0.5..0.5 of width */ }` (default `{ offsetX: 0 }`).
  - **Stage order:** `STAGES` = ingest, transcribe, highlights, cut-silences, reframe, color, captions, audio, preview.
  - **Presets:** `presetSkip` also skips `highlights` for clip projects ("los clips no buscan momentos") and `reframe` for `rodada-con-musica` ("encuadre centrado en rodadas").

- [ ] **Step 1:** Failing tests:
  - `HighlightsSchema` rejects 6 picks and a pick with an empty hook.
  - `ClipInfoSchema` rejects unsorted or overlapping ranges; `StorySchema` rejects 2 beats.
  - `EditsSchema.parse({})` yields `reframe.offsetX === 0`.
  - `ProjectStateSchema` parses a Fase 1 `project.yaml` (no `clip` key) with `clip === null`.
  - `STAGES.map(s => s.name)` equals the order above (stub stages allowed until Tasks 3 and 8).
- [ ] **Step 2:** Run `pnpm test packages/pipeline/test/schemas.fase2.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement the schemas and the stage order. `highlightsStage` and `reframeStage` start as stubs whose `skip()` returns "pendiente de implementar" so the pipeline keeps running.
- [ ] **Step 4:** Run `pnpm check`. Expected: PASS. An existing project still runs end to end (`pnpm test:e2e` on macOS).
- [ ] **Step 5:** Commit `feat(pipeline): Fase 2 contracts (signals, highlights, story, reframe, copy, clip projects)`.

### Task 2: `pitlane-signals` worker

**Files:**
- Create: `workers/src/pitlane_workers/signals.py`, `workers/tests/test_signals.py`, `workers/tests/test_signals_media.py`
- Modify: `workers/pyproject.toml` (deps `scenedetect[opencv]`, `numpy`; script `pitlane-signals`; pytest marker `media`)

**Interfaces:**
- Produces: `pitlane-signals --video <proxy.mp4> --audio <audio.wav>` prints JSON matching `SignalsSchema` to stdout.
  - Scenes: PySceneDetect `ContentDetector` (threshold 27) on the proxy.
  - Motion: the per-second mean of the detector's `content_val`, normalized to 0..1 by the clip's 95th percentile.
  - Energy: per-second RMS of the wav, in dB, mapped −60..0 → 0..1, then divided by the clip's 95th percentile and clipped to 1.

- [ ] **Step 1:** Failing pure tests:
  - `per_second_energy` on a synthetic signal with 2 s silence + 2 s 0 dBFS gives `[0, 0, 1, 1]`.
  - `normalize_p95` leaves no value > 1 and keeps 0 at 0.
  - `per_second_mean` of frame values at 30 fps groups them by second.
- [ ] **Step 2:** Failing media test (`@pytest.mark.media`): on the fixture clip (testsrc2 + speech), the output parses, `len(energy) == ceil(duration)`, and silent seconds score lower than spoken ones.
- [ ] **Step 3:** Implement. The audio is read with the standard `wave` module plus numpy. The CLI writes nothing but JSON to stdout and logs to stderr.
- [ ] **Step 4:** Run `uv run --project workers pytest -q workers/tests -m "not media"` (CI) and `-m media` (macOS). Expected: PASS. Ruff clean.
- [ ] **Step 5:** Commit `feat(workers): pitlane-signals (scenes, motion, audio energy per second)`.

### Task 3: `highlights` stage and deterministic scoring

**Files:**
- Create: `packages/pipeline/src/highlights/score.ts`, `packages/pipeline/src/stages/highlights.ts`, `packages/pipeline/test/highlights-score.test.ts`, `packages/pipeline/test/highlights.media.test.ts`

**Interfaces:**
- Consumes: `SignalsSchema`; `transcript.json` (optional: rides skip transcribe).
- Produces:
  - `speechDensity(words: Word[], durationSec: number): number[]`: per-second words, normalized to 0..1.
  - `scoreSeconds(signals: Signals, speech: number[] | null, preset: Preset): number[]`. Weights:
    - rodada-con-musica: energy 0.4, motion 0.4, scene 0.2.
    - reel-hablado: speech 0.5, energy 0.3, scene 0.2.
    - "scene" is 1 within ±2 s of a cut.
  - `pickCandidates(perSecond: number[], opts = { minSec: 15, maxSec: 60, targetSec: 30, gapSec: 5, count: 8 }): Candidate[]`:
    - Windows grow from each local peak toward `targetSec` while the mean score stays ≥ 60 % of the peak, bounded by `minSec`/`maxSec`.
    - Windows snap to the nearest scene cut within 2 s.
    - The best windows are kept greedily with no overlap and a `gapSec` gap.
    - Ids are `c1..cN` by start time; `reasons` are Spanish labels ("motor fuerte", "mucho movimiento", "cambio de escena", "habla").
  - `highlightsStage`:
    - Inputs: proxy and wav hashes, transcript (or "sin transcript"), preset, version.
    - Outputs: `signals.json` and `candidates.json`.
    - Skips clip projects.

- [ ] **Step 1:** Failing pure tests:
  - **Peaks:** synthetic per-second scores with three plateaus (60–90 s, 400–430 s, 900–940 s) over a 1200 s ride → the top 3 candidates cover each plateau (≥ 80 % overlap) and none overlap.
  - **Ride with no transcript:** `scoreSeconds(…, null, "rodada-con-musica")` gives non-zero scores from energy/motion (Review Focus 1).
  - **Edges and short sources:** a peak at second 2 of the video → the candidate starts at 0 and lasts ≥ 15 s; a 9 s source → exactly one candidate `[0, 9]` (Review Focus 2).
  - **Scene snap:** a cut at 61.5 s moves a window start of 60 s to 61.5.
  - **Determinism:** same input → deep-equal output.
- [ ] **Step 2:** Run `pnpm test packages/pipeline/test/highlights-score.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement `score.ts`, then the stage (spawns `pitlane-signals` via `run()`, validates with `SignalsSchema`).
- [ ] **Step 4:** Media test: on the fixture clip, a run writes valid `signals.json` and `candidates.json`, and a second run is skipped as up to date. Run `pnpm check` and `pnpm test:media`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(pipeline): highlights stage — deterministic candidates from scenes, motion, energy and speech`.

### Task 4: Claude picks the highlights (agent tasks)

**Files:**
- Create: `skills/highlights/SKILL.md`, `apps/server/src/routes/clips.ts` (highlights actions), `apps/server/test/agent-tasks.test.ts`
- Modify: `apps/server/src/agent.ts`, `apps/server/test/fake-claude.mjs` (reuse), `packages/pipeline/src/agent-context.md`

**Interfaces:**
- Consumes: Fase 1 `Agents` (turn, snapshot, cards, sandbox flags).
- Produces:
  - `Agents.task(projectId, kind: "highlights" | "idea-script" | "idea-shotlist" | "copy"): Promise<ResultCard | null>`. It is a turn with:
    - a fixed Spanish prompt per kind (e.g. highlights: "Elige entre 3 y 5 momentos de 02_work/candidates.json para clips y escribe 02_work/highlights.json siguiendo la skill highlights.");
    - per-kind `--allowedTools` (highlights: `Read(projects/<id>/**)`, `Write|Edit(projects/<id>/02_work/highlights.json)`);
    - post-validation: the written file must parse with its schema, or the card fails with the Zod message and the file is restored from the turn snapshot. The snapshot covers the task's file (`EDITABLE` gains `highlights.json` and `copy.json`).
  - Routes:
    - `POST /api/projects/:id/highlights/pick` → `agents.task(id, "highlights")`, 202.
    - `POST /api/projects/:id/highlights/fallback`: top 3 candidates, hook = "", title = parent title + " — n", written deterministically.
    - `PUT /api/projects/:id/highlights` for user edits (validated; `approved` set by the UI).
  - **Validation beyond the schema** (`validateHighlights(h, candidates)`): every pick's `[start, end]` must lie within its candidate ±2 s, and ids must be unique.

- [ ] **Step 1:** Failing tests (fake claude):
  - Valid picks → card `run:"none"`, file saved.
  - Picks outside any candidate → card `run:"failed"` with "fuera de los candidatos", `highlights.json` unchanged (Review Focus 3).
  - Six picks → failed with the Zod error.
  - The task argv allows only the highlights file for Write/Edit.
  - Fallback writes 3 picks that equal the top-3 candidates by score.
- [ ] **Step 2:** Run `pnpm test apps/server/test/agent-tasks.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement `task()` by factoring `runTurn` (prompt, tools, validator, files to snapshot) and the routes. Write the skill:
  - how to judge a moment (action, scenery, speech payoff);
  - the hook rules (≤ 90 characters, first 3 s, no clickbait lies);
  - "no ejecutes nada: Pitlane valida y muestra el resultado".
- [ ] **Step 4:** Run `pnpm check`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(server): agent tasks — Claude picks highlights from candidates, validated`.

### Task 5: Clip projects

**Files:**
- Create: `packages/pipeline/src/clips.ts`, `packages/pipeline/test/clips.test.ts`
- Modify: `apps/server/src/routes/clips.ts` (`POST /api/projects/:id/clips`), `apps/cli/src/main.ts` (`pitlane clips <proyecto>`), `apps/server/src/routes/projects.ts` (list includes `clip` and `children`)

**Interfaces:**
- Produces:
  - `createClips(workspace: string, parentDir: string): Promise<{ created: string[]; existing: string[] }>`:
    - Requires `highlights.json` with `approved: true`.
    - For each pick, creates `projects/<parent-id>-clip-<n>` (`n` = 1-based pick order) with preset = parent preset, `clip` = `{ kind: "momento", ranges: [pick range], hook, title }`, and `01_raw/<name>` = a symlink to the parent's raw file.
    - Idempotent: an existing clip id is left untouched and reported in `existing` (Review Focus 5).
  - `createStory(workspace, parentDir): Promise<{ created: string | null; existing: string | null }>`: requires `story.json` with `approved: true`; creates `projects/<parent-id>-historia` with `clip` = `{ kind: "historia", ranges: beats' ranges, hook: the gancho beat's onScreenText, title }`. Idempotent like `createClips`.
  - `parentOf(projectDir): Promise<string | null>`: the parent project dir, from `clip.parentId`.
  - CLI `pitlane clips <proyecto>` prints the created and existing clip dirs.

- [ ] **Step 1:** Failing tests:
  - 3 approved picks → 3 projects with the right `clip` ranges and symlinked raw; `readlink` points at the parent raw.
  - A second call creates none and lists 3 existing.
  - An unapproved file throws "aprueba los momentos antes de crear clips".
  - An approved 4-beat story → one `-historia` project whose `clip.ranges` equal the beats' ranges; a second call reports it as existing.
  - Editing clip 2's `edits.json`, then re-running parent highlights and `createClips`, leaves clip 2's edits and range unchanged (Review Focus 5).
- [ ] **Step 2–4:** Implement; run `pnpm check`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: clip projects created from approved highlights`.

### Task 6: Clip-aware stages

**Files:**
- Modify: `packages/pipeline/src/stages/{ingest,transcribe,cut-silences,compose}.ts`
- Test: `packages/pipeline/test/clip-stages.test.ts`, `packages/pipeline/test/clip.media.test.ts`

**Interfaces:**
- Consumes: `ClipInfo`, `parentOf`.
- Produces:
  - **ingest (clip):** copies the parent's `media.json` with the same proxy/audio/thumbnail paths (in the parent's `02_work`).
    - It does not re-proxy. Inputs: the parent's `media.json` hash plus the clip ranges.
    - A clip whose parent raw is missing fails with "el video original del proyecto padre ya no está: <path>" (Review Focus 5).
  - **transcribe (clip):** `transcript.words` = parent words fully inside any clip range (source time kept). Inputs: the parent's `transcript.json` hash plus the ranges. Skipped for presets that skip transcribe.
  - **cut-silences (clip):** keep ranges intersected with the clip ranges; `outputDurationSec` recomputed.
  - **Story ranges (any project):** when `edits.storyRanges` is set, cut-silences and `loadCutsOrWhole` also intersect with it (one shared `restrictTo(keep, ranges)` helper); `storyRanges` is part of their inputs.
  - **compose:** `loadCutsOrWhole` returns `clip.ranges` for a clip with no cuts (rides).
  - **The music bed always starts at 0 s of the clip's output**, so this is unchanged.

- [ ] **Step 1:** Failing tests (pure, with fixture JSON):
  - A transcript slice keeps only words inside the range.
  - Cut intersection: keep `[0, 100]`, clip `[40, 70]` → `[[40, 70]]`; keep `[[0, 50], [60, 100]]`, story ranges `[[40, 55], [90, 95]]` → `[[40, 50], [90, 95]]`.
  - `loadCutsOrWhole` returns the clip ranges, intersected with `storyRanges` when set.
  - Clip ingest with a missing parent raw → the error above.
  - Clip ingest's inputs change when the parent re-ingests.
- [ ] **Step 2:** Failing media test: the fixture as parent with a clip `[1.0, 4.0]` → the clip's preview lasts 3.0 s ± 1 frame, and no new `proxy.mp4` exists in the clip's `02_work/`.
- [ ] **Step 3–4:** Implement; run `pnpm check` and `pnpm test:media`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(pipeline): clip projects reuse the parent's ingest and transcript and stay inside their range`.

### Task 7: `pitlane-faces` worker and face-track smoothing

**Files:**
- Create: `workers/src/pitlane_workers/faces.py`, `workers/tests/test_faces.py`, `workers/tests/test_faces_media.py`, `packages/pipeline/src/reframe/track.ts`, `packages/pipeline/test/reframe-track.test.ts`
- Modify: `workers/pyproject.toml` (dep `mediapipe`; script `pitlane-faces`; vendored model under `workers/models/` if the wheel does not ship one)

**Interfaces:**
- Produces:
  - `pitlane-faces --video <proxy.mp4> --start <s> --end <s>` prints a `FaceTrackSchema` JSON: MediaPipe face detection (short-range model), 5 fps, `min_detection_confidence` 0.5.
  - `centerTrack(track: FaceTrack, opts = { holdSec: 1, maxSpeed: 0.15 /* width/s */, alpha: 0.3 }): { t, x }[]` (TS, pure):
    - follows the largest box's center x;
    - holds the last x for `holdSec` when no face is seen, then eases to 0.5;
    - applies an EMA (`alpha`), then clamps the per-second speed to `maxSpeed`.
  - `reduceKeyframes(points, toleranceX = 0.01): { t, x }[]`: Ramer–Douglas–Peucker, ≤ 120 keyframes.

- [ ] **Step 1:** Failing TS tests:
  - A steady face at x = 0.7 → keyframes converge to 0.7.
  - Face lost at t = 3 → x stays until t = 4, then eases toward 0.5 (Review Focus 4).
  - Two faces (sizes 0.2 and 0.1) → follows the larger.
  - A face jumping from 0.2 to 0.8 → no step > 0.15 × Δt (Review Focus 4).
  - `reduceKeyframes` on 1000 points of a straight line → 2 points.
- [ ] **Step 2:** Failing Python tests:
  - The pure `pick_largest(boxes)` and frame sampling at 5 fps (frame indices for 30 fps).
  - Media: the fixture (testsrc2, no face) → all samples have empty `boxes`, and the JSON parses.
- [ ] **Step 3–4:** Implement; run `pnpm check`, the worker tests and the media tests. Expected: PASS.
- [ ] **Step 5:** Commit `feat: face tracking worker and smooth reframe track`.

### Task 8: `reframe` stage, crop in compose and live preview

**Files:**
- Create: `packages/pipeline/src/stages/reframe.ts`, `packages/pipeline/test/reframe.media.test.ts`
- Modify: `packages/pipeline/src/reframe/track.ts` (+ crop expression), `packages/pipeline/src/stages/compose.ts`, `packages/render/src/LivePreview.tsx`, `packages/render/test/live-preview.test.tsx`, `skills/reframe/SKILL.md`

**Interfaces:**
- Consumes: `centerTrack`, `reduceKeyframes`, `Edits.reframe.offsetX`, `Cuts.keep`.
- Produces:
  - `reframeStage`:
    - Runs `pitlane-faces` over the clip ranges (or the whole source).
    - Writes `reframe.json`: `mode:"face"` with keyframes, or `mode:"center"` when fewer than 20 % of samples have a face.
    - Skipped for rides.
    - Inputs: proxy hash, range, version.
  - `toOutputKeyframes(keyframes, keep, fps): { t, x }[]`: source → output time, dropping points in cut spans and inserting a point at each range boundary.
  - `cropXExpr(keyframes, offsetX, srcW, cropW): string`:
    - A piecewise-linear ffmpeg expression in `t`, clamped to `[0, srcW − cropW]`.
    - For ≤ 1 keyframe and offset 0 it returns `(iw-ow)/2`, keeping today's filter so existing previews do not change hash-wise.
  - **compose:** the crop becomes `crop=OUT_W:OUT_H:x='<expr>':y=0` after scaling; inputs gain `reframe.json` (or `absent:reframe`) and `offsetX`.
  - **LivePreview:** new prop `crop: { keyframes: {t,x}[], offsetX: number } | null`. The video's `objectPosition` x% is computed per frame from the same output keyframes (a shared pure helper `xAt(keyframes, t)`).

- [ ] **Step 1:** Failing pure tests:
  - `toOutputKeyframes` with keep `[[0, 2], [5, 7]]` maps t = 6 → 3 and drops t = 3.
  - `cropXExpr` with offset 0.1 on a 3840-wide source and a 1215 crop shifts x by 384 px.
  - The result is clamped at the edges.
  - `xAt` interpolates linearly and holds the ends.
- [ ] **Step 2:** Failing media test: the fixture (testsrc2 has distinct colour bands left to right). A preview with `offsetX: -0.4` vs `+0.4` → the mean colour of the left 10 % of a frame differs. With no reframe track and offset 0, the filter graph string is byte-identical to Fase 1's (center crop unchanged).
- [ ] **Step 3–4:** Implement; run `pnpm check` and `pnpm test:media`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: reframe stage — face-following 9:16 crop with manual offset in render and live preview`.

### Task 9: Idea → guion → shot list

**Files:**
- Create: `packages/pipeline/src/idea.ts`, `skills/idea/SKILL.md`, `apps/server/src/routes/idea.ts`, `apps/server/test/idea.test.ts`
- Modify: `packages/pipeline/src/workspace.ts` (`createProject` makes `00_idea/`), `apps/server/src/agent.ts` (kinds `idea-script`, `idea-shotlist`)

**Interfaces:**
- Produces:
  - `readIdea(dir): Promise<{ brief: string | null; guion: string | null; shotlist: string | null }>` and `writeIdeaFile(dir, name: "brief" | "guion" | "shotlist", md)`.
  - Routes: `GET /api/projects/:id/idea`, `PUT /api/projects/:id/idea/:name` (≤ 50 kB of markdown), `POST /api/projects/:id/idea/:kind` → `agents.task`.
  - Task tools:
    - `idea-script`: Read the brief and the Brand Kit; Write `00_idea/guion.md`. The guion has the hook in the first 3 s and target length per preset (reel ≤ 60 s).
    - `idea-shotlist`: Read the guion; Write `00_idea/shotlist.md` as a table of shot, camera (iPhone 15 Pro / Action 4), framing, duration, notes.
  - A project with no raw is valid; its stages fail-fast with "importa un clip para procesar" and are not run by the UI until a clip is imported.

- [ ] **Step 1:** Failing tests:
  - The PUT/GET round trip.
  - PUT of `../x` → 404.
  - With fake claude, `idea-script` writes only `guion.md`; an attempt to write elsewhere is outside the allowed tools (argv check), and the card lists `00_idea/guion.md`.
  - The snapshot/undo of the guion restores the previous text (`EDITABLE` gains `../00_idea/*.md` through a separate idea snapshot list).
- [ ] **Step 2–4:** Implement; run `pnpm check`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: idea → guion → shot list with the agent`.

### Task 10: Story for any video

**Files:**
- Create: `packages/pipeline/src/story.ts`, `packages/pipeline/test/story.test.ts`, `skills/story/SKILL.md`, `apps/server/src/routes/story.ts`, `apps/server/test/story.test.ts`
- Modify: `apps/server/src/agent.ts` (kind `story`), `packages/pipeline/src/stages/compose.ts` (render writes `historia.md`), `apps/cli/src/main.ts` (`pitlane historia <proyecto> [--aplicar]`)

**Interfaces:**
- Consumes: `StorySchema`, `EditsSchema.storyRanges`, `restrictTo` (Task 6), `createStory` (Task 5), `Agents.task` (Task 4).
- Produces:
  - `footageOf(state, media): Range[]`: the ranges a story may use — `clip.ranges` for a clip, else `[0, durationSec]`.
  - `validateStory(story: Story, footage: Range[]): string | null`: a Spanish error, or null. Checks:
    - each beat lies inside one footage range;
    - beats are in video order and do not overlap → "los momentos deben ir en el orden del video";
    - total duration 15–90 s → "la historia dura más de 90 s" / "menos de 15 s";
    - exactly one `gancho`, and it is the first beat.
  - Task `story`:
    - tools: Read this project (transcript, `signals.json`, `candidates.json`, `00_idea/*`), the parent's `02_work/**` for a clip, and `brand.yaml`; Write `02_work/story.json`;
    - the prompt states the footage ranges and says the story must work on this video alone;
    - after the turn, the file must pass `StorySchema` and `validateStory`, or the card fails and the snapshot restores the previous file;
    - `EDITABLE` gains `story.json`.
  - Routes (`routes/story.ts`):
    - `POST /api/projects/:id/story/suggest` (409 "el video es demasiado corto para una historia" when the footage totals < 15 s);
    - `PUT /api/projects/:id/story` (validated user edits, `approved`);
    - `POST /api/projects/:id/story/apply`: requires an approved story; sets `edits.storyRanges` to the beats' ranges through the normal edits write (snapshot + re-run);
    - `DELETE /api/projects/:id/story/apply`: sets `storyRanges` back to null;
    - `POST /api/projects/:id/story/clip` → `createStory` (409 for clip projects: "aplica la historia a este clip").
  - `storyMarkdown(story): string`: `# <title>`, the logline, then one `## <n>. <role>` section per beat with time range, on-screen text and voice-over line. Render writes it to `05_final/historia.md` when the project has an applied story or is a `historia` clip.
  - Skill `story`: how to build an arc from footage (arrival, build-up, the best stretch, a calm close; for talking videos: hook, problem, payoff); on-screen texts short and concrete (places, distances, moments); voice-over in first person, in the user's tone from `brand.yaml`, written to be recorded later.

- [ ] **Step 1:** Failing tests:
  - `validateStory`: beats out of order → "los momentos deben ir en el orden del video"; overlapping beats → error; 95 s total → "la historia dura más de 90 s"; a beat outside a clip's ranges → error; a `gancho` that is not first → error; a valid 4-beat story → null (Review Focus 6).
  - Fake claude writes an out-of-order story → card `run:"failed"`, `story.json` unchanged.
  - Suggest on a 9 s project → 409 and no agent run.
  - Apply on a reel (pure, fixture JSON): keep `[[0, 60]]`, beats `[[5, 12], [30, 40], [50, 58]]` → cut-silences output keeps exactly those three ranges; DELETE apply → back to `[[0, 60]]`; the apply is undone by "Deshacer" (snapshot restores `edits.json`).
  - `story/clip` on a clip project → 409.
  - `storyMarkdown` of a fixture story has one section per beat, in order.
- [ ] **Step 2–4:** Implement; run `pnpm check`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: Claude suggests a story for any video — apply it in place or make a historia reel`.

### Task 11: Copy for Instagram, TikTok and YouTube Shorts

**Files:**
- Create: `skills/copy/SKILL.md`, `apps/server/src/routes/copy.ts`, `apps/server/test/copy.test.ts`, `packages/pipeline/src/copy.ts`, `packages/pipeline/test/copy.test.ts`
- Modify: `apps/server/src/agent.ts` (kind `copy`), `packages/pipeline/src/stages/compose.ts` (render writes `copy.md`)

**Interfaces:**
- Produces:
  - Task `copy`: Read the transcript, `clip.hook/title`, the parent's `story.json` for a `historia` clip, `00_idea/*` and `brand.yaml`; Write `02_work/copy.json`, validated with `CopySchema`. Limits come from `copyLimits`:
    - Instagram caption ≤ 2200 characters and ≤ 30 hashtags;
    - TikTok caption ≤ 2200 characters;
    - YouTube title ≤ 100 characters, with `#Shorts` in the description.
  - `copyMarkdown(copy: Copy): string`: sections `## Instagram Reels`, `## TikTok`, `## YouTube Shorts`, hashtags as `#tag` space-separated.
  - `PUT /api/projects/:id/copy` for user edits (validated).
  - **Render** writes `05_final/copy.md` when `copy.json` exists. render's inputs include `copy.json`, so an edited copy re-renders only `copy.md`: the encode is skipped when its own inputs are unchanged, by splitting render into encode + extras.

- [ ] **Step 1:** Failing tests:
  - `copyMarkdown` output for a fixture.
  - Over-limit hashtags → the card fails with the Zod message.
  - An edited copy after render updates `copy.md` without re-encoding (the mp4's mtime is unchanged).
- [ ] **Step 2–4:** Implement; run `pnpm check`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: copy for Instagram Reels, TikTok and YouTube Shorts in 05_final`.

### Task 12: Thumbnail

**Files:**
- Create: `packages/pipeline/src/thumbnail.ts`, `packages/render/src/Thumbnail.tsx`, `packages/pipeline/test/thumbnail.media.test.ts`
- Modify: `packages/render/src/Root.tsx` (register the `Thumbnail` composition, 1080×1920), `packages/pipeline/src/stages/compose.ts` (render extras)

**Interfaces:**
- Produces:
  - `thumbnailFrameTime(clip, cuts): number`: source time of the hook frame = the first keep range's start + 1.0 s (clamped to that range).
  - `renderThumbnail(ctx, outFile)`:
    - extracts that frame with the same LUT chain + crop as the final (ffmpeg, one frame, PNG);
    - `renderStill`s `Thumbnail` with the frame and the title (`copy.youtube.title` ?? `clip.title` ?? project title) in the brand caption style (font, colour, stroke), upper third, ≤ 3 lines;
    - writes `05_final/thumbnail.jpg` (q 90).
  - Deterministic: the same inputs give the same jpg bytes (Remotion still + ffmpeg bitexact).

- [ ] **Step 1:** Failing media test:
  - Render of the fixture → `thumbnail.jpg` 1080×1920.
  - A second render with unchanged inputs gives an identical sha256.
  - Changing `copy.youtube.title` changes the sha.
- [ ] **Step 2–4:** Implement; run `pnpm check` and `pnpm test:media`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: thumbnail with the hook frame and title in 05_final`.

### Task 13: Web UI for Fase 2

**Files:**
- Create: `apps/web/src/components/{HighlightsPanel,ReframeControl,IdeaPanel,CopyPanel,FinalPanel}.tsx`, `apps/web/test/HighlightsPanel.test.tsx`, `apps/web/test/ReframeControl.test.tsx`
- Modify: `apps/web/src/pages/Project.tsx`, `apps/web/src/pages/Projects.tsx`, `apps/web/src/api.ts`

**Interfaces:**
- Consumes: Tasks 4, 5 and 8–12 routes; the Fase 1 `useProject` and SSE.
- Produces:
  - **HighlightsPanel** (parent projects, replaces the work area when `candidates.json` exists):
    - candidate bars over the waveform (score as opacity) with "Elegir con Claude" (`highlights/pick`) and "Usar los mejores sin Claude" (`fallback`);
    - the picks list with editable hook/title, ±1 s range nudges, and remove;
    - "Aprobar momentos" (PUT `approved: true`) and "Crear clips" (POST clips) → links to the clip projects.
  - **StoryPanel** (every project, tab "Historia"):
    - "Sugerir historia" (task), then the beats on the video timeline with role, range, on-screen text and voice-over, all editable; logline and title;
    - "Aprobar historia", then "Aplicar a este video" / "Quitar historia" (the preview updates), and on long non-clip videos "Crear reel historia" → link to the `-historia` project.
  - **ReframeControl** (clip projects): a slider "Encuadre" −50..+50 % (→ `edits.reframe.offsetX`, debounced 500 ms through `putEdits`); a badge "sigue la cara" or "centrado"; the live preview reflects the offset immediately.
  - **IdeaPanel** (tab "Idea" on every project; default for a project with no raw):
    - a brief textarea (autosave);
    - "Escribir guion" and "Lista de tomas" buttons (agent tasks), with results rendered as markdown and editable.
  - **CopyPanel** (Preview tab, after approval): "Generar copy" (task), three editable sections with character counters and limits.
  - **FinalPanel** (after render): final video, thumbnail, copy text with "Copiar" buttons per network, "Abrir carpeta".
  - **Projects page:** clips nested under their parent with the hook as a subtitle; a filter for "solo ideas".

- [ ] **Step 1:** Failing component tests:
  - HighlightsPanel with 3 picks: "Crear clips" is disabled until "Aprobar momentos" succeeds. Then it calls `createClips` once and renders 3 links.
  - A hook over 90 characters shows the counter in error and blocks approval.
  - StoryPanel: a server validation error from PUT (out-of-order beats) is shown, and "Aplicar a este video" / "Crear reel historia" stay disabled; a clip project shows no "Crear reel historia".
  - ReframeControl: three slider moves → one `putEdits` with `reframe.offsetX` equal to the last value, after 500 ms. The other edits fields are preserved (no clobbering of cuts; regression of the Fase 1 lost-update class).
- [ ] **Step 2–4:** Implement; run `pnpm check` and `pnpm build:web`. Expected: PASS, no chunk warning.
- [ ] **Step 5:** Commit `feat(web): highlights, story, clips, reframe, idea, copy and final panels`.

### Task 14: Automated exit criterion — synthetic 20-min ride → 3 clips

**Files:**
- Create: `scripts/make-long-ride.sh`, `apps/cli/test/fase2.e2e.test.ts`

**Interfaces:**
- Produces: `scripts/make-long-ride.sh <out.mp4>`. A 20:00 1080p30 synthetic ride with an atomic publish like `make-fixture.sh`:
  - testsrc2 with three "events" at 3:00–3:40, 9:10–9:45 and 15:30–16:10, each with a scene change, fast motion (a `rotate`/`zoompan` burst) and a loud engine-like tone (sawtooth 80–160 Hz at −6 dBFS);
  - quiet road noise elsewhere (−40 dBFS pink noise).
- Test (e2e, macOS), with fake claude choosing the 3 top candidates and writing copy:
  - `pitlane new --preset rodada-con-musica`, import, run → `candidates.json` has candidates overlapping all three events;
  - pick (task) → approve → `pitlane clips` → 3 clip projects;
  - story task on the parent (fake claude: 4 beats over the three events) → approve → `pitlane historia` → one `-historia` project;
  - story task on clip 1 (3 beats inside its range) → approve → `pitlane historia --aplicar` → its reel keeps only those beats;
  - for each clip and the story: `pitlane run` → approve → copy task → `pitlane render`;
  - assert each `05_final/` has an mp4 (ffprobe: 1080×1920, h264/aac, faststart, duration 15–60 s for clips and the sum of the beats ± 1 frame for the story, integrated loudness −14 ± 1 LUFS), `thumbnail.jpg` 1080×1920 and `copy.md` with the three sections; the story also has `historia.md`;
  - total wall time is logged (target: parent analysis ≤ 5 min on an M-series Mac).

- [ ] **Step 1:** Write the e2e test and the script. Run `pnpm test:e2e`. Expected: FAIL only on what is unimplemented (should be none after Task 13); fix in the owning task's files with a test first.
- [ ] **Step 2:** Add the long fixture to the macOS CI job's cache key, so it is generated once.
- [ ] **Step 3:** Commit `test: Fase 2 exit criterion — 20-min ride to 3 publish-ready clips`.

### Task 15: Real-footage check with real Claude Code

**Files:**
- Modify: `CLAUDE.md` (layout: highlights/reframe/clips/idea/copy; worker commands), `skills/*/SKILL.md` as found

- [ ] **Step 1:** `pitlane ui` on `~/Pitlane`, driven with `chrome-devtools-axi`:
  - a real long ride (the user supplies one ≥ 15 min; if none is available yet, record that and use the 98 s `videoTest1` for the flow only);
  - analyse → "Elegir con Claude" → review the hooks → approve → create clips;
  - "Sugerir historia" on the ride → review the arc and voice-over → approve → create the historia reel;
  - "Sugerir historia" on one clip and on `videoTest1` → apply → check the preview tells it;
  - for each clip and the story: reframe offset, approve, "Generar copy", render;
  - screenshots to `.lavish/e2e-fase2/`, and times per step.
- [ ] **Step 2:** A talking-head clip (iPhone) to check that face reframing follows the speaker; note how it does.
- [ ] **Step 3:** Record results and failures in the PR description; fix the failures in their owning task's files, with a failing test first.
- [ ] **Step 4:** Commit docs, then open the PR.
