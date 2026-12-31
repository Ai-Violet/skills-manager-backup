#!/usr/bin/env node
// A new film starts with the tools already in hand: camera, moves and sound are wired, and it plays.
// Only grey stand-ins are drawn, so nothing here can be mistaken for a layout.
import {existsSync,mkdirSync,readdirSync,writeFileSync} from "node:fs";
import {basename,join} from "node:path";
import {parseArgs} from "node:util";
import {absolute,inspect} from "./local-path.mjs";
import {plan} from "./build-board.mjs";
import {carriedStyle,useStyle,readMotion,styleMusic} from "./style-motion.mjs";
import {defaultStyle,listStyles,resolveStyle} from "./style-paths.mjs";
import {readFileSync} from "node:fs";
import things from "./things.js";
import {MORE} from "./real-models.js";
import {readDirection} from "./direct.mjs";
import {beatLine,flatStart,palette,placeFor,solidStart,tune} from "./new-starts.mjs";

const PLACES=["wall","desk","dark"];
const USAGE=`node kit/oil.mjs new <工程目录> [--style 风格] [--place wall|desk|dark] [--flat]
默认搭平面的无边画布。先读 导演.md，照选定的方向和节奏表搭，每条片子不一样。
建好 index.html 和 cues.json，镜头、动作、声音都接好，马上能看。分镜里提到的常见东西已经画好，淡的那几样是占位，换成你画的。
目录里有分镜就把每一幕抄进注释。已经有 index.html 时不动它。
  --style   用哪套风格，先用 style list 看编号。用 style use 定过的会沿用
  --place   整条做立体，用户点名要 3D 才用：wall 墙面、desk 桌面、dark 深色展台。导演.md 写了“演法：立体，用户点名要 3D”就不用加，场地照方向和分镜挑
  --flat    不带风格的平面页面。口播讲解默认就是`;
