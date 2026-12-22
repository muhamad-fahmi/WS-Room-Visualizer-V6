import base64
import numpy as np
from engine import surface_ownership,decode_raster
def r(a):return {"w":a.shape[1],"h":a.shape[0],"data":base64.b64encode(a.astype(np.uint8).tobytes()).decode()}
h,w=40,60;guard=np.zeros((h,w),np.uint8);ceiling=np.zeros((h,w),np.uint8);ceiling[:10]=255
left=np.zeros((h,w),np.uint8);left[:,:35]=255;right=np.zeros((h,w),np.uint8);right[:,25:]=255
owner,masks=surface_ownership([{"type":"wall","poly":[[0,0],[1,0],[1,1]]},{"type":"wall","poly":[[0,0],[1,0],[1,1]]}],[r(left),r(right)],guard,ceiling)
data=decode_raster(owner,h,w);assert not data[:10].any();assert np.all(data[20,25:35]==1);assert np.all(data[20,35:]==2)
print("V7 ownership: protected ceiling and overlapping planes are mutually exclusive.")
