// OilKit live authoring tools. All geometry is local to the supplied world layer.
// Render calls are absolute seeks, including after a tool has already faded out.
(function(root){
  "use strict";
  const kit=(root.OilKit||={}),blue="#2563EB";
  const clamp=u=>Math.max(0,Math.min(1,u));
  const smooth=u=>u*u*(3-2*u);
  const px=x=>x+"px";
  const resolve=el=>typeof el==="string"?document.querySelector(el):el;
  const finished=(t,start,dur)=>t>=start+dur-1e-9;
  function phase(t,start,dur,ease="smooth"){
    if(t<start)return 0;
    if(dur<=0||finished(t,start,dur))return 1;
    const fn=typeof ease==="function"?ease:ease==="linear"?u=>u:ease==="smooth"?smooth:kit.ease?.[ease];
    if(typeof fn!=="function")throw Error("Unknown authoring ease: "+ease);
    return clamp(fn((t-start)/dur));
  }
  const until=(t,at,dur=.16)=>at==null?1:1-phase(t,at,dur);
  function html(host,part,styles){
    const el=document.createElement("div");
    el.dataset.oilAuthoring=part;
    Object.assign(el.style,{position:"absolute",boxSizing:"border-box",pointerEvents:"none"},styles);
    resolve(host).append(el);
    return el;
  }
  function svg(host,kind,attrs){
    const el=document.createElementNS("http://www.w3.org/2000/svg",kind);
    for(const [key,value] of Object.entries(attrs))el.setAttribute(key,value);
    resolve(host).append(el);
    return el;
  }
  function rect(el,x,y,w,h){
    Object.assign(el.style,{left:px(Math.min(x,x+w)),top:px(Math.min(y,y+h)),width:px(Math.abs(w)),height:px(Math.abs(h))});
  }
  const badgeStyle={font:"700 11px/15px ui-monospace,monospace",whiteSpace:"nowrap",color:"#fff",borderRadius:"4px"};
  function frame(host,part,accent,label){
    // Composite the thin outline separately from the fading content. Under
    // fractional camera scale, partial repaints can otherwise round its edge differently.
    const el=html(host,part,{opacity:"0",overflow:"visible",willChange:"opacity"});
    // The border belongs to a child so even a subpixel box has exact corner coordinates.
    html(el,"outline",{inset:"0",border:"1.5px solid "+accent,borderRadius:"2px"});
    const handles=Array.from({length:4},(_,i)=>html(el,"handle",{
      width:"8px",height:"8px",background:"#fff",border:"1.5px solid "+accent,borderRadius:"1.5px",
      left:i%2?"100%":"0",top:i>1?"100%":"0",transform:"translate(-50%,-50%)"
    }));
    if(label)html(el,"label",{left:"0",bottom:"calc(100% + 7px)",font:"600 11px/15px system-ui",color:accent,whiteSpace:"nowrap"}).textContent=label;
    return {el,handles};
  }

  function createBoxDraw(host,{x,y,width,height,label="",accent=blue,showDim=true,contentEl=null,radius=18}){
    const {el,handles}=frame(host,"box",accent,label),content=resolve(contentEl);
    const dim=showDim?html(el,"dimensions",{...badgeStyle,background:accent,padding:"2px 7px",
      top:"calc(100% + 8px)",left:"50%",transform:"translateX(-50%)"}):null;
    function render(t,{start=0,drawDur,holdSelUntil,ease="handPull"}={}){
      const clock=kit.handClock(start,Math.hypot(width,height),drawDur);
      drawDur=clock.dur;
      const progress=phase(t,start,drawDur,ease),w=width*progress,h=height*progress;
      rect(el,x,y,w,h);
      el.style.opacity=String(phase(t,start,Math.min(.06,drawDur))*until(t,holdSelUntil));
      if(dim)dim.textContent=Math.round(Math.abs(w))+" × "+Math.round(Math.abs(h));
      if(content){
        const v=100*(1-progress),top=height<0?v:0,right=width<0?0:v;
        content.style.clipPath=finished(t,start,drawDur)?"none":"inset("+top+"% "+right+"% "+(v-top)+"% "+(v-right)+"% round "+px(radius)+")";
        content.style.opacity=String(smooth(clamp(progress/.22)));
      }
      return {cursorWorld:[x+w,y+h],cursorMode:t>=start&&!finished(t,start,drawDur)?"crosshair":"arrow",progress,width:w,height:h,clock};
    }
    if(content){
      Object.assign(content.style,{opacity:"0",position:"absolute",boxSizing:"border-box",margin:"0"});
      rect(content,x,y,width,height);
    }
    return {el,handles,dim,render};
  }

  const segmenter=typeof Intl.Segmenter==="function"?new Intl.Segmenter(undefined,{granularity:"grapheme"}):null;
  const typing=new WeakMap();
  function renderLiveTyping(textEl,fullText,t,{start=0,dur=1,caretUntil=start+dur+.4,caretColor=blue}={}){
    const el=resolve(textEl),value=String(fullText);
    let row=typing.get(el);
    if(!row||row.value!==value){
      const caret=document.createElement("span"),text=document.createTextNode("");
      caret.dataset.oilAuthoring="caret";
      caret.setAttribute("aria-hidden","true");
      Object.assign(caret.style,{display:"inline-block",width:"2px",height:"1.05em",verticalAlign:"-.13em",marginLeft:"2px",marginRight:"-4px"});
      const clusters=segmenter?Array.from(segmenter.segment(value),s=>s.segment):Array.from(value);
      row={caret,text,clusters,value};
      typing.set(el,row);
    }
    const {caret,text,clusters}=row;
    if(text.parentNode!==el||caret.parentNode!==el)el.replaceChildren(text,caret);
    const progress=phase(t,start,dur,"linear"),count=Math.min(clusters.length,Math.floor(progress*clusters.length+1e-9));
    text.data=clusters.slice(0,count).join("");
    const caretVisible=t>=start&&t<caretUntil&&Math.floor((t-start)*6+1e-9)%2===0;
    caret.style.backgroundColor=caretColor;
    caret.style.opacity=caretVisible?"1":"0";
    return {count,progress,caretVisible,caret};
  }

  function createPullConnector(svgHost,{from,to,color=blue,strokeWidth=2.6,archPx=-22,showPorts=true,portHost=null,packetEl=null,packetAt=1}){
    const el=svg(svgHost,"g",{"data-oil-authoring":"connector","pointer-events":"none"});
    const path=svg(el,"path",{fill:"none",stroke:color,"stroke-width":strokeWidth,"stroke-linecap":"round"});
    // A separate arrowhead avoids document-wide marker IDs and supports multiple connectors.
    const arrow=svg(el,"path",{fill:color,d:"M0 0 L-14 -5.5 L-11 0 L-14 5.5 Z",opacity:0});
    const host=resolve(portHost)??el;
    function port([x,y]){
      if(host.namespaceURI===el.namespaceURI){
        const g=svg(host,"g",{"data-oil-authoring":"port","pointer-events":"none",transform:"translate("+x+" "+y+")"});
        svg(g,"circle",{r:9,fill:color,"fill-opacity":.18});
        svg(g,"circle",{r:5,stroke:color,"stroke-width":2,fill:"#fff"});
        g.style.opacity="0";return g;
      }
      return html(host,"port",{left:px(x),top:px(y),width:"12px",height:"12px",borderRadius:"50%",
        transform:"translate(-50%,-50%)",background:"#fff",border:"2px solid "+color,opacity:"0",
        boxShadow:"0 0 0 3px color-mix(in srgb, "+color+" 18%, transparent)"});
    }
    const ports=showPorts?[port(from),port(to)]:[];
    const packet=resolve(packetEl);
    if(packet)packet.style.opacity="0";
    path.style.opacity="0";
    function render(t,{portIn=0,pullStart=0,pullDur=.72,portOut=null,ease="studioWhip"}={}){
      const progress=phase(t,pullStart,pullDur,ease),snapped=progress>.92;
      const [x,y]=from,dx=to[0]-x,dy=to[1]-y,horizontal=Math.abs(dx)>=Math.abs(dy);
      const bend=progress===1?0:archPx*Math.sin(Math.PI*progress);
      const tipX=progress===1?to[0]:x+dx*progress+(horizontal?0:bend);
      const tipY=progress===1?to[1]:y+dy*progress+(horizontal?bend:0);
      const ax=horizontal?(tipX-x)*.45:0,ay=horizontal?0:(tipY-y)*.45;
      path.setAttribute("d","M "+x+" "+y+" C "+[x+ax,y+ay,tipX-ax,tipY-ay,tipX,tipY].join(" "));
      path.style.opacity=progress>0?"1":"0";
      const reveal=smooth(clamp((progress-.92)/.08));
      arrow.setAttribute("transform","translate("+tipX+" "+tipY+") rotate("+Math.atan2(ay,ax)*180/Math.PI+")");
      arrow.setAttribute("opacity",reveal);
      if(showPorts){
        const op=phase(t,portIn,.14)*until(t,portOut);
        ports[0].style.opacity=String(op);
        ports[1].style.opacity=String(op*reveal);
      }
      const cursorMode=t<portIn||snapped?"arrow":t<pullStart?"hand-open":"hand-grab";
      const headWorld=[tipX,tipY];
      if(packet){
        const fraction=clamp(typeof packetAt==="function"?packetAt(progress):packetAt);
        const p=path.getPointAtLength(path.getTotalLength()*fraction);
        if(packet.namespaceURI===el.namespaceURI)packet.setAttribute("transform","translate("+p.x+" "+p.y+")");
        else Object.assign(packet.style,{position:"absolute",left:px(p.x),top:px(p.y),transform:"translate(-50%,-50%)"});
        packet.style.opacity=String(smooth(clamp(progress/.08)));
      }
      return {headWorld,cursorWorld:headWorld,cursorMode,snapped,progress,arrived:progress===1};
    }
    return {el,path,arrow,ports,render};
  }

  function createMarqueeSelect(host,{x,y,width,height,accent=blue,groupLabel=""}){
    const el=html(host,"marquee",{opacity:"0",border:"1.5px solid "+accent,borderRadius:"2px",
      background:accent===blue?"rgba(37,99,235,0.08)":"color-mix(in srgb, "+accent+" 8%, transparent)"});
    const {el:group,handles}=frame(host,"group",accent,groupLabel);
    function render(t,{start=0,dur,fadeAt,groupRect=null,groupFadeAt=null,ease="handPull"}={}){
      const clock=kit.handClock(start,Math.hypot(width,height),dur);
      dur=clock.dur;fadeAt??=clock.end;
      const progress=phase(t,start,dur,ease),w=width*progress,h=height*progress;
      rect(el,x,y,w,h);
      el.style.opacity=String(phase(t,start,Math.min(.05,dur))*until(t,fadeAt,.12));
      const r=groupRect??{x,y,width,height};
      rect(group,r.x??r.left,r.y??r.top,r.width??r.w,r.height??r.h);
      group.style.opacity=String(phase(t,start+dur,.12)*until(t,groupFadeAt));
      return {cursorWorld:[x+w,y+h],cursorMode:t>=start&&!finished(t,start,dur)?"crosshair":"arrow",progress,clock};
    }
    return {el,group,handles,render};
  }

  function createSmartGuides(host,{color="#F43F5E"}={}){
    const el=html(host,"guides",{inset:"0",overflow:"visible"});
    const rules=[],labels=[];
    function line(i,axis,pos,from,to){
      const rule=rules[i]??=html(el,"guide",{background:color});
      if(axis==="h")rect(rule,from,pos-.75,to-from,1.5);
      else if(axis==="v")rect(rule,pos-.75,from,1.5,to-from);
      else throw Error("Expected guide axis h or v");
    }
    function render(t,{lines=[],gaps=[],opacity=1}={}){
      el.style.opacity=String(clamp(opacity));
      lines.forEach(({axis,pos,from,to},i)=>line(i,axis,pos,from,to));
      gaps.forEach(({axis,x,y,length,label},i)=>{
        const h=axis==="h",a=h?x:y;
        line(lines.length+i,axis,h?y:x,a,a+length);
        const pill=labels[i]??=html(el,"gap",{...badgeStyle,background:color,padding:"1px 5px",
          fontSize:"10px",borderRadius:"5px",zIndex:"1",transform:"translate(-50%,-50%)"});
        pill.style.left=px(h?x+length/2:x+18);
        pill.style.top=px(h?y-18:y+length/2);
        pill.textContent=label??Math.round(Math.abs(length));
      });
      while(rules.length>lines.length+gaps.length)rules.pop().remove();
      while(labels.length>gaps.length)labels.pop().remove();
    }
    return {el,rules,labels,render};
  }
  function createRequestResponseWires(host,{from,to,request={},response={},delay=0,start=0,requestDur=.72,responseDur=.72}){
    const outbound=createPullConnector(host,{from,to,...request});
    const inbound=createPullConnector(host,{from:to,to:from,...response});
    const back=start+requestDur+Math.max(0,delay);
    return {outbound,inbound,render(t){
      const a=outbound.render(t,{portIn:start,pullStart:start,pullDur:requestDur});
      const b=inbound.render(t,{portIn:back,pullStart:back,pullDur:responseDur});
      return {request:a,response:b};
    }};
  }
  // Range and SVG CTM already include the current camera pose. Invert only
  // the receiving layer's CSS scale, scroll and border, once per projection.
  const layerSpace=host=>kit.contact.layerSpace(host);
  function toolPoint(anchor,x,y,host,camera,cursor){
    if(camera?.projectEl){
      const r=anchor.getBoundingClientRect();
      if(r.width&&r.height)return camera.projectEl(anchor,(x-r.left)/r.width,(y-r.top)/r.height);
    }
    const a=layerSpace(cursor?.el?.offsetParent??host);
    return {x:(x-a.x)/a.sx,y:(y-a.y)/a.sy};
  }
  function drive(cursor,active,mode,point,extra){
    if(cursor&&active)cursor.render({...point,mode,clickable:false,hoverClickable:false,...extra});
  }
  function driveTool(owner,cursor,mode,point,t,start,dur,switchDur,fromMode,penColor){
    if(!cursor)return;
    const active=t>=start&&t<=start+dur;
    if(cursor.renderTool){
      // Reverse the same blend at release. Short gestures still reach full opacity.
      const span=Math.min(switchDur,dur/2);
      const u=span>0?clamp(Math.min(t-start,start+dur-t)/span):1;
      cursor.renderTool(owner,active?{...point,mode,fromMode,u}:null);
    }else drive(cursor,active,mode,point,penColor?{penColor}:undefined);
    if(active&&penColor)cursor.setPenColor?.(penColor,{temporary:true});
  }
  const sweepColors={select:"rgba(37, 99, 235, 0.22)",highlight:"rgba(250, 224, 132, 0.45)",underline:blue,strike:"#DC2626"};
  function createTextSweep(textEl,{kind="select",color=sweepColors[kind],heightRatio=kind==="highlight" ? .72 : 1,
    thickness=kind==="strike"?2.4:2.6,replaceText,replaceAt=1,host,camera,switchDur=.10,fromMode}={}){
    if(!Object.hasOwn(sweepColors,kind))throw Error("Invalid text sweep kind");
    const text=resolve(textEl),parent=resolve(host)??text.offsetParent??text.parentElement;
    const lines=[];
    // Ink multiplies on paper and glows on a dark surface, so the words stay readable.
    const {backdropColor,luma}=kit.contact,blend=kind!=="highlight"?"normal":luma(backdropColor(text))<110?"screen":"multiply";
    function line(i){
      return lines[i]??=html(parent,kind,{left:0,top:0,background:color,borderRadius:kind==="highlight"?"999px":"0",
        mixBlendMode:blend,
        visibility:"hidden"});
    }
    const el=line(0);
    const range=document.createRange(),original=[...text.childNodes],opacity=text.style.opacity,hadStyle=text.hasAttribute("style");
    const replacement=kind==="strike"&&replaceText!=null?document.createTextNode(replaceText):null;
    function rows(){
      const out=kit.contact.textRows(range),{left,right,top,bottom}=range.getBoundingClientRect();
      return out.length?out:[{left,right,top,bottom}];
    }
    function render(t,{start=0,dur,holdUntil=Infinity,ease="handPull",cursor,switchDur:span=switchDur,fromMode:base=fromMode}={}){
      if(replacement&&text.firstChild===replacement)text.replaceChildren(...original);
      range.selectNodeContents(text);
      const marks=rows(),a=layerSpace(el.offsetParent),total=marks.reduce((sum,r)=>sum+r.right-r.left,0);
      const px0=total/a.sx,hop=marks.length>1?.17:0;
      // Longer text takes longer at a steady hand speed. Between lines the tool lifts and returns.
      dur??=Math.min(1.6,.3+px0/2200)+hop*(marks.length-1);
      const lift=marks.length>1?Math.min(hop,.4*dur/(marks.length-1)):0,draw=dur-lift*(marks.length-1);
      let at=start,done=0,tip=null;
      for(let i=0;i<Math.max(marks.length,lines.length);i++){
        const mark=marks[i],node=line(i);
        if(!mark){node.style.visibility="hidden";continue}
        const width=mark.right-mark.left,span=draw*(marks.length>1?(width+.35*total)/(total*(1+.35*marks.length)):1);
        const u=phase(t,at,span,ease),mid=(mark.top+mark.bottom)/2,next=marks[i+1];
        done+=width*u;
        if(!i||t>=at)tip={x:mark.left+width*u,y:mid};
        if(next&&t>at+span&&t<at+span+lift){
          const v=smooth(clamp((t-at-span)/lift));
          tip={x:mark.right+(next.left-mark.right)*v,y:mid+((next.top+next.bottom)/2-mid)*v};
        }
        at+=span+lift;
        const thin=kind==="underline"||kind==="strike",height=thin?thickness:(mark.bottom-mark.top)/a.sy*heightRatio;
        const y=kind==="underline"?mark.bottom:mid;
        Object.assign(node.style,{transform:"translate3d("+px((mark.left-a.x)/a.sx)+","+px((y-a.y)/a.sy-height/2)+",0)",
          width:px(width*u/a.sx),height:px(height),
          boxShadow:kind==="select"&&(u<1||!next)?"inset -1px 0 #2563EB":"none"});
        node.dataset.drawn=u>0?"1":"";
      }
      const over=finished(t,start,dur),progress=over?1:total?done/total:phase(t,start,dur,ease);
      const point=toolPoint(text,tip.x,tip.y,parent,camera,cursor);
      const replaced=replacement&&t>=start&&progress>=replaceAt;
      for(const [i,node] of lines.entries())if(marks[i])node.style.visibility=node.dataset.drawn&&t<=holdUntil&&!replaced?"visible":"hidden";
      if(replacement){
        if(replaced)text.replaceChildren(replacement);
        // Fade through the switch in absolute time, even for replaceAt=1.
        const dist=replaceAt===1?Math.abs(t-start-dur):
          Math.abs(progress-replaceAt)*dur+Math.max(0,t-start-dur);
        text.style.opacity=t>=start&&dist<.09?String(Number(opacity||1)*(.35+.65*smooth(dist/.09))):opacity;
        if(!hadStyle&&text.getAttribute("style")==="")text.removeAttribute("style");
      }
      const active=t>=start&&t<=start+dur;
      driveTool(render,cursor,"text",point,t,start,dur,span,base);
      return {active,progress,...point,cursorMode:"text",finished:over,clock:kit.handClock(start,px0,dur)};
    }
    return {el,lines,render};
  }

  function traceInk(el,override){
    let color=override??(getComputedStyle(el).stroke||el.getAttribute("stroke"));
    color=color?.trim();
    if(!color||/^(none|transparent|#[\da-f]{3}0|#[\da-f]{6}00)$/i.test(color)||/^url\(/i.test(color))return;
    if(/^(rgba\(.*,|rgba?\(.*\/)\s*0(?:\.0+)?%?\)$/i.test(color))return;
    return color;
  }
  function createPenTrace(svgPathEl,{host,camera,keepVisibleAfter=true,penColor,switchDur=.11,fromMode}={}){
    const el=resolve(svgPathEl),svgRoot=el.ownerSVGElement;
    el.style.visibility="hidden";
    let paceKey,pace;
    function drawn(u,length){
      const key=el.getAttribute("d")+"|"+length;
      if(key!==paceKey){paceKey=key;pace=kit.contact.pathPace(el)}
      return pace(u);
    }
    function render(t,{start=0,dur,ease="handPull",cursor,penColor:overrideColor,switchDur:span=switchDur,fromMode:base=fromMode}={}){
      const length=el.getTotalLength(),m=el.getCTM?.(),size=length*(m?Math.sqrt(Math.abs(m.a*m.d-m.b*m.c))||1:1);
      dur??=Math.min(1.3,.3+size/2600);
      const u=phase(t,start,dur,ease),progress=ease==="handPull"&&u>0&&length?drawn(u,length):u,active=t>=start&&t<=start+dur;
      const tip=el.getPointAtLength(length*progress).matrixTransform(el.getScreenCTM());
      const point=toolPoint(svgRoot,tip.x,tip.y,resolve(host)??svgRoot.parentElement,camera,cursor);
      const dash=el.pathLength?.baseVal.value||length;
      Object.assign(el.style,{strokeDasharray:dash+" "+dash,strokeDashoffset:String(dash*(1-progress)),
        visibility:progress>0&&(active||keepVisibleAfter)?"visible":"hidden"});
      const color=active&&cursor?traceInk(el,overrideColor||penColor):undefined;
      driveTool(render,cursor,"pen",point,t,start,dur,span,base,color);
      return {active,progress,...point,cursorMode:"pen",finished:finished(t,start,dur),clock:kit.handClock(start,size,dur)};
    }
    return {el,render};
  }

  // from is where the note is taken from: a visible stack or tool (element), a point
  // such as a tool anchor, or a spot off stage, where the hand carries the edge into frame.
  // to is the pin position in the containing block, not the card center.
  function createCursorStamp(element,{from,to,pinOffset=[0,-.45],maxSwingDeg=6,settleSec=.18,
    arcBias=-.05,finalAngleDeg=0,camera}={}){
    const el=resolve(element),{pointerEvents,boxShadow,opacity}=el.style;
    const source=typeof from==="string"||from instanceof Element?resolve(from):null;
    const dx=(.5+pinOffset[0])*100,dy=(.5+pinOffset[1])*100,pin=dx+"% "+dy+"%";
    Object.assign(el.style,{position:"absolute",left:0,top:0,margin:0,transformOrigin:pin,opacity:0,pointerEvents:"none"});
    // A sheet leaves a stack at the size it had there. From a bare point it unfolds at the fingertip.
    function origin(){
      const a=layerSpace(el.offsetParent),w=el.offsetWidth,h=el.offsetHeight;
      if(source){
        const r=source.getBoundingClientRect(),size=Math.min(1,Math.max(r.width/a.sx/w,.12));
        return {at:[(r.left+r.width/2-a.x)/a.sx+pinOffset[0]*w*size,(r.top+r.height/2-a.y)/a.sy+pinOffset[1]*h*size],size};
      }
      const at=[from.x??from[0],from.y??from[1]],view=(el.offsetParent??document.body).getBoundingClientRect();
      const x=a.x+at[0]*a.sx,y=a.y+at[1]*a.sy;
      const inside=x>=Math.max(0,view.left)&&y>=Math.max(0,view.top)&&x<=Math.min(innerWidth,view.right)&&y<=Math.min(innerHeight,view.bottom);
      return {at,size:inside ? .3 : 1};
    }
    function render(t,{start=0,dur=.55,cursor}={}){
      const {at,size}=origin();
      const s=kit.mechanics.sampleSuspendedDrag(t,{from:at,to,start,dur,pinOffset,maxSwingDeg,settleSec,arcBias});
      const active=t>=start&&t<=start+dur+settleSec,placed=t>=start+dur,lift=s.lift;
      const angle=finalAngleDeg+s.tiltDeg,grown=size+(1-size)*smooth(clamp((t-start)/Math.min(.2,dur*.4)));
      Object.assign(el.style,{opacity:t<start?"0":source?String((opacity||1)*(.2+.8*smooth(clamp((t-start)/.08)))):opacity||"1",pointerEvents:t<start?"none":pointerEvents,
        transform:"translate3d("+px(s.x)+","+px(s.y)+",0) translate3d("+(-dx)+"%,"+(-dy)+"%,0) rotate("+angle+"deg)"+(grown<1?" scale("+grown+")":""),
        boxShadow});
      if(lift>0&&!kit.contact.isFlat(el))kit.contact.liftShadow(el,boxShadow,lift);
      const parent=el.offsetParent,a=layerSpace(parent);
      const point=toolPoint(el,a.x+s.x*a.sx,a.y+s.y*a.sy,parent,camera,cursor);
      const offstage=active&&!placed&&size===1&&!source;
      kit.contact.flag(el,"clipOk",offstage);
      if(cursor?.el&&(active||cursor.el.dataset.oilOffstage))kit.contact.flag(cursor.el,"oilOffstage",offstage);
      drive(cursor,active,s.handMode,point);
      return {active,placed,...point,cursorMode:s.handMode,lift,angle};
    }
    return {el,render};
  }
  kit.authoring=Object.freeze({createTextSweep,createPenTrace,createCursorStamp,createBoxDraw,renderLiveTyping,createPullConnector,createRequestResponseWires,createMarqueeSelect,createSmartGuides});
})(window);
