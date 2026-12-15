---
name: copy
description: Use when the user wants the text to publish the reel ("escribe el copy", "hashtags para TikTok", "título para Shorts", "hazlo más corto"). Writes captions and hashtags for Instagram Reels and TikTok and a title, description and tags for YouTube Shorts.
---

# copy

**Reads:** `02_work/transcript.json` (what is said), `project.yaml` → `title` and `clip` (`hook`, `title`), the applied or parent story (`02_work/story.json`, or `projects/<parent>/02_work/story.json` for a historia reel), `00_idea/*.md`, `brand-kit/brand.yaml` (name, vocabulary).
**Writes:** `02_work/copy.json` only (`CopySchema`):

```json
{
  "instagram": { "caption": "Subida a Navacerrada con 4 °C y niebla 🏔️", "hashtags": ["moto", "navacerrada", "rutasenmoto"] },
  "tiktok": { "caption": "¿Merece la pena madrugar para esto?", "hashtags": ["moto", "motoviaje"] },
  "youtube": { "title": "Navacerrada en moto al amanecer", "description": "Subida al puerto desde el valle.", "tags": ["moto", "sierra de guadarrama"] }
}
```

## Per network

- **Instagram Reels:** caption ≤ 2200 characters, first line is the hook (it is all most people see); 3–10 hashtags (max 30), mixing broad and specific.
- **TikTok:** short caption (one or two lines, a question works well); 3–5 hashtags.
- **YouTube Shorts:** title ≤ 100 characters, searchable (place + activity); a one- or two-line description. Pitlane adds `#Shorts` to the description when it is missing.
- Hashtags without `#` and without spaces (`"rutasenmoto"`). Spanish unless the project's language is English.
- True to the video: no promises the clip does not keep.

Do not run anything. Pitlane validates the file, and the user edits it before publishing; after a render the text is also in `05_final/copy.md`.
