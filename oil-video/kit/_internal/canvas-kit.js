// Screen units are CSS pixels. Timeline queries never depend on the last rendered frame.
(function(root){
  "use strict";
  const target=x=>typeof x==="string"?document.querySelector(x):x;
  const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x));
  const mix=(a,b,u)=>a+(b-a)*u;
  const smooth=u=>u*u*(3-2*u);
  const quintic=u=>u**3*(10+u*(-15+6*u));
  // Contact is in project seconds. All other markers are signed offsets from it.
  function createPhaseTimeline({contact,approach=0,readable=0,settle=readable}){
    const times={approach:contact+approach,contact,readable:contact+readable,settle:contact+settle};
    if(![approach,readable,settle,...Object.values(times)].every(Number.isFinite)||approach>0||readable<0||settle<readable)
      throw RangeError("Expected ordered phase times around contact");
    function progress(t,from="approach",to="settle"){
      if(!Number.isFinite(t)||!Object.hasOwn(times,from)||!Object.hasOwn(times,to)||times[from]>times[to])
        throw RangeError("Invalid phase interval");
      const a=times[from],b=times[to];
      return a===b?Number(t>=a):clamp((t-a)/(b-a));
    }
    return Object.freeze({...times,progress});
  }
  if(typeof window==="undefined"&&typeof module!=="undefined"){
    module.exports={createPhaseTimeline};
    return;
  }
  function resolveCurve(name,fallback){
    if(typeof name==="function")return name;
    if(name==="linear")return u=>u;
    if(name==="quintic")return quintic;
    if(name==="smooth")return smooth;
    const curve=Object.hasOwn(root.OilKit?.ease??{},name)?root.OilKit.ease[name]:null;
    if(typeof curve==="function")return curve;
    if(name==="expoOut")return u=>(1-2**(-10*u))/(1-2**-10);
    return fallback;
  }
  const pop=u=>1+(u-1)**2*(2.3*(u-1)+1.3);
  const ease01=u=>smooth(clamp(u));
  function cameraDrift(t, {
    amp = 1,
    x = 4.2,
    y = 3.1,
    zoom = 0.007,
    yaw = 0.55,
    pitch = 0.38,
    roll = 0.22,
    freq = 1,
    duration = 0,
    loop = false,
  } = {}) {
    if (!amp || !Number.isFinite(t)) return { x: 0, y: 0, zoom: 0, yaw: 0, pitch: 0, roll: 0 };
    const env = loop && duration > 0
      ? ease01(t / Math.min(0.6, duration * 0.25)) *
        ease01((duration - t) / Math.min(0.6, duration * 0.25))
      : 1;
    const a = amp * env;
    const s = (f1, f2, f3, p1, p2, p3) =>
      0.52 * Math.sin(2 * Math.PI * f1 * freq * t + p1) +
      0.31 * Math.sin(2 * Math.PI * f2 * freq * t + p2) +
      0.17 * Math.sin(2 * Math.PI * f3 * freq * t + p3);
    return {
      x: a * x * s(0.17, 0.31, 0.53, 0.4, 1.9, 3.7),
      y: a * y * s(0.19, 0.37, 0.61, 1.1, 2.8, 4.9),
      zoom: a * zoom * s(0.13, 0.29, 0.47, 2.2, 0.7, 5.1),
      yaw: a * yaw * s(0.15, 0.33, 0.57, 0.9, 3.3, 1.5),
      pitch: a * pitch * s(0.18, 0.35, 0.59, 2.7, 1.2, 4.2),
      roll: a * roll * s(0.14, 0.27, 0.49, 1.6, 4.1, 0.3),
    };
  }
  function studioTilt({ enter, exit, yaw = 0, pitch = 0, roll = 0, timing = "symmetric" }) {
    const valid = pair => Array.isArray(pair) && pair.length === 2 &&
      pair.every(Number.isFinite) && pair[0] < pair[1];
    if ((!enter && !exit) || (enter !== undefined && !valid(enter)) ||
      (exit !== undefined && !valid(exit)) || (enter && exit && enter[1] > exit[0]) ||
      ![yaw, pitch, roll].every(v => Number.isFinite(v) && Math.abs(v) < 90) ||
      !["symmetric", "snap", "settle"].includes(timing))
      throw RangeError("invalid studio tilt");
    const curve = timing==="symmetric" ? quintic : timing==="snap" ? u=>1-(1-u)**5 : u=>1-(1-u)**3;
    const progress = (time, [a, b]) => curve(clamp((time - a) / (b - a)));
    return time => {
      let weight;
      if (enter && time < enter[1]) weight = 1 - progress(time, enter);
      else if (exit && time > exit[0]) weight = progress(time, exit);
      else return { yaw: 0, pitch: 0, roll: 0 };
      return { yaw: yaw * weight, pitch: pitch * weight, roll: roll * weight };
    };
  }
  function applyStudioTilt(el, {yaw=0,pitch=0,roll=0}, perspectivePx=1400){
    if(![yaw,pitch,roll,perspectivePx].every(Number.isFinite)||perspectivePx<=0)throw RangeError("Invalid tilt pose");
    const transform=Math.max(Math.abs(yaw),Math.abs(pitch),Math.abs(roll))<=.02 ?
      "none" : "perspective("+perspectivePx+"px) rotateY("+yaw+"deg) rotateX("+pitch+"deg) rotateZ("+roll+"deg)";
    target(el).style.transform=transform;
    return transform;
  }
  function pikoAngle(vx,vy,hand){
    const limit=mix(10,18,hand);
    const horizontal=Math.tanh(vx/1500),vertical=Math.tanh(vy/2400)*(1-Math.abs(horizontal));
    return -limit*(horizontal+vertical);
  }
  const pointer =
    "M0 0 L4 68 Q4 73 8 70 L23 54 L38 82 Q39 84 42 83 L54 76 Q56 75 55 73 L40 46 L63 46 Q68 46 64 42 Z";
  const fist =
    "M-25 9 V-12 Q-17 -26 -10 -12 V-2 V-19 Q-2 -32 6 -19 V-4 V-15 Q15 -26 22 -13 V0 V-6 Q31 -17 37 -4 V16 Q37 27 23 44 H-6 Q-14 39 -32 20 C-46 5 -38 -3 -25 9 Z";
  function drawPikoCursor(
    ctx,
    {
      x = 0,
      y = 0,
      vx = 0,
      vy = 0,
      type = "arrow",
      opacity = 1,
      hand = type==="grab" || type==="hand-grab",
      handMix = hand ? 1 : 0,
      beamMix = type === "ibeam" ? 1 : 0,
      press = 0,
      clickAge,
      rings = clickAge==null ? [] : [{x,y,age:clickAge}],
      accent = "#00C4FF",
      size = 1,
    },
  ) {
    ctx.save();
    for (const r of rings) {
      if(!(r.age>=0 && r.age<.30))continue;
      ctx.save();
      ctx.translate(r.x??x, r.y??y);
      const u = r.age / .30;
      ctx.globalAlpha *= 1 - u;
      ctx.lineWidth = 2.8 * (1 - u) + .7;
      ctx.strokeStyle = "#090a0c";
      ctx.beginPath();
      ctx.arc(0, 0, 6 + 28 * Math.sqrt(u), 0, 7);
      ctx.stroke();
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2 * (1 - u) + 1;
      for (let i = 0; i < 6; i++) {
        ctx.rotate(Math.PI / 3);
        ctx.beginPath();
        ctx.moveTo(10 + 28 * Math.sqrt(u), 0);
        ctx.lineTo(10 + 28 * Math.sqrt(u) + 10 * (1 - u), 0);
        ctx.stroke();
      }
      ctx.restore();
    }
    ctx.translate(x, y);
    ctx.globalAlpha *= opacity;
    if (beamMix > 0) {
      ctx.save();
      ctx.globalAlpha *= beamMix;
      ctx.scale(size, size);
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(0, -26);
      ctx.lineTo(0, 26);
      for (const d of [-1, 1]) {
        ctx.moveTo(-8, d * 28);
        ctx.quadraticCurveTo(0, d * 24, 8, d * 28);
      }
      for (const [width, color] of [[6, "white"], [2.6, "#070809"]]) {
        ctx.lineWidth = width;
        ctx.strokeStyle = color;
        ctx.stroke();
      }
      ctx.restore();
    }
    if (beamMix === 1) {
      ctx.restore();
      return {x,y,tiltDeg:0,scale:size};
    }
    // Let the horizontal tangent own a whip and keep vertical motion bounded.
    const angle=pikoAngle(vx,vy,handMix);
    ctx.rotate(angle*Math.PI/180);
    const s = .5 * size * (1 - 0.18 * press);
    ctx.scale(s, s);
    // The arrow tip, knuckle grip and I-beam midpoint all use the same origin.
    for (const [shape, alpha] of [[pointer, 1 - handMix], [fist, handMix]]) {
      if (!alpha || beamMix === 1) continue;
      ctx.save();
      ctx.globalAlpha *= (1 - beamMix) * alpha;
      // Light contact lift: crisp on white/paper without a dirty grey halo.
      ctx.shadowColor = "rgba(16,24,36,0.22)";
      ctx.shadowBlur = 4;
      ctx.shadowOffsetY = 2;
      const path = new Path2D(shape);
      ctx.lineJoin = "round";
      ctx.lineWidth = 7;
      ctx.strokeStyle = shape === fist ? "#070809" : "white";
      ctx.stroke(path);
      ctx.shadowColor = "transparent";
      ctx.fillStyle = shape === fist ? "white" : "#070809";
      ctx.fill(path);
      ctx.restore();
    }
    ctx.restore();
    return {x,y,tiltDeg:angle,scale:s};
  }
  function createPikoCursor(stage,opts={}){
    return createFigmaCursor(stage,{...opts,variant:"piko",size:42*(opts.size??1)});
  }
  // Unit chord plus a perpendicular quadratic offset. A table is shared by
  // translations, rotations and scales, since only the bias changes its shape.
  const arcTables=new Map(),cadence={enter:.46,move:.52,retire:.34};
  // Only ordinary OS flights use this asymmetric time law. Its two halves
  // meet with slope 15/8 and zero acceleration at q=1/3.
  function human(q){
    const h=1/3,F=r=>r**3*(20-15*r+3*r*r)/8;
    return q<=h?h*F(q/h):1-(1-h)*F((1-q)/(1-h));
  }
  function intentDuration(intent,d){
    if(intent==="enter")return clamp(.220+.040*Math.log2(1+d/60),.22,.34);
    if(intent==="retire")return clamp(.200+.035*Math.log2(1+d/60),.20,.30);
    return clamp(.150+.043*Math.log2(1+d/48),.18,.36);
  }
  function arcTable(bias){
    if(!Number.isFinite(bias))throw Error("Invalid cursor arc");
    bias=Math.abs(bias);
    if(arcTables.has(bias))return arcTables.get(bias);
    const table=new Float64Array(193),g=r=>Math.hypot(1,4*bias*(1-2*r));
    let ratio=1,left=g(0);
    for(let i=1;i<table.length;i++){
      const mid=g((i-.5)/192),right=g(i/192);
      table[i]=table[i-1]+mid/192;
      // Inverse interpolation uses the midpoint slope. Convexity bounds
      // the true slope inside each cell by the larger endpoint slope.
      ratio=Math.max(ratio,Math.max(left,right)/mid);
      left=right;
    }
    const entry={table,bound:table[192]*ratio};
    if(arcTables.size>=48)arcTables.delete(arcTables.keys().next().value);
    arcTables.set(bias,entry);
    return entry;
  }
  const arcBound=bias=>bias===0?1:arcTable(bias).bound;
  function flight(a,b,q,bias=.09,curve=quintic){
    const dx=b.x-a.x,dy=b.y-a.y;
    if(q<=0||q>=1)return {x:q<=0?a.x:b.x,y:q<=0?a.y:b.y};
    let u=clamp(curve(q));
    if(Math.hypot(dx,dy)<=90)bias=0;
    if(bias){
      const {table}=arcTable(bias),s=u*table[192];
      let lo=0,hi=192;
      while(hi-lo>1){
        const mid=(lo+hi)>>1;
        if(table[mid]<s)lo=mid;else hi=mid;
      }
      u=(lo+(s-table[lo])/(table[hi]-table[lo]))/192;
    }
    const offset=4*bias*u*(1-u);
    return {x:a.x+dx*u-dy*offset,y:a.y+dy*u+dx*offset};
  }
  // Shared velocity in pixels/sec. The bisector vanishes on a reversal and
  // harmonic speed limits the reach of a fast leg into a short, slow one.
  function connectFlights(stops){
    for(let i=1;i<stops.length-1;i++){
      const a=stops[i-1],b=stops[i],c=stops[i+1];
      if(b.via!==true||b.click||b.t<=b.start||c.t<=c.start)continue;
      const left=Math.hypot(b.x-a.x,b.y-a.y),right=Math.hypot(c.x-b.x,c.y-b.y);
      if(!left||!right)continue;
      const scale=1/((b.t-b.start)/left+(c.t-c.start)/right);
      b.tangent={x:scale*((b.x-a.x)/left+(c.x-b.x)/right),
                 y:scale*((b.y-a.y)/left+(c.y-b.y)/right)};
    }
    // Tilt and flight scale use one envelope across the entire gesture.
    for(let i=1;i<stops.length;i++){
      const a=stops[i-1],b=stops[i];
      if(!a.tangent&&!b.tangent)continue;
      b.run=a.tangent?a.run:{start:b.start,distance:0};
      b.run.end=b.t;
      b.run.distance+=Math.hypot(b.x-a.x,b.y-a.y);
    }
  }
  function sampleFlight(a,b,q){
    if(!b.run)return flight(a,b,q,b.bias,b.curve);
    // Cubic Hermite interpolation. Ordinary stops have zero endpoint velocity.
    const u=smooth(q),w=q*(1-q)*(b.t-b.start);
    const axis=k=>mix(a[k],b[k],u)+w*((1-q)*(a.tangent?.[k]??0)-q*(b.tangent?.[k]??0));
    return {x:axis("x"),y:axis("y")};
  }
  function flightVelocity(at,t){
    const a=at(t-.0001),b=at(t+.0001);
    return {vx:(b.x-a.x)*5000,vy:(b.y-a.y)*5000};
  }
  // Integrate a critically damped second-order response over a short, fixed
  // history. No previous render state, even on a backwards seek.
  function badgeOffset(at,t,p){
    let x=0,y=0,sum=0;
    for(let i=0;i<24;i++){
      const dt=(i+.5)/120,w=dt*Math.exp(-42*dt),a=at(t-dt);
      x+=w*(a.x-p.x);y+=w*(a.y-p.y);sum+=w;
    }
    return {x:x/sum,y:y/sum};
  }
  function createGrabCamera(worldTarget,opts={}){
    const el=target(worldTarget),host=el.parentElement;
    const W=opts.width??opts.stageW??opts.viewportWidth??opts.W??(host.clientWidth||root.innerWidth);
    const H=opts.height??opts.stageH??opts.viewportHeight??opts.H??(host.clientHeight||root.innerHeight);
    const w=opts.worldWidth??opts.worldW??el.offsetWidth,h=opts.worldHeight??opts.worldH??el.offsetHeight;
    if(![W,H,w,h].every(v=>Number.isFinite(v)&&v>0)) throw Error("Invalid world or viewport dimensions");
    const start={cx:w/2,cy:h/2,zoom:1,...opts.initial},track=[];
    const breath=opts.holdBreath===true ? .008 : opts.holdBreath===false ? 0 : opts.holdBreath??0;
    if(!Number.isFinite(breath)||breath<0)throw Error("Invalid holdBreath");
    const morphDur=.09;
    let cursor=null,control={};
    el.dataset.oilCamera="grab";
    function bound(p){
      let {cx,cy,zoom}=p;
      if(![cx,cy,zoom].every(Number.isFinite)||zoom<=0) throw Error("Invalid camera pose");
      if(opts.bounds==="world"){
        zoom=Math.max(zoom,W/w,H/h);
        cx=clamp(cx,W/(2*zoom),w-W/(2*zoom));
        cy=clamp(cy,H/(2*zoom),h-H/(2*zoom));
      }
      return {cx,cy,zoom};
    }
    const lerp=(a,b,u)=>({cx:mix(a.cx,b.cx,u),cy:mix(a.cy,b.cy,u),zoom:Math.exp(mix(Math.log(a.zoom),Math.log(b.zoom),u))});
    // Keep the authored preferences intact. Rebuild against the already planned
    // prefix so inserting a shot and attaching a cursor commute.
    const settle=.05;
    function rebuild(steps){
      const previous=track.splice(0);
      try{
        for(const step of steps){
          if(step.kind==="drag")planGrab(step);
          track.push(step);
        }
      }catch(error){track.splice(0,track.length,...previous);throw error}
    }
    function add(at,kind,cfg={}){
      const duration=kind==="zoom"?(cfg.dur??.78):0;
      if(![at,duration].every(Number.isFinite)||duration<0)throw Error("Invalid camera timing");
      if(kind==="drag"){
        if(!Number.isFinite(cfg.zoomDip??0)||!Number.isFinite(cfg.openDur??.07)||(cfg.openDur??.07)<0)
          throw Error("Invalid grab zoom or opening");
        cfg={...cfg,zoomDip:clamp(cfg.zoomDip??0,0,.35)};
        if(cfg.grabScreenFrom!=null)cfg.grabScreenFrom=[...cfg.grabScreenFrom];
      }
      rebuild([...track.map(s=>({...s})),{at,kind,cfg,duration}].sort((a,b)=>a.at-b.at));
      return api;
    }
    // Project the requested instant without depending on the last rendered frame.
    function findSafeGrabPoint(t,{prefX=W/2,prefY=H/2,clearancePx=28,edgeMarginPx=Math.min(68,Math.min(W,H)/5),overlayRegions=opts.overlayRegions??[],
      textClearancePx=36,avoidSelector='button,[role="button"],[data-card],[data-avoid-grab],[data-interactive],.card,.sticky,.note,.window,input,select,textarea',from}={},includeBreath=true,usable=()=>true){
      if(![t,prefX,prefY,clearancePx,textClearancePx,edgeMarginPx].every(Number.isFinite)||
         textClearancePx<0||clearancePx<0||edgeMarginPx<0||2*edgeMarginPx>Math.min(W,H))throw Error("Invalid grab search area");
      const pose=bound({...poseAt(t,includeBreath),...from}),obstacles=[];
      for(const r of overlayRegions)obstacles.push([r.x,r.y,r.x+r.width,r.y+r.height]);
      const old=el.style.cssText;
      try{
        applyPose(pose);
        const stage=host.getBoundingClientRect(),sx=host.offsetWidth/stage.width,sy=host.offsetHeight/stage.height;
        const x=v=>(v-stage.left)*sx-host.clientLeft+host.scrollLeft;
        const y=v=>(v-stage.top)*sy-host.clientTop+host.scrollTop;
        function addRect(r,edge=false,gap=clearancePx){
          if(!r.width||!r.height)return;
          const l=x(r.left),h=y(r.top),a=x(r.right),b=y(r.bottom);
          if(edge)obstacles.push([l,h,a,h],[l,b,a,b],[l,h,l,b],[a,h,a,b]);
          else obstacles.push([l,h,a,b,gap]);
        }
        function visible(node){
          if(getComputedStyle(node).visibility!=="visible")return false;
          let opacity=1;
          for(let cur=node;cur&&cur!==host;cur=cur.parentElement){
            const s=getComputedStyle(cur);
            if(s.display==="none"||(opacity*=Number(s.opacity))<=.15)return false;
          }
          return true;
        }
        const walker=document.createTreeWalker(host,NodeFilter.SHOW_TEXT),range=document.createRange();
        for(let n=walker.nextNode();n;n=walker.nextNode()){
          if(!n.data.trim()||n.parentElement.closest("[data-oil-cursor]")||!visible(n.parentElement)||getComputedStyle(n.parentElement).color==="rgba(0, 0, 0, 0)")continue;
          range.selectNodeContents(n);
          for(const r of range.getClientRects())addRect(r,false,textClearancePx);
        }
        for(const node of host.querySelectorAll("*")){
          if(node===el||node.closest("[data-oil-cursor]")||node.matches("[data-canvas-background],[data-oil-stage],.oil-stage,.oil-scene"))continue;
          const solid=node.matches('button,[role="button"],input,select,textarea')||(avoidSelector&&node.matches(avoidSelector));
          const cs=getComputedStyle(node);
          if(!solid&&!node.matches(".card,[data-card]")&&
            ![cs.borderTopWidth,cs.borderBottomWidth,cs.borderLeftWidth,cs.borderRightWidth].some(v=>parseFloat(v)>0))continue;
          if(visible(node))addRect(node.getBoundingClientRect(),!solid);
        }
      }finally{el.style.cssText=old}
      const x0=clamp(prefX,edgeMarginPx,W-edgeMarginPx),y0=clamp(prefY,edgeMarginPx,H-edgeMarginPx);
      const step=Math.max(2,Math.min(8,clearancePx/4));
      let best=null,distance=Infinity;
      function check(i,j){
        const x=x0+i*step,y=y0+j*step,d=Math.hypot(x-x0,y-y0);
        if(d>=distance||!usable(x,y)||x<edgeMarginPx||x>W-edgeMarginPx||y<edgeMarginPx||y>H-edgeMarginPx)return;
        if(obstacles.some(([l,t,r,b,gap=clearancePx])=>{
          const d=Math.hypot(x-clamp(x,l,r),y-clamp(y,t,b));
          return !d||d<gap;
        }))return;
        best={x,y};distance=d;
      }
      check(0,0);
      for(let r=1;r*step<distance&&r*step<=Math.max(W,H);r++){
        for(let i=-r;i<=r;i++){check(i,-r);check(i,r)}
        for(let i=1-r;i<r;i++){check(-r,i);check(r,i)}
      }
      if(!best)throw Error("No clear grab point within stage margins");
      return best;
    }
    function exportTransitionCues({includeInitial=true}={}){
      return track.flatMap(({at,kind,duration,grab},i)=>{
        const dur=Math.min(duration,(track[i+1]?.at??Infinity)-at);
        if(dur<=0||(!i&&!includeInitial))return [];
        // RMS screen velocity across a centered viewport includes pure lens moves.
        const n=Math.max(120,Math.ceil(dur*960)),step=dur/n;
        const radius=Math.hypot(W,H)/Math.sqrt(12);
        function speed(dt){
          const h=Math.min(1e-5,step/4),l=Math.max(0,dt-h),r=Math.min(dur,dt+h);
          const a=poseAt(at+l),b=poseAt(at+r),z=(a.zoom+b.zoom)/2;
          return Math.hypot((b.cx-a.cx)*z,(b.cy-a.cy)*z,radius*Math.log(b.zoom/a.zoom))/(r-l);
        }
        let peak=0,when=0;
        const velocities=Array.from({length:n+1},(_,j)=>{
          const v=speed(j*step);
          if(v>peak){peak=v;when=j*step}
          return v;
        });
        if(kind==="drag"&&grab<=dur&&speed(grab)>peak){peak=speed(grab);when=grab}
        const first=velocities.findIndex(v=>v>=peak*.12);
        let hi=first<0?when:Math.min(when,first*step),lo=Math.max(0,hi-step);
        for(let j=0;j<24&&hi>lo;j++){
          const mid=(lo+hi)/2;
          if(speed(mid)>=peak*.12)hi=mid;else lo=mid;
        }
        return [{t:at,motionOnsetSec:at+hi,peakVelocitySec:at+when,dur,kind}];
      });
    }
    function applyPose(state){
      el.style.transformOrigin="0 0";
      el.style.transform="translate("+W/2+"px,"+H/2+"px) scale("+state.zoom+") translate("+(-state.cx)+"px,"+(-state.cy)+"px)";
    }
    function poseAt(t,includeBreath=true){
      let pose=bound(start),cursorMode="arrow",handScreen=null,gripScale=1;
      let prevCursorMode="arrow",cursorMorph=1,holdStart=0,holdEnd=Infinity;
      function change(mode,previous,elapsed,span=morphDur){
        cursorMode=mode;
        cursorMorph=smooth(clamp(elapsed/span));
        prevCursorMode=cursorMorph<1?previous:mode;
      }
      for(let i=0;i<track.length;i++){
        const {at,kind,cfg,grab,coast,duration,k,screen,release}=track[i];
        const a=bound({...pose,...cfg.from}),b=bound({...a,...(cfg.to??cfg)});

        if(t<at){
          const open=kind==="drag"?(cfg.openDur??.07):0;
          holdEnd=at-open;
          if(open>0&&t>=holdEnd&&cursorMode!=="hand-grab"){
            const closing=Math.min(open/2,.05);
            if(t>at-closing)change("hand-grab","hand-open",t-at+closing,closing);
            else change("hand-open","arrow",t-holdEnd,Math.min(open-closing,morphDur));
            handScreen=[...screen];gripScale=1;
          }
          break;
        }
        const time=Math.min(t,track[i+1]?.at??Infinity);
        // Compare authored instants before subtraction, including fractional
        // release times whose difference can round to the previous phase.
        const dt=time===at+duration?duration:kind==="drag"&&time===at+grab?grab:time-at;
        change("arrow","arrow",morphDur);handScreen=null;gripScale=1;
        // Release may outlast the camera move. Breathing waits for both.
        const occupied=kind==="drag"?Math.max(duration,grab+release+morphDur):duration;
        holdStart=at+occupied;
        if(time>=at+occupied){pose=b;continue;}
        if(kind==="zoom"){
          const u=dt/duration;
          const progress=resolveCurve(cfg.ease??"studioWhip",quintic)(u);
          pose=bound(lerp(a,b,progress));continue;
        }
        const {f,m,limited,pull,anchor,endpoint}=track[i];
        const u=clamp((dt-settle)/pull),v=coast?clamp((dt-grab)/coast):1;
        const progress=time<at+grab?u*u*((3*f-m)+(m-2*f)*u):
          limited?f+(1-f)*smooth(v)+m*coast/pull*v*(1-v)**2:f+(1-f)*(1-(1-v)**k);
        pose=time>=at+duration?b:time<=at+settle?a:dragPose(a,b,track[i],progress,dt);
        gripScale=1-.09*smooth(clamp(dt/settle))*(1-smooth(clamp((dt-grab)/morphDur)));
        if(time<at+grab){
          change("hand-grab","hand-grab",morphDur);
          handScreen=projectAnchor(anchor,pose);
        }else if(time<at+grab+release+morphDur){
          const [x,y]=endpoint,dx=x-screen[0],dy=y-screen[1];
          const lift=14*(1-(1-clamp((dt-grab)/release))**3)/(Math.hypot(dx,dy)||1);
          if(time<at+grab+release)change("hand-open","hand-grab",dt-grab);
          else change("arrow","hand-open",dt-grab-release);
          handScreen=[x+dx*lift,y+dy*lift];
        }
      }
      // Keep breathing out of the authored poses. Fit whole cosine cycles to
      // each dwell so both endpoint zoom and velocity match the next shot.
      if(includeBreath && breath && t>holdStart && t<holdEnd && !handScreen){
        const span=holdEnd-holdStart;
        const period=Number.isFinite(span)?span/Math.max(1,Math.round(span/3)):3;
        const weight=.5-.5*Math.cos(2*Math.PI*((t-holdStart)%period)/period);
        pose=bound({...pose,zoom:pose.zoom*(1+breath*weight*smooth(clamp(span/1.5)))});
      }
      return {...pose,cursorMode,prevCursorMode,cursorMorph,handScreen,gripScale};
    }
    function sample(t){
      const pose=poseAt(t),{cx,cy,zoom}=pose;
      // Screen velocity of the world point currently at viewport center.
      const hStep=1e-5,prev=poseAt(t-hStep),next=poseAt(t+hStep);
      const stopped=(next.cx===cx&&next.cy===cy)||(prev.cx===cx&&prev.cy===cy);
      const vx=stopped?0:(prev.cx-next.cx)*zoom/(2*hStep);
      const vy=stopped?0:(prev.cy-next.cy)*zoom/(2*hStep);
      const coverageRisk=Math.min(cx,w-cx)*zoom<W/2-1e-7||Math.min(cy,h-cy)*zoom<H/2-1e-7;
      return {...pose,vx,vy,speed:Math.hypot(vx,vy),coverageRisk,worldToScreen(wx,wy){
        return [W/2+(wx-cx)*zoom,H/2+(wy-cy)*zoom];
      }};
    }
    function projectAnchor([x,y],p){
      return [W/2+(x-p.cx)*p.zoom,H/2+(y-p.cy)*p.zoom];
    }
    function dragPose(a,b,step,progress,dt){
      if(dt<=settle)return a;
      if(dt>=step.duration)return b;
      const p=lerp(a,b,progress);
      p.zoom*=1-step.cfg.zoomDip*Math.max(0,Math.sin(Math.PI*(dt-settle)/(step.duration-settle)))**2.2;
      return bound(p);
    }
    function planGrab(step){
      const {at,cfg}=step,a=bound({...poseAt(at,false),...cfg.from}),b=bound({...a,...(cfg.to??cfg)});
      const dx=b.cx-a.cx,dy=b.cy-a.cy,settings={...opts,...control,...cfg};
      const auto=cfg.grabDur==null&&cfg.coastDur==null;
      const extra=auto?clamp(.14*(Math.hypot(dx,dy)/Math.hypot(W,H)-1.5),0,.22):0;
      const g0=cfg.grabDur??(.54+extra/2),c0=cfg.coastDur??(.16+extra/2),k=cfg.coastPower??opts.coastPower??2.2;
      const p0=g0-settle,total=p0+c0;
      if(![p0,c0,k,total].every(Number.isFinite)||k<=1||c0<0)throw Error("Invalid camera timing");
      if(p0<=0)throw Error("Grab duration must exceed 50ms grip settle");
      const M=46,edge=settings.edgeMarginPx??Math.min(68,W/5,H/5),B=Math.max(M,edge);
      if(!Number.isFinite(edge)||edge<0||B>=Math.min(W,H)/2)throw Error("No usable grab area");
      const z=a.zoom,Z=Math.max(z,b.zoom),world=opts.bounds==="world";
      const minZoom=Math.max(Math.min(z,b.zoom)*(1-cfg.zoomDip),world?Math.max(W/w,H/h):0);
      // Bound both moving and stationary axes for the entire pull. In world
      // mode the center can clamp, hence the additional world-edge limits.
      function axis(S,size,center,d,c){
        const R=(S/2-M)/Z,D=Math.abs(d)*z,sign=Math.sign(d),E=Math.min(S/2-B,z*R);
        const lo=Math.max(S/2-E,world?S/2+z*(M/minZoom-center):-Infinity);
        const hi=Math.min(S/2+E,world?S/2+z*(size-M/minZoom-center):Infinity);
        if(lo>hi)throw Error("No usable grab area. Split the drag and zoom.");
        const h=S/2+sign*Math.min(E,Math.max(c*S*Math.min(1,2*D/S),.86*D+B-S/2));
        function room(x){
          const o=(x-S/2)/z;
          if(Math.abs(o)>R+1e-9||world&&minZoom*Math.min(center+o,size-center-o)<M-1e-8)return -Infinity;
          return d?(R+sign*o)/Math.abs(d):Infinity;
        }
        return {lo,hi,preferred:clamp(h,lo,hi),room};
      }
      const X=axis(W,w,a.cx,dx,.28),Y=axis(H,h,a.cy,dy,.26);
      const pref=cfg.grabScreenFrom??[X.preferred,Y.preferred];
      if(pref.length!==2||!pref.every(Number.isFinite))throw Error("Expected a finite grabScreenFrom pair");
      const capacity=(x,y)=>Math.min(X.room(x),Y.room(y));
      let screen=pref;
      if(settings.avoidCollision!==false){
        const point=findSafeGrabPoint(at,{...settings,from:a,edgeMarginPx:B,
          prefX:clamp(pref[0],X.lo,X.hi),prefY:clamp(pref[1],Y.lo,Y.hi)},false,(x,y)=>capacity(x,y)>0);
        screen=[point.x,point.y];
      }
      const A=capacity(...screen);
      const anchor=[a.cx+(screen[0]-W/2)/z,a.cy+(screen[1]-H/2)/z];
      const target=Math.max(.86,k*p0/(k*p0+2*c0));
      const f=c0?Math.min(target,Math.max(0,A)):1;
      const pull=auto?Math.min(p0,Math.max(.16,total*f/(f+.75*(1-f)))):p0;
      const grab=auto?settle+pull:g0,coast=auto?total-pull:c0;
      const m0=coast?k*(1-f)*pull/coast:0,limited=m0>2*f;
      const m=limited?Math.min(2*f,3*(1-f)*pull/coast):m0;
      const offscreen=A<=0||(!coast&&A<1-1e-10);
      const accelerates=limited&&m*coast<1.5*pull*(1-f)-1e-10;
      Object.assign(step,{screen,anchor,grab,coast,k,duration:grab+coast,pull,f,m,limited,
        offscreen,accelerates,release:Math.max(.12,.55*coast)});
      step.endpoint=projectAnchor(anchor,dragPose(a,b,step,f,grab));
    }
    function exportGrabSpans(){
      return track.flatMap((s,i)=>s.kind==="drag"?[{
        start:s.at,end:Math.min(s.at+s.grab,track[i+1]?.at??Infinity),
        anchor:[...s.anchor],zoomDip:s.cfg.zoomDip
      }]:[]);
    }
    function approachIntent(){
      const pos=control.position??[W/2,H/2],x=pos.x??pos[0],y=pos.y??pos[1];
      return x<0||x>W||y<0||y>H?"enter":"move";
    }
    const approachDuration=()=>control.approachDur??cadence[approachIntent()];
    function approachWindow(s,schedule){
      const open=s.at-(s.cfg.openDur??.07);
      const stop=(schedule?.stops??[]).filter(p=>p.t<=s.at&&p.lockUntil>p.t)
        .sort((a,b)=>b.lockUntil-a.lockUntil)[0];
      const lock=stop?.lockUntil??-Infinity;
      const start=open-approachDuration();
      const earliest=lock+approachDuration()+(s.cfg.openDur??.07);
      const conflict=start<lock-1e-9?{code:"cursor-lock-conflict",at:s.at,hard:true,earliest,
        missingMs:Math.ceil((earliest-s.at)*1000-1e-7),lockUntil:lock}:null;
      return {open,approach:approachDuration(),conflict,stop};
    }
    function diagnostics(schedule=control.schedule){
      const issues=[];
      for(const s of track){
        if(s.kind!=="drag")continue;
        const {conflict}=approachWindow(s,schedule);
        if(conflict)issues.push(conflict);
        if(s.offscreen&&!(s.cfg.allowOffscreen&&!s.coast)){
          issues.push({code:"grab-offscreen",at:s.at,point:[...s.screen],fix:"Choose a safe point, split the drag or separate zoom."});
        }
      }
      return issues;
    }
    const cursorAt=t=>cursorPose(t,control.actionAt||control.position?.cursorWorld?sample(t):poseAt(t));
    function cursorPose(t,state){
      let flightPhase=0,flightDistance=0;
      const external=control.actionAt?.(t,state)??control.position??[W/2,H/2];
      let point=external.cursorWorld?state.worldToScreen(...external.cursorWorld):
        Array.isArray(external)?external:[external.x,external.y];
      let mode=external.cursorMode??external.mode??"arrow",owned=false;
      for(const s of track){
        if(s.kind!=="drag")continue;
        const {open,approach,conflict,stop}=approachWindow(s,external.schedule??control.schedule);
        if(conflict){
          if(t>=stop.t&&t<stop.lockUntil){
            point=[stop.x,stop.y];mode="arrow";owned=true;
          }
          continue;
        }
        const end=s.at+s.grab,release=end+s.release;
        if(t>=s.at&&t<end&&state.cursorMode==="hand-grab"){
          point=state.handScreen;mode="hand-grab";owned=true;break;
        }
        const depart=control.retireDur??cadence.retire;
        if(t>=end&&t<release+depart){
          const last=s.endpoint;
          if(track.some(next=>next.at>s.at&&next.at<=t))continue;
          const lift=12*smooth(clamp((t-end)/(release-end)));
          flightPhase=clamp((t-release)/depart);
          flightDistance=Math.hypot(point[0]-last[0],point[1]-last[1]+lift);
          const pos=flight({x:last[0],y:last[1]-lift},{x:point[0],y:point[1]},flightPhase,control.arcBias??cursor.arcBias);
          point=[pos.x,pos.y];
          mode=t<release?"hand-open":"arrow";owned=true;
        }
        if(t<s.at&&t>=open-approach){
          flightPhase=approach?clamp((t-open+approach)/approach):1;
          const [x,y]=s.screen;
          flightDistance=Math.hypot(point[0]-x,point[1]-y);
          const pos=flight({x:point[0],y:point[1]},{x,y},flightPhase,control.arcBias??cursor.arcBias);
          point=[pos.x,pos.y];
          mode=t>=open?state.cursorMode:"arrow";owned=true;break;
        }
      }
      const [x,y]=point;
      const data={...(owned?{}:external),x,y,mode,opacity:owned?1:external.opacity??1};
      if(owned&&state.cursorMode===mode){
        data.prevCursorMode=state.prevCursorMode;
        data.cursorMorph=state.cursorMorph;
        data.gripScale=state.gripScale;
      }
      return {...data,flightPhase,flightDistance};
    }
    function drive(t,state){
      const data=cursorPose(t,state),{x,y,mode}=data;
      const at=cursorAt;
      if(data.flightPhase>0&&data.flightPhase<1)Object.assign(data,flightVelocity(at,t));
      if(cursor.badge&&cursor.hasTag)data.tagOffset=badgeOffset(at,t,data);
      if(control.actionAt&&(cursor.hasTag||data.flightPhase>0&&data.flightPhase<1))control.actionAt(t,state);
      if(cursor.render)cursor.render(data);
      else {cursor.setMode?.(mode,data);cursor.setPosition(x,y,data)}
      if(cursor.el){
        cursor.el.dataset.oilDragging=data.mode==="hand-grab"?"1":"0";
        cursor.el.dataset.oilLock=JSON.stringify([x,y]);
      }
    }
    const api={
      attachCursor(value,options={}){
        const oldControl=control;
        control=options;
        try{rebuild(track.map(s=>({...s})))}
        catch(error){control=oldControl;throw error}
        cursor=value;
        cursor.setMotionSource?.(()=>track.flatMap(s=>{
          if(s.kind!=="drag")return [];
          const {open,approach}=approachWindow(s,control.schedule),release=s.at+s.grab+s.release;
          const depart=control.retireDur??cadence.retire;
          return [{intent:approachIntent(),start:Math.max(0,open-approach),end:open},
            {intent:"retire",start:release,end:release+depart}].flatMap(segment=>{
              if(segment.end<=segment.start)return [];
              let best=0,peakVelocitySec;
              const at=cursorAt;
              for(let i=1;i<128;i++){
                const t=mix(segment.start,segment.end,i/128);
                const {vx,vy}=flightVelocity(at,t),speed=Math.hypot(vx,vy);
                if(speed>best){best=speed;peakVelocitySec=t}
              }
              return best>0?[{...segment,peakVelocitySec}]:[];
            });
        }));

        if(cursor.el){
          cursor.el.__oilCamera=api;
          cursor.el.dataset.oilCursor="1";
        }
        return api;
      },
      get conflicts(){return diagnostics()},
      exportGrabSpans,
      exportZoomTrace(fps=60){
        if(!Number.isFinite(fps)||fps<=0)throw Error("Invalid fps");
        const end=Math.max(root.DURATION||0,...track.map(s=>s.at+s.duration),0);
        return Array.from({length:Math.ceil(end*fps)+1},(_,i)=>({t:i/fps,zoom:poseAt(i/fps).zoom}));
      },
      sample,
      exportTransitionCues,findSafeGrabPoint,
      hold:(at,cfg)=>add(at,"hold",cfg),zoomTo:(at,cfg)=>add(at,"zoom",cfg),dragTo:(at,cfg)=>add(at,"drag",cfg),
      projectEl(elOrSelector,normX=.5,normY=.5){
        const child=typeof elOrSelector==="string"?el.querySelector(elOrSelector):elOrSelector;
        if(!child||!el.contains(child)) throw Error("Expected a world element");
        const r=child.getBoundingClientRect(),stage=host.getBoundingClientRect();
        if(!stage.width||!stage.height) throw Error("Empty camera stage");
        return {
          x:(r.left+normX*r.width-stage.left)*host.offsetWidth/stage.width-host.clientLeft+host.scrollLeft,
          y:(r.top+normY*r.height-stage.top)*host.offsetHeight/stage.height-host.clientTop+host.scrollTop
        };
      },
      render(t){
        const state=sample(t);
        applyPose(state);
        if(cursor)drive(t,state);
        if(opts.motionBlur){
          const {maxBlur=3.2,threshold=900}=opts.motionBlur;
          const radius=maxBlur*clamp((state.speed-Math.max(0,threshold))/Math.max(1,threshold));
          el.style.filter=radius>0?"blur("+radius+"px)":"none";
        }
        return state;
      },
      preflight(times=[0,...track.flatMap(s=>{
        const n=Math.max(1,Math.ceil(s.duration*60));
        return Array.from({length:n+1},(_,i)=>s.at+s.duration*i/n);
      })]){
        const risks=times.filter(t=>sample(t).coverageRisk);
        const conflicts=diagnostics();
        const advisories=track.filter(s=>s.accelerates).map(s=>({code:"grab-reacceleration",at:s.at,fix:"Split this drag."}));
        return {ok:!risks.length&&!conflicts.length,coverageRisk:!!risks.length,risks,conflicts,advisories};
      }
    };
    return api;
  }
  function svg(parent,tag,attrs){
    const el=document.createElementNS("http://www.w3.org/2000/svg",tag);
    for(const [name,value] of Object.entries(attrs)) el.setAttribute(name,value);
    target(parent).append(el);
    return el;
  }
  function box(host,style){
    const el=document.createElement("div");
    Object.assign(el.style,style);target(host).append(el);return el;
  }
  function resolveTargetPoint(elOrSelector,{rx=.5,ry=.5,host}={}){
    const node=target(elOrSelector);
    if(!node)throw Error("Missing cursor target: "+elOrSelector);
    const r=node.getBoundingClientRect();
    let x=r.left+rx*r.width,y=r.top+ry*r.height;
    const parent=target(host);
    if(parent){
      const stage=parent.getBoundingClientRect();
      if(parent===document.body&&getComputedStyle(parent).position==="static"&&getComputedStyle(parent).transform==="none"){
        x+=root.scrollX;y+=root.scrollY;
      }else{
        x=(x-stage.left)*parent.offsetWidth/stage.width-parent.clientLeft+parent.scrollLeft;
        y=(y-stage.top)*parent.offsetHeight/stage.height-parent.clientTop+parent.scrollTop;
      }
    }
    return {x,y};
  }
  /* Phosphor Icons Duotone (MIT License) — https://phosphoricons.com
   * https://github.com/phosphor-icons/core/blob/main/LICENSE
   * Copyright (c) 2023 Phosphor Icons
   *
   * Permission is hereby granted, free of charge, to any person obtaining a copy
   * of this software and associated documentation files (the "Software"), to deal
   * in the Software without restriction, including without limitation the rights
   * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
   * copies of the Software, and to permit persons to whom the Software is
   * furnished to do so, subject to the following conditions:
   *
   * The above copyright notice and this permission notice shall be included in all
   * copies or substantial portions of the Software.
   *
   * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
   * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
   * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
   * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
   * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
   * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
   * SOFTWARE.
   */
  // Original 256-unit silhouettes and outlines, anchored before scaling.
  const phosphorHands={
    pointer:[116,24,
      "M216,116v36a80,80,0,0,1-80,80c-44.18,0-55.81-24-93.32-90a20,20,0,0,1,34.64-20L96,152V44a20,20,0,0,1,40,0v56a20,20,0,0,1,40,0v16a20,20,0,0,1,40,0Z",
      "M196,88a27.86,27.86,0,0,0-13.35,3.39A28,28,0,0,0,144,74.7V44a28,28,0,0,0-56,0v80l-3.82-6.13A28,28,0,0,0,35.73,146l4.67,8.23C74.81,214.89,89.05,240,136,240a88.1,88.1,0,0,0,88-88V116A28,28,0,0,0,196,88Zm12,64a72.08,72.08,0,0,1-72,72c-37.63,0-47.84-18-81.68-77.68l-4.69-8.27,0-.05A12,12,0,0,1,54,121.61a11.88,11.88,0,0,1,6-1.6,12,12,0,0,1,10.41,6,1.76,1.76,0,0,0,.14.23l18.67,30A8,8,0,0,0,104,152V44a12,12,0,0,1,24,0v68a8,8,0,0,0,16,0V100a12,12,0,0,1,24,0v20a8,8,0,0,0,16,0v-4a12,12,0,0,1,24,0Z"],
    "hand-open":[128,128,
      "M208,116v36a80,80,0,0,1-160,0V76a20,20,0,0,1,40,0V44a20,20,0,0,1,40,0V60a20,20,0,0,1,40,0v56a20,20,0,0,1,40,0Z",
      "M188,88a27.75,27.75,0,0,0-12,2.71V60a28,28,0,0,0-41.36-24.6A28,28,0,0,0,80,44v6.71A27.75,27.75,0,0,0,68,48,28,28,0,0,0,40,76v76a88,88,0,0,0,176,0V116A28,28,0,0,0,188,88Zm12,64a72,72,0,0,1-144,0V76a12,12,0,0,1,24,0v44a8,8,0,0,0,16,0V44a12,12,0,0,1,24,0v68a8,8,0,0,0,16,0V60a12,12,0,0,1,24,0v68.67A48.08,48.08,0,0,0,120,176a8,8,0,0,0,16,0,32,32,0,0,1,32-32,8,8,0,0,0,8-8V116a12,12,0,0,1,24,0Z"],
    "hand-grab":[128,136,
      "M208,108v44a80,80,0,0,1-160,0V140a20,20,0,0,1,20-20H88V92a20,20,0,0,1,40,0,20,20,0,0,1,40,0v16a20,20,0,0,1,40,0Z",
      "M188,80a27.79,27.79,0,0,0-13.36,3.4,28,28,0,0,0-46.64-11A28,28,0,0,0,80,92v20H68a28,28,0,0,0-28,28v12a88,88,0,0,0,176,0V108A28,28,0,0,0,188,80Zm12,72a72,72,0,0,1-144,0V140a12,12,0,0,1,12-12H80v24a8,8,0,0,0,16,0V92a12,12,0,0,1,24,0v28a8,8,0,0,0,16,0V92a12,12,0,0,1,24,0v28a8,8,0,0,0,16,0V108a12,12,0,0,1,24,0Z"]
  };

  // What goes around a coloured pointer so it stands out on anything: white, or near black when the colour itself is light.
  function edgeOf(color){
    const g=document.createElement("canvas").getContext("2d");
    const read=base=>{g.fillStyle=base;g.fillStyle=color;return g.fillStyle};
    if(typeof color!=="string"||read("#000000")!==read("#ffffff"))throw Error("光标颜色看不懂："+color+"。写成 #0A66FF 这样");
    g.fillRect(0,0,1,1);const [r,q,b]=g.getImageData(0,0,1,1).data;
    return r*.299+q*.587+b*.114>178?"#0F1215":"#FFFFFF";
  }
  // The rounded pointer and the hand that goes with it: one stroke width, one white edge, one light from the upper left.
  // A 100 by 100 drawing. The arrow's tip and the middle of the fist sit at the element's own 0,0.
  const ROUND={
    arrow:{at:[7,7],body:'<path d="M11 11L87 38Q92 40 87 43L56 55Q53 56 52 59L41 88Q38 93 36 88Z"/>',shine:"M15 17L62 34"},
    // The back of the hand: it reaches into the picture, so the fingers bend away and only a row of knuckles shows.
    hand:{at:[50,48],turn:-10,body:'<path d="M26 30V48M42.4 27V48M58.8 27V48M75.2 30V48"/><path d="M26 44H75.2V57C75.2 64 64 66 58 71V86H43V72C39 70 27 68 21 61Q16.5 56 17 49L26 47Z"/>',gaps:"M34.2 19V35M50.6 19V35M67 19V35M21.2 41Q21 48 24.5 52.5"}
  };
  let rounds=0;
  // A press sends out one thin ring. Half of it is the edge colour, so it is seen on dark and on light alike. k runs 0 to 1, null hides it.
  function roundRing(color,size){
    const el=document.createElement("div");el.dataset.oilSoft="1";el.setAttribute("aria-hidden","true");
    Object.assign(el.style,{position:"absolute",left:0,top:0,width:0,height:0,zIndex:-1,display:"none"});const o=box(el,{position:"absolute",borderRadius:"50%",boxSizing:"border-box"}),edge=edgeOf(color);
    return {el,show(k,x=0,y=0){el.style.display=k==null||k<0||k>=1?"none":"";if(el.style.display)return;const r=size*(.15+.42*(1-(1-k)**2.4)),w=size*(.034-.02*k);
      el.style.transform="translate("+x.toFixed(2)+"px,"+y.toFixed(2)+"px)";Object.assign(o.style,{left:-r+"px",top:-r+"px",width:2*r+"px",height:2*r+"px",border:w.toFixed(2)+"px solid "+color,boxShadow:"0 0 0 "+(w*.8).toFixed(2)+"px "+edge,opacity:(.75*(1-k)**.8).toFixed(3)})}};
  }
  function roundArt(kind,color,size){
    if(kind==="hand")size*=1.12;const art=ROUND[kind],g="oil-round-"+ ++rounds,edge=edgeOf(color),c=document.createElement("canvas").getContext("2d");c.fillStyle=color;c.fillRect(0,0,1,1);
    const v=[...c.getImageData(0,0,1,1).data].slice(0,3),mix=(b,k)=>"rgb("+v.map(a=>Math.round(a+(b-a)*k)).join()+")",line=(paint,w)=>'<g fill="'+paint+'" stroke="'+paint+'" stroke-width="'+w+'" stroke-linejoin="round" stroke-linecap="round">'+art.body+"</g>";
    const el=document.createElement("div");Object.assign(el.style,{position:"absolute",left:0,top:0,width:0,height:0,transformOrigin:"0 0"});
    el.innerHTML='<svg data-art-mode="'+(kind==="hand"?"hand-grab":"arrow")+'" width="'+size+'" height="'+size+'" viewBox="'+-art.at[0]+' '+-art.at[1]+' 100 100" style="position:absolute;overflow:visible;left:'+-size*art.at[0]/100+"px;top:"+-size*art.at[1]/100+'px;filter:drop-shadow(0 '+size*.07+"px "+size*.085+'px rgba(20,30,60,.22))"><defs><linearGradient id="'+g+'" gradientUnits="userSpaceOnUse" x1="4" y1="4" x2="70" y2="97"'+(art.turn?' gradientTransform="rotate('+-art.turn+' 50 50)"':"")+'><stop offset="0" stop-color="'+mix(255,.38)+'"/><stop offset=".55" stop-color="'+mix(0,0)+'"/><stop offset="1" stop-color="'+mix(0,.14)+'"/></linearGradient></defs><g transform="translate('+-art.at[0]+' '+-art.at[1]+')'+(art.turn?' rotate('+art.turn+' 50 50)':"")+'">'+
      line(edge,32)+line("url(#"+g+")",14)+(art.gaps?'<path d="'+art.gaps+'" fill="none" stroke="'+edge+'" stroke-width="5.4" stroke-linecap="round"/>':"")+(art.shine?'<path d="'+art.shine+'" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width="6" stroke-linecap="round"/>':"")+"</g></svg>";
    return el;
  }
  function createOSCursor(host,opts={}){
    return createFigmaCursor(host,{variant:"macos",...opts,motionPhysics:true});
  }
  function createFigmaCursor(host,opts={}){
    const {fill=opts.color??"#2563EB",stroke="#FFFFFF",strokeWidth=2.2,size=46,tag="",variant=tag?"figma":"tailed"}=opts;
    const el=box(host,{position:"absolute",left:0,top:0,width:0,height:0,pointerEvents:"none",zIndex:String(opts.zIndex??99)});
    Object.assign(el.dataset,{oilCursor:"1",cursorVariant:variant});
    const dot=variant==="ipados-dot",pixel=variant==="classic-mac"||variant==="win95",mac=variant==="macos";
    // One colour for the arrow, the hands and the click ring. The pixel systems keep their own.
    const paintOver=(mac||variant==="piko")&&opts.color!=null?opts.color:null,edge=paintOver&&edgeOf(paintOver);
    const piko=variant==="piko",unit=dot?(opts.diameter??opts.size??34)/24:pixel?size/16:piko?size/84:size/28;
    // The diagonal pen ends at the midpoint (20.2,-20.2) of its cap.
    // Scale along its axis, not the sides of the SVG bounding box.
    const toolScale={text:size/28,pen:size*1.28/Math.hypot(20.2,20.2),crosshair:size*(36/46)/22};
    // An integer layout origin avoids independent subpixel rounding of the
    // two SVG boxes. Size, press and morph all scale around the same hotspot.
    const icon=svg(el,"svg",{width:48,height:48,viewBox:"-17 -17 48 48"});
    Object.assign(icon.style,{position:"absolute",left:"-17px",top:"-17px",transformOrigin:"17px 17px",overflow:"visible",filter:"drop-shadow(0 2px 3px #0003)"});
    // All paths use their own interaction point as the origin.
    if(!dot&&!pixel&&!mac&&!["tailed","figma","piko"].includes(variant))throw Error("Invalid cursor variant");
    const paths={
      crosshair:"M0 0 H-11 M0 0 H11 M0 0 V-11 M0 0 V11",
      pen:"M0 0 L3.4 -9.4 L15.8 -21.8 Q17.2 -23.2 18.6 -21.8 L21.8 -18.6 Q23.2 -17.2 21.8 -15.8 L9.4 -3.4 Z",
      text:"M0 -10 V10 M-4 -12 Q0 -12 0 -10 Q0 -12 4 -12 M-4 12 Q0 12 0 10 Q0 12 4 12",
      arrow:mac||variant==="tailed"?"M0 0 V22.2 L5.24 16.96 L8.04 23.73 L11.09 22.47 L8.41 16 H16 Z":"M0 0 V22.8 L7.5 15.6 H15.6 Z",
      "hand-open":"M-7 9 L-13 1 C-15 -2 -12 -4 -10 -2 Q-7.8 -.2 -7 1 L-9 -9 C-9.5 -12 -5.5 -13 -5 -10 L-3 -3 L-3 -13 C-3 -16 1 -16 1 -13 L1.5 -4 L3 -11 C3.5 -14 7.5 -13 7 -10 L6 -2 L9 -7 C11 -10 14 -8 13 -5 L10 5 Q9 9 6 11 L6 12 Q6 13 5 13 Q0 14 -5 13 Q-6 13 -6 12 Z",
      "hand-grab":"M-7 11 V9 Q-10 6 -12 1 C-14 -3 -11 -5 -9 -3 L-7 -1 V-7 C-7 -10.5 -3 -11 -2 -8 C-2 -12 3 -12 3 -8 C4 -11 8 -10 8 -6 C10 -8 13 -6 12 -2 L11 4 Q10 7 7 9 V11 Q0 12.5 -7 11 Z",
      "ew-resize":"M-10.5 0 L-5.2 -4 V-1.15 H5.2 V-4 L10.5 0 L5.2 4 V1.15 H-5.2 V4 Z",
      pointer:"M0 0 Q2.3 0 2.3 2.5 V10 C3 7 7 8 7 11 C8 9 11 10 11 13 C13 11 16 13 15 17 L13 25 Q6 27 0 25 L-7 16 C-9 13 -6 11 -4 13 L-2.3 15 V2.5 Q-2.3 0 0 0 Z"
    };
    if(piko){
      paths.arrow=pointer;paths["hand-grab"]=fist;paths.grab=fist;
      icon.style.filter="drop-shadow(0 4px 4px rgba(16,24,36,.22))";
    }
    if(pixel){
      icon.setAttribute("shape-rendering","crispEdges");
      icon.style.filter="none";
      paths.arrow="M0 0 V15 H1 V14 H2 V13 H3 V12 H4 V11 H5 V13 H6 V15 H7 V17 H10 V15 H9 V13 H8 V11 H12 V10 H11 V9 H10 V8 H9 V7 H8 V6 H7 V5 H6 V4 H5 V3 H4 V2 H3 V1 H2 V0 Z";
      paths["hand-open"]="M-4 7 V5 H-5 V3 H-6 V1 H-7 V-2 H-5 V-1 H-4 V-6 H-2 V-2 H-1 V-8 H1 V-2 H2 V-6 H4 V-1 H5 V-4 H7 V3 H6 V5 H5 V7 Z";
      paths["hand-grab"]="M-4 6 V4 H-5 V2 H-6 V-2 H-4 V-4 H-2 V-1 H-1 V-5 H1 V-1 H2 V-4 H4 V-1 H5 V-3 H7 V3 H5 V6 Z";
    }
    if(dot){
      icon.setAttribute("width",24);icon.setAttribute("height",24);icon.setAttribute("viewBox","-12 -12 24 24");
      Object.assign(icon.style,{left:"-12px",top:"-12px",transformOrigin:"12px 12px",filter:"none"});
      svg(icon,"circle",{r:11.25,stroke:"rgba(255,255,255,0.68)","stroke-width":1.5});
    }else svg(icon,"path",{fill,stroke,"stroke-width":strokeWidth,"stroke-linejoin":pixel?"miter":"round"});
    const folds={
      "hand-open":"M-3 -3 L-2.6 -.8 M1.5 -4 L1.5 -1 M6 -2 L5.5 .6",
      "hand-grab":"M-2 -8 V-3.5 Q-2 -2 -3 -2 M3 -8 V-3 Q3 -2 2 -1.6 M8 -6 L7.5 -2 Q7.4 -1 6.5 -.5",
      pointer:"M2.3 10 V14 M7 11 V15 M11 13 V16"
    };
    svg(icon,"path",{fill:"none",stroke:"#0F172A","stroke-width":1.45,"stroke-linecap":"round"});
    const ring=box(el,{position:"absolute",width:"40px",height:"40px",left:"-20px",top:"-20px",boxSizing:"border-box",border:"1px solid "+fill,boxShadow:"0 0 6px #569aff66",borderRadius:"50%"});
    const badge=box(el,{position:"absolute",left:"16px",top:"20px",whiteSpace:"nowrap",borderRadius:"999px",border:"1.5px solid "+stroke,padding:"4px 10px",font:"600 14px/1.25 system-ui",backgroundColor:fill,color:opts.tagColor??stroke,boxShadow:"0 2px 6px #0002"});
    badge.dataset.oilCursorTag="1";
    const maxTilt=dot?0:pixel?1.5:mac?2:piko?4.5:5;
    const tiltLimit=clamp(opts.maxTiltDeg??maxTilt,0,maxTilt);
    let motionSource=()=>[];
    let burst;
    if(piko){
      burst=svg(el,"svg",{width:100,height:100,viewBox:"-50 -50 100 100"});
      Object.assign(burst.style,{position:"absolute",left:"-50px",top:"-50px",overflow:"visible"});
      el.prepend(burst);
      svg(burst,"circle",{fill:"none",stroke:"#090a0c"});
      for(let i=0;i<6;i++)svg(burst,"line",{stroke:paintOver??opts.accent??"#00C4FF",transform:"rotate("+i*60+")"});
      ring.hidden=true;
    }
    const outgoing=icon.cloneNode(true);
    let sink=0,pressScale=1,gripScale=1,progress=1,rotation=0,blending=false;
    const layerTransform=(layer,visibility)=>{
      const loss=1-visibility,amount=1-(blending ? .16 : .18)*loss;
      if(layer.dataset.tool){
        const turn=blending&&layer.dataset.tool==="pen"&&loss?"rotate("+10*loss+"deg) ":"";
        return turn+"scale("+(pressScale*amount)+")";
      }
      if(layer.dataset.artMode==="pointer"&&!dot)return "translate3d(0,"+sink+"px,0) scale("+(size/28*.84*pressScale*amount)+")";
      const artScale=piko&&layer.firstChild.getAttribute("stroke-width")!=="7"?3:1;
      const pivotX=size*.16,pivotY=size*.44;
      const turn=rotation&&piko&&!opts.motionPhysics?"rotate("+rotation+"deg) ":
        rotation&&layer.dataset.artMode==="arrow"?
        "translate("+pivotX+"px,"+pivotY+"px) rotate("+rotation+"deg) translate("+(-pivotX)+"px,"+(-pivotY)+"px) ":"";
      const grip=!dot&&layer.dataset.artMode==="hand-grab"?gripScale:1;
      return turn+"scale("+(unit*artScale*pressScale*amount*grip)+")";
    };
    const savedArt=new WeakMap();
    // Posture lives on its own wrapper around the hot spot. A page that never asks for one keeps the original DOM.
    let bodyEl=null,route=null;
    function setBody(p){
      if(!p&&!bodyEl)return;
      if(!bodyEl){bodyEl=box(el,{position:"absolute",left:0,top:0,width:0,height:0,transformOrigin:"0 0"});el.insertBefore(bodyEl,icon);bodyEl.append(icon);if(outgoing.parentNode)icon.after(outgoing)}
      bodyEl.style.transform=root.OilKit.acting.matrix(p);
    }
    // Act on top of the last route given to follow. at(q,base) may take over while something is held.
    function perform(t,at){
      if(!route)return null;
      const base=q=>{const p=route.at(q);return [p.x,p.y]},A=root.OilKit.acting;
      return A.pose(at?q=>at(q,base):base,route.beats,t,{play:route.play,unit:size/58,flex:["text","pen","crosshair","hand-grab"].includes(requestedMode)?{lean:0,stretch:0}:opts.flex??A.flexOf(variant)});
    }
    let currentPenColor=opts.penColor??"#DC2626";
    function paint(icon,mode){
      if(!Object.hasOwn(paths,mode)) throw Error("Invalid cursor mode");
      icon.dataset.artMode=mode;
      if(pixel){
        icon.setAttribute("shape-rendering",mode==="pointer"?"geometricPrecision":"crispEdges");
        icon.style.filter=mode==="pointer"?"drop-shadow(0 2px 3px #0003)":"none";
      }
      const tool=Object.hasOwn(toolScale,mode);
      if(tool){
        // Keep the OS art intact during a tool switch, including the iPadOS circle.
        if(!icon.dataset.tool){
          savedArt.set(icon,[...icon.children]);
          icon.replaceChildren();
          svg(icon,"path",{stroke:"#FFFFFF","stroke-linejoin":"round","stroke-linecap":"round"});
          svg(icon,"path",{fill:"none","stroke-linecap":"round"});
        }
        icon.dataset.tool=mode;
        const ink=icon.lastElementChild,outline=ink.previousElementSibling;
        const pen=mode==="pen";
        outline.setAttribute("d",paths[mode]);
        outline.setAttribute("fill",pen?currentPenColor:"none");
        outline.setAttribute("stroke-width",pen?2.2:mode==="text"?5.2:3.6);
        // Keep the geometry transform inside the SVG. Scaling its CSS box
        // would enlarge the 2.2px pen outline along with the artwork.
        for(const part of [outline,ink]){
          part.setAttribute("transform","scale("+toolScale[mode]+")");
          part.setAttribute("vector-effect","non-scaling-stroke");
        }
        ink.setAttribute("d",pen?"M3.8 -9 L9 -3.8 M14.4 -20 L20 -14.4":paths[mode]);
        ink.setAttribute("stroke",pen?"#FFFFFF":paintOver??(mode==="text"?"#101114":"#0F172A"));
        if(paintOver)outline.setAttribute("stroke",pen?"#FFFFFF":edge);
        ink.setAttribute("stroke-width",pen?1.25:mode==="text"?2.3:1.65);
        return;
      }
      if(icon.dataset.tool){
        delete icon.dataset.tool;
        icon.replaceChildren(...savedArt.get(icon));
        savedArt.delete(icon);
      }
      const [shape,creases]=icon.children;
      if(dot)return;
      const art=(mode==="pointer"||!pixel&&!piko)&&phosphorHands[mode];
      if(art){
        const [x,y,base,outline]=art;
        shape.removeAttribute("vector-effect");
        shape.setAttribute("stroke-width",strokeWidth);
        for(const part of [shape,creases]){
          part.setAttribute("d",part===shape?base:outline);
          part.setAttribute("transform","scale(0.109375) translate("+(-x)+" "+(-y)+")");
          part.setAttribute("fill",part===shape?paintOver??"#FFFFFF":edge??"#0F172A");
          part.setAttribute("stroke","none");
        }
        return;
      }
      shape.removeAttribute("transform");
      creases.removeAttribute("transform");
      creases.setAttribute("fill","none");
      creases.setAttribute("stroke","#0F172A");
      shape.setAttribute("d",paths[mode]);
      if(pixel||mac&&mode==="arrow"){
        const inverse=variant==="win95";
        shape.setAttribute("fill",inverse?"#fff":paintOver??"#000");
        shape.setAttribute("stroke",inverse?"#000":edge??"#fff");
        shape.setAttribute("stroke-width",pixel?1:1.5);
        if(mac)shape.setAttribute("vector-effect","non-scaling-stroke");
        creases.setAttribute("d","");
        return;
      }
      shape.removeAttribute("vector-effect");
      if(piko&&(mode==="arrow"||paths[mode]===fist)){
        shape.setAttribute("fill",paintOver??(mode==="arrow"?"#070809":"white"));
        shape.setAttribute("stroke",edge??(mode==="arrow"?"white":"#070809"));
        shape.setAttribute("stroke-width",7);creases.setAttribute("d","");
        return;
      }
      const hand=Object.hasOwn(folds,mode);
      shape.setAttribute("fill",paintOver??(hand?"#FFFFFF":mode==="arrow"?fill:"#0F172A"));
      shape.setAttribute("stroke",edge??(hand?"#0F172A":mode==="arrow"?stroke:"#FFFFFF"));
      shape.setAttribute("stroke-width",hand?1.8:strokeWidth);
      creases.setAttribute("d",folds[mode]??"");
    }
    function scaleIcons(){
      icon.style.transform=layerTransform(icon,progress);
      if(outgoing.parentNode)outgoing.style.transform=layerTransform(outgoing,1-progress);
    }
    // Pass the camera sample directly as the second argument for seek-safe playback.
    const canonical=m=>m==="ibeam"||m==="i-beam"?"text":m==="hand-pointing"?"pointer":m;
    let requestedMode,modeOptions,position,toolBase;
    function setPenColor(color,{temporary=false}={}){
      if(typeof color!=="string"||!color.trim())return;
      if(!temporary)currentPenColor=color;
      // The nib and barrel share one filled silhouette, including during fade-out.
      for(const layer of [icon,outgoing]){
        if(layer.dataset.tool==="pen")layer.firstElementChild.setAttribute("fill",color);
      }
    }
    function setMode(mode,options={}){
      if(toolBase)releaseTool();
      modeOptions=options;
      gripScale=options.gripScale??1;
      if(options.penColor)currentPenColor=options.penColor;
      requestedMode=canonical(mode);
      if(requestedMode==="text"){rotation=0;el.dataset.tiltDeg="0"}
      displayMode(requestedMode,options);
    }
    function setModeBlend(fromMode,toMode,u=1){
      setMode(toMode,{prevMode:fromMode,blendU:u});
    }
    function displayMode(mode,{prevCursorMode,prevMode=prevCursorMode,cursorMorph,morphProgress=cursorMorph,morph=morphProgress??1,blendU}={}){
      const from=canonical(prevMode)??(mode==="hand-open"?"arrow":"hand-open");
      blending=blendU!=null;
      progress=from===mode?1:blending?ease01(blendU):clamp(morph);
      paint(icon,mode);
      el.dataset.cursorMode=el.dataset.mode=mode;
      icon.style.opacity=String(progress);
      if(progress<1){
        paint(outgoing,from);
        outgoing.style.opacity=String(1-progress);
        if(!outgoing.parentNode)icon.after(outgoing);
      }else outgoing.remove();
      scaleIcons();
    }
    let hover,hoverRect,baseScale=1;
    function setTargetHover(rect){
      hoverRect=rect;
      if(!rect){hover?.remove();return}
      hover??=box(el,{position:"absolute",boxSizing:"border-box",border:"1.5px solid #64748b60",background:"#64748b1a",borderRadius:"14px"});
      if(!hover.parentNode)el.prepend(hover);
      const {width,height}=rect;
      // DOMRects are viewport coordinates. Plain {x,y,width,height} uses host coordinates.
      let x=rect.x??rect.left,y=rect.y??rect.top,sx=1,sy=1;
      const parent=el.offsetParent;
      if(rect.left!=null&&parent){
        const origin=el.getBoundingClientRect(),stage=parent.getBoundingClientRect();
        sx=parent.offsetWidth/stage.width;sy=parent.offsetHeight/stage.height;
        x=(x-origin.left)*sx;y=(y-origin.top)*sy;
      }else{x-=Number(el.dataset.cursorX);y-=Number(el.dataset.cursorY)}
      Object.assign(hover.style,{width:width*sx+"px",height:height*sy+"px",left:x+"px",top:y+"px"});
    }
    function setPressed(p){
      p=clamp(p);
      if(p>0&&opts.motionPhysics){rotation=0;el.dataset.tiltDeg="0"}
      if(dot){
        p=ease01(p);
        for(const layer of [icon,outgoing])(savedArt.get(layer)?.[0]??layer.firstChild).setAttribute("fill","rgba(100,116,139,"+(.42+.17*p)+")");
      }
      sink=opts.motionPhysics&&!dot&&el.dataset.mode==="pointer"?2*p:0;
      pressScale=baseScale*(1-(dot ? .16 : piko&&el.dataset.mode!=="pointer" ? .18 : .12)*p);
      scaleIcons();
    }
    function burstInk(node){
      if(opts.burstTheme&&opts.burstTheme!=="auto")return opts.burstTheme;
      for(;node;node=node.parentElement){
        const [r,g,b,a=1]=getComputedStyle(node).backgroundColor.match(/[\d.]+/g)?.map(Number)??[];
        if(a>=.75&&b!=null)return (.2126*r+.7152*g+.0722*b)/255<.35?"light":"dark";
      }
      return "dark";
    }
    function setPosition(x,y,options={}){
      if(toolBase)releaseTool();
      position=[x,y,options];
      const {clickProgress=0,tagText=tag,opacity=1,scale=1,vx=0,vy=0,press,clickAge,clickPoint,clickTarget,flightPhase=0,flightDistance=0,clickable=opts.clickable,hoverClickable=opts.hoverClickable,tagOffset}=options;
      const u=clamp(clickProgress);
      const pointing=modeOptions?.blendU==null&&opts.motionPhysics&&opts.pointerOnClick!==false&&!dot&&!["pen","crosshair","text","pointer"].includes(requestedMode);
      const held=clickable||hoverClickable;
      if(pointing&&(held||u>0&&u<1)){
        displayMode("pointer",{prevMode:requestedMode,morph:1});
      }else if(el.dataset.mode!==requestedMode)displayMode(requestedMode,modeOptions);
      el.style.transform="translate3d("+x+"px,"+y+"px,0)";
      el.style.opacity=String(clamp(opacity));
      el.dataset.cursorX=x;el.dataset.cursorY=y;
      if(hoverRect)setTargetHover(hoverRect);
      baseScale=scale;
      if((clickAge>=0&&clickAge<=.3)||u>0&&u<1){
        const r=el.getBoundingClientRect();
        el.dataset.burstTheme=burstInk(target(clickTarget)??document.elementFromPoint(r.left+(clickPoint?.x??x)-x,r.top+(clickPoint?.y??y)-y));
      }else delete el.dataset.burstTheme;
      const light=el.dataset.burstTheme==="light";
      if(paintOver)Object.assign(ring.style,{borderWidth:"2px",boxShadow:"0 0 0 1px "+edge+",inset 0 0 0 1px "+edge});
      ring.style.borderColor=paintOver??(light?"#fff":mac||pixel?"#070809":fill);
      const moving=flightDistance>220&&flightPhase>0&&flightPhase<1&&el.dataset.mode==="arrow"&&!(press>0||clickAge>=0&&clickAge<.13);
      const weight=moving?smooth(clamp(Math.min(flightPhase,1-flightPhase)*5)):0;
      rotation=piko&&!opts.motionPhysics?pikoAngle(vx,vy,+(paths[el.dataset.mode]===fist)):
        weight?tiltLimit*smooth(clamp((flightDistance-220)/120))*weight*Math.tanh((vx+.32*vy)/820):0;
      if(weight&&opts.flightScale!=null)baseScale*=mix(1,clamp(opts.flightScale,.94,1),weight);
      el.dataset.tiltDeg=rotation;
      if(piko){
        burst.firstChild.setAttribute("stroke",paintOver??(light?"#fff":"#090a0c"));
        const age=clickAge??(u>0?u*.30:Infinity),a=clamp(age/.30),r=28*Math.sqrt(a);
        burst.style.opacity=String(age<0?0:(paintOver ? .8 : opts.motionPhysics ? .24 : 1)*(1-a));
        burst.style.transform=clickPoint?"translate("+(clickPoint.x-x)+"px,"+(clickPoint.y-y)+"px)":"none";
        burst.firstChild.setAttribute("r",(light?16:6)+r);
        burst.firstChild.setAttribute("stroke-width",2.8*(1-a)+.7);
        for(const ray of burst.querySelectorAll("line")){
          const inner=(light?20:10)+r;
          ray.setAttribute("x1",inner);ray.setAttribute("x2",inner+10*(1-a));
          ray.setAttribute("stroke-width",2*(1-a)+1);
        }
      }
      const tap=u<.16?smooth(u/.16):1-smooth(clamp((u-.16)/.45));
      setPressed(opts.motionPhysics&&el.dataset.mode==="pointer"&&(u>0||clickAge===0)?tap:press??Math.sin(Math.PI*u));
      const shift=clickPoint?"translate("+(clickPoint.x-x)+"px,"+(clickPoint.y-y)+"px) ":"";
      ring.style.transform=shift+"scale("+((light ? .8 : .35)+u)+")";
      ring.style.opacity=String((paintOver ? .8 : opts.motionPhysics ? .24 : 1)*(clickAge!=null?(1-u)**2:4*u*(1-u)**2));
      const config=typeof tagText==="object"?tagText:null;
      const label=config?config.label:tagText;
      badge.hidden=!label;badge.textContent=label||"";
      badge.style.backgroundColor=config?.color??fill;
      badge.style.color=config?.textColor??opts.tagColor??stroke;
      badge.style.transform="translate3d("+(tagOffset?.x??0)+"px,"+(tagOffset?.y??0)+"px,0)";
      badge.style.rotate="0deg";
    }
    function followFlight(points,t,options={}){
      const width=options.viewportWidth??opts.viewportWidth??el.parentElement.clientWidth;
      const height=options.viewportHeight??opts.viewportHeight??el.parentElement.clientHeight;
      const outside=p=>p.x<0||p.y<0||p.x>width||p.y>height;
      const auto=(options.autoSmooth??opts.autoSmooth)===true;
      const limit=auto?(options.maxPeakSpeed??opts.maxPeakSpeed??2600):2600;
      if(!(Number.isFinite(limit)&&limit>0))throw Error("Invalid maxPeakSpeed");
      const stops=[],conflicts=[],unverified=[],segments=[];
      const dwell=p=>Math.max(p.click ? .13 : 0,p.hold??0,p.pressDur??0,typeof p.click==="number"?p.click:0);
      const lockEnd=p=>Math.max(p.t+dwell(p),p.lockUntil??p.t);
      const spans=auto?(options.takeovers??opts.takeovers??el.__oilCamera?.exportGrabSpans?.()??[]):[];
      const host=el.parentElement,rect=auto&&host.getBoundingClientRect?.();
      const scaleX=rect?.width/host.offsetWidth||1,scaleY=rect?.height/host.offsetHeight||1;
      const projection=Math.max(scaleX,scaleY);
      let previousLock=-Infinity;
      for(const [index,item] of points.entries()){
        const a=stops.at(-1),timed=auto&&typeof item.targetAt==="function";
        const dynamic=!timed&&(item.target!=null||item.el!=null);
        const mode=item.state??item.mode??a?.mode??opts.state??opts.mode??"arrow";
        const precise=[mode,a?.mode].some(m=>["text","crosshair","hand-grab","pen"].includes(canonical(m)));
        const via=a?.via===true||item.via===true;
        const normal=!precise&&!via&&!item.cut&&!a?.drag&&!item.drag&&!item.press&&!item.release;
        const ease=item.ease??a?.ease??options.ease??opts.ease;
        const curve=normal&&(ease==null||ease==="human")?human:resolveCurve(ease,quintic);
        // Live anchors can start late too, but their motion cannot be bounded.
        const late=normal&&[human,quintic,smooth].includes(curve);
        const ordinary=late&&!dynamic&&!a?.dynamic;
        const preStop=item.preStop??0;
        if(!Number.isFinite(preStop)||preStop<0)throw Error("Invalid cursor lock");
        const pre=via||item.cut?0:preStop;
        if(item.departAt!=null&&!Number.isFinite(item.departAt))throw Error("Invalid cursor departure");
        if(item.dur!=null&&(!Number.isFinite(item.dur)||item.dur<0))throw Error("Invalid cursor duration");
        let time=item.t??a?.t??0;
        let pos=timed?item.targetAt(time):item.target!=null?resolveTargetPoint(item.target,{rx:item.rx,ry:item.ry,host:el.offsetParent}):
          item.el!=null?(item.camera??opts.camera).projectEl(item.el,item.normX,item.normY):item;
        const implicit=!!a&&item.t==null;
        const next=implicit&&points.slice(index+1).find(q=>q.t!=null);
        const latest=next?Math.max(a.t,next.t-dwell(item)):Infinity;
        if(a)previousLock=Math.max(previousLock,lockEnd(a));
        let L=a?Math.max(a.t,previousLock):time;
        if(auto&&a)L=Math.max(L,options.releaseAt??opts.releaseAt??-Infinity,a.releaseAt??-Infinity);
        let intent,distance,bias,needed,T;
        // Move implicit arrivals forward only. Re-evaluate the landing target
        // and every newly covered takeover, including at the fixed boundary.
        for(let pass=0;;pass++){
          if(![pos.x,pos.y,time].every(Number.isFinite)||a&&time<a.t)throw Error("Invalid cursor waypoint");
          intent=item.intent??options.intent??opts.intent??(outside(pos)?"retire":a&&outside(a)?"enter":"move");
          if(!Object.hasOwn(cadence,intent))throw Error("Invalid cursor intent");
          distance=a?Math.hypot(pos.x-a.x,pos.y-a.y):0;
          bias=precise||distance<=110?0:item.arcBias??options.arcBias??opts.arcBias??(late ? .028 : .09);
          const budget=late?distance*arcBound(bias)*projection*(curve===smooth?1.5:1.875)/limit:0;
          needed=ordinary?budget:0;
          T=late?Math.max(intentDuration(intent,distance),budget):cadence[intent];
          if(auto&&a)for(const span of spans)if(span.start<=time&&span.end>a.t)L=Math.max(L,span.end);
          if(!Number.isFinite(L))throw Error("Invalid cursor lock");
          if(!implicit)break;
          const departure=late?Math.max(L,item.departAt??L):L;
          const duration=Math.max(item.dur??T,auto?needed:0);
          const arrival=Math.min(latest,departure+duration+pre);
          if(arrival<=time+1e-9)break;
          if(pass===12){
            unverified.push({index,reason:"implicit arrival did not converge"});
            break;
          }
          time=arrival;
          if(timed)pos=item.targetAt(time);
        }
        const end=a?time-pre:time;
        let start=time;
        if(a){
          const spanGap=item.spanGap??options.spanGap??opts.spanGap??false;
          const preferred=late?(item.departAt??(item.dur!=null?end-item.dur:spanGap?L:end-T)):L;
          start=item.cut?time:Math.max(L,auto&&ordinary?Math.min(preferred,end-needed):preferred);
          if(auto){
            if(!ordinary)unverified.push({index,reason:"dynamic target, takeover or custom path"});
            if(!item.cut&&distance>0&&(end<=L||ordinary&&end-L<needed-1e-9)){
              const missingMs=Math.ceil((L+needed-end)*1000-1e-7);
              conflicts.push({index,at:time,hard:end<=L,missingMs,earliest:L+needed+pre,L,R:end});
            }
            const peakSpeed=ordinary&&distance>0&&end>start?limit*needed/(end-start):null;
            segments.push({index,L,R:end,start,needed,peakSpeed});
          }
        }
        stops.push({...item,x:pos.x,y:pos.y,t:time,mode,intent,start,end,dynamic,tag:item.tag??a?.tag??tag,tangent:null,run:null,bias,curve});
      }
      const schedule=auto?{segments,conflicts,unverified,maxPeakSpeed:limit,
        stops:stops.map(p=>({x:p.x,y:p.y,t:p.t,click:p.click,lockUntil:lockEnd(p)}))}:null;
      el.__oilSchedule=schedule;
      if(stops.some(p=>p.via===true))connectFlights(stops);
      const sec=options.autoRetireSec??opts.autoRetireSec??0,last=stops.at(-1);
      function at(time){
        const i=Math.max(0,stops.findLastIndex(s=>s.t<=time)),a=stops[i],b=stops[i+1];
        // An explicit zero duration can land at preStop. An inverted
        // window stays put until the fixed waypoint takes over.
        const q=b&&b.end>b.start?clamp((time-b.start)/(b.end-b.start)):Number(!!b&&b.end===b.start&&time>=b.end);
        const p=b?sampleFlight(a,b,q):{x:a.x,y:a.y};
        const run=b?.run,flightPhase=run?clamp((time-run.start)/(run.end-run.start)):q;
        const flightDistance=run?.distance??(b?Math.hypot(b.x-a.x,b.y-a.y):0);
        const retire=sec>0?ease01((time-lockEnd(last))/sec):0;
        return {x:p.x+32*retire,y:p.y+22*retire,mode:a.mode,tag:a.tag,clickable:a.clickable,hoverClickable:a.hoverClickable,flightDistance,flightPhase,retire};
      }
      motionSource=()=>stops.slice(1).flatMap((b,i)=>{
        const a=stops[i],dur=b.end-b.start;
        const conflict=conflicts.find(c=>c.index===i+1);
        if(conflict?.hard)return [{intent:b.intent,start:b.start,end:b.end,conflict}];
        if(dur<=0||a.x===b.x&&a.y===b.y)return [];
        // The human time law has an exact peak phase. Hermite and custom
        // curves still require sampling and never supply the speed bound.
        const analytic=b.curve===human&&!b.run;
        let best=-1,u=analytic?1/3:.5;
        if(!analytic)for(let j=0;j<=256;j++){
          const q=j/256,lo=clamp(q-.0001),hi=clamp(q+.0001);
          let speed;
          if(b.run){
            const l=sampleFlight(a,b,lo),r=sampleFlight(a,b,hi);
            speed=Math.hypot(r.x-l.x,r.y-l.y)/(hi-lo);
          }else speed=b.curve(hi)-b.curve(lo);
          if(speed>best){best=speed;u=q}
        }
        return [{intent:b.intent,start:b.start,end:b.end,peakVelocitySec:b.start+dur*u,...(auto?{conflict,peakSpeed:segments[i].peakSpeed}:{})}];
      });
      const act=options.act??opts.act,A=root.OilKit?.acting,acts=A&&(act||A.wants(stops));
      if(act!=null&&![true,false,"calm","story"].includes(act))throw Error("act 只有 calm 和 story");
      route=acts&&act!==false?{at,play:act==="story"?"story":"calm",beats:stops.map(s=>{A.check(s);return {t:s.t,until:s.until??(s.click?s.t+.16:lockEnd(s)),mood:s.mood,do:s.do}})}:null;
      const p=at(t),click=stops.findLast(s=>s.t<=t&&s.click),age=click?t-click.t:Infinity;
      const clickProgress=click?clamp(age/(typeof click.click==="number"?click.click:.24)):0;
      const margin=options.safeMarginPx??opts.safeMarginPx??0;
      const opacity=(1-p.retire)*(margin>0?ease01(Math.min(p.x,p.y,width-p.x,height-p.y)/margin):1);
      const velocity=p.flightPhase>0&&p.flightPhase<1?flightVelocity(at,t):{vx:0,vy:0};
      setMode(p.mode,options);
      const body=route&&options.perform!==false?perform(t):null;
      if(body){p.x=body.x;p.y=body.y}
      setBody(body);
      setPosition(p.x,p.y,{...velocity,opacity,flightPhase:p.flightPhase,flightDistance:p.flightDistance,clickable:p.clickable,hoverClickable:p.hoverClickable,clickProgress,
        tagText:p.tag,tagOffset:p.tag?body?{x:body.tag[0],y:body.tag[1]}:badgeOffset(at,t,p):null,
        clickAge:age<.30?age:undefined,clickPoint:age<.30?click:null,clickTarget:click?.target??click?.el,
        press:age<.13&&(dot||opts.pointerOnClick===false||["crosshair","pen"].includes(p.mode))?1-smooth(age/.13):0});
      return {...p,mode:el.dataset.mode,...velocity,opacity,clickProgress,tiltDeg:rotation,...(auto?{schedule,conflicts}:{})};
    }
    function follow(waypoints,t,transition){
      if(typeof waypoints==="number")[waypoints,t]=[t,waypoints];
      if(!waypoints.length) throw Error("Expected cursor waypoints");
      if(opts.motionPhysics)return followFlight(waypoints,t,transition);
      let i=0,mode=opts.mode??"arrow",label=tag,clickProgress=0,click;
      for(let j=0;j<waypoints.length;j++){
        const p=waypoints[j];
        if(p.t>t&&j>0) break;
        i=j;mode=p.mode??mode;label=p.tag??label;
        if(p.click&&p.t<=t){click=p;clickProgress=clamp((t-p.t)/(typeof p.click==="number"?p.click:.24))}
      }
      const point=p=>p.target!=null?resolveTargetPoint(p.target,{rx:p.rx,ry:p.ry,host:el.offsetParent}):p.el!=null?(p.camera??opts.camera).projectEl(p.el,p.normX,p.normY):p;
      const a=waypoints[i],b=waypoints[i+1]??a;
      const start=point(a),end=point(b);
      const q=b.t>a.t?clamp((t-a.t)/(b.t-a.t)):0;
      const curve=resolveCurve(b.ease??a.ease??transition?.ease??opts.ease,
        root.OilKit?.ease?.bezier?.(.62,0,.16,1)??quintic);
      const u=curve(q);
      const dx=end.x-start.x,dy=end.y-start.y;
      const arc=4*u*(1-u)*Math.min(.055,24/(Math.hypot(dx,dy)||1));
      const sec=transition?.autoRetireSec??opts.autoRetireSec??0;
      const retire=sec>0?ease01((t-waypoints.at(-1).t)/sec):0;
      const x=start.x+dx*u-dy*arc+32*retire,y=start.y+dy*u+dx*arc+22*retire;
      const h=.0001;
      let speed=0;
      if(b.t>a.t&&t>=a.t&&t<b.t){
        const slope=q<h?(-3*u+4*curve(q+h)-curve(q+2*h))/(2*h):
          q>1-h?(3*u-4*curve(q-h)+curve(q-2*h))/(2*h):(curve(q+h)-curve(q-h))/(2*h);
        speed=slope/(b.t-a.t);
      }
      const tangent=4*(1-2*u)*Math.min(.055,24/(Math.hypot(dx,dy)||1));
      const vx=(dx-dy*tangent)*speed,vy=(dy+dx*tangent)*speed;
      const margin=transition?.safeMarginPx??opts.safeMarginPx??0;
      const width=transition?.viewportWidth??opts.viewportWidth??el.parentElement?.clientWidth??root.innerWidth;
      const height=transition?.viewportHeight??opts.viewportHeight??el.parentElement?.clientHeight??root.innerHeight;
      const opacity=(1-retire)*(margin>0?ease01(Math.min(x,y,width-x,height-y)/margin):1);
      setMode(mode,transition);
      setPosition(x,y,{clickProgress,tagText:label,vx,vy,opacity,
        clickAge:click?t-click.t:undefined,clickPoint:click&&t-click.t<.30?point(click):undefined,
        clickTarget:click?.target??click?.el,press:click?.target?(1-ease01(clickProgress)):undefined});
      return {x,y,mode,clickProgress,opacity,vx,vy};
    }
    setMode(opts.state??opts.mode??"arrow");setPosition(0,0);
    function bindSelectionEdge(elOrSelector,progress01,{camera=opts.camera,yRatio=.55}={}){
      const u=clamp(progress01);
      let point;
      if(camera)point=camera.projectEl(elOrSelector,u,yRatio);
      else{
        point=resolveTargetPoint(elOrSelector,{rx:u,ry:yRatio,host:el.offsetParent});
      }
      setPosition(point.x,point.y);
      return point;
    }
    function render(state){
      const mode=state.state??state.mode??state.cursorMode??(state.hand?"hand-grab":state.type??opts.state??opts.mode??"arrow");
      if(piko&&state.handMix!=null)setMode("hand-grab",{prevMode:"arrow",morph:state.handMix});
      else setMode(mode,state);
      const click=state.rings?.findLast(r=>r.age>=0&&r.age<.30);
      setPosition(state.x,state.y,click?{...state,clickAge:click.age,clickPoint:{x:click.x??state.x,y:click.y??state.y}}:state);
    }
    // Keep one underlying pose across shared tools. An inactive trace may only
    // release its own overlay, never overwrite another trace or a fresh follow().
    function releaseTool(){
      const base=toolBase;
      toolBase=null;
      setMode(base.mode,base.options);
      setPosition(...base.position);
    }
    function renderTool(owner,state){
      if(!state){
        if(toolBase?.owner===owner)releaseTool();
        return;
      }
      const base=toolBase??{mode:requestedMode,shown:el.dataset.mode,options:modeOptions,position};
      toolBase=null;
      setModeBlend(state.fromMode??base.shown,state.mode,state.u);
      setPosition(state.x,state.y,{clickable:false,hoverClickable:false});
      base.owner=owner;
      toolBase=base;
    }
    // The camera retains its original approach and exit bias, independent of follow.
    return {el,badge,hasTag:!!tag,arcBias:opts.arcBias??.09,setMode,setModeBlend,setPenColor,setPosition,setBody,perform,where:q=>route&&root.OilKit.acting.route(q=>{const p=route.at(q);return [p.x,p.y]},route.beats,size/58).travel(q),setPressed,setTargetHover,follow,bindSelectionEdge,render,renderTool,
      exportSchedule:()=>el.__oilSchedule??null,exportMotionPeaks:()=>motionSource(),setMotionSource(fn){motionSource=fn}};
  }
  function draw(host,d,opts,arrow){
    const color=opts.color??opts.stroke??(arrow?"currentColor":"#FFD65C"),width=opts.strokeWidth??opts.width??(arrow?3:24);
    const group=svg(host,"g",{opacity:opts.opacity??(arrow?1:.55),fill:"none",stroke:color,"stroke-width":width,"stroke-linecap":"round","stroke-linejoin":"round"});
    const path=svg(group,"path",{d}),length=path.getTotalLength();
    path.style.strokeDasharray=length+" "+length;
    const n=opts.headSize??width*3.5;
    const head=arrow&&svg(group,"path",{d:"M"+(-n)+" "+(-n*.6)+" Q"+(-n*.3)+" 0 0 0 L"+(-n)+" "+(n*.6)});
    function setProgress(u){
      u=clamp(u);
      group.style.visibility=u?"visible":"hidden";
      path.style.strokeDashoffset=String(length*(1-u));
      if(head){
        const p=path.getPointAtLength(length*u),q=path.getPointAtLength(Math.max(0,length*u-2));
        head.setAttribute("transform","translate("+p.x+" "+p.y+") rotate("+Math.atan2(p.y-q.y,p.x-q.x)*180/Math.PI+") scale("+Math.min(1,u*length/n)+")");
      }
    }
    setProgress(0);
    return {el:group,path,setProgress,render:setProgress};
  }
  function createStickyNote(host,opts={}){
    const colors={yellow:"#FBF3D5",blue:"#E3EFFB",coral:"#F9E6EA",mint:"#E4F2EA",lilac:"#EFEAF8"};
    const {tone="yellow",rotateDeg=-3,width=220,height=190,x=0,y=0}=opts;
    const el=box(host,{position:"absolute",left:x+"px",top:y+"px",width:width+"px",minHeight:height+"px",boxSizing:"border-box",padding:"22px",whiteSpace:"pre-wrap",overflowWrap:"anywhere",
      color:opts.color??"#292524",font:opts.font??"500 22px/1.38 system-ui",backgroundColor:colors[tone]??tone,backgroundImage:"linear-gradient(174deg,#fff3,transparent 28%,transparent 84%,#0000000a)",borderRadius:"2px 2px 14px 3px / 2px 2px 6px 3px",boxShadow:"0 3px 4px #20170818, -4px 12px 14px -10px #20170855, 9px 16px 12px -13px #20170855"});
    el.dataset.card="1";el.textContent=opts.text??"";
    function setReveal(u){
      u=clamp(u);el.style.opacity=String(clamp(u*4));
      el.style.transform="rotate("+rotateDeg+"deg) scale("+(.72+.28*pop(u))+")";
    }
    setReveal(1);return {el,setReveal};
  }
  (root.OilKit||={}).createPhaseTimeline=createPhaseTimeline;
  root.OilKit.canvas=Object.freeze({edgeOf,roundArt,roundRing,studioTilt,cameraDrift,applyStudioTilt,drawPikoCursor,createPikoCursor,createGrabCamera,createFigmaCursor,createOSCursor,resolveTargetPoint,createStickyNote,
    createHighlighterBrush:(host,d,opts={})=>draw(host,d,opts,false),
    createOrganicConnector:(host,d,opts={})=>draw(host,d,opts,true)});
})(typeof window==="undefined"?globalThis:window);
