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


def _seg(text, start, end):
    words = text.split()
    step = (end - start) / len(words)
    return {
        "text": " " + text,
        "start": start,
        "end": end,
        "words": [
            {"word": " " + w, "start": start + i * step, "end": start + (i + 1) * step, "probability": 0.8}
            for i, w in enumerate(words)
        ],
    }


def test_drops_whisper_hallucinations_seen_on_ride_noise():
    # videoTest1 (engine + wind, no speech): large-v3-turbo returned this four times, with
    # no_speech_prob 0.00 and avg_logprob -0.04..-0.41, as confident as real speech.
    segs = [_seg("¡Suscríbete al canal!", s, s + 2.8) for s in (27.2, 57.2, 88.5, 95.0)]
    t = to_transcript({"segments": segs}, "es", "m")
    assert t["words"] == []
    assert [d["text"] for d in t["dropped"]] == ["¡Suscríbete al canal!"] * 4
    assert t["dropped"][0] == {"text": "¡Suscríbete al canal!", "start": 27.2, "end": 30.0, "reason": "known-phrase"}


def test_drops_a_sentence_repeated_three_times():
    segs = [_seg("La ruta de hoy.", s, s + 1.5) for s in (2.0, 10.0, 20.0)]
    t = to_transcript({"segments": segs}, "es", "m")
    assert t["words"] == []
    assert {d["reason"] for d in t["dropped"]} == {"repeated"}


def test_keeps_real_speech_that_shares_words_with_hallucinations():
    # The fixture's real speech, including a retake said twice.
    segs = [
        _seg("Hola a todos, bienvenidos al canal.", 0.0, 1.9),
        _seg("Eh, este, la ruta de hoy.", 3.7, 5.5),
        _seg("La ruta de hoy sale desde Madrid hacia la sierra.", 7.0, 9.6),
        _seg("Gracias por acompañarme en esta ruta.", 12.0, 14.0),
    ]
    t = to_transcript({"segments": segs}, "es", "m")
    assert t["dropped"] == []
    assert len(t["words"]) == 6 + 6 + 10 + 6
