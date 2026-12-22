// Hybrid foreground-first engine: DETR panoptic, YOLOS fallback, SlimSAM,
// relative-depth-assisted edge expansion and coherent chromaticity guards.
import "./mask-engine.js";
import "./refine-engine.js";
import "./fusion-engine.js";
import "./geometry-engine.js";
import { VisionRuntime } from "./vision-runtime.js";
const M = globalThis.WSMask;
const {
  clamp,
  inside,
  encode,
  union,
  maskPoly,
  dilate,
  close,
  components,
  fillInterior,
  boxOverlap,
  boxArea,
  rawMask,
  boxOf,
} = M;
let lib, processor, model, embeddings;
const runtime = new VisionRuntime(),
  cancelled = new Set();
const rect = ([a, b, c, d]) => [
  [a, b],
  [c, b],
  [c, d],
  [a, d],
];
const inBox = (x, y, b) => x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3];
const expand = (b, f = 0.06) => [
  clamp(b[0] - Math.max(0.005, (b[2] - b[0]) * f)),
  clamp(b[1] - Math.max(0.005, (b[3] - b[1]) * f)),
  clamp(b[2] + Math.max(0.005, (b[2] - b[0]) * f)),
  clamp(b[3] + Math.max(0.005, (b[3] - b[1]) * f)),
];
let taskId = null,
  cloudHints = [];
const send = (kind, data = {}) => {
  if (!cancelled.has(taskId)) postMessage({ kind, id: taskId, ...data });
};
const stage = (message) => send("stage", { message });
const progress = (name) => (x) => {
  if (x.status === "progress")
    send("progress", { stage: name, percent: Math.round(x.progress || 0) });
};
const MODEL_PROTECT =
  /^(person|chair|couch|sofa|potted plant|bed|dining table|tv|laptop|refrigerator|microwave|oven|toilet|sink|bathtub|bottle|vase|clock|book|cup|bowl|handbag|backpack|cat|dog|bench|remote|keyboard|mouse|cell phone|hair drier|toothbrush|scissors|mirror|window|door|curtain|rug|carpet|counter|cabinet|shelf|table|towel|light|lamp|picture|sign|banner|paper|furniture|pillow|blanket|ceiling|plant|flower|food|appliance|glass|faucet|dispenser|hose|drain)(\b|[-_])/i;
