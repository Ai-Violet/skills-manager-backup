#!/usr/bin/env node
import {musicLibrary,samples} from './audio-sources.cjs';
import fs from 'node:fs';
import {isMain} from './is-main.mjs';
import path from 'node:path';
import {parseArgs} from 'node:util';
import {local,hash,library} from './local-assets.cjs';
const usage=`node kit/oil.mjs assets add <PROJ> --id <id> --kind audio|image|video --file <project-relative-or-absolute> --role <role> --license <lic>
  [--layer product] [--author NAME] [--title TITLE] [--source URL] [--license-url URL] [--in SEC --out SEC] [--edits TEXT]
  [--verify verified|private|unverified] [--unused]
node kit/oil.mjs assets verify <PROJ> [--strict]
node kit/oil.mjs assets credits <PROJ> [--out path | --stdout] [--force] (default: CREDITS.md)
  Relative paths resolve inside PROJ. External absolute inputs are copied to PROJ/assets. Default verification status is unverified.
  Missing or changed files fail verification. --strict also fails on unverified items.
  Credits include verified final assets and catalog clips from out/audio-used.json.
  JSON stdout. Exit 0 success, 1 invalid input or verification failure.`;
function url(s){
 if(!s)return '';
 try{
  const u=new URL(s);
  if(!['https:','http:'].includes(u.protocol)||u.username||u.password||/[<>]|%2f/i.test(s))return '';
  // 指到哪一页的参数留下，令牌和统计用的去掉
  for(const k of [...u.searchParams.keys()])if(!/^(v|id|p|page|hl|lang)$/.test(k))u.searchParams.delete(k);
  u.hash='';
  return u.href.replaceAll('(','%28').replaceAll(')','%29');
 }catch{return ''}
}
function clean(s){
 return String(s??'').replace(/(?:https?:\/\/|[A-Za-z]:[\\/]|\/|~\/)[^\s]*/gi,'').replace(/[\r\n<>\[\]`*_]/g,' ').trim();
}
// The page asks for assets/a.png on every system. Windows writes assets\\a.png, also in lists made earlier.
export const slash=(p,sep=path.sep)=>sep==='\\'?String(p).replaceAll('\\','/'):p;
export const registered=(i,name,sep)=>slash(i.localPath,sep)===slash(name,sep);
const outside=rel=>slash(rel).startsWith('../')||path.isAbsolute(rel);
// An explicit project-local VO can fill a missing private entry:
// do not change existing rights, revive unused files, or import outside audio.
export function registerVoice(root,vo){
 const file=local(root,"assets.manifest.json","output");
 if(!fs.existsSync(file))return;
 const rel=path.relative(root,vo);
 if(path.isAbsolute(rel)||rel.split(path.sep)[0]==="..")return;
 const data=JSON.parse(fs.readFileSync(file,"utf8"));
 if(data.schemaVersion!==1||!Array.isArray(data.items))throw Error("Invalid manifest");
 if(!/\.(wav|aif|aiff|ogg|flac|m4a|mp3|opus|aac)$/i.test(rel)||data.items.some(i=>registered(i,rel)))return;
 const digest=hash(local(root,rel)),id="vo-"+digest.slice(0,16);
 if(data.items.some(i=>i.id===id||i.sha256===digest&&(i.usedInFinal===false||i.verifyStatus==="unverified")))return;
 run(["add",root,"--file="+rel,"--id",id,"--kind","audio","--role","vo","--license","本地原声，授权未核验","--verify","private"]);
}
function run(args=process.argv.slice(2)){
 const {values:o,positionals:[cmd,dir,...extra]}=parseArgs({args,allowPositionals:true,options:{
  ...Object.fromEntries('id kind file role layer license author title source license-url in out edits verify origin cut-of styled-of name query'.split(' ').map(k=>[k,{type:'string'}])),
  help:{type:'boolean',short:'h'},strict:{type:'boolean'},unused:{type:'boolean'},person:{type:'boolean'},force:{type:'boolean'},stdout:{type:'boolean'}
 }});
 if(o.help)return {usage};
 if(!dir||extra.length)throw Error(usage);
 const root=local(dir,'.','dir'),file=local(root,'assets.manifest.json','output');
 const read=p=>JSON.parse(fs.readFileSync(p,'utf8'));
 const data=fs.existsSync(file)?read(file):{schemaVersion:1,items:[]};
 if(data.schemaVersion!==1||!Array.isArray(data.items))throw Error('Invalid manifest');
 const {items}=data;
 if(cmd==='add'){
  const {id,kind,role,license,author='',title='',edits='',verify:verifyStatus='unverified'}=o;
  const inSec=Number(o.in??0),outSec=o.out==null?null:Number(o.out);
  if(!id||!role||!license||!o.file||items.some(i=>i.id===id)||!['audio','image','video'].includes(kind)||
    !['verified','private','unverified'].includes(verifyStatus)||!Number.isFinite(inSec)||inSec<0||
    outSec!==null&&(!Number.isFinite(outSec)||outSec<=inSec))throw Error('Invalid or duplicate asset');
  let p;
  if(path.isAbsolute(o.file)){
   p=local(path.dirname(o.file),path.basename(o.file));
   if(outside(path.relative(root,p))){
    const folder=path.join(root,'assets');
    if(!fs.existsSync(folder))fs.mkdirSync(folder);
    local(root,'assets','dir');
    const digest=hash(p),ext=path.extname(p);
    const dest=local(root,path.join('assets',digest+(/^[.][a-z0-9]{1,10}$/i.test(ext)?ext:'')),'output');
    if(!fs.existsSync(dest))fs.copyFileSync(p,dest,fs.constants.COPYFILE_EXCL);
    if(hash(dest)!==digest)throw Error('Copy failed verification');
    p=dest;
   }
  }else p=local(root,o.file);
  const item={id,kind,role,layer:o.layer,localPath:slash(path.relative(root,p)),sha256:hash(p),sourceUrl:url(o.source),author,title,license,
   licenseUrl:url(o['license-url']),acquiredAt:new Date().toISOString(),inSec,outSec,edits,usedInFinal:!o.unused,verifyStatus,origin:o.origin,cutOf:o['cut-of'],styledOf:o['styled-of'],name:o.name,query:o.query,person:o.person};
  items.push(item);
  const tmp=file+'.'+process.pid;
  fs.writeFileSync(tmp,JSON.stringify(data,null,2)+'\n',{flag:'wx'});fs.renameSync(tmp,file);
  return {ok:true,item};
 }
 if(cmd==='verify'){
  if(!fs.existsSync(file))throw Error('Missing assets.manifest.json');
  const errors=[],unverified=[];
  for(const i of items){
   const {id,localPath}=i;
   if(!['private','verified'].includes(i.verifyStatus))unverified.push(id);
   try{if(hash(local(root,localPath))!==i.sha256)errors.push({id,localPath,reason:'hash-mismatch'})}
   catch(e){errors.push({id,localPath,reason:e.message})}
  }
  return {ok:!errors.length&&!(o.strict&&unverified.length),errors,unverified};
 }
 if(cmd!=='credits')throw Error(usage);
 // logo 和产品截图没有许可可核，登记成 private，署名照样要写。别的 private 不写，回执里点名
 const used=items.filter(i=>i.usedInFinal!==false),shown=i=>i.verifyStatus==='verified'||i.verifyStatus==='private'&&(/logo|icon|screenshot|标志|图标|截图/i.test(i.role)||i.role==='capture'&&!!url(i.sourceUrl));
 const final=used.filter(shown),kept=used.filter(i=>i.verifyStatus==='private'&&!shown(i)).map(i=>i.id);
 if(fs.existsSync(path.join(root,'out'))){
  const used=local(root,'out/audio-used.json','output');
  if(fs.existsSync(used)){
   const catalog=library();
   for(const clip of read(used).clips){
    const c=(clip.role==="music"&&clip.catalogId?musicLibrary():catalog).find(c=>c.id===clip.catalogId&&c.sha256===clip.sha256);
    if(c&&!items.some(i=>i.sha256===c.sha256))final.push({...c,sourceUrl:c.sourceUrl||c.page,edits:clip.edits});
    else for(const i of final)if(i.sha256===clip.sha256)i.edits=[i.edits,clip.edits].filter(Boolean).join(' + ');
   }
  }
 }
 const markdown='# Credits\n\n'+[...new Set(final.map(i=>'- '+[clean(i.id),clean(i.title),clean(i.author),url(i.sourceUrl),clean(i.license),url(i.licenseUrl),clean(i.edits)].filter(Boolean).join(' · ')))].join('\n')+'\n';
 if(o.stdout && o.out!==undefined)throw Error('Choose --stdout or --out');
 if(!o.stdout){
  const out=o.out??'CREDITS.md';
  const dest=local(root,out,'output');
  if(o.force||dest===path.join(root,'CREDITS.md')){
   const tmp=dest+'.'+process.pid+'.tmp';
   fs.writeFileSync(tmp,markdown,{flag:'wx'});
   try{fs.renameSync(tmp,dest)}finally{fs.rmSync(tmp,{force:true})}
  }else fs.writeFileSync(dest,markdown,{flag:'wx'});
  if(o.out===undefined)return {ok:true,out,private:kept};
 }
 return {ok:true,markdown,private:kept};
}
export function coverage(root,{vo,premix,dependencies=[]}={}){
 root=local(root,".","dir");
 const file=local(root,"assets.manifest.json","output"),present=fs.existsSync(file);
 const data=present?JSON.parse(fs.readFileSync(file,"utf8")):{schemaVersion:1,items:[]};
 if(data.schemaVersion!==1||!Array.isArray(data.items))throw Error("Invalid manifest");
 const errors=[],used=[];
 for(const i of data.items){
   if(!["private","verified"].includes(i.verifyStatus)||!i.license||!i.role||!i.id)errors.push("unverified "+i.localPath);
   if(hash(local(root,i.localPath))!==i.sha256)errors.push("hash-mismatch "+i.localPath);
 }
 function record(name,kind,sha256,external=false){
   const match=data.items.find(i=>i.usedInFinal!==false&&i.kind===kind&&i.sha256===sha256&&(external||registered(i,name)));
   used.push({name,kind,sha256,registered:!!match});
   if(present&&!match)errors.push("unregistered "+kind+" "+name);
 }
 const cues=local(root,"cues.json","output");
 if(fs.existsSync(cues)){
   const spec=JSON.parse(fs.readFileSync(cues,"utf8")),ids=new Set([...library().map(x=>x.id),...samples.keys()]);
   for(const name of [spec.music?.file,...(spec.events??[]).map(e=>e.sample).filter(x=>!ids.has(x))]){
     if(name)record(name,"audio",hash(local(root,name)));
   }
 }
 for(const [role,input] of [["vo",vo],["premix",premix]])if(input){
   const p=local(path.dirname(path.resolve(input)),path.basename(input));
   const rel=path.relative(root,p);
   record(outside(rel)?"--"+role:slash(rel),"audio",hash(p),outside(rel));
 }
 for(const {name,sha256,media} of dependencies){
   if(name.startsWith("/__kit__/"))continue;
   const kind=/\.(mp4|mov|m4v|webm|mkv|avi)$/i.test(name)?"video":
     /\.(wav|aif|aiff|ogg|flac|m4a|mp3|opus|aac)$/i.test(name)?"audio":
     media||/\.(jpg|jpeg|png|gif|svg|webp|avif|bmp|ico|apng)$/i.test(name)?"image":null;
   if(kind)record(name,kind,sha256);
 }
 if(errors.length)throw Error("assets.manifest.json: "+errors.join(", "));
 return {status:present?"verified":"unverified",scope:"local media requests, VO, premix and cue files",used,
   uncovered:used.filter(i=>!i.registered).map(i=>i.name)};
}
if(isMain(import.meta))
try{const r=run();console.log(JSON.stringify(r));if(r.ok===false)process.exitCode=1}
catch(e){console.log(JSON.stringify({ok:false,error:e.message}));process.exitCode=1}
