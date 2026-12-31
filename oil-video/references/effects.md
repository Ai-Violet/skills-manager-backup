# 路径、镜头与合成

配合[第一镜起步卡](api-cheatsheet.md)使用。世界相机见[交互手册](interaction.md)，语义画布先读[覆盖声明](troubleshooting.md)。

## 时间、路径与快门

- **时间与缓动（`motion-kit.js`）**
  - `local(t, start, end)` → 归一化进度 `[0, 1]`；`lerp(a, b, u)`、`clamp(v, a, b)`
  - `ease`: **`studioWhip`**、`snappyGlide`（起步最快，只给被推开的次要物件）、**`handPull`**（手部动作）、**`openUp`**（点开后展开）、**`expoOut`**、**`expoInOut`**、`aeWhip`、`aeSnap`、`crispStop`、`snapCut`、`whipOut`、`lnLerp(a, b, u)`、`springOnce(u, overshoot)`
  - `optics.rackFocus(t,start,dur,opts)`、`optics.shutterBlurCanvas(ctx, drawFn, dxOrVx, dyOrVy, { velocity: true, maxPx: 42, taps: 11 })`
  - `living`: `wavePath(t, w, h, opts)`、`stepNumber(t, start, dur, steps)`、`typeChars(str, t, start, cps)`、`pulse(t, period, phase)`

### 连续运动与交接

- `OilKit.path.sample(points,u,opts)` 与 `reveal` 同形，也可从 `mechanics.path` 调用。点为 `{x,y}` 或数对。默认 `by:"arc"` 按弧长，`"x"` 要求横坐标严格单调，`"index"` 按段。平滑曲线用 `smooth:true`，弧长用分段近似，刻意逐点才设 `step:true`。
- `const p=OilKit.path.reveal(data,u,{by:"x",smooth:true})`。按 `p.points` 绘线并闭合到基线填色，笔尖和读数复用 `p.x,p.y`，`tx,ty` 为单位切线，另有 `angleDeg,segIndex`。
- `OilKit.exposure(project,t,{fps:60,shutterRatio:0.5,cuts:[2],maxPx:24})`。project 返回屏幕像素坐标或直接传每秒像素速度。用 `length,angleDeg,start,end` 做局部曝光，硬切点或零快门清零。景深独立用 `rackFocus`。平面字可关闭曝光。

## 侧倾与层叠

- **立体侧倾与 Z 轴叠卡（先加载 `motion-kit.js`，再加载 `canvas-kit.js` 与 `mechanics.js`）**
  - **立体侧倾与呼吸（`OilKit.canvas` / `OilKit.mechanics` 共享）**：`studioTilt({ enter, exit, yaw=0, pitch=0, roll=0, timing="symmetric"|"snap"|"settle" })` 返回确定性单侧 3D 侧倾采样函数（精密操作区间归 `0°`）；`cameraDrift(t, { amp=1, x, y, zoom, yaw, pitch, roll, duration, loop })` 返回多频轻呼吸增量；`applyStudioTilt(el, pose, perspectivePx=1400)` 三轴 `<=0.02°` 自动退回 `none` 纯 2D（建议挂独立包裹层）。
  - **3D Z 轴渐暗叠卡**：`mechanics.layoutZStackDeck(cards, progress01, { x=0, y=0, stepX=52, stepY=-46, depth=85, yaw=6, perspective=1400, stage })` 原地排布卡片 Z 轴斜向纵深与渐暗（`brightness 1 → 0.45`），并返回精确右缘标注起点 `{ anchorX, anchorY }`。
  - `mechanics.renderCrtSnap(overlayEl, u, { glowColor="#60A5FA", coreColor="#FFFFFF", bgColor="#000000" })`（确定性双层径向辉光 CRT 闪断，0.02..0.98 零死黑）、`mechanics.renderKineticWordStack(rowEls, u, { activeIndex=1, activeColor="#C4FF00", inactiveOpacity=0.20, punchScale=1.04 })`（自动压暗非激活行）、`mechanics.renderWaveBars(barEls, t, { energy=0.85, baseHeight=0.14, color, activeColor, seed=1 })`、`mechanics.createPaperGrainOverlay(host, { opacity=0.045, scale=1, seed=7 })`（确定性印刷哑光颗粒叠层）
  - `mechanics.createAudioFlex(envJson, { hz = 6.5, damping = 0.62, start = 0 }).at(t)` → 确定性音频频段阻尼振子，按绝对时间返回无量纲有符号微响应（100% 按需调用）

