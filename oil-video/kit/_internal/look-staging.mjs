// Did the camera ever move, and did anything really act, or did it all just fade?
// Read from the page ten times a second. What it finds comes with the line that would cure it.
import things from "./things.js";
const THINGS=things.names;
const mid=a=>{const s=[...a].sort((x,y)=>x-y);return s[s.length>>1]},sec=t=>+t.toFixed(1);
// How far the whole picture zoomed and slid, judged by whether most things on it moved as one.
export function cameraOf({width:W,height:H,items,shots,rate}){
  let z=0,x=0,y=0,known=0;const zoom=[0],slide=[[0,0]];
  for(let k=1;k<shots.length;k++){
    const was=new Map(shots[k-1].map(r=>[r[0],r])),both=[];
    for(const r of shots[k]){const a=was.get(r[0]);if(!a||!items[r[0]].leaf||r[5]<.3||a[5]<.3||a[3]<4||a[4]<4)continue;
      if([a,r].every(([,x,y,w,h])=>x<W&&y<H&&x+w>0&&y+h>0))both.push([a,r])}
    if(both.length<3)continue;known++;
    const s=both.map(([a,r])=>Math.log((r[3]+r[4])/(a[3]+a[4]))),ms=mid(s),as=n=>n>=both.length*.6;
    if(Math.abs(ms)>.004&&as(s.filter(v=>Math.abs(v-ms)<.03+Math.abs(ms)*.3).length))z+=ms;
    else{const dx=both.map(([a,r])=>r[1]-a[1]),dy=both.map(([a,r])=>r[2]-a[2]),mx=mid(dx),my=mid(dy);
      if(Math.hypot(mx,my)>2&&as(both.filter((_,i)=>Math.hypot(dx[i]-mx,dy[i]-my)<4+.2*Math.hypot(mx,my)).length)){x+=mx/W;y+=my/H}}
    zoom.push(z);slide.push([x,y]);
  }
  if(known<shots.length*.3)return null;
  const far=i=>Math.max(...slide.map(p=>p[i]))-Math.min(...slide.map(p=>p[i]));
  return {step:1/rate,views:zoom.map(Math.exp),pan:Math.hypot(far(0),far(1)),shots:[]};
}
// Every arrival, and whether the thing came from somewhere or was simply turned up.
export function arrivals({width:W,height:H,items,shots,rate},all=false){
  const area=W*H,out=[],moved=new Set(),track=new Map();
  shots.forEach((rows,k)=>{for(const r of rows){if(!track.has(r[0]))track.set(r[0],new Map());track.get(r[0]).set(k,r)}});
  for(const [id,seen] of track){
    const at=k=>seen.get(k),size=Math.max(...[...seen.values()].map(r=>Math.min(1,r[3]*r[4]/area)));if(size<.003)continue;
    let low=null;for(let k=0;k<shots.length;k++){
      const r=at(k),o=r?.[5]??0;if(o<.1)low=k;
      if(o>.85&&low!==null){const a=at(low+1)??r,end=at(Math.min(shots.length-1,k+Math.round(rate*.4)))??r;
        const slid=Math.hypot(a[1]+a[3]/2-end[1]-end[3]/2,a[2]+a[4]/2-end[2]-end[4]/2)/Math.hypot(W,H),grew=Math.abs(Math.log(Math.max(1,end[3])/Math.max(1,a[3])));
        if(k-low>=2&&size<.7)out.push({id,k,t:k/rate,size,still:slid<.04&&grew<.1});low=null}
      const p=at(k-1);if(p&&r&&p[5]>.3&&o>.3&&Math.hypot(r[1]-p[1],r[2]-p[2])>.02*W)moved.add(id);
    }
  }
  // A card and the words on it arrive together. That is one arrival.
  const once=out.filter(a=>!out.some(b=>b!==a&&Math.abs(b.k-a.k)<=1&&isIn(items,a.id,b.id)));
  if(all)return once;
  return {fades:once.filter(a=>a.still),acted:once.filter(a=>!a.still).length+[...moved].filter(id=>!moved.has(items[id].parent)).length};
}
// Does anything that is not text still move after this moment?
function stirs({items,shots,rate,width:W},from){for(let k=Math.max(1,Math.ceil(from*rate));k<shots.length;k++){const was=new Map(shots[k-1].map(r=>[r[0],r]));if(shots[k].some(r=>{const a=was.get(r[0]);return a&&!items[r[0]].text&&r[5]>.3&&Math.hypot(r[1]-a[1],r[2]-a[2])+Math.abs(r[3]-a[3])>.012*W}))return true}return false}
function isIn(items,a,b){for(let p=items[a]?.parent;p>=0;p=items[p]?.parent)if(p===b)return true;return false}

