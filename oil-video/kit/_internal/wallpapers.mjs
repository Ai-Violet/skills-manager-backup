// Original Oil Video wallpapers. MIT. No raster inputs, fonts or network.
// node kit/_internal/wallpapers.mjs NEW_EMPTY_DIRECTORY
import {mkdirSync,writeFileSync} from "node:fs";
import {join,resolve} from "node:path";
import {execFileSync} from "./run.cjs";
const dir=resolve(process.argv[2]);
mkdirSync(dir);
const W=2560,H=1706;
const fields={
 "silk-tahoe":["edfaff a7eaf6 67a9ef 3374c1 d5fff8",-.33,1.2],
 "waves-arctic":["fafdfc e1f5ff b5e4fc 72a8cc f2fdff",.12,3.7],
 "fold-tide":["fff8ed ffdfb8 8ccedd 4a85bd e1f8fc",-.54,1.8],
 "fold-lilac":["fff6fa f6d5e4 d1bcfa 927bc8 f8f4ff",.5,2.6],
 "hills-haze":["fdf7ea e1e5ed adc4ce 658c9e fcfcfa",.03,4.1],
 "arc-blue":["fbfdff c0ecff 8fc6fc 2c65da e5f8ff",-.48,2.1],
 "arc-mint":["fcfff8 e3fbc7 95edd8 279ba2 f3ffff",.36,2.8],
 "petal-blush":["fff7e1 ffd4bf ffabbe cf608f fff5f2",-.3,3.3],
 "silk-blueorange":["07132e 17367b 326bd0 b34b36 ffbe5c",-.6,3.2],
 "waves-aurora":["051333 19245b 164f88 128b99 77ffdf",.18,1.1],
 "ribbon-graphite":["0c0f17 202530 303743 565f6b bbc6d3",.4,1.5],
 "hills-night":["08132c 123656 1e656e 092330 80bcc5",-.04,2.6],
};
const {sin,cos,exp,min,max,sqrt}=Math,clamp=x=>max(0,min(1,x));
const smooth=x=>x<=0?0:x>=1?1:x*x*(3-2*x);
for(const [id,[palette,angle,phase]] of Object.entries(fields)){
  const colors=palette.split(" ").map(s=>s.match(/../g).map(x=>parseInt(x,16)));
  const image=Buffer.alloc(W*H*3);
  let seed=26843;
  const hills=id.startsWith("hills"),arc=id.startsWith("arc"),petal=id.startsWith("petal"),fold=id.startsWith("fold");
  const dark=colors[0][0]<80;
  const ca=cos(angle),sa=sin(angle);
  let r,g,b;
  function mix(index,f){
    const c=colors[index];
    r+=(c[0]-r)*f;g+=(c[1]-g)*f;b+=(c[2]-b)*f;
  }
  for(let j=0;j<H;j++)for(let i=0;i<W;i++){
    const x=(i-W/2)/H,y=j/H-.5;
    let u=x*ca-y*sa,v=x*sa+y*ca;
    if(petal){const t=1.9*(x*x+y*y);u=x*cos(t)-y*sin(t);v=x*sin(t)+y*cos(t)}
    if(fold){u+=.14*sin(4*v+phase);v+=.24*sin(3*u+phase)}
    const light=exp(-3*((u+.28)**2+(v+.16)**2));
    [r,g,b]=colors[0];
    mix(1,.24+.7*light);
    mix(2,.5*smooth(.5+.8*u+.7*v));
    const layers=hills?6:5;
    for(let k=0;k<layers;k++){
      const a=k*.88+phase;
      const wave=hills?.075*sin(5*u+a)+.026*sin(11*u-a)+.013*cos(18*u+a):
        arc?.56*(u+.22*cos(a))**2-.22:
        petal?.21*cos(4*u+a)+.19*sin(2*u-a):
        .14*sin(3.6*u+a)+.095*cos(5.2*u-a)+.045*sin(7*u+phase);
      const d=v-((hills?-.11:-.28)+(hills?.103:.155)*k+wave);
      const edge=hills?.009+.009*(layers-1-k):.004+.025*(1+sin(u*5+a))**2;
      const face=smooth(.5+d/edge);
      const glow=exp(-Math.abs(d)*(hills?13:7));
      const weight=.5+.5*cos(u*4+phase-k*1.2);
      if(hills){
        mix(k<=1?2:3,face*(.2+.107*k));
        mix(4,(.05+.17*weight)*glow*(1-face));
      }else{
        mix(dark?1:3,.34*glow*(1-face));
        mix(k%2===0?2:3,face*(.08+.65*glow));
        mix(4,face*exp(-max(0,d)*(12+13*weight))*(.21+.68*weight));
        mix(dark?0:1,.32*face*(1-glow));
      }
    }
    mix(0,(dark?.15:.27)*light);
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    const noise=(seed/4294967296-.5)*2.0;
    const p=(j*W+i)*3;
    image[p]=Math.round(255*clamp((r+noise)/255));
    image[p+1]=Math.round(255*clamp((g+noise)/255));
    image[p+2]=Math.round(255*clamp((b+noise)/255));
  }
  const jpg=execFileSync("ffmpeg",["-v","error","-f","rawvideo","-pix_fmt","rgb24","-s",W+"x"+H,"-i","pipe:0",
    "-frames:v","1","-threads","1","-q:v","2","-pix_fmt","yuvj444p","-f","mjpeg","pipe:1"],{input:image,maxBuffer:8e6});
  writeFileSync(join(dir,id+".jpg"),jpg,{flag:"wx"});
  console.log(id,jpg.length);
}
