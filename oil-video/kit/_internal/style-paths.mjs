// Where styles live. The user's own folder is outside the install, so updates never touch it.
import {createHash} from "node:crypto";
import {existsSync,readFileSync,readdirSync,realpathSync} from "node:fs";
import {homedir} from "node:os";
import {basename,dirname,join,resolve,sep} from "node:path";
import kitRoot from "./paths.cjs";

const install=dirname(kitRoot),shelf=dirname(install);
export const userStyles=()=>resolve(process.env.OIL_VIDEO_STYLES_DIR||join(homedir(),".oil-video","styles"));
const isStyle=dir=>existsSync(join(dir,"style.tokens.json"));
const children=dir=>{
  try{return readdirSync(dir,{withFileTypes:true}).filter(e=>e.isDirectory()&&!e.name.startsWith(".")).map(e=>join(dir,e.name)).filter(isStyle)}
  catch{return []}
};
// Official folder used by validate-all: bundled styles, else the folder next to the kit.
export const officialStyles=()=>children(join(install,"styles")).length?join(install,"styles"):join(shelf,"oil-video-styles");
export const isOfficial=dir=>{const root=officialStyles();return existsSync(root)&&realpathSync(dirname(dir))===realpathSync(root)};
// First match wins. Styles installed one by one sit directly beside the kit.
export function findStyles(){
  return [["自建",children(userStyles())],["安装包内",children(join(install,"styles"))],
    ["并列目录",[...children(join(shelf,"oil-video-styles")),...children(shelf)]]]
    .flatMap(([from,dirs])=>dirs.map(dir=>({id:basename(dir),from,dir})));
}
const content=dir=>createHash("sha256").update(["style.tokens.json","VIDEO_STYLE.md"].map(f=>{try{return readFileSync(join(dir,f),"utf8")}catch{return ""}}).join("\0")).digest("hex");
export function listStyles(){
  const seen=new Map();
  return findStyles().map(found=>{
    const {name,nameEn,aliases}=names(found.dir),s={...found,name,nameEn,aliases},used=seen.get(s.id);
    if(!used){seen.set(s.id,s);return {...s,used:true,...(s.from!=="自建"&&names(s.dir).byDefault?{default:true}:{})}}
    return {...s,used:false,same:content(used.dir)===content(s.dir)};
  });
}
// The look a film gets when nobody named one. Null when no such style is inside this edition.
export const defaultStyle=()=>findStyles().find(s=>s.from!=="自建"&&names(s.dir).byDefault)?.dir??null;
// What people call a style: its shown names, and older or everyday names it answers to.
const plain=s=>String(s).toLowerCase().replace(/[\s「」"']/g,"").replace(/风格$/,"");
function names(dir){
  try{const {title,name,isDefault,gallery:g={}}=JSON.parse(readFileSync(join(dir,"style.tokens.json"),"utf8"));
    return {byDefault:isDefault===true,name:g.name??title??name,nameEn:g.nameEn,aliases:g.aliases??[],all:[g.name,g.nameEn,title,name,...(g.aliases??[])].filter(Boolean).map(plain)}}
  catch{return {all:[]}}
}
// Names that are no longer a style of their own. Asking for one is answered, not refused.
const MERGED=[{names:["cursor-story","会演的光标","Acting Cursor","光标来演","光标讲故事","光标动画"],say:"「会演的光标」已并入各风格，不再单独一套。选一套带光标的风格照常做，光标自己就会叼走、甩开、点一下和扫过。这次没有套用风格"}];
export const mergedStyle=value=>bare(value)&&!isStyle(resolve(value))&&!listStyles().some(s=>s.id===value||names(s.dir).all.includes(plain(value)))?MERGED.find(m=>m.names.some(n=>plain(n)===plain(value)))?.say??null:null;
const bare=value=>!/[\\/]/.test(value)&&value!=="."&&value!=="..";
// A path stays a path. A plain name is looked up, and a real clash is said out loud.
export function resolveStyle(value,warn=text=>console.error(text)){
  if(!bare(value)||isStyle(resolve(value)))return resolve(value);
  const all=listStyles(),exact=all.filter(s=>s.id===value),id=exact[0]?.id??all.find(s=>names(s.dir).all.includes(plain(value)))?.id;
  const hits=all.filter(s=>s.id===id);
  if(!hits.length)throw Error("找不到风格「"+value+"」。可用："+(all.filter(s=>s.used).map(s=>s.id+"（"+names(s.dir).name+"）").join("、")||"无")+"。自建风格放在 "+userStyles());
  const others=hits.slice(1).filter(s=>!s.same);
  if(others.length)warn("有 "+(others.length+1)+" 个不同的风格都叫「"+value+"」，这次用"+hits[0].from+"的 "+hits[0].dir+"。没用到："+
    others.map(s=>s.from+" "+s.dir).join("；")+"。要换就把 --style 写成完整路径。");
  return hits[0].dir;
}
// New styles go to the user's folder unless a path is given.
export function newStyleDir(value,name){
  const id=value&&bare(value)?value:name,dir=value&&!bare(value)?resolve(value):join(userStyles(),id??"");
  if(!id&&!value)throw Error("Missing argument or --name");
  if((dir+sep).startsWith(install+sep))throw Error("别把自建风格放进安装目录，更新时会被清掉。省略目录即可，默认建到 "+userStyles());
  const official=findStyles().find(s=>s.id===basename(dir)&&s.from!=="自建"&&s.dir!==dir);
  if(official)throw Error("「"+basename(dir)+"」已是官方风格的名字，请换一个，免得以后分不清");
  return dir;
}
