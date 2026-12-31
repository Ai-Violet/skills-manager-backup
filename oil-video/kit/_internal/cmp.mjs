#!/usr/bin/env node
// Still sheets, exact crops and frame-true excerpts. Watching motion and
// comparing versions live in look.mjs.
// Modes:
//   node kit/oil.mjs cmp directions <img1> <img2> [img3] --out cmp-directions.png [--labels "Dir A,Dir B"]
//   node kit/oil.mjs cmp grid <video.mp4> --out grid.jpg [--count 16]
import { local } from "./local-assets.cjs";
import { scanSeams } from "./cut-seams.cjs";
import {execFile,execFileSync,MIN} from "./run.cjs";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, realpath, rm, open, writeFile, rename } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { tmpdir } from "node:os";


const CJK_FONT_CANDIDATES = [
  "/System/Library/Fonts/PingFang.ttc",
  "/System/Library/Fonts/Hiragino Sans GB.ttc",
  "/System/Library/Fonts/STHeiti Medium.ttc",
  "/System/Library/Fonts/Supplemental/Songti.ttc",
  "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
  "/usr/share/fonts/truetype/noto/NotoSansCJK-Regular.ttc",
  "C:/Windows/Fonts/msyh.ttc",
];
const CJK_FONT = CJK_FONT_CANDIDATES.find((p) => existsSync(p)) || null;
export const FONT_OPT = CJK_FONT ? `fontfile='${CJK_FONT.replace(/[:'\\]/g, "\\$&")}':` : "";

