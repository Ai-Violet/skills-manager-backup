"use strict";
const $ = s=>document.querySelector(s);
const heading=$("#heading"),controls=$("#controls"),main=$("main");
function el(parent,tag,cls="",text) {
  const node=document.createElement(tag);
  if(cls) node.className=cls;
  if(text!=null) node.textContent=text;
  parent.append(node);
  return node;
}
function button(parent,text,action,cls=""){
  const b=el(parent,"button",cls,text);
  b.type="button";
  if(parent.closest(".actions,.commands,dialog,aside"))b.classList.add("oil-btn");
  b.onclick=action;
  return b;
}
const number=i=>String(i+1).padStart(2,"0");
document.title=data.title;
document.body.className=data.catalog?"catalog":"explorer";
const title=el(heading,"div","title");
if(!data.catalog)el(title,"small","",data.round);
el(title,"h1","",data.title).title=data.title;
function caption(card,c,i){
  const cap=el(card,"div","cap");
  const index=el(cap,"small","index");
  el(index,"strong","",number(i));

  const tags=el(cap,"div","tags");
  for(const tag of c.traits||[]) el(tags,"span","",tag);
  if(c.recommended) el(tags,"b","","推荐");
}
let timer;
function notice(text){
  const toast=$("output");
  toast.textContent=text;
  toast.hidden=false;
  clearTimeout(timer);
  timer=setTimeout(()=>toast.hidden=true,3200);
}
function edit(command,manual=false){
  const modal=el(document.body,"dialog");
  el(modal,"h2","",manual?"请手动复制口令":"补充偏好");
  const field=el(modal,"textarea");
  field.value=manual?command:"";
  field.placeholder="例如，保留配色，镜头再慢一点";
  const row=el(modal,"div","actions");
  button(row,"关闭",()=>modal.close());
  if(!manual) button(row,"复制口令",()=>{
    modal.close();
    copy(command+(field.value.trim()?"\n备注："+field.value.trim():""));
  },"primary");
  modal.onclose=()=>modal.remove();
  modal.showModal();
  field.focus();
  field.select();
}
async function copy(command){
  try { await navigator.clipboard.writeText(command); }
  catch {
    const field=el(document.body,"textarea","fallback");
    field.value=command;
    field.select();
    let ok=false;
    try {ok=document.execCommand("copy");} catch {}
    field.remove();
    if(!ok) return edit(command,true);
  }
  notice("已复制　"+command);
}
function details(card,c,i){
  const body=el(card,"section","details");
  const name=el(body,"div","name");
  el(name,"h2","",c.name).title=[c.name,c.concept].filter(Boolean).join(" · ");
  if(c.concept)el(body,"p","concept",c.concept).title=c.concept;
  const more=el(body,"details","specs");
  el(more,"summary","","细节");
  const swatches=el(more,"div","palette");
  for(const color of c.palette||[]){
    const swatch=el(swatches,"span","swatch");
    swatch.title=color;
    swatch.style.backgroundColor=color;
  }
  const list=el(more,"dl");
  for(const [label,value] of [["镜头",c.camera],["配乐",c.music],["字体",c.typography],["道具",c.props]]){
    if(!value) continue;
    el(list,"dt","",label);
    el(list,"dd","",value);
  }

  if(!list.children.length&&!swatches.children.length)more.remove();
  const actions=el(name,"div","actions");
  const command=data.round+"：选 "+number(i)+" "+c.name;
  button(actions,"选用",()=>copy(command),"primary choose");
  button(actions,"备注",()=>edit(command));
}
