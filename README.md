# Magic Mouse Wayland Gestures

Linux/Wayland integration for Apple Magic Mouse 2 that adds one-finger
scrolling, two-finger Back/Forward, kernel-native middle click, smooth
touchpad-style pinch zoom, and GNOME three-finger navigation.

> [!IMPORTANT]
> This is an experimental desktop integration, not a kernel driver. The first
> public release supports only the Bluetooth Magic Mouse 2 identified as
> `004C:0269`. This port also accepts the Magic Mouse USB-C (`0323`), which is
> untested; see the next section. Read the tested-platform and security notes before installing.

## This port: Magic Mouse USB-C on a kernel without hid_magicmouse

This fork of
[`Salacfrantisek/magic-mouse-wayland-gestures`](https://github.com/Salacfrantisek/magic-mouse-wayland-gestures)
targets an aarch64 tablet with Ubuntu 26.04, GNOME Shell 50.1 on Wayland, a
custom kernel (`7.3.6-sm8750-themojoman`) and an Apple Magic Mouse USB-C.

> [!WARNING]
> Product `0323` (Magic Mouse USB-C) is **not tested** by the upstream author
> and is **not yet tested on this machine**. The ID is accepted because the
> USB-C mouse uses the same touch report layout as the Magic Mouse 2, but treat
> it as experimental until a physical test passes.

### Supported device IDs

| Mouse | Connection | HID identity (bus:vendor:product) |
|---|---|---|
| Magic Mouse 2 (Lightning) | Bluetooth | `0005:004C:0269` (tested upstream) |
| Magic Mouse 2 (Lightning) | USB | vendor `05AC`, product `0269` (no touch reports over USB) |
| Magic Mouse USB-C | Bluetooth | `0005:004C:0323` (untested) |
| Magic Mouse USB-C | USB | `0003:05AC:0323` (no touch reports over USB) |

The udev rule grants hidraw access for `0005:004C:0269`, `0005:004C:0323` and
`0003:05AC:0323`. The daemon opens only a hidraw node whose `HID_ID` matches one
of these IDs exactly, and it accepts only touch reports with report ID `0x12`.

Touch gestures work over **Bluetooth only**. For a USB-connected Magic Mouse 2
or USB-C, `hid-magicmouse` does not turn on multitouch, so the USB hidraw node
sends no touch reports. The daemon therefore opens only a Bluetooth (`004C`)
node. If it finds only a USB node, it logs that touch gestures need Bluetooth
and keeps looking. When more than one node matches, it takes the lowest node
number (`hidraw2` before `hidraw10`).

### Kernel module: `kernel/build-module.sh`

The running kernel is built without `CONFIG_HID_MAGICMOUSE`, so the
`hid_magicmouse` driver (pointer, buttons, middle click and the scroll
parameters this project changes) is not available. `kernel/build-module.sh`
builds `hid-magicmouse.ko` out of tree from the kernel source tree that built
the running kernel and installs it to `/lib/modules/$(uname -r)/updates/`.
See [`kernel/README.md`](kernel/README.md).

- Rebuild and reinstall the module after **every** kernel update. A module
  for another kernel release does not load.
- `kernel/build-module.sh --remove` removes the `updates/` copy.
- `CONFIG_HID_MAGICMOUSE=m` was added to the kernel's `extra.config`, so future
  kernel packages should ship the driver. When they do, the script builds
  nothing; if an `updates/` copy still exists, it tells you to remove it.

`install.sh` now checks for the driver before it changes anything. If
`/sys/module/hid_magicmouse/parameters` is absent, it tries
`sudo modprobe hid_magicmouse`. If the driver is still absent, the installer
stops with an error that points to `kernel/build-module.sh`. Without this check
the kernel would keep its own scroll on while the service also adds userspace
scroll.

### Requirements for this port

- `python3-evdev` (`sudo apt install python3-evdev`). The installer stops if
  `import evdev` fails.
- The `hid_magicmouse` module (in-tree or from `kernel/build-module.sh`).

### Feature switches

These environment variables turn whole features on or off. Values `1`, `true`,
`yes` and `on` enable; `0`, `false`, `no` and `off` disable.

| Environment variable | Default | Meaning |
|---|---:|---|
| `NAVIGATION_ENABLED` | `true` | Two-finger Back/Forward |
| `PINCH_ENABLED` | `true` | Two-finger pinch zoom |
| `THREE_FINGER_ENABLED` | `true` | Three-finger GNOME workspace/overview gestures |
| `SWIPE_REVERSE` | `false` | Swap the Back/Forward direction |

Set them in a systemd drop-in, as shown in [Configuration](#configuration).

### Tablets with a tablet-mode switch

libinput treats the virtual "Magic Mouse Gesture Touchpad" as a built-in
touchpad. On a tablet or 2-in-1 that reports tablet mode (here the
`erhai Tablet Mode Switch`), libinput then suspends it, and every pinch and
three-finger gesture is dropped. `libinput debug-events --verbose` shows
`tablet-mode: suspending touchpad`. The installer therefore adds a
`ModelTabletModeNoSuspend=1` quirk for that device to
`/etc/libinput/local-overrides.quirks`, between `# BEGIN/END
magic-mouse-wayland-gestures` marker lines, and the uninstaller removes only
that block. GNOME Shell reads quirks when the session starts: log out and back
in after the first install.

### Service hardening and the ydotool socket

`ProtectHome=true` also hides `/run/user`, where the private ydotoold socket
lives, so ydotoold failed with `failed to bind socket: Permission denied` and
Back/Forward never worked. Both units use `ProtectHome=read-only`; the ydotool
unit adds `ReadWritePaths=%t`. The main unit sets `PYTHONUNBUFFERED=1` so its
messages reach the journal.

### GNOME extension

The `gnome-extension/` folder contains a GNOME Shell extension to change these
settings. The service has `ProtectHome=true` and cannot read `~/.config`, so
the extension gives the values to the daemon through a systemd drop-in,
`~/.config/systemd/user/magic-mouse-wayland-gestures.service.d/50-gnome-extension.conf`.
The daemon reads them when the user service starts again. See the extension's
own files for details. `uninstall.sh` removes that drop-in file (and
the drop-in folder only if it is then empty) and reloads systemd.

The MIT notice of the upstream projects is kept; see
[Credits and provenance](#credits-and-provenance).

## Features

| Input | Result |
|---|---|
| One-finger vertical or horizontal movement | Sticky-axis high-resolution scroll |
| Two-finger horizontal swipe | Back / Forward (`Alt+Left` / `Alt+Right`) |
| Two-finger spread or pinch | Native libinput/Wayland pinch gesture |
| Three-finger swipe left or right | Switch GNOME workspace |
| Three-finger swipe up | Open GNOME overview |
| Physical click with one finger in the center zone | Kernel-native middle click |
| Pointer movement and left/right click | Unchanged kernel behavior |

Pinch and navigation share a locked gesture arbiter. Once a two-finger contact
sequence becomes a pinch it cannot navigate, and once it becomes a swipe it
cannot turn into a pinch until both contacts lift.

## Exact tested setup

This is the configuration physically tested on 12 August 2026:

| Component | Tested value |
|---|---|
| Mouse | Apple Magic Mouse 2, Bluetooth/Lightning generation |
| HID identity | bus `0005`, vendor `004C`, product `0269`, device version `0192` |
| Connection | Bluetooth |
| Operating system | Ubuntu 26.04 LTS |
| Desktop | GNOME Shell 50.1 |
| Session | Wayland |
| Kernel | `7.0.0-28-generic` with the in-tree `hid_magicmouse` driver |
| libinput | 1.31.1 |
| Python | 3.14.4 with `python3-evdev` |

The tested mouse is product `0269`. It is not the newer USB-C revision, which
uses a different product ID. Color and printed model number do not affect the
HID match and were not used to identify the device.

The physical test covered pointer and left/right click, one-finger scrolling,
center-zone middle click, two-finger Back/Forward, pinch zoom, GNOME workspace
swipes, and the three-finger upward Overview gesture.

Unit tests cover the gesture state machines and virtual-device capability
boundaries. Other distributions, desktop environments, kernel versions, and
newer USB-C Magic Mouse revisions are not yet claimed as supported.

## What gets changed

The mouse firmware is not modified. The installer installs no out-of-tree or
DKMS mouse driver. (In this port, `kernel/build-module.sh` is a separate,
manual step for kernels that lack the in-tree driver.) The project changes only these host-side pieces:

| Layer | Change |
|---|---|
| Kernel module settings | `emulate_3button=1`, `emulate_scroll_wheel=0`, `scroll_acceleration=0`, `scroll_speed=22` |
| Physical device | Still handled by in-tree `hid_magicmouse` for pointer movement and all physical buttons |
| Touch reports | Read from the exact `004C:0269` hidraw device without grabbing it |
| One finger | Emitted through a scroll-only uinput device |
| Two-finger pinch | Emitted as two contacts on a gesture-only virtual touchpad |
| Three-finger swipe | Emitted as three translating contacts; GNOME decides workspace or Overview behavior |
| Back/Forward | Emitted as keyboard-only `Alt+Left` / `Alt+Right` through a private `ydotoold --mouse-off` socket |

The two virtual devices deliberately have no mouse buttons or pointer-motion
axes. If the userspace service stops, the physical pointer and clicks remain
kernel-controlled; only the added scrolling and gestures disappear.

## Why this design

The physical mouse remains owned by the in-tree Linux `hid_magicmouse` driver.
This project reads raw touch reports without grabbing the device and exposes
only the missing outputs:

```text
Magic Mouse 2
├── kernel hid_magicmouse → pointer + physical buttons + middle click
└── read-only hidraw touch reports
    ├── one finger → scroll-only uinput device
    ├── two-finger pinch → gesture-only multitouch uinput → libinput/Wayland
    ├── three-finger swipe → same gesture-only uinput → GNOME
    └── two-finger swipe → dedicated keyboard-only ydotoold → Alt+Left/Right
```

The scroll device has no pointer axes or buttons. The gesture device has no
relative axes or mouse buttons. A project-specific `ydotoold` runs with
`--mouse-off` and its own socket, so it cannot create a second virtual pointer
or modify another application's ydotool service.

The gesture adapter emits synthetic touchpad contacts. Two contacts change
distance for pinch. Three contacts keep their distance and move together for a
swipe. Applications and GNOME receive normal libinput gestures while the real
mouse continues to provide the pointer.

Apple Magic Trackpads normally appear as real touchpads in Linux and already
provide libinput gestures. This project is aimed at Magic Mouse 2. Do not add a
Trackpad or another Magic Mouse product ID without physical testing in a
separate branch.

## Requirements

- Linux with the in-tree `hid_magicmouse` module and its `emulate_3button`
  parameter
- A systemd user session and BlueZ (`bluetoothctl`)
- Python 3.8 or newer
- Python `evdev`
- `ydotool` / `ydotoold` with `--mouse-off` support
- `/dev/uinput`

Ubuntu/Debian dependencies:

```bash
sudo apt install python3 python3-evdev ydotool bluez
```

## Install

Do not run the installer itself with `sudo`; it requests privilege only for
project-owned system files and kernel parameters.

```bash
git clone https://github.com/Salacfrantisek/magic-mouse-wayland-gestures.git
cd magic-mouse-wayland-gestures
./install.sh
```

The installer is fail-safe around scroll ownership:

1. installs exact udev access rules and loads `uinput`;
2. proves the unprivileged user can create both limited virtual devices;
3. installs the runtime and user services;
4. records the original live kernel parameters;
5. enables middle click, reprobes only one unambiguous paired Magic Mouse;
6. disables kernel scroll only after preflight succeeds;
7. restores native live and persistent scroll settings if a later step fails.

The service is part of `graphical-session.target`, so a lingering user manager
cannot start it before the local desktop session exists. If logind grants
`/dev/uinput` access a few seconds late inside that session, the service waits
with bounded backoff instead of crashing; the dedicated ydotoold also retries
without a systemd start-rate limit.

If the paired device name does not contain `Magic Mouse`, automatic Bluetooth
reprobe is skipped. Power-cycle the mouse once after installation; the script
never falls back to disconnecting an arbitrary mouse.

### Files installed

```text
/opt/magic-mouse-wayland-gestures/magic_mouse_gestures.py
/etc/udev/rules.d/70-magic-mouse-wayland-gestures.rules
/etc/modprobe.d/99-magic-mouse-wayland-gestures.conf
/etc/modules-load.d/magic-mouse-wayland-gestures.conf
~/.config/systemd/user/magic-mouse-wayland-gestures.service
~/.config/systemd/user/magic-mouse-wayland-gestures-ydotool.service
```

The uniquely named modprobe file intentionally sorts late. The installer does
not overwrite a generic `/etc/modprobe.d/hid-magicmouse.conf`, but conflicting
third-party options should be removed or reconciled before installation.

## Verify

```bash
systemctl --user status magic-mouse-wayland-gestures.service
journalctl --user -u magic-mouse-wayland-gestures.service --no-pager
python3 /opt/magic-mouse-wayland-gestures/magic_mouse_gestures.py --check-uinput
python3 /opt/magic-mouse-wayland-gestures/magic_mouse_gestures.py --check-middle-click
libinput list-devices
```

The libinput listing should show `Magic Mouse Gesture Touchpad` with
`Capabilities: pointer gesture`.

## Configuration

Defaults are conservative and match the tested mouse:

| Environment variable | Default | Meaning |
|---|---:|---|
| `SCROLL_SPEED` | `22` | Scroll conversion speed (`0`–`63`) |
| `SCROLL_LOCK_RATIO` | `1.5` | Dominance required to select an axis |
| `SCROLL_LOCK_TIMEOUT` | `0.25` | Inactivity before axis unlock, seconds |
| `SCROLL_ACCEL_MAX` | `2.3` | Maximum repeated-stroke acceleration |
| `PINCH_THRESHOLD_MM` | `2.0` | Distance change before pinch locks |
| `PINCH_DOMINANCE` | `1.3` | Distance change versus centroid travel |
| `DEBUG` | unset | Set to `1` for verbose touch logging |

Use a systemd drop-in rather than editing the installed unit:

```bash
systemctl --user edit magic-mouse-wayland-gestures.service
```

Example:

```ini
[Service]
Environment=PINCH_THRESHOLD_MM=2.5
Environment=SCROLL_SPEED=20
```

Then run:

```bash
systemctl --user daemon-reload
systemctl --user restart magic-mouse-wayland-gestures.service
```

## Security model

Access is limited to the active local desktop session using udev `uaccess`.
The Magic Mouse hidraw node and `/dev/uinput` are not made world-writable and
the user is not added to the broad `input` group.

Any process that can write `/dev/uinput` can synthesize input events. This
capability is necessary for scroll and pinch output, so install only reviewed
code. The service runs unprivileged with systemd filesystem, privilege,
kernel-tunable, and executable-memory hardening.

## Uninstall and rollback

```bash
./uninstall.sh
```

Uninstall restores live native kernel scrolling and the default middle-click
setting, and removes only project-owned paths and services. It never changes
the shared `ydotool.service`. No kernel module is unloaded and pointer/left/
right-click behavior is never replaced.

If you need immediate manual scroll recovery:

```bash
echo 1 | sudo tee /sys/module/hid_magicmouse/parameters/emulate_scroll_wheel
systemctl --user stop magic-mouse-wayland-gestures.service
```

## Development

```bash
python3 -m pip install -r requirements-dev.txt
python3 -m pytest -q
python3 -m py_compile magic_mouse_gestures.py
ruff check .
bash -n install.sh uninstall.sh
```

The architecture invariants and regression history are documented in
[`SPEC.md`](SPEC.md). Further clean-host portability checks are tracked in
[`RELEASE_CHECKLIST.md`](RELEASE_CHECKLIST.md).

## Credits and provenance

This repository is a substantial derivative of Breno Perucchi's MIT-licensed
[`magic-mouse-gestures`](https://github.com/brenoperucchi/magic-mouse-gestures).
Its copyright notice is retained in [`LICENSE`](LICENSE).

Research into middle-click behavior and Magic Mouse 2 report layout also used
Ricardo Rodrigues' maintenance-mode
[`magicmouse-hid`](https://github.com/RicardoEPRodrigues/magicmouse-hid) and the
in-tree Linux `hid_magicmouse` implementation as technical references. No
kernel-driver source from those projects is included here.

See [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md) for the precise boundary
between derived code, external reference material, and new work.

## License

MIT. See [`LICENSE`](LICENSE).
