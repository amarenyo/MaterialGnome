import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Pango from 'gi://Pango';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import {Slider} from 'resource:///org/gnome/shell/ui/slider.js';

import {PlaybackPosition} from './playback-position.js';
import {CapsuleMenu} from './capsule-menu.js';
import {MediaSessions, readPlayer} from './media-sessions.js';

export const CAPSULE_ROLE = 'material-gnome-capsule';

function singleLineLabel(styleClass, name) {
    const label = new St.Label({
        style_class: styleClass,
        name,
        y_align: Clutter.ActorAlign.CENTER,
    });
    label.clutter_text.ellipsize = Pango.EllipsizeMode.END;
    return label;
}

function playerButton(name, label, iconName, action, prominent = false) {
    const button = new St.Button({
        name,
        accessible_name: label,
        style_class: prominent ? 'button default material-capsule-control' : 'button material-capsule-control',
        can_focus: true,
        child: new St.Icon({icon_name: iconName, icon_size: prominent ? 22 : 16}),
    });
    button.connect('clicked', action);
    return button;
}

function setAvailable(button, enabled) {
    button.reactive = enabled;
    button.can_focus = enabled;
    if (enabled)
        button.remove_style_pseudo_class('disabled');
    else
        button.add_style_pseudo_class('disabled');
}

function formatTime(microseconds) {
    const seconds = Math.floor(microseconds / 1_000_000);
    const minutes = Math.floor(seconds / 60);
    return `${minutes}:${String(seconds % 60).padStart(2, '0')}`;
}

export class MediaCapsule {
    get panelActor() {
        return this.#menu.actor;
    }

    #indicator;
    #menu;
    #art;
    #fallbackArt;
    #artUrl = '';
    #loader;
    #artTimeout = 0;
    #subtitle;
    #title;
    #previous;
    #toggle;
    #next;
    #raise;
    #seek;
    #elapsed;
    #duration;
    #sessions;
    #session = null;
    #state = null;
    #position = new PlaybackPosition();
    #positionSerial = 0;
    #positionSource = 0;
    #updatingSlider = false;
    #drag = null;
    #openSignal;

