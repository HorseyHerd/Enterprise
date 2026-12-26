// Professional color for Enterprise Video and Effects: lift / gamma / gain / offset color wheels, curves, an
// 8-band color mixer and 3D LUTs (.cube files). Runs on the GPU after the basic color sliders, on clips and on
// adjustment clips. Curves and the color mixer use the same editors and math as Enterprise Photo.
import { h, clamp } from '../../core/dom.js';
import { slider, section, button, toast, iconBtn } from '../../core/ui.js';
import { HSL_GLSL, MIXER_GLSL, curvesTableF, defaultParams } from '../../vision/colorops.js';
import { adjEditor, ADJ_CSS } from '../photo/adjust-ui.js';
import { injectCSS } from '../../core/dom.js';

export const WHEELS = [
  { id: 'lift', name: 'Lift', tip: 'Shadows' }, { id: 'gamma', name: 'Gamma', tip: 'Midtones' },
  { id: 'gain', name: 'Gain', tip: 'Highlights' }, { id: 'offset', name: 'Offset', tip: 'Everything' },
];
const flat = () => [[0, 0], [255, 255]];
export const defaultPro = () => ({ lift: { x: 0, y: 0, m: 0 }, gamma: { x: 0, y: 0, m: 0 }, gain: { x: 0, y: 0, m: 0 }, offset: { x: 0, y: 0, m: 0 }, curves: null, hsl: null, lut: null });
const curvesFlat = (c) => !c || ['rgb', 'r', 'g', 'b'].every((k) => JSON.stringify(c[k] || flat()) === JSON.stringify(flat()));
const hslFlat = (p) => !p || ['hue', 'sat', 'lum'].every((k) => (p[k] || []).every((v) => !v));
const wheelFlat = (w) => !w || (!w.x && !w.y && !w.m);
export function isNeutralPro(p) { return !p || (WHEELS.every((w) => wheelFlat(p[w.id])) && curvesFlat(p.curves) && hslFlat(p.hsl) && !(p.lut?.assetId && (p.lut.amount ?? 100) > 0)); }

/** A wheel's position as an RGB push that keeps brightness (sums to zero), plus its master amount. */
export function wheelRGB(w) {
  const r = Math.min(1, Math.hypot(w?.x || 0, w?.y || 0)); if (!r && !w?.m) return [0, 0, 0, 0];
  const hue = Math.atan2(w.y || 0, w.x || 0); // 0 = red, counter-clockwise: yellow, green, cyan, blue, magenta
  const c = [0, 1, 2].map((i) => Math.cos(hue - (i * 2 * Math.PI) / 3)); // a hue as an RGB direction with zero sum
  return [c[0] * r, c[1] * r, c[2] * r, w.m || 0];
}

export const PRO_GLSL = `
uniform vec3 u_lift, u_gamma, u_gain, u_offset; uniform vec4 u_masters;
uniform sampler2D u_curve; uniform int u_useCurve; uniform int u_useHsl;
uniform highp sampler3D u_lut3; uniform float u_lutAmt; uniform float u_lutN;
uniform float hH[8]; uniform float hS[8]; uniform float hL[8];
float sm(float a, float b, float x) { float t = clamp((x - a) / (b - a), 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }
${HSL_GLSL}
${MIXER_GLSL}
const float CURVE_N = 1024.0;
vec3 curveAt(vec3 c) {
  vec3 x = (clamp(c, 0.0, 1.0) * (CURVE_N - 1.0) + 0.5) / CURVE_N;
  return vec3(texture(u_curve, vec2(x.r, 0.5)).r, texture(u_curve, vec2(x.g, 0.5)).g, texture(u_curve, vec2(x.b, 0.5)).b);
}
vec3 proGrade(vec3 col) {
  // offset, gain, lift (shadows move most, white stays), gamma (midtones)
  col += u_offset * 0.12 + u_masters.w * 0.2;
  col *= 1.0 + u_gain * 0.3 + u_masters.z * 0.5;
  vec3 lf = u_lift * 0.2 + u_masters.x * 0.25; col = col + lf * (1.0 - clamp(col, 0.0, 1.0));
  vec3 gm = u_gamma * 0.35 + u_masters.y * 0.55; col = pow(max(col, 0.0), exp(-gm));
  col = clamp(col, 0.0, 1.0);
  if (u_useCurve == 1) col = curveAt(col);
  if (u_useHsl == 1) col = mixer(col);
  if (u_lutAmt > 0.0) { vec3 s = (col * (u_lutN - 1.0) + 0.5) / u_lutN; col = mix(col, texture(u_lut3, s).rgb, u_lutAmt); }
  return col;
}`;

