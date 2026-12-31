// Enterprise Texture: the graphics-card side. Every layer becomes one shader pass that reads what is under it
// and the model's baked maps, and writes color, roughness, metal, height, glow and opacity at once (three
// render targets). A finishing pass fills the gaps between texture pieces (so no seams show) and makes the maps
// a 3D model uses: color, packed occlusion/roughness/metal, a normal map from the height, and glow.
import * as THREE from 'three';
import { GLSL_COMMON, QUAD_VERT } from './tex-glsl.js';
import { MATERIAL_LIB, materialById, generatorById, filterById } from './tex-materials.js';

const HF = THREE.HalfFloatType, U8 = THREE.UnsignedByteType, F32 = THREE.FloatType;
export const hexToVec = (h, out = new THREE.Vector3()) => { const n = parseInt(String(h || '#808080').slice(1), 16) || 0; return out.set(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255); };

/** A square render target. types: one texture type per attachment (count = types.length). */
export function makeRT(size, { types = [HF], nearest = false, srgb = [], mips = false, aniso = 1, format = THREE.RGBAFormat, height = size } = {}) {
  const filter = nearest ? THREE.NearestFilter : THREE.LinearFilter, minF = mips ? THREE.LinearMipmapLinearFilter : filter;
  const rt = new THREE.WebGLRenderTarget(size, height, { count: types.length, type: types[0], format, depthBuffer: false, stencilBuffer: false, generateMipmaps: mips, minFilter: minF, magFilter: filter, wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping });
  rt.textures.forEach((t, i) => { t.type = types[i]; t.format = format; t.colorSpace = srgb[i] ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.generateMipmaps = mips; t.minFilter = minF; t.magFilter = filter; t.anisotropy = mips ? aniso : 1; });
  return rt;
}
/** Accumulators: color + opacity, roughness/metal/height, glow. Height always gets 16-bit floats; color too up to 2048. */
export const accTypes = (size) => (size >= 4096 ? [U8, HF, U8] : [HF, HF, HF]);

const sub = (code, prefix, suffix) => code.replace(/\$([A-Za-z_]\w*)?/g, (_, id) => (id ? prefix + id : suffix));
function declParams(def, prefix) {
  return (def?.params || []).map((p) => (p.type === 'color' ? `uniform vec3 ${prefix}${p.id};` : p.type === 'ids' ? `uniform float ${prefix}${p.id}[32];\nuniform float ${prefix}${p.id}N;` : `uniform float ${prefix}${p.id};`)).join('\n');
}
function makeParamUniforms(def, prefix, U) {
  for (const p of def?.params || []) {
    if (p.type === 'color') U[prefix + p.id] = { value: new THREE.Vector3() };
    else if (p.type === 'ids') { U[prefix + p.id] = { value: new Float32Array(32) }; U[prefix + p.id + 'N'] = { value: 0 }; }
    else U[prefix + p.id] = { value: 0 };
  }
}
export function setParamUniforms(def, prefix, U, values = {}) {
  for (const p of def?.params || []) {
    const v = values[p.id] ?? p.def; const u = U[prefix + p.id]; if (!u) continue;
    if (p.type === 'color') hexToVec(v, u.value);
    else if (p.type === 'choice') u.value = Math.max(0, p.options.indexOf(v));
    else if (p.type === 'ids') { const ids = Array.isArray(v) ? v.slice(0, 32) : []; u.value.fill(-1); ids.forEach((x, i) => (u.value[i] = +x)); U[prefix + p.id + 'N'].value = ids.length; }
    else { const x = +v; u.value = Number.isFinite(x) ? x : +p.def || 0; }
  }
}

/** The start of every layer pass: what is under it, the model's maps, and the three outputs. */
const PASS_HEAD = /* glsl */`
precision highp float; precision highp int;
uniform sampler2D tA0, tA1, tA2, tM0, tM1, tM2;
uniform vec3 uBoxMin, uBoxSize; uniform vec2 uTexel; uniform float uOpacity; uniform float uUnit;
in vec2 vUv;
layout(location = 0) out vec4 o0; layout(location = 1) out vec4 o1; layout(location = 2) out vec4 o2;
${GLSL_COMMON}
Surf readBelow(vec2 uv) { vec4 a = texture(tA0, uv), b = texture(tA1, uv), c = texture(tA2, uv); Surf s; s.color = a.rgb; s.alpha = a.a; s.rough = b.r; s.metal = b.g; s.height = b.b; s.emit = c.rgb; return s; }
MeshS readMesh(vec2 uv) {
  vec4 a = texture(tM0, uv), b = texture(tM1, uv), c = texture(tM2, uv); MeshS m;
  m.pos = a.xyz * uUnit; m.cov = a.w; m.pos01 = (a.xyz - uBoxMin) / max(uBoxSize, vec3(1e-6)); m.nrm = b.xyz; m.ao = b.w;
  m.curv = c.x; m.thick = c.y; m.island = c.z; m.part = c.w; return m;
}
void writeSurf(Surf s) { o0 = vec4(clamp(s.color, 0.0, 1.0), clamp(s.alpha, 0.0, 1.0)); o1 = vec4(clamp(s.rough, 0.0, 1.0), clamp(s.metal, 0.0, 1.0), clamp(s.height, -1.0, 1.0), 1.0); o2 = vec4(clamp(s.emit, 0.0, 1.0), 1.0); }
`;

function blendExpr(mode, b, l) {
  switch (mode) {
    case 'multiply': return `(${b} * ${l})`;
    case 'screen': return `(1.0 - (1.0 - ${b}) * (1.0 - ${l}))`;
    case 'overlay': return `mix(2.0 * ${b} * ${l}, 1.0 - 2.0 * (1.0 - ${b}) * (1.0 - ${l}), step(0.5, ${b}))`;
    case 'softlight': return `((1.0 - 2.0 * ${l}) * ${b} * ${b} + 2.0 * ${l} * ${b})`;
    case 'add': return `(${b} + ${l})`;
    case 'subtract': return `(${b} - ${l})`;
    case 'darken': return `min(${b}, ${l})`;
    case 'lighten': return `max(${b}, ${l})`;
    case 'difference': return `abs(${b} - ${l})`;
    default: return l;
  }
}
const CH = [ // channel, Surf field, coverage variable
  ['color', 'color', 'cC'], ['rough', 'rough', 'cR'], ['metal', 'metal', 'cM'], ['height', 'height', 'cH'], ['emit', 'emit', 'cE'], ['alpha', 'alpha', 'cA'],
];
function blendCode(L, out = 'o', b = 'b', l = 'l', a = 'a') {
  return CH.filter(([id]) => L.chans?.[id]).map(([id, f, cov]) => `${out}.${f} = mix(${b}.${f}, ${blendExpr(L.blendBy?.[id] || L.blend, `${b}.${f}`, `${l}.${f}`)}, ${a} * ${cov});`).join('\n  ');
}

