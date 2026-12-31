// Is there a newer Pro? Asked at most once a day, by a process of its own, so no command waits for it.
// It downloads the public version list and sends nothing about the user, the project or this install.
// Of the answer only a version number is kept. Any trouble is silent. OIL_NO_UPDATE_CHECK=1 turns it off.
import {existsSync,mkdirSync,readFileSync,renameSync,writeFileSync,writeSync} from "node:fs";
import {homedir} from "node:os";
import {join,resolve} from "node:path";
import run from "./run.cjs";
import {isMain} from "./is-main.mjs";
const URL_="https://video.oiloil.org/api/store/versions",NAME="oil-video-pro",DAY=864e5;
const valid=v=>typeof v==="string"&&/^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(v);
const newer=(a,b)=>{const [x,y]=[a,b].map(v=>v.split(".").map(Number)),i=x.findIndex((n,i)=>n!==y[i]);return i>=0&&x[i]>y[i]};
const file=()=>join(homedir(),".oil-video","update.json");
const load=()=>{try{const d=JSON.parse(readFileSync(file(),"utf8"));return d&&typeof d==="object"&&!Array.isArray(d)?d:{}}catch{return {}}};
const save=change=>{const f=file(),t=f+"."+process.pid;mkdirSync(join(f,".."),{recursive:true});writeFileSync(t,JSON.stringify({...load(),...change}));renameSync(t,f)};
// The free edition is updated by the tool that installed it and is not in the list. A checkout is not an install.
function installed(){
  const root=resolve(import.meta.dirname,"../..");
  if(process.env.OIL_NO_UPDATE_CHECK||existsSync(join(root,".git")))return null;
  const head=readFileSync(join(root,"SKILL.md"),"utf8").split(/^---\s*$/m)[1]??"",v=/^\s+version:\s*"?([\d.]+)"?\s*$/m.exec(head)?.[1];
  return new RegExp(`^name:\\s*"?${NAME}"?\\s*$`,"m").test(head)&&valid(v)?v:null;
}
// Called when a command starts. The day is taken before asking, so a failure is not tried again until tomorrow.
export function ask(){
  try{
    if(!installed())return;
    const age=Date.now()-load().asked;if(age>=0&&age<DAY)return;
    save({asked:Date.now()});
    run.spawn(process.execPath,[import.meta.filename],{limit:0,detached:true,windowsHide:true,stdio:"ignore",env:{...process.env,NODE_USE_ENV_PROXY:"1"}}).on("error",()=>{}).unref();
  }catch{/* never in the way of a film */}
}
// Called when a command that checks or delivers a film has succeeded. Each version is mentioned once.
export function tell(){
  try{
    const now=installed(),{latest,told}=load();
    if(!now||!valid(latest)||latest===told||!newer(latest,now))return;
    save({told:latest});
    writeSync(2,`\n有新版：Oil Video Pro ${latest}，现在用的是 ${now}。先把手上的活做完，在最后的回复里告诉用户一句，更新命令是 npx github:oil-oil/oil-cli update ${NAME} 。用户说更新才更新。\n`);
  }catch{/* same */}
}
if(isMain(import.meta)){
  // It outlives the command that started it, so it keeps its own limit.
  setTimeout(()=>process.exit(),8000).unref();
  try{
    const r=await fetch(process.env.OIL_VIDEO_VERSIONS_URL||URL_,{signal:AbortSignal.timeout(5000),headers:{"user-agent":"skill-update-check"}});
    const latest=r.ok?(await r.json())?.skills?.[NAME]?.latest:null;
    if(valid(latest))save({latest});
  }catch{/* no network, no answer, nonsense: ask again tomorrow */}
}
