# macOS 风格（`macos-desktop`）

## 视觉意图

有人正坐在自己电脑前办一件事，我们从他肩膀后面看过去。一张壁纸铺满全屏，光从后面透过来，玻璃染上它挡住的颜色，阴影说明谁在前面。看点是真：窗里是正在用的东西，动一处，别处真的跟着变。

动手前先看 [scenes.jpg](scenes.jpg)，六件事六种摆法，有的一扇窗也没有。学怎么想，别照抄内容。

## 画面怎么想出来

**先用一把尺子：他自己的电脑上，真会出现这个画面吗？** 真软件里有名单、工具条、选中的那一行、没填完的一格。只有一行大字和一张插画的窗，是幻灯片套了个边框，换掉。

**从生活痕迹里找故事。** 文件名、时间、剩几分钟、没发出去的草稿，都比旁白会说话。“海报_最终_不改了_改.png”摆在桌面上，不用解释，看的人已经笑了。先想这件事会在电脑上留下什么，再决定开哪扇窗。

**手上一件，来路一件。** 屏幕上只留正在用的那扇窗，和它从哪来的那一处。两样本来不在一起，碰上才有意思：代码里改一个数，旁边的网页圆了；信里写着“详见附件”，下面是“没有附件”。第三样上来之前，先收走一样。题目只有一样东西，就只放一样。

**用玻璃说话。** 玻璃好看，是因为后面有东西。让它压在照片的明暗交界上，拖过去，看它一路变色；后面是一片灰，玻璃就白做了。壁纸也是内容：调一下色温，整张桌面一起暖起来。

**远近就是镜头。** 用 `F.close`、`F.wide` 走。一小块玻璃放在满屏照片的角落，是安静；一个发送键占掉半个屏幕，是紧张。同样的窗，远看、近看、只看一个角，是三个画面。

## 每件事换一种摆法

先定这一幕看哪里，再定要不要窗。桌面上散着一堆文件；照片铺满，只留一条调色板；一扇长窗横贯左右；镜头近到只剩一个按钮；一大一小前后压着；几扇一起退开，挑一扇。相邻两幕别用同一种。旧窗收走了，新的再来。

## 画得好看

- 一眼只有一个主角。窗里只放这一刻要读的几行，行数不够就让它空着，别拿假内容填。要看的那一处最大、最亮，写结论的字不小于 42。壁纸露出一半以上才透气。
- 界面照真的来，数据要真。画面撑不住时，把正在讲的那样东西做大，别补一张装饰插画。
- 抠好的实物直接摆在壁纸上，比窗大也行，脚下留一小片软影，让一扇玻璃窗压住它一角，就进了这张桌面。讲哪个软件，图标用它的 logo；窗开得够大、字读得清，窗里才放真截图。
- 前窗清楚，后窗退静。毛玻璃和软影是它的本色，留着。壁纸要有明暗起伏。

## 动作与节奏

每次变化都有手先到：点、拖、滚、敲。手到了犹豫一下，比立刻点下去更像人。拖着的时候，被管的东西同时变，别等松手。变完停一拍，让人看清。

桌面有几样难写对：焦点、后窗退灰、指针轨迹、手贴着把手不掉。这些带好了，内容和摆法全由你写：

```html
<!doctype html><meta charset="utf-8"><body>
<script src="/__kit__/oil-runtime.js"></script><script src="oil-style.js"></script><script>
const S = OilKit.styled
const D = S.desktop(document.body, {wallpaper:"/__kit__/wallpapers/waves-arctic.jpg", tone:"light", app:"显示", time:"18:40"})   // 壁纸、菜单栏、托盘、指针
S.window(D, {id:"tone", title:"屏幕色温", app:"显示", open:true, place:D.V ? {x:.08, y:.52, w:.84, h:.24} : {x:.60, y:.52, w:.36, h:.36},   // place 是占可用区域的比例，body 写你自己的界面
  body:`<div style="display:flex;justify-content:space-between"><span>冷</span><b id="k"></b><span>暖</span></div><div style="position:relative;height:calc(10*var(--u));margin-top:calc(46*var(--u));border-radius:9px;background:linear-gradient(90deg,#6aa8ff,#ffb45c)"><i id="knob" style="position:absolute;top:calc(-20*var(--u));width:calc(50*var(--u));height:calc(50*var(--u));margin-left:calc(-25*var(--u));border-radius:50%;background:#fff;box-shadow:0 2px 10px #0005"></i></div>`})
const $ = id => document.getElementById(id)
S.dragControl(D, {el:$("knob"), at:1.1, dur:1.7, apply(k) {   // 手拖着把手走，k 从 0 到 1，它管的一切写在这里
  $("knob").style.left = 12 + 74 * k + "%"; $("k").textContent = Math.round(6500 - 3100 * k) + " K"
  D.wall.style.filter = `sepia(${.5 * k}) saturate(${1 + .1 * k}) hue-rotate(${-10 * k}deg)`
}})
const F = OilKit.shots(D)                          // 镜头和动作从 F 走，桌面由它带着跑
F.close("tone", {at:0, fill:.86, hold:1.6})        // 先凑近看手拖那一下
F.wide({at:3.1})                                   // 再退远，整张桌面都暖了
window.DURATION = 4.6
window.renderAt = t => F.render(t)
renderAt(0)
</script>
```

镜头和动作写法见底座的 `references/shots.md`，看哪扇窗就写它的编号，窗挪了镜头自己跟。`F.stack`、`F.leave` 用在你自己放上来的东西上，窗口的开合用下面这些。

`D.point(秒, 元素或坐标, {click:true})` 带指针去别处，`D.work` 放桌面上的散东西，`D.dock.el` 可以藏起来。指针默认黑色，用户说换颜色才写 `S.desktop(document.body, {cursor:"#0A66FF"})`，箭头、手和点击的圈一起变。

东西要像真被碰到：`D.tow(照片, {t:2, to:另一扇窗里的空位})` 叼过去，`D.tow("窗的编号", {t:1, to:[x,y]})` 拖整扇窗，下沿慢半拍。`D.toss` 甩开，`D.poke` 点一下会陷下去。

还有几下现成的，用得上就用，不用也能做出好片子：`S.windowOverview` 几扇窗一起退开、挑一扇；`S.openWindow` 从图标里长出来，写 `close` 会自己去点收起；`S.quickLook` 把小图拿到眼前再铺满；`S.dropFile` 拎一张图放进另一扇窗；`S.spotlight` 打一句话问出答案。赶时间时 `S.fact`、`S.photo`、`S.say`、`S.bars` 能直接填窗，填完要问一句像不像真软件。

## 做完这样看

遮住旁白，看得出这个人在办什么事、卡在哪里吗？把任意一帧当成截图发给朋友，他会以为是真的吗？有没有一处，看的人会说“我也这样”？六个画面缩成小图排在一起，像不像同一张？哪条不成立，回去换那一幕，不加字。

## 红线

1. 没有手先到，东西不变。
2. 菜单栏写的应用，和最前那扇窗是同一个。
3. 照片和数字登记来源，编的内容会让人当真时写明示意。