/* ---------------- masks ---------------- */
function maskParts(mask, U) {
  if (!mask || !mask.on) return { decl: '', fn: '', key: 'none' };
  const gens = mask.gens.filter((g) => g.on && generatorById(g.kind));
  let decl = 'uniform float uMaskBase, uMaskInvert;\nuniform sampler2D tMaskPaint; uniform float uMaskHas;\nuniform sampler2D tMStroke; uniform float uMStrokeOn, uMStrokeErase, uMStrokeOpacity, uMStrokeValue;\n';
  let fns = ''; let body = 'float m = uMaskBase;\n';
  gens.forEach((g, i) => {
    const def = generatorById(g.kind); const pre = `g${i}_`;
    decl += declParams(def, pre) + `\nuniform float ${pre}op;\n`; makeParamUniforms(def, pre, U); U[pre + 'op'] = { value: 1 };
    fns += `float gen${i}(MeshS ms) {${sub(def.glsl, pre, `_g${i}`)}\n}\n`;
    const v = `gen${i}(ms)`, op = `${pre}op`;
    body += { multiply: `m = mix(m, m * ${v}, ${op});`, add: `m = m + ${v} * ${op};`, subtract: `m = m - ${v} * ${op};`, max: `m = mix(m, max(m, ${v}), ${op});`, min: `m = mix(m, min(m, ${v}), ${op});`, replace: `m = mix(m, ${v}, ${op});` }[g.mode] + '\n';
  });
  body += `m = clamp(m, 0.0, 1.0);
  vec4 mp = uMaskHas > 0.5 ? texture(tMaskPaint, vUv) : vec4(0.0);
  if (uMStrokeOn > 0.5) { float s = min(texture(tMStroke, vUv).r, 1.0) * uMStrokeOpacity; if (uMStrokeErase > 0.5) mp *= 1.0 - s; else { mp.r = mp.r * (1.0 - s) + uMStrokeValue * s; mp.g = mp.g + s * (1.0 - mp.g); } }
  m = m * (1.0 - mp.g) + mp.r;
  m = clamp(m, 0.0, 1.0); if (uMaskInvert > 0.5) m = 1.0 - m; return m;`;
  Object.assign(U, { uMaskBase: { value: 1 }, uMaskInvert: { value: 0 }, tMaskPaint: { value: null }, uMaskHas: { value: 0 }, tMStroke: { value: null }, uMStrokeOn: { value: 0 }, uMStrokeErase: { value: 0 }, uMStrokeOpacity: { value: 1 }, uMStrokeValue: { value: 1 } });
  return { decl, fn: fns + `float maskValue(MeshS ms) {\n${body}\n}\n`, key: gens.map((g) => g.kind + ':' + g.mode).join(',') };
}
export function bindMask(U, mask, ctx) {
  if (!mask || !mask.on) return;
  const gens = mask.gens.filter((g) => g.on && generatorById(g.kind));
  gens.forEach((g, i) => { setParamUniforms(generatorById(g.kind), `g${i}_`, U, g.params); U[`g${i}_op`].value = g.opacity ?? 1; });
  U.uMaskBase.value = mask.base; U.uMaskInvert.value = mask.invert ? 1 : 0;
  const mp = ctx.maskPaint?.(); U.tMaskPaint.value = mp || null; U.uMaskHas.value = mp ? 1 : 0;
  const st = ctx.maskStroke?.(); U.uMStrokeOn.value = st ? 1 : 0;
  if (st) { U.tMStroke.value = st.tex; U.uMStrokeErase.value = st.erase ? 1 : 0; U.uMStrokeOpacity.value = st.opacity; U.uMStrokeValue.value = st.value; }
}

/* ---------------- materials (as fills and as brushes) ---------------- */
function materialParts(matId, pre, U, fnName) {
  const def = materialById(matId); if (!def) return null;
  makeParamUniforms(def, pre, U);
  const lib = def.lib ? sub(def.lib, pre, '_' + pre.replace(/_$/, '')) : '';
  return { decl: declParams(def, pre), fn: `${lib}\nSurf ${fnName}(vec3 p, vec3 N, MeshS ms) {${sub(def.glsl, pre, '_' + pre.replace(/_$/, ''))}\n}\n` };
}
/** Where a fill's material is evaluated: the model's space (from three sides) or the texture layout. */
const MAT_SPACE = /* glsl */`
uniform float uMatScale; uniform mat3 uMatRot; uniform vec3 uMatOffset; uniform float uMatUV; uniform float uUVWorld;
void matSpace(MeshS ms, out vec3 p, out vec3 n) {
  if (uMatUV > 0.5) { p = vec3(vUv * uUVWorld, 0.0); n = vec3(0.0, 0.0, 1.0); }
  else { p = ms.pos; n = normalize(ms.nrm); }
  p = uMatRot * p * uMatScale + uMatOffset; n = uMatRot * n;
}
`;
const BMAT_SPACE = MAT_SPACE.replace(/uMat/g, 'uBMat').replace(/uUVWorld/g, 'uBUVWorld').replace(/matSpace/g, 'bmatSpace');
const IMG_FILL = /* glsl */`
uniform sampler2D tImgColor, tImgHeight, tImgRough, tImgMetal; uniform vec4 uImgHas;
vec4 triImg(sampler2D t, vec3 p, vec3 w) { return texture(t, p.zy) * w.x + texture(t, p.xz) * w.y + texture(t, p.xy) * w.z; }
Surf imageFill(vec3 p, vec3 n, Surf base) {
  vec3 w = triWeights(n); Surf s = base;
  if (uImgHas.x > 0.5) s.color = triImg(tImgColor, p, w).rgb;
  if (uImgHas.y > 0.5) s.height = triImg(tImgHeight, p, w).r * 2.0 - 1.0;
  if (uImgHas.z > 0.5) s.rough = triImg(tImgRough, p, w).r;
  if (uImgHas.w > 0.5) s.metal = triImg(tImgMetal, p, w).r;
  return s;
}
`;
const _m3 = new THREE.Matrix3(), _m4 = new THREE.Matrix4(), _e = new THREE.Euler();
export function bindMatSpace(U, fill, ctx) {
  U.uMatScale.value = 1 / ((fill.scale || 1) * (ctx.matScale || 1)); // bigger size, bigger pattern
  _m4.makeRotationFromEuler(_e.set(0, (fill.rotate || 0) * Math.PI / 180, 0)); U.uMatRot.value.setFromMatrix4(_m4);
  const s = fill.seed || 0; U.uMatOffset.value.set((s * 12.9898) % 97.1, (s * 78.233) % 89.3, (s * 37.719) % 83.7);
  U.uMatUV.value = fill.proj === 'uv' ? 1 : 0; U.uUVWorld.value = ctx.uvWorld || 1;
}