const safe=s=>String(s??"").replace(/\s+/g," ").replace(/\*\//g,"").replace(/<\/?script/gi,"").trim();

// The storyboard is already written. It sits beside the code that has to carry it out.
function scenes(root){
  if(!["board.json","分镜.md","storyboard.md","脚本.md"].some(f=>existsSync(join(root,f))))return {list:[],ratio:null,raw:""};
  const story=plan(root);let t=0;
  return {ratio:story.ratio,title:story.title,seconds:story.scenes.reduce((n,s)=>n+Math.max(2,safe(s.say).length/4.5),0),raw:story.scenes.map(s=>[s.title,s.see,s.move,s.keep,s.say,s.text].flat().filter(Boolean).join(" ")).join("\n"),list:story.scenes.map((s,i)=>{const len=Math.max(2,safe(s.say).length/4.5),from=t;t+=len;
    return `// 第 ${i+1} 幕，约 ${from.toFixed(1)} 到 ${t.toFixed(1)} 秒　${safe(s.title)}`+[["画面",s.see],["动作",s.move],["留下来的",s.keep],["字",[s.text].flat().filter(Boolean).join(" / ")]].filter(([,v])=>safe(v)).map(([k,v])=>`\n//   ${k}：${safe(v)}`).join("")})};
}
const HEAD=(title,world)=>`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>${safe(title).replace(/[<&]/g,"")||"新片"}</title>
<style>
*{margin:0;box-sizing:border-box}body{width:100vw;height:100vh;overflow:hidden;position:relative;font-family:-apple-system,"PingFang SC","Microsoft YaHei",sans-serif}
${world}</style><body>
`;
// What the storyboard talks about is drawn from the start. A film about keys opens on keys, not on a box that says so.
function cast(root,story,more={}){
  const said=story.raw??"",hit=[];
  for(const [k,names] of Object.entries({...things.names,...more})){const times=Math.max(...names.map(n=>n.length>1?said.split(n).length-1:0)),at=Math.min(...names.filter(n=>n.length>1).map(n=>said.indexOf(n)).filter(i=>i>=0));if(Number.isFinite(at))hit.push([times,at,k,names.find(n=>n.length>1&&said.includes(n))])}
  return hit.sort((a,b)=>b[0]-a[0]||a[1]-b[1]).map(([,,k,n])=>({k,n}));
}
// The main thing stands three times as tall as what is beside it.
const wide=(k,tall,most)=>{const [w,h]=things.size(k);return Math.round(Math.min(most,tall*9/16*w/h))};
const TODO="[data-todo]{opacity:.35}   /* 占位的样子，换完就删 */\n",PLACE=[[62,8],[74,40],[60,70]];
function drawn(list,into){
  const [hero,...rest]=list.length?list:[{k:null}],side=rest.slice(0,3);
  const line=hero.k?`OilKit.thing("${hero.k}", {id:"hero", x:"8%", y:"14%", w:"${wide(hero.k,68,42)}%", into:${into}})   // ${hero.n}，主角，做到旁边的三倍大`
    :`OilKit.thing("box", {id:"hero", x:"8%", y:"14%", w:"40%", into:${into}}).dataset.todo = ""   // 主角的占位，换成片子里真的那样东西`;
  const more=(side.length?side:[{k:"key"},{k:"cup"}]).map((s,i)=>`OilKit.thing("${s.k}", {className:"side", x:"${PLACE[i][0]}%", y:"${PLACE[i][1]}%", w:"${wide(s.k,22,20)}%", into:${into}})${side.length?"   // "+s.n:'.dataset.todo = ""   // 占位'}`);
  return [line,...more].join("\n");
}
const MOVES=(hero,side)=>`
// 二、动作。at 是到位的那一秒，蓄力、稳住和声音都带好了，返回的 land 拿去排下一件。还有 grow draw leave split
F.flip(${hero}, {at:.35, weight:1})
const side = F.stack(${side}, {at:1.9, gap:.2})
const home = F.move(${side}, {at:side.land + 1.2, to:${hero}, scale:.4, gap:.16})     // 结果演出来：散的归到一处。换成你这件事的结果
F.pose(${side}, (t, i) => ({o: t < home.lands[i] ? 1 : 0}))

// 三、镜头。先说为什么动：close 看清一处，wide 看到全部，follow 跟着走，through 穿进下一幕
F.close(${hero}, {at:0, fill:.8, hold:1})
F.wide([${hero}, ${side}], {at:1.75, fill:.9})
F.close(${hero}, {at:home.land + .1, fill:.92})
`;
const LISTING=list=>list.length?`// 分镜。照它改下面的画面、动作和镜头，做完一幕删一段\n${list.join("\n")}\n\n`:"";
function flat(story){
  return HEAD(story.title,`#world{position:absolute;left:0;top:0;width:3200px;height:1800px}#world>*{position:absolute}\n${story.cast.length?"":TODO}`)+`<div id="world"></div>
<script src="/__kit__/oil-runtime.js"></script><script>
${LISTING(story.list)}// 一、画面。东西都放在 #world 里，摆在最后的位置，可以比一屏大得多。HTML、照片、SVG 里的 <g id="…"> 都能动。
// 位置、大小、个数全部重来，没有现成的就自己画。常见东西的名字见 OilKit.thing.names
${drawn(story.cast,'"#world"')}

const F = OilKit.shots("#world")          // 镜头、动作和声音都从 F 走
${MOVES('"#hero"','".side"')}
F.each(t => { /* 四、改字、改颜色、数字往上走，按 t 算 */ })
window.DURATION = 6
window.renderAt = t => F.render(t)
renderAt(0)
</script>
`;
}
// 有导演那一页：拿什么演、颜色、几个时刻都照它
const STEPS=(s,back)=>`
// 二、动作。at 是到位的那一秒，蓄力、稳住和声音都带好了。还有 flip draw split leave，角色另有 blink sleepy sleep
${s.moves}

// 三、镜头。close 看清一处，wide 看到全部，follow 跟着走，through 穿进下一幕
${s.lens}
${back}`;
const PLAN=d=>`// 导演定的：${safe(d.pick.text).slice(0,60)}\n${d.rows.map(r=>`//   ${r.from} 到 ${r.to} 秒　${safe(r.what)}${r.marks.length?"　【"+r.marks.join("、")+"】":""}`).join("\n")}\n`;
function directed(story,d){
  const s=flatStart(d,story.cast,story.title);
  return HEAD(story.title,`body{background:${s.colors[0]}}#world{position:absolute;left:0;top:0;width:3200px;height:1800px}#world>*{position:absolute}\n`)+`<div id="world"></div>
<script src="/__kit__/oil-runtime.js"></script><script>
${PLAN(d)}${LISTING(story.list)}${beatLine(d.beats)}

// 一、画面。这只是动作关系的骨架，东西、样子、位置和背景全部按题目重画，主角和背景都别留空
${s.draw.join("\n")}

const F = OilKit.shots("#world")          // 镜头、动作和声音都从 F 走
${s.before??""}${STEPS(s,"")}
F.each(t => { /* 四、改字、改颜色、数字往上走，按 t 算 */ })
window.DURATION = ${d.duration}
window.renderAt = t => F.render(t)
renderAt(0)
</script>
`;
}
// 无边画布照导演那一页的节奏起步。别的风格，或者还没写导演，用通用的那几下
function styled(story,id,start,d){
  const s=d&&flatStart(d,story.cast,story.title,start.into);
  return HEAD(story.title,s||story.cast.length?"":TODO)+`<script src="/__kit__/oil-runtime.js"></script><script src="oil-style.js"></script><script>
${s?PLAN(d):""}${LISTING(story.list)}const S = OilKit.styled, D = ${start.open}
${start.more?start.more+"\n":""}${s?beatLine(d.beats)+"\n":""}// 一、画面。东西放进 ${start.into}，摆在最后的位置。位置、大小、个数全部重来，也可以换成这套风格的窗口、纸条，写法见 VIDEO_STYLE.md
${s?s.draw.join("\n"):drawn(story.cast,start.into)}

const F = OilKit.shots(D)                  // 镜头、动作和声音都从 F 走，D.render 也由它带着跑
${s?(s.before??"")+STEPS(s,""):MOVES('"#hero"','".side"')}
F.each(t => { /* 四、改字、改颜色、数字往上走，按 t 算 */ })
window.DURATION = ${s?d.duration:6}
window.renderAt = t => ${start.after?`{ F.render(t); ${start.after} }`:"F.render(t)"}
renderAt(0)
</script>
`;
}
// 没写导演那一页也先能看：几个时刻用默认的
const PLAIN={pick:{text:"",form:null},rows:[],colors:[],kind:"",music:null,duration:6,beats:{开头:0,最快:1.1,停住:2.7,高潮:3.2,收尾:4.5}};
function solid(story,place,style,given){
  const d=given??PLAIN,s=solidStart(d,story.cast,story.title,place,story.raw,style?.audio?.shotSounds?.value.grow);
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>${safe(story.title).replace(/[<&]/g,"")||"新片"}</title>
<style>html,body{margin:0;width:100vw;height:100vh;overflow:hidden;background:#222;position:relative}</style><body>
<script src="/__kit__/oil-runtime.js"></script>${style?'<script src="oil-style.js"></script>':""}<script>window.DURATION = ${d.duration}</script><script type="module">
${given?PLAN(d):""}${LISTING(story.list)}${beatLine(d.beats)}
// 光、影、景深、镜头和声音有人管，造型放手做：R.THREE 随便建，R.add 进来就行。
// 光写 day 白天、evening 傍晚、night 夜里、studio 棚灯，亮暗都调好了。color 是${{wall:"墙",desk:"桌面",dark:"背景"}[place]}的颜色
${style?`const S = OilKit.styled, R = await S.place("${place}", {color:"${s.ground}"${place==="desk"?`, wall:"${s.walls}"`:""}})`:`const R = await OilKit.real({place:"${place}", light:"${s.light}", color:"${s.ground}"${place==="desk"?`, wall:"${s.walls}"`:""}})`}, F = OilKit.shots(R), {parts, pen} = R

// 一、画面。这只是动作关系的骨架，东西、样子、位置和背景全部按题目重做，写法见 references/solid.md
${s.draw}
${STEPS(s,"")}
// 四、字。能不写就不写，要写就用 F.say，够大，哪种光下都看得清
// F.say("要紧的一句，**这几个字**换颜色", {at:B.收尾 + .4})

window.renderAt = t => F.render(t)
renderAt(0)
</script>
`;
}

function main(){
  const {values:v,positionals:p}=parseArgs({allowPositionals:true,options:{style:{type:"string"},place:{type:"string"},flat:{type:"boolean"},help:{type:"boolean",short:"h"}}});
  if(v.help||p.length!==1){console.log(USAGE);process.exitCode=v.help?0:1;return}
  if(v.flat&&v.place)throw Error("--flat 和 --place 只能写一个");
  if(v.place!==undefined&&!PLACES.includes(v.place))throw Error("--place 只有 "+PLACES.join("、"));
  const root=absolute(p[0]);
  if(inspect(root)&&!inspect(root).isDirectory())throw Error("这里已经有一个同名文件 "+root);
  if(existsSync(join(root,"index.html")))throw Error(`${root} 里已经有 index.html，没有动它。旧页面想用上镜头和动作，加一行 const F = OilKit.shots()，把最后的 renderAt 改成 t => F.render(t, 原来的函数)，写法见 references/shots.md`);
  // 先听命令里写的，再听导演那一页，再沿用工程里定过的风格，都没有就是无边画布。口播默认是不带风格的平面
  const way=readDirection(root),real=!v.flat&&!!(v.place||way?.solid),talk=way?way.talk:existsSync(join(root,"talk.json"));
  let had=v.style||v.flat?null:carriedStyle(root);
  let start=null,pack=null,dir=v.style?resolveStyle(v.style):v.flat?null:had?listStyles().find(s=>s.id===had)?.dir??null:!real&&!talk&&(!way||way.board)?defaultStyle():null;
  if(dir){pack=JSON.parse(readFileSync(join(dir,"style.tokens.json"),"utf8"));start=readMotion(dir)?.spec.start;
    if(had&&real&&!start?.real)start=pack=dir=had=null;   // 点名要 3D，之前定的平面风格就不套
    if(v.place&&start&&!start.real)throw Error(`${pack.title??pack.id} 不是立体场景，--place 和它只能选一个`)}
  mkdirSync(join(root,"assets"),{recursive:true});
  const story=scenes(root),d=way?.pick&&way.whole?way:null;if(way)story.raw=[story.raw,way.pick?.text,way.rows.map(r=>r.what).join("\n")].join("\n");
  if(!story.title)story.title=basename(root);
  if(dir&&!had)useStyle(root,[dir],[pack]);
  const long=(d?.duration??story.seconds??0)>60,board=!!start&&pack.isDefault===true,plane=!v.place&&!start?.real&&(v.flat||!!start||!way?.solid),place=plane?null:v.place??d?.pick.place??placeFor([story.raw,way?.pick?.text].join(" "),story.title);story.cast=cast(root,story,place?MORE:{});const page=place?solid(story,place,start?.real&&pack,d):start?styled(story,pack.id,start,board?d:null):d?directed(story,d):flat(story);
  writeFileSync(join(root,"index.html"),page);
  // Follows the moves each time the film is looked at, until someone edits it by hand.
  const planMusic=styleMusic(pack?.audio,(d??PLAIN).duration,way?.music);
  const music=planMusic===false?undefined:planMusic??(d||place||board?{track:tune(d??PLAIN,story.title)}:undefined);
  if(music&&(d||place||board))Object.assign(music,{peakAt:(d??PLAIN).beats.高潮,stopAt:(d??PLAIN).beats.停住});
  if(!existsSync(join(root,"cues.json")))writeFileSync(join(root,"cues.json"),JSON.stringify({auto:true,music,events:[]},null,2)+"\n");
  console.log(JSON.stringify({ok:true,page:join(root,"index.html"),style:pack?.id??null,...(dir?{guide:join(dir,"VIDEO_STYLE.md")}:{}),place,direction:d?{form:d.pick.form??(place?"摆":"变"),colors:board?d.colors:palette(d,story.title),music:music?.track,beats:d.beats}:null,...(way?.problems.length?{fix:way.problems}:{}),...(way?{}:{note:"还没有 导演.md。先照 references/direct.md 写半页，想好拿什么演再建，不然每条起步都一样"}),scenes:story.list.length,drawn:story.cast.slice(0,4).map(c=>c.n),
    ...(place&&long?{longNote:"片子超过一分钟，整条立体出片慢。先用 look --range 看一两秒，定了再看全片"}:{}),
    ...(dir&&!start?{styleNote:"这套风格没有自己的舞台，先按 VIDEO_STYLE.md 取颜色和字体，oil-style.js 有的话自己引用"}:{}),
    next:["打开 index.html，照注释里的分镜改画面、动作和镜头",`node kit/oil.mjs look ${JSON.stringify(root)}${story.ratio&&story.ratio!=="16:9"?" --ratio "+story.ratio:""}   # 粗片，声音自动跟着动作排`]},null,2));
}
try{main()}catch(e){console.log(JSON.stringify({ok:false,stage:"new",error:e.message}));process.exitCode=1}
