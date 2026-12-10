from unittest.mock import Mock, patch

import pytest

import magic_mouse_gestures as gestures


def make_touch(touch_id: int, x: int, y: int = 1000) -> gestures.Touch:
    return gestures.Touch(
        id=touch_id, x=x, y=y, major=10, minor=10, size=10, orientation=0, state=4
    )


def run(samples, features, times):
    state = gestures.GestureState()
    scroll_filter = gestures.ScrollAxisLock()
    scroll_emitter = Mock()
    gesture_emitter = Mock()
    gesture_emitter.update_three_finger.return_value = False
    arbiter = gestures.TwoFingerGestureArbiter(threshold_mm=2.0)
    key_sender = Mock(return_value=True)
    results = []
    with patch.object(gestures.time, "monotonic", side_effect=times):
        for touches in samples:
            results.append(
                gestures.process_touches(
                    touches,
                    state,
                    scroll_filter,
                    scroll_emitter,
                    arbiter,
                    gesture_emitter,
                    key_sender,
                    features,
                )
            )
    return results, gesture_emitter, key_sender


SWIPE_RIGHT = [
    [make_touch(0, 1000), make_touch(1, 2000)],
    [make_touch(0, 1400), make_touch(1, 2400)],
]
SWIPE_LEFT = [
    [make_touch(0, 1400), make_touch(1, 2400)],
    [make_touch(0, 1000), make_touch(1, 2000)],
]
PINCH = [
    [make_touch(0, 1000), make_touch(1, 2000)],
    [make_touch(0, 900), make_touch(1, 2100)],
]


@pytest.mark.parametrize(
    "samples,reverse,key",
    [
        (SWIPE_RIGHT, False, gestures.KEY_LEFT),
        (SWIPE_LEFT, False, gestures.KEY_RIGHT),
        (SWIPE_RIGHT, True, gestures.KEY_RIGHT),
        (SWIPE_LEFT, True, gestures.KEY_LEFT),
    ],
)
def test_swipe_reverse_swaps_back_and_forward(samples, reverse, key):
    _, _, key_sender = run(
        samples, gestures.Features(swipe_reverse=reverse), [1.0, 1.0, 1.2, 1.2]
    )

    key_sender.assert_called_once_with(key)


def test_navigation_off_sends_no_key_but_still_locks_out_pinch():
    # After the swipe, the same two fingers spread by far more than 2 mm.
    # Only the swipe lock keeps this from becoming a pinch.
    spread = [[make_touch(0, 900), make_touch(1, 2500)]]
    samples = SWIPE_RIGHT + spread
    results, emitter, key_sender = run(
        samples, gestures.Features(navigation=False), [1.0, 1.0, 1.2, 1.2, 1.3, 1.3]
    )

    assert results[1] == "swipe_right"
    key_sender.assert_not_called()
    emitter.begin.assert_not_called()
    emitter.update.assert_not_called()


def test_pinch_off_emits_nothing_and_does_not_navigate():
    results, emitter, key_sender = run(
        PINCH, gestures.Features(pinch=False), [1.0, 1.0, 1.2]
    )

    assert results[-1] is None
    emitter.begin.assert_not_called()
    emitter.update.assert_not_called()
    key_sender.assert_not_called()


def test_pinch_on_by_default():
    _, emitter, _ = run(PINCH, gestures.Features(), [1.0, 1.0, 1.2])

    emitter.begin.assert_called_once()


def test_three_finger_switch_is_passed_to_emitter():
    touches = [make_touch(0, 800), make_touch(1, 1600), make_touch(2, 2400)]
    _, emitter, _ = run([touches], gestures.Features(three_finger=False), [1.0] * 4)

    emitter.update_three_finger.assert_called_once_with(touches, emit=False)


def three_touches(x_offset: int = 0):
    return [make_touch(i, 800 + 800 * i + x_offset) for i in range(3)]


def test_three_finger_off_owns_sequence_without_output():
    fake_device = Mock()
    emitter = gestures.GestureEmitter(device_factory=Mock(return_value=fake_device))
    fake_device.reset_mock()

    assert emitter.update_three_finger(three_touches(), emit=False)
    assert emitter.update_three_finger(three_touches(x_offset=300), emit=False)
    # One finger lifts: the sequence stays owned, so pinch cannot start.
    assert emitter.update_three_finger(three_touches()[:2], emit=False)
    assert emitter.update_three_finger([], emit=False)
    assert not emitter.update_three_finger([], emit=False)

    fake_device.write.assert_not_called()
    assert not emitter.three_finger_active


@pytest.mark.parametrize(
    "value,expected",
    [("1", True), ("true", True), ("on", True), ("0", False), ("no", False),
     ("off", False), ("", None), ("maybe", None)],
)
def test_get_env_bool(monkeypatch, value, expected):
    monkeypatch.setenv("MMG_TEST_BOOL", value)
    for default in (True, False):
        want = default if expected is None else expected
        assert gestures.get_env_bool("MMG_TEST_BOOL", default) is want
