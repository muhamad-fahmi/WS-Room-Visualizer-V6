"use strict";
const $ = (id) => document.getElementById(id),
  canvas = $("canvas"),
  ctx = canvas.getContext("2d", { willReadFrequently: true }),
  overlay = $("overlay"),
  ox = overlay.getContext("2d"),
  W = 768,
  H = 512;
const rad = (v) => (v * Math.PI) / 180,
  clamp = (x, a, b) => Math.max(a, Math.min(b, x)),
  mod = (x, y) => ((x % y) + y) % y;
const n = (points) => points.map(([x, y]) => [x / W, y / H]);
const surface = (name, type, poly, quad, holes = [], meters = [3.8, 2.1]) => ({
  name,
  type,
  poly: n(poly),
  quad: n(quad),
  holes: holes.map(n),
  meters,
});
const sofa = [
  [251, 266],
  [258, 249],
  [303, 247],
  [303, 224],
  [365, 222],
  [391, 232],
  [432, 233],
  [537, 233],
  [541, 225],
  [591, 223],
  [611, 226],
  [631, 241],
  [653, 244],
  [690, 252],
  [699, 268],
  [699, 317],
  [692, 326],
  [257, 326],
  [251, 320],
];
const toilet = [
  [603, 239],
  [666, 239],
  [668, 284],
  [685, 288],
  [690, 302],
  [689, 328],
  [680, 365],
  [670, 371],
  [630, 371],
  [614, 359],
  [603, 335],
];
const vanity = [
  [0, 267],
  [51, 250],
  [51, 239],
  [182, 237],
  [182, 249],
  [227, 250],
  [227, 312],
  [0, 423],
];
const bed = [
  [250, 185],
  [506, 185],
  [506, 234],
  [525, 254],
  [555, 281],
  [562, 304],
  [560, 325],
  [205, 327],
  [205, 291],
  [221, 264],
  [250, 240],
];
const templates = [
  {
    name: "Modern Living",
    category: "Living Room",
    crop: [0, 0],
    surfaces: [
      surface(
        "Lantai",
        "floor",
        [
          [0, 359],
          [181, 302],
          [768, 302],
          [768, 512],
          [0, 512],
        ],
        [
          [181, 302],
          [768, 302],
          [1070, 512],
          [-130, 512],
        ],
        [
          sofa,
          [
            [55, 302],
            [85, 302],
            [85, 341],
            [55, 341],
          ],
        ],
        [3.4, 2.7],
      ),
      surface(
        "Dinding utama",
        "wall",
        [
          [181, 69],
          [768, 69],
          [768, 302],
          [181, 302],
        ],
        [
          [181, 69],
          [768, 69],
          [768, 302],
          [181, 302],
        ],
        [sofa],
        [4.1, 2.7],
      ),
    ],
  },
  {
    name: "Quiet Retreat",
    category: "Bathroom",
    crop: [1, 0],
    surfaces: [
      surface(
        "Lantai",
        "floor",
        [
          [0, 447],
          [140, 350],
          [715, 350],
          [768, 374],
          [768, 512],
          [0, 512],
        ],
        [
          [140, 350],
          [715, 350],
          [950, 512],
          [-130, 512],
        ],
        [vanity, toilet],
        [3.4, 2.0],
      ),
      surface(
        "Dinding utama",
        "wall",
        [
          [140, 0],
          [715, 0],
          [715, 350],
          [140, 350],
        ],
        [
          [140, 0],
          [715, 0],
          [715, 350],
          [140, 350],
        ],
        [vanity, toilet],
        [3.6, 2.5],
      ),
      surface(
        "Dinding kiri",
        "wall",
        [
          [0, 172],
          [140, 191],
          [140, 350],
          [0, 423],
        ],
        [
          [0, 172],
          [140, 191],
          [140, 350],
          [0, 423],
        ],
        [
          vanity,
          [
            [50, 207],
            [107, 204],
            [108, 223],
            [52, 225],
          ],
        ],
        [1.1, 1.7],
      ),
    ],
  },
  {
    name: "Oak Kitchen",
    category: "Kitchen",
    crop: [0, 1],
    surfaces: [
      surface(
        "Lantai",
        "floor",
        [
          [0, 360],
          [159, 308],
          [709, 308],
          [768, 321],
          [768, 512],
          [0, 512],
        ],
        [
          [159, 308],
          [709, 308],
          [1050, 512],
          [-150, 512],
        ],
        [
          [
            [55, 309],
            [84, 309],
            [84, 341],
            [55, 341],
          ],
        ],
        [3.6, 2.7],
      ),
      surface(
        "Backsplash",
        "wall",
        [
          [159, 49],
          [707, 49],
          [707, 220],
          [159, 220],
        ],
        [
          [159, 49],
          [707, 49],
          [707, 220],
          [159, 220],
        ],
        [
          [
            [437, 136],
            [482, 126],
            [482, 49],
            [503, 36],
            [537, 36],
            [537, 126],
            [588, 134],
            [588, 144],
            [437, 144],
          ],
          [
            [287, 218],
            [289, 188],
            [293, 171],
            [302, 166],
            [308, 174],
            [307, 205],
            [298, 205],
            [298, 177],
            [296, 178],
            [295, 218],
          ],
          [
            [468, 210],
            [566, 210],
            [569, 220],
            [468, 220],
          ],
        ],
        [3.9, 1.5],
      ),
      surface(
        "Kabinet",
        "cabinet",
        [
          [168, 227],
          [746, 227],
          [746, 305],
          [168, 305],
        ],
        [
          [168, 227],
          [746, 227],
          [746, 305],
          [168, 305],
        ],
        [],
        [4.2, 0.85],
      ),
    ],
  },
  {
    name: "Serene Bedroom",
    category: "Bedroom",
    crop: [1, 1],
    surfaces: [
      surface(
        "Lantai",
        "floor",
        [
          [0, 339],
          [144, 282],
          [573, 281],
          [768, 377],
          [768, 512],
          [0, 512],
        ],
        [
          [144, 282],
          [573, 282],
          [1010, 512],
          [-150, 512],
        ],
        [bed],
        [3.2, 2.8],
      ),
      surface(
        "Dinding utama",
        "wall",
        [
          [144, 49],
          [573, 49],
          [573, 282],
          [144, 282],
        ],
        [
          [144, 49],
          [573, 49],
          [573, 282],
          [144, 282],
        ],
        [bed],
        [3.8, 2.6],
      ),
      surface(
        "Dinding kanan",
        "wall",
        [
          [573, 49],
          [631, 0],
          [768, 0],
          [768, 377],
          [573, 282],
        ],
        [
          [573, 49],
          [768, -115],
          [768, 377],
          [573, 282],
        ],
        [],
        [2.0, 2.6],
      ),
    ],
  },
];
templates.push(...wsExtraRooms(surface));
const specs = [
  {
    id: "carrara",
    name: "Carrara Mist",
    cat: "Marble",
    finish: "Polished",
    size: [60, 120],
    base: [222, 220, 211],
    vein: [101, 109, 111],
    kind: "marble",
  },
  {
    id: "travertine",
    name: "Ivory Travertine",
    cat: "Stone",
    finish: "Matt",
    size: [60, 120],
    base: [195, 178, 151],
    vein: [121, 100, 72],
    kind: "travertine",
  },
  {
    id: "graphite",
    name: "Graphite Stone",
    cat: "Stone",
    finish: "Matt",
    size: [60, 60],
    base: [67, 70, 67],
    vein: [123, 127, 124],
    kind: "stone",
  },
  {
    id: "sand",
    name: "Sandstone Beige",
    cat: "Stone",
    finish: "Matt",
    size: [60, 60],
    base: [190, 171, 142],
    vein: [142, 124, 97],
    kind: "stone",
  },
  {
    id: "oak",
    name: "Natural Oak",
    cat: "Wood",
    finish: "Textured",
    size: [20, 120],
    base: [159, 122, 85],
    vein: [80, 54, 35],
    kind: "wood",
  },
  {
    id: "cement",
    name: "Urban Concrete",
    cat: "Cement",
    finish: "Matt",
    size: [80, 80],
    base: [151, 154, 150],
    vein: [98, 105, 100],
    kind: "cement",
  },
  {
    id: "onyx",
    name: "Golden Onyx",
    cat: "Marble",
    finish: "Polished",
    size: [60, 120],
    base: [219, 202, 167],
    vein: [156, 112, 67],
    kind: "onyx",
  },
  {
    id: "nero",
    name: "Nero Vein",
    cat: "Marble",
    finish: "Polished",
    size: [60, 120],
    base: [44, 47, 47],
    vein: [210, 207, 198],
    kind: "marble",
  },
];
let products = specs,
  room = null,
  roomImage = null,
  original = null,
  rendered = null,
  light = null,
  selected = 0,
  mode = "render",
  filter = "All",
  editing = false,
  editKind = "surface",
  points = [],
  history = [],
  roomTicket = 0,
  renderFrame = 0,
  sheets = [],
  busy = false,
  activeGroup = null,
  roomFilter = "All",
  engine = "pro",
  cfSession = null,
  cfEnv = false,
  segWorker = null,
  segTimer = null,
  roomThumbs = [],
  isCloudReady = false,
  cfModel = "gemma",
  cloudVerified = false,
  cloudFailed = false,
  lastDiagnostic = null,
  checkedCredentials = null,
  brushStroke = null,
  cloudState = "not-run",
  lastCheckDiagnostic = null,
  lastPhotoDiagnostic = null,
  lastLocalStats = null,
  proStatus = "ready",
  analysisPending = { local: false, cloud: false };
const localId = () =>
  crypto.randomUUID?.() || Math.random().toString(36).slice(2);
const makeCanvas = (w, h) =>
  Object.assign(document.createElement("canvas"), { width: w, height: h });
