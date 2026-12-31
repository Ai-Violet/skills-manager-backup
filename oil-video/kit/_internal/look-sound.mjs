// Nobody at a keyboard can hear a film. Draw it instead: when each sound lands, how heavy it is
// as heard, what the voice and the picture do at that moment. Then say what looks wrong.
import {spawnSync} from "./run.cjs";
import {existsSync,readFileSync,writeFileSync,rmSync} from "node:fs";
import {dirname,join} from "node:path";
import audio from "./audio-sources.cjs";
import cueGroups from "./cue-groups.cjs";
import {FONT_OPT} from "./cmp.mjs";
import {hearFilm} from "./look-film.mjs";

const SR=48000,json=f=>existsSync(f)?JSON.parse(readFileSync(f,"utf8")):null;
const median=l=>{const a=[...l].sort((x,y)=>x-y);return a.length?a[a.length>>1]:NaN},part=(l,p)=>{const a=[...l].sort((x,y)=>x-y);return a[Math.round((a.length-1)*p)]};
const split=pcm=>{const l=new Float32Array(pcm.length>>1),r=new Float32Array(l.length);for(let i=0;i<l.length;i++){l[i]=pcm[2*i];r[i]=pcm[2*i+1]}return [l,r]};
const KIND={sweep:["扫",[185,197,210]],tap:["轻敲",[120,143,168]],mid:["中",[76,139,217]],hit:["重",[226,75,49]],tail:["尾音",[240,166,50]],word:["逐词",[122,90,224]],land:["落定",[59,31,168]],plain:["一声",[76,139,217]]};
const s2=t=>t.toFixed(2)+" 秒",some=(l,n=6)=>l.slice(0,n).map(t=>t.toFixed(2)).join("、")+(l.length>n?" 秒等处":" 秒");

