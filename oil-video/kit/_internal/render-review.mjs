// A bounded pool keeps decoding, Vision and ffprobe off the capture loop.
// Each reviewer handles one segment at a time and retains its own OCR cache.
import {Worker,workerData,parentPort} from "node:worker_threads";
import {createHash} from "node:crypto";
import {mkdtempSync,rmSync,readFileSync,readdirSync} from "node:fs";
import {tmpdir,release,platform} from "node:os";
import {join} from "node:path";
import {execFileSync} from "./run.cjs";
import assets from "./local-assets.cjs";
import {runVisionOcr} from "./vision-helpers.mjs";
import {verifyStream,jobLimit,renderCapacity} from "./render-jobs.mjs";

const hash=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
const now=()=>performance.now();
const W=128,H=72,S=W*H;
function distance(a,b){
  let sum=0;
  for(let i=0;i<S;i++)sum+=Math.abs(a[i]-b[i]);
  return sum/S;
}
const textKey=s=>s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu,"");
const packetKey=(packets,start)=>hash(packets.map(({index,data_hash})=>[index-start,data_hash]));
const images=new Map();
async function review({file,start,end,settings,cues},dir){
  const {fpsNum,fpsDen,fps,host}=settings,count=end-start;
  const began=now(),sha256=assets.hash(file);
  const {packets,codec}=verifyStream(file,count,fpsNum,fpsDen,true);
  const probeMs=now()-began;
  const result={start,end,sha256,codec,packetKey:packetKey(packets,0)};
  if(!workerData.full)return {...result,times:{probeMs,decodeMs:0,ocrMs:0,ms:now()-began}};
  const samples=new Set(cues.map(c=>Math.floor((Math.max(c.start,start)+Math.min(c.end,end)-1)/2)));
  for(let i=start;i<end;i++)if(i===start||Math.floor(i/fps)!==Math.floor((i-1)/fps))samples.add(i);
  const frames=[...samples].sort((a,b)=>a-b);
  const detect=frames.map(i=>"eq(n\\,"+(i-start)+")").join("+");
  const args=["-v","error","-xerror","-threads","2","-i",file];
  const filters=["[0:v]split="+(host?3:2)+"[m][o]"+(host?"[p]":""),
    "[m]scale="+W+":"+H+":flags=area,format=gray[small]",
    "[o]select='"+detect+"'[sample]"];
  if(host){
    const [x,y,w,h]=host.box;
    const cw=Math.max(2,2*Math.floor(w/4)),ch=Math.max(2,2*Math.floor(h/4));
    args.push("-ss",(start/fps).toFixed(9),"-threads","2","-i",host.path);
    filters.push("[1:v:0]fps="+fpsNum+"/"+fpsDen+":start_time=0,scale="+w+":"+h+
      ":force_original_aspect_ratio=increase,crop="+w+":"+h+",setsar=1,format=yuv420p,crop="+cw+":"+ch+"[source]",
      "[p]crop="+w+":"+h+":"+x+":"+y+",crop="+cw+":"+ch+"[actual]",
      "[actual][source]psnr=stats_file=person.log:shortest=1[compared]");
  }
  args.push("-filter_complex_threads","2","-filter_complex",filters.join(";"),
    "-map","[small]","-fps_mode","passthrough","-f","rawvideo","motion.gray",
    "-map","[sample]","-fps_mode","passthrough","-threads","1","-compression_level","1","frame-%06d.png");
  if(host)args.push("-map","[compared]","-f","null","-");
  const decoding=now();
  execFileSync("ffmpeg",args,{cwd:dir,stdio:"pipe"});
  const decodeMs=now()-decoding;
  const motion=readFileSync(join(dir,"motion.gray"));
  if(motion.length!==count*S)throw Error("Incomplete segment decode at "+start);
  const thumb=i=>motion.subarray(i*S,(i+1)*S),jumps=[];
  let held=0,peak=0;
  for(let i=1;i<count;i++){
    const d=distance(thumb(i-1),thumb(i));
    peak=Math.max(peak,d);
    if(d>35)jumps.push(start+i);
    if(d<.02)held++;
  }
  Object.assign(result,{first:thumb(0).toString("base64"),last:thumb(count-1).toString("base64"),held,jumps,peak});
  if(host){
    const rows=readFileSync(join(dir,"person.log"),"utf8").trim().split("\n");
    const scores=rows.map(line=>line.match(/psnr_y:([^ ]+)/)?.[1]).map(x=>x==="inf"?Infinity:Number(x));
    if(scores.length!==count||scores.some(Number.isNaN))throw Error("Incomplete presenter check at "+start);
    const min=Math.min(...scores);
    result.presenter={frames:count,minY:Number.isFinite(min)?min:"inf",masked:!!host.mask,
      inspect:scores.flatMap((v,i)=>v<30?[start+i]:[])};
  }
  const ocrStart=now();
  const files=readdirSync(dir).filter(x=>x.endsWith(".png")).sort().map(x=>join(dir,x));
  if(files.length!==frames.length)throw Error("Incomplete OCR sample set at "+start);
  const keys=files.map(f=>assets.hash(f)),todo=new Map();
  keys.forEach((key,i)=>{if(!images.has(key))todo.set(key,files[i])});
  const paths=[...todo.values()],vision=await runVisionOcr(paths);
  if(vision.results.some((row,i)=>row.file!==paths[i]))throw Error("Mismatched OCR response");
  if(vision.supported){
    if(vision.results.length!==todo.size)throw Error("Incomplete OCR result");
    [...todo.keys()].forEach((key,i)=>{
      const row=vision.results[i];
      if(!row.error)images.set(key,row.boxes.map(({text,y,h})=>({text,y:y/row.height,h:h/row.height})));
    });
  }
  result.ocr=frames.map((frame,i)=>{
    const boxes=images.get(keys[i]),cue=cues.find(c=>c.start<=frame&&c.end>frame);
    const hit=cue&&boxes&&textKey(cue.text)?textKey(boxes.filter(b=>b.y+b.h>cue.top&&b.y<cue.bottom).map(b=>b.text).join("")).includes(textKey(cue.text)):null;
    return {frame,sha256:keys[i],words:boxes?.length,small:boxes?.filter(b=>b.h<.018).length,
      ...(cue?{caption:cue.start,matched:hit}:{})};
  });
  result.ocrSupported=vision.supported&&keys.every(key=>images.has(key));
  if(!result.ocrSupported)result.ocrReason=vision.reason??"Vision sample failed";
  while(images.size>512)images.delete(images.keys().next().value);
  result.times={probeMs,decodeMs,ocrMs:now()-ocrStart,ms:now()-began};
  return result;
}
if(workerData?.oilSegmentReviewer){
  // The parent sends the next item only after this one resolves.
  parentPort.on("message",async item=>{
    const dir=workerData.full?mkdtempSync(join(tmpdir(),"oil-review-")):null;
    try{parentPort.postMessage({result:await review(item,dir)})}
    catch(e){parentPort.postMessage({error:e.stack})}
    finally{if(dir)rmSync(dir,{recursive:true,force:true})}
  });
}

