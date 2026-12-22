import http from "node:http";
import {readFile} from "node:fs/promises";
import path from "node:path";
const mime={".html":"text/html; charset=utf-8",".js":"text/javascript; charset=utf-8",".css":"text/css; charset=utf-8",".webp":"image/webp"};
const port=Number(process.env.PORT||4173),host="127.0.0.1",vision="http://127.0.0.1:"+(process.env.WS_VISION_PORT||8765);
const env={WS_LOCAL_PREVIEW:"1",CLOUDFLARE_ACCOUNT_ID:process.env.CLOUDFLARE_ACCOUNT_ID,CLOUDFLARE_API_TOKEN:process.env.CLOUDFLARE_API_TOKEN};
const send=(res,status,obj)=>{res.writeHead(status,{"content-type":"application/json","cache-control":"no-store"});res.end(JSON.stringify(obj))};
const server=http.createServer(async(req,res)=>{
 try{
 const u=new URL(req.url,"http://"+host+":"+port), origin=req.headers.origin;
 if(origin&&origin!==u.origin&&origin!=="http://localhost:"+port)return send(res,403,{ok:false,error:"Origin rejected"});
 if(u.pathname.startsWith("/api/vision/")){
  if(!["/api/vision/health","/api/vision/analyze"].includes(u.pathname))return send(res,404,{ok:false,error:"No route"});
  if(Number(req.headers["content-length"])>10_000_000)return send(res,413,{ok:false,error:"Photo too large"});
  try{
   let body; if(!["GET","HEAD"].includes(req.method)){let chunks=[],size=0;for await(const chunk of req){size+=chunk.length;if(size>10_000_000)return send(res,413,{ok:false,error:"Photo too large"});chunks.push(chunk)}body=Buffer.concat(chunks)}
   let r=await fetch(vision+u.pathname.slice(11),{method:req.method,headers:{"content-type":"application/json"},...(body?{body}:{}),signal:AbortSignal.timeout(u.pathname.endsWith("health")?3000:1200000)});
   res.writeHead(r.status,{"content-type":"application/json","cache-control":"no-store"});res.end(Buffer.from(await r.arrayBuffer()));
  }catch{return send(res,503,{ok:false,error:"Sidecar Python belum berjalan. Jalankan npm run vision."})}return
 }
 if(u.pathname.startsWith("/api/")){
  let worker=(await import("../dist/server/index.js")).default;
  const request=new Request(u.href,{method:req.method,headers:req.headers,...(!["GET","HEAD"].includes(req.method)?{body:req,duplex:"half"}:{})});
  let response=await worker.fetch(request,env);
  res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));return
 }
 let target=path.resolve("web",u.pathname==="/"?"index.html":"."+u.pathname);
 if(!target.startsWith(path.resolve("web")+path.sep))return send(res,404,{ok:false,error:"Not found"});
 let bytes=await readFile(target);res.writeHead(200,{"content-type":mime[path.extname(target)]||"application/octet-stream","cache-control":"no-store"});res.end(bytes)
 }catch{if(!res.headersSent)send(res,404,{ok:false,error:"Not found"});else res.end()}
});
server.listen(port,host,()=>console.log("WS Room Visualizer: http://"+host+":"+port));
