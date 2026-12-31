#!/usr/bin/env node
// One entry for watching a film: find doubtful moments, show source frames,
// say what they look like, and prove a repair against the previous version.
import {workerCount} from "./render-jobs.mjs";
import {spawn,execFile,execFileSync} from "./run.cjs";
import {existsSync,readFileSync,writeFileSync,mkdirSync,copyFileSync,renameSync,rmSync,statSync} from "node:fs";
import {basename,dirname,extname,join,resolve} from "node:path";
import {parseArgs} from "node:util";
import {fileURLToPath} from "node:url";
import {isMain} from "./is-main.mjs";
import assets from "./local-assets.cjs";
import audio from "./audio-sources.cjs";
import {cpus} from "node:os";
import {checkLanes,parallel} from "./check-pool.mjs";
import {FONT_OPT} from "./cmp.mjs";
import {readFilm} from "./look-film.mjs";
import {findPixels,findRims,findTracks,findGround,dragPhases,findSound,findLight,findPace,paceOf,turns,merge,KINDS} from "./look-find.mjs";
import {soundPicture,soundReport} from "./look-sound.mjs";
import {extra} from "./extras.mjs";
import {plan} from "./build-board.mjs";
import {inspectSeams} from "./look-seams.mjs";
import {followMoves} from "./style-motion.mjs";
import {findStaging} from "./look-staging.mjs";
import {findClimax,findShape,findSlides} from "./look-arc.mjs";
import {beatsOf,offPlan,readDirection} from "./direct.mjs";

const run=execFile,big={maxBuffer:1024**3};
const USAGE=`node kit/oil.mjs look <工程目录>              渲染当前源码，找可疑时刻，再次运行自动和上一次对比
node kit/oil.mjs look <成片.mp4> [工程目录]     看现成的片子，旁边有工程会自动读元素位置
node kit/oil.mjs look <改前.mp4> <改后.mp4>     只做前后对比
node kit/oil.mjs look <成片.mp4> --seams       并排看换章，标出光标跳距。旧片可加 --at 12,30 --cursor 位置.json
node kit/oil.mjs look <工程目录> --contacts    单查光标与字幕重叠，不导出
  --range 2..4      只看这几秒
  --at 1.2,3.5      指定对照时刻，默认自动挑
  --ratio 16:9      工程画幅，默认沿用上次导出
  --fps 30          工程帧率，默认沿用上次帧率或 60
  --vo a.wav        原声，和 cues.json 一起混进小样
  --entry a.html    工程入口
  --jobs 1          同时开几个浏览器，电脑卡就写 1，兼容 --workers
  --fresh           整条重画，不沿用上次留下的片段
  --labels 甲,乙     对比片上的名字，例如 参考,复刻
  --max 8           最多出几张图
  --out <目录>      默认工程的 out/look，或成片旁的 look-<片名>
结果先打印在终端，也写进 look.md。它只提醒，不拦交付。`;

const sec=t=>t.toFixed(3)+" 秒";
const json=f=>existsSync(f)?JSON.parse(readFileSync(f,"utf8")):null;
const sha=assets.hash;
async function pool(list,n,work){
  const out=[];let i=0;
  await Promise.all(Array.from({length:Math.min(n,list.length)},async()=>{while(i<list.length){const k=i++;out[k]=await work(list[k],k)}}));
  return out;
}
let lanes=1;

function probe(file){
  const d=JSON.parse(execFileSync("ffprobe",["-v","error","-show_entries","stream=codec_type,width,height,avg_frame_rate,nb_frames,duration:format=duration","-of","json",file],{encoding:"utf8"}));
  const v=d.streams.find(s=>s.codec_type==="video");
  if(!v)throw Error("没有画面 "+file);
  const [a,b]=v.avg_frame_rate.split("/").map(Number),fps=a/b;
  return {file,fps,frames:Number(v.nb_frames),width:v.width,height:v.height,duration:Number(v.duration||d.format.duration),audio:d.streams.some(s=>s.codec_type==="audio")};
}

