import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';

import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import {SETTINGS, SystemdClient, describeState} from './service.js';

// Spin rows: [key, title, subtitle, step, digits]. Ranges come from the schema.
const SCROLL_ROWS = [
    ['scroll-speed', 'Speed', 'Higher is faster', 1, 0],
    ['scroll-lock-ratio', 'Axis Lock Ratio', 'How much one direction must lead before scrolling locks to it', 0.1, 1],
    ['scroll-lock-timeout', 'Axis Lock Timeout', 'Seconds the lock is kept after scrolling stops', 0.05, 2],
    ['scroll-accel-max', 'Maximum Acceleration', 'Highest speed-up for fast scrolling', 0.1, 1],
];
const PINCH_ROWS = [
    ['pinch-threshold-mm', 'Threshold', 'Millimetres the fingers must move apart or together', 0.1, 1],
    ['pinch-dominance', 'Dominance', 'How much pinching must lead scrolling to count', 0.1, 1],
];
const SWIPE_ROWS = [
    ['swipe-threshold', 'Threshold', 'Minimum sideways movement', 10, 0],
    ['swipe-vertical-max', 'Vertical Maximum', 'Most up-and-down movement a swipe may have', 10, 0],
    ['swipe-time-max', 'Time Maximum', 'Longest swipe, in seconds', 0.05, 2],
    ['swipe-velocity-min', 'Minimum Velocity', 'Slowest sideways speed that still counts', 50, 0],
];
const GESTURE_ROWS = [
    ['navigation-enabled', 'Back/Forward', 'Swipe two fingers sideways to go back and forward'],
    ['pinch-enabled', 'Pinch Zoom', 'Pinch two fingers to zoom'],
    ['three-finger-enabled', 'Three-Finger Gestures', 'Three-finger swipes for workspaces and the overview'],
    ['swipe-reverse', 'Reverse Swipe Direction', 'Swap the back and forward directions'],
];

export default class MagicMouseGesturesPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        window._settings = settings;
        window.set_default_size(620, 760);
        window.set_search_enabled(true);

        const client = new SystemdClient();
        window.connect('close-request', () => {
            client.destroy();
            return false;
        });

        window.add(this._generalPage(window, settings, client));
        window.add(this._tuningPage(settings));
    }

    _generalPage(window, settings, client) {
        const page = new Adw.PreferencesPage({name: 'general', title: 'General', icon_name: 'input-mouse-symbolic'});

        const banner = new Adw.Banner({
            title: 'The extension is off. Changes here apply to the mouse only when it is on.',
            revealed: false,
        });
        page.add(this._bannerGroup(banner));
        this._watchEnabled(window, banner);

        // Service
        const service = new Adw.PreferencesGroup({title: 'Service'});
        page.add(service);

        const status = new Adw.ActionRow({title: 'Status', subtitle: '…'});
        const restart = new Gtk.Button({label: 'Restart', valign: Gtk.Align.CENTER});
        status.add_suffix(restart);
        service.add(status);

        const login = new Adw.SwitchRow({title: 'Start at Login'});
        service.add(login);

        let updating = false;
        const refresh = async () => {
            let state = null;
            let fileState = 'not-installed';
            try {
                [state, fileState] = await Promise.all([client.getState(), client.getUnitFileState()]);
            } catch (e) {
                state = null;
            }
            const installed = state && state.load !== 'not-found';
            status.subtitle = describeState(state);
            restart.sensitive = !!installed;
            login.sensitive = !!installed;
            updating = true;
            login.active = fileState === 'enabled';
            updating = false;
        };
        restart.connect('clicked', async () => {
            try {
                await client.restart();
            } catch (e) {
                this._toast(window, `Could not restart: ${e.message}`);
            }
            refresh();
        });
        login.connect('notify::active', async () => {
            if (updating)
                return;
            try {
                if (login.active)
                    await client.enable();
                else
                    await client.disable();
                await client.reload();
            } catch (e) {
                this._toast(window, `Could not change start at login: ${e.message}`);
            }
            refresh();
        });
        client.watch(() => refresh()).catch(() => {});
        refresh();

        // Gestures
        const gestures = new Adw.PreferencesGroup({title: 'Gestures'});
        page.add(gestures);
        for (const [key, title, subtitle] of GESTURE_ROWS)
            gestures.add(this._switchRow(settings, key, title, subtitle));

        return page;
    }

    _tuningPage(settings) {
        const page = new Adw.PreferencesPage({name: 'tuning', title: 'Tuning', icon_name: 'preferences-other-symbolic'});
        const groups = [
            ['Scroll', SCROLL_ROWS],
            ['Pinch', PINCH_ROWS],
            ['Swipe', SWIPE_ROWS],
        ];
        for (const [title, rows] of groups) {
            const group = new Adw.PreferencesGroup({title});
            page.add(group);
            for (const row of rows)
                group.add(this._spinRow(settings, ...row));
        }

        // Advanced
        const advanced = new Adw.PreferencesGroup({title: 'Advanced'});
        page.add(advanced);
        advanced.add(this._switchRow(settings, 'debug', 'Debug Log',
            'The service writes gesture details to the journal'));

        const reset = new Adw.ActionRow({title: 'Reset to Defaults', subtitle: 'Put every setting back to its default'});
        const resetButton = new Gtk.Button({label: 'Reset', valign: Gtk.Align.CENTER});
        resetButton.add_css_class('destructive-action');
        resetButton.connect('clicked', () => {
            for (const {key} of SETTINGS)
                settings.reset(key);
        });
        reset.add_suffix(resetButton);
        reset.activatable_widget = resetButton;
        advanced.add(reset);

        return page;
    }

    _bannerGroup(banner) {
        const group = new Adw.PreferencesGroup();
        group.add(banner);
        return group;
    }

    _switchRow(settings, key, title, subtitle) {
        const row = new Adw.SwitchRow({title, subtitle});
        settings.bind(key, row, 'active', Gio.SettingsBindFlags.DEFAULT);
        return row;
    }

    _spinRow(settings, key, title, subtitle, step, digits) {
        const range = settings.settings_schema.get_key(key).get_range().deepUnpack()[1].deepUnpack();
        const row = Adw.SpinRow.new_with_range(range[0], range[1], step);
        row.set({title, subtitle, digits});
        settings.bind(key, row, 'value', Gio.SettingsBindFlags.DEFAULT);
        return row;
    }

    _toast(window, title) {
        window.add_toast(new Adw.Toast({title}));
    }

    // Show the banner while this extension is not in org.gnome.shell
    // enabled-extensions (or is in disabled-extensions).
    _watchEnabled(window, banner) {
        let shell;
        try {
            shell = new Gio.Settings({schema_id: 'org.gnome.shell'});
        } catch {
            return;
        }
        const uuid = this.metadata.uuid;
        const sync = () => {
            const enabled = shell.get_strv('enabled-extensions').includes(uuid) &&
                !shell.get_strv('disabled-extensions').includes(uuid) &&
                !shell.get_boolean('disable-user-extensions');
            banner.revealed = !enabled;
        };
        const ids = ['changed::enabled-extensions', 'changed::disabled-extensions',
            'changed::disable-user-extensions'].map(sig => shell.connect(sig, sync));
        window.connect('close-request', () => {
            ids.forEach(id => shell.disconnect(id));
            return false;
        });
        sync();
        window._shellSettings = shell;
    }
}
