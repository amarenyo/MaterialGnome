#!/usr/bin/env bash
# Fedora 45, GNOME Shell 51. Run from the project root.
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
# Only substitute the physical reader in the isolated copy.
mkdir -p "$ext/touchpad"
cat > "$ext/touchpad/edges.py" <<'PY'
import time
time.sleep(3)
for key in ['volume-up', 'volume-down', 'brightness-up', 'brightness-down']:
    print(key, flush=True)
    time.sleep(0.15)
input()
PY
sed -i 's@this.#seat.list_devices()@[{get_device_type: () => Clutter.InputDeviceType.TOUCHPAD_DEVICE, get_device_node: () => "/dev/null"}]@' "$ext/motion/touchpad-edges.js"
sed -i '/this._touchpadEdges = new TouchpadEdges/i\        checkKeys();' "$ext/extension.js"
cat >> "$ext/extension.js" <<'JS'
import GLib from 'gi://GLib';
import Clutter from 'gi://Clutter';
function checkKeys() {
    GLib.timeout_add_once(0, 1800, () => ShellMain.overview.hide());
    GLib.timeout_add_once(0, 2700, () => {
        ShellMain.brightnessManager._globalScale = {
            stepUp() { print("BRIGHTNESS UP"); },
            stepDown() { print("BRIGHTNESS DOWN"); },
        };
    });
    const expected = [Clutter.KEY_AudioRaiseVolume, Clutter.KEY_AudioLowerVolume];
    global.stage.connect('captured-event::key', (_, event) => {
        if (event.type() === Clutter.EventType.KEY_PRESS && event.get_key_symbol() === expected[0])
            print('MEDIA KEY ' + expected.shift());
        return Clutter.EVENT_PROPAGATE;
    });
}
JS
timeout 8 dbus-run-session -- gnome-shell --headless --wayland --no-x11 \
    --virtual-monitor 1280x800 --force-animations >"$root/log" 2>&1 || test "$?" = 124
grep -E '^MEDIA KEY|BRIGHTNESS|JS ERROR|CRITICAL|keyval|WARNING.*key' "$root/log" || true
test "$(grep -c '^MEDIA KEY' "$root/log")" = 2
grep -qx "BRIGHTNESS UP" "$root/log"
grep -qx "BRIGHTNESS DOWN" "$root/log"
! grep -Eq 'JS ERROR|CRITICAL' "$root/log"
