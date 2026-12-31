# Oil Video 风格拓展包总览（3 套）

配合底座 [Oil Video](../SKILL.md) 使用。可打开[离线预览](catalog.html)看图选风格，或点击下表的 ID 阅读视觉意图。用户没说风格时默认用无边白板，口播讲解默认用平面，不套风格。候选包使用前请按题材和画幅试拍。

| 风格 ID | 名称 | 看见什么 | 状态 |
| --- | --- | --- | --- |
| [`freeform-canvas`](freeform-canvas/VIDEO_STYLE.md) | 无边白板 | 一块画布，边讲边往上添 | 已验证 |
| [`ios-mobile`](ios-mobile/VIDEO_STYLE.md) | iOS 风格 | 手指走到哪，答案露到哪 | 候选 |
| [`macos-desktop`](macos-desktop/VIDEO_STYLE.md) | macOS 风格 | 坐在自己电脑前，看一件事被办成 | 已验证 |

## 使用

按[风格协议](../references/style-spec.md)在 Oil Video 安装目录执行下列命令。先看这套的 `signature.mp4` 和 `VIDEO_STYLE.md`，再想画面。做完按底座的办法出片，再用 `look` 检查。

```sh
STYLE="freeform-canvas"
node kit/oil.mjs style use "$PROJ" --style "$STYLE"
```

这些风格使用 MIT 许可。

样片中使用的 Sound 音效由 AI 生成，不随风格代码授权，详见[音效来源](../kit/sound-library/LICENSES.md)。

风格附带的字体都按 SIL OFL 授权，来源和许可写在那套风格的 `fonts/README.md` 里，如[无边白板](freeform-canvas/fonts/README.md)。

底座与子包配套使用。catalog.html 按本目录里的风格生成，可离线打开。iOS、macOS、Notion、Windows 这些名字只说明画面像哪一类界面，本产品与这些公司无关，包里自带的桌面图符是原创的。
