// Enterprise Texture: turning library entries (materials, smart materials, mask generators, adjustments) into
// layers with all their settings filled in.
import { newLayer, cleanLayerDeep, cleanGen, cleanMask, cleanFill, defaultChans } from './tex-doc.js';
import { materialById, generatorById, filterById, smartById, defaultsOf, MATERIALS } from './tex-materials.js';

/** A fill layer with a material and its default settings (params override them). */
export function materialLayer(matId, o = {}) {
  const def = materialById(matId); if (!def) return null;
  return newLayer('fill', { name: o.name || def.label, ...o, fill: { mat: def.id, ...(o.fill || {}), params: { ...defaultsOf(def), ...(o.fill?.params || o.params || {}) } } });
}
/** A mask generator with its default settings. */
export function generator(kind, params = {}, mode = 'multiply', opacity = 1) {
  const def = generatorById(kind); if (!def) return null;
  return cleanGen({ kind, params: { ...defaultsOf(def), ...params }, mode, opacity });
}
/** A mask: generators (or none) and how it starts (1: everything shows, 0: nothing shows). */
export function makeMask(gens = [], o = {}) { return cleanMask({ base: o.base ?? 1, invert: !!o.invert, gens: gens.filter(Boolean) }); }
/** A smart material as a group of ready-made layers. */
export function smartLayer(id, o = {}) {
  const sm = smartById(id); if (!sm) return null;
  const children = sm.layers.map((L) => {
    const base = cleanLayerDeep({ ...L, mask: null, fill: undefined });
    if (L.kind === 'fill') { const def = materialById(L.fill?.mat); base.fill = cleanFill({ ...(L.fill || {}), mat: def ? def.id : null, params: { ...(def ? defaultsOf(def) : {}), ...(L.fill?.params || {}) } }); }
    if (L.mask) base.mask = makeMask((L.mask.gens || []).map((g) => generator(g.kind, g.params, g.mode, g.opacity)), { base: L.mask.base ?? 1, invert: L.mask.invert });
    return base;
  });
  const grp = newLayer('group', { name: o.name || sm.label, children, open: false });
  grp.smart = sm.id; return grp;
}
/** An adjustment layer with its default settings. */
export function filterLayer(kind, o = {}) {
  const def = filterById(kind); if (!def) return null;
  return newLayer('filter', { name: o.name || def.label, ...o, filter: { kind: def.id, params: { ...defaultsOf(def), ...(o.params || {}) } } });
}
/** A paint layer (empty: it shows only what is painted on it). */
export function paintLayer(o = {}) { return newLayer('paint', { name: o.name || 'Paint', chans: o.chans || defaultChans(), ...o }); }
/** A plain fill (no material): one color, roughness and metal everywhere its mask lets it. */
export function plainFill(values = {}, o = {}) { return newLayer('fill', { name: o.name || 'Fill', ...o, fill: { values } }); }
export const MATERIAL_IDS = MATERIALS.map((m) => m.id);
