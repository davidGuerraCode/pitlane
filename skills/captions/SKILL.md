---
name: captions
description: Use when subtitles are wrong or need restyling ("el subtítulo del segundo 12 está mal", "subtítulos más grandes", "resalta Madrid", "cambia el color"). Maps transcript words onto the cut timeline in the Brand Kit caption style.
---

# captions

**Reads:** `02_work/transcript.json`, `02_work/cuts.json`, `brand-kit/caption-styles/<captionStyle>.json`, `brand.yaml` → `vocabulary` (highlighted words).
**Writes:** `02_work/captions.json` (`CaptionsSchema`: `style` + `captions[]` with `text`, `startMs`, `endMs` on the **output** timeline, `highlight`).

Re-run: `pitlane run <proyecto> --only captions`

**Editable by hand:** `captions[i].text` (keep the leading space on every token but the first) and `captions[i].highlight`. Style changes go in the caption-style JSON (`fontSize`, `color`, `highlightColor`, `strokeWidth`, `bottomOffset`, `combineWithinMs`).
To find "second 12": match `startMs` ≈ 12000 on the output timeline.

**Then re-run:** `pitlane run <proyecto> --from preview` — a hand edit is overwritten if captions itself re-runs, so prefer fixing `transcript.json` for spelling.

**Fixing caption text:** use `02_work/edits.json → captionText` (see the `edits` skill), never `captions.json`: it is regenerated on every run.
