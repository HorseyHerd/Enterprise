// Enterprise Texture: AI help. A description becomes layers here on the device (“rusty red metal with peeling
// paint”: no model needed), a photo or a picture from the on-device image AI becomes a seamless material, and the
// assistant gets tools to read and change the layer stack in small steps.
import { pickFiles } from '../../core/dom.js';
import { toast, progress } from '../../core/ui.js';
import { MATERIALS, SMART_MATERIALS, GENERATORS, FILTERS, materialById, generatorById, filterById, defaultsOf } from './tex-materials.js';
import { materialLayer, smartLayer, generator, filterLayer, paintLayer, plainFill } from './tex-library.js';
import { planFromText, colorTarget } from './tex-describe.js';
import { allLayers, findLayer, newLayer, cleanMask, BLEND_MODES } from './tex-doc.js';
import { VIEW_CHANNELS, LIGHTS } from './tex-view.js';

export const GUIDE = 'You can help texture the open 3D model in Enterprise Texture. A texture set holds a stack of layers (the top layer covers the ones below): ' +
  'fills with a material (steel, rust, wood, leather, concrete…) or plain values, smart materials (ready-made groups that wear at the edges and gather dirt in the creases), ' +
  'paint layers the person paints by hand, adjustments, and groups. Each layer can have a mask made of patterns (worn edges, dirt in creases, facing up, from the ground up, noise, thin parts, picked parts…). ' +
  'Call texture_read first to see the layers and their ids, and texture_options for the names of materials, smart materials, patterns and adjustments. ' +
  'For a plain-language look (“old blue paint over rusty steel”) call texture_describe with the person’s words. To change one thing, use texture_change_layer or texture_add_mask_pattern on the layer meant. ' +
  'Painting by hand and picking parts of the model are for the person to do: say how (the brush tool, B; a picked-parts pattern in the Mask section). Don’t delete or replace layers the person made unless they ask.';

/** Adds the layers a description asks for, as one undo step. */
export function describeMaterial(A, text) {
  if (!A.job) { toast('Open a model first.'); return 'No model is open.'; }
  const plan = planFromText(text, { hasLayers: allLayers(A.set().layers).length > 1 });
  if (!plan.layers.length) { toast(plan.summary, { ms: 4200 }); return plan.summary; }
  A.edit('Describe a material', () => { const set = A.set(); for (const L of plan.layers) set.layers.push(L); }, { merge: false });
  A.select(plan.layers[plan.layers.length - 1].id); toast(plan.summary, { ms: 3200 }); return plan.summary;
}

/* ============================== pictures into materials ============================== */
async function blobToCanvas(blob) {
  const bmp = await createImageBitmap(blob); const size = Math.min(2048, Math.max(256, 2 ** Math.round(Math.log2(Math.max(bmp.width, bmp.height)))));
  const c = document.createElement('canvas'); c.width = c.height = size; const g = c.getContext('2d');
  const s = Math.min(bmp.width, bmp.height); g.drawImage(bmp, (bmp.width - s) / 2, (bmp.height - s) / 2, s, s, 0, 0, size, size); bmp.close?.(); return c;
}
/**
 * Makes a picture repeat without visible seams: it is blended with a copy moved by half its size, first across,
 * then down, so each edge meets content that continues on the other side.
 */
