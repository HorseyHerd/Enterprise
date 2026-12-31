// Enterprise Texture: the side panel. Texture sets and their settings, the layer stack (drag to reorder, eye to
// hide, a mask chip to paint the mask), the selected layer's settings (its material and every setting of it,
// placement, channels, blending), its mask (painted, plus patterns from the model's shape), and the brush.
import { h, clear } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { button, iconBtn, slider, select, toggle, colorInput, segmented, section, dropdown, contextMenu, confirmDialog } from '../../core/ui.js';
import { CHANNELS, BLEND_MODES, MASK_MODES, SIZES, findLayer, newLayer, cleanMask } from './tex-doc.js';
import { MATERIALS, MATERIAL_GROUPS, GENERATORS, FILTERS, materialById, generatorById, filterById, defaultsOf } from './tex-materials.js';
import { BRUSH_SHAPES } from './tex-paint.js';
import { generator, filterLayer, paintLayer, plainFill } from './tex-library.js';

const KIND_ICON = { fill: 'paint-bucket', paint: 'paintbrush', group: 'folder', filter: 'sliders-horizontal' };
const cap = (s) => String(s).charAt(0).toUpperCase() + String(s).slice(1);
const optLabel = (o) => CHANNELS.find((c) => c.id === o)?.label || cap(o);
const pct = (v) => Math.round(v * 100) + '%';

