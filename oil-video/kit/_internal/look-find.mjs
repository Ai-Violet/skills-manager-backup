// What a doubtful moment looks like in numbers. Pixels work on any film,
// element tracks name the object. Thresholds favour silence over noise.
export const KINDS={
  // Too little is a fault as well. Left unsaid, every round of repairs made films quieter.
  open:{name:"开头没劲",weight:12,why:"片子从摆好的画面开始，事情还没发生",fix:"第 0 秒就让动作做到一半：拖着的已经拖出去半截，要掉的已经歪了，要满的只差一格",ok:"整条片子就是要安静，而且第一眼已经有一样让人想看下去的东西"},
  flat:{name:"太平了",weight:11,why:"这一段没有新的事发生，前后几幕也都差不多静",fix:"让讲到的那件东西在这一段里再变一次，凑近看它，或者退远看它影响了多大一片。没有新内容就直接剪短",ok:"有意留给人细读，或者正好是最重那一下之后的停顿"},
  small:{name:"全片没有一下是大的",weight:11.5,why:"每个动作都只动一小块，没有哪一下让人记住",fix:"挑最要紧的那一下，做得更近、更大、更快：凑近到占满画面，变完一把退远，或者让一大片东西一起变",ok:"有意安静的自述"},
  far:{name:"镜头从头到尾一样远",weight:11.4,why:"所有东西一直是差不多的大小，看着像一张网页",fix:"要紧的那一刻凑近，变完退远",ok:"整条就是一件东西在原地变，而且它已经够大"},
  fade:{name:"主要动作只是淡入淡出",weight:11.3,why:"到点改了透明度，东西自己没有动",fix:"让它从一个地方来：翻上来、抽出来、叠上去。at 写到位的那一秒，蓄力和声音都带好了",ok:"有意安静，或者只是陪衬"},
  hold:{name:"一个构图用到底",weight:11.1,why:"镜头停在同一个距离，要紧的和不要紧的一样大",fix:"要紧的那一下凑近到占满大半个画面，变完再退远",ok:"这一段就是在看同一样东西自己变，而且它已经够大"},
  even:{name:"主角不突出",weight:10.6,why:"几样东西一样大，平着排在一起",fix:"这一刻只留一个主角，做到旁边的三四倍大，或者凑近它，让别的出画",ok:"这一幕就是要两边比"},
  wordy:{name:"画面里没有真的东西",weight:11.6,why:"用写着名字的框代替了东西本身",fix:"把东西画出来，讲钥匙就看见钥匙。常见的有现成的，别的用 SVG 画，或者用照片抠图",ok:"讲的就是一句话、一个数字，而且它占满画面"},
  crowd:{name:"字太多或太小",weight:11.7,why:"把说明都写在了画面上",fix:"一屏留一到三处要读的，其余删掉。要读的凑近到看得清",ok:"字只是真界面里的陪衬，不用读"},
  jargon:{name:"观众看不懂的说法",weight:8.4,why:"把文件名、版本号这类内部叫法写了上去",fix:"换成他会说的话，比如“先存的那份”“后存的那份”，或者直接用颜色和位置分",ok:"片子就是讲给懂这个的人看的"},
  level:{name:"劲头一样平",weight:11.55,why:"每一秒都一样用力，没有铺垫，也没有最高潮",fix:"挑一下当最高潮，做得最大最快。它前面先停半秒，什么都不动。别处收一收",ok:"有意从头密到尾的快剪"},
  beat:{name:"没照节奏表走",weight:11.6,why:"画面改过，说好的那几下没有跟着落实",fix:"停住就让所有东西都停半秒，只留一点呼吸。高潮做得比别处都大都快。时刻真的变了，就把 BEATS 改成新的",ok:"改了主意，而且新的更好"},
  slide:{name:"像幻灯片",weight:11.65,why:"摆一样东西，配一行字，等人读完",fix:"让东西自己做出那行字说的事，或者凑近看它的一处，字能删就删",ok:"就是要停下来读一句话"},
  dim:{name:"主角太暗",weight:11.75,why:"灯都压得很低，手机上只剩一团黑",fix:"立体场景建的时候写 light:\"night\"，夜里也看得清，再用 R.glow 在主角旁边放一盏暖灯。已经自己写了 R.light，就把 sky 提到 0.7、fill 提到 2",ok:"就黑这一下，紧接着灯就亮"},
  glare:{name:"彩色光刺眼",weight:10.9,why:"一盏很纯的彩色灯贴着东西照，颜色糊成一片，看不出下面是什么",fix:"光的颜色往白里调一半，比如 #20ff70 换成 #b8f2cc，power 减半。想让人看到颜色，就给灯自己上色，别靠它照亮一大片",ok:"霓虹灯牌这类，主角就是那盏灯"},
  music:{name:"配乐没跟上高潮",weight:11.35,why:"配乐从头直接放，没有对过画面",fix:"cues.json 的 music 里写 peakAt，是画面最高潮的那一秒，配乐自己会挪过去。前面想静一下再写 stopAt",ok:"有意让声音安静下来衬那一下"},
  told:{name:"靠一行字收尾",weight:10.8,why:"结论是写出来的，不是看出来的",fix:"让主角自己变成结果：满的空了，散的归到一处，被盖住的消失。遮住字也要看得懂",ok:"前面的画面已经把结果演完了"},
  narrow:{name:"凑近了还是小",weight:9.2,why:"这样东西又窄又长，整个框进来，两边就空着",fix:"别看整个，看它要紧的那一段：to 写它里面的那一行、那颗按钮，或者写 fill:'cover', at:[.5,.2] 铺满画面，at 是看它的哪一处",ok:"就是要让人看清它的整个轮廓"},
  caption:{name:"光标碰到字幕",weight:9,why:"光标图形和字幕字框重叠",fix:"把光标路径或停留位置挪开，核对字幕可读性",ok:"有意指向字幕且没有挡住字"},
  jump:{name:"一帧突变",weight:9,why:"用 t 大于某个时刻直接切换了样式、显示或位置，中间没有过程",fix:"给这个变化一段 0.15 到 0.4 秒的过程，或让它从已有的东西里长出来。补的是过程，动作的大小和快慢别减",ok:"有意的一记快切、闪一下、砸下来，原速看着有力就留着"},
  back:{name:"倒流",weight:9.5,why:"下一段用了变化之前的旧状态起步",fix:"让后一段接着前一段的结束状态往下走"},
  cut:{name:"整屏硬切",weight:4,why:"两幕之间没有任何东西承接",fix:"找一件两幕都有的东西，让它带着换过去，别改成淡入淡出",ok:"有意卡在重音上的剪辑，前后视线落点一致"},
  drag:{name:"换区没看见手拖画布",weight:10,why:"只有内容在平移，或手、点阵和纸张没有一起走",fix:"用 paper.board({t, by:me}) 换区，逐格看抓住、带动和松手滑行。字幕与人像留在屏幕坐标",ok:"有意让镜头自行平移，或只是局部推拉"},
  swap:{name:"整屏原地换掉",weight:10,why:"每个话题各写了一页，到点换掉或淡掉，画布自己没有动",fix:"把新话题放到画布的另一块地方，换话题时用手把画布拖过去，旧内容留在原处。一行就够：paper.board({t, by:me})，见风格说明",ok:"片尾清场，或口播就在说“全部推倒重来”"},
  bare:{name:"拖过去是空的",weight:7,why:"新地方只写了标题，主角等画布停稳才开始进场",fix:"把这一块的主角先摆在那边，不写 t，画布一拖就露出来。讲到别的再由手添",ok:"有意留一拍白，等下一句话"},
  sprout:{name:"东西自己冒了出来",weight:6,why:"到点改了显示或透明度，没有手去放，旁边也没有东西带它",fix:"让手拖进来或点出来，或跟着旁边的动作一起出：paper.put(元素, {t, by:me})",ok:"数字、对勾这类跟着结果变的小东西"},
  ghost:{name:"两层半透明叠着，有重影",weight:8,why:"新旧两幕同时淡入淡出",fix:"先让旧的整个移走或被盖住，再让新的出来，任何时刻只留一套能读的字。一张画布上的片子，把画布拖过去就不会叠"},
  under:{name:"物件钻到别人下面",weight:8.5,why:"正在动的主角层级比旁边的低",fix:"动作开始前就把它提到最上层，结束后再放回去",ok:"它本来就该被装进去或藏到后面"},
  sliver:{name:"残留一条没清掉的边",weight:7,why:"旧画面没有完全移出或裁净，差了几个像素",fix:"把移出距离或裁切多给一点，动作结束后直接隐藏旧画面"},
  rush:{name:"第一帧就冲到最快",weight:7.5,why:"用了只减速的曲线，或者按下的同时就开始位移",fix:"换成慢起、中段最快、滑停的曲线，手抓的东西先握住 0.05 到 0.1 秒，走多远、多快都不用减",ok:"甩开、弹出、被撞开的那一下，本来就该一上来就快"},
  crawl:{name:"后半程一直慢慢蹭",weight:5,why:"曲线尾巴太长，早就到位了还在挪",fix:"缩短时长或换尾巴短的曲线，让最后一成路程不超过四成时间",ok:"有意滑停，或者原速看不出在蹭"},
  early:{name:"零件比主人先到",weight:6,why:"装饰线、圆点一直在，只有旁边的字做了出场",fix:"让它和旁边的字一起出场，或等字到了再长出来",ok:"有意先画线，紧接着出字"},
  empty:{name:"空台，主角迟到",weight:6.5,why:"下一幕的主角等转场做完才开始入场",fix:"让主角在转场结束前就到位，或跟着转场一起带进来"},
  still:{name:"长时间没有变化",weight:3,why:"这一段没有安排新的信息",fix:"让讲到的那件东西自己变一下，或缩短停留",ok:"留给观众细读的停顿，或片尾落版"},
  idle:{name:"手在动，内容没动",weight:4.5,why:"用光标的走动填时间",fix:"让讲到的东西自己变化，手没事做就停住",ok:"手正走向马上要点的目标"},
  sound:{name:"声音和动作没对上",weight:4,why:"声音按动作的开始或旧的时刻摆放，动作改过之后没有跟着改",fix:"把声音的重音放到真正接触、停住或切换的那一帧",ok:"有意提前的铺垫声，或说话声"}
};
const mean=a=>a.length?a.reduce((x,y)=>x+y,0)/a.length:0;
const most=a=>{let m=0;for(const v of a)if(v>m)m=v;return m};
const px=n=>Math.round(n)+" 像素";
function areaOf(tiles,s){
  const xs=tiles.map(k=>k%s.cols),ys=tiles.map(k=>k/s.cols|0),x=Math.min(...xs),y=Math.min(...ys);
  return [x/s.cols,y/s.rows,(Math.max(...xs)-x+1)/s.cols,(Math.max(...ys)-y+1)/s.rows];
}
function spans(n,test,gap=0){
  const out=[];let a=-1,last=-1;
  for(let f=0;f<=n;f++){
    if(f<n&&test(f)){if(a<0)a=f;last=f}
    else if(a>=0&&(f-last>gap||f===n)){out.push([a,last]);a=-1}
  }
  return out;
}
const where=([x,y,w,h])=>w*h>.6?"整个画面":["上","中","下"][Math.min(2,(y+h/2)*3|0)]+["左","中","右"][Math.min(2,(x+w/2)*3|0)].replace("中","")+"部";

