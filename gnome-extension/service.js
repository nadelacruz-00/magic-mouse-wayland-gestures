// Settings table, drop-in writer and a small systemd user-manager client.
// Only Gio and GLib here, so prefs.js can import this file too.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

export const UNIT = 'magic-mouse-wayland-gestures.service';
export const DROP_IN_NAME = '50-gnome-extension.conf';

// GSettings key -> daemon environment variable. The order here is the order
// of the lines in the drop-in.
export const SETTINGS = [
    {key: 'scroll-speed', env: 'SCROLL_SPEED', type: 'int', default: 22},
    {key: 'scroll-lock-ratio', env: 'SCROLL_LOCK_RATIO', type: 'double', default: 1.5},
    {key: 'scroll-lock-timeout', env: 'SCROLL_LOCK_TIMEOUT', type: 'double', default: 0.25},
    {key: 'scroll-accel-max', env: 'SCROLL_ACCEL_MAX', type: 'double', default: 2.3},
    {key: 'pinch-threshold-mm', env: 'PINCH_THRESHOLD_MM', type: 'double', default: 2.0},
    {key: 'pinch-dominance', env: 'PINCH_DOMINANCE', type: 'double', default: 1.3},
    {key: 'swipe-threshold', env: 'SWIPE_THRESHOLD', type: 'int', default: 200},
    {key: 'swipe-vertical-max', env: 'SWIPE_VERTICAL_MAX', type: 'int', default: 150},
    {key: 'swipe-time-max', env: 'SWIPE_TIME_MAX', type: 'double', default: 0.5},
    {key: 'swipe-velocity-min', env: 'SWIPE_VELOCITY_MIN', type: 'int', default: 200},
    {key: 'navigation-enabled', env: 'NAVIGATION_ENABLED', type: 'bool', default: true},
    {key: 'pinch-enabled', env: 'PINCH_ENABLED', type: 'bool', default: true},
    {key: 'three-finger-enabled', env: 'THREE_FINGER_ENABLED', type: 'bool', default: true},
    {key: 'swipe-reverse', env: 'SWIPE_REVERSE', type: 'bool', default: false},
    {key: 'debug', env: 'DEBUG', type: 'bool', default: false},
];

// JS number formatting does not follow the locale, so "1.5" never becomes
// "1,5". Rounding to 4 places drops float noise such as 0.30000000000000004.
export function formatValue(type, value) {
    switch (type) {
    case 'bool':
        return value ? '1' : '0';
    case 'int':
        return String(Math.round(Number(value)));
    case 'double': {
        const n = Number(value);
        if (!Number.isFinite(n))
            throw new Error(`not a number: ${value}`);
        return String(Number(n.toFixed(4)));
    }
    default:
        throw new Error(`unknown type ${type}`);
    }
}

// values: {key: value}; a missing key gets its default.
export function buildDropIn(values = {}) {
    const lines = [
        '# Written by the Magic Mouse Gestures GNOME extension. Do not edit:',
        '# change the settings in the extension preferences instead.',
        '[Service]',
    ];
    for (const s of SETTINGS) {
        const value = s.key in values ? values[s.key] : s.default;
        lines.push(`Environment=${s.env}=${formatValue(s.type, value)}`);
    }
    return `${lines.join('\n')}\n`;
}

export function readValues(settings) {
    const values = {};
    for (const s of SETTINGS) {
        if (s.type === 'bool')
            values[s.key] = settings.get_boolean(s.key);
        else if (s.type === 'int')
            values[s.key] = settings.get_int(s.key);
        else
            values[s.key] = settings.get_double(s.key);
    }
    return values;
}

export function dropInDir() {
    return GLib.build_filenamev([GLib.get_user_config_dir(), 'systemd', 'user', `${UNIT}.d`]);
}

export function dropInFile() {
    return Gio.File.new_for_path(GLib.build_filenamev([dropInDir(), DROP_IN_NAME]));
}

function _loadText(file) {
    return new Promise(resolve => {
        file.load_contents_async(null, (f, res) => {
            try {
                const [, bytes] = f.load_contents_finish(res);
                resolve(new TextDecoder().decode(bytes));
            } catch {
                resolve(null);
            }
        });
    });
}

