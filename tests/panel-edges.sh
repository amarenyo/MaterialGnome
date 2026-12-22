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
if [[ ${TEST_BLUR:-0} == 1 ]]; then
    cp -r "$HOME/.local/share/gnome-shell/extensions/blur-my-shell@aunetx" "$(dirname "$ext")/"
    gsettings set org.gnome.shell enabled-extensions "['blur-my-shell@aunetx', 'material-gnome@amarenyo']"
    gsettings --schemadir "$(dirname "$ext")/blur-my-shell@aunetx/schemas" set org.gnome.shell.extensions.blur-my-shell.panel unblur-in-overview false
fi
sed -i '/ShellMain.panel.add_style_class_name/a\        checkEdges(this);' "$ext/extension.js"
cat >> "$ext/extension.js" <<'JS'
import GLib from 'gi://GLib';
import St from 'gi://St';

function checkEdges(extension) {
    const later = (ms, fn) => GLib.timeout_add_once(0, ms, fn);
    const {activities, quickSettings} = ShellMain.panel.statusArea;
    const menu = quickSettings.menu;
    const pointer = menu._boxPointer;
    const date = ShellMain.panel.statusArea.dateMenu;
    const title = date._date._dateLabel;
    const icons = () => [quickSettings._system?._systemItem.powerToggle._icon,
        quickSettings._network?._wirelessToggle._box.get_first_child()._icon,
        quickSettings._volumeOutput?._output._icon].filter(icon => icon?.mapped);
    const check = (ok, name) => {
        if (!ok)
            throw new Error(name);
        print('PASS ' + name);
    };
    const surface = menu.actor.get_children().find(c => c.has_style_class_name?.('material-edge'));
    const symmetric = () => {
        const left = activities.container;
        const right = quickSettings.container;
        return left.width === right.width && left.height === right.height &&
            left.get_transformed_position()[0] === 0 &&
            right.get_transformed_position()[0] + right.width === global.stage.width &&
            [activities, quickSettings].every(button => {
                const child = button.get_first_child();
                return Math.abs(2 * child.x + child.width - button.width) <= 1;
            });
    };
    later(1900, () => ShellMain.overview.hide());
    later(2600, () => {
        check(symmetric(), 'closed symmetry');
        const bg = extension._capsule.panelActor.get_theme_node().get_background_color();
        check(bg.red === 0 && bg.green === 0 && bg.blue === 0 && bg.alpha === 255, 'idle black');
        quickSettings._indicators.add_child(new St.Icon({
            icon_name: 'audio-volume-high-symbolic', icon_size: 16,
        }));
    });
    later(3100, () => {
        check(symmetric(), 'extra indicator');
        menu.open();
    });
    later(3260, () => {
        check(surface.progress > 0 && surface.progress < 1 && pointer.opacity === 255 &&
            pointer.has_clip, 'moving controls');
        check(icons().every(icon => icon.translation_x || icon.translation_y), 'icons moving');
        menu.close();
    });
    later(3380, () => menu.open());
    later(4400, () => {
        check(menu.isOpen && pointer.visible && !pointer.has_clip && surface.progress === 1 &&
            surface.height === 8 + pointer.height && surface.x + surface.width === global.stage.width,
        'reversed spring');
        check(icons().every(icon => !icon.translation_x && !icon.translation_y), 'icons in tiles');
        menu.close();
    });
    later(5450, () => {
        check(!menu.actor.visible && !menu.isOpen && symmetric(), 'closed again');
        menu.open({animate: false});
        check(surface.progress === 1, 'instant open');
        menu.close({animate: false});
        check(!menu.actor.visible, 'instant close');
        date.menu.open();
    });
    later(5610, () => {
        check((title.opacity === 0 || title.translation_x !== 0) && date.menu.actor.has_clip, 'date moving');
    });
    later(6450, () => {
        check(title.opacity === 255 && date._date._dayLabel.translation_y === 0 && title.scale_x === 1 && title.translation_x === 0 &&
            !title.has_clip && !date.menu.actor.has_clip &&
            date.menu.actor.visible && title.text.length > 0, 'full date');
        date.menu.close();
    });
    later(7450, () => {
        check(title.opacity === 255 && !date.menu.actor.visible, 'calendar closed');
        extension._edges.destroy();
        extension._edges = null;
        menu.open({animate: false});
    });
    later(7900, () => {
        check(menu.isOpen && pointer.visible && !pointer.has_clip &&
            !activities.container.has_style_class_name('material-edge'), 'native menu restored');
        menu.close();
    });
}
JS
timeout 11 dbus-run-session -- gnome-shell --headless --wayland --no-x11 \
    --virtual-monitor 1280x800 --force-animations >"$root/log" 2>&1 || test "$?" = 124
grep -E '^PASS|JS ERROR|CRITICAL' "$root/log" || true
test "$(grep -c '^PASS ' "$root/log")" = 14
! grep -Eq 'JS ERROR|CRITICAL' "$root/log"
