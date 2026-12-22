import argparse,json
from pathlib import Path
import torch
from torch.utils.data import Dataset
from PIL import Image
from transformers import AutoImageProcessor,SegformerForSemanticSegmentation,Trainer,TrainingArguments
from dataset import CLASSES,load_manifest

class SurfaceDataset(Dataset):
    def __init__(self,items,root,processor):self.items=items;self.root=Path(root);self.processor=processor
    def __len__(self):return len(self.items)
    def __getitem__(self,index):
        item=self.items[index];image=Image.open(self.root/item["image"]).convert("RGB");mask=Image.open(self.root/item["semantic_mask"]).convert("L")
        batch=self.processor(images=image,segmentation_maps=mask,return_tensors="pt")
        return {key:value[0] for key,value in batch.items()}

def rows(manifest,split):return [item for item in manifest["items"] if item.get("status")=="verified" and item.get("split")==split and item.get("semantic_mask")]
if __name__=="__main__":
    parser=argparse.ArgumentParser();parser.add_argument("--manifest",required=True);parser.add_argument("--root",required=True);parser.add_argument("--output",required=True);parser.add_argument("--model",default="nvidia/segformer-b0-finetuned-ade-512-512");parser.add_argument("--epochs",type=float,default=20);parser.add_argument("--batch-size",type=int,default=2);args=parser.parse_args()
    manifest=load_manifest(args.manifest);train=rows(manifest,"train");validation=rows(manifest,"val")
    if not train or not validation:raise SystemExit("Verified train and val annotations are required before training.")
    processor=AutoImageProcessor.from_pretrained(args.model,do_reduce_labels=False)
    model=SegformerForSemanticSegmentation.from_pretrained(args.model,num_labels=len(CLASSES),id2label={v:k for k,v in CLASSES.items()},label2id=CLASSES,ignore_mismatched_sizes=True)
    options=TrainingArguments(output_dir=args.output,learning_rate=6e-5,num_train_epochs=args.epochs,per_device_train_batch_size=args.batch_size,per_device_eval_batch_size=args.batch_size,eval_strategy="epoch",save_strategy="epoch",load_best_model_at_end=True,metric_for_best_model="eval_loss",greater_is_better=False,remove_unused_columns=False,report_to=[])
    trainer=Trainer(model=model,args=options,train_dataset=SurfaceDataset(train,args.root,processor),eval_dataset=SurfaceDataset(validation,args.root,processor),processing_class=processor)
    trainer.train();trainer.save_model(args.output);processor.save_pretrained(args.output)
    Path(args.output,"training-manifest.json").write_text(json.dumps({"source_manifest":args.manifest,"classes":CLASSES,"train":len(train),"val":len(validation)},indent=2)+"\n")