export function reviewer(cache,settings,full){
  const {parts,project}=cache;
  const policy=hash([assets.hash(import.meta.filename),assets.hash(join(import.meta.dirname,"vision-helpers.mjs")),
    platform(),release(),execFileSync("ffprobe",["-version"],{encoding:"utf8"})]);
  const summary={mode:full?"full":"stream",checked:0,reused:0,frames:0,presenterFrames:0,ocrSamples:0,ocrMissing:0,captionSamples:0,
    inspectCaptions:[],inspectPresenter:[],jumps:[],held:0,probeMs:0,decodeMs:0,ocrMs:0,workMs:0};
  const theme=project?.plan.theme??{},bottom=1-(theme.bottom??settings.H*.05)/settings.H;
  const top=bottom-1.65*(theme.size??Math.max(12,Math.round(settings.H*.048)))/settings.H;
  const capacity=renderCapacity();
  const limit=capacity.cores>=10&&capacity.pressure===1&&capacity.bytes>=24*2**30?
    jobLimit(Math.min(2,settings.workers),settings.outW*settings.outH,capacity):1;
  const lanes=Array.from({length:limit},()=>({})),pending=[];
  let error;
  summary.lanes=0;summary.queueMs=0;
  // Assign work only as a reviewer becomes available. A slow Vision call
  // must not block later segments already ready for the other reviewer.
  async function drain(lane){
    while(pending.length&&!error){
      const {job,submitted}=pending.shift();
      summary.queueMs+=now()-submitted;
      try{await job(lane)}catch(e){error??=e}
    }
    lane.active=null;
  }
  function send(lane,data){
    return new Promise((resolve,reject)=>{
      lane.fail=reject;
      if(!lane.worker){
        const worker=lane.worker=new Worker(new URL(import.meta.url),{workerData:{oilSegmentReviewer:true,full}});
        worker.on("error",e=>lane.fail(e));
        worker.on("exit",code=>{if(code)lane.fail(Error("Segment reviewer stopped "+code))});
        summary.lanes++;
      }
      lane.worker.once("message",({result,error})=>error?reject(Error(error)):resolve(result));
      lane.worker.postMessage(data);
    });
  }
  function submit(p){
    const {start,end,priorReview}=p;
    const bind=r=>hash([policy,p.fingerprint,start,end,r]);
    // A full review also proves the stream. Preserve it across ordinary exports.
    if(p.sha256&&priorReview?.data?.sha256===p.sha256&&(!full||priorReview.data.ocrSupported)&&priorReview.binding===bind(priorReview.data)){
      p.review=priorReview;summary.reused++;return;
    }
    pending.push({submitted:now(),job:async lane=>{
      const cues=full?(project?.plan.captions??[]).filter(c=>c.start<end&&c.end>start).map(c=>({...c,top,bottom})):null;
      const data=await send(lane,{file:p.path,start,end,settings,cues});
      p.review={data,binding:bind(data)};
      summary.checked++;
      for(const k of ["probeMs","decodeMs","ocrMs"])summary[k]+=data.times[k];
      summary.workMs+=data.times.ms;
    }});
    const idle=lanes.find(l=>!l.active);
    if(idle&&!error)idle.active=drain(idle);
  }
  async function finish(){
    const start=now();
    await Promise.all(lanes.map(l=>l.active));
    if(error)throw error;
    summary.tailMs=now()-start;
    for(const [i,p] of parts.entries()){
      const r=p.review.data,last=parts[i-1]?.review.data;
      if(r.start!==p.start||r.end!==p.end||r.sha256!==assets.hash(p.path))throw Error("Segment changed during review");
      if(last&&last.codec!==r.codec)throw Error("Incompatible segment headers");
      summary.frames+=p.end-p.start;
      if(!full)continue;
      if(last){
        const d=distance(Buffer.from(last.last,"base64"),Buffer.from(r.first,"base64"));
        if(d>35)summary.jumps.push(r.start);
        if(d<.02)summary.held++;
      }
      summary.jumps.push(...r.jumps);summary.held+=r.held;
      summary.presenterFrames+=r.presenter?.frames??0;
      summary.inspectPresenter.push(...(r.presenter?.inspect??[]));
      for(const row of r.ocr){
        summary.ocrSamples++;
        if(row.words==null)summary.ocrMissing++;
        if(row.caption!=null){
          summary.captionSamples++;
          if(!row.matched)summary.inspectCaptions.push(row.frame);
        }
      }
    }
    cache.summary.review=summary;
  }
  function verify({packets,codec},path,audio){
    let offset=0;
    for(const p of parts){
      const count=p.end-p.start,r=p.review.data;
      if(r.codec!==codec||packetKey(packets.slice(offset,offset+count),p.start)!==r.packetKey)
        throw Error("Final video differs from reviewed segment at "+p.start);
      offset+=count;
    }
    summary.packets=offset;
    if(audio){
      const {streams}=JSON.parse(execFileSync("ffprobe",["-v","error","-select_streams","a:0","-show_entries",
        "stream=start_time,duration,sample_rate,codec_name","-of","json",path],{encoding:"utf8"}));
      const a=streams[0];
      if(a?.codec_name!=="aac"||+a.sample_rate!==48000||+a.start_time!==0||
        !(Math.abs(+a.duration-offset/settings.fps)<=1024/48000))throw Error("Final soundtrack timing mismatch");
      summary.audioSeconds=+a.duration;
    }
  }
  return {submit,finish,verify,close:async()=>{
    pending.length=0;
    await Promise.all(lanes.map(async l=>{await l.active;await l.worker?.terminate()}));
  }};
}
