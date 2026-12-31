// Enterprise Texture: baking the model's maps for each texture set. A quick first pass lays every triangle out in
// texture space and stores where each texel sits on the model (position, normal, which piece and part). Then rays
// through the model, a few per texel at a time so the app stays responsive, find how much light reaches each spot
// (ambient occlusion), how thick the model is there, and whether it sits on an edge or in a crease (curvature).
// Generators read these maps, which is how worn edges and dirt follow the shape of any model.
import * as THREE from 'three';
import { makeRT } from './tex-gpu.js';
import { QUAD_VERT } from './tex-glsl.js';

const HF = THREE.HalfFloatType, F32 = THREE.FloatType;
export const bvhLib = () => import('../../../vendor/three/bvh.js');
/** How many samples each quality takes (each sample is one ray for shadows, one for thickness and one point for edges). */
export const BAKE_QUALITY = { draft: 24, normal: 96, high: 256 };

const RASTER_VERT = /* glsl */`
in float island; in float part;
out vec3 vPos; out vec3 vNrm; flat out vec2 vIds;
void main() { vPos = position; vNrm = normal; vIds = vec2(island, part); gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0); }`;
const RASTER_FRAG = /* glsl */`
precision highp float;
in vec3 vPos; in vec3 vNrm; flat in vec2 vIds;
layout(location = 0) out vec4 oP; layout(location = 1) out vec4 oN; layout(location = 2) out vec4 oI; layout(location = 3) out vec4 oF;
void main() {
  vec3 n = normalize(vNrm); vec3 c = cross(dFdx(vPos), dFdy(vPos)); vec3 fn = dot(c, c) > 1e-36 ? normalize(c) : n; if (dot(fn, n) < 0.0) fn = -fn;
  if (any(isnan(n))) n = fn;
  oP = vec4(vPos, 1.0); oN = vec4(n, 1.0); oI = vec4(vIds, 0.0, 1.0); oF = vec4(fn, 1.0);
}`;
const JFA_INIT = /* glsl */`
precision highp float; uniform sampler2D tP; in vec2 vUv; layout(location = 0) out vec4 o;
void main() { float c = texelFetch(tP, ivec2(gl_FragCoord.xy), 0).w; o = c > 0.5 ? vec4(vUv, 0.0, 1.0) : vec4(-10.0, -10.0, 0.0, 0.0); }`;
const JFA_STEP = /* glsl */`
precision highp float; precision highp int; uniform sampler2D tS; uniform int uStep, uSize; in vec2 vUv; layout(location = 0) out vec4 o;
void main() {
  ivec2 c = ivec2(gl_FragCoord.xy); vec2 best = vec2(-10.0); float bd = 1e30;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    ivec2 q = c + ivec2(x, y) * uStep; if (q.x < 0 || q.y < 0 || q.x >= uSize || q.y >= uSize) continue;
    vec2 s = texelFetch(tS, q, 0).xy; if (s.x < -1.0) continue; vec2 d = s - vUv; float dd = dot(d, d); if (dd < bd) { bd = dd; best = s; }
  }
  o = vec4(best, 0.0, best.x < -1.0 ? 0.0 : 1.0);
}`;
const bakeFrag = (G, spp) => /* glsl */`
precision highp float; precision highp int; precision highp usampler2D; precision highp isampler2D;
#define SPP ${spp}
${G.common_functions}
${G.bvh_struct_definitions}
${G.bvh_ray_functions}
${G.bvh_distance_functions}
uniform BVH bvh; uniform sampler2D tP, tN, tF, tAcc; uniform float uIndex, uRadius, uAoDist, uThickDist, uEps;
in vec2 vUv; layout(location = 0) out vec4 o;
uvec3 pcg(uvec3 v) { v = v * 1664525u + 1013904223u; v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; v ^= v >> 16u; v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; return v; }
vec3 cosHemi(vec2 xi, vec3 n) {
  vec3 t = normalize(abs(n.y) < 0.99 ? cross(n, vec3(0.0, 1.0, 0.0)) : cross(n, vec3(1.0, 0.0, 0.0))); vec3 b = cross(n, t);
  float r = sqrt(xi.x), ph = 6.28318531 * xi.y; return normalize(t * (r * cos(ph)) + b * (r * sin(ph)) + n * sqrt(max(0.0, 1.0 - xi.x)));
}
void main() {
  ivec2 c = ivec2(gl_FragCoord.xy); vec4 acc = texelFetch(tAcc, c, 0); vec4 P = texelFetch(tP, c, 0);
  if (P.w < 0.5) { o = acc; return; }
  vec3 p = P.xyz, n = normalize(texelFetch(tN, c, 0).xyz), fn = normalize(texelFetch(tF, c, 0).xyz);
  vec3 r = vec3(pcg(uvec3(uvec2(c), 7u))) * (1.0 / 4294967295.0);
  vec3 sum = vec3(0.0); uvec4 fi; vec3 fnr, bc, cp; float side, dist;
  for (int k = 0; k < SPP; k++) {
    float i = uIndex + float(k);
    vec2 xa = fract(vec2(0.7548776662, 0.5698402910) * i + r.xy);
    vec3 d = cosHemi(xa, n); if (dot(d, fn) < 0.0) d = reflect(d, fn);
    bool hit = bvhIntersectFirstHit(bvh, p + fn * uEps, d, fi, fnr, bc, side, dist);
    sum.x += (hit && dist < uAoDist) ? dist / uAoDist : 1.0;
    vec2 xb = fract(xa + r.zx + 0.37);
    vec3 d2 = cosHemi(xb, -n); if (dot(d2, fn) > 0.0) d2 = reflect(d2, fn);
    hit = bvhIntersectFirstHit(bvh, p - fn * uEps, d2, fi, fnr, bc, side, dist);
    sum.y += hit ? min(dist, uThickDist) / uThickDist : 1.0;
    // edges and creases: mirrored pairs of points around the spot, inside or outside the model (a flat surface
    // always gets one of each, so it reads exactly flat; one shared pattern keeps the result smooth, without speckle)
    vec3 xc = fract(vec3(0.8191725134, 0.6710436067, 0.5497004779) * (i + 0.5));
    float ct = xc.x * 2.0 - 1.0, ph = 6.28318531 * xc.y, st = sqrt(max(0.0, 1.0 - ct * ct));
    vec3 tt = normalize(abs(n.y) < 0.99 ? cross(n, vec3(0.0, 1.0, 0.0)) : cross(n, vec3(1.0, 0.0, 0.0))); vec3 bb = cross(n, tt);
    vec3 v = (tt * (st * cos(ph)) + bb * (st * sin(ph)) + n * ct) * (uRadius * pow(max(xc.z, 1e-4), 1.0 / 3.0));
    float dd = bvhClosestPointToPoint(bvh, p + v, fi, fnr, bc, side, cp); sum.z += side < 0.0 ? 0.5 : 0.0;
    dd = bvhClosestPointToPoint(bvh, p - v, fi, fnr, bc, side, cp); sum.z += side < 0.0 ? 0.5 : 0.0;
  }
  o = acc + vec4(sum, float(SPP));
}`;
const PUBLISH_FRAG = /* glsl */`
precision highp float; precision highp int;
uniform sampler2D tN, tI, tAcc; uniform float uHasAcc; uniform int uSize;
in vec2 vUv; layout(location = 0) out vec4 o1; layout(location = 1) out vec4 o2;
void main() {
  ivec2 c = ivec2(gl_FragCoord.xy); vec4 n = texelFetch(tN, c, 0); vec4 I = texelFetch(tI, c, 0);
  float ao = 1.0, thick = 1.0, curv = 0.0;
  if (uHasAcc > 0.5) {
    vec3 s = vec3(0.0); float wsum = 0.0;
    for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) {
      ivec2 q = clamp(c + ivec2(x, y), ivec2(0), ivec2(uSize - 1));
      vec4 a = texelFetch(tAcc, q, 0); if (a.w < 0.5) continue;
      if (abs(texelFetch(tI, q, 0).x - I.x) > 0.5) continue;
      float w = max(dot(texelFetch(tN, q, 0).xyz, n.xyz), 0.0); w *= w; w *= w; w *= exp(-float(x * x + y * y) / 3.0);
      s += (a.xyz / a.w) * w; wsum += w;
    }
    if (wsum > 0.0) { s /= wsum; ao = s.x; thick = s.y; curv = clamp((0.5 - s.z) * 4.0, -1.0, 1.0); }
  }
  o1 = vec4(n.xyz, ao); o2 = vec4(curv, thick, I.x, I.y);
}`;

