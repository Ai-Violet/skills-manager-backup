if(data.link){
  const a=el(heading,"a","","风格画廊 ↗");
  a.href=data.link;
  a.target="_blank";
  a.rel="noopener noreferrer";
}
let drawer, drawerButton;
function toggleDrawer(){
  drawer.hidden=!drawer.hidden;
  drawerButton.setAttribute("aria-expanded",String(!drawer.hidden));
  document.body.classList.toggle("reading",!drawer.hidden);
}
if(data.script!=null){
  drawerButton=button(heading,"完整分镜",toggleDrawer,"shotlist");
  drawerButton.setAttribute("aria-expanded","false");
  drawer=el(document.body,"aside");
  drawer.hidden=true;
  const top=el(drawer,"div","bar");
  el(top,"h2","","完整镜头剧本");
  button(top,"收起  ↓",toggleDrawer);
  const content=el(drawer,"div","script");
  for(const line of data.script.split(/\r?\n/)){
    const match=line.match(/^#{1,6}\s+(.+)/);
    el(content,match?"h3":"div","",match?match[1]:line||" ");
  }
}
// Playback stays in reach below the pictures, including on a short or narrow screen.
document.body.append(controls);
new ResizeObserver(()=>document.body.style.setProperty("--dock",controls.offsetHeight+"px")).observe(controls);
const reduce=matchMedia("(prefers-reduced-motion: reduce)"),ease=getComputedStyle(main).getPropertyValue("--oil-ease").trim();
let zoom,original;
function closeZoom(){
  if(!zoom) return;
  for(const card of cards) card.inert=false;
  zoom.parentElement.querySelector(".details").inert=false;
  zoom.classList.remove("zoom","native");
  zoom.querySelector(".expand").textContent="⛶  全屏";
  zoom.querySelector(".actual").hidden=true;
  document.body.classList.remove("zooming");
  zoom=null;
  original.focus({preventScroll:true});
}
function enlarge(stage,expand,actual,media){
  if(zoom) return closeZoom();
  if(drawer && !drawer.hidden) toggleDrawer();
  zoom=stage;
  for(const card of cards) card.inert=card!==stage.parentElement;
  stage.parentElement.querySelector(".details").inert=true;
  original=expand;
  stage.classList.add("zoom");
  document.body.classList.add("zooming");
  expand.textContent="退出  Esc";
  actual.hidden=false;
  actual.textContent="1:1";
  actual.onclick=()=>{
    const native=stage.classList.toggle("native");
    actual.textContent=native?"适应":"1:1";
    media.style.setProperty("--w",(media.videoWidth||media.naturalWidth||1280)+"px");
    media.style.setProperty("--h",(media.videoHeight||media.naturalHeight||720)+"px");
  };
}
const videos=[],cards=[],soloButtons=[];
const play=button(controls,"▶  同步播放",toggle,"primary play");
play.title="空格键切换播放与暂停";
button(controls,"↺  重播",()=>{seek(0);if(!playing) toggle();});
const rates=[1,0.5].map(rate=>button(controls,rate+"×",()=>speed(rate)));
function speed(rate){
  videos.forEach(v=>v.playbackRate=rate);
  rates.forEach(b=>b.setAttribute("aria-pressed",String(parseFloat(b.textContent)===rate)));
}
let loop=true,playing=false,frame;
const repeat=button(controls,"循环",()=>{
  loop=!loop;
  repeat.setAttribute("aria-pressed",String(loop));
});
repeat.setAttribute("aria-pressed","true");
const scrub=el(controls,"div","oil-scrub"),track=el(scrub,"input");
track.type="range";
track.min=0;
track.max=1;
track.step="0.001";
track.value=0;
track.setAttribute("aria-label","同步进度");
track.oninput=()=>seek(+track.value);
const time=el(controls,"small","time","00:00.00 / 00:00.00");
const group=el(controls,"div","solo","独听");
group.title="数字键切换视频独听";
function solo(index){
  if(!soloButtons[index])return;
  const moving=!zoom&&!reduce.matches&&main.classList.contains("trio")&&main.querySelector(".audible");
  const frames=moving?cards.map(c=>c.querySelector(".stage")):[];
  const before=frames.map(f=>f.getBoundingClientRect());
  for(const f of frames)for(const a of f.getAnimations())a.cancel();
  for(const v of videos){
    const active=v.index===index;
    v.muted=!active;
    cards[v.index].classList.toggle("audible",active);
    soloButtons[v.index].setAttribute("aria-pressed",String(active));
    v.title=active?"播放或暂停":"点画面切换独听";
  }
  const after=frames.map(f=>f.getBoundingClientRect());
  frames.forEach((f,i)=>{
    const a=before[i],b=after[i];if(!b.width||!b.height)return;
    if(a.left===b.left&&a.top===b.top&&a.width===b.width)return;
    const transform=`translate(${a.left-b.left}px,${a.top-b.top}px) scale(${a.width/b.width},${a.height/b.height})`;
    f.animate([{transform},{transform:"none"}],{duration:300,easing:ease});
  });
}
function layout(){
  const wide=videos.length===3&&cards.length===3&&videos.every(v=>v.videoWidth>v.videoHeight*1.25);
  main.classList.toggle("trio",wide);
  if(wide)group.firstChild.textContent="主画面 · 独听";
}
main.style.setProperty("--count",data.items.length===4?2:Math.min(data.items.length,3));
data.items.forEach((c,i)=>{
  const card=el(main,"article","card");
  cards.push(card);
  caption(card,c,i);
  const stage=el(card,"div","stage");
  const viewport=el(stage,"div","viewport");
  const media=el(viewport,{video:"video",image:"img",html:"iframe"}[c.kind]);
  stage.style.aspectRatio=(data.ratio||"16:9").replace(":","/");
  function fit(w,h){if(!data.ratio && w && h) stage.style.aspectRatio=w+"/"+h;}
  if(c.kind==="video"){
    videos.push(media);
    media.index=i;
    media.preload="auto";
    media.playsInline=true;
    if(c.cover!=null)media.dataset.cover=c.cover;
    media.onloadedmetadata=()=>{fit(media.videoWidth,media.videoHeight);layout();update()};
    media.onclick=()=>{
      if(!zoom&&main.classList.contains("trio")&&!card.classList.contains("audible"))solo(i);
      else toggle();
    };
    media.onended=()=>{if(media===master()) finish();};
    soloButtons[i]=button(group,number(i),()=>solo(i));
    soloButtons[i].title="独听 "+c.name+" · "+(i+1);
  } else if(c.kind==="image"){
    media.alt=c.name;
    media.onload=()=>fit(media.naturalWidth,media.naturalHeight);
  } else {
    media.title=c.name;
    media.sandbox="allow-scripts";
    media.allow="autoplay 'none'";
  }
  media.onerror=()=>notice("无法载入 "+number(i)+" "+c.name);
  if(c.file!=null)media.dataset.file=c.file;else media.src=c.src;
  const badges=el(stage,"div","badges");
  el(badges,"span","zoom-index",number(i));
  if(c.kind!=="video") el(badges,"span","",c.kind==="html"?"独立 HTML":"静帧");

  const actual=button(badges,"1:1",null,"actual");
  actual.hidden=true;
  const expand=button(badges,"⛶  全屏",()=>enlarge(stage,expand,actual,media),"expand");
  details(card,c,i);
});
if(!videos.length) controls.hidden=true;
else {solo(videos[0].index);speed(1);}
function duration(v){return Number.isFinite(v.duration)?v.duration:0;}
function master(){return videos.reduce((a,b)=>duration(a)>=duration(b)?a:b);}
const clock=s=>String(Math.floor(s/60)).padStart(2,"0")+":"+String(Math.floor(s%60)).padStart(2,"0")+"."+String(Math.floor(s*100)%100).padStart(2,"0");
function update(){
  const v=master();
  track.max=duration(v)||1;
  track.value=v.currentTime;
  scrub.style.setProperty("--progress",100*track.value/track.max+"%");
  time.textContent=clock(v.currentTime)+" / "+clock(duration(v));
}
function seek(t){
  for(const v of videos){
    v.currentTime=Math.min(t,duration(v));
    if(playing && v.paused && t<duration(v)) start(v);
  }
  update();
}
function tick(){
  if(!playing) return;
  const t=master().currentTime;
  for(const v of videos){
    if(!v.seeking && t<duration(v) && Math.abs(t-v.currentTime)>.05) v.currentTime=t;
  }
  update();
  frame=requestAnimationFrame(tick);
}
function pause(){
  playing=false;
  cancelAnimationFrame(frame);
  videos.forEach(v=>v.pause());
  play.textContent="▶  同步播放";
  update();
}
function start(v){
  v.play().catch(err=>{
    if(playing && err.name!=="AbortError"){
      pause();
      notice("播放失败，请检查本地视频格式");
    }
  });
}
function toggle(){
  if(!videos.length) return;
  if(playing) return pause();
  if(master().ended || master().currentTime>=duration(master())) seek(0);
  playing=true;
  play.textContent="Ⅱ  同步暂停";
  for(const v of videos) if(!v.ended) start(v);
  tick();
}
function finish(){
  if(!playing || !master().ended) return;
  pause();
  if(loop) {seek(0);toggle();}
}
document.addEventListener("keydown",e=>{
  if($("dialog[open]")||e.altKey||e.ctrlKey||e.metaKey||e.repeat) return;
  if(e.code==="Space"){e.preventDefault();toggle();}
  if(/^[1-9]$/.test(e.key)) soloButtons[+e.key-1]?.click();
  if(e.key==="Escape"){
    if(zoom) closeZoom();
    else if(drawer && !drawer.hidden) toggleDrawer();
  }
});
