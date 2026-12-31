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
