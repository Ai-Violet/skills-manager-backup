#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
import {execFileSync} from "./run.cjs";
import {createHash} from 'node:crypto';
import {pipeline} from 'node:stream/promises';
import {local,hash} from './local-assets.cjs';
import {setTimeout as wait} from 'node:timers/promises';
import {pictureSheet} from './picture-sheet.mjs';
import {extra as module} from './extras.mjs';
import {LOOKS,makeSticker} from './sticker.mjs';

const usage=`node kit/oil.mjs stock providers
node kit/oil.mjs stock search --kind image|video|music|sfx --query TEXT [--limit 8] [--provider auto|commons|nasa|archive|freesound] [--sheet 候选.jpg]
node kit/oil.mjs stock fetch PROJ --id ID --url URL --kind image|video|music|sfx --license LICENSE --author NAME --title TITLE --source URL [--license-url URL] [--normalize-video]
node kit/oil.mjs stock take PROJ --sheet 候选.jpg --no 3 --as camera
node kit/oil.mjs stock batch PROJ --kind image --query TEXT --count N [--prefix wall] [--provider auto]
take downloads number 3 of that sheet, cuts the subject out to assets/camera.png and credits both files. --name 相机 is what people call it, --pick 62,40 names the subject, --fine cuts it with the finer model, --look outline makes it a sticker, --whole keeps the photo uncut.
--sheet saves one numbered picture of all candidates. A busy library is retried slowly, about 20 s at most.
Existing local PROJ. JSON stdout, diagnostics stderr. Limits 1..100. HTTP(S) downloads up to 512 MiB.
CC0, Public Domain, CC BY [version], Pexels License, Pixabay Content License.
Fetch uses your supplied attribution. Verified means media and checksum checked, not rights clearance.
Review source terms, third-party rights and releases before publication. Freesound supplies previews.`;
const kinds=['image','video','music','sfx'];
const providers=[
 ['commons',kinds],['nasa',kinds.slice(0,2)],['archive',kinds.slice(1)],['freesound',kinds.slice(2)]
].map(([provider,kinds])=>({provider,kinds}));
const nasaTerms='https://www.nasa.gov/nasa-brand-center/images-and-media/';
// 不再去这两家搜，但从那里下载来的图、旧工程里登记过的，许可照样认
const commercial={'Pexels License':'https://www.pexels.com/license/','Pixabay Content License':'https://pixabay.com/service/license-summary/'};
const cc='https://creativecommons.org/';
function rights(label,url=''){
 const name=String(label).trim().replace(/[-_]/g,' ');
 let license,licenseUrl;
 if(Object.hasOwn(commercial,name)){license=name;licenseUrl=commercial[name]}
 else if(/^CC0(?: 1\.0)?$/i.test(name)){license='CC0';licenseUrl=cc+'publicdomain/zero/1.0/'}
 else if(/^(?:Public Domain|PD)$/i.test(name)){license='Public Domain';licenseUrl=url===nasaTerms?nasaTerms:cc+'publicdomain/mark/1.0/'}
 else if(/^CC BY(?: [1234]\.0| 2\.5)?$/i.test(name)){
  const version=name.split(' ')[2]||url.match(/\/by\/([1-4]\.\d)/)?.[1];
  if(!/^(?:[1234]\.0|2\.5)$/.test(version))throw Error('CC BY requires version or license URL');
  license='CC BY '+version;licenseUrl=cc+'licenses/by/'+version+'/';
 }else throw Error('Unsupported license');
 if(url&&url.replace(/^http:/,'https:').replace(/\/?$/,'/')!==licenseUrl)throw Error('Conflicting license URL');
 return {license,licenseUrl};
}
function http(s){
 const u=new URL(s);
 if(!/^https?:$/.test(u.protocol)||u.username||u.password)throw Error('Invalid HTTP URL');
 return u;
}
const query=(base,params)=>base+'?'+new URLSearchParams(params);
// 几个窗口同时问维基会被它拉黑十来分钟。所以在这台电脑上排队，一次只问一个；它说要歇，大家都歇
const line=path.join(os.tmpdir(),'oil-video-stock-line'),rest=line+'-rest';
async function inLine(work){
 const left=()=>{try{return (Number(fs.readFileSync(rest,'utf8'))-Date.now())/1000}catch{return 0}};
 let told,odd=0;
 for(;;){
  if(left()>15)throw Error('图库要歇一会儿，还有 '+Math.ceil(left()/60)+' 分钟。先用别的图，或换一个图库');
  try{fs.mkdirSync(line);break}catch(e){
   // Windows 上刚删的文件夹还没走干净，再建会报没有权限，等一下就好。一直这样才是真的没有权限
   if(e.code!=='EEXIST'&&!(['EPERM','EACCES','EBUSY'].includes(e.code)&&++odd<20))throw e;
   // 上一个没走完就断了的，不等它
   try{if(Date.now()-fs.statSync(line).mtimeMs>45000){const old=line+'-'+process.pid;fs.renameSync(line,old);fs.rmdirSync(old)}}catch{}
   if(!told){told=true;console.error('前面还有一个在搜，排队')}
   await wait(250);
  }
 }
 try{return await work()}
 catch(e){if(/HTTP 429/.test(e.message)&&e.after>15)fs.writeFileSync(rest,String(Date.now()+Math.min(e.after,1800)*1000));throw e}
 finally{await wait(200);try{fs.rmdirSync(line)}catch{}}
}
const request=(url,...more)=>/(^|\.)wikimedia\.org$/.test(http(url).hostname)?inLine(()=>ask(url,...more)):ask(url,...more);
async function ask(url,headers={},timeout=12000){
 const r=await fetch(http(url),{headers:{'User-Agent':'OilVideo/4.0 (local stock media CLI)',...headers},signal:AbortSignal.timeout(timeout)});
 if(!r.ok){await r.body?.cancel();throw Object.assign(Error('HTTP '+r.status),{after:+r.headers.get('retry-after')||0})}
 return r;
}
const json=async(...args)=>(await request(...args)).json();
// 图库说忙就等一会儿再问，听它说的等多久；两次还忙就算了
async function patient(url){
 for(let i=0;;i++){
  let busy,pause=[3,10][i];
  try{
   const data=await json(url);
   if(!/too-busy|ratelimited|maxlag/.test(data.error?.code??''))return data;
   busy=data.error.code;
  }catch(e){if(!/HTTP (429|5\d\d)|timeout/i.test(e.message))throw e;busy=e.message;pause=e.after||pause}
  if(i>=2||!(pause<=15))throw Error(busy+'，图库忙，'+(pause>15?'它说等 '+Math.ceil(pause/60)+' 分钟':'过几分钟')+'再搜，或换一个图库');
  console.error('图库忙，等 '+pause+' 秒再试');await wait(pause*1000);
 }
}
const plain=x=>String(x??'').replace(/<[^>]*>/g,' ').replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/\s+/g,' ').trim();
const seconds=x=>String(x).replace(/ s$/,'').split(':').reduce((s,v)=>s*60+Number(v),0)||null;
const enc=encodeURIComponent;
async function commons(kind,q,n){
 const type={image:'bitmap',video:'video',music:'audio',sfx:'audio'}[kind];
 const base='https://commons.wikimedia.org/w/api.php';
 const data=await patient(query(base,{action:'query',format:'json',generator:'search',gsrsearch:q+' filetype:'+type,gsrnamespace:6,gsrlimit:Math.min(50,n*4+6),prop:'imageinfo',iiprop:'url|size|mime|extmetadata'+(type==='bitmap'?'':'|metadata'),iiurlwidth:330,iiextmetadatafilter:'LicenseShortName|LicenseUrl|Artist'}));
 if(data.error)throw Error(data.error.code);
 return Object.values(data.query?.pages||{}).sort((a,b)=>a.index-b.index).flatMap(p=>{
  const i=p.imageinfo?.[0],m=i?.extmetadata;
  if(!m||!i.mime?.startsWith(type==='bitmap'?'image/':type+'/')||kind==='image'&&!/image\/(jpeg|png|webp)$/.test(i.mime))return [];
  let lic;
  try{lic=rights(m.LicenseShortName?.value,m.LicenseUrl?.value)}catch{return []}
  return [{title:p.title.slice(5),author:plain(m.Artist?.value),...lic,sourceUrl:i.descriptionurl,downloadUrl:i.url,thumb:i.thumburl,width:i.width,height:i.height,durationSec:i.duration||i.metadata?.find(x=>x.name==='playtime_seconds')?.value}];
 });
}
// Bound parallel per-item metadata calls, preserve provider order even on partial failure.
async function enrich(rows,fn){
 const result=[],todo=rows.entries();let errors=0,last;
 await Promise.all(Array.from({length:4},async()=>{
  for(const [i,row] of todo){
   try{result[i]=await fn(row)}catch(e){errors++;last=e.message}
   if(errors>=4)break;
  }
 }));
 if(errors)console.error(fn.name,errors,'metadata errors:',last);
 return result.flat().filter(Boolean);
}
async function nasa(kind,q,n){
 const data=await json(query('https://images-api.nasa.gov/search',{q,media_type:kind,page_size:Math.min(100,n*3+8)}));
 return enrich(data.collection.items,async function nasaItem(x){
  const d=x.data[0],desc=[d.title,d.description,d.photographer,d.secondary_creator].join(' ');
  // No blanket license for the library. Require NASA credit or direct agency spacecraft acquisition.
  if(!/^(JSC|KSC|GSFC|MSFC|AFRC|GRC|LARC|HQ|ARC|SSC)$/i.test(d.center)||/©|copyright|courtesy|partner|\b(ESA|JAXA|CSA|SpaceX|Reuters|AP|Getty|JPL|STScI|NOAA)\b|artist.s|illustration|animation|simulation|visualization|rendering|concept|logo|music by/i.test(desc))return;
  const credit=d.photographer||d.secondary_creator||desc.match(/(?:credit|photo|video|image)\s*(?:by|:|\()\s*(NASA[^)\n,;]*)/i)?.[1];
  if(!(credit?/^NASA\b/i.test(credit):/\b(Orion|NASA['’]s [\w -]+ spacecraft) captured (this |the )?(image|video)/i.test(desc)))return;
  const files=await json(x.href.replace(/^http:/,'https:'));
  const raw=files.find(f=>kind==='image'?/~orig\.jpe?g$/i.test(f):/~orig\.(mp4|mov)$/i.test(f));
  if(!raw)return;
  const meta=await json(files.find(f=>f.endsWith('/metadata.json')).replace(/^http:/,'https:'));
  if(Object.entries(meta).some(([k,v])=>!k.startsWith("ICC_Profile:")&&/copyright|rights|credit|:creator$|:artist$/i.test(k)&&v&&!/^For copyright and restrictions refer to https?:\/\/www\.nasa\.gov\//i.test(String(v))&&!/^(?:NASA\b|public domain|none$)/i.test(String(v))))return;
  return {title:d.title,thumb:x.links?.find(l=>/\.jpe?g$/i.test(l.href))?.href.replace(/^http:/,'https:'),author:credit||'NASA '+d.center,...rights('Public Domain',nasaTerms),sourceUrl:'https://images.nasa.gov/details/'+enc(d.nasa_id),downloadUrl:raw.replace(/^http:/,'https:'),width:meta['File:ImageWidth']||meta['QuickTime:SourceImageWidth']||meta['EXIF:ExifImageWidth'],height:meta['File:ImageHeight']||meta['QuickTime:SourceImageHeight']||meta['EXIF:ExifImageHeight'],durationSec:seconds(meta['QuickTime:Duration'])};
 });
}
async function archive(kind,q,n){
 const video=kind==='video';
 const licenses=['publicdomain/zero/1.0/','publicdomain/mark/1.0/',...(video?[]:['4.0','3.0','2.5','2.0','1.0'].map(v=>'licenses/by/'+v+'/'))];
 const terms=licenses.flatMap(p=>['http','https'].map(s=>'"'+s+'://creativecommons.org/'+p+'"'));
 const data=await json(query('https://archive.org/advancedsearch.php',{q:'mediatype:'+(video?'movies':'audio')+' AND "'+q.replace(/["\\]/g,' ')+'" AND licenseurl:('+terms.join(' OR ')+')','fl[]':'identifier',rows:Math.min(40,n*2+3),output:'json'}));
 return enrich(data.response.docs,async function archiveItem({identifier}){
  const id=enc(identifier),{metadata:m,files}=await json('https://archive.org/metadata/'+id);
  const url=String(m.licenseurl).replace(/^http:/,'https:');
  const p=licenses.find(p=>cc+p===url);
  if(!p||m['access-restricted-item']==='true')return;
  const lic=rights(p.includes('zero')?'CC0':p.includes('mark')?'Public Domain':'CC BY',url);
  const valid=files.filter(f=>!f.private&&+f.size>0&&+f.size<536870912&&(video?/\.(mp4|webm|mov)$/i:/\.(mp3|ogg|flac|wav|m4a)$/i).test(f.name));
  valid.sort((a,b)=>Number(/\.mp3$/i.test(b.name))-Number(/\.mp3$/i.test(a.name)));
  return valid.slice(0,3).map(f=>({author:plain(m.creator||f.artist),thumb:'https://archive.org/services/img/'+id,title:f.title||m.title||f.name,...lic,sourceUrl:'https://archive.org/details/'+id,downloadUrl:'https://archive.org/download/'+id+'/'+f.name.split('/').map(enc).join('/'),durationSec:seconds(f.length),width:f.width,height:f.height}));
 });
}
async function freesound(kind,q){
 const html=await (await request(query('https://freesound.org/search/',{q,f:'license:"Creative Commons 0"'}))).text();
 return html.split('data-mp3="').slice(1).flatMap(card=>{
  const url=card.split('"')[0],link=card.match(/href="(\/people\/([^/]+)\/sounds\/(\d+)\/)"/);
  if(!link||!url.startsWith('https://cdn.freesound.org/previews/')||!url.includes('/'+link[3]+'_')||!card.includes('title="License: Creative Commons 0"'))return [];
  return [{title:card.match(/data-title="([^"]+)"/)?.[1],author:decodeURIComponent(link[2]),...rights('CC0'),sourceUrl:'https://freesound.org'+link[1],downloadUrl:url,durationSec:card.match(/data-duration="([^"]+)"/)?.[1]}];
 });
}
const sources={commons,nasa,archive,freesound};
function creditUrl(value){
 const u=http(value);
 if(u.search||u.hash||/%2f/i.test(u.href))throw Error('Source must be a stable page URL without query or fragment');
 return u.href.replaceAll('(','%28').replaceAll(')','%29');
}
async function* candidates({kind,query:q,provider='auto'},n){
 if(!q?.trim())throw Error('Missing query');
 if(/^(pexels|pixabay)$/i.test(provider))throw Error(provider+' 这个来源已经去掉了，它要配 Key。不写 --provider 就会去不用 Key 的图库找。你从它的网站自己下载的图照样能用，用 assets add 登记');
 const options=providers.filter(p=>p.kinds.includes(kind)&&(provider==='auto'||p.provider===provider));
 if(!options.length)throw Error('--provider 写 '+providers.filter(p=>p.kinds.includes(kind)).map(p=>p.provider).join('、')+'，或者不写');
 const seen=new Set();
 for(const {provider:name} of options){
  let rows;
  try{rows=await sources[name](kind,q,n)}catch(e){console.error(name,'unavailable:',e.message);continue}
  let count=0;
  for(const row of rows){
   try{
    const downloadUrl=http(row.downloadUrl).href,sourceUrl=creditUrl(row.sourceUrl);
    const width=+row.width||null,height=+row.height||null,title=plain(row.title),author=plain(row.author);
    if((kind==='video'&&width&&height&&Math.max(width,height)<1280)||!title||(!author&&row.license.startsWith('CC BY'))||seen.has(downloadUrl)||/\b(nudes?|nudity|naked|porn\w*|xxx|sex|sexy|erotic\w*|nsfw|topless)\b/i.test(title)||kind==='image'&&(Math.max(width,height)<1000||/\.svg\b|\b(illustration|diagram|drawing|logo|map|poster)\b/i.test(title)))continue;
    seen.add(downloadUrl);count++;
    const id=name+'-'+createHash('sha256').update(downloadUrl).digest('hex').slice(0,16);
    yield {id,provider:name,kind,title,author:author||'Unknown',license:row.license,licenseUrl:row.licenseUrl,sourceUrl,downloadUrl,width,height,durationSec:+row.durationSec||null,thumb:row.thumb};
   }catch(e){console.error(name,'discarded malformed candidate:',e.message)}
  }
  console.error(name,count?'eligible: '+count:'no eligible results');
 }
}
// 候选拼成一张带编号的图，看着挑
async function sheet(items,out){
 const pics=[];
 for(const x of items){let d=null;try{const res=await request(x.thumb);d='data:'+(res.headers.get('content-type')??'image/jpeg').split(';')[0]+';base64,'+Buffer.from(await res.arrayBuffer()).toString('base64')}catch{}pics.push(d);await wait(120)}
 await pictureSheet(pics,out);
}
const ff=(cmd,args)=>execFileSync(cmd,['-v','error',...args],{encoding:'utf8',stdio:'pipe',maxBuffer:32*1024*1024,timeout:600000});
const input=p=>['-protocol_whitelist','file','-format_whitelist','mov,matroska,webm,avi,mpeg,mpegts,ogg,mp3,flac,wav,aac,aiff,jpeg_pipe,png_pipe,webp_pipe','-i',p];
function inspect(p,kind){
 const image=kind==='image',audio=['music','sfx'].includes(kind);
 if(!fs.statSync(p).size)throw Error('Empty download');
 if(image){
  const b=Buffer.alloc(12),fd=fs.openSync(p,'r');
  try{fs.readSync(fd,b)}finally{fs.closeSync(fd)}
  if(!/^(ffd8ff|89504e470d0a1a0a|52494646........57454250)/.test(b.toString('hex')))throw Error('Bad image signature');
 }
 const {streams,format}=JSON.parse(ff('ffprobe',[...input(p),'-show_streams','-show_format','-of','json']));
 const s=streams.find(s=>s.codec_type===(audio?'audio':'video')&&!s.disposition?.attached_pic);
 if(!s||(!image&&!((+s.duration||+format.duration)>0))||(!audio&&!(s.width>0&&s.height>0)))throw Error('Invalid '+kind+' stream, dimensions or duration');
 if(image&&Math.max(s.width,s.height)<1000)throw Error('Low resolution image');
 const frame=ff('ffmpeg',['-xerror',...input(p),'-map','0:'+s.index,audio?'-frames:a':'-frames:v','1','-f','framehash','-']);
 if(!/^0,/m.test(frame))throw Error('No decodable frame');
 return {stream:s,format:format.format_name};
}
function transcodeNeeded(p,{stream:s,format}){
 if(s.codec_name!=='h264'||s.pix_fmt!=='yuv420p'||s.has_b_frames||!format.includes('mp4'))return true;
 const flags=ff('ffprobe',[...input(p),'-select_streams','V:0','-show_entries','packet=flags','-of','csv=p=0']).trim().split('\n');
 let gap=0;
 return !flags[0].includes('K')||flags.some(f=>(gap=f.includes('K')?1:gap+1)>15);
}
async function acquire(dir,o,seen){
 const {kind,id,author,title}=o;
 if(!/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}$/.test(id||'')||!author?.trim()||!title?.trim()||!o.url?.trim())throw Error('Missing metadata, empty URL or unsafe ID');
 const source=creditUrl(o.source),url=http(o.url),lic=rights(o.license,o['license-url']);
 if(lic.license.startsWith('CC BY')&&/^unknown$/i.test(author.trim()))throw Error('Missing CC BY author');
 if(Object.hasOwn(commercial,lic.license)){
  const host=lic.license.split(' ')[0].toLowerCase()+'.com';
  if(![url.hostname,new URL(source).hostname].every(h=>h===host||h.endsWith('.'+host)))throw Error('Commercial license/source mismatch');
 }
 const root=local(dir,'.','dir'),folder=path.join(root,'assets');
 const manifest=local(root,'assets.manifest.json','output');
 if(fs.existsSync(manifest)&&JSON.parse(fs.readFileSync(manifest,'utf8')).items.some(item=>item.id===id))
  throw Error('duplicate asset ID');
 if(!fs.existsSync(folder))fs.mkdirSync(folder);
 local(root,'assets','dir');
 const tmp=fs.mkdtempSync(path.join(folder,'.stock-'));
 try{
  let p=path.join(tmp,'input'),edits=url.hostname==='cdn.freesound.org'?'Freesound MP3 preview':'';
  const res=await request(url,{},180000);
  let bytes=0;
  await pipeline(res.body,async function*(chunks){
   for await(const b of chunks){
    if((bytes+=b.length)>536870912)throw Error('Download too large');
    yield b;
   }
  },fs.createWriteStream(p,{flags:'wx'}));
  let info=inspect(p,kind);
  if(kind==='video'&&(o['normalize-video']||transcodeNeeded(p,info))){
   const dst=path.join(tmp,'normalized.mp4');
   ff('ffmpeg',['-xerror',...input(p),'-map','0:V:0','-map','0:a:0?','-vf','pad=ceil(iw/2)*2:ceil(ih/2)*2','-c:v','libx264','-preset','veryfast','-crf','17','-pix_fmt','yuv420p','-g','15','-bf','0','-c:a','aac','-movflags','+faststart',dst]);
   p=dst;info=inspect(p,kind);edits='H.264 yuv420p GOP ≤ 15, no B frames';
   if(transcodeNeeded(p,info))throw Error('Normalization failed');
  }
  const ext=kind==='image'?{mjpeg:'jpg',png:'png',webp:'webp'}[info.stream.codec_name]:kind==='video'?'mp4':info.format.includes('mp4')?'m4a':info.format.split(',')[0];
  if(!ext)throw Error('Unsupported media format');
  const digest=hash(p);
  if(seen?.has(digest))throw Error('Duplicate content');
  const dst=local(root,'assets/'+id+'.'+ext,'output');
  fs.linkSync(p,dst);
  let result;
  try{
   result=execFileSync(process.execPath,[fileURLToPath(new URL('./assets.mjs',import.meta.url)),'add',root,'--file',path.relative(root,dst),'--verify','verified','--id',id,'--kind',kind==='sfx'||kind==='music'?'audio':kind,'--role',kind,'--source',source,'--license='+lic.license,'--license-url='+lic.licenseUrl,'--author='+author,'--title='+title,'--edits='+edits,'--origin=stock',...['name','query'].flatMap(k=>o[k]?['--'+k+'='+o[k]]:[]),...(o.person?['--person']:[])],{encoding:'utf8',stdio:'pipe'});
  }catch(e){fs.unlinkSync(dst);throw Error(e.stdout||e.message)}
  seen?.add(digest);
  return JSON.parse(result).item;
 }finally{fs.rmSync(tmp,{recursive:true,force:true})}
}
// From a number on the sheet to something that can be put on screen, credited, in one go.
async function take(dir,o){
 if(!o.sheet||!o.as||!/^[a-zA-Z0-9][\w-]{0,60}$/.test(o.as))throw Error('要写 --sheet 候选.jpg --no 编号 --as 英文名');
 let rows;try{rows=JSON.parse(fs.readFileSync(o.sheet+'.json','utf8'))}catch{throw Error('找不到 '+o.sheet+'.json，先用 stock search --sheet '+o.sheet+' 搜一次')}
 const x=rows.find(r=>r.no===Number(o.no));
 if(!x)throw Error('候选图上没有 '+o.no+' 号');
 if(x.library)return module('take',x,dir,o);
 if(x.kind!=='image')throw Error('take 只拿照片，视频用 fetch 再 cutout');
 if(o.look&&(o.whole||!LOOKS[o.look]))throw Error('--look 写 '+Object.keys(LOOKS).join('、')+'，不和 --whole 一起用');
 const root=local(dir,'.','dir'),kit=f=>fileURLToPath(new URL(f,import.meta.url)),out='assets/'+o.as+'.png';
 fs.mkdirSync(path.join(root,'assets'),{recursive:true});local(root,out,'output');if(fs.existsSync(path.join(root,out)))throw Error(out+' 已经有了，换个 --as');
 // 上次下好了、没抠成的，接着用那张，不重下
 const list=path.join(root,'assets.manifest.json'),had=fs.existsSync(list)&&JSON.parse(fs.readFileSync(list,'utf8')).items.find(i=>i.id===o.as+'-photo'&&i.title===x.title&&i.author===x.author&&fs.existsSync(path.join(root,i.localPath)));
 const item=had||await acquire(dir,{...x,name:o.name,person:o.person,id:o.as+'-photo',url:x.downloadUrl,source:x.sourceUrl,'license-url':x.licenseUrl});
 const photo=item.localPath,done={ok:true,photo,license:x.license,author:x.author};
 if(o.whole)return {...done,file:photo};
 let cut;try{cut=JSON.parse(execFileSync(process.execPath,[kit('./cutout.mjs'),path.join(root,photo),'--out',path.join(root,out),...(o.pick?['--pick',o.pick]:[]),...(o.fine?['--fine']:[])],{encoding:'utf8',stdio:'pipe'}))}
 catch(e){let why=e.message;try{why=JSON.parse(e.stdout).error}catch{}return {...done,file:photo,cut:false,note:'照片拿到了，没抠成：'+why}}
 // 要贴图效果的，干净的那张另存一份，以后还能换别的效果
 let look=null;if(o.look){const clean='assets/'+o.as+'-cut.png';fs.renameSync(path.join(root,out),path.join(root,clean));const r=await makeSticker(path.join(root,clean),o.look);fs.writeFileSync(path.join(root,out),r.bytes);look={file:clean,...r}}
 const enter=(id,file,edits,more)=>execFileSync(process.execPath,[kit('./assets.mjs'),'add',root,'--file',file,'--verify','verified','--id',id,'--kind','image','--role','image','--source',x.sourceUrl,'--license='+x.license,'--license-url='+x.licenseUrl,'--author='+x.author,'--title='+x.title,'--edits='+edits,'--origin=stock','--cut-of='+item.id,...(o.name?['--name='+o.name]:[]),...(x.query?['--query='+x.query]:[]),...(o.person?['--person']:[]),...more],{encoding:'utf8',stdio:'pipe'});
 if(look)enter(o.as+'-cut',look.file,'background removed from '+item.id,['--unused']);
 enter(o.as,out,'background removed from '+item.id+(look?', '+o.look+' sticker':''),look?['--styled-of='+o.as+'-cut']:[]);
 return {...done,file:out,width:look?.width??cut.width,height:look?.height??cut.height,...(cut.cutOff?{cutOff:cut.cutOff}:{}),...(cut.things?{things:cut.things}:{}),look:cut.look,next:'打开 look 看一眼。抠错了东西就换个 --as，用 --pick 点名它的中心；边上留着旧背景或缺了一块，换个 --as 加 --fine'};
}
// Open libraries match every word, so a careful description finds nothing where one plain noun finds plenty.
export function shorter(q=''){
 const plain=q.replace(/\b(isolated|on|with|a|the|plain|white|transparent|background|png|cutout|photo|picture|image|hd|studio shot|close ?up)\b/gi,' ').trim().split(/\s+/).filter(Boolean);
 return [...new Set([q,plain.join(' '),plain.at(-1)??''])].filter(Boolean);
}
async function main(){
 const {values:o,positionals:[cmd,dir,...extra]}=parseArgs({allowPositionals:true,options:{
  ...Object.fromEntries('kind query provider limit id url license author title source license-url count prefix sheet no as pick name look'.split(' ').map(k=>[k,{type:'string'}])),
  help:{type:'boolean',short:'h'},'normalize-video':{type:'boolean'},whole:{type:'boolean'},fine:{type:'boolean'},person:{type:'boolean'},outside:{type:'boolean'}
 }});
 if(o.help)return usage;
 if(cmd==='providers')return providers;
 if(cmd==='take'&&dir&&!extra.length)return take(dir,o);
 if(!kinds.includes(o.kind)||extra.length)throw Error(usage);
 if(cmd==='fetch'&&dir)return {ok:true,item:await acquire(dir,o)};
 const batch=cmd==='batch',n=Number(batch?o.count:o.limit??8),prefix=o.prefix??'wall';
 if(!Number.isInteger(n)||n<1||n>100||(batch?(!dir||o.kind!=='image'||!/^[a-zA-Z0-9][\w.-]{0,110}$/.test(prefix)):cmd!=='search'||dir))throw Error(usage);
 if(batch)local(dir,'.','dir');
 const own=!batch&&!o.outside&&await module('search',{kind:o.kind,query:o.query,limit:n});
 if(own){
  console.error(own.say);const rows=own.rows.map((x,i)=>({no:i+1,...x}));
  if(o.sheet){await pictureSheet(own.pics,o.sheet);fs.writeFileSync(o.sheet+'.json',JSON.stringify(rows,null,1));console.error('候选图 '+o.sheet)}
  return rows;
 }
 const items=[],seen=new Set(),thumbs=[];
 if(o.sheet&&(batch||!['image','video'].includes(o.kind)))throw Error('--sheet 只用在 search 图片或视频');
 for(const q of batch||!['image','video'].includes(o.kind)?[o.query]:shorter(o.query)){
 if(q!==o.query)console.error('「'+o.query+'」没有，改搜「'+q+'」');
 for await(const {thumb,...x} of candidates({...o,query:q},batch?Math.min(100,n*3):n)){
  if(!batch){items.push(o.sheet?{no:items.length+1,...x,query:o.query}:x);thumbs.push({thumb})}
  else try{
   const item=await acquire(dir,{...x,id:prefix+'-'+String(items.length+1).padStart(3,'0'),url:x.downloadUrl,source:x.sourceUrl,'license-url':x.licenseUrl},seen);
   items.push({...item,provider:x.provider});
  }catch(e){console.error(x.id,e.message);if(e.code==='EEXIST'||e.message.includes('duplicate asset'))throw e}
  if(items.length===n)break;
 }
 if(items.length)break;
 }
 if(o.sheet&&items.length){await sheet(thumbs,o.sheet);fs.writeFileSync(o.sheet+'.json',JSON.stringify(items,null,1));console.error('候选图 '+o.sheet)}
 if(!batch&&!items.length)console.error('没有合适的。换个更常见的英文词再试一次，还没有就别找了，直接画、生成或自己拼');
 if(batch&&items.length<n)process.exitCode=1;
 return batch?{ok:items.length===n,items,requested:n}:items;
}
try{const result=await main();console.log(typeof result==='string'?result:JSON.stringify(result,null,2))}
catch(e){console.error(e.message);process.exitCode=1}
