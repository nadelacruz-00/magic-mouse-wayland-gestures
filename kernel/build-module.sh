#!/usr/bin/env bash
#
# Build hid-magicmouse.ko for a kernel that ships without CONFIG_HID_MAGICMOUSE,
# from the source tree that built the running kernel, and install it to
# /lib/modules/<release>/updates/.
#
#   kernel/build-module.sh            # build, install, load
#   kernel/build-module.sh --build    # build only (no sudo)
#   kernel/build-module.sh --remove   # remove the updates/ copy
#
# KSRC selects the kernel tree (default ~/Development/oneplus-erhai-linux-wdt).
# The tree must be built already: it needs .config, Module.symvers and the
# generated headers. Its .config is never changed. The GPL driver source is
# copied into a temporary directory at build time and is not kept in this repo.
#
# Rebuild after every kernel update until the kernel package ships the driver
# (CONFIG_HID_MAGICMOUSE=m).
set -euo pipefail

KSRC=${KSRC:-$HOME/Development/oneplus-erhai-linux-wdt}
RELEASE=$(uname -r)
MODDIR=/lib/modules/$RELEASE
TARGET=$MODDIR/updates/hid-magicmouse.ko
HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)

say() { printf '\033[1m%s\033[0m\n' "$*"; }
warn() { printf '\033[33mwarning:\033[0m %s\n' "$*" >&2; }
die() { printf '\033[31merror:\033[0m %s\n' "$*" >&2; exit 1; }

[[ $EUID -ne 0 ]] || die "Run this script as your normal user. It uses sudo only to install."

in_tree_module() {
    find "$MODDIR/kernel" -name 'hid-magicmouse.ko*' -print -quit 2>/dev/null
}

builtin_driver() {
    grep -q 'hid-magicmouse' "$MODDIR/modules.builtin" 2>/dev/null
}

if [[ ${1:-} == --remove ]]; then
    if [[ -e $TARGET ]]; then
        sudo modprobe -r hid_magicmouse 2>/dev/null || true
        sudo rm -f "$TARGET"
        sudo depmod -a "$RELEASE"
        say "Removed $TARGET."
    else
        say "Nothing to remove: $TARGET does not exist."
    fi
    exit 0
fi

if [[ -n $(in_tree_module) ]] || builtin_driver; then
    warn "Kernel $RELEASE already ships hid-magicmouse."
    if [[ -e $TARGET ]]; then
        warn "The copy in updates/ overrides it. Remove that copy: $0 --remove"
    fi
    exit 0
fi

[[ -d $KSRC ]] || die "Kernel tree not found: $KSRC (set KSRC)."
for f in .config Module.symvers include/config/kernel.release \
         drivers/hid/hid-magicmouse.c drivers/hid/hid-ids.h; do
    [[ -e $KSRC/$f ]] || die "$KSRC/$f is missing. Build the kernel tree first."
done

TREE_RELEASE=$(<"$KSRC/include/config/kernel.release")
[[ $TREE_RELEASE == "$RELEASE" ]] ||
    die "Tree release $TREE_RELEASE does not match the running kernel $RELEASE."

# CONFIG_MODVERSIONS is off on this kernel, so nothing checks symbol CRCs at
# load time: a module built from a tree with a different config can load and
# corrupt memory. Stop unless the configs match or FORCE=1 is set.
RUNNING_CONFIG=
if [[ -r /proc/config.gz ]]; then
    RUNNING_CONFIG=/proc/config.gz
elif [[ -r /boot/config-$RELEASE ]]; then
    RUNNING_CONFIG=/boot/config-$RELEASE
fi
if [[ -z $RUNNING_CONFIG ]]; then
    [[ ${FORCE:-0} == 1 ]] ||
        die "Cannot read the running kernel config (/proc/config.gz or /boot/config-$RELEASE). Set FORCE=1 to build anyway."
    warn "Running kernel config not found. FORCE=1 is set: continuing without the config check."
elif ! cmp -s "$KSRC/.config" <(zcat -f "$RUNNING_CONFIG"); then
    [[ ${FORCE:-0} == 1 ]] ||
        die "$KSRC/.config differs from the running kernel config ($RUNNING_CONFIG). Set FORCE=1 to build anyway."
    warn "$KSRC/.config differs from the running kernel config. FORCE=1 is set: continuing."
fi

BUILD=$(mktemp -d)
trap 'rm -rf "$BUILD"' EXIT
cp "$HERE/Kbuild" "$KSRC/drivers/hid/hid-magicmouse.c" "$KSRC/drivers/hid/hid-ids.h" "$BUILD/"

say "Building hid-magicmouse.ko against $KSRC ($RELEASE)..."
make -C "$KSRC" M="$BUILD" -j"$(nproc)" modules >"$BUILD/build.log" 2>&1 ||
    { cat "$BUILD/build.log" >&2; die "Build failed."; }

VERMAGIC=$(modinfo -F vermagic "$BUILD/hid-magicmouse.ko" | xargs)
[[ ${VERMAGIC%% *} == "$RELEASE" ]] || die "Module vermagic $VERMAGIC does not match $RELEASE."
# Compare the full vermagic (SMP, preempt, mod_unload, arch) with a module of
# the running kernel.
REF_VERMAGIC=$(modinfo -F vermagic hid_generic 2>/dev/null | xargs || true)
if [[ -n $REF_VERMAGIC ]]; then
    [[ $VERMAGIC == "$REF_VERMAGIC" ]] ||
        die "Module vermagic '$VERMAGIC' does not match the running kernel's '$REF_VERMAGIC'."
else
    warn "No reference module (hid_generic) found: only the release in vermagic was checked."
fi
say "Built: vermagic $VERMAGIC"

if [[ ${1:-} == --build ]]; then
    mkdir -p "$HERE/out"
    cp "$BUILD/hid-magicmouse.ko" "$HERE/out/"
    say "Saved $HERE/out/hid-magicmouse.ko (not installed)."
    exit 0
fi

say "Installing to $TARGET (sudo)..."
sudo install -D -m 0644 "$BUILD/hid-magicmouse.ko" "$TARGET"
sudo depmod -a "$RELEASE"
sudo modprobe hid_magicmouse

if [[ -d /sys/module/hid_magicmouse ]]; then
    say "hid_magicmouse is loaded. A connected Magic Mouse moves to it on its own."
else
    die "modprobe ran, but hid_magicmouse is not loaded."
fi
