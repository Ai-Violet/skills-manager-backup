// A group is several things appearing one after another. The author says which moments belong
// together; pitch, timbre, level and the rest before it are decided here.
const {createHash}=require("node:crypto");
const {NAMES,PENTATONIC,RATE,pitches}=require("./tonality.cjs");
const SR=48000,TAU=2*Math.PI,mod=n=>(n%12+12)%12,hz=note=>440*2**((note-69)/12);
const dB=x=>20*Math.log10(Math.max(1e-9,x)),gain=db=>10**(db/20);

// Each tone: one struck note, where it sits, how much room and low body it carries, and a trim
// that evens out how loud it seems to the ear.
const TONES={
  // Soft electric piano with a plucked octave. Calm product films.
  keys:{centre:67,room:.26,body:1.2,trim:0,ring:2.7,note(t,f){
    const p=TAU*f*t;
    return (Math.sin(p+.95*Math.exp(-5*t)*Math.sin(p))+.18*Math.exp(-9*t)*Math.sin(4*p))*Math.exp(-1.8*t)*Math.min(1,t/.006)
      +.5*(Math.sin(2*p)+.2*Math.sin(7.98*p)*Math.exp(-26*t))*Math.exp(-7*t)*Math.min(1,t/.004);
  }},
  // Wooden bar and felt mallet. Paper, whiteboard, print.
  mallet:{centre:69,room:.12,body:.7,trim:0,ring:1.5,note(t,f){
    const p=TAU*f*t;
    return (Math.sin(p)*Math.exp(-6.5*t)+.3*Math.sin(3.93*p)*Math.exp(-30*t)+.14*Math.sin(TAU*760*t)*Math.exp(-70*t))*Math.min(1,t/.003);
  }},
  // Rounded square wave, short and dry. Old computers.
  chip:{centre:72,room:.03,body:0,trim:-3,ring:1,short:true,note(t,f,length){
    const p=TAU*f*t;
    let wave=0;
    for(const n of [1,3,5])if(n*f<3600)wave+=Math.sin(n*p)/n**1.35;
    return wave*Math.min(1,t/.003)*(t<.05?1:.72)*Math.exp(-2.2*t)*Math.min(1,Math.max(0,length-t)/.02);
  }},
  // Small glass bell, rounded off at the top. Dark, optical, precise.
  glass:{centre:74,room:.34,body:0,trim:-3,ring:3,note(t,f){
    const p=TAU*f*t;
    return (Math.sin(p)*Math.exp(-3.4*t)+(2.76*f<4200?.26*Math.sin(2.76*p)*Math.exp(-10*t):0)+.2*Math.sin(.5*p)*Math.exp(-5*t))*Math.min(1,t/.005);
  }},
};
// A landing this close to the end is the ending: music does not come back after it.
const FINALE=4;
const SHAPES=["rise","fall","wave","steady"];

// Steps on the five-note ladder, counted from the resting note. Several tunes per shape, so two
// films with the same shape do not share a jingle.
function tune(shape,count,variant){
  const span=Math.min(count,8),climb=Array.from({length:count},(_,i)=>count>8?-8+Math.round(i*7/(count-1)):i-count);
  const swap=list=>{const out=[...list];for(let i=1;i+1<out.length-1;i+=2)[out[i],out[i+1]]=[out[i+1],out[i]];return out};
  if(shape==="rise"||shape==="fall"){
    const line=variant===1&&count>3?swap(climb):variant===2&&count>3?[climb[1],climb[0],...climb.slice(2)]:climb;
    return line.map(v=>shape==="rise"?v:Math.max(1,-v-(span>6?1:0)));
  }
  if(shape==="steady")return climb.map((_,i)=>variant===1&&i%2?-1:0);
  const cell=[[1,3,2,4,3,1],[2,1,3,2,4,1],[3,1,2,4,2,1]][variant];
  return climb.map((_,i)=>cell[i%6]);
}
// Step 0 is `home`; the ladder repeats every octave.
function ladder(notes,home){
  const steps=notes.map(n=>mod(n-home)).sort((a,b)=>a-b);
  return step=>{const i=(step%5+5)%5;return 12*Math.floor(step/5)+steps[i]};
}

