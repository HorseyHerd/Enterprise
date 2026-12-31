// Enterprise Texture: brushes. A stroke is gathered in its own picture, laid out like the texture: in 3D, each dab
// is projected from the screen onto the model (only where the model can be seen, fading where it turns away, and
// mirrored across the model when symmetry is on); in the flat view, dabs land straight on the texture. While the
// stroke goes on, the paint layer shows it live; when it ends, the session adds it to the layer for good and keeps
// what it covered so the stroke can be undone.
import * as THREE from 'three';
import { makeRT } from './tex-gpu.js';
import { QUAD_VERT } from './tex-glsl.js';

export const BRUSH_SHAPES = [
  { id: 'round', label: 'Round', mode: 0 }, { id: 'square', label: 'Square', mode: 1 }, { id: 'splatter', label: 'Splatter', mode: 2 },
  { id: 'grunge', label: 'Grunge', mode: 3 }, { id: 'scratches', label: 'Scratches', mode: 4 }, { id: 'dots', label: 'Dots', mode: 5 },
];
export const defaultBrush = () => ({
  size: 30, hardness: 0.6, flow: 1, opacity: 1, spacing: 0.12, shape: 'round', angle: 0, follow: false, jitter: 0, sizeJitter: 0, scatter: 0,
  pressureSize: true, pressureFlow: false, buildUp: false, smooth: 0.2, through: false, angleLimit: 0.1,
  values: { color: '#b8483a', rough: 0.45, metal: 0, height: 0.4, emit: '#ff8a2b', alpha: 1 },
  chans: { color: true, rough: true, metal: true, height: false, emit: false, alpha: false }, material: null, maskValue: 1,
});