export function makeSeamless(canvas, band = 0.22) {
  const w = canvas.width, hgt = canvas.height; const g = canvas.getContext('2d'); let src = g.getImageData(0, 0, w, hgt);
  const pass = (img, horizontal) => {
    const out = new ImageData(w, hgt); const a = img.data, o = out.data;
    for (let y = 0; y < hgt; y++) for (let x = 0; x < w; x++) {
      const t = horizontal ? x / (w - 1) : y / (hgt - 1); const d = Math.min(t, 1 - t); const k = d >= band ? 0 : 1 - (d / band) * (d / band) * (3 - 2 * (d / band)); // 1 at the edge, 0 inside
      const sx = horizontal ? (x + (w >> 1)) % w : x, sy = horizontal ? y : (y + (hgt >> 1)) % hgt;
      const i = (y * w + x) * 4, j = (sy * w + sx) * 4;
      for (let c = 0; c < 4; c++) o[i + c] = a[i + c] * (1 - k) + a[j + c] * k;
    }
    return out;
  };
  src = pass(pass(src, true), false); g.putImageData(src, 0, 0); return canvas;
}
/** Height and roughness guessed from a color picture: fine detail of its brightness (dark gaps sit lower and rougher). */
function mapsFromColor(canvas) {
  const w = canvas.width, hgt = canvas.height; const d = canvas.getContext('2d').getImageData(0, 0, w, hgt).data; const n = w * hgt;
  const lum = new Float32Array(n); for (let i = 0; i < n; i++) lum[i] = (0.2126 * d[i * 4] + 0.7152 * d[i * 4 + 1] + 0.0722 * d[i * 4 + 2]) / 255;
  const r = Math.max(2, Math.round(w / 48)); const tmp = new Float32Array(n), blur = new Float32Array(n);
  for (let y = 0; y < hgt; y++) { let s = 0; for (let x = -r; x <= r; x++) s += lum[y * w + ((x + w) % w)]; for (let x = 0; x < w; x++) { tmp[y * w + x] = s / (2 * r + 1); s += lum[y * w + ((x + r + 1) % w)] - lum[y * w + ((x - r + w) % w)]; } }
  for (let x = 0; x < w; x++) { let s = 0; for (let y = -r; y <= r; y++) s += tmp[((y + hgt) % hgt) * w + x]; for (let y = 0; y < hgt; y++) { blur[y * w + x] = s / (2 * r + 1); s += tmp[((y + r + 1) % hgt) * w + x] - tmp[((y - r + hgt) % hgt) * w + x]; } }
  let lo = 1, hi = -1; const hp = new Float32Array(n); for (let i = 0; i < n; i++) { hp[i] = lum[i] - blur[i]; lo = Math.min(lo, hp[i]); hi = Math.max(hi, hp[i]); }
  const span = Math.max(1e-4, Math.max(-lo, hi)); const H = document.createElement('canvas'), R = document.createElement('canvas'); H.width = R.width = w; H.height = R.height = hgt;
  const hd = new ImageData(w, hgt), rd = new ImageData(w, hgt);
  for (let i = 0; i < n; i++) { const v = 0.5 + 0.35 * (hp[i] / span); const hv = Math.round(Math.min(1, Math.max(0, v)) * 255); hd.data.set([hv, hv, hv, 255], i * 4); const rv = Math.round((0.55 + (0.5 - v) * 0.6) * 255); rd.data.set([rv, rv, rv, 255], i * 4); }
  H.getContext('2d').putImageData(hd, 0, 0); R.getContext('2d').putImageData(rd, 0, 0); return { height: H, rough: R };
}
const toBlob = (c, type = 'image/png') => new Promise((r) => c.toBlob(r, type, 0.92));
/** A fill layer from a picture: seamless color, with height and roughness made from it. */
export async function pictureLayer(A, blob, name, { seamless = true, detail = true } = {}) {
  const c = await blobToCanvas(blob); if (seamless) makeSeamless(c);
  const add = async (cv, what) => (await A.project.assets.add(await toBlob(cv), { name: `${name} ${what}.png`, type: 'image', internal: true })).id;
  const images = { color: await add(c, 'color') };
  if (detail) { const m = mapsFromColor(c); images.height = await add(m.height, 'height'); images.rough = await add(m.rough, 'roughness'); }
  const L = newLayer('fill', { name, fill: { images, proj: 'tri', scale: 1, values: { color: '#808080', rough: 0.6, metal: 0, height: 0 } }, chans: { color: true, rough: !!detail, metal: false, height: !!detail, emit: false, alpha: false } });
  A.addLayer(L); return L;
}
export async function materialFromPhoto(A) {
  if (!A.job) { toast('Open a model first.'); return; }
  const [f] = await pickFiles({ accept: 'image/png,image/jpeg,image/webp' }); if (!f) return;
  const pr = progress({ title: 'Making a material from the photo…', cancellable: false }); pr.set(0.3, 'Making it repeat without seams…');
  try { await new Promise((r) => setTimeout(r, 30)); await pictureLayer(A, f, f.name.replace(/\.[a-z0-9]+$/i, '').slice(0, 40) || 'Photo'); toast('Added the photo as a seamless material, with height and roughness made from it.', { ms: 3600 }); }
  catch (err) { console.warn(err); toast('Couldn’t use that picture: ' + (err.message || err), { kind: 'error' }); }
  finally { pr.close(); }
}
export async function generateTexture(A) {
  if (!A.job) { toast('Open a model first.'); return; }
  const { imageDialog } = await import('../../ai/imagegen-ui.js');
  const res = await imageDialog({ title: 'Generate a seamless texture', aspect: '1:1', lockAspect: true, style: 'photo', useLabel: 'Use as a material',
    note: 'Describe a surface, for example “mossy cobblestones”, “worn red leather” or “rusty sheet metal”. It is made on this device and repeats without seams.',
    beforeMake: ({ prompt }) => ({ prompt: `${prompt || 'surface texture'}, seamless tileable texture, flat even lighting, seen straight from above, no shadows, no perspective`, negative: 'perspective, horizon, objects, text, watermark, frame, vignette' }) });
  if (!res?.chosen) return;
  const pr = progress({ title: 'Making the material…', cancellable: false }); pr.set(0.4, 'Making it repeat without seams…');
  try { await pictureLayer(A, res.chosen, (res.prompt || 'AI texture').split(',')[0].slice(0, 40)); toast('Added the generated texture as a material.', { ms: 3000 }); }
  catch (err) { console.warn(err); toast('Couldn’t use the picture: ' + (err.message || err), { kind: 'error' }); }
  finally { pr.close(); }
}