// Tile statistics for every native frame, held as numbers rather than pictures.
async function scan(info,over,project){
  const wide=info.width>=info.height,W=wide?192:108,H=wide?108:192,S=12,C=W/S,R=H/S,K=C*R,size=W*H*3;
  // Decode the long file once for tiles, the four rims and the overview.
  const overview=Number.isSafeInteger(info.frames)&&info.frames>0;
  // Windows builds of ffmpeg write to no pipe but the standard ones, so the rims go through a file.
  const extras=[],outputs=[],rimFile=over+".rims";
  if(!project){
    extras.push(rimGraph(info,"[rim]"));
    outputs.push("-map","[edges]","-f","rawvideo",rimFile);
  }
  if(overview){
    const list=[...new Set(overviewFrames(info,project,info.frames))];
    const {cols,w,h}=tileSize(info,list.length);
    const tags=list.map((f,i)=>text(`${(f/info.fps).toFixed(3)}s  F${f}`,`fontcolor=white:enable='eq(n,${i})'`)).join(",");
    extras.push(`[over]select='${list.map(f=>"eq(n,"+f+")").join("+")}',setpts=N/25/TB,scale=${w}:${h}:flags=lanczos,setsar=1,pad=iw:ih+${LABEL}:0:${LABEL}:color=0x15171a,${tags},tile=${cols}x${Math.ceil(list.length/cols)}:padding=4:color=0x3a3f47[grid]`);
    outputs.push("-map","[grid]","-frames:v","1","-q:v","3",over);
  }
  const prefix=extras.length?"[0:v]split="+(extras.length+1)+"[main]"+(project?"":"[rim]")+(overview?"[over]":"")+";[main]":"[0:v]";
  const graph=[prefix+`scale=${W}:${H}:flags=area,format=rgb24[tiles]`,...extras].join(";");
  const child=spawn("ffmpeg",["-v","error","-y","-i",info.file,"-filter_complex",graph,"-map","[tiles]","-fps_mode","passthrough","-f","rawvideo","pipe:1",...outputs],{stdio:["ignore","pipe","inherit"]});
  const code=new Promise(r=>{child.once("error",()=>r(-1));child.once("close",r)});
  const diff=[],ink=[],tone=[];
  let tail=Buffer.alloc(0),prev=null;
  for await(const chunk of child.stdout){
    const data=tail.length?Buffer.concat([tail,chunk]):chunk;
    let p=0;
    for(;p+size<=data.length;p+=size){
      const a=data.subarray(p,p+size),d=new Float32Array(K),e=new Float32Array(K),m=new Float32Array(K*3);
      for(let y=0;y<H;y++)for(let x=0;x<W;x++){
        const i=(y*W+x)*3,k=(y/S|0)*C+(x/S|0);
        if(prev)d[k]+=Math.abs(a[i]-prev[i])+Math.abs(a[i+1]-prev[i+1])+Math.abs(a[i+2]-prev[i+2]);
        if(x%S<S-1)e[k]+=Math.abs(a[i+1]-a[i+4]);
        if(y%S<S-1)e[k]+=Math.abs(a[i+1]-a[i+1+W*3]);
        m[k*3]+=a[i];m[k*3+1]+=a[i+1];m[k*3+2]+=a[i+2];
      }
      for(let k=0;k<K;k++){d[k]/=S*S*3;e[k]/=S*S*2;for(let c=0;c<3;c++)m[k*3+c]/=S*S;}
      diff.push(d);ink.push(e);tone.push(m);prev=Buffer.from(a);
    }
    tail=Buffer.from(data.subarray(p));
  }
  const bad=await code!==0||!diff.length||tail.length,rimBytes=!bad&&!project?readFileSync(rimFile):null;
  rmSync(rimFile,{force:true});
  if(bad)throw Error("读不出画面 "+info.file);
  return {diff,ink,tone,cols:C,rows:R,fps:info.fps,count:diff.length,
    overview:overview&&info.frames===diff.length&&existsSync(over),edges:project?null:rimData(info,rimBytes)};
}
export async function frames(file,fps,from,count,W,H){
  const raw=(await run("ffmpeg",["-v","error","-ss",Math.max(0,(from-.5)/fps).toFixed(6),"-i",file,"-frames:v",String(count),"-vf",`scale=${W}:${H}:flags=area,format=gray`,"-fps_mode","passthrough","-f","rawvideo","-"],{...big,encoding:"buffer"})).stdout;
  return Array.from({length:Math.floor(raw.length/(W*H))},(_,i)=>raw.subarray(i*W*H,(i+1)*W*H));
}
// The outermost pixels of all four sides, too thin for the tile grid.
function rimGraph(info,source){
  const {width:w,height:h}=info,b=Math.max(8,Math.round(Math.min(w,h)/54)),N=40;
  const side=(c,turn)=>`crop=${c},${turn?"transpose=0,":""}scale=${b}:${N}:flags=area`;
  return `${source}fps=12,split=4[a][b][c][d];[a]${side(`${b}:${h}:0:0`)}[l];[b]hflip,${side(`${b}:${h}:0:0`)}[r];[c]${side(`${w}:${b}:0:0`,1)}[t];[d]vflip,${side(`${w}:${b}:0:0`,1)}[u];[l][r][t][u]hstack=4,format=rgb24[edges]`;
}
function rimData(info,raw){
  const b=Math.max(8,Math.round(Math.min(info.width,info.height)/54)),N=40;
  return {raw,band:b,rows:N,fps:12,count:Math.floor(raw.length/(b*4*N*3))};
}
async function rims(info){
  return rimData(info,(await run("ffmpeg",["-v","error","-i",info.file,"-filter_complex",rimGraph(info,"[0:v]"),"-map","[edges]","-f","rawvideo","-"],{...big,encoding:"buffer"})).stdout);
}
function overviewFrames(info,project,count){
  const n=project||info.duration<15?12:24;
  return Array.from({length:n},(_,i)=>Math.floor((i+.5)*count/n));
}
async function sound(file){
  const raw=(await run("ffmpeg",["-v","error","-i",file,"-map","0:a:0","-ac","1","-ar","16000","-f","f32le","-"],{...big,encoding:"buffer"})).stdout;
  return new Float32Array(raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.length-raw.length%4));
}

// Ask the page itself where things are, at 60 fps even for a low-rate draft.
async function trackProject(proj,opts,scanned,map){
  const fps=60,active=new Set();
  for(let f=1;f<scanned.count;f++)if(scanned.diff[f].some(v=>v>.6)){
    const t=map.start+f/scanned.fps/map.slow,step=Math.ceil(fps/scanned.fps/map.slow);
    for(let i=-step-3;i<=step+3;i++)active.add(Math.round(t*fps)+i);
  }
  let list=[...active].filter(f=>f>=0).sort((a,b)=>a-b);
  const whole=list.length;
  if(list.length>6000)list=list.slice(0,6000);
  if(!list.length)return null;
  const args=[proj,"--fps",String(fps),"--entry",opts.entry,"--width",String(map.width),"--height",String(map.height)];
  // Keep the same boundaries, even on a busy machine. Only the number of
  // simultaneous browsers changes, never which frames belong to a track.
  const partition=Math.max(2,Math.min(4,cpus().length>>2));
  const parts=list.length>500?Math.min(partition,Math.ceil(list.length/400)):1,size=Math.ceil(list.length/parts);
  const results=await parallel(Array.from({length:parts},(_,i)=>()=>run(process.execPath,[fileURLToPath(new URL("./dom-render.mjs",import.meta.url)),...args,
    "--inspect",JSON.stringify({mode:"track",frames:list.slice(i*size,(i+1)*size)})],big).then(r=>JSON.parse(r.stdout))),lanes);
  // Each browser numbers elements itself, so keep the parts separate.
  return {parts:results,partial:whole>list.length?list.at(-1)/fps:null};
}

