import {canvasCheck} from "./render-static.mjs";
import {installMedia} from "./render-media.mjs";
// Serialized into both Chrome contexts. Keep media waits on a real clock.
function install(width,height,fps,offlineFlat,canvasCheck){
  const sameCanvas=canvasCheck();
  Object.assign(window,{__OIL_EXPORT_MODE__:true,__OIL_W__:width,__OIL_H__:height,__OIL_FPS__:fps,
    __OIL_T__:0,__OIL_ORIG_NOW__:Date.now.bind(Date),__OIL_ORIG_PERF__:performance.now.bind(performance)});
  Date.now=()=>Math.round(window.__OIL_T__*1000);
  performance.now=()=>window.__OIL_T__*1000;
  const decoded=new WeakMap();
  // Keep resource failures separate from script errors. A missing candidate
  // can recover via onerror, but a visible replacement still has to decode.
  window.__oilMediaFailures=new Set();
  window.addEventListener("error",e=>{
    const el=e.target;
    if(el instanceof HTMLImageElement||el instanceof HTMLVideoElement){
      window.__oilMediaFailures.add(el.currentSrc||el.src);
      decoded.delete(el);
    }
  },true);
  const visible=el=>{
    if(el.dataset.oilPlaceholder==="true"||!el.checkVisibility({opacityProperty:true,visibilityProperty:true}))return false;
    const r=el.getBoundingClientRect();
    return r.right>0&&r.bottom>0&&r.x<innerWidth&&r.y<innerHeight&&r.width>0&&r.height>0;
  };
  window.__oilMedia=async frame=>{
    await Promise.all([...document.querySelectorAll("img,video")].filter(visible).map(async el=>{
      const image=el.tagName==="IMG",start=window.__OIL_ORIG_PERF__();
      const src=()=>el.currentSrc||el.src||el.querySelector("source")?.src||"";
      function fail(why){
        const url=new URL(src()||".",location.href);
        const path=url.origin===location.origin?decodeURIComponent(url.pathname.slice(1)):url.protocol;
        const selector=el.id?"#"+el.id:el.localName+":nth-child("+([...el.parentElement.children].indexOf(el)+1)+")";
        throw Error("media-decode "+path+" "+selector+" frame="+frame+" "+why);
      }
      const wait=()=>new Promise(r=>{
        // Event first. Keep a bounded fallback for a seek which already completed.
        const events=["seeked","loadeddata","loadedmetadata","error"];
        function done(){
          clearTimeout(timer);
          for(const name of events)el.removeEventListener(name,done);
          r();
        }
        const timer=setTimeout(done,15);
        for(const name of events)el.addEventListener(name,done);
      });
      if(image){
        if(decoded.get(el)===src()&&el.complete&&el.naturalWidth>0)return;
        for(let i=0;i<3;i++){
          const before=src();
          let timer,ok=false;
          try{await Promise.race([el.decode(),new Promise((_,reject)=>timer=setTimeout(reject,4000))]);ok=true}
          catch{await wait()}finally{clearTimeout(timer)}
          if(!visible(el))return;
          if(before!==src())continue;
          if(!ok||!el.complete||!el.naturalWidth)fail("image unavailable");
          decoded.set(el,src());break;
        }
        if(decoded.get(el)!==src())fail("unstable source");
      }else{
        // Asked only where things are, a film whose size is known needs no seek.
        if(window.__OIL_PLACES__&&!el.error&&el.readyState>=1&&el.videoWidth>0)return;
        el.muted=true;el.preload="auto";
        const target=Number(el.dataset.oilTime);
        let sought=false;
        while(true){
          if(el.error||window.__OIL_ORIG_PERF__()-start>4500)fail("video unavailable at "+el.dataset.oilTime);
          const seek=Number.isFinite(target)&&Math.abs(el.currentTime-target)>.008;
          if(seek&&el.readyState>=1&&!sought){el.currentTime=target;sought=true}
          if(!seek&&!el.seeking&&el.readyState>=2&&el.videoWidth>0)break;
          await wait();
        }
      }
      const url=new URL(src(),location.href);
      if(url.origin!==location.origin&&!["data:","blob:"].includes(url.protocol))fail("external media must be imported");
    }));
  };
  // Returning undefined alone does not establish that drawing is complete.
  // The page must explicitly own that guarantee. Disqualify any frame where
  // the browser observes a known exception, including deferred DOM writes.
  function watchSynchronous(render,result){
    if(result!==undefined||Object.getOwnPropertyDescriptor(render,"oilSynchronous")?.value!==true)return;
    let changed=false;
    const invalidate=()=>{changed=true};
    const observer=new MutationObserver(invalidate);
    observer.observe(document,{subtree:true,childList:true,characterData:true,attributes:true});
    window.addEventListener("scroll",invalidate,true);
    return {
      ready(){
        try{
          return !changed&&!observer.takeRecords().length&&window.renderAt===render
            &&!Object.keys(window.__timelines||{}).length
            &&document.readyState==="complete"&&document.fonts?.status==="loaded"
            &&!document.querySelector("canvas,video,iframe,object,embed,animate,animateTransform,animateMotion,set")
            &&!document.getAnimations().length
            &&Array.from(document.images).every(img=>img.complete&&img.naturalWidth>0)
            &&document.fonts.status==="loaded";
        }catch{return false}
      },
      close(){observer.disconnect();window.removeEventListener("scroll",invalidate,true)}
    };
  }
  // No refresh for direct frame/inspection calls. A budget of one only
  // enables the guarded path; all other captures keep the original two.
  window.__oilFrame=async(t,meta,profile=false,refreshBudget=0,checkCanvas=false)=>{
    window.__OIL_T__=t;
    const start=profile&&window.__OIL_ORIG_PERF__();
    let watch,result;
    try{
      try{
        const render=window.renderAt;result=window.__oilPaint?window.__oilPaint(render,t,meta):Reflect.apply(render,window,[t,meta]);
        if(window.__oilState&&typeof result?.then==="function")window.__oilAsync=true;
        if(refreshBudget===1)try{watch=watchSynchronous(render,result)}catch{/* Unknown readiness. */}
        await result;
      }catch(e){throw Error("renderAt t="+t+" "+e.stack)}
      for(const tl of Object.values(window.__timelines||{}))tl?.time?.(t,false);
      const drawn=profile&&window.__OIL_ORIG_PERF__();
      await window.__oilMedia(meta.frameIndex);
      const ready=profile&&window.__OIL_ORIG_PERF__();
      let refreshes=0;
      if(refreshBudget)await new Promise(resolve=>requestAnimationFrame(()=>{
        if(watch?.ready()){refreshes=1;resolve()}
        else{refreshes=2;requestAnimationFrame(resolve)}
      }));
      // With vsync uncapped even two callbacks can be too early for video
      // or deferred painting. Never send that frame to the encoder.
      if(offlineFlat&&refreshBudget===1&&refreshes!==1)
        throw Error("第 "+meta.frameIndex+" 帧不满足同步平面绘制条件。--offline-flat 只适用于声明 renderAt.oilSynchronous = true 的同步 HTML/SVG 页面，请去掉该选项重试。");
      const timing=profile?{script:drawn-start,media:ready-drawn,refresh:window.__OIL_ORIG_PERF__()-ready,refreshes}:undefined;
      if(checkCanvas)return {...timing,reuseCanvas:sameCanvas(result,meta.frameIndex)};
      return timing;
    }finally{watch?.close()}
  };
}
export async function configure(browser,width,height,dsf,fps,{offlineFlat=false}={}){
  await browser.call("Emulation.setDeviceMetricsOverride",{width,height,deviceScaleFactor:dsf,mobile:false});
  await browser.call("Page.addScriptToEvaluateOnNewDocument",{source:"("+installMedia.toString()+")();("+install.toString()+")("+[width,height,fps,!!offlineFlat,canvasCheck.toString()].join(",")+")"});
}
// A module page may still be building its set when the document says it is done. Give it time to hand over renderAt.
const handover="if(typeof window.renderAt!=='function'&&document.querySelector('script[type=module]'))for(let i=0;i<400&&typeof window.renderAt!=='function';i++)await new Promise(r=>setTimeout(r,25));";
export const ready='(async()=>{'+handover+'await window.__oilWarming;await document.fonts?.ready;await window.__OIL_READY__?.();await window.__oilMedia(0)})()';
export function cadence(rate){
  if(!/^\d+(?:[./]\d+)?$/.test(rate))throw Error("Invalid --fps");
  const [num,den="1"]=String(rate).split("/");
  const scale=10**(num.split(".")[1]?.length??0);
  const a=Math.round(Number(num)*scale),b=Number(den)*scale;
  if(![a,b].every(n=>Number.isSafeInteger(n)&&n>0))throw Error("Invalid --fps");
  const gcd=(x,y)=>y?gcd(y,x%y):x,d=gcd(a,b);
  return {fpsNum:a/d,fpsDen:b/d,fps:a/b};
}
