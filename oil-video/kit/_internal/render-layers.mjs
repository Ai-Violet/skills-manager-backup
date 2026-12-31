import {readFileSync,writeFileSync,existsSync} from "node:fs";
import {join} from "node:path";
import {createHash,randomUUID} from "node:crypto";
import {arch,platform,release,version} from "node:os";
import assets from "./local-assets.cjs";
import {execFileSync} from "./run.cjs";
import {splitFrames,changedRanges} from "./render-parts.mjs";
import layers from "../templates/layers.js";

const engine="/__kit__/templates/layers.js";
const digest=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
const binary=file=>assets.hash(join(import.meta.dirname,file));
const now=()=>performance.now();
const engineFiles=["chrome-muted.mjs","dom-render.mjs","render-context.mjs","render-frames.mjs","render-host.mjs",
  "render-jobs.mjs","render-layers.mjs","render-parts.mjs","../templates/layers.js"];

// Only the byte-identified kit entry can use this shortcut. A page cannot
// gain eligibility by returning a convincing key or by hiding an element.
export function layerProject(root,inputs,settings){
  const {entry,draft,dsf,outW,outH,W,H,fps,totalFrames,edges,usePngPipe}=settings;
  if(draft||edges||!usePngPipe||W*dsf!==outW||H*dsf!==outH||entry.includes("/")||
     !inputs.has(engine)||!inputs.has("layers.json")||inputs.size!==3||
     readFileSync(assets.local(root,entry),"utf8").replace(/\r?\n$/,"")!==layers.entry)return;
  const plan=JSON.parse(readFileSync(assets.local(root,"layers.json"),"utf8"));
  const clock=layers.timeline(plan,W,H,dsf);
  if(clock.frames!==totalFrames||clock.fps!==fps||plan.theme?.filter)return;
  for(const s of plan.scenes){
    if(!s.image||inputs.has(s.image))continue;
    if(s.image.startsWith("__kit__/")||s.image.split("/").some(c=>c.trim()!==c))return;
    const file=assets.local(root,s.image);
    const bytes=readFileSync(file);
    if(!bytes.subarray(0,8).equals(Buffer.from("89504e470d0a1a0a","hex"))||bytes.includes("acTL"))return;
    inputs.add(s.image);inputs.digests.set(s.image,assets.hash(file));
    inputs.media??=new Set();inputs.media.add(s.image);
  }
  return {plan,clock};
}

export async function layerParts(root,inputs,settings,project,primary,changed,fresh,reference){
  const {plan,clock}=project,{fps,totalFrames,entry}=settings;
  const started=now(),fonts=await primary.browser.evaluate("window.__oilLayerFonts()");
  const {workers,...stable}=settings;
  const key=digest([stable,reference,platform(),arch(),release(),version(),process.version,
    execFileSync("ffmpeg",["-version"],{encoding:"utf8"}),engineFiles.map(binary),
    inputs.digests.get(entry),inputs.digests.get(engine),plan.theme]);
  const parts=splitFrames(totalFrames,fps,changedRanges(changed,settings.duration));
  const dir=assets.local(root,"out/.oil-layer-cache","mkdir");
  const index=assets.local(dir,"index.json","output");
  let prior;
  if(!fresh&&existsSync(index)){
    try{
      const old=JSON.parse(readFileSync(index,"utf8"));
      if(old.key===key&&Array.isArray(old.parts))prior=old.parts;
    }catch{/* Truncated cache. */}
  }
  const summary={mode:"layers",parts:parts.length,reused:0,reusedFrames:0,rendered:[],checkedFrames:0,checkedPictures:0,
    plates:0,captions:0,cursors:0,composed:0,layerMs:0,composeMs:0};
  const scenes=plan.scenes.map((s,i)=>digest([s,clock.cuts[i],fonts.plates[i],s.image&&inputs.digests.get(s.image)]));
  for(const [idx,p] of parts.entries()){
    const {start,end}=p,old=prior?.[idx],active=[],subs=[];
    for(const [i,c] of clock.cuts.entries()){
      if(c.start>=end||c.end<=start)continue;
      active.push(scenes[i]);
      if(start<c.start+(plan.scenes[i].wipe||0)&&plan.scenes[i].wipe)active.push(scenes[i-1]);
    }
    for(const [i,c] of (plan.captions||[]).entries())if(c.start<end&&c.end>start)subs.push([c,fonts.subs[i]]);
    p.fingerprint=digest([key,start,end,active,subs]);
    p.target=assets.local(dir,idx+".mp4","output");
    if(!p.dirty&&old?.start===start&&old.end===end&&old.fingerprint===p.fingerprint&&
      old.binding===digest([p.fingerprint,old.sha256])&&existsSync(p.target)&&assets.hash(p.target)===old.sha256){
      p.path=p.target;p.sha256=old.sha256;p.priorReview=old.review;
      summary.reused++;summary.reusedFrames+=end-start;
    }else summary.rendered.push([start,end]);
  }
  summary.checkMs=now()-started;
  return {parts,summary,layered:true,reference,project,
    record(){},
    stage(tx){
      const records=parts.map(({path,target,sha256,start,end,fingerprint,review})=>{
        if(!sha256)sha256=assets.hash(path);
        if(path!==target)tx.publish(path,target);
        return {start,end,fingerprint,sha256,binding:digest([fingerprint,sha256]),review};
      });
      const tmp=tx.temp(index);
      writeFileSync(tmp,JSON.stringify({key,parts:records}));
      tx.publish(tmp,index);
    }};
}