function hash(x, y) {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
function smooth(t) {
  return t * t * (3 - 2 * t);
}
function noise(x, y) {
  let i = Math.floor(x),
    j = Math.floor(y),
    u = smooth(x - i),
    v = smooth(y - j);
  return (
    (hash(i, j) * (1 - u) + hash(i + 1, j) * u) * (1 - v) +
    (hash(i, j + 1) * (1 - u) + hash(i + 1, j + 1) * u) * v
  );
}
function fractal(x, y) {
  return (
    0.56 * noise(x, y) +
    0.27 * noise(2 * x, 2 * y) +
    0.12 * noise(4 * x, 4 * y) +
    0.05 * noise(9 * x, 9 * y)
  );
}
function texture(p) {
  const c = makeCanvas(256, 256),
    t = c.getContext("2d"),
    im = t.createImageData(256, 256),
    d = im.data;
  for (let y = 0; y < 256; y++)
    for (let x = 0; x < 256; x++) {
      let a = x / 256,
        b = y / 256,
        f = fractal(a * 9 + 4, b * 9 + 9),
        n = hash(x, y) - 0.5,
        v = 0,
        grain = (f - 0.5) * 19 + n * 8;
      if (p.kind === "marble" || p.kind === "onyx") {
        let z =
          a * 0.9 + b * 0.52 + (fractal(a * 4 + 2, b * 4 + 5) - 0.5) * 0.36;
        let w = Math.abs(Math.sin(z * 14.5 + fractal(a * 13, b * 13) * 1.25));
        v = Math.exp(-w * 23) * 0.74 + Math.exp(-w * 5) * 0.13;
        let thin = Math.abs(
          Math.sin((z + fractal(a * 17 + 4, b * 17 + 4) * 0.045) * 32),
        );
        v = clamp(v + Math.exp(-thin * 38) * 0.26, 0, 0.96);
        grain += (fractal(a * 3, b * 3) - 0.5) * 18;
      } else if (p.kind === "travertine") {
        let q = Math.sin(b * 46 + fractal(a * 5, b * 13) * 1.8);
        grain += q * 5;
        v =
          Math.pow(
            Math.max(0, Math.sin(b * 95 + noise(a * 12, b * 30) * 4.5)),
            9,
          ) *
            0.24 +
          Math.max(0, noise(a * 40, b * 80) - 0.75) * 0.6;
      } else if (p.kind === "wood") {
        let z = b * 38 + fractal(a * 3, b * 16) * 3.3;
        grain += Math.sin(z) * 8 + Math.sin(z * 2.3) * 4;
        v =
          Math.pow(
            Math.max(0, Math.sin(z * 4 + noise(a * 7, b * 24) * 1.7)),
            12,
          ) * 0.44;
      } else if (p.kind === "stone") {
        grain += (fractal(a * 32, b * 32) - 0.5) * 27;
        v = Math.max(0, fractal(a * 48, b * 48) - 0.64) * 0.55;
      } else {
        grain += (fractal(a * 23, b * 23) - 0.5) * 15;
        v = Math.max(0, f - 0.6) * 0.27;
      }
      let k = (y * 256 + x) * 4;
      for (let ch = 0; ch < 3; ch++)
        d[k + ch] = clamp(
          p.base[ch] * (1 - v) + p.vein[ch] * v + grain,
          0,
          255,
        );
      d[k + 3] = 255;
    }
  t.putImageData(im, 0, 0);
  p.tex = im.data;
  p.swatch = c;
}
products.forEach(texture);
const defaultSetting = (p, s) => ({
  product: p.id,
  size: p.size.slice(),
  layout: s?.layout || "straight",
  grout: 2,
  groutColor: "#c8c0b2",
  rotation: s?.rotation || 0,
  scale: 100,
});
function deepCopy(x) {
  return JSON.parse(JSON.stringify(x));
}
function snapshot() {
  if (!room) return;
  history.push({
    surfaces: room.surfaces.map((s) => {
      let { cache, ...rest } = s;
      return deepCopy(rest);
    }),
    selected,
    activeGroup,
  });
  if (history.length > 30) history.shift();
  $("undo").disabled = false;
}
function currentSurface() {
  return room?.surfaces[selected];
}
function selectedSurfaces() {
  return activeGroup
    ? room.surfaces.filter((s) => s.type === activeGroup)
    : currentSurface()
      ? [currentSurface()]
      : [];
}
const surfaceNames = {
  floor: "Lantai",
  wall: "Dinding",
  cabinet: "Kabinet",
  countertop: "Countertop",
  step: "Anak tangga",
  riser: "Riser",
  elevation: "Fasad",
  custom: "Bidang custom",
};
function selectSurface(i, group = null) {
  selected = i;
  activeGroup = group;
  points = [];
  syncAll();
  drawOverlay();
}
function analysisStatus(message, working = false, state = "") {
  $("analysisStatus").hidden = false;
  $("analysisText").textContent = message;
  if (busy && message) $("analysisGateText").textContent = message;
  for (let k of ["busy", "error", "confirmed"])
    $("analysisStatus").classList.toggle(
      k,
      k === "busy" ? working : k === state,
    );
  $("reanalyze").hidden = !room?.custom;
  $("reanalyze").disabled = working;
  $("diagnosticsBtn").hidden = !(
    lastCheckDiagnostic ||
    lastPhotoDiagnostic ||
    lastLocalStats
  );
}
function setAnalysisGate(open, message = "") {
  busy = open;
  $("workspace").classList.toggle("is-analyzing", open);
  $("workspace").setAttribute("aria-busy", String(open));
  $("analysisGate").hidden = !open;
  if (message) $("analysisGateText").textContent = message;
}
function settleAnalysis() {
  if (!analysisPending.local && !analysisPending.cloud) setAnalysisGate(false);
}
function cancelSeg() {
  if (segTimer) clearTimeout(segTimer);
  segTimer = null;
  if (segWorker) {
    segWorker.postMessage({ kind: "cancel", id: roomTicket });
    segWorker.terminate();
  }
  segWorker = null;
}
function getValidHotspot(s) {
    const mask = makeMask(s);
    const w = mask.width;
    const h = mask.height;

    const data = mask.getContext('2d').getImageData(0, 0, w, h).data;

    let sumX = 0;
    let sumY = 0;
    let count = 0;

    for (let y = 0; y < h; y += 4) {
        for (let x = 0; x < w; x += 4) {
            const i = (y * w + x) * 4;

            if (data[i + 3] < 200) continue;

            sumX += x;
            sumY += y;
            count++;
        }
    }

    if (!count) return null;

    const cx = sumX / count;
    const cy = sumY / count;

    let best = null;
    let distance = Infinity;

    for (let y = 0; y < h; y += 4) {
        for (let x = 0; x < w; x += 4) {
            const i = (y * w + x) * 4;

            if (data[i + 3] < 200) continue;

            const d = (x - cx) ** 2 + (y - cy) ** 2;

            if (d < distance) {
                distance = d;
                best = [x / w, y / h];
            }
        }
    }

    return best;
}

function renderHotspots() {
    const wrap = $('hotspots');
    wrap.replaceChildren();

    if (
        !room ||
        editing ||
        mode === 'original' ||
        mode === 'compare' ||
        mode === 'mask'
    ) {
        return;
    }

    const seen = new Set();

    room.surfaces.forEach((s, i) => {
        if (['step', 'riser'].includes(s.type) && seen.has(s.type)) {
            return;
        }

        const p = getValidHotspot(s);

        if (!p) {
            console.warn('[Hotspot] Empty mask:', s.name);
            return;
        }

        seen.add(s.type);

        const b = document.createElement('button');

        const count = room.surfaces.filter((k) => k.type === s.type).length;

        b.className =
            'hotspot' +
            ((activeGroup ? s.type === activeGroup : selected === i)
                ? ' active'
                : '');

        b.style.left = p[0] * 100 + '%';
        b.style.top = p[1] * 100 + '%';

        b.textContent = s.name || surfaceNames[s.type] || 'Permukaan';

        b.setAttribute('aria-label', 'Pilih ' + s.name);

        b.onclick = () =>
            selectSurface(
                i,
                count > 1 && ['step', 'riser'].includes(s.type) ? s.type : null,
            );

        wrap.append(b);
    });
}

function selectInitial() {
    selected = Math.max(
        0,
        room.surfaces.findIndex((s) => s.type === 'floor'),
    );
    activeGroup = null;
}
function closeModal(id) {
    if ($(id).open) $(id).close();
}

function getProduct(id) {
    return products.find((p) => p.id === id);
}
function normalizeSetting(s) {
    let setting = s?.setting;
    if (!setting) return null;
    let product = getProduct(setting.product);
    if (!product) {
        s.setting = null;
        return null;
    }
    let fallback = defaultSetting(product, s),
        size =
            Array.isArray(setting.size) &&
            setting.size.length === 2 &&
            setting.size.every(
                (v) => Number.isFinite(Number(v)) && Number(v) > 0,
            )
                ? setting.size.map(Number)
                : fallback.size;
    return (s.setting = {
        ...fallback,
        ...setting,
        size,
        grout: Number.isFinite(Number(setting.grout))
            ? Number(setting.grout)
            : fallback.grout,
        rotation: Number.isFinite(Number(setting.rotation))
            ? Number(setting.rotation)
            : fallback.rotation,
        scale:
            Number.isFinite(Number(setting.scale)) && Number(setting.scale) > 0
                ? Number(setting.scale)
                : fallback.scale,
        groutColor: /^#[0-9a-f]{6}$/i.test(setting.groutColor || '')
            ? setting.groutColor
            : fallback.groutColor,
    });
}
function toast(s) {
    const t = $('toast');
    t.textContent = s;
    t.classList.add('show');
    clearTimeout(t._timer);
    t._timer = setTimeout(() => t.classList.remove('show'), 3000);
}
function loadImg(src) {
    return new Promise((resolve, reject) => {
        let i = new Image();
        i.onload = () => resolve(i);
        i.onerror = reject;
        i.src = src;
    });
}
function extract(i, crop) {
    const c = makeCanvas(W, H);
    let w = i.naturalWidth / 2,
        h = i.naturalHeight / 2;
    c.getContext('2d').drawImage(i, crop[0] * w, crop[1] * h, w, h, 0, 0, W, H);
    return c;
}
function resizeRoom(i) {
    let max = 1500,
        ratio = Math.min(1, max / Math.max(i.naturalWidth, i.naturalHeight));
    let c = makeCanvas(
        Math.max(1, Math.round(i.naturalWidth * ratio)),
        Math.max(1, Math.round(i.naturalHeight * ratio)),
    );
    c.getContext('2d').drawImage(i, 0, 0, c.width, c.height);
    return c;
}
function initImage(c, data) {
    cancelSeg();
    roomTicket++;
    analysisPending = { local: false, cloud: false };
    setAnalysisGate(false);
    room = data;
    $('aiMaskView').hidden = true;
    roomImage = c;
    rendered = null;
    cloudState = 'not-run';
    lastPhotoDiagnostic = null;
    lastLocalStats = null;
    selected = 0;
    activeGroup = null;
    history = [];
    editing = false;
    points = [];
    mode = 'render';
    $('undo').disabled = true;
    busy = false;
    canvas.width = overlay.width = c.width;
    canvas.height = overlay.height = c.height;
    $('canvasWrap').style.maxWidth =
        c.width / c.height < 1.1 ? 'min(100%, 660px)' : '100%';
    ctx.drawImage(c, 0, 0);
    original = ctx.getImageData(0, 0, c.width, c.height);
    $('roomName').textContent = room.name;
    $('roomMeta').textContent =
        room.category + ' · ' + (room.custom ? 'Foto sendiri' : 'Template');
    $('loading').hidden = true;
    setEdit(false);
    setView('render');
    syncAll();
    schedule();
    if (room.custom) {
        analyzeCustom();
    } else
        analysisStatus(
            'Template · ' + room.surfaces.length + ' bidang sudah dikalibrasi',
        );
}
function loadTemplate(k) {
    const t = templates[k],
        sheet = sheets[t.sheet || 0];
    if (!sheet) return;
    const surfaces = deepCopy(t.surfaces).map((s) => ({
        ...s,
        id: localId(),
        setting: null,
    }));
    let first = surfaces.find((s) => s.type === 'floor') || surfaces[0];
    first.setting = defaultSetting(products[0], first);
    initImage(extract(sheet, t.crop), {
        name: t.name,
        category: t.category,
        custom: false,
        surfaces,
    });
    selectInitial();
    syncAll();
    closeModal('roomDialog');
}
function polygonPath(c, poly, w, h) {
    if (!poly.length) return;
    c.moveTo(poly[0][0] * w, poly[0][1] * h);
    for (let i = 1; i < poly.length; i++)
        c.lineTo(poly[i][0] * w, poly[i][1] * h);
    c.closePath();
}
function solve(mat, b) {
    const a = mat.map((r, i) => r.concat([b[i]]));
    for (let i = 0; i < a.length; i++) {
        let p = i;
        for (let k = i + 1; k < a.length; k++)
            if (Math.abs(a[k][i]) > Math.abs(a[p][i])) p = k;
        if (Math.abs(a[p][i]) < 1e-9) return null;
        [a[i], a[p]] = [a[p], a[i]];
        let d = a[i][i];
        for (let j = i; j <= a.length; j++) a[i][j] /= d;
        for (let k = 0; k < a.length; k++) {
            if (k === i) continue;
            let v = a[k][i];
            for (let j = i; j <= a.length; j++) a[k][j] -= v * a[i][j];
        }
    }
    return a.map((r) => r[a.length]);
}
function homography(quad) {
    if (!quad || quad.length !== 4) return null;
    let A = [],
        B = [],
        target = [
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 1],
        ];
    quad.forEach(([x, y], i) => {
        let [u, v] = target[i];
        A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
        B.push(u);
        A.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
        B.push(v);
    });
    return solve(A, B);
}
function rasterCanvas(r) {
    try {
        let { w, h, data } = r,
            bytes = atob(data);
        if (bytes.length !== w * h) return null;
        let cv = makeCanvas(w, h),
            c = cv.getContext('2d'),
            im = c.createImageData(w, h);
        for (let i = 0; i < bytes.length; i++) {
            im.data[i * 4] = im.data[i * 4 + 1] = im.data[i * 4 + 2] = 255;
            im.data[i * 4 + 3] = bytes.charCodeAt(i);
        }
        c.putImageData(im, 0, 0);
        return cv;
    } catch {
        return null;
    }
}
function seedFromRaster(r, fallback) {
    try {
        let bytes = atob(r.data),
            w = r.w,
            h = r.h,
            total = 0,
            x = 0,
            y = 0;
        for (let j = 0; j < h; j += 2)
            for (let i = 0; i < w; i += 2) {
                let a = bytes.charCodeAt(j * w + i);
                if (a < 180) continue;
                total += a;
                x += i * a;
                y += j * a;
            }
        if (!total) return fallback;
        const cx = x / total, cy = y / total;
        let best = null, distance = Infinity;
        for (let j = 0; j < h; j += 2)
            for (let i = 0; i < w; i += 2) {
                if (bytes.charCodeAt(j * w + i) < 180) continue;
                const d = (i - cx) ** 2 + (j - cy) ** 2;
                if (d < distance) { distance = d; best = [i / w, j / h]; }
            }
        return best || fallback;
    } catch {
        return fallback;
    }
}
function guidedObjectCanvas(r) {
    if (!room?.custom || !r || !original || room.serverGuard)
        return rasterCanvas(r);
    if (r.w === canvas.width && r.h === canvas.height) return rasterCanvas(r);
    if (room.cachedGuard?.source === r) return room.cachedGuard.canvas;
    try {
        let { w: mw, h: mh, data } = r,
            w = canvas.width,
            h = canvas.height;
        let mask = Uint8Array.from(atob(data), (p) => p.charCodeAt(0));
        if (mask.length !== mw * mh) return rasterCanvas(r);
        let low = makeCanvas(mw, mh),
            lc = low.getContext('2d', { willReadFrequently: true });
        lc.drawImage(roomImage, 0, 0, mw, mh);
        let alpha = WSRefine.guidedAlpha(
            mask,
            mw,
            mh,
            original.data,
            w,
            h,
            lc.getImageData(0, 0, mw, mh).data,
        );
        if (!alpha) return rasterCanvas(r);
        let out = makeCanvas(w, h),
            oc = out.getContext('2d'),
            pixels = oc.createImageData(w, h);
        for (let i = 0; i < alpha.length; i++) {
            pixels.data[i * 4] =
                pixels.data[i * 4 + 1] =
                pixels.data[i * 4 + 2] =
                    255;
            pixels.data[i * 4 + 3] = alpha[i];
        }
        oc.putImageData(pixels, 0, 0);
        room.cachedGuard = { source: r, canvas: out };
        return out;
    } catch {
        return rasterCanvas(r);
    }
}
function makeMask(s) {
    let w = canvas.width,
        h = canvas.height,
        m = makeCanvas(w, h),
        mc = m.getContext('2d', { willReadFrequently: true });

    // 1. Gambar base mask (gunakan raster AI jika ada, fallback ke polygon)
    if (s.raster) {
        let rc = rasterCanvas(s.raster);
        if (rc) {
            mc.globalCompositeOperation = 'source-over';
            mc.imageSmoothingEnabled = true;
            mc.imageSmoothingQuality = 'high';
            mc.drawImage(rc, 0, 0, w, h);
        }
    } else {
        mc.fillStyle = 'white';
        mc.beginPath();
        polygonPath(mc, s.poly, w, h);
        mc.fill();
    }

    // 2. Potong lubang manual (holes)
    mc.globalCompositeOperation = 'destination-out';
    for (let hole of s.holes || []) {
        mc.beginPath();
        polygonPath(mc, hole, w, h);
        mc.fill();
    }

    // 3. Kalibrasi batas manual jika diatur user
    let boundary = s.calibration;
    if (boundary && (boundary.left || boundary.right)) {
        let xs = s.poly.map((p) => p[0] * w),
            ys = s.poly.map((p) => p[1] * h),
            x0 = Math.min(...xs),
            x1 = Math.max(...xs),
            y0 = Math.min(...ys),
            y1 = Math.max(...ys),
            span = y1 - y0,
            left = y0 + (span * boundary.left) / 100,
            right = y0 + (span * boundary.right) / 100;
        mc.globalCompositeOperation = 'destination-in';
        mc.beginPath();
        mc.moveTo(x0, left);
        mc.lineTo(x1, right);
        mc.lineTo(x1, y1);
        mc.lineTo(x0, y1);
        mc.closePath();
        mc.fill();
    }

    // 4. Potong polygon proteksi objek
    mc.globalCompositeOperation = 'destination-out';
    for (let hole of s.protect || []) {
        mc.beginPath();
        polygonPath(mc, hole, w, h);
        mc.fill();
    }

    // 5. AKTIFKAN kembali objectRaster (sebelumnya dimatikan DEBUG_DISABLE_OBJECT_GUARD = true)
    if (s.objectRaster) {
        let rc = guidedObjectCanvas(s.objectRaster);
        if (rc) {
            mc.globalCompositeOperation = 'destination-out';
            mc.imageSmoothingEnabled = true;
            mc.imageSmoothingQuality = 'high';
            mc.drawImage(rc, 0, 0, w, h);
        }
    }

    // 6. Sapuan kuas koreksi manual user
    if (s.brush?.length) {
        mc.save();
        for (let b of s.brush) {
            mc.globalCompositeOperation = b.add
                ? 'source-over'
                : 'destination-out';
            mc.fillStyle = mc.strokeStyle = 'white';
            mc.lineWidth = b.radius * 2 * Math.min(w, h);
            mc.lineJoin = mc.lineCap = 'round';
            let first = b.points[0];
            if (!first) continue;
            mc.beginPath();
            mc.arc(
                first[0] * w,
                first[1] * h,
                mc.lineWidth / 2,
                0,
                Math.PI * 2,
            );
            mc.fill();
            mc.beginPath();
            mc.moveTo(first[0] * w, first[1] * h);
            for (let p of b.points.slice(1)) mc.lineTo(p[0] * w, p[1] * h);
            mc.stroke();
        }
        mc.restore();
    }

    return m;
}
function newCache(s) {
    let w = canvas.width,
        h = canvas.height,
        m = makeMask(s),
        mc = m.getContext('2d', { willReadFrequently: true });
    let alpha = mc.getImageData(0, 0, w, h).data,
        count = 0;
    for (let i = 0; i < alpha.length; i += 4) if (alpha[i + 3]) count++;
    if (!count) return null;

    const ids = new Int32Array(count),
        uv = new Float32Array(count * 2),
        a = new Uint8Array(count),
        sh = new Float32Array(count),
        spec = new Float32Array(count),
        der = new Float32Array(count * 4);
    let k = 0,
        illum = WSMask.maskedLighting(original.data, alpha, w, h);

    // Prefer the metric 3D plane; a manual 4-point calibration overrides it.
    const planeAt = s.manualPerspective
        ? null
        : WSGeometry3D.picker(room.geometry3d, s.type);
    const mat = planeAt ? null : homography(s.quad);
    if (!planeAt && !mat) return null;
    const side = mat && (
        Math.sign(
            (mat[6] * s.quad.reduce((t, p) => t + p[0], 0)) / 4 +
                (mat[7] * s.quad.reduce((t, p) => t + p[1], 0)) / 4 +
                1,
        ) || 1);

    for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
            let i = (y * w + x) * 4;
            if (!alpha[i + 3]) continue;
            let nx = (x + 0.5) / w,
                ny = (y + 0.5) / h;
            ids[k] = i;
            a[k] = alpha[i + 3];
            if (planeAt) {
                const plane = planeAt(nx, ny),
                    K = room.geometry3d.intrinsics,
                    here = WSGeometry3D.planeUV(plane, K, nx, ny),
                    dx = WSGeometry3D.planeUV(plane, K, nx + 1 / w, ny),
                    dy = WSGeometry3D.planeUV(plane, K, nx, ny + 1 / h);
                if (!here || !dx || !dy) {
                    uv[2 * k] = uv[2 * k + 1] = NaN; // skipped by render()
                } else {
                    uv.set(here, 2 * k);
                    der.set([dx[0] - here[0], dy[0] - here[0], dx[1] - here[1], dy[1] - here[1]], 4 * k);
                }
            } else {
                let den =
                    side *
                    Math.max(0.02, side * (mat[6] * nx + mat[7] * ny + 1));
                uv[2 * k] = (mat[0] * nx + mat[1] * ny + mat[2]) / den;
                uv[2 * k + 1] = (mat[3] * nx + mat[4] * ny + mat[5]) / den;
                let u = uv[2 * k],
                    v = uv[2 * k + 1];
                der[k * 4] = (mat[0] - u * mat[6]) / den / w;
                der[k * 4 + 1] = (mat[1] - u * mat[7]) / den / h;
                der[k * 4 + 2] = (mat[3] - v * mat[6]) / den / w;
                der[k * 4 + 3] = (mat[4] - v * mat[7]) / den / h;
            }
            sh[k] = s.type === 'floor' ? 1 : illum.at(x, y);
            spec[k] = s.type === 'floor' ? 0 : illum.spec(i);
            k++;
        }
    return {
        metric: !!planeAt,
        ids: ids.subarray(0, k),
        uv: uv.subarray(0, k * 2),
        a: a.subarray(0, k),
        sh: sh.subarray(0, k),
        spec: spec.subarray(0, k),
        der: der.subarray(0, k * 4),
    };
}
function hex(c) {
    return [
        parseInt(c.slice(1, 3), 16),
        parseInt(c.slice(3, 5), 16),
        parseInt(c.slice(5, 7), 16),
    ];
}

