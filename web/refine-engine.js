/* Confidence-gated edge-aware foreground extraction. No photo-specific coordinates.
 * Bounded graph cuts use object prompts, foreground seeds, image appearance and
 * optional inverse-depth residuals; unknown areas never become full boxes.
 */
(function (g) {
    'use strict';
    const M = g.WSMask,
        {
            clamp,
            maskPoly,
            dilate,
            erode,
            close,
            boxArea,
            boxOverlap,
            components,
            fillInterior,
            union,
        } = M;
    const rect = (b) => [
        [b[0], b[1]],
        [b[2], b[1]],
        [b[2], b[3]],
        [b[0], b[3]],
    ];
    const med = (a) => {
        if (!a.length) return 0;
        a = a.slice().sort((a, b) => a - b);
        return a[a.length >> 1];
    };
    const fit3 = (points, weights) => {
        let A = Array.from({ length: 3 }, () => [0, 0, 0, 0]);
        for (let i = 0; i < points.length; i++) {
            let [x, y, z] = points[i],
                v = [x, y, 1],
                q = weights ? weights[i] : 1;
            for (let j = 0; j < 3; j++) {
                for (let k = 0; k < 3; k++) A[j][k] += q * v[j] * v[k];
                A[j][3] += q * v[j] * z;
            }
        }
        for (let j = 0; j < 3; j++) {
            let p = j;
            for (let k = j + 1; k < 3; k++)
                if (Math.abs(A[k][j]) > Math.abs(A[p][j])) p = k;
            if (Math.abs(A[p][j]) < 1e-8) return null;
            [A[j], A[p]] = [A[p], A[j]];
            let a = A[j][j];
            for (let k = j; k < 4; k++) A[j][k] /= a;
            for (let i = 0; i < 3; i++)
                if (i !== j) {
                    let q = A[i][j];
                    for (let k = j; k < 4; k++) A[i][k] -= q * A[j][k];
                }
        }
        return A.map((r) => r[3]);
    };
    function depthResidual(depth, w, h, surfaces, guard, objects) {
        if (!depth || depth.length !== w * h) return null;
        const residual = new Float32Array(w * h),
            reliable = new Uint8Array(w * h);
        let accepted = 0;
        for (let s of surfaces) {
            if (!['wall', 'floor'].includes(s.type)) continue;
            const region = maskPoly(w, h, s.poly),
                pts = [];
            for (let y = 3; y < h - 3; y += 5)
                for (let x = 3; x < w - 3; x += 5) {
                    let i = y * w + x;
                    if (
                        !region[i] ||
                        guard[i] ||
                        objects.some(
                            (o) =>
                                o.source !== 'cv' &&
                                x / w > o.box[0] &&
                                x / w < o.box[2] &&
                                y / h > o.box[1] &&
                                y / h < o.box[3],
                        )
                    )
                        continue;
                    pts.push([x / w, y / h, depth[i]]);
                }
            if (pts.length < 24) continue;
            let weights = null,
                plane = null,
                scale = 0;
            for (let k = 0; k < 5; k++) {
                plane = fit3(pts, weights);
                if (!plane) break;
                let err = pts.map(
                    (p) => p[2] - plane[0] * p[0] - plane[1] * p[1] - plane[2],
                );
                let center = med(err);
                scale = Math.max(
                    2.5,
                    1.4826 * med(err.map((e) => Math.abs(e - center))),
                );
                weights = err.map((e) => {
                    let v = Math.abs(e - center) / (2.7 * scale);
                    return v >= 1 ? 0.02 : (1 - v * v) ** 2;
                });
            }
            if (!plane || scale > 20) continue;
            accepted++;
            for (let y = 0; y < h; y++)
                for (let x = 0; x < w; x++) {
                    let i = y * w + x;
                    if (region[i]) {
                        residual[i] =
                            (depth[i] -
                                ((plane[0] * x) / w +
                                    (plane[1] * y) / h +
                                    plane[2])) /
                            Math.max(4, scale);
                        reliable[i] = 1;
                    }
                }
        }
        return { residual, reliable, accepted };
    }
    function features(rgba, w, h, depthInfo) {
        const n = w * h,
            l = new Float32Array(n),
            f = new Float32Array(n * 5);
        for (let i = 0; i < n; i++)
            l[i] =
                0.2126 * rgba[i * 4] +
                0.7152 * rgba[i * 4 + 1] +
                0.0722 * rgba[i * 4 + 2];
        for (let y = 0; y < h; y++)
            for (let x = 0; x < w; x++) {
                let i = y * w + x,
                    k = i * 4,
                    t = 0,
                    c = 0;
                for (let dy = -2; dy <= 2; dy++)
                    for (let dx = -2; dx <= 2; dx++) {
                        let a = x + dx,
                            b = y + dy;
                        if (a >= 0 && a < w && b >= 0 && b < h) {
                            t += Math.abs(l[i] - l[b * w + a]);
                            c++;
                        }
                    }
                f[i * 5] = l[i] / 25;
                f[i * 5 + 1] = (rgba[k] - rgba[k + 2]) / 18;
                f[i * 5 + 2] = (rgba[k + 1] - rgba[k + 2]) / 15;
                f[i * 5 + 3] = Math.log1p(t / Math.max(1, c)) * 1.55;
                f[i * 5 + 4] = depthInfo?.reliable[i]
                    ? clamp(depthInfo.residual[i], -3, 8) * 0.7
                    : 0;
            }
        return f;
    }
    function dist(a, b, n = 5) {
        let d = 0;
        for (let i = 0; i < n; i++) d += (a[i] - b[i]) ** 2;
        return d;
    }
    function cluster(samples, maxK = 5) {
        if (!samples.length) return [];
        let centers = [samples[(samples.length / 2) | 0].slice()];
        for (let k = 1; k < Math.min(maxK, samples.length); k++) {
            let best = null,
                score = -1;
            for (let a of samples) {
                let d = Math.min(...centers.map((b) => dist(a, b)));
                if (d > score) {
                    score = d;
                    best = a;
                }
            }
            if (score < 0.7) break;
            centers.push(best.slice());
        }
        for (let k = 0; k < 5; k++) {
            let sums = centers.map(() => [0, 0, 0, 0, 0, 0]);
            for (let a of samples) {
                let j = 0,
                    min = Infinity;
                centers.forEach((b, i) => {
                    let z = dist(a, b);
                    if (z < min) {
                        min = z;
                        j = i;
                    }
                });
                for (let p = 0; p < 5; p++) sums[j][p] += a[p];
                sums[j][5]++;
            }
            for (let j = 0; j < centers.length; j++)
                if (sums[j][5])
                    centers[j] = sums[j].slice(0, 5).map((v) => v / sums[j][5]);
        }
        return centers;
    }
    class Cut {
        constructor(n) {
            this.n = n;
            this.adj = Array.from({ length: n }, () => []);
        }
        add(a, b, c, back = 0) {
            let x = { to: b, rev: this.adj[b].length, c },
                y = { to: a, rev: this.adj[a].length, c: back };
            this.adj[a].push(x);
            this.adj[b].push(y);
        }
        solve(s, t) {
            const n = this.n,
                level = new Int32Array(n),
                pos = new Int32Array(n),
                q = new Int32Array(n);
            let steps = 0;
            const bfs = () => {
                level.fill(-1);
                let a = 0,
                    b = 0;
                q[b++] = s;
                level[s] = 0;
                while (a < b) {
                    let v = q[a++];
                    for (let e of this.adj[v])
                        if (e.c > 1e-6 && level[e.to] < 0) {
                            level[e.to] = level[v] + 1;
                            q[b++] = e.to;
                        }
                }
                return level[t] >= 0;
            };
            const dfs = (a, f) => {
                if (a === t) return f;
                for (; pos[a] < this.adj[a].length; pos[a]++) {
                    let e = this.adj[a][pos[a]];
                    if (e.c <= 1e-6 || level[e.to] !== level[a] + 1) continue;
                    let v = dfs(e.to, Math.min(f, e.c));
                    if (v > 1e-6) {
                        e.c -= v;
                        this.adj[e.to][e.rev].c += v;
                        return v;
                    }
                }
                return 0;
            };
            while (bfs() && steps++ < 200) {
                pos.fill(0);
                while (dfs(s, 1e8) > 1e-6) {}
            }
            bfs();
            return level;
        }
    }
    function growBox(b, margin = 0.08) {
        let dx = (b[2] - b[0]) * margin,
            dy = (b[3] - b[1]) * margin;
        return [
            clamp(b[0] - dx),
            clamp(b[1] - dy),
            clamp(b[2] + dx),
            clamp(b[3] + dy),
        ];
    }
    function mergeCandidates(objects, w, h) {
        const valid = objects.filter(
            (o) =>
                o.box &&
                boxArea(o.box) > (o.source === 'cv' ? 0.0004 : 0.000035) &&
                boxArea(o.box) < 0.48,
        );
        const exact = valid.filter((o) => o.source !== 'cv'),
            cv = valid
                .filter(
                    (o) =>
                        o.source === 'cv' &&
                        !exact.some(
                            (v) =>
                                boxOverlap(v.box, o.box) > 0.4 * boxArea(o.box),
                        ),
                )
                .map((o) => ({ ...o, box: [...o.box] }));
        // Complementary seed fragments across floor/wall boundaries can belong to
        // a single fixture. Merge only when vertically adjacent and x-overlapping.
        for (let i = 0; i < cv.length; i++)
            for (let j = i + 1; j < cv.length; j++) {
                let a = cv[i].box,
                    b = cv[j].box,
                    overlap = Math.min(a[2], b[2]) - Math.max(a[0], b[0]),
                    minw = Math.min(a[2] - a[0], b[2] - b[0]),
                    gap = Math.max(a[1], b[1]) - Math.min(a[3], b[3]);
                if (
                    overlap > minw * 0.3 &&
                    gap < 0.018 &&
                    Math.min(boxArea(a), boxArea(b)) /
                        Math.max(boxArea(a), boxArea(b)) >
                        0.18 &&
                    Math.max(a[3], b[3]) - Math.min(a[1], b[1]) < 0.39
                ) {
                    cv[i].box = [
                        Math.min(a[0], b[0]),
                        Math.min(a[1], b[1]),
                        Math.max(a[2], b[2]),
                        Math.max(a[3], b[3]),
                    ];
                    cv.splice(j--, 1);
                }
            }
        return [...exact, ...cv].slice(0, 24);
    }
    const isMirror = (o) =>
        /\b(mirror|cermin|looking glass)\b/i.test(
            String(o.label || o.name || ''),
        );
    // A cloud polygon is a localization hint, not a verified silhouette.
    // Only explicitly reviewed manual contours may supply hard foreground seeds.
    function trustedContour(o) {
        return (
            o.source === 'manual' &&
            o.maskKind === 'validated-contour' &&
            Array.isArray(o.poly) &&
            o.poly.length >= 3 &&
            o.poly.every(
                (p) =>
                    Array.isArray(p) &&
                    p.length === 2 &&
                    p.every((v) => Number.isFinite(v) && v >= 0 && v <= 1),
            )
        );
    }
    function mirrorContour(o, w, h) {
        if (!isMirror(o) || !trustedContour(o)) return null;
        if (
            !o.poly.every(
                (p) =>
                    Array.isArray(p) &&
                    p.length === 2 &&
                    p.every((v) => Number.isFinite(v) && v >= 0 && v <= 1),
            )
        )
            return null;
        const m = maskPoly(w, h, o.poly);
        const n = m.reduce((a, v) => a + (v > 127), 0);
        const ratio = n / Math.max(1, boxArea(o.box) * w * h);
        return ratio >= 0.2 && ratio <= 1.15 ? m : null;
    }
    function refineObject(feat, w, h, o, base, depthInfo, surfaces) {
        const mirror = mirrorContour(o, w, h);
        if (mirror) return mirror;
        let b = o.box.slice(),
            poly = trustedContour(o) ? o.poly : null,
            hasPoly = !!poly,
            area = boxArea(b);
        // For fragmented CV silhouettes, permit a limited search below the last
        // seed when the object crosses a floor boundary, never the whole floor.
        if (o.source === 'cv' && !hasPoly) {
            let floor = surfaces.find((s) => s.type === 'floor');
            if (
                floor &&
                M.inside([(b[0] + b[2]) / 2, b[3] + 0.02], floor.poly) &&
                b[3] < 0.94 &&
                b[3] - b[1] > 0.09
            )
                b[3] = clamp(b[3] + Math.min(0.1, (b[3] - b[1]) * 0.3));
        }
        let pad = growBox(b, 0.15),
            x0 = Math.max(0, Math.floor(pad[0] * w)),
            x1 = Math.min(w, Math.ceil(pad[2] * w)),
            y0 = Math.max(0, Math.floor(pad[1] * h)),
            y1 = Math.min(h, Math.ceil(pad[3] * h)),
            bw = x1 - x0,
            bh = y1 - y0,
            N = bw * bh;
        if (bw < 3 || bh < 3 || N > 120000) return null;
        const shape = maskPoly(w, h, poly || rect(b)),
            radius = Math.max(
                1,
                Math.min(
                    9,
                    Math.round(
                        Math.min((b[2] - b[0]) * w, (b[3] - b[1]) * h) * 0.12,
                    ),
                ),
            ),
            core = erode(shape, w, h, radius),
            outer = dilate(shape, w, h, radius);
        const idx = new Int32Array(N),
            seeds = new Uint8Array(N),
            fs = [],
            bs = [];
        for (let j = 0; j < N; j++) {
            let x = x0 + (j % bw),
                y = y0 + ((j / bw) | 0),
                i = y * w + x;
            idx[j] = i;
            const f = feat.subarray(i * 5, i * 5 + 5),
                inner = core[i],
                inside = shape[i],
                depth = depthInfo?.reliable[i] ? depthInfo.residual[i] : 0;
            if (!outer[i] || (!hasPoly && !inside)) {
                seeds[j] = 2;
                if (j % 3 === 0) bs.push(Array.from(f));
            } else if (
                (hasPoly && inner) ||
                (!hasPoly && inside && base[i]) ||
                (inside && depth > 3.0 && inner)
            ) {
                seeds[j] = 1;
                if (j % 2 === 0) fs.push(Array.from(f));
            } else if (!hasPoly && inner && o.source !== 'cv' && j % 6 === 0) {
                // weak color sample, not a hard foreground label
                let nx = (x / w - b[0]) / (b[2] - b[0]),
                    ny = (y / h - b[1]) / (b[3] - b[1]);
                if (nx > 0.25 && nx < 0.75 && ny > 0.2 && ny < 0.8)
                    fs.push(Array.from(f));
            }
        }
        if ((!hasPoly && fs.length < 10) || bs.length < 5) return null;
        const fg = cluster(fs),
            bg = cluster(bs);
        if (!fg.length || !bg.length) return null;
        const bgTexture = med(bs.map((v) => v[3])),
            bgLight = med(bs.map((v) => v[0])),
            floor = surfaces.find((s) => s.type === 'floor');
        const crossesFloor =
            floor &&
            M.inside([(b[0] + b[2]) / 2, b[3] - 0.015], floor.poly) &&
            b[3] - b[1] > 0.085;
        const growNear = crossesFloor
            ? dilate(
                  base,
                  w,
                  h,
                  Math.max(2, Math.round(Math.min(w, h) * 0.055)),
              )
            : null;
        const graph = new Cut(N + 2),
            S = N,
            T = N + 1,
            hard = 1000;
        for (let j = 0; j < N; j++) {
            let i = idx[j],
                x = x0 + (j % bw),
                y = y0 + ((j / bw) | 0),
                f = feat.subarray(i * 5, i * 5 + 5),
                a = Math.min(...fg.map((v) => dist(f, v))),
                z = Math.min(...bg.map((v) => dist(f, v))),
                logit = clamp((z - a) * 0.75, -6, 6);
            let nx = (x / w - b[0]) / (b[2] - b[0]),
                ny = (y / h - b[1]) / (b[3] - b[1]);
            if (hasPoly) {
                logit += shape[i] ? 1.25 : -1.7;
            } else {
                logit += shape[i]
                    ? Math.min(nx, 1 - nx, ny, 1 - ny) > 0.13
                        ? 0.3
                        : -1.1
                    : -4.5;
                if (o.source === 'cv') logit -= 0.45;
            }
            // A shaded but smooth continuation of an already detected fixture
            // often has the same hue as the floor. Promote it only in the bounded
            // foreground search region, where tile texture is demonstrably stronger.
            if (
                !hasPoly &&
                shape[i] &&
                growNear?.[i] &&
                M.inside([x / w, y / h], floor.poly) &&
                f[0] < bgLight - 0.62 &&
                f[3] < bgTexture - 0.24
            ) {
                logit += clamp((bgTexture - f[3]) * 2.8 + 1.7, 0, 4.5);
            }
            if (depthInfo?.reliable[i])
                logit += clamp((depthInfo.residual[i] - 1.5) * 0.65, -1.6, 3.5);
            if (seeds[j] === 1) logit = hard;
            if (seeds[j] === 2) logit = -hard;
            graph.add(S, j, Math.max(0, logit) + 0.01);
            graph.add(j, T, Math.max(0, -logit) + 0.01);
            for (let k of [
                j % bw < bw - 1 ? j + 1 : -1,
                j + bw < N ? j + bw : -1,
            ])
                if (k >= 0) {
                    let q = feat.subarray(idx[k] * 5, idx[k] * 5 + 5),
                        smooth = 0.4 + 3.8 * Math.exp(-dist(f, q) / 2.7);
                    graph.add(j, k, smooth, smooth);
                }
        }
        let result;
        try {
            result = graph.solve(S, T);
        } catch {
            return null;
        }
        let out = new Uint8Array(w * h);
        for (let j = 0; j < N; j++) if (result[j] >= 0) out[idx[j]] = 255;
        if (!hasPoly) out = close(out, w, h, 1);
        let found = 0,
            kept = 0,
            filtered = new Uint8Array(w * h);
        for (let c of components(out, w, h)) {
            let support = c.indices.reduce((a, i) => a + (base[i] ? 1 : 0), 0);
            let contained = c.indices.reduce(
                (a, i) => a + (core[i] ? 1 : 0),
                0,
            );
            if (
                c.area <
                    (hasPoly
                        ? 3
                        : o.source !== 'cv'
                          ? 5
                          : Math.max(5, w * h * 0.00015)) ||
                (!hasPoly &&
                    support < Math.max(2, c.area * 0.025) &&
                    !(
                        o.source !== 'cv' &&
                        contained > c.area * 0.35 &&
                        c.area > area * w * h * 0.12
                    ))
            )
                continue;
            // Object interiors (toilet bowl, basin and enclosed holes) belong to the
            // fixture, not the surface; enclosed gaps can be edited manually.
            // Preserve holes in explicit object contours.
            for (let i of c.indices) filtered[i] = 255;
            found += c.area;
            kept += support;
        }
        // Preserve filled interior for the accepted connected silhouette only.
        if (!hasPoly && /^(toilet|basin|sink)$/i.test(o.label || ''))
            for (let c of components(filtered, w, h))
                fillInterior(filtered, w, h, c);
        let coverage = found / (boxArea(b) * w * h);
        if (
            coverage < 0.06 ||
            coverage > 1.08 ||
            (!hasPoly && o.source === 'cv' && kept < found * 0.035)
        )
            return null;
        return filtered;
    }
    // Remove a compact, unsupported reflection erroneously picked up by ML
    // segmentation. A real independently recognized object takes precedence.
    function removeGlare(rgba, w, h, surfaces, guard, objects = []) {
        const out = guard.slice(),
            walls = new Uint8Array(w * h);
        for (let s of surfaces)
            if (s.type === 'wall') union(walls, maskPoly(w, h, s.poly));
        for (let c of components(guard, w, h)) {
            if (
                c.area > w * h * 0.075 ||
                c.area < 3 ||
                c.box[1] > 0.46 ||
                c.box[3] > 0.54
            )
                continue;
            let bright = 0,
                wall = 0,
                peak = 0;
            for (let i of c.indices) {
                let k = i * 4,
                    r = rgba[k],
                    g = rgba[k + 1],
                    b = rgba[k + 2],
                    l = Math.min(r, g, b);
                if (walls[i]) wall++;
                if (l > 235 && Math.max(r, g, b) - l < 32) bright++;
                peak = Math.max(peak, l);
            }
            if (
                peak < 249 ||
                wall / c.area < 0.92 ||
                bright < Math.max(3, c.area * 0.006)
            )
                continue;
            if (
                objects.some(
                    (o) =>
                        o.source !== 'cv' &&
                        !/^(reflection|glare|highlight)$/i.test(o.label) &&
                        boxOverlap(o.box, c.box) >
                            (isMirror(o) ? 0.05 : 0.55) * boxArea(c.box),
                )
            )
                continue;
            for (let i of c.indices) out[i] = 0;
        }
        return out;
    }
    function refine(rgba, w, h, surfaces, base, objects, depth = null) {
        const depthInfo = depthResidual(depth, w, h, surfaces, base, objects),
            feat = features(rgba, w, h, depthInfo),
            out = base.slice(),
            candidates = mergeCandidates(objects, w, h);
        let count = 0,
            cloud = 0,
            added = 0,
            instances = [];
        for (let o of candidates) {
            const m = refineObject(feat, w, h, o, base, depthInfo, surfaces);
            if (m) {
                count++;
                if (o.source === 'cloudflare') cloud++;
                for (let i = 0; i < m.length; i++) if (m[i] && !out[i]) added++;
                if (trustedContour(o))
                    instances.push({
                        mask: m,
                        box: o.box,
                        poly: o.poly,
                        label: o.label,
                        confidence: o.confidence ?? o.score,
                        source: o.source,
                        maskKind: o.maskKind,
                    });
                else union(out, m);
            }
        }
        const f =
            g.WSFusion && instances.length
                ? g.WSFusion.apply(out, instances, w, h)
                : null;
        if (!f) for (const instance of instances) union(out, instance.mask);
        const finalGuard = f ? f.guard : out;
        added = 0;
        for (let i = 0; i < finalGuard.length; i++)
            if (finalGuard[i] > 127 && base[i] <= 127) added++;
        return {
            guard: finalGuard,
            authority: f?.authority || new Uint8Array(w * h),
            stats: {
                refinedObjects: count,
                cloudContours: cloud,
                addedPixels: added,
                removedPixels: f?.stats.removedPixels || 0,
                depthPlanes: depthInfo?.accepted || 0,
                coarsePolygonsAsBoxes: candidates.filter(
                    (o) => o.poly?.length >= 3 && !trustedContour(o),
                ).length,
            },
        };
    }
    // Joint bilateral upsampling of the low-resolution contour. Only evaluate the
    // narrow transition band. The photograph guides sub-pixel edge placement, so
    // hard mask boundaries do not retain a rectangular low-resolution halo.
    function guidedAlpha(mask, mw, mh, photo, w, h, guide) {
        if (
            mask.length !== mw * mh ||
            photo.length !== w * h * 4 ||
            guide.length !== mw * mh * 4
        )
            return null;
        const out = new Uint8Array(w * h);
        for (let y = 0; y < h; y++)
            for (let x = 0; x < w; x++) {
                const fx = ((x + 0.5) * mw) / w - 0.5,
                    fy = ((y + 0.5) * mh) / h - 0.5,
                    ix = Math.floor(fx),
                    iy = Math.floor(fy);
                const a = clamp(ix, 0, mw - 1),
                    b = clamp(ix + 1, 0, mw - 1),
                    c = clamp(iy, 0, mh - 1),
                    d = clamp(iy + 1, 0, mh - 1);
                const m = [
                        mask[c * mw + a],
                        mask[c * mw + b],
                        mask[d * mw + a],
                        mask[d * mw + b],
                    ],
                    mi = Math.min(...m),
                    ma = Math.max(...m),
                    i = y * w + x;
                if (ma - mi < 3) {
                    out[i] = mi;
                    continue;
                }
                let num = 0,
                    den = 0,
                    pi = i * 4;
                for (
                    let yy = Math.max(0, iy - 1);
                    yy <= Math.min(mh - 1, iy + 2);
                    yy++
                )
                    for (
                        let xx = Math.max(0, ix - 1);
                        xx <= Math.min(mw - 1, ix + 2);
                        xx++
                    ) {
                        let k = yy * mw + xx,
                            gi = k * 4,
                            dc =
                                (photo[pi] - guide[gi]) ** 2 +
                                (photo[pi + 1] - guide[gi + 1]) ** 2 +
                                (photo[pi + 2] - guide[gi + 2]) ** 2;
                        let ws = Math.exp(
                            -((fx - xx) ** 2 + (fy - yy) ** 2) / 0.85 -
                                dc / 1800,
                        );
                        num += ws * mask[k];
                        den += ws;
                    }
                let q =
                    den > 1e-8
                        ? num / den
                        : (m[0] * (1 - fx + ix) + m[1] * (fx - ix)) *
                              (1 - fy + iy) +
                          (m[2] * (1 - fx + ix) + m[3] * (fx - ix)) * (fy - iy);
                const alpha = clamp(q / 255);

                out[i] = Math.round(alpha * alpha * (3 - 2 * alpha) * 255);
            }
        return out;
    }
    g.WSRefine = {
        refine,
        depthResidual,
        mergeCandidates,
        guidedAlpha,
        removeGlare,
    };
})(globalThis);