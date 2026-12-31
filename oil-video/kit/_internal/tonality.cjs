// Measures what a recording is made of: which pitches ring on, how it is tuned, where the beats fall.
// Pure functions over 12 kHz mono PCM. Used for the built-in catalog and for the author's own music.
const RATE=12000,NAMES="C C# D Eb E F F# G Ab A Bb B".split(" ");
const PENTATONIC=[0,2,4,7,9];
const MAJOR=[6.35,2.23,3.48,2.33,4.38,4.09,2.52,5.19,2.39,3.66,2.29,2.88];
const MINOR=[6.33,2.68,3.52,5.38,2.6,3.53,2.54,4.75,3.98,2.69,3.34,3.17];
const mod=n=>(n%12+12)%12;

const plans=new Map();
function spectrum(pcm,offset,n){
  if(!plans.has(n))plans.set(n,Array.from({length:n},(_,i)=>.5-.5*Math.cos(2*Math.PI*i/n)));
  const window=plans.get(n),re=new Float64Array(n),im=new Float64Array(n),bits=Math.log2(n);
  for(let i=0;i<n;i++){
    let j=0;
    for(let b=0,k=i;b<bits;b++,k>>=1)j=j<<1|k&1;
    re[j]=(pcm[offset+i]??0)*window[i];
  }
  for(let size=2;size<=n;size*=2){
    const half=size/2,wr=Math.cos(-2*Math.PI/size),wi=Math.sin(-2*Math.PI/size);
    for(let a=0;a<n;a+=size){
      let cr=1,ci=0;
      for(let k=a;k<a+half;k++){
        const q=k+half,xr=re[q]*cr-im[q]*ci,xi=re[q]*ci+im[q]*cr;
        re[q]=re[k]-xr;im[q]=im[k]-xi;re[k]+=xr;im[k]+=xi;
        [cr,ci]=[cr*wr-ci*wi,cr*wi+ci*wr];
      }
    }
  }
  return Float64Array.from({length:n/2},(_,i)=>Math.hypot(re[i],im[i])/n*4);
}

const median=list=>list.sort((a,b)=>a-b)[list.length>>1];

// Keep what rings along time and drop what is smeared across frequency, so drums fall away.
// `focus` is how closely the remaining partials agree on one tuning: near 0 for percussion, near 1 for clean chords.
function pitches(pcm){
  const n=8192,hop=2048,top=1130,frames=[];
  for(let i=0;i===0||i+n<=pcm.length;i+=hop)frames.push(spectrum(pcm,i,n).subarray(0,top));
  const kept=frames.length<5?frames:frames.map((f,k)=>{
    const near=frames.slice(Math.max(0,k-3),k+4),noise=[];
    for(let i=0;i<top;i+=8)noise.push(median(Array.from(f.subarray(Math.max(0,i-15),i+16))));
    return f.map((v,i)=>v>1e-4&&median(near.map(g=>g[i]))>1.5*noise[Math.min(noise.length-1,Math.round(i/8))]?v:0);
  });
  const hz=RATE/n,mid=new Float64Array(12),bass=new Float64Array(12);
  let x=0,y=0,total=0,bx=0,by=0,energy=0;
  for(const [k,s] of kept.entries()){
    for(const v of frames[k])energy+=v**2;
    const peak=s.reduce((m,v)=>Math.max(m,v),0);
    if(peak<1e-4)continue;
    for(let i=Math.ceil(35/hz);i<1600/hz;i++){
      if(s[i]<.004*peak||s[i]<=s[i-1]||s[i]<s[i+1]||!s[i-1]||!s[i+1])continue;
      const [p,q,r]=[s[i-1],s[i],s[i+1]].map(v=>Math.log(v+1e-9)),shift=.5*(p-r)/(p-2*q+r-1e-12);
      const note=69+12*Math.log2((i+shift)*hz/440),near=Math.round(note),angle=2*Math.PI*(note-near);
      if(i*hz<130){bass[mod(near)]+=s[i];bx+=s[i]*Math.cos(angle);by+=s[i]*Math.sin(angle);continue}
      mid[mod(near)]+=s[i]**.7;
      if(i*hz>200){x+=s[i]*Math.cos(angle);y+=s[i]*Math.sin(angle);total+=s[i]}
    }
  }
  const share=v=>{const sum=v.reduce((a,b)=>a+b,0);return Array.from(v,w=>sum?w/sum:0)};
  return {mid:share(mid),bass:share(bass),energy:energy/frames.length,focus:total?Math.hypot(x,y)/total:0,
    cents:Math.atan2(y,x)/(2*Math.PI)*100,bassCents:Math.atan2(by,bx)/(2*Math.PI)*100};
}

