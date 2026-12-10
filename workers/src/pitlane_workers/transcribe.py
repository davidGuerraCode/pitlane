"""Word-level transcription with mlx-whisper (Apple Silicon). Writes Pitlane Transcript JSON."""

import argparse
import json
import sys

MIN_WORD_SEC = 0.02


def to_transcript(result: dict, language: str, model: str) -> dict:
    words = []
    for seg in result.get("segments", []):
        for w in seg.get("words", []) or []:
            text = str(w.get("word", "")).strip()
            if not text:
                continue
            start = float(w["start"])
            end = max(float(w["end"]), start + MIN_WORD_SEC)
            words.append({"text": text, "start": start, "end": end, "probability": float(w.get("probability", 0.0))})
    return {"language": language, "model": model, "words": words}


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