// Choose the closing chord. With music playing underneath, take the one it already contains.
function closing(notes,home,minor,local){
  const has=n=>notes.includes(mod(n)),own=[home,home+(minor?3:4),home+7].map(mod),options=[own];
  for(const root of notes)for(const third of [3,4])
    if(has(root+third)&&has(root+7))options.push([root,root+third,root+7].map(mod));
  if(!local)return own;
  const score=c=>c.reduce((s,n)=>s+local[n]-.6*Math.max(local[mod(n+1)],local[mod(n-1)]),0)+.5*local[c[0]];
  return options.reduce((a,b)=>score(b)>score(a)+(a===own ? .1:0)?b:a);
}

// With no music to follow, one key serves the whole film, so a tail and the ending belong together.
function home(id,duration){const root=[0,2,5,7,9][createHash("sha256").update(JSON.stringify([id,Math.round(duration)])).digest()[1]%5];return {pitched:true,from:"default",home:NAMES[root],minor:false,notes:PENTATONIC.map(n=>NAMES[mod(root+n)]),cents:0}}
function plan(event,{duration,fps,key,tone,local}){
  const id=event.id,label="group "+(id??"?");
  if(typeof id!=="string"||!id.trim())throw Error("A group needs a descriptive id");
  if(event.land===true)throw Error(label+": land is a time in seconds");
  if(!Array.isArray(event.at)||event.at.length<2||event.at.length>60||event.at.some((t,i)=>!Number.isFinite(t)||t<0||t>=duration||i&&t<=event.at[i-1]))
    throw Error(label+": at must be 2-60 ascending times inside the film");
  if(event.land!=null&&!(Number.isFinite(event.land)&&event.land>event.at.at(-1)&&event.land<duration))throw Error(label+": land must follow the last hit, inside the film");
  const shape=event.shape??(event.land==null?"wave":"rise"),name=event.tone??tone??"keys";
  if(!SHAPES.includes(shape))throw Error(label+": shape is one of "+SHAPES.join(", "));
  if(!Object.hasOwn(TONES,name))throw Error(label+": tone is one of "+Object.keys(TONES).join(", "));
  if(event.db!==undefined&&!(Number.isFinite(event.db)&&Math.abs(event.db)<=12))throw Error(label+": db trims the automatic level, within 12");
  if(event.variant!==undefined&&![0,1,2].includes(event.variant))throw Error(label+": variant is 0, 1 or 2");
  // A picture changes on a frame, so its sound starts on that same frame.
  const frame=t=>Math.ceil(t*fps-1e-6)/fps,all=event.at.map(frame);
  // Hits closer than 90 ms would smear into a slide. Sound only as many as can be told apart.
  const at=[],tail=event.weight==="tail",near=tail?.015:.09;
  for(const t of all)if(!at.length||t-at.at(-1)>=near-1e-9)at.push(t);
  const land=event.land==null?null:frame(event.land),last=all.at(-1);
  if(at.at(-1)!==last){if(at.length>1&&last-at.at(-1)<near)at[at.length-1]=last;else at.push(last)}
  const seed=createHash("sha256").update(JSON.stringify([id,all.length,name,Math.round(duration)])).digest();
  const variant=event.variant??seed[0]%3;
  const own=key?.pitched?key:home(id,duration),base0=NAMES.indexOf(own.home),notes=own.notes.map(n=>NAMES.indexOf(n));
  const steps=tune(shape,at.length,variant),step=ladder(notes,base0);
  // Without a landing, the last hit itself comes to rest.
  if(land==null)steps[steps.length-1]=0;
  const middle=steps.reduce((s,v)=>s+step(v),0)/steps.length,base=base0+12*Math.round((TONES[name].centre+(tail?7:0)-middle-base0)/12);
  const pitch=steps.map(v=>base+step(v)),chord=land==null?null:closing(notes,base0,own.minor,duration-land<FINALE?null:local?.(land));
  return {id,tone:name,shape,variant,at,land,skipped:all.length-at.length,cents:own.cents,
    key:own.home+(own.minor?" minor":" major"),keyFrom:own.from,pitch,chord,top:base};
}

