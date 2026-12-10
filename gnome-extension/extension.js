import GLib from 'gi://GLib';
import GObject from 'gi://GObject';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import * as QuickSettings from 'resource:///org/gnome/shell/ui/quickSettings.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

import {
    SystemdClient, buildDropIn, describeState, findMouse, readValues, writeDropIn,
} from './service.js';

const SYNC_DELAY = 750; // ms after the last settings change

const MENU_SWITCHES = [
    ['navigation-enabled', 'Back/Forward'],
    ['pinch-enabled', 'Pinch Zoom'],
    ['three-finger-enabled', 'Three-Finger Gestures'],
    ['swipe-reverse', 'Reverse Swipe Direction'],
];

const MouseToggle = GObject.registerClass(
class MouseToggle extends QuickSettings.QuickMenuToggle {
    _init(extension) {
        super._init({
            title: 'Magic Mouse',
            iconName: 'input-mouse-symbolic',
            toggleMode: false,
        });
        this._extension = extension;
        this._settings = extension._settings;
        this._client = extension._client;
        this._state = null;
        this._mouse = null;
        this._settingsIds = [];

        this.menu.setHeader('input-mouse-symbolic', 'Magic Mouse', '');

        for (const [key, label] of MENU_SWITCHES) {
            const item = new PopupMenu.PopupSwitchMenuItem(label, this._settings.get_boolean(key));
            item.connect('toggled', (_item, state) => {
                if (this._settings.get_boolean(key) !== state)
                    this._settings.set_boolean(key, state);
            });
            this._settingsIds.push(this._settings.connect(`changed::${key}`,
                () => item.setToggleState(this._settings.get_boolean(key))));
            this.menu.addMenuItem(item);
        }

        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
        this.menu.addAction('Magic Mouse Settings', () => extension.openPreferences());

        this.connect('clicked', () => this._onClicked());
        this.menu.connect('open-state-changed', (_menu, open) => {
            if (open)
                this.refresh(true);
        });
        this.connect('destroy', () => {
            this._settingsIds.forEach(id => this._settings.disconnect(id));
            this._settingsIds = [];
            this._destroyed = true;
        });
    }

    async _onClicked() {
        try {
            if (this.checked)
                await this._client.stop();
            else
                await this._client.start();
        } catch (e) {
            logError(e, 'magic-mouse-gestures: could not start or stop the service');
            Main.notifyError('Magic Mouse', `Could not change the service: ${e.message}`);
        }
        this.refresh(false);
    }

    setActiveState(active) {
        if (this._destroyed)
            return;
        this._state = {...this._state ?? {load: 'loaded'}, active};
        this._update();
    }

    async refresh(scanMouse) {
        let state = null;
        try {
            state = await this._client.getState();
        } catch (e) {
            state = null; // unit not installed or systemd not reachable
        }
        let mouse = this._mouse;
        if (scanMouse)
            mouse = await findMouse();
        if (this._destroyed)
            return;
        this._state = state;
        this._mouse = mouse;
        this._update();
    }

    _update() {
        const state = describeState(this._state);
        const active = this._state?.active;
        this.checked = active === 'active' || active === 'activating' || active === 'reloading';
        let mouse = '';
        if (this._mouse === true)
            mouse = 'Mouse connected';
        else if (this._mouse === false)
            mouse = 'No mouse';
        const subtitle = mouse ? `${state} · ${mouse}` : state;
        this.subtitle = subtitle;
        this.menu.setHeader('input-mouse-symbolic', 'Magic Mouse', subtitle);
    }
});

const Indicator = GObject.registerClass(
class Indicator extends QuickSettings.SystemIndicator {
    _init(extension) {
        super._init();
        this.toggle = new MouseToggle(extension);
        this.quickSettingsItems.push(this.toggle);
    }

    destroy() {
        this.quickSettingsItems.forEach(item => item.destroy());
        this.quickSettingsItems = [];
        super.destroy();
    }
});

export default class MagicMouseGesturesExtension extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._client = new SystemdClient();
        this._syncId = 0;
        // One object for each enable() cycle. A sync from an earlier cycle
        // sees that it is no longer current and stops after its await.
        // _syncChain and _needsReload are kept across cycles, so a new
        // cycle waits for an old sync and still does a reload it skipped.
        this._cycle = {queued: false};
        this._syncChain ??= Promise.resolve();
        this._needsReload ??= false;

        this._indicator = new Indicator(this);
        Main.panel.statusArea.quickSettings.addExternalIndicator(this._indicator);

        // The extension is the only writer of the drop-in.
        this._settingsId = this._settings.connect('changed', () => this._queueSync());
        this._sync();

        const client = this._client;
        client.watch(active => {
            if (this._client === client)
                this._indicator?.toggle.setActiveState(active);
        }).catch(e => logError(e, 'magic-mouse-gestures: cannot watch the service'));
        this._indicator.toggle.refresh(true);
    }

    disable() {
        if (this._syncId) {
            GLib.source_remove(this._syncId);
            this._syncId = 0;
        }
        this._cycle = null;
        this._settings.disconnect(this._settingsId);
        this._settingsId = 0;
        this._client.destroy();
        this._client = null;
        this._indicator.destroy();
        this._indicator = null;
        this._settings = null;
    }

    _queueSync() {
        if (this._syncId)
            GLib.source_remove(this._syncId);
        this._syncId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, SYNC_DELAY, () => {
            this._syncId = 0;
            this._sync();
            return GLib.SOURCE_REMOVE;
        });
    }

    // Write the drop-in from the current settings; if it changed, reload
    // systemd and restart the service when it runs. Syncs run one at a time
    // in a chain. A change during a sync queues one more sync; more changes
    // before that one starts do not queue more.
    _sync() {
        const cycle = this._cycle;
        if (!cycle || cycle.queued)
            return;
        cycle.queued = true;
        this._syncChain = this._syncChain.then(() => this._runSync(cycle));
    }

    async _runSync(cycle) {
        cycle.queued = false;
        const current = () => this._cycle === cycle;
        if (!current())
            return;
        const settings = this._settings;
        const client = this._client;
        try {
            if (await writeDropIn(buildDropIn(readValues(settings))))
                this._needsReload = true;
            // Kept until systemd has the new file, so a failed or skipped
            // reload is tried again on the next sync.
            if (!this._needsReload || !current())
                return;
            await client.reload();
            if (!current())
                return;
            if (await client.isActive().catch(() => false) && current())
                await client.restart();
            if (current())
                this._needsReload = false;
        } catch (e) {
            logError(e, 'magic-mouse-gestures: could not apply settings');
        }
    }
}
