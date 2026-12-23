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
        accepted = []
        for item in body.objects[:12]:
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
            if scores[index] < 0.72 or area < box_area * 0.04 or area > box_area * 1.45:
                continue
            guard[mask] = 255
            accepted.append({"label": str(item.get("label", "object"))[:35], "box": [x0, y0, x1, y1], "score": float(scores[index])})
        payload = {"w": width, "h": height, "data": encode(guard)}
        warnings = []
        surface_masks, surface_quality, ceiling_mask = [], [], None
        try:
            surface_masks, surface_quality, ceiling_mask = semantic_masks(image, body.surfaces)
        except Exception as semantic_error:
            warnings.append("semantic: " + str(semantic_error)[:100])
        return {"ok": True, "guard": payload, "authority": payload, "objects": accepted, "surfaceMasks": surface_masks, "surfaceQuality": surface_quality, "ceilingMask": ceiling_mask, "stats": {"models": {"sam2": True, "semantic": bool(surface_masks)}, "acceptedObjects": len(accepted), "surfaceQuality": surface_quality, "warnings": warnings}}
    except HTTPException:
        raise
    except Exception as error:
        raise HTTPException(503, str(error)[:240])


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="127.0.0.1", port=8765)