## 像素合成与遮罩

- `craft.createAdaptiveShutter(w,h,scale)(ctx,t,{project,cuts,fps,shutter,maxSamples},paintFn)`、`craft.meshwarp(ctx, tex, warpFn, opts)`、`craft.risoOffset(t, hits, opts)`、`craft.renderSoftPulseWave(ctx, samples, { x, y, width, height, baseline, lineWidth: 1.5, color, gain: 1, fade: 0.14 })`（单条无填充 `1.5px` 精细声波，`tanh` 软限幅防削顶 + 两端余弦渐隐回水平基线）
- `craft` 像素/掩码级物理合成（100% 按需调用，零外部依赖，首尾 `u<=0`/`u>=1` 精确原样透传）：`coarseCut(ctx, srcA, srcB, u, { origin, maxCell=48, peak=0.42 })`、`advancingMatte(ctx, srcA, srcB, u, { orderField, cell=12, jitter=0.08, softness=0.04, edgeWidth=0.05, accentColor=null, seed=7 })`、`seamSplit(ctx, srcA, srcB, u, { pivot=0.5, axis="x", bend=0.25, gapPx=0 })`、`movingBands(ctx, srcA, srcB, u, { cuts, order, lag=0.4, blurPx=18, direction=-1, axis="x" })`、`contactSpill(ctx, baseSrc, maskSrc, { color=[255,255,255], radius=36, gain=0.75 })`

## 切点与投影

- **切点几何与投影排布数学（`stage-math.js`，双端共享，浏览器挂载 `OilKit.stage`）**
  - `fitPose(localPts, screenPts)` → 最小二乘 2D 相似变换 `{ x, y, scale, angleRad, residualPx, apply(pt), inverse(pt) }`
  - `checkHandoff(outgoingFn, incomingFn, cutSec, { fps = 60 })` → 切点位置误差 `maxPx` 与速度跳变 `maxVelocityChangePxPerFrame`
  - `rowOffsets(edges, minGap, { center = null, limits = null })` → 按投影后真实边缘区间 `[left, right]` 求最小二乘防撞偏移量（总跨度超限时抛 `RangeError`）
  - `contourQuery(shape)` → 输入闭合多边形点列 `[{x,y},...]` 或掩码 `{ data, width, height, threshold }`，提供 `xBoundsAtY(y)`、`xBoundsInBand(y0, y1)`、`freeSpansInBand(y0, y1, { bounds, pad })`（中英文沿边绕排/机械间隙查询）与 `nearestEdge({x, y})`

## 景深、照片墙与变速

- **可选电影镜头光学与高密度合成（`optics.js`，挂载 `OilKit.optics`，默认零叠加、确定性无随机）**
  - `optics.applyCameraLens(el, { perspective=1200, rx=0, ry=0, rz=0, tx=0, ty=0, scale=1, dofPx=0, focusX=0.5, focusY=0.5, focusRadius=0.25, halation=0, subpixel=0, grain=0, seed=1 })` → 无旋转时仅应用纯 2D `translate`/`scale` 避免 3D 重采样变糊；倾斜时加 `perspective` 与 3D 旋转；**可读文字/UI 保持 `dofPx: 0, halation: 0`**（仅无字背景标 `data-blur-ok="backdrop"` 可开景深/辉光），返回 `reset()`
  - `optics.drawPhotoWall(ctx, images, t, { cols=8, rows=5, w, h, zoom=1, panX=0, panY=0, heroIndex, gapPx=0, tiltDeg=0, vignette=0.22, borderRadius=0, cover=true })` → 60fps 高密度照片墙拉远/推入渲染（参数可传常数或 `t` 的函数）
  - `optics.speedRamp(t, [{ from, to, speed, ease? }, ...])` → 解析积分平滑变速时间映射，返回 `{ time, speed, progress }`，支持负速与乱序零误差回采
  - `optics.slowMoBeat(t, center, radius=0.6, strength=0.75)`（或传不重叠区间数组）→ 中心减速至 `1-k`、区间端点 `center ± radius` 累积位移严格归零的不跑拍局部慢放公式

