# 无边白板（`freeform-canvas`）

## 视觉意图

一块没有边的白画布。让观众盯住一件马上要变的东西，看它怎么变，变完留下什么。讲到什么再添什么，添上的留着。

**全片以平面为主**，从正上方看，字全都清楚。立体只在讲堆了多高、有多少时露一下。

[steps.jpg](steps.jpg) 看远近和影子，`signature.mp4` 看手感。里面的题目、东西和版式都不是规定。

## 先想清这三句，再动手

1. **第一眼，观众会等哪件事发生？** **第一帧就在事情里，动作已经做到一半**：纸撕开了一半，东西歪出去半截，要满的只差一格。**第一秒内画面要有一次大变化**，不从摆标题、手慢慢走过来开始。
2. **哪一下改变了局面？** 让人看见它卡在哪儿，再看见它过去。
3. **变完，画面上留下什么？** 片子停在变完的那一刻，或者让主角自己做最后一个动作。没有新的意思要说，就不再贴一张纸来总结。

把答案写进分镜的 `see` 和 `move`，**再写上每一刻离得多近**。比如网盘快满了：只看得见最后一格，手里的文件已经碰到边。再推一点，满了，“还能存”变成 0，退远，后面还排着一长串。

写完试两次：遮住标题，前三秒想不想往下看？去掉某个动作，观众会少知道什么？开头和结尾换个题目还照样能用，就是套路，重想。

## 主角

**盖住字，看得出在讲什么吗？**

- **先直接画。** 让会变的那样东西当主角：一段时间、一格额度、一张纸条、一段录音，画它怎么变。要用比喻，得一眼就懂。形状干净，大到占住画面。
- 真产品的界面和 logo 用官网的，用户给的照片照用。别的怎么来，见底座的 `references/media-sourcing.md`。
- 它一变，和它有关的数字、线、字同时跟着变。

## 谁动的手

东西要变，先问是谁让它变的：

| 发生的事 | 手怎么做 | 写法 |
| --- | --- | --- |
| 换位置，归到另一边 | 拖走 | `paper.tow(元素, {t, by:me, to:[x,y]})` |
| 不要了，被淘汰 | 甩开 | `paper.toss(元素, {t, by:me})` |
| 确认、打开、问一下 | 点一下 | `paper.poke(元素, {t, by:me})` |
| 拉长、推近、调大小 | 抓住边跟着走 | `me.path([{t, until, grab:true, to:t => paper.toScreen([x,y], t)}])` |
| 新东西上场 | 拖进来放好 | `paper.put(元素, {t, by:me})` |
| 很多样归成一样 | 它们自己进去，不用手 | `paper.swallow([几样], 主角, {t})` |
| 它自己在动 | 手跟着看、让开，或者慢半拍追上 | `me.path`，不写 `grab` |

- **先想手能不能直接动那样东西。** 箱子是它推过去的，线是它拉长的。别为了让手有事做，另画一个按钮。
- 光标默认黑色。用户说换颜色，比如“光标用蓝色”，写 `S.hand(document.body, {color:"#0A66FF"})`，没说就不换。
- 自动发生的事别演成手在拖。没有事要手做，手就停着。
- 手只有一只。每个动作都返回 `next`，是手能接下一件的那一秒，直接填：`const a = paper.tow(纸条, {…}); paper.poke(纸条, {t:a.next, by:me})`。同一件可以接着拖、接着点。下一处在画面另一头，就再加 0.3 秒，不然手赶得太急。
- 还有：手扫过带动一片 `paper.graze`，手的心情 `mood`。写法见底座 `references/interaction.md`。

## 镜头和节奏

**远近要拉得开。** 从头到尾一个距离，看着像一张网页。

- **要紧的那一刻，观众得看得够近**：那样东西占到半屏以上，字和纹理都看得清。
- **东西又窄又长，就只看它要紧的那一段，把画面填满。** 整个框进来，两边是空的，还是不够近。
- **变完，退到看得见它影响了多大一片。** 差别越大越有劲：一张对一墙，一格对一整年。退出来只多了一两样东西，就先把那一大片做出来。
- **大小也拉开。** 要紧的东西比旁边的大三四倍，别几样一样大排在一起。
- **快慢也拉开。** 冲过去要快，到了就停住。一条片最重的只有一下，对齐谱上的 `L.hit`，后面空出来给人看结果。
- 停下来让人读的时候，镜头不动，这时才安静。画面连着两秒没有新的变化，就该有下一件事了。片尾看清就收，一两秒够了。有人说话时，大动作放在他换气的地方。

```js
const F = OilKit.shots(paper)                  // 镜头和动作都从这里走，画布和手自己跟着
F.close(照片, {at:0, fill:"cover", hold:.2})     // 片子从这张照片里面开始，满屏都是它
F.wide(paper, {at:1})                          // 退远，看这一整块
F.close([照片, 数字], {at:3.4, fill:.8})         // 看近，会让开字幕和人像
F.follow(便签.el, {at:5})                       // 跟着手里拖的那样走
F.flip(纸条, {at:6}); F.leave(旧的, {at:7})      // 不用手的动作，翻上来、叠上去、抽出来、撤走都有
```

