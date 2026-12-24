import unittest

import numpy as np

from server import clean_wall_alpha, filter_instances, floor_envelope


class MaskPostprocessingTests(unittest.TestCase):
    def test_wall_cleanup_removes_small_island_and_keeps_protected_pixels(self):
        alpha = np.zeros((200, 200), dtype=np.float32)
        alpha[30:160, 10:110] = 1
        alpha[40:42, 160:162] = 1
        blocked = np.zeros_like(alpha, dtype=bool)
        blocked[70:90, 40:60] = True
        cleaned = clean_wall_alpha(alpha, blocked)
        self.assertGreater(cleaned[50, 50], 0.5)
        self.assertEqual(cleaned[40, 160], 0)
        self.assertEqual(cleaned[80, 50], 0)
        self.assertTrue(np.any((cleaned > 0) & (cleaned < 1)))

    def test_sliver_beside_wall_stays_and_distant_blob_goes(self):
        alpha = np.zeros((400, 400), dtype=np.float32)
        alpha[50:350, 20:200] = 1
        alpha[100:140, 203:208] = 1  # sliver next to the wall
        alpha[60:80, 300:330] = 1  # blob far away
        cleaned = clean_wall_alpha(alpha, np.zeros_like(alpha, dtype=bool))
        self.assertGreater(cleaned[120, 205], 0.5)
        self.assertEqual(cleaned[70, 315], 0)

    def test_floor_reflection_misidentified_as_fixture_is_not_protected(self):
        floor = np.zeros((120, 100), dtype=np.float32)
        floor[70:, :] = 0.9
        mask = np.zeros_like(floor, dtype=bool)
        mask[90:, 35:65] = True
        guard = np.zeros_like(floor, dtype=np.uint8)
        toilet = np.zeros_like(floor)
        filter_instances(guard, [("toilet furniture", mask)], np.zeros_like(floor), floor,
                         fixture_probs={"toilet": toilet})
        self.assertEqual(guard[100, 50], 0)
        toilet[mask] = 0.8
        filter_instances(guard, [("toilet furniture", mask)], np.zeros_like(floor), floor,
                         fixture_probs={"toilet": toilet})
        self.assertEqual(guard[100, 50], 255)

    def test_window_reflection_is_removed_but_window_and_fixture_remain(self):
        h, w = 120, 100
        floor = np.zeros((h, w), dtype=np.float32)
        floor[70:, :30] = 0.9
        floor[70:, 70:] = 0.9
        window = np.zeros((h, w), dtype=bool)
        window[30:100, 30:70] = True
        fixture = np.zeros((h, w), dtype=bool)
        fixture[90:110, 5:20] = True
        wall = np.zeros_like(floor)
        guard = np.zeros_like(floor, dtype=np.uint8)
        filter_instances(guard, [("window", window), ("toilet furniture", fixture)], wall, floor)
        self.assertTrue(floor_envelope(floor)[85, 50])
        self.assertEqual(guard[50, 50], 255)
        self.assertEqual(guard[85, 50], 0)
        self.assertEqual(guard[100, 10], 255)

    def test_wall_misidentified_as_door_frame_is_not_protected(self):
        wall = np.zeros((100, 100), dtype=np.float32)
        wall[20:80, 20:70] = 0.9
        mask = wall > 0.5
        guard = np.zeros_like(wall, dtype=np.uint8)
        filter_instances(guard, [("door frame", mask)], wall, np.zeros_like(wall), np.zeros_like(wall))
        self.assertEqual(int(guard.sum()), 0)

    def test_real_door_is_preserved_when_wall_overlaps(self):
        wall = np.zeros((100, 100), dtype=np.float32)
        wall[20:90, 10:30] = 0.9
        door = np.zeros_like(wall)
        door[30:85, 14:26] = 0.8
        mask = wall > 0.5
        guard = np.zeros_like(wall, dtype=np.uint8)
        filter_instances(guard, [("door frame", mask)], wall, np.zeros_like(wall), door)
        self.assertEqual(guard[50, 20], 255)
        guard.fill(0)
        filter_instances(guard, [("door frame", mask)], wall, np.zeros_like(wall))
        self.assertEqual(guard[50, 20], 255)

    def test_mirror_touching_floor_is_preserved(self):
        floor = np.zeros((100, 100), dtype=np.float32)
        floor[70:] = 0.9
        mirror = np.zeros_like(floor, dtype=bool)
        mirror[25:90, 35:65] = True
        guard = np.zeros_like(floor, dtype=np.uint8)
        filter_instances(guard, [("mirror", mirror)], np.zeros_like(floor), floor)
        self.assertEqual(guard[80, 50], 255)


if __name__ == "__main__":
    unittest.main()
