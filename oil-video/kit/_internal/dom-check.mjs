#!/usr/bin/env node
import {createHash} from "node:crypto";
import {serveAsset,dependency} from "./static.mjs";
// Oil Video 2.6 — Headless Chrome DOM Glyph-Exact Geometry & Layout Inspector (`dom-check.mjs`)
// Upgrades in v2.6:
//   - Bottom-up Porter-Duff alpha compositing for accurate WCAG contrast on translucent pills/overlays
//   - Opaque z-index occlusion suppression for `text-overlap`
//   - Aspect-ratio-aware safe zones (9:16, 3:4, 1:1, 16:9) + single-line bottom subtitle exemption
//   - SVG <text> geometry inspection (skips <defs>/<clipPath>/<mask> and hidden nodes)
//   - Transition mid-frame checks: unexpected blank frames & semi-transparent double-text ghosts
//   - Non-blocking Anti-PPT isomorphic skeleton advisory
//   - CLI -h / --help support
import {finishDom} from "./policy.mjs";
import {configure,ready,cadence} from "./render-context.mjs";
import {inputSignature,ruleVersion} from "./integrity.mjs";
import localAssets from "./local-assets.cjs";
import { launchMutedChrome } from "./chrome-muted.mjs";
import { createServer } from "node:http";
import { mkdir, readFile, writeFile, realpath, stat } from "node:fs/promises";
import { createReadStream } from "node:fs";
import { resolve, dirname, extname, join, sep } from "node:path";
import { parseArgs } from "node:util";

const RATIOS = {
  "16:9": [1920, 1080],
  "9:16": [1080, 1920],
  "3:4": [1080, 1440],
  "4:3": [1440, 1080],
  "4:5": [1080, 1350],
  "1:1": [1080, 1080],
};

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".json": "application/json",
  ".woff2": "font/woff2",
  ".wav": "audio/wav",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
};

// Compare against the start of the run so slow pans and zooms accumulate.
function estimateFraming(frames, W, H) {
  let start = null, anchor, longest = 0;
  function changed(a, b) {
    if (!a || !b) return a !== b;
    return Math.abs(a.x + a.w/2 - b.x - b.w/2) > W * .08 ||
      Math.abs(a.y + a.h/2 - b.y - b.h/2) > H * .08 ||
      Math.abs(a.w - b.w) > .20 * a.w || Math.abs(a.h - b.h) > .20 * a.h;
  }
  for (const [t, box] of [...frames].sort(([a],[b]) => a-b)) {
    if (start === null || changed(anchor, box)) { start = t; anchor = box; }
    longest = Math.max(longest, t - start);
  }
  return {longestStaticFramingSec: Number(longest.toFixed(6)), samples: frames.size};
}

// Hysteresis against the running extremum counts an eased sweep once.
export function analyzeZoom(trace=[]){
  const turns=[],prefix=[0],cycles=[];
  let mildDirection=0,mildExtreme,mildStart,repeating=false;
  let direction=0,extreme,previous,first=0,maxVariation=0,maxTrips=0,at=null;
  for(const [i,row] of trace.entries()){
    const z=Math.log(row.zoom??row.z),t=row.t;
    if(!Number.isFinite(z)||!Number.isFinite(t)||i&&trace[i-1].t>t)throw Error("Invalid zoom trace");
    // Detect three matched smaller breathing cycles. Require similar periods
    // and excursions, so an isolated focus adjustment is not a violation.
    mildExtreme??=z;mildStart??=z;
    if(mildDirection*(z-mildExtreme)>0)mildExtreme=z;
    if(Math.abs(z-mildExtreme)>=.007){
      const next=Math.sign(z-mildExtreme);
      if(next<0&&mildDirection>0){
        cycles.push({t,amplitude:mildExtreme-mildStart});
        if(cycles.length>3)cycles.shift();
      }
      if(next>0)mildStart=mildExtreme;
      mildDirection=next;mildExtreme=z;
    }
    if(cycles.length===3&&mildDirection<0&&Math.abs(z-mildStart)<.002){
      const [a,b,c]=cycles,period=(c.t-b.t)/(b.t-a.t),amps=cycles.map(c=>c.amplitude);
      if(t-a.t<=30&&period>=.85&&period<=1.18&&Math.min(...amps)>=.85*Math.max(...amps))repeating=true;
    }
    prefix.push(prefix.at(-1)+Math.abs(z-(previous??z)));
    previous=z;extreme??=z;
    if(direction*(z-extreme)>0)extreme=z;
    if(Math.abs(z-extreme)>=.04){
      direction=Math.sign(z-extreme);extreme=z;turns.push(t);
    }
    while(trace[first].t<t-30)first++;
    while(turns.length&&turns[0]<t-30)turns.shift();
    maxVariation=Math.max(maxVariation,prefix[i+1]-prefix[first+1]);
    maxTrips=Math.max(maxTrips,Math.floor(turns.length/2));
    if(maxTrips>=3||repeating)at??=t;
  }
  return {maxTrips,maxVariation,repeating,at};
}

// Click events are sparse. Seek to their actual timestamps, including events
// between normal geometry samples. Compare everything in viewport CSS pixels.
async function inspectClicks(duration,tolerance,fps,external){
  const rows=doc=>Array.isArray(doc)?doc:doc?.events??[];
  const events=[...external,...rows(window.__OIL_EVENTS__),...rows(window.__oilClickTargets).map(e=>({kind:"click",...e}))];
  const seen=new Set(),issues=[];
  const visible=el=>el?.checkVisibility({opacityProperty:true,visibilityProperty:true});
  for(const e of events){
    const at=e?.tStart??e?.at,selector=e?.selector??e?.attributes?.selector??(e?.subject?.startsWith("#")?e.subject:null);
    const cursorId=e.cursorId??e.attributes?.cursorId;
    const cursorSelector=e.cursorSelector??e.attributes?.cursorSelector??(cursorId?"#"+CSS.escape(cursorId):null);
    for(const t of new Set([at,Math.ceil(at*fps-1e-8)/fps])){
    if(!(e?.kind==="click"||/^click/i.test(e?.id??""))||!Number.isFinite(t)||typeof selector!=="string")continue;
    const key=JSON.stringify([t,selector,cursorSelector]);
    if(seen.has(key))continue;
    seen.add(key);
    const fail=detail=>issues.push({code:"cursor-click-miss",severity:"error",selector,t,id:e.id,tolerance,detail});
    if(t>at&&t>=duration)continue;
    if(t<0||t>duration){fail("Click outside timeline");continue}
    await window.__oilSeek(t);
    let node,cursors;
    try{
      node=document.querySelector(selector);
      cursors=[...document.querySelectorAll(cursorSelector??"[data-oil-cursor],[data-cursor-mode]")].filter(visible);
    }catch{fail("Invalid click target or cursor selector");continue}
    const r=node?.getBoundingClientRect();
    if(!visible(node)||!r.width||!r.height||r.right<=0||r.left>=innerWidth||r.bottom<=0||r.top>=innerHeight){fail("Missing or hidden click target");continue}
    if(window.__oilCovered(node,r,cursors)){fail("Click target clipped or fully covered");continue}
    if(!cursors.length){fail("Missing or hidden cursor");continue}
    const hits=cursors.map(cursor=>{
      const box=cursor.getBoundingClientRect();
      let x=box.x,y=box.y;
      // OilKit artwork has a zero-size root at its hot spot. An arrow in
      // flight can be tilted about a different pivot, so inspect its real tip.
      const matrix=cursor.querySelector('svg[data-art-mode="arrow"]')?.getScreenCTM();
      if(matrix&&cursor.dataset.mode==="arrow"){
        // Both the dot centre and the arrow tip are SVG-local (0,0).
        const p=new DOMPoint(0,0).matrixTransform(matrix);
        x=p.x;y=p.y;
      }
      const miss=Math.hypot(Math.max(r.left-x,x-r.right,0),Math.max(r.top-y,y-r.bottom,0));
      return {x,y,miss};
    }).sort((a,b)=>a.miss-b.miss);
    if(hits[0].x<0||hits[0].x>innerWidth||hits[0].y<0||hits[0].y>innerHeight||hits[0].miss>tolerance+1e-4)issues.push({code:"cursor-click-miss",severity:"error",selector,t,id:e.id,
      tolerance,hotspot:hits[0],target:{x:r.x,y:r.y,width:r.width,height:r.height},detail:"Pointer outside registered click target"});
    }
  }
  return issues;
}

// Serialized into the page. Use the output cadence for actual pointer checks,
// and a lighter transform probe for pages without a pointer.
async function inspectMotion(duration,fps,hasCursor,external){
  const authored=window.__OIL_EVENTS__??[];
  const drags=[...external,...(authored.events??authored)].filter(e=>e.kind==="drag"&&
    (e.cursorId||e.attributes?.cursorId)&&(e.selector||e.attributes?.selector||e.subject?.startsWith("#")));
  const lost=new Set(),trace=[],issues=[],runs=new Map(),spans=new WeakMap();
  const selector="[data-oil-cursor],[data-cursor-mode]";
  const world=document.querySelector("[data-oil-camera],[data-oil-world],[data-world],#world,.world");
  const source=window.__oilZoomTrace;
  const initial=typeof source==="function"?source(0):source;
  const explicit=Array.isArray(initial)?initial:source;
  const full=Array.isArray(explicit);
  if(full)for(const [i,v] of explicit.entries())trace.push({t:v.t??v.time??v[0]??i/fps,zoom:v.zoom??v.z??v[1]??v});
  if(!hasCursor&&(full||!world&&!explicit))return {trace,issues};
  const cadence=hasCursor?fps:Math.min(15,fps);
  for(let i=0;i<Math.max(1,Math.round(duration*cadence));i++){
    const t=i/cadence;
    await window.__oilSeek(t);
    if(!full&&(world||explicit)){
      const value=typeof explicit==="function"?explicit(t):window.__oilZoomTrace;
      const m=world?new DOMMatrix(getComputedStyle(world).transform):new DOMMatrix();
      const zoom=value?.zoom??value?.z??value??Math.hypot(m.a,m.b);
      if(Number.isFinite(zoom)&&zoom>0)trace.push({t,zoom});
    }
    if(!hasCursor)continue;
    for(const e of drags){
      if(t<e.tStart||t>=e.tEnd||lost.has(e.id))continue;
      const target=document.querySelector(e.selector??e.attributes?.selector??e.subject);
      const hand=document.getElementById(e.cursorId??e.attributes.cursorId);
      const r=target?.getBoundingClientRect(),p=hand?.getBoundingClientRect();
      const [rx,ry]=e.attributes?.anchor??[.5,.5];
      const error=r&&p?Math.hypot(r.left+rx*r.width-p.left,r.top+ry*r.height-p.top):Infinity;
      if(!Number.isFinite(error)||error>.003*Math.min(innerWidth,innerHeight)||
         !hand?.checkVisibility({opacityProperty:true,visibilityProperty:true})){
        lost.add(e.id);
        issues.push({code:"grab-hand-dropout",t,selector:e.selector??e.attributes?.selector??e.subject,id:e.id,error,detail:"Registered drag lost its anchor"});
      }
    }
    const cursors=new Set([...runs.keys(),...document.querySelectorAll(selector)]);
    for(const el of cursors){
      const cam=el.__oilCamera??window.camera;
      if(cam?.exportGrabSpans&&!spans.has(cam)){
        spans.set(cam,cam.exportGrabSpans());
        for(const c of cam.conflicts??[])if(c.code==="cursor-lock-conflict")issues.push({...c,t:c.at,selector:el.id||selector,
          detail:"Grab conflicts with click. Missing "+c.missingMs+"ms, earliest "+c.earliest+"s"});
      }
      const span=spans.get(cam)?.find(s=>t>=s.start&&t<s.end);
      const seenHand=el.checkVisibility({opacityProperty:true,visibilityProperty:true});
      // A mode left over from a later moment is not a grip: the hand has to be seen holding first.
      const active=span||el.dataset.oilDragging==="1"||[el.dataset.mode,el.dataset.cursorMode].includes("hand-grab")&&(seenHand||runs.has(el));
      if(!active){runs.delete(el);continue}
      const stage=el.parentElement,box=stage?.getBoundingClientRect(),r=el.getBoundingClientRect();
      let opacity=el.isConnected?1:0;
      for(let n=el;n;n=n.parentElement){
        const css=getComputedStyle(n);
        opacity*=css.display==="none"||css.visibility!=="visible"?0:Number(css.opacity);
      }
      const lock=span?.anchor&&cam.sample?cam.sample(t).worldToScreen(...span.anchor):
        el.dataset.oilLock?JSON.parse(el.dataset.oilLock):null;
      const dx=box?(r.left-box.left)*(box.width?stage.offsetWidth/box.width:1)-stage.clientLeft+stage.scrollLeft:0;
      const dy=box?(r.top-box.top)*(box.height?stage.offsetHeight/box.height:1)-stage.clientTop+stage.scrollTop:0;
      const error=lock?Math.hypot(dx-lock[0],dy-lock[1]):0;
      const outside=r.left<0||r.left>innerWidth||r.top<0||r.top>innerHeight;
      // A hand carrying something in from off stage is declared by createCursorStamp.
      const bad=opacity<.5||outside&&el.dataset.oilOffstage!=="1"||!Number.isFinite(error)||error>.003*Math.min(innerWidth,innerHeight);
      const run=bad?(runs.get(el)??0)+1:0;
      runs.set(el,run);
      if(run===(lock?1:2))issues.push({code:"grab-hand-dropout",severity:"error",t,opacity,error,selector:el.id||selector});
    }
  }
  return {trace,issues};
}

