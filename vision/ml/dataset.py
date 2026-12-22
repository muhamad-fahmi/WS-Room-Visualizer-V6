import hashlib,json,random
from pathlib import Path

CLASSES={"background":0,"wall":1,"floor":2,"ceiling":3,"countertop":4,"cabinet":5,"backsplash":6,"vanity":7,"stair_tread":8,"stair_riser":9}
REQUIRED=("image","semantic_mask","instances","occlusion_mask","boundaries","planes","shadows","status")

def digest(path):
    h=hashlib.sha256()
    with Path(path).open("rb") as source:
        for block in iter(lambda:source.read(1024*1024),b""):h.update(block)
    return h.hexdigest()

def load_manifest(path):
    payload=json.loads(Path(path).read_text(encoding="utf-8"))
    if payload.get("schema")!="ws-room-dataset/v1":raise ValueError("Unsupported dataset schema")
    return payload

def save_manifest(path,payload):
    payload["schema"]="ws-room-dataset/v1"
    Path(path).write_text(json.dumps(payload,indent=2,ensure_ascii=False)+"\n",encoding="utf-8")

def validate(payload,root):
    root=Path(root);seen={};errors=[]
    for index,item in enumerate(payload.get("items",[])):
        if item.get("status")=="candidate":continue
        missing=[key for key in REQUIRED if key not in item]
        if missing:errors.append(f"item {index}: missing {', '.join(missing)}");continue
        image=root/item["image"]
        if not image.is_file():errors.append(f"item {index}: missing image {item['image']}");continue
        actual=digest(image)
        if item.get("sha256") and item["sha256"]!=actual:errors.append(f"item {index}: hash mismatch")
        if actual in seen:errors.append(f"item {index}: duplicate image of item {seen[actual]}")
        seen[actual]=index
        if item["status"] not in ("candidate","verified","rejected"):errors.append(f"item {index}: invalid status")
    return errors

def assign_splits(payload,seed=2026):
    groups={}
    for item in payload.get("items",[]):
        if item.get("status")!="verified":continue
        group=item.get("room_id") or item.get("sha256") or item["image"]
        groups.setdefault(group,[]).append(item)
    keys=sorted(groups);random.Random(seed).shuffle(keys)
    n=len(keys);cut_train=round(n*.70);cut_val=round(n*.85)
    for i,key in enumerate(keys):
        split="train" if i<cut_train else "val" if i<cut_val else "test"
        for item in groups[key]:item["split"]=split
    return {split:sum(1 for item in payload.get("items",[]) if item.get("split")==split) for split in ("train","val","test")}
