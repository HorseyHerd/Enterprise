// Enterprise Spreadsheets: a fast canvas grid with formulas, formatting, charts and AI formula help.
import { h, clear, injectCSS, uid, clamp, isTyping, mod, debounce, rafThrottle, drag as dragHelper, escapeHtml, copyText } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { button, iconBtn, select, dropdown, contextMenu, modal, ask, confirmDialog, toast, colorInput, sep, segmented, field, textInput } from '../../core/ui.js';
import { JsonHistory, restoreInto } from '../../core/history.js';
import { parse, evaluate, isErr, FErr, addr, parseAddr, numToCol, colToNum, shiftFormula, formatValue, FUNC_NAMES } from './formula.js';
import { drawChart, CHART_TYPES } from './charts.js';
import { toXlsx, fromXlsx } from './xlsx.js';
import { ai, parseJSONLoose } from '../../ai/ai.js';

const CSS = `
.sh { display: flex; flex-direction: column; height: 100%; min-height: 0; }
.sh-toolbar { display: flex; flex-wrap: wrap; gap: 2px; align-items: center; padding: 6px 10px; background: var(--bg-1); border-bottom: 1px solid var(--line); }
.sh-toolbar .select { width: auto; height: 28px; font-size: 12.5px; }
.sh-fbar { display: flex; align-items: center; gap: 8px; padding: 4px 10px; background: var(--bg-1); border-bottom: 1px solid var(--line); }
.sh-addr { width: 84px; height: 28px; text-align: center; font: 600 12.5px var(--mono); }
.sh-fx { color: var(--text-3); font-style: italic; font-weight: 700; }
.sh-finput { flex: 1; height: 28px; font: 13px var(--mono); }
.sh-gridwrap { position: relative; flex: 1; min-height: 0; overflow: hidden; background: var(--bg-2); }
.sh-scroll { position: absolute; inset: 0; overflow: auto; }
.sh-spacer { width: 1px; height: 1px; }
.sh-canvas { position: absolute; left: 0; top: 0; pointer-events: none; }
.sh-editor { position: absolute; z-index: 5; border: 2px solid var(--accent); outline: none; font: 13px/1.3 Inter, system-ui, sans-serif; padding: 3px 5px; resize: none; background: var(--bg-2); color: var(--text); box-shadow: var(--shadow-sm); overflow: hidden; white-space: pre; }
.sh-hint { position: absolute; z-index: 6; background: var(--bg-2); border: 1px solid var(--line-2); border-radius: 8px; box-shadow: var(--shadow); padding: 4px; max-height: 220px; overflow: auto; min-width: 180px; }
.sh-hint div { padding: 4px 8px; border-radius: 6px; cursor: pointer; font: 12.5px var(--mono); }
.sh-hint div.sel, .sh-hint div:hover { background: rgba(var(--accent-rgb), .18); }
.sh-tabs { display: flex; align-items: center; gap: 2px; padding: 0 8px; height: 34px; background: var(--bg-1); border-top: 1px solid var(--line); overflow-x: auto; flex: none; }
.sh-tab { padding: 5px 12px; border-radius: 6px; cursor: pointer; color: var(--text-2); white-space: nowrap; font-size: 12.5px; }
.sh-tab.on { background: var(--bg-3); color: var(--text); box-shadow: inset 0 -2px 0 var(--accent); }
.sh-stats { margin-left: auto; display: flex; gap: 14px; font-size: 12px; color: var(--text-3); white-space: nowrap; padding-left: 12px; }
.sh-chart { position: absolute; z-index: 4; background: var(--bg-2); border: 1px solid var(--line-2); border-radius: 8px; box-shadow: var(--shadow-sm); cursor: move; }
.sh-chart.sel { outline: 2px solid var(--accent); }
.sh-chart canvas { display: block; pointer-events: none; }
.sh-chart-resize { position: absolute; right: 0; bottom: 0; width: 14px; height: 14px; cursor: nwse-resize; }
.sh-chart-x { position: absolute; top: 4px; right: 4px; display: none; }
.sh-chart.sel .sh-chart-x { display: flex; gap: 2px; }
`;
const COL_W = 100, ROW_H = 24, HDR_W = 48, HDR_H = 24, MAX_ROWS = 10000, MAX_COLS = 200;

