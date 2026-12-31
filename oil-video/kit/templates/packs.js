document.body.classList.add("packs");
// Each pack brings its own short caption, so the page lists exactly what is installed.
const order=["白板与手绘","桌面与系统","发布会与视觉","演示与文档"];
const cards=data.items.map((c,i)=>{
  const {group="演示与文档",name=c.name,phrase="自定义风格"}=c.gallery??{};
  const card=el(main,"article","card");
  card.dataset.group=group;
  const frame=el(card,"div","pack-preview");
  if(c.image){
    const img=el(frame,"img");
    img.alt=name+" 预览";img.src=c.image;
  }else{
    frame.style.background=c.palette[0]||"var(--stage)";
    el(frame,"strong","",name);
  }
  const body=el(card,"section","details");
  const copyBlock=el(body,"div","card-copy");
  const heading=el(copyBlock,"div","name");
  el(heading,"h2","",name);
  if(c.isDefault)el(heading,"small","","默认");
  el(copyBlock,"p","concept",phrase);
  const actions=el(body,"div","actions");
  const ref="「"+name+"」";
  button(actions,"选用",()=>copy("用"+ref+"风格做：")).title="复制选用「"+name+"」的口令";
  button(actions,"对比",()=>copy("用"+ref+"风格做三个方向对比："),"compare").title="复制三方向对比口令";
  return card;
});
const present=new Set(cards.map(card=>card.dataset.group));
const reduced=matchMedia("(prefers-reduced-motion: reduce)");
const ease=getComputedStyle(main).getPropertyValue("--oil-ease").trim();
function position(){
  const b=controls.querySelector('[aria-pressed="true"]');
  marker.style.width=b.offsetWidth+"px";marker.style.height=b.offsetHeight+"px";
  marker.style.transform="translate("+b.offsetLeft+"px,"+b.offsetTop+"px)";
}
function filter(b,label){
  if(b.ariaPressed==="true")return;
  const from=new Map();
  if(!reduced.matches){
    for(const card of cards)if(!card.hidden)from.set(card,card.getBoundingClientRect());
  }
  for(const item of controls.querySelectorAll("button"))item.setAttribute("aria-pressed",String(item===b));
  position();
  let count=0;
  for(const card of cards){
    card.getAnimations().forEach(a=>a.cancel());
    card.hidden=label!=="全部"&&card.dataset.group!==label;
    if(!card.hidden)count++;
  }
  main.classList.toggle("single",count===1);
  $("footer small").textContent=count+" 款风格";
  if(reduced.matches||!from.size)return;
  // Capture before cancelling a previous move, then measure the final grid in one pass.
  const targets=cards.filter(c=>!c.hidden).map(c=>[c,c.getBoundingClientRect()]);
  for(const [card,to] of targets){
    if(to.top>innerHeight||to.bottom<0)continue;
    const old=from.get(card);
    const x=old?old.left-to.left:0,y=old?old.top-to.top:8;
    if(x||y)card.animate([{translate:x+"px "+y+"px",opacity:old?1:0},{translate:"0 0",opacity:1}],{duration:old?280:200,easing:ease});
  }
}
for(const label of ["全部",...order.filter(g=>present.delete(g)),...present]){
  const b=button(controls,label,()=>filter(b,label));
}
const marker=el(controls,"i","oil-cursor");
controls.firstChild.click();
new ResizeObserver(position).observe(controls);
const commands=el($("footer"),"details","commands");
el(commands,"summary","","创建与导入");
for(const [label,cmd] of [["新建风格","node kit/oil.mjs style init --name my-style"],["从视频学习","node kit/oil.mjs style learn-video ref.mp4 --name study"]]){
  const line=el(commands,"div");
  el(line,"span","",label);el(line,"code","",cmd);
  button(line,"复制",()=>copy(cmd));
}
