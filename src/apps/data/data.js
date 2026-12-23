// Enterprise Data: open a spreadsheet, CSV or JSON file (or try a sample), clean it up with steps that can
// always be undone, ask questions in plain words, and build charts and dashboards to share. An AI model is
// optional: without one, questions are read by Enterprise itself.
import { h, clear, injectCSS, debounce, isTyping, pickFiles, fmtDate, copyText, uid, blobToDataURL } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { button, iconBtn, dropdown, contextMenu, modal, ask, confirmDialog, toast } from '../../core/ui.js';
import { JsonHistory, restoreInto } from '../../core/history.js';
import { ai } from '../../ai/ai.js';
import { learn } from '../../core/learn.js';
import { CHART_CSS, APP_CSS } from './data-css.js';
import { DATA_ACCEPT, readDataFile, rowsFromPaste, toCSV, toJSON, toXLSX, tableFromRows } from './io.js';
import { plainValue, fmt, colIndex } from './table.js';
import { SAMPLES } from './samples.js';
import { newBook, newView, VIEW_ICON, createStore, usersOf, viewsOfTable, freeName, sqlName } from './store.js';
import { createTableView } from './table-view.js';
import { createChartView } from './chart-view.js';
import { createDashView, pack } from './dash-view.js';
import { createSqlView } from './sql-view.js';
import { questionToSpec, explainSpec, exampleQuestions, insightSpec, schemaText, aiSpecPrompt, readAiSpec } from './ask.js';
import { insights, keyDrivers, mainMeasures } from './stats.js';
import { CHART_TYPES, chartModel, modelTable, specTitle, suggestChart, normalizeSpec } from './chart-model.js';
import { renderChart, chartSVG, chartSVGFile, chartPNG, currentTheme } from './charts.js';
import { runSql } from './sql.js';
import { describeStep } from './steps.js';

const plural = (n, w) => `${n.toLocaleString()} ${w}${n === 1 ? '' : 's'}`;

