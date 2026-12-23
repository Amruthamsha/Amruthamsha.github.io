/* The network and six 3D scenes. The page works without this file: every figure also exists as a chart or as text. */
import * as T from './vendor/three.js';

const $ = id => document.getElementById(id);
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const V = (x, y, z) => new T.Vector3(x, y, z);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), mix = (a, b, k) => a + (b - a) * k;
const smooth = k => { k = clamp(k, 0, 1); return k * k * (3 - 2 * k); };
const GOLD = '#cda85f', PINK = '#1b8a63';

/* ---------- One renderer draws every scene, and each result is copied to its own canvas ---------- */
const R = new T.WebGLRenderer({antialias: true, alpha: true, powerPreference: 'high-performance'});
R.toneMapping = T.ACESFilmicToneMapping; R.shadowMap.enabled = true; R.shadowMap.type = T.PCFShadowMap;
R.setClearColor(0, 0); R.autoClear = false;
let maxW = 0, maxH = 0, quality = 1;
const views = [];

function addView(canvas, make) {
  const v = canvas.__v = {canvas, ctx: canvas.getContext('2d'), scene: new T.Scene(), camera: new T.PerspectiveCamera(30, 1, .1, 200), w: 0, h: 0, near: false, seen: false, ready: false, px: 0, py: 0, dirty: true, make};
  views.push(v);
  new IntersectionObserver(e => { v.near = e.at(-1).isIntersecting; v.dirty = true; }, {rootMargin: '300px'}).observe(canvas);
  new IntersectionObserver(e => { v.seen = e.at(-1).isIntersecting; v.dirty = true; }).observe(canvas);
  return v;
}
/* ---------- The lens. Contact shadows everywhere, and shallow focus where a scene asks for it. ---------- */
const lens = (() => {
  let rt, ao; const cam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1), quad = new T.Mesh(new T.PlaneGeometry(2, 2)), sc = new T.Scene(); quad.frustumCulled = false; sc.add(quad);
  const vs = 'varying vec2 u;void main(){u=uv;gl_Position=vec4(position.xy,0.,1.);}', head = 'precision highp float;varying vec2 u;uniform sampler2D c,d,a;uniform vec2 full,part;uniform float near,far,tanH,asp,focus,blur,reach;float lin(vec2 q){float z=texture2D(d,q*part/full).x*2.-1.;return 2.*near*far/(far+near-z*(far-near));}';
  const uni = {c: {value: null}, d: {value: null}, a: {value: null}, full: {value: new T.Vector2()}, part: {value: new T.Vector2()}, near: {value: 0}, far: {value: 0}, tanH: {value: 0}, asp: {value: 1}, focus: {value: 0}, blur: {value: 0}, reach: {value: .5}};
  const mk = f => new T.ShaderMaterial({uniforms: uni, vertexShader: vs, fragmentShader: head + f, blending: T.NoBlending, depthTest: false, depthWrite: false, toneMapped: false});
  const occl = mk(`vec3 P(vec2 q){float z=lin(q);return vec3((q*2.-1.)*vec2(asp,1.)*tanH*z,z);}
    void main(){vec3 p=P(u);if(p.z>far*.6){gl_FragColor=vec4(1.);return;}vec2 e=1./part;vec3 l=P(u-vec2(e.x,0.)),r=P(u+vec2(e.x,0.)),b=P(u-vec2(0.,e.y)),t=P(u+vec2(0.,e.y));
    vec3 dx=abs(r.z-p.z)<abs(p.z-l.z)?r-p:p-l,dy=abs(t.z-p.z)<abs(p.z-b.z)?t-p:p-b,n=normalize(cross(dy,dx));if(n.z>0.)n=-n;
    vec2 k=mod(floor(gl_FragCoord.xy),4.);float w=fract((k.x*4.+k.y)*.618),s=0.,R=reach;float px=R/(p.z*tanH*2.);
    for(int i=0;i<14;i++){float f=(float(i)+w+.5)/14.5,g=float(i)*2.4+w*6.283;vec2 q=u+vec2(cos(g)/asp,sin(g))*px*f;if(q.x<0.||q.x>1.||q.y<0.||q.y>1.)continue;vec3 v=P(q)-p;float m=dot(v,v);s+=max(0.,dot(v,n)/sqrt(m+1e-5)-.12)*max(0.,1.-m/(R*R));}
    gl_FragColor=vec4(mix(max(0.,1.-s*.19),1.,smoothstep(20.,32.,p.z)));}`);
  const fin = mk(`void main(){vec2 k=part/full;vec4 o=texture2D(c,u*k);float z=lin(u);
    if(blur>0.){float co=clamp(abs(1./focus-1./z)*blur,0.,1.);if(z<focus)co*=.7;if(co>.02){vec4 t=o;float n=1.;for(int i=1;i<26;i++){float f=sqrt(float(i)/26.),g=float(i)*2.39996;vec2 q=u+vec2(cos(g)/asp,sin(g))*f*co*.013;float y=lin(q),cq=clamp(abs(1./focus-1./y)*blur,0.,1.),w=y<z-.3?cq:1.;vec4 h=texture2D(c,clamp(q,.001,.999)*k);w*=1.+dot(h.rgb,vec3(.33))*1.2;t+=h*w;n+=w;}o=t/n;}}
    float s=0.;for(int i=0;i<16;i++){vec2 q=vec2(mod(float(i),4.)-1.5,floor(float(i)/4.)-1.5);s+=texture2D(a,(u+q/part)*k).x;}s/=16.;
    if(blur>0.){float v=length((u-.5)*vec2(1.,.8));s*=1.-.5*smoothstep(.35,.85,v);}
    gl_FragColor=vec4(o.rgb*s,1.-(1.-o.a)*s);}`);
  const go = (m, to, w, h) => { quad.material = m; R.setRenderTarget(to); if (to) { to.viewport.set(0, 0, w, h); to.scissor.set(0, 0, w, h); to.scissorTest = true; } else { R.setViewport(0, 0, w, h); R.setScissor(0, 0, w, h); R.setScissorTest(true); } R.setRenderTarget(to); R.render(sc, cam); };
  return (v, w, h) => {
    if (!rt || rt.width < maxW || rt.height < maxH) { rt?.dispose(); ao?.dispose(); rt = new T.WebGLRenderTarget(maxW, maxH, {samples: 4, depthTexture: new T.DepthTexture(maxW, maxH, T.UnsignedIntType), colorSpace: T.SRGBColorSpace, internalFormat: 'RGBA8'}); rt.isXRRenderTarget = true; ao = new T.WebGLRenderTarget(maxW, maxH, {depthBuffer: false}); }
    rt.viewport.set(0, 0, w, h); rt.scissor.set(0, 0, w, h); rt.scissorTest = true; R.setRenderTarget(rt); R.clear(); R.render(v.scene, v.camera);
    const c = v.camera; uni.c.value = rt.texture; uni.d.value = rt.depthTexture; uni.full.value.set(maxW, maxH); uni.part.value.set(w, h); uni.near.value = c.near; uni.far.value = c.far; uni.tanH.value = Math.tan(c.fov * Math.PI / 360); uni.asp.value = c.aspect; uni.focus.value = v.focus || 1; uni.blur.value = v.focus ? v.blur : 0; uni.reach.value = v.reach || .5; uni.a.value = null;
    go(occl, ao, w, h); uni.a.value = ao.texture; go(fin, null, w, h);
  };
})();
function draw(v) {
  const dpr = Math.min(devicePixelRatio || 1, 2) * quality, w = Math.round(v.w * dpr), h = Math.round(v.h * dpr);
  if (!w || !h) return;
  if (w > maxW || h > maxH) { maxW = Math.max(w, maxW); maxH = Math.max(h, maxH); R.setSize(maxW, maxH, false); }
  if (v.canvas.width !== w || v.canvas.height !== h) { v.canvas.width = w; v.canvas.height = h; }
  R.toneMappingExposure = v.exposure || 1;
  const pass = (cam, x, y, pw, ph) => { R.setViewport(x, y, pw, ph); R.setScissor(x, y, pw, ph); R.setScissorTest(true); R.clear(); R.render(v.scene, cam); };
  v.camera.aspect = w / h; v.camera.updateProjectionMatrix();
  if (quality > .6 && !v.raw) lens(v, w, h); else pass(v.camera, 0, 0, w, h);
  v.ctx.setTransform(1, 0, 0, 1, 0, 0); v.ctx.clearRect(0, 0, w, h);
  v.ctx.drawImage(R.domElement, 0, maxH - h, w, h, 0, 0, w, h);
  v.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  v.over?.(v.ctx, (cam, x, y, pw, ph) => {
    const a = Math.round(pw * dpr), b = Math.round(ph * dpr); cam.aspect = a / b; cam.updateProjectionMatrix(); pass(cam, 0, 0, a, b);
    v.ctx.drawImage(R.domElement, 0, maxH - b, a, b, x, y, pw, ph);
  });
}
const toScreen = (v, p, cam = v.camera, w = v.w, h = v.h) => { const q = p.clone().project(cam); return {x: (q.x + 1) / 2 * w, y: (1 - q.y) / 2 * h, z: q.z}; };
function label(ctx, text, x, y, colour, size = 17, align = 'left') {
  ctx.font = `600 ${size + 3}px Garamond, serif`; ctx.textAlign = align; ctx.lineJoin = 'round';
  ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(5,7,6,.9)'; ctx.strokeText(text, x, y); ctx.fillStyle = colour; ctx.fillText(text, x, y);
}
const ray = new T.Raycaster();
function hit(v, e, list) {
  const b = v.canvas.getBoundingClientRect();
  ray.setFromCamera(new T.Vector2((e.clientX - b.left) / b.width * 2 - 1, 1 - (e.clientY - b.top) / b.height * 2), v.camera);
  return ray.intersectObjects(list, true)[0];
}
/* A drag turns the scene, a tap chooses something. */
function gestures(v, {tap, hover, limit = [.9, .3]}) {
  const c = v.canvas; let start = null; v.yaw = 0; v.pitch = 0;
  c.addEventListener('pointerdown', e => { start = {x: e.clientX, y: e.clientY, yaw: v.yaw, pitch: v.pitch, moved: false}; });
  addEventListener('pointermove', e => {
    if (!start) return; const dx = e.clientX - start.x, dy = e.clientY - start.y;
    if (Math.hypot(dx, dy) > 6) { if (!start.moved) try { c.setPointerCapture(e.pointerId); } catch {} start.moved = true; }
    if (start.moved) { v.yaw = clamp(start.yaw + dx * .007, -limit[0], limit[0]); v.pitch = clamp(start.pitch + dy * .004, -limit[1], limit[1]); v.dirty = true; }
  });
  addEventListener('pointerup', e => { if (start && !start.moved && e.target === c) tap?.(e); start = null; });
  addEventListener('pointercancel', () => { start = null; });
  c.addEventListener('pointermove', e => { if (!start) hover?.(e); });
}

/* ---------- Sound, off until someone turns it on ---------- */
const snd = (() => {
  let ac, on = false, motor, last = 0; const out = () => ac.destination;
  const noise = (len, freq, q, vol, type = 'bandpass', to) => { if (!on) return; const b = ac.createBuffer(1, ac.sampleRate * len | 0, ac.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 3; const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(); s.buffer = b; f.type = type; f.frequency.value = freq; if (to) f.frequency.linearRampToValueAtTime(to, ac.currentTime + len); f.Q.value = q; g.gain.value = vol; s.connect(f).connect(g).connect(out()); s.start(); };
  $('sound').addEventListener('click', () => { on = !on; $('sound').textContent = on ? 'Sound on' : 'Sound off'; $('sound').setAttribute('aria-pressed', on); if (on) { ac ||= new AudioContext(); ac.resume(); if (!motor) { const o = ac.createOscillator(), f = ac.createBiquadFilter(), g = ac.createGain(); o.type = 'sawtooth'; f.frequency.value = 420; g.gain.value = 0; o.connect(f).connect(g).connect(out()); o.start(); motor = {o, g}; } } else if (motor) motor.g.gain.value = 0; });
  return {clack: (v = 1) => { if (!on || performance.now() - last < 22) return; last = performance.now(); noise(.07, 1500 + Math.random() * 900, 3, .55 * v); noise(.05, 380, 2, .5 * v); }, page: () => noise(.42, 1800, .7, .16, 'bandpass', 5200), motor: s => { if (motor) { motor.g.gain.setTargetAtTime(on && s > .05 && $('field').__v.seen ? .025 : 0, ac.currentTime, .08); motor.o.frequency.setTargetAtTime(52 + s * 46, ac.currentTime, .08); } }};
})();

/* ---------- Surfaces, made here rather than photographed ---------- */
function field(n, cells, octaves, seed = 1) {
  const out = new Float32Array(n * n); let amp = 1, total = 0;
  for (let o = 0; o < octaves; o++) {
    const g = cells << o, lat = new Float32Array(g * g); let s = seed * 7919 + o * 104729; const mixer = () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
    for (let i = 0; i < lat.length; i++) lat[i] = mixer();
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const fx = x / n * g, fy = y / n * g, x0 = fx | 0, y0 = fy | 0, kx = smooth(fx - x0), ky = smooth(fy - y0), x1 = (x0 + 1) % g, y1 = (y0 + 1) % g;
      out[y * n + x] += amp * mix(mix(lat[y0 * g + x0], lat[y0 * g + x1], kx), mix(lat[y1 * g + x0], lat[y1 * g + x1], kx), ky);
    }
    total += amp; amp *= .55;
  }
  return out.map(v => v / total);
}
function texture(n, f, {colour = false, rep = 1} = {}) {
  const c = document.createElement('canvas'); c.width = c.height = n; const x = c.getContext('2d'), d = x.createImageData(n, n);
  for (let i = 0; i < n * n; i++) { const p = f(i % n, i / n | 0, i); d.data[i * 4] = p[0]; d.data[i * 4 + 1] = p[1]; d.data[i * 4 + 2] = p[2]; d.data[i * 4 + 3] = 255; }
  x.putImageData(d, 0, 0); return canvasTexture(c, colour, rep);
}
function canvasTexture(c, colour = true, rep = 1) {
  const t = new T.CanvasTexture(c); if (colour) t.colorSpace = T.SRGBColorSpace;
  t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.setScalar(rep); t.anisotropy = 8; return t;
}
const bumps = (n, h, k, rep) => texture(n, (x, y) => {
  const a = h[y * n + (x + 1) % n] - h[y * n + (x + n - 1) % n], b = h[((y + 1) % n) * n + x] - h[((y + n - 1) % n) * n + x], l = Math.hypot(a * k, b * k, 1);
  return [(-a * k / l + 1) * 127.5, (b * k / l + 1) * 127.5, (1 / l + 1) * 127.5];
}, {rep});
const sheet = (w, h, f) => { const c = document.createElement('canvas'); c.width = w; c.height = h; f(c.getContext('2d'), w, h); return c; };

/* ---------- Light: a studio with softboxes, and a late afternoon outdoors ---------- */
const pm = new T.PMREMGenerator(R);
function studio() {
  const s = new T.Scene(); s.add(new T.Mesh(new T.BoxGeometry(20, 12, 20), new T.MeshBasicMaterial({color: 0x1a2427, side: T.BackSide})));
  const box = (x, y, z, w, h, power, tint = 0xffffff) => { const m = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({color: new T.Color(tint).multiplyScalar(power), side: T.DoubleSide})); m.position.set(x, y, z); m.lookAt(0, 0, 0); s.add(m); };
  box(0, 5.8, 0, 9, 4, 7); box(-9, 2.5, 3, 3, 7, 6, 0xdff3ff); box(9, 3, 1, 1.2, 8, 9, 0xffefd8); box(2, 2, 9.5, 8, 1.2, 4); box(-3, 3, -9.5, 9, 2, 3, 0xcfe9ee);
  return pm.fromScene(s, .02).texture;
}
let studioEnv, dayEnv, realStudio;
/* studio.png holds a photographed light: colour in the top half, brightness exponent in the bottom half. */
const loadStudio = () => realStudio ||= new Promise((ok, no) => { const im = new Image(); im.onload = () => {
  const w = im.width, h = im.height / 2, c = sheet(w, h * 2, x => x.drawImage(im, 0, 0)), p = c.getContext('2d').getImageData(0, 0, w, h * 2).data, f = new Float32Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4, o = ((h - 1 - y) * w + x) * 4, e = 2 ** (p[i + w * h * 4] - 128) / 255; f[o] = p[i] * e; f[o + 1] = p[i + 1] * e; f[o + 2] = p[i + 2] * e; f[o + 3] = 1; }
  const t = new T.DataTexture(f, w, h, T.RGBAFormat, T.FloatType); t.mapping = T.EquirectangularReflectionMapping; t.magFilter = t.minFilter = T.LinearFilter; t.colorSpace = T.LinearSRGBColorSpace; t.needsUpdate = true; ok(pm.fromEquirectangular(t).texture); t.dispose(); }; im.onerror = no; im.src = 'light/studio.png'; });
