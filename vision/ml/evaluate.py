import argparse,json,time
from pathlib import Path
import numpy as np
from PIL import Image
from dataset import CLASSES,load_manifest

def mask(path):return np.asarray(Image.open(path).convert("L"),dtype=np.uint8)
def boundary(binary):
    up=np.roll(binary,1,0)!=binary;left=np.roll(binary,1,1)!=binary
    return binary&(up|left)
def score(payload,root,predictions):
    root=Path(root);predictions=Path(predictions);rows=[];started=time.monotonic()
    for item in payload["items"]:
        if item.get("status")!="verified" or item.get("split")!="test":continue
        truth=mask(root/item["semantic_mask"]);pred=mask(predictions/(Path(item["image"]).stem+".png"))
        if truth.shape!=pred.shape:raise ValueError(f"shape mismatch: {item['image']}")
        row={"image":item["image"],"classes":{}}
        for name,code in CLASSES.items():
            a=truth==code;b=pred==code;intersection=(a&b).sum();union=(a|b).sum()
            tb=boundary(a);pb=boundary(b);tp=(tb&pb).sum();precision=tp/max(1,pb.sum());recall=tp/max(1,tb.sum())
            row["classes"][name]={"iou":intersection/max(1,union),"boundary_f1":2*precision*recall/max(1e-9,precision+recall)}
        rows.append(row)
    return {"images":len(rows),"elapsed_ms":round((time.monotonic()-started)*1000),"results":rows}
if __name__=="__main__":
    parser=argparse.ArgumentParser();parser.add_argument("--manifest",required=True);parser.add_argument("--root",required=True);parser.add_argument("--predictions",required=True);parser.add_argument("--out",required=True);args=parser.parse_args()
    Path(args.out).write_text(json.dumps(score(load_manifest(args.manifest),args.root,args.predictions),indent=2)+"\n")
