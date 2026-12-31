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
