// 把做好的网页在用户眼前打开。画布和素材库共用这一份。
import {existsSync} from "node:fs";
import {pathToFileURL} from "node:url";
import run from "./run.cjs";
import {browserPath} from "./chrome-muted.mjs";

// 在用户眼前打开。打不开不算错，把原因说清楚就行
function blocked(){
  const e=process.env;if(e.OIL_NO_OPEN&&e.OIL_NO_OPEN!=="0")return "OIL_NO_OPEN 关掉了";if(e.CI&&e.CI!=="false")return "自动任务里没有人看";
  if(e.SSH_CONNECTION||e.SSH_TTY)return "这是远程连接";if(process.platform==="linux"&&!e.DISPLAY&&!e.WAYLAND_DISPLAY)return "这台机器没有图形界面";return "";
}
// Windows 的 .html 关联不可靠，常会弹出“选取应用”，所以直接用出片时找得到的 Chrome 或 Edge。都没有才交给系统。
export function opener(page,platform=process.platform,env=process.env,exists=existsSync){
  if(platform==="darwin")return {cmd:"open",args:[page]};
  if(platform!=="win32")return {cmd:"xdg-open",args:[page]};
  const url=pathToFileURL(page).href;
  try{return {cmd:browserPath(platform,env,exists,false),args:[url],stays:true}}catch{return {cmd:"rundll32",args:["url.dll,FileProtocolHandler",url],unsure:true}}
}
export function showPage(page){
  const why=blocked();if(why)return why;const {cmd,args,stays,unsure}=opener(page),failed="浏览器没有打开";
  // 浏览器会一直开着，不能等它结束
  if(stays){const c=run.spawn(cmd,args,{limit:0,detached:true,stdio:"ignore"});c.on("error",()=>{});c.unref();return c.pid?"":failed}
  const r=run.spawnSync(cmd,args,{stdio:"ignore",timeout:10000});return r.error||r.status!==0?failed:unsure?"没找到 Chrome 或 Edge，交给系统打开了，可能只弹出一个选应用的框":"";
}
