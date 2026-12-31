import { readFileSync } from "node:fs";
import localAssets from "./local-assets.cjs";

const scopes = new Map(Object.entries({
  allowLongStill: "长静置时长与次数",
  allowStaticFraming: "固定构图时长与锁定",
  allowAbruptSnap: "局部突现与界面跳变",
  allowZoomOscillation: "重复推拉",
  "--allow-static-camera": "固定机位锁定",
  "--allow-static-framing": "固定构图锁定",
  "--allow-abrupt-end": "片尾硬截",
  "--allow-grab-on-element": "元素上起抓",
  "--allow-cursor-teleport": "指针跳变",
  "--allow-style-drift": "禁用转场",
  "--allow-grab-over-text": "文字上起抓",
  "--allow-dense-micro-text": "密集小字",
  "--allow-quiet-foley": "拟音峰值",
  "--allow-meta-terms": "元信息外露",
  "--allow-text-collision": "文字碰撞",
  "--allow-text-aspect-distortion": "文字变形",
  "--allow-inner-text-clip": "容器内文字裁切",
  "--allow-blank-frame": "转场空帧",
  "--allow-viewport-clip": "视口文字裁切",
  "--allow-slide-push": "频繁横推",
  "--allow-hold-jump": "静止后突跳",
  "--allow-hard-cut": "裸硬切",
  "--allow-custom-dim": "自定义偶数画幅"
}));
const clean = value => String(value).replace(/\s+/g," ").replaceAll("&","&amp;").replaceAll("<","&lt;").replace(/([\\*_[\]\x60|])/g,"\\$1");
const alias = "excessive-zoom-oscillation";

export function exemptionRows(dir, flags, report) {
  const ignored=new Set(["--allow-cursor-teleport","--allow-text-collision","--allow-inner-text-clip","--allow-blank-frame","--allow-viewport-clip"]);
  const rows = flags.map(flag => "CLI · "+flag+" · "+scopes.get(flag)+" · "+
    (ignored.has(flag)?"兼容参数未生效，硬错误仍阻断":"显式指定，CLI 未提供理由字段"));
  function read(name) {
    try {
      const file = localAssets.local(dir,name,"output");
      const data = JSON.parse(readFileSync(file,"utf8"));
      if (name==="project.json" && data.canvasOnlyMedia===true) {
        const reason = data.canvasOnlyMediaReason;
        rows.push(name+" · canvasOnlyMedia · 纯媒体画布语义覆盖 · "+
          (typeof reason==="string" && reason.trim() ? clean(reason) : "缺少理由，未生效"));
      }
      const config = data.auditExemptions;
      if (config === undefined) return {};
      if (config && typeof config==="object" && !Array.isArray(config)) return config;
      rows.push(name+" · auditExemptions 格式错误，未核验");
    } catch (e) {
      if (e.code!=="ENOENT") rows.push(name+" · auditExemptions 无法读取，未核验");
    }
    return {};
  }
  const cues = read("cues.json"), project = read("project.json");
  const merged = {...cues, ...project};
  const seen = new Set();
  for (const [source, entries] of [["cues.json",cues],["project.json",project]]) {
    for (const [raw, value] of Object.entries(entries)) {
      const key = raw===alias ? "allowZoomOscillation" : raw;
      const reason = typeof value==="string" ? value : value===true
        ? merged[key+"Reason"] ?? merged.reason : value?.reason;
      const shadow = source==="cues.json" && Object.hasOwn(project,raw);
      const status = shadow ? "被 project.json 覆盖" :
        raw===alias && merged[key]!=null ? "被 allowZoomOscillation 覆盖" :
        !scopes.has(key) || key.startsWith("--") ? "附加字段，未单独豁免" :
        value===false || value?.enabled===false ? "已停用" :
        typeof reason!=="string" || !reason.trim() ? "缺少理由，未生效" :
        report.auditExemptions?.[key]===reason.trim() ? "审计已采纳" : "未确认采纳";
      if (status==="审计已采纳") seen.add(key);
      rows.push(source+" · auditExemptions."+clean(raw)+" · "+(scopes.has(key)?"全项目 "+scopes.get(key):"无独立检查项")+
        " · "+status+" · "+clean(reason || JSON.stringify(value)));
    }
  }
  // Keep the evidence if input declarations changed during the render.
  for (const [key, reason] of Object.entries(report.auditExemptions??{})) {
    if (!seen.has(key)) rows.push("审计报告 · "+clean(key)+" · "+(scopes.get(key)??"范围待核对")+" · "+clean(reason));
  }
  return rows;
}

export function coverageLine(report, {draft, style}) {
  const parts = [draft ? "草检 · 长静置与局部突变未测，停后跳变仅提示" : "正式导出"];
  if (!report.video) parts.push("成片审计未完成");
  const a = report.styleAdherence;
  if (!a) parts.push(style ? "风格未核验" : "未指定风格");
  else {
    const unknown = a.checks.filter(x=>x.status==="unknown");
    const fields = status => [...new Set(a.checks.filter(x=>status.includes(x.status)).map(x=>clean(x.field)))].join("、") || "无";
    parts.push("风格匹配 "+a.matched+"/"+a.comparable+" 可比（实测 "+a.measuredComparable+"，声明 "+a.declaredComparable+"）",
      "已比 "+fields(["matched","deviated"]), "未测 unknown "+unknown.length+" · "+fields(["unknown"]),
      "不适用 "+a.checks.filter(x=>x.status==="N/A").length+" · 详见 drift-report.json");
  }
  return "- 核验范围 · "+parts.join(" · ");
}
