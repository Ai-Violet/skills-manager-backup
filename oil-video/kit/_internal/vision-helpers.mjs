// Cached native macOS Vision helpers (OCR readability + Face screening) with graceful non-macOS fallback.
// Keep compiled CLIs in the user's cache. Temporary files never become cache hits.
import {execFileSync} from "./run.cjs";
import { createHash, randomUUID } from "node:crypto";
import { lstat, mkdir, rename, rm, writeFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { homedir, tmpdir } from "node:os";

const OCR_SWIFT = `
import Foundation
import Vision
import CoreGraphics
import ImageIO

func run(_ path: String) -> [String: Any] {
    guard let src = CGImageSourceCreateWithURL(URL(fileURLWithPath: path) as CFURL, nil),
          let img = CGImageSourceCreateImageAtIndex(src, 0, nil) else {
        return ["file": path, "error": "cannot read", "boxes": []]
    }
    let W = Double(img.width), H = Double(img.height)
    var boxes: [[String: Any]] = []
    let req = VNRecognizeTextRequest()
    req.recognitionLevel = .accurate
    req.usesLanguageCorrection = false
    req.recognitionLanguages = ["zh-Hans", "en-US"]
    req.minimumTextHeight = 0.0
    let handler = VNImageRequestHandler(cgImage: img, options: [:])
    do { try handler.perform([req]) } catch { return ["file": path, "error": "\\(error)", "boxes": []] }
    for obs in req.results ?? [] {
        guard let cand = obs.topCandidates(1).first else { continue }
        let b = obs.boundingBox
        boxes.append([
            "x": b.minX * W, "y": (1 - b.maxY) * H,
            "w": b.width * W, "h": b.height * H,
            "conf": Double(cand.confidence), "text": cand.string
        ])
    }
    return ["file": path, "width": W, "height": H, "boxes": boxes]
}

for p in CommandLine.arguments.dropFirst() {
    let d = try! JSONSerialization.data(withJSONObject: run(p), options: [])
    print(String(data: d, encoding: .utf8)!)
}
`;

const FACE_SWIFT = `
import Foundation
import Vision
import CoreGraphics
import ImageIO

func run(_ path: String) -> [String: Any] {
    guard let src = CGImageSourceCreateWithURL(URL(fileURLWithPath: path) as CFURL, nil),
          let img = CGImageSourceCreateImageAtIndex(src, 0, nil) else {
        return ["file": path, "error": "cannot read", "faces": []]
    }
    let W = Double(img.width), H = Double(img.height)
    var faces: [[String: Any]] = []
    let req = VNDetectFaceRectanglesRequest()
    let handler = VNImageRequestHandler(cgImage: img, options: [:])
    do { try handler.perform([req]) } catch { return ["file": path, "error": "\\(error)", "faces": []] }
    for obs in req.results ?? [] {
        let b = obs.boundingBox
        faces.append([
            "x": b.minX * W, "y": (1 - b.maxY) * H,
            "w": b.width * W, "h": b.height * H,
            "areaRatio": b.width * b.height
        ])
    }
    return ["file": path, "width": W, "height": H, "faces": faces]
}

for p in CommandLine.arguments.dropFirst() {
    let d = try! JSONSerialization.data(withJSONObject: run(p), options: [])
    print(String(data: d, encoding: .utf8)!)
}
`;

// 认出照片或一帧帧画面里的主体。still 出一张蒙版；frames 整段认同一样东西，蒙版和收拾过背景的画面各出一份。
const SUBJECT_SWIFT = `
import Foundation
import Vision
import CoreImage
import ImageIO

func say(_ o: [String: Any]) -> Never { print(String(data: try! JSONSerialization.data(withJSONObject: o), encoding: .utf8)!); exit(0) }
let args = CommandLine.arguments
guard #available(macOS 14.0, *) else { say(["unsupported": "macOS 14 以上才有主体识别"]) }
let ci = CIContext(), gray = CGColorSpaceCreateDeviceGray(), rgb = CGColorSpace(name: CGColorSpace.sRGB)!
struct Thing { let id: Int; let x: Double; let y: Double; let share: Double }

@available(macOS 14.0, *)
func find(_ image: CIImage) throws -> (VNInstanceMaskObservation, VNImageRequestHandler, [Thing])? {
    let request = VNGenerateForegroundInstanceMaskRequest(), handler = VNImageRequestHandler(ciImage: image)
    try handler.perform([request])
    guard let seen = request.results?.first else { return nil }
    let map = seen.instanceMask
    CVPixelBufferLockBaseAddress(map, .readOnly); defer { CVPixelBufferUnlockBaseAddress(map, .readOnly) }
    let w = CVPixelBufferGetWidth(map), h = CVPixelBufferGetHeight(map), row = CVPixelBufferGetBytesPerRow(map)
    let px = CVPixelBufferGetBaseAddress(map)!.assumingMemoryBound(to: UInt8.self)
    var n = [Int: (Double, Double, Double)]()
    for y in 0..<h { for x in 0..<w { let v = Int(px[y * row + x]); if v > 0 { let o = n[v] ?? (0, 0, 0); n[v] = (o.0 + 1, o.1 + Double(x), o.2 + Double(y)) } } }
    return (seen, handler, n.map { Thing(id: $0.key, x: $0.value.1 / $0.value.0 / Double(w) * 100, y: $0.value.2 / $0.value.0 / Double(h) * 100, share: $0.value.0 / Double(w * h)) }.sorted { $0.share > $1.share })
}
func near(_ list: [Thing], _ p: (Double, Double)) -> Thing { list.min { hypot($0.x - p.0, $0.y - p.1) < hypot($1.x - p.0, $1.y - p.1) }! }
let spot = args[4].split(separator: ",").compactMap { Double($0) }

if args[1] == "still" {
    guard let image = CIImage(contentsOf: URL(fileURLWithPath: args[2]), options: [.applyOrientationProperty: true]) else { say(["error": "读不出这张照片"]) }
    do {
        guard let (seen, handler, list) = try find(image), !list.isEmpty else { say(["none": true]) }
        let ids = args[4] == "all" ? IndexSet(list.map { $0.id }) : IndexSet(integer: (spot.count == 2 ? near(list, (spot[0], spot[1])) : list[0]).id)
        let mask = CIImage(cvPixelBuffer: try seen.generateScaledMaskForImage(forInstances: ids, from: handler))
        try ci.writePNGRepresentation(of: mask, to: URL(fileURLWithPath: args[3]), format: .L8, colorSpace: gray)
        say(["things": list.map { ["at": "\\(Int($0.x)),\\(Int($0.y))", "share": ($0.share * 1000).rounded() / 1000, "taken": ids.contains($0.id)] as [String: Any] }])
    } catch { say(["error": error.localizedDescription]) }
}
let dir = URL(fileURLWithPath: args[2]), names = try FileManager.default.contentsOfDirectory(atPath: args[2]).filter { $0.hasPrefix("in-") }.sorted()
var last: Thing?, missed = 0, box = CGRect.null, full = CGRect.null
for name in names {
    try autoreleasepool {
        let image = CIImage(contentsOf: dir.appendingPathComponent(name))!, whole = image.extent, n = name.dropFirst(3).dropLast(4)
        full = whole
        var mask = CIImage(color: .black).cropped(to: whole)
        if let (seen, handler, list) = try find(image), !list.isEmpty {
            let t = last.map { near(list, ($0.x, $0.y)) } ?? (spot.count == 2 ? near(list, (spot[0], spot[1])) : list[0])
            last = t
            let buffer = try seen.generateScaledMaskForImage(forInstances: IndexSet(integer: t.id), from: handler)
            mask = CIImage(cvPixelBuffer: buffer)
            CVPixelBufferLockBaseAddress(buffer, .readOnly)
            let w = CVPixelBufferGetWidth(buffer), h = CVPixelBufferGetHeight(buffer), row = CVPixelBufferGetBytesPerRow(buffer) / 4, px = CVPixelBufferGetBaseAddress(buffer)!.assumingMemoryBound(to: Float32.self)
            var a = w, b = h, c = -1, d = -1
            for y in stride(from: 0, to: h, by: 2) { for x in stride(from: 0, to: w, by: 2) where px[y * row + x] > 0.1 { a = min(a, x); c = max(c, x); b = min(b, y); d = max(d, y) } }
            CVPixelBufferUnlockBaseAddress(buffer, .readOnly)
            if c >= 0 { box = box.union(CGRect(x: a, y: b, width: c - a + 2, height: d - b + 2)) }
        } else { missed += 1 }
        // 主体外面不留原来的背景，省体积；贴边留几像素原色，边上不发黑
        let wide = mask.clampedToExtent().applyingFilter("CIMorphologyMaximum", parameters: ["inputRadius": 9]).cropped(to: whole)
        let clean = image.applyingFilter("CIBlendWithMask", parameters: ["inputBackgroundImage": CIImage(color: CIColor(red: 0.5, green: 0.5, blue: 0.5)).cropped(to: whole), "inputMaskImage": wide])
        try ci.writePNGRepresentation(of: mask, to: dir.appendingPathComponent("mask-\\(n).png"), format: .L8, colorSpace: gray)
        try ci.writeJPEGRepresentation(of: clean, to: dir.appendingPathComponent("rgb-\\(n).jpg"), colorSpace: rgb, options: [kCGImageDestinationLossyCompressionQuality as CIImageRepresentationOption: 0.96])
    }
}
say(["frames": names.count, "missed": missed, "lost": box.isNull ? [] : [("上", box.minY <= 2), ("下", box.maxY >= full.height - 3), ("左", box.minX <= 2), ("右", box.maxX >= full.width - 3)].filter { $0.1 }.map { $0.0 }, "box": box.isNull ? [] : [box.minX, box.minY, box.width, box.height]])
`;

async function ensureSwiftBin(name, source) {
  if (process.platform === "win32") return { ok: false, reason: {
    ocr: "Windows 版不自动认字，请缩到手机大小核对文字大小和停留时间",
    faces: "Windows 版不自动识别人脸，请对照画面核对出镜位置和裁切",
    subject: "自动抠主体需要 macOS 14 或更高版本",
  }[name] };
  if (process.platform !== "darwin") return { ok: false, reason: `macOS Vision unavailable on ${process.platform}` };
  const file = `oil-video-vision-${name}-${createHash("sha256").update(source).digest("hex").slice(0, 10)}`;
  const temp = tmpdir();
  try {
    const home = homedir();
    if (isAbsolute(home) && home !== "/") {
      const dir = join(home, "Library", "Caches", "oil-video");
      await mkdir(dir, { recursive: true, mode: 0o700 });
      return await cachedSwiftBin(dir, file, source);
    }
  } catch { /* Read-only or unavailable user cache. */ }
  try {
    return await cachedSwiftBin(temp, file, source);
  } catch (err) {
    return { ok: false, reason: `Vision cache unavailable: ${err.message}` };
  }
}

async function cachedSwiftBin(dir, file, source) {
  const binPath = join(dir, file);
  const hit = await lstat(binPath).catch(() => null);
  if (hit?.isFile() && hit.uid === process.getuid() && hit.size && (hit.mode & 0o100)) return { ok: true, binPath };
  // Parallel processes publish only complete binaries, on the same filesystem.
  const mine = `${binPath}-${process.pid}-${randomUUID()}`, srcPath = `${mine}.swift`;
  await writeFile(srcPath, source, { flag: "wx" });
  try {
    try {
      execFileSync("swiftc", ["-O", srcPath, "-o", mine], { stdio: "pipe" });
    } catch (err) {
      return { ok: false, reason: err.code === "ENOENT" ? "没有 swiftc，装 Xcode 命令行工具：xcode-select --install" : `swiftc compile failed: ${err.message}` };
    }
    await rename(mine, binPath);
    return { ok: true, binPath };
  } finally {
    for (const path of [srcPath, mine]) await rm(path, { force: true }).catch(() => {});
  }
}

export async function runVisionOcr(imagePaths) {
  const tool = await ensureSwiftBin("ocr", OCR_SWIFT);
  if (!tool.ok) return { supported: false, reason: tool.reason, results: [] };
  if (!imagePaths.length) return { supported: true, results: [] };
  const out = execFileSync(tool.binPath, imagePaths, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  const results = out.trim().split("\n").filter(Boolean).map((line) => JSON.parse(line));
  return { supported: true, results };
}

export async function runVisionFaces(imagePaths) {
  const tool = await ensureSwiftBin("faces", FACE_SWIFT);
  if (!tool.ok) return { supported: false, reason: tool.reason, results: [] };
  if (!imagePaths.length) return { supported: true, results: [] };
  const out = execFileSync(tool.binPath, imagePaths, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  const results = out.trim().split("\n").filter(Boolean).map((line) => JSON.parse(line));
  return { supported: true, results };
}

/** mode 是 still（照片、蒙版）或 frames（装着 in-*.jpg 的目录）。pick 写 "x,y" 百分比或 "all"。 */
export async function runVisionSubject(mode, from, to = "-", pick = "-") {
  const tool = await ensureSwiftBin("subject", SUBJECT_SWIFT);
  if (!tool.ok) return { unsupported: tool.reason };
  return JSON.parse(execFileSync(tool.binPath, [mode, from, to, pick], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 8 * 1024 * 1024 }));
}
