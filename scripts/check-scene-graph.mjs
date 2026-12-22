import assert from "node:assert/strict";
import "../web/geometry-engine.js";
const surfaces=[{type:"floor",poly:[[0,.7],[.32,.6],[.66,.62],[1,.72],[1,1],[0,1]]},{type:"wall",poly:[[0,0],[.32,0],[.32,.6],[0,.7]]},{type:"wall",poly:[[.32,0],[.66,0],[.66,.62],[.32,.6]]},{type:"wall",poly:[[.66,0],[1,0],[1,.72],[.66,.62]]}];
const graph=globalThis.WSGeometry.sceneGraph(surfaces,[[.32,0,.32,.6],[.66,0,.66,.62]]);
assert.equal(graph.planes.length,4);assert(graph.adjacency.length>=3);console.log("V7 scene graph: arbitrary planes retain shared architectural boundaries.");
