import json
import shutil
import subprocess
import sys

import pytest

pytestmark = pytest.mark.media


@pytest.mark.skipif(shutil.which("ffmpeg") is None, reason="needs ffmpeg")
def test_cli_scores_loud_seconds_above_quiet_ones_and_finds_the_cut(tmp_path):
    video = tmp_path / "proxy.mp4"
    audio = tmp_path / "audio.wav"
    # 3 s of one colour, then 3 s of another (a hard cut at 3 s); tone only in the second half.
    subprocess.run(
        [
            "ffmpeg", "-v", "error", "-y",
            "-f", "lavfi", "-i", "color=c=red:s=320x180:r=30:d=3",
            "-f", "lavfi", "-i", "testsrc2=s=320x180:r=30:d=3",
            "-filter_complex", "[0][1]concat=n=2:v=1:a=0", "-c:v", "libx264", "-pix_fmt", "yuv420p", str(video),
        ],
        check=True,
    )  # fmt: skip
    subprocess.run(
        [
            "ffmpeg", "-v", "error", "-y",
            "-f", "lavfi", "-i", "anullsrc=r=16000:cl=mono:d=3",
            "-f", "lavfi", "-i", "sine=f=120:r=16000:d=3",
            "-filter_complex", "[0][1]concat=n=2:v=0:a=1", "-c:a", "pcm_s16le", str(audio),
        ],
        check=True,
    )  # fmt: skip
    out = subprocess.run(
        [sys.executable, "-m", "pitlane_workers.signals", "--video", str(video), "--audio", str(audio)],
        check=True,
        capture_output=True,
        text=True,
    ).stdout
    signals = json.loads(out)
    assert signals["fps"] == 1
    assert len(signals["energy"]) == 6
    assert len(signals["motion"]) == 6
    assert max(signals["energy"][:3]) < min(signals["energy"][3:])
    assert any(abs(t - 3.0) < 0.2 for t in signals["scenes"])
