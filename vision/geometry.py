"""Metric room planes from a monocular point map (OpenCV camera: x right, y down, z forward)."""

import base64

import numpy as np
from scipy import ndimage

MODEL_NAME = "Ruicheng/moge-2-vitl-normal"
_model = None


def predict(image: np.ndarray, device: str):
    """Run MoGe-2. Returns points, normals, valid mask and normalized intrinsics."""
    global _model
    import torch
    from moge.model.v2 import MoGeModel

    if _model is None:
        _model = MoGeModel.from_pretrained(
            MODEL_NAME, revision="cb0e8bbd6b1e243589717c78e750b1ba4c093acf"
        ).to(device).eval()
    tensor = torch.tensor(image / 255.0, dtype=torch.float32, device=device).permute(2, 0, 1)
    out = _model.infer(tensor, use_fp16=device == "cuda")
    points, normals = out["points"].cpu().numpy(), out["normal"].cpu().numpy()
    valid = out["mask"].cpu().numpy().astype(bool) & np.isfinite(points).all(axis=2)
    k = out["intrinsics"].cpu().numpy()
    return points, normals, valid, [float(k[0, 0]), float(k[1, 1]), float(k[0, 2]), float(k[1, 2])]


def unit(v):
    return v / (np.linalg.norm(v, axis=-1, keepdims=True) + 1e-9)


def ransac(points, normals, threshold, rng, up=None, iterations=250):
    """Best plane n.X = d among hypotheses taken from single points and their normals."""
    best, best_count = None, 0
    for i in rng.integers(0, len(points), iterations):
        n = normals[i] if up is None else normals[i] - up * (normals[i] @ up)
        if np.linalg.norm(n) < 0.5:
            continue
        n = unit(n)
        inliers = (np.abs(points @ n - points[i] @ n) < threshold) & (np.abs(normals @ n) > 0.85)
        count = int(inliers.sum())
        if count > best_count:
            best, best_count = inliers, count
    return best


def refine(points, normals, inliers, up=None):
    ns = normals[inliers]
    ns = ns * np.where(ns @ ns[0] < 0, -1, 1)[:, None]
    n = ns.mean(axis=0)
    if up is not None:
        n = n - up * (n @ up)
    n = unit(n)
    d = float(np.median(points[inliers] @ n))
    # Point the normal toward the camera (origin), which means d < 0.
    return (-n, -d) if d > 0 else (n, d)


def sample(points, normals, selected, rng, size=6000):
    ys, xs = np.nonzero(selected)
    if len(ys) > size:
        keep = rng.choice(len(ys), size, replace=False)
        ys, xs = ys[keep], xs[keep]
    p = points[ys, xs]
    return p, unit(normals[ys, xs]), max(0.02, 0.012 * float(np.median(p[:, 2]))) if len(p) else 0.02


def corner(a, b, up, height):
    """Intersection of two walls with the floor, or None when the walls are near parallel."""
    matrix = np.stack([a[0], b[0], up])
    if abs(float(a[0] @ b[0])) > 0.5 or abs(np.linalg.det(matrix)) < 0.3:
        return None
    return np.linalg.solve(matrix, np.array([a[1], b[1], height]))


def plane_record(n, d, u, v, u0, v0):
    return {"n": n.tolist(), "d": float(d), "u": u.tolist(), "v": v.tolist(), "u0": float(u0), "v0": float(v0)}


