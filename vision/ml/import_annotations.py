import argparse,json
from pathlib import Path
from dataset import load_manifest,save_manifest
def label_studio(payload):
    for task in payload:
        image=task.get("data",{}).get("image","").split("/",3)[-1]
        yield {"image":image,"semantic_mask":"","instances":[],"occlusion_mask":"","boundaries":[],"planes":[],"shadows":[],"status":"candidate","source":"label-studio","room_id":task.get("meta",{}).get("room_id",image)}
def cvat(payload):
    for image in payload.get("images",[]):
        yield {"image":image.get("name",""),"semantic_mask":"","instances":[],"occlusion_mask":"","boundaries":[],"planes":[],"shadows":[],"status":"candidate","source":"cvat","room_id":image.get("name","")}
if __name__=="__main__":
    p=argparse.ArgumentParser();p.add_argument("--manifest",required=True);p.add_argument("--format",choices=("label-studio","cvat"),required=True);p.add_argument("--input",required=True);a=p.parse_args()
    manifest=load_manifest(a.manifest);raw=json.loads(Path(a.input).read_text());rows=label_studio(raw) if a.format=="label-studio" else cvat(raw)
    manifest["items"].extend(rows);save_manifest(a.manifest,manifest)
