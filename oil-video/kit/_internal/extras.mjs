// 安装包里多带的模块可以在几个固定的地方插一手，没带就什么都不发生。
// 只认自己安装目录里的；源码仓库里模块和底座并排放着，也认。
import {existsSync,readdirSync} from "node:fs";
import {dirname,join} from "node:path";
import {pathToFileURL} from "node:url";
import kitRoot from "./paths.cjs";
const install=dirname(kitRoot),shelf=dirname(install),repo=existsSync(join(shelf,"..","scripts","build-edition.mjs"));
const found=[install,...(repo?[shelf]:[])].flatMap(d=>readdirSync(d,{withFileTypes:true}).filter(e=>e.isDirectory()&&!e.name.startsWith(".")).map(e=>join(d,e.name))).filter(d=>existsSync(join(d,"hooks.mjs")));
export const extraCommand=name=>/^[a-z-]+$/.test(name??"")?found.map(d=>join(d,"bin",name+".mjs")).find(f=>existsSync(f)&&dirname(dirname(f)).endsWith(name))??null:null;
export async function extra(name,...args){
  for(const d of found){const m=await import(pathToFileURL(join(d,"hooks.mjs")).href);if(m[name]){const r=await m[name](...args);if(r!==undefined&&r!==null)return r}}
}
