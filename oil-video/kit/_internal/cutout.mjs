#!/usr/bin/env node
// 把照片、视频里的一样东西抠成透明底。自动认主体，macOS 用系统自带的，别的系统和 --fine 用 BEN2 模型，第一次会下载。
import {mkdtempSync,readFileSync,readdirSync,rmSync,statSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {basename,join} from "node:path";
import {parseArgs} from "node:util";
import {execFileSync} from "./run.cjs";
import {runVisionSubject} from "./vision-helpers.mjs";
import {launchMutedChrome} from "./chrome-muted.mjs";
import {fineMask} from "./matting.mjs";
import {boxBlur,cleanEdge} from "./pixels.mjs";

const usage=`cutout 照片 --out 贴纸.png                           自动认出主体抠下来
cutout 照片 --out 贴纸.png --fine                    边上留着旧背景、缺了一块、头发糊成一片时，换精细的重抠
cutout 视频 --out 片段.webm [--from 2 --to 6]        逐帧抠成透明底视频，要 macOS 14 以上，最长 20 秒
精细的一张几秒，没有显卡约半分钟。第一次要下载约 250 MB 的模型，只下一次。macOS 14 以上默认用系统自带的，别的系统默认就是精细的
认错了东西：--pick 62,40 点名要哪一样，写它中心的百分比；--pick all 照片里认出的全要
自动不行时：
cutout 照片 --grid 格子图.jpg                        印出带百分格的照片，看着它报轮廓点
cutout 照片 --out 贴纸.png --points "14,60 25,48 …"  沿轮廓点二三十个点，百分比，大概准就行，线会自己往边上靠
cutout 照片 --out 贴纸.png --oval 62,62,26,35        圆的东西：圆心和两个半径
cutout 照片 --out 贴纸.png --plain                   底色干净的产品图，不用点
可加：--rim 1.4 白边宽度，占长边百分之几，不写就没有白边；--hole "x,y …" 再挖掉一块；--snap 2 最多往边上靠多远；--loose 不贴边，照点直剪，像剪刀剪下来的一块`;
const fail=(code,error)=>{console.log(JSON.stringify({ok:false,code,error}));process.exit(1)};
const ring=s=>{const p=s.trim().split(/\s+/).map(q=>q.split(",").map(Number));if(p.length<3||p.some(q=>q.length!==2||q.some(v=>!(v>=0&&v<=100))))fail("arguments","点要写成 x,y，用空格隔开，至少三个，都是 0 到 100 的百分比");return p};
async function work(url,o,cleanEdge,boxBlur){
  const im=new Image();im.src=url;await im.decode();const W=im.naturalWidth,H=im.naturalHeight,mk=(w,h)=>{const c=document.createElement("canvas");c.width=w;c.height=h;return c};
  if(o.grid){const k=Math.min(1,1200/Math.max(W,H)),w=Math.round(W*k),h=Math.round(H*k),c=mk(w,h),x=c.getContext("2d");x.drawImage(im,0,0,w,h);x.font="600 16px sans-serif";for(let i=0;i<100;i+=5){x.strokeStyle=i%10?"rgba(255,40,40,.28)":"rgba(255,40,40,.85)";x.beginPath();x.moveTo(w*i/100,0);x.lineTo(w*i/100,h);x.moveTo(0,h*i/100);x.lineTo(w,h*i/100);x.stroke();if(i%10===0){x.lineWidth=4;x.strokeStyle="#000";x.fillStyle="#ff0";for(const [a,b] of [[w*i/100+3,16],[3,h*i/100+16]]){x.strokeText(i,a,b);x.fillText(i,a,b)}x.lineWidth=1}}return c.toDataURL("image/jpeg",.9)}
  const k=Math.min(1,640/Math.max(W,H)),w=Math.round(W*k),h=Math.round(H*k),n=w*h,sc=mk(w,h),sx=sc.getContext("2d",{willReadFrequently:true});sx.imageSmoothingQuality="high";sx.drawImage(im,0,0,w,h);const px=sx.getImageData(0,0,w,h).data;
  // 离边多远：两遍倒角距离，够用
  const dist=m=>{const d=new Float32Array(n);for(let i=0;i<n;i++)d[i]=m[i]?0:1e6;const f=(i,j,c)=>{if(d[j]+c<d[i])d[i]=d[j]+c};for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=y*w+x;if(x)f(i,i-1,1);if(y){f(i,i-w,1);if(x)f(i,i-w-1,1.414);if(x<w-1)f(i,i-w+1,1.414)}}for(let y=h-1;y>=0;y--)for(let x=w-1;x>=0;x--){const i=y*w+x;if(x<w-1)f(i,i+1,1);if(y<h-1){f(i,i+w,1);if(x<w-1)f(i,i+w+1,1.414);if(x)f(i,i+w-1,1.414)}}return d};
  const sign=m=>{const a=dist(m),b=dist(m.map(v=>v?0:1));return a.map((v,i)=>m[i]?b[i]:-v)};
  const blur=(a,r)=>{r=Math.max(1,Math.round(r));let s=a;for(const [L,M,p,q] of [[h,w,w,1],[w,h,1,w]]){const o=new Float32Array(n);for(let l=0;l<L;l++){let c=0,t=0;for(let i=-r;i<M;i++){if(i+r<M){t+=s[l*p+(i+r)*q];c++}if(i-r-1>=0){t-=s[l*p+(i-r-1)*q];c--}if(i>=0)o[l*p+i*q]=t/c}}s=o}return s};
  // 只留大块，补上里面的洞
  const clean=m=>{const lab=new Int32Array(n),fill=(v,keep)=>{lab.fill(0);let id=0;const sz=[0],edge=[0];for(let s=0;s<n;s++){if(lab[s]||m[s]!==v)continue;id++;let c=0,e=0;const q=[s];lab[s]=id;while(q.length){const i=q.pop(),x=i%w,y=i/w|0;c++;if(!x||!y||x===w-1||y===h-1)e=1;for(const [j,ok] of [[i-1,x>0],[i+1,x<w-1],[i-w,y>0],[i+w,y<h-1]])if(ok&&!lab[j]&&m[j]===v){lab[j]=id;q.push(j)}}sz.push(c);edge.push(e)}const big=Math.max(...sz);for(let i=0;i<n;i++)if(lab[i]&&!keep(sz[lab[i]],edge[lab[i]],big))m[i]=1-v};fill(1,(s,e,b)=>s>b*.12);fill(0,(s,e)=>e||s>n*.004);return m};
  let m=new Uint8Array(n),fine=null;
  if(o.mask){ // 认好的蒙版：边直接用它的，发丝才留得住
    const g=new Image();g.src=o.mask;await g.decode();const c=mk(w,h),x=c.getContext("2d",{willReadFrequently:true});x.imageSmoothingQuality="high";x.drawImage(g,0,0,w,h);const d=x.getImageData(0,0,w,h).data;for(let i=0;i<n;i++)m[i]=d[i*4]>127?1:0;fine=g
  }else if(o.plain){ // 底色干净：从四边往里漫
    const q=[],seen=new Uint8Array(n),col=i=>[px[i*4],px[i*4+1],px[i*4+2]];const rim=[];for(let x=0;x<w;x++)rim.push(x,(h-1)*w+x);for(let y=0;y<h;y++)rim.push(y*w,y*w+w-1);const med=[0,1,2].map(c=>rim.map(i=>px[i*4+c]).sort((a,b)=>a-b)[rim.length>>1]),far=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]),bad=rim.filter(i=>far(col(i),med)>40).length/rim.length;if(bad>.25)return {fail:`四边颜色不一样（${Math.round(bad*100)}% 对不上），不算干净底，请改用 --points`};
    for(const i of rim)if(!seen[i]&&far(col(i),med)<=40){seen[i]=1;q.push(i)}while(q.length){const i=q.pop(),x=i%w;for(const [j,ok] of [[i-1,x>0],[i+1,x<w-1],[i-w,i>=w],[i+w,i<n-w]])if(ok&&!seen[j]&&far(col(j),med)<46&&far(col(j),col(i))<14){seen[j]=1;q.push(j)}}for(let i=0;i<n;i++)m[i]=seen[i]?0:1;clean(m)
  }else{
    const c=mk(w,h),x=c.getContext("2d",{willReadFrequently:true});let L=o.points.map(([a,b])=>[a*w/100,b*h/100]);
    if(!o.loose){
      // 先把点连成顺的线，每 2 像素一点。急转弯的地方（耳朵尖）留着尖
      const C=[],N=L.length;for(let i=0;i<N;i++){const a=L[(i+N-1)%N],b=L[i],d=L[(i+1)%N],e=L[(i+2)%N],l=Math.hypot(d[0]-b[0],d[1]-b[1]),tan=(p,q,r)=>{const u=[q[0]-p[0],q[1]-p[1]],v=[r[0]-q[0],r[1]-q[1]],U=Math.hypot(...u)||1,V=Math.hypot(...v)||1,cos=(u[0]*v[0]+u[1]*v[1])/U/V,k=Math.max(0,Math.min(1,(cos+.1)/.6));const g=[u[0]/U+v[0]/V,u[1]/U+v[1]/V],G=Math.hypot(...g)||1;return [g[0]/G*k,g[1]/G*k]},ta=tan(a,b,d),tb=tan(b,d,e),S=Math.max(1,Math.round(l/2));
        for(let s=0;s<S;s++){const f=s/S,f2=f*f,f3=f2*f;C.push([0,1].map(z=>(2*f3-3*f2+1)*b[z]+(f3-2*f2+f)*l*ta[z]+(3*f2-2*f3)*d[z]+(f3-f2)*l*tb[z]))}}
      // 再让整条线在很窄的范围里往颜色变化最大的地方靠，相邻两点挪得差不多，不会撕开
      const ch=[0,1,2].map(z=>{const a=new Float32Array(n);for(let i=0;i<n;i++)a[i]=px[i*4+z];return blur(blur(a,1),1)}),g=(a,X,Y)=>{X=Math.max(0,Math.min(w-1.01,X));Y=Math.max(0,Math.min(h-1.01,Y));const i=X|0,j=Y|0,u=X-i,v=Y-j,t=j*w+i;return (a[t]*(1-u)+a[t+1]*u)*(1-v)+(a[t+w]*(1-u)+a[t+w+1]*u)*v};
      const R=Math.max(4,Math.round(Math.max(w,h)*o.snap/100)),K=2*R+1,M=C.length,nor=C.map((p,i)=>{const a=C[(i+M-3)%M],b=C[(i+3)%M],l=Math.hypot(b[0]-a[0],b[1]-a[1])||1;return [(b[1]-a[1])/l,-(b[0]-a[0])/l]}),edge=C.map((p,i)=>{const v=[];for(let k=-R;k<=R;k++){const X=p[0]+nor[i][0]*k,Y=p[1]+nor[i][1]*k;v.push(Math.hypot(...ch.map(a=>g(a,X+nor[i][0]*2,Y+nor[i][1]*2)-g(a,X-nor[i][0]*2,Y-nor[i][1]*2))))}const top=Math.max(24,...v);return v.map((q,k)=>1-q/top+.55*((k-R)/R)**2)});
      let cost=new Float32Array(K),back=[];for(let s=0;s<M*2;s++){const e=edge[s%M],nx=new Float32Array(K),bk=new Int16Array(K);for(let k=0;k<K;k++){let b=1e9,w_=0;for(let d=-1;d<=1;d++){const q=k+d;if(q<0||q>=K)continue;const v=cost[q]+(d?.22:0);if(v<b){b=v;w_=q}}nx[k]=b+e[k];bk[k]=w_}cost=nx;back.push(bk)}
      let k=cost.indexOf(Math.min(...cost));const off=new Array(M);for(let s=M*2-1;s>=0;s--){if(s<M+(M>>1)&&s>=(M>>1))off[s%M]=k-R;k=back[s][k]}
      L=C.map((p,i)=>{const near=p[0]<3||p[1]<3||p[0]>w-4||p[1]>h-4,a=(off[(i+M-2)%M]+off[(i+M-1)%M]*2+off[i]*3+off[(i+1)%M]*2+off[(i+2)%M])/9;return near?p:[p[0]+nor[i][0]*a,p[1]+nor[i][1]*a]})
    }
    x.beginPath();L.forEach((p,i)=>i?x.lineTo(...p):x.moveTo(...p));x.fill();const d=x.getImageData(0,0,w,h).data;for(let i=0;i<n;i++)m[i]=d[i*4+3]>127?1:0
  }
  if(o.hole){const c=mk(w,h),x=c.getContext("2d");x.beginPath();o.hole.forEach(([a,b],i)=>x[i?"lineTo":"moveTo"](a*w/100,b*h/100));x.fill();const d=x.getImageData(0,0,w,h).data;for(let i=0;i<n;i++)if(d[i*4+3]>127)m[i]=0}
  // 放大回原尺寸，边磨顺，再加白边和一圈浅线
  const soft=o.loose?1:2,sg=sign(m),S=blur(blur(sg,soft),soft),Z=Math.min(1,1600/Math.max(W,H)),OW=Math.round(W*Z),OH=Math.round(H*Z),up=OW/w,rim=o.rim/100*Math.max(OW,OH),pad=Math.ceil(rim+4),cw=OW+pad*2,ch=OH+pad*2,c=mk(cw,ch),x=c.getContext("2d");x.imageSmoothingQuality="high";x.drawImage(im,pad,pad,OW,OH);const D=x.getImageData(0,0,cw,ch),q=D.data,cl=v=>Math.max(0,Math.min(1,v));
  let F=null;if(fine){const f=mk(cw,ch),y=f.getContext("2d");y.fillRect(0,0,cw,ch);y.imageSmoothingQuality="high";y.drawImage(fine,pad,pad,OW,OH);F=y.getImageData(0,0,cw,ch).data}
  if(F){const A=new Float32Array(cw*ch);for(let i=0;i<A.length;i++)A[i]=cl((F[i*4]/255-.12)/.8);cleanEdge(q,A,cw,ch,boxBlur)}
  // 图外面也要有白边：把距离往外接着算
  const at=(X,Y)=>{const a=(X-pad+.5)/up-.5,b=(Y-pad+.5)/up-.5,A=Math.max(0,Math.min(w-1.001,a)),B=Math.max(0,Math.min(h-1.001,b)),i=A|0,j=B|0,u=A-i,v=B-j,t=j*w+i,s=(S[t]*(1-u)+S[t+1]*u)*(1-v)+(S[t+w]*(1-u)+S[t+w+1]*u)*v,o=Math.hypot(a-A,b-B);return o>.6?(s>0?-o:-Math.hypot(o,s)):s};
  let x0=cw,y0=ch,x1=0,y1=0;for(let Y=0;Y<ch;Y++)for(let X=0;X<cw;X++){const s=at(X,Y)*up,i=(Y*cw+X)*4,f=F&&cl((F[i]/255-.12)/.8),a=F?(o.hole?Math.min(f,cl(s+2)):f):cl(s-.2),b=rim?cl(s+rim):0,e=rim?cl(s+rim+2):a;const mixc=(p,f)=>rim?(p*a+(1-a)*(255*b+f*(1-b))):p;q[i]=mixc(q[i],196);q[i+1]=mixc(q[i+1],205);q[i+2]=mixc(q[i+2],214);q[i+3]=255*Math.max(a,e);if(q[i+3]>4){x0=Math.min(x0,X);x1=Math.max(x1,X);y0=Math.min(y0,Y);y1=Math.max(y1,Y)}}
  x.putImageData(D,0,0);const r=mk(x1-x0+1,y1-y0+1);r.getContext("2d").drawImage(c,-x0,-y0);let area=0,near=0;for(let i=0;i<n;i++)area+=m[i];
  const lost=[["上",i=>i],["下",i=>(h-1)*w+i],["左",i=>i*w],["右",i=>i*w+w-1]].filter(([k,f])=>{const N="上下".includes(k)?w:h;let c=0;for(let i=0;i<N;i++)c+=m[f(i)];return c>N*.04}).map(x=>x[0]);
  // 原图和抠好的并排，浅底深底各一份，边上有没有残留、缺没缺一块，看这一张就够
  const vh=560,k1=Math.min(560/W,vh/H),k2=Math.min(560/r.width,vh/r.height),v=mk(1800,600),z=v.getContext("2d");z.imageSmoothingQuality="high";["#fff","#d9dce2","#16181d"].forEach((c,i)=>{z.fillStyle=c;z.fillRect(i*600,0,600,600)});z.drawImage(im,300-W*k1/2,300-H*k1/2,W*k1,H*k1);for(const X of [900,1500])z.drawImage(r,X-r.width*k2/2,300-r.height*k2/2,r.width*k2,r.height*k2);
  return {png:r.toDataURL("image/png"),look:v.toDataURL("image/jpeg",.88),area:area/n,size:[r.width,r.height],lost};
}

