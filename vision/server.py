import base64
import io
import inspect
import threading
import os
from pathlib import Path

import numpy as np
import torch
import torch.nn.functional as F
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel
from PIL import Image, ImageDraw

app = FastAPI()
predictor = None
semantic_processor = None
semantic_model = None
detector_processor = None
detector_model = None
device = None
analysis_lock = threading.Lock()
checkpoint_name = None
REVISION = "local-mask-review-2"
MAX_PROMPTS = 24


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
    queries = ["mirror", "bathroom sink", "countertop", "faucet", "door", "door frame", "window", "cabinet", "bathroom vanity", "vanity cabinet", "sink cabinet", "toilet", "furniture"]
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
        prompts.append({"label": str(label)[:35], "box": normalized, "score": float(result["scores"][index]), "source": "grounding-dino"})
    return prompts


def semantic_masks(image: np.ndarray, surfaces: list[dict]):
    """Semantic evidence for architectural classes; keeps independent planes."""
    global semantic_processor, semantic_model
    if semantic_model is None:
        from transformers import AutoImageProcessor, SegformerForSemanticSegmentation
        name = "nvidia/segformer-b0-finetuned-ade-512-512"
        semantic_processor = AutoImageProcessor.from_pretrained(name)
        semantic_model = SegformerForSemanticSegmentation.from_pretrained(name).to(device).eval()
    inputs = semantic_processor(images=Image.fromarray(image), return_tensors="pt")
    inputs = {key: value.to(device) for key, value in inputs.items()}
    with torch.inference_mode():
        logits = semantic_model(**inputs).logits
    labels = F.interpolate(logits, size=image.shape[:2], mode="bilinear", align_corners=False).argmax(1)[0].cpu().numpy()
    names = {int(key): str(value).lower() for key, value in semantic_model.config.id2label.items()}
    ids = {kind: [key for key, name in names.items() if name == kind] for kind in ("wall", "floor", "ceiling")}
    masks, quality = [], []
    for surface in surfaces:
        wanted = ids.get(str(surface.get("type", "")), [])
        mask = np.isin(labels, wanted) if wanted else np.zeros(labels.shape, dtype=bool)
        # Semantic classes only say "wall"; the existing calibrated polygon
        # separates wall faces. Intersecting them prevents one wall raster from
        # leaking across a corner into its neighbour.
        poly = surface.get("poly") or surface.get("quad") or []
        if isinstance(poly, list) and len(poly) >= 3:
            region_image = Image.new("1", (image.shape[1], image.shape[0]))
            points = [(float(point[0]) * image.shape[1], float(point[1]) * image.shape[0]) for point in poly]
            ImageDraw.Draw(region_image).polygon(points, fill=1)
            mask &= np.asarray(region_image, dtype=bool)
        coverage = float(mask.mean())
        accepted = bool(wanted and coverage >= 0.004)
        masks.append({"w": image.shape[1], "h": image.shape[0], "data": encode(mask * 255)} if accepted else None)
        quality.append({"accepted": accepted, "confidence": round(min(0.96, coverage * 3.5), 3), "imageCoverage": round(coverage, 4), "confidenceKind": "coverage-heuristic"})
    ceiling = np.isin(labels, ids["ceiling"])
    return masks, quality, {"w": image.shape[1], "h": image.shape[0], "data": encode(ceiling * 255)}


@app.get("/api/vision/health")
def health():
    return {"ok": True, "revision": REVISION, "loaded": predictor is not None, "cuda": torch.cuda.is_available()}


@app.post("/api/vision/analyze")
def analyze(body: Analyze):
    with analysis_lock, torch.inference_mode():
        return analyze_locked(body)

