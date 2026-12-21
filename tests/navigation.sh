#!/usr/bin/env bash
# Fedora 45, GNOME Shell 51, GNOME Text Editor and Calculator. Run from the project root.
set -eu
root=$(mktemp -d)
trap 'rm -rf -- "$root"' EXIT
unset DISPLAY WAYLAND_DISPLAY
export XDG_CONFIG_HOME=$root/config XDG_CACHE_HOME=$root/cache XDG_DATA_HOME=$root/data
export XDG_RUNTIME_DIR=$root/run XDG_STATE_HOME=$root/state GSETTINGS_BACKEND=keyfile
export LIBGL_ALWAYS_SOFTWARE=1
ext=$XDG_DATA_HOME/gnome-shell/extensions/material-gnome@amarenyo
mkdir -p "$ext" "$XDG_RUNTIME_DIR" "$XDG_CONFIG_HOME"
cp -r capsule motion extension.js touchpad-switch.js metadata.json stylesheet.css "$ext"
gsettings set org.gnome.shell enabled-extensions "['material-gnome@amarenyo']"
gsettings set org.gnome.shell welcome-dialog-last-shown-version '99.0'
if [[ ${TEST_BLUR:-0} == 1 ]]; then
    cp -r "$HOME/.local/share/gnome-shell/extensions/blur-my-shell@aunetx" "$(dirname "$ext")/"
    gsettings set org.gnome.shell enabled-extensions "['blur-my-shell@aunetx', 'material-gnome@amarenyo']"
    gsettings --schemadir "$(dirname "$ext")/blur-my-shell@aunetx/schemas" set org.gnome.shell.extensions.blur-my-shell.panel unblur-in-overview false
fi
sed -i '/this._motion = new ShellMotion();/a\        checkNavigation(this._gestures);' "$ext/extension.js"
cat >> "$ext/extension.js" <<'JS'
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import Shell from 'gi://Shell';

function checkNavigation(gestures) {
    const later = (ms, callback) => GLib.timeout_add_once(0, ms, callback);
    const controls = Main.overview._overview.controls;
    const apps = controls.appDisplay;
    const focus = () => Shell.WindowTracker.get_default().get_window_app(global.display.focus_window);
    const phases = Clutter.TouchpadGesturePhase;
    const send = (phase, dx = 0) => gestures.handleTouchpadEvent({
        type: () => Clutter.EventType.TOUCHPAD_SWIPE,
        get_gesture_phase: () => phases[phase],
        get_touchpad_gesture_finger_count: () => 3,
        get_time: () => global.get_current_time(),
        get_time_us: () => GLib.get_monotonic_time(),
        get_gesture_motion_delta_unaccelerated: () => [dx, 0],
    });
    const check = (ok, name) => {
        if (!ok)
            throw new Error(name);
        print('PASS ' + name);
    };
    let target;
    later(1900, () => Main.overview.hide());
    for (const ms of [2300, 2450, 2550]) {
        later(ms, () => {
            const tracker = Main.wm._workspaceAnimation._swipeTracker;
            tracker._beginGesture(640, 400);
            tracker._updateGesture(-100, 800);
            tracker._endGesture(0, 800, true);
            check(!Main.wm._workspaceAnimation._switchData, 'workspace edge');
        });
    }
    if (GLib.getenv('TEST_BLUR') === '1') {
        later(4700, () => {
            const panel = Main.panel;
            const before = panel.get_theme_node().get_background_color().alpha;
            const button = panel.statusArea.activities;
            button.add_style_pseudo_class('hover');
            const after = panel.get_theme_node().get_background_color().alpha;
            button.remove_style_pseudo_class('hover');
            check(panel.has_style_class_name('transparent-panel') &&
                before > 0 && before < 255 && before === after, 'panel hover');
        });
    }
    later(2600, () => Gio.Subprocess.new(['gnome-text-editor', '--new-window'], 0));
    later(3500, () => Gio.Subprocess.new(['gnome-calculator'], 0));
    later(5200, () => {
        send('BEGIN');
        send('UPDATE', -30);
        const popup = Main.uiGroup.get_children().find(a => a._switcherList && a.visible);
        target = popup._items[popup._selectedIndex].app;
        check(target !== focus(), 'highlight');
        send('UPDATE', -90);
        check(popup._selectedIndex === 0, 'wrap');
        send('UPDATE', 50);
        check(popup._items[popup._selectedIndex].app === target, 'reverse');
    });
    later(5500, () => send('END'));
    later(6100, () => {
        check(target && focus() === target, 'release');
        send('BEGIN');
        send('UPDATE', 45);
        send('CANCEL');
    });
    later(6600, () => {
        check(focus() === target, 'cancel');
        const keyboard = global.stage.context.get_backend().get_default_seat()
            .create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
        for (const state of [Clutter.KeyState.PRESSED, Clutter.KeyState.RELEASED])
            keyboard.notify_keyval(GLib.get_monotonic_time(), Clutter.KEY_Super_L, state);
    });
    later(6750, () => {
        const adjustment = controls._stateAdjustment;
        check(adjustment.value > 0 && adjustment.value < 1 &&
            adjustment.get_transition('value')?.get_duration() > 250, 'animated Super');
    });
    later(7300, () => {
        check(controls._stateAdjustment.value === 1, 'overview');
        const tracker = Main.overview._swipeTracker;
        tracker._beginGesture(640, 400);
        tracker._updateGesture(600, 800);
        tracker._endGesture(0, 800, true);
    });
    later(8000, () => {
        check(controls._stateAdjustment.value === 2, 'grid');
        apps.goToPage(-1);
    });
    later(8120, () => check(apps.translation_x > 0, 'bounce'));
    later(8600, () => {
        check(apps.translation_x === 0, 'settled');
        const tracker = Main.overview._swipeTracker;
        tracker._beginGesture(640, 400);
        tracker._updateGesture(120, 800);
        tracker._endGesture(0, 800, true);
    });
    later(8720, () => check(controls.translation_y < 0, 'vertical bounce'));
    later(9200, () => {
        check(controls.translation_y === 0, 'vertical settled');
        Main.overview.hide();
    });
    later(10000, () => {
        check(!Main.overview.visible, 'desktop');
        const tracker = Main.overview._swipeTracker;
        tracker._beginGesture(640, 400);
        tracker._updateGesture(-100, 800);
        tracker._endGesture(0, 800, true);
        check(!Main.overview.visible && !controls._stateAdjustment.gestureInProgress, 'desktop edge');
    });
}
JS
timeout 14 dbus-run-session -- gnome-shell --headless --wayland --no-x11 \
    --virtual-monitor 1280x800 --force-animations >"$root/log" 2>&1 || test "$?" = 124
grep -E '^PASS|JS ERROR|Gjs-CRITICAL' "$root/log" || true
test "$(grep -c '^PASS ' "$root/log")" = "$((17 + ${TEST_BLUR:-0}))"
! grep -Eq 'JS ERROR|already disposed' "$root/log"
