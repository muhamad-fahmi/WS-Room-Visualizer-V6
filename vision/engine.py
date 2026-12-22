"""Local hybrid room segmentation: explicit detector, instance mask, plane evidence.
No image data is sent to model hosting; only public weights are fetched.
"""
import base64, io, math, os, time
import numpy as np
from PIL import Image
import cv2

DINO="IDEA-Research/grounding-dino-tiny"
SAM="facebook/sam2.1-hiera-small"
DEPTH="depth-anything/Depth-Anything-V2-Small-hf"
SEMANTIC="nvidia/segformer-b0-finetuned-ade-512-512"
PROMPTS=[
 "toilet. sink. wash basin. vanity cabinet. mirror. soap bottle. soap dispenser. tissue dispenser. faucet. shower hose. water pipe. floor drain. wall sign. poster. towel. bathtub. shower glass.",
 "sofa. chair. table. cabinet. refrigerator. kitchen appliance. bed. pillow. curtain. window. door. picture frame. plant. rug. lamp. television. shelf. person. ceiling.",
 "floor. ceiling. "
]
MODELS={}
def raster(mask):
    a=np.ascontiguousarray(mask.clip(0,255).astype(np.uint8))
    return {"w":a.shape[1],"h":a.shape[0],"data":base64.b64encode(a.tobytes()).decode("ascii")}
def decode_raster(r,h,w):
    if not r:return np.zeros((h,w),np.uint8)
    a=np.frombuffer(base64.b64decode(r["data"],validate=True),np.uint8)
    rh,rw=int(r["h"]),int(r["w"])
    if rh<1 or rw<1 or a.size!=rh*rw or a.size>4_000_000:raise ValueError("Invalid raster")
    return cv2.resize(a.reshape(rh,rw),(w,h),interpolation=cv2.INTER_NEAREST)
def polygon_mask(poly,h,w):
    m=np.zeros((h,w),np.uint8)
    pts=np.asarray(poly,float)
    if pts.ndim!=2 or pts.shape[1]!=2 or len(pts)<3 or not np.isfinite(pts).all():return m
    pts=np.round(np.clip(pts,0,1)*[w-1,h-1]).astype(np.int32)
    cv2.fillPoly(m,[pts],255);return m
def device():
    import torch
    return "cuda" if torch.cuda.is_available() and os.environ.get("WS_VISION_DEVICE","auto")!="cpu" else "cpu"
def model_pair(kind):
    if kind in MODELS:return MODELS[kind]
    import torch
    from transformers import AutoProcessor,AutoModelForZeroShotObjectDetection,Sam2Processor,Sam2Model,AutoImageProcessor,AutoModelForDepthEstimation,AutoModelForSemanticSegmentation
    dev=device()
    if kind=="dino":p=AutoProcessor.from_pretrained(DINO);m=AutoModelForZeroShotObjectDetection.from_pretrained(DINO,use_safetensors=True)
    elif kind=="sam2":p=Sam2Processor.from_pretrained(SAM);m=Sam2Model.from_pretrained(SAM,use_safetensors=True)
    elif kind=="depth":p=AutoImageProcessor.from_pretrained(DEPTH);m=AutoModelForDepthEstimation.from_pretrained(DEPTH,use_safetensors=True)
    else:p=AutoImageProcessor.from_pretrained(SEMANTIC);m=AutoModelForSemanticSegmentation.from_pretrained(SEMANTIC,use_safetensors=True)
    m=m.to(dev).eval();MODELS[kind]=(p,m,dev);return MODELS[kind]
def overlap(a,b):
    n=max(0,min(a[2],b[2])-max(a[0],b[0]))*max(0,min(a[3],b[3])-max(a[1],b[1]))
    return n/max(1,(a[2]-a[0])*(a[3]-a[1])+(b[2]-b[0])*(b[3]-b[1])-n)