const inStudio = (s, power = 1, turn = 0) => { s.environment = studioEnv ||= studio(); s.environmentIntensity = power * .8; loadStudio().then(t => { s.environment = t; s.environmentIntensity = power; s.environmentRotation.y = turn; }, () => {}); };
function keyLight(s, x, y, z, span, power = 2.5, colour = 0xfff4e6, size = 2048) {
  const l = new T.DirectionalLight(colour, power); l.position.set(x, y, z); l.castShadow = true; l.shadow.mapSize.set(size, size);
  Object.assign(l.shadow.camera, {left: -span, right: span, top: span, bottom: -span, near: .5, far: 80}); l.shadow.radius = 5; l.shadow.bias = -.0004; l.shadow.normalBias = .02;
  s.add(l, l.target); return l;
}
const mesh = (g, m, x = 0, y = 0, z = 0, cast = true) => { const o = new T.Mesh(g, m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = cast; return o; };
const metal = (color, roughness = .25, more = {}) => new T.MeshPhysicalMaterial({color, metalness: 1, roughness, ...more});
const gloss = (color, roughness = .35, more = {}) => new T.MeshPhysicalMaterial({color, roughness, clearcoat: 1, clearcoatRoughness: .08, ...more});
const between = (a, b, r, m, seg = 10) => { const d = b.clone().sub(a), o = mesh(new T.CylinderGeometry(r, r, d.length(), seg), m); o.position.copy(a).addScaledVector(d, .5); o.quaternion.setFromUnitVectors(V(0, 1, 0), d.normalize()); return o; };
const softFloor = (s, size, opacity, glow = 0) => { if (glow) { const h = field(256, 20, 4, 41), g = new T.Mesh(new T.PlaneGeometry(glow * 1.75, glow * 1.35).rotateX(-Math.PI / 2), new T.MeshPhysicalMaterial({color: 0x0a0e0c, roughness: 1, specularIntensity: .22, roughnessMap: texture(256, (x, y, i) => { const k = 150 + h[i] * 105; return [k, k, k]; }, {rep: 5}), envMapIntensity: .3, opacity: .55, transparent: true, alphaMap: canvasTexture(sheet(256, 256, c => { const q = c.createRadialGradient(128, 128, 10, 128, 128, 126); q.addColorStop(0, '#fff'); q.addColorStop(.45, '#cfcfcf'); q.addColorStop(.78, '#444'); q.addColorStop(1, '#000'); c.fillStyle = q; c.fillRect(0, 0, 256, 256); }), false)})); g.receiveShadow = true; g.position.y = -.004; s.add(g); return g; } if (false) { const g = new T.Mesh(new T.PlaneGeometry(glow, glow * .72).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({toneMapped: false, transparent: true, depthWrite: false, opacity: .34, map: canvasTexture(sheet(256, 256, c => { const q = c.createRadialGradient(128, 128, 0, 128, 128, 128); q.addColorStop(0, 'rgba(205,190,255,1)'); q.addColorStop(.45, 'rgba(165,140,255,.32)'); q.addColorStop(1, 'rgba(150,130,255,0)'); c.fillStyle = q; c.fillRect(0, 0, 256, 256); }))})); g.position.y = -.004; s.add(g); } const f = new T.Mesh(new T.PlaneGeometry(size, size), new T.ShadowMaterial({opacity})); f.rotation.x = -Math.PI / 2; f.receiveShadow = true; s.add(f); return f; };

/* ==================== 0. The network behind everything ====================
   Thousands of neurons hold one shape per section. Scrolling between sections re-forms them into the next shape. */
addView($('net'), v => {
  const phone = innerWidth < 700, S = phone ? 64 : 96, N = S * S, HALO = Math.round(N * .3), K = 9, TAU = Math.PI * 2, s = v.scene; v.raw = true;
  let sd = 77; const rnd = () => (sd = sd * 16807 % 2147483647) / 2147483647, gauss = () => (rnd() + rnd() + rnd() - 1.5) * 1.2;
  const data = new Float32Array(N * K * 4), put = (k, i, x, y, z, q = 1) => { const o = (k * N + i) * 4; data[o] = x; data[o + 1] = y; data[o + 2] = z; data[o + 3] = q; }, get = (k, i) => { const o = (k * N + i) * 4; return [data[o], data[o + 1], data[o + 2]]; };
  const links = Array.from({length: K}, () => []), join = (k, a, b) => links[k].push(a, b);
  const nearest = (k, ids, m, far) => { const P = ids.map(i => get(k, i)); ids.forEach((a, i) => { const best = []; for (let j = 0; j < ids.length; j++) { if (j === i) continue; const d = (P[i][0] - P[j][0]) ** 2 + (P[i][1] - P[j][1]) ** 2 + (P[i][2] - P[j][2]) ** 2; if (d > far * far) continue; if (best.length < m) { best.push([d, j]); best.sort((x, y) => x[0] - y[0]); } else if (d < best[m - 1][0]) { best[m - 1] = [d, j]; best.sort((x, y) => x[0] - y[0]); } } best.forEach(([, j]) => { if (a < ids[j] || rnd() < .4) join(k, a, ids[j]); }); }); };
  const every = (n, from = 0, to = N) => { const a = []; for (let i = from; i < to; i += n) a.push(i); return a; };
  /* 0  a Purkinje-like neuron, grown by space colonisation */
  { const X = [], Y = [], Z = [], up = [], need = [], A = 1500; for (let i = 0; i < A; i++) { const a = (rnd() * 1.72 - .86) * 1.05, q = 1.1 + 4.5 * Math.sqrt(rnd()) * (.86 + .14 * Math.cos(a * 5)); need.push({x: Math.sin(a) * q * .98, y: -2.55 + Math.cos(a) * q, z: gauss() * .22, d: 1e9, n: 0}); }
    const node = (x, y, z, u) => { X.push(x); Y.push(y); Z.push(z); up.push(u); const n = X.length - 1; need.forEach(q => { if (!q) return; const d = (q.x - x) ** 2 + (q.y - y) ** 2 + (q.z - z) ** 2; if (d < q.d) { q.d = d; q.n = n; } }); return n; };
    let last = node(0, -2.55, 0, -1); for (let i = 1; i < 9; i++) last = node(.03 * Math.sin(i), -2.55 + i * .1, 0, last);
    for (let it = 0; it < 240 && X.length < 3000; it++) { const pull = new Map(); need.forEach((q, i) => { if (!q) return; if (q.d < .0075) { need[i] = null; return; } if (q.d > 9) return; const l = Math.sqrt(q.d), v0 = pull.get(q.n) || [0, 0, 0]; v0[0] += (q.x - X[q.n]) / l; v0[1] += (q.y - Y[q.n]) / l; v0[2] += (q.z - Z[q.n]) / l; pull.set(q.n, v0); }); if (!pull.size) break; pull.forEach((d, n) => { const l = Math.hypot(...d) || 1, j = .16; node(X[n] + (d[0] / l + (rnd() - .5) * j) * .062, Y[n] + (d[1] / l + (rnd() - .5) * j) * .062, Z[n] + d[2] / l * .062, n); }); }
    const D = X.length, load = new Float32Array(D).fill(1); for (let i = D - 1; i > 0; i--) load[up[i]] += load[i]; const wide = i => .0035 + .0021 * Math.pow(load[i], .46);
    let ax = 0, ay = -2.62, prev = 0; const axon = []; for (let i = 0; i < 46; i++) { ax += Math.sin(i * .35) * .012 + (rnd() - .5) * .012; ay -= .052; axon.push([ax, ay]); }
    let sum = 0; const acc = []; for (let i = 1; i < D; i++) { sum += Math.max(0, wide(i) - .006); acc.push(sum); }
    for (let i = 0; i < N; i++) { if (i < D && i < N * .62) { put(0, i, X[i], Y[i], Z[i], 1); if (i) join(0, up[i], i); } else if (i % 9 === 0) { const a = rnd() * TAU, q = Math.sqrt(rnd()); put(0, i, Math.cos(a) * q * .15, -2.6 + Math.sin(a) * q * .2, gauss() * .05, 1); } else if (i % 23 === 0) { const q = axon[rnd() * axon.length | 0]; put(0, i, q[0] + gauss() * .006, q[1], 0, .9); } else { const t = rnd() * sum; let a = 0, b = acc.length - 1; while (a < b) { const m = a + b >> 1; if (acc[m] < t) a = m + 1; else b = m; } const n = a + 1, u = up[n], k = rnd(), w = wide(n), o = (rnd() - .5) * 2 * w, dx = X[n] - X[u], dy = Y[n] - Y[u], l = Math.hypot(dx, dy) || 1; put(0, i, mix(X[u], X[n], k) - dy / l * o, mix(Y[u], Y[n], k) + dx / l * o, mix(Z[u], Z[n], k), .95); } } }
  /* 1  the logistic map splitting into many futures */
  for (let i = 0; i < N; i++) { const t = (i % (N / 8)) / (N / 8), r = 2.75 + 1.25 * Math.pow(t, .72); let x = rnd(); for (let j = 0; j < 160 + (i % 64); j++) x = r * x * (1 - x); put(1, i, (t - .5) * 8.6, (x - .52) * 5, gauss() * .12, i % 41 ? .62 : 1.7); }
  nearest(1, every(phone ? 5 : 7), 2, .5);
  /* 2  a deep network, layer by layer */
  { const w = [7, 13, 17, 13, 9, 5], tot = w.reduce((a, b) => a + b * b, 0), first = []; let i = 0; w.forEach((n, l) => { first.push(i); for (let q = 0; q < n * n; q++) put(2, i++, (l - 2.5) * 1.65, ((q % n) / (n - 1) - .5) * n * .24, ((q / n | 0) / (n - 1) - .5) * n * .24, 1.7); }); for (; i < N; i++) { const l = i % 5, a = rnd(), b = w[l], c = w[l + 1]; put(2, i, (l - 2.5 + a) * 1.65, mix((rnd() - .5) * b * .24, (rnd() - .5) * c * .24, a), mix((rnd() - .5) * b * .24, (rnd() - .5) * c * .24, a), .32); }
    for (let l = 0; l < 5; l++) for (let q = 0; q < (phone ? 150 : 300); q++) join(2, first[l] + (rnd() * w[l] ** 2 | 0), first[l + 1] + (rnd() * w[l + 1] ** 2 | 0)); }
  /* 3  a loss landscape */
  const hill = (x, z) => 1.05 * Math.sin(x * 1.05 + .6) * Math.cos(z * .95) + .5 * Math.sin(x * 2.1 - z * 1.4) + .09 * (x * x + z * z) - 1.4 - 1.5 * Math.exp(-((x - .7) ** 2 + (z - .5) ** 2) * 1.2);
  for (let i = 0; i < N; i++) { const x = ((i % S) / (S - 1) - .5) * 8, z = ((i / S | 0) / (S - 1) - .5) * 8; put(3, i, x, hill(x, z), z, (i % S) % 8 || (i / S | 0) % 8 ? .55 : 1.5); if ((i / S | 0) % 4 === 0 && i % S < S - 1) join(3, i, i + 1); if ((i % S) % 4 === 0 && i + S < N) join(3, i, i + S); }
  /* 4  the Hopf fibration, circles that all link one another */
  { const F = phone ? 32 : 48, M = N / F; for (let i = 0; i < N; i++) { const f = i / M | 0, m = i % M, th = .32 + 1.15 * ((f % 4) / 3), ph = f * 2.39996, a = m / M * TAU, c1 = Math.cos(th / 1), s1 = Math.sin(th / 1), X = c1 * Math.cos(a + ph), Y = c1 * Math.sin(a + ph), Z = s1 * Math.cos(a), W = s1 * Math.sin(a), q = 1.75 / (1.28 - W); put(4, i, X * q * .95, Z * q * .95, Y * q * .95, m % 16 ? .5 : 1.35); join(4, i, m === M - 1 ? i - M + 1 : i + 1); } }
  /* 5  a branching tree */
  { const seg = []; const grow = (p, d, len, depth) => { const e = p.map((q, i) => q + d[i] * len); seg.push([p, e, depth]); if (depth > 5) return; const n = depth < 2 ? 3 : 2; for (let j = 0; j < n; j++) { const f = d.map((q, i) => q * .86 + (rnd() - .5) * (i === 1 ? .95 : i ? .7 : .2)); f[0] = Math.abs(f[0]) * .8 + .32; const l = Math.hypot(...f); grow(e, f.map(q => q / l), len * (.74 + rnd() * .16), depth + 1); } }; for (let r = 0; r < 4; r++) grow([-4.3, (r - 1.5) * 1.35, (rnd() - .5) * 1.5], [1, 0, 0], 1.75, 0);
    const tot = seg.reduce((a, q) => a + Math.pow(.8, q[2]), 0); let i = 0, acc = 0; seg.forEach((q, j) => { acc += Math.pow(.8, q[2]); const to = Math.min(N, Math.round(acc / tot * N)), a = i, n = to - i; for (; i < to; i++) { const t = (i - a) / Math.max(1, n), w = .055 * Math.pow(.72, q[2]); put(5, i, mix(q[0][0], q[1][0], t) + gauss() * w, mix(q[0][1], q[1][1], t) + gauss() * w, mix(q[0][2], q[1][2], t) + gauss() * w, i === a ? 1.6 : .55); if (i > a) join(5, i - 1, i); } }); }
  /* 6  the Lorenz attractor */
  { const T0 = 6, L = N / T0; for (let c = 0; c < T0; c++) { let x = .6 + c * .37, y = 1, z = 20 + c; for (let j = 0; j < 900; j++) { const dx = 10 * (y - x), dy = x * (28 - z) - y, dz = x * y - 8 / 3 * z; x += dx * .006; y += dy * .006; z += dz * .006; } for (let j = 0; j < L; j++) { for (let q = 0; q < 2; q++) { const dx = 10 * (y - x), dy = x * (28 - z) - y, dz = x * y - 8 / 3 * z; x += dx * .0045; y += dy * .0045; z += dz * .0045; } const i = c * L + j | 0; put(6, i, x * .165, (z - 25) * .15, y * .13, j % 40 ? .5 : 1.4); if (j) join(6, i - 1, i); } } }
  /* 7  a Mobius strip */
  { const B = phone ? 8 : 12, M = N / B; for (let i = 0; i < N; i++) { const b = i % B, m = i / B | 0, a = m / M * TAU, q = (b / (B - 1) - .5) * 2.1, R0 = 2.65 + q * Math.cos(a / 2); put(7, i, R0 * Math.cos(a), q * Math.sin(a / 2) * 1.1, R0 * Math.sin(a), b % (B - 1) ? .55 : 1.05); if (i + B < N) join(7, i, i + B); if (b < B - 1 && m % 6 === 0) join(7, i, i + 1); } }
  /* 8  one sphere again, wired through its centre */
  for (let i = 0; i < N; i++) { const y = 1 - 2 * (i + .5) / N, r = Math.sqrt(1 - y * y), a = i * 2.39996, q = i % 5 ? 2.5 : 2.5 * Math.cbrt(rnd()); put(8, i, Math.cos(a) * r * q, y * q, Math.sin(a) * r * q, i % 29 ? .55 : 1.9); }
  nearest(8, every(phone ? 5 : 7), 3, .8);
  const shapes = new T.DataTexture(data, S, S * K, T.RGBAFormat, T.FloatType); shapes.needsUpdate = true;
  const U = {pos: {value: shapes}, at: {value: 0}, t: {value: 0}, px: {value: 1}, box: {value: V(0, 0, 1)}, off: {value: V(0, 0, 0)}, size: {value: 1}, turn: {value: 0}, tip: {value: 0}, glow: {value: 1}, mouse: {value: new T.Vector2(9, 9)}, asp: {value: 1}, burst: {value: 9}, from: {value: new T.Vector2()}, tint: {value: new T.Color()}, flow: {value: 0}, wt: {value: new Float32Array(K)}};
  const place = `uniform sampler2D pos;uniform float at,t,turn,tip,size,asp,burst,flow;uniform vec3 box,off;uniform vec2 mouse,from;
    const int S=${S};const float HALO=${HALO}.;float rn(float n){return fract(sin(n*12.9898)*43758.5453);}
    vec4 one(int i,int k){return texelFetch(pos,ivec2(i%S,i/S+k*S),0);}
    vec3 spin(vec3 p,float a,float b){float c=cos(a),s=sin(a);p.xz=mat2(c,-s,s,c)*p.xz;c=cos(b);s=sin(b);p.yz=mat2(c,-s,s,c)*p.yz;return p;}
    vec3 world(vec4 q,int k,float id){if(k==0)return spin(q.xyz*size,sin(t*.11)*.16,0.)+off;return spin(q.xyz*size,turn,tip)+off;}
    vec4 neuron(int i){float id=float(i),r=rn(id);int k=int(min(floor(at),${K - 2}.));float f=clamp((at-float(k))*1.55-r*.55,0.,1.);f=f*f*f*(f*(f*6.-15.)+10.);
      vec4 a=one(i,k),b=one(i,k+1);vec3 p=mix(world(a,k,id),world(b,k+1,id),f);float m=sin(f*3.14159);
      vec3 w=vec3(sin(p.y*1.3+t*.4+r*6.),cos(p.z*1.1+t*.5+r*4.),sin(p.x*1.2-t*.3+r*9.));p+=w*m*(.16+r*.3)+w*.004;p.z+=m*r*.9;return vec4(p,mix(a.w,b.w,f));}
    float fire(vec4 clip){vec2 n=clip.xy/clip.w;vec2 d=(n-from)*vec2(asp,1.);float w=length(d)-burst*1.9;return exp(-w*w*55.)*exp(-burst*1.1);}`;
  const nodes = new T.BufferGeometry(); nodes.setAttribute('position', new T.BufferAttribute(new Float32Array(N * 3), 3)); nodes.boundingSphere = new T.Sphere(V(0, 0, 0), 1e6);
  const cloud = new T.Points(nodes, new T.ShaderMaterial({glslVersion: T.GLSL3, uniforms: U, transparent: true, depthWrite: false, toneMapped: false, vertexShader: place + `uniform float px;out float lit,fade;flat out float kind;
    void main(){int i=gl_VertexID;float id=float(i);kind=rn(id+.37);vec4 q=neuron(i);vec4 mv=modelViewMatrix*vec4(q.xyz,1.);gl_Position=projectionMatrix*mv;float far=-mv.z;
      vec2 n=gl_Position.xy/gl_Position.w,d=(n-mouse)*vec2(asp,1.);lit=exp(-dot(d,d)*16.)*.8;float s=.0125*(.55+.45*q.w)*px/far;fade=min(1.,s*s/2.2)*smoothstep(14.5,7.,far);gl_PointSize=clamp(max(s,1.5),1.5,7.);}`,
    fragmentShader: `precision highp float;uniform float glow;in float lit,fade;flat in float kind;out vec4 o;
    void main(){vec2 u=gl_PointCoord*2.-1.;float r=dot(u,u);if(r>1.)discard;vec3 c=kind<.78?vec3(.84,.69,.4):vec3(.36,.68,.54);o=vec4(mix(c,vec3(1.,.93,.76),lit*.7),(1.-smoothstep(.45,1.,r))*fade*glow*(.86+lit*.4));}`}));
  const ends = [], T0 = [], W0 = []; links.forEach((l, k) => { const stepN = Math.max(1, Math.ceil(l.length / 2 / (phone ? 5000 : 11000))); for (let j = 0; j < l.length; j += 2 * stepN) { const p = rnd(); for (const e of [0, 1]) { ends.push(l[j], l[j + 1], e); T0.push(p); W0.push(k); } } });
  const lineG = new T.BufferGeometry(); lineG.setAttribute('position', new T.Float32BufferAttribute(ends, 3)); lineG.setAttribute('p', new T.Float32BufferAttribute(T0, 1)); lineG.setAttribute('k', new T.Float32BufferAttribute(W0, 1)); lineG.boundingSphere = new T.Sphere(V(0, 0, 0), 1e6);
  const web = new T.LineSegments(lineG, new T.ShaderMaterial({glslVersion: T.GLSL3, uniforms: U, transparent: true, depthWrite: false, blending: T.AdditiveBlending, toneMapped: false, vertexShader: place + `in float p,k;uniform float wt[${K}];out float e,q,l,w;void main(){w=wt[int(k)];if(w<.01){gl_Position=vec4(9.,9.,9.,1.);return;}vec4 a=neuron(int(position.z<.5?position.x:position.y));gl_Position=projectionMatrix*modelViewMatrix*vec4(a.xyz,1.);vec2 d=(gl_Position.xy/gl_Position.w-mouse)*vec2(asp,1.);l=exp(-dot(d,d)*14.);e=position.z;q=p;}`,
    fragmentShader: `precision highp float;uniform vec3 tint;uniform float t,glow;in float e,q,l,w;out vec4 o;void main(){float h=fract(t*(.22+q*.3)+q*9.)*1.5-.25,s=exp(-pow((e-h)*7.,2.))*step(.93,q);vec3 c=vec3(.52,.42,.23)*(.62+l*.8)+vec3(.32,.78,.56)*s*.95;o=vec4(c*w*glow,1.);}`}));
  cloud.renderOrder = 2; web.renderOrder = 1; cloud.frustumCulled = web.frustumCulled = false; s.add(web, cloud);
  /* each section has its own depth of colour */
  const hues = Array(9).fill(['#070908', '#0c2a1f', '#c9a55c', '#0c2a1f']).map(a => a.map(q => new T.Color(q)));
  const bgU = {a: {value: new T.Color()}, b: {value: new T.Color()}, b2: {value: new T.Color()}, t: U.t, asp: U.asp, c: {value: new T.Vector2(.7, .5)}}, bg = new T.Mesh(new T.PlaneGeometry(2, 2), new T.ShaderMaterial({uniforms: bgU, depthTest: false, depthWrite: false, toneMapped: false, vertexShader: 'varying vec2 u;void main(){u=uv;gl_Position=vec4(position.xy,1.,1.);}', fragmentShader: `varying vec2 u;uniform vec3 a,b,b2;uniform float t,asp;uniform vec2 c;float h(vec2 p){return fract(sin(dot(p,vec2(12.98,78.23)))*43758.5);}
    void main(){vec2 p=(u-c)*vec2(asp,1.);vec3 q=vec3(.0019,.0023,.0021)+vec3(.0012,.0058,.0038)*exp(-dot(p,p)*2.);q+=(h(gl_FragCoord.xy)-.5)*.0011;gl_FragColor=vec4(pow(max(q,0.),vec3(1./2.2)),1.);}`})); bg.renderOrder = 0; bg.frustumCulled = false; s.add(bg);
  let gaps = [], shown = 0, tx = 0, ty = 0, sx = 0, sy = 0, burst = 9, dim = 1; const measure = () => { gaps = [...document.querySelectorAll('.syn')].map(g => { const b = g.getBoundingClientRect(); return [b.top + scrollY, b.height]; }); }; measure(); addEventListener('resize', measure); new ResizeObserver(measure).observe(document.body);
  addEventListener('pointermove', e => { U.mouse.value.set(e.clientX / innerWidth * 2 - 1, 1 - e.clientY / innerHeight * 2); tx = U.mouse.value.x; ty = U.mouse.value.y; }, {passive: true}); document.addEventListener('pointerleave', () => U.mouse.value.set(9, 9));
  const wave = (x, y) => { return; U.from.value.set(x / innerWidth * 2 - 1, 1 - y / innerHeight * 2); burst = 0; }; addEventListener('pointerdown', e => wave(e.clientX, e.clientY)); site.wave = wave;
  document.querySelectorAll('#publications li').forEach(l => l.addEventListener('pointerenter', e => { if (burst > .8) wave(e.clientX, e.clientY); }));
  const view = [0, .1, .42, .6, .5, -.12, .1, .45, .3], camZ = 9.4; v.camera.fov = 42; v.camera.near = .2; v.camera.far = 60;
  v.tick = dt => {
    const y = scrollY, vh = innerHeight, narrow = v.w < 760; let at = 0, peak = 0, inside = 0; gaps.forEach(([top, h]) => { const p = clamp((y + vh - top) / (vh + h), 0, 1); at += smooth((p - .05) / .36); const b = Math.sin(Math.PI * clamp(p, 0, 1)); if (b > peak) { peak = b; inside = p; } });
    const go = calm ? 1 : 1 - Math.exp(-dt * 7); shown = mix(shown, at, go); if (Math.abs(shown - at) < .0004) shown = at; if (!calm) U.t.value += dt; burst += dt; U.burst.value = burst;
    const hero = 1 - smooth(y / (vh * .75)), lead = Math.max(hero, smooth((peak - .25) / .5)); dim = mix(dim, mix(narrow ? 0 : .055, narrow ? 1 - .72 * hero : 1, lead), go);
    U.at.value = Math.min(shown, K - 1 - .0001); U.glow.value = dim; U.asp.value = v.w / v.h; const wt = U.wt.value; for (let k = 0; k < K; k++) wt[k] = clamp(1.15 - Math.abs(shown - k) * 5, 0, 1) * [1.25, .16, .34, .42, .4, .7, .42, .5, .22][k];
    const i = Math.min(K - 2, Math.floor(shown)), f = smooth(shown - i); U.tint.value.lerpColors(hues[i][2], hues[i + 1][2], f); bgU.a.value.lerpColors(hues[i][0], hues[i + 1][0], f); bgU.b.value.lerpColors(hues[i][1], hues[i + 1][1], f); bgU.b2.value.lerpColors(hues[i][3], hues[i + 1][3], f);
    const th = Math.tan(v.camera.fov * Math.PI / 360), hh = camZ * th, hw = hh * v.w / v.h; U.px.value = v.h * Math.min(devicePixelRatio || 1, 2) * quality / (2 * th);
    const b = $('me').getBoundingClientRect(); U.box.value.set((b.left + b.width / 2) / v.w * 2 * hw - hw, hh - (b.top + b.height / 2) / v.h * 2 * hh, b.width / v.w * 2 * hw);
    const q = lead * (1 - hero), fit = Math.min(1, hw / 4.6); U.size.value = fit * mix(1.12, .84, q) * (1 + .16 * smooth((inside - .5) * 2) * q); U.off.value.set(narrow ? 0 : mix(hw * .57, hw * .3, q), narrow ? mix(-hh * .1, hh * .2, q) : mix(.02, .38, q), 0);
    sx = mix(sx, tx, calm ? 1 : 1 - Math.exp(-dt * 3)); sy = mix(sy, ty, calm ? 1 : 1 - Math.exp(-dt * 3)); U.turn.value = Math.sin(U.t.value * .13) * .35 * .6 + mix(view[i], view[i + 1], f) + (inside - .5) * .5 * q; U.tip.value = .32 + Math.sin(U.t.value * .1) * .08;
    v.camera.position.set(sx * .28 * (1 - hero), sy * .2 * (1 - hero), camZ); v.camera.lookAt(0, 0, 0); bgU.c.value.set(narrow ? .5 : .7 + sx * .03, .55 + sy * .03);
    document.documentElement.style.setProperty('--tint', '#' + U.tint.value.getHexString()); $('bar').style.transform = `scaleX(${y / Math.max(1, document.documentElement.scrollHeight - vh)})`;
  };
});

/* ==================== 1. The decision path, as a track ==================== */
addView($('track'), v => {
  const {scene: s, canvas} = v; inStudio(s, .62, 2.2); v.reach = .6; keyLight(s, -5, 13, 7, 12, 1.9);
  const steel = metal(0xd9b56a, .24), spineM = metal(0x7d6536, .4), glass = new T.MeshPhysicalMaterial({color: PINK, roughness: .06, metalness: 0, transparent: true, opacity: .62, clearcoat: 1, emissive: PINK, emissiveIntensity: .38, envMapIntensity: 1.6});
  const world = new T.Group(), mirror = new T.Group(); mirror.scale.y = -1; s.add(world, mirror);
  const faint = (m, o) => { const c = m.clone(); c.transparent = true; c.opacity = o; c.depthWrite = false; return c; }, steelR = faint(steel, .13), spineR = faint(spineM, .1), glassR = faint(glass, .1);
  const shade = softFloor(s, 60, .55, 22); shade.renderOrder = 6; 

  const ballG = new T.SphereGeometry(.3, 48, 32), scuff = field(256, 8, 5, 4);
  const ball = mesh(ballG, metal(0xe2c078, .2, {roughnessMap: texture(256, (x, y, i) => { const k = 90 + scuff[i] * 165; return [k, k, k]; })}));
  const ghost = mesh(ballG, new T.MeshPhysicalMaterial({color: PINK, transparent: true, opacity: .78, roughness: .03, clearcoat: 1, emissive: PINK, emissiveIntensity: .45}));
  const ring = mesh(new T.TorusGeometry(.62, .055, 16, 64), metal(GOLD, .18)); ring.rotation.y = Math.PI / 2;
  world.add(ball, ghost, ring); const ballR = ball.clone(), ghostR = ghost.clone(), ringR = ring.clone(); [ballR, ghostR, ringR].forEach(b => { b.material = faint(b.material, .16); b.castShadow = false; }); mirror.add(ballR, ghostR, ringR);
  let obs, cf, m, parts = [], t = 11, ride = 0, riding = false;
  const at = (path, k) => { k = clamp(k, 0, 40); const i = Math.min(39, k | 0), f = k - i, p = path.pts, q = j => p[clamp(j, 0, 40)], c = (a, b, d, e) => .5 * (2 * b + (d - a) * f + (2 * a - 5 * b + 4 * d - e) * f * f + (3 * b - a - 3 * d + e) * f * f * f), [a, b, d, e] = [q(i - 1), q(i), q(i + 1), q(i + 2)]; return V(mix(b.x, d.x, f), c(a.y, b.y, d.y, e.y), c(a.z, b.z, d.z, e.z)); };
  function rails(path, from, matA, matB) {
    const n = Math.max(12, Math.round((40 - from) * 6)), L = [], Q = [], C = [], g = new T.Group();
    for (let i = 0; i <= n; i++) { const k = mix(from, 40, i / n), p = at(path, k), d = at(path, k + .05).sub(at(path, k - .05)), side = V(-d.z, 0, d.x).normalize().multiplyScalar(.2); L.push(p.clone().add(side)); Q.push(p.clone().sub(side)); C.push(p.clone().add(V(0, -.24, 0))); }
    [[L, .045, matA], [Q, .045, matA], [C, .075, matB]].forEach(([p, r, mt]) => g.add(mesh(new T.TubeGeometry(new T.CatmullRomCurve3(p), n, r, 10), mt)));
    const days = 40 - Math.ceil(from) + 1, tie = new T.InstancedMesh(new T.CylinderGeometry(.028, .028, 1, 8), matB, days * 3), o = new T.Object3D(); let j = 0;
    const strut = (a, b) => { const d = b.clone().sub(a); o.position.copy(a).addScaledVector(d, .5); o.scale.set(1, d.length(), 1); o.quaternion.setFromUnitVectors(V(0, 1, 0), d.normalize()); o.updateMatrix(); tie.setMatrixAt(j++, o.matrix); };
    for (let k = Math.ceil(from); k <= 40; k++) { const p = at(path, k), d = at(path, k + .05).sub(at(path, k - .05)), e = V(-d.z, 0, d.x).normalize().multiplyScalar(.2), a = p.clone().add(e), b = p.clone().sub(e), c = p.clone().add(V(0, -.24, 0)); strut(a, b); strut(a, c); strut(b, c); }
    tie.castShadow = true; g.add(tie);
    const legs = []; for (let k = Math.ceil(from / 4) * 4 + (from ? 4 : 0); k <= 40; k += 4) legs.push(at(path, k));
    const leg = new T.InstancedMesh(new T.CylinderGeometry(.05, .05, 1, 12), matB, legs.length * 2), foot = new T.InstancedMesh(new T.CylinderGeometry(.17, .2, .05, 24), matB, legs.length * 2); o.quaternion.identity();
    legs.forEach((p, i) => [-1, 1].forEach((q, w) => { const a = V(p.x, 0, p.z + q * .42), b = V(p.x, p.y - .26, p.z), d = b.clone().sub(a); o.position.copy(a).addScaledVector(d, .5); o.scale.set(1, d.length(), 1); o.quaternion.setFromUnitVectors(V(0, 1, 0), d.normalize()); o.updateMatrix(); leg.setMatrixAt(i * 2 + w, o.matrix); o.position.copy(a).setY(.025); o.scale.setScalar(1); o.quaternion.identity(); o.updateMatrix(); foot.setMatrixAt(i * 2 + w, o.matrix); }));
    leg.castShadow = true; g.add(leg, foot); return g;
  }
  function build(keep) {
    if (!site.market) return; const old = m; m = site.market;
    const all = [...m.obs.W, ...m.cf.W], lo = Math.min(...all), hi = Math.max(...all), P = (W, z) => ({pts: W.map((w, i) => V((i / 40 - .5) * 17, 1 + (w - lo) / (hi - lo || 1) * 4.1, z(i)))});
    obs = P(m.obs.W, () => 0); cf = P(m.cf.W, i => smooth((i - m.day) / 5) * 1.9);
    parts.forEach(p => { p.removeFromParent(); p.traverse(o => { o.geometry?.dispose(); o.dispose?.(); }); }); parts = [];
    const a = rails(obs, 0, steel, spineM), b = rails(cf, m.day, glass, glass); world.add(a, b); parts.push(a, b);
    [a, b].forEach(g => { const r = g.clone(); r.traverse(o => { o.castShadow = o.receiveShadow = false; if (o.material) o.material = o.material === steel ? steelR : o.material === spineM ? spineR : glassR; }); mirror.add(r); parts.push(r); });
    if (!keep || !old || old.day !== m.day) t = Math.max(0, m.day - 2); v.dirty = true;
  }
  document.addEventListener('market', () => build(true)); build();
  gestures(v, {limit: [.75, .3], tap: e => {
    const b = canvas.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top; let best = 0, d = 1e9;
    for (let i = 1; i <= 40; i++) { const p = toScreen(v, at(obs, i)), q = Math.hypot((p.x - x), (p.y - y) * .25); if (q < d) { d = q; best = i; } }
    site.setDay(best - 1);
  }});
  $('ride').addEventListener('click', () => { riding = !riding; $('ride').setAttribute('aria-pressed', riding); $('ride').textContent = riding ? 'Step off' : 'Ride the what-if'; if (riding) t = Math.max(0, m.day - 5); v.dirty = true; });
  v.tick = dt => {
    if (!obs) return;
    if (!calm || riding) { t += dt * (riding ? 2.6 : 4.2); if (t > 43) t = Math.max(0, m.day - (riding ? 5 : 2)); }
    const put = (o, r, path, spin) => { const p = at(path, t).add(V(0, .3, 0)); o.position.copy(p); o.rotation.z = -spin * t; r.position.copy(p); r.rotation.copy(o.rotation); };
    put(ball, ballR, obs, 1.4); put(ghost, ghostR, cf, 1.4); ghost.visible = ghostR.visible = t >= m.day;
    const f = at(obs, m.day); ring.position.copy(f).add(V(0, .22, 0)); ringR.position.copy(ring.position);
    ride = mix(ride, riding ? 1 : 0, 1 - Math.exp(-dt * 2.4)); if (Math.abs(ride - riding) < .002) ride = +riding;
    const aspect = v.w / v.h, narrow = clamp((1.9 - aspect) / 1.2, 0, 1), yaw = -.3 + v.yaw - narrow * .55, pitch = .26 + v.pitch * .8 + narrow * .06;
    v.camera.fov = mix(26, 62, ride); const d = Math.max(15.4, mix(20.5, 15.2, narrow) / (2 * Math.tan(13 * Math.PI / 180) * aspect) + 3), c = V(mix(.6, .3, narrow), 2.35, .5);
    const wide = V(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(d).add(c);
    const k = Math.min(t, 40), pos = at(cf, k - 1.7).add(V(-.35, 1.05, .55)), aim = at(cf, k + 2.4).add(V(k > 37.6 ? k - 37.6 : 0, .35, 0));
    v.camera.position.lerpVectors(wide, pos, smooth(ride)); v.camera.lookAt(c.lerp(aim, smooth(ride)));
  };
  v.over = ctx => {
    if (!obs || ride > .4) return; const a = toScreen(v, at(obs, 40)), b = toScreen(v, at(cf, 40)), f = toScreen(v, at(obs, m.day).add(V(0, 1.05, 0))), sm = v.w < 600, size = sm ? 15 : 18;
    label(ctx, 'Day ' + (m.day + 1), f.x, f.y, GOLD, size, 'center');
    let dy = b.y - a.y; const gap = Math.abs(dy) < 26 ? 13 * Math.sign(dy || 1) : 0, x = sm ? v.w - 8 : null, al = sm ? 'right' : 'left', num = w => (w < 0 ? '\u2212' : '+') + Math.abs(w).toFixed(1);
    label(ctx, `What happened ${num(m.obs.W[40])}`, x ?? a.x + 20, a.y - gap - (sm ? 26 : 0), '#ece6d6', size, al);
    label(ctx, `What if ${num(m.cf.W[40])}`, x ?? b.x + 20, b.y + gap + (sm ? 26 : 4), '#6dc29b', size, al);
  };
});

/* ==================== 2. Four cells and a meter ==================== */
addView($('bench'), v => {
  const {scene: s} = v; inStudio(s, .95, 1.2); keyLight(s, -5, 9, 6, 7, 1.9); softFloor(s, 60, .55, 13);
  const names = ['2', '3', '5', '6'], wraps = [0x0d3a2a, 0x0d3a2a, 0x0d3a2a, 0x0d3a2a], bench = new T.Group(); s.add(bench);
  const lines = field(256, 4, 4, 9), steelMap = texture(256, (x, y) => { const k = 120 + lines[(y * 7 % 256) * 256 + (x >> 5)] * 120; return [k, k, k]; });
  const tin = metal(0xd9dcdc, .32, {roughnessMap: steelMap}), nickel = metal(0xf0ede6, .18), black = gloss(0x111415, .5), copper = metal(0xc77742, .3);
  const profile = [[0, 0], [.56, 0], [.6, .04], [.6, 3.72], [.585, 3.78], [.54, 3.83], [.54, 3.9], [.59, 3.95], [.6, 4], [.6, 4.22], [.57, 4.28], [.47, 4.3], [.46, 4.27]].map(p => new T.Vector2(...p));
  const foil = canvasTexture(sheet(512, 256, (c, w, h) => { for (let x = 0; x < w; x += 4) { c.fillStyle = ['#2b2523', '#b76a3b', '#39302c', '#8e5230'][x / 4 % 4]; c.fillRect(x, 0, 4, h); } c.globalAlpha = .12; for (let i = 0; i < 500; i++) { c.fillStyle = i % 2 ? '#fff' : '#000'; c.fillRect(Math.random() * w, 0, 1, h); } }));
  const cells = names.map((n, i) => {
    const g = new T.Group(); g.position.set((i - 1.5) * 1.55 - 1.1, 0, -.1); g.userData.i = i;
    const open = 1.75, sleeve = new T.CylinderGeometry(.622, .622, 3.62, 72, 1, true, open / 2, Math.PI * 2 - open), side = gloss(wraps[i], .38, {side: T.DoubleSide});
    g.add(mesh(new T.LatheGeometry(profile.slice(3), 72), tin), mesh(new T.CylinderGeometry(.56, .56, .06, 48), tin, 0, .03), mesh(sleeve, side, 0, 1.85), mesh(new T.CylinderGeometry(.5, .5, 3.6, 64), new T.MeshPhysicalMaterial({map: foil, metalness: .75, roughness: .38, clearcoat: .6}), 0, 1.85));
    const charge = mesh(new T.CylinderGeometry(.535, .535, 1, 64, 1, true), new T.MeshPhysicalMaterial({color: GOLD, emissive: GOLD, emissiveIntensity: .55, transparent: true, opacity: .72, roughness: .1, clearcoat: 1}), 0, .5, 0, false); g.add(charge);
    const shell = mesh(new T.CylinderGeometry(.612, .612, 3.62, 48, 1, true, -open / 2, open), new T.MeshPhysicalMaterial({color: 0xffffff, transparent: true, opacity: .13, roughness: .02, clearcoat: 1, envMapIntensity: 2}), 0, 1.85, 0, false); g.add(shell);
    g.add(mesh(new T.CylinderGeometry(.46, .46, .06, 48), black, 0, 4.25), mesh(new T.CylinderGeometry(.25, .3, .16, 48), nickel, 0, 4.34), mesh(new T.TorusGeometry(.5, .035, 12, 64), nickel, 0, 4.29)); g.children.at(-1).rotation.x = Math.PI / 2;
    for (let k = 0; k < 3; k++) { const h = mesh(new T.CircleGeometry(.04, 16), black, Math.cos(k * 2.09) * .275, 4.35, Math.sin(k * 2.09) * .275, false); h.lookAt(h.position.clone().multiplyScalar(3).setY(6)); g.add(h); }
    bench.add(g); return {g, charge};
  });
  const meter = new T.Group(); meter.position.set(3.35, 0, 1); meter.rotation.y = -.2; bench.add(meter);
  meter.add(mesh(new T.RoundedBoxGeometry(2.3, 3.3, .75, 6, .22), gloss(0x0d3a2a, .42), 0, 1.65), mesh(new T.RoundedBoxGeometry(2.04, 3.02, .78, 6, .18), new T.MeshPhysicalMaterial({color: 0x15191b, roughness: .62}), 0, 1.65, .03));
  const lcd = sheet(512, 256, () => {}), lcdT = canvasTexture(lcd), pen = lcd.getContext('2d');
  meter.add(mesh(new T.RoundedBoxGeometry(1.72, .92, .06, 4, .05), black, 0, 2.52, .42), mesh(new T.PlaneGeometry(1.58, .79), new T.MeshPhysicalMaterial({map: lcdT, roughness: .3, clearcoat: 1, emissive: 0xffffff, emissiveMap: lcdT, emissiveIntensity: .3}), 0, 2.52, .456, false));
  const dial = new T.Group(); dial.position.set(0, 1.28, .42); dial.add(mesh(new T.CylinderGeometry(.46, .5, .14, 64), black), mesh(new T.RoundedBoxGeometry(.17, .16, .84, 4, .05), gloss(0x2a3033, .4), 0, .1), mesh(new T.BoxGeometry(.03, .01, .24), new T.MeshBasicMaterial({color: 0xffffff}), 0, .185, -.27, false)); dial.rotation.x = Math.PI / 2; meter.add(dial);
  for (let i = 0; i < 11; i++) { const a = i / 11 * 6.283; meter.add(mesh(new T.CircleGeometry(.022, 12), new T.MeshBasicMaterial({color: 0xd9dfe0}), Math.cos(a) * .64, 1.28 + Math.sin(a) * .64, .425, false)); }
  [[-.4, 0x16181a], [.4, 0xb08d45]].forEach(([x, c]) => meter.add(mesh(new T.CylinderGeometry(.13, .13, .12, 32).rotateX(Math.PI / 2), gloss(c, .4), x, .42, .44)));
  const clips = [0xb08d45, 0x16181a].map((c, i) => { const g = new T.Group(), a = mesh(new T.RoundedBoxGeometry(.17, .52, .22, 4, .05), gloss(c, .45), 0, .36), b = mesh(new T.ConeGeometry(.075, .3, 20), copper, 0, .02); b.rotation.x = Math.PI; g.add(a, b); bench.add(g); return {g, c, wire: null, i}; });
  let sel = 0, soc = 1, shown = 0, pos = cells[0].g.position.x, dirtyWire = true;
  const cellSync = () => { const i = [...document.querySelectorAll('[data-cell]')].findIndex(b => b.getAttribute('aria-pressed') === 'true'); if (i >= 0) sel = i; };
  document.addEventListener('soc', cellSync);
  const read = () => site.cells[sel][Math.round(soc)];
  function screen() { pen.fillStyle = '#a9b8a0'; pen.fillRect(0, 0, 512, 256); pen.fillStyle = '#18211a'; pen.textAlign = 'left'; pen.font = '600 40px Garamond, serif'; pen.fillText('Cell ' + names[sel], 26, 52); pen.textAlign = 'right'; pen.fillText(Math.round(soc + 1) * 10 + '% charged', 488, 52); pen.font = '700 150px Garamond, serif'; pen.fillText(shown.toFixed(1), 380, 205); pen.font = '600 58px Garamond, serif'; pen.fillText('m\u03a9', 490, 205); lcdT.needsUpdate = true; }
  shown = read(); document.fonts.load('700 40px Garamond').then(() => { screen(); v.dirty = true; }); screen();
  const choose = i => { sel = i; site.pickCell(i); v.dirty = true; };
  gestures(v, {limit: [1.1, .3], tap: e => { const h = hit(v, e, cells.map(c => c.g)); let o = h?.object; while (o && o.userData.i === undefined) o = o.parent; if (o) choose(o.userData.i); }, hover: e => { v.canvas.style.cursor = hit(v, e, cells.map(c => c.g)) ? 'pointer' : 'grab'; }});
  document.addEventListener('soc', () => { v.dirty = true; });
  v.tick = dt => {
    const k = calm ? 1 : 1 - Math.exp(-dt * 9), target = site.soc, tx = cells[sel].g.position.x;
    soc = mix(soc, target, k); if (Math.abs(soc - target) < .01) soc = target;
    const want = site.cells[sel][target], before = shown; shown = Math.abs(shown - want) < .06 ? want : mix(shown, want, k); if (before !== shown || dt === 0) screen();
    if (Math.abs(pos - tx) > .002) { pos = mix(pos, tx, k); dirtyWire = true; }
    cells.forEach(c => { const h = 3.55 * (soc + 1) / 10; c.charge.scale.y = h; c.charge.position.y = .07 + h / 2; });
    if (dirtyWire) {
      dirtyWire = false; meter.updateMatrixWorld();
      clips.forEach(c => { const top = c.i ? V(pos + .52, 4.3, .12) : V(pos, 4.45, -.1), j = meter.localToWorld(V(c.i ? -.4 : .4, .42, .5)); bench.worldToLocal(j); c.g.position.copy(top); c.g.rotation.z = c.i ? -.35 : 0; c.wire?.geometry.dispose(); c.wire?.removeFromParent(); const up = top.clone().add(V(c.i ? .22 : 0, .62, 0)); c.wire = mesh(new T.TubeGeometry(new T.CatmullRomCurve3([up, up.clone().add(V(.15, .6, .15)), V(mix(up.x, j.x, .6), 5 - c.i * .35, .9), V(j.x + (c.i ? -1.25 : 1.3), 2.6, 1.7), V(j.x + (c.i ? -.6 : .55), .35, 2.2), j.clone().add(V(0, 0, .35)), j]), 90, .05, 10), gloss(c.c, .5)); bench.add(c.wire); });
    }
    bench.rotation.y = .16 + v.yaw; const a = v.w / v.h, d = Math.max(13.5, 9.6 / (2 * Math.tan(.244) * a) + 2.5); v.camera.fov = 28;
    v.camera.position.set(0, 3.9 + v.pitch * 9, d); v.camera.lookAt(.1, 2.45, 0);
  };
});

/* ==================== 3. A swarm you can break ==================== */
addView($('swarm'), v => {
  const {scene: s} = v; inStudio(s, .8, .6); v.reach = .4; keyLight(s, -6, 12, 4, 9, 1.9); softFloor(s, 60, .55, 14);
  const N = 20, spots = [], g = new T.Group(); s.add(g); let sd = 5; const rnd = () => (sd = sd * 16807 % 2147483647) / 2147483647;
  for (let i = 0; i < N; i++) { const ring = i < 7 ? 0 : 1, n = ring ? 13 : 7, a = (ring ? i - 7 : i) / n * 6.283 + ring * .2 + (rnd() - .5) * .15, r = (ring ? 4.45 : 2.45) + (rnd() - .5) * .35; spots.push({p: V(Math.cos(a) * r * 1.12, 0, Math.sin(a) * r * .86), a: (rnd() - .5) * .8, alive: true, drop: 0, lit: 0}); }
  const pcb = field(256, 6, 4, 3), art = canvasTexture(sheet(512, 384, (c, w, h) => {
    c.fillStyle = '#0c4a38'; c.fillRect(0, 0, w, h); c.strokeStyle = '#1a7357'; c.lineWidth = 4; let q = 11; const r = () => (q = q * 16807 % 2147483647) / 2147483647;
    for (let i = 0; i < 46; i++) { let x = r() * w, y = r() * h; c.beginPath(); c.moveTo(x, y); for (let j = 0; j < 3; j++) { const l = (r() - .5) * 170; if (j % 2) x += l; else y += l; c.lineTo(x, y); } c.stroke(); c.fillStyle = '#d3a955'; c.beginPath(); c.arc(x, y, 5, 0, 7); c.fill(); }
    c.fillStyle = '#d3a955'; for (let i = 0; i < 20; i++) { c.fillRect(66 + i * 19, 12, 11, 11); c.fillRect(66 + i * 19, 29, 11, 11); } [[22, 22], [490, 22], [22, 362], [490, 362]].forEach(p => { c.beginPath(); c.arc(...p, 15, 0, 7); c.fill(); });
  }));
  const kinds = [
    [new T.RoundedBoxGeometry(1.2, .06, .9, 3, .025), new T.MeshPhysicalMaterial({map: art, color: 0xffffff, roughness: .42, clearcoat: .7, clearcoatRoughness: .25, bumpMap: texture(256, (x, y, i) => { const k = pcb[i] * 255; return [k, k, k]; }), bumpScale: .3}), [0, .1, 0]],
    [new T.RoundedBoxGeometry(.36, .07, .36, 3, .015), new T.MeshPhysicalMaterial({color: 0x15181a, roughness: .5}), [-.06, .16, .02]], [new T.BoxGeometry(.24, .05, .16), new T.MeshPhysicalMaterial({color: 0x1b1f22, roughness: .45}), [-.4, .15, .2]],
    [new T.RoundedBoxGeometry(.24, .17, .2, 3, .02), metal(0xd8dcde, .28), [.52, .2, -.22]], [new T.RoundedBoxGeometry(.24, .17, .2, 3, .02), metal(0xd8dcde, .28), [.52, .2, .06]], [new T.BoxGeometry(.86, .13, .07), new T.MeshPhysicalMaterial({color: 0x101314, roughness: .6}), [-.06, .18, -.36]],
    [new T.CylinderGeometry(.045, .045, .06, 16), metal(0xc9b27a, .3), [-.5, .15, -.12]]].map(([geo, mat, o]) => { const m = new T.InstancedMesh(geo, mat, N); m.castShadow = m.receiveShadow = true; m.userData.o = V(...o); g.add(m); return m; });
  const led = new T.InstancedMesh(new T.SphereGeometry(.05, 16, 12), new T.MeshBasicMaterial({toneMapped: false}), N), halo = new T.InstancedMesh(new T.PlaneGeometry(1.1, 1.1).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({transparent: true, depthWrite: false, toneMapped: false, map: canvasTexture(sheet(128, 128, c => { const q = c.createRadialGradient(64, 64, 0, 64, 64, 64); q.addColorStop(0, 'rgba(240,190,100,.9)'); q.addColorStop(.35, 'rgba(220,150,70,.3)'); q.addColorStop(1, 'rgba(220,150,70,0)'); c.fillStyle = q; c.fillRect(0, 0, 128, 128); }))}), N);
  led.frustumCulled = halo.frustumCulled = false; g.add(led, halo);
  const server = new T.Group(); server.add(mesh(new T.RoundedBoxGeometry(1.5, 2.3, 1.5, 5, .08), metal(0x343b3e, .42), 0, 1.2)); const lamps = [];
  for (let i = 0; i < 6; i++) { server.add(mesh(new T.RoundedBoxGeometry(1.34, .27, .05, 3, .02), metal(0x596267, .35), 0, .38 + i * .33, .76)); for (let j = 0; j < 9; j++) server.add(mesh(new T.BoxGeometry(.055, .15, .02), new T.MeshBasicMaterial({color: 0x0b0e0f}), -.3 + j * .09, .38 + i * .33, .785, false)); const l = mesh(new T.SphereGeometry(.03, 12, 8), new T.MeshBasicMaterial({color: GOLD, toneMapped: false}), -.56, .38 + i * .33, .79, false); lamps.push(l); server.add(l); } g.add(server);
  const wireG = new T.BufferGeometry(), wires = new T.LineSegments(wireG, new T.LineBasicMaterial({color: 0xc79a50, transparent: true, opacity: .7, toneMapped: false})); g.add(wires);
  const P = 46, pulse = new T.InstancedMesh(new T.SphereGeometry(.065, 12, 8), new T.MeshBasicMaterial({color: 0xe8bd6e, toneMapped: false}), P), run = []; pulse.frustumCulled = false; g.add(pulse);
  let central = false, up = true, links = [], tilt = 0, rise = 0;
  const near = spots.map((a, i) => spots.map((b, j) => [a.p.distanceTo(b.p), j]).filter(q => q[1] !== i).sort((x, y) => x[0] - y[0]).slice(0, 4).map(q => q[1]));
  function wire() {
    links = []; const ok = i => spots[i].alive; if (central) { if (up) spots.forEach((q, i) => { if (q.alive) links.push([i, -1]); }); } else near.forEach((l, i) => l.forEach(j => { if (ok(i) && ok(j) && (i < j || !near[j].includes(i))) links.push([i, j]); }));
    const pts = []; links.forEach(([a, b]) => { pts.push(spots[a].p.clone().setY(.2), b < 0 ? V(0, 1.1, 0) : spots[b].p.clone().setY(.2)); }); wireG.setFromPoints(pts); wireG.computeBoundingSphere(); run.length = 0;
    const live = spots.filter(q => q.alive).length; let groups = 0; const seen = new Set(); spots.forEach((q, i) => { if (!q.alive || seen.has(i)) return; groups++; const st = [i]; while (st.length) { const n = st.pop(); if (seen.has(n)) continue; seen.add(n); links.forEach(([a, b]) => { if (a === n && b >= 0) st.push(b); if (b === n) st.push(a); }); } });
    $('swarmout').textContent = central && !up ? 'The server is gone, so all of the devices have stopped, including the healthy ones.' : live === 0 ? 'You broke every device. Nothing survives that.' : live === N ? (central ? 'Everything passes through one server. Tap it and see.' : 'Every device talks only to its neighbours. Tap a few to knock them out.') : central ? `${live} of ${N} devices are working, and all of them depend on the server.` : groups === 1 ? `${live} of ${N} devices are working and can still reach each other.` : `${live} of ${N} devices are working, now split into ${groups} groups that carry on separately.`;
    v.dirty = true;
  }
  const reset = () => { spots.forEach(q => { q.alive = true; }); up = true; wire(); };
  const mode = c => { central = c; $('peer').setAttribute('aria-pressed', !c); $('central').setAttribute('aria-pressed', c); reset(); };
  $('peer').addEventListener('click', () => mode(false)); $('central').addEventListener('click', () => mode(true)); $('mend').addEventListener('click', reset);
  $('break').addEventListener('click', () => { const l = spots.filter(q => q.alive); if (l.length) l[Math.random() * l.length | 0].alive = false; wire(); });
  const pick = e => hit(v, e, central ? [kinds[0], server] : [kinds[0]]);
  gestures(v, {limit: [1.6, .35], tap: e => { const h = pick(e); if (!h) return; if (h.object === kinds[0]) spots[h.instanceId].alive = !spots[h.instanceId].alive; else up = !up; wire(); }, hover: e => { v.canvas.style.cursor = pick(e) ? 'pointer' : 'grab'; }});
  const o = new T.Object3D(), col = new T.Color(), gold = new T.Color(1.6, 1.05, .25), off = new T.Color(.09, .06, .06); wire();
  v.tick = dt => {
    const k = calm ? 1 : 1 - Math.exp(-dt * 7); rise = mix(rise, central ? 1 : 0, k); tilt = mix(tilt, up ? 0 : 1, k); server.visible = rise > .02; server.scale.set(1, Math.max(.01, rise), 1); server.rotation.x = -tilt * .16; server.position.y = tilt * .02; lamps.forEach(l => l.material.color.set(up ? GOLD : '#1a1210'));
    if (!calm && links.length) while (run.length < Math.min(P, links.length)) { const l = links[Math.random() * links.length | 0]; run.push({l: Math.random() < .5 ? l : [l[1], l[0]], t: -Math.random() * .8}); }
    const pt = i => i < 0 ? V(0, 1.1, 0) : spots[i].p.clone().setY(.2);
    for (let i = 0; i < P; i++) { const r = run[i]; o.scale.setScalar(0); if (r) { r.t += dt * 1.1; if (r.t >= 1) { if (r.l[1] >= 0) spots[r.l[1]].lit = 1; run.splice(i, 1); } else if (r.t > 0) { o.position.lerpVectors(pt(r.l[0]), pt(r.l[1]), r.t); o.position.y += Math.sin(r.t * Math.PI) * .35; o.scale.setScalar(1); } } o.rotation.set(0, 0, 0); o.updateMatrix(); pulse.setMatrixAt(i, o.matrix); } pulse.instanceMatrix.needsUpdate = true;
    spots.forEach((q, i) => { const works = q.alive && (!central || up); q.drop = mix(q.drop, q.alive ? 0 : 1, k); q.lit = Math.max(0, q.lit - dt * 2.5);
      const base = new T.Object3D(); base.position.copy(q.p); base.rotation.set(q.drop * .1, q.a, q.drop * -.14); base.updateMatrix();
      kinds.forEach(m => { o.position.copy(m.userData.o); o.rotation.set(0, 0, 0); o.scale.setScalar(1); o.updateMatrix(); m.setMatrixAt(i, base.matrix.clone().multiply(o.matrix)); m.setColorAt(i, col.setScalar(mix(1, .16, q.drop))); m.instanceMatrix.needsUpdate = m.instanceColor.needsUpdate = true; });
      o.position.set(-.5, .2, .32); o.updateMatrix(); led.setMatrixAt(i, base.matrix.clone().multiply(o.matrix)); led.setColorAt(i, works ? gold : off); o.position.y = .17; o.scale.setScalar(works ? .55 + q.lit * .7 : 0); o.updateMatrix(); halo.setMatrixAt(i, base.matrix.clone().multiply(o.matrix)); halo.setColorAt(i, col.setScalar(1)); });
    led.instanceMatrix.needsUpdate = led.instanceColor.needsUpdate = halo.instanceMatrix.needsUpdate = halo.instanceColor.needsUpdate = true;
    g.rotation.y = v.yaw; const a = v.w / v.h, d = Math.max(13.5, 12.8 / (2 * Math.tan(.262) * a) + 1), p = .72 + v.pitch; v.camera.fov = 30; v.camera.position.set(0, Math.sin(p) * d, Math.cos(p) * d); v.camera.lookAt(0, .1, .2);
  };
});

/* ==================== 4. Drive the rover ==================== */
addView($('field'), v => {
  const {scene: s, canvas} = v, phone = innerWidth < 700, trees = []; v.exposure = .6; v.reach = .7; v.blur = 5.5; v.camera.far = 600;
  /* A photographed meadow: it lights the rover, and its lower half is laid flat as the ground. */
  s.environment = studioEnv ||= studio(); s.environmentIntensity = .5; const SUN = V(.786, .2, .618).normalize();
  new T.UltraHDRLoader().load(phone ? 'light/meadow-2k.jpg' : 'light/meadow-4k.jpg', t => { t.mapping = T.EquirectangularReflectionMapping; t.minFilter = T.LinearFilter; t.generateMipmaps = false; dayEnv = pm.fromEquirectangular(t).texture; s.environment = dayEnv; s.environmentIntensity = 1; const g = new T.GroundedSkybox(t, 4.4, 220, 96); g.position.y = 4.36; g.material.fog = false; s.add(g); v.dirty = true; });
  const sun = keyLight(s, 1, 1, 1, 9, 4.2, 0xffc98a); sun.shadow.radius = 4;
  const fill = new T.DirectionalLight(0xbfd4ff, .9); s.add(fill, fill.target);
  const height = (x, z) => .035 * Math.sin(x * .9 + 1) * Math.cos(z * .8) + .02 * Math.sin(x * 2.1 + z * 1.7);
  const n = 512, turf = field(n, 9, 6, 2), grit = field(n, 60, 3, 8), RAD = 17;
  const ground = new T.CircleGeometry(RAD, 96, 0, 6.2832), flat = new T.PlaneGeometry(RAD * 2, RAD * 2, 90, 90).rotateX(-Math.PI / 2), gp = flat.attributes.position; ground.dispose(); for (let i = 0; i < gp.count; i++) gp.setY(i, height(gp.getX(i), gp.getZ(i))); flat.computeVertexNormals();
  const fade = canvasTexture(sheet(256, 256, c => { const q = c.createRadialGradient(128, 128, 40, 128, 128, 126); q.addColorStop(0, '#fff'); q.addColorStop(.55, '#999'); q.addColorStop(1, '#000'); c.fillStyle = q; c.fillRect(0, 0, 256, 256); }), false);
  const dirt = mesh(flat, new T.MeshStandardMaterial({transparent: true, alphaMap: fade, map: texture(n, (x, y, i) => { const a = turf[i], b = .55 + grit[i] * .9, k = smooth((a - .4) * 4); return [mix(74, 62, k) * b, mix(58, 72, k) * b, mix(34, 22, k) * b]; }, {colour: true, rep: 9}), normalMap: bumps(n, grit, 8, 9), roughness: .95})); dirt.castShadow = false; s.add(dirt);
  let sd = 21; const rnd = () => (sd = sd * 16807 % 2147483647) / 2147483647, o = new T.Object3D(), col = new T.Color(), wind = {value: 0};
  const scatter = (geo, mat, count, place, cast) => { const m = new T.InstancedMesh(geo, mat, count); m.castShadow = cast; m.receiveShadow = true; m.frustumCulled = false; for (let i = 0; i < count; i++) { place(i); o.updateMatrix(); m.setMatrixAt(i, o.matrix); m.setColorAt(i, col); } s.add(m); return m; };
  const blade = new T.BufferGeometry(); { const p = [], q = [], ix = []; for (let b = 0; b < 9; b++) { const a = b * 2.4, d = .03 + .016 * b, x = Math.cos(a) * d, z = Math.sin(a) * d, l = .2 + (b * 7 % 5) * .055, f = .05 + (b % 3) * .05, dx = Math.cos(a) * f, dz = Math.sin(a) * f, w = .0085, px = -Math.sin(a) * w, pz = Math.cos(a) * w; const k0 = p.length / 3; [[0, 1], [.4, .9], [.75, .6], [1, 0]].forEach(([t, r]) => { const X = x + dx * t * t, Z = z + dz * t * t, Y = l * t * (1 - .12 * t); if (r) { p.push(X - px * r, Y, Z - pz * r, X + px * r, Y, Z + pz * r); q.push(...Array(2).fill([.3 + .7 * t, .34 + .66 * t, .25 + .5 * t]).flat()); } else { p.push(X, Y, Z); q.push(1, 1, .8); } }); ix.push(k0, k0 + 1, k0 + 2, k0 + 1, k0 + 3, k0 + 2, k0 + 2, k0 + 3, k0 + 4, k0 + 3, k0 + 5, k0 + 4, k0 + 4, k0 + 5, k0 + 6); } blade.setAttribute('position', new T.Float32BufferAttribute(p, 3)); blade.setAttribute('color', new T.Float32BufferAttribute(q, 3)); blade.setIndex(ix); blade.computeVertexNormals(); { const m = blade.attributes.normal; for (let i = 0; i < m.count; i++) m.setXYZ(i, m.getX(i) * .4, .9, m.getZ(i) * .4); } }
  const grassM = new T.MeshStandardMaterial({side: T.DoubleSide, roughness: .62, vertexColors: true, transparent: false}), press = {value: V(0, 0, 0)};
  grassM.onBeforeCompile = h => { h.uniforms.uT = wind; h.uniforms.uP = press; h.vertexShader = 'uniform float uT;uniform vec3 uP;\n' + h.vertexShader.replace('#include <project_vertex>', `vec4 mvPosition=instanceMatrix*vec4(transformed,1.);float hh=position.y;vec2 ip=instanceMatrix[3].xz;float gust=sin(uT*1.3+ip.x*.55+ip.y*.4)+.5*sin(uT*3.1+ip.x*1.7-ip.y);mvPosition.xz+=vec2(.09,.05)*gust*hh*hh*4.;vec2 dd=mvPosition.xz-uP.xz;float q=1.-smoothstep(.55,.95,length(dd));mvPosition.y*=1.-q*.72;mvPosition.xz+=normalize(dd+.001)*q*hh*.5;mvPosition=modelViewMatrix*mvPosition;gl_Position=projectionMatrix*mvPosition;`); h.fragmentShader = h.fragmentShader.replace('#include <opaque_fragment>', 'outgoingLight+=diffuseColor.rgb*vec3(1.,.72,.3)*pow(max(dot(normalize(vViewPosition),normalize((viewMatrix*vec4(-SUN,0.)).xyz)),0.),3.)*2.2;\n#include <opaque_fragment>').replace('void main() {', `const vec3 SUN=vec3(${SUN.toArray().map(q => q.toFixed(4)).join(',')});\nvoid main() {`); };
  const grassN = phone ? 10000 : 28000, grass = scatter(blade, grassM, grassN, () => { const a = rnd() * 6.2832, d = RAD * .94 * Math.pow(rnd(), .62), x = Math.cos(a) * d, z = Math.sin(a) * d, clump = turf[((z * 16 + 4096 | 0) % n) * n + (x * 16 + 4096 | 0) % n]; o.position.set(x, height(x, z) - .015, z); o.rotation.set((rnd() - .5) * .4, rnd() * 6.28, (rnd() - .5) * .4); o.scale.setScalar((.45 + rnd() * .6) * (.55 + clump * .9)); const dry = rnd() < .22 ? 1 : 0; col.setHSL(dry ? .115 + rnd() * .03 : .185 + rnd() * .06, dry ? .5 : .62, (dry ? .3 : .15) + rnd() * .12); }, false);
  scatter(new T.IcosahedronGeometry(.1, 2), new T.MeshStandardMaterial({roughness: .9, normalMap: bumps(256, field(256, 8, 5, 6), 8, 1)}), 90, () => { const a = rnd() * 6.28, d = 12 * Math.sqrt(rnd()), x = Math.cos(a) * d, z = Math.sin(a) * d; o.position.set(x, height(x, z) + .005, z); o.rotation.set(rnd() * 6, rnd() * 6, rnd() * 6); const k = .3 + rnd() ** 4 * 1.3; o.scale.set(k * 1.3, k * .7, k); col.setHSL(.09, .1, .16 + rnd() * .14); }, true);
  const barkH = field(256, 6, 6, 5), motes = new T.Points(new T.BufferGeometry().setAttribute('position', new T.Float32BufferAttribute(Array.from({length: 660}, (_, i) => i % 3 === 1 ? rnd() * 2.6 + .15 : (rnd() - .5) * 16), 3)), new T.PointsMaterial({color: 0xffe0a8, size: .022, transparent: true, opacity: .75, depthWrite: false})); motes.frustumCulled = false; s.add(motes);
  /* pods */
  const podM = new T.MeshStandardMaterial({color: 0x7d4a26, roughness: .72, normalMap: bumps(256, field(256, 14, 4, 12), 5, 1)}), podG = (() => { const g = new T.CylinderGeometry(1, 1, 1, 18, 60), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const u = p.getY(i) + .5, a = Math.atan2(p.getZ(i), p.getX(i)), r = Math.hypot(p.getX(i), p.getZ(i)) * .088 * (.76 + .24 * Math.abs(Math.sin(u * Math.PI * 4))) * Math.pow(Math.sin(clamp(u, .015, .985) * Math.PI), .32), b = (u - .5) * 1.5, R0 = .4; p.setXYZ(i, Math.sin(b) * (R0 + Math.cos(a) * r) * 1.25, Math.sin(a) * r * .8, (Math.cos(b) - .85) * R0 + Math.cos(b) * Math.cos(a) * r); } g.computeVertexNormals(); return g; })();
  const pods = Array.from({length: 9}, () => { const p = mesh(podG, podM); s.add(p); return {m: p, state: 0}; });
  const drop = q => { let x, z; do { x = (rnd() - .5) * 13; z = (rnd() - .5) * 11; } while (Math.hypot(x - rover.position.x, z - rover.position.z) < 2.4 || trees.some(t => Math.hypot(x - t[0], z - t[1]) < 1.7)); q.m.position.set(x, height(x, z) + .1, z); q.m.rotation.set(0, rnd() * 6, 0); q.m.scale.setScalar(.72); q.state = 0; rover.parent && s.add(q.m); };
  /* rover */
  const rover = new T.Group(), body = new T.Group(); rover.add(body); s.add(rover);
  const plate = metal(0xaab2b5, .36, {roughnessMap: texture(256, (x, y) => { const k = 130 + 110 * barkH[(y * 5 % 256) * 256 + (x >> 6)]; return [k, k, k]; })}), dark = new T.MeshPhysicalMaterial({color: 0x1b1f21, roughness: .55}), rubber = new T.MeshStandardMaterial({color: 0x1d1c1b, roughness: .93}), orange = gloss(0x0f4632, .42), pcbM = new T.MeshPhysicalMaterial({color: 0x0d5a41, roughness: .4, clearcoat: .6});
  body.add(mesh(new T.RoundedBoxGeometry(1.5, .09, .92, 3, .03), plate, 0, .52), mesh(new T.RoundedBoxGeometry(1.5, .07, .92, 3, .03), plate, 0, .84), mesh(new T.RoundedBoxGeometry(.7, .22, .5, 4, .04), dark, -.3, .68), mesh(new T.RoundedBoxGeometry(.4, .16, .6, 4, .03), orange, .36, .66));
  [[-.65, -.38], [.65, -.38], [-.65, .38], [.65, .38]].forEach(([x, z]) => body.add(mesh(new T.CylinderGeometry(.028, .028, .3, 12), metal(0xc9a14c, .3), x, .69, z)));
  body.add(mesh(new T.RoundedBoxGeometry(.5, .03, .34, 2, .01), pcbM, .34, .93, .2), mesh(new T.BoxGeometry(.13, .05, .13), dark, .3, .97, .2), mesh(new T.BoxGeometry(.1, .09, .12), plate, .54, .98, .12)); const lamp = mesh(new T.SphereGeometry(.022, 12, 8), new T.MeshBasicMaterial({color: new T.Color(1, 3, 1), toneMapped: false}), .13, .96, .32, false); body.add(lamp);
  const bin = new T.Group(); bin.position.set(-.4, .88, 0); body.add(bin); [[0, .14, -.4, .7, .28, .025], [0, .14, .4, .7, .28, .025], [-.35, .14, 0, .025, .28, .8], [.35, .14, 0, .025, .28, .8], [0, .012, 0, .7, .025, .8]].forEach(b => bin.add(mesh(new T.BoxGeometry(b[3], b[4], b[5]), plate, b[0], b[1], b[2])));
  body.add(mesh(new T.CylinderGeometry(.032, .032, .62, 16), plate, .6, 1.15, -.2)); const head = new T.Group(); head.position.set(.62, 1.46, -.2); head.add(mesh(new T.RoundedBoxGeometry(.17, .17, .26, 4, .035), dark), mesh(new T.CylinderGeometry(.06, .065, .07, 32).rotateZ(Math.PI / 2), metal(0x4b5255, .25), .11), mesh(new T.SphereGeometry(.05, 24, 16), gloss(0x0a0f1c, .02, {envMapIntensity: 2}), .125)); head.rotation.z = -.42; body.add(head);
  const tube = (a, b, r, m) => between(V(...a), V(...b), r, m, 12);
  body.add(new T.Mesh(new T.TubeGeometry(new T.CatmullRomCurve3([V(.62, 1.36, -.2), V(.48, 1.15, -.05), V(.42, 1, .1), V(.4, .96, .18)]), 24, .012, 8), dark));
  const wheels = [[.55, .62], [.55, -.62], [-.55, .62], [-.55, -.62]].map(([x, z]) => {
    const g = new T.Group(), spin = new T.Group(); g.position.set(x, .3, z); const tyre = mesh(new T.TorusGeometry(.215, .095, 20, 48), rubber); tyre.scale.z = 1.35; spin.add(tyre, mesh(new T.CylinderGeometry(.16, .16, .15, 32).rotateX(Math.PI / 2), plate), mesh(new T.CylinderGeometry(.05, .05, .24, 20).rotateX(Math.PI / 2), dark));
    const lug = new T.InstancedMesh(new T.BoxGeometry(.045, .05, .2), rubber, 22); for (let i = 0; i < 22; i++) { const a = i / 22 * 6.283; o.position.set(Math.cos(a) * .305, Math.sin(a) * .305, 0); o.rotation.set(0, 0, a); o.scale.setScalar(1); o.updateMatrix(); lug.setMatrixAt(i, o.matrix); } lug.castShadow = true; spin.add(lug);
    for (let i = 0; i < 5; i++) { const a = i * 1.257, b = mesh(new T.CylinderGeometry(.018, .018, .17, 8).rotateX(Math.PI / 2), metal(0x777777, .3), Math.cos(a) * .1, Math.sin(a) * .1); spin.add(b); }
    g.add(spin); rover.add(g); const coil = Array.from({length: 90}, (_, i) => V(Math.cos(i * .5) * .055, i / 90 * .3 - .15, Math.sin(i * .5) * .055)), spring = mesh(new T.TubeGeometry(new T.CatmullRomCurve3(coil), 180, .012, 6), orange, x * .92, .5, z * .7); spring.rotation.x = Math.sign(z) * .5; body.add(spring, tube([x * .6, .5, z * .45], [x, .3, z * .8], .03, plate)); return {g, spin};
  });
  const arm = new T.Group(); arm.position.set(.72, .58, .12); rover.add(arm); arm.add(tube([0, 0, -.17], [.5, -.1, -.17], .022, plate), tube([0, 0, .17], [.5, -.1, .17], .022, plate));
  const scoop = mesh(new T.CylinderGeometry(.19, .19, .5, 28, 1, true, 0, Math.PI * 1.1).rotateX(Math.PI / 2), new T.MeshPhysicalMaterial({color: 0xb5bdc0, metalness: 1, roughness: .28, side: T.DoubleSide}), .62, -.16, 0); scoop.rotation.z = 2.7; arm.add(scoop); const ends = new T.CircleGeometry(.19, 24, 1.57, 3.45); [-.25, .25].forEach(z => { const e = mesh(ends, scoop.material, 0, 0, z); scoop.add(e); });
  rover.position.set(-1.5, 0, 1.5); rover.rotation.y = -2.2; pods.forEach(drop); pods[0].m.position.set(-3.2, height(-3.2, 3.6) + .06, 3.6);
  const eye = new T.PerspectiveCamera(62, 1.6, .05, 600), keys = {}, flag = mesh(new T.TorusGeometry(.34, .025, 10, 48).rotateX(Math.PI / 2), new T.MeshBasicMaterial({color: GOLD, toneMapped: false}), 0, 0, 0, false); flag.visible = false; s.add(flag);
  let speed = 0, turn = 0, goal = null, busy = null, count = 0, driven = false, orbit = 2.2, swing = 0, idle = 0;
  const wrap = a => Math.atan2(Math.sin(a), Math.cos(a)), take = () => { driven = true; idle = 0; };
  const names = {ArrowUp: 'f', ArrowDown: 'b', ArrowLeft: 'l', ArrowRight: 'r', w: 'f', s: 'b', a: 'l', d: 'r'};
  canvas.addEventListener('keydown', e => { const k = names[e.key]; if (k) { keys[k] = true; goal = null; take(); e.preventDefault(); } }); addEventListener('keyup', e => { const k = names[e.key]; if (k) keys[k] = false; }); canvas.addEventListener('blur', () => Object.keys(keys).forEach(k => { keys[k] = false; }));
  document.querySelectorAll('[data-drive]').forEach(b => { const k = b.dataset.drive, go = q => e => { e.preventDefault(); keys[k] = q; if (q) { goal = null; take(); } }; b.addEventListener('pointerdown', go(true)); ['pointerup', 'pointerleave', 'pointercancel'].forEach(t => b.addEventListener(t, go(false))); b.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') go(true)(e); }); b.addEventListener('keyup', go(false)); b.addEventListener('contextmenu', e => e.preventDefault()); });
  gestures(v, {limit: [3.1, .3], tap: e => { canvas.focus({preventScroll: true}); const h = hit(v, e, [dirt, ...pods.map(p => p.m)]); if (!h) return; goal = V(clamp(h.point.x, -8, 8), 0, clamp(h.point.z, -7, 7)); take(); }});
  const nearest = () => pods.filter(p => p.state === 0).sort((a, b) => a.m.position.distanceTo(rover.position) - b.m.position.distanceTo(rover.position))[0];
  const camAt = V(0, 0, 0); let first = true;
  v.tick = dt => {
    dt = Math.min(dt, .05); idle += dt; if (idle > 14) driven = false;
    let want = 0, steer = 0; if (!busy) {
      if (!driven && !calm && !goal) { const p = nearest(); if (p) goal = p.m.position.clone(); }
      if (keys.f || keys.b || keys.l || keys.r) { want = (keys.f ? 1.9 : 0) - (keys.b ? 1.2 : 0); steer = ((keys.l ? 1 : 0) - (keys.r ? 1 : 0)) * 1.7; idle = 0; }
      else if (goal) { const dx = goal.x - rover.position.x, dz = goal.z - rover.position.z, d = Math.hypot(dx, dz), a = wrap(Math.atan2(-dz, dx) - rover.rotation.y); steer = clamp(a * 2.6, -1.9, 1.9); want = Math.max(0, 1 - Math.abs(a) * 1.2) * Math.min(1.7, d + .25); if (d < .35) goal = null; }
    }
    speed = mix(speed, want, 1 - Math.exp(-dt * 4)); turn = mix(turn, steer, 1 - Math.exp(-dt * 7)); rover.rotation.y += turn * dt; const c = Math.cos(rover.rotation.y), q = Math.sin(rover.rotation.y);
    const nx = clamp(rover.position.x + c * speed * dt, -9, 9), nz = clamp(rover.position.z - q * speed * dt, -8, 8); if (!trees.some(t => Math.hypot(nx - t[0], nz - t[1]) < 1.3)) { rover.position.x = nx; rover.position.z = nz; } else { speed = 0; goal = null; }
    const spot = (x, z) => height(rover.position.x + x * c + z * q, rover.position.z - x * q + z * c); let sum = 0; const hs = wheels.map((w, i) => { const x = i < 2 ? .55 : -.55, z = i % 2 ? -.62 : .62, h = spot(x, z); sum += h; w.spin.rotation.z -= (speed + turn * z * .9) * dt / .31; return h; }); sum /= 4; rover.position.y = sum; wheels.forEach((w, i) => { w.g.position.y = .3 + hs[i] - sum; });
    body.rotation.z = (hs[0] + hs[1] - hs[2] - hs[3]) / 2.4 + (want - speed) * .025; body.rotation.x = (hs[1] + hs[3] - hs[0] - hs[2]) / 2.6; body.position.y = Math.sin(performance.now() * .02) * .003 * Math.abs(speed);
    if (!busy) { const p = pods.find(p => { if (p.state) return false; const l = rover.worldToLocal(p.m.position.clone()); return l.x > .7 && l.x < 1.65 && Math.abs(l.z - .12) < .42; }); if (p && (speed > -.1)) { busy = {p, t: 0, from: p.m.position.clone()}; p.state = 1; goal = null; } }
    if (busy) { busy.t += dt / 1.5; const k = busy.t, down = smooth(k / .3) - smooth((k - .35) / .5) * 1; arm.rotation.z = -.42 * down + smooth((k - .4) / .4) * 1.95 * (1 - smooth((k - .88) / .12)); scoop.rotation.z = 2.7 - .5 * down; rover.updateMatrixWorld(); if (k > .3) { const hold = scoop.localToWorld(V(.02, -.05, 0)), bay = bin.localToWorld(V((count % 3 - 1) * .18, .1 + Math.floor(count / 3) % 3 * .06, (count * 1.7 % 1 - .5) * .18)); busy.p.m.position.lerpVectors(busy.from, hold, smooth((k - .3) / .14)); if (k > .72) { busy.p.m.position.lerpVectors(hold, bay, smooth((k - .72) / .2)); busy.p.m.rotation.set(0, rover.rotation.y + 1.57 + Math.sin(count * 2.3) * .3, 0); } } if (k >= 1) { bin.attach(busy.p.m); busy.p.state = 2; count++; snd.clack(.5); $('pods').textContent = count; arm.rotation.z = 0; const full = pods.filter(p => p.state === 2); if (full.length === pods.length) pods.forEach(drop); busy = null; } } else { arm.rotation.z = Math.sin(performance.now() * .004) * .012; scoop.rotation.z = 2.7; }
    flag.visible = !!goal && driven; if (goal) flag.position.set(goal.x, height(goal.x, goal.z) + .04, goal.z);
    const k = first || calm ? 1 : 1 - Math.exp(-dt * 2.2); camAt.lerp(rover.position, k); first = false; const a = orbit + v.yaw, narrow = v.w < 700, d = narrow ? 6.6 : 5.6, up = 1.75 + v.pitch * 4;
    v.camera.fov = 38; v.camera.position.set(camAt.x + Math.sin(a) * d, 0, camAt.z + Math.cos(a) * d); v.camera.position.y = Math.max(height(v.camera.position.x, v.camera.position.z) + .4, camAt.y + up); v.camera.lookAt(camAt.x + (narrow ? 0 : .6), camAt.y + .85, camAt.z);
    sun.target.position.copy(rover.position); sun.position.copy(rover.position).addScaledVector(SUN, 26); fill.target.position.copy(rover.position); fill.position.copy(v.camera.position).add(V(0, 3, 0)); grass.count = Math.round(grassN * Math.min(1, quality * quality * 1.1)); press.value.copy(rover.position); if (!calm) { wind.value += dt; motes.rotation.y += dt * .012; motes.position.y = Math.sin(wind.value * .3) * .12; } v.focus = v.camera.position.distanceTo(rover.position) - .3; snd.motor(Math.abs(speed) + Math.abs(turn) * .4);
    head.updateWorldMatrix(true, false); eye.position.copy(head.localToWorld(V(.2, 0, 0))); eye.lookAt(head.localToWorld(V(3, 0, 0)));
  };
  const small = document.createElement('canvas'); let turnN = 0;
  v.over = (ctx, inset) => {
    const w = v.w < 700 ? 150 : 270, h = w / 1.6, x = v.w - w - 16, y = 16; if (turnN++ % 3 === 0 || !small.width) { inset(eye, x, y, w, h); const q = v.canvas.width / v.w; small.width = w * q; small.height = h * q; small.getContext('2d').drawImage(v.canvas, x * q, y * q, w * q, h * q, 0, 0, w * q, h * q); } else ctx.drawImage(small, x, y, w, h);
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.strokeRect(x, y, w, h); ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
    pods.forEach(p => { if (p.state === 2) return; const box = new T.Box3().setFromObject(p.m); if (box.getCenter(V(0, 0, 0)).distanceTo(eye.position) > 7) return; let a = 1e9, b = 1e9, c = -1e9, d = -1e9, ok = true; for (let i = 0; i < 8; i++) { const q = toScreen(v, V(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z), eye, w, h); if (q.z > 1) ok = false; a = Math.min(a, q.x); b = Math.min(b, q.y); c = Math.max(c, q.x); d = Math.max(d, q.y); } if (!ok || c < 0 || a > w) return; ctx.strokeStyle = GOLD; ctx.lineWidth = 2; ctx.strokeRect(x + a - 3, y + b - 3, c - a + 6, d - b + 6); if (w > 200) { ctx.font = '600 13px Garamond, serif'; ctx.textAlign = 'left'; const t = ctx.measureText('pod').width + 8; ctx.fillStyle = GOLD; ctx.fillRect(x + a - 4, y + b - 20, t, 17); ctx.fillStyle = '#062f3a'; ctx.fillText('pod', x + a, y + b - 7); } });
    ctx.restore(); if (w > 200) label(ctx, 'What the rover sees', x + 2, y + h + 22, '#fff', 15);
  };
});

/* ==================== 5. The paperback, 5.5 by 8.5 inches ====================
   Put cover.jpg (front only) or cover-full.jpg (back, spine and front in one image) beside index.html.
   Until one is there, the book starts open so that no made-up cover is ever shown. */
addView($('bookview'), v => {
  const {scene: s} = v; v.reach = .3; inStudio(s, .85, .4); keyLight(s, -5, 8, 3, 6, 2.1); softFloor(s, 60, .6, 9.5); const book = new T.Group(); s.add(book);
  const W = 2.75, H = 4.25, D = .3, SEG = 40;
  const fibre = field(256, 40, 3, 7), grain = texture(256, (x, y, i) => { const k = fibre[i] * 255; return [k, k, k]; }, {rep: 3});
  const card = new T.MeshPhysicalMaterial({color: 0xf4f1ea, roughness: .42, clearcoat: .35, clearcoatRoughness: .3}), paperM = (map, side) => new T.MeshPhysicalMaterial({map, color: 0xffffff, roughness: .92, bumpMap: grain, bumpScale: .25, side});
  const pageTex = (text, chapter, left) => canvasTexture(sheet(1100, 1700, (c, w, h) => {
    c.fillStyle = '#faf6ec'; c.fillRect(0, 0, w, h); const g = c.createLinearGradient(left ? w : 0, 0, left ? w - 170 : 170, 0); g.addColorStop(0, 'rgba(60,42,24,.5)'); g.addColorStop(.4, 'rgba(60,42,24,.13)'); g.addColorStop(1, 'rgba(60,42,24,0)'); c.fillStyle = g; c.fillRect(0, 0, w, h); if (!text) return;
    c.fillStyle = '#211c18'; c.textAlign = 'left'; c.font = '400 88px Garamond, Georgia, serif'; const lines = []; let l = ''; text.split(' ').forEach(q => { if (c.measureText(l + q).width > 800) { lines.push(l.trim()); l = ''; } l += q + ' '; }); lines.push(l.trim()); const y = h * .42 - lines.length * 56; lines.forEach((q, i) => c.fillText(q, 165, y + i * 116)); c.font = 'italic 400 44px Garamond, Georgia, serif'; c.fillText(chapter, 165, h - 150);
  }));
  const edge = new T.MeshStandardMaterial({roughness: .95, map: canvasTexture(sheet(64, 256, c => { for (let y = 0; y < 256; y++) { const k = 196 + Math.random() * 54; c.fillStyle = `rgb(${k},${k - 5},${k - 20})`; c.fillRect(0, y, 64, 1); } }))});
  const block = mesh(new T.BoxGeometry(W - .03, D, H - .04), edge, W / 2 - .005, D / 2 + .012), back = mesh(new T.BoxGeometry(W, .014, H), card, W / 2, .007), spine = mesh(new T.BoxGeometry(.016, D + .03, H), card.clone(), -.008, D / 2 + .012); book.add(block, back, spine);
  const sheetOf = (outer, inner, w, h) => { const a = new T.PlaneGeometry(w, h, SEG, 1), b = a.clone(), g = new T.Group(), uv = b.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i)); g.add(mesh(a, outer), mesh(b, inner)); book.add(g); return {g, a, b, w, h, outer, inner}; };
  /* A flexible sheet hinged at the spine. k = 0 lies on the right, k = 1 lies on the left. */
  function bend(q, k, top, rest) { [q.a, q.b].forEach(g => { const p = g.attributes.position; for (let r = 0; r < 2; r++) { let x = 0, y = 0; for (let i = 0; i <= SEG; i++) { const u = i / SEG, a = Math.PI * clamp(k + Math.sin(k * Math.PI) * .2 * (.45 - u), 0, 1); if (i) { x += Math.cos(a) * q.w / SEG; y += Math.sin(a) * q.w / SEG; } const fall = k > .5 ? smooth(-x / .55) * smooth((k - .5) * 2) : 0; p.setXYZ(r * (SEG + 1) + i, x, mix(top, rest, fall) + y, (r ? 1 : -1) * q.h / 2); } } p.needsUpdate = true; g.computeVertexNormals(); g.computeBoundingSphere(); }); }
  let q = site.question(); const right = mesh(new T.PlaneGeometry(W - .04, H - .05).rotateX(-Math.PI / 2), paperM(pageTex(...q, false), T.FrontSide), W / 2 - .005, D + .0135, 0, false); right.receiveShadow = true; book.add(right);
  const coverOut = new T.MeshPhysicalMaterial({color: 0xf4f1ea, roughness: .36, clearcoat: .5, clearcoatRoughness: .22, side: T.FrontSide}), coverIn = new T.MeshPhysicalMaterial({color: 0xf7f4ec, roughness: .8, side: T.BackSide});
  const cover = sheetOf(coverOut, coverIn, W, H), leaf = sheetOf(paperM(right.material.map, T.FrontSide), paperM(pageTex('', '', true), T.BackSide), W - .04, H - .05), under = sheetOf(paperM(pageTex('', '', true), T.FrontSide), paperM(pageTex('', '', true), T.BackSide), W - .04, H - .05); leaf.g.visible = false;
  let open = 1, want = 1, flip = null, asked = false;
  const picture = src => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });
  const wear = (im, sx, sw) => canvasTexture(sheet(1100, 1700, (c, w, h) => { c.drawImage(im, sx, 0, sw, im.height, 0, 0, w, h); const g = c.createLinearGradient(0, 0, 60, 0); g.addColorStop(0, 'rgba(0,0,0,.18)'); g.addColorStop(.35, 'rgba(255,255,255,.1)'); g.addColorStop(.6, 'rgba(0,0,0,.12)'); g.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = g; c.fillRect(0, 0, 60, h); }));
  const dress = (im, sx, sw, spineAt) => { coverOut.map = wear(im, sx, sw); coverOut.color.set(0xffffff); coverOut.needsUpdate = true; const px = sheet(1, 1, c => c.drawImage(im, spineAt, im.height / 2, 2, 2, 0, 0, 1, 1)).getContext('2d').getImageData(0, 0, 1, 1).data; [spine.material, card].forEach(m => m.color.setRGB(px[0] / 255, px[1] / 255, px[2] / 255, T.SRGBColorSpace)); if (!asked) { open = want = 0; } v.dirty = true; name(); };
  const name = () => { $('shut').textContent = want ? 'Close the book' : 'Open the book'; }; name();
  $('shut').addEventListener('click', () => { want = want ? 0 : 1; asked = true; snd.page(); name(); v.dirty = true; });
  picture('cover.jpg').then(im => dress(im, 0, im.width, 2), () => picture('cover-full.jpg').then(im => { const trim = im.height * 5.5 / 8.75, bleed = im.height * .125 / 8.75; dress(im, im.width - bleed - trim, trim, im.width / 2); }, () => {}));
  Promise.all(['400 40px Garamond', 'italic 400 40px Garamond'].map(f => document.fonts.load(f))).then(() => { right.material.map = pageTex(...q, false); v.dirty = true; });
  document.addEventListener('question', () => { const n = site.question(); if (n[0] === q[0]) return; asked = true; leaf.outer.map = right.material.map; q = n; right.material.map = pageTex(...q, false); if (open > .5) flip = 0; snd.page(); want = 1; name(); v.dirty = true; });
  gestures(v, {limit: [1.4, .35], tap: () => { if (want < 1) { want = 1; snd.page(); name(); } else site.nextQuestion(); }}); v.canvas.style.cursor = 'pointer';
  v.tick = dt => {
    open = calm ? want : open + clamp(want - open, -dt * .8, dt * .8); const e = smooth(open);
    bend(cover, e, D + .024, .008); bend(under, clamp(e * 1.02 - .02, 0, 1), D + .017, .02);
    leaf.g.visible = flip !== null; if (flip !== null) { flip = calm ? 1 : flip + dt / 1.05; bend(leaf, smooth(flip), D + .02, .032); if (flip >= 1) { flip = null; leaf.g.visible = false; } }
    book.position.x = mix(-W / 2, 0, e); book.rotation.y = .3 * (1 - e * .72) + v.yaw; const a = v.w / v.h, d = Math.max(9.6 + Math.sin(e * Math.PI) * 2.4, mix(4.3, 6.8, e) / (2 * Math.tan(.279) * a) + 1.5), p = 1 + v.pitch * .9; v.camera.fov = 32; v.camera.position.set(0, Math.sin(p) * d, Math.cos(p) * d); v.camera.lookAt(0, .1, .05);
  };
});

