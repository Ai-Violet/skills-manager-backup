// macOS 风格。一张桌面管住窗口、焦点和指针，动作只说几秒、对谁。
OilStyle.define({
  id:"macos-desktop",
  signature:"windowOverview",
  // 新工程从这几样起步，见 node kit/oil.mjs new --style
  start:{open:'S.desktop(document.body, {wallpaper:"/__kit__/wallpapers/waves-arctic.jpg", tone:"light", app:"访达", time:"9:41"})',into:"D.work"},
  defaults:{
    "canvas.createOSCursor":{variant:"macos"},
    "titles.create":{mode:"lines"}
  },
  shared(K){
    const {clamp,lerp}=K;
    // A sprung window: leaves gently, crosses fast, settles with a breath.
    const spring=(t,w=13.5,z=.86)=>{if(t<=0)return 0;const d=w*Math.sqrt(1-z*z);return 1-Math.exp(-z*w*t)*(Math.cos(d*t)+z*w/d*Math.sin(d*t))};
    const ramp=(t,a,d)=>{const u=clamp((t-a)/d);return u*u*(3-2*u)};
    const css=(el,s)=>Object.assign(el.style,s);
    const make=(parent,s,tag="div")=>{const el=document.createElement(tag);css(el,{boxSizing:"border-box",...s});parent?.append(el);return el};
    const mix=(a,b,u)=>({x:lerp(a.x,b.x,u),y:lerp(a.y,b.y,u),w:lerp(a.w,b.w,u),h:lerp(a.h,b.h,u)});
    const glass=(dark,strength=1)=>({
      backdropFilter:`blur(${52*strength}px) saturate(1.7) brightness(${dark?1.12:1.07})`,
      background:dark?"linear-gradient(160deg,rgba(74,84,108,.40),rgba(22,26,38,.46))":"linear-gradient(160deg,rgba(255,255,255,.62),rgba(255,255,255,.34))",
      boxShadow:dark?"inset 0 0 0 1px rgba(255,255,255,.13),inset 0 1px 0 rgba(255,255,255,.34),inset 0 -1px 0 rgba(255,255,255,.06)"
        :"inset 0 0 0 1px rgba(255,255,255,.55),inset 0 1.5px 0 rgba(255,255,255,.95),inset 0 -1px 0 rgba(255,255,255,.35)"
    });
    return {clamp,lerp,spring,ramp,css,make,mix,glass};
  },
  parts:{
    // 壁纸、菜单栏、托盘与窗口层。tone 跟着壁纸明暗走。
    desktop({K,clamp,lerp,ramp,css,make,glass},host=document.body,{wallpaper="/__kit__/wallpapers/silk-tahoe.jpg",tone="light",app=K.language.say("文件","Files"),menus,time="9:41",dock,open=[],act,cursor:dye}={}){
      const W=innerWidth,H=innerHeight,V=H>W,u=V?W/1080:Math.min(W/1920,H/1080),dark=tone==="dark";
      const el=make(host,{position:"absolute",inset:0,overflow:"hidden",background:dark?"#0b1018":"#dfe8f3",color:dark?"#f3f6fb":"#10161f",
        fontFamily:'-apple-system,BlinkMacSystemFont,"SF Pro Display","PingFang SC",sans-serif',fontSize:28*u+"px"});
      el.style.setProperty("--u",u+"px");
      const wall=make(el,{position:"absolute",inset:0,background:`center/cover url("${wallpaper}")`,transformOrigin:"50% 50%"});
      const work=make(el,{position:"absolute",inset:0,zIndex:10}),over=make(el,{position:"absolute",inset:0,zIndex:40,pointerEvents:"none"});
      const bar=K.craftUi.createMacMenuBar(el,{appName:app,...(V&&!menus?{menus:K.language.say(["文件","编辑","显示"],["File","Edit","View"])}:menus?{menus}:{}),timeText:time,height:33,theme:tone,zIndex:65});
      css(bar.el,{zoom:1.42*u,...(dark?{background:"rgba(14,18,28,.30)"}:{background:"rgba(255,255,255,.30)"}),boxShadow:"none"});
      const icon=(V?88:80)*u,tray=K.craftUi.createMacDock(el,{items:dock??(V?["finder","safari","messages","notes","settings",{divider:true},"trash"]:undefined),iconSize:icon,bottomPx:22*u,zIndex:60});
      css(tray.el.firstChild,glass(dark));tray.setActive(open);
      const top=47*u,foot=icon+62*u;
      const windows=new Map(),layers=[],focus=[],points=[],holds=[],frames=[],bounces=[],taps=[],closes=[],says=[];let hideAt=Infinity;
      const cursor=K.canvas.createOSCursor(el,{size:58*u,zIndex:90,burstTheme:tone,color:dye,flex:{lean:19,stretch:.6}});
      let path=null;
      // Map a w×h pane onto any four corners.
      function warp(w,h,[a,b,c,d]){
        const sx=a[0]-b[0]+d[0]-c[0],sy=a[1]-b[1]+d[1]-c[1],x1=b[0]-d[0],x2=c[0]-d[0],y1=b[1]-d[1],y2=c[1]-d[1],n=x1*y2-x2*y1||1e-6;
        const g=(sx*y2-x2*sy)/n,k=(x1*sy-sx*y1)/n;
        return "matrix3d("+[(b[0]-a[0]+g*b[0])/w,(b[1]-a[1]+g*b[1])/w,0,g/w,(c[0]-a[0]+k*c[0])/h,(c[1]-a[1]+k*c[1])/h,0,k/h,0,0,1,0,a[0],a[1],0,1].map(v=>+v.toFixed(8)).join(",")+")";
      }
      const ranked=t=>focus.filter(f=>f.at<=t).sort((a,b)=>a.at-b.at);
      function compute(t){
        const order=ranked(t),pose=new Map();
        for(const [id,w] of windows)pose.set(id,{...w.rect,scale:1,fit:1,even:0,opacity:w.from===0?1:0,lift:0,ring:0,label:0,z:10+order.findLastIndex(f=>f.id===id)});
        for(const f of layers)f(t,pose);
        return pose;
      }
      const D={el,wall,work,over,bar,dock:tray,cursor,windows,layers,focus,points,holds,frames,bounces,u,W,H,V,dark,top,foot,room:{x:0,y:top,w:W,h:H-top-foot},
        // Where a thing is at a given second, whichever frame is on screen now.
        at(x,t){
          const r=typeof x==="string"&&x.startsWith("dock:")?tray.getIconEl(x.slice(5)):typeof x==="function"?x(t):x;
          if(!r)throw Error("找不到 "+(typeof x==="string"?x+"。托盘里有 "+tray.items.filter(i=>i.id).map(i=>i.id).join("、"):"这个元素"));
          if(!(r instanceof Element))return Array.isArray(r)?{x:r[0],y:r[1],w:0,h:0}:r;
          const w=[...windows.values()].find(w=>w.el.contains(r)),s=el.getBoundingClientRect();
          if(!w){const b=r.getBoundingClientRect();return {x:b.x-s.x,y:b.y-s.y,w:b.width,h:b.height}}
          const p=compute(t).get(w.id),k=p.fit*p.scale,was=w.el.style.cssText;css(w.el,{display:"block",transform:"none",width:p.w/p.fit+"px",height:p.h/p.fit+"px"});
          const b=r.getBoundingClientRect(),q=w.el.getBoundingClientRect();w.el.style.cssText=was;
          return {x:p.x+(b.x-q.x)*k,y:p.y+(b.y-q.y)*k,w:b.width*k,h:b.height*k}},
        // 指针的路。target 可以是元素，也可以是坐标。
        point(t,target,{click=false,rx=.5,ry=.5,mood,do:how}={}){points.push({t,target,rx,ry,click,mood,do:how});path=null;return D},
        // A click the move itself needs. A page that already clicks there keeps its own.
        tap(t,target,o={}){taps.push({t,target,rx:.5,ry:.5,click:true,...o});path=null;return D},
        // One click on the front window puts away every window that leaves with it.
        closing(id,at,sounds){
          closes.push({id,at,sounds});closes.sort((a,b)=>a.at-b.at);
          closes.forEach((c,i)=>{c.lead=!i||c.at-closes[i-1].at>.5;const k=c.sounds.findIndex(s=>s.hand);if(c.lead&&k<0)c.sounds.unshift({at:c.at-.06,sample:"ctrl-key",db:-17,hand:true});if(!c.lead&&k>=0)c.sounds.splice(k,1)});path=null},
        lamp(t){let best=null;for(const [id,p] of compute(t))if(p.opacity>.5&&(!best||p.z>best.z))best={id,z:p.z};return windows.get(best?.id)?.lamp},
        restPointer(at){hideAt=at;return D},
        activate(id,at){focus.push({id,at});return D},
        compute,
        render(t){
          const order=ranked(t),top=order.at(-1)?.id,pose=compute(t);
          let front=null;
          for(const [id,p] of pose){
            const w=windows.get(id),live=id===top?ramp(t,order.at(-1).at,.16):1-ramp(t,order.findLast((f,i)=>order[i-1]?.id===id)?.at??-9,.16);
            const s=p.fit*p.scale,shown=p.opacity>.004;
            css(w.el,{display:shown?"block":"none",width:p.w/p.fit+"px",height:p.h/p.fit+"px",opacity:p.opacity>.996?"":p.opacity,zIndex:p.z,transform:p.quad?warp(p.w/p.fit,p.h/p.fit,p.quad):`translate3d(${p.x}px,${p.y}px,0) scale(${s})`,
              boxShadow:`0 ${lerp(10,30,live)*u+26*p.lift*u}px ${lerp(26,76,live)*u+50*p.lift*u}px rgba(6,12,26,${(dark?.34:.15)+live*(dark?.24:.13)+.06*p.lift}),0 0 0 ${1/s}px ${dark?"rgba(0,0,0,.4)":"rgba(20,34,60,.10)"}`});
            css(w.ring,{opacity:p.ring,inset:-8*u/s+"px",borderWidth:6*u/s+"px",borderRadius:(30*u+8*u/s)+"px"});
            css(w.tag,{opacity:p.label,transform:`translate(-50%,0) scale(${1/s})`});
            w.sheen.style.backgroundPosition=`${100-100*((p.x+p.w/2)/W*.7+(p.y+p.h/2)/H*.5-.1)}% 0`;
            w.setLive(Math.max(live,p.even));
            // Ready-made contents come alive once, as the window arrives.
            if(w.parts.length){const s=t-(w.from??-9)-.18;for(const e of w.parts){
              const k=1-(1-clamp((s-.07*e.i)/.85))**4;e.el.style.setProperty("--in",k.toFixed(4));
              if(e.n!==null)e.el.textContent=(e.n*k).toFixed(e.d).replace(/\B(?=(\d{3})+(?!\d))/g,e.n>=10000||e.comma?",":"");}}
            if(shown&&id===top)front=w;
          }
          bar.setAppName(front?.app??app);
          tray.items.forEach((item,i)=>{if(!item.divider){const b=bounces.find(b=>b.icon===i&&Math.abs(t-b.at)<.3);tray.setBounce(i,b?clamp((t-b.at+.3)/.6):0)}});
          for(const f of frames)f(t);
          for(const w of windows.values())css(w.lamp,{transform:""}),w.lamp.firstChild.style.opacity=0;
          for(const c of closes)if(c.lead&&t>c.at-.4&&t<c.at+.3){const l=D.lamp(c.at-.07);if(l){css(l,{transform:`scale(${1+.25*ramp(t,c.at-.3,.16)-.45*ramp(t,c.at-.09,.05)*(1-ramp(t,c.at,.1))})`});l.firstChild.style.opacity=ramp(t,c.at-.3,.12)}}
          if(points.length||taps.length||closes.length||says.length){
            path??=[...points,...says.flatMap(f=>f()),...[...taps,...closes.filter(c=>c.lead).map(c=>({t:c.at-.06,target:()=>D.lamp(c.at-.07),rx:.5,ry:.5,click:true}))].filter(q=>!points.some(p=>p.click&&p.t>q.t-.35&&p.t<q.t+.06))].map(({t,target,rx,ry,click,mood,do:how})=>{const b=D.at(target,t);return {t,x:b.x+b.w*rx,y:b.y+b.h*ry,...(click?{click:true}:{}),...(mood?{mood}:{}),...(how?{do:how}:{})}}).sort((a,b)=>a.t-b.t);
            const hold=holds.find(h=>t>=h.a&&t<=h.b);
            const acts=act!==false&&cursor.perform,more={act:act===undefined?"story":act};
            if(acts&&hold){cursor.follow(path,hold.a,{...more,perform:false});const [x,y]=hold.at(t);cursor.setMode(hold.mode??"arrow");cursor.setPosition(x,y);cursor.setBody(cursor.perform(t,(q,base)=>{const h=holds.find(h=>q>=h.a&&q<=h.b);return h?h.at(q):base(q)}))}
            else if(hold){cursor.follow(path,hold.a);const [x,y]=hold.at(t);cursor.setMode?.(hold.mode??"arrow");cursor.setPosition(x,y)}
            else cursor.follow(path,t,more);
            cursor.el.style.visibility=t>=hideAt?"hidden":"";
          }else cursor.el.style.display="none";
        }};
      if(K.acting){
        // 叼走、甩开、点一下、扫过：D.tow(元素,{t,to})、D.toss、D.poke、D.graze。to 写坐标，或者写它要落进的那个元素
        const hold=h=>holds.push({get a(){return h.t-.02},get b(){return h.until+.02},at:q=>h.to(clamp(q,h.t,h.until)),mode:"arrow"});
        const say=b=>{path=null;const go=(t,more)=>({t,target:()=>b.to(t),rx:.5,ry:.5,...more});if(b.grab){hold(b);says.push(()=>[go(b.t-.04,{do:"grab"}),{...go(b.until+.03),target:()=>b.to(b.until),mood:b.mood,do:"grab"}])}else says.push(()=>[go(b.t,{click:!!b.press,mood:b.mood,do:b.do})])};
        const V4=K.acting.verbs({outside:([x,y])=>x<0||y<0||x>innerWidth||y>innerHeight,edge:true,layer:over,box:(n,t)=>D.at(n,t),u,at:q=>{const h=holds.find(h=>q>=h.a&&q<=h.b);if(h)return h.at(q);const p=cursor.where?.(q);return p},say,each:f=>frames.push(f)});
        Object.assign(D,V4,{tow(what,o){
          if(typeof what!=="string"&&![...windows.values()].some(w=>w.el===what))return V4.tow(what,o);
          // 整扇窗：抓着标题栏走，上沿跟手，下沿慢半拍
          const w=windows.get(what)??[...windows.values()].find(w=>w.el===what);if(!w||!Array.isArray(o?.to))throw Error("拖窗要写窗的编号，和 to:[x,y]，是左上角去哪");
          const {t}=o,r=w.rect,d=Math.hypot(o.to[0]-r.x,o.to[1]-r.y),T=o.dur??clamp(.6+d/u/2600,.6,1.2),k=q=>K.ease.handPull(clamp((q-t-.1)/(T-.1))),at=q=>[lerp(r.x,o.to[0],k(q)),lerp(r.y,o.to[1],k(q))];
          const slow=q=>{let x=0,y=0,n=0;for(let i=0;i<24;i++){const s=(i+.5)*.02,g=Math.exp(-9*s)*Math.sin(11*s),p=at(q-s);x+=g*p[0];y+=g*p[1];n+=g}return [x/n,y/n]};
          layers.push((q,pose)=>{const p=pose.get(w.id);if(q<=t)return;const a=at(q),b=slow(q),dx=(b[0]-a[0])*.42,dy=(b[1]-a[1])*.16;p.x+=a[0]-r.x;p.y+=a[1]-r.y;p.lift=Math.max(p.lift,ramp(q,t,.16)*(1-ramp(q,t+T,.2)));if(q<t+T+.6)p.quad=[[p.x,p.y],[p.x+p.w,p.y],[p.x+dx,p.y+p.h+dy],[p.x+p.w+dx,p.y+p.h+dy]]});
          activate(w.id,t);say({t,until:t+T,grab:true,to:q=>{const a=at(q);return [a[0]+r.w*.76,a[1]+36*u]},mood:o.mood});return {el:w.el,start:t,land:t+T,sounds:[{at:t,sample:"ctrl-key",db:-18},{at:t+T,sample:"card-land",db:-12}]}
        }});
        function activate(id,at){D.activate(id,at)}
      }
      return D;
    },
    // 一个数。value 会数上来，note 是一句结论。
    fact({K},value,unit="",note=""){
      const n=String(value).length+(K.language.latin(unit)?K.language.em(unit,{weight:620})*.75+.3:String(unit).length*.55);
      return `<div style="position:absolute;inset:0 6cqw 5cqh;display:flex;flex-direction:column;justify-content:center;gap:3cqh"><div style="white-space:nowrap;font-weight:700;letter-spacing:-.05em;line-height:.95;font-variant-numeric:tabular-nums;font-size:min(${note?46:62}cqh,${(128/n).toFixed(1)}cqw)"><span data-in="${value}">${value}</span><span style="font-size:.40em;font-weight:620;letter-spacing:-.01em;margin-left:.16em">${unit}</span></div>${note?`<div style="font-size:max(calc(44*var(--u)),min(7.4cqh,5.4cqw));font-weight:560;line-height:1.3">${note}</div>`:""}</div>`},
    // 用户给的照片或截图。shot 写 true 就完整露出，不裁。
    photo(_,src,note="",{focus="50% 50%",shot=false}={}){
      return `<div style="position:absolute;inset:0 calc(22*var(--u)) calc(22*var(--u));border-radius:calc(20*var(--u));overflow:hidden;background:#0002"><img data-in src="${src}" style="position:absolute;inset:0;width:100%;height:100%;object-fit:${shot?"contain":"cover"};object-position:${focus};transform:scale(calc(1.10 - .10*var(--in,1)))">${note?`<div data-in style="position:absolute;left:4cqw;bottom:5cqh;max-width:86%;padding:.34em .72em;border-radius:1.2em;background:rgba(12,16,26,.62);backdrop-filter:blur(24px);color:#fff;font-size:max(calc(42*var(--u)),min(6.4cqh,4.6cqw));font-weight:600;line-height:1.25;opacity:var(--in,1)">${note}</div>`:""}</div>`},
    // 一句话。换行用 <br>，<b> 里的词会用强调色。
    say({K},text){
      const q=K.language.latin(text)&&!/<br>/.test(text)?K.language.fit(text,{width:86,height:52,leading:1.22,rows:4,weight:680,spacing:-.03}):null;if(q)text=q.html;
      const lines=text.split(/<br>/),n=Math.max(...lines.map(l=>[...l.replace(/<[^>]+>/g,"")].reduce((a,c)=>a+(c.charCodeAt(0)<256?.56:1),0)));
      return `<style>.oil-say b{color:#0A84FF;font-weight:inherit}</style><div class="oil-say" style="position:absolute;inset:0 6cqw 6cqh;display:flex;flex-direction:column;justify-content:center;font-weight:680;letter-spacing:-.03em;line-height:1.22;font-size:min(${(66/lines.length).toFixed(1)}cqh,${(86/n).toFixed(1)}cqw)">${lines.map((l,i)=>`<div style="overflow:hidden"><div data-in data-i="${i}" style="white-space:nowrap;transform:translateY(calc(105% - 105%*var(--in,1)))">${l}</div></div>`).join("")}</div>`},
    // 几条对比，最多五条。[[名字, 数值], …]
    bars(_,rows,unit=""){
      const top=Math.max(...rows.map(r=>r[1])),best=rows.findIndex(r=>r[1]===top);
      return `<div style="position:absolute;inset:1cqh 5cqw 6cqh;display:grid;align-content:space-evenly;font-size:max(calc(38*var(--u)),min(${(34/rows.length).toFixed(1)}cqh,6.3cqw));font-weight:600">${rows.map(([name,v],i)=>`<div><div style="display:flex;justify-content:space-between;margin-bottom:.28em"><span>${name}</span><span style="font-variant-numeric:tabular-nums"><span data-in="${v}" data-i="${i}">${v}</span>${unit}</span></div><div data-in data-i="${i}" style="height:.62em;border-radius:1em;background:${i===best?"#0A84FF":"currentColor"};opacity:${i===best?1:.34};width:calc(${(v/top*100).toFixed(2)}%*var(--in,1))"></div></div>`).join("")}</div>`},
    // 一扇窗。place 写 front / left / right / back / wide，或给出 {x,y,w,h}（占可用区域的比例）。
    window({make,css,glass},D,{id,title,app=title,place="front",side,body="",tone=D.dark?"dark":"light",open=false}={}){
      const {u,room,V}=D,dark=tone==="dark";
      const slots=V?{front:[.05,.14,.90,.56],left:[.03,.03,.80,.42],right:[.17,.42,.80,.48],back:[.10,.08,.80,.50],wide:[.035,.05,.93,.86]}
        :{front:[.21,.10,.58,.80],left:[.045,.06,.50,.72],right:[.42,.21,.535,.75],back:[.27,.045,.50,.66],wide:[.10,.045,.80,.92]};
      const q=Array.isArray(slots[place])?slots[place]:[place.x,place.y,place.w,place.h];
      const box=q=>({x:room.x+q[0]*room.w,y:room.y+q[1]*room.h,w:q[2]*room.w,h:q[3]*room.h}),rect=box(q);
      const el=make(D.work,{position:"absolute",left:0,top:0,width:rect.w+"px",height:rect.h+"px",transformOrigin:"0 0",borderRadius:30*u+"px",display:"none"});
      el.id="win-"+id;
      const pane=make(el,{position:"absolute",inset:0,borderRadius:"inherit",overflow:"hidden",...glass(dark,1.1),color:dark?"#f3f6fb":"#10161f",
        background:dark?"linear-gradient(170deg,rgba(80,95,134,.72),rgba(33,41,64,.84) 34%,rgba(24,30,48,.88))":"linear-gradient(170deg,rgba(255,255,255,.96),rgba(253,253,255,.88))"});
      // Light caught by the pane slides as the window travels.
      const sheen=make(pane,{position:"absolute",inset:0,pointerEvents:"none",zIndex:3,opacity:dark?.5:.75,backgroundSize:"260% 100%",
        backgroundImage:"linear-gradient(112deg,rgba(255,255,255,0) 40%,rgba(255,255,255,.20) 47%,rgba(255,255,255,.05) 52%,rgba(255,255,255,0) 60%)"});
      const sideW=side?(V?0:.235*rect.w):0,head=76*u;
      const content=make(pane,{position:"absolute",left:sideW+"px",right:0,top:head+"px",bottom:0,overflow:"hidden",padding:`${10*u}px ${46*u}px ${36*u}px`,fontSize:42*u+"px",lineHeight:1.45,containerType:"size"});
      const name=make(pane,{position:"absolute",left:sideW+(side&&!V?28*u:0)+"px",right:0,top:0,height:head+"px",lineHeight:head+"px",fontSize:32*u+"px",fontWeight:650,letterSpacing:"-.01em",textAlign:side&&!V?"left":"center"});
      name.textContent=title;
      if(sideW){
        const s=make(pane,{position:"absolute",left:14*u+"px",top:14*u+"px",bottom:14*u+"px",width:sideW-14*u+"px",borderRadius:20*u+"px",padding:`${74*u}px ${14*u}px`,
          background:dark?"rgba(255,255,255,.07)":"rgba(255,255,255,.50)",boxShadow:dark?"inset 0 0 0 1px rgba(255,255,255,.08)":"inset 0 0 0 1px rgba(255,255,255,.8),0 1px 3px rgba(20,40,80,.06)"});
        side.forEach((label,i)=>{const row=make(s,{height:58*u+"px",lineHeight:58*u+"px",padding:`0 ${18*u}px`,borderRadius:14*u+"px",fontSize:30*u+"px",fontWeight:i?450:620,whiteSpace:"nowrap",
          background:i?"transparent":dark?"rgba(255,255,255,.13)":"rgba(0,122,255,.12)",color:i?"inherit":dark?"#fff":"#0066d6",opacity:i?.72:1});row.textContent=label});
      }
      content.innerHTML=body;
      const lamps=["#ED6A5F","#F6BE50","#61C555"].map((c,i)=>{const b=make(pane,{position:"absolute",left:(30+34*i)*u+"px",top:29*u+"px",width:19*u+"px",height:19*u+"px",borderRadius:"50%"});if(i===1)make(b,{position:"absolute",left:"20%",right:"20%",top:"43%",height:"14%",borderRadius:"1em",background:"#6b4300",opacity:0});return [b,c]});
      const ring=make(el,{position:"absolute",borderStyle:"solid",borderColor:"#0A84FF",opacity:0,pointerEvents:"none"});
      const tag=make(el,{position:"absolute",left:"50%",top:"100%",marginTop:22*u+"px",transformOrigin:"50% 0",padding:`${9*u}px ${24*u}px`,borderRadius:40*u+"px",whiteSpace:"nowrap",fontSize:34*u+"px",fontWeight:600,opacity:0,...glass(D.dark)});
      tag.textContent=app;tag.dataset.oilOverlay="";
      const parts=[...content.querySelectorAll("[data-in]")].map((el,i)=>{const raw=el.dataset.in,num=raw.replaceAll(",","");return {el,i:Number(el.dataset.i||0),n:raw&&isFinite(num)?Number(num):null,d:(num.split(".")[1]||"").length,comma:raw.includes(",")}});
      const w={id,el,lamp:lamps[1][0],pane,content,parts,sheen,rect,app,title,box,ring,tag,from:open?0:null,setLive(k){
        for(const [b,c] of lamps)css(b,{background:k>.4?c:dark?"#565e6e":"#cfd5de"});
        css(content,{opacity:(dark?.66:.80)+(dark?.34:.20)*k});css(name,{opacity:.55+.45*k});
        if(k<.5)el.dataset.windowInactive="true";else delete el.dataset.windowInactive;}};
      D.windows.set(id,w);if(open)D.activate(id,-1+D.windows.size*.001);
      return w;
    }
  },
  moves:{
    // 招牌：几扇叠着的窗一起退开平铺，点中一扇，它回到最前，其余退回原处。
    windowOverview({clamp,spring,ramp,lerp,mix},D,{at,pick,hold=1.15,to,from}){
      const {u,room,V}=D,open=at,click=at+hold,win=D.windows.get(pick);
      if(!win)throw Error("总览里没有这扇窗 "+pick);
      const goal=to?win.box(Array.isArray(to)?to:({front:V?[.05,.14,.9,.56]:[.21,.1,.58,.8],wide:V?[.035,.05,.93,.86]:[.1,.045,.8,.92]})[to]):null;
      let plan=null;
      const layout=()=>plan??=tiles([...D.compute(open-1e-4)].filter(([,p])=>p.opacity>.5).map(([id,p])=>({id,x:p.x,y:p.y,w:p.w*p.scale,h:p.h*p.scale})));
      // The tray steps aside and the windows take the whole room. A pane may
      // stretch a little to fill its place, since its content lays itself out.
      function tiles(list){
        const pad=(V?44:46)*u,gap=(V?40:42)*u,label=(V?98:90)*u,box={x:pad,y:D.top+26*u,w:room.w-2*pad,h:D.H-D.top-44*u};
        const seq=[...list].sort((a,b)=>V?(a.y+a.h/2)-(b.y+b.h/2):(a.x+a.w/2)-(b.x+b.w/2));let best=null;
        for(let mask=0;mask<1<<(seq.length-1);mask++){
          const rows=[[seq[0]]];seq.slice(1).forEach((w,i)=>mask>>i&1?rows.push([w]):rows.at(-1).push(w));
          const room1=(box.h-rows.length*label)/rows.length,sizes=rows.map(r=>{
            const sum=r.reduce((n,w)=>n+w.w/w.h,0),wide=box.w-(r.length-1)*gap;let h=Math.min(room1,wide/sum),grow=1,tall=1;
            grow=Math.min(1.05,Math.max(1,wide/(sum*h)));if(grow<=1.001)tall=Math.min(1.42,Math.max(1,room1/h));
            return r.map(w=>({id:w.id,w:w.w/w.h*h*grow,h:h*tall,fit:h*Math.sqrt(grow)/w.h}));
          });
          const area=sizes.flat().reduce((n,x)=>n+x.w*x.h,0),even=Math.min(...rows.map(r=>r.length))/Math.max(...rows.map(r=>r.length)),score=area*(.86+.14*even);
          if(!best||score>best.score)best={score,sizes};
        }
        const out=new Map(),used=best.sizes.reduce((n,r)=>n+r[0].h+label,0);let y=box.y+(box.h-used)/2;
        for(const r of best.sizes){let x=box.x+(box.w-r.reduce((n,p)=>n+p.w,0)-(r.length-1)*gap)/2;for(const p of r){out.set(p.id,{x,y,...p});x+=p.w+gap}y+=r[0].h+label}
        return out;
      }
      D.layers.push((t,pose)=>{
        const out=t<open?0:1,back=t-click-.05;
        if(goal&&back>0){const p=pose.get(pick),k=spring(back);Object.assign(p,mix(p,goal,k))}
        if(!out)return;
        const plan=layout();
        for(const [id,p] of pose){
          const tile=plan.get(id);if(!tile)continue;
          const near=Math.hypot(tile.x+tile.w/2-room.w/2,tile.y+tile.h/2-room.h/2)/Math.hypot(room.w,room.h);
          const a=spring(t-open-near*.10),b=back>0?spring(back-(id===pick?0:.035)):0,k=a*(1-b);
          p.fit=lerp(1,tile.fit,k);p.even=k;Object.assign(p,mix(p,tile,k));
          const chosen=id===pick?ramp(t,click-.20,.10)*(1-ramp(t,click+.02,.12)):0;
          p.label=ramp(t,open+.26,.2)*(1-ramp(t,click,.10));p.ring=chosen;p.lift=Math.max(p.lift,k*.35,id===pick?Math.sin(Math.PI*clamp(back/.5))*.9:0);
          const press=id===pick?ramp(t,click-.02,.06)*(1-ramp(t,click+.05,.10)):0,grow=1+.05*chosen-.022*press;
          p.x-=p.w*(grow-1)/2;p.y-=p.h*(grow-1)/2;p.scale*=grow;
          if(id===pick&&t>=click)p.z=900;
        }
      });
      D.activate(pick,click);
      D.frames.push(t=>{ // The room takes a step back with the windows.
        const k=spring(t-open)*(1-spring(t-click-.05));
        if(t>=open&&t<click+1)D.wall.style.transform=`scale(${1.06-.045*k})`;else if(t<open)D.wall.style.transform="scale(1.06)";else D.wall.style.transform="scale(1.06)";
        if(t>=open&&t<click+1.2)D.dock.el.style.transform=`translate3d(-50%,${k*(D.foot+30*u)}px,0)`;else if(D.dock.el.style.transform!=="translate3d(-50%,0,0)")D.dock.el.style.transform="translate3d(-50%,0,0)";
        D.wall.style.filter=k>.01?`saturate(${1+.18*k}) brightness(${1-(D.dark?.10:.02)*k})`:"";
      });
      // The hand arrives at the chosen window while the others are still settling.
      const mark=()=>{const r=layout().get(pick);return [r.x+r.w*.52,r.y+r.h*.56]};
      D.point(open-.05,from??(()=>{const [x,y]=mark();return [x+room.w*(x<room.w/2?.22:-.22),y+room.h*.2]}));D.point(click,mark,{click:true});
      const clock={start:open,peak:open+.13,click,settle:click+.55};
      return {clock,sounds:[{at:open+.13,sample:"silk-swipe",db:-21},{at:click,sample:"ctrl-key",db:-17}]};
    },
    // 从图标、搜索框或缩略图里长出来。close 时缩回去：指针自己去点最前那扇窗的收起键，挨着收的几扇只点一次。
    openWindow({clamp,spring,ramp,lerp},D,id,{at,from="dock:finder",close,to=from}){
      const w=D.windows.get(id);let a=null,b=null;
      D.activate(id,at);w.from=at;
      const icon=typeof from==="string"&&from.startsWith("dock:")?D.dock.items.findIndex(i=>i.id===from.slice(5)):-1;
      D.layers.push((t,pose)=>{
        const p=pose.get(id);if(t<at){p.opacity=0;return}
        a??=D.at(from,at);
        const tray=a.w<w.rect.w*.35,quad=(k1,k2,o,n)=>{ // four corners, top pair then bottom pair
          const e=(k,oy,ny)=>{const x0=lerp(o.x,n.x,k),x1=lerp(o.x+o.w,n.x+n.w,k),y=lerp(oy,ny,k);return [[x0,y],[x1,y]]};
          return [...e(k1,o.y,n.y),...e(k2,o.y+o.h,n.y+n.h)]};
        const full={x:p.x,y:p.y,w:p.w,h:p.h};
        if(tray&&t<at+.75)p.quad=quad(spring(t-at,14,.92),spring(t-at-.085,14.5,.90),a,full);
        const k=spring(t-at,12.5,.88),s=Math.max(.06,a.w/p.w),q={x:a.x+a.w/2-p.w*s/2,y:a.y+a.h/2-p.h*s/2};
        p.opacity=ramp(t,at,.10);p.lift=Math.max(p.lift,Math.sin(Math.PI*clamp((t-at)/.6))*.8);
        let S=lerp(s,1,k);p.x=lerp(q.x,p.x,k);p.y=lerp(q.y,p.y,k)-Math.sin(Math.PI*clamp(k))*30*D.u;
        if(close!==undefined&&t>=close){
          b??=D.at(to,close);const c=clamp((t-close)/.42),e=c*c*(3-2*c)*c**.35,r=Math.max(.05,b.w/p.w);
          p.x=lerp(p.x,b.x+b.w/2-p.w*r/2,e);p.y=lerp(p.y,b.y+b.h/2-p.h*r/2,e**1.25);S=lerp(S,r,e);p.opacity=1-ramp(t,close+.36,.08);
          if(tray){const q=(d)=>{const z=clamp((t-close-d)/.36);return z*z*(3-2*z)};p.quad=quad(q(.09),q(0),full,b);}
        }
        p.scale*=S;
      });
      if(icon>=0)D.bounces.push({icon,at});
      const sounds=[{at:at+.14,sample:"bubble-pop",db:-14}];if(close!==undefined)D.closing(id,close,sounds);
      return {clock:{start:at,peak:at+.14,settle:at+.55},sounds};
    },
    // 玻璃搜索框。打一句人话，回车，结果从框里散成窗口。
    spotlight({K,S,spring,ramp,css,make,glass},D,{at,text,enter,opens=[],hint=K.language.say("搜索","Search")}){
      const {u,W,H,V}=D,w=(V?.88:.60)*W,h=(V?132:140)*u,done=enter+.10;
      const el=make(D.over,{position:"absolute",left:(W-w)/2+"px",top:(V?.34:.36)*H+"px",width:w+"px",height:h+"px",borderRadius:h/2+"px",display:"flex",alignItems:"center",padding:`0 ${46*u}px`,gap:30*u+"px",
        ...glass(D.dark,1.3)});
      css(el,{boxShadow:el.style.boxShadow+`,0 ${36*u}px ${90*u}px rgba(6,14,30,${D.dark?.5:.22})`});
      const svg='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"><path d="M17 10A7 7 0 1 1 3 10A7 7 0 1 1 17 10M15.2 15.2L21 21"/></svg>';
      const mark=make(el,{width:54*u+"px",height:54*u+"px",flex:"none",opacity:.72});mark.innerHTML=svg;
      const field=make(el,{fontSize:(V?56:68)*u+"px",fontWeight:560,letterSpacing:"-.02em",whiteSpace:"nowrap"});
      const ghost=make(el,{position:"absolute",left:(46+54+30)*u+"px",fontSize:(V?56:68)*u+"px",fontWeight:450,opacity:.34});ghost.textContent=hint;
      // A long question is set smaller, never cut.
      if(K.language.latin(text)){const max=w-(46*2+54+30+8)*u,wide=K.language.em(text,{font:"-apple-system,sans-serif",weight:560,spacing:-.02})*(V?56:68)*u;if(wide>max)for(const e of [field,ghost])css(e,{fontSize:(V?56:68)*u*max/wide+"px"})}
      const typing=at+.34,dur=Math.max(.3,enter-.32-typing);
      D.frames.push(t=>{
        const k=spring(t-at,15,.82),out=ramp(t,done,.16),press=ramp(t,enter-.03,.05)*(1-ramp(t,enter+.03,.08));
        css(el,{display:t<at||out>=1?"none":"flex",opacity:ramp(t,at,.10)*(1-out),transform:`scale(${(.90+.10*k)*(1-.022*press)+.05*out})`});
        ghost.style.display=t<typing?"block":"none";
        K.authoring.renderLiveTyping(field,text,t,{start:typing,dur,caretUntil:enter,caretColor:"#0A84FF"});
      });
      opens.forEach((id,i)=>S.openWindow(D,id,{at:done+i*.07,from:{x:(W-w)/2+w*(.2+.6*i/Math.max(1,opens.length-1)),y:el.offsetTop,w:h,h}}));
      return {el,clock:{start:at,type:typing,enter,settle:done+.6},sounds:[{at:enter,sample:"enter-key",db:-15}]};
    },
    // 点一下缩略图，它浮起来给你看。fill 时指针去点右上角的放大键，才铺成整张桌面。
    quickLook({clamp,spring,ramp,lerp,css,make,mix},D,{from,el,at,ratio=1.5,close,fill,click=true}){
      const {u,W,H,room,V}=D,box=make(D.over,{position:"absolute",left:0,top:0,overflow:"hidden",display:"none",background:"#000"});box.dataset.windowActive="1";
      box.append(el);css(el,{position:"absolute",inset:0,width:"100%",height:"100%",objectFit:"cover"});
      const w=Math.min(room.w*(V?.92:.70),room.h*.90*ratio),h=w/ratio,mid={x:(W-w)/2,y:D.top+(room.h-h)/2,w,h},all={x:0,y:0,w:W,h:H};
      // The buttons come up as the hand gets near, the way they do on a real preview.
      const key=(at,right,d)=>{const s=64*u,e=make(box,{position:"absolute",[right?"right":"left"]:26*u+"px",top:26*u+"px",width:s+"px",height:s+"px",borderRadius:"50%",padding:s*.27+"px",color:"#fff",background:"rgba(20,26,40,.55)",boxShadow:"inset 0 0 0 1px rgba(255,255,255,.28)",backdropFilter:"blur(18px)",opacity:0,zIndex:9});
        e.innerHTML=`<svg viewBox="0 0 24 24" style="display:block" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>`;
        D.frames.push(t=>css(e,{opacity:ramp(t,at-.62,.2)*(1-ramp(t,at+.02,.10)),transform:`scale(${1-.14*ramp(t,at-.09,.05)*(1-ramp(t,at,.10))})`}));
        D.tap(at-.05,()=>({x:right?mid.x+mid.w-26*u-s:mid.x+26*u,y:mid.y+26*u,w:s,h:s}))};
      const spread=fill!==undefined&&fill-at>.9;
      if(spread){key(fill,true,"M14 3h7v7M21 3l-7.5 7.5M10 21H3v-7M3 21l7.5-7.5");D.restPointer(fill+.45)}
      if(close!==undefined&&close-at>.9)key(close,false,"M5 5l14 14M19 5L5 19");
      let a=null,b=null;const src=()=>typeof from==="function"?from():from;
      D.frames.push(t=>{
        if(t<at){css(box,{display:"none"});if(src() instanceof Element)src().style.visibility="";return}
        a??=D.at(from,at);
        const k=spring(t-at,12.5,.88);let r=mix(a,mid,k),round=lerp(12,26,k)*u,shade=clamp(k);
        if(fill!==undefined&&t>=fill){const f=spring(t-fill,9.5,.95);r=mix(mid,all,f);round*=1-clamp(f);shade=1-clamp(f)}
        if(close!==undefined&&t>=close){const c=spring(t-close,14,.95);b??=D.at(from,close+.5);r=mix(mid,b,c);round=lerp(26,12,c)*u;shade=1-clamp(c)}
        const gone=close!==undefined&&t>close+.5;
        css(box,{display:gone?"none":"block",width:r.w+"px",height:r.h+"px",transform:`translate3d(${r.x}px,${r.y}px,0)`,borderRadius:Math.max(0,round)+"px",
          boxShadow:`0 ${40*u*shade}px ${110*u*shade}px rgba(4,10,24,${.46*shade}),0 0 0 ${10*u*shade}px rgba(255,255,255,${.22*shade})`});
        if(src() instanceof Element)src().style.visibility=gone?"":"hidden";
      });
      if(click)D.tap(at-.12,from);
      return {el:box,clock:{start:at,peak:at+.14,settle:at+.55,fill},sounds:[{at:at+.14,sample:"bubble-pop",db:-14},...(spread?[{at:fill-.05,sample:"ctrl-key",db:-17}]:[]),...(fill!==undefined?[{at:fill+.16,sample:"silk-swipe",db:-21}]:[])]};
    },
    // 拖窗里的一个把手。apply(k) 同时改把手和它管的一切，手永远贴着把手。
    dragControl({K,clamp},D,{el,at,dur=1.2,apply}){
      // 手会先问一眼前后几刻在哪，问完要把东西放回这一刻
      let now=null;const start=at+.06,k=t=>K.ease.handPull(clamp((t-start)/dur)),mid=t=>{apply(k(t));const b=D.at(el,t);if(now!==null)apply(k(now));return [b.x+b.w/2,b.y+b.h/2]};
      D.point(at-.06,()=>mid(at-.06));D.point(start+dur+.03,()=>mid(start+dur+.03));
      D.holds.push({a:at-.02,b:start+dur+.02,at:mid,mode:"pointer"});
      D.frames.push(t=>{now=t;apply(k(t))});
      return {clock:{start:at,peak:start+dur*.4,settle:start+dur},sounds:[{at,sample:"ctrl-key",db:-17}]};
    },
    // 拎起一张图放进另一扇窗。落区先亮，松手后内容从落点铺开。
    dropFile({K,clamp,spring,ramp,lerp,css,make},D,{file,to,at,reveal,dur=.72}){
      const {u}=D,end=at+.06+dur;let a=null,b=null;
      const ghost=make(D.over,{position:"absolute",left:0,top:0,display:"none",borderRadius:14*u+"px",overflow:"hidden"}),copy=file.cloneNode(true);
      ghost.append(copy);css(copy,{position:"absolute",inset:0,width:"100%",height:"100%",margin:0});
      const glow=make(null,{position:"absolute",inset:10*u+"px",borderRadius:20*u+"px",border:`${5*u}px solid #0A84FF`,background:"rgba(10,132,255,.10)",opacity:0,zIndex:9});
      if(getComputedStyle(to).position==="static")to.style.position="relative";to.append(glow);
      const curve=K.ease.handPull,aim=()=>[b.x+b.w*.5,b.y+b.h*.55],grab=()=>[a.x+a.w*.5,a.y+a.h*.55];
      const know=()=>{a??=D.at(file,at);b??=D.at(to,end)};
      const spot=t=>{know();const k=curve(clamp((t-at-.06)/dur)),g=grab(),m=aim();return [lerp(g[0],m[0],k),lerp(g[1],m[1],k)-Math.sin(Math.PI*k)*46*u]};
      D.frames.push(t=>{
        if(reveal){know();const g=aim(),r=D.at(reveal,end),R=Math.hypot(Math.max(g[0]-r.x,r.x+r.w-g[0]),Math.max(g[1]-r.y,r.y+r.h-g[1])),k=K.ease.openUp(clamp((t-end)/.6));
          css(reveal,{visibility:t<end?"hidden":"visible",clipPath:k<1?`circle(${(k*R*1.04+a.w*.3*(1-k))*reveal.offsetWidth/Math.max(1,r.w)}px at ${(g[0]-r.x)*reveal.offsetWidth/Math.max(1,r.w)}px ${(g[1]-r.y)*reveal.offsetHeight/Math.max(1,r.h)}px)`:"none"})}
        if(t<at||t>end+.2){ghost.style.display="none";glow.style.opacity=0;return}
        know();const [x,y]=spot(t),up=ramp(t,at,.14)*(1-ramp(t,end,.14)),s=1+.07*up;
        css(ghost,{display:"block",width:a.w+"px",height:a.h+"px",transform:`translate3d(${x-a.w*.5}px,${y-a.h*.55}px,0) scale(${s*(1-.5*ramp(t,end,.18))})`,opacity:.94*(1-ramp(t,end,.16)),boxShadow:`0 ${26*u*up}px ${54*u*up}px rgba(6,14,30,.36)`});
        const inside=x>b.x&&x<b.x+b.w&&y>b.y&&y<b.y+b.h;
        glow.style.opacity=inside?clamp((t-at)/dur*2-.7)*(1-ramp(t,end,.14)):0;
      });
      D.holds.push({a:at,b:end,at:spot});
      const home=[...D.windows.values()].find(w=>w.el.contains(to));if(home)D.activate(home.id,end);
      D.point(at-.04,()=>{know();return grab()});D.point(end+.02,()=>{know();return aim()});
      return {clock:{start:at,peak:at+.06+dur*.4,drop:end,settle:end+.6},sounds:[{at:at,sample:"ctrl-key",db:-17},{at:end,sample:"card-land",db:-11}]};
    }
  }
});
