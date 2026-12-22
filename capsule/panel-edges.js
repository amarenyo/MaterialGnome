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
    #injections = new InjectionManager();
    #settings = Main.panel.statusArea.quickSettings;
    #menu = this.#settings.menu;
    #pointer = this.#menu._boxPointer;
    #surface = new Surface({style_class: 'material-edge', layout_manager: new Clutter.FixedLayout()});
    #mask = notchMask();
    #spring;
    #header;
    #idle = 0;
    #finish = null;
    #open = false;

    constructor() {
        for (const button of [Main.panel.statusArea.activities, this.#settings]) {
            const container = button.container;
            const child = button.get_first_child();
            const mask = notchMask();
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

        const menu = this.#menu;
        const pointer = this.#pointer;
        pointer.add_style_class_name('material-control-pointer');
        menu.box.add_style_class_name('material-control-content');
        menu.actor.insert_child_at_index(this.#surface, 0);
        this.#surface.add_effect(this.#mask);
        // Mirror the live panel indicators without changing their parents,
        // bindings or event handling while the panel remains underneath.
        this.#header = new Clutter.Clone({source: this.#settings._indicators});
        this.#surface.add_child(this.#header);
        this.#spring = new ActorSpring(this.#surface, 'progress', MORPH_SPRING);
        this.#surface.connect('notify::progress', () => this.#layout());
        pointer.connectObject('notify::allocation', () => this.#layout(), this);
        Main.layoutManager.connectObject('monitors-changed', () => this.#queue(), this);
        this.#injections.overrideMethod(pointer, 'open', original => (animate, done) => {
            this.#finish = null;
            this.#open = true;
            original.call(pointer, 0, done);
            this.#layout();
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
            this.#layout();
        });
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
            this.#layout();
            return GLib.SOURCE_REMOVE;
        });
    }

    #layout() {
        const surface = this.#surface;
        const pointer = this.#pointer;
        if (!this.#open && surface.progress === 0) {
            const finish = this.#finish;
            this.#finish = null;
            finish?.();
            this.#menu._overlay.translation_x = this.#menu._overlay.translation_y = 0;
            return;
        }
        const scale = St.ThemeContext.get_for_stage(global.stage).scale_factor;
        const slot = this.#settings.container;
        const [left, top] = slot.get_transformed_position();
        const t = Math.clamp(surface.progress, 0, 1);
        const width = Math.round(slot.width + (pointer.width + 16 * scale - slot.width) * t);
        const height = Math.round(pointer.height * t);
        const x = Math.round(left + slot.width - width);
        const y = Math.round(top + slot.height);
        surface.set_position(x, top);
        surface.set_size(width, slot.height + height);
        shape(surface, this.#mask, scale);
        this.#header.set_size(this.#settings._indicators.width, slot.height);
        this.#header.set_position(Math.round((width - this.#header.width) / 2), 0);
        // Move the real controls together with their bottom edge. Clip only
        // the unrevealed rows, so text and icon sizes stay constant.
        pointer.translation_x = x + 8 * scale - pointer.x;
        pointer.translation_y = y + height - pointer.height - pointer.y;
        this.#menu._overlay.translation_x = pointer.translation_x;
        this.#menu._overlay.translation_y = pointer.translation_y;
        if (t >= 1)
            pointer.remove_clip();
        else
            pointer.set_clip(0, pointer.height - height, Math.max(0, width - 16 * scale), height);
    }

    destroy() {
        if (this.#idle)
            GLib.source_remove(this.#idle);
        this.#spring.destroy();
        this.#injections.clear();
        this.#pointer.disconnectObject(this);
        Main.layoutManager.disconnectObject(this);
        this.#finish?.();
        this.#menu._overlay.translation_x = this.#menu._overlay.translation_y = 0;
        this.#pointer.remove_clip();
        this.#pointer.translation_x = this.#pointer.translation_y = 0;
        this.#pointer.remove_style_class_name('material-control-pointer');
        this.#menu.box.remove_style_class_name('material-control-content');
        this.#surface.destroy();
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