## 自己拼一个真材质的物件

要一样像真的物件、又没有生图工具时，用 `OilKit.solid`，几块简单形状加真的光和材质，渲成一张透明底的图，摆法和图片一样。所有风格都能用，不用装别的软件。

```js
const D = OilKit.solid(document.body, {x:300, y:200, w:320, h:260})   // 位置和大小按像素
D.add("taper", {size:[.34, .66, .43], at:[0, .33, 0], color:"#fbfaf7", material:"plastic"})   // 下半径、高、上半径
D.add("rod", {size:[.36, .02], at:[0, .66, 0], color:"#4a2512", material:"lacquer"})           // 半径、高
D.tube([[.38,.54,0], [.62,.56,0], [.66,.34,0], [.36,.2,0]], {r:.045, color:"#fbfaf7", material:"plastic"})   // 几个点连成弯管
D.camera({from:[1.6, 1.9, 4.6], to:[0, .34, 0], zoom:17}); D.render()
```

形状还有 `ball` 半径、`block` 宽高深、`stick` 从 `from` 到 `to`、`cone` 两头圆的筒。材质有 `clay` `plastic` `lacquer` `wood` `metal` `iron` `chrome` `gold` `paper` `stone`。`turn` 转角度，`warm:{at,r}` 让一处发热。每帧都叫 `D.render()`，没变就不重算，挪位置用 CSS。整屏一帧约十分之一秒，可以逐帧动；没有显卡会自动降档，一帧一两秒。最多两百块。

## WebGL 与转场导演

使用 WebGL 时单独加载 `<script src="/__kit__/webgl-bridge.js"></script>`。

- **可选同步 WebGL 空间桥（`webgl-bridge.js`，挂载 `OilKit.webgl`，零外部依赖）**
  - `OilKit.webgl.createStage(canvas, { width, height, fovDeg=42, near=0.1, far=200, clearColor=[0,0,0,0] })` → 返回 `{ gl, projectionMatrix, viewMatrix, setCamera({pos,target,up,fovDeg}), worldToScreen([x,y,z]), clear(), drawSurface({positions,normals,color,light,depthWrite}), dispose() }`（无 WebGL 时返回 `{ supported: false, reason }` 显式降级）
- **声明式转场导演（`transitions.js`，可选原语，亦可与 `createWorldCamera` 单世界漫游混用）**
  - `transitions.director({ scenes: [{ id, el, start, end, render(lt) }], transitions: [{ from, to, at, type, dur, ... }] })`
  - `type` 可选（两幕都加 `class="oil-scene"`）：**`coupledPush`**（`0.38s`，两幕同步推移）、`whipPan`（`0.32s`）、`slidePush`（`0.36s`）、`matchMorph`（`0.56s`）、`portalPush`（`0.62s`）、`focalRelay`（`0.38s`，旧字先被盖住，新字再对上焦）、`irisReveal`、`polarityCut`；另提供 **`transitions.crossWipeText(elOut, elIn, u, { dy: 14 })`**（旁注换字）
  - 点图放大用 `matchMorph`，`anchorA`、`anchorB` 指同一主体的两处位置。主图始终在最前，只改裁口不拉伸，旁文随后接上。目标更小时自动反向缩回。主体别再写自己的入场。
  - 推近用 `portalPush`，`targetRect` 传入口元素或矩形，关键内容偏一侧时加 `focal:[0.5,0.3]`。只用于入口里本来就看得见下一幕的场合。两页无关时换 `coupledPush` 或顺势切，关键内容会被裁掉时改用 `matchMorph`。
  - 同一定位舞台的两幕可用 `OilKit.transitions.tileSweep(elA, elB, t, cutT, dur = 0.56, opts = {})`，或在导演中写 `{from:"a",to:"b",at:1,type:"tileSweep"}` 并平铺选项。时长 0.48–0.90 秒，窗口关于切点对称，须完整落在片内且不重叠。先逐格盖满，再同序退开。默认 `pattern:"diagonal"`，也可选 `left-right`、`right-left`、`top-bottom`、`radial`。`stagger` 默认 0.55，可用 0.40–0.60。横屏、四比三、竖屏默认分别为 10×6、8×6、6×10，`cols` 与 `rows` 成对给出，各为 4–16 的整数，总数最多 120。
  - 默认从下一幕的底色与字色取三档，不用传颜色。显式指定优先，`palette` 只接受两到三个互异的不透明 `#RRGGBB`，BT.709 亮度极差至少 24。也可单给 `color` 作基色。常驻字幕置于遮幕层级 4 之上。导演可建议一声 `silk-swipe`，用 `audio:false` 关闭。
  - 初始化时仅登记一次 `OilKit.events.register({id:"chapter-ab",kind:"transition",subject:"board",layer:"authored",tStart:0.72,peak:1,tEnd:1.28,attributes:{type:"tileSweep"}})`。导演探针不代替事件。独立调用须采到窗外或调用 `OilKit.transitions.disposeTileSweep(stage)`，停用导演时调用 `directorInstance.dispose()`。不声明空白帧，交接前后在未被遮住的稳定画面核验主体变化。