export function soundPicture({proj,film,hasAudio,cues,stem,used,events,vo,map,duration,energy,fps,turns,out,onTime}){
  if(map.slow!==1)return null;
  if(cues?.music&&proj)try{cues={...cues,music:audio.fitMusic(proj,cues.music,cues.duration??duration)}}catch{/* the mixer reports it */}
  const from=map.start,end=from+duration,off=new Set(used?.mutedUnderVoice??[]),lines=(events??[]).filter(e=>e.kind==="rhythm").map(e=>e.attributes.rhythm);
  const mix=hasAudio?split(audio.decode(film,2)):null,sfx=stem?split(audio.decode(stem,2)):null,all=[];
  for(const e of cues?.events??[]){
    if(e.role==="ambience"||e.loop)continue;
    // The mixer knows the moments of a group the page declared.
    const g=e.type==="group"?used?.groups?.find(x=>x.id===e.id):null;
    const add=(t,kind)=>Number.isFinite(t)&&t>=from&&t<end&&all.push({t:t-from,kind,id:e.id,muted:off.has(e.id)});
    if(e.type==="group"){for(const t of e.at??g?.at??[])add(t,e.weight==="tail"?"tail":"word");add(e.land??g?.land,"land")}
    else for(const t of [].concat(e.at))add(t,e.weight??"plain");
  }
  all.sort((a,b)=>a.t-b.t);
  if(!all.length&&!mix)return null;
  // Nothing but the film: listen to the mix itself.
  if(!cues&&mix){
    const h=hearFilm(mix,duration,energy,fps),whole=cueGroups.integrated(mix),top=h.hits.length?Math.max(...h.hits.map(o=>o.db)):null;
    if(whole<-23)h.bad.unshift({what:`整体只有 ${whole.toFixed(1)}，手机外放多半听不清`,fix:"整条调响。成片通常在 -14 到 -20"});
    else if(whole>-11)h.bad.unshift({what:`整体有 ${whole.toFixed(1)}，比一般视频响很多，容易刺耳`,fix:"整条调轻。成片通常在 -14 到 -20"});
    draw({out,duration,lines:[],all:h.hits.map(o=>({...o,kind:"plain"})),top,mix,vo:null,from,beat:null,energy,fps,late:new Set(),mute:h.mute});
    return {image:out,bad:h.bad,facts:[`整体响度 ${whole.toFixed(1)}`,...h.facts],text:[],heard:true};
  }
  const speech=vo?audio.analyse(vo,{mergeGapMs:120}).phrases.map(p=>({start:p.start-from,end:p.end-from})):[],over=t=>speech.some(p=>t>p.start-.02&&t<p.end);
  for(const [i,o] of all.entries()){
    const next=all.slice(i+1).find(x=>x.t>o.t+.02&&!x.muted)?.t??1e9;
    o.db=o.muted||!sfx?null:cueGroups.loudest(sfx,o.t+from-.01,o.t+from+Math.max(.05,Math.min(o.kind==="sweep"?.35:.12,next-o.t)));
    o.talk=over(o.t);
    const near=turns.filter(m=>Math.abs(m.t-o.t)<=.35);
    if(near.some(m=>m.from!==undefined&&o.t>=m.from-.045&&o.t<=m.t))o.gap=0;
    else if(near.length)o.gap=o.t-near.reduce((a,b)=>Math.abs(b.t-o.t)<Math.abs(a.t-o.t)?b:a).t;
  }
  const heard=all.filter(o=>o.db!==null&&o.db>-65),top=heard.length?Math.max(...heard.map(o=>o.db)):null,body=heard.filter(o=>o.kind!=="tail");
  const wide=body.length?part(body.map(o=>o.db),.9)-part(body.map(o=>o.db),.1):0,flat=body.length>=6&&wide<6;
  // A film without a score has no named weights: whatever is nearly the loudest is heavy.
  const heavy=body.filter(o=>["hit","land"].includes(o.kind)||o.kind==="plain"&&o.db>top-4);
  // Unscored taps in one quick run are heard as one gesture, not as several blows.
  const run=new Map();body.forEach((o,i)=>{const p=body[i-1];run.set(o,p&&o.kind==="plain"&&p.kind==="plain"&&o.t-p.t<.35?run.get(p):o)});
  const blows=[...new Map(heavy.map(o=>[run.get(o),o])).values()];
  const bad=[],say=(what,fix)=>bad.push({what,fix});
  if(lines.length&&!(cues?.events??[]).some(e=>e.weight))say("页面写了谱，声音还没照谱排","先跑 style cues");
  if(flat)say(`${body.length} 下里，响的和轻的只差 ${wide.toFixed(0)} 分贝，听着一样重`,"铺垫改成轻敲，每行只留一下重的");
  const gaps=body.slice(1).map((o,i)=>o.t-body[i].t).filter(g=>g>.03),mid=median(gaps);
  if(gaps.length>=7&&gaps.filter(g=>Math.abs(g-mid)<mid*.15).length>gaps.length*.7)say(`${gaps.length+1} 下里大多数都隔 ${mid.toFixed(2)} 秒，像节拍器`,"铺垫排密，重音前后留空");
  if(!flat){
    const crowd=blows.filter((o,i)=>i>=2&&o.t-blows[i-2].t<2.5);
    if(crowd.length)say(`重音太挤，${some(crowd.map(o=>o.t))}前后 2.5 秒里有三下以上`,"一行只留一个重音，其余降成轻敲");
    const tight=blows.filter(o=>{const n=body.find(x=>x.t>o.t+.03&&run.get(x)!==run.get(o));return n&&n.t-o.t<.4});
    if(tight.length)say(`重音后没留空，${some(tight.map(o=>o.t))}之后不到 0.4 秒又响了`,"重音后至少写两格空，画面一起停");
  }
  // Only the effects are asked: the music and the voice are the user's own.
  const dull=sfx?heard.filter(o=>o.kind!=="tail"&&boom(sfx,Math.max(0,o.t+from-.012))>.4):[];
  if(dull.length)say(`${some(dull.map(o=>o.t))}这${dull.length>1?"几":"一"}下偏低沉，四成以上的声音在 250 赫兹以下`,"换干脆一点的，sample 写 tape-switch、page-turn 或 ctrl-key，自己的音频先切掉低频。要更重，就在它前面多留一段静，别加低音。有意要一记鼓就留着");
  const same=new Map();for(const l of lines)same.set(l.score,(same.get(l.score)??0)+1);
  for(const [score,n] of same)if(n>2)say(`同一行谱 ${score} 用了 ${n} 次`,"换长短，去掉开头的扫，或只留一下");
  const early=heavy.filter(o=>!o.talk&&speech.some(p=>p.start-o.t>.04&&p.start-o.t<.35));
  if(early.length)say(`${some(early.map(o=>o.t))}的重音抢在开口之前`,"用 hit 钉到关键词上，或再晚一两帧");
  const loudTalk=heard.filter(o=>o.talk&&!["hit","mid","land"].includes(o.kind));
  if(loudTalk.length)say(`${loudTalk.length} 下压在说话上，${some(loudTalk.map(o=>o.t))}`,"挪进停顿，或去掉");
  const late=onTime?[]:heavy.filter(o=>Math.abs(o.gap??0)>.05);
  if(late.length)say(`重音和画面没对上：${late.slice(0,6).map(o=>`${s2(o.t)}${o.gap>0?"晚":"早"} ${Math.round(Math.abs(o.gap)*1000)} 毫秒`).join("，")}`,"声音和画面都从同一行谱取时刻");
  const facts=[],whole=mix?cueGroups.integrated(mix):null;
  if(whole!==null){
    facts.push(`整体响度 ${whole.toFixed(1)}`);
    // A few taps in a quiet film average low without being faint. Then only the heaviest one counts.
    if(cues?.music||speech.length||!all.length?whole<-23:cueGroups.loudest(mix,0,duration)<-23)say(`整体只有 ${whole.toFixed(1)}，手机外放多半听不清`,"先查音量有没有被单独调低，再重新混音。成片通常在 -14 到 -20");
  }
  const narration=vo?split(audio.decode(vo,2)):null;
  if(speech.length&&heavy.length&&whole!==null){
    const talk=cueGroups.integrated(narration),under=talk-median(heavy.map(o=>o.db));
    facts.push(`重音比人声低 ${under.toFixed(0)} 分贝`);
    if(under>24)say(`重音比人声低 ${under.toFixed(0)} 分贝，手机上多半听不见`,"把重音挪到停顿或句尾。整条要更响得请人听过再定");
  }
  let beat=null;
  if(cues?.music&&proj)try{
    const profile=audio.musicProfile(proj,cues.music);
    beat=profile.beat?.lift>=2?cueGroups.clock(profile.beat,{...cues.music,trackSec:profile.trackSec},end):null;
    if(!beat)facts.push("配乐没有稳定的拍子");
  }catch{/* the mixer already reports music it cannot read */}
  if(beat){
    facts.push(`配乐实测每分钟 ${beat.bpm} 拍`);
    const wrong=lines.find(l=>[.5,1,2].every(k=>Math.abs(l.bpm*k/beat.bpm-1)>.004)),half=beat.times.flatMap((t,i)=>[t,i+1<beat.times.length?(t+beat.times[i+1])/2:t]).map(t=>t-from);
    if(wrong)say(`谱按每分钟 ${wrong.bpm} 拍写，配乐实测 ${beat.bpm}，越往后越偏`,"用 audio beats 量，把 bpm 和第一拍填进谱");
    const firm=body.filter(o=>["hit","mid","word","land"].includes(o.kind)||o.kind==="plain"&&o.db>top-4),miss=firm.map(o=>Math.min(...half.map(t=>Math.abs(t-o.t))));
    if(!wrong&&firm.length>=3&&median(miss)>.035)say(`重的几下平均偏离拍点 ${Math.round(median(miss)*1000)} 毫秒`,"from 填第一拍的秒数，不从 0 起");
  }
  const text=lines.length?lines.flatMap(l=>{
    const first=l.marks[0]?.at-from;if(!(first>=0&&first<duration))return [];
    const mine=all.filter(o=>o.id===l.name||o.id?.startsWith(l.name+"-")&&/^(\d+|tail)$/.test(o.id.slice(l.name.length+1))),low=mine.filter(o=>o.muted).length,key=mine.find(o=>o.kind==="hit"||o.kind==="land"),after=key&&body.find(o=>o.t>key.t+.03);
    return [`${first.toFixed(2)} 秒  ${l.score===l.name?l.score:l.score+"  "+l.name}`+(key?`，${s2(key.t)}重落${after?"，之后空 "+(after.t-key.t).toFixed(1)+" 秒":""}`+(Math.abs(key.gap??0)>.02?`，比画面${key.gap>0?"晚":"早"} ${Math.round(Math.abs(key.gap)*1000)} 毫秒`:""):"")+(low?`，${low} 处压在说话上没有响`:"")];
  }):all.length?[`${all.length} 下，没有写谱`]:["没有音效单，只画了整条声音的起伏"];
  draw({out,duration,lines:lines.map(l=>({t:l.start??l.marks[0]?.at-from,score:l.score})).filter(l=>l.t>=0&&l.t<duration),all,top,mix,vo:narration,from,beat,energy,fps,speech,late:new Set(late)});
  return {image:out,bad,facts,text};
}