/** One control for a material, pattern or adjustment setting. set(v, final) applies it. */
export function paramControl(p, value, set, extra = {}) {
  if (p.type === 'num') {
    const s = slider({ label: p.label, min: p.min, max: p.max, step: p.step || 0.01, value: value ?? p.def, reset: p.def, format: p.max <= 1 && p.min >= 0 && !/\(/.test(p.label) ? pct : undefined, onInput: (v) => set(v, false), onChange: (v) => set(v, true) });
    return s.el;
  }
  if (p.type === 'color') {
    const c = colorInput({ value: value || p.def, title: p.label, onInput: (v) => set(v, false), onChange: (v) => set(v, true) });
    return h('div.tex-pick', c, h('label', p.label));
  }
  if (p.type === 'choice') {
    const s = select({ options: p.options.map((o) => ({ value: o, label: optLabel(o) })), value: value ?? p.def, onChange: (v) => set(v, true) });
    return h('div.tex-row', h('label', p.label), s);
  }
  if (p.type === 'ids') {
    const ids = Array.isArray(value) ? value : [];
    return h('div', { style: { display: 'flex', flexDirection: 'column', gap: '6px' } },
      h('div.tex-row', h('label', ids.length ? `${ids.length} picked` : 'Nothing picked yet'), extra.pick ? button({ icon: 'mouse-pointer-2', label: 'Pick on the model', size: 'sm', onClick: extra.pick }) : null, ids.length ? iconBtn('x', 'Clear the picked parts', () => set([], true)) : null),
      ids.length ? h('div.tex-ids', ids.slice(0, 24).map((i) => h('span', '#' + i))) : null);
  }
  return null;
}

/**
 * The side panel. A (the app): job, set(), si(), layer(), sel(), session, edit(label, fn, opts), select(id, opts),
 * addLayer(L, opts), deleteLayer(id), duplicateLayer(id), moveLayer(id, targetId, where), setSize(si, size),
 * relayout(si), rebake(), tool, brush, setBrush(patch), maskEdit, setMaskEdit(v), pickParts(layerId, genId),
 * openShelf(tab), pickMaterial(anchor, cb), bakeState(si), render().
 */
export function createSide(A) {
  const el = h('div.tex-side', { dataset: { drawer: 'right', drawerLabel: 'Layers', drawerIcon: 'layers' } });
  const scroll = h('div.tex-side-scroll'); el.append(scroll);
  const open = new Map();
  function sec(key, title, body, actions = [], defOpen = true) {
    const s = section(title, body, { open: open.get(key) ?? defOpen, actions });
    s.querySelector('.section-head').addEventListener('click', () => setTimeout(() => open.set(key, s.classList.contains('open'))));
    return s;
  }
  function render() {
    const keep = scroll.scrollTop; clear(scroll); if (!A.job) return;
    scroll.append(setsSection(), layersSection());
    if (['brush', 'eraser', 'fill', 'picker'].includes(A.tool)) scroll.append(brushSection());
    const L = A.layer();
    if (L) { scroll.append(propsSection(L)); scroll.append(maskSection(L)); }
    scroll.scrollTop = keep;
  }

  /* ---------------- texture sets ---------------- */
  function setsSection() {
    const job = A.job, set = A.set(), si = A.si(); const body = [];
    if (job.sets.length > 1) {
      body.push(h('div.tex-sets', job.sets.map((s, i) => {
        const b = A.bakeState(i); const btn = h('button', { type: 'button', class: 'tex-set' + (i === si ? ' active' : ''), title: `Texture set “${s.name}”: click to work on it` },
          h('i', { class: b >= 1 ? 'done' : '', title: b >= 1 ? 'Maps baked' : 'Baking the maps…' }), h('b', s.name), h('small', `${s.size}`));
        btn.addEventListener('click', () => A.selectSet(i)); return btn;
      })));
    }
    if (set) {
      body.push(h('div.tex-row', h('label', 'Texture size'), select({ options: SIZES.map((x) => ({ value: x, label: `${x} × ${x}` })), value: set.size, onChange: (v) => A.setSize(si, +v) })));
      body.push(slider({ label: 'Height depth', min: 0, max: 4, step: 0.05, value: set.depth ?? 1, reset: 1, format: (v) => v.toFixed(2) + '×', onInput: (v) => A.edit('Height depth', () => { set.depth = v; }), onChange: () => {} }).el);
      body.push(h('div.tex-row', h('label', 'Bake quality'), segmented({ options: [{ value: 'draft', label: 'Draft' }, { value: 'normal', label: 'Normal' }, { value: 'high', label: 'High' }], value: job.bake.quality, onChange: (v) => { A.edit('Bake quality', () => { job.bake.quality = v; }, { compose: false }); A.rebake(); } })));
      body.push(slider({ label: 'Worn edge width', min: 0.25, max: 4, step: 0.05, value: job.bake.edge ?? 1, reset: 1, format: (v) => v.toFixed(2) + '×', onInput: (v) => { job.bake.edge = v; }, onChange: (v) => { A.edit('Edge width', () => { job.bake.edge = v; }, { compose: false }); A.rebake(); } }).el);
      body.push(slider({ label: 'Shadow reach', min: 0.25, max: 3, step: 0.05, value: job.bake.ao ?? 1, reset: 1, format: (v) => v.toFixed(2) + '×', onInput: (v) => { job.bake.ao = v; }, onChange: (v) => { A.edit('Shadow reach', () => { job.bake.ao = v; }, { compose: false }); A.rebake(); } }).el);
      const lay = A.session?.model?.sets[si]?.layout;
      if (lay && lay.problem) {
        const why = { overlap: `Some pieces of the texture layout lie on top of each other (${Math.round(lay.overlap * 100)}%), so painting one paints the other too.`, outside: 'Part of the texture layout lies outside the square, where it can’t be painted.', missing: 'Part of the model has no texture layout.', empty: 'This part has no texture layout.' }[lay.problem];
        body.push(h('div.tex-note.warn', why), button({ icon: 'wand-sparkles', label: 'Make a new texture layout', size: 'sm', onClick: () => A.relayout(si) }));
      } else if (lay) body.push(h('div.tex-note', `Texture layout: ${A.session.model.sets[si].islands || 0} pieces, ${Math.round(lay.used * 100)}% of the square used.`));
      body.push(h('div.tex-row', button({ icon: 'refresh-cw', label: 'Bake again', size: 'sm', onClick: () => A.rebake() }), button({ icon: 'wand-sparkles', label: 'New layout', size: 'sm', title: 'Make a new automatic texture layout for this set', onClick: () => A.relayout(si) })));
    }
    return sec('sets', job.sets.length > 1 ? `Texture sets (${job.sets.length})` : `Texture set: ${set?.name || ''}`, body, [], true);
  }

  /* ---------------- layers ---------------- */
  function addMenu() {
    return [
      { label: 'Fill layer', icon: 'paint-bucket', hint: 'One color, roughness and metal everywhere', onClick: () => A.addLayer(plainFill({ color: '#8a8f99', rough: 0.5, metal: 0 })) },
      { label: 'Paint layer', icon: 'paintbrush', hint: 'Paint by hand with brushes', onClick: () => { A.addLayer(paintLayer()); A.setTool('brush'); } },
      { label: 'Material…', icon: 'swatch-book', onClick: () => A.openShelf('materials') },
      { label: 'Smart material…', icon: 'sparkles', onClick: () => A.openShelf('smart') },
      { label: 'Adjustment', icon: 'sliders-horizontal', submenu: () => FILTERS.map((f) => ({ label: f.label, icon: f.icon, onClick: () => A.addLayer(filterLayer(f.id)) })) },
      { label: 'Group', icon: 'folder', hint: 'A folder of layers with its own mask', onClick: () => A.addLayer(newLayer('group', { name: 'Group', children: [] })) },
      '-', { label: 'Fill from a picture…', icon: 'image-plus', hint: 'A photo or texture file, repeated over the model', onClick: () => A.imageFill() },
    ];
  }
  function layersSection() {
    const set = A.set(); const list = h('div.tex-layers', { role: 'tree', 'aria-label': 'Layers' });
    const sel = A.layer();
    const addBtn = iconBtn('plus', 'Add a layer', () => dropdown(addBtn, addMenu(), { minWidth: 250 }));
    const acts = [addBtn, iconBtn('copy', 'Duplicate the layer', () => sel && A.duplicateLayer(sel.id)), iconBtn('trash-2', 'Delete the layer', () => sel && A.deleteLayer(sel.id))];
    if (!set || !set.layers.length) list.appendChild(h('div.tex-empty-layers', 'No layers yet. Drop a smart material or material from the shelf below, or add a layer with +.'));
    else rows(set.layers, 0, list);
    return sec('layers', 'Layers', [list], acts, true);
  }
  function rows(layers, depth, list) {
    for (let i = layers.length - 1; i >= 0; i--) { // top layer first
      const L = layers[i]; list.appendChild(row(L, depth));
      if (L.kind === 'group' && L.open !== false) rows(L.children, depth + 1, list);
    }
  }
  function sub(L) {
    if (L.kind === 'fill') return L.fill.mat ? materialById(L.fill.mat)?.label || 'Material' : Object.keys(L.fill.images || {}).length ? 'Picture' : 'Fill';
    if (L.kind === 'paint') return 'Paint';
    if (L.kind === 'filter') return filterById(L.filter.kind)?.label || 'Adjustment';
    if (L.kind === 'group') return L.smart ? 'Smart material' : `${L.children.length} layer${L.children.length === 1 ? '' : 's'}`;
    return '';
  }
  function row(L, depth) {
    const sel = A.sel(); const active = sel === L.id;
    const r = h('div', { class: 'tex-layer' + (active ? ' active' : '') + (active && A.maskEdit ? ' masksel' : '') + (L.on ? '' : ' off'), role: 'treeitem', 'aria-selected': String(active), draggable: true, style: { paddingLeft: 4 + depth * 14 + 'px' } });
    const eye = h('button.eye', { type: 'button', title: L.on ? 'Hide this layer' : 'Show this layer', 'aria-label': L.on ? 'Hide' : 'Show' }, icon(L.on ? 'eye' : 'eye-off', 15));
    eye.addEventListener('click', (e) => { e.stopPropagation(); A.edit(L.on ? 'Hide layer' : 'Show layer', () => { L.on = !L.on; }, { merge: false, render: true }); });
    const tw = L.kind === 'group' ? h('button.tw', { type: 'button', title: L.open === false ? 'Open the group' : 'Close the group' }, icon(L.open === false ? 'chevron-right' : 'chevron-down', 13)) : h('span.tw');
    if (L.kind === 'group') tw.addEventListener('click', (e) => { e.stopPropagation(); L.open = L.open === false; A.touch(); render(); });
    const thumb = h('div.tex-lthumb', { title: sub(L) }, icon(L.smart ? 'sparkles' : KIND_ICON[L.kind], 15));
    if (L.kind === 'fill' && !L.fill.mat) thumb.style.background = L.fill.values.color;
    const name = h('div.tex-lname', h('b', L.name), h('small', sub(L)));
    const mask = L.mask ? h('div', { class: 'tex-lthumb mask' + (active && A.maskEdit ? ' on' : ''), title: 'Mask: click to paint it or change its patterns' }, icon('square-dashed', 14)) : null;
    if (mask) { if (!L.mask.on) mask.style.opacity = '.45'; mask.addEventListener('click', (e) => { e.stopPropagation(); A.select(L.id, { mask: true }); }); }
    r.append(eye, tw, thumb, name, mask || '', h('span.op', L.opacity < 1 ? pct(L.opacity) : ''));
    r.addEventListener('click', () => A.select(L.id, { mask: false }));
    name.addEventListener('dblclick', (e) => { e.stopPropagation(); rename(L, name); });
    r.addEventListener('contextmenu', (e) => contextMenu(e, layerMenu(L)));
    // drag to reorder: above, below, or into a group
    r.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/x-texture-layer', L.id); e.dataTransfer.effectAllowed = 'move'; });
    const zone = (e) => { const b = r.getBoundingClientRect(); const f = (e.clientY - b.top) / b.height; return L.kind === 'group' && f > 0.3 && f < 0.7 ? 'in' : f < 0.5 ? 'above' : 'below'; };
    r.addEventListener('dragover', (e) => {
      const t = e.dataTransfer.types; if (!t.includes('text/x-texture-layer') && !t.includes('text/x-enterprise-texture')) return;
      e.preventDefault(); const z = t.includes('text/x-enterprise-texture') ? 'mat' : zone(e);
      r.classList.toggle('drop-above', z === 'above'); r.classList.toggle('drop-below', z === 'below'); r.classList.toggle('drop-in', z === 'in' || z === 'mat');
    });
    r.addEventListener('dragleave', () => r.classList.remove('drop-above', 'drop-below', 'drop-in'));
    r.addEventListener('drop', (e) => {
      r.classList.remove('drop-above', 'drop-below', 'drop-in'); e.preventDefault(); e.stopPropagation();
      const id = e.dataTransfer.getData('text/x-texture-layer'); if (id && id !== L.id) { A.moveLayer(id, L.id, zone(e)); return; }
      const shelf = e.dataTransfer.getData('text/x-enterprise-texture'); if (shelf) A.dropShelf(JSON.parse(shelf), { onto: L.id });
    });
    return r;
  }
  function rename(L, nameEl) {
    const inp = h('input', { value: L.name, spellcheck: false, 'aria-label': 'Layer name' }); nameEl.replaceChildren(inp); inp.focus(); inp.select();
    const done = (ok) => { const v = inp.value.trim().slice(0, 60); if (ok && v && v !== L.name) A.edit('Rename layer', () => { L.name = v; }, { merge: false, compose: false }); render(); };
    inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') done(true); if (e.key === 'Escape') done(false); });
    inp.addEventListener('blur', () => done(true)); inp.addEventListener('click', (e) => e.stopPropagation());
  }
  function layerMenu(L) {
    return [
      { label: 'Rename', icon: 'type', onClick: () => { const n = scroll.querySelector('.tex-layer.active .tex-lname'); if (n) rename(L, n); } },
      { label: 'Duplicate', icon: 'copy', onClick: () => A.duplicateLayer(L.id) },
      { label: L.on ? 'Hide' : 'Show', icon: L.on ? 'eye-off' : 'eye', onClick: () => A.edit('Show or hide', () => { L.on = !L.on; }, { merge: false, render: true }) },
      { label: 'Put in a new group', icon: 'folder-plus', onClick: () => A.groupLayer(L.id) },
      L.kind === 'group' ? { label: 'Ungroup', icon: 'folder-open', onClick: () => A.ungroup(L.id) } : null,
      '-', L.mask ? { label: 'Remove the mask', icon: 'x', onClick: () => A.edit('Remove mask', () => { L.mask = null; }, { merge: false, render: true }) } : { label: 'Add a mask', icon: 'square-dashed', submenu: () => maskAddMenu(L) },
      L.kind === 'paint' ? { label: 'Clear the painting…', icon: 'eraser', onClick: () => A.clearPainting(L.id, 'paint') } : null,
      '-', { label: 'Delete', icon: 'trash-2', danger: true, onClick: () => A.deleteLayer(L.id) },
    ].filter(Boolean);
  }

  /* ---------------- the selected layer ---------------- */
  function chanChips(L) {
    const wrap = h('div.tex-chans');
    for (const c of CHANNELS) {
      const b = h('button', { type: 'button', class: 'tex-chan' + (L.chans[c.id] ? ' on' : ''), title: `${L.chans[c.id] ? 'This layer changes' : 'This layer leaves'} ${c.label.toLowerCase()}: click to switch` }, icon(c.icon, 13), c.label);
      b.addEventListener('click', () => A.edit('Layer channels', () => { L.chans[c.id] = !L.chans[c.id]; }, { merge: false, render: true }));
      wrap.appendChild(b);
    }
    return wrap;
  }
  /** Controls for a set of channel values. put(id, value) stores one. */
  function valuesControls(v, put, onlyOn = null) {
    const out = [];
    for (const c of CHANNELS) {
      if (onlyOn && !onlyOn[c.id]) continue;
      if (c.kind === 'rgb') out.push(h('div.tex-pick', colorInput({ value: v[c.id], title: c.label, onInput: (x) => put(c.id, x), onChange: () => {} }), h('label', c.label)));
      else out.push(slider({ label: c.label, min: c.min ?? 0, max: c.max ?? 1, step: 0.01, value: v[c.id], reset: c.def, format: c.min < 0 ? (x) => x.toFixed(2) : pct, onInput: (x) => put(c.id, x) }).el);
    }
    return out;
  }
  function propsSection(L) {
    const body = [];
    body.push(slider({ label: 'Opacity', min: 0, max: 1, step: 0.01, value: L.opacity, reset: 1, format: pct, onInput: (v) => A.edit('Layer opacity', () => { L.opacity = v; }), onChange: () => render() }).el);
    body.push(h('div.tex-row', h('label', 'Blend'), select({ options: BLEND_MODES.map((b) => ({ value: b.id, label: b.label })), value: L.blend, onChange: (v) => A.edit('Blend mode', () => { L.blend = v; }, { merge: false }) })));
    if (L.kind !== 'group') body.push(h('div', { style: { display: 'flex', flexDirection: 'column', gap: '5px' } }, h('div.tex-note', 'Changes'), chanChips(L)));
    if (L.kind === 'fill') {
      const f = L.fill; const def = f.mat ? materialById(f.mat) : null;
      const card = h('button.tex-matcard', { type: 'button', title: 'Choose a material' }, h('div.tex-ball', def ? icon('swatch-book', 18) : ''), h('div', h('b', def ? def.label : Object.keys(f.images || {}).length ? 'Picture' : 'Plain values'), h('small', def ? def.group : 'Click to use a material instead')));
      const ball = card.querySelector('.tex-ball'); if (!def) ball.style.background = f.values.color; else A.ballFor('mat:' + def.id, (url) => ball.replaceChildren(h('img', { src: url, alt: '' })));
      card.addEventListener('click', () => A.pickMaterial(card, (id) => A.edit('Change material', () => { const d = materialById(id); f.mat = d ? d.id : null; f.params = d ? defaultsOf(d) : {}; if (d) L.name = L.name === 'Fill' || materialById(L.name.toLowerCase()) || MATERIALS.some((m) => m.label === L.name) ? d.label : L.name; }, { merge: false, render: true })));
      body.push(card);
      if (def) for (const p of def.params) { const c = paramControl(p, f.params[p.id], (v, final) => A.edit('Material: ' + p.label, () => { f.params[p.id] = v; }, { render: final && p.type === 'choice' })); if (c) body.push(c); }
      else body.push(...valuesControls(f.values, (k, x) => A.edit('Fill values', () => { f.values[k] = x; }), L.chans));
      if (def || Object.keys(f.images || {}).length) {
        body.push(h('div.tex-note', 'Placement'));
        body.push(slider({ label: 'Size', min: 0.05, max: 10, step: 0.05, value: f.scale, reset: 1, format: (v) => v.toFixed(2) + '×', onInput: (v) => A.edit('Material size', () => { f.scale = v; }) }).el);
        body.push(slider({ label: 'Turn', min: -180, max: 180, step: 1, value: f.rotate, reset: 0, format: (v) => v + '°', onInput: (v) => A.edit('Material turn', () => { f.rotate = v; }) }).el);
        body.push(h('div.tex-row', h('label', 'Variation'), button({ icon: 'dices', label: `Seed ${f.seed}`, size: 'sm', title: 'A different random variation of the same material', onClick: () => A.edit('New variation', () => { f.seed = 1 + Math.floor(Math.random() * 9999); }, { merge: false, render: true }) })));
        body.push(h('div.tex-row', h('label', 'Projection'), segmented({ options: [{ value: 'tri', label: 'From 3 sides', title: 'Seamless over the model: best for most things' }, { value: 'uv', label: 'Texture layout', title: 'Follows the texture layout: for labels and patterns that follow the surface' }], value: f.proj, onChange: (v) => A.edit('Projection', () => { f.proj = v; }, { merge: false }) })));
      }
    } else if (L.kind === 'paint') {
      body.push(h('div.tex-note', 'Paint with the brush (B) on the model or the flat texture. The brush settings choose what each stroke changes.'));
      body.push(h('div.tex-row', button({ icon: 'paintbrush', label: 'Paint', size: 'sm', onClick: () => { A.select(L.id, { mask: false }); A.setTool('brush'); } }), button({ icon: 'eraser', label: 'Clear painting…', size: 'sm', onClick: () => A.clearPainting(L.id, 'paint') })));
    } else if (L.kind === 'filter') {
      const def = filterById(L.filter.kind);
      body.push(h('div.tex-row', h('label', 'Adjustment'), select({ options: FILTERS.map((x) => ({ value: x.id, label: x.label })), value: L.filter.kind, onChange: (v) => A.edit('Change adjustment', () => { const d = filterById(v); L.filter = { kind: v, params: defaultsOf(d) }; L.name = d.label; }, { merge: false, render: true }) })));
      if (def) for (const p of def.params) { const c = paramControl(p, L.filter.params[p.id], (v, final) => A.edit('Adjustment: ' + p.label, () => { L.filter.params[p.id] = v; }, { render: final && p.type === 'choice' })); if (c) body.push(c); }
    } else if (L.kind === 'group') {
      body.push(h('div.tex-note', L.smart ? 'A smart material: its layers react to the model’s shape (worn edges, dirt in creases). Open the group to change any of them.' : 'Layers in a group mix together first; the group’s opacity, blend and mask then apply to all of them.'));
      body.push(h('div.tex-row', button({ icon: 'folder-open', label: 'Ungroup', size: 'sm', onClick: () => A.ungroup(L.id) })));
    }
    const nm = h('span', L.name);
    return sec('props', h('span', { style: { display: 'inline-flex', gap: '6px', alignItems: 'center' } }, icon(KIND_ICON[L.kind], 14), nm), body, [], true);
  }

  /* ---------------- masks ---------------- */
  function maskAddMenu(L) {
    const add = (m, label) => A.edit(label, () => { L.mask = cleanMask(m); }, { merge: false, render: true });
    return [
      { label: 'Paint where it shows (starts hidden)', icon: 'paintbrush', onClick: () => { add({ base: 0, gens: [] }, 'Add mask'); A.select(L.id, { mask: true }); A.setTool('brush'); } },
      { label: 'Paint where it hides (starts shown)', icon: 'eraser', onClick: () => { add({ base: 1, gens: [] }, 'Add mask'); A.select(L.id, { mask: true }); A.setTool('brush'); } },
      { header: 'From the model’s shape' },
      ...GENERATORS.filter((g) => g.id !== 'parts').map((g) => ({ label: g.label, icon: g.icon, hint: g.hint, onClick: () => add({ base: 1, gens: [generator(g.id, {}, 'replace')] }, 'Add mask: ' + g.label) })),
      { label: 'Picked parts', icon: 'shapes', hint: 'Click parts of the model to show this layer only there', onClick: () => { add({ base: 1, gens: [generator('parts', {}, 'replace')] }, 'Add mask: picked parts'); const g = L.mask.gens[0]; A.pickParts(L.id, g.id); } },
    ];
  }
  function maskSection(L) {
    const body = []; const m = L.mask;
    if (!m) {
      const b = button({ icon: 'plus', label: 'Add a mask', size: 'sm', onClick: () => dropdown(b, maskAddMenu(L), { minWidth: 280 }) });
      body.push(h('div.tex-note', 'A mask decides where this layer shows: paint it, or let it follow the model’s shape (worn edges, dirt in creases, dust on top).'), b);
      return sec('mask', 'Mask', body, [], false);
    }
    body.push(h('div.tex-row', h('label', 'Mask on'), toggle({ value: m.on, onChange: (v) => A.edit('Mask on or off', () => { m.on = v; }, { merge: false }) })));
    body.push(h('div.tex-row', h('label', 'Invert'), toggle({ value: m.invert, onChange: (v) => A.edit('Invert mask', () => { m.invert = v; }, { merge: false }) })));
    body.push(h('div.tex-row', h('label', 'Starts'), segmented({ options: [{ value: 1, label: 'Shown' }, { value: 0, label: 'Hidden' }], value: m.base, onChange: (v) => A.edit('Mask start', () => { m.base = v; }, { merge: false }) })));
    body.push(h('div.tex-row',
      button({ icon: 'paintbrush', label: A.maskEdit && A.sel() === L.id ? 'Painting the mask' : 'Paint the mask', size: 'sm', variant: A.maskEdit && A.sel() === L.id ? 'primary' : '', onClick: () => { A.select(L.id, { mask: true }); A.setTool('brush'); } }),
      m.paint || A.session?.masks.get(L.id)?.rt ? button({ icon: 'eraser', label: 'Clear', size: 'sm', title: 'Clear what was painted on the mask', onClick: () => A.clearPainting(L.id, 'mask') }) : null));
    m.gens.forEach((g, gi) => {
      const def = generatorById(g.kind); if (!def) return;
      const head = h('div.tex-gen-head', icon(def.icon, 14), h('span', def.label), h('span.spacer'),
        toggle({ value: g.on, title: g.on ? 'Turn this pattern off' : 'Turn this pattern on', onChange: (v) => A.edit('Pattern on or off', () => { g.on = v; }, { merge: false, render: true }) }),
        iconBtn('trash-2', 'Remove this pattern', () => A.edit('Remove pattern', () => { m.gens.splice(gi, 1); }, { merge: false, render: true })));
      const controls = [head];
      if (gi > 0 || g.mode !== 'replace') controls.push(h('div.tex-grid2', select({ options: MASK_MODES.map((x) => ({ value: x.id, label: x.label })), value: g.mode, title: 'How this pattern combines with the ones above', onChange: (v) => A.edit('Pattern mode', () => { g.mode = v; }, { merge: false }) }),
        slider({ min: 0, max: 1, step: 0.01, value: g.opacity, reset: 1, format: pct, onInput: (v) => A.edit('Pattern strength', () => { g.opacity = v; }) }).el));
      for (const p of def.params) { const c = paramControl(p, g.params[p.id] ?? p.def, (v, final) => A.edit(def.label + ': ' + p.label, () => { g.params[p.id] = v; }, { render: final && (p.type === 'choice' || p.type === 'ids') }), { pick: () => A.pickParts(L.id, g.id) }); if (c) controls.push(c); }
      body.push(h('div', { class: 'tex-gen' + (g.on ? '' : ' off') }, controls));
    });
    const addGen = button({ icon: 'plus', label: 'Add a pattern', size: 'sm', onClick: () => dropdown(addGen, GENERATORS.map((g) => ({ label: g.label, icon: g.icon, hint: g.hint, onClick: () => A.edit('Add pattern', () => { m.gens.push(generator(g.id, {}, m.gens.length ? 'multiply' : 'replace')); if (g.id === 'parts') setTimeout(() => A.pickParts(L.id, m.gens[m.gens.length - 1].id)); }, { merge: false, render: true }) })), { minWidth: 260 }) });
    body.push(h('div.tex-row', addGen, button({ icon: 'x', label: 'Remove mask', size: 'sm', onClick: () => A.edit('Remove mask', () => { L.mask = null; }, { merge: false, render: true }) })));
    return sec('mask', 'Mask', body, [], true);
  }

  /* ---------------- brush ---------------- */
  function brushSection() {
    const b = A.brush; const body = []; const set = (patch, re = false) => { A.setBrush(patch); if (re) render(); };
    const L = A.layer();
    const target = A.maskEdit && L?.mask ? `Painting the mask of “${L.name}”: white shows the layer, black hides it.` : L?.kind === 'paint' ? `Painting on “${L.name}”.` : 'Strokes go to a new paint layer on top.';
    body.push(h('div.tex-note', target));
    if (A.tool === 'fill') body.push(h('div.tex-row', h('label', 'Fill'), segmented({ options: [{ value: 'piece', label: 'Piece' }, { value: 'part', label: 'Part' }, { value: 'set', label: 'All' }], value: A.fillBy, onChange: (v) => A.setFillBy(v) })));
    if (A.tool !== 'fill' && A.tool !== 'picker') {
      body.push(slider({ label: 'Size', min: 1, max: 400, step: 1, value: b.size, reset: 30, format: (v) => v + ' px', onInput: (v) => set({ size: v }) }).el);
      body.push(slider({ label: 'Hardness', min: 0, max: 1, step: 0.01, value: b.hardness, reset: 0.6, format: pct, onInput: (v) => set({ hardness: v }) }).el);
      body.push(slider({ label: 'Flow', min: 0.02, max: 1, step: 0.01, value: b.flow, reset: 1, format: pct, onInput: (v) => set({ flow: v }) }).el);
      body.push(slider({ label: 'Stroke opacity', min: 0.02, max: 1, step: 0.01, value: b.opacity, reset: 1, format: pct, onInput: (v) => set({ opacity: v }) }).el);
      body.push(h('div.tex-row', h('label', 'Shape'), select({ options: BRUSH_SHAPES.map((s) => ({ value: s.id, label: s.label })), value: b.shape, onChange: (v) => set({ shape: v }) })));
    }
    if (A.maskEdit && L?.mask) body.push(slider({ label: 'Mask value', min: 0, max: 1, step: 0.01, value: b.maskValue ?? 1, reset: 1, format: (v) => (v >= 0.995 ? 'White (show)' : v <= 0.005 ? 'Black (hide)' : pct(v)), onInput: (v) => set({ maskValue: v }) }).el);
    else {
      body.push(h('div', { style: { display: 'flex', flexDirection: 'column', gap: '5px' } }, h('div.tex-note', 'Paints'), (() => {
        const wrap = h('div.tex-chans');
        for (const c of CHANNELS) { const on = !!b.chans[c.id]; const x = h('button', { type: 'button', class: 'tex-chan' + (on ? ' on' : '') }, icon(c.icon, 13), c.label); x.addEventListener('click', () => set({ chans: { ...b.chans, [c.id]: !on } }, true)); wrap.appendChild(x); }
        return wrap;
      })()));
      const bm = b.material ? materialById(b.material.id) : null;
      const mb = button({ icon: 'swatch-book', label: bm ? `Material: ${bm.label}` : 'Paint with a material…', size: 'sm', onClick: () => dropdown(mb, [{ label: 'Plain values (no material)', checked: !bm, onClick: () => set({ material: null }, true) }, '-',
        ...MATERIAL_GROUPS.map((g) => ({ label: g, submenu: () => MATERIALS.filter((m) => m.group === g).map((m) => ({ label: m.label, checked: bm?.id === m.id, onClick: () => set({ material: { id: m.id, params: defaultsOf(m), scale: 1, seed: 1 } }, true) })) }))], { minWidth: 240 }) });
      body.push(mb);
      if (bm) { for (const p of bm.params) { const c = paramControl(p, b.material.params[p.id], (v) => set({ material: { ...b.material, params: { ...b.material.params, [p.id]: v } } })); if (c) body.push(c); } body.push(slider({ label: 'Material size', min: 0.05, max: 10, step: 0.05, value: b.material.scale || 1, reset: 1, format: (v) => v.toFixed(2) + '×', onInput: (v) => set({ material: { ...b.material, scale: v } }) }).el); }
      else body.push(...valuesControls(b.values, (k, x) => set({ values: { ...b.values, [k]: x } }), b.chans)); // brush settings aren't part of undo
    }
    if (A.tool !== 'fill' && A.tool !== 'picker') {
      body.push(h('div.tex-row', h('label', 'Mirror'), segmented({ options: [{ value: '', label: 'Off' }, { value: 'x', label: 'X' }, { value: 'y', label: 'Y' }, { value: 'z', label: 'Z' }], value: A.job.symmetry.axis || '', onChange: (v) => { A.job.symmetry.axis = v || null; A.touch(); } })));
      const more = [
        slider({ label: 'Spacing', min: 0.02, max: 1, step: 0.01, value: b.spacing, reset: 0.12, format: pct, onInput: (v) => set({ spacing: v }) }).el,
        slider({ label: 'Angle', min: 0, max: 360, step: 1, value: b.angle, reset: 0, format: (v) => v + '°', onInput: (v) => set({ angle: v }) }).el,
        h('div.tex-row', h('label', 'Turn with the stroke'), toggle({ value: b.follow, onChange: (v) => set({ follow: v }) })),
        slider({ label: 'Angle jitter', min: 0, max: 1, step: 0.01, value: b.jitter, reset: 0, format: pct, onInput: (v) => set({ jitter: v }) }).el,
        slider({ label: 'Size jitter', min: 0, max: 1, step: 0.01, value: b.sizeJitter, reset: 0, format: pct, onInput: (v) => set({ sizeJitter: v }) }).el,
        slider({ label: 'Scatter', min: 0, max: 2, step: 0.01, value: b.scatter, reset: 0, format: pct, onInput: (v) => set({ scatter: v }) }).el,
        slider({ label: 'Smoothing', min: 0, max: 0.9, step: 0.01, value: b.smooth, reset: 0.2, format: pct, onInput: (v) => set({ smooth: v }) }).el,
        h('div.tex-row', h('label', 'Pen pressure: size'), toggle({ value: b.pressureSize, onChange: (v) => set({ pressureSize: v }) })),
        h('div.tex-row', h('label', 'Pen pressure: flow'), toggle({ value: b.pressureFlow, onChange: (v) => set({ pressureFlow: v }) })),
        h('div.tex-row', h('label', 'Build up over itself'), toggle({ value: b.buildUp, onChange: (v) => set({ buildUp: v }) })),
        h('div.tex-row', h('label', 'Paint through to hidden sides'), toggle({ value: b.through, onChange: (v) => set({ through: v }) })),
        slider({ label: 'Skip surfaces turned away', min: -0.2, max: 0.8, step: 0.01, value: b.angleLimit, reset: 0.1, format: (v) => (v <= -0.19 ? 'Off' : pct(v)), onInput: (v) => set({ angleLimit: v }) }).el,
      ];
      body.push(sec('brushmore', 'More brush settings', more, [], false));
    }
    const title = { brush: 'Brush', eraser: 'Eraser', fill: 'Fill tool', picker: 'Color picker' }[A.tool] || 'Brush';
    return sec('brush', title, body, [iconBtn('rotate-ccw', 'Reset the brush', () => { A.resetBrush(); render(); })], true);
  }

  return { el, render };
}
