# 画面里的东西从哪来（media-sourcing.md）

> 上级入口：[SKILL.md](../SKILL.md)。这里讲画、生成、截图、搜图和抠图，还有 `OilKit.optics` 安全用法与商用合规（叙事脚本、清晰度铁律与选曲规则统一见 [craft-and-flow.md](craft-and-flow.md)，口播项目核验见 [talking-head.md](talking-head.md)）。

---

## 一、先定怎么来

照分镜一样一样定。用户给的、真产品的先归第 2、3 条，其余默认画，画不出来才往下走。

1. **直接画（默认）**：过程、关系、对比、抽象的概念，用页面、SVG 或 Canvas 画。钥匙、手机、信封、箱子这类日常东西有[画好的](shots.md)，`OilKit.thing("钥匙")` 直接拿来用，立体场景有[带厚度的](solid.md)。
   - 画这件事本身：谁动了什么，前后差在哪。别把词换成一样东西，讲安全就放锁，讲快就放火箭。
   - 画出来和所选风格是一套：同样的颜色、线宽、圆角和字。形状干净，靠大小、对齐和留白好看。不做歪歪扭扭的手绘感。非得看见表情的事可以用[角色](actors.md)来演。平面风格不加假木纹、假皮革和一圈厚影子，[立体场景](solid.md)不受这条限制。
   - 大到能当主角，会动的部分拆成单独的元素，这样才能跟着讲的话变。
2. **用户给的素材，照用**：真实录屏、真人口播、自有实拍与品牌配乐。经 `node kit/oil.mjs assets add` 登记本地副本与 SHA-256；真实画面标 `layer: "product"` 绝不被风格包改色。
3. **真实的产品、界面和 logo，用官网的**：
   - **画面默认不露域名和网址**。先用产品名或页面标题辨认对象。截图、录屏和拟真的浏览器外框都要看，连同字幕、角标和转场中短暂露出的部分一起查。优先取景避开，必要时遮住地址文字，保留原件、来源记录和应有的署名。用户要求展示、地址本身是讲解对象或授权要求原样标注时，保留必要部分。
   - 并列介绍网站、应用或工具时，每个名字旁配上对应的官方图标，逐个核对产品、版本和出处。统一视觉大小并保留原比例。缺可靠图标先用清楚的名称，标记待补，别用相似品牌或随手画的符号冒充。
   - 展示真实官网、文档或后台时，用 `node kit/oil.mjs capture-asset`（满幅 `--scale 2`，**需 2–3× 局部推近必须用 `--scale 3|4` 或 `--selector` 4× 局部裁图**；多步交互用 `--steps steps.json --proj <PROJ>` 一键完成 `goto/hide/fill/scroll/hover/click/shot` 并自动以 `layer: "product"` 入账）或在需要登录时通过已获授权的本地浏览器抓取。
   - 讲到哪个产品，要截就截它公开的页面，内容不改；别去截收费图库绕开授权。
   - 非要真实的手部动作或街景，就用一小段视频，不拿静态图硬充。
4. **必须像真的物件，生成或自己拼**：
   - **手上有生图工具就用它。** 哪一家都行，写清是什么东西、什么角度、什么光，背景要透明。只能出实底的，要一张干净的纯色底，再用下面的 `cutout` 抠。几张一起用的，写同样的光和角度。
   - 生图多半按张收费：先把要哪几张、各放在哪一幕列给用户，他同意了再生成。等的时候先做别的，那几处用框占着。
   - 真实的产品、logo、界面、认得出的真人和新闻画面不生成。画面会让人当真的，在旁边标“AI 生成”或“示意”。
   - 登记写明是生成的：`assets add "$PROJ" --file assets/cup.png --id cup --kind image --role image --license "AI 生成" --author 工具名 --verify private`。交片时告诉用户哪几张是生成的。
   - 没有生图工具，杯子、台灯、电池这类物件在页面里直接拼，见[自己拼一个真材质的物件](effects.md)。
   - Blender 等软件出成视频，或出序列帧再合成（`ffmpeg -framerate 30 -i 帧/%04d.png -c:v libx264 -pix_fmt yuv420p assets/镜头.mp4`），放进 `<PROJ>/assets/`，用 `assets add … --license 自制 --verify private` 登记。页面里放 `<video src="assets/镜头.mp4" muted>`，`renderAt` 里写 `OilKit.media.syncVideo(v, 片中秒数)`，画面就跟着时间走，慢放、定格、几个镜头接着切都行。动作的重音先定在谱上，再按这些秒数去软件里打关键帧，声音自然对得上。