// Share of a sound that sits under 250 Hz. What was already ringing before it does not count.
export function boom([l,r],t){
  const at=Math.round(t*SR),energy=(from,n,cut)=>{let all=0,low=0,a1=0,a2=0,b1=0,b2=0;const w=2*Math.PI*250/SR,c=Math.cos(w),al=Math.sin(w)/1.4142,d=1+al,k=(1-c)/2/d;
    // A second-order low-pass, warmed up on what comes before.
    for(let i=from-2400;i<from+n;i++){const v=((l[i]??0)+(r[i]??0))/2,y=k*(v+2*a1+a2)+2*c/d*b1-(1-al)/d*b2;a2=a1;a1=v;b2=b1;b1=y;if(i>=from){all+=v*v;low+=y*y}}return [all/n,low/n]};
  const [a,b]=energy(at,Math.round(.22*SR)),[p,q]=energy(Math.max(0,at-Math.round(.1*SR)),Math.round(.09*SR));
  return a>2*p?Math.max(0,b-q)/(a-p):0;
}
// Plain rectangles plus labels, so it needs nothing but ffmpeg.
function draw({out,duration,lines,all,top,mix,vo,from,beat,energy,fps,late,mute=[]}){
  const per=duration<=24?duration:Math.max(20,duration/12),rows=Math.ceil(duration/per-1e-6),L=64,W=1600,X=(W-L-24)/per,BAR=110,ROW=vo?226:190,TOP=52,H=TOP+rows*ROW+6;
  const px=Buffer.alloc(W*H*3,255),labels=[];
  const box=(x,y,w,h,[r,g,b])=>{for(let j=Math.max(0,Math.round(y));j<Math.min(H,Math.round(y+h));j++)for(let i=Math.max(0,Math.round(x));i<Math.min(W,Math.round(x+Math.max(1,w)));i++){const k=(j*W+i)*3;px[k]=r;px[k+1]=g;px[k+2]=b}};
  const label=(x,y,s,size=15,color="0x5a626d")=>labels.push(`drawtext=${FONT_OPT}text='${String(s).replace(/[\\%]/g," ").replace(/([:,;[\]])/g,"\\$1").replaceAll("'","'\\\\\\''")}':expansion=none:fontsize=${size}:fontcolor=${color}:x=${Math.round(x)}:y=${Math.round(y+size)}-max_glyph_a`);
  let x=L;for(const [k,[name,c]] of Object.entries(KIND))if(all.some(o=>o.kind===k)){box(x,18,14,16,c);label(x+20,17,name);x+=44+16*name.length}
  label(x+10,17,"柱子越高听着越重  灰底是整条声音"+(beat?"  竖线是配乐的拍子":"")+(mute.length?"  红条是画面大变了但没有新的声音":late.size?"  红字是比画面晚或早多少毫秒":"")+(vo?"  人声条上 红线压着说话 灰线已静音":""));
  const level=(pcm,t,w)=>{const a=Math.max(0,Math.round(t*SR)),b=Math.min(pcm[0].length,Math.round((t+w)*SR));let s=0;for(let i=a;i<b;i+=4)s+=pcm[0][i]**2+pcm[1][i]**2;return b>a?10*Math.log10(s/((b-a)/4)+1e-12):-120};
  let loud=-120;if(mix)for(let t=0;t<duration;t+=.05)loud=Math.max(loud,level(mix,t,.05));
  const most=Math.max(1e-3,part(energy,.98));
  for(let r=0;r<rows;r++){
    const a=r*per,b=Math.min(duration,a+per),y=TOP+r*ROW,base=y+26+BAR,at=t=>L+(t-a)*X,inside=t=>t>=a-1e-6&&t<b;
    for(let i=0;i<(b-a)*X;i++){
      const t=a+i/X;
      if(mix){const h=Math.max(0,1+(level(mix,t,.03)-loud)/36)*BAR*.9;box(L+i,base-h,1,h,[238,241,244])}
      const e=Math.max(0,...energy.slice(Math.floor(t*fps),Math.max(Math.floor(t*fps)+1,Math.floor((t+1/X)*fps)))),q=Math.min(1,Math.sqrt(e/most));if(e>.03)box(L+i,base+8,1,14,[215-150*q,225-120*q,232-90*q]);
      if(vo){const h=Math.max(0,Math.min(1,(level(vo,t+from,.03)+50)/35))*26;box(L+i,base+43-h/2,1,h,[178,188,199])}
    }
    if(beat)for(const t of beat.times)if(inside(t-from))box(at(t-from),y+26,1,BAR,[214,220,227]);
    box(L,base,(b-a)*X,2,[150,160,170]);label(8,base+6,"画面");if(vo)label(8,base+34,"人声");
    for(const m of mute)if(inside(m.start))box(at(m.start),base+24,Math.max(6,(m.end-m.start)*X),4,[214,40,40]);
    const foot=base+(vo?60:30);
    for(let t=Math.ceil(a-1e-6);t<=b+1e-6;t+=per>60?5:1){box(at(t),base,1,6,[120,130,140]);label(at(t)-4,foot,t,13,"0x8a94a0")}
    let edge=-1,red=-1;for(const l of lines)if(inside(l.t)){const p=at(l.t),up=p<edge;label(p,y+(up?-12:4),l.score,16,"0x30363e");edge=up?edge:p+l.score.length*9+6}
    for(const o of all)if(inside(o.t)){
      const p=at(o.t),[,c]=KIND[o.kind]??KIND.plain;
      if(vo&&o.talk)box(p,base+30,2,26,o.muted?[120,130,140]:[214,40,40]);
      if(o.muted||o.db===null&&top!==null){box(p,base-8,2,8,[170,178,187]);continue}
      const h=o.db===null?BAR*.5:Math.max(4,(1+(o.db-top)/30)*BAR);
      box(p,base-h,{tap:4,tail:3,sweep:14}[o.kind]??7,h,c);
      if(late.has(o)){box(p,base+6,3,18,[214,40,40]);if(p>red)red=p+52,label(p+9,base-h-2,(o.gap>0?"晚":"早")+Math.round(Math.abs(o.gap)*1000),15,"0xd62828")}
    }
  }
  const script=out+".txt";writeFileSync(script,labels.join(","));
  const r=spawnSync("ffmpeg",["-y","-v","error","-f","rawvideo","-pix_fmt","rgb24","-s",W+"x"+H,"-i","-","-filter_script:v",script,"-frames:v","1",out],{input:px,maxBuffer:1024**3});
  rmSync(script,{force:true});
  if(r.status!==0)throw Error(String(r.stderr).slice(0,300));
}

export function soundReport(r){
  if(!r)return [];
  return ["## 声音",`先看声音图：${r.image}`,...(r.facts.length?[r.facts.join("，")+"。"]:[]),...r.text.map(t=>"- "+t),"",
    ...(r.bad.length?["声音上值得怀疑的：",...r.bad.map((b,i)=>`${i+1}. ${b.what}。先试：${b.fix}。`)]:["声音上没有量出问题。好不好听仍要请人听。"]),""];
}
