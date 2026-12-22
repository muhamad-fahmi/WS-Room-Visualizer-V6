import http from "node:http";
import {spawn} from "node:child_process";
import assert from "node:assert/strict";
const listen=s=>new Promise(resolve=>s.listen(0,"127.0.0.1",()=>resolve(s.address().port)));
let received=false,side=http.createServer(async(req,res)=>{
 let body="";for await(let c of req)body+=c;
 res.setHeader("content-type","application/json");
 if(req.url==="/health")return res.end(JSON.stringify({ok:true}));
 assert.equal(req.url,"/analyze");assert.equal(Number(req.headers["content-length"]),Buffer.byteLength(body));assert(!req.headers.origin);
 let p=JSON.parse(body);assert.equal(p.image,"demo");received=true;res.end(JSON.stringify({ok:true,stats:{mock:true}}));
});
const vp=await listen(side),temp=http.createServer(),port=await listen(temp);await new Promise(r=>temp.close(r));
const child=spawn(process.execPath,["scripts/dev.mjs"],{env:{...process.env,PORT:String(port),WS_VISION_PORT:String(vp)},stdio:["ignore","pipe","pipe"]});
try{
 await new Promise((resolve,reject)=>{const t=setTimeout(()=>reject(Error("Server start timeout")),8000);child.stdout.on("data",v=>{if(String(v).includes("WS Room Visualizer:")){clearTimeout(t);resolve()}});child.on("exit",()=>{clearTimeout(t);reject(Error("Server exited"))})});
 let base="http://127.0.0.1:"+port;
 let r=await fetch(base+"/");assert.equal(r.status,200);
 r=await fetch(base+"/api/vision/health");assert.deepEqual(await r.json(),{ok:true});
 r=await fetch(base+"/api/vision/analyze",{method:"POST",headers:{"content-type":"application/json","origin":base},body:JSON.stringify({image:"demo"})});assert.equal(r.status,200);assert(received);
 r=await fetch(base+"/api/vision/analyze",{method:"POST",headers:{"origin":"https://untrusted.invalid","content-type":"application/json"},body:"{}"});assert.equal(r.status,403);
 await new Promise(r=>side.close(r));r=await fetch(base+"/api/vision/health");assert.equal(r.status,503);assert.equal((await r.json()).ok,false);
 console.log("V6 HTTP proxy: loopback, accurate request content length, origin rejection, unavailable-sidecar diagnostics (mock).");
}finally{child.kill();side.close()}
