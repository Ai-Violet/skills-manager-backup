// 精细抠图：BEN2 模型在 Chrome 里跑，有显卡用显卡，没有就用处理器。三个系统都一样。
// 模型和运行文件第一次用到时才下载，放在用户自己的目录里，更新 Skill 不用重下。
import {createHash} from "node:crypto";
import {createReadStream,existsSync,mkdirSync,openSync,closeSync,readFileSync,renameSync,rmSync,statSync,writeFileSync,createWriteStream} from "node:fs";
import http from "node:http";
import {homedir} from "node:os";
import {join,resolve} from "node:path";
import {once} from "node:events";
import {setTimeout as wait} from "node:timers/promises";
import {launchMutedChrome} from "./chrome-muted.mjs";

export const modelHome=()=>resolve(process.env.OIL_VIDEO_MODELS_DIR||join(homedir(),".oil-video","models"));
const ort="1.31.1",web=f=>[`https://registry.npmmirror.com/onnxruntime-web/${ort}/files/dist/${f}`,`https://cdn.jsdelivr.net/npm/onnxruntime-web@${ort}/dist/${f}`];
// 国内源在前，原站在后，两边是同一份，下完都核对哈希
const FILES=[
  {name:"ben2-fp16.onnx",size:219121675,sha:"dfdc25f421f32a0d1268e0f2ff2153d340e8f1d52d3dd16f5dc33c1ce85cedf1",from:["https://www.modelscope.cn/models/onnx-community/BEN2-ONNX/resolve/e3e506ab9269a2a85f537a3d3bc5169b6a9fc992/onnx/model_fp16.onnx","https://huggingface.co/onnx-community/BEN2-ONNX/resolve/c552aa82688edce09f0ac9d2e31ad53d9d629010/onnx/model_fp16.onnx"]},
  {name:`ort-${ort}.webgpu.min.mjs`,size:70742,sha:"329cd956772397a1aedd668e911195d39afefb182f6fc14aafa4f08ac8d8f379",from:web("ort.webgpu.min.mjs")},
  {name:`ort-${ort}.asyncify.mjs`,size:53457,sha:"59cf781530e1a16df2a291d78798e3ec1152467edaec402d6f9599d85047c302",from:web("ort-wasm-simd-threaded.asyncify.mjs")},
  {name:`ort-${ort}.asyncify.wasm`,size:28747738,sha:"ca319e9539cd0f1e291cf56074760121eaf39650f5dbf84b6e52c07f4b2944ec",from:web("ort-wasm-simd-threaded.asyncify.wasm")}
];
const say=t=>console.error(t),mb=n=>Math.round(n/1e6)+" MB";
const digest=async f=>{const h=createHash("sha256");for await(const b of createReadStream(f))h.update(b);return h.digest("hex")};
const ready=f=>{try{return statSync(join(modelHome(),f.name)).size===f.size}catch{return false}};
export const modelReady=()=>FILES.every(ready);

