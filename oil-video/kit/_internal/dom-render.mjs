#!/usr/bin/env node
import {configure,ready,cadence} from "./render-context.mjs";
import {buildProfile,profileText} from "./render-profile.mjs";
import {samplePeaks} from "./render-samples.mjs";
import {reviewer} from "./render-review.mjs";
import {layerProject,layerParts,layerPipe} from "./render-layers.mjs";
import {planParts} from "./render-parts.mjs";
import {installProof} from "./render-proof.mjs";
import {canvasPipe,installCanvasRead} from "./render-canvas.mjs";
import {frameCapture,encodeFrames} from "./render-frames.mjs";
import {hostLayer,checkHost} from "./render-host.mjs";
import {installSizes,resolutionWarnings} from "./render-resolution.mjs";
import {transaction} from "./transaction.mjs";
import {inputSignature} from "./integrity.mjs";
import {randomUUID} from "node:crypto";
import assets from "./local-assets.cjs";
import {serveAsset,verifyInputs} from "./static.mjs";
// Oil Video 2.6 — Deterministic HTML/CSS/SVG/Canvas/WebGL Renderer
// Supports:
//   --still <t> | --sheet | --export | --draft | --serve | --help
//   [--workers <n>] [--range a..b --slow 4] [--audio mix.wav] [--ratio 16:9|9:16|3:4|4:3|4:5|1:1]
//   [--width W --height H --fps 60 --crf 17] [--entry index.html] [--out path] [--profile] [--png-pipe] [--port 4173]
import manifestKit from "./manifest.cjs";
import { launchMutedChrome } from "./chrome-muted.mjs";
import { createServer } from "node:http";
import { readFile, writeFile, mkdir, mkdtemp, rm, stat } from "node:fs/promises";
import { createReadStream } from "node:fs";
import { resolve, dirname, extname, join, sep } from "node:path";
import {execFileSync} from "./run.cjs";
import { parseArgs } from "node:util";
import {jobLimit,workerCount,laneFailure,verifyStream} from "./render-jobs.mjs";

const RATIOS = {
  "16:9": [1920, 1080],
  "9:16": [1080, 1920],
  "3:4": [1080, 1440],
  "4:3": [1440, 1080],
  "4:5": [1080, 1350],
  "1:1": [1080, 1080],
};

const { values: opts, positionals: [dir] } = parseArgs({
  allowPositionals: true,
  options: {
    help: { type: "boolean", short: "h" },
    inspect:{type:"string"},
    smoke:{type:"boolean"},
    still: { type: "string" },
    sheet: { type: "boolean" },
    export: { type: "boolean" },
    draft: { type: "boolean" },
    serve: { type: "boolean" },
    port: { type: "string", default: "4173" },
    workers: { type: "string" },jobs:{type:"string"},
    "no-canvas-reuse":{type:"boolean"},
    "range-frames":{type:"string"}, "global-frame-offset":{type:"string"},
    range: { type: "string" },
    slow: { type: "string", default: "1" },
    audio: { type: "string" },
    ratio: { type: "string" },
    width: { type: "string" },
    height: { type: "string" },
    fps: { type: "string" },
    crf: { type: "string" },
    entry: { type: "string", default: "index.html" },
    out: { type: "string" },
    profile: { type: "boolean" },
    "double-raf": { type: "boolean" },
    "offline-flat": { type: "boolean" },
    "cursor-edges": { type: "boolean" },
    "segment-review":{type:"boolean"},
    reuse:{type:"boolean"},changed:{type:"string"},fresh:{type:"boolean"},
    host:{type:"string"},"host-box":{type:"string"},"host-mask":{type:"string"},
    "4k":{type:"boolean"},
    dsf: { type: "string" },
    "jpeg-pipe": { type: "boolean" },
    "png-pipe": { type: "boolean" },
  },
});

if (opts.help) {
  console.log(
    "Usage: node kit/oil.mjs render <dir> (--profile | --still <sec> | --sheet | --export | --draft | --serve) [options]\n\n" +
    "Options:\n" +
    "  --still <sec>      Render single frame at timestamp\n" +
    "  --sheet            Render 4x4 contact sheet grid.jpg\n" +
    "  --export           Export full-resolution MP4 (default 60fps)\n" +
    "  --draft            Half-size preview at project frame rate (default mode)\n" +
    "  --serve            Start local interactive timeline preview server\n" +
    "  --ratio <r>        16:9 | 9:16 | 3:4 | 4:3 | 4:5 | 1:1\n" +
    "  --width/--height   Custom even pixel dimensions\n" +
    "  --fps <n>          Frame rate, e.g. 30000/1001 (default: 60)\n" +
    "  --crf <n>          libx264 CRF quality (default: 17 export, 24 draft; use 20 for grainy canvas)\n" +
    "  --jobs <n>         Maximum parallel browsers (1..8, --workers is an alias)\n" +
    "  --no-canvas-reuse  Capture every declared static canvas frame\n" +
    "  --inspect <json>   Internal preview request (see node kit/oil.mjs preview --help)\n" +
    "  --smoke           Probe scene boundaries and runtime errors without encoding\n" +
    "  --range-frames start:end   Export [start,end) frames, --global-frame-offset n adds to globalFrame\n" +
    "  --range <a..b>     Partial export range in seconds\n" +
    "  --slow <factor>    Slow-motion multiplier (e.g. 4)\n" +
    "  --audio <path>     Audio track to mux (WAV/AAC)\n" +
    "  --entry <file>     Entry HTML (default: index.html)\n" +
    "  --out <path>       Output file path\n" +
    "  --dsf <1|2>        Chromium scale (default 1 export, 0.5 draft), preserves output size\n" +
    "  --jpeg-pipe        Faster JPEG frames, pale tints may shift by 2/255\n" +
    "  --png-pipe         Force browser screenshots (export is lossless PNG either way)\n" +
    "  --profile          Diagnose slow sections and elements. Alone: discard the test export. With --export/--draft: keep output\n" +
    "  --double-raf       Always wait for two refreshes, including opted-in synchronous pages\n" +
    "  --offline-flat     Uncap refresh for synchronous HTML/SVG exports. Stop on ineligible frames\n" +
    "  --reuse            Also cache full clips shorter than four seconds\n" +
    "  --segment-review   Also decode segments and check motion, presenter and OCR during export\n" +
    "  --changed 2..4     Always redraw this interval, verify all others\n" +
    "  --fresh            Redraw every section with the same encoding boundaries\n" +
    "  --host file        Overlay presenter video during encoding [--host-box x,y,w,h] [--host-mask mask.png]\n" +
    "  --4k               Double actual pixel dimensions while keeping page layout unchanged\n" +
    "  --port <n>         Preview server port (default: 4173)\n" +
    "  -h, --help         Show this help",
  );
  process.exit(0);
}

