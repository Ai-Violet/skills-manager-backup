import {spawn,spawnSync} from "./run.cjs";
import {createHash} from "node:crypto";
import local from "./local-assets.cjs";
import {join} from "node:path";

import {dependency} from "./static.mjs";
import {cadence} from "./render-context.mjs";
export const ruleVersion="oil-8.0.1-1";
export function inputSignature(root,entry,inputs=[],settings={}){
  const h=createHash("sha256").update(ruleVersion).update(JSON.stringify(settings));
  for(const name of [...new Set([entry,"project.json","events.json","cues.json",...inputs])].sort()){
    const file=dependency(root,name);
    h.update(JSON.stringify(name));
    try{h.update(local.hash(file))}catch(e){if(e.code!=="ENOENT")throw e;h.update("missing")}
  }
  return h.update(local.hash(join(import.meta.dirname,"../oil-runtime.js"))).digest("hex");
}
export function peakCheck(value){
  if(value==="-inf")return {truePeak:null,truePeakOk:true,silence:true};
  if(value==null||String(value).trim()===""||!Number.isFinite(Number(value)))return {truePeak:null,truePeakOk:null};
  return {truePeak:Number(value),truePeakOk:Number(value)<=-1};
}
export function timing(file,v,a,plan,fps,decoded){
  const issues=[];
  const fail=(code,detail,frame=0)=>issues.push({code,detail,frame});
  const seconds=plan.frames/fps,tolerance=Math.max(2/fps,.08);
  if(!(fps>0&&Number.isFinite(fps))||Math.abs(fps-plan.rate)>1e-5)fail("invalid-fps",String(plan.rate));
  if(v.width%2||v.height%2||v.width!==plan.width||v.height!==plan.height)
    fail("invalid-dimensions",plan.width+"×"+plan.height);
  const probe=spawnSync("ffprobe",["-v","error","-show_frames","-show_entries",
    "frame=media_type,best_effort_timestamp_time,duration_time,nb_samples","-of","json",file],{encoding:"utf8",maxBuffer:128*1024**2});
  if(probe.status!==0||probe.stderr.trim())throw Error("frame decode: "+probe.stderr.slice(-400));
  const rows=JSON.parse(probe.stdout).frames;
  const video=rows.filter(r=>r.media_type==="video"),audio=rows.filter(r=>r.media_type==="audio");
  if(video.length!==decoded||decoded!==plan.frames||v.nb_frames&&Number(v.nb_frames)!==decoded)
    fail("frame-count","planned "+plan.frames+", decoded "+decoded+", timestamps "+video.length,Math.min(decoded,plan.frames));
  const tick=Number(v.time_base.split("/")[0])/Number(v.time_base.split("/")[1]);
  const pts=row=>Number(row?.best_effort_timestamp_time);
  const bad=video.findIndex((row,i)=>!Number.isFinite(pts(row))||Math.abs(pts(row)-i/fps)>tick+.000002);
  if(bad>=0)fail("timestamp-mismatch","PTS "+pts(video[bad])+" expected "+bad/fps,bad);
  const end=pts(video.at(-1))+Number(video.at(-1)?.duration_time??1/fps);
  if(Math.abs(end-seconds)>tolerance)fail("timestamp-mismatch","video end "+end,decoded-1);
  const result={plan,decoded,firstPTS:pts(video[0]),lastPTS:pts(video.at(-1)),end,seconds,tolerance,issues};
  if(a){
    // ffprobe decodes with skip_samples applied. MP4 edit lists may trim
    // the final AAC access unit further. Never subtract encoder delay twice.
    const sr=Number(a.sample_rate),first=pts(audio[0]);
    let samples=0,maxGap=0;
    for(const row of audio){
      maxGap=Math.max(maxGap,Math.abs(pts(row)-first-samples/sr));
      samples+=Number(row.nb_samples);
    }
    if(!(samples>0&&sr>0&&Number.isFinite(first+maxGap)))throw Error("missing decoded audio samples or PTS");
    const effective=Number.isFinite(Number(a.duration))?Math.min(samples,Math.round(Number(a.duration)*sr)):samples;
    Object.assign(result,{sampleRate:sr,audioStart:first,decodedSamples:samples,effectiveSamples:effective,maxGap});
    if(Math.abs(first)>tolerance)fail("audio-offset",String(first));
    if(maxGap>tolerance)fail("audio-gap",String(maxGap));
    if(Math.abs(effective/sr-seconds)>tolerance||Math.abs(first+effective/sr-seconds)>tolerance)
      fail("audio-duration","effective "+effective+"/"+sr+", planned "+seconds);
  }
  return result;
}

