// Enterprise Texture: the document. A texture job is one model with one texture set per material on it; each set
// has its own stack of layers (fills, paint, groups and adjustments) that make its maps: color, roughness, metal,
// height, glow and opacity. Masks decide where a layer shows, from painting and from generators that read the
// model's baked maps (worn edges, dirt in creases, dust on top, noise). Painted pixels live in project files
// (asset ids here), so this JSON stays small enough to undo and save often.
import { uid } from '../../core/dom.js';

/** The channels every layer can paint. Colors are written as #rrggbb; numbers go from 0 to 1 (height from −1 to 1). */
export const CHANNELS = [
  { id: 'color', label: 'Color', kind: 'rgb', def: '#808080', icon: 'palette' },
  { id: 'rough', label: 'Roughness', kind: 'num', def: 0.5, icon: 'droplet' },
  { id: 'metal', label: 'Metal', kind: 'num', def: 0, icon: 'gem' },
  { id: 'height', label: 'Height', kind: 'num', def: 0, min: -1, max: 1, icon: 'mountain' },
  { id: 'emit', label: 'Glow', kind: 'rgb', def: '#000000', icon: 'sun' },
  { id: 'alpha', label: 'Opacity', kind: 'num', def: 1, icon: 'blend' },
];
export const CHANNEL_IDS = CHANNELS.map((c) => c.id);
export const channel = (id) => CHANNELS.find((c) => c.id === id) || null;

