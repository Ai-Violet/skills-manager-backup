// 白画布上的厚度。平时从正上方看，东西就是网页元素自己，影子只有贴着纸和拿起来两种；
// 镜头斜过来，才在上面一层透明画布里画立体的那一份，影子落回白纸，后面的虚掉。
// 它一直是原来那个元素：手拖、甩、放，镜头和动作，都继续认它，这里每一帧去问它在哪。
// 叠起来有多高自己算：后放的压在先放的上面，底下的抽走，上面的落下来。
import * as THREE from "/__kit__/vendor/three.module.min.js";
import { models, known, slab, texture, material, parts } from "/__kit__/real.js";
const { clamp, lerp } = window.OilKit.ease, dg = Math.PI / 180, U = .01, H = 1 / 240, soft = k => (k = clamp(k), k * k * (3 - 2 * k)), seg = (t, a, d) => clamp((t - a) / Math.max(1e-6, d));
const halton = (i, b) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b) } return r };
const cast = o => { o.traverse(m => { if (m.isMesh) m.castShadow = m.receiveShadow = true }); return o };

// ── 拍摄：一帧拍很多次再平均，软影和抗锯齿从这里来。没有影子的地方完全透明，底下还是网页的纯白
function camera(canvas) {
  const W = Math.round(innerWidth * devicePixelRatio), Hh = Math.round(innerHeight * devicePixelRatio), small = Math.max(W, Hh) < 1500, N = +(new URLSearchParams(location.search).get("samples") || (small ? 20 : 72));
  const r = new THREE.WebGLRenderer({ canvas, alpha: true, premultipliedAlpha: true, antialias: false, preserveDrawingBuffer: true, powerPreference: "high-performance" }); r.setPixelRatio(1); r.setSize(W, Hh, false); r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.toneMapping = THREE.NoToneMapping;
  const target = (type, depthBuffer) => new THREE.WebGLRenderTarget(W, Hh, { type, depthBuffer, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }), one = target(THREE.HalfFloatType, true), sum = target(THREE.FloatType, false), flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const pass = (fs, from, more) => { const m = new THREE.ShaderMaterial({ vertexShader: "varying vec2 u;void main(){u=uv;gl_Position=vec4(position.xy,0.,1.);}", fragmentShader: "varying vec2 u;uniform sampler2D a;" + fs, uniforms: { a: { value: from.texture } }, depthTest: false, depthWrite: false, ...more }), s = new THREE.Scene(), p = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), m); p.frustumCulled = false; s.add(p); return s }, F = THREE.OneFactor;
  const add = pass(`void main(){vec4 c=texture2D(a,u);gl_FragColor=vec4(min(c.rgb,vec3(4.)),c.a)*${(1 / N).toFixed(6)};}`, one, { blending: THREE.CustomBlending, blendSrc: F, blendDst: F, blendSrcAlpha: F, blendDstAlpha: F, transparent: true });
  const show = pass(`float h(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
    void main(){vec4 s=texture2D(a,u);float k=clamp(s.a,0.,1.);if(k<.0015){gl_FragColor=vec4(0.);return;}vec3 c=s.rgb/k,e=vec3(.8);c=mix(c,e+(1.-e)*(1.-exp(-(c-e)/(1.-e))),step(e,c));
    c=mix(c*12.92,1.055*pow(max(c,1e-5),vec3(1./2.4))-.055,step(.0031308,c));k=clamp(k+(h(gl_FragCoord.xy)-.5)*.006*step(k,.995),0.,1.);gl_FragColor=vec4(clamp(c,0.,1.)*k,k);}`, sum, { blending: THREE.NoBlending });
  const scene = new THREE.Scene(); scene.matrixWorldAutoUpdate = false; const key = new THREE.DirectionalLight(0xfffaf2, 2.2), sky = new THREE.DirectionalLight(0xf2f5ff, .95), V = new THREE.Vector3();
  for (const l of [key, sky]) { l.castShadow = true; l.shadow.mapSize.setScalar(small ? 1536 : 2560); l.shadow.camera.near = 1; l.shadow.camera.far = 70; l.shadow.bias = -.0006; l.shadow.normalBias = .008; l.shadow.radius = 4; scene.add(l, l.target) } scene.add(new THREE.AmbientLight(0xffffff, 1.05));
  // 四周是白棚，只给会反光的材质看
  { const s = new THREE.Scene(); s.background = new THREE.Color(.5, .5, .52); for (const [x, y, z, w, h, i] of [[-4, 5, 6, 5, 3, 6], [6, 1, 5, 1.6, 6, 2.6], [0, -7, 3, 9, 2, .2]]) { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(i, i, i), side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); s.add(m) } scene.environment = new THREE.PMREMGenerator(r).fromScene(s, .02).texture; scene.environmentIntensity = .35 }
  const lit = { value: 1 }, dark = { value: .3 }, eye = { value: new THREE.Vector3() }, ground = new THREE.Mesh(new THREE.PlaneGeometry(600, 600), new THREE.MeshLambertMaterial({ color: 0xffffff, blending: THREE.NoBlending })); ground.receiveShadow = true; ground.material.envMapIntensity = 0;
  ground.material.onBeforeCompile = s => { s.uniforms.lit = lit; s.uniforms.dark = dark; s.uniforms.eye = eye; s.vertexShader = s.vertexShader.replace("void main() {", "varying vec2 land;void main() {land=position.xy;"); s.fragmentShader = s.fragmentShader.replace("void main() {", "varying vec2 land;uniform vec3 eye;uniform float lit,dark;void main() {").replace("#include <opaque_fragment>", "float k=clamp(1.-dot(reflectedLight.directDiffuse,vec3(.3333))/lit,0.,1.)*dark;vec2 g=(fract(land/.4)-.5)*.4;float d=step(length(g),.0145)*(1.-smoothstep(9.,24.,distance(land,eye.xy)));gl_FragColor=vec4(vec3(.012,.026,.075)*k+(1.-k)*d*vec3(.694,.73,.783),k+(1.-k)*d);").replace("#include <colorspace_fragment>", "").replace("#include <tonemapping_fragment>", "") }; scene.add(ground);
  const pts = [...Array(N)].map((_, i) => [2, 3, 5, 7, 11].map(b => halton(i + 1, b)));
  // 正上方时灯也靠近正上方，影子短；斜过来灯转到前面，侧面不发灰，影子落到后面
  const TOP = [-.24, .34, 1.15], SIDE = [-.5, -.42, .8];
  return { scene, W, H: Hh, N, aniso: r.capabilities.getMaxAnisotropy(),
    // 只拍一样东西的正面，平时贴在白板上用。盖子会开，所以每次按它此刻多大来取景
    portrait(o) {
      for (const g of [o.hold, o.turn, o.body]) { g.position.set(0, 0, 0); g.rotation.set(0, 0, 0); g.scale.setScalar(1) } o.hold.updateMatrixWorld(true);
      const b = new THREE.Box3().setFromObject(o.hold, true), q = b.getCenter(new THREE.Vector3()), w = (b.max.x - b.min.x) * 1.08, h = (b.max.y - b.min.y) * 1.08, v = Math.max(w, h * W / Hh) * 1.02, c = new THREE.PerspectiveCamera(5, W / Hh, 1, 900), seen = scene.children.map(n => n.visible);
      c.position.set(q.x, q.y, v * Hh / W / 2 / Math.tan(2.5 * dg)); c.updateMatrixWorld(true); for (const n of scene.children) if (n.isGroup || n === ground) n.visible = n === o.hold;
      this.shoot({ cam: c, to: new THREE.Vector3(q.x, q.y, 0), span: Math.max(w, h) * 1.4, turn: 0, lens: 0 }, () => {}); scene.children.forEach((n, i) => n.visible = seen[i]);
      const k = W / v, p = o.sprite ??= document.createElement("canvas"); p.width = Math.round(w * k); p.height = Math.round(h * k); p.getContext("2d").drawImage(r.domElement, (W - w * k) / 2, (Hh - h * k) / 2, w * k, h * k, 0, 0, p.width, p.height);
      p.style.cssText = `position:absolute;left:${o.el.offsetWidth / 2 + (q.x - w / 2) / U}px;top:${o.el.offsetHeight / 2 - (q.y + h / 2) / U}px;width:${w / U}px;height:${h / U}px`; if (!p.isConnected) o.el.append(p) },
    shoot(L, pose) {
      const c = L.cam, P0 = c.projectionMatrix.clone(), R = Math.min(26, Math.max(7, L.span * .75)), from = TOP.map((v, i) => lerp(v, SIDE[i], L.turn));
      const set = (l, v) => { l.target.position.set(L.to.x, L.to.y, 0); l.position.copy(l.target.position).addScaledVector(v, 34); const s = l.shadow.camera; if (s.right !== R) { s.left = s.bottom = -R; s.right = s.top = R; s.updateProjectionMatrix() } return v.z * l.intensity * (l.color.r + l.color.g + l.color.b) / 3 };
      dark.value = lerp(.2, .34, L.turn); eye.value.copy(L.to); const X0 = new THREE.Vector3().setFromMatrixColumn(c.matrixWorld, 0), Y0 = new THREE.Vector3().setFromMatrixColumn(c.matrixWorld, 1), at0 = c.position.clone(), far = L.focus ?? 1, off = new THREE.Vector3(); r.setRenderTarget(sum); r.setClearColor(0, 0); r.clear();
      for (let i = 0; i < N; i++) {
        const p = pts[i], a = p[2] * 6.2832, e = Math.sqrt(p[4]) * .9; 
        // 景深：机器在镜头口径里挪一点，对焦的那一层不动，后面的就虚了
        const j = i * 29 % N, la = (j * 2.399963) % 6.2832, lr = Math.sqrt((j + .5) / N) * (L.lens || 0) * far, dx = Math.cos(la) * lr, dy = Math.sin(la) * lr; off.copy(X0).multiplyScalar(dx).addScaledVector(Y0, dy); c.position.copy(at0).add(off); c.updateMatrixWorld(true); pose((i + .5) / N * 2 - 1, off, far, at0);
        c.projectionMatrix.copy(P0); c.projectionMatrix.elements[8] += (p[0] - .5) * 2 / W - P0.elements[0] * dx / far; c.projectionMatrix.elements[9] += (p[1] - .5) * 2 / Hh - P0.elements[5] * dy / far; c.projectionMatrixInverse.copy(c.projectionMatrix).invert();
        lit.value = (set(key, V.set(from[0] + (p[4] - .5) * .24, from[1] + (p[3] - .5) * .24, from[2]).normalize()) + set(sky, V.set(Math.cos(a) * e, Math.sin(a) * e, Math.sqrt(1 - e * e)))) / Math.PI;
        for (const l of [key, sky]) { l.updateMatrixWorld(true); l.target.updateMatrixWorld(true) } r.setRenderTarget(one); r.setClearColor(0, 0); r.autoClear = true; r.render(scene, c); r.setRenderTarget(sum); r.autoClear = false; r.render(add, flat);
      }
      c.projectionMatrix.copy(P0); c.position.copy(at0); c.updateMatrixWorld(true); r.setRenderTarget(null); r.autoClear = true; r.render(show, flat);
    } };
}

