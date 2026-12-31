// 导演那一页：这是哪一种事、三个方向、选了哪个、节奏表。new 照它起步，look 照它核对。写法见 references/direct.md
import {existsSync,readFileSync} from "node:fs";
import {join} from "node:path";
export const PAGES=["导演.md","direction.md"],MARKS=["开头","最快","停住","高潮","收尾"];
// 默认是平面的无边画布。整条做立体，只在“演法”那一行写了、说了是谁要的时候
const FLAT=/平面|画布|白板|插画|二维|2D/i,WHY=/用户|指定|点名|他要|她要|客户/,BOARD=/画布|白板/,OTHER=/用户|指定|点名|风格|插画|界面|截图|录屏/;
// 先说的算数，“不做 3D”这种半句不算
const wants=how=>{const s=how.replace(/(?:不|别(?!的))[^，。；,;]*/g,""),r=s.search(REAL),f=s.search(FLAT);return r>=0&&(f<0||r<f)};
const TALK=/口播|出镜/;
const PARTS=["主角","经过","结尾"],strip=s=>String(s??"").replace(/[^\p{L}\p{N}]/gu,"");
const pairs=s=>{const q=strip(s);return new Set(Array.from({length:Math.max(0,q.length-1)},(_,i)=>q.slice(i,i+2)))};
// 两句话有几成说的是同一件事，按短的那句算
export const alike=(a,b)=>{const p=pairs(a),q=pairs(b);if(!p.size||!q.size)return 0;let n=0;for(const x of p)if(q.has(x))n++;return n/Math.min(p.size,q.size)};
const told=s=>Object.fromEntries(PARTS.map(k=>[k,(s.match(new RegExp(k+"\\s*[：:]\\s*([^；;\\n]+)"))?.[1]??"").trim()]));
const FORMS=[["角色",/角色|人物|主人公|小动物|小猫|小狗|会演/],["堆",/堆|铺满|越来越多|数量|一格一格|一个个/],["变",/变成|变身|一路变|同一样东西|一样东西|拆开/],["穿",/穿过|穿进|一路|沿着|走进|跟着镜头/]];
const REAL=/实景|立体|纸偶|3D/i,PLACE=[["desk",/桌/],["dark",/展台|深色|黑场|舞台|空地|地上|地面|街|路/],["wall",/墙|搁板|窗台|架子/]];
const num=s=>"一二三".indexOf(s)+1||Number(s);
const form=s=>({real:REAL.test(s),place:PLACE.map(([k,q])=>[s.search(q),k]).filter(x=>x[0]>=0).sort((a,b)=>a[0]-b[0])[0]?.[1]??null,form:FORMS.find(([,q])=>q.test(s))?.[0]??null});

