import {readFileSync,writeFileSync} from "node:fs";
import {join,dirname,basename,extname,resolve} from "node:path";
import assets from "./local-assets.cjs";

// Serialized into the running page. The OilKit root is anchored at the tip.
// For a tilted arrow use the real SVG point, as the click inspector does.
export function cursorPoint(w,h){
  const seen=[];
  for(const el of document.querySelectorAll("[data-oil-cursor],[data-cursor-mode]")){
    if(!el.checkVisibility({opacityProperty:true,visibilityProperty:true}))continue;
    const r=el.getBoundingClientRect();
    if(!r.width&&!r.height&&![...el.children].some(c=>c.checkVisibility({opacityProperty:true,visibilityProperty:true})))continue;
    const matrix=el.dataset.mode==="arrow"&&el.querySelector('svg[data-art-mode="arrow"]')?.getScreenCTM();
    const {x,y}=matrix?new DOMPoint(0,0).matrixTransform(matrix):{x:r.left+r.width/2,y:r.top+r.height/2};
    if(x>=0&&x<=innerWidth&&y>=0&&y<=innerHeight)seen.push([x*w/innerWidth,y*h/innerHeight]);
  }
  return seen.length===1?seen[0]:null;
}

export async function inspectSeams(info,o,sheet){
  const {file,fps,width,height}=info,frames=info.frames||Math.round(info.duration*fps);
  const name=basename(file,extname(file)),root=dirname(file);
  const local=(p,mode)=>assets.local(dirname(p),basename(p),mode);
  const read=p=>JSON.parse(readFileSync(local(p),"utf8"));
  let cuts;
  const points=new Map();
  if(o.at!==undefined){
    cuts=o.at.split(",").map(t=>Math.round(Number(t)*fps));
  }else{
    // Never follow project paths or run code named by a video sidecar.
    const path=join(root,name+".chapters.json");
    let data;
    try{data=read(path)}catch{throw Error("读不到分章记录，旧片用 --seams --at 12,30 指定换章秒数")}
    if(data.mode!=="chapters"||data.sha256!==assets.hash(local(file))||data.frames!==frames||
      data.width!==width||data.height!==height||Math.abs(data.fpsNum/data.fpsDen-fps)>1e-5)
      throw Error("分章记录与成片不符，请重新导出或用 --at 指定换章秒数");
    cuts=data.chapters.slice(1).map(c=>c.startFrame);
    for(const c of data.chapters)for(const [i,xy] of Object.entries(c.cursorEdges??{}))
      if(/^\d+$/.test(i)&&+i<c.frames)points.set(c.startFrame+Number(i),xy);
  }
  if(!cuts.length||cuts.some(f=>!Number.isSafeInteger(f)||f<=0||f>=frames))throw Error("需要片内至少一个换章点");
  if(o.cursor)for(const [i,xy] of Object.entries(read(resolve(o.cursor)))){
    if(!/^\d+$/.test(i)||+i>=frames)throw Error("光标文件需要从 0 开始的成片帧号");
    points.set(Number(i),xy);
  }
  const point=f=>{
    const p=points.get(f);
    return Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&p[0]>=0&&p[1]>=0&&p[0]<=width&&p[1]<=height?p:null;
  };
  const threshold=Math.hypot(width,height)*.035;
  function step(frame){
    const from=point(frame-1),to=point(frame);
    const d=from&&to?Math.hypot(to[0]-from[0],to[1]-from[1]):null;
    return {frame,from,to,distance:d===null?null:+d.toFixed(2),jump:d===null?null:d>threshold};
  }
  const dir=local(resolve(o.out||join(root,"look-"+name)),"mkdir");
  const save=name=>assets.local(dir,name,"output");
  const seams=[],lines=["# 换章接缝","","帧号从 0 开始。黄色标出相邻两章的末帧和首帧。光标单帧位移超过画面对角线的 3.5%（"+threshold.toFixed(1)+" 像素）会提醒复查。"];
  for(const f of new Set(cuts)){
    const image=save("seam-"+f+".jpg");
    const list=Array.from({length:8},(_,i)=>f-4+i).filter(n=>n>=0&&n<frames);
    await sheet(info,list,image,{mark:[f-1,f],row:true});
    const boundary=step(f),steps=list.slice(1).map(step);
    seams.push({...boundary,image,frames:list,steps});
    const label=boundary.distance===null?"光标位置未知，请看图核对":"光标移动 "+boundary.distance+" 像素"+(boundary.jump?"，请复查跳动":"");
    lines.push("","## "+(f/fps).toFixed(3)+" 秒，F"+(f-1)+" → F"+f+"，"+label,"","![接缝]("+basename(image)+")","",
      steps.map(s=>"F"+s.frame+" "+(s.distance===null?"未知":s.distance+"px"+(s.jump?" ⚠":""))).join(" · "));
  }
  const report=save("seams.md"),data={report,file,threshold,seams};
  writeFileSync(report,lines.join("\n")+"\n");
  writeFileSync(save("seams.json"),JSON.stringify(data,null,2)+"\n");
  console.log(o.json?JSON.stringify(data):lines.join("\n")+"\n\n"+report);
}
