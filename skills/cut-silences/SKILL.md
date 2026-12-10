---
name: cut-silences
description: Use when the edit keeps or loses the wrong parts ("quita esa muletilla", "no cortes la frase del segundo 20", "deja más aire", "se repite una toma"). Plans keep ranges from transcript words, filler list, retake detection and auto-editor loudness.
---

# cut-silences

**Reads:** `02_work/transcript.json`, `02_work/media.json`, `brand.yaml` → `fillers`.
**Writes:** `02_work/cuts.json` (`CutsSchema`: `keep[]` ranges in source seconds, `removed[]` with reason `silence | filler | retake`, `outputDurationSec`), `02_work/loudness.json`.

Re-run: `pitlane run <proyecto> --only cut-silences`

**Editable by hand:** `cuts.json` → `keep[]` (sorted, non-overlapping, never split a word — check against `transcript.json` word times) and `outputDurationSec` = sum of keep lengths. Filler changes belong in `brand.yaml` → `fillers`.

**Then re-run:** `pitlane run <proyecto> --from captions` (captions and preview depend on the cut timeline).
