import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {InjectionManager} from 'resource:///org/gnome/shell/extensions/extension.js';
import {ActorSpring} from '../motion/actor-spring.js';
import {notchMask} from './artwork.js';
import {MORPH_SPRING} from './capsule-menu.js';

const Surface = GObject.registerClass({
    Properties: {
        'progress': GObject.ParamSpec.double('progress', null, null,
            GObject.ParamFlags.READWRITE, -1, 2, 0),
    },
}, class MaterialControlSurface extends St.Widget {});

function shape(actor, mask, scale) {
    const density = actor.get_resource_scale();
    mask.set_uniform_float('shape', 4, [actor.width * density, actor.height * density,
        8 * scale * density, Math.min(18 * scale, actor.height / 2) * density]);
}

export class PanelEdges {
    #buttons = [];
    #settings = Main.panel.statusArea.quickSettings;
    #idle = 0;
    #popups;

    constructor(capsule) {
        for (const button of [Main.panel.statusArea.activities, this.#settings]) {
            const container = button.container;
            const child = button.get_first_child();
            const mask = notchMask(button === this.#settings ? 'right' : 'left');
            this.#buttons.push({button, container, child, mask, align: child.x_align});
            child.x_align = Clutter.ActorAlign.CENTER;
            container.add_style_class_name('material-edge');
            button.add_style_class_name('material-edge-button');
            container.add_effect(mask);
            child.connectObject('child-added', () => this.#queue(),
                'child-removed', () => this.#queue(), this);
            for (const actor of [container, child])
                actor.connectObject('notify::allocation', () => this.#queue(), this);
        }

        this.#popups = [
            new PanelPopup(this.#settings, this.#settings.container, false),
            new PanelPopup(Main.panel.statusArea.dateMenu, capsule, true),
        ];
        Main.layoutManager.connectObject('monitors-changed', () => this.#queue(), this);
        this.#queue();
    }

    #queue() {
        if (this.#idle)
            return;
        this.#idle = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            this.#idle = 0;
            const scale = St.ThemeContext.get_for_stage(global.stage).scale_factor;
            const width = Math.max(...this.#buttons.map(({button}) => button.get_preferred_width(-1)[1]));
            for (const {container, mask} of this.#buttons) {
                if (container.width !== width)
                    container.width = width;
                shape(container, mask, scale);
            }
            for (const popup of this.#popups)
                popup.layout();
            return GLib.SOURCE_REMOVE;
        });
    }

    destroy() {
        if (this.#idle)
            GLib.source_remove(this.#idle);
        Main.layoutManager.disconnectObject(this);
        for (const popup of this.#popups)
            popup.destroy();
        for (const {container, button, child, mask, align} of this.#buttons) {
            container.disconnectObject(this);
            child.disconnectObject(this);
            container.remove_effect(mask);
            container.remove_style_class_name('material-edge');
            button.remove_style_class_name('material-edge-button');
            container.width = -1;
            child.x_align = align;
        }
    }
}

// Animate the native tile icons, keeping their bindings and input targets intact.
function destinations(button) {
    const network = button._network;
    const source = network?._primaryIndicator;
    const toggle = source?.icon_name?.includes('wired')
        ? network?._wiredToggle : network?._wirelessToggle;
    return [
        [source, toggle?._box?.get_first_child()?._icon],
        [button._system?._indicator, button._system?._systemItem?.powerToggle?._icon],
        [button._volumeOutput?._indicator, button._volumeOutput?._output?._icon],
    ];
}

class PanelPopup {
    #injections = new InjectionManager();
    #button;
    #slot;
    #calendar;
    #menu;
    #pointer;
    #surface = new Surface({style_class: 'material-edge', visible: false});
    #mask;
    #spring;
    #clock;
    #metrics;
    #finish = null;
    #open = false;
    #moving = new Set();

    constructor(button, slot, calendar) {
        this.#button = button;
        this.#slot = slot;
        this.#calendar = calendar;
        const menu = this.#menu = button.menu;
        const pointer = this.#pointer = menu._boxPointer;
        this.#mask = notchMask(calendar ? 'center' : 'right');
        this.#surface.add_effect(this.#mask);
        pointer.get_parent().insert_child_below(this.#surface, pointer);
        pointer.add_style_class_name('material-control-pointer');
        menu.box.add_style_class_name('material-control-content');
        if (calendar) {
            this.#clock = new St.Label({style_class: 'material-clock', visible: false,
                style: 'color: white;'});
            pointer.get_parent().add_child(this.#clock);
            // PopupMenu raises its own actor after opening. Keep the black
            // surface directly behind it and the compact date above it.
            this.#injections.overrideMethod(menu, 'open', original => (...args) => {
                const opened = original.apply(menu, args);
                if (opened) {
                    const parent = pointer.get_parent();
                    parent.set_child_below_sibling(this.#surface, pointer);
                    parent.set_child_above_sibling(this.#clock, pointer);
                }
                return opened;
            });
        }
        this.#spring = new ActorSpring(this.#surface, 'progress', MORPH_SPRING);
        this.#surface.connect('notify::progress', () => this.layout());
        pointer.connectObject('notify::allocation', () => this.layout(), this);
        this.#injections.overrideMethod(pointer, 'open', original => (animate, done) => {
            this.#finish = null;
            this.#open = true;
            this.#surface.show();
            original.call(pointer, 0, done);
            this.layout();
            if (animate)
                this.#spring.animateTo(1);
            else
                this.#spring.jumpTo(1);
        });
        this.#injections.overrideMethod(pointer, 'close', original => (animate, done) => {
            if (!pointer.visible)
                return;
            this.#open = false;
            this.#finish = () => original.call(pointer, 0, done);
            if (animate)
                this.#spring.animateTo(0);
            else
                this.#spring.jumpTo(0);
            this.layout();
        });
    }

    #reset() {
        for (const target of this.#moving) {
            target.translation_x = target.translation_y = 0;
            if (this.#calendar) {
                this.#button._date._dayLabel.translation_y = 0;
                target.opacity = 255;
                target.set_scale(1, 1);
                target.remove_clip();
            }
            target.disconnectObject(this);
        }
        this.#moving.clear();
        this.#clock?.hide();
        this.#metrics = null;
    }

    #move(t, shift, top) {
        if (t === 1) {
            this.#reset();
            return;
        }
        const pairs = this.#calendar
            ? [[this.#slot, this.#button._date._dateLabel]]
            : destinations(this.#button);
        for (const [source, target] of pairs) {
            if (!source?.mapped || !target?.mapped || !target.has_allocation())
                continue;
            if (!this.#moving.has(target)) {
                this.#moving.add(target);
                target.connectObject('destroy', () => this.#moving.delete(target), this);
            }
            const [sx, sy] = source.get_transformed_position();
            const [tx, ty] = target.get_transformed_position();
            const endX = tx - target.translation_x;
            const endY = ty - target.translation_y - shift;
            const startX = sx + (source.width - target.width) / 2;
            const startY = sy + (source.height - target.height) / 2;
            if (this.#calendar) {
                const clock = this.#clock;
                // Keep one moving text run. Reveal the month and year from
                // the shared date prefix rather than cross-fading two dates.
                const compact = this.#button._clockDisplay.text;
                const full = target.text;
                if (!this.#metrics || this.#metrics.compact !== compact || this.#metrics.full !== full) {
                    clock.text = compact;
                    const w = clock.get_preferred_width(-1)[1];
                    const h = clock.get_preferred_height(-1)[1];
                    const prefix = compact.match(/^.*?(?=\s+\d{1,2}[:.]\d{2})/u)?.[0];
                    clock.text = prefix || compact;
                    const shortWidth = prefix && full.startsWith(prefix)
                        ? clock.get_preferred_width(-1)[1] : w * 0.55;
                    this.#metrics = {compact, full, w, h, shortWidth};
                }
                const {w, h, shortWidth} = this.#metrics;
                const grow = Math.clamp((t - 0.15) / 0.85, 0, 1);
                const dateX = sx + (source.width - w) / 2;
                const dateY = top + (source.height - h) / 2;
                const x = Math.round(dateX + (endX - dateX) * t);
                const y = Math.round(dateY + (endY - dateY) * t);
                // Keep the weekday one line above the moving date, even
                // while the rest of the calendar is sliding into position.
                this.#button._date._dayLabel.translation_y = y - endY - shift - Math.round(h * (1 - grow));
                clock.visible = grow === 0;
                target.opacity = grow === 0 ? 0 : 255;
                if (grow === 0) {
                    clock.text = compact;
                    clock.set_position(x, y);
                    clock.set_clip(0, 0, Math.ceil(w + (shortWidth - w) * t / 0.15), h);
                } else {
                    // Reveal the actual calendar glyphs. Scaling the clock font
                    // by line height gives different advances at the last frame.
                    const initial = h / Math.max(1, target.height);
                    const zoom = initial + (1 - initial) * Math.min(1, grow / 0.94);
                    const textWidth = target.clutter_text.get_preferred_width(-1)[1];
                    const visible = shortWidth + (textWidth - shortWidth) * grow;
                    target.set_scale(zoom, zoom);
                    target.translation_x = x - endX;
                    target.translation_y = y - endY - shift;
                    if (grow >= 0.98)
                        target.remove_clip();
                    else
                        target.set_clip(0, 0, Math.ceil(visible / zoom), target.height);
                }
                continue;
            }
            target.translation_x = Math.round((startX - endX) * (1 - t));
            target.translation_y = Math.round((startY - endY) * (1 - t) - shift);
        }
    }

    layout() {
        const surface = this.#surface;
        const pointer = this.#pointer;
        if (!this.#open && surface.progress === 0) {
            const finish = this.#finish;
            this.#finish = null;
            this.#reset();
            surface.hide();
            finish?.();
            if (this.#menu._overlay)
                this.#menu._overlay.translation_x = this.#menu._overlay.translation_y = 0;
            return;
        }
        const scale = St.ThemeContext.get_for_stage(global.stage).scale_factor;
        const slot = this.#slot;
        const [left, top] = slot.get_transformed_position();
        const t = Math.clamp(surface.progress, 0, 1);
        const padding = 8 * scale;
        const full = pointer.width + (this.#calendar ? 2 : 1) * padding;
        const width = Math.round(slot.width + (full - slot.width) * t);
        const anchor = this.#calendar ? 0.5 : 1;
        const x = Math.round(left + (slot.width - width) * anchor);
        const height = Math.round(slot.height + (pointer.height + padding - slot.height) * t);
        surface.set_position(x, top);
        surface.set_size(width, height);
        shape(surface, this.#mask, scale);
        // Slide the rows in below the moving symbols. The pointer stays at
        // its full width so labels do not reflow during the reveal.
        const shift = Math.round(Math.min(180 * scale, pointer.height * 0.6) * (1 - t));
        const px = Math.round(left + (slot.width - full) * anchor + padding);
        const py = top + padding + shift;
        pointer.translation_x = px - pointer.x;
        pointer.translation_y = py - pointer.y;
        if (this.#menu._overlay) {
            this.#menu._overlay.translation_x = pointer.translation_x;
            this.#menu._overlay.translation_y = pointer.translation_y;
        }
        if (t >= 1)
            pointer.remove_clip();
        else
            pointer.set_clip(x + padding - px, top - py,
                Math.max(0, width - full + pointer.width), Math.max(slot.height, height - Math.round(14 * scale * (1 - t))));
        this.#move(t, shift, top);
    }

    destroy() {
        this.#spring.destroy();
        this.#injections.clear();
        this.#pointer.disconnectObject(this);
        this.#finish?.();
        this.#reset();
        this.#clock?.destroy();
        if (this.#menu._overlay)
            this.#menu._overlay.translation_x = this.#menu._overlay.translation_y = 0;
        this.#pointer.remove_clip();
        this.#pointer.translation_x = this.#pointer.translation_y = 0;
        this.#pointer.remove_style_class_name('material-control-pointer');
        this.#menu.box.remove_style_class_name('material-control-content');
        this.#surface.destroy();
    }
}