// The stretch, in seconds, where the picture was framed the same way all along.
function longest(lens,duration){
  const v=lens?.views;if(!v?.length)return null;const step=lens.step??.1;let best=[0,0];
  for(let i=0;i<v.length;i++){let lo=v[i],hi=v[i],j=i;while(j+1<v.length){const n=v[j+1];if(Math.max(hi,n)/Math.min(lo,n)>1.15)break;lo=Math.min(lo,n);hi=Math.max(hi,n);j++}if(j-i>best[1]-best[0])best=[i,j];if(j===v.length-1)break}
  return [best[0]*step,Math.min(duration,best[1]*step)];
}
// What the eye is given at each moment: how many words, how small, how big the main thing is, and whether there is any picture at all.
export function readScene({width:W,height:H,items,shots,rate}){
  const area=W*H,seen=(r,cut=.5)=>{const w=Math.min(W,r[1]+r[3])-Math.max(0,r[1]),h=Math.min(H,r[2]+r[4])-Math.max(0,r[2]);return r[5]>.5&&w>0&&h>0&&w*h>r[3]*r[4]*cut};
  return shots.map((rows,k)=>{
    const words=rows.filter(r=>items[r[0]].text&&r[6]>0&&seen(r)&&items[r[0]].words),shown=rows.filter(r=>seen(r,.2)&&r[3]*r[4]<area*.62&&r[3]*r[4]>area*.004&&(items[r[0]].art||items[r[0]].fill||items[r[0]].text));
    // Only the outermost of each: a card counts once, not once for every line on it.
    const set=new Set(shown.map(r=>r[0])),outer=shown.filter(r=>{for(let p=items[r[0]].parent;p>=0;p=items[p].parent)if(set.has(p))return false;return true}).map(r=>[r[3]*r[4]/area,r[0]]).sort((a,b)=>b[0]-a[0]);
    const art=rows.filter(r=>items[r[0]].art&&seen(r,.2)&&(items[r[0]].tag==="img"||items[r[0]].tag==="video"||items[r[0]].tag==="canvas"||r[3]*r[4]<area*.6)).reduce((m,r)=>Math.max(m,Math.min(1,r[3]*r[4]/area)),0);
    return {t:k/rate,words,small:words.filter(r=>r[6]<30),outer,art,big:Math.max(0,...words.map(r=>r[6]))};
  });
}
const share=(list,f)=>list.length?list.filter(f).length/list.length:0;

