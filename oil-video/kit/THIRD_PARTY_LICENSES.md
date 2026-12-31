# Phosphor Icons — hand-pointing, hand-open and hand-grab

Phosphor Icons Duotone (MIT License) — https://phosphoricons.com
https://github.com/phosphor-icons/core/blob/main/LICENSE
Copyright (c) 2023 Phosphor Icons

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## 精细抠图用到的模型（不在包里，第一次用到时下载）

- BEN2 Base，Prama LLC，MIT。用的是 [onnx-community/BEN2-ONNX](https://huggingface.co/onnx-community/BEN2-ONNX) 转好的 ONNX 文件。
- ONNX Runtime Web 1.31.1，Microsoft Corporation，MIT，https://github.com/microsoft/onnxruntime 。

## three.js（kit/vendor/）

立体场景用的 three.js 0.180.0，MIT，Copyright © 2010-2025 three.js authors，https://github.com/mrdoob/three.js 。许可全文在 [three-LICENSE](vendor/three-LICENSE)。

## Audio

[音效](sound-library/LICENSES.md)与[配乐](music-library/LICENSES.md)逐项列出来源。Freesound 录音按各自标注的许可使用。代码许可不覆盖音频。

**可以把本库的 Sound 音效、环境声和器乐配乐混入商业视频。** OpenAI 的[声音生成说明](https://help.openai.com/en/articles/20001764-generating-sound-in-chatgpt-and-codex)将视频列为用途。[使用条款](https://openai.com/policies/terms-of-use/)规定，在适用法律允许的范围内，生成者与 OpenAI 之间的输出权利归生成者。[商用问答](https://help.openai.com/en/articles/6783457-what-is-chatgpt)说明遵守条款和政策时可商用。这是 Oil Video 对本库成片用途的说明。上述材料没有专门说明第三方音频包的再授权或单独转售。

发布前请人工核对第三方权利，遵守当地法律和平台的 AI 标注要求，不把生成音频说成人工创作。按[分享与发布政策](https://openai.com/policies/sharing-publication-policy/)在社交媒体分享生成结果时，需人工审查并清楚标明 AI 生成。输出可能相似，无法保证独占、取得著作权或不侵权。[服务条款第 8 节](https://openai.com/policies/service-terms/)另规定，ChatGPT 语音对话中的语音回复仅供非商业使用，不能作为音频文件分发或重新打包。本库不含这类回复。

## Wallpapers (kit/wallpapers/)

这 12 张壁纸为 Oil Video 项目原创程序化作品，版权归本项目贡献者，按[项目 MIT 许可](../LICENSE)提供。生成器 `kit/_internal/wallpapers.mjs` 仅使用解析曲线、渐变、固定种子微扰与本机 FFmpeg JPEG 编码，无外部图像输入。在底座执行 `node kit/_internal/wallpapers.mjs NEW_DIRECTORY` 可另存生成结果。不同编码器版本的字节可能不同。[壁纸索引](wallpapers/wallpapers.json) 记录脚本与发行文件 SHA-256。

- `silk-tahoe.jpg` · `784fc102892cb876159690dadfcfaab9d84864d31413d1a9de45dc0625adbfba`
- `waves-arctic.jpg` · `d0044708a17ba39b05685ff95eadb6feb3043eed30eb3c0cd924aa565566af40`
- `fold-tide.jpg` · `fae1bae2025b92a1b59ddf4527114ea2957ad9920704691a0d15160b6ed78fb5`
- `fold-lilac.jpg` · `7aef63dfe94ef84be6de513802aa4604ee57f5e7cb1fbd328b552ad185923944`
- `hills-haze.jpg` · `8b77a727874d8be6032b6deaea8a2944d1a8e4cdec00c8dd82f4217db17b7ba9`
- `arc-blue.jpg` · `ef1d3045d819cc867aa70db38ebbfbde48f7e7e4bb95d4d4a1089deec57b87e9`
- `arc-mint.jpg` · `a734ec5d962376b406b34127e575b9e63c2d1e1d9d905ef9a3708e54ac05912a`
- `petal-blush.jpg` · `d52811b4eec1f82ee623933824c3bbfa64113fa68da1a7d7e6ee73a3564c25a7`
- `silk-blueorange.jpg` · `5956a633c15d19f392750e0568bf49925f8490aab600b81df7a3540c3c661860`
- `waves-aurora.jpg` · `3a4a2d2c7f43ceceb10bcc6304569d0acb199a15786275c43ffb9806ebfbac07`
- `ribbon-graphite.jpg` · `4e1b6abb7caf9793fe0e19382461ba0ad7c1046ab3b3a8f64927551646db61cd`
- `hills-night.jpg` · `c55ba85cc784bb2d63e0084b296107616eed574e9c1a5d46775ea454b1f0f8d5`