/* ============================== the assistant’s tools ============================== */
/** A short outline of a layer for the assistant. */
function outline(L) {
  const o = { id: L.id, name: L.name, kind: L.kind, visible: L.on !== false, opacity: +L.opacity.toFixed(2), blend: L.blend };
  if (L.smart) o.smart_material = L.smart;
  if (L.fill) { if (L.fill.mat) { o.material = L.fill.mat; o.settings = L.fill.params; } else if (L.fill.images?.color) o.picture = true; else o.values = L.fill.values; }
  if (L.filter) o.adjustment = { kind: L.filter.kind, settings: L.filter.params };
  if (L.kind === 'paint') o.painted = (L.paint.rev || 0) > 0 || Object.keys(L.paint.maps || {}).length > 0;
  if (L.mask) o.mask = { on: L.mask.on, invert: L.mask.invert, starts: L.mask.base ? 'shown' : 'hidden', painted: !!L.mask.paint, patterns: L.mask.gens.map((g) => ({ id: g.id, pattern: g.kind, mode: g.mode, strength: g.opacity, settings: g.params })) };
  if (L.children) o.layers = L.children.slice().reverse().map(outline);
  return o;
}
export function contextOf(A) {
  const j = A.job; if (!j) return 'Enterprise Texture is open on its start screen. No model is open.';
  const set = A.set(); const names = set ? set.layers.slice().reverse().map((L) => L.name).join(', ') : '';
  return `Texturing “${j.name}” (${A.session?.sets?.length || j.sets.length} texture set(s)); current set “${set?.name}” at ${set?.size}px with layers (top first): ${names || 'none'}.`;
}
const num01 = (v) => (v == null || Number.isNaN(+v) ? null : Math.max(0, Math.min(1, +v)));
const hexOk = (v) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : null);

