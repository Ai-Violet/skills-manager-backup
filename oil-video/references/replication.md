# 外部视频学习与复刻工作流（replication.md）

> 上级入口：[SKILL.md](../SKILL.md)。本文件覆盖两条无源码学习链路：**① 学习外部视频沉淀为可复用风格拓展包（`learn-video`）**；**② 1:1 复刻或同款换题材制作**。从零创作不读本文件。

---

## 一、先分清三种目标

| 目标 | 做法 | 交付物 |
| --- | --- | --- |
| **学习沉淀风格包**（长期复用） | 用 `style-spec.mjs learn-video` 抽离视觉/节奏/声音指纹 + 人工/Agent 精读图版提炼非题材语法 | 通过 `validate` 的独立风格拓展包（`SKILL.md` + `VIDEO_STYLE.md` + `style.tokens.json` + `preview.jpg` + `evidence.json`） |
| **同款换题材**（借节奏与镜头语法） | 加载学出的风格包 + 沿用呼吸结构与核心交互原语，彻底替换为新产品/新文案/新真源素材 | 新题材成片 + `review.html` + `drift-check` 反照抄通过 |
| **1:1 高保真复刻**（对齐参考片） | 以参考片为唯一基准，跳过多方向比稿，严格对齐分辨率、帧率、时长、构图、运镜、转场与声音气质 | 复刻成片 + 同帧上下对照图 + 左右同播片 `out/look-ref/compare.mp4` |

---

## 二、无源码学习沉淀闭环（给任意 X / 小红书 / 本地 MP4）

### 1. 一键自动拉片与风格建包
```bash
node <SKILL>/kit/oil.mjs style learn-video <REF_VIDEO.mp4> \
  --name <style-id> \
  --title "<中文风格名>" \
  --source-url "<原视频链接>"
```
默认建到 `~/.oil-video/styles/<style-id>/`，自动生成：
- `ref/ref-analysis.json`（精确分辨率、帧率、时长、全部切点 `shotCuts`、运动峰值 `motionPeaks`、响度 LUFS/LRA/True Peak、起音密度与静默气口）；
- `ref/ref-hotspots.jpg` 与加密多页图版 `ref/ref-grid-*.jpg`；
- 像素聚类色板、亮度极性、中位镜长与 `evidence.json`；
- `preview.jpg`、`style.tokens.json`、`VIDEO_STYLE.md` 与独立子 Skill 入口 `SKILL.md`。

### 2. 视听精读与去题材提纯（关键一步，防止过拟合！）
- 完整查看 `ref/ref-hotspots.jpg` 与全部 `ref/ref-grid-*.jpg`；若宿主支持直接看视频与听音频，压一份 `< 3 MB` 轻量带声小样逐秒直看直听，补齐机器测不出的导演意图：
  - **视觉载体与排版分工**：主画布底纹是什么？哪类字体讲观点、哪类字体归真实 UI？文字如何保证对比度（纸条 / 纯色横带 / 暗底留空）？
  - **动作与转场机制**：是无限画布抓手拖拽、控件原地变形、跨镜证据接力、同位锁句快切，还是局部遮罩擦除？
  - **声音结构**：乐器是否分段递进？有没有集中抽声留白？拟音是物理实录还是静音克制？
- **严格剥离原片内容**：把原片品牌名、人物脸、具体台词、具体商品案例全部留在 `evidence.json`，绝不写进 `style.tokens.json` 或 `VIDEO_STYLE.md` 的通用规则；补充 2 个完全不同行业的跨题材迁移示例后，运行：
  ```bash
  node <SKILL>/kit/oil.mjs style validate <style-id>
  ```

---

## 三、1:1 复刻与同款换题材执行流程

### 1. 拆解时间线与早出草片对照
- 若仅做复刻不建包，可直接跑：
  ```bash
  node <SKILL>/kit/oil.mjs analyze-ref <REF_VIDEO.mp4> --out <PROJ>/ref-analysis --fps 2.5
  ```
- 起止时间、景别、动作、转场和声音落点写入 `shotlist.md`。先复刻最关键的几秒，用 `node kit/oil.mjs look "$PROJ" --range 2..5` 渲出来做同帧比对。

### 2. 复用底座原语对齐手感和规格
- 无限画布抓手拖拽、彩色描边光标、荧光笔与便签调用 `OilKit.canvas`（`canvas-kit.js`）；离轴 3D 透视与连续运镜调用 `OilKit.camera`（导出加 `--dsf 2` 保证斜拍清晰）；原片没有配乐时省略 `music`，保留原声与静默。
- 常规交付按起步卡执行。需匹配特殊宽高或帧率时，使用[底层导出](troubleshooting.md)。先核实原片宽高与帧率，分别设为 W、H、FPS。已登记外部素材时先严格核验清单。口播或指定风格在两次调用中保持同一参数。成功后生成署名。
  ```bash
  node kit/oil.mjs export "$PROJ" --draft-check --width "$W" --height "$H"
  node kit/oil.mjs export "$PROJ" --width "$W" --height "$H" --fps "$FPS" --dsf 2
  node kit/oil.mjs assets credits "$PROJ"
  ```

### 3. 同帧对照与精修
```bash
node <SKILL>/kit/oil.mjs look <REF_VIDEO.mp4> <PROJ>/out/final.mp4 --labels "参考,复刻" --out <PROJ>/out/look-ref
```
- 逐格核对 `out/look-ref/` 里的对照图和 `compare.mp4`，粗片照[主流程](../SKILL.md)给人看过、改过，再核对该版交付生成的 `review.html`。
