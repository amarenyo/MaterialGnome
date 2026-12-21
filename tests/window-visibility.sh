#!/usr/bin/env bash
# Fedora 45, GNOME Shell 51, GNOME Text Editor, XWayland and GTK 3 (PyGObject). Run from the project root.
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
sed -i '/this._motion = new ShellMotion();/a\        checkWindows();' "$ext/extension.js"
cat >> "$ext/extension.js" <<'JS'
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

function checkWindows() {
    const later = (ms, callback) => GLib.timeout_add(0, ms, () => {
        callback();
        return GLib.SOURCE_REMOVE;
    });
    let actor;
    function check(label) {
        if (!actor?.mapped || actor.opacity !== 255 || actor.scale_x !== 1 ||
            actor.scale_y !== 1 || !global.window_group.visible || Main.overview.visible)
            throw new Error('Window invisible after ' + label);
        print('VISIBLE ' + label);
    }
    later(1900, () => Main.overview.hide());
    later(2700, () => Gio.Subprocess.new(['gnome-text-editor', '--new-window'], Gio.SubprocessFlags.NONE));
    later(4550, () => {
        actor = global.display.focus_window?.get_compositor_private();
        check('map');
    });
    later(4900, () => Main.overview.show());
    later(5600, () => Main.overview.hide());
    later(6200, () => check('overview'));
    later(6600, () => actor.meta_window.minimize());
    later(7400, () => {
        if (!actor.meta_window.minimized)
            throw new Error('Window was not minimized');
        actor.meta_window.unminimize();
    });
    later(8400, () => check('restore'));
    later(8550, () => Gio.Subprocess.new(['python3', '-c', `
import os, gi
os.environ['GDK_BACKEND'] = 'x11'
gi.require_version('Gtk', '3.0')
from gi.repository import Gtk
w = Gtk.Window()
w.set_wmclass('chatgpt (/tmp/Codex)', 'Chatgpt')
w.set_default_size(800, 500)
w.show_all()
Gtk.main()
`], 0));
    let hiddenSnapshots = 0;
    later(10000, () => {
        actor = global.display.focus_window.get_compositor_private();
        const keyboard = global.stage.context.get_backend().get_default_seat()
            .create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
        const key = (symbol, state) => keyboard.notify_keyval(GLib.get_monotonic_time(), symbol, state);
        const win = actor.meta_window;
        const area = win.get_work_area_current_monitor();
        let free = win.get_frame_rect();
        const steps = [
            ['Right', 'right'], ['Right', 'free'],
            ['Left', 'left'], ['Right', 'right'], ['Right', 'free'],
            ['Right', 'right'], ['Left', 'left'], ['Left', 'free'],
            ['Up', 'max'], ['Down', 'free'],
        ];
        steps.forEach(([direction, expected], i) => {
            later(10 + i * 550, () => {
                if (i === 2) {
                    free = win.get_frame_rect();
                    if (free.width !== 720 || free.x !== 90)
                        throw new Error('Manual resize failed');
                }
                const arrow = Clutter['KEY_' + direction];
                key(Clutter.KEY_Super_L, Clutter.KeyState.PRESSED);
                key(arrow, Clutter.KeyState.PRESSED);
                key(arrow, Clutter.KeyState.RELEASED);
                key(Clutter.KEY_Super_L, Clutter.KeyState.RELEASED);
                later(85, () => {
                    if (actor.__animationInfo?.clone?.visible === false)
                        hiddenSnapshots++;
                });
                later(400, () => {
                    const r = win.get_frame_rect();
                    const wanted = expected === 'free' ? free : {
                        x: area.x + (expected === 'right' ? area.width / 2 : 0),
                        y: area.y,
                        width: expected === 'max' ? area.width : area.width / 2,
                        height: area.height,
                    };
                    if (['x', 'y', 'width', 'height'].some(k => r[k] !== wanted[k]) ||
                        (expected === 'free') !== !win.get_maximize_flags())
                        throw new Error(direction + ' expected ' + expected + ' got ' +
                            [r.x, r.y, r.width, r.height]);
                    check(direction + ' -> ' + expected);
                    if (i === 1)
                        win.move_resize_frame(true, 90, 100, 720, 480);
                });
            });
        });
        later(5600, () => {
            if (hiddenSnapshots < 2)
                throw new Error('Missing hidden resize snapshots');
            check('resize snapshots');
        });
    });
}
JS
timeout 20 dbus-run-session -- gnome-shell --headless --wayland \
    --virtual-monitor 1280x800 --force-animations >"$root/log" 2>&1 || test "$?" = 124
grep -E '^VISIBLE |JS ERROR|Gtk-WARNING|Xwayland' "$root/log" || true
test "$(grep -c '^VISIBLE ' "$root/log")" = 14
! grep -q 'JS ERROR' "$root/log"
