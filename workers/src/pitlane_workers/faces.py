"""Face boxes sampled 5 times a second (OpenCV YuNet, bundled model) for reframing to 9:16. Prints FaceTrack JSON."""

import argparse
import json
import os
import sys
from pathlib import Path

RATE = 5
DETECT_WIDTH = 640
SCORE_THRESHOLD = 0.6
MODEL = Path(__file__).resolve().parents[2] / "models" / "face_detection_yunet_2023mar.onnx"


def sample_times(start: float, end: float, rate: int = RATE) -> list[float]:
    """Times from `start` (inclusive) to `end` (exclusive), `rate` per second."""
    out: list[float] = []
    i = 0
    while (t := round(start + i / rate, 3)) < end:
        out.append(t)
        i += 1
    return out


def parse_range(text: str) -> tuple[float, float]:
    start, end = text.split(":")
    return float(start), float(end)


def detect(video: str, ranges: list[tuple[float, float]] | None) -> dict:
    import cv2

    cap = cv2.VideoCapture(video)
    if not cap.isOpened():
        raise SystemExit(f"pitlane-faces: cannot open {video}")
    fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    duration = cap.get(cv2.CAP_PROP_FRAME_COUNT) / fps
    scale = min(1.0, DETECT_WIDTH / width)
    size = (round(width * scale), round(height * scale))
    model = os.environ.get("PITLANE_FACE_MODEL", str(MODEL))
    detector = cv2.FaceDetectorYN.create(model, "", size, SCORE_THRESHOLD, 0.3, 50)

    samples = []
    for start, end in ranges or [(0.0, duration)]:
        cap.set(cv2.CAP_PROP_POS_MSEC, start * 1000)
        frame_no = round(start * fps)
        for t in sample_times(start, end):
            target = round(t * fps)
            frame = None
            while frame_no <= target:  # read sequentially: faster than seeking every sample
                ok, frame = cap.read()
                frame_no += 1
                if not ok:
                    frame = None
                    break
            if frame is None:
                break
            small = cv2.resize(frame, size) if scale < 1 else frame
            _, faces = detector.detect(small)
            boxes = [
                {
                    "x": round(float(f[0]) / size[0], 4),
                    "y": round(float(f[1]) / size[1], 4),
                    "w": round(float(f[2]) / size[0], 4),
                    "h": round(float(f[3]) / size[1], 4),
                    "score": round(float(f[14]), 3),
                }
                for f in (faces if faces is not None else [])
            ]
            samples.append({"t": t, "boxes": boxes})
    cap.release()
    return {"fps": RATE, "width": width, "height": height, "samples": samples}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--video", required=True, help="proxy video")
    parser.add_argument("--range", action="append", type=parse_range, help="start:end in seconds (repeatable)")
    args = parser.parse_args()
    track = detect(args.video, args.range)
    found = sum(1 for s in track["samples"] if s["boxes"])
    print(f"pitlane-faces: face in {found}/{len(track['samples'])} samples", file=sys.stderr)
    json.dump(track, sys.stdout)


if __name__ == "__main__":
    main()
