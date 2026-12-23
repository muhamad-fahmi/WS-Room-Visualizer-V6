import base64
import io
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
    global predictor, device
    if predictor is not None:
        return predictor
    from sam2.build_sam import build_sam2
    from sam2.sam2_image_predictor import SAM2ImagePredictor

    device = "cuda" if torch.cuda.is_available() and os.getenv("WS_VISION_DEVICE") != "cpu" else "cpu"
    root = Path(__file__).parent
    checkpoint = Path(os.getenv("WS_SAM2_CHECKPOINT", root / "checkpoints" / "sam2.1_hiera_small.pt"))
    if not checkpoint.exists():
        from huggingface_hub import hf_hub_download
        checkpoint.parent.mkdir(parents=True, exist_ok=True)
        downloaded = hf_hub_download("facebook/sam2.1-hiera-small", "sam2.1_hiera_small.pt", local_dir=str(checkpoint.parent))
        checkpoint = Path(downloaded)
    model = build_sam2("configs/sam2.1/sam2.1_hiera_s.yaml", str(checkpoint), device=device)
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
    queries = ["mirror", "bathroom sink", "countertop", "faucet", "door"]
    pil = Image.fromarray(image)
    inputs = processor(images=pil, text=". ".join(queries) + ".", return_tensors="pt")
    inputs = {key: value.to(device) if hasattr(value, "to") else value for key, value in inputs.items()}
    with torch.inference_mode():
        outputs = model(**inputs)
    result = processor.post_process_grounded_object_detection(
        outputs,
        inputs["input_ids"],
        box_threshold=0.25,
        text_threshold=0.2,
        target_sizes=[(image.shape[0], image.shape[1])],
    )[0]
    height, width = image.shape[:2]
    prompts = []
    for index, box in enumerate(result["boxes"]):
        x0, y0, x1, y1 = [float(value) for value in box.tolist()]
        normalized = [max(0, x0 / width), max(0, y0 / height), min(1, x1 / width), min(1, y1 / height)]
        if normalized[2] - normalized[0] < 0.012 or normalized[3] - normalized[1] < 0.012:
            continue
        label = result.get("text_labels", ["object"] * len(result["boxes"]))[index]
        prompts.append({"label": str(label)[:35], "box": normalized, "score": float(result["scores"][index])})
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
        quality.append({"accepted": accepted, "confidence": round(min(0.96, coverage * 3.5), 3)})
    ceiling = np.isin(labels, ids["ceiling"])
    return masks, quality, {"w": image.shape[1], "h": image.shape[0], "data": encode(ceiling * 255)}


@app.get("/api/vision/health")
def health():
    return {"ok": True, "revision": "sam2-local", "loaded": predictor is not None, "cuda": torch.cuda.is_available()}


@app.post("/api/vision/analyze")
def analyze(body: Analyze):
    try:
        image = decode_image(body.image)
        model = load_predictor()
        model.set_image(image)
        height, width = image.shape[:2]
        guard = np.zeros((height, width), dtype=np.uint8)
        warnings = []
        prompts = []
        for item in body.objects[:12]:
            box = item.get("bbox") or item.get("box")
            if isinstance(box, list) and len(box) == 4:
                prompts.append({"label": str(item.get("label", "object"))[:35], "box": box, "score": float(item.get("score", 0))})
        try:
            for detected in detected_object_prompts(image):
                if not any(box_iou(detected["box"], existing["box"]) >= 0.68 for existing in prompts):
                    prompts.append(detected)
        except Exception as detector_error:
            warnings.append("grounding-dino: " + str(detector_error)[:100])
        accepted = []
        rejected = []
        for item in prompts[:12]:
            # The browser uses `bbox`; retain `box` for direct API clients.
            box = item.get("bbox") or item.get("box")
            if not isinstance(box, list) or len(box) != 4:
                continue
            x0, y0, x1, y1 = [float(v) for v in box]
            if x1 <= x0 or y1 <= y0:
                continue
            pixels = np.array([x0 * width, y0 * height, x1 * width, y1 * height], dtype=np.float32)
            masks, scores, _ = model.predict(box=pixels, multimask_output=True)
            index = int(np.argmax(scores))
            # SAM2 may return a float 0/1 raster on some Torch builds.  It
            # must be boolean before it is used to index the guard raster.
            mask = np.asarray(masks[index]).astype(bool, copy=False)
            area = int(mask.sum())
            box_area = max(1, int((x1 - x0) * width * (y1 - y0) * height))
            minimum_coverage = 0.002 if str(item.get("label", "")).lower() in {"faucet", "tap"} else 0.04
            if scores[index] < 0.72 or area < box_area * minimum_coverage or area > box_area * 1.45:
                rejected.append({"label": str(item.get("label", "object"))[:35], "score": float(scores[index])})
                continue
            guard[mask] = 255
            accepted.append({"label": str(item.get("label", "object"))[:35], "box": [x0, y0, x1, y1], "score": float(scores[index])})
        payload = {"w": width, "h": height, "data": encode(guard)}
        surface_masks, surface_quality, ceiling_mask = [], [], None
        try:
            surface_masks, surface_quality, ceiling_mask = semantic_masks(image, body.surfaces)
        except Exception as semantic_error:
            warnings.append("semantic: " + str(semantic_error)[:100])
        return {"ok": True, "guard": payload, "authority": payload, "objects": accepted, "surfaceMasks": surface_masks, "surfaceQuality": surface_quality, "ceilingMask": ceiling_mask, "stats": {"models": {"sam2": True, "groundingDino": not any(warning.startswith("grounding-dino:") for warning in warnings), "semantic": bool(surface_masks)}, "promptCount": len(prompts), "predictCalls": min(len(prompts), 12), "acceptedObjects": len(accepted), "rejectedObjects": rejected, "surfaceQuality": surface_quality, "input": {"width": width, "height": height, "device": device, "checkpoint": "sam2.1_hiera_small"}, "warnings": warnings}}
    except HTTPException:
        raise
    except Exception as error:
        raise HTTPException(503, str(error)[:240])


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="127.0.0.1", port=8765)
