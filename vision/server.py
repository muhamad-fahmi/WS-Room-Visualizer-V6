import base64
import io
import inspect
import threading
import os
import traceback
from pathlib import Path

import numpy as np
import torch
import torch.nn.functional as F
from scipy import ndimage
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel
from PIL import Image, ImageDraw, ImageFilter

import geometry
import matting
import straighten
from surface_edges import contour_alpha

app = FastAPI()
MAX_PROMPTS = 32
predictor = None
semantic_processor = None
semantic_model = None
detector_processor = None
detector_model = None
device = None
analysis_lock = threading.Lock()
checkpoint_name = None


class Analyze(BaseModel):
    image: str
    objects: list[dict] = []
    surfaces: list[dict] = []


def decode_image(value: str):
    if not value.startswith("data:image/") or "," not in value:
        raise HTTPException(400, "JPEG data URL diperlukan")
    raw = base64.b64decode(value.split(",", 1)[1])
    # PIL may expose a read-only backing buffer. SAM2/Torch can then fail when
    # converting the image into a tensor, so always own a writable copy.
    return np.array(Image.open(io.BytesIO(raw)).convert("RGB"), copy=True)


def encode(mask: np.ndarray):
    return base64.b64encode(mask.astype(np.uint8).tobytes()).decode()


def load_predictor():
    global predictor, device, checkpoint_name
    if predictor is not None:
        return predictor
    from sam2.build_sam import build_sam2
    from sam2.sam2_image_predictor import SAM2ImagePredictor

    device = "cuda" if torch.cuda.is_available() and os.getenv("WS_VISION_DEVICE") != "cpu" else "cpu"
    root = Path(__file__).parent
    variants = {"small": ("small", "s"), "base_plus": ("base-plus", "b+"), "large": ("large", "l")}
    variant = os.getenv("WS_SAM2_VARIANT", "small")
    if variant not in variants:
        raise ValueError("WS_SAM2_VARIANT must be small, base_plus or large")
    repo_suffix, config_suffix = variants[variant]
    filename = f"sam2.1_hiera_{variant}.pt"
    checkpoint = Path(os.getenv("WS_SAM2_CHECKPOINT", root / "checkpoints" / filename))
    if not checkpoint.exists():
        from huggingface_hub import hf_hub_download
        checkpoint.parent.mkdir(parents=True, exist_ok=True)
        checkpoint = Path(hf_hub_download(f"facebook/sam2.1-hiera-{repo_suffix}", filename, local_dir=str(checkpoint.parent)))
    model = build_sam2(f"configs/sam2.1/sam2.1_hiera_{config_suffix}.yaml", str(checkpoint), device=device)
    checkpoint_name = checkpoint.stem
    predictor = SAM2ImagePredictor(model)
    return predictor


def load_detector():
    global detector_processor, detector_model
    if detector_model is not None:
        return detector_processor, detector_model
    from transformers import AutoModelForZeroShotObjectDetection, AutoProcessor

    name = "IDEA-Research/grounding-dino-tiny"
    detector_processor = AutoProcessor.from_pretrained(name)
    detector_model = AutoModelForZeroShotObjectDetection.from_pretrained(name).to(device).eval()
    return detector_processor, detector_model


def box_iou(a: list[float], b: list[float]):
    x0, y0 = max(a[0], b[0]), max(a[1], b[1])
    x1, y1 = min(a[2], b[2]), min(a[3], b[3])
    intersection = max(0, x1 - x0) * max(0, y1 - y0)
    union = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - intersection
    return intersection / union if union else 0


