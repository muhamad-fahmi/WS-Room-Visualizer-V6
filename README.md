# WS Room Visualizer V7
Wisma Sehati — internal pilot, local source project. This is a deterministic
surface visualizer rather than a generative room editor. This copy does not
deploy or publish the hosted pilot.

## Quick start — Windows / VS Code

Install Node.js 22+ and Python 3.11 (64-bit). Extract the ZIP, open
`ws-room-visualizer-v6` in VS Code, then open two PowerShell terminals.

**Terminal 1 — recommended Local Vision Pro** (first setup)

```powershell
py -3.11 -m venv .venv
.\.venv\Scripts\python.exe -m pip install --upgrade pip
.\.venv\Scripts\python.exe -m pip install -r vision/requirements.txt
.\.venv\Scripts\python.exe vision/server.py
```

If the Windows launcher `py` is unavailable, use `python -m venv .venv`.
Model weights are downloaded to the Hugging Face cache on the first analysis,
not included in the ZIP. Allow several GB of free disk space and adequate RAM.
CPU works in principle but inference may take minutes; NVIDIA CUDA is selected
when a compatible CUDA PyTorch install and GPU are present. To force CPU,
set `$env:WS_VISION_DEVICE="cpu"` before starting the Python server. On a
CPU-only system you can install the matching CPU builds of PyTorch/torchvision
using the official PyTorch wheel index before installing the requirements.
Models are retained in RAM for subsequent images. Do not start multiple
sidecars. The process serializes requests to avoid exhausting memory.

**Terminal 2 — app:**

```powershell
npm run dev
```

Use `npm run vision` for the sidecar after the virtual environment has been
created. It explicitly uses `.venv` so globally installed Python packages do
not override the tested dependency set.

There are no Node dependencies to install. Open **http://127.0.0.1:4173**.
Upload a room image; the default **Local Vision Pro** engine automatically
tries the loopback sidecar on port 8765. Open **Detail AI** to see the actual
models that completed, object contours accepted, pixels removed/added,
plane fits, vanishing-line evidence and errors. Choose the Wall/Floor group
or individual wall, then a material. Use Compare, Mask, and Edit mask for
inspection. Ctrl+C stops each terminal.

### Lightweight modes
- Without Python: `npm run dev` alone is enough. Choose **Computer vision lokal**
  for offline geometric proposals; **Hybrid Vision** for browser-side
  YOLOS/SlimSAM/Depth Anything V2 (downloads model assets on first use).
  If Pro is unavailable the app explicitly falls back to browser Hybrid Vision.
- OpenCV-only sidecar: install `vision/requirements-cv.txt`, set
  `$env:WS_VISION_CV_ONLY="1"`, and run `vision/server.py`. It returns
  structural lines and CV masks, not AI instance masks.

### Optional Cloudflare Workers AI
Copy `.env.example` to `.env` and enter your own values:
```dotenv
CLOUDFLARE_ACCOUNT_ID=your_account_id
CLOUDFLARE_API_TOKEN=your_scoped_token
```
Restart Terminal 2, select Cloudflare Workers AI in the AI dialog, test the
connection and activate. No secrets belong in source, Git or the ZIP. The
Cloudflare mode sends images over the provider API; local Pro and Hybrid do
not. Cloudflare vision gives object/plane hints, not a dedicated pixel-level
segmentation model. Check actual photo inference separately from the color
challenge. Cloudflare inference may consume your account quota.

## What changed in V7 (P0)

1. **Persistent ceiling exclusion:** a detected ceiling is now part of the
   same exclusion stack as object masks, so a later local or Cloudflare mask
   merge cannot make it tileable again. Semantic wall masks exclude ceiling
   pixels before their confidence is calculated.
2. **Confidence-gated semantic planes:** local semantic plane masks now carry
   agreement, visible coverage, and confidence. A wall/floor proposal that
   disagrees with the semantic prediction is marked for manual correction,
   rather than being silently rendered.

## Existing V6 capabilities

