// Dashboards in Enterprise Data: charts as tiles on a 12-column grid, one row of filters above them that
// applies to every tile, and clicking a bar, slice or point to filter the other tiles by it. Tiles can be moved
// and resized in Edit layout mode. Present shows the dashboard full screen.
import { h, clear, debounce, uid } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { button, iconBtn, dropdown, toast } from '../../core/ui.js';
import { colIndex, TYPES } from './table.js';
import { CHART_TYPES, chartModel, specTitle } from './chart-model.js';
import { renderChart, currentTheme, chartKey, chartSVGFile, THEMES } from './charts.js';
import { filterEditor, filterText } from './bits.js';

const COLS = 12, ROW = 58, GAP = 12;
const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
/** Pushes tiles out of the way of the one that moved, then lets everything float up. */
export function settle(tiles, moved) {
  if (moved) {
    const placed = [moved];
    for (const t of tiles.filter((x) => x !== moved).sort((a, b) => a.y - b.y || a.x - b.x)) {
      let guard = 0; while (placed.some((p) => overlap(p, t)) && guard++ < 500) t.y = Math.max(...placed.filter((p) => overlap(p, t)).map((p) => p.y + p.h));
      placed.push(t);
    }
  }
  const done = [];
  for (const t of tiles.slice().sort((a, b) => a.y - b.y || a.x - b.x)) { while (t.y > 0 && !done.some((p) => overlap(p, { ...t, y: t.y - 1 }))) t.y--; done.push(t); }
  return tiles;
}
function firstFree(placed, t) {
  for (let y = 0; y < 2000; y++) for (let x = 0; x + t.w <= COLS; x++) { const c = { ...t, x, y }; if (!placed.some((p) => overlap(p, c))) return { x, y }; }
  return { x: 0, y: placed.reduce((m, p) => Math.max(m, p.y + p.h), 0) };
}
/** With `add`: puts that tile in the first free spot. Without: lays out overlapping tiles in order, or lets the rest float up. */
export function pack(tiles, add) {
  for (const t of tiles) { t.w = Math.max(2, Math.min(COLS, t.w || 6)); t.h = Math.max(2, t.h || 4); }
  if (add) { Object.assign(add, firstFree(tiles.filter((t) => t !== add), add)); return tiles; }
  if (tiles.some((a, i) => tiles.some((b, j) => j > i && overlap(a, b)))) { const placed = []; for (const t of tiles) { Object.assign(t, firstFree(placed, t)); placed.push(t); } return tiles; }
  return settle(tiles);
}
export const tileSize = (spec) => (spec?.type === 'kpi' ? { w: 3, h: 2 } : ['donut', 'pie', 'treemap'].includes(spec?.type) ? { w: 4, h: 4 } : { w: 6, h: 4 });