/** What makes two layers need different shader programs (cheap: no shader text is built). */
export function programKey(L, brushMat = null) {
  const m = L.mask && L.mask.on ? L.mask.gens.filter((g) => g.on && generatorById(g.kind)).map((g) => g.kind + ':' + g.mode).join(',') : 'none';
  const chans = Object.entries(L.chans || {}).filter(([, v]) => v).map(([k]) => k).join('');
  const blend = L.kind === 'group' ? 'normal|{}' : `${L.blend}|${JSON.stringify(L.blendBy || {})}`;
  let k = `${L.kind}|${m}|${blend}|${chans}`;
  if (L.kind === 'fill') k += `|mat:${L.fill.mat && materialById(L.fill.mat) ? L.fill.mat : '-'}|img:${Object.keys(L.fill.images || {}).filter((c) => ['color', 'height', 'rough', 'metal'].includes(c)).sort().join('')}`;
  if (L.kind === 'paint') k += `|brush:${brushMat && materialById(brushMat) ? brushMat : '-'}`;
  if (L.kind === 'filter') k += '|filter:' + (filterById(L.filter.kind)?.id || '-');
  return k;
}

/**
 * The shader pass for one layer. Programs are shared by layers that only differ in their numbers.
 * brushMat: the material a stroke on this paint layer is painting with, if any.
 */
export function layerProgram(L, brushMat = null) {
  if (L.kind === 'group') L = { ...L, blend: 'normal', blendBy: {} }; // a group's children already sit on what is under it
  const U = { tA0: { value: null }, tA1: { value: null }, tA2: { value: null }, tM0: { value: null }, tM1: { value: null }, tM2: { value: null }, uBoxMin: { value: new THREE.Vector3() }, uBoxSize: { value: new THREE.Vector3(1, 1, 1) }, uTexel: { value: new THREE.Vector2() }, uOpacity: { value: 1 }, uUnit: { value: 1 } };
  const mk = maskParts(L.mask, U);
  let decl = mk.decl, fns = mk.fn, content = '';
  const key = programKey(L, brushMat);
  if (L.kind === 'fill') {
    const f = L.fill; const mp = f.mat ? materialParts(f.mat, 'm_', U, 'matMain') : null;
    const imgKeys = Object.keys(f.images || {}).filter((c) => ['color', 'height', 'rough', 'metal'].includes(c)); const imgs = imgKeys.length > 0;
    Object.assign(U, { uMatScale: { value: 1 }, uMatRot: { value: new THREE.Matrix3() }, uMatOffset: { value: new THREE.Vector3() }, uMatUV: { value: 0 }, uUVWorld: { value: 1 }, fvColor: { value: new THREE.Vector3() }, fvRough: { value: 0.5 }, fvMetal: { value: 0 }, fvHeight: { value: 0 }, fvEmit: { value: new THREE.Vector3() }, fvAlpha: { value: 1 } });
    decl += MAT_SPACE + 'uniform vec3 fvColor, fvEmit; uniform float fvRough, fvMetal, fvHeight, fvAlpha;\n';
    if (imgs) { decl += IMG_FILL; Object.assign(U, { tImgColor: { value: null }, tImgHeight: { value: null }, tImgRough: { value: null }, tImgMetal: { value: null }, uImgHas: { value: new THREE.Vector4() } }); }
    if (mp) { decl += mp.decl + '\n' + MATERIAL_LIB; fns += mp.fn; }
    content = `vec3 p, n; matSpace(ms, p, n);
  ${mp ? 'Surf l = matMain(p, n, ms);' : 'Surf l = surfOf(fvColor, fvRough, fvMetal, fvHeight); l.emit = fvEmit;'}
  l.alpha = fvAlpha;
  ${imgs ? 'l = imageFill(p, n, l);' : ''}`;
  } else if (L.kind === 'paint') {
    Object.assign(U, paintUniforms());
    decl += PAINT_DECL;
    const bm = brushMat ? materialParts(brushMat, 'b_', U, 'brushMat') : null;
    if (bm) { decl += BMAT_SPACE + bm.decl + '\n' + MATERIAL_LIB; fns += bm.fn; Object.assign(U, bmatUniforms()); }
    content = `${PAINT_READ}
  ${paintMerge(!!bm)}
  float cC = pa.a, cR = pb.g, cM = pb.a, cH = pc.g, cE = pd.a, cA = pc.a;
  Surf l; l.color = pa.rgb / max(cC, 1e-5); l.rough = pb.r / max(cR, 1e-5); l.metal = pb.b / max(cM, 1e-5); l.height = pc.r / max(cH, 1e-5); l.emit = pd.rgb / max(cE, 1e-5); l.alpha = pc.b / max(cA, 1e-5);`;
  } else if (L.kind === 'filter') {
    const def = filterById(L.filter.kind);
    if (def) { makeParamUniforms(def, 'f_', U); decl += declParams(def, 'f_') + '\n'; fns += `Surf filtMain(Surf s) {${sub(def.glsl, 'f_', '_f')}\n}\n`; }
    content = def ? 'Surf l = filtMain(b);' : 'Surf l = b;';
  } else if (L.kind === 'group') {
    Object.assign(U, { tG0: { value: null }, tG1: { value: null }, tG2: { value: null } });
    decl += 'uniform sampler2D tG0, tG1, tG2;\n';
    content = 'vec4 g0 = texture(tG0, vUv), g1 = texture(tG1, vUv), g2 = texture(tG2, vUv); Surf l; l.color = g0.rgb; l.alpha = g0.a; l.rough = g1.r; l.metal = g1.g; l.height = g1.b; l.emit = g2.rgb;';
  }
  const covDecl = L.kind === 'paint' ? '' : 'float cC = 1.0, cR = 1.0, cM = 1.0, cH = 1.0, cE = 1.0, cA = 1.0;';
  const frag = `${PASS_HEAD}
${decl}
${fns}
void main() {
  Surf b = readBelow(vUv); MeshS ms = readMesh(vUv);
  ${content}
  ${covDecl}
  float a = uOpacity${mk.fn ? ' * maskValue(ms)' : ''};
  Surf o = b;
  ${blendCode(L)}
  writeSurf(o);
}`;
  return { key, frag, uniforms: U };
}


