# WS architectural ML pipeline

Training is offline. Production inference never reads this directory except when a promoted checkpoint is explicitly configured.

Each manifest item must provide an image, indexed semantic mask, instance masks, physical-occlusion mask, architectural boundaries, plane metadata, shadow regions, room ID, and verification status. Imported Label Studio and CVAT records start as `candidate`; a reviewer must add masks and mark them `verified` before splitting or training.

```powershell
.\.venv\Scripts\python.exe -m pip install -r vision/requirements-train.txt
.\.venv\Scripts\python.exe vision/ml/import_annotations.py --manifest vision/dataset/manifest.json --format label-studio --input labels.json
 .\.venv\Scripts\python.exe vision/ml/register_candidates.py --manifest vision/dataset/manifest.json "D:\Devlab\coba test\1b14d03daa62ce5bd521f569632ff342.jpg" "D:\Devlab\coba test\0fdce0153cd2c9a4188722b12922d2cb.jpg"
.\.venv\Scripts\python.exe vision/ml/prepare_dataset.py --manifest vision/dataset/manifest.json --root vision/dataset
 .\.venv\Scripts\python.exe vision/ml/train_segformer.py --manifest vision/dataset/manifest.json --root vision/dataset --output vision/checkpoints/segformer-001
.\.venv\Scripts\python.exe vision/ml/evaluate.py --manifest vision/dataset/manifest.json --root vision/dataset --predictions predictions --out reports/test.json
.\.venv\Scripts\python.exe vision/ml/registry.py --registry vision/models/registry.json --checkpoint checkpoints/model --report reports/test.json --version segformer-001
```

The registry promotes only a checkpoint whose independent-test mean IoU exceeds the currently promoted checkpoint. Review model-card licenses, dataset consent, and commercial terms before training or distribution. Do not place customer photos, annotations, or weights in Git.
