import {existsSync,readFileSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {arch,platform,release,version} from "node:os";
import {createHash} from "node:crypto";
import assets from "./local-assets.cjs";
import {dependency} from "./static.mjs";
import {execFileSync} from "./run.cjs";

// A time assertion is about the difference from the last successful export,
// never about two neighboring frames. All rendered frames are still captured.
export function changedRanges(text,duration){
  if(text==null)return [];
  return text.split(",").map(pair=>{
    const m=pair.match(/^(\d+(?:\.\d+)?)\.\.(\d+(?:\.\d+)?)$/);
    if(!m||!(+m[1]<+m[2]&&+m[2]<=duration+1e-8))throw Error("Invalid --changed range, expected 2..4 within the full project");
    return [+m[1],+m[2]];
  });
}
export function splitFrames(total,rate,ranges){
  const size=Math.max(1,Math.round(rate*2)),parts=[];
  for(let start=0;start<total;start+=size){
    const end=Math.min(total,start+size);
    parts.push({start,end,dirty:ranges.some(([a,b])=>a*rate<end&&b*rate>start)});
  }
  return parts;
}
const digest=buf=>createHash("sha256").update(buf).digest("hex");
const samples=p=>[...new Set([p.start,Math.floor((p.start+p.end)/2),p.end-1])];
export function planParts(root,inputs,settings,changed,fresh){
  const ranges=changedRanges(changed,settings.duration);
  const parts=splitFrames(settings.totalFrames,settings.fps,ranges);
  const dir=assets.local(root,settings.draft?"out/.oil-draft-cache":"out/.oil-render-cache","mkdir");
  const index=assets.local(dir,"index.json","output");
  const hash=createHash("sha256").update(JSON.stringify(settings));
  hash.update(JSON.stringify([platform(),arch(),release(),version(),process.versions.node]));
  for(const name of ["chrome-muted.mjs","dom-render.mjs","render-frames.mjs","render-canvas.mjs","render-context.mjs","render-jobs.mjs","render-static.mjs","render-parts.mjs","render-host.mjs","render-media.mjs","render-proof.mjs","../oil-runtime.js"])
    hash.update(assets.hash(join(import.meta.dirname,name)));
  hash.update(execFileSync("ffmpeg",["-version"]));
  if(settings.edges)hash.update(assets.hash(join(import.meta.dirname,"look-seams.mjs")));
  const key=hash.digest("hex"),files=Object.fromEntries(inputs.digests),frames=[],pictures={},edges={};
  const summary={parts:parts.length,reused:0,reusedFrames:0,rendered:[],checkedFrames:0,checkedPictures:0};
  const changedMedia=[];
  let previous,unsafe;
  for(const [i,p] of parts.entries()){
    p.target=assets.local(dir,i+".mp4","output");
    p.fingerprint=key;
    p.samples=samples(p);
  }
  // The native image decoder can animate these formats without DOM changes.
  for(const file of inputs){
    if(/\.(gif|avif|apng|svg)$/i.test(file))unsafe="可能会动的图片 "+file;
    if(/\.(png|webp)$/i.test(file)){
      const bytes=readFileSync(dependency(root,file));
      if(bytes.includes(/\.png$/i.test(file)?"acTL":"ANIM"))unsafe="可能会动的图片 "+file;
    }
  }
  try{
    if(fresh||unsafe||!existsSync(index))throw Error(unsafe??(fresh?"强制重画":"没有上次的分段记录"));
    const old=JSON.parse(readFileSync(index,"utf8"));
    if(old.key!==key||old.parts.length!==parts.length)throw Error("渲染参数或工具发生变化");
    if(old.unsafe)throw Error(old.unsafe);
    if(!Array.isArray(old.frames)||old.frames.length!==settings.totalFrames||!old.pictures)throw Error("缺少逐帧记录");
    const checked=new Set();
    for(const d of old.dependencies){
      if(!files[d.name])throw Error("依赖延后载入或已移除 "+d.name);
      if(d.sha256!==files[d.name]){
        if(/\.(png|jpeg|jpg|webp|mp4|mov|webm|m4v)$/i.test(d.name))changedMedia.push(d.name);
        else if(d.name!==settings.entry&&!/\.(m?js|json)$/i.test(d.name)||d.name==="oil-style.js"||d.name.startsWith("/__kit__/"))
          throw Error("依赖发生变化 "+d.name);
        else if(/FontFace|document\.fonts|@font-face/i.test(readFileSync(dependency(root,d.name),"utf8")))throw Error("字体定义变化");
      }
      checked.add(d.name);
    }
    if(!checked.has(settings.entry)||[...inputs].some(name=>!checked.has(name)))throw Error("工程新增了依赖");
    previous=old;
  }catch(e){summary.reason=e.message}
  function expand(why){
    summary.reason=why;
    for(const p of parts){delete p.path;delete p.sha256}
  }
  function summarize(){
    const reused=parts.filter(p=>p.path);
    for(const p of reused){
      for(let i=p.start;i<p.end;i++){
        frames[i]=previous.frames[i];
        if(previous.edges?.[i])edges[i]=previous.edges[i];
      }
    }
    summary.reused=reused.length;
    summary.reusedFrames=reused.reduce((n,p)=>n+p.end-p.start,0);
    summary.rendered=parts.filter(p=>!p.path).map(p=>[p.start,p.end]);
  }
  const reference=[];
  return {parts,edges,summary,files,changedMedia,unsupported:unsafe,
    record(i,row){
      if(!row?.key){unsafe??=row?.why??"缺少页面状态";return}
      // A browser following the fast path must reach the same page state as
      // the actual encoder. A discrepancy makes this part ineligible next time.
      frames[i]=row.key===reference[i]?row.key:null;
    },
    discard(reason){
      unsafe=reason;
      expand(reason);
      summarize();
    },
    async verify(workers,at){
      const failedSamples=[];
      // Both the original and revised pages are sampled in separate browsers
      // using software rasterization. Never put those images in the movie.
      const checks=await Promise.allSettled(workers.map(async(prepared,worker)=>{
        // Each Chrome instance sees the same sections as in the full export.
        for(let idx=worker;idx<parts.length;idx+=workers.length){
          const p=parts[idx],old=previous?.parts[idx];
          let candidate=!p.dirty&&old?.start===p.start&&old.end===p.end&&existsSync(p.target)&&assets.hash(p.target)===old.sha256;
          let next=p.start;
          for(const sample of p.samples){
            while(next<sample){
              const stop=Math.min(sample,next+25),args=[];
              for(let i=next;i<stop;i++)args.push(at(i));
              const row=await prepared.browser.evaluate("window.__oilReplay("+JSON.stringify(args)+")");
              if(!row.keys||row.keys.length!==args.length)throw Error(row.why||"状态不完整");
              for(const key of row.keys){
                reference[next]=key;
                if(key!==previous?.frames[next])candidate=false;
                next++;
              }
              summary.checkedFrames+=args.length;
            }
            const [t,meta]=at(sample);
            const {keys,why}=await prepared.browser.evaluate("window.__oilReplay("+JSON.stringify([[t,meta],[t,meta]])+")");
            if(!keys||keys[0]!==keys[1])throw Error(why||"同一帧重复绘制结果不稳定");
            summary.checkedFrames++;
            reference[sample]=keys[0];
            if(keys[0]!==previous?.frames[sample])candidate=false;
            // Capture even on a cold export or inside a declared edit. The
            // next revision needs real references for these new sections.
            pictures[sample]=digest(await prepared.snapAt(t,"png",undefined,sample));
            summary.checkedPictures++;
            if(candidate&&pictures[sample]!==previous.pictures[sample]){
              failedSamples.push({idx,frame:sample});
              candidate=false;
            }
            next=sample+1;
          }
          if(candidate){p.path=p.target;p.sha256=old.sha256;p.priorReview=old.review}
        }
      }));
      for(const check of checks)if(check.status==="rejected")throw check.reason;
      if(failedSamples.length){
        summary.mismatches=failedSamples.map(x=>x.frame).sort((a,b)=>a-b);
        summary.reason="实截抽检不符，重画该截及相邻两截";
        for(const {idx} of failedSamples)for(const p of parts.slice(Math.max(0,idx-1),idx+2)){
          delete p.path;delete p.sha256;
        }
      }
      summarize();
    },
    stage(tx,dependencies,edges){
      if(unsafe)summary.unsupported=unsafe;
      const records=parts.map(p=>{
        const sha256=p.sha256??assets.hash(p.path);
        if(!p.sha256)tx.publish(p.path,p.target);
        return {start:p.start,end:p.end,sha256,review:p.review};
      });
      const tmp=tx.temp(index);
      writeFileSync(tmp,JSON.stringify({key,dependencies,parts:records,edges,frames,pictures,unsafe}));
      tx.publish(tmp,index);
    }};
}