// 页面里改过的时刻比表格新，以页面为准
export function beatsOf(root,entry="index.html"){
  const page=join(root,entry),said=existsSync(page)&&readFileSync(page,"utf8").match(/BEATS\s*=\s*\{([^}]*)\}/)?.[1];
  const b=said?Object.fromEntries([...said.matchAll(/(开头|最快|停住|高潮|收尾)["']?\s*:\s*([\d.]+)/g)].map(m=>[m[1],+m[2]])):{};
  return Object.keys(b).length?b:readDirection(root)?.beats??null;
}
export function readDirection(root){
  const file=PAGES.map(f=>join(root,f)).find(existsSync);if(!file)return null;
  const text=readFileSync(file,"utf8").replace(/\*\*|`/g,""),field=(...names)=>text.match(new RegExp(`^[-*\\s]*(?:${names.join("|")})\\s*[：:]\\s*(.+)$`,"m"))?.[1].trim()??"";
  const part=text.match(/^#+[^\n]*方向[^\n]*\n([\s\S]*?)(?=\n#|$(?![\s\S]))/m)?.[1]??"",ways=[...part.matchAll(/^\s*(?:[-*]\s*)?(?:方向)?\s*([123一二三])\s*[.、：:)）]\s*(.+(?:\n(?!\s*(?:[-*]\s*)?(?:方向)?\s*[123一二三]\s*[.、：:)）]|\s*(?:[-*]\s*)?选)[^\n#|]+)*)/gm)].map(m=>({n:num(m[1]),text:m[2].trim(),...form(m[2])}));
  const picked=field("选","选定","选哪个"),pick=ways.find(w=>w.n===num(picked.match(/[123一二三]/)?.[0]))??null,how=field("演法"),solid=wants(how);
  const rows=text.split("\n").filter(l=>l.trim().startsWith("|")).map(l=>l.trim().replace(/^\||\|$/g,"").split("|").map(c=>c.trim())).map(c=>({c,t:c[0].match(/^([\d.]+)(?:\s*(?:秒|s)?\s*(?:-|—|–|到|~|至)+\s*([\d.]+))?/)})).filter(r=>r.t).map(({c,t})=>({from:+t[1],to:t[2]===undefined?+t[1]:+t[2],what:c[1]??"",marks:MARKS.filter(m=>c.slice(2).join(" ").includes(m))}));
  const beats={};for(const m of MARKS){const r=rows.find(r=>r.marks.includes(m));if(r)beats[m]=r.from}
  const duration=rows.length?Math.max(...rows.map(r=>r.to)):0,problems=[],miss=MARKS.filter(m=>beats[m]===undefined);
  // 大多数人会怎么拍：一个讲得完的故事，不是一种排版
  const usualPart=text.match(/^#+[^\n]*(?:大多数人|大家|谁都会)[^\n]*\n([\s\S]*?)(?=\n#|$(?![\s\S]))/m)?.[1]??"",usual=told(usualPart),mine=told(pick?.text??""),wrote=PARTS.filter(k=>strip(usual[k]).length>=4),same=PARTS.filter(k=>alike(usual[k],mine[k])>=.5);
  if(wrote.length<3)problems.push("“大多数人会怎么拍”没写全，要一个讲得完的故事，三行：主角、经过、结尾");
  else if(PARTS.every(k=>k==="主角"||/左右|分屏|两栏|排版|版式|列表|对话框旁|标题/.test(usual[k])))problems.push("“大多数人会怎么拍”写的是排版，不是故事。写谁、经过了什么、最后怎样");
  if(pick&&wrote.length===3){const blank=PARTS.filter(k=>strip(mine[k]).length<2);if(blank.length)problems.push(`选的方向没写${blank.join("、")}，写成“主角：…；经过：…；结尾：…”`);else if(same.length>=2)problems.push(`选的方向和大多数人拍的一样：${same.join("、")}都没换。至少换掉两样，换风格、换材质不算`)}
  if(ways.length<3)problems.push(`只读到 ${ways.length} 个方向，要三个，差在拿什么演，不是换颜色`);
  const kind=field("类型","这是哪一种"),talk=TALK.test(kind)||existsSync(join(root,"talk.json"));
  if(solid&&!talk&&!WHY.test(how))problems.push("写了整条用立体，没写是谁要的。默认是平面的无边画布，用户点名要 3D 才整条做立体，写成“演法：立体，用户点名要 3D”");
  if(ways.length&&!pick)problems.push("还没写选哪个，加一行“选：1，因为……”");
  if(!rows.length)problems.push("没读到节奏表，一行一段：| 0-1.2 | 发生什么 | 开头 |");
  else if(miss.length)problems.push(`节奏表没标 ${miss.join("、")}`);
  else if(!(beats.开头<beats.最快&&beats.最快<beats.停住&&beats.停住<beats.高潮&&beats.高潮<beats.收尾&&beats.收尾<duration))problems.push("节奏表的先后是 开头、最快、停住、高潮、收尾");
  const track=field("配乐"),music=/^(无|不要|不配乐|none)$/i.test(track)?false:track.match(/[a-z][a-z0-9-]{3,}/)?.[0]??null;
  return {file,old:!usualPart&&!!field("划掉"),kind,talk,ways,solid,board:!solid&&!talk&&(BOARD.test(how)||!OTHER.test(how)),pick:pick&&{...pick,...(how?Object.fromEntries(Object.entries(form(how)).filter(([,v])=>v)):{}),place:form(how).place??pick.place??form(text).place},colors:[...field("颜色","配色").matchAll(/#[0-9a-f]{6}\b/gi)].map(m=>m[0]),music,rows,beats,duration,whole:!miss.length&&!problems.some(p=>p.includes("先后")),problems};
}
// 做出来的页面和说好的是不是一回事。平面页面里有几秒立体不算，整页只有一个立体场景才问
export function offPlan(way,source,{solid,styled}={}){
  if(!way?.pick||way.talk)return null;
  if(way.solid)return solid?null:"导演.md 写了整条用立体，这一页却是平面。换成 new 搭好的立体场景，或者改掉“演法”那一行。";
  return /\.real\(/.test(source)&&!/S\.sheet\(|id=["']?world\b/.test(source)&&!styled?"默认是平面的无边画布，这一页却整条是立体。用户没点名要 3D 的话，换回 new 搭好的画布。点名了就在 导演.md 写一行“演法：立体，用户点名要 3D”。":null;
}
