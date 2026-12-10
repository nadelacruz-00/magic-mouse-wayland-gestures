// gjs -m tests/dropin-test.js
// Checks buildDropIn() and the value formatting. Exits 1 on failure.
import System from 'system';

import {SETTINGS, buildDropIn, formatValue, isSupportedHidName} from '../service.js';

let failures = 0;
function check(name, actual, expected) {
    if (actual === expected) {
        print(`ok   ${name}`);
    } else {
        failures++;
        printerr(`FAIL ${name}\n  expected: ${JSON.stringify(expected)}\n  actual:   ${JSON.stringify(actual)}`);
    }
}

const DEFAULTS = [
    '# Written by the Magic Mouse Gestures GNOME extension. Do not edit:',
    '# change the settings in the extension preferences instead.',
    '[Service]',
    'Environment=SCROLL_SPEED=22',
    'Environment=SCROLL_LOCK_RATIO=1.5',
    'Environment=SCROLL_LOCK_TIMEOUT=0.25',
    'Environment=SCROLL_ACCEL_MAX=2.3',
    'Environment=PINCH_THRESHOLD_MM=2',
    'Environment=PINCH_DOMINANCE=1.3',
    'Environment=SWIPE_THRESHOLD=200',
    'Environment=SWIPE_VERTICAL_MAX=150',
    'Environment=SWIPE_TIME_MAX=0.5',
    'Environment=SWIPE_VELOCITY_MIN=200',
    'Environment=NAVIGATION_ENABLED=1',
    'Environment=PINCH_ENABLED=1',
    'Environment=THREE_FINGER_ENABLED=1',
    'Environment=SWIPE_REVERSE=0',
    'Environment=DEBUG=0',
].join('\n') + '\n';

check('defaults', buildDropIn(), DEFAULTS);
check('defaults from an explicit table',
    buildDropIn(Object.fromEntries(SETTINGS.map(s => [s.key, s.default]))), DEFAULTS);

const changed = buildDropIn({
    'scroll-speed': 40,
    'pinch-enabled': false,
    'swipe-reverse': true,
    'swipe-time-max': 0.1 + 0.2,
    'debug': true,
});
check('changed int', changed.includes('Environment=SCROLL_SPEED=40\n'), true);
check('changed bool off', changed.includes('Environment=PINCH_ENABLED=0\n'), true);
check('changed bool on', changed.includes('Environment=SWIPE_REVERSE=1\n'), true);
check('float noise rounded', changed.includes('Environment=SWIPE_TIME_MAX=0.3\n'), true);
check('debug on', changed.includes('Environment=DEBUG=1\n'), true);
check('order is fixed', changed.split('\n').length, DEFAULTS.split('\n').length);
check('deterministic', buildDropIn({'debug': true}), buildDropIn({'debug': true}));

check('float 1.0', formatValue('double', 1.0), '1');
check('float 0.25', formatValue('double', 0.25), '0.25');
check('float 2.30000001', formatValue('double', 2.30000001), '2.3');
check('float small', formatValue('double', 0.1), '0.1');
check('float no comma', formatValue('double', 1234.5).includes(','), false);
check('int rounds', formatValue('int', 21.6), '22');
check('bool true', formatValue('bool', true), '1');
check('bool false', formatValue('bool', false), '0');
let threw = false;
try {
    formatValue('double', NaN);
} catch {
    threw = true;
}
check('NaN rejected', threw, true);

check('hid bt 0323', isSupportedHidName('0005:004C:0323.0007'), true);
check('hid usb 0323', isSupportedHidName('0003:05AC:0323.0001'), true);
check('hid bt 0269 apple (no udev rule)', isSupportedHidName('0005:05AC:0269.0002'), false);
check('hid other', isSupportedHidName('0003:046D:C52B.0003'), false);
check('hid prefix only', isSupportedHidName('0005:004C:03231.0001'), false);

if (failures) {
    printerr(`${failures} failed`);
    System.exit(1);
}
print('all passed');
