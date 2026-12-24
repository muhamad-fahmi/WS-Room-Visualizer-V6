import assert from "node:assert/strict";
await import("../web/geometry3d.js");
const { planeUV, picker } = globalThis.WSGeometry3D;
const K = [1, 1, 0.5, 0.5];
const wall = { n: [0, 0, -1], d: -2, u: [1, 0, 0], v: [0, 1, 0], u0: 0, v0: 0 };
assert.deepEqual(planeUV(wall, K, 0.5, 0.5).map(Math.abs), [0, 0]);
assert.deepEqual(planeUV(wall, K, 0.75, 0.5), [0.5, 0]);
assert.equal(planeUV({ ...wall, d: 2 }, K, 0.5, 0.5), null);
const geometry = { walls: [wall, { ...wall, d: -4 }], floor: null, labels: { w: 2, h: 1, data: btoa("\x00\x01") } };
assert.equal(picker(geometry, "wall")(0.9, 0.5).d, -4);
assert.equal(picker(geometry, "floor"), null);
assert.equal(picker(null, "wall"), null);
const { splitByPlane } = globalThis.WSGeometry3D;
// Slanted corner: the face border follows the plane labels, not a vertical line.
const slant = { walls: [wall, wall], labels: { w: 4, h: 2, data: btoa("\x01\x01\x01\x00\x01\x00\x00\x00") } };
const faces = splitByPlane(new Uint8Array(8).fill(255), 4, 2, slant);
assert.deepEqual([...faces[0].mask], [255, 255, 255, 0, 255, 0, 0, 0]);
assert.deepEqual([...faces[1].mask], [0, 0, 0, 255, 0, 255, 255, 255]);
console.log("3D tile coordinates: metric projection and per-pixel wall labels ok.");