/* ==================== 6. What led to what, in dominoes ==================== */
addView($('fall'), v => {
  const {scene: s} = v; v.reach = .45; inStudio(s, .6, 2.6); keyLight(s, -7, 13, -7, 11, 2.3); softFloor(s, 60, .6, 23);
  const at = {cens: [-5.8, -4.9], pearl: [-5.8, -1.65], lat: [-5.8, 1.65], ieee: [-5.8, 4.9], batt: [-1.7, -4.4], cer: [1.7, -1.4], cair: [-.6, 4.4], goal: [5.7, -1.2], out: [5.3, 4.6]}, SW = 2.55, SH = 1.55;
  const leathers = new Proxy({}, {get: () => '#0b2a1f'});
  const face = (t, pink, id) => canvasTexture(sheet(1024, 622, (c, w, h) => { c.fillStyle = pink ? '#0a0f0c' : leathers[id]; c.fillRect(0, 0, w, h); const g = c.createRadialGradient(w / 2, h / 2, 120, w / 2, h / 2, 640); g.addColorStop(0, 'rgba(255,220,160,.1)'); g.addColorStop(1, 'rgba(0,0,0,.5)'); c.fillStyle = g; c.fillRect(0, 0, w, h); const ink = pink ? '#7fd0aa' : '#dcbd7d'; c.strokeStyle = c.fillStyle = ink; c.lineWidth = 4; if (pink) c.setLineDash([30, 22]); c.strokeRect(34, 34, w - 68, h - 68); c.setLineDash([]); c.textAlign = 'center'; c.font = '600 112px Garamond, serif'; const lines = []; let l = ''; t.split(' ').forEach(q => { if (c.measureText(l + q).width > 800) { lines.push(l); l = ''; } l += q + ' '; }); lines.push(l); lines.forEach((q, i) => c.fillText(q.trim(), w / 2, h / 2 + 36 + (i - (lines.length - 1) / 2) * 114)); }));
  const side = new T.MeshPhysicalMaterial({color: 0x0b2a1f, roughness: .5}), slabs = {}, seen = [];
  Object.entries(at).forEach(([id, [x, z]]) => { const g = new T.Group(), pivot = new T.Group(); g.position.set(x, 0, z); pivot.position.x = .14; const body = mesh(new T.RoundedBoxGeometry(.28, SH, SW, 4, .05), side.clone(), -.14, SH / 2), front = mesh(new T.PlaneGeometry(SW - .08, SH - .08).rotateY(-Math.PI / 2), new T.MeshPhysicalMaterial({color: 0xffffff, roughness: .52, clearcoat: .12, clearcoatRoughness: .5, envMapIntensity: .6}), -.2815, SH / 2, 0, false); front.receiveShadow = true; pivot.add(body, front); g.add(pivot); g.userData.id = id; s.add(g); slabs[id] = {id, g, pivot, body, front, lift: 0, t: null}; seen.push(g); });
  document.fonts.load('600 40px Garamond').then(() => { Object.values(slabs).forEach(b => { b.plain = face(site.nodes[b.id][0], false, b.id); b.pink = face(site.nodes[b.id][0], true); b.body.material.color.set(leathers[b.id]); b.front.material.map = b.plain; b.front.material.needsUpdate = true; }); sync(); });
  const tiles = [], chains = site.edges.map(([a, b]) => { const A = at[a], B = at[b], into = site.edges.filter(e => e[1] === b).sort((p, q) => at[p[0]][1] - at[q[0]][1]), outs = site.edges.filter(e => e[0] === a).sort((p, q) => at[p[1]][1] - at[q[1]][1]), za = A[1] + (outs.findIndex(e => e[1] === b) - (outs.length - 1) / 2) * 1.2, zb = B[1] + (into.findIndex(e => e[0] === a) - (into.length - 1) / 2) * .82, dx = B[0] - A[0], c = new T.CubicBezierCurve3(V(A[0] + .85, 0, za), V(A[0] + dx * .5, 0, za), V(A[0] + dx * .5, 0, zb), V(B[0] - .92, 0, zb)), n = Math.round(c.getLength() / .4), list = []; for (let i = 0; i <= n; i++) { const p = c.getPointAt(i / n), d = c.getTangentAt(i / n); list.push({p, a: Math.atan2(-d.z, d.x), t: null}); } tiles.push(...list); return {a, b, list}; });
  const tileM = new T.InstancedMesh(new T.RoundedBoxGeometry(.11, .86, .44, 3, .025).translate(-.055, .43, 0), metal(0xd2b06a, .34), tiles.length); tileM.castShadow = tileM.receiveShadow = true; tileM.frustumCulled = false; s.add(tileM);
  let time = -1, end = 0, played = false, wait = 0; const o = new T.Object3D(), STEP = .062;
  function plan() {
    [...tiles, ...Object.values(slabs)].forEach(q => { q.t = null; q.hit = false; }); const gone = site.gone(), queue = []; let k = 0; const fell = {};
    Object.keys(at).forEach(id => { if (!site.edges.some(e => e[1] === id) && id !== gone) queue.push([k++ * .16, id]); }); end = 0;
    while (queue.length) { queue.sort((a, b) => a[0] - b[0]); const [t, id] = queue.shift(); if (fell[id] !== undefined || id === gone) continue; fell[id] = slabs[id].t = t; end = Math.max(end, t); chains.filter(c => c.a === id).forEach(c => { c.list.forEach((q, i) => { q.t = t + .24 + i * STEP; }); const e = t + .24 + c.list.length * STEP; end = Math.max(end, e); queue.push([e, c.b]); }); }
  }
  const play = () => { plan(); time = calm ? end + 2 : 0; played = true; v.dirty = true; }, stand = () => { time = -1; v.dirty = true; };
  function sync() { const g = site.gone(); Object.values(slabs).forEach(b => { b.front.material.map = b.id === g ? b.pink : b.plain; b.body.material.color.set(b.id === g ? '#0a0f0c' : leathers[b.id]); }); stand(); if (played || g) wait = .95; }
  document.addEventListener('gone', sync); $('push').addEventListener('click', play); $('stand').addEventListener('click', () => { wait = 0; stand(); });
  const pick = e => { let q = hit(v, e, seen)?.object; while (q && !q.userData.id) q = q.parent; return q?.userData.id; };
  gestures(v, {limit: [.8, .28], tap: e => { const id = pick(e); if (id) site.toggleNode(id); else play(); }, hover: e => { v.canvas.style.cursor = pick(e) ? 'pointer' : 'grab'; }});
  new IntersectionObserver((e, ob) => { if (e.at(-1).isIntersecting) { ob.disconnect(); wait = .9; } }, {threshold: .7}).observe(v.canvas);
  const lean = (t, dur, max) => { if (t === null || time < t) return 0; const k = Math.min(1, (time - t) / dur); return max * k ** 2.3; };
  v.tick = dt => {
    if (wait > 0) { wait -= dt; if (wait <= 0) play(); } if (time >= 0) time += dt;
    tiles.forEach((q, i) => { const a = lean(q.t, .3, 1.24); if (a > .25 && !q.hit) { q.hit = true; snd.clack(.8); } if (time < 0) q.hit = false; o.position.copy(q.p); o.rotation.set(0, q.a, -a, 'YXZ'); o.updateMatrix(); tileM.setMatrixAt(i, o.matrix); }); tileM.instanceMatrix.needsUpdate = true;
    const g = site.gone(), k = calm ? 1 : 1 - Math.exp(-dt * 6); Object.values(slabs).forEach(b => { const free = !chains.some(c => c.a === b.id), a = lean(b.t, .46, free ? 1.555 : 1.2); if (a > 1 && !b.hit) { b.hit = true; snd.clack(1.6); } b.pivot.rotation.z = -a; b.lift = mix(b.lift, b.id === g ? 1 : 0, k); b.g.position.y = b.lift * (1.25 + (calm ? 0 : Math.sin(performance.now() * .0017) * .06)); b.g.rotation.y = 0; });
    const a = v.w / v.h, d = Math.max(17.6, 14.2 / (2 * Math.tan(.262) * a) + 5), p = .76 + v.pitch, y = v.yaw; v.camera.fov = 30; const c = V(-.4, .1, 0); v.camera.position.set(c.x - Math.cos(p) * Math.cos(y) * d, Math.sin(p) * d, c.z + Math.cos(p) * Math.sin(y) * d); v.camera.lookAt(c);
  };
});

