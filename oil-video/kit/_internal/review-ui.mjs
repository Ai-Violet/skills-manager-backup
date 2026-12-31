// The three review modes share the same player, comment editor, and copy flow.
const icon=d=>`<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
const tool=(id,title,d,label="")=>`<button id="${id}" title="${title}" aria-label="${title}">${icon(d)}${label}</button>`;
export const tab=(id,label,active=false)=>`<button class="tab" data-tab="${id}" aria-controls="tab-${id}" aria-pressed="${active}">${label}</button>`;
export const nav=(name,buttons)=>`<nav class="oil-tabs" aria-label="${name}"><i class="oil-cursor"></i>${buttons}</nav>`;
export const copyButton=`<button id="send" class="oil-btn primary">${icon("M9 9h11v11H9zM5 15H4V4h11v1")}<span>复制给 AI</span></button>`;
export const compose=(whole=false)=>`<form id="compose">
      <div><span>${icon("M4 4h16v13H9l-5 4Z")}<span id="label">写意见</span></span>${whole?'<button type="button" id="scope" aria-pressed="false" title="切换到整体意见">整片</button>':""}<button type="button" id="anchor" class="oil-time" title="回到这一帧"></button></div>
      <textarea id="comment" aria-label="写意见" rows="2" placeholder="这里想怎么改？"></textarea>
      <button id="cancel" type="button" hidden>取消</button>
      <button class="oil-btn primary" id="save" title="保存意见 · Enter" aria-label="保存意见" disabled>${icon("M12 20V4M5 11l7-7 7 7")}</button>
    </form>`;
export const messages=`<div role="status" class="oil-toast" id="toast" hidden><span></span><button hidden>撤销</button></div>
<dialog><p>请复制下面的意见</p><textarea id="fallback" readonly aria-label="给 AI 的意见"></textarea><button class="oil-btn">关闭</button></dialog>`;
export function player(title,source="",auxiliary=""){
  return `<div class="screen">
        <video id="mainVid" ${source} playsinline preload="auto" aria-label="${title}"></video>
        <div id="load" role="status">正在打开成片…</div>
      </div>
      <div class="deck">
        <div class="oil-scrub"><span id="ticks"></span><input id="progress" aria-label="播放位置" type="range" min="0" value="0" step="any" max="1"></div>
        <div class="oil-tools controls">
          <button id="btnPlay" class="primary" title="播放或暂停 · 空格" aria-label="播放">${icon("M6 4l13 8-13 8Z")}</button>
          ${tool("btnStepBack","上一帧 · ←","M5 5v14M19 5L8 12l11 7Z")}
          ${tool("btnStepFwd","下一帧 · →","M19 5v14M5 5l11 7-11 7Z")}
          <span class="oil-time" id="timecode"><b>00:00.00</b><span></span></span>
          <button id="btnSlow" aria-pressed="false" title="当前正常速度，点击慢放">1×</button>
          ${tool("btnLoop","循环","M16 2l4 4-4 4M20 6H8a5 5 0 0 0-5 5M8 22l-4-4 4-4m-4 4h12a5 5 0 0 0 5-5")}
          <div class="sound">${tool("volume","静音","M11 4L5 9H2v6h3l6 5zM15 8q4 4 0 8M18 5q7 7 0 14")}<label class="oil-pop"><input type="range" id="level" aria-label="播放音量" min="0" max="1" value="1" step=".01"></label></div>
          ${tool("full","全屏","M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6")}
        </div>
        ${auxiliary}
      </div>`;
}
