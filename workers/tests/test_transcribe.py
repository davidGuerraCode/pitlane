from pitlane_workers.transcribe import to_transcript


def test_flattens_words_strips_whitespace_and_drops_empty():
    result = {
        "text": " Hola amigos. La ruta",
        "segments": [
            {
                "words": [
                    {"word": " Hola", "start": 0.0, "end": 0.4, "probability": 0.98},
                    {"word": " amigos.", "start": 0.4, "end": 0.9, "probability": 0.9},
                ]
            },
            {
                "words": [
                    {"word": "  ", "start": 1.0, "end": 1.1, "probability": 0.1},
                    {"word": " La", "start": 2.0, "end": 2.2, "probability": 0.95},
                ]
            },
            {"text": "segment without words"},
        ],
    }
    t = to_transcript(result, "es", "mlx-community/whisper-base-mlx")
    assert t["language"] == "es"
    assert t["model"] == "mlx-community/whisper-base-mlx"
    assert [w["text"] for w in t["words"]] == ["Hola", "amigos.", "La"]
    assert t["words"][2] == {"text": "La", "start": 2.0, "end": 2.2, "probability": 0.95}


def test_fixes_zero_length_words():
    result = {"segments": [{"words": [{"word": "eh", "start": 1.0, "end": 1.0, "probability": 0.5}]}]}
    w = to_transcript(result, "es", "m")["words"][0]
    assert w["end"] > w["start"]
