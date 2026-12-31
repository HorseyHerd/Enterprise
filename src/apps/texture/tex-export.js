// Enterprise Texture: exporting. The finished maps of each texture set as picture files, packed the way game
// engines, film renderers and 3D apps expect them, or the whole model with its textures in one .glb file; and
// sending the textured model or a map to the other apps.
import * as THREE from 'three';
import { h } from '../../core/dom.js';
import { modal, select, segmented, toggle, field, toast, progress } from '../../core/ui.js';
import { encodePNG } from '../../core/png.js';
import { zip } from '../../core/zip.js';
import { platform } from '../../core/platform.js';
import { exportGLB } from './tex-model.js';

/**
 * Export presets. Each lists the files made for every texture set. Channels: color (sRGB), alpha, ao, rough, metal,
 * normal, height (16-bit gray), emit (sRGB). A file is RGB(A) of channels, or one gray channel.
 */
export const PRESETS = [
  { id: 'packed', label: 'Packed for game engines', hint: 'Color, normal, and ambient occlusion, roughness and metal packed in one map (glTF and most engines)',
    files: [{ name: 'color', rgb: 'color', a: 'alpha?' }, { name: 'orm', rgb: ['ao', 'rough', 'metal'] }, { name: 'normal', rgb: 'normal' }, { name: 'glow', rgb: 'emit', optional: 'emit' }] },
  { id: 'separate', label: 'Separate PBR maps', hint: 'One file for each map, with a 16-bit height map: for film renderers and 3D apps',
    files: [{ name: 'color', rgb: 'color' }, { name: 'roughness', gray: 'rough' }, { name: 'metal', gray: 'metal' }, { name: 'normal', rgb: 'normal' }, { name: 'height', gray: 'height', bits: 16 },
      { name: 'ao', gray: 'ao' }, { name: 'glow', rgb: 'emit', optional: 'emit' }, { name: 'opacity', gray: 'alpha', optional: 'alpha' }] },
  { id: 'smooth', label: 'Metal and smoothness in alpha', hint: 'Metal in red and smoothness (the opposite of roughness) in alpha, for engines that read it that way',
    files: [{ name: 'color', rgb: 'color', a: 'alpha?' }, { name: 'metal_smoothness', rgb: ['metal', 'metal', 'metal'], a: 'smooth' }, { name: 'normal', rgb: 'normal' }, { name: 'ao', gray: 'ao' }, { name: 'glow', rgb: 'emit', optional: 'emit' }] },
  { id: 'color', label: 'Color only', hint: 'Just the color map', files: [{ name: 'color', rgb: 'color', a: 'alpha?' }] },
];
const presetById = (id) => PRESETS.find((p) => p.id === id) || PRESETS[0];
const PREFS = 'enterprise.texture.export';
const prefs = () => { try { return { preset: 'packed', normal: 'auto', flip: 'auto', scale: 1, sets: 'all', ...JSON.parse(localStorage.getItem(PREFS) || '{}') }; } catch { return { preset: 'packed', normal: 'auto', flip: 'auto', scale: 1, sets: 'all' }; } };
const safe = (s) => String(s || 'texture').replace(/[^\p{L}\p{N}_-]+/gu, '_').replace(/^_+|_+$/g, '').slice(0, 60) || 'texture';

/** Formats whose texture layout counts up from the bottom of the picture: maps for the original file are flipped. */
const BOTTOM_UP = new Set(['fbx', 'obj', 'dae', '3ds', 'ply', 'kmz', 'usdz', '3mf', 'stl', 'off', 'x3d', 'vrml', 'wrl', 'amf', 'lwo', 'ifc']);
/** Whether picture files should be flipped to match the model file the person brought in. */
export function flipsFor(job, project) {
  const m = job.model || {}; const id = m.original || (m.layoutCopy ? null : m.assetId); const from = id ? project.assets.get(id)?.meta?.from : null;
  return !!from && BOTTOM_UP.has(String(from).toLowerCase()) && !m.layoutCopy;
}

