"""P0 regression: semantic planes must never reclaim a detected ceiling."""
import base64
import numpy as np
from engine import semantic_surface_masks

h,w=100,160
labels=np.zeros((h,w),np.uint8)
labels[60:,:]=3
labels[70:85,65:100]=9
ceiling=np.zeros((h,w),np.uint8)
ceiling[:24,:]=255
guard=np.zeros((h,w),np.uint8)
surfaces=[
    {"type":"wall","poly":[[0,0],[1,0],[1,.62],[0,.62]]},
    {"type":"floor","poly":[[0,.60],[1,.60],[1,1],[0,1]]},
]
masks,accepted,quality=semantic_surface_masks(labels,surfaces,guard,ceiling)
assert accepted==2 and all(item["accepted"] for item in quality)
wall=np.frombuffer(base64.b64decode(masks[0]["data"]),np.uint8).reshape(h,w)
assert not wall[:24].any(),"ceiling was allowed back into the wall material mask"
assert wall[30:55].any() and masks[1] is not None
floor=np.frombuffer(base64.b64decode(masks[1]["data"]),np.uint8).reshape(h,w)
assert floor[75,80],"a reflected-window semantic hole must not cut a validated floor"
bad,accepted,quality=semantic_surface_masks(np.zeros((h,w),np.uint8),[surfaces[1]],guard)
assert accepted==0 and bad==[None] and quality[0]["reason"]=="semantic-disagreement"
print("V7 P0 surface validation: ceiling exclusion persists and ambiguous planes require correction.")
