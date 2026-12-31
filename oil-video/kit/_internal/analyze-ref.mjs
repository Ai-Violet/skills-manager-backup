#!/usr/bin/env node
// Oil Video 2.5 — Reference Video Analyzer for Video Replication Mode
// Usage: node kit/oil.mjs analyze-ref <ref.mp4> --out <out-dir> [--fps 2.5]
// Produces:
//   - ref-analysis.json (exact specs, shot cuts, motion peaks, audio onsets & loudness/texture)
//   - ref-hotspots.jpg (top-16 motion/transition/flip peak frames with exact t=X.XXs)
//   - ref-grid-01.jpg, ref-grid-02.jpg, ... (multi-sheet 4x4 high-res dense grids via single-pass ffmpeg)
import {execFile,execFileSync,spawn,spawnSync} from "./run.cjs";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { tmpdir } from "node:os";


const { values: opts, positionals: [refVideo] } = parseArgs({
  allowPositionals: true,
  options: {
    help: { type: "boolean", short: "h" },
    out: { type: "string", default: "ref-analysis" },
    fps: { type: "string", default: "2.5" },
  },
});

if (opts.help) {
  console.log(
    "Usage: node kit/oil.mjs analyze-ref <ref.mp4> [--out <out-dir>] [--fps 2.5]\n\n" +
    "Options:\n" +
    "  --out <dir>   Output directory (default: ref-analysis)\n" +
    "  --fps <n>     Dense contact-sheet sampling fps (default: 2.5)\n" +
    "  -h, --help    Show this help",
  );
  process.exit(0);
}

if (!refVideo) {
  console.error("Usage: node kit/oil.mjs analyze-ref <ref.mp4> --out <out-dir> [--fps 2.5]");
  process.exit(1);
}

const absVideo = resolve(refVideo);
const outDir = resolve(opts.out);
await mkdir(outDir, { recursive: true });

// 1. Exact stream metadata (handles rotation side_data and audio/video duration mismatch safely)
const probe = JSON.parse(
  execFileSync("ffprobe", ["-v", "error", "-show_format", "-show_streams", "-of", "json", absVideo], { encoding: "utf8" }),
);
const vStream = probe.streams.find((s) => s.codec_type === "video");
const aStream = probe.streams.find((s) => s.codec_type === "audio");
if (!vStream) throw new Error("No video stream found in reference file");
let width = Number(vStream.width);
let height = Number(vStream.height);
const rotSide = (vStream.side_data_list || []).find((d) => Number.isFinite(Number(d.rotation)))?.rotation;
const rotTag = Number(vStream.tags?.rotate ?? rotSide ?? 0);
if (Math.abs(rotTag % 180) === 90) [width, height] = [height, width];

const sDur = Number(vStream.duration);
const fDur = Number(probe.format?.duration);
const durationSec = Number((
  Number.isFinite(sDur) && Number.isFinite(fDur)
    ? Math.min(sDur, fDur)
    : (Number.isFinite(sDur) ? sDur : (Number.isFinite(fDur) ? fDur : 0))
).toFixed(3));
const maxSeek = Math.max(0, durationSec - 0.08);
const fpsStr = vStream.r_frame_rate || "60/1";

// 2. Motion curve at 15fps -> shot cuts & motion peaks
const SW = 96, SH = 54, SFPS = 15;
// Stream decoded data in fixed-size units so long references do not hit
// execFileSync's raw-video / PCM buffer ceilings.
async function* decode(args,size){
  const child=spawn("ffmpeg",["-v","error","-i",absVideo,...args,"pipe:1"],{stdio:["ignore","pipe","inherit"]});
  const closed=new Promise(resolve=>child.once("close",resolve));
  let failure;
  child.once("error",err=>{failure=err;});
  let carry=Buffer.alloc(0);
  try{
    for await(const chunk of child.stdout){
      const data=carry.length?Buffer.concat([carry,chunk]):chunk;
      let off=0;
      for(;off+size<=data.length;off+=size) yield data.subarray(off,off+size);
      carry=data.subarray(off);
    }
    const code=await closed;
    if(failure||code!==0) throw failure||Error("Reference decode failed "+code);
  }finally{if(child.exitCode===null) child.kill();}
}
const fSize=SW*SH,diffs=[];
let previous,frameIndex=0;
for await(const frame of decode(["-vf",`fps=${SFPS},scale=${SW}:${SH},format=gray`,"-f","rawvideo"],fSize)){
  if(previous){
    let sum=0;
    for(let p=0;p<fSize;p++) sum+=Math.abs(frame[p]-previous[p]);
    diffs.push({t:Number((frameIndex/SFPS).toFixed(3)),diff:Number((sum/fSize).toFixed(2))});
  }
  previous=frame;
  frameIndex++;
}

