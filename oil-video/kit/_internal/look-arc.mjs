// Does the film have a shape? Effort that never varies, a stretch that is one picture and one line of text,
// and music that peaks somewhere other than the picture does.
import {readScene} from "./look-staging.mjs";
const mean=a=>a.length?a.reduce((x,y)=>x+y,0)/a.length:0,at=v=>+v.toFixed(1);
const middle=a=>{const s=[...a].sort((x,y)=>x-y);return s.length?s[s.length>>1]:0};

// pace: how much the picture changes, ten numbers a second.
export function findShape(pace,T,{talk=false,beats=null}={}){
  if(talk||T<6||pace.length<50)return [];
  const secs=Array.from({length:Math.floor(pace.length/5)-1},(_,i)=>mean(pace.slice(i*5,i*5+10))),top=Math.max(...secs),mid=middle(secs),low=Math.min(...secs),peak=secs.indexOf(top)*.5+.5,out=[];
  const add=(what,when,kind="level")=>out.push({kind,who:"整条片子",what,start:0,end:T,at:when,sure:true,size:1});
  const near=(t,r=.5)=>Math.max(0,...secs.filter((_,i)=>Math.abs(i*.5+.5-t)<=r)),said=[];
  if(beats?.高潮!==undefined&&near(beats.高潮,.6)<top*.5&&Math.abs(peak-beats.高潮)>1)said.push(`说好 ${at(beats.高潮)} 秒最高潮，动静最大的却在 ${at(peak)} 秒，是它的 ${(top/Math.max(.01,near(beats.高潮,.6))).toFixed(1)} 倍`);
  if(beats?.停住!==undefined&&mid>.35){const i=Math.round(beats.停住*10),q=mean(pace.slice(i+1,i+5));if(q>mid*.8)said.push(`说好 ${at(beats.停住)} 秒停住，画面还在照常动`)}
  if(said.length)add(said.join("。"),beats.高潮??peak,"beat");
  // Quiet films are told so elsewhere. This is the busy kind that never breathes.
  else if(mid>.5&&top/mid<2.1&&low>mid*.45)add(`从头到尾动静差不多大，最猛的一秒只有平常的 ${(top/mid).toFixed(1)} 倍，也没有一处真的停下来`,peak);
  return out;
}
// One thing, one line, nothing moving: a slide.
export function findSlides(scene,pace,{talk=false}={}){
  if(talk||!scene?.items?.length||scene.duration<5||scene.rate<4)return [];
  const {items,rate,duration:T,width:W}=scene,lens=scene.lens,view=readScene(scene),zoom=t=>lens?.views?.[Math.min(lens.views.length-1,Math.round(t/(lens.step??.1)))]??1;
  const like=view.map((v,i)=>{const things=v.outer.filter(([,id])=>!items[id].text),lines=v.words.filter(r=>r[6]>=30);
    if(things.length!==1||!lines.length||lines.length>2||things[0][0]>.5)return null;
    const r=scene.shots[i].find(r=>r[0]===things[0][1]);return {t:v.t,id:things[0][1],x:r[1]+r[3]/2,w:r[3],z:zoom(v.t),words:items[lines[0][0]].words}});
  let best=null;for(let i=0;i<like.length;i++){if(!like[i])continue;let j=i;while(like[j+1]&&like[j+1].id===like[i].id&&Math.abs(like[j+1].x-like[i].x)<W*.02&&Math.abs(like[j+1].w/like[i].w-1)<.06&&Math.abs(like[j+1].z/like[i].z-1)<.06)j++;
    if(!best||j-i>best[1]-best[0])best=[i,j];i=j}
  if(!best)return [];const a=like[best[0]],b=like[best[1]],len=b.t-a.t,still=mean(pace.slice(Math.round(a.t*10),Math.round(b.t*10)));
  // The last second and a half is for reading. A thing that visibly acts on the spot is not a slide.
  if((b.t>T-1?len-1.5:len)<2||still>.6)return [];
  const sel=JSON.stringify(items[a.id].sel||"#主角");
  return [{kind:"slide",who:items[a.id].sel||"这一段",what:`${at(a.t)} 到 ${at(b.t)} 秒只有一样东西加一行字「${a.words.slice(0,14)}」，都不动，像翻到一页幻灯片`,start:a.t,end:b.t,at:(a.t+b.t)/2,sure:true,size:1,
    line:[`F.close(${sel}, {at:${at(a.t+len*.4)}, fill:.8})`,`F.move(${sel}, {at:${at(a.t+len*.7)}, to:"#它要影响的那样东西"})   // 让它做出那行字说的事，字就可以删掉`]}];
}
// level(a,b) is the loudness of the music alone, in film seconds.
export function findClimax(pace,T,level,{talk=false,beats=null,music={}}={}){
  if(talk||T<6||!level)return [];
  const secs=Array.from({length:Math.max(0,Math.floor(pace.length/5)-1)},(_,i)=>mean(pace.slice(i*5,i*5+10))),top=Math.max(...secs),P=beats?.高潮??(top>middle(secs)*1.8&&top>1?secs.indexOf(top)*.5+.3:null);
  if(P===null||P>T-.8)return [];
  const wins=[];for(let t=0;t+1.2<=T-.6;t+=.2)wins.push([t,level(t,t+1.2)]);if(wins.length<5)return [];
  const here=level(P,P+1.2),[when,most]=wins.reduce((a,b)=>b[1]>a[1]?b:a),before=level(Math.max(0,P-1.6),P-.1);
  if(!(most-here>3)&&!(here-before<-2))return [];
  const {inSec,peakAt,...rest}=music;
  return [{kind:"music",who:"配乐",what:`画面最高潮在 ${at(P)} 秒，配乐${most-here>3?`最响在 ${at(when)} 秒，高潮那一下反而轻了 ${Math.round(most-here)} 分贝`:`到那一下反而往下掉了 ${Math.round(before-here)} 分贝`}`,start:P,end:Math.min(T,P+1),at:P,sure:true,size:1,line:[`"music": ${JSON.stringify({...rest,peakAt:at(P)})}   // 写进 cues.json，配乐自己挪到最有劲的地方对上`]}];
}