/* ---------------- paint layers ---------------- */
// A paint layer keeps four pictures of premultiplied values with their coverage: A = color, B = roughness and metal,
// C = height and opacity, D = glow. A stroke in progress is one more picture (how strongly each texel is painted).
const paintUniforms = () => ({ tP0: { value: null }, tP1: { value: null }, tP2: { value: null }, tP3: { value: null }, uHasP: { value: new THREE.Vector4() }, tStroke: { value: null }, uStrokeOn: { value: 0 }, uStrokeErase: { value: 0 }, uStrokeOpacity: { value: 1 }, uBrushOn0: { value: new THREE.Vector4() }, uBrushOn1: { value: new THREE.Vector2() }, ubColor: { value: new THREE.Vector3() }, ubRough: { value: 0.5 }, ubMetal: { value: 0 }, ubHeight: { value: 0 }, ubEmit: { value: new THREE.Vector3() }, ubAlpha: { value: 1 }, tStrokeColor: { value: null }, uStrokeColorOn: { value: 0 }, uBrushMat: { value: 0 } });
const bmatUniforms = () => ({ uBMatScale: { value: 1 }, uBMatRot: { value: new THREE.Matrix3() }, uBMatOffset: { value: new THREE.Vector3() }, uBMatUV: { value: 0 }, uBUVWorld: { value: 1 } });
const PAINT_DECL = `uniform sampler2D tP0, tP1, tP2, tP3, tStroke, tStrokeColor; uniform vec4 uHasP, uBrushOn0; uniform vec2 uBrushOn1;
uniform float uStrokeOn, uStrokeErase, uStrokeOpacity, uStrokeColorOn, uBrushMat; uniform vec3 ubColor, ubEmit; uniform float ubRough, ubMetal, ubHeight, ubAlpha;\n`;
const PAINT_READ = `vec4 pa = uHasP.x > 0.5 ? texture(tP0, vUv) : vec4(0.0), pb = uHasP.y > 0.5 ? texture(tP1, vUv) : vec4(0.0);
  vec4 pc = uHasP.z > 0.5 ? texture(tP2, vUv) : vec4(0.0), pd = uHasP.w > 0.5 ? texture(tP3, vUv) : vec4(0.0);`;
/** Adds the stroke in progress to pa..pd (painting over, or erasing). */
const paintMerge = (bm) => `if (uStrokeOn > 0.5) {
    float s = min(texture(tStroke, vUv).r, 1.0) * uStrokeOpacity;
    Surf bv = surfOf(ubColor, ubRough, ubMetal, ubHeight); bv.emit = ubEmit; bv.alpha = ubAlpha;
    ${bm ? 'if (uBrushMat > 0.5) { vec3 bp, bn; bmatSpace(ms, bp, bn); bv = brushMat(bp, bn, ms); }' : ''}
    if (uStrokeColorOn > 0.5) { vec4 sc = texture(tStrokeColor, vUv); if (sc.a > 1e-4) bv.color = sc.rgb / sc.a; }
    vec4 on0 = uBrushOn0 * s; vec2 on1 = uBrushOn1 * s;
    if (uStrokeErase > 0.5) { pa *= 1.0 - on0.x; pb.rg *= 1.0 - on0.y; pb.ba *= 1.0 - on0.z; pc.rg *= 1.0 - on0.w; pd *= 1.0 - on1.x; pc.ba *= 1.0 - on1.y; }
    else {
      pa = vec4(bv.color * on0.x, on0.x) + pa * (1.0 - on0.x);
      pb.rg = vec2(bv.rough * on0.y, on0.y) + pb.rg * (1.0 - on0.y); pb.ba = vec2(bv.metal * on0.z, on0.z) + pb.ba * (1.0 - on0.z);
      pc.rg = vec2(bv.height * on0.w, on0.w) + pc.rg * (1.0 - on0.w); pd = vec4(bv.emit * on1.x, on1.x) + pd * (1.0 - on1.x);
      pc.ba = vec2(bv.alpha * on1.y, on1.y) + pc.ba * (1.0 - on1.y);
    }
  }`;