/** Reads the finished maps of one set back from the graphics card: {size, color, orm, normal, emit (Uint8 RGBA), height (Float32 RGBA)}. */
function readSet(session, S) {
  const st = S.st; const F = st?.finals; if (!F) throw new Error(`“${S.set.name}” isn’t ready yet. Try again in a moment.`);
  const size = st.size, g = session.gpu;
  return { size, color: g.read(F.maps.textures[0], size, 'srgb'), orm: g.read(F.maps.textures[1], size, 'u8'), normal: g.read(F.maps.textures[2], size, 'u8'), emit: g.read(F.maps.textures[3], size, 'srgb'), height: g.read(F.height.texture, size, 'float') };
}
/** One channel of the maps at texel i (0-255, or 0-1 for height). */
function chan(m, name, i, normalDown) {
  switch (name) {
    case 'alpha': return m.color[i * 4 + 3];
    case 'ao': return m.orm[i * 4]; case 'rough': return m.orm[i * 4 + 1]; case 'metal': return m.orm[i * 4 + 2]; case 'smooth': return 255 - m.orm[i * 4 + 1];
    case 'height': return Math.min(1, Math.max(0, m.height[i * 4]));
    default: return 0;
  }
}
function uses(m, what) {
  const n = m.size * m.size;
  if (what === 'alpha') { for (let i = 0; i < n; i++) if (m.color[i * 4 + 3] < 250) return true; return false; }
  if (what === 'emit') { for (let i = 0; i < n; i++) if (m.emit[i * 4] > 2 || m.emit[i * 4 + 1] > 2 || m.emit[i * 4 + 2] > 2) return true; return false; }
  return true;
}
/** Makes one file's pixels: {width, data (rows from the top), channels, bitDepth}. */
function pixels(m, f, { flip, normalDown, scale }) {
  const size = m.size; const out = Math.max(16, Math.round(size * scale)); const step = size / out;
  const alphaOn = f.a === 'alpha?' ? uses(m, 'alpha') : !!f.a; const channels = f.gray ? 1 : alphaOn ? 4 : 3; const bits = f.bits || 8; const max = bits === 16 ? 65535 : 255;
  const data = bits === 16 ? new Uint16Array(out * out * channels) : new Uint8Array(out * out * channels);
  const get = (src, x, y) => { // a box average of the source texels under one output texel
    if (step <= 1) return src(Math.min(size - 1, Math.floor(x * step)) + Math.min(size - 1, Math.floor(y * step)) * size);
    let s = 0, k = 0; const x0 = Math.floor(x * step), y0 = Math.floor(y * step), n = Math.max(1, Math.round(step));
    for (let yy = y0; yy < Math.min(size, y0 + n); yy++) for (let xx = x0; xx < Math.min(size, x0 + n); xx++) { s += src(xx + yy * size); k++; }
    return s / k;
  };
  const rgbOf = (spec, c) => { // the source of one color component
    if (spec === 'color') return (i) => m.color[i * 4 + c];
    if (spec === 'emit') return (i) => m.emit[i * 4 + c];
    if (spec === 'normal') return c === 1 && normalDown ? (i) => 255 - m.normal[i * 4 + 1] : (i) => m.normal[i * 4 + c];
    return (i) => chan(m, spec[c], i);
  };
  const comps = f.gray ? [(i) => chan(m, f.gray, i)] : [0, 1, 2].map((c) => rgbOf(f.rgb, c));
  if (channels === 4) comps.push(f.a === 'smooth' ? (i) => chan(m, 'smooth', i) : (i) => chan(m, 'alpha', i));
  for (let y = 0; y < out; y++) {
    const row = flip ? out - 1 - y : y; // pictures are kept with the layout's 0 at the top (glTF); flipped for bottom-up formats
    for (let x = 0; x < out; x++) for (let c = 0; c < channels; c++) {
      const v = get(comps[c], x, y); const o = (row * out + x) * channels + c;
      data[o] = bits === 16 ? Math.round((f.gray === 'height' ? v : v / 255) * max) : Math.round(v);
    }
  }
  return { width: out, height: out, data, channels, bitDepth: bits };
}

/** The files of one export: [{name, blob}]. */
export async function buildFiles(ctx, opts, onStep) {
  const { job, session, project } = ctx; const P = presetById(opts.preset);
  const flip = opts.flip === 'auto' ? flipsFor(job, project) : opts.flip === 'yes';
  const sets = opts.sets === 'current' ? session.sets.filter((S) => S.set.id === job.set) : session.sets;
  const base = safe(job.name); const out = []; let n = 0; const total = sets.length * P.files.length;
  for (const S of sets) {
    const m = readSet(session, S); const normalDown = opts.normal === 'auto' ? S.set.normalY === 'down' : opts.normal === 'down';
    const prefix = sets.length > 1 || session.sets.length > 1 ? `${base}_${safe(S.set.name)}` : base;
    for (const f of P.files) {
      onStep?.(++n / total, `${S.set.name}: ${f.name}`); await new Promise((r) => setTimeout(r, 0));
      if (f.optional && !uses(m, f.optional)) continue;
      const px = pixels(m, f, { flip, normalDown, scale: opts.scale || 1 });
      out.push({ name: `${prefix}_${f.name}.png`, blob: await encodePNG({ ...px, filter: 'auto' }) });
    }
  }
  return out;
}