const setup=s=>s.films?[]:[`const F = OilKit.shots(${s.styled?"D":s.root?JSON.stringify(s.root):""})${s.styled?"   // D 换成 S.sheet、S.desktop 那类返回的舞台":""}`,"window.renderAt = t => F.render(t"+(s.styled?"":", 原来的那个函数")+")"];
// scene is what inspect mode "scene" returns.
export function findStaging(scene,{talk=false,lens:given=null}={}){
  if(!scene?.shots?.length)return {lens:null,found:[],camera:null};
  const {items,shots,rate,width:W,height:H,duration:T}=scene,lens=scene.lens??cameraOf(scene),{fades,acted}=arrivals(scene),name=id=>items[id].sel;
  // What to close in on: the biggest thing that changes and still has room to grow.
  const best=new Map();for(const rows of shots)for(const [id,x,y,w,h,o] of rows){const s=w*h/(W*H);if(o>.6&&items[id].only&&s>.01&&s<.45&&w<W*.8)best.set(id,Math.max(best.get(id)??0,s))}
  const hot=new Map(fades.map(f=>[f.id,f.t])),hero=[...best].sort((a,b)=>(items[a[0]].text-items[b[0]].text)||(hot.has(b[0])-hot.has(a[0]))||b[1]-a[1])[0]?.[0],when=Math.min(T-1.6,Math.max(.8,hero!==undefined&&hot.has(hero)?hot.get(hero)+.3:T*.4));
  const camera=[...setup(scene),`F.close(${hero===undefined?'"#要看清的那样"':JSON.stringify(name(hero))}, {at:${sec(when)}, fill:.6, hold:1})`,`F.wide("all", {at:${sec(Math.min(T-.3,when+2.2))}})`],found=[];
  if(!talk&&T>=4&&rate>=6&&!scene.acts&&fades.length>=3&&fades.length>acted*3){
    const show=[...fades].sort((a,b)=>b.size-a.size).filter(f=>items[f.id].sel).slice(0,3).sort((a,b)=>a.t-b.t);
    found.push({kind:"fade",who:"整条片子",what:`${fades.length} 样东西都是原地慢慢显出来，只有 ${acted} 样真的动过。在 ${fades.slice(0,6).map(f=>sec(f.t)).join("、")} 秒`,start:0,end:T,at:fades[0].t,times:fades.slice(0,6).map(f=>f.t),sure:true,size:1,
      line:[...setup(scene),...show.map((f,i)=>{const s=JSON.stringify(name(f.id)),t=sec(f.t);return items[f.id].text?`F.grow(${s}, {at:${t}, from:"left"})`:[`F.flip(${s}, {at:${t}})`,`F.draw(${s}, {at:${t}, from:"left"})`,`F.stack(${s}, {at:${t}})`][i%3]})]});
  }
  if(!scene.items.length||rate<4)return {lens,found,camera,driven:scene.films>0};
  const view=readScene(scene),sel=id=>JSON.stringify(items[id]?.sel||"#主角"),add=(kind,who,what,start,end,at,line,sure=false)=>found.push({kind,who,what,start,end,at,sure,size:1,...(line?{line}:{})}),long=(f,min)=>{let best=null,a=null;view.forEach((v,i)=>{if(f(v)){a??=i;if(!best||i-a>best[1]-best[0])best=[a,i]}else a=null});return best&&(best[1]-best[0]+1)/rate>=min?best.map(i=>view[i]):null};
  // Too much to read at once, or too small for a phone.
  const heavy=long(v=>v.words.length>=9||v.small.length>=4,1);
  if(heavy){const worst=view.filter(v=>v.t>=heavy[0].t&&v.t<=heavy[1].t).sort((a,b)=>b.words.length+b.small.length*2-a.words.length-a.small.length*2)[0],keep=[...worst.words].sort((a,b)=>b[6]-a[6])[0];
    add("crowd","屏上的字",`${sec(worst.t)} 秒同时有 ${worst.words.length} 处字${worst.small.length?`，${worst.small.length} 处在手机上看不清，例如 ${worst.small.slice(0,3).map(r=>`「${items[r[0]].words.slice(0,12)}」`).join("")}`:""}`,heavy[0].t,heavy[1].t,worst.t,[...setup(scene),`F.close(${sel(items[keep?.[0]]?.only?keep[0]:hero)}, {at:${sec(Math.max(.6,worst.t))}, fill:.6})   // 只看这一处，别的字删掉或者留到镜头外面`],true)}
  const code=[...new Set(items.filter(i=>i.text&&/(^|[^A-Za-z0-9])v\d+(\.\d+)*(?![A-Za-z0-9])|基于\s*v?\d|\b(TODO|null|undefined|id\s*[:=])/i.test(i.words??"")).map(i=>i.words.slice(0,14)))];
  if(code.length)add("jargon","屏上的字",`${code.slice(0,4).map(w=>`「${w}」`).join("")}是做东西的人才懂的写法`,0,T,Math.max(0,view.find(v=>v.words.some(r=>code.includes(items[r[0]].words.slice(0,14))))?.t??0));
  if(!talk&&T>=5){
    // One framing for most of the film, even when it moved once somewhere.
    const film=given??lens,still=film&&Math.max(...film.views)/Math.min(...film.views)<1.25,hold=still?null:longest(film,T);
    if(hold&&hold[1]-hold[0]>=5&&hold[1]-hold[0]>T*.55)add("hold","镜头",`${sec(hold[0])} 到 ${sec(hold[1])} 秒一直是同一个距离`,hold[0],hold[1],(hold[0]+hold[1])/2,[...setup(scene),`F.close(${hero===undefined?'"#要看清的那样"':sel(hero)}, {at:${sec(hold[0]+(hold[1]-hold[0])*.35)}, fill:.7, hold:1})`,`F.wide("all", {at:${sec(hold[0]+(hold[1]-hold[0])*.75)}})`]);
    const many=view.filter(v=>v.outer.length>=2),flat=many.filter(v=>v.outer[0][0]<.45&&v.outer[0][0]/v.outer[1][0]<1.6);
    if(many.length>view.length*.5&&flat.length>many.length*.7){const v=flat[flat.length>>1],[a,b]=v.outer;
      add("even","主角",`大半时间里最大的两样东西差不多大，${items[a[1]].sel||"第一样"} 只比 ${items[b[1]].sel||"第二样"} 大 ${Math.round((a[0]/b[0]-1)*100)}%，看不出该看谁`,view[0].t,T,v.t,[...setup(scene),`F.close(${sel(a[1])}, {at:${sec(Math.max(.8,v.t))}, fill:.7})`,`F.pose(${sel(b[1])}, t => ({s: t < ${sec(Math.max(.8,v.t))} ? 1 : .6}))   // 或者直接把旁边的画小`])}
    // Names in boxes stand in for the things themselves.
    if(share(view,v=>v.art<.02)>.8&&share(view,v=>v.words.length>=3&&v.big<150)>.5){const said=items.map(i=>i.words??"").join(" "),hit=Object.entries(THINGS).flatMap(([k,names])=>{const n=names.find(n=>n.length>1&&said.includes(n));return n?[[k,n]]:[]}).slice(0,3);
      add("wordy","整条片子","画面里只有字和框，没有一样看得见的东西",0,T,T*.4,(hit.length?hit:[["phone","手机"]]).map(([k,n],i)=>`OilKit.thing("${k}", {id:"${k}", x:${300+i*420}, y:300, w:360, into:${JSON.stringify(scene.styled?"D.el":"#world").replace('"D.el"',"D.el")}})   // ${n}，代替写着“${n}”的框`),hit.length>0)}
    // The last thing that happens is a line of text.
    const late=arrivals(scene,true),end=late.filter(a=>items[a.id].text&&(items[a.id].words??"").length>=5&&a.t>T*.6).sort((a,b)=>b.t-a.t)[0];
    if(end&&!late.some(a=>a!==end&&!items[a.id].text&&a.t>end.t-.6)&&!stirs(scene,end.t-.6))add("told","片尾",`最后发生的事是冒出一行字「${items[end.id].words.slice(0,16)}」，画面自己没有变`,end.t,T,end.t,[...setup(scene),`F.move(${hero===undefined?'"#主角"':sel(hero)}, {at:${sec(end.t)}, to:"#它最后该在的地方", weight:1})   // 先让东西自己变成结果，字晚半秒，或者不要`]);
  }
  return {lens,found,camera,driven:scene.films>0};
}