function bounds(bytes,start,end,mask){
  if(mask){
    let min=255,max=0;
    for(let i=start;i<end;i++){
      if(mask[i])continue;
      const x=bytes[i];if(x>max)max=x;if(x<min)min=x;if(max-min>8)break;
    }
    return max-min;
  }
  let min=255,max=0;
  for(let i=start;i<end;i++){const x=bytes[i];if(x>max)max=x;if(x<min)min=x;if(max-min>8)break}
  return max-min;
}
export function planeMask(w,h,regions,pad=0){
  if(!regions.length)return null;
  const mask=new Uint8Array(w*h*1.5);
  for(const [width,height,offset] of [[w,h,0],[w/2,h/2,w*h],[w/2,h/2,w*h*1.25]]){
    for(const [x,y,rw,rh] of regions){
      const l=Math.max(0,Math.floor(x*width)-pad),r=Math.min(width,Math.ceil((x+rw)*width)+pad);
      if(r<=l)continue;
      for(let j=Math.max(0,Math.floor(y*height)-pad);j<Math.min(height,Math.ceil((y+rh)*height)+pad);j++)
        mask.fill(1,offset+j*width+l,offset+j*width+r);
    }
  }
  return mask.indexOf(0)<w*h&&mask.indexOf(0)>=0?mask:null;
}
export function flatCandidate(buf,mask){
  for(const [start,end] of [[0,14400],[14400,18000],[18000,21600]]){
    let sum=0,sq=0,n=0;
    for(let i=start;i<end;i++){if(mask?.[i])continue;const x=buf[i];sum+=x;sq+=x*x;n++}
    const mean=sum/n;
    if(sq/n-mean*mean>2.25)return false;
  }
  return true;
}
function originalFlat(b,size,mask){
  // A single thin foreground stroke can disappear completely at 160x90.
  return bounds(b,0,size,mask)<=8&&bounds(b,size,size*1.25,mask)<=8&&bounds(b,size*1.25,b.length,mask)<=8;
}
function delta(a,b){
  let sum=0;
  for(let j=0;j<a.length;j++)sum+=Math.abs(a[j]-b[j]);
  return sum/a.length;
}
function windows(c,fps,count){
  if(!c.id||!Array.isArray(c.roi)||c.roi.length!==4||!c.roi.every(Number.isFinite))throw Error("invalid ROI");
  const [x,y,w,h]=c.roi;
  if(x<0||y<0||w<=0||h<=0||x+w>1||y+h>1)throw Error("ROI must be normalized");
  return [c.before,c.after].map(pair=>{
    if(pair?.length!==2||!pair.every(Number.isFinite))throw Error("invalid state interval");
    const start=Math.ceil(pair[0]*fps-1e-7),end=Math.ceil(pair[1]*fps-1e-7);
    if(start<0||end>count||end-start<2)throw Error("state window outside output or too short");
    return [start,end];
  });
}
// Fingerprint all three planes inside the target. A few noisy pixels or a
// moving cursor cannot substantiate a promised change of the main subject.
function fingerprint(buf,w,h,c){
  const [x,y,rw,rh]=c.roi,grid=16,values=[];
  for(const [width,height,offset] of [[w,h,0],[w/2,h/2,w*h],[w/2,h/2,w*h*1.25]]){
    for(let j=0;j<grid;j++)for(let i=0;i<grid;i++){
      const left=Math.floor((x+rw*i/grid)*width),top=Math.floor((y+rh*j/grid)*height);
      const right=Math.max(left+1,Math.floor((x+rw*(i+1)/grid)*width));
      const bottom=Math.max(top+1,Math.floor((y+rh*(j+1)/grid)*height));
      const masked=c.exclude?.some(([ax,ay,aw,ah])=>left<(ax+aw)*width&&right>ax*width&&top<(ay+ah)*height&&bottom>ay*height);
      if(masked){values.push(null);continue}
      let sum=0;
      for(let yy=top;yy<bottom;yy++)for(let xx=left;xx<right;xx++)sum+=buf[offset+yy*width+xx];
      values.push(sum/((right-left)*(bottom-top)));
    }
  }
  // Sample native pixels within cells independently of the low-pass mean.
  // A deterministic stratified pattern avoids phase locking to periodic bars.
  for(let i=0;i<256;i++){
    for(let k=0;k<16;k++){
      const u=((k%4)+((i*73+k*37)%101+.5)/101)/4,v=(Math.floor(k/4)+((i*17+k*53)%103+.5)/103)/4;
      const px=Math.floor((x+rw*(i%16+u)/16)*w),py=Math.floor((y+rh*(Math.floor(i/16)+v)/16)*h);
      values.push(values[i]===null?null:buf[py*w+px]);
    }
  }
  return values;
}
function changed(a,b){
  return a.slice(0,256).filter((_,i)=>{
    if([0,256,512].some(k=>Math.abs(a[k+i]-b[k+i])>6))return true;
    let pixels=0;
    for(let j=768+i*16;j<784+i*16;j++)if(Math.abs(a[j]-b[j])>16)pixels++;
    return pixels>=4;
  }).length;
}
export async function confirmFrames({file,w,h,fps,count,flat,orphans,declarations=[],contracts=[],continuous=[],regions=[]}){
  const mask=planeMask(w,h,regions);
  const firstPixel=mask?mask.indexOf(0):0;
  const size=w*h,length=size*1.5,issues=[],blankFrames=[],orphanGlitches=[],states=[];
  if(!declarations.every(d=>Number.isInteger(d.start)&&Number.isInteger(d.end)&&d.start>=0&&d.end>=d.start&&d.end<count&&
      ["fade-black","flash-white","blank","insert"].includes(d.type)&&typeof d.reason==="string"&&d.reason.trim()))
    throw Error("invalid frame declaration");
  const waived=(n,type)=>declarations.some(d=>d.start<=n&&n<=d.end&&type.includes(d.type));
  if(!Array.isArray(continuous)||continuous.some(pair=>!Array.isArray(pair)||pair.length!==2||!pair.every(Number.isSafeInteger)||pair[0]<0||pair[0]>pair[1]||pair[1]>=count))
    throw Error("Invalid continuous frame range");
  const target=new Set(),isolated=new Set(orphans.map(o=>o.frame));
  for(const n of [...flat,...isolated])for(const i of [n-1,n,n+1])target.add(i);
  const probes=contracts.map(c=>{
    const spans=windows(c,fps,count);
    if(spans[0][1]>spans[1][0])throw Error("overlapping state windows");
    for(const [s,e] of spans)for(let n=s;n<e;n++)target.add(n);
    return {c,spans,prints:[[],[]]};
  });
  const frames=[...target].filter(n=>n>=0&&n<count).sort((a,b)=>a-b);
  if(!frames.length)return {issues,blankFrames,orphanGlitches,states};
  const ranges=[];
  for(const n of frames){
    if(ranges.at(-1)?.[1]===n-1)ranges.at(-1)[1]=n;
    else ranges.push([n,n]);
  }
  const filter=ranges.map(([a,b])=>"between(n,"+a+","+b+")").join("+");
  const proc=spawn("ffmpeg",["-v","error","-xerror","-i",file,"-map","0:v:0","-vf","select='"+filter+"',scale=iw:ih:out_range=full,format=yuvj420p","-fps_mode","passthrough","-f","rawvideo","pipe:1"],{stdio:["ignore","pipe","inherit"]});
  const done=new Promise(resolve=>{proc.once("error",()=>resolve(-1));proc.once("close",resolve)});
  let i=0,filled=0,buffer=Buffer.allocUnsafe(length),a,b,empty=0;
  const candidates=new Set(flat),confirmed=new Map();
  try{
    for await(const chunk of proc.stdout){
      let offset=0;
      while(offset<chunk.length){
        const bytes=Math.min(chunk.length-offset,length-filled);
        chunk.copy(buffer,filled,offset,offset+bytes);offset+=bytes;filled+=bytes;
        if(filled!==length)continue;
        const n=frames[i++],isFlat=originalFlat(buffer,size)||!!mask&&originalFlat(buffer,size,mask);
        confirmed.set(n,isFlat?buffer[firstPixel]:null);
        if(isFlat&&candidates.has(n))empty++;
        if(isolated.has(n-1)&&!waived(n-1,["insert"])&&confirmed.get(n-1)===null){
          const luma=p=>{let sum=0,k=0;for(let j=0;j<size;j+=7)if(!mask?.[j]){sum+=p[j];k++}return sum/k};
          const flash=waived(n-1,["flash-white"])&&luma(b)>=Math.max(180,Math.max(luma(a),luma(buffer))+24);
          const left=delta(a,b),right=delta(b,buffer),span=delta(a,buffer);
          const promised=continuous.some(([s,e])=>n-1>=s&&n-1<=e);
          if(!flash&&Math.min(left,right)>.15&&span<.32*Math.min(left,right)&&(promised||span<.08*Math.min(left,right))){
            orphanGlitches.push({frame:n-1,left,right,span,promised});
          }
        }
        for(const {c,spans,prints} of probes)spans.forEach(([s,e],k)=>{
          if(n>=s&&n<e)prints[k].push(fingerprint(buffer,w,h,c));
        });
        a=b;b=buffer;filled=0;buffer=Buffer.allocUnsafe(length);
      }
    }
    if(await done!==0||filled||i!==frames.length)throw Error("incomplete native frame confirmation");
  }finally{if(proc.exitCode===null)proc.kill()}
  // Recheck the two edges at source resolution. The first and last frame
  // have only one neighbour. Treat a contiguous empty run as one incident.
  for(let k=0;k<flat.length;){
    const start=flat[k++];
    if(confirmed.get(start)==null)continue;
    let end=start;
    while(flat[k]===end+1&&confirmed.get(flat[k])!=null)end=flat[k++];
    const left=start>0&&confirmed.get(start-1)===null;
    const right=end<count-1&&confirmed.get(end+1)===null;
    if(!left&&!right&&empty!==count&&!continuous.some(([a,b])=>start<=b&&end>=a))continue;
    for(let frame=start;frame<=end;frame++){
      const mean=confirmed.get(frame),type=mean<=3?"fade-black":mean>=250?"flash-white":"blank";
      if(!waived(frame,[type,"blank","insert",...(mean>=220&&left&&right?["flash-white"]:[])]))blankFrames.push({frame,sec:frame/fps,mean,type,start,end,left,right});
    }
  }
  if(empty===count)issues.push({code:"empty-output",frame:0,detail:"No foreground in entire output"});
  for(const [k,b] of blankFrames.entries())if(!k||b.frame!==blankFrames[k-1].frame+1)
    issues.push({code:"blank-transition-frame",...b,detail:"原尺寸复核确认异常空帧，区间 "+b.start+"–"+b.end});
  for(const r of orphanGlitches)issues.push({code:"orphan-frame-glitch",...r,detail:"Confirmed isolated return"});
  for(const {c,spans,prints} of probes){
    const med=values=>values[0].map((_,k)=>values.map(v=>v[k]).sort((a,b)=>a-b)[Math.floor(values.length/2)]);
    const [before,after]=prints.map(med);
    const cells=changed(before,after);
    const stable=prints.every((list,k)=>list.every(p=>changed(p,k?after:before)<=8));
    const visibleCells=before.slice(0,256).filter(n=>n!==null).length;
    const missing=stable&&visibleCells>=16&&cells<=Math.min(3,visibleCells*.012);
    const source=!missing?null:c.browserChanged==null?"unknown":c.browserChanged?"encode-or-concat":"timeline";
    states.push({id:c.id,roi:c.roi,spans,cells,visibleCells,stable,missing,browserChanged:c.browserChanged,source});
    if(visibleCells<16)issues.push({code:"state-change-unverified",frame:spans[1][0],selector:c.id,detail:"检查区域被别的东西挡住，没法自动比对。自己看一眼前后两帧。"});
    if(missing)issues.push({code:"state-change-missing",frame:spans[1][0],selector:c.id,detail:"主体稳定窗口内未兑现已登记变化",roi:c.roi,
      fix:source==="encode-or-concat"?"复核合成与分片接缝。":source==="timeline"?"检查 renderAt 在两段窗口内是否切换了主体状态。":"复核时间轴和实际输出画面。"});
    if(!stable)issues.push({code:"state-change-unverified",frame:spans[1][0],selector:c.id,detail:"检查区域里一直有东西在动，例如光标或镜头，没法自动比对。自己看一眼前后两帧。"});
  }
  return {issues,blankFrames,orphanGlitches,states};
}

