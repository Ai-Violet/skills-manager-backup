const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const forbidden=/(^|\/)(Mobile Documents|CloudStorage|iCloud Drive|Screen Studio Archive|Volumes|[^/]*\.icloud)(\/|$)/i;
const flags=require("./run.cjs").execFileSync;
const checked=new Map();
function checkPlaceholder(p,st){
 if(process.platform!=="darwin")return;
 const tag=[st.dev,st.ino,st.ctimeMs].join("/");
 if(checked.get(p)===tag)return;
 if(/dataless|offline/i.test(flags("/usr/bin/stat",["-f","%Sf",p],{encoding:"utf8"})))throw Error("Placeholder: "+p);
 checked.set(p,tag);
}
const canonical=p=>process.platform==='darwin'?p.replace(/^\/(tmp|var)(?=\/|$)/,'/private/$1'):p;
function local(base,file,kind='file'){
 const root=canonical(path.resolve(base)),full=canonical(path.resolve(base,file)),rel=path.relative(root,full);
 const portable=path.sep==='/'?full:full.split(path.sep).join('/');
 if(forbidden.test(portable)||path.isAbsolute(rel)||rel==='..'||rel.startsWith('..'+path.sep))throw Error('Outside local project');
 let p=path.parse(full).root,dev;
 for(const part of full.slice(p.length).split(path.sep).filter(Boolean)){
  p=path.join(p,part);
  const st=fs.lstatSync(p,{throwIfNoEntry:false});
  if(!st&&kind==='mkdir'){
   fs.mkdirSync(p);
   continue;
  }
  if(!st&&p===full&&kind==='output')return full;
  if(!st)throw Error('missing');
  if(st.isSymbolicLink()||dev!==undefined&&st.dev!==dev||
    !(p===full&&kind!=='dir'&&kind!=='mkdir'?st.isFile():st.isDirectory()))throw Error('Unsafe local path');
  checkPlaceholder(p,st);dev=st.dev;
 }
 return full;
}
// The server, dependency check and signature share this process. Never trust
// a digest supplied by the project or persisted by a previous invocation.
// POSIX ctime catches rewrites with restored mtime. On Windows ctime may
// describe creation instead, so keep the full read there.
const largeFiles=new Map();
const identity=s=>[s.dev,s.ino,s.birthtimeNs,s.size,s.mtimeNs,s.ctimeNs].join('/');
// Some Windows Node versions report dev=0 for stat(path), while fstat
// returns the volume ID. Reopen the path for each snapshot, keeping all
// identity fields and detecting both replacement and in-place modification.
function pathStat(p){
 if(process.platform!=='win32')return fs.statSync(p,{bigint:true});
 const fd=fs.openSync(p,'r');
 try{return fs.fstatSync(fd,{bigint:true})}finally{fs.closeSync(fd)}
}
function hash(p){
 if(typeof p==="string")p=canonical(path.resolve(p));
 const before=pathStat(p);
 const reuse=before.size>=4194304n&&process.platform!=='win32'&&before.ino&&before.ctimeNs;
 const key=identity(before);
 if(reuse&&largeFiles.get(p)?.key===key)return largeFiles.get(p).digest;
 const h=crypto.createHash('sha256'),buf=Buffer.allocUnsafe(reuse?1024*1024:65536),fd=fs.openSync(p,'r');
 try{
  for(let n;(n=fs.readSync(fd,buf));)h.update(buf.subarray(0,n));
  if(key!==identity(fs.fstatSync(fd,{bigint:true}))||key!==identity(pathStat(p)))
   throw Error('File changed while hashing: '+p);
  const digest=h.digest('hex');
  if(reuse)largeFiles.set(p,{key,digest});
  return digest;
 }finally{fs.closeSync(fd)}
}
const kit=require('./paths.cjs');
const extra=false;
function library(name='sound-library'){
 const read=root=>JSON.parse(fs.readFileSync(local(root,name+'/catalog.json'))).items;
 const items=read(kit);
 return extra&&fs.existsSync(extra)?items.concat(read(extra)):items;
}
const recording=(item,music=false)=>local(path.join(extra&&item.style?extra:kit,music?'music-library':'sound-library'),item.file);
module.exports={local,hash,library,recording,checkPlaceholder};
