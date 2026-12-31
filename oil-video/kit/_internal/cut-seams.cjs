const {spawn,execFileSync}=require("./run.cjs");
const {readFileSync}=require('node:fs');
const {dirname,basename,resolve}=require('node:path');
const {local}=require('./local-assets.cjs');

function cutTimes(input){
 if(!input)return [];
 if(!/\.json$/i.test(input)){
  const times=input.split(',').map(v=>v.trim()?Number(v):NaN);
  if(times.some(t=>!Number.isFinite(t)||t<0))throw Error('Invalid cut seconds');
  return times;
 }
 const file=resolve(input);
 const data=JSON.parse(readFileSync(local(dirname(file),basename(file)),'utf8'));
 const {start=0,slow=1}=data.timeMap||{};
 if(!Number.isFinite(start)||!Number.isFinite(slow)||slow<=0)throw Error('Invalid event timeMap');
 const list=Array.isArray(data)?data:[...data.events??[],...data.scenes??[],...data.cuts??[]];
 return list.flatMap(e=>typeof e==='number'?[e]:[e.tStart,e.tEnd,e.start,e.end,e.peak,e.time,e.t,e.sec,e.at,e.startSec,e.endSec,e.timeSec,e.cutSec,e.timestamp])
  .filter(Number.isFinite).map(t=>(t-start)*slow);
}