export default async function create(ctx) {
  injectCSS('data', CHART_CSS + APP_CSS);
  const { project, shell, platform } = ctx;
  const blank = () => ({ books: [], active: null, prefs: {} });
  let st = project.data('data', blank);
  let store = createStore(project);
  let book = null, cur = null; // the open workbook and the tab on screen
  let failed = new Map(); // table id → why it could not be read
  const history = new JsonHistory(() => book, (b) => { restoreInto(book, b); afterChange(); }, { limit: 200 });
  const touch = () => { if (book) book.updated = Date.now(); project.touch('data'); };
  function edit(label, fn) { if (!book) return; history.checkpoint(label); fn(); touch(); afterChange(); }

  /* ---------------------------------------------------------- what the views need */
  const env = {
    book: () => book,
    table: (id) => book?.tables.find((t) => t.id === id) || null,
    result: (tb, opts) => (tb && book ? store.result(book, tb, opts) : null),
    edit, touch,
    loadError: (tb) => (tb ? failed.get(tb.id) || null : null),
    prefs: () => (st.prefs ||= {}),
    quickChart: (tb, colName) => quickChart(tb, colName),
    replaceSource: (tb) => replaceSource(tb),
    askInto: (v, q) => runAsk(q, { into: v }),
    newChartForDash: (dash) => { const v = newChart(); if (!v) return; edit('Add to dashboard', () => { const t = { id: uid('dtl'), view: v.id, x: 0, y: 0, w: 6, h: 4 }; dash.tiles.push(t); pack(dash.tiles, t); }); toast(`The new chart is on “${dash.name}” too. Build it here, then go back.`, { ms: 4500 }); },
    openView: (id) => openView(id),
    exportChart: (cv, model) => savePNG(cv, model),
    saveResult: (t, name) => saveResult(t, name),
    downloadTable: (t, name, anchor) => dropdown(anchor, tableExportItems(t, name), { minWidth: 220 }),
  };
  let tableView = null, chartView = null, dashView = null, sqlView = null;
  const viewMod = (kind) => {
    if (kind === 'table') return (tableView ||= mount(createTableView(env)));
    if (kind === 'chart') return (chartView ||= mount(createChartView(env)));
    if (kind === 'dash') return (dashView ||= mount(createDashView(env)));
    return (sqlView ||= mount(createSqlView(env)));
  };
  const mods = () => [tableView, chartView, dashView, sqlView].filter(Boolean);

  /* ---------------------------------------------------------- layout */
  const el = h('div.dt');
  const start = h('div.dts'); const work = h('div.dtw', { style: { display: 'none' } });
  const bar = h('div.dtw-bar'); const main = h('div.dtw-main'); const viewsBox = h('div.dtw-views'); const tabsBar = h('div.dtw-tabs'); const tabStrip = h('div.dtw-tabstrip');
  const insPanel = h('div.dti'); insPanel.hidden = true;
  const emptyMain = h('div.dtw-empty', icon('table', 30), h('div', 'This workbook is empty.'), button({ label: 'Add data from a file', icon: 'folder-open', variant: 'primary', onClick: () => importFiles() }));
  viewsBox.append(emptyMain); main.append(viewsBox, insPanel); work.append(bar, main, tabsBar); el.append(start, work);
  function mount(mod) { mod.el.style.display = 'none'; viewsBox.append(mod.el); return mod; }

  const titleIn = h('input.dtw-title', { spellcheck: false, title: 'Workbook name (click to rename)', 'aria-label': 'Workbook name' });
  titleIn.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter' || e.key === 'Escape') { if (e.key === 'Escape') titleIn.value = book?.title || ''; titleIn.blur(); } });
  titleIn.addEventListener('change', () => { const v = titleIn.value.trim(); if (book && v && v !== book.title) edit('Rename workbook', () => { book.title = v; }); else titleIn.value = book?.title || ''; });
  const askIn = h('input.dtw-ask-in', { placeholder: 'Ask a question about your data', spellcheck: true, 'aria-label': 'Ask a question about your data' });
  askIn.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') runAsk(); else if (e.key === 'Escape') { askIn.value = ''; askIn.blur(); } });
  const askBox = h('div.dtw-ask', icon('sparkles', 16), askIn, button({ label: 'Chart it', size: 'sm', variant: 'primary', title: 'Make a chart that answers the question', onClick: () => runAsk() }));
  const insBtn = button({ icon: 'lightbulb', label: 'Insights', size: 'sm', title: 'Things worth knowing about this table', onClick: () => toggleInsights() });
  const exportBtn = button({ icon: 'download', label: 'Export', size: 'sm', iconRight: 'chevron-down', onClick: (e) => dropdown(e.currentTarget, exportMenu(), { minWidth: 260, alignRight: true }) });
  bar.append(iconBtn('arrow-left', 'All workbooks', () => showStart()), titleIn, askBox, h('span.spacer'), insBtn, exportBtn);

  /* ---------------------------------------------------------- workbooks */
  function addBook(b) { st.books.unshift(b); project.touch('data'); return b; }
  async function openBook(id, { view } = {}) {
    const b = st.books.find((x) => x.id === id); if (!b) { showStart(); return; }
    book = b; failed = new Map(); history.clear(); closeInsights();
    if (st.active !== b.id) { st.active = b.id; project.touch('data'); }
    cur = b.views.find((v) => v.id === (view || b.active)) || b.views[0] || null;
    start.style.display = 'none'; work.style.display = '';
    drawTabs(); drawTitle(); renderView();
    failed = await store.load(b);
    if (book === b) { drawTabs(); renderView(); }
  }
  function showStart() {
    if (book) { thumbFor(book); }
    book = null; cur = null; history.clear(); closeInsights();
    if (st.active) { st.active = null; project.touch('data'); }
    work.style.display = 'none'; start.style.display = ''; drawStart();
  }
  function newWorkbook(title) { const b = addBook(newBook(freeName(st.books.map((x) => x.title), title || 'Untitled workbook'))); book = b; return b; }
  async function deleteBook(b) {
    if (!(await confirmDialog({ title: `Delete “${b.title}”?`, message: 'Its tables, charts and dashboards are deleted. The files you opened stay where they are.', okLabel: 'Delete workbook', danger: true }))) return;
    const i = st.books.indexOf(b); st.books.splice(i, 1); project.touch('data'); if (book === b) showStart(); else drawStart();
    toast(`Deleted “${b.title}”.`, { action: { label: 'Undo', onClick: () => { st.books.splice(i, 0, b); project.touch('data'); if (!book) drawStart(); } } });
  }
  function copyBook(b) {
    const c = structuredClone(b); const ids = new Map();
    c.id = uid('dbk'); c.title = freeName(st.books.map((x) => x.title), `${b.title} (copy)`); c.created = c.updated = Date.now();
    for (const t of c.tables) { const n = uid('dtb'); ids.set(t.id, n); t.id = n; }
    for (const v of c.views) { const n = uid('dvw'); ids.set(v.id, n); v.id = n; }
    for (const t of c.tables) for (const s of t.steps) if (s.table && ids.has(s.table)) s.table = ids.get(s.table);
    for (const v of c.views) { if (v.table) v.table = ids.get(v.table) || v.table; for (const tl of v.tiles || []) { tl.id = uid('dtl'); tl.view = ids.get(tl.view) || tl.view; } }
    c.active = ids.get(b.active) || null;
    st.books.unshift(c); project.touch('data'); drawStart();
  }

  /* ---------------------------------------------------------- after every change */
  function afterChange() {
    if (!book) return;
    cur = book.views.find((v) => v.id === cur?.id) || book.views.find((v) => v.id === book.active) || book.views[0] || null;
    ensureLoaded(); drawTabs(); drawTitle(); renderView();
    if (!insPanel.hidden) drawInsightsSoon();
  }
  function ensureLoaded() {
    const need = book.tables.filter((tb) => !store.loaded(tb) && !failed.has(tb.id)); if (!need.length) return;
    const b = book;
    Promise.all(need.map(async (tb) => { try { await store.loadOne(tb); } catch (e) { failed.set(tb.id, e.message || String(e)); } }))
      .then(() => { if (book === b) { drawTabs(); renderView(); if (!insPanel.hidden) drawInsightsSoon(); } });
  }
  function renderView() {
    for (const m of mods()) m.el.style.display = 'none';
    emptyMain.style.display = cur ? 'none' : '';
    if (!cur) return;
    const m = viewMod(cur.kind); m.el.style.display = ''; m.show(cur);
    if (book.active !== cur.id) { book.active = cur.id; project.touch('data'); }
    askIn.placeholder = askHint();
  }
  function openView(id) { const v = book?.views.find((x) => x.id === id); if (!v) return; cur = v; drawTabs(); renderView(); if (!insPanel.hidden) drawInsightsSoon(); }
  const drawTitle = () => { if (document.activeElement !== titleIn) titleIn.value = book?.title || ''; };
  function askHint() {
    const tb = currentTable(); const r = tb && env.result(tb); if (!r) return 'Ask a question about your data';
    const q = exampleQuestions(r.table, 1)[0]; return q ? `Ask a question, like “${q}”` : 'Ask a question about your data';
  }

  /* ---------------------------------------------------------- tabs */
  const tabName = (v) => {
    if (!v) return '';
    if (v.kind === 'table') return env.table(v.table)?.name || 'Table';
    if (v.kind === 'chart') { if (v.name) return v.name; const tb = env.table(v.table); const r = tb && env.result(tb); try { return (r && specTitle(r.table, v.spec)) || 'Chart'; } catch { return 'Chart'; } }
    return v.name || (v.kind === 'dash' ? 'Dashboard' : 'Query');
  };
  // the tabs scroll sideways inside their strip; “+” and the list of every tab stay in sight
  const allTabsBtn = iconBtn('list', 'All tabs', (e) => dropdown(e.currentTarget, (book?.views || []).map((v) => ({ label: tabName(v), icon: tabIcon(v), checked: v.id === cur?.id, onClick: () => openView(v.id) })), { minWidth: 240, alignRight: true }));
  const addTabBtn = iconBtn('plus', 'Add a chart, dashboard, query or more data', (e) => dropdown(e.currentTarget, addMenu(), { minWidth: 250 }));
  tabsBar.append(tabStrip, addTabBtn, h('span.spacer'), allTabsBtn);
  tabStrip.addEventListener('wheel', (e) => { if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && tabStrip.scrollWidth > tabStrip.clientWidth) { tabStrip.scrollLeft += e.deltaY; e.preventDefault(); } }, { passive: false });
  const tabIcon = (v) => { const tb = v.kind === 'table' ? env.table(v.table) : null; return tb && failed.has(tb.id) ? 'circle-alert' : v.kind === 'chart' ? CHART_TYPES[v.spec?.type]?.icon || VIEW_ICON.chart : VIEW_ICON[v.kind]; };
  function showOpenTab() {
    const on = tabStrip.querySelector('.dtw-tab.on'); if (!on) return;
    const l = on.offsetLeft, r = l + on.offsetWidth;
    if (l < tabStrip.scrollLeft) tabStrip.scrollLeft = l - 8; else if (r > tabStrip.scrollLeft + tabStrip.clientWidth) tabStrip.scrollLeft = r - tabStrip.clientWidth + 8;
  }
  function drawTabs() {
    const keep = tabStrip.scrollLeft; clear(tabStrip); tabsBar.hidden = !book; if (!book) return;
    for (const v of book.views) {
      const tb = v.kind === 'table' ? env.table(v.table) : null; const bad = tb && failed.has(tb.id);
      const label = h('span'); label.textContent = tabName(v);
      const b = h('button', { type: 'button', class: `dtw-tab${v.id === cur?.id ? ' on' : ''}`, draggable: true, title: bad ? failed.get(tb.id) : tabName(v), onclick: () => openView(v.id), ondblclick: () => renameView(v), oncontextmenu: (e) => contextMenu(e, tabMenu(v), { minWidth: 230 }) },
        icon(tabIcon(v), 14), label);
      b.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/x-enterprise-tab', v.id); e.dataTransfer.effectAllowed = 'move'; });
      b.addEventListener('dragover', (e) => { if ([...e.dataTransfer.types].includes('text/x-enterprise-tab')) { e.preventDefault(); b.classList.add('drop'); } });
      b.addEventListener('dragleave', () => b.classList.remove('drop'));
      b.addEventListener('drop', (e) => { b.classList.remove('drop'); const id = e.dataTransfer.getData('text/x-enterprise-tab'); if (id && id !== v.id) moveTab(id, v.id); });
      tabStrip.append(b);
    }
    tabStrip.scrollLeft = keep;
    requestAnimationFrame(() => { allTabsBtn.hidden = tabStrip.scrollWidth <= tabStrip.clientWidth + 1; showOpenTab(); });
  }
  function moveTab(id, before) { edit('Move tab', () => { const i = book.views.findIndex((v) => v.id === id); const [v] = book.views.splice(i, 1); book.views.splice(book.views.findIndex((x) => x.id === before), 0, v); }); }
  const addMenu = () => [
    { label: 'New chart', icon: 'chart-column', disabled: !book?.tables.length, onClick: () => newChart() },
    { label: 'New dashboard', icon: 'layout-dashboard', disabled: !book?.tables.length, onClick: () => newDash() },
    { label: 'New SQL query', icon: 'database', disabled: !book?.tables.length, onClick: () => newSql() },
    '-',
    { label: 'Add data from a file…', icon: 'folder-open', onClick: () => importFiles() },
    { label: 'Paste data…', icon: 'clipboard-paste', onClick: () => pasteDialog() },
    { label: 'Add a sample table', icon: 'flask-conical', submenu: SAMPLES.map((s) => ({ label: s.name, onClick: () => addSampleTable(s) })) },
  ];
  function tabMenu(v) {
    const items = [{ label: 'Rename…', icon: 'pencil', onClick: () => renameView(v) }, { label: 'Duplicate', icon: 'copy', onClick: () => duplicateView(v) }];
    if (v.kind === 'table') {
      const tb = env.table(v.table); const r = tb && env.result(tb);
      items.push({ label: 'New chart from this table', icon: 'chart-column', disabled: !r, onClick: () => newChart(tb.id) },
        { label: 'Download', icon: 'download', disabled: !r, submenu: r ? tableExportItems(r.table, tb.name) : [] },
        { label: 'Replace the data…', icon: 'refresh-cw', disabled: !tb, onClick: () => replaceSource(tb) });
    }
    if (v.kind === 'chart') {
      const dashes = book.views.filter((x) => x.kind === 'dash');
      items.push({ label: 'Add to a dashboard', icon: 'layout-dashboard', submenu: [...dashes.map((d) => ({ label: d.name || 'Dashboard', onClick: () => addToDash(d, v) })), dashes.length ? '-' : null, { label: 'New dashboard', icon: 'plus', onClick: () => { const d = newDash(); addToDash(d, v); } }].filter(Boolean) });
    }
    if (v.kind === 'dash') items.push({ label: 'Present', icon: 'presentation', onClick: () => { openView(v.id); setTimeout(() => dashView?.el.querySelector('.ddv-filters .btn:last-child')?.click(), 60); } });
    items.push('-', { label: v.kind === 'table' ? 'Delete table…' : 'Delete', icon: 'trash-2', danger: true, onClick: () => deleteView(v) });
    return items;
  }
  async function renameView(v) {
    const now = tabName(v);
    const name = await ask({ title: v.kind === 'table' ? 'Rename table' : v.kind === 'chart' ? 'Rename chart' : v.kind === 'dash' ? 'Rename dashboard' : 'Rename query', value: now }); if (!name?.trim() || name.trim() === now) return;
    const n = name.trim();
    if (v.kind === 'table') { const tb = env.table(v.table); if (!tb) return; const others = book.tables.filter((t) => t !== tb).map((t) => t.name.toLowerCase()); if (others.includes(n.toLowerCase())) { toast('Another table already has that name.', { kind: 'warn' }); return; } edit('Rename table', () => { tb.name = n; }); }
    else edit('Rename', () => { v.name = n; if (v.spec) v.spec.name = n; });
  }
  function duplicateView(v) {
    if (v.kind === 'table') {
      const tb = env.table(v.table); if (!tb) return;
      const copy = { ...structuredClone(tb), id: uid('dtb'), name: freeName(book.tables.map((t) => t.name), `${tb.name} (copy)`) };
      const src = store.source(tb); if (src) store.prime(copy, src);
      const nv = newView('table', { table: copy.id, widths: v.widths });
      edit('Duplicate table', () => { book.tables.push(copy); book.views.splice(book.views.indexOf(v) + 1, 0, nv); }); openView(nv.id); return;
    }
    const nv = { ...structuredClone(v), id: uid('dvw'), name: v.name ? freeName(book.views.map((x) => x.name || ''), `${v.name} (copy)`) : '' };
    if (nv.spec) nv.spec.name = nv.name || undefined;
    for (const t of nv.tiles || []) t.id = uid('dtl');
    edit('Duplicate', () => { book.views.splice(book.views.indexOf(v) + 1, 0, nv); }); openView(nv.id);
  }
  async function deleteView(v) {
    if (v.kind !== 'table') {
      const tilesOn = v.kind === 'chart' ? book.views.filter((d) => d.kind === 'dash' && d.tiles.some((t) => t.view === v.id)) : [];
      edit(`Delete ${v.kind === 'chart' ? 'chart' : v.kind === 'dash' ? 'dashboard' : 'query'}`, () => {
        book.views.splice(book.views.indexOf(v), 1);
        for (const d of tilesOn) { d.tiles = d.tiles.filter((t) => t.view !== v.id); pack(d.tiles); }
      });
      toast(`Deleted “${tabName(v)}”.${tilesOn.length ? ' It was taken off the dashboard too.' : ''}`, { action: { label: 'Undo', onClick: () => history.undo() } });
      return;
    }
    const tb = env.table(v.table); if (!tb) return;
    const users = usersOf(book, tb.id).filter((t) => t !== tb); const charts = viewsOfTable(book, tb.id).filter((x) => x.kind === 'chart');
    const what = [charts.length ? plural(charts.length, 'chart') : '', users.length ? `${plural(users.length, 'table')} that combine${users.length === 1 ? 's' : ''} it` : ''].filter(Boolean).join(' and ');
    if (!(await confirmDialog({ title: `Delete “${tb.name}”?`, message: what ? `${what[0].toUpperCase() + what.slice(1)} use${charts.length + users.length === 1 ? 's' : ''} this table. The charts are deleted too. You can undo this.` : 'The table and its clean-up steps are deleted. You can undo this.', okLabel: 'Delete table', danger: true }))) return;
    edit('Delete table', () => {
      const gone = new Set([v.id, ...charts.map((c) => c.id)]);
      book.views = book.views.filter((x) => !gone.has(x.id) && !(x.kind === 'table' && x.table === tb.id));
      for (const d of book.views) if (d.kind === 'dash' && d.tiles.some((t) => gone.has(t.view))) { d.tiles = d.tiles.filter((t) => !gone.has(t.view)); pack(d.tiles); }
      book.tables.splice(book.tables.indexOf(tb), 1);
    });
    toast(`Deleted “${tb.name}”.`, { action: { label: 'Undo', onClick: () => history.undo() } });
  }
  function addToDash(d, v) {
    if (!d) return;
    edit('Add to dashboard', () => { const sz = v.spec?.type === 'kpi' ? { w: 3, h: 2 } : ['donut', 'pie', 'treemap'].includes(v.spec?.type) ? { w: 4, h: 4 } : { w: 6, h: 4 }; const t = { id: uid('dtl'), view: v.id, x: 0, y: 0, ...sz }; d.tiles.push(t); pack(d.tiles, t); });
    toast(`Added to “${d.name || 'Dashboard'}”.`, { action: { label: 'Show', onClick: () => openView(d.id) } });
  }

  /* ---------------------------------------------------------- making things */
  function currentTable() {
    if (!book) return null;
    if (cur && (cur.kind === 'table' || cur.kind === 'chart')) { const tb = env.table(cur.table); if (tb) return tb; }
    if (cur?.kind === 'dash') { const first = cur.tiles.map((t) => book.views.find((v) => v.id === t.view)).find(Boolean); if (first) { const tb = env.table(first.table); if (tb) return tb; } }
    return book.tables[0] || null;
  }
  function newChart(tableId, spec, { name = '', open = true, label = 'New chart' } = {}) {
    const tb = (tableId && env.table(tableId)) || currentTable(); if (!tb) { toast('Add some data first.'); return null; }
    const s = normalizeSpec(spec || { type: 'column', y: [], filters: [] }); if (name) s.name = name;
    if (!s.labels) { const pref = learn.pref('data.labels', 'auto'); if (pref !== 'auto') s.labels = pref; } // “Numbers on new charts”, if they answered
    const v = newView('chart', { table: tb.id, name: s.name || '', spec: s });
    const at = cur ? book.views.indexOf(cur) + 1 : book.views.length;
    edit(label, () => { book.views.splice(at, 0, v); });
    if (open) openView(v.id);
    learn.signal?.('data.chart');
    return v;
  }
  function newDash() {
    const v = newView('dash', { name: freeName(book.views.map((x) => x.name || ''), 'Dashboard'), tiles: [], filters: [] });
    edit('New dashboard', () => { book.views.push(v); }); openView(v.id); learn.signal?.('data.dashboard'); return v;
  }
  function newSql() {
    const tb = currentTable();
    const v = newView('sql', { name: freeName(book.views.map((x) => x.name || ''), 'Query'), sql: tb ? `SELECT *\nFROM ${sqlName(tb.name)}\nLIMIT 100` : '' });
    edit('New query', () => { book.views.push(v); }); openView(v.id); return v;
  }
  function quickChart(tb, colName) {
    const r = env.result(tb); if (!r) return;
    let spec = null;
    try { spec = colName ? suggestChart(r.table, [colName]) : questionToSpec(r.table, exampleQuestions(r.table, 1)[0] || '').spec; } catch { spec = null; }
    if (!spec) spec = suggestChart(r.table, [r.table.cols[0]?.name].filter(Boolean)) || { type: 'column', y: [] };
    newChart(tb.id, spec);
  }
  async function addTable(t, { file, note, open = true, label = 'Add data' } = {}) {
    if (!book) newWorkbook(t.name);
    const src = await store.save(t, { file });
    const tb = { id: uid('dtb'), name: freeName(book.tables.map((x) => x.name), t.name || 'Data'), src, steps: [] };
    store.prime(tb, t);
    const v = newView('table', { table: tb.id });
    edit(label, () => { book.tables.push(tb); book.views.push(v); });
    if (open) { if (work.style.display === 'none') await openBook(book.id, { view: v.id }); else openView(v.id); }
    if (note) toast(note, { ms: 5500 });
    learn.signal?.('data.import');
    return tb;
  }
  function addSampleTable(s) {
    if (!book) newWorkbook(s.name);
    const tb = { id: uid('dtb'), name: freeName(book.tables.map((x) => x.name), s.name), src: { sample: s.id }, steps: [] };
    const v = newView('table', { table: tb.id });
    edit('Add sample table', () => { book.tables.push(tb); book.views.push(v); });
    openView(v.id);
  }
  /** A cover with a spinner while a big file is read (the reading itself keeps the computer busy). */
  async function busy(text) {
    const cover = h('div.dt-busy', { role: 'status' }, h('div.dt-busyc', h('span.spinner', { style: { width: '18px', height: '18px' } }), h('span', text)));
    el.append(cover);
    await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 40))); // let it show before the work starts
    return () => cover.remove();
  }
  const sizeText = (b) => (b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : b >= 1e6 ? `${Math.round(b / 1e6)} MB` : `${Math.max(1, Math.round(b / 1e3))} KB`);
  async function importFiles(files) {
    files ||= await pickFiles({ accept: DATA_ACCEPT, multiple: true }); if (!files?.length) return false;
    let made = 0;
    for (const f of files) {
      const done = f.size > 3e6 ? await busy(`Opening ${f.name} (${sizeText(f.size)})…`) : null;
      try {
        const parts = await readDataFile(f);
        for (const p of parts) { await addTable(p.table, { file: f.name, note: p.note, open: made === 0, label: `Open ${f.name}` }); made++; }
      } catch (e) { toast(`${f.name}: ${e.message || e}`, { kind: 'error', ms: 7000 }); }
      finally { done?.(); }
    }
    if (made > 1) toast(`Added ${plural(made, 'table')}.`);
    return made > 0;
  }
  async function replaceSource(tb) {
    const [f] = (await pickFiles({ accept: DATA_ACCEPT })) || []; if (!f) return;
    const done = f.size > 3e6 ? await busy(`Opening ${f.name} (${sizeText(f.size)})…`) : null;
    try {
      const parts = await readDataFile(f);
      const p = parts.find((x) => x.name.toLowerCase() === tb.name.toLowerCase()) || parts[0];
      const src = await store.save(p.table, { file: f.name });
      store.forget(tb); failed.delete(tb.id);
      edit('Replace the data', () => { tb.src = src; });
      store.prime(tb, p.table); afterChange();
      const r = env.result(tb); const bad = r ? r.errors.size : 0;
      toast(bad ? `New data is in. ${plural(bad, 'step')} no longer fit${bad === 1 ? 's' : ''} it and ${bad === 1 ? 'is' : 'are'} marked in red.` : `New data is in: ${plural(p.table.n, 'row')}. Every step still works.`, { kind: bad ? 'warn' : 'ok', ms: 5000 });
    } catch (e) { toast(e.message || String(e), { kind: 'error' }); } finally { done?.(); }
  }
  async function saveResult(t, name) {
    if (!t) return;
    await addTable({ ...t, name: name ? `${name} result` : 'Query result' }, { label: 'Save query result' });
  }
  function pasteDialog() {
    const ta = h('textarea.input.dtw-paste', { placeholder: 'Paste rows from a spreadsheet, a web page table or CSV text here.', spellcheck: false });
    let html = '';
    ta.addEventListener('paste', (e) => { html = e.clipboardData?.getData('text/html') || ''; });
    ta.addEventListener('keydown', (e) => e.stopPropagation());
    const m = modal({ title: 'Paste data', icon: 'clipboard-paste', width: 560, body: h('div.stack', ta, h('div.dim.small', 'The first row should name the columns. Enterprise works out which columns hold numbers and dates.')), actions: [
      { label: 'Cancel' },
      { label: 'Add table', primary: true, onClick: () => {
        const rows = rowsFromPaste({ html, text: ta.value }); if (rows.length < 2) { toast('There need to be at least two rows: the names and one row of data.', { kind: 'warn' }); return false; }
        const r = tableFromRows('Pasted data', rows); if (!r.table.cols.length) { toast('No table was found in that text.', { kind: 'warn' }); return false; }
        addTable(r.table, { label: 'Paste data' }); return true;
      } }] });
    setTimeout(() => ta.focus(), 30); return m;
  }
  async function openSample(s) {
    const b = newBook(s.name);
    const tb = { id: uid('dtb'), name: s.name, src: { sample: s.id }, steps: [] };
    b.tables.push(tb); b.views.push(newView('table', { table: tb.id }));
    const charts = s.charts.map((spec) => newView('chart', { table: tb.id, name: spec.name || '', spec: normalizeSpec(structuredClone(spec)) }));
    b.views.push(...charts);
    let dash = null;
    if (s.dashboard) {
      dash = newView('dash', { name: s.dashboard.name, filters: s.dashboard.filters.map((col) => ({ col, cond: null })), tiles: s.dashboard.layout.filter(([ci]) => charts[ci]).map(([ci, x, y, w, hh]) => ({ id: uid('dtl'), view: charts[ci].id, x, y, w, h: hh })) });
      b.views.push(dash);
    }
    b.title = freeName(st.books.map((x) => x.title), s.name);
    addBook(b); await openBook(b.id, { view: dash?.id });
    learn.signal?.('data.sample');
  }

  /* ---------------------------------------------------------- asking questions */
  let askAbort = null;
  async function runAsk(q = askIn.value.trim(), { into } = {}) {
    if (!q) { askIn.focus(); return; }
    const tb = (into && env.table(into.table)) || tableForQuestion(q); if (!tb) { toast('Add some data first.'); return; }
    const r = env.result(tb); if (!r) { toast(env.loadError(tb) || 'The data is still loading. Try again in a moment.'); return; }
    const T = r.table; let out = null;
    if (ai.hasAny('chat')) {
      askAbort?.abort(); const ctl = new AbortController(); askAbort = ctl; askBox.classList.add('busy');
      const timer = setTimeout(() => ctl.abort(), 30000);
      try { const spec = readAiSpec(T, await ai.complete(aiSpecPrompt(T, q), { temperature: 0.1, maxTokens: 700, signal: ctl.signal })); if (spec) out = { spec, explain: explainSpec(T, spec), ai: true }; }
      catch { /* Enterprise's own reader answers instead */ }
      finally { clearTimeout(timer); if (askAbort === ctl) { askAbort = null; askBox.classList.remove('busy'); } }
      if (ctl.signal.aborted && askAbort !== null) return; // a newer question replaced this one
    }
    if (!out) out = questionToSpec(T, q);
    if (out.error) { toast(out.error, { kind: 'warn', ms: 6500 }); return; }
    if (into) { edit('Answer the question', () => { into.spec = normalizeSpec(out.spec); into.name = out.spec.name || ''; into.table = tb.id; }); openView(into.id); }
    else newChart(tb.id, out.spec, { name: out.spec.name || '', label: 'Chart from a question' });
    askIn.value = '';
    toast(out.explain || 'Here is a chart for that.', { kind: 'ok', ms: 5000, action: { label: 'Undo', onClick: () => history.undo() } });
    learn.signal?.('data.ask');
  }
  /** The table a question is about: one it names, else the one on screen. */
  function tableForQuestion(q) {
    const low = q.toLowerCase();
    const named = book?.tables.filter((t) => low.includes(t.name.toLowerCase())).sort((a, b) => b.name.length - a.name.length)[0];
    return named || currentTable();
  }

  /* ---------------------------------------------------------- insights */
  const insCache = new WeakMap(); let insTarget = null;
  const drawInsightsSoon = debounce(() => drawInsights(), 80);
  function toggleInsights() { if (insPanel.hidden) { insPanel.hidden = false; insBtn.classList.add('active'); drawInsights(); learn.signal?.('data.insights'); } else closeInsights(); }
  function closeInsights() { insPanel.hidden = true; insBtn.classList.remove('active'); clear(insPanel); }
  function drawInsights() {
    if (insPanel.hidden) return;
    clear(insPanel);
    const tb = currentTable(); const r = tb && env.result(tb);
    insPanel.append(h('div.dti-h', icon('lightbulb', 16), h('b', 'Insights'), h('span.spacer'), iconBtn('x', 'Close', () => closeInsights(), { size: 'sm' })));
    if (!r) { insPanel.append(h('div.dti-none', tb ? env.loadError(tb) || 'Loading…' : 'Add some data first.')); return; }
    const T = r.table; const sub = h('div.dti-sub'); sub.textContent = `What stands out in “${tb.name}” (${plural(T.n, 'row')}).`; insPanel.append(sub);
    let list = insCache.get(r.table);
    if (!list) { try { list = insights(T); } catch (e) { list = []; console.warn('insights', e); } insCache.set(r.table, list); }
    if (!list.length) insPanel.append(h('div.dti-none', 'Nothing stands out yet. Try a chart, or check the column summaries in the table.'));
    const previews = [];
    for (const ins of list) {
      let spec = null; try { spec = insightSpec(T, ins); } catch { spec = null; }
      const fix = ins.kind === 'missing' && ins.cols?.[0] ? { label: 'Remove those rows', step: { type: 'removeEmpty', cols: [ins.cols[0]] } } : ins.kind === 'dupes' ? { label: 'Remove duplicates', step: { type: 'dedupe' } } : null;
      const title = h('b'); title.textContent = ins.title; const text = h('div.dti-x'); text.textContent = ins.text;
      const pv = h('div.dti-pv');
      const card = h('div.dti-card', h('div.dti-ch', icon(ins.icon || 'lightbulb', 15), title), text, spec ? pv : null,
        h('div.dti-acts',
          spec ? button({ label: 'Make this chart', icon: CHART_TYPES[spec.type]?.icon || 'chart-column', size: 'sm', onClick: () => newChart(tb.id, spec, { name: spec.name || ins.title, label: 'Chart from an insight' }) }) : null,
          fix ? button({ label: fix.label, icon: 'wand-sparkles', size: 'sm', onClick: () => edit(describeStep(fix.step), () => { tb.steps.push(fix.step); }) }) : null));
      insPanel.append(card); if (spec) previews.push([pv, spec]);
    }
    // small pictures of each chart, drawn after the panel is on screen
    const theme = currentTheme(); let i = 0;
    const next = () => { if (insPanel.hidden || i >= previews.length) return; const [pv, spec] = previews[i++]; if (pv.isConnected) { try { const m = chartModel(T, normalizeSpec({ ...spec, labels: 'none' })); const c = renderChart(m, { width: 276, height: 120, theme, interactive: false, labels: 'none', label: spec.name || '' }); pv.append(c.el); } catch { pv.remove(); } } setTimeout(next, 0); };
    setTimeout(next, 0);
    // what goes with a number
    const targets = T.cols.filter((c) => c.type === 'number' && c.role !== 'dim');
    if (!targets.length) return;
    const main = insTarget && targets.find((c) => c.name === insTarget) ? insTarget : (mainMeasures(T)[0]?.name || targets[0].name);
    const sel = h('select.select', { 'aria-label': 'The number to explain' }, ...targets.map((c) => h('option', { value: c.name }, c.name))); sel.value = main;
    const box = h('div.dti-drivers');
    const draw = () => {
      clear(box); insTarget = sel.value; let ds = [];
      try { ds = keyDrivers(T, sel.value); } catch (e) { box.append(h('div.dti-none', e.message)); return; }
      if (!ds.length) { box.append(h('div.dti-none', 'No other column goes clearly with it.')); return; }
      for (const d of ds) {
        const word = d.strength >= 0.25 ? 'Strong' : d.strength >= 0.09 ? 'Some' : 'Weak';
        const name = h('b'); name.textContent = d.col; const txt = h('div.dti-x'); txt.textContent = d.text;
        const spec = d.kind === 'number' ? { type: 'scatter', x: { col: d.col, bin: false }, y: [{ col: sel.value, agg: 'none' }], trend: 'linear' } : { type: 'bar', x: { col: d.col }, y: [{ col: sel.value, agg: 'avg' }], sort: 'value-desc', ref: 'average' };
        box.append(h('button.dti-d', { type: 'button', title: 'Make a chart of this', onclick: () => newChart(tb.id, spec, { label: 'Chart from an insight' }) },
          h('div.dti-dh', name, h('span.dti-dw', word)), h('div.dti-meter', h('i', { style: { width: `${Math.max(4, Math.round(Math.sqrt(d.strength) * 100))}%` } })), txt));
      }
    };
    sel.addEventListener('change', draw);
    insPanel.append(h('div.dti-sec', h('span', 'What goes with'), sel), box); draw();
  }

  /* ---------------------------------------------------------- export and sending */
  const safeName = (s) => String(s || 'Data').replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 80) || 'Data';
  function tableExportItems(t, name) {
    if (!t) return [{ label: 'Nothing to download yet.', disabled: true }];
    return [
      { label: 'CSV file', icon: 'file-text', onClick: () => platform.download(new Blob([toCSV(t, { bom: true })], { type: 'text/csv' }), `${safeName(name)}.csv`) },
      { label: 'Excel workbook', icon: 'sheet', onClick: async () => platform.download(await toXLSX([{ ...t, name: name || t.name }]), `${safeName(name)}.xlsx`) },
      { label: 'JSON file', icon: 'braces', onClick: () => platform.download(new Blob([toJSON(t)], { type: 'application/json' }), `${safeName(name)}.json`) },
      { label: 'Copy all rows', icon: 'copy', onClick: () => { copyText(toCSV(t, { delimiter: '\t' })); toast(`Copied ${plural(t.n, 'row')}. Paste them into a spreadsheet.`, { kind: 'ok' }); } },
    ];
  }
  function chartParts(v) {
    const tb = v && env.table(v.table); const r = tb && env.result(tb); if (!r) return null;
    try { return { T: r.table, model: chartModel(r.table, v.spec), name: tabName(v) }; } catch { return null; }
  }
  async function savePNG(v, model) {
    const p = model ? { model, name: tabName(v) } : chartParts(v); if (!p) return;
    platform.download(await chartPNG(p.model, { width: 1200, height: 700, theme: 'light', title: p.name }), `${safeName(p.name)}.png`);
  }
  function chartExportItems(v) {
    const p = chartParts(v); if (!p) return [{ label: 'Nothing to export yet.', disabled: true }];
    return [
      { label: 'Picture (PNG)', icon: 'file-image', onClick: () => savePNG(v, p.model) },
      { label: 'Picture you can edit (SVG)', icon: 'file-code', onClick: async () => platform.download(new Blob([await chartSVGFile(p.model, { width: 1200, height: 700, theme: 'light', title: p.name })], { type: 'image/svg+xml' }), `${safeName(p.name)}.svg`) },
      { label: 'Copy as a picture', icon: 'copy', onClick: async () => { try { const blob = await chartPNG(p.model, { width: 1200, height: 700, theme: 'light', title: p.name }); await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]); toast('Copied the chart.', { kind: 'ok' }); } catch { toast('The chart could not be copied. Save it as a picture instead.', { kind: 'warn' }); } } },
      { label: 'The chart’s numbers (CSV)', icon: 'table', onClick: () => { const m = modelTable(p.model); const esc = (x) => (/[",\n]/.test(String(x)) ? `"${String(x).replace(/"/g, '""')}"` : String(x)); platform.download(new Blob(['\ufeff' + [m.head, ...m.rows].map((r) => r.map(esc).join(',')).join('\r\n')], { type: 'text/csv' }), `${safeName(p.name)}.csv`); } },
    ];
  }
  async function dashPNG(v) { if (!dashView || cur?.id !== v.id) { openView(v.id); await new Promise((r) => setTimeout(r, 60)); } return dashView.picture({ width: 1600, theme: 'light' }); }
  async function exportWorkbook() {
    const ts = book.tables.map((tb) => env.result(tb)?.table).filter(Boolean); if (!ts.length) return;
    platform.download(await toXLSX(ts), `${safeName(book.title)}.xlsx`);
  }
  function exportMenu() {
    if (!book) return [{ label: 'Open a workbook first.', disabled: true }];
    const items = [];
    if (cur?.kind === 'table') { const tb = env.table(cur.table); items.push({ header: 'This table' }, ...tableExportItems(tb && env.result(tb)?.table, tb?.name)); }
    if (cur?.kind === 'chart') items.push({ header: 'This chart' }, ...chartExportItems(cur));
    if (cur?.kind === 'dash') {
      const v = cur;
      items.push({ header: 'This dashboard' },
        { label: 'Picture (PNG)', icon: 'file-image', disabled: !v.tiles.length, onClick: async () => platform.download(await dashPNG(v), `${safeName(v.name)}.png`) },
        { label: 'PDF', icon: 'file-text', disabled: !v.tiles.length, onClick: async () => { const png = await dashPNG(v); const bmp = await createImageBitmap(png); const wide = bmp.width >= bmp.height; bmp.close?.(); const [pw, ph] = wide ? [13.333, 7.5] : [8.27, 11.69]; const url = await blobToDataURL(png); await platform.savePDF(`<!doctype html><html><head><meta charset="utf-8"><style>@page{size:${pw}in ${ph}in;margin:0}html,body{margin:0}.pg{width:${pw}in;height:${ph}in;box-sizing:border-box;padding:10mm;display:flex;align-items:center;justify-content:center;overflow:hidden}img{display:block;max-width:100%;max-height:100%}</style></head><body><div class="pg"><img src="${url}"></div></body></html>`, `${safeName(v.name)}.pdf`, { pageSize: { width: pw, height: ph } }); } });
    }
    if (cur?.kind === 'sql') items.push({ header: 'Query result' }, ...tableExportItems(sqlView?.result(), cur.name));
    items.push('-', { label: 'Every table as one Excel workbook', icon: 'sheet', disabled: !book.tables.length, onClick: exportWorkbook });
    const targets = sendTargets(); if (targets.length) items.push('-', { header: 'Send to' }, ...targets.map((s) => ({ label: s.label, icon: 'send', onClick: s.run })));
    return items;
  }
  function sendTargets() {
    if (!book || !cur) return [];
    const toRows = (t) => [t.cols.map((c) => c.name), ...Array.from({ length: Math.min(t.n, 100000) }, (_, r) => t.cols.map((c) => plainValue(c.v[r], c)))];
    if (cur.kind === 'chart') {
      const v = cur; const p = chartParts(v); if (!p) return [];
      const png = () => chartPNG(p.model, { width: 1200, height: 700, theme: 'light', title: p.name });
      return [
        { app: 'presents', label: 'Put this chart on a slide', run: async () => shell.send('presents', { kind: 'image', blob: await png(), name: p.name }) },
        { app: 'writings', label: 'Put this chart in a document', run: async () => shell.send('writings', { kind: 'image', blob: await png(), name: p.name }) },
        { app: 'design', label: 'Use this chart in a design', run: async () => shell.send('design', { kind: 'image', blob: await png(), name: p.name }) },
        { app: 'sheets', label: 'Open the chart’s numbers in Spreadsheets', run: () => { const m = modelTable(p.model); shell.send('sheets', { kind: 'table', name: p.name, rows: [m.head, ...m.rows] }); } },
      ];
    }
    if (cur.kind === 'table') {
      const tb = env.table(cur.table); const r = tb && env.result(tb); if (!r) return [];
      return [{ app: 'sheets', label: 'Open this table in Spreadsheets', run: () => shell.send('sheets', { kind: 'table', name: tb.name, rows: toRows(r.table) }) }];
    }
    if (cur.kind === 'dash' && cur.tiles.length) {
      const v = cur;
      return [
        { app: 'presents', label: 'Put this dashboard on a slide', run: async () => shell.send('presents', { kind: 'image', blob: await dashPNG(v), name: v.name }) },
        { app: 'writings', label: 'Put this dashboard in a document', run: async () => shell.send('writings', { kind: 'image', blob: await dashPNG(v), name: v.name }) },
      ];
    }
    if (cur.kind === 'sql') { const t = sqlView?.result(); return t ? [{ app: 'sheets', label: 'Open the result in Spreadsheets', run: () => shell.send('sheets', { kind: 'table', name: cur.name || 'Query', rows: toRows(t) }) }] : []; }
    return [];
  }

  /* ---------------------------------------------------------- start screen */
  const sampleThumbs = new Map();
  function thumbFor(b) {
    const cv = b.views.find((v) => v.kind === 'chart'); if (!cv) { b.thumb = ''; return; }
    const tb = b.tables.find((t) => t.id === cv.table); const r = tb && book === b ? store.result(b, tb) : null; if (!r) return;
    try { const m = chartModel(r.table, normalizeSpec({ ...cv.spec, labels: 'none' })); b.thumb = chartSVG(m, { width: 320, height: 180, theme: 'light', labels: 'none' }); } catch { b.thumb = ''; }
  }
  const svgImg = (svg) => (svg ? h('img', { src: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg), alt: '', draggable: false }) : null);
  function drawStart() {
    const inp = h('input.dts-ask-in', { placeholder: 'What do you want to find out? Open a file first, or try a sample below.', spellcheck: true });
    inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') openFirst(); });
    async function openFirst() { const ok = await importFiles(); if (ok && inp.value.trim()) runAsk(inp.value.trim()); }
    const card = (b) => h('button.dts-book', { type: 'button', onclick: () => openBook(b.id), oncontextmenu: (e) => contextMenu(e, [
      { label: 'Open', icon: 'folder-open', onClick: () => openBook(b.id) },
      { label: 'Rename…', icon: 'pencil', onClick: async () => { const v = await ask({ title: 'Rename workbook', value: b.title }); if (v?.trim()) { b.title = v.trim(); b.updated = Date.now(); project.touch('data'); drawStart(); } } },
      { label: 'Make a copy', icon: 'copy', onClick: () => copyBook(b) }, '-',
      { label: 'Delete…', icon: 'trash-2', danger: true, onClick: () => deleteBook(b) }]) },
    h('div.dts-thumb', svgImg(b.thumb) || h('div.dts-ph', icon('table', 26))),
    h('div.dts-meta', h('b', b.title), h('span.dim', `${plural(b.tables.length, 'table')} · ${plural(b.views.filter((v) => v.kind === 'chart').length, 'chart')} · ${fmtDate(b.updated)}`)));
    const sampleCard = (s) => {
      const th = h('div.dts-thumb', svgImg(sampleThumbs.get(s.id)) || h('div.dts-ph', icon(s.icon || 'table', 26)));
      return h('button.dts-sample', { type: 'button', title: s.desc, onclick: () => openSample(s), dataset: { sample: s.id } }, th, h('div.dts-meta', h('b', s.name), h('span.dim', s.desc)));
    };
    clear(start);
    start.append(h('div.dts-in',
      h('div.dts-hero', h('div.dts-logo', icon('chart-column', 26)), h('div', h('h1', 'Enterprise Data'), h('p', 'Open a spreadsheet or CSV file, clean it up, ask questions in plain words, and build charts and dashboards.'))),
      h('div.dts-actions',
        button({ label: 'Open a file', icon: 'folder-open', variant: 'primary', size: 'lg', title: 'CSV, Excel (.xlsx), JSON or text files', onClick: () => importFiles() }),
        button({ label: 'Paste data', icon: 'clipboard-paste', size: 'lg', title: 'Rows copied from a spreadsheet or a table on a web page', onClick: () => pasteDialog() }),
        button({ label: 'Empty workbook', icon: 'plus', size: 'lg', variant: 'ghost', onClick: () => { const b = newWorkbook(); openBook(b.id); } })),
      h('div.dts-hint', icon('lock', 13), h('span', 'Your data stays on this computer. A file with a million rows opens in a few seconds.')),
      st.books.length ? h('div.dts-sec', h('div.dts-sech', h('h2', 'Your workbooks')), h('div.dts-grid', ...st.books.map(card))) : null,
      h('div.dts-sec', h('div.dts-sech', h('h2', 'Try a sample'), h('span.dim', 'Made-up data with charts and a dashboard to explore')), h('div.dts-grid', ...SAMPLES.map(sampleCard)))));
    // sample pictures are drawn one by one after the screen is up
    const todo = SAMPLES.filter((s) => !sampleThumbs.has(s.id) && s.charts?.length);
    let i = 0; const next = () => {
      if (book || i >= todo.length) return; const s = todo[i++];
      try { const t = s.make(); const m = chartModel(t, normalizeSpec({ ...s.charts[0], labels: 'none' })); sampleThumbs.set(s.id, chartSVG(m, { width: 320, height: 180, theme: 'light', labels: 'none' })); }
      catch { sampleThumbs.set(s.id, ''); }
      const th = start.querySelector(`[data-sample="${s.id}"] .dts-thumb`); const img = svgImg(sampleThumbs.get(s.id)); if (th && img) th.replaceChildren(img);
      setTimeout(next, 16);
    };
    setTimeout(next, 30);
  }

  /* ---------------------------------------------------------- keyboard, theme */
  window.addEventListener('keydown', (e) => {
    if (shell.current !== 'data' || !book || work.style.display === 'none' || isTyping(e) || e.defaultPrevented || document.querySelector('.modal-backdrop:not(.closing), .palette-backdrop, .menu, .popover')) return;
    const ctrl = e.ctrlKey || e.metaKey;
    if (e.key === '/' && !ctrl) { e.preventDefault(); askIn.focus(); return; }
    if (e.key === 'Escape') { if (!insPanel.hidden) { closeInsights(); e.preventDefault(); return; } if (cur?.kind === 'dash' && dashView?.clearSelection()) { e.preventDefault(); return; } }
    if (ctrl && !e.shiftKey && (e.key === 'PageDown' || e.key === 'PageUp')) { const i = book.views.indexOf(cur); const j = i + (e.key === 'PageDown' ? 1 : -1); if (book.views[j]) { openView(book.views[j].id); e.preventDefault(); } }
  });
  new MutationObserver(() => { if (book && cur && (cur.kind === 'chart' || cur.kind === 'dash')) renderView(); if (!insPanel.hidden) drawInsightsSoon(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  /* ---------------------------------------------------------- invert: flip the last filter */
  function invertSelection() {
    if (!book || !cur) return false;
    if (cur.kind === 'table') {
      const tb = env.table(cur.table); const i = tb ? tb.steps.map((s, j) => (s.type === 'filter' && !s.off ? j : -1)).filter((j) => j >= 0).pop() : undefined;
      if (i == null) { toast('Add a filter first. Invert then shows the rows it hides.'); return true; }
      edit('Invert filter', () => { tb.steps[i].exclude = !tb.steps[i].exclude; }); toast(tb.steps[i].exclude ? 'Now showing the rows the filter hid.' : 'Back to the rows the filter keeps.'); return true;
    }
    if (cur.kind === 'chart') {
      const f = cur.spec.filters?.[cur.spec.filters.length - 1];
      if (!f || !['is', 'isnot'].includes(f.op)) { toast('Invert works on a “pick values” filter. Add one to the chart first.'); return true; }
      edit('Invert filter', () => { f.op = f.op === 'is' ? 'isnot' : 'is'; }); return true;
    }
    return false;
  }

  /* ---------------------------------------------------------- AI tools */
  const T = (name, title, description, properties, run, required = [], mutates = true) => ({ name, title, description, parameters: { type: 'object', properties, required }, run, mutates, summarize: (a) => a.question || a.name || a.table || (a.sql ? a.sql.slice(0, 60) : '') });
  const tableArg = (name) => { if (!book) return null; if (!name) return currentTable(); const low = String(name).toLowerCase(); return book.tables.find((t) => t.name.toLowerCase() === low) || book.tables.find((t) => t.name.toLowerCase().includes(low)) || null; };
  const needBook = () => { if (!book) return { error: 'No workbook is open in Enterprise Data. Ask the person to open a data file or a sample first.' }; return null; };
  const STEP_TYPES = ['filter', 'sort', 'removeCols', 'keepCols', 'rename', 'retype', 'format', 'fill', 'replace', 'text', 'round', 'split', 'extract', 'calc', 'dedupe', 'removeEmpty', 'group', 'limit', 'bin', 'unpivot', 'pivot'];
  const aiTools = () => [
    T('data_schema', 'Read the workbook', 'List the tables of the open workbook (columns, types, example values, clean-up steps) and its charts and dashboards.', {}, async () => {
      const no = needBook(); if (no) return no;
      const tables = book.tables.map((tb) => { const r = env.result(tb); return r ? `${schemaText(r.table)}\nClean-up steps: ${tb.steps.length ? tb.steps.map((s) => describeStep(s, (id) => env.table(id)?.name)).join('; ') : 'none'}` : `Table “${tb.name}”: ${env.loadError(tb) || 'still loading'}`; });
      return { workbook: book.title, tables, charts: book.views.filter((v) => v.kind === 'chart').map((v) => ({ id: v.id, name: tabName(v), type: v.spec.type, table: env.table(v.table)?.name })), dashboards: book.views.filter((v) => v.kind === 'dash').map((v) => ({ id: v.id, name: v.name, charts: v.tiles.length })) };
    }, [], false),
    T('data_query', 'Run a SQL query', 'Run a read-only SQL SELECT query over the workbook’s tables (after their clean-up steps) and get up to 50 rows back. Quote names with spaces in double quotes, like "Unit price". Supports WHERE, GROUP BY, HAVING, ORDER BY, LIMIT, JOIN, CASE and functions such as YEAR(), YEARMONTH(), ROUND(), COUNT(DISTINCT x).', { sql: { type: 'string', description: 'The SELECT query.' } }, async ({ sql }) => {
      const no = needBook(); if (no) return no;
      const tables = {}; for (const tb of book.tables) { const r = env.result(tb); if (r) tables[tb.name] = r.table; }
      try { const t = runSql(String(sql || ''), tables, { maxRows: 100000 }); return { rows: t.n, columns: t.cols.map((c) => c.name), data: Array.from({ length: Math.min(50, t.n) }, (_, r) => t.cols.map((c) => fmt(c.v[r], c))) }; }
      catch (e) { return { error: e.message || String(e) }; }
    }, ['sql'], false),
    T('data_chart', 'Make a chart', 'Make a new chart in the open workbook from a plain-words question (like "total sales by month for the Airport store"). The chart opens as a new tab; the person can change it.', { question: { type: 'string', description: 'What the chart should show, in plain words.' }, table: { type: 'string', description: 'Table name (optional; defaults to the one on screen).' } }, async ({ question, table }) => {
      const no = needBook(); if (no) return no; const tb = tableArg(table); if (!tb) return { error: `There is no table called “${table}”.` };
      const r = env.result(tb); if (!r) return { error: 'The table is still loading.' };
      let out = null;
      if (ai.hasAny('chat')) { try { const spec = readAiSpec(r.table, await ai.complete(aiSpecPrompt(r.table, question), { temperature: 0.1, maxTokens: 700 })); if (spec) out = { spec, explain: explainSpec(r.table, spec) }; } catch { out = null; } }
      out ||= questionToSpec(r.table, String(question || '')); if (out.error) return { error: out.error };
      const v = newChart(tb.id, out.spec, { name: out.spec.name || '', label: 'AI: make a chart' });
      return { ok: true, chart: tabName(v), type: out.spec.type, explanation: out.explain };
    }, ['question']),
    T('data_step', 'Add a clean-up step', `Add one clean-up step to a table (the original data is kept; the person can undo or turn steps off). Give the step as JSON with a "type" of: ${STEP_TYPES.join(', ')}. Examples: {"type":"filter","col":"Store","op":"is","values":["Airport"]}, {"type":"calc","name":"Profit","formula":"[Revenue] - [Cost]"}, {"type":"rename","col":"amt","to":"Amount"}, {"type":"fill","col":"Region","how":"down"}, {"type":"group","by":["Store"],"aggs":[{"col":"Total","fn":"sum","as":"Total"}]}.`, { step: { type: 'string', description: 'The step as a JSON object.' }, table: { type: 'string', description: 'Table name (optional).' } }, async ({ step, table }) => {
      const no = needBook(); if (no) return no; const tb = tableArg(table); if (!tb) return { error: `There is no table called “${table}”.` };
      let s; try { s = typeof step === 'string' ? JSON.parse(step) : step; } catch { return { error: 'The step is not valid JSON.' }; }
      if (!s || !STEP_TYPES.includes(s.type)) return { error: `Unknown step type. Use one of: ${STEP_TYPES.join(', ')}.` };
      edit(`AI: ${describeStep(s, (id) => env.table(id)?.name)}`, () => { tb.steps.push(s); });
      const r = env.result(tb); const err = r?.errors.get(tb.steps.length - 1);
      if (err) { history.undo(); return { error: err }; }
      return { ok: true, step: describeStep(s, (id) => env.table(id)?.name), rows: r?.table.n, columns: r?.table.cols.map((c) => c.name) };
    }, ['step']),
    T('data_insights', 'Find insights', 'List what stands out in a table (trends, peaks, top groups, differences, links between numbers, missing values, duplicates), and optionally what goes with one number column.', { table: { type: 'string', description: 'Table name (optional).' }, explain: { type: 'string', description: 'A number column to find the key drivers of (optional).' } }, async ({ table, explain }) => {
      const no = needBook(); if (no) return no; const tb = tableArg(table); if (!tb) return { error: `There is no table called “${table}”.` };
      const r = env.result(tb); if (!r) return { error: 'The table is still loading.' };
      const out = { insights: insights(r.table).slice(0, 10).map((x) => `${x.title}: ${x.text}`) };
      if (explain) { try { out.drivers = keyDrivers(r.table, explain).map((d) => d.text); } catch (e) { out.driversError = e.message; } }
      return out;
    }, [], false),
    T('data_dashboard', 'Make a dashboard', 'Put charts of the open workbook on a new dashboard, laid out automatically. Give chart names (or ids from data_schema); leave empty to use every chart.', { name: { type: 'string', description: 'Dashboard name.' }, charts: { type: 'array', items: { type: 'string' }, description: 'Chart names or ids.' }, filters: { type: 'array', items: { type: 'string' }, description: 'Column names for the filter row (optional).' } }, async ({ name, charts, filters }) => {
      const no = needBook(); if (no) return no;
      const all = book.views.filter((v) => v.kind === 'chart'); if (!all.length) return { error: 'There are no charts yet. Make some with data_chart first.' };
      const want = Array.isArray(charts) && charts.length ? charts.map((c) => { const low = String(c).toLowerCase(); return all.find((v) => v.id === c) || all.find((v) => tabName(v).toLowerCase() === low) || all.find((v) => tabName(v).toLowerCase().includes(low)); }).filter(Boolean) : all.slice(0, 8);
      if (!want.length) return { error: 'None of those charts were found.' };
      const d = newView('dash', { name: String(name || '').trim() || freeName(book.views.map((x) => x.name || ''), 'Dashboard'), filters: (Array.isArray(filters) ? filters : []).slice(0, 6).map((col) => ({ col: String(col), cond: null })), tiles: [] });
      for (const v of want) { const sz = v.spec.type === 'kpi' ? { w: 3, h: 2 } : ['donut', 'pie', 'treemap'].includes(v.spec.type) ? { w: 4, h: 4 } : { w: 6, h: 4 }; d.tiles.push({ id: uid('dtl'), view: v.id, x: 0, y: 0, ...sz }); }
      pack(d.tiles);
      edit('AI: make a dashboard', () => { book.views.push(d); }); openView(d.id);
      return { ok: true, dashboard: d.name, charts: want.map(tabName) };
    }),
  ];

  /* ---------------------------------------------------------- start */
  async function boot() {
    st = project.data('data', blank); st.books ||= []; st.prefs ||= {};
    store = createStore(project); book = null; cur = null; failed = new Map(); history.clear();
    if (st.active && st.books.some((b) => b.id === st.active)) await openBook(st.active); else showStart();
  }
  await boot();

  return {
    el,
    onShow: () => { if (book) renderView(); else drawStart(); },
    onProject: () => boot(),
    undo: () => (book ? history.undo() : false), redo: () => (book ? history.redo() : false),
    invertSelection,
    acceptFiles: async (files) => { const data = files.filter((f) => /\.(csv|tsv|tab|txt|json|jsonl|ndjson|xlsx|xlsm)$/i.test(f.name)); if (!data.length) return false; await importFiles(data); return true; },
    receive: async (p) => {
      if (p.kind === 'new') { showStart(); return; }
      if (p.kind === 'table' && Array.isArray(p.rows)) { const r = tableFromRows(p.name || 'Data', p.rows); if (r.table.cols.length) await addTable(r.table, { label: 'Add data' }); return; }
      if (p.kind === 'file' && p.file) { await importFiles([p.file]); return; }
      if ((p.kind === 'text' || p.kind === 'csv' || p.kind === 'markdown') && p.text) { const rows = rowsFromPaste({ text: p.text, html: p.html }); if (rows.length > 1) { const r = tableFromRows(p.name || 'Pasted data', rows); if (r.table.cols.length) await addTable(r.table, { label: 'Add data' }); } return; }
      if ((p.kind === 'describe' || p.kind === 'goal' || p.kind === 'question') && p.text) { if (book) runAsk(p.text); else toast('Open a data file first, then ask your question.'); }
    },
    sendTargets,
    menus: () => [
      { label: 'File', items: [
        { label: 'All workbooks', icon: 'arrow-left', disabled: !book, onClick: () => showStart() },
        { label: 'Open a data file…', icon: 'folder-open', shortcut: 'Ctrl+O', onClick: () => importFiles() },
        { label: 'Paste data…', icon: 'clipboard-paste', onClick: () => pasteDialog() },
        { label: 'New empty workbook', icon: 'plus', onClick: () => { const b = newWorkbook(); openBook(b.id); } }, '-',
        { label: 'Export', icon: 'download', disabled: !book, submenu: book ? exportMenu() : [] }] },
      { label: 'Insert', items: [
        { label: 'New chart', icon: 'chart-column', disabled: !book?.tables.length, onClick: () => newChart() },
        { label: 'New dashboard', icon: 'layout-dashboard', disabled: !book?.tables.length, onClick: () => newDash() },
        { label: 'New SQL query', icon: 'database', disabled: !book?.tables.length, onClick: () => newSql() }, '-',
        { label: 'New column from a formula…', icon: 'sigma', disabled: cur?.kind !== 'table', onClick: () => tableView?.newColumn() },
        { label: 'Add a sample table', icon: 'flask-conical', submenu: SAMPLES.map((s) => ({ label: s.name, onClick: () => addSampleTable(s) })) }] },
      { label: 'Data', items: cur?.kind === 'table' && tableView ? [...tableView.commands(), '-', { label: 'Replace the data…', icon: 'refresh-cw', onClick: () => replaceSource(env.table(cur.table)) }, { label: 'Remove every step…', icon: 'rotate-ccw', onClick: () => tableView.confirmRemoveAllSteps() }] : [{ label: 'Open a table to clean up its data.', disabled: true }] },
      { label: 'View', items: [
        { label: 'Insights', icon: 'lightbulb', checked: !insPanel.hidden, disabled: !book, onClick: () => toggleInsights() },
        { label: 'Column summaries in tables', checked: (st.prefs || {}).profile !== false, onClick: () => { env.prefs().profile = env.prefs().profile === false; project.touch('data'); if (cur?.kind === 'table') renderView(); } },
        { label: 'Ask a question', icon: 'sparkles', shortcut: '/', disabled: !book, onClick: () => askIn.focus() }] },
    ],
    commands: [
      { id: 'data.open', title: 'Open a data file', icon: 'chart-column', keywords: ['csv', 'excel', 'xlsx', 'json', 'data analysis', 'analyze data', 'business intelligence', 'bi', 'pivot', 'import data', 'dataset'], run: () => { shell.open?.('data'); importFiles(); } },
      { id: 'data.ask', title: 'Ask a question about your data', icon: 'sparkles', takesText: true, keywords: ['chart', 'graph', 'plot', 'visualize', 'analytics', 'how many', 'total by'], run: (a) => { shell.open?.('data'); if (a?.text && book) runAsk(a.text); else setTimeout(() => askIn.focus(), 50); }, when: () => !!book },
      { id: 'data.dashboard', title: 'New dashboard', icon: 'layout-dashboard', keywords: ['dashboard', 'report', 'kpi', 'metrics', 'scorecard'], run: () => { shell.open?.('data'); if (book) newDash(); }, when: () => !!book?.tables.length },
      { id: 'data.sql', title: 'New SQL query', icon: 'database', keywords: ['sql', 'query', 'select', 'database'], run: () => { shell.open?.('data'); if (book) newSql(); }, when: () => !!book?.tables.length },
      { id: 'data.insights', title: 'Show insights about this data', icon: 'lightbulb', keywords: ['insights', 'trends', 'outliers', 'key drivers', 'what stands out', 'summary'], run: () => { shell.open?.('data'); if (insPanel.hidden) toggleInsights(); }, when: () => !!book },
      { id: 'data.sample', title: 'Try a sample dataset', icon: 'flask-conical', keywords: ['example data', 'demo', 'sample'], run: () => { shell.open?.('data'); openSample(SAMPLES[0]); } },
    ],
    aiPlaceholder: 'Ask AI about your data…',
    aiSuggestions: ['What stands out in this data?', 'Make a chart of sales by month', 'Which store sells the most, and why?', 'Build a dashboard from my charts'],
    aiGuide: 'You can read and change the open data workbook with tools. Use data_schema first to see the tables and columns. Answer questions with data_query (SQL, read-only) and quote names with spaces in double quotes. Make charts with data_chart from a plain-words question, find what stands out with data_insights, clean data with data_step (one step at a time; it can be undone), and put charts on a dashboard with data_dashboard. Report numbers exactly as the tools return them; never guess values. Help the person understand their data rather than doing everything for them.',
    getContext: () => {
      if (!book) return 'Enterprise Data is on its start screen. No workbook is open.';
      const tables = book.tables.map((tb) => { const r = env.result(tb); return r ? `“${tb.name}” (${plural(r.table.n, 'row')}; columns: ${r.table.cols.slice(0, 40).map((c) => c.name).join(', ')}${r.table.cols.length > 40 ? ', …' : ''})` : `“${tb.name}” (loading)`; });
      const on = cur ? `On screen: ${cur.kind === 'table' ? 'the table' : cur.kind === 'chart' ? `the ${CHART_TYPES[cur.spec.type]?.name.toLowerCase() || 'chart'}` : cur.kind === 'dash' ? 'the dashboard' : 'the SQL query'} “${tabName(cur)}”.` : '';
      return `Workbook “${book.title}” with ${plural(book.tables.length, 'table')}: ${tables.join('; ')}. ${on}`;
    },
    aiTools,
  };
}
