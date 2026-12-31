# 演示操作用的零件

回到[起步卡](api-cheatsheet.md)。只有画面里真的要演示操作时才读，别的片子用不上。先确定舞台、运动对象和触点分别使用哪一层坐标。用 Canvas 绘制主体时先查[语义覆盖与排障](troubleshooting.md)。

一行 `<script src="/__kit__/oil-runtime.js"></script>` 就载入下面全部模块，挂在 `window.OilKit`。零件没有固定的外观，颜色、字体和大小按你的画面传。演示哪个系统就照那个系统的样子来，不确定时用真实截图。

最小的一次点击：

```js
const cursor = OilKit.canvas.createOSCursor(host, {variant:"macos"})
const path = [{t:0, x:120, y:240}, {t:1.5, target:button, rx:.8, click:true}]
// 在 renderAt(t) 里：cursor.follow(path, t)。同一时刻只让一个动作控制光标
```

## 让东西像真被碰到

这几个动作，抓字、卡片、照片、窗口、一段声音都能用。东西自己会有轻重、软硬和先后，不用调参数。

| 说一句 | 写法 | 会看到 |
| --- | --- | --- |
| 叼走 | `tow(元素,{t,to})` | 咬住一头拖走。长条跟在后面弯，照片吊着晃，大块起步慢、停得稳，放下时旁边的让一让。`to` 写左上角坐标，或写它要落进的那个元素，落下时换成那个元素。从画面外拖来写 `from`。光标默认捏在边上，不压字，要换地方写 `bite:[.1,.8]`：从前进那一头量过来几成，从上往下几成 |
| 甩开 | `toss(元素,{t,dir:-1})` | 揪住一角往外一甩，转着飞走，底下的留着。`dir` 是往左 -1 还是往右 1 |
| 点一下 | `poke(元素,{t,rx,ry})` | 按哪儿哪儿往下陷，弹回来，旁边的挨个晃一下 |
| 吸进去 | `swallow([几样东西],主角,{t})` | 一样样缩进主角里，声音越来越高。真的是很多归成一样时才用 |
| 看清它 | `focus(主角,{t,until})` | 后面的图和卡片虚掉，单独的字不虚。后面太抢时才用 |
| 扫过 | `graze([几样东西],{from,until})` | 光标经过谁，谁就被带动一点 |

- 已有风格直接叫：白板 `paper.tow`（要写 `by`），Piko `F.tow`，macOS、iOS、Notion、复古 Windows `D.tow`。每套按自己的脾气动，不用另调。手会自己过去，不用再写路线。返回的 `land` 是落下那一秒，`next` 是手能接下一件的那一秒，直接填进下一个 `t`，隔得远再加 0.3 秒，`again` 是这件东西完全停稳的那一秒，`sounds` 是配好的声音。同一件可以接着拖、点、甩，页面自己也能移动它。
- 没用风格时先请一只光标：`const me = OilKit.acting.actor(document.body, {look:{variant:"macos"}})`，再 `me.tow(…)`，在 `renderAt(t)` 里 `me.render(t)`。`look` 也能给自己画的元素，尖放在它的 0,0。一起干活的写不同 `name`，要分清是谁时名字才有用，一只光标不写。用户说换光标颜色，在 `look` 里加 `color:"#0A66FF"`，箭头、手和点击的圈一起变，描边会自己选白或黑。用了风格的看那套风格的说明，没说就不换。
- 软硬自己定得不对时写 `feel`：`soft` 会弯，`stiff` 不弯，`light` 晃得多，`heavy` 晃得少。
- 拖着走的是一份拷贝，出发那一刻是什么样，路上就是什么样。底色要不透明。里面有视频就先换成截图。

**光标的心情**写在路线的那一站上，到了才演，不会挪动点击的位置和时刻：

- `mood`：`unsure` 快到了又停一下，`stunned` 往后一仰愣住，`curious` 左右看看，`happy` 蹦两下，`eager` 蓄一下再冲。
- `do`：`scan` 扫过头再退回来，`glance` 走到一半回头看一眼。这两样要多占约半秒空闲，时间不够就照常走。
- 都不写也有侧身、起步和咬住松开的手感，点和拖的位置不变。嫌动得多写 `act:"calm"`，要完全不动写 `act:false`：白板写在 `S.hand` 上，Piko `S.stage`，macOS 和复古 Windows `S.desktop`，Notion `S.page`。没用风格时自己请的光标，用 `actor` 才有。