5. **搜图库（`node kit/oil.mjs stock`），只在题目讲的就是它时用**：某个真实的地点、一件具体的东西、历史画面、自然景象，要看真的才算数。
   - 来源是 Wikimedia / NASA / Internet Archive / Freesound CC0，都不用 Key；`node kit/oil.mjs stock fetch --normalize-video` 自动转为帧精确 H.264（`-g 15 -bf 0`）并入账。
   - 一条片子只搜两三处，不拿不相干的风景铺底。配乐优先走 [craft-and-flow.md](craft-and-flow.md) 的精选已实听乐库，严禁盲下未听的野曲。

### 透明底的实物、视频和 logo

**先挑，再抠。** 搜来的照片先看光线和颜色，灰的、暗的抠下来也不好看；再看主体有没有拍全、挡住，边长够不够它在画面里的大小。不用认得出的真人脸。

```sh
node kit/oil.mjs stock search --kind image --query "mechanical keyboard" --limit 12 --sheet 候选.jpg
```

打开候选图照着编号挑。用一两个常见的英文词，一次搜一个词，同时开几个它会自己排队，图库忙时也会自己放慢再试。换两次词还没有合适的就别找了，回到上面，画、生成或者自己拼。

```sh
node kit/oil.mjs stock take "$PROJ" --sheet 候选.jpg --no 3 --as keyboard --name 键盘   # 下载、抠好、登记署名，得到 assets/keyboard.png
```

加 `--look outline` 直接做成贴图，加 `--whole` 整张都要，存成 `assets/名字-photo`，后缀跟着原图，以回执里的 `file` 为准，里面有认得出的人加 `--person`。

自己手上的照片和视频，用 `cutout` 抠：

```sh
node kit/oil.mjs cutout 键盘.jpg --out 键盘.png                    # 自动认出主体
node kit/oil.mjs cutout 键盘.jpg --out 键盘.png --fine             # 换精细的重抠
node kit/oil.mjs cutout 猫.mp4 --out 猫.webm --from 2 --to 6       # 视频逐帧抠，出透明底，声音不带
node kit/oil.mjs media-prep fetch-logo figma.com --out figma.svg   # 官网页头上的 logo
```

**抠完自己看一眼，不用等用户说。** 回执里的 `look` 是一张对照图：原图、浅底、深底。边上留着旧背景、少了一条腿、头发糊成一片，就加 `--fine` 重抠一次再看。认错了东西，用 `--pick 62,40` 点名它的中心。`cutOff` 说原片没拍全，那一侧就是平的，藏到画面边上或换一张。

- 精细的第一次要下载约 250 MB 的模型，Windows 和 Linux 上第一次抠图就会下，先跟用户说一声要等一会儿，只下这一次，断了再跑会接着下。之后一张几秒，没有显卡约半分钟。
- macOS 14 以上默认用系统自带的，快，毛发和细腿差一些。别的系统默认就是精细的。
- 玻璃、薄纱这类透明的东西，抠下来还带着原来背景的颜色。换一张深浅合适的，或者自己拼。
- logo 和扁平的图标别用自动抠，白色的部分会被当成背景抠掉。用 SVG，或者 `--plain`。
- 自己抠的要连原图一起登记，署名跟着原图走。

**做成贴图。** 抠好的图一条命令换样子，原图不动，不满意换一种再跑：

```sh
node kit/oil.mjs sticker 键盘.png --look outline --out 键盘-贴图.png
```

| `--look` | 样子 | 适合 |
| --- | --- | --- |
| `outline` | 一圈白边，像模切贴纸 | 最常用，什么底都行 |
| `torn` | 毛糙的撕纸边 | 手账、剪报、老物件 |
| `mono` | 压成一种墨色的网点，`--ink "#1f4fd8"` 换颜色 | 把几张不搭的照片统一起来 |
| `lift` | 不加边，只有一层轻影子 | 浅色底，东西要像飘着。深色底上看不出影子 |

有边的三种自带一圈细灰边和贴着纸的薄影子，白底上也看得出是贴上去的，别再另加影子。你自己挑时，一条片只用一种；用户在画布上给哪一幕选了别的，照他选的做。

