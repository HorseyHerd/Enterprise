// Channels and display layers for Enterprise 3D's Studio workspace.
// Channels: every animatable value of the selection as a compact table. Type a number (or +=2, *=1.5 to change it by an
// amount), or drag a name sideways to scrub the value. Channels with keys are tinted, and the ones keyed at the
// playhead stand out. Changes apply to every selected object.
// Layers: put objects on display layers to show, hide, or lock them as a grey template or a reference.
import { h, injectCSS } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { iconBtn, contextMenu, toast } from '../../core/ui.js';
import * as A from './anim.js';
import { PRIMITIVES } from './build.js';
import { focalFromFov, fovFromFocal, sensorOf } from './lens.js';

const CSS = `
.stc { display: flex; flex-direction: column; min-height: 0; height: 100%; }
.stc-top { flex: 1; min-height: 60px; overflow-y: auto; }
.stc-name { display: flex; align-items: center; gap: 6px; padding: 8px 10px 6px; font-weight: 600; font-size: 12.5px; color: var(--text); }
.stc-name input { all: unset; flex: 1; min-width: 0; padding: 2px 4px; border-radius: 4px; }
.stc-name input:hover, .stc-name input:focus { background: var(--bg-3); }
.stc-more { font-size: 11px; color: var(--text-3); padding: 0 10px 6px; }
.stc-sec { font-size: 10.5px; font-weight: 700; letter-spacing: .05em; text-transform: uppercase; color: var(--text-3); padding: 9px 10px 3px; display: flex; align-items: center; gap: 6px; }
.stc-row { display: grid; grid-template-columns: minmax(84px, 1fr) minmax(70px, 1.1fr); align-items: center; height: 22px; padding: 0 6px 0 10px; font-size: 12px; }
.stc-row:hover { background: var(--bg-2); }
.stc-lbl { color: var(--text-2); text-align: right; padding-right: 8px; cursor: ew-resize; user-select: none; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.stc-lbl.fixed { cursor: default; }
.stc-val { all: unset; box-sizing: border-box; width: 100%; height: 19px; padding: 0 6px; border-radius: 3px; background: var(--bg-2); font: 12px var(--mono); color: var(--text); text-align: right; }
.stc-val:focus { outline: 1px solid var(--accent); background: var(--bg); }
.stc-row.anim .stc-val { background: color-mix(in srgb, #e8912e 24%, var(--bg-2)); box-shadow: inset 2px 0 0 #e8912e; }
.stc-row.keyed .stc-val { background: color-mix(in srgb, #e5484d 26%, var(--bg-2)); box-shadow: inset 2px 0 0 #e5484d; }
.stc-row .stc-sw { height: 17px; width: 100%; border-radius: 3px; border: 1px solid var(--line-2); cursor: pointer; }
.stc-row .tog { justify-self: end; }
.stc-empty { padding: 16px 12px; font-size: 12px; color: var(--text-3); line-height: 1.5; }
.stc-split { height: 5px; flex: none; cursor: row-resize; border-top: 1px solid var(--line); }
.stc-split:hover { background: color-mix(in srgb, var(--accent) 35%, transparent); }
.stl { flex: none; height: var(--stl-h, 190px); display: flex; flex-direction: column; min-height: 80px; }
.stl-head { display: flex; align-items: center; gap: 2px; padding: 4px 6px 4px 10px; font-size: 10.5px; font-weight: 700; letter-spacing: .05em; text-transform: uppercase; color: var(--text-3); }
.stl-head .grow { flex: 1; }
.stl-list { flex: 1; overflow-y: auto; padding: 0 4px 8px; }
.stl-row { display: flex; align-items: center; gap: 3px; height: 26px; padding: 0 4px; border-radius: 5px; font-size: 12px; color: var(--text-2); }
.stl-row:hover { background: var(--bg-2); }
.stl-row button.stl-b { all: unset; box-sizing: border-box; width: 22px; height: 20px; border-radius: 4px; display: inline-flex; align-items: center; justify-content: center; font: 600 10.5px var(--font); color: var(--text-3); background: var(--bg-2); cursor: pointer; }
.stl-row button.stl-b.on { color: var(--text); background: var(--bg-4); }
.stl-row .stl-c { width: 10px; height: 18px; border-radius: 3px; flex: none; cursor: pointer; }
.stl-row .stl-n { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding-left: 4px; }
.stl-row .stl-k { font-size: 10.5px; color: var(--text-3); }
.stl-empty { font-size: 11.5px; color: var(--text-3); padding: 6px 8px; line-height: 1.45; }
`;
const COLORS = ['#e5484d', '#f2994a', '#f5c542', '#4cc38a', '#3fb8d8', '#5b8def', '#a272f0', '#e66bbf', '#9aa3b2'];
// The rows of the transform: [label, channel, component, scrub step per pixel, default]
const XFORM = [['Move X', 'position', 0, 0.01, 0], ['Move Y', 'position', 1, 0.01, 0], ['Move Z', 'position', 2, 0.01, 0], ['Turn X', 'rotation', 0, 0.5, 0], ['Turn Y', 'rotation', 1, 0.5, 0], ['Turn Z', 'rotation', 2, 0.5, 0], ['Size X', 'scale', 0, 0.01, 1], ['Size Y', 'scale', 1, 0.01, 1], ['Size Z', 'scale', 2, 0.01, 1]];

