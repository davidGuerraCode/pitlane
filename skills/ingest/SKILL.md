---
name: ingest
description: Use when a Pitlane project has new or replaced raw footage in 01_raw/, or the camera was misdetected ("no detectó el iPhone", "es de la Action 4"). Probes the clip, detects the camera, builds the CFR proxy, 16 kHz audio and thumbnail.
---

# ingest

**Reads:** first video in `01_raw/` (read-only), `brand-kit/brand.yaml` → `cameras`.
**Writes:** `02_work/media.json` (`MediaSchema`), `02_work/proxy.mp4`, `02_work/audio.wav`, `02_work/thumb.jpg`.

Re-run: `pitlane run <proyecto> --only ingest`

**Editable by hand:** nothing in `media.json`. If the camera is wrong, fix the `match` tags of that camera in `brand.yaml` (compare with `ffprobe -show_format -show_streams <clip>`), then re-run.

**Then re-run:** everything after it — `pitlane run <proyecto> --from transcribe`.

Never write to `01_raw/`.