/** The pass that adds a finished stroke to a paint layer's four pictures for good. */
export function commitProgram(brushMat = null) {
  const U = { tM0: { value: null }, tM1: { value: null }, tM2: { value: null }, uBoxMin: { value: new THREE.Vector3() }, uBoxSize: { value: new THREE.Vector3(1, 1, 1) }, uTexel: { value: new THREE.Vector2() }, uUnit: { value: 1 }, ...paintUniforms() };
  const bm = brushMat ? materialParts(brushMat, 'b_', U, 'brushMat') : null; if (bm) Object.assign(U, bmatUniforms());
  const frag = `precision highp float; precision highp int;
uniform sampler2D tM0, tM1, tM2; uniform vec3 uBoxMin, uBoxSize; uniform vec2 uTexel; uniform float uUnit;
in vec2 vUv;
layout(location = 0) out vec4 oA; layout(location = 1) out vec4 oB; layout(location = 2) out vec4 oC; layout(location = 3) out vec4 oD;
${GLSL_COMMON}
MeshS readMesh(vec2 uv) {
  vec4 a = texture(tM0, uv), b = texture(tM1, uv), c = texture(tM2, uv); MeshS m;
  m.pos = a.xyz * uUnit; m.cov = a.w; m.pos01 = (a.xyz - uBoxMin) / max(uBoxSize, vec3(1e-6)); m.nrm = b.xyz; m.ao = b.w;
  m.curv = c.x; m.thick = c.y; m.island = c.z; m.part = c.w; return m;
}
${PAINT_DECL}
${bm ? BMAT_SPACE + bm.decl + '\n' + MATERIAL_LIB + bm.fn : ''}
void main() {
  MeshS ms = readMesh(vUv);
  ${PAINT_READ}
  ${paintMerge(!!bm)}
  oA = clamp(pa, 0.0, 1.0); oB = clamp(pb, 0.0, 1.0); oC = vec4(clamp(pc.r, -1.0, 1.0), clamp(pc.gba, 0.0, 1.0)); oD = clamp(pd, 0.0, 1.0);
}`;
  return { frag, uniforms: U };
}
const MASK_COMMIT_FRAG = /* glsl */`
precision highp float; uniform sampler2D tMask, tStroke; uniform float uHas, uErase, uOpacity, uValue; in vec2 vUv; layout(location = 0) out vec4 o;
void main() {
  vec4 mp = uHas > 0.5 ? texture(tMask, vUv) : vec4(0.0); float s = min(texture(tStroke, vUv).r, 1.0) * uOpacity;
  if (uErase > 0.5) mp *= 1.0 - s; else { mp.r = mp.r * (1.0 - s) + uValue * s; mp.g = mp.g + s * (1.0 - mp.g); }
  o = vec4(clamp(mp.rg, 0.0, 1.0), 0.0, 1.0);
}`;
const AT_FRAG = /* glsl */`
precision highp float; uniform sampler2D tS; uniform vec2 uAt; layout(location = 0) out vec4 o; void main() { o = texture(tS, uAt); }`;
const REGION_FRAG = /* glsl */`
precision highp float; precision highp int; uniform sampler2D tS; uniform ivec2 uOrigin; layout(location = 0) out vec4 o;
void main() { o = texelFetch(tS, ivec2(gl_FragCoord.xy) + uOrigin, 0); }`;
const PATCH_FRAG = /* glsl */`
precision highp float; precision highp int; uniform sampler2D tS; uniform ivec2 uOrigin; layout(location = 0) out vec4 o;
void main() { o = texelFetch(tS, ivec2(gl_FragCoord.xy) - uOrigin, 0); }`;

/* ---------------- the finishing pass ---------------- */
const DILATE_FRAG = /* glsl */`
precision highp float; precision highp int;
uniform sampler2D tS0, tS1, tS2, tNear; uniform float uSize;
in vec2 vUv;
layout(location = 0) out vec4 o0; layout(location = 1) out vec4 o1; layout(location = 2) out vec4 o2;
void main() {
  vec2 nr = texture(tNear, vUv).xy; ivec2 at = ivec2(clamp(floor(nr * uSize), 0.0, uSize - 1.0));
  o0 = texelFetch(tS0, at, 0); o1 = texelFetch(tS1, at, 0); o2 = texelFetch(tS2, at, 0);
}`;
const FINAL_FRAG = /* glsl */`
precision highp float; precision highp int;
uniform sampler2D tD0, tD1, tD2, tM1, tBaseN; uniform float uHasBaseN, uDepthK, uAO; uniform vec2 uTexel;
in vec2 vUv;
layout(location = 0) out vec4 oColor; layout(location = 1) out vec4 oOrm; layout(location = 2) out vec4 oNormal; layout(location = 3) out vec4 oEmit;
vec3 toLinear(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }
vec3 rnm(vec3 base, vec3 det) { vec3 t = base + vec3(0.0, 0.0, 1.0); vec3 u = det * vec3(-1.0, -1.0, 1.0); return normalize(t * dot(t, u) / t.z - u); }
void main() {
  vec4 a = texture(tD0, vUv), b = texture(tD1, vUv), c = texture(tD2, vUv);
  float hl = texture(tD1, vUv - vec2(uTexel.x, 0.0)).b, hr = texture(tD1, vUv + vec2(uTexel.x, 0.0)).b;
  float hd = texture(tD1, vUv - vec2(0.0, uTexel.y)).b, hu = texture(tD1, vUv + vec2(0.0, uTexel.y)).b;
  vec3 det = normalize(vec3((hl - hr) * uDepthK, (hd - hu) * uDepthK, 1.0));
  vec3 base = uHasBaseN > 0.5 ? normalize(texture(tBaseN, vUv).xyz * 2.0 - 1.0) : vec3(0.0, 0.0, 1.0);
  vec3 n = uHasBaseN > 0.5 ? rnm(base, det) : det;
  float ao = mix(1.0, texture(tM1, vUv).w, uAO);
  oColor = vec4(toLinear(a.rgb), a.a); oOrm = vec4(ao, b.r, b.g, 1.0); oNormal = vec4(n * 0.5 + 0.5, 1.0); oEmit = vec4(toLinear(c.rgb), 1.0);
}`;
const HEIGHT_FRAG = /* glsl */`
precision highp float; uniform sampler2D tD1; in vec2 vUv; layout(location = 0) out vec4 o;
void main() { float h = texture(tD1, vUv).b; o = vec4(h * 0.5 + 0.5, h * 0.5 + 0.5, h * 0.5 + 0.5, 1.0); }`;
const CLEAR_FRAG = /* glsl */`
precision highp float; uniform vec4 uV0, uV1, uV2; in vec2 vUv;
layout(location = 0) out vec4 o0; layout(location = 1) out vec4 o1; layout(location = 2) out vec4 o2;
void main() { o0 = uV0; o1 = uV1; o2 = uV2; }`;
const COPY_FRAG = /* glsl */`
precision highp float; uniform sampler2D tS0, tS1, tS2; in vec2 vUv;
layout(location = 0) out vec4 o0; layout(location = 1) out vec4 o1; layout(location = 2) out vec4 o2;
void main() { o0 = texture(tS0, vUv); o1 = texture(tS1, vUv); o2 = texture(tS2, vUv); }`;
const COPY1_FRAG = /* glsl */`
precision highp float; uniform sampler2D tS; uniform vec4 uMul, uAdd; in vec2 vUv; layout(location = 0) out vec4 o;
void main() { o = texture(tS, vUv) * uMul + uAdd; }`;

/**
 * The graphics-card work for one open texture job. One per renderer; texture sets keep their own targets.
 */