// Write the drop-in atomically, only when the text is different.
// Resolves to true when the file changed.
export async function writeDropIn(text, file = dropInFile()) {
    if (await _loadText(file) === text)
        return false;
    const parent = file.get_parent();
    try {
        parent.make_directory_with_parents(null);
    } catch (e) {
        if (!e.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.EXISTS))
            throw e;
    }
    const bytes = new GLib.Bytes(new TextEncoder().encode(text));
    await new Promise((resolve, reject) => {
        file.replace_contents_bytes_async(bytes, null, false,
            Gio.FileCreateFlags.REPLACE_DESTINATION, null, (f, res) => {
                try {
                    f.replace_contents_finish(res);
                    resolve();
                } catch (e) {
                    reject(e);
                }
            });
    });
    return true;
}

export async function removeDropIn(file = dropInFile()) {
    return new Promise(resolve => {
        file.delete_async(GLib.PRIORITY_DEFAULT, null, (f, res) => {
            try {
                resolve(f.delete_finish(res));
            } catch {
                resolve(false);
            }
        });
    });
}

const BUS_NAME = 'org.freedesktop.systemd1';
const MANAGER_PATH = '/org/freedesktop/systemd1';
const MANAGER_IFACE = 'org.freedesktop.systemd1.Manager';
const UNIT_IFACE = 'org.freedesktop.systemd1.Unit';
const PROPS_IFACE = 'org.freedesktop.DBus.Properties';
const CALL_TIMEOUT = 10000; // ms

// Async client for the systemd user manager. No sync D-Bus calls, so it is
// safe to use inside GNOME Shell.
export class SystemdClient {
    constructor(unit = UNIT) {
        this.unit = unit;
        this._bus = Gio.DBus.session;
        this._subscription = 0;
        this._unitPath = null;
        this._destroyed = false;
    }

    _call(path, iface, method, params, replyType) {
        return new Promise((resolve, reject) => {
            this._bus.call(BUS_NAME, path, iface, method, params,
                replyType ? new GLib.VariantType(replyType) : null,
                Gio.DBusCallFlags.NONE, CALL_TIMEOUT, null, (bus, res) => {
                    try {
                        resolve(bus.call_finish(res));
                    } catch (e) {
                        reject(e);
                    }
                });
        });
    }

    _manager(method, params = null, replyType = null) {
        return this._call(MANAGER_PATH, MANAGER_IFACE, method, params, replyType);
    }

    reload() {
        return this._manager('Reload');
    }

    start() {
        return this._manager('StartUnit', new GLib.Variant('(ss)', [this.unit, 'replace']), '(o)');
    }

    stop() {
        return this._manager('StopUnit', new GLib.Variant('(ss)', [this.unit, 'replace']), '(o)');
    }

    restart() {
        return this._manager('RestartUnit', new GLib.Variant('(ss)', [this.unit, 'replace']), '(o)');
    }

    enable() {
        return this._manager('EnableUnitFiles',
            new GLib.Variant('(asbb)', [[this.unit], false, true]), '(ba(sss))');
    }

    disable() {
        return this._manager('DisableUnitFiles',
            new GLib.Variant('(asb)', [[this.unit], false]), '(a(sss))');
    }

    // 'enabled', 'disabled', 'static', ..., or 'not-installed' when systemd
    // does not know the unit file.
    async getUnitFileState() {
        try {
            const reply = await this._manager('GetUnitFileState',
                new GLib.Variant('(s)', [this.unit]), '(s)');
            return reply.deepUnpack()[0];
        } catch (e) {
            if (isNotFound(e))
                return 'not-installed';
            throw e;
        }
    }

    async unitPath() {
        if (!this._unitPath) {
            const reply = await this._manager('LoadUnit', new GLib.Variant('(s)', [this.unit]), '(o)');
            this._unitPath = reply.deepUnpack()[0];
        }
        return this._unitPath;
    }

    async _unitProperty(name) {
        const path = await this.unitPath();
        const reply = await this._call(path, PROPS_IFACE, 'Get',
            new GLib.Variant('(ss)', [UNIT_IFACE, name]), '(v)');
        return reply.deepUnpack()[0].deepUnpack();
    }

