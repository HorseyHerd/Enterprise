// Enterprise Floor Plan: the furniture library (left) and the properties of what is selected (right).
import { h, clear } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { button, segmented, toggle, colorInput, slider } from '../../core/ui.js';
import * as G from './geom.js';
import * as M from './model.js';
import { ITEMS, CATS, searchItems, itemPlanSVG, itemName } from './catalog.js';
import { FLOORS, safeColor } from './render2d.js';
import { fmtLen, fmtArea, parseLen } from './units.js';

const put = (node, ...kids) => { clear(node).append(...kids.flat().filter((k) => k != null && k !== false)); return node; };
const PAINT = ['#f4f1ea', '#ffffff', '#e9e4da', '#d9d4cc', '#c9d3d8', '#b8c9b5', '#e8d6c0', '#d8b4a0', '#9fb3c8', '#6b7b8c', '#3e4a56', '#2b2f36'];
const FABRIC = ['#7d8796', '#8b7d6b', '#a4785a', '#6f7a86', '#3a3f47', '#c7b299', '#9db58c', '#8fa3b8', '#b0563f', '#d9a441', '#efe9e1', '#1d1d1f'];
const ROOM_NAMES = ['Living room', 'Kitchen', 'Dining room', 'Bedroom', 'Bathroom', 'Toilet', 'Hall', 'Office', 'Kids room', 'Laundry', 'Storage', 'Garage', 'Balcony', 'Closet'];

/** A small picture of an item seen from above, for the library and lists. */
export function itemThumb(type, size = 52) {
  const def = ITEMS[type]; const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const w = def.w, d = def.d; const pad = Math.max(w, d) * 0.08; const box = Math.max(w, d) + pad * 2;
  s.setAttribute('viewBox', `${-box / 2} ${-box / 2} ${box} ${box}`); s.setAttribute('width', size); s.setAttribute('height', size); s.setAttribute('class', 'fp-svg fp-thumb');
  s.innerHTML = `<g class="fp-it${def.above ? ' fp-up' : ''}" style="--c:${safeColor(def.color)}">${itemPlanSVG({ type, w, d })}</g>`;
  return s;
}

/* ------------------------------------------------------------- library */
export function createLibrary(E) {
  const el = h('div.fpl');
  const q = h('input.fpl-q', { placeholder: 'Search furniture', spellcheck: false, type: 'search' });
  const list = h('div.fpl-list');
  const open = new Set(JSON.parse(localStorage.getItem('enterprise.floorplan.libopen') || '["living","bedroom","kitchen"]'));
  q.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') { q.value = ''; render(); q.blur(); } if (e.key === 'Enter') { const first = list.querySelector('.fpl-tile'); first?.click(); } });
  q.addEventListener('input', () => render());
  el.append(h('div.fpl-head', icon('search', 15), q), list);

  const tile = (id) => {
    const def = ITEMS[id];
    const b = h('button.fpl-tile' + (E.placing?.() === id ? '.on' : ''), { type: 'button', draggable: true, title: `${def.name}: click, then click on the plan. Or drag it onto the plan.` }, itemThumb(id), h('span', def.name));
    b.addEventListener('click', () => { E.setPlacing(E.placing?.() === id ? null : id); render(); });
    b.addEventListener('dragstart', (e) => { e.dataTransfer.setData('application/x-fp-item', id); e.dataTransfer.effectAllowed = 'copy'; E.setDragType(id); const img = itemThumb(id, 40); img.style.cssText = 'position:fixed;left:-200px;top:0'; document.body.appendChild(img); e.dataTransfer.setDragImage(img, 20, 20); setTimeout(() => img.remove(), 0); });
    b.addEventListener('dragend', () => E.setDragType(null));
    return b;
  };
  function render() {
    const s = q.value.trim();
    if (s) {
      const found = searchItems(s);
      put(list, found.length ? h('div.fpl-grid', ...found.map((x) => tile(x.id))) : h('div.fpl-none', `Nothing called “${s}”. Try another word, like sofa, bed or sink.`));
      return;
    }
    put(list, ...CATS.map((c) => {
      const ids = Object.keys(ITEMS).filter((id) => ITEMS[id].cat === c.id); const on = open.has(c.id);
      const head = h('button.fpl-cat' + (on ? '.on' : ''), { type: 'button' }, icon(on ? 'chevron-down' : 'chevron-right', 14), icon(c.icon, 15), h('span', c.name), h('span.fpl-n', String(ids.length)));
      head.addEventListener('click', () => { if (on) open.delete(c.id); else open.add(c.id); localStorage.setItem('enterprise.floorplan.libopen', JSON.stringify([...open])); render(); });
      return h('div.fpl-sec', head, on ? h('div.fpl-grid', ...ids.map(tile)) : null);
    }));
  }
  render();
  return { el, render, focus: () => q.focus() };
}

