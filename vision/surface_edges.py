"""Subpixel coverage for architectural masks, independent of model inference."""

import numpy as np
from scipy import ndimage


def box_mean(a: np.ndarray, r: int):
    return ndimage.uniform_filter(a, size=2 * r + 1, mode="nearest", output=np.float32)


def grow(a: np.ndarray, r: int):
    return ndimage.maximum_filter(a, size=2 * r + 1, mode="nearest")


def contour_alpha(values: np.ndarray, excluded: np.ndarray):
    """Convert a smoothed 50% contour to a narrow, subpixel coverage ramp."""
    field = ndimage.gaussian_filter(np.where(excluded, 0, values).astype(np.float32), 1.15, mode="nearest")
    # A fixed threshold loses subpixel position. Normalize by the local slope
    # so a broad semantic transition does not leave a translucent fringe.
    gx = ndimage.sobel(field, axis=1, mode="nearest") / 8
    gy = ndimage.sobel(field, axis=0, mode="nearest") / 8
    slope = np.maximum(np.hypot(gx, gy), 0.08)
    coverage = np.clip(0.5 + (field - 0.5) / (1.85 * slope), 0, 1)
    coverage[excluded] = 0
    return coverage
