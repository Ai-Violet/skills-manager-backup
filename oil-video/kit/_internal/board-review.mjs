// Match explicit logo/icon names, never a generic screenshot or a wordmark
// on its own. A library match is a review suggestion, not proof of provenance.
const norm=s=>String(s??"").toLowerCase().replace(/^lib:/,"").replace(/[\s_.-]+/g,"");
const icon=/logo|icon|图标|徽标|标志/i;
export function openingLogo({title,scenes,all=[]},library,listed=[]){
  const first=scenes?.[0];
  if(!first||!library.length)return;
  const subject=[title,first.title,first.say,first.text,first.see].join(" ");
  const candidates=[];
  for(const item of library){
    const identity=[item.id,item.name,...item.tags??[]].join(" ");
    if(item.kind!=="logo"&&!icon.test(identity)||/wordmark|字标|[-_]mark(?: |$)/i.test(identity))continue;
    const keys=[item.id,item.name].map(x=>norm(x).replace(/官方|品牌|logo|icon|图标|徽标|标志/gi,""))
      .filter(x=>x.length>1&&!/^(app|ui|产品|应用)$/.test(x));
    // Don't match a short Latin name in the middle of another product.
    const key=keys.find(k=>/^[a-z0-9]+$/.test(k)
      ?new RegExp("(^|[^a-z0-9])"+[...k].join("[ _.-]*")+"(?![a-z0-9])","i").test(subject)
      :norm(subject).includes(k));
    if(key)candidates.push({item,key});
  }
  const match=candidates.sort((a,b)=>b.key.length-a.key.length)[0];
  if(!match)return;
  const {item,key}=match;
  const names=new Set([item.id,item.name,...listed.filter(x=>norm(x.library)===norm(item.id)).map(x=>x.id)].map(norm));
  const used=s=>[s.use??[]].flat().some(u=>names.has(norm(u.id??u)));
  if(used(first)||used({use:all}))return;
  const later=scenes.findIndex(used),mention=scenes.findIndex(s=>norm(s.say).includes(key));
  const note="素材库有 "+item.name+"，"+(later>0?"分镜到第 "+(later+1)+" 幕才用。":"首幕未列出。")+"对照开头和首次提及时的画面，核实官方来源，再决定是否提前露出。";
  return {id:item.id,key,note,mention};
}
