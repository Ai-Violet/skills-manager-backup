const {execFileSync}=require("./run.cjs");
const {mkdirSync}=require("node:fs");
const {dirname,join}=require("node:path");
const {json}=require("./manifest.cjs");
const peak=e=>e.peak??(e.tStart+e.tEnd)/2;
// Project onto the chord, so both metrics are independent of scale and duration.
function ratios(samples){
  if(samples.length<3 || samples.some(s=>!s.screen)) return null;
  const a=samples[0].screen,b=samples.at(-1).screen;
  const dx=b.x-a.x,dy=b.y-a.y,length=Math.hypot(dx,dy);
  if(length<2) return null;
  const progress=samples.map(({screen:p})=>((p.x-a.x)*dx+(p.y-a.y)*dy)/(length*length));
  const lastOutside=samples.findLastIndex(({screen:p})=>Math.hypot(p.x-b.x,p.y-b.y)>.02*length);
  return {overshootRatio:progress.reduce((max,p)=>Math.max(max,p-1),0),
    settleRatio:(lastOutside+1)/(samples.length-1)};
}
function diagnose(samples,id,fps,settle){
  const clusters=[];
  function add(kind,t,details={}){
    const c=clusters.findLast(c=>c.kind===kind && t-c.end<=Math.max(.25,3/fps));
    if(c){c.end=t;c.count++;}
    else clusters.push({id,kind,start:t,end:t,count:1,...details});
  }
  for(const s of samples){
    if(!s.screen) add("missing",s.t);
    else if(s.clipped) add("clipping",s.t);
  }
  for(const axis of ["x","y"]){
    let last=0,held=0,drift=0;
    for(const [i,s] of samples.entries()){
      const p=samples[i-1];
      if(!s.screen || !p?.screen){last=held=drift=0;continue;}
      const d=s.screen[axis]-p.screen[axis];
      if(Math.abs(d)<.02){held++;continue;}
      if(held>=2 && Math.abs(d)>=3) add("step-"+axis,s.t,{held,jump:d});
      held=0;
      if(Math.abs(d)>.05){
        if(last*d<0){
          const cam=s.camera && p.camera?s.camera[axis]-p.camera[axis]:null;
          add("reversal-"+axis,s.t,{previous:last,delta:d,cameraDelta:cam,relativeDelta:cam==null?null:d-cam});
        }
        last=d;
      }
      if(i>=samples.length-Math.max(3,Math.ceil(.1*fps))) drift+=Math.abs(d);
    }
    if(settle && drift>2) add("unsettled-"+axis,samples.at(-1).t,{drift});
  }
  return clusters;
}
// Executed inside the renderer, after renderAt, timelines and media seeks.
function measure(subject,camera){
  function read(key){
    if(!key) return null;
    const a=window.__OIL_ANCHORS__?.[key];
    if(a) return {x:a.x,y:a.y,w:a.w||0,h:a.h||0};
    let el;
    try{el=document.querySelector(key);}catch{}
    if(!el || !el.getClientRects().length || getComputedStyle(el).visibility==="hidden") return null;
    const r=el.getBoundingClientRect();
    return {x:r.x+r.width/2,y:r.y+r.height/2,w:r.width,h:r.height};
  }
  const screen=read(subject),cam=read(camera);
  if(camera && !cam) throw Error("Missing camera "+camera);
  return {screen,camera:cam,relative:cam&&screen?{x:screen.x-cam.x,y:screen.y-cam.y}:null,
    clipped:screen && (screen.x-screen.w/2<0 || screen.y-screen.h/2<0 ||
      screen.x+screen.w/2>innerWidth || screen.y+screen.h/2>innerHeight)};
}
async function inspect({request:r,primary,info,W,H,FPS,root}){
  const {duration,browser,snapAt}=primary;
  if(!(Number.isFinite(FPS)&&FPS>0)) throw Error("Invalid fps");
  if(r.mode==="actions"||r.mode==="contacts")return (await import("./action-marks.mjs")).actionScan(primary,r,info,W,H,FPS);
  if(r.mode==="evidence") return evidence(primary,r.times);
  if(r.mode==="track") return track(primary,r.frames,FPS,W,H);
  if(r.mode==="ground") return ground(primary,FPS,W,H);
  if(r.mode==="scene") return scene(primary,FPS,W,H);
  if(r.mode==="handoff"){
    const cut=Number(r.at);
    if(!r.from||!r.to||!(cut>=2/FPS&&cut+2/FPS<=duration)) throw Error("Need --from, --to and two frames either side of --at");
    const samples=[[],[]];
    for(const i of [-2,-1,0,1,2]){
      await snapAt(cut+i/FPS,"measure");
      for(const side of i===0?[0,1]:[Number(i>0)]){
        const key=side?r.to:r.from;
        const {screen}=await browser.evaluate("("+measure+")("+JSON.stringify(key)+")");
        if(!screen)throw Error("Missing handoff point "+key+" at "+(cut+i/FPS));
        samples[side][Math.abs(i)]=screen;
      }
    }
    const f=side=>t=>samples[side][Math.round(Math.abs(t-cut)*FPS)];
    return require("./stage-math.js").checkHandoff(f(0),f(1),cut,{fps:FPS});
  }
  const cues=json(join(root,"cues.json"))?.events||[];
  if(!info?.events?.length){
    const recorded=json(join(root,"out/events.json"));
    if(recorded?.events?.length) info=recorded;
  }
  const events=info?.events?.length?info.events:cues.filter(c=>Number.isFinite(c.at)).map((c,i)=>({
    id:"cue-"+i,kind:c.type,tStart:c.at,tEnd:c.at,subject:"audio",basis:"audio cue"}));
  if(r.mode==="animatic"){
    if(!events.length) throw Error("No events or audio cues");
    const cuts=[...new Set([0,...events.map(e=>e.tStart)])].sort((a,b)=>a-b);
    return {duration,cuts:cuts.map((t,i)=>({t,end:cuts[i+1]??duration,events:events.filter(e=>e.tStart===t).map(e=>{
      const anchor=events.find(a=>a.id===e.causalAnchor);
      return {...e,peak:peak(e),outside:e.tEnd>duration,causality:!e.causalAnchor?"N/A":!anchor?"unknown":anchor.tStart>t?"before-cause":"ok"};
    })}))};
  }
  if(r.mode==="stills"){
    const n=Number(r.count||3);
    if(!Number.isInteger(n)||n<1||n>100) throw Error("Invalid count (1..100)");
    const times=r.times?r.times.split(",").map(Number):Array.from({length:n},(_,i)=>
      events.length>=n?peak(events[Math.floor((i+.5)*events.length/n)]):duration*(i+.5)/n);
    if(!times.length||times.some(t=>!(t>=0&&t<=duration))) throw Error("Invalid times");
    const frames=[];
    for(const t of times) frames.push(await snapAt(t));
    mkdirSync(dirname(r.out),{recursive:true});
    const cols=Math.min(4,times.length);
    execFileSync("ffmpeg",["-v","error","-y","-f","image2pipe","-c:v","mjpeg","-i","pipe:0","-vf",
      "scale=640:-2,format=rgb24,tpad=stop="+(cols*Math.ceil(times.length/cols)-times.length)+":color=white,tile="+cols+"x"+Math.ceil(times.length/cols),"-frames:v","1",r.out],{input:Buffer.concat(frames)});
    return {times};
  }
  const [start,end]=(r.range||"0.."+duration).split("..").map(Number);
  if(!(0<=start && start<end && end<=duration)) throw Error("Invalid range");
  const targets=r.selector?[{id:r.selector,subject:r.selector,tStart:start,tEnd:end}]:events.filter(e=>!e.basis && e.tStart<end && e.tEnd>=start);
  if(!targets.length) throw Error("Supply --selector or events");
  const tracks=[],clusters=[];
  for(const e of targets){
    const samples=[],camera=r.camera||e.camera;
    for(let f=Math.ceil(Math.max(start,e.tStart)*FPS);f/FPS<Math.min(end,e.tEnd+1e-8);f++){
      const t=f/FPS;
      await snapAt(t,"measure");
      const args=[e.selector||e.subject,camera].map(x=>JSON.stringify(x??null)).join(",");
      samples.push({t,...await browser.evaluate("("+measure+")("+args+")")});
    }
    if(!samples.length) throw Error("No frames for "+e.id);
    tracks.push({id:e.id,subject:e.subject,layer:e.layer,kind:e.kind,metrics:ratios(samples),samples});
    clusters.push(...diagnose(samples,e.id,FPS,r.settle||e.settle));
  }
  return {fps:FPS,width:W,height:H,tracks,clusters};
}
exports.inspect=inspect;

