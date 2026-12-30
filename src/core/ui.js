// Enterprise UI kit: buttons, inputs, menus, dialogs, toasts, tooltips.
import { h, clear, clamp, drag, kbd, escapeHtml, round } from './dom.js';
import { icon } from './icons.js';
import { device } from './device.js';

/* ---------------- Buttons ---------------- */
export function button({ icon: ic, label, title, onClick, variant = '', size = '', active = false, disabled = false, kbd: k, cls = '', iconRight } = {}) {
  const b = h('button', {
    class: ['btn', variant && 'btn-' + variant, size && 'btn-' + size, active && 'active', !label && 'btn-icon', cls].filter(Boolean).join(' '),
    type: 'button', disabled, 'aria-label': title || label || '', dataset: title ? { tip: title + (k ? '  ' + kbd(k) : '') } : {},
    onclick: (e) => { if (!b.disabled) onClick?.(e); },
  }, ic ? icon(ic, size === 'lg' ? 18 : 16) : null, label ? h('span', label) : null, iconRight ? icon(iconRight, 14) : null);
  return b;
}
export const iconBtn = (ic, title, onClick, opts = {}) => button({ icon: ic, title, onClick, variant: 'ghost', ...opts });
export const sep = () => h('div.sep');
export const spacer = () => h('div.spacer');
export const toolbar = (...items) => h('div.toolbar', items);

/* ---------------- Inputs ---------------- */
export function field(label, control, { hint, inline = true } = {}) {
  // A <label> passes clicks on its text to the first button inside, so groups of buttons get a plain box.
  const hasButton = control instanceof Element && (control.matches('button') || control.querySelector('button'));
  return h(hasButton ? 'div' : 'label', { class: 'field' + (inline ? ' inline' : '') }, h('span.field-label', label), control, hint ? h('span.field-hint', hint) : null);
}

export function slider({ label, min = 0, max = 100, step = 1, value = 0, onInput, onChange, format, unit = '', reset, cls = '' } = {}) {
  const fmt = format || ((v) => round(v, step < 1 ? (step < 0.1 ? 2 : 1) : 0) + unit);
  const out = h('span.slider-val');
  const input = h('input', { type: 'range', min, max, step, value });
  const def = reset ?? value;
  const paint = () => { const p = ((input.value - min) / (max - min)) * 100; input.style.setProperty('--p', p + '%'); out.textContent = fmt(+input.value); };
  input.addEventListener('input', () => { paint(); onInput?.(+input.value); });
  input.addEventListener('change', () => onChange?.(+input.value));
  const el = h('div', { class: 'slider ' + cls, ondblclick: () => { input.value = def; paint(); onInput?.(def); onChange?.(def); }, dataset: { tip: 'Double-click to reset' } },
    label ? h('div.slider-head', h('span', label), out) : null, input, label ? null : out);
  paint();
  return { el, input, get: () => +input.value, set: (v) => { input.value = v; paint(); } };
}

export function num({ value = 0, min = -Infinity, max = Infinity, step = 1, onChange, width = 64, title, suffix } = {}) {
  const i = h('input.num', { type: 'number', value, step, style: { width: width + 'px' }, title: title || '' });
  if (isFinite(min)) i.min = min; if (isFinite(max)) i.max = max;
  const commit = () => { let v = parseFloat(i.value); if (isNaN(v)) v = value; v = clamp(v, min, max); i.value = v; value = v; onChange?.(v); };
  i.addEventListener('change', commit);
  i.addEventListener('keydown', (e) => { if (e.key === 'Enter') { commit(); i.blur(); } e.stopPropagation(); });
  // Drag on the input label area to scrub (alt-drag).
  i.addEventListener('pointerdown', (e) => {
    if (!e.altKey) return; e.preventDefault(); const start = parseFloat(i.value) || 0;
    drag(e, (dx) => { i.value = round(clamp(start + Math.round(dx / 2) * step, min, max), 4); onChange?.(+i.value); });
  });
  if (suffix) return h('span.num-wrap', i, h('span.num-suffix', suffix));
  return i;
}