function planeType(label) {
  let t = label.toLowerCase();
  if (/^(wall|brick wall|stone wall)/.test(t)) return 1;
  if (/^(floor|pavement|road|grass|ground)/.test(t)) return 2;
  if (/^ceiling/.test(t)) return 3;
  return 0;
}
function sameObject(o, b, label) {
  let z = boxOverlap(o.box, b);
  return (
    z / Math.max(0.00001, Math.min(boxArea(o.box), boxArea(b))) > 0.65 &&
    (o.label.toLowerCase() === label.toLowerCase() ||
      o.source === "cv" ||
      label === "CV foreground")
  );
}
function addObject(list, o) {
  if (!o.box || boxArea(o.box) < 0.00055 || boxArea(o.box) > 0.65) return;
  let dup = list.find(
    (v) =>
      sameObject(v, o.box, o.label) &&
      !(
        v.source === "cv" &&
        o.source !== "cv" &&
        boxArea(o.box) < boxArea(v.box) * 0.55
      ),
  );
  if (dup) {
    if (
      (o.source === "cloudflare" && (o.poly || dup.source === "cv")) ||
      (o.source === "yolos" && dup.source === "cv")
    )
      Object.assign(dup, o);
    else if (o.mask && !dup.mask) dup.mask = o.mask;
    return;
  }
  list.push(o);
}
function rgbaOf(img) {
  const d = img.data,
    n = img.width * img.height,
    c = img.channels || Math.floor(d.length / n),
    out = new Uint8ClampedArray(n * 4);
  for (let i = 0; i < n; i++) {
    out[i * 4] = d[i * c];
    out[i * 4 + 1] = d[i * c + Math.min(1, c - 1)];
    out[i * 4 + 2] = d[i * c + Math.min(2, c - 1)];
    out[i * 4 + 3] = 255;
  }
  return out;
}
async function setup() {
  ({ library: lib } = await runtime.setup());
}
async function detectYOLOS(img, objects, stats) {
  try {
    stage("YOLOS · mendeteksi posisi benda…");
    const pipe = await runtime.pipeline(
      "object-detection",
      "Xenova/yolos-tiny",
      { progressCallback: progress("YOLOS") },
    );
    stage("YOLOS · inferensi posisi objek…");
    const all = await pipe(img, { threshold: 0.1, percentage: false });
    if (cancelled.has(taskId)) return false;
    stats.yolosCandidates = all.slice(0, 18).map((d) => ({
      label: d.label,
      score: Math.round(d.score * 1000) / 1000,
    }));
    for (let d of all.sort((a, b) => b.score - a.score).slice(0, 22)) {
      if (
        !MODEL_PROTECT.test(d.label) ||
        !d.box ||
        (d.score < 0.2 &&
          !/^(toilet|sink|bathtub|chair|couch|bed)$/i.test(d.label))
      )
        continue;
      const b = [
        d.box.xmin / img.width,
        d.box.ymin / img.height,
        d.box.xmax / img.width,
        d.box.ymax / img.height,
      ].map((v) => clamp(v));
      if (b.every(Number.isFinite))
        addObject(objects, {
          label: d.label,
          box: b,
          source: "yolos",
          score: d.score,
        });
    }
    return true;
  } catch {
    return false;
  }
}
async function getDepth(img) {
  try {
    stage("Depth Anything V2 · memetakan kedalaman relatif…");
    const pipe = await runtime.pipeline(
      "depth-estimation",
      "onnx-community/depth-anything-v2-small",
      { progressCallback: progress("Depth Anything V2") },
    );
    stage("Depth Anything V2 · inferensi kedalaman…");
    let d = await pipe(img),
      map = d.depth,
      w = img.width,
      h = img.height;
    if (cancelled.has(taskId)) return null;
    let out = new Float32Array(w * h),
      channels = map.channels || 1;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++)
        out[y * w + x] =
          map.data[
            ((((y * map.height) / h) | 0) * map.width +
              (((x * map.width) / w) | 0)) *
              channels
          ];
    return out;
  } catch {
    send("warning", {
      stage: "Depth",
      message: "Estimasi kedalaman tidak tersedia.",
    });
    return null;
  }
}
async function segment(img, opts) {
  let inputs = await processor(img, opts);
  if (!embeddings) embeddings = await model.get_image_embeddings(inputs);
  let output = await model({ ...inputs, ...embeddings });
  let masks = await processor.post_process_masks(
    output.pred_masks,
    inputs.original_sizes,
    inputs.reshaped_input_sizes,
  );
  let t = masks[0],
    w = t.dims.at(-1),
    h = t.dims.at(-2),
    n = w * h;
  return {
    w,
    h,
    n,
    data: t.data,
    count: Math.min(3, Math.floor(t.data.length / n)),
    scores: output.iou_scores?.data || [],
  };
}
function chooseObject(m, b, prior, w, h) {
  let best = null,
    rank = -1;
  const area = Math.max(1, boxArea(b) * w * h);
  let priorN = 0;
  if (prior) for (let x of prior) if (x) priorN++;
  for (let k = 0; k < m.count; k++) {
    let count = 0,
      fit = 0,
      overlap = 0,
      raw = new Uint8Array(w * h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        let i = y * w + x;
        if (!m.data[k * m.n + i]) continue;
        count++;
        if (inBox((x + 0.5) / w, (y + 0.5) / h, b)) {
          fit++;
          raw[i] = 255;
          if (prior?.[i]) overlap++;
        }
      }
    let coverage = fit / area,
      precision = fit / Math.max(1, count),
      recall = priorN ? overlap / priorN : 0,
      score =
        precision * 0.35 +
        Math.min(coverage, 0.85) * 0.4 +
        (m.scores[k] || 0) * 0.15 +
        (priorN ? recall * 0.25 : 0);
    // Prefer the complete object, not a small seat, bowl or handle.
    if (
      coverage < 0.16 ||
      precision < 0.87 ||
      (priorN && recall < 0.2) ||
      (m.scores.length && m.scores[k] < 0.7)
    )
      continue;
    if (score > rank) {
      rank = score;
      best = raw;
    }
  }
  if (best) best = close(best, w, h, 1);
  return best;
}
async function samObjects(img, objects, guard, surfaces) {
  const w = img.width,
    h = img.height;
  let refined = 0,
    failures = [],
    instances = [];
  try {
    stage("SlimSAM · kalibrasi siluet objek…");
    [processor, model] = await Promise.all([
      lib.AutoProcessor.from_pretrained("Xenova/slimsam-77-uniform"),
      lib.SamModel.from_pretrained("Xenova/slimsam-77-uniform", {
        dtype: "q8",
        device: "wasm",
        progress_callback: progress("SlimSAM"),
      }),
    ]);
    embeddings = null;
    let candidates = WSRefine.mergeCandidates(objects, w, h)
      .filter((o) => {
        if (o.source !== "cv") return true;
        let n = 0;
        for (let y = o.box[1] + 0.005; y < o.box[3]; y += 0.015)
          for (let x = o.box[0] + 0.005; x < o.box[2]; x += 0.015)
            if (guard[((y * h) | 0) * w + ((x * w) | 0)]) n++;
        return n >= 3;
      })
      .sort(
        (a, b) =>
          (b.source === "cv" ? 0 : 1) - (a.source === "cv" ? 0 : 1) ||
          boxArea(b.box) - boxArea(a.box),
      )
      .slice(0, 6);
    for (let j = 0; j < candidates.length; j++) {
      let o = candidates[j],
        b = expand(o.box, 0.09),
        floor = surfaces.find((s) => s.type === "floor");
      // A fragmented foreground proposal may stop at a seat or tabletop. Let
      // SAM search the lower continuation into the floor, instead of clipping
      // the accepted mask to the initial incomplete object box.
      if (
        o.source === "cv" &&
        floor &&
        inside([(b[0] + b[2]) / 2, b[3] + 0.015], floor.poly) &&
        b[3] - b[1] > 0.085
      )
        b[3] = clamp(b[3] + Math.min(0.12, (b[3] - b[1]) * 0.36));
      let prior = o.mask || null;
      stage(
        "SlimSAM · memperhalus " +
          (j + 1) +
          "/" +
          candidates.length +
          " objek…",
      );
      try {
        let cx = (b[0] + b[2]) / 2,
          cy = (b[1] + b[3]) / 2,
          pp = [[cx * w, cy * h]],
          samples = [];
        // Use interior evidence, not a center point that could fall on empty
        // floor beside a chair, toilet bowl or table leg.
        for (let y = b[1] + 0.02; y < b[3] - 0.02; y += 0.018)
          for (let x = b[0] + 0.02; x < b[2] - 0.02; x += 0.018) {
            let i = Math.floor(y * h) * w + Math.floor(x * w);
            if (guard[i]) samples.push([x * w, y * h]);
          }
        if (samples.length) {
          pp = [samples[Math.floor(samples.length * 0.48)]];
        }
        const extra =
          samples.length > 3
            ? [
                samples[Math.floor(samples.length * 0.21)],
                samples[Math.floor(samples.length * 0.75)],
              ]
            : [];
        let mask = null,
          reason = "";
        const neg = [
          [b[0] - 0.015, (b[1] + b[3]) / 2],
          [b[2] + 0.015, (b[1] + b[3]) / 2],
          [(b[0] + b[2]) / 2, b[1] - 0.015],
          [(b[0] + b[2]) / 2, b[3] + 0.015],
        ]
          .filter(([x, y]) => x > 0 && x < 1 && y > 0 && y < 1)
          .map(([x, y]) => [x * w, y * h]);
        // The documented SlimSAM ONNX path accepts point prompts. Bounding
        // boxes are used for contour selection, not as decoder inputs.
        for (const opts of [
          {
            input_points: [[...pp, ...neg]],
            input_labels: [[1, ...neg.map(() => 0)]],
          },
          { input_points: [pp], input_labels: [[1]] },
          {
            input_points: [[...pp, ...extra]],
            input_labels: [[1, ...extra.map(() => 1)]],
          },
        ]) {
          try {
            let m = await segment(img, opts);
            if (m.w !== w || m.h !== h) throw Error("shape " + m.w + "x" + m.h);
            mask = chooseObject(m, b, prior, w, h);
            if (mask) break;
            reason = "Kontur tidak lolos ambang kualitas.";
          } catch (e) {
            reason = String(e?.message || e).slice(0, 180);
          }
        }
        if (!mask) throw Error(reason || "uncertain");
        instances.push({ mask, box: b });
        refined++;
      } catch (e) {
        if (failures.length < 5)
          failures.push(o.label + ": " + String(e?.message || e).slice(0, 180));
        // A weak sub-part mask must not remove a strong independent detection.
        // For confirmed objects without a contour, protect the box conservatively.
        // Preserve the graph-cut mask; no rectangular fallback.
      }
    }
    return { ok: refined > 0, refined, failures, instances };
  } catch (e) {
    failures.push(String(e?.message || e).slice(0, 180));
    send("warning", {
      stage: "SlimSAM",
      message: "Segmentasi kontur belum tersedia.",
    });
    return { ok: false, refined, failures, instances };
  } finally {
    try {
      await model?.dispose();
    } catch {}
    model = processor = embeddings = null;
  }
}
function safeObjects(objects) {
  return objects.map(({ mask, ...o }) => o);
}
function allHints(objects) {
  for (let o of cloudHints)
    addObject(objects, { ...o, source: "cloudflare", score: 0.75 });
  cloudHints = [];
}
function resizeNearest(data, w, h, nw, nh, channels = 1) {
  let out = new Uint8Array(nw * nh * channels);
  for (let y = 0; y < nh; y++)
    for (let x = 0; x < nw; x++) {
      let i = ((((y * h) / nh) | 0) * w + (((x * w) / nw) | 0)) * channels,
        j = (y * nw + x) * channels;
      for (let c = 0; c < channels; c++) out[j + c] = data[i + c];
    }
  return out;
}
function imageLines(rgba, w, h) {
  let gx = new Float32Array(w * h),
    gy = new Float32Array(w * h),
    l = new Float32Array(w * h);
  for (let i = 0; i < l.length; i++)
    l[i] =
      rgba[i * 4] * 0.2126 +
      rgba[i * 4 + 1] * 0.7152 +
      rgba[i * 4 + 2] * 0.0722;
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      let i = y * w + x;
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
  return WSGeometry.hough({ w, h, gx, gy });
}
function graphRefine(rgba, w, h, surfaces, base, objects, depth) {
  const scale = Math.min(1, 400 / Math.max(w, h)),
    nw = Math.max(1, Math.round(w * scale)),
    nh = Math.max(1, Math.round(h * scale));
  const r = WSRefine.refine(
    resizeNearest(rgba, w, h, nw, nh, 4),
    nw,
    nh,
    surfaces,
    resizeNearest(base, w, h, nw, nh),
    objects,
    depth ? resizeNearest(depth, w, h, nw, nh) : null,
  );
  return { guard: resizeNearest(r.guard, nw, nh, w, h), stats: r.stats };
}
onmessage = async (e) => {
  if (e.data.kind === "cloud-hints") {
    if (e.data.id === taskId) cloudHints.push(...(e.data.objects || []));
    return;
  }
  if (e.data.kind === "cancel") {
    cancelled.add(e.data.id);
    return;
  }
  const { id, image, surfaces, objects: initial = [] } = e.data;
  taskId = id;
  cloudHints = initial.slice();
  let activeSurfaces = surfaces;
  let objects = [],
    stats = {
      detector: false,
      depth: false,
      sam: false,
      objectMasks: 0,
      panoptic: "dilewati: tidak memblokir kontur",
    },
    guard;
  try {
    await setup();
    let img = await lib.RawImage.read(image),
      w = img.width,
      h = img.height,
      rgba = rgbaOf(img);
    const cv = M.colorGuard(rgba, w, h, activeSurfaces, []);
    let base = cv.guard;
    for (let o of cv.proposals) addObject(objects, o);
    allHints(objects);
    let r = graphRefine(rgba, w, h, activeSurfaces, base, objects, null);
    guard = WSRefine.removeGlare(rgba, w, h, activeSurfaces, r.guard, objects);
    stats.graphCut = r.stats;
    send("guard", {
      guard: { w, h, data: encode(guard) },
      objects: safeObjects(objects),
      stats,
      phase: "cv",
    });
    // Depth is now the first ML inference, not an afterthought blocked by DETR.
    const depth = await getDepth(img);
    stats.depth = !!depth;
    allHints(objects);
    const planes = WSGeometry.splitWalls(
      activeSurfaces,
      depth,
      w,
      h,
      imageLines(rgba, w, h),
    );
    if (planes.applied) {
      activeSurfaces = planes.surfaces;
      stats.wallFaces = planes.splitWalls;
      send("planes", { surfaces: activeSurfaces });
    }
    r = graphRefine(rgba, w, h, activeSurfaces, base, objects, depth);
    guard = WSRefine.removeGlare(rgba, w, h, activeSurfaces, r.guard, objects);
    stats.graphCut = r.stats;
    send("guard", {
      guard: { w, h, data: encode(guard) },
      objects: safeObjects(objects),
      stats,
      phase: "depth",
    });
    stats.detector = await detectYOLOS(img, objects, stats);
    allHints(objects);
    stats.detectedObjects = objects
      .filter((o) => o.source === "yolos" || o.source === "cloudflare")
      .map(({ label, box, source }) => ({ label, box, source }));
    r = graphRefine(rgba, w, h, activeSurfaces, base, objects, depth);
    guard = WSRefine.removeGlare(rgba, w, h, activeSurfaces, r.guard, objects);
    stats.graphCut = r.stats;
    send("guard", {
      guard: { w, h, data: encode(guard) },
      objects: safeObjects(objects),
      stats,
      phase: "detection",
    });
    const sam = await samObjects(img, objects, guard, activeSurfaces);
    stats.sam = sam.ok;
    stats.objectMasks = sam.refined;
    stats.samWarnings = sam.failures;
    allHints(objects);
    r = graphRefine(rgba, w, h, activeSurfaces, base, objects, depth);
    guard = r.guard;
    stats.graphCut = r.stats;
    // Limited edge expansion along depth-consistent contours; no full-box mask.
    guard = WSRefine.removeGlare(rgba, w, h, activeSurfaces, guard, objects);
    const fusion = WSFusion.apply(guard, sam.instances || [], w, h);
    stats.replacement = fusion.stats;
    send("done", {
      guard: { w, h, data: encode(fusion.guard) },
      authority: { w, h, data: encode(fusion.authority) },
      objects: safeObjects(objects),
      stats,
    });
  } catch (e) {
    stats.localError = String(e?.message || e).slice(0, 240);
    send("error", {
      stats,
      message:
        "Model lokal tidak selesai; mask terbaik yang tersedia dipertahankan.",
    });
  }
};
