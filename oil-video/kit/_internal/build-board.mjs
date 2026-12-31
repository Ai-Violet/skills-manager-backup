#!/usr/bin/env node
// 脚本画布：素材摊在上面，分镜接在下面，人直接拖、改、写意见，再把改动交回来。写法见 references/board.md
// 读 <工程>/board.json（没有就读 分镜.md）和 assets/ 里的全部素材，写出一个能双击打开的网页，不联网，并在用户眼前打开。
import {createHash} from "node:crypto";
import {appendFileSync,closeSync,existsSync,openSync,readFileSync,readSync,readdirSync,renameSync,statSync,unlinkSync,writeFileSync} from "node:fs";
import {basename,dirname,extname,isAbsolute,join,relative,resolve,sep} from "node:path";
import {pathToFileURL} from "node:url";
import {isMain} from "./is-main.mjs";
import {parseArgs} from "node:util";
import external from "./run.cjs";
import {showPage} from "./open-page.mjs";
import {openingLogo} from "./board-review.mjs";
import {extra} from "./extras.mjs";

const IMAGE=/\.(png|jpe?g|webp|gif|avif)$/i,VIDEO=/\.(mp4|mov|webm|m4v)$/i,SOUND=/\.(wav|mp3|m4a|aac|ogg|flac)$/i,LABEL={cut:"抠好的图",logo:"Logo",shot:"图片和截图",alpha:"透明视频",clip:"视频和录屏",sound:"声音"};
const run=(cmd,args)=>external.execFileSync(cmd,args,{maxBuffer:64*1024**2,stdio:["ignore","pipe","ignore"],timeout:60000});
const files=dir=>existsSync(dir)?readdirSync(dir,{withFileTypes:true}).sort((a,b)=>a.name<b.name?-1:1).flatMap(e=>e.name.startsWith(".")?[]:e.isDirectory()?files(join(dir,e.name)):[join(dir,e.name)]):[];
// 按字宽折行，名字越长字越小，四行还放不下才省略
const cut=(s,z)=>{const L=[""];let w=0;for(const p of s.match(/[A-Za-z0-9.+\-/%]+|\s+|[（(“「《]*[^][、，。：；！？）)”」》]*/g)??[]){const q=[...p].reduce((a,c)=>a+(c.charCodeAt(0)<256?.58:1)*z,0);if(w+q>262&&w){L.push("");w=0}if(w||p.trim()){L[L.length-1]+=p;w+=q}}return L};
const drawing=s=>{const z=[27,23,19].find(z=>cut(s,z).length*z*1.34<=124)??19;let L=cut(s,z);if(L.length>6)L=[...L.slice(0,5),L[5]+"…"];return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 180"><rect x="1.5" y="1.5" width="297" height="177" rx="10" fill="#F7F9FC" stroke="#B9C6D4" stroke-width="2" stroke-dasharray="7 6"/><text x="150" y="26" text-anchor="middle" font-family="PingFang SC,Microsoft YaHei,Noto Sans SC,sans-serif" font-size="13" font-weight="600" fill="#B4480F">还没画</text>${L.map((t,i)=>`<text x="150" y="${98+z*.35+(i-(L.length-1)/2)*z*1.34}" text-anchor="middle" font-family="PingFang SC,Microsoft YaHei,Noto Sans SC,sans-serif" font-size="${z}" font-weight="600" fill="#3E4C5C">${t.replace(/[&<>]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;"})[c])}</text>`).join("")}</svg>`};
const probe=file=>{const j=JSON.parse(run("ffprobe",["-v","error","-show_entries","stream=codec_type,codec_name,width,height,pix_fmt:stream_tags=alpha_mode:format=duration","-of","json",file])),v=j.streams.find(s=>s.codec_type==="video");return {w:v?.width,h:v?.height,sec:+j.format?.duration||0,codec:v?.codec_name,alpha:/^(rgba|bgra|argb|abgr|yuva|ya\d|gbrap|pal8)/.test(v?.pix_fmt??"")||v?.tags?.alpha_mode==="1"||v?.tags?.ALPHA_MODE==="1"}};

// 已经写好的分镜直接拿来用：一幕一个标题，或者一张表，一行一幕。认不出的行当作画面描述。
const PLANS=["分镜.md","storyboard.md","脚本.md"],COLS=[["keep",/留下|留到|接着上|接上/],["say",/口播|旁白|台词|原话|voice|\bvo\b/i],["text",/上的字|屏幕字|文字|文案|字幕|标题字|\btext\b/i],["move",/在动|动作|动效|运动|转场|motion/i],["use",/素材|用到|asset/i],["need",/还缺|缺/],["title",/^(第?几?幕|标题|镜头|场景|scene|title)$/i],["see",/画面|看到|内容|visual/i]];
const column=name=>COLS.find(([,q])=>q.test(name.trim()))?.[0],plain=s=>s.replace(/<br\s*\/?>/gi,"\n").replace(/\*\*|__|`/g,"").trim(),split=s=>s.split(/[、,，;；\n]/).map(x=>x.trim()).filter(x=>x&&!/^(无|没有|-+|—+)$/.test(x));
const label=s=>plain(s).replace(/^(第\s*[\d一二三四五六七八九十]+\s*[幕场镜屏]|(镜头|场景|scene)\s*\d+|\d+(?=\s*([、:：｜|)）—-]|\.(?!\d)|$)))\s*[.、:：｜|)）—-]*\s*/i,"").replace(/[（(][^（()）]*\d[^（()）]*(秒|s)\s*[)）]/i,"").trim();
export function readPlan(md){
  const out={scenes:[]},put=(s,k,v)=>{v=plain(v);if(!v)return;if(k==="use"||k==="need")s[k]=[...(s[k]??[]),...split(v)];else if(k==="text")s.text=[...(s.text??[]),...v.split(/\n|\s+\/\s+|／/).map(x=>x.replace(/^[“"「]|[”"」]$/g,"").trim()).filter(x=>x&&!/^(无|没有)$/.test(x))];else s[k]=s[k]?s[k]+(k==="title"?" ":"\n")+v:v};
  const heads=md.split("\n").filter(l=>/^#{1,6}\s/.test(l)).map(l=>l.match(/^#+/)[0].length),top=Math.min(...heads),deep=heads.filter(n=>n===top).length===1&&heads.length>1?Math.min(...heads.filter(n=>n>top)):top;let cols=null,now=null,last=null;
  for(const raw of md.split("\n")){
    const l=raw.trim(),h=l.match(/^(#{1,6})\s+(.*)/);
    if(l.startsWith("|")){const cells=l.replace(/^\||\|$/g,"").split("|").map(x=>x.trim());if(cells.every(x=>/^:?-*:?$/.test(x)))continue;if(!cols){cols=cells.map(column);if(!cols.some(Boolean))cols=null;continue}const s={};cells.forEach((c,i)=>cols[i]&&put(s,cols[i],cols[i]==="title"?label(c):c));if(Object.keys(s).length)out.scenes.push(s);continue}
    cols=null;if(h){if(h[1].length<deep)out.title??=label(h[2]);else if(h[1].length===deep){now={title:label(h[2])||plain(h[2]),mark:label(h[2])!==plain(h[2])};last=null;out.scenes.push(now)}else last="see";continue}
    if(!l||!now||/^(-{3,}|```.*)$/.test(l))continue;const t=l.replace(/^([-*+]|\d+[.、])\s+/,""),kv=t.match(/^\**([^：:*]{1,10})\**\s*[：:]\**\s*(.*)$/),k=kv&&column(kv[1]);if(k&&k!=="title"){put(now,k,kv[2]);last=k}else if(!kv||kv[1].length>6)put(now,last??"see",t);
  }
  // 标题下面什么都没写的，是“风格”“说明”这类小节，不是一幕
  const some=out.scenes.some(s=>s.mark),full=out.scenes.filter(s=>(!some||s.mark||!("mark" in s))&&(s.mark||!/^(风格|说明|备注|目标|受众|主题|配乐|音乐|声音|配色|节奏|素材(清单)?|整体.*|画幅)$/.test(s.title??""))&&Object.keys(s).some(k=>k!=="title"&&k!=="mark"));
  out.ratio=md.match(/(?<![\d:])(16:9|9:16|3:4|4:3|4:5|1:1)(?![\d:])/)?.[1];out.scenes=full.map(({mark,...s},n)=>({...s,title:s.title||(s.text?.[0]??s.see??s.say??"第 "+(n+1)+" 幕").split(/[，。；,;\n]/)[0].slice(0,16)}));return out;
}
const EXAMPLE='{"title":"片名","ratio":"16:9","scenes":[{"title":"这一幕讲什么","say":"口播","text":["画面上的字"],"see":"看到什么","use":["素材文件名",{"id":"另一样","x":0.5,"y":0.1,"w":0.4}]}]}';
export function plan(root){
  const file=join(root,"board.json"),md=PLANS.map(f=>join(root,f)).find(existsSync);let said;
  if(existsSync(file)){try{said=JSON.parse(readFileSync(file,"utf8"))}catch(e){throw Error("board.json 读不出来："+e.message)}}
  else if(md){said=readPlan(readFileSync(md,"utf8"));if(!said.scenes.length)throw Error(basename(md)+" 里没认出分镜。一幕写一个小标题，下面写“口播：”“画面上的字：”“画面：”“素材：”，或者写成 board.json："+EXAMPLE)}
  else throw Error("缺少分镜 "+file+"。照这样写一份再运行："+EXAMPLE+"。其余写法见 references/board.md");
  if(!Array.isArray(said.scenes)||!said.scenes.length)throw Error("board.json 里要有 scenes，一幕一条");
  said.source=existsSync(file)?"board.json":basename(md);
  // 口播片的原话已经有了，写段号就行
  const lines=existsSync(join(root,"lines.txt"))?[...readFileSync(join(root,"lines.txt"),"utf8").matchAll(/^(U\d+)\s+(.*)$/gm)].map(m=>[m[1],m[2].replace(/\s*\/\s*/g,"").trim()]):[];
  if(lines.length)for(const s of said.scenes)if(/^U\d+(\s*[-–—~～到、,，]\s*U\d+)*$/.test(s.say??"")){const at=u=>lines.findIndex(l=>l[0]===u);s.say=s.say.split(/[、,，]/).map(p=>{const u=p.match(/U\d+/g),a=at(u[0]),b=at(u.at(-1));return a<0||b<0?p:lines.slice(a,b+1).map(l=>l[1]).join("")}).join("")}
  return said;
}
const OPENED="<!-- opened -->";