export function textInput({ value = '', placeholder = '', onInput, onChange, onEnter, type = 'text', cls = '', autofocus, id, spellcheck } = {}) {
  const i = h('input', { type, value, placeholder, class: 'input ' + cls, id, spellcheck: spellcheck ?? false, autocomplete: 'off' });
  i.addEventListener('input', () => onInput?.(i.value));
  i.addEventListener('change', () => onChange?.(i.value));
  i.addEventListener('keydown', (e) => { if (e.key === 'Enter' && onEnter) { e.preventDefault(); onEnter(i.value, e); } e.stopPropagation(); });
  if (autofocus) setTimeout(() => i.focus(), 30);
  return i;
}
export function textArea({ value = '', placeholder = '', onInput, rows = 4, cls = '' } = {}) {
  const t = h('textarea', { class: 'input ' + cls, placeholder, rows }); t.value = value;
  t.addEventListener('input', () => onInput?.(t.value)); t.addEventListener('keydown', (e) => e.stopPropagation());
  return t;
}

export function select({ options = [], value, onChange, cls = '', title } = {}) {
  const s = h('select', { class: 'select ' + cls, title: title || '' });
  const fill = (opts) => {
    clear(s);
    for (const o of opts) {
      if (o && o.group) { const g = h('optgroup', { label: o.group }); for (const x of o.options) g.appendChild(optEl(x)); s.appendChild(g); }
      else s.appendChild(optEl(o));
    }
    if (value != null) s.value = value;
  };
  const optEl = (o) => { const v = typeof o === 'object' ? o.value : o; return h('option', { value: v, disabled: !!o?.disabled }, typeof o === 'object' ? o.label ?? o.value : o); };
  fill(options);
  s.addEventListener('change', () => onChange?.(s.value));
  s.setOptions = (opts, v) => { if (v !== undefined) value = v; else value = s.value; fill(opts); };
  return s;
}

export function toggle({ value = false, onChange, label, title } = {}) {
  const i = h('input', { type: 'checkbox', checked: value, role: 'switch' });
  i.addEventListener('change', () => onChange?.(i.checked));
  const el = h('label.toggle', { dataset: title ? { tip: title } : {} }, i, h('span.toggle-track', h('span.toggle-knob')), label ? h('span.toggle-label', label) : null);
  el.set = (v) => { i.checked = v; }; el.get = () => i.checked;
  return el;
}

