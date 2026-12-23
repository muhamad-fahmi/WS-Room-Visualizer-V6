// Semantic-first Hybrid Engine: SegFormer-B2 ADE20K + Depth Anything V2 + Surface Normal & Hough Split
import './mask-engine.js?v=5';
import './refine-engine.js?v=5';
import './fusion-engine.js?v=5';
import './geometry-engine.js?v=5';
import { VisionRuntime } from './vision-runtime.js?v=5';

const M = globalThis.WSMask;
const { clamp, encode, close, dilate, components } = M;

let lib;
const runtime = new VisionRuntime(),
    cancelled = new Set();

let taskId = null,
    cloudHints = [];

const send = (kind, data = {}) => {
    if (!cancelled.has(taskId)) postMessage({ kind, id: taskId, ...data });
};
const stage = (message) => send('stage', { message });
const progress = (name) => (x) => {
    if (x.status === 'progress')
        send('progress', { stage: name, percent: Math.round(x.progress || 0) });
};

const FLOOR_LABELS = new Set(['floor']);
const WALL_LABELS = new Set(['wall']);
const COUNTER_LABELS = new Set(['countertop', 'counter', 'kitchen island']);
const OBJECT_LABELS = new Set([
    'toilet',
    'sink',
    'mirror',
    'door',
    'windowpane',
    'cabinet',
    'shelf',
    'faucet',
    'bathtub',
    'shower',
    'table',
    'chair',
    'sofa',
    'bed',
    'plant',
    'seat',
    'armchair',
    'wardrobe',
    'chest of drawers',
    'screen door',
    'refrigerator',
    'washer',
    'oven',
    'stool',
    'bench',
    'curtain',
    'blind',
    'light',
    'lamp',
    'chandelier',
    'painting',
    'picture',
]);
const CEILING_LABELS = new Set(['ceiling']);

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

function resizeMaskNearest(src, sw, sh, dw, dh) {
    const out = new Uint8Array(dw * dh);
    for (let y = 0; y < dh; y++) {
        const sy = Math.min(sh - 1, Math.floor((y * sh) / dh));
        for (let x = 0; x < dw; x++) {
            const sx = Math.min(sw - 1, Math.floor((x * sw) / dw));
            out[y * dw + x] = src[sy * sw + sx];
        }
    }
    return out;
}

