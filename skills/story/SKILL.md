---
name: story
description: Use when asked to tell a story with a video ("cuéntame una historia con esta rodada", "arma una historia", "qué historia sale de este clip", "cambia el gancho de la historia"). Proposes an arc of 3–8 moments of this video, in order, with on-screen texts and a voice-over to record.
---

# story

**Reads:** the project's `02_work/transcript.json` (if it has speech), `02_work/signals.json` and `02_work/candidates.json` (a clip reads its parent's, under `projects/<parent>/02_work/`), `00_idea/brief.md` if present, `brand-kit/brand.yaml` (tone, vocabulary).
**Writes:** `02_work/story.json` only (`StorySchema`):

```json
{
  "title": "La subida al puerto",
  "logline": "De la niebla del valle al sol de Navacerrada",
  "beats": [
    { "role": "gancho", "start": 28, "end": 32, "onScreenText": "4 °C y niebla", "narration": null },
    { "role": "inicio", "start": 40, "end": 52, "onScreenText": "6:10, salida", "narration": "Salimos con frío y niebla." },
    { "role": "climax", "start": 412, "end": 430, "onScreenText": "1.858 m", "narration": null },
    { "role": "cierre", "start": 880, "end": 890, "onScreenText": "Arriba, al sol", "narration": "Valió la pena el madrugón." }
  ],
  "approved": false
}
```

## Rules Pitlane checks

- 3 to 8 beats, `start`/`end` in source seconds, **in video order and not overlapping**: the reel plays them in that order.
- Every beat inside the footage the prompt gives you (a clip may only use its own ranges).
- Total 15–90 s. Exactly one `gancho`, and it is the first beat.
- `onScreenText` ≤ 60 characters; `title` ≤ 60; `logline` ≤ 140. Leave `approved` false.

## How to tell it

- Rides: arrival or departure, the build-up, the best stretch (engine, curves, view), a calm close. Use `candidates.json` reasons and the signals to find them; trim each beat to its best seconds.
- Talking videos: hook, the problem, the payoff, a close, from sentence boundaries in `transcript.json`.
- The hook is the strongest first 3–5 s that comes first in the video; if the best moment is late, open on a strong early detail instead.
- On-screen texts are concrete: places, altitudes, distances, times, names from the brand vocabulary.
- `narration`: first-person voice-over lines in the user's tone, short enough to say over the beat (≈ 2.5 words per second). Use null where the footage speaks for itself.

Do not run anything. The user edits and approves the story in Pitlane, then applies it to this video or, for a long video, makes a separate historia reel.
