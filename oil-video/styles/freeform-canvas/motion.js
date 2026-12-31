// 无边白板 · 难写对的工具：一只手、一张能拖的纸、几条手感曲线，和几样贴上来的材料。
// 画面本身请为题目现写。这里的东西可以抄走改，也可以不用。
OilStyle.define({
  id:"freeform-canvas",
  signature:"curve",
  // 新工程从这几样起步，见 node kit/oil.mjs new --style
  start:{open:"S.sheet(document.body)",into:"D.el",more:"const me = S.hand(document.body)   // 手，用不上就删",after:"me.render(t)"},
  // 字体随风格一起走，写进 oil-style.js，别的电脑上也是同一个样子。授权在 fonts/ 里。
  fonts:[{file:"fonts/hei.woff2",family:"Board Sans",weight:"500"},{file:"fonts/mono.woff2",family:"Board Mono",weight:"400"},{file:"fonts/serif.woff2",family:"Board Serif",weight:"600"},{file:"fonts/italic.woff2",family:"Board Italic",weight:"400"}],
  defaults:{"titles.create":{mode:"quiet"}},
  shared(K){
    const {clamp,lerp}=K,seg=(t,a,d)=>clamp((t-a)/Math.max(1e-6,d));
    const curves={
      // 一下到位，马上停住：贴上、弹出、打开
      snap:k=>1-(1-clamp(k))**4,
      // 冲过头约一成，马上回来停稳：落下、冒出来、站起来
      pop:k=>k<=0?0:k>=1?1:1-Math.exp(-6.5*k)*Math.cos(k*8.5)*(1-k**3),
      // 慢起快走再收稳：拿过来、变形、镜头
      flow:k=>{k=clamp(k);return k<.5?8*k**4:1-(-2*k+2)**4/2},
      // 甩出去，越滑越慢，自己停
      coast:k=>1-(1-clamp(k))**4,
      // 越来越快，撞停
      fall:k=>clamp(k)**2.3,
      // 被碰了一下：过去、回来、停住。返回偏多少，乘上像素或角度用
      knock:k=>k>0&&k<1?Math.sin(k*Math.PI*3)*(1-k)**2:0
    };
    // 拖一把画布，走 d 像素用 dur 秒。前半段手抓着，手走多少画布走多少；松手那一刻多快，画布就从多快开始往下慢，自己停。
    // 手一把最多够 reach 那么远，剩下的靠滑。近的稳稳放到，远的才甩
    const tug=(d,dur,reach)=>{const held=Math.min(d*.8,reach),glide=d-held,r=lerp(.9,1.9,clamp((glide/d-.15)/.33)),v=(r*held+4*glide)/dur,off=r*held/v,rest=dur-off;
      return {off,v,held,at:s=>{if(s<=0)return 0;if(s<off){const u=s/off;return held*u**3*(4-r+(r-3)*u)}return held+glide*(1-(1-clamp((s-off)/rest))**4)}}};
    // 画布会动。量到的是东西这一刻在哪，问的却常常是待会儿那一刻，所以换算过去
    const sheets=new WeakMap(),hands=new Map(),smooth=k=>{k=clamp(k);return k*k*(3-2*k)};
    // 一个目标可以是元素、[x,y]，或者随时间走的函数。坐标都是屏幕像素。
    const spot=(s,t)=>{const o=typeof s.to==="function"?s.to(t):s.to;if(Array.isArray(o))return o;if(o?.__oilAt)return o.__oilAt(s.rx??.5,s.ry??.5,t);if(!o?.getBoundingClientRect)throw Error(`${s.t} 秒那一处没有写去哪，to 可以给元素、[x,y] 或 t=>[x,y]`);const b=o.getBoundingClientRect(),p=[b.x+b.width*(s.rx??.5),b.y+b.height*(s.ry??.5)];for(let e=o.parentElement;e;e=e.parentElement)if(sheets.has(e))return sheets.get(e)(p,t);return p};
    // 拿过来的快慢，和松手后晃几下停住：幅度、快慢、多久停
    const carry=k=>smooth(smooth(k)),wob=(s,a,f=26,d=7)=>s<=0?0:a*Math.exp(-d*s)*Math.sin(f*s),show=(e,on)=>e.style.visibility=on?"inherit":"hidden",dice=s=>()=>(s=(s*16807)%2147483647)/2147483647;
    // 手最早能去做下一件的那一秒，直接填进下一个 t。已经算上走过去的工夫
    const after=end=>K.acting?.ready?.(end)??Math.ceil((end+.3)*100-1e-6)/100;
    // 字装不装得下。先自己缩小，手机上看不清了才停下来，说清楚加宽到多少
    const words=html=>html?.nodeType?"":String(html??"").trim().replace(/<br\s*\/?>/gi,"\n").replace(/<[^>]+>/g,"").replace(/&[a-z]+;/g,"x"),wide=s=>[...s].reduce((n,c)=>n+(/[\u2e80-\uffef]/.test(c)?1:/[MW@%mw]/.test(c)?.88:/[ilI.,:;'|!\sjtfr]/.test(c)?.34:.6),0);
    const fits=(name,s,size,room,w)=>{const need=wide(s);if(need*size<=room)return size;const z=Math.floor(room/need);if(z<Math.min(40,size))throw Error(`S.${name} 的「${s.slice(0,16)}」放不下。写短一点，或者把 w 加宽到 ${Math.ceil((w-room+need*Math.min(40,size))/10)*10}`);return z};
    // 文字里的 \n 就是换行。整段写了别的标签的，听它自己的
    const broken=html=>{const s=String(html??"");return /<(?!\/?(b|i|em|strong|span|small|mark|br)\b)/i.test(s)?s:s.trim().replace(/[ \t]*\n[ \t]*/g,"<br>")};
    const NS="http://www.w3.org/2000/svg",draw=(e,html,z=0)=>{const s=document.createElementNS(NS,"svg");s.setAttribute("style",`position:absolute;left:0;top:0;width:1px;height:1px;overflow:visible;z-index:${z}`);s.innerHTML=html;e.append(s);return s};
    // 时刻是空的，多半是谱上没有那个记号。早点说清楚，别等到最后报一句看不懂的
    const timed=(t,name)=>{if(t!==undefined&&!Number.isFinite(t))throw Error(`${name} 的 t 没有算出来，是 ${t}。看看这个数是从哪来的：谱里没有 ~ 就没有 L.sweep，没有 ! 和 # 就没有 L.hit，动作返回的是 land 和 next`)};
    // 镜头往哪走要等页面写完才定，所以从多远的画面外进来，用到的那一刻才算
    const later=f=>({valueOf:f,toString:()=>String(f())});
    // 贴上来的东西都从这里起：一个摆在最后位置的框。t 和 by 不写就是已经贴好的
    const lay=(paper,o,name)=>{if(!paper?.act)throw Error(`S.${name} 的第一个参数是 S.sheet 给的画布`);for(const k of ["x","y","w"])if(!Number.isFinite(o[k]))throw Error(`S.${name} 要写 ${k}`);timed(o.t,"S."+name);if(o.t!==undefined&&!o.by)throw Error(`S.${name} 写了 t 就要写 by，是哪只手放上来的`);
      const el=document.createElement("div");Object.assign(el.style,{position:"absolute",left:o.x+"px",top:o.y+"px",width:o.w+"px",height:o.h?o.h+"px":"",zIndex:o.z??5});el.dataset.oilMade=name;paper.el.append(el);
      const go=o.t!==undefined,ride=go?paper.lead?.(o.t):null,side=o.from??"left",far=(w=o.w)=>later(()=>{const [l]=paper.toPaper([0,0],o.t),[r]=paper.toPaper([innerWidth,0],o.t);const m=40+.2*Math.max(o.h??0,Math.min(o.w,600));return side==="right"?r-o.x+m:l-o.x-w-m});if(!["left","right"].includes(side))throw Error(`S.${name} 的 from 写 left 或 right。`+(side?.nodeType?`要从一样东西身上抽出来，先不写 t 和 by 摆好，再 paper.put(它.el, {t, by:me, from:那样东西})`:""));
      const text=(html,css)=>{const e=document.createElement("div");Object.assign(e.style,{position:"absolute",fontWeight:600,...css});if(html?.nodeType)e.append(html);else e.innerHTML=broken(html);el.append(e);return e};
      return {el,go,side,far,text,hold:(t,until,f,more)=>o.by.path([{call:o.t,who:()=>K.acting.named({torn:"撕纸条",sticker:"贴纸",tape:"录音条",film:"胶片",note:"便签"}[name]??name,el),t,until,to:q=>paper.toScreen(f(q),q),skip:ride?.on,...more}]),run:f=>{paper.act(f);f(go?-9:1e6)},at:q=>go&&!ride?.yes?q:1e6}};
    return {K,timed,later,clamp,lerp,seg,curves,tug,hands,sheets,smooth,spot,carry,wob,show,dice,draw,lay,after,words,fits};
  },
  parts:{
    // 一只手。同一个名字永远只有这一只，去下一处是走过去的，来不及走会报错。
    // me.path([{t:1.2,to:按钮,press:true},{t:2,to:卡片,until:3.1}])，until 之前一直贴着那样东西，grab:true 是握拳
    hand({K,clamp,lerp,seg,curves,hands,smooth,spot},host,{name="",color:dye,size=46,act}={}){
      if(hands.has(name))return hands.get(name);const color=dye??"#0F1215",edge=dye&&K.canvas.edgeOf?.(dye)||"#fff";
      const u=Math.min(innerWidth/1920,innerHeight/1080)*(innerHeight>innerWidth?1.7:1),el=document.createElement("div");Object.assign(el.style,{position:"absolute",left:0,top:0,zIndex:90,pointerEvents:"none"});el.dataset.oilCursor="1";
      const big=size*1.35*u,art=K.canvas.roundArt("arrow",color,big),ring=K.canvas.roundRing(color,big);el.append(art);el.insertAdjacentHTML("beforeend",(name?`<span style="position:absolute;left:${34*u}px;top:${44*u}px;padding:${8*u}px ${16*u}px;border-radius:${7*u}px;background:${color};color:${edge};font:600 ${30*u}px/1.2 -apple-system,'SF Pro Display','PingFang SC','Board Sans',sans-serif;white-space:nowrap">${name}</span>`:""));
      el.append(ring.el);host.append(el);const palm=K.canvas.roundArt("hand",color,big),fist={el:document.createElement("div")};Object.assign(fist.el.style,{position:"absolute",left:0,top:0,zIndex:90,pointerEvents:"none",display:"none"});Object.assign(fist.el.dataset,{oilCursor:"1",mode:"hand-grab"});fist.el.append(palm);host.append(fist.el);let every=[],stops=[];const now=()=>{stops=every.some(s=>s.skip?.())?every.filter(s=>!s.skip?.()):every};
      const end=s=>s.until??s.t+(s.press?.16:.06),
        // 松手以后手不会当场钉住，顺着劲再带一点
        left=(a,t)=>{const p=spot(a,a.to instanceof Function?end(a):t),e=.05*(1-Math.exp(-(t-end(a))/.05));return a.drift?[p[0]+a.drift[0]*e,p[1]+a.drift[1]*e]:p},api={el,
        path(list){list.forEach(s=>K.acting?.check(s,name));stops=every=[...every,...list].sort((a,b)=>a.t-b.t);stops.forEach((s,i)=>{const p=stops[i-1];if(p&&s.t-end(p)<.16)throw K.acting?.clash?.(name,p,end(p),s)??Error(`${name||"光标"}在 ${end(p).toFixed(2)} 秒才离开上一处，${s.t.toFixed(2)} 秒就要到下一处，走不过去`)});return api},
        at(t){
          now();if(!stops.length)return null;let i=-1;while(i+1<stops.length&&stops[i+1].t<=t)i++;const a=stops[i],b=stops[i+1];
          if(a&&t<=end(a))return {p:spot(a,t),s:a};
          if(!b)return {p:left(a,t),s:a,idle:true};
          const q=spot(b,b.t),p=a?left(a,t):[q[0]+innerWidth*.12,q[1]+innerHeight*.2],far=Math.hypot(q[0]-p[0],q[1]-p[1]),room=a?b.t-end(a):.55,T=Math.min(room,Math.max(.3,Math.min(.8,.26+far/(2700*u)))),k=curves.flow(seg(t,b.t-T,T));
          return {p:[lerp(p[0],q[0],k),lerp(p[1],q[1],k)-Math.sin(k*Math.PI)*Math.min(30*u,far*.07)],s:k>.5?b:a??b,near:t>b.t-.1&&b.grab&&b.do!=="grab"||a?.grab&&a.do!=="grab"&&t<end(a)+.12,away:!a&&t<b.t-T};
        },
        // 看得见的位置，绕路也算
        seen(q){const p=api.at(q);return p&&!p.away?K.acting.route(q=>api.at(q)?.p??p.p,stops.map(s=>K.acting.beat(s,end)),u).travel(q):null},
        render(t){
          const n=api.at(t);
          // 身子跟着走，act 写 false 才不动。没到第一站之前路还没开始，不算
          const body=n&&!n.away&&act!==false&&K.acting?K.acting.pose(q=>api.at(q)?.p??n.p,stops.map(s=>K.acting.beat(s,end)),t,{play:act==="calm"?"calm":"story",unit:u*size/46,flex:{lean:26,stretch:.8}}):null;
          if(!n||n.away){el.style.display=fist.el.style.display="none";return}
          const held=n.s?.grab&&t>=n.s.t&&t<=end(n.s),carry=n.s?.do==="grab",grip=!carry&&held||n.near,dip=Math.max(0,...stops.filter(s=>s.press).map(s=>Math.sin(Math.PI*seg(t,s.t-.07,.22))));
          const tag=el.querySelector("span");if(tag){tag.style.top=(n.p[1]>innerHeight-112*u?-62:44)*u+"px";tag.style.left=(n.p[0]>innerWidth-46*u-tag.offsetWidth?-tag.offsetWidth-6*u:34*u)+"px";if(body)tag.style.transform=`translate(${body.tag[0].toFixed(1)}px,${body.tag[1].toFixed(1)}px) rotate(${body.tag[2].toFixed(2)}deg)`}
          if(body){n.p=[body.x,body.y];art.style.transform=K.acting.matrix(body)}el.style.display=grip?"none":"";fist.el.style.display=grip?"":"none";el.style.transform=`translate(${n.p[0].toFixed(1)}px,${n.p[1].toFixed(1)}px)`;ring.el.style.scale="1";art.style.scale=`${(1-.08*dip).toFixed(3)} ${(1-.17*dip).toFixed(3)}`;
          const tap=stops.findLast(s=>s.press&&t>=s.t&&t<s.t+.3);if(tap){const [x,y]=spot(tap,Math.min(t,end(tap)));ring.show((t-tap.t)/.3,x-n.p[0],y-n.p[1])}else ring.show(null);
          if(grip){
            // 手形会在松开后多留一瞬，验收时要分清这一瞬已经不再抓着纸。
            fist.el.dataset.held=String(!!held);
            // 抓上去捏紧一下，拖着走时往后仰一点，越快越仰。停住就正回来
            const v=q=>{const a=api.at(q-.02)?.p,b=api.at(q)?.p;return a&&b?(b[0]-a[0])/.02:0};let lean=0,sum=0;for(let i=0;i<8;i++){const w=Math.exp(-i*.35);sum+=w;lean+=w*Math.tanh(v(t-i*.02)/(1500*u))}
            const hold=held?1:0,bite=held?Math.sin(Math.PI*seg(t,n.s.t,.16)):0;
            fist.el.style.transform=`translate(${n.p[0].toFixed(1)}px,${n.p[1].toFixed(1)}px)`;palm.style.transform=`rotate(${(act===false?0:-7*lean/sum).toFixed(2)}deg) scale(${(1.05-.05*hold+.02*bite).toFixed(3)},${(1.05-.05*hold-.09*bite).toFixed(3)})`}
        }};
      hands.set(name,api);return api;
    },
    // 一件真材质的东西，透明底，直接摆在画布上。做法在公共工具里，见 OilKit.solid
    solid({K},...args){if(!K.solid)throw Error("S.solid 要新一点的 Oil Video，先更新 oil-video-v2");return K.solid(...args)},
    // 有厚度的东西和斜过来的镜头，做法在公共工具里。const B = await S.depth(paper)
    depth({K},paper,o){if(!K.depth)throw Error("S.depth 要新一点的 Oil Video，先更新 oil-video-v2");return K.depth(paper,o)},
    // 一屏的短边是 1080 个纸面单位，长边随画幅。
    sheet({K,timed,later,clamp,lerp,seg,curves,tug,smooth,sheets,after},host,{dots=true}={}){
      const f=Math.min(innerWidth,innerHeight)/1080,W=innerWidth/f,H=innerHeight/f,el=document.createElement("div"),back=document.createElement("div"),moves=[],acts=[],boards=[],grabs=[],aims=[],seats=[];
      Object.assign(back.style,{position:"absolute",inset:0,background:"#fff"});Object.assign(el.style,{position:"absolute",left:0,top:0,width:W+"px",height:H+"px",transformOrigin:"0 0"});host.append(back,el);el.dataset.oilPaper="";back.dataset.oilDots=String(dots);
      // 点阵用矢量花纹画，五格一组，正中那个能浮出大点。用平铺的渐变背景，每格会取整，镜头一推拉点就忽深忽浅地闪
      const id="oil-dots-"+document.querySelectorAll("[data-oil-dots]").length;
      if(dots)back.innerHTML=`<svg style="position:absolute;inset:0;width:100%;height:100%"><pattern id="${id}" patternUnits="userSpaceOnUse" viewBox="0 0 200 200"><g fill="#D9DEE5">${Array.from({length:25},(_,i)=>`<circle cx="${i%5*40+20}" cy="${(i/5|0)*40+20}" r="1.4"/>`).join("")}</g><circle cx="100" cy="100" r="4.2" fill="#94A3B4"/></pattern><rect width="100%" height="100%" fill="url(#${id})"/></svg>`;
      const net=back.querySelector("pattern");
      // 从 c 这个画面出发，把 since 到 till 秒之间起手的那几下走完
      const walk=(c,t,since=-1e9,till=1e9)=>{for(const m of moves){if(t<=m.t||m.t>=till)break;if(m.t<since)continue;const k=m.pull?m.pull.at(t-m.t)/m.d:curves.flow(seg(t,m.t,m.dur)),u=m.pull?seg(t,m.t,m.pull.off):0,b=m.bow?m.bow*16*u*u*(1-u)*(1-u):0;
        // 看近看远时，要看的那样东西一直待在路上，不会先甩出画面再回来
        if(m.aim&&Math.abs(1/c.z-1/m.z)>1e-3){const z=Math.exp(lerp(Math.log(c.z),Math.log(m.z),k)),w=(1/z-1/c.z)/(1/m.z-1/c.z);c={x:lerp(c.x,m.x,w),y:lerp(c.y,m.y,w),z};continue}
        c={x:lerp(c.x,m.x,k)+b*(m.dir?.[1]??0),y:lerp(c.y,m.y,k)-b*(m.dir?.[0]??0),z:Math.exp(lerp(Math.log(c.z),Math.log(m.z),k))}}return c};
      // 镜头交给底座的 OilKit.shots(paper) 时听它的，手拖画布照样算在里面。guess 只看手拖过的，排手的路用
      const home0={x:0,y:0,z:1},guess=t=>walk(home0,t);let lens=null;
      const view=t=>{if(!lens)return guess(t);const v=lens(t);return v?{x:v.x-W/2,y:v.y-H/2,z:W/v.W}:home0};
      // 加了厚度、镜头又斜着的时候，位置问那台机器
      let solid=null;const toWorld=([x,y],t)=>{if(solid?.bends(t))return solid.out([x,y],t);const c=view(t);return [((x-c.x-W/2)*c.z+W/2)*f,((y-c.y-H/2)*c.z+H/2)*f]},onWorld=([x,y],t)=>{if(solid?.bends(t))return solid.into([x,y],t);const c=view(t);return [(x/f-W/2)/c.z+W/2+c.x,(y/f-H/2)/c.z+H/2+c.y]};
      let drawn=null;sheets.set(el,(p,t)=>drawn===null||t===drawn?p:toWorld(onWorld(p,drawn),t));
      // 纸上的一块地方，坐标从它自己的左上角算。整张纸就是从 0,0 起的那一块，放东西的办法都一样
      const wide=W,tall=innerHeight/f,seat=(el,ox,oy)=>{const toScreen=([x,y],t)=>toWorld([x+ox,y+oy],t),toPaper=(p,t)=>{const [x,y]=onWorld(p,t);return [x-ox,y-oy]},within=K.acting?.within(el);
      const api={el,width:W,height:H,x:ox,y:oy,view,toScreen,toPaper,act:f=>acts.push(f),
        // 手松开、走过去、再拖一样进来，将近一秒，这一秒新地方是空的。所以刚拖到就要放的第一样由画布直接带过来，之后的才由手放。
        // 那边已经摆着别的大件就不用带。摆没摆要等页面都写完才知道，所以先登记，第一次渲染时再定，见 settle
        lead(t){if(this.still===undefined||t===undefined||t>this.still+.35)return null;const c={t,yes:false,on:()=>c.yes};(this.early??=[]).push(c);return c},
        // 把东西放上来：paper.put(元素, {t:1.2, by:me})。先在 paper.el 里把它摆在最后的位置，这里只管它怎么来。
        // how："drag" 手从画面外拖进来，from 写 left right top bottom，或写另一个元素，就是从它身上复制一份拖出来；"draw" 从左上角拉框，松手才有内容；"type" 点一下，一个字一个字打。
        // 给一组元素就一次拖进来，第一个贴着手，其余慢半拍跟着。返回 {land}，是它落下的那一秒
        put(what,{t,by,how="drag",from="right",dur,soft}){
          // 东西在哪一块画布里，就由那一块来放。写成 paper.put 也一样，手不会跑到画面外
          timed(t,"put");const list=[].concat(what),e=list[0],own=owner(e,"put");if(own!==api)return own.put(what,{t,by,how,from,dur,soft});
          const S=i=>{const q=list[i],b=place(q,api,"put");return {x:b.x,y:b.y,w:q.offsetWidth,h:q.offsetHeight}},show=(q,on)=>q.style.visibility=on?"":"hidden",a=S(0);if(!by)throw Error("put 要写 by，是哪只手放上来的");const who=()=>K.acting.named({type:"打字",draw:"拉框画"}[how]??"拖进",e);
          if(how==="type"){const all=[...e.textContent],step=dur?dur/all.length:.07,T=all.length*step,bar=document.createElement("i");Object.assign(bar.style,{display:"inline-block",width:"3px",height:"1.05em",marginLeft:"4px",marginRight:"-7px",verticalAlign:"-.15em",background:"#0A66FF"});
            by.path([{who,call:t,t:t-.12,press:true,to:q=>toScreen([a.x+8,a.y+a.h*.6],q)}]);acts.push(q=>{const n=Math.ceil(clamp((q-t)/step,0,all.length));show(e,q>=t-.1);e.textContent=all.slice(0,n).join("");if(q<t+T+.25)e.append(bar)});return {land:t+T,next:after(t+T)}}
          if(how==="draw"){const T=dur??.32+Math.hypot(a.w,a.h)/2600,box=document.createElement("div"),k=q=>smooth(seg(q,t,T));Object.assign(box.style,{position:"absolute",left:a.x+"px",top:a.y+"px",border:"3px solid #0A66FF",background:"rgba(10,102,255,.05)",boxSizing:"border-box",zIndex:80});el.append(box);
            by.path([{who,t,until:t+T,to:q=>toScreen([a.x+a.w*k(q),a.y+a.h*k(q)],q)}]);acts.push(q=>{const on=q>=t&&q<t+T;show(box,on);box.style.width=Math.max(3,a.w*k(q))+"px";box.style.height=Math.max(3,a.h*k(q))+"px";list.forEach(i=>show(i,q>=t+T))});return {land:t+T,next:after(t+T)}}
          if(how!=="drag")throw Error("how 只有 drag、draw、type");const ride=from?.nodeType||soft?null:api.lead(t);
          const C=()=>{const c=view(t);return {x:c.x-ox,y:c.y-oy,z:c.z}},half=(k,s)=>{const c=C();return (k?H:W)/2+c[k?"y":"x"]+s*(k?H:W)/2/c.z},u=list.map((_,i)=>S(i)),x0=Math.min(...u.map(b=>b.x)),x1=Math.max(...u.map(b=>b.x+b.w)),y0=Math.min(...u.map(b=>b.y)),y1=Math.max(...u.map(b=>b.y+b.h));
          const old=from?.nodeType&&place(from,api,"put 的 from"),o=old?[old.x-a.x,old.y-a.y]:({left:[later(()=>half(0,-1)-x1-20),0],right:[later(()=>half(0,1)-x0+20),0],top:[0,later(()=>half(1,-1)-y1-20)],bottom:[0,later(()=>half(1,1)-y0+20)]})[from];if(!o)throw Error("from 写 left、right、top、bottom 或者一个元素");
          if(soft){const h=within(e);return api.tow(e,{t,dur,by,from:o.map((v,i)=>later(()=>(i?h.y:h.x)+v))})}
          const T=dur??Math.min(1,.4+Math.hypot(...o)/2800),k=(q,i=0)=>{const v=smooth(smooth(seg(q,t,T)));if(!i)return v;const w=seg(q,t+.05*i,T);return smooth(smooth(w))+(w>=1?.012*curves.knock(seg(q,t+T+.05*i,.35)):0)},grip=1-Math.min(.12,18/a.w),hold=[a.x+a.w*grip,a.y+Math.min(a.h*.72,a.h-10)];   // 捏着右边，松手以后不挡字
          // 从一张旧卡片里抽一份出来：刚开始缩在它正后面，全被它挡着，抽到哪露到哪，路上长到原大
          if(from?.nodeType){const F={x:old.x,y:old.y,w:from.offsetWidth,h:from.offsetHeight},ways=u.map(b=>({b,dx:F.x+F.w/2-b.x-b.w/2,dy:F.y+F.h/2-b.y-b.h/2,s:Math.min(1,.94*F.w/b.w,.94*F.h/b.h)})),S0=ways[0],at0=q=>{const v=k(q),z=lerp(S0.s,1,v);return [S0.b.x+S0.b.w/2+S0.dx*(1-v)+S0.b.w*(grip-.5)*z,S0.b.y+S0.b.h/2+S0.dy*(1-v)+(hold[1]-S0.b.y-S0.b.h/2)*z]};
            by.path([{who,t,until:t+T,to:q=>toScreen(at0(q),q)}]);
            acts.push(q=>list.forEach((e,i)=>{const {b,dx,dy,s}=ways[i],v=k(q,i),z=lerp(s,1,Math.min(1,v)),on=q>=t,go=on&&v<1&&q<t+T+.05*i;show(e,on);e.style.translate=v===1||!on?"":`${(dx*(1-v)).toFixed(2)}px ${(dy*(1-v)).toFixed(2)}px`;e.style.scale=go?z.toFixed(4):"";
              if(!go){e.style.clipPath="";return}
              // 旧卡片挡住的那一块，换算到这一份自己的坐标里挖掉。快到位时洞收没，落在旧卡片边上也不会缺一块
              const c=1-smooth(seg(v,.6,.35)),cx=b.x+b.w/2+dx*(1-v),cy=b.y+b.h/2+dy*(1-v),X=q=>((q-cx)/z+b.w/2).toFixed(1)+"px",Y=q=>((q-cy)/z+b.h/2).toFixed(1)+"px",l=X(F.x+F.w/2*(1-c)),r=X(F.x+F.w/2*(1+c)),p=Y(F.y+F.h/2*(1-c)),d=Y(F.y+F.h/2*(1+c)),far="9999px";
              e.style.clipPath=c<=0?"":`polygon(evenodd,-${far} -${far},${far} -${far},${far} ${far},-${far} ${far},-${far} -${far},${l} ${p},${r} ${p},${r} ${d},${l} ${d},${l} ${p})`}));return {land:t+T,next:after(t+T)}}
          by.path([{who,t,until:t+T,to:q=>toScreen([hold[0]+o[0]*(1-k(q)),hold[1]+o[1]*(1-k(q))],q),skip:ride?.on}]);
          acts.push(q=>list.forEach((b,i)=>{const v=ride?.yes?0:1-k(q,i);show(b,ride?.yes||q>=t);b.style.translate=v?`${(o[0]*v).toFixed(2)}px ${(o[1]*v).toFixed(2)}px`:""}));return {land:t+T,next:after(t+T)}}};
      // 叼走、甩开、点一下、扫过：paper.tow(元素,{t,by,to})、paper.toss、paper.poke、paper.graze。坐标是纸上的像素，by 是哪只手
      if(K.acting){const who=by=>by??fail(),fail=()=>{throw Error("要写 by，是哪只手做的")};Object.assign(api,K.acting.verbs({zoom:q=>view(q).z,outside:(p,q)=>{const [x,y]=toScreen(p,q);return x<0||y<0||x>innerWidth||y>innerHeight},edge:true,layer:el,box:within,hand:toScreen,u:1,at:(q,by)=>who(by).seen(q),say:(b,by)=>who(by).path([b]),each:f=>acts.push(f)}));
        for(const k of ["tow","toss","poke","graze","swallow","focus"]){const run=api[k];if(run)api[k]=(what,...more)=>{timed(more[0]?.t,k);const o=owner([].concat(what)[0],k);return o===api?run(what,...more):o[k](what,...more)}}}
      seats.push(api);return api};
      // 最里面那块装着它的画布，和它在某一块里的位置。画布外面的东西说不准位置，直接讲清楚
      const owner=(e,name)=>{if(!e?.nodeType)throw Error(`${name} 要给一个元素`);const own=seats.filter(s=>s.el.contains(e)&&s.el!==e).at(-1);if(!own)throw Error(`${name} 的这样东西（${(e.textContent||e.id||e.localName).trim().slice(0,12)}）还不在画布里。先放进 paper.el，或者它要去的那一块的 el，再让手去动`);return own};
      const place=(e,api,name)=>{const own=owner(e,name);let x=own.x-api.x,y=own.y-api.y;for(let n=e;n&&n!==own.el;n=n.offsetParent){x+=n.offsetLeft;y+=n.offsetTop}return {x,y}};
      const paper=seat(el,0,0),home={x:0,y:0,el},frame=list=>{for(const b of list)if(!Number.isFinite(b?.x))throw Error("go 的 to 写 paper.board 给的那一块，或者几块的数组");const x0=Math.min(...list.map(b=>b.x)),y0=Math.min(...list.map(b=>b.y)),x1=Math.max(...list.map(b=>b.x))+wide,y1=Math.max(...list.map(b=>b.y))+tall,z=list.length>1?.96*Math.min(wide/(x1-x0),tall/(y1-y0)):1;return {x:(x0+x1)/2-W/2,y:(y0+y1)/2-H/2+(H/2-tall/2)/z,z}};
      // 回去看很远的一块，一把一把拖太慢。先退到两头都看得见，再推近，和人在画布上找东西一样
      const stride=q=>{const b=[].concat(q.to??[]),c=guess(q.t+99);if(b.length!==1||q.pulls||!Number.isFinite(b[0].x)||Math.hypot((b[0].x-c.x)/wide,(b[0].y-c.y)/tall)<2.6)return q;const T=(q.dur??1.9)/2;return [{t:q.t,dur:T*.95,to:[{x:c.x,y:c.y},b[0]]},{t:q.t+T*1.05,dur:T*.95,to:b[0]}]};
      // 走到最早那一样出场前看一眼：那边还没有大件，它就由画布带过去
      const settle=()=>{for(const b of boards)if(b.early){const first=b.early.reduce((a,c)=>c.t<a.t?c:a);b.early=null;for(const run of acts)run(Math.min(b.still,first.t-1e-3));
        if(![...b.el.children].some(n=>n.style.visibility!=="hidden"&&n.style.display!=="none"&&n.style.opacity!=="0"&&n.offsetWidth>.15*wide&&n.offsetHeight>.12*tall))first.yes=true}};
      // 手抓在便签上拖，看着像在拖便签。所以走到每次伸手前那一刻看一遍，挑离原来最近的空白下手，拖的方向和远近都不变。
      // 整页都是东西时，挑最大那块里离别的最远的地方，最像抓着底
      const marks=()=>{const list=[];let still=false;const add=(r,big)=>{const x0=Math.max(0,r.left),y0=Math.max(0,r.top),x1=Math.min(innerWidth,r.right),y1=Math.min(innerHeight,r.bottom);if(x1-x0>1&&y1-y0>1)list.push([x0,y0,x1,y1,big,still])};
        (function walk(e,op){if(e===back||e.dataset?.oilCursor||/^(script|style|template|defs|clipPath|mask|linearGradient|radialGradient)$/.test(e.localName)||typeof e.className==="string"&&/cursor/i.test(e.className))return;const c=getComputedStyle(e);if(c.display==="none"||(op*=e.classList?.contains("oil-thick")?1:+c.opacity)<.05)return;still=!el.contains(e);
          if(c.visibility!=="hidden"){
            for(const n of e.childNodes)if(n.nodeType===3&&n.data.trim()){const g=document.createRange();g.selectNodeContents(n);for(const r of g.getClientRects())add(r)}
            // 连线只算它走过的地方，不算整个外框
            if(e.getTotalLength&&(c.fill==="none"||!e.getBBox().width||!e.getBBox().height)){const m=e.getScreenCTM(),L=e.getTotalLength(),n=Math.min(60,Math.ceil(L/30));if(c.stroke!=="none"&&m&&L>0)for(let i=0;i<=n;i++){const p=e.getPointAtLength(L*i/n).matrixTransform(m);add({left:p.x-3,right:p.x+3,top:p.y-3,bottom:p.y+3})}}
            else if(e.getTotalLength||/^(img|video|canvas|image|use)$/.test(e.localName)||c.backgroundImage!=="none"||!/transparent|, 0\)$/.test(c.backgroundColor)||["Top","Right","Bottom","Left"].some(k=>parseFloat(c[`border${k}Width`])>0&&c[`border${k}Style`]!=="none")){const r=e.getBoundingClientRect();if(r.width*r.height<innerWidth*innerHeight*.9)add(r,1)}
          }
          for(const n of e.children)walk(n,op)})(document.body,1);return list};
      const near=(p,r)=>Math.hypot(Math.max(r[0]-p[0],0,p[0]-r[2]),Math.max(r[1]-p[1],0,p[1]-r[3])),choose=(g,list)=>{
        const w=innerWidth,h=innerHeight,u=Math.min(w,h),room=.07*u,calm=.15*u,edge=.06*u,want=g.was??=g.s;let best=null;
        for(let j=0;j<=24;j++)for(let i=0;i<=24;i++){const p=[edge+(w-2*edge)*i/24,edge+(h-2*edge)*j/24],q=[p[0]-g.dir[0]*g.held,p[1]-g.dir[1]*g.held];if(q[0]<edge||q[1]<edge||q[0]>w-edge||q[1]>h-edge)continue;
          let gap=1e9,inside=1e9;for(const r of list){
          // 画布上的东西跟着手一起走，工具条和字幕不动，整段路都要离它远
          const d=r[5]?Math.min(...[0,.25,.5,.75,1].map(k=>near([lerp(p[0],q[0],k),lerp(p[1],q[1],k)],r))):near(p,r);if(d>0)gap=Math.min(gap,d);else if(r[4])inside=Math.min(inside,(r[2]-r[0])*(r[3]-r[1]));else inside=0}
          // 先分三等：空白够大、空白窄、压在东西上。空白里挑离原来近、离东西又远的，压着东西时挑哪块更像底
          const far=Math.hypot(p[0]-want[0],p[1]-want[1])/u,score=inside===1e9?gap>=room?far+1.2*(1-Math.min(gap,calm)/calm):10-gap/room+far*.2:100-60*inside/(w*h)-Math.min(gap,room)/room+far*.1;if(!best||score<best[0]-1e-9)best=[score,p]}
        if(best)g.s=best[1]};
      // 镜头要给字幕、人像和工具条让地方。量到达那一刻画布外面还摆着什么，剩下最大的一块就是能用的
      const clear=only=>{let r=[0,0,innerWidth,innerHeight];const all=innerWidth*innerHeight,list=[],see=(e,must)=>{if(e===el||e===back||e.contains?.(el)||e.dataset?.oilCursor||/^(script|style|template)$/.test(e.localName))return;const c=getComputedStyle(e);if(c.display==="none"||!must&&(c.visibility==="hidden"||+c.opacity<.05))return;const b=e.getBoundingClientRect(),a=b.width*b.height;if(a>all*.4)return [...e.children].forEach(n=>see(n,must));if(a>60)list.push([b.left,b.top,b.right,b.bottom])};
        if(!only)[...el.parentElement.children].forEach(e=>see(e));document.querySelectorAll('[data-talk],[data-role="subtitle"],[data-oil-overlay]').forEach(e=>see(e,true));
        if(document.querySelector('[data-talk="captions"],[data-role="subtitle"]'))list.push([innerWidth*.2,innerHeight*.84,innerWidth*.8,innerHeight]);
        const size=q=>Math.max(0,q[2]-q[0])*Math.max(0,q[3]-q[1]);for(const b of list){if(b[2]<=r[0]||b[0]>=r[2]||b[3]<=r[1]||b[1]>=r[3])continue;const g=.012*innerWidth;r=[[b[2]+g,r[1],r[2],r[3]],[r[0],r[1],b[0]-g,r[3]],[r[0],b[3]+g,r[2],r[3]],[r[0],r[1],r[2],b[1]-g]].sort((p,q)=>size(q)-size(p))[0]}
        return size(r)>all*.2?r:[0,0,innerWidth,innerHeight]};
      // 把一样或几样东西框进画面。fill 是占到能用地方的几成，1 是顶到边，"cover" 是铺满整屏。装不下的时候看哪一处由 at 定，不写是正中
      const shoot=(list,t,fill,at=[.5,.5])=>{const b=list.map(e=>{const r=e.getBoundingClientRect(),p=onWorld([r.left,r.top],t),q=onWorld([r.right,r.bottom],t);return [...p,...q]}),x0=Math.min(...b.map(r=>r[0])),y0=Math.min(...b.map(r=>r[1])),x1=Math.max(...b.map(r=>r[2])),y1=Math.max(...b.map(r=>r[3])),w=Math.max(1,x1-x0),h=Math.max(1,y1-y0);
        const pick=(a,b,k,see)=>b-a<=see?(a+b)/2:clamp(a+(b-a)*k,a+see/2,b-see/2);
        if(fill==="cover"){const z=Math.max(W/w,H/h)*1.02;return {x:pick(x0,x1,at[0],W/z)-W/2,y:pick(y0,y1,at[1],H/z)-H/2,z}}
        const r=clear(),z=Math.min(12,fill*Math.min((r[2]-r[0])/f/w,(r[3]-r[1])/f/h));return {x:pick(x0,x1,at[0],(r[2]-r[0])/f/z)-W/2-((r[0]+r[2])/2/f-W/2)/z,y:pick(y0,y1,at[1],(r[3]-r[1])/f/z)-H/2-((r[1]+r[3])/2/f-H/2)/z,z,w:w*z*f/innerWidth,h:h*z*f/innerHeight}};
      // 字体和图片没到齐之前量出来的不算数，到齐后再定一次
      let busy=false;const reach=t=>{if(!(grabs.length||aims.length)||busy)return;busy=true;const page=typeof window.renderAt==="function"?window.renderAt:q=>api.render(q),api=paper;
        try{for(const {m,list,fill,look} of aims){page(Math.max(0,m.t<0?m.t:m.t+m.dur));Object.assign(m,shoot(list,drawn,fill,look))}
          for(const g of grabs){page(Math.max(0,g.at-.07));choose(g,marks())}if(document.fonts.status==="loaded"&&[...document.images].every(i=>i.complete))grabs.length=aims.length=0;page(t)}finally{busy=false}};
      const things=v=>{const l=[].concat(v??[]).map(e=>e?.el?.nodeType&&!seats.includes(e)?e.el:e);return l.length&&l.every(e=>e?.nodeType)?l:null};
      const closer=q=>{const near=things(q.to),from=q.from!==undefined&&things(q.from);
        if(q.from!==undefined){if(!from)throw Error("go 的 from 写画布上的一样东西，片子从它里面开始");if(moves.some(m=>m.t<q.t))throw Error("from 只用在第一下，是片子从哪样东西里面开始。中途要看近，写 to:那样东西");
          const m={t:-1,dur:.5,x:0,y:0,z:1,aim:true};moves.push(m);aims.push({m,list:from,fill:"cover",look:q.at})}
        else if(!near)return false;
        if(q.to&&[q.x,q.y,q.z].some(v=>v!==undefined))throw Error("go 里写了 to，镜头就自己框好，x、y、z 不会生效。要自己定停在哪、多近，去掉 to。想更近或更远，写 fill");
        if(q.at!==undefined&&!(Array.isArray(q.at)&&q.at.length===2&&q.at.every(v=>v>=0&&v<=1)))throw Error("at 写成 [左右, 上下]，都是 0 到 1，[.5,0] 是看它的最上面");
        if(q.by&&near&&!from)throw Error("看近是镜头自己走，不用写 by。要手拖画布，to 写某一块，或者写 x、y");
        if(lens)throw Error("镜头已经交给 OilKit.shots 了，看近看远写 F.close、F.wide。paper.go 只留给手拖画布，写 by");
        const first=from&&q.t<1,dur=q.dur??(first?.75:.85),m={t:q.t,dur,aim:true,...(near?{x:0,y:0,z:1}:q.to?frame([].concat(q.to)):{x:q.x??0,y:q.y??0,z:q.z??1})};moves.push(m);moves.sort((a,b)=>a.t-b.t);
        if(near){for(const e of near)owner(e,"go 的 to");const fill=q.fill??.8;if(fill!=="cover"&&!(fill>0&&fill<=4))throw Error("fill 写 0 到 4，1 是正好顶到边，\"cover\" 是铺满画面");m.who=K.acting.named("",near[0]);aims.push({m,list:near,fill,look:from?undefined:q.at})}aims.sort((a,b)=>a.m.t-b.m.t);
        // 手抓着那样东西的右下角，角到哪手到哪；还在画面外就贴着边等它
        if(from&&q.by){const e=from[0],p=place(e,home2,"go 的 from"),w=e.offsetWidth,h=e.offsetHeight;q.by.path([{who:"拉小「"+(e.id||e.localName)+"」",call:q.t,t:Math.max(0,q.t-.25),until:q.t+dur*.9,grab:true,to:t=>{const s=toWorld([p.x+w,p.y+h],t);return [clamp(s[0],0,innerWidth*.93),clamp(s[1],0,innerHeight*.9)]}}])}
        return true};
      const home2={x:0,y:0};
      // 看片时要知道镜头离得多近，还有哪次凑近只照到窄窄一条
      window.__oilLens=()=>{const end=Number(window.DURATION)||0,views=[];for(let t=0;t<=end;t+=.1)views.push(view(t).z);return {views,shots:moves.filter(m=>m.who!==undefined&&m.w&&Math.min(m.w,m.h)<.4&&Math.max(m.w,m.h)>.55&&m.z>view(m.t-.01).z*1.15).map(m=>({who:m.who||"那样东西",at:m.t+m.dur,w:m.w,h:m.h}))}};
      return Object.assign(paper,{
        // 给 OilKit.shots(paper) 用的四个口子：交出镜头、把手拖的那几把接上、只让东西动不画镜头、字幕和人像让出来的地方
        drive(f){lens=f;return paper},raw:t=>lens?.(t),thicken(x){solid=x;return {back,scale:f,W,H}},
        pull:(v,a,b,t)=>{const c=walk({x:v.x-W/2,y:v.y-H/2,z:W/v.W},t,a,b);return {...v,x:c.x+W/2,y:c.y+H/2,W:W/c.z}},
        play:t=>{for(const run of acts)run(t)},
        clearing:()=>{const r=clear(true);return [r[0]/innerWidth,r[1]/innerHeight,r[2]/innerWidth,r[3]/innerHeight]},
        // 看近看远：to 写一样东西，或者几样，镜头自己框好，字幕和人像的地方会让出来。paper.go([{t:3, to:卡片}])，看全写 to:paper。
        // 从里面开始：paper.go([{t:.3, from:照片, to:paper, by:me}])，第 0 秒满屏都是那张照片，写了 by 就是手抓着它的角一把拉小。
        // 看哪里：paper.go([{t:3,x:1920,by:me}])。写 by 是那只手拖过去，不写是镜头自己走，z 是远近。to:某一块 是回去看它，隔得远会先退远再推近；to:[几块] 是退远了一起看。
        // 多久由距离定，也能写 dur。很远会自己分两把拖，pulls 可以指定几把，hold:[.7,.6] 是从屏幕哪里抓起，不写就自己找块空白
        go(list){for(const q of [].concat(list))timed(q.t,"go");for(const q of list.flatMap(q=>closer(q)?[]:stride(q))){const was=new Set(moves),m=q.to?{...q,...frame([].concat(q.to))}:q,c=guess(m.t+99),x=m.x??c.x,y=m.y??c.y,z=m.z??1;if(!m.by){moves.push({...m,x,y,z,dur:m.dur??1});moves.sort((a,b)=>a.t-b.t);continue}
          const dx=(x-c.x)*c.z*f,dy=(y-c.y)*c.z*f,d=Math.hypot(dx,dy);if(d<1)throw Error(`${m.t} 秒这一把画布没有动，写上要去的 x 或 y`);
          const dir=[dx/d,dy/d],reach=.5*Math.min(innerWidth/Math.max(.01,Math.abs(dir[0])),innerHeight/Math.max(.01,Math.abs(dir[1]))),n=m.pulls??(d>2.6*reach?Math.ceil(d/(1.7*reach)):1),share=Array.from({length:n},(_,i)=>1+.12*(n-1-i)),sum=share.reduce((a,b)=>a+b),long=n*.5+.7*d/Math.hypot(innerWidth*Math.abs(dir[0]),innerHeight*Math.abs(dir[1]));
          let at=m.t,done=0;share.forEach((q,i)=>{const from=at,part=d*q/sum,dur=(m.dur??long)*q/sum,pull=tug(part,dur,reach),odd=Math.sin(m.t*7.3+i*2.1);done+=part;const k=done/d;
            const mid=[innerWidth*(.5+.05*odd),innerHeight*(.58+.07*odd)],own=m.hold&&!i,g={at,dir,held:pull.held,s:own?[innerWidth*m.hold[0],innerHeight*m.hold[1]]:mid.map((v,j)=>v+dir[j]*pull.held/2)};if(!own)grabs.push(g);
            moves.push({t:at,dur,d:part,pull,dir,bow:Math.min(20*f,part*.02)/f*Math.sign(odd||1),x:lerp(c.x,x,k),y:lerp(c.y,y,k),z:Math.exp(lerp(Math.log(c.z),Math.log(z),k))});moves.sort((a,b)=>a.t-b.t);
            m.by.path([{who:"拖画布",call:m.t,t:at-.07,until:at+pull.off,grab:true,drift:[-dir[0]*pull.v,-dir[1]*pull.v],to:t=>toWorld(onWorld(g.s,g.at),Math.max(from,t))}]);at+=dur});const b=[].concat(q.to??[]),last=moves.filter(m=>!was.has(m)).reduce((a,m)=>m.t>a.t?m:a);if(b.length===1&&boards.includes(b[0])&&b[0].still===undefined){b[0].still=last.t+last.dur;b[0].land=Math.min(b[0].still,last.t+last.pull.off+.4);b[0].next=after(b[0].land-.3)}}return paper},
        // 换话题：const b=paper.board({t:12, by:me})。在画布上另起一块空地方，12 秒起手把画布拖过去，旧的留在原处。
        // b 和 paper 一样用：b.el 里放东西，S.note(b,{…})、b.put(…)，坐标从这一块的左上角算，正好一屏。
        // 不写 t 的东西本来就摆在那边，跟着画布一起进来，标题和这一块的主角都这样放。刚到就要放的第一样，写了 t 也由画布带过来，拖过去不会空着。
        // b.land 是手松开、腾得出来放下一样的那一秒，画布这时还在往前滑一点，b.still 才是停稳
        // 放在上一块的哪边写 side:"right" "down" "left" "up"，不写就自己找空的；也能直接写 x、y。不写 t 只占地方，之后用 paper.go 过去
        board({t,by,side,x,y,...more}={}){
          if(t!==undefined&&!by)throw Error("board 写了 t 就要写 by，是哪只手把画布拖过去");
          // 缩到 0.75 倍会多看见四周各六分之一屏，所以隔开 1.25 屏，歪的那一点减掉以后斜对角也够。停下来或退远一点看，隔壁都整个在画面外，不会切着半截字
          const from=boards.at(-1)??home,n=boards.length,gap=1.25,at={right:[gap,.08*(n%2?-1:1)],down:[.08*(n%2?1:-1),gap],left:[-gap,.07],up:[-.08,-gap]},taken=[home,...boards],free=p=>taken.every(b=>Math.abs(b.x-p.x)>=wide||Math.abs(b.y-p.y)>=tall),put=k=>({x:from.x+at[k][0]*wide,y:from.y+at[k][1]*tall});
          if(side&&!at[side])throw Error("side 写 right、down、left 或 up");
          const spot=Number.isFinite(x)||Number.isFinite(y)?{x:x??from.x,y:y??from.y}:side?put(side):[...(n%3===1?["down","right"]:n%6===4?["up","right"]:["right","down"]),"right","down","left","up"].map(put).find(free)??{x:Math.max(...taken.map(b=>b.x))+gap*wide,y:from.y};
          if(!free(spot))throw Error("这一块和已经有的重叠了，换一边，或者不写 side 让它自己找空的");
          const e=document.createElement("div");Object.assign(e.style,{position:"absolute",left:spot.x+"px",top:spot.y+"px",width:wide+"px",height:tall+"px"});el.append(e);
          const b=Object.assign(seat(e,spot.x,spot.y),{board:paper.board});boards.push(b);if(t!==undefined)paper.go([{...more,t,by,to:b}]);return b},
        render(t){settle();reach(t);for(const run of acts)run(t);const c=view(t);drawn=t;const x=(W/2-(c.x+W/2)*c.z)*f,y=(H/2-(c.y+H/2)*c.z)*f,g=40*c.z*f;el.style.transform=`translate(${x.toFixed(2)}px,${y.toFixed(2)}px) scale(${(c.z*f).toFixed(5)})`;const on=moves.some(m=>t>m.t&&t<m.t+m.dur);for(const [n,v] of [["data-check","crop-ok"],["data-clip-ok","1"]])on?el.setAttribute(n,v):el.removeAttribute(n);
          // 走快了，40 像素一格的点会看成没动。拖的时候每五格浮出一个大点，眼睛才跟得上。退得很远时点太密，慢慢隐去
          if(dots){const a=Math.max(0,...moves.map(m=>m.pull?Math.min(seg(t,m.t,.12),1-seg(t,m.t+m.dur-.25,.4)):0)),[few,big]=net.children;
            for(const [k,v] of [["x",x%(5*g)],["y",y%(5*g)],["width",5*g],["height",5*g]])net.setAttribute(k,v.toFixed(4));few.style.opacity=seg(40*c.z,8,8).toFixed(3);big.style.opacity=a.toFixed(3)}if(!busy)return solid?.draw(t)}});
    },
    // 撕下来的一条纸：从画面边上抽出来，绷一下，往下一扯，沿锯齿撕开，再贴正。S.torn(paper,{x,y,w,text,t,by})
    torn({lerp,seg,curves,carry,wob,show,dice,draw,lay,after,words,fits},paper,{h=140,text="",size,lines=true,tilt=-1.6,color="#FCFAF4",...o}={}){
      const {x,y,w,t=0}=o,p=lay(paper,{...o,h},"torn"),u=h/96,m=p.side==="right"?-1:1,T=[.62,.09,.26,.42],a=t+T[0]+T[1],b=a+T[2],land=b+T[3],r=dice(Math.round(x*7+y*3+w)+1),n=Math.round(h/(9*u)),ed=Array.from({length:n+1},(_,i)=>[(r()-.5)*13*u,i*h/n]),edge=ed.map(q=>`${(m>0?q[0]:w+q[0]).toFixed(1)} ${q[1].toFixed(1)}`),rest=document.createElement("div"),S=2*u;
      const look=(d,rule)=>`<path d="${d}" fill="${color}" stroke="#D9D3C4" stroke-width="${S*.8}" stroke-linejoin="round"/>${lines?rule:""}`,ln=(x0,x1)=>`<path d="M${x0} ${h*.86}H${x1}" stroke="#C9DAF5" stroke-width="${S}"/>`,red=m>0?26*u:w-26*u;
      draw(p.el,look(m>0?`M${edge.join("L")}H${w}V0Z`:`M${edge.join("L")}H0V0Z`,ln(8*u,w-8*u)+`<path d="M${red} 1V${h-1}" stroke="#F3B3A6" stroke-width="${S}"/>`));const L=6000,ex=ed.map(q=>`${((m>0?L:0)+q[0]).toFixed(1)} ${q[1].toFixed(1)}`);
      Object.assign(rest.style,{position:"absolute",left:0,top:0,zIndex:4});draw(rest,look(`M${ex.join("L")}H${m>0?0:L}V0Z`,ln(0,L)));if(p.go)paper.el.append(rest);
      p.text(text,{left:(m>0?38:14)*u+"px",right:(m>0?14:38)*u+"px",top:0,height:h*(lines?.92:1)+"px",display:"flex",alignItems:"center",justifyContent:"center",textAlign:"center",fontSize:Math.min(...words(text).split("\n").map(s=>fits("torn",s,size??h*.46,w-62*u,w)))+"px",lineHeight:1.2,whiteSpace:"nowrap"});p.el.style.transformOrigin=m>0?"0 100%":"100% 100%";
      const X0=x-m*46*u,Y0=y+16*u,off=p.go?p.far():0,pose=q=>{const k=carry(seg(q,t,T[0])),st=5*u*carry(seg(q,a-.1,.1))*(1-seg(q,a,.06)),c=seg(q,a,T[2]),f=curves.flow(seg(q,b,T[3])),x0=lerp(X0+off,X0,k)+m*(st+3*u*c);
        return {k,x:lerp(x0,x,f)-x,y:lerp(Y0,y,f)-26*u*Math.sin(Math.PI*f)-y,a:lerp(m*8*c*c,tilt,f)+wob(q-land,1.1,24,8),s:1+.05*Math.sin(Math.PI*f)-.035*Math.sin(Math.PI*seg(q,land-.02,.18))}};
      p.run(z=>{const q=p.at(z),v=pose(q),k=curves.coast(seg(q,b,.32));show(p.el,q>=t);p.el.style.transform=`translate(${v.x}px,${v.y}px) rotate(${v.a}deg) scale(${v.s})`;show(rest,q>=t&&k<1);rest.style.transform=`translate(${lerp(X0+off,X0,v.k)+(m>0?-L:w)-m*k*Math.abs(off+m*w)}px,${Y0+wob(q-b,5*u,40,9)}px)`});
      if(p.go)p.hold(t,land+.06,q=>{const v=pose(q),A=v.a*Math.PI/180,g=m*(w-8*u),d=-30*u;return [x+v.x+(m>0?0:w)+g*Math.cos(A)-d*Math.sin(A),y+v.y+h+g*Math.sin(A)+d*Math.cos(A)]});return {el:p.el,rip:a,land,next:after(land+.06)};
    },
    // 贴纸：拎着时大一圈、有点歪，放下按一下，压扁再弹回来，反一道光。src 是抠好的透明图，也可以给一个元素
    sticker({lerp,seg,carry,wob,show,lay,after},paper,{src,tilt=-3,...o}={}){
      const {t=0}=o,p=lay(paper,{...o,z:o.z??6},"sticker"),D=.5,a=t+D+.06,film=typeof src==="string"&&/\.(webm|mp4|mov)$/i.test(src),node=src?.nodeType?src:Object.assign(document.createElement(film?"video":"img"),film?{src,muted:true,preload:"auto"}:{src}),sh=document.createElement("div");if(!src)throw Error("S.sticker 要写 src");
      Object.assign(node.style,{display:"block",width:"100%",position:src.nodeType?node.style.position:"static"});p.el.append(node);p.el.style.transformOrigin="50% 55%";if(film)p.run(z=>OilKit.media.syncVideo(node,Math.max(0,p.at(z)===z?z-a:z)%(node.duration||1e9)));else if(!src.nodeType){const g=`url("${src}") 0 0/100% 100% no-repeat`;Object.assign(sh.style,{position:"absolute",inset:0,mask:g,webkitMask:g});p.el.append(sh)}
      const off=p.go?p.far():0,k=q=>carry(seg(q,t,D)),m=p.go?p.side==="right"?1:-1:0;
      p.run(z=>{const q=p.at(z),v=k(q),on=seg(q,a-.05,.07),press=Math.sin(Math.PI*seg(q,a-.05,.16)),b=wob(q-a-.1,.045,30,8),s=1.09-.09*on,g=seg(q,a+.02,.42);show(p.el,q>=t);
        p.el.style.transform=`translate(${(1-v)*off}px,${-(1-v)*60-10*(1-on)}px) rotate(${tilt+m*((1-v)*6-(k(q+.02)-k(q-.02))*42)}deg) scale(${s-.05*press+b},${s-.075*press-b*.8})`;sh.style.background=`linear-gradient(115deg,transparent ${g*150-34}%,rgba(255,255,255,.62) ${g*150-16}%,transparent ${g*150}%)`;show(sh,g>0&&g<1)});
      const hand=q=>[o.x+o.w*.58+(1-k(q))*off,o.y+p.el.offsetHeight*.56-(1-k(q))*60];if(p.go){p.hold(t,t+D,hand);p.hold(a+.12,undefined,hand,{press:true});p.last=a+.28}return {el:p.el,land:a,next:after(p.last??a)};
    },
    // 录音条：捏住毛边往右拉，拉多长就有多长，波形和秒数跟着出来，松手缩回一点。levels 给真录音每一段的响度，0 到 1
    tape({lerp,seg,clamp,carry,wob,show,dice,draw,lay,after},paper,{h=100,sec=3,levels,tilt=0,color="#7C5CF0",tint="#F1EDFF",...o}={}){
      const {x,y,w,t=0}=o,p=lay(paper,{...o,h},"tape"),u=h/82,H0=112*u,A=t+.38,D=.52,land=A+D,r=dice(Math.round(x+y*5+w)+7),n=Math.max(8,Math.round((w-H0-50*u)/(9.4*u))),v=levels?Array.from({length:n},(_,i)=>levels[Math.floor(i*levels.length/n)]):Array.from({length:n},(_,i)=>.16+.8*Math.abs(Math.sin(i*.55)*Math.sin(i*.17+1))*(.55+.45*r())),id="tape"+Math.round(x)+"-"+Math.round(y)+"-"+Math.round(t*100),N=Math.round(h/(12*u)),clock=s=>Math.floor(s/60)+":"+String(Math.floor(s%60)).padStart(2,"0");
      const s=draw(p.el,`<clipPath id="${id}"><path/></clipPath><path class="b" fill="${tint}" stroke="${color}" stroke-opacity=".35" stroke-width="${1.6*u}"/><g clip-path="url(#${id})">${v.map((k,i)=>`<rect x="${H0+22*u+i*9.4*u}" y="${h/2-k*h*.33}" width="${4.7*u}" height="${k*h*.66}" rx="${2.3*u}" fill="${color}"/>`).join("")}</g><rect width="${H0}" height="${h}" fill="${color}"/><circle cx="${24*u}" cy="${h/2}" r="${8*u}" fill="#fff"/><text x="${40*u}" y="${h/2+8*u}" font-size="${23*u}" fill="#fff" font-family="Board Mono,monospace"></text>`),q$=k=>s.querySelector(k),e0=p.go?Math.min(150*u,w):w,off=p.go?p.far():0;
      const len=q=>lerp(e0,w,carry(seg(q,A,D)))+wob(q-land,-15*u,30,9),ox=q=>off*(1-carry(seg(q,t,.34)));
      p.run(z=>{const q=p.at(z),l=len(q);let d=`M0 0H${l}`;for(let i=0;i<N;i++)d+=`L${l-(i%2?0:7*u)} ${(i+.5)*h/N}`;d+=`L${l} ${h}H0Z`;q$(".b").setAttribute("d",d);q$("clipPath path").setAttribute("d",d);show(p.el,q>=t);p.el.style.transform=`translate(${ox(q)}px,0) rotate(${tilt}deg)`;q$("text").textContent=clock(q>=land-.05?sec:clamp((l-e0)/(w-e0||1))*sec*.98);q$("circle").setAttribute("opacity",q>A&&q<land&&Math.floor(q*8)%2?.35:1)});
      if(p.go)p.hold(t,land,q=>[x+ox(q)+len(q)-12*u,y+h*.58]);return {el:p.el,land,next:after(land)};
    },
    // 一段胶片：一卷放下，推一把就松手，自己滚开，越滚越细，最后一截躺平。frames 是图片地址，或 {src,at:"50% 30%"}
    film({lerp,seg,clamp,carry,wob,show,draw,lay,after},paper,{h=180,frames=[],tilt=-1.4,...o}={}){
      const {x,y,w,t=0}=o,p=lay(paper,{...o,h},"film"),u=h/138,A=t+.38,push=.3,D=.86,land=A+D,strip=p.text("",{left:0,top:0,width:w+"px",height:h+"px",overflow:"hidden",background:"#16181B",borderRadius:5*u+"px"}),g=10*u,m=22*u,fw=(w-g*(frames.length+1))/frames.length;if(!frames.length)throw Error("S.film 要写 frames");
      frames.forEach((f,i)=>{const im=Object.assign(document.createElement("img"),{src:f.src??f});Object.assign(im.style,{position:"absolute",left:g+i*(fw+g)+"px",top:m+"px",width:fw+"px",height:h-2*m+"px",objectFit:"cover",objectPosition:f.at??"50% 50%",borderRadius:3*u+"px"});strip.append(im)});
      let holes="";for(let i=8*u;i<w-12*u;i+=22*u)for(const q of [6*u,h-16*u])holes+=`<rect x="${i}" y="${q}" width="${12*u}" height="${10*u}" rx="${2.5*u}" fill="#fff"/>`;draw(strip,holes);
      const id="roll"+Math.round(x)+"-"+Math.round(y)+"-"+Math.round(t*100),s=draw(p.el,`<defs><linearGradient id="${id}"><stop offset="0" stop-color="#050607"/><stop offset=".3" stop-color="#4A5058"/><stop offset=".46" stop-color="#7B838C"/><stop offset=".6" stop-color="#2B2F34"/><stop offset="1" stop-color="#050607"/></linearGradient></defs><rect class="r" y="${-3*u}" height="${h+6*u}" rx="${5*u}" fill="url(#${id})"/>${Array.from({length:14},()=>`<g fill="#fff"><rect y="${5*u}" height="${10*u}" rx="${2*u}"/><rect y="${h-15*u}" height="${10*u}" rx="${2*u}"/></g>`).join("")}`,2),body=s.querySelector(".r"),teeth=[...s.querySelectorAll("g")],off=p.go?p.far(140*u):0;
      const prog=q=>{const k=q-A;return k<=0?0:k<push?.42*(k/push)**2:.42+.58*(1-(1-clamp((k-push)/(D-push)))**2.6)},R=l=>u*Math.sqrt(169+(1-l)*4187),ix=q=>off*(1-carry(seg(q,t,.36))),run=w-16*u;
      p.run(z=>{const q=p.at(z),l=prog(q),r=R(l),a=l*run,end=seg(q,land-.02,.1),W=2*r*(1-end*.7);show(p.el,q>=t);p.el.style.transform=`translate(${ix(q)}px,0) rotate(${tilt+wob(q-land,.7,28,8)}deg)`;strip.style.clipPath=end<1?`inset(-9px ${w-a-r}px -9px -9px)`:"none";s.style.display=end<1?"":"none";body.setAttribute("x",a);body.setAttribute("width",W);
        // 齿孔绕着卷走，转多少按滚过的路算
        teeth.forEach((c,i)=>{const k=((i/14*Math.PI*2+a/r)%(Math.PI*2)+Math.PI*2)%(Math.PI*2),on=k<Math.PI,ww=Math.max(1,12*u*Math.sin(k));c.style.display=on?"":"none";if(on)for(const e of c.children){e.setAttribute("x",a+W/2-Math.cos(k)*W/2-ww/2);e.setAttribute("width",ww)}})});
      if(p.go)p.hold(t,A+push,q=>{const l=prog(Math.min(q,A+push));return [x+ix(q)+l*run+R(l),y+h*.54]});return {el:p.el,land,next:after(A+push)};
    },
    // 便签：捏着上边拖来，按住一贴，下角抖几下，只剩一个小角翘着。没有阴影，立体全靠这一角
    note({lerp,seg,carry,wob,show,draw,lay,after,words:plain,fits},paper,{h,text="",size=44,color="#FFE27A",back=color==="#FFE27A"?"#F3C94A":"",tilt=2,...o}={}){
      o={from:"right",...o};const {x,y,w,t=0}=o,p=lay(paper,{...o,h:h??w,z:o.z??7},"note"),D=.5,a=t+D+.04,u=w/310,s0=draw(p.el,`<path fill="${color}"/>`),pad=30*u,words=p.text(text,{left:pad+"px",right:pad+"px",top:pad+"px",fontSize:Math.min(...plain(text).split(/[\s\u2e80-\uffef]+/).map(s=>fits("note",s,size,w-2*pad,w)))+"px",lineHeight:1.4}),s1=draw(p.el,`<path fill="${back||color}" ${back?"":'style="filter:brightness(.94) saturate(1.7)"'}/>`,2),off=p.go?p.far():0,k=q=>carry(seg(q,t,D));p.el.style.transformOrigin="50% 0";
      const fold=c=>{const H=Math.max(h??w,words.offsetHeight+pad*1.9);p.el.style.height=H+"px";s0.firstChild.setAttribute("d",`M0 0H${w}V${H-c}Q${w-c*.15} ${H-c*.26} ${w-c} ${H}H0Z`);s1.firstChild.setAttribute("d",`M${w} ${H-c}Q${w-c*.37} ${H-c*.85} ${w-c*.89} ${H-c*.93}Q${w-c*.85} ${H-c*.37} ${w-c} ${H}Q${w-c*.19} ${H-c*.3} ${w} ${H-c}Z`)};
      p.run(z=>{const q=p.at(z),v=k(q),s=q-a;show(p.el,q>=t);fold(u*(s<0?lerp(118,92,v):54+44*Math.exp(-5.5*s)*Math.cos(19*s)));p.el.style.transform=`translate(${(1-v)*off}px,${(v-1)*40}px) rotate(${lerp(tilt+7*Math.sign(off),tilt,v)+wob(s,1.4,19,5.5)}deg) scaleY(${1-.02*Math.sin(Math.PI*seg(q,a-.04,.18))})`});
      const hand=q=>[x+w-14*u+(1-k(q))*off,y+20*u-(1-k(q))*40];if(p.go){p.hold(t,t+D,hand);p.hold(a+.13,undefined,hand,{press:true});p.last=a+.29}return {el:p.el,land:a,next:after(p.last??a)};
    },
    // 讲软件里的一步操作：一个大按钮，上面一行正在变的字，前面可以放 logo。它本来就摆着，t 是手点下去那一秒。
    // 点下去按钮陷一下，字一句句换，按钮里跟着走满，最后打勾。S.button(paper,{x,y,w,text:"生成",says:["三份资料","正在写对话","播客好了"],logo,t,by})
    button({K,lerp,seg,clamp,curves,smooth,wob,draw,lay,after},paper,{text="",says=[],logo,color="#0A66FF",dur,t,by,...o}={}){
      says=[].concat(says);if(!text)throw Error("S.button 要写 text，就是按钮上的字");if(t!==undefined&&!by)throw Error("S.button 写了 t 就要写 by，是哪只手点的");
      const p=lay(paper,{z:6,w:640,...o},"button"),w=o.w??640,H=Math.round(clamp(w*.24,130,170)),em=s=>[...String(s)].reduce((n,c)=>n+(/[\u2e80-\uffef]/.test(c)?1:.58),0),lead=logo?H*.72+26:0;
      // 手机上也要看得清，所以字只会缩到 44，再长就请写短，不往小里塞
      const fit=(s,room,big,where)=>{const z=Math.min(big,room/em(s));if(z<44)throw Error(`S.button ${where}「${s}」太长，手机上看不清。写短一点，或者把 w 加宽到 ${Math.ceil((w-room+em(s)*44)/10)*10}`);return z};
      const top=says.length||logo?Math.round(H*.72)+34:0,z1=says.length?Math.min(...says.map(s=>fit(s,w-lead,64,"的 says"))):0,z0=fit(text,w-H*1.35,H*.42,"的 text"),light=/^#([\da-f]{6})$/i.test(color)&&[1,3,5].reduce((n,i,k)=>n+parseInt(color.slice(i,i+2),16)*[.299,.587,.114][k],0)>170,ink=light?"#0F1215":"#fff";
      p.el.style.height=top+H+"px";
      if(logo){const g=logo.nodeType?logo:Object.assign(document.createElement("img"),{src:logo});Object.assign(g.style,{position:"absolute",left:0,top:0,height:H*.72+"px",width:H*.72+"px",objectFit:"contain",objectPosition:"0 50%"});p.el.append(g)}
      const line=document.createElement("div");Object.assign(line.style,{position:"absolute",left:lead+"px",top:0,width:w-lead+"px",height:H*.72+"px",overflow:"hidden",fontWeight:600});p.el.append(line);
      const rows=says.map(s=>{const e=document.createElement("div");Object.assign(e.style,{position:"absolute",left:0,top:0,lineHeight:H*.72+"px",fontSize:z1+"px",whiteSpace:"nowrap",color:"#0F1215"});e.textContent=s;line.append(e);return e});
      const b=document.createElement("div");Object.assign(b.style,{position:"absolute",left:0,top:top+"px",width:w+"px",height:H+"px",borderRadius:H*.26+"px",background:color,overflow:"hidden",color:ink,fontWeight:600});p.el.append(b);
      const fill=document.createElement("div");Object.assign(fill.style,{position:"absolute",inset:0,background:light?"rgba(15,18,21,.14)":"rgba(255,255,255,.24)",transformOrigin:"0 50%"});
      const word=document.createElement("div");Object.assign(word.style,{position:"absolute",left:H*.36+"px",top:0,lineHeight:H+"px",fontSize:z0+"px",whiteSpace:"nowrap"});word.textContent=text;b.append(fill,word);
      const c=H*.17,icon=draw(b,`<g transform="translate(${w-H*.55} ${H/2})" fill="none" stroke="${ink}" stroke-width="${H*.065}" stroke-linecap="round" stroke-linejoin="round"><path d="M${-c*.4} ${-c*.8}L${c*.45} 0L${-c*.4} ${c*.8}"/><circle r="${c}" stroke-dasharray="${c*4} ${c*9}"/><path pathLength="1" stroke-dasharray="1 2" d="M${-c} 0L${-c*.25} ${c*.75}L${c} ${-c*.7}"/></g>`,2),[go,spin,tick]=icon.firstChild.children;
      const n=Math.max(1,says.length-1),step=(dur??n*.95)/n,done=t===undefined?undefined:t+.12+n*step;if(!(step>=.3))throw Error("S.button 的 dur 太短，一句字至少停 0.3 秒");
      const paint=q=>{const on=t!==undefined&&q>=t+.05,end=on?seg(q,done,.34):0,at=i=>t+.12+i*step;
        // 换字那一下，字从框边滚过去，是有意露半截。停着的时候不算
        let rolling=false;rows.forEach((e,i)=>{const a=i&&t!==undefined?seg(q,at(i)-.0,.3):i?0:1,z=i<says.length-1&&t!==undefined?seg(q,at(i+1),.3):0,k=curves.snap(a),l=curves.snap(z);rolling||=a>0&&a<1||z>0&&z<1;e.style.transform=`translateY(${((1-k)*105-l*105).toFixed(2)}%)`;e.style.visibility=a>0&&z<1?"inherit":"hidden"});line.dataset.revealClip=String(rolling);
        fill.style.transform=`scaleX(${on?(end>0?1:smooth(seg(q,t+.12,n*step))).toFixed(4):0})`;fill.style.opacity=1-end;
        go.style.display=on?"none":"";spin.style.display=on&&!end?"":"none";spin.setAttribute("transform",on?`rotate(${((q-t)*430).toFixed(1)})`:"");tick.style.display=end?"":"none";tick.setAttribute("stroke-dashoffset",(1-curves.flow(end)).toFixed(4));icon.style.transform=end?`translateX(${wob(q-done,H*.03,30,9).toFixed(2)}px)`:""};
      p.run(paint);if(t===undefined)return {el:p.el,button:b};
      if(!paper.poke)throw Error("S.button 要新一点的 Oil Video，先更新 oil-video-v2");paper.poke(b,{t,by,rx:.72,ry:.6});
      K.events?.register({id:`button-${Math.round(o.x)}-${Math.round(o.y)}-${Math.round(t*100)}`,kind:"touch",subject:"button",layer:"authored",tStart:t,tEnd:done+.34,attributes:{sounds:[{at:done+.05,sample:"bubble-pop",db:-14}]}});
      return {el:p.el,button:b,land:t,done,next:after(t+.16)}}
  },
  moves:{
    // 手感曲线，给 0 到 1，还 0 到 1：S.curve("snap")((t-开始)/时长)
    curve({curves},name){if(!curves[name])throw Error("没有这条曲线，有 "+Object.keys(curves).join("、"));return curves[name]}
  }
});
