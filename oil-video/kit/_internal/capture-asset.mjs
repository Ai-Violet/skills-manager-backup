#!/usr/bin/env node
// Oil Video 2.0 — Real Webpage High-DPI Full + 4x Element Capture Tool (ShotCraft Q1)
// Usage: node kit/oil.mjs capture-asset <url-or-html-path> --out <dir> [--width 1440 --height 900] [--selector ".hero" --selector "#cta"]
import { existsSync, readFileSync } from "node:fs";
import {execFileSync} from "./run.cjs";
import { local } from "./local-assets.cjs";
import { setTimeout as wait } from "node:timers/promises";
import { launchMutedChrome } from "./chrome-muted.mjs";
import { createServer } from "node:http";
import { writeFile, readFile } from "node:fs/promises";
import { resolve, dirname, extname, join, sep } from "node:path";
import { parseArgs } from "node:util";

const { values: opts, positionals: [initial] } = parseArgs({
  allowPositionals: true,
  options: {
    help: { type: "boolean", short: "h" },
    steps: { type: "string" }, proj: { type: "string" }, as: { type: "string" }, out: { type: "string" },
    scale: { type: "string", default: "2" },
    width: { type: "string", default: "1440" },
    height: { type: "string", default: "900" },
    selector: { type: "string", multiple: true },
    wait: { type: "string", default: "400" },
  },
});

if (opts.help) {
  console.log(
    "Usage: node kit/oil.mjs capture-asset <url|local.html> [options]\n\n" +
    "Options:\n" +
    "  --steps steps.json Array of goto(url), wait(ms), hide(selectors), click/hover(selector), fill(selector,value), scroll(x,y), shot(name,selector?) actions. Initial target optional with leading goto.\n" +
    "  --proj <PROJ>      Register private product captures, default output PROJ/captured\n" +
    "  --as <name>        Name of the picture and its asset id (default page-2x, or the site name once that is taken)\n" +
    "  --out <dir>        Output directory (default: ./captured)\n" +
    "  --scale <1|2|3|4>  Page and --steps pixel scale (default 2, --selector stays 4x)\n" +
    "  --width <px>       Viewport width (default: 1440)\n" +
    "  --height <px>      Viewport height (default: 900)\n" +
    "  --selector <css>   Element selector for 4x crop + bounds.json pct (repeatable)\n" +
    "  --wait <ms>        Extra settle wait after load (default: 400)\n" +
    "  -h, --help         Show this help",
  );
  process.exit(0);
}

const steps=opts.steps?JSON.parse(await readFile(local(dirname(resolve(opts.steps)),resolve(opts.steps)),"utf8")):null;
if(opts.steps&&!Array.isArray(steps))throw Error("Expected steps array");
const targetArg=initial??(steps?.[0]?.action==="goto"?steps.shift().url:null);
if (!targetArg) {
  console.error("Usage: node kit/oil.mjs capture-asset <url|local.html> --out <dir> [--width 1440 --height 900] [--selector css ...]");
  process.exit(1);
}

const scale = Number(opts.scale);
if (!Number.isInteger(scale) || scale < 1 || scale > 4) throw Error("Expected integer --scale 1..4");
const W = Number(opts.width);
const H = Number(opts.height);
const project=opts.proj&&local(opts.proj,".","dir");
const outDir = resolve(opts.out??join(project||".","captured"));
local(outDir,".","mkdir");

let url = targetArg;
let localServer = null;

if (!/^https?:\/\//i.test(targetArg)) {
  const absFile = local(dirname(resolve(targetArg)),resolve(targetArg));
  const root = dirname(absFile);
  const relName = absFile.slice(root.length + 1);
  const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".json": "application/json", ".woff2": "font/woff2" };
  localServer = createServer(async (req, res) => {
    try {
      const p = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
      if (p === "/favicon.ico") { res.writeHead(204); res.end(); return; }
      const full = local(root, p === "/" ? relName : p.slice(1));
      if (!full.startsWith(root + sep)) throw new Error();
      res.writeHead(200, { "content-type": MIME[extname(full)] || "application/octet-stream" });
      res.end(await readFile(full));
    } catch {
      res.writeHead(404); res.end();
    }
  });
  await new Promise((r) => localServer.listen(0, "127.0.0.1", r));
  url = `http://127.0.0.1:${localServer.address().port}/${encodeURIComponent(relName)}`;
}

