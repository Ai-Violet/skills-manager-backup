function mountReview(review,extra={}){
const $=s=>document.querySelector(s),v=$("#mainVid"),calm=matchMedia("(prefers-reduced-motion:reduce)");
const {cues,fps}=review,txt=$(".transcript"),track=$("#progress"),comment=$("#comment"),save=$("#save"),send=$("#send");
const pad=n=>String(n).padStart(2,"0"),stamp=(t,detail=true)=>{
  const n=Math.max(0,Math.round((Number.isFinite(t)?t:0)*100));
  return (n>=360000?pad(Math.floor(n/360000))+":":"")+pad(Math.floor(n/6000)%60)+":"+pad(Math.floor(n/100)%60)+(detail?"."+pad(n%100):"");
};
const esc=s=>String(s).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"})[c]);
let timer=0;
function toast(message,undo){
  const box=$("#toast"),button=box.querySelector("button");
  clearTimeout(timer);box.hidden=false;box.firstElementChild.textContent=message;
  button.hidden=!undo;button.onclick=()=>{box.hidden=true;undo?.()};timer=setTimeout(()=>box.hidden=true,undo?5500:2500);
}
function openTab(btn){
  if(!btn||btn.ariaPressed==="true")return;
  for(const b of btn.parentElement.querySelectorAll("button")){
    const panel=document.getElementById(b.getAttribute("aria-controls"));
    b.ariaPressed=String(b===btn);panel.hidden=b!==btn;
    if(panel.hidden)panel.querySelectorAll("video").forEach(video=>video.pause());
  }
  btn.parentElement.position();
  if(txt&&!txt.hidden)reveal(true);
}
for(const nav of document.querySelectorAll(".oil-tabs")){
  const cursor=nav.querySelector("i");
  nav.position=()=>{
    const b=nav.querySelector('[aria-pressed="true"]');
    cursor.style.transform="translate("+b.offsetLeft+"px,"+b.offsetTop+"px)";
    cursor.style.width=b.offsetWidth+"px";cursor.style.height=b.offsetHeight+"px";
  };
  nav.onclick=e=>openTab(e.target.closest("button"));
  new ResizeObserver(nav.position).observe(nav);nav.position();
}
let current=-1,manual=0,frame=0;
const rows=[];
if(txt){
  txt.innerHTML=cues.map((c,n)=>`<div class="cue"><button data-line="${n}" class="row" title="跳到 ${stamp(c.start)}"><span class="oil-time">${stamp(c.start,false)}</span><span>${esc(c.text)}</span></button></div>`).join("");
  for(const row of txt.children)rows.push(row);
  for(const type of ["wheel","touchstart","pointerdown"])txt.addEventListener(type,()=>manual=performance.now()+3000,{passive:true});
  txt.onclick=e=>{
    const b=e.target.closest("[data-line]");if(!b)return;
    const i=+b.dataset.line;seek(cues[i].start);extra.selectLine?.(i,b.parentElement);
  };
}
// 即使是上千句，播放时只更新上句和当前句。长句按可见边缘跟随，读别处时暂时不抢滚动。
function findLine(t){
  let l=0,h=cues.length;
  while(l<h){const m=(l+h)>>1;if(cues[m].start<=t+.0001)l=m+1;else h=m}
  return l&&t<cues[l-1].end?l-1:-1;
}
function reveal(force=false){
  if(!rows[current]||txt.hidden||(!force&&performance.now()<manual))return;
  const box=txt.getBoundingClientRect(),r=rows[current].getBoundingClientRect();
  if(r.top<box.top-1||r.bottom>box.bottom+1){
    const top=txt.scrollTop+r.top-box.top-Math.max(0,(box.height-r.height)*.36);
    txt.scrollTo({top,behavior:calm.matches||Math.abs(top-txt.scrollTop)>box.height*3?"instant":"smooth"});
  }
}
function highlight(t){
  const index=findLine(t);if(current===index)return;
  rows[current]?.classList.remove("current");current=index;
  rows[current]?.classList.add("current");extra.highlight?.(cues[index]);reveal();
}
const key="oil-review:"+review.key;
let notes=[],draft=null;
try{({notes=[],draft=null}=JSON.parse(localStorage.getItem(key))||{})}catch{}
let storeTimer;
function persist(){
  clearTimeout(storeTimer);
  try{localStorage.setItem(key,JSON.stringify({notes,draft}))}catch{toast("当前页面无法保存，请先复制意见")}
}
addEventListener("pagehide",persist);
function anchor(t){
  const b=$("#anchor");b.hidden=!v||!!draft?.general;if(v)b.textContent=stamp(draft?.at??t);
}
function paint(){
  const t=v?.currentTime||0,len=v?.duration;
  if(v){
    $("#timecode b").textContent=stamp(t);$("#timecode span").textContent=" / "+stamp(len);
    if(Number.isFinite(len)&&len>0){
      track.value=t;track.parentElement.style.setProperty("--progress",Math.min(100,t/len*100)+"%");
    }
  }
  highlight(t);if(!draft)anchor(t);
}
function tick(){paint();if(!v.paused&&!v.ended)frame=requestAnimationFrame(tick)}
function seek(t){
  if(!v)return;
  extra.stop?.();v.pause();openTab($('[data-tab="preview"]'));
  v.currentTime=Math.max(0,Math.min(Number.isFinite(v.duration)?v.duration:Infinity,t));
  paint();
}
function marks(){
  if(!v||!Number.isFinite(v.duration)||!v.duration)return;
  $("#ticks").innerHTML=notes.filter(n=>!n.general).map(n=>`<i style="left:${Math.min(100,n.at/v.duration*100)}%"></i>`).join("");
}
if(v){
  const play=$("#btnPlay"),load=$("#load");
  const toggle=async()=>{
    if(!v.paused){v.pause();return}
    extra.stop?.();
    try{await v.play()}catch(error){if(error.name!=="AbortError")toast("无法播放，请检查成片文件")}
  };
  play.onclick=toggle;v.onclick=()=>{if(!v.controls)toggle()};
  v.onplay=()=>{play.ariaLabel="暂停";play.querySelector("path").setAttribute("d","M6 5h3v14H6zM15 5h3v14h-3z")};
  v.onplaying=()=>{cancelAnimationFrame(frame);tick()};
  v.onpause=()=>{cancelAnimationFrame(frame);paint();play.ariaLabel="播放";play.querySelector("path").setAttribute("d","M6 4l13 8-13 8Z")};
  v.onloadedmetadata=()=>{if(Number.isFinite(v.duration))track.max=v.duration;marks();paint()};
  v.onloadeddata=()=>load.hidden=true;
  v.onerror=()=>{load.hidden=false;load.textContent="无法播放，请检查视频格式"};
  v.onseeked=paint;
  track.oninput=()=>seek(+track.value);
  $("#btnLoop").onclick=e=>{v.loop=!v.loop;e.currentTarget.ariaPressed=String(v.loop)};
  const speed=$("#btnSlow");
  v.addEventListener("ratechange",()=>{
    speed.ariaPressed=String(v.playbackRate===.25);
    speed.textContent=v.playbackRate+"×";
    speed.title=v.playbackRate===.25?"当前慢放，点击恢复正常速度":"当前正常速度，点击慢放";
  });
  speed.onclick=()=>{v.playbackRate=v.playbackRate===.25?1:.25};
  $("#btnStepBack").onclick=()=>seek(v.currentTime-1/fps);
  $("#btnStepFwd").onclick=()=>seek(v.currentTime+1/fps);
  $("#level").oninput=e=>{v.volume=+e.target.value;v.muted=!v.volume};
  $("#volume").onclick=()=>v.muted=!v.muted;
  v.addEventListener("volumechange",()=>{
    extra.volume?.(v);
    const b=$("#volume");$("#level").value=v.muted?0:v.volume;b.title=b.ariaLabel=v.muted?"取消静音":"静音";
    b.querySelector("path").setAttribute("d","M11 4L5 9H2v6h3l6 5z"+(v.muted?"M15 9l6 6m0-6-6 6":"M15 8q4 4 0 8M18 5q7 7 0 14"));
  });
  const full=$("#full");full.hidden=review.audio||(!v.requestFullscreen&&!v.webkitEnterFullscreen);
  full.onclick=async()=>{try{if(v.requestFullscreen)await v.requestFullscreen();else v.webkitEnterFullscreen()}catch{toast("当前浏览器不支持全屏")}};
  document.onfullscreenchange=()=>v.controls=document.fullscreenElement===v;
  for(const b of document.querySelectorAll(".jump-chip"))b.onclick=()=>seek(+b.dataset.t);
  $("#anchor").onclick=()=>seek(draft?.at??v.currentTime);
}
const pane=$("#tab-notes");
function list(){
  notes.sort((a,b)=>a.at-b.at);
  $("#count").textContent=notes.length||"";
  pane.innerHTML=notes.length?notes.map((n,id)=>{
    const c=!n.general&&cues[findLine(n.at)];
    return `<article class="note"><button data-at="${n.at}" class="row"><span class="oil-time">${n.general?"整片":stamp(n.at)}</span><span>${esc(n.text)}</span></button>${c?`<p>“${esc(c.text)}”</p>`:""}<footer><button data-edit="${id}">修改</button><button data-delete="${id}">删除</button></footer></article>`;
  }).join(""):'<div class="empty">在下方写意见，会记住当前时间。</div>';
  txt?.querySelectorAll(".marked").forEach(el=>el.classList.remove("marked"));
  for(const n of notes)if(!n.general)rows[findLine(n.at)]?.classList.add("marked");
  marks();
}
function editor(){
  const dirty=!!comment.value.trim();save.disabled=!dirty;send.disabled=!dirty&&!notes.length&&!extra.count?.();
  if(scope)scope.ariaPressed=String(!!draft?.general);
  $("#cancel").hidden=!draft;$("#label").textContent=draft?.id?"修改意见":"写意见";
  anchor(v?.currentTime||0);
  comment.style.height="";if(comment.scrollHeight>comment.clientHeight)comment.style.height=comment.scrollHeight+2+"px";
}
function reset(){
  draft=null;comment.value="";comment.blur();editor();persist();
}
function commit(){
  if(!comment.value.trim())return;
  const id=draft?.id||Date.now(),old=notes.find(n=>n.id===id),n={id,general:!!draft?.general,at:draft?.at??v?.currentTime??0,text:comment.value.trim()};
  if(old)Object.assign(old,n);else notes.push(n);
  reset();list();openTab($('[data-tab="notes"]'));
  const row=pane.children[notes.indexOf(old||n)];
  row?.scrollIntoView({block:"nearest",behavior:calm.matches?"instant":"smooth"});
}
comment.value=draft?.text??"";
const scope=$("#scope");
if(scope)scope.onclick=()=>{
  draft??={at:v.currentTime,text:""};draft.general=!draft.general;
  editor();comment.focus();persist();
};
comment.onfocus=()=>{extra.stop?.();v?.pause()};
comment.oninput=()=>{
  if(!draft)draft={at:v?.currentTime||0};
  draft.text=comment.value;if(!draft.id&&!draft.text&&!draft.general)draft=null;
  editor();clearTimeout(storeTimer);storeTimer=setTimeout(persist,180);
};
comment.onkeydown=e=>{
  if(e.isComposing||e.keyCode===229)return;
  if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();commit()}
  else if(e.key==="Escape"){e.preventDefault();reset()}
};
$("#compose").onsubmit=e=>{e.preventDefault();commit()};
$("#cancel").onclick=reset;
pane.onclick=e=>{
  const b=e.target.closest("button");if(!b)return;
  const {at,edit,delete:remove}=b.dataset;
  if(at!=null){seek(+at);return}
  if(edit!=null){
    const n=notes[edit];
    if(draft?.text.trim()&&draft.id!==n.id){toast("请先保存正在写的意见");comment.focus();return}
    if(draft?.id!==n.id)draft={...n};
    if(!n.general)seek(n.at);comment.value=draft.text;editor();comment.focus();persist();return;
  }
  const [n]=notes.splice(+remove,1);if(draft?.id===n.id)reset();
  list();editor();persist();toast("已删除意见",()=>{notes.push(n);list();editor();persist()});
};
function letter(){
  if(extra.message)return extra.message(notes,findLine);
  const lines=notes.map((n,k)=>{
    const c=cues[findLine(n.at)],quote=c?' · “'+c.text.replace(/\n/g," ")+'”':"";
    return `${k+1}. [${stamp(n.at)}]${quote}\n${n.text}`;
  });
  return [`《${review.title}》成片审阅，共 ${notes.length} 条意见。`,review.video?"成片文件："+review.video:"","请按原片时间逐条修改，保留其他部分。","",lines.join("\n\n"),review.technical.length?"\n自动检查结果，仅供定位，请以以上意见为准。\n"+review.technical.join("\n"):""].filter((x,i)=>x||i===3).join("\n");
}
send.onclick=async()=>{
  if(comment.value.trim())commit();
  const count=notes.length+(extra.count?.()||0);
  if(!count)return;
  const text=letter(),success="已复制 "+count+(extra.message?" 项修改":" 条意见")+"，粘贴给 AI";
  try{await navigator.clipboard.writeText(text);toast(success)}
  catch{
    const box=$("dialog"),area=box.querySelector("textarea");
    area.value=text;if(!box.open)box.showModal();area.select();
    if(document.execCommand?.("copy")){box.close();toast(success)}
  }
};
$("dialog button").onclick=()=>$("dialog").close();
document.addEventListener("keydown",e=>{
  if(e.altKey||e.ctrlKey||e.metaKey||e.isComposing||e.target.isContentEditable||/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)||$("dialog").open)return;
  if(e.key.toLowerCase()==="c"){e.preventDefault();comment.focus();return}
  if(!v||$("#tab-preview").hidden||e.target.tagName==="VIDEO")return;
  const id={" ":"btnPlay",ArrowLeft:"btnStepBack",ArrowRight:"btnStepFwd"}[e.key]||(e.code==="Space"?"btnPlay":null);
  if(id){e.preventDefault();if(!e.repeat||id!=="btnPlay")$("#"+id).click()}
});
list();editor();paint();
return {seek,editor,toast};
}
