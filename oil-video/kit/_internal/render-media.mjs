// Installed before page scripts. Chromium can hold all HTTP/1.1 connections
// open for paused videos. Release those requests before warming short clips.
export function installMedia(){
  const urls=new Map(),sources=new WeakMap();
  const blob=Response.prototype.blob,create=URL.createObjectURL;
  Response.prototype.blob=async function(...args){
    const bytes=await blob.apply(this,args);
    if(this.status===200&&this.url.startsWith(location.origin+"/"))sources.set(bytes,this.url);
    return bytes;
  };
  URL.createObjectURL=function(value){
    const url=create.call(URL,value);
    if(sources.has(value))urls.set(url,sources.get(value));
    return url;
  };
  window.__oilSource=url=>urls.get(url)??url;
  const stats=window.__oilPreload={files:0,bytes:0,restored:0};
  async function warm(){
    const groups=new Map();
    for(const v of document.querySelectorAll("video[src]")){
      if(!v.src.startsWith(location.origin+"/")||v.autoplay||!v.paused||v.srcObject||v.src.includes("#")||v.querySelector("source,track"))continue;
      if(!groups.has(v.src))groups.set(v.src,[]);
      groups.get(v.src).push({v,src:v.getAttribute("src"),time:v.currentTime});
    }
    if([...groups.values()].flat().length<6)return;
    for(const rows of groups.values())for(const {v} of rows){v.removeAttribute("src");v.load()}
    const queue=[...groups],limit=128*1024*1024;
    await Promise.all(Array.from({length:3},async()=>{
      while(queue.length){
        const [url,rows]=queue.shift();
        let replacement;
        try{
          const response=await fetch(url,{signal:AbortSignal.timeout(8000)}),size=Number(response.headers.get("content-length"));
          if(!response.ok||!size||size>48*1024*1024||stats.bytes+size>limit){await response.body?.cancel();continue}
          stats.bytes+=size;
          const data=await response.blob();
          if(data.size===size){replacement=URL.createObjectURL(data);stats.files++}
        }catch{/* Restore the original source and let normal media validation decide. */}
        finally{
          for(const {v,src,time} of rows){
            if(v.hasAttribute("src")||v.srcObject)continue;
            v.preload="auto";v.src=replacement??src;
            if(!replacement)stats.restored++;
            if(time)v.currentTime=time;
          }
        }
      }
    }));
  }
  document.addEventListener("DOMContentLoaded",()=>{window.__oilWarming=warm()},{once:true});
}
