// The standard 3D stage fills the entire viewport, optionally with a second
// canvas for graphics. Avoid compressing noisy pixels in Chrome only when
// these canvases account for the whole picture. Keep PNG input to ffmpeg
// so an ordinary screenshot can take over on ANY frame without a new seek.
import {randomUUID} from "node:crypto";
import zlib from "node:zlib";
import {execFileSync} from "./run.cjs";

// Installed before the page. Observe the contexts it actually creates.
// Probing a blank canvas with getContext would permanently choose its type.
export function installCanvasRead(){
  if(window!==top)return;
  // The starter builds its stage from a module, after parsing. Leave plain
  // scripts (including existing SVG projects) alone.
  document.addEventListener("readystatechange",()=>{
    if(proto.getContext===original&&document.readyState==="interactive"&&document.querySelector('script[type="module"]'))proto.getContext=observe;
  },{once:true});
  const contexts=new WeakMap(),proto=HTMLCanvasElement.prototype,original=proto.getContext;
  function observe(...args){
    const context=Reflect.apply(original,this,args);
    if(context)contexts.set(this,context);
    return context;
  }
  const post=window.fetch.bind(window);
  window.__oilPrepareCanvas=(w,h,origin)=>{
    if(proto.getContext===observe)proto.getContext=original;
    else return false;
    const layers=[...document.querySelectorAll("canvas")],base=layers[0];
    if(!base?.dataset.engine?.startsWith("three.js r")||layers.length>2)return false;
    const gl=contexts.get(base),overlay=contexts.get(layers[1]);
    if(!(gl instanceof WebGL2RenderingContext)||!gl.getContextAttributes()?.preserveDrawingBuffer)return false;
    if(layers.length===2&&!(overlay instanceof CanvasRenderingContext2D))return false;

    // Match the starter's CSS via the browser's own normalization. Unknown
    // selectors, pseudo-elements, filters, stacking rules etc. opt out.
    const sheet=new CSSStyleSheet();
    sheet.replaceSync("html,body{margin:0;width:100vw;height:100vh;overflow:hidden;background:#222;position:relative}");
    const rule=sheet.cssRules[0].cssText,canvas=document.createElement("canvas");
    canvas.style.cssText="position:absolute;inset:0;width:100%;height:100%";
    const style=canvas.style.cssText;
    function eligible(){
      const {documentElement:html,body,styleSheets}=document;
      if(location.origin!==origin||devicePixelRatio!==1||innerWidth!==w||innerHeight!==h||scrollX||scrollY||
        gl.isContextLost()||gl.drawingBufferWidth!==w||gl.drawingBufferHeight!==h||gl.drawingBufferColorSpace!=="srgb"||
        overlay&&(overlay.isContextLost()||overlay.getContextAttributes().colorSpace!=="srgb"))return false;
      if(styleSheets.length!==1||styleSheets[0].disabled||styleSheets[0].media.length||
        styleSheets[0].cssRules.length!==1||styleSheets[0].cssRules[0].cssText!==rule||
        document.adoptedStyleSheets.length||document.getAnimations().length||
        html.children.length!==2||html.firstElementChild!==document.head||html.lastElementChild!==body||
        html.style.cssText||document.head.style.cssText||body.style.cssText||body.shadowRoot||document.fullscreenElement)return false;
      let i=0;
      for(const node of body.childNodes){
        if(node.nodeType===8||node.nodeType===3&&!node.data.trim()||node.nodeName==="SCRIPT"&&!node.style.cssText)continue;
        if(node!==layers[i++]||node.style.cssText!==style||node.width!==w||node.height!==h)return false;
        const r=node.getBoundingClientRect();
        if(r.x||r.y||r.width!==w||r.height!==h||!node.checkVisibility({opacityProperty:true,visibilityProperty:true}))return false;
      }
      return i===layers.length;
    }
    if(!eligible())return false;
    const ctx=new OffscreenCanvas(w,h).getContext("2d",{willReadFrequently:false});
    if(!ctx)return false;
    const rgb=new Uint8Array(w*h*3);
    window.__oilReadCanvas=async path=>{
      if(!eligible()||ctx.isContextLost())return false;
      ctx.clearRect(0,0,w,h);
      for(const layer of layers)ctx.drawImage(layer,0,0);
      const rgba=ctx.getImageData(0,0,w,h).data;
      if(ctx.isContextLost())return false;
      for(let i=0,j=0;i<rgba.length;i+=4){
        if(rgba[i+3]!==255)return false;
        rgb[j++]=rgba[i];rgb[j++]=rgba[i+1];rgb[j++]=rgba[i+2];
      }
      return (await post(origin+path,{method:"POST",body:rgb,credentials:"omit",redirect:"error",signal:AbortSignal.timeout(5000)})).ok;
    };
    return true;
  };
}

