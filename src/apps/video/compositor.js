// GPU compositor for Enterprise Video / Effects (WebGL2).
// Each layer: place (transform) -> color grade -> effect passes -> composite (blend + transition).
// Color between the passes is kept in 16-bit floating point where the graphics allow it (nearly all do), so grades,
// curves and effects stacked on each other do not band; the finished frame is dithered down to 8 bits for the screen
// and the video file. Without 16-bit support it all runs in 8 bits, as before.
import { effectById } from './effects-lib.js';
import { defaultAdjust } from '../../vision/adjust.js';
import { hexToRgb } from '../../core/dom.js';
import { mul3, inv3 } from '../../vision/camtrack.js';
import { PRO_GLSL, ProGPU, isNeutralPro } from './color-pro.js';

const VS = `#version 300 es
in vec2 a_pos; uniform mat3 u_m; out vec2 v_uv;
void main() { v_uv = a_pos; vec3 p = u_m * vec3(a_pos, 1.0); gl_Position = vec4(p.xy, 0.0, p.z); }`; // p.z ≠ 1 for perspective (pinned to a tracked surface)
const HEAD = `#version 300 es
precision highp float;
in vec2 v_uv; out vec4 out_c; uniform sampler2D u_tex; uniform vec2 res; uniform float time; uniform vec2 u_dir;
uniform sampler2D u_mask; uniform vec4 u_maskCell; uniform float u_hasMask; uniform float u_maskInv; uniform mat3 u_srcFromFrame;
float rand(vec2 co) { return fract(sin(dot(co, vec2(12.9898, 78.233))) * 43758.5453); }
float maskAt(vec2 fuv) { if (u_hasMask < 0.5) return 1.0; vec3 s3 = u_srcFromFrame * vec3(fuv, 1.0); vec2 s = s3.xy / s3.z; if (s.x < 0.0 || s.y < 0.0 || s.x > 1.0 || s.y > 1.0) return 0.0; float m = texture(u_mask, u_maskCell.xy + s * u_maskCell.zw).a; return u_maskInv > 0.5 ? 1.0 - m : m; }
`;
// The finished frame to the 8-bit screen and file: with 16-bit color, a fixed pattern of noise a little smaller than one
// 8-bit step (triangular, so it averages out exactly) turns banding in smooth gradients into invisible grain.
const PRESENT_FS = HEAD + `uniform float u_dither;
uint hsh(uvec2 p) { uint x = p.x * 0x8da6b343u ^ p.y * 0xd8163841u; x ^= x >> 16; x *= 0x7feb352du; x ^= x >> 15; x *= 0x846ca68bu; x ^= x >> 16; return x; }
void main() {
  vec4 c = texture(u_tex, v_uv);
  if (u_dither > 0.5) { uint r = hsh(uvec2(gl_FragCoord.xy)); c.rgb += ((float(r & 0xffffu) + float(r >> 16u)) / 65535.0 - 1.0) / 255.0; }
  out_c = vec4(c.rgb, 1.0);
}`;
// Every pass ends by clamping its color to 0-1 (8-bit buffers did that by themselves) and turning a NaN into 0, so
// effects written for 8 bits behave the same in 16-bit buffers.
const finishPass = (src) => !src.includes('out vec4 out_c;') ? src
  : src.replace('out vec4 out_c;', 'vec4 out_c; layout(location = 0) out vec4 out_final;').replace(/void\s+main\s*\(\s*\)/, 'void main_()')
    + '\nvoid main() { out_c = vec4(0.0); main_(); out_final = clamp(mix(out_c, vec4(0.0), isnan(out_c)), 0.0, 1.0); }';
/** Largest frame kept in 16-bit buffers (8 bytes a pixel, four buffers): 4K on computers, 1080p on phones. */
const FLOAT_MAX_PX = (typeof navigator !== 'undefined' && /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) ? 1920 * 1088 : 4096 * 2304);
// Extra inputs for effects with several passes (keying): the pass number, the clean plate and the picture underneath.
const FX_HEAD = `uniform int u_pass; uniform sampler2D u_plate; uniform float u_hasPlate; uniform vec2 u_plateScale; uniform sampler2D u_under; uniform float u_hasUnder;\n`;
/*
 * The clean plate: the screen's own color at every pixel, as if the subject were not there. Pixels that look like the
 * screen (close to its color, at any brightness, so shadows and dark corners count) are averaged into a quarter-size
 * picture, then halved again and again, and the gaps (the subject) are filled from the coarser levels on the way back up
 * (pull-push). It is smooth, follows uneven light and costs a few small passes.
 */
