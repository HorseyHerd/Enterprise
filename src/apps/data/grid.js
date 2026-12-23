// A fast table view for Enterprise Data: only the rows on screen exist in the page, so a million-row table
// scrolls as smoothly as a short one. Shows each column's type and a small picture of its values, lets you
// resize columns, select cells with the mouse or keyboard and copy them.
import { h, clear, copyText } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { TYPES, fmt } from './table.js';
import { textWidth } from './charts.js';

const NUMERIC = new Set(['number']);
const MAX_COPY = 200000;

export function createGrid(opts = {}) {
  const rowH = opts.rowH || 28; const headH = 34; const profH = 46;
  const root = h('div.dgr', { tabIndex: 0, role: 'grid', 'aria-label': opts.label || 'Table' });
  const scroll = h('div.dgr-scroll');
  const sizer = h('div.dgr-sizer');
  const head = h('div.dgr-head', { role: 'rowgroup' });
  const body = h('div.dgr-body', { role: 'rowgroup' });
  const empty = h('div.dgr-empty');
  sizer.append(head, body); scroll.append(sizer); root.append(scroll, empty);

  let T = null; let o = {}; let widths = []; let lefts = []; let W = 0; let showProf = true;
  let sel = null; // { r0, c0, r1, c1 } (inclusive, any order)
  let cur = null; // { r, c }
  const pool = []; let first = 0; let raf = 0;

  /* ---------- sizes ---------- */
  function measure() {
    widths = T.cols.map((c) => {
      const want = o.widths?.[c.name]; if (want) return want;
      let w = Math.ceil(textWidth(c.name, 12.5, 600) * 1.08) + 66;
      const n = Math.min(T.n, 160);
      for (let r = 0; r < n; r++) { const s = fmt(c.v[r], c); if (s.length > 4) w = Math.max(w, Math.min(340, textWidth(s.length > 60 ? s.slice(0, 60) : s, 13) + 22)); }
      return Math.max(c.type === 'bool' ? 76 : 84, Math.min(340, Math.ceil(w)));
    });
    const rn = rnWidth(); lefts = []; let x = rn; for (const w of widths) { lefts.push(x); x += w; } W = x;
  }
  const rnWidth = () => Math.max(44, Math.ceil(textWidth(String(T?.n || 0), 11.5)) + 22);

  /* ---------- header ---------- */
  function drawHead() {
    clear(head); const rn = rnWidth();
    head.style.height = `${headH + (showProf ? profH : 0)}px`;
    const r1 = h('div.dgr-hrow', { role: 'row', style: { height: headH + 'px', width: W + 'px' } }, h('div.dgr-hc.dgr-rn', { style: { width: rn + 'px' }, role: 'columnheader', 'aria-label': 'Row number' }, ''));
    const r2 = showProf ? h('div.dgr-prow', { style: { height: profH + 'px', width: W + 'px' } }, h('div.dgr-pc.dgr-rn', { style: { width: rn + 'px' } })) : null;
    T.cols.forEach((c, i) => {
      const sorted = o.sort?.col === c.name ? (o.sort.desc ? 'arrow-down-wide-narrow' : 'sort-asc') : null;
      const menu = h('button.dgr-hm', { type: 'button', title: `Options for ${c.name}`, 'aria-label': `Options for ${c.name}`, onclick: (e) => { e.stopPropagation(); opts.onColumnMenu?.(i, e, menu); } }, icon('chevron-down', 14));
      const grip = h('div.dgr-grip', { onpointerdown: (e) => resizeStart(e, i) });
      const nameEl = h('span.dgr-hn'); nameEl.textContent = c.name;
      const cell = h('div.dgr-hc', {
        role: 'columnheader', style: { width: widths[i] + 'px' }, class: `dgr-hc${o.active === i ? ' on' : ''}${c.formula ? ' calc' : ''}`,
        title: `${c.name} · ${TYPES[c.type]?.name || c.type}${c.formula ? ` · = ${c.formula}` : ''}`,
        onclick: (e) => opts.onColumn?.(i, e), oncontextmenu: (e) => { e.preventDefault(); opts.onColumnMenu?.(i, e, null); },
        ondblclick: (e) => { if (!e.target.closest('.dgr-hm, .dgr-grip')) opts.onColumnRename?.(i); },
      }, h('span.dgr-ht', icon(c.formula ? 'sigma' : TYPES[c.type]?.icon || 'type', 13)), nameEl, sorted ? icon(sorted, 13, 'dgr-hs') : null, menu, grip);
      if (opts.draggableColumns) { cell.draggable = true; cell.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/x-enterprise-field', c.name); e.dataTransfer.effectAllowed = 'copyMove'; }); }
      r1.append(cell);
      if (r2) r2.append(h('div.dgr-pc', { style: { width: widths[i] + 'px' }, onclick: (e) => opts.onColumn?.(i, e) }, profileCell(c, o.profiles?.[i], widths[i])));
    });
    head.append(r1); if (r2) head.append(r2);
  }

  /* ---------- body ---------- */
  function rowEl() {
    const el = h('div.dgr-row', { role: 'row' });
    el.rn = h('div.dgr-c.dgr-rn'); el.append(el.rn); el.cells = [];
    return el;
  }
  function fitRow(el) {
    const n = T.cols.length;
    while (el.cells.length < n) { const c = h('div.dgr-c', { role: 'gridcell' }); el.cells.push(c); el.append(c); }
    while (el.cells.length > n) el.cells.pop().remove();
    el.rn.style.width = rnWidth() + 'px';
    for (let i = 0; i < n; i++) { const c = el.cells[i]; c.style.width = widths[i] + 'px'; c.className = `dgr-c${NUMERIC.has(T.cols[i].type) ? ' dgr-num' : ''}`; }
    el.style.width = W + 'px';
  }
  function render() {
    raf = 0; if (!T) return;
    const top = Math.max(0, scroll.scrollTop - (headH + (showProf ? profH : 0)));
    const vis = Math.ceil(scroll.clientHeight / rowH) + 8;
    first = Math.max(0, Math.floor(top / rowH) - 3);
    const last = Math.min(T.n, first + vis);
    const count = Math.max(0, last - first);
    while (pool.length < count) { const el = rowEl(); fitRow(el); pool.push(el); body.append(el); }
    for (let k = 0; k < pool.length; k++) pool[k].style.display = k < count ? '' : 'none';
    body.style.transform = `translateY(${first * rowH}px)`;
    const s = normSel();
    for (let k = 0; k < count; k++) {
      const r = first + k; const el = pool[k];
      el.setAttribute('aria-rowindex', r + 2); el.rn.textContent = String(r + 1);
      el.classList.toggle('alt', r % 2 === 1);
      for (let i = 0; i < T.cols.length; i++) {
        const col = T.cols[i]; const v = col.v[r]; const c = el.cells[i];
        const bad = v == null && o.bad && col.bad?.[r] != null;
        c.textContent = bad ? col.bad[r] : v == null ? '' : fmt(v, col);
        c.classList.toggle('miss', v == null && !bad); c.classList.toggle('bad', !!bad);
        c.title = bad ? `Couldn’t read “${col.bad[r]}” as ${col.type === 'date' ? 'a date' : col.type === 'bool' ? 'yes or no' : 'a number'}.` : '';
        const inSel = s && r >= s.r0 && r <= s.r1 && i >= s.c0 && i <= s.c1; c.classList.toggle('sel', !!inSel);
        c.classList.toggle('cur', !!cur && cur.r === r && cur.c === i);
        c.classList.toggle('on', o.active === i);
      }
    }
  }
  const later = () => { if (!raf) raf = requestAnimationFrame(render); };
  scroll.addEventListener('scroll', later, { passive: true });
  const ro = new ResizeObserver(later); ro.observe(scroll);

  /* ---------- selection ---------- */
  const normSel = () => (sel ? { r0: Math.min(sel.r0, sel.r1), r1: Math.max(sel.r0, sel.r1), c0: Math.min(sel.c0, sel.c1), c1: Math.max(sel.c0, sel.c1) } : null);
  function cellAt(e) {
    const rect = scroll.getBoundingClientRect();
    const x = e.clientX - rect.left + scroll.scrollLeft; const y = e.clientY - rect.top + scroll.scrollTop - (headH + (showProf ? profH : 0));
    if (y < 0) return null; const r = Math.floor(y / rowH); if (r < 0 || r >= T.n) return null;
    if (x < rnWidth() + scroll.scrollLeft && e.clientX - rect.left < rnWidth()) return { r, c: -1 };
    let c = -1; for (let i = 0; i < lefts.length; i++) if (x >= lefts[i] && x < lefts[i] + widths[i]) { c = i; break; }
    return c < 0 ? null : { r, c };
  }
  body.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !T) return; const at = cellAt(e); if (!at) return;
    root.focus({ preventScroll: true });
    if (at.c < 0) { sel = { r0: e.shiftKey && sel ? sel.r0 : at.r, r1: at.r, c0: 0, c1: T.cols.length - 1 }; cur = { r: at.r, c: 0 }; later(); opts.onSelect?.(normSel()); return; }
    if (e.shiftKey && cur) sel = { r0: cur.r, c0: cur.c, r1: at.r, c1: at.c }; else { cur = at; sel = { r0: at.r, c0: at.c, r1: at.r, c1: at.c }; }
    later();
    const move = (ev) => { const p = cellAt(ev); if (p && p.c >= 0) { sel.r1 = p.r; sel.c1 = p.c; later(); } edgeScroll(ev); };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); opts.onSelect?.(normSel()); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  });
  function edgeScroll(e) {
    const r = scroll.getBoundingClientRect(); const m = 28;
    if (e.clientY > r.bottom - m) scroll.scrollTop += 18; else if (e.clientY < r.top + headH + m && scroll.scrollTop > 0) scroll.scrollTop -= 18;
    if (e.clientX > r.right - m) scroll.scrollLeft += 18; else if (e.clientX < r.left + m) scroll.scrollLeft -= 18;
  }
  body.addEventListener('contextmenu', (e) => {
    const at = cellAt(e); if (!at || at.c < 0) return; e.preventDefault();
    const s = normSel(); if (!s || at.r < s.r0 || at.r > s.r1 || at.c < s.c0 || at.c > s.c1) { cur = at; sel = { r0: at.r, c0: at.c, r1: at.r, c1: at.c }; later(); }
    opts.onCellMenu?.(at.r, at.c, e);
  });
  body.addEventListener('dblclick', (e) => { const at = cellAt(e); if (at && at.c >= 0) opts.onCellOpen?.(at.r, at.c, e); });
  function reveal(r, c) {
    const top = r * rowH; const off = headH + (showProf ? profH : 0);
    if (top < scroll.scrollTop) scroll.scrollTop = top; else if (top + rowH + off > scroll.scrollTop + scroll.clientHeight) scroll.scrollTop = top + rowH + off - scroll.clientHeight;
    if (c >= 0) { const L = lefts[c] - rnWidth(); const R = lefts[c] + widths[c]; if (L < scroll.scrollLeft) scroll.scrollLeft = L; else if (R > scroll.scrollLeft + scroll.clientWidth) scroll.scrollLeft = R - scroll.clientWidth; }
  }
  root.addEventListener('keydown', (e) => {
    if (!T || !T.n || e.target !== root) return;
    const k = e.key; const mod = e.ctrlKey || e.metaKey;
    if (mod && k.toLowerCase() === 'c') { e.preventDefault(); copy(); return; }
    if (mod && k.toLowerCase() === 'a') { e.preventDefault(); sel = { r0: 0, c0: 0, r1: T.n - 1, c1: T.cols.length - 1 }; later(); opts.onSelect?.(normSel()); return; }
    const page = Math.max(1, Math.floor(scroll.clientHeight / rowH) - 2);
    const d = { ArrowDown: [1, 0], ArrowUp: [-1, 0], ArrowRight: [0, 1], ArrowLeft: [0, -1], PageDown: [page, 0], PageUp: [-page, 0], Home: [0, -1e9], End: [0, 1e9] }[k];
    if (!d) { if (k === 'Escape' && sel) { sel = null; later(); opts.onSelect?.(null); } return; }
    e.preventDefault();
    if (!cur) cur = { r: 0, c: 0 };
    let dr = d[0], dc = d[1]; if (mod && (k === 'Home' || k === 'End')) { dr = k === 'Home' ? -1e9 : 1e9; dc = 0; }
    const base = e.shiftKey && sel ? { r: sel.r1, c: sel.c1 } : cur;
    const nr = Math.max(0, Math.min(T.n - 1, base.r + dr)); const nc = Math.max(0, Math.min(T.cols.length - 1, base.c + dc));
    if (e.shiftKey) { if (!sel) sel = { r0: cur.r, c0: cur.c, r1: cur.r, c1: cur.c }; sel.r1 = nr; sel.c1 = nc; }
    else { cur = { r: nr, c: nc }; sel = { r0: nr, c0: nc, r1: nr, c1: nc }; }
    reveal(nr, nc); later(); opts.onSelect?.(normSel());
  });
  function copy() {
    const s = normSel(); if (!s) return 0;
    const rows = s.r1 - s.r0 + 1; const cols = s.c1 - s.c0 + 1;
    if (rows * cols > MAX_COPY) { opts.onNote?.(`That is ${(rows * cols).toLocaleString()} cells. Copy up to ${MAX_COPY.toLocaleString()} at a time, or download the table instead.`); return 0; }
    const lines = []; const whole = rows === T.n && rows > 1;
    if (whole || rows > 1 && s.r0 === 0) lines.push(T.cols.slice(s.c0, s.c1 + 1).map((c) => c.name).join('\t'));
    for (let r = s.r0; r <= s.r1; r++) { const out = []; for (let c = s.c0; c <= s.c1; c++) out.push(fmt(T.cols[c].v[r], T.cols[c]).replace(/[\t\n\r]+/g, ' ')); lines.push(out.join('\t')); }
    copyText(lines.join('\n')); opts.onNote?.(rows * cols === 1 ? 'Copied the cell.' : `Copied ${rows.toLocaleString()} row${rows === 1 ? '' : 's'} × ${cols} column${cols === 1 ? '' : 's'}. Paste them into Spreadsheets or any app.`);
    return rows * cols;
  }

  /* ---------- resizing ---------- */
  function resizeStart(e, i) {
    e.preventDefault(); e.stopPropagation();
    const x0 = e.clientX; const w0 = widths[i];
    const move = (ev) => { widths[i] = Math.max(56, Math.min(900, Math.round(w0 + ev.clientX - x0))); relayout(); };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); opts.onResize?.(T.cols[i].name, widths[i]); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  }
  function relayout() {
    const rn = rnWidth(); lefts = []; let x = rn; for (const w of widths) { lefts.push(x); x += w; } W = x;
    sizer.style.width = W + 'px'; drawHead(); for (const el of pool) fitRow(el); render();
  }

  /* ---------- api ---------- */
  function set(t, options = {}) {
    const sameShape = T && t && T.n === t.n && T.cols.length === t.cols.length;
    T = t; o = options; showProf = options.showProfile !== false;
    if (!t || !t.cols.length) { clear(head); body.replaceChildren(); pool.length = 0; empty.textContent = options.emptyText || 'There is nothing in this table yet.'; empty.hidden = false; sizer.style.height = '0px'; return; }
    empty.hidden = !!t.n; empty.textContent = t.n ? '' : options.emptyText || 'No rows match. Change or turn off a step to see rows again.';
    if (!sameShape) { sel = null; cur = null; }
    root.setAttribute('aria-rowcount', t.n + 1); root.setAttribute('aria-colcount', t.cols.length + 1);
    measure();
    sizer.style.width = W + 'px'; sizer.style.height = `${headH + (showProf ? profH : 0) + t.n * rowH}px`;
    drawHead(); for (const el of pool) fitRow(el); render();
  }
  return {
    el: root, set, copy, reveal,
    refresh: () => { if (T) render(); },
    /** New pictures under the column names (worked out after the table first shows, for big tables). */
    setProfiles: (ps) => { if (!T || !T.cols.length) return; o = { ...o, profiles: ps }; drawHead(); },
    selection: () => normSel(),
    clearSelection: () => { sel = null; cur = null; later(); },
    selectAll: () => { if (T) { sel = { r0: 0, c0: 0, r1: T.n - 1, c1: T.cols.length - 1 }; later(); } },
    scrollToColumn: (i) => { if (T && lefts[i] != null) scroll.scrollLeft = Math.max(0, lefts[i] - rnWidth() - 24); },
    scrollTop: () => { scroll.scrollTop = 0; },
    focus: () => root.focus({ preventScroll: true }),
    destroy: () => { ro.disconnect(); cancelAnimationFrame(raf); },
  };
}