def wall_labels(points, valid, intrinsics, walls, wall_selected):
    """Which wall each pixel shows. Borders are the lines where two fitted planes meet."""
    height, width = valid.shape
    fx, fy, cx, cy = intrinsics
    ys, xs = np.mgrid[:height, :width]
    rays = np.stack([((xs + 0.5) / width - cx) / fx, ((ys + 0.5) / height - cy) / fy, np.ones((height, width))], axis=2)

    # From inside a room, a ray sees the first wall plane it hits.
    distance = np.full((len(walls), height, width), np.inf)
    for i, (n, d) in enumerate(walls):
        facing = rays @ n
        hit = facing < -1e-6
        distance[i][hit] = d / facing[hit]
    straight = distance.argmin(axis=0).astype(np.uint8)

    # Per-pixel depth is noisy near corners; it only serves to check that rule.
    safe = np.where(valid[..., None], points, 0)
    nearest_plane = np.stack([np.abs(safe @ n - d) for n, d in walls]).argmin(axis=0).astype(np.uint8)
    checked = wall_selected & valid
    agreement = float((straight[checked] == nearest_plane[checked]).mean()) if checked.any() else 0.0
    print(f"pojok: cocok {agreement:.0%} -> {'garis lurus' if agreement >= 0.8 else 'per piksel'}")
    if agreement >= 0.8:
        return straight

    # Rooms with an outward corner or a column: keep the depth result, smoothed.
    if not valid.all():
        fill = ndimage.distance_transform_edt(~valid, return_distances=False, return_indices=True)
        nearest_plane = nearest_plane[tuple(fill)]
    return ndimage.median_filter(nearest_plane, size=max(5, width // 60) | 1)


def room_geometry(points, normals, valid, intrinsics, floor_selected, wall_selected, seed=7):
    rng = np.random.default_rng(seed)
    height_px, width_px = valid.shape
    up, floor = np.array([0.0, -1.0, 0.0]), None

    p, ns, threshold = sample(points, normals, floor_selected & valid, rng)
    if len(p) >= 200:
        inliers = ransac(p, ns, threshold, rng)
        if inliers is not None and inliers.sum() > len(p) * 0.3:
            n, d = refine(p, ns, inliers)
            if n @ np.array([0.0, -1.0, 0.0]) > 0.6:  # a floor faces upward
                up, floor = n, d

    p, ns, threshold = sample(points, normals, wall_selected & valid, rng)
    total, walls = len(p), []
    for _ in range(10):
        if len(walls) >= 4 or len(p) < max(150, total * 0.06):
            break
        inliers = ransac(p, ns, threshold, rng, up)
        if inliers is None or inliers.sum() < max(150, total * 0.06):
            break
        n, d = refine(p, ns, inliers, up)
        if walls:  # snap to the dominant wall when almost parallel or perpendicular
            ref = walls[0][0]
            side = unit(np.cross(up, ref))
            for axis in (ref, -ref, side, -side):
                if n @ axis > np.cos(np.radians(8)):
                    n, d = axis, float(np.median(p[inliers] @ axis))
                    break
        # Noisy depth can yield the same wall twice; keep only one copy.
        if not any(n @ m > np.cos(np.radians(10)) and abs(d - e) < max(0.12, 4 * threshold) for m, e in walls):
            walls.append((n, d))
        p, ns = p[~inliers], ns[~inliers]
    if not walls:
        return None

    if floor is None:
        ys = points[wall_selected & valid] @ up
        floor_height, has_floor = float(np.percentile(ys, 1)), False
    else:
        floor_height, has_floor = floor, True

    records = []
    for i, wall in enumerate(walls):
        u = unit(np.cross(up, wall[0]))
        hits = [corner(wall, other, up, floor_height) for j, other in enumerate(walls) if j != i]
        hit = next((h for h in hits if h is not None), None)
        records.append(plane_record(wall[0], wall[1], u, -up, u @ hit if hit is not None else 0, -floor_height))

    floor_record = None
    if has_floor:
        ref = walls[0]
        a = unit(ref[0] - up * (ref[0] @ up))
        u = unit(np.cross(up, a))
        hit = next((h for h in (corner(ref, o, up, floor_height) for o in walls[1:]) if h is not None), None)
        floor_record = plane_record(up, floor_height, u, a, u @ hit if hit is not None else 0, ref[1])

    labels = wall_labels(points, valid, intrinsics, walls, wall_selected)

    return {
        "intrinsics": intrinsics,
        "floor": floor_record,
        "walls": records,
        "labels": {"w": width_px, "h": height_px, "data": base64.b64encode(labels.tobytes()).decode()},
    }
