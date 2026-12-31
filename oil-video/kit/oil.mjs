#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import external from "./_internal/run.cjs";
import { isAbsolute, join, resolve, sep } from "node:path";
import { homedir } from "node:os";
import { parseArgs } from "node:util";
import { absolute, inspect } from "./_internal/local-path.mjs";
import { classify } from "./_internal/policy.mjs";
import { mergedStyle, resolveStyle } from "./_internal/style-paths.mjs";
import { ask, tell } from "./_internal/update-check.mjs";
import { extra, extraCommand } from "./_internal/extras.mjs";
import { existsSync, mkdirSync, readFileSync, renameSync, rmdirSync } from "node:fs";

process.env.OIL_KIT_ROOT=import.meta.dirname;
// A newer Pro is looked for on the side, and mentioned after a film was checked or delivered.
ask();
if(/^(look|deliver)$/.test(process.argv[2]))process.on("exit",code=>{if(!code)tell()});
const routes=new Map(["style-spec","audio-kit","preview","assets","dom-render","dom-check","audit","build-explorer","build-review","capture-asset","media-prep","analyze-ref","style-pack","cmp","stock","cutout","timing-from-srt","look"].map(name=>[name,name]));
routes.set("export","deliver");routes.set("style","style-spec");routes.set("audio","audio-kit");routes.set("render","dom-render");routes.set("try","look");
routes.set("chapters","chapters");routes.set("sticker","sticker");routes.set("board","build-board");routes.set("new","new-project");
// Sound follows the page itself and needs no style.
if(process.argv[2]==="cues")process.argv.splice(2,1,"style","cues");
const own=routes.has(process.argv[2])?null:extraCommand(process.argv[2]),sub=own??routes.get(process.argv[2]);
// Every command accepts --style as a name or a path. Resolve it once, here.
// A style that has become part of the others: say so. Asking about it ends there, making a film goes on without it.
{
  const a=process.argv;let told=false;
  for(let i=a.length-1;i>2;i--){
    if(a[i]===undefined)continue;const both=a[i].startsWith("--style="),name=both?a[i].slice(8):a[i-1]==="--style"||a[2]==="style"&&a[3]==="validate"&&i===4?a[i]:null,say=name&&mergedStyle(name);if(!say)continue;
    if(!told)console.error(say+"。");told=say;a.splice(both?i:a[i-1]==="--style"?i-1:i,both||a[i-1]!=="--style"?1:2);
  }
  if(told&&a[2]==="style"&&!a.some(x=>x==="--style"||x.startsWith("--style="))){console.log(JSON.stringify({ok:true,merged:true,message:told}));process.exit(0)}
}
try{
  process.argv.forEach((a,i)=>{
    if(i<3)return;
    if(a.startsWith("--style=")&&a.length>8)process.argv[i]="--style="+resolveStyle(a.slice(8));
    else if(process.argv[i-1]==="--style"&&a&&!a.startsWith("-"))process.argv[i]=resolveStyle(a);
  });
}catch(e){console.log(JSON.stringify({ok:false,stage:"style",error:e.message}));process.exit(1)}
// Commands are run from the installed skill, so a relative project or output would be written into it.
{
  const a=process.argv,home=resolve(import.meta.dirname,".."),inside=p=>p&&!isAbsolute(p)&&!p.startsWith("-")&&(resolve(p)+sep).startsWith(home+sep),two=/^(style (use|cues)|assets (add|verify|credits)|stock (fetch|batch)|preview (stills|script|animatic|trajectory|handoff))$/;
  const at=two.test(a[2]+" "+a[3])?4:/^(deliver|draft|export|render|try|cues|board|look|new)$/.test(a[2])?3:-1;
  const bad=[a[at],...a.map((v,i)=>/^--(out|proj|sfx-stem)$/.test(a[i-1])?v:/^--(out|proj)=/.test(v)?v.slice(v.indexOf("=")+1):null)].find(inside);
  if(bad){console.log(JSON.stringify({ok:false,stage:"arguments",error:`${bad} 会落在 Skill 目录里（${resolve(bad)}）。在这里运行时，工程和输出都写完整路径，例如 ${resolve(homedir(),"我的片子")}`}));process.exit(1)}
}
if(sub==="style-pack"&&["-h","--help"].includes(process.argv[3])){
  console.log("node kit/oil.mjs style init | validate | validate-all | learn-video (see style --help)");process.exit(0);
}
if(sub){
  const child=spawnSync(process.execPath,[own??join(import.meta.dirname,"_internal",sub+".mjs"),...process.argv.slice(3)],{stdio:"inherit"});
  if(child.error)console.error(child.error.message);
  process.exit(child.status??1);
}
const usage = [
  "建工程    node kit/oil.mjs new <PROJ> [--style 风格] [--place wall|desk|dark]",
  "          分镜定了就跑。镜头、动作、声音都接好，打开就能改",
  "看粗片    node kit/oil.mjs look <PROJ> [--range 2..5]",
  "          渲出半尺寸、原帧率的粗片，列出可疑时刻。写 --range 只看那几秒，改完原样再跑",
  "排声音    node kit/oil.mjs cues <PROJ>",
  "          按节奏谱或画面里的点击、拖放等动作写好 cues.json，保留手写清单",
  "出成片    node kit/oil.mjs deliver <PROJ> [--ratio 16:9] [--vo <WAV> | --premix <audio>] [--workers 1..8] [--fresh]",
  "          成片、审片页和署名。再出一次时，上一版自动收进 versions/，没变的片段接着用，--fresh 整条重画",
  "",
  "画幅 16:9 / 9:16 / 3:4 / 4:3 / 4:5 / 1:1，默认 16:9。原声路径相对当前工作目录。",
  "风格、素材、声音和逐项检查等其余命令见 references/troubleshooting.md。"
].join("\n");
const options = [
  "  --ratio 16:9        画幅，也可写 9:16 / 3:4 / 4:3 / 4:5 / 1:1，默认 16:9",
  "  --vo <WAV>          原声，和音效混在一起",
  "  --premix <audio>    自己混好的整条声音，不和 --vo 一起用",
  "  --style <名字或目录>  风格，默认看工程用的是哪个",
  "  --jobs 1..8         同时开几个浏览器，电脑卡就写 1，兼容 --workers",
  "  --fresh             整条重画，不沿用没变的片段"
];
const details = {
  deliver:["node kit/oil.mjs deliver <PROJ>    出全尺寸成片、审片页和署名，上一版收进 versions/",...options].join("\n"),
  draft:["node kit/oil.mjs draft <PROJ>      按出片的标准先查一遍，顺手留一条半尺寸的 out/draft.mp4。平时看粗片用 node kit/oil.mjs look <PROJ>",...options].join("\n")
};
const hints = {
  arguments:"核对命令、项目目录及画幅，运行 node kit/oil.mjs --help。",
  assets:"核对 assets.manifest.json 的本地文件、摘要和授权状态，修正后重新核验。",
  version:"上一版没能收进 versions/，核对目录权限。",
  style:"核对 --style 目录及其中的 style.tokens.json，检查风格包校验结果。",
  lint:"根据静态检查提示修改 index.html 或脚本。",
  smoke:"检查入口脚本、window.DURATION 与 renderAt(t)，确认 Chrome 可用。",
  "dom-check":"按时间码核对文字、裁切和操作位置，查看 out/dom-audit.json。",
  audio:"核对 cues.json 的时刻、音源和 --vo 文件，确认 ffmpeg 可读。",
  "audio-mux":"核对混音时长、输出帧数与 ffmpeg 的封装日志。",
  "vo-mux":"核对原声长度、采样率及视频帧数。",
  audit:"按 out/qa-summary.md 和 out/audit.json 的问题码逐镜复查。",
  "draft-audit":"核对 out/draft-audit.json 的警告与时间码，修正后重跑草检。",
  credits:"保留导出文件，核对素材清单与 out/audio-used.json，修复后用 node kit/oil.mjs assets credits 补署名。"
};
let stage = "arguments", command, root, completed = false, undo;
const args = process.argv.slice(2);
const retry = ["node","kit/oil.mjs",...args];