// Picture duration owns the cadence. A short last event allows an intentional
// reading hold, but a declared timeline end and audio must match the picture.
export function durationPlan({duration,fpsNum,fpsDen,events=[]},cues={},voiceSeconds,declaredEnd){
  const fps=fpsNum/fpsDen,tolerance=Math.max(2/fps,.08);
  const frames=Math.max(1,Math.round(duration*fps));
  const points=[...events,...(cues.events??[]).map((e,i)=>({id:e.id??"cue-"+i,tEnd:e.land??(Array.isArray(e.at)?e.at.at(-1):e.at)}))];
  const eventEnd=points.reduce((max,e)=>Math.max(max,e.tEnd??0),0);
  const mismatch=t=>t!=null&&(!Number.isFinite(t)||Math.abs(t-duration)>tolerance+1e-9);
  if(mismatch(voiceSeconds)||mismatch(declaredEnd)||mismatch(cues.duration)||eventEnd>duration+tolerance){
    const affected=points.filter(e=>e.tEnd>Math.min(duration,voiceSeconds??duration));
    throw Error("duration-conflict DURATION="+duration+"s VO/premix="+(voiceSeconds??"none")+"s events="+eventEnd+
      "s timeline="+(declaredEnd??duration)+"s cues="+(cues.duration??"none")+"s tolerance="+tolerance+
      "s affected="+(affected.length?affected.map(e=>e.id+"@"+e.tEnd).join(","):"tail after "+(points.at(-1)?.id??"picture")));
  }
  return {frames,fpsNum,fpsDen,duration,eventEnd,voiceSeconds,tolerance};
}
export function envelope(pcm,channels=2){
  const bins=[],n=960*channels;
  let peak=0;
  for(let i=0;i<pcm.length;i+=n){
    const end=Math.min(pcm.length,i+n);
    let sum=0;
    for(let j=i;j<end;j++)sum+=pcm[j]**2;
    const rms=Math.sqrt(sum/(end-i));
    bins.push(rms);peak=Math.max(peak,rms);
  }
  if(!Number.isFinite(peak)||!bins.length)throw Error("Invalid decoded audio");
  return {silent:peak===0,bins:bins.map(x=>peak?x/peak:0),duration:pcm.length/channels/48000};
}
export function sourceEnvelope(path){
  const result=spawnSync("ffmpeg",["-v","error","-xerror","-protocol_whitelist","file","-i",path,
    "-map","0:a:0","-ar","48000","-ac","2","-f","f32le","-"],{maxBuffer:512*1024**2});
  if(result.status!==0)throw Error("Voice decode failed "+result.stderr?.toString().slice(-300));
  return envelope(new Float32Array(result.stdout.buffer,result.stdout.byteOffset,result.stdout.length/4));
}
export function compareVoice(source,output,tolerance){
  const a=source.bins,b=output.bins,limit=Math.min(100,Math.floor(Math.min(a.length,b.length)*.45));
  const onset=x=>x.findIndex((v,i)=>v>.025&&x[i+1]>.025&&x[i+2]>.025);
  const shift=onset(b)-onset(a);
  // Stationary tones have no useful Pearson coefficient. Treat extended
  // near-zero output against sustained signal at the head separately.
  if(onset(a)>=0&&onset(b)>=0&&shift*.02>tolerance+.04&&
    b.slice(0,onset(b)-1).every(x=>x<.004)&&
    a.slice(onset(a),onset(b)-1).filter(x=>x>.025).length>shift*.75)
    return {status:"shifted",offsetMs:shift*20,method:"missing-onset"};
  function score(lag){
    let x=0,y=0,xx=0,yy=0,xy=0,n=0;
    for(let i=Math.max(0,-lag);i<Math.min(a.length,b.length-lag);i++){
      const u=a[i],v=b[i+lag];
      x+=u;y+=v;xx+=u*u;yy+=v*v;xy+=u*v;n++;
    }
    const vx=xx-x*x/n,vy=yy-y*y/n;
    if(n<15||vx<n*.002||vy<n*.002)return -1;
    return (xy-x*y/n)/Math.sqrt(vx*vy);
  }
  const scores=Array.from({length:2*limit+1},(_,i)=>({lag:i-limit,r:score(i-limit)})).sort((a,b)=>b.r-a.r);
  const best=scores[0],zero=scores[limit]&&score(0);
  const unique=!scores.some(s=>Math.abs(s.lag-best.lag)>4&&s.r>best.r-.06);
  const status=!unique||best.r<.75?"unverified":Math.abs(best.lag)*.02<=tolerance?"aligned":zero!==-1&&best.r-zero>.24?"shifted":"unverified";
  return {status,method:"rms-20ms",offsetMs:status==="unverified"?null:best.lag*20,correlation:best.r===-1?null:best.r,zeroLag:zero===-1?null:zero};
}