`at` 是镜头到位的那一秒，别早于它要看的东西到位，`fill` 是占画面几成，写法全在底座的 `references/shots.md`。同一样东西，要么交给手，要么交给 F。手拖着画布去别处还写 `paper.go([{t:9, x:1500, y:120, by:me}])`。照片要看近，原图宽至少两千像素。自己写移动时，用 `S.curve("flow")((t - 开始) / 时长)` 慢起快走，`"snap"` 一下到位，`"pop"` 冲过头再回来。

## 影子，和偶尔的一次立体

要被手拿、要叠起来的卡片，给它厚度。平时它还是平的，影子自己会变：**贴着纸时又浅又短，拿起来变大变软**，放下再收回去。别自己写影子。

**讲到堆了多高、有多少，才把镜头斜过来**，看完就回正上方。一条片子一次，三四秒，讲别的事就一次都不用。斜过来时在看的那几样清楚，后面的自己虚掉。界面和说明的字留着平的，别搬进房间和桌面。

```js
// 写在 <script type="module"> 里，先摆好元素，再写手和镜头
const B = await S.depth(paper)
B.thick(".card", {d:10})                                // 画布上的元素加厚度。它还是它自己，改字照样变
const cup = await B.model("杯子", {x:900, y:300, w:220})   // 现成物件，名单见底座 references/solid.md。自己建的写 B.add(物体, {x, y})，1 单位 100 像素，z 朝上
F.stack(".card", {at:3, gap:.06})                       // 手和 F 的动作照旧写
paper.tow(cup, {t:4, by:me, to:[400, 300]})
F.draw(新的, {at:6, from:"left", tug:false, under:旧的})    // 塞到它底下，tow 也能写
F.close(".card", {at:8, fill:.7, pitch:65, yaw:-30})     // 斜过来，高的东西自己框得下。pitch 50 到 70，不写就是正上方
F.wide(paper, {at:11})                                  // 回到正上方
B.at([x, y, 高], t)                                     // 这一点在屏幕哪里，画标注线用
```

放在同一处就自己往上叠，底下的抽走，上面的落下来。用 `F.pose` 自己写的动作，高低写 `z`。没有厚度的东西总在有厚度的下面。只贴一件从侧面看的小物件，用 `S.solid` 拼。推得很近、旁边太抢时，用 `paper.focus(主角, {t, until})` 把旁边虚掉。

## 换到画布的另一块

同一件事就在原地接着变。真换话题了，才拖到旁边一块，旧的留在那边。

```js
const b = paper.board({t:12, by:me})      // 自己找块空地方，12 秒起手拖过去。要指定方向写 side:"down"
b.el.innerHTML = "<b>第二个话题</b>"        // 坐标从这一块的左上角算，正好一屏
S.note(b, {x, y, w, text:"结论", t:b.land + .2, by:me})   // b 当 paper 用。b.land 是手腾出来的那一秒
paper.go([{t:40, to:b, by:me}])           // 拖回去看。第一块是 paper
F.wide([paper, b], {at:52})               // 退远，几块一起看
```

新的一块先放好东西，不写 `t`，拖过去就看得见，不能只有标题。人像和字幕放在画布外面。把每一块的内容挂在它自己的 `el` 下，点阵与内容才会一起走。

`paper.width` 和 `paper.height` 是当前画幅的一屏纸面尺寸。换画幅时按这两个数重新排。默认会挑空白抓住，挡到出镜或输入框时按该画幅给 `board` 加 `hold:[.7,.4]`，表示从屏幕宽七成、高四成的位置抓起。

## 画得好看

- 看得最多的时候，一屏四到七样，或者一整片同样的东西算一样。要紧的那一下可以只剩一样，占满画面。主要的字不小于 40。
- **一屏只有一处衬线**：标题，或一句点睛的话。其余无衬线。
- **歪的只有贴上去的东西**，一两度，其余都是正的。
- 白底圆角框（边框 `#D0D8E0`）一屏最多一个。影子只来自 `B.thick`，别的都不加。
- 一条片子一个重颜色，给主角和答案，从头到尾不换，默认蓝色 `#0A66FF`。真有超出和差额，再加粉色 `#FF3D7F`。不整屏铺色。

## 现成的材料

用得上才用。`x y w` 是贴好以后的位置，不写 `t` 就是已经贴着。

```js
S.sticker(paper, {x, y, w, src:"assets/keyboard.png", t:1, by:me})  // 抠好的图、logo，或透明底视频 .webm
S.torn(paper, {x, y, w, text:"提示词 1200 字", t:3, by:me})  // 撕下来的纸条
S.tape(paper, {x, y, w, sec:4, t:4, by:me})  // 录音条
S.film(paper, {x, y, w, frames:[图1, 图2], t:6, by:me})  // 胶片
S.note(paper, {x, y, w, text:"先给三个例子", t:8, by:me})  // 便签，只写结论。换行写 \n
S.button(paper, {x, y, w, logo:"assets/logo.svg", says:["三份资料", "正在写对话", "播客好了"], text:"生成", t:10, by:me})  // 软件里的一步，返回的 done 是做完那一秒
```