export class TexGPU {
  constructor(renderer) {
    this.r = renderer; this.scene = new THREE.Scene(); this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); this.quad.frustumCulled = false; this.scene.add(this.quad);
    this.programs = new Map(); this.pool = []; this.stats = { passes: 0, programs: 0 };
    const mk = (frag, uniforms) => new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: QUAD_VERT, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false });
    this.mDilate = mk(DILATE_FRAG, { tS0: { value: null }, tS1: { value: null }, tS2: { value: null }, tNear: { value: null }, uSize: { value: 1 } });
    this.mFinal = mk(FINAL_FRAG, { tD0: { value: null }, tD1: { value: null }, tD2: { value: null }, tM1: { value: null }, tBaseN: { value: null }, uHasBaseN: { value: 0 }, uDepthK: { value: 1 }, uAO: { value: 1 }, uTexel: { value: new THREE.Vector2() } });
    this.mHeight = mk(HEIGHT_FRAG, { tD1: { value: null } });
    this.mClear = mk(CLEAR_FRAG, { uV0: { value: new THREE.Vector4() }, uV1: { value: new THREE.Vector4() }, uV2: { value: new THREE.Vector4() } });
    this.mCopy = mk(COPY_FRAG, { tS0: { value: null }, tS1: { value: null }, tS2: { value: null } });
    this.mCopy1 = mk(COPY1_FRAG, { tS: { value: null }, uMul: { value: new THREE.Vector4(1, 1, 1, 1) }, uAdd: { value: new THREE.Vector4() } });
  }
  /** Draws one full-screen pass into a target (optionally only a region of it). */
  pass(material, target, region = null) {
    const r = this.r; const prev = r.getRenderTarget(), auto = r.autoClear;
    r.autoClear = false; this.quad.material = material;
    if (region && target) { target.scissorTest = true; target.scissor.set(region.x, region.y, region.w, region.h); target.viewport.set(0, 0, target.width, target.height); } // before binding: that is when the renderer takes them
    r.setRenderTarget(target); r.render(this.scene, this.cam);
    if (region && target) { target.scissorTest = false; target.scissor.set(0, 0, target.width, target.height); }
    r.setRenderTarget(prev); r.autoClear = auto; this.stats.passes++;
  }
  /** An accumulator from the pool (three attachments). */
  take(size) { const i = this.pool.findIndex((t) => t.width === size); if (i >= 0) return this.pool.splice(i, 1)[0]; return makeRT(size, { types: accTypes(size) }); }
  give(rt) { if (rt) { this.pool.push(rt); while (this.pool.length > 6) this.pool.shift().dispose(); } }
  clearAcc(rt, v) {
    const U = this.mClear.uniforms; const c = v?.color || [0.5, 0.5, 0.5];
    U.uV0.value.set(c[0], c[1], c[2], v?.alpha ?? 1); U.uV1.value.set(v?.rough ?? 0.5, v?.metal ?? 0, v?.height ?? 0, 1); const e = v?.emit || [0, 0, 0]; U.uV2.value.set(e[0], e[1], e[2], 1);
    this.pass(this.mClear, rt);
  }
  copyAcc(src, dst) { const U = this.mCopy.uniforms; U.tS0.value = src.textures[0]; U.tS1.value = src.textures[1]; U.tS2.value = src.textures[2]; this.pass(this.mCopy, dst); }
  copy1(srcTex, dst, mul = null, add = null, region = null) { const U = this.mCopy1.uniforms; U.tS.value = srcTex; U.uMul.value.set(...(mul || [1, 1, 1, 1])); U.uAdd.value.set(...(add || [0, 0, 0, 0])); this.pass(this.mCopy1, dst, region); }
  program(L, brushMat = null) {
    const key = programKey(L, brushMat); let e = this.programs.get(key);
    if (!e) {
      const p = layerProgram(L, brushMat);
      const material = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: QUAD_VERT, fragmentShader: p.frag, uniforms: p.uniforms, depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false });
      e = { material, frag: p.frag }; this.programs.set(key, e); this.stats.programs++;
    }
    return e.material;
  }
  /**
   * Builds one texture set's maps. st: that set's graphics state (mesh maps, painted pictures, finals).
   * ctx: { paintOf(layerId), maskOf(layerId), stroke, matScale, uvWorld, unit, box, depthK, aoStrength, from }
   */
  compose(set, st, ctx = {}) {
    const size = st.size; let cur = this.take(size); let spare = this.take(size);
    if (ctx.belowCache && st.belowRT && st.belowKey === ctx.belowKey) this.copyAcc(st.belowRT, cur);
    else this.clearAcc(cur, null);
    const startAt = ctx.belowCache && st.belowRT && st.belowKey === ctx.belowKey ? ctx.startIndex : 0;
    const run = (list, from = 0, top = false) => {
      for (let i = from; i < list.length; i++) {
        const L = list[i];
        if (top && ctx.belowCache && i === ctx.startIndex && st.belowKey !== ctx.belowKey) { // remember everything under the layer being painted
          st.belowRT ||= makeRT(size, { types: accTypes(size) }); this.copyAcc(cur, st.belowRT); st.belowKey = ctx.belowKey;
        }
        if (!L.on) continue;
        if (L.kind === 'group') {
          const simple = !L.mask && L.opacity >= 1 && L.blend === 'normal' && Object.values(L.chans).every(Boolean);
          if (simple) { run(L.children); continue; }
          const g = this.take(size); this.copyAcc(cur, g); const keepCur = cur; cur = g;
          run(L.children); const gRes = cur; cur = keepCur;
          this.layerPass(L, cur, spare, st, ctx, gRes); [cur, spare] = [spare, cur]; this.give(gRes);
          continue;
        }
        this.layerPass(L, cur, spare, st, ctx); [cur, spare] = [spare, cur];
      }
    };
    run(set.layers, startAt, true);
    this.finish(st, cur, spare, ctx);
    this.give(cur); this.give(spare);
  }
  layerPass(L, src, dst, st, ctx, groupRes = null) {
    const st0 = ctx.stroke && !ctx.stroke.mask && ctx.stroke.layer === L.id ? ctx.stroke : null;
    const mat = this.program(L, st0?.material?.id || null); const U = mat.uniforms;
    U.tA0.value = src.textures[0]; U.tA1.value = src.textures[1]; U.tA2.value = src.textures[2];
    U.tM0.value = st.mesh.m0; U.tM1.value = st.mesh.m1; U.tM2.value = st.mesh.m2;
    U.uBoxMin.value.copy(st.box.min); U.uBoxSize.value.copy(st.box.size); U.uTexel.value.set(1 / st.size, 1 / st.size); U.uUnit.value = ctx.unit || 1;
    U.uOpacity.value = L.opacity ?? 1;
    bindMask(U, L.mask, { maskPaint: () => ctx.maskOf?.(L.id), maskStroke: () => (ctx.stroke?.mask && ctx.stroke.layer === L.id ? ctx.stroke : null) });
    if (L.kind === 'fill') {
      const f = L.fill; bindMatSpace(U, f, ctx);
      hexToVec(f.values.color, U.fvColor.value); U.fvRough.value = f.values.rough; U.fvMetal.value = f.values.metal; U.fvHeight.value = f.values.height; hexToVec(f.values.emit, U.fvEmit.value); U.fvAlpha.value = f.values.alpha;
      if (f.mat) setParamUniforms(materialById(f.mat), 'm_', U, f.params);
      if (U.uImgHas) { const im = ctx.imagesOf?.(L) || {}; U.tImgColor.value = im.color || null; U.tImgHeight.value = im.height || null; U.tImgRough.value = im.rough || null; U.tImgMetal.value = im.metal || null; U.uImgHas.value.set(im.color ? 1 : 0, im.height ? 1 : 0, im.rough ? 1 : 0, im.metal ? 1 : 0); }
    } else if (L.kind === 'paint') {
      const P = ctx.paintOf?.(L.id) || {};
      U.tP0.value = P.A?.texture || null; U.tP1.value = P.B?.texture || null; U.tP2.value = P.C?.texture || null; U.tP3.value = P.D?.texture || null;
      U.uHasP.value.set(P.A ? 1 : 0, P.B ? 1 : 0, P.C ? 1 : 0, P.D ? 1 : 0);
      const s = ctx.stroke && !ctx.stroke.mask && ctx.stroke.layer === L.id ? ctx.stroke : null; U.uStrokeOn.value = s ? 1 : 0;
      if (s) bindBrush(U, s, ctx);
    } else if (L.kind === 'filter') {
      const def = filterById(L.filter.kind); if (def) setParamUniforms(def, 'f_', U, L.filter.params);
    } else if (L.kind === 'group') { U.tG0.value = groupRes.textures[0]; U.tG1.value = groupRes.textures[1]; U.tG2.value = groupRes.textures[2]; }
    this.pass(mat, dst);
  }
  /** Fills the gaps between pieces and makes the finished maps. */
  finish(st, acc, scratch, ctx) {
    const size = st.size; const D = this.mDilate.uniforms;
    D.tS0.value = acc.textures[0]; D.tS1.value = acc.textures[1]; D.tS2.value = acc.textures[2]; D.tNear.value = st.mesh.near; D.uSize.value = size;
    this.pass(this.mDilate, scratch);
    st.finals ||= {
      maps: makeRT(size, { types: [U8, U8, U8, U8], srgb: [true, false, false, true], mips: true, aniso: Math.min(8, this.r.capabilities.getMaxAnisotropy?.() || 1) }), // what the model wears
      height: makeRT(size, { types: [HF] }),
      acc: makeRT(size, { types: accTypes(size), nearest: true }), // the raw channels (for picking colors and exporting)
    };
    const F = this.mFinal.uniforms;
    F.tD0.value = scratch.textures[0]; F.tD1.value = scratch.textures[1]; F.tD2.value = scratch.textures[2]; F.tM1.value = st.mesh.m1;
    F.tBaseN.value = st.mesh.baseN || null; F.uHasBaseN.value = st.mesh.baseN ? 1 : 0; F.uDepthK.value = ctx.depthK ?? 1; F.uAO.value = ctx.aoStrength ?? 1; F.uTexel.value.set(1 / size, 1 / size);
    this.pass(this.mFinal, st.finals.maps);
    this.mHeight.uniforms.tD1.value = scratch.textures[1]; this.pass(this.mHeight, st.finals.height);
    this.copyAcc(scratch, st.finals.acc);
    st.version = (st.version || 0) + 1;
  }
  /**
   * Reads a texture back (rows from the bottom, as the graphics card keeps them). as: 'float' for exact numbers,
   * 'u8' for 8-bit values, 'srgb' for 8-bit color as a picture file stores it.
   */
  read(tex, size, as = 'float') {
    const key = size + as; let rt = this.readRTs?.get(key);
    if (!rt) { (this.readRTs ||= new Map()).set(key, (rt = makeRT(size, { types: [as === 'float' ? F32 : U8], nearest: true, srgb: [as === 'srgb'] }))); }
    this.copy1(tex, rt);
    const buf = as === 'float' ? new Float32Array(size * size * 4) : new Uint8Array(size * size * 4);
    this.r.readRenderTargetPixels(rt, 0, 0, size, size, buf); return buf;
  }
  /** Adds a finished stroke to a paint layer for good. P: its pictures {A, B, C, D}; region: the texels it touched. */
  commit(P, stroke, st, ctx = {}, region = null) {
    const key = 'commit|' + (stroke.material?.id && materialById(stroke.material.id) ? stroke.material.id : '-'); let e = this.programs.get(key);
    if (!e) { const p = commitProgram(stroke.material?.id || null); e = { material: new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: QUAD_VERT, fragmentShader: p.frag, uniforms: p.uniforms, depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false }) }; this.programs.set(key, e); }
    const U = e.material.uniforms; const size = st.size;
    U.tM0.value = st.mesh.m0; U.tM1.value = st.mesh.m1; U.tM2.value = st.mesh.m2; U.uBoxMin.value.copy(st.box.min); U.uBoxSize.value.copy(st.box.size); U.uTexel.value.set(1 / size, 1 / size); U.uUnit.value = ctx.unit || 1;
    U.tP0.value = P.A?.texture || null; U.tP1.value = P.B?.texture || null; U.tP2.value = P.C?.texture || null; U.tP3.value = P.D?.texture || null;
    U.uHasP.value.set(P.A ? 1 : 0, P.B ? 1 : 0, P.C ? 1 : 0, P.D ? 1 : 0); U.uStrokeOn.value = 1; bindBrush(U, stroke, ctx);
    if (!this.commitRT || this.commitRT.width !== size) { this.commitRT?.dispose(); this.commitRT = makeRT(size, { types: [U8, U8, HF, U8] }); }
    this.pass(e.material, this.commitRT, region);
    const c = stroke.chans || {}; const touch = { A: c.color, B: c.rough || c.metal, C: c.height || c.alpha, D: c.emit };
    ['A', 'B', 'C', 'D'].forEach((k, i) => { if (P[k] && touch[k]) this.copy1(this.commitRT.textures[i], P[k], null, null, region); });
  }
  /** Adds a finished stroke to a layer's painted mask (r = value, g = how much is painted). */
  commitMask(maskRT, stroke, region = null) {
    this.mMaskCommit ||= new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: QUAD_VERT, fragmentShader: MASK_COMMIT_FRAG, uniforms: { tMask: { value: null }, tStroke: { value: null }, uHas: { value: 0 }, uErase: { value: 0 }, uOpacity: { value: 1 }, uValue: { value: 1 } }, depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false });
    const size = maskRT.width; if (!this.maskTmp || this.maskTmp.width !== size) { this.maskTmp?.dispose(); this.maskTmp = makeRT(size, { types: [U8] }); }
    const U = this.mMaskCommit.uniforms; U.tMask.value = maskRT.texture; U.uHas.value = 1; U.tStroke.value = stroke.tex; U.uErase.value = stroke.erase ? 1 : 0; U.uOpacity.value = stroke.opacity ?? 1; U.uValue.value = stroke.value ?? 1;
    this.pass(this.mMaskCommit, this.maskTmp, region); this.copy1(this.maskTmp.texture, maskRT, null, null, region);
  }
  /** One texel of a texture (u, v from 0 to 1), as four numbers. */
  readAt(tex, u, v) {
    this.mAt ||= new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: QUAD_VERT, fragmentShader: AT_FRAG, uniforms: { tS: { value: null }, uAt: { value: new THREE.Vector2() } }, depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false });
    this.atRT ||= makeRT(1, { types: [F32], nearest: true });
    this.mAt.uniforms.tS.value = tex; this.mAt.uniforms.uAt.value.set(u, v); this.pass(this.mAt, this.atRT);
    const out = new Float32Array(4); this.r.readRenderTargetPixels(this.atRT, 0, 0, 1, 1, out); return out;
  }
  /** A rectangle of a texture read back exactly (rows from the bottom). as: 'float' or 'u8'. */
  readRegion(tex, x, y, w, h, as = 'float') {
    this.mRegion ||= new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: QUAD_VERT, fragmentShader: REGION_FRAG, uniforms: { tS: { value: null }, uOrigin: { value: new THREE.Vector2() } }, depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false });
    const key = `${w}x${h}${as}`; let rt = this.regionRTs?.get(key);
    if (!rt) { (this.regionRTs ||= new Map()).set(key, (rt = makeRT(w, { height: h, types: [as === 'float' ? F32 : U8], nearest: true }))); while (this.regionRTs.size > 8) { const [k, old] = this.regionRTs.entries().next().value; old.dispose(); this.regionRTs.delete(k); } }
    this.mRegion.uniforms.tS.value = tex; this.mRegion.uniforms.uOrigin.value.set(x, y); this.pass(this.mRegion, rt);
    const buf = as === 'float' ? new Float32Array(w * h * 4) : new Uint8Array(w * h * 4); this.r.readRenderTargetPixels(rt, 0, 0, w, h, buf); return buf;
  }
  /** Puts a rectangle of numbers back into a render target (data: Uint8Array for 8-bit targets, Uint16Array of half floats for 16-bit). */
  writeRegion(target, x, y, w, h, data) {
    this.mPatch ||= new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: QUAD_VERT, fragmentShader: PATCH_FRAG, uniforms: { tS: { value: null }, uOrigin: { value: new THREE.Vector2() } }, depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false });
    const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, data instanceof Uint16Array ? HF : data instanceof Float32Array ? F32 : U8);
    tex.minFilter = tex.magFilter = THREE.NearestFilter; tex.generateMipmaps = false; tex.flipY = false; tex.needsUpdate = true;
    this.mPatch.uniforms.tS.value = tex; this.mPatch.uniforms.uOrigin.value.set(x, y); this.pass(this.mPatch, target, { x, y, w, h }); tex.dispose();
  }
  dispose() {
    this.commitRT?.dispose(); this.maskTmp?.dispose(); this.atRT?.dispose(); for (const t of this.regionRTs?.values() || []) t.dispose(); this.regionRTs?.clear();
    for (const m of [this.mMaskCommit, this.mAt, this.mRegion, this.mPatch]) m?.dispose();
    for (const e of this.programs.values()) e.material.dispose(); this.programs.clear(); for (const t of this.pool) t.dispose(); this.pool = [];
    for (const t of this.readRTs?.values() || []) t.dispose(); this.readRTs?.clear();
    for (const m of [this.mDilate, this.mFinal, this.mHeight, this.mClear, this.mCopy, this.mCopy1]) m.dispose(); this.quad.geometry.dispose();
  }
}

