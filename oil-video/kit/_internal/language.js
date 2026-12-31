// Words a page did not write itself follow the language it does speak.
// Chinese keeps the width rules every existing film was laid out with. Anything
// written in letters is measured, folded between words and typed at its own pace.
(function(root){
  const HAN=/[\u3400-\u9fff]/g,KANA=/[\u3040-\u30ff\uac00-\ud7af]/,heard=[];
  const literals=/(["'])(?:\\.|(?!\1)[^\\\n])*\1|`(?:\\[^]|[^\\`])*`|\/\*[^]*?\*\/|\/\/[^\n]*/g;
  let read=null,seen=-1;
  // What the page will say: text already on it, words in its own scripts, and whatever a style has been handed.
  function content(){
    if(typeof document==="undefined"||!document.body)return "";
    const scripts=[...document.scripts].filter(s=>!s.src);
    if(scripts.length!==seen){seen=scripts.length;read=scripts.map(s=>(s.textContent.match(literals)||[]).filter(x=>x[0]!=="/").join(" ")).join(" ")}
    let out=read;const walk=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT,{acceptNode:n=>n.parentElement?.closest("script,style,[data-oil-default]")?2:1});
    while(walk.nextNode())out+=" "+walk.currentNode.data;
    return out+" "+heard.join(" ");
  }
  function chinese(){
    const text=content(),han=(text.match(HAN)||[]).length,lang=(typeof document==="undefined"?"":document.documentElement.lang||"").toLowerCase();
    if(KANA.test(text))return false;
    // Boilerplate often says lang="en" on a Chinese page, so a few words outvote the tag.
    if(han)return !lang||lang.startsWith("zh")||han>=6;
    if(/[A-Za-z]/.test(heard.join(""))||lang&&!lang.startsWith("zh"))return false;
    // Nothing readable here: the words live in another file.
    return !/[A-Za-z]{2}/.test(text)||lang.startsWith("zh")&&[...document.scripts].some(s=>s.src&&!/__kit__|oil-(?:runtime|style)\.js/.test(s.src));
  }
  // Only plain wording is read. A stage handed from call to call has methods and getters, and is left alone.
  function hear(value,deep=0){
    if(typeof value==="string"){if(value.length<4000&&heard.length<4000)heard.push(value)}
    else if(Array.isArray(value)){if(deep<4)for(const v of value)hear(v,deep+1)}
    else if(value&&typeof value==="object"&&deep<4&&Object.getPrototypeOf(value)===Object.prototype){const all=Object.values(Object.getOwnPropertyDescriptors(value));
      if(!all.some(d=>d.get)&&all.filter(d=>typeof d.value==="function").length<4)for(const d of all)hear(d.value,deep+1)}
  }
  const plain=html=>String(html).replace(/<[^>]+>/g,"");
  const latin=text=>{const s=plain(text);return /[A-Za-z\u00c0-\u024f]{2}/.test(s)&&!s.match(HAN)&&!KANA.test(s)};
  let pen;
  function em(text,{font="sans-serif",weight=700,spacing=0,style=""}={}){
    pen??=document.createElement("canvas").getContext("2d");pen.font=`${style} ${weight} 100px ${font}`;const s=plain(text);
    return pen.measureText(s).width/100+Math.max(0,[...s].length)*spacing;
  }
  // Break between words into the given number of lines, as even as they go. Tags close and open again across a break.
  function fold(html,rows,style){
    const words=[];let word="";
    for(const part of String(html).split(/(<[^>]+>)/)){if(part[0]==="<")word+=part;else part.split(/( +)/).forEach(p=>{if(/^ +$/.test(p)){words.push(word);word=""}else word+=p})}
    words.push(word);const w=words.map(x=>em(x,style)),gap=em("n n",style)-em("nn",style),n=words.length;rows=Math.min(rows,n);
    const best=Array.from({length:rows+1},()=>Array(n+1).fill(null));best[0][0]={wide:0};
    for(let r=1;r<=rows;r++)for(let j=r;j<=n;j++){let len=-gap;for(let i=j-1;i>=r-1;i--){len+=w[i]+gap;const p=best[r-1][i];if(p&&(!best[r][j]||Math.max(p.wide,len)<best[r][j].wide))best[r][j]={wide:Math.max(p.wide,len),from:i}}}
    const lines=[];for(let r=rows,j=n;r>0;r--){const i=best[r][j].from;lines.unshift(words.slice(i,j).join(" "));j=i}
    let open=[];return lines.map(l=>{const before=open.map(t=>t).join("");for(const [tag,shut,name] of l.matchAll(/<(\/?)([a-z][\w-]*)[^>]*>/gi)){if(shut)open.splice(open.findLastIndex(t=>t.startsWith("<"+name)),1);else if(!/^(br|img)$/i.test(name))open.push(tag)}
      return before+l+[...open].reverse().map(t=>"</"+t.match(/^<([\w-]+)/)[1]+">").join("")});
  }
  // The largest setting of some words inside a box. Breaks the author wrote are kept.
  function fit(html,{width,height=Infinity,leading=1.15,max=Infinity,rows=4,mark="<br>",...style}){
    const own=String(html).split(mark),tries=own.length>1?[own]:Array.from({length:Math.min(rows,plain(html).trim().split(/ +/).length)},(_,i)=>fold(html,i+1,style));
    let best=null;
    for(const lines of tries){const size=Math.min(max,width/Math.max(...lines.map(l=>em(l,style))),height/lines.length/leading);if(!best||size>best.size*1.04)best={size,lines,html:lines.join(mark)}}
    return best;
  }
  // Shrink a one-line label that would run out of its place.
  function snug(el,max,least=.5){
    if(!latin(el.textContent)||!(max>0))return el;const size=parseFloat(getComputedStyle(el).fontSize),wide=Math.max(el.scrollWidth,el.offsetWidth);
    if(wide>max)el.style.fontSize=size*Math.max(least,max/wide)+"px";return el;
  }
  (root.OilKit||={}).language=Object.freeze({get chinese(){return chinese()},say:(zh,en)=>chinese()?zh:en,hear,latin,em,fold,fit,snug,
    // How long a line feels to type or read, counted in Chinese characters.
    beats:text=>latin(text)?[...plain(text)].length*.5:[...plain(text)].length});
})(globalThis);