export async function runDomCheck(projectDir, {
  ratio = null,
  width = null,
  height = null,
  entry = "index.html",
  samples = 16, fps=60, dsf=1, "global-frame-offset":offset=0, "click-tolerance":clickTolerance=6,
  "allow-meta-terms": allowMeta = false,
  "allow-grab-on-element":allowGrabOnElement=false,"allow-cursor-teleport":allowCursorTeleport=false,
  "allow-grab-over-text": allowGrabOverText=false,
  "allow-dense-micro-text": allowDenseMicroText = false,
  "allow-viewport-clip": allowViewportClip = false,
  "allow-text-collision": allowCollision=false,
  "allow-text-aspect-distortion": allowStretch=false,
  "allow-inner-text-clip": allowInnerClip=false,
} = {}) {
  if (ratio && !RATIOS[ratio]) {
    throw new Error(`dom-check: unknown ratio "${ratio}" (expected one of ${Object.keys(RATIOS).join(", ")})`);
  }
  const [defW, defH] = ratio ? RATIOS[ratio] : [1920, 1080];
  const W = Number(width || defW);
  const H = Number(height || defH);
  if(!Number.isSafeInteger(Number(samples))||Number(samples)<1)throw Error("Invalid sample count");
  clickTolerance=Number(clickTolerance);
  if(!Number.isFinite(clickTolerance)||clickTolerance<0)throw Error("Invalid click tolerance");
  const root=localAssets.local(projectDir,".","dir");
  if(![W,H].every(v=>Number.isSafeInteger(v)&&v>0))throw Error("Invalid dimensions");
  allowViewportClip=allowCollision=allowInnerClip=allowCursorTeleport=false;
  const config=async name=>{
    try{return JSON.parse(await readFile(localAssets.local(root,name,"output"),"utf8"))}
    catch(e){if(e.code==="ENOENT")return {};throw e}
  };
  const project=await config("project.json");
  const exemptions={...(await config("cues.json")).auditExemptions,...project.auditExemptions};
  const mediaOnly=project.canvasOnlyMedia===true&&typeof project.canvasOnlyMediaReason==="string"&&project.canvasOnlyMediaReason.trim();
  const {fpsNum:num,fpsDen:den}=cadence(fps);
  fps=num/den;dsf=Number(dsf);offset=Number(offset);
  if(![.5,1,2].includes(dsf)||!Number.isSafeInteger(offset)||offset<0)throw Error("Invalid DOM context");
  const settings={entry,width:W,height:H,num,den,dsf,offset,samples:Number(samples),clickTolerance,
    allowMeta,allowGrabOnElement,allowGrabOverText,allowDenseMicroText,allowStretch};
  const inputs=new Set();

  const server = createServer(async (req, res) => {
    try {
      const pathname = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
      if (pathname === "/favicon.ico") { res.writeHead(204); res.end(); return; }
      serveAsset(req,res,{root,entry:entry,pathname,MIME,inputs});
    } catch {
      res.writeHead(404);
      res.end("not found");
    }
  });

  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const port = server.address().port;
  const pageErrors = [];
  let browser;

  try {
    browser = await launchMutedChrome(pageErrors,{mediaChecks:true});
    await configure(browser,W,H,dsf,fps);
    await browser.call("Page.navigate", { url: `http://127.0.0.1:${port}/${entry}` });
    for (let i = 0; i < 200; i++) {
      const ready = await browser.evaluate("document.readyState === 'complete'").catch(() => false);
      if (ready) break;
      await new Promise((r) => setTimeout(r, 35));
    }
    await browser.evaluate(ready);
    const duration = Number(await browser.evaluate("Number(window.DURATION ?? 16)"));
    if(!(duration>0&&Number.isFinite(duration)))throw Error("Invalid duration");
    const hasRenderAt = await browser.evaluate("typeof window.renderAt === 'function'");
    if (!hasRenderAt) {
      return finishDom({
        width: W, height: H, duration, sampledFrames: 0, pageErrors,
        issues: [{ code: "missing-renderAt", severity: "error", t: 0, detail: "Page does not define window.renderAt(t)" }],
        notes: [], summaryByCode: { "missing-renderAt": 1 },
      });
    }

    const probeFnSrc = `(() => {
      function parseRgba(s) {
        const str = String(s || '').trim();
        const m = str.match(/rgba?\\(\\s*([\\d.]+)\\s*,\\s*([\\d.]+)\\s*,\\s*([\\d.]+)(?:\\s*[,/]\\s*([\\d.]+))?\\s*\\)/i);
        if (m) return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] == null ? 1 : Number(m[4])];
        // Computed color-mix() and explicit color(srgb ...) retain this syntax in Chrome.
        const srgb=str.match(/^color\\(srgb\\s+([\\d.]+)\\s+([\\d.]+)\\s+([\\d.]+)(?:\\s*\\/\\s*([\\d.]+))?\\)$/i);
        if(srgb)return [+srgb[1]*255,+srgb[2]*255,+srgb[3]*255,Number(srgb[4]??1)];
        const hm = str.match(/^#([0-9a-f]{3,8})$/i);
        if (hm) {
          const h = hm[1];
          if (h.length === 3) return [parseInt(h[0]+h[0],16), parseInt(h[1]+h[1],16), parseInt(h[2]+h[2],16), 1];
          if (h.length === 6) return [parseInt(h.slice(0,2),16), parseInt(h.slice(2,4),16), parseInt(h.slice(4,6),16), 1];
          if (h.length === 8) return [parseInt(h.slice(0,2),16), parseInt(h.slice(2,4),16), parseInt(h.slice(4,6),16), parseInt(h.slice(6,8),16)/255];
        }
        return null;
      }
      function compositeOver(src, dst) {
        const sa = Math.max(0, Math.min(1, src[3]));
        const da = Math.max(0, Math.min(1, dst[3]));
        const oa = sa + da * (1 - sa);
        if (oa <= 1e-4) return [0, 0, 0, 0];
        return [
          (src[0] * sa + dst[0] * da * (1 - sa)) / oa,
          (src[1] * sa + dst[1] * da * (1 - sa)) / oa,
          (src[2] * sa + dst[2] * da * (1 - sa)) / oa,
          oa,
        ];
      }
      function estimateBgImage(bgImg) {
        if (!bgImg || bgImg === 'none') return { bg: null, dynamic: false };
        if (/url\\(/i.test(bgImg) || /(conic-gradient|repeating-)/i.test(bgImg)) return { bg: null, dynamic: true };
        if (/(linear-gradient|radial-gradient)/i.test(bgImg)) {
          const tokens = bgImg.match(/rgba?\\([^)]+\\)|#[0-9a-f]{3,8}\\b/gi) || [];
          const parsed = tokens.map(parseRgba).filter(Boolean);
          if (parsed.length === 1) return { bg: parsed[0], dynamic: false };
          if (parsed.length === 2) {
            const l0 = relLum(parsed[0]), l1 = relLum(parsed[1]);
            if (Math.abs(l0 - l1) <= 0.18 && Math.abs(parsed[0][3] - parsed[1][3]) <= 0.25) {
              return {
                bg: [
                  (parsed[0][0] + parsed[1][0]) * 0.5,
                  (parsed[0][1] + parsed[1][1]) * 0.5,
                  (parsed[0][2] + parsed[1][2]) * 0.5,
                  (parsed[0][3] + parsed[1][3]) * 0.5,
                ],
                dynamic: false,
              };
            }
          }
          return { bg: null, dynamic: true };
        }
        return { bg: null, dynamic: true };
      }
      function relLum(rgb) {
        const f = (c) => { const v = c / 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
        return 0.2126 * f(rgb[0]) + 0.7152 * f(rgb[1]) + 0.0722 * f(rgb[2]);
      }
      function contrastRatio(c1, c2) {
        const l1 = relLum(c1), l2 = relLum(c2);
        return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
      }
      function checkFlags(el) {
        const set = new Set();
        let cur = el;
        while (cur && cur.nodeType === 1) {
          if (cur.getAttribute && cur.getAttribute('aria-hidden') === 'true') set.add('ignore');
          const dc = cur.getAttribute && cur.getAttribute('data-check');
          if (dc) dc.split(/\\s+/).forEach(k => k && set.add(k));
          cur = cur.parentElement;
        }
        return set;
      }
      function effectiveOpacity(el) {
        let op = 1;
        let cur = el;
        while (cur && cur.nodeType === 1) {
          const cs = getComputedStyle(cur);
          if (cs.display === 'none' || cs.visibility === 'hidden') return 0;
          op *= parseFloat(cs.opacity || '1');
          if (op <= 0.01) return 0;
          cur = cur.parentElement;
        }
        return op;
      }
      function hasCanvasBackdropFor(el, rect) {
        const scene = el.closest('.oil-scene') || document.body;
        if (!scene) return false;
        const canvases = scene.querySelectorAll('canvas');
        for (const cv of canvases) {
          if (el.contains(cv)) continue;
          if (effectiveOpacity(cv) <= 0.05) continue;
          const cr = cv.getBoundingClientRect();
          if (cr.width < 120 || cr.height < 80) continue;
          if (cr.right > rect.left && cr.left < rect.right && cr.bottom > rect.top && cr.top < rect.bottom) {
            return true;
          }
        }
        return false;
      }
      function effectiveBgContrast(el, textColor, rect) {
        const scene = el.closest('.oil-scene') || document.body;
        const canvasBehind = rect ? hasCanvasBackdropFor(el, rect) : false;
        const layers = [];
        let dynamicHit = false;
        let cur = el;
        while (cur && cur.nodeType === 1) {
          const cs = getComputedStyle(cur);
          const bg = parseRgba(cs.backgroundColor);
          // CSS paints background images above the element's background color.
          if (cs.backgroundImage && cs.backgroundImage !== 'none') {
            const imgRes = estimateBgImage(cs.backgroundImage);
            if (!imgRes.dynamic && imgRes.bg) {
              if (imgRes.bg[3] > 0.005) layers.push(imgRes.bg);
              if (imgRes.bg[3] >= 0.99) break;
            } else {
              dynamicHit = true;
              break;
            }
          }
          if (bg && bg[3] > 0.005) layers.push(bg);
          if (bg && bg[3] >= 0.99) break;
          if (cur === scene && canvasBehind) {
            dynamicHit = true;
            break;
          }
          cur = cur.parentElement;
        }
        if (!textColor) return null;
        if (!dynamicHit) {
          // Composite bottom-to-top onto default white browser canvas only if everything up to html is transparent
          let acc = [255, 255, 255, 1];
          for (let i = layers.length - 1; i >= 0; i--) {
            acc = compositeOver(layers[i], acc);
          }
          return Number(contrastRatio(textColor, acc).toFixed(2));
        }
        // Dynamic backing below: if solid layers above already provide strong alpha coverage (>=0.78), test worst-case over white & black
        let topAcc = [0, 0, 0, 0];
        for (let i = layers.length - 1; i >= 0; i--) {
          topAcc = compositeOver(layers[i], topAcc);
        }
        if (topAcc[3] >= 0.78) {
          const overW = compositeOver(topAcc, [255, 255, 255, 1]);
          const overB = compositeOver(topAcc, [0, 0, 0, 1]);
          return Number(Math.min(contrastRatio(textColor, overW), contrastRatio(textColor, overB)).toFixed(2));
        }
        return null;
      }
      function isSubtitleEl(el) {
        let cur = el;
        while (cur && cur.nodeType === 1) {
          if (cur.getAttribute && cur.getAttribute('data-role') === 'subtitle') return true;
          if (cur.id && /^subtitle/i.test(cur.id)) return true;
          if (typeof cur.className === 'string' && /(^|\\s)(subtitle-lane|subtitle-text|subtitle-bar|caption-lane|caption-text)(\\s|$)/i.test(cur.className)) return true;
          cur = cur.parentElement;
        }
        return false;
      }
      function stackZOf(el) {
        const cs = getComputedStyle(el);
        const z = cs.zIndex === 'auto' ? 0 : (parseInt(cs.zIndex, 10) || 0);
        const positioned = cs.position !== 'static' || z !== 0 || cs.transform !== 'none' || parseFloat(cs.opacity || '1') < 1;
        return { z, positioned };
      }
      function isPaintedAfter(ovEl, targetEl) {
        if (ovEl === targetEl || ovEl.contains(targetEl) || targetEl.contains(ovEl)) return false;
        const anc = new Set();
        let a = ovEl;
        while (a) { anc.add(a); a = a.parentElement; }
        let lca = targetEl;
        while (lca && !anc.has(lca)) lca = lca.parentElement;
        if (!lca) return false;
        let cOv = ovEl;
        while (cOv && cOv.parentElement !== lca) cOv = cOv.parentElement;
        let cTg = targetEl;
        while (cTg && cTg.parentElement !== lca) cTg = cTg.parentElement;
        if (!cOv || !cTg) return false;
        const zOv = stackZOf(cOv);
        const zTg = stackZOf(cTg);
        if (zOv.positioned && zTg.positioned) {
          if (zOv.z !== zTg.z) return zOv.z > zTg.z;
          return !!(cTg.compareDocumentPosition(cOv) & Node.DOCUMENT_POSITION_FOLLOWING);
        }
        if (zOv.positioned && !zTg.positioned) return zOv.z >= 0;
        if (!zOv.positioned && zTg.positioned) return zTg.z < 0;
        return !!(cTg.compareDocumentPosition(cOv) & Node.DOCUMENT_POSITION_FOLLOWING);
      }
      function collectOpaqueOverlays(W, H) {
        const ovs = [];
        const all = document.body.querySelectorAll('*');
        for (const el of all) {
          if (el.closest('[data-oil-cursor],[data-cursor-mode]'))continue;
          if (el.classList.contains('oil-stage') || el.tagName === 'SCRIPT' || el.tagName === 'STYLE') continue;
          const scene = el.closest('.oil-scene');
          if (scene && scene.dataset && scene.dataset.oilTransition === '1') continue;
          const cs = getComputedStyle(el);
          if (cs.display === 'none' || cs.visibility === 'hidden') continue;
          const bg = parseRgba(cs.backgroundColor);
          if (!bg || bg[3] < 0.90) continue;
          const op = effectiveOpacity(el);
          if (op < 0.90) continue;
          const r = el.getBoundingClientRect();
          if (r.width < 32 || r.height < 20 || r.right <= 0 || r.left >= W || r.bottom <= 0 || r.top >= H) continue;
          ovs.push({ el, rect: { left: r.left, top: r.top, right: r.right, bottom: r.bottom } });
        }
        return ovs;
      }
      function isFullyOccluded(targetEl, rect, overlays, detail) {
        const windowSelector='[data-window-active],[data-window-inactive="true"]';
        const back=detail&&targetEl.closest(windowSelector);
        let covered=false;
        for (const ov of overlays) {
          if (ov.el.contains(targetEl) || targetEl.contains(ov.el)) continue;
          if (ov.rect.left > rect.x + 2 || ov.rect.top > rect.y + 2 || ov.rect.right < rect.r - 2 || ov.rect.bottom < rect.b - 2) continue;
          if (!isPaintedAfter(ov.el, targetEl)) continue;
          const front=ov.el.closest(windowSelector);
          // Whatever the viewer was not told to read may go behind the next page or the window in use.
          if (detail && !targetEl.closest('[data-focus]') && (ov.rect.left<=2&&ov.rect.top<=2&&ov.rect.right>=innerWidth-2&&ov.rect.bottom>=innerHeight-2 ||
            front?.dataset.windowActive==="1"&&!front.contains(targetEl))) {covered=true;continue}
          if (back?.dataset.windowInactive!=="true" || back.dataset.windowActive==="1") return true;
          // A same-window cover or unrelated overlay still needs a diagnostic.
          if (!front || back.contains(front) || front.contains(back)) return true;
          covered=true;
        }
        if(covered)detail.otherWindow=true;
        return covered;
      }
      function selectorOf(el) {
        if (el.id) return '#' + el.id;
        const cls = typeof el.className === 'string' && el.className.trim()
          ? '.' + el.className.trim().split(/\\s+/).slice(0, 2).join('.')
          : '';
        return el.tagName.toLowerCase() + cls;
      }
      function domPathOf(node) {
        const parts = [];
        let cur = node;
        while (cur && cur !== document.body && cur.parentNode) {
          let idx = 0;
          let sib = cur.previousSibling;
          while (sib) { idx++; sib = sib.previousSibling; }
          parts.push(idx);
          cur = cur.parentNode;
        }
        return parts.reverse().join('/');
      }
      function composedMatrix(el) {
        const chain = [];
        let cur = el;
        let backfaceHidden = false;
        while (cur && cur.nodeType === 1) {
          const cs = getComputedStyle(cur);
          if (cs.backfaceVisibility === 'hidden') backfaceHidden = true;
          if (cs.transform && cs.transform !== 'none') chain.push(cs.transform);
          if(cs.scale && cs.scale!=='none'){
            const [x,y=x,z=1]=cs.scale.split(' ').map(v=>v.endsWith('%')?parseFloat(v)/100:Number(v));
            chain.push(new DOMMatrix().scale(x,y,z).toString());
          }
          cur = cur.parentElement;
        }
        let m = new DOMMatrix();
        for (let i = chain.length - 1; i >= 0; i--) {
          try { m = m.multiply(new DOMMatrix(chain[i])); } catch {}
        }
        return { m, backfaceHidden };
      }
      function ancestorBlurPx(el) {
        let cur = el;
        let maxB = 0;
        while (cur && cur.nodeType === 1) {
          const f = getComputedStyle(cur).filter || '';
          const m = f.match(/blur\\(([0-9.]+)px\\)/i);
          if (m) maxB = Math.max(maxB, parseFloat(m[1]) || 0);
          cur = cur.parentElement;
        }
        return maxB;
      }
      function isMirrored(el) {
        const { m, backfaceHidden } = composedMatrix(el);
        if (backfaceHidden) return false;
        const det2d = m.m11 * m.m22 - m.m12 * m.m21;
        return det2d < -0.05 || m.m33 < -0.08;
      }
      function matrixScale(el) {
        const { m } = composedMatrix(el);
        const sx = Math.hypot(m.m11, m.m12);
        const sy = Math.hypot(m.m21, m.m22);
        return Math.min(sx || 1, sy || 1);
      }
      function getClipAncestors(el,viewport=false) {
        const clips = [];
        let cur = el.parentElement;
        while (cur && cur.nodeType === 1 && cur !== document.documentElement) {
          const cs = getComputedStyle(cur);
          if ((viewport ? cur===document.body : cur.classList.contains('oil-odometer-mask')) || cur.classList.contains('oil-stage') || cur.classList.contains('oil-scene')) {
            cur = cur.parentElement;
            continue;
          }
          const explicit=cur.matches('[data-scroll-viewport],[data-check~="scroll-viewport"]');
          if (explicit || /hidden|clip|scroll|auto/.test(cs.overflowX+' '+cs.overflowY)) {
            clips.push({ box:cur, rect:cur.getBoundingClientRect(), allowH:cur.dataset.allowHClip==="true", ox:explicit?'clip':cs.overflowX, oy:explicit?'clip':cs.overflowY });
          }
          cur = cur.parentElement;
        }
        return clips;
      }
      function scanExpectSpecs() {
        const list = [];
        document.querySelectorAll('[data-expect]').forEach((el, idx) => {
          list.push({ id: idx, sel: selectorOf(el), spec: el.getAttribute('data-expect') || '' });
        });
        return list;
      }
      window.__oilSeek=async t=>{
        window.__OIL_T__=t;
        const fps=${fps},frameIndex=Math.round(t*fps);
        await window.__oilFrame(t,{globalFrame:${offset}+frameIndex,frameIndex,totalFrames:Math.max(1,Math.round(${duration}*fps)),
          fps,fpsNum:${num},fpsDen:${den},width:innerWidth,height:innerHeight,duration:${duration}});

      };
      window.__oilCovered=(el,r,cursors)=>{
        let x=Math.max(0,r.x),y=Math.max(0,r.y),right=Math.min(innerWidth,r.right),bottom=Math.min(innerHeight,r.bottom);
        for(const {rect,ox,oy} of getClipAncestors(el)){
          if(ox!=="visible"){x=Math.max(x,rect.left);right=Math.min(right,rect.right)}
          if(oy!=="visible"){y=Math.max(y,rect.top);bottom=Math.min(bottom,rect.bottom)}
        }
        return x>=right||y>=bottom||isFullyOccluded(el,{x,y,r:right,b:bottom},
          collectOpaqueOverlays(innerWidth,innerHeight).filter(o=>!cursors.some(c=>c.contains(o.el))));
      };
      function measureFrame() {
        const W = window.__OIL_W__ || window.innerWidth;
        const H = window.__OIL_H__ || window.innerHeight;
        const nodes = [];
        const transitionTexts = [];
        const blockMap = new Map();
        let nextBlockId = 1;
        function getBlockId(el) {
          let bp = el;
          while (bp && bp.parentElement && getComputedStyle(bp).display === 'inline') bp = bp.parentElement;
          if (!blockMap.has(bp)) blockMap.set(bp, nextBlockId++);
          return blockMap.get(bp);
        }

        const sceneEls = [...document.querySelectorAll('.oil-scene')];
        let transitionActive = false;
        let maxSceneOpacity = sceneEls.length ? 0 : 1;
        let topSceneExtremePolarity = false;
        let topSceneBg = null;
        for (const sc of sceneEls) {
          if (sc.dataset && sc.dataset.oilTransition === '1') transitionActive = true;
          const sop = effectiveOpacity(sc);
          if (sop > maxSceneOpacity) {
            maxSceneOpacity = sop;
            topSceneBg = parseRgba(getComputedStyle(sc).backgroundColor);
          }
        }
        const bodyBg = parseRgba(getComputedStyle(document.body).backgroundColor);
        const refSceneBg = (topSceneBg && topSceneBg[3] >= 0.85) ? topSceneBg : (bodyBg && bodyBg[3] >= 0.85 ? bodyBg : null);
        if (refSceneBg) {
          const lum = relLum(refSceneBg);
          if (lum < 0.03 || lum > 0.96) topSceneExtremePolarity = true;
        }

        const upscaled = [], blurOverReadableUi = [];
        const layers = [...document.querySelectorAll('[data-oil-optic="dof"],[data-oil-optic="halation"]')];
        const readableHosts = new Set();
        let framing = null;
        function visibleBox(el, r) {
          let x = Math.max(0, r.left), y = Math.max(0, r.top);
          let right = Math.min(W, r.right), bottom = Math.min(H, r.bottom);
          for (const {rect, ox, oy} of getClipAncestors(el)) {
            if (ox !== 'visible') { x = Math.max(x, rect.left); right = Math.min(right, rect.right); }
            if (oy !== 'visible') { y = Math.max(y, rect.top); bottom = Math.min(bottom, rect.bottom); }
          }
          return right > x && bottom > y ? {x,y,w:right-x,h:bottom-y} : null;
        }
        function foreground(el, r, readable = false) {
          const b = visibleBox(el, r);
          if (!b) return;
          if (readable && layers.length) {
            for (let p = el; p; p = p.parentElement) readableHosts.add(p);
          }
          if (isSubtitleEl(el) || checkFlags(el).has('backdrop')) return;
          if (!framing || b.w*b.h > framing.w*framing.h) framing = b;
        }
        function inspectImage(img, r) {
          const sw = img.naturalWidth, sh = img.naturalHeight;
          const flags = checkFlags(img);
          if (!sw || !sh || flags.has('backdrop') || flags.has('crop-ok-upscale') ||
              r.width < 24 || r.height < 24 || !visibleBox(img, r)) return;
          // Fit in local content space first, then apply the projected axis scales.
          const cs = getComputedStyle(img);
          const px = key => parseFloat(cs[key]) || 0;
          const dx = px('paddingLeft') + px('paddingRight') + px('borderLeftWidth') + px('borderRightWidth');
          const dy = px('paddingTop') + px('paddingBottom') + px('borderTopWidth') + px('borderBottomWidth');
          const w = px('width') - (cs.boxSizing === 'border-box' ? dx : 0);
          const h = px('height') - (cs.boxSizing === 'border-box' ? dy : 0);
          if (w <= 0 || h <= 0) return;
          const fit = cs.objectFit;
          let kx = w/sw, ky = h/sh;
          if (fit === 'cover') kx = ky = Math.max(kx,ky);
          if (fit === 'contain') kx = ky = Math.min(kx,ky);
          if (fit === 'scale-down') kx = ky = Math.min(1,kx,ky);
          if (fit === 'none') kx = ky = 1;
          const scaleX = kx*r.width/(w+dx), scaleY = ky*r.height/(h+dy);
          const sourceCrop = [Math.min(sw,w/kx),Math.min(sh,h/ky)];
          const rendered = [sourceCrop[0]*scaleX,sourceCrop[1]*scaleY];
          if (Math.min(...rendered) < 24 || Math.max(scaleX,scaleY) <= 1.18) return;
          const src = img.getAttribute('src') || img.currentSrc;
          upscaled.push({selector:selectorOf(img),src:src.startsWith('data:') ? src.slice(0,64)+'…' : src,
            fit,source:[sw,sh],sourceCrop,rendered,scaleX,scaleY,scale:Math.max(scaleX,scaleY)});
        }
        let fgCount = 0;
        let hasLargeCanvas = false,mediaStageRatio=0;
        for (const cv of document.querySelectorAll('canvas, video, img')) {
          const op = effectiveOpacity(cv);
          if (op < 0.05) continue;
          const r = cv.getBoundingClientRect();
          if (cv.tagName === 'IMG') inspectImage(cv, r);
          foreground(cv, r, cv.tagName === 'IMG');
          if (op < 0.35) continue;
          if (r.width * r.height < 400 || r.right <= 0 || r.left >= W || r.bottom <= 0 || r.top >= H) continue;
          fgCount++;
          if(cv.tagName!=='IMG'){
            const b=visibleBox(cv,r);
            if(b)mediaStageRatio=Math.max(mediaStageRatio,b.w*b.h/(W*H));
          }
          if (cv.tagName === 'CANVAS' && r.width * r.height >= W * H * 0.30 && op >= 0.45) {
            hasLargeCanvas = true;
          }
        }
        for (const sv of document.querySelectorAll('svg')) {
          if (sv.closest('defs, clipPath, mask, symbol')) continue;
          const op = effectiveOpacity(sv);
          if (op < 0.35) continue;
          const r = sv.getBoundingClientRect();
          if (r.width * r.height < 400 || r.right <= 0 || r.left >= W || r.bottom <= 0 || r.top >= H) continue;
          if (sv.querySelector('path, circle, rect, line, polygon, polyline, ellipse, text')) { fgCount++; foreground(sv,r); }
        }

        const opaqueOverlays = collectOpaqueOverlays(W, H);
        let centeredCardCount = 0;
        for (const el of document.body.querySelectorAll('div, section, article, main, aside')) {
          if (el.closest('[data-oil-cursor],[data-cursor-mode]'))continue;
          if (el.classList.contains('oil-stage') || el.classList.contains('oil-scene') || isSubtitleEl(el)) continue;
          const op = effectiveOpacity(el);
          if (op < 0.30) continue;
          const r = el.getBoundingClientRect();
          if (r.width * r.height < 1600 || r.right <= 0 || r.left >= W || r.bottom <= 0 || r.top >= H) continue;
          const cs = getComputedStyle(el);
          const bg = parseRgba(cs.backgroundColor);
          const hasBg = bg && bg[3] >= 0.25 && (!refSceneBg || Math.hypot(bg[0]-refSceneBg[0], bg[1]-refSceneBg[1], bg[2]-refSceneBg[2]) > 10);
          const bw = Math.max(parseFloat(cs.borderTopWidth)||0, parseFloat(cs.borderLeftWidth)||0);
          if (hasBg || bw >= 1) { fgCount++; foreground(el,r); }
          const rad = parseFloat(cs.borderTopLeftRadius || '0') || 0;
          const cx = r.left + r.width * 0.5;
          if (op >= 0.55 && rad >= 8 && r.width >= W * 0.45 && r.height >= H * 0.20 && r.top >= H * 0.26 && Math.abs(cx - W * 0.5) <= W * 0.16 && (hasBg || bw >= 1)) {
            centeredCardCount++;
          }
        }

        const metaLeaks=[],viewportClips=[],textChecks=[],leaves=[],nested=[],controlChecks=[];
        const seen=window.__oilSeen??=[],who=(...nodes)=>nodes.map(n=>{const i=seen.indexOf(n);return i<0?seen.push(n)-1:i});
        // Measure the control itself even when the label still fits or is
        // already completely hidden. crop-ok applies to the viewport, not its children.
        function inspectNested(el,r,control=false){
          if(!r.width||!r.height||!visibleBox(el,r)||
            el.closest('[data-oil-transition="1"],[data-split-transition="1"],[data-decorative="true"],[role="presentation"]'))return;
          for(let parent=el.parentElement;parent&&parent!==document.body;parent=parent.parentElement){
            if(parent.matches('.oil-scene,.oil-stage,.oil-odometer-mask'))continue;
            const cs=getComputedStyle(parent);
            if(/scroll|auto/.test(cs.overflowX)&&parent.scrollWidth>parent.clientWidth+1)continue;
            if(!parent.matches('[data-scroll-viewport],[data-check~="scroll-viewport"]')&&!/hidden|clip/.test(cs.overflowX))continue;
            const b=parent.getBoundingClientRect();
            if(!b.width||(!control&&r.width>=b.width*.85))continue;
            const scale=b.width/(parent.offsetWidth||b.width);
            const left=b.left+parent.clientLeft*scale,right=left+parent.clientWidth*scale;
            if(r.right<=left||r.left>=right)continue;
            const over=Math.max(left-r.left,r.right-right);
            nested.push({key:domPathOf(el)+"@"+domPathOf(parent),selector:selectorOf(el),
              container:selectorOf(parent),left:(r.left-left)/scale,right:(r.right-right)/scale,over,
              allowed:parent.dataset.allowHClip==="true",reason:parent.dataset.clipReason||""});
          }
        }
        const mainControls=[];
        const candidates=new Set(document.querySelectorAll('button,[role="button"],a[href],[role="link"],input,select,textarea,[data-interactive],[data-oil-primary]'));
        const targets=new Set();
        for(const e of window.__oilClickRows||[]){
          const at=e.tStart??e.at,sel=e.selector??e.attributes?.selector??(e.subject?.startsWith("#")?e.subject:null);
          if(!sel||Math.abs(window.__OIL_T__-at)>1/${fps})continue;
          try{const el=document.querySelector(sel);if(el){candidates.add(el);targets.add(el)}}catch{}
        }
        for(const el of candidates){
          const flags=checkFlags(el),r=el.getBoundingClientRect();
          if(effectiveOpacity(el)<=.15||flags.has("ignore")||flags.has("backdrop")||
             el.closest('[data-oil-transition="1"],[data-window-inactive="true"],[data-decorative="true"]'))continue;
          const projected=visibleBox(el,r);
          if(!r.width||!r.height)continue;
          const primary=targets.has(el)||el.matches("[data-oil-primary],[data-focus],:focus")||flags.has("focus");
          const selector=selectorOf(el),key=domPathOf(el);
          const add=(code,detail)=>controlChecks.push({key,code,selector,detail,x:r.left,y:r.top,primary});
          if(!projected){
            if(primary&&!flags.has("crop-ok")&&!flags.has("reveal-clip"))add("control-clipped","Primary target outside visible area");
            continue;
          }
          if(isFullyOccluded(el,{x:r.x,y:r.y,r:r.right,b:r.bottom},opaqueOverlays)){
            if(primary)add("control-occluded","Primary control completely hidden by an opaque layer");
            continue;
          }
          inspectNested(el,r,true);
          if(!flags.has("crop-ok")&&!flags.has("reveal-clip")){
            for(const {rect,oy} of getClipAncestors(el)){
              if(/hidden|clip/.test(oy)&&Math.max(rect.top-r.top,r.bottom-rect.bottom)>2){
                add("control-clipped","Ancestor clips control vertically");break;
              }
            }
          }
          if(!flags.has("crop-ok")&&!flags.has("reveal-clip")&&
              Math.max(-r.left,-r.top,r.right-W,r.bottom-H)>2)
            add("control-clipped","Control extends outside the visible viewport");
          if(!el.closest('[data-allow-overlap="true"]')){
            for(const q of mainControls){
              if(q.el.contains(el)||el.contains(q.el))continue;
              const w=Math.min(r.right,q.r.right)-Math.max(r.left,q.r.left);
              const h=Math.min(r.bottom,q.r.bottom)-Math.max(r.top,q.r.top);
              if(w>2&&h>2&&w*h>.2*Math.min(r.width*r.height,q.r.width*q.r.height))
                add("control-overlap","Overlapping controls: "+selector+" and "+selectorOf(q.el));
            }
            mainControls.push({el,r});
          }
        }
        const hands=[...document.querySelectorAll('[data-mode="hand-open"],[data-mode="hand-grab"],[data-cursor-mode="hand-open"],[data-cursor-mode="hand-grab"]')]
          .filter(node=>effectiveOpacity(node)>.15).map(node=>{
            // Kit cursors use a zero-sized wrapper whose projected origin is the hotspot.
            const r=node.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
            return {node,x,y};
          }).filter(({node,x,y})=>visibleBox(node,{left:x-.01,right:x+.01,top:y-.01,bottom:y+.01}));
        if(hands.length)for(const item of document.querySelectorAll('button,[role="button"],[data-card],[data-interactive],.card,.sticky,.note,.window')){
          if(item.closest('[data-window-drag-active="1"]')||item.matches('body,html,canvas,[data-oil-stage],[data-canvas-background],.oil-stage,.oil-scene')||effectiveOpacity(item)<=.15)continue;
          const b=visibleBox(item,item.getBoundingClientRect());
          if(!b)continue;
          for(const {node,x,y} of hands){
            if(node.contains(item)||x<b.x||x>b.x+b.w||y<b.y||y>b.y+b.h)continue;
            textChecks.push({code:"grab-on-element",selector:selectorOf(item),mode:node.dataset.cursorMode??node.dataset.mode,hotspot:{x,y},
              detail:"Grab hotspot is inside a control or card",fix:"Grab blank canvas or use bindWindowDrag for a title bar."});
          }
        }
        let microCount=0;
        function checkLeaf(el,txt,r,box,op,inSvg,node0){
          const selector=selectorOf(el),text=txt.slice(0,100);
          const detail={selector,text};
          for(const {node,x,y} of hands){
            if(node.contains(el)||el.closest('[data-window-drag-active="1"]')||x<box.x-6||x>box.x+box.w+6||y<box.y-6||y>box.y+box.h+6)continue;
            textChecks.push({...detail,code:"grab-over-text",hotspot:{x,y},mode:node.dataset.cursorMode??node.dataset.mode,
              detail:"Grab hotspot overlaps projected text",fix:"Use findSafeGrabPoint or dragTo with avoidCollision."});
          }
          if(!el.closest('[data-allow-stretch="true"]')){
            const m=(inSvg&&el.getScreenCTM?.())||composedMatrix(el).m;
            const sx=Math.hypot(m.m11,m.m12,m.m13),sy=Math.hypot(m.m21,m.m22,m.m23);
            if(sy>0&&Math.abs(sx/sy-1)>.0800001)textChecks.push({...detail,code:"text-aspect-distortion",
              scaleX:sx,scaleY:sy,detail:"Non-uniform text scale",fix:"Use proportional text scaling or data-allow-stretch=true."});
          }
          if(op>.25&&!el.closest('[data-allow-overlap="true"]')){
            for(const a of leaves){
              if(a.el.contains(el)||el.contains(a.el))continue;
              const b=a.box;
              const dx=Math.min(b.x+b.w,box.x+box.w)-Math.max(b.x,box.x);
              const dy=Math.min(b.y+b.h,box.y+box.h)-Math.max(b.y,box.y);
              if(dx<8||dy<8)continue;
              const fraction=dx*dy/Math.min(b.w*b.h,box.w*box.h);
              if(fraction>.25)textChecks.push({code:"text-collision",selector:a.selector+" × "+selector,
                text:a.text+" × "+text,who:who(node0,a.node),overlap:fraction,detail:"Projected text boxes collide",
                fix:"Separate text or declare intentional overlap with data-allow-overlap=true."});
            }
            leaves.push({el,selector,text,box,node:node0});
          }
          if(el.closest('[data-reveal-clip="true"]'))return false;
          for(let node=el;node&&node!==document.body;node=node.parentElement){
            if(node.matches('.oil-stage,.oil-scene,[data-scroll-viewport],[data-check~="scroll-viewport"]'))continue;
            const style=getComputedStyle(node);
            const x=node.dataset.allowHClip!=="true"&&/hidden|clip/.test(style.overflowX)&&node.scrollWidth>node.clientWidth+4;
            const y=/hidden|clip/.test(style.overflowY)&&node.scrollHeight>node.clientHeight+4;
            if(!x&&!y||style.textOverflow==='ellipsis'&&!el.closest('[data-focus]'))continue;
            const b=node.getBoundingClientRect();
            if((x&&(r.left<b.left||r.right>b.right))||(y&&(r.top<b.top||r.bottom>b.bottom))){
              textChecks.push({...detail,code:"inner-text-clip",container:selectorOf(node),who:who(node0,node),
                detail:"Overflow box cuts through text",fix:"Expand the box or mark a reveal with data-reveal-clip=true."});
              return true;
            }
          }
          return false;
        }
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        let tNode;
        while ((tNode = walker.nextNode())) {
          const txt = (tNode.nodeValue || '').trim().replace(/\\s+/g, ' ');
          if (!txt) continue;
          const el = tNode.parentElement;
          if (!el || ['SCRIPT', 'STYLE', 'DEFS', 'CLIPPATH', 'MASK', 'PATTERN', 'FILTER', 'SYMBOL', 'MARKER', 'TITLE', 'DESC'].includes(el.tagName)) continue;
          const inSvg = !!el.closest('svg');
          if (inSvg) {
            if (el.closest('defs, clipPath, mask, pattern, filter, symbol, marker, title, desc')) continue;
            if (!el.closest('text, tspan, textPath')) continue;
          }
          const sceneRoot = el.closest('.oil-scene');
          const sceneKey = sceneRoot ? (sceneRoot.id || domPathOf(sceneRoot)) : 'root';
          const inTransition = !!(sceneRoot && sceneRoot.dataset && sceneRoot.dataset.oilTransition === '1');
          const flags = checkFlags(el);
          const op = effectiveOpacity(el);
          if (op < 0.05) continue;
          const range = document.createRange();
          range.selectNodeContents(tNode);
          const r = range.getBoundingClientRect();
          const cs = getComputedStyle(el);
          if (/录制时口述|口述口径|内部备注|审片备注|测试口径|原片口径|混音包络|Foley|声画同步|关键帧|无边记|Freeform|lil-gui|白盒子|拓扑穿镜|Style Spec|X\\s+\\d{3,4}\\.\\d\\s+Y\\s+\\d{3,4}\\.\\d/i.test(txt) &&
              !el.closest('[data-allow-meta="1"]') && cs.visibility==='visible' &&
              (inSvg ? cs.fill!=='none' || cs.stroke!=='none' : parseRgba(cs.color)?.[3]>0) && visibleBox(el,r))
            metaLeaks.push({selector:selectorOf(el),text:txt.slice(0,140)});
          if (parseFloat(cs.fontSize) >= 18 && parseRgba(cs.color)?.[3] > 0) foreground(el,r,true);
          // Use the glyph range, including transforms and the moving portion of a transition.
          const clipOk=!!el.closest('[data-clip-ok="1"]');
          const viewportClip=op>.15 && parseFloat(cs.fontSize)>=18 && !clipOk &&
            r.width>0 && r.height>0 && r.left<W && r.top<H && r.right>0 && r.bottom>0 &&
            (r.left < -6 || r.top < -6 || r.right>W+6 || r.bottom>H+6) &&
            (inSvg ? cs.fill!=='none'||cs.stroke!=='none' : parseRgba(cs.color)?.[3]>0) &&
            !getClipAncestors(el,true).length;
          if(viewportClip)viewportClips.push({selector:selectorOf(el),text:txt.slice(0,140),who:who(tNode),
            rect:{left:r.left,top:r.top,right:r.right,bottom:r.bottom}});
          if (flags.has('ignore') || op <= 0.15) continue;

          const subFlag = isSubtitleEl(el);
          if (!subFlag && op >= 0.25) fgCount++;

          if (r.width < 2 || r.height < 2) continue;
          if (r.right <= -4 || r.left >= W + 4 || r.bottom <= -4 || r.top >= H + 4) continue;

          if (inSvg) {
            const fillNone = !cs.fill || cs.fill === 'none' || cs.fill === 'transparent';
            const strokeNone = !cs.stroke || cs.stroke === 'none' || parseFloat(cs.strokeWidth || '0') <= 0;
            if (fillNone && strokeNone) continue;
          }

          const lineRects = [...range.getClientRects()]
            .filter((lr) => lr.width >= 2 && lr.height >= 2)
            .map((lr) => ({ x: lr.left, y: lr.top, w: lr.width, h: lr.height, r: lr.right, b: lr.bottom }));
          const rectObj = { x: r.left, y: r.top, w: r.width, h: r.height, r: r.right, b: r.bottom };

          const cover={};
          const occluded=!inSvg&&isFullyOccluded(el,rectObj,opaqueOverlays,cover);
          const visible=!occluded&&(inSvg||parseRgba(cs.color)?.[3]>0)&&visibleBox(el,r);
          if(visible&&!inSvg&&!flags.has('backdrop')&&!el.closest('button,[role="button"],input,select,textarea,[data-interactive]'))
            inspectNested(el,r);
          const innerClip=visible&&checkLeaf(el,txt,r,visible,op,inSvg,tNode);
          if(el.closest('[data-allow-overlap="true"]'))flags.add('overlap-ok');
          if(el.closest('[data-reveal-clip="true"]'))flags.add('reveal-clip');
          const fontSize = parseFloat(cs.fontSize || '16');
          let effFont = fontSize * matrixScale(el);
          if (inSvg && typeof el.getScreenCTM === 'function') {
            try {
              const ctm = el.getScreenCTM();
              if (ctm) {
                const sx = Math.hypot(ctm.a, ctm.b);
                const sy = Math.hypot(ctm.c, ctm.d);
                effFont = fontSize * Math.min(sx || 1, sy || 1);
              }
            } catch {}
          }

          if(visible&&cs.visibility==="visible"&&effFont*1080/Math.min(W,H)<16)microCount++;
          if (inTransition && !subFlag && op > 0.15 && op < 0.85 && effFont >= 26) {
            transitionTexts.push({
              sceneKey,
              sel: selectorOf(el),
              text: txt.slice(0, 48),
              op: Number(op.toFixed(2)),
              effFont: Number(effFont.toFixed(1)),
              rect: rectObj,
              lines: lineRects.length ? lineRects : [rectObj],
            });
          }

          // Standard geometry checks only run for settled non-transition opacity >= 0.45
          if (inTransition || op < 0.45) continue;

          const color = inSvg ? null : parseRgba(cs.color);
          const contrast = inSvg ? null : effectiveBgContrast(el, color, r);
          const clips = getClipAncestors(el);
          const anchor=el.closest('[data-focus]:not([data-focus="false"])');
          const read=anchor?.dataset.readWindow?.split('..').map(Number);
          const focus=!!anchor && (!read || (window.__OIL_T__>=read[0] && window.__OIL_T__<=read[1]));
          const textEllipsis = cs.textOverflow === 'ellipsis' && !focus;
          const g=textEllipsis?el.getBoundingClientRect():r; // a line that ends in … fits its own box
          const edges=clips.map(({rect:b,ox,oy,allowH,box})=>{
            const x=/hidden|clip|scroll|auto/.test(ox), y=/hidden|clip|scroll|auto/.test(oy);
            return {x:g.left-b.left,y:g.top-b.top,
              centered:Math.abs((g.top+g.bottom-b.top-b.bottom)/2)<g.height/2,
              cutX:x&&!allowH&&(g.left<b.left-4||g.right>b.right+4),
              cutY:y&&(g.top<b.top-4||g.bottom>b.bottom+4),
              who:who(box)[0],
              outside:(x&&(g.right<=b.left||g.left>=b.right))||(y&&(g.bottom<=b.top||g.top>=b.bottom))};
          });
          let clipped = false;
          if (!textEllipsis) {
            if (inSvg) {
              const svgOwner = el.closest('svg');
              if (svgOwner) {
                const scs = getComputedStyle(svgOwner);
                if (/(hidden|clip)/.test(scs.overflowX) || /(hidden|clip)/.test(scs.overflowY)) {
                  const sr = svgOwner.getBoundingClientRect();
                  if (r.left < sr.left - 4 || r.right > sr.right + 4 || r.top < sr.top - 4 || r.bottom > sr.bottom + 4) {
                    clipped = true;
                  }
                }
              }
            } else {
              const selfBox = el.getBoundingClientRect();
              if ((/(hidden|clip|auto|scroll)/.test(cs.overflowX) && (r.left < selfBox.left - 4 || r.right > selfBox.right + 4)) ||
                  (/(hidden|clip|auto|scroll)/.test(cs.overflowY) && (r.top < selfBox.top - 4 || r.bottom > selfBox.bottom + 4))) {
                clipped = true;
              }
            }
          }

          nodes.push({
            key: domPathOf(tNode),
            who: who(tNode)[0],
            sceneKey,
            blockId: getBlockId(el),
            sel: selectorOf(el),
            text: txt.slice(0, 48),
            op: Number(op.toFixed(2)),
            rect: rectObj,
            lines: lineRects.length ? lineRects : [rectObj],
            effFont: Number(effFont.toFixed(1)),
            flags: [...flags],
            blurPx: Number(ancestorBlurPx(el).toFixed(1)),
            mirrored: inSvg ? false : isMirrored(el),
            inSvg,
            isSubtitle: subFlag,
            occluded, otherWindow:cover.otherWindow, innerClip,
            clipped, edges, focus, viewportClip, clipOk,
            contrast,
            hasShadow: !inSvg && cs.textShadow && cs.textShadow !== 'none',
          });
        }

        const expects = [];
        document.querySelectorAll('[data-expect]').forEach((el) => {
          const op = effectiveOpacity(el);
          const r = el.getBoundingClientRect();
          const inFrame = r.left >= -4 && r.top >= -4 && r.right <= W + 4 && r.bottom <= H + 4;
          const visible = op >= 0.45 && r.width > 2 && r.height > 2 && r.right > 0 && r.left < W && r.bottom > 0 && r.top < H;
          expects.push({ id: domPathOf(el), sel: selectorOf(el), spec: el.getAttribute('data-expect') || '', visible, inFrame });
        });

        // Detect true geometric preserve-3d Z-plane intersection (exact 4-corner plane-equation sign change on 2D overlap!)
        // Zero false positives on parallel tilted cards / Coverflow stacks; catches nested wrappers & off-center transform-origin flips.
        const zIntersections = [];
        function localMatrixWithOrigin(el) {
          const cs = getComputedStyle(el);
          const oxStr = (cs.transformOrigin || '0px 0px').split(/\\s+/);
          const ox = parseFloat(oxStr[0]) || 0;
          const oy = parseFloat(oxStr[1]) || 0;
          const oz = parseFloat(oxStr[2]) || 0;
          let m = new DOMMatrix().translate(el.offsetLeft || 0, el.offsetTop || 0, 0);
          m = m.translate(ox, oy, oz);
          if (cs.translate && cs.translate !== 'none') {
            const p = cs.translate.split(/\\s+/).map((v) => parseFloat(v) || 0);
            m = m.translate(p[0] || 0, p[1] || 0, p[2] || 0);
          }
          if (cs.rotate && cs.rotate !== 'none') {
            try { m = m.multiply(new DOMMatrix('rotate(' + cs.rotate + ')')); } catch {}
          }
          if (cs.scale && cs.scale !== 'none') {
            const p = cs.scale.split(/\\s+/).map((v) => parseFloat(v) || 1);
            m = m.scale(p[0] ?? 1, p[1] ?? p[0] ?? 1, p[2] ?? 1);
          }
          if (cs.transform && cs.transform !== 'none') {
            try { m = m.multiply(new DOMMatrix(cs.transform)); } catch {}
          }
          return m.translate(-ox, -oy, -oz);
        }
        function solvePlane(el, accM) {
          const ow = el.offsetWidth || el.getBoundingClientRect().width;
          const oh = el.offsetHeight || el.getBoundingClientRect().height;
          if (ow < 40 || oh < 40) return null;
          // Evaluate 3 non-collinear corners in container 3D space
          const p0 = accM.transformPoint(new DOMPoint(0, 0, 0));
          const p1 = accM.transformPoint(new DOMPoint(ow, 0, 0));
          const p2 = accM.transformPoint(new DOMPoint(0, oh, 0));
          // Normal of plane in container space: n = (p1-p0) x (p2-p0)
          const ux = p1.x - p0.x, uy = p1.y - p0.y, uz = p1.z - p0.z;
          const vx = p2.x - p0.x, vy = p2.y - p0.y, vz = p2.z - p0.z;
          const nx = uy * vz - uz * vy;
          const ny = uz * vx - ux * vz;
          const nz = ux * vy - uy * vx;
          if (Math.abs(nz) < 1e-3) return null; // edge-on (~90deg), zero visible area
          const cs = getComputedStyle(el);
          if (cs.backfaceVisibility === 'hidden' && nz < 0) return null; // hidden backface
          // Solve z(x,y) = a*x + b*y + c in container XY space
          const a = -nx / nz;
          const b = -ny / nz;
          const c = p0.z - a * p0.x - b * p0.y;
          // Compute 2D axis-aligned box in container XY space from all 4 transformed corners
          const p3 = accM.transformPoint(new DOMPoint(ow, oh, 0));
          const xs = [p0.x, p1.x, p2.x, p3.x];
          const ys = [p0.y, p1.y, p2.y, p3.y];
          return {
            a, b, c,
            tilt: Math.hypot(a, b),
            box: { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) },
          };
        }
        // Only inspect top-level preserve-3d roots (avoid re-checking nested subtrees twice)
        const p3dRoots = [...document.querySelectorAll('*')].filter((el) => {
          if (el.tagName === 'BODY' || el.tagName === 'HTML') return false;
          const sceneRoot = el.closest('.oil-scene');
          if (sceneRoot && sceneRoot.dataset && sceneRoot.dataset.oilTransition === '1') return false;
          if (getComputedStyle(el).transformStyle !== 'preserve-3d') return false;
          if (effectiveOpacity(el) < 0.45) return false;
          const p = el.parentElement;
          return !p || getComputedStyle(p).transformStyle !== 'preserve-3d';
        });
        for (const root of p3dRoots) {
          const leaves = [];
          function collectLeaves(node, parentM, groupIdx) {
            let idx = 0;
            for (const ch of node.children) {
              if (ch.nodeType !== 1) continue;
              const gId = groupIdx == null ? idx++ : groupIdx;
              const flags = checkFlags(ch);
              if (flags.has('ignore') || flags.has('z-overlap-ok')) continue;
              if (effectiveOpacity(ch) < 0.45) continue;
              const r = ch.getBoundingClientRect();
              if (r.width < 20 || r.height < 20 || r.right <= 0 || r.left >= W || r.bottom <= 0 || r.top >= H) continue;
              const curM = parentM.multiply(localMatrixWithOrigin(ch));
              const cs = getComputedStyle(ch);
              const isWrapper3D = cs.transformStyle === 'preserve-3d' && ch.children.length > 0;
              if (isWrapper3D) {
                collectLeaves(ch, curM, gId);
              } else {
                const pl = solvePlane(ch, curM);
                if (pl) leaves.push({ sel: selectorOf(ch), group: gId, pl });
              }
            }
          }
          collectLeaves(root, new DOMMatrix(), null);
          for (let i = 0; i < leaves.length; i++) {
            for (let j = i + 1; j < leaves.length; j++) {
              const A = leaves[i], B = leaves[j];
              if (A.group === B.group) continue; // front/back faces of same card never slice each other
              if (A.pl.tilt < 0.08 && B.pl.tilt < 0.08) continue; // both flat coplanar -> no 3D plane slicing
              const ix0 = Math.max(A.pl.box.x0, B.pl.box.x0);
              const iy0 = Math.max(A.pl.box.y0, B.pl.box.y0);
              const ix1 = Math.min(A.pl.box.x1, B.pl.box.x1);
              const iy1 = Math.min(A.pl.box.y1, B.pl.box.y1);
              if (ix1 - ix0 <= 12 || iy1 - iy0 <= 12) continue;
              const corners = [[ix0, iy0], [ix1, iy0], [ix0, iy1], [ix1, iy1]];
              let minDz = Infinity, maxDz = -Infinity;
              for (const [cx, cy] of corners) {
                const dz = (A.pl.a * cx + A.pl.b * cy + A.pl.c) - (B.pl.a * cx + B.pl.b * cy + B.pl.c);
                if (dz < minDz) minDz = dz;
                if (dz > maxDz) maxDz = dz;
              }
              if (minDz < -8 && maxDz > 8) {
                zIntersections.push({
                  parent: selectorOf(root),
                  a: A.sel,
                  b: B.sel,
                  minDz: Number(minDz.toFixed(1)),
                  maxDz: Number(maxDz.toFixed(1)),
                });
              }
            }
          }
        }
        // Non-blocking aesthetic advisories: scattered tacky pill cloud & centered dashed placeholder box
        const pillCloudCandidates = [];
        const dashedBoxes = [];
        const minDashedArea = W * H * 0.15;
        for (const el of document.body.querySelectorAll('div, span, a, button, li, section, article, aside, label, p')) {
          if (el.closest('[data-oil-cursor],[data-cursor-mode]'))continue;
          if (el.classList.contains('oil-stage') || el.classList.contains('oil-scene') || isSubtitleEl(el)) continue;
          const sceneRoot = el.closest('.oil-scene');
          if (sceneRoot && sceneRoot.dataset && sceneRoot.dataset.oilTransition === '1') continue;
          const flags = checkFlags(el);
          if (flags.has('ignore')) continue;
          const op = effectiveOpacity(el);
          if (op < 0.35) continue;
          const r = el.getBoundingClientRect();
          if (r.width < 20 || r.height < 20 || r.right <= 0 || r.left >= W || r.bottom <= 0 || r.top >= H) continue;
          const cs = getComputedStyle(el);

          // 1) Centered large rounded dashed placeholder box (>15% canvas area, exempts 1px engineering rules)
          if (!flags.has('dashed-ok') && r.width * r.height >= minDashedArea) {
            const bStyles = [cs.borderTopStyle, cs.borderRightStyle, cs.borderBottomStyle, cs.borderLeftStyle];
            const bWidths = [parseFloat(cs.borderTopWidth) || 0, parseFloat(cs.borderRightWidth) || 0, parseFloat(cs.borderBottomWidth) || 0, parseFloat(cs.borderLeftWidth) || 0];
            let dashedSides = 0;
            for (let si = 0; si < 4; si++) {
              if (bStyles[si] === 'dashed' && bWidths[si] >= 1.5) dashedSides++;
            }
            const rad = parseFloat(cs.borderTopLeftRadius || '0') || 0;
            const cx = r.left + r.width * 0.5;
            if (dashedSides >= 3 && rad >= 6 && Math.abs(cx - W * 0.5) <= W * 0.22) {
              dashedBoxes.push({
                sel: selectorOf(el),
                sceneId: sceneRoot ? (sceneRoot.id || domPathOf(sceneRoot)) : 'root',
                areaPct: Number(((r.width * r.height) / (W * H) * 100).toFixed(1)),
                maxBorderPx: Number(Math.max(...bWidths).toFixed(1)),
                rad: Number(rad.toFixed(1)),
              });
            }
          }

          // 2) Small high-radius capsule pill candidate
          if (!flags.has('pill-ok') && r.width >= 48 && r.width <= Math.max(460, W * 0.42) && r.height >= 22 && r.height <= 120 && r.width >= r.height * 1.18) {
            const radRaw = parseFloat(cs.borderTopLeftRadius || '0') || 0;
            const isPctPill = /%/.test(cs.borderTopLeftRadius || '') && radRaw >= 45;
            const isHighRadius = isPctPill || radRaw >= Math.min(r.height * 0.45, 999) && radRaw >= 14;
            if (isHighRadius && visibleBox(el,r)) {
              const txt = (el.textContent || '').trim().replace(/\\s+/g, ' ');
              if (txt.length >= 1 && txt.length <= 28) {
                const bg = parseRgba(cs.backgroundColor);
                const bw = Math.max(parseFloat(cs.borderTopWidth) || 0, parseFloat(cs.borderLeftWidth) || 0);
                if ((bg && bg[3] >= 0.08) || bw >= 1) {
                  pillCloudCandidates.push({
                    el,
                    sel: selectorOf(el),
                    styleKey:el.querySelector("img,svg,canvas,video,i")?null:
                      [cs.backgroundColor,cs.borderColor,cs.fontFamily,cs.fontSize,cs.fontWeight,cs.color].join("|"),
                    text: txt,
                    cx: r.left + r.width * 0.5,
                    cy: r.top + r.height * 0.5,
                    w: r.width,
                    h: r.height,
                  });
                }
              }
            }
          }
        }

        // Deduplicate nested pills (keep innermost visible pill) and detect scattered similar-sized cloud (>=5 pills, not a compact single toolbar row)
        const leafPills = pillCloudCandidates.filter((p) => !pillCloudCandidates.some((q) => q !== p && p.el.contains(q.el)));
        let pillCloud = null;
        if (leafPills.length >= 5) {
          const heights = leafPills.map((p) => p.h).sort((a, b) => a - b);
          const medH = heights[Math.floor(heights.length * 0.5)];
          const similar = leafPills.filter((p) => p.h >= medH * 0.55 && p.h <= medH * 1.85);
          if (similar.length >= 5) {
            const ys = similar.map((p) => p.cy);
            const xs = similar.map((p) => p.cx);
            const ySpan = Math.max(...ys) - Math.min(...ys);
            const xSpan = Math.max(...xs) - Math.min(...xs);
            // Count distinct vertical bands (separates scattered cloud from compact horizontal toolbar / single row)
            const sortedYs = [...ys].sort((a, b) => a - b);
            let bands = 1;
            for (let i = 1; i < sortedYs.length; i++) {
              if (sortedYs[i] - sortedYs[i - 1] > medH * 0.65) bands++;
            }
            // Also distinguish compact aligned table/list column (all X aligned within tiny jitter) from scattered cloud
            const xBuckets = new Set(xs.map((x) => Math.round(x / Math.max(48, W * 0.08))));
            const groups=new Map();
            for(const p of similar)if(p.styleKey)groups.set(p.styleKey,1+(groups.get(p.styleKey)||0));
            const matching=Math.max(0,...groups.values());
            if (matching>=14 || (bands >= 3 && ySpan > medH * 2.2 && xSpan > W * 0.16 && xBuckets.size >= 2)) {
              pillCloud = {
                matching,
                count: similar.length,
                bands,
                sampleTexts: similar.slice(0, 6).map((p) => p.text),
              };
            }
          }
        }

        const activeSceneId = (() => {
          let bestId = 'root', bestOp = 0;
          for (const sc of sceneEls) {
            const sop = effectiveOpacity(sc);
            if (sop > bestOp) { bestOp = sop; bestId = sc.id || domPathOf(sc); }
          }
          return bestId;
        })();
        for (const layer of layers) {
          const host = layer.parentElement;
          if (!readableHosts.has(host) || host.closest('[data-blur-ok="backdrop"]')) continue;
          const cs = getComputedStyle(layer);
          const filters = cs.backdropFilter + ' ' + cs.filter;
          // Halation can be deliberately faint (0.06 * 0.32). Only zero disables it.
          if (!layer.checkVisibility({opacityProperty:true,visibilityProperty:true}) ||
              !visibleBox(layer,layer.getBoundingClientRect()) ||
              ![...filters.matchAll(/blur\\(([0-9.]+)px\\)/g)].some(m => Number(m[1]) > 0)) continue;
          blurOverReadableUi.push({container:selectorOf(host),layer:layer.dataset.oilOptic});
        }
        const visible=e=>effectiveOpacity(e)>.05&&visibleBox(e,e.getBoundingClientRect());
        const canvases=[...document.querySelectorAll("canvas:not([data-canvas-background]):not([data-decorative]):not([aria-hidden=true])")]
          .filter(visible).map(c=>{
            const r=visibleBox(c,c.getBoundingClientRect());
            return {x:r.x,y:r.y,r:r.x+r.w,b:r.y+r.h};
          });
        const xs=[...new Set(canvases.flatMap(c=>[c.x,c.r]))].sort((a,b)=>a-b);
        let area=0;
        for(let i=1;i<xs.length;i++){
          let bottom=0;
          for(const c of canvases.filter(c=>c.x<xs[i]&&c.r>=xs[i]).sort((a,b)=>a.y-b.y)){
            area+=(xs[i]-xs[i-1])*Math.max(0,c.b-Math.max(bottom,c.y));bottom=Math.max(bottom,c.b);
          }
        }
        const controls=[...document.querySelectorAll("button,input,textarea,select,[role=button],[data-interactive],[data-oil-craft],progress,meter,[role=slider]")].filter(visible);
        const semantics=new Set([...nodes.filter(n=>!n.occluded&&n.rect.r>0&&n.rect.b>0&&n.rect.x<W&&n.rect.y<H).map(n=>n.key),...controls.map(domPathOf)]);
        const declared=typeof window.__oilCanvasCoverage==="function"?window.__oilCanvasCoverage(window.__OIL_T__):window.__oilCanvasCoverage;
        const objects=declared?.objects??declared??[];
        let count=0;
        for(const o of Array.isArray(objects)?objects:[]){
          const box=o?.bounds??o?.rect??o??{},x=box.x,y=box.y,w=box.width??box.w,h=box.height??box.h;
          if(![x,y,w,h].every(Number.isFinite)||w<=0||h<=0)continue;
          const rect={x,y,w,h,r:x+w,b:y+h},id="canvas:"+String(o.id??count);
          if(x<0||y<0||rect.r>W||rect.b>H)textChecks.push({code:"text-offscreen",selector:id,text:String(o.text??o.label??id),detail:"Canvas bounds outside viewport",rect});
          nodes.push({key:id,sel:id,sceneKey:"root",blockId:id+count,text:String(o.text??o.label??id),
            op:1,rect,lines:[rect],effFont:h,focus:true,flags:["safe-ok"],edges:[]});
          count++;
        }
        const insufficient=area>W*H*.4&&semantics.size<3&&!count;
        const coverage={checkedObjects:semantics.size+count,canvasAreaRatio:area/(W*H),
          unobservableRegions:insufficient?canvases:[]};
        const regions=${JSON.stringify(project.overlayRegions??[]).replaceAll("<","\\u003c")};
        const outside=(x,y)=>!regions.some(r=>x>=r.x&&x<=r.x+r.width&&y>=r.y&&y<=r.y+r.height);
        const uiState=JSON.stringify([nodes.filter(n=>!n.isSubtitle&&outside(n.rect.x+n.rect.w/2,n.rect.y+n.rect.h/2)).map(n=>[n.text,n.rect.x,n.rect.y]),controls.filter(e=>{
          const r=e.getBoundingClientRect();return outside(r.x+r.width/2,r.y+r.height/2);
        }).map(e=>{
          const css=getComputedStyle(e),r=e.getBoundingClientRect();
          return [e.value,e.checked,e.className,e.getAttribute("aria-pressed"),e.getAttribute("aria-valuenow"),css.backgroundColor,css.color,r.x,r.y,r.width];
        })]);
        return {
          coverage,uiState,
          hasCursor:!!document.querySelector('[data-oil-cursor],[data-cursor-mode]'),
          canvasColor:refSceneBg?"#"+refSceneBg.slice(0,3).map(v=>Math.round(v).toString(16).padStart(2,"0")).join(""):null,
          upscaled, blurOverReadableUi, framing,
          W, H, nodes, transitionTexts, expects, zIntersections,
          transitionActive, maxSceneOpacity, topSceneExtremePolarity, fgCount, hasLargeCanvas,
          metaLeaks, viewportClips, nested, controlChecks, textChecks:microCount>=14?[...textChecks,{
            code:"micro-text-crowding",selector:"body",count:microCount,
            detail:microCount+" visible text nodes below 16px at a 1080px short edge"
          }]:textChecks, mediaStageRatio, centeredCardCount, activeSceneId, pillCloud, dashedBoxes,
        };
      }
      // Text faults count when a viewer has time to read. Look a little before and after:
      // words still travelling, or still being uncovered, are motion and not a layout fault.
      window.__OIL_RESTS__=async(ids,t,duration,fps,pair)=>{
        const [node,other]=ids.map(i=>window.__oilSeen[i]),rectOf=n=>{if(!n?.isConnected)return null;if(n.nodeType===1)return n.getBoundingClientRect();const g=document.createRange();g.selectNodeContents(n);return g.getBoundingClientRect()};
        const host=n=>n.nodeType===1?n:n.parentElement,at=[];
        const times=[-.4,-.2,0,.2,.4].map(d=>t+d).filter(v=>v>=0&&v<=duration-1/fps+1e-6);
        for(const v of times){
          await window.__oilSeek(v);
          const a=rectOf(node),b=other?rectOf(other):{left:0,top:0,width:0,height:0};
          if(!a||!b||effectiveOpacity(host(node))<.25||pair&&effectiveOpacity(host(other))<.25){at.push(null);continue}
          if(pair){
            // One text passing behind an opaque window or card is covered, not printed over.
            const shown=(n,r)=>getClipAncestors(host(n)).concat({rect:host(n).getBoundingClientRect(),self:getComputedStyle(host(n)).overflowX}).filter(c=>c.ox||/hidden|clip/.test(c.self)).reduce((v,c)=>({left:Math.max(v.left,c.rect.left),top:Math.max(v.top,c.rect.top),right:Math.min(v.right,c.rect.right),bottom:Math.min(v.bottom,c.rect.bottom)}),r);
            const p=shown(node,a),z=shown(other,b);
            if(Math.min(p.right,z.right)-Math.max(p.left,z.left)<4||Math.min(p.bottom,z.bottom)-Math.max(p.top,z.top)<4){at.push(null);continue}
            const q={left:Math.max(a.left,b.left),top:Math.max(a.top,b.top),right:Math.min(a.right,b.right),bottom:Math.min(a.bottom,b.bottom)};
            // Frosted glass hides what is under it as well as paint does.
            const glass=[...document.body.querySelectorAll('*')].filter(e=>parseFloat(/blur\\(([\\d.]+)px/.exec(getComputedStyle(e).backdropFilter)?.[1])>=16&&effectiveOpacity(e)>=.9).map(el=>({el,rect:el.getBoundingClientRect()}));
            const sheet=[...collectOpaqueOverlays(W0(),H0()),...glass].some(o=>o.rect.left<=q.left+2&&o.rect.top<=q.top+2&&o.rect.right>=q.right-2&&o.rect.bottom>=q.bottom-2&&
              [node,other].some(n=>!o.el.contains(host(n))&&isPaintedAfter(o.el,host(n))));
            if(sheet){at.push(null);continue}
          }
          at.push([a.left-b.left,a.top-b.top,other&&!pair?b.width:0,other&&!pair?b.height:0]);
        }
        const drift=other?4:16,span=Math.min(.4,times.at(-1)-times[0])-1e-6;
        return at.some((p,i)=>p&&at.some((q,j)=>j>=i&&times[j]-times[i]>=span&&times[i]<=t+1e-6&&times[j]>=t-1e-6&&at.slice(i,j+1).every(m=>m&&m.every((v,k)=>Math.abs(v-p[k])<=drift))));
      };
      const W0=()=>innerWidth,H0=()=>innerHeight;
      window.__OIL_SCAN_EXPECTS__ = scanExpectSpecs;
      window.__OIL_MEASURE_DOM__ = measureFrame;
      // Only suspect jumps need extra subframes. A fast eased trajectory has
      // intermediate points, a cut has no such points even after bisection.
      window.__OIL_CURSOR_SCAN__=async(duration,cuts,fps)=>{
        const selector='[data-oil-cursor],[data-cursor-mode]';
        const issues=[];
        async function seek(t){
          window.__OIL_T__=t;
          await window.__oilSeek(t);
  
          const points=new Map();
          if(document.querySelector('[data-oil-transition="1"]'))return points;
          for(const node of document.querySelectorAll(selector)){
            if(effectiveOpacity(node)<=.25)continue;
            const key=node.id||domPathOf(node);
            const r=node.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
            if(x<0||y<0||x>innerWidth||y>innerHeight)continue;
            if(node.__oilSchedule)for(const c of node.__oilSchedule.conflicts){
              if(c.hard&&Math.abs(c.at-t)<1/fps&&!issues.some(r=>r.t===c.at&&r.code==="cursor-lock-conflict"))
                issues.push({code:"cursor-lock-conflict",t:c.at,selector:selectorOf(node),detail:"Zero-duration move, missing "+c.missingMs+"ms"});
            }
            points.set(key,{x,y,t,selector:selectorOf(node)});
          }
          return points;
        }
        const events=window.__OIL_EVENTS__||[];
        for(const e of Array.isArray(events)?events:events.events||[])if(["cut","transition","hardCut"].includes(e.kind))cuts.push([e.tStart,e.tEnd]);
        const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
        const n=Math.max(0,Math.round(duration*fps)-1);
        let prev=await seek(0);
        for(let i=1;i<=n;i++){
          const next=await seek(i/fps);
          for(const [id,b] of next){
            const a=prev.get(id);
            if(!a||cuts.some(([s,e])=>s<=b.t&&e>=a.t))continue;
            const delta=dist(a,b),speed=delta/(b.t-a.t);
            if(speed>2600&&!issues.some(x=>x.code==="cursor-speed"&&x.selector===b.selector))
              issues.push({code:"cursor-speed",selector:b.selector,t:b.t,speed,detail:"Estimated "+Math.round(speed)+" CSS px/s"});
            if(delta<=Math.min(innerWidth,innerHeight)*.25)continue;
            let left=a,right=b,continuous=false;
            for(let j=0;j<24;j++){
              const mid=(await seek((left.t+right.t)/2)).get(id);
              if(!mid||Math.min(dist(a,mid),dist(mid,b))>.08*delta){continuous=true;break}
              if(dist(a,mid)<dist(mid,b))left=mid;else right=mid;
            }
            if(!continuous)issues.push({code:"cursor-teleport",severity:"error",selector:b.selector,t:right.t,
              delta,speed,from:a,to:b,detail:"Visible cursor jumped without intermediate positions"});
          }
          prev=next;
        }
        return issues;
      };
    })()`;
    await browser.evaluate(probeFnSrc);

    async function renderAndMeasure(t) {
      return await browser.evaluate(`(async () => {
        await window.__oilSeek(${t});
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
        return window.__OIL_MEASURE_DOM__();
      })()`);
    }

    // Pre-scan [data-expect] specs and inject exact contract timestamps + duration-scaled density floor
    const rawExpects = await browser.evaluate("window.__OIL_SCAN_EXPECTS__()");
    const timeSet = new Set([0,Math.max(0,Math.round(duration*fps)-1)/fps]);
    const parsedSamples = Number(samples);
    if (!Number.isFinite(parsedSamples) || parsedSamples <= 0) {
      throw new Error(`Invalid --samples "${samples}" (must be a positive number)`);
    }
    const n = Math.max(6, Math.max(parsedSamples, Math.min(48, Math.ceil(duration * 1.25))));
    const tStart = Math.min(0.35, duration * 0.08);
    const tEnd = Math.max(tStart + 0.1, duration - 0.25);
    for (let i = 0; i < n; i++) {
      timeSet.add(Number((tStart + ((tEnd - tStart) * i) / Math.max(1, n - 1)).toFixed(3)));
    }
    for (const ex of rawExpects) {
      const toks = ex.spec.trim().split(/\s+/);
      for (let i = 0; i < toks.length; i++) {
        if (toks[i] === "in-by" && toks[i + 1]) {
          const tv = Number(toks[++i]);
          if (Number.isFinite(tv)) timeSet.add(Number(Math.min(duration - 0.02, Math.max(0, tv + 0.05)).toFixed(3)));
        } else if (toks[i] === "gone-by" && toks[i + 1]) {
          const tv = Number(toks[++i]);
          if (Number.isFinite(tv)) timeSet.add(Number(Math.min(duration - 0.02, Math.max(0, tv + 0.14)).toFixed(3)));
        } else if (toks[i] === "hold" && toks[i + 1]) {
          i++;
        }
      }
    }
    const authored=await config("events.json");
    const external=Array.isArray(authored)?authored:authored.events??[];
    const registered=await browser.evaluate("(()=>{const e=window.__OIL_EVENTS__??[],c=window.__oilClickTargets??[];return [...(e.events??e),...(c.events??c)]})()");
    const clicks=[...external,...registered].filter(e=>e.kind==="click"||e.at!=null||/^click/i.test(e.id??""));
    await browser.evaluate("window.__oilClickRows="+JSON.stringify(clicks));
    for(const event of [...external,...registered]){
      if(!/click|focus|reveal|drag|cut|transition|tap/i.test(event.kind??event.type??"click"))continue;
      for(const anchor of [event.tStart??event.at,event.tEnd,event.peak])if(Number.isFinite(anchor))
        for(const dt of [-1/fps,0,1/fps])if(anchor+dt>=0&&anchor+dt<duration)timeSet.add(anchor+dt);
    }
    const promises=[...(project.stateChanges??[]),...[...external,...registered]
      .filter(e=>e.attributes?.stateChange&&e.layer!=="subtitle").map(e=>({id:e.subject,...e.attributes.stateChange}))];
    const stateProbes=[];
    // Independent of compressed pixels. Compare the same crop in the two
    // declared windows, with foreground cursors and captions suppressed.
    for(const c of promises){
      if(c.selector){
        const boxes=[];
        for(const [a,b] of [c.before,c.after]){
          const box=await browser.evaluate(`(async()=>{
            await window.__oilSeek(${Math.floor((a+b)*fps/2)/fps});
            const el=document.querySelector(${JSON.stringify(c.selector)});
            if(!el?.checkVisibility({opacityProperty:true,visibilityProperty:true}))return null;
            const r=el.getBoundingClientRect();
            return [r.x/innerWidth,r.y/innerHeight,r.width/innerWidth,r.height/innerHeight];
          })()`);
          if(!box||!box[2]||!box[3])throw Error("Missing state target "+c.selector);
          boxes.push(box);
        }
        if(boxes[0].some((v,i)=>Math.abs(v-boxes[1][i])*(i%2?H:W)>2))throw Error("Unstable state selector "+c.selector);
        c.roi=boxes[0];
      }
      if(c.anchor){
        const [x,y,w,h]=c.roi??[0,0,1,1],[u,v,a,b]=c.anchor;
        c.roi=[x+w*u,y+h*v,w*a,h*b];
      }
      if(!c.roi?.every(Number.isFinite)||c.roi.length!==4||c.roi[2]<=0||c.roi[3]<=0)throw Error("Invalid state ROI");
      const [x,y,w,h]=c.roi,hashes=[],exclude=[];
      const clip={x:x*W,y:y*H,width:w*W,height:h*H,scale:1};
      for(const [a,b] of [c.before,c.after]){
        const t=Math.floor((a+b)*fps/2)/fps;
        if(!Number.isFinite(t)||t<0||t>=duration)throw Error("Invalid state probe time");
        timeSet.add(t);
        const boxes=await browser.evaluate(`(async()=>{
          await window.__oilSeek(${t});
          const selector='[data-oil-cursor],[data-cursor-mode],[data-subtitle],[data-oil-subtitle],[data-layer="subtitle"],[data-oil-overlay]';
          const nodes=[...document.querySelectorAll(selector)];
          const boxes=[];
          for(const node of nodes){
            const r=node.getBoundingClientRect();
            if(!node.checkVisibility({opacityProperty:true,visibilityProperty:true}))continue;
            if(r.width&&r.height)boxes.push([r.x/innerWidth,r.y/innerHeight,r.width/innerWidth,r.height/innerHeight]);
            else if(node.matches('[data-oil-cursor],[data-cursor-mode]'))boxes.push([(r.x-32)/innerWidth,(r.y-32)/innerHeight,72/innerWidth,80/innerHeight]);
          }
          const mask=document.createElement('style');
          mask.textContent=selector+'{opacity:0!important}';
          document.head.append(mask);
          window.__oilProbeMask=mask;
          return boxes;
        })()`);
        try{
          exclude.push(...boxes);
          const {data}=await browser.call("Page.captureScreenshot",{format:"png",clip});
          hashes.push(createHash("sha256").update(data,"base64").digest("hex"));
        }finally{await browser.evaluate("window.__oilProbeMask.remove();delete window.__oilProbeMask")}
      }
      stateProbes.push({id:c.id,selector:c.selector,roi:c.roi,hashes,exclude,changed:hashes[0]!==hashes[1]});
    }
    const times = [...timeSet].sort((a, b) => a - b);

    const imageSharpness = {upscaled: [], blurOverReadableUi: []};
    const frames = new Map();
    let mediaStageRatio=0,hasCursor=registered.length>0||external.some(e=>/click|drag|cursor/.test(e.kind));
    const canvasSamples=[],states=new Map();
    let coverage={checkedObjects:0,canvasAreaRatio:0,unobservableRegions:[]};
    const waived={"grab-on-element":allowGrabOnElement,"grab-over-text":allowGrabOverText,"micro-text-crowding":allowDenseMicroText,"text-collision":allowCollision,"text-aspect-distortion":allowStretch,"inner-text-clip":allowInnerClip};
    function collect(t, sample) {
      if (frames.has(t)) return;
      frames.set(t, sample.framing);
      states.set(t,sample.uiState);
      if((sample.coverage.canvasAreaRatio>=coverage.canvasAreaRatio&&!coverage.unobservableRegions.length)||sample.coverage.unobservableRegions.length)coverage=sample.coverage;
      if(sample.coverage.unobservableRegions.length&&!mediaOnly)pushUnique(issues,{code:"canvas-audit-coverage-insufficient",severity:"error",t,selector:"canvas",detail:"Declare semantic bounds with __oilCanvasCoverage(t)"});

      hasCursor ||= sample.hasCursor;
      if(sample.canvasColor&&!sample.transitionActive)canvasSamples.push(sample.canvasColor);
      mediaStageRatio=Math.max(mediaStageRatio,sample.mediaStageRatio);
      for(const issue of sample.textChecks)if(!waived[issue.code])pushUnique(issues,{...issue,t,severity:"error"});
      // Keep the matching count for the full audit, including adjacent samples.
      if (!sample.transitionActive && sample.pillCloud) {
        pushUnique(notes, {
          code: "tacky-pill-cloud", matching:sample.pillCloud.matching,
          severity: sample.pillCloud.matching>=14?"warning":"advisory",
          t,
          selector: sample.activeSceneId || "scene",
          text: `${sample.pillCloud.count} pills, ${sample.pillCloud.matching} matching (${sample.pillCloud.sampleTexts.slice(0, 4).join(", ")})`,
          detail: `Single frame contains ${sample.pillCloud.count} similar-sized high-radius pills scattered across ${sample.pillCloud.bands} vertical bands`,
          fix: "Replace floating sticker pill clouds with structured carriers (ranked feeds, typographic walls, layered physical objects) and avoid repeating the main headline.",
        });
      }

      if(!allowViewportClip)for(const clip of sample.viewportClips)pushUnique(issues,{
        ...clip,code:"viewport-text-clip",severity:"error",t,
        detail:"Visible text crosses the stage edge by more than 6px",
        fix:"它停在这里还被画面边缘切着。把停下的位置挪一点，让这行字整个在画面里，或整个在画面外。有意切一半就标 data-clip-ok=1。整块画布拖过去的途中经过边缘不算，不用改短，也不用淡出。"
      });
      if(!allowMeta)for(const leak of sample.metaLeaks)pushUnique(issues,{
        ...leak,code:"meta-label-leak",severity:"error",t,
        detail:"Visible style label or debug coordinates",fix:"Remove the label or mark intentional copy with data-allow-meta=1."
      });

      for (const key of Object.keys(imageSharpness)) {
        for (const item of sample[key]) imageSharpness[key].push({t, ...item});
      }
    }
    const issues = [];
    const notes = [];
    const seenKeys = new Set();
    const shownText = new Set(); // text that is in the open at some sampled moment
    const expectTimeline = new Map();
    const scenePptStats = new Map(); // activeSceneId -> boolean (ever matched PPT skeleton)
    const frameMetaLog = [];
    let viewportOcclusions=0;

    function pushUnique(list, item) {
      // Words declared for a canvas have no node to follow. They are judged as sampled.
      if(item.who&&!item.who.every(Number.isInteger))delete item.who;
      const k = `${item.code}|${item.selector}|${item.text}`;
      if (seenKeys.has(k)) {
        // The first sighting may be in passing and a later one at rest. Keep them all.
        const kept=issues.find(i=>i.sightings&&i.code===item.code&&i.selector===item.selector&&i.text===item.text);
        if(kept&&item.who)kept.sightings.push(item);
        return;
      }
      seenKeys.add(k);
      if(list===issues&&item.who)item.sightings=[item];
      list.push(item);
    }

    function inkBox(r) {
      const padT = r.h * 0.14;
      const padB = r.h * 0.18;
      return { x: r.x, y: r.y + padT, r: r.r, b: Math.max(r.y + padT + 2, r.b - padB), w: r.w, h: Math.max(2, r.h - padT - padB) };
    }

    const aspect = W / Math.max(1, H);
    const safeCfg = aspect <= 0.62
      ? { topFrac: 0.12, botFrac: 0.88, sidePx: 48, label: "9:16", desc: "[12%..88%] and horizontal >=48px" }
      : aspect < 0.9
        ? { topFrac: 0.05, botFrac: 0.94, sidePx: 36, label: Math.abs(aspect-.8)<.001?"4:5":"3:4", desc: "[5%..94%] and horizontal >=36px" }
        : { topFrac: 0.04, botFrac: 0.96, sidePx: 36, label: aspect <= 1.15 ? "1:1" : "16:9", desc: "[4%..96%] and horizontal >=36px" };

    for (const ts of times) {
      const m0 = await renderAndMeasure(ts);
      const dtCheck = Math.min(duration - 0.01, ts + 0.08);
      const m1 = await renderAndMeasure(dtCheck);
      collect(ts, m0);
      collect(Number(dtCheck.toFixed(6)), m1);
      for(const c of m0.controlChecks){
        const next=m1.controlChecks.find(d=>d.key===c.key&&d.code===c.code);
        if(c.primary||next&&Math.hypot(c.x-next.x,c.y-next.y)<1)
          pushUnique(issues,{...c,t:ts,fix:"Keep the active control fully visible and separate from its neighbours."});
      }
      const after=new Map(m1.nested.map(n=>[n.key,n]));
      for(const n of m0.nested){
        if(n.over<=6)continue;
        const next=after.get(n.key);
        // Compare the clipped edge relative to its own pane, even in a moving camera.
        const edge=n.left<0?"left":"right";
        if(dtCheck>ts&&(!next||Math.abs(next[edge]-n[edge])>1))continue;
        pushUnique(n.allowed?notes:issues,{code:n.allowed?"nested-h-clip-allowed":"nested-h-clip",
          type:"nested-h-clip",severity:n.allowed?"note":"error",t:ts,selector:n.selector,
          container:n.container,overPx:+n.over.toFixed(2),
          detail:n.allowed?n.reason||"data-allow-h-clip=true":"Nested viewport cuts a control or short label horizontally",
          fix:"Move the control inside its pane, or document intentional horizontal clipping on the pane."});
      }
      const map1 = new Map(m1.nodes.map((nd) => [nd.key, nd]));

      frameMetaLog.push({
        t: ts,
        transitionActive: !!m0.transitionActive,
        fgCount: m0.fgCount || 0,
        hasLargeCanvas: !!m0.hasLargeCanvas,
        topSceneExtremePolarity: !!m0.topSceneExtremePolarity,
      });

      // Transition mid-frame check 2: unintended semi-transparent double-text ghost across distinct scenes
      if (m0.transitionActive && (m0.transitionTexts || []).length >= 2) {
        const tts = m0.transitionTexts;
        for (let i = 0; i < tts.length; i++) {
          const A = tts[i];
          if (A.effFont < 28) continue;
          for (let j = i + 1; j < tts.length; j++) {
            const B = tts[j];
            if (B.effFont < 28 || A.sceneKey === B.sceneKey) continue;
            let maxGhostRatio = 0;
            for (const la of A.lines) {
              const ia = inkBox(la);
              for (const lb of B.lines) {
                const ib = inkBox(lb);
                const ix0 = Math.max(ia.x, ib.x);
                const iy0 = Math.max(ia.y, ib.y);
                const ix1 = Math.min(ia.r, ib.r);
                const iy1 = Math.min(ia.b, ib.b);
                if (ix1 > ix0 + 4 && iy1 > iy0 + 4) {
                  const interArea = (ix1 - ix0) * (iy1 - iy0);
                  const minArea = Math.min(ia.w * ia.h, ib.w * ib.h);
                  if (minArea > 0) maxGhostRatio = Math.max(maxGhostRatio, interArea / minArea);
                }
              }
            }
            if (maxGhostRatio >= 0.25) {
              pushUnique(issues, {
                code: "transition-text-ghost",
                severity: "error",
                t: ts,
                selector: `${A.sel} × ${B.sel}`,
                text: `"${A.text}" × "${B.text}"`,
                detail: `Two scenes overlap semi-transparent large text (${A.op} / ${B.op}, ${Math.round(maxGhostRatio * 100)}%) during transition`,
                fix: "Keep one readable set of text at a time: carry the old scene away whole (drag the canvas, slidePush, whipPan, irisReveal), or let the old headline leave before the new one arrives.",
              });
            }
          }
        }
      }

      for (const ex of m0.expects) {
        if (!expectTimeline.has(ex.id)) expectTimeline.set(ex.id, { sel: ex.sel, spec: ex.spec, log: [] });
        expectTimeline.get(ex.id).log.push({ t: ts, visible: ex.visible, inFrame: ex.inFrame });
      }

      for (const zi of m0.zIntersections || []) {
        pushUnique(issues, {
          code: "preserve-3d-z-intersection",
          severity: "error",
          t: ts,
          selector: `${zi.a} × ${zi.b}`,
          text: `${zi.parent} (ΔZ ${zi.minDz}..${zi.maxDz}px)`,
          detail: `Two preserve-3d planes intersect inside their 2D overlap region and visually slice mid-motion`,
          fix: "Separate translateZ beyond the flip swing, or isolate each flipping card in its own flat-parent perspective wrapper.",
        });
      }

      const settledNodes = [];
      for(const nd of m0.nodes)if(!nd.occluded&&nd.op>=.45)shownText.add(nd.who);
      for (const nd of m0.nodes) {
        const nextNd = map1.get(nd.key);
        let speedPxPerSec = 0;
        if (nextNd) {
          const dx = Math.abs(nextNd.rect.x - nd.rect.x);
          const dy = Math.abs(nextNd.rect.y - nd.rect.y);
          speedPxPerSec = Math.hypot(dx, dy) / Math.max(0.01, dtCheck - ts);
        }
        // Compare glyph and window in the same coordinate system. A moving
        // table cannot excuse a fixed-width cell clipping within that table.
        if (!nd.focus && nd.edges.some(e=>e.outside)) continue;
        const partial=nd.edges.some(e=>e.cutX||e.cutY);
        const blocked=nd.clipped || nd.edges.some((e,i)=>{
          const b=nextNd?.edges[i];
          return (e.cutX && (nd.focus||!b||Math.abs(b.x-e.x)<0.01)) ||
                 (e.cutY && (nd.focus||!b||Math.abs(b.y-e.y)<0.01));
        });
        if(partial && !blocked) { viewportOcclusions++; continue; }
        const isSettled = nd.focus || speedPxPerSec < 280;
        const flags = new Set(nd.flags);

        if((nd.focus || (speedPxPerSec<1 && nd.edges.some(e=>e.centered))) && nd.occluded && !nd.otherWindow) pushUnique(issues,{
          code:"text-occluded",severity:"error",t:ts,selector:nd.sel,text:nd.text,...(nd.focus?{}:{who:[nd.who]}),
          detail:"Focused text hidden by opaque overlay",fix:"Move the overlay or retime focus."
        });
        if (isSettled) settledNodes.push({ ...nd, flags });

        let reportedOffscreen = false;
        if (isSettled && !nd.clipOk && !flags.has("crop-ok")) {
          if (nd.rect.x < -6 || nd.rect.y < -6 || nd.rect.r > W + 6 || nd.rect.b > H + 6) {
            reportedOffscreen = true;
            // Retain the legacy summary without failing twice for a single clipped glyph.
            pushUnique(nd.viewportClip ? notes : issues, {
              code: "text-offscreen",
              severity: nd.viewportClip ? "note" : "error",
              t: ts,
              selector: nd.sel,
              text: nd.text,
              ...(nd.focus?{}:{who:[nd.who]}),
              detail: `Settled glyph crosses frame edge (${Math.round(nd.rect.x)},${Math.round(nd.rect.y)} -> ${Math.round(nd.rect.r)},${Math.round(nd.rect.b)}) on ${W}x${H}`,
              fix: "它停在这里还越过画面边缘。把停下的位置挪一点，或把字改小。有意切一半就标 data-check=crop-ok。移动途中经过边缘不算，不用改短，也不用淡出。",
            });
          }
        }

        // Avoid double-reporting text-clipped on the exact same node already flagged text-offscreen
        if (blocked && !nd.occluded && !reportedOffscreen && !flags.has("crop-ok") && !flags.has("reveal-clip")) {
          pushUnique(nd.innerClip?notes:issues, {
            code: "text-clipped",
            severity: nd.innerClip?"note":"error",
            t: ts,
            selector: nd.sel,
            text: nd.text,
            ...(nd.focus?{}:{who:[nd.who,...nd.edges.filter(e=>e.cutX||e.cutY).slice(0,1).map(e=>e.who)]}),
            detail: "Glyph box is clipped by an overflow:hidden box",
            fix: "Expand container width/height, adjust padding, or shorten text.",
          });
        }

        if (nd.mirrored && !flags.has("mirror-ok")) {
          pushUnique(issues, {
            code: "mirrored-text",
            severity: "error",
            t: ts,
            selector: nd.sel,
            text: nd.text,
            detail: "Text is flipped or 3D back-facing without backface-visibility:hidden",
            fix: "Add backface-visibility: hidden or avoid negative scale on readable text.",
          });
        }

        if (isSettled && nd.effFont < 17 && !flags.has("tiny-ok")) {
          pushUnique(notes, {
            code: "tiny-text",
            severity: "note",
            t: ts,
            selector: nd.sel,
            text: nd.text,
            detail: `Effective font size ${nd.effFont}px is hard to read on video`,
            fix: "Increase font size to >= 20px (or mark data-check=\"tiny-ok\").",
          });
        }

        if (isSettled && nd.contrast != null && !nd.hasShadow && !flags.has("contrast-ok")) {
          const minRatio = nd.effFont >= 24 ? 2.8 : 4.2;
          if (nd.contrast < minRatio) {
            pushUnique(notes, {
              code: "low-contrast",
              severity: "note",
              t: ts,
              selector: nd.sel,
              text: nd.text,
              detail: `WCAG contrast ${nd.contrast}:1 is below ${minRatio}:1`,
              fix: "Adjust text or backing color for stronger contrast.",
            });
          }
        }

        if (isSettled && !flags.has("safe-ok") && !flags.has("crop-ok") && !nd.inSvg) {
          const topBand = H * safeCfg.topFrac;
          const botBand = H * safeCfg.botFrac;
          const isBottomSubtitleExempt = nd.isSubtitle
            && nd.lines.length <= 1
            && nd.rect.y >= H * 0.72
            && nd.rect.x >= 0 && nd.rect.r <= W && nd.rect.b <= H;
          const hitsTop = nd.rect.y < topBand;
          const hitsBot = !isBottomSubtitleExempt && nd.rect.b > botBand;
          const hitsSide = nd.rect.x < safeCfg.sidePx || nd.rect.r > W - safeCfg.sidePx;
          if (hitsTop || hitsBot || hitsSide) {
            pushUnique(notes, {
              code: "unsafe-zone",
              severity: "note",
              t: ts,
              selector: nd.sel,
              text: nd.text,
              detail: `${safeCfg.label} text enters edge zone (${Math.round(nd.rect.x)},${Math.round(nd.rect.y)}..${Math.round(nd.rect.r)},${Math.round(nd.rect.b)})`,
              fix: `Keep text inside vertical ${safeCfg.desc} safe margins or mark data-check="safe-ok".`,
            });
          }
        }
      }

      // Non-blocking Anti-PPT isomorphic skeleton tracking per distinct active scene
      if (!m0.transitionActive && settledNodes.length > 0 && m0.activeSceneId) {
        const hasTopLeftKicker = settledNodes.some((n) => !n.isSubtitle && !n.inSvg && n.rect.y < H * 0.24 && n.rect.x < W * 0.28 && n.effFont <= 38 && n.lines.length <= 1);
        const hasTopHeadline = settledNodes.some((n) => !n.isSubtitle && !n.inSvg && n.rect.y >= H * 0.06 && n.rect.y < H * 0.44 && n.effFont >= 42);
        const hasCenteredCard = (m0.centeredCardCount || 0) >= 1;
        const isPpt = hasTopLeftKicker && hasTopHeadline && hasCenteredCard;
        const prev = scenePptStats.get(m0.activeSceneId);
        scenePptStats.set(m0.activeSceneId, Boolean(prev || isPpt));
      }

      if (!m0.transitionActive && (m0.dashedBoxes || []).length > 0) {
        for (const db of m0.dashedBoxes) {
          pushUnique(notes, {
            code: "dashed-placeholder-box",
            severity: "advisory",
            t: ts,
            selector: db.sel,
            text: `${db.areaPct}% canvas dashed box (${db.maxBorderPx}px border, r=${db.rad}px)`,
            detail: "Centered rounded dashed box exceeds 15% of frame area (looks like a wireframe upload placeholder)",
            fix: "Advisory only: convey questions or blanks with real scene objects, negative space contrast, or physical tension rather than wireframe dashed boxes.",
          });
        }
      }

      // Per-line ink-box overlap between distinct blocks (O(N) blockId skip; exempts intentional DOF-blurred background >=3px and opaque-occluded layers)
      for (let i = 0; i < settledNodes.length; i++) {
        const A = settledNodes[i];
        if (A.inSvg || A.occluded || A.op < 0.5 || (A.blurPx || 0) >= 3 || A.flags.has("overlap-ok")) continue;
        for (let j = i + 1; j < settledNodes.length; j++) {
          const B = settledNodes[j];
          if (B.inSvg || B.occluded || B.op < 0.5 || (B.blurPx || 0) >= 3 || B.flags.has("overlap-ok")) continue;
          if (A.blockId === B.blockId) continue;
          let maxRatio = 0;
          for (const la of A.lines) {
            const ia = inkBox(la);
            for (const lb of B.lines) {
              const ib = inkBox(lb);
              const ix0 = Math.max(ia.x, ib.x);
              const iy0 = Math.max(ia.y, ib.y);
              const ix1 = Math.min(ia.r, ib.r);
              const iy1 = Math.min(ia.b, ib.b);
              if (ix1 > ix0 + 4 && iy1 > iy0 + 4) {
                const interArea = (ix1 - ix0) * (iy1 - iy0);
                const minArea = Math.min(ia.w * ia.h, ib.w * ib.h);
                if (minArea > 0) maxRatio = Math.max(maxRatio, interArea / minArea);
              }
            }
          }
          if (maxRatio >= 0.20) {
            const duplicate=m0.textChecks.some(c=>c.code==="text-collision"&&c.selector===A.sel+" × "+B.sel);
            pushUnique(duplicate?notes:issues, {
              code: "text-overlap",
              severity: duplicate?"note":"error",
              t: ts,
              selector: `${A.sel} × ${B.sel}`,
              text: `"${A.text}" overlaps "${B.text}"`,
              who: [A.who,B.who],
              detail: `Two settled text lines overlap by ${Math.round(maxRatio * 100)}%`,
              fix: "Give each text its own place, or move the old one away before the new one settles.",
            });
          }
        }
      }
    }

    // Only what stays put long enough to be read may block. The rest is kept as a note.
    for(const item of issues.filter(i=>i.sightings)){
      let rest=null;
      // Covered after its turn, or waiting for it, is staging. Never in the open is a fault.
      if(item.code==="text-occluded")item.sightings=item.sightings.filter(s=>!shownText.has(s.who[0]));
      for(const s of item.sightings.slice(0,24))if(await browser.evaluate("window.__OIL_RESTS__("+[JSON.stringify(s.who),s.t,duration,fps,/^text-(collision|overlap)$/.test(item.code)].join(",")+")")){rest=s;break}
      delete item.sightings;
      if(rest)item.t=rest.t;else{issues.splice(issues.indexOf(item),1);notes.push({...item,severity:"note",detail:"In motion only: "+item.detail,...(/^(text-offscreen|viewport-text-clip)$/.test(item.code)?{fix:"这是移动途中经过画面边缘，正常，不用改。"}:{})})}
    }
    for(const i of [...issues,...notes]){delete i.who;delete i.sightings}

    // Transition blank frame check (flags accidental empty mid-transition frames excluding intentional pure black/white polarity cuts & large canvas scenes)
    for (let i = 0; i < frameMetaLog.length; i++) {
      const fm = frameMetaLog[i];
      if (fm.hasLargeCanvas || fm.fgCount > 0) continue;
      if (fm.t <= 0.15 || fm.t >= duration - 0.35) continue;
      const prevHasFg = i > 0 && (frameMetaLog[i - 1].fgCount > 0 || frameMetaLog[i - 1].hasLargeCanvas);
      const nextHasFg = i + 1 < frameMetaLog.length && (frameMetaLog[i + 1].fgCount > 0 || frameMetaLog[i + 1].hasLargeCanvas);
      if (fm.transitionActive || (!fm.topSceneExtremePolarity && prevHasFg && nextHasFg)) {
        pushUnique(issues, {
          code: "transition-blank-frame",
          severity: "error",
          t: fm.t,
          selector: "stage",
          text: `t=${fm.t}s`,
          detail: "Unexpected blank transition frame (visible non-subtitle text, shapes, and media all disappeared simultaneously)",
          fix: "Overlap outgoing exit with incoming entry or use opaque slidePush / irisReveal / whipPan instead of fading scene to empty backdrop.",
        });
      }
    }

    // Non-blocking Anti-PPT isomorphic skeleton advisory
    if (scenePptStats.size >= 4) {
      let pptScenes = 0;
      for (const matched of scenePptStats.values()) if (matched) pptScenes++;
      if (pptScenes / scenePptStats.size > 0.65) {
        notes.push({
          code: "ppt-skeleton-advisory",
          severity: "advisory",
          t: 0,
          selector: "scenes",
          text: `${pptScenes}/${scenePptStats.size} scenes share top-left kicker + headline + centered card`,
          detail: "Over 65% of sampled scenes repeat the same isomorphic PPT layout skeleton",
          fix: "Advisory only: vary framing, scale (full-bleed / macro close-up / split / typographic break), and spatial flow across scenes.",
        });
      }
    }

    // Verify data-expect contracts (in-by, gone-by, hold, in-frame; flag unrecognized keywords!)
    for (const entryObj of expectTimeline.values()) {
      const tokens = entryObj.spec.trim().split(/\s+/).filter(Boolean);
      for (let i = 0; i < tokens.length; i++) {
        const cmd = tokens[i];
        if (cmd === "in-by" && tokens[i + 1]) {
          const targetT = Number(tokens[++i]);
          if (!Number.isFinite(targetT)) {
            issues.push({ code: "expect-invalid", severity: "error", t: 0, selector: entryObj.sel, text: entryObj.spec, detail: `Non-numeric in-by value`, fix: "Pass a numeric timestamp in seconds." });
            continue;
          }
          const seen = entryObj.log.some((l) => l.t >= targetT && l.t <= targetT + 0.5 && l.visible);
          if (!seen) {
            issues.push({ code: "expect-failed", severity: "error", t: targetT, selector: entryObj.sel, text: entryObj.spec, detail: `Expected visible by ${targetT}s`, fix: "Adjust reveal timing to land before in-by deadline." });
          }
        } else if (cmd === "gone-by" && tokens[i + 1]) {
          const targetT = Number(tokens[++i]);
          if (!Number.isFinite(targetT)) {
            issues.push({ code: "expect-invalid", severity: "error", t: 0, selector: entryObj.sel, text: entryObj.spec, detail: `Non-numeric gone-by value`, fix: "Pass a numeric timestamp in seconds." });
            continue;
          }
          const checkT = Math.min(duration - 0.025, Math.max(0, targetT + 0.135));
          const stillThere = entryObj.log.some((l) => l.t >= checkT && l.visible);
          if (stillThere) {
            issues.push({ code: "expect-failed", severity: "error", t: targetT, selector: entryObj.sel, text: entryObj.spec, detail: `Still visible after gone-by ${targetT}s`, fix: "Ensure element exits cleanly before next beat." });
          }
        } else if (cmd === "hold" && tokens[i + 1]) {
          const minHold = Number(tokens[++i]);
          if (!Number.isFinite(minHold) || minHold < 0) {
            issues.push({ code: "expect-invalid", severity: "error", t: 0, selector: entryObj.sel, text: entryObj.spec, detail: `Invalid hold value`, fix: "Pass a non-negative duration in seconds." });
            continue;
          }
          let bestRun = 0, runStart = null;
          for (const l of entryObj.log) {
            if (l.visible) {
              if (runStart == null) runStart = l.t;
              bestRun = Math.max(bestRun, l.t - runStart);
            } else {
              runStart = null;
            }
          }
          if (bestRun + 0.35 < minHold) {
            issues.push({ code: "expect-failed", severity: "error", t: 0, selector: entryObj.sel, text: entryObj.spec, detail: `Visible hold ~${bestRun.toFixed(2)}s is shorter than required hold ${minHold}s`, fix: "Extend element dwell time." });
          }
        } else if (cmd === "in-frame") {
          const cut = entryObj.log.find((l) => l.visible && !l.inFrame);
          if (cut) {
            issues.push({ code: "expect-failed", severity: "error", t: cut.t, selector: entryObj.sel, text: entryObj.spec, detail: `Element cropped outside frame at ${cut.t}s`, fix: "Keep element inside viewport bounds." });
          }
        } else {
          issues.push({ code: "expect-invalid", severity: "error", t: 0, selector: entryObj.sel, text: entryObj.spec, detail: `Unknown data-expect keyword "${cmd}"`, fix: "Use only: in-by <s>, gone-by <s>, hold <s>, in-frame." });
        }
      }
    }

    if (pageErrors.length > 0) {
      issues.push({
        code: "script-error",
        severity: "error",
        t: 0,
        selector: "page",
        text: pageErrors[0],
        detail: `Runtime page/console errors: ${pageErrors.length}`,
        fix: "Fix JavaScript runtime or missing asset errors before exporting.",
      });
    }

    if(hasCursor&&!allowCursorTeleport){
      const cuts=[];
      for(const file of ["events.json"]){
        let doc;
        try{doc=JSON.parse(await readFile(localAssets.local(root,file),"utf8"))}catch{continue}
        if(!doc)continue;
        const rows=Array.isArray(doc)?doc:doc.events??[];
        for(const e of [...rows.filter(r=>["cut","hardCut","transition"].includes(r.kind??r.type)),...doc.cuts??[],...doc.transitions??[]]){
          const t=typeof e==="number"?e:e.tStart??e.at??e.t??e.start??e.time;
          if(Number.isFinite(t))cuts.push([t,e.tEnd??e.end??t]);
        }
      }
      const jumps=await browser.evaluate("window.__OIL_CURSOR_SCAN__("+JSON.stringify(duration)+","+JSON.stringify(cuts)+","+fps+")");
      for(const issue of jumps)pushUnique(issues,issue);
    }
    // Detect observed state dependence separately from source-level lint.
    // Require a reproducible mismatch after an intervening seek.
    const t=times[Math.floor(times.length/2)];
    const repeat=await renderAndMeasure(t);
    if(states.get(t)!==repeat.uiState){
      await renderAndMeasure(times[0]);
      const again=await renderAndMeasure(t);
      if(again.uiState!==repeat.uiState)
        issues.push({code:"non-repeatable-render",t,selector:"stage",detail:"同一时刻重复定位得到不同内容或位置",fix:"按绝对时间计算画面，移除逐帧累积状态。"});
    }
    const motion=await browser.evaluate("("+inspectMotion.toString()+")("+[duration,fps,hasCursor,JSON.stringify(external)].join(",")+")");
    for(const issue of motion.issues)pushUnique(issues,issue);
    const misses=await browser.evaluate("("+inspectClicks.toString()+")("+[duration,clickTolerance,fps,JSON.stringify(external)].join(",")+")");
    issues.push(...misses);
    await browser.flushNetwork();
    for(const [name,digest] of inputs.digests??[]){
      if(localAssets.hash(dependency(root,name))!==digest)throw Error("Dependency changed during DOM check: "+name);
    }
    if(pageErrors.length&&!issues.some(i=>i.code==="script-error"))issues.push({code:"script-error",t:0,detail:pageErrors[0]});
    const zoomAnalysis=analyzeZoom(motion.trace);
    const waiver=exemptions.allowZoomOscillation??exemptions["excessive-zoom-oscillation"];
    const reason=typeof waiver==="string"?waiver:waiver===true?exemptions.allowZoomOscillationReason??exemptions.reason:waiver?.reason;
    if(zoomAnalysis.at!=null&&!(waiver?.enabled!==false&&typeof reason==="string"&&reason.trim()))
      issues.push({code:"excessive-zoom-oscillation",severity:"error",t:zoomAnalysis.at,...zoomAnalysis});
    const summaryByCode = {};
    for (const it of [...issues, ...notes]) {
      summaryByCode[it.code] = (summaryByCode[it.code] || 0) + 1;
    }

    const warnings = [], advisories = [];
    if (imageSharpness.upscaled.length) warnings.push('image-upscaled:' + imageSharpness.upscaled.length);
    if (imageSharpness.blurOverReadableUi.length) warnings.push('blur-over-readable-ui:' + imageSharpness.blurOverReadableUi.length);
    const sequence=times.map(t=>states.get(t));
    const uiChangeRatio=sequence.slice(1).filter((v,i)=>v!==sequence[i]).length/Math.max(1,sequence.length-1);
    const framingAdvisory = {...estimateFraming(frames,W,H),mediaStageRatio,uiChangeRatio};
    const {longestStaticFramingSec} = framingAdvisory;
    if (duration >= 20 && longestStaticFramingSec >= 7.5)
      advisories.push(`static-framing-run:${longestStaticFramingSec}s`);
    return finishDom({
      ruleVersion,entry,fps,settings,stateProbes,inputs:[...inputs],signature:inputSignature(root,entry,[...inputs],settings),
      coverage:{...coverage,...(mediaOnly?{mediaOnlyReason:mediaOnly}:{})},zoomAnalysis,zoomTrace:motion.trace,imageSharpness, framingAdvisory, warnings, advisories,canvasSamples,
      width: W,
      height: H,
      duration,
      metaTermsAllowed:allowMeta, sampledFrames: times.length, viewportOcclusions,
      pageErrors,
      issues,
      notes,
      summaryByCode,
    });
  } finally {
    if (browser) await browser.close();
    server.close();
  }
}

