// 审片和节拍预演读同一份时间轴。字幕比动效事件更适合逐句看。
import {existsSync,readFileSync} from "node:fs";
import {join} from "node:path";
const time=s=>s.replace(",",".").split(":").reduce((a,b)=>60*a+Number(b),0);
export function scriptCues(root){
  for(const source of ["timing.json","subtitles.srt","字幕.srt","分屏字幕.srt","out/subtitles.srt","events.json","out/events.json"]){
    const path=join(root,source);
    if(!existsSync(path))continue;
    let data,rows;
    try{
      const raw=readFileSync(path,"utf8").replace(/^\uFEFF/,"");
      if(source.endsWith(".srt")){
        rows=raw.replace(/\r/g,"").split(/\n\s*\n/).flatMap(block=>{
          const m=block.match(/([\d:.,]+)\s*-->\s*([\d:.,]+)[^\n]*\n([\s\S]+)/);
          return m?[{start:time(m[1]),end:time(m[2]),text:m[3]}]:[];
        });
      }else{
        data=JSON.parse(raw);
        rows=Array.isArray(data)?data:data.cues??data.events??data.segments?.flatMap(s=>s.cues??[s]);
      }
    }catch{continue}
    if(!Array.isArray(rows))continue;
    const cues=rows.filter(Boolean).map(c=>({start:c.start??c.tStart,end:c.end??c.tEnd,text:String(c.text??c.copy??c.label??c.subject??"").trim()}))
      .filter(c=>Number.isFinite(c.start)&&Number.isFinite(c.end)&&c.start>=0&&c.end>c.start&&c.text)
      .sort((a,b)=>a.start-b.start);
    if(cues.length)return {source,cues,duration:cues.reduce((n,c)=>Math.max(n,c.end),Number(data?.duration)||0)};
  }
  return {source:"",cues:[],duration:0};
}
