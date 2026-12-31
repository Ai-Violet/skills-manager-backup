// A style pack may carry its own moves in motion.js. This file reads what the
// pack really implements, holds the guide to it, and writes the project copy.
import vm from "node:vm";
import {readDirection} from "./direct.mjs";
import {musicLibrary} from "./audio-sources.cjs";
import {createHash} from "node:crypto";
import {execFileSync} from "./run.cjs";
import {existsSync,readFileSync,readdirSync,writeFileSync} from "node:fs";
import {basename,join} from "node:path";
import {fileURLToPath} from "node:url";
import {absolute,inspect} from "./local-path.mjs";

export const FILE="motion.js",CLIP="signature.mp4",COPY="oil-style.js";
const NAME=/^[a-z][A-Za-z0-9]*$/;

// Runs in the page, once, before any move is made.
// The first style is the page's own: plain calls follow it. Later ones only speak for themselves.
function install(G,meta){
  const plain=x=>x!==null&&typeof x==="object"&&(Object.getPrototypeOf(x)===Object.prototype||Object.getPrototypeOf(x)===null);
  if(!G)throw Error(meta.id+" 的动作要放在 oil-runtime.js 后面载入");
  const first=!G.styled;
  if(first){Object.defineProperty(G,"bare",{value:{...G}});G.styles={}}
  if(G.styles[meta.id])throw Error("风格 "+meta.id+" 载入了两次");
  // A later style works on its own copy of the tools, untouched by the manners of the first.
  const K=first?G:Object.create(G);
  if(!first)for(const [k,v] of Object.entries(G.bare))if(G[k]!==v)K[k]=v;
  window.OilStyle={define(spec){
    if(spec.id!==meta.id)throw Error("风格编号不一致 "+spec.id);
    // Ordinary calls take on the style's manners. Anything written out by the page wins.
    for(const [key,extra] of Object.entries(spec.defaults||{})){
      const [path,at]=key.split("@"),[space,name]=path.split("."),raw=K[space]?.[name];
      if(typeof raw!=="function")throw Error("底座里没有 "+path);
      K[space]={...K[space],[name](...args){
        const i=at!==undefined?Number(at):args.length&&plain(args.at(-1))?args.length-1:args.length;
        args[i]={...extra,...args[i]};
        return raw.apply(this,args);
      }};
    }
    // The pack also decides what may move between shots.
    const handoffs=meta.tokens?.motion?.handoffs;if(first&&handoffs)K.cuts?.use(handoffs);
    const S={id:meta.id,tokens:meta.tokens},count={},shared=spec.shared?.(K,S)||{};
    for(const [name,make] of Object.entries({...spec.parts,...spec.moves}))S[name]=(...args)=>{
      K.language?.hear(args); // so words the style supplies match the ones it was given
      const out=make({K,S,...shared},...args),c=out?.clock;
      const sound=args.at(-1)?.sound;
      if(c&&out.sounds?.length&&meta.tokens.audio?.shotSounds&&sound!=null&&sound!==true){
        const own=typeof sound==="string"?{sample:sound}:sound;
        if(sound===false)out.sounds=[];
        else if(own.sample||own.type)out.sounds=out.sounds.map(({sample,type,...s})=>({...s,...own}));
      }
      // Each move knows when it lands, so the sound sheet can be read from it.
      if(c&&out.sounds?.length)K.events?.register({id:meta.id+"-"+name+"-"+(count[name]=(count[name]||0)+1),kind:"style-move",subject:name,layer:"authored",
        tStart:Math.max(0,c.start),tEnd:Math.max(c.start,c.settle??c.start),attributes:{sounds:out.sounds}});
      return out;
    };
    S.signature=S[spec.signature];
    G.styles[meta.id]=Object.freeze(S);if(first)G.styled=S;
  }};
}

// Names come from the code itself, so the guide has nothing else to match.
export function readMotion(dir){
  const file=join(dir,FILE);
  if(!inspect(file)?.isFile())return null;
  const source=readFileSync(file,"utf8");
  let spec;
  const box={OilStyle:{define(s){if(spec)throw Error("OilStyle.define 只能调用一次");spec=s}},Object,Math,JSON,Number,String,Array};
  try{vm.runInNewContext(source,box,{filename:basename(dir)+"/"+FILE,timeout:2000})}
  catch(e){throw Error(FILE+" 读不了："+e.message)}
  if(!spec)throw Error(FILE+" 没有调用 OilStyle.define");
  return {source,spec,moves:Object.keys(spec.moves||{}),parts:Object.keys(spec.parts||{})};
}