const requested=workerCount(opts);
const diagnoseOnly=opts.profile&&!opts.export&&!opts.draft&&!opts.serve&&!opts.inspect&&!opts.smoke&&!opts.sheet&&opts.still==null;
if(diagnoseOnly&&opts.out)throw Error("Use --export --profile to save an output file");
if(diagnoseOnly)opts.export=true;
if(dir&&!opts.export&&!opts.draft&&!opts.serve&&!opts.inspect&&!opts.smoke&&!opts.sheet&&opts.still==null){
  if(opts["4k"])opts.export=true;
  else {opts.draft=true;opts.fps??="60"}
}
const offlineFlat=!!opts["offline-flat"];
if(offlineFlat&&(!opts.export||opts.draft||opts["double-raf"]||opts["jpeg-pipe"]||opts.inspect||opts.smoke||opts.serve||opts.sheet||opts.still!=null))
  throw Error("--offline-flat requires a PNG --export without --double-raf");
const reuse=opts["segment-review"]||opts.reuse||opts.changed!=null||opts.fresh;
const cacheable=(opts.export||opts.draft)&&!opts.profile&&!opts.range&&!opts["range-frames"]&&Number(opts.slow)===1;
if(reuse&&!cacheable)
  throw Error("--reuse and --changed require a full --export without --profile, --range or --slow");
if (opts.dsf !== undefined && !["1", "2"].includes(opts.dsf)) throw Error("Expected --dsf 1 or 2");
if (opts["jpeg-pipe"] && opts["png-pipe"]) throw Error("Choose one frame pipe");
if (!dir || (!opts.inspect && !opts.smoke && opts.still == null && !opts.sheet && !opts.export && !opts.draft && !opts.serve)) {
  console.error("Usage: node kit/oil.mjs render <dir> (--still <sec> | --sheet | --export | --draft | --serve) [--ratio 16:9|9:16|3:4|4:3|4:5|1:1] [--crf 17] [--workers 4] [--range a..b --slow 4] [--audio mix.wav] [--entry index.html] [--out path]");
  process.exit(1);
}

if (opts.ratio && !RATIOS[opts.ratio]) {
  console.error(`Unknown --ratio "${opts.ratio}". Expected one of: ${Object.keys(RATIOS).join(", ")}`);
  process.exit(1);
}
const [defW, defH] = opts.ratio ? RATIOS[opts.ratio] : [1920, 1080];
const W = Number(opts.width || defW);
const H = Number(opts.height || defH);
const isDraft = !!opts.draft;
if(![W,H].every(n=>Number.isSafeInteger(n)&&n>0))throw Error("Invalid dimensions");
const rate=opts.fps??"60";
const {fpsNum,fpsDen,fps:FPS}=cadence(rate);
const offset=Number(opts["global-frame-offset"]??0),range=opts["range-frames"];
if(!Number.isSafeInteger(offset)||offset<0)throw Error("Invalid global frame offset");
if(range!=null&&(opts.range||!/^\d+:\d+$/.test(range)||Number(opts.slow)!==1))throw Error("Invalid --range-frames");
const [first,last]=range?range.split(":").map(Number):[0,null];
function meta(t,duration,i){
  const total=Math.max(1,Math.round(duration*FPS));
  const index=i??Math.round(t*FPS)-(range?first:0);
  return {globalFrame:offset+(i==null?Math.round(t*FPS):Math.round((opts.range?Number(opts.range.split("..")[0])*FPS:first))+i),
    frameIndex:index,totalFrames:range?last-first:total,fps:FPS,fpsNum,fpsDen,width:W,height:H,duration};
}
const CRF = opts.crf != null ? Number(opts.crf) : (isDraft ? 24 : 17);
const SLOW = Number(opts.slow);
if (!Number.isFinite(FPS) || FPS <= 0 || !Number.isFinite(SLOW) || SLOW <= 0) {
  console.error("Invalid --fps or --slow value (must be > 0)");
  process.exit(1);
}
if (!Number.isFinite(CRF) || CRF < 0 || CRF > 51) {
  console.error(`Invalid --crf "${opts.crf}" (must be between 0 and 51)`);
  process.exit(1);
}
const root = assets.local(dir,".","dir");
const scale=opts["4k"]?2:1;
if(scale===2&&(!opts.export||isDraft||opts.dsf==="1"))throw Error("--4k requires --export without --draft or --dsf 1");
const host=hostLayer(opts,W,H,scale);
const inputs=new Set();
// Inspections need the same local-path and CSP checks, but publish no hashes.
inputs.trackDigests=!!(opts.export||isDraft)&&!opts.inspect&&!opts.smoke;

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".json": "application/json",
  ".woff2": "font/woff2",
  ".wav": "audio/wav",
  ".mp4": "video/mp4",
};