const LABEL=30;
function tileSize(info,n){
  // One-frame events need readable text, so four frames get twice the size.
  if(n<=4){const wide=info.width>=info.height,w=wide?768:384;return {cols:wide?2:4,w,h:Math.round(w*info.height/info.width/2)*2}}
  const wide=info.width>=info.height,cols=wide?Math.min(4,n):Math.min(n>8?6:4,n),w=wide?384:n>8?256:288;
  return {cols,w,h:Math.round(w*info.height/info.width/2)*2};
}
const text=(s,extra)=>`drawtext=${FONT_OPT}text='${s.replace(/[:'\\;[\]%,]/g," ")}':expansion=none:fontsize=17:x=8:y=7:${extra}`;
// Consecutive source frames, each with its own time below, never over the art.
async function sheet(info,list,out,{box,mark,row}={}){
  const uniq=[...new Set(list)].filter(f=>f>=0).sort((a,b)=>a-b),lead=box?1:0;
  const {cols,w,h}=row?{cols:uniq.length,w:320,h:Math.round(160*info.height/info.width)*2}:tileSize(info,uniq.length+lead),from=uniq[0];
  const pick=uniq.map(f=>`eq(n,${f-from})`).join("+");
  const crop=box?`crop=${box.w}:${box.h}:${box.x}:${box.y},`:"";
  const tags=uniq.map((f,i)=>text(`${(f/info.fps).toFixed(3)}s  F${f}`,`fontcolor=${mark?.includes(f)?"0xffd166":"white"}:enable='eq(n,${i})'`)).join(",");
  const cell=`scale=${w}:${h}:flags=lanczos,setsar=1`,strip=`pad=iw:ih+${LABEL}:0:${LABEL}:color=0x15171a`;
  const line=Math.max(4,Math.round(info.width/200));
  const graph=box?`[0:v]select='${pick}',setpts=N/25/TB,split[p][q];[p]trim=end_frame=1,drawbox=${box.x}:${box.y}:${box.w}:${box.h}:color=0xff3b30:t=${line},${cell},${strip},${text("整幅 红框是后面放大的部分","fontcolor=0xff8a80")}[a];[q]${crop}${cell},${strip},${tags}[b];[a][b]concat=n=2:v=1:a=0,`
    :`[0:v]select='${pick}',setpts=N/25/TB,${cell},${strip},${tags},`;
  await run("ffmpeg",["-y","-v","error","-ss",Math.max(0,(from-.5)/info.fps).toFixed(6),"-i",info.file,"-filter_complex",
    graph+`tile=${cols}x${Math.ceil((uniq.length+lead)/cols)}:padding=4:color=0x3a3f47[v]`,"-map","[v]","-frames:v","1","-q:v","3",out],big);
  return uniq;
}
function choose(f,fps,count){
  const at=t=>Math.max(0,Math.min(count-1,Math.round(t*fps))),a=at(f.start),b=Math.max(a,at(f.end));
  const spread=(x,y,n)=>Array.from({length:n},(_,i)=>Math.round(x+(y-x)*i/Math.max(1,n-1)));
  const lead=f.kind==="sound"?7:f.box?11:12;
  if(f.kind==="bare")return (f.times??[f.at]).slice(0,5).flatMap(t=>[at(t),at(t+.8)]);
  if(f.kind==="drag")return f.times.slice(0,4).flatMap(t=>[at(t-.32),at(t-.14),at(t+.1)]);
  if(f.kind==="swap")return (f.times??[f.at]).slice(0,5).flatMap(t=>[at(t-.7),at(t+.7)]);
  if(f.times)return f.times.slice(0,6).flatMap(t=>[at(t)-1,at(t)]);
  if(f.kind==="jump"||f.kind==="back"||f.kind==="cut"){const n=f.box?3:4;return spread(at(f.at)-(n>3?2:1),at(f.at)+1,n);}
  if(f.kind==="sound")return b-a<6?spread(a-2,a+4,lead):spread(a-1,b+1,lead);
  if(f.kind==="rush")return [...spread(a-1,a+4,6),...spread(a+5,b+1,lead-6)];
  if(["still","idle","open","flat","small","far","narrow","fade","hold","even","wordy","crowd","jargon","told","level","beat","slide","music","dim","glare"].includes(f.kind))return spread(a,b,4);
  if(b-a<lead)return spread(a-2,a-3+lead,lead);
  return spread(a-2,b+2,lead);
}
function zoom(f,info){
  if(!f.area)return null;
  const [x,y,w,h]=f.area.map((v,i)=>v*(i%2?info.height:info.width));
  // Never enlarge past what the eye needs for context.
  const s=Math.max(w/info.width,h/info.height)*1.25;
  if(s>.62)return null;
  const k=Math.max(.34,s),W=2*Math.round(info.width*k/2),H=2*Math.round(info.height*k/2);
  return {w:W,h:H,x:Math.max(0,Math.min(info.width-W,Math.round(x+w/2-W/2))),y:Math.max(0,Math.min(info.height-H,Math.round(y+h/2-H/2)))};
}

