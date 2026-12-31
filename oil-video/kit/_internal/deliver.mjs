#!/usr/bin/env node
// Oil Video 2.6 — Unified Delivery Orchestrator (`deliver.mjs`)
// Eliminates redundant Chrome launches and redundant video decodes by chaining:
//   --draft-check (fast ~10s): lint -> dom-check -> dom-render --draft -> pacing pre-check
//   full deliver:              lint -> audio-kit + dom-check -> dom-render --export -> grid/look/audit -> build-review
// Usage:
//   node kit/oil.mjs export <project-dir> [--draft-check] [--ratio 16:9|9:16|3:4|4:3|4:5|1:1] [--width W --height H --fps 60 --crf 17]
//                    [--title "..."] [--vo voice.wav] [--duck-db -13] [--workers 4] [--png-pipe] [--entry index.html]
import {workerCount} from "./render-jobs.mjs";
import {transaction} from "./transaction.mjs";
import {checkLanes,parallel} from "./check-pool.mjs";
import {coverage} from "./assets.mjs";
import {durationPlan,sourceEnvelope} from "./integrity.mjs";
import {basename} from "node:path";
import {classify} from "./policy.mjs";
import {exemptionRows,coverageLine} from "./qa-scope.mjs";
import {writeFileSync,lstatSync} from "node:fs";
import localAssets from "./local-assets.cjs";
import { cutSheet } from "./cmp.mjs";
import {followMoves} from "./style-motion.mjs";
import {execFile,MIN,HOUR} from "./run.cjs";
import { createHash } from "node:crypto";
import { mkdir, stat, readFile, writeFile, rename, rm } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import kitManifest from "./manifest.cjs";
import { parseArgs } from "node:util";

const kitDir = dirname(fileURLToPath(import.meta.url));
const publicCli = join(kitDir,"..","oil.mjs");

const rawArgs = process.argv.slice(2);
const normArgs = [];
for (let i = 0; i < rawArgs.length; i++) {
  if (rawArgs[i] === "--duck-db" && i + 1 < rawArgs.length && /^-\d/.test(rawArgs[i + 1])) {
    normArgs.push(`--duck-db=${rawArgs[++i]}`);
  } else {
    normArgs.push(rawArgs[i]);
  }
}

const { values: opts, positionals: [dir] } = parseArgs({
  args: normArgs,
  allowPositionals: true,
  options: {
    fast:{type:"boolean"},
    help: { type: "boolean", short: "h" },
    "draft-check": { type: "boolean" },
    style:{type:"string"},
    "range-frames":{type:"string"}, "global-frame-offset":{type:"string"},
    range:{type:"string"},
    ratio: { type: "string" },
    width: { type: "string" },
    height: { type: "string" },
    fps: { type: "string" },
    crf: { type: "string" },
    entry: { type: "string", default: "index.html" },
    title: { type: "string", default: "Oil Video 审阅页" },
    vo: { type: "string" },premix:{type:"string"},
    "duck-db": { type: "string" },
    workers: { type: "string" },jobs:{type:"string"},
    dsf: { type: "string" },
    "jpeg-pipe": { type: "boolean" },
    "png-pipe": { type: "boolean" },
    "offline-flat": { type: "boolean" },
    fresh: { type: "boolean" },
    "allow-abrupt-end": { type:"boolean" },
    "allow-static-camera": {type:"boolean"},
    "allow-grab-on-element": {type:"boolean"},
    "allow-cursor-teleport": {type:"boolean"},
    "allow-style-drift": {type:"boolean"},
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
    "allow-hard-cut": { type: "boolean" },
    "allow-custom-dim": { type: "boolean" },
    readability: { type: "boolean" },
    out: { type: "string" },
  },
});

