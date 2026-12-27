// Blend modes for Enterprise Photo layers. Most are built into the canvas; the rest (dissolve, linear burn,
// darker/lighter color, vivid/linear/pin light, hard mix, subtract, divide) are worked out here: on the GPU
// (WebGL2) when it can, otherwise on the CPU with the same math.
import { makeCanvas } from '../../core/dom.js';
import { EXTRA_BLEND_GLSL, EXTRA_BLEND_INDEX, blendXPixel } from '../../vision/blendmath.js';

/** [value, label] groups, in the order of the blend menu. */
export const BLEND_GROUPS = [
  ['Normal', [['source-over', 'Normal'], ['dissolve', 'Dissolve']]],
  ['Darken', [['darken', 'Darken'], ['multiply', 'Multiply'], ['color-burn', 'Color burn'], ['linear-burn', 'Linear burn'], ['darker-color', 'Darker color']]],
  ['Lighten', [['lighten', 'Lighten'], ['screen', 'Screen'], ['color-dodge', 'Color dodge'], ['linear-dodge', 'Linear dodge (add)'], ['lighter-color', 'Lighter color']]],
  ['Contrast', [['overlay', 'Overlay'], ['soft-light', 'Soft light'], ['hard-light', 'Hard light'], ['vivid-light', 'Vivid light'], ['linear-light', 'Linear light'], ['pin-light', 'Pin light'], ['hard-mix', 'Hard mix']]],
  ['Compare', [['difference', 'Difference'], ['exclusion', 'Exclusion'], ['subtract', 'Subtract'], ['divide', 'Divide']]],
  ['Color', [['hue', 'Hue'], ['saturation', 'Saturation'], ['color', 'Color'], ['luminosity', 'Luminosity']]],
];
export const ALL_BLENDS = BLEND_GROUPS.flatMap(([, m]) => m);
export const blendName = (v) => (v === 'pass-through' ? 'Pass through' : ALL_BLENDS.find(([k]) => k === v)?.[1] || 'Normal');
/** Options for the shared select(): grouped, with "Pass through" first for groups. */
export function blendOptions({ group = false } = {}) {
  const g = BLEND_GROUPS.map(([label, modes]) => ({ group: label, options: modes.map(([value, l]) => ({ value, label: l })) }));
  if (group) g[0] = { group: 'Normal', options: [{ value: 'pass-through', label: 'Pass through' }, ...g[0].options] };
  return g;
}

const NATIVE = new Set(['source-over', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'color-dodge', 'color-burn', 'hard-light', 'soft-light', 'difference', 'exclusion', 'hue', 'saturation', 'color', 'luminosity', 'lighter', 'source-atop', 'destination-out', 'destination-in']);
const EXTRA = EXTRA_BLEND_INDEX;
/** The canvas operation for a blend mode, or null when it has to be worked out here. */
export function nativeOp(mode) {
  if (!mode || mode === 'pass-through' || mode === 'normal') return 'source-over';
  if (mode === 'linear-dodge') return 'lighter'; // "plus": the same as Linear dodge (add) with opacity
  return NATIVE.has(mode) ? mode : null;
}
export const isExtraBlend = (mode) => nativeOp(mode) === null;

/**
 * Draw `src` (same size as the canvas of `x`, at 0,0) onto the 2D context `x` with any blend mode and opacity.
 * Leaves `x` with normal compositing and full alpha.
 */
