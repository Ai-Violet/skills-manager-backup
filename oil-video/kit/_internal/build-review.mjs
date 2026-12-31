#!/usr/bin/env node
// 离线审片页。视频与逐句、意见、检查项使用同一个时间轴。
// Usage: node kit/oil.mjs build-review <project-dir> --title "Kora Launch" --video out/final.mp4 [--slow out/slow-hero.mp4] [--cmp out/cmp-directions.png] [--out review.html]
import { readFile, stat, mkdir } from "node:fs/promises";
import { resolve, relative, dirname, join } from "node:path";
import {tab,nav,copyButton,compose,messages,player} from "./review-ui.mjs";
import {scriptCues} from "./script-cues.mjs";
import {embedMedia} from "./offline-media.mjs";
import {createHash} from "node:crypto";
import {spawnSync} from "./run.cjs";
import {basename} from "node:path";
import { parseArgs } from "node:util";

const { values: opts, positionals: [dir] } = parseArgs({
  allowPositionals: true,
  options: {
    help: { type: "boolean", short: "h" },
    title: { type: "string", default: "项目审阅" },
    "compare-audio":{type:"string"},
    video: { type: "string", default: "out/final.mp4" },
    slow: { type: "string" },
    cmp: { type: "string" },
    look: { type: "string" },
    spec: { type: "string", default: "VIDEO_SPEC.md" },
    storyboard: { type: "string", default: "storyboard.md" },
    audit: { type: "string", default: "out/audit.json" },
    out: { type: "string", default: "review.html" },
  },
});

if (opts.help) {
  console.log(
    "Usage: node kit/oil.mjs build-review <project-dir> [options]\n\n" +
    "Options:\n" +
    "  --title <text>     Page title\n" +
    "  --compare-audio <a.wav,b.wav,...>   Level-matched [ / ] tracks (project-relative or absolute)\n" +
    "  S: out/sfx-stem.wav solo when present\n" +
    "  --video <path>     Main video path (default: out/final.mp4)\n" +
    "  --slow <path>      Optional slow-motion clip path\n" +
    "  --cmp <path>       Optional direction comparison image\n" +
    "  --look <dir>       Folder written by oil.mjs look\n" +
    "  --spec <path>      Spec markdown path (default: VIDEO_SPEC.md)\n" +
    "  --storyboard <p>   Storyboard markdown path (default: storyboard.md)\n" +
    "  --audit <path>     Audit JSON path (default: out/audit.json)\n" +
    "  --out <path>       Output HTML path (default: review.html)\n" +
    "  -h, --help         Show this help",
  );
  process.exit(0);
}

if (!dir) {
  console.error("Usage: node kit/oil.mjs build-review <project-dir> [--title ...] [--video out/final.mp4] [--slow ...] [--cmp ...] [--out review.html]");
  process.exit(1);
}

const root = resolve(dir);
const outPath = resolve(root, opts.out);
const outDir = dirname(outPath);

async function readOpt(rel) {
  if (!rel) return "";
  try {
    return await readFile(resolve(root, rel), "utf8");
  } catch {
    return "";
  }
}

async function existsRel(rel) {
  if (!rel) return "";
  try {
    await stat(resolve(root, rel));
    return relative(outDir, resolve(root, rel)).replace(/\\/g, "/");
  } catch {
    return "";
  }
}