async function buildPreviewHtml(entry, w, h, fps) {
  const [css,logo]=await Promise.all(["ui.css","brand.png"].map((name,i)=>
    readFile(new URL("../templates/"+name,import.meta.url),i?"base64":"utf8")));
  return `<!doctype html>
<html lang="zh-CN" class="oil-page">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Oil Video · 实时预览</title>
<style>
  ${css}
  .rails{padding-top:var(--oil-head);height:100vh;height:100dvh;display:flex;flex-direction:column}
  header.oil-bar{background:white var(--oil-rule) bottom/100% 1px no-repeat}
  header.oil-bar::before{width:5px;height:5px;bottom:-2px;left:calc(var(--oil-gutter) - 2px);background:var(--accent)}
  header.oil-bar::after{left:auto;width:5px}
  .readout{font:13px/1.5 var(--oil-mono);color:var(--oil-gray);margin-left:auto;text-align:right}
  .stage-wrap{min-height:90px;flex:1;display:grid;place-items:center;padding:16px;overflow:hidden;background:var(--stage)}
  .frame-box{position:relative;overflow:hidden;background:white;outline:1px solid var(--oil-line)}
  iframe{border:0;display:block;transform-origin:0 0}
  .oil-scrub,.bar{margin-inline:var(--oil-gutter)}
  .bar{flex-wrap:wrap;padding-bottom:max(16px,env(safe-area-inset-bottom))}
  #playBtn{min-width:68px}#reloadBtn{margin-left:auto}
  @media(max-width:740px){
    .readout{font-size:11px;max-width:46%;overflow-wrap:anywhere}
    .oil-page .bar{gap:4px}.oil-page .bar button{padding:0 6px;font-size:13px}
    .oil-scrub,.bar{margin-inline:9px}#playBtn{min-width:50px}
  }
  @media(max-width:430px){
    .oil-page .bar{display:grid;grid-template-columns:repeat(3,1fr) auto}
    #reloadBtn{grid-area:1/4/2/5}
  }
</style>
</head>
<body class="rails">
  <header class="oil-bar">
    <div class="brand oil-brand"><img src="data:image/png;base64,${logo}" alt="">Oil Video<span>实时预览</span></div>
    <span class="readout" id="readout">t=0.000s · f=0 · ${w}×${h}</span>
  </header>
  <div class="stage-wrap junction" id="wrap">
    <div class="frame-box" id="box">
      <iframe id="fr" src="/${encodeURIComponent(entry)}" width="${w}" height="${h}"></iframe>
    </div>
  </div>
  <div class="oil-scrub">
    <input aria-label="时间线" id="slider" type="range" min="0" max="16" step="0.001" value="0" />
  </div>
  <div class="bar oil-tools">
    <button id="playBtn" class="primary" title="空格键播放或暂停">播放</button>
    <button id="prevBtn" title="左方向键">← 1 帧</button>
    <button id="nextBtn" title="右方向键">1 帧 →</button>
    <button class="spd" data-s="0.25">0.25×</button>
    <button class="spd" data-s="0.5">0.5×</button>
    <button class="spd on" aria-pressed="true" data-s="1">1×</button>
    <button id="reloadBtn">刷新 R</button>
  </div>
<script>
  const W=${w}, H=${h}, FPS=${fps};
  const fr=document.getElementById("fr"), box=document.getElementById("box"), wrap=document.getElementById("wrap");
  const slider=document.getElementById("slider"), readout=document.getElementById("readout"), playBtn=document.getElementById("playBtn");
  let dur=16, curT=0, playing=false, speed=1, lastTs=0;
  function fit(){
    const r=wrap.getBoundingClientRect();
    const s=Math.min((r.width-32)/W, (r.height-32)/H, 1);
    box.style.width=Math.round(W*s)+"px"; box.style.height=Math.round(H*s)+"px";
    fr.style.transform="scale("+s+")";
  }
  window.addEventListener("resize", fit); fit();
  function seek(t){
    curT=Math.max(0, Math.min(dur, t));
    slider.value=curT.toFixed(4);
    slider.parentElement.style.setProperty("--progress",100*curT/dur+"%");
    const f=Math.round(curT*FPS);
    readout.textContent=curT.toFixed(3)+" s · "+f+" / "+Math.round(dur*FPS)+" 帧 · "+W+"×"+H;
    const cw=fr.contentWindow;
    if(cw && typeof cw.renderAt==="function"){ cw.__OIL_T__=curT; cw.renderAt(curT,{globalFrame:f+${offset},frameIndex:f,totalFrames:Math.round(dur*FPS),fps:FPS,fpsNum:${fpsNum},fpsDen:${fpsDen},width:W,height:H,duration:dur}); }
  }
  fr.addEventListener("load", async ()=>{
    const cw=fr.contentWindow;
    if(cw.document && cw.document.fonts) await cw.document.fonts.ready;
    if(typeof cw.__OIL_READY__==="function") await cw.__OIL_READY__();
    dur=Number(cw.DURATION||16);
    slider.max=String(dur);
    seek(curT);
    if(!matchMedia("(prefers-reduced-motion: reduce)").matches)
      box.animate([{opacity:.6,translate:"0 4px"},{opacity:1,translate:"0 0"}],{duration:220,easing:getComputedStyle(box).getPropertyValue("--oil-ease").trim()});
  });
  function tick(ts){
    if(playing){
      if(!lastTs) lastTs=ts;
      const dt=(ts-lastTs)/1000; lastTs=ts;
      let nt=curT+dt*speed;
      if(nt>=dur) nt=0;
      seek(nt);
    } else lastTs=0;
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
  playBtn.onclick=()=>{ playing=!playing; playBtn.textContent=playing?"暂停":"播放"; playBtn.classList.toggle("on", playing); };
  function step(t){ playing=false; playBtn.textContent="播放"; playBtn.classList.remove("on"); seek(t); }
  slider.oninput=()=>step(Number(slider.value));
  document.querySelectorAll(".spd").forEach(b=>b.onclick=()=>{ speed=Number(b.dataset.s); document.querySelectorAll(".spd").forEach(x=>{x.classList.toggle("on",x===b);x.setAttribute("aria-pressed",String(x===b))}); });
  document.getElementById("prevBtn").onclick=()=>{ step(curT-1/FPS); };
  document.getElementById("nextBtn").onclick=()=>{ step(curT+1/FPS); };
  document.getElementById("reloadBtn").onclick=()=>fr.contentWindow.location.reload();
  window.addEventListener("keydown", e=>{
    if(e.code==="Space"){ e.preventDefault(); playBtn.click(); }
    else if(e.code==="ArrowLeft"){ e.preventDefault(); step(curT-(e.shiftKey?10:1)/FPS); }
    else if(e.code==="ArrowRight"){ e.preventDefault(); step(curT+(e.shiftKey?10:1)/FPS); }
    else if(e.key==="r"||e.key==="R"){ fr.contentWindow.location.reload(); }
  });
</script>
</body>
</html>`;
}

