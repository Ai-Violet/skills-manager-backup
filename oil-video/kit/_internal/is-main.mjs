import {realpathSync} from "node:fs";

// Older Node releases lack import.meta.main. argv keeps the link used to
// launch the command, while the module loader normally resolves it.
export function isMain(meta){
  if(typeof meta.main==="boolean")return meta.main;
  if(!process.argv[1])return false;
  try{return realpathSync(process.argv[1])===realpathSync(meta.filename)}
  catch{return false} // An eval or stdin caller may have no entry file.
}