function buildMips(data, size) {
    const levels = [{ data, size }];
    while (size > 4) {
        const n = size >> 1,
            out = new Uint8ClampedArray(n * n * 4);
        for (let y = 0; y < n; y++)
            for (let x = 0; x < n; x++)
                for (let c = 0; c < 4; c++) {
                    const i = (2 * y * size + 2 * x) * 4 + c;
                    out[(y * n + x) * 4 + c] =
                        (data[i] +
                            data[i + 4] +
                            data[i + size * 4] +
                            data[i + size * 4 + 4]) /
                        4;
                }
        levels.push({ data: (data = out), size: (size = n) });
    }
    return levels;
}
function sampleTexture(t, u, v, ch, w = 256, h = 256) {
    const x = clamp(u, 0, 1) * (w - 1);
    const y = clamp(v, 0, 1) * (h - 1);

    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const x1 = Math.min(x0 + 1, w - 1);
    const y1 = Math.min(y0 + 1, h - 1);

    const fx = x - x0;
    const fy = y - y0;

    const a = t[(y0 * w + x0) * 4 + ch];
    const b = t[(y0 * w + x1) * 4 + ch];
    const c = t[(y1 * w + x0) * 4 + ch];
    const d = t[(y1 * w + x1) * 4 + ch];

    return (
        a * (1 - fx) * (1 - fy) +
        b * fx * (1 - fy) +
        c * (1 - fx) * fy +
        d * fx * fy
    );
}