// ── 把元素现在的样子画成正面：底色、边框、圆角、图片、文字，照它自己的 CSS
const inks = new Map();
// 里面的 SVG 要先变成图。画过的马上就有，第一次要等一下
function svgImage(n) { const c = n.cloneNode(true), b = n.getBoundingClientRect(); c.setAttribute("xmlns", "http://www.w3.org/2000/svg"); c.setAttribute("width", b.width * 3); c.setAttribute("height", b.height * 3); const s = c.outerHTML; let one = inks.get(s); if (!one) { const im = new Image(); im.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(s); inks.set(s, one = { v: null }); one.wait = im.decode().then(() => { one.v = im }) } return one }
function face(el, host, scale) {
  const w = el.offsetWidth, h = el.offsetHeight, copy = window.OilKit.acting.freeze(el), c = document.createElement("canvas"), g = c.getContext("2d"), k = Math.min(scale, 4096 / Math.max(w, h)); copy.classList.remove("oil-thick"); copy.style.opacity = 1; host.append(copy);
  c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k)); g.scale(k, k); g.fillStyle = "#fff"; g.fillRect(0, 0, w, h); const edge = getComputedStyle(copy).borderTopLeftRadius, jobs = [], O = copy.getBoundingClientRect(), wait = [];
  (function walk(n, op) {
    const s = getComputedStyle(n); if (s.display === "none") return; op *= +s.opacity; const b = n.getBoundingClientRect(), x = b.left - O.left, y = b.top - O.top, r = n === copy ? 0 : Math.min(parseFloat(s.borderTopLeftRadius) || 0, b.width / 2, b.height / 2), box = q => { q.beginPath(); q.roundRect(x, y, b.width, b.height, r) };
    if (s.visibility !== "hidden") {
      if (!/transparent|, 0\)$/.test(s.backgroundColor)) jobs.push(() => { g.globalAlpha = op; g.fillStyle = s.backgroundColor; box(g); g.fill() });
      const line = parseFloat(s.borderTopWidth); if (line && s.borderTopStyle !== "none") jobs.push(() => { g.globalAlpha = op; g.strokeStyle = s.borderTopColor; g.lineWidth = line; g.beginPath(); g.roundRect(x + line / 2, y + line / 2, b.width - line, b.height - line, Math.max(0, r - line / 2)); g.stroke() });
      const image = im => jobs.push(() => { const q = im.v ?? im; if (!q.width) return; const a = q.naturalWidth || q.videoWidth || q.width, d = q.naturalHeight || q.videoHeight || q.height; if (!a) return; const m = s.objectFit === "cover" ? Math.max(b.width / a, b.height / d) : s.objectFit === "contain" ? Math.min(b.width / a, b.height / d) : 0, W = m ? a * m : b.width, D = m ? d * m : b.height; g.save(); g.globalAlpha = op; box(g); g.clip(); g.drawImage(q, x + (b.width - W) / 2, y + (b.height - D) / 2, W, D); g.restore() });
      if (/^(img|canvas|video)$/.test(n.localName)) image(n); if (n.localName === "svg") { const one = svgImage(n); if (!one.v) wait.push(one.wait); image(one); return }
      for (const q of n.childNodes) if (q.nodeType === 3 && q.data.trim()) {
        const range = document.createRange(), rows = []; let i = 0; for (const ch of q.data) { range.setStart(q, i); range.setEnd(q, i += ch.length); const b = range.getClientRects()[0]; if (!b?.width) continue; const last = rows.at(-1); if (last && Math.abs(last.b.top - b.top) < b.height / 2) last.s += ch; else rows.push({ s: ch, b }) }
        for (const { s: str, b } of rows) jobs.push(() => { g.globalAlpha = op; g.font = `${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`; g.letterSpacing = s.letterSpacing === "normal" ? "0px" : s.letterSpacing; g.fillStyle = s.color; g.textBaseline = "alphabetic"; const m = g.measureText(str); g.fillText(str, b.left - O.left, b.top - O.top + b.height * m.fontBoundingBoxAscent / (m.fontBoundingBoxAscent + m.fontBoundingBoxDescent)) }) }
    }
    for (const q of n.children) walk(q, op) })(copy, 1);
  const paint = () => { for (const j of jobs) j(); const rr = parseFloat(edge) || 0; g.globalAlpha = 1; g.strokeStyle = "rgba(18,38,84,.17)"; g.lineWidth = 2.4; g.beginPath(); g.roundRect(2, 2, w - 4, h - 4, Math.max(0, rr - 2)); g.stroke(); copy.remove(); return c }; return wait.length ? Promise.all(wait).then(paint) : paint();
}

