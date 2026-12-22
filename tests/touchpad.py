import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'touchpad'))
from edges import Gesture, Pad, SLOT, TRACKING, X, Y


class EdgeTests(unittest.TestCase):
    def test_direction_and_reversal(self):
        for x, side in [(4, 'volume'), (92, 'brightness')]:
            g = Gesture(95, 56)
            self.assertIsNone(g.update(1, x, 25))
            self.assertIsNone(g.update(1, x, 22))
            self.assertEqual(g.update(1, x, 21), side + '-up')
            self.assertEqual(g.update(1, x, 18), side + '-up')
            self.assertEqual(g.update(1, x, 22), side + '-down')
            self.assertIsNone(g.update(None))

    def test_exclusions(self):
        for x, y, next_x in [(30, 25, 1), (4, 51, 4), (5, 22, 12)]:
            g = Gesture(95, 56)
            g.update(1, x, y)
            self.assertIsNone(g.update(1, next_x, 10))
            self.assertIsNone(g.update(1, x, 5))

    def test_multitouch_and_click_cancel_until_lift(self):
        pad = Pad((100, 1050, 10), (200, 760, 10))
        def frame(*events):
            for code, value in events:
                pad.event(3, code, value)
            return pad.event(0, 0, 0)
        frame((TRACKING, 3), (X, 1010), (Y, 400))
        self.assertEqual(frame((Y, 450)), 'brightness-down')
        frame((SLOT, 1), (TRACKING, 4))
        frame((TRACKING, -1), (SLOT, 0))
        self.assertIsNone(frame((Y, 510)))
        frame((TRACKING, -1))
        frame((TRACKING, 5), (X, 130), (Y, 440))
        self.assertEqual(frame((Y, 390)), 'volume-up')
        pad.event(1, 272, 1)
        self.assertIsNone(frame((Y, 300)))
        pad.event(1, 272, 0)
        self.assertIsNone(frame((Y, 250)))


if __name__ == '__main__':
    unittest.main()