function render() {
    if (!room || !original) return;
    let data = new Uint8ClampedArray(original.data),
        w = canvas.width,
        h = canvas.height;
    for (let s of room.surfaces) {
        let set = normalizeSetting(s);
        if (!set) continue;
        let p = getProduct(set.product);
        if (!p) continue;
        const mips =
                p.mips ||
                (p.mips = buildMips(p.tex, Math.sqrt(p.tex.length / 4))),
            cache = s.cache || (s.cache = newCache(s));
        if (!cache) continue;
        let tw = ((set.size[0] / 100) * set.scale) / 100,
            th = ((set.size[1] / 100) * set.scale) / 100,
            ang = rad(set.rotation + (set.layout === 'diagonal' ? 45 : 0)),
            co = Math.cos(ang),
            si = Math.sin(ang),
            g = set.grout / 1000,
            gr = hex(set.groutColor),
            // 3D coordinates are already metres.
            mw = cache.metric ? 1 : (s.meters?.[0] ?? 3.2),
            mh = cache.metric ? 1 : (s.meters?.[1] ?? 2.6);
        for (let k = 0; k < cache.ids.length; k++) {
            let u = cache.uv[k * 2] * mw,
                v = cache.uv[k * 2 + 1] * mh;
            if (
                !Number.isFinite(u) ||
                !Number.isFinite(v) ||
                Math.abs(u) > 300 ||
                Math.abs(v) > 300
            )
                continue;
            let x = u * co + v * si,
                y = -u * si + v * co,
                row = Math.floor(y / th);
            if (set.layout === 'brick') x += mod(row, 2) * tw * 0.5;
            let col = Math.floor(x / tw),
                fx = mod(x, tw) / tw,
                fy = mod(y, th) / th;
            let z = k * 4,
                duX = cache.der[z] * mw,
                duY = cache.der[z + 1] * mw,
                dvX = cache.der[z + 2] * mh,
                dvY = cache.der[z + 3] * mh;
            let fpX = Math.max(
                    0.00005,
                    Math.hypot(duX * co + dvX * si, duY * co + dvY * si),
                ),
                fpY = Math.max(
                    0.00005,
                    Math.hypot(-duX * si + dvX * co, -duY * si + dvY * co),
                );
            let dx = Math.min(fx, 1 - fx) * tw,
                dy = Math.min(fy, 1 - fy) * th;
            let covX =
                    g === 0
                        ? 0
                        : clamp(
                              (Math.min(dx + fpX / 2, g / 2) -
                                  Math.max(dx - fpX / 2, -g / 2)) /
                                  fpX,
                              0,
                              1,
                          ),
                covY =
                    g === 0
                        ? 0
                        : clamp(
                              (Math.min(dy + fpY / 2, g / 2) -
                                  Math.max(dy - fpY / 2, -g / 2)) /
                                  fpY,
                              0,
                              1,
                          ),
                joint = 1 - (1 - covX) * (1 - covY);
            let tx = fx,
                ty = fy;
            let seed = hash(col, row);
            if (!p.custom) {
                if (seed > 0.52) tx = 1 - fx;
                if (seed > 0.77) ty = 1 - fy;
            }
            // Level mip mengikuti jumlah texel per piksel layar (anti-moire).
            const texels = Math.max(fpX / tw, fpY / th) * mips[0].size,
                mip =
                    mips[
                        clamp(
                            Math.floor(Math.log2(Math.max(1, texels))),
                            0,
                            mips.length - 1,
                        )
                    ];
            let shade = cache.sh[k],
                variation = p.custom ? 1 : 0.95 + seed * 0.1,
                i = cache.ids[k],
                a = cache.a[k] / 255;
            for (let ch = 0; ch < 3; ch++) {
                let specular =
                        cache.spec[k] * (p.finish === 'Polished' ? 0.25 : 0.1),
                    base = clamp(
                        (sampleTexture(
                            mip.data,
                            tx,
                            ty,
                            ch,
                            mip.size,
                            mip.size,
                        ) *
                            variation *
                            (1 - joint) +
                            gr[ch] * 0.93 * joint) *
                            shade,
                        0,
                        255,
                    ),
                    output = base + (255 - base) * specular;
                data[i + ch] = data[i + ch] * (1 - a) + output * a;
            }
        }
    }
    rendered = new ImageData(data, w, h);
    display();
}
function schedule() {
    cancelAnimationFrame(renderFrame);
    renderFrame = requestAnimationFrame(render);
}
function display() {
    if (!original) return;
    ctx.putImageData(
        mode === 'original' || mode === 'mask' || mode === 'ai'
            ? original
            : rendered || original,
        0,
        0,
    );
    if (mode === 'mask') {
        for (let s of room.surfaces) {
            let m = makeMask(s),
                c = m.getContext('2d');
            c.globalCompositeOperation = 'source-in';
            c.fillStyle = s.type === 'floor' ? '#4fa3ca78' : '#51bd9178';
            c.fillRect(0, 0, m.width, m.height);
            ctx.drawImage(m, 0, 0);
        }
    }
    if (mode === 'ai' && room.cloudGuard) {
        let m = rasterCanvas(room.cloudGuard);
        if (m) {
            let c = m.getContext('2d');
            c.globalCompositeOperation = 'source-in';
            c.fillStyle = '#e3a63bd0';
            c.fillRect(0, 0, m.width, m.height);
            ctx.drawImage(m, 0, 0, canvas.width, canvas.height);
        }
    }
    if (mode === 'compare') {
        let p = Math.round(
            (canvas.width * Number($('compareRange').value)) / 100,
        );
        ctx.putImageData(original, 0, 0, 0, 0, p, canvas.height);
        ctx.fillStyle = 'white';
        ctx.fillRect(p - 1, 0, 2, canvas.height);
        ctx.beginPath();
        ctx.arc(p, canvas.height / 2, 15, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#304b3b';
        ctx.font = 'bold 15px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('↔', p, canvas.height / 2 + 5);
    }
    drawOverlay();
    renderHotspots();
}
function setView(v) {
    mode = v;
    document
        .querySelectorAll('.view-btn')
        .forEach((b) => b.classList.toggle('active', b.dataset.view === v));
    $('compareRow').hidden = v !== 'compare';
    $('maskLegend').hidden = v !== 'mask' && v !== 'ai';
    $('maskLegend').textContent =
        v === 'ai'
            ? 'Oranye: mask objek dari analisis Cloudflare. Kontur dapat menambah atau membersihkan piksel CV lama.'
            : 'Hijau: dinding · Biru: lantai · Foto asli: terlindungi';
    display();
}
function drawOverlay() {
    ox.clearRect(0, 0, overlay.width, overlay.height);
    if (!editing || !room) return;
    let w = overlay.width,
        h = overlay.height;
    if (editKind === 'brushErase' || editKind === 'brushRestore') {
        let s = currentSurface();
        if (s) {
            let mask = makeMask(s),
                c = mask.getContext('2d');
            c.globalCompositeOperation = 'source-in';
            c.fillStyle = '#55c99b85';
            c.fillRect(0, 0, w, h);
            ox.drawImage(mask, 0, 0);
        }
        return;
    }
    for (let [i, s] of room.surfaces.entries()) {
        ox.beginPath();
        polygonPath(ox, s.poly, w, h);
        ox.fillStyle = i === selected ? '#62b18b45' : '#b3bda52b';
        ox.fill();
        ox.lineWidth = i === selected ? 2 : 1;
        ox.strokeStyle = i === selected ? '#b8ffd8' : '#e4e7c7';
        ox.stroke();
        for (let hole of s.holes) {
            ox.beginPath();
            polygonPath(ox, hole, w, h);
            ox.lineWidth = 1.5;
            ox.setLineDash([4, 4]);
            ox.strokeStyle = '#ffcc8a';
            ox.stroke();
            ox.setLineDash([]);
        }
    }
    if (editKind === 'calibration' && points.length === 0 && currentSurface()) {
        ox.beginPath();
        polygonPath(ox, currentSurface().quad, w, h);
        ox.lineWidth = 2;
        ox.setLineDash([6, 4]);
        ox.strokeStyle = '#fff';
        ox.stroke();
        ox.setLineDash([]);
    }
    if (points.length) {
        ox.beginPath();
        ox.moveTo(points[0][0] * w, points[0][1] * h);
        for (let p of points.slice(1)) ox.lineTo(p[0] * w, p[1] * h);
        if (editKind !== 'calibration' && points.length > 2) {
            ox.closePath();
            ox.fillStyle = '#86efac44';
            ox.fill();
        }
        ox.strokeStyle = '#e0ffe8';
        ox.lineWidth = 2;
        ox.stroke();
        for (let [i, p] of points.entries()) {
            ox.beginPath();
            ox.arc(p[0] * w, p[1] * h, 4.5, 0, 2 * Math.PI);
            ox.fillStyle = '#fff';
            ox.fill();
            ox.strokeStyle = '#294b3c';
            ox.lineWidth = 1;
            ox.stroke();
            if (editKind === 'calibration') {
                ox.fillStyle = '#fff';
                ox.font = 'bold 13px sans-serif';
                ox.fillText(i + 1, p[0] * w + 8, p[1] * h - 8);
            }
        }
    }
}
function syncSurfaces() {
    $('surfaceList').replaceChildren();
    if (!room?.surfaces.length) {
        let b = document.createElement('button');
        b.className = 'surface-btn';
        b.textContent = '+ Tandai permukaan';
        b.onclick = () => {
            setEdit(true);
            startDraw('surface');
        };
        $('surfaceList').append(b);
        return;
    }
    let types = [...new Set(room.surfaces.map((s) => s.type))];
    for (let type of types) {
        let indices = room.surfaces
                .map((s, i) => (s.type === type ? i : -1))
                .filter((i) => i >= 0),
            s = room.surfaces[indices[0]],
            b = document.createElement('button'),
            group = indices.length > 1 ? type : null;
        b.className =
            'surface-btn' +
            (activeGroup === type ||
            (!activeGroup && indices.includes(selected))
                ? ' active'
                : '');
        let sw = document.createElement('span');
        sw.className = 'surface-swatch';
        let p = getProduct(
            room.surfaces[selected]?.type === type
                ? room.surfaces[selected]?.setting?.product
                : s.setting?.product,
        );
        if (p)
            sw.style.backgroundImage =
                'url(' + p.swatch.toDataURL('image/jpeg', 0.6) + ')';
        sw.style.backgroundSize = 'cover';
        b.append(sw, document.createTextNode(surfaceNames[type] || s.name));
        if (s.requiresCalibration) {
            let c = document.createElement('small');
            c.textContent = 'perlu mask';
            b.append(c);
        } else if (indices.length > 1) {
            let c = document.createElement('small');
            c.textContent = indices.length + ' bidang';
            b.append(c);
        }
        b.onclick = () => selectSurface(indices[0], group);
        $('surfaceList').append(b);
    }
    if (
        activeGroup === 'wall' ||
        (!activeGroup && currentSurface()?.type === 'wall')
    ) {
        let walls = room.surfaces
            .map((s, i) => ({ s, i }))
            .filter((v) => v.s.type === 'wall');
        if (walls.length > 1)
            for (let { s, i } of walls) {
                let b = document.createElement('button');
                b.className =
                    'surface-btn' +
                    (activeGroup === null && selected === i ? ' active' : '');
                b.textContent = s.name;
                b.onclick = () => selectSurface(i, null);
                $('surfaceList').append(b);
            }
    }
}
function renderProducts() {
    const list = $('productGrid');
    list.replaceChildren();
    const q = $('search').value.trim().toLowerCase(),
        matched = products.filter(
            (p) =>
                (filter === 'All' || p.cat === filter) &&
                (p.name.toLowerCase().includes(q) ||
                    p.id.toLowerCase().includes(q) ||
                    p.cat.toLowerCase().includes(q)),
        );
    $('productCount').textContent = matched.length + ' material';
    if (!matched.length) {
        let no = document.createElement('div');
        no.className = 'empty';
        no.textContent = 'Material tidak ditemukan';
        list.append(no);
    }
    for (let p of matched) {
        const b = document.createElement('button');
        b.className =
            'product-card' +
            (currentSurface()?.setting?.product === p.id ? ' selected' : '');
        b.setAttribute('aria-label', p.name);
        let c = makeCanvas(256, 176);
        c.getContext('2d').drawImage(p.swatch, 0, 0, 256, 256, 0, 0, 256, 176);
        b.append(c);
        let info = document.createElement('div');
        info.className = 'product-info';
        let nm = document.createElement('strong');
        nm.textContent = p.name;
        let d = document.createElement('small');
        d.textContent = p.finish + ' · ' + p.size.join('×') + ' cm';
        info.append(nm, d);
        b.append(info);
        b.onclick = () => {
            let s = currentSurface();
            if (!s) {
                toast('Tandai permukaan terlebih dahulu.');
                setEdit(true);
                startDraw('surface');
                return;
            }
            if (selectedSurfaces().some((t) => t.requiresCalibration)) {
                toast(
                    'Batas bidang belum cukup yakin. Pilih Edit mask lalu gambar ulang bidangnya.',
                );
                setEdit(true);
                startDraw('replace');
                return;
            }
            snapshot();
            for (let t of selectedSurfaces()) t.setting = defaultSetting(p, t);
            setView('render');
            syncAll();
            schedule();
        };
        list.append(b);
    }
}
function syncSettings() {
    let set = normalizeSetting(currentSurface()),
        p = getProduct(set?.product),
        disabled = !set;
    $('activeProduct').textContent = p ? p.name : 'Belum dipilih';
    for (let id of [
        'tileSize',
        'layout',
        'grout',
        'groutColor',
        'rotate',
        'scale',
        'removeMaterial',
    ])
        $(id).disabled = disabled;
    if (set) {
        $('tileSize').value = set.size.join(',');
        if (!$('tileSize').value) $('tileSize').value = '60,60';
        $('layout').value = set.layout;
        $('grout').value = set.grout;
        $('groutLabel').textContent = set.grout + ' mm';
        $('groutColor').value = set.groutColor;
        $('rotate').textContent = set.rotation + '°';
        $('scale').value = set.scale;
        $('scaleLabel').textContent = set.scale + '%';
    }
}
function syncCalibration() {
    let s = currentSurface(),
        disabled = !s;
    $('calibrationPanel').hidden = disabled;
    if (disabled) return;
    let b = s.calibration || { left: 0, right: 0 };
    $('boundaryLeft').value = b.left;
    $('boundaryRight').value = b.right;
    $('boundaryLeftLabel').textContent = b.left + '%';
    $('boundaryRightLabel').textContent = b.right + '%';
    $('traceBoundary').disabled =
        $('calibratePerspective').disabled =
        $('resetBoundary').disabled =
        $('showMask').disabled =
            false;
}
function syncAll() {
    syncSurfaces();
    renderProducts();
    syncSettings();
    syncCalibration();
    renderHotspots();
    $('holeBtn').disabled =
        $('brushErase').disabled =
        $('brushRestore').disabled =
        $('calibrate').disabled =
        $('replaceMask').disabled =
        $('deleteSurface').disabled =
            !currentSurface();
}
function setEdit(v) {
    editing = v;
    $('editor').hidden = !v;
    $('overlay').classList.toggle('editing', v);
    $('toolHint').hidden = !v;
    $('editMask').textContent = v ? 'Tutup editor' : 'Edit mask';
    if (!v) points = [];
    else {
        setView('original');
        startDraw('surface');
    }
    drawOverlay();
    renderHotspots();
}
function startDraw(kind) {
    editing = true;
    editKind = kind;
    points = [];
    let brush = kind.startsWith('brush');
    $('brushTools').hidden = !brush;
    $('finishPolygon').hidden = brush;
    $('clearPoints').hidden = brush;
    if (brush) {
        let text =
            kind === 'brushErase'
                ? 'Sapukan kuas untuk melindungi objek dari material.'
                : 'Sapukan kuas untuk mengembalikan area material di dalam bidang.';
        $('editorInstructions').textContent = $('toolHint').textContent = text;
        drawOverlay();
        return;
    }
    let message =
        kind === 'surface' || kind === 'replace'
            ? 'Klik titik sudut bidang secara berurutan. Minimal 3 titik.'
            : kind === 'hole'
              ? 'Klik mengelilingi objek yang harus dilindungi.'
              : 'Klik 4 sudut secara berurutan: kiri atas, kanan atas, kanan bawah, kiri bawah.';
    $('editorInstructions').textContent = message;
    $('toolHint').textContent = message;
    $('finishPolygon').textContent =
        kind === 'calibration' ? 'Simpan kalibrasi' : 'Simpan polygon';
    drawOverlay();
}
function pointSnap(x, y) {
    if (!$('snap').checked || !original) return [x, y];
    let w = canvas.width,
        h = canvas.height,
        px = Math.round(x * w),
        py = Math.round(y * h),
        r = clamp(Math.round(w * 0.008), 3, 12),
        best = 0,
        bx = px,
        by = py,
        d = original.data;
    const l = (a, b) => {
        let i = (b * w + a) * 4;
        return 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
    };
    for (let dy = -r; dy <= r; dy++)
        for (let dx = -r; dx <= r; dx++) {
            let a = px + dx,
                b = py + dy;
            if (a < 1 || b < 1 || a >= w - 1 || b >= h - 1) continue;
            let v =
                Math.abs(l(a + 1, b) - l(a - 1, b)) +
                Math.abs(l(a, b + 1) - l(a, b - 1));
            v -= 2 * Math.hypot(dx, dy);
            if (v > best) {
                best = v;
                bx = a;
                by = b;
            }
        }
    return best > 35 ? [bx / w, by / h] : [x, y];
}
overlay.addEventListener('pointerdown', (e) => {
    if (!editing || !room) return;
    e.preventDefault();
    let rect = overlay.getBoundingClientRect();
    if (editKind.startsWith('brush')) {
        let s = currentSurface();
        if (!s) return;
        cancelSeg();
        snapshot();
        let p = [
            clamp((e.clientX - rect.left) / rect.width, 0, 1),
            clamp((e.clientY - rect.top) / rect.height, 0, 1),
        ];
        brushStroke = {
            add: editKind === 'brushRestore',
            radius:
                Number($('brushSize').value) /
                Math.min(rect.width, rect.height) /
                2,
            points: [p],
        };
        (s.brush ??= []).push(brushStroke);
        delete s.cache;
        overlay.setPointerCapture(e.pointerId);
        drawOverlay();
        return;
    }
    let p = pointSnap(
        clamp((e.clientX - rect.left) / rect.width, 0, 1),
        clamp((e.clientY - rect.top) / rect.height, 0, 1),
    );
    if (editKind === 'calibration' && points.length === 4) return;
    points.push(p);
    drawOverlay();
});
overlay.addEventListener('pointermove', (e) => {
    if (!brushStroke) return;
    let r = overlay.getBoundingClientRect();
    brushStroke.points.push([
        clamp((e.clientX - r.left) / r.width, 0, 1),
        clamp((e.clientY - r.top) / r.height, 0, 1),
    ]);
    delete currentSurface().cache;
    drawOverlay();
});
function endBrush() {
    if (!brushStroke) return;
    brushStroke = null;
    if (currentSurface()) delete currentSurface().cache;
    schedule();
    analysisStatus('Mask dikoreksi manual · periksa visualisasi.');
}
overlay.addEventListener('pointerup', endBrush);
overlay.addEventListener('pointercancel', endBrush);
$('brushErase').onclick = () => startDraw('brushErase');
$('brushRestore').onclick = () => startDraw('brushRestore');
$('brushSize').oninput = (e) =>
    ($('brushSizeLabel').textContent = e.target.value + ' px');
function setBoundary(key, value) {
    let s = currentSurface();
    if (!s) return;
    s.calibration = {
        ...(s.calibration || { left: 0, right: 0 }),
        [key]: Number(value),
    };
    delete s.cache;
    syncCalibration();
    setView('render');
    schedule();
}
function finish() {
    if (
        points.length < 3 ||
        (editKind === 'calibration' && points.length !== 4)
    ) {
        toast(
            editKind === 'calibration'
                ? 'Perlu tepat 4 titik.'
                : 'Perlu minimal 3 titik.',
        );
        return;
    }
    if (editKind !== 'surface' && !currentSurface()) return;
    if (editKind === 'calibration' && !homography(points)) {
        toast('Empat titik tidak membentuk bidang yang valid.');
        return;
    }
    snapshot();
    if (editKind === 'surface') {
        let xs = points.map((p) => p[0]),
            ys = points.map((p) => p[1]),
            a = Math.min(...xs),
            b = Math.max(...xs),
            c = Math.min(...ys),
            d = Math.max(...ys);
        let quad =
            points.length === 4 && homography(points)
                ? deepCopy(points)
                : [
                      [a, c],
                      [b, c],
                      [b, d],
                      [a, d],
                  ];
        let s = {
            id: localId(),
            name: 'Bidang ' + (room.surfaces.length + 1),
            type: 'custom',
            poly: deepCopy(points),
            quad,
            holes: [],
            meters: [3, 2.4],
            setting: null,
        };
        room.surfaces.push(s);
        selected = room.surfaces.length - 1;
        activeGroup = null;
        toast('Bidang disimpan. Kalibrasi perspektif bila perlu.');
    } else if (editKind === 'replace') {
        currentSurface().poly = deepCopy(points);
        delete currentSurface().cache;
        delete currentSurface().raster;
        delete currentSurface().brush;
        toast('Mask bidang diperbarui.');
    } else if (editKind === 'hole') {
        currentSurface().holes.push(deepCopy(points));
        delete currentSurface().cache;
        toast('Area terlindung ditambahkan.');
    } else {
        currentSurface().quad = deepCopy(points);
        currentSurface().manualPerspective = true;
        delete currentSurface().cache;
        toast('Perspektif dikalibrasi.');
    }
    points = [];
    syncAll();
    schedule();
    drawOverlay();
}
const changeSetting = (key, val) => {
    let s = currentSurface();
    if (!s?.setting) return;
    for (let t of selectedSurfaces()) if (t.setting) t.setting[key] = val;
    syncSettings();
    setView('render');
    schedule();
};
$('workspaceNav').onclick = () =>
    window.scrollTo({ top: 0, behavior: 'smooth' });
$('roomsNav').onclick = $('changeRoom').onclick = () => {
    openRoomGallery();
};
$('closeRooms').onclick = () => $('roomDialog').close();
$('helpBtn').onclick = () => $('helpDialog').showModal();
$('closeHelp').onclick = () => $('helpDialog').close();
$('uploadTop').onclick = $('uploadDialog').onclick = () =>
    $('roomFile').click();
$('uploadTile').onclick = () => $('tileFile').click();
$('roomFile').onchange = async (e) => {
    let f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    if (f.size > 15 * 1024 * 1024) {
        toast('Ukuran foto melebihi 15 MB.');
        return;
    }
    let url = URL.createObjectURL(f);
    try {
        let i = await loadImg(url);
        initImage(resizeRoom(i), {
            name: f.name.replace(/\.[^.]+$/, '').slice(0, 34),
            category: 'Custom room',
            custom: true,
            surfaces: [],
        });
        closeModal('roomDialog');
    } catch {
        toast('Foto tidak dapat dibuka.');
    } finally {
        URL.revokeObjectURL(url);
    }
};
$('tileFile').onchange = async (e) => {
    let f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    if (f.size > 15 * 1024 * 1024) {
        toast('Ukuran tekstur melebihi 15 MB.');
        return;
    }
    let url = URL.createObjectURL(f);
    try {
        let i = await loadImg(url),
            c = makeCanvas(1024, 1024),
            t = c.getContext('2d');
        t.drawImage(i, 0, 0, 1024, 1024);
        let p = {
            id: localId(),
            name: f.name.replace(/\.[^.]+$/, ''),
            cat: 'Custom',
            finish: 'Uploaded',
            size: [60, 60],
            custom: true,
            tex: t.getImageData(0, 0, 1024, 1024).data,
            swatch: c,
        };
        products.unshift(p);
        filter = 'All';
        document
            .querySelectorAll('.filter')
            .forEach((b) =>
                b.classList.toggle('active', b.dataset.cat === 'All'),
            );
        $('search').value = '';
        if (currentSurface()) {
            snapshot();
            for (let t of selectedSurfaces()) t.setting = defaultSetting(p, t);
            schedule();
        }
        syncAll();
        toast('Tekstur ditambahkan ke katalog sesi ini.');
    } catch {
        toast('Tekstur tidak dapat dibuka.');
    } finally {
        URL.revokeObjectURL(url);
    }
};
document.querySelectorAll('.filter').forEach(
    (b) =>
        (b.onclick = () => {
            filter = b.dataset.cat;
            document
                .querySelectorAll('.filter')
                .forEach((v) => v.classList.toggle('active', v === b));
            renderProducts();
        }),
);
$('search').oninput = renderProducts;
$('tileSize').onchange = (e) => {
    snapshot();
    changeSetting('size', e.target.value.split(',').map(Number));
};
$('layout').onchange = (e) => {
    snapshot();
    changeSetting('layout', e.target.value);
};
$('grout').onpointerdown = () => $('grout').disabled || snapshot();
$('grout').oninput = (e) => changeSetting('grout', Number(e.target.value));
$('groutColor').onchange = (e) => {
    snapshot();
    changeSetting('groutColor', e.target.value);
};
$('rotate').onclick = () => {
    snapshot();
    changeSetting('rotation', (currentSurface().setting.rotation + 90) % 360);
};
$('scale').onpointerdown = () => $('scale').disabled || snapshot();
$('scale').oninput = (e) => changeSetting('scale', Number(e.target.value));
$('removeMaterial').onclick = () => {
    if (currentSurface()?.setting) {
        snapshot();
        for (let t of selectedSurfaces()) t.setting = null;
        syncAll();
        schedule();
    }
};
$('boundaryLeft').onpointerdown = $('boundaryRight').onpointerdown = () =>
    currentSurface() && snapshot();
$('boundaryLeft').oninput = (e) => setBoundary('left', e.target.value);
$('boundaryRight').oninput = (e) => setBoundary('right', e.target.value);
$('showMask').onclick = () => setView('mask');
$('traceBoundary').onclick = () => {
    setEdit(true);
    startDraw('replace');
};
$('calibratePerspective').onclick = () => {
    setEdit(true);
    startDraw('calibration');
};
$('resetBoundary').onclick = () => {
    let s = currentSurface();
    if (!s) return;
    snapshot();
    delete s.calibration;
    delete s.cache;
    syncCalibration();
    schedule();
    toast('Kalibrasi batas direset.');
};
$('undo').onclick = () => {
    if (!history.length) return;
    let v = history.pop();
    room.surfaces = v.surfaces;
    selected = clamp(v.selected, 0, Math.max(0, room.surfaces.length - 1));
    activeGroup = v.activeGroup || null;
    $('undo').disabled = !history.length;
    syncAll();
    schedule();
};
$('reset').onclick = () => {
    if (!room) return;
    snapshot();
    room.surfaces.forEach((s) => (s.setting = null));
    syncAll();
    schedule();
    toast('Semua material direset.');
};
$('editMask').onclick = () => setEdit(!editing);
$('exitEdit').onclick = () => {
    setEdit(false);
    setView('render');
};
$('newSurface').onclick = () => startDraw('surface');
$('replaceMask').onclick = () => startDraw('replace');
$('deleteSurface').onclick = () => {
    if (!currentSurface()) return;
    snapshot();
    room.surfaces.splice(selected, 1);
    activeGroup = null;
    selected = Math.max(0, Math.min(selected, room.surfaces.length - 1));
    points = [];
    syncAll();
    schedule();
    toast('Bidang dihapus; gunakan Urungkan untuk mengembalikan.');
};
$('holeBtn').onclick = () => startDraw('hole');
$('calibrate').onclick = () => startDraw('calibration');
$('clearPoints').onclick = () => {
    points = [];
    drawOverlay();
};
$('finishPolygon').onclick = finish;
document
    .querySelectorAll('.view-btn')
    .forEach((b) => (b.onclick = () => setView(b.dataset.view)));
$('compareRange').oninput = display;
$('download').onclick = () => {
    if (!rendered) {
        toast('Belum ada gambar untuk disimpan.');
        return;
    }
    let c = makeCanvas(canvas.width, canvas.height);
    c.getContext('2d').putImageData(rendered, 0, 0);
    c.toBlob(
        (blob) => {
            if (!blob) return;
            let url = URL.createObjectURL(blob),
                a = document.createElement('a');
            a.href = url;
            a.download = 'ws-room-' + Date.now() + '.jpg';
            a.click();
            setTimeout(() => URL.revokeObjectURL(url), 3000);
            toast('Gambar visualisasi siap disimpan.');
        },
        'image/jpeg',
        0.94,
    );
};

function openRoomGallery() {
    renderRoomGallery();
    if (!$('roomDialog').open) $('roomDialog').showModal();
}
function renderRoomGallery() {
    let categories = [...new Set(templates.map((t) => t.category))];
    let ct = $('roomCategories');
    ct.replaceChildren();
    for (let cat of ['All', ...categories]) {
        let b = document.createElement('button'),
            count =
                cat === 'All'
                    ? templates.length
                    : templates.filter((t) => t.category === cat).length;
        b.className = 'category-tab' + (roomFilter === cat ? ' active' : '');
        b.textContent = (cat === 'All' ? 'Semua' : cat) + ' ';
        let n = document.createElement('span');
        n.textContent = '(' + count + ')';
        b.append(n);
        b.onclick = () => {
            roomFilter = cat;
            renderRoomGallery();
        };
        ct.append(b);
    }
    $('galleryTitle').textContent =
        roomFilter === 'All' ? 'Semua ruangan' : roomFilter;
    let list = $('roomGrid');
    list.replaceChildren();
    let count = 0;
    templates.forEach((t, i) => {
        if (roomFilter !== 'All' && roomFilter !== t.category) return;
        if (!sheets[t.sheet || 0]) return;
        count++;
        let b = document.createElement('button');
        b.className = 'room-card';
        let img = document.createElement('img');
        img.src =
            roomThumbs[i] ||
            (roomThumbs[i] = extract(sheets[t.sheet || 0], t.crop).toDataURL(
                'image/jpeg',
                0.82,
            ));
        img.alt = t.name;
        let info = document.createElement('div'),
            strong = document.createElement('strong'),
            small = document.createElement('small');
        strong.textContent = t.name;
        small.textContent =
            t.category +
            ' · ' +
            new Set(t.surfaces.map((s) => s.type)).size +
            ' jenis permukaan';
        info.append(strong, small);
        b.append(img, info);
        b.onclick = () => loadTemplate(i);
        list.append(b);
    });
    $('galleryCount').textContent = count + ' template';
}
function materialByType() {
    let m = {};
    for (let s of room.surfaces)
        if (s.setting && !m[s.type]) m[s.type] = deepCopy(s.setting);
    return m;
}
const engineLabel = {
    pro: 'Local Vision Pro',
    local: 'CV lokal',
    sam: 'Hybrid Vision',
    cloudflare: 'Cloudflare AI',
};
const modelLabel = { gemma: 'Gemma 4', moon: 'Moondream 3.1' };
const protectShapes = (objects) =>
    (objects || []).map(
        (o) =>
            o.poly || [
                [o.box[0], o.box[1]],
                [o.box[2], o.box[1]],
                [o.box[2], o.box[3]],
                [o.box[0], o.box[3]],
            ],
    );
function installAnalysis(result, keep = true) {
    let prior = keep ? room.surfaces.slice() : [],
        settings = keep ? materialByType() : {};
    if (keep && room.surfaces.length) snapshot();
    const bestSetting = (s) => {
        let best = null,
            score = 0;
        for (let o of prior.filter((p) => p.type === s.type)) {
            let a = 0,
                b = 0;
            for (let y = 0.04; y < 1; y += 0.08)
                for (let x = 0.04; x < 1; x += 0.08) {
                    let p = WSDetection.inside([x, y], s.poly),
                        q = WSDetection.inside([x, y], o.poly);
                    if (p && q) a++;
                    if (p || q) b++;
                }
            let i = a / Math.max(1, b);
            if (i > score) {
                score = i;
                best = o;
            }
        }
        return score > 0.35 ? deepCopy(best.setting) : settings[s.type] || null;
    };
    room.surfaces = result.surfaces.map((s) => ({
        ...s,
        id: localId(),
        setting: bestSetting(s),
        protect: result.guard ? [] : protectShapes(result.objects),
        objectRaster: result.guard || null,
    }));
    room.serverMasks = null;
    room.serverGuard = null;
    room.geometry3d = null;
    room.objects = result.objects || [];
    room.baseObjects = result.objects || [];
    room.baseGuard = result.guard || null;
    room.localGuard = result.guard || null;
    room.cloudGuard = null;
    room.samGuard = null;
    room.samScope = null;
    room.ceilingGuard = null;
    room.cloudScope = null;
    room.localScope = null;
    room.cloudStats = null;
    $('aiMaskView').hidden = true;
    room.guard = result.guard || null;
    room.category = result.category || 'Custom room';
    $('roomMeta').textContent = room.category + ' · Foto sendiri';
    selectInitial();
    setEdit(false);
    setView('render');
    syncAll();
    schedule();
}
function setEngineUI() {
    let dot = $('aiStateDot');
    dot.classList.remove('verified', 'pending', 'failed', 'on');
    if (engine === 'cloudflare')
        dot.classList.add(
            cloudState === 'failed'
                ? 'failed'
                : cloudState === 'success' &&
                    (room?.cloudStats?.addedPixels ||
                        room?.cloudStats?.removedPixels)
                  ? 'verified'
                  : 'pending',
        );
    else if (engine === 'sam') dot.classList.add('pending');
    else if (engine === 'pro')
        dot.classList.add(
            proStatus === 'verified'
                ? 'verified'
                : proStatus === 'fallback'
                  ? 'failed'
                  : 'pending',
        );
    const labels = {
        'not-run': cloudVerified
            ? 'Cloudflare konek · foto belum diuji'
            : 'Cloudflare belum diuji',
        running: 'Cloudflare menganalisis foto…',
        success:
            room?.cloudStats?.addedPixels || room?.cloudStats?.removedPixels
                ? 'Cloudflare mask diterapkan'
                : 'Cloudflare respons diterima',
        failed: 'Cloudflare gagal · AI lokal',
    };
    $('engineStatusLabel').textContent =
        engine === 'cloudflare'
            ? labels[cloudState]
            : engine === 'pro' && proStatus === 'fallback'
              ? 'Pro · fallback'
              : engineLabel[engine];
    $('aiSettings').title = 'Engine aktif: ' + engineLabel[engine];
}
function formatOne(d) {
    if (!d) return 'Belum ada respons.';
    let lines = [
        ['Model', d.model],
        ['Request ID', d.requestId],
        ['HTTP upstream', d.httpStatus ?? 'Tidak ada respons'],
        ['Waktu', d.elapsedMs != null ? d.elapsedMs + ' ms' : null],
        ['Bentuk respons', d.resultShape],
        [
            'Output inferensi',
            d.receivedResponse ? 'Diterima' : 'Tidak dikenali',
        ],
        [
            'Kode Cloudflare',
            d.errorCodes?.length ? d.errorCodes.join(', ') : null,
        ],
        ['Kegagalan', d.failure],
        [
            'Penggunaan',
            d.usage && Object.keys(d.usage).length
                ? JSON.stringify(d.usage)
                : 'Tidak tersedia dari respons',
        ],
    ];
    return lines
        .filter((v) => v[1] != null)
        .map((v) => v.join(': '))
        .join('\n');
}
function formatDiagnostic() {
    return [
        'UJI KONEKSI CLOUDFLARE',
        formatOne(lastCheckDiagnostic),
        '',
        'ANALISIS FOTO ' +
            (cloudState === 'success'
                ? 'BERHASIL'
                : cloudState === 'failed'
                  ? 'GAGAL'
                  : cloudState === 'running'
                    ? 'BERJALAN'
                    : 'BELUM DIUJI'),
        formatOne(lastPhotoDiagnostic),
        '',
        'HYBRID VISION LOKAL',
        lastLocalStats
            ? JSON.stringify(lastLocalStats, null, 2)
            : 'Belum ada hasil.',
        '',
        'KONTRIBUSI MASK CLOUDFLARE',
        room?.cloudStats
            ? JSON.stringify(room.cloudStats, null, 2)
            : 'Belum ada kontur AI yang diterapkan.',
    ].join('\n');
}
function reportDiagnostic(d, route) {
    if (d) {
        lastDiagnostic = d;
        if (route === '/api/check') lastCheckDiagnostic = d;
        else if (route === '/api/analyze') lastPhotoDiagnostic = d;
    }
    const show = !!(
        lastCheckDiagnostic ||
        lastPhotoDiagnostic ||
        lastLocalStats
    );
    $('connectionDetails').hidden = !show;
    $('connectionDetails').textContent = formatDiagnostic();
    $('diagnosticsBtn').hidden = !show;
}
$('diagnosticsBtn').onclick = () => {
    $('diagnosticDetails').textContent = formatDiagnostic();
    $('diagnosticDialog').showModal();
};
$('closeDiagnostic').onclick = $('closeDiagnosticBottom').onclick = () =>
    closeModal('diagnosticDialog');
$('copyDiagnostic').onclick = async () => {
    try {
        await navigator.clipboard.writeText(formatDiagnostic());
        toast('Detail AI disalin.');
    } catch {
        toast('Tidak dapat menyalin. Pilih teks detail secara manual.');
    }
};
function getCloudBody() {
    return {
        ...(cfEnv
            ? {}
            : {
                  accountId: cfSession?.accountId || '',
                  token: cfSession?.token || '',
              }),
        model: cfModel,
    };
}
async function postApi(path, body, signal) {
    let r = await fetch(path, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal,
    });
    let result;
    try {
        result = await r.json();
    } catch {
        throw new Error(
            'Proxy Cloudflare tidak mengembalikan JSON (HTTP ' +
                r.status +
                ').',
        );
    }
    if (result.diagnostic) reportDiagnostic(result.diagnostic, path);
    if (!r.ok || result.ok === false) {
        let e = new Error(result.error || 'HTTP ' + r.status);
        e.appStatus = r.status;
        throw e;
    }
    return result;
}
async function refreshCloud() {
    try {
        const r = await fetch('/api/status', { cache: 'no-store' }),
            j = await r.json();
        if (j.version !== 6) throw Error('outdated');
        cfEnv = !!j.configured;
        isCloudReady = true;
        $('cloudEnv').textContent = cfEnv
            ? 'Secret Cloudflare tersedia di server.'
            : 'Proxy AI siap · masukkan kredensial akun untuk sesi ini.';
        for (let id of ['cfAccount', 'cfToken']) $(id).disabled = cfEnv;
    } catch {
        $('cloudEnv').textContent =
            'Proxy versi terbaru belum tersedia. Muat ulang aplikasi.';
        cfEnv = false;
        isCloudReady = false;
    }
}
function openAI() {
    document
        .querySelectorAll('input[name=engine]')
        .forEach((e) => (e.checked = e.value === engine));
    $('cloudConfig').hidden = engine !== 'cloudflare';
    $('cfAccount').value = cfSession?.accountId || '';
    $('cfToken').value = cfSession?.token || '';
    $('cfModel').value = cfModel;
    $('connectionResult').textContent =
        cloudVerified && !cloudFailed
            ? 'Uji visual berhasil untuk model ini.'
            : '';
    reportDiagnostic();
    $('aiDialog').showModal();
    refreshCloud();
}
$('aiSettings').onclick = openAI;
$('closeAI').onclick = $('cancelAI').onclick = () => {
    $('cfToken').value = '';
    closeModal('aiDialog');
};
document.querySelectorAll('input[name=engine]').forEach(
    (e) =>
        (e.onchange = () => {
            $('cloudConfig').hidden = e.value !== 'cloudflare';
        }),
);
function readCredentials() {
    let accountId = $('cfAccount').value.trim(),
        token = $('cfToken').value.trim(),
        model = $('cfModel').value;
    if (cfEnv) return { model };
    if (!/^[a-f0-9]{32}$/i.test(accountId) || token.length < 20) {
        toast('Masukkan Account ID dan API Token yang valid.');
        return null;
    }
    return { accountId, token, model };
}
function makeVisionTest() {
    const choices = [
            ['red', '#ea2525'],
            ['blue', '#2459eb'],
            ['green', '#209c48'],
        ],
        ch = choices[crypto.getRandomValues(new Uint8Array(1))[0] % 3],
        c = makeCanvas(96, 96),
        ctx = c.getContext('2d');
    ctx.fillStyle = ch[1];
    ctx.fillRect(0, 0, 96, 96);
    return { image: c.toDataURL('image/jpeg', 0.9), expectedColor: ch[0] };
}
let checking = false;
async function checkCloud(cred) {
    if (checking) return false;
    checking = true;
    $('testCloud').disabled = $('saveAI').disabled = true;
    $('connectionResult').textContent =
        'Menjalankan inferensi gambar uji di akun Cloudflare…';
    try {
        let result = await postApi(
            '/api/check',
            { ...cred, ...makeVisionTest() },
            AbortSignal.timeout(60000),
        );
        if (!result.visionVerified)
            throw Error('Uji visual tidak terkonfirmasi.');
        checkedCredentials = { ...cred };
        $('connectionResult').textContent =
            'Uji vision berhasil · ' +
            modelLabel[cred.model] +
            '. Cloudflare memberikan jawaban warna yang benar.';
        return true;
    } catch (e) {
        checkedCredentials = null;
        $('connectionResult').textContent = 'Uji gagal: ' + e.message;
        return false;
    } finally {
        checking = false;
        $('testCloud').disabled = $('saveAI').disabled = false;
    }
}
$('testCloud').onclick = () => {
    let cred = readCredentials();
    if (cred) checkCloud(cred);
};
$('saveAI').onclick = async () => {
    let v = document.querySelector('input[name=engine]:checked').value;
    if (v === 'cloudflare') {
        let cred = readCredentials();
        if (!cred) return;
        const same =
            checkedCredentials &&
            Object.keys(cred).every((k) => checkedCredentials[k] === cred[k]) &&
            Object.keys(checkedCredentials).length === Object.keys(cred).length;
        if (!same && !(await checkCloud(cred))) return; // No fake green state, no silent activation.
        cfModel = cred.model;
        cfSession = cfEnv ? null : cred;
        cloudVerified = true;
        cloudFailed = false;
        cloudState = 'not-run';
    } else {
        cfSession = null;
        cloudVerified = false;
        cloudFailed = false;
        cloudState = 'not-run';
        checkedCredentials = null;
    }
    engine = v;
    setEngineUI();
    $('cfToken').value = '';
    closeModal('aiDialog');
    toast('Engine: ' + engineLabel[engine]);
    if (room?.custom) analyzeCustom(true);
};
function prepareSmallImage(c, max = 850) {
    let scale = Math.min(1, max / Math.max(c.width, c.height)),
        sm = makeCanvas(
            Math.round(c.width * scale),
            Math.round(c.height * scale),
        );
    sm.getContext('2d').drawImage(c, 0, 0, sm.width, sm.height);
    return sm;
}
function mergeRaster(a, b) {
    if (!a) return b;
    if (!b) return a;
    let w = Math.max(a.w, b.w),
        h = Math.max(a.h, b.h),
        aa = atob(a.data),
        bb = atob(b.data),
        out = new Uint8Array(w * h);
    for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++)
            out[y * w + x] = Math.max(
                aa.charCodeAt(
                    (((y * a.h) / h) | 0) * a.w + (((x * a.w) / w) | 0),
                ),
                bb.charCodeAt(
                    (((y * b.h) / h) | 0) * b.w + (((x * b.w) / w) | 0),
                ),
            );
    return { w, h, data: WSMask.encode(out) };
}
function setGuard(objects, guard, ids, layer = 'local', authority = null) {
    if (
        !room?.custom ||
        editing ||
        ids?.some((id, i) => room.surfaces[i]?.id !== id) ||
        room.surfaces.some((s) => s.brush?.length)
    )
        return;
    if (layer === 'local' && guard) {
        room.localGuard = guard;
        room.localScope = authority;
    }
    if (layer === 'sam' && guard) {
        room.samGuard = guard;
        room.samScope = authority;
    }
    if (layer === 'cloud' && guard) {
        room.cloudGuard = guard;
        room.cloudScope = authority;
    }
    const localGuard = mergeRaster(room.localGuard, room.samGuard),
        localScope = mergeRaster(room.localScope, room.samScope);
    let layers = [
        localGuard,
        room.cloudGuard,
        localScope,
        room.cloudScope,
        room.ceilingGuard,
    ].filter(Boolean);
    if (!layers.length) return;
    let w = Math.max(...layers.map((a) => a.w)),
        h = Math.max(...layers.map((a) => a.h)),
        read = (r) => {
            if (!r) return null;
            let bytes = atob(r.data),
                out = new Uint8Array(w * h);
            for (let y = 0; y < h; y++)
                for (let x = 0; x < w; x++)
                    out[y * w + x] = bytes.charCodeAt(
                        (((y * r.h) / h) | 0) * r.w + (((x * r.w) / w) | 0),
                    );
            return out;
        };
    // Mode Pro: heuristik CV dan browser tidak ikut menentukan mask objek.
    let out = room.serverGuard
            ? read(room.serverGuard)
            : WSFusion.combine(
                  read(room.baseGuard),
                  read(room.cloudGuard),
                  read(room.cloudScope),
                  read(localGuard),
                  read(localScope),
                  w,
                  h,
              ),
        ceiling = read(room.ceilingGuard);
    if (ceiling)
        for (let i = 0; i < out.length; i++)
            out[i] = Math.max(out[i], ceiling[i]);
    let fused = { w, h, data: WSMask.encode(out) };
    for (let s of room.surfaces) {
        s.protect = [];
        s.objectRaster = fused;
        delete s.cache;
    }
    room.guard = fused;
    room.objects = objects || room.objects || [];
    syncAll();
    schedule();
}
function applyGeometry(v, ids) {
    if (
        !room?.custom ||
        editing ||
        ids?.some((id, i) => room.surfaces[i]?.id !== id) ||
        room.surfaces.some((s) => s.brush?.length)
    )
        return;
    if (!v || v.previous.length !== v.adjusted.length) return;
    const change = (arr) =>
        arr?.map((p) => {
            let j = v.previous.findIndex(
                (q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < 0.0001,
            );
            return j >= 0 ? v.adjusted[j].slice() : p;
        }) || arr;
    for (let s of room.surfaces) {
        s.poly = change(s.poly);
        s.quad = change(s.quad);
        s.seed = WSDetection.bestSeed(s.poly, s.holes || [], s.type);
        delete s.cache;
    }
    syncAll();
    schedule();
}
// Piksel bidang diambil dari mask server; bidang browser hanya membagi dinding kiri-kanan.
function refineWithServer(plane, planes) {
    const server = room.serverMasks?.[plane.type];
    if (!server) return plane.raster || null;
    const { w, h } = server,
        data = atob(server.data),
        span = (p) => {
            const xs = p.poly.map((q) => q[0]);
            return [Math.min(...xs), Math.max(...xs)];
        },
        same = planes
            .filter((p) => p.type === plane.type)
            .sort((a, b) => span(a)[0] + span(a)[1] - span(b)[0] - span(b)[1]),
        k = same.indexOf(plane),
        cut = (i) => (span(same[i])[1] + span(same[i + 1])[0]) / 2,
        x0 = k > 0 ? Math.round(cut(k - 1) * w) : 0,
        x1 = k < same.length - 1 ? Math.round(cut(k) * w) : w,
        out = new Uint8Array(w * h);
    for (let y = 0; y < h; y++)
        for (let x = x0; x < x1; x++)
            out[y * w + x] = data.charCodeAt(y * w + x);
    return { w, h, data: WSMask.encode(out) };
}
// Ganti tepi atas yang bergerigi dengan garis lurus hasil deteksi pojok.
function snapCeiling(wallData, found) {
    const { w, h, edges, walls } = found,
        guard = room.serverGuard?.w === w ? atob(room.serverGuard.data) : null,
        wall = Uint8Array.from(wallData, (c) => c.charCodeAt(0)),
        ceiling = new Uint8Array(w * h),
        tol = Math.round(h * 0.015);
    walls.forEach((v, i) => {
        const [[ax, ay], [bx, by]] = v.quad;
        for (let x = Math.round(edges[i]); x < Math.round(edges[i + 1]); x++) {
            const line = (ay + ((by - ay) * ((x + 0.5) / w - ax)) / (bx - ax)) * h;
            let near = false;
            for (let y = Math.max(0, Math.floor(line)); y < Math.min(h, line + 2 * tol); y++)
                near ||= wall[y * w + x] > 127;
            for (let y = 0; y < Math.min(h, line + tol); y++) {
                const k = y * w + x,
                    below = clamp(y + 1 - line, 0, 1); // anti-alias satu piksel
                ceiling[k] = Math.round(255 * (1 - below));
                if (below < 1) wall[k] = Math.round(wall[k] * below);
                if (near && below > 0 && !(guard && guard.charCodeAt(k) > 127))
                    wall[k] = Math.round(255 * below);
            }
        }
    });
    room.ceilingGuard = { w, h, data: WSMask.encode(ceiling) };
    return wall;
}
// Dinding dan lantai dibangun dari pojok hasil garis ceiling; null = pakai bidang browser.
function planesFromCorners(planes) {
    const wall = room.serverMasks?.wall,
        found =
            WSCorners.fitWall(wall, room.serverGuard) ||
            WSCorners.fit(
                room.ceilingGuard,
                room.serverMasks?.floor,
                room.serverGuard,
            );
    console.log(
        '[WS CORNERS v4] ' +
            (found
                ? 'pojok di x = ' + found.edges.map(Math.round).join(', ')
                : wall
                  ? 'garis tidak meyakinkan, pakai cara lama'
                  : 'mask dinding server tidak ada'),
    );
    if (!found || !wall || wall.w !== found.w || wall.h !== found.h)
        return null;
    const { w, h, edges, walls } = found,
        data = snapCeiling(atob(wall.data), found),
        walled = walls.map((v, i) => {
            const out = new Uint8Array(w * h);
            for (let y = 0; y < h; y++)
                for (
                    let x = Math.round(edges[i]);
                    x < Math.round(edges[i + 1]);
                    x++
                )
                    out[y * w + x] = data[y * w + x];
            const poly = v.quad.map((p) => p.map((n) => clamp(n, 0, 1)));
            return {
                id: 'wall-face-' + (i + 1),
                name: 'Wall ' + (i + 1) + '/' + walls.length,
                type: 'wall',
                poly,
                quad: v.quad,
                meters: v.meters,
                seed: WSDetection.bestSeed(poly, [], 'wall'),
                raster: { w, h, data: WSMask.encode(out) },
                cornersApplied: true,
            };
        });
    const first = walls[0].quad,
        last = walls.at(-1).quad,
        // Perpanjang garis lantai dinding samping sampai tepi bawah foto.
        down = (top, low) =>
            low[1] - top[1] > 0.01
                ? [
                      top[0] +
                          ((1 - top[1]) / (low[1] - top[1])) *
                              (low[0] - top[0]),
                      1,
                  ]
                : null;
    const floors = planes
        .filter((p) => p.type !== 'wall')
        .map((p) => {
            if (p.type !== 'floor') return p;
            let quad = p.quad;
            if (walls.length === 3) {
                const tl = walls[1].quad[3],
                    tr = walls[1].quad[2],
                    br = down(tr, last[2]),
                    bl = down(tl, first[3]);
                if (br && bl) quad = [tl, tr, br, bl];
            }
            return {
                ...p,
                quad,
                meters:
                    walls.length === 3
                        ? [walls[1].meters[0], walls[0].meters[0]]
                        : p.meters,
                raster: room.serverMasks.floor,
                cornersApplied: true,
            };
        });
    return [...walled, ...floors];
}
// Wall faces follow the 3D planes, so the face buttons match the real walls.
function applyGeometryFaces() {
    const all = room?.serverMasks?.wall,
        old = (room?.surfaces || []).filter((s) => s.type === 'wall');
    if (!all || !old.length || !room.geometry3d) return false;
    const bytes = (r) => Uint8Array.from(atob(r.data), (c) => c.charCodeAt(0)),
        { w, h } = all,
        faces = WSGeometry3D.splitByPlane(bytes(all), w, h, room.geometry3d);
    if (!faces.length) return false;
    const before = old.map((s) =>
            s.raster && s.raster.w === w && s.raster.h === h ? bytes(s.raster) : null,
        ),
        // The old face that shares the most pixels hands over its material.
        match = (mask) => {
            let best = 0,
                score = -1;
            before.forEach((m, i) => {
                if (!m) return;
                let n = 0;
                for (let p = 0; p < mask.length; p++) if (mask[p] > 127 && m[p] > 127) n++;
                if (n > score) [best, score] = [i, n];
            });
            return old[best];
        },
        current = currentSurface(),
        walls = faces.map(({ mask, box: [x0, y0, x1, y1] }, i) => {
            const source = match(mask),
                quad = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]],
                raster = { w, h, data: WSMask.encode(mask) };
            return {
                ...source,
                id: 'wall-plane-' + (i + 1),
                name: 'Wall ' + (i + 1) + '/' + faces.length,
                poly: quad,
                quad: quad.map((p) => [...p]),
                holes: [],
                raster,
                seed: seedFromRaster(raster, [(x0 + x1) / 2, (y0 + y1) / 2]),
                requiresCalibration: false,
                manualPerspective: false,
                cornersApplied: true,
                cache: null,
            };
        });
    const others = room.surfaces.filter((s) => s.type !== 'wall');
    let next = others.indexOf(current);
    if (current?.type === 'wall') {
        const source = old.indexOf(current);
        next = Math.max(0, walls.findIndex((s) => match(bytes(s.raster)) === old[source]));
    } else next = walls.length + Math.max(0, next);
    room.surfaces = [...walls, ...others];
    selected = next;
    return true;
}
function applyDiscoveredPlanes(planes, ids) {
    if (
        !room?.custom ||
        room.cloudPlanesApplied ||
        editing ||
        !Array.isArray(planes) ||
        !planes.length ||
        ids?.some((id, i) => room.surfaces[i]?.id !== id)
    )
        return false;

    const wallSetting =
            room.surfaces.find((s) => s.type === 'wall')?.setting || null,
        activeId = currentSurface()?.id;
    const counters = {};

    // With 3D planes the server already owns corners and edges.
    const cornerPlanes = room.geometry3d ? null : planesFromCorners(planes),
        wallCount = (items) => items.filter((s) => s.type === 'wall').length,
        chosenPlanes = cornerPlanes && wallCount(cornerPlanes) > wallCount(planes)
            ? cornerPlanes
            : planes;
    const discovered = chosenPlanes.map((s) => {
        counters[s.type] = (counters[s.type] || 0) + 1;
        const raster = s.cornersApplied ? s.raster : refineWithServer(s, chosenPlanes);
        return {
            ...s,
            id: s.id || localId(),
            name:
                s.name ||
                (surfaceNames[s.type] || s.type) + ' ' + counters[s.type],
            meters: s.meters || (s.type === 'floor' ? [3.5, 3.5] : [3.2, 2.6]),
            holes: s.holes || [],
            raster,
            seed: seedFromRaster(raster, s.seed),
            requiresCalibration: raster ? false : s.requiresCalibration,
            setting: s.type === 'wall' ? wallSetting : null,
            protect:
                s.protect ||
                (room.guard ? [] : protectShapes(room.objects || [])),
            objectRaster:
                room.guard || s.objectRaster || room.baseGuard || null,
            cache: null,
        };
    });
    const coverage = (s) => {
        if (!s.raster) return null;
        const bytes = atob(s.raster.data);
        let count = 0;
        for (let i = 0; i < bytes.length; i++) if (bytes.charCodeAt(i) > 127) count++;
        return count / bytes.length;
    };
    const largestWall = Math.max(0, ...discovered.filter((s) => s.type === 'wall').map((s) => coverage(s) || 0));
    room.surfaces = discovered.filter((s) => {
        if (s.type !== 'wall' || !s.raster || !largestWall) return true;
        return coverage(s) >= Math.max(0.0001, largestWall * 0.005);
    });
    const walls = room.surfaces.filter((s) => s.type === 'wall');
    walls.forEach((s, i) => { s.name = `Wall ${i + 1}/${walls.length}`; });

    selected = Math.max(
        0,
        room.surfaces.findIndex((s) => s.id === activeId),
    );
    applyGeometryFaces();
    syncAll();
    schedule();
    return true;
}
function statusPrefix() {
    return engine === 'cloudflare'
        ? cloudState === 'success'
            ? room?.cloudStats?.addedPixels || room?.cloudStats?.removedPixels
                ? 'Cloudflare ' +
                  room.cloudStats.cloudContours +
                  ' kontur diterapkan · '
                : 'Cloudflare respons diterima (mask belum terkonfirmasi) · '
            : cloudState === 'failed'
              ? 'Cloudflare gagal' +
                (room?.cloudStats?.error
                    ? ': ' + room.cloudStats.error.slice(0, 90)
                    : '') +
                ' · hasil lokal · '
              : 'Cloudflare berjalan paralel · '
        : '';
}
function statsLabel(v) {
    if (v?.engine === 'segformer-ade20k') {
        return [
            'SegFormer ADE20K',
            v.depth ? 'Depth Anything V2' : null,
            v.wallFaces ? `${v.wallFaces} bidang dinding` : null,
        ]
            .filter(Boolean)
            .join(' + ');
    }
    return (
        [
            v.detector ? 'YOLOS' : null,
            v.panoptic === true ? 'DETR panoptic' : null,
            v.sam ? 'SlimSAM' : null,
            v.depth ? 'Depth Anything' : null,
            v.semantic ? 'Semantic planes' : null,
        ]
            .filter(Boolean)
            .join(' + ') || 'CV'
    );
}
function runSam(ticket) {
    if (!room?.custom || !room.surfaces.length) return;
    cancelSeg();
    analysisPending.local = true;
    analysisStatus(
        statusPrefix() + 'Hybrid Vision memuat model…',
        true,
        cloudState === 'failed' ? 'error' : '',
    );
    const w = (segWorker = new Worker('seg-worker.js?v=20', {
        type: 'module',
    }));

    let ids = room.surfaces.map((s) => s.id);
    let surfaces = room.surfaces.map((s) => ({
        id: s.id,
        name: s.name,
        type: s.type,
        poly: s.poly,
        quad: s.quad,
        meters: s.meters,
        holes: s.holes || [],
        seed: s.seed || WSDetection.bestSeed(s.poly, s.holes || [], s.type),
    }));
    let objects = room.objects || [];
    segTimer = setTimeout(() => {
        if (ticket === roomTicket) {
            cancelSeg();
            analysisPending.local = false;
            analysisStatus(
                statusPrefix() +
                    'Batas waktu AI lokal; mask terbaik yang tersedia dipertahankan.',
                false,
                cloudState === 'failed' ? 'error' : '',
            );
            settleAnalysis();
        }
    }, 300000);
    w.onmessage = (e) => {
        if (ticket !== roomTicket || w !== segWorker) return;
        let v = e.data;
        if (v.stats) {
            lastLocalStats = v.stats;
            reportDiagnostic();
        }
        const prefix = statusPrefix(),
            state =
                cloudState === 'failed'
                    ? 'error'
                    : cloudState === 'success' &&
                        (room?.cloudStats?.addedPixels ||
                            room?.cloudStats?.removedPixels)
                      ? 'confirmed'
                      : '';
        if (v.kind === 'progress')
            analysisStatus(
                prefix +
                    v.stage +
                    ' memuat model ' +
                    (v.percent || 0) +
                    '% · foto tetap lokal.',
                true,
                state,
            );
        else if (v.kind === 'stage')
            analysisStatus(prefix + v.message, true, state);
        else if (v.kind === 'geometry') {
            applyGeometry(v.geometry, ids);
        } else if (v.kind === 'planes') {
            console.log('[PLANES] Before discovery');

            console.table(
                room.surfaces.map((s) => ({
                    name: s.name,
                    type: s.type,
                    seed: s.seed,
                })),
            );

            console.log('[PLANES] Worker output');

            console.table(
                v.surfaces.map((s) => ({
                    name: s.name,
                    type: s.type,
                    seed: s.seed,
                    raster: !!s.raster,
                })),
            );

            const applied = applyDiscoveredPlanes(v.surfaces, ids);

            if (applied) {
                ids = room.surfaces.map((s) => s.id);

                console.log('[PLANES] After discovery');

                debugPlanes();
            }
        } else if (v.kind === 'guard' || v.kind === 'done') {
            if (v.stages) room.debugMasks = { ...v.stages, final: v.guard };
            setGuard(v.objects, v.guard, ids, 'local', v.authority || null);
            analysisStatus(
                prefix +
                    statsLabel(v.stats) +
                    ' · ' +
                    v.objects.length +
                    ' kandidat objek · ' +
                    (v.kind === 'done'
                        ? 'Mask akhir tersedia · periksa kontur.'
                        : 'Mask sementara · kalibrasi berlanjut…'),
                v.kind !== 'done',
                state,
            );
            if (v.kind === 'done') {
                cancelSeg();
                analysisPending.local = false;
                if (engine === 'pro' && v.objects.length)
                    refineSam2Guard(ticket, v.objects, ids);
                if (cloudState === 'running')
                    analysisStatus(
                        'Mask lokal tersedia · Cloudflare masih menganalisis foto…',
                        true,
                    );
                settleAnalysis();
            }
        } else if (v.kind === 'error') {
            analysisStatus(prefix + v.message, false, state);
            cancelSeg();
            analysisPending.local = false;
            settleAnalysis();
        }
    };
    w.onerror = () => {
        if (ticket === roomTicket) {
            analysisStatus(
                statusPrefix() +
                    'Model lokal tidak tersedia; gunakan koreksi mask.',
                false,
                cloudState === 'failed' ? 'error' : '',
            );
            cancelSeg();
            analysisPending.local = false;
            settleAnalysis();
        }
    };
    prepareSmallImage(roomImage, 900).toBlob(
        (blob) => {
            if (blob && ticket === roomTicket && w === segWorker)
                w.postMessage({ id: ticket, image: blob, surfaces, objects, serverWall: room.serverMasks?.wall || null });
        },
        'image/jpeg',
        0.96,
    );
}
async function refineSam2Guard(ticket, objects, ids, layer = 'sam') {
    try {
        analysisStatus('SAM2 · menyempurnakan kontur objek terdeteksi…', true);
        const body = {
            image: prepareSmallImage(roomImage, 1280).toDataURL(
                'image/jpeg',
                0.96,
            ),
            objects: objects.slice(0, 12),
            surfaces: room.surfaces.map(
                ({ type, poly, quad, meters, holes }) => ({
                    type,
                    poly,
                    quad,
                    meters,
                    holes,
                }),
            ),
        };
        const response = await fetch('/api/vision/analyze', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(body),
            signal: AbortSignal.timeout(1200000),
        });
        const result = await response.json();
        if (!response.ok || !result.ok)
            throw Error(result.error || 'SAM2 gagal');
        if (ticket !== roomTicket) return;
        if (
            layer === 'cloud' &&
            (!result.guard || !(result.stats?.acceptedObjects > 0))
        )
            return false;
        if (result.guard)
            setGuard(
                result.objects,
                result.guard,
                ids,
                layer,
                result.authority,
            );
        if (layer === 'cloud') {
            const bytes = atob(result.guard.data);
            let pixels = 0;
            for (let i = 0; i < bytes.length; i++)
                if (bytes.charCodeAt(i) > 127) pixels++;
            room.cloudStats.cloudContours = result.stats.acceptedObjects;
            room.cloudStats.guardPixels = pixels;
            console.log('[CLOUD SAM MASK]', {
                width: result.guard.w,
                height: result.guard.h,
                pixels,
            });
        }
        lastLocalStats = {
            ...lastLocalStats,
            requestedEngine: 'pro',
            actualEngine: 'segformer-ade20k + depth-anything-v2 + sam2',
            sam2: result.stats,
        };
        reportDiagnostic();
        analysisStatus(
            'SAM2 · ' +
                (result.stats?.acceptedObjects || 0) +
                ' mask objek tervalidasi diterapkan.',
            false,
            'confirmed',
        );
        return !!result.guard;
    } catch (error) {
        if (ticket !== roomTicket) return false;
        lastLocalStats = {
            ...lastLocalStats,
            sam2Error: String(error.message).slice(0, 160),
        };
        reportDiagnostic();
        analysisStatus(
            'SAM2 tidak tersedia; guard lokal dipertahankan.',
            false,
            'error',
        );
    }
}
function applyCloudPlanes(result) {
    const hybrid = WSDetection.mergeCloudSurfaces(
        { surfaces: room.surfaces },
        result,
    );
    if (!hybrid.accepted.length) return hybrid;
    room.cloudPlanesApplied = true;
    const activeId = currentSurface()?.id;
    room.surfaces = hybrid.surfaces.map((s) => ({
        ...s,
        id: s.id || localId(),
        setting: s.setting || null,
        protect: s.protect || [],
        objectRaster: room.guard || s.objectRaster || room.baseGuard || null,
        cache: null,
    }));
    const at = room.surfaces.findIndex((s) => s.id === activeId);
    selected =
        at >= 0
            ? at
            : Math.max(
                  0,
                  room.surfaces.findIndex((s) => s.type === 'floor'),
              );
    syncAll();
    schedule();
    return hybrid;
}
async function cloudGuardHints(result, ticket) {
    if (!room?.custom || editing || ticket !== roomTicket) return false;
    const planeMerge = applyCloudPlanes(result);

    console.log('[CLOUD FULL RESPONSE]', JSON.stringify(result));

    console.table(
        (result.objects || []).map((o) => ({
            label: o.label,
            confidence: o.confidence,
            score: o.score,
            box: JSON.stringify(o.box),
            accepted: o.confidence >= 0.65 && !!o.box,
        })),
    );

    const hints = (result.objects || [])
        .filter((o) => o.confidence >= 0.65 && o.box)
        .map((o) => ({
            ...o,
            source: 'cloudflare',
            score: o.confidence,
        }));
    // Cloud rectangles are prompts only. Never rasterize them as object masks.
    room.cloudStats = {
        returnedObjects: hints.length,
        returnedPolygons: hints.filter((o) => o.poly).length,
        cloudContours: 0,
        addedPixels: 0,
        removedPixels: 0,
        planesAccepted: planeMerge.accepted,
    };
    console.log('[CLOUD PROMPTS]', JSON.stringify(hints));
    if (!hints.length) return false;
    const ok = await refineSam2Guard(ticket, hints, null, 'cloud');
    if (ticket !== roomTicket) return false;
    if (ok) $('aiMaskView').hidden = false;
    room.cloudStats.planesAccepted = planeMerge.accepted;
    reportDiagnostic();
    setEngineUI();
    room.category = result.category || room.category;
    $('roomMeta').textContent = room.category + ' · Foto sendiri';
    return ok;
}
async function runPro(ticket) {
    const ids = room.surfaces.map((s) => s.id);
    analysisPending.local = true;
    proStatus = 'pending';
    setEngineUI();
    try {
        const health = await fetch('/api/vision/health', {
            signal: AbortSignal.timeout(2500),
        }).then((r) => r.json());
        if (!health.ok) throw Error(health.error || 'Sidecar belum berjalan');
        if (!health.revision || health.revision === 'unknown')
            throw Error(
                'Sidecar Local Vision Pro tidak dapat memverifikasi revisi Git. Jalankan dari checkout proyek.',
            );
        if (ticket !== roomTicket) return;
        analysisStatus(
            'Local Vision Pro · deteksi objek, SAM2, kedalaman & garis struktur… (unduhan pertama dapat lama)',
            true,
        );
        let body = {
            image: prepareSmallImage(roomImage, 1280).toDataURL(
                'image/jpeg',
                0.96,
            ),
            surfaces: room.surfaces.map(
                ({ type, poly, quad, meters, seed, holes }) => ({
                    type,
                    poly,
                    quad,
                    meters,
                    seed,
                    holes,
                }),
            ),
            baseGuard: room.baseGuard,
            objects: room.objects || [],
        };
        let resp = await fetch('/api/vision/analyze', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(body),
            signal: AbortSignal.timeout(1200000),
        });
        let v = await resp.json();
        if (!resp.ok || !v.ok) throw Error(v.error || 'Analisis lokal gagal');
        if (
            ticket !== roomTicket ||
            editing ||
            room.surfaces.some((s, i) => s.id !== ids[i] || s.brush?.length)
        )
            return;
        const experimentalPlanes =
            localStorage.getItem('ws.experimentalPlaneDiscovery') === '1';
        if (experimentalPlanes && v.planes?.length) {
            let previous = room.surfaces,
                byType = (t) =>
                    previous.find((s) => s.type === t)?.setting || null;
            room.surfaces = v.planes.map((p, i) => ({
                id: p.id,
                name: (surfaceNames[p.type] || p.type) + ' ' + (i + 1),
                type: p.type,
                poly: p.poly,
                quad: p.quad,
                holes: [],
                meters: [3.2, 2.6],
                seed: WSDetection.bestSeed(p.poly, [], p.type),
                setting: byType(p.type),
                source: 'local-plane',
                confidence: p.confidence,
                plane: p.plane,
                normal: p.normal,
                residual: p.residual,
                neighbors: p.neighbors,
                raster: p.mask,
                objectRaster: null,
            }));
            selected = Math.max(
                0,
                room.surfaces.findIndex((s) => s.type === 'floor'),
            );
            activeGroup = null;
        } else if (v.polygons?.length === room.surfaces.length) {
            for (let i = 0; i < room.surfaces.length; i++) {
                let s = room.surfaces[i];
                s.poly = v.polygons[i];
                s.seed = WSDetection.bestSeed(s.poly, s.holes || [], s.type);
                if (s.referenceMeters) s.meters = s.referenceMeters.slice();
            }
        }
        const geometry = WSGeometry.calibrate(
            room.surfaces,
            v.lines || [],
            WSDetection.inside,
        );
        if (v.ceilingMask) room.ceilingGuard = v.ceilingMask;
        room.serverGuard = v.guard || null;
        room.geometry3d = v.geometry3d || null;
        room.surfaces.forEach((s) => delete s.cache);
        if (v.guard)
            setGuard(
                v.objects,
                v.guard,
                experimentalPlanes && v.planes?.length ? null : ids,
                'sam',
                v.authority,
            );
        // Surface masks are a separate confidence-gated channel (not object masks).
        room.serverMasks = {};
        room.surfaces.forEach((s, i) => {
            const m = v.surfaceMasks?.[i];
            if (m)
                room.serverMasks[s.type] = mergeRaster(
                    room.serverMasks[s.type],
                    m,
                );
        });
        if (v.surfaceMasks?.length === room.surfaces.length)
            for (let i = 0; i < room.surfaces.length; i++) {
                let s = room.surfaces[i],
                    semanticPlane = ['wall', 'floor'].includes(s.type),
                    quality = v.stats?.surfaceQuality?.[i];
                s.analysisConfidence = quality?.confidence ?? null;
                if (v.surfaceMasks[i] && quality?.accepted) {
                    s.raster = v.surfaceMasks[i];
                    s.seed = seedFromRaster(s.raster, s.seed);
                    s.requiresCalibration = false;
                } else if (semanticPlane) {
                    s.requiresCalibration = true;
                    s.setting = null;
                }
                delete s.cache;
            }
        applyGeometryFaces();
        lastLocalStats = {
            ...v.stats,
            geometry,
            planeDiscovery: {
                available: v.planes?.length || 0,
                active: experimentalPlanes,
            },
            webgl: {
                supported: !!globalThis.WSWebGL?.supported?.(),
                validated: !!globalThis.WSWebGL?.validate?.(v.planes || []),
            },
        };
        proStatus = v.stats?.models?.sam2 ? 'verified' : 'fallback';
        setEngineUI();
        reportDiagnostic();
        syncAll();
        schedule();
        let modelWarning = v.stats?.models?.semantic
            ? ''
            : ' · Semantic ceiling tidak tersedia; bidang wall/floor dikunci sampai mask dikoreksi.';
        analysisStatus(
            'Local Vision ' +
                (v.stats?.models?.sam2 ? 'Pro' : 'CV') +
                ' · ' +
                (v.stats?.acceptedObjects || 0) +
                ' siluet objek diterapkan · ' +
                (geometry.applied
                    ? 'perspektif bersama dikalibrasi'
                    : 'perspektif estimasi') +
                modelWarning +
                (v.stats?.warnings?.length
                    ? ' · sebagian model tidak tersedia, lihat Detail AI.'
                    : ''),
            false,
            v.stats?.warnings?.length ? 'error' : 'confirmed',
        );
        analysisStatus(
            'SAM2 selesai · Hybrid Vision memisahkan face dinding dan lantai…',
            true,
        );
        runSam(ticket);
    } catch (e) {
        if (ticket !== roomTicket) return;
        let message = String(e.message);
        lastLocalStats = { proError: message };
        proStatus = 'fallback';
        setEngineUI();
        reportDiagnostic();
        if (message.includes('versi lama')) {
            for (let s of room.surfaces)
                if (['wall', 'floor'].includes(s.type)) {
                    s.requiresCalibration = true;
                    s.setting = null;
                }
            syncAll();
            schedule();
            analysisPending.local = false;
            analysisStatus(message, false, 'error');
            settleAnalysis();
            return;
        }
        analysisStatus(
            'Local Vision Pro belum tersedia: ' +
                message.slice(0, 100) +
                ' · beralih ke Hybrid Vision.',
            true,
            'error',
        );
        runSam(ticket);
    }
}
async function analyzeCustom(keep = false) {
    if (!room?.custom) return;
    const ticket = ++roomTicket;
    cancelSeg();
    analysisPending = { local: false, cloud: false };
    cloudState = 'not-run';
    lastPhotoDiagnostic = null;
    lastLocalStats = null;
    room.cloudPlanesApplied = false;
    room.debugMasks = null;
    setAnalysisGate(true, 'Menyiapkan foto untuk pemindaian…');
    setEngineUI();
    analysisStatus('Mendeteksi garis dan bidang ruangan…', true);
    await new Promise(requestAnimationFrame);
    try {
        let local = WSDetection.auto(roomImage);
        installAnalysis(local, keep);
        lastLocalStats = { geometry: local.geometry, cv: local.refinement };
        reportDiagnostic();
        analysisStatus(
            'CV lokal · ' +
                local.surfaces.length +
                ' bidang · ' +
                (local.refinement?.refinedObjects || 0) +
                ' kontur diperhalus.',
        );
    } catch {
        analysisStatus(
            'Deteksi otomatis belum berhasil. Gunakan Edit mask untuk koreksi.',
            false,
            'error',
        );
        setAnalysisGate(false);
        return;
    }
    if (engine === 'local') {
        analysisStatus(
            'CV lokal selesai · periksa batas sebelum menerapkan material.',
            false,
            'confirmed',
        );
        setAnalysisGate(false);
        return;
    }
    if (engine === 'pro') {
        await runPro(ticket);
        return;
    }
    if (engine === 'sam') {
        runSam(ticket);
        return;
    }
    if (engine === 'cloudflare') {
        if (!cloudVerified || (!cfSession && !cfEnv)) {
            cloudState = 'failed';
            cloudFailed = true;
            room.cloudStats = {
                error: 'Kredensial Cloudflare belum tervalidasi.',
            };
            setEngineUI();
            runSam(ticket);
            return;
        }
        cloudFailed = false;
        cloudState = 'running';
        analysisPending.cloud = true;
        setEngineUI();
        runSam(ticket);
        try {
            let image = prepareSmallImage(roomImage, 768).toDataURL(
                    'image/jpeg',
                    0.84,
                ),
                resp = await postApi(
                    '/api/analyze',
                    { image, ...getCloudBody() },
                    AbortSignal.timeout(85000),
                );
            if (ticket !== roomTicket) return;
            let result = WSDetection.validate(resp.analysis);
            if (!result)
                throw new Error(
                    'Output model tidak memiliki bidang yang valid',
                );
            cloudState = 'success';
            cloudVerified = true;
            const applied = await cloudGuardHints(result, ticket);
            if (ticket !== roomTicket) return;
            setEngineUI();
            analysisPending.cloud = false;
            analysisStatus(
                (applied
                    ? 'Cloudflare ' +
                      room.cloudStats.cloudContours +
                      ' kontur terintegrasi · ' +
                      (room.cloudStats.guardPixels || 0) +
                      ' piksel mask SAM2.'
                    : 'Cloudflare merespons; tidak ada piksel baru yang lolos validasi mask.') +
                    (segWorker ? ' · Model lokal masih berjalan.' : ''),
                !!segWorker,
                applied ? 'confirmed' : '',
            );
            settleAnalysis();
        } catch (e) {
            if (ticket === roomTicket) {
                const error = String(e.message).slice(0, 180);
                cloudState = 'failed';
                cloudFailed = true;
                analysisPending.cloud = false;
                room.cloudStats = { error, fallback: 'hybrid-local' };
                setEngineUI();
                analysisStatus(
                    'Cloudflare gagal: ' +
                        String(e.message).slice(0, 115) +
                        ' · ' +
                        (segWorker
                            ? 'Hybrid Vision tetap berjalan.'
                            : 'Mask lokal dipertahankan.'),
                    !!segWorker,
                    'error',
                );
                settleAnalysis();
            }
        }
    }
}
$('reanalyze').onclick = () => analyzeCustom(true);
(async () => {
    try {
        sheets = await Promise.all(
            [
                'assets/rooms.webp',
                'assets/rooms2.webp',
                'assets/rooms3.webp',
            ].map(loadImg),
        );
        loadTemplate(0);
        renderRoomGallery();
        setEngineUI();
        refreshCloud();
    } catch (e) {
        console.error(e);
        $('loading').textContent =
            'Tidak dapat memuat template. Silakan upload foto.';
    }
})();

