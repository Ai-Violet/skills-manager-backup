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