async function pull(f,url,part){
  let have=existsSync(part)?statSync(part).size:0;if(have>f.size){rmSync(part);have=0}
  if(have<f.size){
    const stop=new AbortController();let timer;const alive=()=>{clearTimeout(timer);timer=setTimeout(()=>stop.abort(Error("30 秒没有动静")),30000)};
    alive();
    try{
      const r=await fetch(url,{headers:{"User-Agent":"OilVideo (local media CLI)",...(have?{Range:`bytes=${have}-`}:{})},signal:stop.signal});
      if(!r.ok)throw Error("HTTP "+r.status);if(have&&r.status!==206)have=0;
      const out=createWriteStream(part,{flags:have?"a":"w"});let told=Math.floor(have/f.size*4),failed;out.on("error",e=>failed=e);
      try{for await(const b of r.body){alive();if(failed)throw failed;have+=b.length;if(have>f.size)throw Error("比该有的大");if(!out.write(b))await once(out,"drain");const q=Math.floor(have/f.size*4);if(f.size>5e7&&q>told){told=q;say(`下载 ${q*25}%`)}}}
      finally{out.end();if(!failed)await once(out,"close").catch(()=>{})}
      if(failed)throw failed;
    }finally{clearTimeout(timer)}
  }
  if(statSync(part).size!==f.size)throw Error("没下完");
  if(await digest(part)!==f.sha){rmSync(part);throw Error("内容对不上，丢掉了")}
}
const running=pid=>{try{process.kill(pid,0);return true}catch(e){return e.code==="EPERM"}};
export async function ensureModel(){
  if(modelReady())return;
  if(process.env.OIL_VIDEO_NO_DOWNLOAD)throw Error("抠图模型还没下载，这次设了不下载");
  const home=modelHome(),lock=join(home,".downloading");mkdirSync(home,{recursive:true});
  // 两个任务同时要，只下一份，另一个等着
  for(let told=false;;){
    try{const fd=openSync(lock,"wx");writeFileSync(fd,String(process.pid));closeSync(fd);break}
    catch(e){if(e.code!=="EEXIST")throw e;let pid=NaN,old=0;try{pid=Number(readFileSync(lock,"utf8"));old=Date.now()-statSync(lock).mtimeMs}catch{continue}
      if(pid?!running(pid):old>10000){rmSync(lock,{force:true});continue}
      if(!told){say("另一个任务正在下载抠图模型，等它下完");told=true}await wait(1000)}
  }
  try{
    const todo=FILES.filter(f=>!ready(f));if(!todo.length)return;
    say(`第一次用精细抠图，要下载 ${mb(todo.reduce((s,f)=>s+f.size,0))}，只下这一次，存在 ${home}。断了再跑一遍会接着下`);
    for(const f of todo){
      const part=join(home,f.name+".part"),why=[];let ok=false;
      for(const url of f.from){try{await pull(f,url,part);renameSync(part,join(home,f.name));ok=true;break}catch(e){why.push(new URL(url).hostname+"："+(e.cause?.code??e.message))}}
      if(!ok)throw Error("抠图模型没下下来（"+why.join("；")+"）。网络好了再跑一遍，会接着下");
    }
  }finally{rmSync(lock,{force:true})}
}