window.debugPlanes = function () {
    if (!room) return;

    console.table(
        room.surfaces.map((s, i) => ({
            index: i,
            id: s.id,
            name: s.name,
            type: s.type,
            seedX: s.seed?.[0],
            seedY: s.seed?.[1],
            raster: !!s.raster,
            polygon: s.poly?.length,
            calibration: s.requiresCalibration,
        })),
    );
};

// Tombol "Atur pojok" atau Alt+klik: pindahkan pojok dinding terdekat ke titik itu.
let pickingCorner = false;
function moveCorner(x) {
    const walls = (room?.surfaces || [])
        .filter((s) => s.type === 'wall' && s.quad?.length === 4)
        .sort((a, b) => a.quad[0][0] + a.quad[1][0] - b.quad[0][0] - b.quad[1][0]);
    if (walls.length < 2) return false;
    const edges = walls.slice(1).map((w, i) => (walls[i].quad[1][0] + w.quad[0][0]) / 2),
        k = edges.reduce((best, e, i) => (Math.abs(e - x) < Math.abs(edges[best] - x) ? i : best), 0),
        // Titik pada garis a-b di posisi x.
        at = (a, b, px) => [px, a[1] + ((b[1] - a[1]) * (px - a[0])) / (b[0] - a[0] || 1e-6)],
        L = walls[k].quad.map((p) => [...p]),
        R = walls[k + 1].quad.map((p) => [...p]);
    if (x <= L[0][0] + 0.02 || x >= R[1][0] - 0.02) return false;
    [L[1], L[2]] = [at(L[0], L[1], x), at(L[3], L[2], x)];
    [R[0], R[3]] = [at(R[0], R[1], x), at(R[3], R[2], x)];
    edges[k] = x;
    const all =
        room.serverMasks?.wall || walls.reduce((m, s) => mergeRaster(m, s.raster), null);
    walls[k].quad = L;
    walls[k + 1].quad = R;
    walls.forEach((s, i) => {
        if (i === k || i === k + 1) s.poly = s.quad.map((p) => p.map((n) => clamp(n, 0, 1)));
        if (all) {
            const { w, h } = all,
                data = atob(all.data),
                out = new Uint8Array(w * h),
                x0 = i ? Math.round(edges[i - 1] * w) : 0,
                x1 = i < edges.length ? Math.round(edges[i] * w) : w;
            for (let y = 0; y < h; y++)
                for (let px = x0; px < x1; px++) out[y * w + px] = data.charCodeAt(y * w + px);
            s.raster = { w, h, data: WSMask.encode(out) };
        }
        s.seed = WSDetection.bestSeed(s.poly, [], 'wall');
        delete s.cache;
    });
    schedule();
    renderHotspots();
    return true;
}
$('canvasWrap').addEventListener(
    'pointerdown',
    (e) => {
        if (!(e.altKey || pickingCorner) || editing) return;
        e.preventDefault();
        e.stopPropagation();
        const r = canvas.getBoundingClientRect();
        pickingCorner = false;
        toast(
            moveCorner(clamp((e.clientX - r.left) / r.width, 0, 1))
                ? 'Pojok dinding dipindahkan'
                : 'Pojok tidak bisa dipindahkan ke titik itu',
        );
    },
    true,
);
$('setCorner').addEventListener('click', () => {
    pickingCorner = true;
    toast('Klik tepat di garis pojok dinding pada foto');
});