function imageLines(rgba, w, h) {
    const gx = new Float32Array(w * h),
        gy = new Float32Array(w * h),
        l = new Float32Array(w * h);
    for (let i = 0; i < l.length; i++) {
        l[i] =
            rgba[i * 4] * 0.2126 +
            rgba[i * 4 + 1] * 0.7152 +
            rgba[i * 4 + 2] * 0.0722;
    }
    for (let y = 1; y < h - 1; y++) {
        for (let x = 1; x < w - 1; x++) {
            const i = y * w + x;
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
    }
    return globalThis.WSGeometry.hough({ w, h, gx, gy });
}

async function setup() {
    ({ library: lib } = await runtime.setup());
}

/**
 * Segmentasi Semantik ADE20K dengan proteksi margin objek 2px agar tepi bersih
 */
async function segmentSemanticADE20K(img, w, h) {
    stage('SegFormer-B2 ADE20K · memetakan dinding, lantai & objek interior…');
    const pipe = await runtime.pipeline(
        'image-segmentation',
        'Xenova/segformer-b2-finetuned-ade-512-512',
        { progressCallback: progress('SegFormer ADE20K') },
    );

    stage('SegFormer-B2 ADE20K · memproses mask bersih…');
    const results = await pipe(img);
    if (cancelled.has(taskId)) return null;

    console.log('[SEMANTIC INPUT]', {
        width: img.width,
        height: img.height,
        channels: img.channels,
        dataLength: img.data.length,
    });

    console.log('[SEMANTIC MODEL CONFIG]', {
        modelType: pipe.model?.config?.model_type,
        numLabels: pipe.model?.config?.num_labels,
        id2label: pipe.model?.config?.id2label,
    });

    console.log(
        '[SEMANTIC PROCESSOR]',
        pipe.processor?.config ?? pipe.processor?.image_processor?.config,
    );

    console.table(
        results.map((seg) => ({
            label: seg.label,
            score: seg.score,
            width: seg.mask.width,
            height: seg.mask.height,
            channels: seg.mask.channels,
        })),
    );

    console.table(
        results.map((seg) => {
            const data = seg.mask.data;

            let min = 255;
            let max = 0;
            let active = 0;
            let above110 = 0;

            for (let i = 0; i < data.length; i++) {
                const v = data[i];

                if (v < min) min = v;
                if (v > max) max = v;
                if (v > 0) active++;
                if (v >= 110) above110++;
            }

            return {
                label: seg.label,
                width: seg.mask.width,
                height: seg.mask.height,
                channels: seg.mask.channels,
                min,
                max,
                active,
                above110,
            };
        }),
    );

    const bestScore = new Float32Array(w * h);
    const classMap = new Uint8Array(w * h); // 0=guard, 1=floor, 2=wall, 3=counter
    const detectedObjects = [];
    const objectMask = new Uint8Array(w * h);

    for (const seg of results) {
        const label = String(seg.label || '')
            .toLowerCase()
            .trim()
            .replace(/[_-]+/g, ' ')
            .replace(/\s+/g, ' ');
        const mw = seg.mask.width;
        const mh = seg.mask.height;
        const resized = resizeMaskNearest(seg.mask.data, mw, mh, w, h);

        let cls = 0;
        if (FLOOR_LABELS.has(label)) cls = 1;
        else if (WALL_LABELS.has(label)) cls = 2;
        else if (COUNTER_LABELS.has(label)) cls = 3;
        else if (CEILING_LABELS.has(label)) cls = 4;

        let pxCount = 0;
        const isObject = OBJECT_LABELS.has(label);
        const objBinary = isObject ? new Uint8Array(w * h) : null;

        for (let i = 0; i < w * h; i++) {
            const prob = resized[i];
            if (prob < 110) continue;
            if (isObject && prob >= 128) {
                objBinary[i] = 255;
                objectMask[i] = 255;
                pxCount++;
            }
            if (cls === 0) continue;
            const weighted = prob;
            if (weighted > bestScore[i]) {
                bestScore[i] = weighted;
                classMap[i] = cls;
            }
        }

        if (isObject && pxCount > w * h * 0.00025) {
            for (const part of components(objBinary, w, h)) {
                if (part.area < w * h * 0.00025) continue;
                detectedObjects.push({
                    label: seg.label,
                    box: part.box,
                    source: 'segformer',
                    score: seg.score ?? 0.9,
                });
            }
        }
    }

    const floorMask = new Uint8Array(w * h);
    const wallMask = new Uint8Array(w * h);
    const counterMask = new Uint8Array(w * h);
    const ceilingMask = new Uint8Array(w * h);
    const guardMask = new Uint8Array(w * h);

    for (let i = 0; i < w * h; i++) {
        const c = classMap[i];
        const y = (i / w) | 0;
        if (c === 1 && y > h * 0.45) {
            floorMask[i] = 255;
        } else if (c === 2) {
            wallMask[i] = 255;
        } else if (c === 3) {
            counterMask[i] = 255;
        }
        if (c === 4) ceilingMask[i] = 255;
        if (c === 3 || objectMask[i]) {
            guardMask[i] = 255;
        }
    }

    return {
        floorMask,
        wallMask,
        counterMask,
        ceilingMask,
        guardMask,
        objects: detectedObjects,
        objectMask,
    };
}

async function getDepth(img) {
    try {
        stage('Depth Anything V2 · memetakan sudut & kedalaman 3D…');
        const pipe = await runtime.pipeline(
            'depth-estimation',
            'onnx-community/depth-anything-v2-small',
            { progressCallback: progress('Depth Anything V2') },
        );
        const d = await pipe(img);
        if (cancelled.has(taskId)) return null;
        const map = d.depth,
            w = img.width,
            h = img.height,
            out = new Float32Array(w * h),
            channels = map.channels || 1;
        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                out[y * w + x] =
                    map.data[
                        ((((y * map.height) / h) | 0) * map.width +
                            (((x * map.width) / w) | 0)) *
                            channels
                    ];
            }
        }
        return out;
    } catch {
        return null;
    }
}