**分寸**：心情只在讲故事时用，一幕一处，演完停一拍。演示操作时不加，手稳才看得清。点、拖、甩不限次数，跟着事情走，每一下都要让画面上的内容真的变。东西自己动时，手就跟着看、让开或慢半拍追上，别演成手在拖。

## 指针、抓取与无限画布

同一张无边画布上从一幕走到另一幕，默认让鼠标先移到空处，按下抓住，再带着画布一起走。用同一个接触点算鼠标和画布的位置，按住时手下那一点不滑开。临近落点松手，画布顺势减速停稳，光标再去下一个目标。抓不到底就松开换手，别把指针拖出屏幕再突然送回来。用现成的 `createGrabCamera` 和 `attachCursor`，连看起抓、途中和松手几帧。切到另一个时空或只想突出局部时，按叙事选切镜或推近，不硬加拖拽。

普通移动可用 `cursor.follow(points,t,{autoSmooth:true,maxPeakSpeed:2600})` 借用空闲时间。固定时刻和点击保持不动。点击默认锁定 130 ms，长按可用 `hold` 或 `lockUntil`。优先用纯函数 `targetAt(t)` 描述移动目标。通过 `schedule.stops` 共享点击时刻，查看 `schedule.unverified` 和 `conflicts[].missingMs`。冲突时请延后下一次点击，切勿提前抢走上一次点击。相机接管时共享同一份 `schedule`。检查 `camera.preflight().conflicts`，按 `earliest` 延后接管，遇到 `grab-offscreen` 时拆分长拖或增加惯性。拖拽在抓取区间内先保持 50 ms 静止，再发力滑停，`grabDur` 须大于 0.05 秒。默认从远侧起抓，含静握在内抓取 0.54 秒，目标实拉 86%，余程收刹 0.16 秒。长拖会按可用空间调整比例和分时，需要保持实拉比例或出现二次加速时请拆拖换手。`grabScreenFrom:[x,y]` 是避障首选点，配合 `avoidCollision:false` 可固定坐标，仍须检查越界。

