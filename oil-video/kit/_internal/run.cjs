// Every outside program is started from here, for two reasons.
// 1. On macOS a program started synchronously and fed through a pipe sometimes never hears that its
//    input has ended. It waits, node waits, and nothing moves again. Input goes in as a file instead.
// 2. Nothing may wait forever. Past its limit a program is stopped, with whatever it started, and the
//    error says which one it was.
require("./patient.cjs");
const cp=require("node:child_process"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),{promisify}=require("node:util");
const MIN=60000,HOUR=60*MIN,LIMIT={ffprobe:5*MIN,ffmpeg:30*MIN,node:60*MIN,stat:MIN,which:MIN,ruby:MIN,sips:5*MIN};
const nameOf=cmd=>cmd===process.execPath?"node":path.basename(String(cmd)).replace(/\.exe$/i,"");
// OIL_VIDEO_TIMEOUT_SEC replaces every limit, for a very slow machine.
const limit=(cmd,o)=>Number(process.env.OIL_VIDEO_TIMEOUT_SEC)*1000||o.timeout||LIMIT[nameOf(cmd)]||30*MIN;
const span=ms=>ms>=MIN?Math.round(ms/MIN)+" 分钟":Math.round(ms/100)/10+" 秒";
const late=(cmd,args,ms)=>{
  const script=nameOf(cmd)==="node"&&args.find(a=>/\.[cm]?js$/.test(a)),name=script?path.basename(script):nameOf(cmd);
  return `${name} 运行 ${span(ms)}还没有结束，已经停掉。重跑一次通常就好；机器很慢时，用环境变量 OIL_VIDEO_TIMEOUT_SEC 放宽上限（秒）`;
};
// A stopped node script leaves its browser and encoder behind unless they are stopped too.
function killTree(pid){
  const all=[pid];
  try{
    if(process.platform==="win32"){cp.spawnSync("taskkill",["/pid",String(pid),"/T","/F"],{stdio:"ignore",timeout:10000});return}
    const rows=cp.spawnSync("ps",["-A","-o","pid=,ppid="],{encoding:"utf8",stdio:["ignore","pipe","ignore"],timeout:10000}).stdout.trim().split("\n").map(l=>l.trim().split(/\s+/).map(Number));
    for(let i=0;i<all.length;i++)for(const [p,parent] of rows)if(parent===all[i]&&!all.includes(p))all.push(p);
  }catch{/* the program itself is still stopped below */}
  for(const p of all)try{process.kill(p,"SIGKILL")}catch{/* already gone */}
}
// The file is unlinked as soon as it is open, so nothing stays behind even if this process is killed.
function asFile(input){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"oil-in-")),file=path.join(dir,"input");
  const drop=()=>fs.rmSync(dir,{recursive:true,force:true});
  try{
    fs.writeFileSync(file,input);const fd=fs.openSync(file,"r");
    if(process.platform!=="win32")drop();
    return {fd,done(){fs.closeSync(fd);drop()}};
  }catch(e){drop();throw e}
}
function spawnSync(cmd,args=[],options={}){
  const {input,...o}=options,ms=limit(cmd,o),fed=input==null?null:asFile(input);
  const io=typeof o.stdio==="string"?[o.stdio,o.stdio,o.stdio]:[...(o.stdio??["pipe","pipe","pipe"])];
  if(fed)io[0]=fed.fd;else if(io[0]==="pipe"||io[0]==null)io[0]="ignore";
  try{
    const r=cp.spawnSync(cmd,args,{...o,stdio:io,timeout:ms,killSignal:"SIGKILL"});
    if(r.error?.code==="ETIMEDOUT")r.error=Object.assign(Error(late(cmd,args,ms)),{code:"ETIMEDOUT"});
    return r;
  }finally{fed?.done()}
}
// Same results and errors as node's own.
function execFileSync(cmd,args=[],options={}){
  const r=spawnSync(cmd,args,options);
  if(!options.stdio&&r.stderr?.length)process.stderr.write(r.stderr);
  if(r.error)throw Object.assign(r.error,{status:r.status,signal:r.signal,stdout:r.stdout,stderr:r.error.code==="ETIMEDOUT"?r.error.message:r.stderr});
  if(r.status!==0)throw Object.assign(Error("Command failed: "+[cmd,...args].join(" ")+(r.stderr?.length?"\n"+r.stderr:"")),{status:r.status,signal:r.signal,pid:r.pid,stdout:r.stdout,stderr:r.stderr});
  return r.stdout;
}
// Watches a running program. Pass limit:0 when the caller watches it itself.
function spawn(cmd,args=[],options={}){
  const {limit:own,...o}=options,child=cp.spawn(cmd,args,o);
  if(own===0)return child;
  const ms=limit(cmd,{timeout:own}),timer=setTimeout(()=>{console.error(late(cmd,args,ms));if(child.pid)killTree(child.pid)},ms);
  timer.unref();child.once("close",()=>clearTimeout(timer));child.once("error",()=>clearTimeout(timer));
  return child;
}
const execFile=promisify((cmd,args,options,done)=>{
  if(typeof options==="function"){done=options;options={}}
  const {timeout,...o}=options??{},ms=limit(cmd,{timeout});let over=false;
  const child=cp.execFile(cmd,args,o,(error,stdout,stderr)=>{
    clearTimeout(timer);
    if(over)error=Object.assign(Error(late(cmd,args,ms)),{code:"ETIMEDOUT",stdout,stderr:late(cmd,args,ms)});
    else if(error)Object.assign(error,{stdout,stderr});
    done(error,{stdout,stderr});
  });
  const timer=setTimeout(()=>{over=true;killTree(child.pid)},ms);
});
module.exports={spawnSync,execFileSync,spawn,execFile,killTree,MIN,HOUR};