/* ==================== 7 to 12. One background for each role ==================== */
const drift = (v, x = .1, y = .05) => { v.mx = v.my = v.tx = v.ty = 0; addEventListener('pointermove', e => { v.tx = (e.clientX / innerWidth - .5) * x; v.ty = (e.clientY / innerHeight - .5) * y; }, {passive: true}); return dt => { const k = calm ? 1 : 1 - Math.exp(-dt * 2.5); v.mx = mix(v.mx, v.tx, k); v.my = mix(v.my, v.ty, k); }; };
const shiftView = (v, right) => { const w = v.w || 1, h = v.h || 1; if (w > 860) v.camera.setViewOffset(w, h, -w * right, 0, w, h); else v.camera.clearViewOffset(); };

/* CAIR, DRDO: a night sea with vessels joined into a graph */
addView($('exp-cair'), v => {
  const s = v.scene; v.raw = true; const move = drift(v, .16, .06), ships = [[-7, -17], [2.5, -12], [9, -21], [16, -14], [-1, -30], [22, -31], [-15, -29]].map(p => V(p[0], .55, p[1])), U = {t: {value: 0}, L: {value: ships}, eye: {value: V(0, 2.6, 6)}};
  const g = new T.PlaneGeometry(130, 90, 260, 260).rotateX(-Math.PI / 2).translate(4, 0, -34);
  s.add(new T.Mesh(g, new T.ShaderMaterial({uniforms: U, transparent: true, toneMapped: false, vertexShader: `uniform float t;varying vec3 p;void main(){vec3 q=position;vec2 d;float a,w;
      #define W(X,Z,K,A,S) d=normalize(vec2(X,Z));w=dot(d,position.xz)*K+t*S;a=A;q.y+=a*sin(w);q.xz-=d*a*.7*cos(w);
      W(.8,.6,.42,.2,.9) W(-.3,1.,.75,.11,1.2) W(1.,-.2,1.3,.055,1.7) W(.4,.9,2.1,.03,2.2) p=q;gl_Position=projectionMatrix*viewMatrix*vec4(q,1.);}`,
    fragmentShader: `uniform float t;uniform vec3 L[7],eye;varying vec3 p;float h(vec2 q){return fract(sin(dot(q,vec2(127.1,311.7)))*43758.5);}float n(vec2 q){vec2 i=floor(q),f=fract(q);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+1.),f.x),f.y);}
      float f(vec2 q){return n(q*1.7+t*.35)*.5+n(q*3.9-t*.5)*.28+n(q*8.3+t*.8)*.14+n(q*17.-t)*.07;}
      void main(){float D=length(p-eye),e=.02+D*.0016,b=.62/(1.+D*.045);vec3 N=normalize(cross(dFdy(p),dFdx(p)));if(N.y<0.)N=-N;float c=f(p.xz);N=normalize(N+vec3(c-f(p.xz+vec2(e,0.)),0.,c-f(p.xz+vec2(0.,e)))/e*b*.34);
      vec3 E=normalize(eye-p),r=reflect(-E,N);r.y=abs(r.y);float F=.03+.97*pow(1.-max(dot(N,E),0.),5.);vec3 sky=mix(vec3(.052,.075,.058),vec3(.004,.009,.008),pow(r.y,.4));vec3 moon=normalize(vec3(.42,.2,-1.));float m=max(dot(r,moon),0.);sky+=vec3(1.,.77,.42)*(pow(m,14.)*.1+pow(m,420.)*3.4);
      vec3 o=vec3(.0015,.009,.0065)*(.6+p.y)+sky*F*1.25;for(int i=0;i<7;i++){vec3 l=L[i]-p;float d=length(l);o+=vec3(1.,.7,.32)*pow(max(dot(r,l/d),0.),260.)*1.5/(1.+d*.12)*(F*4.+.12);}
      o=o/(1.+o*.6);gl_FragColor=vec4(pow(o,vec3(1./2.2)),smoothstep(74.,30.,D));}`})));
  const lamp = new T.Points(new T.BufferGeometry().setFromPoints(ships), new T.PointsMaterial({color: 0xffd48a, size: .42, transparent: true, depthWrite: false, toneMapped: false, map: canvasTexture(sheet(64, 64, c => { const q = c.createRadialGradient(32, 32, 0, 32, 32, 32); q.addColorStop(0, 'rgba(255,245,220,1)'); q.addColorStop(.16, 'rgba(255,214,140,.9)'); q.addColorStop(.4, 'rgba(230,170,80,.18)'); q.addColorStop(1, 'rgba(230,170,80,0)'); c.fillStyle = q; c.fillRect(0, 0, 64, 64); }))})); lamp.material.size = 1.5; s.add(lamp);
  const pairs = [[0, 1], [1, 3], [1, 2], [2, 3], [0, 4], [4, 2], [2, 5], [3, 5], [0, 6], [6, 4]], arcs = pairs.map(([a, b]) => new T.QuadraticBezierCurve3(ships[a], ships[a].clone().lerp(ships[b], .5).add(V(0, ships[a].distanceTo(ships[b]) * .22, 0)), ships[b]));
  arcs.forEach(c => s.add(new T.Line(new T.BufferGeometry().setFromPoints(c.getPoints(50)), new T.LineBasicMaterial({color: 0xc9a55c, transparent: true, opacity: .34, toneMapped: false}))));
  const msg = arcs.map(() => { const m = new T.Mesh(new T.SphereGeometry(.06, 10, 8), new T.MeshBasicMaterial({color: 0x7fd0aa, toneMapped: false})); s.add(m); return m; });
  v.tick = dt => { move(dt); if (!calm) U.t.value += dt; const t = U.t.value; ships.forEach((p, i) => { p.y = .55 + Math.sin(t * .9 + i * 2) * .07; }); msg.forEach((m, i) => m.position.copy(arcs[i].getPoint((t * .11 + i * .37) % 1))); v.camera.fov = 38; v.camera.position.set(v.mx * 8, 2.6 - v.my * 6, 6); U.eye.value.copy(v.camera.position); v.camera.lookAt(2 + v.mx * 14, 1.1, -20); shiftView(v, .1); };
});

