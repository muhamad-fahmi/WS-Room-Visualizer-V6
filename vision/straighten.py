"""Straighten the wall-ceiling and wall-floor junctions and close the slivers along them."""

import numpy as np
from scipy import ndimage


def fit_lines(points, tolerance, min_length, rng, limit=8):
    """Long, well supported straight runs among boundary points (x, y)."""
    lines = []
    while len(lines) < limit and len(points) >= min_length * 0.5:
        best = None
        for i, j in rng.integers(0, len(points), (400, 2)):
            direction = points[j] - points[i]
            length = np.linalg.norm(direction)
            if length < min_length * 0.5:
                continue
            normal = np.array([-direction[1], direction[0]]) / length
            inliers = np.abs((points - points[i]) @ normal) < tolerance
            if best is None or inliers.sum() > best.sum():
                best = inliers
        if best is None or best.sum() < min_length * 0.5:
            break
        support = points[best]
        center = support.mean(axis=0)
        direction = np.linalg.svd(support - center, full_matrices=False)[2][0]
        along = (support - center) @ direction
        start, end = along.min(), along.max()
        filled = len(np.unique((along / 3).astype(int))) * 3
        if end - start >= min_length and filled >= 0.6 * (end - start):
            lines.append((center, direction, start, end))
        points = points[~best]
    return lines


def snap_junction(wall, other, guard, rng):
    """Replace the jagged border between `wall` and `other` with straight anti-aliased lines."""
    height, width = wall.shape
    tolerance = max(5, width // 70)
    inside = wall > 0.5
    border = inside & ~ndimage.binary_erosion(inside, border_value=1)
    border &= ndimage.distance_transform_edt(~(other > 0.5)) <= tolerance * 3
    # Outlines of objects and the photo frame are not architecture.
    border &= ~ndimage.binary_dilation(guard, iterations=4)
    border[:3] = border[-3:] = False
    border[:, :3] = border[:, -3:] = False
    ys, xs = np.nonzero(border)
    points = np.stack([xs, ys], axis=1).astype(float)
    wall, other = wall.copy(), other.copy()
    gy, gx = np.mgrid[:height, :width]
    for center, direction, start, end in fit_lines(points, tolerance, width * 0.12, rng):
        normal = np.array([-direction[1], direction[0]])
        offset = (gx - center[0]) * normal[0] + (gy - center[1]) * normal[1]
        along = (gx - center[0]) * direction[0] + (gy - center[1]) * direction[1]
        span = (along >= start - tolerance) & (along <= end + tolerance)
        near = span & (np.abs(offset) > tolerance) & (np.abs(offset) <= 2 * tolerance)
        plus, minus = near & (offset > 0), near & (offset < 0)
        if not plus.any() or not minus.any():
            continue
        side = 1 if wall[plus].mean() - other[plus].mean() > wall[minus].mean() - other[minus].mean() else -1
        band = span & (np.abs(offset) <= tolerance + 1) & ~guard
        coverage = np.clip(0.5 + side * offset[band], 0, 1)
        wall[band] = coverage
        other[band] = 1 - coverage
    return wall, other


def close_slivers(wall, floor, ceiling, guard):
    """Give thin unclaimed strips between the floor and a wall or object to the floor."""
    reach = max(3, wall.shape[1] // 150)
    unclaimed = (wall < 0.5) & (floor < 0.5) & (ceiling < 0.5) & ~guard
    near_floor = ndimage.distance_transform_edt(~(floor > 0.5)) <= reach
    near_edge = ndimage.distance_transform_edt(~((wall > 0.5) | guard)) <= reach
    result = floor.copy()
    result[unclaimed & near_floor & near_edge] = 1
    return result


def straighten(wall, floor, ceiling, guard, seed=7):
    rng = np.random.default_rng(seed)
    guard = guard > 0
    ceiling = np.where(wall > 0.5, 0, ceiling).astype(np.float32)
    wall, ceiling = snap_junction(wall, ceiling, guard, rng)
    wall, floor = snap_junction(wall, floor, guard, rng)
    floor = close_slivers(wall, floor, ceiling, guard)
    # The browser cuts walls by the ceiling mask, so the two must never overlap.
    ceiling = np.minimum(ceiling, 1 - wall)
    return wall.astype(np.float32), floor.astype(np.float32), ceiling.astype(np.float32)
