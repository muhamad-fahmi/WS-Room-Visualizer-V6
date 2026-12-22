import assert from "node:assert/strict";
import "../web/mask-engine.js";
const M = globalThis.WSMask,
  w = 160,
  h = 200,
  rgba = new Uint8ClampedArray(w * h * 4),
  rect = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ];
for (let y = 0; y < h; y++)
  for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    let c = [140, 122, 100];
    if (x >= 30 && x < 64 && y >= 80 && y < 126) c = [218, 215, 211];
    if (((x - 110) / 9) ** 2 + ((y - 25) / 5) ** 2 < 1) c = [255, 255, 255];
    rgba.set([...c, 255], i);
  }
const { guard } = M.colorGuard(rgba, w, h, [{ type: "wall", poly: rect }]);
let kept = 0,
  area = 0;
for (let y = 84; y < 122; y++)
  for (let x = 34; x < 60; x++) {
    area++;
    if (guard[y * w + x]) kept++;
  }
assert(kept / area > 0.95, "fixture should remain protected");
assert.equal(
  guard[25 * w + 110],
  0,
  "a compact highlight must remain editable",
);
for (const value of [1, 255])
  assert.deepEqual(
    [
      ...M.rawMask(
        {
          width: 2,
          height: 2,
          channels: 1,
          data: new Uint8Array([0, value, value, 0]),
        },
        2,
        2,
      ),
    ],
    [0, 255, 255, 0],
  );
const alpha = new Uint8ClampedArray(rgba.length);
for (let i = 0; i < w * h; i++) alpha[4 * i + 3] = guard[i] ? 0 : 255;
const light = M.maskedLighting(rgba, alpha, w, h);
assert(light.at(25, 100) > 0.9 && light.at(25, 100) < 1.1);
assert(light.spec((25 * w + 110) * 4) > 0.5);
const depth = new Uint8Array(w * h).fill(60),
  seed = new Uint8Array(w * h);
seed[100 * w + 50] = 255;
const expanded = M.depthExpand(
  depth,
  w,
  h,
  seed,
  [{ box: [0.25, 0.4, 0.4, 0.6] }],
  rgba,
);
assert(expanded[100 * w + 52]);
assert.equal(expanded[100 * w + 90], 0);
const types = new Uint8Array(w * h);
for (let y = 0; y < h; y++) types.fill(y < 125 ? 1 : 2, y * w, (y + 1) * w);
const geom = M.semanticFloorFit(types, w, h, [
  {
    type: "floor",
    poly: [
      [0, 0.61],
      [1, 0.61],
      [1, 1],
      [0, 1],
    ],
  },
]);
assert(geom && Math.abs(geom.adjusted[0][1] - 0.625) < 0.015);
console.log(
  "Passed: foreground guard, specular continuity, binary mask formats, masked lighting, depth edge locality, and semantic floor fit.",
);
