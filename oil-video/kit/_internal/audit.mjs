#!/usr/bin/env node
// Oil Video 2.6 — Unified Anti-Slop Linter (--lint), DOM Geometry Inspector (--dom), & Full Post-Render Auditor
// Usage:
//   node kit/oil.mjs audit --lint <project-dir>
//   node kit/oil.mjs audit --dom <project-dir> [--ratio 16:9|9:16|3:4|4:3|4:5|1:1] [--samples 16] [--out dom-audit.json]
//   node kit/oil.mjs audit <video.mp4> <project-dir> [out-audit.json] [--vo voice.wav] [--readability]
import {classify,finishDom} from "./policy.mjs";
import {envelope,compareVoice,planeMask,frameIntervals,ruleVersion,inputSignature,flatCandidate,confirmFrames,timing,peakCheck} from "./integrity.mjs";
import localAssets from "./local-assets.cjs";
import { scanSeams } from "./cut-seams.cjs";
import { existsSync } from "node:fs";
import {execFileSync,spawnSync} from "./run.cjs";
import { mkdir, readdir, readFile, writeFile, stat, mkdtemp, rm } from "node:fs/promises";
import { join, extname, basename, dirname, resolve } from "node:path";
import { tmpdir } from "node:os";
import { parseArgs } from "node:util";
import { fileURLToPath } from "node:url";
import { runDomCheck, analyzeZoom } from "./dom-check.mjs";
import { runVisionOcr } from "./vision-helpers.mjs";

const { values: cliOpts, positionals: pos } = parseArgs({
  allowPositionals: true,
  options: {
    help: { type: "boolean", short: "h" },
    "include-bottom": { type:"boolean" },
    lint: { type: "boolean" },
    dom: { type: "boolean" },
    silent:{type:"boolean"},
    dsf:{type:"string"},"global-frame-offset":{type:"string"},fps:{type:"string"},
    ratio: { type: "string" },
    width: { type: "string" },
    height: { type: "string" },
    entry: { type: "string" },
    samples: { type: "string", default: "16" },
    out: { type: "string" },
    vo: { type: "string" },mix:{type:"string"},stem:{type:"string"},
    "allow-abrupt-end": { type:"boolean" },
    "allow-static-camera": {type:"boolean"},
    "allow-grab-on-element": {type:"boolean"},
    "allow-cursor-teleport": {type:"boolean"},
    "allow-style-drift": {type:"boolean"},
    style:{type:"string"},
    "allow-grab-over-text": {type:"boolean"},
    "allow-dense-micro-text": {type:"boolean"},
    "allow-quiet-foley": {type:"boolean"},
    "allow-static-framing": { type:"boolean" },
    "allow-meta-terms": { type:"boolean" },
    "allow-text-collision": {type:"boolean"},
    "allow-text-aspect-distortion": {type:"boolean"},
    "allow-inner-text-clip": {type:"boolean"},
    "allow-blank-frame": {type:"boolean"},
    "allow-viewport-clip": {type:"boolean"},
    "allow-slide-push": {type:"boolean"},
    "allow-hold-jump": {type:"boolean"},
    "draft-mode": {type:"boolean"},
    "allow-hard-cut": { type: "boolean" },
    "allow-custom-dim": { type: "boolean" },
    "dom-report": { type: "string" },
    "plan":{type:"string"},
    "media-only":{type:"boolean"},
    "skip-dom": { type: "boolean" },
    readability: { type: "boolean" },
    ref: { type: "string" },
  },
});

if (cliOpts.help) {
  console.log(
    "Usage:\n" +
    "  node kit/oil.mjs audit --lint <project-dir>\n" +
    "  node kit/oil.mjs audit --dom <project-dir> [--ratio 16:9|9:16|3:4|4:3|4:5|1:1] [--samples 16] [--out dom-audit.json]\n" +
    "  node kit/oil.mjs audit <video.mp4> <project-dir> [audit.json] [options]\n\n" +
    "Options:\n" +
    "  Full audit checks out/events.json boundaries ±1 frame or up to 32 detected cuts. confirmed corrupt frames block, snaps are advisory.\n" +
    "  Audio monoFoldDropDb advises above 4 dB (100 ms sliding windows)\n" +
    "  --lint                 Static anti-slop & determinism source check\n" +
    "  --dom                  Headless Chrome DOM/SVG/transition geometry check\n" +
    "  --ratio <r>            16:9 | 9:16 | 3:4 | 4:3 | 4:5 | 1:1\n" +
    "  --width/--height       Custom viewport override\n" +
    "  --entry <file>         Entry HTML (default: index.html)\n" +
    "  --samples <n>          Number of DOM sample frames (default: 16)\n" +
    "  --dom-report <json>    Reuse cached dom-audit.json without relaunching Chrome\n" +
    "  --skip-dom             Incomplete formal audit (use --media-only for isolated stream diagnostics)\n" +
    "  --vo <voice.wav>       Voiceover mode (reading holds are advisory)\n" +
    "  --readability          Run macOS Vision OCR readability check\n" +
    "  --allow-grab-on-element  Suppress grab placement advice\n" +
    "  --style <dir> | --allow-style-drift  Check or waive forbidden transitions\n" +
    "  --allow-grab-over-text  Allow an intentional grab hotspot on text\n" +
    "  --allow-static-camera | --allow-dense-micro-text | --allow-quiet-foley  Permit intentional exceptions\n" +
    "  --allow-abrupt-end | --allow-static-framing | --allow-meta-terms  Permit intentional exceptions\n" +
    "  Global allow flags cannot waive clipping, overlap, teleport or blank frames. Declare scoped insertions in project.json.\n" +
    "  --draft-mode           Explicit preview audit, never inferred from fps\n" +
    "  --allow-slide-push | --allow-hold-jump  Suppress selected advice\n" +
    "  project.json or cues.json: auditExemptions.{allowLongStill,allowStaticFraming,allowAbruptSnap,allowZoomOscillation} = nonempty reason strings.\n" +
    "  --allow-hard-cut       Permit intentional hard cuts, including flat-to-UI jumps\n" +
    "  --silent              Intentionally deliver without an audio track\n" +
    "  --allow-custom-dim     Allow custom even pixel dimensions\n" +
    "  --ref <analysis.json>  Replication reference analysis JSON\n" +
    "  --include-bottom       Analyze bottom 2/9 too (motion advisory only)\n" +
    "  --out <path>           Write report JSON to path\n" +
    "  -h, --help             Show this help",
  );
  process.exit(0);
}
const geometryFlag=code=>code==="micro-text-crowding"?"allow-dense-micro-text":"allow-"+code;
const geometryFlags=["grab-on-element","cursor-teleport","grab-over-text","micro-text-crowding","text-collision","text-aspect-distortion","inner-text-clip"];
const geometryOptions=Object.fromEntries(geometryFlags.map(code=>[geometryFlag(code),cliOpts[geometryFlag(code)]]));
// Keep the original turn detector. Count complete excursions separately,
// with hysteresis at unity and a noise floor for small reversals.
function inspectZoom(rows){
  const trace=rows.map(r=>({...r,zoom:r.zoom??r.z??r.scale}));
  const result=analyzeZoom(trace),recent=[];
  let trips=0,maxTrips10s=0,away=0,transfer=false,armed=false;
  let extreme,sign=0,lastTurn=-Infinity,reversals=0,microAt=null;
  for(const {zoom,t,crossRegion} of trace){
    const z=zoom-1;
    if(Math.abs(z)<=.001)armed=true;
    if(!away&&armed&&Math.abs(z)>=.002){
      away=Math.sign(z);transfer=false;
    }
    if(away){
      transfer||=crossRegion===true;
      if(away*z<=.001){
        if(!transfer){
          trips++;recent.push(t);
          while(recent[0]<t-10)recent.shift();
          maxTrips10s=Math.max(maxTrips10s,recent.length);
          if(trips>3||maxTrips10s>2)result.at??=t;
        }
        away=0;
      }
    }
    extreme??=z;
    if(sign*(z-extreme)>0)extreme=z;
    if(Math.abs(z-extreme)>=.0008){
      const direction=Math.sign(z-extreme);
      if(sign&&direction!==sign){
        reversals=t-lastTurn<=1.25?reversals+1:1;
        lastTurn=t;
        if(reversals>=6){microAt??=t;result.at??=t}
      }
      extreme=z;sign=direction;
    }
  }
  return {...result,trips,maxTrips10s,microAt};
}
async function checkDomZoom(report,dir){
  const read=async name=>JSON.parse(await readFile(localAssets.local(dir,name,"output"),"utf8").catch(e=>{
    if(e.code==="ENOENT")return "{}";throw e;
  }));
  const project=await read("project.json"),cues=await read("cues.json");
  const declarations={...cues.auditExemptions,...project.auditExemptions};
  const waiver=declarations.allowZoomOscillation??declarations["excessive-zoom-oscillation"];
  const reason=typeof waiver==="string"?waiver:waiver===true?declarations.allowZoomOscillationReason??declarations.reason:waiver?.reason;
  const analysis=inspectZoom(report.zoomTrace?.length?report.zoomTrace:project.zoomTrace??[]);
  report.zoomAnalysis=analysis;
  const code="excessive-zoom-oscillation";
  if(analysis.at==null||report.summaryByCode[code]||waiver?.enabled!==false&&typeof reason==="string"&&reason.trim())return;
  report.issues.push({code,severity:"error",t:analysis.at,...analysis});
  report.summaryByCode[code]=1;
}
const mode = cliOpts.lint ? "lint" : cliOpts.dom ? "dom" : "full";
// A child failure is a report too. Emit the same status for direct execution
// and cached audits even when decoding never reaches the last frame.
process.once("uncaughtException",async err=>{
  const output=cliOpts.out??(mode==="full"?pos[2]:undefined);
  const detail=err.message.slice(-500);
  const code=/missing|ENOENT/.test(detail)?"missing-input":/ffprobe|ffmpeg|decod/i.test(detail)?"decode-failed":"incomplete-audit";
  const failure=classify({issues:[{code,detail}],incomplete:[detail]});
  if(output)await mkdir(dirname(resolve(output)),{recursive:true}).then(()=>writeFile(resolve(output),JSON.stringify(failure,null,2)+"\n")).catch(()=>{});
  console.log(JSON.stringify(failure));process.exitCode=1;
});