def analyze_locked(body: Analyze):
    try:
        image = decode_image(body.image)
        model = load_predictor()
        model.set_image(image)
        height, width = image.shape[:2]
        guard = np.zeros((height, width), dtype=np.uint8)
        warnings = []
        prompts = []
        for item in body.objects[:MAX_PROMPTS]:
            box = item.get("bbox") or item.get("box")
            if isinstance(box, list) and len(box) == 4:
                prompts.append({"label": str(item.get("label", "object"))[:35], "box": box, "score": float(item.get("score", item.get("confidence", 0)) or 0), "source": str(item.get("source", "client"))})
        try:
            for detected in detected_object_prompts(image):
                if not any(str(detected["label"]).lower() == str(existing["label"]).lower() and box_iou(detected["box"], existing["box"]) >= 0.95 for existing in prompts):
                    prompts.append(detected)
        except Exception as detector_error:
            warnings.append("grounding-dino: " + str(detector_error)[:100])
        # Prefer named detections over generic CV blobs when the budget is full.
        prompts.sort(key=lambda item: (
            "cv" in str(item.get("source", "")).lower() or
            "cv foreground" in str(item.get("label", "")).lower(),
            -float(item.get("score", 0)),
        ))
        accepted = []
        rejected = []
        accepted_masks = []
        duplicates = []
        predict_calls = 0
        for item in prompts[:MAX_PROMPTS]:
            # The browser uses `bbox`; retain `box` for direct API clients.
            box = item.get("bbox") or item.get("box")
            if not isinstance(box, list) or len(box) != 4:
                continue
            x0, y0, x1, y1 = [float(v) for v in box]
            if not all(np.isfinite([x0, y0, x1, y1])) or not (0 <= x0 < x1 <= 1 and 0 <= y0 < y1 <= 1):
                continue
            pixels = np.array([x0 * width, y0 * height, x1 * width, y1 * height], dtype=np.float32)
            predict_calls += 1
            masks, scores, _ = model.predict(box=pixels, multimask_output=True)
            box_area = max(1, int((x1 - x0) * width * (y1 - y0) * height))
            label = str(item.get("label", "object")).lower()
            small_object = label in {"faucet", "tap"}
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
            # Only suppress near-identical same-label masks. Nested sink/vanity
            # and faucet masks remain distinct; box overlap alone is insufficient.
            duplicate = False
            for previous_label, previous_mask in accepted_masks:
                if previous_label != label:
                    continue
                intersection = int(np.logical_and(mask, previous_mask).sum())
                union_area = int(np.logical_or(mask, previous_mask).sum())
                if intersection / max(1, union_area) >= 0.98:
                    duplicate = True
                    break
            if duplicate:
                duplicates.append({"label": label, "reason": "same-label-mask-iou>=0.98"})
                continue
            accepted_masks.append((label, mask.copy()))
            guard[mask] = 255
            accepted.append({"label": str(item.get("label", "object"))[:35], "box": [x0, y0, x1, y1], "score": float(scores[index])})
        payload = {"w": width, "h": height, "data": encode(guard)}
        surface_masks, surface_quality, ceiling_mask = [], [], None
        try:
            surface_masks, surface_quality, ceiling_mask = semantic_masks(image, body.surfaces)
        except Exception as semantic_error:
            warnings.append("semantic: " + str(semantic_error)[:100])
        return {"ok": True, "guard": payload, "authority": payload, "objects": accepted, "surfaceMasks": surface_masks, "surfaceQuality": surface_quality, "ceilingMask": ceiling_mask, "stats": {"revision": REVISION, "promptLimit": MAX_PROMPTS, "skippedPrompts": max(0, len(prompts) - MAX_PROMPTS), "duplicateObjects": duplicates, "models": {"sam2": True, "groundingDino": not any(warning.startswith("grounding-dino:") for warning in warnings), "semantic": bool(surface_masks)}, "promptCount": len(prompts), "predictCalls": predict_calls, "acceptedObjects": len(accepted), "rejectedObjects": rejected, "surfaceQuality": surface_quality, "input": {"width": width, "height": height, "device": device, "checkpoint": checkpoint_name}, "warnings": warnings}}
    except HTTPException:
        raise
    except Exception as error:
        raise HTTPException(503, str(error)[:240])


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="127.0.0.1", port=8765)






