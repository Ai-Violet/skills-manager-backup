// Windows lets a virus scanner or the search index hold a file for a moment right after it was written,
// and renaming it then fails. It passes by itself, so wait a little and try again, for about two seconds.
const BUSY=/^(EPERM|EACCES|EBUSY)$/,WAITS=[20,40,80,160,300,500,900];
const pause=ms=>Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,ms);
const patient=(work,sleep=pause)=>(...args)=>{for(let i=0;;i++)try{return work(...args)}catch(e){if(!BUSY.test(e.code)||i>=WAITS.length)throw e;sleep(WAITS[i])}};
const patientAsync=work=>async(...args)=>{for(let i=0;;i++)try{return await work(...args)}catch(e){if(!BUSY.test(e.code)||i>=WAITS.length)throw e;await new Promise(r=>setTimeout(r,WAITS[i]))}};
if(process.platform==="win32"){
  const fs=require("node:fs");
  if(!fs.renameSync.patient){
    fs.renameSync=Object.assign(patient(fs.renameSync),{patient:true});fs.promises.rename=patientAsync(fs.promises.rename);
    require("node:module").syncBuiltinESMExports();
  }
}
module.exports={patient};
