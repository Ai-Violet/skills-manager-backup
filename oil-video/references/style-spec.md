# 可插拔风格拓展包协议与自建/视频学习指南（style-spec.md）

> 上级入口：[SKILL.md](../SKILL.md)。Oil Video 坚持**「底座管通用下限，拓展包管视觉风格」**：任何风格（自带的、从 X/小红书视频学出的风格、或用户自建品牌风格）都遵循同一套文件契约，适配同一个底座引擎，互不污染。

- 已指定风格，直接按指定风格制作。
- 用户没说风格时，挑故事方向那一次一起问，问法见[导演](direct.md#和方向一起问风格)。他没挑，或者说了全自动，就用默认的平面无边画布，`style list` 里标着 `default` 的那套就是。口播讲解默认用平面，不套风格。
- 用户拿不准时，按题材主推一种，最多另给两种备选。
- 想看图挑选，打开风格目录里的 `catalog.html`（没有就运行 `node kit/oil.mjs build-explorer --build-catalog` 生成）。三个方向怎么想见[导演](direct.md)，拿不准时按需做样段，在 `style-explorer.html` 对比。
---

## 一、标准风格拓展包结构（兼容可独立安装的 Agent Sub-Skill）

每一个风格拓展包都是一个自包含目录（见下方查找顺序）：

```text
<style-id>/
├── SKILL.md            # 独立子 Skill 入口（YAML frontmatter 声明 base_skill: oil-video-v2，metadata.version 与 style.tokens.json 的 version 一致）
├── VIDEO_STYLE.md      # 视觉意图、适用场景、镜头动势和风格红线，精确参数留在下方 JSON
├── style.tokens.json   # 机器唯一真源（schemaVersion: 1，通过 node kit/oil.mjs style validate 校验）
├── preview.jpg         # 真实渲染/提取的代表预览图（宽 960px，严禁拿粗糙简笔画占位）
├── motion.js           # 这套风格自己的动作，自建风格可以没有。用 style use 写进工程，页面里从 OilKit.styled 调用
├── signature.mp4       # 有 motion.js 就必须有：3 到 12 秒的招牌动作样片，要有起有落。有两种底、两样都要看的，最长 20 秒
├── evidence.json       # 可选：从视频/工程实测抽取的色板、切点、运动与音频客观依据
└── ref/                # 可选（learn-video 自动生成）：ref-analysis.json、ref-hotspots.jpg、ref-grid-*.jpg
```

`--style` 写风格编号即可。用户说的中文名、英文名或旧叫法也认（写在 `gallery` 的 `name`、`nameEn`、`aliases` 里），照原话传进去，不用自己猜编号。也可写目录。按名字查找时，先找到的先用：

1. 用户自建：`~/.oil-video/styles/<id>/`，三种系统相同，可用环境变量 `OIL_VIDEO_STYLES_DIR` 改。它在安装目录之外，更新不会碰到。
2. 安装包内：`<SKILL>/styles/<id>/`。
3. 并列目录：`<SKILL>/../oil-video-styles/<id>/`，或单独装在底座旁边的 `<SKILL>/../<id>/`。

同名但内容不同时会提示用了哪一个，要换就写完整路径。`style list` 列出全部风格和来源。自建风格不能与官方重名，也别放进安装目录。

包里有哪些风格、各适合什么，运行 `style list`，或看风格目录里的 README。

---

## 二、三种创建/沉淀风格拓展包的路径

### 路径 A：从任意外部视频无源码学习（推荐，适用于 X / 小红书 / 任意 MP4）

无需原作者源码！一条命令自动拉片测色、测镜长、测音频动态并产出完整风格拓展包骨架：

```bash
node <SKILL>/kit/oil.mjs style learn-video <REF.mp4> \
  --name <style-id> \
  --title "<中文风格名>" \
  --category "custom-learned" \
  --source-url "<原视频链接>"
```

- 工具会自动调用 `node kit/oil.mjs analyze-ref` 输出 `ref/ref-analysis.json`、`ref/ref-hotspots.jpg`、`ref/ref-grid-*.jpg`，聚类提取画布/表面/文字/强调色板、明暗极性、切点密度与中位镜长、音频响度与起音节奏，并生成 `preview.jpg`、`evidence.json`、`style.tokens.json`、`VIDEO_STYLE.md`、`SKILL.md`。
- 新学出的包默认标为 `status: "single-video-candidate"`（全部条目为 `suggested`）。创作者或 Agent 实看 `ref/` 图版并补充导演意图、核心可复用积木与反照抄红线，经 2 个不同题材实测确认后升级为 `status: "verified"`。

### 路径 B：用户一键从零自建全新风格拓展包

```bash
node <SKILL>/kit/oil.mjs style init \
  --name <my-style> \
  --title "<我的品牌或栏目风格>" \
  --category "user-custom" \
  --summary "<一句话说明视觉气质与适用题材>"
```

支持直接附带 `--from-video <REF.mp4>` 将自建与无源码视频学习合并为一步。编辑好 `VIDEO_STYLE.md`、`style.tokens.json` 与 `preview.jpg` 后运行严格校验：

```bash
node <SKILL>/kit/oil.mjs style validate <my-style>
node <SKILL>/kit/oil.mjs style validate-all
```

### 路径 C：从本地已有 Oil Video 工程源码精确抽离（保留兼容）

```bash
node <SKILL>/kit/oil.mjs style distill <PROJ> --out ~/.oil-video/styles/<style-id> --name <style-id>
```

### 换镜过场怎么写进风格包

`motion.handoffs` 告诉底座这套风格里什么能动，创作者的写法不变。没写时按整页处理，八个都可用。

- `ground`：`page` 每幕是一张可翻可撕的纸，`canvas` 两幕同在一块大画布上，`desk` 壁纸和系统栏不动。
- `carry`：`object` 移动实体，`outline` 空心框逐格跳，落定才画出窗口。
- `step`：每秒画几格，`0` 为顺滑，复古系统用 `12`。
- `flat` 关掉投影，`edge: "paper"` 让裂口带毛边。
- `fit`：八个过场各标 `direct`、`adapted` 或 `avoid`。

先用两幕真实素材渲过再写 `confirmed`，只凭规则推断的写 `suggested`。同时在 VIDEO_STYLE.md 用一段话说明为什么。

---

## 三、在创作中加载、组合与防走样核对

1. **先看样片再动手**。看 `signature.mp4`，读 `VIDEO_STYLE.md`，确切数值查 `style.tokens.json`。没有 `motion.js` 的自建风格，用 `style apply-brief --style "$STYLE" --stage production` 取整理好的参数。

   - 有 `motion.js` 时，开工前在 Skill 目录运行 `node kit/oil.mjs style use "$PROJ" --style "$STYLE"`，页面在 `oil-runtime.js` 后引用 `oil-style.js`，再按 `VIDEO_STYLE.md` 调用。指针、标题等普通动作也会自动换成这套风格的脾气。画面定稿后用 `style cues "$PROJ"` 生成音效表。
   - 一页里要用几套风格，就写几个 `--style`，页面里用 `OilKit.styles["风格编号"]` 分别取。每套画在自己的一层里，这一层写 `position:absolute; inset:0; isolation:isolate`，免得前后盖错；从一套变到另一套由页面自己写。写在第一位的是主风格：`OilKit.styled` 指它，指针、标题这些普通动作和换场规矩跟它走，`deliver` 也只核对它。
   - 页面写英文，菜单、按钮、提示这些没写明的字会自动变成英文，折行、字号和打字速度也跟着变，不用加参数。写新动作时，默认文字用 `K.language.say("开始","Start")`，量宽度用 `K.language.em`，长句折行用 `K.language.fit`，打字时长按 `K.language.beats` 算，别数字符个数。
   - 文档写的动作名、代码里的实现和 `primaryTransition` 由 `style validate` 核对，对不上就报错。
   - 用了 `oil-style.js` 的工程，`deliver` 会自动按那套风格核对，结果在 `out/drift-report.json`。
   - 接连出现的一组东西用哪种音色由 `audio.groupTone` 决定：`keys` 柔和电钢，`mallet` 木琴，适合纸、白板与印刷，`chip` 老电脑短音，`glass` 玻璃铃，适合暗色与光学。没写就是 `keys`。节奏谱里轻敲、重落、轻扫用什么实录由 `audio.marks` 决定，如 `{"tap":{"sample":"ctrl-key"}}`，没写用通用的一套。
2. **可视化风格目录与自建包并入**：
   ```bash
   node <SKILL>/kit/oil.mjs build-explorer --build-catalog --out catalog.html   # 能用的全部风格
   # 用户也可为自己的风格库一键生成离线可视化目录页：
   node <SKILL>/kit/oil.mjs build-explorer --build-catalog --styles-dir ~/.oil-video/styles --out ~/.oil-video/styles/catalog.html
   ```
3. **冲突裁决优先级与三列防走样检查（`drift-check`）**：
   - 优先级固定为：**真实产品原貌保真（`layer: "product"` 永不篡改） > 本次项目显式覆写 > 拓展包 `confirmed` > 拓展包 `suggested` > 底座中性默认**；
   - 混用多个风格包必须显式声明各自 `--scope`（`authoredGraphics` / `editorialCamera` / `addedAudio`），同优先级同字段冲突直接退出 `1` 报错；
   - `drift-check <PROJ> --style <STYLE>` 独立输出 `hardDelivery`、`styleAdherence`、`antiTemplateCopy` 三列结果，绝不以单一打分掩盖硬伤。
