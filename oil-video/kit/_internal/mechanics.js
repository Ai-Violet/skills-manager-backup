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