export function checkMotion(dir,pack,guide,siblings=[],official=false){
  const errors=[];
  let motion;
  try{motion=readMotion(dir)}catch(e){return {errors:[e.message],motion:"broken"}}
  // An official pack always brings its moves. One made by the user may stay prose.
  if(!motion)return {errors:official?["官方风格必须自带动作，缺少 "+FILE]:errors,motion:"none"};
  const {source,spec,moves,parts}=motion,all=[...moves,...parts];
  if(spec.id!==pack.id)errors.push(`${FILE} 的 id 是 ${spec.id}，风格是 ${pack.id}`);
  if(!moves.includes(spec.signature))errors.push(`招牌动作 ${spec.signature} 没有实现`);
  const named=pack.motion?.primaryTransition?.value;
  if(named!==spec.signature)errors.push(`style.tokens.json 的招牌动作写的是 ${named}，代码里是 ${spec.signature}`);
  for(const n of all)if(!NAME.test(n)||["id","tokens","signature"].includes(n))errors.push("名字不能用 "+n);
  for(const n of new Set(all.filter((x,i)=>all.indexOf(x)!==i)))errors.push("名字重复 "+n);
  for(const [group,list] of Object.entries({moves:spec.moves,parts:spec.parts}))for(const [n,f] of Object.entries(list||{}))if(typeof f!=="function")errors.push(`${group}.${n} 不是函数`);
  errors.push(...fontFaults(dir,spec.fonts));
  const used=new Set([...guide.matchAll(/\bS\.([A-Za-z]\w*)/g)].map(m=>m[1]).filter(n=>!["id","tokens","signature"].includes(n)));
  for(const n of used)if(!all.includes(n))errors.push(`VIDEO_STYLE.md 写了 S.${n}，代码里没有`);
  for(const n of all)if(!used.has(n))errors.push(`代码里有 ${n}，VIDEO_STYLE.md 没有写 S.${n}`);
  if(/Math\.random|Date\.now|performance\.now|setTimeout|setInterval|requestAnimationFrame|\bfetch\(|XMLHttpRequest|\bimport\b|https?:\/\/(?!www\.w3\.org)/.test(source.replace(/\/\/.*$/gm,"")))
    errors.push(FILE+" 只能按 t 算画面，不能用随机数、时钟、网络或外部文件");
  for(const id of siblings)if(id!==pack.id&&new RegExp("[\"'`/]"+id+"\\b").test(source))errors.push(FILE+" 引用了另一套风格 "+id);
  const clip=join(dir,CLIP);
  if(!inspect(clip)?.isFile())errors.push("缺少招牌动作样片 "+CLIP);
  else try{
    const sec=Number(execFileSync("ffprobe",["-v","error","-show_entries","format=duration","-of","csv=p=0",clip],{encoding:"utf8"}));
    if(!(sec>=2.5&&sec<=20))errors.push(`${CLIP} 应为 3 到 20 秒，现在 ${sec.toFixed(1)} 秒`);
  }catch{errors.push(CLIP+" 无法播放")}
  return {errors,motion:{signature:spec.signature,moves,parts}};
}

// Fonts a style brings along. The bytes go into the page copy, so words measure the same on every machine from the first line.
const FONT=/^fonts\/[\w-]+\.woff2$/;
function fontFaults(dir,fonts=[]){
  return fonts.flatMap(f=>!FONT.test(f.file??"")||!f.family?["字体要写 file:\"fonts/名字.woff2\" 和 family"]:inspect(join(dir,f.file))?.isFile()?[]:["缺少字体 "+f.file]);
}
function fontBytes(dir,fonts=[]){
  if(!fonts.length)return "";
  const bad=fontFaults(dir,fonts);if(bad.length)throw Error(bad.join("；"));
  const rows=fonts.map(f=>`add(${JSON.stringify(f.family)},${JSON.stringify({weight:f.weight??"400",style:f.style??"normal"})},"${readFileSync(join(dir,f.file)).toString("base64")}");`);
  return `// 下面全是字体数据，不用读。\n(()=>{const add=(name,how,data)=>document.fonts.add(new FontFace(name,Uint8Array.from(atob(data),c=>c.charCodeAt(0)),how));\n${rows.join("\n")}\n})();\n`;
}

function bundle(dir,pack){
  const motion=readMotion(dir);
  if(!motion)return null;
  const head=`// ${pack.title??pack.id} 的动作与参数，由 node kit/oil.mjs style use 写入。不要手改，更新风格后重跑这条命令。\n`;
  return head+`(${install})(window.OilKit,${JSON.stringify({id:pack.id,tokens:pack})});\n`+motion.source.trimEnd()+"\ndelete window.OilStyle;\n"+fontBytes(dir,motion.spec.fonts);
}
// Which style a project already carries. The first one is its own.
export const carriedStyle=project=>{const f=join(absolute(project),COPY);return existsSync(f)?readFileSync(f,"utf8").match(/\(window\.OilKit,\{"id":"([^"]+)","tokens":/)?.[1]??null:null};
// One project may carry several styles. The first is the one plain calls and the final check follow.
export function useStyle(project,dirs,packs){
  const root=absolute(project);
  if(!inspect(root)?.isDirectory())throw Error("找不到工程目录 "+project);
  const dir=dirs[0],pack=packs[0],texts=dirs.map((d,i)=>bundle(d,packs[i])),text=texts.every(Boolean)&&texts.join("\n");
  if(new Set(packs.map(p=>p.id)).size<packs.length)throw Error("同一套风格写了两次");
  if(!text&&packs.length>1)throw Error(packs[texts.findIndex(t=>!t)].id+" 没有自带动作，不能和别的风格一起载入");
  if(!text)return {ok:true,style:pack.id,file:null,note:"这套风格还没有自带动作，按 VIDEO_STYLE.md 用底座动作制作。"};
  const file=join(root,COPY),old=existsSync(file)?readFileSync(file,"utf8"):null;
  if(old!==null&&!old.includes("style use"))throw Error(COPY+" 不是这条命令写的，先改名");
  // A project made with an older version of the style carries that version with it. If its page still calls
  // moves the new version dropped, replacing the file would break the film, so the old one stays.
  if(old!==null){
    const previous=[...old.matchAll(/\(window\.OilKit,\{"id":"([^"]+)","tokens":/g)].map(m=>m[1]);
    if(packs.some(p=>p.audio?.shotSounds)&&!old.includes('"shotSounds":')&&
      previous.length===packs.length&&packs.every((p,i)=>p.id===previous[i]))
      return {ok:true,style:pack.id,file,kept:true,note:"沿用这个工程原有的动作和声音。要换新版，先把 oil-style.js 改名再运行 style use。"};
    const has=(t,n)=>new RegExp("^ {2,6}"+n+"\\(","m").test(t),pages=readdirSync(root).filter(f=>/\.(html|m?js)$/.test(f)&&f!==COPY).map(f=>readFileSync(join(root,f),"utf8")).join("\n");
    const gone=[...new Set([...pages.matchAll(/\.([a-z][A-Za-z0-9]*)\s*\(/g)].map(m=>m[1]))].filter(n=>has(old,n)&&!has(text,n));
    if(gone.length)return {ok:true,style:pack.id,file,kept:true,note:`这个工程是用旧版${pack.title??pack.id}做的，页面里的 ${gone.join("、")} 新版已经没有了，所以 ${COPY} 原样留着，照常改、照常出片就行。用户想换成新样子，才把 ${COPY} 挪走，重跑这条命令，再照新的 VIDEO_STYLE.md 重做画面。`};
  }
  writeFileSync(file,text);
  const {signature,moves,parts}=checkMotion(dir,pack,"").motion;
  return {ok:true,style:pack.id,file,signature,moves,parts,
    page:[`<script src="/__kit__/oil-runtime.js"></script>`,`<script src="${COPY}"></script>`,...(packs.length>1?packs.map((p,i)=>`const ${"ABCDEFGH"[i]??"S"+i}=OilKit.styles["${p.id}"]`):["const S=OilKit.styled"])],
    ...(packs.length>1?{others:packs.slice(1).map((p,i)=>({style:p.id,...checkMotion(dirs[i+1],p,"").motion})),note:`指针、标题这些普通动作和最后的核对都跟 ${pack.id} 走，另外几套不核对。`}:{})};
}
// Prefer a complete take. Only repeat the longest recording when none covers the film.
export function styleMusic(audio,duration,choice){
  if(choice===false)return false;
  if(choice)return {track:choice};
  const ids=audio?.tracks?.value;
  if(!Array.isArray(ids)||!ids.length)return;
  const tracks=musicLibrary().filter(t=>ids.includes(t.id)).sort((a,b)=>a.durationSec-b.durationSec);
  const song=tracks.find(t=>t.durationSec>=duration)??tracks.at(-1);
  if(song)return {track:song.id,...(song.durationSec<duration?{loop:true}:{})};
}
// Sound times come from the moves themselves, never from a guess.
// What each weight sounds like when nothing on screen has a voice of its own.
const VOICES={tap:{sample:"ctrl-key"},mid:{sample:"enter-key"},hit:{sample:"tape-switch"},sweep:{sample:"silk-swipe"}};
const DRAWN={sweep:"~",tap:".",mid:"o",hit:"!",tail:"'",word:"*",land:"#"};
// Out of dead silence the first thing heard is small, hard and bright, whatever the thing itself sounds like.
const CRISP=VOICES.hit;
// A run that is heading somewhere climbs a scale, so the ear knows something is about to happen.
const CLIMB=[1,9/8,5/4,3/2,5/3,2];
// With a rhythm on the page, its marks decide when anything sounds and how heavily. A move that
// lands on a mark lends it its timbre. Whatever is off the marks stays silent: that is the rest.
function scored(lines,sounds,accent){
  const {voices={},tone}=lines[0],all=lines.flatMap(l=>l.marks.map(m=>m.at)).sort((a,b)=>a-b),events=[],hush=[],used=new Set(),tips=[];
  for(const {name,marks,slot} of lines){
    const words=marks.filter(m=>m.kind==="word").map(m=>m.at),land=marks.find(m=>m.kind==="land")?.at,first=words[0]??land,before=all.filter(t=>t<first-1e-6).at(-1);
    let string=null;
    // Three or more in a row on the way to something heavy, or to silence, climb. Taps that lead nowhere stay level.
    const climb=[];marks.forEach((m,i)=>{if(m.kind!=="tap"||marks[i-1]?.kind==="tap")return;let j=i;while(marks[j]?.kind==="tap")j++;if(j-i>2&&["hit","hush","land"].includes(marks[j]?.kind))climb.push(marks.slice(i,j))});
    const step=m=>{const run=climb.find(r=>r.includes(m));return run&&CLIMB[Math.round(run.indexOf(m)/(run.length-1)*Math.min(CLIMB.length-1,run.length-1))]};
    marks.forEach((m,i)=>{
      if(m.kind==="hush"){hush.push([m.at,m.until]);return}
      if(["word","land","tail"].includes(m.kind))return;
      let near=-1;sounds.forEach((s,j)=>{if(!used.has(j)&&Math.abs(s.at-m.at)<=.07&&(near<0||Math.abs(s.at-m.at)<Math.abs(sounds[near].at-m.at)))near=j});
      let own=near>=0?sounds[near]:null;if(own)used.add(near);
      // With a style palette the mark supplies only missing sounds. Keep the
      // timbre chosen on the move, even for the first hit after a rest.
      if(!accent){
        if(own&&m.kind==="tap"&&marks.filter(x=>x.kind==="tap").length>3){string??={...own};own={...string,at:m.at}}
        if(own&&m.kind==="hit"&&/-key$/.test(own.sample??""))own={...(voices.hit??VOICES.hit),at:own.at};
        if(m.kind==="hit"&&marks[i-1]?.kind==="hush")own={...CRISP,at:own?.at??m.at};
      }
      const {db,at,...voice}=own??{...(voices[m.kind]??VOICES[m.kind]),at:m.at},run=marks.filter(x=>x.kind==="tap"),k=run.indexOf(m);
      events.push({id:name+"-"+(i+1),at:+(own?at:m.at).toFixed(4),weight:m.kind,...voice,...(voice.sample?{align:"attack"}:{}),
        ...(voice.type&&m.kind==="sweep"?{dur:+Math.max(.18,Math.min(.6,m.until-m.at)).toFixed(3)}:{}),
        // Neighbouring taps differ a little, the way fingers do. Never twice the same key.
        ...(m.kind==="tap"&&!own?{pitchRate:[1,1.07,.96,1.03,1.1][k%5],pan:[-.12,.1,-.04,.14][k%4]}:{}),...(step(m)&&voice.sample?{pitchRate:step(m)}:{})});
    });
    // The notes under the taps do the climbing, in the key of the music.
    climb.forEach((run,i)=>{const at=run.map(m=>m.at).filter((t,k,a)=>!k||t-a[k-1]>=.09);if(at.length>2)events.push({id:name+"-climb"+(i||""),type:"group",weight:"tail",shape:"rise",at,...(tone?{tone}:{})})});
    const tail=marks.filter(m=>m.kind==="tail").map(m=>m.at);
    if(tail.length>1)events.push({id:name+"-tail",type:"group",weight:"tail",shape:"rise",at:tail,...(tone?{tone}:{})});
    if(words.length>1)events.push({id:name,type:"group",weight:"word",variant:0,at:words,...(land?{land}:{}),...(before===undefined?{}:{rest:+Math.max(before+slot*.8,first-4*slot).toFixed(4)}),...(tone?{tone}:{})});
    else if(first!==undefined)events.push({id:name,at:first,weight:"hit",...(accent??VOICES.hit),align:"attack"});
    if(marks.filter(m=>m.kind==="hit").length>1)tips.push(`"${name}" 有不止一下重的，听起来就没有重点了`);
  }
  const same=new Map();for(const l of lines)same.set(l.score,(same.get(l.score)??0)+1);
  for(const [score,n] of same)if(n>2)tips.push(`句式 ${score} 用了 ${n} 次，换一换长短`);
  if(lines.length>1&&!lines.some(l=>l.score.includes("--")))tips.push("每句都接得太紧，至少留一处两格以上的空");
  const off=sounds.length-used.size;if(off)tips.push(off+" 声不在节奏谱上，没有响。要它响就在谱上给它一格");
  return {events:events.sort((a,b)=>(a.at[0]??a.at)-(b.at[0]??b.at)),hush,tips,
    // Nobody at a keyboard can hear this, so show the shape of each phrase.
    shape:lines.filter(l=>l.marks.length).map(l=>l.marks[0].at.toFixed(2).padStart(6)+" 秒  "+l.score+"  "+l.name)};
}
// A recording of the user's own has no measured attack in the catalogue. Find where it really hits, so that lands on the move.
const leads=new Map();
function voiced(root,sample){
  if(!sample)return {};
  if(!sample.includes("/"))return {align:"attack"};
  if(!leads.has(sample)){
    const raw=execFileSync("ffmpeg",["-v","error","-nostdin","-t","4","-i",join(root,sample),"-ac","1","-ar","8000","-f","f32le","-"],{maxBuffer:8*1024**2});
    const n=raw.length>>2;let top=0,i=0;for(let k=0;k<n;k++)top=Math.max(top,Math.abs(raw.readFloatLE(k*4)));
    while(i<n&&Math.abs(raw.readFloatLE(i*4))<top*.6)i++;
    leads.set(sample,+(i/8000).toFixed(4));
  }
  return {leadSec:leads.get(sample)};
}
const mark=list=>createHash("sha256").update(JSON.stringify(list)).digest("hex").slice(0,16);
// A project made by "new" carries a sheet that follows its moves. Once a person has edited it, it is theirs.
export function followMoves(project,args=[]){
  const file=join(absolute(project),"cues.json");if(!existsSync(file))return null;
  let old;try{old=JSON.parse(readFileSync(file,"utf8"))}catch{return null}
  if(old.auto!==true)return null;
  if(old.events?.length&&old.fromMoves!==mark([old.duration,old.events]))return "音效单你改过，没有跟着动作重排。要重排就把 cues.json 改名，再跑 cues";
  soundSheet(project,args);return null;
}
export function soundSheet(project,args=[]){
  const root=absolute(project),file=join(root,"cues.json");
  // A sheet nobody has touched since it was made here follows the picture. Hand-made ones are never overwritten.
  let music,auto=false;
  if(existsSync(file)){
    let old={};try{old=JSON.parse(readFileSync(file,"utf8"))}catch{/* not ours */}
    music=old.music;auto=old.auto===true;
    // Naming the music is yours to do here. Everything else in the sheet follows the page.
    const only=Object.keys(old).every(k=>["auto","duration","music","events"].includes(k))&&(music||auto)&&!old.events?.length;
    if(!only&&(!old.fromMoves||old.fromMoves!==mark([old.duration,old.events])))throw Error("cues.json 里有你自己改过的内容，先改名再生成");
  }
  const {events,duration,marks,audio}=JSON.parse(execFileSync(process.execPath,[fileURLToPath(new URL("./dom-render.mjs",import.meta.url)),root,"--inspect",JSON.stringify({mode:"actions"}),...args],{encoding:"utf8",maxBuffer:32*1024**2}));
  if(audio&&!existsSync(file))music=styleMusic(audio,duration,readDirection(root)?.music);
  const lines=events.filter(e=>e.attributes?.rhythm).map(e=>e.attributes.rhythm);
  const list=events.flatMap(e=>(e.attributes?.sounds||[]).map(s=>({at:+s.at.toFixed(3),db:s.db,[s.type?"type":"sample"]:s.type??s.sample,...voiced(root,s.sample),...Object.fromEntries(["pitchRate","pan"].filter(k=>s[k]!==undefined).map(k=>[k,s[k]]))}))).sort((a,b)=>a.at-b.at);
  if(lines.length){
    const {events:rows,hush,tips,shape}=scored(lines,list,audio?.marks?.value?.hit);
    writeFileSync(file,JSON.stringify({...(auto?{auto}:{}),fromMoves:mark([duration,rows]),duration,...(music?{music}:{}),...(hush.length?{hush}:{}),events:rows},null,2)+"\n");
    return {ok:true,file,count:rows.length,rhythm:shape,tips};
  }
  if(marks.length||events.length){
    const supplied=list.slice();
    const samples=new Map([["click","mouse-click"],["press","paper-touch"],["drop","card-land"],["land","card-land"],
      ["drag","silk-swipe"],["glide","silk-pan"],["camera","silk-zoom"],["draw","marker-line"],["pen","marker-line"],["key","key-tick"]]);
    const palette=audio?.shotSounds?.value;
    if(palette)for(const [kind,action] of Object.entries({click:"reach",press:"reach",drop:"drop",land:"stack",drag:"move",glide:"move",camera:"camera",draw:"draw",pen:"draw",key:"key"}))
      if(palette[action])samples.set(kind,palette[action]);
    for(const e of events)if(e.layer==="authored"&&!e.attributes?.sounds?.length)marks.push({kind:e.kind,at:e.peak??e.tStart});
    for(const {kind,at} of marks){
      if(!Number.isFinite(at)||at<0||at>=duration||supplied.some(hit=>Math.abs(hit.at-at)<.12))continue;
      const t=+at.toFixed(3);
      if(samples.has(kind))list.push({at:t,sample:samples.get(kind),align:"attack",db:kind==="glide"||kind==="camera"?-23:kind==="key"?-20:-15});
    }
    list.sort((a,b)=>a.at-b.at);
  }
  // Two hits inside one breath read as a stutter. Keep the stronger.
  const kept=[];for(const s of list){const last=kept.at(-1);if(last&&s.at-last.at<.09){if((s.db??0)>(last.db??0))kept[kept.length-1]=s}else kept.push(s)}
  const rows=kept.map((s,i)=>({id:"move-"+(i+1),...s}));
  writeFileSync(file,JSON.stringify({...(auto?{auto}:{}),fromMoves:mark([duration,rows]),duration,...(music?{music}:{}),events:rows},null,2)+"\n");
  return {ok:true,file,count:kept.length};
}
// Delivery only reminds. A page without the style's moves can still be right.
export function motionStatus(project,dir,pack){
  const text=bundle(dir,pack);
  if(!text)return "none";
  const file=join(absolute(project),COPY);
  return !existsSync(file)?"missing":readFileSync(file,"utf8").startsWith(text)?"current":"stale";
}