/** How a layer mixes with what is under it. */
export const BLEND_MODES = [
  { id: 'normal', label: 'Normal' }, { id: 'multiply', label: 'Multiply' }, { id: 'screen', label: 'Screen' },
  { id: 'overlay', label: 'Overlay' }, { id: 'softlight', label: 'Soft light' }, { id: 'add', label: 'Add' },
  { id: 'subtract', label: 'Subtract' }, { id: 'darken', label: 'Darken' }, { id: 'lighten', label: 'Lighten' },
  { id: 'difference', label: 'Difference' },
];
export const BLEND_IDS = BLEND_MODES.map((b) => b.id);
/** How a mask generator combines with the mask built so far. */
export const MASK_MODES = [
  { id: 'multiply', label: 'Multiply' }, { id: 'add', label: 'Add' }, { id: 'subtract', label: 'Subtract' },
  { id: 'max', label: 'Lighten' }, { id: 'min', label: 'Darken' }, { id: 'replace', label: 'Replace' },
];
export const MASK_MODE_IDS = MASK_MODES.map((m) => m.id);
export const SIZES = [256, 512, 1024, 2048, 4096];
export const LAYER_KINDS = ['fill', 'paint', 'group', 'filter'];

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const num = (x, d, a = -Infinity, b = Infinity) => { const v = +x; return Number.isFinite(v) ? clamp(v, a, b) : d; };
const HEX = /^#[0-9a-f]{6}$/i;
/** Any color a person or the assistant might write (#abc, #aabbcc, rgb names are left to the caller) as #rrggbb, or d. */
export function hex(c, d = '#808080') {
  if (typeof c !== 'string') return d; let s = c.trim().toLowerCase();
  if (/^#[0-9a-f]{3}$/.test(s)) s = '#' + s.slice(1).split('').map((x) => x + x).join('');
  return HEX.test(s) ? s : d;
}
export const sizeOf = (s) => (SIZES.includes(+s) ? +s : 2048);

/** The values a fill paints when it has no material, or the starting values a paint brush uses. */
export function defaultValues() { const o = {}; for (const c of CHANNELS) o[c.id] = c.def; return o; }
export function cleanValues(v = {}, base = defaultValues()) {
  const o = { ...base };
  for (const c of CHANNELS) if (v[c.id] != null) o[c.id] = c.kind === 'rgb' ? hex(v[c.id], base[c.id]) : num(v[c.id], base[c.id], c.min ?? 0, c.max ?? 1);
  return o;
}
/** Which channels a new layer paints: everything a surface needs, but not glow or see-through. */
export const defaultChans = () => ({ color: true, rough: true, metal: true, height: true, emit: false, alpha: false });
export function cleanChans(ch, base = defaultChans()) {
  const o = { ...base }; if (!ch || typeof ch !== 'object') return o;
  for (const id of CHANNEL_IDS) if (id in ch) o[id] = !!ch[id];
  return o;
}

/* ---------------- layers ---------------- */
export function newLayer(kind = 'fill', o = {}) {
  const k = LAYER_KINDS.includes(kind) ? kind : 'fill';
  const L = {
    id: uid('tl'), name: o.name || { fill: 'Fill', paint: 'Paint', group: 'Group', filter: 'Adjustment' }[k], kind: k,
    on: o.on !== false, opacity: num(o.opacity, 1, 0, 1), blend: BLEND_IDS.includes(o.blend) ? o.blend : 'normal',
    blendBy: cleanBlendBy(o.blendBy), chans: cleanChans(o.chans, k === 'filter' ? { color: true, rough: false, metal: false, height: false, emit: false, alpha: false } : defaultChans()),
    mask: o.mask ? cleanMask(o.mask) : null,
  };
  if (k === 'fill') L.fill = cleanFill(o.fill || {});
  if (k === 'paint') L.paint = { maps: {}, rev: 0 };
  if (k === 'group') { L.children = (o.children || []).map((c) => (c.id ? c : newLayer(c.kind, c))); L.open = o.open !== false; }
  if (k === 'filter') L.filter = cleanFilter(o.filter || {});
  return L;
}
export function cleanBlendBy(b) { const o = {}; if (b && typeof b === 'object') for (const id of CHANNEL_IDS) if (BLEND_IDS.includes(b[id])) o[id] = b[id]; return o; }
/** A fill: a material (procedural or from pictures) or plain values, placed on the model. */
export function cleanFill(f = {}) {
  return {
    mat: typeof f.mat === 'string' && f.mat ? f.mat : null,
    values: cleanValues(f.values || {}),
    params: f.params && typeof f.params === 'object' ? { ...f.params } : {},
    scale: num(f.scale, 1, 0.01, 100), rotate: num(f.rotate, 0, -360, 360), seed: Math.round(num(f.seed, 1, 0, 99999)),
    proj: f.proj === 'uv' ? 'uv' : 'tri', // tri: from three sides in the model's space, so nothing stretches at seams
    images: cleanImages(f.images),
  };
}
/** Pictures a fill can use (from AI, a photo or a file): one asset per channel. */
export function cleanImages(im) { const o = {}; if (im && typeof im === 'object') for (const k of ['color', 'rough', 'metal', 'height', 'emit', 'alpha', 'normal']) if (typeof im[k] === 'string' && im[k]) o[k] = im[k]; return o; }
export function cleanMask(m = {}) {
  return {
    on: m.on !== false, invert: !!m.invert, base: m.base === 0 ? 0 : 1,
    gens: Array.isArray(m.gens) ? m.gens.slice(0, 12).map(cleanGen) : [],
    paint: typeof m.paint === 'string' ? m.paint : null, rev: m.rev | 0,
  };
}
export function cleanGen(g = {}) {
  return {
    id: g.id || uid('tg'), kind: typeof g.kind === 'string' ? g.kind : 'noise', on: g.on !== false,
    mode: MASK_MODE_IDS.includes(g.mode) ? g.mode : 'multiply', opacity: num(g.opacity, 1, 0, 1),
    params: g.params && typeof g.params === 'object' ? { ...g.params } : {},
  };
}
export const FILTER_KINDS = ['levels', 'hsl', 'tint', 'invert', 'contrast', 'heightscale', 'blur', 'sharpen'];
export function cleanFilter(f = {}) {
  return { kind: FILTER_KINDS.includes(f.kind) ? f.kind : 'hsl', params: f.params && typeof f.params === 'object' ? { ...f.params } : {} };
}

/** Every layer, depth first (children before their group's next sibling), with its parent list and index. */
export function* walk(list, parent = null) {
  for (let i = 0; i < list.length; i++) { const L = list[i]; yield { layer: L, list, index: i, parent }; if (L.kind === 'group') yield* walk(L.children, L); }
}
export function findLayer(list, id) { for (const x of walk(list)) if (x.layer.id === id) return x; return null; }
export function allLayers(list) { return [...walk(list)].map((x) => x.layer); }
/** A copy with fresh ids (painted pictures are shared until one of them is painted again). */
export function cloneLayer(L) {
  const c = JSON.parse(JSON.stringify(L)); const fresh = (x) => { x.id = uid('tl'); if (x.mask) x.mask.gens.forEach((g) => (g.id = uid('tg'))); if (x.children) x.children.forEach(fresh); };
  fresh(c); return c;
}
/** Asset ids of painted pictures a layer list uses (to save, copy or tidy). */
export function paintAssets(list) {
  const out = new Set();
  for (const L of allLayers(list)) { if (L.paint) for (const v of Object.values(L.paint.maps)) if (v) out.add(v); if (L.mask?.paint) out.add(L.mask.paint); if (L.fill?.images) for (const v of Object.values(L.fill.images)) out.add(v); }
  return out;
}

/* ---------------- texture sets and jobs ---------------- */
export function newSet(name = 'Material', o = {}) {
  return {
    id: o.id || uid('ts'), name, slot: o.slot | 0, size: sizeOf(o.size ?? 2048),
    layers: o.layers || [newLayer('fill', { name: 'Base', fill: { values: { color: '#9a9ea6', rough: 0.55, metal: 0 } } })],
    depth: num(o.depth, 1, 0, 10), // how deep height looks, as a share of a normal-looking amount
    normalY: o.normalY === 'down' ? 'down' : 'up', // the green channel of exported normal maps (up: most 3D apps and glTF)
  };
}
export const SAMPLES = [
  { id: 'crate', label: 'Crate', icon: 'box' }, { id: 'barrel', label: 'Barrel', icon: 'cylinder' },
  { id: 'sphere', label: 'Ball', icon: 'circle' }, { id: 'helmet', label: 'Helmet', icon: 'shield' },
  { id: 'sword', label: 'Sword', icon: 'sword' }, { id: 'rock', label: 'Rock', icon: 'mountain' },
  { id: 'plane', label: 'Flat tile', icon: 'square' },
];
export function newJob(o = {}) {
  const t = Date.now();
  return {
    id: uid('tj'), name: o.name || 'Untitled texture', created: t, updated: t,
    model: o.model || { from: 'sample', sample: 'crate', name: 'Crate' },
    sets: o.sets || [], set: null, layer: null,
    env: { preset: 'studio', rotate: 0, exposure: 1, ...(o.env || {}) },
    view: { channel: 'material', split: 'both', ...(o.view || {}) },
    bake: { quality: 'normal', edge: 1, ao: 1, from: null, ...(o.bake || {}) },
    symmetry: { axis: null }, // mirror painting across x, y or z (null: off)
  };
}
export const blankDoc = () => ({ v: 1, jobs: [], current: null });

/** Checks a whole saved document and fixes anything missing or broken, so old or hand-edited files still open. */
export function cleanDoc(d) {
  if (!d || typeof d !== 'object' || !Array.isArray(d.jobs)) return blankDoc();
  d.jobs = d.jobs.filter((j) => j && typeof j === 'object').map((j) => {
    const base = newJob(j); Object.assign(base, j);
    base.sets = (Array.isArray(j.sets) ? j.sets : []).map((s) => cleanSet(s));
    base.env = { ...newJob().env, ...(j.env || {}) }; base.view = { ...newJob().view, ...(j.view || {}) };
    base.bake = { ...newJob().bake, ...(j.bake || {}) }; const ax = j.symmetry?.axis ?? (j.symmetry?.x ? 'x' : j.symmetry?.y ? 'y' : j.symmetry?.z ? 'z' : null); base.symmetry = { axis: ['x', 'y', 'z'].includes(ax) ? ax : null };
    return base;
  });
  if (!d.jobs.some((j) => j.id === d.current)) d.current = d.jobs[0]?.id || null;
  return d;
}
export function cleanSet(s = {}) {
  const base = newSet(s.name || 'Material', { ...s, layers: [] });
  base.layers = (Array.isArray(s.layers) ? s.layers : []).map(cleanLayerDeep);
  return base;
}
/** A layer from a file or the assistant, made safe: unknown kinds become fills, values are kept in range. */
export function cleanLayerDeep(L = {}) {
  const k = LAYER_KINDS.includes(L.kind) ? L.kind : 'fill';
  const out = newLayer(k, { ...L, children: [] });
  out.id = typeof L.id === 'string' && L.id ? L.id : out.id;
  if (k === 'paint') out.paint = { maps: Object.fromEntries(Object.entries(L.paint?.maps || {}).filter(([key, v]) => /^[ABCD]$/.test(key) && typeof v === 'string')), rev: L.paint?.rev | 0 };
  if (k === 'group') { out.children = (L.children || []).map(cleanLayerDeep); out.open = L.open !== false; }
  return out;
}
