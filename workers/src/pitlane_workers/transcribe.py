"""Word-level transcription with mlx-whisper (Apple Silicon). Writes Pitlane Transcript JSON."""

import argparse
import json
import re
import sys
import unicodedata
from collections import Counter

MIN_WORD_SEC = 0.02
REPEAT_LIMIT = 3

# Whole-segment texts Whisper invents over noise or silence (learned from YouTube outros / subtitle credits).
# Whisper is as confident about these as about real speech, so they are matched by text, not by score.
KNOWN_HALLUCINATIONS = {
    "suscribete al canal",
    "suscribete",
    "suscribanse al canal",
    "gracias por ver",
    "gracias por ver el video",
    "gracias por vernos",
    "musica",
    "thanks for watching",
    "thank you for watching",
    "please subscribe",
    "subscribe to my channel",
}
HALLUCINATION_PREFIXES = ("subtitulos realizados por", "subtitulado por", "subtitulos por la comunidad de amara")


def normalize(text: str) -> str:
    """Lowercase, no accents, no punctuation: "¡Suscríbete al canal!" -> "suscribete al canal"."""
    plain = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode().lower()
    return " ".join(re.sub(r"[^a-z0-9 ]+", " ", plain).split())


def hallucination_reason(norm: str, counts: Counter) -> str | None:
    if norm in KNOWN_HALLUCINATIONS or norm.startswith(HALLUCINATION_PREFIXES):
        return "known-phrase"
    if counts[norm] >= REPEAT_LIMIT:
        return "repeated"
    return None


def to_transcript(result: dict, language: str, model: str) -> dict:
    words = []
    dropped = []
    segments = result.get("segments", [])
    counts = Counter(normalize(str(seg.get("text", ""))) for seg in segments)
    for seg in segments:
        text = str(seg.get("text", "")).strip()
        reason = hallucination_reason(normalize(text), counts) if text else None
        if reason:
            dropped.append({"text": text, "start": float(seg["start"]), "end": float(seg["end"]), "reason": reason})
            continue
        for w in seg.get("words", []) or []:
            text = str(w.get("word", "")).strip()
            if not text:
                continue
            start = float(w["start"])
            end = max(float(w["end"]), start + MIN_WORD_SEC)
            words.append({"text": text, "start": start, "end": end, "probability": float(w.get("probability", 0.0))})
    return {"language": language, "model": model, "words": words, "dropped": dropped}


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(prog="pitlane-transcribe")
    p.add_argument("--audio", required=True)
    p.add_argument("--out", required=True)
    p.add_argument("--language", default="es", choices=["es", "en"])
    p.add_argument("--model", default="mlx-community/whisper-large-v3-turbo")
    p.add_argument("--prompt", default=None)
    a = p.parse_args(argv)

    import mlx_whisper  # heavy import, keep out of unit tests

    result = mlx_whisper.transcribe(
        a.audio,
        path_or_hf_repo=a.model,
        language=a.language,
        word_timestamps=True,
        initial_prompt=a.prompt or None,
    )
    with open(a.out, "w", encoding="utf-8") as f:
        json.dump(to_transcript(result, a.language, a.model), f, ensure_ascii=False, indent=2)
    return 0


if __name__ == "__main__":
    sys.exit(main())