// 用前 12 秒的单声道包络概览声音，不能解码的格式仍可保留素材。
function peaks(file){
  try{
    const samples=run("ffmpeg",["-v","error","-i",file,"-t","12","-vn","-ac","1","-ar","8000","-f","s16le","pipe:1"]);
    const levels=Array(14).fill(0);
    for(let i=0;i+1<samples.length;i+=2){
      const k=Math.floor(i*levels.length/samples.length);
      levels[k]=Math.max(levels[k],Math.abs(samples.readInt16LE(i)));
    }
    const peak=Math.max(1,...levels);return levels.map(x=>4+Math.round(32*Math.sqrt(x/peak)));
  }catch{return undefined}
}
// Bound both individual clips and the whole page before base64 expansion.
// Thumbnails and waveforms stay inline even when playback uses a local URL.
const INLINE_LIMIT=8*1024**2, PAGE_BUDGET=24*1024**2;
function playbackPath(page,file){
  const rel=relative(dirname(page),file);
  return isAbsolute(rel)?pathToFileURL(file).href:rel.split(sep).map(encodeURIComponent).join("/");
}
// 原片分段保存到页面末尾。每段独立编码，生成时不把整个工程的媒体同时装进内存。
function chunks(file,consume){
  const fd=openSync(file,"r");
  try{
    const buffer=Buffer.allocUnsafe(1536*1024);
    for(let n;(n=readSync(fd,buffer,0,buffer.length,null));)consume(buffer.subarray(0,n));
  }finally{closeSync(fd)}
}
const mime={".wav":"audio/wav",".mp3":"audio/mpeg",".ogg":"audio/ogg",".flac":"audio/flac",".aac":"audio/aac",".m4a":"audio/mp4",".webm":"video/webm",".mov":"video/quicktime"};
function openedBefore(page){
  if(!existsSync(page)||statSync(page).size<OPENED.length)return false;
  const fd=openSync(page,"r"),buf=Buffer.alloc(OPENED.length);
  try{readSync(fd,buf,0,buf.length,statSync(page).size-buf.length);return buf.toString()===OPENED}
  finally{closeSync(fd)}
}
function savePage(page,html,media,opened){
  const tmp=page+"."+process.pid+".tmp",fd=openSync(tmp,"wx"),end=html.lastIndexOf("</body>");
  try{
    try{
      writeFileSync(fd,html.slice(0,end));
      media.forEach((file,i)=>{
        writeFileSync(fd,`<div hidden id="media${i}">`);
        chunks(file,b=>writeFileSync(fd,'<script type="application/octet-stream">'+b.toString("base64")+'</script>'));
        writeFileSync(fd,"</div>");
      });
      writeFileSync(fd,html.slice(end)+(opened?OPENED:""));
    }finally{closeSync(fd)}
    renameSync(tmp,page);
  }catch(e){try{unlinkSync(tmp)}catch{}throw e}
}
export function buildBoard(project,out="board.html",{open="first",library=[],css="",js=""}={}){
  const root=resolve(project),page=resolve(root,out),said=plan(root);
  const listed=existsSync(join(root,"assets.manifest.json"))?JSON.parse(readFileSync(join(root,"assets.manifest.json"),"utf8")).items??[]:[],told=new Map(listed.map(i=>[resolve(root,i.localPath??""),i]));
  const seen=new Map(),items=[],unreadable=[],media=[];
  let budget=PAGE_BUDGET;
  const sources=[...new Set([...files(join(root,"assets")),...listed.map(i=>resolve(root,i.localPath??"")).filter(f=>existsSync(f)&&statSync(f).isFile())])];
  // Only same-size candidates can be duplicates. Don't read a unique movie
  // from start to finish just to deduplicate the material shelf.
  const sizes=new Map(),counts=new Map();
  for(const file of sources)if(SOUND.test(file)||VIDEO.test(file)){
    const n=statSync(file).size;sizes.set(file,n);counts.set(n,(counts.get(n)??0)+1);
  }
  for(const file of sources){
    const ext=extname(file).toLowerCase(),svg=ext===".svg";if(!svg&&!IMAGE.test(file)&&!VIDEO.test(file)&&!SOUND.test(file))continue;
    const playable=sizes.has(file),size=sizes.get(file),bytes=playable?null:readFileSync(file);
    if(!playable||counts.get(size)>1){
      const hash=createHash("sha256");
      if(playable)chunks(file,b=>hash.update(b));else hash.update(bytes);
      const sum=hash.digest("hex");if(seen.has(sum))continue;seen.set(sum,1);
    }
    let id=basename(file,extname(file));while(items.some(i=>i.id===id))id+="-2";
    const note=told.get(file),folder=relative(join(root,"assets"),dirname(file)),group=folder&&!folder.startsWith("..")?folder.split(/[\\/]/)[0]:"",item={id,name:said.names?.[id]??(note?.title&&note.title.length<=14?note.title:id),file:relative(root,file).split("\\").join("/")};
    try{
    if(SOUND.test(file)){const p=probe(file);Object.assign(item,{kind:"sound",sec:p.sec,peaks:peaks(file)})}
    else if(svg){const t=bytes.toString("utf8"),box=t.match(/viewBox=["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/),w=+(box?.[1]??t.match(/\bwidth=["']([\d.]+)/)?.[1]??100),h=+(box?.[2]??t.match(/\bheight=["']([\d.]+)/)?.[1]??100);Object.assign(item,{kind:"logo",w,h,src:"data:image/svg+xml;base64,"+bytes.toString("base64")})}
    else{
      const p=probe(file),clip=VIDEO.test(file),big=Math.max(p.w,p.h),size=clip?720:p.alpha?420:1200,decode=clip&&p.codec==="vp9"?["-c:v","libvpx-vp9"]:[];
      const thumb=run("ffmpeg",["-v","error",...decode,...(clip?["-ss",String(Math.min(1,p.sec*.3))]:[]),"-i",file,"-frames:v","1","-vf",`scale=${p.w>=p.h?`'min(${size},iw)':-2`:`-2:'min(${size},ih)'`}:flags=lanczos`,"-c:v","libwebp","-quality","82","-f","webp","pipe:1"]);
      Object.assign(item,{kind:clip?(p.alpha?"alpha":"clip"):p.alpha?"cut":"shot",w:p.w,h:p.h,...(clip?{sec:p.sec}:{}),src:"data:image/webp;base64,"+thumb.toString("base64")});
    }
    }catch{unreadable.push(item.file);continue}
    if(playable){
      if(size<=INLINE_LIMIT&&size<=budget){item.media=media.push(file)-1;item.mime=mime[ext]??"video/mp4";budget-=size}
      else item.playback=playbackPath(page,file);
    }
    else if(note?.role==="logo")item.kind="logo";
    item.group=group||LABEL[item.kind];items.push(item);
  }
  const files_=items.length,lost=[],norm=s=>basename(String(s).replaceAll("\\","/")).replace(/\.[a-z0-9]{2,5}$/i,"").toLowerCase().replace(/[\s_-]+/g,"-"),find=q=>items.find(i=>i.id===q)??items.find(i=>i.file&&(norm(i.id)===norm(q)||norm(i.name)===norm(q)));
  // 没有文件的东西，多半是要用代码画的。画布上先放一个写着名字的框，照样能拖
  const sketch=(q,n)=>{if(!items.some(i=>i.id===q))items.push({id:q,name:q,file:"",kind:"draw",group:"还没有文件",w:300,h:180,src:"data:image/svg+xml;base64,"+Buffer.from(drawing(q)).toString("base64")});lost.push(`第 ${n+1} 幕的 ${q}`);return items.find(i=>i.id===q)};
  const frac=v=>Number.isFinite(+v)?Math.abs(+v)>1.5?+v/100:+v:null,spot=u=>{const [x,y,w]=[u.x,u.y,u.w].map(v=>v==null?null:frac(v));return x==null||y==null?{}:{x,y,w:w||.3}};
  const scenes=said.scenes.map((s,n)=>{
    if(!s.title)throw Error(`第 ${n+1} 幕没有写 title`);
    const words=[s.title,s.see,s.move,s.text].flat().join("\n").toLowerCase(),named=i=>[i.id,i.name].some(v=>v.length>1&&words.includes(v.toLowerCase()));
    // 没写 use，就看描述里提到了哪几样
    const use=(s.use?[s.use].flat():items.filter(i=>i.file&&named(i)).map(i=>i.id)).map(u=>typeof u==="string"?{id:u}:u).filter(u=>u?.id).map(u=>({id:(find(u.id)??sketch(String(u.id),n)).id,...spot(u)})).filter((u,k,a)=>a.findIndex(x=>x.id===u.id)===k);
    return {id:"s"+(n+1),title:label(s.title)||s.title,say:s.say??"",text:[s.text??[]].flat().join("\n"),see:s.see??"",move:[s.move??"",plain(String(s.keep??""))?"留下来的："+plain(String(s.keep??"")):""].filter(Boolean).join("\n"),use,need:[s.need??[]].flat(),note:s.note??"",at:s.at??null};
  });
  const [rw,rh]=String(said.ratio??"16:9").split(":").map(Number);
  const data={title:said.title??basename(root),ratio:[rw,rh],items,all:[said.all??[]].flat().map(id=>find(id)?.id).filter(Boolean),scenes,source:said.source,project:basename(root)};
  if(Array.isArray(library)&&library.length){
    data.library=library;
    data.opening=openingLogo(data,library,listed);
  }
  data.key=createHash("sha256").update(JSON.stringify([data.title,scenes])).digest("hex").slice(0,16);
  const here=f=>readFileSync(new URL("../templates/"+f,import.meta.url)),safe=s=>s.replaceAll("<","\\u003c").replaceAll("\u2028","\\u2028");
  const html=here("board.html").toString("utf8").replaceAll("__LOGO__",()=>here("brand.png").toString("base64")).replace("__TITLE__",()=>data.title.replace(/[&<>]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;"})[c])).replace("/*UI*/",()=>here("ui.css").toString("utf8"))
    .replace("/*LIBRARY_CSS*/",()=>data.library?css:"").replace("/*LIBRARY_JS*/",()=>data.library?js:"")
    .replace("/*DATA*/null",()=>safe(JSON.stringify(data)));
  const before=openedBefore(page),want=open==="always"||open==="first"&&!before;savePage(page,html,media,before);
  const why=want?showPage(page):open==="never"?"写了 --no-open":"",opened=want&&!why;if(opened&&!before)appendFileSync(page,OPENED);
  const bare=scenes.flatMap((s,n)=>s.use.length||s.need.length||s.see?[]:[n+1]);
  // 相邻两幕之间要有一样东西留下来。分镜里没说，就提醒，不拦
  const loose=said.scenes.flatMap((s,n)=>n&&!plain(String(s.keep??""))?[n+1]:[]);
  const used=new Set([...data.all,...scenes.flatMap(s=>s.use.map(u=>u.id))]);
  // 抠图前的原照片、加效果前的那一张，用的是它们做出来的成品，不算没用上
  const step=new Set(listed.flatMap(i=>[i.cutOf,i.styledOf]).filter(Boolean)),source=i=>listed.some(l=>step.has(l.id)&&resolve(root,l.localPath??"")===resolve(root,i.file));
  const linked=items.filter(i=>i.playback).map(i=>i.file);
  return {ok:true,opened,page,...(loose.length?{handoff:`第 ${loose.join("、")} 幕没写从上一幕留下什么。一件物品、一个形状、一个方向都行，写进 keep。确实是换话题就不用管`}:{}),...(data.opening?{opening:data.opening.note}:{}),...(why?{notOpened:why}:{}),...(linked.length?{linked,preview:"预览大文件时请保留网页和素材的相对位置"}:{}),
    next:opened?"画布已经打开。告诉用户：看看画面和口播，想改就在上面改，点右上角复制，粘贴回来。":before&&!want?"网页已经更新，请用户刷新画布。":"画布没有弹出来，把 page 的路径给用户。",
    ...(bare.length?{empty:`第 ${bare.join("、")} 幕画布上是空的，写上 use 或 see 再运行一次`}:{}),scenes:scenes.length,items:files_,unused:items.filter(i=>i.file&&!used.has(i.id)&&!source(i)).map(i=>i.id),missing:scenes.flatMap((s,n)=>s.need.map(x=>`第 ${n+1} 幕：${x}`)),noFile:lost,unreadable};
}
if(isMain(import.meta)){
  try{
    const {values:v,positionals:[project,...rest]}=parseArgs({allowPositionals:true,options:{out:{type:"string",default:"board.html"},open:{type:"boolean"},"no-open":{type:"boolean"},help:{type:"boolean",short:"h"}}});
    if(v.help)console.log("node kit/oil.mjs board <PROJ> [--no-open | --open] [--out board.html]\n读 <PROJ>/board.json（或 分镜.md）和 assets/，写出素材和分镜在一起的网页，第一次会自动打开。--no-open 不打开，--open 再打开一次。写法见 references/board.md");
    else{if(!project||rest.length)throw Error("用法：node kit/oil.mjs board <PROJ> [--no-open | --open] [--out board.html]");const parts=await extra("board");
      console.log(JSON.stringify(buildBoard(project,v.out,{...parts,open:v["no-open"]?"never":v.open?"always":"first"}),null,2))}
  }catch(e){console.log(JSON.stringify({ok:false,error:e.message}));process.exitCode=1}
}
