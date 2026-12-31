// Oil Video browser runtime. Generated from the following scripts in dependency order.
// ---- motion-kit.js ----
// Oil Video 2.4 — Style-Agnostic Physics, Optics, ZoomCam & Living Motion Kit
// Exposed as window.OilKit (also aliased to window.AntiSlopKit for compatibility)
(function (global) {
  const clamp = (v, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
  const lerp = (a, b, u) => a + (b - a) * u;
  // Constant perceptual speed interpolation for zoom / scale (a > 0, b > 0)
  const lnLerp = (a, b, u) => (a > 0 && b > 0 ? Math.exp(Math.log(a) + (Math.log(b) - Math.log(a)) * u) : lerp(a, b, u));

  const _bezCache = new Map();
  function bezier(x1, y1, x2, y2) {
    const key = `${x1},${y1},${x2},${y2}`;
    if (_bezCache.has(key)) return _bezCache.get(key);
    const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
    const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
    const X = (t) => ((ax * t + bx) * t + cx) * t;
    const Y = (t) => ((ay * t + by) * t + cy) * t;
    const fn = (u) => {
      const target = clamp(u);
      if (target <= 0) return 0;
      if (target >= 1) return 1;
      let lo = 0, hi = 1;
      for (let i = 0; i < 32; i++) {
        const m = (lo + hi) * 0.5;
        if (X(m) < target) lo = m;
        else hi = m;
      }
      return Y((lo + hi) * 0.5);
    };
    _bezCache.set(key, fn);
    return fn;
  }

  // 1. Non-linear Studio Physics Curves (NO linear slides, NO soft default ease-in-out)
  const ease = {
    clamp,
    lerp,
    lnLerp,
    bezier,
    expoOut(u) {
      return (1 - 2 ** (-10 * clamp(u))) / (1 - 2 ** -10);
    },
    expoInOut(u) {
      const x = clamp(u);
      const tail = (1 - 2 ** (-10 * Math.abs(x - .5))) / (2 * (1 - 2 ** -5));
      return .5 + Math.sign(x - .5) * tail;
    },
    snappyGlide: bezier(.22, 1, .36, 1),
    studioWhip: bezier(.76, 0, .14, 1),
    // One hand movement: speed is x^2(1-x)^3, so it answers at once, peaks at 40%
    // and is already still when the hand lets go.
    handPull(u) {
      const x = clamp(u);
      return x >= 1 ? 1 : x ** 3 * (20 - x * (45 - x * (36 - 10 * x)));
    },
    // Opening something the viewer just touched: answers quickly, then rests for a long beat.
    openUp: bezier(0.5, 0, 0.12, 1),
    // AE-grade explosive S-curve (slow anticipation -> fierce mid-burst -> long damped settle)
    aeWhip: bezier(0.67, 0, 0.18, 1),
    // Crisp tactile pop / snap-in curve (fast launch -> silky tail)
    aeSnap: bezier(0.17, 0.86, 0.16, 1),
    // Fast launch, crisp authoritative settle, zero overshoot
    crispStop(u) {
      const x = clamp(u);
      return 1 - Math.pow(1 - x, 4.2);
    },
    // Ultra-snappy 2-4 frame punch-in / focus snap
    snapCut(u) {
      const x = clamp(u);
      return 1 - Math.pow(1 - x, 6.2);
    },
    // Restrained single-overshoot spring (calibrated so peak ≈ 1 + overshoot cleanly, f(0)=0, f(1)=1)
    springOnce(u, overshoot = 0.045) {
      const x = clamp(u);
      if (x <= 0) return 0;
      if (x >= 1) return 1;
      const rise = 1 - Math.pow(1 - x, 5.2);
      const k = Math.max(0, overshoot);
      if (k <= 0.0001) return rise;
      const rawPeak = 0.091618; // max of x^2 * (1-x)^1.5 at x=4/7
      const lobe = (x * x * Math.pow(1 - x, 1.5)) / rawPeak;
      return rise + k * lobe;
    },
    // Accelerating launch (ideal for whip-out exit)
    whipOut(u) {
      const x = clamp(u);
      return Math.pow(x, 3.6);
    },
    // C1 continuous smooth ramp for orbital / spiral momentum
    orbitRamp(u) {
      const x = clamp(u);
      return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
    },
    // Accelerating stagger timestamp for batch dealing (R2: card-deal acceleration)
    dealDelay(index, total, span = 0.72) {
      if (total <= 1) return 0;
      const u = index / (total - 1);
      // Starts measured, accelerates rapidly toward the end
      return span * (1 - Math.pow(1 - u, 1.75));
    },
  };

  // 2. Deterministic Time Helpers
  function local(t, start, end) {
    if (end <= start) return t >= start ? 1 : 0;
    return clamp((t - start) / (end - start));
  }

  // Time a hand needs for a distance in stage pixels. grip is the short squeeze
  // before a held object moves. Sound meets start (contact), peak or end (release).
  function handClock(start, px, dur, grip = 0) {
    dur ??= clamp(0.36 + 0.085 * Math.log2(1 + Math.abs(px) / 120), 0.4, 0.85);
    grip = Math.min(grip, 0.08 * dur);
    const at = (t) => ease.handPull((t - start - grip) / (dur - grip));
    return { start, peak: start + grip + (dur - grip) * 0.4, end: start + dur, dur, grip, at };
  }

  function age(t, start) {
    return Math.max(0, t - start);
  }

  // 3. One-Line SVG Directional Motion Blur (auto-manages hidden <svg> filter defs, 100% deterministic)
  let _blurSvg = null;
  let _blurSeq = 0;
  const _blurCache = new Map();

  function ensureBlurFilter(id) {
    if (!_blurSvg || !_blurSvg.isConnected) {
      _blurCache.clear();
      _blurSvg = document.getElementById("__oil_blur_defs");
      if (!_blurSvg) {
        _blurSvg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        _blurSvg.id = "__oil_blur_defs";
        _blurSvg.setAttribute("width", "0");
        _blurSvg.setAttribute("height", "0");
        _blurSvg.style.cssText = "position:fixed;left:-9999px;top:-9999px;pointer-events:none;";
        const defs = document.createElementNS("http://www.w3.org/2000/svg", "defs");
        _blurSvg.appendChild(defs);
        document.body.appendChild(_blurSvg);
      }
    }
    if (_blurCache.has(id)) return _blurCache.get(id);
    const defs = _blurSvg.querySelector("defs");
    const filter = document.createElementNS("http://www.w3.org/2000/svg", "filter");
    filter.id = id;
    filter.setAttribute("x", "-30%");
    filter.setAttribute("y", "-30%");
    filter.setAttribute("width", "160%");
    filter.setAttribute("height", "160%");
    filter.setAttribute("color-interpolation-filters", "sRGB");
    const blur = document.createElementNS("http://www.w3.org/2000/svg", "feGaussianBlur");
    blur.setAttribute("in", "SourceGraphic");
    blur.setAttribute("stdDeviation", "0 0");
    filter.appendChild(blur);
    defs.appendChild(filter);
    _blurCache.set(id, blur);
    return blur;
  }

  // 4. Optical Depth, Directional Blur & Crisp ZoomCam
  const optics = {
    // Replaces flat opacity fade: pulls smoothly from subtle defocus -> 0px razor sharp
    rackFocus(t, start, dur = 0.24, { maxBlur = 7.5, yLift = 12, scaleFrom = 0.986 } = {}) {
      const u = ease.crispStop(local(t, start, start + dur));
      const blur = (1 - u) * maxBlur;
      const opacity = clamp(u * 1.4);
      const dy = (1 - u) * yLift;
      const sc = lerp(scaleFrom, 1, u);
      return {
        u,
        blurPx: blur < 0.15 ? 0 : Number(blur.toFixed(2)),
        opacity: Number(opacity.toFixed(4)),
        filter: blur < 0.15 ? "none" : `blur(${blur.toFixed(2)}px)`,
        transform: `translate3d(0, ${dy.toFixed(2)}px, 0) scale(${sc.toFixed(4)})`,
      };
    },

    // Apply rackFocus directly onto a DOM element in 1 line
    applyRackFocus(el, t, start, dur = 0.24, opts = {}) {
      if (!el) return;
      const f = optics.rackFocus(t, start, dur, opts);
      el.style.opacity = f.opacity;
      el.style.filter = f.filter;
      el.style.transform = f.transform;
      return f;
    },

    // Depth-of-field background recession when foreground takes focus
    dofRecede(amount, { maxBlur = 8.5, minOpacity = 0.22, minScale = 0.96 } = {}) {
      const a = clamp(amount);
      const blur = a * maxBlur;
      return {
        filter: blur < 0.15 ? "none" : `blur(${blur.toFixed(2)}px)`,
        opacity: Number(lerp(1, minOpacity, a).toFixed(4)),
        scale: Number(lerp(1, minScale, a).toFixed(4)),
      };
    },

    // One-line true directional X/Y motion blur via auto-managed SVG feGaussianBlur
    directionalBlur(el, stdX = 0, stdY = 0, key = null) {
      if (!el) return;
      const sx = Math.max(0, Math.abs(stdX));
      const sy = Math.max(0, Math.abs(stdY));
      if (sx < 0.25 && sy < 0.25) {
        if (el.dataset.oilDirBlurActive === "1") {
          el.style.filter = "none";
          el.dataset.oilDirBlurActive = "0";
        }
        return;
      }
      const fid = key || (el.dataset.oilBlurId || (el.dataset.oilBlurId = "oil_db_" + (el.id || ("el" + (++_blurSeq)))));
      const fe = ensureBlurFilter(fid);
      fe.setAttribute("stdDeviation", `${sx.toFixed(2)} ${sy.toFixed(2)}`);
      el.style.filter = `url(#${fid})`;
      el.dataset.oilDirBlurActive = "1";
    },

    // ShotCraft Q2 layout-level CSS zoom camera: keeps text razor-sharp at 2x-5x zoom!
    // Explicitly locks pixel WxH during zoom to prevent Chromium percentage containing-block shrinkage.
    zoomCam(el, zoom = 1, cx = null, cy = null, W = null, H = null) {
      if (!el) return;
      const stageW = W || window.__OIL_W__ || window.innerWidth || 1920;
      const stageH = H || window.__OIL_H__ || window.innerHeight || 1080;
      const z = Math.max(0.25, zoom);
      const fx = cx == null ? stageW * 0.5 : cx;
      const fy = cy == null ? stageH * 0.5 : cy;
      if (Math.abs(z - 1) <= 0.0005 && Math.abs(fx - stageW * 0.5) < 0.5 && Math.abs(fy - stageH * 0.5) < 0.5) {
        el.style.zoom = "1";
        el.style.width = "";
        el.style.height = "";
        el.style.transformOrigin = "50% 50%";
        el.style.transform = "none";
        return;
      }
      // Lock explicit px box so CSS zoom never shrinks width:100%/height:100% children
      el.style.width = `${stageW}px`;
      el.style.height = `${stageH}px`;
      const tx = stageW / (2 * z) - fx;
      const ty = stageH / (2 * z) - fy;
      el.style.zoom = z.toFixed(5);
      el.style.transformOrigin = "0 0";
      el.style.transform = `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0)`;
    },

    // 11-tap Gaussian directional shutter plate for Canvas 2D layers
    // Supports either displacement (dx, dy) or velocity (vx, vy, { velocity: true, shutterSec: 1/120, maxPx: 42 })
    shutterBlurCanvas(ctx, drawFn, dx, dy, optsOrTaps = 11) {
      const cfg = typeof optsOrTaps === "number" ? { taps: optsOrTaps } : (optsOrTaps || {});
      const taps = cfg.taps ?? 11;
      const maxPx = cfg.maxPx ?? 42;
      const fps=cfg.fps??global.__OIL_FPS__??60;
      const scaleMul=cfg.velocity ? exposure(1,cfg.t??0,{
        fps,shutterRatio:cfg.shutterSec!=null?cfg.shutterSec*fps:cfg.shutterRatio,cuts:cfg.cuts
      }).length : 1;
      let rx = (dx || 0) * scaleMul;
      let ry = (dy || 0) * scaleMul;
      const rawDist = Math.hypot(rx, ry);
      if (maxPx===0 || taps<=1 || rawDist < 0.75) {
        drawFn(ctx, 0, 0, 1);
        return;
      }
      if (maxPx > 0 && rawDist > maxPx) {
        const k = maxPx / rawDist;
        rx *= k;
        ry *= k;
      }
      const n = taps % 2 === 0 ? taps + 1 : taps;
      const half = (n - 1) / 2;
      let wSum = 0;
      const weights = [];
      for (let i = 0; i < n; i++) {
        const s = (i - half) / Math.max(1, half);
        const w = Math.exp(-2.2 * s * s);
        weights.push({ s, w });
        wSum += w;
      }
      ctx.save();
      for (const { s, w } of weights) {
        ctx.save();
        ctx.globalAlpha *= (w / wSum) * 1.18;
        ctx.translate(rx * s * 0.5, ry * s * 0.5);
        drawFn(ctx, rx * s * 0.5, ry * s * 0.5, w / wSum);
        ctx.restore();
      }
      ctx.restore();
    },

    // Orbital / spiral positioning for converging or expanding clusters (never rigid straight lines!)
    orbitalPoint(index, total, u, {
      cx = 960,
      cy = 540,
      rx = 420,
      ry = 260,
      spinRad = Math.PI * 0.55,
      expandFrom = 1.65,
      continuousDrift = 0,
    } = {}) {
      const e = ease.crispStop(u);
      const baseAngle = (index / Math.max(1, total)) * Math.PI * 2 - Math.PI * 0.5;
      const angle = baseAngle + (1 - e) * spinRad + continuousDrift;
      const rMul = lerp(expandFrom, 1.0, e);
      return {
        x: cx + Math.cos(angle) * rx * rMul,
        y: cy + Math.sin(angle) * ry * rMul,
        angle,
      };
    },
  };

  // 5. Living Micro-Motion Helpers (ensures cut-in plates stay subtly alive)
  const living = {
    wavePath(t, w, h, { points = 42, freq = 2.6, speed = 2.2, amp = 0.22, baseline = 0.56, spikeAt = -1, spikeAmp = 0 } = {}) {
      let d = "";
      for (let i = 0; i <= points; i++) {
        const u = i / points;
        const x = u * w;
        let yNorm =
          baseline +
          Math.sin(u * Math.PI * freq + t * speed) * amp * 0.55 +
          Math.sin(u * Math.PI * (freq * 2.1) - t * speed * 1.35) * amp * 0.25;
        if (spikeAt >= 0 && spikeAmp > 0) {
          const dist = (u - spikeAt) / 0.055;
          yNorm -= Math.exp(-dist * dist) * spikeAmp;
        }
        const y = clamp(yNorm, 0.06, 0.94) * h;
        d += i === 0 ? `M ${x.toFixed(1)} ${y.toFixed(1)}` : ` L ${x.toFixed(1)} ${y.toFixed(1)}`;
      }
      return d;
    },
    blink(t, hz = 1.6) {
      return Math.sin(t * Math.PI * 2 * hz) >= 0 ? 1 : 0.14;
    },
    pulse(t, period = 1.8, phase = 0) {
      return 0.5 + 0.5 * Math.sin(((t + phase) / period) * Math.PI * 2);
    },
    stepNumber(t, start, dur, steps) {
      if (t <= start) return steps[0];
      const u = local(t, start, start + dur);
      const idx = Math.min(steps.length - 1, Math.floor(u * steps.length));
      return steps[idx];
    },
    typeChars(str, t, start, cps = 22) {
      if (t <= start) return "";
      const n = Math.min(str.length, Math.floor((t - start) * cps));
      return str.slice(0, n);
    },
    // Transparent feathered rolling numeral (CSS mask-image, zero white box!)
    renderOdometer(el, fromVal, toVal, u, { decimals = 0, suffix = "" } = {}) {
      if (!el) return;
      const e = ease.crispStop(u);
      const cur = lerp(fromVal, toVal, e);
      el.textContent = cur.toFixed(decimals) + suffix;
    },
  };

  // Piecewise cubic Hermite interpolation. Flatten for drawing and arc lookup;
  // evaluate the endpoint and derivative on the original segment.
  function trace(input, u, { by = "arc", smooth = false, step = false } = {}) {
    const pts = input.map(p => Array.isArray(p) ? {x:p[0], y:p[1]} : {x:p.x, y:p.y});
    if (!pts.length || pts.some(p => !Number.isFinite(p.x) || !Number.isFinite(p.y)) ||
        !["arc","x","index"].includes(by)) throw new TypeError("Invalid path or metric");
    const n = pts.length - 1;
    if (!n) return {...pts[0], tx:0, ty:0, angleDeg:0, segIndex:0, points:pts};
    const sign = Math.sign(pts[n].x - pts[0].x);
    if (by === "x" && (!sign || pts.some((p,i) => i && sign*(p.x-pts[i-1].x)<=0)))
      throw new RangeError("by:x requires strictly monotone x");
    function at(i,t) {
      const a=pts[i], b=pts[i+1], out={};
      for (const k of ["x","y"]) {
        const d=b[k]-a[k];
        // Monotone x for charts, Catmull-Rom elsewhere.
        const tangent = j => {
          const l=pts[j][k]-pts[Math.max(0,j-1)][k], r=pts[Math.min(n,j+1)][k]-pts[j][k];
          if (by==="x" && k==="x") return l*r>0 ? 2*l*r/(l+r) : l+r;
          return (l+r)/2;
        };
        const m=smooth?tangent(i):d, q=smooth?tangent(i+1):d;
        const c=3*d-2*m-q, h=m+q-2*d;
        out[k]=a[k]+t*(m+t*(c+t*h));
        out["t"+k]=m+t*(2*c+3*t*h);
      }
      return out;
    }
    const res=smooth?32:1, table=[{...pts[0],s:0}];
    for(let i=0;i<n;i++) for(let j=1;j<=res;j++) {
      const p=at(i,j/res), a=table.at(-1);
      const s=by==="arc"?a.s+Math.hypot(p.x-a.x,p.y-a.y):by==="x"?sign*(p.x-pts[0].x):i+j/res;
      table.push({...p,s});
    }
    const target=clamp(u)*table.at(-1).s;
    let j=1;
    while(j<n*res && table[j].s<target) j++;
    const a=table[j-1], b=table[j], i=Math.floor((j-1)/res);
    let t=((j-1)%res+(target-a.s)/(b.s-a.s||1))/res;
    if(smooth && by==="x" && t>0 && t<1) {
      let lo=0, hi=1;
      for(let k=0;k<40;k++) {
        t=(lo+hi)/2;
        if(sign*(at(i,t).x-pts[0].x)<target) lo=t; else hi=t;
      }
    }
    if(step) t=Math.floor(t);
    const {x,y,tx,ty}=at(i,t), len=Math.hypot(tx,ty)||1;
    const points=table.slice(0,step?i*res:j).map(({x,y})=>({x,y}));
    if(points.at(-1)?.x!==x || points.at(-1)?.y!==y) points.push({x,y});
    return {x,y,tx:tx/len,ty:ty/len,angleDeg:Math.atan2(ty,tx)*180/Math.PI,segIndex:i,points};
  }

  // Screen trajectory (px), or scalar speed (px/s). Never integrate across cuts.
  function exposure(project, t, {fps=global.__OIL_FPS__??60, shutterRatio=0.5, cuts=[], maxPx=Infinity}={}) {
    const half=Math.max(0,shutterRatio)/(2*Math.max(1,fps));
    let start=t-half, end=t+half;
    for(const cut of cuts) {
      if(cut===t) start=end=t;
      else if(cut<t) start=Math.max(start,cut);
      else if(cut<=end) end=cut-Number.EPSILON*Math.max(1,Math.abs(cut));
    }
    const dt=Math.max(0,end-start);
    let vx=0,vy=0;
    if(dt && maxPx>0) {
      if(typeof project==="function") {
        const a=project(start), b=project(end);
        vx=(b.x-a.x)/dt; vy=(b.y-a.y)/dt;
      } else vx=Number(project);
    }
    const speed=Math.hypot(vx,vy), length=Math.max(0,Math.min(maxPx,speed*dt));
    return {start,end,vx,vy,speed,length,angleDeg:Math.atan2(vy,vx)*180/Math.PI,
      filter:length<0.01?"none":"blur("+length/Math.sqrt(12)+"px)"};
  }
  optics.exposure=exposure;
  const OilKit = { path:{sample:trace,reveal:trace}, exposure, ease, local, handClock, age, lerp, clamp, optics, living };
  global.OilKit = OilKit;
  global.AntiSlopKit = OilKit;
})(window);

// Shared contact, line, layout, placement and layering primitives.
// Effects compose these instead of owning private copies. All are absolute-time.
(function(root){
  "use strict";
  const kit=root.OilKit;
  const {clamp,lerp,handClock}=kit;
  const smooth=u=>(u=clamp(u))*u*(3-2*u);
  const ramp=(t,a,span)=>span>0?smooth((t-a)/span):+(t>=a);
  const resolve=el=>typeof el==="string"?document.querySelector(el):el;

  // ---- Undoable inline styles. A value changed by the caller since the last
  // write is newer than ours and must survive the restore.
  function createLedger(){
    const rows=new Map();
    return {
      set(node,prop,value){
        let row=rows.get(node);
        if(!row)rows.set(node,row=new Map());
        const old=row.get(prop),now=node.style.getPropertyValue(prop);
        node.style.setProperty(prop,value);
        row.set(prop,{was:old&&old.wrote===now?old.was:now,wrote:node.style.getPropertyValue(prop)});
      },
      restore(){
        for(const [node,row] of rows)for(const [prop,{was,wrote}] of row)
          if(node.style.getPropertyValue(prop)===wrote){
            if(was)node.style.setProperty(prop,was);else node.style.removeProperty(prop);
          }
        rows.clear();
      }
    };
  }

  // ---- Hold: hand state, lift and shadow around one grabbed object.
  function liftAt(t,start,end){return ramp(t,start,.16)*(1-ramp(t,end,.24))}
  function liftShadow(el,rest,lift){
    el.style.boxShadow=lift>0?(rest&&rest!=="none"?rest+", ":"")+"0 "+22*lift+"px "+52*lift+"px "+-6*lift+"px rgba(15,23,42,"+.34*lift+")":rest;
  }
  const isFlat=el=>!!el.closest?.('[data-oil-flat="1"]')||!!el.querySelector?.('[data-oil-flat="1"]');
  function driveHand(cursor,t,{start,end},point){
    const held=t>=start&&t<end,blend=(from,at,span)=>({prevMode:from,morph:clamp((t-at)/span)});
    if(held)cursor.setMode("hand-grab",{...blend("hand-open",start,.04),gripScale:1-.09*clamp((t-start)/.04)});
    else if(t>=start-.07&&t<start)cursor.setMode("hand-open",blend("arrow",start-.07,.05));
    else if(t>=end&&t<end+.12)cursor.setMode("hand-open",blend("hand-grab",end,.06));
    else cursor.setMode("arrow",t>=end+.12&&t<end+.2?blend("hand-open",end+.12,.08):{});
    cursor.setPosition(point.x,point.y);
    return held?"hand-grab":"arrow";
  }

  // ---- Line: text ranges by visual row, and hand pace along a path.
  function textRows(range){
    const rows=[];
    for(const r of range.getClientRects()){
      if(!(r.width>0&&r.height>0))continue;
      const row=rows.find(q=>Math.min(q.bottom,r.bottom)-Math.max(q.top,r.top)>.5*Math.min(q.bottom-q.top,r.height));
      if(!row)rows.push({left:r.left,right:r.right,top:r.top,bottom:r.bottom});
      else Object.assign(row,{left:Math.min(row.left,r.left),right:Math.max(row.right,r.right),top:Math.min(row.top,r.top),bottom:Math.max(row.bottom,r.bottom)});
    }
    return rows;
  }
  // A hand slows into tight bends. Spend time by length x curvature^(1/3).
  function pathPace(path){
    const N=96,length=path.getTotalLength();
    if(!length)return u=>u;
    const p=Array.from({length:N+1},(_,i)=>path.getPointAtLength(length*i/N)),sum=[0];
    const turn=i=>{
      const a=p[Math.max(0,i-2)],b=p[i],c=p[Math.min(N,i+2)];
      return Math.abs(Math.atan2((b.x-a.x)*(c.y-b.y)-(b.y-a.y)*(c.x-b.x),(b.x-a.x)*(c.x-b.x)+(b.y-a.y)*(c.y-b.y)))/2;
    };
    for(let i=0;i<N;i++)sum.push(sum[i]+Math.cbrt((turn(i)+turn(i+1))/2+Math.PI/N));
    return u=>{
      if(u<=0||u>=1)return u<=0?0:1;
      const goal=u*sum[N],i=Math.max(1,sum.findIndex(v=>v>=goal));
      return (i-1+(goal-sum[i-1])/(sum[i]-sum[i-1]))/N;
    };
  }

  // ---- Placement: put a live element onto any rectangle without stretching it.
  // Client-space origin and scale of the box that positions an element.
  function layerSpace(host){
    if(!host)return {x:0,y:0,sx:1,sy:1};
    const r=host.getBoundingClientRect(),sx=r.width/host.offsetWidth||1,sy=r.height/host.offsetHeight||1;
    return {x:r.left+(host.clientLeft-host.scrollLeft)*sx,y:r.top+(host.clientTop-host.scrollTop)*sy,sx,sy};
  }
  function boxOf(el){
    const r=el.getBoundingClientRect(),cs=getComputedStyle(el),k=r.width/el.offsetWidth||1;
    const radius=cs.borderTopLeftRadius;
    return {x:r.left,y:r.top,w:r.width,h:r.height,
      r:Math.min(r.width/2,r.height/2,radius.includes("%")?parseFloat(radius)/100*Math.min(r.width,r.height):(parseFloat(radius)||0)*k)};
  }
  const tweenBox=(a,b,u)=>Object.fromEntries(["x","y","w","h","r"].map(k=>[k,lerp(a[k]??0,b[k]??0,u)]));
  // Uniform cover scale of a w x h box over a target, aligned at a focal point.
  // clip lists the overflow on each side in unscaled pixels.
  function coverPose(w,h,to,[fx,fy]=[.5,.5]){
    const s=Math.max(to.w/w,to.h/h),ox=w-to.w/s,oy=h-to.h/s;
    return {s,x:to.x-ox*fx*s,y:to.y-oy*fy*s,clip:[oy*fy,ox*(1-fx),oy*(1-fy),ox*fx]};
  }
  const pair=(value,d)=>value==="none"||!value?[d,d]:(v=>[v[0],v[1]??(d?v[0]:0)])(value.split(" ").map(parseFloat));
  function placeBox(ledger,el,rest,to,{open=0,focal}={}){
    const cs=getComputedStyle(el),space=layerSpace(el.offsetParent),[ox,oy]=cs.transformOrigin.split(" ").map(parseFloat);
    const [tx,ty]=pair(cs.translate,0),[kx,ky]=pair(cs.scale,1);
    // Transform origin in client space, without this element's own translate.
    const plain=cs.transform==="none"&&kx===1&&ky===1;
    const O=plain?[rest.x-tx*space.sx+ox*space.sx,rest.y-ty*space.sy+oy*space.sy]:
      [space.x+(el.offsetLeft+ox)*space.sx,space.y+(el.offsetTop+oy)*space.sy];
    const W=el.naturalWidth||el.videoWidth,H=el.naturalHeight||el.videoHeight;
    let sx,sy,x=to.x,y=to.y;
    if(W&&H&&cs.objectFit==="cover"&&CSS.supports("object-view-box","inset(0)")){
      // Replaced media re-crops itself, so the picture never stretches or jumps.
      sx=to.w/rest.w;sy=to.h/rest.h;
      const c=Math.max(to.w/W,to.h/H),mx=1-to.w/c/W,my=1-to.h/c/H;
      const [px,py]=cs.objectPosition.split(" ").map(v=>v.endsWith("%")?parseFloat(v)/100:.5);
      ledger.set(el,"object-fit","fill");
      ledger.set(el,"object-view-box","inset("+[my*py,mx*(1-px),my*(1-py),mx*px].map(v=>100*v+"%").join(" ")+")");
      ledger.set(el,"border-radius",to.r/sx/space.sx+"px / "+to.r/sy/space.sy+"px");
    }else{
      const pose=coverPose(rest.w,rest.h,to,focal);
      sx=sy=pose.s;x=pose.x;y=pose.y;
      const unit=space.sx||1,edge=pose.clip.map(v=>v/unit);
      ledger.set(el,"border-radius",to.r/sx/unit+"px");
      // Let the shadow breathe on sides that crop nothing, and everywhere at rest.
      if(Math.max(...edge)>.25)ledger.set(el,"clip-path","inset("+edge.map(v=>(v>.25?v:-160)-160*open+"px").join(" ")+" round "+to.r/sx/unit+"px)");
    }
    ledger.set(el,"scale",sx*kx+" "+sy*ky);
    ledger.set(el,"translate",(x-O[0]-sx*(rest.x-tx*space.sx-O[0]))/space.sx+"px "+(y-O[1]-sy*(rest.y-ty*space.sy-O[1]))/space.sy+"px");
  }

  // Show only the part of an element that lies inside a client-space box.
  function clipTo(ledger,el,box){
    const r=el.getBoundingClientRect(),k=r.width/el.offsetWidth||1;
    ledger.set(el,"clip-path","inset("+[box.y-r.top,r.right-box.x-box.w,r.bottom-box.y-box.h,box.x-r.left].map(v=>Math.max(0,v/k)+"px").join(" ")+" round "+(box.r??0)/k+"px)");
  }

  // ---- Reveal: everything around a subject, split into cover and detail.
  const inert=n=>!n.style||/^(SCRIPT|STYLE|TEMPLATE|LINK)$/.test(n.tagName)||n.matches("[data-oil-cursor],[data-cursor-mode]");
  function around(scene,node){
    const chain=[],rest=[];
    for(let p=node;p&&p!==scene;p=p.parentElement){
      for(const n of p.parentElement?.children??[])if(n!==p&&!inert(n))rest.push(n);
      if(p!==node)chain.push(p);
    }
    const area=scene.getBoundingClientRect();
    const covers=n=>{const r=n.getBoundingClientRect();return r.width*r.height>=.85*area.width*area.height};
    rest.sort((a,b)=>a.compareDocumentPosition(b)&4?-1:1);
    return {chain,backdrop:rest.filter(covers),detail:rest.filter(n=>!covers(n))};
  }
  function fade(ledger,el,k,rise=0){
    if(k>=1&&!rise)return;
    ledger.set(el,"opacity",String(Number(getComputedStyle(el).opacity)*k));
    if(rise){const [x,y]=pair(getComputedStyle(el).translate,0);ledger.set(el,"translate",x+"px "+(y+rise)+"px")}
  }
  const alpha=(color,k)=>color.replace(/rgba?\(([^)]+)\)/g,(_,v)=>{
    const p=v.split(/[\s,/]+/);return "rgba("+p.slice(0,3).join(",")+","+(p[3]??1)*k+")"});
  // A container that wraps the subject keeps its child but fades its own paint.
  function fadePaint(ledger,el,k){
    if(k>=1)return;
    const cs=getComputedStyle(el);
    ledger.set(el,"background-color",alpha(cs.backgroundColor,k));
    ledger.set(el,"border-color",alpha(cs.borderTopColor,k));
    if(cs.boxShadow!=="none")ledger.set(el,"box-shadow",alpha(cs.boxShadow,k));
    if(cs.overflow!=="visible"&&!el.scrollTop&&!el.scrollLeft)ledger.set(el,"overflow","visible");
  }
  const rgba=color=>{const [r=0,g=0,b=0,a=1]=color.match(/[\d.]+/g)?.map(Number)??[];return [r,g,b,a]};
  const luma=([r,g,b])=>(2126*r+7152*g+722*b)/10000;
  // Nearest solid colour actually behind an element, as [r,g,b].
  function backdropColor(el){
    for(;el;el=el.parentElement){
      const c=rgba(getComputedStyle(el).backgroundColor);
      if(c[3]>=.75)return c.slice(0,3);
    }
    return [255,255,255];
  }
  function opaque(el){
    const cs=getComputedStyle(el),a=cs.backgroundColor.match(/[\d.]+/g)?.map(Number)??[];
    return cs.backgroundImage!=="none"||(a[3]??1)>=.98;
  }

  // Declare a passing state to the geometry audit only while it lasts.
  // Attributes written by the author are never touched.
  const flags=new WeakMap();
  function flag(el,name,on,value="1"){
    const mine=flags.get(el)??new Set();
    if(on&&!(name in el.dataset)){el.dataset[name]=value;flags.set(el,mine.add(name))}
    else if(!on&&mine.delete(name))delete el.dataset[name];
  }

  // ---- Give way: measure each arrangement once, then move between them.
  function measureOrders(container,items,orders){
    const parentStyle=container.style.cssText,home=[...container.childNodes],display=items.map(n=>n.style.display);
    const saved=items.map(n=>[n.style.translate,n.style.scale]);
    container.style.height="";
    const read=()=>{
      const out=new Map();
      for(const n of items)if(n.style.display!=="none")out.set(n,{x:n.offsetLeft,y:n.offsetTop,w:n.offsetWidth,h:n.offsetHeight});
      return {slots:out,height:container.offsetHeight};
    };
    items.forEach((n,i)=>{n.style.translate=n.style.scale="none";n.style.display=display[i]==="none"?"":display[i]});
    const base=read();
    const states=orders.map(order=>{
      for(const n of items)n.style.display=order.includes(n)?"":"none";
      // Keep non-item siblings such as headings where they are.
      const places=home.filter(n=>items.includes(n)),first=places[0];
      const mark=document.createComment("");first.before(mark);
      for(const n of [...order,...items.filter(n=>!order.includes(n))])mark.before(n);
      mark.remove();
      return read();
    });
    for(const n of home)container.append(n);
    items.forEach((n,i)=>{n.style.display=display[i]==="none"?"":display[i];[n.style.translate,n.style.scale]=saved[i]});
    container.style.cssText=parentStyle;
    return {base,states};
  }
  // First instant at which an eased move has covered a share of its path.
  function timeAt(curve,share){
    let lo=0,hi=1;
    for(let i=0;i<30;i++){const m=(lo+hi)/2;if(curve(m)<share)lo=m;else hi=m}
    return hi;
  }
  function peakOf(curve){
    let best=0,at=0;
    for(let i=1;i<=200;i++){const v=curve(i/200)-curve((i-1)/200);if(v>best){best=v;at=(i-.5)/200}}
    return at;
  }

  kit.contact=Object.freeze({smooth,ramp,resolve,createLedger,liftAt,liftShadow,isFlat,driveHand,textRows,pathPace,
    layerSpace,boxOf,tweenBox,coverPose,placeBox,clipTo,around,fade,fadePaint,opaque,alpha,rgba,luma,backdropColor,measureOrders,timeAt,peakOf,flag,handClock});
})(typeof window==="undefined"?globalThis:window);

;
// ---- language.js ----
// Words a page did not write itself follow the language it does speak.
// Chinese keeps the width rules every existing film was laid out with. Anything
// written in letters is measured, folded between words and typed at its own pace.
(function(root){
  const HAN=/[\u3400-\u9fff]/g,KANA=/[\u3040-\u30ff\uac00-\ud7af]/,heard=[];
  const literals=/(["'])(?:\\.|(?!\1)[^\\\n])*\1|`(?:\\[^]|[^\\`])*`|\/\*[^]*?\*\/|\/\/[^\n]*/g;
  let read=null,seen=-1;
  // What the page will say: text already on it, words in its own scripts, and whatever a style has been handed.
  function content(){
    if(typeof document==="undefined"||!document.body)return "";
    const scripts=[...document.scripts].filter(s=>!s.src);
    if(scripts.length!==seen){seen=scripts.length;read=scripts.map(s=>(s.textContent.match(literals)||[]).filter(x=>x[0]!=="/").join(" ")).join(" ")}
    let out=read;const walk=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT,{acceptNode:n=>n.parentElement?.closest("script,style,[data-oil-default]")?2:1});
    while(walk.nextNode())out+=" "+walk.currentNode.data;
    return out+" "+heard.join(" ");
  }
  function chinese(){
    const text=content(),han=(text.match(HAN)||[]).length,lang=(typeof document==="undefined"?"":document.documentElement.lang||"").toLowerCase();
    if(KANA.test(text))return false;
    // Boilerplate often says lang="en" on a Chinese page, so a few words outvote the tag.
    if(han)return !lang||lang.startsWith("zh")||han>=6;
    if(/[A-Za-z]/.test(heard.join(""))||lang&&!lang.startsWith("zh"))return false;
    // Nothing readable here: the words live in another file.
    return !/[A-Za-z]{2}/.test(text)||lang.startsWith("zh")&&[...document.scripts].some(s=>s.src&&!/__kit__|oil-(?:runtime|style)\.js/.test(s.src));
  }
  // Only plain wording is read. A stage handed from call to call has methods and getters, and is left alone.
  function hear(value,deep=0){
    if(typeof value==="string"){if(value.length<4000&&heard.length<4000)heard.push(value)}
    else if(Array.isArray(value)){if(deep<4)for(const v of value)hear(v,deep+1)}
    else if(value&&typeof value==="object"&&deep<4&&Object.getPrototypeOf(value)===Object.prototype){const all=Object.values(Object.getOwnPropertyDescriptors(value));
      if(!all.some(d=>d.get)&&all.filter(d=>typeof d.value==="function").length<4)for(const d of all)hear(d.value,deep+1)}
  }
  const plain=html=>String(html).replace(/<[^>]+>/g,"");
  const latin=text=>{const s=plain(text);return /[A-Za-z\u00c0-\u024f]{2}/.test(s)&&!s.match(HAN)&&!KANA.test(s)};
  let pen;
  function em(text,{font="sans-serif",weight=700,spacing=0,style=""}={}){
    pen??=document.createElement("canvas").getContext("2d");pen.font=`${style} ${weight} 100px ${font}`;const s=plain(text);
    return pen.measureText(s).width/100+Math.max(0,[...s].length)*spacing;
  }
  // Break between words into the given number of lines, as even as they go. Tags close and open again across a break.
  function fold(html,rows,style){
    const words=[];let word="";
    for(const part of String(html).split(/(<[^>]+>)/)){if(part[0]==="<")word+=part;else part.split(/( +)/).forEach(p=>{if(/^ +$/.test(p)){words.push(word);word=""}else word+=p})}
    words.push(word);const w=words.map(x=>em(x,style)),gap=em("n n",style)-em("nn",style),n=words.length;rows=Math.min(rows,n);
    const best=Array.from({length:rows+1},()=>Array(n+1).fill(null));best[0][0]={wide:0};
    for(let r=1;r<=rows;r++)for(let j=r;j<=n;j++){let len=-gap;for(let i=j-1;i>=r-1;i--){len+=w[i]+gap;const p=best[r-1][i];if(p&&(!best[r][j]||Math.max(p.wide,len)<best[r][j].wide))best[r][j]={wide:Math.max(p.wide,len),from:i}}}
    const lines=[];for(let r=rows,j=n;r>0;r--){const i=best[r][j].from;lines.unshift(words.slice(i,j).join(" "));j=i}
    let open=[];return lines.map(l=>{const before=open.map(t=>t).join("");for(const [tag,shut,name] of l.matchAll(/<(\/?)([a-z][\w-]*)[^>]*>/gi)){if(shut)open.splice(open.findLastIndex(t=>t.startsWith("<"+name)),1);else if(!/^(br|img)$/i.test(name))open.push(tag)}
      return before+l+[...open].reverse().map(t=>"</"+t.match(/^<([\w-]+)/)[1]+">").join("")});
  }
  // The largest setting of some words inside a box. Breaks the author wrote are kept.
  function fit(html,{width,height=Infinity,leading=1.15,max=Infinity,rows=4,mark="<br>",...style}){
    const own=String(html).split(mark),tries=own.length>1?[own]:Array.from({length:Math.min(rows,plain(html).trim().split(/ +/).length)},(_,i)=>fold(html,i+1,style));
    let best=null;
    for(const lines of tries){const size=Math.min(max,width/Math.max(...lines.map(l=>em(l,style))),height/lines.length/leading);if(!best||size>best.size*1.04)best={size,lines,html:lines.join(mark)}}
    return best;
  }
  // Shrink a one-line label that would run out of its place.
  function snug(el,max,least=.5){
    if(!latin(el.textContent)||!(max>0))return el;const size=parseFloat(getComputedStyle(el).fontSize),wide=Math.max(el.scrollWidth,el.offsetWidth);
    if(wide>max)el.style.fontSize=size*Math.max(least,max/wide)+"px";return el;
  }
  (root.OilKit||={}).language=Object.freeze({get chinese(){return chinese()},say:(zh,en)=>chinese()?zh:en,hear,latin,em,fold,fit,snug,
    // How long a line feels to type or read, counted in Chinese characters.
    beats:text=>latin(text)?[...plain(text)].length*.5:[...plain(text)].length});
})(globalThis);

;
// ---- events.js ----
(function(root){
  function normalize(...sources){
    const seen=new Map();
    for(const src of sources.filter(Boolean)){
      const list=Array.isArray(src)?src:src.events;
      if(!Array.isArray(list)) throw Error("Expected events array");
      for(const e of list){
        if(![e.id,e.kind,e.subject].every(x=>typeof x==="string" && x.trim()) ||
           !["authored","product","subtitle"].includes(e.layer) ||
           !Number.isFinite(e.tStart) || !Number.isFinite(e.tEnd) || e.tStart<0 || e.tEnd<e.tStart ||
           (e.peak!=null && !(e.peak>=e.tStart && e.peak<=e.tEnd))) throw Error("Invalid event "+e.id);
        if(seen.has(e.id) && JSON.stringify(seen.get(e.id))!==JSON.stringify(e)) throw Error("Conflicting event "+e.id);
        seen.set(e.id,e);
      }
    }
    return [...seen.values()].sort((a,b)=>a.tStart-b.tStart);
  }
  if(typeof module!=="undefined" && module.exports) module.exports={normalize};
  else (root.OilKit ||= {}).events={register,group,normalize};
  function register(...events){
    const current=root.__OIL_EVENTS__||[];
    const list=normalize(current,events.flat());
    root.__OIL_EVENTS__=Array.isArray(current)?list:{...current,events:list};
    return list;
  }
  // "These moments belong together." The page draws from the returned times and the mix reads the
  // same ones through {type:"group",id} in cues.json, so nothing is written twice.
  function group(id,at,{land}={}){
    const times=[...at];
    if(times.length<2||times.some((t,i)=>!Number.isFinite(t)||t<0||i&&t<=times[i-1])||land!==undefined&&!(land>times.at(-1)))
      throw RangeError("group "+id+": expected two or more ascending times, then an optional later land");
    register({id,kind:"sound-group",subject:id,layer:"authored",tStart:times[0],tEnd:land??times.at(-1),
      attributes:{soundGroup:{at:times,...(land===undefined?{}:{land})}}});
    return Object.freeze({at:times,land,
      shown:t=>times.filter(x=>t>=x-1e-6).length,
      landed:t=>land!==undefined&&t>=land-1e-6});
  }
})(globalThis);

;
// ---- rhythm.js ----
// Rhythm first. One line of marks is one spoken-like phrase: the picture and the sound both read
// their moments and their weight from it, so neither is fitted to the other afterwards.
(function(root){
  "use strict";
  // Weight is how heavy a mark sounds against the heavy one, in dB heard. Measured on films that flow well.
  const MARKS={"~":"sweep",".":"tap",":":"tap","o":"mid","!":"hit","'":"tail","*":"word","#":"land","_":"hush","-":"rest"};
  function create({bpm=96,from=0,slots=2}={}){
    if(!(bpm>=40&&bpm<=220)||!Number.isFinite(from)||![1,2,3,4].includes(slots))throw RangeError("rhythm: bpm is 40-220, slots is 1-4");
    const lines=[],R={bpm,slot:60/bpm/slots,end:from,lines,line};
    // line("name", "~ ... !' --"): each mark takes one slot. Lines follow on from each other unless `at`
    // moves one, or `hit` pins its heavy mark to a moment such as a spoken word.
    function line(name,score,{at,hit,slot=R.slot}={}){
      const list=[...String(score).replace(/[\s|]/g,"")],bad=list.find(c=>!MARKS[c]);
      if(!name||lines.some(l=>l.name===name))throw Error("rhythm: every line needs its own name, got "+name);
      if(!list.length||bad)throw Error('rhythm "'+name+'": '+(bad?"unknown mark "+bad:"empty line")+". Use ~ sweep, . light, : two light, o medium, ! heavy, ' tail, * word, # landing, _ dead silence, - rest");
      const heavy=list.findIndex(c=>c==="!"||c==="#");
      if(hit!==undefined&&heavy<0)throw Error('rhythm "'+name+'": hit needs a ! or # in the line');
      const start=hit!==undefined?hit-heavy*slot:at??R.end,marks=[],round=t=>Math.round(t*1e4)/1e4;
      if(!(start>=-1e-6))throw RangeError('rhythm "'+name+'" would start before the film does. Shorten what comes before the heavy mark, or move it later');
      list.forEach((c,i)=>{
        const t=start+i*slot,kind=MARKS[c],put=(at,k=kind)=>marks.push({kind:k,at:round(at)});
        if(c===":"){put(t);put(t+slot/2)}
        // A tail springs out of the blow it follows, and is over before the next slot.
        else if(c==="'"){const close=list[i-1]==="!"||list[i-1]==="o",first=close?t-slot*.8:t,gap=Math.min(.075,slot/5);for(let k=0;k<(close?3:1);k++)put(first+k*gap)}
        else if(c==="~")marks.push({kind,at:round(t),until:round(start+(list.findIndex((d,j)=>j>i&&d!=="-"&&d!=="~")+1||i+2)*slot-slot)});
        // Everything stops: music, tails, all of it. The next mark arrives out of nothing.
        else if(c==="_"){if(list[i-1]!=="_"){let j=i;while(list[j]==="_")j++;marks.push({kind,at:round(t),until:round(start+j*slot)})}}
        else if(c!=="-")put(t);
      });
      const of=k=>marks.filter(m=>m.kind===k).map(m=>m.at),end=round(start+list.length*slot),last=marks.at(-1)?.at??start;
      const out={name,score:list.join(""),slot,start:round(start),end,marks,sweep:of("sweep")[0],taps:of("tap"),mids:of("mid"),hits:of("hit"),hit:of("hit")[0]??of("land")[0],tail:of("tail"),words:of("word"),land:of("land")[0],hush:marks.find(m=>m.kind==="hush"),
        // Where the picture should hold still.
        rest:[round(Math.min(end,last+slot)),end],
        tapped:t=>of("tap").filter(x=>t>=x-1e-6).length,shown:t=>of("word").filter(x=>t>=x-1e-6).length};
      Object.freeze(out);lines.push(out);R.end=Math.max(R.end,end);
      (root.OilKit?.events)?.register({id:"rhythm-"+name,kind:"rhythm",subject:String(name),layer:"authored",tStart:out.start,tEnd:end,attributes:{rhythm:{name,score:out.score,bpm,slot:round(slot),marks,...voices()}}});
      return out;
    }
    return R;
  }
  // The style on the page says what light and heavy are made of.
  function voices(){const a=root.OilKit?.styled?.tokens?.audio,v=a?.marks?.value,tone=a?.groupTone?.value;return {...(v?{voices:v}:{}),...(tone?{tone}:{})}}
  (root.OilKit||={}).rhythm=create;
})(typeof window==="undefined"?globalThis:window);

;
// ---- style.js ----
// Pure, per-call resolution. Tokens are keyed by semantic role, never by shot.
(function(root){
  const scopes={palette:"authoredGraphics",typography:"authoredGraphics",motion:"editorialCamera",audio:"addedAudio"};
  const groups=Object.freeze(Object.keys(scopes));
  function stable(x){
    if(Array.isArray(x)) return x.map(stable);
    if(x && typeof x==="object") return Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])]));
    return x;
  }
  const canonical=x=>JSON.stringify(stable(x));
  function validate(s){
    if(!s || s.schemaVersion!==1 || !s.name || !s.version || !["style-spec","series-preset"].includes(s.kind) ||
       !["single-video-candidate","verified"].includes(s.status) || !Array.isArray(s.unknowns) ||
       !Array.isArray(s.scope) || s.scope.some(x=>!Object.values(scopes).includes(x))) throw Error("Invalid style metadata");
    for(const g of groups) for(const [k,t] of Object.entries(s[g]||{})){
      if(!t || !Object.hasOwn(t,"value") || !["confirmed","suggested"].includes(t.strength) ||
        typeof t.when!=="string" || !t.when || (t.scope && !s.scope.includes(t.scope))) throw Error("Invalid token "+g+"."+k);
    }
    const object=x=>x && typeof x==="object" && !Array.isArray(x);
    const string=x=>typeof x==="string" && !!x.trim();
    for(const k of ["id","title","category","preview"]) if(k in s && !string(s[k])) throw Error("Invalid "+k);
    if("gallery" in s){
      const {name,group,phrase,nameEn,aliases}=s.gallery??{};
      if(![name,group,phrase].every(string)||nameEn!=null&&!string(nameEn)||aliases!=null&&!(Array.isArray(aliases)&&aliases.every(string))) throw Error("Invalid gallery");
    }
    if("isDefault" in s && typeof s.isDefault!=="boolean") throw Error("Invalid isDefault");
    if("tags" in s && (!Array.isArray(s.tags)||!s.tags.every(string))) throw Error("Invalid tags");
    for(const k of ["surface","spatial","cursor","components","antiPatterns"])
      if(k in s && !object(s[k]) && !(["components","antiPatterns"].includes(k)&&Array.isArray(s[k]))) throw Error("Invalid "+k);
    if("source" in s){
      const x=s.source;
      if(!object(x)||!["video","repo","authored"].includes(x.kind)) throw Error("Invalid source");
      for(const k of ["url","file","author"]) if(k in x && typeof x[k]!=="string") throw Error("Invalid source."+k);
      for(const k of ["durationSec","width","height","fps"]) if(k in x && !(Number.isFinite(x[k])&&x[k]>0)) throw Error("Invalid source."+k);
    }
    return s;
  }
  function resolveStyle({styles=[],layer="authored",explicit={},overrides={},defaults={},context=[],original={},delivery={}}={}){
    if(!["authored","product","subtitle"].includes(layer)) throw Error("Invalid layer "+layer);
    const packs=styles.map(item=>{
      const s=validate(item.tokens||item), scope=item.scope||s.scope;
      if(!scope.every(x=>s.scope.includes(x))) throw Error("Scope outside package "+s.name);
      return {s,scope,assetDigest:item.assetDigest||s.assetDigest||null};
    });
    const packages=packs.map(({s,scope,assetDigest})=>({name:s.name,version:s.version,status:s.status,scope,assetDigest}));
    const effectiveStyle={}, values={}, conflicts=[];
    for(const g of groups){
      const keys=new Set([defaults,explicit,overrides,original,delivery,...packs.map(p=>p.s)].flatMap(x=>Object.keys(x[g]||{})));
      const entries=[];
      for(const k of keys){
        const field=g+"."+k;
        let choice;
        const choose=(obj,source)=>{
          if(Object.hasOwn(obj,g) && (obj[g]==null || obj[g]===false)) return {value:obj[g],source};
          if(Object.hasOwn(obj[g]||{},k) && obj[g][k]!==undefined) return {value:obj[g][k],source};
        };
        if(layer==="product") choice=choose(original,"original");
        else {
          choice=choose(delivery,"delivery")||choose(overrides,"override")||choose(explicit,"explicit");
          if(!choice){
            const applicable=packs.flatMap(({s,scope})=>{
              const t=s[g]?.[k];
              if(!t || !scope.includes(t.scope||scopes[g]) || !(t.when==="always"||context.includes(t.when))) return [];
              return [{value:t.value,source:s.name+"@"+s.version,strength:t.strength,when:t.when}];
            });
            const top=applicable.some(x=>x.strength==="confirmed")?applicable.filter(x=>x.strength==="confirmed"):applicable;
            if(new Set(top.map(x=>canonical(x.value))).size>1) conflicts.push({field,choices:top});
            choice=top[0]||choose(defaults,"default");
          }
        }
        if(choice){
          entries.push([k,choice.value]);
          effectiveStyle[field]=choice;
        }
      }
      if(entries.length) values[g]=Object.fromEntries(entries);
    }
    if(conflicts.length) throw Object.assign(Error("Style conflicts: "+JSON.stringify(conflicts)),{conflicts});
    const result={schemaVersion:1,layer,packages,values,effectiveStyle};
    // Canonical material is hashed by the caller's cache, no ambient registry.
    return JSON.parse(JSON.stringify({...result,cacheKey:canonical([result,packs.map(p=>p.s),context])}));
  }
  function registrySummary(list){
    return list.map(({name,version,status,summary="",palette,...rest})=>{
      const row={name,version,status,summary};
      for(const k of ["id","title","isDefault","category","gallery","preview","tags","source"]) if(k in rest) row[k]=rest[k];
      if(palette) row.palette=[...new Set(Object.values(palette).map(t=>t.value).filter(c=>typeof c==="string"))];
      return row;
    });
  }
  const api=Object.freeze({resolveStyle,validate,groups,canonical,registrySummary});
  if(typeof module!=="undefined" && module.exports) module.exports=api;
  else (root.OilKit ||= {}).style=api;
})(globalThis);

;
// ---- stage-math.js ----
// Oil Video 2.10.0. Screen pixels, seconds and radians.
(function(){
  function points(value,n){
    const p=Array.isArray(value)?value:[value];
    if(!p.length || (n!=null && p.length!==n) || p.some(v=>!Number.isFinite(v?.x)||!Number.isFinite(v?.y)))
      throw Error("Expected matching finite screen points");
    return p;
  }
  function fitPose(localPts,screenPts){
    const p=points(localPts),n=p.length,q=points(screenPts,n);
    function mean(a,k){return a.reduce((sum,v)=>sum+v[k],0)/n}
    const cx=mean(p,"x"),cy=mean(p,"y"),tx=mean(q,"x"),ty=mean(q,"y");
    let dot=0,cross=0,norm=0;
    p.forEach(({x,y},i)=>{
      x-=cx;y-=cy;
      const u=q[i].x-tx,v=q[i].y-ty;
      dot+=x*u+y*v;cross+=x*v-y*u;norm+=x*x+y*y;
    });
    if(!norm||!Math.hypot(dot,cross)) throw Error("Degenerate similarity");
    const a=dot/norm,b=cross/norm,x=tx-a*cx+b*cy,y=ty-b*cx-a*cy;
    const apply=p=>({x:x+a*p.x-b*p.y,y:y+b*p.x+a*p.y});
    function inverse(p){
      const u=p.x-x,v=p.y-y,d=a*a+b*b;
      return {x:(a*u+b*v)/d,y:(a*v-b*u)/d};
    }
    const residualPx=Math.sqrt(p.reduce((s,v,i)=>{
      const r=apply(v);return s+(r.x-q[i].x)**2+(r.y-q[i].y)**2;
    },0)/n);
    return {x,y,scale:Math.hypot(a,b),angleRad:Math.atan2(b,a),residualPx,apply,inverse};
  }
  function checkHandoff(outgoingFn,incomingFn,cutSec,{fps=60}={}){
    if(!Number.isFinite(cutSec)||!(fps>0&&Number.isFinite(fps))) throw Error("Invalid cut or fps");
    const a=points(outgoingFn(cutSec)),b=points(incomingFn(cutSec),a.length);
    // One-sided quadratic derivative in pixels per frame.
    function velocity(fn,p,sign){
      const u=points(fn(cutSec+sign/fps),a.length),v=points(fn(cutSec+2*sign/fps),a.length);
      return p.map((r,i)=>{
        const d=k=>sign*(4*u[i][k]-v[i][k]-3*r[k])/2;
        return {x:d("x"),y:d("y")};
      });
    }
    const outgoingVel=velocity(outgoingFn,a,-1),incomingVel=velocity(incomingFn,b,1);
    function worst(p,q){
      const errors=p.map((r,i)=>Math.hypot(r.x-q[i].x,r.y-q[i].y));
      const max=errors.reduce((a,b)=>Math.max(a,b));return [max,errors.indexOf(max)];
    }
    const [maxPx,worstPointIndex]=worst(a,b);
    const [maxVelocityChangePxPerFrame,worstVelocityPointIndex]=worst(outgoingVel,incomingVel);
    return {cutSec,maxPx,worstPointIndex,maxVelocityChangePxPerFrame,worstVelocityPointIndex,outgoingVel,incomingVel};
  }
  function rowOffsets(edges,minGap,{center=null,limits=null}={}){
    const interval=e=>Array.isArray(e)&&e.length===2&&e.every(Number.isFinite)&&e[0]<=e[1];
    if(!edges.every(interval)||!Number.isFinite(minGap)||minGap<0||
      (limits!==null&&!interval(limits))||(center!==null&&!Number.isFinite(center))) throw Error("Invalid row");
    if(!edges.length)return [];
    let width=0;
    const targets=edges.map(([l,r])=>{const t=l-width;width+=r-l+minGap;return t});
    width-=minGap;
    const [lo,hi]=limits||[-Infinity,Infinity];
    if(width>hi-lo) throw RangeError("Row exceeds limits: reduce content or recompose");
    const bound=v=>Math.max(lo,Math.min(hi-width,v));
    if(center!==null) return targets.map(t=>bound(center-width/2)-t);
    // Subtract packed widths, then pool adjacent violators (bounded isotonic regression).
    const pools=[];
    for(const t of targets){
      let sum=t,count=1;
      while(pools.length&&pools.at(-1).avg>sum/count){
        const last=pools.pop();sum+=last.sum;count+=last.count;
      }
      pools.push({sum,count,avg:sum/count});
    }
    let i=0;
    return pools.flatMap(({count,avg})=>Array.from({length:count},()=>bound(avg)-targets[i++]));
  }
  function contourQuery(shape){
    const edges=[],rows=[];
    function merge(spans){
      const result=[];
      for(const [a,b] of spans.sort((a,b)=>a[0]-b[0])){
        const last=result.at(-1);
        if(last&&last[1]>=a)last[1]=Math.max(last[1],b);
        else result.push([a,b]);
      }
      return result;
    }
    function edge(x,y,u,v,sign=1){
      const dx=u-x,dy=v-y,len=Math.hypot(dx,dy);
      if(len)edges.push({x,y,dx,dy,len,normal:{x:sign*dy/len,y:-sign*dx/len}});
    }
    const polygon=Array.isArray(shape);
    if(polygon){
      let area=0;
      shape.forEach(({x,y},i)=>{
        if(!Number.isFinite(x)||!Number.isFinite(y))throw Error("Invalid vertex");
        const b=shape[(i+1)%shape.length];area+=x*b.y-y*b.x;
      });
      if(!area)throw Error("Degenerate polygon");
      shape.forEach(({x,y},i)=>{
        const b=shape[(i+1)%shape.length];edge(x,y,b.x,b.y,Math.sign(area));
      });
    }else{
      const {data,width:w,height:h,threshold=1}=shape;
      const stride=data.length/(w*h);
      if(![1,4].includes(stride)||![w,h].every(n=>Number.isInteger(n)&&n>0))throw Error("Invalid mask");
      const on=(x,y)=>x>=0&&x<w&&y>=0&&y<h&&data[(y*w+x+1)*stride-1]>=threshold;
      for(let y=0;y<h;y++){
        const row=rows[y]=[];
        for(let x=0;x<w;x++)if(on(x,y)){
          if(!on(x-1,y)){row.push([x,x+1]);edge(x,y+1,x,y)}
          if(!on(x+1,y)){row.at(-1)[1]=x+1;edge(x+1,y,x+1,y+1)}
          if(!on(x,y-1))edge(x,y,x+1,y);
          if(!on(x,y+1))edge(x+1,y+1,x,y+1);
        }
      }
    }
    function xBoundsInBand(lo,hi){
      if(![lo,hi].every(Number.isFinite))throw Error("Invalid band");
      if(lo>hi)[lo,hi]=[hi,lo];
      if(!polygon)return merge(rows.slice(Math.max(0,Math.floor(lo)),Math.max(0,Math.floor(hi)+1)).flat());
      // Projection of the clipped polygon is covered by boundary segments plus an interior scanline.
      const spans=[],hits=[],mid=(lo+hi)/2;
      for(const {x,y,dx,dy} of edges){
        if(!dy){if(lo<=y&&y<=hi)spans.push([Math.min(x,x+dx),Math.max(x,x+dx)]);continue}
        const a=Math.min(y,y+dy),b=Math.max(y,y+dy);
        const at=t=>x+dx*(t-y)/dy;
        if(mid>=a&&mid<b)hits.push(at(mid));
        if(a<=hi&&b>=lo){
          const u=at(Math.max(a,lo)),v=at(Math.min(b,hi));
          spans.push([Math.min(u,v),Math.max(u,v)]);
        }
      }
      hits.sort((a,b)=>a-b);
      for(let i=1;i<hits.length;i+=2)spans.push([hits[i-1],hits[i]]);
      return merge(spans);
    }
    function freeSpansInBand(lo,hi,{bounds:[left,right],pad=12}){
      if(![left,right,pad].every(Number.isFinite)||pad<0||left>right)throw Error("Invalid bounds");
      const spans=[];
      for(const [a,b] of xBoundsInBand(lo,hi)){
        if(a-pad>left&&left<right)spans.push([left,Math.min(right,a-pad)]);
        left=Math.max(left,b+pad);
      }
      if(left<right)spans.push([left,right]);
      return spans;
    }
    function nearestEdge(pt){
      let best=null;
      for(const {x,y,dx,dy,len,normal} of edges){
        const t=Math.max(0,Math.min(1,((pt.x-x)*dx+(pt.y-y)*dy)/(len*len)));
        const point={x:x+t*dx,y:y+t*dy},distance=Math.hypot(pt.x-point.x,pt.y-point.y);
        if(!best||distance<best.distance)best={point,distance,normal};
      }
      return best;
    }
    return {xBoundsAtY:y=>xBoundsInBand(y,y),xBoundsInBand,freeSpansInBand,nearestEdge};
  }
  if(typeof module!=="undefined"){
    module.exports.contourQuery=contourQuery;
    module.exports.fitPose=fitPose;
    module.exports.checkHandoff=checkHandoff;
    module.exports.rowOffsets=rowOffsets;
  }else (globalThis.OilKit??={}).stage={contourQuery,fitPose,checkHandoff,rowOffsets};
})();

;
// ---- camera-stage.js ----
// Oil Video 2.4 — 3D Perspective Camera Stage + One-World Object-Tracking Camera (`OilKit.camera`)
// Upgrades in v2.4:
//   - Logarithmic zoom interpolation (`lnLerp`) across `sampleTrack`, `crashZoom`, and `createWorldCamera`
//   - 240Hz 2nd-order damped spring `createFollower` + optional `smooth: true` inertia on `applyTrack` & `createWorldCamera`
//   - Tactile click/impact micro-recoil `.kick(atSec, { depth, hz, decay })` (zoom recoil, no ugly X/Y earthquake)
(function (global) {
  const OilKit = global.OilKit;
  if (!OilKit) throw new Error("Load motion-kit.js before camera-stage.js");
  const { ease, optics } = OilKit;
  const { clamp, lerp, lnLerp } = ease;

  // 240Hz deterministic 2nd-order damped spring follower (O(1) random-access lookup)
  function createFollower(inputFn, t0 = 0, t1 = 24, { hz = 4.6, zeta = 0.88, zetaBack = 0.76, lead = 0.065 } = {}) {
    const dt = 1 / 240;
    const span = Math.max(0.1, t1 - t0);
    const n = Math.ceil(span * 240) + 2;
    const tab = new Float64Array(n + 1);
    const w = 2 * Math.PI * hz;
    let x = inputFn(t0 + lead);
    let v = 0;
    tab[0] = x;
    for (let i = 0; i < n; i++) {
      const tgt = inputFn(t0 + (i + 0.5) * dt + lead);
      const z = Math.abs(tgt) < Math.abs(x) - 0.01 || Math.sign(tgt) !== Math.sign(x) ? zetaBack : zeta;
      const a = w * w * (tgt - x) - 2 * z * w * v;
      v += a * dt;
      x += v * dt;
      tab[i + 1] = x;
    }
    return (t) => {
      const k = clamp((t - t0) * 240, 0, n);
      const i = Math.min(Math.floor(k), n - 1);
      return lerp(tab[i], tab[i + 1], k - i);
    };
  }

  function applyZoomKicks(zoom, t, kicks) {
    if (!kicks || !kicks.length) return zoom;
    let z = zoom;
    for (const k of kicks) {
      const at = Number(k.at ?? k.t);
      if (!Number.isFinite(at)) continue;
      const dur = Math.max(0.05, Number(k.duration ?? 0.45));
      const dt = t - at;
      if (dt > 0 && dt < dur) {
        const depth = Number(k.depth ?? 0.026);
        const hz = Number(k.hz ?? 4.3);
        const decay = Math.max(0.01, Number(k.decay ?? 0.1));
        const tailStart = dur * 0.8;
        const tailFade = dt > tailStart ? 0.5 * (1 + Math.cos((Math.PI * (dt - tailStart)) / (dur - tailStart))) : 1;
        z *= Math.max(0.2, 1 - depth * Math.sin(2 * Math.PI * hz * dt) * Math.exp(-dt / decay) * tailFade);
      }
    }
    return Math.max(0.2, z);
  }

  function applyPose(el, {
    perspective = 1800,
    rx = 0,
    ry = 0,
    rz = 0,
    tx = 0,
    ty = 0,
    z = 0,
    scale = 1,
    blurX = 0,
    blurY = 0,
    originX = "50%",
    originY = "50%",
  } = {}) {
    if (!el) return;
    el.style.transformOrigin = `${originX} ${originY}`;
    el.style.transformStyle = "preserve-3d";
    const parts = [`perspective(${perspective}px)`];
    if (Math.abs(tx) > 0.05 || Math.abs(ty) > 0.05 || Math.abs(z) > 0.05) {
      parts.push(`translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, ${z.toFixed(2)}px)`);
    }
    if (Math.abs(scale - 1) > 0.0005) parts.push(`scale(${scale.toFixed(4)})`);
    if (Math.abs(rx) > 0.02) parts.push(`rotateX(${rx.toFixed(2)}deg)`);
    if (Math.abs(ry) > 0.02) parts.push(`rotateY(${ry.toFixed(2)}deg)`);
    if (Math.abs(rz) > 0.02) parts.push(`rotateZ(${rz.toFixed(2)}deg)`);
    el.style.transform = parts.join(" ");
    if (Math.abs(blurX) > 0.25 || Math.abs(blurY) > 0.25) {
      optics.directionalBlur(el, blurX, blurY);
    } else if (el.dataset.oilDirBlurActive === "1") {
      optics.directionalBlur(el, 0, 0);
    }
  }

  function sampleTrack(keyframes, t, opts = null) {
    if (!keyframes || keyframes.length === 0) return {};
    if (opts && opts.smooth) {
      const pose = sampleTrackSmooth(keyframes, t, opts.smooth);
      if (opts.kicks && opts.kicks.length) pose.scale = applyZoomKicks(pose.scale ?? 1, t, opts.kicks);
      return pose;
    }
    let out;
    if (t <= keyframes[0].t) {
      out = { perspective: keyframes[0].perspective ?? 1800, rx: 0, ry: 0, rz: 0, tx: 0, ty: 0, z: 0, scale: 1, ...keyframes[0], vx: 0, vy: 0, vz: 0 };
    } else if (t >= keyframes[keyframes.length - 1].t) {
      const last = keyframes[keyframes.length - 1];
      out = { perspective: last.perspective ?? 1800, rx: 0, ry: 0, rz: 0, tx: 0, ty: 0, z: 0, scale: 1, ...last, vx: 0, vy: 0, vz: 0 };
    } else {
      let k0 = keyframes[0], k1 = keyframes[1];
      for (let i = 0; i < keyframes.length - 1; i++) {
        if (t >= keyframes[i].t && t <= keyframes[i + 1].t) {
          k0 = keyframes[i];
          k1 = keyframes[i + 1];
          break;
        }
      }
      const span = Math.max(0.001, k1.t - k0.t);
      const u = clamp((t - k0.t) / span);
      const fn = ease[k1.ease || "crispStop"] || ease.crispStop;
      const p = fn(u);
      const eps = 0.015;
      const uA = clamp(u - eps);
      const uB = clamp(u + eps);
      const dp = (fn(uB) - fn(uA)) / Math.max(0.0001, (uB - uA) * span);

      const fields = ["rx", "ry", "rz", "tx", "ty", "z", "scale"];
      out = { perspective: k1.perspective ?? k0.perspective ?? 1800 };
      for (const f of fields) {
        const a = k0[f] ?? (f === "scale" ? 1 : 0);
        const b = k1[f] ?? (f === "scale" ? 1 : 0);
        out[f] = f === "scale" ? lnLerp(a, b, p) : lerp(a, b, p);
      }
      out.vx = ((k1.tx ?? 0) - (k0.tx ?? 0)) * dp;
      out.vy = ((k1.ty ?? 0) - (k0.ty ?? 0)) * dp;
      out.vz = ((k1.z ?? 0) - (k0.z ?? 0)) * dp;
    }
    if (opts && opts.kicks && opts.kicks.length) {
      out.scale = applyZoomKicks(out.scale ?? 1, t, opts.kicks);
    }
    return out;
  }

  const _trackSpringCache = new WeakMap();
  function sampleTrackSmooth(keyframes, t, smoothOpts) {
    const cfg = typeof smoothOpts === "object" && smoothOpts ? smoothOpts : {};
    const key = `${cfg.hz ?? 4.6}|${cfg.zeta ?? 0.88}|${cfg.zetaBack ?? 0.76}|${cfg.lead ?? 0.065}`;
    let map = _trackSpringCache.get(keyframes);
    if (!map) {
      map = new Map();
      _trackSpringCache.set(keyframes, map);
    }
    let ch = map.get(key);
    if (!ch) {
      const t0 = Math.min(0, keyframes[0]?.t ?? 0);
      const t1 = Math.max(window.DURATION || 20, (keyframes[keyframes.length - 1]?.t ?? 16) + 2);
      const fields = ["rx", "ry", "rz", "tx", "ty", "z"];
      ch = {};
      for (const f of fields) {
        ch[f] = createFollower((s) => sampleTrack(keyframes, s)[f] ?? 0, t0, t1, cfg);
      }
      ch.lnScale = createFollower((s) => Math.log(Math.max(0.05, sampleTrack(keyframes, s).scale ?? 1)), t0, t1, cfg);
      map.set(key, ch);
    }
    const base = sampleTrack(keyframes, t);
    const eps = 1 / 120;
    const tx = ch.tx(t), ty = ch.ty(t), z = ch.z(t);
    return {
      perspective: base.perspective ?? 1800,
      rx: ch.rx(t),
      ry: ch.ry(t),
      rz: ch.rz(t),
      tx,
      ty,
      z,
      scale: Math.exp(ch.lnScale(t)),
      vx: (ch.tx(t + eps) - ch.tx(t - eps)) / (2 * eps),
      vy: (ch.ty(t + eps) - ch.ty(t - eps)) / (2 * eps),
      vz: (ch.z(t + eps) - ch.z(t - eps)) / (2 * eps),
    };
  }

  function applyTrack(el, keyframes, t, { autoBlur = false, project, fps=global.__OIL_FPS__??60, shutterRatio=0.5, cuts=[], maxBlur = 8, smooth = false, kicks = null } = {}) {
    const pose = sampleTrack(keyframes, t, { smooth, kicks });
    if (autoBlur) {
      const trajectory=project ?? (s=>{
        const p=sampleTrack(keyframes,s,{smooth,kicks});
        return {x:p.tx??0,y:p.ty??0};
      });
      const exp=OilKit.exposure(trajectory,t,{fps,shutterRatio,cuts});
      const k=exp.length/Math.sqrt(12)/(exp.speed||1);
      pose.blurX=Math.min(maxBlur,Math.abs(exp.vx)*k);
      pose.blurY=Math.min(maxBlur,Math.abs(exp.vy)*k);
    }
    applyPose(el, pose);
    return pose;
  }

  function crashZoom(el, t, startT, dur = 0.42, { fromScale = 1.0, toScale = 1.65, rx = 0, ry = 0, tx = 0, ty = 0 } = {}) {
    const u = clamp((t - startT) / Math.max(0.01, dur));
    const p = ease.aeWhip(u);
    applyPose(el, {
      scale: lnLerp(fromScale, toScale, p),
      rx: lerp(0, rx, p),
      ry: lerp(0, ry, p),
      tx: lerp(0, tx, p),
      ty: lerp(0, ty, p),
    });
  }

  function resolveEl(worldEl, sel) {
    if (!sel) return null;
    if (typeof sel !== "string") return sel;
    return worldEl.querySelector(sel) || document.querySelector(sel);
  }

  function unionBoxes(boxes) {
    if (!boxes.length) return null;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const b of boxes) {
      if (b.w <= 0 && b.h <= 0) continue;
      if (b.x < x0) x0 = b.x;
      if (b.y < y0) y0 = b.y;
      if (b.x + b.w > x1) x1 = b.x + b.w;
      if (b.y + b.h > y1) y1 = b.y + b.h;
    }
    if (!Number.isFinite(x0)) return null;
    return { x: x0, y: y0, w: Math.max(1, x1 - x0), h: Math.max(1, y1 - y0) };
  }

  function normalizeSafe(s) {
    if (!s) return { top: 0, right: 0, bottom: 0, left: 0 };
    if (Array.isArray(s)) return { top: s[0] || 0, right: s[1] || 0, bottom: s[2] || 0, left: s[3] || 0 };
    return { top: s.top || 0, right: s.right || 0, bottom: s.bottom || 0, left: s.left || 0 };
  }

  function createWorldCamera(worldTarget, opts = {}) {
    const worldEl = typeof worldTarget === "string" ? document.querySelector(worldTarget) : worldTarget;
    if (!worldEl) throw new Error("createWorldCamera: world element not found");
    const shots = [];
    const shakes = [];
    const kicks = [];
    const defaultSafe = normalizeSafe(opts.safe);
    const defaultBounds = opts.bounds ?? "world";
    const defaultPerspective = opts.perspective ?? 1800;
    let smoothOpts = opts.smooth ?? false;
    let springChannels = null;

    // Must be called when worldEl.style.transform === "none"
    function boxInWorld(el, wr, sx, sy) {
      const er = el.getBoundingClientRect();
      return {
        x: (er.left - wr.left) / sx,
        y: (er.top - wr.top) / sy,
        w: er.width / sx,
        h: er.height / sy,
      };
    }

    function measureTarget(spec, wr, ww, wh, sx, sy) {
      if (spec === "all") return { x: 0, y: 0, w: ww, h: wh };
      if (spec === "content") {
        const boxes = [];
        for (const ch of worldEl.children) {
          if (ch.dataset && ch.dataset.cameraIgnore === "1") continue;
          boxes.push(boxInWorld(ch, wr, sx, sy));
        }
        return unionBoxes(boxes) || { x: 0, y: 0, w: ww, h: wh };
      }
      if (spec && typeof spec === "object" && !Array.isArray(spec) && "x" in spec) {
        return {w:0,h:0,...spec};
      }
      const list = Array.isArray(spec) ? spec : [spec];
      const boxes = [];
      for (const item of list) {
        if (typeof item === "string") {
          const matched = worldEl.querySelectorAll(item);
          if (matched.length > 0) {
            matched.forEach((m) => boxes.push(boxInWorld(m, wr, sx, sy)));
          } else {
            const single = resolveEl(worldEl, item);
            if (single) boxes.push(boxInWorld(single, wr, sx, sy));
          }
        } else if (item && item.nodeType === 1) {
          boxes.push(boxInWorld(item, wr, sx, sy));
        }
      }
      return unionBoxes(boxes) || { x: ww * 0.5 - 200, y: wh * 0.5 - 120, w: 400, h: 240 };
    }

    function solveShot(s, wr, ww, wh, sx, sy) {
      const W = window.__OIL_W__ || window.innerWidth || 1920;
      const H = window.__OIL_H__ || window.innerHeight || 1080;
      const safe = s.safe ? normalizeSafe(s.safe) : defaultSafe;
      const availW = Math.max(120, W - safe.left - safe.right);
      const availH = Math.max(120, H - safe.top - safe.bottom);
      const pad = s.padding ?? 72;
      const padArr = Array.isArray(pad) ? pad : [pad, pad, pad, pad];
      const innerW = Math.max(80, availW - padArr[1] - padArr[3]);
      const innerH = Math.max(80, availH - padArr[0] - padArr[2]);
      const off = s.offset || [0, 0];

      let cx = ww * 0.5;
      let cy = wh * 0.5;
      let zoom = s.zoom ?? 1;

      if (s.fit != null) {
        const box = measureTarget(s.fit, wr, ww, wh, sx, sy);
        cx = box.x + box.w * 0.5 + off[0];
        cy = box.y + box.h * 0.5 + off[1];
        const fitZ = Math.min(innerW / Math.max(20, box.w), innerH / Math.max(20, box.h));
        zoom = fitZ * (s.zoom ?? 1);
      } else if (s.follow != null || s.center != null) {
        const box = measureTarget(s.follow ?? s.center, wr, ww, wh, sx, sy);
        cx = box.x + box.w * 0.5 + off[0];
        cy = box.y + box.h * 0.5 + off[1];
        zoom = s.zoom ?? 1.4;
      }

      const minZ = s.minZoom ?? 0.35;
      const maxZ = s.maxZoom ?? 3.6;
      zoom = clamp(zoom, minZ, maxZ);

      const viewCenterX = safe.left + availW * 0.5;
      const viewCenterY = safe.top + availH * 0.5;

      // Exact asymmetric safe-zone bounds clamping: prevents exposing viewport edges even when safe is asymmetric
      const bounds = s.bounds !== undefined ? s.bounds : defaultBounds;
      if (bounds === "world") {
        const minCx = viewCenterX / zoom;
        const maxCx = ww - (W - viewCenterX) / zoom;
        if (maxCx >= minCx) cx = clamp(cx, minCx, maxCx);
        else cx = ww * 0.5;

        const minCy = viewCenterY / zoom;
        const maxCy = wh - (H - viewCenterY) / zoom;
        if (maxCy >= minCy) cy = clamp(cy, minCy, maxCy);
        else cy = wh * 0.5;
      }

      return {
        cx,
        cy,
        zoom,
        rx: s.rx ?? 0,
        ry: s.ry ?? 0,
        rz: s.rz ?? 0,
        viewCenterX,
        viewCenterY,
      };
    }

    let lastState = null;

    const api = {
      follow(target, cfg={}) {
        if (cfg.smooth !== undefined) smoothOpts=cfg.smooth;
        return api.shot(cfg.at ?? 0,{...cfg,follow:target});
      },
      by(arrival, cfg={}) {
        const prev=shots.at(-1);
        const start=prev ? prev.at+(shots.length===1?0:prev.duration) : 0;
        const duration=cfg.duration ?? (arrival-start);
        if(duration<0) throw new RangeError("Camera arrivals must be ordered");
        return api.shot(arrival-duration,{...cfg,duration});
      },
      preflight(times=shots.flatMap(s=>[s.at,s.at+s.duration/2,s.at+s.duration])) {
        const saved=lastState, css=worldEl.style.cssText;
        try { return times.filter(t=>api.render(t)?.coverageRisk); }
        finally { if(saved) api.render(saved.t); else {worldEl.style.cssText=css; lastState=null;} }
      },
      shot(atSec, cfg = {}) {
        shots.push({at:Number(atSec),...cfg,duration:cfg.duration??.56,ease:cfg.ease||(ease.studioWhip?"studioWhip":"aeWhip")});
        shots.sort((a, b) => a.at - b.at);
        springChannels = null;
        return api;
      },
      exportTransitionCues({includeInitial=false}={}){
        return shots.flatMap(({at,duration,follow},i)=>{
          const dur=Math.min(duration,(shots[i+1]?.at??Infinity)-at);
          return (i||includeInitial)&&dur>0?[{t:at,dur,kind:follow?"follow":"shot"}]:[];
        });
      },
      shake(atSec, { amount = 12, duration = 0.32 } = {}) {
        shakes.push({ at: Number(atSec), amount, duration });
        return api;
      },
      kick(atSec, { depth = 0.026, hz = 4.3, decay = 0.1, duration = 0.45 } = {}) {
        kicks.push({ at: Number(atSec), depth, hz, decay, duration });
        return api;
      },
      state() {
        return lastState;
      },
      render(t) {
        if (!shots.length) return null;
        const W = window.__OIL_W__ || window.innerWidth || 1920;
        const H = window.__OIL_H__ || window.innerHeight || 1080;

        // Reset worldEl transform cleanly before measuring getBoundingClientRect() on all DOM/SVG/transformed children
        worldEl.style.transform = "none";
        const wr = worldEl.getBoundingClientRect();
        const ww = worldEl.offsetWidth || parseFloat(getComputedStyle(worldEl).width) || W;
        const wh = worldEl.offsetHeight || parseFloat(getComputedStyle(worldEl).height) || H;
        const sx = wr.width > 0 && ww > 0 ? wr.width / ww : 1;
        const sy = wr.height > 0 && wh > 0 ? wr.height / wh : 1;

        // Resolve DOM geometry once per render. Time functions can be sampled
        // anywhere in the spring history, independently of frame request order.
        const fixed=shots.map(s=>typeof s.follow==="function"?null:solveShot(s,wr,ww,wh,sx,sy));
        const pose=(i,time)=>fixed[i] || solveShot({...shots[i],follow:shots[i].follow(time)},wr,ww,wh,sx,sy);
        function evalRaw(time) {
          let cur=pose(0,time);
          for(let i=1;i<shots.length && shots[i].at<=time;i++) {
            const s=shots[i], prev=shots[i-1], next=shots[i+1], goal=pose(i,time);
            if(time>=s.at+s.duration){ cur=goal; continue; }
            const d=s.duration, u=clamp((time-s.at)/d), v=1-u;
            const enter=i>1 && prev.through && !prev.settle && Math.abs(prev.at+prev.duration-s.at)<1e-6;
            const exit=next && s.through && !s.settle && Math.abs(s.at+d-next.at)<1e-6;
            const before=enter && pose(i-2,time), after=exit && pose(i+1,time);
            const p=(ease[s.ease]||ease.aeWhip)(u);
            const result={};
            for(const key of Object.keys(cur)){
              const value=a=>key==="zoom"?Math.log(a[key]):a[key];
              const x=value(cur), y=value(goal);
              const m=enter ? d*(y-value(before))/(prev.duration+d) : 0;
              const n=exit ? d*(value(after)-x)/(d+next.duration) : 0;
              const z=enter||exit||s.settle ? x+(y-x)*u*u*(3-2*u)+u*v*(v*m-u*n) : lerp(x,y,p);
              result[key]=key==="zoom"?Math.exp(z):z;
            }
            cur=result;
          }
          return cur;
        }

        let cur;
        if (smoothOpts) {
          const signature=JSON.stringify([W,H,ww,wh,fixed]);
          if (springChannels?.signature!==signature) {
            const cfg = typeof smoothOpts === "object" ? smoothOpts : {};
            const cache=new Map();
            const evalStatic=time=>{
              if(!cache.has(time)) cache.set(time,evalRaw(time));
              return cache.get(time);
            };
            const tEnd = Math.max(window.DURATION || 20, shots[shots.length - 1].at + shots[shots.length - 1].duration + 2);
            springChannels = {
              signature, cx: createFollower((s) => evalStatic(s).cx, 0, tEnd, cfg),
              cy: createFollower((s) => evalStatic(s).cy, 0, tEnd, cfg),
              lnZoom: createFollower((s) => Math.log(Math.max(0.05, evalStatic(s).zoom)), 0, tEnd, cfg),
              rx: createFollower((s) => evalStatic(s).rx, 0, tEnd, cfg),
              ry: createFollower((s) => evalStatic(s).ry, 0, tEnd, cfg),
              rz: createFollower((s) => evalStatic(s).rz, 0, tEnd, cfg),
              viewCenterX: createFollower((s) => evalStatic(s).viewCenterX, 0, tEnd, cfg),
              viewCenterY: createFollower((s) => evalStatic(s).viewCenterY, 0, tEnd, cfg),
            };
          }
          cur = {
            cx: springChannels.cx(t),
            cy: springChannels.cy(t),
            zoom: Math.exp(springChannels.lnZoom(t)),
            rx: springChannels.rx(t),
            ry: springChannels.ry(t),
            rz: springChannels.rz(t),
            viewCenterX: springChannels.viewCenterX(t),
            viewCenterY: springChannels.viewCenterY(t),
          };
        } else {
          cur = evalRaw(t);
        }

        cur.zoom = applyZoomKicks(cur.zoom, t, kicks);

        let sxShake = 0, syShake = 0;
        for (const sh of shakes) {
          const dt = t - sh.at;
          if (dt >= 0 && dt <= sh.duration) {
            const env = Math.exp(-dt * (8 / Math.max(0.1, sh.duration)));
            sxShake += Math.sin(dt * 95) * sh.amount * env;
            syShake += Math.cos(dt * 127) * sh.amount * 0.72 * env;
          }
        }

        // Pivot 3D rotations & zoom cleanly around focal point (cx, cy) at screen (viewCenterX, viewCenterY)
        worldEl.style.transformOrigin = "0 0";
        const flat = Math.abs(cur.rx) <= 0.02 && Math.abs(cur.ry) <= 0.02 && Math.abs(cur.rz) <= 0.02;
        worldEl.style.transformStyle = flat ? "flat" : "preserve-3d";
        const parts = flat ? [
          `translate(${(cur.viewCenterX + sxShake).toFixed(2)}px, ${(cur.viewCenterY + syShake).toFixed(2)}px)`,
        ] : [
          `perspective(${defaultPerspective}px)`,
          `translate3d(${(cur.viewCenterX + sxShake).toFixed(2)}px, ${(cur.viewCenterY + syShake).toFixed(2)}px, 0)`,
        ];
        if (Math.abs(cur.rx) > 0.02) parts.push(`rotateX(${cur.rx.toFixed(2)}deg)`);
        if (Math.abs(cur.ry) > 0.02) parts.push(`rotateY(${cur.ry.toFixed(2)}deg)`);
        if (Math.abs(cur.rz) > 0.02) parts.push(`rotateZ(${cur.rz.toFixed(2)}deg)`);
        parts.push(`scale(${cur.zoom.toFixed(5)})`);
        parts.push(flat ? `translate(${(-cur.cx).toFixed(2)}px, ${(-cur.cy).toFixed(2)}px)` : `translate3d(${(-cur.cx).toFixed(2)}px, ${(-cur.cy).toFixed(2)}px, 0)`);
        worldEl.style.transform = parts.join(" ");

        const parent = worldEl.parentElement;
        const deltaX = cur.cx - ww * 0.5;
        const deltaY = cur.cy - wh * 0.5;
        if (parent) {
          parent.querySelectorAll("[data-parallax]").forEach((pEl) => {
            if (pEl === worldEl) return;
            const k = Number(pEl.dataset.parallax);
            if (!Number.isFinite(k)) return;
            const isInside = worldEl.contains(pEl);
            const px = isInside ? -deltaX * (k - 1) : -deltaX * k * cur.zoom;
            const py = isInside ? -deltaY * (k - 1) : -deltaY * k * cur.zoom;
            pEl.style.translate = `${px.toFixed(1)}px ${py.toFixed(1)}px`;
          });
        }

        lastState = {
          t, x: cur.cx,
          y: cur.cy,
          zoom: cur.zoom,
          view: {
            x: cur.cx - cur.viewCenterX / cur.zoom,
            y: cur.cy - cur.viewCenterY / cur.zoom,
            w: W / cur.zoom,
            h: H / cur.zoom,
          },
        };
        const v=lastState.view;
        const box=opts.coverage ?? {x:0,y:0,w:ww,h:wh};
        lastState.coverageRisk=v.x<box.x || v.y<box.y || v.x+v.w>box.x+box.w || v.y+v.h>box.y+box.h;
        return lastState;
      },
    };

    return api;
  }

  // Pure numeric helper exported for Three.js / p5.js / custom 3D cameras to share identical tactile zoom-kick physics
  function evalKicks(t, kicks) {
    return applyZoomKicks(1, t, kicks);
  }

  // Pure math 3D-to-2D stage projection helper (works with Three.js Vector3/Camera or any {x,y,z} + project(cam))
  function project3DToStage(vec3, threeCamera, W = null, H = null) {
    const stageW = W || window.__OIL_W__ || window.innerWidth || 1920;
    const stageH = H || window.__OIL_H__ || window.innerHeight || 1080;
    if (!vec3 || !threeCamera || typeof vec3.clone !== "function" || typeof vec3.project !== "function") {
      return { x: stageW * 0.5, y: stageH * 0.5, inFront: false, visible: false, ndcZ: 2 };
    }
    if (typeof threeCamera.updateMatrixWorld === "function") threeCamera.updateMatrixWorld();
    const p = vec3.clone().project(threeCamera);
    const finite = Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z);
    const inFront = finite && p.z >= -1 && p.z <= 1;
    const visible = inFront && Math.abs(p.x) <= 1 && Math.abs(p.y) <= 1;
    return {
      x: finite ? (p.x * 0.5 + 0.5) * stageW : stageW * 0.5,
      y: finite ? (-p.y * 0.5 + 0.5) * stageH : stageH * 0.5,
      ndcZ: p.z,
      inFront,
      visible,
    };
  }

  OilKit.camera = { exposure:OilKit.exposure, applyPose, sampleTrack, applyTrack, crashZoom, createWorldCamera, createFollower, evalKicks, project3DToStage };
})(window);

;
// ---- canvas-kit.js ----
// Screen units are CSS pixels. Timeline queries never depend on the last rendered frame.
(function(root){
  "use strict";
  const target=x=>typeof x==="string"?document.querySelector(x):x;
  const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x));
  const mix=(a,b,u)=>a+(b-a)*u;
  const smooth=u=>u*u*(3-2*u);
  const quintic=u=>u**3*(10+u*(-15+6*u));
  // Contact is in project seconds. All other markers are signed offsets from it.
  function createPhaseTimeline({contact,approach=0,readable=0,settle=readable}){
    const times={approach:contact+approach,contact,readable:contact+readable,settle:contact+settle};
    if(![approach,readable,settle,...Object.values(times)].every(Number.isFinite)||approach>0||readable<0||settle<readable)
      throw RangeError("Expected ordered phase times around contact");
    function progress(t,from="approach",to="settle"){
      if(!Number.isFinite(t)||!Object.hasOwn(times,from)||!Object.hasOwn(times,to)||times[from]>times[to])
        throw RangeError("Invalid phase interval");
      const a=times[from],b=times[to];
      return a===b?Number(t>=a):clamp((t-a)/(b-a));
    }
    return Object.freeze({...times,progress});
  }
  if(typeof window==="undefined"&&typeof module!=="undefined"){
    module.exports={createPhaseTimeline};
    return;
  }
  function resolveCurve(name,fallback){
    if(typeof name==="function")return name;
    if(name==="linear")return u=>u;
    if(name==="quintic")return quintic;
    if(name==="smooth")return smooth;
    const curve=Object.hasOwn(root.OilKit?.ease??{},name)?root.OilKit.ease[name]:null;
    if(typeof curve==="function")return curve;
    if(name==="expoOut")return u=>(1-2**(-10*u))/(1-2**-10);
    return fallback;
  }
  const pop=u=>1+(u-1)**2*(2.3*(u-1)+1.3);
  const ease01=u=>smooth(clamp(u));
  function cameraDrift(t, {
    amp = 1,
    x = 4.2,
    y = 3.1,
    zoom = 0.007,
    yaw = 0.55,
    pitch = 0.38,
    roll = 0.22,
    freq = 1,
    duration = 0,
    loop = false,
  } = {}) {
    if (!amp || !Number.isFinite(t)) return { x: 0, y: 0, zoom: 0, yaw: 0, pitch: 0, roll: 0 };
    const env = loop && duration > 0
      ? ease01(t / Math.min(0.6, duration * 0.25)) *
        ease01((duration - t) / Math.min(0.6, duration * 0.25))
      : 1;
    const a = amp * env;
    const s = (f1, f2, f3, p1, p2, p3) =>
      0.52 * Math.sin(2 * Math.PI * f1 * freq * t + p1) +
      0.31 * Math.sin(2 * Math.PI * f2 * freq * t + p2) +
      0.17 * Math.sin(2 * Math.PI * f3 * freq * t + p3);
    return {
      x: a * x * s(0.17, 0.31, 0.53, 0.4, 1.9, 3.7),
      y: a * y * s(0.19, 0.37, 0.61, 1.1, 2.8, 4.9),
      zoom: a * zoom * s(0.13, 0.29, 0.47, 2.2, 0.7, 5.1),
      yaw: a * yaw * s(0.15, 0.33, 0.57, 0.9, 3.3, 1.5),
      pitch: a * pitch * s(0.18, 0.35, 0.59, 2.7, 1.2, 4.2),
      roll: a * roll * s(0.14, 0.27, 0.49, 1.6, 4.1, 0.3),
    };
  }
  function studioTilt({ enter, exit, yaw = 0, pitch = 0, roll = 0, timing = "symmetric" }) {
    const valid = pair => Array.isArray(pair) && pair.length === 2 &&
      pair.every(Number.isFinite) && pair[0] < pair[1];
    if ((!enter && !exit) || (enter !== undefined && !valid(enter)) ||
      (exit !== undefined && !valid(exit)) || (enter && exit && enter[1] > exit[0]) ||
      ![yaw, pitch, roll].every(v => Number.isFinite(v) && Math.abs(v) < 90) ||
      !["symmetric", "snap", "settle"].includes(timing))
      throw RangeError("invalid studio tilt");
    const curve = timing==="symmetric" ? quintic : timing==="snap" ? u=>1-(1-u)**5 : u=>1-(1-u)**3;
    const progress = (time, [a, b]) => curve(clamp((time - a) / (b - a)));
    return time => {
      let weight;
      if (enter && time < enter[1]) weight = 1 - progress(time, enter);
      else if (exit && time > exit[0]) weight = progress(time, exit);
      else return { yaw: 0, pitch: 0, roll: 0 };
      return { yaw: yaw * weight, pitch: pitch * weight, roll: roll * weight };
    };
  }
  function applyStudioTilt(el, {yaw=0,pitch=0,roll=0}, perspectivePx=1400){
    if(![yaw,pitch,roll,perspectivePx].every(Number.isFinite)||perspectivePx<=0)throw RangeError("Invalid tilt pose");
    const transform=Math.max(Math.abs(yaw),Math.abs(pitch),Math.abs(roll))<=.02 ?
      "none" : "perspective("+perspectivePx+"px) rotateY("+yaw+"deg) rotateX("+pitch+"deg) rotateZ("+roll+"deg)";
    target(el).style.transform=transform;
    return transform;
  }
  function pikoAngle(vx,vy,hand){
    const limit=mix(10,18,hand);
    const horizontal=Math.tanh(vx/1500),vertical=Math.tanh(vy/2400)*(1-Math.abs(horizontal));
    return -limit*(horizontal+vertical);
  }
  const pointer =
    "M0 0 L4 68 Q4 73 8 70 L23 54 L38 82 Q39 84 42 83 L54 76 Q56 75 55 73 L40 46 L63 46 Q68 46 64 42 Z";
  const fist =
    "M-25 9 V-12 Q-17 -26 -10 -12 V-2 V-19 Q-2 -32 6 -19 V-4 V-15 Q15 -26 22 -13 V0 V-6 Q31 -17 37 -4 V16 Q37 27 23 44 H-6 Q-14 39 -32 20 C-46 5 -38 -3 -25 9 Z";
  function drawPikoCursor(
    ctx,
    {
      x = 0,
      y = 0,
      vx = 0,
      vy = 0,
      type = "arrow",
      opacity = 1,
      hand = type==="grab" || type==="hand-grab",
      handMix = hand ? 1 : 0,
      beamMix = type === "ibeam" ? 1 : 0,
      press = 0,
      clickAge,
      rings = clickAge==null ? [] : [{x,y,age:clickAge}],
      accent = "#00C4FF",
      size = 1,
    },
  ) {
    ctx.save();
    for (const r of rings) {
      if(!(r.age>=0 && r.age<.30))continue;
      ctx.save();
      ctx.translate(r.x??x, r.y??y);
      const u = r.age / .30;
      ctx.globalAlpha *= 1 - u;
      ctx.lineWidth = 2.8 * (1 - u) + .7;
      ctx.strokeStyle = "#090a0c";
      ctx.beginPath();
      ctx.arc(0, 0, 6 + 28 * Math.sqrt(u), 0, 7);
      ctx.stroke();
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2 * (1 - u) + 1;
      for (let i = 0; i < 6; i++) {
        ctx.rotate(Math.PI / 3);
        ctx.beginPath();
        ctx.moveTo(10 + 28 * Math.sqrt(u), 0);
        ctx.lineTo(10 + 28 * Math.sqrt(u) + 10 * (1 - u), 0);
        ctx.stroke();
      }
      ctx.restore();
    }
    ctx.translate(x, y);
    ctx.globalAlpha *= opacity;
    if (beamMix > 0) {
      ctx.save();
      ctx.globalAlpha *= beamMix;
      ctx.scale(size, size);
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(0, -26);
      ctx.lineTo(0, 26);
      for (const d of [-1, 1]) {
        ctx.moveTo(-8, d * 28);
        ctx.quadraticCurveTo(0, d * 24, 8, d * 28);
      }
      for (const [width, color] of [[6, "white"], [2.6, "#070809"]]) {
        ctx.lineWidth = width;
        ctx.strokeStyle = color;
        ctx.stroke();
      }
      ctx.restore();
    }
    if (beamMix === 1) {
      ctx.restore();
      return {x,y,tiltDeg:0,scale:size};
    }
    // Let the horizontal tangent own a whip and keep vertical motion bounded.
    const angle=pikoAngle(vx,vy,handMix);
    ctx.rotate(angle*Math.PI/180);
    const s = .5 * size * (1 - 0.18 * press);
    ctx.scale(s, s);
    // The arrow tip, knuckle grip and I-beam midpoint all use the same origin.
    for (const [shape, alpha] of [[pointer, 1 - handMix], [fist, handMix]]) {
      if (!alpha || beamMix === 1) continue;
      ctx.save();
      ctx.globalAlpha *= (1 - beamMix) * alpha;
      // Light contact lift: crisp on white/paper without a dirty grey halo.
      ctx.shadowColor = "rgba(16,24,36,0.22)";
      ctx.shadowBlur = 4;
      ctx.shadowOffsetY = 2;
      const path = new Path2D(shape);
      ctx.lineJoin = "round";
      ctx.lineWidth = 7;
      ctx.strokeStyle = shape === fist ? "#070809" : "white";
      ctx.stroke(path);
      ctx.shadowColor = "transparent";
      ctx.fillStyle = shape === fist ? "white" : "#070809";
      ctx.fill(path);
      ctx.restore();
    }
    ctx.restore();
    return {x,y,tiltDeg:angle,scale:s};
  }
  function createPikoCursor(stage,opts={}){
    return createFigmaCursor(stage,{...opts,variant:"piko",size:42*(opts.size??1)});
  }
  // Unit chord plus a perpendicular quadratic offset. A table is shared by
  // translations, rotations and scales, since only the bias changes its shape.
  const arcTables=new Map(),cadence={enter:.46,move:.52,retire:.34};
  // Only ordinary OS flights use this asymmetric time law. Its two halves
  // meet with slope 15/8 and zero acceleration at q=1/3.
  function human(q){
    const h=1/3,F=r=>r**3*(20-15*r+3*r*r)/8;
    return q<=h?h*F(q/h):1-(1-h)*F((1-q)/(1-h));
  }
  function intentDuration(intent,d){
    if(intent==="enter")return clamp(.220+.040*Math.log2(1+d/60),.22,.34);
    if(intent==="retire")return clamp(.200+.035*Math.log2(1+d/60),.20,.30);
    return clamp(.150+.043*Math.log2(1+d/48),.18,.36);
  }
  function arcTable(bias){
    if(!Number.isFinite(bias))throw Error("Invalid cursor arc");
    bias=Math.abs(bias);
    if(arcTables.has(bias))return arcTables.get(bias);
    const table=new Float64Array(193),g=r=>Math.hypot(1,4*bias*(1-2*r));
    let ratio=1,left=g(0);
    for(let i=1;i<table.length;i++){
      const mid=g((i-.5)/192),right=g(i/192);
      table[i]=table[i-1]+mid/192;
      // Inverse interpolation uses the midpoint slope. Convexity bounds
      // the true slope inside each cell by the larger endpoint slope.
      ratio=Math.max(ratio,Math.max(left,right)/mid);
      left=right;
    }
    const entry={table,bound:table[192]*ratio};
    if(arcTables.size>=48)arcTables.delete(arcTables.keys().next().value);
    arcTables.set(bias,entry);
    return entry;
  }
  const arcBound=bias=>bias===0?1:arcTable(bias).bound;
  function flight(a,b,q,bias=.09,curve=quintic){
    const dx=b.x-a.x,dy=b.y-a.y;
    if(q<=0||q>=1)return {x:q<=0?a.x:b.x,y:q<=0?a.y:b.y};
    let u=clamp(curve(q));
    if(Math.hypot(dx,dy)<=90)bias=0;
    if(bias){
      const {table}=arcTable(bias),s=u*table[192];
      let lo=0,hi=192;
      while(hi-lo>1){
        const mid=(lo+hi)>>1;
        if(table[mid]<s)lo=mid;else hi=mid;
      }
      u=(lo+(s-table[lo])/(table[hi]-table[lo]))/192;
    }
    const offset=4*bias*u*(1-u);
    return {x:a.x+dx*u-dy*offset,y:a.y+dy*u+dx*offset};
  }
  // Shared velocity in pixels/sec. The bisector vanishes on a reversal and
  // harmonic speed limits the reach of a fast leg into a short, slow one.
  function connectFlights(stops){
    for(let i=1;i<stops.length-1;i++){
      const a=stops[i-1],b=stops[i],c=stops[i+1];
      if(b.via!==true||b.click||b.t<=b.start||c.t<=c.start)continue;
      const left=Math.hypot(b.x-a.x,b.y-a.y),right=Math.hypot(c.x-b.x,c.y-b.y);
      if(!left||!right)continue;
      const scale=1/((b.t-b.start)/left+(c.t-c.start)/right);
      b.tangent={x:scale*((b.x-a.x)/left+(c.x-b.x)/right),
                 y:scale*((b.y-a.y)/left+(c.y-b.y)/right)};
    }
    // Tilt and flight scale use one envelope across the entire gesture.
    for(let i=1;i<stops.length;i++){
      const a=stops[i-1],b=stops[i];
      if(!a.tangent&&!b.tangent)continue;
      b.run=a.tangent?a.run:{start:b.start,distance:0};
      b.run.end=b.t;
      b.run.distance+=Math.hypot(b.x-a.x,b.y-a.y);
    }
  }
  function sampleFlight(a,b,q){
    if(!b.run)return flight(a,b,q,b.bias,b.curve);
    // Cubic Hermite interpolation. Ordinary stops have zero endpoint velocity.
    const u=smooth(q),w=q*(1-q)*(b.t-b.start);
    const axis=k=>mix(a[k],b[k],u)+w*((1-q)*(a.tangent?.[k]??0)-q*(b.tangent?.[k]??0));
    return {x:axis("x"),y:axis("y")};
  }
  function flightVelocity(at,t){
    const a=at(t-.0001),b=at(t+.0001);
    return {vx:(b.x-a.x)*5000,vy:(b.y-a.y)*5000};
  }
  // Integrate a critically damped second-order response over a short, fixed
  // history. No previous render state, even on a backwards seek.
  function badgeOffset(at,t,p){
    let x=0,y=0,sum=0;
    for(let i=0;i<24;i++){
      const dt=(i+.5)/120,w=dt*Math.exp(-42*dt),a=at(t-dt);
      x+=w*(a.x-p.x);y+=w*(a.y-p.y);sum+=w;
    }
    return {x:x/sum,y:y/sum};
  }
  function createGrabCamera(worldTarget,opts={}){
    const el=target(worldTarget),host=el.parentElement;
    const W=opts.width??opts.stageW??opts.viewportWidth??opts.W??(host.clientWidth||root.innerWidth);
    const H=opts.height??opts.stageH??opts.viewportHeight??opts.H??(host.clientHeight||root.innerHeight);
    const w=opts.worldWidth??opts.worldW??el.offsetWidth,h=opts.worldHeight??opts.worldH??el.offsetHeight;
    if(![W,H,w,h].every(v=>Number.isFinite(v)&&v>0)) throw Error("Invalid world or viewport dimensions");
    const start={cx:w/2,cy:h/2,zoom:1,...opts.initial},track=[];
    const breath=opts.holdBreath===true ? .008 : opts.holdBreath===false ? 0 : opts.holdBreath??0;
    if(!Number.isFinite(breath)||breath<0)throw Error("Invalid holdBreath");
    const morphDur=.09;
    let cursor=null,control={};
    el.dataset.oilCamera="grab";
    function bound(p){
      let {cx,cy,zoom}=p;
      if(![cx,cy,zoom].every(Number.isFinite)||zoom<=0) throw Error("Invalid camera pose");
      if(opts.bounds==="world"){
        zoom=Math.max(zoom,W/w,H/h);
        cx=clamp(cx,W/(2*zoom),w-W/(2*zoom));
        cy=clamp(cy,H/(2*zoom),h-H/(2*zoom));
      }
      return {cx,cy,zoom};
    }
    const lerp=(a,b,u)=>({cx:mix(a.cx,b.cx,u),cy:mix(a.cy,b.cy,u),zoom:Math.exp(mix(Math.log(a.zoom),Math.log(b.zoom),u))});
    // Keep the authored preferences intact. Rebuild against the already planned
    // prefix so inserting a shot and attaching a cursor commute.
    const settle=.05;
    function rebuild(steps){
      const previous=track.splice(0);
      try{
        for(const step of steps){
          if(step.kind==="drag")planGrab(step);
          track.push(step);
        }
      }catch(error){track.splice(0,track.length,...previous);throw error}
    }
    function add(at,kind,cfg={}){
      const duration=kind==="zoom"?(cfg.dur??.78):0;
      if(![at,duration].every(Number.isFinite)||duration<0)throw Error("Invalid camera timing");
      if(kind==="drag"){
        if(!Number.isFinite(cfg.zoomDip??0)||!Number.isFinite(cfg.openDur??.07)||(cfg.openDur??.07)<0)
          throw Error("Invalid grab zoom or opening");
        cfg={...cfg,zoomDip:clamp(cfg.zoomDip??0,0,.35)};
        if(cfg.grabScreenFrom!=null)cfg.grabScreenFrom=[...cfg.grabScreenFrom];
      }
      rebuild([...track.map(s=>({...s})),{at,kind,cfg,duration}].sort((a,b)=>a.at-b.at));
      return api;
    }
    // Project the requested instant without depending on the last rendered frame.
    function findSafeGrabPoint(t,{prefX=W/2,prefY=H/2,clearancePx=28,edgeMarginPx=Math.min(68,Math.min(W,H)/5),overlayRegions=opts.overlayRegions??[],
      textClearancePx=36,avoidSelector='button,[role="button"],[data-card],[data-avoid-grab],[data-interactive],.card,.sticky,.note,.window,input,select,textarea',from}={},includeBreath=true,usable=()=>true){
      if(![t,prefX,prefY,clearancePx,textClearancePx,edgeMarginPx].every(Number.isFinite)||
         textClearancePx<0||clearancePx<0||edgeMarginPx<0||2*edgeMarginPx>Math.min(W,H))throw Error("Invalid grab search area");
      const pose=bound({...poseAt(t,includeBreath),...from}),obstacles=[];
      for(const r of overlayRegions)obstacles.push([r.x,r.y,r.x+r.width,r.y+r.height]);
      const old=el.style.cssText;
      try{
        applyPose(pose);
        const stage=host.getBoundingClientRect(),sx=host.offsetWidth/stage.width,sy=host.offsetHeight/stage.height;
        const x=v=>(v-stage.left)*sx-host.clientLeft+host.scrollLeft;
        const y=v=>(v-stage.top)*sy-host.clientTop+host.scrollTop;
        function addRect(r,edge=false,gap=clearancePx){
          if(!r.width||!r.height)return;
          const l=x(r.left),h=y(r.top),a=x(r.right),b=y(r.bottom);
          if(edge)obstacles.push([l,h,a,h],[l,b,a,b],[l,h,l,b],[a,h,a,b]);
          else obstacles.push([l,h,a,b,gap]);
        }
        function visible(node){
          if(getComputedStyle(node).visibility!=="visible")return false;
          let opacity=1;
          for(let cur=node;cur&&cur!==host;cur=cur.parentElement){
            const s=getComputedStyle(cur);
            if(s.display==="none"||(opacity*=Number(s.opacity))<=.15)return false;
          }
          return true;
        }
        const walker=document.createTreeWalker(host,NodeFilter.SHOW_TEXT),range=document.createRange();
        for(let n=walker.nextNode();n;n=walker.nextNode()){
          if(!n.data.trim()||n.parentElement.closest("[data-oil-cursor]")||!visible(n.parentElement)||getComputedStyle(n.parentElement).color==="rgba(0, 0, 0, 0)")continue;
          range.selectNodeContents(n);
          for(const r of range.getClientRects())addRect(r,false,textClearancePx);
        }
        for(const node of host.querySelectorAll("*")){
          if(node===el||node.closest("[data-oil-cursor]")||node.matches("[data-canvas-background],[data-oil-stage],.oil-stage,.oil-scene"))continue;
          const solid=node.matches('button,[role="button"],input,select,textarea')||(avoidSelector&&node.matches(avoidSelector));
          const cs=getComputedStyle(node);
          if(!solid&&!node.matches(".card,[data-card]")&&
            ![cs.borderTopWidth,cs.borderBottomWidth,cs.borderLeftWidth,cs.borderRightWidth].some(v=>parseFloat(v)>0))continue;
          if(visible(node))addRect(node.getBoundingClientRect(),!solid);
        }
      }finally{el.style.cssText=old}
      const x0=clamp(prefX,edgeMarginPx,W-edgeMarginPx),y0=clamp(prefY,edgeMarginPx,H-edgeMarginPx);
      const step=Math.max(2,Math.min(8,clearancePx/4));
      let best=null,distance=Infinity;
      function check(i,j){
        const x=x0+i*step,y=y0+j*step,d=Math.hypot(x-x0,y-y0);
        if(d>=distance||!usable(x,y)||x<edgeMarginPx||x>W-edgeMarginPx||y<edgeMarginPx||y>H-edgeMarginPx)return;
        if(obstacles.some(([l,t,r,b,gap=clearancePx])=>{
          const d=Math.hypot(x-clamp(x,l,r),y-clamp(y,t,b));
          return !d||d<gap;
        }))return;
        best={x,y};distance=d;
      }
      check(0,0);
      for(let r=1;r*step<distance&&r*step<=Math.max(W,H);r++){
        for(let i=-r;i<=r;i++){check(i,-r);check(i,r)}
        for(let i=1-r;i<r;i++){check(-r,i);check(r,i)}
      }
      if(!best)throw Error("No clear grab point within stage margins");
      return best;
    }
    function exportTransitionCues({includeInitial=true}={}){
      return track.flatMap(({at,kind,duration,grab},i)=>{
        const dur=Math.min(duration,(track[i+1]?.at??Infinity)-at);
        if(dur<=0||(!i&&!includeInitial))return [];
        // RMS screen velocity across a centered viewport includes pure lens moves.
        const n=Math.max(120,Math.ceil(dur*960)),step=dur/n;
        const radius=Math.hypot(W,H)/Math.sqrt(12);
        function speed(dt){
          const h=Math.min(1e-5,step/4),l=Math.max(0,dt-h),r=Math.min(dur,dt+h);
          const a=poseAt(at+l),b=poseAt(at+r),z=(a.zoom+b.zoom)/2;
          return Math.hypot((b.cx-a.cx)*z,(b.cy-a.cy)*z,radius*Math.log(b.zoom/a.zoom))/(r-l);
        }
        let peak=0,when=0;
        const velocities=Array.from({length:n+1},(_,j)=>{
          const v=speed(j*step);
          if(v>peak){peak=v;when=j*step}
          return v;
        });
        if(kind==="drag"&&grab<=dur&&speed(grab)>peak){peak=speed(grab);when=grab}
        const first=velocities.findIndex(v=>v>=peak*.12);
        let hi=first<0?when:Math.min(when,first*step),lo=Math.max(0,hi-step);
        for(let j=0;j<24&&hi>lo;j++){
          const mid=(lo+hi)/2;
          if(speed(mid)>=peak*.12)hi=mid;else lo=mid;
        }
        return [{t:at,motionOnsetSec:at+hi,peakVelocitySec:at+when,dur,kind}];
      });
    }
    function applyPose(state){
      el.style.transformOrigin="0 0";
      el.style.transform="translate("+W/2+"px,"+H/2+"px) scale("+state.zoom+") translate("+(-state.cx)+"px,"+(-state.cy)+"px)";
    }
    function poseAt(t,includeBreath=true){
      let pose=bound(start),cursorMode="arrow",handScreen=null,gripScale=1;
      let prevCursorMode="arrow",cursorMorph=1,holdStart=0,holdEnd=Infinity;
      function change(mode,previous,elapsed,span=morphDur){
        cursorMode=mode;
        cursorMorph=smooth(clamp(elapsed/span));
        prevCursorMode=cursorMorph<1?previous:mode;
      }
      for(let i=0;i<track.length;i++){
        const {at,kind,cfg,grab,coast,duration,k,screen,release}=track[i];
        const a=bound({...pose,...cfg.from}),b=bound({...a,...(cfg.to??cfg)});

        if(t<at){
          const open=kind==="drag"?(cfg.openDur??.07):0;
          holdEnd=at-open;
          if(open>0&&t>=holdEnd&&cursorMode!=="hand-grab"){
            const closing=Math.min(open/2,.05);
            if(t>at-closing)change("hand-grab","hand-open",t-at+closing,closing);
            else change("hand-open","arrow",t-holdEnd,Math.min(open-closing,morphDur));
            handScreen=[...screen];gripScale=1;
          }
          break;
        }
        const time=Math.min(t,track[i+1]?.at??Infinity);
        // Compare authored instants before subtraction, including fractional
        // release times whose difference can round to the previous phase.
        const dt=time===at+duration?duration:kind==="drag"&&time===at+grab?grab:time-at;
        change("arrow","arrow",morphDur);handScreen=null;gripScale=1;
        // Release may outlast the camera move. Breathing waits for both.
        const occupied=kind==="drag"?Math.max(duration,grab+release+morphDur):duration;
        holdStart=at+occupied;
        if(time>=at+occupied){pose=b;continue;}
        if(kind==="zoom"){
          const u=dt/duration;
          const progress=resolveCurve(cfg.ease??"studioWhip",quintic)(u);
          pose=bound(lerp(a,b,progress));continue;
        }
        const {f,m,limited,pull,anchor,endpoint}=track[i];
        const u=clamp((dt-settle)/pull),v=coast?clamp((dt-grab)/coast):1;
        const progress=time<at+grab?u*u*((3*f-m)+(m-2*f)*u):
          limited?f+(1-f)*smooth(v)+m*coast/pull*v*(1-v)**2:f+(1-f)*(1-(1-v)**k);
        pose=time>=at+duration?b:time<=at+settle?a:dragPose(a,b,track[i],progress,dt);
        gripScale=1-.09*smooth(clamp(dt/settle))*(1-smooth(clamp((dt-grab)/morphDur)));
        if(time<at+grab){
          change("hand-grab","hand-grab",morphDur);
          handScreen=projectAnchor(anchor,pose);
        }else if(time<at+grab+release+morphDur){
          const [x,y]=endpoint,dx=x-screen[0],dy=y-screen[1];
          const lift=14*(1-(1-clamp((dt-grab)/release))**3)/(Math.hypot(dx,dy)||1);
          if(time<at+grab+release)change("hand-open","hand-grab",dt-grab);
          else change("arrow","hand-open",dt-grab-release);
          handScreen=[x+dx*lift,y+dy*lift];
        }
      }
      // Keep breathing out of the authored poses. Fit whole cosine cycles to
      // each dwell so both endpoint zoom and velocity match the next shot.
      if(includeBreath && breath && t>holdStart && t<holdEnd && !handScreen){
        const span=holdEnd-holdStart;
        const period=Number.isFinite(span)?span/Math.max(1,Math.round(span/3)):3;
        const weight=.5-.5*Math.cos(2*Math.PI*((t-holdStart)%period)/period);
        pose=bound({...pose,zoom:pose.zoom*(1+breath*weight*smooth(clamp(span/1.5)))});
      }
      return {...pose,cursorMode,prevCursorMode,cursorMorph,handScreen,gripScale};
    }
    function sample(t){
      const pose=poseAt(t),{cx,cy,zoom}=pose;
      // Screen velocity of the world point currently at viewport center.
      const hStep=1e-5,prev=poseAt(t-hStep),next=poseAt(t+hStep);
      const stopped=(next.cx===cx&&next.cy===cy)||(prev.cx===cx&&prev.cy===cy);
      const vx=stopped?0:(prev.cx-next.cx)*zoom/(2*hStep);
      const vy=stopped?0:(prev.cy-next.cy)*zoom/(2*hStep);
      const coverageRisk=Math.min(cx,w-cx)*zoom<W/2-1e-7||Math.min(cy,h-cy)*zoom<H/2-1e-7;
      return {...pose,vx,vy,speed:Math.hypot(vx,vy),coverageRisk,worldToScreen(wx,wy){
        return [W/2+(wx-cx)*zoom,H/2+(wy-cy)*zoom];
      }};
    }
    function projectAnchor([x,y],p){
      return [W/2+(x-p.cx)*p.zoom,H/2+(y-p.cy)*p.zoom];
    }
    function dragPose(a,b,step,progress,dt){
      if(dt<=settle)return a;
      if(dt>=step.duration)return b;
      const p=lerp(a,b,progress);
      p.zoom*=1-step.cfg.zoomDip*Math.max(0,Math.sin(Math.PI*(dt-settle)/(step.duration-settle)))**2.2;
      return bound(p);
    }
    function planGrab(step){
      const {at,cfg}=step,a=bound({...poseAt(at,false),...cfg.from}),b=bound({...a,...(cfg.to??cfg)});
      const dx=b.cx-a.cx,dy=b.cy-a.cy,settings={...opts,...control,...cfg};
      const auto=cfg.grabDur==null&&cfg.coastDur==null;
      const extra=auto?clamp(.14*(Math.hypot(dx,dy)/Math.hypot(W,H)-1.5),0,.22):0;
      const g0=cfg.grabDur??(.54+extra/2),c0=cfg.coastDur??(.16+extra/2),k=cfg.coastPower??opts.coastPower??2.2;
      const p0=g0-settle,total=p0+c0;
      if(![p0,c0,k,total].every(Number.isFinite)||k<=1||c0<0)throw Error("Invalid camera timing");
      if(p0<=0)throw Error("Grab duration must exceed 50ms grip settle");
      const M=46,edge=settings.edgeMarginPx??Math.min(68,W/5,H/5),B=Math.max(M,edge);
      if(!Number.isFinite(edge)||edge<0||B>=Math.min(W,H)/2)throw Error("No usable grab area");
      const z=a.zoom,Z=Math.max(z,b.zoom),world=opts.bounds==="world";
      const minZoom=Math.max(Math.min(z,b.zoom)*(1-cfg.zoomDip),world?Math.max(W/w,H/h):0);
      // Bound both moving and stationary axes for the entire pull. In world
      // mode the center can clamp, hence the additional world-edge limits.
      function axis(S,size,center,d,c){
        const R=(S/2-M)/Z,D=Math.abs(d)*z,sign=Math.sign(d),E=Math.min(S/2-B,z*R);
        const lo=Math.max(S/2-E,world?S/2+z*(M/minZoom-center):-Infinity);
        const hi=Math.min(S/2+E,world?S/2+z*(size-M/minZoom-center):Infinity);
        if(lo>hi)throw Error("No usable grab area. Split the drag and zoom.");
        const h=S/2+sign*Math.min(E,Math.max(c*S*Math.min(1,2*D/S),.86*D+B-S/2));
        function room(x){
          const o=(x-S/2)/z;
          if(Math.abs(o)>R+1e-9||world&&minZoom*Math.min(center+o,size-center-o)<M-1e-8)return -Infinity;
          return d?(R+sign*o)/Math.abs(d):Infinity;
        }
        return {lo,hi,preferred:clamp(h,lo,hi),room};
      }
      const X=axis(W,w,a.cx,dx,.28),Y=axis(H,h,a.cy,dy,.26);
      const pref=cfg.grabScreenFrom??[X.preferred,Y.preferred];
      if(pref.length!==2||!pref.every(Number.isFinite))throw Error("Expected a finite grabScreenFrom pair");
      const capacity=(x,y)=>Math.min(X.room(x),Y.room(y));
      let screen=pref;
      if(settings.avoidCollision!==false){
        const point=findSafeGrabPoint(at,{...settings,from:a,edgeMarginPx:B,
          prefX:clamp(pref[0],X.lo,X.hi),prefY:clamp(pref[1],Y.lo,Y.hi)},false,(x,y)=>capacity(x,y)>0);
        screen=[point.x,point.y];
      }
      const A=capacity(...screen);
      const anchor=[a.cx+(screen[0]-W/2)/z,a.cy+(screen[1]-H/2)/z];
      const target=Math.max(.86,k*p0/(k*p0+2*c0));
      const f=c0?Math.min(target,Math.max(0,A)):1;
      const pull=auto?Math.min(p0,Math.max(.16,total*f/(f+.75*(1-f)))):p0;
      const grab=auto?settle+pull:g0,coast=auto?total-pull:c0;
      const m0=coast?k*(1-f)*pull/coast:0,limited=m0>2*f;
      const m=limited?Math.min(2*f,3*(1-f)*pull/coast):m0;
      const offscreen=A<=0||(!coast&&A<1-1e-10);
      const accelerates=limited&&m*coast<1.5*pull*(1-f)-1e-10;
      Object.assign(step,{screen,anchor,grab,coast,k,duration:grab+coast,pull,f,m,limited,
        offscreen,accelerates,release:Math.max(.12,.55*coast)});
      step.endpoint=projectAnchor(anchor,dragPose(a,b,step,f,grab));
    }
    function exportGrabSpans(){
      return track.flatMap((s,i)=>s.kind==="drag"?[{
        start:s.at,end:Math.min(s.at+s.grab,track[i+1]?.at??Infinity),
        anchor:[...s.anchor],zoomDip:s.cfg.zoomDip
      }]:[]);
    }
    function approachIntent(){
      const pos=control.position??[W/2,H/2],x=pos.x??pos[0],y=pos.y??pos[1];
      return x<0||x>W||y<0||y>H?"enter":"move";
    }
    const approachDuration=()=>control.approachDur??cadence[approachIntent()];
    function approachWindow(s,schedule){
      const open=s.at-(s.cfg.openDur??.07);
      const stop=(schedule?.stops??[]).filter(p=>p.t<=s.at&&p.lockUntil>p.t)
        .sort((a,b)=>b.lockUntil-a.lockUntil)[0];
      const lock=stop?.lockUntil??-Infinity;
      const start=open-approachDuration();
      const earliest=lock+approachDuration()+(s.cfg.openDur??.07);
      const conflict=start<lock-1e-9?{code:"cursor-lock-conflict",at:s.at,hard:true,earliest,
        missingMs:Math.ceil((earliest-s.at)*1000-1e-7),lockUntil:lock}:null;
      return {open,approach:approachDuration(),conflict,stop};
    }
    function diagnostics(schedule=control.schedule){
      const issues=[];
      for(const s of track){
        if(s.kind!=="drag")continue;
        const {conflict}=approachWindow(s,schedule);
        if(conflict)issues.push(conflict);
        if(s.offscreen&&!(s.cfg.allowOffscreen&&!s.coast)){
          issues.push({code:"grab-offscreen",at:s.at,point:[...s.screen],fix:"Choose a safe point, split the drag or separate zoom."});
        }
      }
      return issues;
    }
    const cursorAt=t=>cursorPose(t,control.actionAt||control.position?.cursorWorld?sample(t):poseAt(t));
    function cursorPose(t,state){
      let flightPhase=0,flightDistance=0;
      const external=control.actionAt?.(t,state)??control.position??[W/2,H/2];
      let point=external.cursorWorld?state.worldToScreen(...external.cursorWorld):
        Array.isArray(external)?external:[external.x,external.y];
      let mode=external.cursorMode??external.mode??"arrow",owned=false;
      for(const s of track){
        if(s.kind!=="drag")continue;
        const {open,approach,conflict,stop}=approachWindow(s,external.schedule??control.schedule);
        if(conflict){
          if(t>=stop.t&&t<stop.lockUntil){
            point=[stop.x,stop.y];mode="arrow";owned=true;
          }
          continue;
        }
        const end=s.at+s.grab,release=end+s.release;
        if(t>=s.at&&t<end&&state.cursorMode==="hand-grab"){
          point=state.handScreen;mode="hand-grab";owned=true;break;
        }
        const depart=control.retireDur??cadence.retire;
        if(t>=end&&t<release+depart){
          const last=s.endpoint;
          if(track.some(next=>next.at>s.at&&next.at<=t))continue;
          const lift=12*smooth(clamp((t-end)/(release-end)));
          flightPhase=clamp((t-release)/depart);
          flightDistance=Math.hypot(point[0]-last[0],point[1]-last[1]+lift);
          const pos=flight({x:last[0],y:last[1]-lift},{x:point[0],y:point[1]},flightPhase,control.arcBias??cursor.arcBias);
          point=[pos.x,pos.y];
          mode=t<release?"hand-open":"arrow";owned=true;
        }
        if(t<s.at&&t>=open-approach){
          flightPhase=approach?clamp((t-open+approach)/approach):1;
          const [x,y]=s.screen;
          flightDistance=Math.hypot(point[0]-x,point[1]-y);
          const pos=flight({x:point[0],y:point[1]},{x,y},flightPhase,control.arcBias??cursor.arcBias);
          point=[pos.x,pos.y];
          mode=t>=open?state.cursorMode:"arrow";owned=true;break;
        }
      }
      const [x,y]=point;
      const data={...(owned?{}:external),x,y,mode,opacity:owned?1:external.opacity??1};
      if(owned&&state.cursorMode===mode){
        data.prevCursorMode=state.prevCursorMode;
        data.cursorMorph=state.cursorMorph;
        data.gripScale=state.gripScale;
      }
      return {...data,flightPhase,flightDistance};
    }
    function drive(t,state){
      const data=cursorPose(t,state),{x,y,mode}=data;
      const at=cursorAt;
      if(data.flightPhase>0&&data.flightPhase<1)Object.assign(data,flightVelocity(at,t));
      if(cursor.badge&&cursor.hasTag)data.tagOffset=badgeOffset(at,t,data);
      if(control.actionAt&&(cursor.hasTag||data.flightPhase>0&&data.flightPhase<1))control.actionAt(t,state);
      if(cursor.render)cursor.render(data);
      else {cursor.setMode?.(mode,data);cursor.setPosition(x,y,data)}
      if(cursor.el){
        cursor.el.dataset.oilDragging=data.mode==="hand-grab"?"1":"0";
        cursor.el.dataset.oilLock=JSON.stringify([x,y]);
      }
    }
    const api={
      attachCursor(value,options={}){
        const oldControl=control;
        control=options;
        try{rebuild(track.map(s=>({...s})))}
        catch(error){control=oldControl;throw error}
        cursor=value;
        cursor.setMotionSource?.(()=>track.flatMap(s=>{
          if(s.kind!=="drag")return [];
          const {open,approach}=approachWindow(s,control.schedule),release=s.at+s.grab+s.release;
          const depart=control.retireDur??cadence.retire;
          return [{intent:approachIntent(),start:Math.max(0,open-approach),end:open},
            {intent:"retire",start:release,end:release+depart}].flatMap(segment=>{
              if(segment.end<=segment.start)return [];
              let best=0,peakVelocitySec;
              const at=cursorAt;
              for(let i=1;i<128;i++){
                const t=mix(segment.start,segment.end,i/128);
                const {vx,vy}=flightVelocity(at,t),speed=Math.hypot(vx,vy);
                if(speed>best){best=speed;peakVelocitySec=t}
              }
              return best>0?[{...segment,peakVelocitySec}]:[];
            });
        }));

        if(cursor.el){
          cursor.el.__oilCamera=api;
          cursor.el.dataset.oilCursor="1";
        }
        return api;
      },
      get conflicts(){return diagnostics()},
      exportGrabSpans,
      exportZoomTrace(fps=60){
        if(!Number.isFinite(fps)||fps<=0)throw Error("Invalid fps");
        const end=Math.max(root.DURATION||0,...track.map(s=>s.at+s.duration),0);
        return Array.from({length:Math.ceil(end*fps)+1},(_,i)=>({t:i/fps,zoom:poseAt(i/fps).zoom}));
      },
      sample,
      exportTransitionCues,findSafeGrabPoint,
      hold:(at,cfg)=>add(at,"hold",cfg),zoomTo:(at,cfg)=>add(at,"zoom",cfg),dragTo:(at,cfg)=>add(at,"drag",cfg),
      projectEl(elOrSelector,normX=.5,normY=.5){
        const child=typeof elOrSelector==="string"?el.querySelector(elOrSelector):elOrSelector;
        if(!child||!el.contains(child)) throw Error("Expected a world element");
        const r=child.getBoundingClientRect(),stage=host.getBoundingClientRect();
        if(!stage.width||!stage.height) throw Error("Empty camera stage");
        return {
          x:(r.left+normX*r.width-stage.left)*host.offsetWidth/stage.width-host.clientLeft+host.scrollLeft,
          y:(r.top+normY*r.height-stage.top)*host.offsetHeight/stage.height-host.clientTop+host.scrollTop
        };
      },
      render(t){
        const state=sample(t);
        applyPose(state);
        if(cursor)drive(t,state);
        if(opts.motionBlur){
          const {maxBlur=3.2,threshold=900}=opts.motionBlur;
          const radius=maxBlur*clamp((state.speed-Math.max(0,threshold))/Math.max(1,threshold));
          el.style.filter=radius>0?"blur("+radius+"px)":"none";
        }
        return state;
      },
      preflight(times=[0,...track.flatMap(s=>{
        const n=Math.max(1,Math.ceil(s.duration*60));
        return Array.from({length:n+1},(_,i)=>s.at+s.duration*i/n);
      })]){
        const risks=times.filter(t=>sample(t).coverageRisk);
        const conflicts=diagnostics();
        const advisories=track.filter(s=>s.accelerates).map(s=>({code:"grab-reacceleration",at:s.at,fix:"Split this drag."}));
        return {ok:!risks.length&&!conflicts.length,coverageRisk:!!risks.length,risks,conflicts,advisories};
      }
    };
    return api;
  }
  function svg(parent,tag,attrs){
    const el=document.createElementNS("http://www.w3.org/2000/svg",tag);
    for(const [name,value] of Object.entries(attrs)) el.setAttribute(name,value);
    target(parent).append(el);
    return el;
  }
  function box(host,style){
    const el=document.createElement("div");
    Object.assign(el.style,style);target(host).append(el);return el;
  }
  function resolveTargetPoint(elOrSelector,{rx=.5,ry=.5,host}={}){
    const node=target(elOrSelector);
    if(!node)throw Error("Missing cursor target: "+elOrSelector);
    const r=node.getBoundingClientRect();
    let x=r.left+rx*r.width,y=r.top+ry*r.height;
    const parent=target(host);
    if(parent){
      const stage=parent.getBoundingClientRect();
      if(parent===document.body&&getComputedStyle(parent).position==="static"&&getComputedStyle(parent).transform==="none"){
        x+=root.scrollX;y+=root.scrollY;
      }else{
        x=(x-stage.left)*parent.offsetWidth/stage.width-parent.clientLeft+parent.scrollLeft;
        y=(y-stage.top)*parent.offsetHeight/stage.height-parent.clientTop+parent.scrollTop;
      }
    }
    return {x,y};
  }
  /* Phosphor Icons Duotone (MIT License) — https://phosphoricons.com
   * https://github.com/phosphor-icons/core/blob/main/LICENSE
   * Copyright (c) 2023 Phosphor Icons
   *
   * Permission is hereby granted, free of charge, to any person obtaining a copy
   * of this software and associated documentation files (the "Software"), to deal
   * in the Software without restriction, including without limitation the rights
   * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
   * copies of the Software, and to permit persons to whom the Software is
   * furnished to do so, subject to the following conditions:
   *
   * The above copyright notice and this permission notice shall be included in all
   * copies or substantial portions of the Software.
   *
   * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
   * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
   * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
   * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
   * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
   * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
   * SOFTWARE.
   */
  // Original 256-unit silhouettes and outlines, anchored before scaling.
  const phosphorHands={
    pointer:[116,24,
      "M216,116v36a80,80,0,0,1-80,80c-44.18,0-55.81-24-93.32-90a20,20,0,0,1,34.64-20L96,152V44a20,20,0,0,1,40,0v56a20,20,0,0,1,40,0v16a20,20,0,0,1,40,0Z",
      "M196,88a27.86,27.86,0,0,0-13.35,3.39A28,28,0,0,0,144,74.7V44a28,28,0,0,0-56,0v80l-3.82-6.13A28,28,0,0,0,35.73,146l4.67,8.23C74.81,214.89,89.05,240,136,240a88.1,88.1,0,0,0,88-88V116A28,28,0,0,0,196,88Zm12,64a72.08,72.08,0,0,1-72,72c-37.63,0-47.84-18-81.68-77.68l-4.69-8.27,0-.05A12,12,0,0,1,54,121.61a11.88,11.88,0,0,1,6-1.6,12,12,0,0,1,10.41,6,1.76,1.76,0,0,0,.14.23l18.67,30A8,8,0,0,0,104,152V44a12,12,0,0,1,24,0v68a8,8,0,0,0,16,0V100a12,12,0,0,1,24,0v20a8,8,0,0,0,16,0v-4a12,12,0,0,1,24,0Z"],
    "hand-open":[128,128,
      "M208,116v36a80,80,0,0,1-160,0V76a20,20,0,0,1,40,0V44a20,20,0,0,1,40,0V60a20,20,0,0,1,40,0v56a20,20,0,0,1,40,0Z",
      "M188,88a27.75,27.75,0,0,0-12,2.71V60a28,28,0,0,0-41.36-24.6A28,28,0,0,0,80,44v6.71A27.75,27.75,0,0,0,68,48,28,28,0,0,0,40,76v76a88,88,0,0,0,176,0V116A28,28,0,0,0,188,88Zm12,64a72,72,0,0,1-144,0V76a12,12,0,0,1,24,0v44a8,8,0,0,0,16,0V44a12,12,0,0,1,24,0v68a8,8,0,0,0,16,0V60a12,12,0,0,1,24,0v68.67A48.08,48.08,0,0,0,120,176a8,8,0,0,0,16,0,32,32,0,0,1,32-32,8,8,0,0,0,8-8V116a12,12,0,0,1,24,0Z"],
    "hand-grab":[128,136,
      "M208,108v44a80,80,0,0,1-160,0V140a20,20,0,0,1,20-20H88V92a20,20,0,0,1,40,0,20,20,0,0,1,40,0v16a20,20,0,0,1,40,0Z",
      "M188,80a27.79,27.79,0,0,0-13.36,3.4,28,28,0,0,0-46.64-11A28,28,0,0,0,80,92v20H68a28,28,0,0,0-28,28v12a88,88,0,0,0,176,0V108A28,28,0,0,0,188,80Zm12,72a72,72,0,0,1-144,0V140a12,12,0,0,1,12-12H80v24a8,8,0,0,0,16,0V92a12,12,0,0,1,24,0v28a8,8,0,0,0,16,0V92a12,12,0,0,1,24,0v28a8,8,0,0,0,16,0V108a12,12,0,0,1,24,0Z"]
  };

  // What goes around a coloured pointer so it stands out on anything: white, or near black when the colour itself is light.
  function edgeOf(color){
    const g=document.createElement("canvas").getContext("2d");
    const read=base=>{g.fillStyle=base;g.fillStyle=color;return g.fillStyle};
    if(typeof color!=="string"||read("#000000")!==read("#ffffff"))throw Error("光标颜色看不懂："+color+"。写成 #0A66FF 这样");
    g.fillRect(0,0,1,1);const [r,q,b]=g.getImageData(0,0,1,1).data;
    return r*.299+q*.587+b*.114>178?"#0F1215":"#FFFFFF";
  }
  // The rounded pointer and the hand that goes with it: one stroke width, one white edge, one light from the upper left.
  // A 100 by 100 drawing. The arrow's tip and the middle of the fist sit at the element's own 0,0.
  const ROUND={
    arrow:{at:[7,7],body:'<path d="M11 11L87 38Q92 40 87 43L56 55Q53 56 52 59L41 88Q38 93 36 88Z"/>',shine:"M15 17L62 34"},
    // The back of the hand: it reaches into the picture, so the fingers bend away and only a row of knuckles shows.
    hand:{at:[50,48],turn:-10,body:'<path d="M26 30V48M42.4 27V48M58.8 27V48M75.2 30V48"/><path d="M26 44H75.2V57C75.2 64 64 66 58 71V86H43V72C39 70 27 68 21 61Q16.5 56 17 49L26 47Z"/>',gaps:"M34.2 19V35M50.6 19V35M67 19V35M21.2 41Q21 48 24.5 52.5"}
  };
  let rounds=0;
  // A press sends out one thin ring. Half of it is the edge colour, so it is seen on dark and on light alike. k runs 0 to 1, null hides it.
  function roundRing(color,size){
    const el=document.createElement("div");el.dataset.oilSoft="1";el.setAttribute("aria-hidden","true");
    Object.assign(el.style,{position:"absolute",left:0,top:0,width:0,height:0,zIndex:-1,display:"none"});const o=box(el,{position:"absolute",borderRadius:"50%",boxSizing:"border-box"}),edge=edgeOf(color);
    return {el,show(k,x=0,y=0){el.style.display=k==null||k<0||k>=1?"none":"";if(el.style.display)return;const r=size*(.15+.42*(1-(1-k)**2.4)),w=size*(.034-.02*k);
      el.style.transform="translate("+x.toFixed(2)+"px,"+y.toFixed(2)+"px)";Object.assign(o.style,{left:-r+"px",top:-r+"px",width:2*r+"px",height:2*r+"px",border:w.toFixed(2)+"px solid "+color,boxShadow:"0 0 0 "+(w*.8).toFixed(2)+"px "+edge,opacity:(.75*(1-k)**.8).toFixed(3)})}};
  }
  function roundArt(kind,color,size){
    if(kind==="hand")size*=1.12;const art=ROUND[kind],g="oil-round-"+ ++rounds,edge=edgeOf(color),c=document.createElement("canvas").getContext("2d");c.fillStyle=color;c.fillRect(0,0,1,1);
    const v=[...c.getImageData(0,0,1,1).data].slice(0,3),mix=(b,k)=>"rgb("+v.map(a=>Math.round(a+(b-a)*k)).join()+")",line=(paint,w)=>'<g fill="'+paint+'" stroke="'+paint+'" stroke-width="'+w+'" stroke-linejoin="round" stroke-linecap="round">'+art.body+"</g>";
    const el=document.createElement("div");Object.assign(el.style,{position:"absolute",left:0,top:0,width:0,height:0,transformOrigin:"0 0"});
    el.innerHTML='<svg data-art-mode="'+(kind==="hand"?"hand-grab":"arrow")+'" width="'+size+'" height="'+size+'" viewBox="'+-art.at[0]+' '+-art.at[1]+' 100 100" style="position:absolute;overflow:visible;left:'+-size*art.at[0]/100+"px;top:"+-size*art.at[1]/100+'px;filter:drop-shadow(0 '+size*.07+"px "+size*.085+'px rgba(20,30,60,.22))"><defs><linearGradient id="'+g+'" gradientUnits="userSpaceOnUse" x1="4" y1="4" x2="70" y2="97"'+(art.turn?' gradientTransform="rotate('+-art.turn+' 50 50)"':"")+'><stop offset="0" stop-color="'+mix(255,.38)+'"/><stop offset=".55" stop-color="'+mix(0,0)+'"/><stop offset="1" stop-color="'+mix(0,.14)+'"/></linearGradient></defs><g transform="translate('+-art.at[0]+' '+-art.at[1]+')'+(art.turn?' rotate('+art.turn+' 50 50)':"")+'">'+
      line(edge,32)+line("url(#"+g+")",14)+(art.gaps?'<path d="'+art.gaps+'" fill="none" stroke="'+edge+'" stroke-width="5.4" stroke-linecap="round"/>':"")+(art.shine?'<path d="'+art.shine+'" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width="6" stroke-linecap="round"/>':"")+"</g></svg>";
    return el;
  }
  function createOSCursor(host,opts={}){
    return createFigmaCursor(host,{variant:"macos",...opts,motionPhysics:true});
  }
  function createFigmaCursor(host,opts={}){
    const {fill=opts.color??"#2563EB",stroke="#FFFFFF",strokeWidth=2.2,size=46,tag="",variant=tag?"figma":"tailed"}=opts;
    const el=box(host,{position:"absolute",left:0,top:0,width:0,height:0,pointerEvents:"none",zIndex:String(opts.zIndex??99)});
    Object.assign(el.dataset,{oilCursor:"1",cursorVariant:variant});
    const dot=variant==="ipados-dot",pixel=variant==="classic-mac"||variant==="win95",mac=variant==="macos";
    // One colour for the arrow, the hands and the click ring. The pixel systems keep their own.
    const paintOver=(mac||variant==="piko")&&opts.color!=null?opts.color:null,edge=paintOver&&edgeOf(paintOver);
    const piko=variant==="piko",unit=dot?(opts.diameter??opts.size??34)/24:pixel?size/16:piko?size/84:size/28;
    // The diagonal pen ends at the midpoint (20.2,-20.2) of its cap.
    // Scale along its axis, not the sides of the SVG bounding box.
    const toolScale={text:size/28,pen:size*1.28/Math.hypot(20.2,20.2),crosshair:size*(36/46)/22};
    // An integer layout origin avoids independent subpixel rounding of the
    // two SVG boxes. Size, press and morph all scale around the same hotspot.
    const icon=svg(el,"svg",{width:48,height:48,viewBox:"-17 -17 48 48"});
    Object.assign(icon.style,{position:"absolute",left:"-17px",top:"-17px",transformOrigin:"17px 17px",overflow:"visible",filter:"drop-shadow(0 2px 3px #0003)"});
    // All paths use their own interaction point as the origin.
    if(!dot&&!pixel&&!mac&&!["tailed","figma","piko"].includes(variant))throw Error("Invalid cursor variant");
    const paths={
      crosshair:"M0 0 H-11 M0 0 H11 M0 0 V-11 M0 0 V11",
      pen:"M0 0 L3.4 -9.4 L15.8 -21.8 Q17.2 -23.2 18.6 -21.8 L21.8 -18.6 Q23.2 -17.2 21.8 -15.8 L9.4 -3.4 Z",
      text:"M0 -10 V10 M-4 -12 Q0 -12 0 -10 Q0 -12 4 -12 M-4 12 Q0 12 0 10 Q0 12 4 12",
      arrow:mac||variant==="tailed"?"M0 0 V22.2 L5.24 16.96 L8.04 23.73 L11.09 22.47 L8.41 16 H16 Z":"M0 0 V22.8 L7.5 15.6 H15.6 Z",
      "hand-open":"M-7 9 L-13 1 C-15 -2 -12 -4 -10 -2 Q-7.8 -.2 -7 1 L-9 -9 C-9.5 -12 -5.5 -13 -5 -10 L-3 -3 L-3 -13 C-3 -16 1 -16 1 -13 L1.5 -4 L3 -11 C3.5 -14 7.5 -13 7 -10 L6 -2 L9 -7 C11 -10 14 -8 13 -5 L10 5 Q9 9 6 11 L6 12 Q6 13 5 13 Q0 14 -5 13 Q-6 13 -6 12 Z",
      "hand-grab":"M-7 11 V9 Q-10 6 -12 1 C-14 -3 -11 -5 -9 -3 L-7 -1 V-7 C-7 -10.5 -3 -11 -2 -8 C-2 -12 3 -12 3 -8 C4 -11 8 -10 8 -6 C10 -8 13 -6 12 -2 L11 4 Q10 7 7 9 V11 Q0 12.5 -7 11 Z",
      "ew-resize":"M-10.5 0 L-5.2 -4 V-1.15 H5.2 V-4 L10.5 0 L5.2 4 V1.15 H-5.2 V4 Z",
      pointer:"M0 0 Q2.3 0 2.3 2.5 V10 C3 7 7 8 7 11 C8 9 11 10 11 13 C13 11 16 13 15 17 L13 25 Q6 27 0 25 L-7 16 C-9 13 -6 11 -4 13 L-2.3 15 V2.5 Q-2.3 0 0 0 Z"
    };
    if(piko){
      paths.arrow=pointer;paths["hand-grab"]=fist;paths.grab=fist;
      icon.style.filter="drop-shadow(0 4px 4px rgba(16,24,36,.22))";
    }
    if(pixel){
      icon.setAttribute("shape-rendering","crispEdges");
      icon.style.filter="none";
      paths.arrow="M0 0 V15 H1 V14 H2 V13 H3 V12 H4 V11 H5 V13 H6 V15 H7 V17 H10 V15 H9 V13 H8 V11 H12 V10 H11 V9 H10 V8 H9 V7 H8 V6 H7 V5 H6 V4 H5 V3 H4 V2 H3 V1 H2 V0 Z";
      paths["hand-open"]="M-4 7 V5 H-5 V3 H-6 V1 H-7 V-2 H-5 V-1 H-4 V-6 H-2 V-2 H-1 V-8 H1 V-2 H2 V-6 H4 V-1 H5 V-4 H7 V3 H6 V5 H5 V7 Z";
      paths["hand-grab"]="M-4 6 V4 H-5 V2 H-6 V-2 H-4 V-4 H-2 V-1 H-1 V-5 H1 V-1 H2 V-4 H4 V-1 H5 V-3 H7 V3 H5 V6 Z";
    }
    if(dot){
      icon.setAttribute("width",24);icon.setAttribute("height",24);icon.setAttribute("viewBox","-12 -12 24 24");
      Object.assign(icon.style,{left:"-12px",top:"-12px",transformOrigin:"12px 12px",filter:"none"});
      svg(icon,"circle",{r:11.25,stroke:"rgba(255,255,255,0.68)","stroke-width":1.5});
    }else svg(icon,"path",{fill,stroke,"stroke-width":strokeWidth,"stroke-linejoin":pixel?"miter":"round"});
    const folds={
      "hand-open":"M-3 -3 L-2.6 -.8 M1.5 -4 L1.5 -1 M6 -2 L5.5 .6",
      "hand-grab":"M-2 -8 V-3.5 Q-2 -2 -3 -2 M3 -8 V-3 Q3 -2 2 -1.6 M8 -6 L7.5 -2 Q7.4 -1 6.5 -.5",
      pointer:"M2.3 10 V14 M7 11 V15 M11 13 V16"
    };
    svg(icon,"path",{fill:"none",stroke:"#0F172A","stroke-width":1.45,"stroke-linecap":"round"});
    const ring=box(el,{position:"absolute",width:"40px",height:"40px",left:"-20px",top:"-20px",boxSizing:"border-box",border:"1px solid "+fill,boxShadow:"0 0 6px #569aff66",borderRadius:"50%"});
    const badge=box(el,{position:"absolute",left:"16px",top:"20px",whiteSpace:"nowrap",borderRadius:"999px",border:"1.5px solid "+stroke,padding:"4px 10px",font:"600 14px/1.25 system-ui",backgroundColor:fill,color:opts.tagColor??stroke,boxShadow:"0 2px 6px #0002"});
    badge.dataset.oilCursorTag="1";
    const maxTilt=dot?0:pixel?1.5:mac?2:piko?4.5:5;
    const tiltLimit=clamp(opts.maxTiltDeg??maxTilt,0,maxTilt);
    let motionSource=()=>[];
    let burst;
    if(piko){
      burst=svg(el,"svg",{width:100,height:100,viewBox:"-50 -50 100 100"});
      Object.assign(burst.style,{position:"absolute",left:"-50px",top:"-50px",overflow:"visible"});
      el.prepend(burst);
      svg(burst,"circle",{fill:"none",stroke:"#090a0c"});
      for(let i=0;i<6;i++)svg(burst,"line",{stroke:paintOver??opts.accent??"#00C4FF",transform:"rotate("+i*60+")"});
      ring.hidden=true;
    }
    const outgoing=icon.cloneNode(true);
    let sink=0,pressScale=1,gripScale=1,progress=1,rotation=0,blending=false;
    const layerTransform=(layer,visibility)=>{
      const loss=1-visibility,amount=1-(blending ? .16 : .18)*loss;
      if(layer.dataset.tool){
        const turn=blending&&layer.dataset.tool==="pen"&&loss?"rotate("+10*loss+"deg) ":"";
        return turn+"scale("+(pressScale*amount)+")";
      }
      if(layer.dataset.artMode==="pointer"&&!dot)return "translate3d(0,"+sink+"px,0) scale("+(size/28*.84*pressScale*amount)+")";
      const artScale=piko&&layer.firstChild.getAttribute("stroke-width")!=="7"?3:1;
      const pivotX=size*.16,pivotY=size*.44;
      const turn=rotation&&piko&&!opts.motionPhysics?"rotate("+rotation+"deg) ":
        rotation&&layer.dataset.artMode==="arrow"?
        "translate("+pivotX+"px,"+pivotY+"px) rotate("+rotation+"deg) translate("+(-pivotX)+"px,"+(-pivotY)+"px) ":"";
      const grip=!dot&&layer.dataset.artMode==="hand-grab"?gripScale:1;
      return turn+"scale("+(unit*artScale*pressScale*amount*grip)+")";
    };
    const savedArt=new WeakMap();
    // Posture lives on its own wrapper around the hot spot. A page that never asks for one keeps the original DOM.
    let bodyEl=null,route=null;
    function setBody(p){
      if(!p&&!bodyEl)return;
      if(!bodyEl){bodyEl=box(el,{position:"absolute",left:0,top:0,width:0,height:0,transformOrigin:"0 0"});el.insertBefore(bodyEl,icon);bodyEl.append(icon);if(outgoing.parentNode)icon.after(outgoing)}
      bodyEl.style.transform=root.OilKit.acting.matrix(p);
    }
    // Act on top of the last route given to follow. at(q,base) may take over while something is held.
    function perform(t,at){
      if(!route)return null;
      const base=q=>{const p=route.at(q);return [p.x,p.y]},A=root.OilKit.acting;
      return A.pose(at?q=>at(q,base):base,route.beats,t,{play:route.play,unit:size/58,flex:["text","pen","crosshair","hand-grab"].includes(requestedMode)?{lean:0,stretch:0}:opts.flex??A.flexOf(variant)});
    }
    let currentPenColor=opts.penColor??"#DC2626";
    function paint(icon,mode){
      if(!Object.hasOwn(paths,mode)) throw Error("Invalid cursor mode");
      icon.dataset.artMode=mode;
      if(pixel){
        icon.setAttribute("shape-rendering",mode==="pointer"?"geometricPrecision":"crispEdges");
        icon.style.filter=mode==="pointer"?"drop-shadow(0 2px 3px #0003)":"none";
      }
      const tool=Object.hasOwn(toolScale,mode);
      if(tool){
        // Keep the OS art intact during a tool switch, including the iPadOS circle.
        if(!icon.dataset.tool){
          savedArt.set(icon,[...icon.children]);
          icon.replaceChildren();
          svg(icon,"path",{stroke:"#FFFFFF","stroke-linejoin":"round","stroke-linecap":"round"});
          svg(icon,"path",{fill:"none","stroke-linecap":"round"});
        }
        icon.dataset.tool=mode;
        const ink=icon.lastElementChild,outline=ink.previousElementSibling;
        const pen=mode==="pen";
        outline.setAttribute("d",paths[mode]);
        outline.setAttribute("fill",pen?currentPenColor:"none");
        outline.setAttribute("stroke-width",pen?2.2:mode==="text"?5.2:3.6);
        // Keep the geometry transform inside the SVG. Scaling its CSS box
        // would enlarge the 2.2px pen outline along with the artwork.
        for(const part of [outline,ink]){
          part.setAttribute("transform","scale("+toolScale[mode]+")");
          part.setAttribute("vector-effect","non-scaling-stroke");
        }
        ink.setAttribute("d",pen?"M3.8 -9 L9 -3.8 M14.4 -20 L20 -14.4":paths[mode]);
        ink.setAttribute("stroke",pen?"#FFFFFF":paintOver??(mode==="text"?"#101114":"#0F172A"));
        if(paintOver)outline.setAttribute("stroke",pen?"#FFFFFF":edge);
        ink.setAttribute("stroke-width",pen?1.25:mode==="text"?2.3:1.65);
        return;
      }
      if(icon.dataset.tool){
        delete icon.dataset.tool;
        icon.replaceChildren(...savedArt.get(icon));
        savedArt.delete(icon);
      }
      const [shape,creases]=icon.children;
      if(dot)return;
      const art=(mode==="pointer"||!pixel&&!piko)&&phosphorHands[mode];
      if(art){
        const [x,y,base,outline]=art;
        shape.removeAttribute("vector-effect");
        shape.setAttribute("stroke-width",strokeWidth);
        for(const part of [shape,creases]){
          part.setAttribute("d",part===shape?base:outline);
          part.setAttribute("transform","scale(0.109375) translate("+(-x)+" "+(-y)+")");
          part.setAttribute("fill",part===shape?paintOver??"#FFFFFF":edge??"#0F172A");
          part.setAttribute("stroke","none");
        }
        return;
      }
      shape.removeAttribute("transform");
      creases.removeAttribute("transform");
      creases.setAttribute("fill","none");
      creases.setAttribute("stroke","#0F172A");
      shape.setAttribute("d",paths[mode]);
      if(pixel||mac&&mode==="arrow"){
        const inverse=variant==="win95";
        shape.setAttribute("fill",inverse?"#fff":paintOver??"#000");
        shape.setAttribute("stroke",inverse?"#000":edge??"#fff");
        shape.setAttribute("stroke-width",pixel?1:1.5);
        if(mac)shape.setAttribute("vector-effect","non-scaling-stroke");
        creases.setAttribute("d","");
        return;
      }
      shape.removeAttribute("vector-effect");
      if(piko&&(mode==="arrow"||paths[mode]===fist)){
        shape.setAttribute("fill",paintOver??(mode==="arrow"?"#070809":"white"));
        shape.setAttribute("stroke",edge??(mode==="arrow"?"white":"#070809"));
        shape.setAttribute("stroke-width",7);creases.setAttribute("d","");
        return;
      }
      const hand=Object.hasOwn(folds,mode);
      shape.setAttribute("fill",paintOver??(hand?"#FFFFFF":mode==="arrow"?fill:"#0F172A"));
      shape.setAttribute("stroke",edge??(hand?"#0F172A":mode==="arrow"?stroke:"#FFFFFF"));
      shape.setAttribute("stroke-width",hand?1.8:strokeWidth);
      creases.setAttribute("d",folds[mode]??"");
    }
    function scaleIcons(){
      icon.style.transform=layerTransform(icon,progress);
      if(outgoing.parentNode)outgoing.style.transform=layerTransform(outgoing,1-progress);
    }
    // Pass the camera sample directly as the second argument for seek-safe playback.
    const canonical=m=>m==="ibeam"||m==="i-beam"?"text":m==="hand-pointing"?"pointer":m;
    let requestedMode,modeOptions,position,toolBase;
    function setPenColor(color,{temporary=false}={}){
      if(typeof color!=="string"||!color.trim())return;
      if(!temporary)currentPenColor=color;
      // The nib and barrel share one filled silhouette, including during fade-out.
      for(const layer of [icon,outgoing]){
        if(layer.dataset.tool==="pen")layer.firstElementChild.setAttribute("fill",color);
      }
    }
    function setMode(mode,options={}){
      if(toolBase)releaseTool();
      modeOptions=options;
      gripScale=options.gripScale??1;
      if(options.penColor)currentPenColor=options.penColor;
      requestedMode=canonical(mode);
      if(requestedMode==="text"){rotation=0;el.dataset.tiltDeg="0"}
      displayMode(requestedMode,options);
    }
    function setModeBlend(fromMode,toMode,u=1){
      setMode(toMode,{prevMode:fromMode,blendU:u});
    }
    function displayMode(mode,{prevCursorMode,prevMode=prevCursorMode,cursorMorph,morphProgress=cursorMorph,morph=morphProgress??1,blendU}={}){
      const from=canonical(prevMode)??(mode==="hand-open"?"arrow":"hand-open");
      blending=blendU!=null;
      progress=from===mode?1:blending?ease01(blendU):clamp(morph);
      paint(icon,mode);
      el.dataset.cursorMode=el.dataset.mode=mode;
      icon.style.opacity=String(progress);
      if(progress<1){
        paint(outgoing,from);
        outgoing.style.opacity=String(1-progress);
        if(!outgoing.parentNode)icon.after(outgoing);
      }else outgoing.remove();
      scaleIcons();
    }
    let hover,hoverRect,baseScale=1;
    function setTargetHover(rect){
      hoverRect=rect;
      if(!rect){hover?.remove();return}
      hover??=box(el,{position:"absolute",boxSizing:"border-box",border:"1.5px solid #64748b60",background:"#64748b1a",borderRadius:"14px"});
      if(!hover.parentNode)el.prepend(hover);
      const {width,height}=rect;
      // DOMRects are viewport coordinates. Plain {x,y,width,height} uses host coordinates.
      let x=rect.x??rect.left,y=rect.y??rect.top,sx=1,sy=1;
      const parent=el.offsetParent;
      if(rect.left!=null&&parent){
        const origin=el.getBoundingClientRect(),stage=parent.getBoundingClientRect();
        sx=parent.offsetWidth/stage.width;sy=parent.offsetHeight/stage.height;
        x=(x-origin.left)*sx;y=(y-origin.top)*sy;
      }else{x-=Number(el.dataset.cursorX);y-=Number(el.dataset.cursorY)}
      Object.assign(hover.style,{width:width*sx+"px",height:height*sy+"px",left:x+"px",top:y+"px"});
    }
    function setPressed(p){
      p=clamp(p);
      if(p>0&&opts.motionPhysics){rotation=0;el.dataset.tiltDeg="0"}
      if(dot){
        p=ease01(p);
        for(const layer of [icon,outgoing])(savedArt.get(layer)?.[0]??layer.firstChild).setAttribute("fill","rgba(100,116,139,"+(.42+.17*p)+")");
      }
      sink=opts.motionPhysics&&!dot&&el.dataset.mode==="pointer"?2*p:0;
      pressScale=baseScale*(1-(dot ? .16 : piko&&el.dataset.mode!=="pointer" ? .18 : .12)*p);
      scaleIcons();
    }
    function burstInk(node){
      if(opts.burstTheme&&opts.burstTheme!=="auto")return opts.burstTheme;
      for(;node;node=node.parentElement){
        const [r,g,b,a=1]=getComputedStyle(node).backgroundColor.match(/[\d.]+/g)?.map(Number)??[];
        if(a>=.75&&b!=null)return (.2126*r+.7152*g+.0722*b)/255<.35?"light":"dark";
      }
      return "dark";
    }
    function setPosition(x,y,options={}){
      if(toolBase)releaseTool();
      position=[x,y,options];
      const {clickProgress=0,tagText=tag,opacity=1,scale=1,vx=0,vy=0,press,clickAge,clickPoint,clickTarget,flightPhase=0,flightDistance=0,clickable=opts.clickable,hoverClickable=opts.hoverClickable,tagOffset}=options;
      const u=clamp(clickProgress);
      const pointing=modeOptions?.blendU==null&&opts.motionPhysics&&opts.pointerOnClick!==false&&!dot&&!["pen","crosshair","text","pointer"].includes(requestedMode);
      const held=clickable||hoverClickable;
      if(pointing&&(held||u>0&&u<1)){
        displayMode("pointer",{prevMode:requestedMode,morph:1});
      }else if(el.dataset.mode!==requestedMode)displayMode(requestedMode,modeOptions);
      el.style.transform="translate3d("+x+"px,"+y+"px,0)";
      el.style.opacity=String(clamp(opacity));
      el.dataset.cursorX=x;el.dataset.cursorY=y;
      if(hoverRect)setTargetHover(hoverRect);
      baseScale=scale;
      if((clickAge>=0&&clickAge<=.3)||u>0&&u<1){
        const r=el.getBoundingClientRect();
        el.dataset.burstTheme=burstInk(target(clickTarget)??document.elementFromPoint(r.left+(clickPoint?.x??x)-x,r.top+(clickPoint?.y??y)-y));
      }else delete el.dataset.burstTheme;
      const light=el.dataset.burstTheme==="light";
      if(paintOver)Object.assign(ring.style,{borderWidth:"2px",boxShadow:"0 0 0 1px "+edge+",inset 0 0 0 1px "+edge});
      ring.style.borderColor=paintOver??(light?"#fff":mac||pixel?"#070809":fill);
      const moving=flightDistance>220&&flightPhase>0&&flightPhase<1&&el.dataset.mode==="arrow"&&!(press>0||clickAge>=0&&clickAge<.13);
      const weight=moving?smooth(clamp(Math.min(flightPhase,1-flightPhase)*5)):0;
      rotation=piko&&!opts.motionPhysics?pikoAngle(vx,vy,+(paths[el.dataset.mode]===fist)):
        weight?tiltLimit*smooth(clamp((flightDistance-220)/120))*weight*Math.tanh((vx+.32*vy)/820):0;
      if(weight&&opts.flightScale!=null)baseScale*=mix(1,clamp(opts.flightScale,.94,1),weight);
      el.dataset.tiltDeg=rotation;
      if(piko){
        burst.firstChild.setAttribute("stroke",paintOver??(light?"#fff":"#090a0c"));
        const age=clickAge??(u>0?u*.30:Infinity),a=clamp(age/.30),r=28*Math.sqrt(a);
        burst.style.opacity=String(age<0?0:(paintOver ? .8 : opts.motionPhysics ? .24 : 1)*(1-a));
        burst.style.transform=clickPoint?"translate("+(clickPoint.x-x)+"px,"+(clickPoint.y-y)+"px)":"none";
        burst.firstChild.setAttribute("r",(light?16:6)+r);
        burst.firstChild.setAttribute("stroke-width",2.8*(1-a)+.7);
        for(const ray of burst.querySelectorAll("line")){
          const inner=(light?20:10)+r;
          ray.setAttribute("x1",inner);ray.setAttribute("x2",inner+10*(1-a));
          ray.setAttribute("stroke-width",2*(1-a)+1);
        }
      }
      const tap=u<.16?smooth(u/.16):1-smooth(clamp((u-.16)/.45));
      setPressed(opts.motionPhysics&&el.dataset.mode==="pointer"&&(u>0||clickAge===0)?tap:press??Math.sin(Math.PI*u));
      const shift=clickPoint?"translate("+(clickPoint.x-x)+"px,"+(clickPoint.y-y)+"px) ":"";
      ring.style.transform=shift+"scale("+((light ? .8 : .35)+u)+")";
      ring.style.opacity=String((paintOver ? .8 : opts.motionPhysics ? .24 : 1)*(clickAge!=null?(1-u)**2:4*u*(1-u)**2));
      const config=typeof tagText==="object"?tagText:null;
      const label=config?config.label:tagText;
      badge.hidden=!label;badge.textContent=label||"";
      badge.style.backgroundColor=config?.color??fill;
      badge.style.color=config?.textColor??opts.tagColor??stroke;
      badge.style.transform="translate3d("+(tagOffset?.x??0)+"px,"+(tagOffset?.y??0)+"px,0)";
      badge.style.rotate="0deg";
    }
    function followFlight(points,t,options={}){
      const width=options.viewportWidth??opts.viewportWidth??el.parentElement.clientWidth;
      const height=options.viewportHeight??opts.viewportHeight??el.parentElement.clientHeight;
      const outside=p=>p.x<0||p.y<0||p.x>width||p.y>height;
      const auto=(options.autoSmooth??opts.autoSmooth)===true;
      const limit=auto?(options.maxPeakSpeed??opts.maxPeakSpeed??2600):2600;
      if(!(Number.isFinite(limit)&&limit>0))throw Error("Invalid maxPeakSpeed");
      const stops=[],conflicts=[],unverified=[],segments=[];
      const dwell=p=>Math.max(p.click ? .13 : 0,p.hold??0,p.pressDur??0,typeof p.click==="number"?p.click:0);
      const lockEnd=p=>Math.max(p.t+dwell(p),p.lockUntil??p.t);
      const spans=auto?(options.takeovers??opts.takeovers??el.__oilCamera?.exportGrabSpans?.()??[]):[];
      const host=el.parentElement,rect=auto&&host.getBoundingClientRect?.();
      const scaleX=rect?.width/host.offsetWidth||1,scaleY=rect?.height/host.offsetHeight||1;
      const projection=Math.max(scaleX,scaleY);
      let previousLock=-Infinity;
      for(const [index,item] of points.entries()){
        const a=stops.at(-1),timed=auto&&typeof item.targetAt==="function";
        const dynamic=!timed&&(item.target!=null||item.el!=null);
        const mode=item.state??item.mode??a?.mode??opts.state??opts.mode??"arrow";
        const precise=[mode,a?.mode].some(m=>["text","crosshair","hand-grab","pen"].includes(canonical(m)));
        const via=a?.via===true||item.via===true;
        const normal=!precise&&!via&&!item.cut&&!a?.drag&&!item.drag&&!item.press&&!item.release;
        const ease=item.ease??a?.ease??options.ease??opts.ease;
        const curve=normal&&(ease==null||ease==="human")?human:resolveCurve(ease,quintic);
        // Live anchors can start late too, but their motion cannot be bounded.
        const late=normal&&[human,quintic,smooth].includes(curve);
        const ordinary=late&&!dynamic&&!a?.dynamic;
        const preStop=item.preStop??0;
        if(!Number.isFinite(preStop)||preStop<0)throw Error("Invalid cursor lock");
        const pre=via||item.cut?0:preStop;
        if(item.departAt!=null&&!Number.isFinite(item.departAt))throw Error("Invalid cursor departure");
        if(item.dur!=null&&(!Number.isFinite(item.dur)||item.dur<0))throw Error("Invalid cursor duration");
        let time=item.t??a?.t??0;
        let pos=timed?item.targetAt(time):item.target!=null?resolveTargetPoint(item.target,{rx:item.rx,ry:item.ry,host:el.offsetParent}):
          item.el!=null?(item.camera??opts.camera).projectEl(item.el,item.normX,item.normY):item;
        const implicit=!!a&&item.t==null;
        const next=implicit&&points.slice(index+1).find(q=>q.t!=null);
        const latest=next?Math.max(a.t,next.t-dwell(item)):Infinity;
        if(a)previousLock=Math.max(previousLock,lockEnd(a));
        let L=a?Math.max(a.t,previousLock):time;
        if(auto&&a)L=Math.max(L,options.releaseAt??opts.releaseAt??-Infinity,a.releaseAt??-Infinity);
        let intent,distance,bias,needed,T;
        // Move implicit arrivals forward only. Re-evaluate the landing target
        // and every newly covered takeover, including at the fixed boundary.
        for(let pass=0;;pass++){
          if(![pos.x,pos.y,time].every(Number.isFinite)||a&&time<a.t)throw Error("Invalid cursor waypoint");
          intent=item.intent??options.intent??opts.intent??(outside(pos)?"retire":a&&outside(a)?"enter":"move");
          if(!Object.hasOwn(cadence,intent))throw Error("Invalid cursor intent");
          distance=a?Math.hypot(pos.x-a.x,pos.y-a.y):0;
          bias=precise||distance<=110?0:item.arcBias??options.arcBias??opts.arcBias??(late ? .028 : .09);
          const budget=late?distance*arcBound(bias)*projection*(curve===smooth?1.5:1.875)/limit:0;
          needed=ordinary?budget:0;
          T=late?Math.max(intentDuration(intent,distance),budget):cadence[intent];
          if(auto&&a)for(const span of spans)if(span.start<=time&&span.end>a.t)L=Math.max(L,span.end);
          if(!Number.isFinite(L))throw Error("Invalid cursor lock");
          if(!implicit)break;
          const departure=late?Math.max(L,item.departAt??L):L;
          const duration=Math.max(item.dur??T,auto?needed:0);
          const arrival=Math.min(latest,departure+duration+pre);
          if(arrival<=time+1e-9)break;
          if(pass===12){
            unverified.push({index,reason:"implicit arrival did not converge"});
            break;
          }
          time=arrival;
          if(timed)pos=item.targetAt(time);
        }
        const end=a?time-pre:time;
        let start=time;
        if(a){
          const spanGap=item.spanGap??options.spanGap??opts.spanGap??false;
          const preferred=late?(item.departAt??(item.dur!=null?end-item.dur:spanGap?L:end-T)):L;
          start=item.cut?time:Math.max(L,auto&&ordinary?Math.min(preferred,end-needed):preferred);
          if(auto){
            if(!ordinary)unverified.push({index,reason:"dynamic target, takeover or custom path"});
            if(!item.cut&&distance>0&&(end<=L||ordinary&&end-L<needed-1e-9)){
              const missingMs=Math.ceil((L+needed-end)*1000-1e-7);
              conflicts.push({index,at:time,hard:end<=L,missingMs,earliest:L+needed+pre,L,R:end});
            }
            const peakSpeed=ordinary&&distance>0&&end>start?limit*needed/(end-start):null;
            segments.push({index,L,R:end,start,needed,peakSpeed});
          }
        }
        stops.push({...item,x:pos.x,y:pos.y,t:time,mode,intent,start,end,dynamic,tag:item.tag??a?.tag??tag,tangent:null,run:null,bias,curve});
      }
      const schedule=auto?{segments,conflicts,unverified,maxPeakSpeed:limit,
        stops:stops.map(p=>({x:p.x,y:p.y,t:p.t,click:p.click,lockUntil:lockEnd(p)}))}:null;
      el.__oilSchedule=schedule;
      if(stops.some(p=>p.via===true))connectFlights(stops);
      const sec=options.autoRetireSec??opts.autoRetireSec??0,last=stops.at(-1);
      function at(time){
        const i=Math.max(0,stops.findLastIndex(s=>s.t<=time)),a=stops[i],b=stops[i+1];
        // An explicit zero duration can land at preStop. An inverted
        // window stays put until the fixed waypoint takes over.
        const q=b&&b.end>b.start?clamp((time-b.start)/(b.end-b.start)):Number(!!b&&b.end===b.start&&time>=b.end);
        const p=b?sampleFlight(a,b,q):{x:a.x,y:a.y};
        const run=b?.run,flightPhase=run?clamp((time-run.start)/(run.end-run.start)):q;
        const flightDistance=run?.distance??(b?Math.hypot(b.x-a.x,b.y-a.y):0);
        const retire=sec>0?ease01((time-lockEnd(last))/sec):0;
        return {x:p.x+32*retire,y:p.y+22*retire,mode:a.mode,tag:a.tag,clickable:a.clickable,hoverClickable:a.hoverClickable,flightDistance,flightPhase,retire};
      }
      motionSource=()=>stops.slice(1).flatMap((b,i)=>{
        const a=stops[i],dur=b.end-b.start;
        const conflict=conflicts.find(c=>c.index===i+1);
        if(conflict?.hard)return [{intent:b.intent,start:b.start,end:b.end,conflict}];
        if(dur<=0||a.x===b.x&&a.y===b.y)return [];
        // The human time law has an exact peak phase. Hermite and custom
        // curves still require sampling and never supply the speed bound.
        const analytic=b.curve===human&&!b.run;
        let best=-1,u=analytic?1/3:.5;
        if(!analytic)for(let j=0;j<=256;j++){
          const q=j/256,lo=clamp(q-.0001),hi=clamp(q+.0001);
          let speed;
          if(b.run){
            const l=sampleFlight(a,b,lo),r=sampleFlight(a,b,hi);
            speed=Math.hypot(r.x-l.x,r.y-l.y)/(hi-lo);
          }else speed=b.curve(hi)-b.curve(lo);
          if(speed>best){best=speed;u=q}
        }
        return [{intent:b.intent,start:b.start,end:b.end,peakVelocitySec:b.start+dur*u,...(auto?{conflict,peakSpeed:segments[i].peakSpeed}:{})}];
      });
      const act=options.act??opts.act,A=root.OilKit?.acting,acts=A&&(act||A.wants(stops));
      if(act!=null&&![true,false,"calm","story"].includes(act))throw Error("act 只有 calm 和 story");
      route=acts&&act!==false?{at,play:act==="story"?"story":"calm",beats:stops.map(s=>{A.check(s);return {t:s.t,until:s.until??(s.click?s.t+.16:lockEnd(s)),mood:s.mood,do:s.do}})}:null;
      const p=at(t),click=stops.findLast(s=>s.t<=t&&s.click),age=click?t-click.t:Infinity;
      const clickProgress=click?clamp(age/(typeof click.click==="number"?click.click:.24)):0;
      const margin=options.safeMarginPx??opts.safeMarginPx??0;
      const opacity=(1-p.retire)*(margin>0?ease01(Math.min(p.x,p.y,width-p.x,height-p.y)/margin):1);
      const velocity=p.flightPhase>0&&p.flightPhase<1?flightVelocity(at,t):{vx:0,vy:0};
      setMode(p.mode,options);
      const body=route&&options.perform!==false?perform(t):null;
      if(body){p.x=body.x;p.y=body.y}
      setBody(body);
      setPosition(p.x,p.y,{...velocity,opacity,flightPhase:p.flightPhase,flightDistance:p.flightDistance,clickable:p.clickable,hoverClickable:p.hoverClickable,clickProgress,
        tagText:p.tag,tagOffset:p.tag?body?{x:body.tag[0],y:body.tag[1]}:badgeOffset(at,t,p):null,
        clickAge:age<.30?age:undefined,clickPoint:age<.30?click:null,clickTarget:click?.target??click?.el,
        press:age<.13&&(dot||opts.pointerOnClick===false||["crosshair","pen"].includes(p.mode))?1-smooth(age/.13):0});
      return {...p,mode:el.dataset.mode,...velocity,opacity,clickProgress,tiltDeg:rotation,...(auto?{schedule,conflicts}:{})};
    }
    function follow(waypoints,t,transition){
      if(typeof waypoints==="number")[waypoints,t]=[t,waypoints];
      if(!waypoints.length) throw Error("Expected cursor waypoints");
      if(opts.motionPhysics)return followFlight(waypoints,t,transition);
      let i=0,mode=opts.mode??"arrow",label=tag,clickProgress=0,click;
      for(let j=0;j<waypoints.length;j++){
        const p=waypoints[j];
        if(p.t>t&&j>0) break;
        i=j;mode=p.mode??mode;label=p.tag??label;
        if(p.click&&p.t<=t){click=p;clickProgress=clamp((t-p.t)/(typeof p.click==="number"?p.click:.24))}
      }
      const point=p=>p.target!=null?resolveTargetPoint(p.target,{rx:p.rx,ry:p.ry,host:el.offsetParent}):p.el!=null?(p.camera??opts.camera).projectEl(p.el,p.normX,p.normY):p;
      const a=waypoints[i],b=waypoints[i+1]??a;
      const start=point(a),end=point(b);
      const q=b.t>a.t?clamp((t-a.t)/(b.t-a.t)):0;
      const curve=resolveCurve(b.ease??a.ease??transition?.ease??opts.ease,
        root.OilKit?.ease?.bezier?.(.62,0,.16,1)??quintic);
      const u=curve(q);
      const dx=end.x-start.x,dy=end.y-start.y;
      const arc=4*u*(1-u)*Math.min(.055,24/(Math.hypot(dx,dy)||1));
      const sec=transition?.autoRetireSec??opts.autoRetireSec??0;
      const retire=sec>0?ease01((t-waypoints.at(-1).t)/sec):0;
      const x=start.x+dx*u-dy*arc+32*retire,y=start.y+dy*u+dx*arc+22*retire;
      const h=.0001;
      let speed=0;
      if(b.t>a.t&&t>=a.t&&t<b.t){
        const slope=q<h?(-3*u+4*curve(q+h)-curve(q+2*h))/(2*h):
          q>1-h?(3*u-4*curve(q-h)+curve(q-2*h))/(2*h):(curve(q+h)-curve(q-h))/(2*h);
        speed=slope/(b.t-a.t);
      }
      const tangent=4*(1-2*u)*Math.min(.055,24/(Math.hypot(dx,dy)||1));
      const vx=(dx-dy*tangent)*speed,vy=(dy+dx*tangent)*speed;
      const margin=transition?.safeMarginPx??opts.safeMarginPx??0;
      const width=transition?.viewportWidth??opts.viewportWidth??el.parentElement?.clientWidth??root.innerWidth;
      const height=transition?.viewportHeight??opts.viewportHeight??el.parentElement?.clientHeight??root.innerHeight;
      const opacity=(1-retire)*(margin>0?ease01(Math.min(x,y,width-x,height-y)/margin):1);
      setMode(mode,transition);
      setPosition(x,y,{clickProgress,tagText:label,vx,vy,opacity,
        clickAge:click?t-click.t:undefined,clickPoint:click&&t-click.t<.30?point(click):undefined,
        clickTarget:click?.target??click?.el,press:click?.target?(1-ease01(clickProgress)):undefined});
      return {x,y,mode,clickProgress,opacity,vx,vy};
    }
    setMode(opts.state??opts.mode??"arrow");setPosition(0,0);
    function bindSelectionEdge(elOrSelector,progress01,{camera=opts.camera,yRatio=.55}={}){
      const u=clamp(progress01);
      let point;
      if(camera)point=camera.projectEl(elOrSelector,u,yRatio);
      else{
        point=resolveTargetPoint(elOrSelector,{rx:u,ry:yRatio,host:el.offsetParent});
      }
      setPosition(point.x,point.y);
      return point;
    }
    function render(state){
      const mode=state.state??state.mode??state.cursorMode??(state.hand?"hand-grab":state.type??opts.state??opts.mode??"arrow");
      if(piko&&state.handMix!=null)setMode("hand-grab",{prevMode:"arrow",morph:state.handMix});
      else setMode(mode,state);
      const click=state.rings?.findLast(r=>r.age>=0&&r.age<.30);
      setPosition(state.x,state.y,click?{...state,clickAge:click.age,clickPoint:{x:click.x??state.x,y:click.y??state.y}}:state);
    }
    // Keep one underlying pose across shared tools. An inactive trace may only
    // release its own overlay, never overwrite another trace or a fresh follow().
    function releaseTool(){
      const base=toolBase;
      toolBase=null;
      setMode(base.mode,base.options);
      setPosition(...base.position);
    }
    function renderTool(owner,state){
      if(!state){
        if(toolBase?.owner===owner)releaseTool();
        return;
      }
      const base=toolBase??{mode:requestedMode,shown:el.dataset.mode,options:modeOptions,position};
      toolBase=null;
      setModeBlend(state.fromMode??base.shown,state.mode,state.u);
      setPosition(state.x,state.y,{clickable:false,hoverClickable:false});
      base.owner=owner;
      toolBase=base;
    }
    // The camera retains its original approach and exit bias, independent of follow.
    return {el,badge,hasTag:!!tag,arcBias:opts.arcBias??.09,setMode,setModeBlend,setPenColor,setPosition,setBody,perform,where:q=>route&&root.OilKit.acting.route(q=>{const p=route.at(q);return [p.x,p.y]},route.beats,size/58).travel(q),setPressed,setTargetHover,follow,bindSelectionEdge,render,renderTool,
      exportSchedule:()=>el.__oilSchedule??null,exportMotionPeaks:()=>motionSource(),setMotionSource(fn){motionSource=fn}};
  }
  function draw(host,d,opts,arrow){
    const color=opts.color??opts.stroke??(arrow?"currentColor":"#FFD65C"),width=opts.strokeWidth??opts.width??(arrow?3:24);
    const group=svg(host,"g",{opacity:opts.opacity??(arrow?1:.55),fill:"none",stroke:color,"stroke-width":width,"stroke-linecap":"round","stroke-linejoin":"round"});
    const path=svg(group,"path",{d}),length=path.getTotalLength();
    path.style.strokeDasharray=length+" "+length;
    const n=opts.headSize??width*3.5;
    const head=arrow&&svg(group,"path",{d:"M"+(-n)+" "+(-n*.6)+" Q"+(-n*.3)+" 0 0 0 L"+(-n)+" "+(n*.6)});
    function setProgress(u){
      u=clamp(u);
      group.style.visibility=u?"visible":"hidden";
      path.style.strokeDashoffset=String(length*(1-u));
      if(head){
        const p=path.getPointAtLength(length*u),q=path.getPointAtLength(Math.max(0,length*u-2));
        head.setAttribute("transform","translate("+p.x+" "+p.y+") rotate("+Math.atan2(p.y-q.y,p.x-q.x)*180/Math.PI+") scale("+Math.min(1,u*length/n)+")");
      }
    }
    setProgress(0);
    return {el:group,path,setProgress,render:setProgress};
  }
  function createStickyNote(host,opts={}){
    const colors={yellow:"#FBF3D5",blue:"#E3EFFB",coral:"#F9E6EA",mint:"#E4F2EA",lilac:"#EFEAF8"};
    const {tone="yellow",rotateDeg=-3,width=220,height=190,x=0,y=0}=opts;
    const el=box(host,{position:"absolute",left:x+"px",top:y+"px",width:width+"px",minHeight:height+"px",boxSizing:"border-box",padding:"22px",whiteSpace:"pre-wrap",overflowWrap:"anywhere",
      color:opts.color??"#292524",font:opts.font??"500 22px/1.38 system-ui",backgroundColor:colors[tone]??tone,backgroundImage:"linear-gradient(174deg,#fff3,transparent 28%,transparent 84%,#0000000a)",borderRadius:"2px 2px 14px 3px / 2px 2px 6px 3px",boxShadow:"0 3px 4px #20170818, -4px 12px 14px -10px #20170855, 9px 16px 12px -13px #20170855"});
    el.dataset.card="1";el.textContent=opts.text??"";
    function setReveal(u){
      u=clamp(u);el.style.opacity=String(clamp(u*4));
      el.style.transform="rotate("+rotateDeg+"deg) scale("+(.72+.28*pop(u))+")";
    }
    setReveal(1);return {el,setReveal};
  }
  (root.OilKit||={}).createPhaseTimeline=createPhaseTimeline;
  root.OilKit.canvas=Object.freeze({edgeOf,roundArt,roundRing,studioTilt,cameraDrift,applyStudioTilt,drawPikoCursor,createPikoCursor,createGrabCamera,createFigmaCursor,createOSCursor,resolveTargetPoint,createStickyNote,
    createHighlighterBrush:(host,d,opts={})=>draw(host,d,opts,false),
    createOrganicConnector:(host,d,opts={})=>draw(host,d,opts,true)});
})(typeof window==="undefined"?globalThis:window);

;
// ---- acting.js ----
// How a pointer behaves, apart from what it looks like. Styles own the art and the route.
// This layer reads "where is it at second q" and a few beats, and answers with a posture.
// Everything is a pure function of time: seeking backwards or splitting a render changes nothing.
(function(root){
  const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v)),lerp=(a,b,k)=>a+(b-a)*k,seg=(t,a,d)=>clamp((t-a)/Math.max(1e-6,d));
  const flow=k=>{k=clamp(k);return k*k*k*(k*(6*k-15)+10)},bump=(t,a,d)=>Math.sin(Math.PI*seg(t,a,d)),wob=(s,f,d)=>s<=0?0:Math.exp(-d*s)*Math.sin(f*s);
  const spring=(s,w=20,z=.42)=>{if(s<=0)return 0;const d=w*Math.sqrt(1-z*z);return 1-Math.exp(-z*w*s)*(Math.cos(d*s)+z*w/d*Math.sin(d*s))};
  const MOODS=["unsure","stunned","curious","happy","eager"],DOS=["press","scan","glance","grab"];
  const STEP=.02,kernel=(w,z,n)=>{const d=w*Math.sqrt(1-z*z),k=Array.from({length:n},(_,i)=>Math.exp(-z*w*(i+.5)*STEP)*Math.sin(d*(i+.5)*STEP)),s=k.reduce((a,b)=>a+b);return k.map(v=>v/s)};
  // The body swings a little past and settles. The name tag only trails.
  const BODY=kernel(17,.55,20),TAG=Array.from({length:12},(_,i)=>{const s=(i+.5)*STEP;return s*Math.exp(-30*s)}),TAGSUM=TAG.reduce((a,b)=>a+b);
  const wants=beats=>beats.some(b=>b.mood||b.do);
  function check(b,who=""){
    if(b.mood!=null&&!MOODS.includes(b.mood))throw Error(`${who||"光标"}在 ${b.t} 秒的 mood 写成了 ${b.mood}，可以写 ${MOODS.join("、")}`);
    if(b.do!=null&&!DOS.includes(b.do))throw Error(`${who||"光标"}在 ${b.t} 秒的 do 写成了 ${b.do}，可以写 ${DOS.join("、")}`);
  }

  // A press or a drag pins the tip. Merely staying somewhere leaves room for a feeling.
  const beat=(s,end)=>({t:s.t,until:s.grab||typeof s.to==="function"?end(s):Math.min(end(s),s.t+(s.press||s.click?.16:.04)),mood:s.mood,do:s.do,over:s.over});
  // at(q)->[x,y] is the style's own route. beats: [{t,until,mood,do}] in order, until is when contact ends.
  // play "calm" keeps to a small lean, "story" lets it act. flex is how far this art may bend.
  // travel(q) is where the pointer is really seen, detours included.
  function route(at,beats,u=1){
    const end=b=>b.until??b.t,plans=new Map();
    // When does the route really leave for beat i, and how much idle time may a detour borrow?
    function plan(i){
      if(plans.has(i))return plans.get(i);
      const a=beats[i-1],b=beats[i],L=a?end(a):b.t-1.6,lo=Math.max(L,b.t-1.6),p1=at(b.t),p0=at(lo),far=Math.hypot(p1[0]-p0[0],p1[1]-p0[1]);
      let S=b.t,q;
      if(far>2){for(let n=1;n<=32;n++){const s=lerp(lo,b.t,n/32),p=at(s);if(Math.hypot(p[0]-p0[0],p[1]-p0[1])>Math.max(1,far*.004)){S=lerp(lo,b.t,(n-1)/32);break}}}
      const T=b.t-S,want=far<60*u?0:b.do==="scan"?.42:b.do==="glance"?.46:b.mood==="unsure"?.52:0;
      let extra=a?Math.min(want,Math.max(0,S-L-.04)):0;if(extra<.14)extra=0;
      q={L,S,T,far,p0:at(S),p1,extra,dep:S-extra,kind:extra?b.do==="scan"||b.do==="glance"?b.do:"unsure":""};
      plans.set(i,q);return q;
    }
    // Detours only spend idle time. They start where the route rests and land on the same pixel at the same second.
    function travel(q){
      const n=beats.findLastIndex(b=>b.t<=q),b=beats[n+1];
      if(!b||n>=0&&q<=end(beats[n]))return at(q);
      const p=plan(n+1);if(!p.kind||q<=p.dep)return at(q);
      const D=p.T+p.extra,k=(q-p.dep)/D;let s;
      if(p.kind==="scan"){const over=(b.over??clamp(p.far*.28,50*u,210*u))/p.far;s=k<.6?(1+over)*flow(k/.6):1+over*(1-flow(seg(k,.66,.34)))}
      else if(p.kind==="glance")s=k<.42?.4*flow(k/.42):lerp(.4,1,flow(seg(k,.62,.38)));
      else s=k<.46?.74*flow(k/.46):k<.76?.74-.05*Math.sin(Math.PI*seg(k,.46,.3)):lerp(.74,1,flow(seg(k,.76,.24)));
      const bow=Math.sin(Math.PI*clamp(s))*Math.min(30*u,p.far*.05);
      return [lerp(p.p0[0],p.p1[0],s),lerp(p.p0[1],p.p1[1],s)-bow];
    }
    return {travel,plan,end};
  }
  function pose(at,beats,t,{play="calm",flex={},unit=1,reach=1}={}){
    const {lean=30,stretch=1}=flex,A=play==="story"?1:.4,u=unit,{travel,plan,end}=route(at,beats,u);
    const n=beats.findLastIndex(b=>b.t<=t),a=beats[n],b=beats[n+1],free=!a||t>end(a),here=travel(t);
    const speed=q=>{const p=travel(q-.012),r=travel(q+.012);return [(r[0]-p[0])/.024/u,(r[1]-p[1])/.024/u]};
    let rot=0;for(let i=0;i<BODY.length;i++){const [vx,vy]=speed(t-(i+.5)*STEP);rot+=BODY[i]*Math.tanh((vx+.3*vy)/2600)}
    rot*=lean*A;
    const [vx,vy]=speed(t),v=Math.hypot(vx,vy);let sx=1,sy=1,x=0,y=0;
    const pull=clamp(v/5200)*.3*A*stretch;
    let tx=0,ty=0;for(let i=0;i<TAG.length;i++){const p=travel(t-(i+.5)*STEP);tx+=TAG[i]/TAGSUM*(p[0]-here[0]);ty+=TAG[i]/TAGSUM*(p[1]-here[1])}
    const lag=44*u,m=Math.hypot(tx,ty)||1,hold=lag*Math.tanh(m/lag)*A/m;
    // What it feels once contact is over. It fades as the next trip begins, and never touches a press or a drag.
    const next=b?plan(n+1):null,dep=next?.dep??Infinity,gone=1-flow(seg(t,dep-.03,Math.min(.2,next?(b.t-dep)*.5:.2)));
    const crouch=(k,q)=>{sx+=.13*k*q*stretch;sy-=.17*k*q*stretch};
    if(next&&next.far>60*u)crouch(b.mood==="eager"?1:.75*A,bump(t,dep-.16,.24));
    if(a&&next?.kind!==""&&next&&t>dep){const k=(t-dep)/(next.T+next.extra),turn=lean/30;
      if(next.kind==="glance")rot+=turn*Math.sign(next.p0[0]-next.p1[0]||-1)*34*flow(seg(k,.3,.16))*(1-flow(seg(k,.58,.14)));
      if(next.kind==="unsure")rot+=turn*(9*Math.sin((k-.46)*42)*bump(k,.44,.34)-10*bump(k,.4,.4));
    }
    if(a&&free&&a.mood){const s=t-end(a),turn=lean/30;
      if(a.mood==="stunned"){
        // The tip points up and left, so away from the thing is always to the right.
        const k=spring(s)*gone;rot+=turn*21*k;x+=54*u*reach*k;y-=26*u*reach*k;sy+=.06*k*stretch;rot+=turn*9*gone*Math.sin((s-.36)*15)*bump(s,.36,.75);
      }else if(a.mood==="curious"){const q=bump(s,.08,1.2)*gone;rot+=turn*17*q*Math.sin(s*7.4);x+=16*u*q*Math.sin(s*7.4)}
      else if(a.mood==="happy"){const hop=(bump(s,.16,.26)+.5*bump(s,.44,.2))*gone;y-=58*u*reach*hop;rot-=turn*13*hop;crouch(.8,bump(s,0,.18)*gone);sy+=.07*hop*stretch}
    }
    // It bites when it takes something and springs up when it lets go. The tip stays on the thing.
    for(const g of beats)if(g.do==="grab"){const e=end(g);if(t<g.t-.1)break;if(t>e+.4)continue;crouch(.9*A,bump(t,g.t-.08,.22));if(e-g.t>.3){crouch(.5*A,bump(t,e-.05,.16));sy+=.09*A*stretch*bump(t,e+.09,.24)}}
    if(a?.do==="scan"&&t>=a.t)rot+=lean/30*-11*wob(t-a.t,30,8);
    return {x:here[0]+x,y:here[1]+y,rot,sx,sy,pull,angle:Math.atan2(vy,vx),tag:[tx*hold,ty*hold,clamp(vx/5200,-1,1)*-8*A]};
  }
  // One matrix around the hot spot, so the tip stays on its pixel whatever the body does.
  function matrix(p){
    if(!p)return "";
    const c=Math.cos(p.angle),s=Math.sin(p.angle),k=1+p.pull,l=1-.6*p.pull,a=k*c*c+l*s*s,b=(k-l)*c*s,d=k*s*s+l*c*c,r=p.rot*Math.PI/180,C=Math.cos(r),S=Math.sin(r);
    return "matrix("+[(a*C+b*S)*p.sx,(b*C+d*S)*p.sx,(b*C-a*S)*p.sy,(d*C-b*S)*p.sy,0,0].map(v=>v.toFixed(5)).join(",")+")";
  }

  // ---- Things that feel the touch ----
  // A copy that looks right anywhere: computed looks are written in, so it no longer needs its old surroundings.
  const LOOK="display,position,left,top,right,bottom,width,height,margin,padding,border,borderRadius,boxSizing,background,color,font,letterSpacing,textAlign,whiteSpace,textDecoration,textTransform,opacity,overflow,flex,flexDirection,alignItems,alignContent,justifyContent,gap,gridTemplateColumns,gridTemplateRows,objectFit,objectPosition,transform,transformOrigin,clipPath,filter,fill,stroke,strokeWidth,strokeLinecap,strokeLinejoin,strokeDasharray,strokeDashoffset,verticalAlign,zIndex,backgroundClip,webkitTextFillColor,fontVariantNumeric,fontFeatureSettings".split(",");
  function freeze(el){
    const copy=el.cloneNode(true),a=[el,...el.querySelectorAll("*")],b=[copy,...copy.querySelectorAll("*")];
    // It follows its wrapper: visible only while it travels.
    if(a.some(n=>n.tagName==="VIDEO"))throw Error("里面有视频，拖不动。先换成一张截图");
    a.forEach((n,i)=>{if(n.closest("defs"))return;const c=getComputedStyle(n);for(const k of LOOK)if(c[k])b[i].style[k]=c[k];b[i].style.transition=b[i].style.animation="none";if(n.tagName==="CANVAS")b[i].getContext("2d")?.drawImage(n,0,0);if(!(n instanceof SVGElement))b[i].removeAttribute("id")});
    Object.assign(copy.style,{position:"absolute",left:0,top:0,right:"auto",bottom:"auto",margin:0,width:el.offsetWidth+"px",height:el.offsetHeight+"px",boxSizing:"border-box",transform:"none",translate:"none",rotate:"none",scale:"none",visibility:"inherit"});
    return copy;
  }
  // One more of a frozen copy. A canvas keeps its picture.
  const twin=copy=>{const c=copy.cloneNode(true),from=copy.querySelectorAll("canvas");c.querySelectorAll("canvas").forEach((v,j)=>v.getContext("2d")?.drawImage(from[j],0,0));return c};
  // A size is worth remembering once the fonts are in and its own pictures have arrived.
  const measured=n=>typeof document==="undefined"||document.fonts?.status!=="loading"&&(!n||[...(n.matches("img")?[n]:n.querySelectorAll("img"))].every(i=>i.complete&&i.naturalWidth)),SWAY=40;
  // space says where things are, so every style shares the same four verbs:
  // layer: the element travelling copies are drawn in. box(node,q): its {x,y,w,h} there. hand([x,y],q): that point as the pointer sees it.
  // at(q,by): where the pointer is. say(beat,by): send it somewhere. each(fn): run every frame. u: one design pixel.
  // zoom(q): how much nearer the camera is than usual, so a throw is as quick to the eye up close.
  // outside([x,y],q): is that point out of the picture. Whatever is towed in from there is already on its way.
  // edge: hold things by their edge, where the pointer covers no words.
  // snap: nudges move by whole steps of this size. own(tools): a style's own way to tow, toss or poke, by the same names.
  function verbs(space){
    const {layer,say,each}=space,hand=space.hand??(p=>p),u=()=>typeof space.u==="function"?space.u():space.u??1;
    // Where a thing belongs, not where a nudge has it right now. Otherwise the answer would depend on the frame before.
    const box=(n,q)=>{
      // Layout offsets already ignore transforms. Don't rewrite the inline style:
      // removing and appending properties changes their order in the replay digest.
      if(space.box.layout||!(n.style.translate||n.style.rotate||n.style.scale))return space.box(n,q);
      const was=n.getAttribute("style");
      try{n.style.translate=n.style.rotate=n.style.scale="";return space.box(n,q)}
      finally{n.setAttribute("style",was)}
    };
    const need=(el,name)=>{if(!(el instanceof HTMLElement))throw Error(`${name} 的第一个参数是画面上的一个元素`);return el};
    const weigh=(b,feel)=>feel==="heavy"?1:feel==="soft"||feel==="light"?.1:clamp(Math.sqrt(b.w*b.h)/u()/760-.12,.08,1);
    const pin=n=>{n.dataset.oilSoft="1";n.dataset.clipOk="1";n.dataset.check="crop-ok";n.setAttribute("aria-hidden","true");return n};
    const sheet=(z=space.z??60)=>{const n=pin(document.createElement("div"));Object.assign(n.style,{position:"absolute",left:0,top:0,width:0,height:0,zIndex:z,pointerEvents:"none",visibility:"hidden"});layer.append(n);return n};
    // One ledger per thing, however many verbs touch it. Each writes only its own share of where it stands and
    // whether it shows. What the page itself set is remembered apart, so moving it by hand and by verb adds up.
    const book=n=>{const L=n.__oilBook??={page:"",set:"",share:new Map(),hide:new Map(),was:"",seen:null,trips:[]};if(n.style.translate!==L.set)L.page=n.style.translate;return L};
    const total=L=>{let a=0,b=0;for(const [i,j] of L.share.values()){a+=i;b+=j}return [a,b]};
    const parts=v=>{const out=[];let d=0,s="";for(const c of v+" "){if(c==="(")d++;if(c===")")d--;if(c===" "&&!d){if(s)out.push(s);s=""}else s+=c}return out};
    const place=(n,L)=>{
      const [a,b]=total(L),p=L.page&&L.page!=="none"?parts(L.page):null,add=(v,d)=>!v?`${d.toFixed(2)}px`:/^-?[\d.]+px$/.test(v)?`${(parseFloat(v)+d).toFixed(2)}px`:`calc(${v} + ${d.toFixed(2)}px)`;
      const next=!L.share.size?L.page:p?`${add(p[0],a)} ${add(p[1],b)}`:`${a.toFixed(2)}px ${b.toFixed(2)}px`;
      if(n.style.translate!==next)n.style.translate=next;L.set=n.style.translate};
    const move=(n,key,x,y)=>{const L=book(n);if(x===null){if(!L.share.has(key)){L.set=n.style.translate;return}L.share.delete(key)}else L.share.set(key,[x,y]);place(n,L)};
    // A page that moves a neighbour itself is left alone.
    const nudge=(n,key,x,y)=>{
      const L=book(n),still=Math.abs(x)+Math.abs(y)<=.04;if(L.page&&!L.share.has(key)||still&&!L.share.has(key))return;
      const g=space.snap??.01;if(still)move(n,key,null);else move(n,key,Math.round(x/g)*g,Math.round(y/g)*g)};
    const veil=(n,key,on)=>{const L=book(n),now=n.style.visibility;if(L.seen===null||now!==L.seen)L.was=now;on?L.hide.set(key,1):L.hide.delete(key);const v=L.hide.size?"hidden":L.was;if(now!==v)n.style.visibility=v;L.seen=n.style.visibility};
    // Where it stands at second t: what the page did with it, plus every earlier trip that has ended.
    const stand=(n,t,self)=>{
      const L=book(n);let b;
      // A paper layout reads offsets. Clearing and restoring the element's own
      // motion before every hand sample needlessly invalidates style and layout.
      if(space.box.layout&&!L.page&&getComputedStyle(n).transform==="none")b={...space.box(n,t)};
      else{
        const was=n.getAttribute("style");
        try{n.style.translate=L.page;n.style.rotate=n.style.scale="";
          const m=space.box.layout&&(L.page||getComputedStyle(n).transform!=="none")?new DOMMatrix(getComputedStyle(n).transform):null;
          if(m&&space.box.live){const r=space.box.live(n),w=n.offsetWidth*Math.hypot(m.a,m.b),h=n.offsetHeight*Math.hypot(m.c,m.d);b={x:r.x+(r.w-w)/2,y:r.y+(r.h-h)/2,w,h,turn:Math.atan2(m.b,m.a)}}else b={...space.box(n,t)}}
        finally{was===null?n.removeAttribute("style"):n.setAttribute("style",was)}
      }
      const k=b.w/(n.offsetWidth||1)||1;for(const e of L.trips)if(e!==self&&e.t<(self?.t??t)){const [x,y]=e.by();b.x+=x*k;b.y+=y*k}
      return b};
    // Taken up again before it has quite settled: the earlier trip ends there and then.
    const until=(n,self,rest)=>{for(const e of book(n).trips)if(e!==self&&e.t>self.t)rest=Math.min(rest,Math.max(self.over(),e.t-(e.lead??0)));return rest};
    // What stands nearby is pushed aside, the closest first, and comes back.
    const crowd=(near,home,skip)=>(near===false?[]:near??[...(home?.parentElement?.children??[])]).filter(n=>n instanceof HTMLElement&&n!==home&&n!==skip&&!n.dataset.oilSoft&&!n.dataset.oilCursor&&!/^(SCRIPT|STYLE)$/.test(n.tagName));
    const push=(key,list,c,at,q,power)=>{for(const n of list){
      const s=q-at;let x=0,y=0;
      if(s>0&&s<1.3){const b=box(n,at),dx=b.x+b.w/2-c.x-c.w/2,dy=b.y+b.h/2-c.y-c.h/2,gap=Math.hypot(Math.max(0,Math.abs(dx)-(b.w+c.w)/2),Math.max(0,Math.abs(dy)-(b.h+c.h)/2))/u(),l=Math.hypot(dx,dy)||1,k=power*Math.exp(-gap/170)*wob(s-gap/1500,17,6.5)*32;
        x=dx/l*k;y=dy/l*k}
      nudge(n,key,x,y)}};
    const shows=(n,on)=>{const v=on?"":"hidden";if(n.style.visibility!==v)n.style.visibility=v};

    // Carry something away by its edge. Long things bend behind the hand, blocks sway from the grip, big ones start late and settle slowly.
    // to: [x,y] in the layer, or an element whose place it takes when it lands. from: it comes from there to where it already stands.
    function tow(el,{t=0,dur,to,from,feel,near,by,mood,bite,stay=false}={}){
      need(el,"tow");if(to==null&&from==null)throw Error("tow 要写 to 或 from，是拖去哪，或者从哪拖来");
      if(feel!=null&&!["soft","stiff","light","heavy"].includes(feel))throw Error("feel 可以写 soft、stiff、light、heavy，不写就按大小和长短自己定");
      const into=to instanceof HTMLElement?to:null,key={};let memo,art,rows;
      const trip={t,key,by:()=>{const g=G();return from||into?[0,0]:[(g.B.x-g.A.x)/g.ratio,(g.B.y-g.A.y)/g.ratio]},over:()=>G().land};book(el).trips.push(trip);
      const G=()=>{
        // The page may still be moving it. Remember only what has not changed.
        const h=stand(el,t,trip);if(memo&&Math.abs(memo.h.x-h.x)+Math.abs(memo.h.y-h.y)+Math.abs(memo.h.w-h.w)+Math.abs(memo.h.h-h.h)<.02)return memo;
        rows=undefined;const A=from?{...h,x:from[0],y:from[1]}:h,B=into?box(into,t):to?{...h,x:to[0],y:to[1]}:h,d=Math.hypot(B.x-A.x,B.y-A.y),m=weigh(h,feel),bend=feel==="soft"||feel!=="stiff"&&feel!=="heavy"&&h.w/h.h>3.2;
        const D=dur??clamp(.42+d/u()/2700+.16*m,.5,1.2),lead=B.x>A.x+1?1:0,flying=!!from&&!!space.outside?.([A.x+A.w/2,A.y+A.h/2],t),wait=flying?0:lerp(.1,.18,m),dir=[(B.x-A.x)/(d||1),(B.y-A.y)/(d||1)];
        const k=flying?q=>(flow(lerp(.24,1,seg(q,t,D)))-flow(.24))/(1-flow(.24)):q=>flow(seg(q,t+wait,D-wait)),path=q=>{const e=k(q),tug=flying?0:bump(q,t,wait*2)*Math.min(22*u(),d*.05);return [lerp(A.x,B.x,e)+dir[0]*tug,lerp(A.y,B.y,e)+dir[1]*tug-Math.sin(Math.PI*e)*Math.min(46*u(),d*.06)]};
        const scale=q=>lerp(1,B.w/A.w,bend?0:k(q)),hem=bite??(space.edge&&bend?[Math.min(.06,30*u()/h.w),.9]:null),grip=hem?[lead?1-hem[0]:hem[0],hem[1]]:space.edge?[1-Math.min(.08,16*u()/h.w),Math.min(.4,60*u()/h.h)]:bend?[lead?1-Math.min(.06,30*u()/h.w):Math.min(.06,30*u()/h.w),.62]:[lead?.7:.3,Math.min(.4,60*u()/h.h)];
        const g={h,A,B,d,m,bend,D,lead,path,scale,grip,hem,k,land:t+D,ratio:h.w/(el.offsetWidth||1)};if(measured(el)&&h.w)memo=g;return g};
      const held=q=>{const g=G(),r=clamp(q,t,g.land),p=g.path(r),s=g.scale(r);
        // Held by its lower edge, the grip turns with the end it bites, so tip and strip never part.
        if(g.hem&&g.bend){const c=curve(g,r),[a,b]=g.lead?[c[N-2],c[N-1]]:[c[0],c[1]],w=Math.atan2(b[1]-a[1],b[0]-a[0]),o=g.lead?b:a,X=(g.lead?-1:1)*g.hem[0]*g.h.w,Y=(g.hem[1]-.5)*g.h.h;return [o[0]+X*Math.cos(w)-Y*Math.sin(w),o[1]+X*Math.sin(w)+Y*Math.cos(w)]}
        const T=g.h.turn??0,W=g.h.w*s,H=g.h.h*s,X=W*(g.grip[0]-.5),Y=H*(g.grip[1]-.5);
        return T?[p[0]+W/2+X*Math.cos(T)-Y*Math.sin(T),p[1]+H/2+X*Math.sin(T)+Y*Math.cos(T)]:[p[0]+W*g.grip[0],p[1]+H*g.grip[1]]};
      // Rope in fixed 240 Hz steps from the moment it is picked up, whatever frame is asked for first.
      const N=14,rope=g=>{
        if(rows)return rows;
        const HZ=240,L=g.h.w/(N-1),dir=g.lead?-1:1,head=q=>{const p=g.path(q);return [p[0]+(g.lead?g.h.w:0),p[1]+g.h.h/2]},o=head(t),p=Array.from({length:N},(_,i)=>[o[0]+dir*i*L,o[1]]),old=p.map(v=>[...v]),out=[p.map(v=>[...v])],fall=900*u()/HZ/HZ;
        for(let n=1;n<=Math.ceil(g.D*HZ);n++){
          const h=head(Math.min(g.land,t+n/HZ));
          for(let i=1;i<N;i++){const vx=(p[i][0]-old[i][0])*.962,vy=(p[i][1]-old[i][1])*.962;old[i]=[...p[i]];p[i][0]+=vx;p[i][1]+=vy+fall}
          p[0]=h;
          for(let r=0;r<24;r++)for(let i=1;i<N;i++){const x=p[i][0]-p[i-1][0],y=p[i][1]-p[i-1][1],l=Math.hypot(x,y)||1,f=(l-L)/l;if(i===1){p[i][0]-=x*f;p[i][1]-=y*f}else{p[i][0]-=x*f/2;p[i][1]-=y*f/2;p[i-1][0]+=x*f/2;p[i-1][1]+=y*f/2}}
          for(let i=2;i<N;i++){p[i][0]+=(2*p[i-1][0]-p[i-2][0]-p[i][0])*.15;p[i][1]+=(2*p[i-1][1]-p[i-2][1]-p[i][1])*.15}
          out.push(p.map(v=>[...v]));
        }
        if(memo)rows=out;return out};
      // The curve at second q, always from left to right. Put down, every joint unrolls by angle, so its length never changes.
      const curve=(g,q,still=1)=>{
        const R=rope(g),L=g.h.w/(N-1),f=clamp((q-t)*240,0,R.length-1),i=Math.floor(f),j=Math.min(R.length-1,i+1);let p=R[i].map((v,n)=>[lerp(v[0],R[j][n][0],f-i),lerp(v[1],R[j][n][1],f-i)]);
        if(q>g.land){const k=(1-spring(q-g.land,14,.68))*still,turn=g.lead?Math.PI:0,o=[p[0]];for(let n=1;n<N;n++){let a=Math.atan2(p[n][1]-p[n-1][1],p[n][0]-p[n-1][0])-turn;a=turn+Math.atan2(Math.sin(a),Math.cos(a))*k;o.push([o[n-1][0]+L*Math.cos(a),o[n-1][1]+L*Math.sin(a)])}p=o}
        return g.lead?p.reverse():p};
      const make=g=>{
        if(art)return art;
        const wrap=sheet(),was=el.style.visibility;el.style.visibility="visible";const copy=freeze(el),lift=getComputedStyle(el).boxShadow!=="none";el.style.visibility=was;
        if(!g.bend){copy.style.boxShadow=getComputedStyle(el).boxShadow;copy.style.transformOrigin="0 0";wrap.append(copy);const a={wrap,copy};if(memo)art=a;return a}
        // Narrow upright strips, each turned with its bit of the curve and reaching a little under its neighbour.
        const w=el.offsetWidth,h=el.offsetHeight,n=Math.round(clamp(g.h.w/u()/(el.querySelectorAll("*").length>12?20:10),10,104)),W=w/n,lap=Math.ceil(h*.24)+2;if(lift)wrap.style.filter=`drop-shadow(0 ${12*u()}px ${14*u()}px rgba(20,16,40,.14))`;
        const list=Array.from({length:n},(_,i)=>{const s=pin(document.createElement("div")),c=twin(copy);Object.assign(s.style,{position:"absolute",left:0,top:0,width:W+2*lap+"px",height:h+"px",overflow:"hidden",transformOrigin:"0 0"});c.style.left=lap-i*W+"px";s.append(c);wrap.append(s);return s});
        const a={wrap,list,n,W,lap,H:h};if(memo)art=a;return a};
      const G0=()=>G().land;
      each(q=>{
        const g=G(),full=g.land+(g.bend?.72:.6),rest=until(el,trip,full),still=rest<full-1e-6?1-flow(seg(q,rest-.16,.15)):1,busy=q>t&&q<rest,after=q>=rest;
        veil(el,key,!(from?after:stay||!busy&&(!after||!into)));
        if(into)veil(into,key,q<rest-.16);else if(!from){if(after)move(el,key,...trip.by());else move(el,key,null)}
        push(held,crowd(near,into??el,el),g.B,g.land,q,lerp(.5,1.5,g.m));
        if(!busy){if(art)shows(art.wrap,false);return}
        const a=make(g);a.wrap.style.visibility="visible";if(into)a.wrap.style.opacity=(1-flow(seg(q,rest-.16,.16))).toFixed(3);const s=g.ratio;
        if(g.bend){
          const p=curve(g,q,still),L=g.h.w/(N-1),W=a.W*s;
          const turns=[],lines=a.list.map((n,i)=>{
            const x=(i+.5)*W,c=clamp(x/L,0,N-1),j=Math.min(N-2,Math.floor(c)),f=c-j,Q=p[j],R=p[j+1],P=p[j-1]??[2*Q[0]-R[0],2*Q[1]-R[1]],S=p[j+2]??[2*R[0]-Q[0],2*R[1]-Q[1]],m=[(R[0]-P[0])/2,(R[1]-P[1])/2],o=[(S[0]-Q[0])/2,(S[1]-Q[1])/2],f2=f*f,f3=f2*f,h=z=>(2*f3-3*f2+1)*Q[z]+(f3-2*f2+f)*m[z]+(3*f2-2*f3)*R[z]+(f3-f2)*o[z];
            const dx=lerp(m[0],o[0],f),dy=lerp(m[1],o[1],f),l=Math.hypot(dx,dy)||1,C=dx/l*s,Z=dy/l*s,X=a.W/2+a.lap,Y=a.H/2;turns.push(Math.atan2(dy,dx));return `matrix(${C.toFixed(5)},${Z.toFixed(5)},${(-Z).toFixed(5)},${C.toFixed(5)},${(h(0)-C*X+Z*Y).toFixed(2)},${(h(1)-Z*X-C*Y).toFixed(2)})`});
          // The sharper the bend, the further a strip reaches under the next, so the outer edge never opens.
          const reach=(i,j)=>{const d=j<0||j>=a.n?0:Math.abs(Math.atan2(Math.sin(turns[i]-turns[j]),Math.cos(turns[i]-turns[j])));return Math.max(0,a.lap-1.5-a.H*.55*d).toFixed(1)};
          a.list.forEach((n,i)=>{const v=lines[i],c=`inset(0 ${reach(i,i+1)}px 0 ${reach(i,i-1)}px)`;if(n.dataset.m!==v){n.dataset.m=v;n.style.transform=v}if(n.dataset.c!==c){n.dataset.c=c;n.style.clipPath=c}});
        }else{
          // A block hangs from the grip: it lags, swings past, and a heavy one barely turns but leans.
          const w=lerp(13,8.5,g.m),z=lerp(.3,.55,g.m),d=w*Math.sqrt(1-z*z);let sum=0,r=0;for(let i=0;i<SWAY;i++){const e=(i+.5)*STEP,k=Math.exp(-z*w*e)*Math.sin(d*e),v=(g.path(clamp(q-e+.01,t,g.land))[0]-g.path(clamp(q-e-.01,t,g.land))[0])/STEP/u();sum+=Math.abs(k);r+=k*Math.tanh(v/1500)}
          r=r/sum*lerp(26,3.5,g.m)*still;const skew=-r*lerp(.1,1.5,g.m),up=flow(seg(q,t,.16))*(1-flow(seg(q,g.land-.04,.12))),hit=wob(q-g.land,22,11)*still,S=s*g.scale(q)*(1+lerp(.05,.012,g.m)*up-.03*hit),p=held(q),W=el.offsetWidth*g.grip[0],H=el.offsetHeight*g.grip[1];
          // Landing in a frame of another shape, it takes that shape on the way.
          if(into)a.copy.style.height=lerp(el.offsetHeight,g.B.h/g.B.w*el.offsetWidth,g.k(q)).toFixed(2)+"px";
          a.copy.style.transform=`translate(${p[0].toFixed(2)}px,${p[1].toFixed(2)}px) rotate(${(r+(g.h.turn??0)*180/Math.PI).toFixed(3)}deg) skewX(${skew.toFixed(3)}deg) scale(${S.toFixed(5)}) translate(${-W}px,${-H}px)`;
        }});
      say({who:()=>named("叼走",el),t,call:t,get until(){return G0()},grab:true,do:"grab",to:q=>hand(held(q),q),mood},by);
      return {el,start:t,get land(){return G0()},get next(){return ready(G0())},get again(){return ready(G0()+(G().bend?.72:.6),0)},hand:held,sounds:[{at:t+.05,sample:"tape-switch",db:-17},{get at(){return G0()},sample:"bubble-pop",db:-9}]};
    }
    // Take it by a corner, wind up, let go. It spins away. What lay under it stays.
    function toss(el,{t=0,dir=-1,by,mood}={}){
      need(el,"toss");let memo,art;const key={},trip={t,by:()=>[0,0],over:()=>t+1};book(el).trips.push(trip);const G=()=>{const b=stand(el,t,trip);if(memo&&Math.abs(memo.b.x-b.x)+Math.abs(memo.b.y-b.y)+Math.abs(memo.b.w-b.w)<.02)return memo;const g={b,m:weigh(b),ratio:b.w/(el.offsetWidth||1)};if(measured(el)&&b.w)memo=g;return g},wind=.17;
      const near=()=>Math.max(1,space.zoom?.(t)??1),pose=(g,q)=>{const Z=near(),a=seg(q,t,wind)**2.2,s=Math.max(0,q-t-wind),k=clamp(g.b.w/1300,.35*u(),u()),v=lerp(1.15,.9,g.m);return {x:dir*(a*520*k+s*3900*u()*v)/Z,y:(-a*90*k-s*520*u()+s*s*900*u())/Z,r:dir*(a*9+s*lerp(120,46,g.m)),s}};
      // Something stuck on at a slant leaves at that slant. A spot on it, as it lies.
      const lies=(g,x,y)=>{const T=g.b.turn??0,X=x-g.b.w/2,Y=y-g.b.h/2;return T?[g.b.x+g.b.w/2+X*Math.cos(T)-Y*Math.sin(T),g.b.y+g.b.h/2+X*Math.sin(T)+Y*Math.cos(T)]:[g.b.x+x,g.b.y+y]};
      const held=q=>{const g=G(),p=pose(g,clamp(q,t,t+wind)),s=lies(g,g.b.w*(dir<0?.86:.14),Math.min(g.b.h*.2,140*u()));return [s[0]+p.x,s[1]+p.y]};
      each(q=>{const g=G(),on=q>t&&q<t+1;veil(el,key,q>t);if(!on){if(art)shows(art.wrap,false);return}
        if(!art){const wrap=sheet(),was=el.style.visibility;el.style.visibility="visible";const copy=freeze(el);copy.style.boxShadow=getComputedStyle(el).boxShadow;el.style.visibility=was;copy.style.transformOrigin="0 0";wrap.append(copy);art={wrap,copy}}
        const p=pose(g,q),X=dir<0?el.offsetWidth:0,s=lies(g,X*g.ratio,0);art.wrap.style.visibility="visible";art.copy.style.transform=`translate(${(s[0]+p.x).toFixed(2)}px,${(s[1]+p.y).toFixed(2)}px) rotate(${(p.r+(g.b.turn??0)*180/Math.PI).toFixed(3)}deg) scale(${g.ratio}) translate(${-X}px,0)`});
      // Letting go, the arm still carries a little of the throw.
      say({who:()=>named("甩开",el),t,call:t,until:t+wind,grab:true,do:"grab",to:q=>hand(held(q),q),mood,get drift(){const e=t+wind,a=hand(held(e-.01),e),b=hand(held(e),e);return [(b[0]-a[0])/.01,(b[1]-a[1])/.01]}},by);
      return {el,start:t,release:t+wind,next:ready(t+wind),hand:held,sounds:[{at:t+.04,sample:"page-turn",db:-16},{at:t+wind,sample:"air-swish",db:-21,pitchRate:1.7}]};
    }
    // Press something and it gives: it sinks at the spot you touch, springs back, and its neighbours feel it in turn.
    function poke(el,{t=0,rx=.5,ry=.5,near,by,mood,do:how,over}={}){
      need(el,"poke");
      // The hand samples its path many times per draw. A measurement lasts one
      // draw at most: the page may reposition the target, even on a backward seek.
      let hit;const trip={t,by:()=>[0,0],over:()=>t,lead:.06};book(el).trips.push(trip);
      // On its way here the hand must already head for where an earlier trip will put it, not for where it still waits.
      const sure=b=>{const L=book(el);if(L.trips.length<2)return b;const k=el.offsetWidth?b.w/el.offsetWidth:1;let x=0,y=0;for(const e of L.trips)if(e.key){const [i,j]=e.t<t?e.by():[0,0],[m,n]=L.share.get(e.key)??[0,0];x+=i-m;y+=j-n}return x||y?{...b,x:b.x+x*k,y:b.y+y*k}:b};
      const G=q=>hit??=sure(space.box.live?.(el)??box(el,q));
      each(q=>{hit=null;const s=q-t,b=s>=-.06&&s<1.3?box(el,q):null,m=b?weigh(b):0,k=s<-.06||s>1?0:s<0?flow((s+.06)/.06):Math.exp(-8.5*s)*Math.cos(24*s),on=Math.abs(k)>.002;
        el.style.scale=on?(1-lerp(.075,.022,m)*k).toFixed(4):"";el.style.rotate=on?`${((rx-.5)*lerp(7,2,m)*k).toFixed(3)}deg`:"";push(G,crowd(near,el),b,t,q,lerp(.35,.8,m))});
      say({who:()=>named("点一下",el),t,call:t,press:true,to:q=>{const b=G(q);return hand([b.x+b.w*rx,b.y+b.h*ry],q)},until:t+.16,mood,do:how??"press",over},by);
      return {el,at:t,next:ready(t+.16),again:ready(t+.16),sounds:[{at:t,sample:"ctrl-key",db:-17}]};
    }
    // Whatever the pointer sweeps past is brushed along a little, one after another, then falls back.
    function graze(list,{from=-1e9,until=1e9,by,power=1}={}){
      list=[...list];list.forEach(n=>need(n,"graze"));
      const key={};each(q=>{
        const busy=q>=from&&q<=until+.4,see=space.at,seen=busy?BODY.map((_,i)=>{const e=q-(i+.5)*STEP;return e<from||e>until?null:[see(e,by),see(e-.02,by)]}):[];
        for(const n of list){
        let x=0,y=0;if(busy){const b=box(n,q),c=hand([b.x+b.w/2,b.y+b.h/2],q),o=hand([b.x+b.w,b.y+b.h],q),hw=o[0]-c[0],hh=o[1]-c[1];for(let i=0;i<BODY.length;i++){const [p,r]=seen[i]??[];if(!p||!r)continue;const g=Math.exp(-(((p[1]-c[1])/(hh*1.3))**2))*(Math.abs(p[0]-c[0])<hw*1.25?1:0);x+=BODY[i]*g*Math.tanh((p[0]-r[0])/.02/1400/u());y+=BODY[i]*g*Math.tanh((p[1]-r[1])/.02/1400/u())}}
        nudge(n,key,(x+Math.abs(y))*110*power,y*30*power)}});
      return {list};
    }
    // A heap goes into one thing, piece by piece: each leans away, then is pulled in along a curve and is gone. The old picture
    // has become part of the new one, so nothing needs to fade. rx, ry is where on it they enter.
    function swallow(list,into,{t=0,gap=.17,dur=.52,rx=.5,ry=.5}={}){
      list=[].concat(list);list.forEach(n=>need(n,"swallow"));need(into,"swallow 的第二个参数");into.dataset.oilInto=[t,t+(list.length-1)*gap+dur].join();list.forEach(n=>n.dataset.oilInto=into.dataset.oilInto);const key={},trips=new Map(list.map((n,i)=>{const e={t:t+i*gap,by:()=>[0,0],over:()=>t+i*gap+dur};book(n).trips.push(e);return [n,e]}));
      const at=list.map((_,i)=>t+i*gap),lands=at.map(a=>a+dur),memo=new Map(),B=n=>{if(memo.has(n))return memo.get(n);const b=trips.has(n)?stand(n,trips.get(n).t,trips.get(n)):box(n,t);if(measured(n)&&b.w)memo.set(n,b);return b};
      each(q=>{
        const d=B(into),X=d.x+d.w*rx,Y=d.y+d.h*ry;
        list.forEach((n,i)=>{
          if(q<=at[i]){if(n.__oilIn){move(n,key,null);n.style.rotate=n.style.scale="";n.__oilIn=false}return}
          const b=B(n),cx=b.x+b.w/2,cy=b.y+b.h/2,dx=X-cx,dy=Y-cy,l=Math.hypot(dx,dy)||1,s=(q-at[i])/dur,back=bump(q,at[i],dur*.45)*Math.min(26*u(),l*.05),k=seg(s,.16,.84)**2.3,bow=Math.sin(Math.PI*k)*Math.min(170*u(),l*.2)*(i%2?1:-1),r=n.offsetWidth?b.w/n.offsetWidth:1;
          move(n,key,(dx*k-dx/l*back-dy/l*bow)/r,(dy*k-dy/l*back+dx/l*bow)/r);n.style.rotate=`${((i%2?1:-1)*38*k*k).toFixed(2)}deg`;n.style.scale=s>=1?"0":(1-.95*k**1.5).toFixed(4);n.__oilIn=true});
        const g=lands.reduce((a,v)=>a+(q>v-.03?Math.exp(-(q-v+.03)*13)*Math.sin((q-v+.03)*30):0),0);into.style.scale=Math.abs(g)>.002?(1+.032*clamp(g,-1.4,1.4)).toFixed(4):""});
      return {el:into,start:t,lands,land:lands.at(-1),sounds:lands.map(v=>({at:v,sample:"page-turn",db:-22}))};
    }
    // Pull focus: this stays sharp, whatever else has a picture or a surface goes soft behind it. Bare words are never blurred.
    function focus(el,{t=0,until=1e9,blur=9}={}){
      const keep=[].concat(el);keep.forEach(n=>need(n,"focus"));
      const soft=n=>n instanceof HTMLElement&&!n.dataset.oilCursor&&!n.dataset.oilSoft&&!/^(SCRIPT|STYLE)$/.test(n.tagName)&&!keep.some(k=>n===k||n.contains(k)||k.contains(n))&&(n.matches("img,video,canvas")||n.querySelector("img,video,canvas,svg")||getComputedStyle(n).backgroundColor!=="rgba(0, 0, 0, 0)"||getComputedStyle(n).backgroundImage!=="none");
      each(q=>{const k=flow(seg(q,t,.55))*(1-flow(seg(q,until,.4)));for(const n of layer.children){
        if(k<=.002){if(n.__oilBlur){n.style.filter=n.__oilWas;delete n.dataset.blurOk;n.__oilBlur=false}continue}
        if(!n.__oilBlur){if(!soft(n))continue;n.__oilWas=n.style.filter;n.__oilBlur=true;n.dataset.blurOk="backdrop"}
        n.style.filter=`${n.__oilWas} blur(${(blur*k*u()).toFixed(2)}px) saturate(${(1-.18*k).toFixed(3)}) brightness(${(1+.05*k).toFixed(3)})`}});
      return {el,start:t,until};
    }
    // Each touch brings its own sound, so the sound sheet finds it whichever style made it.
    const heard=(name,make)=>(el,o={})=>{const out=make(el,o);if(!("next" in out)&&!("lands" in out)){const free=()=>out.land??out.release??(out.at??o.t??0)+.16;Object.defineProperty(out,"next",{enumerable:true,get:()=>ready(free())})}const n=root.__oilTouches=(root.__oilTouches??0)+1,at=o.t??0;
      // The film may open halfway through: what sounded before its first frame is not heard.
      out.sounds=out.sounds?.filter(s=>{const v=Object.getOwnPropertyDescriptor(s,"at").value;return v===undefined||v>=0});root.OilKit?.events?.register({id:`touch-${name}-${n}`,kind:"touch",subject:name,layer:"authored",tStart:Math.max(0,at),tEnd:Math.max(0,at),attributes:{sounds:out.sounds}});return out};
    const own=space.own?.({box,need,sheet,pin,crowd,push,shows,weigh,freeze,twin,measured,flow,bump,seg,say,each,hand,u})??{};
    return {tow:heard("tow",own.tow??tow),toss:heard("toss",own.toss??toss),poke:heard("poke",own.poke??poke),graze,focus,swallow:(list,into,o)=>heard("swallow",l=>swallow(l,into,o))(list,o)};
  }
  // Boxes by layout alone, untouched by whatever camera is on top. For styles whose things sit in one plane.
  const named=(what,n)=>{const s=(n?.textContent?.trim()||n?.querySelector?.("img,video")?.getAttribute("src")?.split("/").pop()||n?.getAttribute?.("src")?.split("/").pop()||n?.id||"").replace(/\s+/g," ").slice(0,14);return what+(s?`「${s}」`:"")};
  function within(root){
    const layout=n=>{let x=0,y=0,e=n;while(e&&e!==root){x+=e.offsetLeft-e.scrollLeft;y+=e.offsetTop-e.scrollTop;e=e.offsetParent}return {x,y,w:n.offsetWidth,h:n.offsetHeight}};
    layout.layout=true;
    // put() and hand-written drags may move the target with CSS transforms.
    // Convert its visible rectangle back to paper coordinates before applying the camera.
    layout.live=n=>{
      const r=n.getBoundingClientRect(),a=root.getBoundingClientRect(),k=a.width/root.offsetWidth;
      return k>0?{x:(r.x-a.x)/k,y:(r.y-a.y)/k,w:r.width/k,h:r.height/k}:layout(n);
    };
    return layout;
  }

  // Two things want the same pointer. Say which two, when each needs it, and how far apart to move them.
  const called=b=>{
    if(b.who)return typeof b.who==="function"?b.who():b.who;
    const e=typeof b.to==="function"?null:b.to,what=b.press||b.do==="press"?"点":b.grab?"拖":"去";
    return Array.isArray(e)?`${what} [${e.map(v=>Math.round(v)).join(",")}]`:e?.localName?named(what,e):what+"自己写的那一处";
  };
  // The pointer needs a moment to walk over. This is a second you can write straight into the next t.
  const WALK=.3,ready=(end,walk=WALK)=>Math.ceil((end+walk)*100-1e-6)/100;
  const clash=(name,a,until,b)=>{const gap=b.t-until,s=v=>v.toFixed(2),call=b.call??b.t,fit=ready(until+(call-b.t));
    return Error(`${name||"光标"}忙不过来：${called(a)}占着它 ${s(a.t)}–${s(until)} 秒，${called(b)} ${s(b.t)} 秒就要用，${gap<0?`叠了 ${s(-gap)} 秒`:`中间只有 ${s(gap)} 秒`}，走不过去。把${called(b)}的 t 从 ${s(call)} 改成 ${s(fit)} 就接得上，也就是再晚 ${s(fit-call)} 秒。或者交给另一只手`)};

  // A pointer that only needs to be told where to go, what to do there and how it feels.
  // look: options for createOSCursor, or any element whose tip sits at its own 0,0.
  function actor(host,{look={},name="",color="#0F1215",size=58,play="calm",flex,unit=innerHeight>innerWidth?innerWidth/1080:Math.min(innerWidth/1920,innerHeight/1080)}={}){
    if(!["calm","story"].includes(play))throw Error("play 只有 calm 和 story");
    const own=look instanceof Element,cursor=own?null:root.OilKit.canvas.createOSCursor(host,{variant:"macos",size,zIndex:90,...look}),el=own?document.createElement("div"):cursor.el;
    // Two of them never move in step: the name decides who is a touch quicker.
    const odd=[...name].reduce((a,c)=>(a*31+c.codePointAt(0))%997,7)/997,pace=lerp(.92,1.1,odd);
    if(own){Object.assign(el.style,{position:"absolute",left:0,top:0,zIndex:90,pointerEvents:"none"});el.dataset.oilCursor="1";el.append(look);look.style.transformOrigin="0 0";host.append(el)}
    let tag;if(name){tag=document.createElement("span");tag.textContent=name;Object.assign(tag.style,{position:"absolute",left:size*.72+"px",top:size*.86+"px",padding:`${size*.05}px ${size*.17}px`,borderRadius:size*.24+"px",background:color,color:"#fff",font:`600 ${Math.max(18,size*.25)}px/1.35 inherit`,fontSize:Math.max(18,size*.25)+"px",fontWeight:600,whiteSpace:"nowrap"});el.append(tag)}
    let beats=[];const things=[],reach=clamp(size/unit/80,1,2),bend=flex??(own?{lean:30,stretch:1}:flexOf(look.variant??"macos")),end=b=>b.until??b.t+(b.press||b.do==="press"?.16:.04);
    const spot=(b,q)=>{const o=typeof b.to==="function"?b.to(q):b.to;if(Array.isArray(o))return o;if(!o)throw Error(`${name||"光标"}在 ${b.t} 秒没有写去哪，to 可以给元素、[x,y] 或 t=>[x,y]`);const p=root.OilKit.canvas.resolveTargetPoint(o,{rx:b.rx??.5,ry:b.ry??.5,host:el.offsetParent});return [p.x,p.y]};
    const at=q=>{const n=beats.findLastIndex(b=>b.t<=q),a=beats[n],b=beats[n+1];if(a&&(q<=end(a)||!b))return spot(a,Math.min(q,end(a)));
      const e=spot(b,b.t),s=a?spot(a,end(a)):[e[0]+520*unit,e[1]+380*unit],far=Math.hypot(e[0]-s[0],e[1]-s[1]),T=Math.min(a?b.t-end(a):.7,clamp((.26+far/2700/unit)*pace,.28,.85)*(b.mood==="eager"?.8:1)),k=flow(seg(q,b.t-T,T));
      return [lerp(s[0],e[0],k),lerp(s[1],e[1],k)-Math.sin(Math.PI*k)*Math.min(34*unit,far*.05)]};
    const plain=()=>beats.map(b=>beat({...b,press:b.press||b.do==="press"},end));
    const api={el,cursor,at,
      // Where it stands at second t, posture included. Something may follow it without waiting for the next frame.
      where:t=>beats.length?pose(at,plain(),t,{play,flex:bend,unit,reach}):null,
      script(list){for(const b of list)check(b,name);beats=[...beats,...list].sort((a,b)=>a.t-b.t);beats.forEach((b,i)=>{const a=beats[i-1];if(a&&b.t-end(a)<.16)throw clash(name,a,end(a),b)});return api},
      render(t){
        for(const f of things)f(t);if(!beats.length)return null;
        el.style.opacity=String(t>=beats[0].t?1:flow(seg(t,beats[0].t-.7,.16)));
        const p=api.where(t),b=beats.findLast(b=>b.t<=t),held=b&&t<=end(b)?b:null,dip=Math.max(0,...beats.filter(b=>b.press||b.do==="press").map(b=>bump(t,b.t-.07,.22))),holds=!!held?.grab,grip=holds&&!own;
        if(own){el.style.transform=`translate(${p.x.toFixed(2)}px,${p.y.toFixed(2)}px)`;look.style.transform=matrix({...p,sx:p.sx*(1-.14*dip),sy:p.sy*(1-.14*dip)});Object.assign(el.dataset,{cursorX:p.x,cursorY:p.y,oilDragging:holds?"1":"0"})}
        else{cursor.setMode(grip?"hand-grab":"arrow");cursor.setPosition(p.x,p.y,{press:dip});cursor.setBody(grip?null:p)}
        if(tag)tag.style.transform=`translate(${p.tag[0].toFixed(2)}px,${p.tag[1].toFixed(2)}px) rotate(${p.tag[2].toFixed(2)}deg)`;
        return {...p,pressing:dip,grabbed:holds};
      }};
    // tow, toss, poke and graze work on anything inside the host.
    const rect=n=>{const r=n.getBoundingClientRect(),h=host.getBoundingClientRect(),k=h.width/host.offsetWidth||1;return {x:(r.x-h.x)/k,y:(r.y-h.y)/k,w:r.width/k,h:r.height/k}};
    return Object.assign(api,verbs({layer:host,box:rect,at:q=>beats.length?route(at,plain(),unit).travel(q):null,u:unit,say:b=>api.script([b]),each:f=>things.push(f)}));
  }
  // How far each family may bend. A real system pointer barely leans, a fingertip never turns.
  const FLEX={macos:{lean:11,stretch:.4},tailed:{lean:14,stretch:.5},figma:{lean:24,stretch:.9},piko:{lean:17,stretch:.7},"ipados-dot":{lean:0,stretch:.8}};
  // Pixel pointers of old systems keep perfectly still.
  const flexOf=variant=>FLEX[variant]??{lean:0,stretch:0};
  (root.OilKit||={}).acting=Object.freeze({route,pose,matrix,verbs,within,actor,beat,wants,check,freeze,clash,ready,named,FLEX,flexOf,MOODS:Object.freeze(MOODS)});
})(typeof window==="undefined"?globalThis:window);

;
// ---- mechanics.js ----
// Oil Video 2.1 — 8 Style-Agnostic High-Tension Kinetic Mechanics (`OilKit.mechanics`)
// Extracts the kinetic souls of Piko, Kumo, and Kiri into domain-neutral, 18-token-aware physical set-pieces
// so ANY model can craft cause-and-effect motion choreography instead of static poster slideshows.
(function (global) {
  const OilKit = global.OilKit;
  if (!OilKit) throw new Error("Load motion-kit.js before mechanics.js");
  const { ease, optics } = OilKit;
  const { clamp, lerp } = ease;

  // ---------------------------------------------------------------------------
  // 1. pixelWash (Piko Soul): 24-column staggered diagonal block wave wipe/reveal
  //    Mounts once inside a host container (position:absolute; inset:0) and updates cleanly by u in [0, 1].
  // ---------------------------------------------------------------------------
  function createPixelWash(host, {
    cols = 24,
    rows = 12,
    color = "var(--accent, #00C4FF)",
    radius = "0px",
    zIndex = 60,
  } = {}) {
    host.innerHTML = "";
    host.style.cssText = `position:absolute;inset:0;pointer-events:none;z-index:${zIndex};display:grid;grid-template-columns:repeat(${cols},1fr);grid-template-rows:repeat(${rows},1fr);overflow:hidden;`;
    const cells = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const d = document.createElement("div");
        d.style.cssText = `background:${color};border-radius:${radius};opacity:0;transform:scale(0.01);will-change:transform,opacity;`;
        // Deterministic pseudo-jitter from cell coordinates (zero Math.random!)
        const hash = Math.sin((c * 127.1 + r * 311.7) * 0.17) * 0.5 + 0.5;
        const order = (c / cols) * 0.68 + (r / rows) * 0.22 + hash * 0.10;
        host.appendChild(d);
        cells.push({ el: d, order });
      }
    }
    return {
      // u in [0..1]: 0..0.5 washes IN to cover frame; 0.5..1.0 peels OUT revealing the new scene
      render(u) {
        const k = clamp(u);
        if (k <= 0.001 || k >= 0.999) {
          host.style.visibility = "hidden";
          return;
        }
        host.style.visibility = "visible";
        const sweepWidth = 0.28;
        for (const cell of cells) {
          let vis = 0;
          if (k <= 0.5) {
            const localIn = clamp((k * 2 - cell.order * (1 - sweepWidth)) / sweepWidth);
            vis = ease.snapCut(localIn);
          } else {
            const localOut = clamp(((k - 0.5) * 2 - cell.order * (1 - sweepWidth)) / sweepWidth);
            vis = 1 - ease.snapCut(localOut);
          }
          if (vis < 0.01) {
            cell.el.style.opacity = "0";
          } else {
            cell.el.style.opacity = "1";
            cell.el.style.transform = `scale(${(0.15 + 0.87 * vis).toFixed(3)})`;
          }
        }
      },
    };
  }

  // ---------------------------------------------------------------------------
  // 2. wireUntangle (Piko Soul): Crossed chaotic Bezier wires physically snap straight & parallel with glowing pulse
  // ---------------------------------------------------------------------------
  function renderWireUntangle(svgEl, pairs, u, {
    crossedColor = "rgba(140,150,168,0.45)",
    solvedColor = "var(--accent, #00C4FF)",
    strokeWidth = 3.2,
    pulseT = 0,
  } = {}) {
    if (!svgEl) return;
    const e = ease.springOnce(clamp(u), 0.04);
    const solved = u > 0.62;
    let html = "";
    for (let i = 0; i < pairs.length; i++) {
      const p = pairs[i];
      // Start crossed: control points bow dramatically toward the opposite row
      const midX = (p.x1 + p.x2) * 0.5;
      const chaosY = p.chaosY ?? (p.y1 + p.y2) * 0.5 + (i % 2 === 0 ? 110 : -110);
      const cy1 = lerp(chaosY, p.y1, e);
      const cy2 = lerp(p.chaosY2 ?? chaosY, p.y2, e);
      const cx1 = lerp(midX + (i % 2 === 0 ? 70 : -70), lerp(p.x1, p.x2, 0.35), e);
      const cx2 = lerp(midX + (i % 2 === 0 ? -70 : 70), lerp(p.x1, p.x2, 0.65), e);
      const col = solved ? solvedColor : crossedColor;
      const d = `M ${p.x1.toFixed(1)} ${p.y1.toFixed(1)} C ${cx1.toFixed(1)} ${cy1.toFixed(1)}, ${cx2.toFixed(1)} ${cy2.toFixed(1)}, ${p.x2.toFixed(1)} ${p.y2.toFixed(1)}`;
      html += `<path d="${d}" fill="none" stroke="${col}" stroke-width="${strokeWidth}" stroke-linecap="round"/>`;
      // Endpoints
      html += `<circle cx="${p.x1}" cy="${p.y1}" r="5.5" fill="${col}"/>`;
      html += `<circle cx="${p.x2}" cy="${p.y2}" r="5.5" fill="${col}"/>`;
      // Travelling signal pulse dot once untangled
      if (u > 0.55) {
        const pu = ((pulseT * 1.35 + i * 0.21) % 1);
        const mt = 1 - pu;
        const bx = mt * mt * mt * p.x1 + 3 * mt * mt * pu * cx1 + 3 * mt * pu * pu * cx2 + pu * pu * pu * p.x2;
        const by = mt * mt * mt * p.y1 + 3 * mt * mt * pu * cy1 + 3 * mt * pu * pu * cy2 + pu * pu * pu * p.y2;
        html += `<circle cx="${bx.toFixed(1)}" cy="${by.toFixed(1)}" r="6.5" fill="${solvedColor}"/>`;
      }
    }
    svgEl.innerHTML = html;
  }

  // ---------------------------------------------------------------------------
  // 3. matrixFlip (Piko/Kiri Soul): Accelerating multi-cell matrix flip/lit progression
  // ---------------------------------------------------------------------------
  function renderMatrixFlip(cellEls, u, {
    cols = 10,
    pattern = "diagonal",
    litClass = "is-lit",
    activeColor = "var(--accent, #00C4FF)",
    idleColor = "var(--surface, #F2F4F8)",
  } = {}) {
    const n = cellEls.length;
    if (!n) return;
    const rows = Math.max(1, Math.ceil(n / cols));
    for (let i = 0; i < n; i++) {
      const r = Math.floor(i / cols);
      const c = i % cols;
      let order = i / Math.max(1, n - 1);
      if (pattern === "diagonal") {
        order = (c / Math.max(1, cols - 1) + r / Math.max(1, rows - 1)) * 0.5;
      } else if (pattern === "center") {
        const dx = c - (cols - 1) * 0.5;
        const dy = r - (rows - 1) * 0.5;
        order = Math.hypot(dx, dy) / Math.max(1, Math.hypot(cols * 0.5, rows * 0.5));
      }
      // Accelerating threshold (R2 card-deal energy)
      const trig = ease.dealDelay(Math.round(order * 99), 100, 0.86);
      const localU = clamp((u - trig) / 0.14);
      const el = cellEls[i];
      if (localU > 0.01) {
        const e = ease.springOnce(localU, 0.05);
        el.classList.add(litClass);
        el.style.background = activeColor;
        el.style.transform = `scale(${(0.76 + 0.24 * e).toFixed(3)})`;
      } else {
        el.classList.remove(litClass);
        el.style.background = idleColor;
        el.style.transform = "scale(1)";
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 4. collideSlam (Kumo Soul): Hero centerpiece slams down -> surrounding items physically recoil & rotate away
  //    items: [{ el, homeX, homeY, pushX, pushY, baseRot, kickRot, popAt }]
  // ---------------------------------------------------------------------------
  function renderCollideSlam(heroEl, items, t, {
    slamAt = 1.15,
    slamDur = 0.36,
    recoilDur = 0.62,
  } = {}) {
    // 1. Hero slam with slight vertical motion blur + crisp spring settle
    if (heroEl) {
      if (t < slamAt) {
        heroEl.style.opacity = "0";
        heroEl.style.transform = "translate3d(0, -140px, 0) scale(1.16)";
        optics.directionalBlur(heroEl, 0, 0);
      } else {
        const u = clamp((t - slamAt) / slamDur);
        const e = ease.springOnce(u, 0.045);
        const dy = lerp(-140, 0, e);
        const sc = lerp(1.14, 1.0, e);
        heroEl.style.opacity = clamp(u * 4.0).toFixed(3);
        heroEl.style.transform = `translate3d(0, ${dy.toFixed(1)}px, 0) scale(${sc.toFixed(4)})`;
        optics.directionalBlur(heroEl, 0, u < 0.45 ? (1 - u / 0.45) * 14 : 0);
      }
    }
    // 2. Satellites pop in staggered, then physically recoil outward upon slam impact!
    const impactAge = Math.max(0, t - (slamAt + 0.08));
    const impactE = impactAge > 0 ? ease.springOnce(clamp(impactAge / recoilDur), 0.055) : 0;
    for (const it of items) {
      if (!it.el) continue;
      const popU = clamp((t - (it.popAt ?? 0)) / 0.28);
      if (popU <= 0.001) {
        it.el.style.opacity = "0";
        continue;
      }
      const popE = ease.springOnce(popU, 0.05);
      const x = (it.homeX ?? 0) + (it.pushX ?? 0) * impactE;
      const y = (it.homeY ?? 0) + (it.pushY ?? 0) * impactE;
      const rot = (it.baseRot ?? 0) + (it.kickRot ?? 0) * impactE;
      const dof = optics.dofRecede(impactE * 0.55, { maxBlur: 3.5, minOpacity: 0.42, minScale: 0.92 });
      const sc = lerp(0.65, 1.0, popE) * dof.scale;
      it.el.style.opacity = (clamp(popU * 2.5) * dof.opacity).toFixed(3);
      it.el.style.filter = dof.filter;
      it.el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) rotate(${rot.toFixed(2)}deg) scale(${sc.toFixed(4)})`;
    }
  }

  // ---------------------------------------------------------------------------
  // 5. doughMorph (Kumo Soul): Element organically stretches from compact pill -> full window/card
  // ---------------------------------------------------------------------------
  function renderDoughMorph(el, fromRect, toRect, u, {
    fromRadius = 40,
    toRadius = 20,
    overshoot = 0.04,
  } = {}) {
    if (!el) return;
    const e = ease.springOnce(clamp(u), overshoot);
    const x = lerp(fromRect.x, toRect.x, e);
    const y = lerp(fromRect.y, toRect.y, e);
    const w = lerp(fromRect.w, toRect.w, e);
    const h = lerp(fromRect.h, toRect.h, e);
    const r = lerp(fromRadius, toRadius, e);
    el.style.position = "absolute";
    el.style.left = `${x.toFixed(1)}px`;
    el.style.top = `${y.toFixed(1)}px`;
    el.style.width = `${Math.max(10, w).toFixed(1)}px`;
    el.style.height = `${Math.max(10, h).toFixed(1)}px`;
    el.style.borderRadius = `${Math.max(0, r).toFixed(1)}px`;
  }

  // ---------------------------------------------------------------------------
  // 6. orbitalBloom (Kiri Soul): Overlapping items fly in on curved spiral arcs & continuously revolve
  // ---------------------------------------------------------------------------
  function renderOrbitalBloom(itemEls, t, startT, dur = 0.65, {
    cx = 960,
    cy = 540,
    rx = 460,
    ry = 270,
    spinRad = Math.PI * 0.62,
    expandFrom = 1.75,
    orbitSpeedRadPerSec = 0.24,
    selectedIndex = -1,
    selectAt = 999,
  } = {}) {
    const n = itemEls.length;
    if (!n) return;
    const baseAge = Math.max(0, t - startT);
    const continuousDrift = baseAge * orbitSpeedRadPerSec;
    const selU = t >= selectAt ? ease.crispStop(clamp((t - selectAt) / 0.28)) : 0;

    for (let i = 0; i < n; i++) {
      const el = itemEls[i];
      if (!el) continue;
      const delay = ease.dealDelay(i, n, dur * 0.45);
      const u = clamp((t - (startT + delay)) / Math.max(0.15, dur * 0.65));
      if (u <= 0.001) {
        el.style.opacity = "0";
        continue;
      }
      const pt = optics.orbitalPoint(i, n, u, { cx, cy, rx, ry, spinRad, expandFrom, continuousDrift });
      const isSelected = i === selectedIndex;
      const dimAmt = selectedIndex >= 0 && !isSelected ? selU * 0.72 : 0;
      const dof = optics.dofRecede(dimAmt, { maxBlur: 5.5, minOpacity: 0.28, minScale: 0.90 });
      const sc = lerp(0.82, 1.0, ease.crispStop(u)) * (isSelected ? lerp(1, 1.14, selU) : dof.scale);
      el.style.position = "absolute";
      el.style.left = `${pt.x.toFixed(1)}px`;
      el.style.top = `${pt.y.toFixed(1)}px`;
      el.style.zIndex = String(isSelected ? 40 : 10 + i);
      el.style.opacity = (clamp(u * 3.0) * dof.opacity).toFixed(3);
      el.style.filter = dof.filter;
      el.style.transform = `translate3d(-50%, -50%, 0) scale(${sc.toFixed(4)})`;
    }
  }

  // ---------------------------------------------------------------------------
  // 7. macroBurstCut (Kiri/Apple Soul): High-tension rapid-fire 3-4 cut burst with 12px->0px focus punch!
  // ---------------------------------------------------------------------------
  function renderMacroBurstCut(layerEls, t, startT, {
    stepDur = 0.26,
    blurPeak = 11,
    scaleKick = 1.08,
  } = {}) {
    const n = layerEls.length;
    if (!n) return -1;
    const rel = t - startT;
    const activeIdx = rel < 0 ? 0 : Math.min(n - 1, Math.floor(rel / stepDur));
    const localAge = Math.max(0, rel - activeIdx * stepDur);
    const punchU = ease.snapCut(clamp(localAge / Math.min(0.14, stepDur * 0.55)));
    const blur = (1 - punchU) * blurPeak;
    const sc = lerp(scaleKick, 1.0, punchU) + Math.min(0.03, localAge * 0.025);

    for (let i = 0; i < n; i++) {
      const el = layerEls[i];
      if (!el) continue;
      if (i === activeIdx) {
        el.style.visibility = "visible";
        el.style.opacity = "1";
        el.style.transform = `scale(${sc.toFixed(4)})`;
        el.style.filter = blur < 0.2 ? "none" : `blur(${blur.toFixed(2)}px)`;
      } else {
        el.style.visibility = "hidden";
        el.style.opacity = "0";
      }
    }
    return activeIdx;
  }

  // ---------------------------------------------------------------------------
  // 8. liveScrubStage (Kumo Soul): Smooth scrub progress rail driving continuous live visual repaint
  // ---------------------------------------------------------------------------
  function renderLiveScrub(knobEl, fillEl, u, { trackWidth = 420 } = {}) {
    const k = clamp(u);
    if (fillEl) fillEl.style.width = `${(k * 100).toFixed(2)}%`;
    if (knobEl) knobEl.style.transform = `translate3d(${(k * trackWidth).toFixed(1)}px, -50%, 0)`;
    return k;
  }

  // ---------------------------------------------------------------------------
  // Optional Precision Cursor Sprite + Damped Velocity-Tilt Cursor Act
  // Clean original geometric SVG presets (hotspot strictly at (0,0)), zero third-party paths
  // ---------------------------------------------------------------------------
  const CURSOR_PATHS = {
    // Reflection about the shaft axis (1,2) maps each left vertex to its right partner.
    arrow: "M 0 0 L 0 28 L 7.6 21.2 L 13.4 32.8 L 18.2 30.4 L 12.4 18.8 L 22.4 16.8 Z",
    grab: "M -9 -3 C -9 -6 -6 -7.5 -4.5 -5 L -4.5 -10 C -4.5 -12.5 -1.5 -13 0 -10.5 L 0 -11.5 C 0 -13.8 3.2 -13.8 4.2 -11 L 4.2 -9.5 C 5.5 -11.5 8.5 -10.5 8.5 -7.5 L 8.5 1.5 C 8.5 7.5 4.8 11.5 -1 11.5 C -6.5 11.5 -10.5 7.5 -11.5 1.8 L -12.5 -2 C -13 -4.2 -10.5 -5.8 -9 -3 Z",
  };
  let _cursorPath2D = null;
  function getCursorPath2D() {
    if (!_cursorPath2D && typeof Path2D !== "undefined") {
      _cursorPath2D = { arrow: new Path2D(CURSOR_PATHS.arrow), grab: new Path2D(CURSOR_PATHS.grab) };
    }
    return _cursorPath2D;
  }

  // Canvas 2D renderer sharing the exact same original dual-stroke vector geometry, hotspot (0,0), velocity tilt & click burst
  function drawCursor2D(ctx, state, { theme = "dark", size = 34, accent = "#2563EB", alpha = 1, clickProgress = 0 } = {}) {
    if (!ctx || !state || alpha <= 0.01) return;
    const paths = getCursorPath2D();
    if (!paths) return;
    const mode = state.mode || "arrow";
    const fill = theme === "light" ? "#FFFFFF" : "#0B0D10";
    const stroke = theme === "light" ? "#0B0D10" : "#FFFFFF";
    const scale = (size / 32) * (1 - (state.pressing || 0) * 0.18);
    ctx.save();
    ctx.globalAlpha *= clamp(alpha);
    ctx.translate(state.x || 0, state.y || 0);
    if (clickProgress > 0.01 && clickProgress < 0.99) {
      const p = ease.aeSnap ? ease.aeSnap(clickProgress) : ease.crispStop(clickProgress);
      ctx.save();
      ctx.globalAlpha *= 1 - p;
      ctx.beginPath();
      ctx.arc(0, 0, (6 + 24 * p) * (size / 32), 0, Math.PI * 2);
      ctx.strokeStyle = fill;
      ctx.lineWidth = Math.max(1, 2.2 * (1 - 0.75 * p));
      ctx.stroke();
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2;
      for (let j = 0; j < 6; j++) {
        const ang = (j * Math.PI) / 3;
        ctx.beginPath();
        ctx.moveTo(Math.cos(ang) * (11 + 18 * p) * (size / 32), Math.sin(ang) * (11 + 18 * p) * (size / 32));
        ctx.lineTo(Math.cos(ang) * (14 + 24 * p) * (size / 32), Math.sin(ang) * (14 + 24 * p) * (size / 32));
        ctx.stroke();
      }
      ctx.restore();
    }
    ctx.rotate(((state.tiltDeg || 0) * Math.PI) / 180);
    ctx.scale(scale, scale);
    if (mode === "touch") {
      ctx.beginPath();
      ctx.arc(0, 0, 13, 0, Math.PI * 2);
      ctx.fillStyle = accent;
      ctx.globalAlpha *= 0.22;
      ctx.fill();
      ctx.globalAlpha = clamp(alpha);
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 1.6;
      ctx.stroke();
    } else {
      const p2d = mode === "grab" ? paths.grab : paths.arrow;
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      ctx.shadowColor = "rgba(0,0,0,0.24)";
      ctx.shadowBlur = 6;
      ctx.shadowOffsetY = 2.5;
      ctx.fillStyle = mode === "grab" ? stroke : fill;
      ctx.strokeStyle = mode === "grab" ? fill : stroke;
      ctx.lineWidth = mode === "grab" ? 2.3 : 2.6;
      ctx.stroke(p2d);
      ctx.shadowColor = "transparent";
      ctx.fill(p2d);
    }
    ctx.restore();
  }

  function createCursorSprite({ autoRetireSec=0, mode = "arrow", theme = "dark", size = 34, accent = "var(--accent, #2563EB)" } = {}) {
    const wrap = document.createElement("div");
    wrap.className = "oil-cursor-sprite";
    Object.assign(wrap.dataset,{oilCursorSprite:"1",oilCursor:"1",cursorMode:mode,cursorX:0,cursorY:0});
    wrap.dataset.mode = mode;
    wrap.dataset.theme = theme;
    wrap.style.cssText = "position:absolute;left:0;top:0;width:0;height:0;pointer-events:none;overflow:visible;transform-origin:0 0;";
    const fill = theme === "light" ? "#FFFFFF" : "#0B0D10";
    const stroke = theme === "light" ? "#0B0D10" : "#FFFFFF";
    const scale = size / 32;
    wrap.innerHTML = `
      <svg data-part="arrow" width="${36 * scale}" height="${42 * scale}" viewBox="-4 -4 36 42" style="position:absolute;left:${-4 * scale}px;top:${-4 * scale}px;overflow:visible;filter:drop-shadow(0 3px 6px rgba(0,0,0,0.24));display:${mode === "arrow" ? "block" : "none"};">
        <path d="${CURSOR_PATHS.arrow}" fill="${fill}" stroke="${stroke}" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"/>
      </svg>
      <svg data-part="grab" width="${38 * scale}" height="${38 * scale}" viewBox="-19 -19 38 38" style="position:absolute;left:${-19 * scale}px;top:${-19 * scale}px;overflow:visible;filter:drop-shadow(0 3px 6px rgba(0,0,0,0.24));display:${mode === "grab" ? "block" : "none"};">
        <path d="${CURSOR_PATHS.grab}" fill="${fill === "#0B0D10" ? "#FFFFFF" : "#0B0D10"}" stroke="${fill === "#0B0D10" ? "#0B0D10" : "#FFFFFF"}" stroke-width="2.3" stroke-linejoin="round" stroke-linecap="round"/>
      </svg>
      <svg data-part="touch" width="${36 * scale}" height="${36 * scale}" viewBox="-18 -18 36 36" style="position:absolute;left:${-18 * scale}px;top:${-18 * scale}px;overflow:visible;display:${mode === "touch" ? "block" : "none"};">
        <circle cx="0" cy="0" r="13" fill="${accent}" fill-opacity="0.18" stroke="${accent}" stroke-width="2"/>
        <circle cx="0" cy="0" r="4.5" fill="${fill}" stroke="${stroke}" stroke-width="1.6"/>
      </svg>
    `;
    wrap.autoRetireSec=autoRetireSec;
    wrap.follow=(points,t,opts)=>renderCursorAct(wrap,null,points,t,opts);
    return wrap;
  }

  function renderCursorAct(cursorEl, rippleEl, waypoints, t, { autoRetireSec=cursorEl?.autoRetireSec??0, safeMarginPx=0, viewportWidth=cursorEl?.parentElement?.clientWidth??globalThis.innerWidth, viewportHeight=cursorEl?.parentElement?.clientHeight??globalThis.innerHeight, clicks = [], tilt = false, accent = "var(--accent, #2563EB)" } = {}) {
    if (!cursorEl || !waypoints || waypoints.length === 0) return { x: 0, y: 0, pressing: 0, mode: "arrow", tiltDeg: 0 };
    function samplePos(time) {
      if (time <= waypoints[0].t) return { x: waypoints[0].x, y: waypoints[0].y, mode: waypoints[0].mode || "arrow" };
      const last = waypoints[waypoints.length - 1];
      if (time >= last.t) return { x: last.x, y: last.y, mode: last.mode || "arrow" };
      for (let i = 0; i < waypoints.length - 1; i++) {
        const a = waypoints[i], b = waypoints[i + 1];
        if (time >= a.t && time <= b.t) {
          const u = clamp((time - a.t) / Math.max(0.001, b.t - a.t));
          const e = ease.aeWhip ? ease.aeWhip(u) : ease.crispStop(u);
          if (b.cx != null && b.cy != null) {
            const m = 1 - e;
            return {
              x: m * m * a.x + 2 * m * e * b.cx + e * e * b.x,
              y: m * m * a.y + 2 * m * e * b.cy + e * e * b.y,
              mode: b.mode || a.mode || "arrow",
            };
          }
          const arcLift = Math.sin(Math.PI * e) * (b.arc ?? -28);
          return { x: lerp(a.x, b.x, e), y: lerp(a.y, b.y, e) + arcLift, mode: b.mode || a.mode || "arrow" };
        }
      }
      return { x: last.x, y: last.y, mode: last.mode || "arrow" };
    }
    const cur = samplePos(t);
    const last=Math.max(waypoints.at(-1).t,...clicks);
    const u=autoRetireSec>0?clamp((t-last)/autoRetireSec):0;
    const retire=u*u*(3-2*u);
    const {mode}=cur,x=cur.x+32*retire,y=cur.y+22*retire;
    const edge=safeMarginPx>0?clamp(Math.min(x,y,viewportWidth-x,viewportHeight-y)/safeMarginPx):1;
    const opacity=(1-retire)*edge*edge*(3-2*edge);
    if(autoRetireSec>0||safeMarginPx>0||cursorEl.dataset?.retiring){
      cursorEl.style.opacity=String(opacity);
      if(cursorEl.dataset)cursorEl.dataset.retiring="1";
    }
    let tiltDeg = 0;
    if (tilt && t >= waypoints[0].t && t < waypoints.at(-1).t) {
      const p0 = samplePos(t - 0.047);
      const p1 = samplePos(t - 0.112);
      const raw = ((x - p0.x) * -0.82 + (y - p0.y) * 0.35 + 0.21 * (p1.x - p0.x)) / 42;
      const next = samplePos(t + 0.001);
      if (Math.hypot(next.x-x, next.y-y) > 1e-7) tiltDeg = Math.tanh(raw) * 20;
    }

    if (cursorEl.dataset && cursorEl.dataset.oilCursorSprite === "1") {
      Object.assign(cursorEl.dataset,{cursorMode:mode,cursorX:x,cursorY:y});
      if (cursorEl.dataset.mode !== mode) {
        cursorEl.dataset.mode = mode;
        cursorEl.querySelectorAll("[data-part]").forEach((p) => {
          p.style.display = p.dataset.part === mode ? "block" : "none";
        });
      }
    }

    let pressing = 0;
    let rippleU = 0;
    let rippleX = x, rippleY = y;
    for (const ct of clicks) {
      const dt = t - ct;
      if (dt >= -0.02 && dt <= 0.14) {
        pressing = Math.max(pressing, Math.sin(clamp((dt + 0.02) / 0.16) * Math.PI));
      }
      if (dt >= 0 && dt <= 0.36) {
        rippleU = clamp(dt / 0.36);
        const cp = samplePos(ct);
        rippleX = cp.x;
        rippleY = cp.y;
      }
    }
    if (pressing > 0) tiltDeg = 0;
    const sc = 1 - pressing * 0.18;
    cursorEl.style.transformOrigin = "0 0";
    cursorEl.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) rotate(${tiltDeg.toFixed(2)}deg) scale(${sc.toFixed(3)})`;
    if (rippleEl) {
      if (rippleU > 0.01 && rippleU < 0.99) {
        const re = ease.aeSnap ? ease.aeSnap(rippleU) : ease.crispStop(rippleU);
        Object.assign(rippleEl.style, {left:"0px", top:"0px", transformOrigin:"50% 50%"});
        rippleEl.style.opacity = ((1 - re) * 0.85 * opacity).toFixed(3);
        rippleEl.style.transform = `translate3d(${rippleX.toFixed(1)}px, ${rippleY.toFixed(1)}px, 0) translate(-50%,-50%) scale(${(0.25 + re * 2.1).toFixed(3)})`;
      } else {
        rippleEl.style.opacity = "0";
      }
    }
    return { x, y, pressing, mode, tiltDeg, opacity };
  }

  // 10. Pure-number, zero-skin drag & subpixel scroll physics (style-agnostic, DOM or Canvas)
  // from/to describe the pin in stage pixels. The pose origin is the pin,
  // so this sampler has no dependency on an item's dimensions or DOM.
  function sampleSuspendedDrag(t,{from,to,start=0,dur=.62,pinOffset=[0,-.45],
    maxSwingDeg=9,settleSec=.22,arcBias=-.06}={}){
    const x0=from?.x??from?.[0],y0=from?.y??from?.[1],x1=to?.x??to?.[0],y1=to?.y??to?.[1];
    if(![x0,y0,x1,y1,t,start,dur,maxSwingDeg,settleSec,arcBias,pinOffset[0],pinOffset[1]].every(Number.isFinite)||
       dur<=0||settleSec<0||maxSwingDeg<0)throw Error("Invalid suspended drag");
    const u=t>=start+dur-1e-10?1:clamp((t-start)/dur),dx=x1-x0,dy=y1-y0;
    const smooth=s=>s*s*(3-2*s),p=u**3*(10+u*(-15+6*u));
    const x=u===1?x1:x0+dx*p,y=u===1?y1:y0+dy*p+4*arcBias*Math.abs(dx)*p*(1-p);
    const fade=Math.min(.45,Math.max(.04,settleSec/dur));
    const lift=smooth(clamp(u/.17))*smooth(clamp((1-u)/fade));
    let angle=0;
    if(dx!==0&&u>0&&u<1){
      // Convolve horizontal acceleration with an underdamped oscillator's
      // impulse response. Midpoint quadrature is independent of output fps.
      const omega=6/Math.max(.12,settleSec),decay=.56*omega,wd=Math.sqrt(omega**2-decay**2);
      const span=Math.min(u*dur,9/decay),dt=span/64;
      let response=0;
      for(let i=0;i<64;i++){
        const age=(i+.5)*dt,s=u-age/dur;
        const acceleration=60*dx*s*(1-s)*(1-2*s)/(dur*dur);
        response+=acceleration*Math.exp(-decay*age)*Math.sin(wd*age)*dt/wd;
      }
      angle=maxSwingDeg*Math.tanh(response/8)*lift;
    }
    return {x,y,tiltDeg:angle,lift,bodyX:x,bodyY:y,bodyAngleDeg:angle,pinOffset:[...pinOffset],
      handMode:t<start?"arrow":u<1?"hand-grab":"hand-open",settled:u===1};
  }

  function sampleDrag(t, {
    tGrab = 0,
    tDrop = 1,
    fromX = 0,
    fromY = 0,
    toX = 0,
    toY = 0,
    liftScale = 1.035,
    maxTiltDeg = 6,
    settleDur = 0.22,
  } = {}) {
    const dur = Math.max(0.05, tDrop - tGrab);
    if (t <= tGrab) {
      return { x: fromX, y: fromY, tiltDeg: 0, lift: 0, scale: 1, grabbed: false, settled: false };
    }
    if (t < tDrop) {
      const u = clamp((t - tGrab) / dur);
      const e = ease.aeWhip ? ease.aeWhip(u) : ease.crispStop(u);
      const eps = 0.015;
      const ePrev = ease.aeWhip ? ease.aeWhip(clamp(u - eps)) : ease.crispStop(clamp(u - eps));
      const eNext = ease.aeWhip ? ease.aeWhip(clamp(u + eps)) : ease.crispStop(clamp(u + eps));
      const vx = ((toX - fromX) * (eNext - ePrev)) / (2 * eps * dur);
      const liftIn = ease.crispStop(clamp((t - tGrab) / Math.min(0.14, dur * 0.35)));
      const tiltDeg = Math.tanh(vx / 1400) * maxTiltDeg;
      return {
        x: lerp(fromX, toX, e),
        y: lerp(fromY, toY, e),
        tiltDeg: Number(tiltDeg.toFixed(3)),
        lift: Number(liftIn.toFixed(4)),
        scale: Number(lerp(1, liftScale, liftIn).toFixed(4)),
        grabbed: true,
        settled: false,
      };
    }
    const su = clamp((t - tDrop) / Math.max(0.05, settleDur));
    const se = ease.springOnce ? ease.springOnce(su, 0.03) : ease.crispStop(su);
    const liftRem = clamp(1 - se);
    return {
      x: toX,
      y: toY,
      tiltDeg: 0,
      lift: Number(liftRem.toFixed(4)),
      scale: Number(lerp(liftScale, 1, se).toFixed(4)),
      grabbed: false,
      settled: su >= 0.999,
    };
  }

  function sampleScroll(t,keyframes=[],{viewport,focus,readWindow}={}) {
    const position=scrollPosition(t,keyframes);
    if(!viewport && !focus && !readWindow) return position;
    const reading=!readWindow || (t>=readWindow[0] && t<=readWindow[1]);
    return {...position,viewport,focus:reading?focus:null,reading};
  }
  function scrollPosition(t, keyframes) {
    if (!keyframes || !keyframes.length) return { scrollY: 0, velocity: 0 };
    if (t <= keyframes[0].t) return { scrollY: keyframes[0].y ?? 0, velocity: 0 };
    const last = keyframes[keyframes.length - 1];
    if (t >= last.t) return { scrollY: last.y ?? 0, velocity: 0 };
    for (let i = 0; i < keyframes.length - 1; i++) {
      const a = keyframes[i], b = keyframes[i + 1];
      if (t >= a.t && t <= b.t) {
        const span = Math.max(0.001, b.t - a.t);
        const u = clamp((t - a.t) / span);
        const fn = ease[b.ease || "aeWhip"] || ease.crispStop;
        const p = fn(u);
        const eps = 0.012;
        const dp = (fn(clamp(u + eps)) - fn(clamp(u - eps))) / (2 * eps * span);
        const y0 = a.y ?? 0, y1 = b.y ?? 0;
        return {
          scrollY: lerp(y0, y1, p),
          velocity: Number(((y1 - y0) * dp).toFixed(2)),
        };
      }
    }
    return { scrollY: last.y ?? 0, velocity: 0 };
  }

  // Exact step response to piecewise constant forcing, including free decay.
  function createAudioFlex({rate,samples},{hz=6.5,damping=.62,start=0}={}){
    if(![rate,hz,damping,start].every(Number.isFinite)||rate<=0||hz<=0||damping<0||
      !Array.isArray(samples)||!samples.every(v=>v>=0&&v<=1&&Number.isFinite(v)))throw Error("Invalid audio flex");
    const input=Float64Array.from(samples),w=2*Math.PI*hz,k=w*damping;
    const x=new Float64Array(input.length+1),v=new Float64Array(x.length);
    function step(i,dt){
      const force=input[i]??0,y=x[i]-force,b=v[i]+k*y;
      let c,s;
      if(damping>1){
        const r=Math.sqrt(k*k-w*w),p=Math.exp(-w*w/(k+r)*dt),q=Math.exp((-k-r)*dt);
        c=(p+q)/2;s=(p-q)/(2*r);
      }else{
        const r=w*Math.sqrt(1-damping*damping),e=Math.exp(-k*dt);
        c=e*Math.cos(r*dt);s=e*(r?Math.sin(r*dt)/r:dt);
      }
      return [force+y*c+b*s,v[i]*c-(k*v[i]+w*w*y)*s];
    }
    for(let i=0;i<input.length;i++)[x[i+1],v[i+1]]=step(i,1/rate);
    return {at(t){
      if(t<=start)return 0;
      const i=Math.min(input.length,Math.floor((t-start)*rate));
      return step(i,t-start-i/rate)[0];
    }};
  }

  // Normalized coordinates in the projected client rectangle. Undo preview
  // scaling so the returned coordinates can drive a sibling screen overlay.
  function projectElementPoint(targetEl, normX = 0.5, normY = 0.5, stageEl = document.querySelector(".oil-stage")) {
    const rect = targetEl.getBoundingClientRect();
    const stage = stageEl.getBoundingClientRect();
    if (!(stage.width > 0 && stage.height > 0)) throw Error("Empty cursor stage");
    return {
      x: (rect.left + rect.width * normX - stage.left) * stageEl.offsetWidth / stage.width - stageEl.clientLeft + stageEl.scrollLeft,
      y: (rect.top + rect.height * normY - stage.top) * stageEl.offsetHeight / stage.height - stageEl.clientTop + stageEl.scrollTop,
    };
  }

  const beams = new WeakMap();
  function renderCrtSnap(overlayEl, u, {
    glowColor = "#60A5FA", coreColor = "#FFFFFF", bgColor = "#000000",
  } = {}) {
    let beam = beams.get(overlayEl);
    if (!beam) {
      beam = document.createElement("div");
      beam.style.cssText = "position:absolute;top:50%;left:50%;border-radius:50%;pointer-events:none";
      overlayEl.append(beam);
      beams.set(overlayEl, beam);
    }
    const collapse = clamp(u / .54);
    const cut = clamp((u - .63) / .37);
    const width = 1 - .90 * cut * cut * (3 - 2 * cut);
    const fade = clamp(u / .02) * clamp((1 - u) / .02);
    Object.assign(overlayEl.style, {
      visibility: fade ? "visible" : "hidden", opacity: String(fade),
      pointerEvents: "none", overflow: "hidden", backgroundColor: bgColor,
    });
    Object.assign(beam.style, {
      transform: "translate(-50%, -50%)",
      width: 100 * width + "%", height: "calc(36px + " + 100 * (1-collapse)**3 + "%)",
      background: "radial-gradient(ellipse 50% 2px,"+coreColor+" 20%,transparent),"+
        "radial-gradient(ellipse closest-side,"+coreColor+" 0%, "+glowColor+" 9%,transparent 100%)",
      filter: "drop-shadow(0 0 8px "+glowColor+")",
    });
  }

  function renderKineticWordStack(rowEls, u, {
    activeIndex = 1, activeColor = "#C4FF00", inactiveColor = "#FFFFFF", inactiveOpacity = .20, punchScale = 1.04,
  } = {}) {
    const n = rowEls.length;
    Array.from(rowEls).forEach((row, i) => {
      const p = clamp((u - .42 * i / Math.max(1, n - 1)) / .58);
      const active = i === activeIndex;
      const tail = (1-p)**3;
      const y = -95 * tail * Math.cos(2 * Math.PI * p);
      const hit = Math.sin(Math.PI * p)**2 * Math.sin(2 * Math.PI * (p - .12));
      Object.assign(row.style, {
        textRendering: "geometricPrecision", willChange: "transform",
        opacity: String(active ? 1 : clamp(inactiveOpacity)), color: active ? activeColor : inactiveColor,
        transform: "translateY(" + y + "%) scale(" + (1 - .08*tail + (active ? (punchScale-1)*hit : 0)) + ")",
      });
    });
  }

  const barColors = new WeakMap();
  function renderWaveBars(barEls, t, {
    energy = .85, baseHeight = .14, color = null, activeColor = null, seed = 1,
  } = {}) {
    const gain = clamp(typeof energy === "function" ? energy(t) : energy);
    const floor = clamp(baseHeight);
    Array.from(barEls).forEach((bar, i) => {
      const phase = i * .73 + seed * 2.39996;
      const signal = .5 + .25*Math.sin(t*12 + phase) + .16*Math.sin(t*24 - phase*1.7)
        + .09*Math.sin(t*36 + phase*3.1);
      const level = gain * signal;
      bar.style.transform = "scaleY(" + (floor + (1-floor) * level) + ")";
      if (!barColors.has(bar)) barColors.set(bar, bar.style.backgroundColor);
      bar.style.backgroundColor = (activeColor && level > .56 ? activeColor : color) ?? barColors.get(bar);
    });
  }

  function createPaperGrainOverlay(host,{opacity=.045,scale=1,seed=7}={}){
    const tile=document.createElement("canvas");
    tile.width=tile.height=192;
    const ctx=tile.getContext("2d"),pixels=ctx.createImageData(192,192);
    let state=seed>>>0;
    for(let i=0;i<pixels.data.length;i+=4){
      state=(Math.imul(1664525,state)+1013904223)>>>0;
      pixels.data[i]=pixels.data[i+1]=pixels.data[i+2]=state>>>24;
      pixels.data[i+3]=255;
    }
    ctx.putImageData(pixels,0,0);
    const layer=document.createElement("div");
    layer.dataset.blurOk="backdrop";
    Object.assign(layer.style,{position:"absolute",inset:"0",pointerEvents:"none",
      opacity:String(clamp(opacity)),backgroundImage:"url("+tile.toDataURL()+")",
      backgroundSize:192*scale+"px",mixBlendMode:"soft-light"});
    host.append(layer);
    return layer;
  }

  // The lines and markers live in the same plane as the measured window.
  function createEngineeringGuides(container,opts={}){
    const host=typeof container==="string"?document.querySelector(container):container;
    const previousPosition=host.style.position,needsPosition=getComputedStyle(host).position==="static";
    if(needsPosition)host.style.position="relative";
    const el=document.createElement("div");
    Object.assign(el.style,{position:"absolute",inset:"0",pointerEvents:"none",overflow:"visible"});
    host.append(el);
    const make=(part,style)=>{
      const node=document.createElement("div");
      node.dataset.part=part;
      Object.assign(node.style,{position:"absolute",boxSizing:"border-box"},style);
      el.append(node);return node;
    };
    const border="1px dashed "+(opts.lineColor??opts.color??"#B8C0C6");
    const lines=Array.from({length:4},(_,i)=>make("guide",i<2?
      {top:"-200vmax",height:"calc(100% + 400vmax)",borderLeft:border}:
      {left:"-200vmax",width:"calc(100% + 400vmax)",borderTop:border}));
    const size=opts.anchorSize??5;
    const anchors=Array.from({length:4},()=>make("anchor",{width:size+"px",height:size+"px",
      transform:"translate(-50%,-50%)",backgroundColor:opts.anchorColor??opts.accent??"#00C4FF"}));
    let current=opts.nodeType?opts:opts.target??opts.rect??(opts.w!=null?opts:null);
    function update(input=current){
      current=input;
      const node=typeof input==="string"?host.querySelector(input):input;
      if(!node)throw Error("Missing guide target");
      let {x,y,w,h}=node;
      if(node.getBoundingClientRect){
        const style=getComputedStyle(node);
        if(node.offsetParent===host && style.transform==="none"){
          // Read local geometry before perspective, including fractional absolute offsets.
          const px=name=>parseFloat(style[name])||0;
          x=node.offsetLeft;y=node.offsetTop;w=node.offsetWidth;h=node.offsetHeight;
          if(style.position==="absolute"){
            if(style.left.endsWith("px"))x=px("left")+px("marginLeft");
            if(style.top.endsWith("px"))y=px("top")+px("marginTop");
            if(style.width.endsWith("px"))w=px("width")+(style.boxSizing==="border-box"?0:
              px("paddingLeft")+px("paddingRight")+px("borderLeftWidth")+px("borderRightWidth"));
            if(style.height.endsWith("px"))h=px("height")+(style.boxSizing==="border-box"?0:
              px("paddingTop")+px("paddingBottom")+px("borderTopWidth")+px("borderBottomWidth"));
          }
        }else{
          const a=projectElementPoint(node,0,0,host),b=projectElementPoint(node,1,1,host);
          x=a.x;y=a.y;w=b.x-x;h=b.y-y;
        }
      }
      if(![x,y,w,h].every(Number.isFinite)||w<0||h<0)throw RangeError("Invalid guide rectangle");
      lines[0].style.left=x+"px";lines[1].style.left=x+w+"px";
      lines[2].style.top=y+"px";lines[3].style.top=y+h+"px";
      anchors.forEach((a,i)=>Object.assign(a.style,{left:(x+(i%2?w:0))+"px",top:(y+(i>=2?h:0))+"px"}));
      return {x,y,w,h};
    }
    if(current)update();
    return {el,lines,anchors,update,render:update,destroy(){
      el.remove();
      if(needsPosition&&host.style.position==="relative")host.style.position=previousPosition;
    }};
  }

  // Cards share a local origin. Report projected right-edge midpoints in screen
  // pixels, or in the requested annotation layer's local coordinates.
  function layoutZStackDeck(cards,progress01,opts={}){
    const list=Array.from(cards),n=list.length,u=clamp(progress01),p=u*u*(3-2*u);
    const {stepX=52,stepY=-46,depth=85,yaw=6,perspective=1400,stage}=opts;
    if(!(perspective>0)||depth<0||Math.abs(yaw)>=90)throw RangeError("Invalid deck projection");
    for(const card of list)Object.assign(card.style,{position:"absolute",left:(opts.x??0)+"px",top:(opts.y??0)+"px",
      transformOrigin:"50% 50%"});
    const angle=yaw*p*Math.PI/180;
    // Keep the projected right edge exposed even on wide cards. Translate the
    // entire projection so the label endpoint remains at the edge midpoint.
    const metrics=list.map((card,i)=>{
      const z=i/Math.max(1,n-1),k=i*p,scale=1-.18*z*p;
      const w=card.offsetWidth/2;
      const right=w+w*scale*Math.cos(angle)*perspective/(perspective+depth*k+w*scale*Math.sin(angle));
      return {z,k,scale,right,mid:card.offsetHeight/2};
    });
    list.forEach((card,i)=>{
      const {z,k,scale,right,mid}=metrics[i];
      const tx=k*stepX+metrics[0].right-right,ty=k*stepY+metrics[0].mid-mid;
      Object.assign(card.style,{zIndex:String(n-i),opacity:String(i?p:1),
        transform:"translate("+tx+"px,"+ty+"px) perspective("+perspective+"px) translate3d(0px,0px,"+(-depth*k)+"px) rotateY("+yaw*p+"deg) scale("+scale+")",
        filter:"brightness("+(1-.55*z*p)+")"});
    });
    return list.map(card=>{
      const r=card.getBoundingClientRect();
      const point=stage?projectElementPoint(card,1,.5,stage):{x:r.right,y:r.top+r.height/2};
      const {transform,filter,opacity,zIndex}=card.style;
      return {transform,filter,opacity:Number(opacity),zIndex:Number(zIndex),anchorX:point.x,anchorY:point.y};
    });
  }
  // Resolve at call time so either script can be loaded first.
  const canvasAPI=name=>(...args)=>{
    if(!OilKit.canvas?.[name])throw Error("Load canvas-kit.js before using "+name);
    return OilKit.canvas[name](...args);
  };
  function motionCurve(name){
    if(name==="smooth")return u=>u*u*(3-2*u);
    const curve=typeof name==="function"?name:ease[name];
    if(typeof curve!=="function")throw Error("Unknown motion curve "+name);
    return curve;
  }
  function bindWindowDrag(winEl,{cursor,from,to,start=0,dur,ease:name="handPull",grabOffset=[.5,16],liftShadow=true}={}){
    if(dur!==undefined&&!(dur>0))throw Error("Expected positive drag duration");
    const clock=OilKit.handClock(start,Math.hypot(to[0]-from[0],to[1]-from[1]),dur,.05);
    const {liftAt,liftShadow:paintLift,driveHand}=OilKit.contact;
    const curve=motionCurve(name),shadow=winEl.style.boxShadow,rest=shadow||getComputedStyle(winEl).boxShadow;
    Object.assign(winEl.style,{position:"absolute",left:"0",top:"0"});
    function render(t){
      const active=t>=start&&t<clock.end,u=curve(clamp((t-start-clock.grip)/(clock.dur-clock.grip)));
      const x=lerp(from[0],to[0],u),y=lerp(from[1],to[1],u);
      winEl.style.translate=x+"px "+y+"px";
      winEl.dataset.windowDragActive=active?"1":"0";
      if(liftShadow){
        const lift=liftAt(t,start,clock.end);
        if(lift>0)paintLift(winEl,rest,lift);else winEl.style.boxShadow=shadow;
      }
      const [dx,dy]=grabOffset;
      const cursorPos=OilKit.canvas.resolveTargetPoint(winEl,{host:cursor?.el.offsetParent,
        rx:Math.abs(dx)<=1?dx:dx/(winEl.offsetWidth||1),ry:dy/(winEl.offsetHeight||1)});
      const mode=cursor?driveHand(cursor,t,clock,cursorPos):active?"hand-grab":"arrow";
      return {x,y,cursorPos,mode,active,clock};
    }
    return {clock,render};
  }
  function createOdometer(container,values,opts={}){
    if(!values.length)throw Error("Expected odometer values");
    const curve=motionCurve(opts.ease??"studioWhip");
    const strip=document.createElement("div");
    container.replaceChildren(strip);
    Object.assign(container.dataset,{scrollViewport:"1",revealClip:"true"});
    if(getComputedStyle(container).display==="inline")container.style.display="inline-block";
    Object.assign(container.style,{overflow:"hidden",whiteSpace:"nowrap",paddingBlock:"0",boxSizing:"content-box"});
    Object.assign(strip.style,{display:"flex",flexDirection:"column",width:"max-content",minWidth:"100%"});
    for(const value of values){
      const row=document.createElement("div");
      row.textContent=value;strip.append(row);
    }
    let index=0,rowHeight=0,measuredVisible=false,fontKey="";
    const fontMetrics=cs=>[cs.fontSize,cs.lineHeight,cs.fontFamily,cs.fontWeight].join("|");
    function measure(){
      const cs=getComputedStyle(container);
      measuredVisible=!!container.getClientRects().length;
      if(cs.display==="inline")container.style.display="inline-block";
      fontKey=fontMetrics(cs);
      for(const row of strip.children)row.style.cssText="flex:none";
      rowHeight=Math.ceil(Math.max(opts.rowHeight??0,(parseFloat(cs.fontSize)||16)*1.32,parseFloat(cs.lineHeight)||0,
        ...Array.from(strip.children,row=>row.scrollHeight)));
      // Some fallback fonts extend below the nominal line box. Measure
      // again after centering the baseline, and reserve equal space above it.
      for(let pass=0;pass<3;pass++){
        for(const row of strip.children)row.style.height=row.style.lineHeight=rowHeight+"px";
        const excess=Math.max(...Array.from(strip.children,row=>row.scrollHeight))-rowHeight;
        if(excess<=0||pass===2)break;
        rowHeight+=2*excess;
      }
      container.style.height=rowHeight+"px";
      position(index);
    }
    function setIndex(value){
      const visible=!!container.getClientRects().length;
      if(!visible)measuredVisible=false;
      if(rowHeight<=0||visible&&(!measuredVisible||fontKey!==fontMetrics(getComputedStyle(container))||
        strip.firstElementChild.scrollHeight>rowHeight))measure();
      return position(value);
    }
    function position(value){
      index=Math.max(0,Math.min(values.length-1,value));
      const i=Math.floor(index),offset=(i+curve(index-i))*rowHeight;
      strip.style.transform="translateY("+(-offset)+"px)";
      return offset;
    }
    // Each step begins at at/t. A numeric step is the start of its indexed row.
    function renderAt(t,steps){
      let value=0;
      for(const [i,s] of steps.entries()){
        const at=typeof s==="number"?s:s.at??s.t;
        if(t<at)break;
        const dur=s.dur??opts.dur??.56;
        value=lerp(value,s.index??i,dur>0?clamp((t-at)/dur):1);
      }
      return setIndex(value);
    }
    measure();
    return {el:container,strip,measure,setIndex,renderAt,get rowHeight(){return rowHeight}};
  }

  // One revolution is 0..9 plus a terminal zero, so 9 -> 0 travels one row.
  // Coarser columns only move during the final unit of a carry.
  function createNumberRoll(container,{from=0,to=100,decimals=0,prefix="",suffix="",start=0,
    dur=.72,ease:name="studioWhip",tabular=true,grouping=true}={}){
    if(![from,to,start,dur].every(Number.isFinite)||dur<0||!Number.isInteger(decimals)||decimals<0||
      decimals>12||!Number.isSafeInteger(Math.round(Math.max(Math.abs(from),Math.abs(to))*10**decimals)))
      throw Error("Invalid number roll range or precision");
    const curve=motionCurve(name),unit=10**decimals;
    const root=document.createElement("span"),columns=[],fixed=[];
    container.replaceChildren(root);
    Object.assign(root.style,{display:"inline-flex",alignItems:"center",whiteSpace:"nowrap",
      fontVariantNumeric:tabular?"tabular-nums":"inherit",verticalAlign:"middle"});
    function slot(kind,text){
      const el=document.createElement("span");
      el.dataset.rollPart=kind;el.textContent=text;
      el.style.flex="none";root.append(el);
      return el;
    }
    const integerCount=n=>String(Math.floor(Math.round(Math.abs(n)*unit)/unit)).length;
    let places=0,sign;
    function build(count){
      places=count;
      columns.length=fixed.length=0;root.replaceChildren();
      if(prefix)slot("prefix",prefix);
      sign=slot("sign","-");
      for(let pos=places-1;pos>=-decimals;pos--){
        if(pos===-1)slot("decimal",".");
        if(grouping&&pos>=0&&pos<places-1&&(pos+1)%3===0)
          fixed.push({el:slot("comma",","),pos:pos+1});
        const cell=slot("digit","");
        cell.style.textAlign="center";
        const reel=createOdometer(cell,["0","1","2","3","4","5","6","7","8","9","0"],{ease:u=>u});
        columns.push({pos,el:cell,reel});
      }
      if(suffix)slot("suffix",suffix);
    }
    function measure(){
      for(const {reel} of columns)reel.measure();
      return columns[0].reel.rowHeight;
    }
    function positionValue(value,rolling){
      if(!Number.isFinite(value)||!Number.isSafeInteger(Math.round(Math.abs(value)*unit)))throw Error("Invalid roll value");
      const count=Math.max(integerCount(from),integerCount(to),integerCount(value));
      if(count!==places)build(count);
      let scaled=Math.abs(value)*unit;
      if(!rolling||Math.abs(scaled-Math.round(scaled))<1e-8)scaled=Math.round(scaled);
      const visiblePlaces=integerCount(value);
      sign.style.display=value<0&&Math.round(scaled)>0?"":"none";
      for(const {el,pos} of fixed)el.style.visibility=pos<visiblePlaces?"visible":"hidden";
      for(const {el,pos,reel} of columns){
        const base=10**(pos+decimals),steps=Math.floor(scaled/base);
        const carry=clamp(scaled-steps*base-(base-1));
        const leading=pos>=visiblePlaces;
        el.style.visibility=leading?"hidden":"visible";
        reel.setIndex(steps%10+carry);
      }
      const [whole,decimal]=(Math.round(scaled)/unit).toFixed(decimals).split(".");
      const formatted=prefix+(sign.style.display==="none"?"":"-")+
        (grouping?Number(whole).toLocaleString("en-US"):whole)+(decimal?"."+decimal:"")+suffix;
      container.setAttribute("aria-label",formatted);
      return {value,formatted,rowHeight:columns[0].reel.rowHeight};
    }
    function setValue(value){return positionValue(value,false)}
    function render(t){
      const u=dur?clamp((t-start)/dur):+(t>=start);
      return positionValue(u===0?from:u===1?to:lerp(from,to,curve(u)),u>0&&u<1);
    }
    setValue(from);
    return {el:container,columns,render,setValue,measure};
  }

  // originEl is the control that was pressed. A menu opens beside it, a panel unfolds
  // out of it with its title already on. Without one, the overlay appears in place.
  function createOverlayController(el,{mode="modal",originEl,backdropEl,backgroundEl,enterAt=0,exitAt=Infinity,
    spans=[{enterAt,exitAt}],enterDur,exitDur,dimBackground=true,bgScale=.97,ease:name}={}){
    const contact=OilKit.contact,{smooth}=contact,origin=contact.resolve(originEl);
    const unfold=origin&&["modal","quicklook"].includes(mode);
    enterDur??=unfold ? .40 : .22;exitDur??=unfold ? .30 : .20;
    const curve=motionCurve(name??(unfold?"openUp":"studioWhip"));
    if(!["modal","quicklook","toast","sheet","menu"].includes(mode)||enterDur<0||exitDur<0||
      spans.some(s=>!Number.isFinite(s.enterAt)||!(s.exitAt>=s.enterAt)))throw Error("Invalid overlay timing or mode");
    const layers=[el,backdropEl].filter(Boolean).map(node=>({node,
      display:node.style.display==="none"?"":node.style.display,pointer:node.style.pointerEvents}));
    const bg=backgroundEl?.style,scale=bg?.scale,filter=bg?.filter,ledger=contact.createLedger();
    const backgroundFilter=bg?getComputedStyle(backgroundEl).filter:"none";
    const phase=(t,at,dur)=>dur>0?clamp((t-at)/dur):+(t>=at);
    function render(t){
      ledger.restore();
      let progress=0,open=0,closing=false;
      for(const s of spans){
        const inU=phase(t,s.enterAt,enterDur),outU=phase(t,s.exitAt,exitDur);
        const value=curve(inU)*(1-curve(outU));
        if(value>progress||inU>0&&outU<1){progress=value;open=outU>0?1-outU:inU;closing=outU>0}
      }
      const active=progress>0||open>0&&open<1;
      if(bg){bg.scale=scale;bg.filter=filter}
      for(const {node,display,pointer} of layers){
        node.style.display=active?display:"none";
        if(active&&getComputedStyle(node).display==="none")node.style.display="block";
        node.style.pointerEvents=active?pointer:"none";
        node.style.opacity=String(node===el&&(unfold||mode==="menu")?smooth(open/(unfold ? .16 : .45)):unfold?smooth(open/.7):progress);
      }
      if(origin)contact.flag(el,"allowOverlap",active&&open<1,"true");
      if(unfold){
        el.style.scale=el.style.translate="none";
        if(active&&progress<1){
          const from=contact.boxOf(origin),rest=contact.boxOf(el);
          contact.placeBox(ledger,el,rest,contact.tweenBox(from,rest,progress),{open:smooth((progress-.6)/.4),focal:[0,0]});
          // The title travels with the panel. The rest follows, and leaves first.
          let body=el;while(body.children.length===1&&body.firstElementChild.children.length)body=body.firstElementChild;
          [...body.children].slice(1).forEach((n,i)=>contact.fade(ledger,n,closing?smooth((open-.5)/.35):smooth((open-.16-.06*Math.min(i,3))/.3)));
        }
      }else if(mode==="menu"){
        const r=el.getBoundingClientRect(),o=origin?.getBoundingClientRect(),k=(a,b,lo,size)=>clamp(((a+b)/2-lo)/(size||1));
        if(o){el.style.transformOrigin=100*k(o.left,o.right,r.left,r.width)+"% "+100*k(o.top,o.bottom,r.top,r.height)+"%"}
        el.style.scale=String(closing?1:lerp(.86,1,progress));el.style.translate="none";
      }else{
        el.style.scale=String(lerp(({quicklook:.88,modal:.94,toast:.97,sheet:1})[mode],1,progress));
        el.style.translate="0 "+((1-progress)*(mode==="sheet"?100:mode==="toast"?-22:12))+(mode==="sheet"?"%":"px");
      }
      if(bg&&dimBackground&&mode!=="menu"&&active){
        bg.scale=String(lerp(1,bgScale,progress));
        bg.filter=(backgroundFilter==="none"?"":backgroundFilter+" ")+"brightness("+(1-.12*progress)+")";
      }
      return {active,progress};
    }
    return {el,render};
  }

  // Lists, grids and boards that make room. Each step names one change:
  //   {at,move:item,to:index}  {at,add:item,to:index,from?:element}  {at,remove:item}  {at,only:[items]}
  // Every arrangement is measured once from the real layout, so rows keep their own height.
  function createListMotion(container,{steps=[],cursor,grab=[.5,.5]}={}){
    const C=OilKit.contact,root=C.resolve(container),pick=x=>typeof x==="string"?root.querySelector(x):x;
    const giveWay=ease.bezier(.3,.05,.1,1);
    const plan=steps.map(s=>({...s,item:pick(s.move??s.add??s.remove),source:C.resolve(s.from),
      keep:s.only&&[...s.only].map(pick)})).sort((a,b)=>a.at-b.at);
    if(plan.some(s=>!Number.isFinite(s.at)||!s.item&&!s.keep))throw Error("Invalid list step");
    const added=new Set(plan.filter(s=>s.add).map(s=>s.item));
    let tracks,heights,clocks,key;
    function build(){
      const items=[...root.children].filter(n=>n.style&&!["SCRIPT","STYLE"].includes(n.tagName)&&(!n.matches("[data-list-fixed]")));
      const orders=[items.filter(n=>!added.has(n))];
      for(const s of plan){
        let order=orders.at(-1).filter(n=>n!==s.item);
        if(s.keep)order=items.filter(n=>s.keep.includes(n)).sort((a,b)=>order.indexOf(a)-order.indexOf(b));
        else if(!s.remove)order.splice(s.to??order.length,0,s.item);
        orders.push(order);
      }
      if(getComputedStyle(root).display.includes("flex"))for(const n of items)n.style.flexShrink="0";
      const {base,states}=C.measureOrders(root,items,orders);
      tracks=new Map(items.map(n=>[n,{base:base.slots.get(n),start:states[0].slots.get(n),shown:states[0].slots.has(n),moves:[],show:[]}]));
      const depth=(slots,skip)=>Math.max(0,...[...slots].filter(([n])=>n!==skip).map(([,p])=>p.y+p.h));
      heights={start:states[0].height,moves:[],pad:states[0].height-depth(states[0].slots)};
      // A new item flies in from its source only through free space. If other items lie in
      // the way, it slides into its own gap from the side the source is on.
      const origin=root.getBoundingClientRect(),space=C.layerSpace(root.offsetParent),zero=[root.offsetLeft,root.offsetTop];
      const inside=getComputedStyle(root).position!=="static";
      function route(source,b,others){
        const r=source.getBoundingClientRect(),shift=inside?[root.clientLeft,root.clientTop]:[-zero[0],-zero[1]];
        const a={x:(r.left-origin.left)/space.sx-shift[0],y:(r.top-origin.top)/space.sy-shift[1],w:r.width/space.sx,h:r.height/space.sy};
        const dx=a.x+a.w/2-b.x-b.w/2,dy=a.y+a.h/2-b.y-b.h/2,size=Math.min(1,Math.max(a.w/b.w,.2));
        const blocked=Array.from({length:12},(_,i)=>i/12).some(u=>{
          const z=lerp(size,1,u),x=b.x+b.w/2+dx*(1-u),y=b.y+b.h/2+dy*(1-u);
          return others.some(o=>Math.abs(x-o.x-o.w/2)<(o.w+b.w*z)/2-2&&Math.abs(y-o.y-o.h/2)<(o.h+b.h*z)/2-2);
        });
        return blocked?{side:Math.sign(dx)||1}:{dx,dy,size};
      }
      clocks=plan.map((s,k)=>{
        const from=states[k].slots,to=states[k+1].slots,own=s.item&&tracks.get(s.item);
        let clock={start:s.at,end:s.at+.34,dur:.34,peak:s.at+.08},when=()=>s.at+.05;
        if(s.move!=null){
          const a=from.get(s.item),b=to.get(s.item),dx=b.x-a.x,dy=b.y-a.y,span=Math.hypot(dx,dy)||1;
          clock=OilKit.handClock(s.at,span,s.dur,.05);
          own.moves.push({t:s.at,dur:clock.dur,to:b,curve:u=>clock.at(s.at+u*clock.dur),held:true});
          const reach=(Math.abs(dx)*a.w+Math.abs(dy)*a.h)/span/2;
          // A neighbour yields when the leading edge reaches its middle.
          when=n=>{
            const m=from.get(n);
            const share=((m.x+m.w/2-a.x-a.w/2)*dx+(m.y+m.h/2-a.y-a.h/2)*dy)/span-reach;
            return s.at+clock.dur*C.timeAt(u=>clock.at(s.at+u*clock.dur),clamp(share/span,.02,.9));
          };
        }else{
          const order=orders[k+1],at=s.item?(s.remove?orders[k].indexOf(s.item):order.indexOf(s.item)):0;
          // Closing a gap ripples outward. Opening one moves the block together, so rows never collide.
          when=n=>s.at+(s.add ? 0 : .07+.018*Math.min(6,Math.abs(order.indexOf(n)-at)));
        }
        for(const [n,track] of tracks){
          const a=from.get(n),b=to.get(n);
          if(a&&b&&n!==(s.move!=null?s.item:null)&&(Math.abs(a.x-b.x)>.01||Math.abs(a.y-b.y)>.01))track.moves.push({t:when(n),dur:.32,to:b,curve:giveWay});
          if(!a&&b){
            track.moves.push({t:s.at,dur:0,to:b,curve:()=>1});
            const flight=s.source&&route(s.source,b,[...to].filter(([m])=>m!==n).map(([,p])=>p));
            track.show.push({t:s.at+(flight?.side ? .12 : .09),on:true,flight});
          }
          if(a&&!b)track.show.push({t:s.at,on:false});
        }
        heights.moves.push({t:s.at+(s.move!=null?0:.05),dur:.34,to:states[k+1].height});
        return clock;
      });
      root.style.overflow=root.style.overflow||"visible";
    }
    // Interrupted moves continue from where the item actually is.
    function slotAt(track,t){
      let at=track.start??track.moves[0]?.to??track.base,last=null;
      for(const m of track.moves){
        if(t<m.t)break;
        const next=track.moves[track.moves.indexOf(m)+1],stop=Math.min(t,next?.t??Infinity);
        const u=m.dur?m.curve(clamp((stop-m.t)/m.dur)):1;
        at={x:lerp(at.x,m.to.x,u),y:lerp(at.y,m.to.y,u)};last=m;
      }
      return {...at,move:last};
    }
    function render(t){
      const now=root.clientWidth+"|"+root.childElementCount;
      if(key!==now){key=now;build()}
      let height=heights.start,owned=false;
      for(const m of heights.moves)height=lerp(height,m.to,giveWay(clamp((t-m.t)/m.dur)));
      let depth=0;
      for(const [n,track] of tracks){
        let shown=+track.shown,route=null,flight=1;
        for(const s of track.show)if(t>=s.t){
          route=s.on?s.flight:null;
          if(route){flight=route.side?ease.crispStop(clamp((t-s.t)/.4)):ease.handPull(clamp((t-s.t)/.42));shown=C.smooth((t-s.t)/(route.side ? .16 : .08))}
          else shown=s.on?C.smooth((t-s.t)/.2):1-C.smooth((t-s.t)/.16);
        }
        C.flag(n,"allowOverlap",!!route&&flight<1,"true");
        const {x,y,move}=slotAt(track,t);
        // The tray follows its last visible row instead of racing ahead of it.
        if(shown>.5&&!route&&!move?.held)depth=Math.max(depth,y+track.base.h);
        let dx=x-track.base.x,dy=y-track.base.y,size=lerp(.965,1,shown);
        if(route&&flight<1){
          size=route.side?1:lerp(route.size,1,flight);
          const off=route.side?.22*track.base.w*route.side*(1-flight):0;
          dx+=route.side?off:route.dx*(1-flight);dy+=route.side?0:route.dy*(1-flight);
          // Sliding in stays within the item's own gap.
          if(route.side)n.style.clipPath=off>0?"inset(-40px "+off+"px -40px 0)":"inset(-40px 0 -40px "+-off+"px)";
        }
        if(!(route?.side&&flight<1)&&route?.side)n.style.clipPath="";
        Object.assign(n.style,{translate:dx+"px "+dy+"px",scale:String(size),opacity:shown<1?String(shown):"",visibility:shown>0?"":"hidden"});
      }
      const moving=heights.moves.some(m=>t>=m.t&&t<m.t+.5);
      Object.assign(root.style,{boxSizing:"border-box",height:(moving?Math.max(height,depth+heights.pad):height)+"px"});
      for(const [k,s] of plan.entries()){
        if(s.move==null)continue;
        const n=s.item,{start,end}=clocks[k],next=plan.find((q,i)=>i>k&&q.item===n);
        if(t<start-.07||next&&t>=next.at-.07)continue;
        const lift=C.liftAt(t,start,end),rest=n.dataset.listShadow??=n.style.boxShadow;
        const flat=C.isFlat(n)||!!root.closest('[data-oil-flat="1"]');
        n.dataset.windowDragActive=t>=start&&t<end?"1":"0";
        if(getComputedStyle(n).position==="static")n.style.position="relative";
        n.style.zIndex=lift>0?"5":"";
        if(lift>0){n.style.scale=String(1+.018*lift);if(!flat)C.liftShadow(n,rest||getComputedStyle(n).boxShadow,lift)}
        else n.style.boxShadow=rest;
        if(cursor&&t<end+.2){C.driveHand(cursor,t,{start,end},OilKit.canvas.resolveTargetPoint(n,{rx:grab[0],ry:grab[1],host:cursor.el.offsetParent}));owned=true}
      }
      return {height,owned,clocks};
    }
    return {el:root,render,measure(){key=null},get clocks(){if(!clocks)render(-1e9);return clocks}};
  }

  function createSplitView(container,{leftEl,rightEl,dividerEl,defaultRatio=.5,minRatio=.24,maxRatio=.76}){
    if(minRatio<0||maxRatio>1||minRatio>maxRatio)throw Error("Invalid split ratio");
    if(getComputedStyle(container).position==="static")container.style.position="relative";
    Object.assign(container.style,{display:"flex",flexDirection:"row",gap:"0",overflow:"hidden"});
    const curve=motionCurve("smooth");
    const panes=[leftEl,rightEl].map(el=>{
      const display=el.style.display==="none"?"":el.style.display;
      Object.assign(el.style,{overflow:"hidden",position:"relative",boxSizing:"border-box",minWidth:"0",
        flex:"none",contain:"paint",isolation:"isolate"});
      return {el,display};
    });
    if(dividerEl)Object.assign(dividerEl.style,{position:"absolute",top:"0",bottom:"0",translate:"-50% 0",zIndex:"1"});
    function render({active=true,progress=1,ratio=defaultRatio}={}){
      const u=active?clamp(progress):0;
      const split=lerp(1,clamp(ratio,minRatio,maxRatio),curve(u));
      for(const [{el,display},share] of [[panes[0],split],[panes[1],1-split]]){
        el.style.width=share*100+"%";
        el.style.display=share?display:"none";
        if(share&&getComputedStyle(el).display==="none")el.style.display="block";
        el.dataset.splitTransition=u>0&&u<1?"1":"0";
      }
      if(dividerEl){
        dividerEl.style.left=split*100+"%";
        dividerEl.style.display=u?"block":"none";
        dividerEl.style.opacity=String(u);
      }
      return {ratio:split,progress:u};
    }
    return {render};
  }

  function createWindowStack(stageEl,windows,{titlebarAppEl,missionControl={}}={}){
    const {padX=48,padY=64,gap=28,topBarH=32,dockH=86}=missionControl;
    const missionCurve=motionCurve("smooth"),launchCurve=motionCurve("snappyGlide");
    const entries=new Map(windows.map(w=>{
      const {el,openRect:r,trafficLightsEl:lights}=w;
      if(!(r?.w>0&&r.h>0))throw Error("Invalid window rectangle");
      const display=el.style.display==="none"?"":el.style.display;
      Object.assign(el.style,{position:"absolute",boxSizing:"border-box",left:"0",top:"0",
        width:r.w+"px",height:r.h+"px",transformOrigin:"0 0"});
      const bulbs=lights?(lights.childElementCount?[...lights.children]:[lights]):[];
      return [w.id,{...w,display,bulbs:bulbs.map(b=>[b,b.style.backgroundColor,b.style.borderColor])}];
    }));
    if(entries.size!==windows.length)throw Error("Duplicate window id");
    if(getComputedStyle(stageEl).position==="static")stageEl.style.position="relative";
    function fit(r,box){
      const scale=Math.min(box.w/r.w,box.h/r.h,1);
      return {x:box.x+(box.w-r.w*scale)/2,y:box.y+(box.h-r.h*scale)/2,scale};
    }
    function tween(a,b,u){
      return {x:lerp(a.x,b.x,u),y:lerp(a.y,b.y,u),scale:lerp(a.scale,b.scale,u)};
    }
    function render({activeId,openIds=[],missionControlProgress=0,launch}={}){
      const ids=[...new Set(openIds)].filter(id=>entries.has(id));
      const current=ids.includes(activeId)?activeId:ids.at(-1);
      if(titlebarAppEl)titlebarAppEl.textContent=entries.get(current)?.appName??"";
      const p=missionCurve(clamp(missionControlProgress));
      const W=stageEl.clientWidth,H=stageEl.clientHeight;
      const cols=Math.max(1,Math.min(ids.length,Math.ceil(Math.sqrt(ids.length*W/Math.max(1,H)))));
      const rows=Math.max(1,Math.ceil(ids.length/cols));
      const cw=Math.max(0,(W-2*padX-(cols-1)*gap)/cols);
      const ch=Math.max(0,(H-topBarH-dockH-2*padY-(rows-1)*gap)/rows);
      const rects=[];
      for(const [id,{el,openRect:r,dockRect,display,bulbs}] of entries){
        const i=ids.indexOf(id),active=i>=0&&id===current;
        el.dataset.windowActive=active?"1":"0";
        if(i>=0&&!active&&missionControlProgress<.05)el.dataset.windowInactive="true";
        else delete el.dataset.windowInactive;
        for(const [bulb,color,border] of bulbs){
          bulb.style.backgroundColor=active?color:"#D1D5DB";
          bulb.style.borderColor=active?border:"#C5CBD3";
        }
        el.style.display=i<0?"none":display;
        if(i<0)continue;
        if(getComputedStyle(el).display==="none")el.style.display="block";
        el.style.zIndex=String(active?ids.length+1:i+1);
        const tile={x:padX+(i%cols)*(cw+gap),y:topBarH+padY+Math.floor(i/cols)*(ch+gap),w:cw,h:ch};
        let pose={x:r.x,y:r.y,scale:1};
        if(launch?.id===id&&dockRect)
          pose=tween(fit(r,dockRect),pose,launchCurve(clamp(launch.progress)));
        const {x,y,scale}=tween(pose,fit(r,tile),p);
        el.style.transform="translate("+x+"px,"+y+"px) scale("+scale+")";
        rects.push({id,x,y,w:r.w*scale,h:r.h*scale,active});
      }
      return rects;
    }
    return {render};
  }

  // Undo the current host's translation and scale before solving. Repeated
  // calls after applying the returned transform must not accumulate drift.
  function focusStageRegion(targetEl,{hostEl,workspaceEl,hudKeepFixed=false,stageW,stageH,
    safeInsetBottom=0,safeInsetTop=0,scale=1.14,pad=36,clampToBounds=true}={}){
    const workspace=workspaceEl??(hudKeepFixed?targetEl.closest("[data-oil-workspace],[data-workspace]"):null);
    if(hudKeepFixed&&!workspace)throw Error("Use workspaceEl or mark a [data-oil-workspace] separate from the HUD");
    const host=workspace??hostEl??targetEl.offsetParent??document.documentElement;
    if(!host.contains(targetEl))throw Error("Focus target outside workspace");
    const stage=workspace?(hostEl??workspace.parentElement):host;
    const b=host.getBoundingClientRect(),r=targetEl.getBoundingClientRect();
    const w=host.offsetWidth,h=host.offsetHeight,W=stageW??stage.offsetWidth,H=stageH??stage.offsetHeight;
    const top=safeInsetTop,bottom=H-safeInsetBottom,room=bottom-top;
    if(![W,H,scale,pad,top,safeInsetBottom].every(Number.isFinite)||top<0||safeInsetBottom<0||pad<0||
      !(b.width>0&&b.height>0&&w>0&&h>0&&W>0&&room>0&&scale>0))throw Error("Invalid stage or safe insets");
    const x0=(r.left-b.left)*w/b.width,y0=(r.top-b.top)*h/b.height;
    const tw=r.width*w/b.width,th=r.height*h/b.height;
    const fixed=!!workspace||top>0||safeInsetBottom>0;
    const fit=Math.min((W-2*Math.min(pad,W/4))/(tw||1),(room-2*Math.min(pad,room/4))/(th||1));
    const z=fixed?Math.min(scale,fit):clampToBounds?Math.max(W/w,H/h,Math.min(scale,fit)):scale;
    let x=W/2-(x0+tw/2)*z,y=top+room/2-(y0+th/2)*z;
    if(clampToBounds){
      if(w*z>=W)x=clamp(x,W-w*z,0);
      if(h*z>=room)y=clamp(y,bottom-h*z,top);
    }
    if(fixed){
      x=clamp(x,-x0*z,W-(x0+tw)*z);
      y=clamp(y,top-y0*z,bottom-(y0+th)*z);
    }
    const css=getComputedStyle(host),[ox,oy]=css.transformOrigin.split(" ").map(parseFloat);
    if(stage!==host){
      // Recover the untransformed workspace offset even on a repeated seek.
      const m=new DOMMatrix(css.transform),base=stage.getBoundingClientRect();
      x-=(b.left-base.left)*stage.offsetWidth/base.width-m.e-ox*(1-m.a);
      y-=(b.top-base.top)*stage.offsetHeight/base.height-m.f-oy*(1-m.d);
    }
    const transform="translate("+(x+ox*(z-1))+"px,"+(y+oy*(z-1))+"px) scale("+z+")";
    return {x,y,scale:z,transform,apply(){host.style.transform=transform}};
  }

  function createSceneDeck(scenes){
    const entries=scenes.map(s=>({...s,display:s.el.style.display==="none"?"":s.el.style.display,
      visibility:s.el.style.visibility==="hidden"?"visible":s.el.style.visibility}));
    return {render(t){
      return entries.map(({id,el,start,end,enterDur=0,exitDur=0,display,visibility})=>{
        const active=t>=start-enterDur&&t<=end+exitDur;
        el.style.display=active?display:"none";el.style.visibility=active?visibility:"hidden";
        if(active){
          const css=getComputedStyle(el);
          if(css.display==="none")el.style.display="block";
          if(css.visibility==="hidden")el.style.visibility="visible";
        }
        return {id,active,enterU:enterDur?clamp((t-start+enterDur)/enterDur):+(t>=start),
          exitU:exitDur?clamp((t-end)/exitDur):+(t>=end),localT:t-start};
      });
    }};
  }

  OilKit.mechanics = {
    bindWindowDrag,createOdometer,createNumberRoll,createSceneDeck,
    createOverlayController,createSplitView,createWindowStack,focusStageRegion,
    studioTilt:canvasAPI("studioTilt"),cameraDrift:canvasAPI("cameraDrift"),applyStudioTilt:canvasAPI("applyStudioTilt"),
    drawPikoCursor:canvasAPI("drawPikoCursor"),createPikoCursor:canvasAPI("createPikoCursor"),
    createEngineeringGuides,layoutZStackDeck,
    createListMotion,
    createPaperGrainOverlay,
    renderCrtSnap,
    renderKineticWordStack,
    renderWaveBars,
    projectElementPoint,
    createAudioFlex,
    path: OilKit.path,
    createPixelWash,
    renderWireUntangle,
    renderMatrixFlip,
    renderCollideSlam,
    renderDoughMorph,
    renderOrbitalBloom,
    renderMacroBurstCut,
    renderLiveScrub,
    createCursorSprite,
    drawCursor2D,
    renderCursorAct,
    sampleDrag,sampleSuspendedDrag,
    sampleScroll,
  };
})(window);

;
// ---- optics.js ----
// Optional browser primitives. All samples are functions of the current inputs.
(function (kit) {
  'use strict';
  const clamp = x => Math.max(0, Math.min(1, x));
  const lenses = new WeakMap();

  function noiseTile(doc, seed) {
    const canvas = doc.createElement('canvas');
    canvas.width = canvas.height = 128;
    const ctx = canvas.getContext('2d'), pixels = ctx.createImageData(128, 128);
    let state = seed | 0;
    for (let i = 0; i < pixels.data.length; i += 4) {
      state = (Math.imul(state, 1664525) + 1013904223) | 0;
      pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = state >>> 24;
      pixels.data[i + 3] = 255;
    }
    ctx.putImageData(pixels, 0, 0);
    return 'url(' + canvas.toDataURL() + ')';
  }

  // Use a scene container, including for video/canvas. No cloned DOM or stale frames.
  // Position in px, rotation in degrees, focus coordinates in fractions of local size.
  function applyCameraLens(el, {
    perspective = 1200, rx = 0, ry = 0, rz = 0, tx = 0, ty = 0, scale = 1,
    dofPx = 0, focusX = .5, focusY = .5, focusRadius = .25,
    halation = 0, subpixel = 0, grain = 0, seed = 1
  } = {}) {
    let state = lenses.get(el);
    if (!state) {
      const {transform, position, isolation} = el.style;
      state = {transform, position, isolation, layers: new Map()};
      lenses.set(el, state);
    }
    const {layers} = state;
    const tilted = rx || ry || rz;
    const pose = tilted || tx || ty || scale !== 1;
    const translation = `translate(${tx}px,${ty}px)`;
    const camera = tilted
      ? `perspective(${perspective}px) ${translation} rotateX(${rx}deg) rotateY(${ry}deg) rotateZ(${rz}deg)`
      : translation;
    el.style.transform = pose
      ? `${camera} scale(${scale}) ${state.transform === 'none' ? '' : state.transform}`
      : state.transform;

    function layer(name, enabled, css) {
      let node = layers.get(name);
      if (!enabled) {
        node?.remove();
        layers.delete(name);
        return;
      }
      if (!node) {
        node = el.ownerDocument.createElement('div');
        node.setAttribute('aria-hidden', 'true');
        node.dataset.oilOptic = name;
        node.style.cssText = 'position:absolute;inset:0;pointer-events:none;border-radius:inherit;z-index:' +
          (2147483640 + ['halation','dof','subpixel','grain'].indexOf(name));
        layers.set(name, node);
      }
      if (node.parentNode !== el) el.appendChild(node);
      Object.assign(node.style, css);
    }
    if (dofPx > 0 || halation > 0 || grain > 0 || subpixel > 0) {
      if (getComputedStyle(el).position === 'static') el.style.position = 'relative';
      el.style.isolation = 'isolate';
    } else {
      el.style.position = state.position;
      el.style.isolation = state.isolation;
    }
    layer('halation', halation > 0, {
      backdropFilter: 'brightness(.66) contrast(3) blur(5px)',
      mixBlendMode: 'screen', opacity: clamp(halation) * .32
    });
    if (dofPx > 0) {
      const short = Math.min(el.clientWidth, el.clientHeight);
      const r = Math.max(0, focusRadius) * short;
      layer('dof', true, {
        backdropFilter: `blur(${dofPx}px)`,
        maskImage: `radial-gradient(circle at ${focusX * 100}% ${focusY * 100}%, transparent ${r}px, #000 ${r + short * .32}px)`
      });
    } else layer('dof', false);
    layer('subpixel', subpixel > 0, {
      backgroundImage: 'repeating-linear-gradient(90deg,#f00 0 1px,#0f0 1px 2px,#00f 2px 3px)',
      mixBlendMode: 'multiply', opacity: clamp(subpixel) * .18
    });
    if (grain > 0 && (state.seed !== seed || !state.noise)) {
      state.noise = noiseTile(el.ownerDocument, seed);
      state.seed = seed;
    }
    layer('grain', grain > 0, {backgroundImage: state.noise, mixBlendMode: 'overlay', opacity: clamp(grain) * .32});
    return function reset() {
      if (lenses.get(el) !== state) return;
      for (const node of layers.values()) node.remove();
      Object.assign(el.style, {transform: state.transform, position: state.position, isolation: state.isolation});
      lenses.delete(el);
    };
  }

  // zoom=1 fits the wall. At max(cols,rows) the selected cell fills the view.
  // Animation parameters may also be functions of t. The caller owns clearing.
  function drawPhotoWall(ctx, images, t, opts = {}) {
    const {cols = 8, rows = 5, w = ctx.canvas.width, h = ctx.canvas.height,
      heroIndex = Math.floor(rows / 2) * cols + Math.floor(cols / 2),
      gapPx = 0, borderRadius = 0, cover = true} = opts;
    if (!images.length) return 0;
    if (![cols,rows].every(x => Number.isInteger(x) && x > 0) || !(w > 0 && h > 0)) throw RangeError('Invalid wall size');
    const at = (k, d) => typeof opts[k] === 'function' ? opts[k](t) : opts[k] ?? d;
    const z = at('zoom', 1), theta = at('tiltDeg', 0) * Math.PI / 180;
    const vignette = clamp(at('vignette', .22));
    const cw = w / cols, ch = h / rows, tw = cw - gapPx, th = ch - gapPx;
    if (!(tw > 0 && th > 0 && z > 0)) throw RangeError('Invalid zoom or gap');
    const hero = Math.max(0, Math.min(cols * rows - 1, Math.floor(heroIndex)));
    const u = clamp((z - 1) / (Math.max(cols, rows, 2) - 1)), lock = u*u*(3-2*u);
    // Interpolate in screen space so an off-centre hero never swings out of frame.
    const follow = z > 1 ? 1 - (1-lock)/z : 0;
    const ox = w/2 + ((hero%cols + .5)*cw - w/2)*follow;
    const oy = h/2 + ((Math.floor(hero/cols) + .5)*ch - h/2)*follow;
    const cx = w/2 + at('panX', 0), cy = h/2 + at('panY', 0);
    const cos = Math.cos(theta), sin = Math.sin(theta);
    const dx = z*(Math.abs(cos)*tw + Math.abs(sin)*th)/2;
    const dy = z*(Math.abs(sin)*tw + Math.abs(cos)*th)/2;
    let drawn = 0;
    ctx.save();
    try {
      ctx.beginPath(); ctx.rect(0,0,w,h); ctx.clip();
      ctx.save();
      try {
        ctx.translate(cx,cy); ctx.rotate(theta); ctx.scale(z,z); ctx.translate(-ox,-oy);
        for (let i=0; i<cols*rows; i++) {
          const x = (i%cols + .5)*cw, y = (Math.floor(i/cols) + .5)*ch;
          const px = cx + z*((x-ox)*cos - (y-oy)*sin);
          const py = cy + z*((x-ox)*sin + (y-oy)*cos);
          if (px+dx<=0 || px-dx>=w || py+dy<=0 || py-dy>=h) continue;
          const img = images[i%images.length];
          const iw = img?.videoWidth || img?.naturalWidth || img?.width;
          const ih = img?.videoHeight || img?.naturalHeight || img?.height;
          if (!iw || !ih || img.complete === false || img.readyState < 2) continue;
          const k = (cover ? Math.max : Math.min)(tw/iw,th/ih);
          const dw = cover ? tw : iw*k, dh = cover ? th : ih*k;
          const sw = dw/k, sh = dh/k;
          if (borderRadius > 0) {
            ctx.save(); ctx.beginPath();
            ctx.roundRect(x-dw/2,y-dh/2,dw,dh,borderRadius); ctx.clip();
          }
          try { ctx.drawImage(img,(iw-sw)/2,(ih-sh)/2,sw,sh,x-dw/2,y-dh/2,dw,dh); drawn++; }
          finally { if (borderRadius > 0) ctx.restore(); }
        }
      } finally { ctx.restore(); }
      if (vignette) {
        ctx.translate(w/2,h/2); ctx.scale(w/2,h/2);
        const grad = ctx.createRadialGradient(0,0,.38,0,0,Math.SQRT2);
        grad.addColorStop(0,'transparent'); grad.addColorStop(1,`rgba(0,0,0,${vignette})`);
        ctx.fillStyle = grad; ctx.fillRect(-1,-1,2,2);
      }
    } finally { ctx.restore(); }
    return drawn;
  }

  // Each pair is [velocity interpolation, its exact primitive on [0,1]].
  const curves = new Map([
    ['linear', [u=>u, u=>u*u/2]],
    ['smooth', [u=>u*u*(3-2*u), u=>u*u*u*(1-u/2)]],
    ['easeIn', [u=>u*u, u=>u*u*u/3]],
    ['easeOut', [u=>u*(2-u), u=>u*u*(1-u/3)]]
  ]);
  function speedRamp(t, segments) {
    if (!Number.isFinite(t) || !segments?.length) throw RangeError('Expected time and segments');
    const start = segments[0].from, end = segments.at(-1).to;
    const sample = Math.min(end,Math.max(start,t));
    let time = 0, speed = segments[0].speed, previous = speed, cursor = start;
    for (const {from,to,speed:target,ease='smooth'} of segments) {
      const curve = curves.get(ease === 'easeInOut' ? 'smooth' : ease);
      if (!curve || ![from,to,target].every(Number.isFinite) || to<=from || from<cursor)
        throw RangeError('Invalid ramp interval, speed or ease');
      time += Math.max(0, Math.min(sample,from)-cursor)*previous;
      const duration = to-from, u = clamp((sample-from)/duration);
      time += duration*(previous*u + (target-previous)*curve[1](u));
      if (sample >= from) speed = previous + (target-previous)*curve[0](u);
      cursor = to; previous = target;
    }
    return {time,speed,progress:(sample-start)/(end-start)};
  }
  function slowMoBeat(t, center, radius = .6, strength = .75) {
    if (!Number.isFinite(t)) throw RangeError('Invalid beat time');
    const beats = Array.isArray(center) ? [...center].sort((a,b)=>a.center-b.center) : [{center}];
    let end = -Infinity, result = t;
    for (const {center:c, radius:r=radius, strength:k=strength} of beats) {
      if (![c,r,k].every(Number.isFinite) || r<=0 || k<0 || k>=1 || c-r<end)
        throw RangeError('Invalid or overlapping slow motion beats');
      end = c+r;
      const d = t-c;
      if (t>c-r && t<end && Math.abs(d)<r) result = t-k*d*(1-(d/r)**2)**3;
    }
    return result;
  }
  kit.optics = Object.assign(kit.optics || {}, {applyCameraLens,drawPhotoWall,speedRamp,slowMoBeat});
})(window.OilKit ||= {});

;
// ---- transitions.js ----
// Oil Video: physical cross-scene handoffs. Every call is an absolute-time seek.
(function (global) {
  const OilKit = global.OilKit;
  if (!OilKit) throw new Error("Load motion-kit.js before transitions.js");
  const { ease, optics } = OilKit;
  const { clamp, lerp } = ease;

  const contact = OilKit.contact;
  const { smooth } = contact;
  // A push ends sooner: a slow tail would leave a rim of the old scene on screen.
  const pushCurve = ease.bezier(0.6, 0, 0.3, 1);
  const morphLedger = contact.createLedger();
  let morphBackdrop = null;

  function clearMorphArtifacts() {
    morphLedger.restore();
    morphBackdrop?.remove();
    morphBackdrop = null;
  }

  // Lift a scene's own surface out of its content, so it can arrive over the other
  // scene first: as a crisp page growing with box, or as a fade without one.
  // A scene without a surface lets the other one fade instead.
  function raiseVeil(top, under, k, box) {
    if (!contact.opaque(top)) {
      if (!box) under.style.opacity = String(1 - k);
      return;
    }
    const cs = getComputedStyle(top), layer = document.createElement("div");
    layer.dataset.oilTransition = "1";
    layer.setAttribute("aria-hidden", "true");
    Object.assign(layer.style, { position: "absolute", inset: "0", zIndex: "3", pointerEvents: "none", opacity: box ? "1" : String(k),
      backgroundColor: cs.backgroundColor, backgroundImage: cs.backgroundImage, backgroundSize: cs.backgroundSize,
      backgroundPosition: cs.backgroundPosition, backgroundRepeat: cs.backgroundRepeat });
    morphLedger.set(top, "background", "none");
    // The surface now hides the words below, so overlapping boxes are not two readable texts.
    contact.flag(top, "allowOverlap", k > 0.8, "true");
    top.before(layer);
    if (box) contact.clipTo(morphLedger, layer, box);
    morphBackdrop = layer;
  }

  function resetSceneStyle(el) {
    if (!el) return;
    el.dataset.oilTransition = "0";
    el.style.visibility = "hidden";
    el.style.opacity = "0";
    el.style.transform = "none";
    el.style.transformOrigin = "50% 50%";
    el.style.zoom = "1";
    el.style.width = "";
    el.style.height = "";
    el.style.zIndex = "1";
    el.style.clipPath = "none";
    el.style.boxShadow = "";
    optics.directionalBlur(el, 0, 0);
    el.style.filter = "none";
    contact.flag(el, "allowOverlap", false);
    contact.flag(el, "clipOk", false);
  }

  function showSceneBase(el, z = 2) {
    if (!el) return;
    el.dataset.oilTransition = "0";
    el.style.visibility = "visible";
    el.style.opacity = "1";
    el.style.transform = "none";
    el.style.transformOrigin = "50% 50%";
    el.style.zoom = "1";
    el.style.width = "";
    el.style.height = "";
    el.style.zIndex = String(z);
    el.style.clipPath = "none";
    el.style.boxShadow = "";
    optics.directionalBlur(el, 0, 0);
    el.style.filter = "none";
    contact.flag(el, "allowOverlap", false);
    contact.flag(el, "clipOk", false);
  }

  function markSeam(elA, elB) {
    if (elA) elA.dataset.oilTransition = "1";
    if (elB) elB.dataset.oilTransition = "1";
  }

  // 1. polarityCut: 0-frame bright/dark or scale inversion cut + optional 2-frame punch settle
  function polarityCut(elA, elB, t, cutT, { punchScale = 1.028, punchDur = 0.085 } = {}) {
    if (t < cutT) {
      showSceneBase(elA, 2);
      resetSceneStyle(elB);
      return { phase: "A" };
    }
    resetSceneStyle(elA);
    showSceneBase(elB, 3);
    const dt = t - cutT;
    if (dt < punchDur && punchScale !== 1) {
      const u = ease.snapCut(dt / punchDur);
      const sc = lerp(punchScale, 1.0, u);
      elB.style.transform = `scale(${sc.toFixed(4)})`;
    }
    return { phase: "B" };
  }

  // 2. whipPan: Edge-to-edge zero-gap C1 cinema whip pan with peaked directional SVG motion blur
  function whipPan(elA, elB, t, cutT, dur = 0.32, { dir = "left", maxBlur = 24, fps=global.__OIL_FPS__??60, shutterRatio=0.5, skewDeg = 4.0 } = {}) {
    const half = dur * 0.5;
    const t0 = cutT - half;
    const t1 = cutT + half;
    const W = window.__OIL_W__ || window.innerWidth || 1920;
    const H = window.__OIL_H__ || window.innerHeight || 1080;
    const horiz = dir === "left" || dir === "right";
    const sign = dir === "left" || dir === "up" ? -1 : 1;

    if (t <= t0) {
      showSceneBase(elA, 2);
      resetSceneStyle(elB);
      return { phase: "A" };
    }
    if (t >= t1) {
      resetSceneStyle(elA);
      showSceneBase(elB, 3);
      return { phase: "B" };
    }

    const u = clamp((t - t0) / dur);
    const p = u < 0.45
      ? 0.5 * Math.pow(u / 0.45, 2.8)
      : 1 - 0.5 * Math.pow((1 - u) / 0.55, 3.4);
    const velBell = Math.pow(Math.sin(Math.PI * u), 1.45);
    const speed=(horiz?W:H)/dur*(u<.45 ? 1.4/.45*(u/.45)**1.8 : 1.7/.55*((1-u)/.55)**2.4);
    const blur=Math.min(maxBlur,OilKit.exposure(speed,t,{fps,shutterRatio,cuts:[t0,t1]}).length/Math.sqrt(12));
    const skew = skewDeg * velBell * sign;
    const span = horiz ? W : H;
    const distA = span * p * sign;
    const distB = -span * (1 - p) * sign;

    showSceneBase(elA, 2);
    showSceneBase(elB, 3);
    markSeam(elA, elB);
    if (horiz) {
      elA.style.transform = `translate3d(${distA.toFixed(1)}px, 0, 0) skewX(${skew.toFixed(2)}deg)`;
      elB.style.transform = `translate3d(${distB.toFixed(1)}px, 0, 0) skewX(${skew.toFixed(2)}deg)`;
      optics.directionalBlur(elA, blur, 0, "oil_whip_a");
      optics.directionalBlur(elB, blur, 0, "oil_whip_b");
    } else {
      elA.style.transform = `translate3d(0, ${distA.toFixed(1)}px, 0) skewY(${(skew * 0.55).toFixed(2)}deg)`;
      elB.style.transform = `translate3d(0, ${distB.toFixed(1)}px, 0) skewY(${(skew * 0.55).toFixed(2)}deg)`;
      optics.directionalBlur(elA, 0, blur, "oil_whip_a");
      optics.directionalBlur(elB, 0, blur, "oil_whip_b");
    }
    return { phase: "seam", u, p };
  }

  // 3. focalRelay: the old picture leaves focus and is gone before the new one becomes readable.
  function focalRelay(elA, elB, t, cutT, dur = 0.38, { maxBlur = 22, scaleOut = 0.985, scaleIn = 1.015 } = {}) {
    clearMorphArtifacts();
    const t0 = cutT - dur * 0.45;
    const t1 = cutT + dur * 0.55;
    if (t <= t0) {
      showSceneBase(elA, 2);
      resetSceneStyle(elB);
      return { phase: "A" };
    }
    if (t >= t1) {
      resetSceneStyle(elA);
      showSceneBase(elB, 3);
      return { phase: "B" };
    }
    const u = clamp((t - t0) / (t1 - t0));
    const peak = maxBlur * Math.min(global.innerWidth || 1920, global.innerHeight || 1080) / 1080;
    const paint = (el, z, focus, opacity, scale) => {
      const blur = peak * (1 - focus);
      showSceneBase(el, z);
      el.style.opacity = opacity.toFixed(4);
      el.style.transform = `scale(${scale.toFixed(4)})`;
      el.style.filter = blur < 0.2 ? "none" : `blur(${blur.toFixed(2)}px)`;
    };
    // The new surface covers the old words first. Its own words follow, so two texts
    // are never readable together, and the handoff never dips to an empty frame.
    const veil = smooth((u - 0.16) / 0.34);
    paint(elA, 2, 1 - smooth(u / 0.36), 1, lerp(1, scaleOut, smooth(u / 0.5)));
    paint(elB, 4, ease.crispStop((u - 0.4) / 0.6), smooth((u - 0.36) / 0.2), lerp(scaleIn, 1, ease.crispStop((u - 0.36) / 0.64)));
    raiseVeil(elB, elA, veil);
    markSeam(elA, elB);
    return { phase: "seam", u };
  }

  const stageBox = (el) => {
    const r = el.parentElement.getBoundingClientRect();
    return { x: r.left, y: r.top, w: r.width || global.innerWidth, h: r.height || global.innerHeight, r: 0 };
  };

  // 4. portalPush: the entrance already shows the next layer, and the camera travels into it.
  // The opening is always at least as large as the entrance picture, so no old edge survives.
  function portalPush(elA, elB, entrance, t, cutT, dur = 0.62, { focal = [0.5, 0.5] } = {}) {
    clearMorphArtifacts();
    const t0 = cutT - dur * 0.5;
    const t1 = cutT + dur * 0.5;
    if (t <= t0) {
      showSceneBase(elA, 2);
      resetSceneStyle(elB);
      return { phase: "A" };
    }
    if (t >= t1) {
      resetSceneStyle(elA);
      showSceneBase(elB, 3);
      return { phase: "B" };
    }
    showSceneBase(elA, 2);
    showSceneBase(elB, 3);
    const stage = stageBox(elA), k = stage.w / (elA.parentElement.offsetWidth || stage.w) || 1;
    const W = stage.w / k, H = stage.h / k;
    const node = typeof entrance === "string" ? elA.querySelector(entrance) : entrance?.getBoundingClientRect ? entrance : null;
    const box = node && contact.boxOf(node);
    const r = box ? { x: (box.x - stage.x) / k, y: (box.y - stage.y) / k, w: box.w / k, h: box.h / k, r: box.r / k }
      : { r: 0, ...(entrance || { x: W * 0.35, y: H * 0.35, w: W * 0.3, h: H * 0.3 }) };
    if (!(r.w > 0 && r.h > 0)) return polarityCut(elA, elB, t, cutT, { punchScale: 1 });

    const u = clamp((t - t0) / dur), q = pushCurve(u);
    // Constant perceived zoom speed on each axis. The smaller ratio drives the old
    // scene, so its entrance never outgrows the opening that covers it.
    const w = r.w * (W / r.w) ** q, h = r.h * (H / r.h) ** q;
    const zoom = Math.min(w / r.w, h / r.h), last = Math.min(W / r.w, H / r.h);
    const g = last > 1.0001 ? (zoom - 1) / (last - 1) : q;
    const cx0 = r.x + r.w / 2, cy0 = r.y + r.h / 2;
    // Keep the stage covered until the opening itself reaches that edge.
    const cover = (c, c0, size, span) => Math.max(Math.min(size - (size - c0) * zoom, size - span / 2), Math.min(Math.max(c0 * zoom, span / 2), c));
    const cx = cover(lerp(cx0, W / 2, g), cx0, W, w), cy = cover(lerp(cy0, H / 2, g), cy0, H, h);
    elA.style.transformOrigin = elB.style.transformOrigin = "0 0";
    elA.style.transform = `translate(${cx - cx0 * zoom}px, ${cy - cy0 * zoom}px) scale(${zoom})`;
    const target = { x: cx - w / 2, y: cy - h / 2, w, h }, pose = contact.coverPose(W, H, target, focal);
    elB.style.transform = `translate(${pose.x}px, ${pose.y}px) scale(${pose.s})`;
    elB.style.clipPath = `inset(${pose.clip.map((v) => v + "px").join(" ")} round ${r.r * (1 - q) / pose.s}px)`;
    elB.style.opacity = smooth(u / 0.14).toFixed(4);
    // Both scenes are cropped by the moving opening until the push lands.
    contact.flag(elA, "clipOk", true);
    contact.flag(elB, "clipOk", true);
    if (contact.opaque(elB)) contact.flag(elB, "allowOverlap", true, "true");
    else elA.style.opacity = (1 - smooth((u - 0.08) / 0.4)).toFixed(4);
    markSeam(elA, elB);
    return { phase: "seam", u, target };
  }

  // 5. matchMorph: one subject travels between its two places and stays in front.
  function matchMorph(elA, elB, selA, selB, t, cutT, dur = 0.56, { fromPose, toPose, ease: curve } = {}) {
    clearMorphArtifacts();
    const t0 = cutT - dur * 0.5;
    const t1 = cutT + dur * 0.5;
    const find = (scene, sel) => (typeof sel === "string" ? scene.querySelector(sel) : sel);
    const nodeA = find(elA, selA), nodeB = find(elB, selB);
    if (t <= t0) {
      showSceneBase(elA, 2);
      resetSceneStyle(elB);
      return { phase: "A" };
    }
    if (t >= t1) {
      resetSceneStyle(elA);
      showSceneBase(elB, 3);
      return { phase: "B" };
    }
    showSceneBase(elA, 2);
    showSceneBase(elB, 2);
    const rA = nodeA && contact.boxOf(nodeA), rB = nodeB && contact.boxOf(nodeB);
    if (!rA?.w || !rA.h || !rB?.w || !rB.h) return polarityCut(elA, elB, t, cutT, { punchScale: 1 });

    const u = clamp((t - t0) / dur), move = typeof curve === "function" ? curve : ease[curve] || ease.openUp;
    const box = contact.tweenBox(rA, rB, move(u));
    // Optional measured seam poses, screen top-left in px and px/s.
    if (fromPose || toPose) for (const k of ["x", "y"]) {
      const a = fromPose?.[k] ?? rA[k], b = toPose?.[k] ?? rB[k], v = 1 - u;
      box[k] = a + (b - a) * u * u * (3 - 2 * u) + dur * u * v * (v * (fromPose?.["v" + k] ?? 0) - u * (toPose?.["v" + k] ?? 0));
    }
    // Closing is opening in reverse: the scene with the larger subject is the detail.
    const opening = rB.w * rB.h >= rA.w * rA.h, open = opening ? u : 1 - u;
    const [detail, grid] = opening ? [elB, elA] : [elA, elB];
    const [front, back] = opening ? [nodeB, nodeA] : [nodeA, nodeB];
    const [rFront, rBack] = opening ? [rB, rA] : [rA, rB];
    const parts = contact.around(detail, front),
      // The list is back before its picture lands, so closing never crosses an empty stage.
      veil = opening ? smooth((u - 0.06) / 0.44) : 1 - smooth((u - 0.08) / 0.4);
    detail.style.zIndex = "4";
    // The detail page opens out of the picture with a clean edge. Fading a dark page over
    // a light one would turn the whole screen grey. It runs ahead, so no rim is left behind.
    const solid = contact.opaque(detail) || parts.backdrop.some((n) => contact.opaque(n) || /^(IMG|VIDEO|CANVAS)$/.test(n.tagName));
    const wide = opening ? move(u) : 1 - move(u), reach = (1 - (1 - wide) ** 3.2) * smooth((open - 0.14) / 0.16);
    // Until the picture has fully taken over, the page stays out of sight behind it.
    const page = solid && contact.tweenBox(rBack, reach > 0 ? stageBox(detail) : { ...rBack, w: 0, h: 0 }, reach > 0 ? reach : 1);
    raiseVeil(detail, grid, solid ? reach : veil, page || undefined);
    for (const n of parts.chain) contact.fadePaint(morphLedger, n, veil);
    for (const n of parts.backdrop) page ? contact.clipTo(morphLedger, n, page) : contact.fade(morphLedger, n, veil);
    const rise = Math.min(global.innerWidth, global.innerHeight) * 0.014;
    parts.detail.forEach((n, i) => {
      const k = opening ? smooth((u - 0.5 - 0.06 * Math.min(i, 3)) / 0.3) : 1 - smooth(u / 0.24);
      contact.fade(morphLedger, n, k, opening ? rise * (1 - k) : 0);
    });
    contact.placeBox(morphLedger, back, rBack, box);
    contact.placeBox(morphLedger, front, rFront, box, { open: smooth((open - 0.6) / 0.4) });
    contact.fade(morphLedger, front, smooth(open / 0.14));
    contact.fade(morphLedger, back, 1 - smooth((open - 0.1) / 0.1));
    markSeam(elA, elB);
    return { phase: "seam", u };
  }

  // 5b. Neutral physical push with optional recession and shadow (clean for same-polarity scene changes)
  function slidePush(elA, elB, t, cutT, dur = 0.36, { dir = "left", ease:curve="aeWhip", recess=false, shadow=false, parallax = recess?0.35:1, blur = true, maxBlur = 24, fps=global.__OIL_FPS__??60, shutterRatio=0.5 } = {}) {
    const start = cutT - dur * 0.5;
    const end = cutT + dur * 0.5;
    if (t <= start) {
      showSceneBase(elA, 2);
      resetSceneStyle(elB);
      return { phase: "before" };
    }
    if (t >= end) {
      resetSceneStyle(elA);
      showSceneBase(elB, 2);
      return { phase: "after" };
    }
    const u = clamp((t - start) / Math.max(0.01, dur));
    const move=ease[curve]||ease.aeWhip,p=move(u);
    const eps = 0.015;
    const vel = Math.abs(move(clamp(u + eps)) - move(clamp(u - eps))) / (2 * eps);
    const axis = dir === "up" || dir === "down" ? "Y" : "X";
    const size=axis==="X" ? global.__OIL_W__||global.innerWidth : global.__OIL_H__||global.innerHeight;
    const blurAmt=blur?OilKit.exposure(vel*size/dur,t,{fps,shutterRatio,cuts:[start,end],maxPx:maxBlur*Math.sqrt(12)}).length/Math.sqrt(12):0;
    const sign = dir === "right" || dir === "down" ? 1 : -1;
    const inOff = (1 - p) * -sign * 100;
    const outOff = p * sign * 100 * parallax;
    const outScale = recess ? lerp(1.0, 0.94, p) : 1;

    showSceneBase(elA, 2);
    elA.style.transform = `translate3d(${axis === "X" ? `${outOff.toFixed(2)}%` : "0"}, ${axis === "Y" ? `${outOff.toFixed(2)}%` : "0"}, 0) scale(${outScale.toFixed(4)})`;
    if(recess) elA.style.opacity = lerp(1.0, 0.55, p).toFixed(4);
    if (blurAmt > 0.35) {
      optics.directionalBlur(elA, axis === "X" ? blurAmt * parallax : 0, axis === "Y" ? blurAmt * parallax : 0);
    }

    showSceneBase(elB, 4);
    elB.style.transform = `translate3d(${axis === "X" ? `${inOff.toFixed(2)}%` : "0"}, ${axis === "Y" ? `${inOff.toFixed(2)}%` : "0"}, 0)`;
    if(shadow) elB.style.boxShadow = "0 0 60px rgba(0, 0, 0, 0.22)";
    if (blurAmt > 0.35) {
      optics.directionalBlur(elB, axis === "X" ? blurAmt : 0, axis === "Y" ? blurAmt : 0);
    }
    markSeam(elA, elB);
    return { phase: "seam", u, p };
  }

  function coupledPush(elA,elB,t,cutT,dur=.38,{dir="up",recess=true,blur=true,maxBlur=18}={}){
    const state=slidePush(elA,elB,t,cutT,dur,{dir,blur,maxBlur,ease:"studioWhip",parallax:1});
    if(state.phase==="seam"&&recess){
      // Hinge the outgoing layer at the common seam. Scaling must not open a gap.
      elA.style.transformOrigin=({up:"50% 100%",down:"50% 0%",left:"100% 50%",right:"0% 50%"})[dir];
      elA.style.transform+=" scale("+(1-.035*state.p)+")";
    }
    return state;
  }

  function crossWipeText(elOut,elIn,u,{dy=14}={}){
    const p=clamp(u),s=p*p*(3-2*p);
    const opacityOut=1-s*s,opacityIn=1-(1-s)**2;
    const paint=(el,alpha,y,left,right)=>{
      el.style.opacity=String(alpha);
      el.style.transform="translateY("+y+"px)";
      el.style.clipPath="inset(0 "+right+"% 0 "+left+"%)";
      el.style.visibility=alpha>0?"visible":"hidden";
    };
    paint(elOut,opacityOut,-dy*s,0,100*clamp((s-.22)/.78));
    paint(elIn,opacityIn,dy*(1-s),100*clamp(1-s/.78),0);
    return {opacityOut,opacityIn};
  }

  // 5c. IrisReveal: anchor-centered circular clip reveal (auto-normalizes both % [0..100] and px [>100] cx/cy coords)
  function resolveIrisCoord(val, dimPx, fallbackPct = 50) {
    if (typeof val === "string") {
      const s = val.trim();
      if (s.endsWith("%") || s.endsWith("px")) return s;
      const n = Number(s);
      if (Number.isFinite(n)) val = n;
    }
    if (!Number.isFinite(val)) return `${fallbackPct}%`;
    if (val > 100 || val < 0) {
      const pct = dimPx > 0 ? clamp((val / dimPx) * 100, 0, 100) : fallbackPct;
      return `${pct.toFixed(2)}%`;
    }
    return `${val}%`;
  }

  function irisReveal(elA, elB, t, cutT, dur = 0.44, { cx = 50, cy = 50, maxR = 130 } = {}) {
    const start = cutT - dur * 0.5;
    const end = cutT + dur * 0.5;
    if (t <= start) {
      showSceneBase(elA, 2);
      resetSceneStyle(elB);
      return { phase: "before" };
    }
    if (t >= end) {
      resetSceneStyle(elA);
      showSceneBase(elB, 2);
      return { phase: "after" };
    }
    const u = clamp((t - start) / Math.max(0.01, dur));
    const p = ease.aeWhip(u);
    const rad = (p * maxR).toFixed(2);
    const inScale = lerp(1.03, 1.0, ease.crispStop(u));
    const W = (elB && (elB.clientWidth || elB.offsetWidth)) || global.innerWidth || 1920;
    const H = (elB && (elB.clientHeight || elB.offsetHeight)) || global.innerHeight || 1080;
    const cxCss = resolveIrisCoord(cx, W, 50);
    const cyCss = resolveIrisCoord(cy, H, 50);

    showSceneBase(elA, 2);
    showSceneBase(elB, 4);
    elB.style.clipPath = `circle(${rad}% at ${cxCss} ${cyCss})`;
    elB.style.transform = `translate3d(0, 0, 0) scale(${inScale.toFixed(4)})`;
    markSeam(elA, elB);
    return { phase: "seam", u };
  }

  const tileDuration=.56;
  const standaloneTiles=new WeakMap();
  const tileKeys=new Set("id type from to at dur preroll audio mode exitOrder cols rows pattern stagger palette color".split(" "));
  function tileWindow(at,dur=tileDuration){
    if(!Number.isFinite(at)||at<0||!Number.isFinite(dur)||dur<.48||dur>.90||at-dur/2>=at+dur/2)
      throw RangeError("tileSweep: invalid cut or duration (.48–.90 s)");
    return [at-dur/2,at+dur/2];
  }
  const hex=c=>"#"+c.map(x=>Math.round(clamp(x,0,255)).toString(16).padStart(2,"0")).join("");
  // Tiles borrow the arriving scene's own surface and ink: three quiet steps of one material.
  function scenePalette(scene){
    if(!scene?.isConnected)return ["#CBD5E1","#E2E8F0","#F8FAFC"];
    const {backdropColor,rgba,luma}=contact,ground=backdropColor(scene);
    let ink=rgba(getComputedStyle(scene).color).slice(0,3);
    if(Math.abs(luma(ink)-luma(ground))<130)ink=luma(ground)<127.5?[255,255,255]:[15,23,42];
    const deep=Math.max(.2,.02+27/Math.abs(luma(ink)-luma(ground)));
    return [deep,deep/2,.02].map(k=>hex(ground.map((x,i)=>lerp(x,ink[i],k))));
  }
  function tileOptions(opts,scene){
    if(!opts||typeof opts!=="object"||Array.isArray(opts)||Object.keys(opts).some(k=>!tileKeys.has(k)))
      throw TypeError("tileSweep: unsupported option");
    const {mode="cover-uncover",exitOrder="same",pattern="diagonal",stagger=.55,cols,rows,color}=opts;
    if(mode!=="cover-uncover"||exitOrder!=="same"||
       !["diagonal","left-right","right-left","top-bottom","radial"].includes(pattern)||
       !Number.isFinite(stagger)||stagger<.4||stagger>.6||
       (opts.audio!==undefined&&typeof opts.audio!=="boolean"))throw RangeError("tileSweep: invalid mode, order, pattern, stagger or audio");
    if((cols!==undefined||rows!==undefined)&&
       (![cols,rows].every(v=>Number.isInteger(v)&&v>=4&&v<=16)||cols*rows>120))
      throw RangeError("tileSweep: supply cols and rows together (4–16, ≤120 cells)");
    const valid=c=>typeof c==="string"&&/^#[0-9a-f]{6}$/i.test(c);
    const rgb=c=>[1,3,5].map(i=>parseInt(c.slice(i,i+2),16));
    const luma=([r,g,b])=>(2126*r+7152*g+722*b)/10000;
    let {palette=scenePalette(scene)}=opts;
    if(color!==undefined){
      if(!valid(color)||opts.palette!==undefined)throw TypeError("tileSweep: color must be #RRGGBB without palette");
      const base=rgb(color),end=luma(base)<127.5?255:0;
      palette=[0,.125,.25].map(t=>"#"+base.map(x=>Math.round(lerp(x,end,t)).toString(16).padStart(2,"0")).join(""));
    }
    if(!Array.isArray(palette)||![2,3].includes(palette.length)||![...palette].every(valid)||
       new Set(palette.map(c=>c.toUpperCase())).size!==palette.length)
      throw TypeError("tileSweep: expected 2–3 distinct opaque #RRGGBB colors");
    const levels=palette.map(c=>luma(rgb(c)));
    if(Math.max(...levels)-Math.min(...levels)<24-1e-10)throw RangeError("tileSweep: palette needs ≥24 luma range");
    return {pattern,stagger,cols,rows,palette};
  }
  function tileGrid(stage,{pattern,cols,rows,palette}){
    const W=stage.clientWidth,H=stage.clientHeight;
    const dsf=global.devicePixelRatio||1;
    // At half resolution odd CSS edges can leave two antialiased half-pixels.
    // Only extend the trailing interior edge of a fully expanded tile.
    const extra=(v,max)=>v===max?0:Math.ceil(v*dsf)/dsf-v;
    const long=clamp(2*Math.ceil(3*Math.max(W,H)/Math.min(W,H)-.5),6,16);
    cols??=W>=H?long:6;
    rows??=W>=H?6:long;
    if(!Number.isInteger(W)||!Number.isInteger(H)||W<cols||H<rows)throw RangeError("tileSweep: stage too small");
    const edges=(size,n)=>Array.from({length:n+1},(_,i)=>Math.round(i*size/n));
    const bx=edges(W,cols),by=edges(H,rows),cells=[];
    let lo=Infinity,hi=-Infinity;
    for(let y=0;y<rows;y++)for(let x=0;x<cols;x++){
      const left=bx[x],top=by[y],width=bx[x+1]-left,height=by[y+1]-top;
      const rank=pattern==="radial"?Math.hypot(left+width/2-W/2,top+height/2-H/2):
        pattern==="top-bottom"?y:pattern==="right-left"?cols-1-x:pattern==="left-right"?x:x+y;
      lo=Math.min(lo,rank);hi=Math.max(hi,rank);
      const n=palette.length;
      cells.push({left,top,width,height,rank,color:palette[((x-y)%n+n)%n]});
    }
    const layer=document.createElement("div");
    layer.dataset.oilTileSweep="1";
    layer.setAttribute("aria-hidden","true");
    layer.style.cssText="all:initial;position:absolute;inset:0;overflow:hidden;pointer-events:none;z-index:4";
    for(const cell of cells){
      const {left,top,width,height,color,rank}=cell;
      const node=cell.node=document.createElement("div");
      cell.r=(rank-lo)/(hi-lo);
      cell.fullWidth=width+extra(left+width,W);
      cell.fullHeight=height+extra(top+height,H);
      node.style.cssText="all:initial;position:absolute;pointer-events:none;left:"+left+"px;top:"+top+"px;width:"+width+"px;height:"+height+"px;background:"+color;
      layer.append(node);
    }
    return {layer,cells};
  }
  function dropTiles(owner){
    if(!owner?.grid)return;
    const {layer,a,b}=owner.grid;
    layer.remove();
    a.dataset.oilTransition=b.dataset.oilTransition="0";
    owner.grid=null;
  }
  function drawTiles(owner,a,b,t,cut,dur,opts){
    try{
      const stage=a?.parentElement;
      if(!stage||a===b||b?.parentElement!==stage||!Number.isFinite(t))throw TypeError("tileSweep: expected sibling scenes and finite time");
      const [start,end]=tileWindow(cut,dur),config=tileOptions(opts,b);
      const active=t>start&&t<end;
      const key=JSON.stringify([stage.clientWidth,stage.clientHeight,global.devicePixelRatio,config]);
      const old=owner.grid;
      if(old&&(!active||old.a!==a||old.b!==b||old.key!==key||old.layer.parentElement!==stage))dropTiles(owner);
      resetSceneStyle(t<cut?b:a);
      showSceneBase(t<cut?a:b,t<cut?2:3);
      if(!active)return {phase:t<cut?"A":"B"};
      if(!owner.grid){
        owner.grid={...tileGrid(stage,config),key,a,b};
        stage.append(owner.grid.layer);
      }
      markSeam(a,b);
      const q=(t-cut)/(dur/2),s=config.stagger;
      for(const {node,r,width,height,fullWidth,fullHeight} of owner.grid.cells){
        const u=clamp((q+(t<cut?1:0)-s*r)/(1-s)),p=u*u*(3-2*u);
        const scale=t===cut?1:t<cut?p:1-p;
        if(width!==fullWidth)node.style.width=(scale===1?fullWidth:width)+"px";
        if(height!==fullHeight)node.style.height=(scale===1?fullHeight:height)+"px";
        node.style.visibility=scale?"visible":"hidden";
        node.style.transform=scale>0&&scale<1?"scale("+scale+")":"none";
      }
      return {phase:"seam",u:(q+1)/2};
    }catch(error){dropTiles(owner);throw error}
  }
  function tileSweep(elA,elB,t,cutT,dur=tileDuration,opts={}){
    const stage=elA?.parentElement??elB?.parentElement;
    if(!stage)throw TypeError("tileSweep: missing stage");
    const owner=standaloneTiles.get(stage)??{};
    standaloneTiles.set(stage,owner);
    return drawTiles(owner,elA,elB,t,cutT,dur,opts);
  }
  function disposeTileSweep(stage){dropTiles(standaloneTiles.get(stage))}
  const standalone=fn=>function(a,...args){
    disposeTileSweep(a?.parentElement);
    clearMorphArtifacts();
    return fn(a,...args);
  };

  function transitionWindow(tr) {
    if(tr.type==="tileSweep")return tileWindow(tr.at,tr.dur);
    const type = tr.type || "polarityCut";
    if (type === "whipPan") {
      const dur = tr.dur ?? 0.32;
      return [tr.at - dur * 0.5, tr.at + dur * 0.5];
    }
    if (type === "focalRelay") {
      const dur = tr.dur ?? 0.38;
      return [tr.at - dur * 0.45, tr.at + dur * 0.55];
    }
    if (type === "portalPush") {
      const dur = tr.dur ?? 0.62;
      return [tr.at - dur * 0.5, tr.at + dur * 0.5];
    }
    if (type === "matchMorph") {
      const dur = tr.dur ?? 0.56;
      return [tr.at - dur * 0.5, tr.at + dur * 0.5];
    }
    if (type === "slidePush" || type === "coupledPush") {
      const dur = tr.dur ?? (type==="coupledPush" ? .38 : .36);
      return [tr.at - dur * 0.5, tr.at + dur * 0.5];
    }
    if (type === "irisReveal") {
      const dur = tr.dur ?? 0.44;
      return [tr.at - dur * 0.5, tr.at + dur * 0.5];
    }
    const punchDur = tr.punchDur ?? 0.085;
    return [tr.at, tr.at + punchDur];
  }

  // 6. Declarative TransitionDirector
  function director({ scenes = [], transitions = [], preroll=true }) {
    const times=global.__OIL_PROBES__ ??= [];
    for(const s of scenes) times.push(s.start,(s.start+s.end)/2,s.end-1/60);
    for(const tr of transitions) times.push(...transitionWindow(tr),tr.at,tr.at-1/60,tr.at+1/60);
    const local=(s,t,tr)=>(tr.preroll ?? s.preroll ?? preroll)?t-s.start:Math.max(0,t-s.start);
    const resolved = scenes.map((s) => ({
      ...s,
      node: typeof s.el === "string" ? document.querySelector(s.el) : s.el,
    }));
    const nodeById = new Map(resolved.map((s) => [s.id, s]));

    const owner={};
    for(const tr of transitions)if(tr.type==="tileSweep")tileOptions(tr);
    function render(t){
      try{return renderFrame(t)}
      catch(error){dropTiles(owner);throw error}
    }
    function renderFrame(t) {
      clearMorphArtifacts();
      for (const s of resolved) resetSceneStyle(s.node);

      let activeTrans = null;
      for (const tr of transitions) {
        const sA = nodeById.get(tr.from);
        const sB = nodeById.get(tr.to);
        if (!sA?.node || !sB?.node) continue;
        const [t0, t1] = transitionWindow(tr);
        const isCut = (tr.type || "polarityCut") === "polarityCut";
        if (isCut ? (t >= t0 && t < t1) : (t > t0 && t < t1)) {
          activeTrans = tr;
          break;
        }
      }

      if(activeTrans?.type!=="tileSweep"||owner.active!==activeTrans)dropTiles(owner);
      owner.active=activeTrans;
      if (activeTrans) {
        const sA = nodeById.get(activeTrans.from);
        const sB = nodeById.get(activeTrans.to);
        if (sA?.render) sA.render(local(sA,t,activeTrans), t);
        if (sB?.render) sB.render(local(sB,t,activeTrans), t);
        const type = activeTrans.type || "polarityCut";
        if(type==="tileSweep"){
          drawTiles(owner,sA.node,sB.node,t,activeTrans.at,activeTrans.dur??tileDuration,activeTrans);
        } else if (type === "whipPan") {
          whipPan(sA.node, sB.node, t, activeTrans.at, activeTrans.dur ?? 0.32, activeTrans);
        } else if (type === "focalRelay") {
          focalRelay(sA.node, sB.node, t, activeTrans.at, activeTrans.dur ?? 0.38, activeTrans);
        } else if (type === "portalPush") {
          const rect = typeof activeTrans.targetRect === "function" ? activeTrans.targetRect(t) : activeTrans.targetRect;
          portalPush(sA.node, sB.node, rect, t, activeTrans.at, activeTrans.dur, activeTrans);
        } else if (type === "matchMorph") {
          matchMorph(sA.node, sB.node, activeTrans.anchorA, activeTrans.anchorB, t, activeTrans.at, activeTrans.dur, activeTrans);
        } else if (type === "coupledPush") {
          coupledPush(sA.node,sB.node,t,activeTrans.at,activeTrans.dur,activeTrans);
        } else if (type === "slidePush") {
          slidePush(sA.node, sB.node, t, activeTrans.at, activeTrans.dur ?? 0.36, activeTrans);
        } else if (type === "irisReveal") {
          irisReveal(sA.node, sB.node, t, activeTrans.at, activeTrans.dur ?? 0.44, activeTrans);
        } else {
          polarityCut(sA.node, sB.node, t, activeTrans.at, activeTrans);
        }
        return;
      }

      for (let i = resolved.length - 1; i >= 0; i--) {
        const s = resolved[i];
        if (t >= s.start && (t < s.end || i === resolved.length - 1)) {
          showSceneBase(s.node, 2);
          if (s.render) s.render(Math.max(0, t - s.start), t);
          break;
        }
      }
    }

    function suggestedAudioCues() {
      const cues = [];
      for (const tr of transitions) {
        if(tr.type==="tileSweep"){
          const at=Number(Math.max(0,tr.at).toFixed(3));
          if(tr.audio!==false&&nodeById.get(tr.from)?.node&&nodeById.get(tr.to)?.node&&
             at+.12<=Math.max(...resolved.map(s=>s.end))+1e-9)
            cues.push({id:tr.id??"tile-"+tr.from+"-"+tr.to+"-"+tr.at,sample:"silk-swipe",align:"attack",at,db:-12});
        } else if (tr.type === "whipPan") {
          cues.push({ at: Number(Math.max(0, tr.at).toFixed(3)), sample: "push-fast", align: "attack", db: -6 });
          cues.push({ at: Number((tr.at + (tr.dur ?? 0.32) * 0.25).toFixed(3)), sample: "magnet-snap", align: "attack", db: -6 });
        } else if (tr.type === "portalPush" || tr.type === "matchMorph") {
          // Center one soft shift on the fastest frame, where the eye hears the move.
          const [from, to] = transitionWindow(tr), peak = from + (to - from) * contact.peakOf(tr.type === "portalPush" ? pushCurve : ease.openUp);
          cues.push({ at: Number(Math.max(0, peak).toFixed(3)), sample: "silk-zoom", align: "attack", db: -12 });
        } else if (tr.type === "slidePush" || tr.type === "coupledPush" || tr.type === "irisReveal") {
          cues.push({ at: Number(Math.max(0, tr.at).toFixed(3)), sample: "silk-pan", align: "attack", db: -9 });
        } else if (tr.type === "focalRelay") {
          cues.push({ at: Number(tr.at.toFixed(3)), sample: "magnet-snap", align: "attack", db: -6 });
        } else {
          cues.push({ at: Number(tr.at.toFixed(3)), type: "shutter", db: -4 });
        }
      }
      return cues;
    }

    return { render, suggestedAudioCues, dispose:()=>dropTiles(owner) };
  }

  OilKit.transitions = {
    polarityCut:standalone(polarityCut),whipPan:standalone(whipPan),focalRelay:standalone(focalRelay),
    portalPush:standalone(portalPush),matchMorph:standalone(matchMorph),slidePush:standalone(slidePush),
    coupledPush:standalone(coupledPush),irisReveal:standalone(irisReveal),crossWipeText,
    tileSweep,disposeTileSweep,director,
  };
})(window);

;
// ---- cuts.js ----
// Scene handoffs chosen by how two shots relate, not by look.
// The caller names who becomes whom and the instant of the main accent:
//   OilKit.cuts.yank(sceneA, sceneB, t, { from: ".cup", to: ".cup", at: 3.2 })
//   OilKit.cuts.beats("yank", { at: 3.2 })  ->  absolute times for sound
// A style decides what may move. Hand its motion.handoffs over once per page:
//   OilKit.cuts.use(style.values.motion.handoffs)
// Both scenes stay live and untouched. Clones perform the seam, then leave.
(function(root){
  "use strict";
  const kit=root.OilKit;
  if(!kit?.contact)throw Error("Load motion-kit.js before cuts.js");
  const {contact}=kit,{clamp,lerp}=kit.ease,{smooth}=contact;
  const {PI,sin,cos,exp,log,hypot,min,max,abs,atan2,sign,sqrt}=Math;
  const pr=(t,a,b)=>clamp((t-a)/(b-a));
  const out=(x,n=3)=>1-(1-x)**n;
  // Damped ring from rest. It is fully still by the end of the seam, so the live scene takes over unseen.
  let still=1;
  const ring=(t,f=3.2,k=7)=>t<=0?0:exp(-k*t)*sin(2*PI*f*t)*still;
  // Take hold first, then draw: nothing leaps on its first frame.
  const draw=kit.ease.bezier(.36,0,.14,1);
  const px=v=>v.toFixed(2)+"px";
  let copies=0;
  const NS="oilCuts",MEDIA=/^(IMG|SVG|CANVAS|VIDEO|PICTURE)$/i,DEFS=/^(defs|clipPath|mask|pattern|symbol|marker|filter|linearGradient|radialGradient|title|desc|metadata)$/;

  // ---- What the current style lets move.
  // ground "page": each scene is a sheet that can turn, tear or leave.
  // ground "canvas": both scenes lie on one endless board. The board pans and zooms, only things on it turn or tear.
  // ground "desk": wallpaper, menu bar and dock never move, only windows do. Mark them data-cut-stay.
  // carry "outline": the travelling thing is a hollow frame that jumps, and the window is drawn once it lands.
  // step: poses per second for systems that redraw in jumps. flat: no cast shadow. edge "paper": torn fibre on a cut.
  const plain=Object.freeze({ground:"page",carry:"object",step:0,flat:false,edge:"clean",fit:{}});
  let env=plain,styled=false;
  function use(handoffs){
    if(handoffs==null){env=plain;styled=false;return api}
    const h=handoffs.value??handoffs,bad=Object.keys(h).filter(k=>!(k in plain));
    if(bad.length||!["page","canvas","desk"].includes(h.ground??"page")||!["clean","paper"].includes(h.edge??"clean")||!["object","outline"].includes(h.carry??"object")||!(Number(h.step??0)>=0))throw Error("cuts: invalid style handoffs "+(bad.join(", ")||JSON.stringify(h)));
    for(const [n,v] of Object.entries(h.fit??{}))if(!book[n]||!["direct","adapted","avoid"].includes(v))throw Error("cuts: invalid fit "+n+" "+v);
    env=Object.freeze({...plain,...h});styled=true;return api;
  }
  const shared=()=>env.ground!=="page";

  // A style often keeps its own stage, or a stack of pages, inside the scene. Only the page on top is seen.
  const depth=n=>parseInt(getComputedStyle(n).zIndex)||0;
  function covers(n,full){
    if(!n.style||n.namespaceURI?.endsWith("svg")||MEDIA.test(n.tagName))return false;
    const r=n.getBoundingClientRect();if(r.width<.98*full.width||r.height<.98*full.height||r.left>full.left+2||r.top>full.top+2||r.right<full.right-2||r.bottom<full.bottom-2)return false;
    const cs=getComputedStyle(n);if(cs.visibility==="hidden"||Number(cs.opacity)<.98||cs.clipPath!=="none")return false;
    return contact.opaque(n)||[...n.children].some(c=>covers(c,full));
  }
  const topPage=(n,full)=>[...n.children].filter(c=>covers(c,full)).reduce((a,c)=>!a||depth(c)>=depth(a)?c:a,null);
  // Everything that paints the visible ground, outermost first.
  function grounds(scene){const full=scene.getBoundingClientRect(),list=[];for(let n=scene;n;n=topPage(n,full))if(contact.opaque(n))list.push(n);return list}
  const skin=scene=>grounds(scene).at(-1)??scene;
  // Children that lie under a page covering the whole frame.
  function buried(n,full){const top=topPage(n,full);if(!top)return [];const kids=[...n.children],at=kids.indexOf(top);return kids.filter((c,i)=>c!==top&&(depth(c)<depth(top)||depth(c)===depth(top)&&i<at))}

  // ---- Scenes and stage
  function pose(el,on,z=2){
    Object.assign(el.style,{visibility:on?"visible":"hidden",opacity:on?"1":"0",transform:"none",filter:"none",clipPath:"none",zIndex:String(z)});
    el.dataset.oilTransition="0";
  }
  const stages=new WeakMap();
  function stageOf(A,B,name){
    const host=A.parentElement;
    let s=stages.get(host);
    if(!s||!s.el.isConnected){
      const el=document.createElement("div");
      el.dataset[NS]="stage";el.setAttribute("aria-hidden","true");
      // Things are meant to cross edges and each other while they travel. Read them before and after.
      Object.assign(el.dataset,{oilTransition:"1",clipOk:"1",allowOverlap:"true"});
      el.style.cssText="position:absolute;inset:0;overflow:hidden;pointer-events:none;z-index:50;contain:strict";
      host.append(el);stages.set(host,s={el,actors:new Map()});
    }
    if(s.name!==name||s.A!==A||s.B!==B){s.el.replaceChildren();s.actors.clear();Object.assign(s,{name,A,B})}
// The scenes set the size. Their parent may well be a body with no height of its own.
    s.o=A.getBoundingClientRect();s.W=A.offsetWidth;s.H=A.offsetHeight;s.k=s.o.width/s.W||1;
    s.el.style.display="block";s.order=0;
    for(const a of s.actors.values())a.box.style.display="none";
    s.ground?.forEach(n=>{n.style.display="none"});
    return s;
  }
  function dropStage(host){const s=stages.get(host);if(s){s.el.remove();stages.delete(host)}}

  // ---- Clones. "all" shows a scene, "only" its subject, "without" everything else.
  const pathOf=(scene,n)=>{const p=[];for(;n&&n!==scene;n=n.parentElement)p.unshift([...n.parentElement.children].indexOf(n));return p};
  const follow=(rootNode,p)=>p.reduce((n,i)=>n?.children[i],rootNode);
  const find=(scene,sel)=>{
    const n=typeof sel==="string"?scene.querySelector(sel):sel;
    if(!n)throw Error("cuts: subject not found: "+sel);
    return n;
  };
  // Show some nodes of a clone and nothing else, without hiding what holds them.
  function set(a,n,prop,value){a.masked.push([n,prop,n.style.getPropertyValue(prop)]);n.style.setProperty(prop,value)}
  function onlyShow(a,nodes){
    const keep=new Set(nodes),way=new Set();
    for(const n of nodes)for(let p=n.parentElement;p&&p!==a.box;p=p.parentElement)way.add(p);
    for(const w of way){
      if(keep.has(w))continue;
      if([...w.childNodes].some(c=>c.nodeType===3&&c.data.trim())){set(a,w,"visibility","hidden");for(const n of nodes)if(w.contains(n))set(a,n,"visibility","visible");continue}
      set(a,w,"background","none");set(a,w,"border-color","transparent");set(a,w,"box-shadow","none");set(a,w,"outline-color","transparent");
      for(const c of w.children)if(!keep.has(c)&&!way.has(c)&&!DEFS.test(c.tagName))set(a,c,"opacity","0");
    }
  }
  function actor(s,key,scene,mode="all",subject){
    let a=s.actors.get(key);
    const html=scene.innerHTML;
    if(!a){a={box:document.createElement("div")};a.box.style.cssText="position:absolute;inset:0;transform-origin:0 0";s.actors.set(key,a);s.el.append(a.box)}
    if(a.html!==html||a.src!==scene){
      const c=scene.cloneNode(true);
      for(const n of c.querySelectorAll("img"))n.decoding="sync";
      c.removeAttribute("id");
      // A pattern or clip must resolve inside the clone, since the original is hidden.
      const ids=[...c.querySelectorAll("[id]")].map(n=>n.id),tail="-"+NS+(++copies);
      if(ids.length){
        const known=new Set(ids),fix=v=>v.replace(/(url\(["']?[^"')]*#|^#)([^"')\s]+)/g,(m,a,id)=>known.has(id)?a+id+tail:m);
        for(const n of c.querySelectorAll("*"))for(const q of [...n.attributes])if(q.value.includes("#")&&(/url\(/.test(q.value)||/href$/.test(q.name)))n.setAttributeNS(q.namespaceURI,q.name,fix(q.value));
        for(const n of c.querySelectorAll("defs [id],svg [id]"))if(/^(pattern|clipPath|mask|filter|linearGradient|radialGradient|symbol|marker|path|g|image|text)$/.test(n.tagName)){n.dataset.cutId=n.id;n.id+=tail}
      }
      Object.assign(c.dataset,{oilTransition:"1",clipOk:"1",allowOverlap:"true"});
      c.style.transition="none";
      Object.assign(a,{html,src:scene,node:c});a.box.replaceChildren(c);a.touched=[];a.base=new Map();a.masked=[];
    }
    const from=scene.querySelectorAll("canvas"),to=a.node.querySelectorAll("canvas");
    from.forEach((n,i)=>{const d=to[i];d.width=n.width;d.height=n.height;if(n.width&&n.height)d.getContext("2d").drawImage(n,0,0)});
    for(const [n,prop,was] of a.masked.reverse())n.style.setProperty(prop,was);
    a.masked=[];
    for(const n of a.touched){const b=a.base.get(n);n.style.transform=b.inline;n.style.opacity=b.alpha}
    a.touched=[];
    a.o=s.o;a.k=s.k;
    Object.assign(a.node.style,{visibility:"visible",opacity:"1",transform:"none",filter:"none",clipPath:"none",boxShadow:"",zIndex:"auto",overflow:mode==="only"?"visible":""});
    if(subject){
      const n=follow(a.node,pathOf(scene,subject));
if(mode==="only")onlyShow(a,[n]);else if(mode==="without")set(a,n,"opacity","0");
      a.subject=n;
    }
    if(shared()){
      // The ground is drawn once, underneath. Clones carry only what lies on it.
      Object.assign(a.node.style,{background:"none",overflow:"visible"});
      const full=scene.getBoundingClientRect();
      for(const own of grounds(scene))if(own!==scene){const m=follow(a.node,pathOf(scene,own));set(a,m,"background","none");set(a,m,"overflow","visible")}
      for(let n=scene;n;n=topPage(n,full))for(const b of buried(n,full))set(a,follow(a.node,pathOf(scene,b)),"opacity","0");
      for(const n of a.node.querySelectorAll("[data-cut-stay]"))set(a,n,"opacity","0");
    }
    Object.assign(a.box.style,{display:"block",transform:"none",clipPath:"none",filter:"none",opacity:"1",background:"none",backfaceVisibility:"visible",zIndex:String(++s.order)});
    return a;
  }
  // The one ground both scenes share, at a pan offset. Texture steps back while it zooms.
  function ground(s,scene,x=0,y=0,texture=1){
    const g=(s.ground??=[0,1].map(()=>{const n=document.createElement("div");n.style.cssText="position:absolute;inset:0;z-index:-3";s.el.append(n);return n}));
    if(!g[0].isConnected)s.el.append(...g);
    g.forEach(n=>{n.style.display="block"});
    const cs=getComputedStyle(skin(scene)),[bx,by]=cs.backgroundPosition.split(",")[0].split(" ").map(v=>v.endsWith("%")?0:parseFloat(v)||0);
    g[0].style.background=cs.backgroundColor;
    Object.assign(g[1].style,{backgroundImage:cs.backgroundImage,backgroundSize:cs.backgroundSize,backgroundRepeat:cs.backgroundRepeat,backgroundPosition:px(bx+x)+" "+px(by+y),opacity:String(clamp(texture))});
  }
  // Furniture that never moves: wallpaper below everything, bars and docks above.
  function furniture(s,scene){
    const stay=[...scene.querySelectorAll("[data-cut-stay]")];
    if(!stay.length)return;
    for(const key of ["back","front"]){
      const a=actor(s,"stay-"+key,scene),mine=stay.filter(n=>{const r=n.getBoundingClientRect();return r.width*r.height>.6*s.W*s.H*s.k*s.k===(key==="back")});
      if(!mine.length){a.box.style.display="none";continue}
      for(const n of a.node.querySelectorAll("[data-cut-stay]"))n.style.opacity="";
      onlyShow(a,mine.map(n=>follow(a.node,pathOf(scene,n))));
      a.box.style.zIndex=key==="back"?"-2":"60";
    }
  }
  // Tight box of what is actually drawn: text measures its glyph rows, not its column.
  const painted=cs=>contact.rgba(cs.backgroundColor)[3]>.02&&cs.backgroundColor!=="transparent"||cs.backgroundImage!=="none"||(parseFloat(cs.borderTopWidth)>0&&cs.borderTopStyle!=="none");
  function boxIn(s,n){
    let r=n.getBoundingClientRect();
    if(!MEDIA.test(n.tagName)&&!painted(getComputedStyle(n))&&n.textContent.trim()){
      const g=document.createRange();g.selectNodeContents(n);const q=g.getBoundingClientRect();if(q.width>1&&q.height>1)r=q;
    }
    const x=(r.left-s.o.left)/s.k,y=(r.top-s.o.top)/s.k,w=max(1,r.width/s.k),h=max(1,r.height/s.k);
    return {x,y,w,h,cx:x+w/2,cy:y+h/2,m:sqrt(w*h)};
  }
  // Put an actor's subject at a point. Everything is measured from the subject's centre.
  function place(a,b,{x=b.cx,y=b.cy,s=1,sx=1,sy=1,r=0,rx=0,ry=0,skew=0,persp=0}={}){
    if(env.step)r=skew=0,sx=sy=1;
    a.box.style.transform=(persp?"perspective("+persp+"px) ":"")+"translate("+px(x)+","+px(y)+") rotate("+r.toFixed(3)+"deg)"+
      (rx||ry?" rotateX("+rx.toFixed(3)+"deg) rotateY("+ry.toFixed(3)+"deg)":"")+(skew?" skewX("+skew.toFixed(3)+"deg)":"")+
      " scale("+(s*sx).toFixed(5)+","+(s*sy).toFixed(5)+") translate("+px(-b.cx)+","+px(-b.cy)+")";
  }
  const shift=(a,x,y,extra="")=>{a.box.style.transform="translate("+px(x)+","+px(y)+")"+extra};
  const zoom=(a,s,x,y)=>{a.box.style.transform="translate("+px(x*(1-s))+","+px(y*(1-s))+") scale("+s.toFixed(5)+")"};
  // One travelling subject with two faces. face 0 shows A, 1 shows B, sizes matched.
  function carrier(s,A,B,fromEl,toEl,a,b){
    const one=actor(s,"from",A,"only",fromEl),two=actor(s,"to",B,"only",toEl);
    return (face,o,ks=1)=>{
      one.box.style.display=face<1?"block":"none";two.box.style.display=face<1?"none":"block";
      place(face<1?one:two,face<1?a:b,{...o,s:face<1?ks:ks*a.m/b.m});
    };
  }

  // Whatever the new scene paints above its subject stays above it during the seam too.
  function above(s,B,q,base){
    const top=q.piecesB.filter(p=>p.after&&p.b.x<q.b.x+q.b.w&&p.b.x+p.b.w>q.b.x&&p.b.y<q.b.y+q.b.h&&p.b.y+p.b.h>q.b.y);
    if(!top.length||base.box.style.display==="none")return;
    const a=actor(s,"above",B),shown=top.map(p=>follow(a.node,p.path));a.node.style.background="none";a.node.style.overflow="visible";onlyShow(a,shown);
    for(const p of top){
      const n=follow(a.node,p.path),m=follow(base.node,p.path);
      if(!a.base.has(n))a.base.set(n,{inline:n.style.transform,alpha:n.style.opacity});
      n.style.transform=m.style.transform;n.style.opacity=m.style.opacity;
      a.touched.push(n);
    }
    for(const k of ["transform","clipPath","backfaceVisibility","filter"])a.box.style[k]=base.box.style[k];
  }

  // ---- Pieces: the blocks a viewer would call separate things.
  function pieces(s,scene,skip){
    const list=[],full=s.W*s.H,frame=scene.getBoundingClientRect(),z=n=>parseInt(getComputedStyle(n).zIndex)||0,z0=skip?z(skip):0;
    const over=c=>z(c)===z0?!!(skip.compareDocumentPosition(c)&4):z(c)>z0;
    (function walk(n){
      const under=buried(n,frame);
      for(const c of n.children){
        if(c===skip||under.includes(c)||shared()&&c.hasAttribute("data-cut-stay")||DEFS.test(c.tagName)||/^(SCRIPT|STYLE|TEMPLATE|LINK)$/.test(c.tagName))continue;
        const cs=getComputedStyle(c);
        if(cs.display==="none"||Number(cs.opacity)<.02)continue;
        const b=boxIn(s,c),holds=!!skip&&c.contains(skip),big=b.w*b.h>.6*full,media=MEDIA.test(c.tagName);
        if(b.w*b.h<4){if(c.children.length)walk(c);continue}
        const text=[...c.childNodes].some(q=>q.nodeType===3&&q.data.trim())||[...c.children].some(q=>getComputedStyle(q).display.startsWith("inline"));
        const drawn=c.namespaceURI?.endsWith("svg")&&c.tagName!=="svg",sheet=c.tagName==="svg"&&big&&c.children.length>0;
        if(drawn||sheet){
          if(!sheet&&!holds&&(!big||!c.children.length))list.push({path:pathOf(scene,c),b,big,after:!!skip&&over(c)});
          else if(c.children.length)walk(c);
          continue;
        }
        if(!holds&&(media||text||painted(cs)&&!big))list.push({path:pathOf(scene,c),b,big,after:!!skip&&over(c)});
        else if(c.children.length)walk(c);
        else if(big)list.push({path:pathOf(scene,c),b,big,after:!!skip&&!!(skip.compareDocumentPosition(c)&4)});
      }
    })(scene);
    return list;
  }
  function nudge(a,p,{x=0,y=0,r=0,s=1,sy=1,o}={}){
    const n=follow(a.node,p.path);if(!n)return;
    let b=a.base.get(n);
    if(!b){
      const cs=getComputedStyle(n),k=cs.scale==="none"?1:parseFloat(cs.scale)||1;
      a.base.set(n,b={inline:n.style.transform,alpha:n.style.opacity,own:cs.transform==="none"?"":" "+cs.transform,tilt:parseFloat(cs.rotate)||0,k,o:Number(cs.opacity)});
    }
    if(env.step)r=0;
    if(n.namespaceURI?.endsWith("svg")&&n.tagName!=="svg"){
      // Drawn parts live in the drawing's own units. Turn the stage move into those.
      if(!b.up){
        const live=follow(a.src,p.path),m=q=>new DOMMatrix().scale(1/a.k).translate(-a.o.left,-a.o.top).multiply(q);
        b.up=m(live.parentNode.getScreenCTM());b.at=m(live.getScreenCTM());
      }
      const {cx,cy}=p.b,m=b.up.inverse().multiply(new DOMMatrix().translate(cx+x,cy+y).rotate(r).scale(s,s*sy).translate(-cx,-cy)).multiply(b.at);
      n.style.transformBox="view-box";n.style.transformOrigin="0 0";n.style.transform=m.toString();
      if(o!=null)n.style.opacity=(o*b.o).toFixed(4);
      a.touched.push(n);return;
    }
    // The move is in stage directions, on top of whatever tilt the author gave the piece.
    n.style.transform="rotate("+-b.tilt+"deg) translate("+px(x/b.k)+","+px(y/b.k)+") rotate("+(r+b.tilt).toFixed(3)+"deg) scale("+s.toFixed(5)+","+(s*sy).toFixed(5)+")"+b.own;
    if(o!=null)n.style.opacity=(o*b.o).toFixed(4);
    a.touched.push(n);
  }
  // Push everything near an impact away from it, then let it ring out.
  function shock(a,list,hit,amp,reach){
    if(abs(amp)<.02)return;
    for(const p of list)if(!p.big){
      const dx=p.b.cx-hit.x,dy=p.b.cy-hit.y,d=hypot(dx,dy)||1,k=amp*exp(-d/reach);
      nudge(a,p,{x:dx/d*k,y:dy/d*k});
    }
  }
  const surface=el=>{
    const own=skin(el),cs=getComputedStyle(own),c=contact.rgba(cs.backgroundColor);if(c[3]>.5)return c.slice(0,3);
    // A gradient ends at the frame, so its last colour is the one that carries on outside.
    const last=cs.backgroundImage.match(/rgba?\([^)]*\)/g)?.map(contact.rgba).filter(v=>v[3]>.9).at(-1);
    return last?last.slice(0,3):contact.backdropColor(own);
  };
  const rgb=c=>"rgb("+c.map(Math.round).join(",")+")";
  const streak=(a,bx,by,id)=>{if(!env.step&&(bx>.6||by>.6))kit.optics.directionalBlur(a.box,min(bx,30),min(by,30),"oil_cut_"+id);else a.box.style.filter="none"};
  // Let a plain scene run past its own frame, so a lean or a turn never bares an edge.
  const bleed=(a,scene)=>{if(!shared())a.node.style.boxShadow="0 0 0 "+px(1.2*max(scene.offsetWidth,scene.offsetHeight))+" "+rgb(surface(scene))};
  const DIR={left:[-1,0],right:[1,0],up:[0,-1],down:[0,1]};

  // ---- The seven handoffs. tau is seconds from the main accent.
  const book={};

  // Same thing, new setting. The ground is pulled out from under it.
  book.yank={lead:.4,tail:.66,beats:{grip:-.4,pull:0,gone:.2,land:.5},draw(s,A,B,q){
    const {tau,a,b,W,H}=q,[dx,dy]=DIR[q.dir]||(H>W?DIR.down:b.cx<=a.cx?DIR.right:DIR.left),span=dx?W:H;
    const taut=.013*min(W,H)*smooth(pr(tau,-.4,-.08)),creep=taut,run=span*1.12*pr(tau,0,.2)**1.9;
    const ground=actor(s,"ground",B,"without",q.toEl),page=actor(s,"page",A,"without",q.fromEl),go=carrier(s,A,B,q.fromEl,q.toEl,a,b);
    // The new setting was dragged a little by the leaving page and springs back.
    if(shared())return sweep(s,A,B,q,go,dx,dy,span);
    const drag=.022*span*exp(-max(0,tau-.08)*11)*cos(2*PI*2.1*max(0,tau-.08))*still;
    for(const p of q.piecesB)if(!p.big)nudge(ground,p,{x:dx*drag,y:dy*drag});
    // Before it goes, the cloth tightens: what lies on it leans, its edge stays put.
    const crease=1-pr(tau,0,.08);
    q.piecesA.forEach((p,i)=>{if(!p.big&&tau<.1)nudge(page,p,{x:dx*taut*crease*(1+.5*(i%2)),y:dy*taut*crease*(1+.5*(i%2)),r:(dx||-dy)*1.1*crease*taut/(.013*min(W,H))*(i%2?1:.4)})});
    const off=run,v=tau>0&&tau<.2?span*1.12*1.9*pr(tau,0,.2)**.9/.2/60:0;
    shift(page,dx*off,dy*off,dx?" skewX("+(-dx*4*pr(tau,0,.12)).toFixed(2)+"deg)":" skewY("+(-dy*2*pr(tau,0,.12)).toFixed(2)+"deg)");
    streak(page,abs(dx)*v*.16,abs(dy)*v*.16,"page");
    if(off>span*1.1)page.box.style.display="none";
    const edge=dx?(dx<0?W-off:off):(dy<0?H-off:off),at=dx?a.cx:a.cy,past=dx+dy<0?edge<at:edge>at;
    // Friction carries it a hair, then it rocks back and settles in its new place.
    const slip=creep+.035*span*out(pr(tau,0,.12),2),m=pr(tau,.09,.44),g=m<1?1-(1-m*m*(3-2*m))**1.35:1,rock=7*ring(tau,2.6,6.5)*(dx||.6);
    const back=1-g,k=lerp(1,b.m/a.m,g);
    go(past?1:0,{x:lerp(a.cx,b.cx,g)+dx*slip*back,y:lerp(a.cy,b.cy,g)+dy*slip*back,r:rock},k);
    if(past)above(s,B,q,ground);
  }};

  // The same idea where the ground cannot be pulled away. A board slides under the held
  // thing. On a desktop the other windows clear out to their nearest edge.
  function sweep(s,A,B,q,go,dx,dy,span){
    const {tau,a,b,W,H}=q,wa=actor(s,"page",A,"without",q.fromEl),wb=actor(s,"ground",B,"without",q.toEl),desk=env.ground==="desk";
    const p=kit.ease.bezier(.5,0,.12,1)(pr(tau,-.12,.42)),v=desk?0:abs(kit.ease.bezier(.5,0,.12,1)(pr(tau+.008,-.12,.42))-p)/.5*span;
    if(desk){
      ground(s,B);
      const away=(p0,k)=>{const x=p0.b.cx/W-.5,y=p0.b.cy/H-.5,h=abs(x)>=abs(y);return {x:h?sign(x||1)*(W*.5+p0.b.w)*k:0,y:h?0:sign(y||1)*(H*.5+p0.b.h)*k}};
      const go1=pr(tau,-.06,.2)**2.2,come=1-out(pr(tau,.16,.5),3.4);
      for(const n of q.piecesA)if(!n.big)nudge(wa,n,go1<1?away(n,go1):{o:0});
      for(const n of q.piecesB)if(!n.big)nudge(wb,n,come<1?away(n,come):{o:0});
      if(go1>=1)wa.box.style.display="none";if(come>=1)wb.box.style.display="none";
    }else{
      const off=(span+gridFix(A,span,dx))*p;
      ground(s,B,dx*off,dy*off);
      shift(wa,dx*off,dy*off);shift(wb,dx*(off-span-gridFix(A,span,dx)),dy*(off-span-gridFix(A,span,dx)));
      streak(wa,abs(dx)*v*.3,abs(dy)*v*.3,"wa");streak(wb,abs(dx)*v*.3,abs(dy)*v*.3,"wb");
    }
    // Held still while everything passes, tugged a little, then set down.
    const g=smooth(pr(tau,.12,.5)),tug=.02*span*sin(PI*pr(tau,-.12,.42));
    go(tau>.15?1:0,{x:lerp(a.cx,b.cx,g)+dx*tug,y:lerp(a.cy,b.cy,g)+dy*tug,r:5*ring(tau,2.4,6.5)*(dx||.6)},lerp(1,b.m/a.m,g));
    above(s,B,q,wb);
  }
  // Round a pan up to whole texture cells, so the pattern runs on across the join.
  function gridFix(scene,span,horizontal){
    const c=getComputedStyle(scene).backgroundSize.split(",")[0].split(" ").map(parseFloat),n=(horizontal?c[0]:c[1]??c[0])||0;
    return n>0?(n-span%n)%n:0;
  }

  // Because of this, that. The subject is drawn back, held, and let go.
  book.sling={lead:.72,tail:.6,beats:{draw:-.72,hold:-.32,release:-.2,hit:0},draw(s,A,B,q){
    const {tau,a,b,W,H}=q;
    let d=DIR[q.dir];
    if(!d){const x=(b.cx-a.cx)/W,y=(b.cy-a.cy)/H;d=abs(x)<.06&&abs(y)<.06?(H>W?DIR.up:DIR.right):abs(x)>=abs(y)?[sign(x),0]:[0,sign(y)]}
    const [dx,dy]=d,base=dx?W:H,span=base+(shared()?gridFix(A,base,dx):0),room=dx?(dx>0?a.cx:W-a.cx):(dy>0?a.cy:H-a.cy);
    const P=min(.23*span,max(.09*span,room-.1*span)),pull=P*draw(pr(tau,-.72,-.3)),x=pr(tau,-.2,0);
    const free=1-pr(tau,-.2,-.12),cam=span*(x<1?x*x*(2.2-1.2*x):1),after=max(0,tau);
    const wa=actor(s,"wa",A,"without",q.fromEl),wb=actor(s,"wb",B,"without",q.toEl),go=carrier(s,A,B,q.fromEl,q.toEl,a,b);
    // Everything is tied to the subject: the nearer, the harder it is pulled along.
    for(const p of q.piecesA)if(!p.big){
      const k=exp(-hypot(p.b.cx-a.cx,p.b.cy-a.cy)/(.42*max(W,H)))*.62*pull*free;
      nudge(wa,p,{x:-dx*k,y:-dy*k});
    }
    const jolt=.028*span*ring(after,2.8,8.5),v=x>0&&x<1?span*(4.4*x-3.6*x*x)/.2/60:0;
    if(shared()){
      const k=env.ground==="canvas"?1:0;ground(s,B,-dx*(cam-(x>=1?span:0)-jolt)*k,-dy*(cam-(x>=1?span:0)-jolt)*k);
    }
    shift(wa,-dx*cam,-dy*cam);shift(wb,dx*(span-cam+jolt),dy*(span-cam+jolt));
    if(x>=1)bleed(wb,B);
    streak(wa,abs(dx)*v*.15,abs(dy)*v*.15,"wa");streak(wb,abs(dx)*v*.15,abs(dy)*v*.15,"wb");
    if(x>=1)wa.box.style.display="none";if(x<=0)wb.box.style.display="none";
    shock(wb,q.piecesB,{x:b.cx,y:b.cy},.05*span*ring(after-.015,3,8),.34*max(W,H));
    // Long while it flies, short when it lands.
    const f=x**.8,len=1+.05*pull/P*(x?0:1)+.22*sin(PI*x)-.13*exp(-13*after)*still*(tau>=0)*cos(2*PI*3*after),wid=1/sqrt(len);
    const w=x>.45?1:0,k=lerp(1,b.m/a.m,x*x);
    go(w,{x:lerp(a.cx-dx*pull,b.cx,f)+dx*jolt*1.5,y:lerp(a.cy-dy*pull,b.cy,f)+dy*jolt*1.5,sx:dx?len:wid,sy:dy?len:wid},k);
    if(w)above(s,B,q,wb);
  }};

  // Many things come down to one, and that one opens into what follows.
  book.implode={lead:1,tail:.72,beats:{suck:-1,shut:-.2,burst:0,settle:.5},draw(s,A,B,q){
    const {tau,a,b,W,H}=q,far=hypot(W,H),hub={x:a.cx,y:a.cy},seed=min(.2,.07*min(W,H)/min(a.w,a.h)+.05);
    const spin=(p,k,dir)=>{
      const x=p.b.cx-hub.x,y=p.b.cy-hub.y,r=hypot(x,y)*k,t=atan2(y,x)+dir*(1-k)*1.15;
      return {x:hub.x+r*cos(t)-p.b.cx,y:hub.y+r*sin(t)-p.b.cy,r:dir*(1-k)*50};
    };
    if(shared())ground(s,tau<0?A:B);
    const wa=actor(s,"wa",A,"without",q.fromEl);let fed=0;
    const near=[...q.piecesA].sort((m,n)=>n.big-m.big||hypot(m.b.cx-hub.x,m.b.cy-hub.y)-hypot(n.b.cx-hub.x,n.b.cy-hub.y)),small=near.filter(p=>!p.big);
    for(const p of near){
      // Small things are caught first. A full picture is drawn in last, as the room itself.
      const i=small.indexOf(p),t0=p.big?-.62:-1+.36*i/max(1,small.length-1),u=pr(tau,t0,p.big?-.2:t0+.42),k=1-u**2.7;
      fed+=.05*exp(-(((tau-(p.big?-.2:t0+.42))/.05)**2));
      if(k<=.002){nudge(wa,p,{o:0});continue}
      nudge(wa,p,p.big?{x:(hub.x-p.b.cx)*(1-k),y:(hub.y-p.b.cy)*(1-k),s:max(.001,k)}:{...spin(p,k,1),s:.24+.76*sqrt(k)});
    }
    const shut=pr(tau,-.22,-.1),core=lerp(1+min(.1,fed),seed,shut**2.2);
    if(tau<0){carrier(s,A,B,q.fromEl,q.toEl,a,b)(0,{r:-14*shut},core);return}
    // The new room opens as fast as its first pieces leave the seed.
    const wb=actor(s,"wb",B,"without",q.toEl),open=.02+out(pr(tau,0,.24),2.2);
    if(!shared())wb.box.style.clipPath="circle("+px(far*open)+" at "+px(hub.x)+" "+px(hub.y)+")";
    for(const p of q.piecesB){
      const d=hypot(p.b.cx-hub.x,p.b.cy-hub.y)/far,u=out(pr(tau,.02+.1*d,.42+.16*d),4);
      if(p.big)nudge(wb,p,{s:lerp(1.35,1,out(pr(tau,0,.6),3))});else nudge(wb,p,{...spin(p,u,-1),s:lerp(.2,1,u)});
    }
    const u=out(pr(tau,0,.34),3.6),pop=1+.07*ring(tau-.1,2.2,7);
    carrier(s,A,B,q.fromEl,q.toEl,a,b)(1,{x:lerp(hub.x,b.cx,u),y:lerp(hub.y,b.cy,u),r:-14*(1-u)},lerp(seed,b.m/a.m,u)*pop);
    above(s,B,q,wb);
  }};

  // This overturns that. A heavy fact drops, and the page turns over under the blow.
  book.slam={lead:.56,tail:.86,beats:{lift:-.56,fall:-.12,hit:0,land:.6},draw(s,A,B,q){
    const {tau,a,b,W,H}=q,tall=H>W,persp=1.7*max(W,H);
    const lift=draw(pr(tau,-.56,-.15))*(1-pr(tau,-.12,0)**2.4),x=pr(tau,0,.52),turn=180*out(x,2.5)+5*ring(tau-.4,2.4,9);
    // The struck side goes down, so the page turns about its long middle line.
    const side=tall?(a.cx>=W/2?1:-1):(a.cy>=H/2?-1:1),ang=side*(tau>0?turn:0),ax=tall?"rotateY":"rotateX";
    const board=(act,t)=>{
      const back=-.42*min(W,H)*sin(PI*min(1,abs(ang)/180))-(tau>.55?6*ring(tau-.58,3,10):0);
      act.box.style.backfaceVisibility="hidden";
      act.box.style.transform="translate("+W/2+"px,"+H/2+"px) perspective("+persp+"px) translateZ("+px(back)+") "+ax+"("+t.toFixed(3)+"deg) translate("+-W/2+"px,"+-H/2+"px)";
    };
    if(shared())return rattle(s,A,B,q,lift);
    const sa=surface(A),sb=surface(B),dark=contact.luma(sa)<contact.luma(sb)?sa:sb,floor=dark.map(v=>contact.luma(dark)<26?v+14:contact.luma(dark)>200?v*.86:v*.72);
    s.el.style.background=rgb(floor);
    if(abs(ang)<90)board(actor(s,"wa",A,"without",q.fromEl),ang);
    else{
      const wb=actor(s,"wb",B,"without",q.toEl);board(wb,ang-side*180);
      shock(wb,q.piecesB,{x:b.cx,y:b.cy},.05*min(W,H)*ring(tau-.6,3,9),.3*max(W,H));
    }
    // Tossed once by the blow. It turns over at its edge, which is where A becomes B.
    const y=pr(tau,.02,.6),fly=4*y*(1-y),spin=180*smooth(pr(y,.04,.8)),face=spin>90?1:0;
    const flat=face?180:0,g=smooth(y),press=tau>=0&&tau<.05?.95:1,knock=tau>.6?-.05*ring(tau-.6,3,11):0;
    const o={x:lerp(a.cx,b.cx,g),y:lerp(a.cy,b.cy,g)-.05*H*fly,r:-5*lift+side*7*sin(PI*y)*(1-y),persp:2.2*max(W,H)};
    o[tall?"ry":"rx"]=side*(spin-flat);
    carrier(s,A,B,q.fromEl,q.toEl,a,b)(face,o,lerp(1,b.m/a.m,g)*(1+.4*lift+.5*fly)*press*(1+knock));
    const top=s.actors.get(face?"to":"from"),wb=s.actors.get("wb"),up=max(lift,fly);
    if(up>.01&&!env.flat&&!contact.isFlat(A))top.box.style.filter="drop-shadow(0 "+px(.05*min(W,H)*up)+" "+px(.045*min(W,H)*up)+" rgba(0,0,0,"+(.34*min(1,up*1.6)).toFixed(3)+"))";
    if(face&&wb)above(s,B,q,wb);
  }};

  // On a shared ground the blow travels outwards and turns over one thing after another.
  function rattle(s,A,B,q,lift){
    const {tau,a,b,W,H}=q,wa=actor(s,"wa",A,"without",q.fromEl),wb=actor(s,"wb",B,"without",q.toEl),far=hypot(W,H),tall=H>W;
    ground(s,tau<0?A:B);
    const turn=(act,list,first)=>{for(const p of list){
      if(p.big)continue;
      const d=hypot(p.b.cx-a.cx,p.b.cy-a.cy)/far,t=tau-.02-.3*d,u=pr(t,0,.3),hop=sin(PI*u),half=first?u<.5:u>=.5;
      nudge(act,p,half?{y:-.07*min(W,H)*hop,sy:max(.02,abs(cos(PI*u))),s:1+.1*hop,r:(p.b.cx<a.cx?-1:1)*7*hop*(first?1:-1)}:{o:0});
    }};
    turn(wa,q.piecesA,true);turn(wb,q.piecesB,false);
    const y=pr(tau,.02,.56),fly=4*y*(1-y),g=smooth(y),face=y>=.5?1:0,press=tau>=0&&tau<.05?.94:1,knock=tau>.56?-.05*ring(tau-.56,3,11):0;
    carrier(s,A,B,q.fromEl,q.toEl,a,b)(face,{x:lerp(a.cx,b.cx,g),y:lerp(a.cy,b.cy,g)-.06*H*fly,r:-5*lift+6*sin(PI*y)*(1-y),sy:tau>0&&y<1?max(.02,abs(cos(PI*y))):1},lerp(1,b.m/a.m,g)*(1+.4*lift+.35*fly)*press*(1+knock));
    if(face)above(s,B,q,wb);
  }

  // It is bigger than you thought. The subject passes the lens and lands behind you.
  book.flyby={lead:.56,tail:.66,beats:{lean:-.56,charge:-.26,pass:0,land:.36},draw(s,A,B,q){
    const {tau,a,b,W,H}=q,sx=q.dir==="left"?-1:q.dir==="right"?1:b.cx<a.cx?-1:1;
    const big=c=>3.2*max(W/c.w,H/c.h),exit={x:W*(.5+.6*sx),y:H*.62};
    if(tau<0){
      const lean=smooth(pr(tau,-.56,-.28)),x=pr(tau,-.26,0),e=x**2.1;
      if(shared())ground(s,A,0,0,1-pr(tau,-.4,-.1));
      const wa=actor(s,"wa",A,"without",q.fromEl);bleed(wa,A);zoom(wa,1-.02*lean+.6*e,a.cx,a.cy);
      carrier(s,A,B,q.fromEl,q.toEl,a,b)(0,{x:lerp(a.cx,exit.x,e),y:lerp(a.cy,exit.y,e),r:sx*(-3*lean+10*e)},exp(lerp(log(1-.12*lean),log(big(a)),e)));
      return;
    }
    if(shared())ground(s,B,0,0,pr(tau,.2,.6));
    const x=pr(tau,0,.36),e=out(x,3.4),after=tau-.36;
    const wb=actor(s,"wb",B,"without",q.toEl);
    shock(wb,q.piecesB,{x:b.cx,y:b.cy},.06*min(W,H)*ring(after,3,8.5),.36*max(W,H));
    bleed(wb,B);zoom(wb,lerp(1.5,1,out(pr(tau,0,.44),3)),b.cx,b.cy);
    const two=actor(s,"to",B,"only",q.toEl);
    place(two,b,{x:lerp(exit.x,b.cx,e),y:lerp(exit.y,b.cy,e),r:sx*7*(1-e),s:exp(lerp(log(big(b)),0,e))*(1-.045*ring(after,3,9))});
    above(s,B,q,wb);
  }};

  // Not that. One stroke, a held breath, and the old answer comes apart.
  book.slice={lead:.5,tail:.74,beats:{stroke:-.5,silence:-.4,part:0,clear:.44},draw(s,A,B,q){
    const {tau,a,b,W,H}=q,L=hypot(W,H)*1.3;
    let t=atan2(b.cy-a.cy,b.cx-a.cx);if(t>PI/2)t-=PI;if(t<-PI/2)t+=PI;
    if(abs(t)<.14||abs(t)>.7)t=(t>0&&abs(t)>.02?1:-1)*(H>W?.42:.27);
    const c=cos(t),n=sin(t),P={x:a.cx,y:a.cy},e=pr(tau,0,.44)**2.1;
    if(shared())ground(s,A);
    // The halves turn as they part, so they open like a hinge from the near end of the stroke and never cross.
    const hinge=max(...[[0,0],[W,0],[0,H],[W,H]].map(([x,y])=>-((x-P.x)*c+(y-P.y)*n))),gapAt=.92*H*e**1.35+hinge*sin(5*e*PI/180);
    const wb=actor(s,"wb",B,"all");zoom(wb,lerp(1.09,1,out(pr(tau,0,.6),3)),b.cx,b.cy);
    // With no sheet to hide behind, the new things show only through the opening.
    if(shared()&&e<1){
      // It follows the two real edges, so old and new never share a spot.
      const z=lerp(1.09,1,out(pr(tau,0,.6),3)),back=v=>px((v[0]-b.cx*(1-z))/z)+" "+px((v[1]-b.cy*(1-z))/z),far=L*1.2,clear=.012*min(W,H);
      const edge=sd=>[-far,far].map(m=>{
        const down=(n>=0?-1:1)*sd,slip=.34*max(W,H)*e**.8*down,turn=sd*5*e*PI/180,x=c*m+n*sd*clear,y=n*m-c*sd*clear;
        return [P.x+c*slip-n*sd*gapAt+x*cos(turn)-y*sin(turn),P.y+n*slip+c*sd*gapAt+x*sin(turn)+y*cos(turn)];
      });
      const up=edge(-1),low=edge(1);
      wb.box.style.clipPath=gapAt<clear*2?"inset(50%)":"polygon("+[up[0],up[1],low[1],low[0]].map(back).join(",")+")";
    }
    // A torn edge keeps one shape for the whole cut, and shows its lighter core.
    const tear=env.edge==="paper"?Array.from({length:61},(_,i)=>.009*min(W,H)*(sin(i*2.3)+sin(i*5.1+1)+.6*sin(i*9.7))):[0,0];
    const cut=(key,sd)=>{
      // sd -1 keeps the half above the stroke, 1 the half below.
      const act=actor(s,key,A,"all");bleed(act,A);const far=L*1.2,nx=-n*sd*far,ny=c*sd*far;
      const lip=tear.map((w,i)=>{const m=-L+2*L*i/(tear.length-1);return [P.x+c*m-n*w,P.y+n*m+c*w]}),q1=lip[0],q2=lip.at(-1);
      const outline=extra=>"polygon("+[...lip.map(v=>[v[0]+n*sd*extra,v[1]-c*sd*extra]),[q2[0]+nx,q2[1]+ny],[q1[0]+nx,q1[1]+ny]].map(v=>px(v[0])+" "+px(v[1])).join(",")+")";
      act.box.style.clipPath=outline(0);
      // It slips along the stroke first, then falls away from it.
      const slip=.34*max(W,H)*e**.8,gap=gapAt,down=(n>=0?-1:1)*sd;
      const r=sd*5*e;
      act.box.style.transform="translate("+px(c*slip*down-n*sd*gap+P.x)+","+px(n*slip*down+c*sd*gap+P.y)+") rotate("+r.toFixed(3)+"deg) translate("+px(-P.x)+","+px(-P.y)+")";
      if(e>=1)act.box.style.display="none";
      if(env.edge==="paper"&&tau>=0&&e<1){
        let f=s.el.querySelector('[data-fibre="'+key+'"]');
        if(!f){f=document.createElement("div");f.dataset.fibre=key;s.el.append(f)}
        const v=surface(A).map(v=>lerp(v,255,.72));
        f.style.cssText="position:absolute;inset:0;transform-origin:0 0;box-shadow:0 0 0 "+px(L)+" "+rgb(v)+";background:"+rgb(v)+";z-index:"+act.box.style.zIndex+";clip-path:"+outline(.011*min(W,H))+";transform:"+act.box.style.transform;
        s.el.insertBefore(f,act.box);
      }
    };
    for(const f of s.el.querySelectorAll("[data-fibre]"))f.style.display="none";
    cut("up",-1);cut("low",1);
    // The blade is a sliver of the next scene seen through the cut. Its hairline stays.
    let k=s.blade;if(!k||!k.isConnected){k=s.blade=document.createElement("div");s.el.append(k)}
    if(tau>=.03){k.style.display="none";return}
    const u=pr(tau,-.5,-.4),v=pr(tau,-.46,-.33),x1=-L/2+L*u,hair=max(1,.0016*min(W,H)),w=max(hair,.013*min(W,H)*(1-v));
    const la=contact.luma(surface(A)),col=abs(contact.luma(surface(B))-la)>70?rgb(surface(B)):la>128?"#0b0c0e":"#ffffff";
    k.style.cssText="position:absolute;left:0;top:0;z-index:40;width:"+px(x1+L/2)+";height:"+px(w)+";background:"+col+";transform-origin:0 0;clip-path:"+(v<1?"polygon(0 "+px(w/2-hair/2)+","+(100*v).toFixed(1)+"% "+px(w/2-hair/2)+","+(100*lerp(v,1,.7)).toFixed(1)+"% 0,100% 50%,"+(100*lerp(v,1,.7)).toFixed(1)+"% 100%,"+(100*v).toFixed(1)+"% "+px(w/2+hair/2)+",0 "+px(w/2+hair/2)+")":"none")+";transform:translate("+px(P.x-c*L/2+n*w/2)+","+px(P.y-n*L/2-c*w/2)+") rotate("+t.toFixed(4)+"rad)";
  }};

  // That was only a part. The whole old scene turns out to be one item in the new one.
  book.pullback={lead:.34,tail:.8,beats:{ease:-.34,pull:0,lock:.56},keep:true,draw(s,A,B,q){
    if(env.carry==="outline")return trace(s,A,B,q);
    const {tau,b,W,H}=q,x=pr(tau,0,.58),g=tau<0?-.012*smooth(pr(tau,-.34,0)):lerp(-.012,1,x<.3?.5*(x/.3)**2.2*.92:1-.54*((1-x)/.7)**3.6);
    const full={x:0,y:0,w:W,h:H},k0=min(W/b.w,H/b.h),k=exp(lerp(log(k0),0,g)),h=k0>1.001?(1-k/k0)/(1-1/k0):g;
    // The slot starts as the frame. One uniform camera carries everything else.
    const w=W*(b.w/W)**g,hh=H*(b.h/H)**g,cx=lerp(W/2,b.cx,h),cy=lerp(H/2,b.cy,h);
    if(shared())ground(s,B,0,0,env.ground==="desk"?1:g<.5?1-pr(tau,-.3,.02):pr(tau,.36,.7));
    const wb=actor(s,"wb",B,"all"),lock=ring(tau-.54,2.6,8);
    wb.box.style.transform="translate("+px(cx-b.cx*k)+","+px(cy-b.cy*k)+") scale("+k.toFixed(5)+")";
    for(const p of q.piecesB)if(!p.big&&!(p.b.x<b.x+b.w&&p.b.x+p.b.w>b.x&&p.b.y<b.y+b.h&&p.b.y+p.b.h>b.y)){
      // Nearer layers leave later, which gives the retreat its depth.
      const d=.42*(1-g),dx=p.b.cx-b.cx,dy=p.b.cy-b.cy,l=hypot(dx,dy)||1,z=-.012*min(W,H)*lock;
      nudge(wb,p,{x:dx*d+dx/l*z,y:dy*d+dy/l*z});
    }
    inset(actor(s,"wa",A,"all"),{x:cx-w/2,y:cy-hh/2,w,h:hh},q,g);
    if(shared()){
      // Nothing hides behind a sheet here, so the slot draws its outline late and its picture last.
      const n=follow(wb.node,pathOf(B,q.toEl));
      const set=(m,k)=>{if(!wb.base.has(m))wb.base.set(m,{inline:m.style.transform,alpha:m.style.opacity});m.style.opacity=k.toFixed(4);wb.touched.push(m)};
      if(MEDIA.test(n.tagName)||n.namespaceURI?.endsWith("svg"))set(n,smooth(pr(g,.955,.995)));
      else{set(n,env.ground==="desk"?1:smooth(pr(g,.1,.5)));if(env.ground==="canvas")for(const m of n.children)set(m,smooth(pr(g,.955,.995)))}
    }
    // A slot that already holds its own picture takes over during the landing.
    if(own(q.toEl))s.actors.get("wa").box.style.opacity=(1-smooth(pr(g,.955,.995))).toFixed(4);
  },rest(s,A,B,q){if(env.carry!=="outline"&&!own(q.toEl))inset(actor(s,"wa",A,"all"),q.b,q,1)}};
  // Old systems never scaled a picture. A hollow frame hops from one size to the other.
  function trace(s,A,B,q){
    const {tau,b,W,H}=q,u=pr(tau,0,.46);
    if(tau<0){actor(s,"wa",A,"all");ground(s,A);return}
    ground(s,B);actor(s,"wb",B,"without",q.toEl);
    if(u>=1){actor(s,"to",B,"only",q.toEl);return}
    let f=s.el.querySelector("[data-trace]");
    if(!f){f=document.createElement("div");f.dataset.trace="1";s.el.append(f)}
    f.style.cssText="position:absolute;z-index:45;mix-blend-mode:difference;border:"+px(max(2,.0028*min(W,H)))+" solid #fff;left:"+px(lerp(0,b.x,u))+";top:"+px(lerp(0,b.y,u))+";width:"+px(lerp(W,b.w,u))+";height:"+px(lerp(H,b.h,u));
  }
  const own=el=>MEDIA.test(el.tagName)||el.namespaceURI?.endsWith("svg")||!!el.querySelector("img,svg,canvas,video")||getComputedStyle(el).backgroundImage!=="none";
  function inset(act,to,{a,W,H,toEl},g){
    // The old shot is a picture now. It keeps its own ground, so nothing behind shows through it.
    if(shared()){const cs=getComputedStyle(skin(act.src));for(const k of ["backgroundImage","backgroundSize","backgroundPosition","backgroundRepeat"])act.node.style[k]=cs[k];act.node.style.backgroundColor=rgb(surface(act.src))}
    const focal=[clamp(a.cx/W),clamp(a.cy/H)],p=contact.coverPose(W,H,to,focal),rad=(parseFloat(getComputedStyle(toEl).borderTopLeftRadius)||0)*g;
    act.box.style.transform="translate("+px(p.x)+","+px(p.y)+") scale("+p.s.toFixed(5)+")";
    act.box.style.clipPath="inset("+p.clip.map(px).join(" ")+" round "+px(rad/p.s)+")";
  }

  // Getting it exactly right. Rings lock out of order like a safe, and the answer clicks in last.
  book.dial={lead:.86,tail:.42,beats:{turn:-.86,click1:-.44,click2:-.35,click3:-.26,click4:-.17,lock:0},draw(s,A,B,q){
    const {tau,a,b,W,H}=q,N=5,X=(a.cx+b.cx)/2,Y=(a.cy+b.cy)/2,far=hypot(max(X,W-X),max(Y,H-Y))+4;
    const first=max(.16*min(W,H),min(.36*min(W,H),.62*hypot(max(a.w,b.w),max(a.h,b.h))));
    if(shared()){
      // Things keep to their own orbit and trade places while they pass.
      ground(s,tau<-.3?A:B);
      const wa=actor(s,"wa",A,"without",q.fromEl),wb=actor(s,"wb",B,"without",q.toEl);
      const orbit=(act,list,old)=>{for(const p of list){
        if(p.big)continue;
        const vx=p.b.cx-X,vy=p.b.cy-Y,r=hypot(vx,vy),i=1+min(3,Math.floor(4*pr(r,first,far))),end=-.17-.09*[0,2,0,3,1][i],x=pr(tau,end-.42,end),dir=i%2?-1:1,span=dir*74*PI/180;
        const k=x<.5?(x/.5)**2.4*span:-span*(1-out((x-.5)/.5,3)),h=k+dir*.03*ring(tau-end,4,14),w=x<.5?1-pr(x,.3,.5)**2:out(pr(x,.5,.75),2);
        nudge(act,p,(x<.5)===old?{x:vx*cos(h)-vy*sin(h)-vx,y:vx*sin(h)+vy*cos(h)-vy,r:h*180/PI*.35,s:.55+.45*w}:{o:0});
      }};
      orbit(wa,q.piecesA,true);orbit(wb,q.piecesB,false);
      const x=pr(tau,-.5,0),k=x<.5?(x/.5)**2.6*118:-118*(1-out((x-.5)/.5,3)),g=smooth(x);
      carrier(s,A,B,q.fromEl,q.toEl,a,b)(x<.5?0:1,{x:lerp(a.cx,b.cx,g),y:lerp(a.cy,b.cy,g),r:k+2.2*ring(tau,4,14)},lerp(1,b.m/a.m,g));
      if(x>=.5)above(s,B,q,wb);
      return;
    }
    const R=Array.from({length:N+1},(_,i)=>i?first+(far-first)*((i-1)/(N-1))**1.25:0);
    for(let i=N-1;i>=0;i--){
      const end=i?-.17-.09*[0,2,0,3,1][i]:0,t0=end-(i?.42:.5),x=pr(tau,t0,end),dir=i%2?-1:1,span=dir*(i?58:118),half=x<.5;
      const k=half?(x/.5)**2.6*span:-span*(1-out((x-.5)/.5,3)),kick=dir*2.2*ring(tau-end,4,14),act=actor(s,"r"+i,half?A:B,"all"),src=half?A:B;
      act.box.style.zIndex=String(20-i);
      bleed(act,src);
      const o=R[i+1]+.6,r=R[i];
      const circ=(r,f)=>"M"+(X-r)+" "+Y+"a"+r+" "+r+" 0 1 "+f+" "+2*r+" 0a"+r+" "+r+" 0 1 "+f+" "+-2*r+" 0Z";
      act.box.style.clipPath='path(evenodd,"'+circ(o,1)+(r?circ(r,0):"")+'")';
      act.box.style.transform="translate("+px(X)+","+px(Y)+") rotate("+(k+kick).toFixed(3)+"deg) translate("+px(-X)+","+px(-Y)+")";
    }
  }};

  function play(name,A,B,t,{from,to,at,dur,dir}={}){
    const c=book[name];
    if(!c)throw Error("cuts: unknown handoff "+name+". Use "+Object.keys(book).join(", "));
    if(!Number.isFinite(at))throw Error("cuts: give the accent time as at");
    if(env.fit[name]==="avoid")throw Error("cuts: this style does not suit "+name+". Use "+Object.keys(book).filter(n=>env.fit[n]!=="avoid").join(", "));
    const k=dur?dur/(c.lead+c.tail):1,real=(t-at)/k,tau=env.step&&real>-c.lead&&real<c.tail?max(-c.lead+1e-6,Math.floor(real*k*env.step+1e-6)/env.step/k):real,host=A.parentElement;
    const idle=()=>{const s=stages.get(host);if(s&&s.A===A&&s.B===B)dropStage(host)};
    if(tau<=-c.lead){pose(A,true);pose(B,false,1);idle();return {phase:"A"}}
    const over=tau>=c.tail;
    if(over&&!c.keep){pose(A,false,1);pose(B,true);idle();return {phase:"B"}}
    pose(A,true);pose(B,true);
    const s=stageOf(A,B,name),fromEl=find(A,from),toEl=find(B,to);
    const q={tau,dir,fromEl,toEl,a:boxIn(s,fromEl),b:boxIn(s,toEl),W:s.W,H:s.H};
    still=1-smooth(pr(tau,c.tail-.2,c.tail));
    if(over){pose(A,false,1);s.el.style.background="none";s.el.querySelector("[data-trace]")?.remove();c.rest(s,A,B,q);return {phase:"B"}}
    q.piecesA=pieces(s,A,fromEl);q.piecesB=pieces(s,B,name==="slice"?null:toEl);
    s.el.style.background=shared()?"none":rgb(surface(tau<0?A:B));
    if(s.ground&&!shared()){s.ground.forEach(n=>n.remove());s.ground=null}
    s.el.querySelector("[data-trace]")?.remove();
    c.draw(s,A,B,q);
    if(shared())furniture(s,tau<0?A:B);
    pose(A,false);pose(B,false);
    A.dataset.oilTransition=B.dataset.oilTransition="1";
    return {phase:"seam",tau};
  }
  function beats(name,{at=0,dur}={}){
    const c=book[name],k=dur?dur/(c.lead+c.tail):1;
    return {start:at-c.lead*k,...Object.fromEntries(Object.entries(c.beats).map(([n,v])=>[n,at+v*k])),end:at+c.tail*k};
  }
  const api=Object.freeze({play,beats,use,get style(){return styled?env:null},names:Object.freeze(Object.keys(book)),
    ...Object.fromEntries(Object.keys(book).map(n=>[n,(A,B,t,o)=>play(n,A,B,t,o)]))});
  kit.cuts=api;
})(typeof window==="undefined"?globalThis:window);

;
// ---- craft-fx.js ----
// Oil Video 2.2 — Tactile 2D Craft & Geometry-Only Adaptive Shutter Kit (`OilKit.craft`)
// Fixed in P0 review:
//   - `createAdaptiveShutter` uses premultiplied additive accumulation (`globalCompositeOperation = "lighter"`)
//     with `1/N` alpha so N samples produce the exact linear arithmetic mean (0% opacity loss, 0 temporal bias),
//     and isolates each sample's canvas state via `bctx.save()/restore()`.
//   - `meshwarp` dynamically scales source bounding-box padding by `seam * scaleRatio` for crisp downscaling.
(function (global) {
  const OilKit = global.OilKit;
  if (!OilKit) throw new Error("Load motion-kit.js before craft-fx.js");
  const { ease } = OilKit;
  const { clamp } = ease;

  function affine(s0, s1, s2, d0, d1, d2) {
    const sx1 = s1[0] - s0[0], sy1 = s1[1] - s0[1];
    const sx2 = s2[0] - s0[0], sy2 = s2[1] - s0[1];
    const dx1 = d1[0] - d0[0], dy1 = d1[1] - d0[1];
    const dx2 = d2[0] - d0[0], dy2 = d2[1] - d0[1];
    const det = sx1 * sy2 - sx2 * sy1 || 1e-9;
    const a = (dx1 * sy2 - dx2 * sy1) / det;
    const c = (dx2 * sx1 - dx1 * sx2) / det;
    const b = (dy1 * sy2 - dy2 * sy1) / det;
    const d = (dy2 * sx1 - dy1 * sx2) / det;
    return [a, b, c, d, d0[0] - a * s0[0] - c * s0[1], d0[1] - b * s0[0] - d * s0[1]];
  }

  function grow(p, cx, cy, by) {
    const vx = p[0] - cx, vy = p[1] - cy;
    const len = Math.hypot(vx, vy) || 1;
    return [p[0] + (vx / len) * by, p[1] + (vy / len) * by];
  }

  // 1. Zero-WebGL 2D Mesh Deformation (drawImage only — never triggers Chrome CPU getImageData readback!)
  function meshwarp(ctx, img, warpFn, {
    x = 0,
    y = 0,
    width = 1920,
    height = 1080,
    cols = 12,
    rows = 12,
    seam = 1.2,
  } = {}) {
    if (!ctx || !img) return;
    const iw = img.naturalWidth || img.width || 0;
    const ih = img.naturalHeight || img.height || 0;
    if (iw <= 0 || ih <= 0 || width <= 0 || height <= 0) return;

    const srcPad = Math.max(2, Math.ceil(seam * Math.max(iw / width, ih / height) * 2));
    const pts = [];
    for (let j = 0; j <= rows; j++) {
      for (let i = 0; i <= cols; i++) {
        const u = i / cols;
        const v = j / rows;
        const dd = warpFn ? warpFn(u, v) : [0, 0];
        pts.push({
          s: [u * iw, v * ih],
          d: [x + u * width + dd[0], y + v * height + dd[1]],
        });
      }
    }
    const at = (i, j) => pts[j * (cols + 1) + i];
    const drawTri = (A, B, C) => {
      const m = affine(A.s, B.s, C.s, A.d, B.d, C.d);
      const cx = (A.d[0] + B.d[0] + C.d[0]) / 3;
      const cy = (A.d[1] + B.d[1] + C.d[1]) / 3;
      const a = grow(A.d, cx, cy, seam);
      const b = grow(B.d, cx, cy, seam);
      const c = grow(C.d, cx, cy, seam);
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(a[0], a[1]);
      ctx.lineTo(b[0], b[1]);
      ctx.lineTo(c[0], c[1]);
      ctx.closePath();
      ctx.clip();
      ctx.transform(m[0], m[1], m[2], m[3], m[4], m[5]);
      const x0 = Math.max(0, Math.min(A.s[0], B.s[0], C.s[0]) - srcPad);
      const y0 = Math.max(0, Math.min(A.s[1], B.s[1], C.s[1]) - srcPad);
      const x1 = Math.min(iw, Math.max(A.s[0], B.s[0], C.s[0]) + srcPad);
      const y1 = Math.min(ih, Math.max(A.s[1], B.s[1], C.s[1]) + srcPad);
      if (x1 > x0 && y1 > y0) {
        ctx.drawImage(img, x0, y0, x1 - x0, y1 - y0, x0, y0, x1 - x0, y1 - y0);
      }
      ctx.restore();
    };
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const p00 = at(i, j), p10 = at(i + 1, j), p01 = at(i, j + 1), p11 = at(i + 1, j + 1);
        drawTri(p00, p10, p11);
        drawTri(p00, p11, p01);
      }
    }
  }

  function sway({ t = 0, root = [0.5, 0], dir = [1, 0], amp = 16, speed = 0.55, lag = 0.85, power = 1.5, weight = null } = {}) {
    const len = Math.hypot(dir[0], dir[1]) || 1;
    const ux = dir[0] / len;
    const uy = dir[1] / len;
    return (u, v) => {
      const dist = Math.min(1.5, Math.hypot(u - root[0], v - root[1]));
      const w = (weight ? weight(u, v) : 1) * Math.pow(dist, power);
      const s = Math.sin((t * speed - dist * lag) * Math.PI * 2) * amp * w;
      return [s * ux, s * uy];
    };
  }

  // 2. Geometry-Only Adaptive Sub-Frame Shutter Blur (exact linear 1/N premultiplied mean via "lighter")
  function createAdaptiveShutter(width = 1920, height = 1080, scale = 0.5) {
    const bw = Math.max(64, Math.round(width * scale));
    const bh = Math.max(64, Math.round(height * scale));
    const buf = document.createElement("canvas");
    buf.width = bw;
    buf.height = bh;
    const bctx = buf.getContext("2d");

    const acc = document.createElement("canvas");
    acc.width = bw;
    acc.height = bh;
    const actx = acc.getContext("2d");

    return function sweep(dstCtx, t, {
      fps = global.__OIL_FPS__??60,
      speed = 0, project, cuts = [],
      shutter = 0.5,
      spacing = 2.0,
      maxSamples = 11,
      start = 0,
      end = 9999,
    }, paintFn) {
      const exp = OilKit.exposure(project ?? speed,t,{fps,shutterRatio:shutter,cuts:[start,end,...cuts]});
      const tMin = exp.start, span = exp.end-exp.start;
      const travelPx = t < start || t > end ? 0 : exp.length;
      const samples = travelPx < spacing ? 1 : Math.min(maxSamples, Math.max(3, Math.ceil(travelPx / spacing) | 1));

      if (samples <= 1) {
        dstCtx.save();
        paintFn(dstCtx, t);
        dstCtx.restore();
        return 1;
      }

      actx.setTransform(1, 0, 0, 1, 0, 0);
      actx.clearRect(0, 0, bw, bh);

      for (let i = 0; i < samples; i++) {
        const u = samples === 1 ? 0.5 : i / (samples - 1);
        const st = tMin + span * u;
        bctx.setTransform(1, 0, 0, 1, 0, 0);
        bctx.clearRect(0, 0, bw, bh);
        bctx.save();
        bctx.setTransform(scale, 0, 0, scale, 0, 0);
        paintFn(bctx, st);
        bctx.restore();

        actx.save();
        actx.globalCompositeOperation = "lighter";
        actx.globalAlpha = 1 / samples;
        actx.drawImage(buf, 0, 0);
        actx.restore();
      }

      dstCtx.save();
      dstCtx.drawImage(acc, 0, 0, bw, bh, 0, 0, width, height);
      dstCtx.restore();
      return samples;
    };
  }

  // 3. Deterministic Beat-Driven Print Misregistration Offset
  function risoOffset(t, beats = [], { jumpPx = 10, settleSec = 0.25 } = {}) {
    let ox = 0, oy = 0;
    for (let i = 0; i < beats.length; i++) {
      const dt = t - beats[i];
      if (dt >= 0 && dt < settleSec) {
        const decay = 1 - ease.crispStop(dt / settleSec);
        const dir = i % 2 === 0 ? 1 : -1;
        ox += dir * jumpPx * decay;
        oy += -dir * jumpPx * 0.55 * decay;
      }
    }
    return { x: Number(ox.toFixed(2)), y: Number(oy.toFixed(2)) };
  }

  // Pool canvases by destination. Operators replace the full backing surface.
  const surfaces=new WeakMap();
  function scratch(ctx,key,w=ctx.canvas.width,h=ctx.canvas.height){
    if(!surfaces.has(ctx))surfaces.set(ctx,{});
    const pool=surfaces.get(ctx);
    const c=pool[key]??=(typeof OffscreenCanvas==="function"?new OffscreenCanvas(w,h):document.createElement("canvas"));
    if(c.width!==w)c.width=w;
    if(c.height!==h)c.height=h;
    const g=c.getContext("2d",{willReadFrequently:key==="mask"||key==="base"});
    g.clearRect(0,0,w,h);
    return g;
  }
  function replace(ctx,src){
    ctx.save();
    ctx.resetTransform();ctx.globalAlpha=1;ctx.filter="none";
    ctx.globalCompositeOperation="copy";
    ctx.drawImage(src,0,0,ctx.canvas.width,ctx.canvas.height);
    ctx.restore();
  }
  function transition(draw){
    return function(ctx,a,b,u,options={}){
      if(u<=0||u>=1)return replace(ctx,u<=0?a:b);
      const g=scratch(ctx,"frame");
      g.save();
      try{draw(g,ctx.canvas.width,ctx.canvas.height,a,b,u,options,ctx)}
      finally{g.restore()}
      replace(ctx,g.canvas);
    };
  }
  const coarseCut=transition((g,w,h,a,b,u,{origin={x:w/2,y:h/2},maxCell=48,peak=.42},ctx)=>{
    if(!(peak>0&&peak<1&&maxCell>=1))throw Error("Invalid coarseCut options");
    const src=u<peak?a:b,amount=u<peak?u/peak:(1-u)/(1-peak);
    const cell=Math.round(1+(maxCell-1)*amount**2);
    if(cell===1)return g.drawImage(src,0,0,w,h);
    const x=Math.round(origin.x-cell/2),y=Math.round(origin.y-cell/2);
    const left=x-Math.ceil(x/cell)*cell,top=y-Math.ceil(y/cell)*cell;
    const cols=Math.ceil((w-left)/cell),rows=Math.ceil((h-top)/cell);
    const small=scratch(ctx,"grid",cols,rows);
    // Downsample once and extend partial border cells with their nearest edge.
    const sw=src.naturalWidth||src.width,sh=src.naturalHeight||src.height;
    const xs=[left,0,w,left+cols*cell],ys=[top,0,h,top+rows*cell];
    const border=Math.min(Math.ceil(maxCell),Math.max(w,h));
    const pad=scratch(ctx,"padded",Math.max(w+2*border,cols*cell),Math.max(h+2*border,rows*cell));
    for(let j=0;j<3;j++)for(let i=0;i<3;i++){
      const dx=xs[i]-left,dy=ys[j]-top,dw=xs[i+1]-xs[i],dh=ys[j+1]-ys[j];
      if(dw&&dh)pad.drawImage(src,i===2?sw-1:0,j===2?sh-1:0,i===1?sw:1,j===1?sh:1,dx,dy,dw,dh);
    }
    small.imageSmoothingEnabled=false;
    small.drawImage(pad.canvas,0,0,cols*cell,rows*cell,0,0,cols,rows);
    g.imageSmoothingEnabled=false;
    g.drawImage(small.canvas,left,top,cols*cell,rows*cell);
  });
  const advancingMatte=transition((g,w,h,a,b,u,{
    orderField=(x,y)=>Math.hypot(x-.5,y-.5)*Math.SQRT2,cell=12,jitter=.08,softness=.04,
    edgeWidth=.05,accentColor=null,seed=7
  },ctx)=>{
    if(!(Number.isFinite(cell)&&cell>=1))throw Error("Invalid matte cell");
    cell=Math.round(cell);
    const matte=scratch(ctx,"matte"),edge=accentColor?scratch(ctx,"edge"):null;
    if(edge)edge.fillStyle=accentColor;
    let rng=seed>>>0;
    for(let y=0;y<h;y+=cell)for(let x=0;x<w;x+=cell){
      rng=(Math.imul(1664525,rng)+1013904223)>>>0;
      const order=orderField(Math.min(1,(x+cell/2)/w),Math.min(1,(y+cell/2)/h));
      const d=u*(1+softness)-clamp(order+(rng/4294967296-.5)*2*jitter);
      const t=softness>0?clamp(d/softness):Number(d>=0);
      matte.globalAlpha=t*t*(3-2*t);matte.fillRect(x,y,cell,cell);
      if(edge&&edgeWidth>0){
        edge.globalAlpha=clamp(1-Math.abs(d-softness/2)/edgeWidth);
        edge.fillRect(x,y,cell,cell);
      }
    }
    const reveal=scratch(ctx,"reveal");
    reveal.drawImage(b,0,0,w,h);
    reveal.globalCompositeOperation="destination-in";reveal.drawImage(matte.canvas,0,0);
    reveal.globalCompositeOperation="source-over";
    g.drawImage(a,0,0,w,h);g.globalCompositeOperation="destination-out";g.drawImage(matte.canvas,0,0);
    g.globalCompositeOperation="lighter";g.drawImage(reveal.canvas,0,0);
    if(edge){g.globalCompositeOperation="source-over";g.drawImage(edge.canvas,0,0)}
  });
  function strip(g,src,w,h,horizontal,pos,span,offset){
    g.drawImage(src,horizontal?0:pos,horizontal?pos:0,horizontal?w:span,horizontal?span:h,
      horizontal?offset:pos,horizontal?pos:offset,horizontal?w:span,horizontal?span:h);
  }
  const seamSplit=transition((g,w,h,a,b,u,{pivot=.5,axis="x",bend=.25,gapPx=0},ctx)=>{
    const horizontal=axis==="x",length=horizontal?w:h,cross=horizontal?h:w;
    const p=Math.round(length*clamp(pivot)),t=u*u*(3-2*u);
    const layer=scratch(ctx,"split");layer.drawImage(a,0,0,w,h);
    g.drawImage(b,0,0,w,h);
    for(let i=0;i<cross;i++){
      const extra=(gapPx/2+bend*length*((i+.5)/cross-.5)**2)*4*t*(1-t);
      for(const side of [-1,1]){
        const size=side<0?p:length-p;
        if(!size)continue;
        const s=side<0?0:p,d=s+side*Math.max(0,Math.round(t*size+extra));
        const rect=pos=>horizontal?[pos,i,size,1]:[i,pos,1,size];
        g.drawImage(layer.canvas,...rect(s),...rect(d));
      }
    }
  });
  const movingBands=transition((g,w,h,a,b,u,{cuts,order,lag=.4,blurPx=18,direction=-1,axis="x"},ctx)=>{
    const horizontal=axis==="x",length=horizontal?w:h,cross=horizontal?h:w;
    const edges=[0,...(cuts??[Math.round(cross/3),Math.round(cross*2/3)]),cross],n=edges.length-1;
    order??=Array.from({length:n},(_,i)=>i);
    if(!(lag>=0&&lag<1)||edges.some((x,i)=>!Number.isInteger(x)||(i&&x<=edges[i-1]))||
      order.length!==n||new Set(order).size!==n||order.some(i=>!Number.isInteger(i)||i<0||i>=n))throw Error("Invalid band cuts/order/lag");
    const layers=[a,b].map((src,i)=>{
      const layer=scratch(ctx,"band"+i);layer.drawImage(src,0,0,w,h);return layer.canvas;
    });
    const sign=direction<0?-1:1;
    g.globalCompositeOperation="lighter";
    for(const [rank,i] of order.entries()){
      const t=n===1?u:clamp((u-lag*rank/(n-1))/(1-lag)),p=t*t*(3-2*t);
      if(t===0||t===1){
        g.globalAlpha=1;
        strip(g,layers[t],w,h,horizontal,edges[i],edges[i+1]-edges[i],0);
        continue;
      }
      const blur=Math.max(0,blurPx)*4*t*(1-t),taps=blur>.5?11:1;
      const weight=j=>Math.exp(-.08*(j-5)**2);
      let total=0;
      for(let j=0;j<taps;j++)total+=weight(j);
      for(let j=0;j<taps;j++){
        g.globalAlpha=weight(j)/total;
        const offset=sign*Math.round(clamp(length*p+(taps===1?0:(j-5)*blur/5),0,length));
        for(let k=0;k<2;k++)strip(g,layers[k],w,h,horizontal,edges[i],edges[i+1]-edges[i],offset-k*sign*length);
      }
    }
  });

  const linear=c=>c<=.04045?c/12.92:((c+.055)/1.055)**2.4;
  const srgb=c=>255*(c<=.0031308?12.92*c:1.055*c**(1/2.4)-.055);
  // Separable sliding box passes approximate a Gaussian without a radius-sized inner loop.
  function box(src,dst,width,height,step,stride,r){
    for(let row=0;row<height;row++){
      const base=row*stride;
      let sum=0;
      for(let i=0;i<Math.min(width,r);i++)sum+=src[base+i*step];
      for(let i=0;i<width;i++){
        if(i+r<width)sum+=src[base+(i+r)*step];
        if(i>r)sum-=src[base+(i-r-1)*step];
        dst[base+i*step]=sum/(2*r+1);
      }
    }
  }
  function contactSpill(ctx,baseSrc,maskSrc,{color=[255,255,255],radius=36,gain=.75}={}){
    if(gain===0)return replace(ctx,baseSrc);
    const {width:w,height:h}=ctx.canvas,n=w*h;
    const mask=scratch(ctx,"mask"),pool=surfaces.get(ctx);
    mask.drawImage(maskSrc,0,0,w,h);
    const m=mask.getImageData(0,0,w,h).data;
    if(pool.light?.length!==n){pool.light=new Float32Array(n);pool.temp=new Float32Array(n)}
    const {light,temp}=pool;
    let peak=0;
    for(let i=0,j=0;i<n;i++,j+=4){
      light[i]=m[j+3]/255*(.2126*linear(m[j]/255)+.7152*linear(m[j+1]/255)+.0722*linear(m[j+2]/255));
      peak=Math.max(peak,light[i]);
    }
    if(!peak)return replace(ctx,baseSrc);
    const r=Math.max(0,Math.round(radius/2));
    for(let i=0;i<3&&r;i++){box(light,temp,w,h,1,w,r);box(temp,light,h,w,w,1,r)}
    const base=scratch(ctx,"base");base.drawImage(baseSrc,0,0,w,h);
    const image=base.getImageData(0,0,w,h),data=image.data,rgb=color.map(c=>linear(c/255));
    for(let i=0;i<n;i++)if(light[i]>0)for(let k=0;k<3;k++){
      const j=4*i+k;
      data[j]=srgb(Math.min(1,linear(data[j]/255)+gain*light[i]*rgb[k]));
    }
    base.putImageData(image,0,0);replace(ctx,base.canvas);
  }

  // Signed mono samples, drawn once with no filled envelope or mirrored trace.
  function renderSoftPulseWave(ctx,samples,{x=0,y=0,width=ctx.canvas.width,height=ctx.canvas.height,
    baseline=y+height/2,lineWidth=1.5,color="#070809",gain=1,fade=.14}={}){
    if(!samples?.length||width<=0||height<=lineWidth)return;
    const n=Math.max(2,Math.ceil(width*2)),radius=Math.max(0,Math.min(baseline-y,y+height-baseline)-lineWidth);
    const edge=clamp(fade,1/n,.5);
    // Keep very hot recordings in the curved part of tanh, preserving peak detail.
    let peak=0;
    for(const sample of samples)peak=Math.max(peak,Math.abs(sample));
    const drive=Math.min(Math.abs(gain),3.6/(peak||1))*Math.sign(gain);
    const wave=new Path2D();
    for(let i=0;i<=n;i++){
      const u=i/n,pos=u*(samples.length-1),a=Math.floor(pos),b=Math.min(a+1,samples.length-1);
      const value=samples[a]+(samples[b]-samples[a])*(pos-a);
      const window=.5-.5*Math.cos(Math.PI*clamp(Math.min(u,1-u)/edge));
      const py=baseline-radius*window*Math.tanh(drive*value);
      if(i)wave.lineTo(x+u*width,py);else wave.moveTo(x,py);
    }
    ctx.save();
    ctx.lineWidth=lineWidth;ctx.strokeStyle=color;ctx.lineJoin=ctx.lineCap="round";
    ctx.stroke(wave);ctx.restore();
    return wave;
  }

  OilKit.craft = { renderSoftPulseWave, coarseCut, advancingMatte, seamSplit, movingBands, contactSpill, exposure: OilKit.exposure, meshwarp, sway, createAdaptiveShutter, risoOffset };
})(window);

;
// ---- media-kit.js ----
// Oil Video 2.5 — Universal Media Compositing & Voiceover Cue Primitives
// Exposed as window.OilKit.media & window.OilKit.voice
// Zero style/theme hardcoding: works with any aspect ratio, any footage, and any SRT/timing JSON.
(function (global) {
  const OilKit = (global.OilKit = global.OilKit || {});
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));

  /**
   * Map global timeline time `t` (sec) to source media time (sec).
   * segments: [{ from, srcIn, rate = 1, srcOut = Infinity, loop = false }]
   * Supports piecewise playback rates (0 = intentional hold, >1 = fast-forward waiting, 1 = natural).
   */
  function mediaTimeAt(t, segments) {
    if (!Array.isArray(segments) || segments.length === 0) return Math.max(0, t);
    let seg = segments[0];
    for (let i = 0; i < segments.length; i++) {
      if (t >= segments[i].from) seg = segments[i];
      else break;
    }
    const elapsed = Math.max(0, t - (seg.from ?? 0));
    const rate = seg.rate ?? 1;
    const srcIn = Math.max(0, seg.srcIn ?? 0);
    const raw = srcIn + elapsed * rate;
    if (Number.isFinite(seg.srcOut) && seg.srcOut > srcIn) {
      if (seg.loop) {
        const span = seg.srcOut - srcIn;
        return srcIn + (((raw - srcIn) % span) + span) % span;
      }
      return Math.min(seg.srcOut, raw);
    }
    return Math.max(0, raw);
  }

  /**
   * Continue a previous media segment schedule seamlessly across a scene boundary without resetting to 0.
   */
  function continueSegments(prevSegments, atGlobalT, nextRate = 1, extra = {}) {
    const srcIn = mediaTimeAt(atGlobalT, prevSegments);
    return [{ from: atGlobalT, srcIn, rate: nextRate, ...extra }];
  }

  /**
   * Deterministically bind a <video> element to exact source timestamp `srcTime` (sec).
   * dom-render.mjs automatically awaits `seeked` + `readyState >= 2` for every element carrying `data-oil-time`.
   */
  function syncVideo(videoEl, srcTime, { active = true } = {}) {
    if (!videoEl) return;
    videoEl.muted = true;
    videoEl.playsInline = true;
    if (!videoEl.paused) {
      try { videoEl.pause(); } catch {}
    }
    if (!active) {
      delete videoEl.dataset.oilTime;
      return;
    }
    const safeT = Math.max(0, Number.isFinite(srcTime) ? srcTime : 0);
    const dur = Number.isFinite(videoEl.duration) && videoEl.duration > 0 ? videoEl.duration : Infinity;
    const clampedT = Math.min(safeT, Math.max(0, dur - 0.004));
    videoEl.dataset.oilTime = clampedT.toFixed(4);
    // Position scans and DOM fingerprints use the requested time, never
    // video pixels. Leave the decoder alone until an actual frame is due.
    if (window.__OIL_PLACES__) return;
    if (Math.abs((videoEl.currentTime || 0) - clampedT) > 0.002) {
      try { videoEl.currentTime = clampedT; } catch {}
    }
  }

  /**
   * Zoom an <img> or <video> smoothly from full-fit (`progress = 0`) into a readable source-pixel ROI (`progress = 1`),
   * keeping the media cleanly inside its viewport (`boxW x boxH`) with zero empty margins.
   * roi: { x, y, w, h } in natural source pixels (or normalized 0..1 when roi.unit === "pct").
   */
  function applyROI(mediaEl, roi, boxW, boxH, {
    natW = 0,
    natH = 0,
    progress = 1,
    pad = 0.08,
    maxScale = 3.2,
    easeFn = null,
  } = {}) {
    if (!mediaEl || !roi || boxW <= 0 || boxH <= 0) return { scale: 1, tx: 0, ty: 0 };
    const nw = natW || mediaEl.videoWidth || mediaEl.naturalWidth || boxW;
    const nh = natH || mediaEl.videoHeight || mediaEl.naturalHeight || boxH;
    const baseFit = Math.min(boxW / nw, boxH / nh);
    const dispW = nw * baseFit;
    const dispH = nh * baseFit;
    const offX = (boxW - dispW) * 0.5;
    const offY = (boxH - dispH) * 0.5;

    const isPct = roi.unit === "pct";
    const rx = isPct ? roi.x * dispW : (roi.x / nw) * dispW;
    const ry = isPct ? roi.y * dispH : (roi.y / nh) * dispH;
    const rw = Math.max(8, isPct ? roi.w * dispW : (roi.w / nw) * dispW);
    const rh = Math.max(8, isPct ? roi.h * dispH : (roi.h / nh) * dispH);

    const availW = boxW * (1 - pad * 2);
    const availH = boxH * (1 - pad * 2);
    const targetScale = clamp(Math.min(availW / rw, availH / rh), 1, maxScale);
    const u = clamp(progress, 0, 1);
    const p = typeof easeFn === "function" ? easeFn(u) : (OilKit.ease?.crispStop ? OilKit.ease.crispStop(u) : u);

    // Logarithmic zoom for constant perceived speed
    const scale = Math.exp(Math.log(targetScale) * p);
    const roiCx = offX + rx + rw * 0.5;
    const roiCy = offY + ry + rh * 0.5;
    const rawTx = boxW * 0.5 - roiCx * scale;
    const rawTy = boxH * 0.5 - roiCy * scale;

    // Clamp translation so zoomed media never reveals empty background gaps
    const minTx = boxW - (offX + dispW) * scale;
    const maxTx = -offX * scale;
    const minTy = boxH - (offY + dispH) * scale;
    const maxTy = -offY * scale;
    const tx = minTx <= maxTx ? clamp(rawTx, minTx, maxTx) : (minTx + maxTx) * 0.5;
    const ty = minTy <= maxTy ? clamp(rawTy, minTy, maxTy) : (minTy + maxTy) * 0.5;

    mediaEl.style.position = "absolute";
    mediaEl.style.left = `${offX.toFixed(2)}px`;
    mediaEl.style.top = `${offY.toFixed(2)}px`;
    mediaEl.style.width = `${dispW.toFixed(2)}px`;
    mediaEl.style.height = `${dispH.toFixed(2)}px`;
    mediaEl.style.transformOrigin = "0 0";
    mediaEl.style.transform = `translate3d(${(tx + offX * (scale - 1)).toFixed(2)}px, ${(ty + offY * (scale - 1)).toFixed(2)}px, 0) scale(${scale.toFixed(5)})`;
    return { scale, tx, ty };
  }

  /**
   * Local dimming spotlight using a single crisp cutout hole (avoids ugly solid border boxes).
   * overlayEl should cover its media viewport (`position: absolute; inset: 0; pointer-events: none`).
   * rect: { x, y, w, h } in viewport px.
   */
  function applySpotlight(overlayEl, rect, { dim = 0.62, radius = 14, opacity = 1 } = {}) {
    if (!overlayEl) return;
    const op = clamp(opacity, 0, 1);
    if (!rect || op <= 0.005) {
      overlayEl.style.opacity = "0";
      return;
    }
    overlayEl.style.position = "absolute";
    overlayEl.style.left = `${rect.x.toFixed(1)}px`;
    overlayEl.style.top = `${rect.y.toFixed(1)}px`;
    overlayEl.style.width = `${Math.max(1, rect.w).toFixed(1)}px`;
    overlayEl.style.height = `${Math.max(1, rect.h).toFixed(1)}px`;
    overlayEl.style.borderRadius = `${radius}px`;
    overlayEl.style.boxShadow = `0 0 0 9999px rgba(8, 10, 14, ${(dim * op).toFixed(3)})`;
    overlayEl.style.opacity = "1";
    overlayEl.style.pointerEvents = "none";
  }

  /**
   * Scoped frosted-glass transition layer (places inside a media window or stage to shift focus from evidence to takeaway).
   */
  function applyFrost(frostEl, active01, { theme = "dark", blurPx = 18 } = {}) {
    if (!frostEl) return;
    const a = clamp(active01, 0, 1);
    if (a <= 0.005) {
      frostEl.style.opacity = "0";
      frostEl.style.backdropFilter = "none";
      frostEl.style.webkitBackdropFilter = "none";
      return;
    }
    const bg = theme === "light"
      ? `rgba(255, 255, 255, ${(0.58 * a).toFixed(3)})`
      : `rgba(10, 12, 16, ${(0.56 * a).toFixed(3)})`;
    const b = `blur(${(blurPx * a).toFixed(1)}px)`;
    frostEl.style.background = bg;
    frostEl.style.backdropFilter = b;
    frostEl.style.webkitBackdropFilter = b;
    frostEl.style.opacity = "1";
  }

  /**
   * Voiceover cue clock driven by `timing.json` (generated by kit/timing-from-srt.mjs).
   * Eliminates hardcoded animation timestamps when syncing visuals to spoken audio.
   */
  function createCueClock(timingData) {
    const cues = Array.isArray(timingData) ? timingData : (timingData?.cues || []);
    const segments = Array.isArray(timingData?.segments) ? timingData.segments : [];
    const bySeg = new Map();
    for (const seg of segments) {
      bySeg.set(seg.id, seg);
    }
    const byIndex = new Map();
    for (const c of cues) {
      byIndex.set(c.index, c);
    }

    function cue(segId, localIdx = 0) {
      if (typeof segId === "number") {
        return byIndex.get(segId) || cues[segId] || { index: segId, start: 0, end: 0, dur: 0, text: "" };
      }
      const seg = bySeg.get(segId);
      if (seg && Array.isArray(seg.cues) && seg.cues[localIdx]) return seg.cues[localIdx];
      return { index: -1, start: 0, end: 0, dur: 0, text: "" };
    }

    function segment(segId) {
      return bySeg.get(segId) || null;
    }

    function activeLine(t) {
      for (let i = 0; i < cues.length; i++) {
        const c = cues[i];
        if (t >= c.start && t <= c.end) {
          return {
            ...c,
            progress: clamp((t - c.start) / Math.max(0.05, c.end - c.start)),
          };
        }
      }
      return null;
    }

    return { cues, segments, cue, segment, activeLine };
  }

  /**
   * Turn any live <video>, image, or scrolling webpage into a calm, legible backdrop layer behind charts/typography.
   * Theme-agnostic: adjusts only darkness/brightness and subtle DOF blur without forcing any color palette.
   */
  function applyBackdrop(el, { dim = 0.55, blurPx = 4, scale = 1.04, saturate = 0.85 } = {}) {
    if (!el) return;
    const bright = clamp(1 - dim, 0.08, 1.0);
    el.style.filter = `brightness(${bright.toFixed(3)}) saturate(${saturate.toFixed(2)}) blur(${Math.max(0, blurPx).toFixed(1)}px)`;
    el.style.transform = `scale(${scale.toFixed(4)})`;
    el.style.transformOrigin = "50% 50%";
  }

  /**
   * Directional highlighter brush sweep over an element (e.g., an inline highlight bar on a real document/UI crop).
   */
  function applyBrushHighlight(el, progress01, { color = null } = {}) {
    if (!el) return;
    const p = clamp(progress01, 0, 1);
    const eased = OilKit.ease?.crispStop ? OilKit.ease.crispStop(p) : p;
    if (color) el.style.background = color;
    el.style.clipPath = `inset(0 ${((1 - eased) * 100).toFixed(2)}% 0 0)`;
    el.style.opacity = eased > 0.005 ? "1" : "0";
  }

  /**
   * Structural split stage pairing live evidence (recording/screenshot/quote) with synchronized motion graphics.
   * Supports continuous `progress` (0 = full evidence solo -> 1 = full split) so a single stage can smoothly
   * morph from solo window into side-by-side/top-bottom split with zero hard cut!
   */
  function applySplitLayout(containerEl, explainEl, evidenceEl, { axis = "horizontal", ratio = 0.44, gap = 24, pad = 48, progress = 1 } = {}) {
    if (!containerEl || !explainEl || !evidenceEl) return;
    const p = OilKit.ease?.crispStop ? OilKit.ease.crispStop(clamp(progress, 0, 1)) : clamp(progress, 0, 1);
    const isVert = axis === "vertical";
    const effRatio = Math.max(0, Math.min(0.85, ratio)) * p;
    const effGap = gap * p;
    containerEl.style.display = "flex";
    containerEl.style.flexDirection = isVert ? "column" : "row";
    containerEl.style.gap = `${effGap.toFixed(1)}px`;
    containerEl.style.padding = `${pad}px`;
    containerEl.style.boxSizing = "border-box";
    explainEl.style.flex = `${effRatio.toFixed(4)} 1 0`;
    evidenceEl.style.flex = `${(1 - effRatio).toFixed(4)} 1 0`;
    explainEl.style.minWidth = "0";
    explainEl.style.minHeight = "0";
    evidenceEl.style.minWidth = "0";
    evidenceEl.style.minHeight = "0";
    explainEl.style.overflow = p < 0.99 ? "hidden" : "";
    explainEl.style.opacity = clamp((p - 0.12) / 0.65).toFixed(3);
  }

  function describeAsset(asset){
    const width=asset.videoWidth||asset.naturalWidth||asset.width;
    const height=asset.videoHeight||asset.naturalHeight||asset.height;
    if(![width,height].every(v=>Number.isFinite(v)&&v>0))throw Error("Asset dimensions unavailable");
    return {width,height,colorSpace:asset.colorSpace??"unknown",alphaMode:asset.alphaMode??"unknown",
      time:asset.currentTime??asset.time??null,focal:asset.focal??{x:.5,y:.5},license:asset.license??null,
      contour:asset.contour??null,depthMode:asset.depthMap?"map":"none"};
  }
  function fitFocal(asset,boxW,boxH,{focal,mode="cover",zoom=1,safeRect=null}={}){
    const {width,height,depthMode,focal:defaultFocal}=describeAsset(asset);
    focal??=defaultFocal;
    const r=safeRect??{...focal,width:0,height:0};
    const w=r.width??r.w,h=r.height??r.h;
    if(![boxW,boxH,zoom].every(v=>Number.isFinite(v)&&v>0)||!["contain","cover"].includes(mode)||
       ![focal.x,focal.y,r.x,r.y,w,h,r.x+w,r.y+h].every(v=>Number.isFinite(v)&&v>=0&&v<=1+1e-10))
      throw Error("Invalid normalized focal geometry");
    const base=(mode==="cover"?Math.max:Math.min)(boxW/width,boxH/height);
    const scale=base*zoom,drawW=width*scale,drawH=height*scale;
    function offset(size,box,f,a,b){
      const low=Math.max(Math.min(box-size,0),-Math.min(a,f)*size);
      const high=Math.min(Math.max(box-size,0),box-Math.max(b,f)*size);
      return low<=high?clamp(box/2-f*size,low,high):clamp(box/2-f*size,Math.min(box-size,0),Math.max(box-size,0));
    }
    const drawX=offset(drawW,boxW,focal.x,r.x,r.x+w),drawY=offset(drawH,boxH,focal.y,r.y,r.y+h);
    const croppedOutSafe=drawX+r.x*drawW < -1e-7 || drawY+r.y*drawH < -1e-7 ||
      drawX+(r.x+w)*drawW>boxW+1e-7 || drawY+(r.y+h)*drawH>boxH+1e-7;
    return {scale,drawX,drawY,drawW,drawH,visibleFocalPct:{x:100*(drawX+focal.x*drawW)/boxW,y:100*(drawY+focal.y*drawH)/boxH},croppedOutSafe,depthMode};
  }
  OilKit.media = { fitFocal, describeAsset, mediaTimeAt, continueSegments, syncVideo, applyROI, applySpotlight, applyFrost, applyBackdrop, applyBrushHighlight, applySplitLayout };
  OilKit.voice = { createCueClock };
})(window);

;
// ---- sketch.js ----
// Seeded SVG pen strokes. Geometry is independent of render order and wall time.
(function(root){
  function mulberry32(seed){
    let a=seed|0;
    return ()=>{
      let t=a=(a+0x6D2B79F5)|0;
      t=Math.imul(t^t>>>15,t|1);
      t^=t+Math.imul(t^t>>>7,t|61);
      return ((t^t>>>14)>>>0)/4294967296;
    };
  }
  const xy=(x,y)=>Number(x.toFixed(3))+" "+Number(y.toFixed(3));
  function strokes(seed,roughness,passes,draw){
    const next=mulberry32(seed);
    const jitter=()=>roughness*(next()*2-1);
    return Array.from({length:passes},()=>draw(jitter)).join(" ");
  }
  function roughLine(x,y,X,Y,{seed=1,roughness=1.4,bowing=1.2,passes=2}={}){
    const dx=X-x,dy=Y-y,len=Math.hypot(dx,dy)||1;
    return strokes(seed,roughness,passes,j=>{
      const bow=bowing+j();
      return "M"+xy(x+j(),y+j())+" Q"+xy(x+dx/2-dy*bow/len+j(),y+dy/2+dx*bow/len+j())+" "+xy(X+j(),Y+j());
    });
  }
  function roughRect(x,y,w,h,{seed=1,roughness=1.3,radius=0,passes=2}={}){
    const r=Math.max(0,Math.min(radius,w/2,h/2)),X=x+w,Y=y+h;
    return strokes(seed,roughness,passes,j=>{
      const p=(a,b)=>xy(a+j(),b+j());
      return "M"+p(x+r,y)+" Q"+p(x+w/2,y)+" "+p(X-r,y)+" Q"+p(X,y)+" "+p(X,y+r)
        +" Q"+p(X,y+h/2)+" "+p(X,Y-r)+" Q"+p(X,Y)+" "+p(X-r,Y)
        +" Q"+p(x+w/2,Y)+" "+p(x+r,Y)+" Q"+p(x,Y)+" "+p(x,Y-r)
        +" Q"+p(x,y+h/2)+" "+p(x,y+r)+" Q"+p(x,y)+" "+p(x+r,y)+" Z";
    });
  }
  function roughEllipse(cx,cy,rx,ry,{seed=1,roughness=1.3,gapDeg=18,passes=1}={}){
    const gap=gapDeg*Math.PI/180,step=(Math.PI*2-gap)/12;
    return strokes(seed,roughness,passes,j=>{
      const p=(i,k=1)=>xy(cx+k*rx*Math.cos(gap/2+i*step)+j(),cy+k*ry*Math.sin(gap/2+i*step)+j());
      let d="M"+p(0);
      for(let i=1;i<=12;i++)d+=" Q"+p(i-.5,1/Math.cos(step/2))+" "+p(i);
      return gap?d:d+"Z";
    });
  }
  function roughArrow(pts,{seed=1,roughness=1.2,headSize=14}={}){
    const points=pts.map(p=>Array.isArray(p)?p:[p.x,p.y]);
    const [x,y]=points.at(-1),[a,b]=points.at(-2),theta=Math.atan2(y-b,x-a);
    const parts=points.slice(1).map((p,i)=>roughLine(...points[i],...p,{seed:seed+i,roughness}));
    for(const delta of [-.52,.52])parts.push(roughLine(x,y,x-headSize*Math.cos(theta+delta),
      y-headSize*Math.sin(theta+delta),{seed:seed+parts.length,roughness}));
    return parts.join(" ");
  }
  function roughHachure(x,y,w,h,{seed=1,angleDeg=-41,gap=8,roughness=1}={}){
    if(!(gap>0))throw Error("Expected positive hatch spacing");
    const rad=angleDeg*Math.PI/180,c=Math.cos(rad),s=Math.sin(rad);
    const extent=(Math.abs(w*s)+Math.abs(h*c))/2,parts=[];
    // Intersect parallel lines with both slabs of the box, including axial angles.
    for(let i=-Math.floor(extent/gap);i<=Math.floor(extent/gap);i++){
      const X=x+w/2-i*gap*s,Y=y+h/2+i*gap*c;
      let lo=-Infinity,hi=Infinity;
      for(const [a,b,v] of [[x-X,x+w-X,c],[y-Y,y+h-Y,s]]){
        if(Math.abs(v)<1e-10)continue;
        lo=Math.max(lo,Math.min(a/v,b/v));hi=Math.min(hi,Math.max(a/v,b/v));
      }
      if(hi>lo)parts.push(roughLine(X+c*lo,Y+s*lo,X+c*hi,Y+s*hi,{seed:seed+parts.length,roughness,passes:1,bowing:0}));
    }
    return parts.join(" ");
  }
  const shapes={roughLine,roughRect,roughEllipse,roughArrow,roughHachure};
  function mountRough(svgHost,pathsOrSpec,{stroke="currentColor",strokeWidth=2,progress=1}={}){
    const create=tag=>document.createElementNS("http://www.w3.org/2000/svg",tag);
    const el=create("g");svgHost.append(el);
    el.setAttribute("fill","none");el.setAttribute("stroke",stroke);el.setAttribute("stroke-width",strokeWidth);
    el.setAttribute("stroke-linecap","round");el.setAttribute("stroke-linejoin","round");
    // SVG restarts its dash pattern at every moveto. Split absolute strokes
    // so each pass and hatch starts only once the preceding line is complete.
    const paths=[].concat(pathsOrSpec).flatMap(spec=>{
      const d=typeof spec==="string"?spec:spec.d??shapes[spec.type](...spec.args,spec.opts??spec);
      return d.trim().split(/(?=M)/).filter(Boolean).map(segment=>{
        const path=create("path");
        path.setAttribute("d",segment);el.append(path);return path;
      });
    });
    const lengths=paths.map(p=>p.getTotalLength()),total=lengths.reduce((a,b)=>a+b,0);
    function setProgress(u){
      let remaining=total*Math.max(0,Math.min(1,u));
      paths.forEach((p,i)=>{
        const n=lengths[i],drawn=Math.min(n,Math.max(0,remaining));
        p.style.visibility=drawn>0?"visible":"hidden";
        p.style.strokeDasharray=n+" "+n;
        p.style.strokeDashoffset=n-drawn;
        remaining-=n;
      });
    }
    setProgress(progress);
    return {el,paths,setProgress};
  }
  (root.OilKit||={}).sketch=Object.freeze({mulberry32,...shapes,mountRough});
})(window);

;
// ---- authoring.js ----
// OilKit live authoring tools. All geometry is local to the supplied world layer.
// Render calls are absolute seeks, including after a tool has already faded out.
(function(root){
  "use strict";
  const kit=(root.OilKit||={}),blue="#2563EB";
  const clamp=u=>Math.max(0,Math.min(1,u));
  const smooth=u=>u*u*(3-2*u);
  const px=x=>x+"px";
  const resolve=el=>typeof el==="string"?document.querySelector(el):el;
  const finished=(t,start,dur)=>t>=start+dur-1e-9;
  function phase(t,start,dur,ease="smooth"){
    if(t<start)return 0;
    if(dur<=0||finished(t,start,dur))return 1;
    const fn=typeof ease==="function"?ease:ease==="linear"?u=>u:ease==="smooth"?smooth:kit.ease?.[ease];
    if(typeof fn!=="function")throw Error("Unknown authoring ease: "+ease);
    return clamp(fn((t-start)/dur));
  }
  const until=(t,at,dur=.16)=>at==null?1:1-phase(t,at,dur);
  function html(host,part,styles){
    const el=document.createElement("div");
    el.dataset.oilAuthoring=part;
    Object.assign(el.style,{position:"absolute",boxSizing:"border-box",pointerEvents:"none"},styles);
    resolve(host).append(el);
    return el;
  }
  function svg(host,kind,attrs){
    const el=document.createElementNS("http://www.w3.org/2000/svg",kind);
    for(const [key,value] of Object.entries(attrs))el.setAttribute(key,value);
    resolve(host).append(el);
    return el;
  }
  function rect(el,x,y,w,h){
    Object.assign(el.style,{left:px(Math.min(x,x+w)),top:px(Math.min(y,y+h)),width:px(Math.abs(w)),height:px(Math.abs(h))});
  }
  const badgeStyle={font:"700 11px/15px ui-monospace,monospace",whiteSpace:"nowrap",color:"#fff",borderRadius:"4px"};
  function frame(host,part,accent,label){
    // Composite the thin outline separately from the fading content. Under
    // fractional camera scale, partial repaints can otherwise round its edge differently.
    const el=html(host,part,{opacity:"0",overflow:"visible",willChange:"opacity"});
    // The border belongs to a child so even a subpixel box has exact corner coordinates.
    html(el,"outline",{inset:"0",border:"1.5px solid "+accent,borderRadius:"2px"});
    const handles=Array.from({length:4},(_,i)=>html(el,"handle",{
      width:"8px",height:"8px",background:"#fff",border:"1.5px solid "+accent,borderRadius:"1.5px",
      left:i%2?"100%":"0",top:i>1?"100%":"0",transform:"translate(-50%,-50%)"
    }));
    if(label)html(el,"label",{left:"0",bottom:"calc(100% + 7px)",font:"600 11px/15px system-ui",color:accent,whiteSpace:"nowrap"}).textContent=label;
    return {el,handles};
  }

  function createBoxDraw(host,{x,y,width,height,label="",accent=blue,showDim=true,contentEl=null,radius=18}){
    const {el,handles}=frame(host,"box",accent,label),content=resolve(contentEl);
    const dim=showDim?html(el,"dimensions",{...badgeStyle,background:accent,padding:"2px 7px",
      top:"calc(100% + 8px)",left:"50%",transform:"translateX(-50%)"}):null;
    function render(t,{start=0,drawDur,holdSelUntil,ease="handPull"}={}){
      const clock=kit.handClock(start,Math.hypot(width,height),drawDur);
      drawDur=clock.dur;
      const progress=phase(t,start,drawDur,ease),w=width*progress,h=height*progress;
      rect(el,x,y,w,h);
      el.style.opacity=String(phase(t,start,Math.min(.06,drawDur))*until(t,holdSelUntil));
      if(dim)dim.textContent=Math.round(Math.abs(w))+" × "+Math.round(Math.abs(h));
      if(content){
        const v=100*(1-progress),top=height<0?v:0,right=width<0?0:v;
        content.style.clipPath=finished(t,start,drawDur)?"none":"inset("+top+"% "+right+"% "+(v-top)+"% "+(v-right)+"% round "+px(radius)+")";
        content.style.opacity=String(smooth(clamp(progress/.22)));
      }
      return {cursorWorld:[x+w,y+h],cursorMode:t>=start&&!finished(t,start,drawDur)?"crosshair":"arrow",progress,width:w,height:h,clock};
    }
    if(content){
      Object.assign(content.style,{opacity:"0",position:"absolute",boxSizing:"border-box",margin:"0"});
      rect(content,x,y,width,height);
    }
    return {el,handles,dim,render};
  }

  const segmenter=typeof Intl.Segmenter==="function"?new Intl.Segmenter(undefined,{granularity:"grapheme"}):null;
  const typing=new WeakMap();
  function renderLiveTyping(textEl,fullText,t,{start=0,dur=1,caretUntil=start+dur+.4,caretColor=blue}={}){
    const el=resolve(textEl),value=String(fullText);
    let row=typing.get(el);
    if(!row||row.value!==value){
      const caret=document.createElement("span"),text=document.createTextNode("");
      caret.dataset.oilAuthoring="caret";
      caret.setAttribute("aria-hidden","true");
      Object.assign(caret.style,{display:"inline-block",width:"2px",height:"1.05em",verticalAlign:"-.13em",marginLeft:"2px",marginRight:"-4px"});
      const clusters=segmenter?Array.from(segmenter.segment(value),s=>s.segment):Array.from(value);
      row={caret,text,clusters,value};
      typing.set(el,row);
    }
    const {caret,text,clusters}=row;
    if(text.parentNode!==el||caret.parentNode!==el)el.replaceChildren(text,caret);
    const progress=phase(t,start,dur,"linear"),count=Math.min(clusters.length,Math.floor(progress*clusters.length+1e-9));
    text.data=clusters.slice(0,count).join("");
    const caretVisible=t>=start&&t<caretUntil&&Math.floor((t-start)*6+1e-9)%2===0;
    caret.style.backgroundColor=caretColor;
    caret.style.opacity=caretVisible?"1":"0";
    return {count,progress,caretVisible,caret};
  }

  function createPullConnector(svgHost,{from,to,color=blue,strokeWidth=2.6,archPx=-22,showPorts=true,portHost=null,packetEl=null,packetAt=1}){
    const el=svg(svgHost,"g",{"data-oil-authoring":"connector","pointer-events":"none"});
    const path=svg(el,"path",{fill:"none",stroke:color,"stroke-width":strokeWidth,"stroke-linecap":"round"});
    // A separate arrowhead avoids document-wide marker IDs and supports multiple connectors.
    const arrow=svg(el,"path",{fill:color,d:"M0 0 L-14 -5.5 L-11 0 L-14 5.5 Z",opacity:0});
    const host=resolve(portHost)??el;
    function port([x,y]){
      if(host.namespaceURI===el.namespaceURI){
        const g=svg(host,"g",{"data-oil-authoring":"port","pointer-events":"none",transform:"translate("+x+" "+y+")"});
        svg(g,"circle",{r:9,fill:color,"fill-opacity":.18});
        svg(g,"circle",{r:5,stroke:color,"stroke-width":2,fill:"#fff"});
        g.style.opacity="0";return g;
      }
      return html(host,"port",{left:px(x),top:px(y),width:"12px",height:"12px",borderRadius:"50%",
        transform:"translate(-50%,-50%)",background:"#fff",border:"2px solid "+color,opacity:"0",
        boxShadow:"0 0 0 3px color-mix(in srgb, "+color+" 18%, transparent)"});
    }
    const ports=showPorts?[port(from),port(to)]:[];
    const packet=resolve(packetEl);
    if(packet)packet.style.opacity="0";
    path.style.opacity="0";
    function render(t,{portIn=0,pullStart=0,pullDur=.72,portOut=null,ease="studioWhip"}={}){
      const progress=phase(t,pullStart,pullDur,ease),snapped=progress>.92;
      const [x,y]=from,dx=to[0]-x,dy=to[1]-y,horizontal=Math.abs(dx)>=Math.abs(dy);
      const bend=progress===1?0:archPx*Math.sin(Math.PI*progress);
      const tipX=progress===1?to[0]:x+dx*progress+(horizontal?0:bend);
      const tipY=progress===1?to[1]:y+dy*progress+(horizontal?bend:0);
      const ax=horizontal?(tipX-x)*.45:0,ay=horizontal?0:(tipY-y)*.45;
      path.setAttribute("d","M "+x+" "+y+" C "+[x+ax,y+ay,tipX-ax,tipY-ay,tipX,tipY].join(" "));
      path.style.opacity=progress>0?"1":"0";
      const reveal=smooth(clamp((progress-.92)/.08));
      arrow.setAttribute("transform","translate("+tipX+" "+tipY+") rotate("+Math.atan2(ay,ax)*180/Math.PI+")");
      arrow.setAttribute("opacity",reveal);
      if(showPorts){
        const op=phase(t,portIn,.14)*until(t,portOut);
        ports[0].style.opacity=String(op);
        ports[1].style.opacity=String(op*reveal);
      }
      const cursorMode=t<portIn||snapped?"arrow":t<pullStart?"hand-open":"hand-grab";
      const headWorld=[tipX,tipY];
      if(packet){
        const fraction=clamp(typeof packetAt==="function"?packetAt(progress):packetAt);
        const p=path.getPointAtLength(path.getTotalLength()*fraction);
        if(packet.namespaceURI===el.namespaceURI)packet.setAttribute("transform","translate("+p.x+" "+p.y+")");
        else Object.assign(packet.style,{position:"absolute",left:px(p.x),top:px(p.y),transform:"translate(-50%,-50%)"});
        packet.style.opacity=String(smooth(clamp(progress/.08)));
      }
      return {headWorld,cursorWorld:headWorld,cursorMode,snapped,progress,arrived:progress===1};
    }
    return {el,path,arrow,ports,render};
  }

  function createMarqueeSelect(host,{x,y,width,height,accent=blue,groupLabel=""}){
    const el=html(host,"marquee",{opacity:"0",border:"1.5px solid "+accent,borderRadius:"2px",
      background:accent===blue?"rgba(37,99,235,0.08)":"color-mix(in srgb, "+accent+" 8%, transparent)"});
    const {el:group,handles}=frame(host,"group",accent,groupLabel);
    function render(t,{start=0,dur,fadeAt,groupRect=null,groupFadeAt=null,ease="handPull"}={}){
      const clock=kit.handClock(start,Math.hypot(width,height),dur);
      dur=clock.dur;fadeAt??=clock.end;
      const progress=phase(t,start,dur,ease),w=width*progress,h=height*progress;
      rect(el,x,y,w,h);
      el.style.opacity=String(phase(t,start,Math.min(.05,dur))*until(t,fadeAt,.12));
      const r=groupRect??{x,y,width,height};
      rect(group,r.x??r.left,r.y??r.top,r.width??r.w,r.height??r.h);
      group.style.opacity=String(phase(t,start+dur,.12)*until(t,groupFadeAt));
      return {cursorWorld:[x+w,y+h],cursorMode:t>=start&&!finished(t,start,dur)?"crosshair":"arrow",progress,clock};
    }
    return {el,group,handles,render};
  }

  function createSmartGuides(host,{color="#F43F5E"}={}){
    const el=html(host,"guides",{inset:"0",overflow:"visible"});
    const rules=[],labels=[];
    function line(i,axis,pos,from,to){
      const rule=rules[i]??=html(el,"guide",{background:color});
      if(axis==="h")rect(rule,from,pos-.75,to-from,1.5);
      else if(axis==="v")rect(rule,pos-.75,from,1.5,to-from);
      else throw Error("Expected guide axis h or v");
    }
    function render(t,{lines=[],gaps=[],opacity=1}={}){
      el.style.opacity=String(clamp(opacity));
      lines.forEach(({axis,pos,from,to},i)=>line(i,axis,pos,from,to));
      gaps.forEach(({axis,x,y,length,label},i)=>{
        const h=axis==="h",a=h?x:y;
        line(lines.length+i,axis,h?y:x,a,a+length);
        const pill=labels[i]??=html(el,"gap",{...badgeStyle,background:color,padding:"1px 5px",
          fontSize:"10px",borderRadius:"5px",zIndex:"1",transform:"translate(-50%,-50%)"});
        pill.style.left=px(h?x+length/2:x+18);
        pill.style.top=px(h?y-18:y+length/2);
        pill.textContent=label??Math.round(Math.abs(length));
      });
      while(rules.length>lines.length+gaps.length)rules.pop().remove();
      while(labels.length>gaps.length)labels.pop().remove();
    }
    return {el,rules,labels,render};
  }
  function createRequestResponseWires(host,{from,to,request={},response={},delay=0,start=0,requestDur=.72,responseDur=.72}){
    const outbound=createPullConnector(host,{from,to,...request});
    const inbound=createPullConnector(host,{from:to,to:from,...response});
    const back=start+requestDur+Math.max(0,delay);
    return {outbound,inbound,render(t){
      const a=outbound.render(t,{portIn:start,pullStart:start,pullDur:requestDur});
      const b=inbound.render(t,{portIn:back,pullStart:back,pullDur:responseDur});
      return {request:a,response:b};
    }};
  }
  // Range and SVG CTM already include the current camera pose. Invert only
  // the receiving layer's CSS scale, scroll and border, once per projection.
  const layerSpace=host=>kit.contact.layerSpace(host);
  function toolPoint(anchor,x,y,host,camera,cursor){
    if(camera?.projectEl){
      const r=anchor.getBoundingClientRect();
      if(r.width&&r.height)return camera.projectEl(anchor,(x-r.left)/r.width,(y-r.top)/r.height);
    }
    const a=layerSpace(cursor?.el?.offsetParent??host);
    return {x:(x-a.x)/a.sx,y:(y-a.y)/a.sy};
  }
  function drive(cursor,active,mode,point,extra){
    if(cursor&&active)cursor.render({...point,mode,clickable:false,hoverClickable:false,...extra});
  }
  function driveTool(owner,cursor,mode,point,t,start,dur,switchDur,fromMode,penColor){
    if(!cursor)return;
    const active=t>=start&&t<=start+dur;
    if(cursor.renderTool){
      // Reverse the same blend at release. Short gestures still reach full opacity.
      const span=Math.min(switchDur,dur/2);
      const u=span>0?clamp(Math.min(t-start,start+dur-t)/span):1;
      cursor.renderTool(owner,active?{...point,mode,fromMode,u}:null);
    }else drive(cursor,active,mode,point,penColor?{penColor}:undefined);
    if(active&&penColor)cursor.setPenColor?.(penColor,{temporary:true});
  }
  const sweepColors={select:"rgba(37, 99, 235, 0.22)",highlight:"rgba(250, 224, 132, 0.45)",underline:blue,strike:"#DC2626"};
  function createTextSweep(textEl,{kind="select",color=sweepColors[kind],heightRatio=kind==="highlight" ? .72 : 1,
    thickness=kind==="strike"?2.4:2.6,replaceText,replaceAt=1,host,camera,switchDur=.10,fromMode}={}){
    if(!Object.hasOwn(sweepColors,kind))throw Error("Invalid text sweep kind");
    const text=resolve(textEl),parent=resolve(host)??text.offsetParent??text.parentElement;
    const lines=[];
    // Ink multiplies on paper and glows on a dark surface, so the words stay readable.
    const {backdropColor,luma}=kit.contact,blend=kind!=="highlight"?"normal":luma(backdropColor(text))<110?"screen":"multiply";
    function line(i){
      return lines[i]??=html(parent,kind,{left:0,top:0,background:color,borderRadius:kind==="highlight"?"999px":"0",
        mixBlendMode:blend,
        visibility:"hidden"});
    }
    const el=line(0);
    const range=document.createRange(),original=[...text.childNodes],opacity=text.style.opacity,hadStyle=text.hasAttribute("style");
    const replacement=kind==="strike"&&replaceText!=null?document.createTextNode(replaceText):null;
    function rows(){
      const out=kit.contact.textRows(range),{left,right,top,bottom}=range.getBoundingClientRect();
      return out.length?out:[{left,right,top,bottom}];
    }
    function render(t,{start=0,dur,holdUntil=Infinity,ease="handPull",cursor,switchDur:span=switchDur,fromMode:base=fromMode}={}){
      if(replacement&&text.firstChild===replacement)text.replaceChildren(...original);
      range.selectNodeContents(text);
      const marks=rows(),a=layerSpace(el.offsetParent),total=marks.reduce((sum,r)=>sum+r.right-r.left,0);
      const px0=total/a.sx,hop=marks.length>1?.17:0;
      // Longer text takes longer at a steady hand speed. Between lines the tool lifts and returns.
      dur??=Math.min(1.6,.3+px0/2200)+hop*(marks.length-1);
      const lift=marks.length>1?Math.min(hop,.4*dur/(marks.length-1)):0,draw=dur-lift*(marks.length-1);
      let at=start,done=0,tip=null;
      for(let i=0;i<Math.max(marks.length,lines.length);i++){
        const mark=marks[i],node=line(i);
        if(!mark){node.style.visibility="hidden";continue}
        const width=mark.right-mark.left,span=draw*(marks.length>1?(width+.35*total)/(total*(1+.35*marks.length)):1);
        const u=phase(t,at,span,ease),mid=(mark.top+mark.bottom)/2,next=marks[i+1];
        done+=width*u;
        if(!i||t>=at)tip={x:mark.left+width*u,y:mid};
        if(next&&t>at+span&&t<at+span+lift){
          const v=smooth(clamp((t-at-span)/lift));
          tip={x:mark.right+(next.left-mark.right)*v,y:mid+((next.top+next.bottom)/2-mid)*v};
        }
        at+=span+lift;
        const thin=kind==="underline"||kind==="strike",height=thin?thickness:(mark.bottom-mark.top)/a.sy*heightRatio;
        const y=kind==="underline"?mark.bottom:mid;
        Object.assign(node.style,{transform:"translate3d("+px((mark.left-a.x)/a.sx)+","+px((y-a.y)/a.sy-height/2)+",0)",
          width:px(width*u/a.sx),height:px(height),
          boxShadow:kind==="select"&&(u<1||!next)?"inset -1px 0 #2563EB":"none"});
        node.dataset.drawn=u>0?"1":"";
      }
      const over=finished(t,start,dur),progress=over?1:total?done/total:phase(t,start,dur,ease);
      const point=toolPoint(text,tip.x,tip.y,parent,camera,cursor);
      const replaced=replacement&&t>=start&&progress>=replaceAt;
      for(const [i,node] of lines.entries())if(marks[i])node.style.visibility=node.dataset.drawn&&t<=holdUntil&&!replaced?"visible":"hidden";
      if(replacement){
        if(replaced)text.replaceChildren(replacement);
        // Fade through the switch in absolute time, even for replaceAt=1.
        const dist=replaceAt===1?Math.abs(t-start-dur):
          Math.abs(progress-replaceAt)*dur+Math.max(0,t-start-dur);
        text.style.opacity=t>=start&&dist<.09?String(Number(opacity||1)*(.35+.65*smooth(dist/.09))):opacity;
        if(!hadStyle&&text.getAttribute("style")==="")text.removeAttribute("style");
      }
      const active=t>=start&&t<=start+dur;
      driveTool(render,cursor,"text",point,t,start,dur,span,base);
      return {active,progress,...point,cursorMode:"text",finished:over,clock:kit.handClock(start,px0,dur)};
    }
    return {el,lines,render};
  }

  function traceInk(el,override){
    let color=override??(getComputedStyle(el).stroke||el.getAttribute("stroke"));
    color=color?.trim();
    if(!color||/^(none|transparent|#[\da-f]{3}0|#[\da-f]{6}00)$/i.test(color)||/^url\(/i.test(color))return;
    if(/^(rgba\(.*,|rgba?\(.*\/)\s*0(?:\.0+)?%?\)$/i.test(color))return;
    return color;
  }
  function createPenTrace(svgPathEl,{host,camera,keepVisibleAfter=true,penColor,switchDur=.11,fromMode}={}){
    const el=resolve(svgPathEl),svgRoot=el.ownerSVGElement;
    el.style.visibility="hidden";
    let paceKey,pace;
    function drawn(u,length){
      const key=el.getAttribute("d")+"|"+length;
      if(key!==paceKey){paceKey=key;pace=kit.contact.pathPace(el)}
      return pace(u);
    }
    function render(t,{start=0,dur,ease="handPull",cursor,penColor:overrideColor,switchDur:span=switchDur,fromMode:base=fromMode}={}){
      const length=el.getTotalLength(),m=el.getCTM?.(),size=length*(m?Math.sqrt(Math.abs(m.a*m.d-m.b*m.c))||1:1);
      dur??=Math.min(1.3,.3+size/2600);
      const u=phase(t,start,dur,ease),progress=ease==="handPull"&&u>0&&length?drawn(u,length):u,active=t>=start&&t<=start+dur;
      const tip=el.getPointAtLength(length*progress).matrixTransform(el.getScreenCTM());
      const point=toolPoint(svgRoot,tip.x,tip.y,resolve(host)??svgRoot.parentElement,camera,cursor);
      const dash=el.pathLength?.baseVal.value||length;
      Object.assign(el.style,{strokeDasharray:dash+" "+dash,strokeDashoffset:String(dash*(1-progress)),
        visibility:progress>0&&(active||keepVisibleAfter)?"visible":"hidden"});
      const color=active&&cursor?traceInk(el,overrideColor||penColor):undefined;
      driveTool(render,cursor,"pen",point,t,start,dur,span,base,color);
      return {active,progress,...point,cursorMode:"pen",finished:finished(t,start,dur),clock:kit.handClock(start,size,dur)};
    }
    return {el,render};
  }

  // from is where the note is taken from: a visible stack or tool (element), a point
  // such as a tool anchor, or a spot off stage, where the hand carries the edge into frame.
  // to is the pin position in the containing block, not the card center.
  function createCursorStamp(element,{from,to,pinOffset=[0,-.45],maxSwingDeg=6,settleSec=.18,
    arcBias=-.05,finalAngleDeg=0,camera}={}){
    const el=resolve(element),{pointerEvents,boxShadow,opacity}=el.style;
    const source=typeof from==="string"||from instanceof Element?resolve(from):null;
    const dx=(.5+pinOffset[0])*100,dy=(.5+pinOffset[1])*100,pin=dx+"% "+dy+"%";
    Object.assign(el.style,{position:"absolute",left:0,top:0,margin:0,transformOrigin:pin,opacity:0,pointerEvents:"none"});
    // A sheet leaves a stack at the size it had there. From a bare point it unfolds at the fingertip.
    function origin(){
      const a=layerSpace(el.offsetParent),w=el.offsetWidth,h=el.offsetHeight;
      if(source){
        const r=source.getBoundingClientRect(),size=Math.min(1,Math.max(r.width/a.sx/w,.12));
        return {at:[(r.left+r.width/2-a.x)/a.sx+pinOffset[0]*w*size,(r.top+r.height/2-a.y)/a.sy+pinOffset[1]*h*size],size};
      }
      const at=[from.x??from[0],from.y??from[1]],view=(el.offsetParent??document.body).getBoundingClientRect();
      const x=a.x+at[0]*a.sx,y=a.y+at[1]*a.sy;
      const inside=x>=Math.max(0,view.left)&&y>=Math.max(0,view.top)&&x<=Math.min(innerWidth,view.right)&&y<=Math.min(innerHeight,view.bottom);
      return {at,size:inside ? .3 : 1};
    }
    function render(t,{start=0,dur=.55,cursor}={}){
      const {at,size}=origin();
      const s=kit.mechanics.sampleSuspendedDrag(t,{from:at,to,start,dur,pinOffset,maxSwingDeg,settleSec,arcBias});
      const active=t>=start&&t<=start+dur+settleSec,placed=t>=start+dur,lift=s.lift;
      const angle=finalAngleDeg+s.tiltDeg,grown=size+(1-size)*smooth(clamp((t-start)/Math.min(.2,dur*.4)));
      Object.assign(el.style,{opacity:t<start?"0":source?String((opacity||1)*(.2+.8*smooth(clamp((t-start)/.08)))):opacity||"1",pointerEvents:t<start?"none":pointerEvents,
        transform:"translate3d("+px(s.x)+","+px(s.y)+",0) translate3d("+(-dx)+"%,"+(-dy)+"%,0) rotate("+angle+"deg)"+(grown<1?" scale("+grown+")":""),
        boxShadow});
      if(lift>0&&!kit.contact.isFlat(el))kit.contact.liftShadow(el,boxShadow,lift);
      const parent=el.offsetParent,a=layerSpace(parent);
      const point=toolPoint(el,a.x+s.x*a.sx,a.y+s.y*a.sy,parent,camera,cursor);
      const offstage=active&&!placed&&size===1&&!source;
      kit.contact.flag(el,"clipOk",offstage);
      if(cursor?.el&&(active||cursor.el.dataset.oilOffstage))kit.contact.flag(cursor.el,"oilOffstage",offstage);
      drive(cursor,active,s.handMode,point);
      return {active,placed,...point,cursorMode:s.handMode,lift,angle};
    }
    return {el,render};
  }
  kit.authoring=Object.freeze({createTextSweep,createPenTrace,createCursorStamp,createBoxDraw,renderLiveTyping,createPullConnector,createRequestResponseWires,createMarqueeSelect,createSmartGuides});
})(window);

;
// ---- titles.js ----
// Titles. The resting frame is always the author's own DOM: while something moves, the
// text is drawn from copies placed on its measured glyph boxes, then handed back.
(function(root){
  "use strict";
  const kit=root.OilKit,{contact,ease}=kit,{smooth,layerSpace}=contact;
  const clamp=u=>Math.max(0,Math.min(1,u));
  const rise=ease.bezier(.18,.8,.2,1),leave=ease.bezier(.5,0,.85,.4);
  const words=typeof Intl.Segmenter==="function"?new Intl.Segmenter(undefined,{granularity:"word"}):null;
  const letters=typeof Intl.Segmenter==="function"?new Intl.Segmenter(undefined,{granularity:"grapheme"}):null;
  const wide=/[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}]/u;
  const closing=/^[\p{Pe}\p{Pf}\p{Po}…—·%℃°]+$/u,opening=/[\p{Ps}\p{Pi}“‘]$/u;

  // CJK moves by character, other scripts by whole word, so kerning and joins survive.
  // Punctuation stays with the word it belongs to.
  function split(text){
    const out=[];
    let at=0;
    const push=(value,joinPrev)=>{
      const prev=out.at(-1);
      if(prev&&prev.end===at&&(joinPrev||opening.test(prev.value))){prev.value+=value;prev.end+=value.length}
      else if(value.trim())out.push({value,start:at,end:at+value.length});
      at+=value.length;
    };
    for(const {segment} of words?words.segment(text):Array.from(text,segment=>({segment})))
      if(wide.test(segment))for(const c of letters?letters.segment(segment):Array.from(segment,segment=>({segment})))push(c.segment,false);
      else push(segment,closing.test(segment)&&!!segment.trim());
    return out;
  }

  const inked=["font-family","font-size","font-weight","font-style","font-stretch","letter-spacing","font-feature-settings",
    "font-variant","color","text-shadow","-webkit-text-stroke","text-transform"];
  function measure(el){
    const space=layerSpace(el),units=[],range=document.createRange();
    const walk=document.createTreeWalker(el,NodeFilter.SHOW_TEXT,{acceptNode:n=>
      n.parentElement.closest("[data-oil-title-layer],script,style")?2:1});
    for(let node=walk.nextNode();node;node=walk.nextNode()){
      const cs=getComputedStyle(node.parentElement),css=inked.map(p=>p+":"+cs.getPropertyValue(p)).join(";");
      for(const u of split(node.data)){
      range.setStart(node,u.start);range.setEnd(node,u.end);
      // A long word may itself wrap. Draw each visual piece.
      const rects=[...range.getClientRects()].filter(r=>r.width>0);
      if(!rects.length)continue;
      const pieces=rects.length===1||new Set(rects.map(r=>Math.round(r.top))).size===1?[[u.value,range.getBoundingClientRect()]]:
        contact.textRows(range).map(r=>{
          let value="";
          for(let i=u.start;i<u.end;i++){
            const g=document.createRange();g.setStart(node,i);g.setEnd(node,i+1);
            const q=g.getBoundingClientRect();
            if((q.top+q.bottom)/2>r.top&&(q.top+q.bottom)/2<r.bottom)value+=node.data[i];
          }
          return [value,{...r,width:r.right-r.left,height:r.bottom-r.top}];
        });
      for(const [value,r] of pieces)units.push({value,css,
        x:(r.left-space.x)/space.sx,y:(r.top-space.y)/space.sy,w:r.width/space.sx,h:r.height/space.sy});
      }
    }
    let line=-1,bottom=-Infinity,index=0;
    for(const u of units){
      if(u.y+u.h/2>bottom){line++;index=0;bottom=u.y+u.h}
      u.line=line;u.index=index++;
    }
    return {units,lines:line+1};
  }

  // mode: "still" (default), "lines" or "rise". swaps: [{at,from,to}] replaces one phrase
  // and slides the untouched words along their own baseline.
  function create(element,{mode="still",swaps=[]}={}){
    const el=contact.resolve(element);
    if(!["still","lines","rise"].includes(mode))throw Error("Invalid title mode");
    if(getComputedStyle(el).position==="static")el.style.position="relative";
    if(getComputedStyle(el).display==="inline")el.style.display="inline-block";
    const html=[...el.childNodes].map(n=>n.cloneNode(true)),changes=[...swaps].sort((a,b)=>a.at-b.at);
    const layer=document.createElement("span");
    Object.assign(layer.dataset,{oilTitleLayer:"1",oilTransition:"1"});
    layer.setAttribute("aria-hidden","true");
    layer.style.cssText="position:absolute;inset:0;pointer-events:none;visibility:visible;display:block";
    let state=-1,cache=new Map(),drawnKey;
    function setState(i){
      if(state===i)return;
      state=i;
      el.replaceChildren(...html.map(n=>n.cloneNode(true)));
      for(const {from,to} of changes.slice(0,i)){
        const walk=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);
        let hit=false;
        for(let n=walk.nextNode();n&&!hit;n=walk.nextNode())if(n.data.includes(from)){n.data=n.data.replace(from,()=>to);hit=true}
        if(!hit)throw Error('Title has no "'+from+'" inside one text node');
      }
    }
    function read(i){
      const cs=getComputedStyle(el),key=[i,el.clientWidth,cs.font,cs.letterSpacing].join("|");
      if(!cache.has(key)){layer.remove();setState(i);cache.set(key,{key,...measure(el)})}
      return cache.get(key);
    }
    // Copies live beside their original parent style: colour and weight are taken per unit.
    function draw(key,units,mask){
      if(drawnKey!==key){
        drawnKey=key;layer.replaceChildren();
        for(const u of units){
          const box=document.createElement("span"),ink=document.createElement("span");
          const pad=.22*u.h;
          box.style.cssText="position:absolute;display:block;white-space:pre;left:"+u.x+"px;top:"+(u.y-pad)+"px;width:"+u.w+"px;height:"+(u.h+2*pad)+"px;"+
            // Clip only above and below: italics and overhangs keep their sides.
            (mask?"clip-path:inset(0 -1em 0 -1em)":"");
          ink.style.cssText=u.css+";position:absolute;display:block;left:0;top:"+pad+"px;white-space:pre;line-height:"+u.h+"px;transform-origin:0 100%";
          ink.textContent=u.value;box.append(ink);layer.append(box);
        }
      }
      if(layer.parentNode!==el)el.append(layer);
      return [...layer.children].map((box,i)=>({...units[i],box,ink:box.firstChild}));
    }
    function rest(){layer.remove();drawnKey=null;el.style.visibility="";}
    const hide=()=>{el.style.visibility="hidden"};
    const swapSec=.42;
    function render(t,{start=0,out=Infinity}={}){
      const info=clock(start,out);
      let step=changes.filter(c=>t>=c.at).length;
      const running=step&&t<changes[step-1].at+swapSec?changes[step-1]:null;
      if(t<info.start||t>=info.gone){read(step);setState(step);rest();el.style.visibility="hidden";return {...info,phase:t<info.start?"before":"gone"}}
      const entering=t<info.end,leaving=t>=out;
      if(running&&!entering&&!leaving){
        const a=read(step-1),b=read(step);
        setState(step);rest();
        // Match equal units from both ends. Only the changed middle is replaced.
        let head=0,tail=0;
        const n=Math.min(a.units.length,b.units.length);
        while(head<n&&a.units[head].value===b.units[head].value)head++;
        while(tail<n-head&&a.units.at(-1-tail).value===b.units.at(-1-tail).value)tail++;
        const old=a.units.slice(head,a.units.length-tail),fresh=b.units.slice(head,b.units.length-tail);
        const kept=[...b.units.slice(0,head).map((u,i)=>[a.units[i],u]),...b.units.slice(b.units.length-tail).map((u,i)=>[a.units[a.units.length-tail+i],u])];
        const drawn=draw("swap"+step+b.key,[...kept.map(p=>p[1]),...old,...fresh],true);
        const time=t-running.at,slide=ease.openUp(time/swapSec);
        drawn.forEach((d,i)=>{
          if(i<kept.length){
            const from=kept[i][0],to=kept[i][1];
            d.box.style.clipPath="none";
            d.box.style.transform="translate("+(from.x-to.x)*(1-slide)+"px,"+(from.y-to.y)*(1-slide)+"px)";
          }else if(i<kept.length+old.length){
            const k=i-kept.length;d.ink.style.transform="translateY("+-124*leave(clamp((time-.012*k)/.15))+"%)";
          }else{
            const k=i-kept.length-old.length;d.ink.style.transform="translateY("+124*(1-rise(clamp((time-.13-.02*k)/.27)))+"%)";
          }
        });
        hide();return {...info,phase:"swap"};
      }
      const now=read(step);
      setState(step);
      if(!entering&&!leaving){rest();return {...info,phase:"rest"}}
      const drawn=draw(mode+step+now.key,now.units,mode!=="still"),perLine=now.units.length?Math.max(...now.units.map(u=>u.index)):0;
      for(const d of drawn){
        if(mode==="still"){
          d.box.style.opacity=String(leaving?1-smooth((t-out)/.14):smooth((t-start)/.16));continue;
        }
        const order=mode==="rise"?d.index*Math.min(.03,.3/Math.max(1,perLine)):0;
        const delay=d.line*(mode==="rise" ? .1 : .085)+order;
        const u=leaving?leave(clamp((t-out-delay*.45)/.2)):rise(clamp((t-start-delay)/(mode==="rise" ? .46 : .5)));
        d.ink.style.transform=leaving?"translateY("+-124*u+"%)":"translateY("+124*(1-u)+"%)";
      }
      hide();
      return {...info,phase:leaving?"out":"in"};
    }
    // Absolute times for cues: first ink, readable, first exit frame, gone.
    function clock(start=0,out=Infinity){
      const {units,lines}=read(0),most=units.length?Math.max(...units.map(u=>u.index)):0;
      const last=mode==="still"?0:(lines-1)*(mode==="rise" ? .1 : .085)+(mode==="rise"?most*Math.min(.03,.3/Math.max(1,most)):0);
      const span=mode==="still" ? .16 : mode==="rise" ? .46 : .5;
      return {start,peak:start+(mode==="still" ? .08 : .09),end:start+last+span,out,gone:out+(mode==="still" ? .14 : last*.45+.2)};
    }
    return {el,render,clock};
  }
  kit.titles=Object.freeze({create,split});
})(typeof window==="undefined"?globalThis:window);

;
// ---- craft-ui.js ----
// Deterministic, seekable DOM primitives. Geometry uses stage CSS pixels.
(function(root){
  "use strict";
  const clamp=x=>Math.max(0,Math.min(1,x)),px=x=>x+"px";
  const papers=["#FBF3D5","#E3EFFB","#F9E6EA","#E4F2EA","#EFEAF8"];
  function node(parent,tag,styles={},text){
    const el=document.createElement(tag);
    Object.assign(el.style,{boxSizing:"border-box",minWidth:"0"},styles);
    if(text!=null)el.textContent=text;
    parent.append(el);return el;
  }
  function vector(parent,tag,attrs){
    const el=document.createElementNS("http://www.w3.org/2000/svg",tag);
    for(const [k,v] of Object.entries(attrs))el.setAttribute(k,v);
    parent.append(el);return el;
  }
  function panel(parent,o,kind,w,h){
    const el=node(parent,"div",{position:"absolute",left:px(o.x??0),top:px(o.y??0),
      width:px(o.width??w),height:px(o.height??h),padding:"16px",overflow:"hidden",
      borderRadius:"14px",background:"#fff",color:"#202B37",font:"500 16px/1.4 system-ui",
      boxShadow:o.flat?"none":"inset 0 0 0 1px #26374b19,0 4px 14px #26374b10",
      border:o.flat?"1px solid rgba(15,23,42,.11)":"none"});
    el.dataset.oilCraft=kind;
    if(o.sourceId!=null)el.dataset.sourceId=o.sourceId;
    return el;
  }
  const say=(zh,en)=>root.OilKit?.language?.say(zh,en)??zh;
  function createPaperNote(parent,o={}){
    const el=panel(parent,o,"paper-note",248,184);
    if(o.flat)el.dataset.oilFlat="1";
    const paper=node(el,"div",{position:"absolute",inset:0,padding:"20px 22px 26px",overflowWrap:"anywhere",
      background:o.color??papers[o.colorIndex??0],boxShadow:o.flat?"inset 0 0 0 1px rgba(15,23,42,.10)":"inset 0 0 0 1px #432b1712,inset 0 -2px #432b1710"});
    Object.assign(el.style,{borderRadius:"3px",background:"transparent",overflow:"visible",padding:0,border:"none"});
    const shape="polygon(0 0,100% 0,100% calc(100% - 22px),calc(100% - 22px) 100%,0 100%)";
    paper.style.clipPath=shape;
    if(o.title)node(paper,"div",{fontWeight:700,fontSize:"19px",marginBottom:"8px"},o.title);
    const body=node(paper,"div",{whiteSpace:"pre-wrap"},o.text);
    const fold=vector(paper,"svg",{width:28,height:28,viewBox:"0 0 28 28"});
    Object.assign(fold.style,{position:"absolute",bottom:0,right:0});
    vector(fold,"path",{d:"M4 28 Q8 13 3 4 Q18 8 28 5 L28 28Z",fill:o.flat?"#503c2012":"#503c2024"});
    vector(fold,"path",{d:"M6 28 Q10 14 6 6 Q19 9 28 6Z",fill:"#ffffff99",stroke:"#563b201f"});
    function setLift(u){
      u=clamp(u);
      el.style.boxShadow="none";
      el.style.filter=o.flat?"none":"drop-shadow(0 1px 1px rgba(52,38,18,"+(.15-.12*u)+")) drop-shadow(0 "+px(2+12*u)+" "+px(2+10*u)+" rgba(52,38,18,.14))";
    }
    setLift(o.lift??0);
    function applySuspendedDrag(sample){
      const {bodyX,bodyY,bodyAngleDeg,pinOffset=[0,-.45],lift}=sample;
      const x=(.5+pinOffset[0])*100+"%",y=(.5+pinOffset[1])*100+"%";
      // Keep fractional shadow rasterization local across arbitrary seeks.
      if(el.style.left!=="0px"||el.style.top!=="0px")Object.assign(el.style,{left:"0px",top:"0px"});
      Object.assign(el.style,{willChange:"transform",transformOrigin:x+" "+y,
        transform:"translate3d("+px(bodyX)+","+px(bodyY)+",0) translate(-"+x+",-"+y+") rotate("+bodyAngleDeg+"deg)"});
      setLift(lift);
    }
    return {el,paper,body,setLift,applySuspendedDrag};
  }
  const editorial={
    sky:["#A7D0F9","#224160"],blush:["#F8C5DB","#573041"],
    mint:["#9EE0B1","#355331"],lilac:["#DEC8F5","#3F3652"],
    peach:["#F2B98E","#59402B"],butter:["#F7E395","#52492A"]
  };
  function createEditorialTile(parent,o={}){
    const width=o.width??360,height=o.height??300,radius=o.radius??18;
    const tone=o.tone??o.color??"sky",period=o.period??10;
    if(!Object.hasOwn(editorial,tone)||![width,height,radius].every(Number.isFinite)||width<=0||height<=0||radius<0)
      throw Error("Invalid editorial tile geometry or tone");
    if(o.texture===true&&!(Number.isFinite(period)&&period>=8&&period<=12))throw Error("Editorial texture period must be 8–12px");
    const [paper,ink]=editorial[tone],padding=Math.round(Math.min(width,height)*.07);
    const font=o.fontSize??Math.max(16,Math.min(o.portrait?54:36,Math.floor(Math.min(height*.096,width*(o.portrait?.088:.073)))));
    const leading=Math.ceil(font*1.29);
    const lines=o.lines??(o.title!=null?[o.title,o.text??o.caption??""]:String(o.text??o.caption??"").split("\n"));
    if(!Number.isFinite(font)||font<=0||!Array.isArray(lines)||!lines.length||lines.length>2||lines.some(s=>/[\r\n]/.test(s)))
      throw Error("Use one or two lines of editorial copy");
    const stageHeight=Math.min(Math.round(.65*height),height-padding-2*leading);
    const key=(o.index!=null?"tile "+(o.index+1)+" ":"")+(o.sourceId??tone);
    if(stageHeight<height*.4)throw Error("Editorial tile too short for copy "+key);
    const el=node(parent,"div",{position:"absolute",left:px(o.x??0),top:px(o.y??0),width:px(width),height:px(height),
      background:paper,color:ink,border:"none",boxShadow:"none",borderRadius:px(radius)});
    el.dataset.oilCraft="editorial-tile";el.dataset.tone=tone;
    if(o.sourceId!=null)el.dataset.sourceId=o.sourceId;
    const stage=node(el,"div",{position:"relative",display:"grid",placeItems:"center",height:px(stageHeight),paddingTop:o.portrait?px(stageHeight*.18):"0",
      borderRadius:px(radius)+" "+px(radius)+" 0 0"});
    if(o.texture===true){
      const c=parseInt(ink.slice(1),16);
      const rgba=a=>"rgba("+(c>>16)+","+((c>>8)&255)+","+(c&255)+","+a+")";
      stage.style.backgroundImage="linear-gradient(90deg,"+[0,.003,.01,.017,.02,.017,.01,.003,0].map(rgba).join(",")+")";
      stage.style.backgroundSize=px(period)+" 100%";
    }
    const copy=node(el,"div",{height:px(height-stageHeight),background:paper,borderRadius:"0 0 "+px(radius)+" "+px(radius),
      font:"400 "+px(font)+"/"+px(leading)+' system-ui,"PingFang SC",sans-serif',display:"grid",alignContent:o.portrait?"start":"center",
      padding:"0 "+px(padding)+" "+px(padding*.45),letterSpacing:"-.015em",whiteSpace:"pre"});
    const labels=lines.map((line,i)=>node(copy,"div",{height:px(leading),fontWeight:i?400:600,
      fontSize:px(i?Math.round(font*.88):font)},line));
    function validate(){
      if(!el.offsetWidth)throw Error("Mount tile in a visible parent before measuring copy");
      if(labels.some(n=>n.scrollWidth>n.clientWidth||n.scrollHeight>n.clientHeight+1)||copy.scrollHeight>copy.clientHeight+1)
        throw Error("Editorial copy overflows "+key+". Shorten text or enlarge tile.");
      const area=stage.getBoundingClientRect(),label=copy.getBoundingClientRect();
      for(const graphic of stage.querySelectorAll("*")){
        if(graphic.closest("defs,clipPath,mask,symbol")||getComputedStyle(graphic).display==="none")continue;
        const r=graphic.getBoundingClientRect();
        if(!(r.width||r.height))continue;
        if(r.left<area.left-1||r.right>area.right+1||r.top<area.top-1||r.bottom>Math.min(area.bottom,label.top)+1)
          throw Error("Editorial graphic overflows "+key+" ("+graphic.localName+")");
      }
    }
    try{
      if(typeof o.draw==="function")o.draw(stage,{ink,paper,width,height:stageHeight});
      if(o.graphic)stage.append(o.graphic);
      validate();
    }catch(e){el.remove();throw e}
    return {el,stage,copy,labels,ink,paper,validate};
  }
  function createEditorialMosaic(parent,{width,height,tiles,gap=2,radius=18,x=0,y=0,texture=false,period=10,sourceId}={}){
    const n=tiles?.length;
    if(!Array.isArray(tiles)||![2,3,4,6].includes(n)||![width,height,gap,radius].every(Number.isFinite)||width<=0||height<=0||gap<0||radius<0)
      throw Error("Expected 2, 3, 4 or 6 editorial tiles and dimensions");
    const el=node(parent,"div",{position:"absolute",left:px(x),top:px(y),width:px(width),height:px(height),
      borderRadius:px(radius),background:"#fff",boxShadow:"none",border:"none"});
    el.dataset.oilCraft="editorial-mosaic";
    if(sourceId!=null)el.dataset.sourceId=sourceId;
    const weights=n===6?[.38,.29,.33]:[.56,.44],available=width-gap*(weights.length-1);
    const boxes=[];
    let left=0;
    const portrait=height>width;
    if(portrait){
      const cols=n<=3?1:2,rows=n/cols;
      const w=(width-gap*(cols-1))/cols,h=(height-gap*(rows-1))/rows;
      for(let i=0;i<n;i++)boxes.push({x:(i%cols)*(w+gap),y:Math.floor(i/cols)*(h+gap),width:w,height:h});
    }else for(const [i,weight] of weights.entries()){
      const w=i===weights.length-1?width-left:Math.round(weight*available);
      const split=n>=4||n===3&&i===1;
      const h=split?Math.round((height-gap)*(i%2 ? .43 : .54)):height;
      boxes.push({x:left,y:0,width:w,height:h});
      if(split)boxes.push({x:left,y:h+gap,width:w,height:height-h-gap});
      left+=w+gap;
    }
    if(!portrait)boxes.sort((a,b)=>Number(a.y>0)-Number(b.y>0)||a.x-b.x);
    try{
      const items=tiles.map((tile,i)=>createEditorialTile(el,{texture,period,sourceId,...tile,portrait,index:i,
        tone:tile.tone??tile.color??Object.keys(editorial)[i],radius,...boxes[i]}));
      return {el,tiles:items,validate:()=>items.forEach(t=>t.validate())};
    }catch(e){el.remove();throw e}
  }
  function createEvidenceSlice(parent,o={}){
    if(!["demo","evidence"].includes(o.mode))throw Error("Explicit evidence or demo mode required");
    if(o.mode==="evidence"&&(!o.sourceId||!(o.src||o.rows?.length)))throw Error("Evidence requires a source and content");
    const el=panel(parent,o,"evidence-slice",360,214);
    el.dataset.mode=o.mode;
    node(el,"div",{font:"600 12px/20px system-ui",letterSpacing:".06em",marginBottom:"8px",color:"#47586C"},o.mode==="demo"?"DEMO":"SOURCE · "+o.sourceId);
    const area=node(el,"div",{position:"relative",height:"calc(100% - 28px)",overflow:"hidden",borderRadius:"6px",background:"#f5f7fa"});
    let img;
    if(o.src){
      img=node(area,"img",{display:"block",width:"100%",height:"100%",objectFit:"contain"});
      img.src=o.src;img.alt=o.alt??"";
      if(o.focus){
        const {x,y,width,height}=o.focus;
        node(area,"div",{position:"absolute",left:px(x),top:px(y),width:px(width),height:px(height),
          border:"2px solid #6acaca",borderRadius:"5px",boxShadow:"0 0 0 4096px #10213877"});
      }
    }
    const rows=(o.rows??[]).map(s=>node(area,"div",{font:"14px/26px ui-monospace,monospace",
      whiteSpace:"pre",paddingLeft:"10px",borderLeft:"3px solid transparent"},s));
    function setChangedRow(idx,progress=1){
      rows.forEach((r,i)=>{
        const u=i===idx?clamp(progress):0;
        r.style.backgroundColor="rgba(47,187,139,"+.18*u+")";
        r.style.borderLeftColor="rgba(11,133,91,"+u+")";
      });
    }
    return {el,img,rows,setChangedRow};
  }
  function createMediaTray(parent,o={}){
    const el=panel(parent,o,"media-tray",440,122),heads=[];
    Object.assign(el.style,{display:"flex",gap:"10px"});
    for(const item of o.items??[]){
      const cell=node(el,"div",{position:"relative",flex:"1",overflow:"hidden",borderRadius:"8px",
        background:"#edf2f7",display:"grid",placeItems:"center",fontSize:"13px"});
      if(item.sourceId)cell.dataset.sourceId=item.sourceId;
      if(item.disabled||!["audio","video","image"].includes(item.type)){
        cell.setAttribute("aria-disabled","true");cell.textContent=item.reason??"Unsupported";continue;
      }
      if(item.type==="audio"){
        const a=item.amplitudes??o.amplitudes;
        if(!a?.length)throw Error("Waveform requires amplitudes");
        const svg=vector(cell,"svg",{viewBox:"0 0 "+a.length*3+" 100",width:"100%",height:"100%",preserveAspectRatio:"none"});
        a.forEach((v,i)=>{
          const h=Math.max(1,clamp(Math.abs(v))*90);
          vector(svg,"rect",{x:i*3,y:50-h/2,width:2,height:h,rx:1,fill:"#377b82"});
        });
        heads.push(node(cell,"div",{position:"absolute",top:0,bottom:0,width:"2px",background:"#da5037"}));
      }else{
        const video=item.type==="video"&&!item.thumbnail&&!item.poster;
        const media=node(cell,video?"video":"img",{width:"100%",height:"100%",objectFit:"cover",position:"absolute"});
        if(video){media.muted=true;media.preload="auto";media.dataset.oilTime=String(item.time??0)}
        media.src=item.thumbnail??item.poster??item.src;
        if(video)media.currentTime=item.time??0;
      }
    }
    function setPlayhead(u){for(const h of heads)h.style.left="calc("+100*clamp(u)+"% - "+2*clamp(u)+"px)"}
    setPlayhead(0);
    return {el,heads,setPlayhead};
  }
  function createMetricBar(parent,o={}){
    if(typeof o.unit!=="string"||!o.unit.trim()||!Number.isFinite(o.baseline))throw Error("Explicit unit and baseline required");
    const el=panel(parent,o,"metric-bar",360,122),start=o.start??o.startTime??0;
    const line=node(el,"div",{display:"flex",justifyContent:"space-between",fontVariantNumeric:"tabular-nums"});
    node(line,"span",{fontWeight:650},o.label??o.dimension??o.unit);
    const value=node(line,"strong");
    const track=node(el,"div",{height:"9px",borderRadius:"5px",margin:"15px 0 10px",background:"#eaf0f4",overflow:"hidden"});
    const bar=node(track,"div",{height:"100%",background:o.color??"#247d75"});
    node(el,"div",{fontSize:"13px",color:"#536377"},(o.dimension??"")+" · Baseline "+o.baseline+" "+o.unit+" · "+start+"s");
    function render(t,v=o.value){
      const ready=t>=start&&Number.isFinite(v);
      value.textContent=ready?v+" "+o.unit:say("待测","Pending");
      const max=o.max??Math.max(Math.abs(o.baseline),Math.abs(v),1);
      bar.style.width=(ready?100*clamp(Math.abs(v)/max):0)+"%";
    }
    render(-Infinity);
    return {el,value,bar,render};
  }
  // A 36-unit grid keeps the stroke and optical centers consistent across tools.
  const canvasIcons={
    sticky:"M13 4H23M10.5 8H25.5M11 12H25Q28 12 28 15V29Q28 32 25 32H11Q8 32 8 29V15Q8 12 11 12Z",
    pen:"M30 18A12 12 0 1 1 6 18A12 12 0 1 1 30 18ZM12.7 28.5L15 19H21L23.3 28.5",
    text:"M4 13V10Q4 7 7 7H29Q32 7 32 10V13M4 23V26Q4 29 7 29H29Q32 29 32 26V23",
    shape:"M12.5 22A9.5 9.5 0 1 1 23 11.5M15.5 11.5H28.5Q31.5 11.5 31.5 14.5V27.5Q31.5 30.5 28.5 30.5H15.5Q12.5 30.5 12.5 27.5V14.5Q12.5 11.5 15.5 11.5Z",
    card:"M9 7H27Q30 7 30 10V26Q30 29 27 29H9Q6 29 6 26V10Q6 7 9 7ZM12 17.5H24M12 22.5H20",
    table:"M7 7H29Q32 7 32 10V26Q32 29 29 29H7Q4 29 4 26V10Q4 7 7 7ZM18 7V29M4 14.3H32M4 21.7H32",
    clip:"M27.8 20L19 28.8A7.2 7.2 0 0 1 8.8 18.6L20.5 6.9A4.7 4.7 0 0 1 27.2 13.6L15.3 25.5A2.2 2.2 0 0 1 12.2 22.4L21.3 13.3",
    select:"M8 5L29 20L20 21L24 29L19 31L15 22L9 28Z",
    hand:"M11 18V9A2 2 0 0 1 15 9V16V6A2 2 0 0 1 19 6V16V8A2 2 0 0 1 23 8V17V12A2 2 0 0 1 27 12V21Q27 26 23 30H14L6 20Q4 16 8 16L11 19"
  };
  function createCanvasToolbar(parent,{tools,active=null,inkColor="#DC2626",flat=true,x=0,y=0,position="absolute"}={}){
    const idOf=id=>id==="attachment"||id==="paperclip"?"clip":id;
    const extra=active==="select"||active==="hand"?["select","hand"]:[];
    const ids=(tools??["sticky",...extra,"pen","text","shape","card","table","clip"]).map(idOf);
    if(!ids.length||new Set(ids).size!==ids.length||ids.some(id=>!Object.hasOwn(canvasIcons,id)))
      throw Error("Expected distinct canvas tools");
    const el=node(parent,"div",{position,left:px(x),top:px(y),display:"flex",gap:"15px",width:"max-content",
      height:"74px",zIndex:60,boxShadow:"none",filter:"none"});
    el.dataset.oilCraft="canvas-toolbar";
    el.setAttribute("role","toolbar");
    const surface={position:"relative",height:"74px",borderRadius:"999px",border:"1px solid #171a2024",
      background:flat?"#fff":"linear-gradient(#ffffffed,#f7f8faaf 28%,#fffffff2)",
      backdropFilter:flat?"none":"blur(22px) saturate(155%)",filter:"none",
      boxShadow:flat?"none":"inset 0 1px 1px #fff,0 5px 16px #1723360d"};
    const buttons=new Map(),main=ids.filter(id=>id!=="sticky"),step=88;
    const highlight={position:"absolute",top:"8px",height:"56px",borderRadius:"999px",background:"#e8eef7"};
    let inkDot,stickyLight,slider;
    function button(host,id,left){
      const b=node(host,"button",{position:"absolute",left:px(left),top:"2px",width:"68px",height:"68px",
        display:"grid",placeItems:"center",padding:0,margin:0,appearance:"none",border:0,borderRadius:"50%",
        background:"transparent",color:"#000",filter:"none",boxShadow:"none"});
      b.type="button";b.dataset.tool=id;b.setAttribute("aria-label",id);
      const s=vector(b,"svg",{width:46,height:46,viewBox:"0 0 36 36",fill:"none",stroke:"currentColor",
        "stroke-width":2,"stroke-linecap":"round","stroke-linejoin":"round","aria-hidden":"true"});
      vector(s,"path",{d:canvasIcons[id]});
      if(id==="text"){
        for(const cx of [4,32])vector(s,"circle",{cx,cy:18,r:1.7,fill:"currentColor",stroke:"none"});
        vector(s,"path",{d:"M17.5 11.5L18.5 13M12.5 15V13.5H23.5V15M15 16.5H21L18 19V24H16M12.5 20H23.5","stroke-width":1.5});
      }else if(id==="card")vector(s,"path",{d:"M7 11V9Q7 8 9 8H27Q29 8 29 9V11Z",fill:"currentColor"});
      else if(id==="pen"){
        vector(s,"path",{d:"M15 19L18 12.5L21 19Z",fill:"currentColor"});
        inkDot=vector(s,"circle",{cx:29,cy:28,r:4.6,stroke:"#fff","stroke-width":1.6});
      }
      buttons.set(id,b);
    }
    if(ids.includes("sticky")){
      const side=node(el,"div",{...surface,width:"74px"});
      stickyLight=node(side,"div",{...highlight,left:"8px",width:"56px"});
      button(side,"sticky",2);
    }
    if(main.length){
      const pill=node(el,"div",{...surface,width:px(78+(main.length-1)*step)});
      slider=node(pill,"div",{...highlight,left:"6px",width:"64px"});
      main.forEach((id,i)=>button(pill,id,4+i*step));
    }
    function index(id){
      if(id!=null&&!buttons.has(id))throw Error("Unknown canvas tool: "+id);
      return main.indexOf(id);
    }
    function render({active:next=active,fromActive=active,transitionU=1,inkColor:color=inkColor,press=0}={}){
      const to=idOf(next),from=idOf(fromActive),a=index(from),b=index(to);
      const t=clamp(transitionU),u=t*t*(3-2*t);
      const weight=id=>(from===id?1-u:0)+(to===id?u:0);
      if(slider){
        const slot=a<0?b:b<0?a:a+(b-a)*u;
        slider.style.transform="translate3d("+px(Math.max(0,slot)*step)+",0,0)";
        slider.style.opacity=String((a<0?0:1-u)+(b<0?0:u));
      }
      if(stickyLight)stickyLight.style.opacity=String(weight("sticky"));
      if(inkDot){
        inkDot.setAttribute("fill",color);
        inkDot.style.opacity=String(weight("pen"));
      }
      for(const [id,b] of buttons){
        b.setAttribute("aria-pressed",String(id===to));
        b.firstChild.style.transform="scale("+(id===to ? 1-.09*clamp(press) : 1)+")";
      }
    }
    function getToolAnchor(toolId){
      const id=idOf(toolId);
      index(id);
      const b=buttons.get(id),host=position==="fixed"?null:el.offsetParent;
      if(root.OilKit.canvas)return root.OilKit.canvas.resolveTargetPoint(b,{host});
      return {x:el.offsetLeft+b.parentElement.offsetLeft+1+b.offsetLeft+b.offsetWidth/2,
        y:el.offsetTop+b.parentElement.offsetTop+1+b.offsetTop+b.offsetHeight/2};
    }
    render();
    return {el,buttons,slider,inkDot,render,getToolAnchor};
  }
  const dockAliases={finder:"files",launchpad:"layers",safari:"compass",messages:"chat",notes:"journal",trash:"bin"};
  const dockKey=id=>Object.hasOwn(dockAliases,id)?dockAliases[id]:id;
  const dockColors={
    files:"#fff,#edf2f8",layers:"#f8faff,#e5ecf8",compass:"#fff,#eef3fa",chat:"#48d18c,#17985d",
    journal:"#fff,#f3f5f8",terminal:"#2a3242,#111620",settings:"#e7edf4,#b4c1d1",studio:"#1c273b,#0b101b",bin:null
  };
  const dockNames=()=>say({files:"文件箱",layers:"应用",compass:"浏览器",journal:"笔记",terminal:"终端",
    chat:"消息",settings:"设置",studio:"创作台",bin:"废纸篓"},{files:"Files",layers:"Apps",compass:"Browser",journal:"Notes",terminal:"Terminal",
    chat:"Messages",settings:"Settings",studio:"Studio",bin:"Trash"});
  const glass={background:"rgba(248,250,252,.46)",backdropFilter:"blur(28px) saturate(190%)",
    boxShadow:"inset 0 1px 0 rgba(255,255,255,.68),0 0 0 .5px rgba(15,23,42,.12),0 14px 36px rgba(15,23,42,.22)",
    border:"1px solid rgba(255,255,255,.42)"};
  let dockPaintId=0;
  function artwork(el,id){
    const s=vector(el,"svg",{width:"100%",height:"100%",viewBox:"0 0 64 64","stroke-linecap":"round","stroke-linejoin":"round"});
    const rect=(x,y,width,height,rx,fill,attrs={})=>vector(s,"rect",{x,y,width,height,rx,fill,...attrs});
    const circle=(cx,cy,r,fill,attrs={})=>vector(s,"circle",{cx,cy,r,fill,...attrs});
    const line=(d,stroke,width,opacity=1)=>vector(s,"path",{d,fill:"none",stroke,"stroke-width":width,opacity});
    // Every paint server belongs to one glyph, even for duplicate items or
    // multiple runtime instances sharing the same document.
    let defs;
    function gradient(stops,direction="down"){
      defs??=vector(s,"defs",{});
      let key;
      do{key="oil-dock-"+(++dockPaintId)}while(document.getElementById(key));
      const g=direction==="glow"?vector(defs,"radialGradient",{id:key,cx:"50%",cy:"46%",r:"54%"}):
        vector(defs,"linearGradient",{id:key,x1:0,y1:0,x2:direction==="down"?0:1,y2:direction==="right"?0:1});
      for(const [offset,color,opacity=1] of stops)vector(g,"stop",{offset,"stop-color":color,"stop-opacity":opacity});
      return "url(#"+key+")";
    }
    const ramp=(a,b,dir)=>gradient([[0,a],[1,b]],dir);
    if(id==="files"){
      vector(s,"path",{d:"M14 21a4 4 0 0 1 4-4h9.2a3 3 0 0 1 2.2 1l2 2.2a2 2 0 0 0 1.5.7H46a4 4 0 0 1 4 4v20a4 4 0 0 1-4 4H18a4 4 0 0 1-4-4Z",fill:ramp("#72c4ff","#3584f0")});
      rect(16.5,23.5,31,5,2,"#e6f4ff",{opacity:.9});
      rect(14,26,36,23,4.5,ramp("#58b3ff","#216de0"));
      line("M16 27.2h32","#b6e2ff",1,.85);
      rect(25.5,34.5,13,2.6,1.3,"#fff",{opacity:.48});
    }else if(id==="layers"){
      rect(15,28,28,20,4.5,ramp("#8fa8d6","#607cb3","diagonal"),{opacity:.62});
      rect(18.5,22,28,20,4.5,ramp("#48b7f5","#267ae8","diagonal"),{opacity:.88});
      rect(22,16,27,20,4.5,"#fff",{stroke:"#d5e2f5","stroke-width":1.2});
      circle(28,22.5,2.2,"#2b82f0");
      line("M33 22.5h11M27 28.5h14","#93a7c4",2.1);
    }else if(id==="compass"){
      circle(32,32,20.5,ramp("#47a7ff","#1b5ed6"));
      circle(32,32,18.5,"none",{stroke:"#fff",opacity:.28});
      line("M32 15.2v2.4M32 46.4v2.4M15.2 32h2.4M46.4 32h2.4","#fff",1.3,.68);
      const needle=vector(s,"g",{transform:"rotate(34 32 32)"});
      vector(needle,"path",{d:"M32 18.5 36.2 32H27.8Z",fill:"#ff5b4d"});
      vector(needle,"path",{d:"M32 45.5 36.2 32H27.8Z",fill:"#f1f5fb"});
      circle(32,32,2.2,"#1e293b",{stroke:"#fff","stroke-width":1.1});
    }else if(id==="chat"){
      vector(s,"path",{d:"M32 16.5c10.5 0 18.5 6.8 18.5 15.2 0 8.4-8 15.2-18.5 15.2-2.4 0-4.7-.4-6.9-1.1l-7.2 3.2 2.2-6.4c-4-2.8-6.6-6.6-6.6-10.9 0-8.4 8-15.2 18.5-15.2Z",fill:"#fff"});
      for(const x of [25.5,32,38.5])circle(x,31.7,2.3,"#23a76a",{opacity:.82});
    }else if(id==="journal"){
      rect(0,0,64,19,0,ramp("#f7c148","#e59724"));
      line("M0 19.5h64","#d9891b",1,.45);
      line("M12 29h40M12 38h40M12 47h40","#cbd5e1",1.3);
      line("M15 26.5h22M15 35.5h30M15 44.5h18","#64748b",2.2);
    }else if(id==="terminal"){
      rect(8,8,48,48,9,"#0d121b",{stroke:"#3c485e","stroke-width":1.2});
      for(const x of [15,20.5,26])circle(x,14.5,1.6,"#475569");
      line("M16 27.5 23.5 34 16 40.5","#e2e8f0",3.2);
      rect(28,38.2,11.5,3.2,1.6,"#38d9a9");
    }else if(id==="settings"){
      rect(13,16,38,14,7,ramp("#3b8ff6","#2563eb","right"));
      circle(44,23,5.2,"#fff");
      rect(13,34,38,14,7,"#7c8ba1",{opacity:.68});
      circle(20,41,5.2,"#fff");
    }else if(id==="studio"){
      rect(0,0,64,64,0,gradient([[0,"#38bdf8",.32],[1,"#38bdf8",0]],"glow"));
      rect(11,14,42,36,8.5,"#131c2e",{stroke:"#334563","stroke-width":1.4});
      const prism=gradient([[0,"#7dd3fc"],[.55,"#38bdf8"],[1,"#2563eb"]],"diagonal");
      vector(s,"path",{d:"M27 23.5 42.5 32 27 40.5Z",fill:prism,stroke:"#bae6fd"});
      line("M20 22v20","#7dd3fc",2.4,.88);
    }else if(id==="bin"){
      const body=gradient([[0,"#e2e8f0"],[.45,"#f8fafc"],[1,"#bcc8d8"]],"right");
      const edge={stroke:"#94a3b8","stroke-width":1.3};
      vector(s,"path",{d:"M16 17h32l-3.4 36.2a4 4 0 0 1-4 3.6H23.4a4 4 0 0 1-4-3.6Z",fill:body,...edge});
      vector(s,"ellipse",{cx:32,cy:17,rx:16.5,ry:4,fill:"#f1f5f9",...edge});
      vector(s,"ellipse",{cx:32,cy:17,rx:12.5,ry:2.2,fill:"#cbd5e1",opacity:.68});
      line("M24 25 25.4 49M32 25.5V49.5M40 25 38.6 49","#94a3b8",1.2,.65);
    }
  }
  function createMacDock(host,{items:spec=["finder","launchpad","safari","messages","notes","terminal","settings","studio",{divider:true},"trash"],
    bottomPx=22,iconSize=52,zIndex=60}={}){
    const el=node(host,"div",{position:"absolute",display:"flex",alignItems:"center",gap:px(iconSize*.16),
      left:"50%",bottom:px(bottomPx),transform:"translate3d(-50%,0,0)",padding:"9px 12px 16px",borderRadius:px(iconSize*.39),zIndex});
    const plate=node(el,"div",{...glass,position:"absolute",inset:0,borderRadius:"inherit"});
    const width=24+Math.max(0,spec.length-1)*iconSize*.16+spec.reduce((w,it)=>w+(it.divider?7:iconSize),0);
    const items=spec.map(value=>{
      const o=typeof value==="string"?{id:value}:value;
      if(o.divider)return {divider:true,el:node(el,"div",{width:"1px",height:px(iconSize*.86),margin:"0 3px",background:"#25364942",boxShadow:"1px 0 #ffffff47"})};
      const {id,label=dockNames()[dockKey(id)]??id,accent="#447bfe",iconSrc,glyph}=o;
      const slot=node(el,"div",{position:"relative",width:px(iconSize),height:px(iconSize)});
      const key=dockKey(id),preset=Object.hasOwn(dockColors,key)&&!iconSrc&&glyph==null;
      const bin=preset&&key==="bin";
      const icon=node(slot,"div",{position:"relative",display:"grid",placeItems:"center",width:"100%",height:"100%",overflow:"hidden",
        borderRadius:"22.5%",transformOrigin:"50% 100%",color:"white",font:"600 "+px(iconSize*.52)+" system-ui",
        background:bin?"transparent":preset?"linear-gradient("+dockColors[key]+")":accent,
        boxShadow:bin?"none":"0 1px 1px #0003,0 2px 4px #162b4c29",filter:bin?"drop-shadow(0 2px 1px #18284744)":"none"});
      icon.setAttribute("aria-label",label);icon.dataset.dockId=id;
      if(iconSrc)node(icon,"img",{width:"100%",height:"100%",objectFit:"contain"}).src=iconSrc;
      else if(preset)artwork(icon,key);
      else icon.textContent=glyph??String(label).slice(0,1);
      if(!bin)node(icon,"div",{position:"absolute",inset:0,borderRadius:"inherit",background:"linear-gradient(#ffffff24,transparent 45%,#00000009)",boxShadow:"inset 0 1px 1px #ffffffa8,inset 0 -1px 1px #0002"});
      const dot=node(slot,"div",{position:"absolute",left:"calc(50% - 2px)",bottom:"-10px",width:"4px",height:"4px",borderRadius:"50%",background:"#172435bf"});
      return {id,el:icon,dot,slot,bounce:0};
    });
    function setActive(ids){const active=new Set(Array.from(ids,dockKey));for(const item of items)if(item.dot)item.dot.hidden=!active.has(dockKey(item.id))}
    let hover=-1,strength=0;
    function layout(){
      const extra=items.map((item,i)=>item.divider?0:strength*.44*clamp(1-((i-hover)/2.1)**2));
      let dx=-extra.reduce((a,b)=>a+b,0)*iconSize/2;
      plate.style.transform="translate3d(0,0,0) scaleX("+(1-2*dx/width)+")";
      items.forEach((item,i)=>{
        const w=extra[i]*iconSize;
        (item.slot??item.el).style.transform="translate3d("+px(dx+w/2)+",0,0)";
        if(item.slot)item.el.style.transform="translate3d(0,"+px(-item.bounce*iconSize*.52)+",0) scale("+(1+extra[i])+")";
        dx+=w;
      });
    }
    function setHover(index,value=1){hover=index;strength=index>=0&&index<items.length?clamp(value):0;layout()}
    function setBounce(index,p){if(items[index]?.slot){p=clamp(p);items[index].bounce=4*p*(1-p);layout()}}
    setActive([]);layout();
    return {el,items,setActive,setHover,setBounce,getIconEl:id=>(items.find(v=>v.id===id)??items.find(v=>dockKey(v.id)===dockKey(id)))?.el};
  }
  function createMacMenuBar(host,{appName=say("文件","Files"),menus=say(["编辑","显示","前往","窗口","帮助"],["Edit","View","Go","Window","Help"]),timeText="9:41",height=32,zIndex=65,theme="light"}={}){
    const dark=theme==="dark";
    const el=node(host,"div",{...glass,position:"absolute",left:0,right:0,top:0,zIndex,height:px(height),display:"flex",
      alignItems:"center",gap:"20px",padding:"0 20px",color:dark?"#F8FAFC":"#101823",font:"500 14px/1 system-ui",whiteSpace:"nowrap",
      border:"none",boxShadow:dark?"0 1px rgba(255,255,255,.12)":"0 1px #10263a1f",
      background:dark?"rgba(18,22,32,.66)":"rgba(247,250,255,.52)"});
    function symbol(w,d,solid=false){
      const s=vector(el,"svg",{width:w,height:20,viewBox:"0 0 24 24"});
      vector(s,"path",{d,fill:solid?"currentColor":"none",stroke:solid?"none":"currentColor","stroke-width":2,"stroke-linecap":"round","stroke-linejoin":"round"});
      return s;
    }
    symbol(20,"M12 1L22 7L12 13L2 7ZM2 10L10.5 15V23L2 18ZM22 10L13.5 15V23L22 18Z",true);
    const appNameEl=node(el,"span",{fontWeight:700},appName);
    for(const label of menus)node(el,"span",{},label);
    node(el,"div",{flex:"1"});
    const battery=symbol(28,"M2 6H20Q22 6 22 8V16Q22 18 20 18H2Q0 18 0 16V8Q0 6 2 6M25 11V13");
    battery.style.overflow="visible";battery.firstChild.setAttribute("stroke-width",1.35);
    vector(battery,"rect",{x:2,y:8,width:17,height:8,rx:1.2,fill:"currentColor"});
    symbol(21,"M.6 8Q12 -2 23.4 8L21 10.6Q12 3 3 10.6ZM4.6 12.4Q12 6 19.4 12.4L17 15Q12 11 7 15ZM8.5 16.7Q12 13.8 15.5 16.7L12 20.7Z",true);
    const spotlightEl=symbol(19,"M17 10A7 7 0 1 1 3 10A7 7 0 1 1 17 10M15 15L21 21");
    spotlightEl.setAttribute("aria-label",say("搜索","Search"));
    const controls=symbol(19,"M6 4H18A3 3 0 0 1 18 10H6A3 3 0 0 1 6 4M6 14H18A3 3 0 0 1 18 20H6A3 3 0 0 1 6 14");
    for(const [cx,cy] of [[6,7],[18,17]])vector(controls,"circle",{cx,cy,r:2,fill:"currentColor"});
    const time=node(el,"span",{fontVariantNumeric:"tabular-nums"},timeText);
    return {el,appNameEl,spotlightEl,setAppName(name){appNameEl.textContent=name},setTime(text){time.textContent=text}};
  }
  (root.OilKit||={}).craftUi=Object.freeze({createCanvasToolbar,createMacDock,createMacMenuBar,createPaperNote,createEditorialTile,createEditorialMosaic,createEvidenceSlice,createMediaTray,createMetricBar});
})(window);

;
// ---- solid.js ----
// Solid things with real light: a few plain shapes, traced with few rays, smoothed where nothing changes, then given clean edges.
(function(root){
  const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v));
  // 真光线：全片共用一块画布，谁要画就借它画一张。
  let one=null;const drawn=new Map();  // 一模一样的东西只渲一次
  const tracer=()=>one??=(()=>{
    const cv=document.createElement("canvas"),g=cv.getContext("webgl2",{alpha:true,premultipliedAlpha:true,antialias:false,preserveDrawingBuffer:true,powerPreference:"high-performance"});if(!g||!g.getExtension("EXT_color_buffer_float"))throw Error("S.solid 要用 WebGL2，这台机器的浏览器没有打开，改用照片");
    // 没有显卡的电脑靠处理器硬算：光照只用一半尺寸算，边缘仍按原尺寸描
    const slow=/swiftshader|llvmpipe|software/i.test(g.getParameter(g.getExtension("WEBGL_debug_renderer_info")?.UNMASKED_RENDERER_WEBGL??g.RENDERER)||"");
    const MAX=200,COL=10,GR=64,TW=1024,TH=256,TL=32,MAT={clay:[.75,0,0],plastic:[.16,0,0],lacquer:[.05,0,0],wood:[.55,0,1],metal:[.34,1,0],iron:[.42,.55,2],chrome:[.05,1,0],gold:[.24,1,0],paper:[1,0,0],stone:[.9,0,2],glass:[0,0,0,1]},TINT={clay:"#e9e4db",plastic:"#ffffff",lacquer:"#1b1d22",wood:"#c78a4e",metal:"#c9ced6",iron:"#4a5361",chrome:"#eef1f5",gold:"#f0b63f",paper:"#ffffff",stone:"#b9b6b0",glass:"#eef6ff"};
    const LIB=`#version 300 es
precision highp float;uniform sampler2D O;uniform int N,F,S;uniform vec2 R;uniform vec3 E,U,Q,D;uniform float Z,C;precision highp sampler2DArray;uniform sampler2DArray INK,PIC;uniform vec4 KD,KA,KP;uniform vec3 KC;uniform vec2 KF;uint sd;vec3 sT;
float r1(){sd=sd*747796405u+2891336453u;uint w=((sd>>((sd>>28)+4u))^sd)*277803737u;return float((w>>22)^w)/4294967296.;}
vec4 ob(int i,int k){return texelFetch(O,ivec2(k,i),0);}
vec3 qr(vec4 q,vec3 v){return v+2.*cross(q.xyz,cross(q.xyz,v)+q.w*v);}vec3 qi(vec4 q,vec3 v){return qr(vec4(-q.xyz,q.w),v);}
float h3(vec3 p){p=fract(p*.3183099+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float ns(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);return mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x),mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x),f.y),mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x),mix(h3(i+vec3(0,1,1)),h3(i+vec3(1,1,1)),f.x),f.y),f.z);}
float fb(vec3 p){float a=.5,s=0.;for(int i=0;i<4;i++){s+=a*ns(p);p=p*2.03+7.1;a*=.5;}return s;}
float sdf(int ty,vec3 p,vec3 s,float r){
 if(ty==1){vec3 q=abs(p)-s+r;return length(max(q,0.))+min(max(q.x,max(q.y,q.z)),0.)-r;}
 if(ty==4){p.y-=clamp(p.y,-s.y,s.y);return length(p)-s.x;}
 if(ty==5){float h=s.y*2.-s.x-s.z;vec2 q=vec2(length(p.xz),p.y+s.y-s.x);float b=(s.x-s.z)/h,a=sqrt(1.-b*b),k=dot(q,vec2(-b,a));if(k<0.)return length(q)-s.x;if(k>a*h)return length(q-vec2(0,h))-s.z;return dot(q,vec2(a,b))-s.x;}
 if(ty==6){vec2 q=vec2(length(p.xz),p.y);float h=s.y-r,a=s.x-r,b=s.z-r;vec2 k1=vec2(b,h),k2=vec2(b-a,2.*h),ca=vec2(q.x-min(q.x,q.y<0.?a:b),abs(q.y)-h),cb=q-k1+k2*clamp(dot(k1-q,k2)/dot(k2,k2),0.,1.);return (cb.x<0.&&ca.y<0.?-1.:1.)*sqrt(min(dot(ca,ca),dot(cb,cb)))-r;}
 vec2 w=vec2(length(p.xz)-s.x,abs(p.y)-s.y)+r;return min(max(w.x,w.y),0.)+length(max(w,0.))-r;}
bool hit(vec3 ro,vec3 rd,out float t,out vec3 n,out int id,bool sh,float far){t=far;id=-2;
 if(rd.y<-1e-5){float a=-ro.y/rd.y;if(a>1e-3&&a<t){t=a;n=vec3(0,1,0);id=-1;}}
 // 零件按位置分组，光线先问这一组碰不碰得到，再问里面的
 vec3 ir=1./(rd+vec3(1e-7));for(int k=0;k<N;k++){vec4 b0=ob(200+k,0),b1=ob(200+k,1);vec3 u0=(b0.xyz-ro)*ir,u1=(b1.xyz-ro)*ir,ua=min(u0,u1),ub=max(u0,u1);float ta=max(ua.x,max(ua.y,ua.z)),tb=min(ub.x,min(ub.y,ub.z));if(ta>tb||tb<1e-3||ta>t)continue;int i0=int(b0.w),i1=i0+int(b1.w);
 for(int i=i0;i<i1;i++){vec4 A=ob(i,0),B=ob(i,2);vec3 oc=ro-A.xyz;float b=dot(oc,rd),c=dot(oc,oc)-B.w*B.w,h=b*b-c;if(h<0.)continue;h=sqrt(h);float a=-b-h,e=-b+h;if(e<1e-3||a>t)continue;int ty=int(A.w);
if(ty==0){float q=a>1e-3?a:e;if(q<t){if(sh){if(ob(i,4).w>.5){sT*=mix(vec3(.96),ob(i,3).rgb,.6);continue;}return true;}t=q;n=normalize(ro+rd*q-A.xyz);id=i;}continue;}
vec4 q=ob(i,1);float r=ob(i,4).x;vec3 lo=qi(q,oc),ld=qi(q,rd);
vec3 bx=ty==1?B.xyz:ty>4?vec3(max(B.x,B.z),B.y,max(B.x,B.z)):ty==4?B.xyz+vec3(0,B.x,0):B.xyz,iv=1./(ld+vec3(1e-7)),t0=(-bx-lo)*iv,t1=(bx-lo)*iv,mn=min(t0,t1),mx=max(t0,t1);a=max(mn.x,max(mn.y,mn.z));e=min(mx.x,min(mx.y,mx.z));if(a>e||e<1e-3||a>t)continue;
bool gz=ob(i,4).w>.5;float s=max(a,1e-3),m=min(e,t)+1e-4;
for(int j=0;j<60;j++){float d=sdf(ty,lo+ld*s,B.xyz,r);if(gz)d=abs(d);if(d<4e-4){if(s<t){if(sh){if(gz){sT*=mix(vec3(.96),ob(i,3).rgb,.6);break;}return true;}t=s;id=i;vec3 p=lo+ld*s;vec2 k=vec2(6e-4,0);n=qr(q,normalize(vec3(sdf(ty,p+k.xyy,B.xyz,r)-d,sdf(ty,p+k.yxy,B.xyz,r)-d,sdf(ty,p+k.yyx,B.xyz,r)-d)));if(gz)n=qr(q,normalize(vec3(sdf(ty,p+k.xyy,B.xyz,r)-sdf(ty,p-k.xyy,B.xyz,r),sdf(ty,p+k.yxy,B.xyz,r)-sdf(ty,p-k.yxy,B.xyz,r),sdf(ty,p+k.yyx,B.xyz,r)-sdf(ty,p-k.yyx,B.xyz,r))));}break;}s+=d;if(s>m)break;}}}
 return id>-2;}
vec3 cosu(vec3 n,float u,float v){u*=6.2831853;vec3 a=normalize(abs(n.x)>.5?cross(n,vec3(0,1,0)):cross(n,vec3(1,0,0))),b=cross(n,a);float r=sqrt(v);return normalize(a*cos(u)*r+b*sin(u)*r+n*sqrt(1.-v));}
// 四面是亮的白棚，左上一块大柔光，中间留几道暗，金属才立得住
vec3 room(vec3 d,bool key){if(KC.x>0.){float s=mix(KA.x,KA.y,smoothstep(-.2,.9,d.y));s+=KA.z*smoothstep(.30,.16,abs(d.x-.62))*smoothstep(-.05,.1,d.y)*smoothstep(.9,.5,d.y)*step(0.,d.z);if(key)s+=KD.w*smoothstep(KA.w,mix(KA.w,1.,.25),dot(d,KD.xyz));return s*KC;}float az=atan(d.x,d.z);float s=mix(.42,1.02,smoothstep(-.3,.9,d.y));vec3 L=normalize(vec3(-.55,.72,.46));s+=3.4*smoothstep(.80,.93,dot(d,L));s+=1.3*smoothstep(.22,.10,abs(az-1.75))*smoothstep(-.1,.15,d.y)*smoothstep(.95,.6,d.y);s*=1.-.55*smoothstep(.20,.08,abs(abs(az-.35)-.62))*smoothstep(.75,.3,abs(d.y));return s*mix(vec3(1.,.985,.96),vec3(.95,.98,1.03),smoothstep(-.4,.6,d.x));}
vec3 cosd(vec3 n){return cosu(n,r1(),r1());}
// 这一点是什么颜色、多糙、多金属，木纹和锻铁的纹路也在这里
void surf(int id,vec3 p,vec3 rd,inout vec3 n,out vec3 al,out float ro2,out float me,out vec3 gl){

 vec4 A=ob(id,3),M=ob(id,4),W=ob(id,5),H=ob(id,6);gl=vec3(0);al=A.rgb;vec3 lp=qi(ob(id,1),p-ob(id,0).xyz);ro2=A.a;me=M.y;
 if(M.z>.5&&M.z<1.5){vec3 g=lp;float sdv=float(id)*3.7;vec3 hs=ob(id,2).xyz;if(hs.y>hs.x&&hs.y>hs.z)g=g.yxz;float k=fb(vec3(g.x*1.3+sdv,g.y*22.+sdv,g.z*22.)),f=ns(vec3(g.x*7.,g.y*170.,g.z*170.)),rg=sin((length(g.yz*vec2(1.,1.6)+vec2(.3+fract(sdv)*.3,.1))+.06*fb(vec3(g.x*1.1+sdv,g.yz*3.)))*120.);al*=.70+.42*k+.10*rg*.6;al*=.90+.16*f;al=mix(al,al*vec3(1.08,.96,.84),k);}
 else if(M.z>1.5){float k=ns(p*70.),c=fb(p*9.);al*=.86+.22*c;ro2=clamp(ro2+.2*(k-.5),.05,1.);n=normalize(n+(vec3(ns(p*90.),ns(p*90.+9.),ns(p*90.+31.))-.5)*.10);}
   if(M.w>.5)al=vec3(1);
   // 印在面上的字：落在字的方框里就换成字的颜色，远的地方取粗一级的贴图
 vec4 X=ob(id,9);if(X.w>0.){vec4 a=ob(id,7),b=ob(id,8);vec3 hs=ob(id,2).xyz;bool tp=a.y<.5;vec2 v=(tp?lp.xz:vec2(lp.x,-lp.y))-a.zw,uv=v/b.xy*.5+.5;if((tp?lp.y>hs.y-.02*b.z:lp.z>hs.z-.02*b.z)&&uv.x>0.&&uv.x<1.&&uv.y>0.&&uv.y<1.&&X.w>1.5){vec4 c=textureLod(PIC,vec3(uv,a.x),max(0.,log2(length(p-E)*Z*2./R.y*float(1024)/(b.x*2.))-.7));al=mix(al,c.rgb,c.a);ro2=mix(ro2,X.g,c.a);gl+=c.rgb*c.a*X.r;}
 else if((tp?lp.y>hs.y-.02*b.z:lp.z>hs.z-.02*b.z)&&uv.x>0.&&uv.x<1.&&uv.y>0.&&uv.y<1.){float c=textureLod(INK,vec3(uv,a.x),max(0.,log2(length(p-E)*Z*2./R.y*float(1024)/(b.x*2.))-.6)).r;al=mix(al,X.rgb,c);ro2=mix(ro2,1.,c);}}
   if(W.w>0.){float k=1.-smoothstep(W.w*.25,W.w,length(p-W.xyz));k*=H.a;al=mix(al,H.rgb,k);me=mix(me,0.,k);gl+=H.rgb*k*.42;}
 if(dot(n,rd)>0.)n=-n;}
// 隔着玻璃看到的是什么颜色。光照单独抹匀，照片本身的细节按这个原样还回去，才不会糊
vec3 thru(vec3 a,vec3 d,vec3 nn,int ii){for(int k=0;k<6;k++){bool o=dot(nn,d)>0.;vec3 q=refract(d,o?-nn:nn,o?1.47:1./1.47);if(dot(q,q)<.1)q=reflect(d,nn);d=q;a+=d*3e-3;float t;if(!hit(a,d,t,nn,ii,false,500.)||ii<0)break;a+=d*t;if(ob(ii,4).w<.5){vec3 m=nn,al,g;float x,y;surf(ii,a,d,m,al,x,y,g);return max(al,vec3(.06));}}return vec3(1);}
`;
    // 光：只从像素正中看出去，遍数少，颗粒留给下一步抹匀
    const FS=LIB+`layout(location=0) out vec4 o;layout(location=1) out vec4 oN;layout(location=2) out vec4 oA;vec4 hp;float si;
float ld(int k){float g=k==0?.7548776662:k==1?.5698402910:k==2?.8191725134:.6710436067;return fract(hp[k]+si*g);}
void main(){vec2 px=gl_FragCoord.xy;vec4 acc=vec4(0);oN=vec4(0);oA=vec4(0);sd=uint(px.x)*1973u+uint(px.y)*9277u|1u;r1();hp=vec4(r1(),r1(),r1(),r1());vec2 uv=(px-R*.5)/R.y*2.;vec3 rd0=normalize(D+(U*uv.x+Q*uv.y)*Z);float t0;vec3 n0;int id0;bool h0=hit(E,rd0,t0,n0,id0,false,500.);
 for(int s=0;s<S;s++){sd=uint(px.x)*1973u+uint(px.y)*9277u+uint(F*64+s)*26699u|1u;r1();si=float(F*S+s);vec3 rd=rd0,ro=E,th=vec3(1),L=vec3(0),al0=vec3(1);bool on=false,dif=false;
  for(int b=0;b<(KC.x>0.?9:5);b++){float t;vec3 n;int id;bool h;if(b==0){h=h0;t=t0;n=n0;id=id0;}else h=hit(ro,rd,t,n,id,false,500.);
   if(!h){if(b>0)L+=th*room(rd,!dif);break;}
   vec3 p=ro+rd*t;
   if(id<0){if(b==0){float t2;vec3 n2;int i2;if(hit(p+vec3(0,2e-3,0),cosu(n,ld(1),ld(2)),t2,n2,i2,false,3.)&&i2>=0)acc.a+=C*exp(-t2*2.2);break;}L+=th*.80*mix(.75,1.,r1());break;}
   vec3 al,gl;float ro2,me;bool ins=dot(n,rd)>0.;surf(id,p,rd,n,al,ro2,me,gl);L+=th*gl;
   if(b==0){on=true;al0=ob(id,4).w>.5?thru(p,rd,dot(n0,rd0)>0.?-n0:n0,id):max(al,vec3(.04));oN=vec4(n,t/length(E));oA=vec4(al0,.5+.5*clamp(ro2*4.-.2,0.,1.));}
if(ob(id,4).w>.5){vec3 tint=ob(id,3).rgb;float gr=ob(id,3).a;if(ins)th*=exp(-(1.-tint)*t*ob(id,6).a);float c0=max(0.,-dot(n,rd)),F0=.04+.96*pow(1.-c0,5.);vec3 q=refract(rd,n,ins?1.47:1./1.47);if(dot(q,q)<.1||(b==0?ld(0):r1())<F0){rd=reflect(rd,n);ro=p+n*2e-3;}else{rd=gr>0.?normalize(mix(q,cosd(-n),gr*gr)):q;ro=p-n*2e-3;}dif=false;continue;}
float co=max(0.,-dot(n,rd)),pw=pow(1.-co,5.)*(1.-ro2*.85);float fr=mix(.04+.96*pw,1.,me),pk=clamp(max(fr,.12),0.,1.);
 if(me>.99||(b==0?ld(0):r1())<pk){dif=false;th*=me>.99?mix(al,vec3(1),pw*.6):mix(vec3(fr),mix(al,vec3(1),pw)*1.,me)/pk;vec3 r=reflect(rd,n),q=normalize(mix(r,(b==0?cosu(r,ld(1),ld(2)):cosd(r)),ro2*ro2));if(dot(q,n)<=0.)q=r;rd=q;}
 else{th*=al*(1.-fr)/(1.-pk);rd=b==0?cosu(n,ld(1),ld(2)):cosd(n);dif=false;
 if(KC.x>0.&&KD.w>0.){dif=true;float cz=mix(KA.w,1.,b==0?ld(1):r1()),sz=sqrt(1.-cz*cz),fz=6.2831853*(b==0?ld(3):r1());vec3 a=normalize(cross(KD.xyz,vec3(.3,1,.2))),c=cross(KD.xyz,a),l=a*cos(fz)*sz+c*sin(fz)*sz+KD.xyz*cz;float nl=dot(n,l);if(nl>0.){float t2;vec3 n2;int i2;sT=vec3(1);if(!hit(p+n*2e-3,l,t2,n2,i2,true,200.)){float pool=KP.w>0.?mix(1.-KP.w,1.,smoothstep(KP.z,KP.z*.25,length(p.xz-KP.xy))):1.;L+=th*sT*KC*KD.w*nl*2.*(1.-KA.w)*pool;}}}}
 ro=p+n*1.5e-3;if(b>1){float q=min(.95,max(.1,max(th.r,max(th.g,th.b))));if(r1()>q)break;th/=q;}}
if(on)acc+=vec4(min(L/al0,vec3(10)),1.);}
 o=acc;}`;
    // 抹匀：朝向、远近、颜色不一样的地方互不沾
    const FN=`#version 300 es
precision highp float;uniform sampler2D A,B,C;uniform float Q,Y;uniform int T;out vec4 o;const float k[3]=float[3](.375,.25,.0625);
void main(){ivec2 p=ivec2(gl_FragCoord.xy),m=textureSize(A,0)-1;vec4 c=texelFetch(A,p,0)*Q,n=texelFetch(B,p,0),a=texelFetch(C,p,0);const vec3 G=vec3(.3,.59,.11);float lc=dot(c.rgb,G),y0=Y*(a.a>.01?mix(.12,1.,(a.a-.5)*2.):1.);vec4 s=vec4(0);float w=0.;
 for(int y=-2;y<=2;y++)for(int x=-2;x<=2;x++){ivec2 q=clamp(p+ivec2(x,y)*T,ivec2(0),m);vec4 d=texelFetch(A,q,0)*Q,e=texelFetch(B,q,0),f=texelFetch(C,q,0);float g=k[abs(x)]*k[abs(y)];if((a.a>.01)!=(f.a>.01))continue;
  if(a.a>.01){g*=pow(max(dot(n.xyz,e.xyz),0.),40.)*exp(-abs(n.w-e.w)*300./float(T))*exp(-dot(abs(a.rgb-f.rgb),vec3(9.)))*exp(-abs(lc-dot(d.rgb,G))/y0);}else g*=exp(-abs(c.a-d.a)/(Y*.4));s+=d*g;w+=g;}
 o=s/w;}`;
    // 描边：每个像素再看几眼，看到哪样东西，就取旁边同一样东西的光
    const FE=LIB+`uniform sampler2D A,B;uniform float X;out vec4 o;
void main(){vec2 px=gl_FragCoord.xy;ivec2 ip=ivec2(px),m=textureSize(A,0)-1;vec4 s=vec4(0);
 for(int i=0;i<S;i++){vec2 j=fract(vec2(.5)+float(i)*vec2(.7548776662,.5698402910))-.5,q=px+j,uv=(q-R*.5)/R.y*2.;vec3 rd=normalize(D+(U*uv.x+Q*uv.y)*Z);float t;vec3 n;int id;sd=uint(ip.x)*1973u+uint(ip.y)*9277u|1u;r1();bool h=hit(E,rd,t,n,id,false,500.);
  bool on=h&&id>=0;vec3 al=vec3(1),gl;float a1,a2;if(on){vec3 n1=n;surf(id,E+rd*t,rd,n,al,a1,a2,gl);if(ob(id,4).w>.5)al=thru(E+rd*t,rd,n1,id);}float dz=t/length(E);vec4 l=vec4(0);float w=0.;
  for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ivec2 z=clamp(ivec2(floor(q*X))+ivec2(x,y),ivec2(0),m);vec4 b=texelFetch(B,z,0);bool o2=dot(b.xyz,b.xyz)>.1;vec2 e=vec2(z)+.5-q*X;float g=exp(-dot(e,e)*1.6)*(o2==on?1.:1e-6);if(on&&o2)g*=pow(max(dot(n,b.xyz),0.),24.)*exp(-abs(dz-b.w)*300.)+1e-5;l+=texelFetch(A,z,0)*g;w+=g;}
  l/=w;float fa=1.;if(on&&KF.y>0.&&n.y>.99){vec3 p=E+rd*t;if(p.y<.02)fa=1.-smoothstep(KF.x,KF.y,length(p.xz-KP.xy));}s+=on?vec4(l.rgb*max(al,vec3(.04)),1.)*fa:vec4(0,0,0,l.a);}
 o=s/float(S);}`;
    const FT=`#version 300 es
precision highp float;uniform sampler2D A;out vec4 o;void main(){vec4 c=texelFetch(A,ivec2(gl_FragCoord.xy),0);if(c.a<.002){o=vec4(0);return;}vec3 v=c.rgb/c.a;v=1.-exp(-1.22*v);v=pow(v,vec3(1./2.2));float l=dot(v,vec3(.3,.59,.11));v=clamp(mix(vec3(l),v,1.14),0.,1.);v=mix(v,v*v*(3.-2.*v),.28);o=vec4(v*c.a,c.a);}`;
    const VS=`#version 300 es
void main(){gl_Position=vec4(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.,0,1);}`;
    const prog=f=>{const p=g.createProgram();for(const [k,s] of [[g.VERTEX_SHADER,VS],[g.FRAGMENT_SHADER,f]]){const h=g.createShader(k);g.shaderSource(h,s);g.compileShader(h);if(!g.getShaderParameter(h,g.COMPILE_STATUS))throw Error("solid "+g.getShaderInfoLog(h));g.attachShader(p,h)}g.linkProgram(p);return p},pt=prog(FS),tm=prog(FT),dn=prog(FN),ed=prog(FE),at=(p,n)=>g.getUniformLocation(p,n);g.bindVertexArray(g.createVertexArray());
    const tex=()=>{const x=g.createTexture();g.bindTexture(g.TEXTURE_2D,x);for(const k of [g.TEXTURE_MIN_FILTER,g.TEXTURE_MAG_FILTER])g.texParameteri(g.TEXTURE_2D,k,g.NEAREST);return x},list=tex();g.texStorage2D(g.TEXTURE_2D,1,g.RGBA32F,COL,MAX+GR);const fb=g.createFramebuffer();const f2=g.createFramebuffer();let sum=null,sw=0,sh=0,aux=[],pp=[];
    const lin=v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4,rgb=h=>{h=String(h).replace(/^#?([\da-f])([\da-f])([\da-f])$/i,"#$1$1$2$2$3$3");const m=/^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(h);if(!m)throw Error("颜色写成 #rrggbb，现在是 "+h);return m.slice(1).map(v=>lin(parseInt(v,16)/255))};
    const inkTex=g.createTexture();g.bindTexture(g.TEXTURE_2D_ARRAY,inkTex);g.texStorage3D(g.TEXTURE_2D_ARRAY,Math.log2(TW)+1,g.R8,TW,TH,TL);g.texParameteri(g.TEXTURE_2D_ARRAY,g.TEXTURE_MIN_FILTER,g.LINEAR_MIPMAP_LINEAR);for(const k of [g.TEXTURE_WRAP_S,g.TEXTURE_WRAP_T])g.texParameteri(g.TEXTURE_2D_ARRAY,k,g.CLAMP_TO_EDGE);
    const PW=1024,PL=12,picTex=g.createTexture();let picReady=false,picDirty=false;const pics=new Map(),pg=document.createElement("canvas");pg.width=pg.height=PW;const px2=pg.getContext("2d");
    const pic=src=>{if(!picReady){g.activeTexture(g.TEXTURE6);g.bindTexture(g.TEXTURE_2D_ARRAY,picTex);g.texStorage3D(g.TEXTURE_2D_ARRAY,Math.log2(PW)+1,g.SRGB8_ALPHA8,PW,PW,PL);g.texParameteri(g.TEXTURE_2D_ARRAY,g.TEXTURE_MIN_FILTER,g.LINEAR_MIPMAP_LINEAR);for(const k of [g.TEXTURE_WRAP_S,g.TEXTURE_WRAP_T])g.texParameteri(g.TEXTURE_2D_ARRAY,k,g.CLAMP_TO_EDGE);picReady=true}
      let o=pics.get(src);const w=src.videoWidth||src.naturalWidth||src.width,h=src.videoHeight||src.naturalHeight||src.height,stamp=(src.currentTime??0)+"|"+(src.src??"")+"|"+(src.dataset?.v??"");if(!w)return null;if(o?.stamp===stamp)return o;if(!o){if(pics.size>=PL)throw Error("一个画面里最多贴 "+PL+" 张图");o={lay:pics.size};pics.set(src,o)}o.stamp=stamp;o.ratio=w/h;
      px2.clearRect(0,0,PW,PW);px2.imageSmoothingQuality="high";px2.drawImage(src,0,0,PW,PW);g.activeTexture(g.TEXTURE6);g.bindTexture(g.TEXTURE_2D_ARRAY,picTex);g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL,false);g.texSubImage3D(g.TEXTURE_2D_ARRAY,0,0,0,o.lay,PW,PW,1,g.RGBA,g.UNSIGNED_BYTE,pg);picDirty=true;return o};
    const page=document.createElement("canvas"),px=page.getContext("2d",{willReadFrequently:true}),inks=new Map();page.width=TW;page.height=TH;let turn=0,dirty=false;
    const ink=(text,weight,font)=>{const key=text+"|"+weight+"|"+font,got=inks.get(key);if(got){got.used=turn;return got}
      let lay=inks.size;if(lay>=TL){const [k,o]=[...inks].sort((a,b)=>a[1].used-b[1].used)[0];if(o.used===turn)throw Error("一个画面里最多印 "+TL+" 段不同的字");lay=o.lay;inks.delete(k)}
      px.clearRect(0,0,TW,TH);let fs=TH*.80;px.font=`${weight} ${fs}px ${font}`;const m=px.measureText(text),k=Math.min(1,TW*.96/m.width);fs*=k;px.font=`${weight} ${fs}px ${font}`;px.textAlign="center";px.textBaseline="alphabetic";px.fillStyle="#fff";const q=px.measureText("国");px.fillText(text,TW/2,TH/2+(q.actualBoundingBoxAscent-q.actualBoundingBoxDescent)/2);
      const a=px.getImageData(0,0,TW,TH).data,b=new Uint8Array(TW*TH);for(let i=0;i<b.length;i++)b[i]=a[i*4+3];g.activeTexture(g.TEXTURE0);g.bindTexture(g.TEXTURE_2D_ARRAY,inkTex);g.pixelStorei(g.UNPACK_ALIGNMENT,1);g.texSubImage3D(g.TEXTURE_2D_ARRAY,0,0,0,lay,TW,TH,1,g.RED,g.UNSIGNED_BYTE,b);dirty=true;const o={lay,used:turn,em:fs/TH,wide:m.width*k/fs};inks.set(key,o);return o};
    const quat=([x,y,z])=>{const c=Math.cos,s=Math.sin,a=x/2,b=y/2,d=z/2;return [s(a)*c(b)*c(d)-c(a)*s(b)*s(d),c(a)*s(b)*c(d)+s(a)*c(b)*s(d),c(a)*c(b)*s(d)-s(a)*s(b)*c(d),c(a)*c(b)*c(d)+s(a)*s(b)*s(d)]};
    return {draw(items,eye,w,h,n,contact){
      if(items.length>MAX)throw Error("一件东西最多用 "+MAX+" 块拼，现在 "+items.length);const d=new Float32Array((MAX+GR)*COL*4),groups=[];turn++;
      const box=m=>{const [x,y,z,w]=m.q??quat(m.turn),s=m.half,h=m.kind===0?[s[0],s[0],s[0]]:m.kind===4?[s[0],s[1]+s[0],s[0]]:m.kind>4?[Math.max(s[0],s[2]),s[1],Math.max(s[0],s[2])]:s,R=[[1-2*(y*y+z*z),2*(x*y-z*w),2*(x*z+y*w)],[2*(x*y+z*w),1-2*(x*x+z*z),2*(y*z-x*w)],[2*(x*z-y*w),2*(y*z+x*w),1-2*(x*x+y*y)]],e=R.map(r=>Math.abs(r[0])*h[0]+Math.abs(r[1])*h[1]+Math.abs(r[2])*h[2]+1e-3);return {m,lo:m.at.map((v,i)=>v-e[i]),hi:m.at.map((v,i)=>v+e[i])}};
      const split=l=>{const lo=[0,1,2].map(i=>Math.min(...l.map(b=>b.lo[i]))),hi=[0,1,2].map(i=>Math.max(...l.map(b=>b.hi[i])));if(l.length<=5){groups.push({l,lo,hi});return}const c=b=>i=>b.lo[i]+b.hi[i],wide=[0,1,2].map(i=>Math.max(...l.map(b=>c(b)(i)))-Math.min(...l.map(b=>c(b)(i)))),a=wide.indexOf(Math.max(...wide));l.sort((p,q)=>c(p)(a)-c(q)(a));const n=l.length>>1;split(l.slice(0,n));split(l.slice(n))};
      if(items.length)split(items.map(box));let from=0;items=groups.flatMap((q,k)=>{d.set([...q.lo,from,...q.hi,q.l.length],(MAX+k)*COL*4);from+=q.l.length;return q.l.map(b=>b.m)});
      items.forEach((m,i)=>{const a=MAT[m.material];if(!a)throw Error("没有这种材质 "+m.material+"，有 "+Object.keys(MAT).join("、"));let im;const s=m.half,k=m.warm,reach=m.kind===0?s[0]:m.kind===1?Math.hypot(...s):m.kind===4?s[1]+s[0]:Math.hypot(Math.max(s[0],s[2]),s[1]);
        const c=m.print&&m.print.text?m.print:null,o=c&&ink(c.text,c.weight??700,c.font??'"Helvetica Neue","PingFang SC",sans-serif');
        d.set([...m.at,m.kind,...(m.q??quat(m.turn)),...s,reach,...rgb(m.color??TINT[m.material]),m.rough??a[0],m.round,a[1],a[2],a[3]??0,...(k?[...k.at,k.r]:[0,0,0,0]),...rgb(k?.color??"#ff6a2b"),a[3]?m.thick??.6:k?.k??1,...(m.picture&&(im=pic(m.picture.src))?[im.lay,m.picture.on==="top"?0:1,m.picture.x??0,m.picture.y??0,m.picture.w/2,m.picture.h/2,1,0,m.picture.glow??0,m.picture.rough??.5,0,2]:c?[o.lay,c.on==="front"?1:0,c.x??0,c.y??0,c.size/o.em*TW/TH/2,c.size/o.em/2,1,0,...rgb(c.color??"#ffffff"),1]:new Array(12).fill(0))],i*COL*4)});
      if(cv.width!==w||cv.height!==h){cv.width=w;cv.height=h}const lw=slow?Math.ceil(w/2):w,lh=slow?Math.ceil(h/2):h;if(sw!==w||sh!==h){for(const x of [sum,...aux,...pp])if(x)g.deleteTexture(x);const mk=(k,a=lw,b=lh)=>{const x=tex();g.texStorage2D(g.TEXTURE_2D,1,k,a,b);return x};sum=mk(g.RGBA16F);aux=[mk(g.RGBA16F),mk(g.RGBA16F)];pp=[mk(g.RGBA16F),mk(g.RGBA16F),mk(g.RGBA16F,w,h)];g.bindFramebuffer(g.FRAMEBUFFER,fb);[sum,...aux].forEach((x,k)=>g.framebufferTexture2D(g.FRAMEBUFFER,g.COLOR_ATTACHMENT0+k,g.TEXTURE_2D,x,0));sw=w;sh=h}
      const nrm=a=>{const l=Math.hypot(...a);return a.map(v=>v/l)},crs=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],dir=nrm(eye.to.map((v,i)=>v-eye.from[i])),rt=nrm(crs(dir,[0,1,0])),up=crs(rt,dir);
      const W=slow?Math.ceil(w/2):w,H=slow?Math.ceil(h/2):h;
      const bind=(u,x,p,n)=>{g.activeTexture(g.TEXTURE0+u);g.bindTexture(g.TEXTURE_2D,x);g.uniform1i(at(p,n),u)},into=x=>{g.bindFramebuffer(g.FRAMEBUFFER,x?f2:null);if(x)g.framebufferTexture2D(g.FRAMEBUFFER,g.COLOR_ATTACHMENT0,g.TEXTURE_2D,x,0)},all=()=>g.drawArrays(g.TRIANGLES,0,3);
      const look=(p,S,w=W,h=H)=>{g.useProgram(p);g.activeTexture(g.TEXTURE5);g.bindTexture(g.TEXTURE_2D_ARRAY,inkTex);g.uniform1i(at(p,"INK"),5);if(picReady){g.activeTexture(g.TEXTURE6);g.bindTexture(g.TEXTURE_2D_ARRAY,picTex)}g.uniform1i(at(p,"PIC"),6);{const q=eye.light,d=q?nrm(q.from):[0,1,0];g.uniform4f(at(p,"KD"),...d,q?.power??0);g.uniform4f(at(p,"KA"),q?.low??.3,q?.high??.7,q?.strip??1.2,1-(q?.size??.03));g.uniform3f(at(p,"KC"),...(q?rgb(q.color??"#ffffff"):[0,0,0]));g.uniform2f(at(p,"KF"),...(q?.fade??[0,0]));g.uniform4f(at(p,"KP"),...(q?.pool??[0,0,0,0]))}bind(0,list,p,"O");g.uniform1i(at(p,"N"),groups.length);g.uniform2f(at(p,"R"),w,h);g.uniform3f(at(p,"E"),...eye.from);g.uniform3f(at(p,"D"),...dir);g.uniform3f(at(p,"U"),...rt);g.uniform3f(at(p,"Q"),...up);g.uniform1f(at(p,"Z"),Math.tan(eye.zoom*Math.PI/360));g.uniform1f(at(p,"C"),contact);g.uniform1i(at(p,"S"),S)};
      if(picDirty){g.activeTexture(g.TEXTURE6);g.bindTexture(g.TEXTURE_2D_ARRAY,picTex);g.generateMipmap(g.TEXTURE_2D_ARRAY);picDirty=false}if(dirty){g.activeTexture(g.TEXTURE5);g.bindTexture(g.TEXTURE_2D_ARRAY,inkTex);g.generateMipmap(g.TEXTURE_2D_ARRAY);dirty=false}
      g.viewport(0,0,W,H);g.activeTexture(g.TEXTURE0);g.bindTexture(g.TEXTURE_2D,list);g.texSubImage2D(g.TEXTURE_2D,0,0,0,COL,MAX+GR,g.RGBA,g.FLOAT,d);
      if(slow)n=Math.min(n,8);const each=4,pass=Math.ceil(n/each);look(pt,each);g.bindFramebuffer(g.FRAMEBUFFER,fb);const on=[0,1,2].map(k=>g.COLOR_ATTACHMENT0+k);g.drawBuffers(on);g.clearColor(0,0,0,0);g.clear(g.COLOR_BUFFER_BIT);
      // 朝向和颜色每遍都一样，第一遍记下就够，后面只累加光
      for(let i=0;i<pass;i++){g.uniform1i(at(pt,"F"),i);if(i===1){g.drawBuffers([on[0],g.NONE,g.NONE]);g.enable(g.BLEND);g.blendFunc(g.ONE,g.ONE)}all();if(i%4===3)g.flush()}g.disable(g.BLEND);
      let src=sum,q=1/(pass*each);g.useProgram(dn);[[1,3],[2,1.2],[4,.5],[8,.25],[16,.14],[32,.09]].forEach(([T,Y],k)=>{const dst=pp[k%2];into(dst);bind(0,src,dn,"A");bind(1,aux[0],dn,"B");bind(2,aux[1],dn,"C");g.uniform1f(at(dn,"Q"),q);g.uniform1f(at(dn,"Y"),Y*(n>64?Math.sqrt(64/n):Math.max(1,Math.sqrt(16/n))));g.uniform1i(at(dn,"T"),T);all();src=dst;q=1});
      const dst=pp[2];g.viewport(0,0,w,h);look(ed,slow?4:8,w,h);g.uniform1f(at(ed,"X"),W/w);into(dst);bind(1,src,ed,"A");bind(2,aux[0],ed,"B");all();
      g.useProgram(tm);into(null);bind(0,dst,tm,"A");all();g.activeTexture(g.TEXTURE0);g.finish();return cv}};
  })();
  // 一件真材质的东西，透明底，直接摆在画布上。单位随意，y 向上，地面在 y=0。不动就只算一次，拖来拖去不花时间。
  // const D=S.solid(paper.el,{x,y,w,h}); D.add("block",{size:[宽,高,深],at:[x,y,z],color:"#c98a4b",material:"wood"}); D.camera({…}); D.render()
  function solid(host=document.body,{x=0,y=0,w=800,h=600,samples=16,contact=.34,scale=1}={}){
    const el=document.createElement("canvas");el.width=Math.round(w*scale);el.height=Math.round(h*scale);Object.assign(el.style,{position:"absolute",left:x+"px",top:y+"px",width:w+"px",height:h+"px"});host.append(el);
    const items=[],kinds={ball:0,block:1,rod:3,stick:4,cone:5,taper:6},c2=el.getContext("2d");let eye={from:[3,2,6],to:[0,.5,0],zoom:24},seen="";
    const D={el,items,
      // ball 半径；block 宽高深；rod 半径和高；stick 从 from 到 to 的圆棍，r 是半径；taper 是上下粗细不同的筒，cone 一样但两头是圆的，都写 [下半径,高,上半径]
      add(shape,{at=[0,0,0],size=1,turn=[0,0,0],from,to,r=.03,round,material="clay",color,warm,...o}={}){
        let s=[].concat(size),q=null;if(shape==="ball")s=[s[0],s[0],s[0]];else if(shape==="block"){if(s.length<3)s=[s[0],s[0],s[0]];s=s.map(v=>v/2);round??=Math.min(...s)*.25}else if(shape==="rod"){s=[s[0],s[1]/2,s[0]];round??=Math.min(s[0],s[1])*.2}else if(shape==="cone"||shape==="taper"){s=[s[0],s[1]/2,s[2]];round??=.02}
        else if(shape==="stick"){const d=to.map((v,i)=>v-from[i]),L=Math.hypot(...d)||1e-6,n=d.map(v=>v/L);at=from.map((v,i)=>(v+to[i])/2);s=[r,L/2,r];const a=[n[2],0,-n[0]],m=Math.hypot(...a,1+n[1]);q=n[1]<-.9999?[1,0,0,0]:[a[0]/m,0,a[2]/m,(1+n[1])/m]}
        if(!(shape in kinds))throw Error("S.solid 没有这种形状 "+shape+"，有 "+Object.keys(kinds).join("、"));
        const m={kind:kinds[shape],at:[...at],turn:[...turn],q,half:s,round:round??0,material,color,warm,show:true,...o};items.push(m);return m},
      // 弯的管子：给几个点，连成顺的。椅子扶手、把手、电线都用它
      tube(points,o={}){const P=i=>points[clamp(i,0,points.length-1)],out=[],n=o.steps??6;for(let i=0;i<points.length-1;i++)for(let k=0;k<n;k++)out.push([0,1,2].map(a=>{const t=k/n,[p,q,r,s]=[P(i-1)[a],P(i)[a],P(i+1)[a],P(i+2)[a]];return .5*(2*q+(r-p)*t+(2*p-5*q+4*r-s)*t*t+(3*q-p-3*r+s)*t*t*t)}));out.push(points.at(-1));return out.slice(1).map((p,i)=>D.add("stick",{from:out[i],to:p,...o}))},
      // 把字印在一块东西的顶面或正面，会跟着它转、被别的东西挡住。x、y 从那一面的中心量，size 是字高。返回的 text、color 随时能改
      print(m,text,{on="top",x=0,y=0,size=.6,color="#ffffff",weight=700,font}={}){m.print={text:String(text),on,x,y:on==="front"?-y:y,size,color,weight,font};return m.print},
      camera(o){eye={...eye,...o};return D},
      // 空间里的一点落在画面哪里，按这张图的像素算；字和线要贴住物件时用
      project([a,b,c]){const sub=eye.to.map((v,i)=>v-eye.from[i]),l=Math.hypot(...sub),f=sub.map(v=>v/l),k=Math.hypot(f[0],f[2])||1e-6,r=[-f[2]/k,0,f[0]/k],u=[r[1]*f[2]-r[2]*f[1],r[2]*f[0]-r[0]*f[2],r[0]*f[1]-r[1]*f[0]],p=[a,b,c].map((v,i)=>v-eye.from[i]),dot=(m,n)=>m[0]*n[0]+m[1]*n[1]+m[2]*n[2],z=dot(p,f),q=h/2/Math.tan(eye.zoom*Math.PI/360)/z;return [w/2+dot(p,r)*q,h/2-dot(p,u)*q,z]},
      render(n=samples){const key=JSON.stringify([items,eye,n],(k,v)=>v?.nodeType?[v.src??"",v.currentTime??0,v.dataset?.v??"",v.complete]:v);if(key===seen)return D;seen=key;const same=key+el.width+'x'+el.height+contact,old=drawn.get(same);if(old){c2.clearRect(0,0,el.width,el.height);c2.drawImage(old,0,0);return D}const pic=tracer().draw(items.filter(m=>m.show),eye,el.width,el.height,window.__OIL_MEASURE_DOM__?4:n,contact);c2.clearRect(0,0,el.width,el.height);c2.drawImage(pic,0,0);if(el.width*el.height<6e5){if(drawn.size>60)drawn.delete(drawn.keys().next().value);drawn.set(same,el.cloneNode());drawn.get(same).getContext('2d').drawImage(el,0,0)}return D}};
    return D;
  }
  (root.OilKit||={}).solid=solid;
})(typeof window==="undefined"?globalThis:window);

;
// ---- things.js ----
// 画好的日常东西。讲到钥匙就看见钥匙，不用拿写着“钥匙”的卡片代替。
// OilKit.thing("key", {id:"key", x:300, y:200, w:260 或 "30%", color:"#f2b233", into:"#world"})  也认中文名字，返回一个 <svg>
// 会动的零件带 class，F.pose("#box .lid-l", …) 就能单独动它：盒盖、信封口、门扇、表针、电量。
(function (global) {
  const OilKit = global.OilKit, INK = "#232833", STEEL = "#c3cad5", mix = (c, k, w) => `color-mix(in srgb,${c} ${k}%,${w})`;
  // c 本色，d 暗面，l 亮面。光从左上来，没有描边
  const R = (x, y, w, h, r, f, more = "") => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${f}" ${more}/>`, C = (x, y, r, f, more = "") => `<circle cx="${x}" cy="${y}" r="${r}" fill="${f}" ${more}/>`, P = (d, f, more = "") => `<path d="${d}" fill="${f}" ${more}/>`, L = (d, s, w, more = "") => `<path d="${d}" fill="none" stroke="${s}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" ${more}/>`, G = (c, s) => `<g class="${c}">${s}</g>`;
  const T = {
    key: ["钥匙", "#f2b233", 200, 200, ({ c, d, l }) => `<g transform="rotate(-38 100 100)">` + P("M88 92H188V108H176V126H160V108H148V120H134V108H88Z", d) + R(88, 90, 100, 12, 3, c) + `<circle cx="56" cy="100" r="30" fill="none" stroke="${d}" stroke-width="29"/><circle cx="54" cy="97" r="29" fill="none" stroke="${c}" stroke-width="27"/>` + L("M20 88A36 36 0 0 1 46 63", l, 6) + "</g>"],
    headphones: ["耳机 耳麦", "#2f9e78", 200, 200, ({ c, d, l }) => L("M36 122V100A64 64 0 0 1 164 100V122", d, 18) + L("M36 116V98A64 64 0 0 1 164 98V116", c, 14) + L("M52 74A58 58 0 0 1 92 46", l, 6) + R(18, 104, 40, 70, 18, d) + R(142, 104, 40, 70, 18, d) + R(46, 98, 24, 82, 12, INK) + R(130, 98, 24, 82, 12, INK) + R(20, 106, 24, 60, 12, c) + R(156, 106, 24, 60, 12, c)],
    earbuds: ["耳塞 无线耳机", "#ffffff", 200, 200, ({ d }) => R(30, 72, 140, 104, 40, "#d4dae3") + R(30, 68, 140, 100, 40, "#f5f7fa") + L("M34 108H166", "#c3cad5", 4) + C(100, 132, 5, "#35c46b") + G("bud-l", C(66, 52, 21, "#e9edf2") + R(58, 54, 15, 44, 7, "#dfe4eb") + C(60, 50, 9, INK)) + G("bud-r", C(134, 52, 21, "#e9edf2") + R(127, 54, 15, 44, 7, "#dfe4eb") + C(140, 50, 9, INK))],
    charger: ["充电器 充电头 插头", "#f4f6f9", 200, 200, ({ c, d }) => R(66, 14, 13, 40, 4, STEEL) + R(121, 14, 13, 40, 4, STEEL) + R(40, 44, 120, 96, 24, "#cbd2dc") + R(40, 42, 120, 90, 24, c) + P("M107 60L82 94H99L92 118L119 82H101Z", "#35c46b") + L("M100 140V158C100 182 60 172 60 190", "#aeb7c4", 11)],
    phone: ["手机 电话", "#3a7bff", 130, 240, ({ c, l }) => R(6, 4, 118, 232, 25, "#10131a") + R(13, 11, 104, 218, 19, c) + G("screen", R(13, 11, 104, 90, 19, l, 'opacity=".55"') + R(27, 126, 76, 34, 12, "#fff", 'opacity=".92"') + R(27, 170, 50, 34, 12, "#fff", 'opacity=".6"')) + R(47, 18, 36, 11, 5.5, "#10131a")],
    laptop: ["电脑 笔记本电脑", "#dfe5ee", 280, 190, ({ c }) => R(38, 10, 204, 138, 13, "#161a22") + G("screen", R(47, 19, 186, 118, 6, "#f7f9fc") + R(62, 36, 80, 12, 6, "#3a7bff") + R(62, 60, 152, 9, 4.5, "#d3dae4") + R(62, 78, 134, 9, 4.5, "#d3dae4") + R(62, 96, 146, 9, 4.5, "#d3dae4")) + P("M12 148H268L258 172Q256 176 250 176H30Q24 176 22 172Z", "#aab4c2") + R(8, 146, 264, 14, 6, c) + R(112, 146, 56, 7, 3.5, "#b9c2cf")],
    bag: ["包 书包 布包 袋子 背包", "#2f5fd0", 200, 220, ({ c, d, l }) => L("M66 78V54A34 34 0 0 1 134 54V78", d, 13, 'class="strap"') + P("M24 72H176L190 196Q191 212 175 212H25Q9 212 10 196Z", d) + P("M24 70H176L186 188Q187 202 172 202H28Q13 202 14 188Z", c) + P("M24 70H176L178 92H22Z", l) + R(54, 120, 92, 62, 12, d) + R(54, 116, 92, 60, 12, mix(c, 88, "#fff")) + L("M66 132H134", d, 5)],
    tray: ["托盘 盘子 收纳盘", "#c98a52", 280, 110, ({ c, d, l }) => `<ellipse cx="140" cy="64" rx="134" ry="42" fill="${d}"/><ellipse cx="140" cy="54" rx="134" ry="42" fill="${c}"/><ellipse cx="140" cy="54" rx="114" ry="32" fill="${d}"/><ellipse cx="140" cy="58" rx="112" ry="29" fill="${l}"/>`],
    door: ["门 大门 门口 出门", "#c8452f", 180, 300, ({ c, d, l }) => R(0, 0, 180, 300, 6, "#e9dcc9") + R(14, 14, 152, 286, 2, "#8fd0ee") + P("M14 220Q60 190 100 214T166 204V300H14Z", "#7cc576") + G("leaf", R(14, 14, 152, 286, 2, c) + R(34, 36, 112, 96, 6, d) + R(38, 42, 108, 90, 5, mix(c, 90, "#fff")) + R(34, 160, 112, 112, 6, d) + R(38, 166, 108, 106, 5, mix(c, 90, "#fff")) + C(146, 150, 10, "#f2c14e") + C(143, 147, 4, "#fff3cf"))],
    cup: ["杯子 咖啡 茶 水杯", "#f4efe6", 200, 190, ({ c, d }) => L("M146 74H164A24 24 0 0 1 164 124H142", d, 14) + P("M34 54H152L142 154Q140 170 124 170H62Q46 170 44 154Z", d) + P("M34 54H138L128 152Q126 168 112 168H62Q46 168 44 154Z", c) + `<ellipse cx="93" cy="54" rx="59" ry="17" fill="${d}"/><ellipse cx="93" cy="55" rx="51" ry="12" fill="#5b3420"/>` + G("steam", L("M74 30Q64 20 74 8M106 30Q96 20 106 8", "#b8c0cc", 6))],
    book: ["书 书本 笔记本 本子", "#e0573e", 190, 220, ({ c, d, l }) => R(18, 14, 154, 196, 12, d) + R(28, 20, 146, 182, 6, "#f7f2e7") + L("M170 34V196M164 34V200", "#ddd4c1", 2) + G("cover", R(16, 10, 146, 194, 10, c) + R(16, 10, 22, 194, 8, d) + R(60, 46, 80, 13, 6.5, "#fff", 'opacity=".9"') + R(60, 70, 54, 9, 4.5, "#fff", 'opacity=".55"'))],
    doc: ["文档 文件 纸 合同 稿子 表格", "#ffffff", 170, 220, ({ c }) => P("M16 8H118L160 50V204Q160 212 152 212H16Q8 212 8 204V16Q8 8 16 8Z", "#c9d1dc") + P("M14 4H116L156 44V200Q156 208 148 208H14Q6 208 6 200V12Q6 4 14 4Z", c, `stroke="#d3dae4" stroke-width="2"`) + P("M116 4L156 44H124Q116 44 116 36Z", "#dbe1ea") + G("lines", R(28, 66, 74, 13, 6.5, "#3a7bff") + [96, 118, 140, 162].map((y, i) => R(28, y, [106, 92, 106, 62][i], 9, 4.5, "#ccd4df")).join(""))],
    folder: ["文件夹 目录", "#f5b83d", 230, 180, ({ c, d, l }) => P("M10 24Q10 12 22 12H84L104 34H208Q220 34 220 46V160Q220 170 210 170H20Q10 170 10 160Z", d) + R(28, 30, 172, 100, 6, "#fff") + G("flap", P("M10 62Q10 54 18 54H212Q220 54 220 62V160Q220 170 210 170H20Q10 170 10 160Z", c) + L("M20 62H208", l, 5))],
    envelope: ["信封 信 邮件 消息", "#f7e3c0", 230, 165, ({ c, d, l }) => R(6, 8, 218, 152, 13, d) + G("letter", R(34, 34, 162, 100, 6, "#fff") + R(52, 50, 80, 10, 5, "#3a7bff") + R(52, 68, 124, 8, 4, "#d3dae4")) + P("M6 26L115 104L224 26V148Q224 160 212 160H18Q6 160 6 148Z", c) + P("M10 156L96 90M220 156L134 90", "none", `stroke="${d}" stroke-width="4"`) + G("flap", P("M12 8H218Q224 12 220 20L126 102Q115 111 104 102L10 20Q6 12 12 8Z", l) + C(115, 92, 15, "#dc4a3d"))],
    box: ["箱子 盒子 快递 纸箱 包裹", "#cf9a5f", 220, 200, ({ c, d, l }) => P("M110 74L206 50V150L110 188Z", d) + P("M110 74L14 50V150L110 188Z", c) + P("M14 50L110 28L206 50L110 74Z", mix(d, 70, "#000")) + G("lid-l", P("M14 50L110 28V52L110 74Z", l)) + G("lid-r", P("M206 50L110 28V74Z", mix(c, 86, "#fff"))) + P("M52 60L68 64V104L60 98L52 100Z", "#f3e2c6", 'opacity=".85"')],
    clock: ["钟 闹钟 时间 时钟 手表", "#e8503a", 200, 210, ({ c, d }) => L("M58 176L42 198M142 176L158 198", d, 13) + C(48, 36, 23, d) + C(152, 36, 23, d) + C(100, 110, 84, d) + C(100, 107, 82, c) + C(100, 107, 66, "#fff") + [0, 90, 180, 270].map(a => `<rect x="97" y="48" width="6" height="13" rx="3" fill="#b5bfcc" transform="rotate(${a} 100 107)"/>`).join("") + G("hour", L("M100 107L74 90", INK, 9)) + G("minute", L("M100 107V60", INK, 7)) + C(100, 107, 7, c)],
    coin: ["硬币 钱 金币 费用 价格", "#f4b92e", 200, 200, ({ c, d, l }) => C(104, 104, 86, d) + C(98, 98, 86, c) + C(98, 98, 68, d) + C(100, 101, 66, mix(c, 90, "#fff")) + L("M74 62L99 96L124 62M99 96V142M77 104H121M77 122H121", d, 11) + L("M30 74A74 74 0 0 1 70 30", l, 8)],
    wallet: ["钱包 工资", "#7a4a34", 220, 170, ({ c, d, l }) => G("cash", R(34, 10, 140, 80, 8, "#5fb67c") + C(104, 48, 20, "#8fd3a6")) + R(8, 36, 204, 126, 20, d) + R(8, 34, 204, 118, 20, c) + L("M24 50H196", l, 4, 'stroke-dasharray="10 9"') + R(142, 76, 76, 44, 16, d) + R(142, 73, 74, 42, 16, l) + C(166, 94, 9, "#f2c14e")],
    calendar: ["日历 日期 日程 计划", "#e5493c", 200, 210, ({ c, d }) => R(10, 26, 180, 178, 20, "#c9d1dc") + R(10, 22, 180, 174, 20, "#fff") + P("M10 72V42Q10 22 30 22H170Q190 22 190 42V72Z", c) + R(50, 8, 14, 34, 7, INK) + R(136, 8, 14, 34, 7, INK) + G("days", [0, 1, 2].flatMap(j => [0, 1, 2, 3].map(i => R(30 + i * 38, 90 + j * 34, 26, 22, 6, i === 2 && j === 1 ? c : "#e1e6ed"))).join(""))],
    lock: ["锁 密码 安全", "#f0b02e", 170, 210, ({ c, d, l }) => G("shackle", L("M46 98V64A39 39 0 0 1 124 64V98", "#8d98a8", 18) + L("M46 96V64A39 39 0 0 1 84 26", "#c3cad5", 9)) + R(12, 90, 146, 114, 23, d) + R(12, 88, 146, 106, 23, c) + C(85, 132, 14, INK) + R(79, 136, 12, 34, 6, INK) + L("M30 106H92", l, 7)],
    battery: ["电池 电量 充电", "#35c46b", 230, 120, ({ c, l }) => R(212, 40, 14, 40, 6, INK) + R(4, 10, 206, 100, 24, INK) + R(14, 20, 186, 80, 16, "#eef1f5") + G("level", R(20, 26, 174, 68, 11, c) + R(28, 33, 156, 13, 6.5, l))],
    umbrella: ["雨伞 伞 下雨", "#3a7bff", 220, 220, ({ c, d, l }) => L("M110 96V182A19 19 0 0 0 148 182", "#7a4a34", 11) + P("M10 112A100 94 0 0 1 210 112Q194 94 176 112Q143 90 110 112Q77 90 44 112Q26 94 10 112Z", d) + P("M10 112A100 94 0 0 1 110 18Q58 58 44 112Q26 94 10 112Z", l) + P("M44 112Q58 58 110 18Q162 58 176 112Q143 90 110 112Q77 90 44 112Z", c) + R(106, 6, 8, 16, 4, "#7a4a34")],
    camera: ["相机 拍照 摄影", "#2b303b", 230, 180, ({ c, l }) => P("M76 36L88 14H142L154 36Z", c) + R(8, 32, 214, 138, 21, mix(c, 80, "#000")) + R(8, 32, 214, 128, 21, c) + R(8, 62, 214, 58, 0, mix(c, 82, "#fff")) + C(115, 98, 52, "#d5dbe4") + C(115, 98, 43, "#0f1218") + C(115, 98, 28, "#2d4f8f") + C(103, 86, 10, "#a9c6ff") + R(178, 44, 26, 13, 5, "#ffd25e") + R(28, 20, 34, 14, 6, "#e5493c", 'class="button"')],
    bin: ["垃圾桶 回收站 删除", "#8c99ab", 180, 220, ({ c, d, l }) => P("M28 62H152L142 200Q141 212 129 212H51Q39 212 38 200Z", d) + P("M28 62H140L131 198Q130 210 118 210H51Q39 210 38 198Z", c) + L("M66 88L70 184M92 88V184M118 88L114 184", d, 8) + G("lid", R(14, 38, 152, 24, 11, d) + R(14, 34, 152, 22, 11, l) + L("M70 34V24Q70 16 78 16H102Q110 16 110 24V34", d, 9))],
    chat: ["对话 聊天 气泡 说话", "#3a7bff", 220, 180, ({ c, l }) => P("M34 10H186Q212 10 212 36V106Q212 132 186 132H92L50 170V132H34Q8 132 8 106V36Q8 10 34 10Z", c) + G("lines", R(38, 44, 144, 15, 7.5, "#fff") + R(38, 78, 92, 15, 7.5, "#fff", 'opacity=".6"'))],
    photo: ["照片 图片 相片 壁纸", "#8fd0ee", 230, 190, ({ c }) => R(6, 8, 218, 178, 9, "#c9d1dc") + R(6, 4, 218, 174, 9, "#fff", `stroke="#d3dae4" stroke-width="2"`) + R(20, 18, 190, 134, 3, c) + C(162, 52, 18, "#ffd25e") + P("M20 152V122L76 70L128 122L154 98L210 142V152Z", "#4f9d69") + P("M20 152V136L76 84L142 152Z", "#3c8457")],
    house: ["房子 家 房间 屋子", "#f3e3c8", 220, 210, ({ c, d }) => R(150, 24, 24, 50, 3, "#9a4b3a") + P("M30 96H190V200H30Z", c) + P("M150 96H190V200H150Z", d) + P("M110 10L212 104H8Z", "#d0573f") + P("M110 10L212 104H182L110 40Z", "#a8412e") + R(88, 132, 44, 68, 4, "#7a4a34") + C(122, 168, 4, "#f2c14e") + R(46, 122, 30, 30, 4, "#8fd0ee") + R(146, 122, 30, 30, 4, "#6fb4d6")],
    car: ["车 汽车 开车", "#e5493c", 270, 140, ({ c, d, l }) => P("M66 62L92 20Q96 12 106 12H168Q176 12 182 18L216 62Z", d) + P("M84 60L104 26H132V60ZM142 60V26H166L194 60Z", "#bfe3f5") + P("M10 78Q10 60 28 60H222Q260 62 262 88V108H10Z", c) + L("M24 72H180", l, 6) + R(8, 98, 256, 14, 7, d) + [68, 206].map(x => C(x, 108, 26, INK) + C(x, 108, 12, STEEL)).join("") + R(246, 78, 16, 12, 5, "#ffe39a")],
  };
  const find = name => { const q = String(name).trim(); return T[q] ? q : Object.keys(T).find(k => T[k][0].split(" ").includes(q)) };
  let count = 0;
  function thing(name, { id, x, y, w, color, into, className } = {}) {
    const key = find(name); if (!key) throw new Error(`没有画好的「${name}」。有 ${Object.values(T).map(v => v[0].split(" ")[0]).join("、")}。别的自己用 SVG 画，或者用照片抠图`);
    const [, base, W, H, draw] = T[key], c = color ?? base, e = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    e.setAttribute("viewBox", `0 0 ${W} ${H}`); e.dataset.thing = key; e.setAttribute("aria-label", key); if (id) e.id = id; if (className) e.setAttribute("class", className);
    const u = v => typeof v === "number" ? v + "px" : v; Object.assign(e.style, { overflow: "visible", display: "block", width: u(w ?? 300), height: "auto", aspectRatio: `${W}/${H}`, ...(x !== undefined || y !== undefined ? { position: "absolute", left: u(x ?? 0), top: u(y ?? 0) } : {}) });
    e.innerHTML = draw({ c, d: mix(c, 78, "#1b1430"), l: mix(c, 66, "#fff") }); count++;
    if (into) { const p = into.nodeType ? into : into.el ?? document.querySelector(into); if (!p) throw new Error("找不到要放进去的地方 " + into); p.append(e) }
    return e;
  }
  thing.names = Object.fromEntries(Object.entries(T).map(([k, v]) => [k, v[0].split(" ")])); thing.find = find;
  if (OilKit) OilKit.thing = thing;
  if (typeof module !== "undefined" && module.exports) module.exports = { names: thing.names, size: k => T[k].slice(2, 4) };
})(typeof window === "undefined" ? globalThis : window);

;
// ---- actors.js ----
// 会演的角色。身体、头顶、眼睛、颜色自己组合，画好的物件也能长出脸和手脚，自己画的 SVG 标上几个 class 一样能演。
//   OilKit.actor({id:"kid", body:"人", hair:"丸子头", color:"#e2574c", x, y, w, into:"#world"})   返回一个 <svg>
//   F.look F.blink F.surprise F.feel F.sleepy F.sleep F.reach F.walk 写法和别的动作一样，at 是到位的那一秒
// 自己画的：眼睛 class="eye"，里面的眼珠 "pupil"，嘴 "mouth"，手臂 "arm-l" "arm-r"（一根线，从肩到手），手 "hand-l" "hand-r"，腿 "leg-l" "leg-r"
(function (global) {
  const OilKit = global.OilKit, NS = "http://www.w3.org/2000/svg", INK = "#232833", TAU = Math.PI * 2;
  const mix = (c, k, w) => `color-mix(in srgb,${c} ${k}%,${w})`, clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v)), lerp = (a, b, k) => a + (b - a) * k, soft = k => k * k * (3 - 2 * k), seg = (t, a, d) => clamp((t - a) / d);
  const noise = s => { const v = Math.sin(s * 91.7 + 4.1) * 43758.5453; return v - Math.floor(v) }, n2 = v => +v.toFixed(2);
  const pick = (table, name, what) => { const k = Object.keys(table).find(k => k.split(" ").includes(String(name))); if (!k) throw new Error(`没有「${name}」这种${what}。有 ${Object.keys(table).map(k => k.split(" ")[0]).join("、")}`); return table[k] };
  const P = (d, f, m = "") => `<path d="${d}" fill="${f}" ${m}/>`, L = (d, s, w, m = "") => `<path d="${d}" fill="none" stroke="${s}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" ${m}/>`, C = (x, y, r, f, m = "") => `<circle cx="${x}" cy="${y}" r="${r}" fill="${f}" ${m}/>`, O = (x, y, a, b, f, m = "") => `<ellipse cx="${x}" cy="${y}" rx="${a}" ry="${b}" fill="${f}" ${m}/>`;

  // 一整块的身体：[高, 轮廓, 脸在哪 [x, y, 宽], 肩膀高度, 肩膀离中线, 头顶 [y, 宽]]，宽都是 200
  const BODY = {
    "圆 round": [190, "M100 8C160 8 188 52 188 104S156 190 100 190S12 156 12 104S40 8 100 8Z", [100, 86, 92], 112, 84, [10, 104]],
    "高 tall": [260, "M100 6C146 6 170 40 170 88V200C170 240 146 260 100 260S30 240 30 200V88C30 40 54 6 100 6Z", [100, 84, 84], 142, 68, [8, 90]],
    "方 square": [184, "M44 8H156Q190 8 190 42V148Q190 184 154 184H46Q10 184 10 148V42Q10 8 44 8Z", [100, 80, 92], 108, 88, [8, 116]],
    "水滴 drop": [220, "M100 4C116 44 180 84 180 146C180 192 146 220 100 220S20 192 20 146C20 84 84 44 100 4Z", [100, 128, 84], 150, 78, [18, 34]],
    "钟 bell": [214, "M100 6C150 6 164 50 168 96C172 142 194 176 188 200Q184 214 166 212Q100 204 34 212Q16 214 12 200C6 176 28 142 32 96C36 50 50 6 100 6Z", [100, 82, 82], 128, 70, [8, 86]],
    "豆 bean": [236, "M88 8C146 0 176 44 166 98C160 130 184 150 180 190C176 226 142 236 102 236C48 236 18 210 22 160C26 118 34 114 32 82C28 42 50 12 88 8Z", [98, 84, 82], 140, 70, [12, 84]],
  };
  // 头顶长什么。a 是头顶中点的高度，w 是头宽
  const TOP = {
    "无 none": () => "",
    "猫耳 cat": ({ a, w, c, d }) => [-1, 1].map(s => { const x = 100 + s * w * .4; return P(`M${x - s * w * .24} ${a + 12}L${x + s * w * .16} ${a - w * .3}Q${x + s * w * .24} ${a - w * .3} ${x + s * w * .25} ${a - w * .2}L${x + s * w * .27} ${a + w * .4}Z`, c) + P(`M${x - s * w * .06} ${a + 10}L${x + s * w * .15} ${a - w * .17}L${x + s * w * .18} ${a + w * .18}Z`, d) }).join(""),
    "兔耳 rabbit": ({ a, w, c, d }) => [-1, 1].map(s => `<g transform="rotate(${s * 9} ${100 + s * w * .24} ${a + 14})">${O(100 + s * w * .24, a - w * .3, w * .14, w * .48, c)}${O(100 + s * w * .24, a - w * .26, w * .07, w * .34, d)}</g>`).join(""),
    "圆耳 bear": ({ a, w, c, d }) => [-1, 1].map(s => C(100 + s * w * .46, a + w * .12, w * .19, c) + C(100 + s * w * .46, a + w * .12, w * .1, d)).join(""),
    "呆毛 tuft": ({ a, w, c }) => L(`M100 ${a + 8}Q96 ${a - w * .2} ${100 + w * .16} ${a - w * .24}M100 ${a + 8}Q100 ${a - w * .1} ${100 - w * .13} ${a - w * .15}`, c, 9),
    "叶子 leaf": ({ a, w }) => L(`M100 ${a + 8}V${a - w * .14}`, "#4f8a4c", 7) + P(`M100 ${a - w * .12}Q${100 - w * .32} ${a - w * .1} ${100 - w * .34} ${a - w * .36}Q${100 - w * .06} ${a - w * .36} 100 ${a - w * .12}Z`, "#6bb35f") + P(`M100 ${a - w * .12}Q${100 + w * .26} ${a - w * .14} ${100 + w * .3} ${a - w * .44}Q${100 + w * .04} ${a - w * .4} 100 ${a - w * .12}Z`, "#85c975"),
    "天线 antenna": ({ a, w, d }) => L(`M100 ${a + 6}V${a - w * .24}`, d, 7) + C(100, a - w * .32, w * .1, "#ff6b57"),
    "角 horn": ({ a, w }) => [-1, 1].map(s => P(`M${100 + s * w * .22} ${a + 10}Q${100 + s * w * .3} ${a - w * .1} ${100 + s * w * .5} ${a - w * .22}Q${100 + s * w * .54} ${a + w * .02} ${100 + s * w * .42} ${a + w * .2}Z`, "#f3e3c8")).join(""),
  };
  // 人的头发：[后面一层, 前面一层]
  const HAIR = {
    "短发 short": h => ["", P("M48 76C40 22 74 8 104 10C142 10 160 38 152 76C146 62 142 54 132 48C108 58 78 56 62 50C54 58 50 66 48 76Z", h)],
    "齐肩 bob": h => [P("M44 70C40 20 72 8 100 8S160 20 156 70L160 116Q148 126 134 120H66Q52 126 40 116Z", h), P("M50 72C46 26 74 12 100 12S154 26 150 72C146 58 140 50 128 46C104 60 74 60 60 54C54 60 52 66 50 72Z", h)],
    "长发 long": h => [P("M44 70C40 20 72 8 100 8S160 20 156 70L166 168Q150 182 132 172H68Q50 182 34 168Z", h), P("M50 74C46 28 72 12 96 12C98 36 74 54 50 74ZM96 12C130 10 154 30 150 74C130 60 104 42 96 12Z", h)],
    "卷发 curly": h => ["", [[56, 52, 20], [66, 32, 21], [88, 20, 22], [112, 19, 22], [134, 31, 21], [145, 52, 20], [100, 34, 22]].map(a => C(...a, h)).join("")],
    "丸子头 bun": h => [C(100, 2, 21, h), P("M49 72C44 26 72 10 100 10S156 26 151 72C146 52 126 42 100 42S54 52 49 72Z", h)],
    "帽子 cap": (h, c, d) => [P("M50 64H150V84Q146 74 140 70H60Q54 74 50 84Z", h), P("M48 58C48 24 72 10 100 10S152 24 152 58Z", c) + P("M46 54H170Q178 64 164 66H50Q44 62 46 54Z", d)],
    "光头 bald": () => ["", ""],
  };
  const EYES = { "点 dot": 0, "圆 round": 1, "大 big": 2 };

  function faceArt([cx, cy, w], kind, cheek, brow) {
    const eye = s => { const x = cx + s * w * .29;
      if (!kind) return `<g class="eye">${O(x, cy, w * .075, w * .1, INK)}${C(x - w * .022, cy - w * .038, w * .024, "#fff")}</g>`;
      const a = kind === 2 ? w * .2 : w * .165, b = kind === 2 ? w * .24 : w * .175; return `<g class="eye">${O(x, cy, a, b, "#fff")}<g class="pupil">${C(x, cy, a * .58, INK)}${C(x - a * .2, cy - a * .22, a * .2, "#fff")}</g></g>` };
    const lift = [.2, .3, .37][kind];
    return `<g class="face">${[-1, 1].map(s => O(cx + s * w * .5, cy + w * .23, w * .1, w * .065, cheek, 'class="cheek"')).join("")}${eye(-1)}${eye(1)}${[-1, 1].map(s => L(`M${cx + s * w * .18} ${cy - w * lift}Q${cx + s * w * .29} ${cy - w * (lift + .06)} ${cx + s * w * .4} ${cy - w * lift}`, brow, w * .055, `class="brow-${s < 0 ? "l" : "r"}"`)).join("")}${L(`M${cx - w * .13} ${cy + w * .27}H${cx + w * .13}`, INK, w * .045, 'class="mouth"')}</g>`;
  }
  // 手臂从肩到手一根线，腿从胯到脚一根线，动的时候重新画
  const limbs = ({ x, y, out, len, w, c, hand }) => ["l", "r"].map(s => { const k = s === "l" ? -1 : 1, X = 100 + k * x; return L(`M${X} ${y}L${X + k * out} ${y + len}`, c, w, `class="arm-${s}"`) + `<g class="hand-${s}">${C(X + k * out, y + len, w * .62, hand)}</g>` }).join("");
  const legs = ({ x, y, len, w, c, shoe }) => ["l", "r"].map(s => { const X = 100 + (s === "l" ? -x : x); return `<g class="leg-${s}"${s === "l" ? ` transform="matrix(-1 0 0 1 ${2 * X} 0)"` : ""}>${L(`M${X} ${y}V${y + len}`, c, w)}${P(`M${X - w * .62} ${y + len + w * .5}Q${X - w * .62} ${y + len - w * .35} ${X} ${y + len - w * .3}Q${X + w * .9} ${y + len - w * .3} ${X + w * .95} ${y + len + w * .5}Z`, shoe)}</g>` }).join("");

  let count = 0;
  function actor(o = {}) {
    if (!o.body) throw new Error(`角色要写 body。一整块的有 ${Object.keys(BODY).map(k => k.split(" ")[0]).join("、")}，也可以写 "人"、一件画好的东西（"手机"、"杯子"），或者 {path, size:[宽,高], face:[x,y,宽]}。每条片子按题目重新配`);
    const c = o.color ?? (typeof o.body === "string" && OilKit.thing?.find(o.body) ? "#5b6172" : "#e8a33d"), d = mix(c, 78, "#1b1430"), l = mix(c, 55, "#fff"), eyes = pick(EYES, o.eyes ?? "圆", "眼睛"), cheek = o.cheek ?? "#ff7d6b", limb = o.limbs !== false;
    let W = 200, H, art;
    if (o.body === "人" || o.body === "person") {
      const skin = o.skin ?? "#f3c6a0", shade = mix(skin, 86, "#8a3b1c"), hair = o.hairColor ?? "#33272a", [back, front] = pick(HAIR, o.hair ?? "短发", "头发")(hair, o.capColor ?? d, mix(o.capColor ?? d, 76, "#1b1430")), pants = o.pants ?? "#39445c"; H = 284;
      art = back + legs({ x: 20, y: 212, len: 58, w: 21, c: pants, shoe: o.shoes ?? INK }) + P("M88 104H112V134H88Z", shade) + P("M72 124Q100 134 128 124Q146 128 148 150L152 216Q100 230 48 216L52 150Q54 128 72 124Z", c) + P("M128 124Q146 128 148 150L152 216Q138 221 124 222Q134 170 128 124Z", d) + P("M82 122Q100 142 118 122L112 118H88Z", shade)
        + C(51, 80, 10, shade) + C(149, 80, 10, skin) + O(100, 72, 50, 54, skin) + front + faceArt([100, 80, 84], eyes, cheek, hair) + limbs({ x: 44, y: 146, out: 12, len: 60, w: 19, c: mix(c, 88, "#1b1430"), hand: skin });
    } else {
      let bodyArt, face, sy, sx, top, own = typeof o.body === "object" ? o.body : null, thing = !own && !Object.keys(BODY).some(k => k.split(" ").includes(o.body)) && OilKit.thing?.find(o.body);
      if (own) { [W, H] = own.size ?? [200, 200]; bodyArt = P(own.path, c); face = own.face ?? [W / 2, H * .42, W * .46]; sy = own.shoulder ?? H * .58; sx = W * .42; top = [H * .04, W * .5] }
      else if (thing) { const e = OilKit.thing(thing, { color: o.color }), [, , tw, th] = e.getAttribute("viewBox").split(" ").map(Number), k = 200 / tw; W = 200; H = th * k; bodyArt = `<g transform="scale(${k})">${e.innerHTML}</g>`; const f = o.face ?? (th > tw * 1.5 ? [.5, .28, .66] : [.5, .5, .5]); face = [f[0] * W, f[1] * H, f[2] * W]; sy = clamp(face[1] + face[2] * .5, 0, H * .85); sx = 88; top = [2, 90] }
      else [H, bodyArt, face, sy, sx, top] = pick(BODY, o.body, "身体").map((v, i) => i === 1 ? P(v, c) : v);
      if (o.belly && !thing) bodyArt += O(W / 2, H - 38, W * .26, 30, o.belly);
      const mid = W / 2 - 100, base = H, ll = limb ? o.legs ?? 34 : 0; H += limb ? ll + 9 : 0;
      art = `<g transform="translate(${mid} 0)">${limb ? legs({ x: Math.min(sx * .46, 40), y: base - 14, len: ll + 6, w: 17, c: d, shoe: mix(c, 50, "#1b1430") }) : ""}${pick(TOP, o.top ?? "无", "头顶")({ a: top[0], w: top[1], c, d: mix(c, 70, "#ff8f86") })}</g>${bodyArt}${faceArt(face, eyes, cheek, d)}${limb ? `<g transform="translate(${mid} 0)">${limbs({ x: sx * .94, y: sy, out: 20, len: 44, w: 15, c: d, hand: mix(c, 88, "#1b1430") })}</g>` : ""}`;
    }
    const e = document.createElementNS(NS, "svg"); e.setAttribute("viewBox", `0 0 ${W} ${n2(H)}`); e.setAttribute("aria-label", "角色"); e.dataset.actor = ""; if (o.id) e.id = o.id; if (o.className) e.setAttribute("class", o.className);
    const u = v => typeof v === "number" ? v + "px" : v; Object.assign(e.style, { overflow: "visible", display: "block", width: u(o.w ?? 300), height: "auto", aspectRatio: `${W}/${n2(H)}`, ...(o.x !== undefined || o.y !== undefined ? { position: "absolute", left: u(o.x ?? 0), top: u(o.y ?? 0) } : {}) });
    e.innerHTML = art + (o.wear ?? ""); e.dataset.seed = o.seed ?? ++count;
    if (o.into) { const p = o.into.nodeType ? o.into : o.into.el ?? document.querySelector(o.into); if (!p) throw new Error("找不到要放进去的地方 " + o.into); p.append(e) }
    return e;
  }

  // ── 骨架：量一次各部分在哪，以后每一帧按状态重画。没有的部分就跳过
  const rigs = new WeakMap(), el = (n, a = {}) => { const e = document.createElementNS(NS, n); for (const k in a) e.setAttribute(k, a[k]); return e };
  let uid = 0;
  function rig(root) {
    if (rigs.has(root)) return rigs.get(root);
    // 还没放进页面的先挂一下，不然量不到
    let shelf = null; if (!root.isConnected) { shelf = document.createElement("div"); shelf.style.cssText = "position:absolute;left:0;top:0;width:400px;visibility:hidden"; document.body.append(shelf); shelf.append(root) }
    const q = s => root.querySelector(s), box = e => { const b = e.getBBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2, w: b.width, h: b.height, top: b.y } };
    // 各部分量的是自己那一层的坐标，换成整个角色的坐标要加上外面几层的 transform
    const lift = e => { let m = new DOMMatrix(); for (let p = e; p && p !== root; p = p.parentNode) { const v = p.transform?.baseVal.consolidate(); if (v) m = DOMMatrix.fromMatrix(v.matrix).multiply(m) } return m };
    const view = root.localName === "svg" && root.viewBox?.baseVal?.width ? root.viewBox.baseVal : root.getBBox(), space = { x: view.x, y: view.y, w: view.width, h: view.height }, R = { root, space, eyes: [], arms: {}, legs: [] };
    for (const e of [...root.querySelectorAll(".eye")]) { const g = el("g"); e.replaceWith(g); g.append(e); const b = box(g), id = "oil-lid-" + ++uid, cp = el("clipPath", { id }), cut = el("path"), line = el("path", { fill: "none", stroke: INK, "stroke-width": n2(Math.max(b.w * .16, b.h * .13)), "stroke-linecap": "round" }); cp.append(cut); g.before(cp); g.after(line); const pu = g.querySelector(".pupil"); R.eyes.push({ g, b, id, cut, line, pu, pb: pu && box(pu) }) }
    if (R.eyes.length) { const c = R.eyes.map(e => new DOMPoint(e.b.x, e.b.y).matrixTransform(lift(e.g))); R.gazeAt = [c.reduce((a, p) => a + p.x, 0) / c.length, c.reduce((a, p) => a + p.y, 0) / c.length] }
    const m = q(".mouth"); if (m) { const b = box(m), ink = m.getAttribute("stroke"), color = ink && ink !== "none" ? ink : m.getAttribute("fill") && m.getAttribute("fill") !== "none" ? m.getAttribute("fill") : INK, p = el("path", { stroke: color, "stroke-width": m.getAttribute("stroke-width") ?? n2(b.w * .16), "stroke-linecap": "round", "stroke-linejoin": "round", fill: "#8c2f3a" }); m.replaceWith(p); R.mouth = { p, b } }
    R.face = q(".face"); R.cheeks = [...root.querySelectorAll(".cheek")];
    for (const s of ["l", "r"]) {
      const a = q(".arm-" + s), h = q(".hand-" + s), g = q(".leg-" + s), w = q(".brow-" + s);
      if (a?.getPointAtLength) { const M = lift(a), len = a.getTotalLength(), p0 = a.getPointAtLength(0), p1 = a.getPointAtLength(len), on = p => { const v = new DOMPoint(p.x, p.y).matrixTransform(M); return [v.x, v.y] }; R.arms[s] = { a, h, len: len * M.a, from: on(p0), rest: on(p1), back: M.inverse(), hand: h && [p1.x, p1.y] } }
      if (g) { const own = g, wrap = el("g"); own.replaceWith(wrap); wrap.append(own); const b = box(wrap); R.legs.push({ g: wrap, x: b.x, y: b.top, side: s === "l" ? -1 : 1 }) }
      if (w) (R.brows ??= []).push({ w, b: box(w), side: s === "l" ? -1 : 1 });
    }
    // 睡着时飘的那几个字母画成线，不算屏上的字
    R.zz = [0, 1, 2].map(() => { const z = el("path", { d: "M-7 -8H7L-7 8H7", fill: "none", stroke: "#8fa6d8", "stroke-width": 4.4, "stroke-linecap": "round", "stroke-linejoin": "round", opacity: 0 }); root.append(z); return z });
    if (shelf) { root.remove(); shelf.remove() }
    rigs.set(root, R); return R;
  }
  // s 是这一刻的样子，gaze 是往哪看，arms 是手在哪（角色自己的坐标）
  function draw(R, s, gaze, hands, t) {
    const set = (e, k, v) => { if (e.getAttribute(k) !== v) e.setAttribute(k, v) }, [gx, gy] = gaze, turn = s.turn;
    if (R.face) set(R.face, "transform", `translate(${n2((gx * .022 + turn * .03) * R.space.w)} ${n2(gy * .02 * R.space.w)})`);
    for (const e of R.eyes) {
      const { b } = e, open = clamp(s.open), y = lerp(b.y + b.h * .14, b.y - b.h * .5, open), low = lerp(y, b.y + b.h * .52, clamp(open / .3)), bow = b.h * .16 * (1 - open), x0 = b.x - b.w * .7, x1 = b.x + b.w * .7;
      set(e.g, "transform", `translate(${n2(b.x)} ${n2(b.y)}) scale(${n2(s.wide)}) translate(${n2(-b.x)} ${n2(-b.y)})`);
      if (open > .97) e.g.removeAttribute("clip-path"); else { set(e.cut, "d", `M${n2(x0)} ${n2(y)}Q${n2(b.x)} ${n2(y + bow * 2)} ${n2(x1)} ${n2(y)}V${n2(low)}Q${n2(b.x)} ${n2(low + bow * 2)} ${n2(x0)} ${n2(low)}Z`); set(e.g, "clip-path", `url(#${e.id})`) }
      const shut = clamp((.3 - open) / .3), w = b.w * lerp(.5, .56, shut), c = lerp(bow * 2, b.h * .5 * s.bend, shut), ly = y - c * .25 * shut; set(e.line, "d", `M${n2(b.x - w)} ${n2(ly)}Q${n2(b.x)} ${n2(ly + c)} ${n2(b.x + w)} ${n2(ly)}`); set(e.line, "opacity", open > .9 ? "0" : "1");
      if (e.pu) set(e.pu, "transform", `translate(${n2(e.pb.x + gx * (b.w - e.pb.w) * .46)} ${n2(e.pb.y + gy * (b.h - e.pb.h) * .4)}) scale(${n2(s.pupil)}) translate(${n2(-e.pb.x)} ${n2(-e.pb.y)})`);
    }
    if (R.mouth) { const { p, b } = R.mouth, o = clamp(s.mouth), k = b.w * lerp(1, s.smile > .6 ? 1.15 : .62, o) / 2, up = s.smile * b.w * .42, y = b.y - up * .4; set(p, "d", `M${n2(b.x - k)} ${n2(y)}Q${n2(b.x)} ${n2(y + up * (s.smile > .6 ? 1 - o * .9 : 1) - o * b.w * (s.smile > .6 ? 0 : .75))} ${n2(b.x + k)} ${n2(y)}Q${n2(b.x)} ${n2(y + up + o * b.w * (s.smile > .6 ? 1 : .95))} ${n2(b.x - k)} ${n2(y)}Z`); }
    for (const w of R.brows ?? []) { const a = Math.min(1, Math.abs(s.brow) * 1.6 + Math.abs(s.tilt) * 1.6); set(w.w, "opacity", String(n2(a))); set(w.w, "transform", `translate(0 ${n2(-s.brow * w.b.w * .55)}) rotate(${n2(-w.side * s.tilt * -20)} ${n2(w.b.x)} ${n2(w.b.y)})`) }
    for (const c of R.cheeks) set(c, "opacity", String(n2(s.cheek)));
    for (const g of R.legs) set(g.g, "transform", `rotate(${n2(Math.sin(s.step + (g.side > 0 ? 0 : Math.PI)) * 30 * s.stride)} ${n2(g.x)} ${n2(g.y)})`);
    for (const k in R.arms) { const A = R.arms[k], h = hands[k], d = Math.hypot(h[0] - A.from[0], h[1] - A.from[1]) || 1, slack = Math.sqrt(Math.max(0, (A.len * 1.12) ** 2 - d * d)) * .55, side = k === "l" ? 1 : -1, mx = (A.from[0] + h[0]) / 2 - (h[1] - A.from[1]) / d * slack * -side * -1, my = (A.from[1] + h[1]) / 2 + (h[0] - A.from[0]) / d * slack * side, on = p => { const v = new DOMPoint(...p).matrixTransform(A.back); return [n2(v.x), n2(v.y)] }, a = on(A.from), m = on([mx, my]), b = on(h);
      set(A.a, "d", `M${a}Q${m} ${b}`); if (A.h) set(A.h, "transform", `translate(${n2(b[0] - A.hand[0])} ${n2(b[1] - A.hand[1])})`) }
    R.zz.forEach((z, i) => { const k = ((t / 2.7 + i / 3) % 1 + 1) % 1, a = s.zz * Math.sin(Math.PI * k) ** .7; set(z, "opacity", String(n2(a))); if (a > .001) { const u = R.space.w / 200; set(z, "transform", `translate(${n2(R.space.x + R.space.w * (.78 + .16 * k) + Math.sin(k * 5 + i) * 6 * u)} ${n2(R.space.y + R.space.h * .1 - k * 62 * u)}) rotate(${n2(-14 + 20 * k)}) scale(${n2((.7 + k * .9) * u)})`) } });
  }

  // ── 演。每个动作往时间线上加一段“变成什么样”，任何一秒都能单独算出来
  const REST = { open: 1, wide: 1, pupil: 1, brow: 0, tilt: 0, smile: .4, mouth: 0, bend: 1, cheek: .35, lean: 0, squash: 0, rise: 0, hands: 0, breath: 1, zz: 0, turn: 0 };
  const MOOD = {
    "平常 calm": {}, "开心 happy": { open: 0, bend: -1.15, smile: 1, mouth: .55, cheek: .9, hands: .55 }, "微笑 smile": { smile: .95, cheek: .75 }, "难过 sad": { open: .72, brow: .25, tilt: 1, smile: -.75, cheek: .15, squash: .05 },
    "生气 angry": { open: .78, brow: -.35, tilt: -1, smile: -.65, cheek: .6, squash: .03 }, "担心 worried": { wide: 1.06, pupil: .8, brow: .5, tilt: .8, smile: -.4, mouth: .12, hands: .15 }, "困 sleepy": { open: .4, smile: .02, brow: 0, cheek: .3, squash: .02 },
    "使劲 effort": { open: .12, bend: -.5, smile: 0, mouth: .32, cheek: .95, brow: -.2, hands: .2 },
    "惊讶 surprised": { wide: 1.26, pupil: .62, brow: 1, smile: 0, mouth: .85, hands: .85, cheek: .3 }, "睡 asleep": { open: 0, bend: 1, smile: .3, breath: 2.6, zz: 1, lean: 5, squash: .05, cheek: .55 },
  };
  function play({ stage, api, names, size, poseOf, boxOf, acts, custom, hooks, say, touch, swing }) {
    const cast = new Map(), sg = -(stage.up ?? -1);
    function who(key, need) {
      let A = cast.get(key);
      if (!A) {
        const root = stage.solid ? stage.puppet?.(key) : key; if (!root?.querySelector) throw new Error(`「${typeof key === "string" ? key : key.id}」不是角色。先用 ${stage.solid ? "R.actor" : "OilKit.actor"} 做一个再放进来`);
        const R = rig(root), seed = +(root.dataset.seed ?? cast.size + 1); A = { key, R, seed, faces: [], looks: [], reach: [], walks: [], blinks: [] }; cast.set(key, A);
        custom.set(key, [t => body(A, t), ...custom.get(key) ?? []]); touch();
        const paint = t => draw(R, state(A, t), gaze(A, t), { l: R.arms.l && hand(A, "l", t), r: R.arms.r && hand(A, "r", t) }, t);
        if (stage.solid) stage.live(key, paint); else hooks.push(paint);
      }
      if (need === "eye" && !A.R.eyes.length) throw new Error(`${name(key)} 里没有找到眼睛。自己画的给每只眼睛写 class="eye"，眼珠写 class="pupil"，或者用 OilKit.actor 做`);
      if (need === "arm" && !Object.keys(A.R.arms).length) throw new Error(`${name(key)} 没有手。自己画的给手臂写 class="arm-r"（一根从肩到手的线），手写 class="hand-r"`);
      return A;
    }
    const name = k => `「${typeof k === "string" ? k : k.id ? "#" + k.id : "角色"}」`;
    const check = (kind, o) => { if (!o || !Number.isFinite(o.at)) throw new Error(`F.${kind} 要写 at，是到位的那一秒，例如 F.${kind}("#kid", {at:1.2})`) };
    const face = (A, at, dur, set, spring) => { A.faces.push({ at, dur, set, spring }); A.faces.sort((a, b) => a.at - b.at) };
    // 每个动作都登记一笔，看片时才知道这一刻有新变化
    const each = (kind, spec, o, need, f, gap = .12) => { check(kind, o); const list = names(spec), lands = list.map((key, i) => { const at = o.at + i * (o.gap ?? gap), A = who(key, need); const land = f(A, at, i) ?? at; acts.push({ kind, key, at: land, pose: () => null }); return land }); touch(); return { land: Math.max(...lands), lands, keys: list } };

    function state(A, t) {
      const s = { ...REST, step: 0, stride: 0 };
      for (const e of A.faces) { if (t <= e.at - e.dur) break; const k = e.spring ? swing(t, e.at, { go: e.dur * .7, wind: e.dur * .3, back: .1, bounce: e.spring }) : soft(seg(t, e.at - e.dur, e.dur)); for (const n in e.set) s[n] = lerp(s[n], e.set[n], k) }
      for (const w of A.walks) { const k = seg(t, w.from, w.take); if (k > 0 && k < 1) { const env = Math.min(1, k * 6, (1 - k) * 6); s.step = w.steps * Math.PI * ease(k); s.stride = env; s.turn = lerp(s.turn, w.dir, env) } }
      // 眨眼：自己写的，加上隔两三秒自动眨一下
      let shut = 0; const pulse = b => { const q = t - b; if (q > -.08 && q < .16) shut = Math.max(shut, q < 0 ? 1 + q / .08 : 1 - q / .16) }; A.blinks.forEach(pulse);
      if (A.auto !== false) for (let i = 0, b = .9 + noise(A.seed) * 1.4; b < t + .2; i++, b += 1.9 + noise(A.seed * 7 + i) * 2.1) if (t - b < .2) pulse(b);
      s.open *= 1 - shut * .98; return s;
    }
    const ease = k => { const a = .16; return k < a ? k * k / (2 * a) / (1 - a) : k > 1 - a ? 1 - (1 - k) ** 2 / (2 * a) / (1 - a) : (k - a / 2) / (1 - a) };
    // 身体跟着情绪走：呼吸、压扁、跳起、歪一点、走路时一颠一颠
    function body(A, t) {
      const s = state(A, t), r = size(A.key), b = Math.sin(t * TAU / (s.breath > 1.5 ? 3.1 : 2.6) + A.seed) * .008 * s.breath, q = s.squash - b, k = s.stride, o = { hinge: [0, 1], sx: 1 + q * .6, sy: 1 - q, rz: s.lean * -sg * -1 + 3.4 * k * Math.sin(s.step), y: -sg * (Math.max(0, s.rise) * r.h + Math.abs(Math.sin(s.step)) * .035 * r.h * k) };
      for (const e of A.reach) o.rz += e.lean(t) * sg; return o;
    }
    // 角色自己的坐标和场地坐标互换，绕着脚底转
    function toWorld(A, p, t) { const r = size(A.key), q = poseOf(A.key, t), v = A.R.space, x = ((p[0] - v.x) / v.w - .5) * r.w, y = ((p[1] - v.y) / v.h - 1) * r.h * sg, a = q.rz / 57.2958, X = x * q.s * q.sx, Y = y * q.s * q.sy; return [r.x + q.x + X * Math.cos(a) - Y * Math.sin(a), r.y + q.y + r.h / 2 * sg + X * Math.sin(a) + Y * Math.cos(a)] }
    function toLocal(A, w, t) { const r = size(A.key), q = poseOf(A.key, t), v = A.R.space, a = -q.rz / 57.2958, X = w[0] - r.x - q.x, Y = w[1] - r.y - q.y - r.h / 2 * sg, x = (X * Math.cos(a) - Y * Math.sin(a)) / (q.s * q.sx), y = (X * Math.sin(a) + Y * Math.cos(a)) / (q.s * q.sy); return [(x / r.w + .5) * v.w + v.x, (y * sg / r.h + 1) * v.h + v.y] }
    const spot = to => { if (typeof to === "function") return to; if (stage.isPoint(to)) return () => [to.x, to.y]; const key = names(to)[0]; return t => { const b = boxOf(key, t); return [b.x, b.y] } };
    function gaze(A, t) {
      let g = [0, 0]; const v = A.R.space, e = A.R.gazeAt ?? [v.x + v.w / 2, v.y + v.h * .35];
      for (const l of A.looks) { const k = soft(seg(t, l.at - .15, .15)) * (l.until ? 1 - soft(seg(t, l.until, .2)) : 1); if (k <= 0) continue; let d = l.dir; if (!d) { const p = toLocal(A, l.to(t), t), x = p[0] - e[0], y = p[1] - e[1], n = Math.hypot(x, y) + v.w * .25; d = [x / n, y / n] } g = [lerp(g[0], d[0], k), lerp(g[1], d[1], k)] }
      return g;
    }
    // 手在哪：垂着，走路时前后摆，激动时抬起来，伸手时去够那样东西，拿到以后收在身前
    function hand(A, side, t) {
      const a = A.R.arms[side], v = A.R.space, s = state(A, t), k = side === "l" ? -1 : 1, up = [a.from[0] + k * a.len * .72, a.from[1] - a.len * .62]; let h = [lerp(a.rest[0], up[0], s.hands) + Math.sin(s.step) * k * s.stride * v.w * .05, lerp(a.rest[1], up[1], s.hands) - Math.abs(Math.sin(s.step)) * s.stride * v.h * .02];
      for (const e of A.reach) if (e.side === side) { const g = clamp(swing(t, e.at, { go: .26, wind: .16, back: .12 }), -.2, 1.06), out = soft(seg(t, e.at + e.hold, .36)); if (!g) continue; const p = toLocal(A, e.point(), t), rest = e.take ? [a.from[0] + k * v.w * .16, a.from[1] + a.len * .42] : h; h = [0, 1].map(i => lerp(lerp(h[i], p[i], g), rest[i], out)) }
      return h;
    }
    return Object.assign(api, {
      // 看：to 写一样东西就一直盯着它，写 "left" "right" "up" "down" 是往那边看，"front" 是看观众
      look: (spec, o) => each("look", spec, o, "eye", (A, at) => { const dir = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1], front: [0, 0] }[o.to]; if (!dir && o.to === undefined) throw new Error('F.look 要写 to，看哪一样，例如 F.look("#kid", {at:1, to:"#cup"})'); A.looks.push({ at, dir, to: dir ? null : spot(o.to), until: o.until }); A.looks.sort((a, b) => a.at - b.at) }),
      // 眨眼。平时会自己眨，auto:false 关掉
      blink: (spec, o) => each("blink", spec, o, "eye", (A, at) => { if (o.auto === false) A.auto = false; for (let i = 0; i < (o.times ?? 1); i++) A.blinks.push(at + i * .26) }),
      // 惊讶：先一缩，再弹起来，眼睛睁大，嘴张开。hold 之后放松成 then 那种心情
      surprise: (spec, o) => each("surprise", spec, o, "eye", (A, at) => { const m = pick(MOOD, "惊讶", "心情"), big = o.amount ?? 1; face(A, at - .16, .16, { squash: .12 * big, open: .55 }); face(A, at, .16, { ...REST, ...m, squash: -.09 * big, rise: .09 * big }, .9); face(A, at + .2, .17, { rise: 0, squash: .04 }); face(A, at + .36, .16, { squash: 0 }); if (o.hold !== 0) face(A, at + (o.hold ?? .9) + .3, .3, { ...REST, ...pick(MOOD, o.then ?? "担心", "心情") }); say("surprise", at, o) }),
      // 换一种心情：as 写 开心 微笑 难过 生气 担心 困 惊讶 平常
      feel: (spec, o) => each("feel", spec, o, "eye", (A, at) => { face(A, at, o.take ?? .24, { ...REST, ...pick(MOOD, o.as ?? "开心", "心情") }, o.take ? 0 : .6); if (o.hop ?? /开心|happy/.test(o.as ?? "开心")) { face(A, at + .02, .2, { rise: .07, squash: -.05 }); face(A, at + .22, .18, { rise: 0, squash: .06 }); face(A, at + .4, .16, { squash: 0 }) } say("feel", at, o) }),
      // 困：眼皮往下掉，头一点一点的。nods 是点几下
      sleepy: (spec, o) => each("sleepy", spec, o, "eye", (A, at) => { const m = pick(MOOD, "困", "心情"), n = o.nods ?? 2; face(A, at, .7, { ...REST, ...m }); let q = at; for (let i = 0; i < n; i++) { const deep = .55 + i * .25; face(A, q + .62, .55, { open: .4 - .34 * deep, lean: 5 * deep, squash: .03 + .05 * deep }); face(A, q + .8, .14, { open: .56, lean: -1.5, squash: 0 }); q += 1.05 } if (n) face(A, q, .3, { open: .36, lean: 0 }); return at }),
      // 睡着：眼睛合上，歪下去，呼吸变慢变深。z:false 不飘字母
      sleep: (spec, o) => each("sleep", spec, o, "eye", (A, at) => { A.looks.push({ at, dir: [0, .3] }); A.looks.sort((a, b) => a.at - b.at); const { zz, ...m } = pick(MOOD, "睡", "心情"); face(A, at, o.take ?? .8, { ...REST, ...m, ...(o.lean !== undefined ? { lean: o.lean } : {}) }); if (o.z !== false) face(A, at + 1, .6, { zz }); say("sleep", at, o) }),
      // 伸手：to 写要碰的东西。take:true 拿在手里跟着走，已经拿着时写 to 和 drop:true 是放到那里
      reach: (spec, o) => each("reach", spec, o, "arm", (A, at) => {
        const c = A.hold; let point, item = null, end;
        if (o.drop) { if (!c) throw new Error(`${name(A.key)} 手里没有东西，先写 take:true 拿起来`); end = o.to === undefined ? null : spot(o.to); point = () => { const g = toWorldAt(c), d = end ? end(at) : null; return d ? [d[0] + g[0], d[1] + g[1]] : [size(c.item).x + g[0], size(c.item).y + g[1]] }; c.until = at; A.hold = null }
        else { if (o.to === undefined) throw new Error('F.reach 要写 to，够哪一样，例如 F.reach("#kid", {at:2, to:"#cup", take:true})'); if (stage.isPoint(o.to)) point = () => [o.to.x, o.to.y]; else { item = names(o.to)[0]; let memo; point = () => memo ??= (() => { const b = boxOf(item, at), r = size(A.key), p = poseOf(A.key, at - .5), x = r.x + p.x, side = Math.sign(x - b.x) || 1; return o.grip ? [b.x + (o.grip[0] - .5) * b.w, b.y + (o.grip[1] - .5) * b.h * sg] : [b.x + side * Math.min(b.w * .34, Math.abs(x - b.x)), b.y + .04 * b.h * sg] })() } }
        const mid = () => { const r = size(A.key); return point()[0] - (r.x + poseBefore(A, at)) }, side = o.hand ? { left: "l", right: "r", "左": "l", "右": "r" }[o.hand] ?? o.hand : o.drop ? c.side : mid() < 0 ? "l" : "r", use = A.R.arms[side] ? side : Object.keys(A.R.arms)[0];
        const shoulder = A.R.arms[use].from, goal = toLocal(A, point(), at), far0 = Math.hypot(goal[0] - shoulder[0], goal[1] - shoulder[1]) / A.R.arms[use].len; if (far0 > 2.4) throw new Error(`${name(A.key)} 在 ${at} 秒够不着，差了 ${n2(far0)} 条手臂那么远。先走过去：F.walk(${typeof A.key === "string" ? `"${A.key}"` : `"#${A.key.id}"`}, {at:${n2(Math.max(.1, at - .5))}, to:那样东西})，再伸手`);
        // 够得远就整个人倾过去
        let far; const lean = t => { const k = soft(seg(t, at - .34, .34)) * (1 - soft(seg(t, at + (o.hold ?? .25), .4))); if (!k) return 0; far ??= (() => { const r = size(A.key); return clamp(mid() / r.w, -1.2, 1.2) * 6 })(); return far * k };
        A.reach.push({ at, side: use, point, hold: o.hold ?? .25, take: !!(o.take && item), lean });
        A.looks.push({ at: at - .3, to: () => point(), until: at + (o.hold ?? .25) + .2 }); A.looks.sort((a, b) => a.at - b.at);
        if (o.take && item) { const H = A.hold = { item, side: use, at, until: Infinity, grab: null }; H.grab = () => H.memo ??= toWorld(A, hand(A, use, at), at); custom.set(item, [...custom.get(item) ?? [], t => { if (t <= H.at) return null; const h = toWorld(A, hand(A, use, Math.min(t, H.until)), Math.min(t, H.until)), g = H.grab(); return { x: h[0] - g[0], y: h[1] - g[1], z: (stage.solid ? .05 : 0) } }]); touch() }
        say(o.drop ? "put" : "reach", at, o);
        function toWorldAt(H) { const g = H.grab(), b = boxOf(H.item, H.at); return [g[0] - b.x, g[1] - b.y] }
      }),
      // 走：to 写另一样东西（停在它旁边）、{x}、"left" "right"（走出画面），或 shift:[x, y]。take 是走几秒，不写按路程算
      walk: (spec, o) => each("walk", spec, o, null, (A, at) => {
        if (o.to === undefined && !o.shift) throw new Error('F.walk 要写去哪，例如 F.walk("#kid", {at:3, to:"right"})'); const r = size(A.key), p = poseOf(A.key, at - .001), x = r.x + p.x, y = r.y + p.y; let X = x, Y = y;
        if (o.shift) { X += o.shift[0]; Y += o.shift[1] ?? 0 } else if (o.to === "left" || o.to === "right") X += (o.to === "left" ? -1 : 1) * (stage.span() * (stage.aspect?.() ?? 1.78) + r.w); else if (stage.isPoint(o.to)) { X = o.to.x ?? x; Y = o.to.y ?? y } else { const b = boxOf(names(o.to)[0], at); X = b.x + Math.sign(x - b.x || -1) * (b.w / 2 + r.w * .56) }
        const dx = X - x, dy = Y - y, d = Math.hypot(dx, dy), steps = Math.max(2, Math.round(d / (r.h * .3))), take = o.take ?? clamp(steps * .23, .6, 3.4), from = at - take, dir = Math.sign(dx);
        A.walks.push({ from, take, steps, dir }); acts.push({ kind: "walk", key: A.key, from, at, pose: t => { const k = seg(t, from, take); return k ? { x: dx * ease(k), y: dy * ease(k) } : null } }); touch();
        A.looks.push({ at: from, dir: [dir * .9, 0], until: at }); A.looks.sort((a, b) => a.at - b.at);
        const n = Math.min(steps, Math.floor(take / .2)); for (let i = 1; i <= n; i++) say("walk", from + take * i / n, o, { pitchRate: i % 2 ? 1 : .94 }); return at;
      }),
    });
    function poseBefore(A, t) { return poseOf(A.key, t - .5).x }
  }
  if (OilKit) { actor.rig = rig; actor.play = play; actor.moods = Object.keys(MOOD).map(k => k.split(" ")[0]); OilKit.actor = actor }
})(typeof window === "undefined" ? globalThis : window);

;
// ---- shots.js ----
// 镜头和动作：只说看什么、占多大、停多久，路线、蓄力、影子和音效落点都在这里算。
// 平面页面、立体场景和各风格自己的舞台共用同一份写法：
//   OilKit.shots("#world")  一块普通页面，HTML 和 SVG 都行。不写就用 #world，没有就把整页当成画布
//   OilKit.shots(D)         风格给的舞台，S.desktop、S.sheet 那些返回的东西。D.render 会自动一起跑
//   OilKit.shots(await OilKit.real({place:"wall"}))  立体场景
(function (global) {
  const OilKit = global.OilKit;
  if (!OilKit) throw new Error("shots.js 要放在 oil-runtime.js 后面");
  const { clamp, lerp, bezier } = OilKit.ease, TAU = Math.PI * 2;
  const seg = (t, a, d) => clamp((t - a) / d), soft = k => k * k * (3 - 2 * k), arr = x => x == null ? [] : Array.isArray(x) ? x : [x];
  const noise = s => { const v = Math.sin(s * 127.1 + 11.7) * 43758.5453; return v - Math.floor(v) };
  const cam = bezier(.52, 0, .12, 1);

  // 一下动作的快慢。返回 0 到 1 的进度：先往回收一点，快速出去，到位时还带着一点劲，轻轻稳住。
  // at 是到位的那一刻，音效就落在这里。peek 是还没出场的东西先探一下头。
  function swing(t, at, { wind = .16, go = .26, back = .07, peek = 0, bounce = 1 } = {}) {
    const start = at - go, v = .34;
    if (t <= start - wind) return 0;
    const pull = peek ? peek * Math.sin(Math.PI * seg(t, start - wind, wind * 1.15)) : -back * soft(seg(t, start - wind, wind));
    if (t <= start) return pull;
    const from = peek ? pull : -back;
    if (t < at) { const s = (t - start) / go, s2 = s * s, s3 = s2 * s; return from + (1 - from) * ((3 * s2 - 2 * s3) + v * (s3 - s2)) }
    const q = t - at, w = 15;
    return 1 + bounce * v / go / w * Math.exp(-9 * q) * Math.sin(w * q);
  }

  const ZERO = { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, sx: 1, sy: 1, s: 1, o: 1, clip: null, hinge: null };
  const join = (p, q) => {
    if (!q) return p;
    for (const k of ["x", "y", "z", "rx", "ry", "rz"]) if (q[k]) p[k] += q[k];
    for (const k of ["sx", "sy", "s", "o"]) if (q[k] !== undefined) p[k] *= q[k];
    if (q.clip) p.clip = q.clip;
    if (q.hinge) p.hinge = q.hinge;
    return p;
  };

  // 默认的声音。sound 写 false 就不响，写名字或文件就换掉。
  const VOICE = {
    flip: { sample: "card-land", db: -9 }, grow: { sample: "bubble-pop", db: -12 }, draw: { sample: "marker-line", db: -16 }, stack: { sample: "card-land", db: -13 },
    drop: { sample: "wood-set", db: -12 }, leave: { type: "card-lift", db: -18 }, split: { sample: "silk-swipe", db: -17 }, move: { sample: "page-flick", db: -19 }, camera: { sample: "silk-swipe", db: -24 },
    // 角色的动作。没写 sample 的平时不响，写了 sound 才响
    surprise: { sample: "question-pluck", db: -15 }, reach: { sample: "paper-touch", db: -17 }, put: { sample: "wood-set", db: -14 }, walk: { sample: "paper-quiet", db: -24 }, feel: { db: -16 }, sleep: { db: -18 },
  };

  function shots(place, { drift = .012, blur = .045, ...more } = {}) {
    const stage = shots.stage(place, more), up = stage.up ?? -1, acts = [], views = [], sounds = [], swish = [], custom = new Map(), hooks = [], kicks = [];
    let plan = null, order = null, seed = 0, told = false, lines = null;
    const names = spec => { const list = stage.items(spec); if (!list.length) throw new Error(`镜头工具找不到 ${say0(spec)}。写选择器（"#card"、".side"）、元素，或者一组。它要在画布里面${stage.world?.id ? "，画布是 #" + stage.world.id : ""}`); return list }, say0 = q => Array.isArray(q) ? "[" + q.map(say0).join("、") + "]" : typeof q === "string" ? `「${q}」` : q?.id ? "#" + q.id : q === undefined ? "，没有写是哪一样" : typeof q === "object" ? JSON.stringify(q)?.slice(0, 60) : String(q);

    const samples = global.OilKit?.styled?.tokens?.audio?.shotSounds?.value;
    const say = (kind, at, o, more = {}, list = sounds) => {
      if (o.sound === false || !Number.isFinite(at)) return;
      const own = typeof o.sound === "string" ? { sample: o.sound } : o.sound;
      const base = own?.type || own?.sample ? { db: VOICE[kind].db }
        : samples?.[kind] ? { sample: samples[kind], db: VOICE[kind].db } : VOICE[kind];
      if (!own?.sample && !own?.type && !base.sample && !base.type) return;
      list.push({ kind, at: +Math.max(0, at).toFixed(3), ...base, ...own, ...(o.db !== undefined ? { db: o.db } : {}), ...more });
    };
    // 一串东西前后错开：间隔略有长短，不像机器数拍子
    function times(list, o, gap = .075) {
      const g = o.gap ?? gap, my = ++seed;
      if (typeof g === "function") return list.map((_, i) => o.at + g(i, list.length));
      return list.map((_, i) => o.at + i * g + (g ? (noise(my * 31 + i) - .5) * g * .34 : 0));
    }
    // 很多下连在一起时只响几下，越往后越轻，最后一下收住
    function voices(kind, list, o) {
      if (list.length <= 5) return list.forEach((at, i) => say(kind, at, o, i ? { pitchRate: 1 + .05 * ((i * 2) % 5 - 2) } : {}));
      const s = [...list].sort((a, b) => a - b); let last = -9;
      s.forEach((at, i) => { const end = i === s.length - 1; if (end || at - last > .095 && i < s.length * .82) { last = at; say(kind, at, o, end ? {} : { db: Math.round((o.db ?? VOICE[kind].db) - 5 - i / s.length * 3), pitchRate: .94 + .16 * (i / s.length) }) } });
    }
    function act(kind, spec, o, make, gap) {
      if (!o || !Number.isFinite(o.at)) throw new Error(`F.${kind} 要写 at，是到位的那一秒，例如 F.${kind}("#card", {at:1.2})`);
      const list = names(spec), at = times(list, o, gap);
      list.forEach((key, i) => acts.push({ kind, key, at: at[i], opts: o, pose: make(key, at[i], i, list) }));
      voices(kind, at, o); order = null;
      if (o.weight) at.forEach(t => kicks.push({ at: t, amp: .012 * o.weight }));
      return { land: Math.max(...at), lands: at, keys: list };
    }
    const size = key => stage.rest(key);
    // 刚露面的那几帧：平面是渐显，立体是从小长出来。没有哪一样是一帧之内突然整个冒出来的
    const thick = key => stage.solid || !!stage.thick?.(key);   // 真有厚度的，从小长出来，抬起来靠高度
    const show = (k, key) => k <= 0 ? { o: 0 } : thick(key) ? { sx: Math.max(.02, soft(k)), sy: Math.max(.02, soft(k)), o: 1 } : { o: soft(k) };
    // 前面的动作做完以后，它现在在哪、多大。接着写下一个动作就从这里走
    const here = (key, t) => { const r = size(key), p = poseOf(key, t); return { x: r.x + p.x, y: r.y + p.y, w: r.w * p.s, h: r.h * p.s } };
    // 从哪边来：给出离开原位多远，单位是这样东西自己的大小
    const way = (from, r, far = 1) => ({ left: [-r.w * far, 0], right: [r.w * far, 0], top: [0, up * r.h * far], bottom: [0, -up * r.h * far] })[from] ?? from;

    // F.wide({at:2}) 是看整张画布。别的少写了看谁，直接说清楚
    const aim = f => (spec, o) => spec && typeof spec === "object" && !Array.isArray(spec) && !spec.nodeType && !spec.el ? f(undefined, { ...spec, ...o }) : f(spec, o);
    const whole = s => { if (s === "all") return true; if (!stage.world) return false; try { const l = stage.items(s); return l.length === 1 && l[0] === stage.world } catch { return false } };
    const api = {
      stage,
      // ── 动作。at 都是到位的那一秒（leave 是松手的那一秒）
      // 翻上来：沿一条边立起来
      flip: (spec, o) => act("flip", spec, o, (key, at) => { const side = { bottom: [0, 1], top: [0, -1], left: [-1, 0], right: [1, 0] }[o.from ?? "bottom"], ax = side[0] ? "ry" : "rx", dir = side[0] ? -side[0] : side[1];
        return t => { const g = swing(t, at, { go: .28, wind: .22, peek: .16, ...o.feel }); return { hinge: t < at + .5 ? side : null, [ax]: dir * 90 * (1 - g), o: g > .004 ? 1 : 0 } } }),
      // 长出来：从一个点或一条边撑开。axis:"y" 是一截一截往下长，steps 给每一截到多长
      grow: (spec, o) => act("grow", spec, o, (key, at) => {
        if (o.steps) { const st = o.steps; return t => { let h = st[0][1]; for (let i = 1; i < st.length; i++) h = lerp(h, st[i][1], clamp(swing(t, st[i][0], { go: .2, wind: .1, back: .012, ...o.feel }), -1, 1.02)); return { clip: [0, 0, clamp(1 - h), 0], o: h > .001 ? 1 : 0 } } }
        return t => { const g = swing(t, at, { go: .24, wind: .13, peek: .12, bounce: 1.5, ...o.feel }), v = (swing(t + .02, at, { go: .24, wind: .13, peek: .12, bounce: 1.5, ...o.feel }) - g) / .02 * .012;
          return { hinge: t > at + .5 ? null : o.from ? { bottom: [0, 1], top: [0, -1], left: [-1, 0], right: [1, 0] }[o.from] : [0, 0], s: Math.max(.0001, g), sx: 1 - clamp(v, -.12, .12), sy: 1 + clamp(v, -.12, .12), o: g > .004 ? 1 : 0 } } }),
      // 抽出来：先试两下，停住，再一把拉开。inside:true 时只露出已经抽出来的部分
      draw: (spec, o) => act("draw", spec, o, (key, at) => { const f = o.from ?? "left", r = size(key), [dx, dy] = way(f, r, o.far ?? 1.06);
        return t => { const g = swing(t, at, { go: .3, wind: .2, back: 0, ...o.feel }), a = at - .3 - .34, tug = o.tug === false ? 0 : .05 * Math.sin(Math.PI * seg(t, a, .15)) + .08 * Math.sin(Math.PI * seg(t, a + .17, .15)), k = 1 - g - tug;
          const hid = clamp(k * (dx ? Math.abs(dx) / r.w : Math.abs(dy) / r.h)), clip = o.inside && k > .0005 ? ["top", "right", "bottom", "left"].map(n => n === f ? hid : 0) : null;
          return { x: dx * k, y: dy * k, rz: o.inside ? 0 : 2.2 * (1 - g) * Math.sign(dx || 1), clip, ...show(seg(t, a - .16, .16), key) } } }),
      // 叠上去：从镜头这一边落下来，压住，边上轻轻晃一下
      stack: (spec, o) => act("stack", spec, o, (key, at, i) => { const r = size(key), tilt = (noise(seed * 7 + i) - .5) * 2 * (o.tilt ?? 9), h = (o.lift ?? .9) * Math.min(r.w, r.h);
        return t => { const g = swing(t, at, { go: .25, wind: 0, back: 0, bounce: .55, ...o.feel }); return { z: h * Math.max(0, 1 - g), s: 1 + (thick(key) ? 0 : .32 * Math.max(0, 1 - g) - .02 * Math.max(0, g - 1)), rz: tilt * (1 - g), y: up * r.h * .16 * (1 - g), ...show(seg(t, at - .3, .12), key) } } }),
      // 掉下来站住：从上面落下，压扁一点再弹直。立体场景里“上面”是桌面、地面、搁板的上面
      drop: (spec, o) => act("drop", spec, o, (key, at, i) => { const high = o.high ?? stage.span() * .42, T = o.go ?? .34, tilt = (noise(seed * 9 + i) - .5) * (o.tilt ?? 10);
        return t => { const u = clamp((t - at + T) / T), q = Math.max(0, t - at), B = .15, hop = q < B ? .045 * high * 4 * (q / B) * (1 - q / B) : 0, sq = q > 0 ? .1 * Math.exp(-13 * q) * Math.cos(30 * q) : 0, up1 = high * (1 - u * u) + hop, a = show(seg(t, at - T - .1, .14), key), k = a.sx ?? 1; if (!stage.solid && thick(key)) return { z: up1, rz: tilt * (1 - u), sx: k * (1 + sq * .3), sy: k * (1 + sq * .3), o: a.o };
          return { y: up * up1, rz: tilt * (1 - u), hinge: [0, 1], sx: k * (1 + sq * .6), sy: k * (1 - sq), o: a.o } } }),
      // 撤走：先抬一下，再加速离开。to 写往哪边，spin 是带着转多少。on:{x,y,rz} 是掉在哪里停住，会弹一下，返回的 land 是落地那一秒
      leave: (spec, o) => { const falls = [], out = act("leave", spec, o, (key, at, i) => { const r = here(key, at), n = noise(seed * 13 + i), f = o.to ?? "bottom", S = stage.span(), pace = o.pace ?? S * 3.1, spin = (o.spin ?? 26) * (o.spin || n > .5 ? 1 : -1) * (o.spin ? 1 : .6 + n * .8), lift = t => ({ z: .05 * S * soft(seg(t, at - .22, .22)), y: up * r.h * .05 * soft(seg(t, at - .22, .22)), rz: -spin * .07 * soft(seg(t, at - .22, .22)) });
        const on = typeof o.on === "function" ? o.on(i, key) : o.on;
        if (on) { const X = (on.x ?? r.x) - r.x, Y = on.y - r.y, T = Math.sqrt(Math.abs(Y) / pace), hit = at + T, B = .16; falls.push(hit); say("stack", hit, o.landing === undefined ? { sound: o.sound === false ? false : undefined } : { sound: o.landing });
          return t => { if (t <= at) return lift(t); const k = clamp((t - at) / T), a = clamp((t - hit) / B), b = clamp((t - hit - B) / (B * .6)), hop = -Y * .05 * (4 * a * (1 - a) + .3 * 4 * b * (1 - b)), q = Math.max(0, t - hit), l = lift(at); return { x: X * k * k + (on.slide ?? 0) * (1 - Math.exp(-7 * q)), y: lerp(l.y, Y, k * k) + hop, z: lerp(l.z, on.z ?? 0, k), rz: lerp(l.rz, on.rz ?? 0, k ** 1.3) + (q > 0 ? 3 * Math.sign(on.rz || 1) * Math.exp(-9 * q) * Math.sin(24 * q) : 0) } } }
        const [dx, dy] = f === "bottom" ? [(n - .5) * r.w * 1.4, -up] : way(f, { w: 1, h: 1 });
        return t => { const l = lift(t); if (t <= at) return l; const q = t - at, d = q * q, gone = d * pace > S * 3; return { x: f === "bottom" ? dx * q : dx * d * pace, y: l.y + dy * d * pace, z: l.z * (1 + q), rz: l.rz + spin * q * 1.5, rx: f === "bottom" ? -34 * q : 0, o: gone ? 0 : 1 } } }, .05);
        if (falls.length) { out.lands = falls; out.land = Math.max(...falls) } return out },
      // 换位置：to 写另一样东西、坐标，或者每样各去哪的函数；shift:[x,y] 是从现在的地方挪多少。会跟着变大小，路上带一点弧度
      move: (spec, o) => act("move", spec, o, (key, at, i, list) => { const r = here(key, at), dst = o.shift ? { x: r.x + o.shift[0], y: r.y + o.shift[1] } : typeof o.to === "function" ? o.to(i, key, list) : o.to, q = dst && !stage.isPoint(dst) ? size(names(dst)[0]) : { x: r.x, y: r.y, ...dst }, k = o.scale ?? (q.w ? (o.match === "h" ? q.h / r.h : q.w / r.w) : 1), dx = q.x - r.x, dy = q.y - r.y, d = Math.hypot(dx, dy), go = o.go ?? clamp(.26 + .16 * d / stage.span(), .26, .55), bend = (o.arc ?? .07) * (noise(seed * 5 + i) > .5 ? 1 : -1);
        return t => { const g = swing(t, at, { go, wind: .17, back: Math.min(.06, .06 * stage.span() / 3 / (d || 1)), ...o.feel }), a = Math.sin(Math.PI * clamp(g)); return { x: dx * g - dy * bend * a, y: dy * g + dx * bend * a, z: (o.lift ?? .05) * stage.span() * a, s: Math.exp(Math.log(k) * clamp(g, -.2, 1.1)), rz: (q.rz ?? 0) * g + (o.lean ?? 5) * a * Math.sign(dx || 1) * (stage.solid ? -1 : 1) } } }, .05),
      // 拆开再拼好：从中心往外散，back 是拼回去的那一秒，不写就停在散开的样子
      split: (spec, o) => { const list = names(spec), b = stage.union(list.map(size)), spread = o.spread ?? .55; const out = act("split", spec, { gap: .018, ...o }, (key, at, i) => { const r = size(key), dx = r.x - b.x, dy = r.y - b.y, tilt = (noise(seed * 3 + i) - .5) * (o.tilt ?? 14), back = o.back === undefined ? Infinity : o.back + (at - o.at);
        return t => { const g = swing(t, at, o.feel) - swing(t, back, { go: .3, wind: .16 }); return { x: dx * spread * g, y: dy * spread * g, z: .04 * stage.span() * clamp(g), rz: tilt * g } } });
        if (o.back !== undefined) { say("stack", o.back, o); out.land = o.back } return out },
      // 自己写的动作也从这里走，镜头才知道它在哪。fn(t) 返回 {x,y,z,rx,ry,rz,s,o}
      pose: (spec, fn) => { names(spec).forEach((key, i) => custom.set(key, [...custom.get(key) ?? [], t => fn(t, i)])); return api },
      each: f => (hooks.push(f), api),
      // 画面上的一句话，够大，看得清，哪种场地都一样。**要紧的字** 会换颜色。until 不写就到下一句
      say(text, { at = 0, until, place = "bottom", size = 1, color = "#fff", mark = "#ffd873" } = {}) {
        if (!lines) { lines = []; const st = document.createElement("style"); st.textContent = ".oil-say{position:absolute;z-index:50;left:7%;right:7%;text-align:center;font:750 calc(var(--u)*6.1)/1.28 'Alibaba PuHuiTi 3.0','PingFang SC','Microsoft YaHei',sans-serif;letter-spacing:.02em;pointer-events:none;text-wrap:balance;text-shadow:0 0 .5em rgba(10,14,26,.55),0 .05em .1em rgba(10,14,26,.7)}.oil-say b{font-weight:inherit}.oil-say[data-low]::before{content:'';position:absolute;z-index:-1;inset:-1.6em -20vw -8vh;background:linear-gradient(transparent,rgba(8,11,24,.5))}"; document.head.append(st);
          hooks.push(t => lines.forEach((l, i) => { const end = l.until ?? lines.filter(m => m.at > l.at && m.place === l.place).reduce((a, m) => Math.min(a, m.at), Infinity), k = soft(seg(t, l.at - .12, .22)) * (end === Infinity ? 1 : 1 - soft(seg(t, end - .16, .14))); l.el.style.visibility = k > .004 ? "" : "hidden"; l.el.style.opacity = +k.toFixed(3); l.el.style.transform = `translateY(${((1 - k) * .35).toFixed(3)}em)` })) }
        const el = document.createElement("div"); el.className = "oil-say"; el.dataset.role = "subtitle"; el.dataset.key = ""; if (place === "bottom") el.dataset.low = ""; el.style.setProperty("--u", `calc(min(100vw,100vh)*${.01 * size})`); el.style[place === "top" ? "top" : "bottom"] = place === "middle" ? "44%" : "7%"; el.style.color = color;
        String(text).split(/\*\*/).forEach((s, i) => { const n = i % 2 ? document.createElement("b") : document.createTextNode(s); if (i % 2) { n.textContent = s; n.style.color = mark } el.append(n) }); document.body.append(el); lines.push({ el, at, until, place }); return api },
      sound: (at, what, o = {}) => { sounds.push({ kind: "extra", at, ...(typeof what === "string" ? { sample: what } : what), ...o }); return api },

      // ── 镜头，只有四种理由。at 是到位的那一秒，不写就接在上一镜停完之后，路上走多久由远近算
      close: aim((spec, o = {}) => look("close", spec, { fill: .62, ...o })),       // 推近看清一处
      wide: aim((spec = "all", o = {}) => look("wide", spec, { fill: whole(spec) ? stage.whole ?? .88 : .88, ...o })),  // 拉远看到全部
      follow: aim((spec, o = {}) => look("follow", spec, { fill: .3, ...o })),       // 跟着东西走
      through: aim((spec, o = {}) => look("through", spec, { fill: "cover", hold: .2, ...o })), // 穿过去进下一幕
    };
    function look(why, spec, o) {
      if (spec === undefined) throw new Error(`F.${why} 少写了看哪一样，例如 F.${why}("#card", {at:2})。要看整张画布写 F.wide({at:2})`);
      if (o.at !== undefined && !Number.isFinite(o.at)) throw new Error(`F.${why} 的 at 要写秒数，现在是 ${o.at}`);
      if (o.fill !== undefined && o.fill !== "cover" && !(o.fill > 0 && o.fill <= 6)) throw new Error(`F.${why} 的 fill 写 0 到 1，是它占画面几成，铺满写 "cover"。现在是 ${o.fill}`);
      if (views[0]?.auto) views.length = 0;
      if (o.at !== undefined && views.length && views.at(-1).at !== undefined && o.at <= views.at(-1).at) throw new Error("镜头要按先后写：" + why + " 的 at 不能早于上一镜");
      views.push({ why, spec, hold: .9, ...o, own: { at: o.at, take: o.take, settle: o.settle } }); replan(); return api;
    }

    // 素材没到齐之前量的不算数，到齐了从头再排一次
    function replan() { plan = null; swish.length = 0; for (const v of views) { v.at = v.own.at; v.take = v.own.take; v.keys = undefined; v.settle = v.own.settle } }

    // 一样东西在 t 秒的位置：原位加上所有动作，再加上它外面那层的
    function poseOf(key, t) {
      order ??= acts.reduce((m, a) => (m.has(a.key) ? m.get(a.key).push(a) : m.set(a.key, [a]), m), new Map());
      const p = { ...ZERO }; for (const a of order.get(key) ?? []) join(p, a.pose(t)); for (const f of custom.get(key) ?? []) join(p, f(t));
      return p;
    }
    // 是这里在动它，还是风格自己的动作在动它
    const driven = key => { for (let q = key; q; q = stage.parent(q)) if (order.has(q) || custom.has(q)) return true; return false };
    function boxOf(key, t) {
      const p = poseOf(key, t), r = stage.where && !driven(key) ? stage.where(key, t) : size(key), k = p.s; let b = { x: r.x + p.x, y: r.y + p.y, z: (r.z ?? 0) + p.z, w: r.w * k, h: r.h * k, d: r.d, w0: k };
      if (p.clip?.[2]) { const h = b.h * (1 - p.clip[2]); b.y += up * (b.h - h) / 2; b.h = h } // 往下长的东西，只算露出来的那截
      for (let q = stage.parent(key); q; q = stage.parent(q)) if (order.has(q) || custom.has(q)) { const R = size(q), P = poseOf(q, t); b = { ...b, x: R.x + P.x + (b.x - R.x) * P.s, y: R.y + P.y + (b.y - R.y) * P.s, w: b.w * P.s, h: b.h * P.s } }
      return b;
    }
    const target = (v, t) => { const list = v.keys ??= whole(v.spec) ? null : arr(v.spec).flatMap(names); const l = (list ?? (stage.fit ? stage.names() : null))?.map(k => boxOf(k, v.why === "follow" ? t : Math.max(t, v.settle ?? t))); return !l ? stage.all() : stage.fit?.(l, v) ?? (list ? stage.union(l) : stage.all()) };
    function goal(v, t) {
      const b = target(v, t), A = stage.aspect(), cover = v.fill === "cover";
      let W = cover ? Math.min(b.w, b.h * A) * .94 : Math.max(b.w, b.h * A) / v.fill;
      const [ox, oy] = v.offset ?? [0, 0]; W *= 1 - drift * clamp(t - v.at, 0, 4);
      return stage.limit({ x: b.x - ox * W, y: b.y + up * oy * W / A, z: b.z ?? 0, W, yaw: v.yaw ?? (stage.solid ? { close: 4, wide: -9, follow: -4, through: 0 }[v.why] : stage.tilt ? { close: -4, wide: 8, follow: 5, through: 0 }[v.why] : 0), pitch: v.pitch ?? (stage.tilt && v.why !== "through" ? 3 : 0), roll: v.roll ?? 0 }, v, v.why === "follow" ? t : Math.max(t, v.settle ?? t));
    }
    // 从一个画面走到另一个：远近按倍数走，平移跟着远近配合，要看的东西一直待在画面里；离得远就先退一点再过去
    function blend(a, b, k) {
      if (k <= 0) return a; if (k >= 1) return b;
      const r = b.W / a.W, L = Math.log(r), far = Math.hypot(b.x - a.x, b.y - a.y) / Math.max(a.W, b.W), hop = Math.log(Math.max(1, far * .8)) * Math.sin(Math.PI * k) ** 2;
      const w = Math.abs(L) < .02 ? k : (1 - r ** k) / (1 - r), m = { W: a.W * r ** k * Math.exp(hop), x: lerp(a.x, b.x, w), y: lerp(a.y, b.y, w), z: lerp(a.z, b.z, w) };
      for (const n of ["yaw", "pitch", "roll"]) m[n] = lerp(a[n], b[n], k); return m;
    }
    function planned() {
      if (plan) return plan; if (!views.length) { look("wide", "all", { fill: 1, at: 0 }); views[0].auto = true }
      views.forEach((v, i) => { const p = views[i - 1]; if (!p) { v.at ??= 0; v.take = 0; v.settle = v.at; return }
        const from = goal(p, v.at ?? p.at + p.hold), to = goal({ ...v, at: 1e9 }, v.at ?? p.at + p.hold + .8), far = Math.hypot(to.x - from.x, to.y - from.y) / Math.max(from.W, to.W) + Math.abs(Math.log(to.W / from.W)) * .75;
        v.take ??= clamp(.46 + .3 * far, .5, 1.25); v.at ??= p.at + p.hold + v.take; v.take = Math.min(v.take, v.at - p.at); v.settle = v.at; v.far = far;
        if (far > .5 && v.sound !== false) say("camera", v.at - v.take * .52, v, {}, swish) });
      return plan = views;
    }
    function raw(t) {
      const vs = planned(), from = i => i < vs.length ? i ? vs[i].at - vs[i].take : -1e9 : 1e9;
      const pull = (m, i) => stage.pull ? stage.pull(m, from(i), from(i + 1), t) : m;
      // 过渡走完时 blend 只取后一个镜头。每个平滑采样从最后一个已经到位的镜头算起。
      let start = 0;
      for (let i = 1; i < vs.length; i++) {
        const a = from(i); if (t <= a) break;
        if ((t - a) / vs[i].take >= 1) start = i;
      }
      let m = pull(goal(vs[start], t), start);
      for (let i = start + 1; i < vs.length; i++) {
        const a = from(i); if (t <= a) break;
        m = pull(blend(m, goal(vs[i], t), cam((t - a) / vs[i].take)), i);
      }
      return m;
    }
    // 起步和停下的折角磨圆，镜头速度不会突跳
    function view(t) {
      if (stage.free) return stage.free(t);
      const m = { x: 0, y: 0, z: 0, W: 0, yaw: 0, pitch: 0, roll: 0 }; let n = 0;
      for (let j = -3; j <= 3; j++) { const q = Math.exp(-j * j / 4), v = raw(Math.max(0, t + j * blur)); n += q; for (const k in m) m[k] += q * (k === "W" ? Math.log(v.W) : v[k]) }
      for (const k in m) m[k] /= n; m.W = Math.exp(m.W);
      for (const k of kicks) { const q = t - k.at; if (q > 0 && q < .5) m.y += k.amp * m.W * Math.exp(-11 * q) * Math.sin(26 * q) * up }
      return m;
    }
    const keys = () => new Set([...acts.map(a => a.key), ...custom.keys()]);
    Object.assign(api, {
      view, box: (spec, t) => stage.union(names(spec).map(k => boxOf(k, t))), shots: planned, acts, swing,
      render(t, inner) { api.last = [t, inner]; if (stage.fresh?.()) replan(); planned(); if (!told) { told = true; const list = api.sounds().filter(s => s.at < (global.DURATION ?? Infinity)); if (list.length) OilKit.events?.register({ id: "shots-" + (shots.count = (shots.count ?? 0) + 1), kind: "style-move", subject: "shots", layer: "authored", tStart: list[0].at, tEnd: list.at(-1).at, attributes: { sounds: list } }) } const put = q => { for (const h of hooks) h(q); for (const k of keys()) stage.apply(k, poseOf(k, q)) }; return stage.frame(t, q => { put(q); return view(q) }, inner, put) },
      // 音效单，直接写进 cues.json 的 events
      sounds() { planned(); return [...sounds, ...swish].map(({ kind, ...s }, i) => ({ id: kind + "-" + (i + 1), ...s, ...(s.sample && !s.sample.includes("/") ? { align: "attack" } : {}) })).sort((a, b) => a.at - b.at) },
      // 看片时自己报三件事：前后两镜没有东西接着、停太久没有新变化、主角不够大
      review(end = global.DURATION) {
        const out = [], vs = planned(), n = v => ({ close: "推近", wide: "拉远", follow: "跟着走", through: "穿过去" })[v.why];
        const inside = (b, m) => { const H = m.W / stage.aspect(), w = Math.min(b.x + b.w / 2, m.x + m.W / 2) - Math.max(b.x - b.w / 2, m.x - m.W / 2), h = Math.min(b.y + b.h / 2, m.y + H / 2) - Math.max(b.y - b.h / 2, m.y - H / 2); return w > 0 && h > 0 ? w * h / (b.w * b.h) : 0 };
        const pool = [...new Set([...keys(), ...vs.flatMap(v => v.keys ?? [])])];
        for (let i = 1; i < vs.length; i++) { const a = vs[i].at - vs[i].take, b = vs[i].at, N = 12;
          // 一路走过去，每一小段前后都要看得见同一样东西
          const seen = [...Array(N + 1)].map((_, j) => { const t = lerp(a, b, j / N), m = view(t); return new Set(pool.filter(k => poseOf(k, t).o > .2 && inside(boxOf(k, t), m) > .25)) });
          if (seen.some((s, j) => j && ![...s].some(k => seen[j - 1].has(k)))) out.push(`${a.toFixed(1)} 到 ${b.toFixed(1)} 秒${n(vs[i])}时，前后两个画面没有同一样东西，观众会断一下。留一样东西跟过去`) }
        const events = global.__OIL_EVENTS__, others = (Array.isArray(events) ? events : events?.events ?? []).filter(e => e.subject !== "shots").flatMap(e => [e.tStart, e.tEnd]);
        const busy = [...acts.flatMap(a => a.from === undefined ? [a.at] : [...Array(Math.ceil(a.at - a.from) + 1)].map((_, i) => Math.min(a.at, a.from + i))), ...others, ...vs.slice(1).flatMap(v => [v.at - v.take, v.at]), 0].filter(t => t <= end).sort((a, b) => a - b);
        busy.forEach((t, i) => { const next = busy[i + 1]; if (next !== undefined && next - t > 2) out.push(`${t.toFixed(1)} 到 ${next.toFixed(1)} 秒画面没有新变化，让主角再变一次，或者剪短`) });
        for (const v of vs) if (v.why === "close" && v.keys && typeof v.fill === "number" && v.fill < .4) out.push(`${v.at.toFixed(1)} 秒说要看清一处，主角只占画面 ${Math.round(v.fill * 100)}%，至少四成`);
        out.push(...stage.review?.(vs, api) ?? []); return out;
      },
    });
    OilKit.actor?.play({ stage, api, names, size, poseOf, boxOf, acts, custom, hooks, say, swing, touch: () => { order = null } });
    stage.attach?.(api); (global.__oilFilm ??= []).push(api);
    // 看片时要知道镜头动过没有：远近各是多少，左右走了几屏
    global.__oilLens ??= () => { const end = Number(global.DURATION) || 0, list = []; for (let t = 0; t <= end; t += .1) list.push(view(t)); const w = Math.min(...list.map(v => v.W)), far = k => Math.max(...list.map(v => v[k])) - Math.min(...list.map(v => v[k])); return { views: list.map(v => 1 / v.W), pan: Math.hypot(far("x"), far("y")) / w, shots: [] } };
    (global.__oilAsk ??= []).push(() => { try { return api.review() } catch (e) { return ["镜头检查没跑完：" + e.message] } });
    return api;
  }

  // ── 平面：world 是一块普通页面，里面的元素照常用 CSS 摆好
  shots.flat = (world, { bounds = false } = {}) => {
    world = typeof world === "string" ? document.querySelector(world) : world;
    if (!world) throw new Error("镜头工具找不到画布");
    const rests = new Map(), base = new Map(), W = () => innerWidth, H = () => innerHeight, wide = () => world.offsetWidth ?? world.clientWidth, tall = () => world.offsetHeight ?? world.clientHeight, drawn = e => typeof SVGElement !== "undefined" && e instanceof SVGElement && !!e.ownerSVGElement;
    world.style.transformOrigin = "0 0";
    const quiet = f => { const w = world.style.transform, old = [...base].map(([e]) => [e, e.style.transform]); world.style.transform = "none"; for (const [e, b] of base) e.style.transform = b.svg ? b.own : b.transform; try { return f() } finally { world.style.transform = w; for (const [e, v] of old) e.style.transform = v } };
    const measure = () => { const o = world.getBoundingClientRect(), z = o.width / wide() || 1; return e => { const b = e.getBoundingClientRect(); return { x: (b.x - o.x + b.width / 2) / z, y: (b.y - o.y + b.height / 2) / z, w: b.width / z, h: b.height / z } } };
    // SVG 里的东西：位移按它自己的单位算，绕着自己转，原来写的 transform 照样算数
    const svgBase = e => { const own = e.style.transform, box = quiet(() => { const c = getComputedStyle(e).transform, m = new DOMMatrix(c === "none" ? "" : c), b = e.getBBox(), k = e.parentNode.getScreenCTM?.(), z = (world.getBoundingClientRect().width / wide() || 1); return { m, b, unit: (k ? Math.hypot(k.a, k.b) : 1) / z || 1 } }); return { ...box, own, svg: true, transform: "", shadow: "", opacity: +getComputedStyle(e).opacity } };
    const origin = h => h ? `${50 + 50 * h[0]}% ${50 + 50 * h[1]}%` : "50% 50%";
    const f = {
      solid: false, up: -1, aspect: () => W() / H(), span: () => H() * (f.unit ?? 1), all: () => ({ x: wide() / 2, y: tall() / 2, w: wide(), h: tall() }), world, quiet, measure,
      items: s => s?.nodeType ? [s] : s?.el?.nodeType ? [s.el] : typeof s === "string" ? (s === "all" || world.matches(s) ? [world] : [...world.querySelectorAll(s)]) : Array.isArray(s) ? s.flatMap(f.items) : [], isPoint: d => !d.nodeType && !d.el && typeof d === "object" && !Array.isArray(d),
      rest: e => { if (!rests.has(e)) { const b = quiet(() => measure()(e)); if (!b.w || !b.h) throw new Error(`镜头工具量不到「${e.id || e.className || e.localName}」的大小，它还没显示出来。先让页面画出第一帧，再写镜头和动作`); rests.set(e, b) } return rests.get(e) },
      remeasure: () => rests.clear(),
      parent: e => { const p = e.parentElement; return !p || p === world || !world.contains(p) ? null : p },
      union: l => { const x0 = Math.min(...l.map(b => b.x - b.w / 2)), x1 = Math.max(...l.map(b => b.x + b.w / 2)), y0 = Math.min(...l.map(b => b.y - b.h / 2)), y1 = Math.max(...l.map(b => b.y + b.h / 2)); return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, w: x1 - x0, h: y1 - y0, z: 0 } },
      limit: m => { if (!bounds) return m; const w = wide(), h = tall(), A = W() / H(); m.W = Math.min(m.W, w, h * A); const a = m.W / 2, b = a / A; m.x = clamp(m.x, a, w - a); m.y = clamp(m.y, b, h - b); return m },
      apply(e, p) {
        if (!base.has(e) && drawn(e)) base.set(e, svgBase(e));
        if (!base.has(e)) { const c = getComputedStyle(e); base.set(e, { transform: e.style.transform, shadow: c.boxShadow === "none" ? "" : c.boxShadow, opacity: +c.opacity }) }
        const b = base.get(e), st = e.style, r = f.rest(e), n = v => +v.toFixed(3), still = !p.x && !p.y && !p.z && !p.rx && !p.ry && !p.rz && p.s * p.sx === 1 && p.s * p.sy === 1;
        st.visibility = p.o <= .004 ? "hidden" : ""; st.opacity = p.o * b.opacity >= .999 ? "" : n(p.o * b.opacity);
        if (b.svg) {
          const h = p.hinge ?? [0, 0], at = new DOMPoint(b.b.x + b.b.width * (.5 + h[0] / 2), b.b.y + b.b.height * (.5 + h[1] / 2)).matrixTransform(b.m), k = b.unit, m = b.m, z = Math.max(0, p.z) / k;
          st.transformBox = "view-box"; st.transformOrigin = "0 0";
          st.transform = still ? b.own : `translate(${n(at.x + p.x / k)}px,${n(at.y + p.y / k)}px) rotate(${n(p.rz)}deg) scale(${n(p.s * p.sx * Math.cos(p.ry / 57.2958))},${n(p.s * p.sy * Math.cos(p.rx / 57.2958))}) translate(${n(-at.x)}px,${n(-at.y)}px) matrix(${[m.a, m.b, m.c, m.d, m.e, m.f].map(v => +v.toFixed(5)).join(",")})`;
          if (e.dataset.shadow !== "none") st.filter = z > .6 ? `drop-shadow(${n(z * .2)}px ${n(z * .45)}px ${n(z * .3)}px rgba(15,23,42,.2))` : "";
          const c = p.clip?.some(Boolean) && p.clip; st.clipPath = c ? `inset(${c.map(v => n(v * 100) + "%").join(" ")}) fill-box` : ""; return;
        }
        // 转的时候近大远小，深度跟这样东西自己的大小走
        st.transformOrigin = origin(p.hinge); const deep = p.rx || p.ry ? `perspective(${Math.round(2.6 * Math.max(r.w, r.h))}px) ` : "";
        st.transform = still ? b.transform : `translate(${n(p.x)}px,${n(p.y)}px) ${deep}rotateX(${n(p.rx)}deg) rotateY(${n(p.ry)}deg) rotate(${n(p.rz)}deg) scale(${n(p.s * p.sx)},${n(p.s * p.sy)}) ${b.transform}`;
        // 主灯在左上。贴着时影子小而实，抬起来又大又软
        const z = Math.max(0, p.z) / (p.s || 1); if (e.localName === "svg") { st.filter = z > .6 && e.dataset.shadow !== "none" ? `drop-shadow(${n(z * .2)}px ${n(z * .45)}px ${n(z * .3)}px rgba(15,23,42,.22))` : "" } else st.boxShadow = z > .6 && e.dataset.shadow !== "none" ? [b.shadow, `${n(z * .22)}px ${n(z * .5)}px ${n(z * .9)}px rgba(15,23,42,${n(.2 * clamp(z / 30))})`].filter(Boolean).join(",") : b.shadow;
        const c = p.clip?.some(Boolean) && p.clip; st.clipPath = c ? `inset(${c.map(v => n(v * 100) + "%").join(" ")})` : "";
      },
      frame(t, pose, inner) { world.style.transform = "none"; const v = pose(t), z = W() / v.W, wait = inner?.(t); world.style.transform = `translate(${(W() / 2 - v.x * z).toFixed(2)}px,${(H() / 2 - v.y * z).toFixed(2)}px) scale(${z.toFixed(5)})${v.roll ? ` rotate(${v.roll}deg)` : ""}`; return wait?.then ? wait.then(() => v) : v },
      // 关键的字：到位以后够不够大，有没有被别的东西压住
      review(vs, api) { const out = [], was = api.last;
        for (const v of vs) { const t = v.at + Math.min(.5, v.hold / 2), m = api.view(t); for (const e of (v.keys ?? []).flatMap(k => [k, ...k.querySelectorAll("[data-key]")]).filter(e => e.matches("[data-key]"))) {
          const px = parseFloat(getComputedStyle(e).fontSize) * W() / m.W / Math.min(W() / 1920, H() / 1080), say = e.textContent.trim().slice(0, 10); if (px < 34) out.push(`${t.toFixed(1)} 秒「${say}」在画面上只有 ${Math.round(px)} 像素高，手机上看不清，推近一点或放大`);
          api.render(t); const b = e.getBoundingClientRect(), hit = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2); if (hit && b.width && !e.contains(hit) && !hit.contains(e)) out.push(`${t.toFixed(1)} 秒「${say}」被别的东西挡住了`) } } if (was) api.render(...was); return out },
    };
    return f;
  };

  // ── 风格自己的舞台：S.sheet、S.desktop、S.device 这些返回的东西。里面的东西由风格的动作带着走，镜头要问它此刻在哪
  shots.host = (D, { bounds } = {}) => {
    const turn = D.el.style.transformOrigin, f = shots.flat(D.el, { bounds: bounds ?? !D.drive }), seen = new Map(), STEP = 1 / 30, play = t => { const w = D.el.style.transform; if (!D.drive) D.el.style.transform = "none"; try { return (D.play ?? D.render)(t) } finally { D.el.style.transform = w } }, rest = f.rest, items = f.items, frame = f.frame, limit = f.limit, apply = f.apply; if (D.drive) D.el.style.transformOrigin = turn;
    let asking = false, ready = false, begun = false, room = null, memo = new Map(), held = new Map();
    const calm = () => document.readyState === "complete" && document.fonts.status === "loaded" && [...document.images].every(i => i.complete), probe = (e, t) => { asking = true; try { play(t); return f.quiet(() => f.measure()(e)) } finally { asking = false } };
    // 开头还没露面的，往后找它第一次有大小的时候
    const first = e => { let b; for (let t = 0; t < (Number(global.DURATION) || 20); t += .2) { b = probe(e, t); if (b.w && b.h) return b } return b };
    const end = () => Number(global.DURATION) || 20, slot = (e, i) => { let l = seen.get(e); if (!l) seen.set(e, l = new Map());
      if (!l.has(i)) if (D.drive) for (let k = 0; k <= Math.ceil(end() / STEP) + 1; k++) l.set(k, probe(e, k * STEP)); else l.set(i, probe(e, i * STEP));
      let b = l.get(i) ?? l.get(l.size - 1); if (!b.w || !b.h) b = first(e); return b };
    return Object.assign(f, {
      thick: e => !!D.thick?.has(e), apply: (e, p) => D.thick?.has(e) ? D.thick.set(e, p) : apply(e, p),
      whole: 1, tilt: !!D.tilt, span: () => D.height ?? D.H ?? innerHeight,
      items: s => { if (typeof s === "string") { const own = D.windows?.get?.(s)?.el ?? D.rows?.get?.(s)?.b; if (own) return [own] } return Array.isArray(s) ? s.flatMap(f.items) : items(s) },
      rest: e => { if (D.thick?.has(e)) { const b = OilKit.acting.within(D.el)(e); return { x: b.x + b.w / 2, y: b.y + b.h / 2, w: b.w, h: b.h } } if (!begun) { begun = true; asking = true; try { play(0) } catch { /* 舞台上还没东西 */ } finally { asking = false } } const b = f.quiet(() => f.measure()(e)); if (!b.w || !b.h) { const late = first(e); if (late?.w && late.h) { held.set(e, late); return late } } return held.get(e) ?? (b.w && b.h ? (held.set(e, b), b) : rest(e)) },
      where: (e, t) => { if (e === D.el) return f.all(); const q = Math.min(Math.max(0, t), end()) / STEP, i = Math.floor(q + 1e-6), k = q - i, a = slot(e, i); if (k < 1e-3) return a; const b = slot(e, i + 1); return { x: lerp(a.x, b.x, k), y: lerp(a.y, b.y, k), w: lerp(a.w, b.w, k), h: lerp(a.h, b.h, k) } },
      // 字幕和人像占着的地方让出来
      limit: (m, v, t) => { if (D.thick && v?.pitch) m = D.thick.frame(m, v, (v.keys ?? [D.el]).map(k => [k, D.film.box(k, t)]), t); if (D.clearing && v?.fill !== "cover") { room ??= D.clearing(); const w = room[2] - room[0], h = room[3] - room[1]; if (w < .999 || h < .999) { m.W /= Math.min(w, h); m.x -= ((room[0] + room[2]) / 2 - .5) * m.W; m.y -= ((room[1] + room[3]) / 2 - .5) * m.W / f.aspect() } } return limit(m, v) },
      fresh: () => { if (asking) return false; const again = D.thick?.plan(); if (ready && !again) return false; ready = calm(); held.clear(); seen.clear(); memo.clear(); room = null; begun = false; return true },
      pull: D.pull && ((m, a, b, t) => D.pull(m, a, b, t)),
      attach: api => (D.film = api, D.drive)?.(t => { if (asking) return null; if (!memo.has(t)) { if (memo.size > 4000) memo.clear(); memo.set(t, api.view(t)) } return memo.get(t) }),
      frame: (t, pose, inner, put) => { D.thick?.use(put); if (!D.drive) return frame(t, pose, q => { const a = D.render(q), b = inner?.(q); return a?.then ? a : b }); const v = pose(t), a = D.render(t), b = inner?.(t); return a?.then ? a.then(() => v) : b?.then ? b.then(() => v) : v },
    });
  };
  // 给什么都能接：选择器、元素、风格的舞台、立体场景。什么都不给就自己找
  shots.stage = (s, o = {}) => {
    if (s?.frame && s.rest) return s;
    if (s?.el?.nodeType && typeof s.render === "function") return shots.host(s, o);
    if (s === undefined && !(s = document.querySelector("#world"))) {
      s = document.createElement("div"); s.id = "world"; s.style.cssText = "position:absolute;left:0;top:0;width:100vw;height:100vh";
      s.append(...[...document.body.childNodes].filter(n => !(n.nodeType === 1 && (/^(script|style|link|template)$/.test(n.localName) || n.matches("[data-oil-overlay],[data-talk],[data-role=subtitle]"))))); document.body.prepend(s);
    }
    const e = typeof s === "string" ? document.querySelector(s) : s; if (!e?.nodeType) throw new Error(`镜头工具找不到画布 ${s}。写 OilKit.shots("#world")，或者把风格给的舞台交给它`);
    // 画布正好一屏，镜头就不照到边外面
    const w = e.offsetWidth ?? e.clientWidth, h = e.offsetHeight ?? e.clientHeight; return shots.flat(e, { bounds: o.bounds ?? (w <= innerWidth * 1.02 && h <= innerHeight * 1.02) });
  };
  OilKit.shots = shots;
  // 立体场景用到才载入
  OilKit.depth = async (paper, o) => (await import("/__kit__/depth.js")).depth(paper, o);
  OilKit.real = async o => { const m = await import("/__kit__/real.js"); return Object.assign(await m.real(o), { pen: m.pen, material: m.material, slab: m.slab, sketch: m.sketch, texture: m.texture }) };
})(window);