// Where did the most distinctive changed patches of A go in B?
function shift(A,B,w,h){
  const P=20,R=26,list=[];
  for(let y=2;y+P<h-2;y+=10)for(let x=2;x+P<w-2;x+=10){
    let d=0,e=0;for(let j=0;j<P;j+=2)for(let i=0;i<P;i+=2){const k=(y+j)*w+x+i;d+=Math.abs(A[k]-B[k]);e+=Math.abs(A[k]-A[k+2])+Math.abs(A[k]-A[k+2*w])}
    if(d>350&&e>900)list.push({x,y,d,e});
  }
  list.sort((a,b)=>b.e-a.e);
  const found=[];
  for(const p of list.slice(0,14)){
    let best=Infinity,bx=0,by=0;
    for(let dy=-R;dy<=R;dy++)for(let dx=-R*1.6|0;dx<=R*1.6;dx++){
      if(p.x+dx<0||p.y+dy<0||p.x+dx+P>w||p.y+dy+P>h)continue;
      let c=0;for(let j=0;j<P&&c<best;j+=2)for(let i=0;i<P;i+=2)c+=Math.abs(A[(p.y+j)*w+p.x+i]-B[(p.y+dy+j)*w+p.x+dx+i]);
      if(c<best){best=c;bx=dx;by=dy}
    }
    if(best<p.d*.3&&(bx||by))found.push({x:bx,y:by,at:p});
  }
  if(found.length<2)return null;
  // Agreement between patches separates motion from coincidence.
  const best=found.map(a=>[found.filter(b=>Math.hypot(a.x-b.x,a.y-b.y)<=2).length,a]).sort((a,b)=>b[0]-a[0])[0];
  return best[0]>=2&&best[0]>=found.length*.4?best[1]:null;
}
export async function findPixels(s,info,frames,tracked,lanes){
  const {diff,ink,tone,count,fps}=s,K=s.cols*s.rows,out=[],t=f=>f/fps;
  const total=diff.map(d=>mean([...d])),busy=diff.map(d=>d.reduce((n,v)=>n+(v>1.2),0));
  const near=Math.max(2,Math.round(fps/15));

  // Name the corners that lost or gained something, for readers without eyes.
  const change=(f,g=f-1)=>{
    const lost=new Map(),got=new Map(),add=(m,k)=>{const w=where(areaOf([k],s));m.set(w,(m.get(w)||0)+1)};
    for(let k=0;k<K;k++){const a=ink[g][k],b=ink[f][k];if(a>2.5&&b<a*.35)add(lost,k);else if(b>2.5&&a<b*.35)add(got,k)}
    const say=m=>[...m].filter(x=>x[1]>1).sort((x,y)=>y[1]-x[1]).slice(0,4).map(x=>x[0]).join("、");
    return [say(lost)&&say(lost)+"的东西没了",say(got)&&say(got)+"多出了东西"].filter(Boolean).join("，");
  };

  // A tile that changes in one frame and is quiet on both sides did not move.
  const calm=(k,f,v)=>[f-2,f-1,f+1,f+2].every(g=>!(g>0&&g<count&&diff[g][k]>v));
  for(let f=1;f<count;f++){
    const hit=[],leap=[];
    for(let k=0;k<K;k++){
      const v=diff[f][k];if(v<8)continue;
      // A whole stage may be swapped while something else keeps moving.
      if(calm(k,f,v*.4))leap.push(k);
      let quiet=true;
      for(let i=1;i<=near&&quiet;i++)if((f-i>0&&diff[f-i][k]>v*.3)||(f+i<count&&diff[f+i][k]>v*.3))quiet=false;
      if(quiet)hit.push(k);
    }
    if(leap.length>K*.4&&hit.length<leap.length)hit.splice(0,hit.length,...leap);
    const share=hit.length/K;
    // During a fast pan everything arrives at once, and nothing popped.
    // Below 24 fps ordinary movement already looks like a jump.
    if(share<.035||share<.5&&fps<24)continue;
    if(share<.5&&Math.min(busy[f-1],busy[f+1]??0)>K*.25)continue;
    const area=areaOf(hit,s);
    let stay=0,flat=0;
    for(let k=0;k<K;k++){
      const shift=Math.max(...[0,1,2].map(c=>Math.abs(tone[f-1][k*3+c]-tone[f][k*3+c])));
      if(shift<22)stay++;
      if(ink[f-1][k]<2.5&&ink[f][k]<2.5&&shift>14)flat++;
    }
    // On a white page the picture is only its text and images.
    const inHit=new Set(hit),part=g=>{let n=0,c=0;for(let k=0;k<K;k++)if(ink[g][k]>1.6){c++;n+=inHit.has(k)}return c>K*.05?n/c:0};
    const replaced=part(f-1)>.6&&part(f)>.6;
    const base={at:t(f),start:t(f),end:t(f),share,pixel:true,area};
    if(share>=.5||busy[f]/K>.75&&share>.3||replaced){
      if(stay/K>.08&&flat/K>.3)out.push({...base,kind:"jump",sure:true,size:1,area:null,who:"底色",what:`主体还在，${Math.round(share*100)}% 的画面在 1 帧里换了底色。${change(f)}`});
      else out.push({...base,kind:"cut",sure:false,size:.6,area:null,who:"整个画面",what:"原来的内容在 1 帧里全部换掉，前后都没有过渡。"+change(f)});
    }else if(area[1]>.7&&area[3]<.25&&area[2]<.8){
      // A caption line at the foot is meant to change at once.
    }else{
      const rise=mean(hit.map(k=>ink[f][k]-ink[f-1][k]));
      out.push({...base,kind:"jump",sure:share>.12,size:Math.min(1,.35+share*2),who:"画面"+where(area),what:`这一块在 1 帧里${rise>1.5?"突然出现":rise<-1.5?"突然消失":"换了样子"}，占画面 ${Math.max(1,Math.round(share*100))}%，前后几帧都没有过程`});
    }
  }

  // A transition that starts at full force after a gentler lead-in.
  if(!tracked)for(let f=3;f<count-3;f++){
    const prior=Math.max(total[f-1],total[f-2],total[f-3]);
    if(total[f]<9||prior<3||total[f]<prior*2.4||total[f]<total[f+1]||Math.min(total[f+1],total[f+2])<total[f]*.4||busy[f]<K*.55)continue;
    if(out.some(o=>Math.abs(o.at-t(f))<.06))continue;
    out.push({kind:"jump",sure:false,at:t(f),start:t(f),end:t(f),share:.6,pixel:true,size:.75,area:null,who:"整个画面",
      what:`整幅画面的变化量在 1 帧里猛增到前几帧的 ${(total[f]/prior).toFixed(1)} 倍，前面的动作没有接过来。这一帧里${change(f)||"整体换了样子"}。对照前后两格，看标题、数字有没有突然消失或退回旧值`,
      why:"两段动画在这一刻硬接，前一段的结束状态和后一段的起点对不上",
      fix:"让同一件东西在切点两边位置、数值相同，消失的标题先退场。踩在重音上也一样要接"});
  }

  // An edge sweeping across trips one tile after another. That is a wipe.
  const single=out.filter(f=>f.kind==="jump"&&f.share<.5);
  for(const f of single)if(single.some(g=>g!==f&&Math.abs(g.at-f.at)<.12&&g.area.join()!==f.area.join()))f.wipe=true;
  out.splice(0,out.length,...out.filter(f=>!f.wipe));

  // The stage goes bare between two filled pictures.
  const full=ink.map(e=>e.reduce((n,v)=>n+(v>1.6),0)/K);
  const reach=Math.round(1.2*fps),filled=full.map((_,f)=>[Math.max(0,...full.slice(Math.max(0,f-reach),f)),Math.max(0,...full.slice(f+1,f+reach))]);
  for(const [a,b] of spans(count,f=>full[f]<.3*filled[f][1]&&(f<reach*.5||full[f]<.4*filled[f][0])&&filled[f][1]>.12,1)){
    const long=(b-a+1)/fps,opening=a<3;
    if(long<(opening?.5:.15)||b>=count-2)continue;
    out.push({kind:"empty",sure:false,at:t((a+b)>>1),start:t(a),end:t(b),size:Math.min(1,.4+long),area:null,who:"整个画面",
      what:`${long.toFixed(2)} 秒里画面上几乎没有东西，有内容的面积只有 ${Math.round(full[(a+b)>>1]*100)}%，随后才涨到 ${Math.round(filled[b][1]*100)}%`,...(opening?{why:"开场等了一会儿主角才出现"}:{})});
  }

  // Long holds, and stretches where only something small wanders about.
  const patience=info.duration<=30?1.5:3;
  for(const [a,b] of spans(count,f=>f>0&&busy[f]<=2,0)){
    const long=(b-a+1)/fps,ending=b>=count-2,cells=new Set();
    for(let f=a;f<=b;f++)if(busy[f])diff[f].forEach((v,k)=>v>1.2&&cells.add(k));
    if(cells.size>3)continue;
    if(long<(ending?patience+1:patience))continue;
    out.push({kind:"still",sure:false,at:t((a+b)>>1),start:t(a),end:t(b),size:Math.min(1,long/6),area:null,who:"整个画面",what:`连续 ${long.toFixed(1)} 秒${cells.size?"只有一小块在变，其余":""}每一帧都一样`+(ending?"，一直到片尾":"")});
  }
  if(!tracked)for(const [a,b] of spans(count,f=>f>0&&busy[f]>0&&busy[f]<=Math.max(4,K*.045),Math.round(fps*.25))){
    const long=(b-a+1)/fps;
    if(long<2)continue;
    const cells=new Set();let moving=0;
    for(let f=a;f<=b;f++){if(busy[f])moving++;diff[f].forEach((v,k)=>v>1.2&&cells.add(k))}
    // A caption or a counter works in one place, a wandering hand does not.
    if(cells.size<K*.07||moving<(b-a)*.4)continue;
    // Marks left behind are content, a hand leaves the picture as it was.
    let left=0;for(let k=0;k<K;k++)left+=Math.abs(ink[a-1][k]-ink[b][k])>1||Math.abs(tone[a-1][k*3+1]-tone[b][k*3+1])>3;
    if(left>5)continue;
    out.push({kind:"idle",sure:false,at:t((a+b)>>1),start:t(a),end:t(b),size:Math.min(1,long/5),pixel:true,area:null,who:"画面上的小东西",what:`${long.toFixed(1)} 秒里只有很小一块在移动，其余内容没有变化`});
  }

  // Without tracks, match patches between frames to read real speed. A fade
  // changes many pixels at once but moves none of them.
  const diag=Math.hypot(info.width,info.height),w=info.width>=info.height?320:180,h=info.width>=info.height?180:320;
  if(!tracked){
    const list=spans(count,f=>f>0&&busy[f]>K*.03,2).filter(([a,b])=>b-a>fps*.15).slice(0,60);let next=0;
    await Promise.all(Array.from({length:lanes},async()=>{while(next<list.length){
      const [a,b]=list[next++],shots=await frames(info.file,fps,a-1,Math.min(b-a+2,Math.round(fps*2)),w,h),speed=[];
      let at=null;
      for(let i=1;i<shots.length;i++){const m=shift(shots[i-1],shots[i],w,h);speed.push(m?Math.hypot(m.x,m.y)*info.width/w:0);if(m&&!at)at=m.at}
      const top=Math.max(...speed),path=speed.reduce((x,y)=>x+y,0),go=speed.findIndex(v=>v>top*.8);
      if(top<diag*.012||path<diag*.05||speed.filter(v=>v>0).length<6)continue;
      const lead=speed.slice(0,go).reduce((x,y)=>x+y,0),still=a<3?1:total[a-2];
      const cells=[];for(let k=0;k<K;k++)if(diff.slice(a,Math.min(b,a+6)).some(d=>d[k]>3))cells.push(k);
      const area=cells.length?areaOf(cells,s):null,who="画面"+(area?where(area):"")+"的物件";
      let sum=0;const ninety=speed.findIndex(v=>(sum+=v)>=path*.9)+1,n=speed.length;
      const run=speed.slice(go,go+6).map(v=>Math.round(v)).join("、");
      if(speed.slice(go,go+6).every(v=>v>0)&&go<=2&&lead<path*.03&&still<.3&&speed[go+1]>speed[go]*.5&&speed[go]>=top*.85&&speed[go]>path*.045)
        out.push({kind:"rush",sure:false,at:t(a+go),start:t(a+go-1),end:t(b),size:.7,area,who,what:`前一帧还没动，这一帧就走了约 ${px(speed[go])}，已经是全程最快。接着几帧约 ${run} 像素`});
      else if(n/fps>=.5&&ninety<n*.42&&path*.1>8)
        out.push({kind:"crawl",sure:false,at:t(a+ninety),start:t(a),end:t(b),size:.4,area,who,what:`约 ${(ninety/fps).toFixed(2)} 秒走完九成，剩下 ${((n-ninety)/fps).toFixed(2)} 秒只挪了一点`});
    }}));
  }

  // Double exposure: the middle frame is a weighted sum of before and after.
  const W=info.width>=info.height?256:144,H=info.width>=info.height?144:256,jobs=[];
  for(const [a,b] of spans(count,f=>f>0&&busy[f]>K*.12,1)){
    if(b-a<2)continue;
    // Slide a short window over long moves.
    const w=Math.round(fps*.3);
    if(b-a<=w*1.6)jobs.push([a-1,b]);else for(let f=a-1;f<b&&jobs.length<160;f+=Math.round(w/2))jobs.push([f,Math.min(b,f+w)]);
  }
  const hits=[];let next=0;
  await Promise.all(Array.from({length:lanes},async()=>{while(next<jobs.length){
    const [a,b]=jobs[next++],n=b-a+1,list=await frames(info.file,fps,a,n,W,H);
    if(list.length<4)continue;
    const A=list[0],B=list.at(-1),edge=(p,i)=>Math.abs(p[i]-p[i+1])+Math.abs(p[i]-p[i+W]);
    const both=[];
    for(let y=1;y<H-1;y++)for(let x=1;x<W-1;x++){const i=y*W+x;if(Math.abs(A[i]-B[i])>24&&(edge(A,i)>22||edge(B,i)>22))both.push(i)}
    if(both.length<W*H*.012)continue;
    for(let j=1;j<list.length-1;j++){
      const M=list[j];let ab=0,bb=0;
      for(const i of both){const d=B[i]-A[i];ab+=(M[i]-A[i])*d;bb+=d*d}
      const m=ab/bb;if(m<.2||m>.8)continue;
      let bad=0,ea=0,eb=0,na=0,nb=0;
      for(const i of both){
        bad+=Math.abs(M[i]-(A[i]+m*(B[i]-A[i])));
        // Both old and new outlines must still be visible in the mix.
        if(edge(A,i)>40&&edge(B,i)<14){na++;ea+=edge(M,i)>8}
        if(edge(B,i)>40&&edge(A,i)<14){nb++;eb+=edge(M,i)>8}
      }
      if(bad/both.length<9&&na>30&&nb>30&&ea/na>.75&&eb/nb>.75)hits.push([a+j,m]);
    }
  }}));
  hits.sort((x,y)=>x[0]-y[0]);
  const frame=new Set(hits.map(h=>h[0]));
  for(const [a,b] of spans(count,f=>frame.has(f),2)){
    if((b-a+1)/fps<.03)continue;
    out.push({kind:"ghost",sure:b-a>=2,at:t((a+b)>>1),start:t(a),end:t(b),size:.8,area:null,who:"前后两幅画面",what:`连续 ${b-a+1} 帧都是新旧两幅画面按比例混在一起，两边的轮廓同时看得见`});
  }
  return out;
}