const errors = [];
let browser;
try {
  browser = await launchMutedChrome(errors);
  // 1. Capture high-DPI viewport screenshot
  await browser.call("Emulation.setDeviceMetricsOverride", {
    width: W,
    height: H,
    deviceScaleFactor: scale,
    mobile: false,
  });
  if(steps)await captureSteps(steps);
  else await captureSingle();
} finally {
  if (browser) await browser.close();
  if (localServer) localServer.close();
}

async function captureSingle(){
  await browser.call("Page.navigate", { url });
  for (let i = 0; i < 200; i++) {
    const ready = await browser.evaluate("document.readyState === 'complete'").catch(() => false);
    if (ready) break;
    await new Promise((r) => setTimeout(r, 40));
  }
  await browser.evaluate("document.fonts ? document.fonts.ready : Promise.resolve()");
  await new Promise((r) => setTimeout(r, Number(opts.wait)));

  const fullShot = await browser.call("Page.captureScreenshot", { format: "png", fromSurface: true });
  const pageId = freeName(`page-${scale}x`);
  const fullImage = pageId + ".png";
  const fullPath = join(outDir, fullImage);
  const png = Buffer.from(fullShot.data, "base64");
  if (png.readUInt32BE(16) !== scale * W || png.readUInt32BE(20) !== scale * H)
    throw Error("Unexpected screenshot scale");
  await writeFile(fullPath, png);

  const bounds = {
    source: targetArg,
    viewport: { width: W, height: H, scale },
    fullImage,
    elements: [],
  };

  // 2. Capture 4x crisp element-level crops + exact normalized bounds
  const selectors = opts.selector || [];
  if (selectors.length > 0) {
    await browser.call("Emulation.setDeviceMetricsOverride", {
      width: W,
      height: H,
      deviceScaleFactor: 4,
      mobile: false,
    });
    await new Promise((r) => setTimeout(r, 80));

    for (let i = 0; i < selectors.length; i++) {
      const sel = selectors[i];
      const rect = await browser.evaluate(`(() => {
        const el = document.querySelector(${JSON.stringify(sel)});
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { x: r.left, y: r.top, w: r.width, h: r.height };
      })()`);
      if (!rect || rect.w <= 0 || rect.h <= 0) {
        bounds.elements.push({ selector: sel, found: false });
        continue;
      }
      // Clip consistently against [0, 0, W, H] viewport so PNG crop matches bounds.json pct 1:1
      const cx0 = Math.max(0, Math.min(W, rect.x));
      const cy0 = Math.max(0, Math.min(H, rect.y));
      const cx1 = Math.max(cx0, Math.min(W, rect.x + rect.w));
      const cy1 = Math.max(cy0, Math.min(H, rect.y + rect.h));
      const cw = cx1 - cx0;
      const ch = cy1 - cy0;
      if (cw <= 1 || ch <= 1) {
        bounds.elements.push({ selector: sel, found: false, reason: "offscreen" });
        continue;
      }
      const crop = await browser.call("Page.captureScreenshot", {
        format: "png",
        fromSurface: true,
        clip: { x: cx0, y: cy0, width: cw, height: ch, scale: 1 },
      });
      const fileName = (pageId === `page-${scale}x` ? "" : pageId + "-") + `el-${String(i + 1).padStart(2, "0")}-4x.png`;
      await writeFile(join(outDir, fileName), Buffer.from(crop.data, "base64"));
      const clippedRect = { x: cx0, y: cy0, w: cw, h: ch };
      const nx = cx0 / W;
      const ny = cy0 / H;
      const nw = cw / W;
      const nh = ch / H;
      bounds.elements.push({
        selector: sel,
        found: true,
        file: fileName,
        scale: 4,
        rect: clippedRect,
        norm: {
          x: Number(nx.toFixed(5)),
          y: Number(ny.toFixed(5)),
          w: Number(nw.toFixed(5)),
          h: Number(nh.toFixed(5)),
        },
        // Drop-in percentage positioning inside a wrapper div wrapping the page image (0.0px drift at ANY scale or 3D tilt!)
        pct: {
          left: `${(nx * 100).toFixed(3)}%`,
          top: `${(ny * 100).toFixed(3)}%`,
          width: `${(nw * 100).toFixed(3)}%`,
          height: `${(nh * 100).toFixed(3)}%`,
        },
        centerPct: {
          x: `${((nx + nw * 0.5) * 100).toFixed(3)}%`,
          y: `${((ny + nh * 0.5) * 100).toFixed(3)}%`,
        },
      });
    }
  }

  const boundsPath = join(outDir, "bounds.json");
  await writeFile(boundsPath, JSON.stringify(bounds, null, 2) + "\n");
  if(project){
    register(fullPath,pageId,url);
    for(const item of bounds.elements)if(item.found)register(join(outDir,item.file),item.file.slice(0,-4),url);
  }
  console.log(JSON.stringify({ ok: true, outDir, fullPath, boundsPath, elementsCaptured: bounds.elements.filter((e) => e.found).length, errors }));
}

