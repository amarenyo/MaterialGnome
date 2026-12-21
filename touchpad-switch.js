import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import Shell from 'gi://Shell';
import St from 'gi://St';

import {AppSwitcherPopup} from 'resource:///org/gnome/shell/ui/altTab.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {pinchAction} from './motion/pinch.js';
import {AppSwipe} from './motion/app-swipe.js';

const TouchpadAppSwitcher = GObject.registerClass(
class TouchpadAppSwitcher extends AppSwitcherPopup {
    open() {
        if (this._items.length < 2)
            return false;

        // A modal keyboard grab can interrupt the stage's touchpad stream.
        this.reactive = false;
        this._switcherList.reactive = false;
        this.add_child(this._switcherList);
        this._switcherList.connect('item-removed', this._itemRemoved.bind(this));
        Main.overview.connectObject('showing', () => this.destroy(), this);
        this.visible = true;
        this.get_allocation_box();
        return true;
    }

    selectOffset(offset) {
        const count = this._items.length;
        if (count === 0)
            return;

        const direction = Clutter.get_default_text_direction() === Clutter.TextDirection.RTL ? 1 : -1;
        const index = ((offset * direction % count) + count) % count;
        if (index !== this._selectedIndex || !this._highlighted)
            this._select(index, null, true);
        this._highlighted = true;
    }

    commit(time) {
        if (Main.actionMode === Shell.ActionMode.NORMAL &&
            this._items[this._selectedIndex]?.cachedWindows.length && this._selectedIndex !== 0)
            Main.activateWindow(this._items[this._selectedIndex].cachedWindows[0], time);
        this.fadeAndDestroy();
    }

    fadeAndDestroy() {
        if (St.Settings.get().reduced_motion === St.ReducedMotion.REDUCE)
            this.destroy();
        else
            super.fadeAndDestroy();
    }
});

export class TouchpadSwitch {
    #gesture = new AppSwipe();
    #popup = null;
    #signal;
    #pinch;
    #keyboard;

    #handlePinch(event) {
        const phase = event.get_gesture_phase();
        const fingers = event.get_touchpad_gesture_finger_count();
        const window = global.display.focus_window;
        if (phase === Clutter.TouchpadGesturePhase.BEGIN) {
            this.#pinch = window && Main.actionMode === Shell.ActionMode.NORMAL &&
                [3, 4].includes(fingers) ? {window, fingers, scale: 1} : null;
        }
        const pinch = this.#pinch;
        if (!pinch)
            return Clutter.EVENT_PROPAGATE;
        if (phase === Clutter.TouchpadGesturePhase.CANCEL ||
            window !== pinch.window || fingers !== pinch.fingers ||
            Main.actionMode !== Shell.ActionMode.NORMAL) {
            this.#pinch = null;
        } else if (phase === Clutter.TouchpadGesturePhase.UPDATE) {
            pinch.scale = event.get_gesture_pinch_scale();
        } else if (phase === Clutter.TouchpadGesturePhase.END) {
            this.#pinch = null;
            const action = pinchAction(fingers, pinch.scale);
            if (action === 'close-window' && window.can_close()) {
                window.delete(event.get_time());
            } else if (action === 'new-window') {
                const app = Shell.WindowTracker.get_default().get_window_app(window);
                if (app?.can_open_new_window())
                    app.open_new_window(-1);
            } else if (action === 'new-tab' || action === 'close-tab') {
                const key = action === 'new-tab' ? Clutter.KEY_t : Clutter.KEY_w;
                this.#keyboard ??= global.stage.context.get_backend().get_default_seat()
                    .create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
                const send = (symbol, state) =>
                    this.#keyboard.notify_keyval(event.get_time_us(), symbol, state);
                send(Clutter.KEY_Control_L, Clutter.KeyState.PRESSED);
                send(key, Clutter.KeyState.PRESSED);
                send(key, Clutter.KeyState.RELEASED);
                send(Clutter.KEY_Control_L, Clutter.KeyState.RELEASED);
            }
        }
        return Clutter.EVENT_STOP;
    }

    constructor() {
        this.#signal = global.stage.connect('captured-event::touchpad',
            (_actor, event) => this.handleTouchpadEvent(event));
    }

    handleTouchpadEvent(event) {
        if (event.type() === Clutter.EventType.TOUCHPAD_PINCH)
            return this.#handlePinch(event);
        // Four-finger swipes go to GNOME 51's native SwipeTracker.
        if (event.type() !== Clutter.EventType.TOUCHPAD_SWIPE)
            return Clutter.EVENT_PROPAGATE;

        const phase = event.get_gesture_phase();
        const timestampMs = event.get_time_us() / 1000;
        if (phase === Clutter.TouchpadGesturePhase.BEGIN) {
            this.#popup?.destroy();
            const fingers = Main.actionMode === Shell.ActionMode.NORMAL
                ? event.get_touchpad_gesture_finger_count()
                : 0;
            this.#gesture.begin(fingers, timestampMs);
        }

        if (phase === Clutter.TouchpadGesturePhase.END ||
            phase === Clutter.TouchpadGesturePhase.CANCEL) {
            const claimed = this.#gesture.claimed;
            const cancelled = phase === Clutter.TouchpadGesturePhase.CANCEL;
            this.#gesture.end(timestampMs, cancelled);
            if (claimed && this.#popup) {
                if (cancelled)
                    this.#popup.fadeAndDestroy();
                else
                    this.#popup.commit(event.get_time());
            }
            return claimed ? Clutter.EVENT_STOP : Clutter.EVENT_PROPAGATE;
        }

        if (!this.#gesture.claimed && Main.actionMode !== Shell.ActionMode.NORMAL)
            return Clutter.EVENT_PROPAGATE;

        const wasClaimed = this.#gesture.claimed;
        const [dx, dy] = event.get_gesture_motion_delta_unaccelerated();
        const offset = this.#gesture.update(dx, dy, timestampMs);
        if (offset === null)
            return Clutter.EVENT_PROPAGATE;

        if (!wasClaimed)
            this.#openPopup();
        this.#popup?.selectOffset(offset);
        return Clutter.EVENT_STOP;
    }

    #openPopup() {
        const popup = new TouchpadAppSwitcher();
        this.#popup = popup;
        popup.connect('destroy', () => {
            this.#popup = null;
        });
        if (!popup.open())
            popup.destroy();
    }

    destroy() {
        global.stage.disconnect(this.#signal);
        this.#popup?.destroy();
    }
}