def detected_object_prompts(image: np.ndarray):
    processor, model = load_detector()
    queries = ["mirror", "bathroom sink", "countertop", "faucet", "door", "door frame", "window", "cabinet", "toilet", "furniture", "vanity", "wall socket", "light switch"]
    pil = Image.fromarray(image)
    inputs = processor(images=pil, text=". ".join(queries) + ".", return_tensors="pt")
    inputs = {key: value.to(device) if hasattr(value, "to") else value for key, value in inputs.items()}
    with torch.inference_mode():
        outputs = model(**inputs)
    postprocess = processor.post_process_grounded_object_detection
    params = inspect.signature(postprocess).parameters
    kwargs = {"target_sizes": [(image.shape[0], image.shape[1])]}
    if "box_threshold" in params:
        kwargs["box_threshold"] = 0.25
    elif "threshold" in params:
        kwargs["threshold"] = 0.25
    else:
        raise RuntimeError("Unsupported Grounding DINO postprocess signature")
    if "text_threshold" in params:
        kwargs["text_threshold"] = 0.2
    if "input_ids" in params:
        kwargs["input_ids"] = inputs["input_ids"]
    result = postprocess(outputs, **kwargs)[0]
    height, width = image.shape[:2]
    prompts = []
    for index, box in enumerate(result["boxes"]):
        x0, y0, x1, y1 = [float(value) for value in box.tolist()]
        normalized = [max(0, x0 / width), max(0, y0 / height), min(1, x1 / width), min(1, y1 / height)]
        if normalized[2] - normalized[0] < 0.012 or normalized[3] - normalized[1] < 0.012:
            continue
        labels = result.get("text_labels")
        if labels is None:
            labels = result.get("labels")
        label = labels[index] if labels is not None and isinstance(labels[index], str) else "object"
        prompts.append({"label": str(label)[:35], "box": normalized, "score": float(result["scores"][index])})
    return prompts


def assign_regions(width: int, height: int, surfaces: list[dict]):
    """Give every pixel to one surface per type, so a rough initial polygon never cuts a mask."""
    regions = [np.zeros((height, width), dtype=bool) for _ in surfaces]
    for kind in {str(s.get("type", "")) for s in surfaces}:
        members = [i for i, s in enumerate(surfaces) if str(s.get("type", "")) == kind]
        owner = np.full((height, width), -1, dtype=np.int16)
        centers = []
        for i in members:
            poly = surfaces[i].get("poly") or surfaces[i].get("quad") or []
            if len(poly) < 3:
                centers.append(0.5 * width)
                continue
            region = Image.new("1", (width, height))
            points = [(float(p[0]) * width, float(p[1]) * height) for p in poly]
            ImageDraw.Draw(region).polygon(points, fill=1)
            centers.append(float(np.mean([p[0] for p in points])))
        # Pixels outside all polygons go to the horizontally nearest surface.
        nearest = np.abs(np.arange(width)[:, None] - np.array(centers)[None, :]).argmin(1)
        fallback = np.broadcast_to(np.array(members)[nearest], owner.shape)
        owner = fallback
        for i in members:
            regions[i] = owner == i
    return regions


def save_debug(image: np.ndarray, name: str, mask: np.ndarray):
    """Red overlay of one mask, written to vision/reports/ (ignored by git)."""
    folder = Path(__file__).parent / "reports"
    folder.mkdir(exist_ok=True)
    view = image.astype(np.float32)
    selected = mask > 0
    view[selected] = view[selected] * 0.4 + np.array([255, 0, 0]) * 0.6
    safe = "".join(c if c.isalnum() else "_" for c in name)
    Image.fromarray(view.astype(np.uint8)).save(folder / f"{safe}.jpg", quality=85)


def close_holes(mask: np.ndarray):
    return np.array(Image.fromarray(mask).filter(ImageFilter.MaxFilter(5)).filter(ImageFilter.MinFilter(5)))


