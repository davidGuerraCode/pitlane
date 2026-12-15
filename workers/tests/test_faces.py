from pitlane_workers.faces import parse_range, sample_times


def test_samples_five_times_a_second_inside_the_range():
    assert sample_times(10.0, 11.0, rate=5) == [10.0, 10.2, 10.4, 10.6, 10.8]


def test_samples_each_range_of_a_story_clip():
    assert sample_times(0.0, 0.4, rate=5) + sample_times(5.0, 5.4, rate=5) == [0.0, 0.2, 5.0, 5.2]


def test_parses_a_range_argument():
    assert parse_range("400:430.5") == (400.0, 430.5)