/* ----------------------------------------------------------- properties */
export function createProps(E) {
  const el = h('div.fpp');
  const units = () => E.plan()?.units || 'metric';
  const sec = (title, ...kids) => h('div.fpp-sec', title ? h('div.fpp-h', title) : null, ...kids.flat().filter(Boolean));
  const row = (label, ctrl, hint) => h('label.fpp-row', h('span.fpp-l', label), ctrl, hint ? h('span.fpp-hint', hint) : null);
  const note = (text) => h('div.fpp-note', text);
  /** A length box: shows "3.45 m" or 11′ 4″ and reads whatever people type. */
  function len(value, onSet, { big = false, min = 1, max = 100000, title } = {}) {
    const fmt = () => fmtLen(value, units(), { precise: true });
    const inp = h('input.fpp-in.fpp-len', { value: fmt(), spellcheck: false, title: title || (units() === 'imperial' ? 'Type a length like 3 ft 2 in, or a number of ' + (big ? 'feet' : 'inches') : 'Type a length like 85 cm, or a number of ' + (big ? 'metres' : 'centimetres')) });
    inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') inp.blur(); if (e.key === 'Escape') { inp.value = fmt(); inp.blur(); } });
    inp.addEventListener('change', () => {
      const v = parseLen(inp.value, units(), { plain: big ? (units() === 'imperial' ? 'ft' : 'm') : units() === 'imperial' ? 'in' : 'cm' });
      if (v == null || v < min || v > max) { inp.value = fmt(); inp.classList.add('bad'); setTimeout(() => inp.classList.remove('bad'), 900); return; }
      value = v; onSet(v); inp.value = fmt();
    });
    return inp;
  }
  function text(value, onSet, { placeholder = '', list } = {}) {
    const inp = h('input.fpp-in', { value: value || '', placeholder, spellcheck: false });
    inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') inp.blur(); });
    inp.addEventListener('change', () => onSet(inp.value.trim()));
    if (!list) return inp;
    const id = 'fpp-dl-' + Math.random().toString(36).slice(2, 8); inp.setAttribute('list', id);
    return h('span.fpp-inwrap', inp, h('datalist', { id }, ...list.map((x) => h('option', { value: x }))));
  }
  function degrees(value, onSet) {
    const inp = h('input.fpp-in.fpp-deg', { value: `${Math.round(value)}°`, spellcheck: false });
    inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') inp.blur(); });
    inp.addEventListener('change', () => { const v = parseFloat(inp.value); if (Number.isFinite(v)) onSet(((v % 360) + 540) % 360 - 180); inp.value = `${Math.round(v || 0)}°`; });
    return inp;
  }
  const swatches = (colors, cur, onPick) => h('div.fpp-sw', ...colors.map((c) => h('button.fpp-swb' + (cur && c.toLowerCase() === String(cur).toLowerCase() ? '.on' : ''), { type: 'button', title: c, style: { background: c }, onclick: () => onPick(c) })), colorInput({ value: safeColor(cur, colors[0]), onChange: (v) => onPick(v), title: 'Any colour' }));
  const set = (label, fn, soft = false) => E.edit(label, fn, { tidy: false, merge: soft });

  function render() {
    const P = E.plan(), L = E.level(); if (!P || !L) { clear(el); return; }
    const sel = [...E.sel].map((id) => M.findAny(L, id)).filter(Boolean);
    if (!sel.length) return put(el, ...planPanel(P, L));
    if (sel.length > 1) return put(el, ...multiPanel(sel));
    const { kind, obj } = sel[0];
    if (kind === 'room') return put(el, ...roomPanel(obj, L));
    if (kind === 'wall') return put(el, ...wallPanel(obj, L));
    if (kind === 'opening') return put(el, ...openingPanel(obj, L));
    if (kind === 'item') return put(el, ...itemPanel(obj));
    if (kind === 'label') return put(el, ...labelPanel(obj, L));
    if (kind === 'dim') return put(el, ...dimPanel(obj, L));
    return clear(el);
  }

  /* ---------- the plan ---------- */
  function planPanel(P, L) {
    const shapes = E.shapes(); const a = M.areas(L, shapes); const rooms = a.rooms.slice().sort((x, y) => y.area - x.area);
    const show = (k, label) => row(label, toggle({ value: P.show?.[k] !== false && (k !== 'size' || !!P.show?.size), onChange: (v) => set('Show or hide', () => { P.show = { ...(P.show || {}), [k]: v }; }) }));
    return [
      sec('Plan',
        row('Name', text(P.title, (v) => { if (v && v !== P.title) set('Rename the plan', () => { P.title = v; }); })),
        row('Units', segmented({ value: P.units, onChange: (v) => E.setUnits(v), options: [{ value: 'metric', label: 'Metres' }, { value: 'imperial', label: 'Feet' }] })),
        row('Inside walls', len(P.wallT, (v) => set('Inside wall thickness', () => { P.wallT = v; }), { min: 2, max: 100 }), 'for new walls'),
        row('Outside walls', len(P.extT, (v) => set('Outside wall thickness', () => { P.extT = v; }), { min: 2, max: 150 }))),
      sec(L.name || 'Floor',
        row('Name', text(L.name, (v) => { if (v && v !== L.name) set('Rename the floor', () => { L.name = v; }); })),
        row('Wall height', len(L.h, (v) => set('Wall height', () => { L.h = v; }), { big: true, min: 150, max: 1500 })),
        row('Floor level', len(L.elev, (v) => set('Floor level', () => { L.elev = v; }), { big: true, min: -2000, max: 10000 }), 'above the ground'),
        a.total ? h('div.fpp-total', h('b', fmtArea(a.total, P.units)), h('span', `floor area in ${rooms.length} ${rooms.length === 1 ? 'room' : 'rooms'}`)) : note('Draw walls or rooms with the tools at the top. Rooms are found as soon as walls close around an area.'),
        rooms.length ? h('div.fpp-rooms', ...rooms.map((r) => h('button.fpp-room', { type: 'button', onclick: () => E.select([r.id]), title: 'Select this room' }, h('span', r.name || 'Room'), h('span.dim', fmtArea(r.area, P.units))))) : null),
      sec('Show', show('dims', 'Measurements'), show('area', 'Room areas'), show('size', 'Room sizes'), show('items', 'Furniture'), show('grid', 'Grid'), row('Snap', toggle({ value: P.snap !== false, onChange: (v) => set('Snapping', () => { P.snap = v; }) }), 'hold Alt to place freely')),
      L.trace ? tracePanel(L) : sec('Trace a picture', note('Have a picture of a plan? Put it under your drawing and trace the walls.'), button({ label: 'Choose a picture…', icon: 'image-plus', size: 'sm', onClick: () => E.traceImage() })),
    ];
  }
  function tracePanel(L) {
    const t = L.trace;
    return sec('Picture underneath',
      slider({ label: 'See-through', min: 5, max: 100, value: Math.round((t.opacity ?? 0.5) * 100), unit: '%', onInput: (v) => { t.opacity = v / 100; E.redraw(); }, onChange: (v) => set('Picture opacity', () => { t.opacity = v / 100; }, true) }),
      h('div.fpp-btns', button({ label: 'Set its scale', icon: 'ruler', size: 'sm', title: 'Click two points you know the distance between', onClick: () => E.setTool('calibrate') }),
        button({ label: t.hidden ? 'Show' : 'Hide', icon: t.hidden ? 'eye' : 'eye-off', size: 'sm', onClick: () => set(t.hidden ? 'Show the picture' : 'Hide the picture', () => { t.hidden = !t.hidden; }) }),
        button({ label: 'Remove', icon: 'trash-2', size: 'sm', onClick: () => set('Remove the picture', () => { delete L.trace; }) })),
      note(t.scaled ? 'The picture is to scale.' : 'Set its scale so walls you trace have the right lengths.'));
  }

  /* ---------- a room ---------- */
  function roomPanel(r, L) {
    const s = E.shapes().get(r.id); if (!s) return [note('This room changed. Select it again.')];
    const guess = M.guessRoomName(L, s, ITEMS); const box = M.roomBox(s);
    const per = s.inner.reduce((t, p, i) => t + G.dist(p, s.inner[(i + 1) % s.inner.length]), 0);
    const inside = L.items.filter((it) => G.inPoly([it.x, it.y], s.inner));
    return [
      sec('Room',
        row('Name', text(r.name, (v) => set('Name a room', () => { r.name = v; }), { placeholder: guess, list: [...new Set([guess, ...ROOM_NAMES])] })),
        !r.name && guess !== 'Room' ? h('button.fpp-chip', { type: 'button', onclick: () => set('Name a room', () => { r.name = guess; }) }, icon('sparkles', 13), `Call it “${guess}”`) : null,
        h('div.fpp-total', h('b', fmtArea(s.area, units())), h('span', box ? `${fmtLen(box.w, units())} × ${fmtLen(box.d, units())} inside` : `${fmtLen(per, units())} around`)),
        inside.length ? note(`${inside.length} ${inside.length === 1 ? 'thing' : 'things'} in it: ${[...new Set(inside.map((it) => itemName(it)))].slice(0, 6).join(', ')}${inside.length > 6 ? '…' : ''}`) : null),
      sec('Floor',
        h('div.fpp-floors', ...Object.entries(FLOORS).map(([k, f]) => h('button.fpp-floor' + ((r.floor || 'none') === k && !r.floorColor ? '.on' : ''), { type: 'button', title: f.name, onclick: () => set('Floor', () => { r.floor = k; delete r.floorColor; }) }, h('span.fpp-fsw', { style: { background: f.color || 'var(--bg-2)' }, dataset: { pat: f.pattern || '' } }), h('span', f.name)))),
        row('Own colour', colorInput({ value: safeColor(r.floorColor, FLOORS[r.floor]?.color || '#d8b98e'), onChange: (v) => set('Floor colour', () => { r.floorColor = v; }) }))),
      sec('', h('div.fpp-btns',
        button({ label: 'Furnish it', icon: 'sparkles', size: 'sm', title: 'Suggest furniture for this room. You choose what stays.', onClick: () => E.furnish(r.id) }),
        button({ label: 'Its walls', icon: 'square-dashed', size: 'sm', title: 'Select the walls around this room', onClick: () => E.select(s.walls) }),
        button({ label: 'Rename', icon: 'pencil', size: 'sm', onClick: () => E.renameRoom(r) }))),
    ];
  }

  /* ---------- walls ---------- */
  function wallPanel(w, L) {
    const Lw = G.wallLen(w); const ops = L.openings.filter((o) => o.wall === w.id);
    return [
      sec('Wall',
        row('Length', len(Lw, (v) => E.setWallLength(w, v), { big: true, min: 10 })),
        row('Thickness', len(w.t, (v) => set('Wall thickness', () => { w.t = v; }), { min: 2, max: 150 })),
        row('Height', len(w.h ?? L.h, (v) => set('Wall height', () => { if (Math.abs(v - L.h) < 0.5) delete w.h; else w.h = v; }), { big: true, min: 10, max: 1500 }), w.h != null ? 'own height' : 'same as the floor'),
        row('Outside wall', toggle({ value: !!w.ext, onChange: (v) => set(v ? 'Make it an outside wall' : 'Make it an inside wall', () => { if (v) { w.ext = true; if (w.t < E.plan().extT) w.t = E.plan().extT; } else { delete w.ext; } }) })),
        row('Paint', swatches(PAINT, w.color, (c) => set('Wall colour', () => { w.color = c; }))),
        ops.length ? note(`${ops.length} ${ops.length === 1 ? 'door or window' : 'doors and windows'} in this wall.`) : null),
      sec('', h('div.fpp-btns',
        button({ label: 'Door', icon: 'door-open', size: 'sm', title: 'Put a door in the middle of this wall', onClick: () => E.addOpeningTo(w, 'door') }),
        button({ label: 'Window', icon: 'window-frame', size: 'sm', title: 'Put a window in the middle of this wall', onClick: () => E.addOpeningTo(w, 'window') }),
        button({ label: 'Split', icon: 'scissors', size: 'sm', title: 'Split the wall in the middle, so you can move its parts', onClick: () => E.splitWall(w) }),
        button({ label: 'Delete', icon: 'trash-2', size: 'sm', onClick: () => E.removeSelection() }))),
    ];
  }

  /* ---------- a door or window ---------- */
  function openingPanel(o, L) {
    const w = M.wallById(L, o.wall); if (!w) return [];
    const Lw = G.wallLen(w); const door = M.isDoor(o); const swing = ['door', 'double', 'french'].includes(o.kind);
    const kinds = Object.entries(M.OPENINGS).filter(([, k]) => door === !['Window', 'Picture window', 'Tall window'].includes(k.name));
    return [
      sec(door ? 'Door' : 'Window',
        h('div.fpp-kinds', ...kinds.map(([k, def]) => h('button.fpp-kind' + (o.kind === k ? '.on' : ''), { type: 'button', onclick: () => set('Change the kind', () => { o.kind = k; }) }, icon(def.icon, 15), h('span', def.name)))),
        row('Width', len(o.w, (v) => set('Width', () => { o.w = Math.min(v, Lw - 4); G.clampOpenings(L); }), { min: 20, max: Lw - 4 })),
        row('Height', len(o.h, (v) => set('Height', () => { o.h = v; }), { min: 20, max: 1000 })),
        !door ? row('Above the floor', len(o.sill ?? 90, (v) => set('Height above the floor', () => { o.sill = v; }), { min: 0, max: 1000 })) : null,
        row('From one end', len(o.at - o.w / 2, (v) => set('Move along the wall', () => { o.at = v + o.w / 2; G.clampOpenings(L); }), { min: 0, max: Lw })),
        row('From the other', len(Lw - o.at - o.w / 2, (v) => set('Move along the wall', () => { o.at = Lw - v - o.w / 2; G.clampOpenings(L); }), { min: 0, max: Lw })),
        swing || o.kind === 'garage' ? row('Opens', h('div.fpp-btns', button({ label: 'Other side', icon: 'flip-vertical-2', size: 'sm', title: 'Open toward the other side of the wall (F)', onClick: () => set('Flip the door', () => { o.flip = !o.flip; }) }),
          o.kind === 'door' ? button({ label: 'Other hand', icon: 'flip-horizontal-2', size: 'sm', title: 'Hinges on the other end (Shift+F)', onClick: () => set('Swap the hinges', () => { o.hinge = o.hinge === 'end' ? 'start' : 'end'; }) }) : null)) : null),
      sec('', h('div.fpp-btns', button({ label: 'Delete', icon: 'trash-2', size: 'sm', onClick: () => E.removeSelection() }))),
    ];
  }

  /* ---------- furniture ---------- */
  function itemPanel(it) {
    const def = ITEMS[it.type] || {};
    return [
      sec(def.name || 'Item',
        h('div.fpp-itemhead', ITEMS[it.type] ? itemThumb(it.type, 44) : null, text(it.label, (v) => set('Name', () => { if (v) it.label = v; else delete it.label; }), { placeholder: def.name || 'Name' })),
        row('Width', len(it.w, (v) => set('Width', () => { it.w = v; }), { min: 2, max: 5000 })),
        row('Depth', len(it.d, (v) => set('Depth', () => { it.d = v; }), { min: 2, max: 5000 })),
        row('Height', len(it.h, (v) => set('Height', () => { it.h = v; }), { min: 1, max: 2000 })),
        row('Off the floor', len(it.elev || 0, (v) => set('Height off the floor', () => { if (v) it.elev = v; else delete it.elev; }), { min: 0, max: 2000 })),
        row('Turned', h('div.fpp-btns', degrees(it.rot || 0, (v) => set('Turn', () => { it.rot = Math.round(v * 100) / 100; })), button({ icon: 'rotate-ccw', size: 'sm', title: 'Turn left 90° ([)', onClick: () => E.rotateSelection(-90) }), button({ icon: 'rotate-cw', size: 'sm', title: 'Turn right 90° (])', onClick: () => E.rotateSelection(90) }))),
        row('Colour', swatches(FABRIC, it.color || def.color, (c) => set('Colour', () => { it.color = c; }))),
        row('Locked', toggle({ value: !!it.locked, onChange: (v) => set(v ? 'Lock' : 'Unlock', () => { if (v) it.locked = true; else delete it.locked; }) }), 'can’t be moved by mistake')),
      sec('', h('div.fpp-btns', button({ label: 'Duplicate', icon: 'copy-plus', size: 'sm', onClick: () => E.duplicate() }), button({ label: 'Delete', icon: 'trash-2', size: 'sm', onClick: () => E.removeSelection() }))),
    ];
  }

  /* ---------- text and measurements ---------- */
  function labelPanel(lb) {
    return [sec('Text',
      row('Text', text(lb.text, (v) => { if (v) set('Change text', () => { lb.text = v.slice(0, 200); }); })),
      row('Size', len(lb.size || 24, (v) => set('Text size', () => { lb.size = v; }), { min: 2, max: 1000 }), 'on the plan'),
      row('Colour', swatches(['#15171b', '#4a515e', '#b42318', '#1d4ed8', '#047857', '#a16207'], lb.color || '#15171b', (c) => set('Text colour', () => { lb.color = c; }))),
      h('div.fpp-btns', button({ label: 'Delete', icon: 'trash-2', size: 'sm', onClick: () => E.removeSelection() })))];
  }
  function dimPanel(m) {
    return [sec('Measurement',
      h('div.fpp-total', h('b', fmtLen(G.dist(m.a, m.b), units(), { precise: true })), h('span', 'between the two ends')),
      row('Length', len(G.dist(m.a, m.b), (v) => set('Measurement length', () => { const d = G.norm(G.sub(m.b, m.a)) || [1, 0]; m.b = G.rp(G.add(m.a, G.mul(d, v))); }), { big: true, min: 1 })),
      note('Drag its ends to measure something else. It is shown in exports too.'),
      h('div.fpp-btns', button({ label: 'Delete', icon: 'trash-2', size: 'sm', onClick: () => E.removeSelection() })))];
  }
  function multiPanel(sel) {
    const count = (k) => sel.filter((x) => x.kind === k).length; const items = sel.filter((x) => x.kind === 'item').map((x) => x.obj);
    const parts = [['wall', 'wall'], ['opening', 'door or window', 'doors and windows'], ['item', 'piece of furniture', 'pieces of furniture'], ['room', 'room'], ['label', 'text'], ['dim', 'measurement']].map(([k, one, many]) => { const n = count(k); return n ? `${n} ${n === 1 ? one : many || one + 's'}` : null; }).filter(Boolean);
    return [sec(`${sel.length} selected`, note(parts.join(', ')),
      items.length ? row('Colour', swatches(FABRIC, null, (c) => set('Colour', () => { for (const it of items) it.color = c; }))) : null,
      h('div.fpp-btns', items.length ? button({ icon: 'rotate-cw', label: 'Turn', size: 'sm', onClick: () => E.rotateSelection(90) }) : null, button({ label: 'Duplicate', icon: 'copy-plus', size: 'sm', onClick: () => E.duplicate() }), button({ label: 'Delete', icon: 'trash-2', size: 'sm', onClick: () => E.removeSelection() })))];
  }
  return { el, render };
}