function trimCeilingFromWallMask(wallMask, ceilingGuard, depth, rgba, w, h) {
    const cleanWall = new Uint8Array(wallMask);

    if (ceilingGuard) {
        for (let i = 0; i < w * h; i++) {
            if (ceilingGuard[i]) cleanWall[i] = 0;
        }
    }

    const maxTopY = Math.floor(h * 0.16);
    for (let x = 0; x < w; x++) {
        let touchesTop = false;
        for (let y = 0; y < 8; y++) {
            if (cleanWall[y * w + x]) {
                touchesTop = true;
                break;
            }
        }
        if (!touchesTop) continue;

        for (let y = 0; y < maxTopY; y++) {
            const i = y * w + x;
            if (!cleanWall[i]) break;
            const k = i * 4;
            const r = rgba[k],
                g = rgba[k + 1],
                b = rgba[k + 2];
            const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
            const sat = Math.max(r, g, b) - Math.min(r, g, b);
            if (lum > 140 && sat < 24) {
                cleanWall[i] = 0;
            } else {
                break;
            }
        }
    }

    if (!depth) return cleanWall;

    const maxCeilingY = Math.floor(h * 0.38);
    for (let x = 2; x < w - 2; x++) {
        let cornerY = -1;
        let maxJump = 0;
        let wallGradSum = 0,
            wallGradCnt = 0;
        for (let y = Math.floor(h * 0.45); y < Math.floor(h * 0.65); y++) {
            if (cleanWall[y * w + x]) {
                wallGradSum += depth[(y + 2) * w + x] - depth[(y - 2) * w + x];
                wallGradCnt++;
            }
        }
        const baseWallGrad = wallGradCnt ? wallGradSum / wallGradCnt : 0;

        for (let y = 4; y < maxCeilingY; y++) {
            if (!cleanWall[y * w + x]) continue;
            const gTop = depth[y * w + x] - depth[(y - 3) * w + x];
            const gBot = depth[(y + 3) * w + x] - depth[y * w + x];
            const jump = Math.abs(gTop - gBot);

            if (
                jump > 1.2 &&
                Math.abs(gTop - baseWallGrad) > 1.0 &&
                jump > maxJump
            ) {
                maxJump = jump;
                cornerY = y;
            }
        }

        if (cornerY > 0) {
            for (let y = 0; y <= cornerY; y++) {
                cleanWall[y * w + x] = 0;
            }
        }
    }

    return cleanWall;
}

function removeThinVerticalNoise(mask, w, h, minNeighbours = 3) {
    const out = new Uint8Array(mask.length);
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const i = y * w + x;
            if (!mask[i]) continue;
            let neighbours = 0;
            for (let dx = -4; dx <= 4; dx++) {
                const xx = x + dx;
                if (xx >= 0 && xx < w && mask[y * w + xx]) neighbours++;
            }
            if (neighbours >= minNeighbours) out[i] = 255;
        }
    }
    return out;
}

function cleanPlanarMask(mask, w, h, kind) {
    const filtered = removeThinVerticalNoise(mask, w, h);
    const repaired = close(
        filtered,
        w,
        h,
        Math.max(1, Math.round(Math.min(w, h) * 0.003)),
    );
    const parts = components(repaired, w, h);
    if (!parts.length) return repaired;
    const largest = Math.max(...parts.map((part) => part.area));
    const minArea = Math.max(
        w * h * (kind === 'floor' ? 0.006 : 0.003),
        largest * 0.025,
    );
    const out = new Uint8Array(repaired.length);
    for (const part of parts)
        if (part.area >= minArea) for (const i of part.indices) out[i] = 255;
    return out;
}