/** env: { E }. Returns { el, refresh(), values() }. */
export function createChannels(env) {
  injectCSS('studio-channels', CSS);
  const { E } = env;
  const top = h('div.stc-top'), list = h('div.stl-list'), layers = h('div.stl');
  const split = h('div.stc-split', { title: 'Drag to resize' });
  const el = h('div.stc', top, split, layers);
  let inputs = []; // [{ inp, get(rec), row, ch }]
  let shownId = null;

  split.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return; e.preventDefault(); split.setPointerCapture(e.pointerId); const y0 = e.clientY, h0 = layers.getBoundingClientRect().height;
    const mv = (ev) => layers.style.setProperty('--stl-h', Math.max(80, Math.min(el.clientHeight - 80, h0 - (ev.clientY - y0))) + 'px');
    const up = () => { split.removeEventListener('pointermove', mv); split.removeEventListener('pointerup', up); };
    split.addEventListener('pointermove', mv); split.addEventListener('pointerup', up);
  });

  /* ---------- Values ---------- */
  const fmt = (v, d = 3) => { const n = +(+v).toFixed(d); return Object.is(n, -0) ? '0' : String(n); };
  const time = () => E.timeline?.time || 0;
  /** A value typed into a cell, for one object: a number, or +=, -=, *=, /= an amount. */
  function parse(text, cur) {
    const t = String(text).trim().replace(',', '.'); const m = /^([+\-*/])=\s*(-?[\d.]+(?:e-?\d+)?)$/i.exec(t);
    if (m) { const x = +m[2]; return m[1] === '+' ? cur + x : m[1] === '-' ? cur - x : m[1] === '*' ? cur * x : x ? cur / x : cur; }
    const n = Number(t); return Number.isFinite(n) ? n : null;
  }
  // Some channels read better in other units: a camera's field of view as the focal length of its lens.
  const aspect = () => { const [w, hh] = String(E.doc?.anim?.size || '1920x1080').split('x').map(Number); return w / hh || 16 / 9; };
  const VIEW = { fov: { label: 'Focal length', step: 0.25, show: (v, r) => focalFromFov(v, sensorOf(r.camera), aspect()), read: (mm, r) => fovFromFocal(Math.max(2, mm), sensorOf(r.camera), aspect()) } };
  function targets(ch) { return E.selIds().map((id) => E.rec(id)).filter((r) => r && (!A.CHANNELS[ch]?.when || A.CHANNELS[ch].when(r))); }
  function setNumber(label, ch, comp, text, { scrub = 0, noUndo = false, merge = false } = {}) {
    const recs = targets(ch); if (!recs.length) return;
    const V = comp == null ? VIEW[ch] : null; const get = (r) => { const v = A.CHANNELS[ch].get(r); const x = comp == null ? +v : +v[comp]; return V ? V.show(x, r) : x; };
    const vals = recs.map((r) => (scrub ? get(r) + scrub : parse(text, get(r))));
    if (vals.some((v) => v == null)) { values(); return; }
    E.edit(label, () => recs.forEach((r, i) => {
      let v = V ? V.read(vals[i], r) : vals[i]; const def = A.CHANNELS[ch]; if (def.min != null) v = Math.max(def.min, v); if (def.max != null) v = Math.min(def.max, v);
      if (comp == null) def.set(r, v); else { const arr = [...def.get(r)]; arr[comp] = v; def.set(r, arr); }
    }), { soft: true, noUndo, merge });
    values();
  }
  function scrubber(lbl, label, ch, comp, step) {
    lbl.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return; e.preventDefault(); lbl.setPointerCapture(e.pointerId);
      let moved = false, acc = 0;
      const mv = (ev) => {
        const dx = ev.movementX || 0; if (!dx) return; acc += dx;
        if (!moved) { if (Math.abs(acc) < 3) return; moved = true; E.checkpoint(label); document.body.style.cursor = 'ew-resize'; }
        const k = ev.shiftKey ? 10 : ev.ctrlKey || ev.metaKey ? 0.1 : 1; setNumber(label, ch, comp, null, { scrub: dx * step * k, noUndo: true });
      };
      const up = () => { lbl.removeEventListener('pointermove', mv); lbl.removeEventListener('pointerup', up); lbl.removeEventListener('pointercancel', up); document.body.style.cursor = ''; if (!moved) { const inp = lbl.nextSibling; inp?.focus?.(); inp?.select?.(); } };
      lbl.addEventListener('pointermove', mv); lbl.addEventListener('pointerup', up); lbl.addEventListener('pointercancel', up);
    });
  }
  function numRow(label, ch, comp, step, def) {
    const inp = h('input.stc-val', { type: 'text', spellcheck: false, 'aria-label': label,
      onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); inp.blur(); } else if (e.key === 'Escape') { e.preventDefault(); values(); inp.blur(); } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); setNumber(label, ch, comp, null, { scrub: (e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 100 : 10), merge: true }); } },
      onchange: () => setNumber(label, ch, comp, inp.value), onfocus: () => setTimeout(() => inp.select(), 0) });
    const lbl = h('span.stc-lbl', { title: `${label}: drag sideways to change it (Shift: faster, Ctrl: finer). Right-click for keys.` }, label);
    const row = h('div.stc-row', lbl, inp); scrubber(lbl, label, ch, comp, step);
    row.addEventListener('contextmenu', (e) => contextMenu(e, keyMenu(ch, label, () => setNumber('Reset ' + label.toLowerCase(), ch, comp, String(def)))));
    const V = comp == null ? VIEW[ch] : null;
    inputs.push({ inp, row, ch, get: (r) => { const v = A.CHANNELS[ch].get(r); return V ? fmt(V.show(v, r), 2) : fmt(comp == null ? v : v[comp], ch === 'rotation' ? 2 : 3); } });
    return row;
  }
  function keyMenu(ch, label, reset) {
    const r = E.selected; const keyed = r && A.keyAt(r, ch, time()); const has = r && A.keysOf(r, ch).length;
    return [{ label: keyed ? `Remove the key at this time` : `Key ${A.CHANNELS[ch].label.toLowerCase()} at this time`, icon: 'diamond', onClick: () => keyChannel(ch, !!keyed) },
      { label: 'Key everything selected', icon: 'diamond', shortcut: 'S', onClick: () => E.keySelected() },
      { label: `Remove all ${A.CHANNELS[ch].label.toLowerCase()} keys`, icon: 'trash-2', disabled: !has, onClick: () => E.edit('Remove keys', () => { for (const x of targets(ch)) A.clearKeys(x, ch, time()); }) },
      '-', { label: 'Reset to the default', icon: 'rotate-ccw', disabled: !reset, onClick: () => reset?.() }];
  }
  function keyChannel(ch, remove) {
    const t = time(); E.edit(remove ? 'Remove key' : 'Add key', () => { for (const x of targets(ch)) { if (remove) A.removeKey(x, ch, t); else A.setKey(x, ch, t, A.valueAt(x, ch, t)); } }, { soft: true });
    E.timeline?.expand(); paintKeys();
  }

  /* ---------- Building the table ---------- */
  function refresh() {
    inputs = []; const r = E.selected; shownId = r?.id || null; const n = E.selIds().length;
    if (!r) { top.replaceChildren(h('div.stc-empty', 'Select an object to see its channels: where it is, how it is turned and sized, and the values you can animate. Drag a channel’s name to change it, or type a number.')); renderLayers(); return; }
    const name = h('input', { value: r.name, spellcheck: false, 'aria-label': 'Name', onkeydown: (e) => { if (e.key === 'Enter') name.blur(); }, onchange: () => { const v = name.value.trim(); if (v && v !== r.name) E.edit('Rename', () => { r.name = E.uniqueName(v); }, { soft: true }); } });
    const out = [h('div.stc-name', icon(typeIcon(r), 14), name)];
    if (n > 1) out.push(h('div.stc-more', `${n} objects selected: changes apply to all of them`));
    for (const [label, ch, comp, step, def] of XFORM) out.push(numRow(label, ch, comp, step, def));
    const vis = h('input', { type: 'checkbox', checked: r.visible !== false, onchange: () => E.edit(vis.checked ? 'Show' : 'Hide', () => { for (const x of targets('visible')) x.visible = vis.checked; }, { soft: true }) });
    const visRow = h('div.stc-row', h('span.stc-lbl.fixed', 'Visible'), h('label.tog', { style: 'justify-self:end' }, vis)); visRow.addEventListener('contextmenu', (e) => contextMenu(e, keyMenu('visible', 'Visible')));
    out.push(visRow); inputs.push({ inp: vis, row: visRow, ch: 'visible', get: null });
    const extra = A.channelsFor(r).filter((c) => !['position', 'rotation', 'scale', 'visible', 'pose'].includes(c));
    if (extra.length) {
      out.push(h('div.stc-sec', 'Animatable'));
      for (const ch of extra) {
        const d = A.CHANNELS[ch];
        const V = VIEW[ch]; const blank = { material: {}, light: {}, camera: {} };
        if (d.type === 'number') out.push(numRow(V?.label || d.label, ch, null, V?.step || (d.max != null && d.max - (d.min || 0) <= 1 ? 0.005 : 0.02), V ? +V.show(d.get(blank), r).toFixed(2) : d.get(blank)));
        else if (d.type === 'color') {
          const sw = h('div.stc-sw', { style: { background: d.get(r) }, title: 'Choose a color' }); let started = false;
          const pick = h('input', { type: 'color', tabIndex: -1, style: 'position:absolute;width:1px;height:1px;opacity:0;pointer-events:none', oninput: () => { if (!started) { started = true; E.checkpoint(d.label); } E.edit(d.label, () => { for (const x of targets(ch)) d.set(x, pick.value); }, { soft: true, noUndo: true }); sw.style.background = pick.value; }, onchange: () => { started = false; } });
          const row = h('div.stc-row', { style: 'position:relative' }, h('span.stc-lbl.fixed', d.label), sw, pick);
          sw.addEventListener('click', () => { pick.value = /^#[0-9a-f]{6}$/i.test(d.get(r)) ? d.get(r) : '#cccccc'; pick.click(); });
          row.addEventListener('contextmenu', (e) => contextMenu(e, keyMenu(ch, d.label))); out.push(row); inputs.push({ inp: sw, row, ch, get: null, color: true });
        }
      }
    }
    const params = r.type === 'mesh' && r.geometry?.params && PRIMITIVES[r.geometry.kind]?.params;
    if (params) {
      out.push(h('div.stc-sec', icon(PRIMITIVES[r.geometry.kind].icon, 12), PRIMITIVES[r.geometry.kind].label + ' shape'));
      for (const [k, d0] of Object.entries(params)) {
        if (typeof d0 !== 'number') continue;
        const inp = h('input.stc-val', { type: 'text', value: fmt(r.geometry.params[k] ?? d0), 'aria-label': k, onkeydown: (e) => { if (e.key === 'Enter') inp.blur(); }, onfocus: () => setTimeout(() => inp.select(), 0),
          onchange: () => { const v = parse(inp.value, +(r.geometry.params[k] ?? d0)); if (v == null) { inp.value = fmt(r.geometry.params[k] ?? d0); return; } E.edit('Change ' + nice(k), () => { r.geometry = { ...r.geometry, params: { ...r.geometry.params, [k]: Number.isInteger(d0) && /detail|segments|sides|steps/i.test(k) ? Math.max(1, Math.round(v)) : v } }; }); } });
        out.push(h('div.stc-row', h('span.stc-lbl.fixed', nice(k)), inp));
      }
    }
    if (r.modifiers?.length) { out.push(h('div.stc-sec', 'Modifiers')); for (const m of r.modifiers) out.push(h('div.stc-row', h('span.stc-lbl.fixed', nice(m.type || m.kind || 'Modifier')), h('span', { style: 'text-align:right;color:var(--text-3);font-size:11.5px' }, m.enabled === false ? 'off' : 'on'))); }
    top.replaceChildren(...out); values(); renderLayers();
  }
  /** Update the numbers in place (while dragging, playing or after an edit elsewhere). */
  function values() {
    const r = E.selected; if (!r || r.id !== shownId) { if ((r?.id || null) !== shownId) refresh(); return; }
    for (const x of inputs) {
      if (x.get && document.activeElement !== x.inp) x.inp.value = x.get(r);
      if (x.ch === 'visible' && x.inp.type === 'checkbox') x.inp.checked = r.visible !== false;
      if (x.color) x.inp.style.background = A.CHANNELS[x.ch].get(r);
    }
    paintKeys();
  }
  function paintKeys() {
    const r = E.selected; if (!r) return; const t = time();
    for (const x of inputs) { const has = A.keysOf(r, x.ch).length > 0; x.row.classList.toggle('anim', has); x.row.classList.toggle('keyed', has && !!A.keyAt(r, x.ch, t)); }
  }

  /* ---------- Display layers ---------- */
  const doc = () => E.doc;
  function renderLayers() {
    const d = doc(); const L = d?.layers || [];
    const head = h('div.stl-head', icon('layers', 12), h('span', 'Display layers'), h('span.grow'),
      iconBtn('plus', 'New layer from the selection', () => newLayer(), { size: 'sm' }));
    list.replaceChildren(...(L.length ? L.map(layerRow) : [h('div.stl-empty', 'Layers group objects so you can hide them all at once, or lock them as a grey template or a reference you can see but not pick. Select objects, then press +.')]));
    layers.replaceChildren(head, list);
  }
  function layerRow(L) {
    const d = doc(); const count = d.objects.filter((o) => o.layer === L.id).length;
    const vis = h('button.stl-b' + (L.visible !== false ? '.on' : ''), { type: 'button', title: L.visible !== false ? 'Shown. Click to hide the layer.' : 'Hidden. Click to show the layer.', onclick: () => setLayer(L, { visible: L.visible === false }, L.visible === false ? 'Show layer' : 'Hide layer') }, L.visible !== false ? 'V' : '');
    const lockLbl = { '': '', template: 'T', reference: 'R' }[L.lock || ''];
    const lock = h('button.stl-b' + (L.lock ? '.on' : ''), { type: 'button', title: 'Normal, Template (grey wireframe you cannot pick) or Reference (seen but not picked). Click to switch.', onclick: () => setLayer(L, { lock: L.lock === 'template' ? 'reference' : L.lock === 'reference' ? '' : 'template' }, 'Layer display') }, lockLbl || '·');
    const sw = h('span.stl-c', { style: { background: L.color || COLORS[0] }, title: 'Layer color: click for the next one', onclick: () => setLayer(L, { color: COLORS[(COLORS.indexOf(L.color) + 1) % COLORS.length] }, 'Layer color') });
    const name = h('span.stl-n', { title: 'Double-click to rename. Right-click for more.', ondblclick: () => rename(L) }, L.name);
    const row = h('div.stl-row', vis, lock, sw, name, h('span.stl-k', String(count)));
    row.addEventListener('contextmenu', (e) => contextMenu(e, [
      { label: 'Add the selection to this layer', icon: 'plus', disabled: !E.selIds().length, onClick: () => assign(L.id) },
      { label: 'Take the selection off its layer', icon: 'minus', disabled: !E.selIds().length, onClick: () => assign(null) },
      { label: 'Select the layer’s objects', icon: 'mouse-pointer-2', disabled: !count, onClick: () => { const ids = d.objects.filter((o) => o.layer === L.id).map((o) => o.id); E.setSelection(ids, ids[0]); } },
      '-', { label: 'Rename…', icon: 'pencil', onClick: () => rename(L) }, { label: 'Delete the layer', icon: 'trash-2', danger: true, onClick: () => E.edit('Delete layer', () => { d.layers = d.layers.filter((x) => x !== L); for (const o of d.objects) if (o.layer === L.id) delete o.layer; }) }]));
    return row;
  }
  function newLayer() {
    const d = doc(); if (!d) return; const ids = E.selIds(); const n = (d.layers?.length || 0) + 1;
    const L = { id: 'L' + Math.random().toString(36).slice(2, 9), name: 'Layer ' + n, color: COLORS[(n - 1) % COLORS.length], visible: true, lock: '' };
    E.edit('New layer', () => { d.layers = [...(d.layers || []), L]; for (const id of ids) { const r = E.rec(id); if (r) r.layer = L.id; } });
    if (!ids.length) toast('Empty layer made. Select objects, then right-click the layer to add them.', { ms: 2600 });
  }
  function assign(id) { const d = doc(); E.edit(id ? 'Add to layer' : 'Remove from layer', () => { for (const x of E.selIds()) { const r = E.rec(x); if (!r) continue; if (id) r.layer = id; else delete r.layer; } }); }
  function setLayer(L, patch, label) { E.edit(label, () => Object.assign(L, patch)); }
  function rename(L) {
    const inp = h('input.input', { value: L.name, style: 'height:22px;font-size:12px;flex:1', onkeydown: (e) => { if (e.key === 'Enter') inp.blur(); if (e.key === 'Escape') { inp.value = L.name; inp.blur(); } }, onblur: () => { const v = inp.value.trim(); if (v && v !== L.name) setLayer(L, { name: v }, 'Rename layer'); else renderLayers(); } });
    const rows = [...list.children]; const i = (doc().layers || []).indexOf(L); const row = rows[i]; if (!row) return;
    row.querySelector('.stl-n').replaceWith(inp); inp.focus(); inp.select();
  }

  return { el, refresh, values, paintKeys };
}

const nice = (k) => String(k).replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase()).replace(/ (.)/g, (m, c) => ' ' + c.toLowerCase());
function typeIcon(r) { return r.type === 'light' ? 'lightbulb' : r.type === 'camera' ? 'camera' : r.type === 'character' ? 'person-standing' : r.type === 'model' ? 'package' : r.type === 'particles' ? 'sparkles' : r.type === 'empty' || r.type === 'group' ? 'boxes' : PRIMITIVES[r.geometry?.kind]?.icon || 'box'; }
