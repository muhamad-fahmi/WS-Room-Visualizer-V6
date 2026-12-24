// Tile coordinates in metres, from the 3D planes returned by the vision server.
(function (g) {
    const dot = (a, x, y) => a[0] * x + a[1] * y + a[2];
    function planeUV(plane, [fx, fy, cx, cy], nx, ny) {
        const x = (nx - cx) / fx,
            y = (ny - cy) / fy,
            den = dot(plane.n, x, y);
        if (Math.abs(den) < 1e-4) return null;
        const t = plane.d / den;
        if (t <= 0) return null;
        return [t * dot(plane.u, x, y) - plane.u0, t * dot(plane.v, x, y) - plane.v0];
    }
    // Returns (nx, ny) => plane for a surface type, or null to keep the 2D homography.
    function picker(geometry, type) {
        if (!geometry) return null;
        if (type === 'floor') return geometry.floor ? () => geometry.floor : null;
        if (type !== 'wall' || !geometry.walls?.length) return null;
        const { w, h, data } = geometry.labels,
            labels = atob(data);
        return (nx, ny) =>
            geometry.walls[
                labels.charCodeAt(
                    Math.min(h - 1, (ny * h) | 0) * w + Math.min(w - 1, (nx * w) | 0),
                )
            ];
    }
    g.WSGeometry3D = { planeUV, picker };
})(globalThis);
