// Scene handoffs chosen by how two shots relate, not by look.
// The caller names who becomes whom and the instant of the main accent:
//   OilKit.cuts.yank(sceneA, sceneB, t, { from: ".cup", to: ".cup", at: 3.2 })
//   OilKit.cuts.beats("yank", { at: 3.2 })  ->  absolute times for sound
// A style decides what may move. Hand its motion.handoffs over once per page:
//   OilKit.cuts.use(style.values.motion.handoffs)
// Both scenes stay live and untouched. Clones perform the seam, then leave.
(function(root){
  "use strict";
  const kit=root.OilKit;
  if(!kit?.contact)throw Error("Load motion-kit.js before cuts.js");
  const {contact}=kit,{clamp,lerp}=kit.ease,{smooth}=contact;
  const {PI,sin,cos,exp,log,hypot,min,max,abs,atan2,sign,sqrt}=Math;
  const pr=(t,a,b)=>clamp((t-a)/(b-a));
  const out=(x,n=3)=>1-(1-x)**n;
  // Damped ring from rest. It is fully still by the end of the seam, so the live scene takes over unseen.
  let still=1;
  const ring=(t,f=3.2,k=7)=>t<=0?0:exp(-k*t)*sin(2*PI*f*t)*still;
  // Take hold first, then draw: nothing leaps on its first frame.
  const draw=kit.ease.bezier(.36,0,.14,1);
  const px=v=>v.toFixed(2)+"px";
  let copies=0;
  const NS="oilCuts",MEDIA=/^(IMG|SVG|CANVAS|VIDEO|PICTURE)$/i,DEFS=/^(defs|clipPath|mask|pattern|symbol|marker|filter|linearGradient|radialGradient|title|desc|metadata)$/;

  // ---- What the current style lets move.
  // ground "page": each scene is a sheet that can turn, tear or leave.
  // ground "canvas": both scenes lie on one endless board. The board pans and zooms, only things on it turn or tear.
  // ground "desk": wallpaper, menu bar and dock never move, only windows do. Mark them data-cut-stay.
  // carry "outline": the travelling thing is a hollow frame that jumps, and the window is drawn once it lands.
  // step: poses per second for systems that redraw in jumps. flat: no cast shadow. edge "paper": torn fibre on a cut.
  const plain=Object.freeze({ground:"page",carry:"object",step:0,flat:false,edge:"clean",fit:{}});
  let env=plain,styled=false;
  function use(handoffs){
    if(handoffs==null){env=plain;styled=false;return api}
    const h=handoffs.value??handoffs,bad=Object.keys(h).filter(k=>!(k in plain));
    if(bad.length||!["page","canvas","desk"].includes(h.ground??"page")||!["clean","paper"].includes(h.edge??"clean")||!["object","outline"].includes(h.carry??"object")||!(Number(h.step??0)>=0))throw Error("cuts: invalid style handoffs "+(bad.join(", ")||JSON.stringify(h)));
    for(const [n,v] of Object.entries(h.fit??{}))if(!book[n]||!["direct","adapted","avoid"].includes(v))throw Error("cuts: invalid fit "+n+" "+v);
    env=Object.freeze({...plain,...h});styled=true;return api;
  }
  const shared=()=>env.ground!=="page";

  // A style often keeps its own stage, or a stack of pages, inside the scene. Only the page on top is seen.
  const depth=n=>parseInt(getComputedStyle(n).zIndex)||0;
  function covers(n,full){
    if(!n.style||n.namespaceURI?.endsWith("svg")||MEDIA.test(n.tagName))return false;
    const r=n.getBoundingClientRect();if(r.width<.98*full.width||r.height<.98*full.height||r.left>full.left+2||r.top>full.top+2||r.right<full.right-2||r.bottom<full.bottom-2)return false;
    const cs=getComputedStyle(n);if(cs.visibility==="hidden"||Number(cs.opacity)<.98||cs.clipPath!=="none")return false;
    return contact.opaque(n)||[...n.children].some(c=>covers(c,full));
  }
  const topPage=(n,full)=>[...n.children].filter(c=>covers(c,full)).reduce((a,c)=>!a||depth(c)>=depth(a)?c:a,null);
  // Everything that paints the visible ground, outermost first.
  function grounds(scene){const full=scene.getBoundingClientRect(),list=[];for(let n=scene;n;n=topPage(n,full))if(contact.opaque(n))list.push(n);return list}
  const skin=scene=>grounds(scene).at(-1)??scene;
  // Children that lie under a page covering the whole frame.
  function buried(n,full){const top=topPage(n,full);if(!top)return [];const kids=[...n.children],at=kids.indexOf(top);return kids.filter((c,i)=>c!==top&&(depth(c)<depth(top)||depth(c)===depth(top)&&i<at))}

  // ---- Scenes and stage
  function pose(el,on,z=2){
    Object.assign(el.style,{visibility:on?"visible":"hidden",opacity:on?"1":"0",transform:"none",filter:"none",clipPath:"none",zIndex:String(z)});
    el.dataset.oilTransition="0";
  }
  const stages=new WeakMap();
  function stageOf(A,B,name){
    const host=A.parentElement;
    let s=stages.get(host);
    if(!s||!s.el.isConnected){
      const el=document.createElement("div");
      el.dataset[NS]="stage";el.setAttribute("aria-hidden","true");
      // Things are meant to cross edges and each other while they travel. Read them before and after.
      Object.assign(el.dataset,{oilTransition:"1",clipOk:"1",allowOverlap:"true"});
      el.style.cssText="position:absolute;inset:0;overflow:hidden;pointer-events:none;z-index:50;contain:strict";
      host.append(el);stages.set(host,s={el,actors:new Map()});
    }
    if(s.name!==name||s.A!==A||s.B!==B){s.el.replaceChildren();s.actors.clear();Object.assign(s,{name,A,B})}
// The scenes set the size. Their parent may well be a body with no height of its own.
    s.o=A.getBoundingClientRect();s.W=A.offsetWidth;s.H=A.offsetHeight;s.k=s.o.width/s.W||1;
    s.el.style.display="block";s.order=0;
    for(const a of s.actors.values())a.box.style.display="none";
    s.ground?.forEach(n=>{n.style.display="none"});
    return s;
  }
  function dropStage(host){const s=stages.get(host);if(s){s.el.remove();stages.delete(host)}}

  // ---- Clones. "all" shows a scene, "only" its subject, "without" everything else.
  const pathOf=(scene,n)=>{const p=[];for(;n&&n!==scene;n=n.parentElement)p.unshift([...n.parentElement.children].indexOf(n));return p};
  const follow=(rootNode,p)=>p.reduce((n,i)=>n?.children[i],rootNode);
  const find=(scene,sel)=>{
    const n=typeof sel==="string"?scene.querySelector(sel):sel;
    if(!n)throw Error("cuts: subject not found: "+sel);
    return n;
  };
  // Show some nodes of a clone and nothing else, without hiding what holds them.
  function set(a,n,prop,value){a.masked.push([n,prop,n.style.getPropertyValue(prop)]);n.style.setProperty(prop,value)}
  function onlyShow(a,nodes){
    const keep=new Set(nodes),way=new Set();
    for(const n of nodes)for(let p=n.parentElement;p&&p!==a.box;p=p.parentElement)way.add(p);
    for(const w of way){
      if(keep.has(w))continue;
      if([...w.childNodes].some(c=>c.nodeType===3&&c.data.trim())){set(a,w,"visibility","hidden");for(const n of nodes)if(w.contains(n))set(a,n,"visibility","visible");continue}
      set(a,w,"background","none");set(a,w,"border-color","transparent");set(a,w,"box-shadow","none");set(a,w,"outline-color","transparent");
      for(const c of w.children)if(!keep.has(c)&&!way.has(c)&&!DEFS.test(c.tagName))set(a,c,"opacity","0");
    }
  }
  function actor(s,key,scene,mode="all",subject){
    let a=s.actors.get(key);
    const html=scene.innerHTML;
    if(!a){a={box:document.createElement("div")};a.box.style.cssText="position:absolute;inset:0;transform-origin:0 0";s.actors.set(key,a);s.el.append(a.box)}
    if(a.html!==html||a.src!==scene){
      const c=scene.cloneNode(true);
      for(const n of c.querySelectorAll("img"))n.decoding="sync";
      c.removeAttribute("id");
      // A pattern or clip must resolve inside the clone, since the original is hidden.
      const ids=[...c.querySelectorAll("[id]")].map(n=>n.id),tail="-"+NS+(++copies);
      if(ids.length){
        const known=new Set(ids),fix=v=>v.replace(/(url\(["']?[^"')]*#|^#)([^"')\s]+)/g,(m,a,id)=>known.has(id)?a+id+tail:m);
        for(const n of c.querySelectorAll("*"))for(const q of [...n.attributes])if(q.value.includes("#")&&(/url\(/.test(q.value)||/href$/.test(q.name)))n.setAttributeNS(q.namespaceURI,q.name,fix(q.value));
        for(const n of c.querySelectorAll("defs [id],svg [id]"))if(/^(pattern|clipPath|mask|filter|linearGradient|radialGradient|symbol|marker|path|g|image|text)$/.test(n.tagName)){n.dataset.cutId=n.id;n.id+=tail}
      }
      Object.assign(c.dataset,{oilTransition:"1",clipOk:"1",allowOverlap:"true"});
      c.style.transition="none";
      Object.assign(a,{html,src:scene,node:c});a.box.replaceChildren(c);a.touched=[];a.base=new Map();a.masked=[];
    }
    const from=scene.querySelectorAll("canvas"),to=a.node.querySelectorAll("canvas");
    from.forEach((n,i)=>{const d=to[i];d.width=n.width;d.height=n.height;if(n.width&&n.height)d.getContext("2d").drawImage(n,0,0)});
    for(const [n,prop,was] of a.masked.reverse())n.style.setProperty(prop,was);
    a.masked=[];
    for(const n of a.touched){const b=a.base.get(n);n.style.transform=b.inline;n.style.opacity=b.alpha}
    a.touched=[];
    a.o=s.o;a.k=s.k;
    Object.assign(a.node.style,{visibility:"visible",opacity:"1",transform:"none",filter:"none",clipPath:"none",boxShadow:"",zIndex:"auto",overflow:mode==="only"?"visible":""});
    if(subject){
      const n=follow(a.node,pathOf(scene,subject));
if(mode==="only")onlyShow(a,[n]);else if(mode==="without")set(a,n,"opacity","0");
      a.subject=n;
    }
    if(shared()){
      // The ground is drawn once, underneath. Clones carry only what lies on it.
      Object.assign(a.node.style,{background:"none",overflow:"visible"});
      const full=scene.getBoundingClientRect();
      for(const own of grounds(scene))if(own!==scene){const m=follow(a.node,pathOf(scene,own));set(a,m,"background","none");set(a,m,"overflow","visible")}
      for(let n=scene;n;n=topPage(n,full))for(const b of buried(n,full))set(a,follow(a.node,pathOf(scene,b)),"opacity","0");
      for(const n of a.node.querySelectorAll("[data-cut-stay]"))set(a,n,"opacity","0");
    }
    Object.assign(a.box.style,{display:"block",transform:"none",clipPath:"none",filter:"none",opacity:"1",background:"none",backfaceVisibility:"visible",zIndex:String(++s.order)});
    return a;
  }
  // The one ground both scenes share, at a pan offset. Texture steps back while it zooms.
  function ground(s,scene,x=0,y=0,texture=1){
    const g=(s.ground??=[0,1].map(()=>{const n=document.createElement("div");n.style.cssText="position:absolute;inset:0;z-index:-3";s.el.append(n);return n}));
    if(!g[0].isConnected)s.el.append(...g);
    g.forEach(n=>{n.style.display="block"});
    const cs=getComputedStyle(skin(scene)),[bx,by]=cs.backgroundPosition.split(",")[0].split(" ").map(v=>v.endsWith("%")?0:parseFloat(v)||0);
    g[0].style.background=cs.backgroundColor;
    Object.assign(g[1].style,{backgroundImage:cs.backgroundImage,backgroundSize:cs.backgroundSize,backgroundRepeat:cs.backgroundRepeat,backgroundPosition:px(bx+x)+" "+px(by+y),opacity:String(clamp(texture))});
  }
  // Furniture that never moves: wallpaper below everything, bars and docks above.
  function furniture(s,scene){
    const stay=[...scene.querySelectorAll("[data-cut-stay]")];
    if(!stay.length)return;
    for(const key of ["back","front"]){
      const a=actor(s,"stay-"+key,scene),mine=stay.filter(n=>{const r=n.getBoundingClientRect();return r.width*r.height>.6*s.W*s.H*s.k*s.k===(key==="back")});
      if(!mine.length){a.box.style.display="none";continue}
      for(const n of a.node.querySelectorAll("[data-cut-stay]"))n.style.opacity="";
      onlyShow(a,mine.map(n=>follow(a.node,pathOf(scene,n))));
      a.box.style.zIndex=key==="back"?"-2":"60";
    }
  }
  // Tight box of what is actually drawn: text measures its glyph rows, not its column.
  const painted=cs=>contact.rgba(cs.backgroundColor)[3]>.02&&cs.backgroundColor!=="transparent"||cs.backgroundImage!=="none"||(parseFloat(cs.borderTopWidth)>0&&cs.borderTopStyle!=="none");
  function boxIn(s,n){
    let r=n.getBoundingClientRect();
    if(!MEDIA.test(n.tagName)&&!painted(getComputedStyle(n))&&n.textContent.trim()){
      const g=document.createRange();g.selectNodeContents(n);const q=g.getBoundingClientRect();if(q.width>1&&q.height>1)r=q;
    }
    const x=(r.left-s.o.left)/s.k,y=(r.top-s.o.top)/s.k,w=max(1,r.width/s.k),h=max(1,r.height/s.k);
    return {x,y,w,h,cx:x+w/2,cy:y+h/2,m:sqrt(w*h)};
  }
  // Put an actor's subject at a point. Everything is measured from the subject's centre.
  function place(a,b,{x=b.cx,y=b.cy,s=1,sx=1,sy=1,r=0,rx=0,ry=0,skew=0,persp=0}={}){
    if(env.step)r=skew=0,sx=sy=1;
    a.box.style.transform=(persp?"perspective("+persp+"px) ":"")+"translate("+px(x)+","+px(y)+") rotate("+r.toFixed(3)+"deg)"+
      (rx||ry?" rotateX("+rx.toFixed(3)+"deg) rotateY("+ry.toFixed(3)+"deg)":"")+(skew?" skewX("+skew.toFixed(3)+"deg)":"")+
      " scale("+(s*sx).toFixed(5)+","+(s*sy).toFixed(5)+") translate("+px(-b.cx)+","+px(-b.cy)+")";
  }
  const shift=(a,x,y,extra="")=>{a.box.style.transform="translate("+px(x)+","+px(y)+")"+extra};
  const zoom=(a,s,x,y)=>{a.box.style.transform="translate("+px(x*(1-s))+","+px(y*(1-s))+") scale("+s.toFixed(5)+")"};
  // One travelling subject with two faces. face 0 shows A, 1 shows B, sizes matched.
  function carrier(s,A,B,fromEl,toEl,a,b){
    const one=actor(s,"from",A,"only",fromEl),two=actor(s,"to",B,"only",toEl);
    return (face,o,ks=1)=>{
      one.box.style.display=face<1?"block":"none";two.box.style.display=face<1?"none":"block";
      place(face<1?one:two,face<1?a:b,{...o,s:face<1?ks:ks*a.m/b.m});
    };
  }

  // Whatever the new scene paints above its subject stays above it during the seam too.
  function above(s,B,q,base){
    const top=q.piecesB.filter(p=>p.after&&p.b.x<q.b.x+q.b.w&&p.b.x+p.b.w>q.b.x&&p.b.y<q.b.y+q.b.h&&p.b.y+p.b.h>q.b.y);
    if(!top.length||base.box.style.display==="none")return;
    const a=actor(s,"above",B),shown=top.map(p=>follow(a.node,p.path));a.node.style.background="none";a.node.style.overflow="visible";onlyShow(a,shown);
    for(const p of top){
      const n=follow(a.node,p.path),m=follow(base.node,p.path);
      if(!a.base.has(n))a.base.set(n,{inline:n.style.transform,alpha:n.style.opacity});
      n.style.transform=m.style.transform;n.style.opacity=m.style.opacity;
      a.touched.push(n);
    }
    for(const k of ["transform","clipPath","backfaceVisibility","filter"])a.box.style[k]=base.box.style[k];
  }

  // ---- Pieces: the blocks a viewer would call separate things.
  function pieces(s,scene,skip){
    const list=[],full=s.W*s.H,frame=scene.getBoundingClientRect(),z=n=>parseInt(getComputedStyle(n).zIndex)||0,z0=skip?z(skip):0;
    const over=c=>z(c)===z0?!!(skip.compareDocumentPosition(c)&4):z(c)>z0;
    (function walk(n){
      const under=buried(n,frame);
      for(const c of n.children){
        if(c===skip||under.includes(c)||shared()&&c.hasAttribute("data-cut-stay")||DEFS.test(c.tagName)||/^(SCRIPT|STYLE|TEMPLATE|LINK)$/.test(c.tagName))continue;
        const cs=getComputedStyle(c);
        if(cs.display==="none"||Number(cs.opacity)<.02)continue;
        const b=boxIn(s,c),holds=!!skip&&c.contains(skip),big=b.w*b.h>.6*full,media=MEDIA.test(c.tagName);
        if(b.w*b.h<4){if(c.children.length)walk(c);continue}
        const text=[...c.childNodes].some(q=>q.nodeType===3&&q.data.trim())||[...c.children].some(q=>getComputedStyle(q).display.startsWith("inline"));
        const drawn=c.namespaceURI?.endsWith("svg")&&c.tagName!=="svg",sheet=c.tagName==="svg"&&big&&c.children.length>0;
        if(drawn||sheet){
          if(!sheet&&!holds&&(!big||!c.children.length))list.push({path:pathOf(scene,c),b,big,after:!!skip&&over(c)});
          else if(c.children.length)walk(c);
          continue;
        }
        if(!holds&&(media||text||painted(cs)&&!big))list.push({path:pathOf(scene,c),b,big,after:!!skip&&over(c)});
        else if(c.children.length)walk(c);
        else if(big)list.push({path:pathOf(scene,c),b,big,after:!!skip&&!!(skip.compareDocumentPosition(c)&4)});
      }
    })(scene);
    return list;
  }
  function nudge(a,p,{x=0,y=0,r=0,s=1,sy=1,o}={}){
    const n=follow(a.node,p.path);if(!n)return;
    let b=a.base.get(n);
    if(!b){
      const cs=getComputedStyle(n),k=cs.scale==="none"?1:parseFloat(cs.scale)||1;
      a.base.set(n,b={inline:n.style.transform,alpha:n.style.opacity,own:cs.transform==="none"?"":" "+cs.transform,tilt:parseFloat(cs.rotate)||0,k,o:Number(cs.opacity)});
    }
    if(env.step)r=0;
    if(n.namespaceURI?.endsWith("svg")&&n.tagName!=="svg"){
      // Drawn parts live in the drawing's own units. Turn the stage move into those.
      if(!b.up){
        const live=follow(a.src,p.path),m=q=>new DOMMatrix().scale(1/a.k).translate(-a.o.left,-a.o.top).multiply(q);
        b.up=m(live.parentNode.getScreenCTM());b.at=m(live.getScreenCTM());
      }
      const {cx,cy}=p.b,m=b.up.inverse().multiply(new DOMMatrix().translate(cx+x,cy+y).rotate(r).scale(s,s*sy).translate(-cx,-cy)).multiply(b.at);
      n.style.transformBox="view-box";n.style.transformOrigin="0 0";n.style.transform=m.toString();
      if(o!=null)n.style.opacity=(o*b.o).toFixed(4);
      a.touched.push(n);return;
    }
    // The move is in stage directions, on top of whatever tilt the author gave the piece.
    n.style.transform="rotate("+-b.tilt+"deg) translate("+px(x/b.k)+","+px(y/b.k)+") rotate("+(r+b.tilt).toFixed(3)+"deg) scale("+s.toFixed(5)+","+(s*sy).toFixed(5)+")"+b.own;
    if(o!=null)n.style.opacity=(o*b.o).toFixed(4);
    a.touched.push(n);
  }
  // Push everything near an impact away from it, then let it ring out.
  function shock(a,list,hit,amp,reach){
    if(abs(amp)<.02)return;
    for(const p of list)if(!p.big){
      const dx=p.b.cx-hit.x,dy=p.b.cy-hit.y,d=hypot(dx,dy)||1,k=amp*exp(-d/reach);
      nudge(a,p,{x:dx/d*k,y:dy/d*k});
    }
  }
  const surface=el=>{
    const own=skin(el),cs=getComputedStyle(own),c=contact.rgba(cs.backgroundColor);if(c[3]>.5)return c.slice(0,3);
    // A gradient ends at the frame, so its last colour is the one that carries on outside.
    const last=cs.backgroundImage.match(/rgba?\([^)]*\)/g)?.map(contact.rgba).filter(v=>v[3]>.9).at(-1);
    return last?last.slice(0,3):contact.backdropColor(own);
  };
  const rgb=c=>"rgb("+c.map(Math.round).join(",")+")";
  const streak=(a,bx,by,id)=>{if(!env.step&&(bx>.6||by>.6))kit.optics.directionalBlur(a.box,min(bx,30),min(by,30),"oil_cut_"+id);else a.box.style.filter="none"};
  // Let a plain scene run past its own frame, so a lean or a turn never bares an edge.
  const bleed=(a,scene)=>{if(!shared())a.node.style.boxShadow="0 0 0 "+px(1.2*max(scene.offsetWidth,scene.offsetHeight))+" "+rgb(surface(scene))};
  const DIR={left:[-1,0],right:[1,0],up:[0,-1],down:[0,1]};

  // ---- The seven handoffs. tau is seconds from the main accent.
  const book={};

  // Same thing, new setting. The ground is pulled out from under it.
  book.yank={lead:.4,tail:.66,beats:{grip:-.4,pull:0,gone:.2,land:.5},draw(s,A,B,q){
    const {tau,a,b,W,H}=q,[dx,dy]=DIR[q.dir]||(H>W?DIR.down:b.cx<=a.cx?DIR.right:DIR.left),span=dx?W:H;
    const taut=.013*min(W,H)*smooth(pr(tau,-.4,-.08)),creep=taut,run=span*1.12*pr(tau,0,.2)**1.9;
    const ground=actor(s,"ground",B,"without",q.toEl),page=actor(s,"page",A,"without",q.fromEl),go=carrier(s,A,B,q.fromEl,q.toEl,a,b);
    // The new setting was dragged a little by the leaving page and springs back.
    if(shared())return sweep(s,A,B,q,go,dx,dy,span);
    const drag=.022*span*exp(-max(0,tau-.08)*11)*cos(2*PI*2.1*max(0,tau-.08))*still;
    for(const p of q.piecesB)if(!p.big)nudge(ground,p,{x:dx*drag,y:dy*drag});
    // Before it goes, the cloth tightens: what lies on it leans, its edge stays put.
    const crease=1-pr(tau,0,.08);
    q.piecesA.forEach((p,i)=>{if(!p.big&&tau<.1)nudge(page,p,{x:dx*taut*crease*(1+.5*(i%2)),y:dy*taut*crease*(1+.5*(i%2)),r:(dx||-dy)*1.1*crease*taut/(.013*min(W,H))*(i%2?1:.4)})});
    const off=run,v=tau>0&&tau<.2?span*1.12*1.9*pr(tau,0,.2)**.9/.2/60:0;
    shift(page,dx*off,dy*off,dx?" skewX("+(-dx*4*pr(tau,0,.12)).toFixed(2)+"deg)":" skewY("+(-dy*2*pr(tau,0,.12)).toFixed(2)+"deg)");
    streak(page,abs(dx)*v*.16,abs(dy)*v*.16,"page");
    if(off>span*1.1)page.box.style.display="none";
    const edge=dx?(dx<0?W-off:off):(dy<0?H-off:off),at=dx?a.cx:a.cy,past=dx+dy<0?edge<at:edge>at;
    // Friction carries it a hair, then it rocks back and settles in its new place.
    const slip=creep+.035*span*out(pr(tau,0,.12),2),m=pr(tau,.09,.44),g=m<1?1-(1-m*m*(3-2*m))**1.35:1,rock=7*ring(tau,2.6,6.5)*(dx||.6);
    const back=1-g,k=lerp(1,b.m/a.m,g);
    go(past?1:0,{x:lerp(a.cx,b.cx,g)+dx*slip*back,y:lerp(a.cy,b.cy,g)+dy*slip*back,r:rock},k);
    if(past)above(s,B,q,ground);
  }};

  // The same idea where the ground cannot be pulled away. A board slides under the held
  // thing. On a desktop the other windows clear out to their nearest edge.
  function sweep(s,A,B,q,go,dx,dy,span){
    const {tau,a,b,W,H}=q,wa=actor(s,"page",A,"without",q.fromEl),wb=actor(s,"ground",B,"without",q.toEl),desk=env.ground==="desk";
    const p=kit.ease.bezier(.5,0,.12,1)(pr(tau,-.12,.42)),v=desk?0:abs(kit.ease.bezier(.5,0,.12,1)(pr(tau+.008,-.12,.42))-p)/.5*span;
    if(desk){
      ground(s,B);
      const away=(p0,k)=>{const x=p0.b.cx/W-.5,y=p0.b.cy/H-.5,h=abs(x)>=abs(y);return {x:h?sign(x||1)*(W*.5+p0.b.w)*k:0,y:h?0:sign(y||1)*(H*.5+p0.b.h)*k}};
      const go1=pr(tau,-.06,.2)**2.2,come=1-out(pr(tau,.16,.5),3.4);
      for(const n of q.piecesA)if(!n.big)nudge(wa,n,go1<1?away(n,go1):{o:0});
      for(const n of q.piecesB)if(!n.big)nudge(wb,n,come<1?away(n,come):{o:0});
      if(go1>=1)wa.box.style.display="none";if(come>=1)wb.box.style.display="none";
    }else{
      const off=(span+gridFix(A,span,dx))*p;
      ground(s,B,dx*off,dy*off);
      shift(wa,dx*off,dy*off);shift(wb,dx*(off-span-gridFix(A,span,dx)),dy*(off-span-gridFix(A,span,dx)));
      streak(wa,abs(dx)*v*.3,abs(dy)*v*.3,"wa");streak(wb,abs(dx)*v*.3,abs(dy)*v*.3,"wb");
    }
    // Held still while everything passes, tugged a little, then set down.
    const g=smooth(pr(tau,.12,.5)),tug=.02*span*sin(PI*pr(tau,-.12,.42));
    go(tau>.15?1:0,{x:lerp(a.cx,b.cx,g)+dx*tug,y:lerp(a.cy,b.cy,g)+dy*tug,r:5*ring(tau,2.4,6.5)*(dx||.6)},lerp(1,b.m/a.m,g));
    above(s,B,q,wb);
  }
  // Round a pan up to whole texture cells, so the pattern runs on across the join.
  function gridFix(scene,span,horizontal){
    const c=getComputedStyle(scene).backgroundSize.split(",")[0].split(" ").map(parseFloat),n=(horizontal?c[0]:c[1]??c[0])||0;
    return n>0?(n-span%n)%n:0;
  }

  // Because of this, that. The subject is drawn back, held, and let go.
  book.sling={lead:.72,tail:.6,beats:{draw:-.72,hold:-.32,release:-.2,hit:0},draw(s,A,B,q){
    const {tau,a,b,W,H}=q;
    let d=DIR[q.dir];
    if(!d){const x=(b.cx-a.cx)/W,y=(b.cy-a.cy)/H;d=abs(x)<.06&&abs(y)<.06?(H>W?DIR.up:DIR.right):abs(x)>=abs(y)?[sign(x),0]:[0,sign(y)]}
    const [dx,dy]=d,base=dx?W:H,span=base+(shared()?gridFix(A,base,dx):0),room=dx?(dx>0?a.cx:W-a.cx):(dy>0?a.cy:H-a.cy);
    const P=min(.23*span,max(.09*span,room-.1*span)),pull=P*draw(pr(tau,-.72,-.3)),x=pr(tau,-.2,0);
    const free=1-pr(tau,-.2,-.12),cam=span*(x<1?x*x*(2.2-1.2*x):1),after=max(0,tau);
    const wa=actor(s,"wa",A,"without",q.fromEl),wb=actor(s,"wb",B,"without",q.toEl),go=carrier(s,A,B,q.fromEl,q.toEl,a,b);
    // Everything is tied to the subject: the nearer, the harder it is pulled along.
    for(const p of q.piecesA)if(!p.big){
      const k=exp(-hypot(p.b.cx-a.cx,p.b.cy-a.cy)/(.42*max(W,H)))*.62*pull*free;
      nudge(wa,p,{x:-dx*k,y:-dy*k});
    }
    const jolt=.028*span*ring(after,2.8,8.5),v=x>0&&x<1?span*(4.4*x-3.6*x*x)/.2/60:0;
    if(shared()){
      const k=env.ground==="canvas"?1:0;ground(s,B,-dx*(cam-(x>=1?span:0)-jolt)*k,-dy*(cam-(x>=1?span:0)-jolt)*k);
    }
    shift(wa,-dx*cam,-dy*cam);shift(wb,dx*(span-cam+jolt),dy*(span-cam+jolt));
    if(x>=1)bleed(wb,B);
    streak(wa,abs(dx)*v*.15,abs(dy)*v*.15,"wa");streak(wb,abs(dx)*v*.15,abs(dy)*v*.15,"wb");
    if(x>=1)wa.box.style.display="none";if(x<=0)wb.box.style.display="none";
    shock(wb,q.piecesB,{x:b.cx,y:b.cy},.05*span*ring(after-.015,3,8),.34*max(W,H));
    // Long while it flies, short when it lands.
    const f=x**.8,len=1+.05*pull/P*(x?0:1)+.22*sin(PI*x)-.13*exp(-13*after)*still*(tau>=0)*cos(2*PI*3*after),wid=1/sqrt(len);
    const w=x>.45?1:0,k=lerp(1,b.m/a.m,x*x);
    go(w,{x:lerp(a.cx-dx*pull,b.cx,f)+dx*jolt*1.5,y:lerp(a.cy-dy*pull,b.cy,f)+dy*jolt*1.5,sx:dx?len:wid,sy:dy?len:wid},k);
    if(w)above(s,B,q,wb);
  }};

  // Many things come down to one, and that one opens into what follows.
  book.implode={lead:1,tail:.72,beats:{suck:-1,shut:-.2,burst:0,settle:.5},draw(s,A,B,q){
    const {tau,a,b,W,H}=q,far=hypot(W,H),hub={x:a.cx,y:a.cy},seed=min(.2,.07*min(W,H)/min(a.w,a.h)+.05);
    const spin=(p,k,dir)=>{
      const x=p.b.cx-hub.x,y=p.b.cy-hub.y,r=hypot(x,y)*k,t=atan2(y,x)+dir*(1-k)*1.15;
      return {x:hub.x+r*cos(t)-p.b.cx,y:hub.y+r*sin(t)-p.b.cy,r:dir*(1-k)*50};
    };
    if(shared())ground(s,tau<0?A:B);
    const wa=actor(s,"wa",A,"without",q.fromEl);let fed=0;
    const near=[...q.piecesA].sort((m,n)=>n.big-m.big||hypot(m.b.cx-hub.x,m.b.cy-hub.y)-hypot(n.b.cx-hub.x,n.b.cy-hub.y)),small=near.filter(p=>!p.big);
    for(const p of near){
      // Small things are caught first. A full picture is drawn in last, as the room itself.
      const i=small.indexOf(p),t0=p.big?-.62:-1+.36*i/max(1,small.length-1),u=pr(tau,t0,p.big?-.2:t0+.42),k=1-u**2.7;
      fed+=.05*exp(-(((tau-(p.big?-.2:t0+.42))/.05)**2));
      if(k<=.002){nudge(wa,p,{o:0});continue}
      nudge(wa,p,p.big?{x:(hub.x-p.b.cx)*(1-k),y:(hub.y-p.b.cy)*(1-k),s:max(.001,k)}:{...spin(p,k,1),s:.24+.76*sqrt(k)});
    }
    const shut=pr(tau,-.22,-.1),core=lerp(1+min(.1,fed),seed,shut**2.2);
    if(tau<0){carrier(s,A,B,q.fromEl,q.toEl,a,b)(0,{r:-14*shut},core);return}
    // The new room opens as fast as its first pieces leave the seed.
    const wb=actor(s,"wb",B,"without",q.toEl),open=.02+out(pr(tau,0,.24),2.2);
    if(!shared())wb.box.style.clipPath="circle("+px(far*open)+" at "+px(hub.x)+" "+px(hub.y)+")";
    for(const p of q.piecesB){
      const d=hypot(p.b.cx-hub.x,p.b.cy-hub.y)/far,u=out(pr(tau,.02+.1*d,.42+.16*d),4);
      if(p.big)nudge(wb,p,{s:lerp(1.35,1,out(pr(tau,0,.6),3))});else nudge(wb,p,{...spin(p,u,-1),s:lerp(.2,1,u)});
    }
    const u=out(pr(tau,0,.34),3.6),pop=1+.07*ring(tau-.1,2.2,7);
    carrier(s,A,B,q.fromEl,q.toEl,a,b)(1,{x:lerp(hub.x,b.cx,u),y:lerp(hub.y,b.cy,u),r:-14*(1-u)},lerp(seed,b.m/a.m,u)*pop);
    above(s,B,q,wb);
  }};

  // This overturns that. A heavy fact drops, and the page turns over under the blow.
  book.slam={lead:.56,tail:.86,beats:{lift:-.56,fall:-.12,hit:0,land:.6},draw(s,A,B,q){
    const {tau,a,b,W,H}=q,tall=H>W,persp=1.7*max(W,H);
    const lift=draw(pr(tau,-.56,-.15))*(1-pr(tau,-.12,0)**2.4),x=pr(tau,0,.52),turn=180*out(x,2.5)+5*ring(tau-.4,2.4,9);
    // The struck side goes down, so the page turns about its long middle line.
    const side=tall?(a.cx>=W/2?1:-1):(a.cy>=H/2?-1:1),ang=side*(tau>0?turn:0),ax=tall?"rotateY":"rotateX";
    const board=(act,t)=>{
      const back=-.42*min(W,H)*sin(PI*min(1,abs(ang)/180))-(tau>.55?6*ring(tau-.58,3,10):0);
      act.box.style.backfaceVisibility="hidden";
      act.box.style.transform="translate("+W/2+"px,"+H/2+"px) perspective("+persp+"px) translateZ("+px(back)+") "+ax+"("+t.toFixed(3)+"deg) translate("+-W/2+"px,"+-H/2+"px)";
    };
    if(shared())return rattle(s,A,B,q,lift);
    const sa=surface(A),sb=surface(B),dark=contact.luma(sa)<contact.luma(sb)?sa:sb,floor=dark.map(v=>contact.luma(dark)<26?v+14:contact.luma(dark)>200?v*.86:v*.72);
    s.el.style.background=rgb(floor);
    if(abs(ang)<90)board(actor(s,"wa",A,"without",q.fromEl),ang);
    else{
      const wb=actor(s,"wb",B,"without",q.toEl);board(wb,ang-side*180);
      shock(wb,q.piecesB,{x:b.cx,y:b.cy},.05*min(W,H)*ring(tau-.6,3,9),.3*max(W,H));
    }
    // Tossed once by the blow. It turns over at its edge, which is where A becomes B.
    const y=pr(tau,.02,.6),fly=4*y*(1-y),spin=180*smooth(pr(y,.04,.8)),face=spin>90?1:0;
    const flat=face?180:0,g=smooth(y),press=tau>=0&&tau<.05?.95:1,knock=tau>.6?-.05*ring(tau-.6,3,11):0;
    const o={x:lerp(a.cx,b.cx,g),y:lerp(a.cy,b.cy,g)-.05*H*fly,r:-5*lift+side*7*sin(PI*y)*(1-y),persp:2.2*max(W,H)};
    o[tall?"ry":"rx"]=side*(spin-flat);
    carrier(s,A,B,q.fromEl,q.toEl,a,b)(face,o,lerp(1,b.m/a.m,g)*(1+.4*lift+.5*fly)*press*(1+knock));
    const top=s.actors.get(face?"to":"from"),wb=s.actors.get("wb"),up=max(lift,fly);
    if(up>.01&&!env.flat&&!contact.isFlat(A))top.box.style.filter="drop-shadow(0 "+px(.05*min(W,H)*up)+" "+px(.045*min(W,H)*up)+" rgba(0,0,0,"+(.34*min(1,up*1.6)).toFixed(3)+"))";
    if(face&&wb)above(s,B,q,wb);
  }};

  // On a shared ground the blow travels outwards and turns over one thing after another.
  function rattle(s,A,B,q,lift){
    const {tau,a,b,W,H}=q,wa=actor(s,"wa",A,"without",q.fromEl),wb=actor(s,"wb",B,"without",q.toEl),far=hypot(W,H),tall=H>W;
    ground(s,tau<0?A:B);
    const turn=(act,list,first)=>{for(const p of list){
      if(p.big)continue;
      const d=hypot(p.b.cx-a.cx,p.b.cy-a.cy)/far,t=tau-.02-.3*d,u=pr(t,0,.3),hop=sin(PI*u),half=first?u<.5:u>=.5;
      nudge(act,p,half?{y:-.07*min(W,H)*hop,sy:max(.02,abs(cos(PI*u))),s:1+.1*hop,r:(p.b.cx<a.cx?-1:1)*7*hop*(first?1:-1)}:{o:0});
    }};
    turn(wa,q.piecesA,true);turn(wb,q.piecesB,false);
    const y=pr(tau,.02,.56),fly=4*y*(1-y),g=smooth(y),face=y>=.5?1:0,press=tau>=0&&tau<.05?.94:1,knock=tau>.56?-.05*ring(tau-.56,3,11):0;
    carrier(s,A,B,q.fromEl,q.toEl,a,b)(face,{x:lerp(a.cx,b.cx,g),y:lerp(a.cy,b.cy,g)-.06*H*fly,r:-5*lift+6*sin(PI*y)*(1-y),sy:tau>0&&y<1?max(.02,abs(cos(PI*y))):1},lerp(1,b.m/a.m,g)*(1+.4*lift+.35*fly)*press*(1+knock));
    if(face)above(s,B,q,wb);
  }

  // It is bigger than you thought. The subject passes the lens and lands behind you.
  book.flyby={lead:.56,tail:.66,beats:{lean:-.56,charge:-.26,pass:0,land:.36},draw(s,A,B,q){
    const {tau,a,b,W,H}=q,sx=q.dir==="left"?-1:q.dir==="right"?1:b.cx<a.cx?-1:1;
    const big=c=>3.2*max(W/c.w,H/c.h),exit={x:W*(.5+.6*sx),y:H*.62};
    if(tau<0){
      const lean=smooth(pr(tau,-.56,-.28)),x=pr(tau,-.26,0),e=x**2.1;
      if(shared())ground(s,A,0,0,1-pr(tau,-.4,-.1));
      const wa=actor(s,"wa",A,"without",q.fromEl);bleed(wa,A);zoom(wa,1-.02*lean+.6*e,a.cx,a.cy);
      carrier(s,A,B,q.fromEl,q.toEl,a,b)(0,{x:lerp(a.cx,exit.x,e),y:lerp(a.cy,exit.y,e),r:sx*(-3*lean+10*e)},exp(lerp(log(1-.12*lean),log(big(a)),e)));
      return;
    }
    if(shared())ground(s,B,0,0,pr(tau,.2,.6));
    const x=pr(tau,0,.36),e=out(x,3.4),after=tau-.36;
    const wb=actor(s,"wb",B,"without",q.toEl);
    shock(wb,q.piecesB,{x:b.cx,y:b.cy},.06*min(W,H)*ring(after,3,8.5),.36*max(W,H));
    bleed(wb,B);zoom(wb,lerp(1.5,1,out(pr(tau,0,.44),3)),b.cx,b.cy);
    const two=actor(s,"to",B,"only",q.toEl);
    place(two,b,{x:lerp(exit.x,b.cx,e),y:lerp(exit.y,b.cy,e),r:sx*7*(1-e),s:exp(lerp(log(big(b)),0,e))*(1-.045*ring(after,3,9))});
    above(s,B,q,wb);
  }};

  // Not that. One stroke, a held breath, and the old answer comes apart.
  book.slice={lead:.5,tail:.74,beats:{stroke:-.5,silence:-.4,part:0,clear:.44},draw(s,A,B,q){
    const {tau,a,b,W,H}=q,L=hypot(W,H)*1.3;
    let t=atan2(b.cy-a.cy,b.cx-a.cx);if(t>PI/2)t-=PI;if(t<-PI/2)t+=PI;
    if(abs(t)<.14||abs(t)>.7)t=(t>0&&abs(t)>.02?1:-1)*(H>W?.42:.27);
    const c=cos(t),n=sin(t),P={x:a.cx,y:a.cy},e=pr(tau,0,.44)**2.1;
    if(shared())ground(s,A);
    // The halves turn as they part, so they open like a hinge from the near end of the stroke and never cross.
    const hinge=max(...[[0,0],[W,0],[0,H],[W,H]].map(([x,y])=>-((x-P.x)*c+(y-P.y)*n))),gapAt=.92*H*e**1.35+hinge*sin(5*e*PI/180);
    const wb=actor(s,"wb",B,"all");zoom(wb,lerp(1.09,1,out(pr(tau,0,.6),3)),b.cx,b.cy);
    // With no sheet to hide behind, the new things show only through the opening.
    if(shared()&&e<1){
      // It follows the two real edges, so old and new never share a spot.
      const z=lerp(1.09,1,out(pr(tau,0,.6),3)),back=v=>px((v[0]-b.cx*(1-z))/z)+" "+px((v[1]-b.cy*(1-z))/z),far=L*1.2,clear=.012*min(W,H);
      const edge=sd=>[-far,far].map(m=>{
        const down=(n>=0?-1:1)*sd,slip=.34*max(W,H)*e**.8*down,turn=sd*5*e*PI/180,x=c*m+n*sd*clear,y=n*m-c*sd*clear;
        return [P.x+c*slip-n*sd*gapAt+x*cos(turn)-y*sin(turn),P.y+n*slip+c*sd*gapAt+x*sin(turn)+y*cos(turn)];
      });
      const up=edge(-1),low=edge(1);
      wb.box.style.clipPath=gapAt<clear*2?"inset(50%)":"polygon("+[up[0],up[1],low[1],low[0]].map(back).join(",")+")";
    }
    // A torn edge keeps one shape for the whole cut, and shows its lighter core.
    const tear=env.edge==="paper"?Array.from({length:61},(_,i)=>.009*min(W,H)*(sin(i*2.3)+sin(i*5.1+1)+.6*sin(i*9.7))):[0,0];
    const cut=(key,sd)=>{
      // sd -1 keeps the half above the stroke, 1 the half below.
      const act=actor(s,key,A,"all");bleed(act,A);const far=L*1.2,nx=-n*sd*far,ny=c*sd*far;
      const lip=tear.map((w,i)=>{const m=-L+2*L*i/(tear.length-1);return [P.x+c*m-n*w,P.y+n*m+c*w]}),q1=lip[0],q2=lip.at(-1);
      const outline=extra=>"polygon("+[...lip.map(v=>[v[0]+n*sd*extra,v[1]-c*sd*extra]),[q2[0]+nx,q2[1]+ny],[q1[0]+nx,q1[1]+ny]].map(v=>px(v[0])+" "+px(v[1])).join(",")+")";
      act.box.style.clipPath=outline(0);
      // It slips along the stroke first, then falls away from it.
      const slip=.34*max(W,H)*e**.8,gap=gapAt,down=(n>=0?-1:1)*sd;
      const r=sd*5*e;
      act.box.style.transform="translate("+px(c*slip*down-n*sd*gap+P.x)+","+px(n*slip*down+c*sd*gap+P.y)+") rotate("+r.toFixed(3)+"deg) translate("+px(-P.x)+","+px(-P.y)+")";
      if(e>=1)act.box.style.display="none";
      if(env.edge==="paper"&&tau>=0&&e<1){
        let f=s.el.querySelector('[data-fibre="'+key+'"]');
        if(!f){f=document.createElement("div");f.dataset.fibre=key;s.el.append(f)}
        const v=surface(A).map(v=>lerp(v,255,.72));
        f.style.cssText="position:absolute;inset:0;transform-origin:0 0;box-shadow:0 0 0 "+px(L)+" "+rgb(v)+";background:"+rgb(v)+";z-index:"+act.box.style.zIndex+";clip-path:"+outline(.011*min(W,H))+";transform:"+act.box.style.transform;
        s.el.insertBefore(f,act.box);
      }
    };
    for(const f of s.el.querySelectorAll("[data-fibre]"))f.style.display="none";
    cut("up",-1);cut("low",1);
    // The blade is a sliver of the next scene seen through the cut. Its hairline stays.
    let k=s.blade;if(!k||!k.isConnected){k=s.blade=document.createElement("div");s.el.append(k)}
    if(tau>=.03){k.style.display="none";return}
    const u=pr(tau,-.5,-.4),v=pr(tau,-.46,-.33),x1=-L/2+L*u,hair=max(1,.0016*min(W,H)),w=max(hair,.013*min(W,H)*(1-v));
    const la=contact.luma(surface(A)),col=abs(contact.luma(surface(B))-la)>70?rgb(surface(B)):la>128?"#0b0c0e":"#ffffff";
    k.style.cssText="position:absolute;left:0;top:0;z-index:40;width:"+px(x1+L/2)+";height:"+px(w)+";background:"+col+";transform-origin:0 0;clip-path:"+(v<1?"polygon(0 "+px(w/2-hair/2)+","+(100*v).toFixed(1)+"% "+px(w/2-hair/2)+","+(100*lerp(v,1,.7)).toFixed(1)+"% 0,100% 50%,"+(100*lerp(v,1,.7)).toFixed(1)+"% 100%,"+(100*v).toFixed(1)+"% "+px(w/2+hair/2)+",0 "+px(w/2+hair/2)+")":"none")+";transform:translate("+px(P.x-c*L/2+n*w/2)+","+px(P.y-n*L/2-c*w/2)+") rotate("+t.toFixed(4)+"rad)";
  }};

  // That was only a part. The whole old scene turns out to be one item in the new one.
  book.pullback={lead:.34,tail:.8,beats:{ease:-.34,pull:0,lock:.56},keep:true,draw(s,A,B,q){
    if(env.carry==="outline")return trace(s,A,B,q);
    const {tau,b,W,H}=q,x=pr(tau,0,.58),g=tau<0?-.012*smooth(pr(tau,-.34,0)):lerp(-.012,1,x<.3?.5*(x/.3)**2.2*.92:1-.54*((1-x)/.7)**3.6);
    const full={x:0,y:0,w:W,h:H},k0=min(W/b.w,H/b.h),k=exp(lerp(log(k0),0,g)),h=k0>1.001?(1-k/k0)/(1-1/k0):g;
    // The slot starts as the frame. One uniform camera carries everything else.
    const w=W*(b.w/W)**g,hh=H*(b.h/H)**g,cx=lerp(W/2,b.cx,h),cy=lerp(H/2,b.cy,h);
    if(shared())ground(s,B,0,0,env.ground==="desk"?1:g<.5?1-pr(tau,-.3,.02):pr(tau,.36,.7));
    const wb=actor(s,"wb",B,"all"),lock=ring(tau-.54,2.6,8);
    wb.box.style.transform="translate("+px(cx-b.cx*k)+","+px(cy-b.cy*k)+") scale("+k.toFixed(5)+")";
    for(const p of q.piecesB)if(!p.big&&!(p.b.x<b.x+b.w&&p.b.x+p.b.w>b.x&&p.b.y<b.y+b.h&&p.b.y+p.b.h>b.y)){
      // Nearer layers leave later, which gives the retreat its depth.
      const d=.42*(1-g),dx=p.b.cx-b.cx,dy=p.b.cy-b.cy,l=hypot(dx,dy)||1,z=-.012*min(W,H)*lock;
      nudge(wb,p,{x:dx*d+dx/l*z,y:dy*d+dy/l*z});
    }
    inset(actor(s,"wa",A,"all"),{x:cx-w/2,y:cy-hh/2,w,h:hh},q,g);
    if(shared()){
      // Nothing hides behind a sheet here, so the slot draws its outline late and its picture last.
      const n=follow(wb.node,pathOf(B,q.toEl));
      const set=(m,k)=>{if(!wb.base.has(m))wb.base.set(m,{inline:m.style.transform,alpha:m.style.opacity});m.style.opacity=k.toFixed(4);wb.touched.push(m)};
      if(MEDIA.test(n.tagName)||n.namespaceURI?.endsWith("svg"))set(n,smooth(pr(g,.955,.995)));
      else{set(n,env.ground==="desk"?1:smooth(pr(g,.1,.5)));if(env.ground==="canvas")for(const m of n.children)set(m,smooth(pr(g,.955,.995)))}
    }
    // A slot that already holds its own picture takes over during the landing.
    if(own(q.toEl))s.actors.get("wa").box.style.opacity=(1-smooth(pr(g,.955,.995))).toFixed(4);
  },rest(s,A,B,q){if(env.carry!=="outline"&&!own(q.toEl))inset(actor(s,"wa",A,"all"),q.b,q,1)}};
  // Old systems never scaled a picture. A hollow frame hops from one size to the other.
  function trace(s,A,B,q){
    const {tau,b,W,H}=q,u=pr(tau,0,.46);
    if(tau<0){actor(s,"wa",A,"all");ground(s,A);return}
    ground(s,B);actor(s,"wb",B,"without",q.toEl);
    if(u>=1){actor(s,"to",B,"only",q.toEl);return}
    let f=s.el.querySelector("[data-trace]");
    if(!f){f=document.createElement("div");f.dataset.trace="1";s.el.append(f)}
    f.style.cssText="position:absolute;z-index:45;mix-blend-mode:difference;border:"+px(max(2,.0028*min(W,H)))+" solid #fff;left:"+px(lerp(0,b.x,u))+";top:"+px(lerp(0,b.y,u))+";width:"+px(lerp(W,b.w,u))+";height:"+px(lerp(H,b.h,u));
  }
  const own=el=>MEDIA.test(el.tagName)||el.namespaceURI?.endsWith("svg")||!!el.querySelector("img,svg,canvas,video")||getComputedStyle(el).backgroundImage!=="none";
  function inset(act,to,{a,W,H,toEl},g){
    // The old shot is a picture now. It keeps its own ground, so nothing behind shows through it.
    if(shared()){const cs=getComputedStyle(skin(act.src));for(const k of ["backgroundImage","backgroundSize","backgroundPosition","backgroundRepeat"])act.node.style[k]=cs[k];act.node.style.backgroundColor=rgb(surface(act.src))}
    const focal=[clamp(a.cx/W),clamp(a.cy/H)],p=contact.coverPose(W,H,to,focal),rad=(parseFloat(getComputedStyle(toEl).borderTopLeftRadius)||0)*g;
    act.box.style.transform="translate("+px(p.x)+","+px(p.y)+") scale("+p.s.toFixed(5)+")";
    act.box.style.clipPath="inset("+p.clip.map(px).join(" ")+" round "+px(rad/p.s)+")";
  }

  // Getting it exactly right. Rings lock out of order like a safe, and the answer clicks in last.
  book.dial={lead:.86,tail:.42,beats:{turn:-.86,click1:-.44,click2:-.35,click3:-.26,click4:-.17,lock:0},draw(s,A,B,q){
    const {tau,a,b,W,H}=q,N=5,X=(a.cx+b.cx)/2,Y=(a.cy+b.cy)/2,far=hypot(max(X,W-X),max(Y,H-Y))+4;
    const first=max(.16*min(W,H),min(.36*min(W,H),.62*hypot(max(a.w,b.w),max(a.h,b.h))));
    if(shared()){
      // Things keep to their own orbit and trade places while they pass.
      ground(s,tau<-.3?A:B);
      const wa=actor(s,"wa",A,"without",q.fromEl),wb=actor(s,"wb",B,"without",q.toEl);
      const orbit=(act,list,old)=>{for(const p of list){
        if(p.big)continue;
        const vx=p.b.cx-X,vy=p.b.cy-Y,r=hypot(vx,vy),i=1+min(3,Math.floor(4*pr(r,first,far))),end=-.17-.09*[0,2,0,3,1][i],x=pr(tau,end-.42,end),dir=i%2?-1:1,span=dir*74*PI/180;
        const k=x<.5?(x/.5)**2.4*span:-span*(1-out((x-.5)/.5,3)),h=k+dir*.03*ring(tau-end,4,14),w=x<.5?1-pr(x,.3,.5)**2:out(pr(x,.5,.75),2);
        nudge(act,p,(x<.5)===old?{x:vx*cos(h)-vy*sin(h)-vx,y:vx*sin(h)+vy*cos(h)-vy,r:h*180/PI*.35,s:.55+.45*w}:{o:0});
      }};
      orbit(wa,q.piecesA,true);orbit(wb,q.piecesB,false);
      const x=pr(tau,-.5,0),k=x<.5?(x/.5)**2.6*118:-118*(1-out((x-.5)/.5,3)),g=smooth(x);
      carrier(s,A,B,q.fromEl,q.toEl,a,b)(x<.5?0:1,{x:lerp(a.cx,b.cx,g),y:lerp(a.cy,b.cy,g),r:k+2.2*ring(tau,4,14)},lerp(1,b.m/a.m,g));
      if(x>=.5)above(s,B,q,wb);
      return;
    }
    const R=Array.from({length:N+1},(_,i)=>i?first+(far-first)*((i-1)/(N-1))**1.25:0);
    for(let i=N-1;i>=0;i--){
      const end=i?-.17-.09*[0,2,0,3,1][i]:0,t0=end-(i?.42:.5),x=pr(tau,t0,end),dir=i%2?-1:1,span=dir*(i?58:118),half=x<.5;
      const k=half?(x/.5)**2.6*span:-span*(1-out((x-.5)/.5,3)),kick=dir*2.2*ring(tau-end,4,14),act=actor(s,"r"+i,half?A:B,"all"),src=half?A:B;
      act.box.style.zIndex=String(20-i);
      bleed(act,src);
      const o=R[i+1]+.6,r=R[i];
      const circ=(r,f)=>"M"+(X-r)+" "+Y+"a"+r+" "+r+" 0 1 "+f+" "+2*r+" 0a"+r+" "+r+" 0 1 "+f+" "+-2*r+" 0Z";
      act.box.style.clipPath='path(evenodd,"'+circ(o,1)+(r?circ(r,0):"")+'")';
      act.box.style.transform="translate("+px(X)+","+px(Y)+") rotate("+(k+kick).toFixed(3)+"deg) translate("+px(-X)+","+px(-Y)+")";
    }
  }};

  function play(name,A,B,t,{from,to,at,dur,dir}={}){
    const c=book[name];
    if(!c)throw Error("cuts: unknown handoff "+name+". Use "+Object.keys(book).join(", "));
    if(!Number.isFinite(at))throw Error("cuts: give the accent time as at");
    if(env.fit[name]==="avoid")throw Error("cuts: this style does not suit "+name+". Use "+Object.keys(book).filter(n=>env.fit[n]!=="avoid").join(", "));
    const k=dur?dur/(c.lead+c.tail):1,real=(t-at)/k,tau=env.step&&real>-c.lead&&real<c.tail?max(-c.lead+1e-6,Math.floor(real*k*env.step+1e-6)/env.step/k):real,host=A.parentElement;
    const idle=()=>{const s=stages.get(host);if(s&&s.A===A&&s.B===B)dropStage(host)};
    if(tau<=-c.lead){pose(A,true);pose(B,false,1);idle();return {phase:"A"}}
    const over=tau>=c.tail;
    if(over&&!c.keep){pose(A,false,1);pose(B,true);idle();return {phase:"B"}}
    pose(A,true);pose(B,true);
    const s=stageOf(A,B,name),fromEl=find(A,from),toEl=find(B,to);
    const q={tau,dir,fromEl,toEl,a:boxIn(s,fromEl),b:boxIn(s,toEl),W:s.W,H:s.H};
    still=1-smooth(pr(tau,c.tail-.2,c.tail));
    if(over){pose(A,false,1);s.el.style.background="none";s.el.querySelector("[data-trace]")?.remove();c.rest(s,A,B,q);return {phase:"B"}}
    q.piecesA=pieces(s,A,fromEl);q.piecesB=pieces(s,B,name==="slice"?null:toEl);
    s.el.style.background=shared()?"none":rgb(surface(tau<0?A:B));
    if(s.ground&&!shared()){s.ground.forEach(n=>n.remove());s.ground=null}
    s.el.querySelector("[data-trace]")?.remove();
    c.draw(s,A,B,q);
    if(shared())furniture(s,tau<0?A:B);
    pose(A,false);pose(B,false);
    A.dataset.oilTransition=B.dataset.oilTransition="1";
    return {phase:"seam",tau};
  }
  function beats(name,{at=0,dur}={}){
    const c=book[name],k=dur?dur/(c.lead+c.tail):1;
    return {start:at-c.lead*k,...Object.fromEntries(Object.entries(c.beats).map(([n,v])=>[n,at+v*k])),end:at+c.tail*k};
  }
  const api=Object.freeze({play,beats,use,get style(){return styled?env:null},names:Object.freeze(Object.keys(book)),
    ...Object.fromEntries(Object.keys(book).map(n=>[n,(A,B,t,o)=>play(n,A,B,t,o)]))});
  kit.cuts=api;
})(typeof window==="undefined"?globalThis:window);