1. **Instance-first masking:** Grounding DINO queries open-vocabulary
   objects, including toilet, sink, dispenser, faucet, hose, signage, mirror,
   drain, furniture and ceiling. SAM2.1 box-prompted masks are scored and
   checked for containment and coverage; uncertain masks are rejected rather
   than blindly masking a bounding box. OpenCV GrabCut refines only a narrow
   contour band and does not dilate the whole silhouette. Thin structures do
   not undergo aggressive erosion. Accepted instance contours replace coarse
   CV pixels in validated regions; independently confirmed masks are kept.
2. **Automatic room geometry:** CV proposes wall/floor junctions. Local Pro
   extracts long line segments with OpenCV LSD while rejecting segments on
   protected objects. Depth Anything V2 fits robust relative inverse-depth
   planes; their intersection can recalibrate a corner when residual and
   proximity checks pass. Validated SAM2 floor outlines can refine the
   floor/wall edge with robust line fitting. Floor semantic/depth agreement
   can remove erroneous CV protection on planar floor pixels.
3. **Shared perspective:** a two-wall room has one projective corner, one
   vertical coordinate and shared floor axes. Horizontal vanishing directions
   are constrained to a common horizon with evidence-based estimation and a
   bounded fallback. Wall rows share the seam phase and floor axes align
   with the two adjoining walls. Physical dimensions remain approximate
   from a single photo; no guarantee of accurate scale without measurement.
4. **Progressive fallback:** local CV and browser model paths are retained;
   the browser mask fusion now avoids reintroducing obsolete coarse pixels
   in accepted instance regions. Manual polygon, hole, brush, perspective
   calibration, material size, grout, layout, original image and JPEG export
   remain available.

## Repository
- `web/` frontend, original generated demo templates, procedural/sample materials.
- `web/geometry-engine.js` shared projective calibration and Hough evidence.
- `web/fusion-engine.js` accepted mask replacement and layer priority.
- `web/seg-worker.js` browser inference fallback.
- `vision/engine.py` local DINO/SAM2/OpenCV/depth pipeline.
- `vision/server.py` loopback, single-analysis sidecar.
- `worker/handler.mjs` Cloudflare proxy; `scripts/dev.mjs` loopback web server.
- `scripts/check-v6.mjs` synthetic mask leakage / projective seam regressions.
- `vision/check_geometry.py` pure numerical depth intersection test.

## Models / licenses
Model cards publish Apache-2.0 licenses for:
- Grounding DINO Tiny: https://huggingface.co/IDEA-Research/grounding-dino-tiny
- SAM2.1 Hiera Small: https://huggingface.co/facebook/sam2.1-hiera-small
- Depth Anything V2 Small: https://huggingface.co/depth-anything/Depth-Anything-V2-Small-hf

Model and dependency licenses, training-data rights, website privacy
requirements, and model revisions must be reviewed before commercial rollout.
All materials bundled are demo assets, not Wisma Sehati's actual catalog.
Photos are kept in process/browser memory; no backend photo storage is added.
Never expose the dev server or unauthenticated sidecar to the public internet.

## Test / limitations

```powershell
npm test
.\.venv\Scripts\python.exe vision/check_geometry.py
```

JS build, mocked Workers AI, foreground, graph cut, contour fusion, and
projective seam tests passed in the development workspace. On a deterministic
synthetic coarse-mask test, false-protected halo pixels fell from 3,090 to 563,
with no fixture pixels lost. The shared seams agreed within floating-point
rounding. Browser-independent CV ran on the supplied real bathroom photo and
identified three geometric candidates; precise boundaries remain estimates.
The real photo, API keys, and generated preview exports are excluded from this ZIP.
The workspace did not have OpenCV/PyTorch or downloadable weights and its
headless Chromium binary was unavailable. Therefore, this release does **not**
claim verified end-to-end Pro model inference or a pixel-accurate real-photo
result. Test on your own PC and review Detail AI; acceptance gates are designed
to report actual model execution rather than a fake connection status.

Before a commercial release, label representative real photos with per-plane
and occlusion ground truth, measure object leakage and false background
protection separately, test perspective and product color fidelity across
devices and deploy only after meeting the agreed quality targets.