if (process.argv[1] && (await realpath(process.argv[1])) === (await realpath(import.meta.filename))) {
  const { values: opts, positionals: [dir] } = parseArgs({
    allowPositionals: true,
    options: {
      help: { type: "boolean", short: "h" },
      ratio: { type: "string" },
      width: { type: "string" },
      height: { type: "string" },
      entry: { type: "string", default: "index.html" },
      "allow-meta-terms": {type:"boolean"},
      "allow-text-collision": {type:"boolean"},
      "allow-text-aspect-distortion": {type:"boolean"},
      "allow-inner-text-clip": {type:"boolean"},
      "allow-grab-on-element": {type:"boolean"},
      "allow-cursor-teleport": {type:"boolean"},
      "allow-grab-over-text": {type:"boolean"},
    "allow-dense-micro-text": {type:"boolean"},
      "allow-viewport-clip": {type:"boolean"},
      dsf:{type:"string"},"global-frame-offset":{type:"string"},fps:{type:"string"}, "click-tolerance":{type:"string"},
      samples: { type: "string", default: "16" },
      out: { type: "string" },
    },
  });
  if (opts.help) {
    console.log(
      "Usage: node kit/oil.mjs dom-check <project-dir> [options]\n\n" +
      "Options:\n" +
      "  --ratio <r>        16:9 | 9:16 | 3:4 | 4:3 | 4:5 | 1:1\n" +
      "  --width <W>        Viewport width override\n" +
      "  --height <H>       Viewport height override\n" +
      "  --entry <file>     Entry HTML (default: index.html)\n" +
      "  --allow-text-aspect-distortion  Suppress distortion advice. Global exceptions cannot override hard errors.\n" +
    "  --click-tolerance <px>    Maximum registered click miss distance (default 6)\n" +
    "  --dsf <0.5|1|2> --global-frame-offset <N>   Match export context\n"+
    "  --fps <rate>       Pointer probe cadence (default 60)\n" +
    "  --allow-grab-on-element | --allow-cursor-teleport  Declare deliberate grabs (pointer cuts require local timing)\n" +
    "  --allow-grab-over-text  Allow an intentional grab hotspot on text\n" +
    "  --allow-dense-micro-text  Allow 14 or more sub-16px labels per frame (1080 short edge)\n" +
      "  --allow-viewport-clip  Allow intentional stage-edge text crops\n" +
      "  --allow-meta-terms  Allow intentional style labels and coordinates\n" +
      "  --samples <n>      Number of sampled timestamps (default: 16)\n" +
      "  --out <path>       Write JSON report to file\n" +
      "  -h, --help         Show this help",
    );
    process.exit(0);
  }
  if (!dir) {
    console.error("Usage: node kit/oil.mjs dom-check <project-dir> [--ratio 16:9|9:16|3:4|4:3|4:5|1:1] [--width W --height H] [--samples 16] [--out dom-audit.json]");
    process.exit(1);
  }
  const report = await runDomCheck(dir, opts).catch(error=>finishDom({
    issues:[{code:error.message.includes("media-decode")?"script-error":"incomplete-audit",detail:error.message}],incomplete:[error.message],notes:[],warnings:[],
    sampledFrames:0,summaryByCode:{"incomplete-audit":1}
  }));
  if (opts.out) await mkdir(dirname(resolve(opts.out)), {recursive:true});
  if (opts.out) await writeFile(resolve(opts.out), JSON.stringify(report, null, 2) + "\n");
  console.log(JSON.stringify(report, null, 2));
  process.exitCode=report.ok?0:1;
}