/* ---------- .cube LUT files ---------- */
/** Parse an Adobe / Resolve .cube 3D LUT into { size, data: Uint8Array (RGBA, red fastest), title }. */
export function parseCube(text) {
  let size = 0, title = '', min = [0, 0, 0], max = [1, 1, 1]; const vals = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim(); if (!line || line[0] === '#') continue;
    const up = line.toUpperCase();
    if (up.startsWith('TITLE')) { title = line.replace(/^TITLE\s*/i, '').replace(/^"|"$/g, ''); continue; }
    if (up.startsWith('LUT_3D_SIZE')) { size = parseInt(line.split(/\s+/)[1], 10); continue; }
    if (up.startsWith('LUT_1D_SIZE')) throw new Error('This is a 1D LUT. Enterprise reads 3D LUTs (.cube with LUT_3D_SIZE).');
    if (up.startsWith('DOMAIN_MIN')) { min = line.split(/\s+/).slice(1, 4).map(Number); continue; }
    if (up.startsWith('DOMAIN_MAX')) { max = line.split(/\s+/).slice(1, 4).map(Number); continue; }
    if (/^[A-Z_]/.test(up)) continue; // other keywords
    const p = line.split(/\s+/).map(Number); if (p.length >= 3 && p.every((v) => isFinite(v))) vals.push(p[0], p[1], p[2]);
  }
  if (!(size >= 2 && size <= 129)) throw new Error('No LUT_3D_SIZE in this file.');
  if (vals.length < size * size * size * 3) throw new Error(`The file has ${vals.length / 3} colors; a ${size}³ LUT needs ${size ** 3}.`);
  const n = size ** 3; const data = new Uint8Array(n * 4), fdata = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) { for (let c = 0; c < 3; c++) { const v = clamp((vals[i * 3 + c] - min[c]) / ((max[c] - min[c]) || 1), 0, 1); fdata[i * 4 + c] = v; data[i * 4 + c] = Math.round(v * 255); } data[i * 4 + 3] = 255; fdata[i * 4 + 3] = 1; }
  return { size, data, fdata, title };
}