def detect(image):
    import torch
    p,m,dev=model_pair("dino");w,h=image.size;found=[]
    for prompt in PROMPTS:
        inputs=p(images=image,text=prompt,return_tensors="pt").to(dev)
        with torch.inference_mode():out=m(**inputs)
        result=p.post_process_grounded_object_detection(out,inputs.input_ids,threshold=.24,text_threshold=.23,target_sizes=[(h,w)])[0]
        labels=result.get("text_labels",result.get("labels",[]))
        for box,score,label in zip(result["boxes"].tolist(),result["scores"].tolist(),labels):
            if not isinstance(label,str):continue
            label=label.lower().strip(". ")
            box=np.clip(box,[0,0,0,0],[w-1,h-1,w-1,h-1]).tolist()
            area=(box[2]-box[0])*(box[3]-box[1])/(w*h)
            if area<.0002 or area>.93:continue
            if score<.29 and not any(x in label for x in ("hose","drain","dispenser","poster","faucet","pipe","sign")):continue
            found.append({"label":label,"box":box,"score":round(score,4),"surface":label in ("floor","cabinet","vanity cabinet")})
    result=[]
    for item in sorted(found,key=lambda x:x["score"],reverse=True):
        if not any(overlap(item["box"],v["box"])>.78 and item["surface"]==v["surface"] for v in result):result.append(item)
    return result[:28]
def tight_refinement(rgb,mask):
    """GrabCut only in a narrow trimap. Thin structures are preserved."""
    m=mask.astype(np.uint8);diameter=max(1,min(4,round(min(m.shape)*.003)))
    kernel=cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(diameter*2+1,diameter*2+1))
    core=cv2.erode(m,kernel);outer=cv2.dilate(m,kernel)
    if core.sum()<m.sum()*.35 or not core.any() or not (outer==0).any():return m
    labels=np.full(m.shape,cv2.GC_BGD,np.uint8)
    labels[outer>0]=cv2.GC_PR_BGD;labels[m>0]=cv2.GC_PR_FGD;labels[core>0]=cv2.GC_FGD
    try:
        bg=np.zeros((1,65),np.float64);fg=bg.copy()
        cv2.grabCut(rgb,labels,None,bg,fg,2,cv2.GC_INIT_WITH_MASK)
        refined=np.isin(labels,[cv2.GC_FGD,cv2.GC_PR_FGD]).astype(np.uint8)
        # Reject a contour that changed shape substantially. No blanket dilation.
        if np.count_nonzero(refined&m)/max(1,np.count_nonzero(refined|m))>=.88:return refined
    except cv2.error:pass
    return m
def segment(image,items):
    import torch
    proc,model,dev=model_pair("sam2");w,h=image.size;rgb=np.array(image);accepted=[];emb=None
    for start in range(0,len(items),4):
        group=items[start:start+4]
        boxes=[[x["box"] for x in group]]
        if emb is None:
            inputs=proc(images=image,input_boxes=boxes,return_tensors="pt").to(dev)
        else:
            inputs=proc(input_boxes=boxes,original_sizes=[[h,w]],return_tensors="pt").to(dev)
        with torch.inference_mode():
            out=model(**inputs,**({"image_embeddings":emb} if emb is not None else {}),multimask_output=True)
        emb=out.image_embeddings
        masks=proc.post_process_masks(out.pred_masks.cpu(),inputs["original_sizes"])[0].numpy()
        scores=out.iou_scores.detach().cpu().numpy()[0].reshape(len(group),-1)
        masks=masks.reshape(len(group),-1,h,w)
        for j,item in enumerate(group):
            x0,y0,x1,y1=item["box"];bw=x1-x0;bh=y1-y0
            px0=max(0,int(x0-bw*.08-3));py0=max(0,int(y0-bh*.08-3));px1=min(w,int(x1+bw*.08+4));py1=min(h,int(y1+bh*.08+4))
            best=None;quality=-1
            for k,raw in enumerate(masks[j]):
                raw=raw>0;count=int(raw.sum());n=int(raw[py0:py1,px0:px1].sum());precision=n/max(1,count);coverage=count/max(1,bw*bh);iou=float(scores[j,k])
                thin=any(x in item["label"] for x in ("hose","pipe","faucet"))
                if iou<(.62 if thin else .72) or precision<.86 or coverage<(.025 if thin else .10) or coverage>1.42 or count<15:continue
                rank=iou*.65+precision*.25+min(coverage,.8)*.10
                if rank>quality:best=(raw,iou);quality=rank
            if best is None:continue
            raw,iou=best;m=tight_refinement(rgb,raw.astype(np.uint8))
            # Preserve the porcelain interior, not other objects' open gaps.
            if any(x in item["label"] for x in ("toilet","wash basin","sink")):
                contours,_=cv2.findContours(m,cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_SIMPLE)
                if contours:
                    large=max(contours,key=cv2.contourArea)
                    fill=np.zeros_like(m);cv2.drawContours(fill,[large],-1,1,cv2.FILLED)
                    if fill.sum()<=m.sum()*1.35:m|=fill
            accepted.append({**item,"mask":m*255,"maskScore":round(iou,4),"roi":[px0,py0,px1,py1]})
    return accepted