// A strip a few pixels wide along one side, there for a while but not always.
export function findRims({raw,band,rows,fps,count},info){
  const out=[],stride=band*4*3;
  ["左","右","上","下"].forEach((name,side)=>{
    const at=(f,y,x)=>f*rows*stride+y*stride+(side*band+x)*3;
    const thin=f=>{ // Width of the strip, or 0.
      for(let n=1;n<=Math.max(3,band*.45);n++){
        let edge=0,even=0;
        for(let y=0;y<rows;y++){
          const a=at(f,y,n-1),b=at(f,y,Math.min(band-1,n+1)),c=at(f,y,band-1),gap=(p,q)=>Math.abs(raw[p]-raw[q])+Math.abs(raw[p+1]-raw[q+1])+Math.abs(raw[p+2]-raw[q+2]);
          edge+=gap(a,b)>60;even+=gap(b,c)<24;
        }
        if(edge>rows*.85&&even>rows*.85)return n;
      }
      return 0;
    };
    const width=Array.from({length:count},(_,f)=>thin(f));
    for(const [a,b] of spans(count,f=>width[f]>0,1)){
      const long=(b-a+1)/fps;
      if(long<.4||long>info.duration*.7||a===0)continue;
      out.push({kind:"sliver",sure:false,at:a/fps+.05,start:a/fps,end:Math.min(info.duration,(b+1)/fps),size:.6,area:side<2?[side?.8:0,.35,.2,.2]:[.4,side===2?0:.8,.2,.2],who:"画面"+name+"边缘",
        what:`最${name}边有一条约 ${width[(a+b)>>1]} 像素宽的异色细边，停了 ${long.toFixed(1)} 秒`});
    }
  });
  return out;
}