opts.workers=workerCount(opts);
if (opts.help) {
  const usage=(
    "Usage: node kit/oil.mjs export <project-dir> [options]\n\n" +
    "Options:\n" +
    "  Full and --fast write out/cut-seams.jpg and its review.html inspection section.\n" +
    "  Nonempty cues.events also writes out/sfx-stem.wav (cached with mix.wav)\n" +
    "  --draft-check      Half-size draft at project frame rate, with lint, DOM and pacing checks\n" +
    "  --range-frames start:end [--global-frame-offset n]   Integer frame excerpt\n" +
    "  --range a..b       Render a 60fps excerpt to out/range.mp4\n" +
    "  --ratio <r>        16:9 | 9:16 | 3:4 | 4:3 | 4:5 | 1:1\n" +
    "  --width/--height   Custom even pixel dimensions\n" +
    "  --fps <n>          Output frame rate (default: 60)\n" +
    "  --crf <n>          libx264 CRF quality (default: 17; suggest 20 for grainy canvas)\n" +
    "  --entry <file>     Entry HTML (default: index.html)\n" +
    "  --title <text>     Review page title\n" +
    "  --premix <audio>   Explicit external premix, without VO or cues\n"+
    "  --vo <voice.wav>   Voiceover track (enables ducking & VO pacing mode in audit)\n" +
    "  --duck-db <n>      Voiceover ducking dB (overrides music.duckDb, default: -9)\n" +
    "  --jobs <n>         Maximum parallel browsers (alias --workers)\n" +
    "  --dsf <1|2>        Chromium scale (default 1 export, 0.5 draft), preserves output size\n" +
    "  --jpeg-pipe        Faster JPEG frames, pale tints may shift by 2/255\n" +
    "  --png-pipe         Force browser screenshots (delivery is lossless PNG either way)\n" +
    "  --offline-flat     Uncap refresh for synchronous HTML/SVG exports. Stop on ineligible frames\n" +
    "  --readability      Run OCR readability check during audit\n" +
    "  --allow-grab-on-element  Suppress grab placement advice\n" +
    "  --allow-style-drift  Waive forbidden transitions but retain the drift report\n" +
    "  --allow-grab-over-text  Allow an intentional grab hotspot on text\n" +
    "  --allow-static-camera | --allow-dense-micro-text | --allow-quiet-foley  Permit intentional exceptions\n" +
    "  --allow-abrupt-end | --allow-static-framing | --allow-meta-terms  Permit intentional exceptions\n" +
    "  --allow-text-aspect-distortion  Suppress distortion advice. Global overrides never waive hard errors.\n" +
    "  --allow-slide-push | --allow-hold-jump  Suppress selected advice\n" +
    "  --allow-hard-cut       Permit intentional hard cuts, including flat-to-UI jumps\n" +
    "  --allow-custom-dim Allow custom even dimensions\n" +
    "  --out <path>       Output MP4 path\n" +
    "  --style <dir>      Record resolved style and check forbidden transitions\n" +
    "  --fast             Full 60fps delivery with timing preflight and no dense opening strip\n" +
    "  -h, --help         Show this help"
  );
  console.log(JSON.stringify({mode:"help",timingsMs:{},usage}));
  process.exit(0);
}

if (opts.dsf !== undefined && !["1", "2"].includes(opts.dsf)) throw Error("Expected --dsf 1 or 2");
if (opts["jpeg-pipe"] && opts["png-pipe"]) throw Error("Choose one frame pipe");
if (opts["offline-flat"] && (opts["draft-check"] || opts["jpeg-pipe"])) throw Error("--offline-flat requires a full-quality PNG export");
if (!dir) {
  console.error("Usage: node kit/oil.mjs export <project-dir> [--draft-check] [--ratio 16:9|9:16|3:4|4:3|4:5|1:1] [--title '...'] [--vo voice.wav] [--crf 17] [--workers 4]");
  process.exit(1);
}

const projDir = resolve(dir);
localAssets.local(projDir,".","dir");
const excerpt=opts.range??opts["range-frames"];
const formal=!opts["draft-check"]&&!excerpt;
const frameArgs=["range-frames","global-frame-offset"].flatMap(k=>opts[k]!=null?["--"+k,opts[k]]:[]);
const outDir = join(projDir, "out");
const tx=transaction();
const dest=resolve(opts.out||join(outDir,excerpt?"range.mp4":opts["draft-check"]?"draft.mp4":"final.mp4"));
let assetCoverage;
try{
  if(formal)for(const file of ["out/final.mp4","review.html","CREDITS.md"]){
    if(file.startsWith("out/")&&!await exists(outDir))continue;
    if(await exists(localAssets.local(projDir,file,"output")))throw Error("已有交付物 "+file);
  }
  if(!/\.mp4$/i.test(dest))throw Error("Expected an MP4 video destination");
  if((formal||opts.out&&basename(dest)!==(excerpt?"range.mp4":"draft.mp4"))&&await exists(dest))throw Error("已有交付物 "+dest);
  if(!formal&&basename(dest).toLowerCase()==="final.mp4")throw Error("已有交付物路径保留给正式版 final.mp4");
  if(opts.premix&&(opts.vo||await exists(join(projDir,"cues.json"))))throw Error("Use --premix without --vo or cues.json");
  assetCoverage=coverage(localAssets.local(projDir,".","dir"),opts);
}catch(error){
  const stage=error.message.startsWith("已有交付物")?"version":"assets";
  console.log(JSON.stringify({...classify({issues:[{code:"missing-input",detail:error.message}]}),stage,error:error.message}));
  process.exit(1);
}
localAssets.local(projDir,"out","mkdir");
localAssets.local(dirname(dest),".","mkdir");
const t0 = performance.now();

const mode=opts.fast?"fast":excerpt?"range":opts["draft-check"]?"draft-check":"full";
const timingsMs={};
let stage="setup", audioStatus="silent";
const exceptions=["allow-style-drift","allow-grab-on-element","allow-cursor-teleport","allow-grab-over-text","allow-static-camera","allow-dense-micro-text","allow-quiet-foley","allow-text-collision","allow-text-aspect-distortion","allow-inner-text-clip","allow-blank-frame","allow-viewport-clip","allow-slide-push","allow-hold-jump","allow-hard-cut","allow-meta-terms","allow-static-framing","allow-abrupt-end"]
  .filter(key=>opts[key]).map(key=>"--"+key);
