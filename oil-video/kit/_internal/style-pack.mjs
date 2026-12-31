import {checkMotion} from "./style-motion.mjs";
import {isOfficial} from "./style-paths.mjs";
import {createHash} from "node:crypto";
import {createReadStream,readFileSync,writeFileSync,mkdirSync,mkdtempSync,renameSync,rmSync,readdirSync} from "node:fs";
import {basename,dirname,join,extname} from "node:path";
import {fileURLToPath} from "node:url";
import {execFileSync} from "./run.cjs";
import {absolute,entries,inspect,inside} from "./local-path.mjs";
import style from "./style.js";

const save=(path,value)=>writeFileSync(path,JSON.stringify(value,null,2)+"\n");
const read=(dir,name)=>readFileSync(inside(dir,name),"utf8");
const round=n=>+n.toFixed(5);
const avg=a=>a.reduce((s,x)=>s+x,0)/a.length;
function measure(video,duration){
  const bins=new Map(), frames=[], size=96*54;
  for(let i=0;i<16;i++){
    const time=round((duration*(i+.5))/16);
    const extract=t=>execFileSync("ffmpeg",["-v","error","-ss",String(t),"-i",video,"-frames:v","1","-vf","scale=96:54","-pix_fmt","rgb24","-f","rawvideo","pipe:1"]);
    let t=time, pixels=extract(t);
    // A seek after the final PTS may yield no frame, especially on short clips.
    if(!pixels.length){t=frames.at(-1)?.t??0; pixels=extract(t);}
    if(pixels.length!==size*3) throw Error("Missing RGB sample");
    const y=[];
    let detail=0;
    for(let j=0;j<size;j++){
      const [r,g,b]=pixels.subarray(j*3,j*3+3);
      const key=(r>>4)*256+(g>>4)*16+(b>>4);
      const bin=bins.get(key)||{r:0,g:0,b:0,count:0};
      bin.r+=r;bin.g+=g;bin.b+=b;bin.count++;bins.set(key,bin);
      y.push(.2126*r+.7152*g+.0722*b);
      if(j%96) detail+=Math.abs(y[j]-y[j-1]);
      if(j>=96) detail+=Math.abs(y[j]-y[j-96]);
    }
    y.sort((a,b)=>a-b);
    frames.push({t,meanLuma:round(avg(y)),lumaRange90:round(y[Math.floor(size*.95)]-y[Math.floor(size*.05)]),detail:round(detail/size)});
  }
  const histogram=Array.from(bins.values(),({r,g,b,count})=>{
    const rgb=[r,g,b].map(x=>Math.round(x/count));
    const hex="#"+rgb.map(x=>x.toString(16).padStart(2,"0")).join("");
    const max=Math.max(...rgb),chroma=max-Math.min(...rgb);
    return {hex,count,share:round(count/(16*size)),luma:round((.2126*r+.7152*g+.0722*b)/count),chroma,saturation:round(chroma/(max||1))};
  }).sort((a,b)=>b.count-a.count);
  const colors=histogram.filter(c=>c.share>=.001);
  const canvas=histogram[0], contrast=c=>Math.abs(c.luma-canvas.luma);
  const best=(list,score)=>list.reduce((a,b)=>!a||score(b)>score(a)?b:a,null);
  const ink=best(colors.filter(c=>contrast(c)>45),contrast);
  const accent=best(colors.filter(c=>c!==canvas&&c!==ink&&c.chroma>=32&&contrast(c)>=35),c=>c.saturation);
  const surface=colors.find(c=>c!==canvas&&c!==ink&&c!==accent&&contrast(c)>=8&&contrast(c)<110);
  const palette=Object.fromEntries(Object.entries({canvas,surface,ink,accent}).filter(([,c])=>c).map(([k,c])=>[k,c.hex]));
  const light=frames.filter(f=>f.meanLuma>150).length,dark=frames.filter(f=>f.meanLuma<105).length;
  return {frames,histogram,palette,polarity:light>=12?"light":dark>=12?"dark":"mixed",
    lumaRange90:round(avg(frames.map(f=>f.lumaRange90))),previewSec:best(frames,f=>f.detail*Math.sqrt(f.lumaRange90+1)).t};
}
async function learn(video,dir,fps){
  const ref=join(dir,"ref");
  execFileSync(process.execPath,[fileURLToPath(new URL("./analyze-ref.mjs",import.meta.url)),video,"--out",ref,"--fps",String(fps)],{env:{...process.env,TMPDIR:dir}});
  const report=JSON.parse(readFileSync(join(ref,"ref-analysis.json")));
  const {video:media,audio:a,shotCuts}=report, duration=media.durationSec;
  if(!(duration>0)) throw Error("Invalid video duration");
  const rate=s=>{const [n,d]=s.split("/");return +n/+d;};
  const visual=measure(video,duration);
  const png=join(dir,"frame.png");
  execFileSync("ffmpeg",["-v","error","-ss",String(visual.previewSec),"-i",video,"-frames:v","1","-vf","scale=960:-1,setsar=1",png]);
  const preview=join(dir,"preview.jpg");
  if(process.platform==="darwin") execFileSync("sips",["-s","format","jpeg","-s","formatOptions","90",png,"--out",preview]);
  else execFileSync("ffmpeg",["-v","error","-i",png,"-q:v","2",preview]);
  rmSync(png);
  if(!report.outputs.grids.length) {
    execFileSync("ffmpeg",["-v","error","-i",preview,join(ref,"ref-grid-01.jpg")]);
    report.outputs.grids.push({file:"ref-grid-01.jpg",rangeSec:[0,0],frames:1});
  }
  report.reference=basename(video);
  for(const g of report.outputs.grids) g.file=basename(g.file);
  report.outputs.hotspots=basename(report.outputs.hotspots);
  save(join(ref,"ref-analysis.json"),report);
  const times=[0,...shotCuts.map(c=>c.t),duration];
  const lengths=times.slice(1).map((t,i)=>t-times[i]).sort((a,b)=>a-b),mid=(lengths.length-1)/2;
  const motion={stillRatio:report.motion.stillRatio==null?null:round(report.motion.stillRatio),peakDiff:report.motion.peakDiff,cutCount:shotCuts.length,medianShotSec:round((lengths[Math.floor(mid)]+lengths[Math.ceil(mid)])/2),cutsPerSec:round(shotCuts.length/duration)};
  const audio=a.present?{present:true,lufs:a.lufs,truePeak:a.truePeak,lra:a.lra,onsetsPerSec:a.texture.onsetDensityPerSec,
    quietRatio:a.texture.silenceRatio,highFreqRatio:a.texture.brightness}:{present:false};
  const hash=createHash("sha256");
  for await(const chunk of createReadStream(video)) hash.update(chunk);
  return {sha256:hash.digest("hex"),video:{...media,fps:rate(media.avgFrameRate)||rate(media.fps)},visual,motion,audio,analysis:{sampleFps:report.motion.sampleFps,stillThreshold:report.motion.stillThreshold,shotCuts,peaks:report.motionPeaks,denseFps:report.outputs.denseFps},
    method:"16 RGB24 96×54 midpoint seeks, 4-bit/channel histogram, mean frame P95−P05. Polarity uses 12/16 mean luma >150 or <105. Cuts are 15 Hz frame-difference candidates. High frequency proxy is first-difference energy / signal energy."};
}
const measured=obj=>Object.fromEntries(Object.entries(obj).filter(([,x])=>x!=null&&typeof x!=="boolean").map(([k,value])=>[k,{value,strength:"suggested",when:"always",evidence:"measured-video"}]));
export async function createPackage(path,input,v){
  if(!path) throw Error("Missing package directory");
  const out=absolute(path),name=v.name??basename(out),title=v.title??name;
  if(!/^[\p{L}\p{N}][\p{L}\p{N}._-]*$/u.test(name)) throw Error("Invalid package id");
  const video=input&&absolute(input), fps=Number(v.fps??2.5);
  if(input!==undefined && (!video||!inspect(video)?.isFile())) throw Error("Missing video");
  if(!Number.isFinite(fps)||fps<=0) throw Error("Invalid fps");
  if(inspect(out)&&(!inspect(out).isDirectory()||readdirSync(out).length)) throw Error("Use an empty output directory");
  mkdirSync(dirname(out),{recursive:true});
  const dir=mkdtempSync(join(dirname(out),".oil-pack-"));
  try{
    const evidence=video?await learn(video,dir,fps):{observations:[]};
    const source={kind:video?"video":"authored"};
    if(v["source-url"]) source.url=v["source-url"];
    if(video){
      const {durationSec,width,height,fps}=evidence.video;
      Object.assign(source,{file:basename(video),durationSec,width,height,fps});
    }
    const {visual,motion,audio}=evidence;
    const summary=v.summary??(video?"从单片提取的配色与剪辑节奏候选，需跨题材复核。":"为新题材单独设定视觉层级和运动节奏。");
    const pack=style.validate({schemaVersion:1,kind:"style-spec",version:"0.1.0",status:"single-video-candidate",id:name,name,title,
      category:v.category??(video?"视频学习":"自建"),summary,source,scope:["authoredGraphics","editorialCamera","addedAudio"],
      palette:measured(visual?.palette||{}),typography:{},motion:measured(motion||{}),audio:measured(audio||{}),
      ...(video?{preview:"preview.jpg",surface:measured({polarity:visual.polarity,lumaRange90:visual.lumaRange90})}:{}),
      unknowns:["字体族","精确圆角与阴影参数","交互语义与相机路径","色彩角色归属与切点需人工复核","跨题材稳定性"],
      antiPatterns:["禁止照搬原片文案、构图、逐镜时间和品牌素材。"]});
    save(join(dir,"style.tokens.json"),pack);
    save(join(dir,"evidence.json"),{schemaVersion:1,source,...evidence});
    const stats=obj=>Object.entries(obj).map(([k,v])=>k+" "+(v??"未知")).join(" · ");
    writeFileSync(join(dir,"VIDEO_STYLE.md"),[
      "# "+title,"## 风格意图",summary,"## 视觉与运动规则",
      video?"像素推测，均为建议。"+stats(visual.palette)+" · "+visual.polarity+" · lumaRange90 "+visual.lumaRange90:"从主信息、辅助信息与背景的层级开始设定色板。",
      "视觉观察　记录主次对比和留白，保留产品原色。","### 节奏观察",video?stats(motion):"根据新内容的信息密度安排停顿。",
      "复核转场候选，区分镜头切换与画面内运动。","### 声音观察",audio?.present?stats(audio):video?"没有音轨。":"按项目选择音乐与拟音。",
      "记录动作起音与留白的关系。","## 禁用红线",...pack.antiPatterns,"## 未确认项",pack.unknowns.join("、"),
      "## 待拍板","换一个题材时，配色、镜头节奏和声音中哪一项必须保留？",""
    ].join("\n\n"));
    writeFileSync(join(dir,"SKILL.md"),[
      "---","name: "+JSON.stringify(name),"description: "+JSON.stringify("用户指定「"+title+"」风格制作视频或比较方向时加载。"),
      "metadata:","  version: "+JSON.stringify(pack.version),"  oil_video_extension: true","  style_id: "+JSON.stringify(name),
      "  base_skill: oil-video-v2",'  min_base_version: "9.18.1"',"---","",
      "# "+title,"","构思先用 --stage ideation，定稿后读 VIDEO_STYLE.md 和 style.tokens.json 。保留真实产品原貌。",
      "在 Oil Video 安装目录运行。STYLE 指向本包目录，PROJ 指向项目目录，RATIO 使用约定画幅。","",
      "```sh",'node kit/oil.mjs style apply-brief --style "$STYLE" --stage ideation',
      'node kit/oil.mjs style apply-brief --style "$STYLE" --stage production',
      'node kit/oil.mjs deliver "$PROJ" --ratio "$RATIO" --style "$STYLE"','node kit/oil.mjs look "$PROJ/out/final.mp4"',"```",""
    ].join("\n"));
    const result=validatePackage(dir);
    if(!result.ok) throw Error(result.errors.join(", "));
    renameSync(dir,out);
    return {...result,dir:out,status:pack.status};
  }finally{rmSync(dir,{recursive:true,force:true});}
}

