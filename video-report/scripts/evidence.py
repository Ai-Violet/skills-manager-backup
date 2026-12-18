#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""evidence.py — 证据契约：把 agent 拿到的视频内容规范化成 skill 能吃的格式。

它自己不取任何内容：不下载、不转写、不抽帧、不装依赖。
取内容交给正在用这个 skill 的 agent —— 每个 agent 都有自己的音视频模型。

用法：
    python scripts/evidence.py init --out evidence.json --title "原题" --url "链接"
    python scripts/evidence.py check evidence.json
    python scripts/evidence.py to-transcript evidence.json --out transcript.txt
    python scripts/evidence.py from-transcript transcript.txt --out evidence.json

退出码：
    0  证据够用（含明确降级）
    1  证据不足，写不出有意义的报告
    2  文件格式错误

证据等级 source（从高到低）：
    subtitle  平台字幕轨，逐字，最高
    asr       语音转写，专名可能错
    on_screen 画面上的字
    user      用户提供的文字稿
    inferred  推断（默认不可当原话引用）
"""

import argparse
import io
import json
import os
import re
import sys
from collections import Counter

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")

SCHEMA = 1
SRC_LEVELS = ("subtitle", "asr", "on_screen", "user", "inferred")
FIG_KINDS = ("幻灯片", "架构图", "代码", "终端", "表格", "手写", "实拍")

SRC_NOTE = {
    "subtitle": "平台字幕轨，逐字，可直接当原话引用",
    "asr": "语音转写，专名可能听错，引用前要回画面核",
    "on_screen": "画面上的字，不是口播原话",
    "user": "用户提供的文字稿，来源可信但未必逐字",
    "inferred": "推断内容，不能当原话",
}


def _sec(s):
    """'12:34' / '1:02:03' / '754' / '12:34.5' -> 秒"""
    s = str(s or "").strip().replace("：", ":")
    if not s:
        return 0.0
    m = re.search(r"\d+(?::\d+)*(?:\.\d+)?", s)
    if not m:
        return 0.0
    total = 0.0
    for part in m.group().split(":"):
        try:
            total = total * 60 + float(part)
        except ValueError:
            return 0.0
    return total


def _hms(sec):
    sec = int(max(0, float(sec or 0)))
    return "%02d:%02d:%02d" % (sec // 3600, (sec % 3600) // 60, sec % 60)


def load(path):
    try:
        return json.loads(io.open(path, encoding="utf-8").read())
    except FileNotFoundError:
        sys.exit("找不到文件：%s" % path)
    except Exception as e:
        print("不是合法 JSON：%s（%s）" % (path, e), file=sys.stderr)
        sys.exit(2)


def duration_of(ev):
    """总时长（秒）：优先 meta.时长，其次 segments 最后一段的 to。"""
    meta = ev.get("meta") or {}
    d = _sec(meta.get("时长"))
    if d > 0:
        return d
    segs = (ev.get("transcript") or {}).get("segments") or []
    if segs:
        last = segs[-1]
        return float(last.get("to") or last.get("t") or 0)
    return 0.0


def covered_seconds(segments):
    """把有文本的时间区间求并集长度（扫描线）。相邻/重叠不重复计。"""
    iv = []
    for s in segments or []:
        t = float(s.get("t") or 0)
        to = float(s.get("to") or t)
        if to < t:
            to = t
        if (s.get("text") or "").strip():
            iv.append((t, to))
    if not iv:
        return 0.0
    iv.sort()
    total = 0.0
    cs, ce = iv[0]
    for s, e in iv[1:]:
        if s > ce:
            total += ce - cs
            cs, ce = s, e
        else:
            ce = max(ce, e)
    total += ce - cs
    return total


def analyse(ev):
    """返回体检结果 dict。不做 I/O。"""
    tr = ev.get("transcript") or {}
    segs = tr.get("segments") or []
    dur = duration_of(ev)
    cov = covered_seconds(segs)
    ratio = (cov / dur) if dur > 0 else (1.0 if segs else 0.0)
    figs = ev.get("visuals") or []
    n_text = sum(1 for s in segs if (s.get("text") or "").strip())

    problems = []
    hints = []

    src = (tr.get("source") or "").strip()
    if src and src not in SRC_LEVELS:
        problems.append("transcript.source 不认识：%s（只认 %s）"
                        % (src, " / ".join(SRC_LEVELS)))
    for i, f in enumerate(figs):
        k = (f.get("kind") or "").strip()
        if k and k not in FIG_KINDS:
            problems.append("visuals[%d].kind 不认识：%s（只认 %s）"
                            % (i, k, " / ".join(FIG_KINDS)))
        if not (f.get("what") or "").strip():
            problems.append("visuals[%d] 缺 what（画面里写了什么）" % i)

    if dur > 0 and segs and ratio < 0.7:
        hints.append("口播只覆盖 %.0f%% 的时长（%.0f/%.0f 秒）—— 中段可能有空白，回原片看是不是漏了"
                     % (ratio * 100, cov, dur))

    has_text = n_text > 0 and ratio >= 0.3
    has_vis = len(figs) > 0
    if has_text and has_vis:
        level, verdict = "L1", "完整 —— 口播与画面都有，可以写完整报告"
    elif has_text:
        level, verdict = "L2", "只有口播 —— 写文字稿版报告：figures 留空，不要编画面"
    elif has_vis:
        level, verdict = "L3", "只有画面 —— 写画面版报告：quotes 留空，不要假装有原话"
    else:
        level, verdict = "L4", "只有元数据 —— 写不出有意义的报告"

    if level == "L4":
        problems.append("没有任何口播文字，也没有任何画面描述")
        hints.append("按代价从低到高，选一条：")
        hints.append("  1. 你自己（agent）看一遍视频，把口播与画面写进 evidence.json")
        hints.append("  2. 让用户给字幕文件 / 文字稿，填进 transcript.segments")
        hints.append("  3. 只写「标题 + 简介」摘要，并在报告里明确标注是缩水版")

    return {
        "level": level, "verdict": verdict,
        "duration": dur, "covered": cov, "ratio": ratio,
        "segments": n_text, "visuals": len(figs),
        "source": src, "problems": problems, "hints": hints,
        "ok": not problems,
    }


def cmd_init(a):
    ev = {
        "schema": SCHEMA,
        "meta": {
            "编号": a.id or "",
            "标题": a.title or "",
            "时长": a.duration or "",
            "作者": "", "作者主页": "",
            "视频链接": a.url or "",
            "简介": "", "平台": a.platform or "",
        },
        "capabilities": {"used": [], "missing": [], "agent": ""},
        "transcript": {"source": "", "confidence": "", "segments": []},
        "visuals": [],
        "notes": [],
    }
    io.open(a.out, "w", encoding="utf-8", newline="\n").write(
        json.dumps(ev, ensure_ascii=False, indent=2) + "\n")
    print("已建空证据：%s" % a.out)
    print("")
    print("接下来把三样东西填进去（能填多少填多少，填不了的留空）：")
    print("  1. meta          标题 / 时长 / 作者 / 链接 —— 这些最便宜，先填")
    print("  2. transcript    带时间码的口播文字。source 写清楚来源：")
    print("                   subtitle（字幕轨）/ asr（你转的）/ on_screen（画面字）/ user（用户给的）")
    print("  3. visuals       每个时间点画面里有什么：kind + what + read")
    print("")
    print("填完跑：python scripts/evidence.py check %s" % a.out)
    return 0


def cmd_check(a):
    ev = load(a.path)
    r = analyse(ev)
    meta = ev.get("meta") or {}
    caps = ev.get("capabilities") or {}

    print("证据体检：%s" % a.path)
    print("  标题    %s" % (meta.get("标题") or "（空）"))
    dur = r["duration"]
    if dur:
        print("  时长    %s（%.0f 秒）" % (meta.get("时长") or "—", dur))
    else:
        print("  时长    （空）")
    if r["segments"]:
        print("  口播    %s · 覆盖率 %.0f%%（%.0f/%.0f 秒）· %d 段"
              % (r["source"] or "未标来源", r["ratio"] * 100, r["covered"], dur, r["segments"]))
        if r["source"] in SRC_NOTE:
            print("          %s" % SRC_NOTE[r["source"]])
    else:
        print("  口播    （无）")
    if r["visuals"]:
        c = Counter((f.get("kind") or "未标") for f in (ev.get("visuals") or []))
        print("  画面    %d 条（%s）" % (r["visuals"], " · ".join("%s %d" % kv for kv in c.items())))
    else:
        print("  画面    （无）")
    used = caps.get("used") or []
    missing = caps.get("missing") or []
    if used or missing:
        print("  能力    用了：%s" % ("、".join(used) or "—"))
        if missing:
            print("          缺：%s" % "、".join(missing))
    print("")
    print("判定    %s %s" % (r["level"], r["verdict"]))
    for p in r["problems"]:
        print("  x %s" % p)
    for h in r["hints"]:
        print("  · %s" % h)

    if not r["ok"]:
        return 2
    if r["level"] == "L4":
        return 1
    return 0


def cmd_to_transcript(a):
    ev = load(a.path)
    meta = ev.get("meta") or {}
    tr = ev.get("transcript") or {}
    segs = [s for s in (tr.get("segments") or []) if (s.get("text") or "").strip()]
    if not segs:
        print("evidence 里没有口播文字，转不出 transcript", file=sys.stderr)
        return 1
    segs.sort(key=lambda s: float(s.get("t") or 0))

    # 合并规则：只有「又近又短」才算碎段。
    # 时间码是报告里所有深链的锚 —— 合并过头会让每一条原话都指向同一处。
    #   gap <= 1.5 秒  且  上一段 <= 8 秒  -> 同一口气，合并
    #   否则各自成段（哪怕 gap = 0，只要上一段够长就是独立观点）
    blocks = []
    for s in segs:
        t = float(s.get("t") or 0)
        to = float(s.get("to") or t)
        tx = (s.get("text") or "").strip()
        if blocks:
            gap = t - blocks[-1][1]
            prev_span = blocks[-1][1] - blocks[-1][0]
            if gap <= 1.5 and prev_span <= 8.0:
                blocks[-1][2].append(tx)
                blocks[-1][1] = max(blocks[-1][1], to)
                continue
        blocks.append([t, to, [tx]])

    src = tr.get("source") or "unknown"
    head = meta.get("标题") or "视频"
    out = ["# %s · 证据来源：%s" % (head, src), ""]
    for st, _to, texts in blocks:
        out.append("Speaker 1 %s" % _hms(st))
        out.append("".join(texts).strip())
        out.append("")
    text = "\n".join(out).rstrip() + "\n"
    dst = a.out or "transcript.txt"
    io.open(dst, "w", encoding="utf-8", newline="\n").write(text)
    print("已转出：%s（%d 段 / %d 字，来源 %s）" % (dst, len(blocks), len(text), src))
    return 0


SEG_RE = re.compile(r"^\s*(Speaker\s*\d+|说话人\s*\d+)\s+(\d{1,2}:\d{2}:\d{2}(?:\.\d+)?)\s*$", re.M)


def cmd_from_transcript(a):
    raw = io.open(a.path, encoding="utf-8", errors="ignore").read()
    marks = list(SEG_RE.finditer(raw))
    segs = []
    for i, m in enumerate(marks):
        start = m.end()
        end = marks[i + 1].start() if i + 1 < len(marks) else len(raw)
        body = " ".join(x.strip() for x in raw[start:end].strip().splitlines() if x.strip())
        if body:
            t = _sec(m.group(2))
            segs.append({"t": round(t, 2), "to": round(t, 2), "text": body})
    for i in range(len(segs) - 1):
        segs[i]["to"] = segs[i + 1]["t"]
    if segs:
        segs[-1]["to"] = segs[-1]["t"] + max(5.0, len(segs[-1]["text"]) / 5.0)

    head = raw.split("\n", 1)[0].lstrip("# ").strip()
    low = head.lower()
    if "subtitle" in low:
        src = "subtitle"
    elif "asr" in low:
        src = "asr"
    elif "on_screen" in low or "画面" in head:
        src = "on_screen"
    else:
        src = "user"
    ev = {
        "schema": SCHEMA,
        "meta": {"编号": "", "标题": head,
                 "时长": _hms(segs[-1]["to"]) if segs else "",
                 "作者": "", "作者主页": "", "视频链接": "", "简介": "", "平台": ""},
        "capabilities": {"used": [src], "missing": [], "agent": "from-transcript"},
        "transcript": {"source": src, "confidence": "", "segments": segs},
        "visuals": [],
        "notes": ["由 transcript.txt 升级而来，meta 与 visuals 需手工补"],
    }
    dst = a.out or "evidence.json"
    io.open(dst, "w", encoding="utf-8", newline="\n").write(
        json.dumps(ev, ensure_ascii=False, indent=2) + "\n")
    print("已转出：%s（%d 段，来源 %s）" % (dst, len(segs), src))
    return 0


def main():
    ap = argparse.ArgumentParser(description="证据契约：规范化 + 体检（不取内容）")
    sub = ap.add_subparsers(dest="cmd", required=True)

    i = sub.add_parser("init", help="开一份空 evidence.json")
    i.add_argument("--out", default="evidence.json")
    i.add_argument("--title", default="")
    i.add_argument("--url", default="")
    i.add_argument("--id", default="")
    i.add_argument("--duration", default="")
    i.add_argument("--platform", default="")
    i.set_defaults(fn=cmd_init)

    c = sub.add_parser("check", help="体检：够不够写报告、缺哪样")
    c.add_argument("path")
    c.set_defaults(fn=cmd_check)

    t = sub.add_parser("to-transcript", help="evidence.json -> transcript.txt（喂给 prepare.py）")
    t.add_argument("path")
    t.add_argument("--out", default="transcript.txt")
    t.set_defaults(fn=cmd_to_transcript)

    f = sub.add_parser("from-transcript", help="transcript.txt -> evidence.json（老缓存升级）")
    f.add_argument("path")
    f.add_argument("--out", default="evidence.json")
    f.set_defaults(fn=cmd_from_transcript)

    a = ap.parse_args()
    sys.exit(a.fn(a))


if __name__ == "__main__":
    main()
