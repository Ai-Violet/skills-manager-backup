---
name: "ios-mobile"
description: "用户指定「iOS 风格」（原名触控手机）或手机、平板触控界面的风格制作视频或比较方向时加载。"
license: MIT
metadata:
  version: "2.5.0"
  oil_video_extension: true
  style_id: "ios-mobile"
  base_skill: oil-video-v2
  min_base_version: "9.18.1"
---

# iOS 风格

名字只说明画面像哪一类界面，与 Apple 公司无关。

手指沿着声音拖、往下拉开、按住再松手，走到哪，答案露到哪。每件事的画面现想现写，这里只带屏幕、手指和拖拽的手感。

先看 [scenes.jpg](scenes.jpg) 里六种拽法，再读 [VIDEO_STYLE.md](VIDEO_STYLE.md)，然后想画面。动作看 [signature.mp4](signature.mp4)。颜色与尺寸的确切数值在 [style.tokens.json](style.tokens.json)。真实产品保持原貌。

在 Oil Video 安装目录运行。STYLE 指向本包目录，PROJ 指向项目目录，RATIO 使用约定画幅。先套用风格，草图和动画都按说明做，什么时候给人看、什么时候出片，按 Oil Video 主流程。

```sh
node kit/oil.mjs style use "$PROJ" --style "$STYLE"
node kit/oil.mjs style cues "$PROJ"
node kit/oil.mjs deliver "$PROJ" --ratio "$RATIO" --style "$STYLE"
node kit/oil.mjs look "$PROJ/out/final.mp4"
```