    constructor() {
        this.#indicator = new PanelMenu.Button(0.5, 'Material Capsule', true);
        this.#indicator.add_style_class_name('material-capsule-trigger');
        const slot = Main.panel.statusArea.dateMenu;

        const parts = this.#buildParts();
        this.#menu = new CapsuleMenu(this.#indicator, slot, parts);
        this.#indicator.setMenu(this.#menu);
        this.#openSignal = this.#menu.connect('open-state-changed', (_menu, open) => {
            if (open)
                this.#syncPolling();
            else
                this.#stopPolling();
        });

        Main.panel.addToStatusArea(CAPSULE_ROLE, this.#indicator, 1, 'center');
        // The native date menu reserves the central slot and anchors the calendar.
        this.#indicator.container.hide();
        this.#menu.attach();
        this.#sessions = new MediaSessions(session => this.#update(session), position => {
            this.#positionSerial++;
            this.#position.seek(position, GLib.get_monotonic_time());
            this.#showPosition();
        });
        // During logout the shell can dispose chrome before disabling extensions.
        St.ThemeContext.get_for_stage(global.stage).connectObject('notify::scale-factor', () => {
            if (this.#artUrl)
                this.#showArtwork(this.#artUrl, true);
        }, this.#menu.actor);
        this.#menu.actor.connect('destroy', () => this.#disconnectPlayer());
    }

    #buildParts() {
        const empty = singleLineLabel('material-capsule-state', 'material-capsule-empty');
        empty.text = 'Starte Musik oder ein Video.';
        this.#raise = playerButton('material-capsule-raise', 'Player in den Vordergrund holen',
            'focus-windows-symbolic', () => this.#sessions.raise(this.#session));

        this.#art = new St.Widget({
            name: 'material-capsule-art',
            style_class: 'material-capsule-art',
            layout_manager: new Clutter.BinLayout(),
            clip_to_allocation: true,
        });
        this.#fallbackArt = new St.Icon({
            style_class: 'material-capsule-art-icon',
            icon_name: 'audio-x-generic-symbolic',
            icon_size: 26,
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this.#fallbackArt.set_pivot_point(0.5, 0.5);
        this.#art.add_child(this.#fallbackArt);

        this.#title = singleLineLabel('material-capsule-title', 'material-capsule-title');
        this.#title.text = 'Medien';
        this.#subtitle = singleLineLabel('material-capsule-state', 'material-capsule-state');

        this.#seek = new Slider(0);
        this.#seek.name = 'material-capsule-seek';
        this.#seek.accessible_name = 'Wiedergabeposition';
        this.#seek.add_style_class_name('material-capsule-seek');
        this.#seek.connect('notify::value', () => {
            if (this.#updatingSlider)
                return;
            if (this.#drag)
                this.#elapsed.text = formatTime(this.#seek.value * (this.#state?.duration ?? 0));
            else
                this.#setPosition();
        });
        this.#seek.connect('drag-begin', () => {
            this.#drag = {session: this.#session, trackId: this.#state?.trackId};
        });
        this.#seek.connect('drag-end', () => {
            const drag = this.#drag;
            this.#drag = null;
            if (drag && drag.session === this.#session && drag.trackId === this.#state?.trackId)
                this.#setPosition();
            this.#showPosition();
        });
        this.#elapsed = singleLineLabel('material-capsule-times', 'material-capsule-elapsed');
        this.#duration = singleLineLabel('material-capsule-times', 'material-capsule-duration');
        this.#duration.clutter_text.line_alignment = Pango.Alignment.RIGHT;

        this.#previous = playerButton('material-capsule-previous', 'Zurück',
            'media-skip-backward-symbolic', () => this.#control('Previous'));
        this.#toggle = playerButton('material-capsule-toggle', 'Wiedergabe',
            'media-playback-start-symbolic', () => this.#control('PlayPause'), true);
        this.#next = playerButton('material-capsule-next', 'Weiter',
            'media-skip-forward-symbolic', () => this.#control('Next'));
        this.#toggle.child.set_pivot_point(0.5, 0.5);
        return {
            empty,
            raise: this.#raise,
            art: this.#art,
            title: this.#title,
            state: this.#subtitle,
            seek: this.#seek,
            elapsed: this.#elapsed,
            duration: this.#duration,
            previous: this.#previous,
            toggle: this.#toggle,
            next: this.#next,
        };
    }

    #update(session) {
        const previous = this.#state;
        const state = readPlayer(session);
        const changed = session !== this.#session || state?.trackId !== previous?.trackId ||
            state?.title !== previous?.title;
        const transition = changed || state?.status !== previous?.status;
        if (changed)
            this.#position = new PlaybackPosition();
        if (transition) {
            this.#positionSerial++;
            const now = GLib.get_monotonic_time();
            if (state?.status === 'Paused')
                this.#position.pause(now);
            else if (state?.status === 'Playing')
                this.#position.resume(now);
        }
        this.#session = session;
        this.#state = state;
        const playing = state?.status === 'Playing';
        this.#subtitle.text = state?.subtitle ?? '';
        const name = state?.title || 'Medien';
        this.#title.text = name;
        this.#indicator.accessible_name = `Material Capsule, ${name}`;
        this.#menu.setMediaState(Boolean(state), playing);

        if (!state) {
            this.#showArtwork('');
            return;
        }

        this.#toggle.child.icon_name = playing ? 'media-playback-pause-symbolic' : 'media-playback-start-symbolic';
        this.#toggle.accessible_name = playing ? 'Pause' : 'Wiedergabe';
        setAvailable(this.#toggle, state.canToggle);
        setAvailable(this.#next, state.canNext);
        setAvailable(this.#previous, state.canPrevious);
        setAvailable(this.#raise, state.canRaise);
        this.#seek.reactive = state.canSeek && state.duration > 0;
        this.#seek.can_focus = this.#seek.reactive;
        this.#showArtwork(state.artwork, state.hasAlbum !== previous?.hasAlbum);
        this.#showPosition();
        if (transition)
            this.#syncPolling(true);
    }

    #showArtwork(url, reload = false) {
        if (!reload && this.#artUrl === url)
            return;
        this.#clearLoader();
        this.#artUrl = url;
        if (!url.startsWith('file://')) {
            this.#menu.setArtwork(null);
            this.#fallbackArt.show();
            return;
        }

        const file = Gio.File.new_for_uri(url);
        if (!file.is_native())
            return;
        const scale = St.ThemeContext.get_for_stage(global.stage).scale_factor;
        const artwork = St.TextureCache.get_default().load_file_async(file,
            512 * scale, 512 * scale, scale, this.#art.get_resource_scale());
        this.#loader = artwork;
        // Keep the old cover until the replacement is ready, but not indefinitely
        // when a player publishes an unreadable or expired cache file.
        this.#artTimeout = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 1800, () => {
            this.#artTimeout = 0;
            this.#menu.setArtwork(null);
            this.#fallbackArt.show();
            return GLib.SOURCE_REMOVE;
        });
        let loaded = false;
        const sync = () => {
            if (loaded || this.#loader !== artwork || !artwork.content || artwork.opacity === 0)
                return;
            const texture = artwork.content.get_texture();
            // St.ImageContent may report the requested square instead of the decoded size.
            if (!texture)
                return;
            const width = texture.get_width();
            const height = texture.get_height();
            if (width <= 0 || height <= 0)
                return;
            loaded = true;
            if (this.#artTimeout)
                GLib.source_remove(this.#artTimeout);
            this.#artTimeout = 0;
            this.#fallbackArt.hide();
            this.#menu.setArtwork(artwork.content, width / height, this.#state?.hasAlbum);
        };
        artwork.connect('notify::opacity', sync);
        artwork.connect('notify::content', sync);
        sync();
    }

    #control(action) {
        this.#sessions.control(this.#session, action);
    }

    #setPosition() {
        if (!this.#state?.canSeek || this.#state.duration <= 0)
            return;
        this.#position.seek(this.#seek.value * this.#state.duration, GLib.get_monotonic_time());
        this.#positionSerial++;
        this.#sessions.seek(this.#session, this.#state.trackId, this.#position.value);
        this.#elapsed.text = formatTime(this.#position.value);
    }

    #showPosition() {
        if (!this.#state || this.#drag)
            return;
        const {duration} = this.#state;
        const position = duration ? Math.min(duration, this.#position.value) : this.#position.value;
        this.#updatingSlider = true;
        this.#seek.value = duration ? position / duration : 0;
        this.#updatingSlider = false;
        this.#elapsed.text = formatTime(position);
        this.#duration.text = duration ? formatTime(duration) : '–:––';
    }

    #syncPolling(transition = false) {
        if (this.#positionSource)
            GLib.source_remove(this.#positionSource);
        this.#positionSource = 0;
        const playing = this.#state?.status === 'Playing';
        // Sample once on pause, including when the card is closed. Reopening
        // a paused card must not replace that snapshot with a drifting clock.
        if (transition || playing)
            void this.#refreshPosition();
        if (playing && this.#menu.isOpen) {
            this.#positionSource = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 1, () => {
                void this.#refreshPosition();
                return GLib.SOURCE_CONTINUE;
            });
        }
    }

    async #refreshPosition() {
        const session = this.#session;
        if (!session || this.#drag)
            return;

        const serial = ++this.#positionSerial;
        try {
            const position = await this.#sessions.position(session);
            if (serial !== this.#positionSerial || this.#drag)
                return;
            this.#position.sample(position, GLib.get_monotonic_time(), this.#state.rate);
            this.#showPosition();
        } catch {
            // Position is optional. Keep the last reported position.
        }
    }

    #stopPolling() {
        if (this.#positionSource)
            GLib.source_remove(this.#positionSource);
        this.#positionSource = 0;
        // Let an in-flight pause snapshot finish even when closing immediately.
        if (this.#state?.status !== 'Paused' || !this.#sessions)
            this.#positionSerial++;
        this.#drag = null;
    }

    #clearLoader() {
        if (this.#artTimeout)
            GLib.source_remove(this.#artTimeout);
        this.#artTimeout = 0;
        this.#loader?.destroy();
        this.#loader = null;
    }

    #disconnectPlayer() {
        this.#positionSerial++;
        this.#clearLoader();
        this.#stopPolling();
        this.#sessions?.destroy();
        this.#sessions = null;
    }

    destroy() {
        this.#disconnectPlayer();
        this.#menu.disconnect(this.#openSignal);
        this.#indicator.destroy();
    }
}
