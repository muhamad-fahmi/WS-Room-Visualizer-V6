// Sudut ruangan dari garis ceiling-dinding: garis patah 1-3 ruas, titik patah = pojok.
(function (g) {
    'use strict';
    function fitLine(p) {
        const n = p.length;
        let sx = 0, sy = 0, xx = 0, xy = 0;
        for (const [x, y] of p) { sx += x; sy += y; xx += x * x; xy += x * y; }
        const m = (n * xy - sx * sy) / (n * xx - sx * sx || 1),
            c = (sy - m * sx) / n;
        let e = 0;
        for (const [x, y] of p) e += (y - m * x - c) ** 2;
        return { m, c, e, at: (x) => m * x + c };
    }
    function segments(p, k, min) {
        let best = null;
        const walk = (start, left, lines, err) => {
            if (best && err >= best.err) return;
            if (left === 1) {
                if (p.length - start < min) return;
                const l = fitLine(p.slice(start));
                if (!best || err + l.e < best.err) best = { err: err + l.e, lines: [...lines, l] };
                return;
            }
            for (let end = start + min; end <= p.length - min; end++) {
                const l = fitLine(p.slice(start, end));
                walk(end, left - 1, [...lines, l], err + l.e);
            }
        };
        walk(0, k, [], 0);
        return best;
    }
    function decode(r) {
        const s = atob(r.data);
        return (x, y) => s.charCodeAt(y * r.w + x) > 127;
    }
    // Hasil dalam koordinat ternormalisasi 0..1, atau null bila garisnya tidak meyakinkan.
    function fit(ceiling, floor, guard) {
        if (
            !ceiling ||
            !floor ||
            ceiling.w !== floor.w ||
            ceiling.h !== floor.h
        )
            return null;
        const { w, h } = ceiling,
            isC = decode(ceiling),
            isF = decode(floor),
            isO =
                guard && guard.w === w && guard.h === h
                    ? decode(guard)
                    : () => false,
            // Lewati kolom yang garisnya tertutup objek (mis. cermin menempel ceiling).
            covered = (x, y) =>
                [-4, 0, 4].some((d) =>
                    isO(x, Math.min(h - 1, Math.max(0, y + d))),
                ),
            top = [],
            base = [],
            step = Math.max(1, Math.floor(w / 300)); // dinding samping bisa hanya 40 px
        for (let x = 1; x < w - 1; x += step) {
            let y = 0;
            while (y < h && isC(x, y)) y++;
            if (y > 2 && y < h * 0.6 && !covered(x, y)) top.push([x, y]);
            let f = h - 1;
            while (f >= 0 && isF(x, f)) f--;
            if (f < h - 3 && f > h * 0.35 && !covered(x, f))
                base.push([x, f + 1]);
        }
        // Garis ceiling harus membentang hampir selebar foto; ducting/plafon sebagian bukan pojok.
        if (top.length < 30 || top.length < (0.6 * (w - 2)) / step) return null;
        // Dinding depan yang dominan: titik jauh di bawah garisnya pasti celah objek.
        const level = top.map((p) => p[1]).sort((a, b) => a - b)[
            Math.floor(top.length / 2)
        ];
        if (
            top.filter((p) => Math.abs(p[1] - level) < h * 0.01).length >
            top.length * 0.4
        ) {
            for (let i = top.length - 1; i >= 0; i--)
                if (top[i][1] > level + h * 0.012) top.splice(i, 1);
        }
        let found = null;
        for (let k = 1; k <= 3; k++) {
            const s = segments(top, k, 5);
            if (!s) break;
            const rms = Math.sqrt(s.err / top.length);
            if (!found || rms < found.rms * 0.6) found = { ...s, rms };
        }
        if (!found || found.rms > h * 0.012) return null;
        const xs = [];
        for (let i = 0; i + 1 < found.lines.length; i++) {
            const a = found.lines[i],
                b = found.lines[i + 1],
                x = (b.c - a.c) / (a.m - b.m);
            if (
                !(x > 0.02 * w && x < 0.98 * w) ||
                (xs.length && x <= xs.at(-1) + 0.05 * w)
            )
                return null;
            xs.push(x);
        }
        const edges = [0, ...xs, w],
            walls = found.lines.map((l, i) => {
                const x0 = edges[i],
                    x1 = edges[i + 1],
                    pts = base.filter(([x]) => x > x0 + 3 && x < x1 - 3);
                return {
                    x0,
                    x1,
                    top: l,
                    base: pts.length < 6 ? null : fitLine(pts),
                };
            });
        // Lantai dinding samping sering tertutup pintu/perabot: tarik garis dari pojok ke titik hilang.
        if (walls.length === 3 && walls[1].base) {
            const [l, front, r] = walls,
                vx = (r.top.c - l.top.c) / (l.top.m - r.top.m),
                vy = l.top.at(vx);
            [
                [l, xs[0]],
                [r, xs[1]],
            ].forEach(([v, x]) => {
                if (v.base || !Number.isFinite(vx) || Math.abs(x - vx) < 1)
                    return;
                const y = front.base.at(x),
                    m = (y - vy) / (x - vx);
                v.base = { m, c: y - m * x, at: (u) => m * u + y - m * x };
            });
        }
        if (walls.some((v) => !v.base)) return null;
        // Pojok bawah harus bertemu: rata-ratakan kedua garis lantai di tiap pojok.
        const floorY = edges.map((x, i) => {
            const a = walls[i - 1],
                b = walls[i];
            return a && b
                ? (a.base.at(x) + b.base.at(x)) / 2
                : (a || b).base.at(x);
        });
        const f = Math.max(w, h); // panjang fokus perkiraan
        walls.forEach((v, i) => {
            const tl = [v.x0, v.top.at(v.x0)],
                tr = [v.x1, v.top.at(v.x1)],
                br = [v.x1, floorY[i + 1]],
                bl = [v.x0, floorY[i]];
            const hl = bl[1] - tl[1],
                hr = br[1] - tr[1],
                height = 2.7,
                zl = (f * height) / hl,
                zr = (f * height) / hr,
                dx = ((v.x1 - w / 2) * zr - (v.x0 - w / 2) * zl) / f;
            v.quad = [tl, tr, br, bl].map(([x, y]) => [x / w, y / h]);
            v.meters = [
                Math.min(8, Math.max(0.5, Math.hypot(dx, zr - zl))),
                height,
            ];
        });
        return { w, h, edges, walls };
    }
    // Garis atas dan bawah diambil langsung dari mask dinding (tanpa bergantung mask ceiling).
    function fitWall(wall, guard) {
        if (!wall) return null;
        const { w, h } = wall, bytes = atob(wall.data),
            ceil = new Array(w * h).fill('\0'), floor = ceil.slice();
        for (let x = 0; x < w; x++) {
            let first = 0, last = h - 1;
            while (first < h && bytes.charCodeAt(first * w + x) <= 127) first++;
            if (first === h) continue;
            while (bytes.charCodeAt(last * w + x) <= 127) last--;
            for (let y = 0; y < first; y++) ceil[y * w + x] = '\xff';
            for (let y = last + 1; y < h; y++) floor[y * w + x] = '\xff';
        }
        const pack = (a) => ({ w, h, data: btoa(a.join('')) });
        return fit(pack(ceil), pack(floor), guard);
    }
    g.WSCorners = { fit, fitWall };
})(globalThis);