def estimate_depth(image):
    import torch
    p,m,dev=model_pair("depth");w,h=image.size
    with torch.inference_mode():
        pred=m(**p(images=image,return_tensors="pt").to(dev)).predicted_depth[:,None]
        d=torch.nn.functional.interpolate(pred,size=(h,w),mode="bicubic",align_corners=False)[0,0].cpu().numpy()
    lo,hi=np.percentile(d,[2,98]);return np.clip((d-lo)/max(float(hi-lo),1e-5),0,1)
def semantic_labels(image):
    """ADE20K stuff labels: wall=0, floor=3, ceiling=5.
    These are used as conservative plane evidence, never as object masks.
    """
    import torch
    p,m,dev=model_pair("semantic");w,h=image.size
    with torch.inference_mode():
        logits=m(**p(images=image,return_tensors="pt").to(dev)).logits
        logits=torch.nn.functional.interpolate(logits,size=(h,w),mode="bilinear",align_corners=False)
    return logits.argmax(1)[0].cpu().numpy().astype(np.uint8)
def semantic_surface_masks(labels,surfaces,guard,ceiling=None):
    """Return semantic planes that agree with the proposed geometry."""
    h,w=labels.shape;out=[];quality=[];accepted=0
    ceiling_pixels=ceiling>127 if ceiling is not None else np.zeros((h,w),bool)
    for s in surfaces:
        klass={"wall":0,"floor":3}.get(s["type"])
        if klass is None:
            out.append(None);quality.append({"accepted":False,"reason":"unsupported-class"});continue
        plane=polygon_mask(s["poly"],h,w)>0
        if s["type"]=="wall":plane&=~ceiling_pixels
        available=plane&(guard<128)
        if available.sum()<80:
            out.append(None);quality.append({"accepted":False,"reason":"too-little-visible-surface"});continue
        semantic=(labels==klass)
        agreement=np.count_nonzero(semantic&available)/max(1,np.count_nonzero(available))
        coverage=np.count_nonzero(semantic&plane)/max(1,np.count_nonzero(plane))
        confidence=round(float(min(1.0,.55*agreement+.45*coverage)),4)
        if agreement<.34 or coverage<.18:
            out.append(None);quality.append({"accepted":False,"reason":"semantic-disagreement","agreement":round(float(agreement),4),"coverage":round(float(coverage),4),"confidence":confidence});continue
        evidence=(semantic&plane).astype(np.uint8)*255
        evidence=cv2.morphologyEx(evidence,cv2.MORPH_CLOSE,np.ones((5,5),np.uint8))
        evidence[guard>127]=0
        accepted+=1;out.append(raster(evidence));quality.append({"accepted":True,"agreement":round(float(agreement),4),"coverage":round(float(coverage),4),"confidence":confidence,"maskSource":"semantic-evidence"})
    return out,accepted,quality
def semantic_ceiling_mask(labels):
    """Return a conservative global exclusion for the ceiling.
    A ceiling is never a tileable wall in this visualizer. Keeping it separate
    before raster masks reach the browser prevents a low-contrast ceiling edge
    from becoming part of a broad wall proposal.
    """
    raw=(labels==5).astype(np.uint8)*255
    h,w=raw.shape;area=np.count_nonzero(raw)/(h*w)
    if area<.018 or area>.62:return None
    raw=cv2.morphologyEx(raw,cv2.MORPH_CLOSE,np.ones((5,5),np.uint8))
    # Ceiling fixtures are holes in a ceiling, never editable wall pixels.
    contours,_=cv2.findContours(raw,cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_SIMPLE)
    filled=np.zeros_like(raw)
    for contour in contours:
        if cv2.contourArea(contour)>raw.size*.004:cv2.drawContours(filled,[contour],-1,255,cv2.FILLED)
    raw=np.maximum(raw,filled)
    return raw
