"""Small MPRIS fixture for a private session bus."""
import os
import dbus.service
from dbus.mainloop.glib import DBusGMainLoop
from gi.repository import GLib

DBusGMainLoop(set_as_default=True)
root = 'org.mpris.MediaPlayer2'
player = root + '.Player'


class Player(dbus.service.Object):
    status = 'Playing'
    started = GLib.get_monotonic_time()

    @dbus.service.signal(dbus.PROPERTIES_IFACE, signature='sa{sv}as')
    def PropertiesChanged(self, interface, changes, invalidated):
        pass

    @dbus.service.method(player, in_signature='', out_signature='')
    def PlayPause(self):
        self.status = 'Paused' if self.status == 'Playing' else 'Playing'
        self.PropertiesChanged(player, dict(PlaybackStatus=self.status), [])

    @dbus.service.method(player, in_signature='', out_signature='')
    def Stop(self):
        self.status = 'Stopped'
        self.PropertiesChanged(player, dict(PlaybackStatus=self.status), [])

    @dbus.service.method(player, in_signature='', out_signature='')
    def Next(self):
        os.environ['TEST_ART_URL'] = 'file:///usr/share/backgrounds/gnome/blobs-l.svg'
        os.environ['TEST_TITLE'] = 'Second Light'
        os.environ['TEST_ALBUM'] = 'Daybreak'
        self.PropertiesChanged(player, dict(Metadata=self.GetAll(player)['Metadata']), [])

    @dbus.service.method(dbus.PROPERTIES_IFACE, in_signature='s', out_signature='a{sv}')
    def GetAll(self, interface):
        if interface == root:
            return dict(Identity='org.example.TestPlayer', CanRaise=True)
        return dict(PlaybackStatus=self.status, CanControl=True, CanPause=True, CanPlay=True,
                    CanGoPrevious=True, CanGoNext=True, CanSeek=True,
                    Position=dbus.Int64(73000000 + (GLib.get_monotonic_time() - self.started
                                                   if os.getenv("TEST_DRIFT") else 0)),
                    Metadata=dbus.Dictionary({
                        'xesam:artist': dbus.Array([os.getenv('TEST_ARTIST', '')], signature='s'),
                        'xesam:album': os.getenv('TEST_ALBUM', ''),
                        'xesam:title': os.getenv('TEST_TITLE', 'Midnight Drive'),
                        'mpris:trackid': dbus.ObjectPath('/track/1'),
                        'mpris:length': dbus.Int64(218000000),
                        'mpris:artUrl': os.getenv('TEST_ART_URL', 'file:///usr/share/backgrounds/gnome/blobs-d.svg')
                    }, signature='sv'))

    @dbus.service.method(dbus.PROPERTIES_IFACE, in_signature='ss', out_signature='v')
    def Get(self, interface, key):
        return self.GetAll(interface)[key]


name = dbus.service.BusName(root + '.Fixture', bus=dbus.SessionBus())
fixture = Player(name, '/org/mpris/MediaPlayer2')
GLib.MainLoop().run()
