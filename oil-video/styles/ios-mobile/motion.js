// iOS 风格。没有鼠标，只有手指。画面黏在指头上，拽多少走多少，松手才决定去留。
OilStyle.define({
  id:"ios-mobile",
  signature:"pull",
  // 新工程从这几样起步，见 node kit/oil.mjs new --style
  start:{open:'S.device(document.body, {time:"9:41"})',into:"D.el"},
  defaults:{"canvas.createOSCursor":{variant:"ipados-dot"},"titles.create":{mode:"rise"}},
  shared(K){
    const {clamp,lerp}=K,INK="#0f1115",SOFT="#7b8190";
    const css=(el,s)=>{Object.assign(el.style,s);return el};
    const make=(parent,s,tag="div")=>{const el=document.createElement(tag);css(el,{boxSizing:"border-box",...s});parent?.append(el);return el};
    const spring=(t,w=13,z=.8)=>{if(t<=0)return 0;const d=w*Math.sqrt(1-z*z);return 1-Math.exp(-z*w*t)*(Math.cos(d*t)+z*w/d*Math.sin(d*t))};
    const ramp=(t,a,d)=>{const u=clamp((t-a)/d);return u*u*(3-2*u)};
    // 手指先使上劲，再拉开，越拉越沉。
    const tug=u=>{u=clamp(u);const v=(u<.24?u*u/.48:u-.12)/.88;return 1-(1-v)**2.1};
    const settle=u=>{u=clamp(u);return u*u*(3-2*u)};
    const mix=(a,b,k)=>({x:lerp(a.x,b.x,k),y:lerp(a.y,b.y,k),w:lerp(a.w,b.w,k),h:lerp(a.h,b.h,k)});
    return {clamp,lerp,css,make,spring,ramp,tug,settle,mix,INK,SOFT};
  },
  parts:{
    // 一整块屏幕。竖着是手机，横着是平板，没有外壳。
    device({K,clamp,lerp,css,make,spring,ramp,mix,INK},host=document.body,{time="9:41",tone="light",paper=tone==="dark"?"#0b0c10":"#ffffff",cursor:dye}={}){
      const W=innerWidth,H=innerHeight,V=H>W,u=V?W/1080:Math.min(W/1920,H/1080);
      const el=make(host,{position:"absolute",inset:0,overflow:"hidden",background:paper,color:tone==="dark"?"#fff":INK,fontFamily:'-apple-system,BlinkMacSystemFont,"SF Pro Display","PingFang SC","Noto Sans SC",sans-serif',fontWeight:600,letterSpacing:"-.015em"});el.style.setProperty("--u",u+"px");
      const bar=make(el,{position:"absolute",left:0,right:0,top:0,height:(V?104:70)*u+"px",padding:`0 ${(V?66:50)*u}px`,display:"flex",alignItems:"center",justifyContent:"space-between",fontSize:(V?42:32)*u+"px",fontWeight:700,zIndex:70,fontVariantNumeric:"tabular-nums"}),clock=make(bar,{});clock.textContent=time;
      const right=make(bar,{});right.innerHTML=`<svg viewBox="0 0 92 30" style="display:block;height:${(V?32:25)*u}px" fill="currentColor"><rect x="0" y="17" width="6" height="10" rx="2"/><rect x="9" y="12" width="6" height="15" rx="2"/><rect x="18" y="7" width="6" height="20" rx="2"/><rect x="27" y="2" width="6" height="25" rx="2"/><rect x="45" y="3" width="40" height="23" rx="7" fill="none" stroke="currentColor" stroke-width="2.600"/><rect x="49" y="7" width="25" height="15" rx="3.500"/><rect x="87.500" y="11" width="3" height="8" rx="1.500"/></svg>`;
      const pill=make(el,{position:"absolute",left:"50%",bottom:16*u+"px",width:(V?360:400)*u+"px",height:11*u+"px",borderRadius:9*u+"px",transform:"translateX(-50%)",background:"currentColor",opacity:.85,zIndex:71});
      const pages=new Map(),frames=[],touches=[],scrolls=new Map(),notes=[];
      const pool=[0,1].map(()=>make(el,{position:"absolute",left:0,top:0,width:112*u+"px",height:112*u+"px",margin:`${-56*u}px 0 0 ${-56*u}px`,borderRadius:"50%",background:dye?`color-mix(in srgb,${dye} 62%,transparent)`:"rgba(255,255,255,.42)",boxShadow:`inset 0 0 0 ${5*u}px ${dye&&K.canvas.edgeOf?.(dye)||"rgba(255,255,255,.95)"},0 0 0 ${2.500*u}px rgba(20,24,34,.30),0 ${10*u}px ${26*u}px rgba(20,24,34,.30)`,zIndex:95,display:"none"}));pool.forEach(p=>p.dataset.oilCursor="1");
      const full={x:0,y:0,w:W,h:H};
      const D={el,bar,clock,pill,W,H,V,u,full,pages,frames,touches,scrolls,tone,safe:{top:(V?104:70)*u,bottom:(V?64:48)*u},
        // 一次触摸，从 a 到 b，手指在 at(t)。
        touch(a,b,at){touches.push({a,b,at});return D},
        // 某样东西这一秒在屏幕哪里。滚动和页面位置都算进去。
        at(x,t){if(typeof x==="function")x=x(t);if(typeof x==="string"){const p=pages.get(x);if(!p)throw Error("没有这一页 "+x);return D.box(p,t)}if(!(x instanceof Element))return Array.isArray(x)?{x:x[0],y:x[1],w:0,h:0}:x;
          const page=[...pages.values()].find(p=>p.el.contains(x)),root=page?page.inner:el;let a=0,b=0,e=x;while(e&&e!==root){a+=e.offsetLeft;b+=e.offsetTop;e=e.offsetParent}
          const s=[...scrolls.values()].find(s=>s.el.contains(x)&&s.el!==x);if(s)b-=D.scrollAt(s,t);
          if(!page)return {x:a,y:b,w:x.offsetWidth,h:x.offsetHeight};const r=D.box(page,t),k=r.w/W;return {x:r.x+a*k,y:r.y+b*k,w:x.offsetWidth*k,h:x.offsetHeight*k}},
        scrollAt(s,t){let y=0;for(const m of s.moves){if(t<m.a)break;const d=m.to-y;if(t<m.b)y+=d*m.part*settle_((t-m.a)/(m.b-m.a));else{const v=1-(1-m.part)*Math.exp(-(t-m.b)*m.slow);y+=d*v+(m.bump?Math.sin(clamp((t-m.b)/.5)*Math.PI)*m.bump*Math.exp(-(t-m.b)*5):0)}}return y},
        // 一页此刻的框：从来处长出来，被手拽着走，松手弹回或收走。
        box(p,t){
          if(p.base)return full;let r=null,open=null;
          for(const e of p.moves){if(t<e.at)break;
            if(e.kind==="open"){const a=e.from?D.at(e.from,t):{x:W*.5,y:H,w:W*.2,h:H*.2};open=e;r=mix(a,full,spring(t-e.at,11.5,.86))}
            else{const f=e.shape(Math.min(t,e.end));if(t<e.end)r=f;else if(e.release==="stay")r=mix(f,full,spring(t-e.end,12,.62));else{const a=e.to?D.at(e.to,t):open?.from?D.at(open.from,t):{x:W*.5-W*.1,y:H*1.05,w:W*.2,h:H*.2};r=mix(f,a,spring(t-e.end,12.500,.88))}}}
          return r??{x:0,y:H*1.2,w:W,h:H}},
        gone(p,t){const e=p.moves.findLast(e=>t>=e.at);return !p.base&&(!e||e.kind==="pull"&&e.release==="back"&&t>e.end+.62)},
        amount(p,t){const r=D.box(p,t);return clamp((r.w/W-.2)/.8)},
        render(t){
          let above=0;const list=[...pages.values()];
          for(let i=list.length-1;i>=0;i--){const p=list[i],off=D.gone(p,t);css(p.el,{display:off?"none":"block"});if(off){for(const e of p.moves)if(e.from instanceof Element)e.hidden=false;continue}
            const r=D.box(p,t),k=r.w/W,free=clamp((1-k)*7),last=p.moves.findLast(e=>t>=e.at),ends=last&&(last.kind==="open"||last.release==="back")?last:null,home=ends?.kind==="open"?ends.from:ends?p.moves.find(e=>e.kind==="open")?.from:null;
            const back=1-above*.07;css(p.el,{transform:`translate3d(${p.base?W*(1-back)/2:r.x}px,${p.base?H*(1-back)/2:r.y}px,0)`,width:(p.base?W*back:r.w)+"px",height:(p.base?H*back:r.h)+"px",borderRadius:(p.base?above*50*u:lerp(0,(V?86:60)*u,free)*Math.min(1,.45+k*.55))+"px",boxShadow:p.base?"none":`0 ${40*u*free}px ${110*u*free}px rgba(14,18,30,${.34*free})`,zIndex:10+i});
            css(p.inner,{transform:`scale(${p.base?back:k})`});
            // Near its thumbnail the page is only its picture, so the two meet as one thing.
            if(p.cover){const go=ends&&(ends.kind==="open"?t-ends.at:t-ends.end),c=!ends||go<0?0:ends.kind==="open"?1-ramp(go,.05,.15):ramp(go,.02,.11);css(p.cover,{opacity:clamp(c),display:c>.01?"block":"none"})}
            if(home instanceof Element)home.style.visibility="hidden";
            // The page behind steps back while this one is up, and is home again before it lands.
            if(!p.base)above=Math.max(above,clamp((k-.35)/.65)*(ends?ends.kind==="open"?clamp(spring(t-ends.at,11.5,.95)):t>ends.end?1-clamp(spring(t-ends.end,14,.98)):1:1))}
          for(const p of list)for(const e of p.moves)if(e.from instanceof Element)e.from.style.visibility=D.gone(p,t)?"":"hidden";
          for(const s of scrolls.values())s.el.style.transform=`translate3d(0,${-D.scrollAt(s,t)}px,0)`;
          for(const f of frames)f(t);
          const front=list.findLast(p=>!D.gone(p,t)),topmost=front&&D.amount(front,t)>.9?front:list[0],dark=(topmost?.tone??tone)==="dark";
          // The clock reads the picture under it.
          if(topmost?.shade&&topmost.dark===undefined&&topmost.shade.complete&&topmost.shade.naturalWidth){const c=document.createElement("canvas");c.width=c.height=8;const g=c.getContext("2d"),m=topmost.shade;g.drawImage(m,0,0,m.naturalWidth*.6,m.naturalHeight*.2,0,0,8,8);const d=g.getImageData(0,0,8,8).data;let n=0;for(let i=0;i<256;i+=4)n+=.3*d[i]+.59*d[i+1]+.11*d[i+2];topmost.dark=n/64<120}
          const over=dark||topmost?.dark;css(clock,{color:over?"#fff":INK});css(right,{color:dark||over&&V?"#fff":INK});css(pill,{color:dark?"#fff":INK});
          pool.forEach((e,i)=>{const now=touches.filter(q=>t>=q.a-.10&&t<q.b+.22).sort((a,b)=>a.a-b.a)[i];if(!now){e.style.display="none";return}const [x,y]=now.at(clamp(t,now.a,now.b)),on=ramp(t,now.a-.10,.10),off=ramp(t,now.b,.20);css(e,{display:"block",opacity:on*(1-off),transform:`translate3d(${x}px,${y}px,0) scale(${lerp(1.5,1,on)-.12*Math.sin(Math.PI*clamp((t-now.a+.02)/.18))+.45*off})`})})
        }};
      const settle_=u=>{u=clamp(u);return u*u};
      // 叼走、甩开、点一下、扫过：D.tow(元素,{t,to})、D.toss、D.poke、D.graze，都是一根手指做的
      if(K.acting)Object.assign(D,K.acting.verbs({outside:([x,y])=>x<0||y<0||x>innerWidth||y>innerHeight,layer:el,box:(n,t)=>D.at(n,t),u,say:b=>touches.push({get a(){return b.t},get b(){return b.until},at:t=>b.to(t)}),each:f=>frames.push(f),
        at:q=>{const h=touches.findLast(h=>q>=h.a&&q<=h.b);return h&&h.at(q)}}));
      return D;
    },
    // 一页。base 是最底下那页。照片和小画面放 photo，进出时它会和缩略图接上。
    page({make,css},D,{id,base=false,tone=D.tone,paper=tone==="dark"?"#0b0c10":"#ffffff",body="",photo,open=false}={}){
      const el=make(D.el,{position:"absolute",left:0,top:0,width:D.W+"px",height:D.H+"px",overflow:"hidden",background:paper,color:tone==="dark"?"#fff":"#0f1115",display:base?"block":"none"}),inner=make(el,{position:"absolute",left:0,top:0,width:D.W+"px",height:D.H+"px",transformOrigin:"0 0"});inner.innerHTML=body;
      let cover=null;if(photo){cover=make(el,{position:"absolute",inset:0,width:"100%",height:"100%",objectFit:"cover",zIndex:5,display:"none"},"img");cover.src=photo}
      const p={id,el,inner,base,tone,cover,moves:open?[{kind:"open",at:-99,from:null}]:[]};D.pages.set(id,p);return p;
    },
    // 首页：一个大标题，下面是能点开的卡片。每张卡自带一页详情。
    album({K,S,make,css,clamp,ramp,SOFT},D,{title,items,note="",cols}){
      const {u,W,H,V,safe}=D,base=S.page(D,{id:"home",base:true}),mx=(V?56:90)*u,wrap=make(base.inner,{position:"absolute",left:0,right:0,top:0}),head=make(wrap,{padding:`${safe.top+(V?56:26)*u}px ${mx}px ${(V?40:28)*u}px`,fontSize:(V?124:100)*u+"px",fontWeight:800,letterSpacing:"-.045em",lineHeight:1.1});head.textContent=title;if(note){const n=make(head,{fontSize:(V?48:42)*u+"px",fontWeight:600,letterSpacing:"-.01em",color:SOFT,marginTop:12*u+"px",lineHeight:1.35});n.textContent=note}
      const n=cols??(V?(items.length>4?2:1):Math.min(items.length,3)),gap=(V?34:36)*u,cw=(W-2*mx-gap*(n-1))/n,grid=make(wrap,{position:"relative",margin:`0 ${mx}px`,display:"grid",gridTemplateColumns:`repeat(${n},${cw}px)`,gap:gap+"px",paddingBottom:120*u+"px"}),ch=V?(n===1?Math.min(cw*.72,(H-head.offsetHeight-safe.bottom-gap*items.length)/Math.min(items.length,3)):cw*1.24):Math.max(300*u,Math.min(cw*1.35,(H-head.offsetHeight-70*u-gap*(Math.ceil(items.length/n)-1))/Math.ceil(items.length/n)));
      const cards=new Map(items.map(it=>{
        const c=make(grid,{position:"relative",height:ch+"px",borderRadius:(V?52:44)*u+"px",overflow:"hidden",background:it.color??"#eef1f7",boxShadow:`0 ${14*u}px ${44*u}px rgba(20,26,44,.13)`}),art=make(c,{position:"absolute",inset:0});if(it.photo){const m=make(art,{width:"100%",height:"100%",objectFit:"cover",display:"block"},"img");m.src=it.photo}else if(it.art instanceof Element)art.append(it.art);else if(it.art){art.innerHTML=it.art;const s=art.firstElementChild;if(s)css(s,{width:"100%",height:"100%",display:"block"})}
        // Photos carry white words on a soft shade. Drawn cards keep their colours clean and wear a label.
        const lit=!!it.photo,cap=make(c,lit?{position:"absolute",left:0,right:0,bottom:0,padding:`${90*u}px ${40*u}px ${32*u}px`,color:"#fff",background:`linear-gradient(transparent,${it.color??"rgba(8,12,24,.7)"})`}:{position:"absolute",left:26*u+"px",bottom:26*u+"px",padding:`${14*u}px ${30*u}px ${16*u}px`,borderRadius:30*u+"px",background:"#fff",color:"#0f1115"}),a=make(cap,{fontSize:(lit?(V?(n===1?72:56):60):(V?56:52))*u+"px",fontWeight:760,letterSpacing:"-.03em",lineHeight:1.15});a.textContent=it.title;const b=it.note?make(cap,{fontSize:(V?42:38)*u+"px",fontWeight:600,marginTop:4*u+"px",opacity:lit?.92:.6}):null;if(b)b.textContent=it.note;
        // 详情：竖屏上图下字，横屏左图右字。
        const page=S.page(D,{id:it.id,tone:it.tone??"light"}),pic=make(page.inner,V?{position:"absolute",left:0,right:0,top:0,height:.68*H+"px",overflow:"hidden",background:it.color??"#eef1f7"}:{position:"absolute",left:0,top:0,bottom:0,width:.62*W+"px",overflow:"hidden",background:it.color??"#eef1f7"});if(it.photo){const m=make(pic,{width:"100%",height:"100%",objectFit:"cover",display:"block",transformOrigin:"0 0"},"img");m.src=it.photo;page.shade=m}else if(it.scene){pic.innerHTML=it.scene;const s=pic.firstElementChild;if(s)css(s,{width:"100%",height:"100%",display:"block"})}
        const text=make(page.inner,V?{position:"absolute",left:mx+"px",right:mx+"px",top:.68*H+50*u+"px"}:{position:"absolute",left:.62*W+62*u+"px",right:44*u+"px",top:0,bottom:0,display:"flex",flexDirection:"column",justifyContent:"center"}),h=make(text,{fontSize:(V?116:150)*u+"px",fontWeight:800,letterSpacing:"-.045em",lineHeight:1.12});h.textContent=it.title;if(K.language.latin(it.title)){const size=(V?116:150)*u,room=V?W-2*mx:.38*W-106*u,word=Math.max(...it.title.split(/\s+/).map(w=>K.language.em(w,{font:"-apple-system,sans-serif",weight:800,spacing:-.045})))*size;if(word>room)h.style.fontSize=size*room/word+"px"}const say=make(text,{fontSize:(V?64:76)*u+"px",fontWeight:600,lineHeight:1.36,marginTop:26*u+"px",letterSpacing:"-.02em"});say.innerHTML=it.text??"";
        // The shrinking page ends as an exact copy of its card.
        const copy=c.cloneNode(true);css(copy,{position:"absolute",inset:0,width:"100%",height:"100%",borderRadius:0,boxShadow:"none",zIndex:5,display:"none"});page.el.append(copy);page.cover=copy;page.dark=it.dark;
        return [it.id,{...it,el:c,art,cap,name:a,sub:b,page,pic,head:h,say}]}));
      const s={el:wrap,moves:[],max:()=>Math.max(0,wrap.offsetHeight-H)};D.scrolls.set("home",s);D.cards=cards;return {base,cards,scroll:s};
    },
    // 竖着一屏一屏翻的小视频。draw(el,t) 让画面自己动。
    feed({S,make,css},D,{id="feed",clips,open=false}){
      const {u,W,H,V}=D,page=S.page(D,{id,tone:"dark",open}),roll=make(page.inner,{position:"absolute",left:0,right:0,top:0});
      const list=clips.map((c,i)=>{const b=make(roll,{position:"absolute",left:0,top:i*H+"px",width:W+"px",height:H+"px",overflow:"hidden",background:c.color??"#111"});if(c.photo){const m=make(b,{width:"100%",height:"100%",objectFit:"cover",display:"block"},"img");m.src=c.photo}
        const stage=make(b,{position:"absolute",inset:0}),cap=make(b,{position:"absolute",left:(V?60:90)*u+"px",right:(V?60:90)*u+"px",bottom:(V?150:96)*u+"px",color:c.ink??"#fff",fontSize:(V?92:92)*u+"px",fontWeight:800,letterSpacing:"-.04em",lineHeight:1.14});cap.textContent=c.title;
        if(c.draw)D.frames.push(t=>{if(b.getBoundingClientRect().bottom>-20)c.draw(stage,t)});return b});
      const s={el:roll,moves:[],max:()=>(clips.length-1)*H};D.scrolls.set(id,s);return {page,list,scroll:s};
    },
    // 从下面拉上来的一张纸。
    sheet({K,make,css,clamp,spring,lerp,SOFT},D,{id="sheet",over,title="",rows=[],body="",half=.5}){
      const {u,W,H,V}=D,host=over?D.pages.get(over).inner:D.el,w=V?W:.40*W,left=V?0:W-w,full=V?.90*H:H-40*u,rest=V?H*half:full,box=make(host,{position:"absolute",left:left+"px",top:0,width:w-(V?0:28*u)+"px",height:full+60*u+"px",borderRadius:(V?64:48)*u+"px",background:"rgba(255,255,255,.96)",color:"#0f1115",boxShadow:`0 ${-10*u}px ${80*u}px rgba(14,18,30,.22)`,padding:`${22*u}px ${(V?52:44)*u}px`,zIndex:30,display:"none"});
      make(box,{width:96*u+"px",height:11*u+"px",borderRadius:9*u+"px",background:"#c9cedb",margin:`0 auto ${(V?40:26)*u}px`});if(title)make(box,{fontSize:(V?84:72)*u+"px",fontWeight:800,letterSpacing:"-.04em",lineHeight:1.15,marginBottom:30*u+"px"}).textContent=title;if(body)make(box,{fontSize:54*u+"px",lineHeight:1.4}).innerHTML=body;
      const map=new Map(rows.map(r=>{const o=make(box,{position:"relative",height:(V?168:140)*u+"px",marginBottom:22*u+"px",borderRadius:40*u+"px",overflow:"hidden",background:r.color??"#1fbf5c"}),done=make(o,{position:"absolute",left:0,top:0,bottom:0,display:"flex",alignItems:"center",paddingLeft:44*u+"px",color:"#fff",fontSize:54*u+"px",fontWeight:760});done.textContent=r.action??K.language.say("好了","Done");const f=make(o,{position:"absolute",inset:0,borderRadius:"inherit",background:"#f1f4fa",display:"flex",alignItems:"center",gap:28*u+"px",padding:`0 ${40*u}px`,fontSize:(V?62:54)*u+"px",fontWeight:700});if(r.icon){const i=make(f,{width:(V?96:80)*u+"px",height:(V?96:80)*u+"px",flex:"none",borderRadius:24*u+"px",overflow:"hidden"});i.innerHTML=r.icon;const s=i.firstElementChild;if(s)css(s,{width:"100%",height:"100%",display:"block"})}make(f,{},"span").textContent=r.text;return [r.id,{...r,el:o,face:f,done,moves:[]}]}));
      const s={id,el:box,rows:map,moves:[],w,left,host,stop:{close:H+80*u,half:H-rest,full:V?H-full:20*u},y(t){let y=s.stop.close;for(const m of s.moves){if(t<m.a)break;const d=s.stop[m.to]-y;y+=t<m.b?d*m.part*((t-m.a)/(m.b-m.a)):d*(m.part+(1-m.part)*spring(t-m.b,13,.82))}return y}};
      D.frames.push(t=>{const y=s.y(t);css(box,{display:y>H+20*u?"none":"block",transform:`translate3d(0,${y}px,0)`});for(const r of map.values()){let x=0,gone=0;for(const m of r.moves){if(t<m.a)break;const dx=m.far*w;if(t<m.b)x=dx*(1-(1-(t-m.a)/(m.b-m.a))**2);else if(m.keep){x=lerp(dx,w,spring(t-m.b,14,.95));gone=clamp((t-m.b)/.12)}else x=dx*(1-spring(t-m.b,13,.58))}css(r.face,{transform:`translate3d(${x}px,0,0)`});css(r.done,{opacity:clamp(x/(w*.18)),transform:`translateX(${Math.min(0,x*.35-50*u)}px)`})}});
      (D.sheets??=new Map()).set(id,s);return s;
    }
  },
  moves:{
    // 拽住任何东西：先使劲，越拉越沉，停住犹豫，松手才定。apply(k,t) 里 0 是原样，1 是成了；手指贴着 from 到 to 这条线走。
    // release 写 back 弹回原样，写 go 顺势成事，写 hold 就一直按着。
    tug({clamp,lerp,spring,tug},D,{at,from,to,far=.55,dur=.7,hold=.35,release="back",apply}){
      const a=D.at(from,at),b=D.at(to,at),end=at+dur+hold,p=[a.x+a.w/2,a.y+a.h/2],q=[b.x+b.w/2,b.y+b.h/2];
      const k=t=>{if(t<=at)return 0;const h=far*tug((t-at)/dur),w=clamp((t-at-dur)/.2),pull=h+w*(t<end?1:0)*far*(.018*Math.sin((t-at-dur)*8.5)+.012*Math.sin((t-at-dur)*3.1));if(t<end||release==="hold")return pull;
        const s=spring(t-end,release==="go"?12:13,release==="go"?.9:.6);return release==="go"?lerp(far,1,s):far*(1-s)};
      D.touch(at,release==="hold"?1e6:end,t=>{const v=k(Math.min(t,end-1e-4));return [lerp(p[0],q[0],v),lerp(p[1],q[1],v)]});
      D.frames.push(t=>apply(k(t),t));
      return {k,clock:{start:at,peak:end,settle:release==="hold"?end:end+.6},sounds:[{at:at+dur*.5,sample:"silk-pan",db:-24},...(release==="hold"?[]:[{at:end+.1,...(release==="go"?{type:"card-lift"}:{sample:"card-land"}),db:-19}])]};
    },
    // 招牌：手指从边上拽住这一页，画面黏着指头走，后面那层露出来。松手，要么弹回来，要么收走。
    pull({clamp,lerp,tug,settle},D,id,{at,edge="left",far=.42,release="stay",dur=.62,hold=.16,to}){
      const {W,H,u,V}=D,p=D.pages.get(id);if(!p)throw Error("没有这一页 "+id);
      const end=at+dur+hold,go=release==="back"?Math.max(far,.5):far,start=edge==="left"?[26*u,H*(V?.56:.58)]:edge==="bottom"?[W*.5,H-24*u]:[W*.5,H*.16],goal=edge==="left"?[W*go*1.05,start[1]+H*.03]:edge==="bottom"?[W*(V?.55:.53),H*(1-go*.95)]:[W*.54,H*(.16+go*.8)];
      const hand=t=>{const k=tug((t-at)/dur),j=t>at+dur?Math.sin((t-at-dur)*9)*7*u:0;return [lerp(start[0],goal[0],k)+j,lerp(start[1],goal[1],k)+j*.5]};
      // The page shrinks around the very spot the finger holds.
      const shape=t=>{const [x,y]=hand(t),k=tug((t-at)/dur)*go,s=edge==="bottom"?clamp((y/H-.075*Math.min(1,k*3))/(start[1]/H),.2,1):1-k*.62,gx=start[0]/W,gy=start[1]/H;return {x:x-W*s*gx,y:y-H*s*gy,w:W*s,h:H*s}};
      p.moves.push({kind:"pull",at,end,release,shape,to});p.moves.sort((a,b)=>a.at-b.at);D.touch(at,end,hand);
      return {clock:{start:at,peak:end,settle:end+.6},sounds:[{at:at+dur*.5,sample:"silk-pan",db:-24},{at:end+(release==="stay"?.12:.2),...(release==="stay"?{sample:"card-land"}:{type:"card-lift"}),db:-19}]};
    },
    // 点一下小图，它自己长成整页。
    openPage({ramp,css},D,id,{at,from=D.cards?.get(id)?.el}){
      const p=D.pages.get(id);if(!p)throw Error("没有这一页 "+id);p.moves.push({kind:"open",at:at+.07,from});p.moves.sort((a,b)=>a.at-b.at);
      const mid=()=>{const b=D.at(from,at);return [b.x+b.w*.56,b.y+b.h*.56]};D.touch(at-.02,at+.07,mid);
      if(from instanceof Element)D.frames.push(t=>{if(t>=at-.05&&t<at+.07)from.style.scale=String(1-.04*ramp(t,at-.05,.10));else if(t<at+.2)from.style.scale=""});
      return {clock:{start:at,peak:at+.2,settle:at+.65},sounds:[{at,type:"pointer-click",db:-18},{at:at+.2,sample:"silk-pan",db:-23}]};
    },
    // 手指一拨，页面顺着惯性滑过去。小视频里就是翻到下一条。
    flick({clamp,lerp},D,{at,to,on=D.scrolls.keys().next().value,x=.62}){
      const s=D.scrolls.get(on),{W,H,u}=D;if(!s)throw Error("没有能滑的 "+on);const paged=on!=="home",goal=paged?to*H:Math.min(s.max(),to instanceof Element?Math.max(0,to.offsetTop-H*.2):typeof to==="string"?Math.max(0,D.cards.get(to).el.offsetTop+D.cards.get(to).el.offsetParent.offsetTop-H*.24):to),y0=D.scrollAt(s,at),d=goal-y0,drag=.22,part=clamp(Math.min(.46,H*.34/Math.max(1,Math.abs(d))),.1,.46);
      s.moves.push({a:at,b:at+drag,to:goal,part,slow:2*part/drag/(1-part),bump:0});s.moves.sort((a,b)=>a.a-b.a);const y=d>0?.72:.36;D.touch(at,at+drag,t=>{const k=clamp((t-at)/drag);return [W*x,H*y-d*part*k*k]});
      return {clock:{start:at,peak:at+drag,settle:at+.7},sounds:[{at:at+drag,sample:"silk-pan",db:-23}]};
    },
    // 两个手指撑开照片，凑近看一处。松手可以弹回原样。
    pinch({clamp,lerp,spring,tug,css},D,{at,on,x=.5,y=.5,zoom=3,dur=.7,until}){
      const c=typeof on==="string"?D.cards.get(on).pic:on,inner=c.firstElementChild;const w=()=>c.offsetWidth,h=()=>c.offsetHeight,rest=until??1e9,end=at+dur,u=D.u;css(inner,{transformOrigin:"0 0"});
      D.frames.push(t=>{const k=t<end?tug((t-at)/dur):1-(t>=rest?spring(t-rest,12,.8):0),s=1+(zoom-1)*Math.max(0,k),W=w(),H=h(),m=clamp(k),px=lerp(x*W,W*.5,m),py=lerp(y*H,H*.5,m),X=clamp(px-x*W*s,W-W*s,0),Y=clamp(py-y*H*s,H-H*s,0);inner.style.transform=t<at?"":`translate3d(${X}px,${Y}px,0) scale(${s})`});
      const mid=t=>{const b=D.at(c,at),m=tug((t-at)/dur);return [b.x+lerp(x*b.w,b.w*.5,m),b.y+lerp(y*b.h,b.h*.5,m)]};for(const q of [-1,1])D.touch(at,end+.12,t=>{const [a,b]=mid(t),r=lerp(58,245,tug((t-at)/dur))*u;return [a+q*r*.80,b-q*r*.60]});
      return {clock:{start:at,peak:at+dur*.5,settle:end},sounds:[{at:at+dur*.5,sample:"silk-pan",db:-23}]};
    },
    // 拽着把手把纸拉到 half / full，或推下去 close。
    dragSheet({clamp,lerp},D,id,{at,to="half",dur=.4}){
      const s=D.sheets?.get(id);if(!s)throw Error("没有这张纸 "+id);const y0=()=>s.y(at),part=.62,b=at+dur;s.moves.push({a:at,b,to,part});s.moves.sort((a,b)=>a.a-b.a);let from=null;
      D.touch(at,b,t=>{from??=Math.min(y0(),D.H-46*D.u);const d=(s.stop[to]-from)*part*clamp((t-at)/dur);return [s.left+s.w*.5,from+34*D.u+d]});
      return {clock:{start:at,peak:b,settle:b+.4},sounds:[{at:b,...(to==="close"?{type:"card-lift",db:-20}:{sample:"card-land",db:-14})}]};
    },
    // 把一行往右划。划过一半松手就算做完，不够就弹回来。
    swipeRow({clamp,lerp},D,{at,sheet="sheet",row,done=true,dur=.42}){
      const s=D.sheets.get(sheet),r=s.rows.get(row);if(!r)throw Error("没有这一行 "+row);const far=done?.62:.30,b=at+dur;r.moves.push({a:at,b,far,keep:done});
      D.touch(at,b,t=>{const q=1-(1-clamp((t-at)/dur))**2;return [s.left+s.w*(.14+far*q),s.y(t)+r.el.offsetTop+r.el.offsetHeight*.52]});
      return {clock:{start:at,peak:b,settle:b+.35,done:b+.1},sounds:[{at:b,sample:done?"bubble-pop":"card-land",db:-13}]};
    },
    // 顶上掉下来一条通知。结论也可以这么说。
    notice({make,css,spring,ramp},D,{at,title,text="",icon="",until=1e9,tone="light"}){
      const {u,W,V}=D,w=V?W-56*u:1080*u,b=make(D.el,{position:"absolute",left:(W-w)/2+"px",top:(V?112:60)*u+"px",width:w+"px",borderRadius:(V?58:50)*u+"px",padding:`${(V?40:32)*u}px ${44*u}px`,display:"none",alignItems:"center",gap:34*u+"px",background:"rgba(255,255,255,.94)",color:"#0f1115",boxShadow:`0 ${26*u}px ${90*u}px rgba(14,18,30,.30)`,zIndex:80});
      if(icon){const i=make(b,{width:132*u+"px",height:132*u+"px",borderRadius:34*u+"px",overflow:"hidden",flex:"none"});i.innerHTML=icon;const s=i.firstElementChild;if(s)css(s,{width:"100%",height:"100%",display:"block"})}const c=make(b,{});make(c,{fontSize:(V?74:70)*u+"px",fontWeight:800,letterSpacing:"-.035em",lineHeight:1.15}).textContent=title;if(text)make(c,{fontSize:(V?50:46)*u+"px",fontWeight:600,marginTop:8*u+"px",color:"#4b5160"}).textContent=text;
      D.frames.push(t=>{const k=spring(t-at,13,.7),o=spring(t-until,14,.95);css(b,{display:t<at||o>.99?"none":"flex",transform:`translate3d(0,${-(1-k+o)*(b.offsetHeight+160*u)}px,0) scale(${.92+.08*Math.min(1,k)})`})});
      return {el:b,clock:{start:at,peak:at+.14,settle:at+.55},sounds:[{at:at+.14,sample:"bubble-pop",db:-11}]};
    }
  }
});
