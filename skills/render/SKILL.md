---
name: render
description: Use when the user approves the preview or asks for the final video ("está bien, expórtalo", "dame el final", "ábrelo"). Renders the 1080x1920 H.264/AAC reel to 05_final/ only after human approval of a current preview.
---

# render (preview → approve → render)

**preview** (last stage of `pitlane run`) writes `04_review/v<N>.mp4` at 540×960 and records it in `project.yaml` → `review`.
**approve** is the human gate: only run `pitlane approve <proyecto>` when the user explicitly approves the latest preview. Never approve on their behalf.
**render** writes `05_final/<slug>.mp4` (1080×1920, H.264 + AAC, faststart, −14 LUFS) and `05_final/<slug>.jpg`.

Commands: `pitlane run <proyecto>` → show the preview → `pitlane approve <proyecto>` → `pitlane render <proyecto>` → `pitlane open <proyecto>`.

Errors:
- `render: latest preview not approved` — ask the user to review the preview.
- `render: preview is stale, run preview again` — something changed after approval (Brand Kit, a JSON edit): `pitlane run <proyecto>`, show the new preview, ask again.

Publishing to social networks is out of scope (Fase 4); the user uploads from `05_final/`.