export default async function create(ctx) {
  injectCSS('sheets', CSS);
  const { project, shell, platform } = ctx;
  let st = project.data('sheets', () => ({ books: [], active: null }));
  let book = null, sheet = null;
  const history = new JsonHistory(() => book, (b) => { restoreInto(book, b); sheet = book.sheets.find((s) => s.id === book.active) || book.sheets[0]; invalidate(); renderAll(); }, {});
  let sel = { c: 0, r: 0, c2: 0, r2: 0 }; let editing = null; let selChart = null;
  let moreSel = []; // other selected ranges (Ctrl+click or Invert selection); sel is the active one
  const cache = new Map(); const parsed = new Map();

  /* ---------- Model ---------- */
  function newBook(name = 'Untitled spreadsheet', rows) {
    const b = { id: uid('book'), name, sheets: [], active: null, created: Date.now() };
    const s = newSheet('Sheet1'); b.sheets.push(s); b.active = s.id;
    if (rows) setRows(s, rows);
    st.books.unshift(b); openBook(b.id); project.touch('sheets'); return b;
  }
  function newSheet(name) { return { id: uid('sh'), name, cells: {}, colW: {}, rowH: {}, charts: [], frozenRows: 0 }; }
  function setRows(s, rows) { rows.forEach((row, r) => row.forEach((v, c) => { if (v !== '' && v != null) s.cells[addr(c, r)] = { v: String(v) }; })); }
  function openBook(id) { book = st.books.find((b) => b.id === id) || st.books[0] || null; st.active = book?.id || null; sheet = book ? book.sheets.find((s) => s.id === book.active) || book.sheets[0] : null; history.clear(); invalidate(); sel = { c: 0, r: 0, c2: 0, r2: 0 }; renderAll(); }
  const cellRec = (s, a) => s.cells[a];
  const raw = (s, c, r) => s.cells[addr(c, r)]?.v ?? '';
  const sheetByName = (name) => (name ? book.sheets.find((s) => s.name.toLowerCase() === name.toLowerCase()) : sheet);
  function invalidate() { cache.clear(); }
  function value(s, c, r, stack = new Set()) {
    const key = s.id + '!' + c + ',' + r; if (cache.has(key)) return cache.get(key);
    const v0 = s.cells[addr(c, r)]?.v; let v;
    if (v0 == null || v0 === '') v = null;
    else if (v0[0] === '=') {
      if (stack.has(key)) return new FErr('#CIRC!');
      stack.add(key);
      let ast = parsed.get(v0); if (!ast) { try { ast = parse(v0.slice(1)); } catch (e) { ast = { t: 'errlit', v: '#ERROR!' }; } parsed.set(v0, ast); }
      v = evaluate(ast, { row: r, col: c, cell: (sn, cc, rr) => { const t = sheetByName(sn); return t ? value(t, cc, rr, stack) : new FErr('#REF!'); }, maxRow: (sn) => maxRowOf(sheetByName(sn)), maxCol: (sn) => maxColOf(sheetByName(sn)) });
      if (Array.isArray(v)) v = v[0]?.[0] ?? null;
      stack.delete(key);
    } else { const n = Number(v0); v = v0.trim() !== '' && !isNaN(n) && !/^0\d/.test(v0.trim()) ? n : /^(true|false)$/i.test(v0) ? v0.toLowerCase() === 'true' : v0; }
    cache.set(key, v); return v;
  }
  const extents = new WeakMap();
  function maxRowOf(s) { if (!s) return 0; let m = 0; for (const a in s.cells) { const p = parseAddr(a); if (p && p.r > m) m = p.r; } return m; }
  function maxColOf(s) { if (!s) return 0; let m = 0; for (const a in s.cells) { const p = parseAddr(a); if (p && p.c > m) m = p.c; } return m; }
  const colW = (c) => sheet.colW[c] || COL_W, rowH = (r) => sheet.rowH[r] || ROW_H;
  const colX = (c) => { let x = 0; for (let i = 0; i < c; i++) x += colW(i); return x; };
  const rowY = (r) => { if (!Object.keys(sheet.rowH).length) return r * ROW_H; let y = 0; for (let i = 0; i < r; i++) y += rowH(i); return y; };
  function colAt(x) { let acc = 0; for (let c = 0; c < MAX_COLS; c++) { acc += colW(c); if (x < acc) return c; } return MAX_COLS - 1; }
  function rowAt(y) { if (!Object.keys(sheet.rowH).length) return clamp(Math.floor(y / ROW_H), 0, MAX_ROWS - 1); let acc = 0; for (let r = 0; r < MAX_ROWS; r++) { acc += rowH(r); if (y < acc) return r; } return MAX_ROWS - 1; }
  function edit(label, fn) { history.checkpoint(label); fn(); invalidate(); project.touch('sheets'); draw(); updateFormulaBar(); }
  function setCell(c, r, v) { const a = addr(c, r); const rec = sheet.cells[a] || {}; if (v === '' && !rec.st) delete sheet.cells[a]; else sheet.cells[a] = { ...rec, v }; }

  /* ---------- Layout ---------- */
  const addrInput = h('input.input.sh-addr', { spellcheck: false });
  const finput = h('input.input.sh-finput', { spellcheck: false, placeholder: 'Type a value or a formula like =SUM(A1:A10)' });
  const canvas = h('canvas.sh-canvas');
  const spacer = h('div.sh-spacer');
  const scroller = h('div.sh-scroll', spacer);
  const gridWrap = h('div.sh-gridwrap', scroller, canvas);
  const tabsEl = h('div.sh-tabs');
  const toolbar = h('div.sh-toolbar');
  const bookSel = h('button.chip', { type: 'button', onclick: (e) => dropdown(e.currentTarget, bookMenu(), { minWidth: 240 }) });
  const el = h('div.sh', toolbar, h('div.sh-fbar', addrInput, h('span.sh-fx', 'fx'), finput), gridWrap, tabsEl);

  const styleSel = (patch, label) => edit(label, () => eachSel((c, r) => { const a = addr(c, r); const rec = sheet.cells[a] || { v: '' }; rec.st = { ...(rec.st || {}), ...patch }; sheet.cells[a] = rec; }));
  const toggleStyle = (k, label) => { const cur = sheet.cells[addr(sel.c, sel.r)]?.st?.[k]; styleSel({ [k]: !cur }, label); };
  const tb = (ic, tip, fn) => button({ icon: ic, title: tip, variant: 'ghost', size: 'sm', onClick: fn });
  toolbar.append(bookSel, sep(), tb('undo-2', 'Undo (Ctrl+Z)', () => undo()), tb('redo-2', 'Redo (Ctrl+Y)', () => redo()), sep(),
    tb('bold', 'Bold (Ctrl+B)', () => toggleStyle('b', 'Bold')), tb('italic', 'Italic (Ctrl+I)', () => toggleStyle('i', 'Italic')), tb('underline', 'Underline', () => toggleStyle('u', 'Underline')),
    colorInput({ value: '#111111', title: 'Text color', onChange: (v) => styleSel({ color: v }, 'Text color') }), colorInput({ value: '#fff3a3', title: 'Fill color', onChange: (v) => styleSel({ bg: v }, 'Fill color') }), sep(),
    tb('align-left', 'Align left', () => styleSel({ align: 'left' }, 'Align')), tb('align-center', 'Center', () => styleSel({ align: 'center' }, 'Align')), tb('align-right', 'Align right', () => styleSel({ align: 'right' }, 'Align')), sep(),
    select({ options: [['general', 'Automatic'], ['number', 'Number 1,234.00'], ['currency', 'Currency $'], ['percent', 'Percent %'], ['date', 'Date'], ['text', 'Plain text']].map(([value, label]) => ({ value, label })), value: 'general', onChange: (v) => styleSel({ fmt: v === 'general' ? undefined : v }, 'Number format'), title: 'Number format' }),
    tb('minus', 'Fewer decimals', () => styleSel({ dec: Math.max(0, (sheet.cells[addr(sel.c, sel.r)]?.st?.dec ?? 2) - 1) }, 'Decimals')), tb('plus', 'More decimals', () => styleSel({ dec: Math.min(10, (sheet.cells[addr(sel.c, sel.r)]?.st?.dec ?? 1) + 1) }, 'Decimals')), sep(),
    button({ icon: 'sigma', label: 'Sum', variant: 'ghost', size: 'sm', title: 'Insert a SUM below the selection', onClick: () => autoSum() }),
    button({ icon: 'chart-column', label: 'Chart', variant: 'ghost', size: 'sm', onClick: () => addChart() }),
    button({ icon: 'arrow-up-down', label: 'Sort', variant: 'ghost', size: 'sm', iconRight: 'chevron-down', onClick: (e) => dropdown(e.currentTarget, [{ label: 'Sort A → Z', onClick: () => sortSel(1) }, { label: 'Sort Z → A', onClick: () => sortSel(-1) }]) }),
    tb('snowflake', 'Freeze top row', () => edit('Freeze', () => { sheet.frozenRows = sheet.frozenRows ? 0 : 1; })), sep(),
    button({ icon: 'sparkles', label: 'AI', size: 'sm', variant: 'subtle', iconRight: 'chevron-down', onClick: (e) => dropdown(e.currentTarget, aiMenu(), { minWidth: 260 }) }),
    h('div.spacer'), button({ icon: 'download', label: 'Export', size: 'sm', iconRight: 'chevron-down', onClick: (e) => dropdown(e.currentTarget, exportMenu(), { alignRight: true }) }));

  /* ---------- Rendering ---------- */
  let dpr = devicePixelRatio || 1, vw = 0, vh = 0;
  const ro = new ResizeObserver(() => { const r = gridWrap.getBoundingClientRect(); vw = r.width; vh = r.height; dpr = devicePixelRatio || 1; canvas.width = vw * dpr; canvas.height = vh * dpr; canvas.style.width = vw + 'px'; canvas.style.height = vh + 'px'; draw(); });
  ro.observe(gridWrap);
  scroller.addEventListener('scroll', () => { draw(); positionCharts(); if (editing) positionEditor(); });
  const draw = rafThrottle(drawNow);
  let moreSheet = null;
  function drawNow() {
    if (moreSheet !== sheet) { moreSel = []; moreSheet = sheet; } // other ranges belong to the sheet they were picked on
    if (!sheet || !vw) return;
    const css = getComputedStyle(el); const C = (n) => css.getPropertyValue(n).trim();
    const x = canvas.getContext('2d'); x.setTransform(dpr, 0, 0, dpr, 0, 0);
    const bg = C('--bg-2'), line = C('--line'), text = C('--text'), text3 = C('--text-3'), hdr = C('--bg-1'), acc = C('--accent');
    x.fillStyle = bg; x.fillRect(0, 0, vw, vh);
    const sx = scroller.scrollLeft, sy = scroller.scrollTop;
    const totalW = colX(Math.min(MAX_COLS, Math.max(26, maxColOf(sheet) + 10))) + HDR_W, totalH = rowY(Math.min(MAX_ROWS, Math.max(100, maxRowOf(sheet) + 50))) + HDR_H;
    spacer.style.width = totalW + 'px'; spacer.style.height = totalH + 'px';
    const c0 = colAt(sx), r0 = rowAt(sy); const fr = sheet.frozenRows || 0;
    const drawCells = (rStart, rEnd, yOff) => {
      x.font = '13px Inter, system-ui, sans-serif'; x.textBaseline = 'middle';
      for (let r = rStart; r < rEnd; r++) {
        const y = HDR_H + rowY(r) - yOff; if (y > vh) break; const rh = rowH(r);
        for (let c = c0; c < MAX_COLS; c++) {
          const cx = HDR_W + colX(c) - sx; if (cx > vw) break; const cw = colW(c);
          const rec = sheet.cells[addr(c, r)]; const stl = rec?.st || {};
          if (stl.bg) { x.fillStyle = stl.bg; x.fillRect(cx, y, cw, rh); }
          if (rec && rec.v !== '') {
            const v = value(sheet, c, r); const s = stl.fmt === 'text' ? String(rec.v) : formatValue(v, stl);
            x.fillStyle = isErr(v) ? '#e5484d' : stl.color || text; x.font = `${stl.i ? 'italic ' : ''}${stl.b ? '700' : '400'} 13px Inter, system-ui, sans-serif`;
            const align = stl.align || (typeof v === 'number' ? 'right' : typeof v === 'boolean' || isErr(v) ? 'center' : 'left');
            x.save(); x.beginPath(); x.rect(cx, y, align === 'left' && !rightNeighborFilled(c, r) ? Math.max(cw, vw) : cw, rh); x.clip();
            x.textAlign = align; const tx = align === 'left' ? cx + 5 : align === 'right' ? cx + cw - 5 : cx + cw / 2; x.fillText(s, tx, y + rh / 2);
            if (stl.u) { const w = x.measureText(s).width; const ux = align === 'left' ? tx : align === 'right' ? tx - w : tx - w / 2; x.fillRect(ux, y + rh / 2 + 7, w, 1); }
            x.restore();
          }
        }
      }
      // grid lines
      x.strokeStyle = line; x.lineWidth = 1; x.beginPath();
      for (let c = c0, cx = HDR_W + colX(c0) - sx; cx < vw && c < MAX_COLS; c++) { cx = HDR_W + colX(c + 1) - sx; x.moveTo(Math.round(cx) + 0.5, HDR_H); x.lineTo(Math.round(cx) + 0.5, vh); }
      for (let r = rStart; r < rEnd; r++) { const y = HDR_H + rowY(r + 1) - yOff; if (y > vh) break; x.moveTo(HDR_W, Math.round(y) + 0.5); x.lineTo(vw, Math.round(y) + 0.5); }
      x.stroke();
    };
    drawCells(Math.max(r0, fr), MAX_ROWS, sy);
    if (fr) { x.save(); x.fillStyle = bg; x.fillRect(HDR_W, HDR_H, vw, rowY(fr)); drawCells(0, fr, 0); x.strokeStyle = acc; x.beginPath(); x.moveTo(HDR_W, HDR_H + rowY(fr) + 0.5); x.lineTo(vw, HDR_H + rowY(fr) + 0.5); x.stroke(); x.restore(); }
    // selection
    const sc1 = Math.min(sel.c, sel.c2), sc2 = Math.max(sel.c, sel.c2), sr1 = Math.min(sel.r, sel.r2), sr2 = Math.max(sel.r, sel.r2);
    const yOf = (r) => HDR_H + rowY(r) - (r < fr ? 0 : sy);
    const allSel = [sel, ...moreSel].map(rectOf);
    for (const q of allSel.slice(1)) { const qx = HDR_W + colX(q.c1) - sx, qy = yOf(q.r1), qw = colX(q.c2 + 1) - colX(q.c1), qh = rowY(q.r2 + 1) - rowY(q.r1); if (qx > vw || qy > vh || qx + qw < 0 || qy + qh < 0) continue; x.fillStyle = `rgba(${C('--accent-rgb')}, .12)`; x.fillRect(qx, qy, qw, qh); x.strokeStyle = `rgba(${C('--accent-rgb')}, .6)`; x.lineWidth = 1; x.strokeRect(qx + 0.5, qy + 0.5, qw - 1, qh - 1); }
    const selX = HDR_W + colX(sc1) - sx, selY = yOf(sr1), selW = colX(sc2 + 1) - colX(sc1), selH = rowY(sr2 + 1) - rowY(sr1);
    x.fillStyle = `rgba(${C('--accent-rgb')}, .12)`; x.fillRect(selX, selY, selW, selH);
    x.strokeStyle = acc; x.lineWidth = 2; x.strokeRect(selX + 1, selY + 1, selW - 1, selH - 1);
    x.fillStyle = acc; x.fillRect(selX + selW - 4, selY + selH - 4, 7, 7); // fill handle
    // headers
    x.fillStyle = hdr; x.fillRect(0, 0, vw, HDR_H); x.fillRect(0, 0, HDR_W, vh);
    x.font = '600 11.5px Inter, system-ui, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
    for (let c = c0; c < MAX_COLS; c++) { const cx = HDR_W + colX(c) - sx; if (cx > vw) break; const on = allSel.some((q) => c >= q.c1 && c <= q.c2); if (on) { x.fillStyle = `rgba(${C('--accent-rgb')}, .2)`; x.fillRect(cx, 0, colW(c), HDR_H); } x.fillStyle = on ? text : text3; x.fillText(numToCol(c), cx + colW(c) / 2, HDR_H / 2); x.fillStyle = line; x.fillRect(cx + colW(c), 4, 1, HDR_H - 8); }
    const rowsToDraw = [...Array(fr).keys(), ...Array.from({ length: 200 }, (_, i) => r0 + i).filter((r) => r >= fr)];
    for (const r of rowsToDraw) { const y = yOf(r); if (y > vh) break; if (y + rowH(r) < HDR_H) continue; const on = allSel.some((q) => r >= q.r1 && r <= q.r2); if (on) { x.fillStyle = `rgba(${C('--accent-rgb')}, .2)`; x.fillRect(0, y, HDR_W, rowH(r)); } x.fillStyle = on ? text : text3; x.fillText(String(r + 1), HDR_W / 2, y + rowH(r) / 2); }
    x.fillStyle = line; x.fillRect(0, HDR_H - 1, vw, 1); x.fillRect(HDR_W - 1, 0, 1, vh);
    updateStats();
  }
  function rightNeighborFilled(c, r) { const n = sheet.cells[addr(c + 1, r)]; return n && n.v !== ''; }

  /* ---------- Selection & mouse ---------- */
  function cellFromEvent(e) { const r = gridWrap.getBoundingClientRect(); const px = e.clientX - r.left, py = e.clientY - r.top; const fr = sheet.frozenRows || 0; const inFrozen = py - HDR_H < rowY(fr); return { c: colAt(px - HDR_W + scroller.scrollLeft), r: inFrozen ? rowAt(py - HDR_H) : rowAt(py - HDR_H + scroller.scrollTop), px, py }; }
  scroller.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.sh-chart') || e.button === 2) return;
    selChart = null; positionCharts();
    const p = cellFromEvent(e);
    if (p.py < HDR_H && p.px > HDR_W) { // column header: resize or select column
      const edgeC = colAt(p.px - HDR_W + scroller.scrollLeft - 4); const edgeX = HDR_W + colX(edgeC + 1) - scroller.scrollLeft;
      if (Math.abs(p.px - edgeX) < 5) { const w0 = colW(edgeC); history.checkpoint('Resize column'); dragHelper(e, (dx) => { sheet.colW[edgeC] = Math.max(30, w0 + dx); draw(); }, () => { project.touch('sheets'); }); return; }
      commitEdit(); if (mod(e)) moreSel.push({ ...sel }); else moreSel = []; sel = { c: p.c, r: 0, c2: p.c, r2: maxRowOf(sheet) + 20 }; draw(); updateFormulaBar(); return;
    }
    if (p.px < HDR_W && p.py > HDR_H) { commitEdit(); if (mod(e)) moreSel.push({ ...sel }); else moreSel = []; sel = { c: 0, r: p.r, c2: maxColOf(sheet) + 5, r2: p.r }; draw(); updateFormulaBar(); return; }
    if (editing && editing.value.startsWith('=') && editing.dataset.formula === '1') { insertRef(p); e.preventDefault(); return; }
    // fill handle?
    const sc2 = Math.max(sel.c, sel.c2), sr2 = Math.max(sel.r, sel.r2); const hx = HDR_W + colX(sc2 + 1) - scroller.scrollLeft, hy = HDR_H + rowY(sr2 + 1) - scroller.scrollTop;
    if (Math.abs(p.px - hx) < 6 && Math.abs(p.py - hy) < 6) { fillDrag(e); return; }
    commitEdit();
    if (e.shiftKey) { sel.c2 = p.c; sel.r2 = p.r; } else { if (mod(e)) moreSel.push({ ...sel }); else moreSel = []; sel = { c: p.c, r: p.r, c2: p.c, r2: p.r }; }
    draw(); updateFormulaBar(); keyTarget.focus({ preventScroll: true });
    dragHelper(e, (dx, dy, ev) => { const q = cellFromEvent(ev); if (q.c !== sel.c2 || q.r !== sel.r2) { sel.c2 = q.c; sel.r2 = q.r; draw(); } }, () => updateFormulaBar());
  });
  // Keep the keyboard on the sheet after a click: the pointerdown above focuses it, and the browser's own
  // mousedown would move focus to the page again (then typing, Ctrl+B or Delete would do nothing).
  scroller.addEventListener('mousedown', (e) => { if (e.button === 0 && !e.target.closest('.sh-chart, textarea, input, select, button')) e.preventDefault(); });
  scroller.addEventListener('dblclick', (e) => { if (e.target.closest('.sh-chart')) return; const p = cellFromEvent(e); if (p.py > HDR_H && p.px > HDR_W) startEdit(); });
  scroller.addEventListener('contextmenu', (e) => { if (e.target.closest('.sh-chart')) return; e.preventDefault(); const p = cellFromEvent(e); const inSel = [sel, ...moreSel].map(rectOf).some((q) => p.c >= q.c1 && p.c <= q.c2 && p.r >= q.r1 && p.r <= q.r2); if (!inSel) { moreSel = []; sel = { c: p.c, r: p.r, c2: p.c, r2: p.r }; draw(); updateFormulaBar(); } contextMenu(e, cellMenu()); });
  function rectOf(q) { return { c1: Math.min(q.c, q.c2), c2: Math.max(q.c, q.c2), r1: Math.min(q.r, q.r2), r2: Math.max(q.r, q.r2) }; }
  function eachSel(fn) {
    const rs = [sel, ...moreSel].map(rectOf); const seen = rs.length > 1 ? new Set() : null;
    for (const q of rs) for (let r = q.r1; r <= q.r2; r++) for (let c = q.c1; c <= q.c2; c++) { if (seen) { const k = c + ',' + r; if (seen.has(k)) continue; seen.add(k); } fn(c, r); }
  }
  /** Invert selection: every cell of the data area (A1 to the last used cell) outside the selected ranges, as a few ranges. */
  function invertSelection() {
    commitEdit(); if (!sheet) return;
    if (!Object.keys(sheet.cells).length) { toast('This sheet is empty. Type some data first; Invert selection then selects every cell you did not select.'); return; }
    const MC = maxColOf(sheet), MR = maxRowOf(sheet); const rs = [sel, ...moreSel].map(rectOf);
    const out = []; let open = new Map();
    for (let r = 0; r <= MR; r++) {
      const cov = rs.filter((q) => r >= q.r1 && r <= q.r2).map((q) => [Math.max(0, q.c1), Math.min(MC, q.c2)]).filter(([a, b]) => a <= b).sort((a, b) => a[0] - b[0]);
      const spans = []; let at = 0; for (const [a, b] of cov) { if (a > at) spans.push([at, a - 1]); at = Math.max(at, b + 1); } if (at <= MC) spans.push([at, MC]);
      const next = new Map();
      for (const [a, b] of spans) { const k = a + ',' + b; const q = open.get(k); if (q) { q.r2 = r; next.set(k, q); } else { const nq = { c: a, r, c2: b, r2: r }; out.push(nq); next.set(k, nq); } }
      open = next;
    }
    if (!out.length) { moreSel = []; sel = { c: sel.c, r: sel.r, c2: sel.c, r2: sel.r }; draw(); updateFormulaBar(); toast('Every cell with data was selected, so nothing is left to select.'); return; }
    sel = out[0]; moreSel = out.slice(1); draw(); updateFormulaBar();
    toast(`Selected everything else in ${addr(0, 0)}:${addr(MC, MR)}${out.length > 1 ? ` (${out.length} ranges)` : ''}. Formatting, Delete and the totals below use all of it.`, { ms: 4000 });
  }
  const selRange = () => `${addr(Math.min(sel.c, sel.c2), Math.min(sel.r, sel.r2))}:${addr(Math.max(sel.c, sel.c2), Math.max(sel.r, sel.r2))}`;
  function scrollIntoView(c, r) { const x0 = colX(c), y0 = rowY(r); const W = vw - HDR_W, H = vh - HDR_H; if (x0 < scroller.scrollLeft) scroller.scrollLeft = x0; else if (x0 + colW(c) > scroller.scrollLeft + W) scroller.scrollLeft = x0 + colW(c) - W; if (r >= (sheet.frozenRows || 0)) { if (y0 < scroller.scrollTop + rowY(sheet.frozenRows || 0)) scroller.scrollTop = y0 - rowY(sheet.frozenRows || 0); else if (y0 + rowH(r) > scroller.scrollTop + H) scroller.scrollTop = y0 + rowH(r) - H; } }
  function move(dc, dr, extend) { commitEdit(); if (!extend) moreSel = []; if (extend) { sel.c2 = clamp(sel.c2 + dc, 0, MAX_COLS - 1); sel.r2 = clamp(sel.r2 + dr, 0, MAX_ROWS - 1); scrollIntoView(sel.c2, sel.r2); } else { sel.c = clamp(sel.c + dc, 0, MAX_COLS - 1); sel.r = clamp(sel.r + dr, 0, MAX_ROWS - 1); sel.c2 = sel.c; sel.r2 = sel.r; scrollIntoView(sel.c, sel.r); } draw(); updateFormulaBar(); }

  /* ---------- Fill handle (autofill series & formulas) ---------- */
  function fillDrag(e) {
    moreSel = []; const c1 = Math.min(sel.c, sel.c2), c2 = Math.max(sel.c, sel.c2), r1 = Math.min(sel.r, sel.r2), r2 = Math.max(sel.r, sel.r2); let target = null;
    dragHelper(e, (dx, dy, ev) => { const q = cellFromEvent(ev); target = Math.abs(q.r - r2) >= Math.abs(q.c - c2) ? { r: Math.max(r2, q.r), c: c2 } : { r: r2, c: Math.max(c2, q.c) }; sel = { c: c1, r: r1, c2: target.c, r2: target.r }; draw(); }, () => {
      if (!target) return;
      edit('Autofill', () => {
        if (target.r > r2) for (let c = c1; c <= c2; c++) { const srcVals = []; for (let r = r1; r <= r2; r++) srcVals.push(raw(sheet, c, r)); for (let r = r2 + 1; r <= target.r; r++) setCell(c, r, seriesNext(srcVals, r - r1, 0, r - r1 - (srcVals.length - 1) * 0)); }
        else if (target.c > c2) for (let r = r1; r <= r2; r++) { const srcVals = []; for (let c = c1; c <= c2; c++) srcVals.push(raw(sheet, c, r)); for (let c = c2 + 1; c <= target.c; c++) setCell(c, r, seriesNext(srcVals, c - c1, 1)); }
      });
    });
  }
  function seriesNext(vals, k, horizontal) {
    const n = vals.length; const src = vals[k % n];
    if (src.startsWith('=')) { const steps = Math.floor(k / n) * n + 0; const off = k - (k % n); return shiftFormula(src, horizontal ? off : 0, horizontal ? 0 : off); }
    const nums = vals.map(Number); if (vals.every((v) => v.trim() !== '' && !isNaN(Number(v)))) { const step = n > 1 ? (nums[n - 1] - nums[0]) / (n - 1) : 1; return String(+(nums[0] + step * k).toFixed(10)); }
    const m = /^(.*?)(\d+)$/.exec(src); if (m && n === 1) return m[1] + (+m[2] + k);
    const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'], months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    for (const list of [days, months, days.map((d) => d.slice(0, 3)), months.map((x) => x.slice(0, 3))]) { const i = list.findIndex((x) => x.toLowerCase() === vals[0].toLowerCase()); if (i >= 0) return list[(i + k) % list.length]; }
    return src;
  }

  /* ---------- Editing ---------- */
  const keyTarget = h('textarea', { style: 'position:absolute;left:-9999px;top:0;width:10px;height:10px', 'aria-label': 'Spreadsheet' });
  gridWrap.append(keyTarget);
  let hint = null, hintSel = 0;
  function startEdit(initial) {
    if (editing) return; const a = addr(sel.c, sel.r); const rec = sheet.cells[a];
    editing = h('textarea.sh-editor', { spellcheck: false }); editing.value = initial ?? rec?.v ?? ''; editing.dataset.formula = editing.value.startsWith('=') ? '1' : '';
    gridWrap.append(editing); positionEditor(); editing.focus(); const L = editing.value.length; editing.setSelectionRange(L, L);
    editing.addEventListener('input', () => { finput.value = editing.value; editing.dataset.formula = editing.value.startsWith('=') ? '1' : ''; autoGrow(); showHint(); });
    editing.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (hint && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); hintSel = clamp(hintSel + (e.key === 'ArrowDown' ? 1 : -1), 0, hint.children.length - 1); [...hint.children].forEach((d, i) => d.classList.toggle('sel', i === hintSel)); return; }
      if (hint && (e.key === 'Tab' || (e.key === 'Enter' && hint.children.length))) { e.preventDefault(); applyHint(hint.children[hintSel]?.textContent); return; }
      if (e.key === 'Enter' && !e.altKey) { e.preventDefault(); commitEdit(); move(0, e.shiftKey ? -1 : 1); }
      else if (e.key === 'Enter' && e.altKey) { e.preventDefault(); const p = editing.selectionStart; editing.setRangeText('\n', p, p, 'end'); autoGrow(); }
      else if (e.key === 'Tab') { e.preventDefault(); commitEdit(); move(e.shiftKey ? -1 : 1, 0); }
      else if (e.key === 'Escape') { cancelEdit(); }
    });
    finput.value = editing.value; autoGrow();
  }
  function positionEditor() { if (!editing) return; const fr = sheet.frozenRows || 0; const x0 = HDR_W + colX(sel.c) - scroller.scrollLeft, y0 = HDR_H + rowY(sel.r) - (sel.r < fr ? 0 : scroller.scrollTop); Object.assign(editing.style, { left: x0 - 1 + 'px', top: y0 - 1 + 'px', minWidth: colW(sel.c) + 2 + 'px', height: rowH(sel.r) + 2 + 'px' }); }
  function autoGrow() { if (!editing) return; editing.style.width = 'auto'; editing.style.width = Math.max(colW(sel.c) + 2, editing.scrollWidth + 4) + 'px'; const lines = editing.value.split('\n').length; editing.style.height = Math.max(rowH(sel.r) + 2, lines * 17 + 8) + 'px'; }
  function commitEdit() { if (!editing) return; const v = editing.value; const c = sel.c, r = sel.r; closeEditorEl(); if (v !== (sheet.cells[addr(c, r)]?.v ?? '')) edit('Edit cell', () => setCell(c, r, v)); }
  function cancelEdit() { closeEditorEl(); updateFormulaBar(); }
  function closeEditorEl() { editing?.remove(); editing = null; hint?.remove(); hint = null; keyTarget.focus({ preventScroll: true }); }
  function insertRef(p) { const a = addr(p.c, p.r); const pos = editing.selectionStart; const before = editing.value.slice(0, pos); const m = /(\$?[A-Z]{1,3}\$?\d+(?::\$?[A-Z]{1,3}\$?\d+)?)$/i.exec(before); const start = m && /[=(,+\-*/:&<>]\s*$/.test(before.slice(0, -m[1].length)) ? pos - m[1].length : pos; editing.setRangeText(a, start, pos, 'end'); finput.value = editing.value; editing.focus(); }
  function showHint() {
    hint?.remove(); hint = null; if (!editing?.value.startsWith('=')) return;
    const m = /([A-Za-z.]{2,})$/.exec(editing.value.slice(0, editing.selectionStart)); if (!m) return;
    const list = FUNC_NAMES.filter((f) => f.startsWith(m[1].toUpperCase())).slice(0, 8); if (!list.length) return;
    hint = h('div.sh-hint', list.map((f, i) => h('div', { class: i === 0 ? 'sel' : '', onmousedown: (e) => { e.preventDefault(); applyHint(f); } }, f))); hintSel = 0;
    gridWrap.append(hint); hint.style.left = editing.style.left; hint.style.top = parseFloat(editing.style.top) + editing.offsetHeight + 2 + 'px';
  }
  function applyHint(f) { if (!f || !editing) return; const pos = editing.selectionStart; const before = editing.value.slice(0, pos); const m = /([A-Za-z.]{2,})$/.exec(before); editing.setRangeText(f + '(', pos - (m ? m[1].length : 0), pos, 'end'); hint?.remove(); hint = null; finput.value = editing.value; }

  keyTarget.addEventListener('keydown', (e) => {
    if (shell.current !== 'sheets' || document.querySelector('.modal-backdrop:not(.closing)')) return;
    if (mod(e)) {
      const k = e.key.toLowerCase();
      if (k === 'i' && e.shiftKey) return; // Invert selection (the suite-wide command)
      if (k === 'b') { e.preventDefault(); toggleStyle('b', 'Bold'); } else if (k === 'i') { e.preventDefault(); toggleStyle('i', 'Italic'); } else if (k === 'u') { e.preventDefault(); toggleStyle('u', 'Underline'); }
      else if (k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); } else if (k === 'y') { e.preventDefault(); redo(); }
      else if (k === 'a') { e.preventDefault(); moreSel = []; sel = { c: 0, r: 0, c2: maxColOf(sheet), r2: maxRowOf(sheet) }; draw(); }
      return;
    }
    const map = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0], Enter: [0, 1], Tab: [1, 0] };
    if (map[e.key]) { e.preventDefault(); const [dc, dr] = map[e.key]; move(e.key === 'Tab' && e.shiftKey ? -1 : dc, e.key === 'Enter' && e.shiftKey ? -1 : dr, e.shiftKey && e.key.startsWith('Arrow')); return; }
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); edit('Clear', () => eachSel((c, r) => setCell(c, r, ''))); return; }
    if (e.key === 'F2') { e.preventDefault(); startEdit(); return; }
    if (e.key.length === 1 && !e.altKey) { e.preventDefault(); startEdit(e.key); }
  });
  keyTarget.addEventListener('copy', (e) => { e.preventDefault(); const tsv = []; for (let r = Math.min(sel.r, sel.r2); r <= Math.max(sel.r, sel.r2); r++) { const row = []; for (let c = Math.min(sel.c, sel.c2); c <= Math.max(sel.c, sel.c2); c++) row.push(formatValue(value(sheet, c, r), sheet.cells[addr(c, r)]?.st)); tsv.push(row.join('\t')); } e.clipboardData.setData('text/plain', tsv.join('\n')); clipSrc = { c: Math.min(sel.c, sel.c2), r: Math.min(sel.r, sel.r2), cells: [...Array(Math.abs(sel.r2 - sel.r) + 1)].map((_, dr) => [...Array(Math.abs(sel.c2 - sel.c) + 1)].map((_, dc) => ({ ...(sheet.cells[addr(Math.min(sel.c, sel.c2) + dc, Math.min(sel.r, sel.r2) + dr)] || { v: '' }) }))), text: tsv.join('\n') }; });
  keyTarget.addEventListener('cut', (e) => {
    if (moreSel.length) { e.preventDefault(); toast('Cut works on one range at a time. Click a single range first (Copy and Delete work on several).'); return; }
    keyTarget.dispatchEvent(new ClipboardEvent('copy', { clipboardData: e.clipboardData })); e.preventDefault(); edit('Cut', () => eachSel((c, r) => setCell(c, r, '')));
  });
  let clipSrc = null;
  keyTarget.addEventListener('paste', (e) => {
    e.preventDefault(); const text = e.clipboardData.getData('text/plain'); if (!text) return;
    edit('Paste', () => {
      if (clipSrc && clipSrc.text === text) { clipSrc.cells.forEach((row, dr) => row.forEach((rec, dc) => { const v = rec.v?.startsWith?.('=') ? shiftFormula(rec.v, sel.c - clipSrc.c, sel.r - clipSrc.r) : rec.v; sheet.cells[addr(sel.c + dc, sel.r + dr)] = { ...rec, v }; })); return; }
      const rows = text.replace(/\r/g, '').replace(/\n$/, '').split('\n').map((l) => l.split('\t')); rows.forEach((row, dr) => row.forEach((v, dc) => setCell(sel.c + dc, sel.r + dr, v)));
      sel.c2 = sel.c + rows[0].length - 1; sel.r2 = sel.r + rows.length - 1;
    });
  });
  finput.addEventListener('focus', () => { if (!editing) { startEdit(); finput.focus(); } });
  finput.addEventListener('input', () => { if (editing) { editing.value = finput.value; editing.dataset.formula = finput.value.startsWith('=') ? '1' : ''; autoGrow(); } });
  finput.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); commitEdit(); move(0, 1); } else if (e.key === 'Escape') cancelEdit(); });
  addrInput.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key !== 'Enter') return; const [a, b] = addrInput.value.trim().toUpperCase().split(':'); const p = parseAddr(a); if (!p) return; const q = b ? parseAddr(b) : p; moreSel = []; sel = { c: p.c, r: p.r, c2: q?.c ?? p.c, r2: q?.r ?? p.r }; scrollIntoView(p.c, p.r); draw(); updateFormulaBar(); keyTarget.focus(); });
  function updateFormulaBar() { if (!sheet) return; addrInput.value = sel.c === sel.c2 && sel.r === sel.r2 ? addr(sel.c, sel.r) : selRange(); if (!editing) finput.value = sheet.cells[addr(sel.c, sel.r)]?.v ?? ''; }

  /* ---------- Status bar stats ---------- */
  const statsEl = h('div.sh-stats');
  function updateStats() {
    clear(statsEl); let n = 0, sum = 0, cnt = 0, min = Infinity, max = -Infinity; let cells = 0;
    eachSel((c, r) => { if (++cells > 50000) return; const v = value(sheet, c, r); if (v !== null && v !== '') cnt++; if (typeof v === 'number') { n++; sum += v; min = Math.min(min, v); max = Math.max(max, v); } });
    if (cells > 1 && cnt) statsEl.append(...(n ? [h('span', 'Sum ' + formatValue(sum)), h('span', 'Average ' + formatValue(sum / n)), h('span', 'Min ' + formatValue(min)), h('span', 'Max ' + formatValue(max))] : []), h('span', 'Count ' + cnt));
  }

  /* ---------- Tabs & books ---------- */
  function renderTabs() {
    clear(tabsEl); if (!book) return;
    for (const s of book.sheets) tabsEl.append(h('div', { class: 'sh-tab' + (s === sheet ? ' on' : ''), onclick: () => { commitEdit(); sheet = s; book.active = s.id; invalidate(); renderAll(); }, ondblclick: async () => { const n = await ask({ title: 'Rename sheet', value: s.name }); if (n?.trim()) edit('Rename sheet', () => { s.name = n.trim(); }) || renderTabs(); }, oncontextmenu: (e) => contextMenu(e, [{ label: 'Rename', icon: 'pencil', onClick: async () => { const n = await ask({ title: 'Rename sheet', value: s.name }); if (n?.trim()) { edit('Rename sheet', () => { s.name = n.trim(); }); renderTabs(); } } }, { label: 'Duplicate', icon: 'copy', onClick: () => { edit('Duplicate sheet', () => { const d = JSON.parse(JSON.stringify(s)); d.id = uid('sh'); d.name = s.name + ' copy'; book.sheets.push(d); }); renderTabs(); } }, { label: 'Delete', icon: 'trash-2', danger: true, disabled: book.sheets.length < 2, onClick: () => { edit('Delete sheet', () => { book.sheets = book.sheets.filter((x) => x !== s); sheet = book.sheets[0]; book.active = sheet.id; }); renderAll(); } }]) }, s.name));
    tabsEl.append(iconBtn('plus', 'Add sheet', () => { edit('Add sheet', () => { const s = newSheet('Sheet' + (book.sheets.length + 1)); book.sheets.push(s); sheet = s; book.active = s.id; }); renderAll(); }, { size: 'sm' }), statsEl);
  }
  function bookMenu() {
    return [{ header: 'Spreadsheets in this project' }, ...st.books.map((b) => ({ label: b.name, icon: 'sheet', checked: b === book, onClick: () => openBook(b.id) })), '-',
      { label: 'New spreadsheet', icon: 'plus', onClick: () => newBook() }, { label: 'From template…', icon: 'layout-template', onClick: templates },
      book ? { label: 'Rename…', icon: 'pencil', onClick: async () => { const n = await ask({ title: 'Rename spreadsheet', value: book.name }); if (n?.trim()) { book.name = n.trim(); project.touch('sheets'); renderAll(); } } } : null,
      book ? { label: 'Delete spreadsheet', icon: 'trash-2', danger: true, onClick: async () => { if (await confirmDialog({ title: 'Delete “' + book.name + '”?', okLabel: 'Delete', danger: true })) { st.books = st.books.filter((b) => b !== book); project.touch('sheets'); openBook(st.books[0]?.id); if (!st.books.length) newBook(); } } } : null,
      '-', { label: 'Import CSV or Excel…', icon: 'upload', onClick: importFile }];
  }
  function renderAll() { if (!book) { bookSel.textContent = 'No spreadsheet'; return; } clear(bookSel).append(icon('sheet', 14), h('span', book.name), icon('chevron-down', 12)); renderTabs(); renderCharts(); draw(); updateFormulaBar(); ctx.setStatus(book.name + ' · ' + sheet.name); }

  /* ---------- Actions ---------- */
  function autoSum() {
    const c1 = Math.min(sel.c, sel.c2), c2 = Math.max(sel.c, sel.c2), r1 = Math.min(sel.r, sel.r2), r2 = Math.max(sel.r, sel.r2);
    if (r1 === r2 && c1 === c2) { let r = r1 - 1; while (r >= 0 && typeof value(sheet, c1, r) === 'number') r--; if (r < r1 - 1) edit('AutoSum', () => setCell(c1, r1, `=SUM(${addr(c1, r + 1)}:${addr(c1, r1 - 1)})`)); else toast('Select the numbers to add up, then click Sum.'); return; }
    edit('AutoSum', () => { for (let c = c1; c <= c2; c++) setCell(c, r2 + 1, `=SUM(${addr(c, r1)}:${addr(c, r2)})`); });
  }
  function sortSel(dir) {
    const c1 = Math.min(sel.c, sel.c2), c2 = Math.max(sel.c, sel.c2), r1 = Math.min(sel.r, sel.r2), r2 = Math.max(sel.r, sel.r2);
    const hasHeader = r2 > r1 && typeof value(sheet, sel.c, r1) === 'string' && typeof value(sheet, sel.c, r1 + 1) === 'number';
    const start = hasHeader ? r1 + 1 : r1; const rows = [];
    for (let r = start; r <= r2; r++) rows.push({ key: value(sheet, sel.c, r), cells: [...Array(c2 - c1 + 1)].map((_, i) => sheet.cells[addr(c1 + i, r)]) });
    rows.sort((a, b) => { const x = a.key, y = b.key; if (x == null) return 1; if (y == null) return -1; return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y))) * dir; });
    edit('Sort', () => rows.forEach((row, i) => row.cells.forEach((rec, j) => { const a = addr(c1 + j, start + i); if (rec) sheet.cells[a] = rec; else delete sheet.cells[a]; })));
  }
  function cellMenu() {
    return [{ label: 'Invert selection', icon: 'contrast', shortcut: 'Ctrl+Shift+I', title: 'Select every other cell with data', onClick: invertSelection }, '-',{ label: 'Cut', shortcut: 'Ctrl+X', onClick: () => document.execCommand('cut') }, { label: 'Copy', shortcut: 'Ctrl+C', onClick: () => { keyTarget.focus(); document.execCommand('copy'); } }, { label: 'Paste', shortcut: 'Ctrl+V', onClick: () => toast('Press Ctrl+V (⌘V) to paste.') }, '-',
      { label: 'Insert row above', onClick: () => shiftRows(Math.min(sel.r, sel.r2), 1) }, { label: 'Delete row', onClick: () => shiftRows(Math.min(sel.r, sel.r2), -1) }, { label: 'Insert column left', onClick: () => shiftCols(Math.min(sel.c, sel.c2), 1) }, { label: 'Delete column', onClick: () => shiftCols(Math.min(sel.c, sel.c2), -1) }, '-',
      { label: 'Clear contents', shortcut: 'Delete', onClick: () => edit('Clear', () => eachSel((c, r) => setCell(c, r, ''))) }, { label: 'Clear formatting', onClick: () => edit('Clear formatting', () => eachSel((c, r) => { const rec = sheet.cells[addr(c, r)]; if (rec) delete rec.st; })) }, '-',
      { label: 'Explain this formula', icon: 'sparkles', disabled: !String(sheet.cells[addr(sel.c, sel.r)]?.v || '').startsWith('='), onClick: explainFormula }, { label: 'Make a chart', icon: 'chart-column', onClick: () => addChart() }];
  }
  function shiftRows(at, n) { edit(n > 0 ? 'Insert row' : 'Delete row', () => { const nc = {}; for (const [a, rec] of Object.entries(sheet.cells)) { const p = parseAddr(a); if (n < 0 && p.r === at) continue; const r = p.r >= at + (n < 0 ? 1 : 0) ? p.r + n : p.r; const v = rec.v?.startsWith?.('=') ? adjustRefs(rec.v, 'r', at, n) : rec.v; nc[addr(p.c, r)] = { ...rec, v }; } sheet.cells = nc; }); }
  function shiftCols(at, n) { edit(n > 0 ? 'Insert column' : 'Delete column', () => { const nc = {}; for (const [a, rec] of Object.entries(sheet.cells)) { const p = parseAddr(a); if (n < 0 && p.c === at) continue; const c = p.c >= at + (n < 0 ? 1 : 0) ? p.c + n : p.c; const v = rec.v?.startsWith?.('=') ? adjustRefs(rec.v, 'c', at, n) : rec.v; nc[addr(c, p.r)] = { ...rec, v }; } sheet.cells = nc; }); }
  function adjustRefs(f, axis, at, n) { return f.replace(/("(?:[^"]|"")*")|(\$?)([A-Za-z]{1,3})(\$?)(\d+)(?![\w(])/g, (m, s, ac, col, ar, row) => { if (s) return s; let c = colToNum(col), r = +row - 1; if (axis === 'r' && r >= at) r = Math.max(0, r + n); if (axis === 'c' && c >= at) c = Math.max(0, c + n); return ac + numToCol(c) + ar + (r + 1); }); }

  /* ---------- Charts ---------- */
  function addChart(type = 'bar', range = selRange()) {
    if (Math.abs(sel.r2 - sel.r) < 1 && Math.abs(sel.c2 - sel.c) < 1) { toast('Select the data for your chart first (include the header row).'); return; }
    edit('Add chart', () => { sheet.charts.push({ id: uid('ch'), type, range, title: '', x: colX(Math.max(sel.c, sel.c2) + 1) + 20, y: rowY(Math.min(sel.r, sel.r2)) + 10, w: 460, h: 300 }); });
    renderCharts();
  }
  const chartEls = new Map();
  function renderCharts() {
    for (const e of chartEls.values()) e.remove(); chartEls.clear(); if (!sheet) return;
    for (const ch of sheet.charts) {
      const cv = h('canvas'); const elc = h('div', { class: 'sh-chart' + (selChart === ch.id ? ' sel' : '') }, cv, h('div.sh-chart-resize'), h('div.sh-chart-x', iconBtn('settings', 'Chart options', () => chartOptions(ch), { size: 'sm' }), iconBtn('trash-2', 'Delete chart', () => { edit('Delete chart', () => { sheet.charts = sheet.charts.filter((x) => x !== ch); }); renderCharts(); }, { size: 'sm' })));
      elc.addEventListener('pointerdown', (e) => {
        if (e.target.closest('button')) return; e.stopPropagation(); selChart = ch.id; for (const x of chartEls.values()) x.classList.remove('sel'); elc.classList.add('sel');
        const resize = e.target.classList.contains('sh-chart-resize'); const o = { ...ch }; history.checkpoint(resize ? 'Resize chart' : 'Move chart');
        dragHelper(e, (dx, dy) => { if (resize) { ch.w = Math.max(220, o.w + dx); ch.h = Math.max(160, o.h + dy); paintChart(ch, cv); } else { ch.x = Math.max(0, o.x + dx); ch.y = Math.max(0, o.y + dy); } positionCharts(); }, () => project.touch('sheets'));
      });
      elc.addEventListener('dblclick', () => chartOptions(ch));
      scroller.append(elc); chartEls.set(ch.id, elc); paintChart(ch, cv);
    }
    positionCharts();
  }
  function positionCharts() { for (const ch of sheet?.charts || []) { const e = chartEls.get(ch.id); if (!e) continue; e.style.left = HDR_W + ch.x + 'px'; e.style.top = HDR_H + ch.y + 'px'; e.style.width = ch.w + 'px'; e.style.height = ch.h + 'px'; e.classList.toggle('sel', selChart === ch.id); } }
  function chartData(ch) {
    const [a, b] = ch.range.split(':'); const p = parseAddr(a), q = parseAddr(b); if (!p || !q) return null;
    const rows = []; for (let r = p.r; r <= q.r; r++) { const row = []; for (let c = p.c; c <= q.c; c++) row.push(value(sheet, c, r)); rows.push(row); }
    const header = rows[0].every((v) => typeof v !== 'number') ? rows.shift() : null;
    const labels = rows.map((r, i) => (typeof r[0] === 'number' && rows[0].length > 1 && header ? String(i + 1) : String(r[0] ?? i + 1)));
    const firstIsLabel = rows.some((r) => typeof r[0] !== 'number');
    const series = []; const startCol = firstIsLabel ? 1 : 0;
    for (let c = startCol; c < (rows[0]?.length || 0); c++) series.push({ name: header ? String(header[c] ?? 'Series ' + c) : 'Series ' + (c + 1 - startCol), values: rows.map((r) => (typeof r[c] === 'number' ? r[c] : 0)) });
    return { labels: firstIsLabel ? labels : rows.map((_, i) => String(i + 1)), series, title: ch.title || (header && series.length === 1 ? series[0].name : '') };
  }
  function paintChart(ch, cv) { const d = chartData(ch); const dark = document.documentElement.dataset.theme !== 'light'; drawChart(cv, ch.type, d || { labels: [], series: [] }, { w: ch.w, h: ch.h, dark }); }
  function chartOptions(ch) {
    let type = ch.type, title = ch.title, range = ch.range;
    modal({ title: 'Chart options', icon: 'chart-column', width: 440, body: h('div.stack', field('Type', segmented({ options: CHART_TYPES.map(([v, l, ic]) => ({ value: v, icon: ic, title: l })), value: type, onChange: (v) => (type = v) })), field('Title', textInput({ value: title, onInput: (v) => (title = v) }), { inline: false }), field('Data range', textInput({ value: range, onInput: (v) => (range = v.toUpperCase()) }), { inline: false })),
      actions: [{ label: 'Cancel' }, { label: 'Apply', primary: true, onClick: () => { edit('Chart options', () => { Object.assign(ch, { type, title, range }); }); renderCharts(); } }] });
  }

  /* ---------- AI ---------- */
  function aiMenu() {
    return [{ label: 'Write a formula for me…', icon: 'square-function', onClick: aiFormula }, { label: 'Explain this formula', icon: 'lightbulb', onClick: explainFormula },
      { label: 'Analyze the selected data', icon: 'chart-line', onClick: () => { shell.toggleAI(true); ctx.bus.emit('ai:panel-ask', `Analyze this data (${selRange()}) and tell me the 3 most interesting things. Suggest a chart.\n\n${selectionTSV().slice(0, 8000)}`); } },
      { label: 'Clean up this data', icon: 'wand-sparkles', onClick: () => { shell.toggleAI(true); ctx.bus.emit('ai:panel-ask', `Clean up the data in ${selRange()}: fix inconsistent capitalization, trim spaces, and standardize dates. Use the set_cells tool.`); } },
      { label: 'Create a spreadsheet for…', icon: 'sheet', onClick: async () => { const what = await ask({ title: 'Create a spreadsheet', label: 'Describe what you need.', placeholder: 'a weekly workout tracker' }); if (what) { shell.toggleAI(true); ctx.bus.emit('ai:panel-ask', `Create a new sheet in this spreadsheet for: ${what}. Include headers, sample rows and useful formulas, using the set_cells tool.`); } } }];
  }
  async function aiFormula() {
    const want = await ask({ title: 'Write a formula', label: `Describe what cell ${addr(sel.c, sel.r)} should calculate.`, placeholder: 'e.g. total of column B where column C says "paid"' }); if (!want) return;
    if (!ai.hasAny('chat')) { toast('Set up an AI model in Settings first.', { kind: 'warn' }); return; }
    const busy = toast('Writing formula…', { ms: 0 });
    try {
      const res = await ai.json(`You write spreadsheet formulas (Excel syntax). The sheet "${sheet.name}" has this data (first rows):\n${preview()}\nThe formula goes in cell ${addr(sel.c, sel.r)}. Task: ${want}\nReply as JSON: {"formula": "=...", "explanation": "one sentence"}`, { purpose: 'fast' });
      const f = String(res.formula || '').trim(); if (!f.startsWith('=')) throw new Error('The AI did not return a formula.');
      let test; try { parse(f.slice(1)); test = 'ok'; } catch (e) { test = e.message; }
      modal({ title: 'Suggested formula', icon: 'sparkles', width: 480, body: h('div.stack', h('code', { style: 'font:14px var(--mono);padding:10px;background:var(--bg-3);border-radius:8px;display:block;user-select:text' }, f), h('div.muted', res.explanation || ''), test !== 'ok' ? h('div', { style: 'color:var(--danger)' }, 'Warning: ' + test) : null),
        actions: [{ label: 'Cancel' }, { label: 'Insert into ' + addr(sel.c, sel.r), primary: true, onClick: () => edit('AI formula', () => setCell(sel.c, sel.r, f)) }] });
    } catch (e) { toast(e.message, { kind: 'error' }); } finally { busy(); }
  }
  function explainFormula() { const f = sheet.cells[addr(sel.c, sel.r)]?.v; if (!f?.startsWith('=')) { toast('Select a cell with a formula.'); return; } shell.toggleAI(true); ctx.bus.emit('ai:panel-ask', `Explain this spreadsheet formula in plain language, step by step: ${f}`); }
  function preview(maxR = 12, maxC = 10) { const out = []; for (let r = 0; r <= Math.min(maxRowOf(sheet), maxR); r++) { const row = []; for (let c = 0; c <= Math.min(maxColOf(sheet), maxC); c++) row.push(`${addr(c, r)}=${JSON.stringify(sheet.cells[addr(c, r)]?.v ?? '')}`); out.push(row.join('  ')); } return out.join('\n'); }
  function selectionTSV() { const out = []; for (let r = Math.min(sel.r, sel.r2); r <= Math.max(sel.r, sel.r2) && out.length < 300; r++) { const row = []; for (let c = Math.min(sel.c, sel.c2); c <= Math.max(sel.c, sel.c2); c++) row.push(formatValue(value(sheet, c, r))); out.push(row.join('\t')); } return out.join('\n'); }

  /* ---------- Import / export ---------- */
  function toCSV(s) { const R = maxRowOf(s), Cn = maxColOf(s); const lines = []; for (let r = 0; r <= R; r++) { const row = []; for (let c = 0; c <= Cn; c++) { const t = formatValue(value(s, c, r)); row.push(/[",\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t); } lines.push(row.join(',')); } return lines.join('\n'); }
  function parseCSV(text) { const rows = []; let row = [], cur = '', q = false; const sep = (text.split('\n')[0].match(/;/g)?.length || 0) > (text.split('\n')[0].match(/,/g)?.length || 0) ? ';' : text.includes('\t') && !text.includes(',') ? '\t' : ','; for (let i = 0; i < text.length; i++) { const ch = text[i]; if (q) { if (ch === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; } else if (ch === '"') q = true; else if (ch === sep) { row.push(cur); cur = ''; } else if (ch === '\n') { row.push(cur.replace(/\r$/, '')); rows.push(row); row = []; cur = ''; } else cur += ch; } if (cur || row.length) { row.push(cur); rows.push(row); } return rows; }
  async function importFile() {
    const [f] = await platform.openFiles({ accept: '.csv,.tsv,.txt,.xlsx' }); if (!f) return;
    if (/\.xlsx$/i.test(f.name)) { const b = await fromXlsx(f); b.id = uid('book'); b.name = f.name.replace(/\.\w+$/, ''); st.books.unshift(b); openBook(b.id); project.touch('sheets'); toast('Imported ' + f.name, { kind: 'ok' }); return; }
    newBook(f.name.replace(/\.\w+$/, ''), parseCSV(await f.text()));
  }
  function exportMenu() {
    return [{ label: 'Excel workbook (.xlsx)', icon: 'sheet', onClick: async () => platform.download(await toXlsx(book, (s, c, r) => value(s, c, r)), book.name + '.xlsx') },
      { label: 'CSV (this sheet)', icon: 'file-text', onClick: () => platform.download(new Blob([toCSV(sheet)], { type: 'text/csv' }), `${book.name} - ${sheet.name}.csv`) },
      { label: 'PDF (this sheet)', icon: 'file', onClick: () => platform.savePDF(htmlTable(), book.name + '.pdf') },
      { label: 'Copy as table', icon: 'copy', onClick: async () => { await copyText(toCSV(sheet).replace(/,/g, '\t')); toast('Copied', { ms: 900 }); } }];
  }
  function htmlTable() { const R = maxRowOf(sheet), Cn = maxColOf(sheet); let rows = ''; for (let r = 0; r <= R; r++) { rows += '<tr>' + [...Array(Cn + 1)].map((_, c) => { const st2 = sheet.cells[addr(c, r)]?.st || {}; const v = value(sheet, c, r); return `<td style="${st2.b ? 'font-weight:700;' : ''}${st2.bg ? 'background:' + st2.bg + ';' : ''}text-align:${st2.align || (typeof v === 'number' ? 'right' : 'left')}">${escapeHtml(formatValue(v, st2))}</td>`; }).join('') + '</tr>'; } return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>body{font:12px Arial,sans-serif}table{border-collapse:collapse}td{border:1px solid #ccc;padding:4px 8px}</style></head><body><h2>${escapeHtml(book.name)} — ${escapeHtml(sheet.name)}</h2><table>${rows}</table></body></html>`; }
  function templates() {
    const T = {
      'Monthly budget': [['Category', 'Budget', 'Actual', 'Difference'], ['Rent', 1200, 1200, '=B2-C2'], ['Groceries', 400, 362.5, '=B3-C3'], ['Transport', 150, 171, '=B4-C4'], ['Fun', 200, 125, '=B5-C5'], ['Savings', 300, 300, '=B6-C6'], ['Total', '=SUM(B2:B6)', '=SUM(C2:C6)', '=SUM(D2:D6)']],
      'To-do tracker': [['Task', 'Owner', 'Due', 'Status'], ['Draft proposal', 'Alex', '2026-01-05', 'In progress'], ['Review budget', 'Sam', '2026-01-08', 'Not started'], ['Send invites', 'Priya', '2026-01-03', 'Done'], ['', '', 'Done:', '=COUNTIF(D2:D20,"Done")']],
      'Grade book': [['Student', 'Test 1', 'Test 2', 'Project', 'Average', 'Grade'], ['Ava', 92, 88, 95, '=AVERAGE(B2:D2)', '=IF(E2>=90,"A",IF(E2>=80,"B",IF(E2>=70,"C","D")))'], ['Ben', 78, 85, 80, '=AVERAGE(B3:D3)', '=IF(E3>=90,"A",IF(E3>=80,"B",IF(E3>=70,"C","D")))'], ['Cleo', 65, 72, 88, '=AVERAGE(B4:D4)', '=IF(E4>=90,"A",IF(E4>=80,"B",IF(E4>=70,"C","D")))']],
      'Sales by month': [['Month', 'Revenue', 'Costs', 'Profit'], ['Jan', 12000, 8000, '=B2-C2'], ['Feb', 13500, 8200, '=B3-C3'], ['Mar', 15800, 9100, '=B4-C4'], ['Apr', 14200, 8800, '=B5-C5'], ['May', 17300, 9900, '=B6-C6'], ['Jun', 19100, 10400, '=B7-C7']],
    };
    modal({ title: 'Templates', icon: 'layout-template', width: 460, body: h('div.stack', Object.keys(T).map((name) => button({ label: name, icon: 'sheet', onClick: () => { const b = newBook(name, T[name]); const s = b.sheets[0]; for (let c = 0; c < T[name][0].length; c++) s.cells[addr(c, 0)].st = { b: true, bg: '#e8eefc' }; s.frozenRows = 1; if (name === 'Sales by month') s.charts.push({ id: uid('ch'), type: 'bar', range: 'A1:C7', title: 'Revenue vs costs', x: 440, y: 10, w: 460, h: 300 }); invalidate(); renderAll(); document.querySelector('.modal-backdrop:not(.closing) .btn-icon')?.click(); } }))), actions: [{ label: 'Close' }] });
  }

  const undo = () => { commitEdit(); history.undo(); };
  const redo = () => { history.redo(); };
  if (!st.books.length) { newBook('My spreadsheet'); } else openBook(st.active);

  const T = (name, title, description, properties, run, required, mutates = true) => ({ name, title, description, parameters: { type: 'object', properties, required }, run, mutates, summarize: (a) => a.range || Object.keys(a.cells || {}).slice(0, 6).join(', ') });
  /** The filled part of the current sheet as rows of text (as shown, so dates and money read right). */
  function sheetRows() { const rows = []; let maxR = 0, maxC = 0; for (const k of Object.keys(sheet.cells)) { const p = parseAddr(k); if (p) { maxR = Math.max(maxR, p.r); maxC = Math.max(maxC, p.c); } } for (let r = 0; r <= Math.min(maxR, 2000); r++) { const row = []; for (let c = 0; c <= Math.min(maxC, 40); c++) row.push(String(formatValue(value(sheet, c, r), sheet.cells[addr(c, r)]?.st) ?? '')); rows.push(row); } return rows; }

  return {
    el,
    onShow: () => { draw(); renderCharts(); setTimeout(() => keyTarget.focus({ preventScroll: true }), 30); },
    onHide: () => commitEdit(),
    onProject: () => { st = project.data('sheets', () => ({ books: [], active: null })); if (!st.books.length) newBook('My spreadsheet'); else openBook(st.active); },
    undo, redo, invertSelection,
    acceptFiles: async (files) => { const f = files.find((x) => /\.(csv|tsv|xlsx)$/i.test(x.name)); if (!f) return false; if (/\.xlsx$/i.test(f.name)) { const b = await fromXlsx(f); b.id = uid('book'); b.name = f.name.replace(/\.\w+$/, ''); st.books.unshift(b); openBook(b.id); } else newBook(f.name.replace(/\.\w+$/, ''), parseCSV(await f.text())); project.touch('sheets'); return true; },
    receive: (p) => { if (p.kind === 'table') { const b = newBook(p.name || 'Spreadsheet', p.rows || []); const s = b.sheets[0]; for (let c = 0; c < (p.rows?.[0]?.length || 0); c++) if (s.cells[addr(c, 0)]) s.cells[addr(c, 0)].st = { b: true }; invalidate(); renderAll(); } else if (p.kind === 'csv') newBook(p.name || 'Imported', parseCSV(p.csv)); },
    sendTargets: () => book ? [
      { app: 'presents', label: 'Put the selected chart on a slide', run: async () => { const ch = sheet.charts.find((c) => c.id === selChart) || sheet.charts[0]; if (!ch) return toast('Make a chart first.'); const cv = h('canvas'); drawChart(cv, ch.type, chartData(ch), { w: ch.w * 2, h: ch.h * 2, dark: false, scale: 2 }); const blob = await new Promise((r) => cv.toBlob(r)); shell.send('presents', { kind: 'image', blob, name: ch.title || 'Chart' }); } },
      { app: 'plan', label: 'Make tasks from this sheet (one per row)', run: () => shell.send('plan', { kind: 'table', name: book.name, rows: sheetRows() }) },
      { app: 'diagrams', label: 'Make an org chart from this sheet (Name, Title, Manager columns)', run: () => shell.send('diagrams', { kind: 'table', name: book.name, rows: sheetRows() }) },
      { app: 'data', label: 'Analyze this sheet in Data (charts, dashboards, insights)', run: () => shell.send('data', { kind: 'table', name: book.name, rows: sheetRows() }) },
      { app: 'learn', label: 'Make flashcards and quizzes from the first two columns', run: () => shell.send('learn', { kind: 'table', name: book.name, rows: sheetRows() }) },
      { app: 'writings', label: 'Insert the selection as a table in a document', run: () => { const rows = []; for (let r = Math.min(sel.r, sel.r2); r <= Math.max(sel.r, sel.r2); r++) { const row = []; for (let c = Math.min(sel.c, sel.c2); c <= Math.max(sel.c, sel.c2); c++) row.push(`<td>${escapeHtml(formatValue(value(sheet, c, r), sheet.cells[addr(c, r)]?.st))}</td>`); rows.push(`<tr>${row.join('')}</tr>`); } shell.send('writings', { kind: 'html', html: `<table><tbody>${rows.join('')}</tbody></table><p><br></p>`, title: book.name }); } },
    ] : [],
    menus: () => [
      { label: 'File', items: [{ label: 'New spreadsheet', icon: 'plus', onClick: () => newBook() }, { label: 'From template…', icon: 'layout-template', onClick: templates }, { label: 'Import CSV or Excel…', icon: 'upload', onClick: importFile }, '-', ...exportMenu()] },
      { label: 'Insert', items: [{ label: 'Chart', icon: 'chart-column', submenu: CHART_TYPES.map(([v, l, ic]) => ({ label: l, icon: ic, onClick: () => addChart(v) })) }, { label: 'Sum below selection', icon: 'sigma', onClick: autoSum }, { label: 'Row above', onClick: () => shiftRows(Math.min(sel.r, sel.r2), 1) }, { label: 'Column left', onClick: () => shiftCols(Math.min(sel.c, sel.c2), 1) }, { label: 'Sheet', onClick: () => { edit('Add sheet', () => { const s = newSheet('Sheet' + (book.sheets.length + 1)); book.sheets.push(s); sheet = s; book.active = s.id; }); renderAll(); } }] },
      { label: 'Data', items: [{ label: 'Sort A → Z', onClick: () => sortSel(1) }, { label: 'Sort Z → A', onClick: () => sortSel(-1) }, { label: sheet?.frozenRows ? 'Unfreeze top row' : 'Freeze top row', icon: 'snowflake', onClick: () => edit('Freeze', () => { sheet.frozenRows = sheet.frozenRows ? 0 : 1; }) }] },
      { label: 'AI', items: aiMenu() },
    ],
    commands: [
      { id: 'sheets.new', title: 'New spreadsheet', icon: 'plus', run: () => newBook() },
      { id: 'sheets.sum', title: 'Sum the selection', icon: 'sigma', keywords: ['total', 'add up', 'autosum'], run: autoSum },
      { id: 'sheets.chart', title: 'Make a chart from the selection', icon: 'chart-column', keywords: ['graph', 'plot'], run: () => addChart() },
      { id: 'sheets.formula', title: 'Write a formula with AI', icon: 'square-function', run: aiFormula },
      { id: 'sheets.xlsx', title: 'Export as Excel', icon: 'sheet', run: async () => platform.download(await toXlsx(book, (s, c, r) => value(s, c, r)), book.name + '.xlsx') },
    ],
    aiPlaceholder: 'Ask about your data or for a formula…',
    aiSuggestions: ['Add a total row with formulas', 'Make a chart of this data', 'What trends do you see?', 'Create a budget planner'],
    aiGuide: 'You can read and change cells with tools. Values starting with = are formulas in Excel syntax. Use real cell references.',
    getContext: () => book ? `Spreadsheet "${book.name}", sheet "${sheet.name}" (sheets: ${book.sheets.map((s) => s.name).join(', ')}). Selection ${selRange()}. Data preview:\n${preview(25, 12)}` : 'No spreadsheet open.',
    aiTools: () => [
      T('get_range', 'Read cells', 'Read values (and formulas) in a range like A1:D20.', { range: { type: 'string' } }, async ({ range }) => { const [a, b] = range.toUpperCase().split(':'); const p = parseAddr(a), q = parseAddr(b || a); if (!p || !q) return { error: 'Bad range' }; const out = []; for (let r = p.r; r <= q.r && r < p.r + 200; r++) { const row = []; for (let c = p.c; c <= q.c; c++) { const raw0 = sheet.cells[addr(c, r)]?.v ?? ''; row.push(raw0.startsWith('=') ? `${raw0} → ${formatValue(value(sheet, c, r))}` : raw0); } out.push(row.join(' | ')); } return out.join('\n'); }, ['range'], false),
      T('set_cells', 'Change cells', 'Set cell values or formulas. cells maps addresses to values, e.g. {"A1": "Item", "B2": "=SUM(B3:B9)"}. Optional sheet name (created if missing).', { cells: { type: 'object' }, sheet: { type: 'string' } }, async ({ cells, sheet: sn }) => { edit('AI edit', () => { if (sn && !sheetByName(sn)) { const s = newSheet(sn); book.sheets.push(s); sheet = s; book.active = s.id; } else if (sn) { sheet = sheetByName(sn); book.active = sheet.id; } for (const [a, v] of Object.entries(cells || {})) { const p = parseAddr(a); if (p) setCell(p.c, p.r, String(v)); } }); renderAll(); return { ok: true, count: Object.keys(cells || {}).length }; }, ['cells']),
      T('format_cells', 'Format cells', 'Format a range: bold, color, bg (hex), align, fmt (number|currency|percent|date).', { range: { type: 'string' }, bold: { type: 'boolean' }, color: { type: 'string' }, bg: { type: 'string' }, align: { type: 'string' }, fmt: { type: 'string' } }, async (a) => { const [x, y] = a.range.toUpperCase().split(':'); const p = parseAddr(x), q = parseAddr(y || x); edit('AI format', () => { for (let r = p.r; r <= q.r; r++) for (let c = p.c; c <= q.c; c++) { const k = addr(c, r); const rec = sheet.cells[k] || { v: '' }; rec.st = { ...(rec.st || {}), ...(a.bold != null ? { b: a.bold } : {}), ...(a.color ? { color: a.color } : {}), ...(a.bg ? { bg: a.bg } : {}), ...(a.align ? { align: a.align } : {}), ...(a.fmt ? { fmt: a.fmt } : {}) }; sheet.cells[k] = rec; } }); return { ok: true }; }, ['range']),
      T('create_chart', 'Create a chart', 'Create a chart from a range (header row first). type: bar, line, area, pie, scatter.', { range: { type: 'string' }, type: { type: 'string' }, title: { type: 'string' } }, async ({ range, type, title }) => { edit('AI chart', () => { sheet.charts.push({ id: uid('ch'), type: type || 'bar', range: range.toUpperCase(), title: title || '', x: colX(maxColOf(sheet) + 2), y: 10, w: 460, h: 300 }); }); renderCharts(); return { ok: true }; }, ['range']),
    ],
  };
}