function writeCard(ok,report={},warnings=[]){
  const video=report.video??{},audio=report.audio??{},sharp=report.imageSharpness;
  const dom=report.domGeometry??(report.issues?report:null);
  const meta=dom?.issues?.filter(i=>i.code==="meta-label-leak").length;
  const seams=report.cutSeams?.transitionSummary;
  const num=x=>Number.isFinite(x)?Number(x.toFixed(2)):"—";
  const advice={
    "mono-phase-collapse":"检查反相轨并收窄侧声道",
    "abrupt-audio-end":"撤掉 fadeOut 0 或在乐句尾收束",
    "tacky-pill-cloud":"减少同款胶囊，改用分组标题",
    "grab-on-element":"在空白区起抓，窗口标题栏用 bindWindowDrag",
    "cursor-teleport":"插入连续航点，让光标自己走过去",
    "style-forbidden-transition":"查看 drift-report.json 并更换禁用转场",
    "grab-over-text":"把抓手移到文字之外，或启用 avoidCollision",
    "micro-text-crowding":"删减同屏小字或分步展示",
    "low-foley-level":"核对触点真峰，重新混音并试听",
    "nested-h-clip":"将按钮和短文字移回所在栏的左右边界内",
    "long-still-hold":"检查有效静止时间窗，补充有意义的动作",
    "static-framing-lock":"检查长时间固定的镜头构图",
    "abrupt-ui-snap":"检查弹窗和列表切换的单帧跳变",
    "static-framing-excess":"检查长时间停留时是否有真实内容变化",
    "canvas-audit-coverage-insufficient":"为画布语义对象登记可核验的边界",
    "abrupt-element-pop":"逐帧检查主体局部突变和叠加层范围",
    "grab-hand-dropout":"检查主动拖动期的抓手可见性和世界锚点",
    "excessive-zoom-oscillation":"移除重复推拉，保留有明确用途的特写",
    "text-collision":"检查投影后重叠的两处文字",
    "text-aspect-distortion":"让文字层保持等比缩放",
    "inner-text-clip":"扩展裁切盒或标记有意揭示",
    "blank-transition-frame":"逐帧核对画面中断和转场交接",
    "viewport-text-clip":"停下时还被切着的字，挪到画面里或整个挪出去；移动途中经过边缘不用改",
    "excessive-slide-push":"横推的方向和远近跟着内容变，别次次一样；一张画布上拖过去的不算",
    "severe-hold-jump":"逐帧检查静止后突跳的位置与时间",
    "meta-label-leak":"删除画面中的技法名或调试坐标",
    "missing-audio":"补齐 cues.json 或预混音轨",
    "excessive-naked-hard-cuts":"在剪点补动作衔接",
    "image-upscaled":"换用更高分辨率的源图",
    "blur-over-readable-ui":"将模糊限制在背景层",
    "dom-geometry-issues":"按 dom-audit.json 的时间码修复文字或布局",
    "black-frames":"检查转场遮罩和空帧",
    "flash-frames":"降低闪白强度或延长过渡"
  };
  const times=Object.entries(timingsMs);
  const declared=exemptionRows(projDir,opts["allow-custom-dim"]?[...exceptions,"--allow-custom-dim"]:exceptions,report);
  const rows=[
    "# "+(ok?"PASS":"FAIL")+" · "+mode+" · "+Math.round(performance.now()-t0)+" ms",
    "", "| "+(times.map(([k])=>k).join(" | ")||stage)+" |",
    "| "+(times.map(()=>"---:").join(" | ")||"---:")+" |",
    "| "+(times.map(([,v])=>v).join(" | ")||"—")+" |","",
    "- 画面 "+(video.width??report.width??"—")+" × "+(video.height??report.height??"—")+" · "+(video.fps??"—")+" FPS · "+num(video.durationSec??report.duration)+" s",
    "- 清晰度 · 放大图 "+num(sharp?.upscaled?.length)+" · 文字模糊 "+num(sharp?.blurOverReadableUi?.length),
    "- 裸硬切 "+num(seams?.nakedHardCutCount)+" / "+num(seams?.totalSceneCuts),
    "- 最长静置 "+num(report.framingAdvisory?.longestStaticFramingSec)+" s",
    "- 响度 "+num(audio.lufs)+" LUFS · 真峰 "+num(audio.truePeak)+" dBTP · 单声道折叠 "+num(audio.monoFoldDropDb)+" dB",
    "- 尾音 80 ms · "+num(audio.endRmsDbfs)+" dBFS · "+(audio.abruptEnd==null?"未测":audio.abruptEnd?"疑似硬截":"已收束"),
    "- 元信息 · "+(dom?.metaTermsAllowed?"已豁免":meta==null?"未测":meta+" 处"),
    coverageLine(report,{draft:opts["draft-check"]||report.motionAnalysis?.draftMode,style:opts.style}),
    ...(declared.length ? declared.map(line=>"- 豁免项 · "+line) : ["- 豁免项 无"]),""
  ];
  for(const [title,items] of [["阻断",report.blocking],["建议 · 无需改动即可导出",report.advisory]]){
    rows.push("## "+title);
    for(const item of items??[])rows.push("- 帧 "+item.frame+" · "+item.location+" · "+item.code+" · "+item.reason+" · "+(item.fix??advice[item.code]));
    if(!items?.length)rows.push("- 无");
  }
  if(report.incomplete?.length)rows.push("## 未完成",...report.incomplete.map(x=>"- "+x));
  if(!ok&&!report.blocking?.length)rows.push("- 检查 "+stage+" 阶段错误并重试。");
  rows.push("只有“阻断”要改。建议看一眼就行，改不改由你定，不用写理由。");
  const card=rows.join("\n")+"\n";
  writeFileSync(localAssets.local(projDir,"out/qa-summary.md","output"),card);
  if (!declared.length && report.video) {
    // Preserve the first completed audit before any subsequent exemption or rerun.
    const baseline=opts["draft-check"]?"draft-audit":"audit";
    try {
      writeFileSync(localAssets.local(projDir,"out/"+baseline+".unexempted.json","output"),
        JSON.stringify(report,null,2)+"\n",{flag:"wx"});
    } catch (e) { if(e.code!=="EEXIST")throw e }
  }
}
function failure(stage,err){
  const detail=String(err.stderr||err.stdout||err.message||err);
  const match=detail.match(/renderAt t=([0-9.e+-]+)/);
  let report={};
  try { report=JSON.parse(err.stdout); } catch { /* text-only child failure */ }
  const issue=report.blocking?.[0]??report.issues?.find(x=>x.severity==="error") ?? report.issues?.[0]
    ?? report.slopFlags?.find(x=>x.rule==="non-deterministic-math-random");
  const firstTime=match?Number(match[1]):issue?.t??null;
  const quote=s=>"'"+s.replaceAll("'","'\\''")+"'";
  const retry=firstTime!=null ? [publicCli,"render",projDir,...dimArgs,"--still",String(firstTime)] :
    [publicCli,"export",...rawArgs];
  if(!report.blocking?.length)report=classify({issues:[{code:"incomplete-audit",detail:detail.slice(-400)}],incomplete:[stage]});
  try{
    writeCard(false,report,report.warnings??[]);
  }catch(cardError){console.error("QA card:",cardError.message)}
  console.error(JSON.stringify({ok:false,blocking:report.blocking,advisory:report.advisory,incomplete:report.incomplete,mode,stage,timingsMs,audioStatus,firstTime,issue,error:detail.slice(0,4000),retry:"node "+retry.map(quote).join(" ")}));
  process.exit(1);
}
process.on("uncaughtException",err=>failure(stage,err));

