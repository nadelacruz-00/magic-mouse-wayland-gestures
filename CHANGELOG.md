# Changelog

## Unreleased

- Port: accept the Magic Mouse USB-C (product `0323`, Bluetooth `004C` and USB
  `05AC`) in the daemon and udev rule. Not yet physically tested.
- Port: match the hidraw device by exact `HID_ID` and accept only touch reports
  with report ID `0x12`.
- Port: open only a Bluetooth hidraw node (USB nodes send no touch reports) and
  pick the lowest node number. Log a hint when only a USB node is present.
- `DEBUG` now also accepts `on` and ignores surrounding whitespace, like the
  other boolean switches.
- Port: add `NAVIGATION_ENABLED`, `PINCH_ENABLED`, `THREE_FINGER_ENABLED` and
  `SWIPE_REVERSE` environment switches.
- Port: add `kernel/build-module.sh` to build `hid-magicmouse.ko` out of tree for
  kernels without `CONFIG_HID_MAGICMOUSE`.
- Installer loads `hid_magicmouse` with `modprobe` if needed and stops before
  any change if the driver is still absent.
- Uninstaller removes the GNOME extension's systemd drop-in
  `50-gnome-extension.conf` and reloads the user manager.

- Order the Magic Mouse udev rule before systemd seat ACL processing.
- Start the gesture pipeline only as part of the local graphical session.

## 0.1.0 - 2026-08-12

- Preserve kernel-native pointer movement and physical buttons.
- Add one-finger high-resolution scroll with sticky axis locking.
- Add mutually exclusive two-finger Back/Forward and native Wayland pinch.
- Add native three-finger GNOME workspace and overview gestures.
- Enable kernel-native center-zone middle click.
- Add isolated uinput capability boundaries and regression tests.
- Add transactional installation, least-privilege udev rules, safe uninstall,
  service hardening, and explicit upstream provenance.
- Tolerate delayed boot-time uinput ACLs without traceback or service restart.