const PLATE_SEED_FS = HEAD + `uniform vec3 u_key; uniform vec2 u_size; uniform float u_protect;
float screenLike(vec4 c, vec2 fuv) {
  float s = c.r + c.g + c.b; if (c.a < 0.5 || s < 0.06) return 0.0;
  vec3 nk = u_key / max(u_key.r + u_key.g + u_key.b, 0.001);
  float w = 1.0 - smoothstep(0.035, 0.1, distance(c.rgb / s, nk));
  if (u_protect > 0.5) w *= 1.0 - maskAt(fuv);
  return w;
}
void main() {
  ivec2 o = ivec2(gl_FragCoord.xy) * 4; ivec2 mx = ivec2(u_size) - 1; vec4 acc = vec4(0.0);
  for (int j = 0; j < 4; j++) for (int i = 0; i < 4; i++) { ivec2 q = min(o + ivec2(i, j), mx); vec4 c = texelFetch(u_tex, q, 0); float w = screenLike(c, (vec2(q) + 0.5) / u_size); acc += vec4(c.rgb * w, w); }
  out_c = acc.a > 0.0 ? vec4(acc.rgb / acc.a, acc.a / 16.0) : vec4(0.0);
}`;
const PLATE_PULL_FS = HEAD + `uniform vec2 u_size;
void main() {
  ivec2 o = ivec2(gl_FragCoord.xy) * 2; ivec2 mx = ivec2(u_size) - 1; vec4 acc = vec4(0.0);
  for (int j = 0; j < 2; j++) for (int i = 0; i < 2; i++) { vec4 t = texelFetch(u_tex, min(o + ivec2(i, j), mx), 0); acc += vec4(t.rgb * t.a, t.a); }
  out_c = acc.a > 0.0 ? vec4(acc.rgb / acc.a, acc.a / 4.0) : vec4(0.0);
}`;
const PLATE_PUSH_FS = HEAD + `uniform sampler2D u_base; uniform vec3 u_key; uniform vec2 u_coarse; uniform float u_top;
void main() {
  vec4 f = texelFetch(u_tex, ivec2(gl_FragCoord.xy), 0);
  if (u_top > 0.5) { out_c = vec4(mix(u_key, f.rgb, clamp(f.a * 16.0, 0.0, 1.0)), 1.0); return; }
  vec3 cc = texture(u_base, gl_FragCoord.xy * 0.5 / u_coarse).rgb;
  out_c = vec4(mix(cc, f.rgb, clamp(f.a * 2.5, 0.0, 1.0)), 1.0);
}`;
// Shape masks live in the layer's own (source) space, so they move, scale and turn with it.
const SMASK = `uniform sampler2D u_smask; uniform float u_hasSMask; float smaskAt(vec2 s) { return u_hasSMask > 0.5 ? texture(u_smask, s).a : 1.0; }`;
const PLACE_FS = HEAD + SMASK + `uniform vec4 u_crop; void main() { vec2 uv = v_uv; vec2 s = u_crop.xy + uv * u_crop.zw; vec4 c = texture(u_tex, s); c.a *= smaskAt(s); out_c = c; }`;
// Motion blur: the layer drawn at several moments inside the shutter time and averaged (premultiplied, so edges stay clean).
const MBLUR_FS = HEAD + SMASK + `uniform vec4 u_crop; uniform mat3 u_inv[32]; uniform int u_n;
void main() {
  vec4 acc = vec4(0.0);
  for (int i = 0; i < 32; i++) {
    if (i >= u_n) break;
    vec3 q = u_inv[i] * vec3(v_uv, 1.0); if (q.z <= 0.0) continue; vec2 s = q.xy / q.z;
    if (s.x < 0.0 || s.y < 0.0 || s.x > 1.0 || s.y > 1.0) continue;
    vec2 src = u_crop.xy + s * u_crop.zw; vec4 c = texture(u_tex, src); c.a *= smaskAt(src);
    acc += vec4(c.rgb * c.a, c.a);
  }
  acc /= float(max(u_n, 1));
  out_c = acc.a > 1e-5 ? vec4(acc.rgb / acc.a, acc.a) : vec4(0.0);
}`;
const GRADE_FS = HEAD + `
uniform float exposure, contrast, highlights, shadows, whites, blacks, temperature, tint, vibrance, saturation, hue, fade, vignette, grain, clarity, sharpen;
uniform vec3 sTint, hTint; uniform float sAmt, hAmt;
float sm(float a, float b, float x) { float t = clamp((x - a) / (b - a), 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }
void main() {
  vec2 uv = v_uv; vec4 c = texture(u_tex, uv); if (c.a <= 0.0) { out_c = c; return; }
  vec3 col = c.rgb;
  if (clarity != 0.0 || sharpen != 0.0) {
    vec2 px = 1.0 / res; vec3 b1 = vec3(0.0); vec3 b2 = vec3(0.0);
    for (int i = -2; i <= 2; i++) for (int j = -2; j <= 2; j++) { b1 += texture(u_tex, uv + vec2(float(i), float(j)) * px * 6.0).rgb; }
    b1 /= 25.0;
    b2 = (texture(u_tex, uv + vec2(px.x, 0.0)).rgb + texture(u_tex, uv - vec2(px.x, 0.0)).rgb + texture(u_tex, uv + vec2(0.0, px.y)).rgb + texture(u_tex, uv - vec2(0.0, px.y)).rgb) * 0.25;
    float L0 = dot(col, vec3(0.2126, 0.7152, 0.0722));
    col += (col - b1) * clarity / 100.0 * 1.2 * (1.0 - abs(L0 - 0.5) * 1.2) + (col - b2) * sharpen / 45.0;
  }
  col *= exp2(exposure);
  col.r *= 1.0 + temperature / 100.0 * 0.18; col.b *= 1.0 - temperature / 100.0 * 0.18; col.g *= 1.0 - tint / 100.0 * 0.14;
  float bp = -blacks / 100.0 * 0.1; float wp = 1.0 - whites / 100.0 * 0.12; col = (col - bp) / (wp - bp);
  float L = dot(col, vec3(0.2126, 0.7152, 0.0722));
  float L2 = L + shadows / 100.0 * 0.38 * sm(0.6, 0.0, L) * (1.0 - L) + highlights / 100.0 * 0.38 * sm(0.35, 1.0, L) * L;
  col = L > 1e-4 ? col * (L2 / L) : col + L2; L = L2;
  float k = contrast / 100.0; float cK = k >= 0.0 ? 1.0 + k * 1.2 : 1.0 + k * 0.85; col = (col - 0.5) * cK + 0.5; L = dot(col, vec3(0.2126, 0.7152, 0.0722));
  float mx = max(col.r, max(col.g, col.b)), mn = min(col.r, min(col.g, col.b));
  float vib = vibrance / 100.0; float f = 1.0 + saturation / 100.0 + vib * (1.0 - min(1.0, (mx - mn) * 1.6)) * (vib > 0.0 ? 1.1 : 1.0); col = L + (col - L) * f;
  if (hue != 0.0) { float a = radians(hue); float Y = dot(col, vec3(0.299,0.587,0.114)); float I = dot(col, vec3(0.596,-0.274,-0.322)); float Q = dot(col, vec3(0.211,-0.523,0.312)); float I2 = I*cos(a) - Q*sin(a); float Q2 = I*sin(a) + Q*cos(a); col = vec3(Y + 0.956*I2 + 0.621*Q2, Y - 0.272*I2 - 0.647*Q2, Y - 1.106*I2 + 1.703*Q2); }
  col += (sTint - 0.5) * sAmt * (1.0 - L) * (1.0 - L) + (hTint - 0.5) * hAmt * L * L;
  float fd = fade / 100.0; col = col * (1.0 - fd * 0.22) + vec3(fd * 0.1, fd * 0.1, fd * 0.11);
  if (vignette != 0.0) { float d = length((uv - 0.5) * vec2(1.0, res.y / res.x) * 1.414); float v = sm(0.35, 1.05, d) * vignette / 100.0; col *= 1.0 - v * 0.75; }
  if (grain > 0.0) { float n = rand(uv * res + fract(time * 13.1)) - 0.5; col += n * grain / 100.0 * 0.14 * (1.2 - abs(L - 0.5)); }
  out_c = vec4(clamp(col, 0.0, 1.0), c.a);
}`;
const PRO_FS = HEAD + PRO_GLSL + `
void main() { vec4 c = texture(u_tex, v_uv); if (c.a <= 0.0) { out_c = c; return; } out_c = vec4(proGrade(c.rgb), c.a); }`;
const COMP_FS = HEAD + `
uniform sampler2D u_base; uniform float u_opacity; uniform int u_blend; uniform int u_trans; uniform float u_p; uniform vec2 u_tdir;
float lum(vec3 c) { return dot(c, vec3(0.3, 0.59, 0.11)); }
vec3 clipColor(vec3 c) { float L = lum(c); float n = min(c.r, min(c.g, c.b)), x = max(c.r, max(c.g, c.b)); if (n < 0.0) c = L + (c - L) * L / max(L - n, 1e-5); if (x > 1.0) c = L + (c - L) * (1.0 - L) / max(x - L, 1e-5); return c; }
vec3 setLum(vec3 c, float l) { return clipColor(c + (l - lum(c))); }
float satOf(vec3 c) { return max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b)); }
vec3 setSat(vec3 c, float s) { float mx = max(c.r, max(c.g, c.b)), mn = min(c.r, min(c.g, c.b)); return mx > mn ? (c - mn) * s / (mx - mn) : vec3(0.0); }
vec3 dodge(vec3 b, vec3 l) { return vec3(b.r <= 0.0 ? 0.0 : l.r >= 1.0 ? 1.0 : min(1.0, b.r / (1.0 - l.r)), b.g <= 0.0 ? 0.0 : l.g >= 1.0 ? 1.0 : min(1.0, b.g / (1.0 - l.g)), b.b <= 0.0 ? 0.0 : l.b >= 1.0 ? 1.0 : min(1.0, b.b / (1.0 - l.b))); }
vec3 burn(vec3 b, vec3 l) { return vec3(b.r >= 1.0 ? 1.0 : l.r <= 0.0 ? 0.0 : 1.0 - min(1.0, (1.0 - b.r) / l.r), b.g >= 1.0 ? 1.0 : l.g <= 0.0 ? 0.0 : 1.0 - min(1.0, (1.0 - b.g) / l.g), b.b >= 1.0 ? 1.0 : l.b <= 0.0 ? 0.0 : 1.0 - min(1.0, (1.0 - b.b) / l.b)); }
vec3 softD(vec3 b) { return mix(sqrt(b), ((16.0 * b - 12.0) * b + 4.0) * b, step(b, vec3(0.25))); }
vec3 blendf(vec3 b, vec3 l) {
  if (u_blend == 1) return min(b + l, 1.0);
  if (u_blend == 2) return b * l;
  if (u_blend == 3) return 1.0 - (1.0 - b) * (1.0 - l);
  if (u_blend == 4) return mix(2.0 * b * l, 1.0 - 2.0 * (1.0 - b) * (1.0 - l), step(0.5, b));
  if (u_blend == 5) return max(b, l);
  if (u_blend == 6) return min(b, l);
  if (u_blend == 7) return abs(b - l);
  if (u_blend == 8) return mix(b - (1.0 - 2.0 * l) * b * (1.0 - b), b + (2.0 * l - 1.0) * (softD(b) - b), step(0.5, l)); // soft light
  if (u_blend == 9) return mix(2.0 * b * l, 1.0 - 2.0 * (1.0 - b) * (1.0 - l), step(0.5, l));                           // hard light
  if (u_blend == 10) return dodge(b, l);
  if (u_blend == 11) return burn(b, l);
  if (u_blend == 12) return max(b + l - 1.0, 0.0);                                                                       // linear burn
  if (u_blend == 13) return mix(burn(b, 2.0 * l), dodge(b, 2.0 * (l - 0.5)), step(0.5, l));                             // vivid light
  if (u_blend == 14) return clamp(b + 2.0 * l - 1.0, 0.0, 1.0);                                                          // linear light
  if (u_blend == 15) return mix(min(b, 2.0 * l), max(b, 2.0 * l - 1.0), step(0.5, l));                                 // pin light
  if (u_blend == 16) return b + l - 2.0 * b * l;                                                                         // exclusion
  if (u_blend == 17) return max(b - l, 0.0);                                                                             // subtract
  if (u_blend == 18) return vec3(l.r <= 0.0 ? 1.0 : min(1.0, b.r / l.r), l.g <= 0.0 ? 1.0 : min(1.0, b.g / l.g), l.b <= 0.0 ? 1.0 : min(1.0, b.b / l.b)); // divide
  if (u_blend == 19) return setLum(setSat(l, satOf(b)), lum(b));                                                         // hue
  if (u_blend == 20) return setLum(setSat(b, satOf(l)), lum(b));                                                         // saturation
  if (u_blend == 21) return setLum(l, lum(b));                                                                           // color
  if (u_blend == 22) return setLum(b, lum(l));                                                                           // luminosity
  return l;
}
void main() {
  vec2 uv = v_uv; vec4 b = texture(u_base, uv); vec4 l = texture(u_tex, uv);
  float a = l.a * u_opacity;
  if (u_trans == 1) a *= u_p;                                                       // fade / dissolve
  else if (u_trans == 2) { float e = dot(uv - 0.5, u_tdir) + 0.5; a *= smoothstep(e - 0.03, e + 0.03, u_p * 1.06 - 0.03); } // wipe
  else if (u_trans == 3) { float r = length((uv - 0.5) * vec2(res.x / res.y, 1.0)); a *= smoothstep(r - 0.02, r + 0.02, u_p * 1.2); } // circle
  else if (u_trans == 4) { if (u_p < 0.5) { b.rgb *= 1.0 - u_p * 2.0; a = 0.0; } else { b.rgb *= 0.0; a *= (u_p - 0.5) * 2.0; } } // dip to black
  else if (u_trans == 5) { float n = rand(floor(uv * res / 6.0)); a *= step(n, u_p); } // pixel dissolve
  vec3 col = mix(b.rgb, blendf(b.rgb, l.rgb), a);
  out_c = vec4(col, max(b.a, a));
}`;
const TRANS = { none: 0, fade: 1, dissolve: 1, wipe: 2, 'wipe-left': 2, 'wipe-right': 2, 'wipe-up': 2, 'wipe-down': 2, circle: 3, dip: 4, pixel: 5, slide: 1, 'slide-left': 1, 'slide-right': 1, 'slide-up': 1, zoom: 1, push: 0 };
const BLEND = { normal: 0, add: 1, multiply: 2, screen: 3, overlay: 4, lighten: 5, darken: 6, difference: 7, softlight: 8, hardlight: 9, colordodge: 10, colorburn: 11, linearburn: 12, vividlight: 13, linearlight: 14, pinlight: 15, exclusion: 16, subtract: 17, divide: 18, hue: 19, saturation: 20, color: 21, luminosity: 22 };
/** Blend modes in the order the menus show them, grouped like other editors. */
export const BLEND_MODES = [
  ['normal', 'Normal'], ['darken', 'Darken'], ['multiply', 'Multiply'], ['colorburn', 'Color burn'], ['linearburn', 'Linear burn'],
  ['lighten', 'Lighten'], ['screen', 'Screen'], ['colordodge', 'Color dodge'], ['add', 'Add (linear dodge)'],
  ['overlay', 'Overlay'], ['softlight', 'Soft light'], ['hardlight', 'Hard light'], ['vividlight', 'Vivid light'], ['linearlight', 'Linear light'], ['pinlight', 'Pin light'],
  ['difference', 'Difference'], ['exclusion', 'Exclusion'], ['subtract', 'Subtract'], ['divide', 'Divide'],
  ['hue', 'Hue'], ['saturation', 'Saturation'], ['color', 'Color'], ['luminosity', 'Luminosity'],
];