function match(share,profile,root){
  const mean=a=>a.reduce((x,y)=>x+y,0)/12,a=share,b=share.map((_,i)=>profile[mod(i-root)]),ma=mean(a),mb=mean(b);
  let ab=0,aa=0,bb=0;
  for(let i=0;i<12;i++){ab+=(a[i]-ma)*(b[i]-mb);aa+=(a[i]-ma)**2;bb+=(b[i]-mb)**2}
  return ab/Math.sqrt(aa*bb+1e-20);
}

// Five notes that sit on this recording, plus the one that feels like home.
// A five-note scale is shared by a major key and its relative minor, so mixing those two up does no harm.
function key(pcm){
  const p=pitches(pcm),round=v=>Math.round(v*100)/100;
  if(p.focus<.3){
    const root=p.bass.indexOf(Math.max(...p.bass));
    // Drums only, or one tuned low note under them.
    if(!(p.bass[root]>.6))return {pitched:false,focus:round(p.focus)};
    return {pitched:true,from:"bass",home:NAMES[root],minor:true,notes:PENTATONIC.map(n=>NAMES[mod(root+3+n)]),
      cents:Math.round(p.bassCents),focus:round(p.bass[root])};
  }
  const rows=p.mid.map((_,root)=>{
    const major=match(p.mid,MAJOR,root),minor=match(p.mid,MINOR,mod(root+9));
    const fit=PENTATONIC.reduce((s,n)=>s+p.mid[mod(root+n)],0);
    return {root,fit,minor:minor>major,score:fit+.15*Math.max(major,minor)};
  }).sort((a,b)=>b.score-a.score);
  const {root,minor,fit}=rows[0];
  return {pitched:true,from:"chords",home:NAMES[minor?mod(root+9):root],minor,notes:PENTATONIC.map(n=>NAMES[mod(root+n)]),
    cents:Math.round(p.cents),focus:round(p.focus),fit:round(fit)};
}

// Beat grid as tempo plus the first beat. `lift` says how far onsets on the grid stand above the rest.
function beats(pcm,hint){
  const n=512,hop=120,flux=[];
  let last;
  for(let i=0;i+n<=pcm.length;i+=hop){
    const s=spectrum(pcm,i,n);
    // Centre of the window that first contains the onset.
    flux.push(last?s.reduce((sum,v,k)=>sum+Math.max(0,Math.sqrt(v)-Math.sqrt(last[k])),0):0);
    last=s;
  }
  const mean=flux.reduce((a,b)=>a+b,0)/Math.max(1,flux.length),sec=hop/RATE,span=flux.length;
  if(!(mean>0)||span*sec<4)return null;
  const smooth=flux.map((v,i)=>Math.max(v,.7*(flux[i-1]??0),.7*(flux[i+1]??0)));
  let best={score:0};
  const scan=(lo,hi,step,phase)=>{
    for(let bpm=lo;bpm<=hi+1e-9;bpm+=step){
      const period=60/bpm/sec;
      for(let first=0;first<period;first+=phase){
        let sum=0,count=0;
        for(let at=first;at<span;at+=period){sum+=smooth[Math.round(at)]??0;count++}
        const score=sum/count/mean;
        if(score>best.score)best={score,bpm,first};
      }
    }
  };
  if(hint)scan(hint*.99,hint*1.01,hint*.0005,1);
  else scan(72,160,.1,2);
  const centre=best.bpm;
  scan(centre-.15,centre+.15,.01,1);
  return {bpm:Math.round(best.bpm*100)/100,firstBeatSec:Math.round((best.first*sec+n/2/RATE)*1000)/1000,lift:Math.round(best.score*10)/10};
}
module.exports={RATE,NAMES,PENTATONIC,pitches,key,beats};
