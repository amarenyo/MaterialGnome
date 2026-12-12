"""Small MPRIS fixture for a private session bus."""
import os
import dbus.service
from dbus.mainloop.glib import DBusGMainLoop
from gi.repository import GLib

DBusGMainLoop(set_as_default=True)
root = 'org.mpris.MediaPlayer2'
player = root + '.Player'


class Player(dbus.service.Object):
    @dbus.service.method(dbus.PROPERTIES_IFACE, in_signature='s', out_signature='a{sv}')
    def GetAll(self, interface):
        if interface == root:
            return dict(Identity='Musik', CanRaise=True)
        return dict(PlaybackStatus='Playing', CanControl=True, CanPause=True,
                    CanGoPrevious=True, CanGoNext=True, CanSeek=True,
                    Position=dbus.Int64(73000000),
                    Metadata=dbus.Dictionary({
                        'xesam:album': os.getenv('TEST_ALBUM', ''),
                        'xesam:title': 'Midnight Drive',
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