async function exists(p) {
  try { await stat(p); return true; } catch { return false; }
}

// Rendering takes as long as the page needs and watches itself. Everything else has an hour.
// A picture made for checking never holds back a film that is already exported.
const RENDERS=["export","draft-export"],skipped=[];
const skip=(what,err)=>skipped.push(what+"没有做出来，不影响成片。"+String(err.code==="ETIMEDOUT"?err.message:err.stderr||err.message||err).trim().slice(-240));
async function runStep(label, script, args, allowFail = false) {
  if(typeof allowFail!=="string")stage=label;
  const s0 = performance.now();
  try {
    const { stdout } = await execFile("node", [join(kitDir, script), ...args], { maxBuffer: 32 * 1024 * 1024, timeout: typeof allowFail==="string"?10*MIN:RENDERS.includes(label)?24*HOUR:HOUR });
    timingsMs[label]=Math.round(performance.now()-s0);
    return { label, ok: true, ms: Math.round(performance.now() - s0), stdout: stdout.trim() };
  } catch (err) {
    timingsMs[label]=Math.round(performance.now()-s0);
    if (typeof allowFail==="string") { skip(allowFail,err); return { label, ok: false, ms: timingsMs[label] }; }
    if (allowFail && err.stdout?.trim()) {
      return { label, ok: false, ms: Math.round(performance.now() - s0), stdout: (err.stdout || "").trim(), stderr: (err.stderr || "").trim() };
    }
    failure(label,err);
  }
}

// Doubtful moments with pictures. A failed look never holds up a delivery.
async function lookAt(video,name){
  const s0=performance.now(),dir=join(outDir,"look-"+name);
  try{
    const args=[video,...(opts.fast?[]:[projDir]),"--json","--name",name+".mp4","--out",dir];
    if(opts.entry)args.push("--entry",opts.entry);
    const {stdout}=await execFile("node",[join(kitDir,"look.mjs"),...args],{maxBuffer:64*1024*1024,timeout:240000});
    const {lines}=JSON.parse(stdout);
    return {report:join(dir,"look.md"),moments:lines};
  }catch(e){return {error:"看片没有完成，不影响交付。可单独运行 node kit/oil.mjs look。"+String(e.stderr||e.message).trim().slice(-160)}}
  finally{timingsMs.look=Math.round(performance.now()-s0)}
}

