/* Independent, foreground-first pixel fusion. Inputs are decoded image/masks,
   never credentials or a remote photo. Shared by browser, worker and tests. */
(function (g) {
  "use strict";
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  const inside = (p, poly) => {
    let yes = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      let [x, y] = poly[i],
        [a, b] = poly[j];
      if (y > p[1] !== b > p[1] && p[0] < ((a - x) * (p[1] - y)) / (b - y) + x)
        yes = !yes;
    }
    return yes;
  };
  const encode = (data) => {
    let s = "";
    for (let i = 0; i < data.length; i += 8192)
      s += String.fromCharCode(...data.subarray(i, i + 8192));
    return btoa(s);
  };
  function union(dst, src) {
    if (src?.length === dst.length)
      for (let i = 0; i < dst.length; i++) if (src[i] > dst[i]) dst[i] = src[i];
    return dst;
  }
  function maskPoly(w, h, poly) {
    let m = new Uint8Array(w * h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++)
        if (inside([(x + 0.5) / w, (y + 0.5) / h], poly)) m[y * w + x] = 255;
    return m;
  }
  function dilate(m, w, h, r = 1) {
    let out = Uint8Array.from(m, (v) => (v > 127 ? 255 : 0));
    for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++)
            if (m[y * w + x] > 127)
                for (let dy = -r; dy <= r; dy++)
                    for (let dx = -r; dx <= r; dx++)
                        if (
                            dx * dx + dy * dy <= r * r &&
                            x + dx >= 0 &&
                            x + dx < w &&
                            y + dy >= 0 &&
                            y + dy < h
                        )
                            out[(y + dy) * w + x + dx] = 255;
    return out;
  }
  function erode(m, w, h, r = 1) {
    let out = Uint8Array.from(m, (v) => (v > 127 ? 255 : 0));
    for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++)
            if (m[y * w + x] > 127) {
                outer: for (let dy = -r; dy <= r; dy++)
                    for (let dx = -r; dx <= r; dx++)
                        if (
                            dx * dx + dy * dy <= r * r &&
                            x + dx >= 0 &&
                            x + dx < w &&
                            y + dy >= 0 &&
                            y + dy < h &&
                            m[(y + dy) * w + x + dx] <= 127
                        ) {
                            out[y * w + x] = 0;
                            break outer;
                        }
            }
    return out;
  }
  const close = (m, w, h, r = 2) => erode(dilate(m, w, h, r), w, h, r);
  function components(m, w, h) {
    const seen = new Uint8Array(m.length),
      out = [];
    for (let i = 0; i < m.length; i++) {
      if (m[i] <= 127 || seen[i]) continue;
      let q = [i],
        x0 = w,
        y0 = h,
        x1 = 0,
        y1 = 0;
      seen[i] = 1;
      for (let k = 0; k < q.length; k++) {
        let z = q[k],
          x = z % w,
          y = (z / w) | 0;
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        y0 = Math.min(y0, y);
        y1 = Math.max(y1, y);
        for (let j of [
            x > 0 ? z - 1 : -1,
            x < w - 1 ? z + 1 : -1,
            y > 0 ? z - w : -1,
            y < h - 1 ? z + w : -1,
        ])
            if (j >= 0 && m[j] > 127 && !seen[j]) {
                seen[j] = 1;
                q.push(j);
            }
      }
      out.push({
        indices: q,
        x0,
        y0,
        x1,
        y1,
        area: q.length,
        box: [x0 / w, y0 / h, (x1 + 1) / w, (y1 + 1) / h],
      });
    }
    return out;
  }
  function fillInterior(m, w, h, comp) {
    let x0 = Math.max(0, comp.x0 - 1),
      x1 = Math.min(w - 1, comp.x1 + 1),
      y0 = Math.max(0, comp.y0 - 1),
      y1 = Math.min(h - 1, comp.y1 + 1),
      bw = x1 - x0 + 1,
      bh = y1 - y0 + 1;
    if (bw * bh > w * h * 0.6) return;
    let seen = new Uint8Array(bw * bh),
      q = [];
    const push = (x, y) => {
      if (x < x0 || x > x1 || y < y0 || y > y1) return;
      let k = (y - y0) * bw + x - x0;
      if (!seen[k] && !m[y * w + x]) {
        seen[k] = 1;
        q.push(k);
      }
    };
    for (let x = x0; x <= x1; x++) {
      push(x, y0);
      push(x, y1);
    }
    for (let y = y0; y <= y1; y++) {
      push(x0, y);
      push(x1, y);
    }
    for (let j = 0; j < q.length; j++) {
      let x = (q[j] % bw) + x0,
        y = ((q[j] / bw) | 0) + y0;
      push(x + 1, y);
      push(x - 1, y);
      push(x, y + 1);
      push(x, y - 1);
    }
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++)
        if (!seen[(y - y0) * bw + x - x0]) m[y * w + x] = 255;
  }
  function boxOverlap(a, b) {
    return (
      Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) *
      Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]))
    );
  }
  const boxArea = (b) => (b[2] - b[0]) * (b[3] - b[1]);
  function colorGuard(rgba, w, h, surfaces, known = []) {
    const n = w * h,
      guard = new Uint8Array(n),
      proposals = [];
    // Learn chromaticity separately for each architectural plane. Brightness alone
    // is never evidence of foreground: reflected lights are part of the finish.
    for (let s of surfaces) {
      if (!["wall", "floor"].includes(s.type)) continue;
      const region = maskPoly(w, h, s.poly),
        red = [],
        green = [];
      for (let i = 0; i < n; i += 4) {
        if (!region[i]) continue;
        let y = ((i / w) | 0) / h,
          x = (i % w) / w;
        if ((s.type === "wall" && y > 0.4) || (s.type === "floor" && y < 0.82))
          continue;
        if (
          known.some((o) => boxOverlap([x, y, x + 0.002, y + 0.002], o.box) > 0)
        )
          continue;
        const k = i * 4,
          l = 0.2126 * rgba[k] + 0.7152 * rgba[k + 1] + 0.0722 * rgba[k + 2];
        if (l < 40 || l > 232) continue;
        red.push(rgba[k] - rgba[k + 2]);
        green.push(rgba[k + 1] - rgba[k + 2]);
      }
      if (red.length < 30) continue;
      const med = (a) => a.sort((a, b) => a - b)[a.length >> 1],
        r0 = med(red),
        g0 = med(green),
        warm = r0 > 14;
      let cand = new Uint8Array(n);
      for (let i = 0; i < n; i++) {
        if (!region[i]) continue;
        let k = i * 4,
          r = rgba[k],
          gg = rgba[k + 1],
          b = rgba[k + 2],
          l = 0.2126 * r + 0.7152 * gg + 0.0722 * b,
          cr = r - b,
          cg = gg - b,
          dist = Math.hypot(cr - r0, cg - g0);
        // White ceramic + strong color change, not an isolated specular pixel.
        if (
          dist > 32 ||
          (warm &&
            cr < Math.max(14, r0 * 0.65) &&
            l > 90 &&
            Math.max(r, gg, b) - Math.min(r, gg, b) < 49) ||
          (warm && cg < g0 - 16 && l > 110)
        )
          cand[i] = 255;
      }
      cand = close(
          cand,
          w,
          h,
          Math.max(1, Math.min(2, Math.round(Math.min(w, h) * 0.003))),
      );
      for (let c of components(cand, w, h)) {
        const bw = (c.x1 - c.x0 + 1) / w,
          bh = (c.y1 - c.y0 + 1) / h,
          density = c.area / ((c.x1 - c.x0 + 1) * (c.y1 - c.y0 + 1)),
          frac = c.area / n;
        if (frac < 0.00085 || frac > 0.25 || density < 0.2) continue;
        let spec = 0,
          neutral = 0,
          sat = 0;
        for (let i of c.indices) {
          let k = i * 4,
            r = rgba[k],
            gg = rgba[k + 1],
            b = rgba[k + 2],
            l = 0.2126 * r + 0.7152 * gg + 0.0722 * b;
          if (l > 239) spec++;
          if (Math.max(r, gg, b) - Math.min(r, gg, b) < 35) neutral++;
          if (Math.max(r, gg, b) - Math.min(r, gg, b) > 55) sat++;
        }
        const corroborated = known.some(
          (o) => boxOverlap(o.box, c.box) > 0.35 * boxArea(c.box),
        );
        // Compact clipped/white highlights without an independent object detection
        // are retained as wall/floor. Their luminance is handled by the renderer.
        if (
          !corroborated &&
          sat / c.area < 0.12 &&
          ((bw < 0.2 && bh < 0.17 && spec / c.area > 0.075) ||
            (frac < 0.00155 && neutral / c.area > 0.6))
        )
          continue;
        if (!corroborated && bw < 0.028 && bh < 0.07) continue;
        let component = new Uint8Array(n);
        for (let i of c.indices) component[i] = 255;
        fillInterior(component, w, h, c);
        union(guard, component);
        if (
          bw > 0.045 &&
          bh > 0.045 &&
          frac > 0.0025 &&
          frac < 0.17 &&
          !corroborated
        )
          proposals.push({
            label: "CV foreground",
            box: c.box,
            score: Math.min(0.72, 0.35 + density * 0.3),
            source: "cv",
          });
      }
    }
    return {
        guard: close(guard, w, h, 1),
        proposals: proposals
            .sort((a, b) => boxArea(b.box) - boxArea(a.box))
            .slice(0, 8),
    };
  }
  function rawMask(raw, w, h) {
    if (!raw?.data || !raw.width || !raw.height) return null;
    const sw = raw.width,
        sh = raw.height;
    const channels =
        raw.channels || Math.max(1, Math.floor(raw.data.length / (sw * sh)));
    if (raw.data.length < sw * sh * channels) return null;
    const out = new Uint8Array(w * h);
    let max = 0;
    for (let i = 0; i < raw.data.length; i += channels) {
        max = Math.max(max, raw.data[i]);
        if (max > 1) break;
    }
    const scale = max <= 1 ? 255 : 1;
    const sample = (x, y) => raw.data[(y * sw + x) * channels] * scale;
    for (let y = 0; y < h; y++) {
        const sy = clamp(((y + 0.5) * sh) / h - 0.5, 0, sh - 1);
        const y0 = Math.floor(sy),
            y1 = Math.min(sh - 1, y0 + 1),
            ty = sy - y0;
        for (let x = 0; x < w; x++) {
            const sx = clamp(((x + 0.5) * sw) / w - 0.5, 0, sw - 1);
            const x0 = Math.floor(sx),
                x1 = Math.min(sw - 1, x0 + 1),
                tx = sx - x0;
            const a = sample(x0, y0) * (1 - tx) + sample(x1, y0) * tx;
            const b = sample(x0, y1) * (1 - tx) + sample(x1, y1) * tx;
            out[y * w + x] = a * (1 - ty) + b * ty >= 127.5 ? 255 : 0;
        }
    }
    return out;
  }
  function boxOf(m, w, h) {
    let x0 = w,
      y0 = h,
      x1 = -1,
      y1 = -1,
      n = 0;
    for (let i = 0; i < m.length; i++)
      if (m[i]) {
        let x = i % w,
          y = (i / w) | 0;
        x0 = Math.min(x, x0);
        x1 = Math.max(x, x1);
        y0 = Math.min(y, y0);
        y1 = Math.max(y, y1);
        n++;
      }
    return n ? { box: [x0 / w, y0 / h, (x1 + 1) / w, (y1 + 1) / h], n } : null;
  }
  function semanticFloorFit(types, w, h, surfaces) {
    const f = surfaces.find((s) => s.type === "floor");
    if (!f || f.poly.length < 4 || f.poly.length > 5 || types.length !== w * h)
      return null;
    const top = f.poly.slice(0, -2);
    if (top.length !== 2 && top.length !== 3) return null;
    const result = top.map((p) => p.slice()),
      sample = [];
    for (let x = 2; x < w - 2; x += 3) {
      let nx = x / w,
        seg = top.findIndex(
          (p, i) => i < top.length - 1 && nx >= p[0] && nx <= top[i + 1][0],
        );
      if (seg < 0) continue;
      let a = top[seg],
        b = top[seg + 1],
        baseline = a[1] + ((b[1] - a[1]) * (nx - a[0])) / (b[0] - a[0] || 1),
        center = Math.round(baseline * h);
      let best = -1,
        score = -1;
      for (
        let y = Math.max(3, center - Math.round(0.085 * h));
        y < Math.min(h - 5, center + Math.round(0.085 * h));
        y++
      ) {
        // Strong directional support: contiguous floor below and wall above the
        // transition. Occluded columns and mislabeled textures are skipped.
        let wall = 0,
          floor = 0;
        for (let k = 1; k <= 10; k++) {
          if (y - k >= 0 && types[(y - k) * w + x] === 1) wall++;
          if (y + k < h && types[(y + k) * w + x] === 2) floor++;
        }
        let q = wall + floor - 0.04 * Math.abs(y - center);
        if (wall >= 7 && floor >= 7 && q > score) {
          best = y;
          score = q;
        }
      }
      if (best >= 0) sample.push({ x: nx, y: best / h, seg });
    }
    let fits = [];
    for (let i = 0; i < top.length - 1; i++) {
      let a = top[i],
        b = top[i + 1],
        pts = sample.filter((p) => p.seg === i);
      if (
        pts.length < Math.max(8, ((b[0] - a[0]) * w) / 12) ||
        pts.at(-1).x - pts[0].x < (b[0] - a[0]) * 0.42
      ) {
        fits.push(null);
        continue;
      }
      let best = null;
      for (let j = 0; j < pts.length; j += 2)
        for (let k = j + 2; k < pts.length; k += 2) {
          let p = pts[j],
            q = pts[k];
          if (q.x - p.x < 0.12) continue;
          let m = (q.y - p.y) / (q.x - p.x),
            c = p.y - m * p.x;
          if (Math.abs(m) > 0.95) continue;
          let inliers = pts.filter(
            (v) => Math.abs(v.y - (m * v.x + c)) < 0.013,
          );
          if (!best || inliers.length > best.n)
            best = { m, c, n: inliers.length };
        }
      if (!best || best.n < pts.length * 0.65) {
        fits.push(null);
        continue;
      }
      let ya = best.m * a[0] + best.c,
        yb = best.m * b[0] + best.c;
      if (Math.abs(ya - a[1]) > 0.055 || Math.abs(yb - b[1]) > 0.055) {
        fits.push(null);
        continue;
      }
      fits.push([ya, yb]);
    }
    if (!fits.some(Boolean)) return null;
    for (let j = 0; j < result.length; j++) {
      let vals = [];
      if (fits[j - 1]) vals.push(fits[j - 1][1]);
      if (fits[j]) vals.push(fits[j][0]);
      if (vals.length)
        result[j][1] = clamp(vals.reduce((a, b) => a + b, 0) / vals.length);
    }
    return {
      previous: top,
      adjusted: result,
      matched: fits.filter(Boolean).length,
    };
  }
  function depthExpand(depth, w, h, guard, boxes, rgba) {
    const n = w * h;
    if (
        !depth ||
        depth.length !== n ||
        !guard ||
        guard.length !== n ||
        !rgba ||
        rgba.length < n * 4 ||
        !boxes?.length
    )
        return guard;
    const out = guard.slice(),
        samples = [];
    for (let i = 0; i < n; i += 32)
        if (Number.isFinite(depth[i])) samples.push(depth[i]);
    if (samples.length < 10) return out;
    samples.sort((a, b) => a - b);
    const range =
        samples[Math.floor(samples.length * 0.95)] -
        samples[Math.floor(samples.length * 0.05)];
    if (!Number.isFinite(range)) return out;
    const depthThreshold = range * 0.012,
        colorThreshold = 16;
    const validBoxes = boxes.filter(
        (o) => o?.box?.length === 4 && o.box.every(Number.isFinite),
    );
    if (!validBoxes.length) return out;
    let addedPixels = 0;
    for (let pass = 0; pass < 2; pass++) {
        const old = out.slice();
        for (let y = 1; y < h - 1; y++)
            for (let x = 1; x < w - 1; x++) {
                const i = y * w + x;
                if (old[i] > 127 || !Number.isFinite(depth[i])) continue;
                const nx = (x + 0.5) / w,
                    ny = (y + 0.5) / h;
                if (
                    !validBoxes.some(
                        (o) =>
                            nx >= o.box[0] - 2 / w &&
                            nx <= o.box[2] + 2 / w &&
                            ny >= o.box[1] - 2 / h &&
                            ny <= o.box[3] + 2 / h,
                    )
                )
                    continue;
                let support = 0;
                for (const j of [i - 1, i + 1, i - w, i + w]) {
                    if (old[j] <= 127 || !Number.isFinite(depth[j])) continue;
                    const k = i * 4,
                        z = j * 4;
                    const dc = Math.hypot(
                        rgba[k] - rgba[z],
                        rgba[k + 1] - rgba[z + 1],
                        rgba[k + 2] - rgba[z + 2],
                    );
                    if (
                        Math.abs(depth[i] - depth[j]) <= depthThreshold &&
                        dc <= colorThreshold
                    )
                        support++;
                }
                // Flat depth maps can still extend a seed by two colour-matched pixels.
                if (support >= (range === 0 ? 1 : 2)) {
                    out[i] = 255;
                    addedPixels++;
                }
            }
    }
    console.log(
        '[MASK DEPTH EXPAND] ' +
            JSON.stringify({
                depthRange: range,
                depthThreshold,
                colorThreshold,
                addedPixels,
            }),
    );
    return out;
  }
  function maskedLighting(original, alpha, w, h) {
    // Mask-weighted, robust illumination field: objects and their colors do not
    // pollute a tile plane. A separate soft specular term preserves bright glare.
    let step = Math.max(14, Math.round(Math.min(w, h) / 75)),
        gw = Math.ceil(w / step),
        gh = Math.ceil(h / step),
        sum = new Float32Array(gw * gh),
        mass = new Float32Array(gw * gh),
        hist = new Uint32Array(256),
        total = 0;
    const luminance = (i) =>
      0.2126 * original[i] +
      0.7152 * original[i + 1] +
      0.0722 * original[i + 2];
    for (let i = 0; i < w * h; i++) {
      if (alpha[4 * i + 3] < 220) continue;
      hist[Math.round(luminance(i * 4))]++;
      total++;
    }
    let lo = 0,
      mid = 128,
      hi = 255,
      c = 0;
    for (let k = 0; k < 256; k++) {
      c += hist[k];
      if (c < total * 0.08) lo = k;
      if (c < total * 0.5) mid = k;
      if (c >= total * 0.91) {
        hi = k;
        break;
      }
    }
    let base = Math.max(24, mid);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        let i = (y * w + x) * 4,
          a = alpha[i + 3] / 255;
        if (a < 0.1) continue;
        let j = ((y / step) | 0) * gw + ((x / step) | 0);
        sum[j] += clamp(luminance(i), lo, 255) * a;
        mass[j] += a;
      }
    let field = new Float32Array(gw * gh);
    for (let y = 0; y < gh; y++)
      for (let x = 0; x < gw; x++) {
        let a = 0,
          b = 0;
        for (let dy = -3; dy <= 3; dy++)
          for (let dx = -3; dx <= 3; dx++) {
            let u = x + dx,
              v = y + dy;
            if (u < 0 || v < 0 || u >= gw || v >= gh) continue;
            let k = v * gw + u,
              q = Math.exp(-(dx * dx + dy * dy) / 5);
            a += sum[k] * q;
            b += mass[k] * q;
          }
        field[y * gw + x] = b > 0 ? a / b : base;
      }
    return {
      at(x, y) {
        let fx = clamp(x / step - 0.5, 0, gw - 1),
          fy = clamp(y / step - 0.5, 0, gh - 1),
          ix = Math.floor(fx),
          iy = Math.floor(fy),
          jx = Math.min(ix + 1, gw - 1),
          jy = Math.min(iy + 1, gh - 1),
          tx = fx - ix,
          ty = fy - iy;
        let lum =
          (field[iy * gw + ix] * (1 - tx) + field[iy * gw + jx] * tx) *
            (1 - ty) +
          (field[jy * gw + ix] * (1 - tx) + field[jy * gw + jx] * tx) * ty;
        const ratio = lum / Math.max(24, base);

        return clamp(Math.pow(ratio, 0.85), 0.55, 1.2);
      },
      spec(i) {
          const l = luminance(i);

          const threshold = clamp(Math.max(base + 20, hi - 12), 150, 235);

          const highlight = clamp(
              (l - threshold) / Math.max(20, 255 - threshold),
              0,
              1,
          );

          return Math.pow(highlight, 1.4);
      },
    };
  }
  g.WSMask = {
    clamp,
    inside,
    encode,
    union,
    maskPoly,
    dilate,
    erode,
    close,
    components,
    fillInterior,
    boxOverlap,
    boxArea,
    colorGuard,
    rawMask,
    boxOf,
    semanticFloorFit,
    depthExpand,
    maskedLighting,
  };
})(globalThis);



