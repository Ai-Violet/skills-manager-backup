# 交付排障与底层命令

回到[起步卡](api-cheatsheet.md)。动作看着不对先读[看片与修动效](debugging.md)，这里只管命令报错。命令统一以 `node kit/oil.mjs` 开始，都支持 `--help`。

## 从失败阶段开始

1. `assets` 核对素材清单名称、哈希、实际使用状态和授权。外部音源先登记。无清单的纯代码片可出片，空署名不能证明授权。核对 `CREDITS.md` 与 `out/audio-used.json`。
2. `lint` 或 `smoke` 查入口和控制台。按 `firstTime` 生成单帧，复现跳转。几何错误先看 `out/dom-audit.json` 的时间码和元素。
3. `audio` 查素材、触点与时长，`export` 查画幅和帧数。对照 `out/qa-summary.md` 与 `out/draft-audit.json` 或 `out/audit.json`。查看带风格审计自动生成的 `out/drift-report.json`，区分实测、声明、未知和不适用，勿二次写回覆盖。
4. 按 `stage`、`error` 和 `pending` 修复再试。已有成片会自动收进 `versions/`，这次没出成就放回原处。

## Canvas 覆盖声明与指针命中

大面积 Canvas 应登记实际可见文字边界。缺少语义时只能报告未覆盖。点击示例为 `OilKit.events.register({id:"save-click",kind:"click",subject:"#save",layer:"authored",selector:"#save",cursorSelector:"#pointer",tStart:1.5,tEnd:1.63})`，检查登记时刻及首个按压帧，默认容差 6 CSS px。

```js
window.__oilCanvasCoverage = t => visibleLabelsAt(t).map(item => ({
  id: item.id, text: item.text, x: item.left, y: item.top,
  width: item.width, height: item.height
}))
```

自行实现 `visibleLabelsAt(t)`，按当前帧返回真实舞台投影。纯装饰背景才标 `data-canvas-background`。纯媒体画布在 `project.json` 说明 `canvasOnlyMedia` 和非空 `canvasOnlyMediaReason`。

## 审计和复核

只拦真坏的：文件坏了或播不完、画幅或时长不对、空帧、停住的字被截断或遮死、点错对象、素材缺失、要声音却没有、口播丢失或错位、爆音。指针跳动、状态核对、孤立闪帧等拿不准的只提醒。按计划帧数、PTS 和有效音频样本查截短，时长容差为两帧和 80 ms 中较大者。最终真峰上限 −1.00 dBTP。DOM 几何按时刻抽查，未核验项见报告。全局开关不能豁免硬错误。

在 `project.json` 用 `frameDeclarations:[{start:0,end:2,type:"fade-black",reason:"开场淡入"}]` 声明有意留白。帧从零起算，含末帧。建议在项目指定 `sourceFps:60` 或 `sourceFps:"30000/1001"`，草片默认按源帧率 60 投影，正式版未指定时沿用输出帧率。也可以用 `startSec`、`endSec` 表示左闭右开的秒区间，包括连续段。漏采记入 `native.unsampled`。类型有 `fade-black` 黑场淡入淡出，`flash-white` 白场或高亮跃升，`blank` 平坦留白，`insert` 含纯色的短插镜。声明只在指定时段生效，全片空白仍会阻断。切点与遮罩不自动豁免。用 `continuousFrames:[[10,90]]` 声明连续段。

在同一文件登记 `stateChanges:[{id:"chart",roi:[0.2,0.2,0.4,0.4],before:[0.1,0.4],after:[1,1.3]}]`。ROI 为归一化左、上、宽、高，仅圈定应变化的主体，排除字幕和浮层。两个稳定窗口使用输出秒，左闭右开。事件可放在 `attributes.stateChange`。用 `data-oil-overlay` 标记叠层，或用 `overlayRegions` 登记原始舞台像素范围。小目标可用稳定的 `selector:"#status"` 替代 roi，也可用 `anchor:[0,0,0.25,0.5]` 指定框内相对子区。首份无豁免审计保留在 `out/audit.unexempted.json`。