const dimArgs = [];
if (opts.ratio) dimArgs.push("--ratio", opts.ratio);
if (opts.width) dimArgs.push("--width", opts.width);
if (opts.height) dimArgs.push("--height", opts.height);
if (opts.entry && opts.entry !== "index.html") dimArgs.push("--entry", opts.entry);

// 1. Static lint
const lintRes = await runStep("lint", "audit.mjs", ["--lint", projDir]);

// 2. Audio synth (if cues.json exists) + 3. DOM geometry pre-check in parallel!
const cuesPath = join(projDir, "cues.json");
let mixPath = opts.premix?resolve(opts.premix):join(outDir,"mix.wav");
const domAuditPath = join(outDir, "dom-audit.json");
const hasCues = await exists(cuesPath);
if(hasCues&&!opts.premix){stage="cues";const note=followMoves(projDir,dimArgs);if(note)console.error(note)}

if(excerpt && opts["draft-check"]) throw Error("Choose either --range or --draft-check");
if(opts.fast&&(excerpt||opts["draft-check"]||opts.fps&&Number(opts.fps)!==60))throw Error("--fast requires full 60fps export");
const draft=!!opts["draft-check"],rate=opts.fps??"60";
const checkArgs=[...dimArgs,...frameArgs,"--fps",rate,...(opts.dsf?["--dsf",opts.dsf]:[])];
const smoke=await runStep(opts.fast?"duration":"smoke","dom-render.mjs",[projDir,...checkArgs,"--smoke",...(draft?["--draft"]:[]),...(opts.range?["--range",opts.range]:[])]);
const probe=JSON.parse(smoke.stdout);
stage="audio";
const signal=opts.vo||opts.premix?sourceEnvelope(resolve(opts.vo??opts.premix)):null;
if(opts.vo&&signal.silent)throw Error("silent-voice-source: VO decoded to digital silence");
const cues=hasCues?kitManifest.json(cuesPath):{};
const authored=kitManifest.json(join(projDir,"events.json"));
const plan=excerpt?null:durationPlan(probe,cues,signal?.duration,authored?.timeMap?.end??authored?.duration);
stage="style";
const activeStyle=opts.style?kitManifest.resolve({styles:[kitManifest.load(opts.style)]}):null;
const runtimePath=join(outDir,"events.json");
const previousStamp=activeStyle?await stat(runtimePath,{bigint:true}).then(s=>s.mtimeNs,()=>null):null;
async function recordStyle(){
  if(!activeStyle)return;
  const stamp=await stat(runtimePath,{bigint:true}).then(s=>s.mtimeNs,()=>null);
  const runtime=stamp!==null&&stamp!==previousStamp?kitManifest.json(runtimePath)?.effectiveStyle:null;
  const ledger={...activeStyle};
  if(runtime&&typeof runtime==="object"&&!Array.isArray(runtime)&&Object.keys(runtime).length){
    ledger.runtimeEffectiveStyle=runtime;
    ledger.effectiveStyle={...activeStyle.effectiveStyle,...runtime};
  }
  kitManifest.save(join(outDir,"effective-style.json"),ledger);
}
const cachePath=join(outDir,".audio-cache.json");
const voDuration=opts.vo?signal.duration:null;
const pending=[];
let stemTmp;
function finish(video){
  const ledger=kitManifest.json(runtimePath);
  ledger.timeMap.output=dest;
  const next=tx.temp(runtimePath);
  kitManifest.save(next,ledger);
  for(const [tmp,path] of pending)tx.publish(tmp,path);
  tx.publish(next,runtimePath);
  tx.publish(video,dest);
}
function validateRender(result,video){
  const ledger=kitManifest.json(runtimePath);
  if(!ledger?.timeMap?.exportId||ledger.timeMap.exportId!==result.exportId)throw Error("missing exportId");
  if(plan){
    const actual=durationPlan({...probe,duration:ledger.timeMap.end,events:ledger.events},cues,signal?.duration);
    if(plan.frames!==result.frames||actual.frames!==plan.frames||plan.fpsNum!==result.fpsNum||plan.fpsDen!==result.fpsDen||ledger.timeMap.end!==plan.duration)throw Error("Picture plan changed after preflight");
    plan.eventEnd=actual.eventEnd;
  }
  stage="assets";
  const verified=coverage(localAssets.local(projDir,".","dir"),{...opts,dependencies:result.dependencies});
  if(JSON.stringify(verified.used.slice(0,assetCoverage.used.length))!==JSON.stringify(assetCoverage.used))throw Error("Source changed after preflight");
  assetCoverage=verified;
  result.audio=opts.vo?"voice":audioStatus==="silent"?"none":"allow-silence";
  result.out=video;result.hasAudio=audioStatus!=="silent";result.sha256=localAssets.hash(video);
  Object.assign(ledger.timeMap,{sha256:result.sha256,output:video,audio:result.audio,plan,assetCoverage});
  const next=tx.temp(runtimePath);kitManifest.save(next,ledger);tx.publish(next,runtimePath);
}
function receipt(){
  const {exportId,sha256}=kitManifest.json(runtimePath).timeMap;
  return {exportId,sha256,plan,assetCoverage,assets:assetCoverage.status==="verified"?"已核对清单与渲染所用本地媒体":"无清单，外部素材授权未核验："+assetCoverage.uncovered.join(", ")};
}

