// Radial menus and the quick menu for Enterprise 3D's Studio workspace.
// Radial menu: press the right mouse button in a view and a ring of choices opens around the pointer; move toward one
// and let go to choose it (or click it, if you let go without moving). A short list below the ring holds more.
// Quick menu: hold Space and every menu opens around the pointer, with the layouts and workspaces.
import { h, injectCSS, clamp } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { dropdown } from '../../core/ui.js';

const CSS = `
.str-wrap { position: fixed; inset: 0; z-index: 900; }
.str-wrap.passive { pointer-events: none; }
.str-svg { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; overflow: visible; }
.str-hub { position: absolute; width: 14px; height: 14px; margin: -7px 0 0 -7px; border-radius: 50%; border: 2px solid rgba(255,255,255,.85); background: rgba(20,22,27,.6); box-shadow: 0 1px 4px #000; pointer-events: none; }
.str-item { position: absolute; transform: translate(-50%, -50%); display: flex; align-items: center; gap: 6px; padding: 5px 10px 5px 8px; border-radius: 999px; background: rgba(28,31,38,.94); color: #e6e9ef; font-size: 12.5px; white-space: nowrap; box-shadow: 0 4px 14px rgba(0,0,0,.45); border: 1px solid rgba(255,255,255,.08); pointer-events: auto; cursor: pointer; user-select: none; }
.str-item.hot { background: var(--accent); color: #0b0c0f; border-color: transparent; }
.str-item.off { opacity: .45; cursor: default; }
.str-item .k { font-size: 10.5px; opacity: .65; margin-left: 2px; }
.str-list { position: absolute; min-width: 190px; padding: 4px; border-radius: 10px; background: rgba(28,31,38,.96); box-shadow: 0 6px 20px rgba(0,0,0,.5); border: 1px solid rgba(255,255,255,.08); pointer-events: auto; }
.str-row { display: flex; align-items: center; gap: 8px; height: 26px; padding: 0 8px; border-radius: 6px; color: #dfe3ea; font-size: 12.5px; cursor: pointer; white-space: nowrap; }
.str-row.hot, .str-row:hover { background: rgba(255,255,255,.09); color: #fff; }
.str-row.off { opacity: .45; cursor: default; }
.str-row .k { margin-left: auto; font-size: 11px; color: #9aa3b2; padding-left: 14px; }
.str-head { font-size: 10.5px; font-weight: 700; letter-spacing: .05em; text-transform: uppercase; color: #8d96a6; padding: 6px 8px 3px; }
.stq { position: fixed; z-index: 890; padding: 10px; border-radius: 14px; background: rgba(22,24,30,.97); box-shadow: 0 14px 40px rgba(0,0,0,.55); border: 1px solid rgba(255,255,255,.08); display: flex; flex-direction: column; gap: 8px; color: #e6e9ef; }
.stq-row { display: flex; flex-wrap: wrap; gap: 4px; align-items: center; }
.stq-lbl { font-size: 10.5px; font-weight: 700; letter-spacing: .05em; text-transform: uppercase; color: #8d96a6; width: 82px; flex: none; }
.stq button { all: unset; box-sizing: border-box; display: inline-flex; align-items: center; gap: 5px; height: 26px; padding: 0 9px; border-radius: 7px; background: rgba(255,255,255,.05); font-size: 12.5px; cursor: pointer; color: #e1e5ec; }
.stq button:hover, .stq button.open { background: rgba(255,255,255,.12); color: #fff; }
.stq button.on { background: color-mix(in srgb, var(--accent) 30%, transparent); color: #fff; }
.stq-menus button { font-weight: 600; }
`;
const R = 96; // ring radius
const DIRS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

/**
 * A radial menu at (x, y). ring: up to 8 choices, from the top going clockwise ({ label, icon, key, run, disabled } or null);
 * list: menu items shown below the ring ({ label, icon, shortcut, run, disabled } | '-' | { header }).
 * Returns { move(e), up(e, moved), close(), open }.
 */
