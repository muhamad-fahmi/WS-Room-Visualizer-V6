"""Numerical depth test; no external models or photo required."""
import importlib.util,sys,types
if importlib.util.find_spec("cv2") is None:
    # Only the pure NumPy function is tested here; this is not an OpenCV test.
    sys.modules["cv2"]=types.ModuleType("cv2")
from engine import depth_geometry
import numpy as np
true=[.52,.60]
left=[0,.95];right=[1,.82]
old=[.49,.65];ol=[0,.9];orr=[1,.86];top=[.48,0]
surfaces=[{"type":"floor","poly":[ol,old,orr,[1,1],[0,1]]},{"type":"wall","poly":[[0,0],top,old,ol]},{"type":"wall","poly":[top,[1,0],orr,old]}]
floor=np.array([.01,.3,.1]);sl=(true[1]-left[1])/true[0];sr=(right[1]-true[1])/(1-true[0])
a=floor+.3*np.array([-sl,1,-left[1]])
b=floor+.3*np.array([-sr,1,-(true[1]-sr*true[0])])
fits=[{"type":s["type"],"coefficients":c.tolist(),"accepted":True,"inliers":.94,"medianResidual":.01} for s,c in zip(surfaces,[floor,a,b])]
p=depth_geometry(surfaces,fits)
assert p is not None
assert np.allclose(p[0][1],true) and np.allclose(p[1][1],[true[0],0])
assert np.allclose(p[0][0],left) and np.allclose(p[0][2],right)
fits[0]["medianResidual"]=.2
assert depth_geometry(surfaces,fits) is None
print("V6 depth: 3 inverse-depth planes recover one common junction; unreliable plane rejected.")
