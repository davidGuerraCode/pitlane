---
name: idea
description: Use when the user has an idea but no footage yet ("tengo una idea para un reel", "escríbeme el guion", "qué tomas grabo"). Turns 00_idea/brief.md into a script (guion.md) and the script into a shot list (shotlist.md) to film with the iPhone 15 Pro or the DJI Osmo Action 4.
---

# idea

**Reads:** `00_idea/brief.md` (the user's idea), `00_idea/guion.md` (for the shot list), `brand-kit/brand.yaml` (name, vocabulary: bikes, places, brands), `project.yaml` → `preset`.
**Writes:** only the file the task names: `00_idea/guion.md` or `00_idea/shotlist.md` (Markdown, Spanish).

## guion.md

- **Gancho (0–3 s):** one line that makes someone stop scrolling, true to what will be filmed.
- Then the body in short spoken lines, with approximate times; end with a clear close (what to remember, or a question).
- Length by preset: `reel-hablado` ≤ 60 s spoken (~150 words); `rodada-con-musica` is mostly ride footage: write on-screen texts and moments instead of narration.
- Use the brand vocabulary as written in `brand.yaml`.

## shotlist.md

A table, one row per shot, in script order:

| # | Toma | Cámara | Encuadre | Duración | Notas |
|---|------|--------|----------|----------|-------|
| 1 | Gancho: casco en mano frente al puerto | iPhone 15 Pro (Apple Log) | Vertical, plano medio | 3 s | Luz de amanecer |

- Cámara: `iPhone 15 Pro (Apple Log)` for talking and close shots, `DJI Osmo Action 4 (D-Log M)` for riding (casco, pecho, manillar).
- Record in log on both cameras; Pitlane applies the LUTs.
- Talking shots: leave head room and keep the face near the center, so reframe has room to follow it.

Do not run anything. The user reviews and edits the text in Pitlane.