export function frameIntervals(project,fps,count,draft=false){
  const missed=[];
  function projectSpan(item){
    const seconds=item.startSec!=null||item.endSec!=null;
    const rate=item.sourceFps??project?.sourceFps??project?.fps;
    const from=rate==null?(draft?60:fps):cadence(rate).fps;
    const a=seconds?item.startSec:item.start/from,b=seconds?item.endSec:(item.end+1)/from;
    if(!seconds&&![item.start,item.end].every(Number.isSafeInteger)||![a,b].every(Number.isFinite)||
       a<0||b<=a||a>=count/fps||b>count/fps+0.5/fps+1e-7)throw Error("invalid frame declaration");
    const start=Math.max(0,Math.ceil(a*fps-1e-7)),end=Math.min(count,Math.ceil(b*fps-1e-7))-1;
    if(start>end){missed.push(item);return null}
    return {...item,start,end};
  }
  const declarations=(project?.frameDeclarations??[]).map(d=>{
    if(!["fade-black","flash-white","blank","insert"].includes(d.type)||typeof d.reason!=="string"||!d.reason.trim())throw Error("invalid frame declaration");
    return projectSpan(d);
  }).filter(Boolean);
  const continuous=(project?.continuousFrames??[]).map(p=>projectSpan(Array.isArray(p)?{start:p[0],end:p[1]}:p))
    .filter(Boolean).map(d=>[d.start,d.end]);
  return {declarations,continuous,missed};
}
