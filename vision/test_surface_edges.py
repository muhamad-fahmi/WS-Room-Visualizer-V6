import unittest

import numpy as np

from surface_edges import contour_alpha


class SurfaceEdgeTests(unittest.TestCase):
    def test_diagonal_has_subpixel_coverage_and_opaque_interior(self):
        y, x = np.mgrid[:120, :200]
        edge = 24 + 0.37 * x
        surface = y >= edge
        alpha = contour_alpha(surface, np.zeros_like(surface))
        self.assertTrue((alpha[y > edge + 3] == 1).all())
        self.assertTrue((alpha[y < edge - 3] == 0).all())
        self.assertGreater(np.count_nonzero((alpha > 0) & (alpha < 1)), 200)
        # Reconstructed edge position should be less stair-stepped.
        before = np.diff(surface.sum(axis=0), n=2)
        after = np.diff(alpha.sum(axis=0), n=2)
        self.assertLess(after.std(), before.std() * 0.35)
        self.assertLess(abs(alpha.sum() - surface.sum()), 5)

    def test_curved_silhouette_and_thin_guard_are_protected(self):
        y, x = np.mgrid[:120, :160]
        guard = ((x - 80)**2 + (y - 60)**2 < 30**2) | (x == 5)
        a = contour_alpha(np.ones_like(x), guard)
        self.assertTrue((a[guard] == 0).all())
        self.assertTrue(0 < a[60, 110] < 1)
        self.assertEqual(a[60, 113], 1)
        self.assertEqual(a[0, 0], 1)

    def test_empty_mask_stays_empty(self):
        a = np.zeros((60, 80), dtype=np.float32)
        self.assertFalse(contour_alpha(a, a > 0).any())