- **统一 OS 光标家族、现场编辑与无限画布原语（`OilKit.canvas`、`OilKit.authoring`、`OilKit.sketch`）**
  - `const p = OilKit.createPhaseTimeline({contact: 1.5, approach: -0.3, readable: 0.1, settle: 0.4})` 返回绝对秒数，`p.progress(t, "approach", "contact")` 返回 0–1 进度。在浏览器内取 `p.contact` 填入对应音效的 `at`。
  - 普通移动会先停在上一处，再按距离起步，跨屏时给动作留足减速时间。需要全程慢扫时给目标点设置 `spanGap:true`，连续穿过中间点用 `via:true`，别用手写插值填满口播空档。每段讲解优先只做一次必要操作，其余时间让指针停稳或退到边缘。
  - `canvas.createOSCursor(host, { variant="macos"|"figma"|"ipados-dot", mode="arrow"|"pointer"|"hand-pointing"|"hand-open"|"hand-grab"|"ew-resize"|"text"|"crosshair"|"pen", pointerOnClick=true, arcBias, maxTiltDeg, flightScale=1, tag=null, penColor="#DC2626", burstTheme="auto"|"light"|"dark", size=46, diameter=34, zIndex, camera })` → 几种系统与工具指针 + Phosphor MIT 食指小手与三态手型；**默认 `pointerOnClick: true`（点击与可点态自动切食指小手并按压微缩 `0.88×` 下沉 `2px`，蓝环上限 `0.24`）**；`≤220px` 短移强制 `0°` 零晃头，`>220px` 长程微倾上限收敛（`macos ≤2°`、`figma ≤5°`、`pointer/hand/ipados-dot 0°`），全走 GPU `translate3d`；可选水平弹簧名牌 `tag: { label, color, textColor }`；普通 `follow` 默认 `arcBias=0.028`，≤110 px 或精确工具走直线，固定到达时可用 `departAt` 或 `dur` 指定起步（无需开启自动借时）；`.follow(waypoints, t, opts)`、`.exportMotionPeaks()` 对齐 `sample:"silk-swipe"`；`canvas.resolveTargetPoint(elOrSelector, { rx=0.5, ry=0.5, host })`。
  - `mechanics.sampleSuspendedDrag(t, { from, to, start=0, dur=0.62, pinOffset=[0,-0.45], maxSwingDeg=9, settleSec=0.22, arcBias=-0.06 })` → 拎起单件卡片/便签的顶边悬挂阻尼摆动（仅横向加减速微摆、竖拖 `0°`、落位归 `0°`），返回 `{ x, y, tiltDeg, lift, bodyX, bodyY, bodyAngleDeg, handMode, settled, pinOffset }`，可直传 `paperNote.applySuspendedDrag(sample)`。
  - `mechanics.focusStageRegion(targetEl, { hostEl, workspaceEl, hudKeepFixed, safeInsetTop=0, safeInsetBottom=0, stageW, stageH, scale=1.14, pad=36, clampToBounds=true })` → 仅对工作区做聚焦推拉而不移动外部固定菜单栏/Dock（`.apply()` 直接应用），自动按净空区收敛倍率防挤入底栏。
  - `canvas.createGrabCamera(worldTarget, { width, height, worldWidth, worldHeight, bounds: "world", motionBlur: false, holdBreath: 0 })` → 纯 2D 零 `perspective()` 无限画布相机：默认 **`zoomDip: 0`、`holdBreath: 0`**（零晕船下沉缩放，`openDur: 0.07, grabDur: 0.54, coastDur: 0.16, coastPower: 2.2`）；**`.attachCursor(cursor, { overlayRegions, approachDur, position, actionAt })`** 统一接管接近、空白安全起抓、1:1 锁点拖动、松手回指针与交还动作全流程；`.exportGrabSpans()`、`.exportZoomTrace(fps=60)`、`.exportTransitionCues(opts)`、`.projectEl(el, rx=0.5, ry=0.5)`。

- `mechanics.createCursorSprite({ mode: "arrow"|"grab"|"touch", theme: "dark"|"light", size, accent })`（DOM）与 `mechanics.drawCursor2D(ctx, state, { theme, size, accent, clickProgress })`（Canvas 2D）：共用同一对称 `CURSOR_PATHS.arrow`，静止与按压旋转归零、针尖 `(0,0)` 缩放与波纹同位；`mechanics.projectElementPoint(targetEl, normX=0.5, normY=0.5, stageEl)` 将变换后元素的投影包围盒归一化点映射到未倾斜顶层舞台 `{ x, y }`（非中心点按投影包围盒计算），便于把光标稳画在未倾斜屏幕顶层
- `mechanics.renderCursorAct(cursorEl, rippleEl, waypoints, t, { clicks, tilt, accent })`、`mechanics.renderCollideSlam(heroEl, sats, t, opts)`
- `mechanics.sampleDrag(t, { tGrab, tDrop, fromX, fromY, toX, toY, liftScale, maxTiltDeg })` → 纯数值无皮肤物理拖拽 `{ x, y, tiltDeg, lift, scale, grabbed, settled }`
- `mechanics.sampleScroll(t, [{ t, y, ease }])` → 纯数值亚像素阻尼滚动 `{ scrollY, velocity }`。给内层施加连续位移，外层用 overflow 裁切或标 `data-scroll-viewport`。边缘移动遮挡无需开关整行，停稳及 `data-focus` 行和内部列宽仍检查裁字。可用第三参 `{viewport,focus,readWindow:[a,b]}` 返回 reading 和当前焦点标识，DOM 可在焦点上加 `data-read-window="a..b"` 限定阅读时段。