/* ---------- GPU state (textures cached per curve and per LUT file) ---------- */
export class ProGPU {
  constructor(comp) { this.comp = comp; this.curves = new Map(); this.luts = new Map(); this.pending = new Map(); }
  curveTex(curves) {
    const key = JSON.stringify(curves); let t = this.curves.get(key);
    if (!t) {
      const gl = this.comp.gl; t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, 1024, 1, 0, gl.RGBA, gl.FLOAT, curvesTableF(curves, 1024)); // float: smooth in 16-bit color
      if (this.curves.size > 32) { for (const v of this.curves.values()) gl.deleteTexture(v); this.curves.clear(); }
      this.curves.set(key, t);
    }
    return t;
  }
  /** The 3D texture of a LUT asset, or null while it loads (onReady is called when it arrives). */
  lutTex(project, assetId, onReady) {
    const rec = this.luts.get(assetId); if (rec) return rec;
    this.load(project, assetId).then(() => onReady?.());
    return null;
  }
  load(project, assetId) {
    if (this.luts.has(assetId)) return Promise.resolve();
    if (!this.pending.has(assetId)) {
      this.pending.set(assetId, project.assets.blob(assetId).then((b) => b?.text()).then((txt) => {
        const cube = parseCube(txt || ''); const gl = this.comp.gl; const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_3D, t);
        for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_3D, k, v);
        gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA16F, cube.size, cube.size, cube.size, 0, gl.RGBA, gl.FLOAT, cube.fdata); // the file's full precision
        this.luts.set(assetId, { tex: t, size: cube.size });
      }).catch((e) => { console.warn('LUT', e); this.luts.set(assetId, { tex: null, size: 0 }); }).finally(() => this.pending.delete(assetId)));
    }
    return this.pending.get(assetId);
  }
  /** Load every LUT the sequence uses (before an export, so the first frames have them too). */
  preload(project, seq) { return Promise.all(seq.clips.map((c) => c.colorPro?.lut?.assetId).filter(Boolean).map((id) => this.load(project, id))); }
  /** Set the uniforms and textures for one layer's pro grade (the program is in use). */
  apply(p, project, onReady) {
    const c = this.comp, gl = c.gl; const m = [];
    for (const w of WHEELS) { const v = wheelRGB(p[w.id]); c.set3('u_' + w.id, v[0], v[1], v[2]); m.push(v[3]); }
    c.set4('u_masters', m[0], m[1], m[2], m[3]);
    const useCurve = !curvesFlat(p.curves); c.seti('u_useCurve', useCurve ? 1 : 0); c.seti('u_curve', 3);
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, useCurve ? this.curveTex(p.curves) : c.blank);
    const useHsl = !hslFlat(p.hsl); c.seti('u_useHsl', useHsl ? 1 : 0);
    if (useHsl) for (const [u, k] of [['hH', 'hue'], ['hS', 'sat'], ['hL', 'lum']]) { const l = c.u(u); if (l) gl.uniform1fv(l, new Float32Array(p.hsl[k] || Array(8).fill(0))); }
    const lut = p.lut?.assetId && (p.lut.amount ?? 100) > 0 ? this.lutTex(project, p.lut.assetId, onReady) : null;
    c.seti('u_lut3', 4); gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_3D, lut?.tex || this.blank3());
    c.set1('u_lutAmt', lut?.tex ? (p.lut.amount ?? 100) / 100 : 0); c.set1('u_lutN', lut?.size || 2);
    gl.activeTexture(gl.TEXTURE0);
  }
  blank3() {
    if (this._b3) return this._b3; const gl = this.comp.gl; const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_3D, t);
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA8, 1, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255])); return (this._b3 = t);
  }
}