export class Compositor {
  constructor(canvas, w, h) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, premultipliedAlpha: false, preserveDrawingBuffer: true });
    if (!gl) throw new Error('This computer’s graphics do not support WebGL2, which Enterprise Video needs.');
    this.gl = gl; this.programs = new Map(); this.texCache = new WeakMap(); this.keyTex = new Map();
    this.canFloat = !!gl.getExtension('EXT_color_buffer_float'); this.float = false; // 16-bit float color between passes
    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1, 1]), gl.STATIC_DRAW);
    this.vao = gl.createVertexArray(); gl.bindVertexArray(this.vao); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.blank = this.makeTex(1, 1, new Uint8Array([0, 0, 0, 0]));
    this.setSize(w, h);
  }
  setSize(w, h, vw, vh) {
    const gl = this.gl; this.w = Math.max(2, Math.round(w)); this.h = Math.max(2, Math.round(h)); this.vw = vw || this.w; this.vh = vh || this.h;
    this.canvas.width = this.w; this.canvas.height = this.h;
    for (const f of this.fbos || []) { gl.deleteFramebuffer(f.fb); gl.deleteTexture(f.tex); }
    this.float = this.canFloat && this.w * this.h <= FLOAT_MAX_PX;
    this.fbos = [0, 1, 2, 3].map(() => this.makeFbo(this.w, this.h));
    if (this.fbos.some((f) => f.float !== this.float)) { for (const f of this.fbos) { gl.deleteFramebuffer(f.fb); gl.deleteTexture(f.tex); } this.fbos = [0, 1, 2, 3].map(() => this.makeFbo(this.w, this.h)); }
    for (const l of this.plateLv || []) for (const f of [l.P, l.Q]) { gl.deleteFramebuffer(f.fb); gl.deleteTexture(f.tex); }
    this.plateLv = null;
  }
  makeTex(w, h, data) {
    const gl = this.gl; const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, data || null); return t;
  }
  /** A render target: 16-bit float when this.float (falling back to 8 bits for good if the graphics refuse it). */
  makeFbo(w, h) {
    const gl = this.gl; let tex;
    if (this.float) {
      tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
    } else tex = this.makeTex(w, h);
    const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    if (this.float && gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) { gl.deleteFramebuffer(fb); gl.deleteTexture(tex); this.float = this.canFloat = false; return this.makeFbo(w, h); }
    return { fb, tex, float: this.float };
  }
  /** Bits of color between passes: 16 (floating point) or 8. */
  get depth() { return this.float ? 16 : 8; }
  program(key, fsSrc) {
    if (this.programs.has(key)) return this.programs.get(key);
    const gl = this.gl; const mk = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('Shader error (' + key + '): ' + gl.getShaderInfoLog(s)); return s; };
    const p = gl.createProgram(); gl.attachShader(p, mk(gl.VERTEX_SHADER, VS)); gl.attachShader(p, mk(gl.FRAGMENT_SHADER, finishPass(fsSrc))); gl.bindAttribLocation(p, 0, 'a_pos'); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('Link error: ' + gl.getProgramInfoLog(p));
    const info = { p, u: new Map() }; this.programs.set(key, info); return info;
  }
  use(info) { this.gl.useProgram(info.p); this.cur = info; }
  u(name) { let l = this.cur.u.get(name); if (l === undefined) { l = this.gl.getUniformLocation(this.cur.p, name); this.cur.u.set(name, l); } return l; }
  set1(n, v) { const l = this.u(n); if (l) this.gl.uniform1f(l, v); }
  seti(n, v) { const l = this.u(n); if (l) this.gl.uniform1i(l, v); }
  set2(n, a, b) { const l = this.u(n); if (l) this.gl.uniform2f(l, a, b); }
  set3(n, a, b, c) { const l = this.u(n); if (l) this.gl.uniform3f(l, a, b, c); }
  set4(n, a, b, c, d) { const l = this.u(n); if (l) this.gl.uniform4f(l, a, b, c, d); }
  setM(n, m) { const l = this.u(n); if (l) this.gl.uniformMatrix3fv(l, false, m); }
  common(time) { this.set2('res', this.vw, this.vh); this.set1('time', time); this.setM('u_m', FULL); this.seti('u_tex', 0); this.seti('u_mask', 2); this.seti('u_base', 1); }

  /** Upload a source (video/image/canvas/bitmap) and return its texture. */
  texFor(src, key, dynamic) {
    const gl = this.gl; let rec = typeof src === 'object' ? this.texCache.get(src) : null;
    if (!rec) { rec = { tex: this.makeTex(1, 1), uploaded: -1 }; if (typeof src === 'object') this.texCache.set(src, rec); }
    const version = src._version ?? 0;
    if (dynamic || rec.uploaded !== version) {
      gl.bindTexture(gl.TEXTURE_2D, rec.tex); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src); rec.uploaded = version; } catch { /* not ready */ }
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    }
    return rec.tex;
  }
  drawTo(fbo, tex) { const gl = this.gl; gl.bindFramebuffer(gl.FRAMEBUFFER, fbo ? fbo.fb : null); gl.viewport(0, 0, this.w, this.h); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex); gl.drawArrays(gl.TRIANGLES, 0, 6); }

  /**
   * layers: [{source, sw, sh, dynamic, transform:{x,y,scale,rotation,opacity,flipH}, fit, crop:{l,r,t,b}, grade, effects:[{id, params}],
   *           blend, transition:{type, p}, mask:{tex, cell:[x,y,w,h]} }]
   */
  render(time, layers, { background = [0, 0, 0] } = {}) {
    const gl = this.gl; gl.bindVertexArray(this.vao); gl.disable(gl.BLEND);
    let A = this.fbos[0], B = this.fbos[1];
    gl.bindFramebuffer(gl.FRAMEBUFFER, A.fb); gl.viewport(0, 0, this.w, this.h); gl.clearColor(background[0], background[1], background[2], 1); gl.clear(gl.COLOR_BUFFER_BIT);
    for (const L of layers) {
      if (!L.source) continue;
      let L1 = this.fbos[2], L2 = this.fbos[3];
      // 1) place
      const tex = this.texFor(L.source, L.key, L.dynamic);
      const { m, inv } = placeMatrix(L, this.vw, this.vh);
      gl.bindFramebuffer(gl.FRAMEBUFFER, L1.fb); gl.viewport(0, 0, this.w, this.h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      const blur = L.mblur?.length > 1;
      this.use(blur ? this.program('mblur', MBLUR_FS) : this.program('place', PLACE_FS)); this.common(time);
      const cr = L.crop || {}; const cl = (cr.l || 0) / 100, crr = (cr.r || 0) / 100, ct = (cr.t || 0) / 100, cb = (cr.b || 0) / 100;
      this.set4('u_crop', L.transform?.flipH ? 1 - cl : cl, cb, (1 - cl - crr) * (L.transform?.flipH ? -1 : 1), 1 - ct - cb);
      if (L.smask) { gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D, this.texFor(L.smask, L.key + ':smask')); gl.activeTexture(gl.TEXTURE0); }
      this.seti('u_smask', 5); this.set1('u_hasSMask', L.smask ? 1 : 0);
      if (blur) { // each sample's own placement; the pass covers the whole frame
        const n = Math.min(32, L.mblur.length); const arr = new Float32Array(9 * n);
        for (let i = 0; i < n; i++) arr.set(placeMatrix({ ...L, transform: L.mblur[i] }, this.vw, this.vh).inv, i * 9);
        const loc = this.u('u_inv'); if (loc) gl.uniformMatrix3fv(loc, false, arr); this.seti('u_n', n);
      } else this.setM('u_m', m);
      this.drawTo(L1, tex);
      // 2) grade
      if (L.grade && !isNeutralGrade(L.grade)) { this.use(this.program('grade', GRADE_FS)); this.common(time); this.setGrade(L.grade); this.drawTo(L2, L1.tex); [L1, L2] = [L2, L1]; }
      // 2b) pro color: wheels, curves, color mixer, LUT
      if (L.pro && !isNeutralPro(L.pro)) { this.use(this.program('pro', PRO_FS)); this.common(time); (this.pro ||= new ProGPU(this)).apply(L.pro, this.project, this.onAsync); this.drawTo(L2, L1.tex); [L1, L2] = [L2, L1]; }
      // 3) effects
      if (L.mask) { gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, L.mask.tex); }
      gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, A.tex); gl.activeTexture(gl.TEXTURE0); // what is underneath (light wrap)
      for (const e of L.effects || []) {
        const fx = effectById(e.id); if (!fx || e.enabled === false) continue;
        if (fx.needsMask && !L.mask) continue;
        const prog = this.program('fx:' + fx.id, HEAD + FX_HEAD + effectUniforms(fx) + (fx.head || '') + 'void main() { vec2 uv = v_uv;\n' + fx.glsl + '\n}');
        const val = (id) => e.params?.[id] ?? fx.params.find((p) => p.id === id)?.value;
        const plate = fx.plate && val('plate') ? this.buildPlate(L1.tex, val('key'), val('protect') && L.mask ? { cell: L.mask.cell, inv, invert: !!L.mask.invert } : null) : null;
        const passes = fx.twoPass ? [[1, 0], [0, 1]] : Array.from({ length: fx.passes || 1 }, () => [0, 0]);
        for (let pi = 0; pi < passes.length; pi++) {
          const [dx, dy] = passes[pi]; if (fx.skipPass?.(pi, { ...Object.fromEntries(fx.params.map((p) => [p.id, p.value])), ...e.params })) continue;
          this.use(prog); this.common(time); this.set2('u_dir', dx, dy); this.seti('u_pass', pi);
          this.seti('u_under', 3); this.set1('u_hasUnder', 1); this.seti('u_plate', 4); this.set1('u_hasPlate', plate ? 1 : 0);
          if (plate) { this.set2('u_plateScale', plate.sx, plate.sy); gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, plate.tex); gl.activeTexture(gl.TEXTURE0); }
          this.set1('u_hasMask', L.mask ? 1 : 0); this.set1('u_maskInv', L.mask?.invert ? 1 : 0); if (L.mask) { const c = L.mask.cell; this.set4('u_maskCell', c[0], c[1], c[2], c[3]); this.setM('u_srcFromFrame', inv); }
          for (const p of fx.params) {
            const v = e.params?.[p.id] ?? p.value;
            if (p.type === 'color') { const [r, g, b] = hexToRgb(v); this.set3('p_' + p.id, r / 255, g / 255, b / 255); }
            else this.set1('p_' + p.id, p.type === 'bool' ? (v ? 1 : 0) : +v);
          }
          this.drawTo(L2, L1.tex); [L1, L2] = [L2, L1];
        }
      }
      // 4) composite onto the frame
      this.use(this.program('comp', COMP_FS)); this.common(time);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, A.tex);
      const tr = L.transition; this.seti('u_trans', tr ? TRANS[tr.type] ?? 1 : 0); this.set1('u_p', tr ? tr.p : 1);
      const dirs = { wipe: [1, 0], 'wipe-left': [-1, 0], 'wipe-right': [1, 0], 'wipe-up': [0, 1], 'wipe-down': [0, -1] }; const d = dirs[tr?.type] || [1, 0]; this.set2('u_tdir', -d[0], -d[1]);
      this.set1('u_opacity', L.transform?.opacity ?? 1); this.seti('u_blend', BLEND[L.blend] || 0);
      this.drawTo(B, L1.tex); [A, B] = [B, A];
    }
    // the finished frame to the screen (and the export), dithered to 8 bits when the passes ran in 16
    this.use(this.program('present', PRESENT_FS)); this.common(time); this.set1('u_dither', this.float ? 1 : 0); this.drawTo(null, A.tex);
  }
  /** The clean plate for keying a layer (see PLATE_SEED_FS): { tex, sx, sy } (sx, sy: frame uv to plate uv). */
  buildPlate(src, keyHex, protect) { // protect: the AI-selected subject's mask placement, left out of the screen
    const gl = this.gl;
    if (!this.plateLv) {
      const lv = []; let w = Math.ceil(this.w / 4), h = Math.ceil(this.h / 4);
      for (;;) { lv.push({ w, h, P: this.makeFbo(w, h), Q: this.makeFbo(w, h) }); if (Math.max(w, h) <= 6) break; w = Math.ceil(w / 2); h = Math.ceil(h / 2); }
      this.plateLv = lv;
    }
    const lv = this.plateLv; const [kr, kg, kb] = hexToRgb(keyHex || '#22c34a').map((v) => v / 255);
    const pass = (fbo, w, h, tex) => { gl.bindFramebuffer(gl.FRAMEBUFFER, fbo.fb); gl.viewport(0, 0, w, h); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex); gl.drawArrays(gl.TRIANGLES, 0, 6); };
    this.use(this.program('plate-seed', PLATE_SEED_FS)); this.common(0); this.set3('u_key', kr, kg, kb); this.set2('u_size', this.w, this.h); this.set1('u_protect', protect ? 1 : 0); this.set1('u_hasMask', protect ? 1 : 0);
    if (protect) { const c = protect.cell; this.set4('u_maskCell', c[0], c[1], c[2], c[3]); this.setM('u_srcFromFrame', protect.inv); this.set1('u_maskInv', protect.invert ? 1 : 0); }
    pass(lv[0].P, lv[0].w, lv[0].h, src);
    this.use(this.program('plate-pull', PLATE_PULL_FS)); this.common(0);
    for (let i = 1; i < lv.length; i++) { this.set2('u_size', lv[i - 1].w, lv[i - 1].h); pass(lv[i].P, lv[i].w, lv[i].h, lv[i - 1].P.tex); }
    this.use(this.program('plate-push', PLATE_PUSH_FS)); this.common(0); this.set3('u_key', kr, kg, kb);
    for (let i = lv.length - 1; i >= 0; i--) {
      this.set1('u_top', i === lv.length - 1 ? 1 : 0);
      if (i < lv.length - 1) { this.set2('u_coarse', lv[i + 1].w, lv[i + 1].h); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, lv[i + 1].Q.tex); }
      pass(lv[i].Q, lv[i].w, lv[i].h, lv[i].P.tex);
    }
    gl.viewport(0, 0, this.w, this.h);
    return { tex: lv[0].Q.tex, sx: this.w / 4 / lv[0].w, sy: this.h / 4 / lv[0].h };
  }
  setGrade(g) {
    const p = { ...defaultAdjust(), ...g };
    for (const k of ['exposure', 'contrast', 'highlights', 'shadows', 'whites', 'blacks', 'temperature', 'tint', 'vibrance', 'saturation', 'hue', 'fade', 'vignette', 'grain', 'clarity', 'sharpen']) this.set1(k, +p[k] || 0);
    const hr = (h) => { h = ((h % 360) + 360) % 360 / 60; const x = 1 - Math.abs((h % 2) - 1); return h < 1 ? [1, x, 0] : h < 2 ? [x, 1, 0] : h < 3 ? [0, 1, x] : h < 4 ? [0, x, 1] : h < 5 ? [x, 0, 1] : [1, 0, x]; };
    this.set3('sTint', ...hr(p.shadowTint)); this.set3('hTint', ...hr(p.highlightTint)); this.set1('sAmt', p.shadowAmt / 100 * 0.35); this.set1('hAmt', p.highlightAmt / 100 * 0.35);
  }
  /** Read the current frame as a Blob (for "edit this frame in Photo" and thumbnails). */
  async snapshot(type = 'image/png') { return new Promise((r) => this.canvas.toBlob(r, type, 0.95)); }
  dispose() { const ext = this.gl.getExtension('WEBGL_lose_context'); ext?.loseContext(); }
}