## 文字、笔迹与手绘

  - **`OilKit.authoring`（因果绑定现场编辑，零 `Math.random()`）**：
    - 下列手部动作都先慢起再定住。不传 `dur` 就按距离定时长，返回的 `clock:{start,peak,end}` 是绝对秒数，按下音对 `start`，落定音对 `end`。
    - `authoring.createBoxDraw(host, { x, y, width, height, label="", accent="#2563EB", showDim=true, contentEl=null, radius=18 }).render(t, { start, drawDur, holdSelUntil })` → 绑定 `contentEl` 同步裁剪显现，未落笔前内容不偷跑
    - `authoring.renderLiveTyping(textEl, fullText, t, { start, dur=1, caretUntil, caretColor="#2563EB" })` → 字素簇打字 + 3Hz 闪烁竖线光标
    - `authoring.createPullConnector(svgHost, { from, to, packetEl, packetAt=1, color="#2563EB", strokeWidth=2.6, archPx=-22, showPorts=true, portHost=null }).render(t, ...)` → 返回 `{ progress, arrived, headWorld, cursorWorld, cursorMode, snapped }`；**`authoring.createRequestResponseWires(svgHost, { from, to, start, requestDur, responseDur, delay, request, response }).render(t)`** 请求抵达后返程线才开始生长
    - **`authoring.createTextSweep(textEl, { kind="select"|"highlight"|"underline"|"strike", color, replaceText, replaceAt=1, host, camera }).render(t, { start, dur, holdUntil=Infinity, cursor })`** → 文字光标带出墨迹。换行时停墨、回到下一行再刷，时间不够就只传关键词所在的元素
    - **`authoring.createPenTrace(svgPathEl, { host, camera, keepVisibleAfter=true }).render(t, { start, dur, cursor })`** → 笔尖贴着任意曲线走，过弯自动减速
    - **`authoring.createCursorStamp(el, { from, to, finalAngleDeg=0, camera }).render(t, { start, dur=0.55, cursor })`** → 拎起、微摆、放下。`from` 写清来处：可见纸叠或工具的元素、`toolbar.getToolAnchor("sticky")`，或画外坐标（手带着纸边入镜）。`to` 是上沿捏点。`flat:true` 的纸签拎起也不加投影
    - `authoring.createMarqueeSelect` / `authoring.createSmartGuides`
  - **标题 `OilKit.titles.create(el, { mode="still", swaps }).render(t, { start, out })`**：默认安静出现。`"lines"` 逐行推出，`"rise"` 逐字升起，只留给几个字的短重音。`swaps:[{at,from:"快",to:"稳"}]` 只换关键词，其余字沿原基线让位。`out` 可省，能被下一个动作接走就不写。静止时始终是原来的 DOM，中英混排、标点和换行不变。仅支持纯色文字
  - **`OilKit.sketch`（确定性手绘 Rough-SVG，内置 `mulberry32(seed)` 乱序渲染逐字节一致）**：`roughLine` / `roughRect` / `roughEllipse` / `roughArrow` / `roughHachure` 返回 SVG `d` 字符串；`sketch.mountRough(svgHost, pathsOrSpec, { stroke, strokeWidth, progress })` 返回 `{ el, paths, setProgress(u) }` 顺序落笔绘出。