async function prepareAudio(){
  stage="audio";
  if(opts.premix){audioStatus="premix";return}
  for(const name of [".audio-cache.json","mix.wav","sfx-stem.wav","audio-used.json"])localAssets.local(outDir,name,"output");
  const cached=await readFile(cachePath,"utf8").then(JSON.parse).catch(()=>null);
  const mix=await stat(mixPath).catch(()=>null);
  const stemPath=join(outDir,"sfx-stem.wav");
  const stem=await stat(stemPath).catch(()=>null);
  if(mix&&(cached?.generator!=="oil-video-8.0.1"||cached.sha256!==localAssets.hash(mixPath)))
    throw Error("Unknown out/mix.wav. Preserve it or pass --premix explicitly");
  if(stem&&cached?.stem?.sha256!==localAssets.hash(stemPath))throw Error("Unknown out/sfx-stem.wav");
  if(!hasCues&&!opts.vo)return;
  const spec=hasCues?await readFile(cuesPath,"utf8"):JSON.stringify({duration:JSON.parse(smoke.stdout).duration,groove:{preset:"none"},events:[]});
  const pageGroups=(probe.events??[]).filter(e=>e.attributes?.soundGroup),tone=activeStyle?.values.audio?.groupTone;
  const vo=opts.vo?resolve(opts.vo):null;
  const voice=vo?await stat(vo):null;
  const signature=createHash("sha256").update(JSON.stringify([spec,vo,voDuration,voice?.size,voice?.mtimeMs,vo&&localAssets.hash(vo),opts["duck-db"],(await stat(join(kitDir,"audio-kit.mjs") )).mtimeMs,...(activeStyle?[activeStyle.cacheKey]:[]),...(pageGroups.length?[pageGroups]:[])])).digest("hex");
  const needsStem=hasCues && !!JSON.parse(spec).events?.length;
  const stemMatches=needsStem ? stem && cached?.stem?.size===stem.size && cached.stem.mtimeMs===stem.mtimeMs : !cached?.stem;
  const cues=JSON.parse(spec);
  const imported=cues.music||cues.events?.some(e=>e?.sample);
  if(!imported && stemMatches && mix && cached?.signature===signature && mix.size===cached.size && mix.mtimeMs===cached.mtimeMs){
    audioStatus="cached"; return;
  }
  const input=hasCues?cuesPath:tx.temp(join(outDir,".vo-cues.json"));
  if(!hasCues) await writeFile(input,spec);
  const tmp=tx.temp(mixPath);
  if(needsStem)stemTmp=tx.temp(stemPath);
  tx.protect(join(outDir,"audio-used.json"));
  const args=[input,tmp];
  if(needsStem)args.push("--sfx-stem",stemTmp);
  if(vo) args.push("--vo",vo);
  if(voDuration)args.push("--min-duration",String(voDuration));
  if(opts["duck-db"]) args.push("--duck-db="+opts["duck-db"]);
  if(pageGroups.length){
    const ledger=tx.temp(join(outDir,".sound-groups.json"));
    await writeFile(ledger,JSON.stringify(pageGroups));
    args.push("--events",ledger);
  }
  if(tone)args.push("--tone",tone);
  // Preview and delivery use the same frame clock.
  if(opts.fps)args.push("--fps",String(probe.fpsNum/probe.fpsDen));
  await runStep("audio","audio-kit.mjs",args);
  pending.push([tmp,mixPath]);mixPath=tmp;
  if(needsStem)pending.push([stemTmp,stemPath]);
  else if(stem&&cached?.stem){tx.protect(stemPath);await rm(stemPath)}
  const saved=needsStem?await stat(stemTmp):null;
  const {size,mtimeMs}=await stat(mixPath);
  const cacheTmp=tx.temp(cachePath);
  await writeFile(cacheTmp,JSON.stringify({generator:"oil-video-8.0.1",sha256:localAssets.hash(tmp),signature,size,mtimeMs,
    stem:saved&&{sha256:localAssets.hash(stemTmp),size:saved.size,mtimeMs:saved.mtimeMs}}));
  pending.push([cacheTmp,cachePath]);
  audioStatus="fresh";
}
await prepareAudio();
const preResults=excerpt?[]:[await runStep("dom-check","audit.mjs",["--dom",projDir,...checkArgs,...(draft&&!opts.dsf?["--dsf","0.5"]:[]),...exceptions,"--out",domAuditPath])];
const audioArgs=audioStatus==="silent"?["--silent"]:["--mix",mixPath,...(stemTmp?["--stem",stemTmp]:[])];
tx.protect(runtimePath);
if (opts["draft-check"]) {
  const preDom=preResults[0];
  const draftVideo=tx.temp(dest);
  const draftRenderArgs = [projDir, "--draft", "--fps",opts.fps??"60", ...dimArgs,...frameArgs,...(opts.fresh?["--fresh"]:[]), "--out", draftVideo];
  if (opts.dsf) draftRenderArgs.push("--dsf", opts.dsf);
  if (opts.workers) draftRenderArgs.push("--workers", opts.workers);
  if (audioStatus!=="silent") draftRenderArgs.push("--audio", mixPath);
  const draftRender = await runStep("draft-export", "dom-render.mjs", draftRenderArgs);
  const rendered=JSON.parse(draftRender.stdout);
  validateRender(rendered,draftVideo);
  await recordStyle();

  const draftAuditPath = join(outDir, "draft-audit.json");
  const stageSize=JSON.parse(preDom.stdout);
  const draftAuditArgs = [draftVideo, projDir,draftAuditPath,"--width",String(stageSize.width),"--height",String(stageSize.height), "--dom-report", domAuditPath, "--allow-custom-dim", "--draft-mode"];
  draftAuditArgs.push(...exceptions,"--plan",JSON.stringify(rendered),...audioArgs);
  if(opts.style)draftAuditArgs.push("--style",resolve(opts.style));
  if (opts.vo) draftAuditArgs.push("--vo", resolve(opts.vo));
  if (opts.entry && opts.entry !== "index.html") draftAuditArgs.push("--entry", opts.entry);
  const [draftAuditRes,look] = await parallel([()=>runStep("draft-audit", "audit.mjs", draftAuditArgs, true),()=>lookAt(draftVideo,"draft")],await checkLanes());
  const draftAudit = draftAuditRes.stdout ? JSON.parse(draftAuditRes.stdout) : { ok: false };
  const pacingWarnings=(draftAudit.warnings||[]).filter(w=>!(audioStatus==="silent" && w==="missing-audio"));
  const summary = {
    ...receipt(),
    segments:rendered.segments,
    ok:draftAudit.ok,blocking:draftAudit.blocking,advisory:draftAudit.advisory,incomplete:draftAudit.incomplete, audioStatus, audio:draftAudit.audio, motionAdvisory:draftAudit.motionAdvisory,
    mode: "draft-check",look,overlayRegions:draftAudit.motionAnalysis?.overlayRegions??[],auditExemptions:draftAudit.auditExemptions,
    elapsedSec: Number(((performance.now() - t0) / 1000).toFixed(2)),
    outputs: {
      draftVideo:dest,
      domAudit: domAuditPath,
      draftAudit: draftAuditPath,
      drift: opts.style?join(outDir,"drift-report.json"):undefined,
    },
    timingsMs: {
      ...timingsMs, lint: lintRes.ms,
      domCheck: preDom.ms,
      draftExport: draftRender.ms,
      draftAudit: draftAuditRes.ms,
    },
    advisories: draftAudit.advisories || [],
    warnings: pacingWarnings,
    allWarnings: draftAudit.warnings || [],
  };
  if(!summary.ok) Object.assign(summary,{stage:"draft-audit",firstTime:null,retry:["node",publicCli,"audit",...draftAuditArgs]});
  writeCard(summary.ok,draftAudit,pacingWarnings);
  if(summary.ok){finish(draftVideo);tx.commit()}
  console.log(JSON.stringify(summary, null, 2));
  await new Promise(resolve=>process.stdout.write("",resolve));process.exit(summary.ok?0:1);
}