    // {active: 'active'|'inactive'|'failed'|..., load: 'loaded'|'not-found'|...}
    async getState() {
        const [active, load] = await Promise.all([
            this._unitProperty('ActiveState'),
            this._unitProperty('LoadState'),
        ]);
        return {active, load};
    }

    async isActive() {
        const {active} = await this.getState();
        return active === 'active' || active === 'activating' || active === 'reloading';
    }

    // Calls callback(activeState) when the unit's ActiveState changes.
    async watch(callback) {
        if (this._subscription)
            return;
        // systemd only sends unit signals to clients that subscribed. The
        // shell shares one bus connection, so after the first enable() the
        // subscription is still there and systemd says AlreadySubscribed.
        // Never Unsubscribe: other code in the process may need the signals.
        try {
            await this._manager('Subscribe');
        } catch (e) {
            if (!isAlreadySubscribed(e))
                logError(e, 'magic-mouse-gestures: Subscribe failed');
        }
        const path = await this.unitPath();
        if (this._destroyed || this._subscription)
            return;
        this._subscription = this._bus.signal_subscribe(BUS_NAME, PROPS_IFACE,
            'PropertiesChanged', path, null, Gio.DBusSignalFlags.NONE,
            (_bus, _sender, _path, _iface, _signal, params) => {
                const [iface, changed] = params.deepUnpack();
                if (iface === UNIT_IFACE && 'ActiveState' in changed)
                    callback(changed.ActiveState.deepUnpack());
            });
    }

    destroy() {
        this._destroyed = true;
        if (this._subscription) {
            this._bus.signal_unsubscribe(this._subscription);
            this._subscription = 0;
        }
    }
}

export function isAlreadySubscribed(e) {
    return e instanceof GLib.Error &&
        Gio.DBusError.get_remote_error(e) === 'org.freedesktop.systemd1.AlreadySubscribed';
}

export function isNotFound(e) {
    const name = e instanceof GLib.Error ? Gio.DBusError.get_remote_error(e) : null;
    return name === 'org.freedesktop.systemd1.NoSuchUnit' ||
        name === 'org.freedesktop.DBus.Error.FileNotFound' ||
        e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.NOT_FOUND);
}

// Text for the UI.
export function describeState(state) {
    if (!state || state.load === 'not-found')
        return 'Not installed';
    return {
        active: 'Running',
        activating: 'Starting',
        reloading: 'Running',
        deactivating: 'Stopping',
        inactive: 'Stopped',
        failed: 'Failed',
    }[state.active] ?? state.active;
}

// Supported mice in /sys/bus/hid/devices: BUS:VENDOR:PRODUCT.INSTANCE.
// Keep this the same as the KERNELS lines in
// udev/70-magic-mouse-wayland-gestures.rules: the daemon can open only those.
export const DEVICE_PREFIXES = [
    '0005:004C:0269',
    '0005:004C:0323',
    '0003:05AC:0323',
];

export function isSupportedHidName(name) {
    const upper = name.toUpperCase();
    return DEVICE_PREFIXES.some(p => upper.startsWith(`${p}.`));
}

// Resolves to true when a supported Magic Mouse is connected.
export function findMouse(dir = Gio.File.new_for_path('/sys/bus/hid/devices')) {
    return new Promise(resolve => {
        dir.enumerate_children_async('standard::name', Gio.FileQueryInfoFlags.NONE,
            GLib.PRIORITY_DEFAULT, null, (d, res) => {
                let enumerator;
                try {
                    enumerator = d.enumerate_children_finish(res);
                } catch {
                    resolve(false);
                    return;
                }
                const next = () => {
                    enumerator.next_files_async(64, GLib.PRIORITY_DEFAULT, null, (en, r) => {
                        let infos;
                        try {
                            infos = en.next_files_finish(r);
                        } catch {
                            infos = [];
                        }
                        if (infos.some(i => isSupportedHidName(i.get_name()))) {
                            en.close_async(GLib.PRIORITY_DEFAULT, null, null);
                            resolve(true);
                        } else if (infos.length === 0) {
                            en.close_async(GLib.PRIORITY_DEFAULT, null, null);
                            resolve(false);
                        } else {
                            next();
                        }
                    });
                };
                next();
            });
    });
}
