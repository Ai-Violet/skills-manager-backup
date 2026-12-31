import {randomUUID} from "node:crypto";
import {closeSync,openSync,renameSync,rmSync,existsSync,copyFileSync,constants} from "node:fs";
import {join,dirname,extname,basename} from "node:path";
import assets from "./local-assets.cjs";
import patientKit from "./patient.cjs";
// A just-stopped Windows encoder may still hold the temporary MP4.
const remove=process.platform==="win32"?patientKit.patient(rmSync):rmSync;
// The orchestrator uses process.exit for child failures. Roll back synchronously.
export function transaction(){
  const temps=new Set(),backups=new Map();
  function temp(target){
    const path=join(dirname(target),".oil-"+randomUUID()+extname(target));
    closeSync(openSync(path,"wx"));temps.add(path);return path;
  }
  function protect(target){
    assets.local(dirname(target),basename(target),"output");
    if(backups.has(target))return;
    let copy;
    if(existsSync(target)){
      copy=temp(target);
      copyFileSync(target,copy,constants.COPYFILE_FICLONE);
    }
    backups.set(target,copy);
  }
  function publish(path,target){
    protect(target);
    renameSync(path,target);temps.delete(path);
  }
  function close(){
    for(const [target,copy] of backups){
      if(copy)renameSync(copy,target);
      else remove(target,{force:true});
    }
    backups.clear();
    for(const path of temps)remove(path,{force:true});
    temps.clear();
    process.off("exit",close);
  }
  process.once("exit",close);
  return {temp,protect,publish,commit(){backups.clear();close()},close};
}
