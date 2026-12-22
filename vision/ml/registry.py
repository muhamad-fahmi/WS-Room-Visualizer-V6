import argparse,json
from pathlib import Path
def mean_iou(report):
    values=[metric["iou"] for row in report.get("results",[]) for metric in row["classes"].values()]
    return sum(values)/len(values) if values else 0
if __name__=="__main__":
    p=argparse.ArgumentParser();p.add_argument("--registry",required=True);p.add_argument("--checkpoint",required=True);p.add_argument("--report",required=True);p.add_argument("--version",required=True);a=p.parse_args()
    report=json.loads(Path(a.report).read_text());candidate=mean_iou(report);registry=json.loads(Path(a.registry).read_text()) if Path(a.registry).exists() else {"checkpoints":[],"promoted":None};baseline=max((x["mean_iou"] for x in registry["checkpoints"] if x.get("promoted")),default=-1)
    entry={"version":a.version,"checkpoint":a.checkpoint,"mean_iou":candidate,"report":a.report,"promoted":candidate>baseline};registry["checkpoints"].append(entry)
    if entry["promoted"]:registry["promoted"]=a.version
    Path(a.registry).write_text(json.dumps(registry,indent=2)+"\n");print(json.dumps(entry))
