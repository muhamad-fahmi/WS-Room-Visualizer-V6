"""ViTMatte refinement of the narrow band around a surface mask."""

import numpy as np
from scipy import ndimage

MODEL_NAME = "hustvl/vitmatte-small-composition-1k"
_model = None
_processor = None


def make_trimap(alpha: np.ndarray, guard: np.ndarray):
    """255 = surely surface, 0 = surely not, 128 = let the model decide."""
    binary = alpha > 0.5
    radius = max(3, alpha.shape[1] // 160)
    inner = ndimage.binary_erosion(binary, iterations=radius, border_value=1)
    outer = ndimage.binary_dilation(binary, iterations=radius)
    trimap = np.zeros(alpha.shape, dtype=np.uint8)
    trimap[outer] = 128
    trimap[inner] = 255
    # Object interiors stay protected; only their rim may be re-estimated.
    trimap[ndimage.binary_erosion(guard > 0, iterations=2, border_value=1)] = 0
    return trimap


def refine(image: np.ndarray, alpha: np.ndarray, guard: np.ndarray, device: str):
    global _model, _processor
    import torch
    from PIL import Image
    from transformers import VitMatteForImageMatting, VitMatteImageProcessor

    trimap = make_trimap(alpha, guard)
    if not (trimap == 128).any():
        return alpha
    if _model is None:
        _processor = VitMatteImageProcessor.from_pretrained(MODEL_NAME)
        _model = VitMatteForImageMatting.from_pretrained(MODEL_NAME).to(device).eval()
    inputs = _processor(images=Image.fromarray(image), trimaps=Image.fromarray(trimap), return_tensors="pt")
    inputs = {key: value.to(device) for key, value in inputs.items()}
    with torch.inference_mode():
        out = _model(**inputs).alphas[0, 0].cpu().numpy()
    out = out[: alpha.shape[0], : alpha.shape[1]]  # drop the processor's padding
    result = (trimap == 255).astype(np.float32)
    band = trimap == 128
    result[band] = np.clip(out[band], 0, 1)
    return result