export function tools(A) {
  const T = (name, title, description, properties, run, required = [], mutates = true) => ({ name, title, description, parameters: { type: 'object', properties, required }, run, mutates, summarize: (a) => a.text || a.name || a.material || a.smart_material || a.pattern || a.layer || '' });
  const need = () => (A.job && A.session?.model ? null : { error: 'No model is open. Ask the person to open a model or a practice model in Enterprise Texture first.' });
  const layerOf = (ref) => { const set = A.set(); if (!set || !ref) return null; const x = findLayer(set.layers, ref); if (x) return x; const r = String(ref).toLowerCase(); const L = allLayers(set.layers).find((q) => q.name.toLowerCase() === r) || allLayers(set.layers).find((q) => q.name.toLowerCase().includes(r)); return L ? findLayer(set.layers, L.id) : null; };
  return [
    T('texture_read', 'Read the layers', 'Read the open model’s texture sets and the current set’s layers (top first) with their ids, materials, settings and masks.', {}, async () => {
      const e = need(); if (e) return e; const set = A.set();
      return { model: A.job.name, sets: A.job.sets.map((s) => ({ id: s.id, name: s.name, size: s.size, current: s.id === set.id })), current_set: set.name, selected_layer: A.sel(), layers: set.layers.slice().reverse().map(outline) };
    }, [], false),
    T('texture_options', 'List what can be added', 'List the materials, smart materials, mask patterns, adjustments, blend modes and view channels by id.', {}, async () => ({
      materials: MATERIALS.map((m) => ({ id: m.id, label: m.label, group: m.group, settings: m.params.map((p) => p.id) })),
      smart_materials: SMART_MATERIALS.map((s) => ({ id: s.id, label: s.label, about: s.hint })),
      mask_patterns: GENERATORS.map((g) => ({ id: g.id, label: g.label, about: g.hint, settings: g.params.map((p) => p.id) })),
      adjustments: FILTERS.map((f) => ({ id: f.id, label: f.label, settings: f.params.map((p) => p.id) })),
      blend_modes: BLEND_MODES.map((b) => b.id), view: VIEW_CHANNELS.map((c) => c.id), lighting: LIGHTS.map((l) => l.id),
    }), [], false),
    T('texture_describe', 'Make a look from a description', 'Add layers for a plain-language description of a surface, such as “rusty red metal with peeling paint” or “add dust on top”.', { text: { type: 'string', description: 'The description, in the person’s words' } }, async (a) => {
      const e = need(); if (e) return e; if (!a.text) return { error: 'Give a description.' };
      return { done: describeMaterial(A, String(a.text).slice(0, 300)) };
    }, ['text']),
    T('texture_add_layer', 'Add a layer', 'Add a layer above the selected one: a material, a smart material, a plain color, an empty paint layer or an adjustment.', {
      type: { type: 'string', enum: ['material', 'smart_material', 'plain', 'paint', 'adjustment'] }, id: { type: 'string', description: 'Material, smart material or adjustment id (texture_options)' },
      name: { type: 'string' }, color: { type: 'string', description: '#rrggbb' }, roughness: { type: 'number', description: '0 (mirror) to 1 (matte)' }, metal: { type: 'number', description: '0 or 1' }, opacity: { type: 'number' },
    }, async (a) => {
      const e = need(); if (e) return e; let L = null; const color = hexOk(a.color);
      if (a.type === 'material') { L = materialLayer(a.id, { name: a.name }); if (L && color && materialById(a.id).params.some((p) => p.id === 'color')) L.fill.params.color = color; if (L && num01(a.roughness) != null && 'rough' in L.fill.params) L.fill.params.rough = num01(a.roughness); }
      else if (a.type === 'smart_material') { L = smartLayer(a.id, { name: a.name }); if (L && color) { const c = colorTarget(L); if (c) c.fill.params = { ...c.fill.params, color }; } }
      else if (a.type === 'plain') L = plainFill({ color: color || '#808080', rough: num01(a.roughness) ?? 0.5, metal: num01(a.metal) ?? 0 }, { name: a.name || 'Fill' });
      else if (a.type === 'paint') L = paintLayer({ name: a.name || 'Paint' });
      else if (a.type === 'adjustment') L = filterLayer(a.id, { name: a.name });
      if (!L) return { error: `Unknown ${a.type || 'layer type'}${a.id ? ' “' + a.id + '”' : ''}. See texture_options.` };
      if (num01(a.opacity) != null) L.opacity = num01(a.opacity);
      A.addLayer(L); return { added: { id: L.id, name: L.name } };
    }, ['type']),
    T('texture_change_layer', 'Change a layer', 'Change a layer: name, visible, opacity, blend mode, its material or the material’s settings (color, rough… see texture_options), plain values, size and turn of the material.', {
      layer: { type: 'string', description: 'Layer id or name' }, name: { type: 'string' }, visible: { type: 'boolean' }, opacity: { type: 'number' }, blend: { type: 'string' },
      material: { type: 'string', description: 'A new material id for a fill layer' }, settings: { type: 'object', description: 'Material or adjustment settings by id, e.g. {"color":"#aa3322","rough":0.4}' },
      color: { type: 'string' }, roughness: { type: 'number' }, metal: { type: 'number' }, scale: { type: 'number', description: 'Size of the material’s pattern (1 = normal)' }, turn: { type: 'number', description: 'Degrees' },
    }, async (a) => {
      const e = need(); if (e) return e; const x = layerOf(a.layer); if (!x) return { error: `No layer “${a.layer}”. Call texture_read for the ids.` }; const L = x.layer; const changed = [];
      A.edit('Change layer', () => {
        if (a.name) { L.name = String(a.name).slice(0, 60); changed.push('name'); }
        if (typeof a.visible === 'boolean') { L.on = a.visible; changed.push('visible'); }
        if (num01(a.opacity) != null) { L.opacity = num01(a.opacity); changed.push('opacity'); }
        if (a.blend && BLEND_MODES.some((b) => b.id === a.blend)) { L.blend = a.blend; changed.push('blend'); }
        if (L.fill) {
          if (a.material && materialById(a.material)) { L.fill.mat = a.material; L.fill.params = defaultsOf(materialById(a.material)); changed.push('material'); }
          const def = L.fill.mat ? materialById(L.fill.mat) : null; const set = { ...(a.settings || {}) };
          if (a.color) set.color = a.color; if (a.roughness != null) set.rough = a.roughness;
          for (const [k, v] of Object.entries(set)) {
            const p = def?.params.find((q) => q.id === k);
            if (p) { if (p.type === 'color') { if (hexOk(v)) { L.fill.params[k] = hexOk(v); changed.push(k); } } else if (p.type === 'choice') { if (p.options.some((o) => (o.value ?? o) === v)) { L.fill.params[k] = v; changed.push(k); } } else if (!Number.isNaN(+v)) { L.fill.params[k] = Math.max(p.min ?? 0, Math.min(p.max ?? 1, +v)); changed.push(k); } }
            else if (!def && ['color', 'rough', 'metal', 'height'].includes(k)) { L.fill.values[k] = k === 'color' ? hexOk(v) || L.fill.values.color : num01(v) ?? L.fill.values[k]; changed.push(k); }
          }
          if (!def && a.metal != null) { L.fill.values.metal = num01(a.metal); changed.push('metal'); }
          if (a.scale != null && +a.scale > 0) { L.fill.scale = Math.max(0.01, Math.min(100, +a.scale)); changed.push('scale'); }
          if (a.turn != null && !Number.isNaN(+a.turn)) { L.fill.rotate = Math.max(-360, Math.min(360, +a.turn)); changed.push('turn'); }
        }
        if (L.filter && a.settings) { const def = filterById(L.filter.kind); for (const [k, v] of Object.entries(a.settings)) { const p = def?.params.find((q) => q.id === k); if (p && !Number.isNaN(+v)) { L.filter.params[k] = Math.max(p.min ?? 0, Math.min(p.max ?? 1, +v)); changed.push(k); } } }
      }, { merge: false, render: true });
      return changed.length ? { changed, layer: L.name } : { error: 'Nothing to change: check the setting names with texture_read or texture_options.' };
    }, ['layer']),
    T('texture_add_mask_pattern', 'Add a mask pattern', 'Shape where a layer shows with a pattern: worn edges, dirt in creases, facing up, from the ground up, noise… The first pattern replaces what shows; later ones combine with it.', {
      layer: { type: 'string', description: 'Layer id or name' }, pattern: { type: 'string', description: 'Pattern id (texture_options)' }, mode: { type: 'string', enum: ['replace', 'multiply', 'add', 'subtract', 'max', 'min'] },
      strength: { type: 'number', description: '0 to 1' }, settings: { type: 'object', description: 'Pattern settings by id, e.g. {"amount":0.4}' }, invert: { type: 'boolean', description: 'Show the layer everywhere except the pattern' },
    }, async (a) => {
      const e = need(); if (e) return e; const x = layerOf(a.layer); if (!x) return { error: `No layer “${a.layer}”.` }; const def = generatorById(a.pattern); if (!def) return { error: `No pattern “${a.pattern}”. See texture_options.` };
      const params = {}; for (const [k, v] of Object.entries(a.settings || {})) { const p = def.params.find((q) => q.id === k); if (p) params[k] = p.type === 'choice' || p.type === 'ids' ? v : Math.max(p.min ?? 0, Math.min(p.max ?? 1, +v)); }
      A.edit('Add mask pattern', () => {
        const L = x.layer; if (!L.mask) L.mask = cleanMask({ base: 1, gens: [] });
        const g = generator(def.id, params, a.mode || (L.mask.gens.length ? 'multiply' : 'replace'), num01(a.strength) ?? 1); L.mask.gens.push(g);
        if (typeof a.invert === 'boolean') L.mask.invert = a.invert;
      }, { merge: false, render: true });
      return { added: def.label, layer: x.layer.name };
    }, ['layer', 'pattern']),
    T('texture_remove_layer', 'Delete a layer', 'Delete a layer (undo brings it back). Only when the person asks.', { layer: { type: 'string' } }, async (a) => {
      const e = need(); if (e) return e; const x = layerOf(a.layer); if (!x) return { error: `No layer “${a.layer}”.` }; const name = x.layer.name; A.deleteLayer(x.layer.id); return { deleted: name };
    }, ['layer']),
    T('texture_move_layer', 'Move a layer', 'Move a layer to the top or bottom of its list, or one step up or down.', { layer: { type: 'string' }, to: { type: 'string', enum: ['top', 'bottom', 'up', 'down'] } }, async (a) => {
      const e = need(); if (e) return e; const x = layerOf(a.layer); if (!x) return { error: `No layer “${a.layer}”.` };
      A.edit('Move layer', () => { const { list, index } = x; const [L] = list.splice(index, 1); const at = a.to === 'top' ? list.length : a.to === 'bottom' ? 0 : a.to === 'up' ? Math.min(list.length, index + 1) : Math.max(0, index - 1); list.splice(at, 0, L); }, { merge: false, render: true });
      return { moved: x.layer.name, to: a.to };
    }, ['layer', 'to']),
    T('texture_view', 'Change the view', 'Show one map (material, color, rough, metal, height, normal, ao…) or change the lighting. Changes nothing in the texture.', { show: { type: 'string' }, lighting: { type: 'string' } }, async (a) => {
      const e = need(); if (e) return e; if (a.show && VIEW_CHANNELS.some((c) => c.id === a.show)) A.setChannel?.(a.show); if (a.lighting && LIGHTS.some((l) => l.id === a.lighting)) A.setLight?.(a.lighting); return { ok: true };
    }, [], false),
  ];
}
