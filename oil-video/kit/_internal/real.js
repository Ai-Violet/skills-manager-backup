// 实景：墙面、桌面、深色展台三种场地，一盏主灯，和纸、卡板、胶带、金属、透光片这些零件。
// 镜头和动作用 shots.js 的同一套写法：const R = await real({place:"wall"}); const F = OilKit.shots(R)
import * as THREE from "/__kit__/vendor/three.module.min.js";
import { makeModels } from "/__kit__/real-models.js";
export { THREE };
const { clamp } = window.OilKit.ease;
const halton = (i, b) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b) } return r };
export const rng = s => () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296 };
export const SANS = '"Alibaba PuHuiTi 3.0","PingFang SC","Microsoft YaHei",sans-serif', SERIF = '"Songti SC","SimSun",serif', HAND = '"Bradley Hand","Segoe Print",cursive';

// ── 拍摄：一帧拍很多次再平均，每次换一点时间、镜头、灯和子像素。动态模糊、景深、软影、抗锯齿都从这里来
class Film {
  constructor(canvas, { width, height, samples, fps = 60, shutter = .5, vignette = 1, clear = false, fov = 26 }) {
    Object.assign(this, { samples, fps, shutter, width, height });
    const r = this.r = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true, powerPreference: "high-performance" });
    r.setPixelRatio(1); r.setSize(width, height, false); r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.toneMapping = THREE.NoToneMapping;
    const o = { type: THREE.HalfFloatType, depthBuffer: true, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter };
    this.rt = new THREE.WebGLRenderTarget(width, height, o); this.acc = new THREE.WebGLRenderTarget(width, height, { ...o, type: THREE.FloatType, depthBuffer: false });
    this.cam = new THREE.PerspectiveCamera(fov, width / height, .02, 80); this.flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const quad = new THREE.PlaneGeometry(2, 2), mk = (fs, un, ex = {}) => { const m = new THREE.ShaderMaterial({ vertexShader: "varying vec2 u;void main(){u=uv;gl_Position=vec4(position.xy,0.,1.);}", fragmentShader: "varying vec2 u;" + fs, uniforms: un, depthTest: false, depthWrite: false, ...ex }), s = new THREE.Scene(), q = new THREE.Mesh(quad, m); q.frustumCulled = false; s.add(q); return { m, s } };
    this.add = mk("uniform sampler2D a;uniform float w;void main(){gl_FragColor=vec4(min(texture2D(a,u).rgb,vec3(6.))*w,1.);}", { a: { value: this.rt.texture }, w: { value: 1 / samples } }, { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, transparent: true });
    this.fin = mk(`uniform sampler2D a;uniform float seed,vig,soft;uniform sampler2D near,wide;
      float h(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
      // 选了光的场地：暗的地方提一点，太亮的彩色光往白里收，不会糊成一片荧光。真的全黑还是全黑
      vec3 ease(vec3 c){float l=dot(c,vec3(.2126,.7152,.0722));c*=mix(1.42,1.,smoothstep(0.,.2,l));float m=max(c.r,max(c.g,c.b)),n=min(c.r,min(c.g,c.b)),q=m>.68?.68+.32*(1.-exp(-(m-.68)/.32)):m;c*=q/max(m,1e-4);float s=(m-n)/max(m,1e-4),over=clamp((m-.68)/2.6,0.,1.);
      c=mix(c,vec3(q),over*.62);l=dot(c,vec3(.2126,.7152,.0722));return mix(c,vec3(l),.26*smoothstep(.3,.8,q)*smoothstep(.72,1.,s));}
      void main(){vec3 c=texture2D(a,u).rgb;vec3 k=vec3(.78);if(soft>.5){c+=texture2D(near,u).rgb*.5+texture2D(wide,u).rgb*.62;float l=dot(c,vec3(.2126,.7152,.0722));c=max(vec3(0.),mix(vec3(l),c,1.1));}c=soft>.5?ease(c):mix(c,k+(1.-k)*(1.-exp(-(c-k)/(1.-k))),step(k,c));
      vec2 q=u-.5;c*=1.-vig*dot(q,q)*.42;c=mix(c*12.92,1.055*pow(max(c,1e-5),vec3(1./2.4))-.055,step(.0031308,c));
      c+=(h(gl_FragCoord.xy+seed)-.5)*.008;gl_FragColor=vec4(c,1.);}`, { a: { value: this.acc.texture }, seed: { value: 0 }, vig: { value: vignette }, soft: { value: clear ? 1 : 0 }, near: { value: null }, wide: { value: null } });
    // 灯泡、烛火、亮着的窗，周围有一圈光晕：亮过白的部分挑出来，一大一小糊两遍
    if (clear) { const t = k => new THREE.WebGLRenderTarget(Math.max(2, width / k | 0), Math.max(2, height / k | 0), { type: THREE.HalfFloatType, depthBuffer: false }); this.soft = [4, 14].map(k => [t(k), t(k)]);
      this.pick = mk("uniform sampler2D a;void main(){vec3 c=texture2D(a,u).rgb;float m=max(c.r,max(c.g,c.b));gl_FragColor=vec4(c*smoothstep(1.2,2.2,m),1.);}", { a: { value: null } });
      this.blur = mk("uniform sampler2D a;uniform vec2 d;void main(){vec3 c=vec3(0.);float n=0.;for(int i=-8;i<=8;i++){float w=exp(-float(i*i)/26.);c+=texture2D(a,u+d*float(i)).rgb*w;n+=w;}gl_FragColor=vec4(c/n,1.);}", { a: { value: null }, d: { value: new THREE.Vector2() } });
      this.fin.m.uniforms.near.value = this.soft[0][0].texture; this.fin.m.uniforms.wide.value = this.soft[1][0].texture }
    this.pts = [...Array(samples)].map((_, i) => [2, 3, 5, 7, 11, 13].map(b => halton(i + 1, b)));
  }
  shoot(scene, t, pose, lights) {
    const { r, cam } = this; r.setRenderTarget(this.acc); r.setClearColor(0, 0); r.clear(); let last;
    for (let i = 0; i < this.samples; i++) {
      const p = this.pts[i], s = last = pose(Math.max(0, t + ((i + .5) / this.samples - .5) * this.shutter / this.fps));
      cam.position.copy(s.eye); cam.up.copy(s.up); cam.lookAt(s.target); cam.updateProjectionMatrix();
      const rr = Math.sqrt(p[2]) * s.aperture, an = p[3] * 6.2832, dx = Math.cos(an) * rr, dy = Math.sin(an) * rr, P = cam.projectionMatrix.elements;
      cam.translateX(dx); cam.translateY(dy); P[8] += -dx * P[0] / s.focus + (p[0] - .5) * 2 / this.width; P[9] += -dy * P[5] / s.focus + (p[1] - .5) * 2 / this.height;
      cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert(); cam.updateMatrixWorld(true); lights(p, s);
      r.setRenderTarget(this.rt); r.setClearColor(0, 1); r.autoClear = true; r.render(scene, cam); r.setRenderTarget(this.acc); r.autoClear = false; r.render(this.add.s, this.flat);
    }
    if (this.soft) { r.autoClear = true; const go = (q, to, from) => { q.m.uniforms.a.value = from.texture; r.setRenderTarget(to); r.render(q.s, this.flat) }; for (const [i, [A, B]] of this.soft.entries()) { go(this.pick, A, i ? this.soft[0][0] : this.acc); if (i) go(this.blur, A, this.soft[0][0]); for (let n = 0; n < 2; n++) { this.blur.m.uniforms.d.value.set(1.4 / A.width, 0); go(this.blur, B, A); this.blur.m.uniforms.d.value.set(0, 1.4 / A.height); go(this.blur, A, B) } } }
    this.fin.m.uniforms.seed.value = Math.round(t * 60) % 97 * 13.7; r.setRenderTarget(null); r.autoClear = true; r.render(this.fin.s, this.flat); return last;
  }
}