## 按两镜的关系选过场

先说清上一镜和下一镜是什么关系，再选名字。说不出关系，就顺势切，或用上面的导演转场。淡入淡出留到最后。

| 两镜的关系 | 过场 | 观众看到 | 别用在 |
| --- | --- | --- | --- |
| 例子到整体 | `pullback` 退一步 | 整屏往后退，原来是新画面里的一格 | 新画面没有放得下它的格子 |
| 回头看另一面 | `flyby` 扑面而过 | 主角擦着镜头过去，新主角从身后落到位 | 主角是一长句话 |
| 因为这个，所以那个 | `sling` 拉满弓 | 主角被拽住、停一下、射进下一幕撞停 | 没有因果，或正说到要紧的字 |
| 不是那样，是这样 | `slice` 一刀两断 | 划一道，静一下，旧画面才错开 | 只是换话题 |
| 这一条推翻那一条 | `slam` 砸翻 | 主角砸下，旧画面被震翻 | 安静的内容 |
| 同一样东西换了处境 | `yank` 抽桌布 | 东西留在原地，周围全换了 | 两镜没有同一样东西 |
| 很多归成一个 | `implode` 攒成一点 | 四周卷进主角，静一下再打开 | 旧画面只有一两样东西 |

```js
OilKit.cuts.sling(sceneA, sceneB, t, {from:".spoon", to:".cup", at:9.85});
OilKit.cuts.beats("sling", {at:9.85});                        // 各重音的绝对秒数，给拟音对点
```

- `at` 是最重的一下，对口播重音。位置、方向、尺寸和底色都从两幕量取，方向不合意才给 `dir`。两幕须在同一定位舞台，过场期间由它控制显隐，主角别再写自己的入场。
- 换幕时一直不动的背景和边栏加 `data-cut-stay`。用了风格包的，由它决定哪些过场能用，见[风格协议](style-spec.md)。
- 一条片里同一个过场只用一次。`slam`、`flyby`、`implode` 较重，一分钟内合计不超过两次。细读段后面接安静的一镜。

## 实景媒体与口播

- **实景素材、焦点取样与口播时间轴（`media-kit.js`）**
  - `media.describeAsset(asset)`（缺深度图显式 `depthMode: "none"`）、`media.fitFocal(asset, boxW, boxH, { focal, mode="cover", zoom=1, safeRect })`（跨 `16:9`/`3:4`/`9:16`/`1:1` 换画幅保主体焦点不裁切）
  - `media.mediaTimeAt(t, [{ from, srcIn, rate, srcOut, loop }])`、`media.continueSegments(prevSegs, atT, nextRate)`
  - `media.syncVideo(videoEl, srcTime, { active })`（供 `dom-render.mjs` 离线帧精准 `seeked` 同步）
  - `media.applyROI(mediaEl, { x, y, w, h, unit }, boxW, boxH, { progress, maxScale })`、`media.applyBackdrop(el, { dim, blurPx, scale })`、`media.applyBrushHighlight(el, progress01, { color })`、`media.applySplitLayout(container, explainEl, evidenceEl, { axis, ratio, gap, pad, progress })`、`media.applySpotlight(el, rect, { dim, radius })`、`media.applyFrost(el, active01, { theme, blurPx })`
  - `voice.createCueClock(timingJson)` → `.cue(segId, idx)`、`.segment(segId)`、`.activeLine(t)`
