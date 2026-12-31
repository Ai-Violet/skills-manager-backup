#!/usr/bin/env node
import { readFileSync } from "node:fs";
import {absolute,inspect,entries,inside} from "./local-path.mjs";
import style from "./style.js";
import { basename, dirname, extname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import {embedMedia} from "./offline-media.mjs";

const usage = `node kit/oil.mjs build-explorer <explore-dir|manifest.json|--manifest manifest.json> [--out <path>] [--title <text>] [--catalog <path-or-url|false>] [--force]
node kit/oil.mjs build-explorer --build-catalog [--styles-dir <dir>] [--out <path>] [--title <text>] [--force]
  -h, --help      Show this help
  --out           style-explorer.html next to the manifest, or catalog.html in cwd
  --catalog       auto (catalog.html beside the manifest, then the official one), local path, HTTP(S) URL or false
  --styles-dir    Only packs in this directory (default: every style found, see style list)
  --force         Replace existing output HTML
Manifest paths resolve from its directory. Without a manifest, scans MP4, PNG, HTML and */pilot.mp4 or */out/final.mp4.`;
import kitRoot from "./paths.cjs";
import {findStyles,officialStyles} from "./style-paths.mjs";
const root = join(kitRoot,"templates");
const fail = msg => { throw Error(msg); };
const inputs = new Set();
function file(path) {
  if (!inspect(path)?.isFile()) fail("Missing regular file: " + path);
  inputs.add(path);
  return path;
}
const read = path => readFileSync(file(path),"utf8");
const json = path => JSON.parse(read(path));
const asset = name => read(join(root,name));
const hex = s => typeof s === "string" && /^#(?:[a-f\d]{3,4}|[a-f\d]{6}|[a-f\d]{8})$/i.test(s);
function scan(dir,out) {
  const candidates = [];
  for (const e of entries(dir)) {
    const p = join(dir,e.name);
    if (e.isDirectory()) {
      const src = ["pilot.mp4","out/final.mp4","pilot.html","index.html","pilot.png"].map(x=>join(p,x)).find(x=>inspect(x)?.isFile());
      if (src) candidates.push({name:e.name,src});
    } else if (e.isFile() && /\.(mp4|png|html?)$/i.test(p) && !/^(catalog|style-explorer)\.html?$/i.test(e.name) && p !== out)
      candidates.push({name:basename(p,extname(p)),src:p});
  }
  return {candidates};
}
function personal(path) {
  const dir = absolute(path);
  const packs = entries(dir).filter(e=>e.isDirectory()).map(e=>join(dir,e.name));
  return [dir,...packs].flatMap(folder=>{
    const path = join(folder,"style.tokens.json");
    if (!inspect(path)) return [];
    const spec = json(path);
    if (spec.kind !== "style-spec" || !spec.name) fail("Invalid style pack: "+path);
    style.validate(spec);
    // Older distill outputs carry only measurements, not a full pack.
    if(spec.id || spec.title || spec.preview || inspect(join(folder,"SKILL.md")) || !spec.fingerprint){
      const [row]=style.registrySummary([spec]);
      // Do not embed machine-local source paths or freeform notes in portable HTML.
      if(row.source){
        const {kind,author,url}=row.source;
        row.source={kind,author,url:/^https?:\/\//i.test(url)?url:undefined};
      }
      let image;
      if(spec.preview){
        const path=file(inside(folder,spec.preview));
        const type=extname(path).slice(1).toLowerCase().replace(/^jpg$/,"jpeg");
        if(!/^(png|jpeg|gif|webp|avif)$/.test(type)) fail("Invalid preview "+spec.preview);
        image="data:image/"+type+";base64,"+readFileSync(path).toString("base64");
      }
      return [{...row,id:spec.id||basename(folder),name:spec.title||spec.name,image,palette:(row.palette||[]).filter(hex).slice(0,8)}];
    }
    // Styles distilled from a project have no caption or picture. Show their colours.
    return [{id:basename(folder),name:spec.name,summary:spec.summary,gallery:{group:"个人风格",name:spec.name,phrase:"从自己的工程里提取"},
      palette:Object.values(spec.palette||{}).map(t=>t.value).filter(hex)}];
  });
}
function explorer(input,opts) {
  const path = absolute(input);
  const directory = inspect(path)?.isDirectory();
  const dir = directory ? path : dirname(path);
  const manifest = directory ? join(dir,"manifest.json") : path;
  const out = absolute(opts.out||join(dir,"style-explorer.html"));
  const m = directory && !inspect(manifest) ? scan(dir,out) : json(manifest);
  const url = p => relative(dirname(out),file(absolute(dir,p))).split(sep).map(encodeURIComponent).join("/");
  if (!Array.isArray(m.candidates)||!m.candidates.length) fail("No candidates");
  if (m.ratio && !/^[1-9]\d*:[1-9]\d*$/.test(m.ratio)) fail("Invalid ratio, expected 3:4");
  const items = m.candidates.map((c,i)=>{
    const src = c.src||c.video||c.image||c.html||c.path;
    if (typeof src!=="string" || !src) fail("Missing media for candidate "+(i+1));
    if (c.recommended!=null && typeof c.recommended!=="boolean") fail("Expected boolean recommended");
    const kind = c.kind || (/\.html?$/i.test(src)?"html":/\.(png|jpe?g|webp)$/i.test(src)?"image":"video");
    const formats = {video:/\.(mp4|webm|mov)$/i,image:/\.(png|jpe?g|webp)$/i,html:/\.html?$/i};
    if (!Object.hasOwn(formats,kind)||!formats[kind].test(src)) fail("Invalid media: "+src);
    if (c.palette && (!Array.isArray(c.palette) || !c.palette.every(hex))) fail("Expected hex palette");
    if (c.traits && !Array.isArray(c.traits)) fail("Expected traits array");
    const {id,name,concept,camera,music,typography,props,traits,palette,recommended} = c;
    return {id,name:name||id||basename(src,extname(src)),concept,camera,music,typography,props,traits,palette,recommended,kind,
      src:url(src),poster:c.poster?url(c.poster):null};
  });
  const catalog = opts.catalog ?? m.catalog ?? "auto";
  let link;
  if (catalog==="auto") {
    const found=[join(dir,"catalog.html"),join(officialStyles(),"catalog.html")].find(p=>inspect(p));
    if(found) link=url(found);
  }
  else if (catalog!==false && catalog!=="false") {
    if (/^https?:\/\//i.test(catalog)) link=new URL(catalog).href;
    else if (/^file:/i.test(catalog)) link=url(fileURLToPath(catalog));
    else if (/^[a-z][a-z0-9+.-]*:/i.test(catalog)) fail("Expected local path or HTTP(S) catalog");
    else link=url(opts.catalog ? absolute(catalog) : catalog);
  }
  if (m.shotlist && !/\.md$/i.test(m.shotlist)) fail("Expected .md shotlist");
  return {out,data:{title:opts.title||m.title||"风格探索",round:m.round||"Round 1",ratio:m.ratio,items,link,
    script:m.shotlist?read(absolute(dir,m.shotlist)):null}};
}
function main() {
  const {values:v,positionals:p}=parseArgs({allowPositionals:true,options:{
    help:{type:"boolean",short:"h"},force:{type:"boolean"},"build-catalog":{type:"boolean"},
    manifest:{type:"string"},out:{type:"string"},title:{type:"string"},catalog:{type:"string"},"styles-dir":{type:"string"}
  }});
  if(v.help) return console.log(usage);
  if(v.manifest) p.push(v.manifest);
  const catalog=v["build-catalog"];
  if(catalog ? p.length||v.catalog : p.length!==1||v["styles-dir"]) fail(usage);
  // Without a folder, show every style this install can actually use.
  const seen=new Set(),local=v["styles-dir"]?personal(v["styles-dir"]):!catalog?[]:
    findStyles().filter(s=>!seen.has(s.id)&&seen.add(s.id)).flatMap(s=>personal(s.dir));
  if(catalog&&!local.length) fail("这里没有风格："+(v["styles-dir"]??"运行 style list 看看能找到什么"));
  const {out,data}=catalog ? {out:absolute(v.out||"catalog.html"),data:{catalog:true,title:v.title||"风格画廊",
    items:local.sort((a,b)=>Number(!!b.isDefault)-Number(!!a.isDefault))}} : explorer(p[0],v);
  const files=[];
  // Carry videos and stills in the page. HTML candidates retain their base URL
  // for project resources inside the sandbox.
  if(!catalog){
    const media=url=>{
      const path=absolute(dirname(out),decodeURIComponent(url));
      if(!files.includes(path))files.push(path);
      return files.indexOf(path);
    };
    for(const item of data.items){
      if(item.kind!=="html"){item.file=media(item.src);delete item.src}
      if(item.poster){item.cover=media(item.poster);delete item.poster}
    }
  }
  const logo=readFileSync(file(join(root,"brand.png"))).toString("base64");
  const html=`<!doctype html><html lang="zh-CN" class="oil-page"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>${asset("ui.css")}${asset("view.css")}${catalog?asset("packs.css"):""}</style><body>
<header class="oil-bar">
  <div class="bar" id="heading">
    <div class="brand oil-brand"><img width="32" height="32" alt="" src="data:image/png;base64,${logo}">Oil Video</div>
  </div>
  <nav class="bar ${catalog?"oil-tabs":"oil-tools"}" id="controls" aria-label="${catalog?"筛选与预览":"同步播放控制"}"></nav>
</header>
<main class="rails"></main>${catalog?"<footer><small></small></footer>":""}<output class="oil-toast" role="status" hidden></output>
<script>const data=${JSON.stringify(data).replaceAll("<","\\u003c")};
${asset("view.js")}
${asset(catalog?"packs.js":"explorer.js")}</script><!--MEDIA--></body></html>\n`;
  if (!/\.html?$/i.test(out)||inputs.has(out)||!inspect(dirname(out))?.isDirectory()) fail("Expected separate HTML output in an existing directory");
  const existing=inspect(out);
  if(existing && !v.force) fail("Output exists. Use --force to replace "+out);
  if(existing && !existing.isFile()) fail("Expected file output");
  embedMedia(out,html,files);
  console.log(out);
}
try {main();} catch(e) {console.error(e.message);process.exitCode=1;}