// Follow every painted element through real frames. Runs in the page, so a
// frame costs a layout, not a screenshot. Only changes are recorded.
// Where every piece of content stands, ten times a second through the whole film. Only for styles
// that live on one canvas: elsewhere a scene may be replaced in any way it likes.
async function ground({browser,duration},fps,W,H){
  const own=await browser.evaluate('window.OilKit?.styled?.tokens?.motion?.handoffs?.value?.ground==="canvas"');
  if(!own)return null;
  const rate=10,total=Math.floor((duration-1e-3)*rate)+1,out={rate,width:W,height:H,duration,items:[],shots:[]};
  await browser.evaluate("("+installGround+")()");
  for(let i=0;i<total;i+=50){
    const list=Array.from({length:Math.min(50,total-i)},(_,k)=>{const t=(i+k)/rate,frame=Math.round(t*fps);return [t,{globalFrame:frame,frameIndex:frame,totalFrames:Math.round(duration*fps),fps,fpsNum:fps,fpsDen:1,width:W,height:H,duration}]});
    out.shots.push(...await browser.evaluate("window.__oilGround("+JSON.stringify(list)+")"));
  }
  out.items=await browser.evaluate("window.__oilGroundItems");
  return out;
}
function installGround(){
  const ids=new Map(),items=window.__oilGroundItems=[];
  const hand=el=>el.dataset?.oilCursor||/(^|[-_ ])(cursor|mouse|pointer-?icon)([-_ ]|$)/i.test((el.id||"")+" "+(typeof el.className==="string"?el.className:""));
  window.__oilGround=async list=>{
    const shots=[];
    for(const [t,meta] of list){
      await window.__oilFrame(t,meta);
      const shot=[],hands=[],lines=[],fills=[],grips=[];
      (function walk(el,op){
        if(/^(script|style|link|template|defs)$/.test(el.localName)||el.dataset?.oilOverlay!=null||el.dataset?.role==="subtitle"||el.dataset?.layer==="subtitle")return;
        const cs=getComputedStyle(el);if(cs.display==="none")return;
        op*=+cs.opacity;if(op<.05)return;
        const shown=cs.visibility!=="hidden";
        if(hand(el)){if(shown){const r=el.getBoundingClientRect();hands.push([r.x,r.y]);
          if(el.dataset.mode==="hand-grab"&&el.dataset.held!=="false"&&r.x>=0&&r.x<innerWidth&&r.y>=0&&r.y<innerHeight)grips.push([r.x,r.y])}return}
        const words=[...el.childNodes].filter(n=>n.nodeType===3).map(n=>n.textContent.trim()).join(" ").trim(),media=/^(img|video|canvas)$/.test(el.localName);
        if(shown&&(media||words)){
          let r=el.getBoundingClientRect();
          if(words&&!media){const g=document.createRange();g.selectNodeContents(el);r=g.getBoundingClientRect()}
          if(r.width>3&&r.height>3){
            if(!ids.has(el)){ids.set(el,ids.size);items.push(media?(el.localName==="img"?"图 "+decodeURIComponent((el.currentSrc||el.src).split("/").at(-1).slice(0,24)):"画面"):"「"+words.replace(/\s+/g," ").slice(0,14)+"」")}
            else if(words.length>items[ids.get(el)].length-2&&!media)items[ids.get(el)]="「"+words.replace(/\s+/g," ").slice(0,14)+"」";
            shot.push([ids.get(el),Math.round(r.x),Math.round(r.y),Math.round(r.width),Math.round(r.height),+op.toFixed(2)]);
          }
        }
        // Drawings and painted blocks have no words, but they do fill a place.
        else if(shown){const r=el.getBoundingClientRect();if(r.width>40&&r.height>40&&r.width*r.height<innerWidth*innerHeight*.6&&(el.localName==="svg"||cs.backgroundImage!=="none"||!/rgba\(.*, 0\)|transparent/.test(cs.backgroundColor)||parseFloat(cs.borderTopWidth)>1))fills.push([Math.round(r.x),Math.round(r.y),Math.round(r.width),Math.round(r.height)])}
        // Lines being drawn lead the eye to what comes next.
        if(shown&&/^(path|line|polyline)$/.test(el.localName)&&(el.getAttribute("stroke")??"none")!=="none"){const r=el.getBoundingClientRect();if(r.width+r.height>20)lines.push([Math.round(r.x),Math.round(r.y),Math.round(r.width),Math.round(r.height)])}
        for(const c of el.children)walk(c,op);
      })(document.body,1);
      const sheet=document.querySelector("[data-oil-paper]"),dots=sheet?.previousElementSibling;
      let paper;
      if(sheet){
        const m=new DOMMatrix(getComputedStyle(sheet).transform);
        let synced=true;
        if(dots?.dataset.oilDots==="true"){
          // Dots are a vector pattern of five cells. Older projects still tile a background.
          const net=dots.querySelector("pattern"),style=getComputedStyle(dots),pair=x=>x.split(",").at(-1).trim().split(/ +/).map(parseFloat);
          const [dx,dy]=net?["x","y"].map(k=>+net.getAttribute(k)):pair(style.backgroundPosition),gap=net?net.getAttribute("width")/5:pair(style.backgroundSize)[0];
          const error=v=>Math.abs(v-Math.round(v/gap)*gap);
          synced=error(m.e-dx)<1&&error(m.f-dy)<1;
        }
        paper={x:m.e,y:m.f,z:m.a,synced};
      }
      shots.push({t,shot,hands,grips,paper,lines,fills});
    }
    return shots;
  };
}
// Where every visible thing stands, drawings included, ten times a second. Long films are read more sparsely.
async function scene({browser,duration},fps,W,H){
  const rate=Math.min(10,400/duration),total=Math.max(1,Math.floor((duration-1e-3)*rate)+1),shots=[];
  await browser.evaluate("("+installScene+")()");
  for(let i=0;i<total;i+=40){
    const list=Array.from({length:Math.min(40,total-i)},(_,k)=>{const t=(i+k)/rate,frame=Math.round(t*fps);return [t,{globalFrame:frame,frameIndex:frame,totalFrames:Math.round(duration*fps),fps,fpsNum:fps,fpsDen:1,width:W,height:H,duration}]});
    shots.push(...await browser.evaluate("window.__oilScene("+JSON.stringify(list)+")"));
  }
  return {rate,width:W,height:H,duration,shots,...await browser.evaluate("window.__oilSceneInfo()")};
}
function installScene(){
  const ids=new Map(),items=[];
  const own=el=>[...el.childNodes].some(n=>n.nodeType===3&&n.textContent.trim()),count=s=>{try{return document.querySelectorAll(s).length}catch{return 0}};
  const name=el=>{if(el.id)return "#"+CSS.escape(el.id);const c=(el.getAttribute("class")||"").trim().split(/\s+/).filter(Boolean);return c.map(x=>"."+CSS.escape(x)).find(s=>count(s)===1)??(c[0]?"."+CSS.escape(c[0]):"")};
  window.__oilScene=async list=>{
    const out=[];
    for(const [t,meta] of list){
      await window.__oilFrame(t,meta);const rows=[];
      (function walk(el,op,parent){
        if(/^(script|style|link|template|defs|clipPath|mask|pattern|filter|title|linearGradient|radialGradient|animate)$/.test(el.localName))return;
        if(el.dataset?.oilOverlay!=null||el.dataset?.oilCursor||el.dataset?.role==="subtitle"||el.dataset?.talk!=null)return;
        const cs=getComputedStyle(el);if(cs.display==="none")return;op*=+cs.opacity;
        let me=parent;const r=el.getBoundingClientRect();
        if(el!==document.body&&r.width>=8&&r.height>=8&&(ids.has(el)||ids.size<400)){
          if(!ids.has(el)){ids.set(el,ids.size);const sel=name(el);items.push({sel,only:!!sel&&count(sel)===1,text:own(el),leaf:!el.children.length||own(el)||/^(svg|img|video|canvas)$/.test(el.localName),art:/^(img|video|canvas|image)$/.test(el.localName)||el.localName==="svg"&&!!el.querySelector("path,circle,ellipse,polygon,image,rect")||/^(path|rect|circle|ellipse|polygon)$/.test(el.localName)&&cs.fill!=="none",fill:cs.backgroundImage!=="none"||!/transparent|, 0\)$/.test(cs.backgroundColor)||parseFloat(cs.borderTopWidth)>0,parent,tag:el.localName})}
          me=ids.get(el);const it=items[me];let px=0;
          // How tall the letters stand on a 1080 screen, whatever the camera does to them.
          if(it.text){it.words=el.textContent.replace(/\s+/g," ").trim().slice(0,40);const m=el.getScreenCTM?.(),z=m?Math.hypot(m.a,m.b):r.width/(el.offsetWidth||r.width);px=Math.round(parseFloat(cs.fontSize)*z*1080/Math.min(innerWidth,innerHeight))}
          rows.push([me,Math.round(r.x),Math.round(r.y),Math.round(r.width),Math.round(r.height),cs.visibility==="hidden"?0:+op.toFixed(2),px]);
        }
        for(const c of el.children)walk(c,op,me);
      })(document.body,1,-1);
      out.push(rows);
    }
    return out;
  };
  window.__oilSceneInfo=()=>{
    const films=window.__oilFilm??[],big=e=>{const r=e.getBoundingClientRect();return r.width>=innerWidth*.9&&r.height>=innerHeight*.9},kids=[...document.body.children].filter(e=>!/^(script|style|link|template)$/.test(e.localName));
    // One thing holding everything else can be the sheet itself. Otherwise the tool wraps the page.
    const one=kids.length===1&&big(kids[0])&&kids[0].localName!=="canvas"?name(kids[0])||kids[0].localName:"";
    return {items,films:films.length,acts:films.reduce((n,f)=>n+f.acts.length,0),styled:!!window.OilKit?.styled,root:one,lens:window.__oilLens?.()??null};
  };
}
async function track({browser,duration},frames,fps,W,H){
  const total=Math.round(duration*fps),out={fps,duration,width:W,height:H,items:{},rows:[],texts:[],covers:[],early:[]};
  const {captionSelector}=await import("./action-marks.mjs");
  await browser.evaluate("("+installTracker+")("+JSON.stringify(captionSelector)+")");
  for(let i=0;i<frames.length;i+=40){
    const list=frames.slice(i,i+40).filter(f=>f>=0&&f<total).map(f=>[f,Math.min(duration-1e-4,f/fps),
      {globalFrame:f,frameIndex:f,totalFrames:total,fps,fpsNum:fps,fpsDen:1,width:W,height:H,duration}]);
    const part=await browser.evaluate("window.__oilTrack("+JSON.stringify(list)+")");
    Object.assign(out.items,part.items);
    for(const key of ["rows","texts","covers","early"])for(const row of part[key])out[key].push(row);
  }
  return out;
}
function installTracker(captions){
  const ids=new Map(),last=new Map(),said=new Map(),nodes=[];
  const items={};
  const isCursor=el=>el.dataset?.oilCursor||/(^|[-_ ])(cursor|mouse|pointer-?icon)([-_ ]|$)/i.test((el.id||"")+" "+(typeof el.className==="string"?el.className:""));
  const own=el=>[...el.childNodes].filter(n=>n.nodeType===3).map(n=>n.textContent.trim()).join(" ").trim();
  const alpha=c=>c==="transparent"?0:/rgba|\//.test(c)?parseFloat(c.split(/[,/]/).at(-1)):1;
  function describe(el,cursor){
    if(cursor)return "光标";
    const text=(own(el)||el.textContent||"").replace(/\s+/g," ").trim().slice(0,14);
    const name=el.id?"#"+el.id:typeof el.className==="string"&&el.className.trim()?"."+el.className.trim().split(/\s+/)[0]:el.localName;
    const src=el.localName==="img"?decodeURIComponent((el.currentSrc||el.src).split("/").at(-1).slice(0,40)):"";
    return name+(src?"（图 "+src+"）":text?"「"+text+"」":"");
  }
  function idOf(el,parent,cursor){
    if(!ids.has(el)){ids.set(el,ids.size);nodes.push(el);
      items[ids.size-1]={name:describe(el,cursor),parent,cursor:!!cursor,text:false,tag:el.localName,caption:!!el.closest(captions),over:!!el.closest("[data-oil-overlay]"),made:!!el.closest("[data-oil-made]"),into:el.closest("[data-oil-into]")?.dataset.oilInto,talk:!!el.closest("[data-talk]")};}
    return ids.get(el);
  }
  const meet=(a,b)=>{const x=Math.max(a[0],b[0]),y=Math.max(a[1],b[1]);
    return [x,y,Math.max(0,Math.min(a[0]+a[2],b[0]+b[2])-x),Math.max(0,Math.min(a[1]+a[3],b[1]+b[3])-y)]};
  function inset(cs,r){
    const m=/^inset\(([^)]*)\)/.exec(cs.clipPath);
    if(!m)return null;
    const v=m[1].split(" round ")[0].trim().split(/\s+/);
    const at=(i,n)=>{const s=v[i]??v[i-2]??v[0];return s.endsWith("%")?parseFloat(s)*n/100:parseFloat(s)||0};
    const t=at(0,r.height),rt=at(1,r.width),b=at(2,r.height),l=at(3,r.width);
    return [r.x+l,r.y+t,Math.max(0,r.width-l-rt),Math.max(0,r.height-t-b)];
  }
  // A rule or dot that decorates a line of words, while none of those words show yet.
  const lone=new Map();
  const shows=(el,op=1)=>{const cs=getComputedStyle(el);op*=+cs.opacity;if(cs.display==="none"||op<.06)return false;
    if(cs.visibility!=="hidden"&&own(el)){const r=el.getBoundingClientRect(),c=inset(cs,r);if(r.width>1&&r.height>1&&!(c&&c[2]*c[3]<2))return true}
    return [...el.children].some(c=>shows(c,op))};
  const early=el=>{const words=[...el.parentElement?.children??[]].filter(x=>x!==el&&x.textContent.trim()&&!/^(script|style)$/.test(x.localName));
    return words.length>0&&words.length<4&&!own(el.parentElement)&&!words.some(x=>shows(x))?words[0]:null};
  window.__oilTrack=async list=>{

    const rows=[],texts=[],covers=[],ahead=[],round=n=>Math.round(n*10)/10;
    for(const [f,t,meta] of list){
      await window.__oilFrame(t,meta);
      const seen=new Set(),live=new Map(),movers=[];
      (function walk(el,op,clip,parent){
        if(/^(script|style|link|template)$/.test(el.localName))return;
        if(el.dataset?.role==="subtitle")return; // subtitles change line by line on purpose
        const cs=getComputedStyle(el);
        if(cs.display==="none")return;
        op*=+cs.opacity;
        if(op<.02)return;
        const cursor=isCursor(el),r=(cursor&&el.querySelector("svg,img")||el).getBoundingClientRect();
        const cut=inset(cs,r);if(cut)clip=meet(clip,cut);
        const svg=el.localName==="svg",media=/^(img|video|canvas)$/.test(el.localName);
        const text=!svg&&!!own(el);
        const fill=alpha(cs.backgroundColor)>.05||cs.backgroundImage!=="none";
        const painted=cs.visibility!=="hidden"&&(cursor||svg||media||text||fill||parseFloat(cs.borderTopWidth)>0);
        if(painted&&fill&&!text&&!cursor&&!media&&!el.children.length&&op>.3&&Math.min(r.width,r.height)>=1&&Math.min(r.width,r.height)<=14&&r.width*r.height>30&&r.width*r.height<innerWidth*innerHeight*.01){
          const v=meet(clip,[r.x,r.y,r.width,r.height]),mate=v[2]*v[3]>20&&early(el),was=lone.get(el);
          if(mate&&!was){lone.set(el,1);ahead.push([f,describe(el),describe(mate),...v.map(round),1])}
          else if(!mate&&was){lone.delete(el);ahead.push([f,describe(el),"",...v.map(round),0])}
        }
        let me=parent;
        if(painted&&r.width>3&&r.height>3){
          const v=meet(clip,[r.x,r.y,r.width,r.height]);
          me=idOf(el,parent,cursor);
          if(items[me])items[me].text=text;
          seen.add(me);
          // Frosted glass hides text behind it just as a solid card does.
          const solid=media||/blur\(\d{2,}/.test(cs.backdropFilter)||(fill&&(alpha(cs.backgroundColor)>.8||cs.backgroundImage!=="none"&&!/rgba|transparent|\/ 0/.test(cs.backgroundImage)));
          const row=[f,me,round(r.x),round(r.y),round(r.width),round(r.height),Math.round(op*100)/100,...v.map(round),+solid];
          const was=last.get(me);
          live.set(me,row);
          if(!was||row.some((n,i)=>i&&n!==was[i])){
            if(was&&!cursor&&v[2]*v[3]>innerWidth*innerHeight*.01&&op>.5&&
               Math.max(...[2,3,4,5].map(i=>Math.abs(row[i]-was[i])))>.4)movers.push([me,el,v]);
            rows.push(row);last.set(me,row);
          }
          if(text){const s=own(el);if(said.get(me)!==s){said.set(me,s);texts.push([f,me,s.slice(0,60)]);}}
        }
        if(svg&&!cursor)for(const line of el.querySelectorAll("path,line,polyline,circle,ellipse")){
          // A stroke being drawn moves its tip, though its box never changes.
          const dash=parseFloat(line.style.strokeDasharray||line.getAttribute("stroke-dasharray"));
          if(!(dash>0)||!line.getTotalLength)continue;
          const drawn=Math.max(0,Math.min(1,1-Math.abs(parseFloat(line.style.strokeDashoffset||line.getAttribute("stroke-dashoffset"))||0)/dash));
          const b=line.getBoundingClientRect(),scale=r.width/(el.viewBox?.baseVal?.width||r.width||1);
          const k=idOf(line,parent),v=meet(clip,[b.x,b.y,Math.max(9,b.width),Math.max(9,b.height)]);
          Object.assign(items[k],{line:true,name:"画的线 "+(line.id?"#"+line.id:"")});seen.add(k);
          const row=[f,k,round(b.x),round(b.y),round(drawn*line.getTotalLength()*scale),1,Math.round(op*100)/100,...v.map(round),0],was=last.get(k);
          if(!was||row.some((n,i)=>i&&n!==was[i])){rows.push(row);last.set(k,row);}
        }
        if(cursor||svg)return;
        if(cs.overflowX!=="visible"||cs.overflowY!=="visible")clip=meet(clip,[r.x,r.y,r.width,r.height]);
        for(const c of el.children)walk(c,op,clip,me);
      })(document.body,1,[0,0,innerWidth,innerHeight],-1);
      for(const [id,row] of last)if(!seen.has(id)&&row[6]){const gone=[f,id,...row.slice(2,6),0,0,0,0,0,0];rows.push(gone);last.set(id,gone);}
      if(!movers.length)continue;
      // Which painted, opaque neighbours sit on top of a moving element?
      const sheet=document.createElement("style");sheet.textContent="*{pointer-events:auto!important}";document.head.append(sheet);
      movers.sort((a,b)=>b[2][2]*b[2][3]-a[2][2]*a[2][3]);
      for(const [id,el,v] of movers.slice(0,6)){
        const hits=new Map();
        for(let i=0;i<49;i++){
          const x=v[0]+v[2]*(i%7+.5)/7,y=v[1]+v[3]*((i/7|0)+.5)/7;
          // A tilted thing does not fill its box. A corner it never reaches is not covered by anyone.
          const stack=document.elementsFromPoint(x,y);if(!stack.some(n=>n===el||el.contains(n)))continue;
          for(const top of stack){
            if(el.contains(top)||top.contains(el))break;
            const row=live.get(ids.get(top));
            if(!row||!row[11]||row[6]<.6||items[ids.get(top)]?.cursor||top.closest("[data-oil-cursor]"))continue;
            hits.set(ids.get(top),(hits.get(ids.get(top))||0)+1);break;
          }
        }
        for(const [by,n] of hits)covers.push([f,id,by,Math.round(n/.49)]);
      }
      sheet.remove();
    }
    return {items,rows,texts,covers,early:ahead};
  };
}