export async function depth(paper, { quality = 2 } = {}) {
  if (paper.thick) return paper.thick.api; if (!paper?.thicken) throw Error("S.depth 的参数是 S.sheet 给的画布"); await document.fonts?.ready;
  const canvas = document.createElement("canvas"); canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:40"; canvas.dataset.canvasBackground = ""; document.body.append(canvas);
  const css = document.createElement("style"); css.textContent = ".oil-thick{opacity:0!important}"; document.head.append(css);
  const bench = document.createElement("div"); bench.dataset.oilSoft = "1"; bench.setAttribute("aria-hidden", "true"); bench.style.cssText = "position:absolute;left:0;top:0;width:0;height:0;overflow:hidden;clip-path:inset(50%);pointer-events:none"; document.body.append(bench);
  const film = camera(canvas), { scene } = film, things = [], byEl = new Map(), recs = [], cam0 = new THREE.PerspectiveCamera(20, film.W / film.H, 1, 200); let place = null, planning = false, planned = "", last = "", drawn = 0, wasFlat = null;
  const { back, scale: f, W, H: Tall } = paper.thicken({ bends: t => (paper.raw(t)?.pitch ?? 0) >= .05, out: (p, t) => at([...p, 0], t), into: (p, t) => under(p, t), draw });
  // 斜过来时点阵也躺在纸面上，和屏幕上那层是同一张格子
  const dots = back.dataset.oilDots === "true" && document.createElement("div"); if (dots) { dots.dataset.oilSoft = "1"; dots.style.cssText = "position:absolute;left:0;top:0;width:9600px;height:9600px;z-index:-1;visibility:hidden"; dots.innerHTML = `<svg width="9600" height="9600"><defs><pattern id="oil-lying" patternUnits="userSpaceOnUse" width="40" height="40"><circle cx="20" cy="20" r="1.4" fill="#D9DEE5"/></pattern><radialGradient id="oil-far"><stop offset=".3" stop-color="#fff"/><stop offset=".8" stop-color="#000"/></radialGradient><mask id="oil-fade"><rect width="9600" height="9600" fill="url(#oil-far)"/></mask></defs><rect width="9600" height="9600" fill="url(#oil-lying)" mask="url(#oil-fade)"/></svg>`; paper.el.prepend(dots) }

  // ── 镜头。正上方几乎没有透视，和平面白板一样；斜过来才有
  const seen = new WeakMap(), look = t => { const v = paper.raw(t); if (!v) return aim(t); let l = seen.get(v); if (!l) seen.set(v, l = aim(t)); return l };
  function aim(t) {
    const v = paper.raw(t), a = paper.view(t), w = v ? v.W : W / a.z, p = clamp(v?.pitch ?? 0, 0, 80), pr = p * dg, y = (v?.yaw ?? 0) * dg * soft(p / 30), fov = lerp(5, 26, soft(p / 45)), D = w * U * (film.H / film.W) / 2 / Math.tan(fov / 2 * dg), to = new THREE.Vector3((a.x + W / 2) * U, -(a.y + Tall / 2) * U, (v?.z ?? 0) * U * Math.min(1, p / 20));
    const c = cam0.clone(); c.fov = fov; c.near = Math.max(.3, D - 40); c.far = D + 110; c.position.set(Math.sin(pr) * Math.sin(y), -Math.sin(pr) * Math.cos(y), Math.cos(pr)).multiplyScalar(D).add(to); c.up.set(-Math.cos(pr) * Math.sin(y), Math.cos(pr) * Math.cos(y), Math.sin(pr)); c.lookAt(to); c.updateProjectionMatrix(); c.updateMatrixWorld(true);
    return { cam: c, to, span: w * U * Math.max(1, film.H / film.W), turn: soft(p / 45), rise: Math.max(.015, soft((p - 2) / 13)), show: soft((p - .05) / 5), lens: .04 * soft(p / 40), flat: p < .05, M: new THREE.Matrix4().multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse).elements };
  }
  // 纸面坐标加高度，落在屏幕哪里
  const at = ([x, y, z = 0], t) => { const m = look(t).M, X = x * U, Y = -y * U, Z = z * U * look(t).rise, w = m[3] * X + m[7] * Y + m[11] * Z + m[15]; return [((m[0] * X + m[4] * Y + m[8] * Z + m[12]) / w * .5 + .5) * innerWidth, (.5 - (m[1] * X + m[5] * Y + m[9] * Z + m[13]) / w * .5) * innerHeight] };
  const onto = m => { const a = innerWidth / 2, b = innerHeight / 2, col = (i, s) => [a * s * (m[i] + m[i + 3]), b * s * (m[i + 3] - m[i + 1]), s * m[i + 3]]; return [col(0, U), col(4, -U), col(12, 1)] };
  const under = ([x, y], t) => { const [a, b, c] = onto(look(t).M), v = new THREE.Vector3(x, y, 1).applyMatrix3(new THREE.Matrix3().set(a[0], b[0], c[0], a[1], b[1], c[1], a[2], b[2], c[2]).invert()); return [v.x / v.z, v.y / v.z] };

  // ── 它现在在哪：把一路上的 CSS 位移、旋转、缩放乘起来。拖着走的时候看那份拷贝
  const px = (v, full) => /%$/.test(v) ? parseFloat(v) / 100 * full : parseFloat(v) || 0;
  function read(o) {
    let n = null; for (const e of o.nodes) if (getComputedStyle(e).visibility !== "hidden" && (!n || e !== o.el)) n = e; const p = o.p; if (!n || p && p.o <= .004) return null; let m = new DOMMatrix();
    for (let e = n; e && e !== paper.el; e = e.offsetParent) { const s = getComputedStyle(e), w = e.offsetWidth, h = e.offsetHeight, own = new DOMMatrix().translateSelf(e.offsetLeft, e.offsetTop); const flat = e.__plain ?? s.transform; if (flat !== "none" && flat !== "" || s.translate !== "none" || s.rotate !== "none" || s.scale !== "none") { const [ox, oy] = s.transformOrigin.split(" ").map(parseFloat), [tx = 0, ty = 0] = s.translate === "none" ? [] : s.translate.split(" "), [sx = 1, sy = sx] = s.scale === "none" || e.__puff && e.style.scale === e.__puff ? [] : s.scale.split(" ").map(Number); own.translateSelf(ox + px(tx, w), oy + px(ty, h)); if (s.rotate !== "none") own.rotateSelf(parseFloat(s.rotate)); own.scaleSelf(sx, sy); if (flat !== "none" && flat) own.multiplySelf(new DOMMatrix(flat)); own.translateSelf(-ox, -oy) } m = own.multiply(m) }
    const c = m.transformPoint(new DOMPoint(n.offsetWidth / 2, n.offsetHeight / 2)), k = Math.hypot(m.a, m.b), rz = Math.atan2(m.b, m.a); return { x: c.x, y: c.y, z: p?.z ?? 0, rx: p?.rx ?? 0, ry: p?.ry ?? 0, rz, sx: k, sy: (m.a * m.d - m.b * m.c) / (k || 1), hinge: p?.hinge ?? null };
  }
  const go = q => { place?.(q); paper.play(q) };

  // ── 叠多高。按先后把每一次放下、拿走走一遍：压着谁就站在谁上面
  const foot = o => { const s = read(o) ?? o.seen; if (!s) return null; o.seen = s; const w = o.el.offsetWidth * Math.abs(s.sx || 1), h = o.el.offsetHeight * Math.abs(s.sy || 1); return { x0: s.x - w / 2, x1: s.x + w / 2, y0: s.y - h / 2, y1: s.y + h / 2, a: w * h } };
  const over = (a, b, k = .08) => !!a && !!b && Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0)) > k * Math.min(a.a, b.a);
  const COMES = ["flip", "grow", "draw", "stack", "drop", "put", "from"], GO = { move: .72, stack: .3, drop: .44, draw: .5, flip: .5, grow: .37 };
  function trips() {
    const list = recs.map(r => ({ ...r, land: r.out?.land })); for (const a of paper.film?.acts ?? []) { const o = byEl.get(a.key); if (!o || a.kind === "split") continue; list.push(a.kind === "leave" ? { o, kind: "leave", at: a.at } : { o, kind: a.kind, at: a.at - (a.opts.go ? a.opts.go + .17 : GO[a.kind] ?? .4), land: a.at, under: a.opts.under, film: true }) }
    return list.sort((a, b) => a.at - b.at);
  }
  function plan() {
    if (planning) return false; const list = trips(), sign = things.length + "|" + list.map(r => r.o.k + r.kind + r.at.toFixed(3) + (r.land ?? 0).toFixed(3)).join() + document.fonts.status + [...document.images].every(i => i.complete) + !!place; if (sign === planned) return false; planned = sign; planning = true;
    try {
      const first = new Map(); for (const r of list) if (!first.has(r.o)) first.set(r.o, r); for (const o of things) { o.keys = []; o.z = 0; o.seen = o.foot = null } const has = o => !first.has(o) || !COMES.includes(first.get(o).kind);
      go(0); let pile = things.filter(has); for (const o of pile) o.foot = foot(o);
      const levels = () => { const z = new Map(); for (const [i, o] of pile.entries()) z.set(o, pile.slice(0, i).reduce((m, b) => over(o.foot, b.foot) ? Math.max(m, z.get(b) + b.d) : m, 0)); return z };
      for (const [o, z] of levels()) { o.z = z; o.keys.push({ how: "set", t0: -1e9, z1: z }) }
      // 离开和放下各是一件事，按时间先后处理
      const q = list.flatMap(r => [{ t: r.at, r, out: true }, ...(r.land === undefined ? [] : [{ t: r.land, r }])]).sort((a, b) => a.t - b.t || !!a.out - !!b.out);
      for (const e of q) { const { r } = e, o = r.o;
        if (e.out) { r.z0 = o.z; r.first = !pile.includes(o); const i = pile.indexOf(o); if (i < 0) continue; if (r.land === undefined) o.keys.push({ how: "off", t0: r.at }); const above = pile.slice(i + 1).filter(b => over(b.foot, o.foot)); r.held = above.length > 0; pile.splice(i, 1); const was = new Map(pile.map(b => [b, b.z])), now = levels(); let free = r.at + .2;
          if (r.held) { const end = r.land ?? r.at + 1; free = end; for (let n = 1; n <= 24; n++) { const s = lerp(r.at, end, n / 24); go(s); if (!above.some(b => over(b.foot, foot(o), .42))) { free = s; break } } }
          for (const [b, z] of now) if (Math.abs(z - was.get(b)) > .01) { b.z = z; b.keys.push({ how: z < was.get(b) ? "fall" : "rise", t0: free, z0: was.get(b), z1: z }) } continue }
        go(r.land); o.foot = foot(o); const to = r.under && byEl.get(r.under), i = to ? pile.indexOf(to) : -1; if (r.under && i < 0) throw Error("under 要写一样已经放在画布上的、有厚度的东西"); i < 0 ? pile.push(o) : pile.splice(i, 0, o);
        const was = new Map(pile.map(b => [b, b.z])), now = levels(), z = now.get(o); let top = 0; const slide = i >= 0 || r.held;
        if (!slide && !r.first) for (let n = 1; n < 12; n++) { go(lerp(r.at, r.land, n / 12)); const p = foot(o); for (const b of pile) if (b !== o && over(p, b.foot, .02)) top = Math.max(top, now.get(b) + b.d) }
        const from = r.first ? z : r.z0; o.z = z; o.keys.push({ how: slide ? "slide" : "fly", t0: r.at, t1: r.land, z0: i >= 0 && r.first ? z : from, z1: z, lift: slide || r.film ? 0 : 150, air: slide ? 0 : r.film ? .75 : 1, first: r.first, over: Math.max(0, top + 14 - Math.max(from, z)), dent: !slide && !r.film });
        for (const [b, z] of now) if (b !== o && Math.abs(z - was.get(b)) > .01) { b.z = z; b.keys.push({ how: "rise", t0: r.land - .24, z0: was.get(b), z1: z }) }
        if (!slide && !r.film) for (const b of pile) if (b !== o && over(b.foot, o.foot)) b.keys.push({ how: "dent", t0: r.land }) }
      for (const o of things) o.keys.sort((a, b) => a.t0 - b.t0); return true;
    } finally { planning = false }
  }
  // 这一刻底面有多高、被带着晃多少
  function rest(o, q) {
    let z = 0, x = 0; for (const k of o.keys ?? []) { if (q < k.t0) break; const s = q - k.t0;
      if (k.how === "off") continue; if (k.how === "set") z = k.z1;
      else if (k.how === "fall") { const T = Math.max(.1, Math.sqrt(k.z0 - k.z1) * .03), u = clamp(s / T), e = s - T; z = lerp(k.z0, k.z1, u * u) + (e > 0 ? Math.min(6, (k.z0 - k.z1) * .3) * Math.exp(-11 * e) * Math.abs(Math.sin(20 * e)) : 0); x += k.z0 * .04 * Math.exp(-4.2 * s) * Math.sin(13 * s) }
      else if (k.how === "rise") { const u = clamp(s / .24); z = lerp(k.z0, k.z1, soft(u * 1.6)) + 26 * Math.sin(Math.PI * u) }
      else if (k.how === "dent") { if (s < .6) z *= 1 - .05 * Math.exp(-9 * s) * Math.sin(24 * s) }
      else { const u = seg(q, k.t0, k.t1 - k.t0), e = q - k.t1; z = lerp(k.z0, k.z1, k.z1 > k.z0 ? soft(u * 2.2) : soft(u * 2.2 - 1.2)) + (k.lift + k.over) * Math.sin(Math.PI * u); if (e > 0 && e < .6 && k.dent) z *= 1 - .05 * Math.exp(-9 * e) * Math.sin(24 * e) } }
    return { z, x };
  }
  // 离开纸面多少，0 是贴着，1 是拿在手里
  function air(o, q) { let a = soft((o.p?.z ?? 0) / 90); for (const k of o.keys ?? []) { if (k.how === "off" && q >= k.t0) a = Math.max(a, soft((q - k.t0) / .16)); if (k.air && q >= k.t0 && q < k.t1) { const u = seg(q, k.t0, k.t1 - k.t0); a = Math.max(a, k.air * (k.first ? 1 : soft(u * 4.5)) * (1 - soft((u - .62) / .38))) } } return a }
  const state = (o, q) => { const s = read(o); if (!s) return null; const r = rest(o, q); return { ...s, x: s.x + r.x, z: s.z + r.z } };

  // ── 摆过去、拍
  const set = (o, a, m, c, k, rise = 1) => { const s = m ?? a ?? c; o.hold.visible = !!s; if (!s) return; const e = k < 0 ? a ?? s : c ?? s, n = Math.abs(k), mix = p => lerp(s[p], e[p], n), h = s.hinge ?? [0, 0], w = o.el.offsetWidth * U / 2, d = o.el.offsetHeight * U / 2;
    o.hold.position.set(mix("x") * U, -mix("y") * U, Math.max(0, mix("z")) * U * rise); o.hold.rotation.set(0, 0, -mix("rz")); o.turn.position.set(h[0] * w, -h[1] * d, 0); o.turn.rotation.set(mix("rx") * dg, mix("ry") * dg, 0); o.body.position.set(-h[0] * w, h[1] * d, 0); o.hold.scale.set(Math.max(1e-4, mix("sx")), Math.max(1e-4, mix("sy")), Math.max(1e-4, Math.min(1, Math.max(mix("sx"), mix("sy")))) * (o.flat ? Math.max(.1, rise) : 1)) };
  const zoom = () => { const s = paper.film?.shots().map(v => W / paper.film.view(v.at).W) ?? [1]; return clamp(Math.max(...s) * f * devicePixelRatio, .8, 3.2) * quality / 2 };
  function repaint() {
    const jobs = []; for (const o of things) { if (!o.flat) continue; const s = says(o.el) + o.el.style.cssText.replace(/(?:^|;)\s*(?:transform[\w-]*|translate|rotate|scale|visibility|opacity|left|top|z-index|box-shadow|will-change)\s*:[^;]*/g, "") + o.el.className.replace(/oil-thick\S*/g, "") + (o.el.dataset.v ?? ""); if (s === o.sign) continue; o.sign = s; jobs.push(o) }
    if (!jobs.length) return null; const k = zoom(), wait = [];
    for (const o of jobs) { const id = o.sign + o.el.offsetWidth + "x" + o.el.offsetHeight, wear = c => { o.top.material.map = c; o.top.material.needsUpdate = true; o.v = (o.v ?? 0) + 1 }, make = c => { const q = texture(c); q.anisotropy = film.aniso; faces.set(id, q); return q }; if (faces.has(id)) { wear(faces.get(id)); continue } if (faces.size > 160) faces.clear(); const c = face(o.el, bench, k); if (c.then) wait.push(c.then(v => wear(make(v)))); else wear(make(c)) }
    return wait.length ? Promise.all(wait) : null;
  }
  const faces = new Map();
  // ── 平的时候：元素就是它自己，影子只有两种样子。贴着纸又浅又短，拿起来变大变软
  const INK = "18,38,84", mixs = (a, b, k) => +lerp(a, b, k).toFixed(3), says = e => e.innerHTML.replaceAll(' aria-hidden="true"', "");
  // 每一层是 [右, 下, 虚, 浓]：细边、贴身的、散开的
  const shade = (k, base) => [[0, 0, 0, mixs(.13, .07, k)], [0, mixs(2, 5, k), mixs(5, 12, k), mixs(.17, .08, k)], [mixs(0, 16, k), mixs(base ? 10 : 4, 52, k), mixs(base ? 18 : 9, 76, k), mixs(base ? .19 : .07, .25, k)]];
  function lay(t) {
    go(t); const now = []; for (const o of things) { const s = read(o); if (s) now.push({ o, s, a: air(o, t), z: rest(o, t).z, w: o.el.offsetWidth, h: o.el.offsetHeight, n: [...o.nodes].filter(e => getComputedStyle(e).visibility !== "hidden").at(-1) }) }
    for (const v of now) { const { o, s, a, z, w, h, n } = v; if (!n) continue;
      const higher = a ? [] : now.filter(b => b !== v && !b.a && b.z > z + .1), above = higher.filter(b => Math.abs(b.s.x - s.x) < w * .15 && Math.abs(b.s.y - s.y) < h * .15).length, base = z < .5;
      // 压在别的下面、本来就看不见的字，读屏和检查都跳过；露在外面的照查
      if (o.flat) { const hide = (e, on) => { if (on === !!e.__buried || !e.__buried && e.hasAttribute("aria-hidden")) return; e.__buried = on; on ? e.setAttribute("aria-hidden", "true") : e.removeAttribute("aria-hidden") }, under = (x, y) => higher.some(b => Math.abs(b.s.x - x) < b.w / 2 && Math.abs(b.s.y - y) < b.h / 2);
        hide(o.el, above > 0); for (const c of o.el.children) if (c.offsetParent === o.el) hide(c, under(s.x - w / 2 + c.offsetLeft + c.offsetWidth / 2, s.y - h / 2 + c.offsetTop + c.offsetHeight / 2)) }
      const top = String(10 + Math.round((z + (a ? 60 : 0)) * 4));
      if (n !== o.el) { n.parentElement.style.zIndex = top; n.style.opacity = 1;
        // 拎着的是一份拷贝，原件改了字它也要跟着改
        const text = says(o.el); if (o.flat && n.__says !== text) { n.__says = text; const was = o.el.style.visibility; o.el.style.visibility = "visible"; const c = window.OilKit.acting.freeze(o.el); o.el.style.visibility = was; n.replaceChildren(...c.childNodes) }
        if (o.sprite && n.__shot !== o.shot) { n.__shot = o.shot; const c = o.sprite.cloneNode(); c.getContext("2d").drawImage(o.sprite, 0, 0); n.replaceChildren(c) } }
      n.style.zIndex = top;
      // 埋得深的只留细边，几十张的影子叠起来会变成一圈黑
      if (o.flat) n.style.boxShadow = shade(a, base).slice(0, above > 2 && !base ? 1 : 3).map(([x, y, b, c], i) => `${x}px ${y}px ${b}px ${i ? 0 : 1.5}px rgba(${INK},${c})`).join();
      else for (const c of n === o.el ? [o.sprite] : n.children) if (c) c.style.filter = shade(a, true).map(([x, y, b, c], i) => `drop-shadow(${x}px ${y}px ${i ? b / 2 : 1.2}px rgba(${INK},${i ? c : .3}))`).join(" ");
      if (n !== o.el) continue;
      const puff = a ? (1 + .05 * a).toFixed(4) : ""; if (n.__puff || puff) { n.style.scale = puff; n.__puff = puff ? n.style.scale : "" }
      const p = o.p; if (p && (p.rx || p.ry)) { const [x, y] = [(p.hinge?.[0] ?? 0) * w / 2, (p.hinge?.[1] ?? 0) * h / 2]; n.__plain = n.style.transform; n.style.transform += ` perspective(${Math.round(W * 1.6)}px) translate(${x}px,${y}px) rotateX(${(-p.rx).toFixed(2)}deg) rotateY(${p.ry.toFixed(2)}deg) translate(${-x}px,${-y}px)`; n.style.backfaceVisibility = "hidden" } }
  }
  function draw(t) {
    if (!place) plan(); const L = look(t);
    back.style.visibility = L.flat ? "" : "hidden"; const thin = L.show < .999; if (dots) { dots.style.visibility = !L.flat && thin ? "" : "hidden"; dots.style.opacity = (1 - L.show).toFixed(3) }
    // 刚开始斜、快要放平的那几度，两种画法叠着换，看不出是哪一帧换的
    if (wasFlat !== thin) css.disabled = wasFlat = thin; canvas.style.visibility = L.flat ? "hidden" : ""; canvas.style.opacity = L.show.toFixed(3); if (L.flat) last = "";
    if (!L.flat) { const [a, b, c] = onto(L.M), w = c[2], n = v => +(v / w).toPrecision(9); paper.el.style.transform = `matrix3d(${[a[0], a[1], 0, a[2], b[0], b[1], 0, b[2]].map(n).join()},0,0,1,0,${[c[0], c[1]].map(n).join()},0,1)`; if (dots) { const snap = v => Math.round(v / 40) * 40 - 4800; dots.style.left = snap(L.to.x / U) + "px"; dots.style.top = snap(-L.to.y / U) + "px" } }
    if (window.__OIL_TRACK__ || window.__OIL_MEASURE_DOM__) { if (thin) lay(t); return } if (thin) { for (const o of things) if (!o.flat) { const how = o.how ? JSON.stringify(o.how(t)) : ""; if (o.sprite && !o.paint && how === o.shown) continue; if (o.how) o.bend(o.how(t)); o.paint?.(t); film.portrait(o); o.shot = (o.shot ?? 0) + 1; o.shown = how; last = "" } lay(t); if (L.flat) return } const wait = repaint(); return wait ? wait.then(() => shoot(t, L)) : shoot(t, L);
  }
  // 景深对着谁：斜着的那一镜在看的几样，和跟它们叠在一起的。看整张画布时谁都不虚
  function focus(t) {
    const on = v => { const m = new Map(); if (!v.keys) return null; const keys = new Set(v.keys.flatMap(k => byEl.has(k) ? [byEl.get(k)] : things.filter(o => k.contains?.(o.el)))); if (!keys.size) return null; const at = new Map(things.map(o => [o, foot(o)])); for (const o of things) if (keys.has(o) || [...keys].some(k => over(at.get(k), at.get(o)))) m.set(o, 1); return m };
    const vs = paper.film?.shots() ?? [], i = vs.findLastIndex(v => t >= v.at - v.take), now = vs[Math.max(0, i)], was = vs[i - 1]; if (!now) return null; if (!was?.pitch) return on(now); if (!now.pitch) return on(was);
    const a = on(was), b = on(now), k = soft((t - now.at + now.take) / Math.max(.01, now.take)); if (!a || !b) return k < .5 ? a : b; return new Map(things.map(o => [o, lerp(a.get(o) ?? 0, b.get(o) ?? 0, k)]))
  }
  function shoot(t, L) {
    const dir = new THREE.Vector3(), D0 = L.cam.position, M = new THREE.Matrix4(); L.cam.getWorldDirection(dir); go(t); const clear = focus(t), w = things.map(o => clear ? clear.get(o) ?? 0 : 1); if (!clear) L.lens = 0;
    { let f = 0, n = 0; things.forEach((o, i) => { const s = w[i] && state(o, t); if (s) { f += w[i] * new THREE.Vector3(s.x * U, -s.y * U, s.z * U * L.rise).sub(D0).dot(dir); n += w[i] } }); L.focus = n ? f / n : D0.distanceTo(L.to) }
    const all = q => { go(q); return things.map(o => state(o, q)) }, a = all(Math.max(0, t - H)), c = all(t + H), m = all(t), bent = things.map(o => o.how ? JSON.stringify(o.how(t)) : "").join(), now = JSON.stringify([L.M, a, m, c, things.map(o => o.v ?? 0)], (k, v) => typeof v === "number" ? +v.toFixed(4) : v) + bent;
    if (now === last) return; last = now; drawn++; for (const o of things) o.paint?.(t); film.shoot(L, (k, off, far, at0) => { things.forEach((o, i) => { set(o, a[i], m[i], c[i], k, L.rise); if (o.how) o.bend(o.how(t + k * H)) }); scene.updateMatrixWorld();
      // 要看的那几样顺着镜头推回去，整个都清楚，不只是对上焦的那一层
      if (L.lens) { const e = dir.dot(at0); things.forEach((o, i) => { if (!w[i] || !o.hold.visible) return; const [x, y, z] = [off.x * w[i], off.y * w[i], off.z * w[i]], q = 1 + e / far; M.set(1 - x * dir.x / far, -x * dir.y / far, -x * dir.z / far, x * q, -y * dir.x / far, 1 - y * dir.y / far, -y * dir.z / far, y * q, -z * dir.x / far, -z * dir.y / far, 1 - z * dir.z / far, z * q, 0, 0, 0, 1); o.hold.traverse(n => n.matrixWorld.premultiply(M)) }) } });
  }

  // ── 手和现成的动作：碰到有厚度的，记下什么时候拿起、放下，手跟到它的高度上
  const raise = (by, o) => new Proxy(by, { get: (h, k) => k !== "path" ? h[k] : list => h.path(list.map(b => typeof b.to !== "function" ? b : Object.create(b, { to: { value: q => { const s = b.to(q); return o.keys ? at([...paper.toPaper(s, q), rest(o, q).z + o.d], q) : s } } }))) });
  const middle = (e, el) => { let x = e.offsetWidth / 2 - el.offsetWidth / 2, y = e.offsetHeight / 2 - el.offsetHeight / 2; for (let n = e; n && n !== paper.el; n = n.offsetParent) { x += n.offsetLeft; y += n.offsetTop } return [x, y] };
  function dress(own) {
    for (const k of ["tow", "toss", "poke", "put"]) { const run = own[k]; own[k] = (what, o = {}) => { const list = [].concat(what), t = list.map(e => byEl.get(e?.el ?? e)); if (!t[0]) return run(what, o); if (list.length > 1) throw Error(`有厚度的东西一样一样来，${k} 分开写几句`);
      const it = t[0], { under, ...more } = o; if (k === "put" && o.soft || o.feel === "soft") throw Error("有厚度的东西不会弯，去掉 soft"); if (more.by) more.by = raise(more.by, it); if (k === "tow") { more.feel ??= "stiff"; const e = more.to?.el ?? more.to; if (e?.nodeType) { const [x, y] = middle(e, it.el); more.to = [x - (own.x ?? 0), y - (own.y ?? 0)] } }
      const out = run(it.el, more), big = it.el.offsetWidth * it.el.offsetHeight * it.d > 8e6, down = k === "tow" || k === "put" ? out.sounds?.at(-1) : null; if (down) Object.assign(down, { sample: big ? "wood-set" : "card-land", db: -11, pitchRate: big ? .8 : .95 }); if (k !== "poke") recs.push({ o: it, kind: k === "toss" ? "leave" : k === "tow" && o.from ? "from" : k, at: o.t ?? 0, out: k === "toss" ? null : out, under: under?.el ?? under }); return out } }
    return own;
  }
  dress(paper); const board = paper.board; paper.board = (...a) => dress(board(...a));

  function enter(el, object, d, more) {
    const k = things.length, hold = new THREE.Group(), turn = new THREE.Group(), body = new THREE.Group(); body.add(object); turn.add(body); hold.add(turn); hold.visible = false; scene.add(hold); el.classList.add("oil-thick", "oil-thick-" + k);
    const o = { k, el, hold, turn, body, d, nodes: paper.el.getElementsByClassName("oil-thick-" + k), ...more }; things.push(o); byEl.set(el, o); el.__oilAt = (rx, ry, t) => { const s = read(o) ?? { x: el.offsetLeft + el.offsetWidth / 2, y: el.offsetTop + el.offsetHeight / 2 }; return at([s.x + (rx - .5) * el.offsetWidth, s.y + (ry - .5) * el.offsetHeight, rest(o, t).z + d], t) }; return el;
  }
  const one = e => { const o = byEl.get(e?.el ?? e); if (!o) throw Error("这样东西还没有厚度，先 B.thick(元素) 或 B.model(…)"); return o };
  const api = { THREE, scene, material, parts, at,
    // 给白板上的元素加厚度，正面就是它现在的样子，改字改色照样跟着变。d 是多厚，edge 是侧边的颜色
    thick(what, { d = 12, edge } = {}) {
      const list = typeof what === "string" ? [...paper.el.querySelectorAll(what)] : [].concat(what?.length !== undefined && !what.nodeType ? [...what] : what).map(e => e?.el ?? e); if (!list.length) throw Error("B.thick 找不到「" + what + "」，它要在 paper.el 里面");
      for (const el of list) { if (!el?.nodeType || !paper.el.contains(el)) throw Error("B.thick 只认已经放进 paper.el 的元素"); if (byEl.has(el)) continue; const s = getComputedStyle(el), w = el.offsetWidth, h = el.offsetHeight; if (!w || !h) throw Error("B.thick 量不到它的大小，先写好宽和高"); if (/, 0\)$|transparent/.test(s.backgroundColor) && el.localName !== "img") el.style.backgroundColor = "#fff"; const r = Math.max(1, Math.min(parseFloat(s.borderTopLeftRadius) || 0, w / 2, h / 2)), base = new THREE.Color(/, 0\)$|transparent/.test(s.backgroundColor) ? "#fff" : s.backgroundColor);
        const side = new THREE.MeshStandardMaterial({ color: edge ?? base.clone(), roughness: .85, envMapIntensity: .6 }), g = new THREE.Group(), top = new THREE.Mesh(lid(w, h, r), new THREE.MeshLambertMaterial({ color: new THREE.Color().setScalar(base.r + base.g + base.b > 2.4 ? 1 : .83) })); top.receiveShadow = true; top.position.z = d * U + .0012; g.add(slab(w * U, h * U, d * U, r * U, side, Math.min(.014, d * U / 4)), top); enter(el, g, d, { flat: true, top }) }
      return typeof what === "string" || list.length > 1 ? list : list[0] },
    // 现成的立体物件，从上面看着它。x、y 是左上角，w 是多宽，都是纸面像素。返回的元素和别的一样拖、一样动
    async model(name, { x = 0, y = 0, w = 300, h, lie, ...o } = {}) { const k = known(name); if (!models.models[k]) throw Error("没有现成的「" + name + "」，自己建一个用 B.add(物体, {x, y})。有 " + Object.entries(models.names).filter(([n]) => models.models[n]).map(([, v]) => v[0]).join("、")); const g = models.model(k, { ...o, w: h ? undefined : w * U, h: h && h * U }); if (g.userData.stands && !lie) { const q = new THREE.Group(); g.rotation.x = Math.PI / 2; q.add(g); q.userData = g.userData; return api.add(q, { x, y }) } return api.add(g, { x, y }) },
    // 自己建的物体：一个单位是 100 个纸面像素，z 朝上。d 不写就自己量
    add(object, { x = 0, y = 0, d } = {}) { const g = new THREE.Group(), u = object.userData ?? {}; g.add(object); cast(object); g.updateMatrixWorld(true); const b = new THREE.Box3().setFromObject(g, true), el = document.createElement("div"); object.position.x -= (b.min.x + b.max.x) / 2; object.position.y -= (b.min.y + b.max.y) / 2; object.position.z -= b.min.z; el.style.cssText = `position:absolute;left:${x}px;top:${y}px;width:${((b.max.x - b.min.x) / U).toFixed(1)}px;height:${((b.max.y - b.min.y) / U).toFixed(1)}px`; paper.el.append(el); return enter(el, g, d ?? (b.max.z - b.min.z) / U, { bend: u.bend, paint: u.paint }) },
    // 会动的零件：B.bend(盒子, t => ({open:…}))
    bend(e, how) { const o = one(e); if (!o.bend) throw Error("这样东西没有会动的零件"); o.how = how; return api },
    // 这一刻它的上面有多高
    top: (e, t) => rest(one(e), t).z + one(e).d,
  };
  paper.thick = { api, has: e => byEl.has(e), plan, get planning() { return planning }, get drawn() { return drawn }, use: q => { place = q },
    // 镜头和动作那边交过来的姿势。平面内的写回元素，高低和翻转留在这里
    set(e, p) { e.__plain = undefined; const o = byEl.get(e), n = v => +v.toFixed(3); o.p = { ...p, z: p.z }; e.style.visibility = p.o <= .004 ? "hidden" : ""; e.style.transformOrigin = "50% 50%"; e.style.transform = p.x || p.y || p.rz || p.s * p.sx !== 1 || p.s * p.sy !== 1 ? `translate(${n(p.x)}px,${n(p.y)}px) rotate(${n(p.rz)}deg) scale(${n(p.s * p.sx)},${n(p.s * p.sy * (p.clip ? 1 - p.clip[2] : 1))})` : "" },
    // 斜着看时按它真的多高来取景
    frame(m, v, boxes, t) {
      if (planning || !v.pitch) return m; const a = v.pitch * dg, y = (v.yaw ?? 0) * dg * soft(v.pitch / 30), R = [Math.cos(y), Math.sin(y), 0], Q = [-Math.cos(a) * Math.sin(y), Math.cos(a) * Math.cos(y), Math.sin(a)], E = [Math.sin(a) * Math.sin(y), -Math.sin(a) * Math.cos(y), Math.cos(a)];
      const A = film.W / film.H, fill = v.fill === "cover" ? 1 : v.fill, [ox, oy] = v.offset ?? [0, 0], lens = 2 * Math.tan(lerp(5, 26, soft(v.pitch / 45)) / 2 * dg) * A;
      // 每个盒子仍取八个角、校正六轮。角点只写一次，投影时就地求边界，免去每轮几百个临时数组。
      const pts = new Float64Array(boxes.length * 24);
      let pos = 0, x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
      for (const [e, b] of boxes) {
        const o = byEl.get(e), base = o ? rest(o, t).z : 0;
        for (const i of [-1, 1]) for (const j of [-1, 1]) for (const z of [base, base + (o?.d ?? 0)]) {
          const x = b.x + i * b.w / 2, y = -(b.y + j * b.h / 2);
          pts[pos++] = x; pts[pos++] = y; pts[pos++] = z;
          x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); z0 = Math.min(z0, z); z1 = Math.max(z1, z);
        }
      }
      const c = [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2];
      let w = 0, far = Infinity;
      for (let n = 0; n < 6; n++) {
        let r0 = Infinity, r1 = -Infinity, u0 = Infinity, u1 = -Infinity;
        for (let i = 0; i < pos; i += 3) {
          const x = pts[i] - c[0], y = pts[i + 1] - c[1], z = pts[i + 2] - c[2];
          const k = 1 / Math.max(.3, 1 - (x * E[0] + y * E[1] + z * E[2]) / far);
          const r = (x * R[0] + y * R[1] + z * R[2]) * k, u = (x * Q[0] + y * Q[1] + z * Q[2]) * k;
          r0 = Math.min(r0, r); r1 = Math.max(r1, r); u0 = Math.min(u0, u); u1 = Math.max(u1, u);
        }
        w = Math.max(r1 - r0, (u1 - u0) * A) / fill; far = w / lens;
        if (n < 5) for (let i = 0; i < 3; i++) c[i] += R[i] * (r0 + r1) / 2 + Q[i] * (u0 + u1) / 2;
      }
      const at = c.map((n, i) => n - R[i] * ox * w + Q[i] * oy * w / A); return { ...m, x: at[0], y: -at[1], z: v.z ?? at[2], W: w } } };
  return api;
}
const lids = new Map();
function lid(w, h, r) { const id = [w, h, r].join(); if (lids.has(id)) return lids.get(id); const s = new THREE.Shape(), x = w * U / 2 - .012, y = h * U / 2 - .012, q = Math.max(.001, r * U - .012); s.moveTo(-x + q, -y); s.lineTo(x - q, -y); s.absarc(x - q, -y + q, q, -Math.PI / 2, 0); s.lineTo(x, y - q); s.absarc(x - q, y - q, q, 0, Math.PI / 2); s.lineTo(-x + q, y); s.absarc(-x + q, y - q, q, Math.PI / 2, Math.PI); s.lineTo(-x, -y + q); s.absarc(-x + q, -y + q, q, Math.PI, Math.PI * 1.5); const g = new THREE.ShapeGeometry(s, 16), p = g.attributes.position, uv = g.attributes.uv; for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / (w * U) + .5, p.getY(i) / (h * U) + .5); lids.set(id, g); return g }
