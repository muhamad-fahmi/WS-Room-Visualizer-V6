# V8 golden benchmark

Each approved photo has a directory under `vision/benchmark/cases/` containing the source image, verified annotations, and a generated run directory. Annotation files are local-only and excluded from Git.

Run a case only after its `surfaces.json` has been reviewed:

```powershell
.\.venv\Scripts\python.exe vision/benchmark/run_case.py --image "D:\Devlab\coba test\1b14d03daa62ce5bd521f569632ff342.jpg" --surfaces vision/benchmark/cases/living-room/surfaces.json --out vision/benchmark/runs/living-room
```

The runner saves the original image and raw analysis response. It refuses to invent masks, metrics, or annotations. Add verified ground truth before reporting quality numbers.