export function findTracks(track,map,s,info){
  const {items,width:W,height:H,fps}=track,diag=Math.hypot(W,H),area=W*H,out=[],moves=[];
  const vt=f=>(f/fps-map.start)*map.slow,inside=t=>t>=0&&t<info.duration;
  const norm=([x,y,w,h])=>{const a=Math.max(0,x/W),b=Math.max(0,y/H);return [a,b,Math.min(1-a,w/W),Math.min(1-b,h/H)]};
  const by=new Map();
  for(const r of track.rows){if(!by.has(r[1]))by.set(r[1],[]);by.get(r[1]).push(r)}
  const start=track.rows.length?track.rows[0][0]:0;
  // Records exist only where something changed, so hold the last one.
  const at=(id,f)=>{const l=by.get(id);if(!l||l[0][0]>f)return null;let a=0,b=l.length-1;while(a<b){const m=(a+b+1)>>1;if(l[m][0]<=f)a=m;else b=m-1}return l[a]};
  const corner=(p,q)=>Math.max(Math.hypot(q[2]-p[2],q[3]-p[3]),Math.hypot(q[2]+q[4]-p[2]-p[4],q[3]+q[5]-p[3]-p[5]));
  const follows=(id,p,q,f)=>{
    const P=items[id].parent;if(P<0||!by.has(P))return false;
    const a=at(P,f-1),b=at(P,f);
    if(!a||!b||a===b||corner(a,b)<.3)return false;
    const rel=(r,o)=>[(r[2]-o[2])/o[4],(r[3]-o[3])/o[5],r[4]/o[4]];
    const u=rel(p,a),v=rel(q,b);
    return u.every((n,i)=>Math.abs(n-v[i])<.006)||Math.hypot((q[2]-p[2])-(b[2]-a[2]),(q[3]-p[3])-(b[3]-a[3]))<.6;
  };
  const popped=t=>{ // Do the pictures agree that this happened in one frame?
    const f=Math.round(t*s.fps);let best=0,at=f;
    for(const g of [f-1,f,f+1])if(s.diff[g]){const n=s.diff[g].reduce((x,v)=>x+(v>6),0);if(n>best){best=n;at=g}}
    return {f:at,n:best};
  };
  const tilesIn=([x,y,w,h],f,test)=>{let n=0,c=0;for(let j=0;j<s.rows;j++)for(let i=0;i<s.cols;i++){
    if((i+1)/s.cols<=x||i/s.cols>=x+w||(j+1)/s.rows<=y||j/s.rows>=y+h)continue;c++;n+=test(j*s.cols+i,f)}return c?n/c:0};
  const cursors=Object.keys(items).filter(id=>items[id].cursor).map(Number);
  const pops=[];

  for(const [id,rows] of by){
    const item=items[id];if(!item)continue;
    const steps=[],r0=rows[0],t0=vt(r0[0]);
    if(!item.cursor&&!item.line&&r0[0]>start&&inside(t0)&&r0[6]>=.85&&r0[9]*r0[10]>area*.01&&!(item.text&&item.name.replace(/.*「|」/g,"").length<2)){
      const box=norm(r0.slice(7,11));pops.push({t:t0,f:r0[0],id,on:true,box,size:box[2]*box[3]});
    }
    for(let i=1;i<rows.length;i++){
      const p=rows[i-1],q=rows[i],f=q[0],t=vt(f);if(!inside(t))continue;
      const va=p[9]*p[10],vb=q[9]*q[10],shown=p[6]*(va>4),now=q[6]*(vb>4);
      if(!item.cursor&&f>start&&(shown<=.06&&now>=.85||shown>=.85&&now<=.06)&&Math.max(va,vb)>area*.01&&!(p[6]>.5&&q[6]>.5&&corner(p,q)>diag*.01)&&!(item.text&&item.name.replace(/.*「|」/g,"").length<2)){
        const box=norm((now>shown?q:p).slice(7,11));
        pops.push({t,f,id,on:now>shown,box,size:box[2]*box[3]});
      }
      if(shown>.05&&now>.05&&f-p[0]<=60){
        const d=corner(p,q);
        if(d>.25&&!follows(id,p,q,f))steps.push({f,d,p,q});
      }
    }
    // Continuous stretches of an element's own movement.
    let seg=[];
    const close=()=>{
      if(!seg.length)return;const g=seg;seg=[];
      const path=g.reduce((n,x)=>n+x.d,0),a=g[0].f-1,b=g.at(-1).f,n=b-a,top=Math.max(...g.map(x=>x.d)),peak=g.findIndex(x=>x.d===top);
      const visible=g[0].p,biggest=Math.max(...g.map(x=>x.q[9]*x.q[10]));
      let run=0;const ninety=(g.find(x=>(run+=x.d)>=path*.9)||g.at(-1)).f-a;
      const m={who:item.name,start:vt(a),end:vt(b),path,first:g[0].d,peak:(g[peak].f-a)/n,ninety:ninety/n,id,cursor:item.cursor};
      if(path>diag*.03&&n>3)moves.push(m);
      const box=norm([Math.min(...g.map(x=>x.q[7]),visible[7]),Math.min(...g.map(x=>x.q[8]),visible[8]),0,0]);
      box[2]=Math.min(1-box[0],Math.max(...g.map(x=>x.q[7]+x.q[9]))/W-box[0]);box[3]=Math.min(1-box[1],Math.max(...g.map(x=>x.q[8]+x.q[10]))/H-box[1]);
      // One step far beyond its neighbours is a teleport.
      for(let i=0;i<g.length;i++){
        const around=Math.max(g[i-1]&&g[i].f-g[i-1].f<4?g[i-1].d:0,g[i+1]&&g[i+1].f-g[i].f<4?g[i+1].d:0);
        if(g[i].d>diag*.035&&around<g[i].d*.3&&(item.cursor||biggest>area*.012)&&g[i].p[6]>.3&&g[i].q[6]>.3){
          const t=vt(g[i].f),dx=g[i].q[2]-g[i].p[2],prev=g.slice(0,i).slice(-12),was=prev.reduce((n,x)=>n+x.q[2]-x.p[2],0);
          if(!item.cursor&&popped(t).n<3)continue;
          const reverse=Math.abs(was)>diag*.02&&was*dx<0;
          out.push({kind:reverse?"back":"jump",sure:true,at:t,start:t,end:t,size:item.cursor?.1:Math.min(1,.5+g[i].d/diag),area:box,who:item.name,
            what:`1 帧里跳了 ${px(g[i].d)}，前后几帧最多只动 ${px(around)}`+(reverse?"，而且方向和刚才相反":""),id});
        }
      }
      if(n<8||path<diag*.05||!item.cursor&&!item.line&&biggest<area*.004)return;
      const seenBefore=visible[6]>.5&&visible[9]*visible[10]>visible[4]*visible[5]*.4;
      // A drawn line carried along by its board is not being drawn.
      if(item.line&&g.reduce((n,x)=>n+Math.hypot(x.q[2]-x.p[2],x.q[3]-x.p[3]),0)>path*.5)return;
      const rest=at(id,a-3);
      // Already flying when it comes into view is an entrance, not a start.
      const rush=rest&&rest[6]>.5&&rest[9]*rest[10]>rest[4]*rest[5]*.4&&g[1].d>g[0].d*.5&&g[0].d>=top*.9&&g[0].d>diag*.014&&g[0].d/path>.045&&seenBefore&&g.length>6;
      const held=cursors.some(c=>{const u=at(c,a),v=at(c,b);return u&&v&&Math.hypot(v[2]-u[2],v[3]-u[3])>path*.4});
      const series=g.slice(0,6).map(x=>Math.round(x.d)).join("、");
      if(rush)out.push({kind:"rush",sure:held||g[0].d/path>.09,at:vt(g[0].f),start:vt(a),end:vt(b),size:Math.min(1,.55+g[0].d/diag*4),area:box,who:item.name,id,
        what:`${(n/fps).toFixed(2)} 秒走 ${px(path)}，第 1 帧就走了 ${px(g[0].d)}，是全程最快的一帧。前几帧依次走 ${series} 像素`+(m.ninety<.5?`，走完九成只用了 ${Math.round(m.ninety*100)}% 的时间，后面都在慢慢蹭`:"")});
      else if(!item.cursor&&!item.made&&n/fps>=.5&&m.ninety<.42&&path*.1>8&&g.length>n*.7)out.push({kind:"crawl",sure:false,at:vt(a+ninety),start:vt(a),end:vt(b),size:.4,area:box,who:item.name,id,
        what:`${(n/fps).toFixed(2)} 秒走 ${px(path)}，前 ${(ninety/fps).toFixed(2)} 秒走完九成，剩下 ${((n-ninety)/fps).toFixed(2)} 秒只挪了 ${px(path*.1)}`});
    };
    for(const x of steps){if(seg.length&&x.f-seg.at(-1).f>3)close();seg.push(x)}
    close();

    // A nearly gone layer that leaves a strip a few pixels wide.
    if(item.cursor||item.line)continue;
    let a=null;
    const flush=f=>{
      if(a&&f-a.f>=6){
        const t=vt(a.f),u=vt(f-1);
        if(inside(t)&&u-t<info.duration*.7)out.push({kind:"sliver",sure:false,at:t+Math.min(.1,(u-t)/2),start:t,end:Math.min(u,info.duration),size:.6,area:null,who:item.name,id,
          what:`本来有 ${Math.round(a.r[4])}×${Math.round(a.r[5])}，现在只剩 ${Math.round(a.r[9])}×${Math.round(a.r[10])} 的一条还露在画面里，停了 ${(u-t).toFixed(2)} 秒`,edge:a.r.slice(7,11)});
      }
      a=null;
    };
    let wasBig=false;
    for(const r of rows){
      const thin=r[6]>.3&&(r[9]>0&&r[9]<=8&&r[4]>80&&r[10]>H*.2||r[10]>0&&r[10]<=8&&r[5]>80&&r[9]>W*.2);
      if(thin&&wasBig){if(!a)a={f:r[0]};a.r=r;}
      else flush(r[0]);
      if(r[9]*r[10]>area*.03)wasBig=true;
    }
    flush(Math.round((map.start+info.duration/map.slow)*fps));
  }

  // Appearances count only when the pixels jump too. A swap of twins does not.
  const groups=[];
  for(const p of pops.sort((a,b)=>a.f-b.f)){
    // A subtitle line can change instantly. Keep checking position, occlusion
    // and cursor contacts, and never exempt a whole overlay or a large panel.
    if(items[p.id].caption&&p.box[1]>.7&&p.box[3]<.25)continue;
    const g=groups.at(-1);if(g&&p.f===g[0].f)g.push(p);else groups.push([p]);
  }
  for(const g of groups){
    const v=popped(g[0].t),K=s.cols*s.rows;
    const real=g.filter(p=>tilesIn(p.box,v.f,(k,f)=>s.diff[f]?.[k]>6&&!(s.diff[f-2]?.[k]>s.diff[f][k]*.4)&&!(s.diff[f+2]?.[k]>s.diff[f][k]*.4))>.3)
      // The outer element speaks for its contents.
      .filter((p,_,l)=>!l.some(o=>o!==p&&o.on===p.on&&isInside(items,p.id,o.id)));
    if(!real.length)continue;
    const share=real.reduce((n,p)=>Math.max(n,p.size),0),whole=v.n/K>.4&&share>.6;
    if(share<.006)continue;
    real.sort((a,b)=>b.size-a.size);
    const list=on=>real.filter(p=>p.on===on).slice(0,3).map(p=>items[p.id].name).join("、"),on=list(true),off=list(false);
    out.push({kind:whole?"cut":"jump",sure:!whole,at:g[0].t,start:g[0].t,end:g[0].t,size:whole?.6:Math.min(1,.5+share*2),area:whole?null:real[0].box,who:items[real[0].id].name,share,
      what:[on&&"突然出现 "+on,off&&"突然消失 "+off].filter(Boolean).join("，")+"，只用了 1 帧"});
  }

  // Text that returns to an earlier value belongs to an earlier state.
  const said=new Map();
  for(const [f,id,str] of track.texts){
    const l=said.get(id)||[];said.set(id,l);
    const old=l.findLastIndex(x=>x.str===str);
    if(old>=0&&old<l.length-1&&str.length>1&&/\d/.test(str)&&f-l.at(-1).f>fps*.25&&inside(vt(f))){
      const r=at(id,f);
      if(r&&r[6]>.3)out.push({kind:"back",sure:false,at:vt(f),start:vt(f),end:vt(f),size:.7,area:norm(r.slice(7,11)),who:items[id].name,what:`文字从「${l.at(-1).str}」跳回了 ${((f-l[old].f)/fps).toFixed(1)} 秒前出现过的「${str}」`});
    }
    l.push({f,str});
  }

  // Two readable layers on the same spot, at least one of them see-through.
  const words=[...by.keys()].filter(id=>items[id]&&!items[id].cursor&&(items[id].text||/^(img|video|canvas)$/.test(items[id].tag))),fades=new Map();
  for(const id of words)for(const r of by.get(id))if(r[6]>.14&&r[6]<.86&&inside(vt(r[0])))(fades.get(r[0])||fades.set(r[0],[]).get(r[0])).push(id);
  const clash=new Map();
  for(const [f,ids] of fades)for(const a of ids){
    const p=at(a,f);
    for(const b of words){
      if(a===b||isInside(items,a,b)||isInside(items,b,a))continue;
      const q=at(b,f);if(!q||q[6]<.14||b<a&&ids.includes(b))continue;
      const w=Math.min(p[7]+p[9],q[7]+q[9])-Math.max(p[7],q[7]),h=Math.min(p[8]+p[10],q[8]+q[10])-Math.max(p[8],q[8]);
      if(w<16||h<8||w*h<.25*Math.min(p[9]*p[10],q[9]*q[10]))continue;
      // A caption fading in over its photo is fine. Two scenes trading places is not.
      const later=x=>{const r=at(x,f+Math.round(fps*.5));return r?r[6]*(r[9]*r[10]>4):0},trade=later(a)<.1!==later(b)<.1;
      if(!(items[a].text&&items[b].text)&&!trade)continue;
      if(!items[a].text&&!items[b].text)continue;
      // A dialog on its own solid card may rise quickly above a page.
      const card=(x,y)=>{for(let c=items[x].parent;c>=0&&!isInside(items,y,c);c=items[c]?.parent??-1){const r=at(c,f);if(r&&r[11]&&r[9]*r[10]<area*.6)return true}return false};
      // Nor can anything show through an opaque page that lies on top.
      const top=Math.max(a,b),low=Math.min(a,b);
      let covered=false;for(let c=items[top].parent;c>=0&&!isInside(items,low,c);c=items[c]?.parent??-1){const r=at(c,f);if(r&&r[11]&&r[6]>.95)covered=true}
      if(covered||card(a,b)||card(b,a))continue;
      const o=clash.get(f)||{n:0,pair:[a,b],box:[Math.min(p[7],q[7]),Math.min(p[8],q[8]),Math.max(p[7]+p[9],q[7]+q[9])-Math.min(p[7],q[7]),Math.max(p[8]+p[10],q[8]+q[10])-Math.min(p[8],q[8])]};
      o.n++;clash.set(f,o);
    }
  }
  const last=clash.size?most(clash.keys())+1:0;
  for(const [a,b] of spans(last,f=>clash.has(f),3)){
    if(b-a<2)continue;
    const o=clash.get(a+((b-a)>>1))||clash.get(a);
    // Overlap in layout is not enough, the text must really be on screen.
    const f=Math.round(vt((a+b)>>1)*s.fps);
    if(tilesIn(norm(o.box),f,(k,g)=>s.ink[g]?.[k]>1.5)<.2)continue;
    out.push({kind:"ghost",sure:true,at:vt((a+b)>>1),start:vt(a),end:vt(b),size:.9,area:norm(o.box),who:o.pair.map(i=>items[i].name).join(" 和 "),what:`${b-a+1} 帧里这两样东西半透明地叠在同一个位置，新旧都看得见`});
  }

  // A mover that slides beneath a neighbour which was clear of it before.
  const under=new Map();
  for(const [f,id,by2,share] of track.covers){const k=id+"/"+by2;(under.get(k)||under.set(k,[]).get(k)).push([f,share])}
  for(const [k,l] of under){
    const [id,over]=k.split("/").map(Number),top=l.reduce((a,b)=>b[1]>a[1]?b:a),r=at(id,top[0]),o=at(over,top[0]);
    if(!r||!o||top[1]<10||r[9]*r[10]<area*.015||l.length<2)continue;
    // Another scene closing over this one is a transition, not a collision.
    let scene=false;for(let p=over;p>=0&&!isInside(items,id,p);p=items[p]?.parent??-1){const c=at(p,top[0]);if(c&&c[9]*c[10]>area*.6)scene=true}
    // A tool bar or caption declared to stay on top is passed under by whatever travels.
    if(scene||items[over].over)continue;
    // Things drawn into another pass their neighbours on the way. That is the move itself.
    const [a1,b1]=(items[id].into??"").split(",").map(Number),now=top[0]/fps;if(items[id].into&&now>=a1-.05&&now<=b1+.05)continue;
    const first=moves.filter(m=>m.id===id||isInside(items,id,m.id)).find(m=>m.start<=vt(top[0])+.05&&m.end>=vt(top[0])-.05);
    const a=first?Math.round((first.start/map.slow+map.start)*fps):l[0][0],p=at(id,a),q=at(over,a);
    if(!p||!q)continue;
    const overlap=(x,y)=>Math.max(0,Math.min(x[7]+x[9],y[7]+y[9])-Math.max(x[7],y[7]))*Math.max(0,Math.min(x[8]+x[10],y[8]+y[10])-Math.max(x[8],y[8]))/Math.max(1,x[9]*x[10]);
    if(overlap(p,q)>.02||corner(p,r)<diag*.02)continue;
    // The neighbour must hold still, otherwise this is a deliberate cover.
    if(corner(q,o)>corner(p,r)*.5)continue;
    const a0=vt(l[0][0]),b0=vt(l.at(-1)[0]);
    if(!inside(a0))continue;
    out.push({kind:"under",sure:top[1]>=12&&top[1]<90,at:vt(top[0]),start:a0,end:Math.min(b0,info.duration),size:Math.min(1,.5+top[1]/100),area:norm([Math.min(r[7],o[7]),Math.min(r[8],o[8]),Math.max(r[7]+r[9],o[7]+o[9])-Math.min(r[7],o[7]),Math.max(r[8]+r[10],o[8]+o[10])-Math.min(r[8],o[8])]),
      who:items[id].name,what:`它在动的时候被不动的 ${items[over].name} 盖住，最多盖住 ${top[1]}%`,id});
  }

  // A line that sits there alone until its words finally come.
  const waiting=new Map();
  for(const [f,who,mate,x,y,w,h,on] of track.early??[]){
    if(on){waiting.set(who,{f,mate});continue}
    const a=waiting.get(who);waiting.delete(who);if(!a)continue;
    const from=Math.max(0,vt(a.f)),to=vt(f);
    if(to-from<.6||!inside(to))continue;
    out.push({kind:"early",sure:false,at:from+Math.min(.1,(to-from)/2),start:from,end:to,size:Math.min(1,.4+(to-from)/5),area:norm([x-40,y-40,w+80,h+80]),who,what:`它自己在画面上待了 ${(to-from).toFixed(1)} 秒，旁边的 ${a.mate} 才出现`});
  }

  // Only the hand travels while everything it talks about stays put.
  // What moves inside a canvas or one large drawing cannot be told apart, so nothing is claimed about it.
  const canvas=Object.entries(items).some(([id,i])=>i.tag==="canvas"||i.tag==="svg"&&!i.cursor&&(by.get(+id)??[]).some(r=>r[4]*r[5]>map.width*map.height*.12));
  if(cursors.length&&!canvas){
    const hand=new Set(),other=new Set();
    for(const [id,rows] of by)for(let i=1;i<rows.length;i++)if(rows[i][0]>start){
      const f=Math.round(vt(rows[i][0])*10);(items[id]?.cursor?hand:other).add(f);
    }
    for(const [f] of track.texts)if(f>start)other.add(Math.round(vt(f)*10));
    for(const [a,b] of spans(Math.ceil(info.duration*10),f=>!other.has(f),0)){
      let n=0;for(let f=a;f<=b;f++)n+=hand.has(f);
      if(b-a<18||n<(b-a)*.35)continue;
      out.push({kind:"idle",sure:true,at:(a+b)/20,start:a/10,end:b/10,size:Math.min(1,(b-a)/40),area:null,who:"光标",what:`${((b-a)/10).toFixed(1)} 秒里只有光标在走，画面里别的东西都没有变化`});
    }
  }
  return {found:out,moves,canvas};
}
// These three times come from observed positions, including for a board
// that contains a single image and has no text to track.
export function dragPhases({shots,width,height}){
  const min=Math.min(width,height)*.01,phases=[];
  let held;
  for(let i=1;i<shots.length;i++){
    const a=shots[i-1],b=shots[i],p=a.paper,q=b.paper;
    if(!p?.synced||!q?.synced||Math.abs(q.z/p.z-1)>.002){held=null;continue}
    const dx=q.x-p.x,dy=q.y-p.y,d=Math.hypot(dx,dy);
    if(b.grips.length){
      if(d>min&&a.grips.some(([x,y])=>b.grips.some(([u,v])=>Math.hypot(u-x-dx,v-y-dy)<3))){
        held={from:held?.from??a.t,to:b.t};
      }else if(d>min)held=null;
    }else{
      if(held&&d>min)phases.push([held.from,held.to,b.t]);
      held=null;
    }
  }
  return phases;
}
// Subject turnover distinguishes changing places from moving a local object.
export function findGround(g,phases=g?.shots?.length?dragPhases(g):[]){
  if(!g?.shots?.length)return [];
  const {rate,width:W,height:H,shots,items}=g,out=[],n=shots.length,size=Math.min(W,H),reach=Math.round(rate*.9);
  const inside=([,x,y,w,h,op])=>op>=.5&&x+w*.5>0&&x+w*.5<W&&y+h*.5>0&&y+h*.5<H,by=shots.map(s=>new Map(s.shot.map(r=>[r[0],r]))),seen=shots.map(s=>new Set(s.shot.filter(inside).map(r=>r[0])));
  // What is there from the first second and stays for most of the film is furniture: a tool bar, a chapter strip.
  const count=new Map();for(const s of seen)for(const id of s)count.set(id,(count.get(id)??0)+1);
  const fixed=new Set([...count].filter(([id,c])=>c>n*.6&&n>rate*12&&seen.slice(0,rate).some(s=>s.has(id))).map(([id])=>id)),live=seen.map(s=>new Set([...s].filter(id=>!fixed.has(id))));
  const far=(id,a,b)=>{let first=null,most=0;for(let i=Math.max(0,a);i<=Math.min(n-1,b);i++){const r=by[i].get(id);if(!r||r[5]<.3)continue;first??=r;most=Math.max(most,Math.hypot(r[1]-first[1],r[2]-first[2]))}return most};
  // Nearly everything of one moment is gone in the next.
  const fresh=[];for(let i=0;i<n-1;i++){const a=live[Math.max(0,i-reach)],b=live[Math.min(n-1,i+reach)];const both=[...a].filter(id=>b.has(id)).length;fresh.push(a.size>=2&&b.size>=1?1-both/Math.min(a.size,Math.max(1,b.size)):0)}
  const turns=[];
  for(const [a,b] of spans(n-1,i=>fresh[i]>=.8,1)){
    if(b-a+1<Math.max(3,reach*.5))continue;
    // A long run holds several changes one after another. Take each place where the old set drains.
    for(let from=a;from<=b;from+=reach*2){const to=Math.min(b,from+reach*2-1),mid=Math.round((from+to)/2),old=[...live[Math.max(0,from-1)]],next=[...live[Math.min(n-1,to+1)]].filter(id=>!live[Math.max(0,from-1)].has(id));
      if(old.length<2||!next.length||old.filter(id=>!live[Math.min(n-1,to+1)].has(id)).length<old.length*.8)continue;
      const lo=Math.max(0,from-reach),hi=Math.min(n-1,to+reach),moved=l=>l.filter(id=>far(id,lo,hi)>size*.3).length/l.length;
      turns.push({at:shots[mid].t,start:shots[from].t,end:shots[to].t,old,next,still:Math.max(moved(old),moved(next))<.5});
    }
  }
  // A change of subjects is not itself a drag. Measure the actual grip
  // against paper translation and check for travel after release. Ignore zooms.
  const missed=[];
  for(const t of turns.filter(t=>!t.still)){
    const lo=Math.max(0,Math.round(t.start*rate)-reach),hi=Math.min(n-1,Math.round(t.end*rate)+reach);
    const segment=shots.slice(lo,hi+1),paper=segment.map(s=>s.paper).filter(Boolean);
    if(!paper.length||paper.some(p=>Math.abs(p.z/paper[0].z-1)>.025))continue;
    const delta=(p,q)=>Math.hypot(p.x-q.x,p.y-q.y);
    let slide=false;
    for(let i=1;i<segment.length;i++){
      const a=segment[i-1],b=segment[i],p=a.paper,q=b.paper;
      if(!p||!q)continue;
      const distance=delta(p,q);
      // Only flag a whole-set translation. A local object growing in place
      // can move its top-left by a large distance without changing subjects.
      const travel=t.old.concat(t.next).filter(id=>{
        const a=by[i+lo-1].get(id),b=by[i+lo].get(id);
        return a&&b&&a[5]>.25&&b[5]>.25&&Math.abs(b[3]-a[3])<3&&Math.hypot(b[1]-a[1],b[2]-a[2])>size*.045;
      });
      if(travel.length>=2||distance>size*.08){slide=true;break}
    }
    if(slide&&!phases.some(([,at])=>at>=shots[lo].t&&at<=shots[hi].t))missed.push(t);
  }
  if(missed.length){
    const t=missed[0];
    out.push({kind:"drag",sure:false,at:t.at,start:t.start,end:t.end,size:.9,who:"整块画布",times:missed.map(t=>t.at),
      what:"有 "+missed.length+" 次换区没量到可见抓手与纸张、点阵同步移动后松手滑行，约在 "+missed.slice(0,8).map(t=>t.at.toFixed(1)).join("、")+" 秒"});
  }
  const still=turns.filter(t=>t.still);
  if(still.length){
    const say=l=>l.slice(0,2).map(id=>items[id]).join("、"),f=still[0];
    out.push({kind:"swap",sure:true,at:f.at,start:f.start,end:f.end,size:Math.min(1,.5+still.length/8),area:null,who:"整块画布",times:still.length>1?still.map(t=>t.at):undefined,
      what:`全片换了 ${turns.length} 次话题，${still.length===turns.length&&still.length>1?"全都":still.length+" 次"}是旧内容原地没了、新内容原地出来，画布没有移动，在 ${still.slice(0,8).map(t=>t.at.toFixed(1)).join("、")}${still.length>8?" 等":""} 秒。例如 ${say(f.old)} 没了，换成 ${say(f.next)}`});
  }
  // Carried to a new place that is still empty: how long until it fills to a third of what it will hold.
  const box=(r,W1=W,H1=H)=>Math.max(0,Math.min(W1,r[0]+r[2])-Math.max(0,r[0]))*Math.max(0,Math.min(H1,r[1]+r[3])-Math.max(0,r[1]));
  const area=shots.map((s,i)=>s.shot.filter(r=>r[5]>=.5&&!fixed.has(r[0])).reduce((a,r)=>a+box(r.slice(1,5)),0)+(s.fills??[]).reduce((a,r)=>a+box(r),0)),waits=[];
  for(const t of turns.filter(t=>!t.still)){
    // Start where the old things have gone from view, for only then is the place itself what one sees.
    let i=Math.max(0,Math.round(t.start*rate)-reach);const old=new Set(t.old);while(i<n&&[...live[i]].filter(id=>old.has(id)).length>t.old.length*.2)i++;
    const next=Math.min(n,i+rate*3),full=Math.max(...area.slice(i,next)),gap=spans(next-i,k=>area[i+k]<full*.34).sort((p,q)=>q[1]-q[0]-p[1]+p[0])[0];
    // A gap still open when the look ahead ends belongs to a place that stays sparse on purpose.
    if(gap&&(gap[1]-gap[0]+1)/rate>=.45&&i+gap[1]<next-1)waits.push({at:shots[i+gap[0]].t,long:(gap[1]-gap[0]+1)/rate});
  }
  if(waits.length>=2||waits.length&&waits.length===turns.length)out.push({kind:"bare",sure:true,at:waits[0].at,start:waits[0].at,end:waits[0].at+waits[0].long,size:Math.min(1,.4+waits.length/10),area:null,who:"新的一块",times:waits.length>1?waits.map(w=>w.at+w.long/2):undefined,
    what:`画布拖过去 ${turns.filter(t=>!t.still).length} 次，有 ${waits.length} 次到了那边只有标题或一片白，要等 ${Math.min(...waits.map(w=>w.long)).toFixed(1)} 到 ${Math.max(...waits.map(w=>w.long)).toFixed(1)} 秒主角才出来，在 ${waits.slice(0,8).map(w=>w.at.toFixed(1)).join("、")} 秒`});
  // Something new with no hand near it, no travel of its own and nothing beside it on the move.
  const born=[],R=Math.round(rate*.5);
  for(let i=2;i<n;i++)for(const id of live[i]){
    if(live[i-1].has(id)||born.some(b=>b.id===id)||shots[i].t<.6)continue;
    if(count.get(id)<rate*.4||turns.some(t=>shots[i].t>t.start-.3&&shots[i].t<t.end+.3)){born.push({id,ok:true});continue}
    let was=false;for(let k=Math.max(0,i-rate*3);k<i;k++)if(live[k].has(id))was=true;if(was)continue;
    const r=by[i].get(id),lo=i-R,hi=Math.min(n-1,i+3),pad=size*.09,near=([x,y],q=r)=>x>q[1]-pad&&x<q[1]+q[3]+pad&&y>q[2]-pad&&y<q[2]+q[4]+pad;
    const hand=shots.slice(Math.max(0,lo),hi+1).some(s=>s.hands.some(p=>near(p))),came=far(id,lo,Math.min(n-1,i+R))>size*.08;
    const grown=(()=>{const z=by[Math.min(n-1,i+R)].get(id),a=by[Math.max(0,i-1)].get(id)??r;return z&&Math.abs(z[3]-a[3])>Math.max(12,z[3]*.25)})();
    const beside=[...live[i]].some(o=>{if(o===id||!live[Math.max(0,i-1)].has(o))return false;const q=by[i].get(o);return near([q[1]+q[3]/2,q[2]+q[4]/2])&&far(o,lo,hi)>size*.03})
      ||shots[i].lines.some(l=>{const old=shots[Math.max(0,lo)].lines.some(m=>m.every((v,k)=>Math.abs(v-l[k])<3));return !old&&l[0]<r[1]+r[3]+pad&&l[0]+l[2]>r[1]-pad&&l[1]<r[2]+r[4]+pad&&l[1]+l[3]>r[2]-pad});
    born.push({id,t:shots[i].t,r,ok:hand||came||grown||beside});
  }
  // Text beside something that was brought in rides along with it.
  for(const b of born)if(!b.ok&&born.some(o=>o.ok&&o.r&&Math.abs(o.t-b.t)<=.45&&Math.hypot(Math.max(0,Math.abs(o.r[1]+o.r[3]/2-b.r[1]-b.r[3]/2)-(o.r[3]+b.r[3])/2),Math.max(0,Math.abs(o.r[2]+o.r[4]/2-b.r[2]-b.r[4]/2)-(o.r[4]+b.r[4])/2))<size*.12))b.ride=true;
  const loose=born.filter(b=>!b.ok&&!b.ride);
  if(loose.length>=3&&loose.length>=born.length*.15){const f=loose[0];
    out.push({kind:"sprout",sure:false,at:f.t,start:Math.max(0,f.t-.1),end:f.t+.1,size:Math.min(1,.4+loose.length/12),area:null,who:items[f.id],times:loose.map(b=>b.t),
      what:`全片 ${born.length} 样新东西里，有 ${loose.length} 样没有来由就冒了出来：手不在旁边，它自己没有移动，附近也没有东西带它。${loose.slice(0,6).map(b=>`${b.t.toFixed(1)} 秒 ${items[b.id]}`).join("，")}`})}
  return out;
}
function isInside(items,a,b){for(let p=items[a]?.parent;p>=0;p=items[p]?.parent)if(p===b)return true;return false}

