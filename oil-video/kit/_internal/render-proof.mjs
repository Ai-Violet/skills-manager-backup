// One state digest per output frame, plus hashes of real pre-encode
// screenshots. A missing/unknown state can never match, even another null.
export function installProof(){
  let uncertain;
  const flag=why=>{uncertain??=why};
  for(const [obj,name] of [[Math,"random"],[crypto,"getRandomValues"],[crypto,"randomUUID"],[Element.prototype,"attachShadow"]]){
    const fn=obj[name];
    if(fn)obj[name]=function(...args){flag(name);return fn.apply(this,args)};
  }
  // A style pack embeds its own fonts and is always invalidated as a unit.
  const add=document.fonts.add;
  document.fonts.add=function(...args){
    if(document.currentScript?.src!==location.origin+"/oil-style.js")flag("dynamic font");
    return add.apply(this,args);
  };
  let drawing=false;
  for(const name of ["setTimeout","setInterval","requestAnimationFrame","requestIdleCallback","queueMicrotask"]){
    const original=window[name];
    if(original)window[name]=function(...args){
      if(drawing)flag("deferred draw: "+name);
      return original.apply(this,args);
    };
  }
  window.__oilPaint=(render,t,meta)=>{
    drawing=true;
    try{return Reflect.apply(render,window,[t,meta])}finally{drawing=false}
  };
  const bad="canvas,iframe,object,embed,animate,animateTransform,animateMotion,set,foreignObject,input,select,textarea,marquee,[contenteditable],audio,track,svg image,svg use";
  const encoder=new TextEncoder();
  const spills=el=>{
    for(let p=el;p;p=p.parentElement){
      const s=getComputedStyle(p);
      if(s.filter!=="none"||s.webkitBoxReflect!=="none"&&s.webkitBoxReflect)return true;
    }
    return false;
  };
  // What is not painted in this frame, and cannot move what is, may differ freely: its words, its
  // pictures and its own size. It has to be out of the flow, so that it only ever stretches itself, and
  // unpainted as a whole. Every doubt answers no, and then the thing is compared word for word as before.
  // Something merely covered by another thing is painted, so it always counts.
  const spreads=f=>/blur|shadow|url/.test(f),reach=100;
  const lengths=v=>v==="none"?0:(v.match(/-?[\d.]+px/g)??[]).reduce((n,x)=>n+Math.abs(parseFloat(x)),0);
  const away=(b,m)=>b.right<=-m||b.bottom<=-m||b.left>=innerWidth+m||b.top>=innerHeight+m;
  const closed=v=>{
    const m=/^inset\(([^)]*?)(?: round .*)?\)$/.exec(v);if(!m)return false;
    const p=m[1].trim().split(/\s+/);if(!p.every(x=>/^(0px|-?[\d.]+%)$/.test(x)))return false;
    const [a,b=a,c=a,d=b]=p.map(parseFloat);return a+c>=100||b+d>=100;
  };
  function offstage(el){
    const box=el.getBoundingClientRect();
    if(!away(box,reach))return false;
    for(let p=el.parentElement;p;p=p.parentElement){
      const s=getComputedStyle(p);
      if(spreads(s.filter)||s.webkitBoxReflect&&s.webkitBoxReflect!=="none"||s.perspective!=="none"||s.transformStyle!=="flat")return false;
    }
    const zoom=Math.max(1,box.width/(el.offsetWidth||box.width||1),box.height/(el.offsetHeight||box.height||1));
    for(const d of [el,...el.querySelectorAll("*")]){
      const s=getComputedStyle(d);
      if(s.display==="none")continue;
      if(spreads(s.filter)||s.webkitBoxReflect&&s.webkitBoxReflect!=="none"||s.perspective!=="none"||s.transformStyle!=="flat")return false;
      for(const side of ["::before","::after"]){
        const x=getComputedStyle(d,side);
        if(x.content!=="none"&&x.content!=="normal"&&(/absolute|fixed/.test(x.position)||x.transform!=="none"||spreads(x.filter)||x.boxShadow!=="none"))return false;
      }
      const m=(reach+lengths(s.boxShadow)+lengths(s.textShadow)+lengths(s.outlineWidth)+lengths(s.outlineOffset)+lengths(s.strokeWidth)+parseFloat(s.fontSize))*zoom;
      if(!away(d.getBoundingClientRect(),m))return false;
      for(const n of d.childNodes)if(n.nodeType===Node.TEXT_NODE&&n.data.trim()){
        const range=document.createRange();range.selectNodeContents(n);
        for(const b of range.getClientRects())if(!away(b,m))return false;
      }
    }
    return true;
  }
  function unseen(el){
    if(!(el instanceof HTMLElement)||/^(html|head|body|title|script|style|link|meta|base)$/.test(el.localName))return false;
    const s=getComputedStyle(el);
    if(s.display==="none")return !el.parentElement.closest('[dir="auto" i],bdi');
    if(!/^(absolute|fixed)$/.test(s.position)||el.parentElement.closest('[dir="auto" i],bdi'))return false;
    for(let p=el;p;p=p.parentElement){
      const c=getComputedStyle(p);
      if(c.display!=="contents"&&(c.opacity==="0"||closed(c.clipPath)))return true;
    }
    if(s.visibility==="hidden")return [...el.querySelectorAll("*")].every(d=>getComputedStyle(d).visibility==="hidden");
    return offstage(el);
  }
  window.__oilState=async(beforeDraw=false,careful=false)=>{
    try{
      if(uncertain||window.__oilAsync)return {why:uncertain??"asynchronous render"};
      if(document.querySelector(bad)||document.getAnimations().length||document.adoptedStyleSheets.length||
        document.fonts.status!=="loaded"||Object.keys(window.__timelines??{}).length)return {why:"dynamic surface or fonts"};
      const state=[innerWidth,innerHeight,devicePixelRatio,scrollX,scrollY],files=window.__oilFiles;
      for(const sheet of document.styleSheets){
        state.push(sheet.disabled,sheet.media.mediaText);
        for(const rule of sheet.cssRules){
          if(rule.type===CSSRule.IMPORT_RULE)return {why:"imported CSS"};
          state.push(rule.cssText);
        }
      }
      // Selectors that look inside or along a skipped thing, and boxes laid out from it, would let it out.
      careful||=/:has\(|\[style|anchor|:empty|-timeline/.test(state.join(" "))||Boolean(document.querySelector(":modal,:popover-open"));
      const names=[],scrollers=new Set();
      const nodes=document.createTreeWalker(document,NodeFilter.SHOW_ELEMENT|NodeFilter.SHOW_TEXT);
      let node;
      while(node=nodes.nextNode()){
        if(node.nodeType===Node.TEXT_NODE){
          const p=node.parentElement;
          if(p?.localName==="script")continue;
          // Editing a title or a hidden caption must not invalidate the
          // whole film. Keep node presence, attributes and child structure.
          // Never elide CSS, SVG text or text used for direction inference.
          const hidden=p instanceof HTMLElement&&node.data.trim()&&
            (p.localName==="title"||p.style.display==="none"&&/^(div|p|span)$/.test(p.localName))&&
            !p.closest('[dir="auto" i],bdi')&&getComputedStyle(p).display==="none";
          state.push(hidden?null:node.data);
          continue;
        }
        const el=node,tag=el.localName,video=tag==="video",image=tag==="img";
        if(!careful&&unseen(el)){
          state.push(tag,"unseen",[...el.attributes].filter(a=>a.name!=="style").map(a=>[a.name,a.value]));
          for(const d of [el,...el.querySelectorAll("[id]")])if(d.id)names.push(d.id);
          for(let p=el.parentElement;p;p=p.parentElement)scrollers.add(p);
          let last=el;while(last.lastChild)last=last.lastChild;
          nodes.currentNode=last;
          continue;
        }
        if(tag==="script"&&getComputedStyle(el).display!=="none")return {why:"visible script"};
        if(el.shadowRoot||el.namespaceURI==="http://www.w3.org/1999/xhtml"&&tag.includes("-"))return {why:"custom element"};
        state.push(tag,el.childNodes.length,el.scrollLeft,el.scrollTop,el.attributes.length);
        for(const a of el.attributes){
          let value=a.value;
          if(video&&a.name==="src")value=window.__oilSource(value);
          state.push(a.name,value);
        }
        if(!image&&!video)continue;
        const r=el.getBoundingClientRect();
        if(!el.checkVisibility({opacityProperty:true,visibilityProperty:true})||
          (r.right<=0||r.bottom<=0||r.x>=innerWidth||r.y>=innerHeight)&&!spills(el))continue;
        const src=window.__oilSource(el.currentSrc||el.src);
        if(!src.startsWith(location.origin+"/"))return {why:"unknown media"};
        const file=decodeURIComponent(new URL(src).pathname.slice(1)),id=files[file];
        if(!id||typeof id!=="string")return {why:"untracked media"};
        if(video){
          // syncVideo often sets the target for the first time in renderAt.
          // This preflight key is discarded. Every recorded key needs a time.
          if(beforeDraw&&!el.dataset.oilTime)continue;
          if(!el.paused||el.srcObject||!Number.isFinite(+el.dataset.oilTime)||!el.dataset.oilTime||
            !el.videoWidth||!Number.isFinite(el.duration))return {why:"unbound video"};
          state.push(el.dataset.oilTime,el.videoWidth,el.videoHeight,el.duration);
        }else if(!el.complete||!el.naturalWidth)return {why:"unloaded image"};
        state.push(file,id,r.x,r.y,r.width,r.height);
      }
      // Its size may still reach a scroll bar around it.
      for(const p of scrollers){
        const o=getComputedStyle(p),root=p===document.documentElement;
        if(root?o.overflowX==="visible"&&getComputedStyle(document.body).overflowX!=="hidden":/auto|scroll/.test(o.overflowX+o.overflowY))
          state.push(p.scrollWidth,p.scrollHeight,p.clientWidth,p.clientHeight);
      }
      if(names.length||scrollers.size){
        const kept=JSON.stringify(state);
        if(kept.includes("anchor")||names.some(id=>kept.includes("#"+id)))return window.__oilState(beforeDraw,true);
      }
      const text=JSON.stringify(state).replaceAll(location.origin+"/","/");
      if(window.__oilChangedMedia.length&&text.includes("url(")&&window.__oilChangedMedia.some(f=>
        text.split("url(").some(s=>s.split(")")[0].includes(f.split("/").at(-1)))))return {why:"changed CSS media"};
      const hash=await crypto.subtle.digest("SHA-256",encoder.encode(text));
      return {key:btoa(String.fromCharCode(...new Uint8Array(hash)))};
    }catch{return {why:"unreadable frame"}}
  };
  window.__oilReplay=async frames=>{
    const keys=[];
    for(const [t,meta] of frames){
      window.__OIL_T__=t;
      if(typeof window.__oilPaint(window.renderAt,t,meta)?.then==="function")return {why:"asynchronous render"};
      const row=await window.__oilState();
      if(!row.key)return row;
      keys.push(row.key);
    }
    // A burst of seeks can leave the compositor showing an earlier frame
    // even after the next seek reports ready. Drain it before another batch
    // or the first real capture, in both reference and output browsers.
    if(frames.length&&document.querySelector("video")){
      await window.__oilMedia(frames.at(-1)[1].frameIndex);
      await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
    }
    return {keys};
  };
}