// 4. Parallel 60fps video export
const finalVideo=tx.temp(dest);
// Mux reviewed full exports by frame count. AAC -shortest during parallel
// concat can discard tail frames even when the mix and picture durations agree.
const separateMix = formal && audioStatus!=="silent";
const silentVideo=separateMix?tx.temp(join(outDir,".picture.mp4")):finalVideo;
const renderArgs = [projDir, "--export", ...dimArgs, "--out", silentVideo];
if (opts.fps) renderArgs.push("--fps", opts.fps);
if (opts.crf) renderArgs.push("--crf", opts.crf);
if (opts.workers) renderArgs.push("--workers", opts.workers);
if (opts.dsf) renderArgs.push("--dsf", opts.dsf);
if (opts["jpeg-pipe"]) renderArgs.push("--jpeg-pipe");
if (opts["png-pipe"]) renderArgs.push("--png-pipe");
if (opts["offline-flat"]) renderArgs.push("--offline-flat");
// A single stretch is never cached, so there is nothing to redraw afresh.
if (opts.fresh&&!opts.range) renderArgs.push("--fresh");
renderArgs.push(...frameArgs);
if(opts.range) renderArgs.push("--range",opts.range);
if (!separateMix&&audioStatus!=="silent") renderArgs.push("--audio", mixPath);
const renderRes = await runStep("export", "dom-render.mjs", renderArgs);
if(separateMix){
  stage=voDuration?"vo-mux":"audio-mux";
  try{
    const {frames,fpsNum,fpsDen}=JSON.parse(renderRes.stdout);
    const count=frames,video=["-c:v","copy"];
    const samples=Math.ceil(48000*count*fpsDen/fpsNum);
    await execFile("ffmpeg",["-y","-v","error","-i",silentVideo,"-i",mixPath,"-map","0:v:0","-map","1:a:0",...video,
      "-af","aresample=48000,apad,atrim=end_sample="+samples,"-c:a","aac","-b:a","160k","-movflags","+faststart",finalVideo]);
    const {stdout}=await execFile("ffprobe",["-v","error","-select_streams","v:0","-show_entries","stream=nb_frames","-of","csv=p=0",finalVideo]);
    if(Number(stdout)!==count)throw Error((voDuration?"VO":"Audio")+" alignment expected "+count+" frames, got "+stdout.trim());
  }finally{await rm(silentVideo,{force:true})}
}
const planned=JSON.parse(renderRes.stdout);
validateRender(planned,finalVideo);
await recordStyle();

