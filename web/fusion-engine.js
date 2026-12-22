// A trustworthy instance silhouette is a *replacement* in its validated ROI.
// Do not OR it with the exact false positive it is meant to correct.
(function (g) {
  const M = g.WSMask;
  function apply(base, instances, w, h) {
    const out = base.slice(),
      authority = new Uint8Array(w * h),
      exact = new Uint8Array(w * h);
    let accepted = 0,
      removed = 0,
      added = 0;
    for (const o of instances) {
      if (!o.mask || o.mask.length !== w * h || !o.box || o.box.length !== 4)
        continue;
      const [a, b, c, d] = o.box,
        dx = Math.max(2 / w, (c - a) * 0.055),
        dy = Math.max(2 / h, (d - b) * 0.055);
      let x0 = Math.max(0, Math.floor((a - dx) * w)),
        x1 = Math.min(w, Math.ceil((c + dx) * w)),
        y0 = Math.max(0, Math.floor((b - dy) * h)),
        y1 = Math.min(h, Math.ceil((d + dy) * h));
      let n = 0,
        inside = 0;
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++)
          if (o.mask[y * w + x] > 127) {
            n++;
            if (x >= x0 && x < x1 && y >= y0 && y < y1) inside++;
          }
      let area = Math.max(1, (c - a) * w * (d - b) * h);
      if (n < Math.max(8, area * 0.055) || n > area * 1.35 || inside / n < 0.87)
        continue;
      accepted++;
      for (let y = y0; y < y1; y++) authority.fill(255, y * w + x0, y * w + x1);
      M.union(exact, o.mask);
    }
    // A separate CV component may be an undetected small accessory inside
    // the larger object's box. Retain it if it does not touch a known contour.
    const near = M.dilate(
      exact,
      w,
      h,
      Math.max(1, Math.round(Math.min(w, h) * 0.006)),
    );
    for (const c of M.components(base, w, h)) {
      if (!c.indices.some((i) => near[i]))
        for (const i of c.indices) authority[i] = 0;
    }
    for (let i = 0; i < out.length; i++) {
      let v = authority[i] ? exact[i] : Math.max(out[i], exact[i]);
      if (base[i] > 127 && v < 128) removed++;
      if (base[i] < 128 && v > 127) added++;
      out[i] = v;
    }
    return {
      guard: out,
      authority,
      exact,
      stats: { accepted, removedPixels: removed, addedPixels: added },
    };
  }
  function combine(base, cloud, scope, local, localScope, w, h) {
    let get = (a, i) => a?.[i] || 0,
      out = new Uint8Array(w * h);
    for (let i = 0; i < out.length; i++) {
      let v = Math.max(get(base, i), get(local, i));
      if (get(scope, i)) v = get(cloud, i);
      else v = Math.max(v, get(cloud, i));
      // Final high-resolution mask wins for confirmed local instances; cloud can
      // still add missed objects outside that region.
      if (get(localScope, i)) v = get(local, i);
      out[i] = v;
    }
    return out;
  }
  g.WSFusion = { apply, combine };
})(globalThis);
