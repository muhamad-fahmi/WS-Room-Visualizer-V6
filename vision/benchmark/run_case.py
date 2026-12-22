import argparse,base64,json,sys
from pathlib import Path
from PIL import Image
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from engine import analyze

def data_url(image):
    return "data:image/jpeg;base64,"+base64.b64encode(Path(image).read_bytes()).decode()
if __name__=="__main__":
    parser=argparse.ArgumentParser();parser.add_argument("--image",required=True);parser.add_argument("--surfaces",required=True);parser.add_argument("--out",required=True);args=parser.parse_args()
    source=Image.open(args.image).convert("RGB");out=Path(args.out);out.mkdir(parents=True,exist_ok=True);source.save(out/"original.png")
    surfaces=json.loads(Path(args.surfaces).read_text())
    result=analyze(source,surfaces,None)
    (out/"analysis.json").write_text(json.dumps(result,indent=2)+"\n")
    (out/"README.txt").write_text("Raw analysis only. Metrics require verified ground truth.\n")