def floor_envelope(floor: np.ndarray):
    height, width = floor.shape
    strong = floor > 0.5
    top = np.full(width, height, dtype=np.int32)
    for x in range(width):
        ys = np.flatnonzero(strong[:, x])
        if len(ys) >= height * 0.04:
            top[x] = ys[0]
    known = np.flatnonzero(top < height)
    for left, right in zip(known[:-1], known[1:]):
        if 1 < right - left <= width * 0.55 and abs(int(top[left]) - int(top[right])) < height * 0.12:
            top[left + 1:right] = np.linspace(top[left], top[right], right - left + 1)[1:-1].astype(np.int32)
    radius = max(3, width // 40)
    envelope = np.zeros_like(strong)
    for x in range(width):
        nearby = top[max(0, x - radius):min(width, x + radius + 1)]
        nearby = nearby[nearby < height]
        if len(nearby) >= radius:
            y = int(np.percentile(nearby, 75))
            envelope[y:, x] = True
    return envelope


def filter_instances(guard: np.ndarray, instances: list, wall: np.ndarray, floor: np.ndarray | None = None,
                     door: np.ndarray | None = None, fixture_probs: dict | None = None):
    """Rebuild the guard without mirror/window masks that actually cover the wall around them."""
    keep = np.zeros_like(guard)
    floor_area = floor_envelope(floor) if floor is not None else None
    for label, mask in instances:
        if not mask.any():
            continue
        broad = any(word in label for word in ("mirror", "window", "cabinet", "furniture", "vanity", "door frame"))
        limit = 0.6 if any(word in label for word in ("mirror", "window")) else 0.8
        fixture = any(word in label for word in ("toilet", "sink", "faucet", "tap", "bath"))
        fixture_support = None
        if fixture_probs is not None and fixture:
            evidence = [value for name, value in fixture_probs.items() if name in label]
            if evidence:
                fixture_support = float((np.maximum.reduce(evidence)[mask] > 0.15).mean())
        fixture_supported = fixture and (fixture_support is None or fixture_support > 0.05)
        if floor is not None and broad and not fixture_supported and float((floor[mask] > 0.5).mean()) > 0.5:
            print(f"Mask '{label}' dibuang: sebagian besar ternyata lantai")
            continue
        door_label = "door" in label
        door_supported = door_label and (door is None or float((door[mask] > 0.15).mean()) > 0.05)
        if broad and not door_supported and float((wall[mask] > 0.5).mean()) > (0.6 if door_label else limit):
            print(f"Mask '{label}' dibuang: sebagian besar ternyata dinding")
            continue
        if floor_area is not None and "window" in label:
            mask = mask & ~floor_area
        # An object mask must not swallow confident floor (seen with toilet and sink boxes).
        # Mirrors and windows are excluded: floor seen "inside" them is a reflection.
        if floor is not None and fixture_probs and not any(word in label for word in ("mirror", "window")):
            evidence = np.maximum.reduce(list(fixture_probs.values()))
            mask = mask & ~((floor > 0.7) & (evidence < 0.15))
        keep[mask] = 255
    guard[:] = close_holes(keep)


def box_mean(a: np.ndarray, r: int):
    padded = np.pad(a, r, mode="edge").astype(np.float64)
    c = np.pad(padded.cumsum(0).cumsum(1), ((1, 0), (1, 0)))
    k = 2 * r + 1
    return (c[k:, k:] - c[:-k, k:] - c[k:, :-k] + c[:-k, :-k]) / (k * k)


def grow(a: np.ndarray, r: int):
    return np.array(Image.fromarray(a).filter(ImageFilter.MaxFilter(2 * r + 1)))


def snap_edges(image: np.ndarray, alpha: np.ndarray, guard: np.ndarray, blocked: np.ndarray):
    """Make coarse semantic edges follow SAM2 object outlines and image edges."""
    r = max(3, image.shape[1] // 80)
    a8 = np.round(alpha * 255).astype(np.uint8)
    # The coarse mask stops short of objects: extend it up to the exact SAM2 outline.
    near_object = grow(guard, 2 * r) > 0
    a = np.where(near_object & ~blocked, grow(a8, 2 * r), a8) / 255.0
    # Guided filter: move the remaining boundaries onto edges visible in the photo.
    # Pre-blur so marble veins and noise do not drag the outline around.
    gray = box_mean(image.astype(np.float64).mean(axis=2) / 255.0, 2)
    mg, ma = box_mean(gray, r), box_mean(a, r)
    slope = (box_mean(gray * a, r) - mg * ma) / (box_mean(gray * gray, r) - mg * mg + 3e-3)
    out = box_mean(box_mean(slope, r) * gray + box_mean(ma - slope * mg, r), r // 3 + 1)
    # Keep about one pixel of anti-aliasing, then cut objects out exactly.
    soft = np.clip(box_mean((guard > 0).astype(np.float64), 1) * 1.5, 0, 1)
    return np.clip((out - 0.5) * 3 + 0.5, 0, 1) * (1 - soft) * (guard == 0)


def architectural_alpha(prob: np.ndarray, kind: str, region: np.ndarray, other: np.ndarray,
                        things: np.ndarray, guard: np.ndarray):
    """Keep weak, continuous architectural evidence while rejecting competing planes and objects."""
    start, span = (0.18, 0.26) if kind == "wall" else (0.27, 0.28)
    competing_plane = other > np.maximum(prob + 0.04, 0.30)
    object_pixel = (things > np.maximum(prob + 0.05, 0.30)) | (guard > 0)
    valid = region & ~competing_plane & ~object_pixel
    alpha = np.zeros_like(prob, dtype=np.float32)
    alpha[valid] = np.clip((prob[valid] - start) / span, 0, 1)
    return alpha, ~valid


def clean_wall_alpha(alpha: np.ndarray, blocked: np.ndarray):
    binary = alpha > 0.5
    labels, count = ndimage.label(binary)
    if count:
        sizes = np.bincount(labels.ravel())
        sizes[0] = 0
        minimum = max(12, int(binary.size * 0.00005))
        # Small pieces survive only beside a large wall area (slivers between objects);
        # an isolated small blob, such as a ceiling vent, is dropped.
        large = sizes >= max(minimum, int(sizes.max() * 0.012))
        near = ndimage.distance_transform_edt(~large[labels]) <= max(6, binary.shape[1] // 80)
        touching = np.zeros(count + 1, dtype=bool)
        touching[np.unique(labels[near])] = True
        binary = ((sizes >= minimum) & (large | touching))[labels] & (labels != 0)
    return contour_alpha(binary, blocked).astype(np.float32)


# ADE20K classes that must never be tiled over, even where no box detector finds them.
THINGS = ("countertop", "counter", "sink", "toilet", "cabinet", "mirror", "bathtub", "television receiver",
          "poster", "signboard", "towel", "sofa", "bed", "table", "chair", "windowpane", "curtain")


def enhance(image: np.ndarray):
    """Lift dark or flat photos before the models see them; normal photos pass through unchanged."""
    out = image.astype(np.float32)
    low, high = np.percentile(out.mean(axis=2), (1, 99))
    if 10 < high - low < 170:
        out = np.clip((out - low) * (255 / (high - low)), 0, 255)
    mean = float(out.mean())
    if 2 < mean < 90:
        gamma = max(0.5, float(np.log(110 / 255) / np.log(mean / 255)))
        out = 255 * (out / 255) ** gamma
    return out.astype(np.uint8)


def semantic_masks(image: np.ndarray, surfaces: list[dict], guard: np.ndarray, instances: list,
                   warnings: list, selections: dict):
    """Soft architectural masks from a Mask2Former ADE20K model."""
    global semantic_processor, semantic_model
    if semantic_model is None:
        from transformers import AutoImageProcessor, Mask2FormerForUniversalSegmentation
        name = os.getenv("WS_SEMANTIC_MODEL", "facebook/mask2former-swin-small-ade-semantic")
        semantic_processor = AutoImageProcessor.from_pretrained(name)
        semantic_model = Mask2FormerForUniversalSegmentation.from_pretrained(name).to(device).eval()
    inputs = semantic_processor(images=Image.fromarray(image), return_tensors="pt")
    inputs = {key: value.to(device) for key, value in inputs.items()}
    with torch.inference_mode():
        out = semantic_model(**inputs)
    classes = out.class_queries_logits.softmax(-1)[..., :-1]
    scores = torch.einsum("bqc,bqhw->bchw", classes, out.masks_queries_logits.sigmoid())
    scores = F.interpolate(scores, size=image.shape[:2], mode="bilinear", align_corners=False)[0]
    total = scores.sum(0).clamp_min(1e-6)
    names = {int(key): str(value).lower() for key, value in semantic_model.config.id2label.items()}

    def probability(kind):
        ids = [key for key, name in names.items() if name.split(",")[0].strip() == kind]
        if not ids:
            return np.zeros(image.shape[:2], dtype=np.float32)
        return (scores[ids].sum(0) / total).cpu().numpy()

    probs = {kind: probability(kind) for kind in ("wall", "floor", "ceiling")}
    height, width = image.shape[:2]
    door_available = any(name.split(",")[0].strip() == "door" for name in names.values())
    door = probability("door") if door_available else None
    fixture_probs = {name: probability(name) for name in ("toilet", "sink", "bathtub")
                     if any(value.split(",")[0].strip() == name for value in names.values())}
    filter_instances(guard, instances, probs["wall"], probs["floor"], door, fixture_probs)
    things = np.zeros(image.shape[:2], dtype=np.float32)
    reflection = np.zeros(image.shape[:2], dtype=bool)
    floor_area = floor_envelope(probs["floor"])
    for label, mask in instances:
        if "window" in label:
            reflection |= mask & floor_area & (guard == 0)
    for key, value in names.items():
        if value.split(",")[0].strip() in THINGS:
            score = (scores[key] / total).cpu().numpy()
            if value.split(",")[0].strip() in ("windowpane", "mirror"):
                score = np.where(reflection, 0, score)
            things = np.maximum(things, score)
    masks, quality, full_masks, matted = [], [], {}, []
    for kind in {str(surface.get("type", "")) for surface in surfaces}:
        prob_here = probs.get(kind, np.zeros((height, width), dtype=np.float32))
        other = np.maximum.reduce([p for name, p in probs.items() if name != kind])
        if kind == "floor":
            prob_here = np.where(reflection, np.maximum(prob_here, 0.7), prob_here)
            other = np.where(reflection, 0, other)
        alpha, blocked = architectural_alpha(prob_here, kind, np.ones((height, width), dtype=bool), other, things, guard)
        alpha = snap_edges(image, alpha, guard, blocked) * ~blocked
        if kind == "wall":
            alpha = clean_wall_alpha(alpha, blocked)
        if os.getenv("WS_MATTING", "1") != "0" and kind in ("wall", "floor"):
            try:
                alpha = matting.refine(image, alpha, guard, device)
                matted.append(alpha)
            except Exception as matting_error:
                traceback.print_exc()
                warnings.append("matting: " + str(matting_error)[:100])
        full_masks[kind] = alpha
    # Where matting found surface inside an object rim, the object guard has to give way.
    for alpha in matted:
        guard[:] = np.minimum(guard, np.round((1 - alpha) * 255).astype(np.uint8))
    ceiling = (probs["ceiling"] > 0.5).astype(np.float32)
    selections["floor"] = (probs["floor"] > 0.5) & (guard == 0)
    selections["wall"] = (probs["wall"] > 0.5) & (guard == 0)
    # Fit the 3D planes first: edge straightening must know where one wall ends.
    faces = None
    if os.getenv("WS_GEOMETRY", "1") != "0":
        try:
            points, normals, valid, intrinsics = geometry.predict(image, device)
            fitted = geometry.room_geometry(points, normals, valid, intrinsics, selections["floor"], selections["wall"])
            selections["geometry3d"] = fitted
            print("geometry:", "gagal" if fitted is None else
                  f"{len(fitted['walls'])} dinding, lantai={fitted['floor'] is not None}")
            if fitted is not None:
                labels = fitted["labels"]
                faces = np.frombuffer(base64.b64decode(labels["data"]), np.uint8).reshape(labels["h"], labels["w"])
                if faces.shape != (height, width):
                    faces = None
        except Exception as geometry_error:
            traceback.print_exc()
            warnings.append("geometry: " + str(geometry_error)[:100])
    if "wall" in full_masks and "floor" in full_masks and os.getenv("WS_DUMP") == "1":
        # Exact straightening inputs, so the edges can be reproduced without the models.
        folder = Path(__file__).parent / "reports"
        folder.mkdir(exist_ok=True)
        np.savez_compressed(
            folder / f"straighten_{len(surfaces)}.npz", image=image, wall=full_masks["wall"],
            floor=full_masks["floor"], ceiling=ceiling, guard=guard,
            faces=faces if faces is not None else np.zeros(0, np.uint8))
    if "wall" in full_masks and "floor" in full_masks and os.getenv("WS_STRAIGHTEN", "0") == "1":
        full_masks["wall"], full_masks["floor"], ceiling = straighten.straighten(
            full_masks["wall"], full_masks["floor"], ceiling, guard, faces=faces)
    if "floor" in full_masks and "wall" in full_masks and os.getenv("WS_LEVEL_FLOOR", "1") != "0":
        full_masks["floor"] = straighten.level_far_floor(full_masks["floor"], full_masks["wall"], guard)
    # The browser subtracts this hard-edged ceiling mask from the walls. Where it
    # overlaps the soft wall mask it bites a sawtooth into the edge, so the wall wins.
    if "wall" in full_masks:
        ceiling = np.where(full_masks["wall"] > 0.02, 0, ceiling).astype(np.float32)
    for surface, region in zip(surfaces, assign_regions(width, height, surfaces)):
        kind = str(surface.get("type", ""))
        prob = probs.get(kind, np.zeros((height, width), dtype=np.float32))
        prob_here = prob
        alpha = full_masks[kind] * region
        print(f"{kind}: {float((alpha > 0.5).mean()):.1%} foto (model: {float((prob_here > 0.5).mean()):.1%}, tertutup objek: {float(((prob_here > 0.5) & (guard > 0)).mean()):.1%})")
        coverage = float((alpha > 0.5).mean())
        save_debug(image, f"surface_{len(masks):02d}_{kind}", alpha > 0.5)
        save_debug(image, f"semantic_{len(masks):02d}_{kind}", prob > 0.5)
        accepted = coverage >= (0.0001 if kind == "wall" else 0.004)
        masks.append({"w": width, "h": height, "data": encode(np.round(alpha * 255))} if accepted else None)
        quality.append({"accepted": accepted, "confidence": round(min(0.96, coverage * 3.5), 3), "imageCoverage": round(coverage, 4), "confidenceKind": "coverage-heuristic"})
    ceiling = np.round(ceiling * 255)
    return masks, quality, {"w": width, "h": height, "data": encode(ceiling)}


@app.get("/api/vision/health")
def health():
    return {"ok": True, "revision": "sam2-local", "loaded": predictor is not None, "cuda": torch.cuda.is_available()}


@app.post("/api/vision/analyze")
def analyze(body: Analyze):
    with analysis_lock, torch.inference_mode():
        return analyze_locked(body)

def analyze_locked(body: Analyze):
    try:
        image = decode_image(body.image)
        model = load_predictor()
        if os.getenv("WS_ENHANCE") == "1":
            image = enhance(image)
        model.set_image(image)
        for old in (Path(__file__).parent / "reports").glob("*.jpg"):
            old.unlink()
        height, width = image.shape[:2]
        guard = np.zeros((height, width), dtype=np.uint8)
        warnings = []
        prompts = []
        try:
            prompts = sorted(detected_object_prompts(image), key=lambda p: p["score"], reverse=True)
        except Exception as detector_error:
            warnings.append("grounding-dino: " + str(detector_error)[:100])
        for item in body.objects[:12]:
            if str(item.get("label", "")).lower().startswith("cv"):
                continue  # tebakan heuristik browser sering menelan lantai atau dinding
            box = item.get("bbox") or item.get("box")
            if isinstance(box, list) and len(box) == 4 and not any(box_iou(box, p["box"]) >= 0.68 for p in prompts):
                prompts.append({"label": str(item.get("label", "object"))[:35], "box": box, "score": float(item.get("score", item.get("confidence", 0)) or 0)})
        accepted = []
        instances = []
        rejected = []
        for item in prompts[:MAX_PROMPTS]:
            # The browser uses `bbox`; retain `box` for direct API clients.
            box = item.get("bbox") or item.get("box")
            if not isinstance(box, list) or len(box) != 4:
                continue
            x0, y0, x1, y1 = [float(v) for v in box]
            if not all(np.isfinite([x0, y0, x1, y1])) or not (0 <= x0 < x1 <= 1 and 0 <= y0 < y1 <= 1):
                continue
            pixels = np.array([x0 * width, y0 * height, x1 * width, y1 * height], dtype=np.float32)
            masks, scores, _ = model.predict(box=pixels, multimask_output=True)
            box_area = max(1, int((x1 - x0) * width * (y1 - y0) * height))
            label = str(item.get("label", "object")).lower()
            small_object = any(k in label for k in ("faucet", "tap", "socket", "switch"))
            minimum_coverage = 0.002 if small_object else 0.04
            min_score = 0.65 if small_object else 0.72
            candidates = []
            for index in np.argsort(scores)[::-1]:
                mask = np.asarray(masks[index]).astype(bool, copy=False)
                area = int(mask.sum())
                if scores[index] < min_score or area < box_area * minimum_coverage or area > box_area * 1.45:
                    continue
                bx0, by0 = max(0, int(x0 * width)-3), max(0, int(y0 * height)-3)
                bx1, by1 = min(width, int(np.ceil(x1 * width))+3), min(height, int(np.ceil(y1 * height))+3)
                inside = int(mask[by0:by1, bx0:bx1].sum()) / max(1, area)
                if inside >= 0.85:
                    candidates.append((int(index), mask))
            if not candidates:
                rejected.append({"label": label[:35], "score": float(np.max(scores))})
                continue
            index, mask = candidates[0]
            save_debug(image, f"object_{len(accepted):02d}_{label}", mask)
            guard[mask] = 255
            instances.append((label, mask))
            accepted.append({"label": str(item.get("label", "object"))[:35], "box": [x0, y0, x1, y1], "score": float(scores[index])})
        guard = close_holes(guard)
        surface_masks, surface_quality, ceiling_mask = [], [], None
        selections = {}
        try:
            surface_masks, surface_quality, ceiling_mask = semantic_masks(image, body.surfaces, guard, instances, warnings, selections)
        except Exception as semantic_error:
            traceback.print_exc()
            warnings.append("semantic: " + str(semantic_error)[:100])
        geometry3d = selections.get("geometry3d")
        payload = {"w": width, "h": height, "data": encode(guard)}
        return {"ok": True, "guard": payload, "authority": payload, "objects": accepted, "surfaceMasks": surface_masks, "surfaceQuality": surface_quality, "ceilingMask": ceiling_mask, "geometry3d": geometry3d, "stats": {"models": {"sam2": True, "groundingDino": not any(warning.startswith("grounding-dino:") for warning in warnings), "semantic": bool(surface_masks)}, "promptCount": len(prompts), "predictCalls": min(len(prompts), MAX_PROMPTS), "acceptedObjects": len(accepted), "rejectedObjects": rejected, "surfaceQuality": surface_quality, "input": {"width": width, "height": height, "device": device, "checkpoint": checkpoint_name}, "warnings": warnings}}
    except HTTPException:
        raise
    except Exception as error:
        raise HTTPException(503, str(error)[:240])


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="127.0.0.1", port=8765)
