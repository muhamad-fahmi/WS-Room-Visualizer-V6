// Shared projective room coordinate system. Geometry is independent of mask.
(function (g) {
  "use strict";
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
    project = (p) => (p[2] > 1e-5 ? p.slice(0, 2).map((v) => v / p[2]) : null);
  function hough(im) {
    const { w, h, gx, gy } = im,
      N = 90,
      R = 2 * Math.ceil(Math.hypot(w, h)) + 1,
      mid = (R - 1) / 2,
      acc = new Float32Array(N * R),
      cs = Array.from({ length: N }, (_, i) => Math.cos((i * Math.PI) / N)),
      sn = cs.map((_, i) => Math.sin((i * Math.PI) / N));
    for (let y = 2; y < h - 2; y++)
      for (let x = 2; x < w - 2; x++) {
        let i = y * w + x,
          m = Math.hypot(gx[i], gy[i]);
        if (m < 17) continue;
        let a =
          (Math.round((Math.atan2(gy[i], gx[i]) * N) / Math.PI) + N * 2) % N;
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
        if (Math.abs(gx[i] * c + gy[i] * s) > 13) pts.push([x / w, y / h, t]);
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
            Math.abs(u.L[0] * v.p[0] + u.L[1] * v.p[1] + u.L[2]) / norm(u.L),
          angle =
            dist / Math.max(0.1, Math.hypot(v.p[0] - u.a[0], v.p[1] - u.a[1]));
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
          p[0] < ((c[0] - a[0]) * (p[1] - a[1])) / (c[1] - a[1]) + a[0]
        )
          b = !b;
      }
      return b;
    },
  ) {
    let floor = surfaces.find((s) => s.type === "floor"),
      walls = surfaces.filter((s) => s.type === "wall");
    if (!floor || walls.length !== 2 || floor.poly.length !== 5)
      return { applied: false };
    const [l, corner, r] = floor.poly,
      left = walls.find((s) => s.poly.some((p) => Math.abs(p[0]) < 0.001)),
      right = walls.find((s) => s !== left);
    if (
      !left ||
      !right ||
      corner[0] < 0.12 ||
      corner[0] > 0.88 ||
      corner[1] >= Math.min(l[1], r[1]) - 0.02
    )
      return { applied: false };
    let top = left.poly.find((p) => p[1] < 0.04 && p[0] > 0.08 && p[0] < 0.95);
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
        ((p[0] - corner[0]) * (horizon - corner[1])) / (p[1] - corner[1]),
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
    if ([a, b, c, t, lt, rt].some((p) => !p || p.some((v) => Math.abs(v) > 12)))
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
            (e) => (e.a === a && e.b === b) || (e.a === b && e.b === a),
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
          horizon == null ? "unknown" : horizon > 0 ? "tilt-up" : "tilt-down",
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
  function verticalSupport(segments, x) {
    return segments.some((s) => {
      let dx = Math.abs(s[2] - s[0]),
        dy = Math.abs(s[3] - s[1]),
        mid = (s[0] + s[2]) * 0.5;
      return dy > dx * 2.5 && dy > 0.12 && Math.abs(mid - x) < 0.035;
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
  function splitWalls(surfaces, depth, w, h, segments = []) {
    if (!depth || depth.length !== w * h) return { applied: false, surfaces };
    const normals = normalField(depth, w, h),
      next = [];
    let split = 0;
    for (const wall of surfaces.filter((s) => s.type === "wall")) {
      const values = new Float32Array(w),
        count = new Uint16Array(w);
      for (let y = 2; y < h - 2; y += 2)
        for (let x = 2; x < w - 2; x += 2)
          if (contains([x / w, y / h], wall.poly)) {
            values[x] += normals[(y * w + x) * 3];
            count[x]++;
          }
      for (let x = 0; x < w; x++)
        values[x] = count[x] ? values[x] / count[x] : NaN;
      let fill = 0;
      for (let x = 0; x < w; x++) {
        if (Number.isFinite(values[x])) fill = values[x];
        else values[x] = fill;
      }
      for (let x = w - 1; x >= 0; x--)
        if (!count[x]) values[x] = x < w - 1 ? values[x + 1] : values[x];
      const avg = smooth(values),
        cuts = [];
      let strongest = { x: 0, jump: 0 };
      for (let x = Math.round(w * 0.1); x < Math.round(w * 0.9); x++) {
        let jump = Math.abs(avg[x + 2] - avg[x - 2]);
        if (
          jump > 0.025 &&
          verticalSupport(segments, x / w) &&
          jump > strongest.jump
        )
          strongest = { x, jump };
      }
      if (strongest.jump) cuts.push(strongest.x / w);
      if (!cuts.length) {
        next.push(wall);
        continue;
      }
      let parts = [wall.poly];
      for (const cut of cuts) {
        let replaced = [];
        for (const p of parts) {
          let a = clipX(p, cut, true),
            b = clipX(p, cut, false);
          if (a.length >= 3 && b.length >= 3) {
            replaced.push(a, b);
          } else replaced.push(p);
        }
        parts = replaced;
      }
      if (parts.length < 2 || parts.some((p) => p.length !== 4)) {
        next.push(wall);
        continue;
      }
      split++;
      parts.forEach((poly, i) =>
        next.push({
          ...wall,
          id: (wall.id || "wall") + "-face-" + (i + 1),
          name: "Dinding " + (i + 1),
          poly,
          quad: poly.map((p) => p.slice()),
          confidence: "depth-and-line",
        }),
      );
    }
    if (!split) return { applied: false, surfaces, normals };
    let others = surfaces.filter((s) => s.type !== "wall");
    return {
      applied: true,
      surfaces: [...next, ...others],
      normals,
      splitWalls: split,
    };
  }
  g.WSGeometry = {
    calibrate,
    hough,
    fitAxisVP,
    sceneGraph,
    normalField,
    splitWalls,
  };
})(globalThis);
