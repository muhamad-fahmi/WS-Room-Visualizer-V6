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
    // Split one wall mask into one mask per 3D plane, ordered left to right.
    function splitByPlane(mask, w, h, geometry) {
        if (!geometry?.walls?.length) return [];
        const { w: lw, h: lh, data } = geometry.labels,
            labels = atob(data),
            faces = geometry.walls.map(() => ({ mask: new Uint8Array(w * h), count: 0, sumX: 0, x0: w, x1: 0, y0: h, y1: 0 }));
        let total = 0;
        for (let y = 0; y < h; y++) {
            const row = Math.min(lh - 1, ((y + 0.5) * lh / h) | 0) * lw;
            for (let x = 0; x < w; x++) {
                const value = mask[y * w + x];
                if (!value) continue;
                const face = faces[labels.charCodeAt(row + Math.min(lw - 1, ((x + 0.5) * lw / w) | 0))];
                face.mask[y * w + x] = value;
                if (value < 128) continue;
                total++;
                face.count++;
                face.sumX += x;
                face.x0 = Math.min(face.x0, x);
                face.x1 = Math.max(face.x1, x + 1);
                face.y0 = Math.min(face.y0, y);
                face.y1 = Math.max(face.y1, y + 1);
            }
        }
        // A plane holding almost no wall pixels is not worth its own button.
        const kept = faces.filter((f) => f.count && f.count >= total * 0.01),
            largest = kept.reduce((a, b) => (b.count > a.count ? b : a), kept[0]);
        for (const face of faces)
            if (largest && !kept.includes(face))
                for (let i = 0; i < face.mask.length; i++) if (face.mask[i]) largest.mask[i] = face.mask[i];
        return kept
            .sort((a, b) => a.sumX / a.count - b.sumX / b.count)
            .map((f) => ({ mask: f.mask, box: [f.x0 / w, f.y0 / h, f.x1 / w, f.y1 / h] }));
    }
    g.WSGeometry3D = { planeUV, picker, splitByPlane };
})(globalThis);
