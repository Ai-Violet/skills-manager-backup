// 镜头和动作：只说看什么、占多大、停多久，路线、蓄力、影子和音效落点都在这里算。
// 平面页面、立体场景和各风格自己的舞台共用同一份写法：
//   OilKit.shots("#world")  一块普通页面，HTML 和 SVG 都行。不写就用 #world，没有就把整页当成画布
//   OilKit.shots(D)         风格给的舞台，S.desktop、S.sheet 那些返回的东西。D.render 会自动一起跑
//   OilKit.shots(await OilKit.real({place:"wall"}))  立体场景
(function (global) {
  const OilKit = global.OilKit;
  if (!OilKit) throw new Error("shots.js 要放在 oil-runtime.js 后面");
  const { clamp, lerp, bezier } = OilKit.ease, TAU = Math.PI * 2;
  const seg = (t, a, d) => clamp((t - a) / d), soft = k => k * k * (3 - 2 * k), arr = x => x == null ? [] : Array.isArray(x) ? x : [x];
  const noise = s => { const v = Math.sin(s * 127.1 + 11.7) * 43758.5453; return v - Math.floor(v) };
  const cam = bezier(.52, 0, .12, 1);

  // 一下动作的快慢。返回 0 到 1 的进度：先往回收一点，快速出去，到位时还带着一点劲，轻轻稳住。
  // at 是到位的那一刻，音效就落在这里。peek 是还没出场的东西先探一下头。
  function swing(t, at, { wind = .16, go = .26, back = .07, peek = 0, bounce = 1 } = {}) {
    const start = at - go, v = .34;
    if (t <= start - wind) return 0;
    const pull = peek ? peek * Math.sin(Math.PI * seg(t, start - wind, wind * 1.15)) : -back * soft(seg(t, start - wind, wind));
    if (t <= start) return pull;
    const from = peek ? pull : -back;
    if (t < at) { const s = (t - start) / go, s2 = s * s, s3 = s2 * s; return from + (1 - from) * ((3 * s2 - 2 * s3) + v * (s3 - s2)) }
    const q = t - at, w = 15;
    return 1 + bounce * v / go / w * Math.exp(-9 * q) * Math.sin(w * q);
  }

  const ZERO = { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, sx: 1, sy: 1, s: 1, o: 1, clip: null, hinge: null };
  const join = (p, q) => {
    if (!q) return p;
    for (const k of ["x", "y", "z", "rx", "ry", "rz"]) if (q[k]) p[k] += q[k];
    for (const k of ["sx", "sy", "s", "o"]) if (q[k] !== undefined) p[k] *= q[k];
    if (q.clip) p.clip = q.clip;
    if (q.hinge) p.hinge = q.hinge;
    return p;
  };

  // 默认的声音。sound 写 false 就不响，写名字或文件就换掉。
  const VOICE = {
    flip: { sample: "card-land", db: -9 }, grow: { sample: "bubble-pop", db: -12 }, draw: { sample: "marker-line", db: -16 }, stack: { sample: "card-land", db: -13 },
    drop: { sample: "wood-set", db: -12 }, leave: { type: "card-lift", db: -18 }, split: { sample: "silk-swipe", db: -17 }, move: { sample: "page-flick", db: -19 }, camera: { sample: "silk-swipe", db: -24 },
    // 角色的动作。没写 sample 的平时不响，写了 sound 才响
    surprise: { sample: "question-pluck", db: -15 }, reach: { sample: "paper-touch", db: -17 }, put: { sample: "wood-set", db: -14 }, walk: { sample: "paper-quiet", db: -24 }, feel: { db: -16 }, sleep: { db: -18 },
  };

  function shots(place, { drift = .012, blur = .045, ...more } = {}) {
    const stage = shots.stage(place, more), up = stage.up ?? -1, acts = [], views = [], sounds = [], swish = [], custom = new Map(), hooks = [], kicks = [];
    let plan = null, order = null, seed = 0, told = false, lines = null;
    const names = spec => { const list = stage.items(spec); if (!list.length) throw new Error(`镜头工具找不到 ${say0(spec)}。写选择器（"#card"、".side"）、元素，或者一组。它要在画布里面${stage.world?.id ? "，画布是 #" + stage.world.id : ""}`); return list }, say0 = q => Array.isArray(q) ? "[" + q.map(say0).join("、") + "]" : typeof q === "string" ? `「${q}」` : q?.id ? "#" + q.id : q === undefined ? "，没有写是哪一样" : typeof q === "object" ? JSON.stringify(q)?.slice(0, 60) : String(q);

    const samples = global.OilKit?.styled?.tokens?.audio?.shotSounds?.value;
    const say = (kind, at, o, more = {}, list = sounds) => {
      if (o.sound === false || !Number.isFinite(at)) return;
      const own = typeof o.sound === "string" ? { sample: o.sound } : o.sound;
      const base = own?.type || own?.sample ? { db: VOICE[kind].db }
        : samples?.[kind] ? { sample: samples[kind], db: VOICE[kind].db } : VOICE[kind];
      if (!own?.sample && !own?.type && !base.sample && !base.type) return;
      list.push({ kind, at: +Math.max(0, at).toFixed(3), ...base, ...own, ...(o.db !== undefined ? { db: o.db } : {}), ...more });
    };
    // 一串东西前后错开：间隔略有长短，不像机器数拍子
    function times(list, o, gap = .075) {
      const g = o.gap ?? gap, my = ++seed;
      if (typeof g === "function") return list.map((_, i) => o.at + g(i, list.length));
      return list.map((_, i) => o.at + i * g + (g ? (noise(my * 31 + i) - .5) * g * .34 : 0));
    }
    // 很多下连在一起时只响几下，越往后越轻，最后一下收住
    function voices(kind, list, o) {
      if (list.length <= 5) return list.forEach((at, i) => say(kind, at, o, i ? { pitchRate: 1 + .05 * ((i * 2) % 5 - 2) } : {}));
      const s = [...list].sort((a, b) => a - b); let last = -9;
      s.forEach((at, i) => { const end = i === s.length - 1; if (end || at - last > .095 && i < s.length * .82) { last = at; say(kind, at, o, end ? {} : { db: Math.round((o.db ?? VOICE[kind].db) - 5 - i / s.length * 3), pitchRate: .94 + .16 * (i / s.length) }) } });
    }
    function act(kind, spec, o, make, gap) {
      if (!o || !Number.isFinite(o.at)) throw new Error(`F.${kind} 要写 at，是到位的那一秒，例如 F.${kind}("#card", {at:1.2})`);
      const list = names(spec), at = times(list, o, gap);
      list.forEach((key, i) => acts.push({ kind, key, at: at[i], opts: o, pose: make(key, at[i], i, list) }));
      voices(kind, at, o); order = null;
      if (o.weight) at.forEach(t => kicks.push({ at: t, amp: .012 * o.weight }));
      return { land: Math.max(...at), lands: at, keys: list };
    }
    const size = key => stage.rest(key);
    // 刚露面的那几帧：平面是渐显，立体是从小长出来。没有哪一样是一帧之内突然整个冒出来的
    const thick = key => stage.solid || !!stage.thick?.(key);   // 真有厚度的，从小长出来，抬起来靠高度
    const show = (k, key) => k <= 0 ? { o: 0 } : thick(key) ? { sx: Math.max(.02, soft(k)), sy: Math.max(.02, soft(k)), o: 1 } : { o: soft(k) };
    // 前面的动作做完以后，它现在在哪、多大。接着写下一个动作就从这里走
    const here = (key, t) => { const r = size(key), p = poseOf(key, t); return { x: r.x + p.x, y: r.y + p.y, w: r.w * p.s, h: r.h * p.s } };
    // 从哪边来：给出离开原位多远，单位是这样东西自己的大小
    const way = (from, r, far = 1) => ({ left: [-r.w * far, 0], right: [r.w * far, 0], top: [0, up * r.h * far], bottom: [0, -up * r.h * far] })[from] ?? from;

    // F.wide({at:2}) 是看整张画布。别的少写了看谁，直接说清楚
    const aim = f => (spec, o) => spec && typeof spec === "object" && !Array.isArray(spec) && !spec.nodeType && !spec.el ? f(undefined, { ...spec, ...o }) : f(spec, o);
    const whole = s => { if (s === "all") return true; if (!stage.world) return false; try { const l = stage.items(s); return l.length === 1 && l[0] === stage.world } catch { return false } };
    const api = {
      stage,
      // ── 动作。at 都是到位的那一秒（leave 是松手的那一秒）
      // 翻上来：沿一条边立起来
      flip: (spec, o) => act("flip", spec, o, (key, at) => { const side = { bottom: [0, 1], top: [0, -1], left: [-1, 0], right: [1, 0] }[o.from ?? "bottom"], ax = side[0] ? "ry" : "rx", dir = side[0] ? -side[0] : side[1];
        return t => { const g = swing(t, at, { go: .28, wind: .22, peek: .16, ...o.feel }); return { hinge: t < at + .5 ? side : null, [ax]: dir * 90 * (1 - g), o: g > .004 ? 1 : 0 } } }),
      // 长出来：从一个点或一条边撑开。axis:"y" 是一截一截往下长，steps 给每一截到多长
      grow: (spec, o) => act("grow", spec, o, (key, at) => {
        if (o.steps) { const st = o.steps; return t => { let h = st[0][1]; for (let i = 1; i < st.length; i++) h = lerp(h, st[i][1], clamp(swing(t, st[i][0], { go: .2, wind: .1, back: .012, ...o.feel }), -1, 1.02)); return { clip: [0, 0, clamp(1 - h), 0], o: h > .001 ? 1 : 0 } } }
        return t => { const g = swing(t, at, { go: .24, wind: .13, peek: .12, bounce: 1.5, ...o.feel }), v = (swing(t + .02, at, { go: .24, wind: .13, peek: .12, bounce: 1.5, ...o.feel }) - g) / .02 * .012;
          return { hinge: t > at + .5 ? null : o.from ? { bottom: [0, 1], top: [0, -1], left: [-1, 0], right: [1, 0] }[o.from] : [0, 0], s: Math.max(.0001, g), sx: 1 - clamp(v, -.12, .12), sy: 1 + clamp(v, -.12, .12), o: g > .004 ? 1 : 0 } } }),
      // 抽出来：先试两下，停住，再一把拉开。inside:true 时只露出已经抽出来的部分
      draw: (spec, o) => act("draw", spec, o, (key, at) => { const f = o.from ?? "left", r = size(key), [dx, dy] = way(f, r, o.far ?? 1.06);
        return t => { const g = swing(t, at, { go: .3, wind: .2, back: 0, ...o.feel }), a = at - .3 - .34, tug = o.tug === false ? 0 : .05 * Math.sin(Math.PI * seg(t, a, .15)) + .08 * Math.sin(Math.PI * seg(t, a + .17, .15)), k = 1 - g - tug;
          const hid = clamp(k * (dx ? Math.abs(dx) / r.w : Math.abs(dy) / r.h)), clip = o.inside && k > .0005 ? ["top", "right", "bottom", "left"].map(n => n === f ? hid : 0) : null;
          return { x: dx * k, y: dy * k, rz: o.inside ? 0 : 2.2 * (1 - g) * Math.sign(dx || 1), clip, ...show(seg(t, a - .16, .16), key) } } }),
      // 叠上去：从镜头这一边落下来，压住，边上轻轻晃一下
      stack: (spec, o) => act("stack", spec, o, (key, at, i) => { const r = size(key), tilt = (noise(seed * 7 + i) - .5) * 2 * (o.tilt ?? 9), h = (o.lift ?? .9) * Math.min(r.w, r.h);
        return t => { const g = swing(t, at, { go: .25, wind: 0, back: 0, bounce: .55, ...o.feel }); return { z: h * Math.max(0, 1 - g), s: 1 + (thick(key) ? 0 : .32 * Math.max(0, 1 - g) - .02 * Math.max(0, g - 1)), rz: tilt * (1 - g), y: up * r.h * .16 * (1 - g), ...show(seg(t, at - .3, .12), key) } } }),
      // 掉下来站住：从上面落下，压扁一点再弹直。立体场景里“上面”是桌面、地面、搁板的上面
      drop: (spec, o) => act("drop", spec, o, (key, at, i) => { const high = o.high ?? stage.span() * .42, T = o.go ?? .34, tilt = (noise(seed * 9 + i) - .5) * (o.tilt ?? 10);
        return t => { const u = clamp((t - at + T) / T), q = Math.max(0, t - at), B = .15, hop = q < B ? .045 * high * 4 * (q / B) * (1 - q / B) : 0, sq = q > 0 ? .1 * Math.exp(-13 * q) * Math.cos(30 * q) : 0, up1 = high * (1 - u * u) + hop, a = show(seg(t, at - T - .1, .14), key), k = a.sx ?? 1; if (!stage.solid && thick(key)) return { z: up1, rz: tilt * (1 - u), sx: k * (1 + sq * .3), sy: k * (1 + sq * .3), o: a.o };
          return { y: up * up1, rz: tilt * (1 - u), hinge: [0, 1], sx: k * (1 + sq * .6), sy: k * (1 - sq), o: a.o } } }),
      // 撤走：先抬一下，再加速离开。to 写往哪边，spin 是带着转多少。on:{x,y,rz} 是掉在哪里停住，会弹一下，返回的 land 是落地那一秒
      leave: (spec, o) => { const falls = [], out = act("leave", spec, o, (key, at, i) => { const r = here(key, at), n = noise(seed * 13 + i), f = o.to ?? "bottom", S = stage.span(), pace = o.pace ?? S * 3.1, spin = (o.spin ?? 26) * (o.spin || n > .5 ? 1 : -1) * (o.spin ? 1 : .6 + n * .8), lift = t => ({ z: .05 * S * soft(seg(t, at - .22, .22)), y: up * r.h * .05 * soft(seg(t, at - .22, .22)), rz: -spin * .07 * soft(seg(t, at - .22, .22)) });
        const on = typeof o.on === "function" ? o.on(i, key) : o.on;
        if (on) { const X = (on.x ?? r.x) - r.x, Y = on.y - r.y, T = Math.sqrt(Math.abs(Y) / pace), hit = at + T, B = .16; falls.push(hit); say("stack", hit, o.landing === undefined ? { sound: o.sound === false ? false : undefined } : { sound: o.landing });
          return t => { if (t <= at) return lift(t); const k = clamp((t - at) / T), a = clamp((t - hit) / B), b = clamp((t - hit - B) / (B * .6)), hop = -Y * .05 * (4 * a * (1 - a) + .3 * 4 * b * (1 - b)), q = Math.max(0, t - hit), l = lift(at); return { x: X * k * k + (on.slide ?? 0) * (1 - Math.exp(-7 * q)), y: lerp(l.y, Y, k * k) + hop, z: lerp(l.z, on.z ?? 0, k), rz: lerp(l.rz, on.rz ?? 0, k ** 1.3) + (q > 0 ? 3 * Math.sign(on.rz || 1) * Math.exp(-9 * q) * Math.sin(24 * q) : 0) } } }
        const [dx, dy] = f === "bottom" ? [(n - .5) * r.w * 1.4, -up] : way(f, { w: 1, h: 1 });
        return t => { const l = lift(t); if (t <= at) return l; const q = t - at, d = q * q, gone = d * pace > S * 3; return { x: f === "bottom" ? dx * q : dx * d * pace, y: l.y + dy * d * pace, z: l.z * (1 + q), rz: l.rz + spin * q * 1.5, rx: f === "bottom" ? -34 * q : 0, o: gone ? 0 : 1 } } }, .05);
        if (falls.length) { out.lands = falls; out.land = Math.max(...falls) } return out },
      // 换位置：to 写另一样东西、坐标，或者每样各去哪的函数；shift:[x,y] 是从现在的地方挪多少。会跟着变大小，路上带一点弧度
      move: (spec, o) => act("move", spec, o, (key, at, i, list) => { const r = here(key, at), dst = o.shift ? { x: r.x + o.shift[0], y: r.y + o.shift[1] } : typeof o.to === "function" ? o.to(i, key, list) : o.to, q = dst && !stage.isPoint(dst) ? size(names(dst)[0]) : { x: r.x, y: r.y, ...dst }, k = o.scale ?? (q.w ? (o.match === "h" ? q.h / r.h : q.w / r.w) : 1), dx = q.x - r.x, dy = q.y - r.y, d = Math.hypot(dx, dy), go = o.go ?? clamp(.26 + .16 * d / stage.span(), .26, .55), bend = (o.arc ?? .07) * (noise(seed * 5 + i) > .5 ? 1 : -1);
        return t => { const g = swing(t, at, { go, wind: .17, back: Math.min(.06, .06 * stage.span() / 3 / (d || 1)), ...o.feel }), a = Math.sin(Math.PI * clamp(g)); return { x: dx * g - dy * bend * a, y: dy * g + dx * bend * a, z: (o.lift ?? .05) * stage.span() * a, s: Math.exp(Math.log(k) * clamp(g, -.2, 1.1)), rz: (q.rz ?? 0) * g + (o.lean ?? 5) * a * Math.sign(dx || 1) * (stage.solid ? -1 : 1) } } }, .05),
      // 拆开再拼好：从中心往外散，back 是拼回去的那一秒，不写就停在散开的样子
      split: (spec, o) => { const list = names(spec), b = stage.union(list.map(size)), spread = o.spread ?? .55; const out = act("split", spec, { gap: .018, ...o }, (key, at, i) => { const r = size(key), dx = r.x - b.x, dy = r.y - b.y, tilt = (noise(seed * 3 + i) - .5) * (o.tilt ?? 14), back = o.back === undefined ? Infinity : o.back + (at - o.at);
        return t => { const g = swing(t, at, o.feel) - swing(t, back, { go: .3, wind: .16 }); return { x: dx * spread * g, y: dy * spread * g, z: .04 * stage.span() * clamp(g), rz: tilt * g } } });
        if (o.back !== undefined) { say("stack", o.back, o); out.land = o.back } return out },
      // 自己写的动作也从这里走，镜头才知道它在哪。fn(t) 返回 {x,y,z,rx,ry,rz,s,o}
      pose: (spec, fn) => { names(spec).forEach((key, i) => custom.set(key, [...custom.get(key) ?? [], t => fn(t, i)])); return api },
      each: f => (hooks.push(f), api),
      // 画面上的一句话，够大，看得清，哪种场地都一样。**要紧的字** 会换颜色。until 不写就到下一句
      say(text, { at = 0, until, place = "bottom", size = 1, color = "#fff", mark = "#ffd873" } = {}) {
        if (!lines) { lines = []; const st = document.createElement("style"); st.textContent = ".oil-say{position:absolute;z-index:50;left:7%;right:7%;text-align:center;font:750 calc(var(--u)*6.1)/1.28 'Alibaba PuHuiTi 3.0','PingFang SC','Microsoft YaHei',sans-serif;letter-spacing:.02em;pointer-events:none;text-wrap:balance;text-shadow:0 0 .5em rgba(10,14,26,.55),0 .05em .1em rgba(10,14,26,.7)}.oil-say b{font-weight:inherit}.oil-say[data-low]::before{content:'';position:absolute;z-index:-1;inset:-1.6em -20vw -8vh;background:linear-gradient(transparent,rgba(8,11,24,.5))}"; document.head.append(st);
          hooks.push(t => lines.forEach((l, i) => { const end = l.until ?? lines.filter(m => m.at > l.at && m.place === l.place).reduce((a, m) => Math.min(a, m.at), Infinity), k = soft(seg(t, l.at - .12, .22)) * (end === Infinity ? 1 : 1 - soft(seg(t, end - .16, .14))); l.el.style.visibility = k > .004 ? "" : "hidden"; l.el.style.opacity = +k.toFixed(3); l.el.style.transform = `translateY(${((1 - k) * .35).toFixed(3)}em)` })) }
        const el = document.createElement("div"); el.className = "oil-say"; el.dataset.role = "subtitle"; el.dataset.key = ""; if (place === "bottom") el.dataset.low = ""; el.style.setProperty("--u", `calc(min(100vw,100vh)*${.01 * size})`); el.style[place === "top" ? "top" : "bottom"] = place === "middle" ? "44%" : "7%"; el.style.color = color;
        String(text).split(/\*\*/).forEach((s, i) => { const n = i % 2 ? document.createElement("b") : document.createTextNode(s); if (i % 2) { n.textContent = s; n.style.color = mark } el.append(n) }); document.body.append(el); lines.push({ el, at, until, place }); return api },
      sound: (at, what, o = {}) => { sounds.push({ kind: "extra", at, ...(typeof what === "string" ? { sample: what } : what), ...o }); return api },

      // ── 镜头，只有四种理由。at 是到位的那一秒，不写就接在上一镜停完之后，路上走多久由远近算
      close: aim((spec, o = {}) => look("close", spec, { fill: .62, ...o })),       // 推近看清一处
      wide: aim((spec = "all", o = {}) => look("wide", spec, { fill: whole(spec) ? stage.whole ?? .88 : .88, ...o })),  // 拉远看到全部
      follow: aim((spec, o = {}) => look("follow", spec, { fill: .3, ...o })),       // 跟着东西走
      through: aim((spec, o = {}) => look("through", spec, { fill: "cover", hold: .2, ...o })), // 穿过去进下一幕
    };
    function look(why, spec, o) {
      if (spec === undefined) throw new Error(`F.${why} 少写了看哪一样，例如 F.${why}("#card", {at:2})。要看整张画布写 F.wide({at:2})`);
      if (o.at !== undefined && !Number.isFinite(o.at)) throw new Error(`F.${why} 的 at 要写秒数，现在是 ${o.at}`);
      if (o.fill !== undefined && o.fill !== "cover" && !(o.fill > 0 && o.fill <= 6)) throw new Error(`F.${why} 的 fill 写 0 到 1，是它占画面几成，铺满写 "cover"。现在是 ${o.fill}`);
      if (views[0]?.auto) views.length = 0;
      if (o.at !== undefined && views.length && views.at(-1).at !== undefined && o.at <= views.at(-1).at) throw new Error("镜头要按先后写：" + why + " 的 at 不能早于上一镜");
      views.push({ why, spec, hold: .9, ...o, own: { at: o.at, take: o.take, settle: o.settle } }); replan(); return api;
    }

    // 素材没到齐之前量的不算数，到齐了从头再排一次
    function replan() { plan = null; swish.length = 0; for (const v of views) { v.at = v.own.at; v.take = v.own.take; v.keys = undefined; v.settle = v.own.settle } }

    // 一样东西在 t 秒的位置：原位加上所有动作，再加上它外面那层的
    function poseOf(key, t) {
      order ??= acts.reduce((m, a) => (m.has(a.key) ? m.get(a.key).push(a) : m.set(a.key, [a]), m), new Map());
      const p = { ...ZERO }; for (const a of order.get(key) ?? []) join(p, a.pose(t)); for (const f of custom.get(key) ?? []) join(p, f(t));
      return p;
    }
    // 是这里在动它，还是风格自己的动作在动它
    const driven = key => { for (let q = key; q; q = stage.parent(q)) if (order.has(q) || custom.has(q)) return true; return false };
    function boxOf(key, t) {
      const p = poseOf(key, t), r = stage.where && !driven(key) ? stage.where(key, t) : size(key), k = p.s; let b = { x: r.x + p.x, y: r.y + p.y, z: (r.z ?? 0) + p.z, w: r.w * k, h: r.h * k, d: r.d, w0: k };
      if (p.clip?.[2]) { const h = b.h * (1 - p.clip[2]); b.y += up * (b.h - h) / 2; b.h = h } // 往下长的东西，只算露出来的那截
      for (let q = stage.parent(key); q; q = stage.parent(q)) if (order.has(q) || custom.has(q)) { const R = size(q), P = poseOf(q, t); b = { ...b, x: R.x + P.x + (b.x - R.x) * P.s, y: R.y + P.y + (b.y - R.y) * P.s, w: b.w * P.s, h: b.h * P.s } }
      return b;
    }
    const target = (v, t) => { const list = v.keys ??= whole(v.spec) ? null : arr(v.spec).flatMap(names); const l = (list ?? (stage.fit ? stage.names() : null))?.map(k => boxOf(k, v.why === "follow" ? t : Math.max(t, v.settle ?? t))); return !l ? stage.all() : stage.fit?.(l, v) ?? (list ? stage.union(l) : stage.all()) };
    function goal(v, t) {
      const b = target(v, t), A = stage.aspect(), cover = v.fill === "cover";
      let W = cover ? Math.min(b.w, b.h * A) * .94 : Math.max(b.w, b.h * A) / v.fill;
      const [ox, oy] = v.offset ?? [0, 0]; W *= 1 - drift * clamp(t - v.at, 0, 4);
      return stage.limit({ x: b.x - ox * W, y: b.y + up * oy * W / A, z: b.z ?? 0, W, yaw: v.yaw ?? (stage.solid ? { close: 4, wide: -9, follow: -4, through: 0 }[v.why] : stage.tilt ? { close: -4, wide: 8, follow: 5, through: 0 }[v.why] : 0), pitch: v.pitch ?? (stage.tilt && v.why !== "through" ? 3 : 0), roll: v.roll ?? 0 }, v, v.why === "follow" ? t : Math.max(t, v.settle ?? t));
    }
    // 从一个画面走到另一个：远近按倍数走，平移跟着远近配合，要看的东西一直待在画面里；离得远就先退一点再过去
    function blend(a, b, k) {
      if (k <= 0) return a; if (k >= 1) return b;
      const r = b.W / a.W, L = Math.log(r), far = Math.hypot(b.x - a.x, b.y - a.y) / Math.max(a.W, b.W), hop = Math.log(Math.max(1, far * .8)) * Math.sin(Math.PI * k) ** 2;
      const w = Math.abs(L) < .02 ? k : (1 - r ** k) / (1 - r), m = { W: a.W * r ** k * Math.exp(hop), x: lerp(a.x, b.x, w), y: lerp(a.y, b.y, w), z: lerp(a.z, b.z, w) };
      for (const n of ["yaw", "pitch", "roll"]) m[n] = lerp(a[n], b[n], k); return m;
    }
    function planned() {
      if (plan) return plan; if (!views.length) { look("wide", "all", { fill: 1, at: 0 }); views[0].auto = true }
      views.forEach((v, i) => { const p = views[i - 1]; if (!p) { v.at ??= 0; v.take = 0; v.settle = v.at; return }
        const from = goal(p, v.at ?? p.at + p.hold), to = goal({ ...v, at: 1e9 }, v.at ?? p.at + p.hold + .8), far = Math.hypot(to.x - from.x, to.y - from.y) / Math.max(from.W, to.W) + Math.abs(Math.log(to.W / from.W)) * .75;
        v.take ??= clamp(.46 + .3 * far, .5, 1.25); v.at ??= p.at + p.hold + v.take; v.take = Math.min(v.take, v.at - p.at); v.settle = v.at; v.far = far;
        if (far > .5 && v.sound !== false) say("camera", v.at - v.take * .52, v, {}, swish) });
      return plan = views;
    }
    function raw(t) {
      const vs = planned(), from = i => i < vs.length ? i ? vs[i].at - vs[i].take : -1e9 : 1e9;
      const pull = (m, i) => stage.pull ? stage.pull(m, from(i), from(i + 1), t) : m;
      // 过渡走完时 blend 只取后一个镜头。每个平滑采样从最后一个已经到位的镜头算起。
      let start = 0;
      for (let i = 1; i < vs.length; i++) {
        const a = from(i); if (t <= a) break;
        if ((t - a) / vs[i].take >= 1) start = i;
      }
      let m = pull(goal(vs[start], t), start);
      for (let i = start + 1; i < vs.length; i++) {
        const a = from(i); if (t <= a) break;
        m = pull(blend(m, goal(vs[i], t), cam((t - a) / vs[i].take)), i);
      }
      return m;
    }
    // 起步和停下的折角磨圆，镜头速度不会突跳
    function view(t) {
      if (stage.free) return stage.free(t);
      const m = { x: 0, y: 0, z: 0, W: 0, yaw: 0, pitch: 0, roll: 0 }; let n = 0;
      for (let j = -3; j <= 3; j++) { const q = Math.exp(-j * j / 4), v = raw(Math.max(0, t + j * blur)); n += q; for (const k in m) m[k] += q * (k === "W" ? Math.log(v.W) : v[k]) }
      for (const k in m) m[k] /= n; m.W = Math.exp(m.W);
      for (const k of kicks) { const q = t - k.at; if (q > 0 && q < .5) m.y += k.amp * m.W * Math.exp(-11 * q) * Math.sin(26 * q) * up }
      return m;
    }
    const keys = () => new Set([...acts.map(a => a.key), ...custom.keys()]);
    Object.assign(api, {
      view, box: (spec, t) => stage.union(names(spec).map(k => boxOf(k, t))), shots: planned, acts, swing,
      render(t, inner) { api.last = [t, inner]; if (stage.fresh?.()) replan(); planned(); if (!told) { told = true; const list = api.sounds().filter(s => s.at < (global.DURATION ?? Infinity)); if (list.length) OilKit.events?.register({ id: "shots-" + (shots.count = (shots.count ?? 0) + 1), kind: "style-move", subject: "shots", layer: "authored", tStart: list[0].at, tEnd: list.at(-1).at, attributes: { sounds: list } }) } const put = q => { for (const h of hooks) h(q); for (const k of keys()) stage.apply(k, poseOf(k, q)) }; return stage.frame(t, q => { put(q); return view(q) }, inner, put) },
      // 音效单，直接写进 cues.json 的 events
      sounds() { planned(); return [...sounds, ...swish].map(({ kind, ...s }, i) => ({ id: kind + "-" + (i + 1), ...s, ...(s.sample && !s.sample.includes("/") ? { align: "attack" } : {}) })).sort((a, b) => a.at - b.at) },
      // 看片时自己报三件事：前后两镜没有东西接着、停太久没有新变化、主角不够大
      review(end = global.DURATION) {
        const out = [], vs = planned(), n = v => ({ close: "推近", wide: "拉远", follow: "跟着走", through: "穿过去" })[v.why];
        const inside = (b, m) => { const H = m.W / stage.aspect(), w = Math.min(b.x + b.w / 2, m.x + m.W / 2) - Math.max(b.x - b.w / 2, m.x - m.W / 2), h = Math.min(b.y + b.h / 2, m.y + H / 2) - Math.max(b.y - b.h / 2, m.y - H / 2); return w > 0 && h > 0 ? w * h / (b.w * b.h) : 0 };
        const pool = [...new Set([...keys(), ...vs.flatMap(v => v.keys ?? [])])];
        for (let i = 1; i < vs.length; i++) { const a = vs[i].at - vs[i].take, b = vs[i].at, N = 12;
          // 一路走过去，每一小段前后都要看得见同一样东西
          const seen = [...Array(N + 1)].map((_, j) => { const t = lerp(a, b, j / N), m = view(t); return new Set(pool.filter(k => poseOf(k, t).o > .2 && inside(boxOf(k, t), m) > .25)) });
          if (seen.some((s, j) => j && ![...s].some(k => seen[j - 1].has(k)))) out.push(`${a.toFixed(1)} 到 ${b.toFixed(1)} 秒${n(vs[i])}时，前后两个画面没有同一样东西，观众会断一下。留一样东西跟过去`) }
        const events = global.__OIL_EVENTS__, others = (Array.isArray(events) ? events : events?.events ?? []).filter(e => e.subject !== "shots").flatMap(e => [e.tStart, e.tEnd]);
        const busy = [...acts.flatMap(a => a.from === undefined ? [a.at] : [...Array(Math.ceil(a.at - a.from) + 1)].map((_, i) => Math.min(a.at, a.from + i))), ...others, ...vs.slice(1).flatMap(v => [v.at - v.take, v.at]), 0].filter(t => t <= end).sort((a, b) => a - b);
        busy.forEach((t, i) => { const next = busy[i + 1]; if (next !== undefined && next - t > 2) out.push(`${t.toFixed(1)} 到 ${next.toFixed(1)} 秒画面没有新变化，让主角再变一次，或者剪短`) });
        for (const v of vs) if (v.why === "close" && v.keys && typeof v.fill === "number" && v.fill < .4) out.push(`${v.at.toFixed(1)} 秒说要看清一处，主角只占画面 ${Math.round(v.fill * 100)}%，至少四成`);
        out.push(...stage.review?.(vs, api) ?? []); return out;
      },
    });
    OilKit.actor?.play({ stage, api, names, size, poseOf, boxOf, acts, custom, hooks, say, swing, touch: () => { order = null } });
    stage.attach?.(api); (global.__oilFilm ??= []).push(api);
    // 看片时要知道镜头动过没有：远近各是多少，左右走了几屏
    global.__oilLens ??= () => { const end = Number(global.DURATION) || 0, list = []; for (let t = 0; t <= end; t += .1) list.push(view(t)); const w = Math.min(...list.map(v => v.W)), far = k => Math.max(...list.map(v => v[k])) - Math.min(...list.map(v => v[k])); return { views: list.map(v => 1 / v.W), pan: Math.hypot(far("x"), far("y")) / w, shots: [] } };
    (global.__oilAsk ??= []).push(() => { try { return api.review() } catch (e) { return ["镜头检查没跑完：" + e.message] } });
    return api;
  }

  // ── 平面：world 是一块普通页面，里面的元素照常用 CSS 摆好
  shots.flat = (world, { bounds = false } = {}) => {
    world = typeof world === "string" ? document.querySelector(world) : world;
    if (!world) throw new Error("镜头工具找不到画布");
    const rests = new Map(), base = new Map(), W = () => innerWidth, H = () => innerHeight, wide = () => world.offsetWidth ?? world.clientWidth, tall = () => world.offsetHeight ?? world.clientHeight, drawn = e => typeof SVGElement !== "undefined" && e instanceof SVGElement && !!e.ownerSVGElement;
    world.style.transformOrigin = "0 0";
    const quiet = f => { const w = world.style.transform, old = [...base].map(([e]) => [e, e.style.transform]); world.style.transform = "none"; for (const [e, b] of base) e.style.transform = b.svg ? b.own : b.transform; try { return f() } finally { world.style.transform = w; for (const [e, v] of old) e.style.transform = v } };
    const measure = () => { const o = world.getBoundingClientRect(), z = o.width / wide() || 1; return e => { const b = e.getBoundingClientRect(); return { x: (b.x - o.x + b.width / 2) / z, y: (b.y - o.y + b.height / 2) / z, w: b.width / z, h: b.height / z } } };
    // SVG 里的东西：位移按它自己的单位算，绕着自己转，原来写的 transform 照样算数
    const svgBase = e => { const own = e.style.transform, box = quiet(() => { const c = getComputedStyle(e).transform, m = new DOMMatrix(c === "none" ? "" : c), b = e.getBBox(), k = e.parentNode.getScreenCTM?.(), z = (world.getBoundingClientRect().width / wide() || 1); return { m, b, unit: (k ? Math.hypot(k.a, k.b) : 1) / z || 1 } }); return { ...box, own, svg: true, transform: "", shadow: "", opacity: +getComputedStyle(e).opacity } };
    const origin = h => h ? `${50 + 50 * h[0]}% ${50 + 50 * h[1]}%` : "50% 50%";
    const f = {
      solid: false, up: -1, aspect: () => W() / H(), span: () => H() * (f.unit ?? 1), all: () => ({ x: wide() / 2, y: tall() / 2, w: wide(), h: tall() }), world, quiet, measure,
      items: s => s?.nodeType ? [s] : s?.el?.nodeType ? [s.el] : typeof s === "string" ? (s === "all" || world.matches(s) ? [world] : [...world.querySelectorAll(s)]) : Array.isArray(s) ? s.flatMap(f.items) : [], isPoint: d => !d.nodeType && !d.el && typeof d === "object" && !Array.isArray(d),
      rest: e => { if (!rests.has(e)) { const b = quiet(() => measure()(e)); if (!b.w || !b.h) throw new Error(`镜头工具量不到「${e.id || e.className || e.localName}」的大小，它还没显示出来。先让页面画出第一帧，再写镜头和动作`); rests.set(e, b) } return rests.get(e) },
      remeasure: () => rests.clear(),
      parent: e => { const p = e.parentElement; return !p || p === world || !world.contains(p) ? null : p },
      union: l => { const x0 = Math.min(...l.map(b => b.x - b.w / 2)), x1 = Math.max(...l.map(b => b.x + b.w / 2)), y0 = Math.min(...l.map(b => b.y - b.h / 2)), y1 = Math.max(...l.map(b => b.y + b.h / 2)); return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, w: x1 - x0, h: y1 - y0, z: 0 } },
      limit: m => { if (!bounds) return m; const w = wide(), h = tall(), A = W() / H(); m.W = Math.min(m.W, w, h * A); const a = m.W / 2, b = a / A; m.x = clamp(m.x, a, w - a); m.y = clamp(m.y, b, h - b); return m },
      apply(e, p) {
        if (!base.has(e) && drawn(e)) base.set(e, svgBase(e));
        if (!base.has(e)) { const c = getComputedStyle(e); base.set(e, { transform: e.style.transform, shadow: c.boxShadow === "none" ? "" : c.boxShadow, opacity: +c.opacity }) }
        const b = base.get(e), st = e.style, r = f.rest(e), n = v => +v.toFixed(3), still = !p.x && !p.y && !p.z && !p.rx && !p.ry && !p.rz && p.s * p.sx === 1 && p.s * p.sy === 1;
        st.visibility = p.o <= .004 ? "hidden" : ""; st.opacity = p.o * b.opacity >= .999 ? "" : n(p.o * b.opacity);
        if (b.svg) {
          const h = p.hinge ?? [0, 0], at = new DOMPoint(b.b.x + b.b.width * (.5 + h[0] / 2), b.b.y + b.b.height * (.5 + h[1] / 2)).matrixTransform(b.m), k = b.unit, m = b.m, z = Math.max(0, p.z) / k;
          st.transformBox = "view-box"; st.transformOrigin = "0 0";
          st.transform = still ? b.own : `translate(${n(at.x + p.x / k)}px,${n(at.y + p.y / k)}px) rotate(${n(p.rz)}deg) scale(${n(p.s * p.sx * Math.cos(p.ry / 57.2958))},${n(p.s * p.sy * Math.cos(p.rx / 57.2958))}) translate(${n(-at.x)}px,${n(-at.y)}px) matrix(${[m.a, m.b, m.c, m.d, m.e, m.f].map(v => +v.toFixed(5)).join(",")})`;
          if (e.dataset.shadow !== "none") st.filter = z > .6 ? `drop-shadow(${n(z * .2)}px ${n(z * .45)}px ${n(z * .3)}px rgba(15,23,42,.2))` : "";
          const c = p.clip?.some(Boolean) && p.clip; st.clipPath = c ? `inset(${c.map(v => n(v * 100) + "%").join(" ")}) fill-box` : ""; return;
        }
        // 转的时候近大远小，深度跟这样东西自己的大小走
        st.transformOrigin = origin(p.hinge); const deep = p.rx || p.ry ? `perspective(${Math.round(2.6 * Math.max(r.w, r.h))}px) ` : "";
        st.transform = still ? b.transform : `translate(${n(p.x)}px,${n(p.y)}px) ${deep}rotateX(${n(p.rx)}deg) rotateY(${n(p.ry)}deg) rotate(${n(p.rz)}deg) scale(${n(p.s * p.sx)},${n(p.s * p.sy)}) ${b.transform}`;
        // 主灯在左上。贴着时影子小而实，抬起来又大又软
        const z = Math.max(0, p.z) / (p.s || 1); if (e.localName === "svg") { st.filter = z > .6 && e.dataset.shadow !== "none" ? `drop-shadow(${n(z * .2)}px ${n(z * .45)}px ${n(z * .3)}px rgba(15,23,42,.22))` : "" } else st.boxShadow = z > .6 && e.dataset.shadow !== "none" ? [b.shadow, `${n(z * .22)}px ${n(z * .5)}px ${n(z * .9)}px rgba(15,23,42,${n(.2 * clamp(z / 30))})`].filter(Boolean).join(",") : b.shadow;
        const c = p.clip?.some(Boolean) && p.clip; st.clipPath = c ? `inset(${c.map(v => n(v * 100) + "%").join(" ")})` : "";
      },
      frame(t, pose, inner) { world.style.transform = "none"; const v = pose(t), z = W() / v.W, wait = inner?.(t); world.style.transform = `translate(${(W() / 2 - v.x * z).toFixed(2)}px,${(H() / 2 - v.y * z).toFixed(2)}px) scale(${z.toFixed(5)})${v.roll ? ` rotate(${v.roll}deg)` : ""}`; return wait?.then ? wait.then(() => v) : v },
      // 关键的字：到位以后够不够大，有没有被别的东西压住
      review(vs, api) { const out = [], was = api.last;
        for (const v of vs) { const t = v.at + Math.min(.5, v.hold / 2), m = api.view(t); for (const e of (v.keys ?? []).flatMap(k => [k, ...k.querySelectorAll("[data-key]")]).filter(e => e.matches("[data-key]"))) {
          const px = parseFloat(getComputedStyle(e).fontSize) * W() / m.W / Math.min(W() / 1920, H() / 1080), say = e.textContent.trim().slice(0, 10); if (px < 34) out.push(`${t.toFixed(1)} 秒「${say}」在画面上只有 ${Math.round(px)} 像素高，手机上看不清，推近一点或放大`);
          api.render(t); const b = e.getBoundingClientRect(), hit = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2); if (hit && b.width && !e.contains(hit) && !hit.contains(e)) out.push(`${t.toFixed(1)} 秒「${say}」被别的东西挡住了`) } } if (was) api.render(...was); return out },
    };
    return f;
  };

  // ── 风格自己的舞台：S.sheet、S.desktop、S.device 这些返回的东西。里面的东西由风格的动作带着走，镜头要问它此刻在哪
  shots.host = (D, { bounds } = {}) => {
    const turn = D.el.style.transformOrigin, f = shots.flat(D.el, { bounds: bounds ?? !D.drive }), seen = new Map(), STEP = 1 / 30, play = t => { const w = D.el.style.transform; if (!D.drive) D.el.style.transform = "none"; try { return (D.play ?? D.render)(t) } finally { D.el.style.transform = w } }, rest = f.rest, items = f.items, frame = f.frame, limit = f.limit, apply = f.apply; if (D.drive) D.el.style.transformOrigin = turn;
    let asking = false, ready = false, begun = false, room = null, memo = new Map(), held = new Map();
    const calm = () => document.readyState === "complete" && document.fonts.status === "loaded" && [...document.images].every(i => i.complete), probe = (e, t) => { asking = true; try { play(t); return f.quiet(() => f.measure()(e)) } finally { asking = false } };
    // 开头还没露面的，往后找它第一次有大小的时候
    const first = e => { let b; for (let t = 0; t < (Number(global.DURATION) || 20); t += .2) { b = probe(e, t); if (b.w && b.h) return b } return b };
    const end = () => Number(global.DURATION) || 20, slot = (e, i) => { let l = seen.get(e); if (!l) seen.set(e, l = new Map());
      if (!l.has(i)) if (D.drive) for (let k = 0; k <= Math.ceil(end() / STEP) + 1; k++) l.set(k, probe(e, k * STEP)); else l.set(i, probe(e, i * STEP));
      let b = l.get(i) ?? l.get(l.size - 1); if (!b.w || !b.h) b = first(e); return b };
    return Object.assign(f, {
      thick: e => !!D.thick?.has(e), apply: (e, p) => D.thick?.has(e) ? D.thick.set(e, p) : apply(e, p),
      whole: 1, tilt: !!D.tilt, span: () => D.height ?? D.H ?? innerHeight,
      items: s => { if (typeof s === "string") { const own = D.windows?.get?.(s)?.el ?? D.rows?.get?.(s)?.b; if (own) return [own] } return Array.isArray(s) ? s.flatMap(f.items) : items(s) },
      rest: e => { if (D.thick?.has(e)) { const b = OilKit.acting.within(D.el)(e); return { x: b.x + b.w / 2, y: b.y + b.h / 2, w: b.w, h: b.h } } if (!begun) { begun = true; asking = true; try { play(0) } catch { /* 舞台上还没东西 */ } finally { asking = false } } const b = f.quiet(() => f.measure()(e)); if (!b.w || !b.h) { const late = first(e); if (late?.w && late.h) { held.set(e, late); return late } } return held.get(e) ?? (b.w && b.h ? (held.set(e, b), b) : rest(e)) },
      where: (e, t) => { if (e === D.el) return f.all(); const q = Math.min(Math.max(0, t), end()) / STEP, i = Math.floor(q + 1e-6), k = q - i, a = slot(e, i); if (k < 1e-3) return a; const b = slot(e, i + 1); return { x: lerp(a.x, b.x, k), y: lerp(a.y, b.y, k), w: lerp(a.w, b.w, k), h: lerp(a.h, b.h, k) } },
      // 字幕和人像占着的地方让出来
      limit: (m, v, t) => { if (D.thick && v?.pitch) m = D.thick.frame(m, v, (v.keys ?? [D.el]).map(k => [k, D.film.box(k, t)]), t); if (D.clearing && v?.fill !== "cover") { room ??= D.clearing(); const w = room[2] - room[0], h = room[3] - room[1]; if (w < .999 || h < .999) { m.W /= Math.min(w, h); m.x -= ((room[0] + room[2]) / 2 - .5) * m.W; m.y -= ((room[1] + room[3]) / 2 - .5) * m.W / f.aspect() } } return limit(m, v) },
      fresh: () => { if (asking) return false; const again = D.thick?.plan(); if (ready && !again) return false; ready = calm(); held.clear(); seen.clear(); memo.clear(); room = null; begun = false; return true },
      pull: D.pull && ((m, a, b, t) => D.pull(m, a, b, t)),
      attach: api => (D.film = api, D.drive)?.(t => { if (asking) return null; if (!memo.has(t)) { if (memo.size > 4000) memo.clear(); memo.set(t, api.view(t)) } return memo.get(t) }),
      frame: (t, pose, inner, put) => { D.thick?.use(put); if (!D.drive) return frame(t, pose, q => { const a = D.render(q), b = inner?.(q); return a?.then ? a : b }); const v = pose(t), a = D.render(t), b = inner?.(t); return a?.then ? a.then(() => v) : b?.then ? b.then(() => v) : v },
    });
  };
  // 给什么都能接：选择器、元素、风格的舞台、立体场景。什么都不给就自己找
  shots.stage = (s, o = {}) => {
    if (s?.frame && s.rest) return s;
    if (s?.el?.nodeType && typeof s.render === "function") return shots.host(s, o);
    if (s === undefined && !(s = document.querySelector("#world"))) {
      s = document.createElement("div"); s.id = "world"; s.style.cssText = "position:absolute;left:0;top:0;width:100vw;height:100vh";
      s.append(...[...document.body.childNodes].filter(n => !(n.nodeType === 1 && (/^(script|style|link|template)$/.test(n.localName) || n.matches("[data-oil-overlay],[data-talk],[data-role=subtitle]"))))); document.body.prepend(s);
    }
    const e = typeof s === "string" ? document.querySelector(s) : s; if (!e?.nodeType) throw new Error(`镜头工具找不到画布 ${s}。写 OilKit.shots("#world")，或者把风格给的舞台交给它`);
    // 画布正好一屏，镜头就不照到边外面
    const w = e.offsetWidth ?? e.clientWidth, h = e.offsetHeight ?? e.clientHeight; return shots.flat(e, { bounds: o.bounds ?? (w <= innerWidth * 1.02 && h <= innerHeight * 1.02) });
  };
  OilKit.shots = shots;
  // 立体场景用到才载入
  OilKit.depth = async (paper, o) => (await import("/__kit__/depth.js")).depth(paper, o);
  OilKit.real = async o => { const m = await import("/__kit__/real.js"); return Object.assign(await m.real(o), { pen: m.pen, material: m.material, slab: m.slab, sketch: m.sketch, texture: m.texture }) };
})(window);
