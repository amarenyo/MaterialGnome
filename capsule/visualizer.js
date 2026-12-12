import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';

import {Levels, MeterMotion} from './levels.js';

export class Visualizer {
    #process;
    #cancel;
    #canvas = new St.DrawingArea();
    #timeline;
    #motion = new MeterMotion();
    #time = 0;
    #scale = 1;
    #levels = [0, 0, 0];

    constructor(parent) {
        parent.add_child(this.#canvas);
        this.#canvas.connect('repaint', () => this.#paint());
        this.#timeline = Clutter.Timeline.new_for_actor(parent, 1000);
        this.#timeline.set_repeat_count(-1);
        this.#timeline.connect('new-frame', () => {
            const now = GLib.get_monotonic_time();
            this.#levels = this.#motion.advance((now - this.#time) / 1000);
            this.#time = now;
            this.#canvas.queue_repaint();
            if (this.#motion.idle)
                this.#timeline.stop();
        });
    }

    place(center, height, scale, opacity) {
        this.#scale = scale;
        this.#canvas.visible = opacity > 0;
        this.#canvas.opacity = opacity;
        this.#canvas.set_position(Math.round(center - 10 * scale), 0);
        this.#canvas.set_size(20 * scale, height);
    }

    #paint() {
        const cr = this.#canvas.get_context();
        const [width, height] = this.#canvas.get_surface_size();
        const color = this.#canvas.get_theme_node().get_foreground_color();
        cr.setSourceRGBA(color.red / 255, color.green / 255, color.blue / 255, color.alpha / 255);
        this.#levels.forEach((value, i) => {
            const half = Math.min(10 * this.#scale, height / 2 - 2) * value;
            if (half <= 0)
                return;
            const radius = Math.min(2 * this.#scale, half);
            const x = width / 2 + (i - 1) * 6.5 * this.#scale;
            cr.arc(x, height / 2 - half + radius, radius, Math.PI, Math.PI * 2);
            cr.arc(x, height / 2 + half - radius, radius, 0, Math.PI);
            cr.closePath();
            cr.fill();
        });
        cr.$dispose();
    }

    #move(values, immediate = false) {
        this.#motion.target(values, immediate);
        if (immediate) {
            this.#timeline.stop();
            this.#levels = values;
            this.#canvas.queue_repaint();
        } else if (!this.#timeline.is_playing() && !this.#motion.idle) {
            this.#time = GLib.get_monotonic_time();
            this.#timeline.start();
        }
    }

    setActive(active, immediate = false) {
        if (!active) {
            this.#cancel?.cancel();
            this.#process?.force_exit();
            this.#process = this.#cancel = null;
            this.#move([0, 0, 0], immediate);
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
                this.#move(levels.sample(new Int16Array(bytes.buffer, bytes.byteOffset,
                    Math.floor(bytes.length / 2))));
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
