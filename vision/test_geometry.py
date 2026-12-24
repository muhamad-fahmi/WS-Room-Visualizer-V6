import base64
import unittest

import numpy as np

from geometry import room_geometry
from matting import make_trimap


def synthetic_room(w=160, h=120):
    """Camera yawed 10 degrees in a room: floor 0.8 m below, two perpendicular walls."""
    k = [0.9, 1.2, 0.5, 0.5]
    ys, xs = np.mgrid[:h, :w]
    rays = np.stack([((xs + 0.5) / w - 0.5) / k[0], ((ys + 0.5) / h - 0.5) / k[1], np.ones((h, w))], axis=2)
    a = np.radians(10)
    planes = [((0.0, -1.0, 0.0), -0.8),
              ((-np.sin(a), 0.0, -np.cos(a)), -3.0),
              ((-np.cos(a), 0.0, np.sin(a)), -0.8)]
    t = np.full((h, w), np.inf)
    owner = np.zeros((h, w), dtype=int)
    for i, (n, d) in enumerate(planes):
        den = rays @ np.array(n)
        hit = np.where(np.abs(den) > 1e-6, d / np.where(np.abs(den) > 1e-6, den, 1), np.inf)
        closer = (hit > 0) & (hit < t)
        t[closer], owner[closer] = hit[closer], i
    points = rays * t[..., None]
    normals = np.array([p[0] for p in planes])[owner]
    return points, normals, k, owner, planes


class GeometryTests(unittest.TestCase):
    def test_recovers_planes_labels_and_metric_scale(self):
        points, normals, k, owner, planes = synthetic_room()
        points = points + np.random.default_rng(1).normal(0, 0.004, points.shape)
        out = room_geometry(points, normals, np.ones(owner.shape, bool), k, owner == 0, owner > 0)
        self.assertEqual(len(out["walls"]), 2)
        self.assertAlmostEqual(out["floor"]["d"], -0.8, delta=0.02)
        for wall in out["walls"]:
            self.assertTrue(any(abs(np.dot(wall["n"], n)) > 0.999 and abs(wall["d"] - d) < 0.03 for n, d in planes[1:]))
        a, b = (np.array(w["n"]) for w in out["walls"])
        self.assertLess(abs(a @ b), 1e-6)
        labels = np.frombuffer(base64.b64decode(out["labels"]["data"]), np.uint8).reshape(owner.shape)
        wall_pixels = owner > 0
        same = np.mean((labels[wall_pixels] == labels[owner == 1][0]) == (owner[wall_pixels] == 1))
        self.assertGreater(max(same, 1 - same), 0.98)

    def test_corner_stays_straight_with_noisy_depth(self):
        points, normals, k, owner, _ = synthetic_room()
        points = points + np.random.default_rng(2).normal(0, 0.05, points.shape)
        clean = synthetic_room()[1]
        out = room_geometry(points, clean, np.ones(owner.shape, bool), k, owner == 0, owner > 0)
        labels = np.frombuffer(base64.b64decode(out["labels"]["data"]), np.uint8).reshape(owner.shape)
        rows = [r[o > 0] for r, o in zip(labels, owner) if (o > 0).any()]
        self.assertTrue(all(np.count_nonzero(np.diff(r.astype(int))) <= 1 for r in rows))

    def test_trimap_keeps_object_core_protected(self):
        alpha = np.zeros((100, 160), np.float32)
        alpha[:, :80] = 1
        guard = np.zeros_like(alpha, np.uint8)
        guard[30:70, 60:120] = 255
        alpha[guard > 0] = 0
        trimap = make_trimap(alpha, guard)
        self.assertEqual(trimap[10, 10], 255)
        self.assertEqual(trimap[10, 150], 0)
        self.assertEqual(trimap[10, 80], 128)
        self.assertEqual(trimap[50, 90], 0)


if __name__ == "__main__":
    unittest.main()