画面 DURATION 决定帧数。事件结束不得越界，预混、配音与 cues 时长超差时先调整画面或音源。已有清单时，工程内的 `--vo` 音频自动登记为 private，其他私有音源自行登记。外部预混显式用 `--premix`，与 cues 和 `--vo` 互斥。审计的音轨计划支持 `voice`、`allow-silence` 和 `none`。数字静音口播和明确错位会阻断，包络不唯一时 `unverified` 需回听。坏图和坏视频会阻断，占位元素标 `data-oil-placeholder="true"`。

## 底层 CLI 索引

- `try` 和 `deliver` 见[起步卡](api-cheatsheet.md)。`draft <PROJ> --ratio 16:9` 按原帧率做半尺寸草片和检查。
- `export <PROJ> --ratio 16:9|3:4|9:16|1:1|4:5|4:3 [--width W --height H] [--fps 60|30000/1001] [--range-frames start:end --global-frame-offset N] [--fast] [--dsf 1|2] [--png-pipe|--jpeg-pipe] [上表审计选项] [--crf 17] [--vo <WAV> --duck-db -9] [--readability] [--style <styleDir>] [--title "..."]`：全片导出。`renderAt(t, meta)` 的 `meta` 含 `globalFrame/frameIndex/totalFrames/fpsNum/fpsDen/width/height/duration`。`project.json` 另可写 `auditExemptions.allowZoomOscillation`。
- `assets add <PROJ> --id <id> --kind audio|image|video --file <path> --role <role> --license <lic> [...]`：登记外部素材到 `assets.manifest.json`。内置声音自动记入 `out/audio-used.json`，不用登记。
- `assets verify <PROJ> [--strict]` / `assets credits <PROJ> [--out CREDITS.md] [--force] [--stdout]`：核验登记素材，生成并覆盖 `<PROJ>/CREDITS.md`。
- `stock providers` / `search --kind image|video|music|sfx --query TEXT [--limit 8] [--provider auto|commons|nasa|archive|freesound]` / `fetch <PROJ> ...` / `batch <PROJ> ...`：从 Wikimedia、NASA、Archive、Freesound 找合法的外部素材，都不用 Key。
- `cutout <照片> --out <png>`、`cutout <视频> --out <webm>`：自动认出主体抠成透明底，认不准时照片改用 `--grid <jpg>` 印格子、`--points|--oval|--plain` 手动抠，`media-prep fetch-logo <官网> --out <svg>` 取 logo，做法和退路见[素材](media-sourcing.md)。
- `board <PROJ> [--no-open | --open] [--out board.html]`：素材和分镜摊成一张能改的网页，第一次自动打开。没有人看的自动测试才设 `OIL_NO_OPEN=1` 不弹窗。见[脚本画布](board.md)。
- `preview script <PROJ>` 优先读有效的 `timing.json`，否则读 `subtitles.srt`，有音频时带声走字。`preview pace <video.mp4> --compare-out <out.mp4>` 对拍慢、忙窗口。另可用 `preview stills|animatic|trajectory|handoff`。
- `audio search [--query TEXT] [--surface soft-ui|crisp-mechanical|coarse-physical|ambience] [--material M] [--action A] [--energy soft|medium|sharp] [--exclude <path>] [--limit 5]`：检索内置声音，附建议音量。现代界面用 `soft-ui`。
- `audio music-search [--mood TEXT] [--bpm-min N] [--bpm-max N] [--energy low|medium|high] [--limit 6]`：按曲名或情绪检索。垫人声先试 `--mood voiceover`。
- `audio rhythm <wav-or-mp3> [--out rhythm.json]`：离线提取瞬态 `onsets`、`quietSpans`、`phrases` 与候选 `beats`/`bpm`，用来找人声的停顿
- `audio beats <cues.json> [--from SEC --count N --every 0.5|1|2]`：所选配乐的拍点在成片里的秒数。`audio key <音乐文件>`：自带配乐的调、音准和拍速
- `audio <cues.json> <out.wav> [--vo voice.wav --duck-db -9] [--sfx-stem <path>]` / `audio envelope <wav> --band lowHz..highHz --out env.json` 用于分层混音。口播可直接用空 `events:[]`。有必要才加短音效，`--vo` 模式拟音峰值封顶 −24 dBFS，弱音效不补偿，先试听人声和拟音的相对响度。
- `build-explorer <explore-dir|manifest.json> [--out path] [--title text] [--catalog path|false] [--force]`：三种风格同屏对比页，可同步播放、独听和慢放。
- `build-explorer --build-catalog [--styles-dir <stylesRoot>] [--out catalog.html] [--title text] [--force]`：生成离线风格目录页，默认列出能用的全部风格。
- `build-review <PROJ> [--compare-audio a.wav,b.wav,...]`：生成审阅页 `review.html`，含可疑时刻连续帧。`S` 独听音效，`[` 与 `]` 切换响度对齐的音轨。
- `style learn-video <REF.mp4> --out <styleDir> [...]` / `style init <styleDir> --name <id> [--from-video <REF.mp4>] [...]`：从参考片或空白新建风格包，参数见[学习流程](replication.md)与 `--help`。
- `style list` 列出全部风格和来源。`style validate <风格名或目录>` / `style validate-all [stylesRoot]` 校验风格拓展包，省略目录时校验官方风格。要求见[风格协议](style-spec.md)，失败退出 1。
- `style distill <PROJ> --out <styleDir> [--name <name>]`：从本地工程源码抽出风格包。
- `style apply-brief --style <dir> --stage ideation|production`：构思期只给视觉意图、观众所见与防失真原则，制作期给完整手册、参数、token 与组件。
- `style drift-check <PROJ> --style <dir> [--source <srcProj>] [--out report.json]`：分列硬性交付、风格遵循与照搬模板三项，不打审美总分。颜色统一换算后分别列出实测和声明的匹配数。
- `style registry list <registryDir>` / `resolve --style <dir> [...] [--scope a,b] [--layer authored|product|subtitle] [--context tag,tag] [--explicit JSON] [--overrides JSON] [--original JSON]`：列出注册表，按优先级解析，冲突退出 1。
- `render <PROJ> --export|--draft|--still <t>|--sheet|--serve|--smoke [--dsf 1|2] [--png-pipe|--jpeg-pipe] [--crf 17] [--range a..b --slow 4] [--audio mix.wav] [--out path]`。导出和草稿会写 `out/events.json`。正式导出默认无损 PNG 帧，颜色与页面一致。赶时间加 `--jpeg-pipe`，浅色会偏 1–2 档。`--dsf 2` 以两倍渲染再缩回目标尺寸，颗粒多的画布用 `--crf 20`。
- `audit --lint|--dom <PROJ>` 或 `audit <video.mp4> <PROJ> [audit.json]`。复用 `--dom-report` 时会核对依赖与参数，过期须重跑。`--media-only` 只查媒体，不代表交付通过。
- `cmp grid <成片> --out <jpg>` 总览图，底栏标帧号与秒数。`cmp cut-seams <成片> [--cuts t1,t2|events.json] --out <jpg>` 每处切点前一帧、当帧、后一帧。`cmp directions` 静图并排。动作检查和前后对比用 [`look`](debugging.md)。
- `capture-asset [URL_OR_HTML] [--scale 1|2|3|4] [--steps steps.json] [--proj <PROJ>] [--out dir] [--width 1440 --height 900]`：网页高清截图，镜头要推近时用 `3` 或 `4`，`--selector` 出 4 倍局部，`--steps` 连拍多步操作，`--proj` 自动登记为产品素材。
- `timing-from-srt <subtitles.srt|vtt> --out timing.json [--vo voice.wav] [--segments 'S01:1..4 S02:5-8 S03:9']`（兼容 `..`、`-`、单序号与逗号/空格分隔）
- `media-prep probe-site <URL> --out <dir> [--width 1440] [--height 900] [--timeout 25000]`：抓取官网首屏 `hero-2x.png`、图标与 `brand.json`。
- `analyze-ref <ref.mp4> --out <dir> [--fps 2.5]` 提取授权参考片的剪点、热点、网格与声音线索。
- `dom-check <PROJ> [--ratio 16:9] [--fps 60] [--samples 16] [--out <path>]` 复查舞台、指针与文字几何。