export function blendDraw(x, src, mode, alpha = 1) {
  if (alpha <= 0) return;
  const op = nativeOp(mode);
  if (op) { x.globalAlpha = alpha; x.globalCompositeOperation = op; x.drawImage(src, 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = 'source-over'; return; }
  const dst = x.canvas; let s = src;
  if (src.width !== dst.width || src.height !== dst.height) { s = makeCanvas(dst.width, dst.height); s.getContext('2d').drawImage(src, 0, 0); }
  const out = composite(dst, s, EXTRA[mode] ?? 1, alpha);
  x.globalAlpha = 1; x.globalCompositeOperation = 'copy'; x.drawImage(out, 0, 0); x.globalCompositeOperation = 'source-over';
}

/* ---------- GPU ---------- */
const VS = `#version 300 es
in vec2 a; out vec2 uv;
void main() { uv = a; gl_Position = vec4(a.x * 2.0 - 1.0, 1.0 - a.y * 2.0, 0.0, 1.0); }`;
const FS = `#version 300 es
precision highp float;
in vec2 uv; out vec4 o;
uniform sampler2D u_dst; uniform sampler2D u_src; uniform int mode; uniform float alpha; uniform vec2 res;
${EXTRA_BLEND_GLSL}
float hash(vec2 p) { p = fract(p * vec2(443.897, 441.423)); p += dot(p, p.yx + 19.19); return fract((p.x + p.y) * p.x); }
void main() {
  vec4 d = texture(u_dst, uv), s = texture(u_src, uv);
  float as = s.a * alpha; vec3 cs = s.rgb;
  if (mode == 0) as = hash(floor(uv * res) + 0.5) < as ? 1.0 : 0.0;
  else cs = mix(s.rgb, clamp(blendX(mode, d.rgb, s.rgb), 0.0, 1.0), d.a);
  float ao = as + d.a * (1.0 - as);
  vec3 co = ao > 0.0 ? (cs * as + d.rgb * d.a * (1.0 - as)) / ao : vec3(0.0);
  o = vec4(co, ao);
}`;

class GpuBlend {
  constructor() {
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 2;
    const gl = canvas.getContext('webgl2', { alpha: true, antialias: false, premultipliedAlpha: false, preserveDrawingBuffer: true, depth: false, stencil: false });
    if (!gl) throw new Error('no webgl2');
    this.canvas = canvas; this.gl = gl; this.lost = false;
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.lost = true; });
    const mk = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
    const p = gl.createProgram(); gl.attachShader(p, mk(gl.VERTEX_SHADER, VS)); gl.attachShader(p, mk(gl.FRAGMENT_SHADER, FS)); gl.bindAttribLocation(p, 0, 'a'); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    this.prog = p; gl.useProgram(p);
    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const tex = () => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); return t; };
    this.tDst = tex(); this.tSrc = tex();
    gl.uniform1i(gl.getUniformLocation(p, 'u_dst'), 0); gl.uniform1i(gl.getUniformLocation(p, 'u_src'), 1);
    this.uMode = gl.getUniformLocation(p, 'mode'); this.uAlpha = gl.getUniformLocation(p, 'alpha'); this.uRes = gl.getUniformLocation(p, 'res');
    this.max = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE), ...gl.getParameter(gl.MAX_VIEWPORT_DIMS));
  }
  run(dst, src, mode, alpha) {
    const gl = this.gl, w = dst.width, h = dst.height; if (w > this.max || h > this.max) return null;
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
    gl.viewport(0, 0, w, h); gl.useProgram(this.prog);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tDst); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, dst);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.tSrc); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
    gl.uniform1i(this.uMode, mode); gl.uniform1f(this.uAlpha, alpha); gl.uniform2f(this.uRes, w, h);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.drawArrays(gl.TRIANGLES, 0, 6);
    return this.canvas;
  }
}
let gpu = null, gpuFailed = false;
function getGpu() {
  if (gpuFailed) return null; if (gpu && !gpu.lost) return gpu;
  try { gpu = new GpuBlend(); return gpu; } catch (e) { console.warn('Extra blend modes will use the CPU:', e.message); gpuFailed = true; return null; }
}

/* ---------- CPU (same math) ---------- */
export { blendXPixel };
const hash = (x, y) => { let px = ((x + 0.5) * 443.897) % 1, py = ((y + 0.5) * 441.423) % 1; const d = px * (py + 19.19) + py * (px + 19.19); px += d; py += d; return (((px + py) * px) % 1 + 1) % 1; };
function compositeCPU(dst, src, mode, alpha) {
  const w = dst.width, h = dst.height;
  const D = dst.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h), S = src.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h);
  const d = D.data, s = S.data;
  for (let i = 0, p = 0; i < d.length; i += 4, p++) {
    let as = (s[i + 3] / 255) * alpha; if (as <= 0) continue;
    const ad = d[i + 3] / 255; const cb = [d[i] / 255, d[i + 1] / 255, d[i + 2] / 255]; let cs = [s[i] / 255, s[i + 1] / 255, s[i + 2] / 255];
    if (mode === 0) { as = hash(p % w, Math.floor(p / w)) < as ? 1 : 0; if (!as) continue; }
    else { const bl = blendXPixel(mode, cb, cs); cs = cs.map((v, k) => v * (1 - ad) + Math.min(1, Math.max(0, bl[k])) * ad); }
    const ao = as + ad * (1 - as);
    for (let k = 0; k < 3; k++) d[i + k] = ((cs[k] * as + cb[k] * ad * (1 - as)) / ao) * 255;
    d[i + 3] = ao * 255;
  }
  const out = makeCanvas(w, h); out.getContext('2d').putImageData(D, 0, 0); return out;
}

/** dst blended with src (same sizes) as a new picture; dst itself is not changed. */
function composite(dst, src, mode, alpha) {
  const g = getGpu();
  if (g) { try { const c = g.run(dst, src, mode, alpha); if (c) return c; } catch (e) { console.warn('GPU blend failed, using the CPU:', e); } }
  return compositeCPU(dst, src, mode, alpha);
}
