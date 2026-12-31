# Oil Video

做视频时的工具箱。画面和做法由你自己定，做完用它看片、听声音、查错，任何 mp4 都能查。

想用网页做动画时，也可以用自带的引擎，它提供确定性 60fps 渲染、画布运镜与分轨混音。光标可连续穿过路点，画面和拟音可共用接触时刻。接连出现的几样东西声明为一组，音效会跟着配乐的调走，最后落稳。

不选风格就能用，默认是平面的无边画布。也可以装上或自建风格，或从获授权的参考视频提取节奏、色板与镜头证据。

## 交付与兼容入口

在任意目录调用安装包的 `kit/oil.mjs`。旧 `style-spec.mjs`、`audio-kit.mjs`、`dom-render.mjs` 分别迁移到 `node kit/oil.mjs style`、`audio`、`render`，其余常用脚本去掉扩展名作为子命令。浏览器引用 `/__kit__/oil-runtime.js`。

`blocking` 和必需核验缺失决定退出码。静态讲解、停顿、节奏与风格建议见 `advisory`，无需改动即可导出。草稿显式标识，24 fps 可正式交付。如何登记留白、核验主体变化和处理旧报告见[排障](references/troubleshooting.md)。

口播模式不自动抬高弱拟音，短音效上限 −24 dBFS，可不配拟音。

草片与正式版以画面时长为准，`--vo` 要求非静音口播。包络无法定位时按 `voice-unverified` 回听。再次交付时，上一版自动收进 `versions/`。外部预混单独传 `--premix`。[代码许可](LICENSE)和[音频来源](kit/THIRD_PARTY_LICENSES.md)分开记录。

## 安装

整个包是一个目录，原样放进宿主的 Skill 目录即可，不用拆开。带风格的版本把它们放在 `styles/`，用浏览器打开里面的 `catalog.html` 可以看图挑选。

在 Windows 的 PowerShell 里，装好 Node.js 22+ 和 Git 后，免费版运行 `npx.cmd skills add oil-oil/oil-video`，已购买 Pro 则运行 `npx.cmd github:oil-oil/oil-cli install oil-video-pro`。两者选一个即可。

更新时整包替换。自建风格放在 `~/.oil-video/styles/`，不在包内，更新不会碰到。

- **Pro 版**：运行 `npx github:oil-oil/oil-cli update oil-video-pro`。你直接改过包里的文件时，旧的整份会先备份到 `~/.oil-video/backups/`。
- **免费版**：用当初安装它的办法再装一次。

Pro 版会自己留意新版：平时跑命令时在后台查一次版本号，一天最多一次，不耽误做片。查片或出片成功后提一句，同一版只提一次，你说更新才更新。查询只下载 `video.oiloil.org` 上公开的版本列表，不带任何用户、工程和本机版本的信息。没网或查不到就跳过。不想要时设置环境变量 `OIL_NO_UPDATE_CHECK=1`。

## 兼容性与依赖

- 出片需要 Node.js 22+、Chrome 或 Chromium、`ffmpeg` 和 `ffprobe`。只有校验扩展风格才需要 Ruby 和 YAML。
- Windows 11 也能用自带的 Edge。PowerShell 拦下 `npx` 时可用 `npx.cmd`。FFmpeg 解压后，在同一窗口运行 `$env:Path = "C:\工具\ffmpeg\bin;$env:Path"`，把目录换成实际路径。
- 已在 macOS 和 Windows 11 验证出片。照片三个系统都能自动抠，视频抠像只有 macOS 14 以上能用。Windows 需手动核对画面文字和人脸裁切。Linux 待实机验证。
- **内置免联网资产**：内置音效和配乐，含 Freesound 的 CC0 录音与 Sound 生成音频，商用范围见[音频说明](kit/THIRD_PARTY_LICENSES.md#audio)；网页抓拍与免 Key 开源素材检索（Wikimedia / NASA / Archive / Freesound CC0）按需联网。

## 配置

- `--style` 写风格名或目录，查找顺序见[风格协议](references/style-spec.md)。

## 使用

从 [SKILL.md](SKILL.md) 开始。看粗片、试一段、检查成片都用 `look`，`cues` 排声音，`deliver` 出成片。

静态网页配字幕、指针和运镜时，可以用[分层工程](references/render-performance.md#静态页面和字幕分层)按段重出。检查记录随视频分片留在本机工程的 `out/` 里。任意网页仍可照常逐帧绘制。

做新片时，AI 先给你三个完全不同的方向让你挑，你没说过风格，就同时问你要什么风格。不挑就用默认的平面无边画布，想要 3D 说一声就整条做成立体。口播讲解默认用平面。之后再停两次等你：先看脚本和分镜，再看带声粗片。想让它一口气做完，就说“全自动”，它自己选方向、用默认风格，脚本和分镜照样给你，由另一个没看过前文的 AI 替你看这两次。

每个画幅各用一个项目目录。专项调试见[底层命令](references/troubleshooting.md)。风格包与参考片学习见[风格协议](references/style-spec.md)和[学习流程](references/replication.md)。

开发回归只在源码仓库根运行 `node tests/run-all.mjs`。单独核对某个安装目录时运行 `node tests/test-kit.mjs`，并将 `OIL_VIDEO_SKILL_DIR` 设为待测安装目录。发行包不包含测试脚本或开发夹具。

## 适用边界与数据权限

- **适用范围**：产品发布片、口播补充镜头、原理科普、外部视频无源码学习复刻与跨题材风格复用；不用于静态图文海报、传统 PPT 演示稿或普通网页业务开发。
- **写到哪里**：渲染、审片页和日志写进你指定的工程目录 `<PROJ>`，不改原始视频、录音和别的代码仓库。工程之外只用 `~/.oil-video/`，放自建风格、抠图和听写用的模型，Pro 的素材库也在这里：交片时，用进成片的外来图片会自动存进去。
- **谁会看到内容**：工程和素材不会传给 Oil Video，渲染、抠图和听写都在你的电脑上做。你用的 AI 会读文案和口播的文字稿，检查画面时会看截图，能看视频的 AI 还可能打开原片，这些内容会交给它背后的模型。
- **要联网的地方**：搜图和下载素材、第一次自动抠图下载模型、抓网页，以及 Pro 查新版。
- **发布前**：核对 `CREDITS.md` 和外部素材的授权。标了 `layer: "product"` 的真实截图与录屏保持原貌，不会被风格改动。
