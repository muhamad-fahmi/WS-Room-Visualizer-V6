// Shared projective room coordinate system. Geometry is independent of mask.
(function (g) {
    ('use strict');
    const clamp = (v, a, b) => Math.min(b, Math.max(a, v)),
        cross = (a, b) => [
            a[1] * b[2] - a[2] * b[1],
            a[2] * b[0] - a[0] * b[2],
            a[0] * b[1] - a[1] * b[0],
        ],
        hom = (p) => [p[0], p[1], 1],
        add = (a, b) => a.map((v, i) => v + b[i]),
        mul = (a, k) => a.map((v) => v * k);
    const contains = (p, poly) => {
        let inside = false;
        for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
            let a = poly[i],
                b = poly[j];
            if (
                a[1] > p[1] !== b[1] > p[1] &&
                p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]
            )
                inside = !inside;
        }
        return inside;
    };
    const line = (a, b) => cross(hom(a), hom(b)),
        norm = (l) => Math.hypot(l[0], l[1]),
        project = (p) =>
            p[2] > 1e-5 ? p.slice(0, 2).map((v) => v / p[2]) : null;
    function hough(im) {
        const { w, h, gx, gy } = im,
            N = 90,
            R = 2 * Math.ceil(Math.hypot(w, h)) + 1,
            mid = (R - 1) / 2,
            acc = new Float32Array(N * R),
            cs = Array.from({ length: N }, (_, i) =>
                Math.cos((i * Math.PI) / N),
            ),
            sn = cs.map((_, i) => Math.sin((i * Math.PI) / N));
        for (let y = 2; y < h - 2; y++)
            for (let x = 2; x < w - 2; x++) {
                let i = y * w + x,
                    m = Math.hypot(gx[i], gy[i]);
                if (m < 17) continue;
                let a =
                    (Math.round((Math.atan2(gy[i], gx[i]) * N) / Math.PI) +
                        N * 2) %
                    N;
                for (let d = -1; d <= 1; d++) {
                    let k = (a + d + N) % N,
                        r = Math.round(x * cs[k] + y * sn[k]) + mid;
                    if (r >= 0 && r < R) acc[k * R + r] += Math.min(48, m) / 25;
                }
            }
        let peaks = [];
        for (let a = 0; a < N; a++)
            for (let r = 1; r < R - 1; r++)
                if (
                    acc[a * R + r] > 18 &&
                    acc[a * R + r] >= acc[a * R + r - 1] &&
                    acc[a * R + r] >= acc[a * R + r + 1]
                )
                    peaks.push([a, r - mid, acc[a * R + r]]);
        peaks.sort((a, b) => b[2] - a[2]);
        let out = [];
        for (let [a, r] of peaks.slice(0, 110)) {
            let c = cs[a],
                s = sn[a],
                pts = [];
            for (let t = -Math.hypot(w, h); t < Math.hypot(w, h); t += 1) {
                let x = Math.round(c * r - s * t),
                    y = Math.round(s * r + c * t);
                if (x < 2 || x >= w - 2 || y < 2 || y >= h - 2) continue;
                let i = y * w + x;
                if (Math.abs(gx[i] * c + gy[i] * s) > 13)
                    pts.push([x / w, y / h, t]);
            }
            if (pts.length < 18) continue;
            let p = pts[0],
                q = pts.at(-1);
            if (
                pts.length / (q[2] - p[2] + 1) < 0.3 ||
                Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.11
            )
                continue;
            if (
                out.some(
                    (z) =>
                        Math.hypot(z[0] - p[0], z[1] - p[1]) +
                            Math.hypot(z[2] - q[0], z[3] - q[1]) <
                        0.06,
                )
            )
                continue;
            out.push([...p.slice(0, 2), ...q.slice(0, 2)]);
            if (out.length >= 60) break;
        }
        return out;
    }
    function fitAxisVP(origin, end, segments, poly, inside) {
        let base = line(origin, end),
            bn = norm(base),
            dx = end[0] - origin[0],
            dy = end[1] - origin[1],
            len = Math.hypot(dx, dy);
        if (len < 0.02) return null;
        let list = [];
        for (let s of segments || []) {
            if (s.length !== 4 || !s.every(Number.isFinite)) continue;
            let a = s.slice(0, 2),
                b = s.slice(2),
                x = b[0] - a[0],
                y = b[1] - a[1],
                l = Math.hypot(x, y);
            if (
                l < 0.075 ||
                !inside(
                    a.map((v, i) => (v + b[i]) / 2),
                    poly,
                ) ||
                Math.abs(dx * x + dy * y) / (l * len) < 0.7 ||
                Math.abs(x) < 0.025
            )
                continue;
            let L = line(a, b),
                v = cross(base, L);
            if (Math.abs(v[2]) < 1e-5) continue;
            let p = v.slice(0, 2).map((z) => z / v[2]);
            if (
                !p.every(Number.isFinite) ||
                Math.hypot(p[0] - origin[0], p[1] - origin[1]) < 0.12 ||
                Math.hypot(p[0], p[1]) > 20
            )
                continue;
            // A room's vanishing direction lies beyond the corner, not inside its visible floor edge.
            if (
                (p[0] - origin[0]) * dx + (p[1] - origin[1]) * dy >= -0.02 ||
                p[1] > origin[1] - 0.035
            )
                continue;
            list.push({ L, a, b, p, l });
        }
        let best = null;
        for (let v of list) {
            let count = 0,
                weight = 0;
            for (let u of list) {
                let dist =
                        Math.abs(u.L[0] * v.p[0] + u.L[1] * v.p[1] + u.L[2]) /
                        norm(u.L),
                    angle =
                        dist /
                        Math.max(
                            0.1,
                            Math.hypot(v.p[0] - u.a[0], v.p[1] - u.a[1]),
                        );
                if (angle < 0.018) {
                    count++;
                    weight += u.l;
                }
            }
            if (count >= 3 && (!best || weight > best.weight))
                best = { vp: v.p, count, weight };
        }
        return best;
    }
    function axis(O, P, VP) {
        // Solve lambda such that project(O + lambda VP) = P.
        let v = VP.length === 3 ? VP : hom(VP),
            x = v[0] - P[0] * v[2],
            y = v[1] - P[1] * v[2],
            den = x * x + y * y;
        if (den < 1e-10) return [P[0] - O[0], P[1] - O[1], 0];
        let k = ((P[0] - O[0]) * x + (P[1] - O[1]) * y) / den;
        return mul(v, k);
    }
    function calibrate(
        surfaces,
        segments = [],
        inside = (p, poly) => {
            let b = false;
            for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
                let a = poly[i],
                    c = poly[j];
                if (
                    a[1] > p[1] !== c[1] > p[1] &&
                    p[0] <
                        ((c[0] - a[0]) * (p[1] - a[1])) / (c[1] - a[1]) + a[0]
                )
                    b = !b;
            }
            return b;
        },
    ) {
        let floor = surfaces.find((s) => s.type === 'floor'),
            walls = surfaces.filter((s) => s.type === 'wall');
        if (!floor || walls.length !== 2 || floor.poly.length !== 5)
            return { applied: false };
        const [l, corner, r] = floor.poly,
            left = walls.find((s) =>
                s.poly.some((p) => Math.abs(p[0]) < 0.001),
            ),
            right = walls.find((s) => s !== left);
        if (
            !left ||
            !right ||
            corner[0] < 0.12 ||
            corner[0] > 0.88 ||
            corner[1] >= Math.min(l[1], r[1]) - 0.02
        )
            return { applied: false };
        let top = left.poly.find(
            (p) => p[1] < 0.04 && p[0] > 0.08 && p[0] < 0.95,
        );
        if (!top) return { applied: false };
        let L = fitAxisVP(corner, l, segments, left.poly, inside),
            R = fitAxisVP(corner, r, segments, right.poly, inside);
        // With missing evidence use a shared estimated horizon, not two independently stretched grids.
        let horizon = clamp(
            L && R
                ? (L.vp[1] + R.vp[1]) / 2
                : L
                  ? L.vp[1]
                  : R
                    ? R.vp[1]
                    : corner[1] - 0.52,
            -2,
            corner[1] - 0.1,
        );
        const atH = (p) => [
            corner[0] +
                ((p[0] - corner[0]) * (horizon - corner[1])) /
                    (p[1] - corner[1]),
            horizon,
        ];
        let O = hom(corner),
            U = axis(O, l, atH(l)),
            W = axis(O, r, atH(r)),
            V = [top[0] - corner[0], top[1] - corner[1], 0];
        // The two floor axes approach the camera. Shorten the virtual reference
        // lengths jointly before the projective denominator reaches zero.
        let shrink = Math.min(1, 0.77 / Math.max(0.001, -U[2] - W[2]));
        U = mul(U, shrink);
        W = mul(W, shrink);
        let a = project(add(O, U)),
            b = project(add(O, W)),
            c = project(add(add(O, U), W)),
            t = project(add(O, V)),
            lt = project(add(add(O, U), V)),
            rt = project(add(add(O, W), V));
        if (
            [a, b, c, t, lt, rt].some(
                (p) => !p || p.some((v) => Math.abs(v) > 12),
            )
        )
            return { applied: false };
        left.quad = [lt, t, corner, a];
        right.quad = [t, rt, b, corner];
        floor.quad = [corner, b, c, a];
        for (let s of [left, right, floor]) {
            if (!s.referenceMeters) s.referenceMeters = s.meters.slice();
            else s.meters = s.referenceMeters.slice();
        }
        let height = (left.meters[1] + right.meters[1]) / 2;
        left.meters = [left.meters[0] * shrink, height];
        right.meters = [right.meters[0] * shrink, height];
        floor.meters = [right.meters[0], left.meters[0]];
        // Both walls have the same V and the floor shares their horizontal axes.
        return {
            applied: true,
            horizon,
            vanishingPoints: [atH(l), atH(r)],
            lineSupport: [L?.count || 0, R?.count || 0],
            estimated: !L || !R,
        };
    }
    function sceneGraph(surfaces, segments = []) {
        const vertices = [],
            edges = [],
            planes = [];
        const vertex = (p) => {
            let hit = -1,
                d = 0.006;
            for (let i = 0; i < vertices.length; i++) {
                let q = vertices[i],
                    n = Math.hypot(q[0] - p[0], q[1] - p[1]);
                if (n < d) {
                    d = n;
                    hit = i;
                }
            }
            if (hit >= 0) return hit;
            vertices.push(p.slice());
            return vertices.length - 1;
        };
        for (let i = 0; i < surfaces.length; i++) {
            let poly = surfaces[i].poly;
            if (!Array.isArray(poly) || poly.length < 3) continue;
            let ids = poly.map(vertex);
            planes.push({ surface: i, vertices: ids });
            for (let j = 0; j < ids.length; j++) {
                let a = ids[j],
                    b = ids[(j + 1) % ids.length],
                    edge = edges.find(
                        (e) =>
                            (e.a === a && e.b === b) ||
                            (e.a === b && e.b === a),
                    );
                if (edge) edge.planes.push(i);
                else edges.push({ a, b, planes: [i] });
            }
        }
        const direction = segments
            .filter((s) => Array.isArray(s) && s.length === 4)
            .map((s) => {
                let x = s[2] - s[0],
                    y = s[3] - s[1],
                    n = Math.hypot(x, y) || 1;
                return [x / n, y / n];
            })
            .filter((d) => Math.abs(d[0]) > 0.25);
        const horizon = direction.length
            ? direction.reduce((v, d) => v + d[1] / d[0], 0) / direction.length
            : null;
        return {
            vertices,
            edges,
            planes,
            adjacency: edges.filter((e) => e.planes.length > 1),
            camera: {
                horizon,
                orientation:
                    horizon == null
                        ? 'unknown'
                        : horizon > 0
                          ? 'tilt-up'
                          : 'tilt-down',
            },
        };
    }
    function normalField(depth, w, h) {
        const out = new Float32Array(w * h * 3);
        if (!depth || depth.length !== w * h) return out;
        for (let y = 1; y < h - 1; y++)
            for (let x = 1; x < w - 1; x++) {
                let i = y * w + x,
                    dx = (depth[i + 1] - depth[i - 1]) * 0.5,
                    dy = (depth[i + w] - depth[i - w]) * 0.5,
                    n = Math.hypot(dx, dy, 1) || 1;
                out[i * 3] = -dx / n;
                out[i * 3 + 1] = -dy / n;
                out[i * 3 + 2] = 1 / n;
            }
        return out;
    }
    function smooth(values, r = 4) {
        let out = new Float32Array(values.length);
        for (let x = 0; x < values.length; x++) {
            let sum = 0,
                weight = 0;
            for (let d = -r; d <= r; d++) {
                let j = x + d;
                if (j < 0 || j >= values.length) continue;
                let q = r + 1 - Math.abs(d);
                sum += values[j] * q;
                weight += q;
            }
            out[x] = sum / weight;
        }
        return out;
    }
    function architecturalVerticalSupport(segments, x, wall) {
        let top = 1,
            bottom = 0;
        for (let y = 0; y <= 1; y += 0.01)
            if (contains([x, y], wall.poly)) {
                top = Math.min(top, y);
                bottom = Math.max(bottom, y);
            }
        const wallHeight = bottom - top;
        if (wallHeight < 0.3) return false;
        return segments.some((s) => {
            const dx = Math.abs(s[2] - s[0]),
                y0 = Math.min(s[1], s[3]),
                y1 = Math.max(s[1], s[3]),
                mid = (s[0] + s[2]) * 0.5;
            return (
                dx < 0.025 &&
                Math.abs(mid - x) < 0.035 &&
                y0 <= top + wallHeight * 0.12 &&
                y1 >= bottom - wallHeight * 0.12
            );
        });
    }
    function clipX(poly, x, keepLeft) {
        let out = [];
        for (let i = 0; i < poly.length; i++) {
            let a = poly[i],
                b = poly[(i + 1) % poly.length],
                ai = keepLeft ? a[0] <= x : a[0] >= x,
                bi = keepLeft ? b[0] <= x : b[0] >= x;
            if (ai) out.push(a.slice());
            if (ai !== bi) {
                let t = (x - a[0]) / (b[0] - a[0]);
                out.push([x, a[1] + (b[1] - a[1]) * t]);
            }
        }
        return out;
    }
    /**
     * Memotong binary/alpha raster mask secara horizontal pada rentang [x0Norm, x1Norm]
     */
    function sliceRasterX(raster, x0Norm, x1Norm) {
        if (!raster?.data || !raster.w || !raster.h) return null;
        const { w, h, data } = raster;
        const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
        const out = new Uint8Array(w * h);
        const xStart = Math.max(0, Math.round(x0Norm * w));
        const xEnd = Math.min(w, Math.round(x1Norm * w));
        let count = 0;

        for (let y = 0; y < h; y++) {
            for (let x = xStart; x < xEnd; x++) {
                const i = y * w + x;
                if (bytes[i]) {
                    out[i] = bytes[i];
                    count++;
                }
            }
        }
        if (count < w * h * 0.008) return null;

        let s = '';
        for (let i = 0; i < out.length; i += 8192)
            s += String.fromCharCode(...out.subarray(i, i + 8192));
        return { w, h, data: btoa(s) };
    }

    /**
     * Menghitung quad perspektif 4-titik dari raster mask milik satu face dinding
     */
    function quadFromWallRaster(raster, fallbackPoly) {
        if (!raster?.data) return fallbackPoly.map((p) => p.slice());
        const { w, h, data } = raster;
        const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
        let minX = w,
            maxX = 0,
            minY = h,
            maxY = 0,
            found = false;

        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                if (bytes[y * w + x] > 128) {
                    if (x < minX) minX = x;
                    if (x > maxX) maxX = x;
                    if (y < minY) minY = y;
                    if (y > maxY) maxY = y;
                    found = true;
                }
            }
        }
        if (!found || maxX <= minX) return fallbackPoly.map((p) => p.slice());

        // Ambil persentil ke-10 (atas) dan ke-90 (bawah) di sisi kiri & kanan
        // agar lubang cermin atau potongan sudut tidak menarik quad secara ekstrem
        const robustColY = (cx) => {
            const ys = [];
            for (let y = 0; y < h; y++) {
                for (let dx = -4; dx <= 4; dx++) {
                    const x = clamp(cx + dx, 0, w - 1);
                    if (bytes[y * w + x] > 128) {
                        ys.push(y);
                        break;
                    }
                }
            }
            if (ys.length < 10) return [minY / h, maxY / h];
            const yTop = ys[Math.floor(ys.length * 0.05)] / h;
            const yBot = ys[Math.floor(ys.length * 0.95)] / h;
            return [yTop, yBot];
        };

        const spanX = Math.max(10, maxX - minX);
        let [ltY, lbY] = robustColY(minX + Math.round(spanX * 0.08));
        let [rtY, rbY] = robustColY(maxX - Math.round(spanX * 0.08));

        // Batasi kemiringan vertikal maksimal (anti-singularity homography)
        const maxTilt = 0.18;
        if (Math.abs(ltY - rtY) > maxTilt) {
            const midTop = (ltY + rtY) * 0.5;
            ltY = midTop + Math.sign(ltY - rtY) * (maxTilt * 0.5);
            rtY = midTop - Math.sign(ltY - rtY) * (maxTilt * 0.5);
        }
        if (Math.abs(lbY - rbY) > maxTilt) {
            const midBot = (lbY + rbY) * 0.5;
            lbY = midBot + Math.sign(lbY - rbY) * (maxTilt * 0.5);
            rbY = midBot - Math.sign(lbY - rbY) * (maxTilt * 0.5);
        }

        // Pastikan tinggi kiri & kanan minimal 35% dari tinggi bounding box
        const minHeight = Math.max(0.2, ((maxY - minY) / h) * 0.5);
        if (lbY - ltY < minHeight) {
            ltY = minY / h;
            lbY = maxY / h;
        }
        if (rbY - rtY < minHeight) {
            rtY = minY / h;
            rbY = maxY / h;
        }

        return [
            [minX / w, clamp(ltY, 0, 0.95)],
            [maxX / w, clamp(rtY, 0, 0.95)],
            [maxX / w, clamp(rbY, 0.05, 1)],
            [minX / w, clamp(lbY, 0.05, 1)],
        ];
    }

    /**
     * Memecah dinding menjadi K face (Dinding 1/3, 2/3, 3/3) menggunakan
     * perubahan Surface Normal X + Snapping ke garis vertikal Hough.
     */
    function wallEdgeCandidates(rgba, mask, w, h) {
        if (!rgba || !mask || rgba.length !== w * h * 4 || mask.length !== w * h) return [];
        const top = new Int32Array(w).fill(-1), score = new Float32Array(w);
        for (let x = 0; x < w; x++)
            for (let y = 0; y < h; y++)
                if (mask[y * w + x] > 128) { top[x] = y; break; }
        const span = Math.max(4, Math.round(w * 0.025));
        for (let x = span + 3; x < w - span - 3; x++) {
            if (top[x] < 0 || top[x - span] < 0 || top[x + span] < 0) continue;
            const bend = Math.abs(top[x - span] + top[x + span] - 2 * top[x]);
            let sum = 0, count = 0;
            for (let y = top[x] + 3; y < Math.min(h - 1, top[x] + h * 0.2); y += 2) {
                if (!mask[y * w + x - 3] || !mask[y * w + x + 3]) continue;
                const a = (y * w + x - 2) * 4, b = (y * w + x + 2) * 4;
                sum += Math.abs((rgba[a] + rgba[a + 1] + rgba[a + 2]) - (rgba[b] + rgba[b + 1] + rgba[b + 2])) / 3;
                count++;
            }
            if (count < h * 0.025) continue;
            const edge = sum / count;
            if (edge >= 12 || (edge >= 4 && bend >= h * 0.006))
                score[x] = Math.min(edge, 45) + Math.min(15, bend * 1.5);
        }
        const candidates = [];
        for (let x = 1; x < w - 1; x++)
            if (score[x] && score[x] >= score[x - 1] && score[x] >= score[x + 1])
                candidates.push({ x, score: score[x] });
        candidates.sort((a, b) => b.score - a.score);
        const cuts = [];
        for (const candidate of candidates) {
            if (cuts.every((x) => Math.abs(x - candidate.x) >= w * 0.09)) cuts.push(candidate.x);
            if (cuts.length === 2) break;
        }
        return cuts.sort((a, b) => a - b);
    }

    function calibrateCeilingPerspective(faces, w, h) {
        if (!faces.length) return false;
        const slopes = faces.map((face) => {
            const q = face.quad, dx = q[1][0] - q[0][0];
            return dx > 0.01 ? (q[1][1] - q[0][1]) / dx : 0;
        });
        const principal = faces.reduce((best, face, i) =>
            Math.abs(slopes[i]) > 0.08 && face.quad[1][0] - face.quad[0][0] > best.width
                ? { index: i, width: face.quad[1][0] - face.quad[0][0] }
                : best, { index: -1, width: 0 }).index;
        if (principal < 0) return false;
        const q = faces[principal].quad, slope = slopes[principal], horizon = 0.5;
        const vx = q[0][0] + (horizon - q[0][1]) / slope;
        if (!Number.isFinite(vx) || Math.abs(vx) > 8) return false;
        let start = principal, end = principal;
        const matches = (i) => Math.sign(slopes[i]) === Math.sign(slope) &&
            Math.abs(slopes[i] - slope) < Math.max(0.2, Math.abs(slope) * 0.6);
        while (start > 0 && matches(start - 1) && Math.abs(faces[start - 1].quad[1][0] - faces[start].quad[0][0]) < 0.02) start--;
        while (end + 1 < faces.length && matches(end + 1) && Math.abs(faces[end].quad[1][0] - faces[end + 1].quad[0][0]) < 0.02) end++;
        const firstX = faces[start].quad[0][0], lastX = faces[end].quad[1][0];
        if (vx >= firstX - 0.05 && vx <= lastX + 0.05) return false;
        const fromRight = vx > lastX;
        let anchor = fromRight ? faces[end].quad[2].slice() : faces[start].quad[3].slice();
        const proposed = [];
        for (let i = fromRight ? end : start; fromRight ? i >= start : i <= end; i += fromRight ? -1 : 1) {
            const face = faces[i], quad = face.quad;
            const nearX = fromRight ? quad[0][0] : quad[1][0];
            const y = horizon + (anchor[1] - horizon) * (nearX - vx) / (anchor[0] - vx);
            const minY = (fromRight ? quad[0][1] : quad[1][1]) + 0.12;
            if (!Number.isFinite(y) || y < minY || y > 1.4) return false;
            const far = anchor.slice(), near = [nearX, y];
            proposed.push({ face, left: fromRight ? near : far, right: fromRight ? far : near });
            anchor = near;
        }
        for (const item of proposed) {
            item.face.quad[2] = item.right;
            item.face.quad[3] = item.left;
            const quad = item.face.quad, height = item.face.meters?.[1] || 2.6;
            const projectedHeight = ((quad[3][1] - quad[0][1]) + (quad[2][1] - quad[1][1])) / 2;
            const width = height * (quad[1][0] - quad[0][0]) * w / h / Math.max(0.08, projectedHeight);
            item.face.meters = [clamp(width, 0.25, 8), height];
        }
        return true;
    }

    function splitWalls(surfaces, depth, w, h, segments = [], wallEdges = []) {
        if ((!depth || depth.length !== w * h) && !wallEdges.length)
            return { applied: false, surfaces };
        const normals = depth && depth.length === w * h ? normalField(depth, w, h) : new Float32Array(w * h * 3),
            next = [];
        let split = 0;

        for (const wall of surfaces.filter((s) => s.type === 'wall')) {
            const values = new Float32Array(w),
                count = new Uint16Array(w);
            const rasterBytes = wall.raster?.data
                ? Uint8Array.from(atob(wall.raster.data), (c) =>
                      c.charCodeAt(0),
                  )
                : null;

            for (let y = 2; y < h - 2; y += 2) {
                for (let x = 2; x < w - 2; x += 2) {
                    const inWall = rasterBytes
                        ? rasterBytes[
                              (((y * wall.raster.h) / h) | 0) * wall.raster.w +
                                  (((x * wall.raster.w) / w) | 0)
                          ] > 128
                        : contains([x / w, y / h], wall.poly);
                    if (inWall) {
                        values[x] += normals[(y * w + x) * 3];
                        count[x]++;
                    }
                }
            }

            for (let x = 0; x < w; x++)
                values[x] = count[x] ? values[x] / count[x] : NaN;
            let fill = 0;
            for (let x = 0; x < w; x++) {
                if (Number.isFinite(values[x])) fill = values[x];
                else values[x] = fill;
            }
            for (let x = w - 1; x >= 0; x--)
                if (!count[x])
                    values[x] = x < w - 1 ? values[x + 1] : values[x];

            // 1. Perlebar smoothing (3.5% lebar gambar) agar cermin & dispenser tisu diabaikan
            const avg = smooth(values, Math.max(10, Math.round(w * 0.035)));

            // 2. Perbesar jarak minimal antar-sudut (14% lebar gambar) & bandingkan kiri vs kanan (win)
            const minGap = Math.round(w * 0.14);
            const win = Math.max(8, Math.round(w * 0.03));
            const candidates = wallEdges.map((x) => ({ x, score: 100 }));

            for (let x = minGap; x < w - minGap; x++) {
                const leftNx = avg[x - win];
                const rightNx = avg[x + win];
                const diff = Math.abs(rightNx - leftNx);

                // Hanya anggap sudut ruangan jika arah hadap dinding benar-benar berbalik
                // (kiri ke kanan) ATAU berubah dari miring ke lurus
                const signFlip = leftNx > 0.12 && rightNx < -0.12;
                const obliqueToFlat =
                    (Math.abs(leftNx) > 0.22 && Math.abs(rightNx) < 0.1) ||
                    (Math.abs(leftNx) < 0.1 && Math.abs(rightNx) > 0.22);

                if (diff > 0.28 && (signFlip || obliqueToFlat)) {
                    const hasLine = architecturalVerticalSupport(
                        segments,
                        x / w,
                        wall,
                    );
                    const localJump = Math.abs(avg[x + 2] - avg[x - 2]);
                    if (hasLine || (diff > 0.48 && signFlip))
                        candidates.push({
                            x,
                            score: diff * 2 + localJump + (hasLine ? 0.5 : 0),
                        });
                }
            }

            for (const s of segments) {
                const x = Math.round((s[0] + s[2]) * 0.5 * w);
                if (
                    x <= win ||
                    x >= w - win ||
                    !architecturalVerticalSupport(segments, x / w, wall) ||
                    candidates.some((c) => Math.abs(c.x - x) < minGap * 0.5)
                )
                    continue;
                const diff = Math.abs(avg[x - win] - avg[x + win]);
                candidates.push({ x, score: diff * 2 + 0.5 });
            }

            // 3. Ambil maksimal 2 sudut (= maksimal 3 face dinding)
            candidates.sort((a, b) => b.score - a.score);
            const cuts = [];
            for (const c of candidates) {
                if (
                    cuts.every((existing) => Math.abs(existing - c.x) > minGap)
                ) {
                    let snappedX = c.x / w;
                    for (const s of c.score === 100 ? [] : segments) {
                        const dx = Math.abs(s[2] - s[0]),
                            dy = Math.abs(s[3] - s[1]),
                            mid = (s[0] + s[2]) * 0.5;
                        if (
                            dy > dx * 3 &&
                            dy > 0.18 &&
                            Math.abs(mid - snappedX) < 0.03
                        ) {
                            snappedX = mid;
                            break;
                        }
                    }
                    cuts.push(Math.round(snappedX * w));
                }
                if (cuts.length >= 2) break;
            }
            if (!cuts.length) {
                let corner = null;
                for (const s of segments) {
                    const dx = Math.abs(s[2] - s[0]),
                        dy = Math.abs(s[3] - s[1]),
                        x = (s[0] + s[2]) * 0.5,
                        y0 = Math.min(s[1], s[3]),
                        y1 = Math.max(s[1], s[3]);
                    if (dx > 0.025 || dy < 0.22 || x < 0.12 || x > 0.88)
                        continue;
                    let span = 0,
                        covered = 0;
                    for (let y = 0; y < 1; y += 0.01) {
                        if (!contains([x, y], wall.poly)) continue;
                        span++;
                        if (y >= y0 - 0.015 && y <= y1 + 0.015) covered++;
                    }
                    if (
                        span &&
                        covered / span > 0.62 &&
                        (!corner || dy > corner.dy)
                    )
                        corner = { x, dy };
                }
                if (corner) cuts.push(Math.round(corner.x * w));
            }
            cuts.sort((a, b) => a - b);

            if (!cuts.length) {
                next.push(wall);
                continue;
            }

            const bounds = [0, ...cuts.map((c) => c / w), 1];
            const faceList = [];
            for (let i = 0; i < bounds.length - 1; i++) {
                const x0 = bounds[i],
                    x1 = bounds[i + 1];
                const subRaster = wall.raster
                    ? sliceRasterX(wall.raster, x0, x1)
                    : null;
                if (wall.raster && !subRaster) continue;

                const subPoly = [
                    [x0, 0],
                    [x1, 0],
                    [x1, 1],
                    [x0, 1],
                ];
                const quad = subRaster
                    ? quadFromWallRaster(subRaster, subPoly)
                    : subPoly;
                faceList.push({
                    ...wall,
                    id: (wall.id || 'wall') + '-face-' + (faceList.length + 1),
                    poly: quad.map((p) => p.map((v) => clamp(v, 0, 1))),
                    quad,
                    raster: subRaster || wall.raster,
                    confidence: 'depth-and-line',
                });
            }

            if (faceList.length < 2) {
                next.push(wall);
                continue;
            }

            for (let i = 0; i + 1 < faceList.length; i++) {
                const left = faceList[i].quad, right = faceList[i + 1].quad;
                if (Math.abs(left[1][0] - right[0][0]) > 0.02) continue;
                const seamX = (left[1][0] + right[0][0]) / 2;
                const top = (left[1][1] + right[0][1]) / 2;
                const bottom = Math.max(left[2][1], right[3][1]);
                left[1] = [seamX, top]; right[0] = [seamX, top];
                left[2] = [seamX, bottom]; right[3] = [seamX, bottom];
            }
            calibrateCeilingPerspective(faceList, w, h);
            for (const face of faceList)
                face.poly = face.quad.map((p) => p.map((v) => clamp(v, 0, 1)));

            split++;
            faceList.forEach((f, idx) => {
                f.name = `Wall ${idx + 1}/${faceList.length}`;
                next.push(f);
            });
        }

        if (!split) return { applied: false, surfaces, normals };
        let others = surfaces.filter((s) => s.type !== 'wall');
        return {
            applied: true,
            surfaces: [...next, ...others],
            normals,
            splitWalls: split,
        };
    }
    // Resolve only existing overlaps. Never invent new surface pixels.
    function resolveOwnership(surfaces, w, h, guard = null) {
        const masks = surfaces.map((s) => {
            if (!s.raster?.data || s.raster.w !== w || s.raster.h !== h)
                return null;
            const m = Uint8Array.from(atob(s.raster.data), (c) =>
                c.charCodeAt(0),
            );
            return m.length === w * h ? m : null;
        });
        if (masks.some((m) => !m))
            return { surfaces, applied: false, reason: 'raster-size-mismatch' };
        let overlaps = 0,
            protectedPixels = 0;
        for (let i = 0; i < w * h; i++) {
            const hits = [];
            for (let k = 0; k < masks.length; k++)
                if (masks[k][i]) hits.push(k);
            if (!hits.length) continue;
            if (guard?.length === w * h && guard[i] === 255) {
                for (const k of hits) masks[k][i] = 0;
                protectedPixels++;
                continue;
            }
            if (hits.length < 2) continue;
            overlaps++;
            const point = [((i % w) + 0.5) / w, (Math.floor(i / w) + 0.5) / h];
            const score = (k) =>
                (surfaces[k].poly?.length >= 3 &&
                contains(point, surfaces[k].poly)
                    ? 256
                    : 0) + masks[k][i];
            let winner = hits[0];
            for (const k of hits) if (score(k) > score(winner)) winner = k;
            for (const k of hits) if (k !== winner) masks[k][i] = 0;
        }
        const result = surfaces.map((s, k) => {
            let raw = '';
            for (let i = 0; i < masks[k].length; i += 8192)
                raw += String.fromCharCode(...masks[k].subarray(i, i + 8192));
            return { ...s, raster: { ...s.raster, data: btoa(raw) } };
        });
        return { surfaces: result, applied: true, overlaps, protectedPixels };
    }
    g.WSGeometry = {
        resolveOwnership,
        calibrate,
        hough,
        fitAxisVP,
        sceneGraph,
        normalField,
        splitWalls,
        wallEdgeCandidates,
        calibrateCeilingPerspective,
    };
})(globalThis);



