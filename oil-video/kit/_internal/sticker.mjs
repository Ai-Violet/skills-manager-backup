#!/usr/bin/env node
// 把抠好的透明图做成贴图。原图不动，换一种效果重跑一次就行。只用出片本来就要的 Chrome，不装别的。
import {readFileSync,writeFileSync} from "node:fs";
import {isMain} from "./is-main.mjs";
import {parseArgs} from "node:util";
import {launchMutedChrome} from "./chrome-muted.mjs";
import {boxBlur,cleanEdge} from "./pixels.mjs";

export const LOOKS={outline:"白边：一圈干净的白边，像模切贴纸，默认",torn:"撕纸：毛糙的纸边，露一点纸芯",mono:"单色印刷：压成一种墨色的网点，印在白纸上",lift:"浮起：不加边，只有一层很轻的影子"};
const usage=`sticker 抠好的.png --look outline|torn|mono|lift --out 贴图.png
${Object.entries(LOOKS).map(([k,v])=>"  "+k.padEnd(8)+v).join("\n")}
可加：--ink "#1f4fd8" 单色印刷的墨色；--edge 1.6 边有多宽，占长边百分之几；--shadow 让有边的也浮起来；--seed 3 换一种撕法`;

// 在页面里跑：输入透明图，输出做好的图
export async function work(url,o,cleanEdge,boxBlur){
  const im=new Image();im.src=url;await im.decode();const k=Math.min(1,1600/Math.max(im.naturalWidth,im.naturalHeight)),w0=Math.round(im.naturalWidth*k),h0=Math.round(im.naturalHeight*k),L=Math.max(w0,h0);
  const edge=o.look==="lift"?0:(o.edge??(o.look==="torn"?3.1:1.7))/100*L,cast=o.shadow||o.look==="lift"?.035*L:0,pad=Math.ceil(edge*1.7+cast*3.4+L*.022+6),W=w0+pad*2,H=h0+pad*2,n=W*H,mk=()=>{const c=document.createElement("canvas");c.width=W;c.height=H;return c},c=mk(),x=c.getContext("2d",{willReadFrequently:true});
  x.imageSmoothingQuality="high";x.drawImage(im,pad,pad,w0,h0);const D=x.getImageData(0,0,W,H),p=D.data,A=new Float32Array(n);for(let i=0;i<n;i++)A[i]=p[i*4+3]/255;
  // 抠图偶尔带出一两粒碎块，贴上白边会很显眼。比最大那块小太多的都去掉
  {const lab=new Int32Array(n),size=[0];for(let s=0;s<n;s++){if(lab[s]||A[s]<=.12)continue;const id=size.length,q=[s];let m=0;lab[s]=id;while(q.length){const i=q.pop(),X=i%W;m++;if(X&&!lab[i-1]&&A[i-1]>.12){lab[i-1]=id;q.push(i-1)}if(X<W-1&&!lab[i+1]&&A[i+1]>.12){lab[i+1]=id;q.push(i+1)}if(i>=W&&!lab[i-W]&&A[i-W]>.12){lab[i-W]=id;q.push(i-W)}if(i<n-W&&!lab[i+W]&&A[i+W]>.12){lab[i+W]=id;q.push(i+W)}}size.push(m)}const top=Math.max(...size);for(let i=0;i<n;i++)if(A[i]&&(!lab[i]?A[i]<=.02:size[lab[i]]<top*.012)){A[i]=0;p[i*4+3]=0}}
  // 平方距离，一行一列各扫一遍，精确
  const far=1e12,line=(f,N,get,set)=>{const v=new Int32Array(N),z=new Float64Array(N+1),d=new Float64Array(N);for(let q=0;q<N;q++)f[q]=get(q);let j=0;v[0]=0;z[0]=-far;z[1]=far;for(let q=1;q<N;q++){let s;do{const r=v[j];s=((f[q]+q*q)-(f[r]+r*r))/(2*q-2*r)}while(s<=z[j]&&--j>-1);j++;v[j]=q;z[j]=s;z[j+1]=far}j=0;for(let q=0;q<N;q++){while(z[j+1]<q)j++;d[q]=(q-v[j])**2+f[v[j]]}for(let q=0;q<N;q++)set(q,d[q])};
  const dist=on=>{const g=new Float64Array(n);for(let i=0;i<n;i++)g[i]=on(i)?0:far;const f=new Float64Array(Math.max(W,H));for(let X=0;X<W;X++)line(f,H,q=>g[q*W+X],(q,v)=>g[q*W+X]=v);for(let Y=0;Y<H;Y++)line(f,W,q=>g[Y*W+q],(q,v)=>g[Y*W+q]=v);const r=new Float32Array(n);for(let i=0;i<n;i++)r[i]=Math.sqrt(g[i]);return r};
  const box=(a,r)=>boxBlur(a,W,H,r);
  cleanEdge(p,A,W,H,boxBlur);
  let seed=(o.seed??1)*7919%2147483647;const rnd=()=>(seed=(seed*16807)%2147483647)/2147483647,grid=s=>{const gw=Math.ceil(W/s)+3,gh=Math.ceil(H/s)+3,v=Float32Array.from({length:gw*gh},()=>rnd()*2-1);return (X,Y)=>{const a=X/s,b=Y/s,i=a|0,j=b|0,u=a-i,q=b-j,U=u*u*(3-2*u),Q=q*q*(3-2*q),t=j*gw+i;return (v[t]*(1-U)+v[t+1]*U)*(1-Q)+(v[t+gw]*(1-U)+v[t+gw+1]*U)*Q}};
  const cl=v=>v<0?0:v>1?1:v,out=mk(),g=out.getContext("2d"),lay=(f)=>{const t=mk(),q=t.getContext("2d"),d=q.createImageData(W,H);f(d.data);q.putImageData(d,0,0);return t};
  let paper=null;
  if(edge){
    const raw=dist(i=>A[i]>.5),torn=o.look==="torn",d=box(raw,torn?edge*.34:edge*.16),big=grid(L*.045),mid=grid(L*.013),fine=grid(L*.0038),dust=grid(1.7);
    paper=lay(q=>{for(let Y=0;Y<H;Y++)for(let X=0;X<W;X++){const i=Y*W+X;let e=edge-d[i];if(torn){const m=big(X,Y)*.30+mid(X,Y)*.17;e+=edge*(m+fine(X,Y)*.055)}const a=cl(e/1.3+.5);if(!a)continue;let v=255,b=255,r=255;
      if(torn){const inner=e-edge*(.20+.15*mid(X+99,Y)),core=cl(inner/(edge*.07)+.5),gr=dust(X,Y)*2+fine(X,Y)*1.6,up=cl((d[i+W*2<n?i+W*2:i]-d[i])*.5+.5);r=(226-up*14)*(1-core)+253*core+gr;v=(225-up*14)*(1-core)+252*core+gr;b=(221-up*13)*(1-core)+249*core+gr}
      else{const rim=cl(1.25-e/Math.max(1.5,L*.0032));r=255-rim*58;v=255-rim*53;b=255-rim*46}
      const j=i*4;q[j]=r;q[j+1]=v;q[j+2]=b;q[j+3]=a*255}});
  }
  if(o.look==="mono"){
    // 压成一种墨：先拉开明暗，再落成斜 45 度的网点；最暗处实铺，轮廓才立得住
    const m=/^#?([\da-f]{6})$/i.exec(o.ink??"#1f3fd0");if(!m)return {fail:"--ink 写成 #rrggbb"};const ink=[0,2,4].map(i=>parseInt(m[1].slice(i,i+2),16)),lum=new Float32Array(n),list=[];for(let i=0;i<n;i++){lum[i]=(.3*p[i*4]+.59*p[i*4+1]+.11*p[i*4+2])/255;if(A[i]>.6&&i%7===0)list.push(lum[i])}list.sort((a,b)=>a-b);const lo=list[Math.floor(list.length*.03)]??0,hi=Math.max(lo+.1,list[Math.floor(list.length*.95)]??1),soft=box(lum,L*.012),cell=Math.max(5,L/170),S=Math.SQRT1_2;
    for(let Y=0;Y<H;Y++)for(let X=0;X<W;X++){const i=Y*W+X;if(!A[i])continue;let v=cl((lum[i]+(lum[i]-soft[i])*.9-lo)/(hi-lo));v=v**.9;const u=(X+Y)*S/cell,t=(X-Y)*S/cell,s=(Math.cos(u*6.2832)+Math.cos(t*6.2832))*.25+.5,on=cl((1-v*1.06-s*.94+.02)*cell*.55+.5),q=v<.13?1:on;for(let z=0;z<3;z++)p[i*4+z]=255*(1-q)+ink[z]*q}
  }
  if(edge){x.putImageData(D,0,0);// 纸有厚度：紧贴边一道细的、往下一点点一道软的。白底上靠它看得出是贴上去的，不是飘着
    for(const [a,blur,y] of [...(cast?[[.30,cast*1.3,cast*.42]]:[]),[.20,L*.012,L*.0045],[.30,L*.003,L*.0016]]){g.save();g.shadowColor=`rgba(30,34,44,${a})`;g.shadowBlur=blur;g.shadowOffsetY=y;g.drawImage(paper,0,0);g.restore()}g.drawImage(c,0,0)}
  else{x.putImageData(D,0,0);g.save();g.shadowColor="rgba(20,24,34,.34)";g.shadowBlur=cast*1.5;g.shadowOffsetY=cast*.55;g.drawImage(c,0,0);g.restore();g.drawImage(c,0,0)}
  // 裁到刚好装得下
  const e=g.getImageData(0,0,W,H).data;let x0=W,y0=H,x1=0,y1=0;for(let Y=0;Y<H;Y++)for(let X=0;X<W;X++)if(e[(Y*W+X)*4+3]>0){if(X<x0)x0=X;if(X>x1)x1=X;if(Y<y0)y0=Y;if(Y>y1)y1=Y}if(x1<x0)return {fail:"这张图是空的，先抠出主体"};
  const r=document.createElement("canvas");r.width=x1-x0+1;r.height=y1-y0+1;r.getContext("2d").drawImage(out,-x0,-y0);return {png:r.toDataURL("image/png"),w:r.width,h:r.height};
}
export async function makeSticker(src,look,opts={}){
  if(!LOOKS[look])throw Error("没有这种效果 "+look+"，有 "+Object.keys(LOOKS).join("、"));
  const url="data:image/png;base64,"+readFileSync(src).toString("base64"),b=await launchMutedChrome([]);
  try{await b.evaluate('window.photo="";0');for(let i=0;i<url.length;i+=4e6)await b.evaluate(`window.photo+=${JSON.stringify(url.slice(i,i+4e6))};0`);const r=await b.evaluate(`(${work})(window.photo,${JSON.stringify({look,...opts})},${cleanEdge},${boxBlur})`);if(r.fail)throw Error(r.fail);return {bytes:Buffer.from(r.png.split(",")[1],"base64"),width:r.w,height:r.h}}finally{await b.close()}
}
if(isMain(import.meta)){
  try{
    const {values:v,positionals:[src]}=parseArgs({allowPositionals:true,options:{look:{type:"string",default:"outline"},out:{type:"string"},ink:{type:"string"},edge:{type:"string"},seed:{type:"string"},shadow:{type:"boolean"},help:{type:"boolean",short:"h"}}});
    if(v.help||!src||!v.out)console.log(usage);
    else{const r=await makeSticker(src,v.look,{ink:v.ink,edge:v.edge&&Number(v.edge),seed:v.seed&&Number(v.seed),shadow:v.shadow});writeFileSync(v.out,r.bytes);console.log(JSON.stringify({ok:true,out:v.out,look:v.look,width:r.width,height:r.height}))}
  }catch(e){console.log(JSON.stringify({ok:false,error:e.message}));process.exitCode=1}
}