// Moments when the picture visibly starts, stops or changes.
export function turns({diff,fps,count},moves,duration){
  const total=diff.map(d=>mean([...d])),marks=[];
  for(let f=2;f<count-2;f++){
    const v=total[f],before=Math.max(total[f-1],total[f-2]),after=Math.max(total[f+1],total[f+2]);
    if(v>.12&&before<v*.35&&after<v*.35)marks.push({t:f/fps,power:3+v,name:"画面切换"});
    // It has landed even if a hand or a caret still moves nearby.
    if(v>.35&&after<Math.max(.05,v*.35)&&total[f-1]>Math.max(.2,v*.35))marks.push({t:f/fps,power:1+v,name:"动作停住"});
    if(before<.04&&v>.12&&after>=v*.35)marks.push({t:f/fps,power:.6,name:"动作开始"});
  }
  for(const m of moves)if(!m.cursor&&m.end<duration-.05)marks.push({t:m.end,from:m.start+m.ninety*(m.end-m.start),power:2,name:m.who+" 停住"},{t:m.start,power:.6,name:m.who+" 开始动"});
  return marks;
}
// Sparse hits only. Speech and music would turn every syllable into a claim.
export function findSound({s,moves,map,cues,duration,wave,notes}){
  const {diff,fps}=s,out=[],hits=[],marks=turns(s,moves,duration);
  const list=(cues?.events||[]).filter(e=>Number.isFinite(e.at)&&e.role!=="ambience"&&!e.loop&&!e.weight);
  // A swelling sample is heard well before the accent it was placed by.
  const heard=at=>{
    if(!wave||map.start||map.slow!==1)return null;
    const rms=i=>{let e=0;for(let j=i*80;j<i*80+80&&j<wave.length;j++)e+=wave[j]**2;return Math.sqrt(e/80)},a=Math.round(at*200);
    let top=0;for(let i=a-10;i<a+20;i++)top=Math.max(top,rms(Math.max(0,i)));
    let i=a;while(i>0&&a-i<160&&rms(i-1)>top*.12)i--;
    return (a-i)/200>.12?i/200:null;
  };
  if(list.length)for(const e of list)hits.push({t:(e.at-map.start)*map.slow,name:e.sample||e.type||e.id||"声音",heard:heard(e.at)});
  else if(wave&&!cues?.events?.some(e=>e.weight)){
    const hop=80,env=[];for(let i=0;i+hop<=wave.length;i+=hop){let e=0;for(let j=0;j<hop;j++)e+=wave[i+j]**2;env.push(Math.sqrt(e/hop))}
    const top=most(env);
    if(top<.001)return out;
    for(let i=4;i<env.length-2;i++){
      const floor=mean(env.slice(Math.max(0,i-24),i-1));
      if(env[i]>top*.06&&env[i]>floor*4+1e-5&&!(hits.length&&i*.005-hits.at(-1).t<.12)){
        let p=i;while(p<i+8&&env[p+1]>env[p])p++;hits.push({t:p*.005,name:"一声重音"});
      }
    }
    const quiet=env.filter(e=>e<top*.03).length/env.length;
    if(hits.length/duration>1.6||quiet<.35){notes.push("声轨里有连续的音乐或说话声，没有自动判断声音对点，请原速听一遍。");return out}
  }
  for(const h of hits){
    if(!(h.t>=0&&h.t<duration))continue;
    const close=marks.filter(m=>Math.abs(m.t-h.t)<=.35);
    if(!close.length){
      if(diff.slice(Math.max(0,Math.round((h.t-.35)*fps)),Math.round((h.t+.35)*fps)).every(d=>mean([...d])<.05))
        out.push({kind:"sound",sure:false,at:h.t,start:h.t,end:h.t+.1,size:.5,area:null,who:h.name,what:"这一声响的时候画面上什么都没发生"});
      continue;
    }
    // Set down, then still swaying a little: anywhere from arrival to rest is on time.
    if(close.some(m=>Math.abs(m.t-h.t)<=.045||h.t>=(m.from??m.t)-.045&&h.t<=m.t))continue;
    const best=close.reduce((a,b)=>b.power/(.1+Math.abs(b.t-h.t))>a.power/(.1+Math.abs(a.t-h.t))?b:a),gap=h.t-best.t;
    out.push({kind:"sound",sure:false,at:Math.min(h.t,best.t),start:Math.min(h.t,best.t),end:Math.max(h.t,best.t),size:Math.min(1,.4+Math.abs(gap)*2),area:null,who:h.name,
      what:`声音在 ${h.t.toFixed(3)} 秒，最近的${best.name}在 ${best.t.toFixed(3)} 秒，${gap>0?"晚":"早"}了 ${Math.round(Math.abs(gap)*1000)} 毫秒（${Math.round(Math.abs(gap)*fps)} 帧）`+(h.heard!=null?`。这个音是慢慢鼓起来的，从 ${h.heard.toFixed(2)} 秒就听得见，换一个起音干脆的会更准`:"")});
  }
  return out;
}

