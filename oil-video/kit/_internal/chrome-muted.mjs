// Zero-dependency Headless Chrome CDP launcher with forced --mute-audio
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, win32 } from "node:path";
import { setTimeout as wait } from "node:timers/promises";

const windowsHelp = '请安装 Google Chrome 或 Microsoft Edge。若已安装，可在同一 PowerShell 窗口设置 $env:CHROME_PATH = "C:\\浏览器目录\\chrome.exe" 后重试，Edge 请填 msedge.exe 的完整路径。';

export function browserPath(platform = process.platform, env = process.env, exists = existsSync, own = true) {
  if (own && env.CHROME_PATH) return env.CHROME_PATH;
  if (platform === "darwin") return "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  if (platform !== "win32") return "google-chrome";
  // Names of variables have no case on Windows, and some tools hand them over in capitals.
  const named = Object.fromEntries(Object.entries(env).map(([k, v]) => [k.toLowerCase(), v]));
  const roots = new Set(["ProgramW6432", "ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"].map((k) => named[k.toLowerCase()]));
  for (const app of ["Google/Chrome/Application/chrome.exe", "Microsoft/Edge/Application/msedge.exe"]) {
    for (const root of roots) {
      if (!root || !win32.isAbsolute(root)) continue;
      const file = win32.join(root, app);
      if (exists(file)) return file;
    }
  }
  throw new Error("未找到浏览器。" + windowsHelp);
}

export async function launchMutedChrome(errors = [],{mediaChecks=false,reference=false,offlineFrames=false,patience}={}) {
  const networkErrors=[];
  const cdpTimeout = Number(process.env.OIL_VIDEO_CDP_TIMEOUT_MS || 30000);
  const exe = browserPath();
  const dir = await mkdtemp(join(tmpdir(), "oil-v2-cdp-"));

  const child = spawn(
    exe,
    [
      "--headless=new",
      // On headless Windows the D3D compositor can return a white surface
      // over live WebGL. Keep the GPU for drawing, read back in software.
      ...(process.platform==="win32"?["--disable-gpu-compositing"]:[]),
      // Frame-driven exports use the authored clock, not the display refresh
      // rate. Keep the real compositor, media waits and both refresh callbacks.
      ...(offlineFrames?["--disable-frame-rate-limit","--disable-gpu-vsync"]:[]),
      // Only a separate reference browser may opt in. Production captures
      // keep Chrome's normal renderer, including its native text rendering.
      ...(reference?["--disable-gpu-rasterization"]:[]),
      "--use-mock-keychain","--password-store=basic","--disable-sync",
      "--mute-audio",
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-background-networking",
      "--disable-extensions",
      "--hide-scrollbars",
      "--remote-debugging-port=0",
      "--user-data-dir=" + dir,
      "about:blank",
    ],
    { stdio: "ignore", windowsHide: true },
  );

  let socket;
  let stopped = false;
  let id = 0;
  const pending = new Map();
  const listeners = new Map();
  function on(method, handler) {
    if (!listeners.has(method)) listeners.set(method, new Set());
    const hooks = listeners.get(method);
    hooks.add(handler);
    return () => hooks.delete(handler);
  }
  const exited = new Promise((resolve) => {
    const end = () => {
      stopped = true;
      resolve();
    };
    child.once("error", end);
    child.once("exit", end);
  });

  async function close() {
    process.off("SIGINT", abort);
    process.off("SIGTERM", abort);
    try {
      if (socket?.readyState === 1) {
        socket.send(JSON.stringify({ method: "Browser.close", id: ++id }));
      } else if (!stopped) {
        child.kill();
      }
    } catch {}
    await Promise.race([exited, wait(3000, null, { ref: false })]);
    if (!stopped) {
      try { child.kill("SIGKILL"); } catch {}
      await exited;
    }
    await rm(dir, { force: true, recursive: true, maxRetries: 6 }).catch(() => {});
  }

  const abort = () => close().finally(() => process.exit(130));
  process.once("SIGINT", abort);
  process.once("SIGTERM", abort);

  function call(method, params = {}) {
    return new Promise((resolve, reject) => {
      const key = ++id;
      const timer = setTimeout(() => {
        pending.delete(key);
        reject(new Error("CDP timeout: " + method));
      }, patience ?? cdpTimeout);
      pending.set(key, (msg) => {
        clearTimeout(timer);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      });
      socket.send(JSON.stringify({ id: key, method, params }));
    });
  }

  try {
    let url;
    // A busy machine can need well over 10 s to start Chrome. A missing one exits at once.
    const deadline = Date.now() + cdpTimeout;
    while (!url && !stopped && Date.now() < deadline) {
      await wait(50);
      try {
        const port = (await readFile(join(dir, "DevToolsActivePort"), "utf8")).split("\n")[0].trim();
        const list = await (await fetch("http://127.0.0.1:" + port + "/json/list")).json();
        url = list.find((t) => t.type === "page")?.webSocketDebuggerUrl;
      } catch {}
    }
    if (!url) throw new Error(process.platform === "win32"
      ? `无法启动浏览器 ${exe}。${windowsHelp}`
      : "Chrome unavailable. Set CHROME_PATH.");

    socket = new WebSocket(url);
    await new Promise((resolve, reject) => {
      socket.onopen = resolve;
      socket.onerror = reject;
    });

    socket.onmessage = ({ data }) => {
      const msg = JSON.parse(data);
      const p = msg.params;
      if (listeners.has(msg.method)) for (const handler of listeners.get(msg.method)) handler(p);
      if (msg.id) {
        pending.get(msg.id)?.(msg);
        pending.delete(msg.id);
      }
      if (msg.method === "Runtime.exceptionThrown") {
        errors.push(p.exceptionDetails.exception?.description || p.exceptionDetails.text);
      }
      if (msg.method === "Runtime.consoleAPICalled" && ["error", "assert"].includes(p.type)) {
        errors.push(p.args.map((a) => a.value ?? a.description).join(" "));
      }
      if (msg.method === "Log.entryAdded" && p.entry.level === "error") {
        if(mediaChecks&&p.entry.source==="network"&&p.entry.url)networkErrors.push(p.entry);
        else errors.push(p.entry.text);
      }
    };

    await call("Runtime.enable");
    await call("Log.enable");
    await call("Page.enable");

    async function evaluate(expression) {
      const r = await call("Runtime.evaluate", {
        expression,
        returnByValue: true,
        awaitPromise: true,
      });
      if (r.exceptionDetails) {
        throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      }
      return r.result?.value;
    }

    async function flushNetwork(){
      if(!networkErrors.length)return;
      const handled=await evaluate("[...(window.__oilMediaFailures||[])]");
      for(const entry of networkErrors.splice(0)){
        if(!handled.includes(entry.url))errors.push(entry.text);
      }
    }
    return { call, evaluate, close, flushNetwork, on };
  } catch (err) {
    await close();
    throw err;
  }
}
