import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';

import {mediaLabels} from './metadata.js';

const BUS = 'org.freedesktop.DBus';
const BUS_PATH = '/org/freedesktop/DBus';
const PREFIX = 'org.mpris.MediaPlayer2';
const PLAYER_IFACE = `${PREFIX}.Player`;
const PLAYER_PATH = '/org/mpris/MediaPlayer2';
const PROPERTIES = 'org.freedesktop.DBus.Properties';
const TIMEOUT = 3000;

Gio._promisify(Gio.DBusConnection.prototype, 'call', 'call_finish');
Gio._promisify(Gio.DBusProxy, 'new', 'new_finish');
Gio._promisify(Gio.DBusProxy.prototype, 'call', 'call_finish');

function property(proxy, name) {
    return proxy?.get_cached_property(name)?.deepUnpack();
}

function metadataValue(metadata, name) {
    return metadata?.[name]?.deepUnpack();
}

function isTrackId(value) {
    return typeof value === 'string' &&
        value !== '/org/mpris/MediaPlayer2/TrackList/NoTrack' &&
        GLib.Variant.is_object_path(value);
}

export function readPlayer(session) {
    if (!session)
        return null;

    const {player, root} = session;
    const metadata = property(player, 'Metadata');
    const title = metadataValue(metadata, 'xesam:title');
    const artwork = metadataValue(metadata, 'mpris:artUrl');
    const duration = metadataValue(metadata, 'mpris:length');
    const trackId = metadataValue(metadata, 'mpris:trackid');
    const status = property(player, 'PlaybackStatus');
    const rate = property(player, 'Rate');
    const canControl = property(player, 'CanControl') === true;
    return {
        ...mediaLabels(title, metadataValue(metadata, 'xesam:artist'),
            metadataValue(metadata, 'xesam:albumArtist'), metadataValue(metadata, 'xesam:album')),
        status,
        rate: Number.isFinite(rate) && rate > 0 ? rate : 1,
        artwork: typeof artwork === 'string' ? artwork : '',
        duration: Number.isFinite(duration) && duration > 0 ? duration : 0,
        trackId: isTrackId(trackId) ? trackId : null,
        canToggle: canControl && property(player, status === 'Playing' ? 'CanPause' : 'CanPlay') === true,
        canPrevious: canControl && property(player, 'CanGoPrevious') === true,
        canNext: canControl && property(player, 'CanGoNext') === true,
        canSeek: canControl && isTrackId(trackId) && property(player, 'CanSeek') === true,
        canRaise: property(root, 'CanRaise') === true || Boolean(findApp(root)),
    };
}

function findApp(root) {
    const entry = property(root, 'DesktopEntry');
    if (typeof entry !== 'string' || !entry)
        return null;
    const id = entry.endsWith('.desktop') ? entry : `${entry}.desktop`;
    return Shell.AppSystem.get_default().lookup_app(id);
}

export class MediaSessions {
    #bus = Gio.DBus.session;
    #pending = new Gio.Cancellable();
    #watch;
    #entries = new Map();
    #selected = null;
    #onChanged;
    #onSeeked;