if(excerpt) {
  const warnings=[];
  if(opts.style){
    const drift=await runStep("style-drift","style-spec.mjs",["drift-check",projDir,"--video",finalVideo,"--style",resolve(opts.style),"--out",join(outDir,"drift-report.json")]);
    if(JSON.parse(drift.stdout).forbiddenTransitions.length&&!opts["allow-style-drift"])warnings.push("style-forbidden-transition");
  }
  finish(finalVideo);tx.commit();
  console.log(JSON.stringify({...classify({warnings}),warnings,mode,audioStatus,timingsMs,outputs:{video:dest},render:{...planned,out:dest}}));
  process.exit(0);
}
// 5. The audit reuses dom-audit.json. As soon as it knows the cuts,
// their contact sheet can run independently of the remaining checks.
const gridPath = join(outDir, "grid.jpg");
const auditPath = join(outDir, "audit.json");
const auditArgs = [finalVideo, projDir, auditPath, "--dom-report", domAuditPath];
auditArgs.push(...exceptions,"--plan",JSON.stringify(planned),...audioArgs);
if(opts.style)auditArgs.push("--style",resolve(opts.style));
if (opts.vo) auditArgs.push("--vo", resolve(opts.vo));
if (opts.width||opts.height||opts["allow-custom-dim"]) auditArgs.push("--allow-custom-dim");
if (opts.readability) auditArgs.push("--readability");
if (opts.entry && opts.entry !== "index.html") auditArgs.push("--entry", opts.entry);

const seamsPath=join(outDir,"cut-seams.jpg");
let seamsOk=true;
const [auditJson, look, gridRes] = await parallel([
  async()=>{
    const audit=JSON.parse((await runStep("audit", "audit.mjs", auditArgs, true)).stdout);
    const start=performance.now();
    try{await cutSheet(finalVideo,seamsPath,audit.cutSeams)}catch(err){seamsOk=false;skip("切点检视图",err)}
    timingsMs.cutSeams=Math.round(performance.now()-start);
    return audit;
  },
  ()=>lookAt(finalVideo,"final"),
  ()=>runStep("grid", "cmp.mjs", ["grid", finalVideo, "--out", gridPath],"总览图"),
],await checkLanes());

// 6. Build interactive review page
if(!auditJson.ok){
  writeCard(false,auditJson,auditJson.warnings);
  console.log(JSON.stringify({...auditJson,...receipt(),stage:"audit",mode,audioStatus,timingsMs}));
  process.exitCode=1;
}else{
finish(finalVideo);
const reviewPath = join(projDir, "review.html");
tx.protect(reviewPath);
const reviewArgs = [projDir, "--title", opts.title, "--video", dest, "--look", join(outDir,"look-final"), "--out", reviewPath];
if (await exists(join(outDir, "slow-hero.mp4"))) reviewArgs.push("--slow", join(outDir, "slow-hero.mp4"));
if (await exists(join(outDir, "cmp-directions.png"))) reviewArgs.push("--cmp", join(outDir, "cmp-directions.png"));
const reviewRes = await runStep("review", "build-review.mjs", reviewArgs,"审片页");


const summary = {
  ...receipt(),
  segments:planned.segments,
  ok:auditJson.ok,blocking:auditJson.blocking,advisory:auditJson.advisory,incomplete:auditJson.incomplete, mode,look,audioStatus,overlayRegions:auditJson.motionAnalysis?.overlayRegions??[],auditExemptions:auditJson.auditExemptions,audio:auditJson.audio,motionAdvisory:auditJson.motionAdvisory,
  elapsedSec: Number(((performance.now() - t0) / 1000).toFixed(2)),
  outputs: {
    video: dest,
    grid: gridRes.ok?gridPath:undefined,
    cutSeams: seamsOk?seamsPath:undefined,
    audit: auditPath,
    drift: opts.style?join(outDir,"drift-report.json"):undefined,
    review: reviewRes.ok?reviewPath:undefined,
  },
  timingsMs: {
    lint: lintRes.ms,
    ...timingsMs,
    export: renderRes.ms,
    grid: gridRes.ms,
    review: reviewRes.ms,
  },
  advisories: auditJson.advisories || [],
  warnings: [...(auditJson.warnings || []),...skipped],
};
if(!summary.ok) Object.assign(summary,{stage:"audit",firstTime:null,retry:["node",publicCli,"audit",...auditArgs]});
writeCard(summary.ok,auditJson,summary.warnings);
console.log(JSON.stringify(summary, null, 2));
tx.commit();
}