// RGB mean absolute difference plus a local term for small borders or panels.
// A single 1/144 tile contributes at most a quarter of its local contrast.
const W=192,H=108,size=W*H*3;
function diff(a,b){
 let sum=0,peak=0;
 for(let y=0;y<H;y+=9)for(let x=0;x<W;x+=16){
  let block=0;
  for(let r=0;r<9;r++){
   const p=((y+r)*W+x)*3;
   for(let i=p;i<p+48;i++)block+=Math.abs(a[i]-b[i]);
  }
  sum+=block;
  peak=Math.max(peak,block);
 }
 return sum/size+peak/(4*432);
}
// Total variation of per-channel colour distributions, independent of layout.
function colorDistance(a,b){
 const hist=new Int32Array(48);
 for(let i=0;i<size;i++){
  const base=(i%3)*16;
  hist[base+(a[i]>>4)]++;
  hist[base+(b[i]>>4)]--;
 }
 return hist.reduce((s,v)=>s+Math.abs(v),0)/(2*size);
}
const round=n=>+n.toFixed(5);
async function scanSeams(video,input){
 video=local(dirname(resolve(video)),basename(video));
 const [num,den]=execFileSync('ffprobe',['-v','error','-select_streams','v:0','-show_entries','stream=avg_frame_rate','-of','csv=p=0',video],{encoding:'utf8'}).trim().split('/').map(Number);
 const fps=num/den;
 if(!Number.isFinite(fps)||fps<=0)throw Error('Invalid video cadence');
 const manual=input&&!/\.json$/i.test(input);
 const wanted=new Set(cutTimes(input).map(t=>Math.round(t*fps)).filter(f=>manual?f>=0:f>0));
 const isolated=[],frames=new Map(),deltas=new Map(),checks=new Map(),rows=[];
 let count=0;
 function evaluate(f){
  if(checks.has(f))return checks.get(f);
  const a=frames.get(f-1),b=frames.get(f),c=frames.get(f+1);
  if(!a||!b)return null;
  const left=deltas.get(f),right=deltas.get(f+1)??0;
  const result={frame:f,sec:round(f/fps),diff:round(left)};
  if(c&&Math.min(left,right)>=10){
   const span=diff(a,c);
   if(span<.32*Math.min(left,right))Object.assign(result,{code:'orphan-frame-glitch',severity:'high',nextDiff:round(right),spanDiff:round(span)});
  }
  if(!result.code&&left>=10&&left>2.4*Math.max(deltas.get(f-1)??0,right)){
   const distance=colorDistance(a,b);
   if(distance<=.20)Object.assign(result,{code:'seam-snap-advisory',colorDistance:round(distance)});
  }
  checks.set(f,result);
  return result;
 }
 // Keep the existing seam decoder and measure the exact listed boundary.
 function transitionAt(f){
  const cutDiff=deltas.get(f);
  const preMotion=(deltas.get(f-3)+deltas.get(f-2)+deltas.get(f-1))/3;
  const postMotion=(deltas.get(f+1)+deltas.get(f+2)+deltas.get(f+3))/3;
  const peak=Math.max(preMotion,postMotion);
  const carryoverRatio=peak/Math.max(cutDiff,1e-6);
  const nakedHardCut=cutDiff>=30 && carryoverRatio<0.14 && peak<8;
  const animatedOrContinuous=cutDiff<18 || carryoverRatio>=0.14 || peak>=8;
  return {cutDiff:round(cutDiff),preMotion:round(preMotion),postMotion:round(postMotion),
   carryoverRatio:round(carryoverRatio),totalNeighborMotion:round(preMotion+postMotion),
   nakedHardCut,animatedOrContinuous};
 }
 function inspect(f){
  if(f<0||f>=count||(!f&&!wanted.has(0)))return;
  const delta=deltas.get(f)??0;
  if(wanted.size?!wanted.has(f):delta<10||delta<(deltas.get(f-1)??0)||delta<(deltas.get(f+1)??0))return;
  const neighborhood=[f-1,f,f+1].map(evaluate).filter(Boolean);
  const findings=neighborhood.filter(r=>r.code);
  const focus=findings.find(r=>r.code==='orphan-frame-glitch')||findings.find(r=>r.frame===f)||findings[0];
  const transition=f>=6 && f+4<count ? transitionAt(f) : null;
  rows.push({transition,frame:f,sec:round(f/fps),diff:round(delta),focus:focus?.frame??f,priority:focus?.severity?2:focus?1:0,findings});
 }
 const child=spawn('ffmpeg',['-v','error','-i',video,'-map','0:v:0','-vf','scale='+W+':'+H+',format=rgb24','-fps_mode','passthrough','-f','rawvideo','pipe:1'],{stdio:['ignore','pipe','inherit']});
 const done=new Promise(r=>{child.once('error',()=>r(-1));child.once('close',r)});
 let tail=Buffer.alloc(0);
 for await(const chunk of child.stdout){
  const data=Buffer.concat([tail,chunk]);
  let p=0;
  for(;p+size<=data.length;p+=size){
   const f=count++,now=data.subarray(p,p+size);
   frames.set(f,now);
   if(f)deltas.set(f,diff(frames.get(f-1),now));
   if(f>=2&&evaluate(f-1)?.severity)isolated.push(evaluate(f-1));
   inspect(f-4);
   for(const map of [frames,deltas,checks])map.delete(f-7);
  }
  tail=data.subarray(p);
 }
 if(await done!==0||tail.length||!count)throw Error('Seam frame decode failed');
 for(let f=count-4;f<count;f++)inspect(f);
 rows.sort((a,b)=>b.priority-a.priority||b.diff-a.diff||a.frame-b.frame);
 if(manual&&rows.length!==wanted.size)throw Error('Cut outside the decoded video');
 const selected=wanted.size?rows:rows.slice(0,32);
 const sceneCuts=selected.filter(r=>r.transition && r.frame<count-6);
 const nakedHardCuts=sceneCuts.filter(r=>r.transition.nakedHardCut)
  .sort((a,b)=>a.frame-b.frame).map(({frame,sec,transition:{cutDiff,preMotion,postMotion,carryoverRatio}})=>
   ({frame,sec,cutDiff,preMotion,postMotion,carryoverRatio}));
 const totalSceneCuts=sceneCuts.length;
 // Low-motion differences in [18,30) count toward the denominator only.
 const transitionSummary={totalSceneCuts,animatedCount:sceneCuts.filter(r=>r.transition.animatedOrContinuous).length,
  nakedHardCutCount:nakedHardCuts.length,nakedHardCutRatio:totalSceneCuts?nakedHardCuts.length/totalSceneCuts:0,nakedHardCuts};
 const unique=new Map();
 for(const r of selected)for(const item of r.findings)unique.set(item.frame,item);
 const results=[...unique.values()].sort((a,b)=>a.frame-b.frame);
 return {transitionSummary,fps,frameCount:count,source:manual?'manual':wanted.size?'events':'auto',cuts:selected.map(({findings,transition,...r})=>transition && r.frame<count-6?{...r,transition}:r),
  orphanGlitches:isolated,snaps:results.filter(r=>!r.severity)};
}
module.exports={scanSeams};
