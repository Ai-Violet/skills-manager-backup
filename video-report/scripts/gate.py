#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""gate.py — 防跑题 / 防加戏闸门（原型 v2，只用标准库）。

coverage.py 查「漏」：原片讲了、报告没提。
gate.py     查「多」：报告写了、原片没有。

退出码 0 = 无硬性问题；1 = 有硬性问题。
"""

import argparse
import io
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)

import coverage as cov
import prepare

SRC_OK = ("sub", "frame", "asr", "note")   # 证据等级：字幕原文 > 画面文字 > ASR > 整理者补充
SUPP_MAX = 0.35                                 # 整理者补充占正文汉字的上限

# 这些字段天然不是原片内容：照录原题、编号、日期、时长、链接。不扫。
META_EXEMPT = ("栏目编号", "栏目", "贴纸", "主词", "强调词", "全标题", "时长", "作者",
               "作者主页", "编号", "视频链接", "日期", "分类", "报告文件名", "原标题",
               "关键词", "tags", "体量")


def parse_seconds(s):
    s = str(s or "").strip().replace("：", ":")
    m = re.search(r"\d+(?::\d+)*", s)
    if not m:
        return 0
    sec = 0
    for part in m.group().split(":"):
        sec = sec * 60 + int(part)
    return sec


def tc_valid(s):
    s = str(s or "").strip()
    if re.fullmatch(r"\d{1,2}:\d{2}:\d{2}", s):
        a, b = s.split(":")[1], s.split(":")[2]
        return int(b) < 60 and int(a) < 60
    if re.fullmatch(r"\d{1,2}:\d{2}", s):
        return int(s.split(":")[1]) < 60
    return bool(re.fullmatch(r"\d{1,5}", s))


def strip_tags(s):
    return re.sub(r"<[^>]+>", " ", s or "")


def han(s):
    return len(re.findall(r"[\u4e00-\u9fa5]", strip_tags(s)))


# ---------------- 判据单元 ----------------

def _src(obj, inherited):
    """就近继承：只从上一层容器继承（section），不从 spec 顶层继承。"""
    if isinstance(obj, dict) and obj.get("src") is not None:
        return obj["src"]
    return inherited


def units(spec):
    """(path, kind, text, src, t)

    kind: claim     判断句，必须有 src
          quote     原话，必须逐字来自字幕
          frame     画面转写，src 只能是 frame / sub / asr
          code      代码 / 编号样例，src 只能是 frame / sub（照画面抄）
          gloss     术语解释，必须有 src
          prov      页脚出处声明，豁免 src，但参与「整理者补充」披露统计
    """
    m = spec.get("meta") or {}
    for k in ("副题", "简介"):
        if k in META_EXEMPT:      # 守卫：照录原题的字段永远不进判据
            continue
        if m.get(k):
            yield ("meta." + k, "claim", m[k], m.get("src_" + k), None)

    th = spec.get("thesis") or {}
    if th.get("text"):
        yield ("thesis.text", "claim", th["text"], th.get("src"), None)
    for i, f in enumerate(th.get("foot") or []):
        yield ("thesis.foot[%d]" % i, "claim", "%s %s" % (f.get("k", ""), f.get("v", "")), _src(f, None), None)

    for si, s in enumerate(spec.get("sections") or []):
        sid = s.get("id") or ("s%d" % (si + 1))
        ssrc = s.get("src")          # 章节级来源：整章来自字幕时可以只在章上标一次
        if s.get("lead"):
            yield ("%s.lead" % sid, "claim", s["lead"], _src(s, ssrc) if s.get("src_lead") is None else s.get("src_lead"), None)
        for ci, c in enumerate(s.get("cards") or []):
            nm = c.get("code") or c.get("name") or str(ci)
            cs = _src(c, ssrc)
            for k in ("ess", "note"):
                if c.get(k):
                    yield ("%s.cards[%s].%s" % (sid, nm, k), "claim", c[k], cs, None)
            for sj, sm in enumerate(c.get("samples") or []):
                if len(sm) > 1 and str(sm[0]).strip():
                    yield ("%s.cards[%s].samples[%d][0]" % (sid, nm, sj), "code", str(sm[0]), cs, None)
                if len(sm) > 2 and sm[2]:
                    yield ("%s.cards[%s].samples[%d]" % (sid, nm, sj), "claim", str(sm[2]), cs, None)
        for qi, q in enumerate(s.get("quotes") or []):
            t = q.get("t")
            qs = _src(q, "sub")
            if q.get("text"):
                yield ("%s.quotes[%d].text" % (sid, qi), "quote", q["text"], qs, t)
            if q.get("note"):
                yield ("%s.quotes[%d].note" % (sid, qi), "claim", q["note"], q.get("src_note"), None)
        for fi, f in enumerate(s.get("figures") or []):
            t = f.get("t")
            fs = _src(f, "frame")
            if f.get("what"):
                yield ("%s.figures[%d].what" % (sid, fi), "frame", f["what"], fs, t)
            for k in ("read", "note"):
                if f.get(k):
                    yield ("%s.figures[%d].%s" % (sid, fi, k), "claim", f[k], f.get("src_" + k), None)
        for i, ch in enumerate(s.get("chapters") or []):
            if ch.get("p"):
                yield ("%s.chapters[%d].p" % (sid, i), "claim", ch["p"], _src(ch, ssrc), ch.get("t"))
        for i, st in enumerate(s.get("steps") or []):
            if st.get("p"):
                yield ("%s.steps[%d].p" % (sid, i), "claim", st["p"], _src(st, ssrc), st.get("t"))
        for i, tp in enumerate(s.get("traps") or []):
            if tp.get("p"):
                yield ("%s.traps[%d].p" % (sid, i), "claim", tp["p"], _src(tp, ssrc), tp.get("t"))
        for i, d in enumerate(s.get("depths") or []):
            if d.get("p"):
                yield ("%s.depths[%d].p" % (sid, i), "claim", d["p"], _src(d, ssrc), None)
        for i, g in enumerate(s.get("gloss") or []):
            if len(g) > 1:
                yield ("%s.gloss[%d]" % (sid, i), "gloss", str(g[1]), _src(s, ssrc), None)
        mx = s.get("matrix")
        if mx:
            for ri, row in enumerate(mx.get("rows") or []):
                for ci2, cell in enumerate(row):
                    if ci2 and str(cell).strip():
                        yield ("%s.matrix[%d][%d]" % (sid, ri, ci2), "claim", str(cell), _src(mx, ssrc), None)
        ax = s.get("axis")
        if ax:
            if ax.get("foot"):
                yield ("%s.axis.foot" % sid, "claim", ax["foot"], _src(ax, ssrc), None)
            for ci3, cell in enumerate(ax.get("cells") or []):
                if len(cell) > 1:
                    yield ("%s.axis.cells[%d]" % (sid, ci3), "claim", str(cell[1]), _src(ax, ssrc), None)

    ft = spec.get("footer") or {}
    if ft.get("note"):
        yield ("footer.note", "prov", ft["note"], ft.get("src"), None)


SUMMARY_PAT = re.compile(r"^(meta\.副题|meta\.简介|thesis\.text|thesis\.foot|.*\.lead|.*\.chapters\[\d+\]\.p|.*\.figures\[\d+\]\.read)$")


def is_summary(upath):
    """摘要 / 归纳类字段：允许改写，回指低只提示。

    其余字段（坑 / 步骤 / 深入层 / 卡片 / 速查表 / 术语）是「具体事实」，
    声明来自字幕就必须真能在字幕里找到落点。
    """
    return bool(SUMMARY_PAT.match(upath))


def _own_src(spec, upath):
    """upath 对应的对象自己有没有写 src（区分「自标」和「继承」）。"""
    # meta.副题 / meta.简介：字段级 src 写作 src_副题 / src_简介
    if upath.startswith("meta."):
        k = upath.split(".", 1)[1]
        return (spec.get("meta") or {}).get("src_" + k)
    if upath == "thesis.text":
        return (spec.get("thesis") or {}).get("src")
    if upath.startswith("thesis.foot"):
        i = int(re.search(r"\[(\d+)\]", upath).group(1))
        return ((spec.get("thesis") or {}).get("foot") or [{}])[i].get("src")
    if upath == "footer.note":
        return (spec.get("footer") or {}).get("src")
    sec_id, _, rest = upath.partition(".")
    for s in spec.get("sections") or []:
        if (s.get("id") or "") == sec_id:
            if not rest:
                return s.get("src")
            head = rest.split(".")[0]
            if head == "lead":
                return s.get("src_lead")
            key, _, tail = head.partition("[")
            name = key
            for coll in ("cards", "quotes", "figures", "chapters", "steps", "traps",
                         "depths", "gloss", "matrix", "axis"):
                if name != coll:
                    continue
                items = s.get(coll)
                if isinstance(items, dict):
                    return items.get("src")
                idx = tail.split("]")[0]
                try:
                    it = items[int(idx)]
                except (ValueError, IndexError, TypeError):
                    return None
                if isinstance(it, dict):
                    parts = rest.split(".")
                    if len(parts) >= 3:
                        field = "src_" + parts[-1]
                        if it.get(field) is not None:
                            return it.get(field)
                    return it.get("src")
                return None
    return None


# ---------------- 「多」的检测 ----------------

def _grams(text):
    return [g for g in prepare.bigrams(strip_tags(text)) if not (set(g) & prepare.STOPCHAR)]


PROPER_RE = re.compile(r"[A-Za-z][A-Za-z0-9]*(?:[./][A-Za-z0-9]+)*")


def proper_nouns(text):
    """比 coverage.latin_terms 更宽的专名抽取。

    latin_terms 会丢掉「出现 1 次且首字母小写」的词（如 gRPC），
    也会把 HTTP/2 截成 HTTP —— 恰好漏掉最像编造的那类专名。
    """
    out = []
    for t in PROPER_RE.findall(strip_tags(text)):
        t = t.strip("._-")
        if len(t) < 2 or t.isdigit() or t.lower() in prepare.TECH_STOP:
            continue
        if not (any(c.isupper() for c in t) or "/" in t or "." in t or any(c.isdigit() for c in t)):
            continue
        out.append(t)
    return out


def novel_latin(text, corpus_low, corpus_terms):
    """这一处出现、但原片（字幕 + 画面文字）里找不到的拉丁专名。
    切词与停用词直接复用 coverage.latin_terms，方向反过来做差集。"""
    out = []
    for t in proper_nouns(text):
        low = t.lower()
        if low in corpus_terms or low in corpus_low:
            continue
        if low in corpus_terms or low in corpus_low:
            continue
        out.append(t)
    return out


BARE_NUM_RE = re.compile(r"(?<![\d.])\d+(?:\.\d+)?")
# 结构性的小数字（几章 / 几条 / 几屏）不是内容事实，不查
STRUCT_SMALL = {str(i) for i in range(0, 10)}


def novel_bare(text, corpus):
    """裸整数（「12 个节点」「40 秒」「3 个方案」）。

    prepare.py:31-33 只抽年份 / 版本号 / 百分比，「12 个节点」这类既不在分母、
    也不参与任何判据 —— auditor 的 R2 指的就是这个洞。
    小整数（0–9）多半是「几章 / 几条」这类结构性计数，跳过，避免误报。
    """
    # 必须按「完整数字 token」比对，不能用子串：
    # 原片有 401 时，子串判断会让编造的 40 侥幸过关。
    known = set(BARE_NUM_RE.findall(corpus))
    classes = class_codes(corpus)
    out = []
    for v in sorted(set(BARE_NUM_RE.findall(strip_tags(text)))):
        if v in STRUCT_SMALL:
            continue
        if v in known:
            continue
        if len(v) == 3 and v[0] in classes:
            continue              # 4xx 覆盖 400 / 404 / 429
        out.append(("数字", v))
    return out


CLASS_RE = re.compile(r"\b([1-5])xx\b", re.I)


def class_codes(corpus):
    """原片写「4xx」时，等于声明了「4 开头的三位码」这一整类。

    字幕念「4xx」、报告写「400 / 404 / 429」是同一个东西的两种写法，
    不能判成「编造的数字」。
    """
    return {m.group(1) for m in CLASS_RE.finditer(corpus)}


def novel_nums(text, corpus):
    """这一处出现、但原片（字幕 + 画面文字）里一个字符都找不到的数字。
    这是「编数字」的唯一判据：不查覆盖率，只查「有没有出处」。"""
    known = set(prepare.YEAR_RE.findall(corpus)) | set(prepare.VER_RE.findall(corpus))
    known |= set(prepare.PCT_RE.findall(corpus))
    classes = class_codes(corpus)
    out = []
    for pat, kind in ((prepare.YEAR_RE, "年份"), (prepare.VER_RE, "版本号"), (prepare.PCT_RE, "百分比")):
        for v in sorted(set(pat.findall(text))):
            if v in known or v in corpus:
                continue
            if kind != "年份" and len(v) == 3 and v[0] in classes:
                continue          # 4xx 覆盖 400 / 404 / 429
            out.append((kind, v))
    return out


ZH_TERM_RE = re.compile(r"[\u4e00-\u9fa5]{2,4}")


def zh_terms(text, min_freq=2):
    """中文「术语」：字幕里反复出现的 2–4 字片段。

    coverage.py 的 latin_terms 只收拉丁字母开头的词（coverage.py:39-49），
    纯中文视频里 terms 恒为空，ratio() 的空分母又返回 1.0（coverage.py:219-220），
    于是专名覆盖率永远 100%，中文跑题永不触发退出码 1。
    这里改用「高频中文片段」当术语，空分母的情况变成显式的 unknown，不再当通过。
    """
    from collections import Counter
    c = Counter()
    for block in re.findall(r"[\u4e00-\u9fa5]+", text or ""):
        for n in (2, 3, 4):
            for i in range(len(block) - n + 1):
                w = block[i:i + n]
                if set(w) & prepare.STOPCHAR:
                    continue
                c[w] += 1
    return {w for w, k in c.items() if k >= min_freq}


def novel_zh(text, corpus_zh, min_freq=2):
    """报告里反复出现、但原片一次都没说过的中文概念。这是「中文加戏」的正面判据。"""
    from collections import Counter
    c = Counter()
    for block in re.findall(r"[\u4e00-\u9fa5]+", strip_tags(text)):
        for n in (3, 4):
            for i in range(len(block) - n + 1):
                w = block[i:i + n]
                if set(w) & prepare.STOPCHAR:
                    continue
                c[w] += 1
    out = []
    for w, k in c.items():
        if k < min_freq:
            continue
        if w in corpus_zh or any(w in s for s in corpus_zh):
            continue
        # 子串命中任一原片片段就算有落点，避免「的请求」这类碎片误报
        if any(w[i:i + 2] in corpus_zh for i in range(len(w) - 1)):
            continue
        out.append((w, k))
    return sorted(out, key=lambda x: -x[1])


def anchor_ratio(text, said_grams):
    """断言回指：这句的用词有多少能在字幕里找到落点（中文两字词重合度）。"""
    gs = _grams(text)
    if len(gs) < 4:
        return None
    return sum(1 for g in gs if g in said_grams) / float(len(gs))


# ---------------- 主判据 ----------------

def analyse(spec, transcript, floor=0.40, supp_max=SUPP_MAX):
    d = prepare.build(transcript)
    said = "".join(s["clean"] for s in d["segments"])
    said_grams = set(_grams(said))
    said_chars = len(re.sub(r"\s", "", said))
    dur = parse_seconds((spec.get("meta") or {}).get("时长", ""))
    all_units = list(units(spec))

    # 「原片知道什么」= 字幕 + 报告里标了 src=frame 的画面转写。
    # 画面文字是原片证据（不是模型编的），所以它必须能反过来证明专名/数字有出处，
    # 否则纯录屏、代码演示这类没口播的片子会被整片判成「编」。
    frame_text = "".join(u[2] for u in all_units if u[1] == "frame" and u[3] in ("frame", None))
    # 画面证据还有第二处来源：figures[] 本身（what/read 是对画面的转写）。
    # 卡片样例、速查表里引用的数字，往往就是从这些画面里抄下来的 ——
    # 不算进来会让「照画面抄」被误判成「编」。只收 kind/what/read/note，不收 sketch 的自由发挥。
    fig_text = []
    for sec in (spec.get("sections") or []):
        for f in (sec.get("figures") or []):
            for k in ("kind", "what", "read", "note"):
                v = f.get(k)
                if v:
                    fig_text.append(strip_tags(str(v)))
    frame_text += " " + " ".join(fig_text)
    # 标题 / 主词也是原片材料：简介里写「HTTP」不算加戏。
    mt = spec.get("meta") or {}
    title_text = " ".join(str(mt.get(k) or "") for k in ("全标题", "原标题", "主词", "强调词"))
    corpus = said + " " + strip_tags(frame_text) + " " + strip_tags(title_text)
    corpus_low = corpus.lower()
    corpus_terms = {t.lower() for t in cov.latin_terms(corpus)}
    corpus_zh = zh_terms(corpus)

    # ---- ASR 专名二次确认 ----
    # 实测：本地 SenseVoice 把「DeepSeek Harness」转成「deepea harness」。
    # 所以 src=asr 的文本里出现的拉丁专名，必须在画面文字或标题/简介里
    # 出现过一次，否则不许当原话引用（ASR 听歪的词不能进 quotes）。
    visual_corpus = strip_tags(frame_text) + " " + strip_tags(
        (spec.get("meta") or {}).get("全标题", "") + " " + (spec.get("meta") or {}).get("原标题", ""))
    visual_terms = {t.lower() for t in cov.latin_terms(visual_corpus)}

    # ---- 覆盖完整性 ----
    # 实测：内嵌 srt 第 2 条覆盖 00:05–00:11，但 storyboard 的 cell3/cell4 输出空串。
    # 所以「证据等级」不能只按来源类型分，还要按覆盖完整性分。
    dur_all = parse_seconds((spec.get("meta") or {}).get("时长", "")) or 1
    covered = sum(parse_seconds(c.get("t")) for s in (spec.get("sections") or [])
                  for c in (s.get("chapters") or []))
    has_chapters = covered > 0
    explicit_cov = (spec.get("meta") or {}).get("文本覆盖")
    if explicit_cov is not None:
        gap_ratio = float(explicit_cov)
    elif has_chapters:
        gap_ratio = min(1.0, covered / float(dur_all))
    else:
        gap_ratio = None          # 没有章节轴也没给覆盖度：估不出来，不猜
    text_incomplete = gap_ratio is not None and gap_ratio < 0.60

    # 没有字幕就没有「落点」可比：回指类判据必须整体失效，
    # 否则纯录屏 / 无字幕的片子会被整片误判成「每句都编」。
    anchor_ok = said_chars >= 40

    hard, soft = [], []
    sup_han = all_han = 0
    disclosed = []

    for upath, kind, text, src, t in all_units:
        body = strip_tags(text).strip()
        if kind != "prov":           # 页脚披露声明本身不是正文
            all_han += han(text)
        if _own_src(spec, upath) == "note":
            disclosed.append(upath)

        # ---- 来源：定义性字段自动定级，其余按回指推断 ----
        # 旧 spec 没有 src 字段（references/spec.md 里根本没有它）。
        # 把「没写 src」当硬失败，等于让所有存量报告无法交付 —— 那是格式迁移问题，不是检测。
        # 所以 src 是可选的「覆盖声明」：写了就必须接受校验，没写就由证据推断。
        explicit = src is not None
        declared_note = explicit and src == "note"   # 亲手标的才算披露，推断出来的不算
        if not explicit:
            if kind == "quote":
                src = "sub"            # 原话按定义就是字幕
            elif kind == "frame":
                src = "frame"          # 画面转写按定义来自画面
            elif kind == "code":
                src = "frame"          # 代码 / 编号样例照画面抄
            elif kind in ("claim", "gloss"):
                rr = anchor_ratio(text, said_grams)
                src = "note" if (rr is not None and rr < 0.40) else "sub"
        elif src not in SRC_OK:
            hard.append(("E1", "来源值非法", upath, "src=%r，只认 %s" % (src, "/".join(SRC_OK))))
        elif kind == "frame" and src == "note":
            hard.append(("E1", "画面转写标成整理者补充", upath, body[:48]))
        elif kind == "code" and src not in ("frame", "sub"):
            hard.append(("E1", "代码样例来源只能是画面或字幕", upath, "src=%s" % src))

        if src == "note":
            sup_han += han(text)

        # ---- 硬门禁 2：编时间码 ----
        if t is not None and str(t).strip() != "":
            ts = str(t).strip()
            if not tc_valid(ts):
                hard.append(("E2", "时间码格式", upath, "%s（要 03:12 / 1:03:20 / 192）" % ts))
            elif dur and parse_seconds(ts) > dur:
                hard.append(("E2", "时间码越界", upath, "%s > 原片 %d 秒" % (ts, dur)))

        # ---- 硬门禁 3：编数字 ----
        # kind=code 是代码 / 编号样例（100、401、yy），它们是标识符不是叙述性数字，
        # 且按 spec 规定只能来自画面（src=frame），不参与数字判据。
        if kind != "code":
            for kindname, v in novel_nums(text, corpus) + novel_bare(text, corpus):
                hard.append(("E3", "编数字·" + kindname, upath, v))

        # ---- 硬门禁 4：编原话 ----
        if kind == "quote":
            dist = cov._quote_dist(cov._flat(text), cov._flat(said), 2)
            if dist > 2:
                hard.append(("E4", "原话对不上", upath, "距离 %d：「%s」" % (dist, body[:34])))

        # ---- 硬门禁 7：ASR 专名没经画面/标题二次确认 ----
        if src == "asr" and kind in ("claim", "gloss", "frame"):
            for w in cov.latin_terms(strip_tags(text)):
                if w.lower() in visual_terms or w.lower() in visual_corpus.lower():
                    continue
                hard.append(("E7", "ASR 专名未经二次确认", upath,
                             "%s（画面与标题里都没有；ASR 可能听歪）" % w))

        # ---- 报告有、原片无的专名 ----
        if kind in ("claim", "frame", "gloss", "code"):
            fresh = novel_latin(text, corpus_low, corpus_terms)
            if fresh:
                rr = anchor_ratio(text, said_grams) if anchor_ok else None
                # 双重证据：这段既找不到字幕落点，又带来了原片没有的专名。
                # 单纯的改写不会凭空引入专名，所以这两条同时成立就是编造。
                if rr is not None and rr < 0.15 and not declared_note:
                    hard.append(("E10", "编造：低回指 %.0f%% + 原片未提及的专名" % (rr * 100),
                                 upath, "、".join(fresh)[:40]))
                else:
                    for w in fresh:
                        soft.append(("W1", "原片没有的专名", upath, w))

        # ---- 硬门禁 8：标了字幕来源、字幕却不支持 ----
        # 这条堵的是「全部标 src=sub 就免疫」：既然声明来自字幕，就必须真能在字幕里找到落点。
        # src=note 不在此列——它已经诚实披露成「整理者补充」。
        # 亲手标 src=note 的免检（它已诚实披露，且必须过 E5 的页脚披露）；
        # 其余一律要过 —— 包括「没标 src、被推断成 note」的。
        # 回指是启发式，不能当硬门禁 —— 拿它当硬门禁会在官方示例上误杀 14 条。
        # 只有当作者「亲手声明」src=sub/asr、字幕却完全不支持时，才算虚假声明（硬）。
        # 没写 src 的（存量 spec）一律走 W 级提示。
        if anchor_ok and kind in ("claim", "gloss") and not declared_note:
            r8 = anchor_ratio(text, said_grams)
            if r8 is not None:
                if explicit and src in ("sub", "asr") and r8 < 0.15 and not is_summary(upath):
                    hard.append(("E8", "声明来自字幕，字幕却不支持（回指 %.0f%%）" % (r8 * 100), upath, body[:44]))
                elif r8 < 0.25 and not is_summary(upath):
                    soft.append(("W2", "回指偏低 %.0f%%（未声明来源，按推断处理）" % (r8 * 100), upath, body[:44]))

        # ---- 硬门禁 6：借道章节来源 ----
        # 章节级 src 是为了少标几次，但它会让加戏的条目白拿章节的可信度。
        # 只对「继承来的」src 生效，条目自己标的不受这条约束。
        inherited = src in ("sub", "asr", "frame") and _own_src(spec, upath) is None
        if anchor_ok and inherited and kind in ("claim", "gloss"):
            r6 = anchor_ratio(text, said_grams)
            if r6 is not None and r6 < 0.25:
                soft.append(("W7", "借道章节来源（回指 %.0f%%）" % (r6 * 100), upath, body[:44]))

        # ---- 提示 6：中文加戏（原片没讲过的中文概念）----
        if kind in ("claim", "gloss", "frame"):
            for w, k in novel_zh(text, corpus_zh):
                soft.append(("W6", "原片没讲过的中文概念（出现 %d 次）" % k, upath, w))

        # ---- 提示 2：回指偏低（已标来源但落点不足）----
        if anchor_ok and kind in ("claim", "gloss") and src is not None:
            r = anchor_ratio(text, said_grams)
            if r is not None and 0.25 <= r < floor:
                soft.append(("W2", "回指偏低 %.0f%%" % (r * 100), upath, body[:44]))

    if text_incomplete:
        soft.append(("W5", "文本覆盖不完整（%.0f%%）" % (gap_ratio * 100), "meta",
                     "该段证据降级为「不完整」：补抽帧 / 重取字幕，或把结论写弱"))
    elif gap_ratio is None:
        soft.append(("W5", "文本覆盖未知", "meta",
                     "没有章节轴也没给 meta.文本覆盖：本次无法判断覆盖完整性，不当作通过"))

    # ---- 硬门禁 9：整篇跑题 ----
    # 单个陌生专名可能只是画面文字没登记（走 W1 提示）；
    # 但报告里「过半的专名原片都没提过」，说明这篇写的不是这个视频。
    report_terms = {t for _, _, text, _, _ in all_units for t in cov.latin_terms(strip_tags(text))}
    novel_all = {t for t in report_terms if t.lower() not in corpus_terms and t.lower() not in corpus_low}
    if len(novel_all) >= 3 and len(novel_all) >= 0.5 * len(report_terms):
        hard.append(("E9", "整篇跑题：%d/%d 个专名原片未提及" % (len(novel_all), len(report_terms)),
                     "thesis", "、".join(sorted(novel_all))[:80]))

    share = (sup_han / float(all_han)) if all_han else 0.0
    if share > supp_max:
        soft.append(("W3", "整理者补充占比 %.0f%% > %.0f%%" % (share * 100, supp_max * 100),
                     "footer", "%d/%d 汉字" % (sup_han, all_han)))

    # 披露一致性：有补充却没说，或说了却没有补充
    foot = strip_tags((spec.get("footer") or {}).get("note", ""))
    said_disclose = ("整理者补充" in foot) or ("非原片" in foot)
    if disclosed and not said_disclose:
        hard.append(("E5", "有补充但页脚没披露", "footer.note", "正文有 %d 处 src=note" % len(disclosed)))
    if said_disclose and not disclosed:
        soft.append(("W4", "页脚说有补充但正文没有", "footer.note", foot[:40]))

    # 漏：只列清单，不当判据
    low = json.dumps(spec, ensure_ascii=False).lower()
    junk = {"speaker", "s1", "s2", "s3"}
    latin_said = [t for t in cov.latin_terms(said) if t.lower() not in junk]
    missing_latin = [t for t in latin_said if t.lower() not in low]
    # 纯中文视频里 latin_terms 恒为空 → coverage.py 的 ratio() 空分母返回 1.0，
    # 专名覆盖率恒 100%。这里把「分母为 0」显式标成 unknown，绝不当作通过。
    missing_zh = [w for w in sorted(zh_terms(said)) if w not in low][:24]
    coverage_unknown = not latin_said
    missing = missing_latin + missing_zh

    return {"hard": hard, "soft": soft, "units": len(all_units), "anchor_ok": anchor_ok,
            "text_coverage": None if gap_ratio is None else round(gap_ratio, 2), "text_incomplete": text_incomplete,
            "supp": (sup_han, all_han, round(share, 2)),
            "disclosed": disclosed, "missing": missing,
            "missing_latin": missing_latin, "missing_zh": missing_zh,
            "coverage_unknown": coverage_unknown}


def main():
    ap = argparse.ArgumentParser(description="防跑题 / 防加戏闸门")
    ap.add_argument("spec")
    ap.add_argument("--transcript", required=True)
    ap.add_argument("--min-anchor", type=float, default=0.40)
    ap.add_argument("--max-supp", type=float, default=SUPP_MAX)
    ap.add_argument("--json", action="store_true")
    a = ap.parse_args()
    spec = json.load(io.open(a.spec, encoding="utf-8"))
    r = analyse(spec, a.transcript, a.min_anchor, a.max_supp)
    if a.json:
        print(json.dumps(r, ensure_ascii=False, indent=2))
    else:
        print("判据 %d 处%s" % (r["units"], "" if r["anchor_ok"] else "（无字幕，回指类判据本次不查）"))
        for code, tag, upath, detail in r["hard"]:
            print("✗ %s %s  %s  %s" % (code, tag, upath, detail))
        for code, tag, upath, detail in r["soft"]:
            print("· %s %s  %s  %s" % (code, tag, upath, detail))
        s, t2, share = r["supp"]
        print("整理者补充：%d/%d 汉字（%.0f%%）" % (s, t2, share * 100))
        if r["coverage_unknown"]:
            print("（漏）原片没有拉丁专名 → 拉丁覆盖率不可用（不是 100%%，是未知）；改看中文概念：%s"
                  % ("、".join(r["missing_zh"][:12]) or "无"))
        elif r["missing"]:
            print("（漏，只列清单）原片讲到、报告没提：%s" % "、".join(r["missing"][:12]))
        print("")
        print("结论：%s" % ("可交付" if not r["hard"] else "有 %d 条硬性问题" % len(r["hard"])))
    return 1 if r["hard"] else 0


if __name__ == "__main__":
    sys.exit(main())