## 拖窗、滚数、叠层与分屏

  - **`OilKit.mechanics`**：
    - `mechanics.bindWindowDrag(winEl, { cursor, from, to, start=0, dur, grabOffset=[0.5, 16], liftShadow=true }).render(t)` → 标题栏锁点拖动，投影随拎起放下渐变。返回对象带 `clock`
    - `mechanics.createListMotion(listEl, { cursor, steps }).render(t)` → 拖到哪一行哪一行才让，按实际行高留空，列表和网格通用。步骤写 `{at,move:item,to:0}`、`{at,add:item,to:2,from:button}`、`{at,remove:item}`、`{at,only:[a,b]}`，条目是容器的直接子元素。返回 `owned` 为真时光标由它控制，`.clocks` 给出各步时刻
    - `mechanics.createOdometer(container, values, { ease="studioWhip", dur=0.56, rowHeight })` → C1 平滑单行滚筒，`.renderAt(t, steps)` 收时间戳数组或 `{ at, index, dur }`
    - `mechanics.createNumberRoll(container, { from=0, to=100, decimals=0, prefix="", suffix="", start=0, dur=0.72, ease="studioWhip", tabular=true, grouping=true })` → 仅数字位独立滚筒，小数点/千分位/前后缀（如 `4.6k`）不滚动。提供 `.render(t)`、`.setValue(num)`、`.measure()`
    - `mechanics.createOverlayController(el, { mode="modal"|"quicklook"|"menu"|"sheet"|"toast", originEl, backdropEl, backgroundEl, enterAt=0, exitAt=Infinity, bgScale=0.97, spans }).render(t)` → `originEl` 传被点的按钮，面板带着标题从按钮展开、关闭缩回，`menu` 贴着按钮打开。居中确认框不传 `originEl`，就地出现。复古系统再传 `enterDur:0, exitDur:0`，瞬间出现
    - `mechanics.createSplitView(container, { leftEl, rightEl, dividerEl, defaultRatio=0.5, minRatio=0.24, maxRatio=0.76 }).render({ active=true, progress=1, ratio })` → 左右各自裁剪，收拢后隐藏右栏与分割线
    - `mechanics.createWindowStack(stageEl, windows, { titlebarAppEl, missionControl }).render({ activeId, openIds, missionControlProgress=0, launch })` → 单一真源窗口栈（自动同步顶栏 App 名、非活跃交通灯退灰，并给非活跃后窗加 `data-window-inactive="true"` 防 `text-occluded` 误报；`launch: { id, progress }` 支持 Dock 等比弹起；`missionControlProgress` 直接插值同一批真实已开窗口 DOM 无重叠无鬼影平铺）
    - `mechanics.createSceneDeck([{ id, el, start, end, enterDur=0, exitDur=0 }]).render(t)` → 活动区间外自动 `display: none; visibility: hidden` 彻底杜绝跨幕残影文字漏出

## 世界相机与舞台

- **相机与舞台（`OilKit.camera`）**
  - `camera.applyTrack(el, keys, t, { smooth: true, autoBlur: false, kicks })` — DOM 3D 关键帧轨道（`keys`: `[{ t, tx, ty, z, rx, ry, rz, scale, ease }]`）
  - `camera.sampleTrack(keys, t, { smooth: true, kicks })` — Canvas 2D / Three.js / p5.js 通用连续采样，返回 `{ tx, ty, z, rx, ry, rz, scale, vx, vy, vz }`
  - `camera.createWorldCamera(worldEl, { smooth: true, bounds: "world" }).shot(t, { fit: "#sel", padding, maxZoom, duration: 0.56, ease: "studioWhip" }).kick(atSec, { depth: 0.026, duration: 0.4 })`（内置 `.exportTransitionCues()`；`kicks[].depth` 为缩放比例）
  - `camera.createFollower(fn, t0, t1, { hz: 4.6, zeta: 0.88 })`、`camera.evalKicks(t, kicks)`、`camera.project3DToStage(vec3, threeCam, W, H)`
- 相机从 `.shot(0,{fit:"#a"})` 经 `.by(1,{center:"#b",through:true})` 到 `.by(2,{center:"#c",settle:true})`。连续段共享切线，`.shot` 指起飞时间，`.by` 指目标轨道到达时间，弹簧会产生跟随延迟。
- `.follow(t=>({x:t*200,y:300}),{smooth:true,zoom:1})` 接收世界坐标。移动目标请给可任意回采的时间函数，DOM 选择器只能提供当前布局。有限底图可传 `coverage:{x,y,w,h}`，`.preflight(times)` 返回可能露底的时间，轴对齐近似，倾斜镜头还要看边角。

## 事件归属与风格解析

- **事件清单与风格解析（浏览器运行时）**
  - `<script src="/__kit__/events.js"></script>` → `OilKit.events.register(event1, ...)`（字段：`id`, `kind`, `subject`, `selector?`, `camera?`, `layer: "authored"|"product"|"subtitle"`, `tStart`, `tEnd`, `peak?`, `causalAnchor?`, `settle?`, `attributes?`, `effectiveStyle?`）；非 DOM 元素可在 `renderAt(t)` 内更新 `window.__OIL_ANCHORS__ = { key: { x, y, w?, h? } }` 供 `node kit/oil.mjs preview trajectory` 追踪
  - 在已加载运行时的页面调用 `OilKit.style.resolveStyle({ styles, layer, context, explicit, overrides, defaults, delivery, original })` 返回 `{ schemaVersion, layer, packages, values, effectiveStyle, cacheKey }`；同优先级冲突抛错并附 `conflicts`
