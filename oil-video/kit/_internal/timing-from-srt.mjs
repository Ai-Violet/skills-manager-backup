#!/usr/bin/env node
// Oil Video 2.5 — Universal SRT/VTT -> timing.json Bridge for Voiceover-Driven Videos
// Usage:
//   node kit/oil.mjs timing-from-srt <subtitles.srt> --out <timing.json> [--vo voice.wav] [--gap 0.65] [--segments "S01:1..4,S02:5..10"] [--tail 0.6]
import {execFileSync} from "./run.cjs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { parseArgs } from "node:util";

const { values: opts, positionals: [srtPath] } = parseArgs({
  allowPositionals: true,
  options: {
    help: { type: "boolean", short: "h" },
    out: { type: "string", default: "timing.json" },
    vo: { type: "string" },
    gap: { type: "string", default: "0.65" },
    segments: { type: "string" },
    tail: { type: "string", default: "0.6" },
  },
});

if (opts.help) {
  console.log(
    "Usage: node kit/oil.mjs timing-from-srt <subtitles.srt|vtt> [options]\n\n" +
    "Options:\n" +
    "  --out <path>       Output JSON path (default: timing.json)\n" +
    "  --vo <voice.wav>   Probe voiceover duration via ffprobe\n" +
    "  --gap <sec>        Auto-segment pause threshold (default: 0.65)\n" +
    "  --segments <spec>  Manual segments: 'S01:1..4,S02:5-8,S03:9' (accepts .., -, single index, commas or spaces)\n" +
    "  --tail <sec>       Trailing pad after last cue (default: 0.6)\n" +
    "  -h, --help         Show this help",
  );
  process.exit(0);
}

if (!srtPath) {
  console.error("Usage: node kit/oil.mjs timing-from-srt <subtitles.srt|vtt> --out <timing.json> [--vo voice.wav] [--gap 0.65] [--segments 'S01:1..4,S02:5-8,S03:9']");
  process.exit(1);
}

function parseTimestamp(str) {
  const clean = str.trim().replace(",", ".");
  const parts = clean.split(":").map(Number);
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return Number(clean) || 0;
}

const raw = (await readFile(resolve(srtPath), "utf8"))
  .replace(/^\uFEFF/, "")
  .replace(/\r\n/g, "\n")
  .replace(/\r/g, "\n")
  .replace(/^WEBVTT[^\n]*\n+/i, "");

const cues = [];
const blocks = raw.trim().split(/\n\s*\n/);
for (const block of blocks) {
  const lines = block.split("\n").map((l) => l.trim()).filter(Boolean);
  if (!lines.length) continue;
  const timeIdx = lines.findIndex((l) => l.includes("-->"));
  if (timeIdx < 0) continue;
  const [a, b] = lines[timeIdx].split("-->").map((s) => s.trim().split(/\s+/)[0]);
  const start = Number(parseTimestamp(a).toFixed(3));
  const end = Number(parseTimestamp(b).toFixed(3));
  const text = lines.slice(timeIdx + 1).join(" ").trim();
  const index = cues.length + 1;
  cues.push({ index, start, end, dur: Number(Math.max(0.01, end - start).toFixed(3)), text });
}

if (!cues.length) {
  console.error(`No valid subtitle cues found in ${srtPath}`);
  process.exit(1);
}

let voDuration = null;
if (opts.vo) {
  const out = execFileSync(
    "ffprobe",
    ["-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", resolve(opts.vo)],
    { encoding: "utf8" },
  ).trim();
  if (Number.isFinite(Number(out))) voDuration = Number(Number(out).toFixed(3));
}

const tail = Math.max(0, Number(opts.tail) || 0.6);
const lastCueEnd = cues[cues.length - 1].end;
const totalDuration = Number(Math.max(voDuration || 0, lastCueEnd + tail).toFixed(3));

let segments = [];
if (opts.segments) {
  const specs = opts.segments.split(/[,;\s]+/).map((s) => s.trim()).filter(Boolean);
  for (const spec of specs) {
    const m = spec.match(/^([^:]+):(\d+)(?:(?:\.\.|-)(\d+))?$/);
    if (!m) throw new Error(`Invalid --segments entry "${spec}" (expected ID:1..5, ID:1-5, or ID:5)`);
    const [, id, aStr, bStr] = m;
    const a = Number(aStr);
    const b = bStr != null ? Number(bStr) : a;
    if (b < a) throw new Error(`Invalid --segments range "${spec}" (end < start)`);
    const slice = cues.filter((c) => c.index >= a && c.index <= b);
    if (!slice.length) throw new Error(`Segment ${id} (${a}..${b}) matched 0 cues`);
    segments.push({ id, cues: slice });
  }
} else {
  const gapSec = Math.max(0.15, Number(opts.gap) || 0.65);
  let cur = [cues[0]];
  for (let i = 1; i < cues.length; i++) {
    const pause = cues[i].start - cues[i - 1].end;
    if (pause >= gapSec) {
      segments.push({ id: `S${String(segments.length + 1).padStart(2, "0")}`, cues: cur });
      cur = [cues[i]];
    } else {
      cur.push(cues[i]);
    }
  }
  if (cur.length) segments.push({ id: `S${String(segments.length + 1).padStart(2, "0")}`, cues: cur });
}

// Compute contiguous segment boundaries at midpoints between adjacent segments
for (let i = 0; i < segments.length; i++) {
  const prevEnd = i === 0 ? 0 : (segments[i - 1].cues.at(-1).end + segments[i].cues[0].start) * 0.5;
  const nextStart = i === segments.length - 1
    ? totalDuration
    : (segments[i].cues.at(-1).end + segments[i + 1].cues[0].start) * 0.5;
  segments[i].start = Number(prevEnd.toFixed(3));
  segments[i].end = Number(nextStart.toFixed(3));
  segments[i].dur = Number(Math.max(0.05, nextStart - prevEnd).toFixed(3));
  for (const c of segments[i].cues) c.segId = segments[i].id;
}

// Advisory long-line check (helps keep subtitles single-line readable without blocking)
const longLines = [];
for (const c of cues) {
  const cjk = (c.text.match(/[\u4e00-\u9fff]/g) || []).length;
  const effectiveLen = cjk > 0 ? cjk + (c.text.length - cjk) * 0.5 : c.text.length * 0.4;
  if (effectiveLen > 22) {
    longLines.push({ index: c.index, start: c.start, chars: c.text.length, text: c.text });
  }
}

const outPath = resolve(opts.out);
await mkdir(dirname(outPath), { recursive: true });
const payload = {
  ok: true,
  source: resolve(srtPath),
  voiceover: opts.vo ? resolve(opts.vo) : null,
  voDuration,
  duration: totalDuration,
  totalCues: cues.length,
  totalSegments: segments.length,
  longLineAdvisory: longLines,
  segments,
  cues,
};
await writeFile(outPath, JSON.stringify(payload, null, 2) + "\n");
console.log(JSON.stringify({
  ok: true,
  out: outPath,
  duration: totalDuration,
  totalCues: cues.length,
  totalSegments: segments.length,
  longLineAdvisoryCount: longLines.length,
}));
