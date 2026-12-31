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
