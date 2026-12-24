/* WS local surface proposals: geometric CV, not semantic AI. */
(function () {
  "use strict";
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  function inside(p, polygon) {
    let yes = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      const [x, y] = polygon[i],
        [a, b] = polygon[j];
      if (y > p[1] !== b > p[1] && p[0] < ((a - x) * (p[1] - y)) / (b - y) + x)
        yes = !yes;
    }
    return yes;
  }
  function area(p) {
    return Math.abs(
      p.reduce(
        (z, v, i) =>
          z + v[0] * p[(i + 1) % p.length][1] - v[1] * p[(i + 1) % p.length][0],
        0,
      ) / 2,
    );
  }
  function centroid(p) {
    return [
      p.reduce((z, v) => z + v[0], 0) / p.length,
      p.reduce((z, v) => z + v[1], 0) / p.length,
    ];
  }
  function bestSeed(poly, holes, type) {
    let c = centroid(poly),
      best = c,
      score = -1e9;
    for (let y = 0.06; y < 0.98; y += 0.035)
      for (let x = 0.035; x < 0.98; x += 0.035)
        if (inside([x, y], poly) && !holes.some((h) => inside([x, y], h))) {
          let d = 99;
          for (let i = 0; i < poly.length; i++) {
            let a = poly[i],
              b = poly[(i + 1) % poly.length],
              vx = b[0] - a[0],
              vy = b[1] - a[1],
              k = clamp(
                ((x - a[0]) * vx + (y - a[1]) * vy) / (vx * vx + vy * vy || 1),
                0,
                1,
              );
            d = Math.min(d, Math.hypot(x - a[0] - k * vx, y - a[1] - k * vy));
          }
          let z =
            d -
            Math.hypot(x - c[0], y - c[1]) * 0.12 +
            (type === "floor" ? y * 0.85 : 0);
          if (z > score) {
            best = [x, y];
            score = z;
          }
        }
    return best;
  }
  function gradientImage(canvas) {
    const width = Math.min(256, canvas.width),
      height = Math.max(50, Math.round((canvas.height * width) / canvas.width));
    const c = document.createElement("canvas");
    c.width = width;
    c.height = Math.min(360, height);
    const h = c.height,
      w = c.width,
      cx = c.getContext("2d", { willReadFrequently: true });
    cx.drawImage(canvas, 0, 0, w, h);
    const rgba = cx.getImageData(0, 0, w, h).data,
      l = new Float32Array(w * h),
      gx = new Float32Array(w * h),
      gy = new Float32Array(w * h);
    for (let i = 0; i < l.length; i++)
      l[i] =
        rgba[i * 4] * 0.299 + rgba[i * 4 + 1] * 0.587 + rgba[i * 4 + 2] * 0.114;
    for (let y = 1; y < h - 1; y++)
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        gx[i] =
          (l[i + 1 - w] +
            2 * l[i + 1] +
            l[i + 1 + w] -
            l[i - 1 - w] -
            2 * l[i - 1] -
            l[i - 1 + w]) /
          4;
        gy[i] =
          (l[i + w - 1] +
            2 * l[i + w] +
            l[i + w + 1] -
            l[i - w - 1] -
            2 * l[i - w] -
            l[i - w + 1]) /
          4;
      }
    return { w, h, l, gx, gy, rgba };
  }
  function sample(g, x, y, axis) {
    const ix = clamp(Math.round(x * (g.w - 1)), 1, g.w - 2),
      iy = clamp(Math.round(y * (g.h - 1)), 1, g.h - 2);
    let best = 0;
    for (let k = -1; k <= 1; k++) {
      let j = (iy + (axis === "y" ? k : 0)) * g.w + ix + (axis === "x" ? k : 0);
      best = Math.max(best, Math.abs(axis === "x" ? g.gx[j] : g.gy[j]));
    }
    return best;
  }
  function lineScore(g, x0, y0, x1, y1, axis) {
    let sum = 0,
      support = 0,
      groups = 0,
      run = 0,
      n = 42;
    for (let i = 0; i < n; i++) {
      let t = (i + 0.5) / n,
        x = x0 + (x1 - x0) * t,
        y = y0 + (y1 - y0) * t;
      let v = sample(g, x, y, axis);
      sum += Math.min(v, 48);
      if (v > 12) {
        support++;
        run++;
        if (run === 3) groups++;
      } else run = 0;
    }
    return sum / n + (support / n) * 19 + Math.min(groups, 5) * 0.6;
  }
  function wallCorner(g) {
    let best = { x: 0.5, bottomX: 0.5, score: 0 };
    for (let x = 0.07; x <= 0.93; x += 0.018)
      for (let slope = -0.055; slope <= 0.055; slope += 0.0275) {
        let b = x + slope,
          score = lineScore(g, x, 0.01, b, 0.62, "x");
        // Reward visually sustained vertical joins, as opposed to an edge of a small object.
        let upper = lineScore(g, x, 0.015, x + slope * 0.32, 0.23, "x");
        score = 0.65 * score + 0.35 * upper;
        if (score > best.score) best = { x, bottomX: b, score };
      }
    return best;
  }
  function boundary(g, x0, x1, anchor = null) {
    let best = { a: 0.65, b: 0.65, score: -1 };
    let start = x0 === 0 ? 0.025 : x0,
      end = x1 === 1 ? 0.975 : x1;
    for (let a = 0.43; a <= 0.91; a += 0.024)
      for (let b = 0.43; b <= 0.93; b += 0.024) {
        if (
          Math.abs(b - a) > 0.32 ||
          (anchor && Math.abs((anchor.side === "a" ? a : b) - anchor.y) > 0.07)
        )
          continue;
        let score =
          lineScore(g, start, a, end, b, "y") +
          34 * ((a + b) / 2 - 0.56) -
          6 * Math.abs(b - a);
        if (score > best.score) best = { a, b, score };
      }
    return best;
  }
  // Fit the floor/wall junction as a coupled V rather than treating independent
  // strong furniture edges as wall boundaries. Either side may be partly occluded.
  function roomJunction(g) {
    let best = { score: -1 };
    const portrait = g.h > g.w * 1.1;
    const tryFit = (x, m, step) => {
      let l = { score: -1 },
        r = { score: -1 };
      for (let y = Math.max(0.55, m + 0.035); y <= 0.98; y += step) {
        if (y - m > 0.35) break;
        let a = lineScore(g, 0.025, y, x, m, "y"),
          b = lineScore(g, x, m, 0.975, y, "y");
        if (a > l.score) l = { score: a, y };
        if (b > r.score) r = { score: b, y };
      }
      // Directional support can be strong on only one side due to occlusion.
      let top = { score: -1 };
      for (let dx = -0.065; dx <= 0.085; dx += 0.025) {
        let a = clamp(x + dx, 0.1, 0.9),
          v = lineScore(g, a, 0.025, x, m * 0.87, "x"),
          upper = lineScore(g, a, 0.025, a + (x - a) * 0.35, m * 0.35, "x");
        let score = 0.35 * v + 0.65 * upper - 70 * Math.abs(dx);
        if (score > top.score) top = { score, x: a };
      }
      let high = Math.max(l.score, r.score),
        low = Math.min(l.score, r.score);
      let score =
        high * 0.52 +
        low * 0.34 +
        top.score * 0.24 -
        (portrait ? 58 : 10) * Math.abs(x - 0.5);
      if (score > best.score)
        best = {
          score,
          x,
          m,
          left: l.y,
          right: r.y,
          leftScore: l.score,
          rightScore: r.score,
          topX: top.x,
          vertical: top.score,
        };
    };
    for (let x = 0.18; x <= 0.83; x += 0.025)
      for (let m = 0.49; m <= 0.85; m += 0.02) tryFit(x, m, 0.019);
    const coarse = best;
    for (let x = coarse.x - 0.035; x <= coarse.x + 0.036; x += 0.009)
      for (let m = coarse.m - 0.03; m <= coarse.m + 0.031; m += 0.009)
        tryFit(x, m, 0.012);
    return best;
  }
  function encode(data) {
    let s = "";
    for (let i = 0; i < data.length; i += 8192)
      s += String.fromCharCode(...data.subarray(i, i + 8192));
    return btoa(s);
  }
  function auto(canvas) {
    let g = gradientImage(canvas),
      vertical = wallCorner(g),
      full = boundary(g, 0, 1),
      surfaces = [],
      category = "Custom room";
    let split = false,
      seam = 0.5,
      slope = 0,
      left = full.a,
      right = full.b,
      meet = (left + right) / 2,
      xAt = (y) => seam + (slope * y) / Math.max(0.01, meet);
    const joint = roomJunction(g);
    // Only accept the two-plane hypothesis with sustained evidence for both
    // converging floor edges and at least one visible vertical architectural edge.
    if (
      joint.score > 32 &&
      joint.leftScore > 19 &&
      joint.rightScore > 19 &&
      joint.vertical > 12 &&
      joint.m < Math.min(joint.left, joint.right) - 0.035
    ) {
      split = true;
      seam = joint.topX;
      slope = joint.x - joint.topX;
      meet = joint.m;
      left = joint.left;
      right = joint.right;
    } else if (vertical.score > 27 && vertical.x > 0.07 && vertical.x < 0.93) {
      const x = clamp(vertical.x, 0.07, 0.93),
        l = boundary(g, 0, x),
        r = boundary(g, x, 1, { side: "a", y: l.b });
      if (
        l.score > 20 &&
        r.score > 20 &&
        Math.abs(l.b - r.a) < 0.09 &&
        l.a > l.b + 0.03 &&
        r.b > r.a + 0.03
      ) {
        split = true;
        seam = x;
        slope = vertical.bottomX - vertical.x;
        meet = (l.b + r.a) / 2;
        left = l.a;
        right = r.b;
      }
    }
    let emit = (name, type, poly, quad, meters) => {
      const holes = [];
      let seed = bestSeed(poly, holes, type);
      surfaces.push({
        name,
        type,
        poly,
        quad,
        holes,
        meters,
        seed,
        source: "local",
        confidence: "estimate",
        layout: "straight",
        raster: null,
      });
    };
    // Use a trapezoidal projection extending beyond the clipped image, instead of stretching a polygon.
    let floorPoly = split
      ? [
          [0, left],
          [xAt(meet), meet],
          [1, right],
          [1, 1],
          [0, 1],
        ]
      : [
          [0, left],
          [1, right],
          [1, 1],
          [0, 1],
        ];
    let fy = clamp((left + right + meet) / 3, 0.4, 0.88);
    emit(
      "Lantai",
      "floor",
      floorPoly,
      [
        [0.15, fy],
        [0.85, fy],
        [1.5, 1],
        [-0.5, 1],
      ],
      [3.3, 2.8],
    );
    if (split) {
      let cx = xAt(meet);
      emit(
        "Dinding kiri",
        "wall",
        [
          [0, 0],
          [seam, 0],
          [cx, meet],
          [0, left],
        ],
        [
          [0, 0],
          [seam, 0],
          [cx, meet],
          [0, left],
        ],
        [2.6, 2.7],
      );
      emit(
        "Dinding kanan",
        "wall",
        [
          [seam, 0],
          [1, 0],
          [1, right],
          [cx, meet],
        ],
        [
          [seam, 0],
          [1, 0],
          [1, right],
          [cx, meet],
        ],
        [2.6, 2.7],
      );
    } else
      emit(
        "Dinding utama",
        "wall",
        [
          [0, 0],
          [1, 0],
          [1, right],
          [0, left],
        ],
        [
          [0, 0],
          [1, 0],
          [1, right],
          [0, left],
        ],
        [3.8, 2.7],
      );
    const geometry = WSGeometry.calibrate(
      surfaces,
      WSGeometry.hough(g),
      inside,
    );
    const cv = WSMask.colorGuard(g.rgba, g.w, g.h, surfaces);
    const r = WSRefine.refine(
      g.rgba,
      g.w,
      g.h,
      surfaces,
      cv.guard,
      cv.proposals,
    );
    const guard = {
      w: g.w,
      h: g.h,
      data: WSMask.encode(
        WSRefine.removeGlare(g.rgba, g.w, g.h, surfaces, r.guard, cv.proposals),
      ),
    };
    return {
      category,
      surfaces,
      objects: cv.proposals,
      guard,
      refinement: r.stats,
      geometry,
      source: "local",
      warning: "Estimasi geometri lokal; periksa batas dan objek.",
    };
  }
  function cleanPolygon(p, allowOutside = false) {
    if (!Array.isArray(p) || p.length < 3 || p.length > 120) return null;
    const result = p.map((v) =>
      Array.isArray(v) && v.length === 2 && v.every(Number.isFinite)
        ? [
            clamp(v[0], allowOutside ? -2 : 0, allowOutside ? 3 : 1),
            clamp(v[1], allowOutside ? -2 : 0, allowOutside ? 3 : 1),
          ]
        : null,
    );
    return result.every(Boolean) && area(result) > 0.0005 ? result : null;
  }
  function validate(response) {
    if (!response || !Array.isArray(response.surfaces)) return null;
    let used = {},
      surfaces = [],
      objects = [];
    for (let o of (Array.isArray(response.objects)
        ? response.objects
        : []
    ).slice(0, 24)) {
        if (!o || typeof o.label !== 'string') continue;
        let box =
            Array.isArray(o.box) &&
            o.box.length === 4 &&
            o.box.every(Number.isFinite)
                ? o.box.map((v) => clamp(v, 0, 1))
                : null;
        const poly = cleanPolygon(o.poly);
        if (!box && poly) {
            let xs = poly.map((p) => p[0]),
                ys = poly.map((p) => p[1]);
            box = [
                Math.min(...xs),
                Math.min(...ys),
                Math.max(...xs),
                Math.max(...ys),
            ];
        }
        if (
            !box ||
            box[2] - box[0] < 0.007 ||
            box[3] - box[1] < 0.007 ||
            (box[2] - box[0]) * (box[3] - box[1]) > 0.65
        )
            continue;
        // A coarse outline must lie close to its own box; otherwise downgrade it
        // to a bounding-box prompt rather than masking an arbitrary part of the room.
        let validPoly =
            poly &&
            poly.every(
                ([x, y]) =>
                    x >= box[0] - 0.04 &&
                    x <= box[2] + 0.04 &&
                    y >= box[1] - 0.04 &&
                    y <= box[3] + 0.04,
            ) &&
            area(poly) / (box[2] - box[0]) / (box[3] - box[1]) > 0.2
                ? poly
                : null;
        // A rectangle is a detection prompt, not a verified silhouette.
        const rectangular =
            validPoly &&
            validPoly.length === 4 &&
            validPoly.every(
                ([x, y]) =>
                    Math.min(Math.abs(x - box[0]), Math.abs(x - box[2])) <
                        0.002 &&
                    Math.min(Math.abs(y - box[1]), Math.abs(y - box[3])) <
                        0.002,
            );
        objects.push({
            label: o.label.slice(0, 35),
            box,
            poly: rectangular ? null : validPoly,
            maskKind: rectangular || !validPoly ? 'box' : 'coarse-polygon',
            confidence: clamp(Number(o.confidence) || 0.5, 0, 1),
        });
    }
    for (let s of response.surfaces.slice(0, 12)) {
      if (
        !s ||
        ![
          "floor",
          "wall",
          "cabinet",
          "countertop",
          "step",
          "riser",
          "elevation",
        ].includes(s.type)
      )
        continue;
      let poly = cleanPolygon(s.poly),
        quad = cleanPolygon(s.quad, true);
      if (!poly || !quad || quad.length !== 4 || area(poly) < 0.009) continue;
      let holes = (Array.isArray(s.holes) ? s.holes : [])
        .slice(0, 25)
        .map((p) => cleanPolygon(p))
        .filter(Boolean);
      let suffix = (used[s.type] = (used[s.type] || 0) + 1),
        names = {
          floor: "Lantai",
          wall: "Dinding",
          cabinet: "Kabinet",
          countertop: "Countertop",
          step: "Anak tangga",
          riser: "Riser",
          elevation: "Fasad",
        };
      let seed =
        Array.isArray(s.seed) &&
        s.seed.length === 2 &&
        s.seed.every(Number.isFinite) &&
        inside(s.seed, poly) &&
        !holes.some((h) => inside(s.seed, h))
          ? s.seed
          : bestSeed(poly, holes, s.type);
      surfaces.push({
        name: names[s.type] + (s.type === "wall" ? " " + suffix : ""),
        type: s.type,
        poly,
        quad,
        holes,
        seed,
        meters: [
          clamp(Number(s.meters?.[0]) || 3.2, 0.25, 10),
          clamp(Number(s.meters?.[1]) || 2.5, 0.25, 10),
        ],
        layout: ["straight", "brick", "diagonal"].includes(s.layout)
          ? s.layout
          : "straight",
        rotation: [0, 90, 180, 270].includes(s.rotation) ? s.rotation : 0,
        confidence: clamp(Number(s.confidence) || 0.5, 0, 1),
        source: "cloudflare",
      });
    }
    return surfaces.length
      ? {
          category:
            typeof response.category === "string"
              ? response.category.slice(0, 45)
              : "Custom room",
          surfaces,
          objects,
          source: "cloudflare",
        }
      : null;
  }
  // Cloud vision is valuable for *semantic* planes which geometric CV cannot
  // name (notably a countertop).  It must not, however, replace a calibrated
  // room just because a language model returned a plausible polygon.  This
  // merge accepts a cloud plane only when it corroborates an existing plane or
  // adds a missing, compact semantic surface.  Existing wall/floor geometry is
  // therefore the stable coordinate system for texture projection.
  function overlapScore(a, b) {
    let hit = 0,
      total = 0;
    for (let y = 0.018; y < 1; y += 0.025)
      for (let x = 0.018; x < 1; x += 0.025) {
        let p = inside([x, y], a),
          q = inside([x, y], b);
        if (p || q) total++;
        if (p && q) hit++;
      }
    return hit / Math.max(1, total);
  }
  function planeArea(poly) {
    return Math.abs(area(poly));
  }
  function usableRaster(surface) {
    const r = surface.raster;
    if (!r) return null;
    try {
      const data = atob(r.data);
      if (!data.length || data.length !== r.w * r.h) return null;
      // A solid full-frame placeholder cannot separate a partial wall from the floor.
      if (planeArea(surface.poly) < 0.9 && /^\xff+$/.test(data)) return null;
      return r;
    } catch {
      return null;
    }
  }
  function mergeCloudSurfaces(local, cloud) {
    if (!local?.surfaces?.length || !cloud?.surfaces?.length)
      return {
        surfaces: local?.surfaces || [],
        accepted: [],
        rejected: cloud?.surfaces || [],
      };
    const surfaces = local.surfaces.map((s) => ({
      ...s,
      raster: usableRaster(s),
      holes: (s.holes || []).map((h) => h.map((p) => p.slice())),
    }));
    const accepted = [],
      rejected = [];
    for (const candidate of cloud.surfaces) {
      const same = surfaces.filter((s) => s.type === candidate.type);
      let best = null,
        bestScore = 0;
      for (const existing of same) {
        const score = overlapScore(existing.poly, candidate.poly);
        if (score > bestScore) {
          bestScore = score;
          best = existing;
        }
      }
      // Replacing a CV plane needs strong agreement. This retains its perspective
      // but lets the cloud improve a genuinely matching boundary.
      if (best && bestScore >= 0.7) {
          // Preserve calibrated geometry and raster ownership.
          // Cloud agreement is metadata, not permission to replace a mask.
          best.source = 'hybrid';
          best.confidence = 'corroborated';
          accepted.push({
              type: candidate.type,
              mode: 'corroborated',
              score: bestScore,
          });
          continue;
      }
      // A new wall/floor without local support is too risky. Semantic furnishing
      // planes are allowed only when they are compact and do not swallow most of
      // an existing floor/wall plane; foreground masks still clip them later.
      const semantic = [
          "countertop",
          "cabinet",
          "step",
          "riser",
          "elevation",
        ].includes(candidate.type),
        a = planeArea(candidate.poly);
      let intrusion = 0;
      for (const existing of surfaces.filter(
        (s) => s.type === "wall" || s.type === "floor",
      ))
        intrusion = Math.max(
          intrusion,
          overlapScore(existing.poly, candidate.poly),
        );
      if (
          semantic &&
          !surfaces.some((s) => s.raster) &&
          !same.length &&
          a >= 0.006 &&
          a <= 0.38 &&
          intrusion >= 0.04 &&
          intrusion <= 0.72
      ) {
          surfaces.push({
              ...candidate,
              source: 'cloudflare-semantic',
              confidence: 'cloud-assisted',
          });
          accepted.push({
              type: candidate.type,
              mode: 'added',
              score: intrusion,
          });
          continue;
      }
      rejected.push(candidate);
    }
    return { surfaces, accepted, rejected };
  }
  globalThis.WSDetection = {
    auto,
    inside,
    area,
    centroid,
    bestSeed,
    validate,
    mergeCloudSurfaces,
    encode,
  };
})();