function run(script, argv) {
  const r = external.spawnSync(process.execPath,[join(import.meta.dirname,"_internal",script),...argv],
    {encoding:"utf8",maxBuffer:32*1024*1024,timeout:48*external.HOUR});
  if (r.error) throw r.error;
  let data;
  try { data = JSON.parse(r.stdout.trim() || r.stderr.trim()); }
  catch { throw Error((r.stderr || r.stdout || r.signal || "无 JSON 回执").slice(0,1500)); }
  if (r.status!==0 || !data.ok) {
    stage = data.stage || stage;
    const issue = data.issue;
    const problem = issue ? [issue.code??issue.rule,issue.file,issue.selector,issue.detail,
      Number.isFinite(issue.t)?issue.t+"s":null,issue.fix].filter(Boolean).join(" · ") : data.error;
    const issues = [problem,...(data.errors??[]),...(data.warnings??[]),...(data.unverified??[])]
      .filter(Boolean).map(x=>typeof x==="string"?x:JSON.stringify(x));
    throw Object.assign(Error(issues.join(" · ") || "子命令失败"),{detail:data});
  }
  return data;
}

async function main() {
  const {values, positionals} = parseArgs({args,allowPositionals:true,options:{
    help:{type:"boolean",short:"h"},fresh:{type:"boolean"},...Object.fromEntries(["ratio","vo","premix","style","workers","jobs"]
      .map(name=>[name,{type:"string",multiple:true}]))
  }});
  if (values.help || !positionals.length) return console.log(details[positionals[0]]??usage);
  const [action,dir] = positionals;
  command = action;
  if (command==="check") throw Error("没有这一步了。脚本和分镜用 node kit/oil.mjs board <PROJ>，粗片用 node kit/oil.mjs look <PROJ>");
  if (!["draft","deliver"].includes(command) || !dir || positionals.length!==2) throw Error(usage);
  for (const [name,v] of Object.entries(values)) if (name!=="fresh"&&(v.length!==1 || !v[0].trim())) throw Error("参数无效或重复 --"+name);
  const ratio = values.ratio?.[0]??"16:9";
  if (!["16:9","9:16","3:4","4:3","4:5","1:1"].includes(ratio)) throw Error("不支持的 --ratio "+ratio);
  root = absolute(dir);
  if (!inspect(root)?.isDirectory()) throw Error("项目目录不存在");
  const argv = [root,"--ratio",ratio];
  if (command==="draft") argv.push("--draft-check");
  if (values.fresh) argv.push("--fresh");
  if(values.jobs&&values.workers)throw Error("--jobs 和 --workers 只填一个");
  values.workers??=values.jobs;
  if (values.workers) {
    if (!/^[1-8]$/.test(values.workers[0])) throw Error("--workers / --jobs 要填 1 到 8 的整数");
    argv.push("--workers",values.workers[0]);
  }
  // The page already says which style it uses.
  if (!values.style) {
    const id = existsSync(join(root,"oil-style.js")) && /\(window\.OilKit,\{"id":"([a-z0-9-]+)"/.exec(readFileSync(join(root,"oil-style.js"),"utf8"))?.[1];
    if (id) try { values.style=[resolveStyle(id)] } catch { /* a style that is no longer installed cannot be compared */ }
  }
  if (values.style) {
    stage = "style";
    const style = absolute(values.style[0]);
    if (!inspect(join(style,"style.tokens.json"))?.isFile()) throw Error("缺少 style.tokens.json");
    argv.push("--style",style);
  }
  if (values.vo) {
    stage = "audio";
    const vo = absolute(values.vo[0]);
    if (!inspect(vo)?.isFile()) throw Error("找不到原声文件");
    if (values.premix) throw Error("--vo 和 --premix 只能选一个");
    stage = "assets";
    const {registerVoice}=await import("./_internal/assets.mjs");
    registerVoice(root,vo);
    argv.push("--vo",vo);
  }
  if(values.premix)argv.push("--premix",absolute(values.premix[0]));
  // The last delivery is kept. It moves aside for the new one and comes back if that fails.
  stage = "version";
  if (command==="deliver") {
    const old = ["out/final.mp4","review.html","CREDITS.md"].filter(p=>inspect(join(root,p)));
    if (old.length) {
      let n = 1; while (existsSync(join(root,"versions","v"+n))) n++;
      const shelf = join(root,"versions","v"+n);
      mkdirSync(shelf,{recursive:true});
      const moved = old.map(p=>[join(root,p),join(shelf,p.replace("out/",""))]);
      for (const [from,to] of moved) renameSync(from,to);
      undo = () => { for (const [from,to] of moved) if (!existsSync(from)) renameSync(to,from); try { rmdirSync(shelf) } catch { /* something new was kept there */ } };
    }
  }
  stage = "export";
  const result = run("deliver.mjs",argv);
  completed = true;
  result.outputs.qa = join(root,"out/qa-summary.md");
  if (command==="deliver") {
    stage = "credits";
    const receipt = run("assets.mjs",["credits",root]);
    result.outputs.credits = join(root,receipt.out);
    result.privateAssets = receipt.private;
    // The film is done. Whatever an added module does next must not turn it into a failure.
    try { result.kept = await extra("delivered",root,result.assetCoverage?.used) } catch (e) { result.kept = {notSaved:[e.message]} }
  }
  const {mode,look,audioStatus,outputs,advisories,warnings,auditExemptions} = result;
  console.log(JSON.stringify({ok:result.ok,incomplete:result.incomplete,mode,look,audioStatus,exportId:result.exportId,sha256:result.sha256,assets:result.assets,assetCoverage:result.assetCoverage,plan:result.plan,outputs,
    auditExemptions,segments:result.segments,privateAssets:result.privateAssets,kept:result.kept,blocking:result.blocking,advisory:result.advisory,advisories,warnings},null,2));
}

try { await main(); }
catch (e) {
  if (!completed) undo?.();
  const d = e.detail??{};
  const skip = completed ? "署名未完成"
    : ["arguments","assets","version","lint","smoke","dom-check","audio","style"].includes(stage)
    ? "未导出视频，未执行成片审计" : ["audit","draft-audit"].includes(stage)
    ? "没有出片，改好再跑一次" : "未完成全部检查";
  const hint = hints[stage] || "检查该阶段日志和首个报错时刻，修好再跑一次。";
  const error = e.message.slice(0,1200);
  const code = d.issue?.code ?? d.issue?.rule ?? d.warnings?.[0]?.split(":")[0] ?? e.code ?? stage;
  const qa = root && d.mode ? join(root,"out/qa-summary.md") : undefined;
  const pending = skip+(command==="deliver"&&!completed?"，未生成署名":"");
  console.error("["+stage+"] "+error+"\n"+hint+" "+pending+"。");
  const status=d.blocking?.length||d.incomplete?.length?d:classify({issues:[{
    code:/arguments|assets|audio|style|version/.test(stage)?"missing-input":"incomplete-audit",
    detail:error,fix:hint}],incomplete:[stage]});
  console.log(JSON.stringify({...d,...status,stage,code,error,hint,qa,pending,retry:completed?
    ["node","kit/oil.mjs","assets","credits",root]:retry}));
  process.exitCode = 1;
}
