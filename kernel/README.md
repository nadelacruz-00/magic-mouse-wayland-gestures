# kernel/: out-of-tree `hid-magicmouse.ko`

Use this only if your kernel is built without `CONFIG_HID_MAGICMOUSE`. Then the
`hid_magicmouse` driver is missing, and `install.sh` stops with an error.

`build-module.sh` builds `hid-magicmouse.ko` from the kernel source tree that
built the running kernel and installs it to
`/lib/modules/$(uname -r)/updates/hid-magicmouse.ko`. It copies the GPL driver
source (`drivers/hid/hid-magicmouse.c`, `hid-ids.h`) into a temporary folder for
the build. This repository does not keep a copy of that source.

## Requirements

- A built kernel tree (`.config`, `Module.symvers`, generated headers) whose
  `include/config/kernel.release` is the same as `uname -r`.
- The tree's `.config` must be the same as the running kernel config
  (`/proc/config.gz` or `/boot/config-$(uname -r)`). This kernel has
  `CONFIG_MODVERSIONS` off, so a config mismatch is not caught at load time and
  the script stops. `FORCE=1` overrides this check (not recommended). The
  module's full vermagic must also match `hid_generic`.
- `KSRC=<path>` if the tree is not at the default path
  (`~/Development/oneplus-erhai-linux-wdt`).
- Run as your normal user. The script uses `sudo` only to install, run
  `depmod` and load the module.

## Use

```bash
kernel/build-module.sh            # build, install to updates/, load the module
kernel/build-module.sh --build    # build only, save to kernel/out/ (no sudo)
kernel/build-module.sh --remove   # unload and remove the updates/ copy
```

Then run `./install.sh`.

## After a kernel update

A module works only for the kernel release that it was built for. After
**every** kernel update, build the new kernel tree and run
`kernel/build-module.sh` again.

`CONFIG_HID_MAGICMOUSE=m` was added to the kernel's `extra.config`, so future
kernel packages should include the driver. When the running kernel already has
`hid-magicmouse`, the script builds nothing. If an old `updates/` copy is still
there, it tells you to remove it with `--remove`, because that copy overrides
the packaged driver.