export function colorInput({ value = '#ffffff', onChange, onInput, title = 'Color' } = {}) {
  const i = h('input', { type: 'color', value: normHex(value) });
  const sw = h('span.swatch', { style: { background: value } });
  i.addEventListener('input', () => { sw.style.background = i.value; onInput?.(i.value); });
  i.addEventListener('change', () => onChange?.(i.value));
  const el = h('label.color-input', { dataset: { tip: title } }, sw, i);
  el.set = (v) => { i.value = normHex(v); sw.style.background = v; }; el.get = () => i.value;
  return el;
}
function normHex(v) { if (/^#[0-9a-f]{6}$/i.test(v)) return v; if (/^#[0-9a-f]{3}$/i.test(v)) return '#' + v.slice(1).split('').map((c) => c + c).join(''); return '#ffffff'; }

export function segmented({ options = [], value, onChange, cls = '' } = {}) {
  const el = h('div', { class: 'segmented ' + cls, role: 'tablist' });
  const btns = options.map((o) => {
    const b = h('button', { type: 'button', class: o.value === value ? 'on' : '', disabled: !!o.disabled, dataset: o.title ? { tip: o.title } : {}, onclick: () => { set(o.value); onChange?.(o.value); } },
      o.icon ? icon(o.icon, 15) : null, o.label ? h('span', o.label) : null);
    b._v = o.value; return b;
  });
  el.append(...btns);
  const set = (v) => { value = v; btns.forEach((b) => b.classList.toggle('on', b._v === v)); };
  el.set = set; el.get = () => value;
  return el;
}

export function tabs({ items, value, onChange, cls = '' }) {
  const el = h('div', { class: 'tabs ' + cls });
  const set = (v) => { value = v; for (const b of el.children) b.classList.toggle('on', b._v === v); };
  for (const it of items) {
    const b = h('button.tab', { type: 'button', onclick: () => { set(it.value); onChange?.(it.value); } }, it.icon ? icon(it.icon, 14) : null, h('span', it.label));
    b._v = it.value; el.appendChild(b);
  }
  set(value); el.set = set;
  return el;
}

export function section(title, body, { open = true, actions = [], cls = '' } = {}) {
  const content = h('div.section-body', body);
  const el = h('div', { class: 'section ' + (open ? 'open ' : '') + cls },
    h('div.section-head', { onclick: (e) => { if (e.target.closest('button')) return; el.classList.toggle('open'); } },
      icon('chevron-right', 14, 'section-chev'), h('span.section-title', title), h('div.section-actions', actions)),
    content);
  el.body = content;
  return el;
}

export function emptyState({ icon: ic = 'sparkles', title, text, actions = [] }) {
  return h('div.empty', h('div.empty-icon', icon(ic, 28)), h('div.empty-title', title), text ? h('div.empty-text', text) : null, actions.length ? h('div.empty-actions', actions) : null);
}

export function badge(text, kind = '') { return h('span', { class: 'badge ' + kind }, text); }
export function kbdEl(text) { return h('kbd', kbd(text)); }
export function spinner(size = 16) { return h('span.spinner', { style: { width: size + 'px', height: size + 'px' } }); }

/* ---------------- Menus ---------------- */
let openMenus = [], menuBackDone = null;
export function closeMenus() { openMenus.forEach((m) => m.remove()); openMenus = []; menuBackDone?.(); menuBackDone = null; }

function menuRow(it) {
  return h('div', {
    class: 'menu-item' + (it.disabled ? ' disabled' : '') + (it.danger ? ' danger' : '') + (it.submenu ? ' has-sub' : ''), role: 'menuitem', tabindex: -1,
  },
    h('span.menu-check', it.checked ? icon('check', 14) : it.icon ? icon(it.icon, 15) : null),
    h('span.menu-label', it.label, it.hint ? h('span.menu-hint', it.hint) : null),
    it.shortcut ? h('span.menu-kbd', kbd(it.shortcut)) : null,
    it.submenu ? icon('chevron-right', 14, 'menu-sub-chev') : null);
}

/** On a narrow screen a menu is a sheet from the bottom of the screen; a submenu takes its place, with a row to go back. */
function showMenuSheet(items, { onClose, title } = {}) {
  closeMenus();
  const sheet = h('div.menu.menu-sheet', { role: 'menu', tabindex: -1 });
  // A tap on the dimmed backdrop only closes the sheet: it closes on click, so the tap never reaches what is underneath.
  const backdrop = h('div.menu-sheet-backdrop', { onclick: (e) => { if (e.target === backdrop && !strayClick(e)) { e.stopPropagation(); closeMenus(); } } }, sheet);
  const trail = [];
  const render = (list, heading) => {
    clear(sheet);
    if (trail.length) sheet.append(h('div.menu-item.menu-back', { role: 'menuitem', tabindex: -1, onclick: (e) => { e.stopPropagation(); if (strayClick(e)) return; const prev = trail.pop(); render(prev.list, prev.heading); } }, h('span.menu-check', icon('chevron-left', 16)), h('span.menu-label', heading)));
    else if (heading) sheet.append(h('div.menu-header', heading));
    for (const it of list) {
      if (!it) continue;
      if (it === '-' || it.sep) { sheet.append(h('div.menu-sep')); continue; }
      if (it.header) { sheet.append(h('div.menu-header', it.header)); continue; }
      const row = menuRow(it);
      row.addEventListener('click', (e) => {
        e.stopPropagation(); if (it.disabled || strayClick(e)) return;
        if (it.submenu) { trail.push({ list, heading }); render(typeof it.submenu === 'function' ? it.submenu() : it.submenu, it.label); sheet.scrollTop = 0; return; }
        closeMenus(); onClose?.(); it.onClick?.(e);
      });
      sheet.append(row);
    }
  };
  render(items, title);
  sheet.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') { e.preventDefault(); closeMenus(); onClose?.(); } });
  document.body.appendChild(backdrop); openMenus.push(backdrop);
  menuBackDone = device.overlay(() => { closeMenus(); onClose?.(); });
  setTimeout(() => sheet.focus({ preventScroll: true }), 0);
  return sheet;
}

/**
 * Show a menu. items: [{label, icon, shortcut, onClick, submenu:[...], disabled, checked, danger, hint}, '-' (separator), {header:'Title'}]
 */
export function showMenu(x, y, items, { parent = null, minWidth = 200, onClose, title } = {}) {
  if (!parent && device.compact) return showMenuSheet(items, { onClose, title });
  if (!parent) closeMenus();
  const el = h('div.menu', { role: 'menu', style: { minWidth: minWidth + 'px' } });
  let active = -1; const rows = [];
  for (const it of items) {
    if (!it) continue;
    if (it === '-' || it.sep) { el.appendChild(h('div.menu-sep')); continue; }
    if (it.header) { el.appendChild(h('div.menu-header', it.header)); continue; }
    const row = menuRow(it);
    const openSub = () => {
      if (!it.submenu) return; [...el.querySelectorAll('.menu-item.sub-open')].forEach((r) => r.classList.remove('sub-open'));
      const idx = openMenus.indexOf(el); openMenus.slice(idx + 1).forEach((m) => m.remove()); openMenus.length = idx + 1;
      const r = row.getBoundingClientRect(); row.classList.add('sub-open');
      showMenu(r.right - 4, r.top - 5, typeof it.submenu === 'function' ? it.submenu() : it.submenu, { parent: el, minWidth: it.subWidth || 180 });
    };
    row.addEventListener('mouseenter', () => { setActive(rows.indexOf(row)); if (it.submenu) openSub(); else { const idx = openMenus.indexOf(el); openMenus.slice(idx + 1).forEach((m) => m.remove()); openMenus.length = idx + 1; } });
    row.addEventListener('click', (e) => { e.stopPropagation(); if (it.disabled || strayClick(e)) return; if (it.submenu) { openSub(); return; } closeMenus(); onClose?.(); it.onClick?.(e); });
    row._it = it; row._openSub = openSub; rows.push(row); el.appendChild(row);
  }
  const setActive = (i) => { rows.forEach((r, j) => r.classList.toggle('active', j === i)); active = i; };
  el.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'ArrowDown') { e.preventDefault(); let i = active; do { i = (i + 1) % rows.length; } while (rows[i]._it.disabled && i !== active); setActive(i); rows[i].focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); let i = active < 0 ? rows.length : active; do { i = (i - 1 + rows.length) % rows.length; } while (rows[i]._it.disabled && i !== active); setActive(i); rows[i].focus(); }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); rows[active]?.click(); }
    else if (e.key === 'ArrowRight') { rows[active]?._openSub(); }
    else if (e.key === 'Escape' || e.key === 'ArrowLeft') { e.preventDefault(); el.remove(); openMenus = openMenus.filter((m) => m !== el); if (!parent) onClose?.(); }
  });
  document.body.appendChild(el); openMenus.push(el);
  if (!parent) menuBackDone = device.overlay(() => { closeMenus(); onClose?.(); });
  const r = el.getBoundingClientRect();
  const vw = innerWidth, vh = innerHeight;
  let left = x, top = y;
  if (left + r.width > vw - 6) left = parent ? Math.max(6, x - r.width - (parent.getBoundingClientRect().width) + 8) : Math.max(6, vw - r.width - 6);
  if (top + r.height > vh - 6) top = Math.max(6, vh - r.height - 6);
  el.style.left = left + 'px'; el.style.top = top + 'px';
  el.tabIndex = -1; setTimeout(() => el.focus({ preventScroll: true }), 0);
  return el;
}
export function contextMenu(e, items, opts) { e.preventDefault(); e.stopPropagation(); return showMenu(e.clientX, e.clientY, items, opts); }
export function dropdown(anchor, items, opts = {}) {
  const r = anchor.getBoundingClientRect();
  return showMenu(opts.alignRight ? r.right - (opts.minWidth || 200) : r.left, r.bottom + 4, items, opts);
}
let downInMenu = false;
document.addEventListener('pointerdown', (e) => { downInMenu = !!e.target.closest?.('.menu, .menu-sheet-backdrop'); if (!downInMenu) closeMenus(); }, true);
/** A click from a press that began before the menu opened (lifting the finger after a long press opened it, say)
    neither chooses an item nor closes the menu. Keyboard and scripted clicks (detail 0) always count. */
