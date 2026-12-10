#!/usr/bin/env bash
# Install, update or remove the Magic Mouse Gestures GNOME extension for the
# current user. The daemon itself is installed by ../install.sh.
#
#   ./install.sh               # from a clone
#   ./install.sh --uninstall
set -euo pipefail

UUID=magic-mouse-gestures@nadelacruz-00.github.io
DEST="${XDG_DATA_HOME:-$HOME/.local/share}/gnome-shell/extensions/$UUID"
DROP_IN="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user/magic-mouse-wayland-gestures.service.d/50-gnome-extension.conf"
FILES=(metadata.json extension.js prefs.js service.js)

say() { printf '\033[1m%s\033[0m\n' "$*"; }
die() { printf '\033[31merror:\033[0m %s\n' "$*" >&2; exit 1; }

command -v gnome-shell >/dev/null || die "GNOME Shell isn't installed."
version=$(gnome-shell --version | grep -oE '[0-9]+' | head -1)
[[ $version =~ ^[0-9]+$ ]] && (( version >= 50 )) || die "This extension needs GNOME 50 or newer (you have $version)."

if [[ ${1:-} == --uninstall ]]; then
    gnome-extensions disable "$UUID" 2>/dev/null || true
    rm -rf "$DEST"
    # Without the extension nothing keeps the drop-in in sync: remove it so
    # the daemon goes back to its own defaults.
    rm -f "$DROP_IN"
    rmdir "$(dirname "$DROP_IN")" 2>/dev/null || true
    systemctl --user daemon-reload 2>/dev/null || true
    say "Magic Mouse Gestures extension removed. Log out and back in to finish."
    say "Restart the daemon to use its defaults: systemctl --user restart magic-mouse-wayland-gestures.service"
    exit 0
fi

src=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
[[ -f $src/metadata.json && -f $src/service.js ]] || die "Run this script from the gnome-extension folder of a clone."
command -v glib-compile-schemas >/dev/null ||
    die "glib-compile-schemas is missing (on Debian/Ubuntu: sudo apt install libglib2.0-bin)."

rm -rf "$DEST"
mkdir -p "$DEST/schemas"
for f in "${FILES[@]}"; do cp "$src/$f" "$DEST/"; done
cp "$src"/schemas/*.gschema.xml "$DEST/schemas/"
glib-compile-schemas "$DEST/schemas"
say "Installed to $DEST"

if gnome-extensions info "$UUID" &>/dev/null; then
    gnome-extensions enable "$UUID"
    say "Enabled. If you were updating, log out and back in to load the new version."
else
    # GNOME only finds new extensions at login (on Wayland), so mark it
    # enabled for then.
    enabled=$(gsettings get org.gnome.shell enabled-extensions)
    if [[ $enabled != *"'$UUID'"* ]]; then
        if [[ $enabled == "@as []" || $enabled == "[]" ]]; then
            enabled="['$UUID']"
        else
            enabled="${enabled%]}, '$UUID']"
        fi
        gsettings set org.gnome.shell enabled-extensions "$enabled"
    fi
    say "Log out and back in, and the Magic Mouse toggle will be in Quick Settings."
fi
