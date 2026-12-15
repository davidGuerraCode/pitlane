import json
import shutil
import subprocess
import sys

import pytest

pytestmark = pytest.mark.media


@pytest.mark.skipif(shutil.which("ffmpeg") is None, reason="needs ffmpeg")
def test_finds_no_face_in_test_pattern_and_samples_the_range(tmp_path):
    video = tmp_path / "proxy.mp4"
    pattern = ["-f", "lavfi", "-i", "testsrc2=s=640x360:r=30:d=4", "-pix_fmt", "yuv420p"]
    subprocess.run(["ffmpeg", "-v", "error", "-y", *pattern, str(video)], check=True)
    out = subprocess.run(
        [sys.executable, "-m", "pitlane_workers.faces", "--video", str(video), "--range", "1:2"],
        check=True,
        capture_output=True,
        text=True,
    ).stdout
    track = json.loads(out)
    assert (track["width"], track["height"]) == (640, 360)
    assert [s["t"] for s in track["samples"]] == [1.0, 1.2, 1.4, 1.6, 1.8]
    assert all(s["boxes"] == [] for s in track["samples"])