/** The export window: a preset, the normal map's direction, size and which sets. */
export function exportDialog(ctx) {
  const { job, session, project } = ctx; const p = prefs();
  const note = h('div.small.muted', { style: { lineHeight: '1.45' } });
  const presetSel = select({ options: PRESETS.map((x) => ({ value: x.id, label: x.label })), value: p.preset, onChange: (v) => { p.preset = v; describe(); } });
  const normalSeg = segmented({ options: [{ value: 'auto', label: 'Per set' }, { value: 'up', label: 'Y+ (glTF)' }, { value: 'down', label: 'Y−' }], value: p.normal, onChange: (v) => { p.normal = v; } });
  const sizes = [{ value: 1, label: 'Same as the texture' }, { value: 0.5, label: 'Half' }, { value: 0.25, label: 'A quarter' }];
  const scaleSel = select({ options: sizes.map((s) => ({ value: String(s.value), label: s.label })), value: String(p.scale || 1), onChange: (v) => { p.scale = +v; } });
  const flipSel = select({ options: [{ value: 'auto', label: `Automatic (${flipsFor(job, project) ? 'flipped, like the model file' : 'as the model file'})` }, { value: 'no', label: 'Not flipped' }, { value: 'yes', label: 'Flipped upside down' }], value: p.flip, onChange: (v) => { p.flip = v; } });
  const setsSeg = session.sets.length > 1 ? segmented({ options: [{ value: 'all', label: `All ${session.sets.length} sets` }, { value: 'current', label: 'This set only' }], value: p.sets, onChange: (v) => { p.sets = v; } }) : null;
  function describe() {
    const P = presetById(p.preset); note.textContent = P.hint + '. Files: ' + P.files.map((f) => f.name + (f.optional ? ' (if used)' : '')).join(', ') + '.';
  }
  describe();
  const sizesNote = session.sets.map((S) => `${S.set.name} ${S.set.size}×${S.set.size}`).join(', ');
  const body = h('div.stack', { style: { gap: '12px' } },
    field('Preset', presetSel), note,
    field('Normal map', normalSeg, { hint: 'Y+ suits glTF and most 3D apps; some game engines want Y−' }),
    field('Size', scaleSel, { hint: sizesNote + '. For bigger maps, raise the texture size in the Sets panel.' }),
    field('Picture direction', flipSel),
    setsSeg ? field('Texture sets', setsSeg) : null);
  modal({ title: 'Export textures', icon: 'download', width: 520, body, actions: [{ label: 'Cancel' }, { label: 'Export', icon: 'download', primary: true, onClick: async () => {
    try { localStorage.setItem(PREFS, JSON.stringify(p)); } catch { /* full */ }
    const pr = progress({ title: 'Exporting textures…', cancellable: false });
    try {
      const files = await buildFiles(ctx, p, (f, t) => pr.set(f * 0.9, t));
      if (!files.length) { toast('Nothing to export.'); return; }
      if (files.length === 1) await platform.download(files[0].blob, files[0].name, { filters: [{ name: 'PNG picture', extensions: ['png'] }] });
      else { pr.set(0.95, 'Packing the files…'); const z = await zip(await Promise.all(files.map(async (f) => ({ name: f.name, data: new Uint8Array(await f.blob.arrayBuffer()), compress: false })))); await platform.download(z, `${safe(job.name)}_textures.zip`, { filters: [{ name: 'Zip archive', extensions: ['zip'] }] }); }
    } catch (err) { console.warn(err); toast('Couldn’t export: ' + (err.message || err), { kind: 'error', ms: 5000 }); }
    finally { pr.close(); }
  } }] });
}