// Spread the closing chord: one low root, the rest above the voice's muddy range.
function voicing({chord,top}){
  const root=chord[0],low=55+mod(root-55);
  const mids=[...new Set([...chord,...chord.map(n=>n+12)].map(n=>60+mod(n-60)+(n>11?12:0)))].filter(n=>n<=Math.max(76,top)).sort((a,b)=>a-b);
  return [low,...mids.slice(0,5)];
}

const window=(t,length)=>Math.min(1,Math.max(0,length-t)/.06);
function strike(buffer,at,length,synth,level,pan){
  const start=Math.round(at*SR),n=Math.min(Math.ceil(length*SR),buffer[0].length-start);
  const l=level*Math.cos((pan+1)*Math.PI/4),r=level*Math.sin((pan+1)*Math.PI/4);
  for(let i=0;i<n;i++){
    const v=synth(i/SR)*window(i/SR,length);
    buffer[0][start+i]+=v*l;buffer[1][start+i]+=v*r;
  }
}

// Small dark room: eight damped echoes per ear. Quiet, and never ahead of the note.
function room(buffer,wet){
  if(!wet)return;
  const n=buffer[0].length;
  for(const side of [0,1]){
    const dry=Float32Array.from(buffer[side]);
    for(const [k,ms] of [23.1,29.3,33.7,38.9,43.1,51.7,59.3,67.9].entries()){
      const size=Math.round((ms+side*1.7)*SR/1000),line=new Float32Array(size),back=10**(-3*ms/1000/1.1);
      let low=0;
      for(let i=0;i<n;i++){
        const j=i%size,out=line[j];
        low+=.22*(out-low);
        line[j]=dry[i]+low*back;
        buffer[side][i]+=(k%2?-1:1)*out*wet*.34;
      }
    }
  }
}

function render(g,{light=false,length:total}){
  // Higher notes seem louder at the same level, so a climb eases off slightly as it goes.
  const even=n=>2**((TONES[g.tone].centre-n)*.35/12);
  const tone=TONES[g.tone],tuned=n=>hz(n+g.cents/100),tonal=[new Float32Array(total),new Float32Array(total)],body=[new Float32Array(total),new Float32Array(total)];
  // No drum under the notes. A felt contact in the middle of the range gives them something to land on.
  const thump=t=>.42*require("./foley.cjs").contact(t);
  g.at.forEach((t,i)=>{
    const next=g.at[i+1]??g.land??t+.5,resting=g.land==null&&i===g.at.length-1;
    const length=tone.short?Math.min(.12,.75*(next-t)):resting?Math.min(1.1,tone.ring):Math.max(.16,Math.min(light ? .32:.6,1.7*(next-t)));
    strike(tonal,t,length,x=>tone.note(x,tuned(g.pitch[i]),length),even(g.pitch[i]),g.at.length>1?-.18+.36*i/(g.at.length-1):0);
    if(tone.body&&!light)strike(body,t,.3,thump,tone.body,0);
  });
  if(g.land!=null){
    // Under a voice the chord is rolled and smaller, so its first instant does not use up the headroom.
    const notes=voicing(g).slice(0,light?4:6),level=(light ? 1.15:1.5)/Math.sqrt(notes.length),roll=tone.short ? .06:light ? .03:.012;
    g.landing=notes;
    notes.forEach((n,i)=>{
      // Old machines had one voice, so they spell the chord instead of holding it.
      const t=g.land+i*roll,length=tone.short?(i===notes.length-1 ? .34:.075):light ? .9:tone.ring;
      strike(tonal,t,length,x=>tone.note(x,tuned(n),length),tone.short ? 1:level*(i?1:1.15),tone.short?0:(i-(notes.length-1)/2)*.13);
    });
    if(tone.body&&!light)strike(body,g.land,.3,thump,1.5*tone.body,0);
  }
  room(tonal,light?tone.room*.4:tone.room);
  return {tonal,body};
}

