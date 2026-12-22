import numpy as np
from engine import semantic_ceiling_mask
labels=np.zeros((80,100),np.uint8);labels[:45]=5;labels[12:18,30:37]=0;labels[18:24,65:72]=0
mask=semantic_ceiling_mask(labels)
assert mask[14,32] and mask[20,68],"ceiling-light holes must remain protected"
assert not mask[65,50],"floor must not become ceiling"
print("V7 ceiling fixtures: internal ceiling holes remain protected.")