function stripComments(src, ext) {
  let s = src;
  if (ext === ".html") s = s.replace(/<!--[\s\S]*?-->/g, "");
  s = s.replace(/\/\*[\s\S]*?\*\//g, "");
  s = s.replace(/(^|[^:])\/\/[^\n]*/gm, "$1");
  return s;
}

// Only inspect literal transition lists. Never execute project code during lint.
function directorTypes(src){
  if(!/\btransitions\s*\.\s*director\s*\(/.test(src))return [];
  const result=[],names=new Set(["transitions"]);
  for(const m of src.matchAll(/\btransitions\s*:\s*([\w$]+)/g))names.add(m[1]);
  for(const m of src.matchAll(/["']?([\w$]+)["']?\s*[:=]\s*\[/g)){
    if(!names.has(m[1]))continue;
    let depth=0,type;
    // Ignore brackets in strings and nested targets/options.
    const tokens=/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|[\w$]+|[()[\]{}:]/g;
    tokens.lastIndex=m.index+m[0].length;
    let key=false,value=false,token;
    while((token=tokens.exec(src))){
      const s=token[0];
      if(s==="]"&&!depth)break;
      if("{[(".includes(s)){depth++;continue}
      if("}])".includes(s)){
        if(--depth===0&&s==="}"){result.push(type??"polarityCut");type=undefined}
        continue;
      }
      if(depth!==1)continue;
      const word=s.replace(/^["']|["']$/g,"");
      if(value)type=word;
      value=key&&s===":";
      key=word==="type";
    }
  }
  return result;
}

async function runLint(absDir) {
  const declaredTransitions=[];
  const flags = [];
  const signals = { usesCamera3D: false, usesWorldCamera: false, usesGrabCamera:false, usesStudioTilt:false, usesMechanics: false, usesCraftFx: false, usesCanvasOrSvg: false };

  async function scan(d) {
    const entries = await readdir(d, { withFileTypes: true });
    for (const e of entries) {
      if (e.name.startsWith(".") || e.name === "node_modules" || e.name === "out" || e.name === "captured" || e.name === "vendor" || e.name === "lib") continue;
      const full = join(d, e.name);
      if (e.isDirectory()) { await scan(full); continue; }
      if(!e.isFile())continue;
      const ext = extname(e.name).toLowerCase();
      if (![".html", ".css", ".js", ".mjs"].includes(ext)) continue;
      const base = basename(e.name).toLowerCase();
      if (/^(dir-\d+\.html|review\.html|cmp-[^/]+\.(png|jpg|html))$/.test(base)) continue;
      if (/\.(min|umd|module|bundle)\.m?js$/i.test(base)) continue;

      const raw = await readFile(full, "utf8");
      // Generated review boards can be renamed with --out. A movie may itself use board.html.
      if(ext===".html"&&raw.includes(" · 脚本画布</title>")&&raw.includes("const B={\"title\":")&&raw.includes("B.items.map("))continue;
      // Importing a bundled library alone is not evidence that the scene uses its cameras.
      if(base==="oil-runtime.js"&&raw.startsWith("// Oil Video browser runtime."))continue;
      const src = stripComments(raw, ext);
      if(ext!==".css")declaredTransitions.push(...directorTypes(src));
      const rel = full.slice(absDir.length + 1);

      if (/\bease-in-out\b/i.test(src)) flags.push({ file: rel, rule: "default-ease-in-out" });
      if (/\b(scanline|scan-line|laser-sweep|wipe-line)\b/i.test(src)) flags.push({ file: rel, rule: "ai-scanline-wipe" });
      if (/\b(skeleton-bar|skeleton-line|placeholder-bar)\b/i.test(src)) flags.push({ file: rel, rule: "skeleton-placeholder" });
      if (/\bMath\.random\s*\(/.test(src)) flags.push({ file: rel, rule: "non-deterministic-math-random" });

      const multiGlow = (src.match(/box-shadow\s*:[^;]*(rgba?\([^)]+\)[^;]*){2,}/gi) || []).length;
      if (multiGlow >= 4) flags.push({ file: rel, rule: "heavy-multi-neon-glow", count: multiGlow });

      if (ext === ".html") {
        if (/<(header|nav|footer)\b/i.test(src)) {
          flags.push({ file: rel, rule: "webpage-chrome-tag", hint: "Remove <header>/<nav>/<footer>; films use spatial cinema frames, not webpage bars" });
        }
        if (/class\s*=\s*["'][^"']*(?<![-\w])(navbar|topbar|site-header|page-footer|footer-bar|feature-grid|pricing-card|hero-subtitle)(?![-\w])/i.test(src)) {
          flags.push({ file: rel, rule: "webpage-layout-class", hint: "Replace webpage card/navbar/footer layout with spatial cinema composition" });
        }
      }

      if (/OilKit\.camera\.(?!createWorldCamera|createFollower)|camera\.(applyPose|applyTrack|crashZoom)\s*\(|perspective\s*\(|THREE\.PerspectiveCamera|THREE\.OrthographicCamera/i.test(src)) signals.usesCamera3D = true;
      if (/createWorldCamera|createGrabCamera/i.test(src)) signals.usesWorldCamera = true;
      if (/createGrabCamera\s*\(/i.test(src)) signals.usesGrabCamera=true;
      if (/(?:apply)?studioTilt\s*\(/i.test(src)) signals.usesStudioTilt=true;
      if (/OilKit\.mechanics|mechanics\.js/i.test(src)) signals.usesMechanics = true;
      if (/OilKit\.craft|craft-fx\.js/i.test(src)) signals.usesCraftFx = true;
      if (/<(canvas|svg)\b|\bcreateCanvas\s*\(|\bWebGLRenderer\b|getContext\s*\(\s*['"](2d|webgl)/i.test(src)) signals.usesCanvasOrSvg = true;
    }
  }
  await scan(absDir);
  return { flags, signals, declaredTransitions };
}

if (mode === "lint") {
  const targetDir = pos[0];
  if (!targetDir) {
    console.error("Usage: node kit/oil.mjs audit --lint <project-dir>");
    process.exit(1);
  }
  const { flags: slopFlags, signals } = await runLint(resolve(targetDir));
  const res = { ...classify({issues:slopFlags}), mode: "lint", slopFlags, signals };
  if(cliOpts.out){
    await mkdir(dirname(resolve(cliOpts.out)),{recursive:true});
    await writeFile(resolve(cliOpts.out),JSON.stringify(res,null,2)+"\n");
  }
  console.log(JSON.stringify(res, null, 2));
  process.exit(res.ok ? 0 : 1);
}

if (mode === "dom") {
  const targetDir = pos[0];
  if (!targetDir) {
    console.error("Usage: node kit/oil.mjs audit --dom <project-dir> [--ratio 16:9|9:16|3:4|4:3|4:5|1:1] [--width W --height H] [--samples 16] [--out dom-audit.json]");
    process.exit(1);
  }
  const dom = await runDomCheck(resolve(targetDir), {
    ratio: cliOpts.ratio,fps:cliOpts.fps,dsf:cliOpts.dsf,"global-frame-offset":cliOpts["global-frame-offset"],
    width: cliOpts.width,
    height: cliOpts.height,
    "allow-meta-terms":cliOpts["allow-meta-terms"],
    "allow-viewport-clip":cliOpts["allow-viewport-clip"], ...geometryOptions,
    entry: cliOpts.entry,
    samples: Number(cliOpts.samples),
  });
  await checkDomZoom(dom,resolve(targetDir));
  const report=finishDom(dom);
  if (cliOpts.out) await mkdir(dirname(resolve(cliOpts.out)), {recursive:true});
  if (cliOpts.out) await writeFile(resolve(cliOpts.out), JSON.stringify(report, null, 2) + "\n");
  console.log(JSON.stringify(report, null, 2));
  process.exitCode=report.ok?0:1;
} else {

const [videoPath, projectDir, outJson] = pos;
if (!videoPath || !projectDir) {
  console.error("Usage: node kit/oil.mjs audit <video.mp4> <project-dir> [audit.json]");
  process.exit(1);
}

const absVideo = localAssets.local(dirname(resolve(videoPath)),basename(videoPath));
const absDir = localAssets.local(projectDir,".","dir");
const incomplete=[],integrityIssues=[];
const mediaOnly=!!cliOpts["media-only"],draftMode=!!cliOpts["draft-mode"];
const requested=cliOpts.plan?JSON.parse(cliOpts.plan):{};
const sidecar=existsSync(join(absDir,"out"))?await optionalProjectJson("out/events.json"):null;
const digest=localAssets.hash(absVideo);
const boundMap=sidecar?.timeMap?.sha256===digest?sidecar.timeMap:{};
const context={...boundMap,...requested};
const audioPolicy=cliOpts.vo?"voice":cliOpts.silent||["none","silent"].includes(context.audio)?"none":context.audio==="voice"?"voice":"allow-silence";
if(requested.audio&&!["none","silent","required","voice","allow-silence"].includes(requested.audio))throw Error("Unknown audio policy");

// 1. ffprobe stream check
const probe = JSON.parse(
  execFileSync("ffprobe", ["-v", "error", "-show_format", "-show_streams", "-of", "json", absVideo], { encoding: "utf8" }),
);
const vStream = probe.streams.find((s) => s.codec_type === "video");
const aStream = probe.streams.find((s) => s.codec_type === "audio");
const durationSec = Number(Number(probe.format.duration || 0).toFixed(3));
const fileBytes = Number(probe.format.size || 0) || (await stat(absVideo)).size;
const rawBitrate = Number(probe.format.bit_rate || 0) || (durationSec > 0 ? (fileBytes * 8) / durationSec : 0);
const bitrateMbps = Number((rawBitrate / 1e6).toFixed(2));
const highBitrateAdvisory = bitrateMbps > 4.5
  ? {
      code: "high-bitrate-grain-advisory",
      bitrateMbps,
      thresholdMbps: 4.5,
      hint: "Average bitrate exceeds 4.5 Mbps; check for full-bleed high-frequency random grain canvas layers or consider passing --crf 20.",
    }
  : null;

// 2. Sample 96x54 grayscale at 15fps -> 6x4 block-local MAD + Anti-Slideshow rolling tension check
const W = 96, H = 54, COLS = 6, ROWS = 4;
const BW = W / COLS;
const BH = Math.floor(H / ROWS);
const raw = execFileSync(
  "ffmpeg",
  ["-v", "error", "-i", absVideo, "-vf", `fps=15,scale=${W}:${H},format=gray`, "-f", "rawvideo", "pipe:1"],
  { maxBuffer: 128 * 1024 * 1024 },
);

const project=await optionalProjectJson("project.json");
const overlayRegions=project?.overlayRegions??[];
if(!Array.isArray(overlayRegions)||overlayRegions.some(r=>![r.x,r.y,r.width,r.height].every(Number.isFinite)||r.width<=0||r.height<=0))
  throw Error("Invalid overlayRegions");
const stageW=Number(cliOpts.width??context.stageWidth??project?.width??vStream.width);
const stageH=Number(cliOpts.height??context.stageHeight??project?.height??vStream.height);
const regions=overlayRegions.map(r=>[r.x/stageW,r.y/stageH,r.width/stageW,r.height/stageH]);
const subjectMask=planeMask(160,90,regions,2);
function overlayMask(w,h){
  const mask=new Uint8Array(w*h);
  const sx=w/stageW,sy=h/stageH;
  for(const r of overlayRegions){
    const left=Math.max(0,Math.floor(r.x*sx)),right=Math.min(w,Math.ceil((r.x+r.width)*sx));
    if(right<=left)continue;
    for(let y=Math.max(0,Math.floor(r.y*sy));y<Math.min(h,Math.ceil((r.y+r.height)*sy));y++)
      mask.fill(1,y*w+left,y*w+right);
  }
  return mask;
}
const smallMask=overlayMask(W,H),mask=overlayMask(160,90);
const frameSize = W * H;
const nFrames = Math.floor(raw.length / frameSize);
const globalDiffs = [];
const blockPeaks = [];
const frameMeans = [];
let blackFrames = 0,wideFrames=0;

let hasTimingVo = !!cliOpts.vo;
try { await stat(join(absDir, "timing.json")); hasTimingVo = true; } catch {}
const stillLimitFrames = hasTimingVo ? 42 : 28; // 2.80s for voiceover-led talking-head holds vs 1.86s for pure motion promos

// Average 2x2 luma cells, then distinguish coherent edge motion from random grain.
const coarseW=W/2, coarseN=coarseW*H/2;
function coarseFrame(off){
  const cells=new Float32Array(coarseN);
  for(let i=0,y=0;y<H;y+=2)for(let x=0;x<W;x+=2){
    const p=off+y*W+x;
    cells[i++]=(raw[p]+raw[p+1]+raw[p+W]+raw[p+W+1])/4;
  }
  return cells;
}
function contentMoved(a,b){
  const d=new Float32Array(coarseN);
  let sum=0,abs=0;
  for(let i=0;i<coarseN;i++){sum+=d[i]=a[i]-b[i];abs+=Math.abs(d[i]);}
  if(Math.abs(sum)/coarseN>.85)return true;
  // Neighbouring changes agree in sign along a moving edge. Uncorrelated noise cancels.
  const threshold=Math.max(2,4.5*abs/coarseN);
  let pairs=0,correlation=0;
  for(let i=0;i<coarseN;i++){
    const v=d[i],left=i%coarseW?d[i-1]:0,up=i>=coarseW?d[i-coarseW]:0;
    correlation+=v*(left+up);
    if(Math.abs(v)>threshold&&Math.max(v*left,v*up)>threshold**2&&++pairs>=3)return true;
  }
  return correlation/coarseN>Math.max(1,1.15*(abs/coarseN)**2);
}
let reference=nFrames?coarseFrame(0):null,previous=reference,activeFrames=0;
// Separate perceptual holds from literal freezes. Bound cumulative drift
// against the start of the run so gradual scrolling does not look stationary.
const effectiveStillIntervals=[];
let stillAnchor=reference,stillStart=0;
function finishEffective(end){
  const startSec=stillStart/15,endSec=Math.min(durationSec,end/15);
  if(endSec-startSec>1.5)effectiveStillIntervals.push({
    startSec:+startSec.toFixed(3),endSec:+endSec.toFixed(3),durSec:+(endSec-startSec).toFixed(3)
  });
}
let stillRun = 0;
let maxStillSec = 0;
const stillIntervals = [];
function finishStill(endFrame){
  if(!stillRun)return;
  const start=(endFrame-stillRun)/15,end=Math.min(durationSec,endFrame/15);
  maxStillSec=Math.max(maxStillSec,end-start);
  if(stillRun>=stillLimitFrames)stillIntervals.push({
    startSec:Number(start.toFixed(2)),endSec:Number(end.toFixed(2)),durSec:Number((end-start).toFixed(2))
  });
  stillRun=0;
}

for (let f = 0; f < nFrames; f++) {
  const off = f * frameSize;
  let sum = 0;
  for (let p = 0; p < frameSize; p++) sum += raw[off + p];
  const meanLuma = sum / frameSize;
  frameMeans.push(meanLuma);
  if (meanLuma < 2.0) blackFrames++;

  if (f > 0) {
    const prevOff = (f - 1) * frameSize;
    let dTotal = 0;
    let maxBMad = 0,activeBlocks=0;

    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        let bSum = 0;
        let bCount = 0;
        const y0 = r * BH;
        const y1 = r === ROWS - 1 ? H : y0 + BH;
        const x0 = c * BW;
        const x1 = x0 + BW;
        for (let y = y0; y < y1; y++) {
          const rowOff = y * W;
          for (let x = x0; x < x1; x++) {
            const d = smallMask[rowOff+x]?0:Math.abs(raw[off + rowOff + x] - raw[prevOff + rowOff + x]);
            bSum += d;
            bCount++;
          }
        }
        dTotal += bSum;
        const bMad = bSum / bCount;
        if(bMad>3)activeBlocks++;
        if (bMad > maxBMad) maxBMad = bMad;
      }
    }

    const meanMad = dTotal / frameSize;
    globalDiffs.push(meanMad);
    blockPeaks.push(maxBMad);

    const current=coarseFrame(off);
    let drift=0;
    for(let i=0;i<coarseN;i++)drift+=Math.abs(current[i]-stillAnchor[i]);
    if(meanMad>1.25||maxBMad>9||drift/coarseN>3){
      finishEffective(f);stillAnchor=current;stillStart=f;
    }
    const moving=contentMoved(current,previous);
    previous=current;
    if(moving)activeFrames++;
    if(moving&&activeBlocks>=.6*COLS*ROWS)wideFrames++;
    if (!moving&&!contentMoved(current,reference)) {
      stillRun=stillRun?stillRun+1:2;
    } else {
      finishStill(f);
      reference=current;
    }
  }
}
finishStill(nFrames);
finishEffective(nFrames);
const effectiveStillSec=effectiveStillIntervals.reduce((n,i)=>Math.max(n,i.durSec),0);

// Anti-Slideshow Rolling Window Tension Check
// Pacing is advisory in either mode. Only a failed subject-state contract proves a freeze.
const winFrames = hasTimingVo ? 72 : 48; // 4.8s (VO reading holds) vs 3.2s (pure visual) @ 15fps
const flatPeakThr = hasTimingVo ? 1.0 : 1.75;
const flatLocalThr = hasTimingVo ? 4.5 : 7.5;
const activeDiffLimit = Math.max(0, globalDiffs.length - 33);
const flatWindows = [];
for (let i = 0; i + winFrames <= activeDiffLimit; i += 24) {
  let peak = 0;
  let localPeak = 0;
  for (let j = i; j < i + winFrames; j++) {
    if (globalDiffs[j] > peak) peak = globalDiffs[j];
    if (blockPeaks[j] > localPeak) localPeak = blockPeaks[j];
  }
  if (peak < flatPeakThr && localPeak < flatLocalThr) {
    flatWindows.push({
      startSec: Number((i / 15).toFixed(2)),
      endSec: Number(((i + winFrames) / 15).toFixed(2)),
      peakDiff: Number(peak.toFixed(2)),
      localPeakDiff: Number(localPeak.toFixed(2)),
    });
  }
}

const sortedDiffs = [...globalDiffs].sort((a, b) => a - b);
const medianDiff = sortedDiffs.length ? sortedDiffs[Math.floor(sortedDiffs.length * 0.5)] : 0;
const p95Diff = sortedDiffs.length ? sortedDiffs[Math.floor(sortedDiffs.length * 0.95)] : 0;
const velocityContrast = Number((p95Diff / Math.max(0.25, medianDiff)).toFixed(2));
const meanGlobalDiff = globalDiffs.length ? globalDiffs.reduce((a, b) => a + b, 0) / globalDiffs.length : 0;
const peakGlobalDiff = globalDiffs.length ? Math.max(...globalDiffs) : 0;
const hardCutsDetected = globalDiffs.filter((d) => d > 18).length;
const transitionSeamFrames = globalDiffs.filter((d) => d >= 3.5 && d <= 18).length;
// Advisory-only pacing telemetry: detects consecutive major visual jumps < 0.45s apart (NEVER fails audit; helps image-only reviewers double-check readability)
const majorPeaks = [];
for (let i = 1; i < globalDiffs.length - 1; i++) {
  if (globalDiffs[i] >= 10 && globalDiffs[i] >= globalDiffs[i - 1] && globalDiffs[i] >= globalDiffs[i + 1]) {
    const t = Number(((i + 1) / 15).toFixed(2));
    if (!majorPeaks.length || t - majorPeaks[majorPeaks.length - 1] >= 0.14) majorPeaks.push(t);
  }
}
const shortIntervals = [];
for (let i = 1; i < majorPeaks.length; i++) {
  const gap = Number((majorPeaks[i] - majorPeaks[i - 1]).toFixed(2));
  if (gap < 0.45) shortIntervals.push({ fromSec: majorPeaks[i - 1], toSec: majorPeaks[i], gapSec: gap });
}

// Objective single-frame flash detector (catches accidental 1-frame white/black/gray seam glitches)
const flashFrames = [];
for (let f = 1; f < frameMeans.length - 1; f++) {
  const dPrev = Math.abs(frameMeans[f] - frameMeans[f - 1]);
  const dNext = Math.abs(frameMeans[f + 1] - frameMeans[f]);
  const dSpan = Math.abs(frameMeans[f + 1] - frameMeans[f - 1]);
  if (dPrev >= 38 && dNext >= 38 && dSpan <= 14) {
    flashFrames.push({ sec: Number((f / 15).toFixed(2)), luma: Number(frameMeans[f].toFixed(1)), jump: Number(Math.min(dPrev, dNext).toFixed(1)) });
  }
}

// Advisory monotone-stage telemetry (talking-head mode only):
// Checks BOTH sharp cuts AND smooth 3-second structural morphs so smooth continuous layout changes never trigger false alerts or push models into hard cuts.
const monotoneStageAdvisory = [];
if (hasTimingVo && nFrames >= 150) {
  const spanStep = 45; // 3.0s @ 15fps
  let runStart = 0;
  for (let f = 1; f <= nFrames; f++) {
    let changed = f === nFrames;
    if (!changed && f - 1 < globalDiffs.length && globalDiffs[f - 1] >= 12.0) changed = true;
    if (!changed && f >= spanStep) {
      const offA = (f - spanStep) * frameSize;
      const offB = f * frameSize;
      let sum = 0;
      for (let p = 0; p < frameSize; p++) sum += Math.abs(raw[offB + p] - raw[offA + p]);
      if (sum / frameSize >= 11.0) changed = true;
    }
    if (changed) {
      const spanSec = (f - runStart) / 15;
      if (spanSec >= 10.0) {
        monotoneStageAdvisory.push({ startSec: Number((runStart / 15).toFixed(2)), endSec: Number((f / 15).toFixed(2)), durSec: Number(spanSec.toFixed(2)) });
      }
      runStart = f;
    }
  }
}

// 3. Audio loudness check (direct spawnSync, zero shell quoting hazard, safe on -inf silent audio)
// Supports both BGM/VO loudness targets (-18.5..-13.5 LUFS) AND pure physical foley tracks (groove: none -> peak-safe mastering)
const cuesObj=await optionalProjectJson("cues.json");
const music=cuesObj?.music;
const audioMode=cliOpts.vo?"voiceover":music||(cuesObj?.groove&&cuesObj.groove.preset!=="none")?"music":"foley";
const isFoleyOnly=audioMode==="foley";
let sourceSignal,outputSignal;
let audioMetrics = { present: !!aStream,mode:audioMode };
if (aStream) {
  const loudRun = spawnSync(
    "ffmpeg",
    ["-i", absVideo, "-af", "loudnorm=I=-16:TP=-3.0:LRA=11:print_format=json", "-f", "null", "-"],
    { encoding: "utf8" },
  );
  const loudOut = `${loudRun.stdout || ""}\n${loudRun.stderr || ""}`;
  const m = loudOut.match(/\{[^{}]*"input_i"[^{}]*\}/);
  if (m&&loudRun.status===0) {
    const j = JSON.parse(m[0]);
    const lufs = Number(j.input_i);
    const tp = Number(j.input_tp);
    const finiteTp = Number.isFinite(tp);
    const finiteLufs = Number.isFinite(lufs);
    // Sparse Foley has no loudness floor. Do not ask authors to push up quiet taps.
    const lufsOk = isFoleyOnly
      ? finiteTp && (!finiteLufs || lufs <= -13.5)
      : finiteLufs && lufs >= -18.5 && lufs <= -13.5;
    audioMetrics = {
      present: true,
      mode: audioMode,
      lufs: finiteLufs ? lufs : -99,
      ...peakCheck(j.input_tp),
      lra: Number.isFinite(Number(j.input_lra)) ? Number(j.input_lra) : 0,
      lufsOk,

    };
  }
}

// Stereo mean power vs (L+R)/2 power, sliding by one sample.
if(aStream){
  audioMetrics.monoFoldDropDb=null;
  try{
    const pcm=execFileSync("ffmpeg",["-v","error","-i",absVideo,"-map","0:a:0","-ac","2","-ar","48000","-f","f32le","-"],{maxBuffer:512*1024**2});
    if(audioPolicy==="voice")outputSignal=envelope(new Float32Array(pcm.buffer,pcm.byteOffset,pcm.length/4));
    let stereo=0,mono=0,max=null;
    function add(i,sign){
      const l=pcm.readFloatLE(i*8),r=pcm.readFloatLE(i*8+4);
      stereo+=sign*(l*l+r*r)/2;mono+=sign*(l+r)**2/4;
    }
    for(let i=0;i<pcm.length/8;i++){
      add(i,1);
      if(i>=4800)add(i-4800,-1);
      if(i>=4799&&stereo>4800*1e-8)max=Math.max(max??0,10*Math.log10(stereo/Math.max(mono,stereo*1e-12)));
    }
    if(max!==null)audioMetrics.monoFoldDropDb=Number(max.toFixed(3));
    const mix=cliOpts.mix?localAssets.local(dirname(resolve(cliOpts.mix)),basename(cliOpts.mix)):existsSync(join(absDir,"out"))?localAssets.local(absDir,"out/mix.wav","output"):null;
    const useMix=mix!==null&&existsSync(mix);
    const samples=useMix?execFileSync("ffmpeg",["-v","error","-i",mix,"-ac","2","-ar","48000","-f","f32le","-"],{maxBuffer:512*1024**2}):pcm;
    const count=samples.length/4,tail=Math.min(count,2*3840);
    let all=0,last=0;
    for(let i=0;i<count;i++){
      const power=samples.readFloatLE(i*4)**2;
      all+=power;
      if(i>=count-tail)last+=power;
    }
    const rms=Math.sqrt(last/Math.max(1,tail));
    audioMetrics.endSource=useMix?"mix.wav":"video";
    audioMetrics.endRmsDbfs=20*Math.log10(Math.max(1e-12,rms));
    audioMetrics.endRmsRatio=all?rms/Math.sqrt(all/count):0;
    audioMetrics.abruptEnd=audioMetrics.endRmsDbfs>-22 && audioMetrics.endRmsRatio>.35;
  }catch(err){audioMetrics.monoFoldError=err.message.slice(0,180)}
}

// Inspect the unpadded recording separately from the final soundtrack.
if(cliOpts.vo){
  function levels(file,source=false){
    // Preserve native channel count. Mono-to-stereo rematrixing would
    // attenuate each channel by 3 dB and move borderline speech below the gate.
    const channels=Number(execFileSync("ffprobe",["-v","error","-protocol_whitelist","file","-select_streams","a:0",
      "-show_entries","stream=channels","-of","csv=p=0",file]));
    if(!Number.isInteger(channels)||channels<1)throw Error("Missing audio channels");
    const data=execFileSync("ffmpeg",["-v","error","-protocol_whitelist","file","-i",file,"-map","0:a:0",
      "-ar","48000","-f","f32le","-"],{maxBuffer:512*1024**2});
    const a=new Float32Array(data.buffer,data.byteOffset,data.length/4);
    if(source)sourceSignal=envelope(a,channels);
    let power=0,peak=0;
    for(const x of a){power+=x*x;peak=Math.max(peak,Math.abs(x))}
    const db=x=>20*Math.log10(Math.max(1e-12,x));
    function tail(ms){
      const n=Math.min(a.length,48*channels*ms);
      let sum=0;
      for(let i=a.length-n;i<a.length;i++)sum+=a[i]*a[i];
      return db(Math.sqrt(sum/Math.max(1,n)));
    }
    return {peak:db(peak),avg:db(Math.sqrt(power/Math.max(1,a.length))),tail};
  }
  const src=levels(localAssets.local(dirname(resolve(cliOpts.vo)),basename(cliOpts.vo)),true);
  audioMetrics.voSourceEndRmsDbfs=src.tail(200);
  audioMetrics.voSourceEndRmsRatio=10**((src.tail(200)-src.avg)/20);
  audioMetrics.voSourceAbruptEnd=audioMetrics.endRmsDbfs< -60&&src.tail(150)> -22&&
    src.tail(25)>src.tail(150)-6&&audioMetrics.voSourceEndRmsRatio>.35;
  if(cliOpts.stem)audioMetrics.sfxStemPeakDbfs=levels(localAssets.local(absDir,cliOpts.stem)).peak;
  else if(cuesObj?.events?.length&&existsSync(join(absDir,"out","sfx-stem.wav")))
    audioMetrics.sfxStemPeakDbfs=levels(localAssets.local(absDir,"out/sfx-stem.wav")).peak;
}

// 4. Static lint scan
const { flags: slopFlags, signals, declaredTransitions } = await runLint(absDir);

// 5. Headless Chrome DOM Geometry Check (supports --dom-report reuse or --skip-dom to avoid redundant Chrome launch)
const entryFile = cliOpts.entry || context.entry || "index.html";
const offset=Number(cliOpts["global-frame-offset"]??context.globalFrameStart??0);
const scale=Number(cliOpts.dsf??context.dsf??(draftMode?.5:1));
let domCheck = null;
if (cliOpts["dom-report"]) {
  domCheck = JSON.parse(await readFile(resolve(cliOpts["dom-report"]), "utf8"));
  const cached=domCheck;
  const rate=vStream.avg_frame_rate.split("/").map(Number);
  if(!Array.isArray(cached.issues)||!Array.isArray(cached.blocking)||!Array.isArray(cached.incomplete)||!Array.isArray(cached.notes)||
    !Number.isFinite(cached.fps)||cached.incomplete.length)incomplete.push("incomplete-dom-report");
  const s=cached.settings;
  const staleContext=!s||s.entry!==entryFile||s.offset!==offset||s.dsf!==scale||s.clickTolerance!==6||
    s.samples<Number(cliOpts.samples)||s.width!==cached.width||s.height!==cached.height||s.num/s.den!==cached.fps||
    (!mediaOnly&&((s.allowMeta&&!cliOpts["allow-meta-terms"])||(s.allowGrabOnElement&&!cliOpts["allow-grab-on-element"])||
     (s.allowGrabOverText&&!cliOpts["allow-grab-over-text"])||(s.allowDenseMicroText&&!cliOpts["allow-dense-micro-text"])||
     (s.allowStretch&&!cliOpts["allow-text-aspect-distortion"])||
     context.dependencies?.some(d=>/\.(?:m?js|css|html?)$/i.test(d.name)&&!cached.inputs?.includes(d.name))));
  if(staleContext||cached.ruleVersion!==ruleVersion||!Array.isArray(cached.inputs)||!cached.sampledFrames||
     cached.signature!==inputSignature(absDir,entryFile,cached.inputs,s)||
     !mediaOnly&&(cached.width!==stageW||cached.height!==stageH||Math.abs(cached.fps-rate[0]/rate[1])>1e-4)){
    incomplete.push("stale-dom-report");
    integrityIssues.push({code:"stale-dom-report",detail:"重新运行本次项目的 DOM 核验。"});
  }
} else if (!cliOpts["skip-dom"]&&!mediaOnly) {
  let hasIndex = false;
  try { await stat(join(absDir, entryFile)); hasIndex = true; } catch {}
  if (hasIndex && vStream?.width && vStream?.height) {
    const sampleArg = Number(cliOpts.samples);
    domCheck = await runDomCheck(absDir, {
      width:stageW,height:stageH,dsf:scale,"global-frame-offset":offset,fps:vStream.avg_frame_rate,
      "allow-meta-terms":cliOpts["allow-meta-terms"],
      "allow-viewport-clip":cliOpts["allow-viewport-clip"], ...geometryOptions,
      entry: entryFile,
      samples: Number.isFinite(sampleArg) && sampleArg > 0 ? sampleArg : 16,
    });
  }
}

if(!domCheck&&!mediaOnly)incomplete.push("DOM verification not completed");
if(domCheck){await checkDomZoom(domCheck,absDir);domCheck=finishDom(domCheck)}
// 6. Optional OCR Readability Check (--readability): catches full-window tiny text in screen recordings (macOS Vision)
let readabilityReport = null;
if (cliOpts.readability && vStream?.width && vStream?.height && process.platform === "win32") {
  readabilityReport = { supported:false, reason:(await runVisionOcr([])).reason, unreadableSpans:[] };
} else if (cliOpts.readability && vStream?.width && vStream?.height) {
  const ocrTmp = await mkdtemp(join(tmpdir(), "oil-ocr-"));
  try {
    execFileSync("ffmpeg", ["-y", "-v", "error", "-i", absVideo, "-vf", "fps=1", "-q:v", "3", join(ocrTmp, "s_%04d.jpg")]);
    const files = (await readdir(ocrTmp)).filter((f) => f.endsWith(".jpg")).sort().map((f) => join(ocrTmp, f));
    const ocr = await runVisionOcr(files);
    if (ocr.supported) {
      const minBoxPx = Math.max(18, Math.round(vStream.height * 0.022));
      const focalBoxPx = Math.round(minBoxPx * 1.45);
      const hardBadSecs = [];
      const advisorySecs = [];
      for (let i = 0; i < ocr.results.length; i++) {
        const boxes = ocr.results[i].boxes || [];
        if (boxes.length < 8) continue;
        let totalArea = 0, readableArea = 0, maxBoxH = 0, focalCount = 0;
        for (const b of boxes) {
          const bh = b.h || 0;
          const area = (b.w || 0) * bh;
          totalArea += area;
          if (bh > maxBoxH) maxBoxH = bh;
          if (bh >= minBoxPx) readableArea += area;
          if (bh >= focalBoxPx) focalCount++;
        }
        const ratio = totalArea > 0 ? readableArea / totalArea : 1;
        if (ratio < 0.45) {
          const entry = { sec: i, boxCount: boxes.length, readableRatio: Number(ratio.toFixed(2)), maxBoxPx: Math.round(maxBoxH), focalCount };
          advisorySecs.push(entry);
          // Only hard-flag frames that have NO clear large focal callout (avoids penalizing real embedded web/UI screenshots paired with crisp large foreground focal text)
          if (focalCount === 0 || maxBoxH < focalBoxPx) {
            hardBadSecs.push(entry);
          }
        }
      }
      // Flag 3+ consecutive seconds of genuinely unreadable tiny screen text with no large foreground focus
      const unreadableSpans = [];
      let runStart = null, runPrev = null;
      for (const b of hardBadSecs) {
        if (runStart == null) { runStart = b.sec; runPrev = b.sec; }
        else if (b.sec === runPrev + 1) { runPrev = b.sec; }
        else {
          if (runPrev - runStart + 1 >= 3) unreadableSpans.push({ startSec: runStart, endSec: runPrev + 1, durSec: runPrev - runStart + 1 });
          runStart = b.sec; runPrev = b.sec;
        }
      }
      if (runStart != null && runPrev - runStart + 1 >= 3) {
        unreadableSpans.push({ startSec: runStart, endSec: runPrev + 1, durSec: runPrev - runStart + 1 });
      }
      readabilityReport = {
        supported: true,
        minBoxPx,
        focalBoxPx,
        sampledSeconds: files.length,
        unreadableSpans,
        advisoryFrames: advisorySecs,
      };
    } else {
      readabilityReport = { supported: false, reason: ocr.reason, unreadableSpans: [] };
    }
  } finally {
    await rm(ocrTmp, { recursive: true, force: true });
  }
}

const VALID_DIMS = new Set(["1920x1080", "1440x1080", "1080x1920", "1080x1440", "1080x1350", "1080x1080"]);
// Auto-allow reference video dimensions in replication mode (--ref or <proj>/ref-analysis/ref-analysis.json)
const refCandidates = cliOpts.ref ? [resolve(cliOpts.ref)] : [join(absDir, "ref-analysis", "ref-analysis.json")];
for (const rc of refCandidates) {
  try {
    const rj = JSON.parse(await readFile(rc, "utf8"));
    const rw = Number(rj?.video?.width);
    const rh = Number(rj?.video?.height);
    if (Number.isFinite(rw) && Number.isFinite(rh) && rw > 0 && rh > 0 && rw % 2 === 0 && rh % 2 === 0) {
      VALID_DIMS.add(`${rw}x${rh}`);
    }
  } catch {}
}
const dimKey = `${vStream?.width}x${vStream?.height}`;
const isCustomAllowed = !!cliOpts["allow-custom-dim"] && vStream?.width % 2 === 0 && vStream?.height % 2 === 0;
const warnings = [...(domCheck?.warnings ?? [])];
// Keep review exceptions in the project, with the reason visible in each report.

const declarations={...cuesObj?.auditExemptions,...project?.auditExemptions};
const auditExemptions={};
declarations.allowZoomOscillation??=declarations["excessive-zoom-oscillation"];
for(const key of ["allowLongStill","allowStaticFraming","allowAbruptSnap","allowZoomOscillation"]){
  const entry=declarations[key];
  const reason=typeof entry==="string"?entry:entry===true?declarations[key+"Reason"]??declarations.reason:entry?.reason;
  if(entry?.enabled!==false&&typeof reason==="string"&&reason.trim())auditExemptions[key]=reason.trim();
  else if(entry&&entry.enabled!==false)warnings.push("missing-exemption-reason:"+key);
}
const eventsPath=join(absDir,"out","events.json");
const manifest=existsSync(eventsPath)?await optionalProjectJson("out/events.json"):
  (await optionalProjectJson("events.json"))??{};
// A slow-motion export may have replaced the sidecar after final.mp4 was rendered.
// Its authored events still use source seconds, but its range/slow map belongs to that export only.
const sameOutput=manifest.timeMap?.exportId?
  localAssets.local(dirname(resolve(manifest.timeMap.output)),basename(manifest.timeMap.output),"output")===absVideo&&manifest.timeMap.sha256===digest&&
    (!requested.exportId||requested.exportId===manifest.timeMap.exportId):
  mediaOnly&&!manifest.timeMap?.output;
if((requested.exportId||!mediaOnly&&manifest.timeMap?.exportId)&&(!sameOutput||!manifest.timeMap?.exportId)||
    !mediaOnly&&sameOutput&&manifest.timeMap?.signature&&manifest.timeMap.signature!==inputSignature(absDir,entryFile,manifest.timeMap.dependencies.map(d=>d.name))){
  integrityIssues.push({code:"incomplete-audit",detail:"导出标识或视频摘要与事件记录不一致，请重新生成同版记录。"});
  incomplete.push("unmatched-export");
}
const ledger=sameOutput?manifest:(await optionalProjectJson("events.json"))??{};
const cutSeams=await scanSeams(absVideo,sameOutput&&existsSync(eventsPath)?eventsPath:null);
const {start:mapStart=0,slow=1}=sameOutput?(ledger.timeMap??{}):{};
const events=Array.isArray(ledger)?ledger:ledger.events??[];
const transitions=ledger.transitions??[];
const boundaries=[...events,...transitions,...ledger.scenes??[],...ledger.cuts??[]]
  .flatMap(e=>typeof e==="number"?[e]:[e.tStart,e.tEnd,e.start,e.end,e.time,e.t,e.sec,e.at,e.startSec,e.endSec,e.timeSec,e.cutSec,e.timestamp])
  .filter(Number.isFinite).map(t=>(t-mapStart)*slow);
// Interval eligibility is measured on the authored timeline. Apply padding
// in output seconds after range/slow mapping. Long scenes and subtitles only
// contribute boundaries, never blanket exemptions.
const actionKinds=new Set(["transition","interaction","camera","action","reveal","scroll","drag","zoom","pan","swipe","click","tap","navigation"]);
const actionWindows=[...events.filter(e=>actionKinds.has(e.kind??e.type)),...transitions]
  .filter(e=>Number.isFinite(e.tStart)&&Number.isFinite(e.tEnd)&&e.tEnd>e.tStart&&e.tEnd-e.tStart<=4.5+1e-9)
  .map(e=>[(e.tStart-mapStart)*slow-.12,(e.tEnd-mapStart)*slow+.15]);
const fps=cutSeams.fps;
const [an,ad]=vStream.avg_frame_rate.split("/").map(Number);
const explicitRate=cliOpts.fps?.split("/").map(Number);
const rate=requested.fpsNum/requested.fpsDen||(explicitRate?explicitRate[0]/(explicitRate[1]??1):ledger.timeMap?.fps??fps);
const plan={rate,audio:audioPolicy,width:Number(requested.width??cliOpts.width??vStream.width),height:Number(requested.height??cliOpts.height??vStream.height),
  frames:requested.frames??ledger.timeMap?.frames??(domCheck&&!mediaOnly?Math.round(domCheck.duration*rate):Number(vStream.nb_frames??cutSeams.frameCount))};
if(!Number.isSafeInteger(plan.frames)||plan.frames<=0||!(an/ad>0))incomplete.push("Invalid planned cadence");
const measurements=timing(absVideo,vStream,aStream,plan,fps,cutSeams.frameCount);
integrityIssues.push(...measurements.issues);
if(cliOpts.ratio){
  const [w,h]=cliOpts.ratio.split(":").map(Number);
  if(!["16:9","9:16","3:4","4:3","4:5","1:1"].includes(cliOpts.ratio)||vStream.width*h!==vStream.height*w)
    integrityIssues.push({code:"invalid-dimensions",detail:"Expected aspect ratio "+cliOpts.ratio});
}
if(vStream.color_range!=="tv")integrityIssues.push({code:"color-range",detail:vStream.color_range});
audioMetrics.policy=audioPolicy;
if(audioPolicy==="voice"){
  if(sourceSignal?.silent)integrityIssues.push({code:"silent-voice-source",detail:"VO source decoded to digital silence"});
  if(aStream&&!outputSignal)incomplete.push("voice-decode");
  if(outputSignal?.silent)integrityIssues.push({code:"silent-voice-output",detail:"Required voice output decoded to digital silence"});
  audioMetrics.voiceAlignment=sourceSignal&&!sourceSignal.silent&&outputSignal&&!outputSignal.silent?
    compareVoice(sourceSignal,outputSignal,measurements.tolerance):{status:"unverified"};
  if(audioMetrics.voiceAlignment.status==="shifted")integrityIssues.push({code:"voice-shift",detail:"Envelope offset "+audioMetrics.voiceAlignment.offsetMs+" ms"});
}
if((cliOpts.silent||audioPolicy==="none")&&aStream)integrityIssues.push({code:"unexpected-audio"});
if(aStream&&audioMetrics.truePeakOk==null)incomplete.push("True Peak unavailable");
if(aStream&&audioMetrics.truePeakOk===false)integrityIssues.push({code:"truePeak-too-hot",detail:audioMetrics.truePeak+" dBTP > -1.0 dBTP"});
const contracts=[...(project?.stateChanges??[]),...events.filter(e=>e.attributes?.stateChange&&e.layer!=="subtitle").map(e=>({id:e.subject,...e.attributes.stateChange}))];
for(const c of contracts){
  const probe=domCheck?.stateProbes?.find(p=>p.id===c.id&&p.selector===c.selector);
  if(c.selector&&!probe)throw Error("State selector requires matching DOM probe: "+c.selector);
  if(probe)c.roi=probe.roi;
  else if(c.anchor){
    const [x,y,w,h]=c.roi??[0,0,1,1],[u,v,a,b]=c.anchor;
    c.roi=[x+w*u,y+h*v,w*a,h*b];
  }
  c.exclude=[...(probe?.exclude??[]),...regions];
  c.browserChanged=probe?.changed;
}
const flatCandidates=[];

function awayFromCut(peak){
  const sec=peak.frame/fps;
  return !boundaries.some(t=>Math.abs(t-sec)<=.120000001)&&
    !actionWindows.some(([start,end])=>sec>=start-1e-9&&sec<=end+1e-9);
}
// Original cadence, local luma changes. Evaluate extreme cluster peaks against authored boundaries below.
const motionAdvisory=[],clusters=[],extremePeaks=[];
const severeClusters=new Set();
const flatCuts=[];
const snapFrames=new Set(cutSeams.snaps.map(r=>r.frame));
const snapDeltas=new Map();
// Full-range BT.709 RGB mean absolute difference, evaluated only for
// flat-to-detailed candidates. YUV plane differences alone can overcount.
function rgbChange(a,b){
  let sum=0;
  const clip=v=>Math.max(0,Math.min(255,v));
  for(let i=0;i<14400;i++){
    const j=Math.floor(i/320)*80+((i%160)>>1);
    const u=a[14400+j]-128,v=a[18000+j]-128,U=b[14400+j]-128,V=b[18000+j]-128;
    sum+=Math.abs(clip(a[i]+1.5748*v)-clip(b[i]+1.5748*V))+
      Math.abs(clip(a[i]-.1873*u-.4681*v)-clip(b[i]-.1873*U-.4681*V))+
      Math.abs(clip(a[i]+1.8556*u)-clip(b[i]+1.8556*U));
  }
  return sum/43200;
}
const smoothWindows=[...events.filter(e=>(e.kind??e.type)==="transition"),...transitions]
  .map(e=>({...e,tStart:e.tStart??e.start,tEnd:e.tEnd??e.end}))
  .filter(e=>e.tEnd>e.tStart&&!/hard.?cut/i.test(e.type??""))
  .map(e=>[(e.tStart-mapStart)*slow,(e.tEnd-mapStart)*slow]);
// Test all three planes so an isoluminant color change is still visible.
// The median of a sparse grid tolerates cursors, grain and isolated badges.
// A small yet legible text panel can sit on a 90% uniform backdrop.
// Count strong contours separately from the dominant background share.
function sparseContours(buf){
  let edges=0;
  for(let i=160;i<14400;i++){
    if(Math.abs(buf[i]-buf[i-160])>24||(i%160&&Math.abs(buf[i]-buf[i-1])>24))edges++;
  }
  return edges<=144;
}
function flatShare(buf){
  let same=0;
  const median=(offset,w,h)=>{
    const a=[];
    for(let y=2;y<h;y+=9)for(let x=2;x<w;x+=10)a.push(buf[offset+y*w+x]);
    return a.sort((a,b)=>a-b)[a.length>>1];
  };
  const Y=median(0,160,90),U=median(14400,80,45),V=median(18000,80,45);
  for(let i=0;i<14400;i++){
    const j=Math.floor(i/320)*80+((i%160)>>1);
    if(Math.abs(buf[i]-Y)<=6&&Math.abs(buf[14400+j]-U)<=7&&Math.abs(buf[18000+j]-V)<=7)same++;
  }
  return same/14400;
}
// Require quiet neighbours at the same pixels. Movement elsewhere (including a
// simultaneous caption replacement) cannot create or suppress the candidate.
const elementPops=[];
const mainArea=mask.reduce((n,m)=>n+1-m,0);
let pendingPop=null;
let priorDelta=new Uint8Array(mask.length),currentDelta=new Uint8Array(mask.length);
// A travelling edge changes fresh pixels on every frame. Inspect its neighbourhood
// on both sides of a candidate before calling it an isolated appearance.
function nearbyMotion(deltas,box){
  let n=0;
  for(let y=Math.max(0,box.top-5);y<=Math.min(89,box.bottom+5);y++)
    for(let x=Math.max(0,box.left-8);x<=Math.min(159,box.right+8);x++)
      if(deltas[y*160+x]>=28)n++;
  return n;
}
function inspectPop(a,b,frame){
  let count=0,left=160,right=0,top=90,bottom=0,continued=0;
  const changed=[];
  for(let p=0;p<mask.length;p++){
    if(mask[p])continue;
    const x=p%160,y=(p/160)|0,c=(y>>1)*80+(x>>1);
    const delta=Math.max(Math.abs(a[p]-b[p]),Math.abs(a[14400+c]-b[14400+c]),Math.abs(a[18000+c]-b[18000+c]));
    if(delta>=48){
      count++;
      if(priorDelta[p]<12){
        changed.push(p);
        left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);
      }
    }
    currentDelta[p]=delta;
  }
  if(pendingPop){
    for(const p of pendingPop.changed)if(currentDelta[p]>=12)continued++;
    if(continued<pendingPop.changed.length*.15&&nearbyMotion(currentDelta,pendingPop.box)<pendingPop.changed.length*.35)
      elementPops.push(pendingPop.hit);
    pendingPop=null;
  }
  const ratio=changed.length/mainArea,sec=frame/fps;
  if(ratio>=.014&&ratio<=.155&&changed.length>=count*.8&&!smoothWindows.some(([a,b])=>sec>=a&&sec<=b)){
    const sx=vStream.width/160,sy=vStream.height/90;
    const box={left,right,top,bottom};
    if(nearbyMotion(priorDelta,box)<changed.length*.35)
      pendingPop={changed,box,hit:{frame,sec,ratio,x:left*sx,y:top*sy,width:(right-left+1)*sx,height:(bottom-top+1)*sy}};
  }
  [priorDelta,currentDelta]=[currentDelta,priorDelta];
}
const motionRatio=globalDiffs.length?activeFrames/globalDiffs.length:0;
let filteredMicro=0;
try {
  const {spawn}=await import("./run.cjs");
  const proc=spawn("ffmpeg",["-v","error","-xerror","-i",absVideo,"-map","0:v:0","-vf","scale=160:90:out_range=full,format=yuvj420p","-fps_mode","passthrough","-f","rawvideo","pipe:1"],{stdio:["ignore","pipe","ignore"]});
  const done=new Promise(resolve=>{proc.once("error",()=>resolve(-1));proc.once("close",resolve);});
  let prev,prevYuv,pendingLumaStep=0,frame=0,tail=Buffer.alloc(0);
  const holds=new Uint32Array(144);
  for await(const chunk of proc.stdout){
    const data=Buffer.concat([tail,chunk]);
    let offset=0;
    const pixels=160*90,frameBytes=pixels*3/2;
    for(;offset+frameBytes<=data.length;offset+=frameBytes,frame++){
      const now=data.subarray(offset,offset+pixels);
      const sec=frame/fps;
      const yuv=data.subarray(offset,offset+frameBytes);
      if(flatCandidate(yuv)||subjectMask&&flatCandidate(yuv,subjectMask))flatCandidates.push(frame);
      let flatCut=false;
      if(prevYuv){
        inspectPop(yuv,prevYuv,frame);
        // A fast fade can span just two samples at draft cadence. Exclude
        // a continuing same-direction exposure ramp, never a one-frame flash.
        if(flatCuts.at(-1)?.frame===frame-1&&Math.abs(pendingLumaStep)>=20){
          let nextStep=0;
          for(let i=0;i<pixels;i++)nextStep+=now[i]-prev[i];
          if(nextStep/pixels/pendingLumaStep>=.4)flatCuts.pop();
        }
        let delta=0;
        for(let i=0;i<frameBytes;i++)delta+=Math.abs(yuv[i]-prevYuv[i])*(i<pixels?1:4);
        delta/=pixels;
        if(delta>=28&&flatShare(prevYuv)>=.90&&sparseContours(prevYuv)&&flatShare(yuv)<.90&&
           (delta=rgbChange(yuv,prevYuv))>=28&&
           !smoothWindows.some(([a,b])=>sec>=a&&sec<=b)){
          pendingLumaStep=0;
          for(let i=0;i<pixels;i++)pendingLumaStep+=(now[i]-prev[i])/pixels;
          flatCut=true;
          flatCuts.push({frame,sec,cutDiff:+delta.toFixed(2),reason:"flat-to-ui"});
        }
      }
      if(prev){
        let best=null,held=null,extreme=null,changed=0;
        const nearSnap=snapFrames.has(frame)||snapFrames.has(frame-1)||snapFrames.has(frame+1);
        let peakDelta=0;
        for(let i=0;i<(nearSnap||cliOpts["include-bottom"]?144:112);i++){
          const x=i%16*10,y=Math.floor(i/16)*10;
          let delta=0;
          for(let row=y;row<y+10;row++) for(let p=row*160+x;p<row*160+x+10;p++) if(!mask[p])delta+=Math.abs(now[p]-prev[p]);
          if(nearSnap)peakDelta=Math.max(peakDelta,delta);
          if(i>=112&&!cliOpts["include-bottom"])continue;
          if(delta>1200) changed++;
          if(holds[i]>=3&&delta>1200){
            const point={frame,sec:+sec.toFixed(4),heldFrames:holds[i],delta,x:Math.round(x*vStream.width/160),y:Math.round(y*vStream.height/90)};
            if(delta>(best?.delta??0))best=point;
            // A larger 3-frame movement must not mask an actual held block.
            if(holds[i]>=4&&delta>(held?.delta??0))held=point;
          }
          if(holds[i]>=8&&delta>19000&&delta>(extreme?.delta??0))
            extreme={frame,sec:+sec.toFixed(5),heldFrames:holds[i],delta,x:Math.round(x*vStream.width/160),y:Math.round(y*vStream.height/90)};
          holds[i]=delta<80?holds[i]+1:0;
        }
        if(nearSnap)snapDeltas.set(frame,peakDelta);
        if(extreme&&changed<60)extremePeaks.push({...extreme,changed});
        if(best && changed<60){
          if(best.delta<2200){ filteredMicro++; }
          else {
            const severe=held&&held.delta>=3200&&(changed>=2||held.delta>=4200);
            if(severe)best=held;
            best.changed=changed;
            const kind="hold-jump", last=clusters.findLast(c=>best.sec-c.end<=.45 &&
              Math.abs(best.x-c.peak.x)<=vStream.width*.22 && Math.abs(best.y-c.peak.y)<=vStream.height*.25);
            if(last){
              last.end=best.sec; last.count++;
              if(best.delta>last.peak.delta) last.peak=best;
            } else clusters.push({kind,start:best.sec,end:best.sec,count:1,peak:best});
            // A stronger declared impact must not hide another jump in the same cluster.
            // Keep 3-frame / 2200 draft diagnostics visible at sparse cadence.
            if(!flatCut&&(severe||draftMode)&&awayFromCut(best))severeClusters.add(last??clusters.at(-1));
          }
        }
      }
      prevYuv=yuv;
      prev=now;
    }
    tail=data.subarray(offset);
  }
  if(await done!==0||tail.length||frame!==cutSeams.frameCount)throw Error("frame decode failed or truncated frame");
} catch(err){incomplete.push(err.message);integrityIssues.push({code:"decode-failed",detail:err.message});}
const spans=frameIntervals(project,fps,cutSeams.frameCount,draftMode);
const native=await confirmFrames({file:absVideo,w:vStream.width,h:vStream.height,fps,count:cutSeams.frameCount,flat:flatCandidates,
  orphans:cutSeams.orphanGlitches,...spans,contracts,regions});
native.unsampled=spans.missed;
const {blankFrames}=native;
if(native.issues.some(i=>i.code==="incomplete-audit"))incomplete.push("state-change-verification");
integrityIssues.push(...native.issues);
const candidates=clusters.map(c=>c.peak).sort((a,b)=>b.delta-a.delta).slice(0,12).sort((a,b)=>a.frame-b.frame);
motionAdvisory.push(...candidates);
const advisories = [...(domCheck?.advisories ?? [])];
if(spans.missed.length)advisories.push("frame-unsampled: 本轮未采到声明区间，需在正式帧率复核。");
if(audioMetrics.voiceAlignment?.status==="unverified")advisories.push("voice-unverified: 缺少唯一的口播包络锚点，请回听。");
const severeHoldJumpCount=severeClusters.size;
const extremeHoldJumps=extremePeaks.filter(p=>awayFromCut(p)&&!flatCuts.some(c=>c.frame===p.frame));
if(severeHoldJumpCount&&!cliOpts["allow-hold-jump"])(draftMode?advisories:warnings).push("severe-hold-jump:"+severeHoldJumpCount);
if(draftMode)advisories.push("draft-mode:草稿仅供参考");
if(blankFrames.length)warnings.push("blank-transition-frame:"+blankFrames.length);
if(!contracts.length)advisories.push("freeze-unverified:"+(effectiveStillSec>1?"有一段几乎没动，":"")+"没法自动判断是停下来给人看，还是卡住了");
const knownTransitions=new Set(["slidePush","coupledPush","whipPan","focalRelay","portalPush","matchMorph","irisReveal","polarityCut","hardCut","cut","fade","crossfade","dissolve"]);
function eventType(e){
  return e.transition?.type??e.transitionType??e.attributes?.transition?.type??e.attributes?.transitionType??
    e.attributes?.type??e.transition??e.type??e.kind;
}
const recorded=events.filter(e=>e.kind==="transition"||e.type==="transition"||knownTransitions.has(eventType(e)));
const slidePushStats=[declaredTransitions,transitions.map(eventType),recorded.map(eventType),(ledger.cuts??[]).map(eventType)]
  .map(list=>({count:list.filter(t=>t==="slidePush").length,total:list.length}));
const excessive=slidePushStats.find(s=>s.count>=3&&s.count*2>s.total);
if(excessive&&!cliOpts["allow-slide-push"])warnings.push("excessive-slide-push:"+excessive.count+"/"+excessive.total);
for(const hit of flatCuts){
  const summary=cutSeams.transitionSummary;
  const existing=summary.nakedHardCuts.find(c=>c.frame===hit.frame);
  if(existing){Object.assign(existing,{reason:hit.reason,rgbMeanDiff:hit.cutDiff});continue}
  const row=cutSeams.cuts.find(c=>c.frame===hit.frame&&c.transition);
  if(!row)summary.totalSceneCuts++;
  else{
    if(row.transition.animatedOrContinuous)summary.animatedCount--;
    Object.assign(row.transition,{animatedOrContinuous:false,nakedHardCut:true});
  }
  summary.nakedHardCuts.push(hit);
  summary.nakedHardCutCount++;
  summary.nakedHardCutRatio=summary.nakedHardCutCount/summary.totalSceneCuts;
}
if(flatCuts.length&&!cliOpts["allow-hard-cut"])warnings.push("naked-hard-cut:flat-to-ui@"+flatCuts.map(c=>c.frame).join(","));
if(flatCuts.length)cutSeams.transitionSummary.nakedHardCuts.sort((a,b)=>a.frame-b.frame);
const {totalSceneCuts, nakedHardCutCount, nakedHardCutRatio} = cutSeams.transitionSummary;
if (!cliOpts["allow-hard-cut"] && totalSceneCuts >= 4 && nakedHardCutRatio > 0.45) {
  warnings.push(`excessive-naked-hard-cuts:${nakedHardCutCount}/${totalSceneCuts}`);
}
for(const r of native.orphanGlitches)warnings.push("orphan-frame-glitch@"+r.frame/fps+"s frame "+r.frame);
for(const r of cutSeams.snaps)advisories.push(r.code+"@"+r.sec+"s frame "+r.frame);
if (!VALID_DIMS.has(dimKey) && !isCustomAllowed) advisories.push(`non-standard-resolution:${dimKey}`);
if (vStream?.color_space !== "bt709") warnings.push(`color-space:${vStream?.color_space}`);
if (vStream?.color_transfer !== "bt709") warnings.push(`color-transfer:${vStream?.color_transfer}`);
if (vStream?.color_primaries !== "bt709") warnings.push(`color-primaries:${vStream?.color_primaries}`);
if (blackFrames > 1) warnings.push(`black-frames:${blackFrames}`);
if (flashFrames.length > 0) warnings.push(`flash-frames:${flashFrames.length}`);
if(!hasTimingVo){
  const holds=effectiveStillIntervals.filter(i=>i.endSec<durationSec-.15||i.startSec===0&&i.durSec>3);
  if(holds.length)advisories.push("effective-still:"+holds.length);
}
if (stillIntervals.length > 0) advisories.push(`dead-freeze-over-${hasTimingVo ? "2.80s" : "1.86s"}:${stillIntervals.length}`);
if (flatWindows.length > 0) {
  if (hasTimingVo) advisories.push(`flat-slideshow-window-advisory:${flatWindows.length}`);
  else advisories.push(`flat-slideshow-window:${flatWindows.length}`);
}
if (highBitrateAdvisory) advisories.push(`high-bitrate-grain-advisory:${bitrateMbps}Mbps`);
if (domCheck?.notes?.some((n) => n.code === "ppt-skeleton-advisory")) {
  advisories.push("ppt-skeleton-advisory");
}
if (domCheck?.notes?.some((n) => n.code === "tacky-pill-cloud")) {
  const dense=domCheck.notes.some(n=>n.code==="tacky-pill-cloud"&&n.matching>=14);
  (dense?warnings:advisories).push("tacky-pill-cloud");
}
if (domCheck?.notes?.some((n) => n.code === "dashed-placeholder-box")) {
  advisories.push("dashed-placeholder-box");
}
// Only attach the local mixer ledger for a project that requests music.
async function optionalProjectJson(name){
  const file=localAssets.local(absDir,name,'output');
  return readFile(file,'utf8').then(JSON.parse).catch(err=>{
    if(err.code==='ENOENT')return null;
    throw err;
  });
}
if(music&&music.mode!=='excerpt'&&existsSync(join(absDir,'out'))){
  const used=await optionalProjectJson('out/audio-used.json');
  if(used?.generator==='oil-audio-kit'&&used.musicCoverage){
    audioMetrics.musicCoverage=used.musicCoverage;
    audioMetrics.duckingStats=used.duckingStats;
    const missed=used.musicCoverage.outOfRangeDrops;
    if(missed?.length)warnings.push(`music-drops-out-of-range:${missed.length}`);
  }
}
if(audioMetrics.monoFoldDropDb>4)warnings.push("mono-phase-collapse:"+audioMetrics.monoFoldDropDb+"dB");
if(audioMetrics.voSourceAbruptEnd)advisories.push("vo-source-abrupt-end: 配音原声末尾仍有高能量，混音尾部已补静音，请复听是否截断半个字。");
// Groups are levelled against what plays around them, so a peak threshold says nothing about them.
const autoLevelled=cuesObj?.events?.some(e=>e?.type==="group");
if(!cliOpts.vo&&!autoLevelled&&audioMetrics.sfxStemPeakDbfs< -22&&!cliOpts["allow-quiet-foley"])
  warnings.push("low-foley-level:sfx-stem "+audioMetrics.sfxStemPeakDbfs.toFixed(2)+"dBFS");
if(audioMetrics.abruptEnd&&!cliOpts["allow-abrupt-end"])warnings.push("abrupt-audio-end:"+audioMetrics.endRmsDbfs.toFixed(2)+"dBFS");
const zoomAnalysis=inspectZoom(domCheck?.zoomTrace?.length?domCheck.zoomTrace:project?.zoomTrace??[]);
if(zoomAnalysis.at!=null&&!auditExemptions.allowZoomOscillation)warnings.push("excessive-zoom-oscillation");
const activeUi=domCheck?.framingAdvisory?.uiChangeRatio>=.5&&effectiveStillSec<3&&effectiveStillIntervals.filter(i=>i.durSec>2).length<5;
const stillSec=domCheck?.framingAdvisory?.longestStaticFramingSec;
// A local animation on a large canvas is not proof that framing changed.
const wideMotionRatio=wideFrames/Math.max(1,globalDiffs.length);
const movingMediaStage=domCheck?.framingAdvisory?.mediaStageRatio>=.35&&motionRatio>=.35&&
  (stillSec<=10.5||signals.usesWorldCamera||signals.usesCamera3D||wideMotionRatio>=.20);
const abruptSnaps=cutSeams.snaps.flatMap(({frame,sec})=>{
  const delta=snapDeltas.get(frame)??0;
  const neighbor=Math.max(snapDeltas.get(frame-1)??0,snapDeltas.get(frame+1)??0);
  if(delta<8500||neighbor>=delta*.25||smoothWindows.some(([a,b])=>sec>=a&&sec<=b))return [];
  return [{frame,sec,delta,neighbor}];
});
if(!draftMode){
  const longThreshold=hasTimingVo?3.5:2;
  const maxStillLimit=hasTimingVo?5.0:3.0;
  const maxLongCount=hasTimingVo?12:5;
  const longCount=effectiveStillIntervals.filter(i=>i.durSec>longThreshold).length;
  if((effectiveStillSec>=maxStillLimit||longCount>=maxLongCount)&&!auditExemptions.allowLongStill)
    warnings.push("long-still-hold:"+effectiveStillSec+"s/"+longCount);
  else if(hasTimingVo&&effectiveStillSec>=3.5)
    advisories.push("vo-reading-hold:"+effectiveStillSec+"s");
  if(!activeUi&&durationSec>=25&&stillSec>=30&&!auditExemptions.allowStaticFraming)
    warnings.push("static-framing-lock:"+stillSec+"s");
  // Existing snap and held-block diagnostics already reject the same event.
  const newPops=elementPops.filter(p=>overlayRegions.length||
    !abruptSnaps.some(s=>s.frame===p.frame)&&!clusters.some(c=>c.peak.frame===p.frame&&c.peak.delta>=3200));
  if(newPops.length&&!auditExemptions.allowAbruptSnap)warnings.push("abrupt-element-pop:"+newPops.length);
  if(abruptSnaps.length&&!auditExemptions.allowAbruptSnap)
    warnings.push("abrupt-ui-snap:"+abruptSnaps.length);
}
if(domCheck?.issues?.some(i=>i.code==="nested-h-clip"))warnings.push("nested-h-clip");
if(!activeUi&&!hasTimingVo&&!auditExemptions.allowStaticFraming&&!cliOpts["allow-static-camera"]&&!cliOpts["allow-static-framing"]&&stillSec>8.5&&!movingMediaStage)
  warnings.push("static-framing-excess:"+stillSec+"s");
for(const code of geometryFlags)if(domCheck?.issues?.some(i=>i.code===code))warnings.push(code);
if(domCheck?.issues?.some(i=>i.code==="viewport-text-clip"))warnings.push("viewport-text-clip");
if(domCheck?.issues?.some(i=>i.code==="meta-label-leak"))warnings.push("meta-label-leak");
if (!audioMetrics.present) {if(audioPolicy!=="none"||requested.audio==="required")warnings.push("missing-audio")}
else {
  if(audioMetrics.mode==="foley"&&!autoLevelled&&audioMetrics.truePeak!=null&&audioMetrics.truePeak< -13&&!cliOpts["allow-quiet-foley"])
    warnings.push("low-foley-level:"+audioMetrics.truePeak+"dBTP");
  if (!audioMetrics.lufsOk) advisories.push(`lufs-out-of-range:${audioMetrics.lufs}`);
  if (audioMetrics.truePeakOk===false) warnings.push(`truePeak-too-hot:${audioMetrics.truePeak}`);
}
if (slopFlags.length > 0) advisories.push(`slop-source-flags:${slopFlags.length}`);
if (domCheck && !domCheck.ok && (domCheck.issues.length || !domCheck.warnings?.length)) warnings.push(`dom-geometry-issues:${domCheck.issues.length}`);
if (readabilityReport?.unreadableSpans?.length > 0) warnings.push(`tiny-unreadable-text-spans:${readabilityReport.unreadableSpans.length}`);

const evidence={"long-still-hold":effectiveStillIntervals[0],"abrupt-ui-snap":abruptSnaps[0],"abrupt-element-pop":elementPops[0],
  "severe-hold-jump":candidates[0],"excessive-zoom-oscillation":{t:zoomAnalysis.at},"naked-hard-cut":flatCuts[0],
  "excessive-naked-hard-cuts":cutSeams.transitionSummary.nakedHardCuts[0]};
const findings={issues:[...integrityIssues,...(domCheck?.issues??[]),...slopFlags,...candidates.map(c=>({...c,code:"hold-jump",detail:"局部停留后跳变"})),
  ...cutSeams.snaps,...(domCheck?.notes??[])],warnings,advisories,incomplete,fps,evidence};
const data = {
  ruleVersion,mode:mediaOnly?"media-only":draftMode?"draft":"full",measurements,native,sha256:digest,exportId:ledger.timeMap?.exportId,
  video: {
    width: vStream?.width,
    height: vStream?.height,
    fps: vStream?.r_frame_rate,
    durationSec,
    bitrateMbps,
    colorSpace: vStream?.color_space,
    colorTransfer: vStream?.color_transfer,
    colorPrimaries: vStream?.color_primaries,
    ...(highBitrateAdvisory ? { highBitrateAdvisory } : {}),
    blackFrames,blankFrames,motionRatio,
    flashFrames,
    maxStillSec: Number(maxStillSec.toFixed(2)),
    stillIntervals,effectiveStillSec,effectiveStillIntervals,
    flatWindows,
    rhythm: {
      meanFrameDiff: Number(meanGlobalDiff.toFixed(2)),
      medianFrameDiff: Number(medianDiff.toFixed(2)),
      p95FrameDiff: Number(p95Diff.toFixed(2)),
      peakFrameDiff: Number(peakGlobalDiff.toFixed(2)),
      velocityContrast,
      hardCutsDetected,
      transitionSeamFrames,
      shortIntervalsAdvisory: shortIntervals,
      ...(hasTimingVo ? { voiceoverMode: true, monotoneStageAdvisory } : {}),
    },
  },
  cutSeams,auditExemptions,
  craftSignals: signals,
  transitionTypes:[...new Set([...recorded,...transitions,...ledger.cuts??[]].map(eventType).filter(t=>typeof t==="string"))],
  audio: audioMetrics,
  slopFlags,
  imageSharpness: domCheck?.imageSharpness ?? null,
  framingAdvisory: domCheck?.framingAdvisory ?? null,
  domGeometry: domCheck ? {
    ok: domCheck.ok,
    sampledFrames: domCheck.sampledFrames,canvasSamples:domCheck.canvasSamples,
    metaTermsAllowed:domCheck.metaTermsAllowed,
    issues: domCheck.issues,
    notes: domCheck.notes,
    summaryByCode: domCheck.summaryByCode,
  } : null,
  ...(readabilityReport ? { readability: readabilityReport } : {}),
  motionAdvisory, coverage:domCheck?.coverage, motionAnalysis:{draftMode,overlayRegions,zoomAnalysis,activeUi,elementPops,abruptSnaps,clusters,severeHoldJumpCount,extremeHoldJumps,motionRatio,wideMotionRatio,movingMediaStage,candidates,filteredMicro,ignoredBottom:cliOpts["include-bottom"]?0:2/9}, advisories,
  warnings,
};

const finalOutJson = cliOpts.out || outJson;
if (finalOutJson) await mkdir(dirname(resolve(finalOutJson)), {recursive:true});
if(cliOpts.style){
  localAssets.local(absDir,"out","mkdir");
  const driftPath=localAssets.local(absDir,"out/drift-report.json","output");
  const res=spawnSync(process.execPath,[fileURLToPath(new URL("./style-spec.mjs",import.meta.url)),
    "drift-check",absDir,"--style",resolve(cliOpts.style),"--current-audit","--video",absVideo],
    {encoding:"utf8",input:JSON.stringify({...data,...classify(findings)}),maxBuffer:32e6});
  if(res.status!==0)throw Error("Style evidence failed: "+res.stderr);
  const drift=JSON.parse(res.stdout);
  data.styleAdherence=drift.styleAdherence;
  if(drift.styleAdherence.status==="deviated")advisories.push("style-drift");
  if(["missing","stale"].includes(drift.styleMotion))advisories.push("style-motion-"+drift.styleMotion);
  if(drift.forbiddenTransitions.length&&!cliOpts["allow-style-drift"]){
    warnings.push("style-forbidden-transition");
  }
  await writeFile(driftPath,JSON.stringify(drift,null,2)+"\n");
}
const report={...data,...classify(findings)};
if (finalOutJson) await writeFile(resolve(finalOutJson), JSON.stringify(report, null, 2) + "\n");
console.log(JSON.stringify(report, null, 2));
// Large frame reports can exceed the pipe buffer. Let stdout drain before exit.
process.exitCode=report.ok ? 0 : 1;

}
