// Rhythm first. One line of marks is one spoken-like phrase: the picture and the sound both read
// their moments and their weight from it, so neither is fitted to the other afterwards.
(function(root){
  "use strict";
  // Weight is how heavy a mark sounds against the heavy one, in dB heard. Measured on films that flow well.
  const MARKS={"~":"sweep",".":"tap",":":"tap","o":"mid","!":"hit","'":"tail","*":"word","#":"land","_":"hush","-":"rest"};
  function create({bpm=96,from=0,slots=2}={}){
    if(!(bpm>=40&&bpm<=220)||!Number.isFinite(from)||![1,2,3,4].includes(slots))throw RangeError("rhythm: bpm is 40-220, slots is 1-4");
    const lines=[],R={bpm,slot:60/bpm/slots,end:from,lines,line};
    // line("name", "~ ... !' --"): each mark takes one slot. Lines follow on from each other unless `at`
    // moves one, or `hit` pins its heavy mark to a moment such as a spoken word.
    function line(name,score,{at,hit,slot=R.slot}={}){
      const list=[...String(score).replace(/[\s|]/g,"")],bad=list.find(c=>!MARKS[c]);
      if(!name||lines.some(l=>l.name===name))throw Error("rhythm: every line needs its own name, got "+name);
      if(!list.length||bad)throw Error('rhythm "'+name+'": '+(bad?"unknown mark "+bad:"empty line")+". Use ~ sweep, . light, : two light, o medium, ! heavy, ' tail, * word, # landing, _ dead silence, - rest");
      const heavy=list.findIndex(c=>c==="!"||c==="#");
      if(hit!==undefined&&heavy<0)throw Error('rhythm "'+name+'": hit needs a ! or # in the line');
      const start=hit!==undefined?hit-heavy*slot:at??R.end,marks=[],round=t=>Math.round(t*1e4)/1e4;
      if(!(start>=-1e-6))throw RangeError('rhythm "'+name+'" would start before the film does. Shorten what comes before the heavy mark, or move it later');
      list.forEach((c,i)=>{
        const t=start+i*slot,kind=MARKS[c],put=(at,k=kind)=>marks.push({kind:k,at:round(at)});
        if(c===":"){put(t);put(t+slot/2)}
        // A tail springs out of the blow it follows, and is over before the next slot.
        else if(c==="'"){const close=list[i-1]==="!"||list[i-1]==="o",first=close?t-slot*.8:t,gap=Math.min(.075,slot/5);for(let k=0;k<(close?3:1);k++)put(first+k*gap)}
        else if(c==="~")marks.push({kind,at:round(t),until:round(start+(list.findIndex((d,j)=>j>i&&d!=="-"&&d!=="~")+1||i+2)*slot-slot)});
        // Everything stops: music, tails, all of it. The next mark arrives out of nothing.
        else if(c==="_"){if(list[i-1]!=="_"){let j=i;while(list[j]==="_")j++;marks.push({kind,at:round(t),until:round(start+j*slot)})}}
        else if(c!=="-")put(t);
      });
      const of=k=>marks.filter(m=>m.kind===k).map(m=>m.at),end=round(start+list.length*slot),last=marks.at(-1)?.at??start;
      const out={name,score:list.join(""),slot,start:round(start),end,marks,sweep:of("sweep")[0],taps:of("tap"),mids:of("mid"),hits:of("hit"),hit:of("hit")[0]??of("land")[0],tail:of("tail"),words:of("word"),land:of("land")[0],hush:marks.find(m=>m.kind==="hush"),
        // Where the picture should hold still.
        rest:[round(Math.min(end,last+slot)),end],
        tapped:t=>of("tap").filter(x=>t>=x-1e-6).length,shown:t=>of("word").filter(x=>t>=x-1e-6).length};
      Object.freeze(out);lines.push(out);R.end=Math.max(R.end,end);
      (root.OilKit?.events)?.register({id:"rhythm-"+name,kind:"rhythm",subject:String(name),layer:"authored",tStart:out.start,tEnd:end,attributes:{rhythm:{name,score:out.score,bpm,slot:round(slot),marks,...voices()}}});
      return out;
    }
    return R;
  }
  // The style on the page says what light and heavy are made of.
  function voices(){const a=root.OilKit?.styled?.tokens?.audio,v=a?.marks?.value,tone=a?.groupTone?.value;return {...(v?{voices:v}:{}),...(tone?{tone}:{})}}
  (root.OilKit||={}).rhythm=create;
})(typeof window==="undefined"?globalThis:window);
