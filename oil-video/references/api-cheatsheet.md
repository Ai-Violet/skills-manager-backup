# 起步卡

回到[主流程](../SKILL.md)。在 Skill 目录执行命令，`PROJ` 指向工程目录。

## 一个页面就是一条片子

```bash
node kit/oil.mjs new "$PROJ"        # 照 导演.md 搭，默认是平面的无边画布。套风格加 --style 编号，用户点名要 3D 加 --place wall
```

分镜抄在注释里，打开就能改。`cues.json` 会自己跟着动作重排，直到你手改它。

页面只要给出两样东西：`window.DURATION` 是总秒数，`window.renderAt(t)` 把画面摆成第 `t` 秒的样子。HTML、SVG、Canvas、WebGL、照片、视频都行。
`t` 是绝对秒数。跳到同一时刻应得到同一帧，不能依赖上一帧、计时器或随机数。

```js
const F = OilKit.shots("#world")
F.flip("#hero", {at:.4}); F.close("#hero", {at:0, fill:.7}); F.wide({at:2})
F.each(t => { price.textContent = Math.round(80 * OilKit.clamp(t - 1)) })   // 自己写的变化放这里
window.renderAt = t => F.render(t)
```

每一帧都能同步画完的页面，加一行 `window.renderAt.oilSynchronous = true`，出片快一些。
默认舞台尺寸（`--ratio`，单位为像素）为 16:9 1920×1080、9:16 1080×1920、3:4 1080×1440、4:3 1440×1080、4:5 1080×1350、1:1 1080×1080。
用异步回调、画布或视频更新画面时别加。见[出片耗时与同帧核对](render-performance.md)。

## 先写节奏，画面和声音都照它走

```js
const R = OilKit.rhythm({bpm:104})
const ask = R.line("ask", "~..:. !' ----")
const end = R.line("end", "**** # -----")
// ask.sweep 起手，ask.tapped(t) 敲了几下，ask.hit 重落，ask.rest 停住
// end.shown(t) 出了几个词，end.land 落定
```

一个记号占半拍：`~` 轻扫，`.` 轻敲，`:` 连敲两下，`o` 中，`!` 重，`'` 尾音，`*` 逐词，`#` 落定，`-` 空，`_` 全静，连配乐也停。
各行自动接上。跟人声用 `{hit:秒}` 把重的一下钉在关键词上，见[怎么排](craft-and-flow.md)。

跑 `node kit/oil.mjs cues "$PROJ"`。有节奏谱就照谱排，否则保留动作自带的声音，按点击、拖放等动作补漏。自写动作可标 `data-oil-action="click" data-start="1.2"`（秒）。已有手写清单会保留。手写一声可以这样写。

```json
{"duration":2.4,"events":[{"id":"tap","at":1.5,"sample":"card-land","align":"attack"}]}
```

要配乐，先写 `{"music":{"track":"flow-test","peakAt":6.2,"stopAt":5.4}}`。`peakAt` 是画面最高潮那一秒，配乐自己对上，`stopAt` 是突然安静的那一下。要卡拍子就用 `audio beats` 量出拍速和第一拍，填进 `bpm` 和 `from`。
音效查 `node kit/oil.mjs audio search`，配乐查 `node kit/oil.mjs audio music-search`，见[声音参数](troubleshooting.md)。

## 试一段，出成片

```bash
node kit/oil.mjs look "$PROJ" --range 1..2.4
node kit/oil.mjs deliver "$PROJ" --ratio 16:9
```

有口播时两条都加 `--vo "$PROJ/voice.wav"`。动作不顺就读[看片与修动效](debugging.md)。

- [镜头、动作和画好的物件](shots.md)
- [立体场景：光、机位、造型、零件](solid.md)
- [快门、合成、过场与实景素材](effects.md)
- [光标叼走、甩开、点一下东西，窗口、打字与画布](interaction.md)
- [口播时序与原声](talking-head.md)
- [Canvas 覆盖声明、底层命令与排障](troubleshooting.md)（写 Canvas 前先读）
