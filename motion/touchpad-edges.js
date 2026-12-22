import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const keys = new Map([
    ['brightness-up', Clutter.KEY_MonBrightnessUp],
    ['brightness-down', Clutter.KEY_MonBrightnessDown],
    ['volume-up', Clutter.KEY_AudioRaiseVolume],
    ['volume-down', Clutter.KEY_AudioLowerVolume],
]);

export class TouchpadEdges {
    #seat = global.stage.context.get_backend().get_default_seat();
    #script;
    #process = null;
    #keyboard;
    #timer;
    #stopped = false;

    constructor(path) {
        this.#script = path + '/touchpad/edges.py';
        this.#start();
        this.#timer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 5, () => {
            this.#start();
            return GLib.SOURCE_CONTINUE;
        });
    }

    #start() {
        if (this.#process || !GLib.file_test(this.#script, GLib.FileTest.IS_REGULAR))
            return;
        for (const device of this.#seat.list_devices()) {
            if (device.get_device_type() !== Clutter.InputDeviceType.TOUCHPAD_DEVICE)
                continue;
            const node = device.get_device_node();
            if (!node)
                continue;
            try {
                const info = Gio.File.new_for_path(node).query_info('access::can-read',
                    Gio.FileQueryInfoFlags.NONE, null);
                if (!info.get_attribute_boolean('access::can-read'))
                    continue;
            } catch {
                continue; // Device disappeared during enumeration.
            }
            const proc = Gio.Subprocess.new(['/usr/bin/python3', '-I', this.#script, node],
                Gio.SubprocessFlags.STDIN_PIPE | Gio.SubprocessFlags.STDOUT_PIPE);
            this.#process = proc;
            this.#listen(proc);
            break;
        }
    }

    async #listen(proc) {
        const input = new Gio.DataInputStream({base_stream: proc.get_stdout_pipe()});
        try {
            while (!this.#stopped) {
                const [line] = await input.read_line_async(GLib.PRIORITY_DEFAULT, null);
                if (!line || this.#stopped)
                    break;
                const key = keys.get(new TextDecoder().decode(line));
                if (!key || Main.sessionMode.isLocked ||
                    !(Main.actionMode & (Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW)))
                    continue;
                this.#keyboard ??= this.#seat.create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
                const now = GLib.get_monotonic_time();
                this.#keyboard.notify_keyval(now, key, Clutter.KeyState.PRESSED);
                this.#keyboard.notify_keyval(now, key, Clutter.KeyState.RELEASED);
            }
        } catch (error) {
            if (!this.#stopped)
                console.error(error);
        } finally {
            proc.get_stdin_pipe().close(null);
            this.#process = null;
        }
    }

    destroy() {
        this.#stopped = true;
        GLib.source_remove(this.#timer);
        this.#process?.force_exit();
        this.#keyboard = null;
    }
}
