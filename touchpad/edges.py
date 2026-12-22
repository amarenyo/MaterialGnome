"""Translate one internal multitouch pad into discrete media-key requests."""
import fcntl
import os
import select
import struct
import sys
from pathlib import Path
from math import trunc

EVENT = struct.Struct('@llHHi')
SLOT, X, Y, TRACKING = 47, 53, 54, 57
EDGE_MM = 7
STEP_MM = 3.5


def axis(fd, code, fallback_mm):
    # EVIOCGABS returns struct input_absinfo (resolution in units/mm).
    data = fcntl.ioctl(fd, 0x80184540 + code, bytes(24))
    _, low, high, _, _, resolution = struct.unpack('6i', data)
    if high <= low:
        raise ValueError('Invalid touchpad dimensions')
    return low, high, resolution or (high - low) / fallback_mm


class Gesture:
    def __init__(self, width, height):
        self.width = width
        self.height = height
        self.contact = None
        self.side = None

    def update(self, contact, x=0, y=0, blocked=False):
        if contact is None:
            self.contact = self.side = None
            return None
        if contact != self.contact:
            self.contact = contact
            self.start_x, self.last_y = x, y
            self.side = 'volume' if x <= EDGE_MM else (
                'brightness' if x >= self.width - EDGE_MM else None)
            if y > self.height - 7:
                self.side = None  # Ignore thumbs resting near the click strip.
        if blocked or abs(x - self.start_x) > 4:
            self.side = None
        if not self.side:
            return None
        dy = self.last_y - y
        if abs(dy) > 15:  # Ignore contact jumps reported by some ELAN pads.
            self.side = None
            return None
        if abs(dy) < STEP_MM:
            return None
        self.last_y -= trunc(dy / STEP_MM) * STEP_MM
        return self.side + ('-up' if dy > 0 else '-down')


class Pad:
    def __init__(self, x_axis, y_axis):
        self.x0, xmax, self.rx = x_axis
        self.y0, ymax, self.ry = y_axis
        self.gesture = Gesture((xmax - self.x0) / self.rx, (ymax - self.y0) / self.ry)
        self.positions = {}
        self.active = {}
        self.buttons = set()
        self.slot = 0
        self.blocked = False

    def event(self, kind, code, value):
        if kind == 3:  # EV_ABS, type B multitouch protocol
            if code == SLOT:
                self.slot = value
            elif code == TRACKING:
                if value == -1:
                    self.active.pop(self.slot, None)
                else:
                    self.active[self.slot] = value
                    if len(self.active) > 1:
                        self.blocked = True
            elif code in (X, Y):
                self.positions.setdefault(self.slot, {})[code] = value
        elif kind == 1 and code in (272, 273, 274, 333, 334, 335, 328):
            # Physical buttons and multi-finger tool flags.
            if value:
                self.buttons.add(code)
                self.blocked = True
            else:
                self.buttons.discard(code)
        elif kind == 0 and code == 3:  # SYN_DROPPED: reopen with fresh state.
            raise InterruptedError()
        elif kind == 0 and code == 0:  # SYN_REPORT
            if not self.active:
                self.blocked = bool(self.buttons)
                self.gesture.update(None)
            elif len(self.active) == 1:
                slot, contact = next(iter(self.active.items()))
                p = self.positions.get(slot, {})
                if X in p and Y in p:
                    return self.gesture.update(contact, (p[X] - self.x0) / self.rx,
                                               (p[Y] - self.y0) / self.ry, self.blocked)
        return None


def read_pad(device):
    with open(device, 'rb', buffering=0) as stream:
        fd = stream.fileno()
        dev = os.fstat(fd).st_rdev
        info = Path(f'/run/udev/data/c{os.major(dev)}:{os.minor(dev)}').read_text().splitlines()
        if ('E:ID_INPUT_TOUCHPAD=1' not in info or 'E:ID_INPUT_KEYBOARD=1' in info or
                'E:ID_INPUT_TOUCHPAD_INTEGRATION=internal' not in info):
            return
        pad = Pad(axis(fd, X, 95), axis(fd, Y, 56))
        while True:
            # The parent owns stdin. Stop immediately when Shell exits.
            ready, _, _ = select.select([0, fd], [], [])
            if 0 in ready:
                return
            events = stream.read(EVENT.size * 64)
            if not events:
                return
            for _, _, kind, code, value in EVENT.iter_unpack(events):
                action = pad.event(kind, code, value)
                if action:
                    print(action, flush=True)


if __name__ == '__main__':
    try:
        read_pad(sys.argv[1])
    except (OSError, ValueError):
        sys.exit(1)
