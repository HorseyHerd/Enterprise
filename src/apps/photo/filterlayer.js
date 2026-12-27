// Filters for Enterprise Photo: the list in menu order, running one by id, fitting its pixel sizes to a smaller
// copy of the picture, and filter layers (a filter kept as a layer: it changes the picture below it and can be
// changed, masked, hidden or removed later, like an adjustment layer).
import { makeCanvas } from '../../core/dom.js';
import { FILTERS, applyFilter } from '../../vision/adjust.js';
import { MORE_FILTERS, FILTER_GROUPS, runMoreFilter } from '../../vision/filters.js';
import { blendDraw } from './blend.js';

export { FILTER_GROUPS };

// What the older filters do (the newer ones carry their own description).
const OLD_FILTER_DESC = {
  sharpen: 'Makes edges crisper.', denoise: 'Smooths out grain and speckles.', noise: 'Adds film-like grain.', pixelate: 'Big square blocks, like a hidden face on TV.',
  motion: 'A streaky blur, as if things moved fast.', oil: 'Turns the picture into a painting with soft brush strokes.', emboss: 'A raised, stamped-metal look.',
  edges: 'Dark lines on white where the edges are.', posterize: 'Fewer colors, for a poster look.', threshold: 'Pure black and white.', invert: 'A negative of the picture.',
  halftone: 'Black newspaper dots.', unsharp: 'Classic sharpening with full control.', highpass: 'Keeps only fine detail on gray. Put the layer on Overlay to sharpen.',
  median: 'Removes dust, scratches and specks.', zoomblur: 'Blurs outward from a point, as if zooming during the shot. Click the picture to place the center.',
  vignette: 'Darkens (or lightens) the corners.',
};
/** Every filter in menu order, with its group (the newer filters replace older ones with the same id). */
export const ALL_FILTERS = FILTER_GROUPS.flatMap((g) => g.ids.map((id) => {
  const nf = MORE_FILTERS.find((x) => x.id === id); const f = nf || FILTERS.find((x) => x.id === id);
  return f ? { ...f, desc: f.desc || OLD_FILTER_DESC[id] || '', group: g.id, more: !!nf } : null;
}).filter(Boolean));
export const filterById = (id) => ALL_FILTERS.find((f) => f.id === id);
export const groupOf = (f) => FILTER_GROUPS.find((g) => g.id === f?.group);
export const runFilter = (canvas, id, p) => runMoreFilter(canvas, id, p) || applyFilter(canvas, id, p);
// The older filters' sizes in pixels (they shrink with a smaller copy), with the smallest each allows.
const OLD_PX = { sharpen: { radius: 0.5 }, pixelate: { size: 2 }, motion: { length: 1 }, halftone: { size: 3 }, unsharp: { radius: 0.5 }, highpass: { radius: 0.5 }, median: { radius: 1 } };

/** Filter settings for a copy of the picture `s` times its size: sizes in pixels shrink with it. */
export function scaleParams(p, s, f) {
  const o = { ...p }; if (!f || s === 1) return o;
  if (f.more) { for (const q of f.params) if (q.px && typeof o[q.id] === 'number') o[q.id] *= s; }
  else for (const [k, min] of Object.entries(OLD_PX[f.id] || {})) if (typeof o[k] === 'number') o[k] = Math.max(min, o[k] * s);
  if (o._box) o._box = { x: o._box.x * s, y: o._box.y * s, w: o._box.w * s, h: o._box.h * s };
  return o;
}

/* ---------- Filter layers ---------- */
// A filter layer is an adjustment layer of kind 'filter' whose settings are { id, params }. Its params keep what
// the filter needs to look the same later: the colors in use when it was made (_fg, _bg) and the area its center
// is measured on, as fractions of the picture (_boxf), so it survives resizing and cropping.

/** The name of a filter layer's filter. */
export const filterLayerName = (adj) => filterById(adj?.params?.id)?.name || 'Filter';
/** Settings for a new filter layer from the filter's settings in the panel. */
export function filterLayerAdj(id, params = {}, { box = null, w = 1, h = 1, fg = '#000000', bg = '#ffffff' } = {}) {
  const f = filterById(id); const p = { ...(f ? Object.fromEntries(f.params.map((q) => [q.id, q.value])) : {}), ...params };
  delete p._box; p._fg = p._fg || fg; p._bg = p._bg || bg;
  if (box && (box.x > 0 || box.y > 0 || box.w < w || box.h < h)) p._boxf = { x: box.x / w, y: box.y / h, w: box.w / w, h: box.h / h };
  return { kind: 'filter', params: { id, params: p } };
}
/** The area a filter layer's center is measured on, in pixels of a picture w × h. */
export function filterLayerBox(adj, w, h) {
  const b = adj?.params?.params?._boxf;
  return b ? { x: b.x * w, y: b.y * h, w: Math.max(1, b.w * w), h: Math.max(1, b.h * h) } : { x: 0, y: 0, w, h };
}

// How long each filter took per million pixels the last time it ran, so live previews can pick a size that
// keeps up on this computer.
const msPerMP = new Map();
/** How many pixels a live (while you drag) run of this filter can use and still feel smooth. */
export function liveBudget(id) {
  const t = msPerMP.get(id); if (!t) return 1e6;
  return Math.max(2.5e5, Math.min(4e6, (70 / t) * 1e6));
}

/** Run a filter layer on `below` (the picture under it; `s` is that picture's scale against the document):
 *  the filtered picture, mixed with `below` by the layer's blend mode. Null for an unknown filter. */
export function renderFilterAdj(below, adj, blend = 'source-over', s = 1) {
  const fp = adj?.params || {}; const f = filterById(fp.id); if (!f) return null;
  const w = below.width, h = below.height;
  const box = filterLayerBox(adj, w, h);
  const p = scaleParams({ ...(fp.params || {}) }, s, f); delete p._boxf; p._box = box;
  const t0 = performance.now();
  let out = runFilter(below, f.id, p);
  msPerMP.set(f.id, (performance.now() - t0) / Math.max(0.01, (w * h) / 1e6));
  if (!out) return null;
  if (blend && blend !== 'source-over' && blend !== 'pass-through') {
    const c = makeCanvas(w, h); const x = c.getContext('2d'); x.drawImage(below, 0, 0); blendDraw(x, out, blend, 1); out = c;
  }
  return out;
}
