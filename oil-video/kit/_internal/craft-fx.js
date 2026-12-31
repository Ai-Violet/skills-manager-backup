// Oil Video 2.2 — Tactile 2D Craft & Geometry-Only Adaptive Shutter Kit (`OilKit.craft`)
// Fixed in P0 review:
//   - `createAdaptiveShutter` uses premultiplied additive accumulation (`globalCompositeOperation = "lighter"`)
//     with `1/N` alpha so N samples produce the exact linear arithmetic mean (0% opacity loss, 0 temporal bias),
//     and isolates each sample's canvas state via `bctx.save()/restore()`.
//   - `meshwarp` dynamically scales source bounding-box padding by `seam * scaleRatio` for crisp downscaling.
(function (global) {
  const OilKit = global.OilKit;
  if (!OilKit) throw new Error("Load motion-kit.js before craft-fx.js");
  const { ease } = OilKit;
  const { clamp } = ease;

  function affine(s0, s1, s2, d0, d1, d2) {
    const sx1 = s1[0] - s0[0], sy1 = s1[1] - s0[1];
    const sx2 = s2[0] - s0[0], sy2 = s2[1] - s0[1];
    const dx1 = d1[0] - d0[0], dy1 = d1[1] - d0[1];
    const dx2 = d2[0] - d0[0], dy2 = d2[1] - d0[1];
    const det = sx1 * sy2 - sx2 * sy1 || 1e-9;
    const a = (dx1 * sy2 - dx2 * sy1) / det;
    const c = (dx2 * sx1 - dx1 * sx2) / det;
    const b = (dy1 * sy2 - dy2 * sy1) / det;
    const d = (dy2 * sx1 - dy1 * sx2) / det;
    return [a, b, c, d, d0[0] - a * s0[0] - c * s0[1], d0[1] - b * s0[0] - d * s0[1]];
  }

  function grow(p, cx, cy, by) {
    const vx = p[0] - cx, vy = p[1] - cy;
    const len = Math.hypot(vx, vy) || 1;
    return [p[0] + (vx / len) * by, p[1] + (vy / len) * by];
  }

  // 1. Zero-WebGL 2D Mesh Deformation (drawImage only — never triggers Chrome CPU getImageData readback!)
  function meshwarp(ctx, img, warpFn, {
    x = 0,
    y = 0,
    width = 1920,
    height = 1080,
    cols = 12,
    rows = 12,
    seam = 1.2,
  } = {}) {
    if (!ctx || !img) return;
    const iw = img.naturalWidth || img.width || 0;
    const ih = img.naturalHeight || img.height || 0;
    if (iw <= 0 || ih <= 0 || width <= 0 || height <= 0) return;

    const srcPad = Math.max(2, Math.ceil(seam * Math.max(iw / width, ih / height) * 2));
    const pts = [];
    for (let j = 0; j <= rows; j++) {
      for (let i = 0; i <= cols; i++) {
        const u = i / cols;
        const v = j / rows;
        const dd = warpFn ? warpFn(u, v) : [0, 0];
        pts.push({
          s: [u * iw, v * ih],
          d: [x + u * width + dd[0], y + v * height + dd[1]],
        });
      }
    }
    const at = (i, j) => pts[j * (cols + 1) + i];
    const drawTri = (A, B, C) => {
      const m = affine(A.s, B.s, C.s, A.d, B.d, C.d);
      const cx = (A.d[0] + B.d[0] + C.d[0]) / 3;
      const cy = (A.d[1] + B.d[1] + C.d[1]) / 3;
      const a = grow(A.d, cx, cy, seam);
      const b = grow(B.d, cx, cy, seam);
      const c = grow(C.d, cx, cy, seam);
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(a[0], a[1]);
      ctx.lineTo(b[0], b[1]);
      ctx.lineTo(c[0], c[1]);
      ctx.closePath();
      ctx.clip();
      ctx.transform(m[0], m[1], m[2], m[3], m[4], m[5]);
      const x0 = Math.max(0, Math.min(A.s[0], B.s[0], C.s[0]) - srcPad);
      const y0 = Math.max(0, Math.min(A.s[1], B.s[1], C.s[1]) - srcPad);
      const x1 = Math.min(iw, Math.max(A.s[0], B.s[0], C.s[0]) + srcPad);
      const y1 = Math.min(ih, Math.max(A.s[1], B.s[1], C.s[1]) + srcPad);
      if (x1 > x0 && y1 > y0) {
        ctx.drawImage(img, x0, y0, x1 - x0, y1 - y0, x0, y0, x1 - x0, y1 - y0);
      }
      ctx.restore();
    };
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const p00 = at(i, j), p10 = at(i + 1, j), p01 = at(i, j + 1), p11 = at(i + 1, j + 1);
        drawTri(p00, p10, p11);
        drawTri(p00, p11, p01);
      }
    }
  }

  function sway({ t = 0, root = [0.5, 0], dir = [1, 0], amp = 16, speed = 0.55, lag = 0.85, power = 1.5, weight = null } = {}) {
    const len = Math.hypot(dir[0], dir[1]) || 1;
    const ux = dir[0] / len;
    const uy = dir[1] / len;
    return (u, v) => {
      const dist = Math.min(1.5, Math.hypot(u - root[0], v - root[1]));
      const w = (weight ? weight(u, v) : 1) * Math.pow(dist, power);
      const s = Math.sin((t * speed - dist * lag) * Math.PI * 2) * amp * w;
      return [s * ux, s * uy];
    };
  }

  // 2. Geometry-Only Adaptive Sub-Frame Shutter Blur (exact linear 1/N premultiplied mean via "lighter")
  function createAdaptiveShutter(width = 1920, height = 1080, scale = 0.5) {
    const bw = Math.max(64, Math.round(width * scale));
    const bh = Math.max(64, Math.round(height * scale));
    const buf = document.createElement("canvas");
    buf.width = bw;
    buf.height = bh;
    const bctx = buf.getContext("2d");

    const acc = document.createElement("canvas");
    acc.width = bw;
    acc.height = bh;
    const actx = acc.getContext("2d");

    return function sweep(dstCtx, t, {
      fps = global.__OIL_FPS__??60,
      speed = 0, project, cuts = [],
      shutter = 0.5,
      spacing = 2.0,
      maxSamples = 11,
      start = 0,
      end = 9999,
    }, paintFn) {
      const exp = OilKit.exposure(project ?? speed,t,{fps,shutterRatio:shutter,cuts:[start,end,...cuts]});
      const tMin = exp.start, span = exp.end-exp.start;
      const travelPx = t < start || t > end ? 0 : exp.length;
      const samples = travelPx < spacing ? 1 : Math.min(maxSamples, Math.max(3, Math.ceil(travelPx / spacing) | 1));

      if (samples <= 1) {
        dstCtx.save();
        paintFn(dstCtx, t);
        dstCtx.restore();
        return 1;
      }

      actx.setTransform(1, 0, 0, 1, 0, 0);
      actx.clearRect(0, 0, bw, bh);

      for (let i = 0; i < samples; i++) {
        const u = samples === 1 ? 0.5 : i / (samples - 1);
        const st = tMin + span * u;
        bctx.setTransform(1, 0, 0, 1, 0, 0);
        bctx.clearRect(0, 0, bw, bh);
        bctx.save();
        bctx.setTransform(scale, 0, 0, scale, 0, 0);
        paintFn(bctx, st);
        bctx.restore();

        actx.save();
        actx.globalCompositeOperation = "lighter";
        actx.globalAlpha = 1 / samples;
        actx.drawImage(buf, 0, 0);
        actx.restore();
      }

      dstCtx.save();
      dstCtx.drawImage(acc, 0, 0, bw, bh, 0, 0, width, height);
      dstCtx.restore();
      return samples;
    };
  }

  // 3. Deterministic Beat-Driven Print Misregistration Offset
  function risoOffset(t, beats = [], { jumpPx = 10, settleSec = 0.25 } = {}) {
    let ox = 0, oy = 0;
    for (let i = 0; i < beats.length; i++) {
      const dt = t - beats[i];
      if (dt >= 0 && dt < settleSec) {
        const decay = 1 - ease.crispStop(dt / settleSec);
        const dir = i % 2 === 0 ? 1 : -1;
        ox += dir * jumpPx * decay;
        oy += -dir * jumpPx * 0.55 * decay;
      }
    }
    return { x: Number(ox.toFixed(2)), y: Number(oy.toFixed(2)) };
  }

  // Pool canvases by destination. Operators replace the full backing surface.
  const surfaces=new WeakMap();
  function scratch(ctx,key,w=ctx.canvas.width,h=ctx.canvas.height){
    if(!surfaces.has(ctx))surfaces.set(ctx,{});
    const pool=surfaces.get(ctx);
    const c=pool[key]??=(typeof OffscreenCanvas==="function"?new OffscreenCanvas(w,h):document.createElement("canvas"));
    if(c.width!==w)c.width=w;
    if(c.height!==h)c.height=h;
    const g=c.getContext("2d",{willReadFrequently:key==="mask"||key==="base"});
    g.clearRect(0,0,w,h);
    return g;
  }
  function replace(ctx,src){
    ctx.save();
    ctx.resetTransform();ctx.globalAlpha=1;ctx.filter="none";
    ctx.globalCompositeOperation="copy";
    ctx.drawImage(src,0,0,ctx.canvas.width,ctx.canvas.height);
    ctx.restore();
  }
  function transition(draw){
    return function(ctx,a,b,u,options={}){
      if(u<=0||u>=1)return replace(ctx,u<=0?a:b);
      const g=scratch(ctx,"frame");
      g.save();
      try{draw(g,ctx.canvas.width,ctx.canvas.height,a,b,u,options,ctx)}
      finally{g.restore()}
      replace(ctx,g.canvas);
    };
  }
  const coarseCut=transition((g,w,h,a,b,u,{origin={x:w/2,y:h/2},maxCell=48,peak=.42},ctx)=>{
    if(!(peak>0&&peak<1&&maxCell>=1))throw Error("Invalid coarseCut options");
    const src=u<peak?a:b,amount=u<peak?u/peak:(1-u)/(1-peak);
    const cell=Math.round(1+(maxCell-1)*amount**2);
    if(cell===1)return g.drawImage(src,0,0,w,h);
    const x=Math.round(origin.x-cell/2),y=Math.round(origin.y-cell/2);
    const left=x-Math.ceil(x/cell)*cell,top=y-Math.ceil(y/cell)*cell;
    const cols=Math.ceil((w-left)/cell),rows=Math.ceil((h-top)/cell);
    const small=scratch(ctx,"grid",cols,rows);
    // Downsample once and extend partial border cells with their nearest edge.
    const sw=src.naturalWidth||src.width,sh=src.naturalHeight||src.height;
    const xs=[left,0,w,left+cols*cell],ys=[top,0,h,top+rows*cell];
    const border=Math.min(Math.ceil(maxCell),Math.max(w,h));
    const pad=scratch(ctx,"padded",Math.max(w+2*border,cols*cell),Math.max(h+2*border,rows*cell));
    for(let j=0;j<3;j++)for(let i=0;i<3;i++){
      const dx=xs[i]-left,dy=ys[j]-top,dw=xs[i+1]-xs[i],dh=ys[j+1]-ys[j];
      if(dw&&dh)pad.drawImage(src,i===2?sw-1:0,j===2?sh-1:0,i===1?sw:1,j===1?sh:1,dx,dy,dw,dh);
    }
    small.imageSmoothingEnabled=false;
    small.drawImage(pad.canvas,0,0,cols*cell,rows*cell,0,0,cols,rows);
    g.imageSmoothingEnabled=false;
    g.drawImage(small.canvas,left,top,cols*cell,rows*cell);
  });
  const advancingMatte=transition((g,w,h,a,b,u,{
    orderField=(x,y)=>Math.hypot(x-.5,y-.5)*Math.SQRT2,cell=12,jitter=.08,softness=.04,
    edgeWidth=.05,accentColor=null,seed=7
  },ctx)=>{
    if(!(Number.isFinite(cell)&&cell>=1))throw Error("Invalid matte cell");
    cell=Math.round(cell);
    const matte=scratch(ctx,"matte"),edge=accentColor?scratch(ctx,"edge"):null;
    if(edge)edge.fillStyle=accentColor;
    let rng=seed>>>0;
    for(let y=0;y<h;y+=cell)for(let x=0;x<w;x+=cell){
      rng=(Math.imul(1664525,rng)+1013904223)>>>0;
      const order=orderField(Math.min(1,(x+cell/2)/w),Math.min(1,(y+cell/2)/h));
      const d=u*(1+softness)-clamp(order+(rng/4294967296-.5)*2*jitter);
      const t=softness>0?clamp(d/softness):Number(d>=0);
      matte.globalAlpha=t*t*(3-2*t);matte.fillRect(x,y,cell,cell);
      if(edge&&edgeWidth>0){
        edge.globalAlpha=clamp(1-Math.abs(d-softness/2)/edgeWidth);
        edge.fillRect(x,y,cell,cell);
      }
    }
    const reveal=scratch(ctx,"reveal");
    reveal.drawImage(b,0,0,w,h);
    reveal.globalCompositeOperation="destination-in";reveal.drawImage(matte.canvas,0,0);
    reveal.globalCompositeOperation="source-over";
    g.drawImage(a,0,0,w,h);g.globalCompositeOperation="destination-out";g.drawImage(matte.canvas,0,0);
    g.globalCompositeOperation="lighter";g.drawImage(reveal.canvas,0,0);
    if(edge){g.globalCompositeOperation="source-over";g.drawImage(edge.canvas,0,0)}
  });
  function strip(g,src,w,h,horizontal,pos,span,offset){
    g.drawImage(src,horizontal?0:pos,horizontal?pos:0,horizontal?w:span,horizontal?span:h,
      horizontal?offset:pos,horizontal?pos:offset,horizontal?w:span,horizontal?span:h);
  }
  const seamSplit=transition((g,w,h,a,b,u,{pivot=.5,axis="x",bend=.25,gapPx=0},ctx)=>{
    const horizontal=axis==="x",length=horizontal?w:h,cross=horizontal?h:w;
    const p=Math.round(length*clamp(pivot)),t=u*u*(3-2*u);
    const layer=scratch(ctx,"split");layer.drawImage(a,0,0,w,h);
    g.drawImage(b,0,0,w,h);
    for(let i=0;i<cross;i++){
      const extra=(gapPx/2+bend*length*((i+.5)/cross-.5)**2)*4*t*(1-t);
      for(const side of [-1,1]){
        const size=side<0?p:length-p;
        if(!size)continue;
        const s=side<0?0:p,d=s+side*Math.max(0,Math.round(t*size+extra));
        const rect=pos=>horizontal?[pos,i,size,1]:[i,pos,1,size];
        g.drawImage(layer.canvas,...rect(s),...rect(d));
      }
    }
  });
  const movingBands=transition((g,w,h,a,b,u,{cuts,order,lag=.4,blurPx=18,direction=-1,axis="x"},ctx)=>{
    const horizontal=axis==="x",length=horizontal?w:h,cross=horizontal?h:w;
    const edges=[0,...(cuts??[Math.round(cross/3),Math.round(cross*2/3)]),cross],n=edges.length-1;
    order??=Array.from({length:n},(_,i)=>i);
    if(!(lag>=0&&lag<1)||edges.some((x,i)=>!Number.isInteger(x)||(i&&x<=edges[i-1]))||
      order.length!==n||new Set(order).size!==n||order.some(i=>!Number.isInteger(i)||i<0||i>=n))throw Error("Invalid band cuts/order/lag");
    const layers=[a,b].map((src,i)=>{
      const layer=scratch(ctx,"band"+i);layer.drawImage(src,0,0,w,h);return layer.canvas;
    });
    const sign=direction<0?-1:1;
    g.globalCompositeOperation="lighter";
    for(const [rank,i] of order.entries()){
      const t=n===1?u:clamp((u-lag*rank/(n-1))/(1-lag)),p=t*t*(3-2*t);
      if(t===0||t===1){
        g.globalAlpha=1;
        strip(g,layers[t],w,h,horizontal,edges[i],edges[i+1]-edges[i],0);
        continue;
      }
      const blur=Math.max(0,blurPx)*4*t*(1-t),taps=blur>.5?11:1;
      const weight=j=>Math.exp(-.08*(j-5)**2);
      let total=0;
      for(let j=0;j<taps;j++)total+=weight(j);
      for(let j=0;j<taps;j++){
        g.globalAlpha=weight(j)/total;
        const offset=sign*Math.round(clamp(length*p+(taps===1?0:(j-5)*blur/5),0,length));
        for(let k=0;k<2;k++)strip(g,layers[k],w,h,horizontal,edges[i],edges[i+1]-edges[i],offset-k*sign*length);
      }
    }
  });

  const linear=c=>c<=.04045?c/12.92:((c+.055)/1.055)**2.4;
  const srgb=c=>255*(c<=.0031308?12.92*c:1.055*c**(1/2.4)-.055);
  // Separable sliding box passes approximate a Gaussian without a radius-sized inner loop.
  function box(src,dst,width,height,step,stride,r){
    for(let row=0;row<height;row++){
      const base=row*stride;
      let sum=0;
      for(let i=0;i<Math.min(width,r);i++)sum+=src[base+i*step];
      for(let i=0;i<width;i++){
        if(i+r<width)sum+=src[base+(i+r)*step];
        if(i>r)sum-=src[base+(i-r-1)*step];
        dst[base+i*step]=sum/(2*r+1);
      }
    }
  }
  function contactSpill(ctx,baseSrc,maskSrc,{color=[255,255,255],radius=36,gain=.75}={}){
    if(gain===0)return replace(ctx,baseSrc);
    const {width:w,height:h}=ctx.canvas,n=w*h;
    const mask=scratch(ctx,"mask"),pool=surfaces.get(ctx);
    mask.drawImage(maskSrc,0,0,w,h);
    const m=mask.getImageData(0,0,w,h).data;
    if(pool.light?.length!==n){pool.light=new Float32Array(n);pool.temp=new Float32Array(n)}
    const {light,temp}=pool;
    let peak=0;
    for(let i=0,j=0;i<n;i++,j+=4){
      light[i]=m[j+3]/255*(.2126*linear(m[j]/255)+.7152*linear(m[j+1]/255)+.0722*linear(m[j+2]/255));
      peak=Math.max(peak,light[i]);
    }
    if(!peak)return replace(ctx,baseSrc);
    const r=Math.max(0,Math.round(radius/2));
    for(let i=0;i<3&&r;i++){box(light,temp,w,h,1,w,r);box(temp,light,h,w,w,1,r)}
    const base=scratch(ctx,"base");base.drawImage(baseSrc,0,0,w,h);
    const image=base.getImageData(0,0,w,h),data=image.data,rgb=color.map(c=>linear(c/255));
    for(let i=0;i<n;i++)if(light[i]>0)for(let k=0;k<3;k++){
      const j=4*i+k;
      data[j]=srgb(Math.min(1,linear(data[j]/255)+gain*light[i]*rgb[k]));
    }
    base.putImageData(image,0,0);replace(ctx,base.canvas);
  }

  // Signed mono samples, drawn once with no filled envelope or mirrored trace.
  function renderSoftPulseWave(ctx,samples,{x=0,y=0,width=ctx.canvas.width,height=ctx.canvas.height,
    baseline=y+height/2,lineWidth=1.5,color="#070809",gain=1,fade=.14}={}){
    if(!samples?.length||width<=0||height<=lineWidth)return;
    const n=Math.max(2,Math.ceil(width*2)),radius=Math.max(0,Math.min(baseline-y,y+height-baseline)-lineWidth);
    const edge=clamp(fade,1/n,.5);
    // Keep very hot recordings in the curved part of tanh, preserving peak detail.
    let peak=0;
    for(const sample of samples)peak=Math.max(peak,Math.abs(sample));
    const drive=Math.min(Math.abs(gain),3.6/(peak||1))*Math.sign(gain);
    const wave=new Path2D();
    for(let i=0;i<=n;i++){
      const u=i/n,pos=u*(samples.length-1),a=Math.floor(pos),b=Math.min(a+1,samples.length-1);
      const value=samples[a]+(samples[b]-samples[a])*(pos-a);
      const window=.5-.5*Math.cos(Math.PI*clamp(Math.min(u,1-u)/edge));
      const py=baseline-radius*window*Math.tanh(drive*value);
      if(i)wave.lineTo(x+u*width,py);else wave.moveTo(x,py);
    }
    ctx.save();
    ctx.lineWidth=lineWidth;ctx.strokeStyle=color;ctx.lineJoin=ctx.lineCap="round";
    ctx.stroke(wave);ctx.restore();
    return wave;
  }

  OilKit.craft = { renderSoftPulseWave, coarseCut, advancingMatte, seamSplit, movingBands, contactSpill, exposure: OilKit.exposure, meshwarp, sway, createAdaptiveShutter, risoOffset };
})(window);