/**
 * Bakes the maps of each texture set. One per renderer (it shares the renderer's textures with the compositor).
 */
export class Baker {
  constructor(renderer) {
    this.r = renderer; this.scene = new THREE.Scene(); this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); this.quad.frustumCulled = false;
    const mk = (frag, uniforms, vert = QUAD_VERT, extra = {}) => new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: vert, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false, ...extra });
    this.mRaster = mk(RASTER_FRAG, {}, RASTER_VERT, { side: THREE.DoubleSide });
    this.mInit = mk(JFA_INIT, { tP: { value: null } });
    this.mStep = mk(JFA_STEP, { tS: { value: null }, uStep: { value: 1 }, uSize: { value: 1 } });
    this.mPublish = mk(PUBLISH_FRAG, { tN: { value: null }, tI: { value: null }, tAcc: { value: null }, uHasAcc: { value: 0 }, uSize: { value: 1 } });
    this.mBake = null; this.model = null;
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
  /** Gets ray tests ready for a model (all of its triangles block light, whichever set they belong to). */
  async setModel(model) {
    const { MeshBVH, MeshBVHUniformStruct, BVHShaderGLSL } = await bvhLib();
    this.disposeModel();
    const g = new THREE.BufferGeometry(); g.setAttribute('position', model.geometry.attributes.position.clone());
    this.bvh = new MeshBVH(g, { maxLeafTris: 6 }); this.struct = new MeshBVHUniformStruct(); this.struct.updateFrom(this.bvh);
    this.glsl = BVHShaderGLSL; this.model = model; this.bvhGeo = g;
    return this.bvh;
  }
  /** The first maps of a set (where each texel is on the model, and the nearest texel for padding). Quick. */
  rasterSet(model, si, size, st = {}) {
    this.disposeSet(st);
    const s = model.sets[si];
    const geo = new THREE.BufferGeometry(); for (const k of ['position', 'normal', 'uv', 'island', 'part']) geo.setAttribute(k, model.geometry.attributes[k]);
    geo.setDrawRange(s.start * 3, s.count * 3);
    const raster = makeRT(size, { types: [F32, HF, HF, HF], nearest: true }); this.clear(raster);
    const mesh = new THREE.Mesh(geo, this.mRaster); mesh.frustumCulled = false; this.draw(mesh, this.mRaster, raster);
    // nearest covered texel for every texel (jump flooding)
    const a = makeRT(size, { types: [F32], nearest: true }), b = makeRT(size, { types: [F32], nearest: true });
    this.mInit.uniforms.tP.value = raster.textures[0]; this.draw(this.quad, this.mInit, a);
    let src = a, dst = b; const steps = []; for (let k = size >> 1; k >= 1; k >>= 1) steps.push(k); steps.push(1);
    for (const k of steps) { this.mStep.uniforms.tS.value = src.texture; this.mStep.uniforms.uStep.value = k; this.mStep.uniforms.uSize.value = size; this.draw(this.quad, this.mStep, dst); [src, dst] = [dst, src]; }
    dst.dispose();
    const pub = makeRT(size, { types: [HF, HF], nearest: true });
    Object.assign(st, { size, si, geo, raster, near: src, pub, acc: null, samples: 0 });
    st.mesh = { m0: raster.textures[0], m1: pub.textures[0], m2: pub.textures[1], near: src.texture };
    this.publish(st);
    return st;
  }
  publish(st) {
    const U = this.mPublish.uniforms; U.tN.value = st.raster.textures[1]; U.tI.value = st.raster.textures[2];
    U.tAcc.value = st.acc ? st.acc[0].texture : null; U.uHasAcc.value = st.acc ? 1 : 0; U.uSize.value = st.size;
    this.draw(this.quad, this.mPublish, st.pub);
  }
  /** Starts a bake of shadows, thickness and edges for a set; then call step() until it says done. */
  begin(st, scales, quality = 'normal') {
    if (!this.struct) throw new Error('No model to bake');
    const spp = 2; const key = this.glsl ? spp : 0;
    if (!this.mBake || this.mBakeKey !== key) {
      this.mBake?.dispose(); this.mBakeKey = key;
      this.mBake = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: QUAD_VERT, fragmentShader: bakeFrag(this.glsl, spp), depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false,
        uniforms: { bvh: { value: this.struct }, tP: { value: null }, tN: { value: null }, tF: { value: null }, tAcc: { value: null }, uIndex: { value: 0 }, uRadius: { value: 0.01 }, uAoDist: { value: 0.1 }, uThickDist: { value: 0.1 }, uEps: { value: 1e-5 } } });
    }
    this.mBake.uniforms.bvh.value = this.struct;
    if (!st.acc) st.acc = [makeRT(st.size, { types: [F32], nearest: true }), makeRT(st.size, { types: [F32], nearest: true })];
    this.clear(st.acc[0]); this.clear(st.acc[1]);
    Object.assign(st, { samples: 0, target: BAKE_QUALITY[quality] || BAKE_QUALITY.normal, spp, scales });
    return st;
  }
  /** One round of samples. Returns how far the bake is (0 to 1). */
  step(st, { publish = true } = {}) {
    if (!st.acc || st.samples >= st.target) return 1;
    const U = this.mBake.uniforms; const s = st.scales;
    U.tP.value = st.raster.textures[0]; U.tN.value = st.raster.textures[1]; U.tF.value = st.raster.textures[3]; U.tAcc.value = st.acc[0].texture;
    U.uIndex.value = st.samples; U.uRadius.value = s.radius; U.uAoDist.value = s.aoDist; U.uThickDist.value = s.thickDist; U.uEps.value = s.eps;
    this.draw(this.quad, this.mBake, st.acc[1]); st.acc.reverse(); st.samples += st.spp;
    if (publish || st.samples >= st.target) this.publish(st);
    return Math.min(1, st.samples / st.target);
  }
  /** Runs a whole bake, a round per frame. onProgress(0..1); signal can stop it. */
  async bake(st, scales, quality, { onProgress, signal, perFrame = 2, publishEvery = 4 } = {}) {
    this.begin(st, scales, quality); let n = 0;
    while (st.samples < st.target) {
      if (signal?.aborted) return false;
      for (let i = 0; i < perFrame && st.samples < st.target; i++) { n++; this.step(st, { publish: n % publishEvery === 0 }); }
      onProgress?.(st.samples / st.target);
      await new Promise((res) => requestAnimationFrame(() => res()));
    }
    this.publish(st); return true;
  }
  disposeSet(st) { if (!st) return; st.raster?.dispose(); st.near?.dispose(); st.pub?.dispose(); st.acc?.forEach((t) => t.dispose()); st.geo = null; st.raster = st.near = st.pub = st.acc = null; st.mesh = null; }
  disposeModel() { this.struct?.dispose?.(); this.bvhGeo?.dispose(); this.struct = null; this.bvh = null; this.model = null; }
  dispose() { this.disposeModel(); for (const m of [this.mRaster, this.mInit, this.mStep, this.mPublish, this.mBake]) m?.dispose(); this.quad.geometry.dispose(); }
}
