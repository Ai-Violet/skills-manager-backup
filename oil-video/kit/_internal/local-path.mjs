import {lstatSync,readdirSync} from "node:fs";
import {basename,dirname,resolve,join,parse} from "node:path";
import {checkPlaceholder} from "./local-assets.cjs";
const fail=msg=>{throw Error(msg)};
const absolute = (...args) => {
  const path = resolve(...args);
  // Darwin aliases these two system roots. Never resolve arbitrary symlinks.
  return process.platform === "darwin" ? path.replace(/^\/(tmp|var)(?=\/|$)/, "/private/$1") : path;
};
const excluded = /^(Mobile Documents|CloudStorage|iCloud Drive|Screen Studio Archive|Volumes|\.icloud|.*\.icloud)$/i;
const checked = new Map();
function inspect(path) {
  // A path may arrive as /tmp/…. Only the two system names are translated; any other link is still refused below.
  path = absolute(path);
  if (checked.has(path)) return checked.get(path);
  const parent = dirname(path);
  if (excluded.test(basename(path))) fail("Excluded path: " + path);
  const base = parent !== path && inspect(parent);
  if (parent !== path && !base) return;
  const st = lstatSync(path, { throwIfNoEntry: false });
  if (!st) return;
  if (st.isSymbolicLink() || (base && st.dev !== base.dev && path !== "/private" && path !== "/Users") ||
      !(st.isDirectory() || st.isFile())) fail("Unsafe path: " + path);
  checkPlaceholder(path,st);
  checked.set(path, st);
  return st;
}
function entries(dir) {
  if (!inspect(dir)?.isDirectory() || [parse(dir).root,process.env.HOME,join(process.env.HOME||"/","Library")].includes(dir))
    fail("Expected a dedicated local directory: " + dir);
  return readdirSync(dir,{withFileTypes:true}).filter(e => !e.name.startsWith(".") && !excluded.test(e.name) && !e.isSymbolicLink())
    .sort((a,b)=>a.name.localeCompare(b.name,"en",{numeric:true}));
}
export {absolute, inspect, entries};
export function inside(dir,name){
  if(typeof name!=="string" || !name || name.startsWith("/") || name.split(/[\\/]/).includes("..")) fail("Unsafe relative path");
  const path=join(dir,name);
  if(!inspect(path)?.isFile()) fail("Missing file "+name);
  return path;
}