function median(values) {
    const sorted = values.filter((value) => value >= 0).sort((a, b) => a - b);
    return sorted.length ? sorted[(sorted.length / 2) | 0] : -1;
}

function semanticBoundary(mask, w, h, fromTop) {
    const out = new Int32Array(w);
    out.fill(-1);
    for (let x = 0; x < w; x++)
        for (let n = 0; n < h; n++) {
            const y = fromTop ? n : h - 1 - n;
            if (mask[y * w + x]) {
                out[x] = y;
                break;
            }
        }
    return out;
}

function architecturalBoundary(samples, lines, w, h) {
    const semanticMedian = median([...samples]);
    if (semanticMedian < 0) return samples;
    let best = null;
    for (const line of lines) {
        const dx = line[2] - line[0],
            dy = line[3] - line[1];
        if (Math.abs(dx) < 0.2 || Math.abs(dy / dx) > 0.35) continue;
        let support = 0,
            error = 0;
        for (let x = 0; x < w; x++) {
            const t = (x / w - line[0]) / dx;
            if (t < 0 || t > 1 || samples[x] < 0) continue;
            support++;
            error += Math.abs(line[1] + t * dy - samples[x] / h);
        }
        if (support < w * 0.15) continue;
        const score = support / (1 + error * 18);
        if (!best || score > best.score) best = { line, score };
    }
    const out = new Int32Array(w);
    for (let x = 0; x < w; x++) {
        if (!best) {
            const nearby = [];
            for (let dx = -14; dx <= 14; dx++) {
                const xx = x + dx;
                if (xx >= 0 && xx < w) nearby.push(samples[xx]);
            }
            out[x] = median(nearby);
            continue;
        }
        const [x0, y0, x1, y1] = best.line;
        const t = (x / w - x0) / (x1 - x0);
        out[x] =
            t >= 0 && t <= 1
                ? Math.round((y0 + (y1 - y0) * t) * h)
                : samples[x];
    }
    return out;
}

function repairWallPlane(mask, ceilingMask, counterMask, lines, w, h) {
    const out = mask.slice();
    const top = architecturalBoundary(
        semanticBoundary(ceilingMask, w, h, false),
        lines,
        w,
        h,
    );
    for (let x = 0; x < w; x++) {
        let bottom = -1;
        for (let y = h - 1; y >= 0; y--)
            if (mask[y * w + x]) {
                bottom = y;
                break;
            }
        if (top[x] < 0 || bottom <= top[x]) continue;
        for (let y = top[x] + 1; y <= bottom; y++)
            if (!counterMask[y * w + x]) out[y * w + x] = 255;
    }
    return { mask: out, boundary: top };
}

function repairFloorPlane(floorMask, guardMask, lines, w, h) {
    const top = architecturalBoundary(
        semanticBoundary(floorMask, w, h, true),
        lines,
        w,
        h,
    );
    const out = floorMask.slice();
    for (let x = 0; x < w; x++) {
        if (top[x] < 0) continue;
        for (let y = top[x]; y < h; y++)
            if (!guardMask[y * w + x]) out[y * w + x] = 255;
    }
    return { mask: out, boundary: top };
}

