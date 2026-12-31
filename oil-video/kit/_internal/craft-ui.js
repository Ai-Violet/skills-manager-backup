// Deterministic, seekable DOM primitives. Geometry uses stage CSS pixels.
(function(root){
  "use strict";
  const clamp=x=>Math.max(0,Math.min(1,x)),px=x=>x+"px";
  const papers=["#FBF3D5","#E3EFFB","#F9E6EA","#E4F2EA","#EFEAF8"];
  function node(parent,tag,styles={},text){
    const el=document.createElement(tag);
    Object.assign(el.style,{boxSizing:"border-box",minWidth:"0"},styles);
    if(text!=null)el.textContent=text;
    parent.append(el);return el;
  }
  function vector(parent,tag,attrs){
    const el=document.createElementNS("http://www.w3.org/2000/svg",tag);
    for(const [k,v] of Object.entries(attrs))el.setAttribute(k,v);
    parent.append(el);return el;
  }
  function panel(parent,o,kind,w,h){
    const el=node(parent,"div",{position:"absolute",left:px(o.x??0),top:px(o.y??0),
      width:px(o.width??w),height:px(o.height??h),padding:"16px",overflow:"hidden",
      borderRadius:"14px",background:"#fff",color:"#202B37",font:"500 16px/1.4 system-ui",
      boxShadow:o.flat?"none":"inset 0 0 0 1px #26374b19,0 4px 14px #26374b10",
      border:o.flat?"1px solid rgba(15,23,42,.11)":"none"});
    el.dataset.oilCraft=kind;
    if(o.sourceId!=null)el.dataset.sourceId=o.sourceId;
    return el;
  }
  const say=(zh,en)=>root.OilKit?.language?.say(zh,en)??zh;
  function createPaperNote(parent,o={}){
    const el=panel(parent,o,"paper-note",248,184);
    if(o.flat)el.dataset.oilFlat="1";
    const paper=node(el,"div",{position:"absolute",inset:0,padding:"20px 22px 26px",overflowWrap:"anywhere",
      background:o.color??papers[o.colorIndex??0],boxShadow:o.flat?"inset 0 0 0 1px rgba(15,23,42,.10)":"inset 0 0 0 1px #432b1712,inset 0 -2px #432b1710"});
    Object.assign(el.style,{borderRadius:"3px",background:"transparent",overflow:"visible",padding:0,border:"none"});
    const shape="polygon(0 0,100% 0,100% calc(100% - 22px),calc(100% - 22px) 100%,0 100%)";
    paper.style.clipPath=shape;
    if(o.title)node(paper,"div",{fontWeight:700,fontSize:"19px",marginBottom:"8px"},o.title);
    const body=node(paper,"div",{whiteSpace:"pre-wrap"},o.text);
    const fold=vector(paper,"svg",{width:28,height:28,viewBox:"0 0 28 28"});
    Object.assign(fold.style,{position:"absolute",bottom:0,right:0});
    vector(fold,"path",{d:"M4 28 Q8 13 3 4 Q18 8 28 5 L28 28Z",fill:o.flat?"#503c2012":"#503c2024"});
    vector(fold,"path",{d:"M6 28 Q10 14 6 6 Q19 9 28 6Z",fill:"#ffffff99",stroke:"#563b201f"});
    function setLift(u){
      u=clamp(u);
      el.style.boxShadow="none";
      el.style.filter=o.flat?"none":"drop-shadow(0 1px 1px rgba(52,38,18,"+(.15-.12*u)+")) drop-shadow(0 "+px(2+12*u)+" "+px(2+10*u)+" rgba(52,38,18,.14))";
    }
    setLift(o.lift??0);
    function applySuspendedDrag(sample){
      const {bodyX,bodyY,bodyAngleDeg,pinOffset=[0,-.45],lift}=sample;
      const x=(.5+pinOffset[0])*100+"%",y=(.5+pinOffset[1])*100+"%";
      // Keep fractional shadow rasterization local across arbitrary seeks.
      if(el.style.left!=="0px"||el.style.top!=="0px")Object.assign(el.style,{left:"0px",top:"0px"});
      Object.assign(el.style,{willChange:"transform",transformOrigin:x+" "+y,
        transform:"translate3d("+px(bodyX)+","+px(bodyY)+",0) translate(-"+x+",-"+y+") rotate("+bodyAngleDeg+"deg)"});
      setLift(lift);
    }
    return {el,paper,body,setLift,applySuspendedDrag};
  }
  const editorial={
    sky:["#A7D0F9","#224160"],blush:["#F8C5DB","#573041"],
    mint:["#9EE0B1","#355331"],lilac:["#DEC8F5","#3F3652"],
    peach:["#F2B98E","#59402B"],butter:["#F7E395","#52492A"]
  };
  function createEditorialTile(parent,o={}){
    const width=o.width??360,height=o.height??300,radius=o.radius??18;
    const tone=o.tone??o.color??"sky",period=o.period??10;
    if(!Object.hasOwn(editorial,tone)||![width,height,radius].every(Number.isFinite)||width<=0||height<=0||radius<0)
      throw Error("Invalid editorial tile geometry or tone");
    if(o.texture===true&&!(Number.isFinite(period)&&period>=8&&period<=12))throw Error("Editorial texture period must be 8–12px");
    const [paper,ink]=editorial[tone],padding=Math.round(Math.min(width,height)*.07);
    const font=o.fontSize??Math.max(16,Math.min(o.portrait?54:36,Math.floor(Math.min(height*.096,width*(o.portrait?.088:.073)))));
    const leading=Math.ceil(font*1.29);
    const lines=o.lines??(o.title!=null?[o.title,o.text??o.caption??""]:String(o.text??o.caption??"").split("\n"));
    if(!Number.isFinite(font)||font<=0||!Array.isArray(lines)||!lines.length||lines.length>2||lines.some(s=>/[\r\n]/.test(s)))
      throw Error("Use one or two lines of editorial copy");
    const stageHeight=Math.min(Math.round(.65*height),height-padding-2*leading);
    const key=(o.index!=null?"tile "+(o.index+1)+" ":"")+(o.sourceId??tone);
    if(stageHeight<height*.4)throw Error("Editorial tile too short for copy "+key);
    const el=node(parent,"div",{position:"absolute",left:px(o.x??0),top:px(o.y??0),width:px(width),height:px(height),
      background:paper,color:ink,border:"none",boxShadow:"none",borderRadius:px(radius)});
    el.dataset.oilCraft="editorial-tile";el.dataset.tone=tone;
    if(o.sourceId!=null)el.dataset.sourceId=o.sourceId;
    const stage=node(el,"div",{position:"relative",display:"grid",placeItems:"center",height:px(stageHeight),paddingTop:o.portrait?px(stageHeight*.18):"0",
      borderRadius:px(radius)+" "+px(radius)+" 0 0"});
    if(o.texture===true){
      const c=parseInt(ink.slice(1),16);
      const rgba=a=>"rgba("+(c>>16)+","+((c>>8)&255)+","+(c&255)+","+a+")";
      stage.style.backgroundImage="linear-gradient(90deg,"+[0,.003,.01,.017,.02,.017,.01,.003,0].map(rgba).join(",")+")";
      stage.style.backgroundSize=px(period)+" 100%";
    }
    const copy=node(el,"div",{height:px(height-stageHeight),background:paper,borderRadius:"0 0 "+px(radius)+" "+px(radius),
      font:"400 "+px(font)+"/"+px(leading)+' system-ui,"PingFang SC",sans-serif',display:"grid",alignContent:o.portrait?"start":"center",
      padding:"0 "+px(padding)+" "+px(padding*.45),letterSpacing:"-.015em",whiteSpace:"pre"});
    const labels=lines.map((line,i)=>node(copy,"div",{height:px(leading),fontWeight:i?400:600,
      fontSize:px(i?Math.round(font*.88):font)},line));
    function validate(){
      if(!el.offsetWidth)throw Error("Mount tile in a visible parent before measuring copy");
      if(labels.some(n=>n.scrollWidth>n.clientWidth||n.scrollHeight>n.clientHeight+1)||copy.scrollHeight>copy.clientHeight+1)
        throw Error("Editorial copy overflows "+key+". Shorten text or enlarge tile.");
      const area=stage.getBoundingClientRect(),label=copy.getBoundingClientRect();
      for(const graphic of stage.querySelectorAll("*")){
        if(graphic.closest("defs,clipPath,mask,symbol")||getComputedStyle(graphic).display==="none")continue;
        const r=graphic.getBoundingClientRect();
        if(!(r.width||r.height))continue;
        if(r.left<area.left-1||r.right>area.right+1||r.top<area.top-1||r.bottom>Math.min(area.bottom,label.top)+1)
          throw Error("Editorial graphic overflows "+key+" ("+graphic.localName+")");
      }
    }
    try{
      if(typeof o.draw==="function")o.draw(stage,{ink,paper,width,height:stageHeight});
      if(o.graphic)stage.append(o.graphic);
      validate();
    }catch(e){el.remove();throw e}
    return {el,stage,copy,labels,ink,paper,validate};
  }
  function createEditorialMosaic(parent,{width,height,tiles,gap=2,radius=18,x=0,y=0,texture=false,period=10,sourceId}={}){
    const n=tiles?.length;
    if(!Array.isArray(tiles)||![2,3,4,6].includes(n)||![width,height,gap,radius].every(Number.isFinite)||width<=0||height<=0||gap<0||radius<0)
      throw Error("Expected 2, 3, 4 or 6 editorial tiles and dimensions");
    const el=node(parent,"div",{position:"absolute",left:px(x),top:px(y),width:px(width),height:px(height),
      borderRadius:px(radius),background:"#fff",boxShadow:"none",border:"none"});
    el.dataset.oilCraft="editorial-mosaic";
    if(sourceId!=null)el.dataset.sourceId=sourceId;
    const weights=n===6?[.38,.29,.33]:[.56,.44],available=width-gap*(weights.length-1);
    const boxes=[];
    let left=0;
    const portrait=height>width;
    if(portrait){
      const cols=n<=3?1:2,rows=n/cols;
      const w=(width-gap*(cols-1))/cols,h=(height-gap*(rows-1))/rows;
      for(let i=0;i<n;i++)boxes.push({x:(i%cols)*(w+gap),y:Math.floor(i/cols)*(h+gap),width:w,height:h});
    }else for(const [i,weight] of weights.entries()){
      const w=i===weights.length-1?width-left:Math.round(weight*available);
      const split=n>=4||n===3&&i===1;
      const h=split?Math.round((height-gap)*(i%2 ? .43 : .54)):height;
      boxes.push({x:left,y:0,width:w,height:h});
      if(split)boxes.push({x:left,y:h+gap,width:w,height:height-h-gap});
      left+=w+gap;
    }
    if(!portrait)boxes.sort((a,b)=>Number(a.y>0)-Number(b.y>0)||a.x-b.x);
    try{
      const items=tiles.map((tile,i)=>createEditorialTile(el,{texture,period,sourceId,...tile,portrait,index:i,
        tone:tile.tone??tile.color??Object.keys(editorial)[i],radius,...boxes[i]}));
      return {el,tiles:items,validate:()=>items.forEach(t=>t.validate())};
    }catch(e){el.remove();throw e}
  }
  function createEvidenceSlice(parent,o={}){
    if(!["demo","evidence"].includes(o.mode))throw Error("Explicit evidence or demo mode required");
    if(o.mode==="evidence"&&(!o.sourceId||!(o.src||o.rows?.length)))throw Error("Evidence requires a source and content");
    const el=panel(parent,o,"evidence-slice",360,214);
    el.dataset.mode=o.mode;
    node(el,"div",{font:"600 12px/20px system-ui",letterSpacing:".06em",marginBottom:"8px",color:"#47586C"},o.mode==="demo"?"DEMO":"SOURCE · "+o.sourceId);
    const area=node(el,"div",{position:"relative",height:"calc(100% - 28px)",overflow:"hidden",borderRadius:"6px",background:"#f5f7fa"});
    let img;
    if(o.src){
      img=node(area,"img",{display:"block",width:"100%",height:"100%",objectFit:"contain"});
      img.src=o.src;img.alt=o.alt??"";
      if(o.focus){
        const {x,y,width,height}=o.focus;
        node(area,"div",{position:"absolute",left:px(x),top:px(y),width:px(width),height:px(height),
          border:"2px solid #6acaca",borderRadius:"5px",boxShadow:"0 0 0 4096px #10213877"});
      }
    }
    const rows=(o.rows??[]).map(s=>node(area,"div",{font:"14px/26px ui-monospace,monospace",
      whiteSpace:"pre",paddingLeft:"10px",borderLeft:"3px solid transparent"},s));
    function setChangedRow(idx,progress=1){
      rows.forEach((r,i)=>{
        const u=i===idx?clamp(progress):0;
        r.style.backgroundColor="rgba(47,187,139,"+.18*u+")";
        r.style.borderLeftColor="rgba(11,133,91,"+u+")";
      });
    }
    return {el,img,rows,setChangedRow};
  }
  function createMediaTray(parent,o={}){
    const el=panel(parent,o,"media-tray",440,122),heads=[];
    Object.assign(el.style,{display:"flex",gap:"10px"});
    for(const item of o.items??[]){
      const cell=node(el,"div",{position:"relative",flex:"1",overflow:"hidden",borderRadius:"8px",
        background:"#edf2f7",display:"grid",placeItems:"center",fontSize:"13px"});
      if(item.sourceId)cell.dataset.sourceId=item.sourceId;
      if(item.disabled||!["audio","video","image"].includes(item.type)){
        cell.setAttribute("aria-disabled","true");cell.textContent=item.reason??"Unsupported";continue;
      }
      if(item.type==="audio"){
        const a=item.amplitudes??o.amplitudes;
        if(!a?.length)throw Error("Waveform requires amplitudes");
        const svg=vector(cell,"svg",{viewBox:"0 0 "+a.length*3+" 100",width:"100%",height:"100%",preserveAspectRatio:"none"});
        a.forEach((v,i)=>{
          const h=Math.max(1,clamp(Math.abs(v))*90);
          vector(svg,"rect",{x:i*3,y:50-h/2,width:2,height:h,rx:1,fill:"#377b82"});
        });
        heads.push(node(cell,"div",{position:"absolute",top:0,bottom:0,width:"2px",background:"#da5037"}));
      }else{
        const video=item.type==="video"&&!item.thumbnail&&!item.poster;
        const media=node(cell,video?"video":"img",{width:"100%",height:"100%",objectFit:"cover",position:"absolute"});
        if(video){media.muted=true;media.preload="auto";media.dataset.oilTime=String(item.time??0)}
        media.src=item.thumbnail??item.poster??item.src;
        if(video)media.currentTime=item.time??0;
      }
    }
    function setPlayhead(u){for(const h of heads)h.style.left="calc("+100*clamp(u)+"% - "+2*clamp(u)+"px)"}
    setPlayhead(0);
    return {el,heads,setPlayhead};
  }
  function createMetricBar(parent,o={}){
    if(typeof o.unit!=="string"||!o.unit.trim()||!Number.isFinite(o.baseline))throw Error("Explicit unit and baseline required");
    const el=panel(parent,o,"metric-bar",360,122),start=o.start??o.startTime??0;
    const line=node(el,"div",{display:"flex",justifyContent:"space-between",fontVariantNumeric:"tabular-nums"});
    node(line,"span",{fontWeight:650},o.label??o.dimension??o.unit);
    const value=node(line,"strong");
    const track=node(el,"div",{height:"9px",borderRadius:"5px",margin:"15px 0 10px",background:"#eaf0f4",overflow:"hidden"});
    const bar=node(track,"div",{height:"100%",background:o.color??"#247d75"});
    node(el,"div",{fontSize:"13px",color:"#536377"},(o.dimension??"")+" · Baseline "+o.baseline+" "+o.unit+" · "+start+"s");
    function render(t,v=o.value){
      const ready=t>=start&&Number.isFinite(v);
      value.textContent=ready?v+" "+o.unit:say("待测","Pending");
      const max=o.max??Math.max(Math.abs(o.baseline),Math.abs(v),1);
      bar.style.width=(ready?100*clamp(Math.abs(v)/max):0)+"%";
    }
    render(-Infinity);
    return {el,value,bar,render};
  }
  // A 36-unit grid keeps the stroke and optical centers consistent across tools.
  const canvasIcons={
    sticky:"M13 4H23M10.5 8H25.5M11 12H25Q28 12 28 15V29Q28 32 25 32H11Q8 32 8 29V15Q8 12 11 12Z",
    pen:"M30 18A12 12 0 1 1 6 18A12 12 0 1 1 30 18ZM12.7 28.5L15 19H21L23.3 28.5",
    text:"M4 13V10Q4 7 7 7H29Q32 7 32 10V13M4 23V26Q4 29 7 29H29Q32 29 32 26V23",
    shape:"M12.5 22A9.5 9.5 0 1 1 23 11.5M15.5 11.5H28.5Q31.5 11.5 31.5 14.5V27.5Q31.5 30.5 28.5 30.5H15.5Q12.5 30.5 12.5 27.5V14.5Q12.5 11.5 15.5 11.5Z",
    card:"M9 7H27Q30 7 30 10V26Q30 29 27 29H9Q6 29 6 26V10Q6 7 9 7ZM12 17.5H24M12 22.5H20",
    table:"M7 7H29Q32 7 32 10V26Q32 29 29 29H7Q4 29 4 26V10Q4 7 7 7ZM18 7V29M4 14.3H32M4 21.7H32",
    clip:"M27.8 20L19 28.8A7.2 7.2 0 0 1 8.8 18.6L20.5 6.9A4.7 4.7 0 0 1 27.2 13.6L15.3 25.5A2.2 2.2 0 0 1 12.2 22.4L21.3 13.3",
    select:"M8 5L29 20L20 21L24 29L19 31L15 22L9 28Z",
    hand:"M11 18V9A2 2 0 0 1 15 9V16V6A2 2 0 0 1 19 6V16V8A2 2 0 0 1 23 8V17V12A2 2 0 0 1 27 12V21Q27 26 23 30H14L6 20Q4 16 8 16L11 19"
  };
  function createCanvasToolbar(parent,{tools,active=null,inkColor="#DC2626",flat=true,x=0,y=0,position="absolute"}={}){
    const idOf=id=>id==="attachment"||id==="paperclip"?"clip":id;
    const extra=active==="select"||active==="hand"?["select","hand"]:[];
    const ids=(tools??["sticky",...extra,"pen","text","shape","card","table","clip"]).map(idOf);
    if(!ids.length||new Set(ids).size!==ids.length||ids.some(id=>!Object.hasOwn(canvasIcons,id)))
      throw Error("Expected distinct canvas tools");
    const el=node(parent,"div",{position,left:px(x),top:px(y),display:"flex",gap:"15px",width:"max-content",
      height:"74px",zIndex:60,boxShadow:"none",filter:"none"});
    el.dataset.oilCraft="canvas-toolbar";
    el.setAttribute("role","toolbar");
    const surface={position:"relative",height:"74px",borderRadius:"999px",border:"1px solid #171a2024",
      background:flat?"#fff":"linear-gradient(#ffffffed,#f7f8faaf 28%,#fffffff2)",
      backdropFilter:flat?"none":"blur(22px) saturate(155%)",filter:"none",
      boxShadow:flat?"none":"inset 0 1px 1px #fff,0 5px 16px #1723360d"};
    const buttons=new Map(),main=ids.filter(id=>id!=="sticky"),step=88;
    const highlight={position:"absolute",top:"8px",height:"56px",borderRadius:"999px",background:"#e8eef7"};
    let inkDot,stickyLight,slider;
    function button(host,id,left){
      const b=node(host,"button",{position:"absolute",left:px(left),top:"2px",width:"68px",height:"68px",
        display:"grid",placeItems:"center",padding:0,margin:0,appearance:"none",border:0,borderRadius:"50%",
        background:"transparent",color:"#000",filter:"none",boxShadow:"none"});
      b.type="button";b.dataset.tool=id;b.setAttribute("aria-label",id);
      const s=vector(b,"svg",{width:46,height:46,viewBox:"0 0 36 36",fill:"none",stroke:"currentColor",
        "stroke-width":2,"stroke-linecap":"round","stroke-linejoin":"round","aria-hidden":"true"});
      vector(s,"path",{d:canvasIcons[id]});
      if(id==="text"){
        for(const cx of [4,32])vector(s,"circle",{cx,cy:18,r:1.7,fill:"currentColor",stroke:"none"});
        vector(s,"path",{d:"M17.5 11.5L18.5 13M12.5 15V13.5H23.5V15M15 16.5H21L18 19V24H16M12.5 20H23.5","stroke-width":1.5});
      }else if(id==="card")vector(s,"path",{d:"M7 11V9Q7 8 9 8H27Q29 8 29 9V11Z",fill:"currentColor"});
      else if(id==="pen"){
        vector(s,"path",{d:"M15 19L18 12.5L21 19Z",fill:"currentColor"});
        inkDot=vector(s,"circle",{cx:29,cy:28,r:4.6,stroke:"#fff","stroke-width":1.6});
      }
      buttons.set(id,b);
    }
    if(ids.includes("sticky")){
      const side=node(el,"div",{...surface,width:"74px"});
      stickyLight=node(side,"div",{...highlight,left:"8px",width:"56px"});
      button(side,"sticky",2);
    }
    if(main.length){
      const pill=node(el,"div",{...surface,width:px(78+(main.length-1)*step)});
      slider=node(pill,"div",{...highlight,left:"6px",width:"64px"});
      main.forEach((id,i)=>button(pill,id,4+i*step));
    }
    function index(id){
      if(id!=null&&!buttons.has(id))throw Error("Unknown canvas tool: "+id);
      return main.indexOf(id);
    }
    function render({active:next=active,fromActive=active,transitionU=1,inkColor:color=inkColor,press=0}={}){
      const to=idOf(next),from=idOf(fromActive),a=index(from),b=index(to);
      const t=clamp(transitionU),u=t*t*(3-2*t);
      const weight=id=>(from===id?1-u:0)+(to===id?u:0);
      if(slider){
        const slot=a<0?b:b<0?a:a+(b-a)*u;
        slider.style.transform="translate3d("+px(Math.max(0,slot)*step)+",0,0)";
        slider.style.opacity=String((a<0?0:1-u)+(b<0?0:u));
      }
      if(stickyLight)stickyLight.style.opacity=String(weight("sticky"));
      if(inkDot){
        inkDot.setAttribute("fill",color);
        inkDot.style.opacity=String(weight("pen"));
      }
      for(const [id,b] of buttons){
        b.setAttribute("aria-pressed",String(id===to));
        b.firstChild.style.transform="scale("+(id===to ? 1-.09*clamp(press) : 1)+")";
      }
    }
    function getToolAnchor(toolId){
      const id=idOf(toolId);
      index(id);
      const b=buttons.get(id),host=position==="fixed"?null:el.offsetParent;
      if(root.OilKit.canvas)return root.OilKit.canvas.resolveTargetPoint(b,{host});
      return {x:el.offsetLeft+b.parentElement.offsetLeft+1+b.offsetLeft+b.offsetWidth/2,
        y:el.offsetTop+b.parentElement.offsetTop+1+b.offsetTop+b.offsetHeight/2};
    }
    render();
    return {el,buttons,slider,inkDot,render,getToolAnchor};
  }
  const dockAliases={finder:"files",launchpad:"layers",safari:"compass",messages:"chat",notes:"journal",trash:"bin"};
  const dockKey=id=>Object.hasOwn(dockAliases,id)?dockAliases[id]:id;
  const dockColors={
    files:"#fff,#edf2f8",layers:"#f8faff,#e5ecf8",compass:"#fff,#eef3fa",chat:"#48d18c,#17985d",
    journal:"#fff,#f3f5f8",terminal:"#2a3242,#111620",settings:"#e7edf4,#b4c1d1",studio:"#1c273b,#0b101b",bin:null
  };
  const dockNames=()=>say({files:"文件箱",layers:"应用",compass:"浏览器",journal:"笔记",terminal:"终端",
    chat:"消息",settings:"设置",studio:"创作台",bin:"废纸篓"},{files:"Files",layers:"Apps",compass:"Browser",journal:"Notes",terminal:"Terminal",
    chat:"Messages",settings:"Settings",studio:"Studio",bin:"Trash"});
  const glass={background:"rgba(248,250,252,.46)",backdropFilter:"blur(28px) saturate(190%)",
    boxShadow:"inset 0 1px 0 rgba(255,255,255,.68),0 0 0 .5px rgba(15,23,42,.12),0 14px 36px rgba(15,23,42,.22)",
    border:"1px solid rgba(255,255,255,.42)"};
  let dockPaintId=0;
  function artwork(el,id){
    const s=vector(el,"svg",{width:"100%",height:"100%",viewBox:"0 0 64 64","stroke-linecap":"round","stroke-linejoin":"round"});
    const rect=(x,y,width,height,rx,fill,attrs={})=>vector(s,"rect",{x,y,width,height,rx,fill,...attrs});
    const circle=(cx,cy,r,fill,attrs={})=>vector(s,"circle",{cx,cy,r,fill,...attrs});
    const line=(d,stroke,width,opacity=1)=>vector(s,"path",{d,fill:"none",stroke,"stroke-width":width,opacity});
    // Every paint server belongs to one glyph, even for duplicate items or
    // multiple runtime instances sharing the same document.
    let defs;
    function gradient(stops,direction="down"){
      defs??=vector(s,"defs",{});
      let key;
      do{key="oil-dock-"+(++dockPaintId)}while(document.getElementById(key));
      const g=direction==="glow"?vector(defs,"radialGradient",{id:key,cx:"50%",cy:"46%",r:"54%"}):
        vector(defs,"linearGradient",{id:key,x1:0,y1:0,x2:direction==="down"?0:1,y2:direction==="right"?0:1});
      for(const [offset,color,opacity=1] of stops)vector(g,"stop",{offset,"stop-color":color,"stop-opacity":opacity});
      return "url(#"+key+")";
    }
    const ramp=(a,b,dir)=>gradient([[0,a],[1,b]],dir);
    if(id==="files"){
      vector(s,"path",{d:"M14 21a4 4 0 0 1 4-4h9.2a3 3 0 0 1 2.2 1l2 2.2a2 2 0 0 0 1.5.7H46a4 4 0 0 1 4 4v20a4 4 0 0 1-4 4H18a4 4 0 0 1-4-4Z",fill:ramp("#72c4ff","#3584f0")});
      rect(16.5,23.5,31,5,2,"#e6f4ff",{opacity:.9});
      rect(14,26,36,23,4.5,ramp("#58b3ff","#216de0"));
      line("M16 27.2h32","#b6e2ff",1,.85);
      rect(25.5,34.5,13,2.6,1.3,"#fff",{opacity:.48});
    }else if(id==="layers"){
      rect(15,28,28,20,4.5,ramp("#8fa8d6","#607cb3","diagonal"),{opacity:.62});
      rect(18.5,22,28,20,4.5,ramp("#48b7f5","#267ae8","diagonal"),{opacity:.88});
      rect(22,16,27,20,4.5,"#fff",{stroke:"#d5e2f5","stroke-width":1.2});
      circle(28,22.5,2.2,"#2b82f0");
      line("M33 22.5h11M27 28.5h14","#93a7c4",2.1);
    }else if(id==="compass"){
      circle(32,32,20.5,ramp("#47a7ff","#1b5ed6"));
      circle(32,32,18.5,"none",{stroke:"#fff",opacity:.28});
      line("M32 15.2v2.4M32 46.4v2.4M15.2 32h2.4M46.4 32h2.4","#fff",1.3,.68);
      const needle=vector(s,"g",{transform:"rotate(34 32 32)"});
      vector(needle,"path",{d:"M32 18.5 36.2 32H27.8Z",fill:"#ff5b4d"});
      vector(needle,"path",{d:"M32 45.5 36.2 32H27.8Z",fill:"#f1f5fb"});
      circle(32,32,2.2,"#1e293b",{stroke:"#fff","stroke-width":1.1});
    }else if(id==="chat"){
      vector(s,"path",{d:"M32 16.5c10.5 0 18.5 6.8 18.5 15.2 0 8.4-8 15.2-18.5 15.2-2.4 0-4.7-.4-6.9-1.1l-7.2 3.2 2.2-6.4c-4-2.8-6.6-6.6-6.6-10.9 0-8.4 8-15.2 18.5-15.2Z",fill:"#fff"});
      for(const x of [25.5,32,38.5])circle(x,31.7,2.3,"#23a76a",{opacity:.82});
    }else if(id==="journal"){
      rect(0,0,64,19,0,ramp("#f7c148","#e59724"));
      line("M0 19.5h64","#d9891b",1,.45);
      line("M12 29h40M12 38h40M12 47h40","#cbd5e1",1.3);
      line("M15 26.5h22M15 35.5h30M15 44.5h18","#64748b",2.2);
    }else if(id==="terminal"){
      rect(8,8,48,48,9,"#0d121b",{stroke:"#3c485e","stroke-width":1.2});
      for(const x of [15,20.5,26])circle(x,14.5,1.6,"#475569");
      line("M16 27.5 23.5 34 16 40.5","#e2e8f0",3.2);
      rect(28,38.2,11.5,3.2,1.6,"#38d9a9");
    }else if(id==="settings"){
      rect(13,16,38,14,7,ramp("#3b8ff6","#2563eb","right"));
      circle(44,23,5.2,"#fff");
      rect(13,34,38,14,7,"#7c8ba1",{opacity:.68});
      circle(20,41,5.2,"#fff");
    }else if(id==="studio"){
      rect(0,0,64,64,0,gradient([[0,"#38bdf8",.32],[1,"#38bdf8",0]],"glow"));
      rect(11,14,42,36,8.5,"#131c2e",{stroke:"#334563","stroke-width":1.4});
      const prism=gradient([[0,"#7dd3fc"],[.55,"#38bdf8"],[1,"#2563eb"]],"diagonal");
      vector(s,"path",{d:"M27 23.5 42.5 32 27 40.5Z",fill:prism,stroke:"#bae6fd"});
      line("M20 22v20","#7dd3fc",2.4,.88);
    }else if(id==="bin"){
      const body=gradient([[0,"#e2e8f0"],[.45,"#f8fafc"],[1,"#bcc8d8"]],"right");
      const edge={stroke:"#94a3b8","stroke-width":1.3};
      vector(s,"path",{d:"M16 17h32l-3.4 36.2a4 4 0 0 1-4 3.6H23.4a4 4 0 0 1-4-3.6Z",fill:body,...edge});
      vector(s,"ellipse",{cx:32,cy:17,rx:16.5,ry:4,fill:"#f1f5f9",...edge});
      vector(s,"ellipse",{cx:32,cy:17,rx:12.5,ry:2.2,fill:"#cbd5e1",opacity:.68});
      line("M24 25 25.4 49M32 25.5V49.5M40 25 38.6 49","#94a3b8",1.2,.65);
    }
  }
  function createMacDock(host,{items:spec=["finder","launchpad","safari","messages","notes","terminal","settings","studio",{divider:true},"trash"],
    bottomPx=22,iconSize=52,zIndex=60}={}){
    const el=node(host,"div",{position:"absolute",display:"flex",alignItems:"center",gap:px(iconSize*.16),
      left:"50%",bottom:px(bottomPx),transform:"translate3d(-50%,0,0)",padding:"9px 12px 16px",borderRadius:px(iconSize*.39),zIndex});
    const plate=node(el,"div",{...glass,position:"absolute",inset:0,borderRadius:"inherit"});
    const width=24+Math.max(0,spec.length-1)*iconSize*.16+spec.reduce((w,it)=>w+(it.divider?7:iconSize),0);
    const items=spec.map(value=>{
      const o=typeof value==="string"?{id:value}:value;
      if(o.divider)return {divider:true,el:node(el,"div",{width:"1px",height:px(iconSize*.86),margin:"0 3px",background:"#25364942",boxShadow:"1px 0 #ffffff47"})};
      const {id,label=dockNames()[dockKey(id)]??id,accent="#447bfe",iconSrc,glyph}=o;
      const slot=node(el,"div",{position:"relative",width:px(iconSize),height:px(iconSize)});
      const key=dockKey(id),preset=Object.hasOwn(dockColors,key)&&!iconSrc&&glyph==null;
      const bin=preset&&key==="bin";
      const icon=node(slot,"div",{position:"relative",display:"grid",placeItems:"center",width:"100%",height:"100%",overflow:"hidden",
        borderRadius:"22.5%",transformOrigin:"50% 100%",color:"white",font:"600 "+px(iconSize*.52)+" system-ui",
        background:bin?"transparent":preset?"linear-gradient("+dockColors[key]+")":accent,
        boxShadow:bin?"none":"0 1px 1px #0003,0 2px 4px #162b4c29",filter:bin?"drop-shadow(0 2px 1px #18284744)":"none"});
      icon.setAttribute("aria-label",label);icon.dataset.dockId=id;
      if(iconSrc)node(icon,"img",{width:"100%",height:"100%",objectFit:"contain"}).src=iconSrc;
      else if(preset)artwork(icon,key);
      else icon.textContent=glyph??String(label).slice(0,1);
      if(!bin)node(icon,"div",{position:"absolute",inset:0,borderRadius:"inherit",background:"linear-gradient(#ffffff24,transparent 45%,#00000009)",boxShadow:"inset 0 1px 1px #ffffffa8,inset 0 -1px 1px #0002"});
      const dot=node(slot,"div",{position:"absolute",left:"calc(50% - 2px)",bottom:"-10px",width:"4px",height:"4px",borderRadius:"50%",background:"#172435bf"});
      return {id,el:icon,dot,slot,bounce:0};
    });
    function setActive(ids){const active=new Set(Array.from(ids,dockKey));for(const item of items)if(item.dot)item.dot.hidden=!active.has(dockKey(item.id))}
    let hover=-1,strength=0;
    function layout(){
      const extra=items.map((item,i)=>item.divider?0:strength*.44*clamp(1-((i-hover)/2.1)**2));
      let dx=-extra.reduce((a,b)=>a+b,0)*iconSize/2;
      plate.style.transform="translate3d(0,0,0) scaleX("+(1-2*dx/width)+")";
      items.forEach((item,i)=>{
        const w=extra[i]*iconSize;
        (item.slot??item.el).style.transform="translate3d("+px(dx+w/2)+",0,0)";
        if(item.slot)item.el.style.transform="translate3d(0,"+px(-item.bounce*iconSize*.52)+",0) scale("+(1+extra[i])+")";
        dx+=w;
      });
    }
    function setHover(index,value=1){hover=index;strength=index>=0&&index<items.length?clamp(value):0;layout()}
    function setBounce(index,p){if(items[index]?.slot){p=clamp(p);items[index].bounce=4*p*(1-p);layout()}}
    setActive([]);layout();
    return {el,items,setActive,setHover,setBounce,getIconEl:id=>(items.find(v=>v.id===id)??items.find(v=>dockKey(v.id)===dockKey(id)))?.el};
  }
  function createMacMenuBar(host,{appName=say("文件","Files"),menus=say(["编辑","显示","前往","窗口","帮助"],["Edit","View","Go","Window","Help"]),timeText="9:41",height=32,zIndex=65,theme="light"}={}){
    const dark=theme==="dark";
    const el=node(host,"div",{...glass,position:"absolute",left:0,right:0,top:0,zIndex,height:px(height),display:"flex",
      alignItems:"center",gap:"20px",padding:"0 20px",color:dark?"#F8FAFC":"#101823",font:"500 14px/1 system-ui",whiteSpace:"nowrap",
      border:"none",boxShadow:dark?"0 1px rgba(255,255,255,.12)":"0 1px #10263a1f",
      background:dark?"rgba(18,22,32,.66)":"rgba(247,250,255,.52)"});
    function symbol(w,d,solid=false){
      const s=vector(el,"svg",{width:w,height:20,viewBox:"0 0 24 24"});
      vector(s,"path",{d,fill:solid?"currentColor":"none",stroke:solid?"none":"currentColor","stroke-width":2,"stroke-linecap":"round","stroke-linejoin":"round"});
      return s;
    }
    symbol(20,"M12 1L22 7L12 13L2 7ZM2 10L10.5 15V23L2 18ZM22 10L13.5 15V23L22 18Z",true);
    const appNameEl=node(el,"span",{fontWeight:700},appName);
    for(const label of menus)node(el,"span",{},label);
    node(el,"div",{flex:"1"});
    const battery=symbol(28,"M2 6H20Q22 6 22 8V16Q22 18 20 18H2Q0 18 0 16V8Q0 6 2 6M25 11V13");
    battery.style.overflow="visible";battery.firstChild.setAttribute("stroke-width",1.35);
    vector(battery,"rect",{x:2,y:8,width:17,height:8,rx:1.2,fill:"currentColor"});
    symbol(21,"M.6 8Q12 -2 23.4 8L21 10.6Q12 3 3 10.6ZM4.6 12.4Q12 6 19.4 12.4L17 15Q12 11 7 15ZM8.5 16.7Q12 13.8 15.5 16.7L12 20.7Z",true);
    const spotlightEl=symbol(19,"M17 10A7 7 0 1 1 3 10A7 7 0 1 1 17 10M15 15L21 21");
    spotlightEl.setAttribute("aria-label",say("搜索","Search"));
    const controls=symbol(19,"M6 4H18A3 3 0 0 1 18 10H6A3 3 0 0 1 6 4M6 14H18A3 3 0 0 1 18 20H6A3 3 0 0 1 6 14");
    for(const [cx,cy] of [[6,7],[18,17]])vector(controls,"circle",{cx,cy,r:2,fill:"currentColor"});
    const time=node(el,"span",{fontVariantNumeric:"tabular-nums"},timeText);
    return {el,appNameEl,spotlightEl,setAppName(name){appNameEl.textContent=name},setTime(text){time.textContent=text}};
  }
  (root.OilKit||={}).craftUi=Object.freeze({createCanvasToolbar,createMacDock,createMacMenuBar,createPaperNote,createEditorialTile,createEditorialMosaic,createEvidenceSlice,createMediaTray,createMetricBar});
})(window);
