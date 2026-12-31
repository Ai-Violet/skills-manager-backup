#!/usr/bin/env node
// Oil Video 2.6 — Universal External Media Prep, Privacy/Face Screening & Proxy Slicer (`media-prep.mjs`)
// Modes:
//   node kit/oil.mjs media-prep inspect <video.mp4> --out <dir> [--step 3] [--faces]
//   node kit/oil.mjs media-prep split-shots <video.mp4> --out <dir> [--threshold 14] [--min-dur 1.2]
//   node kit/oil.mjs media-prep clip <video.mp4> --range 12.5..24.0 --out <clip.mp4> [--crop W:H:X:Y] [--ratio 16:9|9:16|3:4|1:1] [--mute] [--source "YouTube · Author"] [--manifest clips.json] [--id demo-1]
//   node kit/oil.mjs media-prep quote-shot <url-or-html> --find "<phrase>" --out <card.png> [--width 1280] [--pad 28] [--highlight "#FFE066"]
//   node kit/oil.mjs media-prep fetch-logo <domain-or-url> --out <logo.svg|logo.png>
//   node kit/oil.mjs media-prep probe-site <url> --out <dir> [--width 1440] [--height 900] [--timeout 25000] [--wait 600]
//   node kit/oil.mjs media-prep fetch-video <url> --out <dir>
import {execFileSync,spawnSync} from "./run.cjs";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { tmpdir } from "node:os";
import { probeVideo } from "./cmp.mjs";
import { runVisionFaces } from "./vision-helpers.mjs";
import { launchMutedChrome } from "./chrome-muted.mjs";

const RATIOS = {
  "16:9": [1920, 1080],
  "9:16": [1080, 1920],
  "3:4": [1080, 1440],
  "1:1": [1080, 1080],
};

const USAGE =
  "Usage:\n" +
  "  node kit/oil.mjs media-prep inspect <video.mp4> --out <dir> [--step 3] [--faces]\n" +
  "  node kit/oil.mjs media-prep split-shots <video.mp4> --out <dir> [--threshold 14] [--min-dur 1.2]\n" +
  "  node kit/oil.mjs media-prep clip <video.mp4> --range a..b --out <clip.mp4> [--crop W:H:X:Y] [--ratio 16:9] [--mute] [--source '...'] [--manifest clips.json] [--id name]\n" +
  "  node kit/oil.mjs media-prep quote-shot <url-or-html> --find '<phrase>' --out <card.png> [--width 1280] [--pad 28] [--highlight '#FFE066']\n" +
  "  node kit/oil.mjs media-prep fetch-logo <domain-or-url> --out <logo.svg|logo.png>\n" +
  "  node kit/oil.mjs media-prep probe-site <url> --out <dir> [--width 1440] [--height 900] [--timeout 25000] [--wait 600]\n" +
  "  node kit/oil.mjs media-prep fetch-video <url> --out <dir>\n\n" +
  "Options: --out, --step, --faces, --threshold, --min-dur, --find, --width, --height, --timeout, --wait, --pad, --highlight, --range, --crop, --ratio, --mute, --source, --manifest, --id, --fps, -h/--help";

const [mode, ...rest] = process.argv.slice(2);
if (mode === "-h" || mode === "--help" || rest.includes("-h") || rest.includes("--help")) {
  console.log(USAGE);
  process.exit(0);
}
if (!mode || !["inspect", "split-shots", "clip", "quote-shot", "fetch-logo", "probe-site", "fetch-video"].includes(mode)) {
  console.error(USAGE);
  process.exit(1);
}

const { values: opts, positionals: inputs } = parseArgs({
  args: rest,
  allowPositionals: true,
  options: {
    out: { type: "string" },
    step: { type: "string", default: "3" },
    faces: { type: "boolean" },
    threshold: { type: "string", default: "14" },
    "min-dur": { type: "string", default: "1.2" },
    find: { type: "string" },
    width: { type: "string" },
    height: { type: "string" },
    timeout: { type: "string", default: "25000" },
    wait: { type: "string", default: "600" },
    pad: { type: "string", default: "28" },
    highlight: { type: "string", default: "#FFE066" },
    range: { type: "string" },
    crop: { type: "string" },
    ratio: { type: "string" },
    mute: { type: "boolean" },
    source: { type: "string", default: "" },
    manifest: { type: "string" },
    id: { type: "string" },
    fps: { type: "string" },
  },
});

