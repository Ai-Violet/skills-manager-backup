// The measured pass never traverses the document or instruments page APIs.
// All times below are per-frame wall time. Concurrent workers overlap.
const round=n=>Math.round(n*100)/100;
const mean=a=>a.reduce((sum,v)=>sum+v,0)/a.length;
const advice={
  script:"页面绘制或时间线最慢。先查反复创建节点、读写布局和画布重画。",
  media:"媒体就绪检查最慢。查图片解码、视频跳转和素材尺寸，保留就绪检查。",
  refresh:"等待浏览器刷新最久。这也可能包含布局和绘制，先看慢段采样。",
  capture:"截图取回最慢，含合成、截图编码和传输。先查覆盖范围大的滤镜、重绘和图层。",
  unpack:"解包截图最慢。查单帧字节数和主进程负载。",
  transport:"页面调用往返开销最大。先排查本机负载和并发竞争。",
  pipe:"向编码器送帧最慢。先查编码负载、并发和磁盘写入。"
};
function stats(values){
  const a=values.slice().sort((a,b)=>a-b);
  return {mean:round(mean(a)),p95:round(a[Math.ceil(a.length*.95)-1]),max:round(a.at(-1))};
}
function dominant(frames){
  const keys=Object.keys(advice);
  const averages=keys.map(k=>mean(frames.map(f=>f[k])));
  const stage=keys[averages.indexOf(Math.max(...averages))];
  const tip=stage==="capture"&&frames.some(f=>f.canvasFrame)
    ?"取回画面最慢，含等显卡绘制、读取画布和传输。每路直读首帧还要和截图核对。":advice[stage];
  return {stage,tip,meanMsByStage:Object.fromEntries(keys.map((k,i)=>[k,round(averages[i])]))};
}
export function buildProfile(frames,{fps,slow,endT,startupMs,flushMs,muxMs,renderMs}){
  const stagesMs=Object.fromEntries([...Object.keys(advice),"total"].map(k=>[k,stats(frames.map(f=>f[k]))]));
  const size=Math.max(1,Math.round(fps/2)),segments=[];
  // Frame indices follow output order even for slow motion and rational rates.
  // Timestamps are source times, so the editor can find the original action.
  for(let i=0;i<frames.length;i+=size){
    const part=frames.slice(i,i+size),last=part.at(-1);
    const peak=part.reduce((a,b)=>a.total>=b.total?a:b);
    segments.push({
      start:part[0].t,end:Math.min(endT,last.t+1/(fps*slow)),frames:part.length,
      firstIndex:i,peakIndex:peak.index,peakTime:peak.t,peakGlobalFrame:peak.globalFrame,
      peakMs:round(peak.total),meanMs:round(mean(part.map(f=>f.total))),
      ...dominant(part),peakStage:dominant([peak]).stage
    });
  }
  const ranked=segments.sort((a,b)=>b.meanMs-a.meanMs);
  const worst=segments.reduce((a,b)=>a.peakMs>=b.peakMs?a:b);
  const slowSegments=ranked.slice(0,3);
  if(!slowSegments.includes(worst))slowSegments[2]=worst;
  const adjacentPng="samePng" in frames[0]?{
    compared:frames.filter(f=>f.samePng!=null).length,
    identical:frames.filter(f=>f.samePng===true).length,
    comparisonMs:round(frames.reduce((sum,f)=>sum+f.compareMs,0))
  }:null;
  return {
    ...dominant(frames),stagesMs,slowSegments,
    adjacentPng,
    reusedCanvasFrames:frames.filter(f=>f.reuseCanvas).length,
    canvasFrames:frames.filter(f=>f.canvasFrame).length,
    oneRefreshFrames:frames.filter(f=>f.refreshes===1).length,
    startupMs:round(startupMs),encoderFlushMs:flushMs.map(round),muxMs:round(muxMs),renderMs:round(renderMs),
    note:"按每帧平均墙钟时间排序。并行各路可重叠，编码器工作时长不能从送帧阻塞反推。慢段按素材时间标注，结束点不含在内。"
  };
}

export function profileText(report){
  const lines=["逐帧诊断　"+report.tip+" 本次有 "+report.oneRefreshFrames+" 帧只等一次刷新。"];
  if(report.canvasFrames)lines.push("直接读取立体画布 "+report.canvasFrames+" 帧，直读首帧已与浏览器截图逐像素核对。");
  const pairs=report.adjacentPng;
  if(pairs?.compared)lines.push("同一分片内对比了 "+pairs.compared+" 对相邻 PNG，其中 "+pairs.identical+" 对字节完全相同。每一帧都已实际取回。");
  for(const seg of report.slowSegments){
    lines.push(seg.start.toFixed(3)+"–"+seg.end.toFixed(3)+" 秒，平均 "+seg.meanMs+" ms，最慢在 "+seg.peakTime.toFixed(3)+" 秒（"+seg.peakMs+" ms）。"+seg.tip);
    const s=seg.meanMsByStage;
    lines.push("  每帧平均用时（ms）　脚本 "+s.script+"，媒体 "+s.media+"，刷新 "+s.refresh+"，截图 "+s.capture+"，解包 "+s.unpack+"，送帧 "+s.pipe+"，调用往返 "+s.transport+"。");
    for(const f of seg.sample?.findings??[])lines.push("  "+f.selector+"　"+f.evidence+"。"+f.fix);
    if(seg.sample?.note)lines.push("  "+seg.sample.note);
  }
  lines.push("浏览器准备 "+report.startupMs+" ms，各路编码收尾 "+report.encoderFlushMs.join(" / ")+" ms，合并 "+report.muxMs+" ms。");
  if(report.sampleError)lines.push(report.sampleError);
  return lines.join("\n");
}
