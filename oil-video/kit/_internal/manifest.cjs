const fs=require("node:fs"), path=require("node:path"), {createHash}=require("node:crypto");
const {normalize}=require("./events.js"), style=require("./style.js");
const json=file=>fs.existsSync(file)?JSON.parse(fs.readFileSync(file,"utf8")):null;
function save(file,obj){
  fs.mkdirSync(path.dirname(file),{recursive:true});
  fs.writeFileSync(file,JSON.stringify(obj,null,2)+"\n");
}
function load(dir,scope){
  const tokens=style.validate(json(path.join(dir,"style.tokens.json")));
  const hash=createHash("sha256");
  for(const name of [...(tokens.assets||[])].sort()){
    const file=fs.realpathSync(path.resolve(dir,name));
    if(!file.startsWith(fs.realpathSync(dir)+path.sep)) throw Error("Asset outside package "+name);
    hash.update(JSON.stringify(name)).update(createHash("sha256").update(fs.readFileSync(file)).digest());
  }
  return {tokens,scope:scope||tokens.scope,assetDigest:hash.digest("hex")};
}
function resolve(options){
  const result=style.resolveStyle(options);
  result.cacheKey=createHash("sha256").update(result.cacheKey).digest("hex");
  return result;
}
async function manifest(root,browsers,timeMap){
  const file=json(path.join(root,"events.json"));
  const pages=(await Promise.all(browsers.map(b=>b.evaluate("window.__OIL_EVENTS__ || null")))).filter(Boolean);
  if(!file && !pages.length && !timeMap.exportId) return null;
  const sources=[file,...pages].filter(Boolean);
  const events=normalize(...sources);
  return {schemaVersion:1,timeMap,events,
    assets:[...new Set([...sources.flatMap(s=>s.assets||[]),...events.map(e=>e.source).filter(Boolean)])],
    effectiveStyle:sources.find(s=>s.effectiveStyle)?.effectiveStyle||null,
    attributes:events.filter(e=>e.attributes||e.effectiveStyle).map(({id,layer,attributes,effectiveStyle})=>({id,layer,attributes,effectiveStyle}))};
}
module.exports={json,save,load,resolve,manifest};