/* Latavya: a car park that assigns its own spaces */
addView($('exp-latavya'), v => {
  const s = v.scene; v.reach = .5; inStudio(s, .34, 1.1); keyLight(s, -9, 16, 7, 17, 1.5, 0xffe2b0); const move = drift(v, .3, .12), W = 2.5, COL = 9;
  const tar = field(512, 90, 3, 6), blot = field(512, 5, 4, 8), road = mesh(new T.PlaneGeometry(70, 46).rotateX(-Math.PI / 2), new T.MeshStandardMaterial({map: texture(512, (x, y, i) => { const k = 13 + tar[i] * 17 + blot[i] * 10; return [k, k * 1.04, k]; }, {colour: true, rep: 6}), normalMap: bumps(512, tar, 1.6, 6), roughness: .86})); road.castShadow = false; s.add(road);
  const paint = new T.MeshStandardMaterial({color: 0xb9ab84, roughness: .8}), line = (x, z, w, d) => { const m = mesh(new T.PlaneGeometry(w, d).rotateX(-Math.PI / 2), paint, x, .012, z, false); m.receiveShadow = true; s.add(m); };
  const slots = []; [-1, 1].forEach(q => { for (let i = 0; i <= COL; i++) line((i - COL / 2) * W, q * 5.1, .09, 4.6); line(0, q * 7.4, COL * W + .09, .09); for (let i = 0; i < COL; i++) slots.push({x: (i - (COL - 1) / 2) * W, z: q * 5.1, q, car: null}); });
  const outline = [[-2.1, .34], [-2.12, .72], [-1.98, .92], [-1.35, 1.0], [-.78, 1.4], [.42, 1.44], [1.08, 1.04], [1.9, .9], [2.12, .72], [2.14, .36]], shp = new T.Shape(); shp.moveTo(...outline[0]); shp.splineThru(outline.slice(1).map(p => new T.Vector2(...p))); shp.lineTo(1.72, .3); shp.absarc(1.32, .32, .4, 0, Math.PI, false); shp.lineTo(-.9, .28); shp.absarc(-1.3, .32, .4, 0, Math.PI, false); shp.lineTo(-2.1, .34);
  const bodyG = new T.ExtrudeGeometry(shp, {depth: 1.38, bevelEnabled: true, bevelSize: .13, bevelThickness: .17, bevelSegments: 6, curveSegments: 14}).translate(0, 0, -.69), glassS = new T.Shape([[-1.2, 1.0], [-.72, 1.335], [.38, 1.37], [.94, 1.05]].map(p => new T.Vector2(...p))), glassG = new T.ExtrudeGeometry(glassS, {depth: 1.74, bevelEnabled: false}).translate(0, 0, -.87), wheelG = new T.CylinderGeometry(.33, .33, .24, 28).rotateX(Math.PI / 2), hubG = new T.CylinderGeometry(.2, .2, .25, 20).rotateX(Math.PI / 2), lampG = new T.RoundedBoxGeometry(.08, .13, .36, 2, .03);
  const glassM = new T.MeshPhysicalMaterial({color: 0x050807, roughness: .05, clearcoat: 1, envMapIntensity: 2}), tyre = new T.MeshStandardMaterial({color: 0x0a0a0a, roughness: .9}), hub = metal(0xb9b3a0, .3), front = new T.MeshBasicMaterial({color: new T.Color(3, 2.5, 1.7)}), rear = new T.MeshBasicMaterial({color: new T.Color(.7, .09, .05)}), paints = [0x070b09, 0x0d3a2a, 0x9a8048, 0x0a0f0c, 0x7d8079].map(c => new T.MeshPhysicalMaterial({color: c, metalness: .55, roughness: .32, clearcoat: 1, clearcoatRoughness: .05}));
  const pane = pts => new T.ExtrudeGeometry(new T.Shape(pts.map(p => new T.Vector2(...p))), {depth: 1.34, bevelEnabled: false}).translate(0, 0, -.67), paneF = pane([[.6, 1.505], [1.2, 1.135], [1.1, 1.0], [.5, 1.36]]), paneR = pane([[-.93, 1.505], [-1.45, 1.13], [-1.35, 1.0], [-.83, 1.36]]), makeCar = i => { const g = new T.Group(); g.add(mesh(bodyG, paints[i % 5]), mesh(glassG, glassM, 0, 0, 0, false)); g.add(mesh(paneF, glassM, 0, 0, 0, false), mesh(paneR, glassM, 0, 0, 0, false)); [[-1.3, .8], [1.32, .8], [-1.3, -.8], [1.32, -.8]].forEach(([x, z]) => g.add(mesh(wheelG, tyre, x, .33, z), mesh(hubG, hub, x, .33, z * 1.01))); [-.58, .58].forEach(z => g.add(mesh(lampG, front, 2.2, .72, z, false), mesh(lampG, rear, -2.2, .78, z, false))); s.add(g); return g; };
  const bay = new T.Group(), gilt = new T.MeshBasicMaterial({color: 0xe0b862, transparent: true, opacity: .9, toneMapped: false}); [[0, 2.2, W - .2, .07], [0, -2.2, W - .2, .07], [W / 2 - .13, 0, .07, 4.4], [-W / 2 + .13, 0, .07, 4.4]].forEach(b => bay.add(mesh(new T.PlaneGeometry(b[2], b[3]).rotateX(-Math.PI / 2), gilt, b[0], .025, b[1], false))); s.add(bay);
  const route = new T.Line(new T.BufferGeometry(), new T.LineBasicMaterial({color: 0x6dc29b, transparent: true, opacity: .85, toneMapped: false})); s.add(route); const beam = new T.SpotLight(0xffe2ae, 60, 13, .5, .7, 1.6); s.add(beam, beam.target);
  let sd = 9; const rnd = () => (sd = sd * 16807 % 2147483647) / 2147483647; const spare = []; slots.forEach((q, i) => { if (rnd() < .72) { const c = makeCar(i); q.car = c; c.position.set(q.x, 0, q.z); c.rotation.y = -q.q * Math.PI / 2 + (rnd() < .5 ? Math.PI : 0); } }); spare.push(makeCar(2));
  const pathTo = q => new T.CatmullRomCurve3([V(-26, 0, -.9 * q.q), V(q.x - 7, 0, -.9 * q.q), V(q.x - 3, 0, -.75 * q.q), V(q.x - .75, 0, .5 * q.q), V(q.x, 0, 2.7 * q.q), V(q.x, 0, q.z)]), pathOut = q => new T.CatmullRomCurve3([V(q.x, 0, q.z), V(q.x, 0, 2.7 * q.q), V(q.x + .75, 0, .5 * q.q), V(q.x + 3, 0, -.4 * q.q), V(q.x + 8, 0, -.5 * q.q), V(28, 0, -.5 * q.q)]);
  let job = null, rest = .3, wish = null; const start = () => { const free = slots.filter(q => !q.car); if (spare.length && free.length) { const q = wish || free[rnd() * free.length | 0]; wish = null; job = {c: spare.pop(), q, p: pathTo(q), t: 0, out: false}; q.car = job.c; } else { const full = slots.filter(q => q.car), q = full[rnd() * full.length | 0]; job = {c: q.car, q, p: pathOut(q), t: 0, out: true}; } job.len = job.p.getLength(); bay.position.set(job.q.x, 0, job.q.z); route.geometry.setFromPoints(job.p.getPoints(90).map(p => p.setY(.03))); };
  const pads = slots.map((q, i) => { const m = new T.Mesh(new T.PlaneGeometry(W, 4.6).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({visible: false})); m.position.set(q.x, .1, q.z); m.userData.i = i; s.add(m); return m; });
  gestures(v, {limit: [.5, .2], tap: e => { const h = hit(v, e, pads), q = h && slots[h.object.userData.i]; if (!q) return; if (!q.car) { wish = q; if (!job && spare.length) rest = 0; } else if (!job) { job = {c: q.car, q, p: pathOut(q), t: 0, out: true}; job.len = job.p.getLength(); bay.position.set(q.x, 0, q.z); route.geometry.setFromPoints(job.p.getPoints(90).map(p => p.setY(.03))); } }, hover: e => { v.canvas.style.cursor = hit(v, e, pads) ? 'pointer' : 'grab'; }});
  v.tick = dt => {
    move(dt); if (!job) { rest -= dt; bay.visible = route.visible = beam.visible = false; if (rest <= 0 && !calm) start(); }
    if (job) { const k = job.t, sp = job.out ? .45 + 1.2 * smooth(k * 3) : .45 + 1.1 * smooth((1 - k) * 2.4); job.t = Math.min(1, k + dt * sp * 4.6 / job.len); const p = job.p.getPointAt(job.t), d = job.p.getTangentAt(Math.min(.999, job.t)); job.c.position.copy(p); const back = job.out && job.t < .3, a = Math.atan2(-d.z, d.x); if (!(job.out && job.c.userData.keep === undefined && job.t < .02)) job.c.rotation.y = a; bay.visible = route.visible = !job.out; gilt.opacity = .55 + .35 * Math.sin(performance.now() * .006); beam.visible = true; const f = V(d.x, 0, d.z).normalize(); beam.position.copy(p).addScaledVector(f, 2.1).setY(.8); beam.target.position.copy(p).addScaledVector(f, 9).setY(0); if (job.t >= 1) { if (job.out) { job.q.car = null; spare.push(job.c); job.c.position.set(-60, 0, 0); } job = null; rest = 1.1; } }
    const y = -.42 + v.yaw + v.mx, p = .72 + v.pitch + v.my, a = v.w / v.h, d = a < 1 ? 27 : 24; v.camera.fov = 34; v.camera.position.set(Math.sin(y) * Math.cos(p) * d, Math.sin(p) * d, Math.cos(y) * Math.cos(p) * d); v.camera.lookAt(0, 0, 0); shiftView(v, .17);
  };
});

