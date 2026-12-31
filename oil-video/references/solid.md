# 立体场景

回到[主流程](../SKILL.md)。用户点名要 3D 才整条用它，默认是平面的无边画布。在 `导演.md` 写一行 `演法：立体，用户点名要 3D`，`new` 就会搭好一个，动作和镜头的写法见[镜头和动作](shots.md)。光、影子、景深、光晕、动态模糊、配乐和出片都接好了。**造型放手做**：会建模就自己从头建，不用迁就现成的零件。

```js
const R = await OilKit.real({place:"desk", light:"night", color:"#a8663f", wall:"#5f8f8a"}), F = OilKit.shots(R), {parts, pen, THREE, material} = R   // 写在 <script type="module"> 里
const kettle = new THREE.Group(), body = new THREE.Mesh(new THREE.SphereGeometry(.4, 48, 32), material.ceramic("#e9634a"))   // 自己建，y 向上，正面朝 z
body.castShadow = body.receiveShadow = true; kettle.add(body)
R.add("kettle", kettle, {x:.3, z:.3})                                     // 自己站到桌面上，动作、镜头都认得它了
R.add("lamp", await R.model("台灯", {h:.9}), {x:-1, z:-.2})
R.glow("lamp", t => ({power:t > 2 ? 1.4 : .3, color:"#ffb45e"}), {shadow:true})   // 真的照亮旁边，自带光晕
F.drop("kettle", {at:.5, weight:1}); F.close("kettle", {at:0, fill:.6}); F.wide(["kettle", "lamp"], {at:2})
R.light("evening", {at:3, take:.6})                                       // 天色、窗外、灯一起变
F.say("水开了，**他还没回来**", {at:3.4})
```

## 场地、光和机位

- `place`：`desk` 一张桌子，后面隔一段是墙；`wall` 墙面；`dark` 地面连着弯上去的背景。`y` 向上，`z` 朝镜头，一样东西约 1 高。
- `light`：`day` `evening` `night` `studio`。**先选这个，夜里也看得清主角。** 细调写 `R.light(t => ({from:[-.5, .6, .6], power, color, sky, fill, glow}))`，没写的沿用选的那种。真要全黑，把后面几个亮度都写 0。彩色灯会往白里收，想看清颜色就给东西上色。
- 墙用 `wall`，桌面或背景用 `color`，表面用 `top`：`wood` `cloth` `plain`。
- 镜头写 `F.close` 那几样，每一镜可以加 `yaw` `pitch`：`pitch:60` 是从上往下看，`pitch:-8` 是贴着桌面。想整条自己写机位，用 `R.camera(t => ({eye:[x, y, z], aim:[x, y, z]}))`，动作和声音照旧。
- 位置：不写 `y` 就站在桌面或地上，`on:"shelf"` 站到另一样上面，`on:"wall"` 挂到后面的墙上，`front:"radio"` 贴在它正面、跟着它动。`lean` 是往后靠多少度，90 是躺平。

## 画面怎样才不单薄

拍之前对一遍，缺了就补：

- **前、中、后都有东西**。主角后面看得出这是谁的房间、几点钟：窗、画、架子、半截家具，虚掉也行。近处可以有一样东西挡住一角。
- **冷暖两种光**。四周冷，主角旁边一盏暖灯，或者反过来。画面里看得见那盏灯。
- **至少三种材质**：`material` 有 `wood` `cloth` `ceramic` `plastic` `rubber` `brass` `steel` `glass` `leaf` `lit`。全是塑料就像玩具。
- **主角有小细节**：缝、螺丝、包边、褶子、贴纸。圆角别一样大。主角的面数和零件数至少是旁边的三倍。
- **东西会弯、会鼓、会压扁**，不长脸也演得出心情。
- **机位有变化**：先贴近只露一角，再一把退开，才有“原来是这样”。

## 声音每条都要有

配乐 `new` 已经选好，会对上高潮。用 `F` 做的动作自己带声音。**自己写的动画没有声音**，每一下落地、按下、亮起补一行 `F.sound(1.2, "wood-set")`，名字用 `node kit/oil.mjs audio search` 找。

## 现成的，赶时间或不会建模再用

`R.model("手机", {w, h, color})`：手机、电脑、杯子、台灯、钟、书、箱子、门、钥匙、硬币、信封、照片、文档、锁、电池、相机、日历、房子、车、绿植、铅笔、耳机、包、垃圾桶、充电器、枕头。当配角正好，当主角就太普通了。

会动的地方写 `R.bend(名字, t => ({…}))`：箱子、门、书、电脑、信封、锁、垃圾桶 `open`，钟 `h` `m`，台灯 `on`，房子 `lit`，电池 `level`，车 `roll`，绿植 `sway` `droop`。手机和电脑写 `screen:(g, t) => …` 画屏幕。

| 要做 | 零件 | `R.bend` |
| --- | --- | --- |
| 枕头、靠垫、面包 | `cushion(w, h, {d, color})` | `puff` 鼓，`press:[x, y, .5]` 压出一个坑 |
| 被子、桌布、旗 | `cloth(w, h, {d, color, quilt:5, folds, stripe})` | `puff` 呼吸，`bump:[x, y, 高]` 底下拱起来，`wave` 加 `t` 飘 |
| 海、草浪、云 | `waves(w, {h, d, layers, colors})` | `t` 必写，`high` 浪多高，`rise` 从 0 涨到 1 |
| 机器 | `shell(w, h, {d, color, vents})` `screen(w, h, (g, t) => …)` `button(r)` `slot(w)` | 按钮 `press` `lit`，出口 `roll` |
| 会弯的一根 | `tube(r, h, {color, stripe})` | `x` `y` 弯几度，`tall` 伸缩 |
| 房间 | `window(w, h, {curtain})` `frame(w, h, 画)` `shelf(w)` `plinth({r, h})` `cord([[x, y, z], …])` | |
| 纸 | `card` `paper` `tape` `print` | |

屏幕和卡片用同一支笔：`g => pen.text(g, "标题", 0, 0, .2)`，原点在中心，`y` 向下。照片和抠好的图用 `R.picture(地址, {w, border})`。

机器吐出一张纸：壳、屏幕、按钮、出口叠起来，纸先藏在壳里。

```js
R.add("box", parts.shell(1.8, 1, {d:.5, color:"#e0a24a", vents:4}), {on:"wall", x:0, y:.6})
R.add("face", parts.screen(1, .42, (g, t) => pen.text(g, "取号 " + (12 + (t > 1)), 0, 0, .18, {color:"#ffe2a6"})), {front:"box", x:-.2, y:.12})
R.add("go", parts.button(.1), {front:"box", x:.62, y:.12}); R.add("mouth", parts.slot(1), {front:"box", x:-.2, y:-.33, z:-.1})
R.add("ticket", parts.card(.8, .6, g => pen.text(g, "13", 0, 0, .34)), {on:"wall", x:-.2, y:-.12})
F.pose("ticket", () => ({z:.2})); F.draw("ticket", {at:1.7, from:"top", tug:false})     // 从壳里往下抽
R.bend("go", t => ({press:Math.max(0, 1 - Math.abs(t - 1) / .12)})); R.bend("mouth", t => ({roll:t * 300}))
```

M4 Pro 单路实测，起步桌面工程第一秒 1080p60 成片约 6 秒，加网页图层后可能要十几秒。见[立体画布直读](render-performance.md#立体画布直读)。先用 `look --range 0..2` 看一段。平面的片子有几秒非立体说不清，就另开一个工程做好，出成视频放进来。