if (mode === "inspect") {
  const video = inputs[0];
  if (!video) { console.error("inspect requires <video.mp4>"); process.exit(1); }
  const absVideo = resolve(video);
  const outDir = resolve(opts.out || "media-inspect");
  await mkdir(outDir, { recursive: true });
  const info = probeVideo(absVideo);
  const stepSec = Math.max(0.5, Number(opts.step) || 3);
  const sampleFps = Number((1 / stepSec).toFixed(4));
  const tileW = info.width >= info.height ? 480 : 320;
  const tileH = Math.max(2, Math.round((tileW * info.height) / info.width / 2) * 2);

  // Single-pass contact sheet for quick visual & credential inspection
  const sheetPath = join(outDir, "contact-sheet.jpg");
  const vfText =
    `fps=${sampleFps},scale=${tileW}:${tileH}:force_original_aspect_ratio=decrease,pad=${tileW}:${tileH}:(ow-iw)/2:(oh-ih)/2:color=0x111318,` +
    `drawbox=x=6:y=6:w=120:h=24:color=black@0.68:t=fill,drawtext=text='t=%{pts\\:flt}s':fontcolor=white:fontsize=14:x=12:y=11,` +
    `tile=4x4:padding=4:margin=4:color=0x141418`;
  const vfPlain =
    `fps=${sampleFps},scale=${tileW}:${tileH}:force_original_aspect_ratio=decrease,pad=${tileW}:${tileH}:(ow-iw)/2:(oh-ih)/2:color=0x111318,` +
    `tile=4x4:padding=4:margin=4:color=0x141418`;
  try {
    execFileSync("ffmpeg", ["-y", "-v", "error", "-i", absVideo, "-vf", vfText, "-vsync", "vfr", "-q:v", "2", join(outDir, "sheet-%02d.jpg")]);
  } catch {
    execFileSync("ffmpeg", ["-y", "-v", "error", "-i", absVideo, "-vf", vfPlain, "-vsync", "vfr", "-q:v", "2", join(outDir, "sheet-%02d.jpg")]);
  }
  const sheets = (await readdir(outDir)).filter((f) => /^sheet-\d+\.jpg$/.test(f)).sort().map((f) => join(outDir, f));

  // Optional macOS Vision face detection (flags talking-head vs clean demo intervals)
  let faceReport = null;
  if (opts.faces && process.platform === "win32") {
    faceReport = { supported: false, reason: (await runVisionFaces([])).reason };
  } else if (opts.faces) {
    const tmp = await mkdtemp(join(tmpdir(), "oil-face-scan-"));
    try {
      execFileSync("ffmpeg", [
        "-y", "-v", "error", "-i", absVideo,
        "-vf", `fps=${sampleFps},scale=480:-2`,
        "-q:v", "4", join(tmp, "f_%04d.jpg"),
      ]);
      const files = (await readdir(tmp)).filter((f) => f.endsWith(".jpg")).sort().map((f) => join(tmp, f));
      const scan = await runVisionFaces(files);
      if (scan.supported) {
        const samples = scan.results.map((r, idx) => {
          const maxArea = (r.faces || []).reduce((m, f) => Math.max(m, f.areaRatio || 0), 0);
          const kind = (r.faces || []).length === 0 ? "clean" : (maxArea >= 0.04 ? "full-face" : "pip-or-small");
          return { t: Number((idx * stepSec).toFixed(2)), count: (r.faces || []).length, maxArea: Number(maxArea.toFixed(4)), kind };
        });
        const cleanRanges = [];
        let start = null;
        for (const s of samples) {
          if (s.kind === "clean" && start == null) start = s.t;
          else if (s.kind !== "clean" && start != null) {
            cleanRanges.push([start, s.t]);
            start = null;
          }
        }
        if (start != null) cleanRanges.push([start, Number(info.duration.toFixed(2))]);
        faceReport = { supported: true, stepSec, cleanRanges, faceSamples: samples.filter((s) => s.kind !== "clean") };
      } else {
        faceReport = { supported: false, reason: scan.reason };
      }
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  }

  const report = { ok: true, mode: "inspect", video: absVideo, ...info, sheets, faces: faceReport };
  const jsonPath = join(outDir, "inspect.json");
  await writeFile(jsonPath, JSON.stringify(report, null, 2) + "\n");
  console.log(JSON.stringify({ ok: true, json: jsonPath, ...info, sheets: sheets.length, cleanRanges: faceReport?.cleanRanges ?? null }));
} else if (mode === "split-shots") {
  const video = inputs[0];
  if (!video) { console.error("split-shots requires <video.mp4>"); process.exit(1); }
  const absVideo = resolve(video);
  const outDir = resolve(opts.out || "shots-pool");
  await mkdir(outDir, { recursive: true });
  const info = probeVideo(absVideo);
  const thr = Math.max(4, Number(opts.threshold) || 14);
  const minDur = Math.max(0.4, Number(opts["min-dur"]) || 1.2);

  // Single-pass 15fps grayscale MAD shot boundary detector
  const SW = 96, SH = 54, SFPS = 15;
  const raw = execFileSync(
    "ffmpeg",
    ["-v", "error", "-i", absVideo, "-vf", `fps=${SFPS},scale=${SW}:${SH},format=gray`, "-f", "rawvideo", "pipe:1"],
    { maxBuffer: 128 * 1024 * 1024 },
  );
  const fSize = SW * SH;
  const nFrames = Math.floor(raw.length / fSize);
  const cuts = [0];
  for (let f = 1; f < nFrames; f++) {
    const off = f * fSize, prev = (f - 1) * fSize;
    let sum = 0;
    for (let p = 0; p < fSize; p++) sum += Math.abs(raw[off + p] - raw[prev + p]);
    const mad = sum / fSize;
    const t = f / SFPS;
    if (mad >= thr && t - cuts[cuts.length - 1] >= minDur) {
      cuts.push(Number(t.toFixed(2)));
    }
  }
  if (info.duration - cuts[cuts.length - 1] >= 0.4) cuts.push(Number(info.duration.toFixed(2)));
  else cuts[cuts.length - 1] = Number(info.duration.toFixed(2));

  const shots = [];
  for (let i = 0; i < cuts.length - 1; i++) {
    const start = cuts[i], end = cuts[i + 1];
    const dur = Number((end - start).toFixed(2));
    if (dur < 0.35) continue;
    shots.push({
      id: `shot-${String(shots.length + 1).padStart(2, "0")}`,
      start,
      end,
      dur,
      mid: Number(((start + end) * 0.5).toFixed(2)),
      usedBy: null,
    });
  }

  // Export one labeled thumbnail sheet of shot midpoints for instant deduplicated shot picking
  let sheetPath = null;
  if (shots.length > 0) {
    const tmp = await mkdtemp(join(tmpdir(), "oil-split-shots-"));
    try {
      const tileW = info.width >= info.height ? 480 : 320;
      const tileH = Math.max(2, Math.round((tileW * info.height) / info.width / 2) * 2);
      const maxThumb = Math.min(shots.length, 32);
      for (let i = 0; i < maxThumb; i++) {
        const s = shots[i];
        const safeT = Math.min(Math.max(0, s.mid), Math.max(0, info.duration - 0.08));
        const lbl = `${s.id}  ${s.start.toFixed(1)}-${s.end.toFixed(1)}s`;
        const vfText = `scale=${tileW}:${tileH}:force_original_aspect_ratio=decrease,pad=${tileW}:${tileH}:(ow-iw)/2:(oh-ih)/2:color=0x111318,drawbox=x=6:y=6:w=190:h=24:color=black@0.72:t=fill,drawtext=text='${lbl}':expansion=none:fontcolor=white:fontsize=14:x=12:y=11`;
        const vfPlain = `scale=${tileW}:${tileH}:force_original_aspect_ratio=decrease,pad=${tileW}:${tileH}:(ow-iw)/2:(oh-ih)/2:color=0x111318`;
        const outF = join(tmp, `m_${String(i).padStart(2, "0")}.jpg`);
        try {
          execFileSync("ffmpeg", ["-y", "-v", "error", "-ss", safeT.toFixed(3), "-i", absVideo, "-vframes", "1", "-vf", vfText, "-q:v", "2", outF]);
        } catch {
          execFileSync("ffmpeg", ["-y", "-v", "error", "-ss", safeT.toFixed(3), "-i", absVideo, "-vframes", "1", "-vf", vfPlain, "-q:v", "2", outF]);
        }
      }
      sheetPath = join(outDir, "shots-sheet.jpg");
      const cols = Math.min(4, maxThumb);
      const rows = Math.ceil(maxThumb / cols);
      execFileSync("ffmpeg", ["-y", "-v", "error", "-i", join(tmp, "m_%02d.jpg"), "-vf", `tile=${cols}x${rows}:padding=4:margin=4:color=0x141418`, "-q:v", "2", sheetPath]);
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  }

  const poolPath = join(outDir, "shots-pool.json");
  await writeFile(poolPath, JSON.stringify({ ok: true, mode: "split-shots", source: absVideo, ...info, shotCount: shots.length, sheet: sheetPath, shots }, null, 2) + "\n");
  console.log(JSON.stringify({ ok: true, mode: "split-shots", pool: poolPath, sheet: sheetPath, shotCount: shots.length }));
} else if (mode === "quote-shot") {
  const target = inputs[0];
  if (!target || !opts.find || !opts.out) {
    console.error("quote-shot requires <url-or-html> --find '<phrase>' --out <card.png>");
    process.exit(1);
  }
  const outPath = resolve(opts.out);
  await mkdir(dirname(outPath), { recursive: true });
  const isHttp = /^https?:\/\//i.test(target);
  const navUrl = isHttp ? target : `file://${resolve(target)}`;
  const viewW = Math.max(640, Number(opts.width) || 1280);
  const pad = Math.max(8, Number(opts.pad) || 28);
  const hlColor = opts.highlight || "#FFE066";
  const errors = [];
  const browser = await launchMutedChrome(errors);
  try {
    await browser.call("Emulation.setDeviceMetricsOverride", { width: viewW, height: 900, deviceScaleFactor: 2, mobile: false });
    await browser.call("Page.navigate", { url: navUrl });
    for (let i = 0; i < 200; i++) {
      const ok = await browser.evaluate("document.readyState === 'complete'").catch(() => false);
      if (ok) break;
      await new Promise((r) => setTimeout(r, 40));
    }
    await browser.evaluate("document.fonts ? document.fonts.ready : Promise.resolve()").catch(() => {});

    const found = await browser.evaluate(`(() => {
      const phrase = ${JSON.stringify(opts.find)};
      const hlColor = ${JSON.stringify(hlColor)};
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      let node, idx = -1;
      while ((node = walker.nextNode())) {
        const parent = node.parentElement;
        if (!parent) continue;
        const tag = parent.tagName;
        if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT') continue;
        const pos = node.nodeValue.indexOf(phrase);
        if (pos >= 0) { idx = pos; break; }
      }
      if (!node || idx < 0) return { ok: false, error: 'Phrase not found on page' };
      const range = document.createRange();
      range.setStart(node, idx);
      range.setEnd(node, idx + phrase.length);
      const mark = document.createElement('mark');
      mark.style.background = hlColor;
      mark.style.color = '#111111';
      mark.style.padding = '2px 5px';
      mark.style.borderRadius = '4px';
      mark.style.boxDecorationBreak = 'clone';
      try {
        range.surroundContents(mark);
      } catch {
        const frag = range.extractContents();
        mark.appendChild(frag);
        range.insertNode(mark);
      }
      let container = mark.parentElement;
      while (container && container !== document.body) {
        const r = container.getBoundingClientRect();
        const tag = container.tagName;
        if ((tag === 'P' || tag === 'LI' || tag === 'BLOCKQUOTE' || tag === 'ARTICLE' || tag === 'SECTION' || tag === 'DIV') && r.width >= 260 && r.height >= 44 && r.height <= 420) break;
        container = container.parentElement;
      }
      const markRect0 = mark.getBoundingClientRect();
      let clipX, clipY, clipW, clipH, snippet;
      if (container && container !== document.body) {
        container.scrollIntoView({ block: 'center', inline: 'center' });
        const rect = container.getBoundingClientRect();
        clipX = Math.max(0, rect.x + window.scrollX - ${pad});
        clipY = Math.max(0, rect.y + window.scrollY - ${pad});
        clipW = Math.min(document.documentElement.scrollWidth - clipX, rect.width + ${pad * 2});
        clipH = Math.max(64, Math.min(720, rect.height + ${pad * 2}));
        snippet = (container.innerText || '').trim().slice(0, 240);
      } else {
        mark.scrollIntoView({ block: 'center', inline: 'center' });
        const mr = mark.getBoundingClientRect();
        const pRect = mark.parentElement ? mark.parentElement.getBoundingClientRect() : mr;
        clipX = Math.max(0, Math.min(mr.x, pRect.x) + window.scrollX - ${pad});
        clipW = Math.min(document.documentElement.scrollWidth - clipX, Math.max(520, Math.min(960, pRect.width + ${pad * 2})));
        clipY = Math.max(0, mr.y + window.scrollY - 96);
        clipH = Math.max(180, Math.min(300, mr.height + 192));
        snippet = (mark.parentElement?.innerText || mark.innerText || '').trim().slice(0, 240);
      }
      return {
        ok: true,
        title: document.title || '',
        x: clipX,
        y: clipY,
        width: clipW,
        height: clipH,
        snippet,
      };
    })()`);
    if (!found || !found.ok) {
      console.error(JSON.stringify({ ok: false, error: found?.error || "quote-shot failed", phrase: opts.find }));
      process.exit(1);
    }
    const { data } = await browser.call("Page.captureScreenshot", {
      format: "png",
      fromSurface: true,
      clip: { x: found.x, y: found.y, width: found.width, height: found.height, scale: 1 },
    });
    await writeFile(outPath, Buffer.from(data, "base64"));
    const meta = {
      ok: true,
      mode: "quote-shot",
      url: navUrl,
      sourceLabel: isHttp ? new URL(navUrl).hostname.replace(/^www\./, "") : basename(target),
      capturedDate: new Date().toISOString().slice(0, 10),
      phrase: opts.find,
      title: found.title,
      snippet: found.snippet,
      out: outPath,
      width: Math.round(found.width * 2),
      height: Math.round(found.height * 2),
    };
    await writeFile(`${outPath}.json`, JSON.stringify(meta, null, 2) + "\n");
    console.log(JSON.stringify(meta));
  } finally {
    await browser.close();
  }
} else if (mode === "clip") {
  const video = inputs[0];
  if (!video || !opts.out) {
    console.error("clip requires <video.mp4> --out <clip.mp4>");
    process.exit(1);
  }
  const absVideo = resolve(video);
  const outPath = resolve(opts.out);
  await mkdir(dirname(outPath), { recursive: true });
  const info = probeVideo(absVideo);

  let start = 0, end = info.duration;
  if (opts.range) {
    const parts = opts.range.split("..").map(Number);
    if (parts.length !== 2 || !Number.isFinite(parts[0]) || !Number.isFinite(parts[1]) || parts[1] <= parts[0]) {
      throw new Error(`Invalid --range "${opts.range}" (expected start..end)`);
    }
    start = Math.max(0, parts[0]);
    end = Math.min(info.duration, parts[1]);
  }
  const dur = Math.max(0.05, end - start);

  const vfParts = [];
  if (opts.crop) {
    if (!/^\d+:\d+:\d+:\d+$/.test(opts.crop)) throw new Error(`Invalid --crop "${opts.crop}" (expected W:H:X:Y)`);
    vfParts.push(`crop=${opts.crop}`);
  }
  if (opts.ratio) {
    if (!RATIOS[opts.ratio]) throw new Error(`Unknown --ratio "${opts.ratio}"`);
    const [tw, th] = RATIOS[opts.ratio];
    // Fill target aspect cleanly via center-crop scale (no black bars, no stretching)
    vfParts.push(`scale=${tw}:${th}:force_original_aspect_ratio=increase,crop=${tw}:${th}`);
  } else {
    vfParts.push("scale=trunc(iw/2)*2:trunc(ih/2)*2");
  }
  vfParts.push("format=yuv420p");

  const ffArgs = [
    "-y", "-v", "error",
    "-ss", start.toFixed(3), "-t", dur.toFixed(3), "-i", absVideo,
    "-vf", vfParts.join(","),
    // Dense keyframes (-g 6 -bf 0) guarantee instant frame-exact <video> seeking during offline 60fps export
    "-c:v", "libx264", "-preset", "fast", "-crf", "17", "-g", "6", "-bf", "0",
    "-pix_fmt", "yuv420p", "-movflags", "+faststart",
  ];
  if (opts.fps) ffArgs.push("-r", String(Number(opts.fps)));
  if (opts.mute) ffArgs.push("-an");
  else ffArgs.push("-c:a", "aac", "-b:a", "128k");
  ffArgs.push(outPath);

  execFileSync("ffmpeg", ffArgs);
  const outInfo = probeVideo(outPath);

  const entry = {
    id: opts.id || basename(outPath, ".mp4"),
    file: outPath,
    source: opts.source || basename(absVideo),
    srcRange: [Number(start.toFixed(3)), Number(end.toFixed(3))],
    crop: opts.crop || null,
    width: outInfo.width,
    height: outInfo.height,
    duration: Number(outInfo.duration.toFixed(3)),
    muted: !!opts.mute,
    moments: [],
  };

  if (opts.manifest) {
    const mPath = resolve(opts.manifest);
    await mkdir(dirname(mPath), { recursive: true });
    let manifest = { clips: [] };
    try { manifest = JSON.parse(await readFile(mPath, "utf8")); } catch {}
    if (!Array.isArray(manifest.clips)) manifest.clips = [];
    const idx = manifest.clips.findIndex((c) => c.id === entry.id);
    if (idx >= 0) manifest.clips[idx] = { ...manifest.clips[idx], ...entry };
    else manifest.clips.push(entry);
    await writeFile(mPath, JSON.stringify(manifest, null, 2) + "\n");
  }
  console.log(JSON.stringify({ ok: true, mode: "clip", ...entry }));
} else if (mode === "fetch-logo") {
  const target = inputs[0], svg = /\.svg$/i.test(opts.out ?? "");
  if (!target || !(svg || /\.png$/i.test(opts.out ?? ""))) {
    console.error("fetch-logo requires <domain-or-url> --out <logo.svg|logo.png>");
    process.exit(1);
  }
  const outPath = resolve(opts.out), page = /^https?:\/\//i.test(target) ? target : `https://${target}`;
  await mkdir(dirname(outPath), { recursive: true });
  // 页头里挂着的那个最清楚，矢量的最好；没有再退到网站图标。
  const pick = async () => {
    const home = (h) => { try { const u = new URL(h, location.href); return u.host === location.host && u.pathname.split("/").filter(Boolean).length <= 1; } catch { return false; } };
    const list = [...document.querySelectorAll("svg,img")].map((el) => {
      const b = el.getBoundingClientRect(), link = el.closest("a"), src = el.currentSrc || el.src || "";
      const words = [el, link, el.parentElement].map((e) => e && [e.id, e.getAttribute("class"), e.getAttribute("aria-label"), e.getAttribute("alt"), e.getAttribute("data-testid"), e.getAttribute("title")].join(" ")).join(" ") + " " + src + " " + (el.querySelector?.("title")?.textContent ?? "");
      if (b.width < 16 || b.height < 12 || b.top > 260 || b.width > innerWidth * .6) return null;
      const vector = el.tagName === "svg" || /\.svg(\?|$)|^data:image\/svg/i.test(src);
      return { el, src, vector, w: b.width, h: b.height, score: (/logo|brand|wordmark/i.test(words) ? 5 : 0) + (link && home(link.href) ? 3 : 0) + (el.closest("header,nav") ? 1 : 0) + (vector ? 2 : 0) + (b.left < innerWidth * .3 ? 1 : 0) - (/menu|search|close|arrow|chevron|avatar|cookie/i.test(words) ? 6 : 0) };
    }).filter((x) => x && x.score >= 5).sort((a, b) => b.score - a.score || b.w * b.h - a.w * a.h);
    const top = list[0], icon = document.querySelector('link[rel~="icon"][type="image/svg+xml"],link[rel~="icon"][href$=".svg"]')?.href;
    if (!top) return { icon };
    if (top.el.tagName !== "svg") return { src: top.src, vector: top.vector, icon };
    // 页面里的写法拆出来自己也能用：颜色写死，引用的零件带上
    const copy = top.el.cloneNode(true), from = [top.el, ...top.el.querySelectorAll("*")], to = [copy, ...copy.querySelectorAll("*")];
    from.forEach((e, k) => { const c = getComputedStyle(e); for (const n of ["fill", "stroke", "stroke-width", "fill-rule", "opacity"]) { const v = c.getPropertyValue(n); if (v) to[k].setAttribute(n, v); } to[k].removeAttribute("class"); to[k].removeAttribute("style"); });
    for (const u of copy.querySelectorAll("use")) { const id = u.getAttribute("href") ?? u.getAttribute("xlink:href"), part = id?.startsWith("#") && document.querySelector(id); if (part) { const g = part.cloneNode(true); if (part.tagName === "symbol") { const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"); s.setAttribute("viewBox", part.getAttribute("viewBox") ?? ""); s.append(...g.childNodes); u.replaceWith(s); if (!copy.getAttribute("viewBox")) copy.setAttribute("viewBox", part.getAttribute("viewBox") ?? ""); } else u.replaceWith(g); } }
    if (!copy.getAttribute("viewBox")) copy.setAttribute("viewBox", `0 0 ${top.w} ${top.h}`);
    copy.setAttribute("xmlns", "http://www.w3.org/2000/svg"); copy.setAttribute("width", top.w); copy.setAttribute("height", top.h);
    return { code: new XMLSerializer().serializeToString(copy), vector: true, icon };
  };
  const chrome = await launchMutedChrome([]);
  let got = {}, found = null;
  try {
    await chrome.call("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false });
    try { await chrome.call("Page.navigate", { url: page }); await new Promise((r) => setTimeout(r, Number(opts.wait ?? 600) + 3500)); got = await chrome.evaluate(`(${pick})()`); } catch {}
    const tries = [got?.code && { code: got.code }, got?.src && { url: got.src }, got?.icon && { url: got.icon }, { url: new URL("/favicon.svg", page).href }, { url: new URL("/apple-touch-icon.png", page).href }].filter(Boolean);
    for (const t of tries) {
      try {
        let data = t.code && Buffer.from(t.code), type = "image/svg+xml";
        if (!data && t.url.startsWith("data:")) { const m = t.url.match(/^data:([^;,]+)[^,]*?(;base64)?,(.*)$/s); type = m[1]; data = Buffer.from(m[2] ? m[3] : decodeURIComponent(m[3]), m[2] ? "base64" : "utf8"); }
        if (!data) { const res = await fetch(t.url, { redirect: "follow" }); if (!res.ok) continue; type = (res.headers.get("content-type") ?? "").split(";")[0]; data = Buffer.from(await res.arrayBuffer()); }
        const vector = /svg/.test(type) || /^\s*(<\?xml[^>]*>\s*)?(<!--[^]*?-->\s*)*<svg/i.test(data.subarray(0, 600).toString());
        if (svg && !vector) continue;
        await chrome.call("Page.navigate", { url: "about:blank" });
        const r = await chrome.evaluate(`(async()=>{const i=new Image();i.src=${JSON.stringify(`data:${vector ? "image/svg+xml" : type};base64,${data.toString("base64")}`)};await i.decode();const w=i.naturalWidth,h=i.naturalHeight,k=${vector}?1024/Math.max(w,h):1,c=document.createElement("canvas");c.width=Math.round(w*k);c.height=Math.round(h*k);const x=c.getContext("2d");x.drawImage(i,0,0,c.width,c.height);const d=x.getImageData(0,0,c.width,c.height).data;let on=0,lum=0;for(let q=0;q<d.length;q+=4)if(d[q+3]>40){on++;lum+=(d[q]*.3+d[q+1]*.59+d[q+2]*.11)}return {png:c.toDataURL("image/png"),w:c.width,h:c.height,cover:on/(d.length/4),light:on?lum/on/255:0}})()`);
        if (!r || r.cover < .01) continue;
        if (r.light > .9 && !found) { found = { ...r, data, vector, from: t.code ? page + " 页头" : t.url }; continue; } // 白色版先留着，看有没有深色的
        if (r.light > .9) continue;
        found = { ...r, data, vector, from: t.code ? page + " 页头" : t.url.startsWith("data:") ? page : t.url }; break;
      } catch {}
    }
  } finally { await chrome.close(); }
  if (!found) {
    console.error(JSON.stringify({ ok: false, error: `${target} 上没找到${svg ? "矢量的" : ""} logo。去它的品牌素材页（搜“名字 brand assets”或“press kit”）下载 SVG` }));
    process.exit(1);
  }
  await writeFile(outPath, svg ? found.data : Buffer.from(found.png.split(",")[1], "base64"));
  console.log(JSON.stringify({ ok: true, mode: "fetch-logo", sourceUrl: found.from, out: outPath, vector: found.vector, width: found.w, height: found.h, solidBackground: found.cover > .97, ...(found.light > .9 ? { note: "这是浅色版，放在深色底上，或去品牌素材页拿深色版" } : {}), next: "打开看一眼是不是它，颜色和形状别改" }));
} else if (mode === "probe-site") {
  const rawUrl = inputs[0];
  if (!rawUrl || !opts.out) {
    console.error("probe-site requires <url> --out <dir> [--width 1440] [--height 900] [--timeout 25000]");
    process.exit(1);
  }
  let parsedUrl;
  try {
    parsedUrl = new URL(rawUrl);
    if (!/^https?:$/i.test(parsedUrl.protocol)) throw new Error("Only http:// and https:// URLs are supported");
  } catch (err) {
    console.error(JSON.stringify({ ok: false, mode: "probe-site", url: rawUrl, error: `Invalid URL: ${err.message}` }));
    process.exit(1);
  }
  const outDir = resolve(opts.out);
  await mkdir(outDir, { recursive: true });
  const viewW = Math.max(640, Number(opts.width) || 1440);
  const viewH = Math.max(480, Number(opts.height) || 900);
  const timeoutMs = Math.max(2000, Number(opts.timeout) || 25000);
  const waitMs = Math.max(0, Math.min(5000, Number(opts.wait) || 600));
  const deadline = Date.now() + timeoutMs;
  const remainingMs = () => Math.max(500, deadline - Date.now());

  function detectImageExt(buf, contentType = "", urlStr = "") {
    const ct = String(contentType || "").toLowerCase();
    const head = buf.subarray(0, 256).toString("utf8").trimStart().toLowerCase();
    if (ct.includes("svg") || head.startsWith("<svg") || (head.startsWith("<?xml") && head.includes("<svg"))) return "svg";
    if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return "png";
    if (buf.length >= 12 && buf.subarray(0, 4).toString("ascii") === "RIFF" && buf.subarray(8, 12).toString("ascii") === "WEBP") return "webp";
    if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "jpg";
    if (buf.length >= 4 && buf[0] === 0x00 && buf[1] === 0x00 && buf[2] === 0x01 && buf[3] === 0x00) return "ico";
    if (buf.length >= 6 && buf.subarray(0, 4).toString("ascii") === "GIF8") return "gif";
    if (ct.includes("png")) return "png";
    if (ct.includes("webp")) return "webp";
    if (ct.includes("jpeg") || ct.includes("jpg")) return "jpg";
    if (ct.includes("icon") || ct.includes("ico")) return "ico";
    if (ct.includes("gif")) return "gif";
    try {
      const m = new URL(urlStr).pathname.match(/\.(svg|png|webp|jpe?g|ico|gif)$/i);
      if (m) return m[1].toLowerCase() === "jpeg" ? "jpg" : m[1].toLowerCase();
    } catch {}
    return null;
  }

  function looksLikeHtml(buf, contentType = "") {
    const ct = String(contentType || "").toLowerCase();
    if (ct.includes("text/html")) return true;
    const head = buf.subarray(0, 256).toString("utf8").trimStart().toLowerCase();
    return head.startsWith("<!doctype html") || head.startsWith("<html");
  }

  let browser;
  let timer;
  const runProbe = async () => {
    const errors = [];
    browser = await launchMutedChrome(errors);
    await browser.call("Emulation.setDeviceMetricsOverride", {
      width: viewW,
      height: viewH,
      deviceScaleFactor: 2,
      mobile: false,
    });
    const navRes = await browser.call("Page.navigate", { url: parsedUrl.href });
    if (navRes?.errorText) {
      throw new Error(`Navigation failed: ${navRes.errorText}`);
    }
    for (let i = 0; i < 400 && Date.now() < deadline; i++) {
      const ready = await browser.evaluate("document.readyState === 'complete'").catch(() => false);
      if (ready) break;
      await new Promise((r) => setTimeout(r, 50));
    }
    if (Date.now() >= deadline) {
      throw new Error(`Timed out after ${timeoutMs}ms waiting for page load`);
    }
    const hrefAfterLoad = await browser.evaluate("location.href").catch(() => "");
    if (!hrefAfterLoad || /^chrome-error:|^about:blank/i.test(hrefAfterLoad)) {
      throw new Error(`Page failed to load cleanly (${hrefAfterLoad || "empty location"})`);
    }
    await browser.evaluate(`(async () => {
      const cap = (p, ms) => Promise.race([p, new Promise(r => setTimeout(r, ms))]);
      if (document.fonts) await cap(document.fonts.ready, ${Math.min(4000, remainingMs())});
      const imgs = [...document.images].filter(img => !img.complete);
      if (imgs.length) await cap(Promise.all(imgs.map(img => new Promise(res => { img.onload = img.onerror = res; }))), ${Math.min(3000, remainingMs())});
    })()`).catch(() => {});
    if (waitMs > 0) await new Promise((r) => setTimeout(r, Math.min(waitMs, remainingMs())));

    const heroPath = join(outDir, "hero-2x.png");
    const shot = await browser.call("Page.captureScreenshot", { format: "png", fromSurface: true });
    await writeFile(heroPath, Buffer.from(shot.data, "base64"));

    const extracted = await browser.evaluate(`(() => {
      const VW = window.innerWidth || ${viewW};
      const VH = window.innerHeight || ${viewH};
      const cv = document.createElement('canvas');
      cv.width = 1; cv.height = 1;
      const ctx = cv.getContext('2d', { willReadFrequently: true });
      const colorCache = new Map();

      function parseCssColor(raw) {
        const key = String(raw || '').trim();
        if (!key || key === 'transparent' || key === 'none' || key === 'inherit' || key === 'initial') return null;
        if (colorCache.has(key)) return colorCache.get(key);
        let out = null;
        const m = key.match(/^rgba?\\(\\s*([\\d.]+)[,\\s]+([\\d.]+)[,\\s]+([\\d.]+)(?:\\s*[,/]\\s*([\\d.]+))?\\s*\\)$/i);
        if (m) {
          out = [Math.round(Number(m[1])), Math.round(Number(m[2])), Math.round(Number(m[3])), m[4] == null ? 1 : Number(m[4])];
        } else {
          try {
            ctx.clearRect(0, 0, 1, 1);
            ctx.fillStyle = '#000000';
            ctx.fillStyle = key;
            const norm = ctx.fillStyle;
            if (norm.startsWith('#') && norm.length === 7) {
              out = [parseInt(norm.slice(1, 3), 16), parseInt(norm.slice(3, 5), 16), parseInt(norm.slice(5, 7), 16), 1];
            } else {
              ctx.fillRect(0, 0, 1, 1);
              const d = ctx.getImageData(0, 0, 1, 1).data;
              out = [d[0], d[1], d[2], Number((d[3] / 255).toFixed(3))];
            }
          } catch {}
        }
        colorCache.set(key, out);
        return out;
      }

      function toHex(c) {
        const h = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0').toUpperCase();
        return '#' + h(c[0]) + h(c[1]) + h(c[2]);
      }

      function rgbDist(a, b) {
        return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
      }

      function rgbToHsl(c) {
        const r = c[0] / 255, g = c[1] / 255, b = c[2] / 255;
        const max = Math.max(r, g, b), min = Math.min(r, g, b);
        const l = (max + min) / 2;
        if (max === min) return [0, 0, l];
        const d = max - min;
        const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
        return [0, s, l, max - min];
      }

      function isAccentCandidate(c) {
        if (!c || c[3] < 0.45) return false;
        const chroma255 = Math.max(c[0], c[1], c[2]) - Math.min(c[0], c[1], c[2]);
        const [, s, l] = rgbToHsl(c);
        return chroma255 >= 24 && s >= 0.22 && l >= 0.06 && l <= 0.90;
      }

      function visible(el) {
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity || '1') <= 0.05) return false;
        const r = el.getBoundingClientRect();
        return r.width > 1 && r.height > 1;
      }

      function resolvePageBg() {
        const checks = [document.body, document.documentElement];
        for (const el of checks) {
          if (!el) continue;
          const c = parseCssColor(getComputedStyle(el).backgroundColor);
          if (c && c[3] >= 0.8) return c;
        }
        const rootCandidates = document.querySelectorAll('main, #__next, #root, #app, body > div');
        for (const el of rootCandidates) {
          const r = el.getBoundingClientRect();
          if (r.width >= VW * 0.8 && r.height >= VH * 0.7) {
            const c = parseCssColor(getComputedStyle(el).backgroundColor);
            if (c && c[3] >= 0.8) return c;
          }
        }
        return [255, 255, 255, 1];
      }

      const pageBgArr = resolvePageBg();
      const pageBg = toHex(pageBgArr);

      const surfaceMap = new Map();
      const textMap = new Map();
      const accentMap = new Map();
      const fontList = [];
      const fontSeen = new Set();
      const GENERIC_FONTS = new Set(['sans-serif', 'serif', 'monospace', 'cursive', 'fantasy', 'system-ui', 'ui-sans-serif', 'ui-serif', 'ui-monospace', 'ui-rounded', '-apple-system', 'blinkmacsystemfont', 'inherit', 'initial', 'unset', 'emoji', 'math']);

      function addWeighted(map, rgb, weight) {
        const hex = toHex(rgb);
        const cur = map.get(hex) || { rgb, hex, score: 0, count: 0 };
        cur.score += weight;
        cur.count += 1;
        map.set(hex, cur);
      }

      const themeMeta = document.querySelector('meta[name="theme-color"]')?.getAttribute('content');
      if (themeMeta) {
        const tc = parseCssColor(themeMeta);
        if (isAccentCandidate(tc) && rgbDist(tc, pageBgArr) > 26) addWeighted(accentMap, tc, 40);
      }

      const allEls = [...document.querySelectorAll('header, nav, main, section, article, aside, footer, h1, h2, h3, p, li, a, button, [role="button"], code, pre, span, div, svg, svg *')].slice(0, 1400);
      for (const el of allEls) {
        if (!visible(el)) continue;
        const r = el.getBoundingClientRect();
        if (r.bottom < -40 || r.top > VH * 2.5 || r.right < -20 || r.left > VW + 20) continue;
        const cs = getComputedStyle(el);
        const tag = el.tagName.toLowerCase();
        const cls = typeof el.className === 'string' ? el.className.toLowerCase() : '';
        const area = Math.max(1, r.width * r.height);

        // Fonts from readable text containers
        if (['body', 'h1', 'h2', 'h3', 'p', 'a', 'button', 'code', 'pre'].includes(tag)) {
          const ff = (cs.fontFamily || '').split(',');
          for (const rawF of ff) {
            const name = rawF.trim().replace(/^["']|["']$/g, '').trim();
            const low = name.toLowerCase();
            if (!name || GENERIC_FONTS.has(low) || fontSeen.has(low)) continue;
            fontSeen.add(low);
            fontList.push(name);
            break;
          }
        }

        // Surface backgrounds
        const bg = parseCssColor(cs.backgroundColor);
        if (bg && bg[3] >= 0.65 && area >= 8000 && ['header', 'nav', 'main', 'section', 'article', 'aside', 'footer', 'div'].includes(tag)) {
          if (rgbDist(bg, pageBgArr) > 10) {
            addWeighted(surfaceMap, bg, Math.min(area, VW * VH));
          }
        }

        // Primary text color weighted by readable text area
        if (['h1', 'h2', 'h3', 'p', 'li', 'a', 'button', 'span'].includes(tag)) {
          const hasDirectText = [...el.childNodes].some((n) => n.nodeType === 3 && n.nodeValue && n.nodeValue.trim().length > 0);
          if (hasDirectText) {
            const fg = parseCssColor(cs.color);
            if (fg && fg[3] >= 0.5 && rgbDist(fg, pageBgArr) > 35) {
              const fontSz = parseFloat(cs.fontSize || '16') || 16;
              addWeighted(textMap, fg, Math.min(area, 120000) * (tag === 'h1' ? 2.5 : 1) * (fontSz / 16));
            }
            if (isAccentCandidate(fg) && rgbDist(fg, pageBgArr) > 32) {
              const roleBoost = (tag === 'a' || tag === 'button' || tag === 'h1' || /btn|cta|badge|accent|primary|brand/.test(cls)) ? 14 : 5;
              addWeighted(accentMap, fg, roleBoost + Math.sqrt(Math.min(area, 40000)) * 0.08);
            }
          }
        }

        // Accent backgrounds (buttons, CTAs, links, badges, gradient stops)
        const isAction = tag === 'button' || el.getAttribute('role') === 'button' || /btn|cta|primary|accent|brand|badge|pill/.test(cls);
        if (bg && isAccentCandidate(bg) && rgbDist(bg, pageBgArr) > 26) {
          const areaWeight = Math.min(Math.sqrt(area), 180) * 0.25;
          const roleWeight = isAction ? 45 : (tag === 'a' ? 24 : 10);
          addWeighted(accentMap, bg, roleWeight + areaWeight);
        }
        if (cs.backgroundImage && cs.backgroundImage !== 'none' && /gradient/i.test(cs.backgroundImage)) {
          const tokens = cs.backgroundImage.match(/oklch\\([^)]+\\)|rgba?\\([^)]+\\)|hsla?\\([^)]+\\)|#[0-9a-f]{3,8}\\b/gi) || [];
          for (const tk of tokens.slice(0, 6)) {
            const gc = parseCssColor(tk);
            if (isAccentCandidate(gc) && rgbDist(gc, pageBgArr) > 28) {
              addWeighted(accentMap, gc, isAction ? 28 : 8);
            }
          }
        }

        // Colored borders on actions / cards
        const bw = Math.max(parseFloat(cs.borderTopWidth) || 0, parseFloat(cs.borderLeftWidth) || 0);
        if (bw >= 1) {
          const bc = parseCssColor(cs.borderTopColor);
          if (isAccentCandidate(bc) && rgbDist(bc, pageBgArr) > 28) {
            addWeighted(accentMap, bc, isAction ? 18 : 6);
          }
        }

        // SVG fills/strokes
        if (el instanceof SVGElement) {
          for (const prop of ['fill', 'stroke']) {
            const sv = parseCssColor(cs[prop]);
            if (isAccentCandidate(sv) && rgbDist(sv, pageBgArr) > 28) {
              addWeighted(accentMap, sv, el.closest('header, nav') ? 22 : 10);
            }
          }
        }
      }

      // Check body text fallback for primaryText
      if (textMap.size === 0) {
        const bfg = parseCssColor(getComputedStyle(document.body).color);
        if (bfg) addWeighted(textMap, bfg, 1);
      }

      function dedupColors(map, distThr, limit) {
        const sorted = [...map.values()].sort((a, b) => b.score - a.score);
        const picked = [];
        for (const item of sorted) {
          if (picked.some((p) => rgbDist(p.rgb, item.rgb) <= distThr)) continue;
          picked.push(item);
          if (picked.length >= limit) break;
        }
        return picked.map((p) => p.hex);
      }

      const surfaceBgs = dedupColors(surfaceMap, 16, 6);
      const primaryText = dedupColors(textMap, 12, 1)[0] || '#111111';
      const accentColors = dedupColors(accentMap, 28, 8);

      // Meta & headings
      const title = (document.title || '').trim();
      const h1El = [...document.querySelectorAll('h1')].find(visible) || document.querySelector('h1');
      const h1 = h1El ? (h1El.innerText || h1El.textContent || '').trim().replace(/\\s+/g, ' ') : '';
      const description = (
        document.querySelector('meta[name="description"]')?.getAttribute('content') ||
        document.querySelector('meta[property="og:description"]')?.getAttribute('content') ||
        ''
      ).trim();

      // Generic snippets: visible commands / code / star badges / GitHub links (zero hardcoded domains or product names)
      const snippetRaw = [];
      const snippetSeen = new Set();
      const snippetNodes = [...document.querySelectorAll('code, pre, [class*="star"], a[href*="github.com"]')];
      for (const el of snippetNodes) {
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden') continue;
        const r = el.getBoundingClientRect();
        if (r.width < 4 || r.height < 4) continue;
        const tag = el.tagName.toLowerCase();
        // Skip <code> directly inside <pre> if text duplicates parent <pre>
        if (tag === 'code' && el.closest('pre')) {
          const preTxt = (el.closest('pre').innerText || '').trim().replace(/\\s+/g, ' ');
          const cTxt = (el.innerText || '').trim().replace(/\\s+/g, ' ');
          if (cTxt && preTxt.includes(cTxt)) continue;
        }
        const txt = (el.innerText || el.textContent || '').trim().replace(/\\s+/g, ' ');
        if (!txt || txt.length > 600) continue;
        const cleanTxt = txt.length > 220 ? txt.slice(0, 217) + '...' : txt;
        const href = tag === 'a' ? el.href : undefined;
        const key = cleanTxt + '|' + (href || '');
        if (snippetSeen.has(key)) continue;
        snippetSeen.add(key);
        const type = (tag === 'pre' || tag === 'code') ? 'code' : (href ? 'github' : 'badge');
        const aboveFold = r.top >= -10 && r.top <= VH * 1.15;
        snippetRaw.push({
          type,
          text: cleanTxt,
          selector: tag + (typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\\s+/).slice(0, 2).join('.') : ''),
          ...(href ? { href } : {}),
          aboveFold,
          _top: Math.round(r.top),
        });
      }
      snippetRaw.sort((a, b) => {
        if (a.aboveFold !== b.aboveFold) return a.aboveFold ? -1 : 1;
        return a._top - b._top;
      });
      const snippets = snippetRaw.slice(0, 20).map(({ _top, ...rest }) => rest);

      // Logo candidates (link icons, apple-touch-icon, header img/svg)
      const logoCandidates = [];
      function parseMaxSize(sz) {
        if (!sz) return 0;
        let best = 0;
        for (const tok of String(sz).split(/\\s+/)) {
          const m = tok.match(/(\\d+)x(\\d+)/i);
          if (m) best = Math.max(best, Number(m[1]), Number(m[2]));
        }
        return best;
      }

      for (const lnk of document.querySelectorAll('link[rel]')) {
        const rel = (lnk.getAttribute('rel') || '').toLowerCase();
        const href = lnk.getAttribute('href');
        if (!href) continue;
        const absHref = new URL(href, location.href).href;
        const type = (lnk.getAttribute('type') || '').toLowerCase();
        const sizePx = parseMaxSize(lnk.getAttribute('sizes'));
        const isSvg = type.includes('svg') || /\\.svg(\\?|#|$)/i.test(absHref) || /^data:image\\/svg/i.test(absHref);
        if (rel.includes('apple-touch-icon')) {
          logoCandidates.push({ kind: 'url', url: absHref, source: rel, priority: 90 + Math.min(20, sizePx / 16) });
        } else if (rel.includes('icon')) {
          let prio = 50 + Math.min(20, sizePx / 16);
          if (isSvg) prio = 110;
          else if (sizePx >= 64) prio = 82 + Math.min(16, sizePx / 32);
          else if (/\\.png(\\?|#|$)/i.test(absHref)) prio = 68;
          logoCandidates.push({ kind: 'url', url: absHref, source: rel, priority: prio });
        }
      }

      const headerMarks = [...document.querySelectorAll('header img, header svg, nav img, nav svg')].slice(0, 24);
      for (const el of headerMarks) {
        if (!visible(el)) continue;
        const r = el.getBoundingClientRect();
        const maxDim = Math.max(r.width, r.height);
        const minDim = Math.min(r.width, r.height);
        if (minDim < 14 || maxDim > 320 || (maxDim / Math.max(1, minDim)) > 5) continue;
        const inButton = !!el.closest('button');
        const inBrandLink = !!el.closest('a[href="/"], a[href="./"], a[class*="logo" i], a[class*="brand" i], [class*="logo" i], [class*="brand" i]');
        const basePrio = el.closest('header') ? (inBrandLink ? 86 : 74) : (inBrandLink ? 78 : 60);
        const prio = inButton && !inBrandLink ? basePrio - 35 : basePrio;
        if (el.tagName.toLowerCase() === 'svg') {
          if (!el.querySelector('path, circle, rect, polygon, polyline, ellipse, line, text')) continue;
          const clone = el.cloneNode(true);
          if (!clone.getAttribute('xmlns')) clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
          if (!clone.getAttribute('viewBox')) {
            clone.setAttribute('viewBox', '0 0 ' + Math.round(r.width) + ' ' + Math.round(r.height));
          }
          if (!clone.getAttribute('width')) clone.setAttribute('width', String(Math.round(r.width)));
          if (!clone.getAttribute('height')) clone.setAttribute('height', String(Math.round(r.height)));
          const svgStr = new XMLSerializer().serializeToString(clone);
          logoCandidates.push({ kind: 'svg', svg: svgStr, source: 'header-inline-svg', priority: prio });
        } else if (el.currentSrc || el.getAttribute('src')) {
          const srcUrl = el.currentSrc || new URL(el.getAttribute('src'), location.href).href;
          logoCandidates.push({ kind: 'url', url: srcUrl, source: 'header-img', priority: prio });
        }
      }

      logoCandidates.sort((a, b) => b.priority - a.priority);

      return {
        finalUrl: location.href,
        origin: location.origin,
        title,
        h1,
        description,
        palette: { pageBg, surfaceBgs, primaryText, accentColors },
        fonts: fontList.slice(0, 12),
        snippets,
        logoCandidates,
      };
    })()`);

    const origin = extracted.origin || parsedUrl.origin;
    const allLogoCandidates = [
      ...(extracted.logoCandidates || []),
      { kind: "url", url: `${origin}/apple-touch-icon.png`, source: "origin-apple-touch-icon", priority: 20 },
      { kind: "url", url: `${origin}/favicon.svg`, source: "origin-favicon-svg", priority: 18 },
      { kind: "url", url: `${origin}/favicon.ico`, source: "origin-favicon-ico", priority: 10 },
    ];

    let logoPath = null;
    let logoSource = null;
    const triedUrls = new Set();
    for (const cand of allLogoCandidates) {
      if (Date.now() >= deadline - 400) break;
      if (cand.kind === "svg" && cand.svg && cand.svg.length >= 40) {
        logoPath = join(outDir, "logo.svg");
        await writeFile(logoPath, cand.svg, "utf8");
        logoSource = cand.source;
        break;
      }
      if (cand.kind === "url" && cand.url) {
        if (triedUrls.has(cand.url)) continue;
        triedUrls.add(cand.url);
        try {
          if (/^data:/i.test(cand.url)) {
            const dm = cand.url.match(/^data:([^;,]+)?(;base64)?,([\s\S]*)$/i);
            if (!dm) continue;
            const buf = dm[2] ? Buffer.from(dm[3], "base64") : Buffer.from(decodeURIComponent(dm[3]), "utf8");
            if (buf.length < 40) continue;
            const ext = detectImageExt(buf, dm[1] || "", "") || "png";
            logoPath = join(outDir, `logo.${ext}`);
            await writeFile(logoPath, buf);
            logoSource = cand.source;
            break;
          }
          const ac = new AbortController();
          const fTimer = setTimeout(() => ac.abort(), Math.min(8000, remainingMs()));
          try {
            const res = await fetch(cand.url, { redirect: "follow", signal: ac.signal });
            if (!res.ok) continue;
            const ct = res.headers.get("content-type") || "";
            const buf = Buffer.from(await res.arrayBuffer());
            if (buf.length < 60 || looksLikeHtml(buf, ct)) continue;
            const ext = detectImageExt(buf, ct, res.url || cand.url);
            if (!ext) continue;
            logoPath = join(outDir, `logo.${ext}`);
            await writeFile(logoPath, buf);
            logoSource = cand.url;
            break;
          } finally {
            clearTimeout(fTimer);
          }
        } catch {}
      }
    }

    const brand = {
      url: extracted.finalUrl || parsedUrl.href,
      ...(extracted.finalUrl && extracted.finalUrl !== parsedUrl.href ? { requestedUrl: parsedUrl.href } : {}),
      title: extracted.title,
      h1: extracted.h1,
      description: extracted.description,
      palette: extracted.palette,
      fonts: extracted.fonts,
      snippets: extracted.snippets,
      logoPath,
      logoSource,
      heroPath,
      viewport: { width: viewW, height: viewH, scale: 2 },
    };
    const brandPath = join(outDir, "brand.json");
    await writeFile(brandPath, JSON.stringify(brand, null, 2) + "\n");
    return { ok: true, mode: "probe-site", brandPath, ...brand, ...(errors.length ? { pageErrors: errors.slice(0, 5) } : {}) };
  };

  try {
    const probePromise = runProbe();
    probePromise.catch(() => {});
    const result = await Promise.race([
      probePromise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`probe-site timed out after ${timeoutMs}ms`)), timeoutMs);
      }),
    ]);
    console.log(JSON.stringify(result, null, 2));
  } catch (err) {
    console.error(JSON.stringify({ ok: false, mode: "probe-site", url: parsedUrl.href, error: String(err?.message || err) }));
    process.exitCode = 1;
  } finally {
    clearTimeout(timer);
    if (browser) await browser.close().catch(() => {});
  }
} else if (mode === "fetch-video") {
  const url = inputs[0];
  if (!url) { console.error("fetch-video requires <url> --out <dir>"); process.exit(1); }
  const outDir = resolve(opts.out || "media-downloads");
  await mkdir(outDir, { recursive: true });
  const template = join(outDir, "%(id)s.%(ext)s");
  const dl = spawnSync("yt-dlp", [
    "-f", "bv*[height<=1080][ext=mp4]+ba[ext=m4a]/b[height<=1080][ext=mp4]/b",
    "--merge-output-format", "mp4",
    "--no-playlist",
    "-o", template,
    "--print", "after_move:filepath",
    "--", url,
  ], { encoding: "utf8", timeout: 2*60*60000 });
  if (dl.error?.code === "ENOENT") {
    console.error(JSON.stringify({ ok: false, error: "找不到 yt-dlp。请把它所在的目录加入当前终端的 PATH，或直接提供本地 MP4。" }));
    process.exit(1);
  }
  if (dl.error?.code === "ETIMEDOUT") throw dl.error;
  if (dl.status !== 0) {
    console.error(JSON.stringify({ ok: false, error: (dl.stderr || dl.stdout || "yt-dlp failed").trim().slice(-400) }));
    process.exit(1);
  }
  const filePath = dl.stdout.trim().split("\n").filter(Boolean).at(-1);
  const info = filePath ? probeVideo(filePath) : {};
  console.log(JSON.stringify({ ok: true, mode: "fetch-video", url, file: filePath, ...info }));
}
