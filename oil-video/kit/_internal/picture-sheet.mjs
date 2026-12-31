// 一堆图拼成一张带编号的图，看着挑。pics 是 data 地址，没有的留空；names 写在编号后面
import {writeFileSync} from "node:fs";
import {launchMutedChrome} from "./chrome-muted.mjs";
export async function pictureSheet(pics,out,names=[]){
  const b=await launchMutedChrome([]);
  try{
    const w=330,h=270;await b.evaluate(`window.c=document.createElement("canvas");window.x=c.getContext("2d");c.width=${w*Math.min(4,pics.length)};c.height=${h*Math.ceil(pics.length/4)};x.fillStyle="#e9ebef";x.fillRect(0,0,c.width,c.height);0`);
    for(const [i,p] of pics.entries())await b.evaluate(`(async(i,p,label)=>{const w=${w},h=${h},X=i%4*w,Y=(i/4|0)*h;if(p)try{const m=new Image();m.src=p;await m.decode();const k=Math.min((w-10)/m.width,(h-10)/m.height);x.drawImage(m,X+(w-m.width*k)/2,Y+(h-m.height*k)/2,m.width*k,m.height*k)}catch{}x.font="700 24px sans-serif";const t=(i+1)+(label?" "+label:"");x.fillStyle="#111";x.fillRect(X,Y,Math.max(46,x.measureText(t).width+18),34);x.fillStyle="#fff";x.fillText(t,X+8,Y+26)})(${i},${JSON.stringify(p??null)},${JSON.stringify(names[i]??"")})`);
    writeFileSync(out,Buffer.from((await b.evaluate('c.toDataURL("image/jpeg",.86)')).split(",")[1],"base64"));
  }finally{await b.close()}
}
