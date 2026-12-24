import assert from "node:assert/strict";
import "../web/geometry-engine.js";
const surfaces = [
  {
    type: "floor",
    poly: [
      [0, 0.7],
      [0.32, 0.6],
      [0.66, 0.62],
      [1, 0.72],
      [1, 1],
      [0, 1],
    ],
  },
  {
    type: "wall",
    poly: [
      [0, 0],
      [0.32, 0],
      [0.32, 0.6],
      [0, 0.7],
    ],
  },
  {
    type: "wall",
    poly: [
      [0.32, 0],
      [0.66, 0],
      [0.66, 0.62],
      [0.32, 0.6],
    ],
  },
  {
    type: "wall",
    poly: [
      [0.66, 0],
      [1, 0],
      [1, 0.72],
      [0.66, 0.62],
    ],
  },
];
const graph = globalThis.WSGeometry.sceneGraph(surfaces, [
  [0.32, 0, 0.32, 0.6],
  [0.66, 0, 0.66, 0.62],
]);
assert.equal(graph.planes.length, 4);
assert(graph.adjacency.length >= 3);
console.log(
  "V7 scene graph: arbitrary planes retain shared architectural boundaries.",
);
const w = 120,
  h = 90,
  depth = new Float32Array(w * h),
  singleWall = [
    {
      id: "wall",
      name: "Dinding utama",
      type: "wall",
      poly: [
        [0, 0],
        [1, 0],
        [1, 0.7],
        [0, 0.7],
      ],
      quad: [
        [0, 0],
        [1, 0],
        [1, 0.7],
        [0, 0.7],
      ],
    },
  ];
for (let y = 0; y < h; y++)
  for (let x = 0; x < w; x++)
    depth[y * w + x] = x < w / 2 ? x * 0.002 : 0.42 + (x - w / 2) * 0.0003;
const faces = globalThis.WSGeometry.splitWalls(singleWall, depth, w, h, [
  [0.5, 0, 0.5, 0.7],
]);
assert(faces.applied);
assert.equal(faces.surfaces.length, 2);
assert.equal(faces.surfaces[0].confidence, "depth-and-line");
console.log(
  "V7 depth-normal wall split: two faces require depth and a vertical architectural line.",
);
const threeFaceDepth = new Float32Array(w * h);
for (let y = 0; y < h; y++)
  for (let x = 0; x < w; x++)
    threeFaceDepth[y * w + x] =
      x < w / 3 ? x * 0.002 : x < (w * 2) / 3 ? 0.42 + (x - w / 3) * 0.0003 : 0.08 + (x - (w * 2) / 3) * 0.002;
const threeFaces = globalThis.WSGeometry.splitWalls(singleWall, threeFaceDepth, w, h, [
  [1 / 3, 0, 1 / 3, 0.7],
  [2 / 3, 0, 2 / 3, 0.7],
]);
assert(threeFaces.applied);
assert.equal(threeFaces.surfaces.length, 3);
console.log(
  "V7 wall split: a corroborating second architectural boundary produces three grouped wall faces.",
);

const dw = 200, dh = 160, pixels = new Uint8Array(dw * dh * 4), mask = new Uint8Array(dw * dh);
for (let y = 0; y < dh; y++)
  for (let x = 0; x < dw; x++) {
    const i = y * dw + x;
    if (y >= 30 && y < 130) mask[i] = 255;
    const c = x < 50 ? 100 : x < 135 ? 160 : 210;
    pixels.set([c, c, c, 255], i * 4);
  }
const edges = globalThis.WSGeometry.wallEdgeCandidates(pixels, mask, dw, dh);
assert.equal(edges.length, 2);
assert(Math.abs(edges[0] - 50) < 5 && Math.abs(edges[1] - 135) < 5);
const wallRaster = { w: dw, h: dh, data: Buffer.from(mask).toString('base64') };
const split = globalThis.WSGeometry.splitWalls([{ ...singleWall[0], raster: wallRaster }], null, dw, dh, [], edges);
assert.equal(split.surfaces.length, 3);
for (let i = 0; i < split.surfaces.length - 1; i++) {
  assert.deepEqual(split.surfaces[i].quad[1], split.surfaces[i + 1].quad[0]);
  assert.deepEqual(split.surfaces[i].quad[2], split.surfaces[i + 1].quad[3]);
}
const parts = split.surfaces.map((s) => Buffer.from(s.raster.data, 'base64'));
for (let i = 0; i < mask.length; i++)
  assert.equal(parts.reduce((sum, part) => sum + (part[i] ? 1 : 0), 0), mask[i] ? 1 : 0);
const flat = new Uint8Array(pixels.length).fill(150);
assert.deepEqual(globalThis.WSGeometry.wallEdgeCandidates(flat, mask, dw, dh), []);
const fixtureOnly = new Uint8Array(flat);
for (let y = 95; y < 120; y++)
  for (let x = 80; x < 110; x++)
    fixtureOnly.fill(40, (y * dw + x) * 4, (y * dw + x) * 4 + 3);
assert.deepEqual(globalThis.WSGeometry.wallEdgeCandidates(fixtureOnly, mask, dw, dh), []);
console.log('Wall faces use distinct masks; a flat wall is not split.');

const ceilingFaces = [
  { quad: [[0, .20], [.13, .26], [.13, .68], [0, .73]], meters: [3.2, 2.6] },
  { quad: [[.13, .26], [.42, .39], [.42, .64], [.13, .68]], meters: [3.2, 2.6] },
  { quad: [[.42, .39], [.48, .40], [.48, .63], [.42, .64]], meters: [3.2, 2.6] },
];
assert(globalThis.WSGeometry.calibrateCeilingPerspective(ceilingFaces, 600, 900));
assert(ceilingFaces[1].quad[3][1] > .68, 'floor edge must converge towards ceiling direction');
assert.deepEqual(ceilingFaces[0].quad[2], ceilingFaces[1].quad[3]);
assert.deepEqual(ceilingFaces[1].quad[2], ceilingFaces[2].quad[3]);
assert(ceilingFaces[0].meters[0] < ceilingFaces[1].meters[0]);
const front = [{ quad: [[0,.2],[1,.2],[1,.8],[0,.8]] }];
assert.equal(globalThis.WSGeometry.calibrateCeilingPerspective(front, 600, 900), false);
console.log('Ceiling direction sets the wall vanishing point and keeps face seams aligned.');