// Loudness as heard: two shelving filters, then energy over a short window (ITU-R BS.1770).
// Carry filter state across blocks. Keep just the sliding window instead
// of allocating eight bytes per input sample for the entire recording.
function heardEnergy([l,r],from,to,win,every=1){
  const a=Math.max(0,Math.round(from*SR)),b=Math.min(l.length,Math.round(to*SR)),n=Math.round(win*SR),out=[];
  const window=new Float64Array(Math.max(1,Math.min(n,b-a))),block=new Float64Array(Math.min(8192,Math.max(0,b-a)));
  const channel=x=>{
    let p1=0,p2=0,q1=0,q2=0,u1=0,u2=0,v1=0,v2=0;
    return (start,length)=>{
      for(let j=0;j<length;j++){
        const s=x[start+j],y=1.53512485958697*s-2.69169618940638*p1+1.19839281085285*p2+1.69065929318241*q1-.73248077421585*q2;
        p2=p1;p1=s;q2=q1;q1=y;
        const z=y-2*u1+u2+1.99004745483398*v1-.99007225036621*v2;
        u2=u1;u1=y;v2=v1;v1=z;block[j]+=z*z;
      }
    };
  };
  const left=channel(l),right=channel(r);
  let sum=0,slot=0,sample=0;
  for(let start=a;start<b;start+=block.length){
    const length=Math.min(block.length,b-start);
    block.fill(0);left(start,length);right(start,length);
    for(let j=0;j<length;j++){
      const i=start+j-a;
      sum+=block[j];
      if(i>=n)sum-=window[slot];
      window[slot]=block[j];if(++slot===n)slot=0;
      if(i>=n-1&&i%48===0&&sample++%every===0)out.push(-.691+10*Math.log10(sum/n+1e-12));
    }
  }
  return out.length?out:[-.691+10*Math.log10(sum/n+1e-12)];
}
const loudest=(x,from,to,win=.06)=>heardEnergy(x,from,to,win).reduce((a,b)=>Math.max(a,b),-Infinity);
const loudness=(x,from,to,win=.06)=>{const v=heardEnergy(x,from,to,win).filter(d=>d>-70).sort((a,b)=>a-b);return v.length?v[v.length>>1]:-70};
function rms([l,r],from,to){
  const a=Math.max(0,Math.round(from*SR)),b=Math.min(l.length,Math.round(to*SR));
  let sum=0;
  for(let i=a;i<b;i++)sum+=l[i]**2+r[i]**2;
  return dB(Math.sqrt(sum/Math.max(1,2*(b-a))));
}
const peak=([l,r])=>{let m=0;for(let i=0;i<l.length;i++)m=Math.max(m,Math.abs(l[i]),Math.abs(r[i]));return m};

// What the music underneath contains around one moment, or null when it is silent there.
function around(bed){
  return t=>{
    const from=Math.round(t*SR),pcm=new Float32Array(Math.round(1.6*RATE));
    for(let i=0;i<pcm.length;i++)for(let k=0;k<4;k++){const j=from+4*i+k;pcm[i]+=((bed[0][j]??0)+(bed[1][j]??0))/8}
    const {mid,bass,energy}=pitches(pcm);
    return energy>1e-9&&mid.some(Boolean)?mid.map((v,i)=>v+.35*bass[i]):null;
  };
}

