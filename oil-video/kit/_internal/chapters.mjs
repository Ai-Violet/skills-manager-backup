// Render chapters sequentially, then copy H.264 packets and encode one audio stream.
import {workerCount} from "./render-jobs.mjs";
import {parseArgs} from "node:util";
import {readFileSync,writeFileSync} from "node:fs";
import {resolve,join,dirname,basename} from "node:path";
import assets from "./local-assets.cjs";
import {execFileSync,HOUR} from "./run.cjs";
import {transaction} from "./transaction.mjs";
import {cadence} from "./render-context.mjs";

const usage='node kit/oil.mjs chapters chapters.json --out film.mp4 [--4k] [--reuse] [--jobs 4 | --workers 4]';
const {values:opts,positionals}=parseArgs({allowPositionals:true,options:{out:{type:"string"},help:{type:"boolean",short:"h"},
  "4k":{type:"boolean"},reuse:{type:"boolean"},workers:{type:"string"},jobs:{type:"string"}}});
opts.workers=workerCount(opts);
if(opts.help){console.log(usage);process.exit(0)}
if(positionals.length!==1||!opts.out||!/\.mp4$/i.test(opts.out))throw Error(usage);
const local=(path,kind="file")=>assets.local(dirname(path),basename(path),kind);
const source=local(resolve(positionals[0])),root=dirname(source);
const file=(name,kind)=>local(resolve(root,name),kind);
const plan=JSON.parse(readFileSync(source,"utf8")),list=plan.chapters;
if(!Array.isArray(list)||!list.length)throw Error("Expected a nonempty chapters array");
const rate=String(plan.fps??60),{fpsNum,fpsDen}=cadence(rate);
const output=resolve(opts.out),side=output.replace(/\.mp4$/i,".chapters.json");
assets.local(dirname(output),".","mkdir");
if(side===source)throw Error("Choose a different file name for the chapter plan");
const individual=list.filter(c=>c.audio).length;
if(individual&&individual!==list.length||Number(!!plan.audio)+Number(!!individual)+Number(plan.silent===true)!==1)
  throw Error("Supply one full soundtrack, audio on every chapter, or silent:true");
const audio=plan.audio?[file(plan.audio)]:individual?list.map(c=>file(c.audio)):[];
if(audio.includes(output))throw Error("Output cannot overwrite input audio");
const inspect=(path,count)=>{
  const data=JSON.parse(execFileSync("ffprobe",["-v","error","-select_streams","v:0","-show_entries",
    "stream=codec_name,width,height,pix_fmt,time_base,avg_frame_rate,color_space,color_range,sample_aspect_ratio:packet=pts","-of","json",path],
    {maxBuffer:128*1024*1024,encoding:"utf8"}));
  const v=data.streams[0],packets=data.packets??[];
  if(!v||v.codec_name!=="h264"||packets.length!==count)throw Error("Chapter frame count or codec mismatch "+basename(path)+" "+packets.length+"/"+count);
  const [a,b]=v.time_base.split("/").map(Number),step=fpsDen*b/(fpsNum*a);
  const pts=packets.map(p=>Number(p.pts)).sort((x,y)=>x-y);
  if(!(step>=1)||pts.some((t,i)=>!Number.isFinite(t)||Math.abs(t-i*step)>1||i&&t<=pts[i-1]))
    throw Error("Chapter timestamps do not match "+rate+" fps in "+basename(path));
  return [v.width,v.height,v.pix_fmt,v.time_base,v.color_space,v.color_range,v.sample_aspect_ratio];
};
const video=[],chapters=[];
let frames=0,format;
for(const [index,c] of list.entries()){
  if(!!c.project===!!c.video)throw Error("Choose project or video in chapter "+(index+1));
  let path,meta;
  if(c.project){
    const project=file(c.project,"dir");
    path=join(project,"out","chapter.mp4");
    if(path===output)throw Error("Output cannot overwrite chapter.mp4");
    const args=[join(import.meta.dirname,"dom-render.mjs"),project,"--export","--cursor-edges","--out",path,"--fps",rate];
    for(const [key,value] of Object.entries({ratio:plan.ratio,width:plan.width,height:plan.height,crf:plan.crf,
      workers:opts.workers,entry:c.entry,changed:c.changed,host:c.host&&file(c.host),
      "host-box":c.hostBox,"host-mask":c.hostMask&&file(c.hostMask)}))
      if(value!=null)args.push("--"+key,String(value));
    if(opts["4k"])args.push("--4k");
    if(opts.reuse)args.push("--reuse");
    if(video.includes(path))throw Error("Each project needs a separate chapter directory");
    meta=JSON.parse(execFileSync(process.execPath,args,{encoding:"utf8",timeout:48*HOUR,maxBuffer:32*1024*1024}));
  }else path=file(c.video);
  if(path===output||/[\n\r]/.test(path))throw Error("Unsafe chapter path");
  const count=c.frames??meta?.frames;
  if(!Number.isSafeInteger(count)||count<1)throw Error("Expected positive frames for chapter "+(index+1));
  const info=inspect(path,count);
  if(format&&String(info)!==String(format))throw Error("Incompatible chapter resolution, time base or pixel format");
  format=info;
  chapters.push({startFrame:frames,frames:count,video:path,project:c.project?file(c.project,"dir"):undefined,
    entry:meta?.entry,stageWidth:meta?.stageWidth,stageHeight:meta?.stageHeight,segments:meta?.segments,upscaled:meta?.upscaled,
    cursorEdges:meta?.cursorEdges});
  video.push(path);frames+=count;
  console.error("第 "+(index+1)+" 章已核对 "+count+" 帧");
}
const tx=transaction();
try{
  const concat=tx.temp(output+".txt"),temp=tx.temp(output),receipt=tx.temp(side);
  writeFileSync(concat,chapters.map(c=>"file '"+c.video.replaceAll("'","'\\''")+"'\nduration "+(c.frames*fpsDen/fpsNum).toFixed(9)+"\n").join(""));
  const cmd=["-v","error","-y","-f","concat","-safe","0","-i",concat];
  for(const path of audio)cmd.push("-i",path);
  cmd.push("-map","0:v:0","-c:v","copy","-video_track_timescale",String(fpsNum));
  if(audio.length){
    const sample=n=>Math.round(n*48000*fpsDen/fpsNum);
    const graph=audio.map((_,i)=>{
      const c=chapters[i],n=plan.audio?sample(frames):sample(c.startFrame+c.frames)-sample(c.startFrame);
      return "["+(i+1)+":a:0]aresample=48000,aformat=channel_layouts=stereo,apad,atrim=end_sample="+n+",asetpts=N/SR/TB[a"+i+"]";
    });
    graph.push(audio.map((_,i)=>"[a"+i+"]").join("")+"concat=n="+audio.length+":v=0:a=1[mix]");
    cmd.push("-filter_complex",graph.join(";"),"-map","[mix]","-c:a","aac","-b:a","192k");
  }else cmd.push("-an");
  cmd.push("-movflags","+faststart",temp);
  execFileSync("ffmpeg",cmd,{timeout:48*HOUR});
  inspect(temp,frames);
  const result={mode:"chapters",out:output,receipt:side,frames,fpsNum,fpsDen,width:format[0],height:format[1],hasAudio:!!audio.length,
    sha256:assets.hash(temp),chapters};
  writeFileSync(receipt,JSON.stringify(result,null,2)+"\n");
  tx.publish(temp,output);tx.publish(receipt,side);tx.commit();
  console.log(JSON.stringify(result));
}finally{tx.close()}