const canvas=process.platform==="darwin"&&opts.export&&!isDraft&&!offlineFlat&&!opts["png-pipe"]&&!opts["jpeg-pipe"]
  &&scale===1&&Number(opts.dsf??1)===1&&W*H<=1920*1080?canvasPipe(W,H):null;
let tilePipe;
const server = createServer(async (req, res) => {
  try {
    const pathname = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
    if(tilePipe?.accept(req,res,pathname)||canvas?.accept(req,res,pathname))return;
    if (pathname === "/favicon.ico") {
      res.writeHead(204);
      res.end();
      return;
    }
    if (pathname === "/__preview__") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
      res.end(await buildPreviewHtml(opts.entry, W, H, FPS));
      return;
    }
    serveAsset(req,res,{root,entry:opts.entry,pathname,MIME,inputs});
    } catch {
    res.writeHead(404);
    res.end("not found");
  }
});

if (opts.serve) {
  const listenPort = Number(opts.port) || 4173;
  await new Promise((r) => server.listen(listenPort, "127.0.0.1", r));
  const actualPort = server.address().port;
  console.log(JSON.stringify({
    mode: "serve",
    previewUrl: `http://127.0.0.1:${actualPort}/__preview__`,
    rawUrl: `http://127.0.0.1:${actualPort}/${opts.entry}`,
    width: W,
    height: H,
    fps: FPS,
  }));
  process.on("SIGINT", () => { server.close(); process.exit(0); });
  process.on("SIGTERM", () => { server.close(); process.exit(0); });
  await new Promise(() => {});
}

await new Promise((r) => server.listen(0, "127.0.0.1", r));
const port = server.address().port;
const pageUrl = `http://127.0.0.1:${port}/${opts.entry}`;

const errors = [];
let cache,reusedCanvasFrames=0;
const t0 = performance.now();

async function openPreparedBrowser({ dsf = 1, probeWebgl = false, errors:issues=errors, reference=false } = {}) {
  const b = await launchMutedChrome(issues,{mediaChecks:true,reference,offlineFrames:offlineFlat});
  try {
    await configure(b,W,H,dsf,FPS*SLOW,{offlineFlat});
    const readCanvas=canvas&&!reference&&issues===errors;
    if(readCanvas)await b.call("Page.addScriptToEvaluateOnNewDocument",{source:"("+installCanvasRead.toString()+")()"});
    if(opts.inspect&&JSON.parse(opts.inspect).mode==="actions"){
      const {listenActions}=await import("./action-marks.mjs");
      await b.call("Page.addScriptToEvaluateOnNewDocument",{source:"("+listenActions.toString()+")()"});
    }
    if(cacheable)await b.call("Page.addScriptToEvaluateOnNewDocument",{source:"("+installProof.toString()+")()"});
    await b.call("Page.navigate", { url: pageUrl });
    for (let i = 0; i < 200; i++) {
      const ready = await b.evaluate("document.readyState === 'complete'").catch(() => false);
      if (ready) break;
      await new Promise((r) => setTimeout(r, 35));
    }
    await b.evaluate(ready);
    const preload=await b.evaluate("window.__oilPreload");
    if(scale===2)await b.evaluate("("+installSizes.toString()+")()");
    const duration = Number(await b.evaluate("Number(window.DURATION ?? 16)"));
    if(!Number.isFinite(duration)||duration<=0)throw Error("Invalid project duration");
    const hasRenderAt = await b.evaluate("typeof window.renderAt === 'function'");
    if (!hasRenderAt) {
      // The page usually stopped earlier. Say where, not just what is missing.
      const first=issues[0]&&String(issues[0]);
      throw new Error("Page must define window.renderAt(t)"+(first?"。页面脚本在这之前就停了："+first+(/already been declared/.test(first)?"\n同一个名字声明了两次，或者用了浏览器自己的名字（top、name、status、parent、self…），换个名字":""):""));
    }

    let webglRenderer = null;
    if (probeWebgl) {
      webglRenderer = await b.evaluate(`(() => {
        try {
          if (!document.querySelector('canvas')) return null;
          const c = document.createElement('canvas');
          const gl = c.getContext('webgl2') || c.getContext('webgl');
          if (!gl) return null;
          const ext = gl.getExtension('WEBGL_debug_renderer_info');
          const name = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
          gl.getExtension('WEBGL_lose_context')?.loseContext();
          return name;
        } catch { return null; }
      })()`).catch(() => null);
    }

    const snapAt=frameCapture(b,duration,{meta,scale,
      canvasFrame:readCanvas?await canvas.prepare(b,new URL(pageUrl).origin):null,
      allowSingle:!!(opts.export||isDraft)&&!opts["double-raf"],
      staticCanvas:!!opts.export&&!reference&&!opts["no-canvas-reuse"]&&!opts["png-pipe"]&&!opts["double-raf"]&&issues===errors,
      onReuse:()=>reusedCanvasFrames++,
      recordFrame:(index,metrics)=>cache.record(index,metrics)});

    return { browser: b, duration, webglRenderer, snapAt,preload };
  } catch (err) {
    await b.close();
    throw err;
  }
}