**放。** 照片和 logo 用 `<img>`，透明视频照上面 Blender 那条的 `<video>` 写法，换成 `.webm`。要像本来就在画面里：大小合常理，光的方向和旁边一致，站在台面上的，脚下补一小片贴地的软影；浮在白底上的不用影子。

**界面用截图还是简化着画，看手机上读不读得清。** 要看的那一处能放大到读得清，就用真截图，裁到只剩那一处。读不清就别放，改用真 logo 加一小块简化的界面：只留这一步真会点、真会变的东西，照真实操作来动，旁边标“示意”。

**logo 保持原样。** 不改颜色、不拉伸、不拆开重画；底色太深看不清，换官方的反白版。拿不到就去它的品牌素材页下 SVG（搜“名字 brand assets”）。讲到哪个产品才放哪个，别摆得像两家合作或官方出品。logo 和产品截图用 `assets add … --role logo --license 商标归原公司 --verify private` 登记，截图写 `--role screenshot`，来源写官网，这样才会进 `CREDITS.md`。别的 `private` 不写进署名，出片回执的 `privateAssets` 里会点名。

视频抠像要 macOS 14 以上，别的系统找本来就是透明底的。照片自动认不准时，沿轮廓报点：

```sh
node kit/oil.mjs cutout 相机.jpg --grid 格子.jpg                      # 印一张带百分格的，打开看
node kit/oil.mjs cutout 相机.jpg --out 相机.png --points "6,40 9,28 18,20 …"   # 二三十个点，大概准就行，线会自己往边上靠
```

底色干净的产品图用 `--plain`，圆的用 `--oval 圆心x,圆心y,半径x,半径y`，中间有洞加 `--hole "x,y …"`。毛发散、和背景一个颜色，加 `--loose` 连背景松松剪一块。还不行就不抠，做成带白边的相片。

---

## 二、安全使用 `OilKit.optics`（绝不把文字糊成一团）

在项目入口加载一次 `<script src="/__kit__/oil-runtime.js"></script>`（默认全参为 `0`）：

- **`OilKit.optics.applyCameraLens`**：
  - 展示可读文字或真实软件截图时，**保持 `dofPx: 0, halation: 0`**（开模糊会触发 `blur-over-readable-ui` 建议，需人工确认可读性）；平面展示保持 `rx/ry/rz = 0`（底层自动跳过 3D `perspective()` 避免 Chromium 纹理变软）；
  - 确需 3D 轻微斜拍微距时，使用[底层导出命令](troubleshooting.md)并显式传 `--dsf 2`（2× 超采 Lanczos 锐利下采样）并在 1:1 裁图确认字边锐利；
  - `dofPx`、`halation` 仅允许用于无字纯氛围背景层（且容器须标 `data-blur-ok="backdrop"`）。
- **`OilKit.optics.drawPhotoWall`**：配合 `node kit/oil.mjs stock batch` 做出从单张锐利主图拉远为高密度摄影墙的尺度反差。
- **`OilKit.optics.speedRamp` & `slowMoBeat`**：解析积分变速与端点零漂移的不跑拍局部慢放，完全兼容乱序帧回采。

---

## 三、合规与发布前核验

- `node kit/oil.mjs stock` 的 `verified` 表示解码与 SHA-256 及元数据许可过滤通过；**对外公开发布商业广告前，仍须人工复核原链接页的人物肖像权、商标权与第三方条款**。
- 外部素材先登记，私有原声用 `--verify private`。deliver 和 export 共用守卫，按路径和摘要对照渲染请求、外部拟音、配乐和口播，外部路径导入的原声按副本摘要比对。未使用的预加载也会计入请求，先移除多余引用。无清单时查看 `assetCoverage.uncovered`，须另行核对授权。内置实录和配乐在混音时按目录摘要校验。正式导出后逐项核对 `out/audio-used.json`（有用音记录时）和 `CREDITS.md`，空署名不能证明已获授权。

导出页只加载本地、内嵌和当前页面生成的资源。CSS 背景、视频、音频和绘制到画布的外部文件应先导入项目。浏览器实际请求的本地媒体也包括预加载项，有清单时请一并登记。清单与摘要只证明文件和声明一致，发行授权由发布者核对。