// Keep large buffers off CDP's base64/JSON channel. Each transfer has a
// single-use same-origin path. Concurrent lanes can share a pending tile.
export function layerPipe(){
  const pending=new Map(),tiles=new Map();
  let retained=0;
  function accept(req,res,path){
    const item=pending.get(path);
    if(!item)return false;
    const size=Number(req.headers["content-length"]);
    if(req.method!=="POST"||req.headers.origin!==item.origin||!Number.isSafeInteger(size)||size<4||size>33554432*4){
      res.writeHead(400);res.end();return true;
    }
    pending.delete(path);
    const bytes=Buffer.allocUnsafe(size);
    let got=0;
    req.on("data",buf=>{got+=buf.copy(bytes,got)});
    req.on("error",()=>res.destroy());
    req.on("end",()=>{
      if(got===size)item.data=bytes;
      res.writeHead(item.data?204:400);res.end();
    });
    return true;
  }
  async function receive(browser,origin,kind,index,summary){
    const path="/__oil_layers__/"+randomUUID(),item={origin},started=now();
    pending.set(path,item);
    try{
      const {width,height}=await browser.evaluate("window.__oilLayerSend(..."+JSON.stringify([kind,index,path])+")");
      if(item.data?.length!==width*height*4)throw Error("Incomplete "+kind+" transfer");
      summary[kind+"s"]++;summary.layerMs+=now()-started;
      return {width,height,data:item.data};
    }finally{pending.delete(path)}
  }
  function renderer(prepared,origin,cache){
    const {browser}=prepared,{summary,project:{clock,plan}}=cache;
    let verified=false;
    async function frame(i,band){
      const pose=clock.pose(i),need=[["plate",pose.n]],current=new Map();
      if(pose.wipe<clock.w)need.push(["plate",pose.n-1]);
      if(pose.caption>=0)need.push(["caption",pose.caption]);
      if(pose.cursor)need.push(["cursor",0]);
      for(const [kind,index] of need){
        if(kind==="plate"&&band?.plate){current.set(kind+index,band.plate);continue}
        const key=kind==="caption"?kind+plan.captions[index].text:kind+index;
        let tile=tiles.get(key);
        if(tile)tiles.delete(key);
        else{
          tile={promise:receive(browser,origin,kind,index,summary),bytes:0};
          tile.promise.then(r=>{tile.bytes=r.data.length;retained+=tile.bytes},()=>{tiles.delete(key)});
        }
        tiles.set(key,tile);
        current.set(kind+index,await tile.promise);
        for(const [k,t] of tiles){
          if(retained<=128*1024**2)break;
          if(t.bytes){tiles.delete(k);retained-=t.bytes}
        }
      }
      const begin=now(),partial=verified&&band;
      const rgba=clock.compose(i,(kind,n)=>current.get(kind+n),false,partial?band.top:0,partial?band.bottom:clock.h);
      summary.composed++;summary.composeMs+=now()-begin;
      const bytes=Buffer.from(rgba.buffer);
      if(!verified){
        const start=now();
        try{
          const png=await prepared.snapAt(i/clock.fps,"png",96,i);
          const reference=execFileSync("ffmpeg",["-v","error","-i","pipe:0","-pix_fmt","rgba","-f","rawvideo","-"],
            {input:png,maxBuffer:bytes.length+1024});
          if(!reference.equals(bytes))throw Error("Layer pixels differ at frame "+i);
        }catch(e){throw Object.assign(e,{retryLayers:true})}
        summary.checkMs+=now()-start;summary.checkedPictures++;verified=true;
      }
      if(band&&!band.plate)band.plate=current.get("plate"+pose.n);
      return band&&!partial?bytes.subarray(band.top*clock.w*4,band.bottom*clock.w*4):bytes;
    }
    frame.band=clock.band;
    return frame;
  }
  return {accept,renderer};
}
