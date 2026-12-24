import unittest

import numpy as np

from straighten import straighten


class StraightenTests(unittest.TestCase):
    def setUp(self):
        h, w = 300, 420
        y, x = np.mgrid[:h, :w]
        teeth = (((x // 9) % 2) * 8 - 4).astype(float)
        self.top = 60 + 0.2 * x
        ceiling = y < self.top + teeth
        floor = y >= 240
        wall = (~ceiling & (y < 234)).astype(np.float32)  # 6 px gap above the floor
        guard = np.zeros((h, w), np.uint8)
        guard[150:240, 180:240] = 255
        wall[guard > 0] = 0
        self.y, self.guard = y, guard > 0
        self.wall, self.floor, self.ceiling = straighten(wall, (floor & ~self.guard).astype(np.float32),
                                                         ceiling.astype(np.float32), guard)

    def test_sawtooth_ceiling_edge_becomes_straight(self):
        inner = np.s_[:, 20:400]
        self.assertGreater(self.wall[inner][(self.y > self.top + 2)[inner] & (self.y < 140)[inner]].min(), 0.9)
        self.assertLess(self.wall[inner][(self.y < self.top - 2)[inner]].max(), 0.1)

    def test_floor_gap_closed_and_objects_untouched(self):
        covered = self.wall + self.floor  # anti-aliased border pixels are shared
        self.assertGreater(covered[225:250, 20:170].min(), 0.9)
        self.assertEqual(self.wall[self.guard].max(), 0)
        self.assertEqual(self.floor[self.guard].max(), 0)
        self.assertLess((self.wall + self.ceiling).max(), 1.001)


class WallFaceTests(unittest.TestCase):
    def test_line_stays_on_its_own_wall_plane(self):
        h, w = 300, 420
        y, x = np.mgrid[:h, :w]
        corner = 320
        top = 45 + 0.4 * np.minimum(x, corner)  # slanted wall, then a level face
        wall = ((y >= top) & (y < 240) & (x < 360)).astype(np.float32)
        result = straighten(wall, (y >= 240).astype(np.float32), (y < top).astype(np.float32),
                            np.zeros((h, w), np.uint8), faces=(x >= corner).astype(np.uint8))[0]
        face = np.s_[:220, corner + 3:357]
        self.assertEqual(int((np.abs(result - wall)[face] > 0.5).sum()), 0)


if __name__ == "__main__":
    unittest.main()
