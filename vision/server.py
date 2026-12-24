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
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel
from PIL import Image, ImageDraw, ImageFilter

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
            owner[(owner < 0) & np.asarray(region, dtype=bool)] = i
            centers.append(float(np.mean([p[0] for p in points])))
        # Pixels outside all polygons go to the horizontally nearest surface.
        nearest = np.abs(np.arange(width)[:, None] - np.array(centers)[None, :]).argmin(1)
        fallback = np.broadcast_to(np.array(members)[nearest], owner.shape)
        owner = np.where(owner < 0, fallback, owner)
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


def filter_instances(guard: np.ndarray, instances: list, wall: np.ndarray):
    """Rebuild the guard without mirror/window masks that actually cover the wall around them."""
    keep = np.zeros_like(guard)
    for label, mask in instances:
        broad = any(word in label for word in ("mirror", "window", "cabinet", "furniture", "vanity"))
        limit = 0.6 if any(word in label for word in ("mirror", "window")) else 0.8
        if broad and float((wall[mask] > 0.5).mean()) > limit:
            print(f"Mask '{label}' dibuang: sebagian besar ternyata dinding")
            continue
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
    gray = image.astype(np.float64).mean(axis=2) / 255.0
    mg, ma = box_mean(gray, r), box_mean(a, r)
    slope = (box_mean(gray * a, r) - mg * ma) / (box_mean(gray * gray, r) - mg * mg + 1e-4)
    out = box_mean(slope, r) * gray + box_mean(ma - slope * mg, r)
    # Keep about one pixel of anti-aliasing, then cut objects out exactly.
    soft = np.clip(box_mean((guard > 0).astype(np.float64), 1) * 1.5, 0, 1)
    return np.clip((out - 0.5) * 3 + 0.5, 0, 1) * (1 - soft) * (guard == 0)


def semantic_masks(image: np.ndarray, surfaces: list[dict], guard: np.ndarray, instances: list):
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
    filter_instances(guard, instances, probs["wall"])
    masks, quality = [], []
    for surface, region in zip(surfaces, assign_regions(width, height, surfaces)):
        kind = str(surface.get("type", ""))
        prob = probs.get(kind, np.zeros((height, width), dtype=np.float32))
        others = [p for name, p in probs.items() if name != kind]
        # Grow only where this class beats the other surfaces, so wall and floor never trade places.
        prob_here = probs.get(kind, np.zeros((height, width), dtype=np.float32))
        other = np.maximum.reduce(others)
        blocked = (prob_here <= other) | (prob_here < 0.08)
        alpha = snap_edges(image, np.clip((prob - 0.35) / 0.3, 0, 1) * region, guard, blocked)
        alpha = alpha * ~((other > prob_here) & (other > 0.3))
        coverage = float((alpha > 0.5).mean())
        save_debug(image, f"surface_{len(masks):02d}_{kind}", alpha > 0.5)
        save_debug(image, f"semantic_{len(masks):02d}_{kind}", prob > 0.5)
        accepted = coverage >= 0.004
        masks.append({"w": width, "h": height, "data": encode(np.round(alpha * 255))} if accepted else None)
        quality.append({"accepted": accepted, "confidence": round(min(0.96, coverage * 3.5), 3), "imageCoverage": round(coverage, 4), "confidenceKind": "coverage-heuristic"})
    ceiling = (probs["ceiling"] > 0.5) * 255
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
        try:
            surface_masks, surface_quality, ceiling_mask = semantic_masks(image, body.surfaces, guard, instances)
        except Exception as semantic_error:
            traceback.print_exc()
            warnings.append("semantic: " + str(semantic_error)[:100])
        payload = {"w": width, "h": height, "data": encode(guard)}
        return {"ok": True, "guard": payload, "authority": payload, "objects": accepted, "surfaceMasks": surface_masks, "surfaceQuality": surface_quality, "ceilingMask": ceiling_mask, "stats": {"models": {"sam2": True, "groundingDino": not any(warning.startswith("grounding-dino:") for warning in warnings), "semantic": bool(surface_masks)}, "promptCount": len(prompts), "predictCalls": min(len(prompts), MAX_PROMPTS), "acceptedObjects": len(accepted), "rejectedObjects": rejected, "surfaceQuality": surface_quality, "input": {"width": width, "height": height, "device": device, "checkpoint": checkpoint_name}, "warnings": warnings}}
    except HTTPException:
        raise
    except Exception as error:
        raise HTTPException(503, str(error)[:240])


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="127.0.0.1", port=8765)