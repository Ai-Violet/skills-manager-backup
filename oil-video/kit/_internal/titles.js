// Titles. The resting frame is always the author's own DOM: while something moves, the
// text is drawn from copies placed on its measured glyph boxes, then handed back.
(function(root){
  "use strict";
  const kit=root.OilKit,{contact,ease}=kit,{smooth,layerSpace}=contact;
  const clamp=u=>Math.max(0,Math.min(1,u));
  const rise=ease.bezier(.18,.8,.2,1),leave=ease.bezier(.5,0,.85,.4);
  const words=typeof Intl.Segmenter==="function"?new Intl.Segmenter(undefined,{granularity:"word"}):null;
  const letters=typeof Intl.Segmenter==="function"?new Intl.Segmenter(undefined,{granularity:"grapheme"}):null;
  const wide=/[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}]/u;
  const closing=/^[\p{Pe}\p{Pf}\p{Po}…—·%℃°]+$/u,opening=/[\p{Ps}\p{Pi}“‘]$/u;

  // CJK moves by character, other scripts by whole word, so kerning and joins survive.
  // Punctuation stays with the word it belongs to.
  function split(text){
    const out=[];
    let at=0;
    const push=(value,joinPrev)=>{
      const prev=out.at(-1);
      if(prev&&prev.end===at&&(joinPrev||opening.test(prev.value))){prev.value+=value;prev.end+=value.length}
      else if(value.trim())out.push({value,start:at,end:at+value.length});
      at+=value.length;
    };
    for(const {segment} of words?words.segment(text):Array.from(text,segment=>({segment})))
      if(wide.test(segment))for(const c of letters?letters.segment(segment):Array.from(segment,segment=>({segment})))push(c.segment,false);
      else push(segment,closing.test(segment)&&!!segment.trim());
    return out;
  }

  const inked=["font-family","font-size","font-weight","font-style","font-stretch","letter-spacing","font-feature-settings",
    "font-variant","color","text-shadow","-webkit-text-stroke","text-transform"];
  function measure(el){
    const space=layerSpace(el),units=[],range=document.createRange();
    const walk=document.createTreeWalker(el,NodeFilter.SHOW_TEXT,{acceptNode:n=>
      n.parentElement.closest("[data-oil-title-layer],script,style")?2:1});
    for(let node=walk.nextNode();node;node=walk.nextNode()){
      const cs=getComputedStyle(node.parentElement),css=inked.map(p=>p+":"+cs.getPropertyValue(p)).join(";");
      for(const u of split(node.data)){
      range.setStart(node,u.start);range.setEnd(node,u.end);
      // A long word may itself wrap. Draw each visual piece.
      const rects=[...range.getClientRects()].filter(r=>r.width>0);
      if(!rects.length)continue;
      const pieces=rects.length===1||new Set(rects.map(r=>Math.round(r.top))).size===1?[[u.value,range.getBoundingClientRect()]]:
        contact.textRows(range).map(r=>{
          let value="";
          for(let i=u.start;i<u.end;i++){
            const g=document.createRange();g.setStart(node,i);g.setEnd(node,i+1);
            const q=g.getBoundingClientRect();
            if((q.top+q.bottom)/2>r.top&&(q.top+q.bottom)/2<r.bottom)value+=node.data[i];
          }
          return [value,{...r,width:r.right-r.left,height:r.bottom-r.top}];
        });
      for(const [value,r] of pieces)units.push({value,css,
        x:(r.left-space.x)/space.sx,y:(r.top-space.y)/space.sy,w:r.width/space.sx,h:r.height/space.sy});
      }
    }
    let line=-1,bottom=-Infinity,index=0;
    for(const u of units){
      if(u.y+u.h/2>bottom){line++;index=0;bottom=u.y+u.h}
      u.line=line;u.index=index++;
    }
    return {units,lines:line+1};
  }

  // mode: "still" (default), "lines" or "rise". swaps: [{at,from,to}] replaces one phrase
  // and slides the untouched words along their own baseline.
  function create(element,{mode="still",swaps=[]}={}){
    const el=contact.resolve(element);
    if(!["still","lines","rise"].includes(mode))throw Error("Invalid title mode");
    if(getComputedStyle(el).position==="static")el.style.position="relative";
    if(getComputedStyle(el).display==="inline")el.style.display="inline-block";
    const html=[...el.childNodes].map(n=>n.cloneNode(true)),changes=[...swaps].sort((a,b)=>a.at-b.at);
    const layer=document.createElement("span");
    Object.assign(layer.dataset,{oilTitleLayer:"1",oilTransition:"1"});
    layer.setAttribute("aria-hidden","true");
    layer.style.cssText="position:absolute;inset:0;pointer-events:none;visibility:visible;display:block";
    let state=-1,cache=new Map(),drawnKey;
    function setState(i){
      if(state===i)return;
      state=i;
      el.replaceChildren(...html.map(n=>n.cloneNode(true)));
      for(const {from,to} of changes.slice(0,i)){
        const walk=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);
        let hit=false;
        for(let n=walk.nextNode();n&&!hit;n=walk.nextNode())if(n.data.includes(from)){n.data=n.data.replace(from,()=>to);hit=true}
        if(!hit)throw Error('Title has no "'+from+'" inside one text node');
      }
    }
    function read(i){
      const cs=getComputedStyle(el),key=[i,el.clientWidth,cs.font,cs.letterSpacing].join("|");
      if(!cache.has(key)){layer.remove();setState(i);cache.set(key,{key,...measure(el)})}
      return cache.get(key);
    }
    // Copies live beside their original parent style: colour and weight are taken per unit.
    function draw(key,units,mask){
      if(drawnKey!==key){
        drawnKey=key;layer.replaceChildren();
        for(const u of units){
          const box=document.createElement("span"),ink=document.createElement("span");
          const pad=.22*u.h;
          box.style.cssText="position:absolute;display:block;white-space:pre;left:"+u.x+"px;top:"+(u.y-pad)+"px;width:"+u.w+"px;height:"+(u.h+2*pad)+"px;"+
            // Clip only above and below: italics and overhangs keep their sides.
            (mask?"clip-path:inset(0 -1em 0 -1em)":"");
          ink.style.cssText=u.css+";position:absolute;display:block;left:0;top:"+pad+"px;white-space:pre;line-height:"+u.h+"px;transform-origin:0 100%";
          ink.textContent=u.value;box.append(ink);layer.append(box);
        }
      }
      if(layer.parentNode!==el)el.append(layer);
      return [...layer.children].map((box,i)=>({...units[i],box,ink:box.firstChild}));
    }
    function rest(){layer.remove();drawnKey=null;el.style.visibility="";}
    const hide=()=>{el.style.visibility="hidden"};
    const swapSec=.42;
    function render(t,{start=0,out=Infinity}={}){
      const info=clock(start,out);
      let step=changes.filter(c=>t>=c.at).length;
      const running=step&&t<changes[step-1].at+swapSec?changes[step-1]:null;
      if(t<info.start||t>=info.gone){read(step);setState(step);rest();el.style.visibility="hidden";return {...info,phase:t<info.start?"before":"gone"}}
      const entering=t<info.end,leaving=t>=out;
      if(running&&!entering&&!leaving){
        const a=read(step-1),b=read(step);
        setState(step);rest();
        // Match equal units from both ends. Only the changed middle is replaced.
        let head=0,tail=0;
        const n=Math.min(a.units.length,b.units.length);
        while(head<n&&a.units[head].value===b.units[head].value)head++;
        while(tail<n-head&&a.units.at(-1-tail).value===b.units.at(-1-tail).value)tail++;
        const old=a.units.slice(head,a.units.length-tail),fresh=b.units.slice(head,b.units.length-tail);
        const kept=[...b.units.slice(0,head).map((u,i)=>[a.units[i],u]),...b.units.slice(b.units.length-tail).map((u,i)=>[a.units[a.units.length-tail+i],u])];
        const drawn=draw("swap"+step+b.key,[...kept.map(p=>p[1]),...old,...fresh],true);
        const time=t-running.at,slide=ease.openUp(time/swapSec);
        drawn.forEach((d,i)=>{
          if(i<kept.length){
            const from=kept[i][0],to=kept[i][1];
            d.box.style.clipPath="none";
            d.box.style.transform="translate("+(from.x-to.x)*(1-slide)+"px,"+(from.y-to.y)*(1-slide)+"px)";
          }else if(i<kept.length+old.length){
            const k=i-kept.length;d.ink.style.transform="translateY("+-124*leave(clamp((time-.012*k)/.15))+"%)";
          }else{
            const k=i-kept.length-old.length;d.ink.style.transform="translateY("+124*(1-rise(clamp((time-.13-.02*k)/.27)))+"%)";
          }
        });
        hide();return {...info,phase:"swap"};
      }
      const now=read(step);
      setState(step);
      if(!entering&&!leaving){rest();return {...info,phase:"rest"}}
      const drawn=draw(mode+step+now.key,now.units,mode!=="still"),perLine=now.units.length?Math.max(...now.units.map(u=>u.index)):0;
      for(const d of drawn){
        if(mode==="still"){
          d.box.style.opacity=String(leaving?1-smooth((t-out)/.14):smooth((t-start)/.16));continue;
        }
        const order=mode==="rise"?d.index*Math.min(.03,.3/Math.max(1,perLine)):0;
        const delay=d.line*(mode==="rise" ? .1 : .085)+order;
        const u=leaving?leave(clamp((t-out-delay*.45)/.2)):rise(clamp((t-start-delay)/(mode==="rise" ? .46 : .5)));
        d.ink.style.transform=leaving?"translateY("+-124*u+"%)":"translateY("+124*(1-u)+"%)";
      }
      hide();
      return {...info,phase:leaving?"out":"in"};
    }
    // Absolute times for cues: first ink, readable, first exit frame, gone.
    function clock(start=0,out=Infinity){
      const {units,lines}=read(0),most=units.length?Math.max(...units.map(u=>u.index)):0;
      const last=mode==="still"?0:(lines-1)*(mode==="rise" ? .1 : .085)+(mode==="rise"?most*Math.min(.03,.3/Math.max(1,most)):0);
      const span=mode==="still" ? .16 : mode==="rise" ? .46 : .5;
      return {start,peak:start+(mode==="still" ? .08 : .09),end:start+last+span,out,gone:out+(mode==="still" ? .14 : last*.45+.2)};
    }
    return {el,render,clock};
  }
  kit.titles=Object.freeze({create,split});
})(typeof window==="undefined"?globalThis:window);