/* CeNS: a sheet of reduced graphene oxide carrying manganese oxide */
addView($('exp-cens'), v => {
  const s = v.scene; v.reach = .4; inStudio(s, .8, 1.4); keyLight(s, -6, 10, 6, 12, 1.8, 0xfff0d2); const move = drift(v, .4, .2), A = 1.0, atoms = [], bonds = [], key = new Map();
  for (let i = -13; i <= 13; i++) for (let j = -11; j <= 11; j++) for (const b of [0, 1]) { const x = A * Math.sqrt(3) * (i + j / 2) , z = A * 1.5 * j + b * A; if (Math.abs(x) > 14 || Math.abs(z) > 10) continue; atoms.push([x, z]); }
  let sd = 4; const rnd = () => (sd = sd * 16807 % 2147483647) / 2147483647; const keep = atoms.filter(() => rnd() > .035); keep.forEach((a, i) => { for (let j = i + 1; j < keep.length; j++) { const d = Math.hypot(a[0] - keep[j][0], a[1] - keep[j][1]); if (d < A * 1.05) bonds.push([i, j]); } });
  const ball = new T.InstancedMesh(new T.SphereGeometry(.23, 24, 16), new T.MeshPhysicalMaterial({color: 0x101a16, roughness: .22, clearcoat: 1, metalness: .3}), keep.length), rod = new T.InstancedMesh(new T.CylinderGeometry(.065, .065, 1, 10), metal(0x8f7a48, .34), bonds.length); [ball, rod].forEach(m => { m.castShadow = m.receiveShadow = true; m.frustumCulled = false; s.add(m); });
  const oxy = keep.map((_, i) => i).filter(() => rnd() < .09), ox = new T.InstancedMesh(new T.SphereGeometry(.19, 20, 14), gloss(0x1d6b4e, .22), oxy.length), stem = new T.InstancedMesh(new T.CylinderGeometry(.05, .05, 1, 8), metal(0x8f7a48, .34), oxy.length); [ox, stem].forEach(m => { m.castShadow = true; m.frustumCulled = false; s.add(m); });
  const grains = Array.from({length: 15}, () => { const g = new T.Group(), n = 3 + rnd() * 4 | 0; for (let k = 0; k < n; k++) { const m = mesh(new T.IcosahedronGeometry(.42 + rnd() * .38, 0), metal(0xd0a653, .26, {flatShading: true}), (rnd() - .5) * .9, .35 + rnd() * .35, (rnd() - .5) * .9); m.rotation.set(rnd() * 6, rnd() * 6, rnd() * 6); g.add(m); } g.position.set((rnd() - .5) * 23, 0, (rnd() - .5) * 15); s.add(g); return g; });
  let t = 0, px = 99, pz = 99, push = 0; const wave = (x, z) => .55 * Math.sin(x * .38 + t * .55) * Math.cos(z * .34 - t * .4) + .22 * Math.sin(x * .8 - z * .6 + t * .8) - push * 1.7 * Math.exp(-((x - px) ** 2 + (z - pz) ** 2) * .16), o = new T.Object3D(), P = keep.map(() => V(0, 0, 0)), up = V(0, 1, 0), flat = new T.Plane(up, 0), q = V(0, 0, 0); let want = 0;
  v.canvas.addEventListener('pointermove', e => { const b = v.canvas.getBoundingClientRect(); ray.setFromCamera(new T.Vector2((e.clientX - b.left) / b.width * 2 - 1, 1 - (e.clientY - b.top) / b.height * 2), v.camera); if (ray.ray.intersectPlane(flat, q)) { px = q.x; pz = q.z; want = 1; } }); v.canvas.addEventListener('pointerleave', () => { want = 0; });
  gestures(v, {limit: [.9, .35]});
  v.tick = dt => { move(dt); if (!calm) t += dt; push = mix(push, want, calm ? 1 : 1 - Math.exp(-dt * 5)); keep.forEach((a, i) => { P[i].set(a[0], wave(a[0], a[1]), a[1]); o.position.copy(P[i]); o.rotation.set(0, 0, 0); o.scale.setScalar(1); o.updateMatrix(); ball.setMatrixAt(i, o.matrix); }); const d = V(0, 0, 0); bonds.forEach(([a, b], i) => { d.subVectors(P[b], P[a]); const l = d.length(); o.position.copy(P[a]).addScaledVector(d, .5); o.scale.set(1, l, 1); o.quaternion.setFromUnitVectors(up, d.normalize()); o.updateMatrix(); rod.setMatrixAt(i, o.matrix); }); oxy.forEach((n, i) => { const h = i % 3 ? .72 : -.72; o.quaternion.identity(); o.scale.setScalar(1); o.position.copy(P[n]); o.position.y += h; o.updateMatrix(); ox.setMatrixAt(i, o.matrix); o.position.y -= h / 2; o.scale.set(1, .7, 1); o.updateMatrix(); stem.setMatrixAt(i, o.matrix); }); [ball, rod, ox, stem].forEach(m => { m.instanceMatrix.needsUpdate = true; }); grains.forEach(g => { g.position.y = wave(g.position.x, g.position.z) + .12; });
    const y = .5 + v.yaw + v.mx + Math.sin(t * .1) * .1, p = .52 + v.pitch + v.my, r = v.w / v.h < 1 ? 19 : 16; v.camera.fov = 34; v.camera.position.set(Math.sin(y) * Math.cos(p) * r, Math.sin(p) * r, Math.cos(y) * Math.cos(p) * r); v.camera.lookAt(0, 0, 0); v.focus = r - 1.5; v.blur = 3.2; shiftView(v, .16); };
});

