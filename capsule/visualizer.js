import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';

import {Levels} from './levels.js';

export class Visualizer {
    #process;
    #cancel;
    #bars = [];
    #size = 0;
    #scale = 1;
    #levels = [0, 0, 0];

    constructor(parent) {
        for (let i = 0; i < 3; i++) {
            const bar = new St.Widget({style_class: 'material-level'});
            parent.add_child(bar);
            this.#bars.push(bar);
        }
    }

    place(center, height, scale, opacity) {
        this.#size = height;
        this.#scale = scale;
        this.#bars.forEach((bar, i) => {
            bar.visible = opacity > 0;
            bar.opacity = opacity;
            bar.x = Math.round(center + (i - 1) * 6 * scale - 1.5 * scale);
        });
        this.#draw();
    }

    #draw() {
        this.#bars.forEach((bar, i) => {
            const h = Math.round((4 + 14 * this.#levels[i]) * this.#scale);
            bar.set_size(3 * this.#scale, h);
            bar.y = Math.round((this.#size - h) / 2);
        });
    }

    setActive(active) {
        if (!active) {
            this.#cancel?.cancel();
            this.#process?.force_exit();
            this.#process = this.#cancel = null;
            this.#levels = [0, 0, 0];
            this.#draw();
        } else if (!this.#process && GLib.find_program_in_path('parec')) {
            void this.#listen();
        }
    }

    async #listen() {
        const cancel = this.#cancel = new Gio.Cancellable();
        try {
            // Explicit monitor only. Never fall back to the default input.
            const process = this.#process = Gio.Subprocess.new([
                'parec', '--device=@DEFAULT_MONITOR@', '--raw', '--format=s16le',
                '--channels=1', '--rate=16000', '--latency-msec=40',
                '--client-name=Material GNOME', '--stream-name=Output visualizer',
            ], Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_SILENCE);
            const stream = process.get_stdout_pipe();
            const levels = new Levels();
            while (!cancel.is_cancelled()) {
                const block = await new Promise((resolve, reject) => {
                    stream.read_bytes_async(1280, GLib.PRIORITY_DEFAULT, cancel, (input, result) => {
                        try {
                            resolve(input.read_bytes_finish(result));
                        } catch (error) {
                            reject(error);
                        }
                    });
                });
                if (cancel.is_cancelled() || !block.get_size())
                    break;
                const bytes = block.get_data();
                this.#levels = levels.sample(new Int16Array(bytes.buffer, bytes.byteOffset,
                    Math.floor(bytes.length / 2)));
                this.#draw();
            }
        } catch (error) {
            if (!cancel.is_cancelled())
                console.debug('Material GNOME output monitor:', error.message);
        } finally {
            if (this.#cancel === cancel)
                this.setActive(false);
        }
    }
}
