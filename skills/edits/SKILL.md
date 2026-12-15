---
name: edits
description: Use for any manual change to cuts or caption text ("corta desde 'pues' hasta 'bueno'", "no quites la segunda toma", "cambia 'madrid' por 'Madrid' en el subtítulo"). Writes 02_work/edits.json, the only decision file that survives re-runs.
---

# edits

**Writes:** `02_work/edits.json` (`EditsSchema`). Read by `cut-silences` and `captions` on every run, so manual changes survive re-runs.

```json
{
  "removed":  [{ "start": 12.34, "end": 14.02 }],
  "restored": [{ "start": 30.10, "end": 33.80 }],
  "captionText": [{ "sourceMs": 4200, "text": " Madrid" }]
}
```

- `removed` / `restored`: **source** seconds, the times in `transcript.json`. To cut words: one range from the first word's `start` to the last word's `end`. `restored` brings back something the automatic cut removed (a retake, a filler the user wants); a `removed` range wins where both overlap.
- `captionText`: keyed by the **source** start (ms, rounded) of the caption's word in `transcript.json` (`round(word.start * 1000)`), so a fix survives later cuts; keep the leading space of the original text.
- Never edit `cuts.json` or `captions.json` directly: they are regenerated from the transcript plus these edits.
- After editing: in a Pitlane UI turn, stop — Pitlane re-runs when your turn ends (only `cut-silences`, `captions` and the preview). From a terminal, run `pitlane run <proyecto>`.
- Explain the change in one or two sentences (what was cut or fixed, and where).