const SHAPE_GLSL = /* glsl */`
float bh(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f); return mix(mix(bh(i), bh(i + vec2(1, 0)), u.x), mix(bh(i + vec2(0, 1)), bh(i + vec2(1, 1)), u.x), u.y); }
float brushShape(vec2 d, float hard, int shape, float seed) {
  float r = shape == 1 ? max(abs(d.x), abs(d.y)) : length(d); if (r >= 1.0) return 0.0;
  float a = 1.0 - smoothstep(min(hard, 0.995), 1.0, r);
  vec2 s = vec2(seed * 7.13, seed * 3.71);
  if (shape == 2) { float n = vn(d * 4.0 + s) * 0.6 + vn(d * 9.0 + s.yx) * 0.4; a *= smoothstep(0.52, 0.6, n + (1.0 - r) * 0.12); }
  else if (shape == 3) { float n = vn(d * 3.0 + s) * 0.5 + vn(d * 7.0 + s.yx) * 0.3 + vn(d * 19.0 + s) * 0.2; a *= smoothstep(0.38, 0.72, n); }
  else if (shape == 4) { float row = floor(d.y * 7.0 + 3.5); float w = abs(fract(d.y * 7.0 + 0.5 + (vn(vec2(d.x * 1.5, row + s.x)) - 0.5) * 0.6) - 0.5); a *= smoothstep(0.12, 0.02, w) * step(0.45, bh(vec2(row, s.y))); }
  else if (shape == 5) { vec2 g = fract(d * 3.5 + 0.5) - 0.5; a *= smoothstep(0.32, 0.24, length(g)); }
  return a;
}`;
const DAB3_VERT = /* glsl */`
out vec3 vPos; out vec3 vNrm;
void main() { vPos = position; vNrm = normal; gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0); }`;
const DAB3_FRAG = /* glsl */`
precision highp float; precision highp int;
uniform mat4 uVP; uniform vec3 uCam; uniform vec2 uView; uniform sampler2D tDepth; uniform float uThrough, uBias, uBiasAbs, uFace0;
uniform vec4 uDab[16]; uniform vec4 uDab2[16]; uniform int uCount, uShape; uniform float uMirrorOn; uniform vec3 uMirror, uCenter;
in vec3 vPos; in vec3 vNrm; layout(location = 0) out vec4 o;
${SHAPE_GLSL}
float dabsAt(vec3 p, vec3 n) {
  vec4 c = uVP * vec4(p, 1.0); if (c.w <= 1e-6) return 0.0; vec3 ndc = c.xyz / c.w;
  if (abs(ndc.x) > 1.05 || abs(ndc.y) > 1.05) return 0.0;
  vec2 suv = ndc.xy * 0.5 + 0.5; float dist = length(p - uCam);
  if (uThrough < 0.5) { float seen = texture(tDepth, suv).r; if (seen > 0.0 && dist > seen * (1.0 + uBias) + uBiasAbs) return 0.0; }
  float f = dot(normalize(n), (uCam - p) / max(dist, 1e-9)); if (uThrough > 0.5) f = abs(f);
  float face = smoothstep(uFace0, uFace0 + 0.18, f); if (face <= 0.0) return 0.0;
  vec2 sp = suv * uView; float best = 0.0;
  for (int i = 0; i < 16; i++) {
    if (i >= uCount) break; vec4 D = uDab[i], E = uDab2[i]; vec2 d = (sp - D.xy) / D.z; if (dot(d, d) >= 2.0) continue;
    float cs = cos(E.x), sn = sin(E.x); d = vec2(cs * d.x + sn * d.y, -sn * d.x + cs * d.y);
    best = max(best, brushShape(d, E.y, uShape, E.z) * D.w);
  }
  return best * face;
}
void main() {
  float v = dabsAt(vPos, vNrm);
  if (uMirrorOn > 0.5) { vec3 mp = uCenter + (vPos - uCenter) * uMirror; v = max(v, dabsAt(mp, vNrm * uMirror)); }
  o = vec4(v, 0.0, 0.0, 1.0);
}`;
const DAB2_FRAG = /* glsl */`
precision highp float; precision highp int;
uniform vec4 uDab[16]; uniform vec4 uDab2[16]; uniform int uCount, uShape; uniform float uSize;
in vec2 vUv; layout(location = 0) out vec4 o;
${SHAPE_GLSL}
void main() {
  vec2 px = vUv * uSize; float best = 0.0;
  for (int i = 0; i < 16; i++) {
    if (i >= uCount) break; vec4 D = uDab[i], E = uDab2[i]; vec2 d = (px - D.xy) / D.z; if (dot(d, d) >= 2.0) continue;
    float cs = cos(E.x), sn = sin(E.x); d = vec2(cs * d.x + sn * d.y, -sn * d.x + cs * d.y);
    best = max(best, brushShape(d, E.y, uShape, E.z) * D.w);
  }
  o = vec4(best, 0.0, 0.0, 1.0);
}`;
const PIECE_FRAG = /* glsl */`
precision highp float; uniform sampler2D tM0, tM2; uniform float uId, uWhich, uStrength; in vec2 vUv; layout(location = 0) out vec4 o;
void main() {
  vec4 a = texture(tM0, vUv), c = texture(tM2, vUv); float v = 0.0;
  if (a.w > 0.5) v = uWhich > 1.5 ? 1.0 : abs((uWhich > 0.5 ? c.w : c.z) - uId) < 0.5 ? 1.0 : 0.0;
  o = vec4(v * uStrength, 0.0, 0.0, 1.0);
}`;
const DEPTH_VERT = /* glsl */`
varying vec3 vW; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
const DEPTH_FRAG = /* glsl */`
varying vec3 vW; void main() { gl_FragColor = vec4(length(vW - cameraPosition), 0.0, 0.0, 1.0); }`;
const REDUCE_FRAG = /* glsl */`
precision highp float; precision highp int; uniform sampler2D tS; uniform int uK; uniform float uFinal; layout(location = 0) out vec4 o;
void main() {
  ivec2 base = ivec2(gl_FragCoord.xy) * uK; float m = 0.0;
  for (int y = 0; y < 16; y++) { if (y >= uK) break; for (int x = 0; x < 16; x++) { if (x >= uK) break; m = max(m, texelFetch(tS, base + ivec2(x, y), 0).r); } }
  o = uFinal > 0.5 ? vec4(step(0.002, m), 0.0, 0.0, 1.0) : vec4(m, 0.0, 0.0, 1.0);
}`;

const mk = (frag, uniforms, vert = QUAD_VERT, extra = {}) => new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: vert, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false, toneMapped: false, ...extra });
const dabUniforms = () => ({ uDab: { value: Array.from({ length: 16 }, () => new THREE.Vector4()) }, uDab2: { value: Array.from({ length: 16 }, () => new THREE.Vector4()) }, uCount: { value: 0 }, uShape: { value: 0 } });
const MAX_BLEND = { blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor };
const ADD_BLEND = { blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor };
export const TILES = 32; // undo keeps what a stroke covered in a 32 × 32 grid of tiles

export class Painter {
  constructor(renderer) {
    this.r = renderer; this.scene = new THREE.Scene(); this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); this.quad.frustumCulled = false;
    const d3 = { uVP: { value: new THREE.Matrix4() }, uCam: { value: new THREE.Vector3() }, uView: { value: new THREE.Vector2(1, 1) }, tDepth: { value: null }, uThrough: { value: 0 }, uBias: { value: 0.004 }, uBiasAbs: { value: 0.001 }, uFace0: { value: 0.05 }, uMirrorOn: { value: 0 }, uMirror: { value: new THREE.Vector3(-1, 1, 1) }, uCenter: { value: new THREE.Vector3() }, ...dabUniforms() };
    this.m3 = { max: mk(DAB3_FRAG, d3, DAB3_VERT, { side: THREE.DoubleSide, ...MAX_BLEND }), add: null };
    this.m3.add = this.m3.max.clone(); Object.assign(this.m3.add, ADD_BLEND); this.m3.add.uniforms = d3;
    const d2 = { uSize: { value: 1 }, ...dabUniforms() };
    this.m2 = { max: mk(DAB2_FRAG, d2, QUAD_VERT, MAX_BLEND) }; this.m2.add = this.m2.max.clone(); Object.assign(this.m2.add, ADD_BLEND); this.m2.add.uniforms = d2;
    this.mPiece = mk(PIECE_FRAG, { tM0: { value: null }, tM2: { value: null }, uId: { value: 0 }, uWhich: { value: 0 }, uStrength: { value: 1 } }, QUAD_VERT, MAX_BLEND);
    this.mDepth = new THREE.ShaderMaterial({ vertexShader: DEPTH_VERT, fragmentShader: DEPTH_FRAG, side: THREE.DoubleSide });
    this.mReduce = mk(REDUCE_FRAG, { tS: { value: null }, uK: { value: 1 }, uFinal: { value: 0 } }, QUAD_VERT, { blending: THREE.NoBlending });
    this.strokeRT = null; this.depthRT = null; this.geo = null; this.stroke = null;
  }
  draw(obj, material, target) {
    const r = this.r, prev = r.getRenderTarget(), auto = r.autoClear; r.autoClear = false;
    obj.material = material; this.scene.add(obj); r.setRenderTarget(target); r.render(this.scene, this.cam); this.scene.remove(obj);
    r.setRenderTarget(prev); r.autoClear = auto;
  }
  clear(target) {
    const r = this.r, prev = r.getRenderTarget(), cc = r.getClearColor(new THREE.Color()), ca = r.getClearAlpha();
    r.setRenderTarget(target); r.setClearColor(0x000000, 0); r.clear(true, false, false); r.setClearColor(cc, ca); r.setRenderTarget(prev);
  }
  /** The picture a stroke builds up in (one per texture size). */
  strokeTarget(size) {
    if (!this.strokeRT || this.strokeRT.width !== size) { this.strokeRT?.dispose(); this.strokeRT = makeRT(size, { types: [THREE.HalfFloatType], format: THREE.RedFormat }); this.clear(this.strokeRT); }
    return this.strokeRT;
  }
  /** How far the model is from the camera at each pixel of the 3D view, so strokes skip what is hidden. */
  updateDepth(mesh, camera, rect) {
    const w = Math.max(64, Math.round(rect.w * 0.5)), h = Math.max(64, Math.round(rect.h * 0.5));
    if (!this.depthRT || this.depthRT.width !== w || this.depthRT.height !== h) {
      this.depthRT?.dispose();
      this.depthRT = new THREE.WebGLRenderTarget(w, h, { type: THREE.FloatType, format: THREE.RGBAFormat, depthBuffer: true, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false });
    }
    const r = this.r; const prev = r.getRenderTarget(); const cc = r.getClearColor(new THREE.Color()), ca = r.getClearAlpha(); const keep = mesh.material; const tm = r.toneMapping;
    const s = new THREE.Scene(); mesh.material = this.mDepth; s.add(mesh); r.toneMapping = THREE.NoToneMapping;
    r.setRenderTarget(this.depthRT); r.setClearColor(0x000000, 0); r.clear(true, true, false); r.render(s, camera);
    r.setRenderTarget(prev); r.setClearColor(cc, ca); s.remove(mesh); mesh.material = keep; r.toneMapping = tm;
    this.depthCam = { vp: new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), pos: camera.position.clone(), rect: { ...rect } };
  }
  /** The set's triangles, laid out flat, for projected dabs. */
  setGeometry(model, si) {
    const s = model.sets[si]; const g = new THREE.BufferGeometry(); for (const k of ['position', 'normal', 'uv']) g.setAttribute(k, model.geometry.attributes[k]);
    g.setDrawRange(s.start * 3, s.count * 3); this.geo = g; this.geoMesh = new THREE.Mesh(g); this.geoMesh.frustumCulled = false;
  }
  /**
   * Starts a stroke. o: { size (texture size), space: '3d' | '2d', brush, mirror: {axis: 'x'|'y'|'z', center} | null,
   * diag (model size, for the hidden-surface test) }.
   */
  begin(o) {
    const rt = this.strokeTarget(o.size); this.clear(rt);
    this.stroke = { ...o, rt, tex: rt.texture, pending: [], last: null, smooth: null, carry: 0, count: 0, seed: (Math.random() * 1000) | 0, dir: 0 };
    return this.stroke;
  }
  /** Adds a point of the stroke: 3D: pixels from the 3D view's top left; 2D: texels of the texture (from its bottom left). */
  point(x, y, pressure = 1) {
    const s = this.stroke; if (!s) return; const b = s.brush; const p = pressure > 0 ? pressure : 1;
    if (s.smooth && b.smooth > 0) { const k = 1 - Math.min(0.9, b.smooth); x = s.smooth.x + (x - s.smooth.x) * k; y = s.smooth.y + (y - s.smooth.y) * k; } // steadier lines
    s.smooth = { x, y };
    const radiusOf = (pr) => Math.max(0.5, this.radius(s) * (b.pressureSize ? 0.15 + 0.85 * pr : 1));
    if (!s.last) { this.dab(x, y, p, radiusOf(p)); s.last = { x, y, p }; s.rest = 0; return; }
    const dx = x - s.last.x, dy = y - s.last.y; const dist = Math.hypot(dx, dy); if (dist < 1e-6) return;
    if (b.follow) s.dir = Math.atan2(dy, dx);
    let t = 0, travelled = s.rest;
    for (let guard = 0; guard < 4000; guard++) {
      const pr = s.last.p + (p - s.last.p) * Math.min(1, t / dist);
      const need = Math.max(0.5, radiusOf(pr) * 2 * Math.max(0.02, b.spacing)) - travelled;
      if (t + need > dist) { s.rest = travelled + dist - t; break; }
      t += need; travelled = 0; const f = t / dist; const pf = s.last.p + (p - s.last.p) * f;
      this.dab(s.last.x + dx * f, s.last.y + dy * f, pf, radiusOf(pf));
    }
    s.last = { x, y, p };
  }
  /** The brush radius in the stroke's units (3D: screen pixels; 2D: texels). */
  radius(s) { return s.space === '2d' ? s.brush.size * s.size / Math.max(1, s.zoom || 1) : s.brush.size; }
  dab(x, y, pressure, radius) {
    const s = this.stroke; const b = s.brush; s.count++;
    const rnd = (k) => { const v = Math.sin(s.seed + s.count * 12.9898 + k * 78.233) * 43758.5453; return v - Math.floor(v); };
    const r = radius * (1 + (rnd(1) - 0.5) * 2 * (b.sizeJitter || 0));
    const sc = (b.scatter || 0) * radius * 2; const ox = (rnd(2) - 0.5) * sc, oy = (rnd(3) - 0.5) * sc;
    const ang = (b.angle || 0) * Math.PI / 180 + (b.follow ? s.dir : 0) + (rnd(4) - 0.5) * 2 * Math.PI * (b.jitter || 0);
    const strength = (b.flow ?? 1) * (b.pressureFlow ? pressure : 1);
    const R = this.depthCam?.rect || { w: 1, h: 1 };
    const px = x + ox, py = s.space === '2d' ? y + oy : (R.h - y) + oy; // 3D: GL pixels count up from the bottom
    s.pending.push([px, py, r, strength, ang, b.hardness ?? 0.6, rnd(5) * 100]);
  }
  /** Draws the dabs gathered since the last call into the stroke picture. Returns how many were drawn. */
  flush() {
    const s = this.stroke; if (!s || !s.pending.length) return 0; const b = s.brush; const n = s.pending.length;
    const shape = BRUSH_SHAPES.find((x) => x.id === b.shape)?.mode ?? 0;
    while (s.pending.length) {
      const batch = s.pending.splice(0, 16);
      if (s.space === '2d') {
        const m = b.buildUp ? this.m2.add : this.m2.max; const U = m.uniforms; U.uSize.value = s.size; U.uShape.value = shape; U.uCount.value = batch.length;
        batch.forEach((d, i) => { U.uDab.value[i].set(d[0], d[1], d[2], d[3]); U.uDab2.value[i].set(d[4], d[5], d[6], 0); });
        this.draw(this.quad, m, s.rt);
      } else {
        if (!this.geoMesh || !this.depthCam) return 0;
        const m = b.buildUp ? this.m3.add : this.m3.max; const U = m.uniforms; const D = this.depthCam;
        U.uVP.value.copy(D.vp); U.uCam.value.copy(D.pos); U.uView.value.set(D.rect.w, D.rect.h); U.tDepth.value = this.depthRT.texture;
        U.uThrough.value = b.through ? 1 : 0; U.uBias.value = 0.006; U.uBiasAbs.value = (s.diag || 1) * 0.0025; U.uFace0.value = b.through ? -0.01 : Math.max(-0.2, Math.min(0.8, b.angleLimit ?? 0.1));
        const mir = s.mirror; U.uMirrorOn.value = mir ? 1 : 0;
        if (mir) { U.uMirror.value.set(mir.axis === 'x' ? -1 : 1, mir.axis === 'y' ? -1 : 1, mir.axis === 'z' ? -1 : 1); U.uCenter.value.copy(mir.center); }
        U.uShape.value = shape; U.uCount.value = batch.length;
        batch.forEach((d, i) => { U.uDab.value[i].set(d[0], d[1], d[2], d[3]); U.uDab2.value[i].set(d[4], d[5], d[6], 0); });
        this.draw(this.geoMesh, m, s.rt);
      }
    }
    s.drawn = (s.drawn || 0) + n; return n;
  }
  /** Fills a whole piece (or part, or the set) in one go. which: 0 piece, 1 part, 2 everything. */
  fillPiece(meshMaps, id, which = 0, strength = 1) {
    const s = this.stroke; if (!s) return; const U = this.mPiece.uniforms;
    U.tM0.value = meshMaps.m0; U.tM2.value = meshMaps.m2; U.uId.value = id; U.uWhich.value = which; U.uStrength.value = strength;
    this.draw(this.quad, this.mPiece, s.rt); s.drawn = (s.drawn || 0) + 1;
  }
  /** Which tiles of the texture the stroke touched: [{x, y, w, h}] in texels, and their bounding box. */
  touched() {
    const s = this.stroke; if (!s) return { tiles: [], box: null }; const size = s.size;
    let src = s.rt, cur = size; const temps = [];
    while (cur > TILES) {
      const k = Math.min(16, cur / TILES); const next = cur / k; const last = next === TILES;
      const rt = makeRT(next, { types: [last ? THREE.UnsignedByteType : THREE.HalfFloatType], nearest: true }); temps.push(rt);
      const U = this.mReduce.uniforms; U.tS.value = src.texture; U.uK.value = k; U.uFinal.value = last ? 1 : 0; this.draw(this.quad, this.mReduce, rt);
      src = rt; cur = next;
    }
    let flags;
    if (src === s.rt) { flags = new Uint8Array(TILES * TILES * 4).fill(255); } // tiny textures: count everything
    else { flags = new Uint8Array(TILES * TILES * 4); this.r.readRenderTargetPixels(src, 0, 0, TILES, TILES, flags); }
    temps.forEach((t) => t.dispose());
    const t = size / TILES; const tiles = []; let x0 = TILES, y0 = TILES, x1 = -1, y1 = -1;
    for (let y = 0; y < TILES; y++) for (let x = 0; x < TILES; x++) if (flags[(y * TILES + x) * 4] > 127) { tiles.push({ x: x * t, y: y * t, w: t, h: t }); x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    const box = tiles.length ? { x: x0 * t, y: y0 * t, w: (x1 - x0 + 1) * t, h: (y1 - y0 + 1) * t } : null;
    return { tiles, box };
  }
  end() { const s = this.stroke; this.stroke = null; if (s) this.clear(s.rt); return s; }
  dispose() { this.strokeRT?.dispose(); this.depthRT?.dispose(); for (const m of [this.m3.max, this.m3.add, this.m2.max, this.m2.add, this.mPiece, this.mDepth, this.mReduce]) m.dispose(); this.quad.geometry.dispose(); }
}
