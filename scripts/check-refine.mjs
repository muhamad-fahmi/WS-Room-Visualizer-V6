import assert from "node:assert/strict";
import "../web/mask-engine.js";
import "../web/refine-engine.js";
const M = globalThis.WSMask,
  R = globalThis.WSRefine,
  w = 120,
  h = 160,
  rgba = new Uint8Array(w * h * 4),
  wall = {
    type: "wall",
    poly: [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ],
  };
const truth = M.maskPoly(w, h, [
  [0.36, 0.35],
  [0.55, 0.35],
  [0.57, 0.49],
  [0.72, 0.57],
  [0.7, 0.76],
  [0.59, 0.81],
  [0.38, 0.7],
  [0.34, 0.57],
]);
let base = new Uint8Array(w * h),
  depth = new Uint8Array(w * h);
for (let y = 0; y < h; y++)
  for (let x = 0; x < w; x++) {
    let i = y * w + x,
      c = truth[i]
        ? y < h * 0.56
          ? [225, 220, 212]
          : [142, 120, 97]
        : [119 + ((x + y) % 9), 101 + ((x + y) % 9), 83 + ((x + y) % 9)];
    rgba.set([...c, 255], i * 4);
    depth[i] = Math.round(42 + x * 0.15 + y * 0.08 + (truth[i] ? 32 : 0));
    if (truth[i] && y < h * 0.57) base[i] = 255;
  }
const hint = {
  label: "toilet",
  source: "cloudflare",
  box: [0.33, 0.34, 0.74, 0.82],
  poly: [
    [0.36, 0.35],
    [0.55, 0.36],
    [0.56, 0.49],
    [0.72, 0.56],
    [0.71, 0.76],
    [0.59, 0.82],
    [0.39, 0.7],
    [0.34, 0.57],
  ],
};
const rr = R.refine(rgba, w, h, [wall], base, [hint], depth);
let count = 0,
  covered = 0,
  escaped = 0;
for (let i = 0; i < truth.length; i++) {
  if (truth[i]) {
    count++;
    if (rr.guard[i]) covered++;
  } else if (rr.guard[i]) escaped++;
}
assert(
  covered / count > 0.9,
  "object body should be protected by outline and depth",
);
assert(escaped < 0.05 * w * h, "foreground should not consume unrelated areas");
assert(rr.stats.cloudContours >= 1);
assert(rr.stats.addedPixels > 0);
const d = R.depthResidual(depth, w, h, [wall], base, [hint]);
assert(d.accepted === 1);
assert(d.residual[Math.floor(0.7 * h) * w + Math.floor(0.55 * w)] > 3);
const noHints = R.refine(rgba, w, h, [wall], base, [], depth);
assert.equal(noHints.stats.cloudContours, 0);
assert.equal(noHints.stats.addedPixels, 0);
console.log(
  "Passed: AI contour changes the final pixel mask; full fixture body, bounded spill, plane depth residual, and no fabricated AI contribution.",
);
const m = new Uint8Array([255, 0, 255, 0]),
  guide = new Uint8Array([
    230, 230, 230, 255, 30, 30, 30, 255, 230, 230, 230, 255, 30, 30, 30, 255,
  ]),
  p = new Uint8Array(16 * 4);
for (let y = 0; y < 4; y++)
  for (let x = 0; x < 4; x++)
    p.set(x < 2 ? [230, 230, 230, 255] : [30, 30, 30, 255], (y * 4 + x) * 4);
const u = R.guidedAlpha(m, 2, 2, p, 4, 4, guide);
assert(u[1] > 230);
assert(u[2] < 25);
console.log("Passed: guided alpha tracks original image edge.");
let glare = new Uint8Array(w * h),
  image = new Uint8Array(rgba);
for (let y = 12; y < 25; y++)
  for (let x = 85; x < 105; x++) {
    glare[y * w + x] = 255;
    image.set([251, 251, 251, 255], (y * w + x) * 4);
  }
const cleaned = R.removeGlare(image, w, h, [wall], glare, []);
assert.equal(cleaned[17 * w + 90], 0);
const preserved = R.removeGlare(image, w, h, [wall], glare, [
  { label: "lamp", source: "cloudflare", box: [0.7, 0.07, 0.88, 0.16] },
]);
assert.equal(preserved[17 * w + 90], 255);
console.log(
  "Passed: unsupported wall reflections excluded; recognized fixtures retained.",
);
