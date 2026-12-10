from pathlib import Path

import pytest

import magic_mouse_gestures as gestures


def write_hidraw(root: Path, node: str, hid_id: str) -> None:
    device = root / node / "device"
    device.mkdir(parents=True)
    (device / "uevent").write_text(
        f"DRIVER=magicmouse\nHID_ID={hid_id}\nHID_NAME=Magic Mouse\n", encoding="ascii"
    )


@pytest.mark.parametrize(
    "hid_id,expected",
    [
        ("0005:0000004C:00000323", (0x004C, 0x0323)),
        ("0003:000005AC:00000323", (0x05AC, 0x0323)),
        ("0005:0000004C:00000269", (0x004C, 0x0269)),
    ],
)
def test_parse_hid_id_reads_exact_vendor_and_product(hid_id, expected):
    assert gestures.parse_hid_id(f"DRIVER=x\nHID_ID={hid_id}\n") == expected


def test_parse_hid_id_without_line_returns_none():
    assert gestures.parse_hid_id("DRIVER=x\nHID_NAME=Magic Mouse\n") is None


@pytest.mark.parametrize(
    "hid_id",
    [
        "0005:0000004C:00000323",  # Magic Mouse USB-C over Bluetooth
        "0005:0000004C:00000269",  # Magic Mouse 2 over Bluetooth
    ],
)
def test_find_hidraw_device_matches_supported_mice(tmp_path: Path, hid_id: str):
    write_hidraw(tmp_path, "hidraw0", "0005:000022D9:00003869")
    write_hidraw(tmp_path, "hidraw3", hid_id)

    assert gestures.find_hidraw_device(str(tmp_path)) == "/dev/hidraw3"


@pytest.mark.parametrize(
    "hid_id",
    [
        "0003:000005AC:00000323",  # Magic Mouse USB-C over USB
        "0003:000005AC:00000269",  # Magic Mouse 2 over USB
    ],
)
def test_find_hidraw_device_skips_usb_node_without_touch_reports(tmp_path: Path, hid_id: str):
    write_hidraw(tmp_path, "hidraw3", hid_id)

    assert gestures.find_hidraw_device(str(tmp_path)) is None
    assert gestures.list_magic_mouse_hidraw(str(tmp_path)) == [
        ("/dev/hidraw3", gestures.parse_hid_id(f"HID_ID={hid_id}"))
    ]


def test_find_hidraw_device_prefers_bluetooth_over_lower_usb_node(tmp_path: Path):
    write_hidraw(tmp_path, "hidraw2", "0003:000005AC:00000323")
    write_hidraw(tmp_path, "hidraw10", "0005:0000004C:00000323")

    assert gestures.find_hidraw_device(str(tmp_path)) == "/dev/hidraw10"


def test_list_magic_mouse_hidraw_uses_numeric_node_order(tmp_path: Path):
    write_hidraw(tmp_path, "hidraw10", "0005:0000004C:00000323")
    write_hidraw(tmp_path, "hidraw2", "0005:0000004C:00000269")

    assert [path for path, _ in gestures.list_magic_mouse_hidraw(str(tmp_path))] == [
        "/dev/hidraw2",
        "/dev/hidraw10",
    ]
    assert gestures.find_hidraw_device(str(tmp_path)) == "/dev/hidraw2"


@pytest.mark.parametrize(
    "hid_id",
    [
        "0005:0000004C:00000265",  # Magic Trackpad 2 (Bluetooth)
        "0005:0000004C:0000029C",  # Magic Keyboard
        "0005:000022D9:00000323",  # other vendor, same product number
        "0005:00000323:0000004C",  # IDs swapped: substring match would pass
    ],
)
def test_find_hidraw_device_rejects_other_devices(tmp_path: Path, hid_id: str):
    write_hidraw(tmp_path, "hidraw0", hid_id)

    assert gestures.find_hidraw_device(str(tmp_path)) is None


def touch_bytes(x: int, y: int, touch_id: int = 0, state: int = 4) -> bytes:
    return bytes([
        x & 0xFF,
        ((x >> 8) & 0x0F) | ((y & 0x0F) << 4),
        (y >> 4) & 0xFF,
        10,
        10,
        (10 & 0x3F) | ((touch_id & 0x03) << 6),
        (touch_id >> 2) & 0x03,
        state << 4,
    ])


def test_parse_report_reads_touch_report():
    report = bytes([0x12]) + bytes(13) + touch_bytes(1000, 500, touch_id=1)

    touches = gestures.parse_report(report)

    assert [(t.id, t.x, t.y) for t in touches] == [(1, 1000, 500)]


def test_parse_report_ignores_other_report_ids():
    report = bytes([0x90]) + bytes(13) + touch_bytes(1000, 500)

    assert gestures.parse_report(report) == []


def test_udev_rule_grants_usb_c_mouse_on_both_buses():
    repo_root = Path(__file__).resolve().parents[1]
    rules = (repo_root / "udev" / "70-magic-mouse-wayland-gestures.rules").read_text(
        encoding="utf-8"
    )
    for kernels in ("0005:004C:0323.*", "0003:05AC:0323.*"):
        line = next(line for line in rules.splitlines() if f'KERNELS=="{kernels}"' in line)
        assert 'MODE="0660"' in line
        assert 'TAG+="uaccess"' in line
