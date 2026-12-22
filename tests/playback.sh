#!/usr/bin/env bash
# Fedora 45, GNOME Shell 51, Python D-Bus and PyGObject. Run from the project root.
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
export TEST_DRIFT=1
sed -i '/this._motion = new ShellMotion();/a\        checkPlayback(this._capsule.panelActor);' "$ext/extension.js"
cat >> "$ext/extension.js" <<'JS'
import GLib from 'gi://GLib';
function checkPlayback(card) {
    const later = (ms, fn) => GLib.timeout_add_once(0, ms, fn);
    const menu = ShellMain.panel.statusArea['material-gnome-capsule'].menu;
    const part = name => card.get_children().find(c => c.name === 'material-capsule-' + name);
    const seconds = () => part('seek').value * 218;
    let frozen;
    const check = (ok, label) => {
        if (!ok)
            throw new Error(label + ' ' + seconds());
        print('PASS ' + label + ' ' + seconds());
    };
    later(1900, () => ShellMain.overview.hide());
    later(2600, () => menu.open());
    later(3500, () => part('toggle').emit('clicked', 1));
    later(4000, () => {
        frozen = seconds();
        check(frozen > 73 && part('toggle').accessible_name === 'Wiedergabe', 'pause');
    });
    later(6200, () => {
        check(seconds() === frozen, 'frozen');
        menu.close();
    });
    later(7100, () => menu.open());
    later(7900, () => {
        check(seconds() === frozen, 'reopen');
        part('toggle').emit('clicked', 1);
    });
    later(8350, () => check(Math.abs(seconds() - frozen) < 0.6, 'resume'));
    later(10800, () => check(seconds() > frozen + 0.8 && seconds() < frozen + 3.5, 'playing'));
}
JS
timeout 14 dbus-run-session -- bash -c '
    python3 tests/player.py &
    exec gnome-shell --headless --wayland --no-x11 --virtual-monitor 1280x800 --force-animations
' >"$root/log" 2>&1 || test "$?" = 124
grep -E '^PASS|JS ERROR|CRITICAL|Traceback' "$root/log" || true
test "$(grep -c '^PASS ' "$root/log")" = 5
! grep -Eq 'JS ERROR|Gjs-CRITICAL' "$root/log"
