---
name: audio
description: Use for music and loudness requests ("pon la música más baja", "sin música", "otra canción", "suena flojo"). Plans music under the voice with sidechain ducking and loudness normalization to -14 LUFS.
---

# audio

**Reads:** `project.yaml` → `preset`, `brand.yaml` → `music` (`default`, `gainDb`), `loudness`.
**Writes:** `02_work/audio.json` (`AudioPlanSchema`: `music` `{file, gainDb}` or `null`, `duck`, `targetLufs`, `truePeakDb`).

Re-run: `pitlane run <proyecto> --only audio`

**Editable by hand:** `audio.json` → `music.gainDb` (e.g. -18 → -24 = "más baja"), `music` → `null` (no music). Brand-wide changes go in `brand.yaml` → `music`. Only royalty-free tracks in `brand-kit/music/`.
Preset `rodada-con-musica` requires `music.default`.

**Then re-run:** `pitlane run <proyecto> --from preview`.