def surface_ownership(surfaces,masks,guard,ceiling):
    """Assign every editable pixel to one surface ID or to protected background."""
    h,w=guard.shape;owner=np.zeros((h,w),np.uint8);final=[]
    for index,s in enumerate(surfaces):
        raw=decode_raster(masks[index],h,w)>127 if index<len(masks) and masks[index] else polygon_mask(s["poly"],h,w)>127
        if s.get("type")=="wall" and ceiling is not None:raw&=ceiling<128
        editable=raw&(guard<128)&(owner==0)
        owner[editable]=index+1;final.append(raster(editable.astype(np.uint8)*255))
    return raster(owner),final
def geometric_ceiling_mask(rgb):
    """Infer the broad ceiling exclusion from a long architectural seam.
    Semantic models frequently confuse a white ceiling and white wall. In a
    perspective room photo, the left ceiling-to-wall seam starts at the image
    edge and continues diagonally toward the room. That geometry is a useful
    independent veto for a broad wall proposal, while decorative recessed
    lighting is rejected because it does not start at the image boundary.
    """
    h,w=rgb.shape[:2];gray=cv2.cvtColor(rgb,cv2.COLOR_RGB2GRAY)
    gray=cv2.createCLAHE(clipLimit=2.0,tileGridSize=(8,8)).apply(gray)
    lines=cv2.createLineSegmentDetector(cv2.LSD_REFINE_STD).detect(gray)[0]
    if lines is None:return None
    best=None
    for x0,y0,x1,y1 in lines.reshape(-1,4):
        if x1<x0:x0,y0,x1,y1=x1,y1,x0,y0
        span=(x1-x0)/w;length=math.hypot(x1-x0,y1-y0)/math.hypot(w,h)
        if x0/w>.075 or span<.25 or length<.20:continue
        slope=(y1-y0)/max(1,x1-x0);left=y0/h;right=y1/h
        if not (.08<left<.62 and .08<right<.70 and abs(slope)<.72):continue
        if abs(slope)<.07 and not (.08<(left+right)/2<.42 and span>.48):continue
        score=length+span*.35-abs(slope-.38)*.08
        if best is None or score>best[0]:best=(score,x0/w,y0/h,slope)
    if best is None:return None
    _,x,y,m=best;yy0=float(np.clip(y-m*x,0.10,.72));yy1=float(np.clip(yy0+m,0.12,.76))
    # A subtle one-pixel erosion keeps the seam itself editable as wall.
    mask=np.zeros((h,w),np.uint8);cv2.fillPoly(mask,[np.array([[0,0],[w-1,0],[w-1,int(yy1*h)],[0,int(yy0*h)]],np.int32)],255)
    return cv2.erode(mask,np.ones((3,3),np.uint8))
def fit_planes(depth,surfaces,guard):
    h,w=depth.shape;y,x=np.mgrid[:h,:w];result=[]
    for s in surfaces:
        pm=polygon_mask(s["poly"],h,w); radius=max(3,int(min(h,w)*.023));pm=cv2.erode(pm,cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(2*radius+1,2*radius+1)));inside=(pm>0)&(guard<128)&np.isfinite(depth)
        idx=np.flatnonzero(inside.ravel())[::max(1,int(inside.sum()/10000))]
        if len(idx)<60:result.append({"type":s["type"],"accepted":False});continue
        A=np.column_stack([x.ravel()[idx]/w,y.ravel()[idx]/h,np.ones(len(idx))]);z=depth.ravel()[idx]
        keep=np.ones(len(idx),bool)
        for _ in range(4):
            coef=np.linalg.lstsq(A[keep],z[keep],rcond=None)[0];res=abs(A@coef-z);mad=max(.009,float(np.median(res[keep])));new=res<max(.025,3*mad)
            if new.sum()<60:break
            keep=new
        result.append({"type":s["type"],"accepted":bool(keep.mean()>.65),"inliers":round(float(keep.mean()),3),"medianResidual":round(float(np.median(res)),4),"coefficients":[round(float(c),5) for c in coef]})
    return result
