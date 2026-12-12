import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import St from 'gi://St';

import {MotionValue} from './motion-value.js';

export class ActorSpring {
    #actor;
    #property;
    #motion;
    #timeline;
    #frameSignal;
    #settings;
    #settingsSignals;
    #lastFrameUs;

    constructor(actor, property, options = {}) {
        this.#actor = actor;
        this.#property = property;
        this.#settings = St.Settings.get();
        this.#motion = new MotionValue(actor[property], {
            ...options,
            reducedMotion: this.#prefersReducedMotion(),
        });
        this.#timeline = Clutter.Timeline.new_for_actor(actor, 1000);
        this.#timeline.set_repeat_count(-1);
        this.#frameSignal = this.#timeline.connect('new-frame', () => this.#advanceFrame());
        const syncSettings = () => {
            this.#motion.setReducedMotion(this.#prefersReducedMotion());
            this.#render();
        };
        this.#settingsSignals = [
            this.#settings.connect('notify::enable-animations', syncSettings),
            this.#settings.connect('notify::reduced-motion', syncSettings),
        ];
    }

    animateTo(target) {
        this.#motion.animateTo(target);
        if (this.#motion.state === 'spring' && !this.#timeline.is_playing()) {
            this.#lastFrameUs = GLib.get_monotonic_time();
            this.#timeline.start();
        }
        this.#render();
    }

    jumpTo(target) {
        this.#motion.jumpTo(target);
        this.#render();
    }

    #prefersReducedMotion() {
        return !this.#settings.enable_animations ||
            this.#settings.reduced_motion === St.ReducedMotion.REDUCE;
    }

    #advanceFrame() {
        const nowUs = GLib.get_monotonic_time();
        this.#motion.advance((nowUs - this.#lastFrameUs) / 1000);
        this.#lastFrameUs = nowUs;
        this.#render();
    }

    #render() {
        if (this.#motion.state === 'idle')
            this.#timeline.stop();
        if (this.#actor[this.#property] !== this.#motion.position)
            this.#actor[this.#property] = this.#motion.position;
    }

    destroy() {
        for (const signal of this.#settingsSignals)
            this.#settings.disconnect(signal);
        this.#timeline.disconnect(this.#frameSignal);
        this.#timeline.stop();
        this.#timeline = null;
        this.#actor = null;
    }
}