// One moment, one entry. A named element beats an anonymous patch.
export function merge(found,measured=found.some(f=>f.id!=null||f.share!=null&&!f.pixel)){
  const list=found.filter(f=>!(measured&&f.kind==="jump"&&f.pixel&&f.share<.12&&!found.some(g=>!g.pixel&&Math.abs(g.at-f.at)<.05)));
  list.sort((a,b)=>(a.pixel?1:0)-(b.pixel?1:0)||score(b)-score(a));
  const out=[];
  const one=new Set(["jump","back","cut"]);
  for(const f of list){
    const host=out.find(g=>one.has(g.kind)&&one.has(f.kind)?Math.abs(g.at-f.at)<.05
      :g.kind===f.kind?f.start<=g.end+.12&&f.end>=g.start-.12
      :["rush","crawl"].includes(g.kind)&&["rush","crawl"].includes(f.kind)&&f.start<g.end&&f.end>g.start);
    if(!host){out.push(f);continue}
    host.sure||=f.sure;host.size=Math.max(host.size,f.size);
    const line=`${KINDS[f.kind].name}，${f.who}，${f.what}`;
    if(!f.pixel&&f.who!==host.who&&(host.also||=[]).length<2)host.also.push(line);
    else if(f.pixel&&f.kind==="jump"&&f.who==="底色"){(host.also||=[]).push(line);if(host.kind==="cut")Object.assign(host,{kind:"jump",sure:true})}
    if(f.kind==="ghost"){host.start=Math.min(host.start,f.start);host.end=Math.max(host.end,f.end)}
  }
  // Many cuts are one editing habit, not many faults.
  const cuts=out.filter(f=>f.kind==="cut").sort((a,b)=>a.at-b.at);
  if(cuts.length>2){
    for(const c of cuts.slice(1))out.splice(out.indexOf(c),1);
    cuts[0].what=`全片有 ${cuts.length} 处整屏在 1 帧里换掉，前后没有承接，在 ${cuts.map(c=>c.at.toFixed(2)).join("、")} 秒`;
    cuts[0].times=cuts.map(c=>c.at);delete cuts[0].also;
  }
  // Without a page to name things, the same kind of join over and over is one habit too.
  const ghosts=measured?[]:out.filter(f=>f.kind==="ghost").sort((a,b)=>a.at-b.at);
  if(ghosts.length>2){
    const first=ghosts.reduce((a,b)=>b.end-b.start>a.end-a.start?b:a);
    for(const g of ghosts)if(g!==first)out.splice(out.indexOf(g),1);
    const apart=ghosts.filter((g,i)=>!i||g.at-ghosts[i-1].at>.6);
    first.what=`同一种换法用了 ${apart.length} 次，在 ${apart.map(g=>g.at.toFixed(1)).join("、")} 秒，新旧两幅画面混在一起，两边的字同时看得见。图里是最明显的一次`;first.sure=ghosts.some(g=>g.sure);
  }
  return out.sort((a,b)=>score(b)-score(a));
}
const score=f=>KINDS[f.kind].weight*(.5+f.size/2)*(f.sure?1:.75);