const FULL = new Float32Array([2, 0, 0, 0, 2, 0, -1, -1, 1]);
function effectUniforms(fx) { return fx.params.map((p) => `uniform ${p.type === 'color' ? 'vec3' : 'float'} p_${p.id};\n`).join(''); }
function isNeutralGrade(g) { for (const k in g) { if (k === 'shadowTint' || k === 'highlightTint') continue; if (+g[k]) return false; } return true; }

/**
 * Matrix mapping the unit quad to clip space for a layer, plus the inverse (frame uv -> source uv).
 * Optional L.pre (in the layer's own quad space, e.g. stabilizing) and L.post (in frame pixels with y up, e.g.
 * following a tracked surface) are 3×3 column-major matrices; post may add perspective.
 */
export function placeMatrix(L, W, H) {
  const sw = L.sw || W, sh = L.sh || H; const t = L.transform || {};
  const cr = L.crop || {}; const cw = sw * (1 - ((cr.l || 0) + (cr.r || 0)) / 100), ch = sh * (1 - ((cr.t || 0) + (cr.b || 0)) / 100);
  let w = cw, hh = ch; const fit = L.fit || 'contain';
  if (fit === 'contain') { const s = Math.min(W / cw, H / ch); w = cw * s; hh = ch * s; }
  else if (fit === 'cover') { const s = Math.max(W / cw, H / ch); w = cw * s; hh = ch * s; }
  else if (fit === 'fill') { w = W; hh = H; }
  const sc = t.scale ?? 1; w *= sc; hh *= sc;
  const cx = W / 2 + (t.x || 0), cy = H / 2 - (t.y || 0); // y up in GL; user y is down
  const a = ((t.rotation || 0) * Math.PI) / 180, cos = Math.cos(-a), sin = Math.sin(-a);
  // quad (u,v) in [0,1] -> pixel: center + R * ((u-0.5)*w, (v-0.5)*hh)
  const m00 = cos * w, m01 = sin * w, m10 = -sin * hh, m11 = cos * hh;
  const tx = cx - 0.5 * (m00 + m10), ty = cy - 0.5 * (m01 + m11);
  let A = [m00, m01, 0, m10, m11, 0, tx, ty, 1]; // quad -> frame pixels (y up)
  if (L.pre) A = mul3(A, L.pre);
  if (L.post) A = mul3(L.post, A);
  const m = new Float32Array(mul3([2 / W, 0, 0, 0, 2 / H, 0, -1, -1, 1], A));
  const inv = new Float32Array(inv3(mul3([1 / W, 0, 0, 0, 1 / H, 0, 0, 0, 1], A)) || [1, 0, 0, 0, 1, 0, 0, 0, 1]);
  return { m, inv, A, rect: { cx, cy, w, h: hh, rot: t.rotation || 0 } };
}
