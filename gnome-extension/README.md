# Magic Mouse Gestures – GNOME Shell extension

A Quick Settings toggle and a preferences window for the
`magic-mouse-wayland-gestures` daemon (GNOME Shell 50).

- **Quick Settings → Magic Mouse**: turns the service on and off now. The
  subtitle shows the service state and whether a supported Magic Mouse
  (0269 or USB-C 0323, Bluetooth or USB) is connected. The menu has switches
  for Back/Forward, Pinch Zoom, Three-Finger Gestures and Reverse Swipe
  Direction, and opens the settings.
- **Settings**: service status, Start at Login, Restart; the gesture
  switches; scroll, pinch and swipe tuning; debug log; Reset to Defaults.

## Install

Install the daemon first (`../install.sh`), then:

    ./install.sh              # copy to ~/.local/share/gnome-shell/extensions, compile the schema, enable
    ./install.sh --uninstall  # disable, remove the extension and its drop-in, daemon-reload

On Wayland, log out and back in after a first install or an update.

## How settings reach the daemon

The daemon reads its settings from environment variables, and its unit has
`ProtectHome=true`, so it cannot read files in your home folder. The
extension writes the settings to a systemd drop-in:

    ~/.config/systemd/user/magic-mouse-wayland-gestures.service.d/50-gnome-extension.conf

The extension is the only writer of this file. 750 ms after the last change
it writes the file (only when the text is different), runs
`daemon-reload` and restarts the service if it is running. When the
extension is off, changes in the settings window are saved but go to the
daemon only when the extension is on again. Do not edit the drop-in by hand:
the extension overwrites it.

## Limits

- Kernel options are not managed: the `hid-magicmouse` module, its
  `modprobe` options (`scroll_speed`, `emulate_3button` and others) and the udev rules stay
  as `../install.sh` set them.
- The extension does not install or update the daemon. If the service is not
  installed, the toggle shows "Not installed".
- Settings not in the schema (`SCROLL_COOLDOWN`, `MIN_FINGERS`,
  `MAX_FINGERS`, `YDOTOOL_SOCKET`) keep their values from the unit file.

## Tests

    gjs -m tests/dropin-test.js

    S=$(mktemp -d); cp -r metadata.json prefs.js service.js schemas $S/
    glib-compile-schemas --strict $S/schemas
    GI_TYPELIB_PATH=/usr/lib/gnome-shell/girepository-1.0 LD_LIBRARY_PATH=/usr/lib/gnome-shell \
        GSETTINGS_BACKEND=memory GSETTINGS_SCHEMA_DIR=$S/schemas:/usr/share/glib-2.0/schemas \
        gjs -m tests/prefs-screenshot.js $S out-dir
