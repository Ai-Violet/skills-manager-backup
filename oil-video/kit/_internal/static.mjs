import rootKit from "./paths.cjs";
import assets from "./local-assets.cjs";
import {createReadStream,statSync} from "node:fs";
import {sep,extname,relative} from "node:path";
const aliases=new Set("motion-kit events style stage-math camera-stage canvas-kit mechanics optics transitions craft-fx media-kit sketch authoring craft-ui webgl-bridge shots real real-models depth".split(" ").map(s=>s+".js"));
const publicFile=/^(?:oil-runtime\.js|tokens\.css|wallpapers\/[\w.-]+\.(?:jpg|json)|(?:music|sound)-library\/[\w.-]+\.(?:mp3|m4a|flac|json)|templates\/[\w.-]+\.(?:js|css|html|png|jpg|svg|json|webp|inc)|vendor\/three\.(?:core|module)\.min\.js)$/;
export function dependency(root,name){
  if(!name.startsWith("/__kit__/"))return assets.local(root,name,"output");
  const key=name.slice(9);
  if(!aliases.has(key)&&!publicFile.test(key))throw Error("private dependency");
  return assets.local(rootKit,aliases.has(key)?"_internal/"+key:key);
}
export function serveAsset(req,res,{root,entry,pathname,MIME,inputs}){
  const kit=pathname.startsWith("/__kit__/");
  const name=kit?pathname.slice(9):pathname==="/"?entry:pathname.slice(1);
  if(!name||name.includes("\\")||name.split("/").some(p=>!p||p.startsWith(".")||p.toLowerCase()==="_internal")||/\.map$/i.test(name))throw Error("private");
  const alias=kit&&aliases.has(name);
  if(kit&&!alias&&!publicFile.test(name))throw Error("private");
  const file=assets.local(kit?rootKit:root,alias?"_internal/"+name:name);
  if(!kit&&file.split(sep).some(part=>part.toLowerCase()==="_internal"))throw Error("private");
  const rel=relative(rootKit,file);
  if(!kit&&!rel.startsWith(".."+sep)&&!publicFile.test(rel))throw Error("private");
  if(inputs && inputs.trackDigests!==false){
    const key=kit?pathname:name;
    inputs.add(key);
    inputs.digests??=new Map();
    if(!inputs.digests.has(key))inputs.digests.set(key,assets.hash(file));
    if(!kit&&/^(image|video|audio)$/.test(req.headers["sec-fetch-dest"])){
      inputs.media??=new Set();inputs.media.add(name);
    }
  }
  const {size}=statSync(file);
  const type=MIME[extname(file)]||({".webp":"image/webp",".inc":"text/plain; charset=utf-8",".mp3":"audio/mpeg",".m4a":"audio/mp4",".flac":"audio/flac",".wav":"audio/wav"})[extname(file)]||"application/octet-stream";
  const range=req.method==="GET"&&/^bytes=[^,]+$/i.test(req.headers.range)?req.headers.range:null;
  let start=0,end=size-1;
  const headers={"content-type":type,"accept-ranges":"bytes","cache-control":"no-store"};
  // Required media must be imported into the project. This includes CSS
  // backgrounds, media feeds and fetch() sources drawn onto a canvas.
  if(inputs&&type.startsWith("text/html"))
    headers["content-security-policy"]="default-src 'self' data: blob: 'unsafe-inline' 'unsafe-eval'; object-src 'none'; base-uri 'self'";
  if(range!=null){
    const m=/^bytes=(\d*)-(\d*)$/i.exec(range);
    if(m&&m[1]){start=Number(m[1]);if(m[2])end=Math.min(end,Number(m[2]))}
    else if(m&&m[2])start=Math.max(0,size-Number(m[2]));
    else start=size;
    if(start>end||!Number.isSafeInteger(start)){
      res.writeHead(416,{"content-range":"bytes */"+size});res.end();return;
    }
    headers["content-range"]="bytes "+start+"-"+end+"/"+size;
  }
  res.writeHead(range?206:200,{...headers,"content-length":end-start+1});
  if(req.method==="HEAD"||!size)return res.end();
  const stream=createReadStream(file,{start,end});
  stream.on("error",e=>res.destroy(e));
  res.on("close",()=>stream.destroy());
  stream.pipe(res);
}
export function verifyInputs(root,inputs){
  return [...inputs].sort().map(name=>{
    const sha256=assets.hash(dependency(root,name));
    if(sha256!==inputs.digests.get(name))throw Error("Dependency changed during render: "+name);
    return {name,sha256,media:inputs.media?.has(name)??false};
  });
}