// The rest before a landing. Music steps out just before the first hit and returns with the landing.
// Near the end of the film it stays out, so the last chord is the ending.
function rest(bed,g,{duration,hush,from:start}){
  const lead=start===undefined?.32:Math.max(.32,g.at[0]-start),first=g.at[0],finale=g.land!=null&&duration-g.land<FINALE;
  const from=Math.max(0,first-lead),to=finale?duration:g.land??g.at.at(-1)+.25;
  const depth=hush===false?0:g.land==null?-5:to-from>6&&!finale?-9:-30;
  if(!depth)return null;
  const floor=gain(depth),fall=g.land==null ? .15:.26,back=g.land==null ? .3:.05;
  for(let i=Math.round(from*SR);i<bed[0].length;i++){
    const t=i/SR,u=Math.min(1,(t-from)/fall,finale?1:(to+back-t)/back);
    if(!finale&&t>to+back)break;
    const level=1-(1-floor)*(.5-.5*Math.cos(Math.PI*Math.max(0,u)));
    bed[0][i]*=level;bed[1][i]*=level;
  }
  return {from:+from.toFixed(3),to:+to.toFixed(3),db:depth};
}

const overlap=(phrases,a,b)=>phrases.reduce((s,p)=>s+Math.max(0,Math.min(b,p.end)-Math.max(a,p.start)),0)/Math.max(.01,b-a);

function mix(events,{bed,sfx,duration,fps=60,key,tone,voice,phrases=[],foley=[],beats,heavy=null}){
  const local=around(bed),notes=[],groups=[];
  const house=key?.pitched?key:home(events[0]?.id,duration),planned=events.map(e=>[e,plan(e,{duration,fps,key:house,tone,local})]).sort((a,b)=>a[1].at[0]-b[1].at[0]);
  const quiet=dB(peak(sfx));
  for(const [event,g] of planned){
    const first=g.at[0],end=g.land??g.at.at(-1),{tonal,body}=render(g,{light:!!voice,length:bed[0].length});
    const own=g.at.reduce((s,t)=>s+gain(rms(tonal,t,t+.15))**2,0)/g.at.length;
    const under=rms(bed,Math.max(0,first-4),first),music=under>-70,spoken=overlap(phrases,first,end+.3);
    // Voice first: well under speech, a little closer in a pause. With music: level with it, since it steps aside.
    const target=voice?Math.max(voice.rms,-18)-(spoken>.15?20:13):music?under:quiet>-60?quiet-15:-24;
    let level=target-10*Math.log10(own)+TONES[g.tone].trim+(event.db??0);
    // Scored: a closing word is a little heavier than a blow, its landing heavier still, a tail far lighter.
    if(heavy!==null&&event.weight){const heard=loudness([tonal,body].reduce((a,b)=>a.map((c,i)=>c.map((v,j)=>v+b[i][j]))),first,g.at.at(-1)+.06);level=heavy+(event.weight==="tail"?-8:3)-heard+(event.db??0)}
    if(voice)level=Math.min(level,-24-dB(peak(tonal)));
    g.levelDb=+(10*Math.log10(own)+level).toFixed(1);
    g.rest=music&&!(voice&&spoken>.15)?rest(bed,g,{duration,hush:event.weight==="tail"?false:event.hush,from:event.rest}):null;
    const k=gain(level);
    for(const c of [0,1])for(let i=0;i<sfx[c].length;i++)sfx[c][i]+=k*(tonal[c][i]+body[c][i]);
    const say=text=>event.weight==="tail"||notes.push('Group "'+g.id+'": '+text);
    if(spoken>.15)say("sits on speech, so it plays very softly. A pause in the voice is a better place.");
    if(g.skipped)say(g.skipped+" hits were closer than 90 ms and stay silent.");
    if(g.at.length>9)say("more than nine notes reads as a scale exercise. Sound only the ones that matter.");
    const doubled=foley.filter(e=>[...g.at,g.land].some(t=>t!=null&&Math.abs(e.at-t)<.04));
    if(doubled.length)say(doubled.length+" single sounds land on the same frames. Keep one of the two.");
    if(!voice&&beats?.times.length){
      const off=Math.max(...[...g.at,g.land].filter(t=>t!=null).map(t=>Math.min(...beats.times.flatMap((b,i,a)=>[b,(b+(a[i+1]??b))/2]).map(b=>Math.abs(b-t)))));
      g.beatOffsetMs=Math.round(off*1000);
      if(off>.045){
        g.onBeat=onGrid(beats,{from:first,count:g.at.length,gap:g.at.length>1?(g.at.at(-1)-first)/(g.at.length-1):undefined,duration});
        say("up to "+g.beatOffsetMs+" ms off the music's beat. On the beat it would be "+JSON.stringify(g.onBeat)+".");
      }
    }
    groups.push({...g,cents:undefined,top:undefined,pitch:undefined,chord:undefined,keyCents:g.cents,notes:g.pitch.map(spell),
      landing:g.landing?.map(spell)});
  }
  if(planned.filter(([,g])=>g.land!=null).length>1)notes.push("More than one group builds to a landing. Keep it for the one moment that matters most.");
  const told=planned.filter(([e])=>e.weight!=="tail");
  for(const [i,[,g]] of told.entries())if(i&&g.shape===told[i-1][1].shape)
    notes.push('Groups "'+told[i-1][1].id+'" and "'+g.id+'" share the shape '+g.shape+". Give one another shape, or no pitch.");
  return {groups,notes};
}
const spell=n=>NAMES[mod(n)]+(Math.floor(n/12)-1);

