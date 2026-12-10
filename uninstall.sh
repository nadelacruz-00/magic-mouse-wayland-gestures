#!/usr/bin/env bash

set -Eeuo pipefail

PROJECT="magic-mouse-wayland-gestures"
INSTALL_DIR="/opt/$PROJECT"
USER_SERVICE_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
SERVICE_NAME="$PROJECT.service"
YDOTOOL_SERVICE_NAME="$PROJECT-ydotool.service"
UDEV_FILE="/etc/udev/rules.d/70-$PROJECT.rules"
LEGACY_UDEV_FILE="/etc/udev/rules.d/99-$PROJECT.rules"
MODPROBE_FILE="/etc/modprobe.d/99-$PROJECT.conf"
MODULES_LOAD_FILE="/etc/modules-load.d/$PROJECT.conf"
QUIRKS_FILE="/etc/libinput/local-overrides.quirks"
QUIRKS_BEGIN="# BEGIN $PROJECT"
QUIRKS_END="# END $PROJECT"
# Settings drop-in written by the project's GNOME extension (gnome-extension/).
EXTENSION_DROPIN_DIR="$USER_SERVICE_DIR/$SERVICE_NAME.d"
EXTENSION_DROPIN_FILE="$EXTENSION_DROPIN_DIR/50-gnome-extension.conf"

# Remove only the project block from the shared libinput quirks file. Delete
# the file only when nothing else is left in it.
remove_quirks() {
    local remaining
    sudo test -f "$QUIRKS_FILE" || return 0
    remaining="$(sudo cat "$QUIRKS_FILE" |
        awk -v b="$QUIRKS_BEGIN" -v e="$QUIRKS_END" '$0 == b { skip = 1; next } $0 == e { skip = 0; next } !skip')"
    if [[ -z "${remaining//[[:space:]]/}" ]]; then
        sudo rm -f "$QUIRKS_FILE"
        sudo rmdir "$(dirname "$QUIRKS_FILE")" 2>/dev/null || true
    else
        printf '%s\n' "$remaining" | sudo tee "$QUIRKS_FILE" >/dev/null
    fi
}

if [[ $EUID -eq 0 ]]; then
    echo "Do not run this uninstaller with sudo." >&2
    echo "Run it as your normal desktop user: ./uninstall.sh" >&2
    exit 1
fi

sudo -v

systemctl --user disable --now "$SERVICE_NAME" >/dev/null 2>&1 || true

# Restore the hid-magicmouse driver defaults changed by this project before
# removing files (drivers/hid/hid-magicmouse.c: emulate_scroll_wheel=true,
# scroll_acceleration=false, scroll_speed=32, emulate_3button=true).
for setting in emulate_scroll_wheel=1 scroll_acceleration=0 scroll_speed=32 emulate_3button=1; do
    parameter="/sys/module/hid_magicmouse/parameters/${setting%%=*}"
    if [[ -e $parameter ]]; then
        printf '%s\n' "${setting#*=}" | sudo tee "$parameter" >/dev/null
    fi
done

systemctl --user stop "$YDOTOOL_SERVICE_NAME" >/dev/null 2>&1 || true
unlink "$USER_SERVICE_DIR/$SERVICE_NAME" 2>/dev/null || true
unlink "$USER_SERVICE_DIR/$YDOTOOL_SERVICE_NAME" 2>/dev/null || true
# Remove only the project-owned extension drop-in; keep any user-made drop-ins.
if [[ -f "$EXTENSION_DROPIN_FILE" ]]; then
    unlink "$EXTENSION_DROPIN_FILE"
    rmdir "$EXTENSION_DROPIN_DIR" 2>/dev/null || true
fi
systemctl --user daemon-reload

sudo rm -f "$INSTALL_DIR/magic_mouse_gestures.py"
sudo rmdir "$INSTALL_DIR" 2>/dev/null || true
sudo rm -f "$UDEV_FILE" "$LEGACY_UDEV_FILE" "$MODPROBE_FILE" "$MODULES_LOAD_FILE"
remove_quirks
sudo udevadm control --reload-rules
sudo udevadm trigger --action=change --subsystem-match=misc --sysname-match=uinput || true
sudo udevadm trigger --action=change --subsystem-match=hidraw || true

echo "Uninstall complete. Native kernel scrolling and default click behavior are restored."
