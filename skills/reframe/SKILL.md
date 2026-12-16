---
name: reframe
description: Use when the vertical framing is wrong ("me corta la cara", "mueve el encuadre a la izquierda", "céntrame", "sigue a la moto"). The 9:16 window follows the speaker's face on talking videos and stays centered on rides; a manual horizontal offset shifts it.
---

# reframe

**Reads:** `02_work/media.json` (proxy), the clip's ranges in `project.yaml` → `clip`.
**Writes:** `02_work/reframe.json` (`ReframeSchema`): `mode` `face` (crop follows the largest face, smoothed, at most 15 % of the frame per second; held 1 s when the face is lost, then back to center) or `center` (no face in at least 20 % of the samples), and `keyframes` `{ t, x }` — source seconds, crop center as a share of the source width.

Rides (`rodada-con-musica`) skip this stage: the crop stays centered.

## Manual offset

The user's correction lives in `02_work/edits.json` → `reframe.offsetX`: −0.5 … 0.5 of the source width, added to the track (negative = window to the left). Example, "mueve el encuadre un poco a la derecha":

```json
{ "reframe": { "offsetX": 0.1 } }
```

Keep the other fields of `edits.json` as they are (see the `edits` skill). Never edit `reframe.json`: it is regenerated. Pitlane re-runs the preview after your turn.