    constructor(onChanged, onSeeked) {
        this.#onSeeked = onSeeked;
        this.#onChanged = onChanged;
        this.#watch = this.#bus.signal_subscribe(BUS, BUS, 'NameOwnerChanged', BUS_PATH,
            PREFIX, Gio.DBusSignalFlags.MATCH_ARG0_NAMESPACE,
            (_connection, _sender, _object, _iface, _signal, parameters) => {
                const [name, oldOwner, newOwner] = parameters.deepUnpack();
                if (!name.startsWith(`${PREFIX}.`))
                    return;
                if (oldOwner)
                    this.#remove(name);
                if (newOwner)
                    this.#add(name);
            });
        void this.#discover();
    }

    get selected() {
        return this.#selected;
    }

    async #discover() {
        try {
            const result = await this.#bus.call(BUS, BUS_PATH, BUS, 'ListNames', null,
                new GLib.VariantType('(as)'), Gio.DBusCallFlags.NONE, TIMEOUT, this.#pending);
            if (this.#pending.is_cancelled())
                return;
            for (const name of result.deepUnpack()[0]) {
                if (name.startsWith(`${PREFIX}.`))
                    this.#add(name);
            }
        } catch (error) {
            if (!this.#pending.is_cancelled())
                console.error(`Material Capsule D-Bus discovery: ${error.message}`);
        }
    }

    async #add(name) {
        if (this.#entries.has(name))
            return;

        const entry = {cancellable: new Gio.Cancellable(), signals: []};
        this.#entries.set(name, entry);
        const proxy = iface => Gio.DBusProxy.new(this.#bus, Gio.DBusProxyFlags.DO_NOT_AUTO_START,
            null, name, PLAYER_PATH, iface, entry.cancellable);
        try {
            [entry.player, entry.root] = await Promise.all([proxy(PLAYER_IFACE), proxy(PREFIX)]);
            if (entry.cancellable.is_cancelled())
                return;
            if (!entry.player.g_name_owner || !entry.root.g_name_owner) {
                this.#remove(name);
                return;
            }

            const seeked = entry.player.connect('g-signal::Seeked', (_proxy, _sender, _name, params) => {
                const [position] = params.deepUnpack();
                if (entry === this.#selected && Number.isFinite(position) && position >= 0)
                    this.#onSeeked?.(position);
            });
            entry.signals.push([entry.player, seeked]);
            for (const item of [entry.player, entry.root]) {
                const signal = item.connect('g-properties-changed', () => this.#update());
                entry.signals.push([item, signal]);
            }
            this.#update();
        } catch (error) {
            if (!entry.cancellable.is_cancelled()) {
                this.#remove(name);
                console.debug(`Material Capsule could not open media session: ${error.message}`);
            }
        }
    }

    #remove(name) {
        const entry = this.#entries.get(name);
        if (!entry)
            return;
        entry.cancellable.cancel();
        for (const [proxy, signal] of entry.signals)
            proxy.disconnect(signal);
        this.#entries.delete(name);
        this.#update();
    }

    #update() {
        const entries = [...this.#entries.values()].filter(entry => entry.player?.g_name_owner && entry.root?.g_name_owner);
        const current = entries.includes(this.#selected) ? this.#selected : null;
        const status = entry => property(entry?.player, 'PlaybackStatus');
        this.#selected = status(current) === 'Playing'
            ? current
            : entries.find(entry => status(entry) === 'Playing') ??
                (status(current) === 'Paused' ? current : null) ??
                entries.find(entry => status(entry) === 'Paused') ?? null;
        this.#onChanged?.(this.#selected);
    }

    async position(session) {
        const result = await session.player.call(`${PROPERTIES}.Get`,
            new GLib.Variant('(ss)', [PLAYER_IFACE, 'Position']),
            Gio.DBusCallFlags.NO_AUTO_START, TIMEOUT, session.cancellable);
        const position = result.deepUnpack()[0].deepUnpack();
        return Number.isFinite(position) && position >= 0 ? position : 0;
    }

    control(session, action, parameters = null) {
        this.#call(session, session?.player, action, parameters);
    }

    seek(session, trackId, position) {
        if (isTrackId(trackId))
            this.control(session, 'SetPosition', new GLib.Variant('(ox)', [trackId, Math.round(position)]));
    }

    raise(session) {
        const app = findApp(session?.root);
        if (app)
            app.activate();
        else
            this.#call(session, session?.root, 'Raise');
    }

    #call(session, proxy, action, parameters = null) {
        if (!proxy?.g_name_owner || session.cancellable.is_cancelled())
            return;
        proxy.call(action, parameters, Gio.DBusCallFlags.NO_AUTO_START, TIMEOUT, session.cancellable)
            .catch(error => {
                if (!session.cancellable.is_cancelled())
                    console.debug(`Material Capsule ${action}: ${error.message}`);
            });
    }

    destroy() {
        this.#onChanged = null;
        this.#onSeeked = null;
        this.#pending.cancel();
        this.#bus.signal_unsubscribe(this.#watch);
        for (const name of this.#entries.keys())
            this.#remove(name);
    }
}
