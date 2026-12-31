#!/usr/bin/env node
import {parseArgs} from "node:util";
import {execFileSync} from "./run.cjs";
import {existsSync,readFileSync,mkdirSync} from "node:fs";
import {dirname,relative,resolve,join} from "node:path";
import {fileURLToPath} from "node:url";
import kit from "./manifest.cjs";
import {scriptCues} from "./script-cues.mjs";
import {embedMedia} from "./offline-media.mjs";
const {values:v,positionals:[mode,project]}=parseArgs({allowPositionals:true,options:{
  help:{type:"boolean",short:"h"},settle:{type:"boolean"},
  ...Object.fromEntries("out times count selector camera range fps ratio width height entry tail window compare-out from to at".split(" ").map(k=>[k,{type:"string"}]))
}});
if(v.help){
  console.log(`Usage: node kit/oil.mjs preview <stills|animatic|trajectory|handoff|pace|script> <projectDir> [--out file]
  stills      [--times 0.3,1,2 | --count 3] peak contact sheet (.jpg/.png)
  animatic    hard-cut timing and causal checks (.json), no transitions
  trajectory  [--selector CSS] [--camera CSS] [--range a..b] [--settle]
              track screen centers, camera and relative deltas every frame (.json)
              default event.selector or event.subject as CSS or __OIL_ANCHORS__ key
  handoff     <projectDir> --from CSS-or-anchor --to CSS-or-anchor --at seconds [--fps 60]
  pace        <video.mp4> [--tail 1.2] [--window 2.0] [--out pace.json] [--compare-out file.mp4]
  script      <projectDir> [--out out/script-rehearsal.html] (Space / click, arrows seek)
  Common      [--fps 60] [--ratio 16:9|9:16|3:4|1:1] [--width W --height H]
              [--entry index.html] default out/<mode>.json or out/stills.jpg
  Exit 0 success including advisories, 1 invalid input or render failure.`);
  process.exit(0);
}
if(project && mode==="pace"){ pace();process.exit(0); }
if(project && mode==="script"){ rehearsal();process.exit(0); }
if(!project || !["stills","animatic","trajectory","handoff"].includes(mode)) throw Error("See node kit/oil.mjs preview --help");
const out=resolve(v.out||join(project,"out",mode+(mode==="stills"?".jpg":".json")));
const args=["fps","ratio","width","height","entry"].flatMap(k=>v[k]?["--"+k,v[k]]:[]);
const result=JSON.parse(execFileSync(process.execPath,[fileURLToPath(new URL("./dom-render.mjs",import.meta.url)),project,...args,
  "--inspect",JSON.stringify({...v,mode,out})],{encoding:"utf8",maxBuffer:128*1024*1024}));
if(mode!=="stills") kit.save(out,result);
console.log(JSON.stringify(mode==="handoff"?result:{out,mode,clusters:result.clusters,times:result.times}));