export function probeVideo(absPath) {
  const j = JSON.parse(
    execFileSync(
      "ffprobe",
      ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height,duration,side_data_list:stream_tags=rotate:format=duration", "-of", "json", absPath],
      { encoding: "utf8" },
    ),
  );
  const s = j.streams?.[0] || {};
  let w = Number(s.width || 1920);
  let h = Number(s.height || 1080);
  const rotSide = (s.side_data_list || []).find((d) => Number.isFinite(Number(d.rotation)))?.rotation;
  const rotTag = Number(s.tags?.rotate ?? rotSide ?? 0);
  if (Math.abs(rotTag % 180) === 90) [w, h] = [h, w];
  const sDur = Number(s.duration);
  const fDur = Number(j.format?.duration);
  const duration = Number.isFinite(sDur) && Number.isFinite(fDur)
    ? Math.min(sDur, fDur)
    : (Number.isFinite(sDur) ? sDur : (Number.isFinite(fDur) ? fDur : 16));
  return { width: w, height: h, duration };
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

async function extractLabeledFrame(absVideo, ts, outFile, tileW, tileH, extraLabel = "", footer = false) {
  const label = extraLabel ? `${extraLabel}  t=${ts.toFixed(2)}s` : `t=${ts.toFixed(2)}s`;
  const safe = label.replace(/[:'\\;[\]%]/g, " ");
  if(footer){
    const vf=`scale=${tileW}:${tileH}:force_original_aspect_ratio=decrease,pad=${tileW}:${tileH}:(ow-iw)/2:(oh-ih)/2:color=0x111318,pad=iw:ih+26:0:0:color=0x111318,drawtext=${FONT_OPT}text='${safe}':expansion=none:fontcolor=white:fontsize=16:x=12:y=${tileH}+(26-text_h)/2`;
    await execFile("ffmpeg",["-y","-v","error","-ss",ts.toFixed(6),"-i",absVideo,"-frames:v","1","-vf",vf,"-q:v","2",outFile]);
    return;
  }
  const boxW = Math.min(tileW - 16, Math.max(118, safe.length * 14 + 24));
  const vfText = `scale=${tileW}:${tileH}:force_original_aspect_ratio=decrease,pad=${tileW}:${tileH}:(ow-iw)/2:(oh-ih)/2:color=0x111318,drawbox=x=8:y=8:w=${boxW}:h=28:color=black@0.68:t=fill,drawtext=${FONT_OPT}text='${safe}':expansion=none:fontcolor=white:fontsize=16:x=16:y=14`;
  try {
    await execFile("ffmpeg", ["-y", "-v", "error", "-ss", ts.toFixed(3), "-i", absVideo, "-vframes", "1", "-vf", vfText, "-q:v", "2", outFile]);
  } catch {
    const vfPlain = `scale=${tileW}:${tileH}:force_original_aspect_ratio=decrease,pad=${tileW}:${tileH}:(ow-iw)/2:(oh-ih)/2:color=0x111318`;
    await execFile("ffmpeg", ["-y", "-v", "error", "-ss", ts.toFixed(3), "-i", absVideo, "-vframes", "1", "-vf", vfPlain, "-q:v", "2", outFile]);
  }
}

async function runCli() {
  const USAGE =
    "Usage:\n" +
    "  node kit/oil.mjs cmp slow-delivered <final.mp4> --range a..b --slow 4 --out slow.mp4 (original frames, silent)\n" +
    "  node kit/oil.mjs cmp crop <image-or-video> --t seconds --rect x,y,w,h --out detail.png\n" +
    "  node kit/oil.mjs cmp directions <img1> <img2> [img3] --out <cmp.png> [--labels 'A,B']\n" +
    "  node kit/oil.mjs cmp cut-seams <video.mp4> [--cuts t1,t2,...|events.json] --out cut-seams.jpg\n" +
    "  node kit/oil.mjs cmp grid <video.mp4> --out <grid.jpg> [--count 16]\n" +
    "\n" +
    "Options:\n" +
    "  --out <path>       Output image or video path\n" +
    "  --labels 'A,B'     Comma-separated labels (directions)\n" +
    "  --count <n>        Number of tiles for grid (4..16, default: 16)\n" +
    "  --range <a..b>     Time span for slow-delivered\n" +
    "  -h, --help         Show this help";
  const [mode, ...rest] = process.argv.slice(2);
  if (mode === "-h" || mode === "--help" || rest.includes("-h") || rest.includes("--help")) {
    console.log(USAGE);
    process.exit(0);
  }
  if (!mode || !["cut-seams","directions", "grid", "slow-delivered", "crop"].includes(mode)) {
    console.error(USAGE);
    process.exit(1);
  }

  let parsed;
  try {
    parsed = parseArgs({
      args: rest,
      allowPositionals: true,
      options: {
        help: { type: "boolean", short: "h" },
        cuts: { type: "string" },
        out: { type: "string" },
        labels: { type: "string" },
        count: { type: "string", default: "16" },
        slow:{type:"string"}, t:{type:"string"}, rect:{type:"string"},
        range: { type: "string" },
      },
    });
  } catch (err) {
    console.error(`cmp.mjs error: ${err.message}\nValid options for "${mode}": --out, --labels, --count, --range, -h/--help\n\n${USAGE}`);
    process.exit(1);
  }
  const { values: opts, positionals: inputs } = parsed;

  if(mode==="cut-seams"){
    if(inputs.length!==1||!opts.out)throw Error(USAGE);
    const video=resolve(inputs[0]),out=resolve(opts.out);
    const seams=await scanSeams(video,opts.cuts);
    console.log(JSON.stringify({ok:true,mode,out,...await cutSheet(video,out,seams)}));
    return;
  }
  if(mode==="crop" || mode==="slow-delivered") {
    const src=resolve(inputs[0]), out=resolve(opts.out);
    if(src===out) throw new Error("Choose a separate output");
    const info=probeVideo(src);
    await mkdir(dirname(out),{recursive:true});
    const args=["-y","-v","error","-i",src,"-an"];
    let details;
    if(mode==="crop"){
      const rect=(opts.rect||"").split(",").map(Number), [x,y,w,h]=rect, t=Number(opts.t??0);
      if(rect.length!==4 || !rect.every(Number.isInteger) || x<0 || y<0 || w<1 || h<1 ||
         x+w>info.width || y+h>info.height || !(t>=0 && t<info.duration)) throw new RangeError("Invalid crop or timestamp");
      args.push("-ss",String(t),"-vf",`format=rgb24,crop=${w}:${h}:${x}:${y}:exact=1`,"-frames:v","1");
      details={rect,t,scale:1};
    } else {
      const range=(opts.range??("0.."+info.duration)).split("..").map(Number);
      const [a,b]=range, slow=Number(opts.slow??4);
      if(range.length!==2 || !(a>=0 && b>a && a<info.duration && slow>=1) || ![a,b,slow].every(Number.isFinite)) throw new RangeError("Invalid range or slow factor");
      // Scale timestamps and the last packet duration. Passthrough keeps
      // exactly one encoded picture for every selected source frame.
      args.push("-vf",`trim=start=${a}:end=${b},setpts=${slow}*(PTS-STARTPTS)`,
        "-fps_mode","passthrough","-bsf:v",`setts=duration=${slow}*DURATION`,"-c:v","libx264","-crf","0");
      details={range,slow,source:"delivered-frames",interpolated:false};
    }
    await execFile("ffmpeg",[...args,out]);
    console.log(JSON.stringify({ok:true,mode,...details,out}));
    return;
  }
  if (mode === "directions") {
    if (inputs.length < 2) {
      console.error("directions mode requires 2-3 image files");
      process.exit(1);
    }
    const outPath = resolve(opts.out || "cmp-directions.png");
    await mkdir(dirname(outPath), { recursive: true });
    const imgs = inputs.slice(0, 3).map((p) => resolve(p));
    const labels = (opts.labels ? opts.labels.split(",") : imgs.map((_, i) => `Direction ${i + 1}`)).map((s) => s.trim());

    const p0 = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "json", imgs[0]], { encoding: "utf8" })).streams[0];
    const isPortrait = p0.height > p0.width;
    const tileW = isPortrait ? 540 : 960;
    const tileH = Math.max(2, Math.round((tileW * p0.height) / p0.width / 2) * 2);

    const ffArgs = ["-y", "-v", "error"];
    for (const img of imgs) ffArgs.push("-i", img);

    const filters = [];
    const stackInputs = [];
    for (let i = 0; i < imgs.length; i++) {
      const safeLabel = (labels[i] || `Direction ${i + 1}`).replace(/[:'\\;[\]%]/g, " ");
      filters.push(
        `[${i}:v]scale=${tileW}:${tileH}:force_original_aspect_ratio=decrease,pad=${tileW}:${tileH}:(ow-iw)/2:(oh-ih)/2:color=0x111318,pad=${tileW + 24}:${tileH + 64}:12:52:color=0x0E1014,drawtext=${FONT_OPT}text='${safeLabel}':expansion=none:fontcolor=white:fontsize=24:x=20:y=16[v${i}]`,
      );
      stackInputs.push(`[v${i}]`);
    }
    filters.push(`${stackInputs.join("")}hstack=inputs=${imgs.length}[out]`);
    ffArgs.push("-filter_complex", filters.join(";"), "-map", "[out]", outPath);

    try {
      execFileSync("ffmpeg", ffArgs);
    } catch {
      const fbFilters = [];
      for (let i = 0; i < imgs.length; i++) {
        fbFilters.push(`[${i}:v]scale=${tileW}:${tileH}:force_original_aspect_ratio=decrease,pad=${tileW + 16}:${tileH + 16}:8:8:color=0x0E1014[v${i}]`);
      }
      fbFilters.push(`${stackInputs.join("")}hstack=inputs=${imgs.length}[out]`);
      const fbArgs = ["-y", "-v", "error", ...imgs.flatMap((img) => ["-i", img]), "-filter_complex", fbFilters.join(";"), "-map", "[out]", outPath];
      execFileSync("ffmpeg", fbArgs);
    }
    console.log(JSON.stringify({ ok: true, mode: "directions", count: imgs.length, out: outPath }));
  } else if (mode === "grid") {
    if (inputs.length < 1) {
      console.error("grid mode requires <video.mp4>");
      process.exit(1);
    }
    const absVideo = resolve(inputs[0]);
    const outPath = resolve(opts.out || "grid.jpg");
    await mkdir(dirname(outPath), { recursive: true });
    const count = Math.max(4, Math.min(16, Number(opts.count) || 16));
    const info = probeVideo(absVideo);
    const maxSeek = Math.max(0, info.duration - 0.08);
    const tileW = info.width >= info.height ? 640 : 360;
    const tileH = Math.max(2, Math.round((tileW * info.height) / info.width / 2) * 2);
    const cols = Math.min(4, count);
    const rows = Math.ceil(count / cols);
    // Label the selected source frame, including variable-frame-rate material.
    const pts=execFileSync("ffprobe",["-v","error","-select_streams","v:0","-show_entries",
      "frame=best_effort_timestamp_time","-of","csv=p=0",absVideo],{encoding:"utf8",maxBuffer:64*1024**2})
      .split("\n").map(line=>parseFloat(line)).filter(Number.isFinite);
    if(!pts.length)throw Error("Missing frame timestamps");
    const times=Array.from({length:count},(_,i)=>{
      const at=Math.min(maxSeek,((i+.45)/count)*info.duration);
      const frame=Math.max(0,pts.findLastIndex(t=>t-pts[0]<=at));
      const time=pts[frame]-pts[0];
      return {frame,time};
    });

    const tmp = await mkdtemp(join(tmpdir(), "oil-grid-"));
    try {
      await runPool(times, 6, ({time,frame}, i) => extractLabeledFrame(absVideo, time, join(tmp, `g_${String(i).padStart(2, "0")}.jpg`), tileW, tileH, "F"+frame,true));
      await execFile("ffmpeg", [
        "-y", "-v", "error",
        "-i", join(tmp, "g_%02d.jpg"),
        "-vf", `tile=${cols}x${rows}:padding=4:margin=4:color=0x141418`,
        "-q:v", "2", outPath,
      ]);
      console.log(JSON.stringify({ ok: true, mode: "grid", count, tileW,tileH,labelHeight:26,frames:times, duration: Number(info.duration.toFixed(2)), out: outPath }));
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  }
}

const isMain = process.argv[1] && (await realpath(process.argv[1]).catch(() => "")) === (await realpath(fileURLToPath(import.meta.url)).catch(() => ""));
if (isMain) await runCli();

// Select on decoded frame number, then repeat shared frames for adjacent rows.
// Labels occupy a separate strip so even a one-frame border stays visible.
export async function cutSheet(video,out,{cuts,fps,frameCount,source}){
  if(resolve(video)===resolve(out)||!/\.jpe?g$/i.test(out))throw Error("Choose a separate JPEG output");
  local(dirname(out),".","mkdir");
  out=local(dirname(out),resolve(out),"output");
  // Private JPEG comment identifies regenerable sheets without a sidecar.
  const mark=Buffer.from("Oil Video cut-seams v1");
  const header=Buffer.concat([Buffer.from([255,216,255,254,0,mark.length+2]),mark]);
  if(existsSync(out)){
    const handle=await open(out,"r");
    try{
      const {buffer}=await handle.read(Buffer.alloc(header.length));
      if(!buffer.equals(header))throw Error("Refusing to overwrite unknown cut sheet");
    }finally{await handle.close()}
  }
  const info=probeVideo(video);
  const w=info.width>=info.height?720:448;
  const h=Math.min(1024,Math.max(2,2*Math.round(w*info.height/info.width/2)));
  const centers=[...new Set(cuts.map(c=>source==="auto"&&c.priority?c.focus:c.frame))].slice(0,24).sort((a,b)=>a-b);
  const rows=centers.length?centers:[Math.floor(frameCount/2)];
  const frames=rows.flatMap(f=>[f-1,f,f+1].map(i=>Math.max(0,Math.min(frameCount-1,i))));
  const unique=[...new Set(frames)].sort((a,b)=>a-b);
  const select=unique.map(i=>"eq(n,"+i+")").join("+");
  const bytes=w*h*3;
  const pixels=execFileSync("ffmpeg",["-v","error","-i",video,"-map","0:v:0","-vf",
    "select='"+select+"',scale="+w+":"+h+":force_original_aspect_ratio=decrease,pad="+w+":"+h+":(ow-iw)/2:(oh-ih)/2,format=rgb24",
    "-fps_mode","passthrough","-f","rawvideo","-"],{maxBuffer:bytes*(unique.length+1)});
  if(pixels.length!==bytes*unique.length)throw Error("Incomplete cut frame extraction");
  const labels=frames.map((f,i)=>{
    const label=(centers.length?"":"NO CUT   ")+"F"+f+"   "+(f/fps).toFixed(6)+" s";
    return "drawtext="+FONT_OPT+"text='"+label+"':fontcolor="+(i%3===1?"yellow":"white")+":fontsize=22:x=12:y=9:enable='eq(n,"+i+")'";
  });
  const input=Buffer.concat(frames.map(f=>{
    const p=unique.indexOf(f)*bytes;
    return pixels.subarray(p,p+bytes);
  }));
  const jpg=execFileSync("ffmpeg",["-v","error","-f","rawvideo","-pix_fmt","rgb24","-s",w+"x"+h,"-i","-","-vf",
    ["pad=iw:ih+40:0:40:color=0x15171a",...labels,"tile=3x"+rows.length+":padding=2"].join(","),
    "-frames:v","1","-q:v","2","-f","mjpeg","-"],{input,maxBuffer:64*1024**2,timeout:5*MIN});
  if(jpg.length<4||jpg.readUInt16BE(0)!==0xffd8)throw Error("Invalid JPEG");
  const temp=await mkdtemp(join(dirname(out),".seams-"));
  try{
    const dest=join(temp,"sheet.jpg");
    await writeFile(dest,Buffer.concat([header,jpg.subarray(2)]),{flag:"wx"});
    await rename(dest,out);
  }finally{await rm(temp,{recursive:true,force:true})}
  return {count:centers.length,centers,frames,fps};
}
