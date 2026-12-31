// The small sounds a film is full of: something set down, picked up, slid, wiped, popped.
// Each is cut from recordings that ship with the kit, with the boom taken out before mixing.
// The body lives between 300 and 1000 Hz and stays. Little is left above 2000, where a loud hit turns sharp.
const audio=require("./audio-sources.cjs"),{library,recording:fileFor}=require("./local-assets.cjs");
const SR=48000,TAU=2*Math.PI;
// Second-order filters, run twice for a steep edge.
function pass(x,hz,high){
  const w=TAU*hz/SR,c=Math.cos(w);
  for(const q of [.5412,1.3066]){
    const a=Math.sin(w)/(2*q),n=1+a,b0=(high?1+c:1-c)/2/n,b1=(high?-1-c:1-c)/n,a1=-2*c/n,a2=(1-a)/n;
    let x1=0,x2=0,y1=0,y2=0;for(let i=0;i<x.length;i++){const v=x[i],y=b0*v+b1*x1+b0*x2-a1*y1-a2*y2;x2=x1;x1=v;y2=y1;y1=y;x[i]=y}
  }
  return x;
}
const band=(x,lo,hi)=>{if(lo)pass(x,lo,true);if(hi)pass(x,hi,false);return x};
const recordings=new Map(),slices=new Map();
function recording(id){
  if(!recordings.has(id)){
    const c=library().find(i=>i.id===id),pcm=audio.decode(fileFor(c),2),x=new Float32Array(pcm.length/2);
    for(let i=0;i<x.length;i++)x[i]=(pcm[2*i]+pcm[2*i+1])/2;
    recordings.set(id,{x,from:c.startsAtSec??0});
  }
  return recordings.get(id);
}
// Seconds a to b of the file as shipped, filtered whole so no edge rings.
function slice(id,a,b,lo,hi,rate=1){
  const key=[id,lo,hi].join();if(!slices.has(key))slices.set(key,band(Float32Array.from(recording(id).x),lo,hi));
  const s=slices.get(key),n=Math.max(1,Math.floor((b-a)*SR/rate)),out=new Float32Array(n);
  for(let i=0;i<n;i++){const p=a*SR+i*rate,j=Math.floor(p),f=p-j;out[i]=(s[j]??0)*(1-f)+(s[j+1]??0)*f}
  return out;
}
const top=x=>{let k=0,m=0;for(let i=0;i<x.length;i++)if(Math.abs(x[i])>m){m=Math.abs(x[i]);k=i}return [k,m||1]};
// One struck layer: its loudest instant lands `at` seconds in, at level g.
function strike(out,x,at,g,fade=.02){
  const [k,m]=top(x),s=Math.round(at*SR)-k,F=fade*SR;
  for(let i=Math.max(0,-s);i<x.length&&s+i<out.length;i++)out[s+i]+=x[i]/m*g*Math.min(1,i/48,(x.length-1-i)/F,(i+s)/24+.02);
}
// A recording has its own gust in it. Evened out, only the shape below decides when it is loudest.
function even(x){
  const n=Math.round(.012*SR),e=new Float64Array(x.length+1),y=new Float32Array(x.length);for(let i=0;i<x.length;i++)e[i+1]=e[i]+x[i]*x[i];
  const all=Math.sqrt(e[x.length]/x.length)||1;for(let i=0;i<x.length;i++){const a=Math.max(0,i-n),b=Math.min(x.length,i+n);y[i]=x[i]/(Math.sqrt((e[b]-e[a])/(b-a))+.12*all)}
  return y;
}
// A stretch of texture, laid end to end with soft joins until it is long enough, under one rise and fall.
function wipe(out,x,n,g,shape){
  x=even(x);const m=top(x)[1],lap=Math.min(960,x.length>>2),step=x.length-lap;
  for(let s=0;s<n;s+=step)for(let i=0;i<x.length&&s+i<n;i++){const j=Math.min(1,s?i/lap:1,(x.length-1-i)/lap);out[s+i]+=x[i]/m*g*Math.sin(j*Math.PI/2)*shape((s+i)/n)}
}
// How loud each is at 0 dB, as the ear weighs it. Matched to what stood here before, so old cue sheets keep their balance.
const HEARD={"pointer-click": -15.6, "card-lift": -22.8, "card-drop": -19.6, "ui-pop": -17.1, "bump": -12.5, "sheet": -17.1, "whip": -11.8};
const swell=(rise,fall=1)=>u=>Math.sin(Math.PI*u)**rise*(1.12-.48*u)**fall;
const MAKE={
  // Paper set down: the flat of the sheet, a knock of the table under it, a dry edge on top.
  "card-drop":(o,n,r)=>{strike(o,slice("page-turn",1.05,1.17,300,2600,r),.004,1,.05);strike(o,slice("wood-knock",.3,.39,290,1300,r*1.12),.005,.62,.05);strike(o,slice("ctrl-key",0,.05,500,2600,r*.85),.0035,.3)},
  "card-lift":(o,n,r)=>{strike(o,slice("page-turn",.29,.37,330,2800,r*1.08),.0106,.85,.04);wipe(o,slice("paper-rip",.115,.27,700,2600,r),n,.13,swell(1.5))},
  "pointer-click":(o,n,r)=>{strike(o,slice("wood-knock",.3,.36,300,1300,r*1.3),.0026,.5,.03);strike(o,slice("ctrl-key",0,.04,380,2300,r*.92),.0018,.75);strike(o,slice("ctrl-key",.105,.15,500,2400,r),.0158,.32);tone(o,.0024,600*r,560*r,.010,.8)},
  "ui-pop":(o,n,r)=>{strike(o,slice("water-drop",.435,.56,350,2600,r*.88),.0086,.55,.05);tone(o,.0086,560*r,780*r,.028,.9)},
};
MAKE.sheet=(o,n,r)=>{strike(o,slice("page-turn",1.02,1.17,300,2800,r),.0907,.85,.05);wipe(o,slice("paper-rip",.115,.275,550,2500,r*.92),n,.24,swell(1.6))};
MAKE.bump=(o,n,r)=>{strike(o,slice("wood-knock",.3,.42,280,2000,r),.0035,1,.06);strike(o,slice("page-turn",1.05,1.17,320,2200,r*.95),.004,.45,.05)};
MAKE.whip=(o,n,r)=>{wipe(o,slice("air-swish",.09,.25,400,3200,r*1.35),n,.95,swell(1.5));wipe(o,slice("paper-rip",.115,.275,700,2900,r),n,.42,swell(1.8))};
function tone(o,at,f0,f1,decay,g){let p=0;const s=Math.max(0,Math.round((at-.006)*SR));for(let i=s;i<o.length;i++){const t=(i-s)/SR;p+=TAU*(f0+(f1-f0)*Math.min(1,t/.05))/SR;o[i]+=g*(Math.sin(p)+.22*Math.sin(2.01*p)*Math.exp(-t/.012))*(1-Math.exp(-t/.002))**2*Math.exp(-t/decay)}}
// The heaviest blow: the same sound with a thick middle that opens and is gone in a tenth of a second.
// It swells in over a few milliseconds instead of slapping. Paper lands broad and soft, a switch short and dry,
// and one blow after another leans the other way, so no two in a row are alike.
function thicken(l,r,at,level,rng,{dry=false,turn=0}={}){
  const lean=turn%2?.7:-.7,a=lean+.3*rng(),b=-lean+.3*rng(),c=rng(),low=dry?430:280,high=dry?1700:1000,n=Math.round(.42*SR),s=Math.round(at*SR),leaf=slice("page-turn",1.05,1.3,290,(dry?2300:1700)+300*a,1+.12*b),[k,m]=top(leaf),rise=.0055+.0015*c,long=(dry?.032:.07)*(1+.25*b);
  for(const out of [l,r]){
    const x=new Float32Array(n+2400);for(let i=0;i<x.length;i++)x[i]=rng();band(x,low*(1+.12*a),high*(1+.2*a));
    for(let i=0;i<n&&s+i<out.length;i++){const t=i/SR,j=i-Math.round(.004*SR)+k,e=Math.sin(Math.PI/2*Math.min(1,t/rise))**2;if(s+i>=0)out[s+i]+=level*e*Math.min(1,(n-i)/2400)*(x[i+2400]*2.1*(.66*Math.exp(-t/long)+.34*Math.exp(-t/(dry?.07:.15)))+(dry?.35:1)*(leaf[j]??0)/m*Math.exp(-t/.1))}
  }
}
const names=Object.keys(MAKE);
function voice(type,n,rng){
  const o=new Float32Array(n);MAKE[type](o,n,1+.035*rng());
  const heard=require("./cue-groups.cjs").loudest([o,o],0,n/SR,Math.min(.06,n/SR)),k=10**((HEARD[type]-heard)/20);
  for(let i=0;i<n;i++)o[i]*=k;return o;
}
// The soft contact under a note: felt on wood, without the drum that used to sit there.
let felt;
const contact=t=>{felt??=(()=>{const o=new Float32Array(Math.round(.12*SR));strike(o,slice("wood-knock",.3,.4,300,1700,1.05),.003,1,.05);return o})();return felt[Math.round(t*SR)]??0};
module.exports={names,voice,thicken,contact,pass};
