import assert from "node:assert/strict";
import "../web/mask-engine.js";
import "../web/fusion-engine.js";
import "../web/geometry-engine.js";
import "../web/detection.js";
const M = globalThis.WSMask,
  F = globalThis.WSFusion,
  G = globalThis.WSGeometry;
const w = 240,
  h = 320,
  shape = [
    [0.38, 0.33],
    [0.53, 0.35],
    [0.55, 0.48],
    [0.67, 0.59],
    [0.66, 0.73],
    [0.59, 0.8],
    [0.45, 0.75],
    [0.38, 0.64],
  ],
  truth = M.maskPoly(w, h, shape),
  coarse = M.dilate(truth, w, h, 8),
  other = M.maskPoly(w, h, [
    [0.05, 0.15],
    [0.12, 0.15],
    [0.12, 0.24],
    [0.05, 0.24],
  ]);
M.union(coarse, other);
let box = [0.38, 0.33, 0.67, 0.8],
  f = F.apply(coarse, [{ mask: truth, box }], w, h);
let fpBefore = 0,
  fpAfter = 0,
  miss = 0;
for (let i = 0; i < truth.length; i++) {
  if (coarse[i] && !truth[i] && !other[i]) fpBefore++;
  if (f.guard[i] && !truth[i] && !other[i]) fpAfter++;
  if (truth[i] && !f.guard[i]) miss++;
}
assert(f.stats.accepted === 1);
assert(fpAfter < fpBefore * 0.45, `background halo ${fpAfter}/${fpBefore}`);
assert(miss === 0);
assert(f.guard[65 * w + 20] === 255);
assert(f.stats.removedPixels > 0);
let cloud = coarse,
  scope = new Uint8Array(w * h).fill(255);
const joined = F.combine(null, cloud, scope, f.guard, f.authority, w, h);
for (let i = 0; i < joined.length; i++)
  if (f.authority[i]) assert.equal(joined[i], f.guard[i]);
console.log(
  "V6 contour replacement — synthetic halo pixels:",
  fpBefore,
  "→",
  fpAfter,
  "object leakage:",
  miss,
);
const O = [0.52, 0.6],
  L = [0, 0.95],
  R = [1, 0.82],
  T = [0.51, 0],
  surfaces = [
    { type: "floor", poly: [L, O, R, [1, 1], [0, 1]], meters: [3, 3] },
    { type: "wall", poly: [[0, 0], T, O, L], meters: [2.6, 2.7] },
    { type: "wall", poly: [T, [1, 0], R, O], meters: [2.6, 2.7] },
  ];
let g = G.calibrate(surfaces, []);
assert(g.applied);
const [floor, left, right] = surfaces;
assert.deepEqual(left.quad[1], right.quad[0]);
assert.deepEqual(left.quad[2], right.quad[3]);
assert.deepEqual(floor.quad[0], O);
assert.deepEqual(floor.quad[1], right.quad[2]);
assert.deepEqual(floor.quad[3], left.quad[3]);
assert.equal(left.meters[1], right.meters[1]);
function forward(quad, u, v) {
  let [a, b, c, d] = quad,
    dx1 = b[0] - c[0],
    dx2 = d[0] - c[0],
    dx3 = a[0] - b[0] + c[0] - d[0],
    dy1 = b[1] - c[1],
    dy2 = d[1] - c[1],
    dy3 = a[1] - b[1] + c[1] - d[1],
    den = dx1 * dy2 - dx2 * dy1;
  const k = (dx3 * dy2 - dx2 * dy3) / den,
    j = (dx1 * dy3 - dx3 * dy1) / den;
  return [
    (a[0] + (b[0] - a[0] + k * b[0]) * u + (d[0] - a[0] + j * d[0]) * v) /
      (1 + k * u + j * v),
    (a[1] + (b[1] - a[1] + k * b[1]) * u + (d[1] - a[1] + j * d[1]) * v) /
      (1 + k * u + j * v),
  ];
}
let err = 0;
for (let t = 0; t <= 1; t += 0.05) {
  const a = forward(left.quad, 1, t),
    b = forward(right.quad, 0, t);
  err = Math.max(err, Math.hypot(a[0] - b[0], a[1] - b[1]));
  const c = forward(floor.quad, t, 0),
    d = forward(right.quad, t, 1);
  err = Math.max(err, Math.hypot(c[0] - d[0], c[1] - d[1]));
}
assert(err < 1e-8);
console.log("V6 shared projective seams, wall / floor:", err);
const localPlanes = {
  surfaces: [
    {
      id: "wall",
      type: "wall",
      poly: [
        [0, 0],
        [1, 0],
        [1, 0.62],
        [0, 0.62],
      ],
      quad: [
        [0, 0],
        [1, 0],
        [1, 0.62],
        [0, 0.62],
      ],
      holes: [],
      raster: { w: 2, h: 2, data: "/////w==" },
    },
    {
      id: "floor",
      type: "floor",
      poly: [
        [0, 0.62],
        [1, 0.62],
        [1, 1],
        [0, 1],
      ],
      quad: [
        [0, 0.62],
        [1, 0.62],
        [1, 1],
        [0, 1],
      ],
      holes: [],
    },
  ],
};
const cloudPlanes = {
  surfaces: [
    {
      type: "wall",
      poly: [
        [0, 0],
        [1, 0],
        [1, 0.61],
        [0, 0.61],
      ],
      quad: [
        [0, 0],
        [1, 0],
        [1, 0.61],
        [0, 0.61],
      ],
      seed: [0.5, 0.3],
      meters: [3, 2.5],
    },
    {
      type: "countertop",
      poly: [
        [0.28, 0.47],
        [0.73, 0.47],
        [0.73, 0.59],
        [0.28, 0.59],
      ],
      quad: [
        [0.28, 0.47],
        [0.73, 0.47],
        [0.73, 0.59],
        [0.28, 0.59],
      ],
      seed: [0.5, 0.53],
      meters: [1.8, 0.6],
    },
  ],
};
const merged = globalThis.WSDetection.mergeCloudSurfaces(
  localPlanes,
  cloudPlanes,
);
assert.equal(merged.accepted.length, 2);
assert.equal(merged.surfaces.length, 3);
assert(merged.surfaces.some((s) => s.type === "countertop"));
assert.equal(merged.surfaces.find((s) => s.id === "wall").raster, null);
assert.equal(merged.surfaces.find((s) => s.id === "floor").poly[0][1], 0.62);
console.log(
  "V6 cloud semantic merge: corroborated wall plus independently selectable countertop.",
);
