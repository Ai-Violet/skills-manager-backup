// 离线单页中的大文件按块写入。浏览器边读边释放文本，避免整部长片变成一个超长字符串。
import {closeSync,openSync,readSync,writeFileSync,renameSync,unlinkSync} from "node:fs";
import {extname} from "node:path";
const mime={mp4:"video/mp4",mov:"video/quicktime",m4v:"video/mp4",webm:"video/webm",wav:"audio/wav",mp3:"audio/mpeg",m4a:"audio/mp4",ogg:"audio/ogg",png:"image/png",webp:"image/webp",jpg:"image/jpeg",jpeg:"image/jpeg",avif:"image/avif",gif:"image/gif",svg:"image/svg+xml"};
function reader(){
  let parts=[];
  window.readMedia=(file,type)=>{
    const script=document.currentScript;
    if(!type){
      const block=script.previousElementSibling,data=block.textContent;
      const bytes=Uint8Array.fromBase64?Uint8Array.fromBase64(data):Uint8Array.from(atob(data),c=>c.charCodeAt(0));
      parts.push(new Blob([bytes]));block.remove();
    }else{
      const blob=new Blob(parts,{type}),url=URL.createObjectURL(blob);parts=[];
      document.querySelectorAll('[data-cover="'+file+'"]').forEach(el=>el.poster=url);
      document.querySelectorAll('[data-file="'+file+'"]').forEach(el=>{
        if(el.tagName==="A")el.href=url;
        else el.src=url;
      });
    }
    script.remove();
  };
}
export function embedMedia(out,html,files){
  const [top,tail]=html.split("<!--MEDIA-->");
  if(tail==null)throw Error("没有放媒体的位置");
  const tmp=out+"."+process.pid+".tmp",fd=openSync(tmp,"wx"),write=data=>writeFileSync(fd,data);
  try{
    try{
      write(top);
      if(files.length){
        write(`<script>(${reader})()</script>`);
        const buf=Buffer.allocUnsafe(1536*1024);
        for(const [index,path] of files.entries()){
          const input=openSync(path,"r");
          try{
            for(let n;(n=readSync(input,buf,0,buf.length,null));){
              write('<script type="application/octet-stream">'+buf.subarray(0,n).toString("base64")+'</script><script>readMedia()</script>');
            }
          }finally{closeSync(input)}
          const type=mime[extname(path).slice(1).toLowerCase()]??"application/octet-stream";
          write(`<script>readMedia(${index},"${type}")</script>`);
        }
        write("<script>delete window.readMedia</script>");
      }
      write(tail);
    }finally{closeSync(fd)}
    renameSync(tmp,out);
  }catch(error){try{unlinkSync(tmp)}catch{}throw error}
}
