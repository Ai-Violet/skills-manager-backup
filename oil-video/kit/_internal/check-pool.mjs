import {cpus,freemem,loadavg} from "node:os";
import {setTimeout as wait} from "node:timers/promises";

// Choose throughput once per inspection. Queuing a job never drops a check.
export function budget(cores,busy,load,free){
  if(cores<=2||busy>.85||load>cores*2.5||free<256*1024**2)return 1;
  if(cores<6||busy>.61||load>cores*1.5||free<768*1024**2)return 2;
  return Math.min(4,Math.floor(cores/2));
}
export async function checkLanes(){
  const sample=()=>cpus().reduce(([idle,total],c)=>[idle+c.times.idle,total+Object.values(c.times).reduce((s,t)=>s+t,0)],[0,0]);
  const [idle,total]=sample();await wait(85);
  const [i,t]=sample();
  return budget(cpus().length,1-(i-idle)/Math.max(1,t-total),loadavg()[0],freemem());
}
export async function parallel(jobs,n){
  let next=0;
  const values=[];
  async function worker(){
    while(next<jobs.length){const index=next++;values[index]=await jobs[index]()}
  }
  const result=await Promise.allSettled(Array.from({length:Math.min(n,jobs.length)},worker));
  const failed=result.find(r=>r.status==="rejected");
  if(failed)throw failed.reason;
  return values;
}
