// Only the sound-sheet inspector installs this listener. Observe public
// action calls (including older local style copies), never rewrite a project.
export function listenActions(){
  const marks=window.__oilMarks=[],seen=new WeakSet();
  const mark=(kind,at)=>{if(Number.isFinite(at)&&at>=0)marks.push({kind,at})};
  function observe(api){
    if(!api||typeof api!=="object"||seen.has(api)||api instanceof Node)return api;
    seen.add(api);
    for(const name of ["board","put","path","go","poke","script"]){
      const fn=api[name];
      if(typeof fn!=="function"||!Object.getOwnPropertyDescriptor(api,name)?.writable)continue;
      api[name]=function(...args){
        const out=fn.apply(this,args);
        if(name==="board")observe(out);
        if(name==="put"&&args[1]?.how!=="still")
          mark(args[1]?.how==="draw"?"pen":"drop",out?.land??out?.clock?.settle);
        if(name==="poke")mark("click",args[1]?.t);
        if(Array.isArray(args[0]))for(const s of args[0]){
          if(name==="go")mark(s?.by?"drag":"glide",s?.t);
          else if(s?.press||s?.click||s?.do==="click")mark(s.who?"drop":"click",s.t);
          else if(s?.grab||s?.do==="grab"){mark("drag",s.t);mark("drop",s.until)}
        }
        return out;
      };
    }
    return api;
  }
  let current;
  Object.defineProperty(window,"OilStyle",{configurable:true,get:()=>current,set(value){
    current=value;
    if(!value||typeof value.define!=="function")return;
    const define=value.define;
    current={...value,define(spec){
      const pack={...spec};
      for(const group of ["parts","moves"])if(spec[group]){
        pack[group]=Object.fromEntries(Object.entries(spec[group]).map(([k,make])=>
          [k,function(...args){return observe(make.apply(this,args))}]));
      }
      return define.call(value,pack);
    }};
  }});
}

export const captionSelector='[data-subtitle],[data-oil-subtitle],[data-layer="subtitle"],[data-role="subtitle"],[data-role="caption"],.subtitle,.subtitle-text,.subtitle-lane,.caption,.caption-text,#subtitle,#subtitles,#caption,#captions,#cap,#subs,.subtitles,.subs';

// Runs inside the page. Measure actual text runs, not the full subtitle lane.
// SVG paths or images are more precise than the zero-size OilKit tip anchor.
export function installContacts(captions){
  const cursors='[data-oil-cursor],[data-cursor-mode],[data-role="cursor"],#cursor,.cursor,.mouse-pointer,.cursor-sprite';
  const visible=el=>el.checkVisibility({opacityProperty:true,visibilityProperty:true});
  const inside=r=>r.width>0&&r.height>0&&r.bottom>0&&r.right>0&&r.top<innerHeight&&r.left<innerWidth;
  const textRuns=el=>{
    const nodes=document.createTreeWalker(el,NodeFilter.SHOW_TEXT),ranges=[];
    const range=document.createRange();
    for(let text;text=nodes.nextNode();){
      if(!text.data.trim()||!visible(text.parentElement))continue;
      range.selectNodeContents(text);
      for(const r of range.getClientRects())if(inside(r))ranges.push(r);
    }
    return ranges;
  };
  window.__oilContacts=()=>{
    const labels=[...document.querySelectorAll(captions)].filter(el=>visible(el)&&el.textContent.trim());
    const pointers=[...document.querySelectorAll(cursors)].filter(visible);
    const result={labels:labels.length,pointers:pointers.length,hits:[]};
    if(!labels.length||!pointers.length)return result;
    const boxes=[];
    for(const p of pointers){
      const art=[...p.querySelectorAll("svg path,svg polygon,svg circle,svg rect,img,canvas")].filter(visible)
        .map(x=>x.getBoundingClientRect()).filter(inside);
      if(!art.length)art.push(p.getBoundingClientRect());
      boxes.push(...art.filter(inside));
    }
    for(const el of labels)for(const r of textRuns(el)){
      const hit=boxes.find(q=>Math.min(q.right,r.right,innerWidth)>Math.max(0,q.left,r.left)&&
        Math.min(q.bottom,r.bottom,innerHeight)>Math.max(0,q.top,r.top));
      if(hit)result.hits.push({text:el.textContent.trim().slice(0,100),x:Math.round(hit.x),y:Math.round(hit.y)});
    }
    return result;
  };
}

// The lightweight pass uses authored positions, without capturing images or
// waiting for video decode. It does not replace any delivered-film checks.
export async function actionScan({browser,duration},request,info,W,H,fps){
  if(request.mode==="actions"){
    const marks=await browser.evaluate('window.__oilMarks.concat([...document.querySelectorAll("[data-oil-action][data-start]")].map(el=>({kind:el.dataset.oilAction,at:Number(el.dataset.start)})))');
    // Read the defaults embedded in this project's copy, never a newer installed style.
    const audio=await browser.evaluate('window.OilKit?.styled?.tokens?.audio');
    return {duration,events:info?.events??[],marks,...(audio?.shotSounds?{audio}:{})};
  }
  await browser.evaluate("("+installContacts.toString()+")("+JSON.stringify(captionSelector)+")");
  const first=Math.max(0,Math.round((request.start??0)*fps)),last=Math.min(Math.round(duration*fps),Math.round((request.end??duration)*fps));
  if(last<=first)throw Error("所选区间没有画面");
  const contacts=[];let labels=0,pointers=0,both=0;
  for(let i=first;i<last;i+=60){
    const input={i,end:Math.min(i+60,last),fps,W,H,duration};
    const rows=await browser.evaluate("("+measure.toString()+")("+JSON.stringify(input)+")");
    for(const {f,row} of rows){
      if(row.labels)labels++;
      if(row.pointers)pointers++;
      if(row.labels&&row.pointers)both++;
      for(const hit of row.hits){
        const prior=contacts.findLast(c=>c.text===hit.text&&c.last>=f-1);
        if(prior)prior.last=f;
        else contacts.push({...hit,first:f,last:f});
      }
    }
  }
  return {duration,fps,checked:last-first,labels,pointers,both,contacts};
}
async function measure({i,end,fps,W,H,duration}){
  const rows=[];
  for(let f=i;f<end;f++){
    window.__OIL_T__=f/fps;
    await window.renderAt(f/fps,{frameIndex:f,globalFrame:f,fps,totalFrames:Math.round(duration*fps),width:W,height:H,duration});
    for(const tl of Object.values(window.__timelines||{}))tl?.time?.(f/fps,false);
    rows.push({f,row:window.__oilContacts()});
  }
  return rows;
}
