import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

import {ArtworkLayer} from './artwork.js';
import {ActorSpring} from '../motion/actor-spring.js';
import {capsuleLayout, COMPACT_HEIGHT, EMPTY_HEIGHT, EXPANDED_WIDTH, MEDIA_HEIGHT} from './capsule-layout.js';

const MORPH_SPRING = {
    angularFrequency: 19,
    dampingRatio: 0.9,
    positionTolerance: 0.001,
    velocityTolerance: 0.018,
};

const CapsuleActor = GObject.registerClass({
    Properties: {
        'morph-progress': GObject.ParamSpec.double('morph-progress', null, null,
            GObject.ParamFlags.READWRITE | GObject.ParamFlags.EXPLICIT_NOTIFY, -1, 2, 0),
    },
}, class CapsuleActor extends St.Widget {
    #progress = 0;

    get morph_progress() {
        return this.#progress;
    }

    set morph_progress(value) {
        if (this.#progress === value)
            return;
        this.#progress = value;
        this.notify('morph-progress');
    }
});

function place(actor, box, scale, transform = 1) {
    const [x, y, width, height] = box;
    actor.set_position(x * scale, y * scale);
    actor.set_size(width * scale / transform, height * scale / transform);
    actor.set_scale(transform, transform);
}

// The panel reserves a fixed slot. A single chrome actor draws the Capsule
// and carries its controls through the compact and expanded layouts.
export class CapsuleMenu extends PopupMenu.PopupMenuBase {
    #slot;
    #parts;
    #spring;
    #keys;
    #hasMedia = false;
    #aspect = 1;
    #cover = new ArtworkLayer();
    #backdrop = new ArtworkLayer(true);
    #layoutRequest = 0;

    constructor(source, slot, parts) {
        super(source);
        this.#slot = slot;
        this.#parts = parts;
        this.actor = new CapsuleActor({
            name: 'material-capsule-card',
            style_class: 'popup-menu-content material-capsule-surface bms-popup-blur-target',
            layout_manager: new Clutter.FixedLayout(),
            reactive: true,
            can_focus: true,
            clip_to_allocation: true,
        });
        this.actor.set_keynav_flags(St.KeynavFlags.WRAP_VERTICALLY);
        global.focus_manager.add_group(this.actor);

        this.actor.add_child(this.#backdrop.actor);
        parts.art.add_child(this.#cover.actor);

        // Add the shared controls last, above the secondary controls during the morph.
        for (const [name, actor] of Object.entries(parts)) {
            if (name !== 'art' && name !== 'title' && name !== 'toggle')
                this.actor.add_child(actor);
        }
        for (const actor of [parts.art, parts.title, parts.toggle])
            this.actor.add_child(actor);

        this.#spring = new ActorSpring(this.actor, 'morph_progress', MORPH_SPRING);
        this.actor.connect('notify::morph-progress', () => this.#layout());

        const click = new Clutter.ClickGesture();
        click.connect('may-recognize', () => {
            const event = click.get_point_event(0);
            return global.stage.get_event_actor(event) === this.actor;
        });
        click.connect('recognize', () => this.toggle());
        this.actor.add_action_full('material-capsule-toggle-surface', Clutter.EventPhase.BUBBLE, click);

        this.#keys = new Clutter.KeyController();
        this.#keys.connect('key-press', controller => {
            const [, symbol] = controller.get_key();
            if (symbol === Clutter.KEY_space || symbol === Clutter.KEY_Return)
                this.toggle();
            else if (symbol === Clutter.KEY_Down)
                this.open();
            else
                return Clutter.EVENT_PROPAGATE;
            return Clutter.EVENT_STOP;
        });
        source.add_action(this.#keys);
    }

    attach() {
        const sync = () => this.#scheduleLayout();
        this.#slot.connectObject('notify::allocation', sync, 'notify::mapped', sync, this.actor);
        Main.layoutManager.panelBox.connectObject(
            'notify::allocation', sync, 'notify::translation-y', sync, this.actor);
        Main.layoutManager.connectObject(
            'monitors-changed', sync,
            'system-modal-opened', () => this.close({animate: false}),
            this.actor);
        St.ThemeContext.get_for_stage(global.stage).connectObject('notify::scale-factor', sync, this.actor);
        sync();
    }

    #scheduleLayout() {
        if (this.#layoutRequest)
            return;
        this.#layoutRequest = GLib.idle_add(GLib.PRIORITY_HIGH_IDLE, () => {
            this.#layoutRequest = 0;
            this.#layout();
            return GLib.SOURCE_REMOVE;
        });
    }

    isEmpty() {
        return false;
    }

    setArtwork(content, aspect = 1, album = false) {
        this.#aspect = album ? 1 : aspect;
        this.#cover.setImage(content, aspect);
        this.#backdrop.setImage(content, aspect);
        this.#layout();
    }

    setMediaState(hasMedia, playing) {
        this.#hasMedia = hasMedia;
        if (playing)
            this.actor.add_style_pseudo_class('playing');
        else
            this.actor.remove_style_pseudo_class('playing');
        this.#layout();
    }

    open(params = {}) {
        if (!this.#slot.mapped || !super.open(params))
            return false;
        this.actor.get_parent().set_child_above_sibling(this.actor, null);
        if (params.animate === false)
            this.#spring.jumpTo(1);
        else
            this.#spring.animateTo(1);
        return true;
    }

    close(params = {}) {
        if (!super.close(params))
            return false;
        if (params.animate === false)
            this.#spring.jumpTo(0);
        else
            this.#spring.animateTo(0);
        return true;
    }

    #layout() {
        const monitor = Main.layoutManager.primaryMonitor;
        if (!this.#slot.mapped || !monitor) {
            this.close({animate: false});
            this.actor.hide();
            return;
        }

        const scale = St.ThemeContext.get_for_stage(global.stage).scale_factor;
        const [slotX, slotY] = this.#slot.get_transformed_position();
        const [slotWidth, slotHeight] = this.#slot.get_transformed_size();
        if (![slotX, slotY, slotWidth, slotHeight].every(Number.isFinite))
            return;
        if (slotWidth <= 0 || slotHeight <= 0)
            return;

        const top = slotY + (slotHeight - scale * COMPACT_HEIGHT) / 2;
        const expandedHeight = this.#hasMedia ? MEDIA_HEIGHT : EMPTY_HEIGHT;
        const expandedScale = Math.max(0.1, Math.min(1,
            (monitor.width / scale - 16) / EXPANDED_WIDTH,
            ((monitor.y + monitor.height - top) / scale - 8) / expandedHeight));
        const layout = capsuleLayout(this.actor.morph_progress, slotWidth / scale,
            expandedScale, this.#hasMedia, this.#aspect);
        const width = layout.width * scale;
        const x = Math.max(monitor.x, Math.min(
            slotX + (slotWidth - width) / 2, monitor.x + monitor.width - width));
        this.actor.set_position(Math.round(x), Math.round(top));
        this.actor.set_size(width, layout.height * scale);
        this.actor.show();

        const {art, title, toggle} = this.#parts;
        place(art, layout.art, scale);
        this.#cover.place(layout.art[2] * scale, layout.art[3] * scale, scale);
        this.#backdrop.place(width, layout.height * scale, scale, layout.backdropOpacity);
        place(title, layout.title, scale, layout.titleScale);
        place(toggle, layout.toggle, scale);
        if (toggle.child.icon_size !== layout.playIconSize)
            toggle.child.icon_size = layout.playIconSize;
        art.get_first_child().set_scale(layout.iconScale, layout.iconScale);
        toggle.visible = this.#hasMedia;

        for (const [name, actor] of Object.entries(this.#parts)) {
            if (name === 'art' || name === 'title' || name === 'toggle')
                continue;
            const visible = layout.detailOpacity > 0 && (name === 'empty' ? !this.#hasMedia : this.#hasMedia);
            actor.visible = visible;
            if (visible) {
                place(actor, layout[name], scale);
                actor.opacity = layout.detailOpacity;
            }
        }
    }

    destroy() {
        this.close({animate: false});
        if (this.#layoutRequest)
            GLib.source_remove(this.#layoutRequest);
        this.#spring.destroy();
        this.sourceActor.remove_action(this.#keys);
        super.destroy();
        this.box.destroy();
    }
}
