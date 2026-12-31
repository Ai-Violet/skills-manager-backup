// How a pointer behaves, apart from what it looks like. Styles own the art and the route.
// This layer reads "where is it at second q" and a few beats, and answers with a posture.
// Everything is a pure function of time: seeking backwards or splitting a render changes nothing.
(function(root){
  const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v)),lerp=(a,b,k)=>a+(b-a)*k,seg=(t,a,d)=>clamp((t-a)/Math.max(1e-6,d));
  const flow=k=>{k=clamp(k);return k*k*k*(k*(6*k-15)+10)},bump=(t,a,d)=>Math.sin(Math.PI*seg(t,a,d)),wob=(s,f,d)=>s<=0?0:Math.exp(-d*s)*Math.sin(f*s);
  const spring=(s,w=20,z=.42)=>{if(s<=0)return 0;const d=w*Math.sqrt(1-z*z);return 1-Math.exp(-z*w*s)*(Math.cos(d*s)+z*w/d*Math.sin(d*s))};
  const MOODS=["unsure","stunned","curious","happy","eager"],DOS=["press","scan","glance","grab"];
  const STEP=.02,kernel=(w,z,n)=>{const d=w*Math.sqrt(1-z*z),k=Array.from({length:n},(_,i)=>Math.exp(-z*w*(i+.5)*STEP)*Math.sin(d*(i+.5)*STEP)),s=k.reduce((a,b)=>a+b);return k.map(v=>v/s)};
  // The body swings a little past and settles. The name tag only trails.
  const BODY=kernel(17,.55,20),TAG=Array.from({length:12},(_,i)=>{const s=(i+.5)*STEP;return s*Math.exp(-30*s)}),TAGSUM=TAG.reduce((a,b)=>a+b);
  const wants=beats=>beats.some(b=>b.mood||b.do);
  function check(b,who=""){
    if(b.mood!=null&&!MOODS.includes(b.mood))throw Error(`${who||"光标"}在 ${b.t} 秒的 mood 写成了 ${b.mood}，可以写 ${MOODS.join("、")}`);
    if(b.do!=null&&!DOS.includes(b.do))throw Error(`${who||"光标"}在 ${b.t} 秒的 do 写成了 ${b.do}，可以写 ${DOS.join("、")}`);
  }

  // A press or a drag pins the tip. Merely staying somewhere leaves room for a feeling.
  const beat=(s,end)=>({t:s.t,until:s.grab||typeof s.to==="function"?end(s):Math.min(end(s),s.t+(s.press||s.click?.16:.04)),mood:s.mood,do:s.do,over:s.over});
  // at(q)->[x,y] is the style's own route. beats: [{t,until,mood,do}] in order, until is when contact ends.
  // play "calm" keeps to a small lean, "story" lets it act. flex is how far this art may bend.
  // travel(q) is where the pointer is really seen, detours included.
  function route(at,beats,u=1){
    const end=b=>b.until??b.t,plans=new Map();
    // When does the route really leave for beat i, and how much idle time may a detour borrow?
    function plan(i){
      if(plans.has(i))return plans.get(i);
      const a=beats[i-1],b=beats[i],L=a?end(a):b.t-1.6,lo=Math.max(L,b.t-1.6),p1=at(b.t),p0=at(lo),far=Math.hypot(p1[0]-p0[0],p1[1]-p0[1]);
      let S=b.t,q;
      if(far>2){for(let n=1;n<=32;n++){const s=lerp(lo,b.t,n/32),p=at(s);if(Math.hypot(p[0]-p0[0],p[1]-p0[1])>Math.max(1,far*.004)){S=lerp(lo,b.t,(n-1)/32);break}}}
      const T=b.t-S,want=far<60*u?0:b.do==="scan"?.42:b.do==="glance"?.46:b.mood==="unsure"?.52:0;
      let extra=a?Math.min(want,Math.max(0,S-L-.04)):0;if(extra<.14)extra=0;
      q={L,S,T,far,p0:at(S),p1,extra,dep:S-extra,kind:extra?b.do==="scan"||b.do==="glance"?b.do:"unsure":""};
      plans.set(i,q);return q;
    }
    // Detours only spend idle time. They start where the route rests and land on the same pixel at the same second.
    function travel(q){
      const n=beats.findLastIndex(b=>b.t<=q),b=beats[n+1];
      if(!b||n>=0&&q<=end(beats[n]))return at(q);
      const p=plan(n+1);if(!p.kind||q<=p.dep)return at(q);
      const D=p.T+p.extra,k=(q-p.dep)/D;let s;
      if(p.kind==="scan"){const over=(b.over??clamp(p.far*.28,50*u,210*u))/p.far;s=k<.6?(1+over)*flow(k/.6):1+over*(1-flow(seg(k,.66,.34)))}
      else if(p.kind==="glance")s=k<.42?.4*flow(k/.42):lerp(.4,1,flow(seg(k,.62,.38)));
      else s=k<.46?.74*flow(k/.46):k<.76?.74-.05*Math.sin(Math.PI*seg(k,.46,.3)):lerp(.74,1,flow(seg(k,.76,.24)));
      const bow=Math.sin(Math.PI*clamp(s))*Math.min(30*u,p.far*.05);
      return [lerp(p.p0[0],p.p1[0],s),lerp(p.p0[1],p.p1[1],s)-bow];
    }
    return {travel,plan,end};
  }
  function pose(at,beats,t,{play="calm",flex={},unit=1,reach=1}={}){
    const {lean=30,stretch=1}=flex,A=play==="story"?1:.4,u=unit,{travel,plan,end}=route(at,beats,u);
    const n=beats.findLastIndex(b=>b.t<=t),a=beats[n],b=beats[n+1],free=!a||t>end(a),here=travel(t);
    const speed=q=>{const p=travel(q-.012),r=travel(q+.012);return [(r[0]-p[0])/.024/u,(r[1]-p[1])/.024/u]};
    let rot=0;for(let i=0;i<BODY.length;i++){const [vx,vy]=speed(t-(i+.5)*STEP);rot+=BODY[i]*Math.tanh((vx+.3*vy)/2600)}
    rot*=lean*A;
    const [vx,vy]=speed(t),v=Math.hypot(vx,vy);let sx=1,sy=1,x=0,y=0;
    const pull=clamp(v/5200)*.3*A*stretch;
    let tx=0,ty=0;for(let i=0;i<TAG.length;i++){const p=travel(t-(i+.5)*STEP);tx+=TAG[i]/TAGSUM*(p[0]-here[0]);ty+=TAG[i]/TAGSUM*(p[1]-here[1])}
    const lag=44*u,m=Math.hypot(tx,ty)||1,hold=lag*Math.tanh(m/lag)*A/m;
    // What it feels once contact is over. It fades as the next trip begins, and never touches a press or a drag.
    const next=b?plan(n+1):null,dep=next?.dep??Infinity,gone=1-flow(seg(t,dep-.03,Math.min(.2,next?(b.t-dep)*.5:.2)));
    const crouch=(k,q)=>{sx+=.13*k*q*stretch;sy-=.17*k*q*stretch};
    if(next&&next.far>60*u)crouch(b.mood==="eager"?1:.75*A,bump(t,dep-.16,.24));
    if(a&&next?.kind!==""&&next&&t>dep){const k=(t-dep)/(next.T+next.extra),turn=lean/30;
      if(next.kind==="glance")rot+=turn*Math.sign(next.p0[0]-next.p1[0]||-1)*34*flow(seg(k,.3,.16))*(1-flow(seg(k,.58,.14)));
      if(next.kind==="unsure")rot+=turn*(9*Math.sin((k-.46)*42)*bump(k,.44,.34)-10*bump(k,.4,.4));
    }
    if(a&&free&&a.mood){const s=t-end(a),turn=lean/30;
      if(a.mood==="stunned"){
        // The tip points up and left, so away from the thing is always to the right.
        const k=spring(s)*gone;rot+=turn*21*k;x+=54*u*reach*k;y-=26*u*reach*k;sy+=.06*k*stretch;rot+=turn*9*gone*Math.sin((s-.36)*15)*bump(s,.36,.75);
      }else if(a.mood==="curious"){const q=bump(s,.08,1.2)*gone;rot+=turn*17*q*Math.sin(s*7.4);x+=16*u*q*Math.sin(s*7.4)}
      else if(a.mood==="happy"){const hop=(bump(s,.16,.26)+.5*bump(s,.44,.2))*gone;y-=58*u*reach*hop;rot-=turn*13*hop;crouch(.8,bump(s,0,.18)*gone);sy+=.07*hop*stretch}
    }
    // It bites when it takes something and springs up when it lets go. The tip stays on the thing.
    for(const g of beats)if(g.do==="grab"){const e=end(g);if(t<g.t-.1)break;if(t>e+.4)continue;crouch(.9*A,bump(t,g.t-.08,.22));if(e-g.t>.3){crouch(.5*A,bump(t,e-.05,.16));sy+=.09*A*stretch*bump(t,e+.09,.24)}}
    if(a?.do==="scan"&&t>=a.t)rot+=lean/30*-11*wob(t-a.t,30,8);
    return {x:here[0]+x,y:here[1]+y,rot,sx,sy,pull,angle:Math.atan2(vy,vx),tag:[tx*hold,ty*hold,clamp(vx/5200,-1,1)*-8*A]};
  }
  // One matrix around the hot spot, so the tip stays on its pixel whatever the body does.
  function matrix(p){
    if(!p)return "";
    const c=Math.cos(p.angle),s=Math.sin(p.angle),k=1+p.pull,l=1-.6*p.pull,a=k*c*c+l*s*s,b=(k-l)*c*s,d=k*s*s+l*c*c,r=p.rot*Math.PI/180,C=Math.cos(r),S=Math.sin(r);
    return "matrix("+[(a*C+b*S)*p.sx,(b*C+d*S)*p.sx,(b*C-a*S)*p.sy,(d*C-b*S)*p.sy,0,0].map(v=>v.toFixed(5)).join(",")+")";
  }

  // ---- Things that feel the touch ----
  // A copy that looks right anywhere: computed looks are written in, so it no longer needs its old surroundings.
  const LOOK="display,position,left,top,right,bottom,width,height,margin,padding,border,borderRadius,boxSizing,background,color,font,letterSpacing,textAlign,whiteSpace,textDecoration,textTransform,opacity,overflow,flex,flexDirection,alignItems,alignContent,justifyContent,gap,gridTemplateColumns,gridTemplateRows,objectFit,objectPosition,transform,transformOrigin,clipPath,filter,fill,stroke,strokeWidth,strokeLinecap,strokeLinejoin,strokeDasharray,strokeDashoffset,verticalAlign,zIndex,backgroundClip,webkitTextFillColor,fontVariantNumeric,fontFeatureSettings".split(",");
  function freeze(el){
    const copy=el.cloneNode(true),a=[el,...el.querySelectorAll("*")],b=[copy,...copy.querySelectorAll("*")];
    // It follows its wrapper: visible only while it travels.
    if(a.some(n=>n.tagName==="VIDEO"))throw Error("里面有视频，拖不动。先换成一张截图");
    a.forEach((n,i)=>{if(n.closest("defs"))return;const c=getComputedStyle(n);for(const k of LOOK)if(c[k])b[i].style[k]=c[k];b[i].style.transition=b[i].style.animation="none";if(n.tagName==="CANVAS")b[i].getContext("2d")?.drawImage(n,0,0);if(!(n instanceof SVGElement))b[i].removeAttribute("id")});
    Object.assign(copy.style,{position:"absolute",left:0,top:0,right:"auto",bottom:"auto",margin:0,width:el.offsetWidth+"px",height:el.offsetHeight+"px",boxSizing:"border-box",transform:"none",translate:"none",rotate:"none",scale:"none",visibility:"inherit"});
    return copy;
  }
  // One more of a frozen copy. A canvas keeps its picture.
  const twin=copy=>{const c=copy.cloneNode(true),from=copy.querySelectorAll("canvas");c.querySelectorAll("canvas").forEach((v,j)=>v.getContext("2d")?.drawImage(from[j],0,0));return c};
  // A size is worth remembering once the fonts are in and its own pictures have arrived.
  const measured=n=>typeof document==="undefined"||document.fonts?.status!=="loading"&&(!n||[...(n.matches("img")?[n]:n.querySelectorAll("img"))].every(i=>i.complete&&i.naturalWidth)),SWAY=40;
  // space says where things are, so every style shares the same four verbs:
  // layer: the element travelling copies are drawn in. box(node,q): its {x,y,w,h} there. hand([x,y],q): that point as the pointer sees it.
  // at(q,by): where the pointer is. say(beat,by): send it somewhere. each(fn): run every frame. u: one design pixel.
  // zoom(q): how much nearer the camera is than usual, so a throw is as quick to the eye up close.
  // outside([x,y],q): is that point out of the picture. Whatever is towed in from there is already on its way.
  // edge: hold things by their edge, where the pointer covers no words.
  // snap: nudges move by whole steps of this size. own(tools): a style's own way to tow, toss or poke, by the same names.
  function verbs(space){
    const {layer,say,each}=space,hand=space.hand??(p=>p),u=()=>typeof space.u==="function"?space.u():space.u??1;
    // Where a thing belongs, not where a nudge has it right now. Otherwise the answer would depend on the frame before.
    const box=(n,q)=>{
      // Layout offsets already ignore transforms. Don't rewrite the inline style:
      // removing and appending properties changes their order in the replay digest.
      if(space.box.layout||!(n.style.translate||n.style.rotate||n.style.scale))return space.box(n,q);
      const was=n.getAttribute("style");
      try{n.style.translate=n.style.rotate=n.style.scale="";return space.box(n,q)}
      finally{n.setAttribute("style",was)}
    };
    const need=(el,name)=>{if(!(el instanceof HTMLElement))throw Error(`${name} 的第一个参数是画面上的一个元素`);return el};
    const weigh=(b,feel)=>feel==="heavy"?1:feel==="soft"||feel==="light"?.1:clamp(Math.sqrt(b.w*b.h)/u()/760-.12,.08,1);
    const pin=n=>{n.dataset.oilSoft="1";n.dataset.clipOk="1";n.dataset.check="crop-ok";n.setAttribute("aria-hidden","true");return n};
    const sheet=(z=space.z??60)=>{const n=pin(document.createElement("div"));Object.assign(n.style,{position:"absolute",left:0,top:0,width:0,height:0,zIndex:z,pointerEvents:"none",visibility:"hidden"});layer.append(n);return n};
    // One ledger per thing, however many verbs touch it. Each writes only its own share of where it stands and
    // whether it shows. What the page itself set is remembered apart, so moving it by hand and by verb adds up.
    const book=n=>{const L=n.__oilBook??={page:"",set:"",share:new Map(),hide:new Map(),was:"",seen:null,trips:[]};if(n.style.translate!==L.set)L.page=n.style.translate;return L};
    const total=L=>{let a=0,b=0;for(const [i,j] of L.share.values()){a+=i;b+=j}return [a,b]};
    const parts=v=>{const out=[];let d=0,s="";for(const c of v+" "){if(c==="(")d++;if(c===")")d--;if(c===" "&&!d){if(s)out.push(s);s=""}else s+=c}return out};
    const place=(n,L)=>{
      const [a,b]=total(L),p=L.page&&L.page!=="none"?parts(L.page):null,add=(v,d)=>!v?`${d.toFixed(2)}px`:/^-?[\d.]+px$/.test(v)?`${(parseFloat(v)+d).toFixed(2)}px`:`calc(${v} + ${d.toFixed(2)}px)`;
      const next=!L.share.size?L.page:p?`${add(p[0],a)} ${add(p[1],b)}`:`${a.toFixed(2)}px ${b.toFixed(2)}px`;
      if(n.style.translate!==next)n.style.translate=next;L.set=n.style.translate};
    const move=(n,key,x,y)=>{const L=book(n);if(x===null){if(!L.share.has(key)){L.set=n.style.translate;return}L.share.delete(key)}else L.share.set(key,[x,y]);place(n,L)};
    // A page that moves a neighbour itself is left alone.
    const nudge=(n,key,x,y)=>{
      const L=book(n),still=Math.abs(x)+Math.abs(y)<=.04;if(L.page&&!L.share.has(key)||still&&!L.share.has(key))return;
      const g=space.snap??.01;if(still)move(n,key,null);else move(n,key,Math.round(x/g)*g,Math.round(y/g)*g)};
    const veil=(n,key,on)=>{const L=book(n),now=n.style.visibility;if(L.seen===null||now!==L.seen)L.was=now;on?L.hide.set(key,1):L.hide.delete(key);const v=L.hide.size?"hidden":L.was;if(now!==v)n.style.visibility=v;L.seen=n.style.visibility};
    // Where it stands at second t: what the page did with it, plus every earlier trip that has ended.
    const stand=(n,t,self)=>{
      const L=book(n);let b;
      // A paper layout reads offsets. Clearing and restoring the element's own
      // motion before every hand sample needlessly invalidates style and layout.
      if(space.box.layout&&!L.page&&getComputedStyle(n).transform==="none")b={...space.box(n,t)};
      else{
        const was=n.getAttribute("style");
        try{n.style.translate=L.page;n.style.rotate=n.style.scale="";
          const m=space.box.layout&&(L.page||getComputedStyle(n).transform!=="none")?new DOMMatrix(getComputedStyle(n).transform):null;
          if(m&&space.box.live){const r=space.box.live(n),w=n.offsetWidth*Math.hypot(m.a,m.b),h=n.offsetHeight*Math.hypot(m.c,m.d);b={x:r.x+(r.w-w)/2,y:r.y+(r.h-h)/2,w,h,turn:Math.atan2(m.b,m.a)}}else b={...space.box(n,t)}}
        finally{was===null?n.removeAttribute("style"):n.setAttribute("style",was)}
      }
      const k=b.w/(n.offsetWidth||1)||1;for(const e of L.trips)if(e!==self&&e.t<(self?.t??t)){const [x,y]=e.by();b.x+=x*k;b.y+=y*k}
      return b};
    // Taken up again before it has quite settled: the earlier trip ends there and then.
    const until=(n,self,rest)=>{for(const e of book(n).trips)if(e!==self&&e.t>self.t)rest=Math.min(rest,Math.max(self.over(),e.t-(e.lead??0)));return rest};
    // What stands nearby is pushed aside, the closest first, and comes back.
    const crowd=(near,home,skip)=>(near===false?[]:near??[...(home?.parentElement?.children??[])]).filter(n=>n instanceof HTMLElement&&n!==home&&n!==skip&&!n.dataset.oilSoft&&!n.dataset.oilCursor&&!/^(SCRIPT|STYLE)$/.test(n.tagName));
    const push=(key,list,c,at,q,power)=>{for(const n of list){
      const s=q-at;let x=0,y=0;
      if(s>0&&s<1.3){const b=box(n,at),dx=b.x+b.w/2-c.x-c.w/2,dy=b.y+b.h/2-c.y-c.h/2,gap=Math.hypot(Math.max(0,Math.abs(dx)-(b.w+c.w)/2),Math.max(0,Math.abs(dy)-(b.h+c.h)/2))/u(),l=Math.hypot(dx,dy)||1,k=power*Math.exp(-gap/170)*wob(s-gap/1500,17,6.5)*32;
        x=dx/l*k;y=dy/l*k}
      nudge(n,key,x,y)}};
    const shows=(n,on)=>{const v=on?"":"hidden";if(n.style.visibility!==v)n.style.visibility=v};

    // Carry something away by its edge. Long things bend behind the hand, blocks sway from the grip, big ones start late and settle slowly.
    // to: [x,y] in the layer, or an element whose place it takes when it lands. from: it comes from there to where it already stands.
    function tow(el,{t=0,dur,to,from,feel,near,by,mood,bite,stay=false}={}){
      need(el,"tow");if(to==null&&from==null)throw Error("tow 要写 to 或 from，是拖去哪，或者从哪拖来");
      if(feel!=null&&!["soft","stiff","light","heavy"].includes(feel))throw Error("feel 可以写 soft、stiff、light、heavy，不写就按大小和长短自己定");
      const into=to instanceof HTMLElement?to:null,key={};let memo,art,rows;
      const trip={t,key,by:()=>{const g=G();return from||into?[0,0]:[(g.B.x-g.A.x)/g.ratio,(g.B.y-g.A.y)/g.ratio]},over:()=>G().land};book(el).trips.push(trip);
      const G=()=>{
        // The page may still be moving it. Remember only what has not changed.
        const h=stand(el,t,trip);if(memo&&Math.abs(memo.h.x-h.x)+Math.abs(memo.h.y-h.y)+Math.abs(memo.h.w-h.w)+Math.abs(memo.h.h-h.h)<.02)return memo;
        rows=undefined;const A=from?{...h,x:from[0],y:from[1]}:h,B=into?box(into,t):to?{...h,x:to[0],y:to[1]}:h,d=Math.hypot(B.x-A.x,B.y-A.y),m=weigh(h,feel),bend=feel==="soft"||feel!=="stiff"&&feel!=="heavy"&&h.w/h.h>3.2;
        const D=dur??clamp(.42+d/u()/2700+.16*m,.5,1.2),lead=B.x>A.x+1?1:0,flying=!!from&&!!space.outside?.([A.x+A.w/2,A.y+A.h/2],t),wait=flying?0:lerp(.1,.18,m),dir=[(B.x-A.x)/(d||1),(B.y-A.y)/(d||1)];
        const k=flying?q=>(flow(lerp(.24,1,seg(q,t,D)))-flow(.24))/(1-flow(.24)):q=>flow(seg(q,t+wait,D-wait)),path=q=>{const e=k(q),tug=flying?0:bump(q,t,wait*2)*Math.min(22*u(),d*.05);return [lerp(A.x,B.x,e)+dir[0]*tug,lerp(A.y,B.y,e)+dir[1]*tug-Math.sin(Math.PI*e)*Math.min(46*u(),d*.06)]};
        const scale=q=>lerp(1,B.w/A.w,bend?0:k(q)),hem=bite??(space.edge&&bend?[Math.min(.06,30*u()/h.w),.9]:null),grip=hem?[lead?1-hem[0]:hem[0],hem[1]]:space.edge?[1-Math.min(.08,16*u()/h.w),Math.min(.4,60*u()/h.h)]:bend?[lead?1-Math.min(.06,30*u()/h.w):Math.min(.06,30*u()/h.w),.62]:[lead?.7:.3,Math.min(.4,60*u()/h.h)];
        const g={h,A,B,d,m,bend,D,lead,path,scale,grip,hem,k,land:t+D,ratio:h.w/(el.offsetWidth||1)};if(measured(el)&&h.w)memo=g;return g};
      const held=q=>{const g=G(),r=clamp(q,t,g.land),p=g.path(r),s=g.scale(r);
        // Held by its lower edge, the grip turns with the end it bites, so tip and strip never part.
        if(g.hem&&g.bend){const c=curve(g,r),[a,b]=g.lead?[c[N-2],c[N-1]]:[c[0],c[1]],w=Math.atan2(b[1]-a[1],b[0]-a[0]),o=g.lead?b:a,X=(g.lead?-1:1)*g.hem[0]*g.h.w,Y=(g.hem[1]-.5)*g.h.h;return [o[0]+X*Math.cos(w)-Y*Math.sin(w),o[1]+X*Math.sin(w)+Y*Math.cos(w)]}
        const T=g.h.turn??0,W=g.h.w*s,H=g.h.h*s,X=W*(g.grip[0]-.5),Y=H*(g.grip[1]-.5);
        return T?[p[0]+W/2+X*Math.cos(T)-Y*Math.sin(T),p[1]+H/2+X*Math.sin(T)+Y*Math.cos(T)]:[p[0]+W*g.grip[0],p[1]+H*g.grip[1]]};
      // Rope in fixed 240 Hz steps from the moment it is picked up, whatever frame is asked for first.
      const N=14,rope=g=>{
        if(rows)return rows;
        const HZ=240,L=g.h.w/(N-1),dir=g.lead?-1:1,head=q=>{const p=g.path(q);return [p[0]+(g.lead?g.h.w:0),p[1]+g.h.h/2]},o=head(t),p=Array.from({length:N},(_,i)=>[o[0]+dir*i*L,o[1]]),old=p.map(v=>[...v]),out=[p.map(v=>[...v])],fall=900*u()/HZ/HZ;
        for(let n=1;n<=Math.ceil(g.D*HZ);n++){
          const h=head(Math.min(g.land,t+n/HZ));
          for(let i=1;i<N;i++){const vx=(p[i][0]-old[i][0])*.962,vy=(p[i][1]-old[i][1])*.962;old[i]=[...p[i]];p[i][0]+=vx;p[i][1]+=vy+fall}
          p[0]=h;
          for(let r=0;r<24;r++)for(let i=1;i<N;i++){const x=p[i][0]-p[i-1][0],y=p[i][1]-p[i-1][1],l=Math.hypot(x,y)||1,f=(l-L)/l;if(i===1){p[i][0]-=x*f;p[i][1]-=y*f}else{p[i][0]-=x*f/2;p[i][1]-=y*f/2;p[i-1][0]+=x*f/2;p[i-1][1]+=y*f/2}}
          for(let i=2;i<N;i++){p[i][0]+=(2*p[i-1][0]-p[i-2][0]-p[i][0])*.15;p[i][1]+=(2*p[i-1][1]-p[i-2][1]-p[i][1])*.15}
          out.push(p.map(v=>[...v]));
        }
        if(memo)rows=out;return out};
      // The curve at second q, always from left to right. Put down, every joint unrolls by angle, so its length never changes.
      const curve=(g,q,still=1)=>{
        const R=rope(g),L=g.h.w/(N-1),f=clamp((q-t)*240,0,R.length-1),i=Math.floor(f),j=Math.min(R.length-1,i+1);let p=R[i].map((v,n)=>[lerp(v[0],R[j][n][0],f-i),lerp(v[1],R[j][n][1],f-i)]);
        if(q>g.land){const k=(1-spring(q-g.land,14,.68))*still,turn=g.lead?Math.PI:0,o=[p[0]];for(let n=1;n<N;n++){let a=Math.atan2(p[n][1]-p[n-1][1],p[n][0]-p[n-1][0])-turn;a=turn+Math.atan2(Math.sin(a),Math.cos(a))*k;o.push([o[n-1][0]+L*Math.cos(a),o[n-1][1]+L*Math.sin(a)])}p=o}
        return g.lead?p.reverse():p};
      const make=g=>{
        if(art)return art;
        const wrap=sheet(),was=el.style.visibility;el.style.visibility="visible";const copy=freeze(el),lift=getComputedStyle(el).boxShadow!=="none";el.style.visibility=was;
        if(!g.bend){copy.style.boxShadow=getComputedStyle(el).boxShadow;copy.style.transformOrigin="0 0";wrap.append(copy);const a={wrap,copy};if(memo)art=a;return a}
        // Narrow upright strips, each turned with its bit of the curve and reaching a little under its neighbour.
        const w=el.offsetWidth,h=el.offsetHeight,n=Math.round(clamp(g.h.w/u()/(el.querySelectorAll("*").length>12?20:10),10,104)),W=w/n,lap=Math.ceil(h*.24)+2;if(lift)wrap.style.filter=`drop-shadow(0 ${12*u()}px ${14*u()}px rgba(20,16,40,.14))`;
        const list=Array.from({length:n},(_,i)=>{const s=pin(document.createElement("div")),c=twin(copy);Object.assign(s.style,{position:"absolute",left:0,top:0,width:W+2*lap+"px",height:h+"px",overflow:"hidden",transformOrigin:"0 0"});c.style.left=lap-i*W+"px";s.append(c);wrap.append(s);return s});
        const a={wrap,list,n,W,lap,H:h};if(memo)art=a;return a};
      const G0=()=>G().land;
      each(q=>{
        const g=G(),full=g.land+(g.bend?.72:.6),rest=until(el,trip,full),still=rest<full-1e-6?1-flow(seg(q,rest-.16,.15)):1,busy=q>t&&q<rest,after=q>=rest;
        veil(el,key,!(from?after:stay||!busy&&(!after||!into)));
        if(into)veil(into,key,q<rest-.16);else if(!from){if(after)move(el,key,...trip.by());else move(el,key,null)}
        push(held,crowd(near,into??el,el),g.B,g.land,q,lerp(.5,1.5,g.m));
        if(!busy){if(art)shows(art.wrap,false);return}
        const a=make(g);a.wrap.style.visibility="visible";if(into)a.wrap.style.opacity=(1-flow(seg(q,rest-.16,.16))).toFixed(3);const s=g.ratio;
        if(g.bend){
          const p=curve(g,q,still),L=g.h.w/(N-1),W=a.W*s;
          const turns=[],lines=a.list.map((n,i)=>{
            const x=(i+.5)*W,c=clamp(x/L,0,N-1),j=Math.min(N-2,Math.floor(c)),f=c-j,Q=p[j],R=p[j+1],P=p[j-1]??[2*Q[0]-R[0],2*Q[1]-R[1]],S=p[j+2]??[2*R[0]-Q[0],2*R[1]-Q[1]],m=[(R[0]-P[0])/2,(R[1]-P[1])/2],o=[(S[0]-Q[0])/2,(S[1]-Q[1])/2],f2=f*f,f3=f2*f,h=z=>(2*f3-3*f2+1)*Q[z]+(f3-2*f2+f)*m[z]+(3*f2-2*f3)*R[z]+(f3-f2)*o[z];
            const dx=lerp(m[0],o[0],f),dy=lerp(m[1],o[1],f),l=Math.hypot(dx,dy)||1,C=dx/l*s,Z=dy/l*s,X=a.W/2+a.lap,Y=a.H/2;turns.push(Math.atan2(dy,dx));return `matrix(${C.toFixed(5)},${Z.toFixed(5)},${(-Z).toFixed(5)},${C.toFixed(5)},${(h(0)-C*X+Z*Y).toFixed(2)},${(h(1)-Z*X-C*Y).toFixed(2)})`});
          // The sharper the bend, the further a strip reaches under the next, so the outer edge never opens.
          const reach=(i,j)=>{const d=j<0||j>=a.n?0:Math.abs(Math.atan2(Math.sin(turns[i]-turns[j]),Math.cos(turns[i]-turns[j])));return Math.max(0,a.lap-1.5-a.H*.55*d).toFixed(1)};
          a.list.forEach((n,i)=>{const v=lines[i],c=`inset(0 ${reach(i,i+1)}px 0 ${reach(i,i-1)}px)`;if(n.dataset.m!==v){n.dataset.m=v;n.style.transform=v}if(n.dataset.c!==c){n.dataset.c=c;n.style.clipPath=c}});
        }else{
          // A block hangs from the grip: it lags, swings past, and a heavy one barely turns but leans.
          const w=lerp(13,8.5,g.m),z=lerp(.3,.55,g.m),d=w*Math.sqrt(1-z*z);let sum=0,r=0;for(let i=0;i<SWAY;i++){const e=(i+.5)*STEP,k=Math.exp(-z*w*e)*Math.sin(d*e),v=(g.path(clamp(q-e+.01,t,g.land))[0]-g.path(clamp(q-e-.01,t,g.land))[0])/STEP/u();sum+=Math.abs(k);r+=k*Math.tanh(v/1500)}
          r=r/sum*lerp(26,3.5,g.m)*still;const skew=-r*lerp(.1,1.5,g.m),up=flow(seg(q,t,.16))*(1-flow(seg(q,g.land-.04,.12))),hit=wob(q-g.land,22,11)*still,S=s*g.scale(q)*(1+lerp(.05,.012,g.m)*up-.03*hit),p=held(q),W=el.offsetWidth*g.grip[0],H=el.offsetHeight*g.grip[1];
          // Landing in a frame of another shape, it takes that shape on the way.
          if(into)a.copy.style.height=lerp(el.offsetHeight,g.B.h/g.B.w*el.offsetWidth,g.k(q)).toFixed(2)+"px";
          a.copy.style.transform=`translate(${p[0].toFixed(2)}px,${p[1].toFixed(2)}px) rotate(${(r+(g.h.turn??0)*180/Math.PI).toFixed(3)}deg) skewX(${skew.toFixed(3)}deg) scale(${S.toFixed(5)}) translate(${-W}px,${-H}px)`;
        }});
      say({who:()=>named("叼走",el),t,call:t,get until(){return G0()},grab:true,do:"grab",to:q=>hand(held(q),q),mood},by);
      return {el,start:t,get land(){return G0()},get next(){return ready(G0())},get again(){return ready(G0()+(G().bend?.72:.6),0)},hand:held,sounds:[{at:t+.05,sample:"tape-switch",db:-17},{get at(){return G0()},sample:"bubble-pop",db:-9}]};
    }
    // Take it by a corner, wind up, let go. It spins away. What lay under it stays.
    function toss(el,{t=0,dir=-1,by,mood}={}){
      need(el,"toss");let memo,art;const key={},trip={t,by:()=>[0,0],over:()=>t+1};book(el).trips.push(trip);const G=()=>{const b=stand(el,t,trip);if(memo&&Math.abs(memo.b.x-b.x)+Math.abs(memo.b.y-b.y)+Math.abs(memo.b.w-b.w)<.02)return memo;const g={b,m:weigh(b),ratio:b.w/(el.offsetWidth||1)};if(measured(el)&&b.w)memo=g;return g},wind=.17;
      const near=()=>Math.max(1,space.zoom?.(t)??1),pose=(g,q)=>{const Z=near(),a=seg(q,t,wind)**2.2,s=Math.max(0,q-t-wind),k=clamp(g.b.w/1300,.35*u(),u()),v=lerp(1.15,.9,g.m);return {x:dir*(a*520*k+s*3900*u()*v)/Z,y:(-a*90*k-s*520*u()+s*s*900*u())/Z,r:dir*(a*9+s*lerp(120,46,g.m)),s}};
      // Something stuck on at a slant leaves at that slant. A spot on it, as it lies.
      const lies=(g,x,y)=>{const T=g.b.turn??0,X=x-g.b.w/2,Y=y-g.b.h/2;return T?[g.b.x+g.b.w/2+X*Math.cos(T)-Y*Math.sin(T),g.b.y+g.b.h/2+X*Math.sin(T)+Y*Math.cos(T)]:[g.b.x+x,g.b.y+y]};
      const held=q=>{const g=G(),p=pose(g,clamp(q,t,t+wind)),s=lies(g,g.b.w*(dir<0?.86:.14),Math.min(g.b.h*.2,140*u()));return [s[0]+p.x,s[1]+p.y]};
      each(q=>{const g=G(),on=q>t&&q<t+1;veil(el,key,q>t);if(!on){if(art)shows(art.wrap,false);return}
        if(!art){const wrap=sheet(),was=el.style.visibility;el.style.visibility="visible";const copy=freeze(el);copy.style.boxShadow=getComputedStyle(el).boxShadow;el.style.visibility=was;copy.style.transformOrigin="0 0";wrap.append(copy);art={wrap,copy}}
        const p=pose(g,q),X=dir<0?el.offsetWidth:0,s=lies(g,X*g.ratio,0);art.wrap.style.visibility="visible";art.copy.style.transform=`translate(${(s[0]+p.x).toFixed(2)}px,${(s[1]+p.y).toFixed(2)}px) rotate(${(p.r+(g.b.turn??0)*180/Math.PI).toFixed(3)}deg) scale(${g.ratio}) translate(${-X}px,0)`});
      // Letting go, the arm still carries a little of the throw.
      say({who:()=>named("甩开",el),t,call:t,until:t+wind,grab:true,do:"grab",to:q=>hand(held(q),q),mood,get drift(){const e=t+wind,a=hand(held(e-.01),e),b=hand(held(e),e);return [(b[0]-a[0])/.01,(b[1]-a[1])/.01]}},by);
      return {el,start:t,release:t+wind,next:ready(t+wind),hand:held,sounds:[{at:t+.04,sample:"page-turn",db:-16},{at:t+wind,sample:"air-swish",db:-21,pitchRate:1.7}]};
    }
    // Press something and it gives: it sinks at the spot you touch, springs back, and its neighbours feel it in turn.
    function poke(el,{t=0,rx=.5,ry=.5,near,by,mood,do:how,over}={}){
      need(el,"poke");
      // The hand samples its path many times per draw. A measurement lasts one
      // draw at most: the page may reposition the target, even on a backward seek.
      let hit;const trip={t,by:()=>[0,0],over:()=>t,lead:.06};book(el).trips.push(trip);
      // On its way here the hand must already head for where an earlier trip will put it, not for where it still waits.
      const sure=b=>{const L=book(el);if(L.trips.length<2)return b;const k=el.offsetWidth?b.w/el.offsetWidth:1;let x=0,y=0;for(const e of L.trips)if(e.key){const [i,j]=e.t<t?e.by():[0,0],[m,n]=L.share.get(e.key)??[0,0];x+=i-m;y+=j-n}return x||y?{...b,x:b.x+x*k,y:b.y+y*k}:b};
      const G=q=>hit??=sure(space.box.live?.(el)??box(el,q));
      each(q=>{hit=null;const s=q-t,b=s>=-.06&&s<1.3?box(el,q):null,m=b?weigh(b):0,k=s<-.06||s>1?0:s<0?flow((s+.06)/.06):Math.exp(-8.5*s)*Math.cos(24*s),on=Math.abs(k)>.002;
        el.style.scale=on?(1-lerp(.075,.022,m)*k).toFixed(4):"";el.style.rotate=on?`${((rx-.5)*lerp(7,2,m)*k).toFixed(3)}deg`:"";push(G,crowd(near,el),b,t,q,lerp(.35,.8,m))});
      say({who:()=>named("点一下",el),t,call:t,press:true,to:q=>{const b=G(q);return hand([b.x+b.w*rx,b.y+b.h*ry],q)},until:t+.16,mood,do:how??"press",over},by);
      return {el,at:t,next:ready(t+.16),again:ready(t+.16),sounds:[{at:t,sample:"ctrl-key",db:-17}]};
    }
    // Whatever the pointer sweeps past is brushed along a little, one after another, then falls back.
    function graze(list,{from=-1e9,until=1e9,by,power=1}={}){
      list=[...list];list.forEach(n=>need(n,"graze"));
      const key={};each(q=>{
        const busy=q>=from&&q<=until+.4,see=space.at,seen=busy?BODY.map((_,i)=>{const e=q-(i+.5)*STEP;return e<from||e>until?null:[see(e,by),see(e-.02,by)]}):[];
        for(const n of list){
        let x=0,y=0;if(busy){const b=box(n,q),c=hand([b.x+b.w/2,b.y+b.h/2],q),o=hand([b.x+b.w,b.y+b.h],q),hw=o[0]-c[0],hh=o[1]-c[1];for(let i=0;i<BODY.length;i++){const [p,r]=seen[i]??[];if(!p||!r)continue;const g=Math.exp(-(((p[1]-c[1])/(hh*1.3))**2))*(Math.abs(p[0]-c[0])<hw*1.25?1:0);x+=BODY[i]*g*Math.tanh((p[0]-r[0])/.02/1400/u());y+=BODY[i]*g*Math.tanh((p[1]-r[1])/.02/1400/u())}}
        nudge(n,key,(x+Math.abs(y))*110*power,y*30*power)}});
      return {list};
    }
    // A heap goes into one thing, piece by piece: each leans away, then is pulled in along a curve and is gone. The old picture
    // has become part of the new one, so nothing needs to fade. rx, ry is where on it they enter.
    function swallow(list,into,{t=0,gap=.17,dur=.52,rx=.5,ry=.5}={}){
      list=[].concat(list);list.forEach(n=>need(n,"swallow"));need(into,"swallow 的第二个参数");into.dataset.oilInto=[t,t+(list.length-1)*gap+dur].join();list.forEach(n=>n.dataset.oilInto=into.dataset.oilInto);const key={},trips=new Map(list.map((n,i)=>{const e={t:t+i*gap,by:()=>[0,0],over:()=>t+i*gap+dur};book(n).trips.push(e);return [n,e]}));
      const at=list.map((_,i)=>t+i*gap),lands=at.map(a=>a+dur),memo=new Map(),B=n=>{if(memo.has(n))return memo.get(n);const b=trips.has(n)?stand(n,trips.get(n).t,trips.get(n)):box(n,t);if(measured(n)&&b.w)memo.set(n,b);return b};
      each(q=>{
        const d=B(into),X=d.x+d.w*rx,Y=d.y+d.h*ry;
        list.forEach((n,i)=>{
          if(q<=at[i]){if(n.__oilIn){move(n,key,null);n.style.rotate=n.style.scale="";n.__oilIn=false}return}
          const b=B(n),cx=b.x+b.w/2,cy=b.y+b.h/2,dx=X-cx,dy=Y-cy,l=Math.hypot(dx,dy)||1,s=(q-at[i])/dur,back=bump(q,at[i],dur*.45)*Math.min(26*u(),l*.05),k=seg(s,.16,.84)**2.3,bow=Math.sin(Math.PI*k)*Math.min(170*u(),l*.2)*(i%2?1:-1),r=n.offsetWidth?b.w/n.offsetWidth:1;
          move(n,key,(dx*k-dx/l*back-dy/l*bow)/r,(dy*k-dy/l*back+dx/l*bow)/r);n.style.rotate=`${((i%2?1:-1)*38*k*k).toFixed(2)}deg`;n.style.scale=s>=1?"0":(1-.95*k**1.5).toFixed(4);n.__oilIn=true});
        const g=lands.reduce((a,v)=>a+(q>v-.03?Math.exp(-(q-v+.03)*13)*Math.sin((q-v+.03)*30):0),0);into.style.scale=Math.abs(g)>.002?(1+.032*clamp(g,-1.4,1.4)).toFixed(4):""});
      return {el:into,start:t,lands,land:lands.at(-1),sounds:lands.map(v=>({at:v,sample:"page-turn",db:-22}))};
    }
    // Pull focus: this stays sharp, whatever else has a picture or a surface goes soft behind it. Bare words are never blurred.
    function focus(el,{t=0,until=1e9,blur=9}={}){
      const keep=[].concat(el);keep.forEach(n=>need(n,"focus"));
      const soft=n=>n instanceof HTMLElement&&!n.dataset.oilCursor&&!n.dataset.oilSoft&&!/^(SCRIPT|STYLE)$/.test(n.tagName)&&!keep.some(k=>n===k||n.contains(k)||k.contains(n))&&(n.matches("img,video,canvas")||n.querySelector("img,video,canvas,svg")||getComputedStyle(n).backgroundColor!=="rgba(0, 0, 0, 0)"||getComputedStyle(n).backgroundImage!=="none");
      each(q=>{const k=flow(seg(q,t,.55))*(1-flow(seg(q,until,.4)));for(const n of layer.children){
        if(k<=.002){if(n.__oilBlur){n.style.filter=n.__oilWas;delete n.dataset.blurOk;n.__oilBlur=false}continue}
        if(!n.__oilBlur){if(!soft(n))continue;n.__oilWas=n.style.filter;n.__oilBlur=true;n.dataset.blurOk="backdrop"}
        n.style.filter=`${n.__oilWas} blur(${(blur*k*u()).toFixed(2)}px) saturate(${(1-.18*k).toFixed(3)}) brightness(${(1+.05*k).toFixed(3)})`}});
      return {el,start:t,until};
    }
    // Each touch brings its own sound, so the sound sheet finds it whichever style made it.
    const heard=(name,make)=>(el,o={})=>{const out=make(el,o);if(!("next" in out)&&!("lands" in out)){const free=()=>out.land??out.release??(out.at??o.t??0)+.16;Object.defineProperty(out,"next",{enumerable:true,get:()=>ready(free())})}const n=root.__oilTouches=(root.__oilTouches??0)+1,at=o.t??0;
      // The film may open halfway through: what sounded before its first frame is not heard.
      out.sounds=out.sounds?.filter(s=>{const v=Object.getOwnPropertyDescriptor(s,"at").value;return v===undefined||v>=0});root.OilKit?.events?.register({id:`touch-${name}-${n}`,kind:"touch",subject:name,layer:"authored",tStart:Math.max(0,at),tEnd:Math.max(0,at),attributes:{sounds:out.sounds}});return out};
    const own=space.own?.({box,need,sheet,pin,crowd,push,shows,weigh,freeze,twin,measured,flow,bump,seg,say,each,hand,u})??{};
    return {tow:heard("tow",own.tow??tow),toss:heard("toss",own.toss??toss),poke:heard("poke",own.poke??poke),graze,focus,swallow:(list,into,o)=>heard("swallow",l=>swallow(l,into,o))(list,o)};
  }
  // Boxes by layout alone, untouched by whatever camera is on top. For styles whose things sit in one plane.
  const named=(what,n)=>{const s=(n?.textContent?.trim()||n?.querySelector?.("img,video")?.getAttribute("src")?.split("/").pop()||n?.getAttribute?.("src")?.split("/").pop()||n?.id||"").replace(/\s+/g," ").slice(0,14);return what+(s?`「${s}」`:"")};
  function within(root){
    const layout=n=>{let x=0,y=0,e=n;while(e&&e!==root){x+=e.offsetLeft-e.scrollLeft;y+=e.offsetTop-e.scrollTop;e=e.offsetParent}return {x,y,w:n.offsetWidth,h:n.offsetHeight}};
    layout.layout=true;
    // put() and hand-written drags may move the target with CSS transforms.
    // Convert its visible rectangle back to paper coordinates before applying the camera.
    layout.live=n=>{
      const r=n.getBoundingClientRect(),a=root.getBoundingClientRect(),k=a.width/root.offsetWidth;
      return k>0?{x:(r.x-a.x)/k,y:(r.y-a.y)/k,w:r.width/k,h:r.height/k}:layout(n);
    };
    return layout;
  }

  // Two things want the same pointer. Say which two, when each needs it, and how far apart to move them.
  const called=b=>{
    if(b.who)return typeof b.who==="function"?b.who():b.who;
    const e=typeof b.to==="function"?null:b.to,what=b.press||b.do==="press"?"点":b.grab?"拖":"去";
    return Array.isArray(e)?`${what} [${e.map(v=>Math.round(v)).join(",")}]`:e?.localName?named(what,e):what+"自己写的那一处";
  };
  // The pointer needs a moment to walk over. This is a second you can write straight into the next t.
  const WALK=.3,ready=(end,walk=WALK)=>Math.ceil((end+walk)*100-1e-6)/100;
  const clash=(name,a,until,b)=>{const gap=b.t-until,s=v=>v.toFixed(2),call=b.call??b.t,fit=ready(until+(call-b.t));
    return Error(`${name||"光标"}忙不过来：${called(a)}占着它 ${s(a.t)}–${s(until)} 秒，${called(b)} ${s(b.t)} 秒就要用，${gap<0?`叠了 ${s(-gap)} 秒`:`中间只有 ${s(gap)} 秒`}，走不过去。把${called(b)}的 t 从 ${s(call)} 改成 ${s(fit)} 就接得上，也就是再晚 ${s(fit-call)} 秒。或者交给另一只手`)};

  // A pointer that only needs to be told where to go, what to do there and how it feels.
  // look: options for createOSCursor, or any element whose tip sits at its own 0,0.
  function actor(host,{look={},name="",color="#0F1215",size=58,play="calm",flex,unit=innerHeight>innerWidth?innerWidth/1080:Math.min(innerWidth/1920,innerHeight/1080)}={}){
    if(!["calm","story"].includes(play))throw Error("play 只有 calm 和 story");
    const own=look instanceof Element,cursor=own?null:root.OilKit.canvas.createOSCursor(host,{variant:"macos",size,zIndex:90,...look}),el=own?document.createElement("div"):cursor.el;
    // Two of them never move in step: the name decides who is a touch quicker.
    const odd=[...name].reduce((a,c)=>(a*31+c.codePointAt(0))%997,7)/997,pace=lerp(.92,1.1,odd);
    if(own){Object.assign(el.style,{position:"absolute",left:0,top:0,zIndex:90,pointerEvents:"none"});el.dataset.oilCursor="1";el.append(look);look.style.transformOrigin="0 0";host.append(el)}
    let tag;if(name){tag=document.createElement("span");tag.textContent=name;Object.assign(tag.style,{position:"absolute",left:size*.72+"px",top:size*.86+"px",padding:`${size*.05}px ${size*.17}px`,borderRadius:size*.24+"px",background:color,color:"#fff",font:`600 ${Math.max(18,size*.25)}px/1.35 inherit`,fontSize:Math.max(18,size*.25)+"px",fontWeight:600,whiteSpace:"nowrap"});el.append(tag)}
    let beats=[];const things=[],reach=clamp(size/unit/80,1,2),bend=flex??(own?{lean:30,stretch:1}:flexOf(look.variant??"macos")),end=b=>b.until??b.t+(b.press||b.do==="press"?.16:.04);
    const spot=(b,q)=>{const o=typeof b.to==="function"?b.to(q):b.to;if(Array.isArray(o))return o;if(!o)throw Error(`${name||"光标"}在 ${b.t} 秒没有写去哪，to 可以给元素、[x,y] 或 t=>[x,y]`);const p=root.OilKit.canvas.resolveTargetPoint(o,{rx:b.rx??.5,ry:b.ry??.5,host:el.offsetParent});return [p.x,p.y]};
    const at=q=>{const n=beats.findLastIndex(b=>b.t<=q),a=beats[n],b=beats[n+1];if(a&&(q<=end(a)||!b))return spot(a,Math.min(q,end(a)));
      const e=spot(b,b.t),s=a?spot(a,end(a)):[e[0]+520*unit,e[1]+380*unit],far=Math.hypot(e[0]-s[0],e[1]-s[1]),T=Math.min(a?b.t-end(a):.7,clamp((.26+far/2700/unit)*pace,.28,.85)*(b.mood==="eager"?.8:1)),k=flow(seg(q,b.t-T,T));
      return [lerp(s[0],e[0],k),lerp(s[1],e[1],k)-Math.sin(Math.PI*k)*Math.min(34*unit,far*.05)]};
    const plain=()=>beats.map(b=>beat({...b,press:b.press||b.do==="press"},end));
    const api={el,cursor,at,
      // Where it stands at second t, posture included. Something may follow it without waiting for the next frame.
      where:t=>beats.length?pose(at,plain(),t,{play,flex:bend,unit,reach}):null,
      script(list){for(const b of list)check(b,name);beats=[...beats,...list].sort((a,b)=>a.t-b.t);beats.forEach((b,i)=>{const a=beats[i-1];if(a&&b.t-end(a)<.16)throw clash(name,a,end(a),b)});return api},
      render(t){
        for(const f of things)f(t);if(!beats.length)return null;
        el.style.opacity=String(t>=beats[0].t?1:flow(seg(t,beats[0].t-.7,.16)));
        const p=api.where(t),b=beats.findLast(b=>b.t<=t),held=b&&t<=end(b)?b:null,dip=Math.max(0,...beats.filter(b=>b.press||b.do==="press").map(b=>bump(t,b.t-.07,.22))),holds=!!held?.grab,grip=holds&&!own;
        if(own){el.style.transform=`translate(${p.x.toFixed(2)}px,${p.y.toFixed(2)}px)`;look.style.transform=matrix({...p,sx:p.sx*(1-.14*dip),sy:p.sy*(1-.14*dip)});Object.assign(el.dataset,{cursorX:p.x,cursorY:p.y,oilDragging:holds?"1":"0"})}
        else{cursor.setMode(grip?"hand-grab":"arrow");cursor.setPosition(p.x,p.y,{press:dip});cursor.setBody(grip?null:p)}
        if(tag)tag.style.transform=`translate(${p.tag[0].toFixed(2)}px,${p.tag[1].toFixed(2)}px) rotate(${p.tag[2].toFixed(2)}deg)`;
        return {...p,pressing:dip,grabbed:holds};
      }};
    // tow, toss, poke and graze work on anything inside the host.
    const rect=n=>{const r=n.getBoundingClientRect(),h=host.getBoundingClientRect(),k=h.width/host.offsetWidth||1;return {x:(r.x-h.x)/k,y:(r.y-h.y)/k,w:r.width/k,h:r.height/k}};
    return Object.assign(api,verbs({layer:host,box:rect,at:q=>beats.length?route(at,plain(),unit).travel(q):null,u:unit,say:b=>api.script([b]),each:f=>things.push(f)}));
  }
  // How far each family may bend. A real system pointer barely leans, a fingertip never turns.
  const FLEX={macos:{lean:11,stretch:.4},tailed:{lean:14,stretch:.5},figma:{lean:24,stretch:.9},piko:{lean:17,stretch:.7},"ipados-dot":{lean:0,stretch:.8}};
  // Pixel pointers of old systems keep perfectly still.
  const flexOf=variant=>FLEX[variant]??{lean:0,stretch:0};
  (root.OilKit||={}).acting=Object.freeze({route,pose,matrix,verbs,within,actor,beat,wants,check,freeze,clash,ready,named,FLEX,flexOf,MOODS:Object.freeze(MOODS)});
})(typeof window==="undefined"?globalThis:window);