// How much happens, a tenth of a second at a time, in sixteen by nine patches. Large things count, fidgets do not.
export function paceOf(s){
  const step=s.fps/10,n=Math.floor((s.count-1)/step),K=s.cols*s.rows,out=[];
  for(let i=0;i<n;i++){const a=s.tone[Math.round(i*step)],b=s.tone[Math.min(s.count-1,Math.round((i+1)*step))];let d=0;for(let k=0;k<K*3;k++)d+=Math.abs(a[k]-b[k]);out.push(d/K/3)}
  return out;
}
// Thresholds come from some twenty real films: the ones people found dull sit well under, the finished samples above.
// lens is what a canvas knows about its own camera. Unknown stays unsaid.
export function findPace(s,info,{talk=false,lens=null,line}={}){
  const m=paceOf(s),T=info.duration,out=[],at=v=>+v.toFixed(1),add=(kind,who,what,start,end,more)=>out.push({kind,who,what,start,end,at:(start+end)/2,sure:true,size:1,...more});
  if(T<5||m.length<40)return out;
  const head=mean(m.slice(0,20)),first=m.findIndex((_,i)=>mean(m.slice(i,i+4))>1.2)/10,dull=head<(talk?.12:.45);
  if(dull)add("open","开头",`前 2 秒几乎没动静，${first<0?"整条片子都没有一次大的变化":first>.25?`第一次大的变化要等到 ${at(first)} 秒`:"只有一小块在动"}`,0,2,{at:.5});
  const secs=Array.from({length:Math.floor(m.length/10)},(_,i)=>mean(m.slice(i*10,i*10+10))),still=m.filter(v=>v<.35).length/m.length,top=most(secs),peak=secs.indexOf(top);
  const same=!talk&&T>=(lens?.pan===undefined?7:5)&&lens?.views?.length&&most(lens.views)/Math.min(...lens.views)<1.25&&!(lens.pan>.35),far="镜头远近一直没变过",small=!talk&&T>=7&&top<2.5;
  if(small)add("small","整条片子",`动静最大的是第 ${peak} 秒，也只动了一小块。全片有 ${Math.round(still*100)}% 的时间几乎没变`+(same?"。"+far:""),peak,peak+1,same&&line?{line}:{});
  else if(same)add("far","镜头",far+"，东西从头到尾差不多大",0,T,{sure:top<8,...(line?{line}:{})});
  // One pause is a pause. Said only when most of the film is as quiet, and later for someone speaking.
  const calm=still<.5?[]:spans(m.length,i=>m[i]<.35,1).map(([a,b])=>[a/10,Math.min(T,(b+1)/10),b>=m.length-2]).filter(([a,b])=>!(a<2&&dull)&&b-a>=(talk?7:2.9)).sort((p,q)=>q[1]-q[0]-p[1]+p[0]);
  if(calm.length){const [a,b,end]=calm[0];add("flat","整个画面",`从 ${at(a)} 秒起，${at(b-a)} 秒几乎没有变化${end?"，一直到片尾":""}${calm.length>1?"。还有 "+calm.slice(1,4).map(c=>`${at(c[0])} 到 ${at(c[1])} 秒`).join("、"):""}`,a,b,{sure:b-a>3.5&&top<8,calm,...(end?{fix:"看清结果就收，片尾停一两秒够了，把 window.DURATION 改短。不用再添东西去填"}:{})})}
  // Closing in on something tall and thin leaves both sides bare.
  for(const shot of lens?.shots??[]){
    const q={...shot,at:Math.max(0,shot.at)},f=Math.min(s.count-1,Math.round((q.at+.1)*s.fps)),ink=s.ink[f];if(q.at+.1>T||!ink)continue;
    let n=0,bare=0;for(let k=0;k<ink.length;k++){const p=q.w<q.h?(k%s.cols+.5)/s.cols:((k/s.cols|0)+.5)/s.rows;if(Math.abs(p-.5)>Math.min(q.w,q.h)/2+.03){n++;bare+=ink[k]<1}}
    if(n&&bare/n>.7)add("narrow",q.who,`${at(q.at)} 秒凑近看它，它只占画面${q.w<q.h?"宽":"高"}的 ${Math.round(Math.min(q.w,q.h)*100)}%，两边空着`,q.at,Math.min(T,q.at+.4));
  }
  return out;
}