// ── 画在纸上的东西。坐标用场景单位，原点在纸中心，y 向下
let aniso = 8;
export const texture = (c, color = true) => { const t = new THREE.CanvasTexture(c); if (color) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso; return t };
export function sketch(w, h, draw, { ppu = 640, bg = "#fbfbfa" } = {}) {
  const c = document.createElement("canvas"); c.width = Math.round(w * ppu); c.height = Math.round(h * ppu); const g = c.getContext("2d"); if (bg) { g.fillStyle = bg; g.fillRect(0, 0, c.width, c.height) }
  g.scale(ppu, ppu); g.translate(w / 2, h / 2); g.lineCap = g.lineJoin = "round"; draw?.(g); return c;
}
export const pen = {
  text(g, s, x, y, size, { font = SANS, weight = 600, color = "#1d1d24", align = "center", rot = 0, spacing = 0 } = {}) { g.save(); g.translate(x, y); g.rotate(rot); g.scale(size / 100, size / 100); g.font = `${weight} 100px ${font}`; g.fillStyle = color; g.textAlign = align; g.textBaseline = "middle"; g.letterSpacing = spacing + "px"; g.fillText(s, 0, 0); g.restore() },
  line(g, pts, width = .012, color = "#1d1d24") { g.beginPath(); pts.forEach((p, i) => i ? g.lineTo(...p) : g.moveTo(...p)); g.lineWidth = width; g.strokeStyle = color; g.stroke() },
  path(g, d, { x = 0, y = 0, size = 1, fill, stroke, width = 1 } = {}) { g.save(); g.translate(x, y); g.scale(size, size); const p = new Path2D(d); if (fill) { g.fillStyle = fill; g.fill(p) } if (stroke) { g.strokeStyle = stroke; g.lineWidth = width; g.stroke(p) } g.restore() },
};
function grain(n = 256, s = 5, amp = 120) { const c = document.createElement("canvas"); c.width = c.height = n; const g = c.getContext("2d"), d = g.createImageData(n, n), R = rng(s); for (let i = 0; i < n * n; i++) { const v = 128 + (R() - .5) * amp; d.data[i * 4] = d.data[i * 4 + 1] = d.data[i * 4 + 2] = v; d.data[i * 4 + 3] = 255 } g.putImageData(d, 0, 0); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t }
// 顺着一个方向磨出来的细纹，给金属用
function brushed(n = 512) { const c = document.createElement("canvas"); c.width = c.height = n; const g = c.getContext("2d"), R = rng(8); g.fillStyle = "#888"; g.fillRect(0, 0, n, n); for (let i = 0; i < 1500; i++) { const v = R() > .5 ? 255 : 0; g.fillStyle = `rgba(${v},${v},${v},${.03 + R() * .07})`; g.fillRect(R() * n - n / 2, R() * n, n * (.4 + R()), 1) } const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t }