function strayClick(e) { return e.detail > 0 && !downInMenu; }
window.addEventListener('blur', closeMenus);
// A phone keyboard or a browser bar coming and going changes only the height: menus stay open for that.
let menuW = innerWidth;
window.addEventListener('resize', () => { if (innerWidth !== menuW) { menuW = innerWidth; closeMenus(); } });

/* ---------------- Popover ---------------- */
export function popover(anchor, content, { placement = 'bottom', align = 'center', width, onClose, cls = '' } = {}) {
  closePopovers();
  const el = h('div', { class: 'popover ' + cls, style: width ? { width: width + 'px' } : {} }, content);
  document.body.appendChild(el);
  // Layout size, not getBoundingClientRect: the opening animation starts scaled down, which would place it too near the edge.
  const r = anchor.getBoundingClientRect(), pr = { width: el.offsetWidth, height: el.offsetHeight };
  let left = align === 'end' ? r.right - pr.width : r.left + r.width / 2 - pr.width / 2, top = placement === 'top' ? r.top - pr.height - 8 : r.bottom + 8;
  if (placement === 'right') { left = r.right + 8; top = r.top; }
  if (placement === 'left') { left = r.left - pr.width - 8; top = r.top; }
  left = clamp(left, 8, innerWidth - pr.width - 8); top = clamp(top, 8, innerHeight - pr.height - 8);
  el.style.left = left + 'px'; el.style.top = top + 'px';
  let backDone = null;
  const close = () => { if (!el.isConnected) return; el.remove(); backDone?.(); document.removeEventListener('pointerdown', outside, true); onClose?.(); };
  const outside = (e) => { if (!el.contains(e.target) && !anchor.contains(e.target)) close(); };
  backDone = device.overlay(close);
  setTimeout(() => document.addEventListener('pointerdown', outside, true), 0);
  el._close = close; return { el, close };
}
export function closePopovers() { document.querySelectorAll('.popover').forEach((p) => p._close ? p._close() : p.remove()); }