export function radialMenu({ x, y, ring = [], list = [], onClose }) {
  injectCSS('studio-radial', CSS);
  const cx = clamp(x, R + 90, innerWidth - R - 90), cy = clamp(y, R + 24, innerHeight - R - 24);
  const wrap = h('div.str-wrap.passive'); const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg'); svg.classList.add('str-svg');
  const line = document.createElementNS(NS, 'line'); line.setAttribute('stroke', 'rgba(255,255,255,.7)'); line.setAttribute('stroke-width', '1.5'); line.setAttribute('x1', cx); line.setAttribute('y1', cy); line.setAttribute('x2', cx); line.setAttribute('y2', cy);
  const ringC = document.createElementNS(NS, 'circle'); ringC.setAttribute('cx', cx); ringC.setAttribute('cy', cy); ringC.setAttribute('r', R); ringC.setAttribute('fill', 'none'); ringC.setAttribute('stroke', 'rgba(255,255,255,.08)'); ringC.setAttribute('stroke-width', '26');
  svg.append(ringC, line); wrap.append(svg, h('div.str-hub', { style: { left: cx + 'px', top: cy + 'px' } }));
  const items = ring.slice(0, 8).map((it, i) => {
    if (!it) return null; const a = (-90 + i * 45) * Math.PI / 180; const px = cx + Math.cos(a) * R * (i % 2 ? 1.08 : 1), py = cy + Math.sin(a) * R * (i % 4 === 2 ? 0.86 : 1);
    const el = h('div.str-item' + (it.disabled ? '.off' : ''), { style: { left: px + 'px', top: py + 'px' }, title: it.title || '', onclick: (e) => { e.stopPropagation(); choose(it); } }, it.icon ? icon(it.icon, 14) : null, h('span', it.label), it.key ? h('span.k', it.key) : null);
    wrap.append(el); return { it, el, i };
  });
  const rows = [];
  if (list.length) {
    const box = h('div.str-list');
    for (const it of list) {
      if (!it) continue; if (it === '-') { box.append(h('div', { style: 'height:1px;background:rgba(255,255,255,.08);margin:4px 6px' })); continue; }
      if (it.header) { box.append(h('div.str-head', it.header)); continue; }
      const el = h('div.str-row' + (it.disabled ? '.off' : ''), { onclick: (e) => { e.stopPropagation(); choose(it); } }, icon(it.icon || 'dot', 14), h('span', it.label), it.shortcut ? h('span.k', it.shortcut) : null);
      rows.push({ it, el }); box.append(el);
    }
    wrap.append(box);
    const bw = 210, top = cy + R + 26; box.style.left = clamp(cx - bw / 2, 6, innerWidth - bw - 6) + 'px';
    box.style.top = Math.min(top, innerHeight - Math.min(innerHeight - 12, list.length * 26 + 12) - 6) + 'px';
    if (top + list.length * 26 > innerHeight) { box.style.top = ''; box.style.bottom = '6px'; }
  }
  document.body.append(wrap);
  let hot = null, open = true, clickMode = false;
  function setHot(n) { if (hot === n) return; if (hot) hot.el.classList.remove('hot'); hot = n; if (hot) hot.el.classList.add('hot'); }
  function pick(e) {
    const dx = e.clientX - cx, dy = e.clientY - cy; const d = Math.hypot(dx, dy);
    const row = rows.find((r) => { const b = r.el.getBoundingClientRect(); return e.clientX >= b.left && e.clientX <= b.right && e.clientY >= b.top && e.clientY <= b.bottom; });
    if (row) return row;
    if (d < 26) return null;
    const ang = (Math.atan2(dy, dx) * 180 / Math.PI + 90 + 360 + 22.5) % 360; const i = Math.floor(ang / 45);
    return items[i] || null;
  }
  function move(e) { if (!open) return; line.setAttribute('x2', e.clientX); line.setAttribute('y2', e.clientY); setHot(pick(e)); }
  function choose(it) { if (!it || it.disabled) return; close(); it.run?.(); it.onClick?.(); }
  function close() { if (!open) return; open = false; wrap.remove(); removeEventListener('keydown', onKey, true); removeEventListener('pointerdown', onDown, true); removeEventListener('pointermove', move, true); onClose?.(); }
  function onKey(e) { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } }
  function onDown(e) { if (!e.target.closest?.('.str-item, .str-row')) { e.preventDefault(); e.stopPropagation(); close(); } }
  addEventListener('keydown', onKey, true);
  return {
    move,
    /** The button was let go: choose what is under the pointer, or (without moving) keep the menu open to click. */
    up(e, moved) {
      if (!open) return;
      if (moved) { const n = pick(e); if (n) choose(n.it); else close(); return; }
      clickMode = true; wrap.classList.remove('passive'); line.setAttribute('x2', cx); line.setAttribute('y2', cy);
      addEventListener('pointerdown', onDown, true); addEventListener('pointermove', move, true);
    },
    close, get open() { return open; }, get clickMode() { return clickMode; },
  };
}

/**
 * The quick menu at (x, y): the menu bar's menus as buttons (each opens its menu), and rows of quick choices
 * ([{ label, buttons: [{ label, icon, on, run, title }] }]). Returns { close(), el, busy } (busy: a menu from it is open).
 */
export function quickMenu({ x, y, menus = [], rows = [] }) {
  injectCSS('studio-radial', CSS);
  const el = h('div.stq', { onpointerdown: (e) => e.stopPropagation() });
  let openMenu = null;
  const mrow = h('div.stq-row.stq-menus', ...menus.map((m) => {
    const b = h('button', { type: 'button', onclick: () => show(b, m), onpointerenter: () => { if (openMenu?.isConnected) show(b, m); } }, m.label);
    return b;
  }));
  function show(b, m) { for (const x of mrow.children) x.classList.toggle('open', x === b); openMenu = dropdown(b, typeof m.items === 'function' ? m.items() : m.items, { minWidth: 230 }); }
  el.append(mrow);
  for (const r of rows) el.append(h('div.stq-row', h('span.stq-lbl', r.label), ...r.buttons.map((b) => h('button' + (b.on ? '.on' : ''), { type: 'button', title: b.title || '', onclick: () => { close(); b.run(); } }, b.icon ? icon(b.icon, 14) : null, b.label ? h('span', b.label) : null))));
  document.body.append(el);
  const r = el.getBoundingClientRect();
  el.style.left = clamp(x - r.width / 2, 6, innerWidth - r.width - 6) + 'px'; el.style.top = clamp(y - 22, 6, innerHeight - r.height - 6) + 'px';
  function close() { el.remove(); }
  return { el, close, get busy() { return !!openMenu?.isConnected; } };
}