const cast = o => { o.traverse(m => { if (m.isMesh) m.castShadow = m.receiveShadow = true }); return o };
function roundRect(w, h, r) { const s = new THREE.Shape(), x = w / 2, y = h / 2; r = Math.min(r, x, y); s.moveTo(-x + r, -y); s.lineTo(x - r, -y); s.absarc(x - r, -y + r, r, -Math.PI / 2, 0); s.lineTo(x, y - r); s.absarc(x - r, y - r, r, 0, Math.PI / 2); s.lineTo(-x + r, y); s.absarc(-x + r, y - r, r, Math.PI / 2, Math.PI); s.lineTo(-x, -y + r); s.absarc(-x + r, -y + r, r, Math.PI, Math.PI * 1.5); return s }
export function slab(w, h, d, r, mat, bevel = .006) { const b = Math.min(bevel, d / 3), g = new THREE.ExtrudeGeometry(roundRect(w - 2 * b, h - 2 * b, Math.max(.001, r - b)), { depth: d - 2 * b, bevelThickness: b, bevelSize: b, bevelSegments: 4, curveSegments: 14 }); g.translate(0, 0, b); return cast(new THREE.Mesh(g, mat)) }
export const material = {
  metal: (color = 0xb9bcc3, rough = .34) => { const b = brushed(); b.repeat.set(.5, 2); return new THREE.MeshPhysicalMaterial({ color, roughness: rough, metalness: 1, bumpMap: b, bumpScale: .5, envMapIntensity: 1.05 }) },
  dark: (color = 0x15151c) => new THREE.MeshPhysicalMaterial({ color, roughness: .42, metalness: .1, envMapIntensity: .7, specularIntensity: .5 }),
  matte: color => new THREE.MeshStandardMaterial({ color, roughness: .82, envMapIntensity: .3 }),
  gloss: color => new THREE.MeshPhysicalMaterial({ color, roughness: .3, clearcoat: .7, clearcoatRoughness: .2, envMapIntensity: .6 }),
};
// 零件都以自己的中心为原点，背面贴着 z=0
export const parts = {
  // 有厚度的卡板：正面是画，侧边看得到纸芯
  card(w, h, draw, { depth = .035, r = .05, bg = "#fbfbfa", edge = 0xe9e6df, ppu = 640 } = {}) {
    const g = new THREE.Group(), geo = new THREE.ShapeGeometry(roundRect(w - .006, h - .006, r), 14), p = geo.attributes.position, uv = geo.attributes.uv; for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / w + .5, p.getY(i) / h + .5);
    g.add(slab(w, h, depth, r, material.matte(edge), .005)); const f = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: texture(sketch(w, h, draw, { ppu, bg })), roughness: .78, bumpMap: PAPER(), bumpScale: .35, envMapIntensity: .3 })); f.position.z = depth + .0006; f.receiveShadow = true; g.add(f); g.userData.face = f; return g;
  },
  // 薄纸：四角微微翘起
  paper(w, h, draw, { lift = .05, seed = 1, bg = "#fbfbfa", ppu = 520 } = {}) {
    const g = new THREE.PlaneGeometry(w, h, 28, 28), p = g.attributes.position, R = rng(seed * 977), k = [R(), R(), R(), R()];
    for (let i = 0; i < p.count; i++) { const u = p.getX(i) / w + .5, v = p.getY(i) / h + .5, c = k[0] * ((1 - u) * (1 - v)) ** 3 + k[1] * (u * (1 - v)) ** 3 + (k[2] * ((1 - u) * v) ** 4 + k[3] * (u * v) ** 4) * .4; p.setZ(i, .012 + lift * (c + .16 * (1 - v) ** 2 + .1 * Math.sin(u * 3.1) * (1 - v))) } g.computeVertexNormals();
    return cast(new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: texture(sketch(w, h, draw, { ppu, bg })), roughness: .88, side: THREE.DoubleSide, envMapIntensity: .3 })));
  },
  tape(w = .6, { h = .17, color = 0x8d8b87, seed = 1 } = {}) {
    const R = rng(seed * 31), s = new THREE.Shape(); s.moveTo(-w / 2, -h / 2); s.lineTo(w / 2, -h / 2); for (let i = 1; i <= 7; i++) s.lineTo(w / 2 + (i % 2 ? .012 : -.004) * R(), -h / 2 + h * i / 7); s.lineTo(-w / 2, h / 2); for (let i = 6; i >= 1; i--) s.lineTo(-w / 2 + (i % 2 ? -.012 : .004) * R(), -h / 2 + h * i / 7);
    return cast(new THREE.Mesh(new THREE.ShapeGeometry(s), new THREE.MeshStandardMaterial({ color, roughness: .7, transparent: true, opacity: .93, envMapIntensity: .4, side: THREE.DoubleSide })));
  },
  // 金属条：lip 是前沿挡边的高，东西可以立在上面
  rail(w, { depth = .3, h = .09, lip = .07, color } = {}) { const g = new THREE.Group(), m = material.metal(color); const base = slab(w, h, depth, .012, m, .008), front = slab(w, h + lip, .03, .012, m, .008); front.position.set(0, lip / 2, depth - .03); g.add(base, front); return g },
  // 透光片：能看到后面的东西，边缘会亮
  pane(w, h, { color = 0x15a5a0, depth = .03, tint = .06, shine = .16, border = .02 } = {}) {
    // 只留一层淡色和一道斜光。用会反射的材质，主灯会在上面留下脏点
    const g = new THREE.Group(), geo = new THREE.PlaneGeometry(w, h), glow = texture(sketch(w, h, g => { const l = g.createLinearGradient(-w * .3, -h * .5, w * .12, h * .5); for (const [a, v] of [[0, 0], [.28, 0], [.30, .5], [.44, .32], [.45, 0], [.5, 0], [.51, .26], [.55, .2], [.56, 0], [1, 0]]) l.addColorStop(a, `rgba(255,255,255,${v})`); g.fillStyle = l; g.fillRect(-w / 2, -h / 2, w, h) }, { ppu: 200, bg: null }));
    for (const [m, o] of [[new THREE.MeshBasicMaterial({ color, opacity: tint }), 6], [new THREE.MeshBasicMaterial({ map: glow, opacity: shine }), 7]]) { m.transparent = true; m.depthWrite = false; m.side = THREE.DoubleSide; const s = new THREE.Mesh(geo, m); s.position.z = depth; s.renderOrder = o; g.add(s) }
    const e = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: .22, roughness: .3, envMapIntensity: .6 }); if (border) for (const [x, y, a, b] of [[0, h / 2, w + border, border], [0, -h / 2, w + border, border], [-w / 2, 0, border, h], [w / 2, 0, border, h]]) { const s = slab(a, b, depth, border * .3, e, .003); s.position.set(x, y, 0); g.add(s) } return g;
  },
  bolt(r = .035, d = .03) { const g = new THREE.Group(), m = material.metal(0xd2d4d9, .22), c = new THREE.Mesh(new THREE.CylinderGeometry(r, r, d, 32).rotateX(Math.PI / 2), m); c.position.z = d / 2; const s = slab(r * 1.3, r * .26, .003, .001, material.dark(), .001); s.position.z = d - .0015; s.rotation.z = .6; g.add(c, s); return cast(g) },
  // 立着的一根，从桌面往镜头这边长，能弯能压扁：蜡烛、铅笔、路灯、花茎。stripe 是绕着的花纹颜色，R.bend 让它动
  tube(r, h, { color = "#f4efe6", stripe, turns = 3, rough = .55, taper = 1 } = {}) {
    const SEG = 40, RAD = 28, g = new THREE.CylinderGeometry(r * taper, r, h, RAD, SEG); g.rotateX(Math.PI / 2); g.translate(0, 0, h / 2); const P = g.attributes.position, N = g.attributes.normal, p0 = P.array.slice(), n0 = N.array.slice();
    // 花纹斜着绕上去，左右接得上。两头的圆片只取底色
    let map = null; if (stripe) { const c = document.createElement("canvas"), W = c.width = 512, H = c.height = Math.round(512 * Math.min(4, h / (r * 6.2832))), k = c.getContext("2d"), step = H / turns; k.fillStyle = color; k.fillRect(0, 0, W, H); k.fillStyle = stripe; for (let i = -2; i < turns + 2; i++) { k.beginPath(); k.moveTo(0, i * step); k.lineTo(W, (i + 1) * step); k.lineTo(W, (i + 1.42) * step); k.lineTo(0, (i + .42) * step); k.fill() } map = texture(c); map.wrapS = THREE.RepeatWrapping; const uv = g.attributes.uv; for (let i = (RAD + 1) * (SEG + 1); i < uv.count; i++) uv.setXY(i, .02, 1 - .7 / turns) }
    const body = cast(new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: stripe ? "#fff" : color, map, roughness: rough, envMapIntensity: .5 }))), top = new THREE.Group(), G = new THREE.Group(); body.receiveShadow = true; G.add(body, top); G.userData.top = top;
    // x、y 往两边弯多少度，tall 是伸长还是压短
    G.userData.bend = ({ x = 0, y = 0, tall = 1 } = {}) => { const an = Math.hypot(x, y) / 57.2958, dx = an ? x / 57.2958 / an : 1, dy = an ? y / 57.2958 / an : 0, H = h * tall, fat = 1 / Math.sqrt(tall), at = s => an < 1e-4 ? [0, s * H] : [H / an * (1 - Math.cos(an * s)), H / an * Math.sin(an * s)];
      for (let i = 0; i < P.count; i++) { const j = i * 3, s = p0[j + 2] / h, a = an * s, [u, v] = at(s), px = p0[j] * fat, py = p0[j + 1] * fat, along = px * dx + py * dy, side = -px * dy + py * dx, U = u + along * Math.cos(a), V = v - along * Math.sin(a), nu = n0[j] * dx + n0[j + 1] * dy, ns = -n0[j] * dy + n0[j + 1] * dx, nz = n0[j + 2], NU = nu * Math.cos(a) + nz * Math.sin(a); P.setXYZ(i, U * dx - side * dy, U * dy + side * dx, V); N.setXYZ(i, NU * dx - ns * dy, NU * dy + ns * dx, -nu * Math.sin(a) + nz * Math.cos(a)) }
      P.needsUpdate = N.needsUpdate = true; const [u, v] = at(1); top.position.set(u * dx, u * dy, v); top.quaternion.setFromAxisAngle(new THREE.Vector3(-dy, dx, 0), an) };
    G.userData.bend(); return G },
  // 直接印在墙上、金属上的字
  print(w, h, draw, { ppu = 700, rough = .6 } = {}) { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: texture(sketch(w, h, draw, { ppu, bg: null })), transparent: true, roughness: rough, envMapIntensity: .3, polygonOffset: true, polygonOffsetFactor: -2 })); m.position.z = .002; m.receiveShadow = true; m.renderOrder = 1; return m },
};
let paperGrain; const PAPER = () => { if (!paperGrain) { paperGrain = grain(256, 5, 90); paperGrain.repeat.set(3, 3) } return paperGrain };