// Observe actual draw calls, never parse arbitrary constants as active styles.
function instrument(){
  const proto=CanvasRenderingContext2D.prototype;
  for(const method of ["fill","stroke","fillText","strokeText","fillRect","drawImage","putImageData"]){
    const original=proto[method];
    proto[method]=function(...args){
      const result=original.apply(this,args);
      if(this.canvas.isConnected && this.globalAlpha>.05){
        const d=window.__oilDraw;
        if(/Image/.test(method)) d.images=true;
        else if(!this.canvas.closest('[data-layer="product"],[data-role="subtitle"]')){
          const color=method.startsWith("stroke")?this.strokeStyle:this.fillStyle;
          if(typeof color==="string") d.colors.add(color);
          if(method.endsWith("Text")) d.fonts.add(this.font.replace(/[\d.]+px\s*/,""));
        }
      }
      return result;
    };
  }
}
function collect(){
  const d=window.__oilDraw,layout=[],texts=[];
  for(const el of document.querySelectorAll("body *")){
    if(el.closest('[data-layer="product"],[data-role="subtitle"],[data-layer="subtitle"]')) continue;
    const r=el.getBoundingClientRect(),s=getComputedStyle(el);
    if(!r.width || !r.height || r.right<=0 || r.left>=innerWidth || r.top>=innerHeight || r.bottom<=0 ||
       s.visibility==="hidden" || s.opacity==="0") continue;
    const text=[...el.childNodes].filter(n=>n.nodeType===3).map(n=>n.textContent).join("").trim();
    if(!text) continue;
    layout.push([Math.round(6*(r.x+r.width/2)/innerWidth),Math.round(6*(r.y+r.height/2)/innerHeight)]);
    texts.push(text.slice(0,60));
    if(el.closest('[data-layer="authored"]')){
      d.colors.add(s.color);
      d.fonts.add(s.fontWeight+" "+s.fontFamily);
    }
  }
  return {colors:[...d.colors],fonts:[...d.fonts],images:d.images,layout:layout.slice(0,16),texts:texts.slice(0,16)};
}
async function evidence({browser,snapAt,duration},times){
  const frames=[];
  await browser.evaluate("("+instrument+")()");
  for(const t of times){
    await browser.evaluate("void(window.__oilDraw={colors:new Set(),fonts:new Set(),images:false})");
    const image=await snapAt(t,"jpeg");
    const pixels=execFileSync("ffmpeg",["-loglevel","error","-i","pipe:0","-vf","scale=64:36","-pix_fmt","rgb24","-f","rawvideo","pipe:1"],{input:image});
    frames.push({t,...await browser.evaluate("("+collect+")()"),pixels:pixels.toString("base64")});
  }
  return {duration,frames,events:await browser.evaluate("window.__OIL_EVENTS__ || null")};
}