- `export <PROJ> --range a..b` 输出 range.mp4。草片与全片按 cues、声音来源、参数和工具版本缓存，返回 fresh、cached 或 silent。失败先看 stage、firstTime 和 retry。
- `cmp slow-delivered final.mp4 --range 1..2 --slow 4 --out slow.mp4` 逐帧慢放，静音。`cmp crop final.mp4 --t 1 --rect 20,20,300,200 --out detail.png` 原尺寸裁图。

## 声音参数与音库

写 `duration`（秒）和 `events`。把 `at` 放在动作到位那一刻。查[音效](../kit/sound-library/LICENSES.md)和[配乐](../kit/music-library/LICENSES.md)的来源，Sound 条目为 AI 生成。

- `events[].sample` 用目录 ID 或工程内文件。落位 `card-land`、弹出 `bubble-pop`、翻页 `page-flick`、划线 `marker-line`、完成 `glass-ding`。转场从短到长试 `silk-swipe`、`silk-zoom`、`air-wide`。想听别的就用 `audio search --query 翻页`。
- 内置动作声写 `align:"attack"`，按 `pitchRate` 换算重音位置，自动提前。AI 音效默认这样放，保留前奏，按最响的 60 毫秒配平。裁切 `inSec`、`outSec` 要留住重音。旧录音按原文件秒数取段，`lowCut:false` 可关掉目录滤波。
- 手动定起点用 `align:"start"`，从 `at - leadSec` 播放。可调 `db`、`pan`。环境底声用 `role:"ambience"`，如 `light-rain`、`cassette-hiss`，可设 `loop:true`、`duration`、`fadeIn`、`fadeOut`。等待时试 `{"sample":"thinking-low","at":1,"loop":true,"duration":6,"db":-12}`。
- 报错用 `error-down`，撤销用 `undo-swish`，刷新用 `refresh-spring`。成对变焦、开关按 `pairId` 找搭档。短键 `key-low` 可交替用原速和 `pitchRate:1.041`。
- `events[].type` 可选 `pointer-click`、`card-lift`、`card-drop`、`ui-pop` 等拟音。用稳定的 `id` 锁定微变化。旧名自动换声，旧 `groove` 预设改播曲库录音，保留分段强弱和停顿，无法重编和弦或拆乐器。
- `music.track` 选曲库 ID，日常口播试 `street-afternoon`，技术讲解试 `detail-focus`，收尾试 `slow-unfold`。混剪可用 `funk-guitar-groove`。完整曲有自然收尾，长片可设 `loop:true`，试听衔接处。自带授权音乐用 `music.file`。
- 有旁白时传 `--vo`，内置配乐默认按说话段的实测音量再压低，留出至少 15 dB 的平均声级差。手调 `music.db`、`music.duckDb` 或 `--duck-db` 后以手调为准。让配乐给撞击让位用 `music.autoImpactDuck`，事件可用 `duckAt` 指定时刻。
- `music`（可选配乐）：`{ file | track, mode?: "continuous"|"excerpt", loop?: boolean, inSec, outSec, at?, endSec?, db, fadeIn, fadeOut, normalize?: boolean, autoImpactDuck?: boolean, sections?: [{ from, to, db, lpfHz? }], duckMode?: "phrase"|"continuous", duckDb?: -9, drops?: [[startSec, endSec, dropDb?]] }`（自带 M/S 单声道保护与省略 `fadeOut` 自动余弦淡出）。
- 写了节奏谱时由 `cues` 生成下面这些，每一下带 `weight`，按听到的响度排轻重。压在人声上没出声的列在 `out/audio-used.json` 的 `mutedUnderVoice`。
- `{type:"group", id, at?, land?}`（几下是一组）。页面用 `OilKit.events.group` 登记过同名组时省略 `at` 和 `land`。
  - 有配乐时取配乐的调和音准，内置曲目已量好，自带文件现场测量。只有鼓点或没有配乐时，用默认的五个协和音。
  - 每下从画面变化的那一帧起音。相隔不到 90 ms 的几下只响其中能听清的。
  - 可选 `shape:"rise"|"fall"|"wave"|"steady"`，有 `land` 默认 `rise`，没有默认 `wave`。`tone:"keys"|"mallet"|"chip"|"glass"` 默认跟随风格包的 `audio.groupTone`，没写就是 `keys`。
  - 响度自动对照配乐、其他音效或人声，`db` 只做正负 12 以内的微调。`hush:false` 保留重点前的配乐。旋律不合适时换 `variant:0|1|2`。
  - 实际音名、落定和弦、退乐区间与偏拍毫秒写入 `out/audio-used.json` 的 `groups`，提醒在 `advisories`。
- 用 `--sfx-stem` 单独检查起音。使用 `align: "attack"` 时重裁须保留原峰，多峰或连续声可改用手动 `leadSec`。