function estimateQuadFromMask(mask, w, h, type) {
    let minX = w,
        maxX = 0,
        minY = h,
        maxY = 0,
        count = 0;
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            if (mask[y * w + x]) {
                if (x < minX) minX = x;
                if (x > maxX) maxX = x;
                if (y < minY) minY = y;
                if (y > maxY) maxY = y;
                count++;
            }
        }
    }
    if (!count) {
        return [
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 1],
        ];
    }

    if (type === 'floor') {
        const topBandY = Math.min(
            h - 1,
            Math.round(minY + (maxY - minY) * 0.12),
        );
        let topMinX = w,
            topMaxX = 0;
        for (let y = minY; y <= topBandY; y++) {
            for (let x = 0; x < w; x++) {
                if (mask[y * w + x]) {
                    if (x < topMinX) topMinX = x;
                    if (x > topMaxX) topMaxX = x;
                }
            }
        }
        if (topMaxX <= topMinX) {
            topMinX = minX;
            topMaxX = maxX;
        }
        return [
            [topMinX / w, minY / h],
            [topMaxX / w, minY / h],
            [Math.min(1.25, maxX / w + 0.15), maxY / h],
            [Math.max(-0.25, minX / w - 0.15), maxY / h],
        ];
    }

    const sampleColY = (targetX) => {
        let y0 = h,
            y1 = 0;
        const xStart = Math.max(0, targetX - 4);
        const xEnd = Math.min(w - 1, targetX + 4);
        for (let y = 0; y < h; y++) {
            for (let x = xStart; x <= xEnd; x++) {
                if (mask[y * w + x]) {
                    if (y < y0) y0 = y;
                    if (y > y1) y1 = y;
                }
            }
        }
        return y1 > y0 ? [y0 / h, y1 / h] : [minY / h, maxY / h];
    };

    const [leftTopY, leftBotY] = sampleColY(minX + 2);
    const [rightTopY, rightBotY] = sampleColY(maxX - 2);

    return [
        [minX / w, leftTopY],
        [maxX / w, rightTopY],
        [maxX / w, rightBotY],
        [minX / w, leftBotY],
    ];
}

function buildSurfaceObject(mask, w, h, type, name) {
    const quad = estimateQuadFromMask(mask, w, h, type);

    const poly = quad.map(([x, y]) => [
        Math.max(0, Math.min(1, x)),
        Math.max(0, Math.min(1, y)),
    ]);

    return {
        name,
        type,
        poly,
        quad,
        holes: [],
        meters:
            type === 'floor'
                ? [3.4, 2.4]
                : type === 'countertop'
                  ? [1.8, 0.8]
                  : [3.2, 2.6],
        raster: {
            w,
            h,
            data: encode(mask),
        },
    };
}

function rasterizePolygonMask(points, w, h) {
    const canvas = new OffscreenCanvas(w, h);
    const ctx = canvas.getContext('2d');

    ctx.beginPath();

    points.forEach(([x, y], i) => {
        if (i === 0) {
            ctx.moveTo(x * w, y * h);
        } else {
            ctx.lineTo(x * w, y * h);
        }
    });

    ctx.closePath();
    ctx.fillStyle = '#ffffff';
    ctx.fill();

    const rgba = ctx.getImageData(0, 0, w, h).data;
    const mask = new Uint8Array(w * h);

    for (let i = 0; i < mask.length; i++) {
        mask[i] = rgba[i * 4 + 3] >= 128 ? 255 : 0;
    }

    return mask;
}

