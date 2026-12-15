"""Per-second analysis of a clip for highlight scoring: scene cuts, motion and audio energy. Prints Signals JSON."""

import argparse
import json
import math
import sys
import wave

import numpy as np

SCENE_THRESHOLD = 27.0
SILENCE_DB = -60.0


def per_second_energy(samples: np.ndarray, rate: int) -> list[float]:
    """RMS loudness of each second (the last may be partial), mapped -60..0 dBFS -> 0..1."""
    out: list[float] = []
    for start in range(0, len(samples), rate):
        chunk = samples[start : start + rate]
        rms = float(np.sqrt(np.mean(np.square(chunk, dtype=np.float64))))
        db = 20 * math.log10(rms) if rms > 0 else SILENCE_DB
        out.append(round(min(1.0, max(0.0, (db - SILENCE_DB) / -SILENCE_DB)), 4))
    return out


def normalize_p95(values: list[float]) -> list[float]:
    """Scale so the 95th percentile is 1 (clipped), robust to one loud outlier; all-zero input stays zero."""
    if not values:
        return []
    p95 = float(np.percentile(values, 95))
    if p95 <= 0:
        return [0.0 for _ in values]
    return [round(min(1.0, v / p95), 4) for v in values]


def per_second_mean(values: list[float], fps: float, seconds: int) -> list[float]:
    """Mean of per-frame values within each second; seconds with no frames are 0."""
    sums = [0.0] * seconds
    counts = [0] * seconds
    for i, v in enumerate(values):
        s = int(i / fps)
        if s < seconds:
            sums[s] += v
            counts[s] += 1
    return [round(sums[s] / counts[s], 4) if counts[s] else 0.0 for s in range(seconds)]


def read_wav(path: str) -> tuple[np.ndarray, int]:
    with wave.open(path, "rb") as w:
        if w.getsampwidth() != 2:
            raise SystemExit(f"pitlane-signals: {path} must be 16-bit PCM")
        data = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16)
        channels, rate = w.getnchannels(), w.getframerate()
    mono = data.reshape(-1, channels).mean(axis=1) if channels > 1 else data
    return mono.astype(np.float64) / 32768.0, rate


def scenes_and_motion(video: str) -> tuple[list[float], list[float], float]:
    """Scene-cut times, per-frame content change (PySceneDetect ContentDetector) and the video fps."""
    from scenedetect import ContentDetector, SceneManager, StatsManager, open_video

    stream = open_video(video)
    stats = StatsManager()
    manager = SceneManager(stats_manager=stats)
    manager.add_detector(ContentDetector(threshold=SCENE_THRESHOLD))
    frames = manager.detect_scenes(stream, show_progress=False)
    cuts = [round(start.seconds, 3) for start, _ in manager.get_scene_list()[1:]]
    per_frame = []
    for n in range(frames):
        value = stats.get_metrics(n, ["content_val"])[0] if stats.metrics_exist(n, ["content_val"]) else 0.0
        per_frame.append(float(value or 0.0))
    return cuts, per_frame, float(stream.frame_rate)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--video", required=True, help="proxy video")
    parser.add_argument("--audio", required=True, help="16-bit PCM wav of the same clip")
    args = parser.parse_args()

    samples, rate = read_wav(args.audio)
    energy = normalize_p95(per_second_energy(samples, rate))
    seconds = len(energy)
    cuts, per_frame, fps = scenes_and_motion(args.video)
    motion = normalize_p95(per_second_mean(per_frame, fps, seconds))
    print(f"pitlane-signals: {seconds} s, {len(cuts)} scene cuts", file=sys.stderr)
    json.dump(
        {"fps": 1, "durationSec": round(len(samples) / rate, 3), "scenes": cuts, "motion": motion, "energy": energy},
        sys.stdout,
    )


if __name__ == "__main__":
    main()