/* MathCo: 350 brass rods, and a wave that begins at one of them */
addView($('exp-mathco'), v => {
  const s = v.scene; v.reach = .45; inStudio(s, .62, .9); keyLight(s, -7, 12, 6, 11, 2.1, 0xffe6b8); const move = drift(v, .3, .14), N = 350, o = new T.Object3D(), col = new T.Color(), low = new T.Color(0x1c1a12), high = new T.Color(0xe0b45c), mid = new T.Color(0x2fae7c);
  const at = Array.from({length: N}, (_, i) => { const r = .385 * Math.sqrt(i), a = i * Math.PI * (3 - Math.sqrt(5)); return [Math.cos(a) * r, Math.sin(a) * r, r]; });
  const rod = new T.InstancedMesh(new T.CylinderGeometry(.15, .15, 1, 22).translate(0, .5, 0), metal(0xffffff, .3), N), cap = new T.InstancedMesh(new T.SphereGeometry(.15, 22, 12, 0, Math.PI * 2, 0, Math.PI / 2), metal(0xffffff, .2), N);
  [rod, cap].forEach(m => { m.castShadow = m.receiveShadow = true; m.frustumCulled = false; s.add(m); });
  s.add(mesh(new T.CylinderGeometry(7.7, 7.8, .34, 120), new T.MeshPhysicalMaterial({color: 0x080c0a, roughness: .3, clearcoat: .7}), 0, -.17, 0), mesh(new T.TorusGeometry(7.72, .035, 12, 160).rotateX(Math.PI / 2), metal(0xc9a055, .25), 0, 0, 0)); softFloor(s, 60, .5).position.y = -.35;
  let t = 0, next = 2.6, px = 0, pz = 0, push = 0, want = 0; const waves = [{x: 0, z: 0, t: 1.9}], flat = new T.Plane(V(0, 1, 0), -1), q = V(0, 0, 0), aim = e => { const b = v.canvas.getBoundingClientRect(); ray.setFromCamera(new T.Vector2((e.clientX - b.left) / b.width * 2 - 1, 1 - (e.clientY - b.top) / b.height * 2), v.camera); return ray.ray.intersectPlane(flat, q); };
  v.canvas.addEventListener('pointerleave', () => { want = 0; });
  gestures(v, {limit: [1.2, .3], hover: e => { if (aim(e) && Math.hypot(q.x, q.z) < 8) { px = q.x; pz = q.z; want = 1; } else want = 0; }, tap: e => { if (aim(e) && Math.hypot(q.x, q.z) < 8) { waves.push({x: q.x, z: q.z, t: 0}); if (waves.length > 5) waves.shift(); next = 5; v.dirty = true; } }});
  v.tick = dt => { move(dt); if (!calm) { t += dt; next -= dt; waves.forEach(w => { w.t += dt; }); if (next <= 0) { waves.push({x: 0, z: 0, t: 0}); next = 4.6; } while (waves.length && waves[0].t > 9) waves.shift(); } push = mix(push, want, calm ? 1 : 1 - Math.exp(-dt * 5));
    at.forEach(([x, z, r], i) => { let h = .4 + .75 * Math.exp(-r * r * .3); waves.forEach(w => { const d = Math.hypot(x - w.x, z - w.z) - w.t * 1.9; h += 1.75 * Math.exp(-d * d * 1.25) * Math.exp(-w.t * .2) * smooth(w.t * 1.6); }); h += push * 1.2 * Math.exp(-((x - px) ** 2 + (z - pz) ** 2) * .7); o.position.set(x, 0, z); o.scale.set(1, h, 1); o.updateMatrix(); rod.setMatrixAt(i, o.matrix); o.position.y = h; o.scale.setScalar(1); o.updateMatrix(); cap.setMatrixAt(i, o.matrix); if (i) col.copy(low).lerp(high, smooth((h - .42) / 1.35)); else col.copy(mid); rod.setColorAt(i, col); cap.setColorAt(i, col); });
    [rod, cap].forEach(m => { m.instanceMatrix.needsUpdate = m.instanceColor.needsUpdate = true; });
    const y = .5 + v.yaw + v.mx + Math.sin(t * .09) * .12, p = .62 + v.pitch + v.my, d = v.w / v.h < 1 ? 30 : 28.5; v.camera.fov = 34; v.camera.position.set(Math.sin(y) * Math.cos(p) * d, Math.sin(p) * d, Math.cos(y) * Math.cos(p) * d); v.camera.lookAt(0, .5, 0); v.focus = d - 1; v.blur = 1.6; shiftView(v, .225); };
});

