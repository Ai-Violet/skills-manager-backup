#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""一条命令跑完出稿流水线：scaffold → check → coverage → library（书架 + 索引 + 总台）。

用法：
    python scripts/run.py spec.json --out "<库>/01-编程基础/某某-速读报告.html" \
        --md "<库>/01-编程基础/某某.md" --vault "<库>" --transcript 字幕.txt

    python scripts/run.py spec.json --out 报告.html              # 只出稿 + 质检
    python scripts/run.py spec.json --out 报告.html --transcript 字幕.txt   # 再顺带跑覆盖度
    python scripts/run.py --vault "<库>"                          # 只刷书架与总台
    python scripts/run.py --find DNS --vault "<库>"               # 我是不是看过讲 DNS 的视频？

为什么是一个脚本：原来几步要起几个解释器、几次把输出读回来。
现在几个阶段在同一个进程里跑，中间结果走返回值，只在最后回几行结论。
"""

import argparse
import importlib
import json
import os
import sys
import time

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)

scaffold = importlib.import_module("scaffold")
checker = importlib.import_module("check")
library = importlib.import_module("library")


def main():
    ap = argparse.ArgumentParser(description="出稿流水线：scaffold → check → coverage → library")
    ap.add_argument("spec", nargs="?", help="spec.json；只刷书架或只查找时省略")
    ap.add_argument("--out", help="报告 HTML 路径")
    ap.add_argument("--md", help="笔记 .md 路径")
    ap.add_argument("--vault", help="知识库根目录，给了就在最后刷书架 / 索引 / 总台")
    ap.add_argument("--transcript", "--coverage", dest="transcript",
                    help="同时跑覆盖度：给字幕 txt，出稿 + 质检 + 覆盖度一次跑完")
    ap.add_argument("--min", type=float, default=0.75, help="专名覆盖下限，默认 0.75（配合 --transcript）")
    ap.add_argument("--find", help="在库里按关键词找书，不出稿")
    ap.add_argument("--no-check", action="store_true", help="跳过质检（不推荐）")
    ap.add_argument("--strict", action="store_true", help="把质检的提示也当失败")
    ap.add_argument("--today", help="书架更新日期，默认今天")
    ap.add_argument("--time", action="store_true", help="打印各阶段耗时")
    ap.add_argument("--quiet", action="store_true", help="不打印 spec 的逐条提示")
    a = ap.parse_args()
    t0 = time.perf_counter()
    marks = []

    def mark(name):
        marks.append((name, time.perf_counter() - t0))

    if a.find:
        if not a.vault:
            sys.exit("--find 需要同时给 --vault")
        items = library.load(a.vault)
        hits = library.search(items, a.find)
        if not hits:
            print("库里还没有讲「%s」的视频。" % a.find)
        else:
            print("「%s」命中 %d 本：" % (a.find, len(hits)))
            for h in hits:
                b = h["book"]
                print("  · %s（%s · %s）— %s" % (b["title"], b["category"], b["collected"] or "无日期",
                                                "；".join(h["where"])))
                if b["report"]:
                    print("    报告：%s" % b["report"])
        return 0

    fails = warns = 0
    cov_fail = []
    cov_unknown = []
    gate_fail = []
    if a.spec:
        if not a.out:
            sys.exit("缺 --out")
        res = scaffold.build(a.spec, a.out, a.md, quiet=a.quiet)
        size = "（%.1f KB）" % res["kb"] if res["kb"] else ""
        print("出稿：%s%s%s" % (res["html"], size, " + 笔记" if res["md"] else ""))
        mark("出稿")

        if not a.no_check:
            items, meta = checker.run(res["html"])
            fails = sum(1 for r in items if r["level"] == "fail")
            warns = sum(1 for r in items if r["level"] == "warn")
            passed = len(items) - fails - warns
            print("质检：%d 项通过 · %d 提示 · %d 硬性问题%s"
                  % (passed, warns, fails, "（%s 字 / %s 屏）" % (meta["chars"], meta["screens"])))
            if fails:
                for r in items:
                    if r["level"] == "fail":
                        print("      ✗ %s %s" % (r["name"], r["detail"]))
                print("✗ 质检没过：按上面的位置改 spec，再跑一次这条命令。")
                return 1
            if a.strict and warns:
                print("✗ --strict：提示也算失败。")
                return 1
            mark("质检")

        if a.transcript:
            if not os.path.exists(a.transcript):
                print("覆盖：找不到字幕 %s" % a.transcript)
                return 1
            coverage = importlib.import_module("coverage")
            cov = coverage.run(a.transcript, a.spec)
            t_ok, t_all, t_miss, r_t = cov["terms"]
            n_ok, n_all, n_miss, r_n = cov["numbers"]
            qs = cov.get("quotes") or []
            q_ok = sum(1 for row in qs if row[0] != "miss")
            # R6：None = 无法检测（分母为空），不是 100%
            if r_t is None:
                cov_unknown.append("专名覆盖无法检测")
            elif r_t < a.min:
                cov_fail.append("专名覆盖 %.0f%% < %.0f%%" % (r_t * 100, a.min * 100))
            if n_all and r_n is not None and r_n < 0.6:
                cov_fail.append("数字覆盖 %.0f%% < 60%%" % (r_n * 100))
            elif n_all and r_n is None:
                cov_unknown.append("数字覆盖无法检测")

            def _p(v):
                return "无法检测" if v is None else "%.0f%%" % (v * 100)
            print("覆盖：%s 专名 %s（%d/%d）· 数字 %s（%d/%d）· 原话 %d/%d 对上"
                  % ("✓" if not cov_fail else "✗", _p(r_t), t_ok, t_all,
                     _p(r_n), n_ok, n_all, q_ok, len(qs)))
            if t_miss:
                print("      漏了专名：%s" % "、".join(t_miss[:12]))
            if n_miss:
                print("      漏了数字：%s" % "、".join(n_miss[:12]))
            cl = cov.get("claims")
            if cl and cl["low"]:
                print("      回指偏低 %d 条（单跑 coverage.py 看是哪几句，回字幕找原句或标「整理者补充」）" % cl["low"])
            if cov_fail:
                print("✗ 覆盖度没过：%s —— 补内容或删掉原片没有的，再跑一次。" % "；".join(cov_fail))
            mark("覆盖")

            # 闸门：查「多」——报告写了、原片没有。与覆盖度（查「漏」）互补。
            gate = importlib.import_module("gate")
            try:
                g = gate.analyse(json.load(open(a.spec, encoding="utf-8")),
                                 a.transcript, 0.40, gate.SUPP_MAX)
            except Exception as e:
                print("闸门：运行失败 %s（这不等于通过）" % e)
                gate_fail.append("闸门运行失败：%s" % e)
            else:
                hard = g.get("hard") or []
                print("闸门：%s %d 条硬性问题（查「报告有、原片没有」）"
                      % ("✓" if not hard else "✗", len(hard)))
                for code, msg, where, text in hard[:12]:
                    print("      ✗ %s %s  %s  %s" % (code, msg, where, str(text)[:40]))
                if hard:
                    gate_fail.append("%d 条硬性问题" % len(hard))
                if g.get("supp_ratio") is not None and g["supp_ratio"] > gate.SUPP_MAX:
                    print("      · 整理者补充占比 %.0f%% > %.0f%%"
                          % (g["supp_ratio"] * 100, gate.SUPP_MAX * 100))
            mark("闸门")

    if cov_unknown:
        print("? 无法检测：%s —— 这不等于「没问题」，只等于「这次没测到」。" % "；".join(cov_unknown))

    if a.vault and not cov_fail and not gate_fail:
        res = library.build(a.vault, a.today)
        print("书架：%d 本 → %s" % (res["count"], os.path.basename(res["shelf"])))
        print("总台：%s" % ("已重排" if res["dashboard"] else "跳过（没找到 vr 标记块）"))
        mark("落库")

    if not a.spec and not a.vault:
        ap.print_help()
        return 0

    if a.time:
        print("耗时：%s · 总 %.2fs" % (" / ".join("%s %.2fs" % m for m in marks),
                                     time.perf_counter() - t0))
    return 1 if (cov_fail or gate_fail) else 0


if __name__ == "__main__":
    sys.exit(main())