/** A copy of the model wearing its textures (a scene ready for the glTF exporter), with the maps as pictures. */
export async function texturedScene(ctx, { scale = 1 } = {}) {
  const { session } = ctx; const model = session.model; if (!model) throw new Error('No model is open.');
  const mats = session.sets.map((S) => {
    const m = readSet(session, S); const tex = (f, srgb) => { const px = pixels(m, f, { flip: false, normalDown: false, scale }); const c = document.createElement('canvas'); c.width = px.width; c.height = px.height; const id = new ImageData(px.width, px.height); const src = px.data, ch = px.channels;
      for (let i = 0; i < px.width * px.height; i++) { id.data[i * 4] = src[i * ch]; id.data[i * 4 + 1] = src[i * ch + (ch > 1 ? 1 : 0)]; id.data[i * 4 + 2] = src[i * ch + (ch > 2 ? 2 : 0)]; id.data[i * 4 + 3] = ch === 4 ? src[i * ch + 3] : 255; }
      c.getContext('2d').putImageData(id, 0, 0); const t = new THREE.CanvasTexture(c); t.flipY = false; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; };
    const alpha = uses(m, 'alpha'), glow = uses(m, 'emit');
    const mat = new THREE.MeshStandardMaterial({ name: S.set.name, map: tex({ rgb: 'color', a: alpha ? 'alpha?' : null }, true), normalMap: tex({ rgb: 'normal' }, false), roughness: 1, metalness: 1 });
    const orm = tex({ rgb: ['ao', 'rough', 'metal'] }, false); mat.roughnessMap = orm; mat.metalnessMap = orm; mat.aoMap = orm;
    if (glow) { mat.emissiveMap = tex({ rgb: 'emit' }, true); mat.emissive = new THREE.Color(1, 1, 1); }
    if (alpha) { mat.transparent = true; mat.alphaTest = 0; }
    return mat;
  });
  // the original meshes keep their hierarchy, skinning and animation; each material is swapped for its texture set's
  const scene = model.scene.clone(true);
  const pick = (mt) => { const i = model.matSet?.get(mt || 'none'); return i == null ? mt : mats[i] || mt; };
  const origs = []; model.scene.traverse((o) => { if (o.isMesh) origs.push(o); }); const copies = []; scene.traverse((o) => { if (o.isMesh) copies.push(o); });
  copies.forEach((c, i) => { const o = origs[i]; if (!o) return; c.geometry = o.geometry; c.material = Array.isArray(o.material) ? o.material.map(pick) : pick(o.material); });
  return { scene, materials: mats, dispose: () => mats.forEach((m) => { for (const key of ['map', 'normalMap', 'roughnessMap', 'emissiveMap']) m[key]?.dispose(); m.dispose(); }) };
}

/** The model with its textures as one .glb file. */
export async function glbBlob(ctx, opts) {
  const t = await texturedScene(ctx, opts);
  try { return await exportGLB(t.scene, ctx.session.model.animations || []); } finally { t.dispose(); }
}
export async function saveGLB(ctx) {
  const pr = progress({ title: 'Exporting the model…', cancellable: false }); pr.set(0.3, 'Reading the maps…');
  try { const blob = await glbBlob(ctx); pr.set(0.9, 'Saving…'); await platform.download(blob, safe(ctx.job.name) + '.glb', { filters: [{ name: 'glTF model', extensions: ['glb'] }] }); }
  finally { pr.close(); }
}
/** Sends the textured model to another app (3D, Engine...) through the project. */
export async function sendModel(ctx, shell, app) {
  const blob = await glbBlob(ctx); const rec = await ctx.project.assets.add(blob, { name: ctx.job.name + ' (textured).glb', type: 'model' });
  shell.send(app, { kind: 'asset', assetId: rec.id }); toast(`Sent “${ctx.job.name}” with its textures.`, { kind: 'ok' });
}
/** Sends the current set's color map to Photo. */
export async function sendMap(ctx, shell, app) {
  const S = ctx.session.sets.find((x) => x.set.id === ctx.job.set) || ctx.session.sets[0]; const m = readSet(ctx.session, S);
  const px = pixels(m, { rgb: 'color', a: 'alpha?' }, { flip: flipsFor(ctx.job, ctx.project), normalDown: false, scale: 1 });
  const blob = await encodePNG({ ...px, filter: 'auto' }); const rec = await ctx.project.assets.add(blob, { name: `${ctx.job.name} ${S.set.name} color.png`, type: 'image' });
  shell.send(app, { kind: 'asset', assetId: rec.id }); toast('Sent the color map.', { kind: 'ok' });
}