async function contactScan(proj,opts,map,end,fps){
  const args=[proj,"--entry",opts.entry,"--inspect",JSON.stringify({mode:"contacts",start:map.start,end})];
  if(map.width)args.push("--width",String(map.width),"--height",String(map.height));
  else if(opts.ratio)args.push("--ratio",opts.ratio);
  if(fps)args.push("--fps",String(fps));
  const result=JSON.parse((await run(process.execPath,[fileURLToPath(new URL("./dom-render.mjs",import.meta.url)),...args],big)).stdout);
  result.lines=result.contacts.map(c=>sec(c.first/result.fps)+"–"+sec(c.last/result.fps)+" 光标碰到字幕「"+c.text+"」");
  if(!result.both)result.lines.push("未同时取得光标与字幕的可见位置，无法判断是否重叠");
  return result;
}
async function openingCheck(info,proj,dir,tag,story){
  const match=await extra("opening",story,json(join(proj,"assets.manifest.json"))?.items??[]);
  if(!match)return;
  const captions=json(join(proj,"captions.json"));
  const mention=captions?.caps?.find(c=>c.text.toLowerCase().replace(/[\s_.-]+/g,"").includes(match.key));
  const frames=[0];
  const at=Math.round(mention?.start*info.fps);
  if(at>0&&at<info.frames)frames.push(at);
  const image=join(dir,tag+"00-opening.jpg"),page=join(dir,tag+"00-opening.html");
  await sheet(info,frames,image,{row:true});
  const label=frames.length===2?"首帧与首次提及产品的字幕起点":"首帧";
  writeFileSync(page,`<!doctype html><meta charset="utf-8"><title>开场复核</title>
    <style>body{font:16px system-ui;margin:5vw}main{display:flex;gap:3vw;align-items:center}img{max-width:100%;display:block;margin:12px 0}section:last-child{width:18vw;flex:none}</style>
    <main><section>${label}<img src="${basename(image)}"></section><section>素材库候选图标<img src="${match.src}"></section></main>`);
  return match.note+" "+page;
}
async function watch(video,proj,opts,dir,tag=""){
  const info=probe(video),started=performance.now();
  mkdirSync(dir,{recursive:true});
  const notes=[],map={start:0,slow:1,width:info.width,height:info.height};
  const past=proj&&(json(join(dir,"events.json"))||json(join(proj,"out/events.json")))?.timeMap;
  if(past&&past.sha256===sha(video))Object.assign(map,{start:past.start??0,slow:past.slow??1,width:past.stageWidth??info.width,height:past.stageHeight??info.height});
  else if(past&&proj&&Math.abs(past.width/past.height-info.width/info.height)<.01)Object.assign(map,{width:past.stageWidth??info.width,height:past.stageHeight??info.height});
  let story;
  if(proj&&map.start===0&&map.slow===1&&!opts.range&&["board.json","分镜.md","storyboard.md","脚本.md"].some(f=>existsSync(join(proj,f))))try{
    story=plan(proj);
    const hint=await openingCheck(info,proj,dir,tag,story);if(hint)notes.push(hint);
  }catch(e){notes.push("开场素材没能核对。"+String(e.message).slice(0,120))}
  const over=join(dir,tag+"00-overview.jpg");
  const s=await scan(info,over,proj);
  let track=null;
  if(proj)try{track=await trackProject(proj,opts,s,map)}catch(e){notes.push("没能从工程读取元素位置，只看了像素。原因 "+(String(e.stderr||e.message).split("\n").find(l=>/error/i.test(l))||String(e.message)).trim().slice(0,200))}
  if(track&&Math.abs(track.parts[0].duration-(map.start+info.duration/map.slow))>.1&&map.start===0&&track.parts[0].duration<info.duration-.1){track=null;notes.push("工程时长和成片对不上，元素位置没有采用。")}
  // What the style itself would like looked at. Advice only.
  notes.push(...new Set(track?.parts.flatMap(p=>p.notes??[])??[]));
  if(track?.partial)notes.push("片子较长，元素位置只读到 "+track.partial.toFixed(1)+" 秒，后面只看像素。可用 --range 分段。");
  // A painted canvas hides its parts from the page, so pixels must answer.
  const canvas=track?.parts.some(p=>p.rows.some(r=>p.items[r[1]]?.tag==="canvas"&&r[9]*r[10]>p.width*p.height*.3));
  if(canvas)notes.push("主画面画在 Canvas 里，只能读到其中的光标和外层元素，画布里的物件按像素判断。");
  const energy=s.diff.map(d=>d.reduce((a,b)=>a+b,0)/d.length);
  let readError;
  const [found,edges,read,contacts]=await parallel([
    ()=>findPixels(s,info,frames,!!track&&!canvas,Math.max(1,lanes-(proj?3:1))),
    async()=>!track||canvas?findRims(s.edges??await rims(info),info):[],
    async()=>!proj||opts.words?readFilm(info,energy,join(dir,tag+"00-text.jpg")).catch(e=>{readError=e;return null}):null,
    async()=>proj?contactScan(proj,opts,map,map.start+info.duration/map.slow,Math.max(60,Math.ceil(info.fps*map.slow))).catch(e=>{notes.push("字幕与光标位置未查成。"+reason(e).slice(0,160));return null}):null
  ],lanes);
  found.push(...edges);
  if(contacts)for(const c of contacts.contacts){
    const start=(c.first/contacts.fps-map.start)*map.slow,end=(c.last/contacts.fps-map.start)*map.slow;
    if(start>=0&&start<info.duration)found.push({kind:"caption",who:"光标",what:"碰到字幕「"+c.text+"」",start,end,at:start,sure:false,size:1});
  }
  const moves=[];
  if(track)for(const part of track.parts){const r=findTracks(part,map,s,info);found.push(...r.found);moves.push(...r.moves);}
  if(proj&&map.start===0&&map.slow===1)try{
    const {stdout}=await run(process.execPath,[fileURLToPath(new URL("./dom-render.mjs",import.meta.url)),proj,"--fps","60","--entry",opts.entry,"--width",String(map.width),"--height",String(map.height),"--inspect",JSON.stringify({mode:"ground"})],big),g=JSON.parse(stdout);
    if(g&&Math.abs(g.duration-info.duration)<.2){
      const phases=dragPhases(g);
      found.push(...findGround(g,phases));
      const planned=story?.scenes.filter(s=>/(?:拖[动拽]?(?:画布|白板|到下一块|到下一区)|paper\.board\s*\()/.test([s.move,s.see].join(" "))).length;
      if(planned){
        if(phases.length<planned)notes.push("分镜有 "+planned+" 幕写了拖画布，实测只看到 "+phases.length+" 次抓住纸张、带动点阵再松手滑行。请核对换区，用 paper.board({t, by:me})。");
        if(phases.length){
          const file=join(dir,tag+"00-drag.jpg");
          await sheet(info,phases.slice(0,4).flat().map(t=>Math.round(t*info.fps)),file);
          notes.push("对照抓住、带动、松开三格 "+file);
        }
      }
    }
  }catch(e){notes.push("画布怎么换话题没有查成。"+String(e.stderr||e.message).trim().split("\n").at(-1).slice(0,160))}
  if(proj&&existsSync(join(proj,opts.entry))&&/dataset\.todo|\/\/ 占位/.test(readFileSync(join(proj,opts.entry),"utf8")))notes.push("页面里还有起步用的占位，换成片子里真的东西再给人看。");
  // The moves a style made are on record. A long wait after the last one is worth a look, even over a drifting ground.
  if(proj&&map.start===0&&map.slow===1){
    const made=((json(join(dir,"events.json"))||json(join(proj,"out/events.json")))?.events??[]).filter(e=>e.kind==="style-move"),last=Math.max(...made.map(e=>e.tEnd)),wait=info.duration-last;
    const calm=[];if(made.length)for(let i=Math.ceil(last*s.fps);i+s.fps<=energy.length;i+=Math.round(s.fps))calm.push(energy.slice(i,i+Math.round(s.fps)).reduce((a,b)=>a+b,0)/s.fps);
    if(made.length&&wait>4&&wait>info.duration*.3&&calm.length&&Math.max(...calm)<.4)found.push({kind:"still",who:"片尾",what:"最后一个动作 "+last.toFixed(1)+" 秒就做完了，后面 "+wait.toFixed(1)+" 秒没有新东西",fix:"片长能改就缩短，片长定死了就把动作拉开，让最后一处落在片尾前两三秒",start:last,end:info.duration,at:Math.min(info.duration-.1,last+wait/2),sure:false,size:1});
  }
  const cues=proj&&json(join(proj,"cues.json"));
  // A trial mixes its own effects track. A finished film has the one it was delivered with.
  const trial=existsSync(join(dir,"stem.wav"))&&basename(video)==="now.mp4",place=trial?dir:proj&&join(proj,"out"),stem=proj&&[join(place,trial?"stem.wav":"sfx-stem.wav")].find(existsSync);
  if(info.audio||cues?.events?.length)found.push(...findSound({s,moves,map,cues,duration:info.duration,
    wave:map.start===0&&map.slow===1&&stem?await sound(stem):info.audio?await sound(video):null,notes}));
  let heard=null;
  if(info.audio||cues?.events?.length)try{
    heard=soundPicture({proj,film:video,hasAudio:info.audio,cues,stem,used:place&&json(join(place,"audio-used.json")),events:place&&json(join(place,"events.json"))?.events,
      vo:opts.vo&&resolve(opts.vo),map,duration:info.duration,energy,fps:s.fps,turns:turns(s,moves,info.duration),onTime:cues?.auto===true&&!!cues.fromMoves,out:join(dir,tag+"00-sound.png")});
  }catch(e){notes.push("声音图没有画出来。"+String(e.message).slice(0,200))}
  // Words can only be measured from the picture when there is no page to ask.
  if(read?.note)notes.push(read.note);
  if(readError)notes.push("屏上的字没有检查成。"+String(readError.message).slice(0,160));
  // The sound sheet already answers this for a film on its own.
  const going=notes.some(n=>n.startsWith("声轨里有连续的"));
  if(heard?.heard)notes.splice(0,notes.length,...notes.filter(n=>!n.startsWith("声轨里有连续的")));
  if(!proj&&!info.audio)notes.push("这条片子没有声音。");
  // Part of a film has no opening and no shape of its own.
  if(map.start===0&&map.slow===1&&!opts.range){
    const talk=!!opts.vo||!!proj&&["talk.json","assets/talk.json"].some(f=>existsSync(join(proj,f)))||!!track?.parts.some(p=>Object.values(p.items).some(i=>i.talk))||going&&!cues?.events?.length;
    let stage={lens:null,found:[]},scene=null;
    if(proj&&!canvas)try{scene=JSON.parse((await run(process.execPath,[fileURLToPath(new URL("./dom-render.mjs",import.meta.url)),proj,"--entry",opts.entry,"--width",String(map.width),"--height",String(map.height),"--inspect",JSON.stringify({mode:"scene"})],big)).stdout);stage=findStaging(scene,{talk,lens:track?.parts[0].lens??null})}
    catch(e){notes.push("镜头和淡入淡出没有查成。"+reason(e).slice(0,160))}
    found.push(...stage.found);
    // A sheet laid out by the page's own landings is on time by definition, and the camera's slow drift is no crawl.
    const byMoves=cues?.auto===true&&!!cues.fromMoves;
    for(let i=found.length;i--;)if(found[i].kind==="sound"&&byMoves||found[i].kind==="crawl"&&stage.driven)found.splice(i,1);
    const pace=findPace(s,info,{talk,lens:track?.parts[0].lens??stage.lens,line:stage.camera});
    for(const f of pace.filter(f=>f.kind==="flat"))for(let i=found.length;i--;)if(["still","idle"].includes(found[i].kind)&&f.calm.some(([a,b])=>found[i].start<b&&found[i].end>a))found.splice(i,1);
    found.push(...pace);
    // A dark style someone chose is not a dark scene.
    const source=proj?existsSync(join(proj,opts.entry))?readFileSync(join(proj,opts.entry),"utf8"):"":"",solid=proj?canvas||/\.real\(|S\.place\(/.test(source):null;
    if(solid!==false||!existsSync(join(proj,"oil-style.js")))found.push(...findLight(s,info.duration,{solid}));
    const way=proj&&readDirection(proj);
    const off=way&&proj&&offPlan(way,source,{solid,styled:existsSync(join(proj,"oil-style.js"))});if(off)notes.push(off);
    // What sets a finished film apart is what is heard. A silent bed or silent hands are said, never left to be noticed.
    if(proj&&!talk){const cue=json(join(proj,"cues.json"));
      if(!cue?.music)notes.push("没有配乐。在 cues.json 写 "+JSON.stringify({music:{track:"window-sketch",peakAt:beatsOf(proj,opts.entry)?.高潮??+(info.duration*.55).toFixed(1)}})+"，曲子用 node kit/oil.mjs audio music-search 按情绪挑，peakAt 是画面最高潮那一秒。有意不要就不用管。");
      if(!cue?.events?.length)notes.push("画面里的动作都没有声音。用 F 写的动作自己带声音，自己写的动画在落地、按下、亮起那一刻补 F.sound(秒, \"wood-set\")。")}
    if(way?.problems.length&&!way.old)notes.push("导演那一页还差："+way.problems.join("；")+"。");
    // The shape of the whole: does it build, does it stop, does the music know.
    const m=paceOf(s),beats=proj?beatsOf(proj,opts.entry):null,arc=[...findShape(m,info.duration,{talk,beats}),...findSlides(scene,m,{talk})];
    if(proj&&cues?.music&&!talk)try{const q=audio.fitMusic(proj,cues.music,info.duration),l=audio.loudness(audio.musicFile(proj,q)),off=(q.inSec??0)-(q.at??0),part=t=>q.sections?.find(x=>t>=x.from&&t<x.to)?.db??0;arc.push(...findClimax(m,info.duration,(a,b)=>l.level(a+off,b+off)+part((a+b)/2),{beats,music:cues.music}))}catch{/* the mixer already reports music it cannot read */}
    found.push(...arc);
  }
  // How the film is staged is one kind of advice, a broken moment another. Neither may push the other off the list.
  const STAGING=["fade","far","small","hold","even","wordy","crowd","jargon","told","level","beat","slide","music","dim","glare"],all=merge(found),broken=all.filter(f=>!STAGING.includes(f.kind)),kept=new Set([...broken.slice(0,Number(opts.max)),...all.filter(f=>STAGING.includes(f.kind)).slice(0,4)]),list=[...all.filter(f=>kept.has(f)),...all.filter(f=>!kept.has(f))],shown=list.slice(0,kept.size);
  // Even a clean film has a fastest moment and joins worth one look.
  const usual=[];
  for(const f of energy.map((e,i)=>[e,i]).sort((a,b)=>b[0]-a[0])){
    if(usual.length>=2||f[0]<1.5)break;
    const t=f[1]/s.fps;
    if([...list,...usual].every(o=>t<o.start-.4||t>o.end+.4))usual.push({kind:"usual",at:t,start:Math.max(0,t-.1),end:Math.min(info.duration,t+.25)});
  }
  const pictures=[...shown,...usual];
  await pool(pictures,lanes,async(f,i)=>{
    f.image=join(dir,`${tag}${String(i+1).padStart(2,"0")}-${f.at.toFixed(2)}s-${f.kind}.jpg`);
    f.box=zoom(f,info);
    f.frames=await sheet(info,choose(f,s.fps,s.count),f.image,{box:f.box,mark:[Math.round(f.at*s.fps)]});
  });
  if(!s.overview)await sheet(info,overviewFrames(info,proj,s.count),over);
  return {video,project:proj||null,duration:info.duration,fps:s.fps,width:info.width,height:info.height,measured:!!track,overview:over,sound:heard,read,contacts,
    findings:shown,more:list.slice(shown.length).map(({kind,at,what})=>({kind,at,what})),usual,moves:moves.sort((a,b)=>b.path-a.path).slice(0,12),notes,
    seconds:+((performance.now()-started)/1000).toFixed(1),energy};
}

function report(r){
  const L=[];
  L.push(`# 看片结果 · ${r.name||basename(r.video)}`,"",
    `${r.duration.toFixed(2)} 秒，${r.width}×${r.height}，每秒 ${+r.fps.toFixed(2)} 帧。${r.measured?"已从工程读取元素位置，速度和遮挡是实测。":r.project?"只看了像素，没有元素位置，所以查不出遮挡和细边，请多看几眼图。":"只有成片，全部从画面和声音里量出来。谁压住谁、内容对不对，要自己看图。"}`,
    ...(r.head?[r.head]:[]),`先看整体：${r.overview}`,"",...soundReport(r.sound),...(r.read?.bad?["## 屏上的字",...(r.read.image?["先看这张："+r.read.image]:[]),...(r.read.bad.length?r.read.bad.map((b,i)=>`${i+1}. ${b.what}。先试：${b.fix}。`):[r.read.lines?"大小和停留时间都没有量出问题。":"没有认出字。"]),""]:[]));
  L.push(r.findings.length?`## 值得怀疑的 ${r.findings.length} 处`:"## 没有找到可疑时刻","");
  r.findings.forEach((f,i)=>{
    const k=KINDS[f.kind];
    L.push(`### ${i+1}. ${sec(f.start)}${f.end-f.start>.03?" 到 "+sec(f.end):""} · ${f.sure?"像是":"请看这几帧，可能是"}${k.name}`,
      `- 对象：${f.who||"画面区域"}`,`- 现象：${f.what}`,...(f.also||[]).map(a=>`- 同一时刻还有：${a}`),
      `- 多半是：${f.why||k.why}`,`- 先试：${f.fix||k.fix}`,...(f.line?["- 照抄，放进页面脚本里，在 renderAt 前面：","","```js",...f.line,"```",""]:[]),...(k.ok?[`- 可以不改：${k.ok}`]:[]),`- 图：${f.image}`,"");
  });
  if(r.more.length)L.push(`另有 ${r.more.length} 处较轻，没有出图：`+r.more.slice(0,12).map(m=>sec(m.at)+" "+KINDS[m.kind].name).join("，"),"");
  if(r.usual.length)L.push("## 照例看一眼","工具没看出问题，只因为这里动得最快。",...r.usual.map(u=>`- ${sec(u.at)} ${u.image}`),"");
  if(r.moves.length)L.push("## 动得最多的元素","| 元素 | 时段 | 走了多远 | 第 1 帧 | 最快在 | 走完九成用时 |","| --- | --- | --- | --- | --- | --- |",
    ...r.moves.slice(0,8).map(m=>`| ${m.who.replaceAll("|","/")} | ${m.start.toFixed(2)}–${m.end.toFixed(2)} 秒 | ${Math.round(m.path)} 像素 | ${Math.round(m.first/m.path*100)}% | ${Math.round(m.peak*100)}% 处 | ${Math.round(m.ninety*100)}% |`),"");
  for(const n of r.notes)L.push("说明："+n);
  L.push("时间码在每格上方，黄色是出问题的那一帧。看完图再决定改不改"+(r.project?"，改法见 references/debugging.md。":"。"));
  return L.join("\n");
}

// Every fault can be cured by moving less. Say so when that is what happened.
function calmer(A,B){
  const sum=r=>r.energy.reduce((a,b)=>a+b,0)/r.fps/r.duration,a=sum(A),b=sum(B);
  return a>.05&&b<a*.85?`注意：改完整条片子静了 ${Math.round((1-b/a)*100)}%。先看是不是把有劲的动作改小、改慢了。是的话放回去，只补出毛病的那几帧。`:"";
}
// Same start, first at normal speed, then slow, so a change is felt and seen.
async function compare(a,b,opts,dir,ra,rb){
  const A=ra||await watch(a,opts.projA,opts,join(dir,"before")),B=rb||await watch(b,opts.projB,opts,join(dir,"after"));
  const ia=probe(a),ib=probe(b),end=Math.min(ia.duration,ib.duration);
  let times=opts.at?.split(",").map(Number);
  if(times&&times.some(t=>!(t>=0&&t<Math.max(ia.duration,ib.duration))))throw Error("--at 超出片长");
  if(!times){
    const n=Math.min(A.energy.length/A.fps,B.energy.length/B.fps),gap=[];
    for(const f of [...A.findings,...B.findings])gap.push(f.at);
    for(let t=0;t<n;t+=.05){/* moments where the versions move differently */
      const e=(r)=>r.energy[Math.min(r.energy.length-1,Math.round(t*r.fps))];gap.push([Math.abs(e(A)-e(B)),t]);}
    const seeds=[...gap.filter(x=>!Array.isArray(x)),...gap.filter(Array.isArray).sort((x,y)=>y[0]-x[0]).filter(x=>x[0]>.5).map(x=>x[1])];
    times=[];
    const faults=A.findings.length+B.findings.length;
    seeds.forEach((t,i)=>{if(times.length<(i<faults?6:4)&&t<end&&times.every(o=>Math.abs(o-t)>(i<faults?.12:.45)))times.push(t)});
    if(!times.length)times=[end/2];
    times.sort((x,y)=>x-y);
  }
  const [la,lb]=opts.labels.split(",");
  const wide=ia.width>=ia.height,w=wide?880:480,h=Math.round(w*ia.height/ia.width/2)*2,hb=Math.round(w*ib.height/ib.width/2)*2,tall=Math.max(h,hb);
  // Whole clips play twice. Long films slow down only around the key moments.
  const spans=end<=10?[[0,end]]:times.map(t=>[Math.max(0,t-.6),Math.min(end,t+.9)]);
  const video=join(dir,"compare.mp4"),chain=[],joins=[];
  const cut=(i,k,[x,y],slow,h)=>`[${i}:v]trim=${x}:${y},setpts=${slow}*(PTS-STARTPTS),fps=60,scale=${w}:${h},pad=${w}:${tall+44}:0:44:color=0x15171a,${text((i?lb:la)+(slow>1?`  慢放 ${slow} 倍  从 ${x.toFixed(2)} 秒`:"  原速"),"fontcolor="+(i?"0x8fe3a8":"0xff9d8a")).replace("fontsize=17","fontsize=24")},setsar=1[${i?"r":"l"}${k}]`;
  [...spans.map(s=>[s,1]),...spans.map(s=>[s,4])].forEach(([s,slow],k)=>{chain.push(cut(0,k,s,slow,h),cut(1,k,s,slow,hb),`[l${k}][r${k}]hstack=inputs=2[c${k}]`);joins.push(`[c${k}]`)});
  const movie=run("ffmpeg",["-y","-v","error","-i",a,"-i",b,"-filter_complex",chain.join(";")+";"+joins.join("")+`concat=n=${joins.length}:v=1:a=0[v]`,"-map","[v]","-an","-c:v","libx264","-preset","veryfast","-crf","20","-pix_fmt","yuv420p","-movflags","+faststart",video],big);
  if(lanes===1)await movie;
  const sheets=await pool(times,Math.min(lanes,2),async(t,i)=>{
    const near=[...A.findings,...B.findings].find(f=>Math.abs(f.at-t)<.02),half=near&&near.end-near.start>.15?(near.end-near.start)/2+.05:.07;
    const mid=near?(near.start+near.end)/2:t,row=async(info,name)=>{
      const n=wide?8:6,list=Array.from({length:n},(_,j)=>Math.min(Math.floor(info.duration*info.fps)-1,Math.max(0,Math.round((mid-half+2*half*j/(n-1))*info.fps))));
      const out=join(dir,`.${name}-${i}.jpg`),file=await sheet(info,list,out,{mark:[Math.round(t*info.fps)]});return [out,file.length];};
    const [[x],[y]]=await parallel([()=>row(ia,"a"),()=>row(ib,"b")],lanes),out=join(dir,`compare-${i+1}-${t.toFixed(2)}s.jpg`);
    const band=(i,s,c)=>`[${i}:v]pad=max(iw\\,1160):ih+34:0:34:color=0x0b0c0e,${text(s,"fontcolor="+c)}[s${i}]`;
    await run("ffmpeg",["-y","-v","error","-i",x,"-i",y,"-filter_complex",band(0,la,"0xff9d8a")+";"+band(1,lb,"0x8fe3a8")+";[s1][s0]scale2ref=w=iw:h=ow/mdar[t1][t0];[t0][t1]vstack[v]","-map","[v]","-frames:v","1","-q:v","3",out],big);
    rmSync(x);rmSync(y);return out;
  });
  await movie;
  const same=(f,list)=>list.some(g=>g.kind===f.kind&&Math.abs(g.at-f.at)<(/jump|cut|back/.test(f.kind)?.12:.35)),label=f=>`${sec(f.at)} ${KINDS[f.kind].name}（${f.who||"画面区域"}）`;
  const gone=A.findings.filter(f=>!same(f,B.findings)),kept=B.findings.filter(f=>same(f,A.findings)),added=B.findings.filter(f=>!same(f,A.findings));
  const L=["# 前后对比","",`改前 ${A.findings.length} 处可疑，改后 ${B.findings.length} 处。`,
    `- 不再报：${gone.map(label).join("；")||"无"}`,`- 还在：${kept.map(label).join("；")||"无"}`,`- 新出现：${added.map(label).join("；")||"无"}`,
    ...(calmer(A,B)?[calmer(A,B)]:[]),
    "不再报不等于变好了。看下面的对照图，确认同一时刻真的顺了，也没有把动作改没。",
    `对比片：${video}`,...sheets.map(s=>"对照图："+s)];
  return {text:L.join("\n"),video,sheets,gone,kept,added,A,B};
}

function newest(proj){return ["out/final.mp4","out/range.mp4","out/draft.mp4"].map(p=>join(proj,p)).filter(existsSync).sort((a,b)=>statSync(b).mtimeMs-statSync(a).mtimeMs)[0]}
// Render what the source says now. Delivered files and their records stay put.
async function current(proj,opts,dir){
  const now=join(dir,"now.mp4"),side=join(proj,"out/events.json"),keep=existsSync(side)?readFileSync(side):null,old=keep&&JSON.parse(keep).timeMap;
  const prior=json(join(dir,"events.json"))?.timeMap??old;
  const args=[proj,"--draft","--fps",opts.fps??(prior?.fpsNum&&prior?.fpsDen?prior.fpsNum+"/"+prior.fpsDen:"60"),"--out",now+".new.mp4","--entry",opts.entry];
  if(opts.workers)args.push("--workers",opts.workers);
  if(opts.ratio)args.push("--ratio",opts.ratio);
  else if(prior?.stageWidth)args.push("--width",String(prior.stageWidth),"--height",String(prior.stageHeight));
  if(opts.range)args.push("--range",opts.range);else if(opts.fresh)args.push("--fresh");
  mkdirSync(dir,{recursive:true});
  // A trial is heard as well as seen. The sheet as it stands now, not the last delivery.
  let quiet=null;
  try{quiet=followMoves(proj,["--entry",opts.entry,...(opts.ratio?["--ratio",opts.ratio]:prior?.stageWidth?["--width",String(prior.stageWidth),"--height",String(prior.stageHeight)]:[])])}
  catch(e){quiet="音效单没有排成，用的还是上一份。"+reason(e).slice(0,200)}
  if(existsSync(join(proj,"cues.json"))||opts.vo){
    const wav=join(dir,"mix.wav"),sheet=existsSync(join(proj,"cues.json"))?join(proj,"cues.json"):null;
    try{
      if(!sheet)throw Error("有原声还要一份 cues.json，没有音效就写空的 events");
      await run(process.execPath,[fileURLToPath(new URL("./audio-kit.mjs",import.meta.url)),sheet,wav,"--sfx-stem",join(dir,"stem.wav"),...(opts.vo?["--vo",resolve(opts.vo)]:[])],big);
      args.push("--audio",wav);
    }catch(e){quiet="声音没有混成，这一段是静音的。"+String(e.stderr||e.message).split("\n").find(l=>/Error/.test(l))?.trim().slice(0,200)}
  }
  let segments;
  try{segments=JSON.parse((await run(process.execPath,[fileURLToPath(new URL("./dom-render.mjs",import.meta.url)),...args],big)).stdout).segments}
  finally{
    if(existsSync(side))copyFileSync(side,join(dir,"events.json"));
    if(keep)writeFileSync(side,keep);else rmSync(side,{force:true});
  }
  // An unchanged render keeps the earlier version as the baseline.
  const same=existsSync(now)&&sha(now)===sha(now+".new.mp4");
  if(existsSync(now)&&!same)renameSync(now,join(dir,"previous.mp4"));
  renameSync(now+".new.mp4",now);
  return {now,same,quiet,segments};
}

async function main(){
  const {values:o,positionals:p}=parseArgs({allowPositionals:true,options:{help:{type:"boolean",short:"h"},range:{type:"string"},at:{type:"string"},ratio:{type:"string"},vo:{type:"string"},style:{type:"string"},
    contacts:{type:"boolean"},fps:{type:"string"},workers:{type:"string"},jobs:{type:"string"},seams:{type:"boolean"},cursor:{type:"string"},entry:{type:"string",default:"index.html"},max:{type:"string",default:"8"},out:{type:"string"},json:{type:"boolean"},fresh:{type:"boolean"},name:{type:"string"},labels:{type:"string",default:"改前,改后"}}});
  if(o.help||!p.length){console.log(USAGE);process.exitCode=p.length||o.help?0:1;return}
  const isFilm=f=>/\.(mp4|mov|m4v|webm)$/i.test(f);
  for(const f of p)if(!existsSync(f))throw Error("找不到 "+f);
  if(!(Number(o.max)>=1))throw Error("--max 至少为 1");
  const [x,y]=p.map(f=>resolve(f));
  o.workers=workerCount(o);
  lanes=Math.min(await checkLanes(),Number(o.workers??8));
  if(o.contacts){
    if(isFilm(x)||y)throw Error("--contacts 需要一个工程目录");
    const [start,end]=o.range?o.range.split("..").map(Number):[0];
    if(o.range&&!(start>=0&&end>start))throw Error("--range 写成 起..止");
    const previous=json(join(x,"out/events.json"))?.timeMap;
    const size=!o.ratio&&previous?.stageWidth?{width:previous.stageWidth,height:previous.stageHeight}:{};
    const result=await contactScan(x,o,{start,...size},end,o.fps);
    console.log(o.json?JSON.stringify(result):result.lines.join("\n")||"未发现光标与字幕重叠");
    return;
  }
  if(o.seams){
    if(!isFilm(x)||y)throw Error("--seams 需要一条成片");
    return inspectSeams(probe(x),o,sheet);
  }
  if(o.cursor)throw Error("--cursor 配合 --seams 使用");
  if(y&&isFilm(x)&&isFilm(y)){
    const dir=resolve(o.out||join(dirname(y),"look-"+basename(y,extname(y))));mkdirSync(dir,{recursive:true});
    const c=await compare(x,y,o,dir);
    writeFileSync(join(dir,"look.md"),c.text+"\n\n"+report(c.B));console.log(c.text+"\n\n改后逐条："+join(dir,"look.md"));return;
  }
  let film=isFilm(x)?x:null,proj=film?y:x,guessed=false;
  // A film usually lies in its project or in the project's out folder.
  if(film&&!proj)for(const d of [dirname(film),dirname(dirname(film))])if(!proj&&existsSync(join(d,o.entry))&&/__kit__/.test(readFileSync(join(d,o.entry),"utf8"))){proj=d;guessed=true}
  if(proj&&!existsSync(join(proj,o.entry)))throw Error("工程里没有 "+o.entry);
  o.words=!!film;
  const dir=resolve(o.out||(film?join(dirname(film),"look-"+basename(film,extname(film))):join(proj,"out/look")));
  let fresh=null;
  if(!film){fresh=await current(proj,o,dir);film=fresh.now}
  else if(o.range){
    const [a,b]=o.range.split("..").map(Number);if(!(a>=0&&b>a))throw Error("--range 写成 起..止");
    mkdirSync(dir,{recursive:true});const part=join(dir,"range.mp4");
    await run("ffmpeg",["-y","-v","error","-ss",String(a),"-i",film,"-t",String(b-a),"-c:v","libx264","-crf","12","-preset","veryfast","-c:a","aac",part],big);
    film=part;proj=null;
  }
  const earlier=fresh&&json(join(dir,"look.json"));
  const r=await watch(film,proj,o,dir);
  if(fresh?.segments){
    const s=r.segments=fresh.segments;
    r.notes.push("沿用 "+s.reused+"/"+s.parts+" 段，实截核对 "+s.checkedPictures+" 帧。"+(s.reason||s.unsupported||""));
  }
  if(guessed)r.notes.push("用了旁边的工程 "+proj+" 来读元素位置。成片不是它渲出来的话，把成片单独放一个目录再看。");
  r.name=o.name||basename(film);
  if(Number(o.range?.split("..")[0])>0)r.head="注意：下面的时间都从所选区间开头算起，加上 "+o.range.split("..")[0]+" 秒才是全片时间。";
  let out=report(r);
  const before=join(dir,"previous.mp4");
  r.span=[o.range||"",o.ratio||"",o.entry].join("|");
  if(fresh&&!fresh.same&&existsSync(before)&&earlier?.energy&&earlier.span!==r.span)out="这次看的区间、画幅或入口和上次不同，没有做前后对比。\n\n"+out;
  else if(fresh&&!fresh.same&&existsSync(before)&&earlier?.energy){
    earlier.video=before;
    const c=await compare(before,film,o,dir,earlier,r);out=c.text+"\n\n"+out;
  }
  if(fresh){if(fresh.quiet)out=fresh.quiet+"\n\n"+out;out=(o.range?"小样：":"粗片：")+fresh.now+"\n先播放看一遍，再看下面的提醒。\n\n"+out}
  writeFileSync(join(dir,"look.md"),out+"\n");
  // One plain line each, for models that cannot open pictures.
  r.lines=r.findings.map(f=>`${sec(f.at)} · ${f.sure?"像是":"请看，可能是"}${KINDS[f.kind].name} · ${f.who} · ${f.what}`);
  writeFileSync(join(dir,"look.json"),JSON.stringify({...r,energy:r.energy.map(e=>+e.toFixed(2))}));
  console.log(o.json?JSON.stringify({ok:true,report:join(dir,"look.md"),lines:r.lines,segments:r.segments}):out);
}
// What went wrong and which line of the page, without the tool's own call stack.
export function reason(e){
  const all=String(e.stderr||e.message||e).trim().split("\n"),at=all.findIndex(l=>/^\s*(?:Uncaught )?\w*Error: /.test(l));
  const rest=(at<0?all:all.slice(at)),end=rest.findIndex((l,i)=>i&&(/^Node\.js v/.test(l)||/^\S+Error: /.test(l))),part=end<0?rest:rest.slice(0,end);
  const page=part.map(l=>l.match(/(?:127\.0\.0\.1:\d+\/)([\w./-]+\.html):(\d+)/)).find(Boolean);
  const text=part.filter(l=>l.trim()&&!/^\s+at /.test(l)).slice(0,14).join("\n").replace(/^(?:\w*Error: )+/,"").replace(/^renderAt t=[\d.]+ (?:\w*Error: )?/,"").slice(0,1400);
  return text+(page?`\n位置：${page[1]} 第 ${page[2]} 行`:"");
}
if(isMain(import.meta))
  await main().catch(e=>{console.error("看片没有完成："+reason(e)+"\n"+"用 --help 看用法。这一步不影响交付。");process.exitCode=1});