/* ---------------- Dialogs ---------------- */
let modalStack = [];
export function modal({ title, body, actions = [], width = 480, onClose, closable = true, cls = '', icon: ic } = {}) {
  const prevFocus = document.activeElement;
  let backDone = null;
  const close = (result) => { if (!el.isConnected) return; el.classList.add('closing'); setTimeout(() => el.remove(), 120); backDone?.(); window.removeEventListener('keydown', onWinKey); modalStack = modalStack.filter((m) => m !== api); onClose?.(result); prevFocus?.focus?.({ preventScroll: true }); };
  // Escape still closes the dialog when the focus was lost (the control that had it was redrawn).
  const onWinKey = (e) => { if (e.key === 'Escape' && closable && modalStack[modalStack.length - 1] === api && !el.contains(document.activeElement) && !document.querySelector('.menu, .popover')) { e.preventDefault(); close(); } };
  const footer = actions.length ? h('div.modal-foot', actions.map((a) => a instanceof Node ? a : button({ label: a.label, icon: a.icon, variant: a.primary ? 'primary' : a.danger ? 'danger' : '', onClick: async () => { const r = await a.onClick?.(); if (r !== false) close(a.value); } }))) : null;
  const box = h('div', { class: 'modal ' + cls, role: 'dialog', 'aria-modal': 'true', tabIndex: -1, style: { width: `min(${width}px, calc(100vw - 24px))` } },
    title ? h('div.modal-head', ic ? icon(ic, 18) : null, h('div.modal-title', title), closable ? iconBtn('x', 'Close', () => close()) : null) : null,
    h('div.modal-body', body), footer);
  const el = h('div.modal-backdrop', { onpointerdown: (e) => { if (e.target === el && closable) close(); } }, box);
  el.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape' && closable) close();
    if (e.key === 'Enter' && !e.shiftKey && e.target.tagName !== 'TEXTAREA' && !e.target.isContentEditable) {
      const p = footer?.querySelector('.btn-primary'); if (p && e.target.tagName !== 'BUTTON') { e.preventDefault(); p.click(); }
    }
  });
  document.body.appendChild(el); window.addEventListener('keydown', onWinKey);
  if (closable) backDone = device.overlay(() => close());
  // On a touch screen, focusing a text box would pop the keyboard up over the dialog before it has been read.
  setTimeout(() => (box.querySelector(device.touch ? '[autofocus]' : '[autofocus], input, textarea, select') || box.querySelector('.btn-primary') || box).focus?.({ preventScroll: true }), 30);
  const api = { el, box, close }; modalStack.push(api);
  return api;
}