const shotCuts = [];
for (const d of diffs) {
  if (d.diff >= 14.0) {
    if (!shotCuts.length || d.t - shotCuts[shotCuts.length - 1].t >= 0.45) {
      shotCuts.push(d);
    } else if (d.diff > shotCuts[shotCuts.length - 1].diff) {
      shotCuts[shotCuts.length - 1] = d;
    }
  }
}

const locals = [];
for (let i = 0; i < diffs.length; i++) {
  const prev = i > 0 ? diffs[i - 1].diff : 0;
  const next = i + 1 < diffs.length ? diffs[i + 1].diff : 0;
  if (diffs[i].diff >= prev && diffs[i].diff >= next) locals.push(diffs[i]);
}
locals.sort((a, b) => b.diff - a.diff);
const motionPeaks = [];
for (const c of locals) {
  if (motionPeaks.length >= 16) break;
  if (motionPeaks.every((p) => Math.abs(p.t - c.t) >= 0.35)) motionPeaks.push(c);
}
motionPeaks.sort((a, b) => a.t - b.t);

// 3. Audio loudness + adaptive transient onset timestamps + texture telemetry
let audioInfo = { present: false, totalOnsets: 0, onsets: [] };
if (aStream) {
  const loudRun = spawnSync("ffmpeg", ["-nostats", "-i", absVideo, "-vn", "-af", "loudnorm=I=-16:TP=-3.0:LRA=11:print_format=json", "-f", "null", "-"], { encoding: "utf8" });
  const loudOut = `${loudRun.stdout || ""}\n${loudRun.stderr || ""}`;
  const m = loudOut.match(/\{[^{}]*"input_i"[^{}]*\}/);
  let lufs = null, truePeak = null, lra = null;
  if (m) {
    const j = JSON.parse(m[0]);
    lufs = Number.isFinite(Number(j.input_i)) ? Number(j.input_i) : null;
    truePeak = Number.isFinite(Number(j.input_tp)) ? Number(j.input_tp) : null;
    lra = Number.isFinite(Number(j.input_lra)) ? Number(j.input_lra) : null;
  }

  const hop=160,bins=[]; // 10 ms at 16 kHz
  let highDiffEnergy=0,totalEnergy=0,last;
  for await(const pcm of decode(["-ac","1","-ar","16000","-f","f32le"],hop*4)){
    let sumSq=0;
    for(let j=0;j<hop;j++){
      const sample=pcm.readFloatLE(j*4);
      sumSq+=sample*sample;
      if(last!==undefined){
        totalEnergy+=sample*sample;
        highDiffEnergy+=(sample-last)**2;
      }
      last=sample;
    }
    bins.push(Math.sqrt(sumSq/hop));
  }
  const maxRms = bins.reduce((a, b) => Math.max(a, b), 0);
  const absFloor = 0.0025;
  const onsets = [];
  let quietBins = maxRms < absFloor ? bins.length : 0;
  if (maxRms >= absFloor) {
    for (let i = 0; i < bins.length; i++) {
      if (bins[i] < Math.max(absFloor, maxRms * 0.05)) quietBins++;
    }
    for (let i = 2; i < bins.length - 1; i++) {
      const prevAvg = (bins[i - 2] + bins[i - 1]) * 0.5;
      const rise = bins[i] - prevAvg;
      const localFloor = Math.max(absFloor, maxRms * 0.035);
      if (bins[i] >= localFloor && rise >= Math.max(absFloor * 0.8, prevAvg * 0.65) && bins[i] >= bins[i - 1] && bins[i] >= bins[i + 1]) {
        const t = Number((i * 0.01).toFixed(2));
        const relDb = Number((20 * Math.log10(Math.max(1e-5, bins[i] / maxRms))).toFixed(1));
        if (!onsets.length || t - onsets[onsets.length - 1].t >= 0.09) {
          onsets.push({ t, relDb });
        }
      }
    }
  }
  const silenceRatio = bins.length ? Number((quietBins / bins.length).toFixed(2)) : 1;
  const onsetDensityPerSec = durationSec > 0 ? Number((onsets.length / durationSec).toFixed(2)) : 0;
  const brightness = totalEnergy > 1e-8 ? Number((highDiffEnergy / totalEnergy).toFixed(3)) : 0;
  const suggestedMode = silenceRatio >= 0.45 ? "pure-foley" : (onsetDensityPerSec <= 1.2 ? "ambient-pad" : "rhythmic-bed");
  audioInfo = {
    present: true,
    lufs,
    truePeak,
    lra,
    texture: { silenceRatio, onsetDensityPerSec, brightness, suggestedMode },
    totalOnsets: onsets.length,
    onsets: onsets.slice(0, 240),
  };
}

