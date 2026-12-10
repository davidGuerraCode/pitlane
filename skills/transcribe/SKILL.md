---
name: transcribe
description: Use when transcription is wrong or brand words are misspelled ("escribió mal Navacerrada", "pon Tracer 9 bien", "está en inglés"). Runs mlx-whisper with word timestamps, biased by the Brand Kit vocabulary.
---

# transcribe

**Reads:** `02_work/media.json`, `02_work/audio.wav`, `brand.yaml` → `vocabulary`.
**Writes:** `02_work/transcript.json` (`TranscriptSchema`: `words[]` with `text`, `start`, `end`, `probability` in seconds of the source).

Re-run: `pitlane run <proyecto> --only transcribe` (add `--language en` for English clips).

**Fix misheard names:** add them to `vocabulary` in `brand-kit/brand.yaml` and re-run — preferred over hand edits.
**Editable by hand:** `words[i].text` (spelling only; keep `start`/`end`).

**Then re-run:** `pitlane run <proyecto> --from cut-silences`.

Model: `$PITLANE_WHISPER_MODEL` (default `mlx-community/whisper-large-v3-turbo`).
