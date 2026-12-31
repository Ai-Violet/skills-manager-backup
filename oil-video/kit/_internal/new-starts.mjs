// 起步的骨架跟着选定的方向走：拿什么演、什么颜色、哪一秒最高潮，都从导演那一页来。
// 每一种只给动作关系，东西长什么样、有几样、摆在哪都要按题目重画。
import things from "./things.js";
const seedOf=s=>[...String(s)].reduce((h,c)=>(h*31+c.codePointAt(0))>>>0,7),from=(list,seed,k=0)=>list[(seed>>>(k*3))%list.length];
const TUNES=[[/故事|情绪|人/,["window-sketch","street-afternoon","slow-unfold","travel-light"]],[/道理|原理|怎么/,["detail-focus","tracing-paper","logic-puzzle","type-study"]],[/变化|前后|对比/,["new-day","rising-horizon","step-ahead","new-chapter"]],[/数字|数据|数量/,["countdown","flow-test","desktop-run","silent-drive"]]];
export const tune=(d,title)=>d.music??from((TUNES.find(([q])=>q.test(d.kind))??TUNES[0])[1],seedOf(title));
const PAPERS=["#f3e9d8","#dfe9e4","#e8e4f1","#f6dfd3","#dbe7f2","#22304a"],INKS=["#e2574c","#3a7bff","#2f9e78","#e8a33d","#8a5bd1","#d0567f"];
export const palette=(d,title)=>{const s=seedOf(title),c=d.colors;return [c[0]??from(PAPERS,s),c[1]??from(INKS,s,1),c[2]??from(INKS,s+3,2)]};
// 主角的样子从分镜的字里认，认不出就按题目配一个，两条片子不会撞脸
function who(text,title,[, main]){
  const s=seedOf(title),animal=[["猫","圆","猫耳"],["兔","豆","兔耳"],["熊","方","圆耳"],["狗","豆","圆耳"],["机器人","方","天线"],["小怪","钟","角"],["种子","水滴","叶子"]].find(([k])=>text.includes(k));
  return animal?`{body:"${animal[1]}", top:"${animal[2]}", eyes:"${from(["圆","大"],s)}", color:"${main}"`:`{body:"人", hair:"${from(["短发","齐肩","长发","卷发","丸子头","帽子"],s)}", skin:"${from(["#f3c6a0","#e0a57c","#a8704c","#7d4f36"],s,1)}", hairColor:"${from(["#33272a","#6b4030","#1f2430"],s,2)}", eyes:"${from(["圆","点","大"],s,2)}", color:"${main}"`;
}
const mixed=(a,b)=>"#"+[1,3,5].map(i=>Math.round(parseInt(a.slice(i,i+2),16)*.72+parseInt(b.slice(i,i+2),16)*.28).toString(16).padStart(2,"0")).join("");
export const beatLine=b=>`const B = window.BEATS = ${JSON.stringify(b).replace(/"/g,"").replace(/,/g,", ").replace(/:/g,": ")}   // 节奏表上的几个时刻，要挪就改这里，动作、镜头都跟着走`;