// 第二次抓别的页面，不能盖掉上一张，编号也不能撞。没起名字就用网站名
function freeName(usual){
  if(opts.as!==undefined){if(!/^[\p{L}\p{N}_][\p{L}\p{N}_-]{0,60}$/u.test(opts.as))throw Error("--as 写一个简单的名字，例如 github-home");}
  const list=project&&join(project,"assets.manifest.json"),ids=new Set(list&&existsSync(list)?JSON.parse(readFileSync(list,"utf8")).items.map(i=>i.id):[]),taken=n=>ids.has(n)||project&&existsSync(join(outDir,n+".png"));
  if(opts.as!==undefined){if(taken(opts.as))throw Error(opts.as+" 已经有了，--as 换个名字");return opts.as}
  if(!taken(usual))return usual;
  const u=new URL(url),site=(/^(127\.|localhost)/.test(u.hostname)?"page":u.hostname.replace(/^www\./,"")).replace(/[^\p{L}\p{N}]+/gu,"-")+`-${scale}x`;
  for(let n=1;;n++){const name=n>1?site+"-"+n:site;if(!taken(name))return name}
}

function register(file,id,source){
  const u=new URL(source);
  u.search=u.hash=u.username=u.password="";
  execFileSync(process.execPath,[join(import.meta.dirname,"assets.mjs"),"add",project,
    "--file",file,"--id",id,"--source",u.href,"--kind","image","--role","capture",
    "--layer","product","--license","Private capture","--verify","private"],{stdio:"pipe"});
}