/* ---------- Inspector UI ---------- */
/** One color wheel: drag the dot to push a color into its range, the slider below for brightness. Double-click resets. */
function wheel(def, value, onInput, onCommit) {
  const v = { x: 0, y: 0, m: 0, ...(value || {}) };
  const S = 96; const cv = h('canvas.cp-wheel', { width: S * 2, height: S * 2, title: `${def.name} (${def.tip}): drag to tint, double-click to reset` });
  const draw = () => {
    const x = cv.getContext('2d'); const R = S - 6; x.clearRect(0, 0, S * 2, S * 2);
    const g = x.createConicGradient(0, S, S); for (let i = 0; i <= 12; i++) { const f = i / 12; g.addColorStop(f, `hsl(${(360 - f * 360) % 360} 70% 50%)`); }
    x.fillStyle = g; x.beginPath(); x.arc(S, S, R, 0, Math.PI * 2); x.fill();
    const rg = x.createRadialGradient(S, S, 0, S, S, R); rg.addColorStop(0, 'rgba(40,42,48,1)'); rg.addColorStop(0.75, 'rgba(40,42,48,.35)'); rg.addColorStop(1, 'rgba(40,42,48,0)');
    x.fillStyle = rg; x.beginPath(); x.arc(S, S, R, 0, Math.PI * 2); x.fill();
    x.strokeStyle = 'rgba(255,255,255,.25)'; x.lineWidth = 2; x.beginPath(); x.moveTo(S - 10, S); x.lineTo(S + 10, S); x.moveTo(S, S - 10); x.lineTo(S, S + 10); x.stroke();
    const px = S + v.x * R, py = S - v.y * R; x.fillStyle = '#fff'; x.strokeStyle = '#000'; x.lineWidth = 3; x.beginPath(); x.arc(px, py, 9, 0, Math.PI * 2); x.fill(); x.stroke();
  };
  const at = (e) => { const r = cv.getBoundingClientRect(); let X = ((e.clientX - r.left) / r.width) * 2 - 1, Y = 1 - ((e.clientY - r.top) / r.height) * 2; const k = Math.hypot(X, Y) * (S / (S - 6)); if (k > 1) { X /= k; Y /= k; } else { X *= S / (S - 6); Y *= S / (S - 6); } return { X, Y }; };
  let drag = null;
  cv.addEventListener('pointerdown', (e) => { cv.setPointerCapture(e.pointerId); const p = at(e); drag = { fine: e.shiftKey, sx: p.X, sy: p.Y, ox: v.x, oy: v.y }; });
  cv.addEventListener('pointermove', (e) => { if (!drag) return; const p = at(e); const k = e.shiftKey ? 0.25 : 1; v.x = drag.ox + (p.X - drag.sx) * k; v.y = drag.oy + (p.Y - drag.sy) * k; const r = Math.hypot(v.x, v.y); if (r > 1) { v.x /= r; v.y /= r; } draw(); onInput({ ...v }); });
  cv.addEventListener('pointerup', () => { if (!drag) return; drag = null; onCommit({ ...v }, def.name); });
  cv.addEventListener('dblclick', () => { v.x = 0; v.y = 0; v.m = 0; m.set(0); draw(); onInput({ ...v }); onCommit({ ...v }, 'Reset ' + def.name); });
  const m = slider({ min: -100, max: 100, value: Math.round(v.m * 100), reset: 0, format: (n) => (n > 0 ? '+' : '') + n, onInput: (n) => { v.m = n / 100; onInput({ ...v }); }, onChange: () => onCommit({ ...v }, def.name), cls: 'cp-master' });
  draw();
  return h('div.cp-wheel-box', h('div.cp-wheel-name', def.name, h('span', def.tip)), cv, m.el);
}

/**
 * The "Pro color" section for a clip or adjustment clip: color wheels, curves, color mixer and LUT.
 * E: editor API; c: the clip. Every change can be undone.
 */
