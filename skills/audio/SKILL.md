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

**Wind and balance (per project, saved in project.yaml):**
Save these with `pitlane set <p> …` (in a Pitlane UI turn Pitlane re-runs afterwards; from a terminal follow with `pitlane run <p>`, or pass the same flags to `pitlane run`).

- `pitlane set <p> --wind off|low|high`: low-cut + FFT denoise on the clip audio. Default `low`. Use `high` for strong buffeting; `off` if the engine sound feels thin.
- `pitlane set <p> --music on|off|preset`: background music (the Brand Kit's `music.default`). Unset (`preset`) means rides get it and talking reels don't; only turn it on for a talking reel when the user asks.
- `pitlane set <p> --music-balance <dB>`: rodada-con-musica only, music loudness over the ride audio (0 = equal, 6 = music clearly on top, -6 = engine on top). `brand` goes back to `brand.yaml → music.balanceDb`.
