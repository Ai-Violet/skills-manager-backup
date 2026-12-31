// Keep legacy diagnostics for readers of warnings/issues. Only this table
// determines severity. An omitted measurement is never a successful one.
const groups = {
  // Only what is plainly broken stops a delivery. Anything a machine cannot be sure of is a hint.
  integrity: "script-error missing-renderAt cursor-click-miss blank-transition-frame empty-output frame-count timestamp-mismatch decode-failed incomplete-audit stale-dom-report invalid-contract",
  readability: "nested-h-clip viewport-text-clip text-offscreen text-clipped text-overlap text-occluded text-collision inner-text-clip",
  technical: "silent-voice-source silent-voice-output voice-shift missing-audio unexpected-audio truePeak-too-hot audio-duration audio-offset",
  eligibility: "invalid-dimensions invalid-fps missing-input"
};
const categories=new Map(Object.entries(groups).flatMap(([k,s])=>s.split(" ").map(c=>[c,k])));
const reasons={
  "seam-snap-advisory":"剪点附近出现局部突变",
  "effective-still":"主体区域保持静止",
  "flat-slideshow-window":"窗口内画面变化较少",
  "flat-slideshow-window-advisory":"讲解期间画面变化较少",
  "static-framing-lock":"主画面长时间保持同一构图",
  "static-framing-excess":"固定机位时长较长",
  "static-framing-run":"镜头持续停在同一位置",
  "long-still-hold":"多帧保持静止，适合核对讲解节奏",
  "severe-hold-jump":"长停留后局部元素大幅跳变",
  "abrupt-ui-snap":"界面在相邻帧突然换态",
  "abrupt-element-pop":"局部元素在一帧内出现或消失",
  "excessive-zoom-oscillation":"局部缩放短时间内反复换向",
  "naked-hard-cut":"切点前后缺少连续运动",
  "excessive-naked-hard-cuts":"画面直接切换占比较高",
  "style-motion-missing":"所选风格自带动作，工程没有载入。运行 oil.mjs style use 后在页面里引用 oil-style.js",
  "style-motion-stale":"工程里的风格动作不是当前版本，重跑 oil.mjs style use",
  "style-drift":"实测结果与所选风格建议存在偏离",
  "style-forbidden-transition":"用了风格包建议避免的转场",
  "high-bitrate-grain-advisory":"输出码率较高",
  "missing-audio":"按交付计划应包含声轨",
  "color-range":"缺少或不符合约定的 TV 色彩范围"
};
const suggestions={
  "missing-input":"检查输入文件和本地路径。",
  "script":"修复脚本异常或补齐缺失资源。",
  "cursor-click":"检查点击时刻的目标矩形和光标热点。",
  "cursor-teleport":"为异点移动预留连续飞行时间。",
  "dropout":"握持期间让抓手始终跟随同一世界坐标。",
  "decode":"用完整片源重新编码并复查尾帧。",
  "timestamp":"按计划帧率修复 PTS 和分片时间基。",
  "frame-count":"逐段核对计划帧数和实际转码帧数。",
  "missing-audio":"补齐混音或明确交付静音版本。",
  "color":"按 BT.709 和 TV 范围重新编码。",
  "static-framing":"确认构图有助阅读即可保留。",
  "still":"确认停留时间和讲解相符。",
  "freeze":"看一眼是不是真的卡住了。停下来给人读图就不用改。",
  "jump":"检查局部位移，必要时补过渡帧。",
  "snap":"复看变化前后各两帧。",
  "pop":"需要连续出现时补入场过渡。",
  "zoom":"减少无意的来回缩放。",
  "style":"对照风格包复看偏离处。",
  "cut":"确认切点与语义落点一致。",
  "speed":"为光标多留移动时间。",
  "bitrate":"检查颗粒层或调整 CRF。",
  "audio":"检查音轨头尾和混音。",
  "blank":"恢复主体或登记有意留白的帧区间。",
  "orphan":"检查该帧的来源和拼接顺序。",
  "truePeak":"降低混音峰值后复测最终 AAC。",
  "clip":"将目标移入可见区并检查父级裁切。"
};
export function classify({issues=[],warnings=[],advisories=[],incomplete=[],fps=60,evidence={}}={}){
  const blocking=[],advisory=[],seen=new Set();
  for(const item of [...issues,...warnings,...advisories]){
    const row=typeof item==="string"?{code:item.split(/[:@]/)[0],detail:item}:item;
    // What a check has itself settled as a note stays one. The page check watches text over time and
    // knows words riding past the edge with the canvas from words that stop there.
    const code=row.code??row.rule??"unspecified",category=row.severity==="note"?undefined:categories.get(code);
    // Raw warning strings are retained for compatibility. A structured
    // issue already carries a better frame and location for the same finding.
    if(typeof item==="string"&&issues.some(i=>typeof i==="object"&&(i.code??i.rule)===code))continue;
    const point=row.t!=null||row.frame!=null?row:evidence[code]??row;
    const encodedFrame=typeof item==="string"?item.match(/\bframe (\d+)\b/)?.[1]:undefined;
    const sample=point.frame??Number(encodedFrame??Math.round((point.t??point.sec??point.startSec??0)*fps));
    const frame=Number.isFinite(sample)?Math.max(0,Math.round(sample)):0;
    const location=point.selector??point.file??(point.x!=null?[point.x,point.y].join(","):/audio|foley|lufs|mono|truePeak/.test(code)?"音轨":"全画幅");
    const key=JSON.stringify([code,frame,location]);
    if(seen.has(key))continue;
    seen.add(key);
    const fix=row.fix??row.hint??Object.entries(suggestions).find(([s])=>code.includes(s))?.[1]??"复看标记位置并核对创作意图。";
    const reason=reasons[code]??row.detail??row.hint??code;
    (category?blocking:advisory).push({...row,code,frame,location,reason,fix,
      severity:category?"error":"advisory",...(category?{category}:{export:"无需改动即可导出"})});
  }
  return {ok:!blocking.length&&!incomplete.length,blocking,advisory,incomplete};
}
export function finishDom(report){
  const status=classify(report);
  return {...report,...status,issues:report.issues.map(r=>({...r,severity:categories.has(r.code)?"error":"advisory"}))};
}
