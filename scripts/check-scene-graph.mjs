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