function frontmatter(text){
  const match=text.match(/^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/);
  if(!match) throw Error("Missing YAML frontmatter");
  const ruby='x=YAML.safe_load(STDIN.read);abort unless x.is_a?(Hash) && %w[name description].all?{|k| x[k].is_a?(String) && !x[k].strip.empty?};puts JSON.generate(x["metadata"])';
  try{
    const metadata=JSON.parse(execFileSync("ruby",["-ryaml","-rjson","-e",ruby],{input:match[1],stdio:"pipe",encoding:"utf8"}));
    return {body:text.slice(match[0].length),metadata};
  }catch(e){
    if(e.code==="ENOENT"&&process.platform==="win32")throw Error("校验扩展风格的 SKILL.md 需要 Ruby 和 YAML。请安装 RubyInstaller 并在新终端重试。使用内置风格出片无需 Ruby。");
    throw Error(e.code==="ENOENT"?"Ruby YAML required":"Invalid YAML name/description");
  }
}
export function validatePackage(path,siblings=[]){
  const dir=absolute(path),errors=[],warnings=[];
  let pack,motion="none";
  const check=fn=>{try{fn();}catch(e){errors.push(e.message);}};
  check(()=>{
    pack=style.validate(JSON.parse(read(dir,"style.tokens.json")));
    if(pack.preview){
      const image=inside(dir,pack.preview);
      if(pack.previewSha256&&pack.previewSha256!==createHash("sha256").update(readFileSync(image)).digest("hex"))throw Error("Stale preview digest");
      if(!/\.(png|jpe?g|webp|avif|gif)$/i.test(extname(image))) throw Error("Invalid preview extension");
      execFileSync("ffmpeg",["-v","error","-xerror","-f","image2","-pattern_type","none","-i",image,"-frames:v","1","-f","null","-"],{stdio:"pipe"});
    }
  });
  check(()=>{
    const {body,metadata}=frontmatter(read(dir,"SKILL.md"));
    if(pack && metadata?.version!==pack.version) errors.push("SKILL.md metadata.version must match style.tokens.json version");
    if(metadata?.base_skill!=="oil-video-v2") errors.push("SKILL.md metadata.base_skill must be oil-video-v2");
    for(const name of ["style.tokens.json","VIDEO_STYLE.md"]) {
      const escaped=name.replaceAll(".","\\.");
      const local=new RegExp("(?:^|[\\s(`\\[\u3001\uff0c\uff1a])(?:\\./)?"+escaped+"(?=$|[\\s)`\\]\u3002\u3001\uff0c,.])","m");
      if(!local.test(body)) throw Error("Missing local "+name);
    }
  });
  check(()=>{
    const guide=read(dir,"VIDEO_STYLE.md");
    const headings=[...guide.matchAll(/^#{1,6}\s+(.+)$/gm)].map(m=>m[1]).join("\n");
    for(const pattern of [/意图|定位|灵魂|风格理念|核心(?:设计)?机制|叙事骨架|值得学习|intent/i,/视觉|画面|visual/i,/运动|动效|运镜|镜头|转场|节奏|剪辑|motion/i,/禁用|红线|反例|禁止|anti.pattern|avoid/i])
      if(!pattern.test(headings)) errors.push("Missing VIDEO_STYLE.md section "+pattern);
    if(/\b(?:TODO|TBD)\b/i.test(guide)) (pack?.status==="verified"?errors:warnings).push("VIDEO_STYLE.md TODO/TBD");
    if(pack){
      const found=checkMotion(dir,pack,guide,siblings,isOfficial(dir));
      motion=found.motion;errors.push(...found.errors);
    }
  });
  return {dir,ok:!errors.length,errors,warnings,motion};
}
export function packages(path){
  const root=absolute(path);
  return entries(root).filter(e=>e.isDirectory()).map(e=>join(root,e.name));
}