// RGB24 matches Chrome's screenshot format, including the encoder's input
// color conversion. Store unfiltered rows with no compression on this local pipe.
function png(width,height,rgb){
  const stride=width*3,rows=Buffer.allocUnsafe(rgb.length+height);
  for(let y=0,p=0;y<height;y++,p+=stride){
    rows[p+y]=0;
    rgb.copy(rows,p+y+1,p,p+stride);
  }
  const header=Buffer.alloc(13);
  header.writeUInt32BE(width);header.writeUInt32BE(height,4);
  header[8]=8;header[9]=2;
  const data=zlib.deflateSync(rows,{level:0});
  const out=Buffer.allocUnsafe(8+36+13+data.length);
  let pos=out.write("89504e470d0a1a0a","hex");
  function chunk(type,bytes){
    pos=out.writeUInt32BE(bytes.length,pos);
    const start=pos;
    pos+=out.write(type,pos);pos+=bytes.copy(out,pos);
    pos=out.writeUInt32BE(zlib.crc32(out.subarray(start,pos)),pos);
  }
  chunk("IHDR",header);chunk("IDAT",data);chunk("IEND",Buffer.alloc(0));
  return out;
}

export function canvasPipe(w,h){
  const pending=new Map(),size=w*h*3;
  function accept(req,res,path){
    const entry=pending.get(path);
    if(!entry)return false;
    if(req.method!=="POST"||req.headers.origin!==entry.origin||Number(req.headers["content-length"])!==size){
      res.writeHead(400);res.end();return true;
    }
    pending.delete(path);
    const rgb=Buffer.allocUnsafe(size);
    let offset=0;
    req.on("data",buf=>{offset+=buf.copy(rgb,offset)});
    req.on("error",()=>res.destroy());
    req.on("end",()=>{
      if(offset===size)entry.rgb=rgb;
      res.writeHead(entry.rgb?204:400);res.end();
    });
    return true;
  }
  async function prepare(browser,origin){
    const ready=await browser.evaluate(`window.__oilPrepareCanvas(${w},${h},${JSON.stringify(origin)})`).catch(()=>false);
    if(!ready||!zlib.crc32)return;
    let verified=false,disabled=false;
    return async capture=>{
      if(disabled)return;
      const path="/__oil_canvas__/"+randomUUID(),entry={origin};
      pending.set(path,entry);
      try{
        const sent=await browser.evaluate(`window.__oilReadCanvas(${JSON.stringify(path)})`).catch(()=>false);
        if(!sent||!entry.rgb){disabled=true;return}
        if(!verified){
          // Compare every RGB channel against the actual compositor once per
          // browser. On any mismatch use that same screenshot, never repaint.
          const original=await capture(),screenshot=Buffer.from(original.data,"base64");
          try{
            const ref=execFileSync("ffmpeg",["-v","error","-i","pipe:0","-pix_fmt","rgb24","-f","rawvideo","-"],{input:screenshot,maxBuffer:size+1024});
            verified=ref.equals(entry.rgb);
          }catch{/* If verification is unavailable, keep the original path. */}
          if(!verified){disabled=true;return original}
        }
        return {bytes:png(w,h,entry.rgb)};
      }finally{pending.delete(path)}
    };
  }
  return {accept,prepare};
}