export function createDashView(env) {
  const el = h('div.ddv');
  const left = h('div.ddv-left', { dataset: { drawer: 'left', drawerLabel: 'Charts', drawerIcon: 'chart-column' } });
  const filtersBar = h('div.ddv-filters');
  const scroller = h('div.ddv-scroll');
  const gridEl = h('div.ddv-grid');
  const center = h('div.ddv-center', filtersBar, scroller);
  scroller.append(gridEl); el.append(left, center);

  let view = null, editing = false, sel = null, W = 0;
  const charts = new Map(); // tile id → { chart, model, el }

  const ro = new ResizeObserver(debounce(() => { if (view && Math.abs(gridEl.clientWidth - W) > 2) layout(true); }, 50)); ro.observe(scroller);
  document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && center.classList.contains('present')) { center.classList.remove('present'); layout(true); } });

  function show(v) { if (view?.id !== v.id) { sel = null; editing = false; } view = v; refresh(); }
  function refresh() { if (!view) return; drawLeft(); drawFilters(); layout(true); }
  const chartView = (id) => env.book().views.find((v) => v.id === id && v.kind === 'chart');
  const tableOf = (cv) => { const tb = cv ? env.table(cv.table) : null; return tb ? env.result(tb)?.table || null : null; };

  /* ---------------------------------------------------------- left: charts to add */
  function drawLeft() {
    clear(left);
    const used = new Set(view.tiles.map((t) => t.view));
    const list = env.book().views.filter((v) => v.kind === 'chart');
    left.append(h('div.ddv-lh', h('span', 'Charts'), h('span.spacer'), iconBtn('plus', 'New chart for this dashboard', () => env.newChartForDash(view), { size: 'sm' })));
    if (!list.length) left.append(h('div.dtv-hint', icon('info', 15), h('span', 'Make a chart first (the + at the bottom). Then add it here.')));
    for (const cv of list) {
      const name = h('span'); name.textContent = cv.name || (tableOf(cv) ? specTitle(tableOf(cv), cv.spec) : 'Chart');
      const b = h('button', { type: 'button', class: `ddv-item${used.has(cv.id) ? ' used' : ''}`, title: used.has(cv.id) ? 'Already on this dashboard. Click to add it again.' : 'Add to the dashboard', draggable: true, onclick: () => addTile(cv.id) },
        icon(CHART_TYPES[cv.spec?.type]?.icon || 'chart-column', 14), name, used.has(cv.id) ? icon('check', 13, 'ddv-used') : icon('plus', 13, 'ddv-plus'));
      b.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/x-enterprise-chart', cv.id); e.dataTransfer.effectAllowed = 'copy'; });
      left.append(b);
    }
  }
  scroller.addEventListener('dragover', (e) => { if ([...e.dataTransfer.types].includes('text/x-enterprise-chart')) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
  scroller.addEventListener('drop', (e) => {
    const id = e.dataTransfer.getData('text/x-enterprise-chart'); if (!id) return; e.preventDefault();
    const r = gridEl.getBoundingClientRect(); const cw = (W - GAP * (COLS - 1)) / COLS;
    addTile(id, { x: Math.floor((e.clientX - r.left) / (cw + GAP)), y: Math.floor((e.clientY - r.top) / (ROW + GAP)) });
  });
  function addAll() {
    const charts = env.book().views.filter((v) => v.kind === 'chart').slice(0, 12); if (!charts.length) return;
    env.edit('Add charts', () => { for (const cv of charts) view.tiles.push({ id: uid('dtl'), view: cv.id, x: 0, y: 0, ...tileSize(cv.spec) }); pack(view.tiles); });
  }
  function addTile(viewId, at) {
    const cv = chartView(viewId); if (!cv) return; const sz = tileSize(cv.spec);
    env.edit('Add to dashboard', () => {
      const maxY = view.tiles.reduce((m, t) => Math.max(m, t.y + t.h), 0);
      const t = { id: uid('dtl'), view: viewId, x: Math.max(0, Math.min(COLS - sz.w, at?.x ?? 0)), y: at?.y ?? maxY, ...sz };
      view.tiles.push(t); settle(view.tiles, t);
    });
  }

  /* ---------------------------------------------------------- filters */
  function filterColumns() {
    const names = new Map();
    for (const t of view.tiles) { const T = tableOf(chartView(t.view)); if (!T) continue; for (const c of T.cols) if (!names.has(c.name.toLowerCase())) names.set(c.name.toLowerCase(), { name: c.name, type: c.type, T }); }
    return [...names.values()];
  }
  function drawFilters() {
    clear(filtersBar);
    const cols = filterColumns();
    view.filters.forEach((f, i) => {
      const info = cols.find((c) => c.name.toLowerCase() === f.col.toLowerCase());
      const text = h('span.ddv-ft'); text.textContent = f.cond ? filterText(f.cond).replace(new RegExp(`^${f.col.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*`), '') : 'All';
      const chip = h('button', { type: 'button', class: `ddv-chip${f.cond ? ' on' : ''}${info ? '' : ' gone'}`, title: info ? `Filter every chart by ${f.col}` : `None of these charts has a column called “${f.col}”.` }, icon(TYPES[info?.type]?.icon || 'list-filter', 13), h('b', f.col), text, icon('chevron-down', 13));
      chip.addEventListener('click', () => { if (!info) return; filterEditor(chip, info.T, f.col, f.cond, (c) => { f.cond = c; env.touch(); drawFilters(); drawTiles(); }); });
      chip.addEventListener('contextmenu', (e) => { e.preventDefault(); dropdown(chip, [{ label: 'Show all', icon: 'eraser', disabled: !f.cond, onClick: () => { f.cond = null; env.touch(); drawFilters(); drawTiles(); } }, { label: 'Remove this filter', icon: 'x', onClick: () => env.edit('Remove filter', () => { view.filters.splice(i, 1); }) }]); });
      filtersBar.append(chip);
    });
    const add = button({ icon: 'plus', label: view.filters.length ? '' : 'Add a filter', size: 'sm', variant: 'ghost', title: 'Add a filter that applies to every chart', onClick: (e) => {
      const have = new Set(view.filters.map((f) => f.col.toLowerCase()));
      const items = cols.filter((c) => !have.has(c.name.toLowerCase())).map((c) => ({ label: c.name, icon: TYPES[c.type]?.icon, onClick: () => env.edit('Add filter', () => { view.filters.push({ col: c.name, cond: null }); }) }));
      dropdown(e.currentTarget, items.length ? items : [{ label: 'Add a chart first.', disabled: true }], { minWidth: 220 });
    } });
    filtersBar.append(add);
    if (sel) {
      const t = h('span'); t.textContent = `${sel.filter.col}: ${sel.label}`;
      filtersBar.append(h('button.ddv-chip.sel', { type: 'button', title: 'Picked on a chart. Click to show everything again.', onclick: () => { sel = null; drawFilters(); drawTiles(); } }, icon('mouse-pointer-click', 13), t, icon('x', 13)));
    }
    if (view.filters.some((f) => f.cond) || sel) filtersBar.append(button({ label: 'Clear all', size: 'sm', variant: 'ghost', onClick: () => { sel = null; view.filters.forEach((f) => { f.cond = null; }); env.touch(); drawFilters(); drawTiles(); } }));
    filtersBar.append(h('span.spacer'),
      button({ icon: editing ? 'check' : 'layout-dashboard', label: editing ? 'Done' : 'Edit layout', size: 'sm', variant: editing ? 'primary' : '', title: editing ? 'Stop moving tiles' : 'Move and resize the tiles', onClick: () => { editing = !editing; drawFilters(); layout(true); } }),
      button({ icon: 'presentation', label: 'Present', size: 'sm', title: 'Show the dashboard full screen', onClick: present }));
  }
  const condsFor = (T, tileId) => {
    const out = [];
    for (const f of view.filters) if (f.cond && colIndex(T, f.col) >= 0) out.push({ ...f.cond, col: T.cols[colIndex(T, f.col)].name });
    if (sel && sel.tile !== tileId && colIndex(T, sel.filter.col) >= 0) out.push({ ...sel.filter, col: T.cols[colIndex(T, sel.filter.col)].name });
    return out;
  };

  /* ---------------------------------------------------------- tiles */
  function rectOf(t) {
    const cw = (W - GAP * (COLS - 1)) / COLS;
    return { left: t.x * (cw + GAP), top: t.y * (ROW + GAP), width: t.w * cw + (t.w - 1) * GAP, height: t.h * ROW + (t.h - 1) * GAP };
  }
  function layout(rebuild) {
    W = gridEl.clientWidth;
    if (W < 60) return; // not on screen yet: drawn when it gets a size
    const maxY = view.tiles.reduce((m, t) => Math.max(m, t.y + t.h), 0);
    gridEl.style.height = `${Math.max(1, maxY) * (ROW + GAP) + (editing ? ROW * 2 : 0)}px`;
    gridEl.classList.toggle('editing', editing);
    if (rebuild) drawTiles();
  }
  function drawTiles() {
    for (const c of charts.values()) c.chart?.destroy();
    charts.clear(); clear(gridEl);
    if (!view.tiles.length) {
      gridEl.style.height = 'auto';
      const n = env.book().views.filter((v) => v.kind === 'chart').length;
      gridEl.append(h('div.ddv-empty', icon('layout-dashboard', 34), h('div.dcv-emptyt', 'An empty dashboard'), h('div.dim', n ? 'Click a chart on the left to add it, or drag it here.' : 'Make a chart first, then put it here.'),
        n ? button({ label: n === 1 ? 'Add the chart' : `Add all ${n} charts`, icon: 'plus', variant: 'primary', onClick: addAll }) : button({ label: 'New chart', icon: 'chart-column', variant: 'primary', onClick: () => env.newChartForDash(view) })));
      return;
    }
    const theme = currentTheme();
    for (const t of view.tiles) {
      const cv = chartView(t.view); const r = rectOf(t);
      const tile = h('div.ddv-tile', { style: { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' } });
      const isKpi = cv?.spec?.type === 'kpi';
      const T = tableOf(cv);
      const title = h('span.ddv-tt'); title.textContent = cv ? cv.name || (T ? specTitle(T, cv.spec) : 'Chart') : 'This chart was removed';
      const menu = iconBtn('ellipsis', 'Tile options', (e) => tileMenu(e.currentTarget, t, cv), { size: 'sm' });
      const head = h('div.ddv-th', editing ? icon('grip-vertical', 14, 'ddv-grip') : null, isKpi && !editing ? null : title, h('span.spacer'), menu);
      if (isKpi && !editing) tile.classList.add('kpi');
      const body = h('div.ddv-tb');
      tile.append(head, body);
      if (editing) {
        head.addEventListener('pointerdown', (e) => { if (!e.target.closest('button')) moveStart(e, t, tile); });
        const grip = h('div.ddv-resize', { title: 'Drag to resize' }); grip.addEventListener('pointerdown', (e) => resizeStart(e, t, tile)); tile.append(grip);
      }
      gridEl.append(tile);
      if (!cv) { body.append(h('div.dim.small', 'Remove this tile, or undo to bring the chart back.')); continue; }
      if (!T) { body.append(h('div.dim.small', env.loadError(env.table(cv.table)) || 'Loading…')); continue; }
      let model;
      try { model = chartModel(T, cv.spec, { filters: condsFor(T, t.id) }); } catch (e) { body.append(h('div.dim.small', e.message || String(e))); continue; }
      const bw = r.width - 16, bh = r.height - (isKpi && !editing ? 12 : 40);
      const hl = sel && sel.tile === t.id && sel.key !== undefined ? new Set([chartKey(sel.key)]) : null;
      const chart = renderChart(model, { width: bw, height: bh, theme, label: title.textContent, highlight: hl, onSelect: editing ? null : (p) => pick(t, p) });
      body.append(chart.el); charts.set(t.id, { chart, model, el: tile });
    }
  }
  function pick(t, p) {
    if (!p || !p.dim) return;
    if (sel && sel.tile === t.id && chartKey(sel.key) === chartKey(p.key)) sel = null;
    else sel = { tile: t.id, key: p.key, label: p.label, filter: { col: p.dim.col, op: 'key', part: p.dim.part, bin: p.dim.bin, keys: [p.key], labels: [p.label] } };
    drawFilters(); drawTiles();
  }
  function tileMenu(anchor, t, cv) {
    dropdown(anchor, [
      { label: 'Change this chart', icon: 'pencil', disabled: !cv, onClick: () => env.openView(cv.id) },
      { label: 'Save as a picture…', icon: 'file-image', disabled: !charts.get(t.id), onClick: () => env.exportChart(cv, charts.get(t.id)?.model) },
      '-',
      { label: 'Make wider', icon: 'move-horizontal', disabled: t.w >= COLS, onClick: () => env.edit('Resize tile', () => { t.w = Math.min(COLS, t.w + 2); t.x = Math.min(t.x, COLS - t.w); settle(view.tiles, t); }) },
      { label: 'Make taller', icon: 'move-vertical', onClick: () => env.edit('Resize tile', () => { t.h += 1; settle(view.tiles, t); }) },
      { label: 'Make smaller', icon: 'minimize-2', disabled: t.w <= 2 && t.h <= 2, onClick: () => env.edit('Resize tile', () => { t.w = Math.max(2, t.w - 2); t.h = Math.max(2, t.h - 1); settle(view.tiles); }) },
      '-',
      { label: 'Remove from the dashboard', icon: 'x', danger: true, onClick: () => env.edit('Remove tile', () => { view.tiles.splice(view.tiles.indexOf(t), 1); settle(view.tiles); }) },
    ], { minWidth: 220 });
  }
  function dragTile(e, t, tile, apply) {
    e.preventDefault();
    const cw = (W - GAP * (COLS - 1)) / COLS; const x0 = e.clientX, y0 = e.clientY; const start = { ...t };
    const ghost = h('div.ddv-ghost'); gridEl.append(ghost); tile.classList.add('dragging');
    const place = (g) => { const r = rectOf(g); Object.assign(ghost.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' }); };
    let next = { ...start }; place(next);
    const move = (ev) => {
      const dx = ev.clientX - x0, dy = ev.clientY - y0; next = apply(start, dx / (cw + GAP), dy / (ROW + GAP));
      place(next); const r = rectOf(start);
      if (apply.kind === 'move') tile.style.transform = `translate(${dx}px, ${dy}px)`; else { tile.style.width = Math.max(cw, r.width + dx) + 'px'; tile.style.height = Math.max(ROW, r.height + dy) + 'px'; }
      const sr = scroller.getBoundingClientRect(); if (ev.clientY > sr.bottom - 30) scroller.scrollTop += 14; else if (ev.clientY < sr.top + 30) scroller.scrollTop -= 14;
    };
    const up = () => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); ghost.remove(); tile.classList.remove('dragging'); tile.style.transform = '';
      if (next.x === start.x && next.y === start.y && next.w === start.w && next.h === start.h) { layout(true); return; }
      env.edit(apply.kind === 'move' ? 'Move tile' : 'Resize tile', () => { Object.assign(t, { x: next.x, y: next.y, w: next.w, h: next.h }); settle(view.tiles, t); });
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  }
  const moveFn = Object.assign((s, dc, dr) => ({ ...s, x: Math.max(0, Math.min(COLS - s.w, Math.round(s.x + dc))), y: Math.max(0, Math.round(s.y + dr)) }), { kind: 'move' });
  const sizeFn = Object.assign((s, dc, dr) => ({ ...s, w: Math.max(2, Math.min(COLS - s.x, Math.round(s.w + dc))), h: Math.max(2, Math.round(s.h + dr)) }), { kind: 'size' });
  const moveStart = (e, t, tile) => dragTile(e, t, tile, moveFn);
  const resizeStart = (e, t, tile) => { e.stopPropagation(); dragTile(e, t, tile, sizeFn); };

  async function present() {
    editing = false; sel = null; drawFilters();
    center.classList.add('present');
    try { await center.requestFullscreen(); } catch { /* full screen refused: still show it large */ }
    setTimeout(() => layout(true), 120);
  }

  /* ---------------------------------------------------------- pictures of the whole dashboard */
  async function picture({ width = 1600, theme = 'light' } = {}) {
    const T0 = THEMES[theme]; const pad = 32, head = 76;
    const cw = (width - pad * 2 - GAP * (COLS - 1)) / COLS;
    const maxY = view.tiles.reduce((m, t) => Math.max(m, t.y + t.h), 0);
    const height = head + pad + maxY * (ROW + GAP);
    const cv = document.createElement('canvas'); const scale = 2; cv.width = width * scale; cv.height = height * scale;
    const g = cv.getContext('2d'); g.scale(scale, scale);
    g.fillStyle = theme === 'dark' ? '#121418' : '#f4f5f8'; g.fillRect(0, 0, width, height);
    g.fillStyle = T0.text; g.font = '600 22px Inter, sans-serif'; g.fillText(view.name || 'Dashboard', pad, 40);
    const act = view.filters.filter((f) => f.cond).map((f) => filterText(f.cond));
    g.fillStyle = T0.text2; g.font = '13px Inter, sans-serif'; g.fillText(act.length ? `Filtered: ${act.join(' · ')}` : `${env.book().title} · ${new Date().toLocaleDateString()}`, pad, 62);
    for (const t of view.tiles) {
      const c = chartView(t.view); const T = tableOf(c); if (!c || !T) continue;
      const x = pad + t.x * (cw + GAP), y = head + t.y * (ROW + GAP), w = t.w * cw + (t.w - 1) * GAP, hh = t.h * ROW + (t.h - 1) * GAP;
      g.fillStyle = T0.surface; g.strokeStyle = theme === 'dark' ? '#262a31' : '#e0e3e9'; g.lineWidth = 1;
      g.beginPath(); g.roundRect(x + 0.5, y + 0.5, w - 1, hh - 1, 10); g.fill(); g.stroke();
      let model; try { model = chartModel(T, c.spec, { filters: condsFor(T, null) }); } catch { continue; }
      const isKpi = c.spec.type === 'kpi';
      const svg = await chartSVGFile(model, { width: Math.round(w - 8), height: Math.round(hh - 8), theme, title: isKpi ? undefined : c.name || specTitle(T, c.spec) });
      const img = new Image(); img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
      try { await img.decode(); g.drawImage(img, x + 4, y + 4, w - 8, hh - 8); } catch { /* skip a tile that cannot be drawn */ }
    }
    return new Promise((res) => cv.toBlob(res, 'image/png'));
  }

  return {
    el, show, refresh, picture,
    tiles: () => charts,
    clearSelection: () => { if (sel) { sel = null; drawFilters(); drawTiles(); return true; } return false; },
    destroy: () => { ro.disconnect(); for (const c of charts.values()) c.chart?.destroy(); },
  };
}