function pace(){
  const file=resolve(project),tail=Number(v.tail??1.2),window=Number(v.window??2);
  if(![window,tail].every(Number.isFinite)||window<=0||tail<0)throw Error("Invalid window/tail");
  const fps=10,w=192;
  const dims=JSON.parse(execFileSync("ffprobe",["-v","error","-select_streams","v:0","-show_entries","stream=width,height","-of","json",file])).streams[0];
  const h=Math.max(1,Math.round(dims.height*w/dims.width));
  const raw=execFileSync("ffmpeg",["-v","error","-i",file,"-vf","fps=10,scale=192:"+h,"-pix_fmt","gray","-f","rawvideo","-"],{maxBuffer:512*1024**2});
  const count=Math.floor(raw.length/(w*h)),end=Math.max(0,Math.floor(count-tail*fps+1e-8));
  const scores=[],sum=[0],size=w*h;
  for(let f=2;f<end;f++){
    let changes=0;
    for(let i=f*size;i<(f+1)*size;i++) if(Math.abs(raw[i]-raw[i-2*size])>16)changes++;
    scores.push(changes/size);sum.push(sum.at(-1)+changes);
  }
  const span=Math.min(end,Math.max(3,Math.round(window*fps))),windows=[];
  for(let i=0;span>=3&&i+span<=end;i++) windows.push({
    startFrame:i,endFrame:i+span,startSec:i/fps,endSec:(i+span)/fps,
    meanArea:(sum[i+span-2]-sum[i])/((span-2)*size)
  });
  windows.sort((a,b)=>a.meanArea-b.meanArea);
  scores.sort((a,b)=>a-b);
  const percentile=q=>scores[Math.round((scores.length-1)*q)]??null;
  const weak=windows[0],second=windows.find(e=>Math.abs(e.startFrame-weak.startFrame)>=span);
  const report={fps,tail,window,analyzedSec:end/fps,p10:percentile(.1),median:percentile(.5),p90:percentile(.9),
    weakest:[weak,second||windows[1]].filter(Boolean),strongest:windows.slice(-1)};
  const output=resolve(v.out||join(dirname(file),"pace.json"));
  kit.save(output,report);
  if(v["compare-out"]&&weak){
    const dest=resolve(v["compare-out"]);
    mkdirSync(dirname(dest),{recursive:true});
    const label=(e,name)=>"scale=640:-2,setsar=1,setpts=PTS-STARTPTS,drawtext=text='"+name+"  "+e.startSec.toFixed(1)+" - "+e.endSec.toFixed(1)+" s':x=12:y=12:fontsize=20:fontcolor=white:box=1:boxcolor=black@0.65:boxborderw=6";
    const input=e=>["-ss",String(e.startSec),"-t",String(span/fps),"-i",file];
    const strong=report.strongest[0];
    execFileSync("ffmpeg",["-v","error","-y",...input(weak),...input(strong),"-filter_complex",
      "[0:v]"+label(weak,"weak")+"[a];[1:v]"+label(strong,"strong")+"[b];[a][b]hstack=shortest=1[v]",
      "-map","[v]","-pix_fmt","yuv420p","-c:v","libx264",dest]);
  }
  console.log(JSON.stringify(report));
}
function rehearsal(){
  const output=resolve(v.out||join(project,"out/script-rehearsal.html"));
  const {cues,source,duration}=scriptCues(project);
  if(!source)throw Error("No usable script cues");
  const audio=["voice.wav","out/mix.wav"].map(x=>join(project,x)).find(existsSync);
  const url=audio?relative(dirname(output),audio).replaceAll("\\","/").split("/").map(encodeURIComponent).join("/"):null;
  mkdirSync(dirname(output),{recursive:true});
  const ui=readFileSync(new URL("../templates/ui.css",import.meta.url),"utf8");
  const logo=readFileSync(new URL("../templates/brand.png",import.meta.url),"base64");
  embedMedia(output,`<!doctype html><html lang="zh-CN" class="oil-page"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Oil Video · 文案节拍预演</title>
<style>
${ui}
.rails{padding:var(--oil-head) var(--oil-gutter) 0;height:100vh;height:100dvh;min-height:360px;display:flex;flex-direction:column}
.transport,.caption{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px}
.caption{padding-block:22px;font-size:14px;color:var(--oil-gray);border-bottom:1px dashed var(--oil-line)}
#number{color:var(--oil-focus);font-weight:600}
main{display:flex;flex-direction:column;min-height:0;flex:1;overflow:auto;text-align:center;white-space:pre-line;overflow-wrap:anywhere;cursor:pointer}
main span{margin:auto;padding:clamp(20px,5vmin,60px) 3%;font:600 clamp(26px,4.5vw,66px)/1.52 var(--oil-type);letter-spacing:-.02em;text-wrap:balance}
main.long span{font-size:clamp(20px,3vw,38px)}
.ruler{position:relative;height:12px;flex:none}
.ruler canvas{display:block;width:100%;height:100%}
.ruler i{position:absolute;top:0;bottom:0;background:var(--oil-accent);min-width:1px}
.transport{padding-bottom:max(20px,env(safe-area-inset-bottom))}
#play{min-width:76px}
#timecode span,.oil-bar small{color:var(--oil-gray)}
@media(max-width:720px){.oil-bar small{display:none}.caption{padding-block:14px}.oil-time{font-size:12px}.transport{gap:6px}.oil-page .oil-tools button{padding-inline:6px}.oil-page .rails{padding-inline:10px}}
@media(max-width:460px){#timecode{order:-1;flex:1 1 100%;text-align:center}.oil-tools{margin:auto}}
</style>
<body><div class="rails">
<header class="oil-bar"><div class="brand oil-brand"><img src="data:image/png;base64,${logo}" alt="">Oil Video<span>文案节拍预演</span></div><small>空格播放或暂停　← → 前后 1 秒</small></header>
<div class="caption"><span id="number"></span><span class="oil-time" id="range"></span></div>
<main><span></span></main>
<div class="ruler" aria-hidden="true"><canvas></canvas><i hidden></i></div>
<div class="oil-scrub"><input id="progress" type="range" min="0" step="any" value="0" aria-label="播放位置"></div>
<div class="transport">
  <div class="oil-tools"><button id="play" class="primary">播放</button><button id="back">← 1 秒</button><button id="next">1 秒 →</button></div>
  <div id="timecode" class="oil-time"><b></b><span></span></div>
</div>
</div>${audio?'<audio data-file="0" preload="auto"></audio>':""}
<!--MEDIA-->
<script>
const cues=${JSON.stringify(cues).replaceAll("<","\\u003c")},duration=${duration};
const a=document.querySelector("audio"),main=document.querySelector("main"),by=id=>document.getElementById(id);
let t=0,last=performance.now(),playing=!a;
if(a)a.onerror=()=>{playing=true};
const end=()=>Math.max(duration,a?.duration||0);
const pad=x=>String(x).padStart(2,"0");
const stamp=x=>{const n=Math.round(x*100);return pad(Math.floor(n/6000))+":"+pad(Math.floor(n/100)%60)+"."+pad(n%100)};
const set=(el,text)=>{if(el.textContent!==text)el.textContent=text};
// Recompute text only at a cue boundary. Prefix ends keep overlapping lines on screen.
const ends=[],text=main.firstElementChild,progress=by("progress");
const reduce=matchMedia("(prefers-reduced-motion: reduce)"),ease=getComputedStyle(main).getPropertyValue("--oil-ease").trim();
cues.forEach((c,i)=>ends.push(Math.max(ends[i-1]||0,c.end)));
// Draw cue lengths and pauses once per size, never once per frame.
const ruler=document.querySelector(".ruler canvas"),ink=ruler.getContext("2d"),cursor=ruler.nextElementSibling;
let from=-1,until=0,current=-1,span=0;
function rhythm(){
  const ratio=Math.min(2,devicePixelRatio),w=Math.round(ruler.clientWidth*ratio),h=Math.round(ruler.clientHeight*ratio);
  span=end();if(!w||!h||!ink)return;
  ruler.width=w;ruler.height=h;
  ink.fillStyle="#ced4d9";
  for(const c of cues){
    const left=Math.round(c.start*w/span),right=Math.round(c.end*w/span);
    ink.fillRect(left,h*.36,Math.max(1,right-left-2*ratio),h*.64);
  }
  position();
}
function position(){
  cursor.hidden=current<0;
  if(current<0||!span)return;
  const cue=cues[current];
  cursor.style.left=(cue.start*100/span)+"%";
  cursor.style.width="calc("+((cue.end-cue.start)*100/span)+"% - 2px)";
}
new ResizeObserver(rhythm).observe(ruler);

function paint(){
  if(t<from||t>=until){
    let lo=0,hi=cues.length;
    while(lo<hi){const mid=(lo+hi)>>1;if(ends[mid]<=t)lo=mid+1;else hi=mid}
    const active=[];from=t;until=Infinity;
    for(let i=lo;i<cues.length;i++){
      const c=cues[i];if(c.start>t){until=Math.min(until,c.start);break}
      if(t<c.end){active.push(c.text);until=Math.min(until,c.end)}
    }
    // Keep the first line readable during audio preroll without moving the clock.
    if(t<cues[0].start)active.push(cues[0].text);
    const cue=active.length?cues[lo]:null,content=active.join("\\n");
    if(current!==(cue?lo:-1)){current=cue?lo:-1;position()}
    if(text.textContent!==content){
      text.textContent=content;main.scrollTop=0;main.classList.toggle("long",content.length>72);
      text.getAnimations().forEach(a=>a.cancel());
      if(content&&!reduce.matches)text.animate([{translate:"0 7px",opacity:.64},{translate:"0 0",opacity:1}],{duration:180,easing:ease});
    }
    set(by("number"),cue?"节拍  "+pad(lo+1)+" / "+pad(cues.length):t>=end()?"预演结束":"停顿");
    set(by("range"),cue?stamp(cue.start)+" — "+stamp(cue.end):"");
  }
  if(span!==end())rhythm();
  if(t>=end())set(by("number"),"预演结束");
  set(by("play"),playing?"暂停":"播放");
  set(by("timecode").firstElementChild,stamp(t));
  set(by("timecode").lastElementChild," / "+stamp(end()));
  progress.max=end();progress.value=t;
  progress.parentElement.style.setProperty("--progress",Math.min(100,100*t/end())+"%");
}
function tick(now){
  if(playing){
    if(a&&!a.error&&!a.ended)t=a.currentTime;
    else t+=Math.max(0,now-last)/1000;
    if(t>=end()){t=end();playing=false}
    paint();
  }
  last=now;requestAnimationFrame(tick);
}
function seek(x){
  t=Math.max(0,Math.min(x,end()));
  if(a&&!a.error){
    a.currentTime=t;
    if(playing&&a.paused&&t<(a.duration||Infinity))a.play().catch(()=>{playing=false;paint()});
  }
  paint();
}
function toggle(){
  if(t>=end())seek(0);
  playing=!playing;
  if(a&&!a.error)playing&&t<(a.duration||Infinity)?a.play().catch(()=>{playing=false;paint()}):a.pause();
  paint();
}
if(a)a.onloadedmetadata=paint;
progress.oninput=()=>seek(+progress.value);
by("back").onclick=()=>seek(t-1);
by("next").onclick=()=>seek(t+1);
by("play").onclick=main.onclick=toggle;
onkeydown=e=>{
  if(e.altKey||e.ctrlKey||e.metaKey)return;
  if(e.code==='Space'||e.key===' '){e.preventDefault();if(!e.repeat)toggle()}
  else if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();seek(t+(e.key==='ArrowLeft'?-1:1))}
};
paint();requestAnimationFrame(tick);
</script></body></html>`,audio?[audio]:[]);
  console.log(JSON.stringify({out:output,source,duration,cues:cues.length,audio:url}));
}