/* IEEE: a campus and a business district, with six gatherings and 648 people moving between them */
addView($('exp-ieee'), v => {
  const s = v.scene; v.reach = .5; inStudio(s, .4, .6); keyLight(s, -10, 17, 12, 19, 1.7, 0xffe4b4); const move = drift(v, .2, .08); let sd = 17; const rnd = () => (sd = sd * 16807 % 2147483647) / 2147483647, N = 648, o = new T.Object3D(), col = new T.Color();
  const deck = mesh(new T.CylinderGeometry(1, 1.01, .3, 160).scale(12.2, 1, 8.2), new T.MeshPhysicalMaterial({color: 0x0a100d, roughness: .42, clearcoat: .5, clearcoatRoughness: .3, envMapIntensity: .5, transparent: true, opacity: .8}), 0, -.16, .3), rim = new T.EllipseCurve(0, 0, 12.22, 8.22).getPoints(200).map(p => V(p.x, 0, p.y + .3)); s.add(deck, mesh(new T.TubeGeometry(new T.CatmullRomCurve3(rim, true), 300, .04, 8, true), metal(0xc9a055, .25))); softFloor(s, 90, .5).position.y = -.32; const box = (g, m, w, h, d, x, y, z, r = .03) => { const b = mesh(new T.RoundedBoxGeometry(w, h, d, 2, r), m, x, y, z); g.add(b); return b; }, glow = (r, gr, b) => new T.MeshBasicMaterial({color: new T.Color(r, gr, b)});
  /* academia */
  const A = new T.Group(), stone = new T.MeshStandardMaterial({color: 0x9c9179, roughness: .78}), brass = metal(0xc9a055, .3), warm = glow(1.5, .92, .38); A.position.set(-7.9, 0, -.8); A.rotation.y = .42; s.add(A);
  [[6.6, 5.6], [6.2, 5.2], [5.8, 4.8]].forEach(([w, d], i) => box(A, stone, w, .2, d, 0, .1 + i * .2, 0)); box(A, stone, 4.5, 2.7, 3, 0, 1.95, -.6); A.add(mesh(new T.PlaneGeometry(.95, 1.9), warm, 0, 1.55, .92, false)); [-1.5, 1.5].forEach(x => A.add(mesh(new T.PlaneGeometry(.5, 1.1), warm, x, 1.85, .92, false)));
  const flute = new T.CylinderGeometry(.17, .21, 2.45, 20); for (let i = 0; i < 6; i++) { const x = (i - 2.5) * .98; A.add(mesh(flute, stone, x, 1.88, 1.9)); box(A, stone, .52, .12, .52, x, .67, 1.9); box(A, stone, .5, .13, .5, x, 3.15, 1.9); }
  box(A, stone, 5.6, .42, 4.6, 0, 3.42, 0); box(A, brass, 5.66, .05, 4.66, 0, 3.66, 0, .01); const tri = new T.Shape([[-2.85, 0], [2.85, 0], [0, 1.05]].map(p => new T.Vector2(...p))); A.add(mesh(new T.ExtrudeGeometry(tri, {depth: 1.2, bevelEnabled: true, bevelSize: .06, bevelThickness: .06, bevelSegments: 2}), stone, 0, 3.74, 1.05));
  A.add(mesh(new T.CylinderGeometry(1.35, 1.45, .9, 48), stone, 0, 4.1, -.7), mesh(new T.SphereGeometry(1.32, 48, 24, 0, Math.PI * 2, 0, Math.PI / 2), new T.MeshPhysicalMaterial({color: 0x14543c, metalness: .55, roughness: .36, clearcoat: .5}), 0, 4.55, -.7), mesh(new T.TorusGeometry(1.34, .05, 10, 60).rotateX(Math.PI / 2), brass, 0, 4.56, -.7), mesh(new T.CylinderGeometry(.03, .16, .7, 16), brass, 0, 6.15, -.7)); for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; A.add(mesh(new T.SphereGeometry(.09, 10, 8), warm, Math.sin(a) * 1.41, 4.14, -.7 + Math.cos(a) * 1.41, false)); }
  /* industry */
  const B = new T.Group(); B.position.set(7.5, 0, -1.2); B.rotation.y = -.35; s.add(B);
  const win = (nx, ny) => canvasTexture(sheet(nx * 16, ny * 16, (c, w, h) => { c.fillStyle = '#000'; c.fillRect(0, 0, w, h); for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) { const k = rnd(); c.fillStyle = k < .42 ? `rgba(255,${190 + rnd() * 30 | 0},${100 + rnd() * 50 | 0},${.35 + rnd() * .65})` : 'rgba(80,130,105,.13)'; c.fillRect(i * 16 + 3, j * 16 + 3, 10, 11); } }));
  [[-2.1, .9, 1.5, 4.8, 1.5], [-.1, -.8, 1.75, 8.6, 1.75], [2, .3, 1.55, 6.3, 1.6], [-2.3, -1.9, 1.5, 6.9, 1.4], [2.2, -2.2, 1.6, 7.6, 1.5], [.1, 1.7, 1.4, 3.2, 1.3]].forEach(([x, z, w, h, d], i) => { const dark = new T.MeshPhysicalMaterial({color: 0x0a100d, metalness: 0, roughness: .75, envMapIntensity: .25, specularIntensity: .12, emissive: 0xffffff, emissiveIntensity: .95, emissiveMap: win(Math.round(w * 6), Math.round(h * 4.2))}), top = new T.MeshStandardMaterial({color: 0x121815, roughness: .6}); B.add(mesh(new T.BoxGeometry(w, h, d), [dark, dark, top, top, dark, dark], x, h / 2, z)); box(B, i % 2 ? brass : top, w + .06, .08, d + .06, x, h, z, .01); [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(([a, b]) => box(B, brass, .05, h, .05, x + a * w / 2, h / 2, z + b * d / 2, .01)); if (h > 7) B.add(mesh(new T.CylinderGeometry(.015, .05, 1.5, 10), brass, x, h + .75, z), mesh(new T.SphereGeometry(.07, 12, 8), glow(2, 1.2, .4), x, h + 1.5, z, false)); });
  /* crane, trees and street lamps */
  const jib = new T.Group(); jib.position.set(-2.3, 6.9, -1.9); B.add(jib); jib.add(mesh(new T.BoxGeometry(.07, 1.5, .07), brass, 0, .75, 0), mesh(new T.BoxGeometry(2.7, .06, .06), brass, .75, 1.5, 0), mesh(new T.BoxGeometry(.25, .2, .2), stone, -.55, 1.42, 0), mesh(new T.CylinderGeometry(.008, .008, .9, 5), brass, 1.8, 1.05, 0), mesh(new T.SphereGeometry(.05, 10, 8), glow(2, .5, .25), 2.1, 1.56, 0, false));
  const ring = (n, f) => Array.from({length: n}, (_, i) => f(i)), trees = ring(34, i => { const a = i / 34 * Math.PI * 2 + rnd() * .1, k = .9 + rnd() * .04; return [Math.cos(a) * 12.2 * k, .3 + Math.sin(a) * 8.2 * k, .75 + rnd() * .5]; }).filter(([x, z]) => z < 4.6 && !(Math.abs(x) > 4.6 && z > -4.6 && Math.abs(x) < 10.9)), leaf = new T.InstancedMesh(new T.IcosahedronGeometry(.34, 2), new T.MeshStandardMaterial({color: 0x1b5a40, roughness: .85, flatShading: true}), trees.length * 4), trunk = new T.InstancedMesh(new T.CylinderGeometry(.035, .06, .7, 8).translate(0, .35, 0), new T.MeshStandardMaterial({color: 0x2c2417, roughness: .9}), trees.length);
  trees.forEach(([x, z, k], i) => { o.rotation.set(0, 0, 0); o.position.set(x, 0, z); o.scale.setScalar(k); o.updateMatrix(); trunk.setMatrixAt(i, o.matrix); for (let n = 0; n < 4; n++) { o.position.set(x + (rnd() - .5) * .34, k * (.72 + n * .16), z + (rnd() - .5) * .34); o.rotation.set(rnd() * 6, rnd() * 6, 0); o.scale.setScalar(k * (1.05 - n * .17)); o.updateMatrix(); leaf.setMatrixAt(i * 4 + n, o.matrix); } });
  const posts = [[-5.6, 5.2], [-2, 7.4], [2, 7.4], [5.6, 5.2], [-1.9, 3.7], [1.9, 3.7], [0, -1], [-4.2, -4.6], [4.2, -4.6], [0, -5.2], [7.6, 3.4], [-7.6, 3.9]], pole = new T.InstancedMesh(new T.CylinderGeometry(.018, .03, 1.15, 8).translate(0, .575, 0), brass, posts.length), bulb = new T.InstancedMesh(new T.SphereGeometry(.075, 12, 8), glow(2.4, 1.6, .75), posts.length); posts.forEach(([x, z], i) => { o.rotation.set(0, 0, 0); o.scale.setScalar(1); o.position.set(x, 0, z); o.updateMatrix(); pole.setMatrixAt(i, o.matrix); o.position.y = 1.2; o.updateMatrix(); bulb.setMatrixAt(i, o.matrix); });
  [leaf, trunk, pole, bulb].forEach(m => { m.castShadow = m !== bulb; m.receiveShadow = m !== bulb; m.frustumCulled = false; s.add(m); });
  const pool = canvasTexture(sheet(128, 128, c => { const g = c.createRadialGradient(64, 64, 0, 64, 64, 64); g.addColorStop(0, 'rgba(255,205,125,1)'); g.addColorStop(.35, 'rgba(240,180,95,.35)'); g.addColorStop(1, 'rgba(230,170,80,0)'); c.fillStyle = g; c.fillRect(0, 0, 128, 128); })), light = (x, z, r, a) => { const m = new T.Mesh(new T.PlaneGeometry(r * 2, r * 2).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({map: pool, transparent: true, opacity: a, depthWrite: false, blending: T.AdditiveBlending, toneMapped: false})); m.position.set(x, .012, z); m.renderOrder = 3; s.add(m); return m; };
  posts.forEach(([x, z]) => light(x, z, 1.25, .3)); [[-6.4, 2.6, 0x000000]].forEach(([x, z]) => light(x, z, 2.6, .34)); light(6.2, 1.4, 2.4, .26); const lampA = new T.PointLight(0xffc277, 11, 9, 1.8), lampB = new T.PointLight(0xffc277, 7, 9, 1.8); lampA.position.set(-6.3, 1.6, 2.9); lampB.position.set(5.6, 2, 2); s.add(lampA, lampB);
  /* six gatherings, one for each programme */
  const C = [[-2.15, -2.75], [2.15, -2.75], [-4, 3.5], [0, 1.45], [4, 3.5], [0, 5.75]], heat = new Float32Array(6), dais = C.map(([x, z]) => { const m = mesh(new T.CylinderGeometry(.5, .54, .14, 48), new T.MeshPhysicalMaterial({color: 0x123c2c, roughness: .4, clearcoat: .6}), x, .07, z), e = new T.Mesh(new T.TorusGeometry(.5, .022, 10, 60).rotateX(Math.PI / 2), new T.MeshBasicMaterial({color: 0xe0b45c, toneMapped: false})); e.position.set(x, .145, z); s.add(m, e, mesh(new T.CylinderGeometry(.075, .13, .52, 14), new T.MeshPhysicalMaterial({color: 0xe9dfc4, roughness: .4, clearcoat: .5}), x, .4, z), mesh(new T.SphereGeometry(.105, 16, 12), new T.MeshPhysicalMaterial({color: 0xe9dfc4, roughness: .4, clearcoat: .5}), x, .77, z)); return {e, l: light(x, z, 2.5, .3)}; });
  const slots = []; C.forEach(([x, z], g) => { let n = 0; for (const r of [.82, 1.09, 1.36, 1.63, 1.9]) { const c = Math.floor(Math.PI * 2 * r / .375); for (let i = 0; i < c && n < 98; i++, n++) { const a = i / c * Math.PI * 2 + r * 3; slots.push({x: x + Math.cos(a) * r + (rnd() - .5) * .07, z: z + Math.sin(a) * r + (rnd() - .5) * .07, g}); } } });
  while (slots.length < N) { const left = slots.length % 2; slots.push({x: left ? -7 + rnd() * 1.7 : 5.6 + rnd() * 2.6, z: left ? 3.1 + rnd() * 1.4 : 1.4 + rnd() * 1.1, g: -1}); }
  /* the people: green from the campus, gold from the companies */
  const body = new T.InstancedMesh(new T.CylinderGeometry(.055, .1, .36, 12).translate(0, .18, 0), new T.MeshPhysicalMaterial({color: 0xffffff, roughness: .35, metalness: .45, clearcoat: .6}), N), head = new T.InstancedMesh(new T.SphereGeometry(.075, 14, 10), body.material, N), folk = slots.map((q, i) => ({q, p: V(q.x, 0, q.z), walk: null, tone: rnd() < smooth(q.x / 9.5 + .5) ? new T.Color(0xc99a45) : new T.Color(0x23835f)})), green = new T.Color(0x23835f);
  [body, head].forEach(m => { m.castShadow = m.receiveShadow = true; m.frustumCulled = false; s.add(m); });
  const send = (f, q) => { const a = f.p.clone(), b = V(q.x, 0, q.z), side = V(-(b.z - a.z), 0, b.x - a.x).multiplyScalar(.16 + rnd() * .14); f.walk = {c: new T.QuadraticBezierCurve3(a, a.clone().lerp(b, .5).add(side), b), t: 0, len: a.distanceTo(b)}; f.q = q; }, trade = () => { const a = folk[rnd() * N | 0], b = folk[rnd() * N | 0]; if (a.walk || b.walk || a.q.g === b.q.g || a.tone.equals(b.tone) && rnd() < .7) return; const qa = a.q, qb = b.q; if (Math.hypot(qa.x - qb.x, qa.z - qb.z) > 8.5) return; send(a, qb); send(b, qa); };
  /* the links */
  A.updateMatrixWorld(); B.updateMatrixWorld(); const from = [[0, 3.6, 2.4], [-1.9, 3.6, 2.4], [1.9, 3.6, 2.4]].map(p => A.localToWorld(V(...p))), dome = A.localToWorld(V(0, 6.5, -.7)), to = [[-2.1, 4.8, .9], [.1, 3.2, 1.7], [2, 6.3, .3]].map(p => B.localToWorld(V(...p))), mast = B.localToWorld(V(-.1, 8.7, -.8));
  const lineM = new T.MeshBasicMaterial({color: 0xc9a55c, transparent: true, opacity: .55, toneMapped: false}), arcs = [], arc = (a, b, k, kind, g) => { const c = new T.QuadraticBezierCurve3(a, a.clone().lerp(b, .5).add(V(0, a.distanceTo(b) * k, 0)), b); s.add(new T.Mesh(new T.TubeGeometry(c, 64, .017, 6), lineM)); arcs.push({c, kind, g, was: 0, len: c.getLength()}); }, up = g => V(C[g][0], .95, C[g][1]);
  C.forEach((_, g) => { arc(from[g % 3], up(g), .2, 0, g); arc(to[(g + 1) % 3], up(g), .2, 1, g); }); [[0, 3], [1, 3], [3, 5], [2, 5], [4, 5], [2, 3], [4, 3]].forEach(([a, b]) => arc(up(a), up(b), .26, 2, b)); arc(dome, mast, .17, 0, -1); arc(mast.clone(), dome.clone(), .24, 1, -1);
  const TR = 22, comet = new T.InstancedMesh(new T.SphereGeometry(.095, 12, 8), new T.MeshBasicMaterial({toneMapped: false}), arcs.length * TR), tint = [new T.Color(0x45dd9a), new T.Color(0xffc75c), new T.Color(0xf3e6c0)]; comet.frustumCulled = false; s.add(comet); arcs.forEach((a, i) => { for (let k = 0; k < TR; k++) comet.setColorAt(i * TR + k, tint[a.kind].clone().multiplyScalar((1 - k / TR) ** 1.6)); });
  /* the reflection: a second copy below the floor, kept inside its edge */
  const wet = new Map(), under = m => { if (Array.isArray(m)) return m.map(under); if (!wet.has(m)) { const c = m.clone(); c.onBeforeCompile = f => { f.vertexShader = f.vertexShader.replace('void main() {', 'varying vec3 vRW;\nvoid main() {').replace('#include <project_vertex>', '#include <project_vertex>\nvec4 rw=vec4(transformed,1.);\n#ifdef USE_INSTANCING\nrw=instanceMatrix*rw;\n#endif\nvRW=(modelMatrix*rw).xyz;'); f.fragmentShader = f.fragmentShader.replace('void main() {', 'varying vec3 vRW;\nvoid main() {\nvec3 rd=vRW-cameraPosition;vec2 rh=(cameraPosition-rd*cameraPosition.y/rd.y).xz;if(length((rh-vec2(0.,.3))/vec2(12.15,8.15))>1.)discard;'); }; c.customProgramCacheKey = () => 'under'; wet.set(m, c); } return wet.get(m); };
  const glass = new T.Group(); glass.scale.y = -1; glass.position.y = -.02; s.add(glass); [A, B].forEach(g => glass.add(g.clone())); [leaf, trunk, pole, bulb, body, head].forEach(m => { const c = new T.InstancedMesh(m.geometry, m.material, m.count); c.instanceMatrix = m.instanceMatrix; c.userData.of = m; c.frustumCulled = false; glass.add(c); }); glass.traverse(m => { if (m.isMesh) { m.material = under(m.material); m.castShadow = m.receiveShadow = false; } }); const jib2 = glass.children[1].children[B.children.indexOf(jib)];
  /* pointing at someone shows who they connect with */
  const webG = new T.BufferGeometry(); webG.setAttribute('position', new T.BufferAttribute(new Float32Array(16 * 6), 3)); const web = new T.LineSegments(webG, new T.LineBasicMaterial({color: 0x8ff0c4, transparent: true, opacity: .95, toneMapped: false})); web.frustumCulled = false; web.visible = false; s.add(web);
  let t = 3, me = -1, kin = [], hold = 0; const flat = new T.Plane(V(0, 1, 0), -.3), q = V(0, 0, 0), pick = e => { const b = v.canvas.getBoundingClientRect(); ray.setFromCamera(new T.Vector2((e.clientX - b.left) / b.width * 2 - 1, 1 - (e.clientY - b.top) / b.height * 2), v.camera); if (!ray.ray.intersectPlane(flat, q)) { me = -1; return; } let d = .5, n = -1; folk.forEach((f, i) => { const h = Math.hypot(f.p.x - q.x, f.p.z - q.z); if (h < d) { d = h; n = i; } }); if (n === me) return; me = n; v.dirty = true; if (n < 0) return; const a = folk[n].p; kin = folk.map((f, i) => [f.p.distanceTo(a), i]).filter(p => p[0] > .5 && p[0] < 5).sort((x, y) => x[1] * 7919 % 101 - y[1] * 7919 % 101).slice(0, 14).map(p => p[1]); };
  v.canvas.addEventListener('pointerleave', () => { me = -1; }); gestures(v, {limit: [.6, .2], hover: pick, tap: pick});
  v.tick = dt => { move(dt); if (!calm) { t += dt; hold -= dt; if (hold <= 0) { trade(); hold = .07; } }
    jib.rotation.y = jib2.rotation.y = Math.sin(t * .13) * 1.1 + 2.4;
    arcs.forEach((a, i) => { const u = (t * .13 + i * .381) % 1; if (u < a.was && a.g >= 0 && !calm) heat[a.g] = 1; a.was = u; for (let k = 0; k < TR; k++) { const w = u - k * .055 / a.len; o.rotation.set(0, 0, 0); o.position.copy(a.c.getPoint(Math.max(0, w))); o.scale.setScalar(w < 0 ? 0 : (1 - k / TR) ** .8); o.updateMatrix(); comet.setMatrixAt(i * TR + k, o.matrix); } }); comet.instanceMatrix.needsUpdate = true;
    dais.forEach((d, g) => { heat[g] *= Math.exp(-dt * .9); d.e.scale.setScalar(1 + heat[g] * .1); d.l.material.opacity = .24 + heat[g] * .5; });
    const linked = me >= 0 ? new Set(kin) : null; folk.forEach((f, i) => { let hop = 0; if (f.walk) { const w = f.walk; w.t = Math.min(1, w.t + dt * 1.05 / w.len); w.c.getPoint(smooth(w.t) * .5 + w.t * .5, f.p); hop = Math.abs(Math.sin(t * 9 + i)) * .045; if (w.t >= 1) f.walk = null; } const on = i === me, lk = linked?.has(i); let k = on ? 3 : lk ? 2.4 : f.walk ? 1.45 : 1; if (f.q.g >= 0 && !f.walk) { const c = C[f.q.g], d = Math.hypot(f.p.x - c[0], f.p.z - c[1]), h = heat[f.q.g]; k += 1.5 * h * Math.exp(-(((d - (1 - h) * 2.6) * 2.2) ** 2)); } if (on) hop = .2; else if (lk) hop = .08; o.position.set(f.p.x, hop, f.p.z); o.scale.setScalar(1.3); o.updateMatrix(); body.setMatrixAt(i, o.matrix); o.position.y = hop + .56; o.updateMatrix(); head.setMatrixAt(i, o.matrix); col.copy(f.tone).multiplyScalar(k); body.setColorAt(i, col); head.setColorAt(i, col); }); [body, head].forEach(m => { m.instanceMatrix.needsUpdate = m.instanceColor.needsUpdate = true; }); glass.children.forEach(c => { const m = c.userData.of; if (m?.instanceColor) c.instanceColor = m.instanceColor; });
    web.visible = me >= 0; if (me >= 0) { const P = webG.attributes.position, a = folk[me].p; kin.forEach((i, k) => { const b = folk[i].p; P.setXYZ(k * 2, a.x, .78, a.z); P.setXYZ(k * 2 + 1, b.x, .66, b.z); }); webG.setDrawRange(0, kin.length * 2); P.needsUpdate = true; }
    const y = v.yaw + v.mx + .06 + Math.sin(t * .08) * .07, p = .47 + v.pitch + v.my, d = v.w / v.h < 1 ? 47 : 42; v.camera.fov = 34; v.camera.position.set(Math.sin(y) * Math.cos(p) * d, Math.sin(p) * d, Math.cos(y) * Math.cos(p) * d); v.camera.lookAt(0, 1.9, 0); shiftView(v, v.w / v.h > 1.45 ? .215 : .2); };
  v.over = ctx => { const k = v.w > 860 ? 17 : 14, a = toScreen(v, V(-7.9, 7.5, -.8)), b = toScreen(v, V(7.5, 11, -1.2)); label(ctx, 'Academia', a.x, a.y, '#ece6d6', k, 'center'); label(ctx, 'Industry', b.x, b.y, '#ece6d6', k, 'center'); };
});

/* The degree: a Galton board. 69 balls, one for each student, and the gold one lands second */
addView($('exp-be'), v => {
  const s = v.scene; v.reach = .5; inStudio(s, .5, 1.9); keyLight(s, -6, 9, 12, 10, 2.1, 0xffe6bb); const move = drift(v, .34, .14); let sd = 23; const rnd = () => (sd = sd * 16807 % 2147483647) / 2147483647;
  const ROWS = 12, DX = .66, DY = .5, R0 = .155, TOP = 4.1, BIN = TOP - ROWS * DY - .3, FLOOR = BIN - 2.55, WID = DX * 13, black = new T.MeshPhysicalMaterial({color: 0x090d0b, roughness: .28, clearcoat: 1, clearcoatRoughness: .08}), brass = metal(0xcfa557, .24), frame = (w, h, d, x, y, z, m = black, r = .05) => { const b = mesh(new T.RoundedBoxGeometry(w, h, d, 3, r), m, x, y, z); s.add(b); return b; };
  const felt = field(256, 90, 2, 12), back = mesh(new T.PlaneGeometry(WID + .3, 9.9), new T.MeshStandardMaterial({color: 0x0e3526, roughness: .95, normalMap: bumps(256, felt, 1.5, 6)}), 0, .55, -.32); s.add(back);
  [-1, 1].forEach(q => { frame(.34, 10.4, 1.05, q * (WID / 2 + .3), .55, 0); frame(.035, 10.1, .035, q * (WID / 2 + .12), .55, .5, brass, .01); }); frame(WID + .94, .34, 1.05, 0, 5.75, 0); const matte = new T.MeshStandardMaterial({color: 0x0a0e0c, roughness: .8, envMapIntensity: .35}); frame(WID + .94, .3, 1.05, 0, FLOOR - .16, 0, matte); frame(WID + 1.9, .3, 2.3, 0, FLOOR - .75, 0, matte); [-1, 1].forEach(q => frame(.03, 10.3, .03, q * (WID / 2 + .46), .55, .52, brass, .01)); frame(WID + .95, .03, .03, 0, 5.9, .52, brass, .01); frame(WID + 1.94, .05, 2.34, 0, FLOOR - .7, 0, brass, .02); [-1, 1].forEach(q => frame(.5, .5, .9, q * 3.4, FLOOR - .42, 0)); softFloor(s, 60, .5).position.y = FLOOR - .9;
  const pins = []; for (let r = 0; r < ROWS; r++) for (let c = 0; c <= r + 2; c++) { const x = (c - (r + 2) / 2) * DX; if (Math.abs(x) < WID / 2 - .05) pins.push([x, TOP - r * DY]); } const o = new T.Object3D(), pin = new T.InstancedMesh(new T.CylinderGeometry(.05, .05, .62, 16).rotateX(Math.PI / 2), brass, pins.length), tip = new T.InstancedMesh(new T.SphereGeometry(.062, 14, 10), metal(0xf0c874, .16), pins.length); pins.forEach(([x, y], i) => { o.position.set(x, y, 0); o.updateMatrix(); pin.setMatrixAt(i, o.matrix); o.position.z = .31; o.updateMatrix(); tip.setMatrixAt(i, o.matrix); }); [pin, tip].forEach(m => { m.castShadow = m.receiveShadow = true; s.add(m); });
  for (let i = 0; i <= 13; i++) frame(.045, 2.5, .6, (i - 6.5) * DX, FLOOR + 1.25, 0, i % 13 ? brass : black, .012); [-1, 1].forEach(q => { const f = frame(3.1, .09, .62, q * 1.93, 5.06, 0, brass, .03); f.rotation.z = q * .24; });
  const pdf = new T.CatmullRomCurve3(Array.from({length: 61}, (_, i) => { const x = (i / 60 - .5) * WID * .98; return V(x, FLOOR + .16 + 2.2 * Math.exp(-((x / DX) ** 2) / 8.4), .46); })); s.add(mesh(new T.TubeGeometry(pdf, 160, .022, 8), new T.MeshBasicMaterial({color: 0xe8bd66, toneMapped: false}), 0, 0, 0, false));
  /* how many land in each place, lowest to highest: the last is first, and the one before it is hers */
  const want = [0, 1, 2, 5, 9, 12, 13, 11, 8, 4, 2, 1, 1], M = 69, aim = want.flatMap((n, b) => Array(n).fill(b)); for (let i = M - 1; i > 0; i--) { const j = rnd() * (i + 1) | 0; [aim[i], aim[j]] = [aim[j], aim[i]]; } const gold = 52; { const j = aim.indexOf(11); [aim[gold], aim[j]] = [aim[j], aim[gold]]; }
  const ball = new T.InstancedMesh(new T.SphereGeometry(R0, 28, 18), new T.MeshPhysicalMaterial({color: 0xffffff, metalness: .35, roughness: .16, clearcoat: 1}), M); ball.castShadow = ball.receiveShadow = true; ball.frustumCulled = false; s.add(ball); const hers = mesh(new T.SphereGeometry(R0 * 1.12, 36, 24), metal(0xffc95a, .12, {emissive: 0x8a5a10, emissiveIntensity: .7})); s.add(hers); const spark = new T.PointLight(0xffc65c, 5, 3, 1.6); s.add(spark); const tone = [0x2f9a70, 0x1f7553, 0xd9cfb2, 0x2a8a64].map(c => new T.Color(c)); for (let i = 0; i < M; i++) ball.setColorAt(i, tone[i % 4]);
  const fill = Array(13).fill(0), runs = aim.map((b, i) => { const turns = Array.from({length: ROWS}, (_, r) => r < b ? 1 : 0); for (let k = ROWS - 1; k > 0; k--) { const j = rnd() * (k + 1) | 0; [turns[k], turns[j]] = [turns[j], turns[k]]; } const n = fill[b]++, xs = [0]; turns.forEach((u, r) => xs.push(xs[r] + (u - .5) * DX)); return {xs, x: (b - 6) * DX + (want[b] === 1 ? 0 : (n % 2 ? 1 : -1) * .155), y: FLOOR + R0 + Math.floor(n / 2) * .295 + (n % 2) * .03, z: (rnd() - .5) * .05}; });
  const STEP = .17, GAP = .2, LAND = .5, END = M * GAP + ROWS * STEP + LAND + .4, STAY = 9, at = V(0, 0, 0); let t = calm ? END : 6.5;
  const place = (i, T0) => { const k = T0 - i * GAP, u = runs[i]; if (k < 0) { const w = i - Math.max(0, T0 / GAP), row = Math.floor(w / 11), c = w % 11; return at.set((c - 5) * .3 * Math.min(1, .35 + row * .3 + .2), 5.3 + Math.min(row, 1) * .2, 0).setX(clamp((c - 5) * .31, -1.7, 1.7)); }
    const g = k / STEP; if (g < ROWS) { const r = Math.floor(g), f = g - r, y0 = TOP - r * DY + R0 + .05; return at.set(mix(u.xs[r], u.xs[r + 1], f), y0 + .55 * f * (1 - f) - DY * f * f * .65 - DY * f * .35, u.z); }
    const f = clamp((k - ROWS * STEP) / LAND, 0, 1), y0 = TOP - ROWS * DY + R0 + .05, fall = Math.min(1, f * 1.5), b = f > .667 ? Math.sin((f - .667) * 9.42) * .07 : 0; return at.set(mix(u.xs[ROWS], u.x, smooth(fall * 1.4)), mix(y0, u.y, fall * fall) + b, u.z); };
  gestures(v, {limit: [.7, .25], tap: () => { t = 0; v.dirty = true; }});
  v.tick = dt => { move(dt); if (!calm) { t += dt; if (t > END + STAY) t = 0; } const out = clamp((t - END - STAY + 1.1) / 1.1, 0, 1); for (let i = 0; i < M; i++) { place(i, t); if (out) at.z += out * .1; o.position.copy(at); o.scale.setScalar(i === gold ? 0 : 1 - smooth(out)); o.updateMatrix(); ball.setMatrixAt(i, o.matrix); if (i === gold) { hers.position.copy(at); hers.scale.setScalar(Math.max(.001, 1 - smooth(out))); spark.position.copy(at).setZ(.7); } } ball.instanceMatrix.needsUpdate = true;
    v.tag = smooth((t - gold * GAP - ROWS * STEP - LAND) * 1.6) * (1 - out); const y = -.36 + v.yaw + v.mx + Math.sin(performance.now() * .00012) * .05 * !calm, p = .1 + v.pitch + v.my, d = v.w / v.h < 1 ? 26.5 : 27; v.camera.fov = 32; v.camera.position.set(Math.sin(y) * Math.cos(p) * d, Math.sin(p) * d, Math.cos(y) * Math.cos(p) * d); v.camera.lookAt(0, -.35, 0); shiftView(v, .21); };
  v.over = ctx => { if (!(v.tag > .02)) return; const a = toScreen(v, hers.position), x = a.x, y = a.y - 58; ctx.globalAlpha = v.tag; ctx.strokeStyle = '#ffd27a'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(a.x, a.y - 14); ctx.lineTo(x, y + 8); ctx.stroke(); label(ctx, '2nd of 69', x, y, '#ffd98f', v.w > 860 ? 17 : 14, 'center'); ctx.globalAlpha = 1; };
});

/* ---------- The loop. Only scenes on screen are drawn, and quality drops if a device struggles. ---------- */
function prepare(v) { v.ready = true; v.make(v); const size = () => { v.w = v.canvas.clientWidth; v.h = v.canvas.clientHeight; v.dirty = true; }; size(); v.ro = new ResizeObserver(size); v.ro.observe(v.canvas); }
let last = 0, slow = 0, fast = 0;
function frame(now) {
  if (window.__hold) return; requestAnimationFrame(frame); const dt = Math.min(.1, (now - last) / 1000 || .016); last = now;
  const waiting = views.find(v => v.near && !v.ready); if (waiting) { prepare(waiting); return; }
  const live = views.filter(v => v.seen && v.ready); live.forEach(v => { v.tick(dt); draw(v); });
  if (live.length && !document.hidden) { if (dt > .03) slow++; else fast++; if (slow + fast > 50) { if (slow > 30 && quality > .5) quality = Math.max(.5, quality * .8); slow = fast = 0; } }
}
window.scenes = {views, prepare, draw};
document.documentElement.classList.add('gl');
requestAnimationFrame(frame);
