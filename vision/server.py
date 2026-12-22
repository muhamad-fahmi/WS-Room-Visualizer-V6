"""Loopback-only sidecar. No credential access, no photos saved."""
import json, threading, os, subprocess
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from engine import analyze, read_image
def revision():
    try:return subprocess.check_output(["git","rev-parse","--short","HEAD"],cwd=os.path.dirname(os.path.dirname(__file__)),text=True,stderr=subprocess.DEVNULL).strip()
    except Exception:return "unknown"
LOCK=threading.Lock()
class Handler(BaseHTTPRequestHandler):
    def log_message(self,fmt,*args): print("[vision]",fmt%args,flush=True)
    def reply(self,status,obj):
        data=json.dumps(obj,allow_nan=False).encode()
        self.send_response(status);self.send_header("Content-Type","application/json");self.send_header("Cache-Control","no-store");self.send_header("Content-Length",str(len(data)));self.end_headers()
        try:self.wfile.write(data)
        except (BrokenPipeError,ConnectionResetError):pass
    def do_GET(self):
        if self.path=="/health":self.reply(200,{"ok":True,"engine":"Local Vision Pro","revision":revision(),"cvOnly":os.environ.get("WS_VISION_CV_ONLY")=="1","loadedModels":list(__import__("engine").MODELS),"busy":LOCK.locked()})
        else:self.reply(404,{"ok":False,"error":"Unknown route"})
    def do_POST(self):
        if self.path!="/analyze" or self.headers.get("Origin"):return self.reply(403,{"ok":False,"error":"Use local app proxy"})
        if not LOCK.acquire(False):return self.reply(429,{"ok":False,"error":"Analysis already running"})
        try:
            n=int(self.headers.get("Content-Length",0))
            if not 0<n<=10_000_000:raise ValueError("Invalid request size")
            p=json.loads(self.rfile.read(n));surfaces=p.get("surfaces")
            if not isinstance(surfaces,list) or not 1<=len(surfaces)<=12:raise ValueError("Invalid surfaces")
            image=read_image(p["image"]);self.reply(200,analyze(image,surfaces,p.get("baseGuard")))
        except (ValueError,KeyError,TypeError) as e:self.reply(400,{"ok":False,"error":str(e)[:200]})
        except Exception as e:self.reply(500,{"ok":False,"error":str(e)[:200]})
        finally:LOCK.release()
if __name__=="__main__":
    port=int(os.environ.get("WS_VISION_PORT","8765"))
    print(f"WS local vision: http://127.0.0.1:{port} (model weights load on first upload)",flush=True)
    ThreadingHTTPServer(("127.0.0.1",port),Handler).serve_forever()