- 它们返回 `{el, land, next}`。接着动它，写 `paper.toss(便签.el, {t:便签.next, by:me})`，不是便签本身。`land` 是贴牢那一秒。
- 可加 `h` `tilt` `color` `from:"right"`。照片的贴图效果 `outline`、`torn`、`mono` 一条片只挑一种，别再另加影子。logo 写 `tilt:0` 摆正。
- 自己写的元素先在 `paper.el` 里摆在最后的位置，再 `paper.put`：`from:主角` 是从它身上抽出一份，写成 `[图, 名字]` 一起拖，`soft:true` 让长条跟着弯，`how:"draw"` 拉框，`how:"type"` 打字。

## 能直接跑的一页

学它怎么一张对一墙，怎么凑近看那一下，数字怎么跟着真的张数走。题目、版式、开头和结尾都换成你的。

```html
<!doctype html><meta charset="utf-8"><style>
*{margin:0}body{width:100vw;height:100vh;overflow:hidden;position:relative;color:#0F1215}
#wall *{position:absolute;white-space:nowrap}img{object-fit:cover;border-radius:6px}
</style><body>
<script src="/__kit__/oil-runtime.js"></script><script src="oil-style.js"></script><script>
const S = OilKit.styled, paper = S.sheet(document.body), me = S.hand(document.body), F = OilKit.shots(paper)   // 一张画布，一只手，镜头和动作从 F 走
const V = innerHeight > innerWidth, COLS = V ? 5 : 7, W = V ? 184 : 232, H = V ? 184 : 142, GAP = 16
const pic = n => `/__kit__/wallpapers/${n}.jpg`                                       // 占位的图。换成你画的、生成的，或用户给的
const rest = ["hills-haze", "petal-blush", "silk-blueorange", "arc-mint", "fold-lilac", "hills-night", "silk-tahoe", "waves-arctic", "fold-tide", "arc-blue", "ribbon-graphite"]

// 1. 先把东西都摆好：35 张照片，24 张是同一张
paper.el.innerHTML = `<div id="wall">
  <b style="left:${V ? 48 : 104}px;top:${V ? 150 : 70}px;font:600 ${V ? 92 : 104}px 'Board Italic','Board Serif',serif">同一张壁纸，存了 24 遍</b>
  <b id="count" style="left:${V ? 48 : 1500}px;top:${V ? 300 : 62}px;font:700 120px 'Board Sans','PingFang SC',sans-serif"></b></div>`
const wall = document.querySelector("#wall"), count = document.querySelector("#count")
const all = Array.from({length:35}, (_, i) => {
  const other = [2, 5, 8, 12, 14, 15, 20, 22, 24, 28, 30].indexOf(i), e = document.createElement("img")
  e.src = pic(other < 0 ? "waves-aurora" : rest[other])
  e.style.cssText = `left:${(V ? 48 : 104) + i % COLS * (W + GAP)}px;top:${(V ? 480 : 252) + (i / COLS | 0) * (H + GAP)}px;width:${W}px;height:${H}px`
  return Object.assign(wall.appendChild(e), {same:other < 0})
})
const hero = all[17], copies = all.filter(e => e.same && e !== hero)

// 2. 镜头：满屏是一张图，一把拉小，才看见满墙都是它。要紧的一下凑近看，变完退远看少了多少
const L = OilKit.rhythm({bpm:104}).line("二十四遍", "~- o ---- _..:!'------", {at:.2})      // 最重的一下是 L.hit
F.close(hero, {at:0, fill:"cover", hold:.25})
F.wide(paper, {at:.95}); F.close(hero, {at:L.hit - .3, fill:.55, hold:.45}); F.wide(paper, {at:L.hit + 1.1})

// 3. 手按住一张，重复的全被吸进去。数字跟着真的张数走
me.path([{t:L.hit - .02, to:hero, rx:.62, ry:.6, press:true}])
const eat = paper.swallow(copies, hero, {t:L.hit, gap:.045})

window.DURATION = Math.max(eat.land, L.hit + 1.1) + 1.4                                // 停在变完的那一刻，看清就收
window.renderAt = t => {
  const left = 35 - eat.lands.filter(a => t >= a).length
  count.textContent = left + " 张"
  count.style.color = left < 35 ? "#0A66FF" : "#0F1215"
  F.render(t); me.render(t)                                                            // 先摆东西和画布，最后手
}
renderAt(0)
</script>
```

## 做完这样看

每秒截一张缩成小图连着看：有没有近得占满画面的，有没有远得看见一大片的？全都一样大，就回去想哪一刻该凑近。`look` 报“开头没劲”“太平了”，先看主角变了没有，再把远近拉开。报别的毛病，只修那几帧，别把动作改小、改慢。

## 红线

1. 有人、有情绪的事可以画角色来演，线条和颜色跟白板一套。不画只为好看的插画，不拿胶带、邮票凑热闹。
2. 没有来由就不变。
3. 数字对，出自同一个来源。编的内容会让人当真时，在它旁边写明示意。
4. 外来的图和声音都登记、都署名。
