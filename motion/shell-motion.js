import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {InjectionManager} from 'resource:///org/gnome/shell/extensions/extension.js';
import {stepSpring} from './spring.js';

function selected(actor) {
    const controls = Main.overview._overview?.controls;
    // Writing a WindowActor property in new-frame cancels implicit transitions.
    // A late opacity write can undo Mutter's map completion and hide the window.
    // Only opt in to explicit adjustments and workspace progress.
    return actor.constructor.name === 'MonitorGroup' ||
        actor === controls?._stateAdjustment ||
        actor === controls?._workspaceAdjustment ||
        actor === controls?.appDisplay?._adjustment;
}

export class ShellMotion {
    #injections = new InjectionManager();
    #active = new Map();
    #speeds = new WeakMap();

    #rebounds = new Map();

    #watchEdges() {
        const controls = Main.overview._overview?.controls;
        if (!controls)
            return;
        const apps = controls.appDisplay;
        const workspaces = controls._workspacesDisplay;
        const desktop = Main.wm._workspaceAnimation;
        const motion = this;
        const overview = Main.overview._swipeTracker;
        if (overview?._endGesture) {
            // GNOME 51 ignores zero-progress updates but would still request
            // HIDDEN -> HIDING on release after swiping past the desktop.
            this.#injections.overrideMethod(overview, '_endGesture', original => function (...args) {
                if (this._snapPoints?.length && this._progress === 0 &&
                    Main.overview._shownState === 'HIDDEN' && controls._stateAdjustment.gestureInProgress) {
                    this._reset();
                    controls.prepareToLeaveOverview();
                    controls._stateAdjustment.gestureInProgress = false;
                    return;
                }
                return original.apply(this, args);
            });
        }
        if (apps?.goToPage) {
            this.#injections.overrideMethod(apps, 'goToPage', original => function (page, animate = true) {
                const count = this._grid.nPages;
                if (animate && count && (page < 0 || page >= count))
                    motion.#bounce(this, 'translation_x', page < 0 ? 1 : -1);
                return original.call(this, page, animate);
            });
        }

        for (const [tracker, axis, actors] of [
            [Main.overview._swipeTracker, 'translation_y', () => [controls]],
            [apps?._swipeTracker, 'translation_x', () => [apps]],
            [workspaces?._swipeTracker, 'translation_x', () => [workspaces]],
            [desktop?._swipeTracker, 'translation_x', () => desktop._switchData?.monitors ?? []],
        ]) {
            if (!tracker?._updateGesture)
                continue;
            this.#injections.overrideMethod(tracker, '_updateGesture', original => function (delta, distance) {
                const result = original.call(this, delta, distance);
                const points = this._snapPoints;
                if (delta && points?.length && this._progress === points.at(delta > 0 ? -1 : 0)) {
                    for (const actor of actors())
                        motion.#bounce(actor, axis, -Math.sign(delta));
                }
                return result;
            });
        }
    }

    // Only move presentation containers. Never overshoot Shell's state indices.
    #bounce(actor, axis, direction) {
        const settings = St.Settings.get();
        if (!actor?.mapped || this.#rebounds.has(actor) || !settings.enable_animations ||
            settings.reduced_motion === St.ReducedMotion.REDUCE)
            return;
        const base = actor[axis];
        const timeline = Clutter.Timeline.new_for_actor(actor, 420);
        const cleanup = (disposed = false) => {
            this.#rebounds.delete(actor);
            timeline.stop();
            if (disposed)
                return;
            actor.disconnect(destroy);
            actor.disconnect(hidden);
            actor[axis] = base;
        };
        const destroy = actor.connect('destroy', () => cleanup(true));
        const hidden = actor.connect('notify::mapped', () => cleanup());
        this.#rebounds.set(actor, cleanup);
        const velocity = direction * 540 * St.ThemeContext.get_for_stage(global.stage).scale_factor;
        timeline.connect('new-frame', (_, ms) => {
            actor[axis] = base + stepSpring(0, velocity, ms / 1000, 21, 0.57).offset;
        });
        timeline.connect('completed', () => cleanup());
        timeline.start();
    }

    constructor() {
        this.#watchEdges();
        // XWayland Codex reflows text immediately. Keep Shell's live resize
        // animation but don't composite a second copy of the old text.
        const freeFrames = new WeakMap();
        const restoring = new WeakSet();
        global.window_manager.connectObject('size-change', (_, actor, change, oldRect) => {
            const window = actor.meta_window;
            if (window?.get_client_type() !== Meta.WindowClientType.X11 ||
                window.get_wm_class()?.toLowerCase() !== 'chatgpt')
                return;
            actor.__animationInfo?.clone?.hide();
            // Mutter emits MAXIMIZE for both tiling and changing sides.
            // The flags already describe the destination at this point.
            restoring.delete(window);
            if (change === Meta.SizeChange.MAXIMIZE && !freeFrames.has(window) &&
                oldRect.width > 1 && oldRect.height > 1)
                freeFrames.set(window, oldRect.copy());
            if (change === Meta.SizeChange.UNMAXIMIZE && !window.get_maximize_flags())
                restoring.add(window);
        }, 'size-changed', (_, actor) => {
            const window = actor.meta_window;
            if (!restoring.delete(window) || window.get_maximize_flags())
                return;

            // Consume once, before move_resize_frame can emit size-changed again.
            const previous = freeFrames.get(window);
            freeFrames.delete(window);
            if (!previous)
                return;
            const frame = window.get_frame_rect();
            const area = window.get_work_area_current_monitor();
            const stillTiled = frame.y === area.y && frame.height === area.height &&
                (frame.x === area.x || frame.x + frame.width === area.x + area.width);
            if (frame.width > 1 && frame.height > 1 && !stillTiled)
                return;
            window.move_resize_frame(true, previous.x, previous.y, previous.width, previous.height);
        }, this);
        const motion = this;
        for (const [proto, methods] of [
            [Clutter.Actor.prototype, ['ease_property', 'ease_property_async']],
            [St.Adjustment.prototype, ['ease', 'easeAsync']],
        ]) {
            for (const method of methods) {
                this.#injections.overrideMethod(proto, method, original => function (...args) {
                    if (!selected(this) || (!(this instanceof St.Adjustment) && args[0] !== 'progress'))
                        return original.apply(this, args);
                    const params = args.at(-1);
                    if (!params || params.repeatCount || params.autoReverse)
                        return original.apply(this, args);
                    const settings = St.Settings.get();
                    if (!settings.enable_animations || settings.reduced_motion === St.ReducedMotion.REDUCE) {
                        args[args.length - 1] = {...params, duration: 0, delay: 0};
                        return original.apply(this, args);
                    }
                    // A zero-distance swipe can synchronously finish and dispose
                    // the MonitorGroup inside ease_property. Never query it afterwards.
                    if (!(params.duration > 0) || !(this instanceof St.Adjustment) && !this.mapped)
                        return original.apply(this, args);
                    const extra = Math.min(80, params.duration * 0.32);
                    args[args.length - 1] = {...params, duration: Math.round(params.duration + extra)};
                    const result = original.apply(this, args);
                    motion.#attach(this, this instanceof St.Adjustment ? 'value' : args[0]);
                    return result;
                });
            }
        }
    }

    // Keep Shell's native transition, timing, cancellation and completion handlers.
    #attach(actor, name) {
        const transition = actor.get_transition(name);
        if (!transition || this.#active.has(transition))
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
        const frequency = 6.2 / seconds;
        const lower = Math.min(from, to);
        const upper = Math.max(from, to);
        const frame = transition.connect_after('new-frame', (_, elapsed) => {
            const t = Math.min(1, elapsed / (seconds * 1000));
            const state = stepSpring(from - to, speed, t * seconds, frequency, 0.86);
            speeds.set(name, {
                velocity: state.velocity * (1 - t ** 4) - 4 * t ** 3 * state.offset / seconds,
                time: GLib.get_monotonic_time(),
            });
            // Taper the residual to zero so the final frame lands exactly.
            actor[name] = Math.clamp(to + state.offset * (1 - t ** 4), lower, upper);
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
        global.window_manager.disconnectObject(this);
        this.#injections.clear();
        for (const cleanup of this.#rebounds.values())
            cleanup();
        for (const transition of this.#active.keys())
            this.#detach(transition);
    }
}