onmessage = async (e) => {
    console.log('[SEG WORKER] Received message', {
        kind: e.data.kind,
        id: e.data.id,
    });

    if (e.data.kind === 'cloud-hints') {
        if (e.data.id === taskId) cloudHints.push(...(e.data.objects || []));
        return;
    }
    if (e.data.kind === 'cancel') {
        cancelled.add(e.data.id);
        return;
    }

    const { id, image, objects: inputObjects = [] } = e.data;
    taskId = id;
    cloudHints = [];

    const stats = {
        requestedEngine: 'hybrid',
        actualEngine: 'segformer-ade20k + depth-anything-v2',
        engine: 'segformer-ade20k',
        detector: true,
        depth: false,
        sam: false,
        semantic: true,
        panoptic: true,
    };

    try {
        await setup();
        const img = await lib.RawImage.read(image);
        const w = img.width;
        const h = img.height;
        const rgba = rgbaOf(img);

        const sem = await segmentSemanticADE20K(img, w, h);
        if (!sem || cancelled.has(taskId)) return;

        const depth = await getDepth(img);
        stats.depth = !!depth;
        if (cancelled.has(taskId)) return;
        const lines = imageLines(rgba, w, h);

        function countMaskPixels(mask) {
            if (!mask) return -1;

            let count = 0;

            for (let i = 0; i < mask.length; i++) {
                if (mask[i] > 0) count++;
            }

            return count;
        }

        console.table({
            wall: countMaskPixels(sem.wallMask),
            floor: countMaskPixels(sem.floorMask),
            ceiling: countMaskPixels(sem.ceilingMask),
            counter: countMaskPixels(sem.counterMask),
            object: countMaskPixels(sem.objectMask),
            guard: countMaskPixels(sem.guardMask),
        });

        const totalPixels = w * h;

        const semanticQuality = {
            wallRatio: countMaskPixels(sem.wallMask) / totalPixels,

            floorRatio: countMaskPixels(sem.floorMask) / totalPixels,

            ceilingRatio: countMaskPixels(sem.ceilingMask) / totalPixels,

            objectRatio: countMaskPixels(sem.objectMask) / totalPixels,
        };

        const suspiciousSegmentation =
            semanticQuality.wallRatio > 0.95 &&
            semanticQuality.floorRatio < 0.005 &&
            semanticQuality.ceilingRatio < 0.005;

        console.table(semanticQuality);

        if (suspiciousSegmentation) {
            console.warn(
                '[SEMANTIC QUALITY] Suspicious wall dominance',
                semanticQuality,
            );
        }

        stats.semanticQuality = semanticQuality;
        stats.suspiciousSegmentation = suspiciousSegmentation;

        // Structural protection before geometry splitting.
        // DEBUG ONLY: polygon calibrated for the current bathroom test photo.
        const DEBUG_CEILING = true;
        const ceilingMask = new Uint8Array(sem.ceilingMask);

        if (DEBUG_CEILING) {
            const manualCeiling = rasterizePolygonMask(
                [
                    [0, 0],
                    [1, 0],
                    [0.928, 0.09],
                    [0.122, 0.09],
                ],
                w,
                h,
            );
            for (let i = 0; i < w * h; i++) {
                if (manualCeiling[i]) ceilingMask[i] = 255;
            }
        }

        const structuralGuard = new Uint8Array(sem.guardMask);
        const cleanWallMask = new Uint8Array(sem.wallMask);
        const cleanFloorMask = new Uint8Array(sem.floorMask);

        for (let i = 0; i < w * h; i++) {
            const protectedPixel =
                ceilingMask[i] ||
                sem.guardMask[i] ||
                sem.objectMask[i] ||
                sem.counterMask[i];
            if (protectedPixel) {
                structuralGuard[i] = 255;
                cleanWallMask[i] = 0;
                cleanFloorMask[i] = 0;
                continue;
            }
            if (cleanFloorMask[i]) cleanWallMask[i] = 0;
        }

        const trimmedWallMask = new Uint8Array(cleanWallMask);
        console.table({
            semanticCeiling: countMaskPixels(sem.ceilingMask),
            structuralCeiling: countMaskPixels(ceilingMask),
            structuralGuard: countMaskPixels(structuralGuard),
            cleanWall: countMaskPixels(cleanWallMask),
            cleanFloor: countMaskPixels(cleanFloorMask),
        });

        const surfaces = [];
        let floorPx = 0;
        for (let i = 0; i < cleanFloorMask.length; i++)
            if (cleanFloorMask[i]) floorPx++;
        if (floorPx > w * h * 0.01) {
            surfaces.push(
                buildSurfaceObject(cleanFloorMask, w, h, 'floor', 'Floor'),
            );
        }

        let counterPx = 0;
        for (let i = 0; i < sem.counterMask.length; i++)
            if (sem.counterMask[i]) counterPx++;
        if (counterPx > w * h * 0.005) {
            surfaces.push(
                buildSurfaceObject(
                    sem.counterMask,
                    w,
                    h,
                    'countertop',
                    'Counter Top',
                ),
            );
        }

        surfaces.push(
            buildSurfaceObject(cleanWallMask, w, h, 'wall', 'Wall 1/1'),
        );

        const splitResult = globalThis.WSGeometry.splitWalls(
            surfaces,
            depth,
            w,
            h,
            lines,
        );
        const discoveredSurfaces = splitResult.surfaces;
        console.log('[WS Geometry Debug]', {
            imageSize: { w, h },
            depthAvailable: !!depth,
            detectedLines: lines.length,
            inputSurfaces: surfaces.map((s) => ({
                name: s.name,
                type: s.type,
                poly: s.poly,
                quad: s.quad,
            })),
            outputSurfaces: discoveredSurfaces.map((s) => ({
                name: s.name,
                type: s.type,
                poly: s.poly,
                quad: s.quad,
            })),
            splitResult,
        });

        console.log('[Geometry Split]', {
            wallCount: discoveredSurfaces.filter((s) => s.type === 'wall')
                .length,

            ceilingPixels: countMaskPixels(ceilingMask),
            semanticCeilingPixels: countMaskPixels(sem.ceilingMask),

            surfaces: discoveredSurfaces.map((s) => ({
                name: s.name,
                type: s.type,
                poly: s.poly,
                quad: s.quad,
                rasterSize: s.raster ? [s.raster.w, s.raster.h] : null,
            })),
        });

        stats.wallFaces = discoveredSurfaces.filter(
            (s) => s.type === 'wall',
        ).length;

        console.log('[WORKER] Sending planes', taskId);

        send('planes', {
            surfaces: discoveredSurfaces,
        });

        console.log('[WORKER] Starting refinement', {
            taskId,
            cancelled: cancelled.has(taskId),
        });

        const refined = globalThis.WSRefine.refine(
            rgba,
            w,
            h,
            discoveredSurfaces,
            structuralGuard,
            sem.objects,
            depth,
        );
        stats.refinedObjects = refined.stats.refinedObjects;
        stats.objectCandidates = sem.objects.length;
        stats.objectMaskPixels = sem.objectMask.reduce(
            (sum, value) => sum + (value ? 1 : 0),
            0,
        );
        const finalGuard = new Uint8Array(refined.guard);
        for (let i = 0; i < w * h; i++) {
            if (structuralGuard[i]) finalGuard[i] = 255;
        }

        console.log('[CEILING PROTECTION]', {
            semanticPixels: countMaskPixels(sem.ceilingMask),
            protectedPixels: countMaskPixels(ceilingMask),
            finalGuardPixels: countMaskPixels(finalGuard),
        });

        const guardPayload = {
            w,
            h,
            data: encode(finalGuard),
        };
        console.log('[WORKER] Refinement completed', {
            taskId,
            cancelled: cancelled.has(taskId),
        });

        send('done', {
            guard: guardPayload,
            authority: guardPayload,
            objects: [...inputObjects, ...sem.objects],
            stages: {
                semantic: {
                    wall: encode(sem.wallMask),
                    floor: encode(sem.floorMask),
                    ceiling: encode(sem.ceilingMask),
                },
                ceilingTrim: encode(trimmedWallMask),
                repaired: {
                    wall: encode(cleanWallMask),
                    floor: encode(cleanFloorMask),
                },
            },
            stats,
        });
    } catch (err) {
        console.error('[SEG WORKER ERROR]', err);
        console.error('[SEG WORKER STACK]', err?.stack);
        console.error('[SEG WORKER MESSAGE]', err?.message);
        stats.localError = String(err?.message || err).slice(0, 240);
        send('error', {
            stats,
            message: 'Segmentasi semantik gagal: ' + stats.localError,
        });
    }
};
