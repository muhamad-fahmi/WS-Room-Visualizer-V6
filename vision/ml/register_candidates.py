import argparse
from pathlib import Path
from dataset import digest,load_manifest,save_manifest
if __name__=="__main__":
    p=argparse.ArgumentParser();p.add_argument("--manifest",required=True);p.add_argument("images",nargs="+");a=p.parse_args();data=load_manifest(a.manifest);known={item.get("sha256") for item in data["items"]}
    for raw in a.images:
        path=Path(raw);checksum=digest(path)
        if checksum in known:continue
        data["items"].append({"image":str(path.resolve()),"sha256":checksum,"room_id":path.stem,"semantic_mask":"","instances":[],"occlusion_mask":"","boundaries":[],"planes":[],"shadows":[],"status":"candidate","source":"authorized-regression"});known.add(checksum)
    save_manifest(a.manifest,data)