// Beat times of a placed piece of music on the film's clock, loops included.
function clock({bpm,firstBeatSec},{at=0,inSec=0,outSec,endSec,loop,mode,trackSec},duration){
  const period=60/bpm,span=(outSec??trackSec)-inSec,again=loop===true||mode==="continuous",times=[];
  const stop=Math.min(duration,endSec??duration,again?Infinity:at+span),overlap=Math.min(.02,span/4);
  // Later passes begin inside the crossfade, exactly as the mixer places them.
  for(let start=at,source=inSec;start<stop;start+=inSec+span-source,source=inSec+overlap)
    for(let b=firstBeatSec+Math.ceil((source-firstBeatSec)/period-1e-6)*period;b<inSec+span-1e-6;b+=period){
      const t=start+b-source;
      if(t>=0&&t<stop&&!(t-times.at(-1)<period/3))times.push(+t.toFixed(4));
    }
  return {bpm,times};
}
// Consecutive grid moments for the page: half a beat, a beat or two apart, then a landing one step later.
function onGrid({bpm,times},{from=0,count,gap,every,duration}){
  const period=60/bpm,step=every??[.5,1,2].reduce((a,b)=>Math.abs(b*period-(gap??period))<Math.abs(a*period-(gap??period))?b:a);
  const grid=times.flatMap((t,i)=>times[i+1]?[t,(t+times[i+1])/2]:[t]),jump=Math.round(step*2);
  // Start on a full beat.
  let start=0;
  for(let i=0;i<grid.length;i+=2)if(Math.abs(grid[i]-from)<Math.abs(grid[start]-from))start=i;
  const pick=Array.from({length:count+1},(_,i)=>grid[start+i*jump]);
  if(pick.some(t=>t===undefined||t>=duration))return null;
  const round=t=>+t.toFixed(3);
  return {at:pick.slice(0,-1).map(round),land:round(pick.at(-1))};
}
// The one number players level by: loudness of the whole, quiet stretches left out.
function integrated(x){
  const e=heardEnergy(x,0,x[0].length/SR,.4,100).map(d=>10**((d+.691)/10)),db=l=>l.length?-.691+10*Math.log10(l.reduce((a,b)=>a+b,0)/l.length):-70;
  const loud=e.filter(v=>-.691+10*Math.log10(v)>-70),gate=db(loud)-10;
  return db(loud.filter(v=>-.691+10*Math.log10(v)>gate));
}
module.exports={heardEnergy,loudest,loudness,integrated,TONES,SHAPES,plan,render,mix,clock,onGrid,tune};