function esc(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

const specText = await readOpt(opts.spec);
const sbText = await readOpt(opts.storyboard)||(!opts.storyboard||opts.storyboard==="storyboard.md"?await readOpt("分镜.md"):"");
const auditRaw = await readOpt(opts.audit);
const videoRel = await existsRel(opts.video);
const slowRel = await existsRel(opts.slow);
const cmpRel = await existsRel(opts.cmp);
const seamsRel = await existsRel("out/cut-seams.jpg");
const looked=opts.look?await readFile(join(resolve(opts.look),"look.json"),"utf8").then(JSON.parse).catch(()=>null):null;
// Show the viewer what to look at. Keep raw selectors and measurements for the editor.
const language={
  "cursor-speed":"光标移得很快。跟不上时再放慢。","cursor-teleport":"光标突然跳了位置。请看一下落点。",
  "cursor-click-miss":"光标可能点偏了。请看一下落点。","cursor-lock-conflict":"光标可能没跟住目标。请看一下落点。",
  "text-offscreen":"文字可能跑出了画面。看不全就要改。","text-overlap":"两段文字挨得太近。叠在一起就要改。",
  "text-clipped":"文字边缘可能被裁掉。缺字就要改。","tiny-text":"字号偏小。请确认手机上能读清。",
  "text-occluded":"文字可能被挡住。看不全就要改。","low-contrast":"字和底色接近。看不清时加深对比。",
  "transition-blank-frame":"转场可能闪了一下空白。请慢放确认。","unsafe-zone":"内容贴近画面边缘。确认播放时不会被挡住。",
  "mirrored-text":"文字可能左右反了。请确认字的方向。","text-aspect-distortion":"字形可能被拉伸了。请看看是否自然。",
  "grab-over-text":"手形光标挡到了字。影响阅读才需要改。","excessive-zoom-oscillation":"画面反复缩放。觉得晃眼时可以减少几次。",
  under:"移动时可能被遮住了。看不全就要改。",jump:"突然出现或消失。转场自然就不用改。",
  rush:"起步很快。看不清时再放慢。",crawl:"停下前拖得有点长。节奏合适就不用改。",cut:"画面突然切换。确认是有意切到下一幕。",
  ghost:"新旧画面叠在一起。影响阅读就要改。",still:"画面停了一会儿。留给观众阅读的时间可以保留。",
  idle:"画面几乎没动。看看这段是否需要缩短。",empty:"画面有一段留白。请确认没有漏掉内容。",
  back:"文字跳回了上一句。请核对顺序。",sliver:"画面边上露出一小截。多余的部分可以裁掉。",
  early:"提前出现了。请和口播对一下时间。",sound:"声音和动作可能没对上。请听一遍确认。",
  swap:"画面一下子换了内容。跟不上时可以加一点过渡。",sprout:"画面里突然多了东西。请确认出现的时机。",
  bare:"转场后有一段空等。节奏拖沓时再缩短。"
};
function describe(time,code,who=""){
  const alias={"inner-text-clip":"text-clipped","viewport-text-clip":"text-clipped","text-collision":"text-overlap","transition-text-ghost":"ghost","micro-text-crowding":"tiny-text"};
  const quote=String(who).match(/「([^」]{1,32})」/)?.[0]||(/^(光标|画的线|字幕)$/.test(who)?who:"");
  const when=Number.isFinite(time)?time.toFixed(2)+" 秒 · ":"";
  return when+quote+(language[alias[code]||code]||"这里的画面需要看一眼。播放正常就不用改。");
}
const moments=looked?[...looked.findings.map(f=>({t:f.at,image:f.image,text:describe(f.at,f.kind,f.who)})),...looked.usual.map(u=>({t:u.at,image:u.image,text:u.at.toFixed(2)+" 秒 · 这里动得最快，跟得上就不用改。"}))]:[];

let auditSummary = "", flagged=false, technical=[];
let domIssues = [], seamIssues = [];
let videoFps = 60;
if (auditRaw) {
  try {
    const a = JSON.parse(auditRaw);
    seamIssues=[...(a.cutSeams?.orphanGlitches||[]),...(a.cutSeams?.snaps||[])]
      .filter(i=>Number.isFinite(i.sec)&&Number.isInteger(i.frame)).sort((a,b)=>a.frame-b.frame);
    const domCount = a.domGeometry?.issues?.length ?? 0;
    domIssues = a.domGeometry?.issues || [];
    if (a.video?.fps) {
      const [num, den] = String(a.video.fps).split("/").map(Number);
      if (num > 0 && (!den || den > 0)) videoFps = den ? num / den : num;
    }
    flagged=a.ok===false||!!a.warnings?.length;
    const detail=[a.ok===false?"机检有告警":"机检完成"];
    if(a.video?.width&&a.video?.height)detail.push(a.video.width+"×"+a.video.height);
    if(a.video?.fps)detail.push(a.video.fps+" fps");
    if(a.video?.durationSec!=null)detail.push(a.video.durationSec+"s");
    if(a.audio?.lufs!=null)detail.push("响度 "+a.audio.lufs+" LUFS");
    if(a.audio?.truePeak!=null)detail.push("真峰值 "+a.audio.truePeak+" dBTP");
    detail.push("几何问题 "+domCount,"告警 "+(a.warnings?.length||0));
    technical.push(detail.join(" · "));
    for(const warning of a.warnings||[])technical.push(typeof warning==="string"?warning:JSON.stringify(warning));
  } catch {}
}

// Keep local file:// reviews usable without fetch/CORS or a local web server.
// WAVs are copied byte for byte. The main clip keeps its native playback clock.
const stem=await existsRel("out/sfx-stem.wav");
const alternatives=opts["compare-audio"]?.split(",").map(x=>x.trim())||[];
function measure(path){
  const run=spawnSync("ffmpeg",["-hide_banner","-nostats","-i",path,"-vn","-af","ebur128=framelog=verbose","-f","null","-"],{encoding:"utf8"});
  const value=Number(run.stderr?.match(/Integrated loudness:\s*I:\s*([-\d.]+)/)?.[1]);
  return Number.isFinite(value)&&value>-70?value:null;
}
const compare=!!(stem||alternatives.length);
const tracks=[{name:"全混音",lufs:compare&&videoRel?measure(resolve(root,opts.video)):null}];
// file:// media elements can play yet output silence to Web Audio under Chrome's origin policy.
// Remux the original AAC packets without encoding. Decode only on local audition.
if(compare&&videoRel){
  const copy=spawnSync("ffmpeg",["-v","error","-i",resolve(root,opts.video),"-map","0:a:0","-c:a","copy","-movflags","+frag_keyframe+empty_moov","-f","mp4","-"],{maxBuffer:128*1024**2});
  if(copy.status===0)tracks[0].bytes=copy.stdout.toString("base64");
}
for(const rel of [...alternatives,...(stem?["out/sfx-stem.wav"]:[])]){
  const path=resolve(root,rel);
  tracks.push({name:basename(path),lufs:measure(path),bytes:(await readFile(path)).toString("base64")});
}
function listeningRoom(video,tracks,hasStem){
  const byId=id=>document.getElementById(id);
  const local=location.protocol==="file:"&&!!tracks[0].bytes;
  const count=tracks.length-Number(hasStem),solo=byId("solo"),label=byId("track");
  const levels=tracks.slice(0,count).map(t=>t.lufs).filter(Number.isFinite);
  const target=Math.min(...levels);
  let ctx,bus,index=0,source,offset,started,rate,revision=0;
  function display(){
    const t=tracks[index];
    label.textContent=t.name+" · "+(t.lufs??"—")+" LUFS";
    solo?.classList.toggle("on",index===count);solo?.setAttribute("aria-pressed",String(index===count));
  }
  function setup(){
    if(ctx){ctx.resume();return}
    ctx=new AudioContext();
    ctx.resume();
    bus=ctx.createGain();
    tracks[0].gain=ctx.createGain();
    ctx.createMediaElementSource(video).connect(tracks[0].gain).connect(bus);
    bus.connect(ctx.destination);
    for(const t of tracks.slice(local?0:1)){
      const data=Uint8Array.from(atob(t.bytes),c=>c.charCodeAt(0));
      t.bytes=null;
      t.ready=ctx.decodeAudioData(data.buffer).catch(()=>null);
      if(t===tracks[0])t.ready.then(buffer=>{
        t.buffer=buffer;
        if(!buffer)label.textContent="无法解码全混音";
        else if(index===0)sync();
      });
    }
  }
  function stop(){
    if(source){source.stop();source.disconnect();source=null}
  }
  function volume(){
    const t=tracks[index];
    const gain=index<count&&Number.isFinite(t.lufs)?10**((target-t.lufs)/20):1;
    tracks[0].gain.gain.value=index===0&&!local?gain:0;
    bus.gain.value=index===0&&!local?1:gain*(video.muted?0:video.volume);
  }
  function sync(){
    if(!ctx)return;
    stop();volume();
    const buffer=tracks[index].buffer;
    if(!buffer||video.paused||video.seeking||video.readyState<3||video.currentTime>=buffer.duration)return;
    source=ctx.createBufferSource();source.buffer=buffer;
    source.playbackRate.value=rate=video.playbackRate;
    source.connect(bus);started=ctx.currentTime;offset=video.currentTime;
    source.start(0,offset);
  }
  async function select(next){
    setup();
    const id=++revision,t=tracks[next];
    if(next||local){
      t.buffer=await t.ready;
      if(id!==revision)return;
      if(!t.buffer){label.textContent="无法解码 "+t.name;return}
    }
    index=next;sync();display();
  }
  if(solo)solo.onclick=()=>select(index===count?0:count);
  if(count>1)for(const [id,d] of [["prevTrack",-1],["nextTrack",1]])
    byId(id).onclick=()=>select(((index%count)+d+count)%count);
  document.addEventListener("keydown",e=>{
    if(e.altKey||e.ctrlKey||e.metaKey||e.repeat||e.target.isContentEditable||/INPUT|TEXTAREA|SELECT/.test(e.target.tagName))return;
    const button={s:solo,"[":byId("prevTrack"),"]":byId("nextTrack")}[e.key.toLowerCase()];
    if(button){e.preventDefault();button.click()}
  });
  for(const event of ["playing","seeked","ratechange","pause","seeking"])video.addEventListener(event,sync);
  video.addEventListener("waiting",stop);
  video.addEventListener("volumechange",()=>ctx&&volume());
  video.addEventListener("timeupdate",()=>{
    if(source&&Math.abs(video.currentTime-offset-(ctx.currentTime-started)*rate)>1/60)sync();
  });
  display();
}

const template=file=>readFile(new URL("../templates/"+file,import.meta.url),"utf8");
const [ui,style,client,logo]=await Promise.all([template("ui.css"),template("review.css"),template("review.js"),readFile(new URL("../templates/brand.png",import.meta.url),"base64")]);
const {cues,source}=scriptCues(root),files=[];
const media=path=>{
  path=resolve(outDir,path);
  if(!files.includes(path))files.push(path);
  return `data-file="${files.indexOf(path)}"`;
};
const image=(path,alt)=>`<a ${media(path)} target="_blank" rel="noopener"><img class="cmp-img" ${media(path)} loading="lazy" alt="${esc(alt)}"></a>`;
const json=data=>JSON.stringify(data).replaceAll("<","\\u003c");
const key=createHash("sha256").update(json([root,opts.title,videoRel,videoRel?(await stat(resolve(root,opts.video))).size:0,cues])).digest("hex").slice(0,20);
const issues=domIssues.length+seamIssues.length+(looked?.findings.length||0);
if(technical.length||looked) auditSummary=issues?"有 "+issues+" 处值得回看，点时间跳到原片。":flagged?"有几处需要确认。请回看画面和声音，再决定是否修改。":"没有发现问题。";
for(const it of domIssues)technical.push(JSON.stringify(it));
for(const i of seamIssues)technical.push(i.sec+"s F"+i.frame+" "+(i.code||i.severity||"cut"));
for(const line of looked?.lines||[])technical.push(line);
const checks=!!(auditSummary||seamsRel||moments.length||slowRel);
const jump=(t,label)=>`<button class="jump-chip" data-t="${Number(t)||0}">${esc(label)}</button>`;
const textTab=sbText?"transcript":"storyboard",docs=!!(sbText||cmpRel||specText);
const momentRows=[];
for(const m of moments){
  const path=m.image&&(await existsRel(m.image)||await existsRel(join(resolve(opts.look),basename(m.image))));
  momentRows.push(`<article>${jump(m.t,m.text)}${path?image(path,m.text):""}</article>`);
}
const html=`<!doctype html>
<html lang="zh-CN" class="oil-page">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${esc(opts.title)} · 成片审阅</title>
<link rel="icon" href="data:image/png;base64,${logo}">
<style>${ui}\n${style}</style>
</head>
<body>
<header class="oil-bar">
  <div class="brand oil-brand"><img src="data:image/png;base64,${logo}" alt="">Oil Video<span title="${esc(opts.title)}">${esc(opts.title)}</span></div>
  ${docs?nav("项目",tab("preview","成片",true)+(sbText?tab("storyboard","分镜"):"")+(cmpRel||specText?tab("direction","方向"):"")):""}
  ${copyButton}
</header>
<main class="rails">
  <div class="viewer">
    <section id="tab-preview" class="panel">
      ${videoRel?player(esc(opts.title),media(videoRel),compare?`<div class="oil-tools audio">
          ${stem?'<button id="solo" title="只听音效 · S">纯音效 S</button>':""}
          ${alternatives.length?'<button id="prevTrack">上一轨 [</button><button id="nextTrack">下一轨 ]</button>':""}
          <span id="track" aria-live="polite"></span>
        </div>`:""):'<p class="empty">还没有成片文件</p>'}
    </section>
    ${sbText?`<section id="tab-storyboard" class="doc panel" hidden>${esc(sbText)}</section>`:""}
    ${cmpRel||specText?`<section id="tab-direction" class="doc panel" hidden>${cmpRel?image(cmpRel,"方向对照"):""}${esc(specText)}</section>`:""}
  </div>
  <aside>
    ${nav("审片",(cues.length?tab(textTab,"逐句",true):"")+tab("notes",'意见<small id="count"></small>',!cues.length)+(checks?tab("checks","检查"):""))}
    ${cues.length?`<section id="tab-${textTab}" class="scroll transcript" aria-label="逐句跳转"></section>`:""}
    <section class="scroll" id="tab-notes" ${cues.length?"hidden":""}></section>
    ${checks?`<section id="tab-checks" class="scroll" hidden>
      ${auditSummary?`<p class="audit-bar">${esc(auditSummary)}</p>`:""}
      ${domIssues.length?`<h2>画面细节</h2>${domIssues.map(it=>jump(it.t,describe(it.t,it.code))).join("")}`:""}
      ${momentRows.length?`<section id="look"><h2>重点时刻</h2>${momentRows.join("")}</section>`:""}
      ${seamsRel||seamIssues.length?`<section id="cut-seams" data-source="cut-seams.jpg"><h2>镜头切换</h2>${seamIssues.length?`<p class="audit-bar">这些地方可能闪了一下。慢放确认，切换自然就不用改。</p><div class="seams">${seamIssues.map(i=>jump(i.sec,i.sec.toFixed(2)+" 秒")).join("")}</div>`:""}${seamsRel?image(seamsRel,"切换前后的画面"):""}</section>`:""}
      ${slowRel?`<h2>关键转场 · 4 倍慢放</h2><video ${media(slowRel)} controls loop muted playsinline preload="none"></video>`:""}
    </section>`:""}
    ${compose()}
  </aside>
</main>
${messages}
<script>
const review=${json({title:opts.title,key,cues,source,technical,video:videoRel?relative(root,resolve(root,opts.video)).replaceAll("\\","/"):"",fps:Number(videoFps.toFixed(4))})};
${videoRel&&compare?`(${listeningRoom})(document.querySelector("#mainVid"),${json(tracks)},${!!stem});`:""}
${client}
mountReview(review);
</script>
<!--MEDIA-->
</body></html>`;
await mkdir(outDir,{recursive:true});
embedMedia(outPath,html,files);
console.log(JSON.stringify({ok:true,out:outPath,hasVideo:!!videoRel,hasSlow:!!slowRel,hasCmp:!!cmpRel,hasLook:!!looked,lines:cues.length}));
