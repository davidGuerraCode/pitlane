import numpy as np

from pitlane_workers.signals import normalize_p95, per_second_energy, per_second_mean


def test_energy_is_zero_in_silence_and_one_at_full_scale():
    rate = 16000
    silence = np.zeros(2 * rate)
    full = np.where(np.arange(2 * rate) % 2 == 0, 1.0, -1.0)  # square wave: RMS 0 dBFS
    assert per_second_energy(np.concatenate([silence, full]), rate) == [0.0, 0.0, 1.0, 1.0]


def test_energy_counts_a_trailing_partial_second():
    rate = 100
    assert len(per_second_energy(np.full(250, 0.5), rate)) == 3


def test_normalize_p95_caps_at_one_and_keeps_zero():
    # One outlier (a door slam) must not squash the rest: p95 of this series is 0.2.
    out = normalize_p95([0.0, 0.1] + [0.2] * 97 + [5.0])
    assert out[0] == 0.0
    assert max(out) == 1.0
    assert out[1] == 0.5  # 0.1 / p95 (0.2)


def test_normalize_p95_of_all_zero_stays_zero():
    assert normalize_p95([0.0, 0.0]) == [0.0, 0.0]


def test_per_second_mean_groups_frames_by_second():
    # 30 fps: frames 0-29 are second 0, 30-59 second 1, 60-64 a partial second 2.
    values = [1.0] * 30 + [3.0] * 30 + [5.0] * 5
    assert per_second_mean(values, fps=30, seconds=3) == [1.0, 3.0, 5.0]


def test_per_second_mean_fills_seconds_without_frames_with_zero():
    assert per_second_mean([2.0] * 30, fps=30, seconds=2) == [2.0, 0.0]
