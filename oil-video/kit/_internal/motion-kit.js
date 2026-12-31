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