// Is the main thing lit, and is a coloured lamp burning a hole in the picture? Read from the tile averages, four times a second.
// Thresholds sit between the films people called too dark or glaring and some thirty they did not.
// solid: true for a lit scene, false for a flat page, null when only the film is known.
export function findLight(s,T,{solid=null}={}){
  const step=Math.max(1,Math.round(s.fps/4)),K=s.cols*s.rows,rows=[],out=[],at=v=>+v.toFixed(1),longest=l=>l.sort((a,b)=>b[1]-b[0]-a[1]+a[0])[0];
  for(let f=0;f<s.count;f+=step){const a=s.tone[f],lum=[];let core=[0,0],spill=[0,0];
    for(let k=0;k<K;k++){const r=a[k*3],g=a[k*3+1],b=a[k*3+2],top=Math.max(r,g,b),pure=(top-Math.min(r,g,b))/Math.max(1,top);lum.push(.2126*r+.7152*g+.0722*b);
      // Blue is left out: skies and night are blue. Green and magenta seldom light a room.
      [g>r*1.25&&g>b*1.12,solid&&Math.min(r,b)>g*1.3].forEach((hue,i)=>{if(hue&&pure>.24){if(top>190)core[i]++;if(top>50)spill[i]++}})}
    lum.sort((x,y)=>x-y);const mid=lum[K>>1],bad=[0,1].find(i=>core[i]>=K*.025&&spill[i]>=K*.09&&spill[i]<=K*.7&&mid<125);
    rows.push({t:f/s.fps,top:mean(lum.slice(Math.floor(K*.8))),mid,glare:bad===undefined?0:spill[bad]/K})}
  const say=(kind,who,[i,j],what,sure)=>{const start=rows[i].t,end=Math.min(T,rows[j].t+step/s.fps);out.push({kind,who,what:`${at(start)} 到 ${at(end)} 秒，${what(rows.slice(i,j+1))}`,start,end,at:(start+end)/2,sure,size:1})};
  const dim=spans(rows.length,i=>rows[i].top<88&&rows[i].mid<46,1),total=dim.reduce((n,[x,y])=>n+rows[y].t-rows[x].t+step/s.fps,0),d=longest([...dim]);
  if(d&&rows[d[1]].t-rows[d[0]].t>=1)say("dim","主角和它周围",d,q=>`最亮的那两成画面平均只有 ${Math.round(mean(q.map(r=>r.top))/2.55)}% 亮${total>2&&dim.length>1?`，全片这样暗的一共 ${at(total)} 秒`:""}`,solid===true&&total>T*.25);
  const g=solid===false?null:longest(spans(rows.length,i=>rows[i].glare>0,1));
  if(g&&rows[g[1]].t-rows[g[0]].t>=.4)say("glare","彩色光",g,q=>`一片又纯又亮的颜色照满了画面的 ${Math.round(most(q.map(r=>r.glare))*100)}%`,solid===true);
  return out;
}
