import {execFileSync} from "./run.cjs";
import {dependency} from "./static.mjs";

// Called only in native double-resolution exports. Keep the largest observed
// projected bounds per source/fit, rather than returning every box over CDP.
export function installSizes(){
  const sizes=new Map();
  let last=-Infinity;
  function add(el,src,fit,t,width,height,background=false){
    src=window.__oilSource?.(src)??src;
    if(!src||/\.svg(?:$|[?#])|^data:image\/svg/i.test(src)||!el.checkVisibility({opacityProperty:true,visibilityProperty:true}))return;
    const box=el.getBoundingClientRect();
    if(box.right<=0||box.bottom<=0||box.left>=innerWidth||box.top>=innerHeight||!box.width||!box.height)return;
    const selector=el.id?"#"+CSS.escape(el.id):el.localName;
    let file;
    try{file=src.startsWith("data:")?"内嵌图片 "+selector:decodeURIComponent(new URL(src,location.href).pathname)}catch{return}
    const w=Math.ceil(box.width*devicePixelRatio),h=Math.ceil(box.height*devicePixelRatio);
    const item={file,selector,t,w,h,width,height,fit,background};
    for(const side of ["w","h"]){
      const key=JSON.stringify([file,selector,fit,side]);
      if((sizes.get(key)?.[side]||0)<item[side])sizes.set(key,item);
    }
  }
  window.__oilScreenSizes=t=>{
    if(t==null)return [...new Set(sizes.values())];
    for(const el of document.querySelectorAll("img,video")){
      const img=el.localName==="img";
      add(el,el.currentSrc||el.src,getComputedStyle(el).objectFit,t,img?el.naturalWidth:el.videoWidth,img?el.naturalHeight:el.videoHeight);
    }
    if(t-last<.5)return;
    last=t;
    for(const el of document.querySelectorAll("html,body,body *")){
      const style=getComputedStyle(el);
      const match=style.backgroundImage.match(/^url\("(.+)"\)$/);
      if(match&&["cover","contain","100% 100%"].includes(style.backgroundSize))
        add(el,match[1],style.backgroundSize,t,0,0,true);
    }
  };
}
export async function resolutionWarnings(browsers,inputs,root,host){
  const rows=(await Promise.all(browsers.map(b=>b.evaluate("window.__oilScreenSizes()")))).flat();
  const physical=new Map(),warnings=new Map();
  if(host)rows.push({file:host.path,selector:"--host",t:0,w:host.box[2],h:host.box[3],width:host.width,height:host.height,fit:"cover"});
  for(const r of rows){
    const key=r.file.startsWith("/__kit__/")?r.file:r.file.slice(1);
    let {width,height}=r;
    if(inputs.has(key)&&(r.background||width<r.w||height<r.h)){
      if(!physical.has(key)){
        try{
          const probe=execFileSync("ffprobe",["-v","error","-select_streams","v:0","-show_entries","stream=width,height","-of","json",dependency(root,key)],{encoding:"utf8"});
          physical.set(key,JSON.parse(probe).streams[0]??null);
        }catch{physical.set(key,null)}
      }
      if(physical.get(key))({width,height}=physical.get(key));
    }
    if(!width||!height)continue;
    const k=/^(contain|scale-down)$/.test(r.fit)?Math.min(r.w/width,r.h/height):Math.max(r.w/width,r.h/height);
    if(k<=1.01||k<=(warnings.get(r.file)?.scale||0))continue;
    warnings.set(r.file,{file:r.file,selector:r.selector,at:+r.t.toFixed(3),source:[width,height],box:[r.w,r.h],scale:+k.toFixed(2)});
  }
  return [...warnings.values()];
}