export function ask({ title = 'Enter a value', label, value = '', placeholder = '', okLabel = 'OK', multiline = false } = {}) {
  return new Promise((resolve) => {
    let done = false, m = null;
    // The input keeps keys to itself (so app shortcuts don't fire while typing), so Enter, Ctrl+Enter and Escape are handled here.
    const ok = () => m?.box.querySelector('.modal-foot .btn-primary')?.click();
    const inp = multiline ? textArea({ value, placeholder, rows: 6 }) : textInput({ value, placeholder, onEnter: ok });
    inp.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); m?.close(); } else if (multiline && e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); ok(); } });
    inp.setAttribute('autofocus', ''); // typing is the point of this dialog, so the keyboard comes up on phones too
    m = modal({
      title, width: 420, body: h('div.stack', label ? h('div.muted', label) : null, inp),
      actions: [{ label: 'Cancel', onClick: () => { done = true; resolve(null); } }, { label: okLabel, primary: true, onClick: () => { done = true; resolve(inp.value); } }],
      onClose: () => { if (!done) resolve(null); },
    });
    setTimeout(() => { inp.focus(); inp.select?.(); }, 40);
  });
}

export function confirmDialog({ title = 'Are you sure?', message = '', okLabel = 'OK', danger = false } = {}) {
  return new Promise((resolve) => {
    let done = false;
    modal({ title, width: 420, body: h('div.muted', message), actions: [{ label: 'Cancel', onClick: () => { done = true; resolve(false); } }, { label: okLabel, primary: !danger, danger, onClick: () => { done = true; resolve(true); } }], onClose: () => { if (!done) resolve(false); } });
  });
}

/** Long task overlay with progress bar. */
export function progress({ title = 'Working…', cancellable = true } = {}) {
  const ctrl = new AbortController();
  const bar = h('div.progress-fill'); const label = h('div.progress-label', '');
  const m = modal({ title, width: 420, closable: false, body: h('div.stack', h('div.progress', bar), label), actions: cancellable ? [{ label: 'Cancel', onClick: () => { ctrl.abort(); } }] : [] });
  m.el.classList.add('busy'); // no backdrop blur while work runs: re-blurring the screen on every progress update slows the work down
  return { signal: ctrl.signal, set(p, text) { if (p != null) bar.style.width = clamp(p * 100, 0, 100) + '%'; if (text != null) label.textContent = text; }, close: () => m.close(), get cancelled() { return ctrl.signal.aborted; } };
}

