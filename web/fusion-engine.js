(function (g) {
    'use strict';
    const VERSION = 'fusion-contour-3';
    const validMask = (m, n) => m != null && m.length === n;
    const count = (m) => (m ? m.reduce((n, v) => n + (v > 127 ? 1 : 0), 0) : 0);
    function sizeOf(w, h) {
        if (
            !Number.isSafeInteger(w) ||
            !Number.isSafeInteger(h) ||
            w < 1 ||
            h < 1 ||
            !Number.isSafeInteger(w * h)
        )
            throw new Error('Invalid mask dimensions');
        return w * h;
    }
    function log(label, value) {
        console.log('[WS FUSION] ' + label + ' ' + JSON.stringify(value));
    }
    function apply(base, instances, w, h) {
        const size = sizeOf(w, h);
        const out = validMask(base, size)
            ? new Uint8Array(base)
            : new Uint8Array(size);
        const exact = new Uint8Array(size),
            authority = new Uint8Array(size);
        const basePixels = count(out),
            diagnostics = [];
        let accepted = 0,
            rejected = 0,
            added = 0;
        for (const o of instances || []) {
            if (
                !o ||
                !validMask(o.mask, size) ||
                !o.box ||
                o.box.length !== 4
            ) {
                rejected++;
                continue;
            }
            const [a, b, c, d] = o.box;
            if (
                ![a, b, c, d].every(Number.isFinite) ||
                a < 0 ||
                b < 0 ||
                c > 1 ||
                d > 1 ||
                c <= a ||
                d <= b
            ) {
                rejected++;
                continue;
            }
            const dx = Math.max(2 / w, (c - a) * 0.055),
                dy = Math.max(2 / h, (d - b) * 0.055);
            const x0 = Math.max(0, Math.floor((a - dx) * w)),
                x1 = Math.min(w, Math.ceil((c + dx) * w));
            const y0 = Math.max(0, Math.floor((b - dy) * h)),
                y1 = Math.min(h, Math.ceil((d + dy) * h));
            let n = 0,
                inside = 0;
            for (let y = 0; y < h; y++)
                for (let x = 0; x < w; x++) {
                    if (o.mask[y * w + x] > 127) {
                        n++;
                        if (x >= x0 && x < x1 && y >= y0 && y < y1) inside++;
                    }
                }
            const area = Math.max(1, (c - a) * w * (d - b) * h),
                coverage = n / area,
                insideRatio = inside / Math.max(1, n);
            const valid =
                n >= 8 &&
                coverage >= 0.055 &&
                coverage <= 1.35 &&
                insideRatio >= 0.87;
            diagnostics.push({
                label: o.label || o.name || o.type || 'unknown',
                pixels: n,
                coverage,
                insideRatio,
                accepted: valid,
            });
            if (!valid) {
                rejected++;
                continue;
            }
            accepted++;
            // Accumulate every accepted object before trimming any coarse pixels.
            for (let y = y0; y < y1; y++)
                for (let x = x0; x < x1; x++) {
                    const i = y * w + x;
                    if (!(o.mask[i] > 127)) continue;
                    exact[i] = Math.max(exact[i], o.mask[i]);
                    authority[i] = 255;
                    if (out[i] <= 127) added++;
                    out[i] = Math.max(out[i], o.mask[i]);
                }
        }
        // Follow only connected coarse support near a validated contour. A box
        // alone cannot clear a neighbouring object or a disconnected island.
        let removed = 0;
        if (accepted && basePixels) {
            const queue = new Int32Array(size), seen = new Uint8Array(size);
            let tail = 0;
            const visit = (i) => {
                if (seen[i] || base[i] <= 127) return;
                seen[i] = 1;
                queue[tail++] = i;
            };
            for (let seed = 0; seed < size; seed++) {
                if (!exact[seed] || seen[seed] || base[seed] <= 127) continue;
                tail = 0;
                visit(seed);
                let matched = 0;
                for (let head = 0; head < tail; head++) {
                    const i = queue[head];
                    if (exact[i]) matched++;
                    if (i % w) visit(i - 1);
                    if (i % w < w - 1) visit(i + 1);
                    if (i >= w) visit(i - w);
                    if (i + w < size) visit(i + w);
                }
                // A small fixture embedded in a much larger guard cannot claim it.
                if (matched < tail * 0.65) continue;
                for (let j = 0; j < tail; j++) {
                    const i = queue[j];
                    if (exact[i]) continue;
                    authority[i] = 255;
                    out[i] = 0;
                    removed++;
                }
            }
        }
        const stats = {
            accepted,
            rejected,
            removedPixels: removed,
            addedPixels: added,
            basePixels,
            exactPixels: count(exact),
            finalPixels: count(out),
        };
        log('INSTANCE VALIDATION', diagnostics);
        log('APPLY RESULT', stats);
        return { guard: out, authority, exact, stats };
    }
    function combine(base, cloud, scope, local, localScope, w, h) {
        const size = sizeOf(w, h),
            out = new Uint8Array(size);
        const b = validMask(base, size) ? base : null,
            c = validMask(cloud, size) ? cloud : null,
            l = validMask(local, size) ? local : null,
            useLocal = l && validMask(localScope, size),
            useCloud = c && validMask(scope, size);
        let baseOnlyPixels = 0,
            cloudOnlyPixels = 0,
            localOnlyPixels = 0;
        for (let i = 0; i < size; i++) {
            const bv = b?.[i] || 0,
                cv = c?.[i] || 0,
                lv = l?.[i] || 0;
            out[i] = useLocal && localScope[i] > 127
                ? lv
                : useCloud && scope[i] > 127
                  ? Math.max(cv, lv)
                  : Math.max(bv, cv, lv);
            if (bv > 127 && cv <= 127 && lv <= 127) baseOnlyPixels++;
            if (cv > 127 && bv <= 127 && lv <= 127) cloudOnlyPixels++;
            if (lv > 127 && bv <= 127 && cv <= 127) localOnlyPixels++;
        }
        log('COMBINE RESULT', {
            version: VERSION,
            width: w,
            height: h,
            basePixels: count(b),
            cloudPixels: count(c),
            localPixels: count(l),
            cloudScopePixels: count(scope),
            localScopePixels: count(localScope),
            finalPixels: count(out),
            baseOnlyPixels,
            cloudOnlyPixels,
            localOnlyPixels,
            mode: 'scoped-contours',
            scopeDeletesEnabled: !!(useLocal || useCloud),
        });
        return out;
    }
    g.WSFusion = { apply, combine };
    log('ENGINE LOADED', { version: VERSION });
})(globalThis);



