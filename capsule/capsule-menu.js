import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

import {Visualizer} from './visualizer.js';
import {ArtworkLayer, notchMask} from './artwork.js';
import {ActorSpring} from '../motion/actor-spring.js';
import {artworkFade, coverFraction, capsuleLayout, panelLayout, EMPTY_HEIGHT, EXPANDED_WIDTH, MEDIA_HEIGHT} from './capsule-layout.js';

export const MORPH_SPRING = {
    angularFrequency: 19,
    dampingRatio: 0.9,
    positionTolerance: 0.001,
    velocityTolerance: 0.018,
};

const CapsuleActor = GObject.registerClass({
    Properties: {
        'presence': GObject.ParamSpec.double('presence', null, null,
            GObject.ParamFlags.READWRITE, -1, 2, 0),
        'blend': GObject.ParamSpec.double('blend', null, null,
            GObject.ParamFlags.READWRITE, -1, 2, 1),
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
    #clock;
    #levels;
    #presence;
    #blend;
    #replacing = false;
    #previousCover = new ArtworkLayer();
    #previousBackdrop = new ArtworkLayer(true);
    #current;
    #notch = notchMask();
    #surface = new St.Widget({
        style_class: 'popup-menu-content material-capsule-surface bms-popup-blur-target',
    });
    #drift;
    #playing = false;
    #slotOpacity;
    #settings = St.Settings.get();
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
            style_class: 'material-capsule-frame',
            layout_manager: new Clutter.FixedLayout(),
            reactive: true,
            can_focus: true,
            clip_to_allocation: true,
        });
        this.actor.set_keynav_flags(St.KeynavFlags.WRAP_VERTICALLY);
        global.focus_manager.add_group(this.actor);

        this.actor.add_effect(this.#notch);
        this.actor.add_child(this.#surface);
        this.actor.add_child(this.#previousBackdrop.actor);
        this.actor.add_child(this.#backdrop.actor);
        parts.art.add_child(this.#previousCover.actor);
        this.#clock = new St.Label({style_class: 'material-clock'});
        this.#clock.clutter_text.y_align = Clutter.ActorAlign.CENTER;
        slot._clockDisplay.bind_property('text', this.#clock, 'text', GObject.BindingFlags.SYNC_CREATE);
        this.actor.add_child(this.#clock);
        this.#levels = new Visualizer(this.actor);
        parts.art.add_child(this.#cover.actor);

        // Add the shared controls last, above the secondary controls during the morph.
        for (const [name, actor] of Object.entries(parts)) {
            if (name !== 'art' && name !== 'title' && name !== 'toggle')
                this.actor.add_child(actor);
        }
        for (const actor of [parts.art, parts.title, parts.toggle])
            this.actor.add_child(actor);

        this.#presence = new ActorSpring(this.actor, 'presence', MORPH_SPRING);
        this.#blend = new ActorSpring(this.actor, 'blend', {...MORPH_SPRING, angularFrequency: 4.5, dampingRatio: 1});
        this.actor.connect('notify::presence', () => this.#layout());
        this.actor.connect('notify::blend', () => this.#layout());
        this.#drift = Clutter.Timeline.new_for_actor(this.actor, 12000);
        this.#drift.set_repeat_count(-1);
        this.#drift.connect('new-frame', (_, ms) => {
            const scale = St.ThemeContext.get_for_stage(global.stage).scale_factor;
            const phase = ms * Math.PI / 6000;
            this.#backdrop.drift(phase, scale);
            if (this.#previousBackdrop.actor.visible)
                this.#previousBackdrop.drift(phase, scale);
        });
        this.#spring = new ActorSpring(this.actor, 'morph_progress', MORPH_SPRING);
        this.actor.connect('notify::morph-progress', () => this.#layout());

        const click = new Clutter.ClickGesture();
        click.connect('may-recognize', () => {
            const event = click.get_point_event(0);
            if (event.type() === Clutter.EventType.BUTTON_PRESS && event.get_button() !== 1)
                return false;
            return global.stage.get_event_actor(event) === this.actor;
        });
        click.connect('recognize', () => {
            if (this.#hasMedia || this.isOpen)
                this.toggle();
            else
                this.#slot.menu.toggle();
        });
        this.actor.connect('event', (_actor, event) => {
            if (event.type() !== Clutter.EventType.BUTTON_PRESS || event.get_button() !== 3)
                return Clutter.EVENT_PROPAGATE;
            this.close({animate: false});
            this.#slot.menu.toggle();
            return Clutter.EVENT_STOP;
        });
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
        this.actor.add_style_pseudo_class('idle');
        const syncTheme = () => {
            const light = this.#surface.get_theme_node().get_foreground_color().red < 128;
            this.actor.set_style_class_name(light ? 'material-capsule-frame light' : 'material-capsule-frame');
        };
        this.#surface.connect('style-changed', syncTheme);
        syncTheme();
        this.#slotOpacity = this.#slot.opacity;
        this.#slot.opacity = 0;
        const sync = () => this.#scheduleLayout();
        this.#clock.connect('notify::text', sync);
        this.#clock.connect('style-changed', sync);
        this.#settings.connectObject('notify::reduced-motion', () => this.#syncPlayback(),
            'notify::enable-animations', () => this.#syncPlayback(), this.actor);
        this.actor.connect('notify::mapped', () => this.#syncPlayback());
        this.actor.connect('destroy', () => this.#stopPlayback());
        this.#slot.connectObject('notify::allocation', sync, 'notify::mapped', sync,
            'destroy', () => { this.#slot = null; }, this.actor);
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
        const last = this.#current;
        this.#replacing = Boolean(last && content);
        this.#parts.art.set_style_class_name(content ? 'material-capsule-art' : 'material-capsule-art fallback');
        this.#current = content ? {content, aspect, ratio: album ? 1 : aspect} : null;
        this.#previousCover.setImage(last?.content ?? null, last?.aspect ?? 1);
        this.#previousBackdrop.setImage(last?.content ?? null, last?.aspect ?? 1);
        this.#aspect = last?.ratio ?? this.#current?.ratio ?? 1;
        this.#cover.setImage(content, aspect);
        this.#backdrop.setImage(content, aspect);
        if (!last && !content) {
            this.#layout();
            this.#syncPlayback();
            return;
        }
        this.#blend.jumpTo(0);
        this.#blend.animateTo(1);
        this.#syncPlayback();
        this.#layout();
    }

    #stopPlayback() {
        this.#drift.stop();
        this.#levels.setActive(false, true);
    }

    #syncPlayback() {
        const animate = this.actor.mapped && this.#settings.enable_animations &&
            this.#settings.reduced_motion !== St.ReducedMotion.REDUCE;
        const active = this.#playing && animate;
        this.#levels.setActive(active && !this.isOpen, !animate);
        if (active && this.#current) {
            if (!this.#drift.is_playing())
                this.#drift.start();
        } else {
            this.#drift.pause();
        }
    }

    setMediaState(hasMedia, playing) {
        this.#hasMedia = hasMedia;
        if (hasMedia)
            this.actor.remove_style_pseudo_class('idle');
        else
            this.actor.add_style_pseudo_class('idle');
        this.#playing = playing;
        this.#presence.animateTo(hasMedia ? 1 : 0);
        if (!hasMedia && this.isOpen)
            this.close();
        this.#syncPlayback();
        if (playing)
            this.actor.add_style_pseudo_class('playing');
        else
            this.actor.remove_style_pseudo_class('playing');
        this.#layout();
    }

    open(params = {}) {
        if (!this.#slot?.mapped || !this.#hasMedia || !super.open(params))
            return false;
        this.#syncPlayback();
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
        this.#syncPlayback();
        return true;
    }

    #layout() {
        const monitor = Main.layoutManager.primaryMonitor;
        if (!this.#slot)
            return;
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

        const [, top] = Main.layoutManager.panelBox.get_transformed_position();
        const panelHeight = Main.panel.height / scale;
        const clockWidth = Math.ceil(this.#clock.clutter_text.get_preferred_width(-1)[1] / scale);
        const presence = Math.max(0, Math.min(1, this.actor.presence));
        const panel = panelLayout(clockWidth, panelHeight, presence);
        const blend = Math.max(0, Math.min(1, this.actor.blend));
        const coverProgress = coverFraction(blend);
        const aspect = this.#aspect + ((this.#current?.ratio ?? 1) - this.#aspect) * coverProgress;
        const expandedHeight = this.#hasMedia ? MEDIA_HEIGHT : EMPTY_HEIGHT;
        const expandedScale = Math.max(0.1, Math.min(1,
            (monitor.width / scale - 16) / EXPANDED_WIDTH,
            ((monitor.y + monitor.height - top) / scale - 8) / expandedHeight));
        const layout = capsuleLayout(this.actor.morph_progress, panel.width,
            expandedScale, this.#hasMedia || presence > 0, aspect, panelHeight, presence);
        const width = Math.round(layout.width * scale);
        const height = Math.round(layout.height * scale);
        const x = Math.max(monitor.x, Math.min(
            slotX + (slotWidth - width) / 2, monitor.x + monitor.width - width));
        this.actor.set_position(Math.round(x), Math.round(top));
        this.actor.set_size(width, height);
        // The panel already has desktop blur. Avoid a second rounded BMS layer
        // inside the shoulders. Only fade it in as the player expands.
        this.#surface.opacity = layout.detailOpacity;
        // Keep the external blur inside the antialiased boundary of the mask.
        const inset = 8 * scale + 2;
        this.#surface.set_position(inset, 0);
        this.#surface.set_size(width - 2 * inset, layout.detailOpacity ? height - 2 : 0);
        this.actor.show();
        const density = this.actor.get_resource_scale();
        this.#notch.set_uniform_float('shape', 4, [width * density, height * density,
            8 * scale * density, Math.min(18, layout.height / 2) * scale * density]);
        this.#clock.opacity = layout.clockOpacity;
        this.#clock.set_position(Math.round((width - clockWidth * scale) / 2), 0);
        this.#clock.set_size(clockWidth * scale, panelHeight * scale);
        this.#levels.place(width - (panel.inset + panel.size / 2) * scale, panelHeight * scale,
            scale, layout.sideOpacity);

        const {art, title, toggle} = this.#parts;
        place(art, layout.art, scale);
        art.opacity = panel.opacity;
        const fade = artworkFade(blend, layout.backdropOpacity, this.#replacing);
        const [,, w, h] = layout.art;
        this.#previousCover.place(w * scale, h * scale, scale, Math.round(255 * fade.oldCover));
        this.#cover.place(w * scale, h * scale, scale, Math.round(255 * fade.cover));
        this.#previousBackdrop.place(width, height, scale, fade.previous);
        this.#backdrop.place(width, height, scale, fade.next);
        title.visible = toggle.visible = this.#hasMedia && layout.detailOpacity > 0;
        title.opacity = toggle.opacity = layout.detailOpacity;
        const titleBox = layout.title;
        if (!this.#parts.state.text)
            titleBox[1] += 9 * expandedScale;
        place(title, titleBox, scale, layout.titleScale);
        place(toggle, layout.toggle, scale);
        if (toggle.child.icon_size !== layout.playIconSize)
            toggle.child.icon_size = layout.playIconSize;
        art.get_first_child().set_scale(layout.iconScale, layout.iconScale);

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
        if (this.#slot)
            this.#slot.opacity = this.#slotOpacity;
        this.#stopPlayback();
        this.#presence.destroy();
        this.#blend.destroy();
        this.#spring.destroy();
        this.sourceActor.remove_action(this.#keys);
        super.destroy();
        this.box.destroy();
    }
}
