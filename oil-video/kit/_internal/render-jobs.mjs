import {availableParallelism,totalmem,freemem} from "node:os";
import {execFileSync} from "./run.cjs";

const GiB=2**30;
export function renderCapacity(){
  const bytes=Math.min(totalmem(),process.constrainedMemory?.()||Infinity);
  let available=process.availableMemory?.()??freemem(),pressure=1;
  if(process.platform==="darwin"){
    // Reclaimable file cache is not counted as free on macOS.
    try{
      pressure=Number(execFileSync("/usr/sbin/sysctl",["-n","kern.memorystatus_vm_pressure_level"],{timeout:1000,stdio:"pipe"}));
      if(Number.isFinite(pressure))available=bytes;
    }catch{/* Keep the conservative free-page estimate. */}
  }
  return {cores:availableParallelism(),bytes,available,pressure};
}

// A request is an upper bound. Reserve memory for the editor, the main
// browser and validation; full-size frames and encoder lookahead scale together.
export function jobLimit(request,pixels,{cores,bytes,available=bytes,pressure=1}=renderCapacity()){
  if(cores<6||bytes<12*GiB||pressure>=4)return 1;
  const perLane=2+Math.ceil(pixels/(1920*1080));
  const limit=Math.min(request,8,Math.floor(cores/2),pressure>=2?2:8,
    Math.floor((bytes/GiB-4)/perLane),Math.floor((available/GiB-1)/perLane));
  return Number.isFinite(limit)?Math.max(1,Math.floor(limit)):1;
}

export function workerCount(opts){
  if(opts.jobs!=null&&opts.workers!=null)throw Error("Choose either --jobs or --workers");
  const value=opts.jobs??opts.workers;
  if(value!=null&&!/^[1-8]$/.test(value))throw Error("--jobs / --workers expects 1..8");
  return value;
}

// Only retry infrastructure faults. In particular, never hide a failing
// renderAt, invalid media, a changed input or a failed publication.
export function laneFailure(e){
  return /^(Chrome unavailable|无法启动浏览器|CDP timeout:|Target closed|Session closed|WebSocket is not open|ffmpeg exit |Frame stream mismatch|Command failed: ffmpeg -y -v error -f concat)/.test(e?.message)
    ||["EAGAIN","ENOMEM","EMFILE","ENFILE","EPIPE"].includes(e?.code);
}

export function verifyStream(file,count,num,den,proof=false){
  // Packets arrive in decode order with B frames. Check the complete set
  // of presentation timestamps against the frame clock, in integer ticks.
  const data=JSON.parse(execFileSync("ffprobe",["-v","error","-select_streams","v:0",...(proof?["-show_data_hash","sha256"]:[]),"-show_entries",
    "stream=time_base,nb_frames,duration_ts,color_space,color_transfer,color_primaries,color_range,extradata_hash,pix_fmt:packet=pts,data_hash","-of","json",file],
    {encoding:"utf8",maxBuffer:128*1024*1024}));
  const v=data.streams[0],pts=(data.packets??[]).map(p=>Number(p.pts)).sort((a,b)=>a-b);
  const [a,b]=(v?.time_base??"").split("/").map(Number);
  const step=den*b/(num*a);
  if(!v||v.nb_frames!=count||pts.length!==count||!(step>=1)||!Number.isFinite(step)||
    (proof&&Number(v.duration_ts)!==Math.round(count*step))||
    pts.some((t,i)=>!Number.isSafeInteger(t)||t!==Math.round(i*step))||
    [v.color_space,v.color_transfer,v.color_primaries].some(tag=>tag!=="bt709")||v.color_range!=="tv"||v.pix_fmt!=="yuv420p")
    throw Error("Frame stream mismatch: expected "+count+" BT.709 frames at "+num+"/"+den);
  if(proof){
    if(!v.extradata_hash||data.packets.some(p=>!p.data_hash))throw Error("Missing compressed stream evidence");
    return {codec:v.extradata_hash,packets:data.packets.map(p=>({index:Math.round(p.pts/step),data_hash:p.data_hash}))};
  }
}