async function runPool(items, concurrency, worker) {
  let idx = 0;
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (idx < items.length) {
      const i = idx++;
      await worker(items[i], i);
    }
  });
  await Promise.all(runners);
}

async function extractLabeled(ts, outFile, tileW, tileH) {
  const safeTs = Math.min(maxSeek, Math.max(0, ts));
  const label = `t=${safeTs.toFixed(2)}s`;
  const vfText = `scale=${tileW}:${tileH}:force_original_aspect_ratio=decrease,pad=${tileW}:${tileH}:(ow-iw)/2:(oh-ih)/2:color=0x111318,drawbox=x=8:y=8:w=118:h=28:color=black@0.68:t=fill,drawtext=text='${label}':expansion=none:fontcolor=white:fontsize=17:x=16:y=14`;
  try {
    await execFile("ffmpeg", ["-y", "-v", "error", "-ss", safeTs.toFixed(3), "-i", absVideo, "-vframes", "1", "-vf", vfText, "-pix_fmt", "yuvj420p", "-q:v", "2", outFile]);
  } catch {
    const vfPlain = `scale=${tileW}:${tileH}:force_original_aspect_ratio=decrease,pad=${tileW}:${tileH}:(ow-iw)/2:(oh-ih)/2:color=0x111318`;
    await execFile("ffmpeg", ["-y", "-v", "error", "-ss", safeTs.toFixed(3), "-i", absVideo, "-vframes", "1", "-vf", vfPlain, "-pix_fmt", "yuvj420p", "-q:v", "2", outFile]);
  }
}

const tileW = width >= height ? 600 : 360;
const tileH = Math.max(2, Math.round((tileW * height) / width / 2) * 2);
const denseFps = Math.max(1, Math.min(5, Number(opts.fps) || 2.5));
const perSheet = 16;

// Remove stale ref-grid-*.jpg from prior runs before single-pass export
const prevFiles = await readdir(outDir).catch(() => []);
await Promise.all(prevFiles.filter((f) => /^ref-grid-\d+\.jpg$/.test(f)).map((f) => rm(join(outDir, f), { force: true })));

// 4. Single-pass ffmpeg dense grid pipeline (replaces 50+ serial ffmpeg spawns)
const gridPattern = join(outDir, "ref-grid-%02d.jpg");
const vfSingleText =
  `fps=${denseFps}:eof_action=pass,scale=${tileW}:${tileH}:force_original_aspect_ratio=decrease,pad=${tileW}:${tileH}:(ow-iw)/2:(oh-ih)/2:color=0x111318,` +
  `drawbox=x=8:y=8:w=132:h=28:color=black@0.68:t=fill,` +
  `drawtext=text='t=%{pts\\:flt}s':fontcolor=white:fontsize=16:x=16:y=14,` +
  `tile=4x4:padding=4:margin=4:color=0x141418`;