// 放进白板的舞台时，底色归白板管，不另铺地面
export function flatStart(d,cast,title,into='"#world"'){
  const own=into!=='"#world"',world=own?into:'document.querySelector("#world")';
  const c=palette(d,title),[a,b]=[cast[0]?.k??"box",cast[1]?.k??cast[0]?.k??"key"],text=d.pick.text+d.rows.map(r=>r.what).join(" "),put=(k,o)=>`OilKit.thing("${k}", {${o}, into:${into}})`,wide=(k,tall)=>Math.round(tall*9/16*things.size(k)[0]/things.size(k)[1]);
  const F={
    角色:()=>({draw:[...own?[]:[`document.querySelector(${into}).insertAdjacentHTML("afterbegin", '<div style="left:-60%;top:60%;width:220%;height:120%;background:${mixed(c[0],c[2])}"></div>')   // 地面。背景按题目画：他在哪、几点钟、周围有什么`],`OilKit.actor(${who(text,title,c)}, id:"hero", x:"14%", y:"30%", w:"13%", into:${into}})   // 主角按题目重配：身体、头发、头顶、颜色，也可以 body:"手机" 让东西长出手脚`,put(a,`id:"prop", x:"62%", y:"48%", w:"${wide(a,14)}%"`)+"   // 他在意的那样东西"],
      moves:`F.look("#hero", {at:B.开头, to:"#prop"})
F.walk("#hero", {at:B.停住 - .1, to:"#prop", take:B.停住 - .1 - B.最快})     // 最快的一段：冲过去。到了就停住，什么都不动
F.surprise("#hero", {at:B.高潮, then:"担心", hold:Math.max(.2, B.收尾 - B.高潮 - .8)})     // 最高潮：他发现了什么，一眼要看懂
F.reach("#hero", {at:B.收尾, to:"#prop", take:true})
F.feel("#hero", {at:B.收尾 + .5, as:"开心"})     // 收尾：心情跟开头不一样了`,
      lens:`F.close("#hero", {at:0, fill:.86})
F.wide(["#hero", "#prop"], {at:B.最快, fill:.8})
F.close("#hero", {at:B.高潮, fill:.95})
F.wide(["#hero", "#prop"], {at:B.收尾 + .4, fill:.75})`}),
    堆:()=>({draw:[`const many = [...Array(48)].map((_, i) => ${put(a,`className:"many", x:(5 + i % 12 * 7.6) + "%", y:(8 + (i / 12 | 0) * 23) + "%", w:"${Math.min(6,wide(a,17))}%"`)})   // 一样代表多少，只在一处说清`,put(b===a?"box":b,`id:"hero", x:"34%", y:"22%", w:"${Math.min(32,wide(b===a?"box":b,56))}%"`)+"   // 攒出来的结果"],
      moves:`F.stack(".many", {at:B.开头, gap:(i, n) => (B.停住 - .15 - B.开头) * (i / (n - 1)) ** .55, tilt:14})     // 越来越密，到 B.停住 一下子全停
const gone = F.move(".many", {at:B.高潮 - .3, to:"#hero", scale:.25, gap:(i, n) => .3 * i / n})     // 最高潮：全部并成一样
F.pose(".many", (t, i) => ({o: t < gone.lands[i] ? 1 : 0}))
F.grow("#hero", {at:B.高潮, weight:1})`,
      lens:`F.close(many[0], {at:0, fill:.5})
F.wide(many.slice(0, 24), {at:(B.开头 + B.最快) / 2 + .3, fill:.9})
F.wide(many, {at:B.停住, fill:.95})
F.close("#hero", {at:B.高潮 + .1, fill:.8})
F.wide("#hero", {at:B.收尾, fill:.5})`}),
    变:()=>({draw:[put(a,`id:"before", x:"${Math.round(50-wide(a,70)/2)}%", y:"15%", w:"${wide(a,70)}%"`)+"   // 从头到尾只有这一样，先看清它的一处",put(b===a?"book":b,`id:"after", x:"${Math.round(50-wide(b===a?"book":b,70)/2)}%", y:"15%", w:"${wide(b===a?"book":b,70)}%"`)+"   // 它最后变成的样子，跟前一个占同一块地方"],
      moves:`F.pose("#before", t => { const k = OilKit.clamp((t - B.最快) / (B.停住 - B.最快)); return {rz: k * k * 14 * Math.sin(t * 34) * OilKit.clamp((B.停住 - t) / .12), s: 1 - .28 * k * k, o: t < B.高潮 - .06 ? 1 : 0} })     // 最快：越抖越厉害，缩起来，到 B.停住 一动不动
F.grow("#after", {at:B.高潮, weight:1, sound:"glass-ding", feel:{go:.18, wind:0}})     // 最高潮：弹开变成另一样
F.pose("#after", t => ({rz: t > B.收尾 ? 2 * Math.sin((t - B.收尾) * 3) * Math.exp(-(t - B.收尾)) : 0}))`,
      lens:`F.close("#before", {at:0, fill:1.7, offset:[.1, .12]})
F.close("#before", {at:B.最快, fill:.62})
F.close("#before", {at:B.停住 - .06, fill:1.25})
F.wide("#after", {at:B.高潮 + .3, take:.3, fill:.55})     // 停住时镜头也不动，到 B.高潮 才退开
F.close("#after", {at:B.收尾 + .6, take:.6, fill:.8})`}),
    穿:()=>({draw:[put(a,`id:"hero", x:"4%", y:"40%", w:"${Math.min(12,wide(a,24))}%"`)+"   // 一路跟着它走",`const stops = ["${b}", "house", "chat"].map((k, i) => OilKit.thing(k, {className:"stop", x:(26 + i * 18) + "%", y:(i % 2 ? 8 : 58) + "%", w:"${Math.min(14,10)}%", into:${into}}))   // 路上碰到的，每一站换成题目里的一件事`,put("door",`id:"door", x:"82%", y:"34%", w:"11%"`)+"   // 穿过去就是结果"],
      moves:`F.stack(".stop", {at:B.开头 + .3, gap:.12})
F.move("#hero", {at:B.最快, to:{x:stopX(1), y:stopY(1)}, go:.9})
F.move("#hero", {at:B.停住, to:{x:stopX(2), y:stopY(2)}, go:.6})     // 到这里停住
F.pose("#door .leaf", t => ({hinge:[-1, 0], ry: -78 * OilKit.clamp((t - B.停住 - .2) / .4)}))
F.move("#hero", {at:B.高潮, to:"#door", scale:.6, weight:1})     // 最高潮：冲进去`,
      before:`const W = ${world}, stopX = i => (22 + i * 18) / 100 * W.offsetWidth, stopY = i => (i % 2 ? .5 : .44) * W.offsetHeight\n`,
      lens:`F.close("#hero", {at:0, fill:.7})
F.follow("#hero", {at:B.最快 - .2, fill:.34, hold:Math.max(.2, B.停住 - B.最快)})
F.through("#door", {at:B.高潮 + .25, fill:.9})
F.wide({at:B.收尾 + .3})`}),
  }[d.pick.form??"变"]();
  return {colors:c,form:d.pick.form??"变",...F};
}
// ── 立体场景：用户点名要 3D 时的起步。场地、光、颜色从题目里来，东西都是有厚度的，动作和镜头踩着节奏表
const KNOBS={box:"open",door:"open",book:"open",laptop:"open",envelope:"open",lock:"open",trash:"open",lamp:"on",house:"lit",battery:"level"};
const SETS=[["cup","plant","pencil"],["lamp","book","cup"],["camera","photo","coin"],["clock","cup","key"],["box","plant","key"]];
export const lightFor=(text,place)=>/夜|晚安|深夜|凌晨|睡|月/.test(text)?"night":/傍晚|黄昏|夕阳|日落|晚霞|下班/.test(text)?"evening":place==="dark"?"studio":"day";
export const placeFor=(text,title)=>[["desk",/桌|台面|书房|厨房|床/],["dark",/展台|舞台|地上|街|路|发布|揭晓/],["wall",/墙|搁板|窗|架子|冰箱/]].map(([k,q])=>[text.search(q),k]).filter(x=>x[0]>=0).sort((p,q)=>p[0]-q[0])[0]?.[1]??from(["desk","wall","desk","dark"],seedOf(title));
const GROUND={wall:["#ecd6b8","#cfe0dc","#e9c9b6","#d8d3ea"],desk:["#b9794a","#a8663f","#c99a6b","#8f5a3c"],dark:["#27304d","#3a2b45","#1f3d44","#46302f"]};
const lum=c=>[1,3,5].reduce((n,i,k)=>n+parseInt(c.slice(i,i+2),16)*[.21,.72,.07][k],0);
export function solidStart(d,cast,title,place,more="",accent="glass-ding"){
  const s=seedOf(title),c=palette(d,title),text=[title,more,d.pick.text,...d.rows.map(r=>r.what)].join(" "),list=(cast.length?[...cast.map(x=>x.k),...from(SETS,s)]:from(SETS,s)).filter((k,i,a)=>a.indexOf(k)===i),[a,b,e,g]=[list[0],list[1],list[2],list[3]??"coin"],knob=KNOBS[a],form=d.pick.form,light=lightFor(text,place);
  const own=d.colors[0],ground=own&&(place==="dark"?lum(own)<120:lum(own)>70)?own:from(GROUND[place],s,1),desk=place==="desk",B=d.beats,dye=(k,q)=>["cup","lamp","book","clock","bag","car","headphones","camera","door","plant"].includes(k)?`, color:"${q}"`:"",paint=dye(a,c[1]);
  // 放在哪：x 左右，far 是往里多远。墙上站在搁板上，桌面和展台站在台面上
  const at=(x,far=0,more="")=>place==="wall"?`{on:"shelf", x:${x}${more}}`:`{x:${x}, z:${+(.35-far).toFixed(2)}${more}}`,lies=k=>["phone","book","key","envelope","photo","doc","coin","lock","pencil","headphones","charger"].includes(k),lean=(k,deg)=>place!=="wall"&&lies(k)?`, lean:${deg}`:"";
  const M=(k,h,o="")=>`await R.model("${k}", {h:${h}${o}})`,tall=(k,h)=>k==="key"||k==="pencil"?+(h*.5).toFixed(2):h;
  const night=light==="night",walls=from(["#5f8f8a","#7d6f9a","#6a86b0","#6f9a86","#8d9ab0"],s,2),base=place==="wall"?[`R.add("shelf", parts.shelf(4.6), {x:0, y:-.62})   // 墙上的搁板，东西写 on:"shelf" 就站上去`,`R.add("art1", parts.frame(.5, .62, null, {tone:"${c[1]}"}), {on:"wall", x:-1.5, y:.72}); R.add("art2", parts.frame(.42, .42, null, {tone:"${c[2]}"}), {on:"wall", x:1.5, y:.8})   // 背景，换成他的墙上会有的`]
    :desk?[`R.add("window", parts.window(1.7, 1.75, {curtain:"${mixed(c[2],"#ffffff")}"}), {on:"wall", x:${s%2?1.5:-1.5}, y:.92})   // 外面的天跟着光自己变`,`R.add("art", parts.frame(.8, .95, null, {tone:"${c[1]}"}), {on:"wall", x:${s%2?-1.1:1.1}, y:1.05})`,`R.add("green", await R.model("绿植", {h:1.15}), {x:${s%2?-2.35:2.35}, z:-1.1})   // 前中后都要有东西。背景换成他的房间里会有的`]
    :[`R.add("stage", parts.plinth({r:.72, h:.34, color:"#e9e0d1"}), {x:0, z:-.3})   // 主角的台子`,`R.add("pole1", parts.plinth({r:.3, h:1.1, color:"${mixed(ground,c[1])}"}), {x:-1.9, z:-1}); R.add("pole2", parts.plinth({r:.42, h:.62, color:"${mixed(ground,c[2])}"}), {x:1.9, z:-.9})   // 背景的高低层次，按题目换`];
  // 背景里有一盏真亮着的灯，冷暖一对比，画面就不平
  const lit=a==="lamp"?"":place==="wall"?`{on:"shelf", x:-2}`:desk?`{x:${s%2?1.95:-1.95}, z:-.3}`:`{on:"pole2"}`;if(lit)base.push(`R.add("lantern", await R.model("台灯", {h:${desk?1.05:place==="wall"?.7:.55}}), ${lit}); R.glow("lantern", t => ({power:t < B.高潮 ? ${light==="day"?.35:light==="night"?1.5:.8} : 1.2}), {shadow:true})   // 背景里亮着的灯`);
  const heroAt=form==="穿"?at(-1.5,-.35,lean(a,14)):place==="dark"?`{on:"stage"${lean(a,14)}}`:at(0,desk?-.1:0,lean(a,14)),hero=`R.add("hero", ${M(a,tall(a,form==="穿"?.5:1.05),`, w:${form==="穿"?.7:1.25}${paint}`)}, ${heroAt})   // 主角，自己建模，按题目从头做，这个只是占位`;
  const side=[b,e,g].map((k,i)=>`R.add("side${i+1}", ${M(k,tall(k,[.52,.46,.4][i]))}, ${at([-1.35,1.3,1.85][i],[.25,.3,-.35][i],lean(k,[18,14,90][i]))})`).join("\n")+"   // 旁边的，换成题目里真的有的";
  const turn=(m,k)=>`R.light("${m}", {at:B.高潮 + ${k}, take:${k}})     // 光在这一下变，情绪也变`,mood=light==="night"?"evening":light==="evening"?"night":"evening";
  const open=knob?`R.bend("hero", t => ({${knob}: OilKit.clamp((t - B.高潮 + .12) / .26)}))     // 最高潮：它自己打开、亮起来\n`:"",glow=["lamp","house","door"].includes(a)?`R.glow("hero", t => ({power:OilKit.clamp((t - B.高潮 + .1) / .25) * 1.3, color:"#ffb865"}), {shadow:true})     // 真的照亮旁边\n`:"";
  const back=place==="wall"?'"art1", "art2"':desk?'"art", "green"':'"pole1", "pole2"';   // 不会动的背景，镜头拿它定范围，东西跑了画面不会跟着乱缩
  const F={
    角色:()=>{const y="";return {draw:[...base.filter(l=>!/"stage"/.test(l)),`R.add("hero", await R.actor(${who(text,title,c)}}, {w:.8}), ${at(-1.2,0).replace("{","{"+y)})   // 主角按题目重配，也能交一个自己画的 <svg>`,`R.add("prop", ${M(a,tall(a,.6))}, ${at(1,0)})   // 他在意的那样东西`],
      moves:`F.look("hero", {at:B.开头, to:"prop"})
F.walk("hero", {at:B.停住 - .1, to:"prop", take:B.停住 - .1 - B.最快})     // 最快的一段，到了就停住
F.surprise("hero", {at:B.高潮, then:"微笑", hold:Math.max(.2, B.收尾 - B.高潮 - .8)})
F.feel("hero", {at:B.收尾 + .4, as:"开心"})
${turn(mood,.5)}`,lens:`F.close("hero", {at:0, fill:.8})
F.wide(["hero", "prop"], {at:B.最快, fill:.8})
F.close("hero", {at:B.高潮, fill:.95, yaw:8})
F.wide(["hero", "prop"], {at:B.收尾 + .4, fill:.66})`}},
    堆:()=>{const many=["coin","book","box","photo","key","cup","doc","envelope","battery"].includes(a)?a:"box",n=24,res=many===b?"box":b;return {draw:[...base.filter(l=>!/"stage"/.test(l)),`for (let i = 0; i < ${n}; i++) R.add("many" + i, ${M(many,tall(many,.34))}, ${place==="wall"?`{on:i < 8 ? "shelf" : "many" + (i - 8), x:(i % 8 - 3.5) * .5}`:`{on:i < 8 ? "floor" : "many" + (i - 8), x:(i % 8 - 3.5) * .46, z:.5${lies(many)?", lean:14":""}}`})   // 一样代表多少，只在一处说清`,`R.add("hero", ${M(res,tall(res,1.2),dye(res,c[1]))}, ${at(0,0)})   // 攒出来的结果`],
      moves:`F.drop("many*", {at:B.开头 + .25, db:-19, gap:(i, n) => (B.停住 - .4 - B.开头) * (i / (n - 1)) ** .55})     // 越来越密，到 B.停住 一下子全停
const gone = F.move("many*", {at:B.高潮 + .14, go:.3, to:"hero", scale:.2, gap:(i, n) => .24 * i / n})     // 最高潮：全部并成一样
F.pose("many*", (t, i) => ({o: t < gone.lands[i] ? 1 : 0}))
F.grow("hero", {at:B.高潮 + .32, from:"bottom", weight:1, db:-4, sound:${JSON.stringify(accent)}})
${turn(mood,.4)}`,lens:`F.close("many0", {at:0, fill:.42, yaw:-12})
F.wide(["many*", ${back}], {at:B.停住 - .35, fill:.9})
F.close("hero", {at:B.高潮 + .44, take:.44, fill:.72, yaw:9})
F.wide("hero", {at:B.收尾 + .3, fill:.55})`}},
    变:()=>{const z=b===a?"book":b;return {draw:[...base,hero,`R.add("after", ${M(z,tall(z,1.05),`, w:1.25${dye(z,c[2])}`)}, ${heroAt})   // 它最后变成的样子，跟前一个站同一块地方`],
      moves:`F.pose("hero", t => { const k = OilKit.clamp((t - B.最快) / (B.停住 - B.最快)); return {hinge:[0, 1], rz:k * k * 7 * Math.sin(t * 34) * (t < B.停住 ? 1 : 0), sx:1 + .16 * k * k, sy:1 - .3 * k * k, o:t < B.高潮 - .04 ? 1 : 0} })     // 最快：越抖越厉害，压扁，然后憋住
F.grow("after", {at:B.高潮 + .14, from:"bottom", weight:1, sound:${JSON.stringify(accent)}, db:-6})     // 最高潮：弹开变成另一样
${turn(mood,.35)}`,lens:`F.close("hero", {at:0, fill:1.5, yaw:-16})
F.close("hero", {at:B.最快, fill:.6})
F.close("hero", {at:B.停住, fill:1.05, yaw:6})
F.wide("after", {at:B.高潮 + .44, take:.44, fill:.5, yaw:-10})
F.close("after", {at:B.收尾 + .3, fill:.72, yaw:8})`}},
    穿:()=>({draw:[...base.filter(l=>!/"stage"/.test(l)),hero,`for (const [i, k] of ["${b}", "${e}"].entries()) R.add("stop" + i, await R.model(k, {h:.46}), {${place==="wall"?`on:"shelf", x:-.7 + i * .8`:`x:-.7 + i * .8, z:-.5 + i * 1.1`}})   // 路上碰到的，每一站换成题目里的一件事`,`R.add("door", await R.model("门", {h:1.25, color:"${c[2]}"}), ${at(1.55,.1)})   // 穿过去就是结果
R.bend("door", t => ({open:OilKit.clamp((t - B.高潮 + .12) / .3)})); R.glow("door", t => ({power:.8 * OilKit.clamp((t - B.高潮 + .12) / .3), color:"#ffd08a"}), {shadow:true})`],
      moves:`F.drop("stop*", {at:B.开头 + .3, gap:.14})
F.move("hero", {at:B.最快 + .1, shift:[1.2, 0], go:.8})
F.move("hero", {at:B.停住, shift:[1, 0], go:.6})     // 到这里停住
F.move("hero", {at:B.高潮 + .4, go:.35, to:"door", scale:.55, weight:1, db:-7})     // 最高潮：冲进光里
${turn("evening",.6)}`,lens:`F.close("hero", {at:0, fill:.5, yaw:-14})
F.follow("hero", {at:B.最快 + .1, fill:.3, hold:Math.max(.2, B.停住 - B.最快 - .2)})
F.close("door", {at:B.高潮 + .5, take:.5, fill:.8})
F.wide(["door", "stop*"], {at:B.收尾 + .3, fill:.8, yaw:10})`}),
    摆:()=>({draw:[...base,hero,side],
      moves:`F.drop("hero", {at:B.开头 + .35, weight:.6, db:-14})     // 第一眼就有事发生
F.drop("side*", {at:B.最快 + .3, db:-20, gap:(i, n) => (B.停住 - .5 - B.最快) * (i / (n - 1)) ** .7})     // 越落越快，然后停住
${open}${glow}F.pose("hero", t => { const q = t - B.高潮; return {hinge:[0, 1], sy:1 + (q > 0 ? .16 * Math.exp(-6 * q) * Math.cos(18 * q) : -.1 * OilKit.clamp((q + .16) / .13)), sx:1 - (q > 0 ? .08 * Math.exp(-6 * q) * Math.cos(18 * q) : -.05 * OilKit.clamp((q + .16) / .13))} })     // 最高潮：先憋一下，再弹起来。换成你这件事最大的那一下
F.sound(B.高潮, ${JSON.stringify(accent)}, {db:-5})
F.leave("side1", {at:B.高潮 + .12, to:"left", spin:12}); F.leave(["side2", "side3"], {at:B.高潮 + .16, gap:.05, to:"right", spin:12})     // 别的都让开，只剩主角
${turn(mood,.45)}`,lens:`F.close("hero", {at:0, fill:.5, yaw:-16})
F.wide(["hero", "side*"], {at:B.停住 - .35, fill:.86, yaw:-6})
F.close("hero", {at:B.高潮 + .44, take:.44, fill:.64, yaw:10})
F.wide("hero", {at:B.收尾 + .3, fill:.44, yaw:-5})`}),
  }[form??"摆"]();
  return {colors:c,light,ground,walls,form:form??"摆",draw:F.draw.join("\n"),moves:F.moves,lens:F.lens};
}