export function proColorSection(E, c) {
  injectCSS('adjust-ui', ADJ_CSS); injectCSS('color-pro', CP_CSS);
  const get = () => ({ ...defaultPro(), ...(c.colorPro || {}) });
  // Dragging changes the picture live; one undo step is recorded when the drag starts, and the change is
  // announced when it ends (without rebuilding these controls).
  let open = false;
  const target = () => { const cl = E.seq.clips.find((x) => x.id === c.id); if (cl) cl.colorPro = { ...defaultPro(), ...(cl.colorPro || {}) }; return cl; };
  const live = (fn) => { const cl = target(); if (!cl) return; if (!open) { E.seqCtx.history.checkpoint('Color', { merge: false }); open = true; } fn(cl.colorPro); E.engine.requestRender(); };
  const commit = (label, fn) => { const cl = target(); if (!cl) return; if (!open) E.seqCtx.history.checkpoint(label, { merge: false }); open = false; fn(cl.colorPro); E.seqCtx.changed(label, { soft: true }); };
  const edit = (label, fn) => E.edit(label, (s) => { const cl = s.clips.find((x) => x.id === c.id); if (!cl) return; cl.colorPro = { ...defaultPro(), ...(cl.colorPro || {}) }; fn(cl.colorPro); });
  const p = get();
  const wheels = h('div.cp-wheels', WHEELS.map((w) => wheel(w, p[w.id], (v) => live((cp) => { cp[w.id] = v; }), (v, label) => commit(label, (cp) => { cp[w.id] = v; }))));
  const resetWheels = button({ label: 'Reset wheels', size: 'sm', variant: 'ghost', onClick: () => edit('Reset wheels', (cp) => { for (const w of WHEELS) cp[w.id] = { x: 0, y: 0, m: 0 }; }) });
  const curves = adjEditor('curves', p.curves || defaultParams('curves'), { onInput: (q) => live((cp) => { cp.curves = q; }), onCommit: (q, label) => commit(label || 'Curves', (cp) => { cp.curves = q; }) });
  const mixer = adjEditor('hsl', p.hsl || defaultParams('hsl'), { onInput: (q) => live((cp) => { cp.hsl = q; }), onCommit: (q, label) => commit(label || 'Color mixer', (cp) => { cp.hsl = q; }) });
  // LUT
  const lut = p.lut; const lutName = lut?.assetId ? (E.ctx.project.assets.get(lut.assetId)?.name || 'LUT') : null;
  const fileIn = h('input', { type: 'file', accept: '.cube', style: { display: 'none' }, onchange: async () => {
    const f = fileIn.files[0]; fileIn.value = ''; if (!f) return;
    try { const cube = parseCube(await f.text()); const a = await E.ctx.project.assets.add(f, { name: f.name, type: 'lut', internal: true }); edit('Add LUT', (cp) => { cp.lut = { assetId: a.id, amount: 100 }; }); toast(`LUT loaded: ${cube.title || f.name} (${cube.size}³)`, { kind: 'ok' }); }
    catch (e) { toast('Could not read this LUT: ' + e.message, { kind: 'error', ms: 6000 }); }
  } });
  const lutBody = h('div.stack',
    h('div.small.muted', 'A LUT is a ready-made color look from a camera maker or colorist (.cube file). Apply it after your own adjustments.'),
    h('div.row', button({ icon: 'upload', label: lutName ? 'Replace LUT…' : 'Load .cube LUT…', size: 'sm', onClick: () => fileIn.click() }), lutName ? h('span.cp-lut-name', { title: lutName }, lutName) : null, lutName ? iconBtn('x', 'Remove LUT', () => edit('Remove LUT', (cp) => { cp.lut = null; }), { size: 'sm' }) : null),
    lutName ? slider({ label: 'Strength', min: 0, max: 100, value: lut.amount ?? 100, unit: '%', reset: 100, onInput: (v) => live((cp) => { cp.lut = { ...cp.lut, amount: v }; }), onChange: (v) => commit('LUT strength', (cp) => { cp.lut = { ...cp.lut, amount: v }; }) }).el : null, fileIn);
  return section('Pro color', [
    h('div.small.muted', 'Color wheels, curves, a color mixer and LUTs, like professional color grading apps. Applied after the Color settings above.'),
    section('Color wheels', h('div.stack', wheels, h('div.row', h('div.small.muted', 'Shift-drag for fine moves.'), h('div.spacer'), resetWheels)), { open: WHEELS.some((w) => !wheelFlat(p[w.id])) }),
    section('Curves', curves, { open: !curvesFlat(p.curves) }),
    section('Color mixer', mixer, { open: !hslFlat(p.hsl) }),
    section('LUT', lutBody, { open: !!lut?.assetId }),
  ], { open: !isNeutralPro(p) });
}

const CP_CSS = `
.cp-wheels { display: grid; grid-template-columns: 1fr 1fr; gap: 10px 12px; }
.cp-wheel-box { display: flex; flex-direction: column; align-items: center; gap: 4px; min-width: 0; }
.cp-wheel-name { font-size: 12px; font-weight: 600; color: var(--text); display: flex; gap: 6px; align-items: baseline; }
.cp-wheel-name span { font-weight: 400; font-size: 11px; color: var(--text-3); }
.cp-wheel { width: 100%; max-width: 120px; aspect-ratio: 1; touch-action: none; cursor: crosshair; display: block; }
.cp-master { width: 100%; flex-direction: row; align-items: center; gap: 6px; }
.cp-master input { flex: 1; min-width: 0; }
.cp-master .slider-val { min-width: 28px; text-align: right; font-size: 11px; color: var(--text-3); }
.cp-lut-name { font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1; min-width: 0; color: var(--text-2); }
`;