const vfSinglePlain =
  `fps=${denseFps}:eof_action=pass,scale=${tileW}:${tileH}:force_original_aspect_ratio=decrease,pad=${tileW}:${tileH}:(ow-iw)/2:(oh-ih)/2:color=0x111318,` +
  `tile=4x4:padding=4:margin=4:color=0x141418`;

try {
  await execFile("ffmpeg", ["-y", "-v", "error", "-i", absVideo, "-vf", vfSingleText, "-vsync", "vfr", "-pix_fmt", "yuvj420p", "-q:v", "2", gridPattern]);
} catch {
  await execFile("ffmpeg", ["-y", "-v", "error", "-i", absVideo, "-vf", vfSinglePlain, "-vsync", "vfr", "-pix_fmt", "yuvj420p", "-q:v", "2", gridPattern]);
}

const generatedGrids = (await readdir(outDir)).filter((f) => /^ref-grid-\d+\.jpg$/.test(f)).sort();
const totalDenseFrames = Math.max(1, Math.round(durationSec * denseFps));
const gridFiles = generatedGrids.map((f, idx) => {
  const startSec = Number(Math.min(durationSec, (idx * perSheet) / denseFps).toFixed(2));
  const endSec = Number(Math.min(durationSec, ((idx + 1) * perSheet - 1) / denseFps).toFixed(2));
  const frames = Math.min(perSheet, Math.max(1, totalDenseFrames - idx * perSheet));
  return { file: join(outDir, f), rangeSec: [startSec, endSec], frames };
});

// 5. Concurrent hotspot frame extraction (6-way pool instead of 16 serial spawns)
let hsPath = null;
const tmp = await mkdtemp(join(tmpdir(), "oil-analyze-ref-"));
try {
  if (!motionPeaks.length) motionPeaks.push({t:0,diff:null});
  if (motionPeaks.length > 0) {
    const hsDir = join(tmp, "hs");
    await mkdir(hsDir, { recursive: true });
    await runPool(motionPeaks, 6, (p, i) => extractLabeled(p.t, join(hsDir, `h_${String(i).padStart(2, "0")}.jpg`), tileW, tileH));
    hsPath = join(outDir, "ref-hotspots.jpg");
    const cols = Math.min(4, motionPeaks.length);
    await execFile("ffmpeg", [
      "-y", "-v", "error",
      "-i", join(hsDir, "h_%02d.jpg"),
      "-vf", `tile=${cols}x${Math.ceil(motionPeaks.length / cols)}:padding=4:margin=4:color=0x141418`,
      "-pix_fmt", "yuvj420p", "-q:v", "2", hsPath,
    ]);
  }
} finally {
  await rm(tmp, { recursive: true, force: true });
}

const report = {
  ok: true,
  reference: absVideo,
  video: { width, height, rotation:rotTag, fps: fpsStr, avgFrameRate:vStream.avg_frame_rate, durationSec,
    audioTracks:probe.streams.filter(s=>s.codec_type==="audio").map(s=>({codec:s.codec_name,channels:s.channels,sampleRate:+s.sample_rate,durationSec:+s.duration})), aspect: Number((width / height).toFixed(4)) },
  motion:{sampleFps:SFPS,stillThreshold:0.5,stillRatio:diffs.length?diffs.filter(d=>d.diff<0.5).length/diffs.length:null,peakDiff:locals[0]?.diff??null},
  shotCuts,
  motionPeaks,
  audio: audioInfo,
  outputs: {
    denseFps,
    totalDenseFrames,
    grids: gridFiles,
    hotspots: hsPath,
  },
};
const jsonPath = join(outDir, "ref-analysis.json");
await writeFile(jsonPath, JSON.stringify(report, null, 2) + "\n");
console.log(JSON.stringify({ ok: true, json: jsonPath, width, height, durationSec, grids: gridFiles.length, hotspots: hsPath, shotCuts: shotCuts.length, audioOnsets: audioInfo.totalOnsets }));