let v,src;
try{const a=parseArgs({allowPositionals:true,options:{help:{type:"boolean",short:"h"},plain:{type:"boolean"},fine:{type:"boolean"},loose:{type:"boolean"},...Object.fromEntries(["grid","out","points","oval","hole","rim","snap","pick","from","to"].map(k=>[k,{type:"string"}]))}});v=a.values;src=a.positionals[0]}catch(e){fail("arguments",e.message)}
if(v.help||!src){console.log(usage);process.exit(0)}
if(!v.grid&&!v.out)fail("arguments","写 --grid 格子图.jpg 或 --out 贴纸.png");
const film=/\.(mp4|mov|m4v|webm|mkv)$/i.test(src),auto=!v.grid&&!v.points&&!v.oval&&!v.plain;
if([v.points,v.oval,v.plain].filter(Boolean).length>1)fail("arguments","--points、--oval、--plain 最多选一个，都不写就自动认");
if(v.fine&&(!auto||film))fail("arguments",film?"--fine 只用在照片，视频用系统自带的抠":"--fine 是自动抠的，不和 --points、--oval、--plain、--grid 一起写");
if(v.pick&&!(auto&&(/^\d+(\.\d+)?,\d+(\.\d+)?$/.test(v.pick)||v.pick==="all"&&!film)))fail("arguments","--pick 写中心的百分比 x,y，照片还能写 all，只在自动认的时候用");
const num=(k,d,max)=>{const n=Number(v[k]??d);if(!(n>=0&&n<=max))fail("arguments",`--${k} 是 0 到 ${max} 的数`);return n},oval=v.oval?.split(",").map(Number);
if(oval&&(oval.length!==4||oval.some(n=>!(n>=0&&n<=100))))fail("arguments","--oval 写四个百分比：圆心 x,y 和两个半径");
const o={grid:!!v.grid,plain:!!v.plain,loose:!!v.loose||!!oval,rim:num("rim",0,10),snap:num("snap",2,10),hole:v.hole&&ring(v.hole),points:oval?Array.from({length:60},(_,i)=>[oval[0]+oval[2]*Math.cos(i*Math.PI/30),oval[1]+oval[3]*Math.sin(i*Math.PI/30)]):v.points&&ring(v.points)};
try{statSync(src)}catch{fail("missing-input","找不到"+(film?"视频 ":"照片 ")+src)}
const edge=l=>l?.length?{cutOff:`原片在${l.join("、")}边就没拍全，那一侧是平的：贴着画面边或别的东西后面放，或者换一张`}:{};
const other="改用 --points、--oval 或 --plain，或者换一张主体清楚的",temp=auto||film?mkdtempSync(join(tmpdir(),"oil-cut-")):null;if(temp)process.on("exit",()=>rmSync(temp,{recursive:true,force:true}));
const seen=r=>{if(r.unsupported)fail("no-subject-tool",`这台机器不能抠视频（${r.unsupported}），换一段本来就是透明底的，或者用照片`);if(r.error)fail("cannot-cut",r.error);return r};
if(film){
  if(!auto||v.grid||!/\.webm$/i.test(v.out))fail("arguments","视频只能自动认，输出写 --out 片段.webm");
  const from=num("from",0,1e5),to=v.to===undefined?undefined:num("to",0,1e5);
  const info=JSON.parse(execFileSync("ffprobe",["-v","error","-select_streams","v:0","-show_entries","stream=avg_frame_rate:format=duration","-of","json",src],{encoding:"utf8"})),[a,b]=info.streams[0].avg_frame_rate.split("/").map(Number),fps=Math.min(30,Math.round(a/(b||1))||30),end=Math.min(to??1e9,+info.format.duration),long=end-from;
  if(!(long>0))fail("arguments","--from 要早于 --to，也要在片子里面");if(long>20)fail("arguments",`这一段有 ${long.toFixed(1)} 秒，用 --from 和 --to 截到 20 秒以内`);
  execFileSync("ffmpeg",["-v","error","-ss",String(from),"-t",String(long),"-i",src,"-vf",`fps=${fps},scale='min(1280,iw)':'min(1280,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2`,"-q:v","2",join(temp,"in-%05d.jpg")]);
  const r=seen(await runVisionSubject("frames",temp,"-",v.pick??"-"));if(!r.box?.length||r.missed>r.frames*.1)fail("cannot-cut",`${r.frames} 帧里有 ${r.missed} 帧认不出主体，换一段主体清楚、没被挡住的`);
  const [x,y,w,h]=r.box.map((q,i)=>i<2?Math.floor(q/2)*2:Math.ceil(q/2)*2),cut=`crop='min(${w+4},iw-${x})':'min(${h+4},ih-${y})':${x}:${y}`;
  // 抠下来那块在原画面里的位置，按比例。要让它从原来的地方走出来就用得上
  const [fw,fh]=execFileSync("ffprobe",["-v","error","-show_entries","stream=width,height","-of","csv=p=0",join(temp,"in-00001.jpg")],{encoding:"utf8"}).trim().split(",").map(Number),box=[x/fw,y/fh,Math.min(w+4,fw-x)/fw,Math.min(h+4,fh-y)/fh].map(v=>+v.toFixed(4));
  // 每 10 帧一个关键帧，拖到哪一刻都准
  execFileSync("ffmpeg",["-v","error","-y","-framerate",String(fps),"-i",join(temp,"rgb-%05d.jpg"),"-framerate",String(fps),"-i",join(temp,"mask-%05d.png"),"-filter_complex",`[0]${cut},format=yuv420p[a];[1]${cut},format=gray[b];[a][b]alphamerge,format=yuva420p`,"-c:v","libvpx-vp9","-crf","26","-b:v","0","-g","10","-auto-alt-ref","0","-row-mt","1","-cpu-used","3","-an",v.out]);
  console.log(JSON.stringify({ok:true,out:v.out,seconds:+(r.frames/fps).toFixed(2),fps,width:w,height:h,box,missed:r.missed,...edge(r.lost),bytes:statSync(v.out).size,next:"放进页面抽几帧看边，页面里用 OilKit.media.syncVideo 跟时间"}));process.exit(0)
}
let bytes;try{bytes=readFileSync(src)}catch{fail("missing-input","找不到照片 "+src)}
const type=bytes[0]===0x89?"image/png":bytes.subarray(8,12).toString()==="WEBP"?"image/webp":"image/jpeg";
let by=null;
if(auto){
  if(!v.fine){const m=join(temp,"mask.png"),r=await runVisionSubject("still",src,m,v.pick??"-");if(r.error)fail("cannot-cut",r.error);if(!r.none&&!r.unsupported){o.mask="data:image/png;base64,"+readFileSync(m).toString("base64");o.things=r.things;by="系统自带"}}
  if(!o.mask){
    let r;try{r=await fineMask(bytes,type,{pick:v.pick&&v.pick!=="all"?v.pick.split(",").map(Number):null})}catch(e){fail("no-subject-tool","精细抠图没跑起来："+e.message+"。也可以"+other)}
    if(r.missed)fail("cannot-cut","--pick 点的地方没有东西，核对一下位置");if(r.none)fail("cannot-cut","认不出主体，"+other);
    o.mask=r.mask;by="精细（"+r.by+"，"+r.seconds+" 秒）";
  }
}
const url=`data:${type};base64,${bytes.toString("base64")}`,b=await launchMutedChrome([]);let r;
try{await b.evaluate('window.photo="";0');for(let i=0;i<url.length;i+=4e6)await b.evaluate(`window.photo+=${JSON.stringify(url.slice(i,i+4e6))};0`);r=await b.evaluate(`(${work})(window.photo,${JSON.stringify(o)},${cleanEdge},${boxBlur})`)}catch(e){r={fail:"读不出这张照片："+e.message}}finally{await b.close()}
const save=(f,d)=>writeFileSync(f,Buffer.from(d.split(",")[1],"base64"));
if(r.fail)fail("cannot-cut",r.fail);
if(o.grid){save(v.grid,r);console.log(JSON.stringify({ok:true,out:v.grid,next:"看着格子沿轮廓报二三十个点，写进 --points"}))}
else{
  save(v.out,r.png);
  // 对照图看完就没用了，隔天的顺手清掉
  for(const f of readdirSync(tmpdir()))if(/^oil-cut-.*\.jpg$/.test(f))try{const old=join(tmpdir(),f);if(Date.now()-statSync(old).mtimeMs>864e5)rmSync(old)}catch{}
  const look=join(tmpdir(),"oil-cut-"+basename(v.out).replace(/\.\w+$/,"")+"-"+process.pid+".jpg");save(look,r.look);
  console.log(JSON.stringify({ok:true,out:v.out,width:r.size[0],height:r.size[1],share:+r.area.toFixed(3),...(by?{by}:{}),look,...edge(r.lost),...(o.things?.length>1?{things:o.things}:{}),next:!auto?"打开 look 看一眼，边没贴好就补几个点再抠":"打开 look 看一眼。"+(by==="系统自带"?"边上留着旧背景、缺了一块、头发糊成一片，就加 --fine 重抠；":"")+"要的不是这一样，用 --pick 点名；还不行改用 --points"}))
}
