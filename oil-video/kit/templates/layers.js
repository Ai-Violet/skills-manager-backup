// The same frame math runs in the preview and the local encoder. Project
// data is JSON only. No expressions, user callbacks or implicit frame history.
(function(){
  const entry='<!doctype html><meta charset="utf-8"><script defer src="/__kit__/templates/layers.js"></script>';
  function timeline(plan,width,height,dpr){
    const {scenes,captions=[],theme={},fps=60}=plan;
    const integer=Number.isSafeInteger,positive=n=>integer(n)&&n>0;
    const check=(ok,what)=>{if(!ok)throw Error("Invalid layers.json "+what)};
    check(Array.isArray(scenes)&&scenes.length&&Number.isFinite(fps)&&fps>0,"scenes / fps");
    const w=Math.round(width*dpr),h=Math.round(height*dpr);
    let frames=0;
    const cuts=scenes.map((s,i)=>{
      check(positive(s.frames)&&integer(frames+s.frames),"frames");
      check(!s.image||typeof s.image==="string"&&/^[\p{L}\p{N}_ /.-]+\.png$/iu.test(s.image)&&
        !s.image.split("/").some(p=>!p||p.startsWith(".")),"local PNG");
      for(const k of ["cursor","pan"])if(s[k])check(s[k].length===4&&s[k].every(Number.isFinite),k);
      check(!s.wipe||i&&positive(s.wipe)&&s.wipe<=s.frames,"wipe");
      const start=frames;frames+=s.frames;
      return {start,end:frames};
    });
    for(const [i,c] of captions.entries())
      check(integer(c.start)&&integer(c.end)&&c.start>=(captions[i-1]?.end??0)&&c.start<c.end&&c.end<=frames&&
        typeof c.text==="string"&&c.text.trim(),"caption "+i);
    const cue=i=>captions.findIndex(c=>c.start<=i&&c.end>i);
    function pose(i){
      const n=cuts.findIndex(c=>c.end>i),s=scenes[n],j=i-cuts[n].start;
      const t=j/Math.max(1,s.frames-1),u=t*t*(3-2*t);
      const point=a=>[0,1].map(k=>Math.round((a[k]+(a[k+2]-a[k])*u)*dpr));
      const ratio=Array.isArray(s.zoom)?Math.max(...s.zoom)/(s.zoom[0]+(s.zoom[1]-s.zoom[0])*u):1;
      return {n,j,ratio,pan:point(s.pan||[0,0,0,0]),cursor:s.cursor&&point(s.cursor),caption:cue(i),
        wipe:j<s.wipe?Math.round(w*(j+1)/s.wipe):w};
    }
    // Plate crops and translations are on the physical pixel grid. Zoom
    // levels are rasterized from the source, never from an earlier crop.
    function plateSize(n){
      const s=scenes[n],zoom=Array.isArray(s.zoom)?Math.max(...s.zoom):s.zoom??1;
      if(Array.isArray(s.zoom))check(s.zoom.length===2&&s.zoom.every(v=>Number.isFinite(v)&&v>=1),"zoom range");
      check(Number.isFinite(zoom)&&zoom>=1,"zoom");
      // A fractional zoom may land between device pixels. Allocate the
      // covering rectangle, with a small guard for binary roundoff.
      const W=Math.ceil((s.width??width)*zoom*dpr-1e-7),H=Math.ceil((s.height??height)*zoom*dpr-1e-7);
      check(positive(W)&&positive(H)&&W*H<=33554432&&W>=w&&H>=h,"plate dimensions");
      const min=Array.isArray(s.zoom)?Math.min(...s.zoom):zoom;
      const space=[Math.floor(W*min/zoom+1e-7)-w,Math.floor(H*min/zoom+1e-7)-h];
      check(space.every(n=>n>=0)&&(!s.pan||s.pan.every((v,i)=>v>=0&&Math.round(v*dpr)<=space[i%2])),"pan outside plate");
      return [W,H,zoom*dpr];
    }
    scenes.forEach((_,n)=>plateSize(n));
    const captionBottom=h-Math.round((theme.bottom??height*.05)*dpr);
    // Only an immutable plate translated by whole pixels may be cropped in
    // the encoder. Cover every possible foreground row across this segment.
    function band(start,end){
      if(end-start<8||end-start>240)return;
      const poses=Array.from({length:end-start},(_,j)=>pose(start+j));
      const n=poses[0].n;
      if(poses.some(p=>p.n!==n||p.ratio!==1||p.wipe!==w))return;
      let top=h,bottom=0;
      const include=(a,b)=>{top=Math.min(a,top);bottom=Math.max(b,bottom)};
      const cursorHeight=Math.ceil(44*(dpr*(theme.cursorScale??1)));
      const captionHeight=Math.ceil((theme.size??Math.max(12,Math.round(height*.048)))*dpr*1.65);
      for(const p of poses){
        if(p.cursor)include(p.cursor[1],p.cursor[1]+cursorHeight);
        if(p.caption>=0)include(captionBottom-captionHeight,captionBottom);
      }
      if(![top,bottom,cursorHeight,captionHeight].every(integer)||cursorHeight<=0||captionHeight<=0)return;
      // Keep at least one row on the timing input even without overlays.
      top=Math.max(0,Math.min(h-1,top));bottom=Math.min(h,Math.max(top+1,bottom));
      const [pw,ph]=plateSize(n);
      if(bottom-top>h*.65||pw*ph>=(h-bottom+top)*w*poses.length)return;
      return {n,top,bottom,pan:poses.map(p=>p.pan)};
    }
    function compose(i,get,overlayOnly=false,top=0,bottom=h){
      const a=pose(i),image=new Uint8ClampedArray(w*(bottom-top)*4);
      function plate(p,left,right){
        const {data,width,height}=get("plate",p.n),[x,y]=p.pan;
        if(p.ratio!==1){
          // Sample the original at its highest zoom. Never enlarge a
          // previous frame. Both compositors use identical rounding.
          for(let row=0;row<h;row++){
            const v=(row+y+.5)*p.ratio-.5,iy=Math.floor(v),dy=v-iy;
            const next=Math.min(iy+1,height-1)*width;
            for(let col=left;col<right;col++){
              const u=(col+x+.5)*p.ratio-.5,ix=Math.floor(u),dx=u-ix;
              const a=(iy*width+ix)*4,b=(next+ix)*4,step=ix+1<width?4:0;
              const at=(row*w+col)*4;
              for(let k=0;k<3;k++){
                const t=data[a+k]*(1-dx)+data[a+step+k]*dx;
                const base=data[b+k]*(1-dx)+data[b+step+k]*dx;
                image[at+k]=t*(1-dy)+base*dy;
              }
              image[at+3]=255;
            }
          }
          return;
        }
        for(let row=top;row<bottom;row++){
          const src=((y+row)*width+x+left)*4;
          image.set(data.subarray(src,src+(right-left)*4),((row-top)*w+left)*4);
        }
      }
      function over(tile,x,y){
        const {data,width,height}=tile;
        for(let v=Math.max(0,top-y);v<Math.min(height,bottom-y);v++){
          for(let u=Math.max(0,-x);u<Math.min(width,w-x);u++){
            const src=(v*width+u)*4,alpha=data[src+3];
            if(!alpha)continue;
            const dst=((v+y-top)*w+u+x)*4;
            if(overlayOnly){
              const behind=image[dst+3]*(1-alpha/255),out=alpha+behind;
              for(let k=0;k<3;k++)image[dst+k]=(data[src+k]*alpha+image[dst+k]*behind)/out;
              image[dst+3]=out;
            }else for(let k=0;k<3;k++)image[dst+k]=(data[src+k]*alpha+image[dst+k]*(255-alpha))/255;
          }
        }
      }
      if(!overlayOnly){
        plate(a,0,a.wipe);
        if(a.wipe<w)plate(pose(cuts[a.n].start-1),a.wipe,w);
      }
      if(a.cursor)over(get("cursor",0),...a.cursor);
      if(a.caption>=0){
        const tile=get("caption",a.caption);
        over(tile,Math.floor((w-tile.width)/2),captionBottom-tile.height);
      }
      return image;
    }
    return {w,h,fps,frames,pose,compose,plateSize,cuts,band};
  }
  if(typeof module!=="undefined"){module.exports={timeline,entry};return}
  const ready=(async()=>{
    const response=await fetch("layers.json");
    if(!response.ok)throw Error("Missing layers.json");
    const plan=await response.json(),{theme={},scenes,captions=[]}=plan;
    const dpr=devicePixelRatio,{w,h,frames,fps,compose,plateSize,pose,cuts}=timeline(plan,innerWidth,innerHeight,dpr);
    document.body.style.cssText="margin:0;overflow:hidden";
    const canvas=document.createElement("canvas");
    canvas.width=w;canvas.height=h;canvas.style.cssText="display:block;width:100vw;height:100vh";
    const live=scenes.some(s=>s.html&&!staticHTML(s.html));
    window.__oilLiveLayer=live;
    if(theme.filter)document.body.style.filter=theme.filter;
    if(live)canvas.style.cssText+=";position:absolute;inset:0;z-index:1";
    document.body.append(canvas);
    const screen=canvas.getContext("2d",{alpha:live,willReadFrequently:true});
    const font=(size,weight)=>weight+" "+size+"px "+(theme.font??"sans-serif");
    const size=theme.size??Math.max(12,Math.round(innerHeight*.048));
    function raster(kind,n,picture,markup){
      const el=document.createElement("canvas");
      const ctx=el.getContext("2d",{alpha:kind!=="plate",willReadFrequently:true});
      let scale=dpr;
      if(kind==="plate"||kind==="items"){
        const s=scenes[n];
        [el.width,el.height,scale]=plateSize(n);
        if(kind==="plate"){ctx.fillStyle=s.background??theme.background??"white";ctx.fillRect(0,0,el.width,el.height)}
        if(picture){
          if(picture.naturalWidth<el.width||picture.naturalHeight<el.height)throw Error("Undersized plate "+s.image);
          ctx.imageSmoothingQuality="high";ctx.drawImage(picture,0,0,el.width,el.height);
        }
        if(markup)ctx.drawImage(markup,0,0);
        ctx.scale(scale,scale);
        for(const item of s.items??[]){
          ctx.fillStyle=item.color??theme.ink??"#17263b";
          if(item.text!=null){
            ctx.font=font(item.size??size,item.weight??500);
            ctx.fillText(item.text,item.x,item.y);
          }else ctx.fillRect(item.x,item.y,item.w,item.h);
        }
      }else if(kind==="caption"){
        const text=captions[n].text;
        ctx.font=font(size*scale,700);
        el.width=Math.ceil(ctx.measureText(text).width+size*scale);
        el.height=Math.ceil(size*scale*1.65);
        if(el.width>w||el.height+Math.round((theme.bottom??innerHeight*.05)*dpr)>h)throw Error("Caption does not fit: "+n);
        ctx.fillStyle=theme.panel??"rgba(10,16,25,.84)";
        ctx.beginPath();ctx.roundRect(0,0,el.width,el.height,size*scale*.32);ctx.fill();
        ctx.fillStyle=theme.caption??"white";ctx.font=font(size*scale,700);
        ctx.textBaseline="middle";ctx.textAlign="center";ctx.fillText(text,el.width/2,el.height/2);
      }else{
        scale*=theme.cursorScale??1;
        el.width=Math.ceil(36*scale);el.height=Math.ceil(44*scale);
        ctx.scale(scale,scale);
        const arrow=new Path2D("M2 2 L30 26 L18 26 L24 39 L17 42 L11 29 L2 37 Z");
        ctx.strokeStyle="white";ctx.lineWidth=3;ctx.lineJoin="round";ctx.stroke(arrow);
        ctx.fillStyle=theme.cursor??"#111827";ctx.fill(arrow);
      }
      const result=ctx.getImageData(0,0,el.width,el.height);
      if(ctx.isContextLost())throw Error("Layer canvas lost");
      return result;
    }
    // Parse inert markup, never execute project code in a trusted page.
    // The SVG image document has no connection to the live DOM.
    function staticHTML(html){
      const tpl=document.createElement("template");
      tpl.innerHTML=html;
      for(const el of tpl.content.querySelectorAll("*")){
        if(!/^(div|span|p|section|main|article|b|i|strong|em|small|h[1-6]|ul|ol|li|br|hr|table|thead|tbody|tr|td|th)$/.test(el.localName)||
           [...el.attributes].some(a=>a.name!=="style"||/\\|\/\*|url|image-set|random|animation|transition|filter|paint\(/i.test(a.value)))
          return null;
      }
      return tpl.content;
    }
    async function htmlPlate(n){
      const {html}=scenes[n];
      if(!html)return;
      const [width,height,scale]=plateSize(n);
      const el=document.createElement("div");
      el.style.cssText="width:100%;height:100%;overflow:hidden;position:relative";
      el.append(staticHTML(html));
      const xml=new XMLSerializer().serializeToString(el);
      const svg='<svg xmlns="http://www.w3.org/2000/svg" width="'+width+'" height="'+height+'" viewBox="0 0 '+width/scale+' '+height/scale+'"><foreignObject width="100%" height="100%">'+xml+'</foreignObject></svg>';
      const pic=new Image();
      pic.src="data:image/svg+xml;charset=utf-8,"+encodeURIComponent(svg);
      await pic.decode();
      return pic;
    }
    // A layout outside the static subset takes the full screenshot path.
    // Isolate the markup from the player. Scripts belong in renderAt pages.
    const boards=new Map();
    async function showBoard(n,p,left,right){
      let view=boards.get(n);
      if(!view){
        const s=scenes[n],outer=document.createElement("div"),board=document.createElement("div");
        outer.style.cssText="position:absolute;inset:0;overflow:hidden";
        board.style.cssText="position:absolute;transform-origin:0 0";
        board.style.width=(s.width??innerWidth)+"px";
        board.style.height=(s.height??innerHeight)+"px";
        board.style.backgroundColor=s.background??theme.background??"white";
        const fill="position:absolute;inset:0;width:100%;height:100%;border:0";
        outer.append(board);document.body.insertBefore(outer,canvas);
        if(s.image){
          const img=new Image();img.style.cssText=fill;img.src=s.image;
          board.append(img);await img.decode();
        }
        if(s.html){
          const frame=document.createElement("iframe");
          frame.style.cssText=fill;frame.setAttribute("sandbox","");
          const loaded=new Promise(resolve=>frame.onload=resolve);
          frame.srcdoc='<!doctype html><meta charset="utf-8"><style>body{margin:0}</style>'+s.html;
          board.append(frame);await loaded;
        }
        if(s.items?.length){
          const img=raster("items",n),layer=document.createElement("canvas");
          layer.style.cssText=fill;layer.width=img.width;layer.height=img.height;
          layer.getContext("2d").putImageData(img,0,0);board.append(layer);
        }
        view={outer,board};boards.set(n,view);
      }
      view.outer.style.clipPath="inset(0 "+(w-right)/dpr+"px 0 "+left/dpr+"px)";
      view.board.style.transform="translate("+(-p.pan[0]/dpr)+"px,"+(-p.pan[1]/dpr)+"px) scale("+(plateSize(n)[2]/dpr/p.ratio)+")";
    }
    // Glyph pixels are part of the cache identity, including OS fallback fonts.
    const digest=async data=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",data))).join(".");
    window.__oilLayerFonts=async()=>{
      const map=new Map();
      async function text(value,size,weight){
        const key=JSON.stringify([value,size,weight]);
        if(!map.has(key)){
          const el=document.createElement("canvas"),ctx=el.getContext("2d",{willReadFrequently:true});
          ctx.font=font(size,weight);el.width=Math.ceil(ctx.measureText(value).width+size*2);el.height=Math.ceil(size*3);
          ctx.font=font(size,weight);ctx.fillText(value,size,size*2);
          map.set(key,await digest(ctx.getImageData(0,0,el.width,el.height).data));
        }
        return map.get(key);
      }
      const plates=[],subs=[];
      for(const [n,s] of scenes.entries()){
        const keys=[];
        for(const a of s.items??[])if(a.text!=null)keys.push(await text(a.text,(a.size??size)*plateSize(n)[2],a.weight??500));
        if(s.html)keys.push(await digest(raster("plate",n,null,await htmlPlate(n)).data));
        plates.push(keys);
      }
      for(const [i,c] of captions.entries())subs.push(await digest(raster("caption",i).data));
      return {plates,subs};
    };
    async function tile(kind,n){
      let img;
      if(kind==="plate"&&scenes[n].image){
        img=new Image();img.src=scenes[n].image;await img.decode();
      }
      return raster(kind,n,img,kind==="plate"?await htmlPlate(n):null);
    }
    window.__oilLayerSend=async(kind,n,path)=>{
      const {width,height,data}=await tile(kind,n);
      const sent=await fetch(path,{method:"POST",body:data,signal:AbortSignal.timeout(15000)});
      if(!sent.ok)throw Error("Layer transport failed");
      return {width,height};
    };
    window.DURATION=frames/fps;
    const cache=new Map();
    let generation=0;
    window.renderAt=async t=>{
      const request=++generation;
      const i=Math.max(0,Math.min(frames-1,Math.floor(t*fps+1e-6))),p=pose(i);
      const need=[];
      if(live){
        await showBoard(p.n,p,0,p.wipe);
        if(p.wipe<w)await showBoard(p.n-1,pose(cuts[p.n].start-1),p.wipe,w);
        for(const [n,view] of boards)if(n!==p.n&&!(p.wipe<w&&n===p.n-1)){
          view.outer.remove();boards.delete(n);
        }
      }else{
        need.push(["plate",p.n]);
        if(p.wipe<w)need.push(["plate",p.n-1]);
      }
      if(p.caption>=0)need.push(["caption",p.caption]);
      if(p.cursor)need.push(["cursor",0]);
      for(const key of cache.keys())if(!need.some(row=>String(row)===key))cache.delete(key);
      for(const args of need)if(!cache.has(String(args)))cache.set(String(args),await tile(...args));
      if(request!==generation)return;
      screen.putImageData(new ImageData(compose(i,(...a)=>cache.get(String(a)),live),w,h),0,0);
    };
    await document.fonts.ready;
  })();
  window.__OIL_READY__=()=>ready;
})();
