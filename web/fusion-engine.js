(function (g) {
    'use strict';

    const M = g.WSMask;

    const CONFIG = {
        debug: true,
        minPixels: 8,
        minBoxCoverage: 0.055,
        maxBoxCoverage: 1.35,
        minInsideRatio: 0.87,
    };

    function log(label, data) {
        if (!CONFIG.debug) return;

        console.log('[WS FUSION] ' + label + ' ' + JSON.stringify(data));
    }

    function validMask(mask, size) {
        return !!mask && mask.length === size;
    }

    function count(mask) {
        let total = 0;

        if (!mask) return total;

        for (let i = 0; i < mask.length; i++) {
            if (mask[i] > 127) total++;
        }

        return total;
    }

    function apply(base, instances, w, h) {
        const size = w * h;

        const out = validMask(base, size)
            ? new Uint8Array(base)
            : new Uint8Array(size);

        const authority = new Uint8Array(size);
        const exact = new Uint8Array(size);

        const basePixels = count(out);

        let accepted = 0;
        let rejected = 0;
        let added = 0;

        const diagnostics = [];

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

            const label = String(o.label || o.name || o.type || 'unknown')
                .trim()
                .toLowerCase();

            const dx = Math.max(2 / w, (c - a) * 0.055);

            const dy = Math.max(2 / h, (d - b) * 0.055);

            const x0 = Math.max(0, Math.floor((a - dx) * w));

            const x1 = Math.min(w, Math.ceil((c + dx) * w));

            const y0 = Math.max(0, Math.floor((b - dy) * h));

            const y1 = Math.min(h, Math.ceil((d + dy) * h));

            let n = 0;
            let inside = 0;

            for (let y = 0; y < h; y++) {
                for (let x = 0; x < w; x++) {
                    const i = y * w + x;

                    if (o.mask[i] <= 127) continue;

                    n++;

                    if (x >= x0 && x < x1 && y >= y0 && y < y1) {
                        inside++;
                    }
                }
            }

            const area = Math.max(1, (c - a) * w * (d - b) * h);

            const coverage = n / area;
            const insideRatio = inside / Math.max(1, n);

            const valid =
                n >= CONFIG.minPixels &&
                coverage >= CONFIG.minBoxCoverage &&
                coverage <= CONFIG.maxBoxCoverage &&
                insideRatio >= CONFIG.minInsideRatio;

            diagnostics.push({
                label,
                pixels: n,
                boxArea: Math.round(area),
                coverage: Number(coverage.toFixed(4)),
                insideRatio: Number(insideRatio.toFixed(4)),
                accepted: valid,
            });

            if (!valid) {
                rejected++;
                continue;
            }

            accepted++;

            // Only trust positive silhouette pixels.
            // Never erase an existing protection mask
            // merely because another mask is incomplete.

            for (let y = y0; y < y1; y++) {
                for (let x = x0; x < x1; x++) {
                    const i = y * w + x;

                    if (o.mask[i] <= 127) continue;

                    exact[i] = 255;
                    authority[i] = 255;

                    if (out[i] <= 127) added++;

                    out[i] = 255;
                }
            }
        }

        const stats = {
            accepted,
            rejected,
            removedPixels: 0,
            addedPixels: added,
            basePixels,
            exactPixels: count(exact),
            finalPixels: count(out),
        };

        log('INSTANCE VALIDATION', diagnostics);
        log('APPLY RESULT', stats);

        return {
            guard: out,
            authority,
            exact,
            stats,
        };
    }

    function combine(base, cloud, scope, local, localScope, w, h) {
        const size = w * h;
        const out = new Uint8Array(size);

        const b = validMask(base, size) ? base : null;
        const c = validMask(cloud, size) ? cloud : null;
        const l = validMask(local, size) ? local : null;

        let cloudSaved = 0;
        let baseSaved = 0;
        let localSaved = 0;

        for (let i = 0; i < size; i++) {
            const bv = b ? b[i] : 0;
            const cv = c ? c[i] : 0;
            const lv = l ? l[i] : 0;

            // Conservative diagnostic fusion.
            // Missing detection is not proof that
            // an existing object protection is wrong.

            out[i] = Math.max(bv, cv, lv);

            if (cv > 127 && lv <= 127) cloudSaved++;
            if (bv > 127 && cv <= 127) baseSaved++;
            if (lv > 127 && cv <= 127) localSaved++;
        }

        log('COMBINE RESULT', {
            width: w,
            height: h,
            basePixels: count(b),
            cloudPixels: count(c),
            localPixels: count(l),
            cloudScopePixels: count(scope),
            localScopePixels: count(localScope),
            finalPixels: count(out),
            cloudSaved,
            baseSaved,
            localSaved,
        });

        return out;
    }

    g.WSFusion = {
        apply,
        combine,
    };

    log('ENGINE LOADED', {
        version: 'conservative-fusion-1.0',
    });
})(globalThis);
