import argparse
from dataset import assign_splits,load_manifest,save_manifest,validate
if __name__=="__main__":
    parser=argparse.ArgumentParser();parser.add_argument("--manifest",required=True);parser.add_argument("--root",required=True);parser.add_argument("--seed",type=int,default=2026);args=parser.parse_args()
    data=load_manifest(args.manifest);errors=validate(data,args.root)
    if errors:raise SystemExit("\n".join(errors))
    print(assign_splits(data,args.seed));save_manifest(args.manifest,data)