/** Puts a stroke's brush settings into a paint layer's program. */
export function bindBrush(U, s, ctx) {
  U.tStroke.value = s.tex; U.uStrokeErase.value = s.erase ? 1 : 0; U.uStrokeOpacity.value = s.opacity;
  const on = s.chans || {}; U.uBrushOn0.value.set(on.color ? 1 : 0, on.rough ? 1 : 0, on.metal ? 1 : 0, on.height ? 1 : 0); U.uBrushOn1.value.set(on.emit ? 1 : 0, on.alpha ? 1 : 0);
  const v = s.values || {}; hexToVec(v.color, U.ubColor.value); U.ubRough.value = v.rough ?? 0.5; U.ubMetal.value = v.metal ?? 0; U.ubHeight.value = v.height ?? 0; hexToVec(v.emit || '#000000', U.ubEmit.value); U.ubAlpha.value = v.alpha ?? 1;
  U.uStrokeColorOn.value = s.colorTex ? 1 : 0; U.tStrokeColor.value = s.colorTex || null;
  U.uBrushMat.value = s.material && U.uBMatScale ? 1 : 0;
  if (s.material && U.uBMatScale) {
    const f = { scale: s.material.scale || 1, rotate: 0, seed: s.material.seed || 1, proj: 'tri' };
    U.uBMatScale.value = 1 / ((f.scale || 1) * (ctx.matScale || 1)); U.uBMatRot.value.identity(); U.uBMatOffset.value.set(f.seed * 1.7, f.seed * 2.3, f.seed * 3.1); U.uBMatUV.value = 0; U.uBUVWorld.value = ctx.uvWorld || 1;
    setParamUniforms(materialById(s.material.id), 'b_', U, s.material.params || {});
  }
}
