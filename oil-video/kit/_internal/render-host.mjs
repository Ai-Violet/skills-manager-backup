import {dirname,basename,resolve} from "node:path";
import assets from "./local-assets.cjs";
import {execFileSync} from "./run.cjs";

const local=file=>assets.local(dirname(resolve(file)),basename(file));
export function hostLayer(opts,W,H,scale=1){
  if(!opts.host){
    if(opts["host-mask"]||opts["host-box"])throw Error("--host-box and --host-mask require --host");
    return null;
  }
  if(!opts.export||opts.draft||Number(opts.slow)!==1)throw Error("--host requires normal-speed --export");
  const path=local(opts.host),mask=opts["host-mask"]?local(opts["host-mask"]):null;
  const probe=JSON.parse(execFileSync("ffprobe",["-v","error","-select_streams","v:0","-show_entries","stream=width,height","-of","json",path],{encoding:"utf8"})).streams[0];
  if(!probe)throw Error("--host needs a video stream");
  const size=Math.max(2,2*Math.floor(Math.min(W,H)/8));
  if(opts["host-box"]!=null&&!/^\d+,\d+,\d+,\d+$/.test(opts["host-box"]))throw Error("Invalid --host-box");
  const box=opts["host-box"]?opts["host-box"].split(",").map(Number):[W-size,H-size,size,size];
  const [x,y,w,h]=box;
  if(box.length!==4||box.some(v=>!Number.isSafeInteger(v)||v<0||v*scale%2)||!w||!h||x+w>W||y+h>H)
    throw Error("--host-box expects x,y,width,height within the page and even output coordinates");
  return {path,mask,box:box.map(n=>n*scale),width:probe.width,height:probe.height,
    sha256:assets.hash(path),maskSha256:mask?assets.hash(mask):null};
}
export function checkHost(layer){
  if(layer&&(assets.hash(layer.path)!==layer.sha256||layer.mask&&assets.hash(layer.mask)!==layer.maskSha256))
    throw Error("Presenter or mask changed during render");
}
export function withHost(args,layer,pageFilter,hasAudio,start,rate){
  if(layer.paired)return layer.compose(args,pageFilter,start,rate);
  const host=hasAudio?2:1,[x,y,w,h]=layer.box;
  // Seek on the original timeline, including the shard offset. Map only the
  // explicit soundtrack. Audio in the presenter recording is never mixed in.
  if(start>0)args.push("-ss",start.toFixed(9));
  args.push("-i",layer.path);
  if(layer.mask)args.push("-i",layer.mask);
  const graph=[
    "[0:v]"+pageFilter+"[page]",
    "["+host+":v:0]fps="+rate+":start_time=0,scale="+w+":"+h+":force_original_aspect_ratio=increase,crop="+w+":"+h+",setsar=1,format=yuva420p[person]"
  ];
  if(layer.mask)graph.push("["+(host+1)+":v:0]scale="+w+":"+h+",format=gray[mask]","[person][mask]alphamerge[masked]");
  graph.push("[page]["+(layer.mask?"masked":"person")+"]overlay="+x+":"+y+":shortest=1:eof_action=endall,format=yuv420p[shown]");
  args.push("-filter_complex",graph.join(";"),"-map","[shown]");
  if(hasAudio)args.push("-map","1:a:0");
}