const kit = makeModels({ THREE, slab, material, texture, sketch, pen, rng, cast, card: parts.card, SANS });
for (const k in kit.parts) parts[k] ??= kit.parts[k]; for (const k in kit.mats) material[k] ??= kit.mats[k];
export const models = kit, known = n => { const hit = Object.entries(kit.names).find(([k, v]) => k === n || v.includes(n)); if (hit) return hit[0]; const k = window.OilKit.thing.find(n); return k };

// 四种光。power 主灯，sky 四周，fill 最暗处，glow 反光，rim 是后面勾出边的那盏，warm 是地面和墙的底色往哪偏
export const LIGHTS = {
  day: { from: [-.5, .62, .7], color: "#fff0d8", power: 1.05, sky: .95, skyColor: "#dfeaff", fill: 1.2, glow: 1, rim: .5, rimColor: "#ffffff", out: [1, 0, 0] },
  evening: { from: [-.84, .4, .56], color: "#ffd4a8", power: 1.12, sky: .8, skyColor: "#c4caff", fill: 1.4, glow: .95, rim: 1.1, rimColor: "#ffb27a", out: [0, 1, 0] },
  night: { from: [.52, .56, .7], color: "#86a8ff", power: .5, sky: .8, skyColor: "#5f86ea", fill: 1.1, glow: .6, rim: 1.4, rimColor: "#8fb4ff", out: [0, 0, 1] },
  studio: { from: [-.5, .66, .58], color: "#ffeed6", power: 1.22, sky: .6, skyColor: "#b9c8ff", fill: 1.4, glow: 1.1, rim: 2, rimColor: "#cfe0ff", out: [0, 1, 0] },
};
const mood = n => { if (typeof n !== "string") return n; const k = { 白天: "day", 傍晚: "evening", 夜里: "night", 棚灯: "studio" }[n] ?? n; if (!LIGHTS[k]) throw Error("没有「" + n + "」这种光，有 day 白天、evening 傍晚、night 夜里、studio 棚灯"); return LIGHTS[k] };
const mixLight = (a, b, k) => { const o = {}, c = new THREE.Color(), d = new THREE.Color(); for (const n of new Set([...Object.keys(a), ...Object.keys(b)])) { const p = a[n] ?? b[n], q = b[n] ?? a[n]; o[n] = Array.isArray(p) ? p.map((v, i) => v + (q[i] - v) * k) : /color/i.test(n) ? "#" + c.set(p).lerp(d.set(q), k).getHexString() : p + (q - p) * k } return o };
// 再暗也看得见主角。四样都写 0 是有意全黑，照样全黑
const seen = L => { const on = clamp(Math.max(L.power, L.sky, L.fill / 2, L.glow) / .12), got = L.power + L.sky * .6; return { ...L, sky: L.sky + Math.max(0, .7 - got) / .6 * on, fill: Math.max(L.fill, on), glow: Math.max(L.glow, .45 * on) } };
const SURFACE = { wall: ["#e4d8c5", .92], desk: ["#b9794a", .62], dark: ["#262e47", .8] };

const soft = () => { const c = document.createElement("canvas"); c.width = c.height = 256; const g = c.getContext("2d"), l = g.createRadialGradient(128, 128, 0, 128, 128, 128); for (const [a, v] of [[0, 1], [.12, .62], [.3, .26], [.6, .07], [1, 0]]) l.addColorStop(a, `rgba(255,255,255,${v})`); g.fillStyle = l; g.fillRect(0, 0, 256, 256); return new THREE.CanvasTexture(c) };

const PLACES = {
  wall: { base: "#cfcecd", key: [0xfffaf2, 2.95], sky: [0xeef2ff, 1.2], from: [-.42, .54, .80], env: 1, pitch: 0, z: 0, rough: .95, bump: 2.6, env0: [.2, .2, .22], vig: 1 },
  desk: { base: "#a9a49d", key: [0xfff3e2, 2.9], sky: [0xe8efff, .95], from: [-.5, .6, .62], env: 1, pitch: -34, z: 0, rough: .7, bump: 1.6, env0: [.17, .17, .19], vig: 1.25 },
  dark: { base: "#101117", key: [0xfff6ea, 3.6], sky: [0xb9c8ff, .5], from: [-.5, .62, .55], env: 1.1, pitch: 0, z: -.9, rough: .6, bump: 1, env0: [.05, .05, .065], vig: 1.7 },
};