let profileClock;
let muxMs=0;
const renderRangeToFile=options=>encodeFrames({...options,
  fpsNum,fpsDen,meta,range,first,SLOW,isDraft,CRF,host,cache,profile:profileClock});

let fallback,layerFallback;
try{
  for(;;){
    try{await render();break}
    catch(error){
      if(error.retryLayers&&!opts["png-pipe"]&&!errors.length){
        opts["png-pipe"]=true;
        layerFallback=error.message.slice(0,240);
        console.error("分层出画失败，改用整屏截图重画。"+layerFallback);
        cache=null;
        continue;
      }
      if(!error.retrySingle||fallback||errors.length)throw error;
      fallback=error.message.slice(0,240);
      console.error("并行渲染失败，关闭各路后从头单路重试。"+fallback);
      cache=null;
      reusedCanvasFrames=muxMs=0;
    }
  }
}finally{server.close()}

async function render(){
const stages={frameMs:0,pipeMs:0,flushMs:0,bytes:0,frames:0};
profileClock={t0,flushMs:[],stages};
let parallel=false,review,reviewing,closing;
const tx=transaction();
const openBrowsers = [];
try {
  tilePipe=layerPipe();
  const dsf=Number(opts.dsf??(isDraft?.5:scale));
  const primary = await openPreparedBrowser({ dsf, probeWebgl: !!(opts.export || isDraft) });
  openBrowsers.push(primary.browser);
  const { duration, webglRenderer, snapAt } = primary;
  stages.primaryMs=performance.now()-t0;
  if(range&&(!(first<last)||last>Math.round(duration*FPS)||!Number.isSafeInteger(last+offset)))throw Error("Frame range outside timeline");
  const webglWarning = webglRenderer && /swiftshader/i.test(webglRenderer)
    ? `WebGL fell back to CPU SwiftShader (${webglRenderer}); 3D export may be slow`
    : null;
  if (webglWarning) console.error(`[dom-render warning] ${webglWarning}`);

  if(opts.inspect){
    const request=JSON.parse(opts.inspect);
    // Only positions are read here. A page whose light is slow to draw may skip drawing it.
    // Modes that hand back a picture need it drawn.
    if(!["stills","evidence"].includes(request.mode))await primary.browser.evaluate("window.__OIL_TRACK__=1");
    // 只问东西在哪的几种，不用等视频跳到那一帧
    if(["track","ground","contacts"].includes(request.mode))await primary.browser.evaluate("window.__OIL_PLACES__=1");
    const {inspect}=await import("./inspect.cjs");
    const info=await manifestKit.manifest(root,openBrowsers,{duration,fps:FPS});
    const result=await inspect({request,primary,info,W,H,FPS,root});
    if(request.mode==="track")result.notes=await primary.browser.evaluate("[...(window.__oilNotes||[]),...(window.__oilAsk||[]).flatMap(f=>f())]");
    if(request.mode==="track")result.lens=await primary.browser.evaluate("window.__oilLens?.()??null");
    if(errors.length) throw Error(errors.join("\n"));
    console.log(JSON.stringify(result));
  } else if (opts.smoke) {
    const [start,end]=range?[first/FPS,Math.min(duration,last/FPS)]:(opts.range??("0.."+duration)).split("..").map(Number);
    if(!(start>=0 && start<end && end<=duration+1e-6)) throw Error("Invalid smoke range");
    const extra=await primary.browser.evaluate(`(() => {
      const FPS=${FPS},result=[...(window.__OIL_PROBES__||[])];
      for(const el of document.querySelectorAll("[data-start][data-end]")){
        const a=+el.dataset.start,b=+el.dataset.end;
        result.push(a,(a+b)/2,b-1/FPS);
      }
      return result;
    })()`);
    const times=new Set([start,(start+end)/2,Math.max(start,end-1/FPS),...extra]);
    for(let i=1;i<Math.min(24,Math.ceil(end-start));i++) times.add(start+i*(end-start)/Math.min(24,Math.ceil(end-start)));
    const probes=[...new Set([...times].filter(t=>t>=start && t<end)
      .map(t=>range?Math.min(last-1,Math.max(first,Math.round(t*FPS)))*fpsDen/fpsNum:t))].sort((a,b)=>a-b);
    for(const t of probes){
      try{
        await primary.browser.evaluate(`(async()=>{await window.__oilFrame(${t},${JSON.stringify(meta(t,duration))});})()`);
        if(errors.length) throw Error(errors[0]);
      } catch(err){ throw Error("renderAt t="+t+" "+err.message); }
    }
    await primary.browser.flushNetwork();
    if(errors.length)throw Error(errors.join("\n"));
    const doc=await manifestKit.manifest(root,openBrowsers,{duration});
    console.log(JSON.stringify({mode:"smoke",duration,probes,fpsNum,fpsDen,events:doc?.events??[]}));
  } else if (opts.still != null) {
    const sec = Number(opts.still);
    const outPath = resolve(opts.out || join(root, `still-${sec.toFixed(2)}.png`));
    await mkdir(dirname(outPath), { recursive: true });
    const isPng = outPath.toLowerCase().endsWith(".png");
    const buf = await snapAt(sec, isPng ? "png" : "jpeg", 96);
    await writeFile(outPath, buf);
    console.log(JSON.stringify({ mode: "still", t: sec, width: W, height: H, out: outPath, errors, ms: Math.round(performance.now() - t0) }));
  } else if (opts.sheet) {
    const outPath = resolve(opts.out || join(root, "grid.jpg"));
    await mkdir(dirname(outPath), { recursive: true });
    const tmp = await mkdtemp(join(dirname(outPath), ".oil-sheet-"));
    try {
      const count = 16;
      for (let i = 0; i < count; i++) {
        const t = (i / count) * duration + (duration / count) * 0.45;
        const buf = await snapAt(Math.min(duration - 0.001, t), "jpeg", 94);
        await writeFile(join(tmp, `f_${String(i).padStart(2, "0")}.jpg`), buf);
      }
      const tileW = W >= H ? 640 : 360;
      const tileH = Math.max(2, Math.round((tileW * H) / W / 2) * 2);
      execFileSync("ffmpeg", [
        "-y", "-v", "error",
        "-i", join(tmp, "f_%02d.jpg"),
        "-vf", `scale=${tileW}:${tileH},tile=4x4:padding=4:margin=4:color=0x141418`,
        "-q:v", "2",
        outPath,
      ]);
      console.log(JSON.stringify({ mode: "sheet", duration, width: W, height: H, frames: count, out: outPath, errors, ms: Math.round(performance.now() - t0) }));
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  } else if (opts.export || isDraft) {
    if (W % 2 !== 0 || H % 2 !== 0) {
      throw new Error(`Export width (${W}) and height (${H}) must both be even numbers for yuv420p encoding`);
    }
    const destination = resolve(opts.out || join(root, isDraft ? "draft.mp4" : "final.mp4"));
    if(!/\.mp4$/i.test(destination))throw Error("Expected an MP4 video destination");
    assets.local(dirname(destination),".","mkdir");
    const outPath=tx.temp(destination);
    let startT = first/FPS, endT = range?last/FPS:duration;
    if (opts.range) {
      const parts = opts.range.split("..").map(Number);
      if (parts.length !== 2 || !Number.isFinite(parts[0]) || !Number.isFinite(parts[1]) || parts[1] <= parts[0]) {
        throw new Error(`Invalid --range "${opts.range}" (expected start..end with end > start)`);
      }
      startT = Math.max(0, parts[0]);
      endT = Math.min(duration, parts[1]);
      if (startT >= endT) {
        throw new Error(`--range "${opts.range}" falls outside page duration (${duration}s)`);
      }
    }
    const segDur = endT-startT;
    const totalFrames = range?last-first:Math.max(1, Math.round(segDur * FPS * SLOW));
    const usePngPipe = !opts["jpeg-pipe"] && !isDraft;
    const outW = isDraft ? Math.max(2, Math.round(W / 4) * 2) : W*scale;
    const outH = isDraft ? Math.max(2, Math.round(H / 4) * 2) : H*scale;
    const audioAbs = opts.audio && SLOW === 1 ? resolve(opts.audio) : null;

    const reqWorkers=fallback?1:jobLimit(Number(requested??(totalFrames>=120?4:1)),Math.max(W*H*dsf*dsf,outW*outH));
    const cursorEdges=opts["cursor-edges"]?{}:undefined;
    const settings={entry:opts.entry,duration,totalFrames,fps:FPS,fpsNum,fpsDen,offset,host,edges:!!cursorEdges,
      W,H,dsf,outW,outH,crf:CRF,usePngPipe,draft:isDraft,workers:reqWorkers,doubleRaf:!!opts["double-raf"],offlineFlat,chrome:await primary.browser.call("Browser.getVersion")};
    const project=cacheable&&!offlineFlat&&inputs.has("/__kit__/templates/layers.js")&&
      !await primary.browser.evaluate("window.__oilLiveLayer")&&layerProject(root,inputs,settings);
    cache=project?await layerParts(root,inputs,settings,project,primary,opts.changed,opts.fresh,!!opts["png-pipe"]):
      cacheable&&(reuse||duration>=4)?planParts(root,inputs,settings,opts.changed,opts.fresh):null;
    const workerLimit=Math.min(reqWorkers,Math.max(1,Math.floor(totalFrames/30)));
    const bind=prep=>cache.layered?(cache.reference?null:
      prep.layerFrame=tilePipe.renderer(prep,new URL(pageUrl).origin,cache)):prep.browser.evaluate("window.__oilFiles="+JSON.stringify(cache.files)+";window.__oilChangedMedia="+JSON.stringify(cache.changedMedia)+";true");
    if(cache)await bind(primary);
    // Keep the original worker/encoding boundaries on unsupported pages.
    const unsupported=cache&&!cache.layered&&await primary.browser.evaluate("window.__oilState(true).then(row=>row.why||null)");
    if(unsupported&&!opts.reuse&&opts.changed==null&&!opts["segment-review"])cache=null;
    if(cache&&!cache.layered){
      const started=performance.now(),checks=[],issues=[];
      try{
        if(unsupported||cache.unsupported)throw Error(unsupported||cache.unsupported);
        const more=await Promise.allSettled(Array.from({length:Math.min(cache.parts.length,workerLimit)},
          ()=>openPreparedBrowser({dsf,reference:true,errors:issues})));
        for(const r of more)if(r.status==="fulfilled")checks.push(r.value);
        for(const r of more)if(r.status==="rejected")throw r.reason;
        await Promise.all(checks.map(bind));
        await cache.verify(checks,i=>{
          const t=Math.min(endT-.0001,i/FPS);return [t,meta(t,duration,i)];
        });
        await Promise.all(checks.map(p=>p.browser.flushNetwork()));
        if(issues.length)throw Error(issues[0]);
      }catch(e){cache.discard(e.message)}
      finally{await Promise.all(checks.map(p=>p.browser.close().catch(()=>{})))}
      cache.summary.checkMs=Math.round(performance.now()-started);
      console.error("复用 "+cache.summary.reused+"/"+cache.summary.parts+" 截，实截核对 "+cache.summary.checkedPictures+" 帧。"+(cache.summary.reason||""));
    }
    if(cache&&(cache.layered||opts["segment-review"])){
      review=reviewer(cache,settings,!!opts["segment-review"]);
      for(const p of cache.parts)if(p.path)review.submit(p);
    }
    const lanes=cache?Math.min(workerLimit,cache.parts.length):workerLimit;
    const jobs=Array.from({length:lanes},(_,i)=>i).filter(i=>!cache||cache.parts.some((p,k)=>k%lanes===i&&!p.path));
    const numWorkers=Math.max(1,jobs.length);
    parallel=numWorkers>1;

    if(cursorEdges&&cache)Object.assign(cursorEdges,cache.edges);
    let doneFrames = cache?.summary.reusedFrames??0;
    const bumpProgress = () => {
      doneFrames++;
      if (doneFrames % 120 === 0 || doneFrames === totalFrames) {
        process.stderr.write(`${doneFrames}/${totalFrames}\n`);
      }
    };

    let allFrameTimes = [];
    if (numWorkers === 1&&!cache) {
      allFrameTimes = await renderRangeToFile({
        prepared: primary,cursorEdges,totalFrames,
        frameStart: 0,
        frameEnd: totalFrames,
        startT,
        endT,
        usePngPipe,
        outW,
        outH,
        audioPath: audioAbs,
        audioStartT: startT,
        targetPath: outPath,
        onProgress: bumpProgress,
        collectProfile: !!opts.profile,
      });
    } else {
      const segTmp = await mkdtemp(join(dirname(outPath), ".oil-shards-"));
      try {
        const extraPromises = [];
        for (let k = 1; k < numWorkers; k++) {
          extraPromises.push(openPreparedBrowser({ dsf, probeWebgl: false }));
        }
        const started=await Promise.allSettled(extraPromises);
        const extras=started.filter(x=>x.status==="fulfilled").map(x=>x.value);
        for(const e of extras)openBrowsers.push(e.browser);
        if(cache)await Promise.all(extras.map(bind));
        const failed=started.find(x=>x.status==="rejected");
        if(failed)throw failed.reason;
        const workers = [primary, ...extras];
        if(workers.some(w=>w.duration!==duration))throw Error("Inconsistent DURATION across browser workers");

        const parts=cache?.parts??workers.map((_,k)=>({
          start:Math.floor(k*totalFrames/numWorkers),end:Math.floor((k+1)*totalFrames/numWorkers)
        }));
        const tasks = workers.map(async(prep, k) => {
          const rows=[];
          if(!jobs.length)return rows;
          const lane=jobs[k],last=parts.findLastIndex((p,i)=>i%lanes===lane&&!p.path);
          for(let i=lane;i<=last;i+=lanes){
            const p=parts[i];
            if(p.path){
              if(cache.layered)continue;
              // Keep the same history for the next edited scene as in a
              // cold export, even with several interleaved browser workers.
              for(let a=p.start;a<p.end;a+=25){
                const args=[];
                for(let j=a;j<Math.min(a+25,p.end);j++){
                  const t=Math.min(endT-.0001,j/FPS);args.push([t,meta(t,duration,j)]);
                }
                const replay=await prep.browser.evaluate("window.__oilReplay("+JSON.stringify(args)+")");
                if(!replay.keys)throw Error("Frame state changed after verification. Re-run with --fresh.");
              }
              continue;
            }
            p.path=cache?tx.temp(p.target):join(segTmp,`seg_${String(i).padStart(2,"0")}.mp4`);
            const result=await renderRangeToFile({
              prepared:prep,cursorEdges,totalFrames,frameStart:p.start,frameEnd:p.end,startT,endT,usePngPipe,outW,outH,
              audioPath:null,audioStartT:0,targetPath:p.path,onProgress:bumpProgress,collectProfile:!!opts.profile,
              // The shard directory is private and removed in finally. A
              // lane can reuse this path only after its last FFmpeg exited.
              plateFile:join(segTmp,"plate-"+lane+".rgba"),
            });
            review?.submit(p);
            for(const row of result)rows.push(row);
          }
          return rows;
        });
        const shards=await Promise.allSettled(tasks);
        const broken=shards.find(x=>x.status==="rejected");
        if(broken)throw broken.reason;
        const results=shards.map(x=>x.value);
        if (opts.profile) allFrameTimes = results.flat();

        // Only the immutable layer entry can release its browsers early.
        // Mux to the private transaction while the last reviews drain. No
        // publication until all reviews and final stream checks succeed.
        if(cache?.layered&&!opts.profile){
          reviewing=review.finish();
          reviewing.catch(()=>{});
        }else await review?.finish();
        const listFile = join(segTmp, "concat.txt");
        // Use integer frame boundaries. MP4 segment durations are rounded
        // to milliseconds and would otherwise accumulate a PTS offset.
        await writeFile(listFile,parts.map(({path:p,start,end})=>{
          if(/[\n\r]/.test(p))throw Error("Invalid segment path");
          if(process.platform==="win32")p=p.replaceAll("\\","/");
          // Round absolute endpoints, not each segment's length. The concat
          // demuxer adds durations in microseconds, even for rational rates.
          const micros=i=>Math.round(i*fpsDen/fpsNum*1e6);
          return "file "+"'"+p.replaceAll("'","'\\''")+"'"+"\nduration "+((micros(end)-micros(start))/1e6).toFixed(6);
        }).join("\n")+"\n");
        const muxArgs = ["-y", "-v", "error", "-f", "concat", "-safe", "0", ...(review?["-auto_convert","0"]:[]), "-i", listFile];
        if (audioAbs) {
          if (startT > 0) muxArgs.push("-ss", startT.toFixed(4));
          muxArgs.push("-i", audioAbs);
        }
        muxArgs.push("-c:v", "copy", "-movflags", "+faststart");
        if (audioAbs) {
          muxArgs.push("-af","aresample=48000,apad,atrim=end_sample="+Math.ceil(totalFrames*48000/FPS));
          muxArgs.push("-c:a", "aac", "-b:a", isDraft ? "128k" : "160k", "-ar", "48000", "-ac", "2");
        } else {
          muxArgs.push("-an");
        }
        muxArgs.push(outPath);
        const muxStart=performance.now();
        execFileSync("ffmpeg", muxArgs);
        muxMs=performance.now()-muxStart;
      } finally {
        await rm(segTmp, { recursive: true, force: true });
      }
    }

    await Promise.all(openBrowsers.map(browser=>browser.flushNetwork()));
    if(errors.length)throw Error(errors.join("\n"));
    const upscaled=scale===2?await resolutionWarnings(openBrowsers,inputs,root,host):[];
    const exportId=randomUUID();
    let snapshot;
    if(reviewing){
      snapshot=await manifestKit.manifest(root,openBrowsers,{exportId});
      closing=Promise.all(openBrowsers.splice(0).map(b=>b.close().catch(()=>{})));
      const waitStart=performance.now();
      await reviewing;
      cache.summary.review.waitMs=performance.now()-waitStart;
    }
    const probeStart=performance.now();
    if(review)review.verify(verifyStream(outPath,totalFrames,fpsNum,fpsDen,true),outPath,!!audioAbs);
    else if(parallel||cache)verifyStream(outPath,totalFrames,fpsNum,fpsDen);
    else{
      const decoded=Number(execFileSync("ffprobe",["-v","error","-select_streams","v:0","-show_entries","stream=nb_frames","-of","csv=p=0",outPath]));
      if(decoded!==totalFrames)throw Error("Incomplete render "+decoded+"/"+totalFrames);
    }
    stages.verifyMs=performance.now()-probeStart;stages.muxMs=muxMs;
    parallel=false;
    checkHost(host);
    for(const r of upscaled)console.error("素材可能放大 "+r.file+" "+r.selector+" "+r.at+" 秒，原图 "+r.source.join("×")+"，显示框 "+r.box.join("×")+"，约 "+r.scale+" 倍");
    const dependencies=verifyInputs(root,inputs);
    const signature=inputSignature(root,opts.entry,[...inputs]);
    const timeMap={dependencies,signature,entry:opts.entry,dsf,stageWidth:W,stageHeight:H,start:startT,end:endT,slow:SLOW,fps:FPS,width:outW,height:outH,output:destination,exportId,sha256:assets.hash(outPath),frames:totalFrames,fpsNum,fpsDen,globalFrameStart:offset+Math.round(startT*FPS)};
    const manifest=snapshot?{...snapshot,timeMap}:await manifestKit.manifest(root,openBrowsers,timeMap);
    if(!diagnoseOnly){
      cache?.stage(tx,dependencies,cursorEdges);
      assets.local(root,"out","mkdir");
      const sidecar=assets.local(root,"out/events.json","output"),sideTmp=tx.temp(sidecar);
      manifestKit.save(sideTmp,manifest);
      tx.publish(sideTmp,sidecar);
      tx.publish(outPath,destination);
      tx.commit();
    }
    const renderMs=performance.now()-t0;
    let profile;
    if(opts.profile){
      profile=buildProfile(allFrameTimes,{fps:FPS,slow:SLOW,endT,startupMs:profileClock.startupMs,flushMs:profileClock.flushMs,muxMs,renderMs});
      const sampleStart=performance.now(),issues=[];
      // Keep additional requests and errors out of the completed export.
      await Promise.all(openBrowsers.splice(0).map(b=>b.close().catch(()=>{})));
      let probe;
      try{
        probe=await openPreparedBrowser({dsf,errors:issues});
        await samplePeaks(probe,profile,allFrameTimes,usePngPipe?"png":"jpeg",isDraft?82:96);
        await probe.browser.flushNetwork();
        if(issues.length)throw Error(issues[0]);
      }catch(e){
        profile.sampleError="慢段复查失败，仅采用导出计时。"+String(e.message).slice(0,200);
        for(const seg of profile.slowSegments)delete seg.sample;
      }finally{await probe?.browser.close().catch(()=>{})}
      profile.sampleMs=Math.round(performance.now()-sampleStart);
      console.error(profileText(profile));
    }
    const slowest = opts.profile
      ? [...allFrameTimes].sort((a, b) => b.ms - a.ms).slice(0, 5).map(f=>({t:+f.t.toFixed(3),ms:+f.ms.toFixed(1)}))
      : undefined;
    console.log(JSON.stringify({
      mode: diagnoseOnly?"profile":isDraft ? "draft" : "export",
      ...(!diagnoseOnly&&{out:destination,sha256:manifest.timeMap.sha256,exportId:manifest.timeMap.exportId}),
      entry:opts.entry,dependencies,signature,stageWidth:W,stageHeight:H,cursorEdges,
      width: outW,
      height: outH,
      viewport: `${W}x${H}`,
      dsf,
      workers: numWorkers,reusedCanvasFrames,stages,
      ...(fallback?{fallback}:{}),
      ...(layerFallback?{layerFallback}:{}),
      ...(primary.preload?.files?{preload:primary.preload}:{}),
      ...(cache?{segments:cache.summary}:{}),
      ...(host?{host:{box:host.box,sha256:host.sha256,maskSha256:host.maskSha256}}:{}),
      ...(scale===2?{upscaled,checkedFrames:totalFrames-(cache?.summary.reusedFrames??0)}:{}),
      fps: FPS,
      crf: CRF,
      slow: SLOW,
      pipe: primary.layerFrame?"rgba":usePngPipe ? "png" : "jpeg",
      ...(offlineFlat?{offlineFlat:true}:{}),
      frames: totalFrames,fpsNum,fpsDen,globalFrameStart:offset+Math.round(startT*FPS),
      durationSec: Number((totalFrames / FPS).toFixed(3)),
      hasAudio: !!audioAbs,
      errors,
      elapsedSec: Number((renderMs / 1000).toFixed(2)),
      ...(webglRenderer ? { webglRenderer } : {}),
      ...(webglWarning ? { webglWarning } : {}),
      ...(slowest ? { slowestFrames: slowest,profile } : {}),
    }));
  }
  if(!opts.export&&!isDraft)await primary.browser.flushNetwork();
  if (errors.length > 0) { process.exitCode = 1; if(opts.inspect)console.error([...new Set(errors)].join("\n")); }
} catch(error){
  if(parallel&&laneFailure(error))error.retrySingle=true;
  throw error;
} finally {
  await review?.close();
  await closing;
  try{tx.close()}
  finally{await Promise.all(openBrowsers.map((b) => b.close().catch(() => {})))}
}
}
