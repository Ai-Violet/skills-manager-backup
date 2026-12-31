// Only installed in the separate diagnostic browser, after the timed export.
// These hooks and the trace never run in a browser that supplies output pixels.
export function installInspector(){
  let active=false,counts,stackBudget;
  const name=el=>{
    const path=[];
    for(let e=el;e&&e.localName&&path.length<4;e=e.parentElement){
      if(e.id){path.unshift("#"+CSS.escape(e.id));break}
      let n=1;
      for(let p=e.previousElementSibling;p;p=p.previousElementSibling)if(p.localName===e.localName)n++;
      path.unshift(e.localName+":nth-of-type("+n+")");
    }
    return path.join(" > ").slice(-180)||"元素";
  };
  const count=(el,kind,detail="")=>{
    if(!active||!el)return;
    let data=counts.get(el);
    if(!data){
      if(counts.size>=1000)return;
      data={};counts.set(el,data);
    }
    data[kind]=(data[kind]||0)+1;
    if(kind!=="added"&&kind!=="removed"&&!data.site&&stackBudget>0){
      stackBudget--;
      const site=String(new Error().stack).match(/http:\/\/127\.0\.0\.1:\d+\/([^\n()?#]{1,150}:\d+:\d+)/);
      if(site)data.site={kind,at:site[1]};
    }
    if(detail)data.detail=detail;
  };
  const mutations=records=>{
    if(!active)return;
    for(const r of records){
      for(const n of r.addedNodes)if(n.nodeType===1)count(r.target,"added");
      for(const n of r.removedNodes)if(n.nodeType===1)count(r.target,"removed");
    }
  };
  const observer=new MutationObserver(mutations);
  observer.observe(document,{subtree:true,childList:true});
  const hook=(proto,key,read)=>{
    const d=Object.getOwnPropertyDescriptor(proto,key);
    const method=d?.get?"get":"value",original=d?.[method];
    if(typeof original!=="function"||!d.configurable)return;
    Object.defineProperty(proto,key,{...d,[method]:function(...args){
      if(active)read(this);
      return Reflect.apply(original,this,args);
    }});
  };
  for(const k of ["getBoundingClientRect","clientWidth","clientHeight","scrollHeight","scrollWidth"])
    hook(Element.prototype,k,e=>count(e,"reads"));
  for(const k of ["offsetWidth","offsetHeight","offsetTop","offsetLeft"])
    hook(HTMLElement.prototype,k,e=>count(e,"reads"));
  hook(HTMLImageElement.prototype,"decode",el=>{
    const url=el.currentSrc||el.src;
    count(el,"decode",url.startsWith("data:")?"内嵌图片":url.split(/[?#]/)[0].split("/").pop()?.slice(0,90));
  });
  for(const k of ["fill","stroke","fillRect","strokeRect","clearRect","drawImage","fillText","strokeText","putImageData"])
    hook(CanvasRenderingContext2D.prototype,k,c=>count(c.canvas,"paint"));
  const inspect=()=>{
    const items=[],els=document.getElementsByTagName("*");
    // Cap work on large documents. No canvas readback or image re-decode.
    for(let i=0;i<Math.min(els.length,4000);i++){
      const el=els[i],style=getComputedStyle(el);
      const filter=[style.filter,style.backdropFilter].filter(v=>v&&v!=="none").join(" ");
      const img=el.localName==="img"&&el.naturalWidth;
      if(!(filter||img)||!el.checkVisibility({opacityProperty:true,visibilityProperty:true}))continue;
      const r=el.getBoundingClientRect(),w=Math.min(innerWidth,r.right)-Math.max(0,r.x),h=Math.min(innerHeight,r.bottom)-Math.max(0,r.y);
      if(w<=0||h<=0)continue;
      const area=w*h/(innerWidth*innerHeight);
      if(filter&&area>=.15)items.push({code:"filter",selector:name(el),area:Math.round(area*100),filter:filter.slice(0,100)});
      if(img&&el.naturalWidth*el.naturalHeight>=1e6&&el.naturalWidth*el.naturalHeight>4*r.width*r.height*devicePixelRatio**2){
        items.push({code:"image",selector:name(el),source:[img,el.naturalHeight],display:[Math.round(r.width*devicePixelRatio),Math.round(r.height*devicePixelRatio)]});
      }
    }
    return {items:items.sort((a,b)=>(b.area||0)-(a.area||0)).slice(0,24),limited:els.length>4000};
  };
  window.__oilInspectFrame={
    begin(){observer.takeRecords();counts=new Map();stackBudget=36;active=true},
    end(scan){
      mutations(observer.takeRecords());active=false;
      const changes=[];
      for(const [el,data] of counts)changes.push({selector:name(el),...data});
      const page=scan?inspect():{};
      return {changes,...page,limited:counts.size>=1000||!!page.limited};
    }
  };
}

// Keep only counts and cumulative thread durations. Raster tasks can overlap
// other events and each other. Never subtract their sum from capture wall time.
const eventTypes=new Map([
  ["Layout","layout"],["UpdateLayoutTree","style"],["Paint","paint"],
  ["RasterTask","raster"],["CompositeLayers","composite"],["DrawFrame","drawFrame"],
  ["Decode Image","imageDecode"],["ImageDecodeTask","imageDecodeTask"],
  ["ImageEncoder::Encode","imageEncode"],["PNGCodec::Encode","pngEncode"],
  ["JPEGCodec::Encode","jpegEncode"]
]);
export async function traceSample(browser,run){
  const events={};
  let finish;
  const done=new Promise(resolve=>{finish=resolve});
  const off=browser.on("Tracing.dataCollected",({value})=>{
    for(const e of value){
      const key=eventTypes.get(e.name);
      if(!key||e.ph!=="X")continue;
      const stat=events[key]??={count:0,ms:0};
      stat.count++;
      stat.ms+=(e.dur||0)/1000;
    }
  });
  const close=browser.on("Tracing.tracingComplete",finish);
  let timer,started=false,complete=false;
  try{
    try{
      await browser.call("Tracing.start",{categories:"devtools.timeline,cc,blink,skia",transferMode:"ReportEvents"});
      started=true;
    }catch{/* Some Chrome builds do not expose tracing. */}
    try{await run()}finally{
      if(started){
        await browser.call("Tracing.end");
        complete=await Promise.race([done.then(()=>true),new Promise(r=>{timer=setTimeout(()=>r(false),3000)})]);
      }
    }
  }finally{clearTimeout(timer);off();close()}
  if(!complete)return null;
  for(const v of Object.values(events))v.ms=Math.round(v.ms*100)/100;
  return events;
}

export function findingsFor(rows,trace){
  const findings=[],groups=new Map();
  function add(code,selector,evidence,fix){
    if(findings.filter(f=>f.code===code).length>=2)return;
    findings.push({code,selector,evidence,fix});
  }
  for(const row of rows){
    for(const x of row.items??[]){
      if(x.code==="filter")add("filter",x.selector,"滤镜覆盖约 "+x.area+"% 画幅（"+x.filter+"），可能增加合成开销","检查能否只更新变化区域，保留边缘、背景和模糊半径。");
      if(x.code==="image")add("image",x.selector,"原图 "+x.source.join("×")+"，此帧显示 "+x.display.join("×")+"，可能占用多余内存","先查全片最大放大尺寸和裁切，再决定是否准备等清晰度素材。");
    }
    for(const c of row.changes){
      const group=groups.get(c.selector)??new Map();
      const v=group.get(row.index)??{same:row.same};
      for(const k of ["added","removed","reads","decode","paint"])v[k]=(v[k]||0)+(c[k]||0);
      if(c.detail)v.detail=c.detail;
      if(c.site)v.site=c.site;
      group.set(row.index,v);groups.set(c.selector,group);
    }
  }
  const layout=trace?.layout;
  let linked=false;
  for(const [selector,group] of groups){
    const rowsHere=[...group.values()];
    const location=kind=>{
      const site=rowsHere.find(c=>c.site?.kind===kind)?.site;
      return site?selector+"（"+site.at+"）":selector;
    };
    const churn=rowsHere.filter(c=>c.removed&&c.added);
    if(churn.length>=2)add("rebuild",selector,churn.length+" 帧都有元素移除并新增，可能反复重建","保留节点，只更新变化的内容和属性。");
    const decode=rowsHere.filter(c=>c.decode);
    if(decode.length>=2)add("decode",location("decode"),decode.length+" 帧调用了图片 decode()，可能反复解码"+(decode[0].detail?"（"+decode[0].detail+"）":""),"检查图片源是否反复赋值，复用同源已解码节点。");
    const reads=rowsHere.filter(c=>c.reads>=2);
    if(layout?.count>rows.length&&reads.length>=2){
      linked=true;
      add("layout",location("reads"),"采样共 "+layout.count+" 次布局，此处有 "+reads.length+" 帧多次读取尺寸，可能存在读写交错","批量读取几何信息后再写样式，尺寸变化时再更新缓存。");
    }
    const draw=rowsHere.filter(c=>c.paint&&c.same);
    if(draw.length>=2)add("canvas",location("paint"),draw.length+" 帧画布有绘制调用且整帧截图字节与上帧相同，可能重复绘制","只缓存确定不变的底层，保留所有随时间变化的笔画。");
  }
  if(!linked&&layout?.count>rows.length)add("layout","页面",rows.length+" 帧出现 "+layout.count+" 次布局，可能反复重排","排查写样式后立刻读取尺寸的代码。");
  return findings;
}

// Reproduce the frames around a peak in an isolated browser. Measurements in
// this pass provide clues only, never timing values for the actual export.
export async function samplePeaks(prepared,profile,frames,format,quality){
  const b=prepared.browser;
  await b.evaluate("("+installInspector.toString()+")()");
  for(const seg of profile.slowSegments){
    const start=Math.max(seg.firstIndex,Math.min(seg.peakIndex-1,seg.firstIndex+seg.frames-3));
    const run=frames.slice(start,Math.min(start+3,seg.firstIndex+seg.frames));
    const rows=[];
    let previous;
    const trace=await traceSample(b,async()=>{
      for(const f of run){
        await b.evaluate("window.__oilInspectFrame.begin()");
        const image=await prepared.snapAt(f.t,format,quality,f.index);
        const detail=await b.evaluate("window.__oilInspectFrame.end("+(f.index===seg.peakIndex)+")");
        rows.push({...detail,index:f.index,same:!!previous&&image.equals(previous)});
        previous=image;
      }
    });
    const notes=[];
    if(!trace)notes.push("浏览器未提供追踪数据。");
    if(rows.some(x=>x.limited))notes.push("大页面只抽查部分元素。");
    if(!trace?.imageEncode&&!trace?.pngEncode&&!trace?.jpegEncode)notes.push("截图编码未单独计时，合成与编码占比待确认。");
    seg.sample={times:run.map(x=>x.t),trace,findings:findingsFor(rows,trace),note:notes.join("")};
  }
}
