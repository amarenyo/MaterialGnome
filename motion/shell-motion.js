import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {InjectionManager} from 'resource:///org/gnome/shell/extensions/extension.js';
import {stepSpring} from './spring.js';

const properties = ['scale-x', 'scale-y', 'translation-x', 'translation-y', 'opacity', 'x', 'y'];

function selected(actor) {
    const controls = Main.overview._overview?.controls;
    return actor instanceof Meta.WindowActor ||
        actor.constructor.name === 'MonitorGroup' ||
        actor === controls?._stateAdjustment ||
        actor === controls?.appDisplay?._adjustment ||
        actor === controls?.appDisplay;
}

export class ShellMotion {
    #injections = new InjectionManager();
    #active = new Map();
    #speeds = new WeakMap();

    constructor() {
        const motion = this;
        for (const [proto, methods] of [
            [Clutter.Actor.prototype, ['ease', 'easeAsync', 'ease_property', 'ease_property_async']],
            [St.Adjustment.prototype, ['ease', 'easeAsync']],
        ]) {
            for (const method of methods) {
                this.#injections.overrideMethod(proto, method, original => function (...args) {
                    if (!selected(this))
                        return original.apply(this, args);
                    const params = args.at(-1);
                    if (!params || params.repeatCount || params.autoReverse)
                        return original.apply(this, args);
                    const settings = St.Settings.get();
                    if (!settings.enable_animations || settings.reduced_motion === St.ReducedMotion.REDUCE) {
                        args[args.length - 1] = {...params, duration: 0, delay: 0};
                        return original.apply(this, args);
                    }
                    const result = original.apply(this, args);
                    const names = this instanceof St.Adjustment ? ['value'] :
                        method.includes('property') ? [args[0]] :
                            properties.filter(p => p in params || p.replaceAll('-', '_') in params);
                    for (const name of names)
                        motion.#attach(this, name);
                    return result;
                });
            }
        }
    }

    // Keep Shell's native transition, timing, cancellation and completion handlers.
    #attach(actor, name) {
        const transition = actor.get_transition(name);
        if (!transition || this.#active.has(transition) || name.startsWith('@'))
            return;
        const interval = transition.get_interval();
        const from = interval.peek_initial_value();
        const to = interval.peek_final_value();
        if (!Number.isFinite(from) || !Number.isFinite(to) || from === to)
            return;

        const speeds = this.#speeds.get(actor) ?? new Map();
        this.#speeds.set(actor, speeds);
        const previous = speeds.get(name);
        const speed = previous && GLib.get_monotonic_time() - previous.time < 80000
            ? previous.velocity : 0;
        const seconds = transition.get_duration() / 1000;
        if (!seconds)
            return;
        const frequency = 8 / seconds;
        const frame = transition.connect_after('new-frame', (_, elapsed) => {
            const t = Math.min(1, elapsed / (seconds * 1000));
            const state = stepSpring(from - to, speed, t * seconds, frequency, 1);
            speeds.set(name, {
                velocity: state.velocity * (1 - t ** 4) - 4 * t ** 3 * state.offset / seconds,
                time: GLib.get_monotonic_time(),
            });
            // Taper the residual to zero so the final frame lands exactly.
            let value = to + state.offset * (1 - t ** 4);
            if (name === 'opacity')
                value = Math.round(Math.max(0, Math.min(255, value)));
            actor[name.replaceAll('-', '_')] = value;
        });
        const stopped = transition.connect('stopped', (_, finished) => {
            if (finished)
                speeds.delete(name);
            this.#detach(transition);
        });
        this.#active.set(transition, [frame, stopped]);
    }

    #detach(transition) {
        for (const signal of this.#active.get(transition))
            transition.disconnect(signal);
        this.#active.delete(transition);
    }

    destroy() {
        this.#injections.clear();
        for (const transition of this.#active.keys())
            this.#detach(transition);
    }
}
