import * as THREE from "./vendor/three.module.min.js";
function supported() {
  try {
    let canvas = document.createElement("canvas");
    return !!canvas.getContext("webgl2");
  } catch {
    return false;
  }
}
function validate(planes) {
  return (
    supported() &&
    Array.isArray(planes) &&
    planes.length > 0 &&
    planes.every(
      (p) =>
        Array.isArray(p.quad) &&
        p.quad.length === 4 &&
        p.mask &&
        Number.isFinite(p.confidence) &&
        p.confidence >= 0.7 &&
        Number.isFinite(p.residual) &&
        p.residual <= 0.03,
    )
  );
}
window.WSWebGL = { supported, validate, THREE };
