---
name: highlights
description: Use when asked to choose the best moments of a long video for clips ("elige los momentos", "qué clips saco de esta rodada", "cambia el gancho del clip 2"). Picks 3–5 candidates from candidates.json and writes a 3-second hook and a title for each.
---

# highlights

**Reads:** `02_work/candidates.json` (deterministic windows: `id`, `start`, `end` in source seconds, `score` 0..1, `reasons` such as "motor fuerte", "mucho movimiento", "cambio de escena", "habla"), `02_work/signals.json` (per-second `energy`, `motion`, `scenes`), `02_work/transcript.json` if the video has speech, `00_idea/brief.md` if present, `brand-kit/brand.yaml`.
**Writes:** `02_work/highlights.json` only (`HighlightsSchema`):

```json
{ "picks": [{ "candidateId": "c3", "start": 412, "end": 441, "hook": "Así suena la subida al puerto", "title": "Subida al puerto" }], "approved": false }
```

## How to choose

- 3 to 5 picks, each from a different candidate (every candidate when there are fewer than 3; follow the count in the prompt). Prefer variety (a climb, a view, a moment with people) over the three highest scores if two are alike.
- A pick may trim its candidate or move an edge by up to 2 s (e.g. to start on the action); never go further: Pitlane rejects it.
- Talking videos: pick moments with a complete idea (start of a sentence to its payoff), using `transcript.json` word times.
- Rides: the score already favours engine, motion and cuts; use `reasons` and the signals to avoid three nearly identical stretches.

## Hooks and titles

- `hook` (≤ 90 characters, Spanish): what the first 3 seconds promise. Concrete and true to the footage: a place, a sound, a feeling. No clickbait the clip does not deliver.
- `title` (≤ 60 characters): short name for the clip, used for the project and the thumbnail.
- Leave `approved` false: the user approves in Pitlane.

Do not run anything. Pitlane validates the file when your turn ends; an invalid file is discarded and the user sees why.