/* ---------- the little picture under each column name ---------- */
function profileCell(col, p, w) {
  if (!p) return h('span.dgr-pt', '');
  const miss = p.missing ? h('span.dgr-pm', { title: `${p.missing.toLocaleString()} missing value${p.missing === 1 ? '' : 's'}` }, icon('circle-alert', 11), `${pctText(p.missing / Math.max(1, p.n))} missing`) : null;
  const bad = p.bad ? h('span.dgr-pm', { title: `${p.bad.toLocaleString()} value${p.bad === 1 ? '' : 's'} couldn’t be read` }, icon('triangle-alert', 11), `${p.bad.toLocaleString()} unreadable`) : null;
  const iw = Math.max(20, w - 16);
  if (p.hist && p.hist.counts.length) {
    const max = Math.max(...p.hist.counts, 1); const n = p.hist.counts.length; const bw = iw / n;
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg'); svg.setAttribute('width', iw); svg.setAttribute('height', 18); svg.setAttribute('class', 'dgr-ph'); svg.setAttribute('aria-hidden', 'true');
    p.hist.counts.forEach((c, i) => { if (!c) return; const hh = Math.max(1.5, (c / max) * 18); const r = document.createElementNS(NS, 'rect'); r.setAttribute('x', (i * bw + 0.5).toFixed(1)); r.setAttribute('y', (18 - hh).toFixed(1)); r.setAttribute('width', Math.max(1, bw - 1).toFixed(1)); r.setAttribute('height', hh.toFixed(1)); svg.append(r); });
    const range = h('span.dgr-pt'); range.textContent = p.min == null ? '' : `${fmt(p.min, col, { short: true })} – ${fmt(p.max, col, { short: true })}`;
    return h('div.dgr-pw', svg, miss || bad || range);
  }
  if (p.top) {
    const total = p.filled || 1; const shown = p.top.slice(0, 5);
    const bar = h('div.dgr-pb', { 'aria-hidden': 'true' }); let used = 0;
    shown.forEach((x, i) => { const f = x.count / total; used += f; bar.append(h('span', { style: { flex: `${f} 0 0`, opacity: String(0.85 - i * 0.14) } })); });
    if (used < 0.999) bar.append(h('span.rest', { style: { flex: `${1 - used} 0 0` } }));
    const lead = shown[0]; const txt = h('span.dgr-pt');
    txt.textContent = p.unique ? `${p.distinct.toLocaleString()} unique` : p.distinct <= 1 ? (lead ? `All “${String(lead.value)}”` : '') : `${p.distinct.toLocaleString()} values`;
    if (lead && !p.unique && p.distinct > 1) txt.title = `Most common: ${String(lead.value)} (${pctText(lead.count / total)})`;
    return h('div.dgr-pw', bar, miss || bad || txt);
  }
  return h('div.dgr-pw', miss || h('span.dgr-pt', ''));
}
const pctText = (f) => (f > 0 && f < 0.01 ? '<1%' : `${Math.round(f * 100)}%`);