/* ---------------- Toasts ---------------- */
let toastHost;
export function toast(message, { kind = 'info', ms = 3200, action } = {}) {
  if (!toastHost) { toastHost = h('div.toasts', { 'aria-live': 'polite' }); document.body.appendChild(toastHost); }
  const icons = { info: 'info', ok: 'circle-check', warn: 'triangle-alert', error: 'circle-alert' };
  const t = h('div', { class: 'toast ' + kind }, icon(icons[kind] || 'info', 16), h('div.toast-msg', message),
    action ? button({ label: action.label, size: 'sm', variant: 'subtle', onClick: () => { action.onClick(); dismiss(); } }) : null,
    iconBtn('x', 'Dismiss', () => dismiss(), { size: 'sm' }));
  const dismiss = () => { t.classList.add('out'); setTimeout(() => t.remove(), 200); };
  toastHost.appendChild(t);
  if (ms) setTimeout(dismiss, ms);
  return dismiss;
}

/* ---------------- Tooltips (data-tip) ---------------- */
let tipEl, tipTimer, tipTarget;
function showTip(target) {
  const text = target.dataset.tip; if (!text) return;
  if (!tipEl) { tipEl = h('div.tooltip'); document.body.appendChild(tipEl); }
  // Measured at the top left, so its last place (say, near the right edge) does not squeeze it; long tips wrap.
  tipEl.style.left = '0px'; tipEl.style.top = '0px'; tipEl.textContent = text; tipEl.classList.add('show');
  const r = target.getBoundingClientRect(), tr = tipEl.getBoundingClientRect();
  let top = r.bottom + 6, left = r.left + r.width / 2 - tr.width / 2;
  if (target.closest('.dock')) { left = r.right + 8; top = r.top + r.height / 2 - tr.height / 2; }
  if (top + tr.height > innerHeight - 4) top = r.top - tr.height - 6;
  tipEl.style.left = clamp(left, 4, innerWidth - tr.width - 4) + 'px'; tipEl.style.top = top + 'px';
}
function hideTip() { clearTimeout(tipTimer); tipTarget = null; tipEl?.classList.remove('show'); }
document.addEventListener('pointerover', (e) => {
  if (e.pointerType === 'touch') return;
  const t = e.target.closest?.('[data-tip]');
  if (t === tipTarget) return; hideTip(); if (!t) return;
  tipTarget = t; tipTimer = setTimeout(() => { if (tipTarget === t && t.isConnected) showTip(t); }, 450);
});
document.addEventListener('pointerdown', hideTip, true);
document.addEventListener('wheel', hideTip, { passive: true, capture: true });

/* ---------------- Splitter ---------------- */
/** Make `handle` resize `target` along x or y. side: which edge of target the handle sits on ('left'|'right'|'top'|'bottom'). */
export function splitter(handle, target, { side = 'right', min = 120, max = 800, onResize, storeKey } = {}) {
  if (storeKey) { const v = +localStorage.getItem('ent.split.' + storeKey); if (v) apply(v); }
  function apply(v) { v = clamp(v, min, max); if (side === 'left' || side === 'right') target.style.width = v + 'px'; else target.style.height = v + 'px'; onResize?.(v); return v; }
  handle.addEventListener('pointerdown', (e) => {
    e.preventDefault(); const r = target.getBoundingClientRect(); const start = side === 'left' || side === 'right' ? r.width : r.height;
    handle.classList.add('dragging'); document.body.classList.add('resizing');
    drag(e, (dx, dy) => {
      const d = side === 'right' ? dx : side === 'left' ? -dx : side === 'bottom' ? dy : -dy;
      const v = apply(start + d); if (storeKey) try { localStorage.setItem('ent.split.' + storeKey, v); } catch { }
    }, () => { handle.classList.remove('dragging'); document.body.classList.remove('resizing'); });
  });
}

/* ---------------- Misc ---------------- */
export function swatchRow(colors, onPick, { selected } = {}) {
  return h('div.swatch-row', colors.map((c) => h('button', { type: 'button', class: 'swatch-btn' + (c === selected ? ' on' : ''), style: { background: c }, dataset: { tip: c }, onclick: () => onPick(c) })));
}

export function infoRow(label, value) { return h('div.info-row', h('span.muted', label), h('span', value)); }

export function htmlSafe(s) { return escapeHtml(s); }

/** Loading placeholder shown while an app module loads. */
export function loadingBlock(text = 'Loading…') { return h('div.loading-block', spinner(22), h('div', text)); }
