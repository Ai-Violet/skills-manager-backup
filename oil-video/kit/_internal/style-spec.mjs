#!/usr/bin/env node
import {classify} from "./policy.mjs";
import {sourceEnvelope,ruleVersion} from "./integrity.mjs";
import {createHash} from "node:crypto";
import {parseArgs} from "node:util";
import {execFileSync} from "./run.cjs";
import {existsSync,realpathSync,writeFileSync,readFileSync,statSync,readdirSync} from "node:fs";
import {join,resolve,basename} from "node:path";
import {fileURLToPath} from "node:url";
import {createPackage,validatePackage,packages} from "./style-pack.mjs";
import {useStyle,soundSheet,motionStatus} from "./style-motion.mjs";
import {absolute,inside,inspect} from "./local-path.mjs";
import {listStyles,newStyleDir,officialStyles,resolveStyle,userStyles} from "./style-paths.mjs";
import kit from "./manifest.cjs";
import localAssets from "./local-assets.cjs";
import kitRoot from "./paths.cjs";
import style from "./style.js";
import eventsApi from "./events.js";

const {values:v,positionals:[cmd,arg,registry]}=parseArgs({allowPositionals:true,options:{
  "current-audit":{type:"boolean"},video:{type:"string"},help:{type:"boolean",short:"h"},style:{type:"string",multiple:true},scope:{type:"string",multiple:true},
  ...Object.fromEntries("out source stage layer context explicit overrides original name title category summary from-video source-url fps ratio".split(" ").map(k=>[k,{type:"string"}]))
}});
if(v.help){
  console.log(`Usage: node kit/oil.mjs style
  list            every style found: yours, bundled, beside the kit
  learn-video <video.mp4> --name id [--out styleDir] [--title title] [--category cat] [--source-url url] [--fps 2.5]
  init --name id [styleDir] [--title title] [--category cat] [--summary text] [--from-video mp4] [--source-url url]
    New styles go to ~/.oil-video/styles (or OIL_VIDEO_STYLES_DIR), which updates never touch.
  validate <name|styleDir> | validate-all [stylesRoot]  (defaults to the official styles, Ruby YAML + ffmpeg)
  distill <projectDir> --out <styleDir> [--name name]
    Trusted local code only. Writes style.tokens.json, VIDEO_STYLE.md, evidence.json.
  apply-brief --style <name|dir> --stage ideation|production
  use <projectDir> --style <dir> [--style <dir>]   把风格的动作写进工程的 oil-style.js，写几套就能在一页里用几套
  cues <projectDir> [--ratio 9:16]   按动作里的触点和落点生成 cues.json
  drift-check <projectDir> --style <dir> [--source projectDir] [--out report.json]
  registry list <registryDir>   direct child packages, metadata only
  resolve --style <dir> [--style <dir> ...] [--scope a,b --scope c ...]
    [--layer authored|product|subtitle] [--context tag,tag]
    [--explicit JSON] [--overrides JSON] [--original JSON] [--out report.json]
    Scopes in style order: authoredGraphics,editorialCamera,addedAudio.
    Tokens {value,strength:confirmed|suggested,when:always|tag,scope?}.
    Explicit inputs are grouped values e.g. '{"audio":{"bed":false}}'.
  Exit 1 for invalid input, conflict or failure.`);
  process.exit(0);
}
const {json,save}=kit;
const mean=a=>a.reduce((x,y)=>x+y,0)/a.length;
const round=x=>Number(x.toFixed(4));
const sample=(a,n)=>a.length<=n?a:Array.from({length:n},(_,i)=>a[Math.round(i*(a.length-1)/(n-1))]);
const frequencies=a=>[...new Set(a)].map(x=>[x,a.filter(y=>y===x).length]).sort((a,b)=>b[1]-a[1]);
const token=(value,when="always")=>({value,strength:"suggested",when});
function inputs(dir,current=false){
  const read=name=>json(join(dir,name));
  const local=read("events.json"),rendered=read("out/events.json");
  const video=current&&v.video?resolve(v.video):join(dir,"out/final.mp4");
  const map=rendered?.timeMap;
  const matched=map?.exportId ? resolve(map.output)===video && existsSync(video) &&
    localAssets.hash(localAssets.local(dir,video))===map.sha256 :
    !map?.output || resolve(dir,map.output)===video;
  const manifest=matched?rendered||local:local;
  const cues=read("cues.json"),audit=current&&v["current-audit"]?JSON.parse(readFileSync(0,"utf8")):read("out/audit.json");
  const bound=!!(audit?.sha256&&audit.ruleVersion===ruleVersion&&audit.mode!=="media-only"&&
    (current&&v["current-audit"]||audit.mode==="full"&&matched&&map?.exportId&&audit.exportId===map.exportId)&&
    existsSync(video)&&localAssets.hash(localAssets.local(dir,video))===audit.sha256);
  const dom=read("out/dom-audit.json");
  const list=Array.isArray(manifest)?manifest:manifest?.events??[];
  // Lightweight transition ledgers provide type evidence but no authored timeline.
  const events=eventsApi.normalize(list.filter(e=>e.layer||!(e.type||e.transitionType||e.transition||e.kind==="transition")));
  const audio=(cues?.events||[]).filter(e=>Number.isFinite(e.at));
  return {dir,manifest,local,events,cues,audio,audit,dom,video,bound};
}
function fingerprint({events,audio},frames=[]){
  const timeline=events.filter(e=>e.layer==="authored");
  const data=timeline.length?timeline:audio;
  const times=data.map(e=>e.tStart??e.at);
  const labels=[...timeline.map(e=>e.text),...frames.flatMap(f=>f.texts)].filter(Boolean);
  return {basis:timeline.length?"events":"audio-cues",count:data.length,
    intervals:times.slice(1).map((t,i)=>round(t-times[i])),
    durations:timeline.map(e=>round(e.tEnd-e.tStart)),
    layouts:[...timeline.map(e=>e.layout).filter(Boolean),...frames.map(f=>f.layout.length?f.layout:f.composite?.layout).filter(Boolean)],
    phrases:frequencies(labels).filter(([,n])=>n>=2).slice(0,12).map(([x])=>x)};
}
function anti(source,current){
  if(!source || !source.count || !current.count || source.basis!==current.basis) return {status:"unknown"};
  function similarity(a,b,numeric=false){
    if(!a.length || !b.length) return null;
    return round(a.filter((x,i)=>numeric?Math.abs(x-b[i])<.08:style.canonical(x)===style.canonical(b[i])).length/Math.max(a.length,b.length));
  }
  const sameCount=source.count===current.count,intervals=similarity(source.intervals,current.intervals,true),
    durations=similarity(source.durations,current.durations,true),layouts=similarity(source.layouts,current.layouts),
    phrases=source.phrases.length&&current.phrases.length?source.phrases.filter(x=>current.phrases.includes(x)).length/source.phrases.length:null;
  return {status:sameCount && (intervals>=.9 || durations>=.9 && layouts>=.8) || layouts>=.9 && phrases>=.8?"review":"no-signal",
    basis:source.basis,sameCount,intervals,durations,layouts,phrases};
}
function probe(video){
  const data=JSON.parse(execFileSync("ffprobe",["-v","error","-show_streams","-show_format","-of","json",video]));
  const stream=data.streams.find(s=>s.codec_type==="video");
  const [n,d]=stream.avg_frame_rate.split("/").map(Number);
  return {duration:+data.format.duration,width:stream.width,height:stream.height,fps:n/d,audio:data.streams.some(s=>s.codec_type==="audio")};
}
function pixels(video,t){
  return execFileSync("ffmpeg",["-v","error","-ss",String(t),"-i",video,"-frames:v","1","-vf","scale=64:36","-pix_fmt","rgb24","-f","rawvideo","pipe:1"]);
}
function diff(a,b){
  if(!a.length || a.length!==b.length) return null;
  let total=0;
  for(let i=0;i<a.length;i++) total+=Math.abs(a[i]-b[i]);
  return round(total/a.length);
}
function metrics(buf){
  const luma=[],bins=new Map(),layout=Array(12).fill(0);
  for(let i=0;i<buf.length;i+=3){
    const r=buf[i],g=buf[i+1],b=buf[i+2],y=.2126*r+.7152*g+.0722*b;
    luma.push(y);
    const key=[r,g,b].map(x=>(x>>4).toString(16)).join("");
    bins.set(key,(bins.get(key)||0)+1);
    layout[Math.floor(i/3/768)*4+Math.floor((i/3%64)/16)]+=y/192;
  }
  luma.sort((a,b)=>a-b);
  return {rgb4Top:[...bins].sort((a,b)=>b[1]-a[1]).slice(0,5),layout:layout.map(x=>Math.round(x/32)),
    lumaRange90:round(luma[Math.floor(luma.length*.95)]-luma[Math.floor(luma.length*.05)])};
}
function evidence(input){
  const {dir,video,cues,events,audio,audit}=input;
  const issues=[],entry=join(dir,"index.html");
  let media=null;
  if(existsSync(video)) try{media=probe(video);}catch{issues.push("unreadable final");}
  if(!media) issues.push("missing usable final");
  if(!cues) issues.push("missing cues");
  if(!events.length) issues.push("no layer manifest");
  let duration=media?.duration||cues?.duration||events.at(-1)?.tEnd||0;
  if(media && cues && Math.abs(duration-cues.duration)>.12) issues.push("cue duration mismatch");
  if(media && audit?.video && (Math.abs(duration-audit.video.durationSec)>.12 || media.width!==audit.video.width || media.height!==audit.video.height)) issues.push("audit mismatch");
  if(!events.length && existsSync(entry)){
    try{
      const page=JSON.parse(execFileSync(process.execPath,[fileURLToPath(new URL("./dom-render.mjs",import.meta.url)),dir,
        "--inspect",JSON.stringify({mode:"evidence",times:[]})],{encoding:"utf8",stdio:"pipe"}));
      duration ||= page.duration;
      if(page.events){
        events.push(...eventsApi.normalize(page.events));
        if(events.length) issues.splice(issues.indexOf("no layer manifest"),1);
      }
    }catch{ /* The evidence pass below records runtime errors. */ }
  }
  const anchors=events.length?events.map(e=>e.peak??(e.tStart+e.tEnd)/2).sort((a,b)=>a-b):audio.map(e=>e.at);
  if(audio.some((e,i)=>e.at<0||e.at>duration||e.at<audio[i-1]?.at)) issues.push("audio timeline mismatch");
  const map=input.manifest?.timeMap;
  if(map && media && (map.start!==0 || map.slow!==1 || Math.abs(map.end-duration)>.12 || Math.abs(map.fps-media.fps)>.1)) issues.push("render map mismatch");
  if(anchors.some((t,i)=>t<0||t>duration||t<anchors[i-1]) || events.some(e=>e.tEnd>duration+.05)) issues.push("timeline mismatch");
  const times=sample([...new Set(anchors.filter(t=>t>=0 && t<duration-.1))],8).map(t=>round(Math.min(duration-.06,t+(events.length?0:.08))));
  if(!times.length && duration>.15){times.push(round(duration/2));issues.push("no event anchors");}
  let runtime=null;
  if(existsSync(entry)) try{
    runtime=JSON.parse(execFileSync(process.execPath,[fileURLToPath(new URL("./dom-render.mjs",import.meta.url)),dir,
      "--width",String(media?.width||1920),"--height",String(media?.height||1080),"--inspect",JSON.stringify({mode:"evidence",times})],
      {encoding:"utf8",stdio:"pipe",maxBuffer:16e6}));
    if(duration && Math.abs(runtime.duration-duration)>.12) issues.push("code duration mismatch");
  }catch(e){issues.push("runtime unavailable "+String(e.stderr).slice(0,180));}
  else issues.push("missing entry");
  const frames=times.map((t,i)=>{
    const {pixels:base64,...draw}=runtime?.frames[i]||{layout:[],texts:[]};
    if(!media) return {t,...draw};
    const frame=pixels(video,t);
    if(!frame.length) return {t,...draw,error:"missing frame"};
    const delta=1/media.fps;
    const before=pixels(video,Math.max(0,t-delta)),after=pixels(video,Math.min(duration-delta,t+delta));
    const corners=[0,63,64*35,64*36-1].map(i=>"#"+frame.subarray(i*3,i*3+3).toString("hex"));
    return {t,...draw,corners,composite:metrics(frame),mae:base64?diff(frame,Buffer.from(base64,"base64")):null,
      motion:[diff(frame,before),diff(frame,after)]};
  });
  if(frames.some(f=>f.mae>18 || f.error)) issues.push("frame mismatch");
  const aligned=!!media && !!runtime && frames.length>0 && frames.every(f=>f.mae!=null) && !issues.some(x=>x.includes("mismatch"));
  const audioCache=json(join(dir,"out/.audio-cache.json")),mix=join(dir,"out/mix.wav");
  const mixMatches=audioCache?.generator==="oil-video-8.0.1"&&existsSync(mix)&&statSync(mix).size===audioCache.size&&
    statSync(mix).mtimeMs===audioCache.mtimeMs&&localAssets.hash(localAssets.local(dir,mix))===audioCache.sha256;
  // A matching output file alone cannot prove which cue sheet produced it.
  const voice=resolve(dir,"voice.wav"),key=json(join(dir,"out/effective-style.json"))?.cacheKey;
  const pageGroups=events.filter(e=>e.attributes?.soundGroup);
  const signatureMatches=!!(cues && mixMatches && [null,...(existsSync(voice)?[voice,realpathSync(voice)]:[])].some(vo=>{
    const stat=vo?statSync(vo):null;
    return [[],...(key?[[key]]:[])].some(suffix=>{
      const parts=[readFileSync(join(dir,"cues.json"),"utf8"),vo,vo?sourceEnvelope(localAssets.local(dir,vo)).duration:null,
        stat?.size,stat?.mtimeMs,vo&&localAssets.hash(vo),null,
        statSync(new URL("./audio-kit.mjs",import.meta.url)).mtimeMs,...suffix,...(pageGroups.length?[pageGroups]:[])];
      return createHash("sha256").update(JSON.stringify(parts)).digest("hex")===audioCache.signature;
    });
  }));
  if(audio.length && !signatureMatches) issues.push("cue mix signature unverified");
  return {media,signatureMatches,codeDuration:runtime?.duration,cueDuration:cues?.duration,issues,aligned,
    confidence:aligned && events.length?"medium":"low",basis:events.length?"events":audio.length?"audio-cues":"fallback",
    mixMatches,frames,comparableAudio:!!(media?.audio && signatureMatches && aligned && cues)};
}
// Keep translucent paints out of pixel evidence: the backdrop determines their final RGB.
function solidColor(value){
  if(typeof value!=="string")return null;
  const s=value.trim().toLowerCase();
  if(/^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/.test(s)){
    const h=s.length<=5?s.slice(1).split("").map(x=>x+x).join(""):s.slice(1);
    return h.length===6||h.endsWith("ff")?"#"+h.slice(0,6):null;
  }
  const m=s.match(/^rgba?\(([^()]+)\)$/);
  if(!m)return null;
  const parts=m[1].trim().split(/\s*[,/]\s*|\s+/);
  if(parts.length<3||parts.length>4||!parts.every(x=>/^(?:\d+\.?\d*|\.\d+)%?$/.test(x)))return null;
  const channel=(v,max)=>parseFloat(v)/(v.endsWith("%")?100:max);
  if(parts[3]&&channel(parts[3],1)!==1)return null;
  return "#"+parts.slice(0,3).map(v=>Math.round(255*Math.min(1,channel(v,255))).toString(16).padStart(2,"0")).join("");
}
function observations(input,ev){
  const rows=[];
  const report=json(join(input.dir,"out/trajectory.json"));
  if(ev?.aligned && report && report.width===ev.media.width && report.height===ev.media.height && Math.abs(report.fps-ev.media.fps)<.1){
    for(const track of report.tracks||[]){
      const e=input.events.find(e=>e.layer==="authored" && e.id===track.id && e.subject===track.subject && e.kind===track.kind);
      if(!e || !track.samples?.length || !e.settle || track.samples[0].t>e.tStart+1/report.fps ||
        Math.abs(track.samples.at(-1).t-e.tEnd)>1.01/report.fps) continue;
      for(const k of ["overshootRatio","settleRatio"]) if(Number.isFinite(track.metrics?.[k]))
        rows.push({evidence:"measured",field:"motion."+k,value:round(track.metrics[k]),kind:e.kind,id:e.id});
    }
  }
  for(const e of input.events.filter(x=>x.layer==="authored")){
    for(const g of style.groups) for(const [k,value] of Object.entries(e.attributes?.[g]||{})){
      rows.push({field:g+"."+k,value,kind:e.kind,id:e.id});
    }
  }
  if(ev?.aligned){
    const eligible=ev.frames.filter(f=>!f.images && !input.events.some(e=>e.layer==="product" && e.tStart<=f.t && e.tEnd>=f.t));
    const colors=frequencies(eligible.flatMap(f=>(f.colors||[]).map(solidColor).filter(c=>{
      if(!c)return false;
      const rgb=[1,3,5].map(i=>parseInt(c[i],16));
      return f.composite.rgb4Top.some(([key])=>rgb.every((v,i)=>Math.abs(v-parseInt(key[i],16))<=1));
    })));
    const fonts=frequencies(eligible.flatMap(f=>f.fonts||[]));
    if(colors.length){
      const sorted=colors.slice(0,6).map(([x])=>x);
      const lightness=x=>[1,3,5].reduce((s,i)=>s+parseInt(x.slice(i,i+2),16),0);
      sorted.sort((a,b)=>lightness(a)-lightness(b));
      rows.push({evidence:"measured",field:"palette.ink",value:sorted[0],kind:"graphics"});
      if(sorted.length>1) rows.push({evidence:"measured",field:"palette.paper",value:sorted.at(-1),kind:"graphics"});
      const accent=colors.find(([x])=>x!==sorted[0] && x!==sorted.at(-1));
      if(accent) rows.push({evidence:"measured",field:"palette.accent",value:accent[0],kind:"graphics"});
    }
    if(fonts.length) rows.push({evidence:"measured",field:"typography.display",value:fonts[0][0],kind:"graphics"});
    if(ev.frames.length>=3 && ev.frames.every(f=>f.motion?.every(Number.isFinite))){
      // Dimensionless fraction of near-still inter-frame pairs at sampled anchors.
      const motion=ev.frames.flatMap(f=>f.motion);
      if(eligible.length===ev.frames.length)
        rows.push({evidence:"measured",field:"motion.pauseCadence",kind:"sampled-motion",value:round(motion.filter(d=>d<.5).length/motion.length)});
    }
    if(ev.comparableAudio){
      const db=input.audio.filter(e=>Number.isFinite(e.db)&&e.at<ev.media.duration).map(e=>e.db);
      if(db.length) rows.push({field:"audio.cueDb",kind:"foley",value:frequencies(db)[0][0]});
      if(input.audio.length>2){
        const gaps=input.audio.slice(1).map((e,i)=>e.at-input.audio[i].at);
        rows.push({field:"audio.pauseCadence",kind:"foley",value:round(mean(gaps.map(g=>Math.abs(g-mean(gaps))))/mean(gaps))});
      }
    }
  }
  return rows;
}
function distill(dir,out){
  if(!out) throw Error("Missing --out");
  const input=inputs(dir),ev=evidence(input),rows=observations(input,ev);
  const pack={schemaVersion:1,name:v.name||basename(out),version:"0.1.0",kind:"style-spec",status:"single-video-candidate",
    scope:["authoredGraphics","editorialCamera","addedAudio"],palette:{},typography:{},motion:{},audio:{},
    unknowns:["跨题材稳定性","真实产品层与字幕的例外","未观测到的动作及声画关系","实际字体回退与混音参数未逐轨验证"],
    fingerprint:fingerprint(input,ev.frames)};
  for(const field of new Set(rows.map(x=>x.field))){
    const [g,k]=field.split("."),matches=rows.filter(r=>r.field===field);
    if(!ev.aligned && ev.media) continue;
    if(g==="motion" && !/Ratio$|Cadence$/.test(k)) continue;
    if(g==="audio" && !ev.comparableAudio) continue;
    const values=frequencies(matches.map(r=>style.canonical(r.value)));
    if(values.length>1){pack.unknowns.push(field+" 取值不一");continue;}
    pack[g][k]=token(matches[0].value,matches[0].kind);
  }
  if(!pack.motion.overshootRatio) pack.unknowns.push("缺少同一对象的位移与停稳证据，无法确认回弹比例");
  if(!ev.signatureMatches) pack.unknowns.push("混音缓存无法与当前音效清单核实，未提取音频配置");
  if(!ev.aligned) pack.unknowns.push("成片与代码尚未核实，事件属性仅为申报");
  if(!input.events.length) pack.unknowns.push("缺失归属表，矢量绘制角色为推测，合成色域只留在证据中");
  const colors=Object.values(pack.palette).map(t=>t.value);
  pack.summary=colors.length?"以明暗对比区分信息层级，强调色用于关键动作。":"可迁移的创作意图仍待确认。";
  const question=colors.length?"换一个题材时，必须保留 "+colors.join("、")+" 这组配色，还是只保留明暗层级？":"换题材后，哪一个创作特征必须保留？";
  style.validate(pack);
  save(join(out,"style.tokens.json"),pack);
  save(join(out,"evidence.json"),{...ev,rows});
  writeFileSync(join(out,"VIDEO_STYLE.md"),[
    "# "+pack.name,"## 风格意图",pack.summary,"## 适用场景","仅在对应图形、动作或新增拟音出现时参考。单片候选，待跨题材复核。",
    "## 确认约束","尚无用户确认项。","## 建议",...Object.entries(pack).filter(([k])=>style.groups.includes(k)).flatMap(([g,a])=>Object.entries(a).map(([k,t])=>"- "+g+"."+k+" · "+t.when+" · "+JSON.stringify(t.value))),
    "## 正反例","正例　为新题材的关键动作重新选择强调位置。","反例　复刻旧片的切点、布局或台词。",
    "## 明确例外","保留真实产品的原色与阴影。交付要求和本次项目决定优先。",
    "## 未确认项",...pack.unknowns.map(x=>"- "+x),"## 待拍板",question,""
  ].join("\n\n"));
  return {out,status:pack.status,confidence:ev.confidence,issues:ev.issues,question};
}
function measuredStyle(input,pack,ev,checks){
  const {audit,dom,manifest,local}=input;
  const types=new Set((audit?.transitionTypes??[]).filter(t=>t!=="transition"));
  for(const doc of new Set([manifest,local].filter(Boolean))){
    const events=Array.isArray(doc)?doc:doc.events??[];
    for(const e of [...events,...doc.transitions??[],...doc.cuts??[]]){
      const attr=e.attributes??{};
      const transition=e.transition??attr.transition??attr.motion?.transition;
      const type=typeof e==="string"?e:transition?.type??e.transitionType??attr.transitionType??attr.motion?.transitionType??
        transition??attr.type??e.type??(e.kind==="transition"?e.subject:e.kind);
      if(typeof type==="string"&&type!=="transition"&&(e.kind==="transition"||e.type||transition||e.transitionType||
        attr.motion?.transitionType||attr.transitionType||!events.includes(e)||/(Push|Pan|Wipe|Cut|Morph|Reveal|Relay)$/i.test(type)))types.add(type);
    }
  }
  const add=(field,source,actual,expected,match)=>checks.push({field,evidence:"measured",source,actual,expected,status:match?"matched":"deviated"});
  const motion=pack.scope.includes("editorialCamera")?pack.motion??{}:{};
  const banned=motion.forbiddenTransitions?.value;
  // Compare normalized family names while reporting the exact observed labels.
  const canonical=name=>String(name).replace(/[-_\s]+/g,"").toLowerCase();
  const blocked=new Set(Array.isArray(banned)?banned.map(canonical):[]);
  const forbiddenTransitions=[...types].filter(type=>{
    const key=canonical(type);
    return blocked.has(key)||blocked.has("slidepush")&&key.endsWith("push")&&
      !["coupledpush","portalpush"].includes(key);
  });
  if(Array.isArray(banned)&&types.size)
    add("motion.forbiddenTransitions","events",[...types],banned,!forbiddenTransitions.length);
  const signals=audit?.craftSignals??audit?.signals??dom?.signals;
  if(signals){
    const expected=motion.cameraMode?.value;
    if(expected!=null&&["usesGrabCamera","usesWorldCamera","usesCamera3D"].some(k=>typeof signals[k]==="boolean")){
      const actual=signals.usesGrabCamera?"grab":signals.usesWorldCamera?"world":signals.usesCamera3D?"3d":"static";
      const match=[].concat(expected).some(value=>{
        const key=String(value).toLowerCase();
        if(key.includes("grab"))return signals.usesGrabCamera;
        if(key.includes("world"))return signals.usesWorldCamera;
        if(key.includes("3d"))return signals.usesCamera3D;
        if(key.includes("2d"))return !signals.usesCamera3D;
        return /static|fixed|none/.test(key)&&actual==="static";
      });
      add("motion.cameraMode","audit.craftSignals",actual,expected,match);
    }
    const tilt=motion.studioTilt?.value;
    if(tilt!=null&&typeof (signals.usesStudioTilt??signals.usesCamera3D)==="boolean"){
      const actual=signals.usesStudioTilt??signals.usesCamera3D;
      add("motion.studioTilt","audit.craftSignals",actual,tilt,actual===!["false","off","none","0","disabled"].includes(String(tilt).toLowerCase()));
    }
  }
  const expected=solidColor(pack.palette?.canvas?.value);
  if(expected&&pack.scope.includes("authoredGraphics")){
    const rgb=c=>[1,3,5].map(i=>parseInt(c.slice(i,i+2),16));
    const distance=(a,b)=>Math.max(...rgb(a).map((v,i)=>Math.abs(v-rgb(b)[i])));
    const pixels=ev.frames.flatMap(f=>f.corners??[]);
    const domColors=(dom?.canvasSamples??audit?.domGeometry?.canvasSamples??[dom?.canvasColor]).map(solidColor).filter(Boolean);
    const colors=pixels.length?pixels:sample(domColors,32);
    const dominant=colors.map(c=>[c,colors.filter(other=>distance(c,other)<=6).length]).sort((a,b)=>b[1]-a[1])[0];
    if(dominant&&dominant[1]>colors.length/2)add("palette.canvas",pixels.length?"video.corners":"dom.canvasSamples",
      dominant[0],expected,distance(dominant[0],expected)<=(pack.palette.canvas.tolerance??6));
  }
  return forbiddenTransitions;
}
function drift(input,pack,source){
  const ev=evidence(input), rows=ev.media && !ev.aligned?[]:observations(input,ev),checks=[];
  for(const g of style.groups) for(const [k,t] of Object.entries(pack[g]||{})){
    if(t.strength!=="confirmed" || !pack.scope.includes(t.scope||({palette:"authoredGraphics",typography:"authoredGraphics",motion:"editorialCamera",audio:"addedAudio"})[g])) continue;
    const field=g+"."+k;
    const applicable=r=>t.when==="always" || t.when===r.kind;
    const matching=rows.filter(r=>r.field===field && applicable(r));
    const expected=input.events.filter(e=>e.layer==="authored" && applicable(e));
    if(!matching.length && !expected.length) checks.push({field,evidence:"declared",status:t.when!=="always" && input.events.length?"N/A":"unknown"});
    if(!matching.some(r=>!r.id)) for(const e of expected){
      if(!matching.some(r=>r.id===e.id)) checks.push({field,id:e.id,evidence:"declared",status:"unknown"});
    }
    for(const r of matching){
      const canonical=v=>style.canonical(g==="palette"?(solidColor(v)??v):v);
      const match=typeof t.value==="number" && typeof r.value==="number"?Math.abs(t.value-r.value)<=(t.tolerance??0):canonical(r.value)===canonical(t.value);
      checks.push({field,id:r.id,evidence:r.evidence??"declared",status:match?"matched":"deviated",expected:t.value,actual:r.value});
    }
  }
  const forbiddenTransitions=measuredStyle(input,pack,ev,checks);
  const measuredFields=new Set(checks.filter(c=>c.evidence==="measured").map(c=>c.field));
  for(let i=checks.length-1;i>=0;i--)if(checks[i].status==="unknown"&&measuredFields.has(checks[i].field))checks.splice(i,1);
  const matched=checks.filter(c=>c.status==="matched").length,comparable=matched+checks.filter(c=>c.status==="deviated").length;
  const counts={measuredMatched:0,measuredComparable:0,declaredMatched:0,declaredComparable:0};
  for(const c of checks)if(c.status==="matched"||c.status==="deviated"){
    counts[c.evidence+"Comparable"]++;
    if(c.status==="matched")counts[c.evidence+"Matched"]++;
  }
  // Mixed evidence for a field counts once, and any deviation wins.
  const fields=new Set(checks.filter(c=>["matched","deviated"].includes(c.status)).map(c=>c.field));
  const deviations=new Set(checks.filter(c=>c.status==="deviated").map(c=>c.field));
  const uniqueFieldsComparable=fields.size,uniqueFieldsMatched=fields.size-deviations.size;
  let ref=pack.fingerprint;
  if(source){
    const other=inputs(source);
    ref=fingerprint(other,resolve(source)===resolve(input.dir)?ev.frames:evidence(other).frames);
  }
  return {forbiddenTransitions,hardDelivery:{status:input.bound&&typeof input.audit?.ok==="boolean"?(input.audit.ok?"pass":"fail"):"unknown",warnings:input.bound?input.audit?.warnings||[]:["视频或摘要不匹配，请重跑 audit"]},
    styleAdherence:{matched,comparable,...counts,uniqueFieldsMatched,uniqueFieldsComparable,status:comparable?(matched===comparable?"matched":"deviated"):checks.some(c=>c.status==="unknown")?"unknown":"N/A",checks},
    antiTemplateCopy:anti(ref,fingerprint(input,ev.frames))};
}
// Guides may mix creative direction with measurements from learn-video or distill.
// Only narrative sections are useful before the storyboard is settled.
function ideationBrief(pack,reference,limits){
  // Never derive creative direction from implementation examples or headings.
  const valid=x=>typeof x==="string"&&x.trim()&&!/[0-9０-９#`°={}<>]|--|Math\.|\b(?:fps|dsf|px|rgba?|layer|font-family)\b/i.test(x);
  const {intent,audience,avoid}=pack.ideation??{};
  if(pack.ideation){
    if(![intent,audience,avoid].every(valid))throw Error("Invalid ideation prose");
    return {intent,limits,reference:intent+"\n"+audience,antiPatterns:[avoid]};
  }
  // Older local extensions may only have a narrative intent paragraph.
  const section=reference.match(/^## (?:视觉意图|风格意图)\s*\n([^#]+)/m)?.[1]??"";
  const clean=section.split(/\r?\n/).filter(valid).join("\n").trim()||"保留产品原貌，说明观众能看到的变化。";
  return {intent:clean.slice(0,240),limits,reference:clean,antiPatterns:[]};
}
function main(){
  if(cmd==="learn-video"||cmd==="init"){
    if(cmd==="learn-video"&&!arg) throw Error("Missing video");
    const dir=newStyleDir(cmd==="init"?arg:v.out,v.name);
    return cmd==="init"?createPackage(dir,v["from-video"],v):createPackage(dir,arg,v);
  }
  if(cmd==="list") return {ok:true,userStyles:userStyles(),styles:listStyles()};
  if(cmd==="validate") return validatePackage(arg&&resolveStyle(arg));
  if(cmd==="validate-all"){
    const dirs=packages(arg??officialStyles());
    const rows=dirs.map(dir=>validatePackage(dir,dirs.map(d=>basename(d))));
    return {ok:rows.length>0&&rows.every(r=>r.ok),packages:rows};
  }
  if(cmd==="registry" && arg==="list") return packages(registry).flatMap(dir=>{
    if(!inspect(join(dir,"style.tokens.json"))) return [];
    return style.registrySummary([json(inside(dir,"style.tokens.json"))]);
  });
  if(cmd==="cues") return soundSheet(arg,v.ratio?["--ratio",v.ratio]:[]);
  if(cmd==="distill") return distill(arg,v.out);
  if(!v.style?.length || (!["resolve","use"].includes(cmd) && v.style.length!==1)) throw Error("Specify --style");
  if(v.scope && v.scope.length!==v.style.length) throw Error("Supply one --scope per package");
  const styles=v.style.map((dir,i)=>kit.load(dir,v.scope?.[i].split(","))),pack=styles[0].tokens;
  if(cmd==="resolve") return kit.resolve({styles,layer:v.layer,context:v.context?.split(","),
    ...Object.fromEntries(["explicit","overrides","original"].filter(k=>v[k]).map(k=>[k,JSON.parse(v[k])]))});
  if(cmd==="use") return useStyle(arg,v.style,styles.map(s=>s.tokens));
  if(cmd==="drift-check"){
    const report=drift(inputs(arg,true),pack,v.source);
    report.styleMotion=motionStatus(arg,v.style[0],pack);
    const warnings=report.forbiddenTransitions.length?["style-forbidden-transition"]:[];
    if(report.styleAdherence.status==="deviated")warnings.push("style-drift");
    if(["missing","stale"].includes(report.styleMotion))warnings.push("style-motion-"+report.styleMotion);
    return {...report,warnings,...classify({warnings})};

  }
  if(cmd==="apply-brief"){
    const reference=v.stage==="ideation"&&pack.ideation?"":readFileSync(inside(absolute(v.style[0]),"VIDEO_STYLE.md"),"utf8");
    const limits=["保留真实产品原貌","交付与本次项目要求优先"];
    if(v.stage==="ideation") return ideationBrief(pack,reference,limits);
    if(v.stage==="production"){
      const confirmed={};
      for(const group of style.groups) for(const [key,t] of Object.entries(pack[group]||{})){
        if(t.strength==="confirmed") confirmed[group+"."+key]={value:t.value,when:t.when};
      }
      const context=style.groups.flatMap(g=>Object.values(pack[g]||{}).map(t=>t.when));
      const {surface,spatial,cursor,components,antiPatterns}=pack;
      return {intent:pack.summary?.slice(0,240),limits,reference,antiPatterns,confirmed,surface,spatial,cursor,components,
        tokens:pack,resolved:kit.resolve({styles,context})};
    }
  }
  throw Error("See --help");
}
try{
  const result=await main();
  if(v.out && !["distill","learn-video","init"].includes(cmd)) save(v.out,result);
  if(result.ok===false) process.exitCode=1;
  console.log(JSON.stringify(result,null,2));
}catch(e){console.error(e.message);process.exitCode=1;}