async function captureSteps(actions){
  const boundsPath=local(outDir,"bounds.json","output");
  const names=new Set();
  for(const {action,name} of actions){
    if(action!=="shot")continue;
    if(typeof name!=="string"||!/^[\p{L}\p{N}_][\p{L}\p{N}_.-]*$/u.test(name)||names.has(name))
      throw Error("Invalid or duplicate shot name");
    names.add(name);
  }
  if(!names.size)throw Error("Expected a shot action");
  for(const path of [boundsPath,...Array.from(names,n=>local(outDir,n+".png","output"))]){
    if(existsSync(path))throw Error("Capture output already exists: "+path);
  }
  const shots=[],viewport={width:W,height:H,scale};
  const run=(fn,arg)=>browser.evaluate("("+fn.toString()+")("+JSON.stringify(arg)+")");
  const settle=()=>browser.evaluate("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))");
  async function navigate(target){
    if(!/^https?:\/\//i.test(target))throw Error("Expected HTTP(S) target");
    const result=await browser.call("Page.navigate",{url:target});
    if(result.errorText)throw Error(result.errorText);
    for(let i=0;i<250;i++){
      const {frameTree}=await browser.call("Page.getFrameTree");
      if((!result.loaderId||frameTree.frame.loaderId===result.loaderId)&&
        await browser.evaluate("document.readyState==='complete'").catch(()=>false)){
        await browser.evaluate("document.fonts.ready.then(()=>true)");
        await wait(Number(opts.wait));
        return;
      }
      await wait(40);
    }
    throw Error("Navigation timed out");
  }
  await navigate(url);
  for(const step of actions){
    const {action,selector,name}=step;
    if(action==="goto"){
      if(!step.url)throw Error("Missing goto URL");
      await navigate(new URL(step.url,await browser.evaluate("location.href")).href);
    }else if(action==="wait"){
      if(!Number.isFinite(step.ms)||step.ms<0)throw Error("Invalid wait ms");
      await wait(step.ms);
    }else if(action==="hide"){
      if(!Array.isArray(step.selectors))throw Error("Expected selectors array");
      await run(list=>{
        for(const css of list)for(const el of document.querySelectorAll(css))el.style.setProperty("display","none","important");
      },step.selectors);
    }else if(action==="scroll"){
      const {x=0,y=0}=step;
      if(![x,y].every(Number.isFinite))throw Error("Invalid scroll coordinates");
      await run(([left,top])=>window.scrollTo({left,top,behavior:"instant"}),[x,y]);
    }else if(["fill","hover","click"].includes(action)){
      const point=await run(({selector,action})=>{
        const el=document.querySelector(selector);
        if(!el)throw Error("Missing element "+selector);
        el.scrollIntoView({block:"nearest",inline:"nearest",behavior:"instant"});
        if(action==="fill"){el.focus();el.select();}
        const r=el.getBoundingClientRect();
        return {x:r.x+r.width/2,y:r.y+r.height/2};
      },{selector,action});
      if(action==="fill"){
        const text=step.value??step.text;
        if(typeof text!=="string")throw Error("Expected fill value");
        await browser.call("Input.insertText",{text});
      }else{
        await browser.call("Input.dispatchMouseEvent",{type:"mouseMoved",...point});
        if(action==="click")for(const type of ["mousePressed","mouseReleased"])
          await browser.call("Input.dispatchMouseEvent",{type,...point,button:"left",clickCount:1});
      }
    }else if(action==="shot"){
      await settle();
      const {rect,scroll,source}=await run(css=>{
        const r=css?document.querySelector(css)?.getBoundingClientRect():new DOMRect(0,0,innerWidth,innerHeight);
        if(!r)throw Error("Missing shot element "+css);
        const x=Math.max(0,Math.floor(r.left)),y=Math.max(0,Math.floor(r.top));
        const w=Math.min(innerWidth,Math.ceil(r.right))-x,h=Math.min(innerHeight,Math.ceil(r.bottom))-y;
        if(w<=0||h<=0)throw Error("Empty or offscreen shot");
        return {rect:{x,y,w,h},scroll:{x:scrollX,y:scrollY},source:location.href};
      },selector??null);
      const {x,y,w,h}=rect;
      const clip={x:x+scroll.x,y:y+scroll.y,width:w,height:h,scale:1};
      const png=Buffer.from((await browser.call("Page.captureScreenshot",{format:"png",fromSurface:true,clip})).data,"base64");
      if(png.readUInt32BE(16)!==scale*w||png.readUInt32BE(20)!==scale*h)throw Error("Unexpected screenshot scale");
      const file=name+".png",path=local(outDir,file,"output");
      await writeFile(path,png,{flag:"wx"});
      const shot={name,file,source,selector,scroll,rect,scale,norm:{x:x/W,y:y/H,w:w/W,h:h/H}};
      shots.push(shot);
      if(project)register(path,name,source);
    }else throw Error("Unknown step "+action);
  }
  await writeFile(boundsPath,JSON.stringify({viewport,shots},null,2)+"\n",{flag:"wx"});
  console.log(JSON.stringify({ok:true,outDir,boundsPath,shots,errors}));
}
