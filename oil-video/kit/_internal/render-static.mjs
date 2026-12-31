// Serialized into the page. The author explicitly identifies a synchronous,
// opaque, full-screen 2D frame. A key is a hint, never proof by itself.
// Read a copy so that Chrome does not switch the author's renderer to software.
export function canvasCheck(){
  let prior,copy;
  return (result,index)=>{
    const last=prior;
    prior=undefined;
    try{
      if(!result||typeof result!=="object"||typeof result.then==="function")return null;
      const key=Object.getOwnPropertyDescriptor(result,"oilCanvasKey")?.value;
      if(typeof key!=="string"||!key||key.length>4096)return null;
      const ctx=Object.getOwnPropertyDescriptor(result,"oilCanvasContext")?.value;
      if(!(ctx instanceof CanvasRenderingContext2D)||ctx.isContextLost())return null;
      const canvas=ctx.canvas,{width:w,height:h}=canvas,{body,documentElement:html}=document;
      const attrs=ctx.getContextAttributes();
      if(attrs.alpha||attrs.colorSpace!=="srgb"||attrs.desynchronized||attrs.colorType==="float16"||
        canvas.parentElement!==body||canvas.childNodes.length||body.shadowRoot||
        w!==innerWidth*devicePixelRatio||h!==innerHeight*devicePixelRatio||w*h>3840*2160||
        scrollX||scrollY||document.fullscreenElement||document.readyState!=="complete"||
        document.fonts.status!=="loaded"||document.getAnimations().length||Object.keys(window.__timelines??{}).length||
        document.querySelector("video,iframe,object,embed,svg,img,template,[contenteditable]"))return null;
      for(const n of body.childNodes){
        if(n!==canvas&&n.nodeType!==8&&!(n.nodeType===3&&!n.data.trim())&&
          !(n.nodeName==="SCRIPT"&&getComputedStyle(n).display==="none"))return null;
      }
      if(getComputedStyle(document.head).display!=="none")return null;
      const styles=[];
      for(const el of [html,body,canvas]){
        const r=el.getBoundingClientRect(),s=getComputedStyle(el);
        if(r.x||r.y||r.width!==innerWidth||r.height!==innerHeight||
          s.visibility!=="visible"||s.opacity!=="1"||s.transform!=="none"||
          s.filter!=="none"||s.clipPath!=="none"||s.maskImage!=="none"||
          s.mixBlendMode!=="normal"||s.backgroundImage!=="none"||
          s.boxShadow!=="none"||s.borderRadius!=="0px"||s.objectFit!=="fill"||
          s.animationName!=="none"||s.transitionDuration!=="0s"||
          !["block","inline-block"].includes(s.display))return null;
        // CSSOM updates need not trigger a mutation observer.
        styles.push(Array.from(s,name=>s.getPropertyValue(name)));
        for(const side of ["::before","::after"])
          if(!["none","normal"].includes(getComputedStyle(el,side).content))return null;
      }
      if(!copy||copy.canvas.width!==w||copy.canvas.height!==h)
        copy=new OffscreenCanvas(w,h).getContext("2d",{alpha:false,willReadFrequently:true});
      copy.drawImage(canvas,0,0);
      const pixels=new Uint32Array(copy.getImageData(0,0,w,h).data.buffer);
      if(copy.isContextLost()||ctx.isContextLost())return null;
      const style=JSON.stringify(styles);
      prior={key,ctx,index,pixels,style};
      if(!last||last.index+1!==index||last.style!==style||last.key!==key||last.ctx!==ctx||last.pixels.length!==pixels.length)return false;
      for(let i=0;i<pixels.length;i++)if(pixels[i]!==last.pixels[i])return false;
      return true;
    }catch{copy=undefined;return null}
  };
}
