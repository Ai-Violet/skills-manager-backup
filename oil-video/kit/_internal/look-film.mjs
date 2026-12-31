// A finished film and nothing else: no page, no cue sheet. Hear what is in the mix, read what is on screen.
import {execFile} from "./run.cjs";
import {mkdtempSync,readdirSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {FONT_OPT} from "./cmp.mjs";
import {runVisionOcr} from "./vision-helpers.mjs";

const SR=48000,run=execFile,big={maxBuffer:1024**3},dB=e=>10*Math.log10(e+1e-12);
const part=(l,p)=>{const a=[...l].sort((x,y)=>x-y);return a.length?a[Math.round((a.length-1)*p)]:0},list=(l,n=8)=>l.slice(0,n).map(t=>t.toFixed(1)).join("、")+(l.length>n?" 秒等处":" 秒");

// Where a new sound begins, even under a bed that never stops: one of three bands jumps.
export function onsets([l,r]){
  const hop=SR/100,n=Math.floor(l.length/hop),bands=[0,1,2].map(()=>new Float64Array(n)),a=1-Math.exp(-2*Math.PI*200/SR),b=1-Math.exp(-2*Math.PI*2500/SR);
  for(let c=0;c<2;c++){const x=c?r:l;let p=0,q=0;for(let i=0;i<n*hop;i++){p+=a*(x[i]-p);q+=b*(x[i]-q);const k=i/hop|0,m=q-p,h=x[i]-q;bands[0][k]+=p*p/hop/2;bands[1][k]+=m*m/hop/2;bands[2][k]+=h*h/hop/2}}
  const weigh=[.5,1,1.6],mean=(v,i,j)=>{let s=0,c=0;for(let k=Math.max(0,i);k<Math.min(n,j);k++){s+=v[k];c++}return c?s/c:0};
  const floor=dB(part(Array.from({length:n},(_,k)=>bands[0][k]+bands[1][k]+bands[2][k]),.9))-38,rise=[],gain=[];
  for(let k=0;k<n;k++){let best=0,more=0;bands.forEach((v,i)=>{const now=mean(v,k,k+4),was=mean(v,k-12,k-1);if(dB(now)>floor)best=Math.max(best,Math.min(30,dB(now)-dB(was+10**((floor-6)/10))));more+=weigh[i]*Math.max(0,now-was)});rise.push(best);gain.push(more)}
  const out=[];
  for(let k=1;k<n-1;k++)if(rise[k]>=4.5&&rise[k]===Math.max(...rise.slice(Math.max(0,k-9),k+10))&&(!out.length||k/100-out.at(-1).t>.09))out.push({t:k/100+.01,rise:rise[k],db:dB(Math.max(...gain.slice(Math.max(0,k-3),k+4)))});
  return out;
}
// The few moments when much of the picture changes, each with its beginning and end.
export function bigChanges(energy,fps){
  const s=energy.map((_,i)=>Math.max(...energy.slice(Math.max(0,i-1),i+2))),line=Math.max(1.2,part(energy,.5)*3.5,part(energy,.99)*.3),out=[];
  for(let i=1;i<s.length;i++)if(s[i]>line){let j=i,top=i;while(j<s.length&&s[j]>line*.6){if(energy[j]>energy[top])top=j;j++}
    if(out.length&&i/fps-out.at(-1).end<.25)out.at(-1).end=j/fps;else out.push({start:i/fps,at:top/fps,end:j/fps});i=j}
  return out.filter(m=>m.end-m.start<1.6);
}
export function hearFilm(mix,duration,energy,fps){
  const bad=[],facts=[],say=(what,fix)=>bad.push({what,fix}),[l,r]=mix,hits=onsets(mix),length=l.length/SR;
  const steps=[];for(let t=0;t+.4<=length;t+=.1){let e=0,i=Math.round(t*SR),j=Math.round((t+.4)*SR);for(let k=i;k<j;k+=3)e+=l[k]**2+r[k]**2;steps.push(dB(e/((j-i)/3)/2))}
  const top=part(steps,.95),inner=steps.slice(5,-10),swing=part(inner,.9)-part(inner,.1);
  facts.push(`最响和最轻的段落差 ${swing.toFixed(0)} 分贝`,`听得出 ${hits.length} 下新的声音`);
  if(length>=8&&swing<5)say(`从头到尾几乎一样响，起伏只有 ${swing.toFixed(1)} 分贝，听不出哪里是重点`,"在最要紧的那一下之前先让音乐收一收，留半秒空，再把那一下给足");
  const moves=bigChanges(energy,fps),inside=moves.filter(m=>m.start>.4&&m.end<duration-.4),mute=inside.filter(m=>!hits.some(h=>h.t>m.start-.15&&h.t<m.end+.28));
  // Speech starts a new sound with every word, so nothing can be said about which one was meant for the picture.
  const dense=hits.length/length>1.8;if(dense)facts.push("声音很密，多半有人在说话，没有判断对点");
  else if(inside.length)facts.push(`画面有 ${inside.length} 次大变化，其中 ${inside.length-mute.length} 次有声音跟着`);
  if(!dense&&mute.length>=2&&mute.length>=inside.length/2)say(`画面 ${inside.length} 次大变化里，${mute.length} 次听不到任何新的声音，在 ${list(mute.map(m=>m.at))}`,"挑其中最要紧的一两次给一声，不用每次都给");
  // Only a change that is over in a moment has one frame the sound can be early or late for.
  const off=inside.filter(m=>m.end-m.start<.14).flatMap(m=>{const near=hits.map(h=>h.t-m.at).sort((a,b)=>Math.abs(a)-Math.abs(b))[0];return Math.abs(near)>.07&&Math.abs(near)<.28?[{t:m.at,near}]:[]});
  if(!dense&&off.length)say(`声音和画面可能没对上：${off.slice(0,6).map(o=>`${o.t.toFixed(2)} 秒${o.near>0?"晚":"早"} ${Math.round(Math.abs(o.near)*1000)} 毫秒`).join("，")}`,"把这一声挪到画面真正变化的那一帧，有意提前的铺垫不用动");
  let from=null;const gaps=[];steps.forEach((v,i)=>{if(v<Math.max(-55,top-45))from??=i;else{if(from!==null&&from>5&&i-from>=12)gaps.push([from/10,i/10+.3]);from=null}});
  if(gaps.length)say(`中间有 ${gaps.length} 段完全没声音，${gaps.slice(0,4).map(g=>g.map(t=>t.toFixed(1)).join("–")).join("、")} 秒`,"有意留白就不用管，不然垫一点环境声");
  if(length<duration-.6)say(`声音在 ${length.toFixed(1)} 秒就没了，画面到 ${duration.toFixed(1)} 秒`,"把声音补到片尾");
  else{let e=0;const n=Math.round(.06*SR);for(let k=l.length-n;k<l.length;k++)e+=l[k]**2+r[k]**2;if(dB(e/n/2)>top-18)say("结尾的声音像是被一刀切断","最后留 0.3 到 1 秒收尾，或让末音自然落完")}
  let peak=0,flat=0,streak=0;for(const x of mix)for(let k=0;k<x.length;k++){const v=Math.abs(x[k]);if(v>peak)peak=v;if(v>.995){if(++streak===4)flat++}else streak=0}
  facts.push(`最高峰 ${(20*Math.log10(peak+1e-9)).toFixed(1)} 分贝`);
  if(flat)say(`有 ${flat} 处顶到了头，听着会破`,"总音量往下调 2 到 3 分贝，再套一个限幅");
  let L=0,R=0;for(let k=0;k<l.length;k+=5){L+=l[k]**2;R+=r[k]**2}if(Math.abs(dB(L)-dB(R))>9)say(`声音几乎只在${L>R?"左":"右"}边`,"检查左右声道有没有漏掉一边");
  return {hits,moves:inside,mute:dense?[]:mute,bad,facts};
}

const plain=s=>s.replace(/\d/g,"0").replace(/[^\p{L}\p{N}]/gu,""),load=s=>{const wide=(s.match(/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/g)??[]).length,words=(s.match(/[A-Za-z]+|\d+/g)??[]).length;return wide+words*1.5};
// What a viewer has to read, how small it is on a phone, and how long it stays.
export async function readFilm(info,energy,image){
  if(process.platform==="win32")return {note:(await runVisionOcr([])).reason};
  const short=Math.min(info.width,info.height),scale=Math.min(1,1080/short),step=Math.max(.7,info.duration/36),tmp=mkdtempSync(join(tmpdir(),"oil-read-"));
  try{
    await run("ffmpeg",["-v","error","-ss",(step/2).toFixed(3),"-i",info.file,"-vf",`fps=${(1/step).toFixed(6)}:round=near,scale=iw*${scale}:-2`,"-q:v","2",join(tmp,"%03d.jpg")],big);
    const files=readdirSync(tmp).sort().map(f=>join(tmp,f)),read=await runVisionOcr(files);
    if(!read.supported)return {note:"这台电脑没有自带的认字工具，字的大小和停留时间没有检查。请把几张画面缩到手机大小自己看。"};
    const edge=short*scale,tiny=edge*26/1080,shots=files.map((file,i)=>({file,t:step*(i+.5),lines:(read.results.find(r=>r.file===file)?.boxes??[]).filter(b=>b.conf>=.5&&new Set(plain(b.text)).size>1)}));
    // One crowded moment says more than a tally: the same line is never read twice the same way.
    const worst=shots.map(s=>[s.lines.filter(b=>b.h<tiny).length,s]).sort((a,b)=>b[0]-a[0])[0],tinies=worst?.[1].lines.filter(b=>b.h<tiny)??[],lines=Math.max(0,...shots.map(s=>s.lines.length));
    // Screens end where the picture itself changes.
    const cuts=[0,...bigChanges(energy,info.fps).map(m=>m.at).filter(t=>t>.5&&t<info.duration-.5),info.duration],bad=[];
    const crowded=cuts.slice(1).map((end,i)=>({start:cuts[i],end,load:Math.round(Math.max(0,...shots.filter(s=>s.t>=cuts[i]&&s.t<end).map(s=>s.lines.reduce((n,b)=>n+load(b.text),0))))})).filter(s=>s.end-s.start>=2&&s.load>=24&&s.load/(s.end-s.start)>12);
    if(tinies.length>=2)bad.push({what:`最挤的一刻有 ${worst[1].lines.length} 行字，${tinies.length} 行在手机上看不清，例如 ${tinies.toSorted((a,b)=>b.text.length-a.text.length).slice(0,4).map(b=>`「${b.text.slice(0,16)}」`).join("")}`,fix:"要紧的放大到画面短边的 3% 以上，不要紧的删掉，纯点缀的可以不管"});
    if(crowded.length)bad.push({what:`字太多，来不及读：${crowded.slice(0,6).map(s=>`${s.start.toFixed(0)}–${s.end.toFixed(0)} 秒约 ${s.load} 个字`).join("，")}`,fix:"普通人边看画面边读，一秒大约七八个字。删掉重复画面的字，或多停一会儿"});
    // The sheet always comes: with nothing small, it shows the fullest moment at phone size.
    const show=tinies.length?worst[1]:shots.toSorted((a,b)=>b.lines.length-a.lines.length)[0];
    if(lines){
      const boxes=show.lines.filter(b=>b.h<tiny).map(b=>`drawbox=${Math.max(0,b.x-5|0)}:${Math.max(0,b.y-4|0)}:${b.w+10|0}:${b.h+8|0}:color=0xff3b30:t=3`).join(","),wide=info.width>=info.height,phone=wide?740:360;
      const tag=s=>`pad=iw:ih+34:0:34:color=0x15171a,drawtext=${FONT_OPT}text='${s}':expansion=none:fontsize=19:fontcolor=white:x=10:y=7`;
      await run("ffmpeg",["-y","-v","error","-i",show.file,"-filter_complex",`[0:v]split[a][b];[a]${boxes?boxes+",":""}scale=${wide?1280:720}:-2,${tag(`${show.t.toFixed(1)} 秒  ${tinies.length?"红框里的字太小":"字最多的一刻 没有太小的"}`)}[p];[b]scale=${phone}:-2,${tag("在手机上大约这么大")},pad=${wide?1280:720}:ih:0:0:color=0x15171a[q];[p][q]vstack[v]`,"-map","[v]","-frames:v","1","-q:v","3",image],big);
    }
    return {bad,lines,small:tinies.length,image:lines?image:null};
  }finally{rmSync(tmp,{recursive:true,force:true})}
}