const page=`<!doctype html><meta charset="utf-8"><body><script type="module">
import * as ort from "/ort.mjs";
ort.env.wasm.wasmPaths={mjs:"/ort.asyncify.mjs",wasm:"/ort.wasm"};ort.env.wasm.numThreads=Math.max(1,Math.min(4,navigator.hardwareConcurrency>>1));ort.env.logLevel="error";
let session;
window.openModel=async ep=>{if(ep==="webgpu"){const a=await navigator.gpu?.requestAdapter();if(!a?.features.has("shader-f16"))throw Error("这台机器的显卡用不上")}session=await ort.InferenceSession.create("/model.onnx",{executionProviders:[ep],graphOptimizationLevel:"all"});return true};
// 整张图缩成 1024 见方送进去，出来一张同样大小的灰度蒙版
window.cut=async pick=>{
  const im=new Image;im.src="/photo";await im.decode();const N=1024,n=N*N,c=new OffscreenCanvas(N,N),g=c.getContext("2d",{willReadFrequently:true});g.imageSmoothingQuality="high";g.fillStyle="#fff";g.fillRect(0,0,N,N);g.drawImage(im,0,0,N,N);
  const d=g.getImageData(0,0,N,N).data,x=new Float32Array(3*n),M=[.485,.456,.406],V=[.229,.224,.225];for(let i=0;i<n;i++)for(let q=0;q<3;q++)x[q*n+i]=(d[i*4+q]/255-M[q])/V[q];
  const out=(await session.run({[session.inputNames[0]]:new ort.Tensor("float32",x,[1,3,N,N])}))[session.outputNames.at(-1)],a=Float32Array.from(await out.getData());
  // 一块一块分开数：零星的碎块不要；点了名就只留那一块
  const lab=new Int32Array(n),size=[0];for(let s=0;s<n;s++){if(lab[s]||a[s]<=.12)continue;const id=size.length,q=[s];let m=0;lab[s]=id;while(q.length){const i=q.pop(),X=i%N;m++;for(const [j,ok] of [[i-1,X>0],[i+1,X<N-1],[i-N,i>=N],[i+N,i<n-N]])if(ok&&!lab[j]&&a[j]>.12){lab[j]=id;q.push(j)}}size.push(m)}
  const top=Math.max(...size);if(top<n*.002)return {none:true};let keep=0;
  if(pick){const X=pick[0]/100*N,Y=pick[1]/100*N;let best=1e9;for(let i=0;i<n;i++)if(lab[i]&&size[lab[i]]>top*.02){const e=Math.hypot(i%N-X,(i/N|0)-Y);if(e<best){best=e;keep=lab[i]}}if(best>N*.12)return {missed:true}}
  const md=g.createImageData(N,N);for(let i=0;i<n;i++){const v=!lab[i]?(a[i]<=.02?0:a[i]):(keep?lab[i]===keep:size[lab[i]]>=top*.012)?a[i]:0;md.data.set([v*255,v*255,v*255,255],i*4)}g.putImageData(md,0,0);
  const u=new Uint8Array(await (await c.convertToBlob({type:"image/png"})).arrayBuffer());let s="";for(let i=0;i<u.length;i+=8192)s+=String.fromCharCode(...u.subarray(i,i+8192));return {png:btoa(s)}};
window.good=1;
</script>`;
// 给一张照片，还一张蒙版（data 地址）。pick 是主体中心的百分比
export async function fineMask(bytes,type,{pick}={}){
  await ensureModel();
  const home=modelHome(),on={"/model.onnx":["application/octet-stream",0],"/ort.mjs":["text/javascript",1],"/ort.asyncify.mjs":["text/javascript",2],"/ort.wasm":["application/wasm",3]};
  const server=http.createServer((q,r)=>{
    const head={"cross-origin-opener-policy":"same-origin","cross-origin-embedder-policy":"require-corp","cache-control":"no-store"},hit=on[q.url];
    if(q.url==="/")return r.writeHead(200,{...head,"content-type":"text/html"}).end(page);
    if(q.url==="/photo")return r.writeHead(200,{...head,"content-type":type}).end(bytes);
    if(!hit)return r.writeHead(404).end();
    r.writeHead(200,{...head,"content-type":hit[0],"content-length":FILES[hit[1]].size});createReadStream(join(home,FILES[hit[1]].name)).on("error",()=>r.destroy()).pipe(r);
  }).listen(0,"127.0.0.1");
  await once(server,"listening");
  // 算一张可以很久，浏览器打开不行：没开起来就再开一次
  const start=()=>launchMutedChrome([],{patience:600000});let b;
  try{
    b=await start().catch(start);let last;
    for(const ep of process.env.OIL_VIDEO_MATTING==="cpu"?["wasm"]:["webgpu","wasm"]){
      try{
        await b.call("Page.navigate",{url:`http://127.0.0.1:${server.address().port}/`});
        for(let i=0;!await b.evaluate("window.good===1").catch(()=>false);i++){if(i>150)throw Error("页面没打开");await wait(100)}
        if(ep==="wasm")say("没用上显卡，改用处理器算，一张大约半分钟");
        const t=Date.now();await b.evaluate(`openModel("${ep}")`);const r=await b.evaluate(`cut(${JSON.stringify(pick??null)})`);
        return r.png?{mask:"data:image/png;base64,"+r.png,by:ep==="webgpu"?"显卡":"处理器",seconds:+((Date.now()-t)/1000).toFixed(1)}:r;
      }catch(e){last=e}
    }
    throw last;
  }finally{await b?.close();server.close();server.closeAllConnections?.()}
}