export async function real({ place = "wall", host = document.body, samples, aperture = .012, light, mood: base, color, top, wall = "#5f8f8a" } = {}) {
  const lit = mood, named = typeof light === "string" ? light : base, clear = !!named, first = clear ? lit(named) : null; if (typeof light === "string") light = null;
  const P = { ...PLACES[place] }; if (!P.key) throw Error("place 只有 " + Object.keys(PLACES).join("、")); if (clear) { P.pitch = { wall: 3, desk: 11, dark: 9 }[place]; P.vig = place === "dark" ? 1.3 : 1; P.env0 = [.2, .2, .22]; P.back = { wall: 0, desk: -2.3, dark: -1.2 }[place]; if (place !== "wall") P.ground = -.8; aperture = Math.max(aperture, .02) } await document.fonts?.ready;
  const canvas = host.appendChild(document.createElement("canvas")), W = Math.round(innerWidth * devicePixelRatio), H = Math.round(innerHeight * devicePixelRatio), small = Math.max(W, H) < 1500, q = new URLSearchParams(location.search);
  canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%"; canvas.dataset.canvasBackground = "";
  const film = new Film(canvas, { width: W, height: H, samples: +(q.get("samples") || samples || (small ? 10 : 26)), vignette: P.vig, clear, fov: clear ? 32 : 26 }), scene = new THREE.Scene(); aniso = film.r.capabilities.getMaxAnisotropy();
  const key = new THREE.DirectionalLight(...P.key), sky = new THREE.DirectionalLight(...P.sky); for (const l of [key, sky]) { l.castShadow = true; l.shadow.camera.near = .5; l.shadow.camera.far = 26; l.shadow.mapSize.setScalar(small ? 1536 : 2560); l.shadow.bias = -.0006; l.shadow.normalBias = .006; l.shadow.radius = 1.5; scene.add(l, l.target) } const fill = new THREE.AmbientLight(0xffffff, .12); scene.add(fill);
  let env; { const s = new THREE.Scene(); s.background = new THREE.Color(...P.env0); const p = (x, y, z, w, h, i, c = 0xffffff) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(i * P.env), side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); s.add(m) }; p(-4, 6, 4, 6, 3, 7); p(7, 2, 4, 2, 7, 3.2, 0xdfe8ff); p(0, -6, 3, 10, 2, .12); p(-7, -1, 3, 1.2, 6, 2.4); p(1.5, 2.5, 9, 1.6, 3.4, 2.2); env = new THREE.PMREMGenerator(film.r).fromScene(s, .02).texture }
  const rim = new THREE.DirectionalLight(0xffffff, 0); if (clear) scene.add(rim, rim.target);
  if (clear) { // 墙是抹灰，展台后面是一整张弯上去的背景纸，桌子是一张真的桌子，后面隔一段才是墙。color 换颜色，top 换 wood cloth plain
    const [base, rough] = SURFACE[place], kind = top ?? (place === "desk" ? "wood" : "plain"), m = kind === "plain" ? new THREE.MeshStandardMaterial({ color: color ?? base, roughness: rough, bumpMap: grain(512, 3, 60), bumpScale: .9, envMapIntensity: .25 }) : material[kind](color ?? base, 1); if (m.map) { m.map.repeat.set(kind === "cloth" ? 60 : 9, kind === "cloth" ? 42 : 7); m.bumpMap.repeat.copy(m.map.repeat) } else m.bumpMap?.repeat.set(16, 11);
    if (place === "desk") { if (m.map) { m.map.repeat.set(.42, .42); m.bumpMap.repeat.copy(m.map.repeat) } const y = P.ground, board = slab(10, 4, .17, .14, m, .035); board.rotation.x = -Math.PI / 2; board.position.set(0, y - .17, .35); const under = slab(9.4, 3.5, .5, .05, m, .02); under.rotation.x = -Math.PI / 2; under.position.set(0, y - .67, .25); scene.add(board, under);
      const paint = (c, more) => new THREE.MeshStandardMaterial({ color: c, roughness: .9, envMapIntensity: .22, ...more }), low = new THREE.Color(wall).multiplyScalar(.72), W0 = new THREE.Mesh(new THREE.PlaneGeometry(40, 28), paint(wall, { bumpMap: grain(512, 3, 60), bumpScale: .8 })); W0.material.bumpMap.repeat.set(16, 11); W0.position.z = P.back; W0.receiveShadow = true; scene.add(W0);
      const panel = slab(40, 3, .06, .001, paint(low), .001), rail = slab(40, .1, .13, .02, paint(low.clone().lerp(new THREE.Color("#fff"), .12)), .015); panel.position.set(0, y - .72, P.back); rail.position.set(0, y + .8, P.back); scene.add(panel, rail); const batten = new THREE.InstancedMesh(new THREE.BoxGeometry(.035, 3, .05), paint(low.clone().multiplyScalar(.8)), 50), M4 = new THREE.Matrix4(); for (let i = 0; i < 50; i++) batten.setMatrixAt(i, M4.makeTranslation((i - 24.5) * .42, y - .72, P.back + .07)); batten.receiveShadow = true; scene.add(batten);
    } else {
    const geo = new THREE.PlaneGeometry(40, 28, 1, place === "dark" ? 90 : 1); if (place === "dark") { const p = geo.attributes.position, R = 1.6, far = -1.2; for (let i = 0; i < p.count; i++) { const s = (p.getY(i) + 14) / 28 * 24 - 9, a = Math.min(Math.PI / 2, Math.max(0, s / R)); p.setY(i, P.ground + (s <= 0 ? 0 : a < Math.PI / 2 ? R * (1 - Math.cos(a)) : R + s - R * Math.PI / 2)); p.setZ(i, s <= 0 ? far - s : far - R * Math.sin(a)) } geo.computeVertexNormals() }
    const w = new THREE.Mesh(geo, m); w.receiveShadow = true; scene.add(w) }
  } else { const g = grain(512, 3); g.repeat.set(16, 11); const c = sketch(8, 5.6, g => { const R = rng(4); for (let i = 0; i < 900; i++) { const v = R() > .5 ? 255 : 0; g.fillStyle = `rgba(${v},${v},${v},.012)`; g.beginPath(); g.arc((R() - .5) * 8, (R() - .5) * 6, .1 + R() * .5, 0, 7); g.fill() } const l = g.createRadialGradient(-1, -.8, .3, -.4, -.4, 4.6); l.addColorStop(0, "rgba(255,252,244,.22)"); l.addColorStop(.45, "rgba(255,255,255,0)"); l.addColorStop(1, "rgba(20,24,40,.30)"); g.fillStyle = l; g.fillRect(-4, -2.8, 8, 5.6) }, { ppu: 160, bg: P.base });
    const w = new THREE.Mesh(new THREE.PlaneGeometry(40, 28), new THREE.MeshStandardMaterial({ map: texture(c), bumpMap: g, bumpScale: P.bump, roughness: P.rough, envMapIntensity: .25 })); w.position.z = P.z; w.receiveShadow = true; scene.add(w) }
  let aim = P.from; const items = new Map(), dg = Math.PI / 180, tan = Math.tan((clear ? 16 : 13) * dg), A = W / H;
  function lights(p, s) {
    const r = Math.max(1.3, Math.min(9, s.W * .8)), T = s.target, set = (l, v) => { l.target.position.set(T.x, T.y, 0); l.position.set(T.x + v.x * 12, T.y + v.y * 12, v.z * 12); l.target.updateMatrixWorld(); l.updateMatrixWorld(); const c = l.shadow.camera; if (c.right !== r) { c.left = c.bottom = -r; c.right = c.top = r; c.updateProjectionMatrix() } };
    set(key, new THREE.Vector3(aim[0] + (p[4] - .5) * .34, aim[1] + (p[5] - .5) * .34, aim[2]).normalize()); const a = p[2] * 6.2832, e = Math.sqrt(p[4]) * .88; set(sky, new THREE.Vector3(Math.cos(a) * e, Math.sin(a) * e, Math.sqrt(1 - e * e)));
    for (const l of lamps) { const o = l.how(l.now); l.light.intensity = Math.max(0, o.power ?? 1); if (o.color) l.light.color.set(o.color); if (clear) { l.light.intensity *= 2; l.halo ??= { material: { color: new THREE.Color() }, position: new THREE.Vector3() }; const c = l.light.color, m = Math.max(c.r, c.g, c.b), n = Math.min(c.r, c.g, c.b); c.lerp(spotWhite.setScalar(m), .42 * clamp(((m - n) / Math.max(m, .001) - .45) / .5)); l.halo.material.color.copy(c); l.halo.material.opacity = Math.min(.5, .26 * Math.max(0, o.power ?? 1) * l.ring) } l.on.updateWorldMatrix(true, false); l.on.getWorldPosition(spot3); l.light.position.set(spot3.x + (p[2] - .5) * l.size, spot3.y + (p[4] - .5) * l.size, spot3.z + l.above + (p[5] - .5) * l.size); l.light.updateMatrixWorld(); l.halo?.position.set(spot3.x, spot3.y, spot3.z + .02) }
  }
  const lamps = [], spot3 = new THREE.Vector3(), spotWhite = new THREE.Color();
  // on 写另一样东西的名字，就站在它上面。"floor" 是桌面或地面，"wall" 是后面那面墙
  const seat = (on, p, h, d) => { if (on === "wall") { if (place === "dark") throw Error("展台场地后面没有墙，换 place:\"desk\" 或 \"wall\""); return { ...p, z: P.back ?? 0 } }
    if (on === "floor") { if (place === "wall") throw Error("墙面没有地板。先 R.add(\"shelf\", parts.shelf())，再写 on:\"shelf\""); return { ...p, y: (P.ground ?? -.8) + h / 2, z: p.z ?? 0 } } const o = need(on).rest; return { x: p.x ?? o.x, y: o.y + o.h / 2 + h / 2, z: p.z ?? Math.max(P.back ?? 0, o.z + ((o.d ?? 0) - (d ?? 0)) / 2) } };
  const need = n => { const i = items.get(n); if (!i) throw Error("场景里没有 " + n); return i };
  const stage = {
    solid: true, up: 1, scene, film, THREE, parts, aspect: () => A, unit: 3.2, span: () => stage.unit,
    // 放一样东西：x、y 是中心，z 是离墙多远，w、h 不写就自己量
    add(name, object, { x, y, z, rz = 0, rx = 0, ry = 0, w, h, in: parent, on, front, lean } = {}) {
      if (items.has(name)) throw Error("名字重复 " + name); const given = object; if (clear && P.ground !== undefined && y === undefined && !parent && !front && on === undefined && object.children.length + !!object.isMesh) on = "floor"; const flat = lean ?? (object.userData.stands || front || on === "wall" || place === "wall" || !clear ? 0 : object.userData.lies ? 90 : 0), solid = object.userData.deep || on !== undefined || front || lean; if (solid && !(object.userData.loose && !on)) { const g = new THREE.Group(), q = new THREE.Group(); q.add(object); g.add(q); q.rotation.x = -flat * dg; g.updateMatrixWorld(true); const b = new THREE.Box3().setFromObject(g, true); q.position.set(-(b.min.x + b.max.x) / 2, -(b.min.y + b.max.y) / 2, -b.min.z); object = g }
      object.updateMatrixWorld(true); const b = new THREE.Box3().setFromObject(object), deep = solid ? b.max.z - b.min.z : undefined; if (on !== undefined) ({ x, y, z } = seat(on, { x, y, z }, h ?? b.max.y - b.min.y, deep)); x ??= 0; y ??= 0; if (front) { const o = need(front); parent = front; x += o.rest.x; y += o.rest.y; z = o.rest.z + (o.object.userData.front ?? o.rest.d ?? .04) + (z ?? 0) } z ??= 0; const hold = new THREE.Group(), piv = new THREE.Group(), body = new THREE.Group(); body.add(object); piv.add(body); hold.add(piv);
      const p = parent && need(parent), own = given.userData.size, rest = { ...(solid ? { d: deep } : {}), x, y, z, w: w ?? own?.[0] ?? b.max.x - b.min.x, h: h ?? own?.[1] ?? b.max.y - b.min.y }; hold.position.set(x, y, z); if (p) { hold.position.sub(new THREE.Vector3(p.rest.x, p.rest.y, p.rest.z)); p.body.add(hold) } else scene.add(hold);
      if (given.userData.sky) (stage.panes ??= []).push(given.userData.sky); if (given.userData.paint) (stage.paints ??= []).push(given.userData.paint); object = given; items.set(name, { name, object, rest, hold, piv, body, home: hold.position.clone(), turn: [rx * dg, ry * dg, rz * dg], parent: parent ?? null }); hold.rotation.set(rx * dg, ry * dg, rz * dg); return object;
    },
    // 常见东西，真的有厚度。R.model("杯子", {w, color})，手机和电脑还能写 screen:(g, t) => 画什么。没有做成立体的，用画好的那一片叠厚
    async model(name, o = {}) { const k = known(name); if (kit.models[k]) return kit.model(k, o); const g = new THREE.Group(), one = await stage.thing(k, { ...o, w: o.w ?? o.h ?? 1, lift: 0 }), n = 9, thick = (o.w ?? 1) * .09; for (let i = 0; i < n; i++) { const p = one.children[0].clone(); p.position.z = thick * i / (n - 1) + .004; if (i < n - 1) { p.material = p.material.clone(); p.material.color.set("#d8cbb4") } g.add(p) } g.userData = { deep: true, stands: true }; return g },
    items: s => [].concat(s).flatMap(n => typeof n !== "string" ? [] : n.endsWith("*") ? [...items.keys()].filter(k => k.startsWith(n.slice(0, -1))) : (need(n), [n])), isPoint: d => typeof d === "object" && !Array.isArray(d),
    rest: n => need(n).rest, parent: n => need(n).parent, limit: m => m,
    // 镜头看过去有多高：立着的东西要把它的高也算进画面
    fit(l, v) {
      if (!l.some(b => b.d)) return null; const a = -(v.pitch ?? 0) * dg - P.pitch * dg, c = Math.cos(a), q = Math.sin(a), fill = typeof v.fill === "number" ? v.fill : 1, pts = l.flatMap(b => [-1, 1].flatMap(i => [-1, 1].flatMap(j => [0, 1].map(k => [b.x + i * b.w / 2, b.y + j * b.h / 2, (b.z ?? 0) + k * (b.d ?? 0) * b.w0]))));
      const mid = i => (Math.min(...pts.map(p => p[i])) + Math.max(...pts.map(p => p[i]))) / 2, at = [mid(0), mid(1), mid(2)]; let w = 0, h = 0;
      // 近的看着大，边上也要留得住
      for (let n = 0, far = Infinity; n < 5; n++) { const e = pts.map(([x, y, z]) => { const Y = y - at[1], Z = z - at[2], k = 1 / Math.max(.3, 1 - (Z * c - Y * q) / far); return [(x - at[0]) * k, (Y * c + Z * q) * k] }), m = (i, f) => Math[f](...e.map(p => p[i])), x0 = m(0, "min"), x1 = m(0, "max"), y0 = m(1, "min"), y1 = m(1, "max"); w = x1 - x0; h = y1 - y0; if (n < 4) { at[0] += (x0 + x1) / 2; at[1] += (y0 + y1) / 2 / Math.max(.5, c) * (c > .5 ? 1 : 0); at[2] += c > .5 ? 0 : (y0 + y1) / 2 / q } far = Math.max(w, h * A) / fill / (2 * tan * A) }
      return { x: at[0], y: at[1], w, h, z: at[2] } },
    union: l => { const e = (f, s) => Math[s > 0 ? "max" : "min"](...l.map(b => f(b, s))), X = (b, s) => b.x + s * b.w / 2, Y = (b, s) => b.y + s * b.h / 2, x0 = e(X, -1), x1 = e(X, 1), y0 = e(Y, -1), y1 = e(Y, 1); return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, w: x1 - x0, h: y1 - y0, z: l.reduce((a, b) => a + (b.z ?? 0), 0) / l.length } },
    names: () => [...items.values()].some(i => i.rest.d) ? [...items.keys()] : null, all: () => stage.union([...items.values()].map(i => i.rest)),
    apply(n, p) { const i = need(n), h = p.hinge ?? [0, 0], c = p.clip, ox = h[0] * i.rest.w / 2, oy = -h[1] * i.rest.h / 2; i.hold.visible = p.o > .004; i.hold.position.set(i.home.x + p.x, i.home.y + p.y, i.home.z + Math.max(0, p.z)); i.hold.rotation.set(i.turn[0], i.turn[1], i.turn[2]);
      i.piv.position.set(ox, oy, 0); i.body.position.set(-ox, -oy, 0); i.piv.rotation.set(p.rx * dg, p.ry * dg, p.rz * dg); const cut = c ? 1 - c[2] : 1; i.piv.scale.set(Math.max(.0001, p.s * p.sx), Math.max(.0001, p.s * p.sy * cut), Math.max(.0001, p.s)); if (c?.[2]) i.piv.position.y += i.rest.h * c[2] / 2 },
    // 画好的东西剪成一片立在场地里，影子跟着它的轮廓。R.add("key", await R.thing("key", {w:.8}), {x:0, y:0})。写 flat:"#8a857f" 是印在墙上的一块平涂影子
    async thing(name, { w = 1, color, lift = .04, flat } = {}) { const e = window.OilKit.thing(name, { color }), [, , vw, vh] = e.getAttribute("viewBox").split(" ").map(Number); e.setAttribute("xmlns", "http://www.w3.org/2000/svg"); e.setAttribute("width", vw * 5); e.setAttribute("height", vh * 5); e.removeAttribute("style"); return stage.picture("data:image/svg+xml;charset=utf-8," + encodeURIComponent(e.outerHTML), { w, lift: flat ? .004 : lift, flat }) },
    // 会演的角色，剪成一片立在场地里，表情每一帧重画。写法和 OilKit.actor 一样，也能交一个自己画的 <svg>。w 是身体多宽
    async actor(o, { w = o?.w ?? 1, lift = .05 } = {}) {
      const e = o.nodeType ? o : window.OilKit.actor({ ...o, w: undefined, into: undefined, x: undefined, y: undefined }), rig = window.OilKit.actor.rig(e), v = rig.space, pad = [v.w * .75, v.h * .42], full = [v.w + pad[0] * 2, v.h + pad[1] * 2], px = Math.min(5, 2400 / Math.max(...full)), k = w / v.w, h = v.h * k;
      e.setAttribute("xmlns", "http://www.w3.org/2000/svg"); e.setAttribute("viewBox", [v.x - pad[0], v.y - pad[1], ...full].join(" ")); e.setAttribute("width", Math.round(full[0] * px)); e.setAttribute("height", Math.round(full[1] * px)); e.removeAttribute("style");
      const c = document.createElement("canvas"); c.width = Math.round(full[0] * px); c.height = Math.round(full[1] * px); const g = c.getContext("2d"), map = texture(c), m = new THREE.Mesh(new THREE.PlaneGeometry(full[0] * k, full[1] * k), new THREE.MeshStandardMaterial({ map, alphaTest: .5, roughness: .8, side: THREE.DoubleSide, envMapIntensity: .3 })), G = new THREE.Group(); m.position.z = lift; m.castShadow = m.receiveShadow = true; G.add(m);
      let last = ""; const show = async () => { const s = e.outerHTML; if (s === last) return; last = s; const im = new Image(); im.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(s); await im.decode(); if (last !== s) return; g.clearRect(0, 0, c.width, c.height); g.drawImage(im, 0, 0, c.width, c.height); map.needsUpdate = true };
      await show(); G.userData = { size: [w, h], svg: e, show }; return G },
    puppet: n => need(n).object.userData.svg,
    live(n, paint) { (stage.alive ??= []).push(t => { paint(t); return need(n).object.userData.show() }) },
    // 用户的照片、截图、抠好的透明图。border 是照片四周留的白边
    async picture(src, { w = 1, lift = .04, border = 0, flat } = {}) { const im = new Image(); im.src = src; try { await im.decode() } catch { throw Error("图片打不开 " + String(src).slice(0, 80)) } const h = w * im.naturalHeight / im.naturalWidth;
      if (border) return parts.card(w + border * 2, h + border * 2, g => g.drawImage(im, -w / 2, -h / 2, w, h), { r: .02, ppu: Math.min(1400, im.naturalWidth / w) });
      const t = texture(sketch(w, h, g => { g.drawImage(im, -w / 2, -h / 2, w, h); if (flat) { g.globalCompositeOperation = "source-in"; g.fillStyle = flat; g.fillRect(-w / 2, -h / 2, w, h) } }, { ppu: Math.min(1400, Math.max(500, im.naturalWidth / w)), bg: null })), m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: t, alphaTest: .5, roughness: .8, side: THREE.DoubleSide, envMapIntensity: .3 })), g = new THREE.Group(); m.position.z = lift; m.castShadow = !flat; m.receiveShadow = true; g.add(m); return g },
    // 立着的那根怎么弯：R.bend("candle", t => ({x:左右几度, y:前后几度, tall:1}))
    bend(n, how) { const f = need(n).object.userData.bend; if (!f) throw Error(n + " 没有会动的零件。能动的有 tube cushion cloth waves slot button，和 R.model 里带盖、带门、带指针的"); (stage.bends ??= []).push(t => f(how(t))); return stage },
    // 一样东西自己发光，照亮旁边，影子跟着它走：烛火、台灯、屏幕、萤火虫。how 写 t => ({power, color})。shadow 最多给最要紧的两三个开
    glow(n, how, { above = clear ? .2 : .06, size = clear ? .12 : .05, reach = 6, shadow = false, halo = 1 } = {}) { const o = need(n).object, l = new THREE.PointLight("#ffb45e", 0, reach, clear ? 1.35 : 2); if (shadow) { l.castShadow = true; l.shadow.mapSize.setScalar(small ? 512 : 1024); l.shadow.camera.near = .01; l.shadow.bias = -.002; l.shadow.normalBias = .01 } scene.add(l); const ring = clear && halo ? new THREE.Sprite(new THREE.SpriteMaterial({ map: soft(), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0 })) : null; if (ring) { ring.scale.setScalar(2.1 * halo); ring.renderOrder = 8; scene.add(ring) } lamps.push({ ring: halo, halo: ring, light: l, on: o.userData.top ?? o, how: typeof how === "function" ? how : () => how, above, size, now: 0 }); return l },
    // 自己写机位：R.camera(t => ({eye:[x, y, z], aim:[x, y, z], roll}))，写了就不用 F.close 那几样。动作和声音照旧
    camera(how) { stage.free = t => { const { eye, aim = [0, 0, 0], roll = 0 } = how(t), [x, y, z] = eye.map((v, i) => v - aim[i]), d = Math.hypot(x, y, z); return { x: aim[0], y: aim[1], z: aim[2], W: d * 2 * tan * A, yaw: Math.atan2(x, z) / dg, pitch: Math.asin(y / d) / dg - P.pitch, roll } }; return stage },
    // 布光：light 写 {from:[左右,上下,前后], power, color, sky}，或者 t => 同样的几样，让灯跟着时间变
    // 选了光的场地：R.light("evening", {at:4, take:1.2}) 是第 4 秒起变成傍晚，at 是变完的那一秒
    light(how, { at, take = .4 } = {}) { const next = typeof how === "function" ? t => lit(how(t)) : () => lit(how), was = stage.lamp ?? (() => first ?? {}); stage.lamp = at === undefined ? next : t => { const k = clamp((t - at + take) / take); return k <= 0 ? was(t) : k >= 1 ? next(t) : mixLight({ ...first, ...was(t) }, { ...first, ...next(t) }, k * k * (3 - 2 * k)) }; return stage },
    frame(t, pose) { let L = stage.lamp?.(t) ?? {}; if (clear) L = seen({ ...first, ...L }); aim = L.from ?? P.from; if (clear) { rim.position.set(-aim[0] * 9, Math.abs(aim[1]) * 9 + 2, place === "desk" ? .8 : -4); rim.intensity = (L.rim ?? 0) * Math.min(1, L.power + L.sky); rim.color.set(L.rimColor); sky.color.set(L.skyColor); for (const f of stage.panes ?? []) f(L.out) } key.intensity = P.key[1] * (L.power ?? 1); key.color.set(L.color ?? P.key[0]); sky.intensity = P.sky[1] * (L.sky ?? 1); fill.intensity = .12 * (L.fill ?? 1); scene.traverse(o => { if (o.material?.isMeshStandardMaterial) { const m = o.material; m.userData.env ??= m.envMapIntensity; m.envMapIntensity = m.userData.env * (L.glow ?? 1) } });
      // 只问东西在哪、什么时候响的时候，不用真的拍
      if (window.__OIL_TRACK__ || window.__OIL_MEASURE_DOM__) return pose(t);
      for (const f of stage.paints ?? []) f(t); if (stage.lit !== items.size) { stage.ready(); stage.lit = items.size } const go = () => { let v; const shot = film.shoot(scene, t, q => { v = pose(q); for (const f of stage.bends ?? []) f(q); for (const l of lamps) l.now = q; const d = v.W / (2 * tan * A), a = v.yaw * dg, b = (v.pitch + P.pitch) * dg, target = new THREE.Vector3(v.x, v.y, v.z), eye = new THREE.Vector3(Math.sin(a) * Math.cos(b), Math.sin(b), Math.cos(a) * Math.cos(b)).multiplyScalar(d).add(target); scene.updateMatrixWorld(); return { eye, target, up: new THREE.Vector3(-Math.sin(v.roll * dg), Math.cos(v.roll * dg), 0), focus: d, aperture: aperture * Math.min(d, 9), W: v.W } }, lights); return Object.assign(v, { eye: shot.eye }) }; return stage.alive ? Promise.all(stage.alive.map(f => f(t))).then(go) : go() },
    // 看片时自己报：叠在画面上的字，手机上读不读得清
    review() { const out = new Map(), T = Number(window.DURATION) || 0, k = Math.min(innerWidth, innerHeight) / 1080; for (let i = 0; i <= 10; i++) { const t = T * (i + .5) / 11; try { window.renderAt?.(t) } catch { break } for (const e of document.querySelectorAll("body *")) { if (e.closest("script,style,svg") || ![...e.childNodes].some(n => n.nodeType === 3 && n.data.trim())) continue; const c = getComputedStyle(e), b = e.getBoundingClientRect(); let o = 1; for (let p = e; p; p = p.parentElement) o *= +getComputedStyle(p).opacity; const px = parseFloat(c.fontSize) * (b.height / (e.offsetHeight || b.height || 1)) / k, s = e.textContent.trim(); if (o > .5 && c.visibility !== "hidden" && b.width && s.length > 1 && px < 44) out.set(s, [t, px]) } } return [...out].slice(0, 3).map(([s, [t, px]]) => `${t.toFixed(1)} 秒「${s.slice(0, 12)}」只有 ${Math.round(px)} 像素高，立体画面上压不住，手机上也看不清。字幕写 F.say("…", {at:${t.toFixed(1)}})，自带够大的字号`) },
    ready() { scene.traverse(o => { const m = o.material; if (m?.isMeshStandardMaterial) { m.envMap = env; m.needsUpdate = true } }) },
  };
  if (light) stage.light(light);
  return stage;
}