def discover_planes(labels,depth,guard,lines):
    """Build variable-count plane instances from semantic regions and depth."""
    h,w=labels.shape;items=[]
    for kind,klass in (("wall",0),("floor",3)):
        count,regions=cv2.connectedComponents((labels==klass).astype(np.uint8),connectivity=8)
        for region in range(1,count):
            visible=(regions==region)&(guard<128)
            if visible.sum()<max(300,int(h*w*.006)):continue
            ys,xs=np.where(visible);points=np.column_stack([xs/w,ys/h]).astype(np.float32)
            hull=cv2.convexHull(points).reshape(-1,2);epsilon=.012*cv2.arcLength(hull.reshape(-1,1,2),True);poly=cv2.approxPolyDP(hull.reshape(-1,1,2),epsilon,True).reshape(-1,2).tolist()
            if len(poly)<3:continue
            rect=cv2.minAreaRect(points);quad=cv2.boxPoints(rect).tolist()
            sample=np.flatnonzero(visible.ravel())[::max(1,visible.sum()//8000)];yy,xx=np.unravel_index(sample,(h,w));A=np.column_stack([xx/w,yy/h,np.ones(len(sample))]);z=depth.ravel()[sample];coef=np.linalg.lstsq(A,z,rcond=None)[0];res=np.abs(A@coef-z);inliers=res<max(.025,3*np.median(res));confidence=float(inliers.mean())*min(1.,visible.sum()/(h*w*.12))
            items.append({"id":f"{kind}-{len(items)+1}","type":kind,"mask":raster(visible.astype(np.uint8)*255),"poly":[[round(float(a),5),round(float(b),5)] for a,b in poly],"quad":[[round(float(a),5),round(float(b),5)] for a,b in quad],"plane":[round(float(v),6) for v in coef],"normal":[round(float(v),6) for v in (-coef[0],-coef[1],1)],"confidence":round(confidence,4),"residual":round(float(np.median(res)),5),"uv":"projective","neighbors":[]})
    for i,a in enumerate(items):
        am=decode_raster(a["mask"],h,w)>127;edge=cv2.dilate(am.astype(np.uint8),np.ones((7,7),np.uint8))>0
        for j,b in enumerate(items):
            if i!=j and np.any(edge&(decode_raster(b["mask"],h,w)>127)):a["neighbors"].append(b["id"])
    return items
def depth_geometry(surfaces,fits):
    """Relative inverse-depth planes meet along projected straight edges.
    Gate the inferred junction by residual, separation, and proximity to RGB geometry.
    This does not infer metric room dimensions from one image.
    """
    floor=next((i for i,s in enumerate(surfaces) if s["type"]=="floor"),None)
    walls=[i for i,s in enumerate(surfaces) if s["type"]=="wall"]
    if floor is None or len(walls)!=2 or len(surfaces[floor]["poly"])!=5:return None
    l,o,r,*_=surfaces[floor]["poly"];left=next((i for i in walls if any(abs(p[0])<.001 for p in surfaces[i]["poly"])),None)
    if left is None:return None
    right=next(i for i in walls if i!=left)
    fs=[fits[i] for i in [left,right,floor]]
    if not all(p.get("accepted") and p.get("inliers",0)>.74 and p.get("medianResidual",1)<.037 for p in fs):return None
    a,b,c=[np.asarray(p["coefficients"]) for p in fs]
    seam=a-b;ll=a-c;rr=b-c
    if abs(seam[0])<.07 or abs(ll[1])<.07 or abs(rr[1])<.07:return None
    def aty(line,y):return float(-(line[1]*y+line[2])/line[0])
    def atx(line,x):return float(-(line[0]*x+line[2])/line[1])
    try:corner=np.linalg.solve(np.vstack([seam[:2],ll[:2]]),-np.array([seam[2],ll[2]])).tolist()
    except np.linalg.LinAlgError:return None
    top=aty(seam,0);ly=atx(ll,0);ry=atx(rr,1)
    oldtop=next((p[0] for p in surfaces[left]["poly"] if p[1]<.04 and .05<p[0]<.95),o[0])
    if not (.12<top<.88 and .12<corner[0]<.88 and .4<corner[1]<.92 and corner[1]+.03<min(ly,ry) and max(ly,ry)<1.10):return None
    if max(abs(top-oldtop),abs(corner[0]-o[0]))>.085 or max(abs(corner[1]-o[1]),abs(ly-l[1]),abs(ry-r[1]))>.14:return None
    # Do not allow a weak learned depth estimate to radically move the seam.
    q=[[0,float(np.clip(ly,0,1))],corner,[1,float(np.clip(ry,0,1))],[1,1],[0,1]]
    polys=[s["poly"] for s in surfaces];polys[floor]=q
    for i in walls:
        polys[i]=[q[0] if np.allclose(p,l) else q[1] if np.allclose(p,o) else q[2] if np.allclose(p,r) else [top,0] if p[1]<.04 and abs(p[0]-oldtop)<.015 else p for p in polys[i]]
    return polys

def structural_lines(rgb,guard):
    h,w=guard.shape;gray=cv2.cvtColor(rgb,cv2.COLOR_RGB2GRAY)
    gray=cv2.createCLAHE(clipLimit=1.8,tileGridSize=(8,8)).apply(gray)
    lsd=cv2.createLineSegmentDetector(cv2.LSD_REFINE_STD)
    lines=lsd.detect(gray)[0];out=[]
    if lines is None:return out
    for x0,y0,x1,y1 in sorted(lines.reshape(-1,4),key=lambda a:-math.hypot(a[0]-a[2],a[1]-a[3])):
        if math.hypot((x1-x0)/w,(y1-y0)/h)<.065:break
        xx=np.clip(np.linspace(x0,x1,20).astype(int),0,w-1);yy=np.clip(np.linspace(y0,y1,20).astype(int),0,h-1)
        if np.mean(guard[yy,xx]>127)>.25:continue
        out.append([float(x0/w),float(y0/h),float(x1/w),float(y1/h)])
        if len(out)>=140:break
    return out
def robust_boundary(mask,guard,l,r,corner):
    """Fit only visible floor contour near initial architectural edge; never use an occluder as a wall."""
    h,w=mask.shape
    def fit(a,b):
        points=[]
        for x in range(max(0,int(min(a[0],b[0])*w)+3),min(w,int(max(a[0],b[0])*w)-3),max(1,w//170)):
            expected=a[1]+(b[1]-a[1])*(x/w-a[0])/(b[0]-a[0])
            low=max(2,int((expected-.15)*h));high=min(h-4,int((expected+.15)*h))
            for yy in range(low,high):
                if mask[yy,x]>127 and np.mean(mask[yy:yy+5,x]>127)>.79 and mask[yy-2,x]<128 and not np.any(guard[max(0,yy-5):yy+6,max(0,x-4):x+5]>127):
                    points.append([x/w,yy/h]);break
        if len(points)<8:return None
        p=np.asarray(points);best=None
        rng=np.random.default_rng(7)
        for _ in range(180):
            q=p[rng.choice(len(p),2,replace=False)]
            if abs(q[1,0]-q[0,0])<.05:continue
            slope=(q[1,1]-q[0,1])/(q[1,0]-q[0,0]);off=q[0,1]-slope*q[0,0];inl=abs(p[:,1]-slope*p[:,0]-off)<.012
            if not best or inl.sum()>best[0]:best=(int(inl.sum()),inl)
        if not best or best[0]<max(7,.60*len(p)) or np.ptp(p[best[1],0])<.13:return None
        return np.polyfit(p[best[1],0],p[best[1],1],1)
    A=fit(l,corner);B=fit(corner,r)
    # With an occluded left edge, keep its estimated angle and update only a
    # reliably observed right boundary, anchoring it at the same seam.
    if A is None and B is None:return None
    if A is None:A=np.array([(corner[1]-l[1])/(corner[0]-l[0]),l[1]])
    if B is None:B=np.array([(r[1]-corner[1])/(r[0]-corner[0]),0]);B[1]=corner[1]-B[0]*corner[0]
    if A[0]>=-.03 or B[0]<=.03:return None
    cx=(B[1]-A[1])/(A[0]-B[0]);cy=A[0]*cx+A[1];ly=A[1];ry=B[0]+B[1]
    if not (.1<cx<.9 and .35<cy<.92 and cy+.02<min(ly,ry)<1.04 and abs(cx-corner[0])<.075 and abs(cy-corner[1])<.14):return None
    return [[0,float(np.clip(ly,0,1))],[float(cx),float(cy)],[1,float(np.clip(ry,0,1))],[1,1],[0,1]]
def analyze(image,surfaces,base):
    start=time.monotonic();w,h=image.size;rgb=np.array(image);guard=decode_raster(base,h,w);base_mask=guard.copy();authority=np.zeros_like(guard);exact=np.zeros_like(guard)
    stats={"models":{"dino":False,"sam2":False,"depth":False,"semantic":False},"modelNames":{"dino":DINO,"sam2":SAM,"depth":DEPTH,"semantic":SEMANTIC},"warnings":[],"acceptedObjects":0,"detectedPlanes":len(surfaces),"acceptedPlanes":0,"renderedPlanes":0,"device":"cv","resolution":[w,h]};objects=[];accepted=[];floor_mask=None;surface_masks=[];ceiling_mask=geometric_ceiling_mask(rgb)
    stats["ceilingGeometryExclusion"]=bool(ceiling_mask is not None)
    if os.environ.get("WS_VISION_CV_ONLY")!="1":
        try:
            stats["device"]=device();items=detect(image);stats["models"]["dino"]=True;stats["detectedObjects"]=len(items)
            if items:
                accepted=segment(image,items);stats["models"]["sam2"]=True
            else:stats["warnings"].append("Grounding DINO tidak menemukan kandidat objek")
        except Exception as e:stats["warnings"].append("DINO/SAM2: "+str(e)[:220])
    else:stats["warnings"].append("CV-only mode; model AI tidak dijalankan.")
    for o in accepted:
        m=o["mask"];label=o["label"]
        if o["surface"]:
            p=next((s for s in surfaces if s["type"]=="floor"),None)
            if p is not None and o["label"]=="floor":
                old=polygon_mask(p["poly"],h,w)>0;new=m>127;inter=np.count_nonzero(old&new)
                if inter/max(1,new.sum())>.72 and inter/max(1,old.sum())>.30:floor_mask=m if floor_mask is None else np.maximum(floor_mask,m)
            continue
        a,b,c,d=o["roi"];authority[b:d,a:c]=255;exact=np.maximum(exact,m)
        objects.append({"label":label,"box":[o["box"][0]/w,o["box"][1]/h,o["box"][2]/w,o["box"][3]/h],"score":o["score"],"maskScore":o["maskScore"],"source":"local-pro"})
    # Preserve disconnected CV objects inside another object's padded ROI;
    # coarse components attached to a recognized silhouette can be replaced.
    if objects:
        _,labels=cv2.connectedComponents((guard>127).astype(np.uint8),connectivity=8)
        near=cv2.dilate(exact,np.ones((5,5),np.uint8))
        touched=np.unique(labels[near>0]);attached=np.isin(labels,touched[touched>0])
        authority[(guard>127)&~attached]=0
    guard=np.where(authority>0,exact,np.maximum(guard,exact)).astype(np.uint8)
    stats["acceptedObjects"]=len(objects);stats["removedPixels"]=int(((base_mask>127)&(guard<128)).sum());stats["addedPixels"]=int(((base_mask<128)&(guard>127)).sum())
    if os.environ.get("WS_VISION_CV_ONLY")!="1":
        try:
            depth=estimate_depth(image);stats["models"]["depth"]=True;stats["planeFits"]=fit_planes(depth,surfaces,guard)
            # A reliable floor mask plus a fitted inverse-depth plane can remove
            # stale CV-only tile patches. Instance silhouettes always win.
            fp=next((p for p in stats["planeFits"] if p["type"]=="floor" and p["accepted"] and p["inliers"]>.78),None)
            if fp and floor_mask is not None:
                yy,xx=np.mgrid[:h,:w];a,b,c=fp["coefficients"]
                residual=np.abs(depth-(a*xx/w+b*yy/h+c))
                interior=cv2.erode(floor_mask,np.ones((5,5),np.uint8))>127
                wrong=(guard>127)&(exact<128)&(authority<128)&interior&(residual<.015)
                guard[wrong]=0;stats["planeCleanupPixels"]=int(wrong.sum())
                stats["removedPixels"]=int(((base_mask>127)&(guard<128)).sum())
        except Exception as e:stats["warnings"].append("Depth: "+str(e)[:220])
        try:
            labels=semantic_labels(image);stats["models"]["semantic"]=True;semantic_ceiling=semantic_ceiling_mask(labels)
            if semantic_ceiling is not None:ceiling_mask=np.maximum(ceiling_mask,semantic_ceiling) if ceiling_mask is not None else semantic_ceiling
            stats["ceilingExclusion"]=ceiling_mask is not None
            # Semantic floor is especially useful in bright rooms, where the
            # RGB edge can disappear into reflection. It is only accepted when
            # it substantially overlaps the geometric floor proposal.
            floor=next((s for s in surfaces if s["type"]=="floor"),None)
            if floor is not None:
                candidate=(labels==3).astype(np.uint8)*255;proposal=polygon_mask(floor["poly"],h,w)>0
                overlap=np.count_nonzero((candidate>127)&proposal)/max(1,np.count_nonzero(candidate>127))
                if overlap>.28:floor_mask=np.maximum(floor_mask,candidate) if floor_mask is not None else candidate
            surface_masks,stats["semanticSurfaces"],stats["surfaceQuality"]=semantic_surface_masks(labels,surfaces,guard,ceiling_mask)
        except Exception as e:stats["warnings"].append("Semantic planes: "+str(e)[:220])
    lines=structural_lines(rgb,guard);stats["structuralLines"]=len(lines);polys=[s["poly"] for s in surfaces]
    if stats.get("planeFits"):
        dp=depth_geometry(surfaces,stats["planeFits"])
        if dp is not None:polys=dp;stats["depthJunction"]="validated intersection of fitted inverse-depth planes"
    if floor_mask is not None:
        n=next((i for i,s in enumerate(surfaces) if s["type"]=="floor"),None)
        if n is not None and len(polys[n])==5:
            l,c,r,*_=polys[n];q=robust_boundary(floor_mask,guard,l,r,c)
            if q:
                polys[n]=q
                for i,s in enumerate(surfaces):
                    if s["type"]=="wall":
                        polys[i]=[q[0] if np.allclose(p,l) else q[1] if np.allclose(p,c) else q[2] if np.allclose(p,r) else p for p in polys[i]]
                stats["floorBoundary"]="SAM2 contour + robust line fit"
    stats["elapsedMs"]=round((time.monotonic()-start)*1000)
    # Recompute the semantic masks after any accepted floor-boundary update so
    # the browser clips material to the final plane, not a stale proposal.
    if stats["models"].get("semantic"):
        try:surface_masks,stats["semanticSurfaces"],stats["surfaceQuality"]=semantic_surface_masks(labels,[{**s,"poly":polys[i]} for i,s in enumerate(surfaces)],guard,ceiling_mask)
        except Exception:pass
    ownership,material_masks=surface_ownership([{**s,"poly":polys[i]} for i,s in enumerate(surfaces)],surface_masks,guard,ceiling_mask)
    stats["ownershipPixels"]=[int(np.count_nonzero(decode_raster(mask,h,w))) for mask in material_masks]
    stats["acceptedPlanes"]=sum(mask is not None for mask in surface_masks);stats["renderedPlanes"]=sum(pixel>0 for pixel in stats["ownershipPixels"]);stats["fallback"]=not all(stats["models"].values())
    planes=discover_planes(labels,depth,guard,lines) if stats["models"].get("semantic") and stats["models"].get("depth") else []
    stats["discoveredPlanes"]=len(planes);stats["planeDiscoveryFallback"]=not bool(planes)
    return {"ok":True,"guard":raster(guard),"authority":raster(authority),"objects":objects,"lines":lines,"polygons":polys,"surfaceMasks":material_masks,"surfaceOwnership":ownership,"planes":planes,"ceilingMask":raster(ceiling_mask) if ceiling_mask is not None else None,"stats":stats}
def read_image(data):
    if not isinstance(data,str) or not data.startswith("data:image/jpeg;base64,"):raise ValueError("Expected JPEG data URL")
    b=base64.b64decode(data.split(",",1)[1],validate=True)
    if len(b)>6_000_000:raise ValueError("Image too large")
    im=Image.open(io.BytesIO(b))
    if im.width*im.height>8_000_000:raise ValueError("Pixel limit")
    im.thumbnail((1280,1280));return im.convert("RGB")
