// 会演的角色。身体、头顶、眼睛、颜色自己组合，画好的物件也能长出脸和手脚，自己画的 SVG 标上几个 class 一样能演。
//   OilKit.actor({id:"kid", body:"人", hair:"丸子头", color:"#e2574c", x, y, w, into:"#world"})   返回一个 <svg>
//   F.look F.blink F.surprise F.feel F.sleepy F.sleep F.reach F.walk 写法和别的动作一样，at 是到位的那一秒
// 自己画的：眼睛 class="eye"，里面的眼珠 "pupil"，嘴 "mouth"，手臂 "arm-l" "arm-r"（一根线，从肩到手），手 "hand-l" "hand-r"，腿 "leg-l" "leg-r"
(function (global) {
  const OilKit = global.OilKit, NS = "http://www.w3.org/2000/svg", INK = "#232833", TAU = Math.PI * 2;
  const mix = (c, k, w) => `color-mix(in srgb,${c} ${k}%,${w})`, clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v)), lerp = (a, b, k) => a + (b - a) * k, soft = k => k * k * (3 - 2 * k), seg = (t, a, d) => clamp((t - a) / d);
  const noise = s => { const v = Math.sin(s * 91.7 + 4.1) * 43758.5453; return v - Math.floor(v) }, n2 = v => +v.toFixed(2);
  const pick = (table, name, what) => { const k = Object.keys(table).find(k => k.split(" ").includes(String(name))); if (!k) throw new Error(`没有「${name}」这种${what}。有 ${Object.keys(table).map(k => k.split(" ")[0]).join("、")}`); return table[k] };
  const P = (d, f, m = "") => `<path d="${d}" fill="${f}" ${m}/>`, L = (d, s, w, m = "") => `<path d="${d}" fill="none" stroke="${s}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" ${m}/>`, C = (x, y, r, f, m = "") => `<circle cx="${x}" cy="${y}" r="${r}" fill="${f}" ${m}/>`, O = (x, y, a, b, f, m = "") => `<ellipse cx="${x}" cy="${y}" rx="${a}" ry="${b}" fill="${f}" ${m}/>`;

  // 一整块的身体：[高, 轮廓, 脸在哪 [x, y, 宽], 肩膀高度, 肩膀离中线, 头顶 [y, 宽]]，宽都是 200
  const BODY = {
    "圆 round": [190, "M100 8C160 8 188 52 188 104S156 190 100 190S12 156 12 104S40 8 100 8Z", [100, 86, 92], 112, 84, [10, 104]],
    "高 tall": [260, "M100 6C146 6 170 40 170 88V200C170 240 146 260 100 260S30 240 30 200V88C30 40 54 6 100 6Z", [100, 84, 84], 142, 68, [8, 90]],
    "方 square": [184, "M44 8H156Q190 8 190 42V148Q190 184 154 184H46Q10 184 10 148V42Q10 8 44 8Z", [100, 80, 92], 108, 88, [8, 116]],
    "水滴 drop": [220, "M100 4C116 44 180 84 180 146C180 192 146 220 100 220S20 192 20 146C20 84 84 44 100 4Z", [100, 128, 84], 150, 78, [18, 34]],
    "钟 bell": [214, "M100 6C150 6 164 50 168 96C172 142 194 176 188 200Q184 214 166 212Q100 204 34 212Q16 214 12 200C6 176 28 142 32 96C36 50 50 6 100 6Z", [100, 82, 82], 128, 70, [8, 86]],
    "豆 bean": [236, "M88 8C146 0 176 44 166 98C160 130 184 150 180 190C176 226 142 236 102 236C48 236 18 210 22 160C26 118 34 114 32 82C28 42 50 12 88 8Z", [98, 84, 82], 140, 70, [12, 84]],
  };
  // 头顶长什么。a 是头顶中点的高度，w 是头宽
  const TOP = {
    "无 none": () => "",
    "猫耳 cat": ({ a, w, c, d }) => [-1, 1].map(s => { const x = 100 + s * w * .4; return P(`M${x - s * w * .24} ${a + 12}L${x + s * w * .16} ${a - w * .3}Q${x + s * w * .24} ${a - w * .3} ${x + s * w * .25} ${a - w * .2}L${x + s * w * .27} ${a + w * .4}Z`, c) + P(`M${x - s * w * .06} ${a + 10}L${x + s * w * .15} ${a - w * .17}L${x + s * w * .18} ${a + w * .18}Z`, d) }).join(""),
    "兔耳 rabbit": ({ a, w, c, d }) => [-1, 1].map(s => `<g transform="rotate(${s * 9} ${100 + s * w * .24} ${a + 14})">${O(100 + s * w * .24, a - w * .3, w * .14, w * .48, c)}${O(100 + s * w * .24, a - w * .26, w * .07, w * .34, d)}</g>`).join(""),
    "圆耳 bear": ({ a, w, c, d }) => [-1, 1].map(s => C(100 + s * w * .46, a + w * .12, w * .19, c) + C(100 + s * w * .46, a + w * .12, w * .1, d)).join(""),
    "呆毛 tuft": ({ a, w, c }) => L(`M100 ${a + 8}Q96 ${a - w * .2} ${100 + w * .16} ${a - w * .24}M100 ${a + 8}Q100 ${a - w * .1} ${100 - w * .13} ${a - w * .15}`, c, 9),
    "叶子 leaf": ({ a, w }) => L(`M100 ${a + 8}V${a - w * .14}`, "#4f8a4c", 7) + P(`M100 ${a - w * .12}Q${100 - w * .32} ${a - w * .1} ${100 - w * .34} ${a - w * .36}Q${100 - w * .06} ${a - w * .36} 100 ${a - w * .12}Z`, "#6bb35f") + P(`M100 ${a - w * .12}Q${100 + w * .26} ${a - w * .14} ${100 + w * .3} ${a - w * .44}Q${100 + w * .04} ${a - w * .4} 100 ${a - w * .12}Z`, "#85c975"),
    "天线 antenna": ({ a, w, d }) => L(`M100 ${a + 6}V${a - w * .24}`, d, 7) + C(100, a - w * .32, w * .1, "#ff6b57"),
    "角 horn": ({ a, w }) => [-1, 1].map(s => P(`M${100 + s * w * .22} ${a + 10}Q${100 + s * w * .3} ${a - w * .1} ${100 + s * w * .5} ${a - w * .22}Q${100 + s * w * .54} ${a + w * .02} ${100 + s * w * .42} ${a + w * .2}Z`, "#f3e3c8")).join(""),
  };
  // 人的头发：[后面一层, 前面一层]
  const HAIR = {
    "短发 short": h => ["", P("M48 76C40 22 74 8 104 10C142 10 160 38 152 76C146 62 142 54 132 48C108 58 78 56 62 50C54 58 50 66 48 76Z", h)],
    "齐肩 bob": h => [P("M44 70C40 20 72 8 100 8S160 20 156 70L160 116Q148 126 134 120H66Q52 126 40 116Z", h), P("M50 72C46 26 74 12 100 12S154 26 150 72C146 58 140 50 128 46C104 60 74 60 60 54C54 60 52 66 50 72Z", h)],
    "长发 long": h => [P("M44 70C40 20 72 8 100 8S160 20 156 70L166 168Q150 182 132 172H68Q50 182 34 168Z", h), P("M50 74C46 28 72 12 96 12C98 36 74 54 50 74ZM96 12C130 10 154 30 150 74C130 60 104 42 96 12Z", h)],
    "卷发 curly": h => ["", [[56, 52, 20], [66, 32, 21], [88, 20, 22], [112, 19, 22], [134, 31, 21], [145, 52, 20], [100, 34, 22]].map(a => C(...a, h)).join("")],
    "丸子头 bun": h => [C(100, 2, 21, h), P("M49 72C44 26 72 10 100 10S156 26 151 72C146 52 126 42 100 42S54 52 49 72Z", h)],
    "帽子 cap": (h, c, d) => [P("M50 64H150V84Q146 74 140 70H60Q54 74 50 84Z", h), P("M48 58C48 24 72 10 100 10S152 24 152 58Z", c) + P("M46 54H170Q178 64 164 66H50Q44 62 46 54Z", d)],
    "光头 bald": () => ["", ""],
  };
  const EYES = { "点 dot": 0, "圆 round": 1, "大 big": 2 };

  function faceArt([cx, cy, w], kind, cheek, brow) {
    const eye = s => { const x = cx + s * w * .29;
      if (!kind) return `<g class="eye">${O(x, cy, w * .075, w * .1, INK)}${C(x - w * .022, cy - w * .038, w * .024, "#fff")}</g>`;
      const a = kind === 2 ? w * .2 : w * .165, b = kind === 2 ? w * .24 : w * .175; return `<g class="eye">${O(x, cy, a, b, "#fff")}<g class="pupil">${C(x, cy, a * .58, INK)}${C(x - a * .2, cy - a * .22, a * .2, "#fff")}</g></g>` };
    const lift = [.2, .3, .37][kind];
    return `<g class="face">${[-1, 1].map(s => O(cx + s * w * .5, cy + w * .23, w * .1, w * .065, cheek, 'class="cheek"')).join("")}${eye(-1)}${eye(1)}${[-1, 1].map(s => L(`M${cx + s * w * .18} ${cy - w * lift}Q${cx + s * w * .29} ${cy - w * (lift + .06)} ${cx + s * w * .4} ${cy - w * lift}`, brow, w * .055, `class="brow-${s < 0 ? "l" : "r"}"`)).join("")}${L(`M${cx - w * .13} ${cy + w * .27}H${cx + w * .13}`, INK, w * .045, 'class="mouth"')}</g>`;
  }
  // 手臂从肩到手一根线，腿从胯到脚一根线，动的时候重新画
  const limbs = ({ x, y, out, len, w, c, hand }) => ["l", "r"].map(s => { const k = s === "l" ? -1 : 1, X = 100 + k * x; return L(`M${X} ${y}L${X + k * out} ${y + len}`, c, w, `class="arm-${s}"`) + `<g class="hand-${s}">${C(X + k * out, y + len, w * .62, hand)}</g>` }).join("");
  const legs = ({ x, y, len, w, c, shoe }) => ["l", "r"].map(s => { const X = 100 + (s === "l" ? -x : x); return `<g class="leg-${s}"${s === "l" ? ` transform="matrix(-1 0 0 1 ${2 * X} 0)"` : ""}>${L(`M${X} ${y}V${y + len}`, c, w)}${P(`M${X - w * .62} ${y + len + w * .5}Q${X - w * .62} ${y + len - w * .35} ${X} ${y + len - w * .3}Q${X + w * .9} ${y + len - w * .3} ${X + w * .95} ${y + len + w * .5}Z`, shoe)}</g>` }).join("");

  let count = 0;
  function actor(o = {}) {
    if (!o.body) throw new Error(`角色要写 body。一整块的有 ${Object.keys(BODY).map(k => k.split(" ")[0]).join("、")}，也可以写 "人"、一件画好的东西（"手机"、"杯子"），或者 {path, size:[宽,高], face:[x,y,宽]}。每条片子按题目重新配`);
    const c = o.color ?? (typeof o.body === "string" && OilKit.thing?.find(o.body) ? "#5b6172" : "#e8a33d"), d = mix(c, 78, "#1b1430"), l = mix(c, 55, "#fff"), eyes = pick(EYES, o.eyes ?? "圆", "眼睛"), cheek = o.cheek ?? "#ff7d6b", limb = o.limbs !== false;
    let W = 200, H, art;
    if (o.body === "人" || o.body === "person") {
      const skin = o.skin ?? "#f3c6a0", shade = mix(skin, 86, "#8a3b1c"), hair = o.hairColor ?? "#33272a", [back, front] = pick(HAIR, o.hair ?? "短发", "头发")(hair, o.capColor ?? d, mix(o.capColor ?? d, 76, "#1b1430")), pants = o.pants ?? "#39445c"; H = 284;
      art = back + legs({ x: 20, y: 212, len: 58, w: 21, c: pants, shoe: o.shoes ?? INK }) + P("M88 104H112V134H88Z", shade) + P("M72 124Q100 134 128 124Q146 128 148 150L152 216Q100 230 48 216L52 150Q54 128 72 124Z", c) + P("M128 124Q146 128 148 150L152 216Q138 221 124 222Q134 170 128 124Z", d) + P("M82 122Q100 142 118 122L112 118H88Z", shade)
        + C(51, 80, 10, shade) + C(149, 80, 10, skin) + O(100, 72, 50, 54, skin) + front + faceArt([100, 80, 84], eyes, cheek, hair) + limbs({ x: 44, y: 146, out: 12, len: 60, w: 19, c: mix(c, 88, "#1b1430"), hand: skin });
    } else {
      let bodyArt, face, sy, sx, top, own = typeof o.body === "object" ? o.body : null, thing = !own && !Object.keys(BODY).some(k => k.split(" ").includes(o.body)) && OilKit.thing?.find(o.body);
      if (own) { [W, H] = own.size ?? [200, 200]; bodyArt = P(own.path, c); face = own.face ?? [W / 2, H * .42, W * .46]; sy = own.shoulder ?? H * .58; sx = W * .42; top = [H * .04, W * .5] }
      else if (thing) { const e = OilKit.thing(thing, { color: o.color }), [, , tw, th] = e.getAttribute("viewBox").split(" ").map(Number), k = 200 / tw; W = 200; H = th * k; bodyArt = `<g transform="scale(${k})">${e.innerHTML}</g>`; const f = o.face ?? (th > tw * 1.5 ? [.5, .28, .66] : [.5, .5, .5]); face = [f[0] * W, f[1] * H, f[2] * W]; sy = clamp(face[1] + face[2] * .5, 0, H * .85); sx = 88; top = [2, 90] }
      else [H, bodyArt, face, sy, sx, top] = pick(BODY, o.body, "身体").map((v, i) => i === 1 ? P(v, c) : v);
      if (o.belly && !thing) bodyArt += O(W / 2, H - 38, W * .26, 30, o.belly);
      const mid = W / 2 - 100, base = H, ll = limb ? o.legs ?? 34 : 0; H += limb ? ll + 9 : 0;
      art = `<g transform="translate(${mid} 0)">${limb ? legs({ x: Math.min(sx * .46, 40), y: base - 14, len: ll + 6, w: 17, c: d, shoe: mix(c, 50, "#1b1430") }) : ""}${pick(TOP, o.top ?? "无", "头顶")({ a: top[0], w: top[1], c, d: mix(c, 70, "#ff8f86") })}</g>${bodyArt}${faceArt(face, eyes, cheek, d)}${limb ? `<g transform="translate(${mid} 0)">${limbs({ x: sx * .94, y: sy, out: 20, len: 44, w: 15, c: d, hand: mix(c, 88, "#1b1430") })}</g>` : ""}`;
    }
    const e = document.createElementNS(NS, "svg"); e.setAttribute("viewBox", `0 0 ${W} ${n2(H)}`); e.setAttribute("aria-label", "角色"); e.dataset.actor = ""; if (o.id) e.id = o.id; if (o.className) e.setAttribute("class", o.className);
    const u = v => typeof v === "number" ? v + "px" : v; Object.assign(e.style, { overflow: "visible", display: "block", width: u(o.w ?? 300), height: "auto", aspectRatio: `${W}/${n2(H)}`, ...(o.x !== undefined || o.y !== undefined ? { position: "absolute", left: u(o.x ?? 0), top: u(o.y ?? 0) } : {}) });
    e.innerHTML = art + (o.wear ?? ""); e.dataset.seed = o.seed ?? ++count;
    if (o.into) { const p = o.into.nodeType ? o.into : o.into.el ?? document.querySelector(o.into); if (!p) throw new Error("找不到要放进去的地方 " + o.into); p.append(e) }
    return e;
  }

  // ── 骨架：量一次各部分在哪，以后每一帧按状态重画。没有的部分就跳过
  const rigs = new WeakMap(), el = (n, a = {}) => { const e = document.createElementNS(NS, n); for (const k in a) e.setAttribute(k, a[k]); return e };
  let uid = 0;
  function rig(root) {
    if (rigs.has(root)) return rigs.get(root);
    // 还没放进页面的先挂一下，不然量不到
    let shelf = null; if (!root.isConnected) { shelf = document.createElement("div"); shelf.style.cssText = "position:absolute;left:0;top:0;width:400px;visibility:hidden"; document.body.append(shelf); shelf.append(root) }
    const q = s => root.querySelector(s), box = e => { const b = e.getBBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2, w: b.width, h: b.height, top: b.y } };
    // 各部分量的是自己那一层的坐标，换成整个角色的坐标要加上外面几层的 transform
    const lift = e => { let m = new DOMMatrix(); for (let p = e; p && p !== root; p = p.parentNode) { const v = p.transform?.baseVal.consolidate(); if (v) m = DOMMatrix.fromMatrix(v.matrix).multiply(m) } return m };
    const view = root.localName === "svg" && root.viewBox?.baseVal?.width ? root.viewBox.baseVal : root.getBBox(), space = { x: view.x, y: view.y, w: view.width, h: view.height }, R = { root, space, eyes: [], arms: {}, legs: [] };
    for (const e of [...root.querySelectorAll(".eye")]) { const g = el("g"); e.replaceWith(g); g.append(e); const b = box(g), id = "oil-lid-" + ++uid, cp = el("clipPath", { id }), cut = el("path"), line = el("path", { fill: "none", stroke: INK, "stroke-width": n2(Math.max(b.w * .16, b.h * .13)), "stroke-linecap": "round" }); cp.append(cut); g.before(cp); g.after(line); const pu = g.querySelector(".pupil"); R.eyes.push({ g, b, id, cut, line, pu, pb: pu && box(pu) }) }
    if (R.eyes.length) { const c = R.eyes.map(e => new DOMPoint(e.b.x, e.b.y).matrixTransform(lift(e.g))); R.gazeAt = [c.reduce((a, p) => a + p.x, 0) / c.length, c.reduce((a, p) => a + p.y, 0) / c.length] }
    const m = q(".mouth"); if (m) { const b = box(m), ink = m.getAttribute("stroke"), color = ink && ink !== "none" ? ink : m.getAttribute("fill") && m.getAttribute("fill") !== "none" ? m.getAttribute("fill") : INK, p = el("path", { stroke: color, "stroke-width": m.getAttribute("stroke-width") ?? n2(b.w * .16), "stroke-linecap": "round", "stroke-linejoin": "round", fill: "#8c2f3a" }); m.replaceWith(p); R.mouth = { p, b } }
    R.face = q(".face"); R.cheeks = [...root.querySelectorAll(".cheek")];
    for (const s of ["l", "r"]) {
      const a = q(".arm-" + s), h = q(".hand-" + s), g = q(".leg-" + s), w = q(".brow-" + s);
      if (a?.getPointAtLength) { const M = lift(a), len = a.getTotalLength(), p0 = a.getPointAtLength(0), p1 = a.getPointAtLength(len), on = p => { const v = new DOMPoint(p.x, p.y).matrixTransform(M); return [v.x, v.y] }; R.arms[s] = { a, h, len: len * M.a, from: on(p0), rest: on(p1), back: M.inverse(), hand: h && [p1.x, p1.y] } }
      if (g) { const own = g, wrap = el("g"); own.replaceWith(wrap); wrap.append(own); const b = box(wrap); R.legs.push({ g: wrap, x: b.x, y: b.top, side: s === "l" ? -1 : 1 }) }
      if (w) (R.brows ??= []).push({ w, b: box(w), side: s === "l" ? -1 : 1 });
    }
    // 睡着时飘的那几个字母画成线，不算屏上的字
    R.zz = [0, 1, 2].map(() => { const z = el("path", { d: "M-7 -8H7L-7 8H7", fill: "none", stroke: "#8fa6d8", "stroke-width": 4.4, "stroke-linecap": "round", "stroke-linejoin": "round", opacity: 0 }); root.append(z); return z });
    if (shelf) { root.remove(); shelf.remove() }
    rigs.set(root, R); return R;
  }
  // s 是这一刻的样子，gaze 是往哪看，arms 是手在哪（角色自己的坐标）
  function draw(R, s, gaze, hands, t) {
    const set = (e, k, v) => { if (e.getAttribute(k) !== v) e.setAttribute(k, v) }, [gx, gy] = gaze, turn = s.turn;
    if (R.face) set(R.face, "transform", `translate(${n2((gx * .022 + turn * .03) * R.space.w)} ${n2(gy * .02 * R.space.w)})`);
    for (const e of R.eyes) {
      const { b } = e, open = clamp(s.open), y = lerp(b.y + b.h * .14, b.y - b.h * .5, open), low = lerp(y, b.y + b.h * .52, clamp(open / .3)), bow = b.h * .16 * (1 - open), x0 = b.x - b.w * .7, x1 = b.x + b.w * .7;
      set(e.g, "transform", `translate(${n2(b.x)} ${n2(b.y)}) scale(${n2(s.wide)}) translate(${n2(-b.x)} ${n2(-b.y)})`);
      if (open > .97) e.g.removeAttribute("clip-path"); else { set(e.cut, "d", `M${n2(x0)} ${n2(y)}Q${n2(b.x)} ${n2(y + bow * 2)} ${n2(x1)} ${n2(y)}V${n2(low)}Q${n2(b.x)} ${n2(low + bow * 2)} ${n2(x0)} ${n2(low)}Z`); set(e.g, "clip-path", `url(#${e.id})`) }
      const shut = clamp((.3 - open) / .3), w = b.w * lerp(.5, .56, shut), c = lerp(bow * 2, b.h * .5 * s.bend, shut), ly = y - c * .25 * shut; set(e.line, "d", `M${n2(b.x - w)} ${n2(ly)}Q${n2(b.x)} ${n2(ly + c)} ${n2(b.x + w)} ${n2(ly)}`); set(e.line, "opacity", open > .9 ? "0" : "1");
      if (e.pu) set(e.pu, "transform", `translate(${n2(e.pb.x + gx * (b.w - e.pb.w) * .46)} ${n2(e.pb.y + gy * (b.h - e.pb.h) * .4)}) scale(${n2(s.pupil)}) translate(${n2(-e.pb.x)} ${n2(-e.pb.y)})`);
    }
    if (R.mouth) { const { p, b } = R.mouth, o = clamp(s.mouth), k = b.w * lerp(1, s.smile > .6 ? 1.15 : .62, o) / 2, up = s.smile * b.w * .42, y = b.y - up * .4; set(p, "d", `M${n2(b.x - k)} ${n2(y)}Q${n2(b.x)} ${n2(y + up * (s.smile > .6 ? 1 - o * .9 : 1) - o * b.w * (s.smile > .6 ? 0 : .75))} ${n2(b.x + k)} ${n2(y)}Q${n2(b.x)} ${n2(y + up + o * b.w * (s.smile > .6 ? 1 : .95))} ${n2(b.x - k)} ${n2(y)}Z`); }
    for (const w of R.brows ?? []) { const a = Math.min(1, Math.abs(s.brow) * 1.6 + Math.abs(s.tilt) * 1.6); set(w.w, "opacity", String(n2(a))); set(w.w, "transform", `translate(0 ${n2(-s.brow * w.b.w * .55)}) rotate(${n2(-w.side * s.tilt * -20)} ${n2(w.b.x)} ${n2(w.b.y)})`) }
    for (const c of R.cheeks) set(c, "opacity", String(n2(s.cheek)));
    for (const g of R.legs) set(g.g, "transform", `rotate(${n2(Math.sin(s.step + (g.side > 0 ? 0 : Math.PI)) * 30 * s.stride)} ${n2(g.x)} ${n2(g.y)})`);
    for (const k in R.arms) { const A = R.arms[k], h = hands[k], d = Math.hypot(h[0] - A.from[0], h[1] - A.from[1]) || 1, slack = Math.sqrt(Math.max(0, (A.len * 1.12) ** 2 - d * d)) * .55, side = k === "l" ? 1 : -1, mx = (A.from[0] + h[0]) / 2 - (h[1] - A.from[1]) / d * slack * -side * -1, my = (A.from[1] + h[1]) / 2 + (h[0] - A.from[0]) / d * slack * side, on = p => { const v = new DOMPoint(...p).matrixTransform(A.back); return [n2(v.x), n2(v.y)] }, a = on(A.from), m = on([mx, my]), b = on(h);
      set(A.a, "d", `M${a}Q${m} ${b}`); if (A.h) set(A.h, "transform", `translate(${n2(b[0] - A.hand[0])} ${n2(b[1] - A.hand[1])})`) }
    R.zz.forEach((z, i) => { const k = ((t / 2.7 + i / 3) % 1 + 1) % 1, a = s.zz * Math.sin(Math.PI * k) ** .7; set(z, "opacity", String(n2(a))); if (a > .001) { const u = R.space.w / 200; set(z, "transform", `translate(${n2(R.space.x + R.space.w * (.78 + .16 * k) + Math.sin(k * 5 + i) * 6 * u)} ${n2(R.space.y + R.space.h * .1 - k * 62 * u)}) rotate(${n2(-14 + 20 * k)}) scale(${n2((.7 + k * .9) * u)})`) } });
  }

  // ── 演。每个动作往时间线上加一段“变成什么样”，任何一秒都能单独算出来
  const REST = { open: 1, wide: 1, pupil: 1, brow: 0, tilt: 0, smile: .4, mouth: 0, bend: 1, cheek: .35, lean: 0, squash: 0, rise: 0, hands: 0, breath: 1, zz: 0, turn: 0 };
  const MOOD = {
    "平常 calm": {}, "开心 happy": { open: 0, bend: -1.15, smile: 1, mouth: .55, cheek: .9, hands: .55 }, "微笑 smile": { smile: .95, cheek: .75 }, "难过 sad": { open: .72, brow: .25, tilt: 1, smile: -.75, cheek: .15, squash: .05 },
    "生气 angry": { open: .78, brow: -.35, tilt: -1, smile: -.65, cheek: .6, squash: .03 }, "担心 worried": { wide: 1.06, pupil: .8, brow: .5, tilt: .8, smile: -.4, mouth: .12, hands: .15 }, "困 sleepy": { open: .4, smile: .02, brow: 0, cheek: .3, squash: .02 },
    "使劲 effort": { open: .12, bend: -.5, smile: 0, mouth: .32, cheek: .95, brow: -.2, hands: .2 },
    "惊讶 surprised": { wide: 1.26, pupil: .62, brow: 1, smile: 0, mouth: .85, hands: .85, cheek: .3 }, "睡 asleep": { open: 0, bend: 1, smile: .3, breath: 2.6, zz: 1, lean: 5, squash: .05, cheek: .55 },
  };
  function play({ stage, api, names, size, poseOf, boxOf, acts, custom, hooks, say, touch, swing }) {
    const cast = new Map(), sg = -(stage.up ?? -1);
    function who(key, need) {
      let A = cast.get(key);
      if (!A) {
        const root = stage.solid ? stage.puppet?.(key) : key; if (!root?.querySelector) throw new Error(`「${typeof key === "string" ? key : key.id}」不是角色。先用 ${stage.solid ? "R.actor" : "OilKit.actor"} 做一个再放进来`);
        const R = rig(root), seed = +(root.dataset.seed ?? cast.size + 1); A = { key, R, seed, faces: [], looks: [], reach: [], walks: [], blinks: [] }; cast.set(key, A);
        custom.set(key, [t => body(A, t), ...custom.get(key) ?? []]); touch();
        const paint = t => draw(R, state(A, t), gaze(A, t), { l: R.arms.l && hand(A, "l", t), r: R.arms.r && hand(A, "r", t) }, t);
        if (stage.solid) stage.live(key, paint); else hooks.push(paint);
      }
      if (need === "eye" && !A.R.eyes.length) throw new Error(`${name(key)} 里没有找到眼睛。自己画的给每只眼睛写 class="eye"，眼珠写 class="pupil"，或者用 OilKit.actor 做`);
      if (need === "arm" && !Object.keys(A.R.arms).length) throw new Error(`${name(key)} 没有手。自己画的给手臂写 class="arm-r"（一根从肩到手的线），手写 class="hand-r"`);
      return A;
    }
    const name = k => `「${typeof k === "string" ? k : k.id ? "#" + k.id : "角色"}」`;
    const check = (kind, o) => { if (!o || !Number.isFinite(o.at)) throw new Error(`F.${kind} 要写 at，是到位的那一秒，例如 F.${kind}("#kid", {at:1.2})`) };
    const face = (A, at, dur, set, spring) => { A.faces.push({ at, dur, set, spring }); A.faces.sort((a, b) => a.at - b.at) };
    // 每个动作都登记一笔，看片时才知道这一刻有新变化
    const each = (kind, spec, o, need, f, gap = .12) => { check(kind, o); const list = names(spec), lands = list.map((key, i) => { const at = o.at + i * (o.gap ?? gap), A = who(key, need); const land = f(A, at, i) ?? at; acts.push({ kind, key, at: land, pose: () => null }); return land }); touch(); return { land: Math.max(...lands), lands, keys: list } };

    function state(A, t) {
      const s = { ...REST, step: 0, stride: 0 };
      for (const e of A.faces) { if (t <= e.at - e.dur) break; const k = e.spring ? swing(t, e.at, { go: e.dur * .7, wind: e.dur * .3, back: .1, bounce: e.spring }) : soft(seg(t, e.at - e.dur, e.dur)); for (const n in e.set) s[n] = lerp(s[n], e.set[n], k) }
      for (const w of A.walks) { const k = seg(t, w.from, w.take); if (k > 0 && k < 1) { const env = Math.min(1, k * 6, (1 - k) * 6); s.step = w.steps * Math.PI * ease(k); s.stride = env; s.turn = lerp(s.turn, w.dir, env) } }
      // 眨眼：自己写的，加上隔两三秒自动眨一下
      let shut = 0; const pulse = b => { const q = t - b; if (q > -.08 && q < .16) shut = Math.max(shut, q < 0 ? 1 + q / .08 : 1 - q / .16) }; A.blinks.forEach(pulse);
      if (A.auto !== false) for (let i = 0, b = .9 + noise(A.seed) * 1.4; b < t + .2; i++, b += 1.9 + noise(A.seed * 7 + i) * 2.1) if (t - b < .2) pulse(b);
      s.open *= 1 - shut * .98; return s;
    }
    const ease = k => { const a = .16; return k < a ? k * k / (2 * a) / (1 - a) : k > 1 - a ? 1 - (1 - k) ** 2 / (2 * a) / (1 - a) : (k - a / 2) / (1 - a) };
    // 身体跟着情绪走：呼吸、压扁、跳起、歪一点、走路时一颠一颠
    function body(A, t) {
      const s = state(A, t), r = size(A.key), b = Math.sin(t * TAU / (s.breath > 1.5 ? 3.1 : 2.6) + A.seed) * .008 * s.breath, q = s.squash - b, k = s.stride, o = { hinge: [0, 1], sx: 1 + q * .6, sy: 1 - q, rz: s.lean * -sg * -1 + 3.4 * k * Math.sin(s.step), y: -sg * (Math.max(0, s.rise) * r.h + Math.abs(Math.sin(s.step)) * .035 * r.h * k) };
      for (const e of A.reach) o.rz += e.lean(t) * sg; return o;
    }
    // 角色自己的坐标和场地坐标互换，绕着脚底转
    function toWorld(A, p, t) { const r = size(A.key), q = poseOf(A.key, t), v = A.R.space, x = ((p[0] - v.x) / v.w - .5) * r.w, y = ((p[1] - v.y) / v.h - 1) * r.h * sg, a = q.rz / 57.2958, X = x * q.s * q.sx, Y = y * q.s * q.sy; return [r.x + q.x + X * Math.cos(a) - Y * Math.sin(a), r.y + q.y + r.h / 2 * sg + X * Math.sin(a) + Y * Math.cos(a)] }
    function toLocal(A, w, t) { const r = size(A.key), q = poseOf(A.key, t), v = A.R.space, a = -q.rz / 57.2958, X = w[0] - r.x - q.x, Y = w[1] - r.y - q.y - r.h / 2 * sg, x = (X * Math.cos(a) - Y * Math.sin(a)) / (q.s * q.sx), y = (X * Math.sin(a) + Y * Math.cos(a)) / (q.s * q.sy); return [(x / r.w + .5) * v.w + v.x, (y * sg / r.h + 1) * v.h + v.y] }
    const spot = to => { if (typeof to === "function") return to; if (stage.isPoint(to)) return () => [to.x, to.y]; const key = names(to)[0]; return t => { const b = boxOf(key, t); return [b.x, b.y] } };
    function gaze(A, t) {
      let g = [0, 0]; const v = A.R.space, e = A.R.gazeAt ?? [v.x + v.w / 2, v.y + v.h * .35];
      for (const l of A.looks) { const k = soft(seg(t, l.at - .15, .15)) * (l.until ? 1 - soft(seg(t, l.until, .2)) : 1); if (k <= 0) continue; let d = l.dir; if (!d) { const p = toLocal(A, l.to(t), t), x = p[0] - e[0], y = p[1] - e[1], n = Math.hypot(x, y) + v.w * .25; d = [x / n, y / n] } g = [lerp(g[0], d[0], k), lerp(g[1], d[1], k)] }
      return g;
    }
    // 手在哪：垂着，走路时前后摆，激动时抬起来，伸手时去够那样东西，拿到以后收在身前
    function hand(A, side, t) {
      const a = A.R.arms[side], v = A.R.space, s = state(A, t), k = side === "l" ? -1 : 1, up = [a.from[0] + k * a.len * .72, a.from[1] - a.len * .62]; let h = [lerp(a.rest[0], up[0], s.hands) + Math.sin(s.step) * k * s.stride * v.w * .05, lerp(a.rest[1], up[1], s.hands) - Math.abs(Math.sin(s.step)) * s.stride * v.h * .02];
      for (const e of A.reach) if (e.side === side) { const g = clamp(swing(t, e.at, { go: .26, wind: .16, back: .12 }), -.2, 1.06), out = soft(seg(t, e.at + e.hold, .36)); if (!g) continue; const p = toLocal(A, e.point(), t), rest = e.take ? [a.from[0] + k * v.w * .16, a.from[1] + a.len * .42] : h; h = [0, 1].map(i => lerp(lerp(h[i], p[i], g), rest[i], out)) }
      return h;
    }
    return Object.assign(api, {
      // 看：to 写一样东西就一直盯着它，写 "left" "right" "up" "down" 是往那边看，"front" 是看观众
      look: (spec, o) => each("look", spec, o, "eye", (A, at) => { const dir = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1], front: [0, 0] }[o.to]; if (!dir && o.to === undefined) throw new Error('F.look 要写 to，看哪一样，例如 F.look("#kid", {at:1, to:"#cup"})'); A.looks.push({ at, dir, to: dir ? null : spot(o.to), until: o.until }); A.looks.sort((a, b) => a.at - b.at) }),
      // 眨眼。平时会自己眨，auto:false 关掉
      blink: (spec, o) => each("blink", spec, o, "eye", (A, at) => { if (o.auto === false) A.auto = false; for (let i = 0; i < (o.times ?? 1); i++) A.blinks.push(at + i * .26) }),
      // 惊讶：先一缩，再弹起来，眼睛睁大，嘴张开。hold 之后放松成 then 那种心情
      surprise: (spec, o) => each("surprise", spec, o, "eye", (A, at) => { const m = pick(MOOD, "惊讶", "心情"), big = o.amount ?? 1; face(A, at - .16, .16, { squash: .12 * big, open: .55 }); face(A, at, .16, { ...REST, ...m, squash: -.09 * big, rise: .09 * big }, .9); face(A, at + .2, .17, { rise: 0, squash: .04 }); face(A, at + .36, .16, { squash: 0 }); if (o.hold !== 0) face(A, at + (o.hold ?? .9) + .3, .3, { ...REST, ...pick(MOOD, o.then ?? "担心", "心情") }); say("surprise", at, o) }),
      // 换一种心情：as 写 开心 微笑 难过 生气 担心 困 惊讶 平常
      feel: (spec, o) => each("feel", spec, o, "eye", (A, at) => { face(A, at, o.take ?? .24, { ...REST, ...pick(MOOD, o.as ?? "开心", "心情") }, o.take ? 0 : .6); if (o.hop ?? /开心|happy/.test(o.as ?? "开心")) { face(A, at + .02, .2, { rise: .07, squash: -.05 }); face(A, at + .22, .18, { rise: 0, squash: .06 }); face(A, at + .4, .16, { squash: 0 }) } say("feel", at, o) }),
      // 困：眼皮往下掉，头一点一点的。nods 是点几下
      sleepy: (spec, o) => each("sleepy", spec, o, "eye", (A, at) => { const m = pick(MOOD, "困", "心情"), n = o.nods ?? 2; face(A, at, .7, { ...REST, ...m }); let q = at; for (let i = 0; i < n; i++) { const deep = .55 + i * .25; face(A, q + .62, .55, { open: .4 - .34 * deep, lean: 5 * deep, squash: .03 + .05 * deep }); face(A, q + .8, .14, { open: .56, lean: -1.5, squash: 0 }); q += 1.05 } if (n) face(A, q, .3, { open: .36, lean: 0 }); return at }),
      // 睡着：眼睛合上，歪下去，呼吸变慢变深。z:false 不飘字母
      sleep: (spec, o) => each("sleep", spec, o, "eye", (A, at) => { A.looks.push({ at, dir: [0, .3] }); A.looks.sort((a, b) => a.at - b.at); const { zz, ...m } = pick(MOOD, "睡", "心情"); face(A, at, o.take ?? .8, { ...REST, ...m, ...(o.lean !== undefined ? { lean: o.lean } : {}) }); if (o.z !== false) face(A, at + 1, .6, { zz }); say("sleep", at, o) }),
      // 伸手：to 写要碰的东西。take:true 拿在手里跟着走，已经拿着时写 to 和 drop:true 是放到那里
      reach: (spec, o) => each("reach", spec, o, "arm", (A, at) => {
        const c = A.hold; let point, item = null, end;
        if (o.drop) { if (!c) throw new Error(`${name(A.key)} 手里没有东西，先写 take:true 拿起来`); end = o.to === undefined ? null : spot(o.to); point = () => { const g = toWorldAt(c), d = end ? end(at) : null; return d ? [d[0] + g[0], d[1] + g[1]] : [size(c.item).x + g[0], size(c.item).y + g[1]] }; c.until = at; A.hold = null }
        else { if (o.to === undefined) throw new Error('F.reach 要写 to，够哪一样，例如 F.reach("#kid", {at:2, to:"#cup", take:true})'); if (stage.isPoint(o.to)) point = () => [o.to.x, o.to.y]; else { item = names(o.to)[0]; let memo; point = () => memo ??= (() => { const b = boxOf(item, at), r = size(A.key), p = poseOf(A.key, at - .5), x = r.x + p.x, side = Math.sign(x - b.x) || 1; return o.grip ? [b.x + (o.grip[0] - .5) * b.w, b.y + (o.grip[1] - .5) * b.h * sg] : [b.x + side * Math.min(b.w * .34, Math.abs(x - b.x)), b.y + .04 * b.h * sg] })() } }
        const mid = () => { const r = size(A.key); return point()[0] - (r.x + poseBefore(A, at)) }, side = o.hand ? { left: "l", right: "r", "左": "l", "右": "r" }[o.hand] ?? o.hand : o.drop ? c.side : mid() < 0 ? "l" : "r", use = A.R.arms[side] ? side : Object.keys(A.R.arms)[0];
        const shoulder = A.R.arms[use].from, goal = toLocal(A, point(), at), far0 = Math.hypot(goal[0] - shoulder[0], goal[1] - shoulder[1]) / A.R.arms[use].len; if (far0 > 2.4) throw new Error(`${name(A.key)} 在 ${at} 秒够不着，差了 ${n2(far0)} 条手臂那么远。先走过去：F.walk(${typeof A.key === "string" ? `"${A.key}"` : `"#${A.key.id}"`}, {at:${n2(Math.max(.1, at - .5))}, to:那样东西})，再伸手`);
        // 够得远就整个人倾过去
        let far; const lean = t => { const k = soft(seg(t, at - .34, .34)) * (1 - soft(seg(t, at + (o.hold ?? .25), .4))); if (!k) return 0; far ??= (() => { const r = size(A.key); return clamp(mid() / r.w, -1.2, 1.2) * 6 })(); return far * k };
        A.reach.push({ at, side: use, point, hold: o.hold ?? .25, take: !!(o.take && item), lean });
        A.looks.push({ at: at - .3, to: () => point(), until: at + (o.hold ?? .25) + .2 }); A.looks.sort((a, b) => a.at - b.at);
        if (o.take && item) { const H = A.hold = { item, side: use, at, until: Infinity, grab: null }; H.grab = () => H.memo ??= toWorld(A, hand(A, use, at), at); custom.set(item, [...custom.get(item) ?? [], t => { if (t <= H.at) return null; const h = toWorld(A, hand(A, use, Math.min(t, H.until)), Math.min(t, H.until)), g = H.grab(); return { x: h[0] - g[0], y: h[1] - g[1], z: (stage.solid ? .05 : 0) } }]); touch() }
        say(o.drop ? "put" : "reach", at, o);
        function toWorldAt(H) { const g = H.grab(), b = boxOf(H.item, H.at); return [g[0] - b.x, g[1] - b.y] }
      }),
      // 走：to 写另一样东西（停在它旁边）、{x}、"left" "right"（走出画面），或 shift:[x, y]。take 是走几秒，不写按路程算
      walk: (spec, o) => each("walk", spec, o, null, (A, at) => {
        if (o.to === undefined && !o.shift) throw new Error('F.walk 要写去哪，例如 F.walk("#kid", {at:3, to:"right"})'); const r = size(A.key), p = poseOf(A.key, at - .001), x = r.x + p.x, y = r.y + p.y; let X = x, Y = y;
        if (o.shift) { X += o.shift[0]; Y += o.shift[1] ?? 0 } else if (o.to === "left" || o.to === "right") X += (o.to === "left" ? -1 : 1) * (stage.span() * (stage.aspect?.() ?? 1.78) + r.w); else if (stage.isPoint(o.to)) { X = o.to.x ?? x; Y = o.to.y ?? y } else { const b = boxOf(names(o.to)[0], at); X = b.x + Math.sign(x - b.x || -1) * (b.w / 2 + r.w * .56) }
        const dx = X - x, dy = Y - y, d = Math.hypot(dx, dy), steps = Math.max(2, Math.round(d / (r.h * .3))), take = o.take ?? clamp(steps * .23, .6, 3.4), from = at - take, dir = Math.sign(dx);
        A.walks.push({ from, take, steps, dir }); acts.push({ kind: "walk", key: A.key, from, at, pose: t => { const k = seg(t, from, take); return k ? { x: dx * ease(k), y: dy * ease(k) } : null } }); touch();
        A.looks.push({ at: from, dir: [dir * .9, 0], until: at }); A.looks.sort((a, b) => a.at - b.at);
        const n = Math.min(steps, Math.floor(take / .2)); for (let i = 1; i <= n; i++) say("walk", from + take * i / n, o, { pitchRate: i % 2 ? 1 : .94 }); return at;
      }),
    });
    function poseBefore(A, t) { return poseOf(A.key, t - .5).x }
  }
  if (OilKit) { actor.rig = rig; actor.play = play; actor.moods = Object.keys(MOOD).map(k => k.split(" ")[0]); OilKit.actor = actor }
})(typeof window === "undefined" ? globalThis : window);
