// The chart builder of Enterprise Data. Drag a column (or click it) onto the chart; Enterprise picks a sensible
// chart, and everything can be changed: the chart type, how numbers are added up, dates by month or week,
// colors split by a column, filters, sorting, trend lines, forecasts and reference lines. Every chart can be
// read as a table too.
import { h, clear, debounce } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { dropdown, contextMenu, toast, segmented, ask } from '../../core/ui.js';
import { TYPES, colIndex } from './table.js';
import { CHART_TYPES, TREND_KINDS, chartModel, modelTable, describeModel, suggestChart, specTitle, normalizeSpec } from './chart-model.js';
import { AGGS, SHOW_AS, DATE_PARTS } from './aggregate.js';
import { isAdditive } from './stats.js';
import { renderChart, currentTheme } from './charts.js';
import { filterEditor, filterText } from './bits.js';
import { explainSpec, exampleQuestions } from './ask.js';

const isMeasureCol = (c) => c.type === 'number' && c.role !== 'dim';
const FIELD_MIME = 'text/x-enterprise-field';
// which drop zones each chart type has: [spec key, label, what fits]
const SHELVES = {
  column: [['x', 'X axis', 'dim'], ['y', 'Values', 'measures'], ['color', 'Split by color', 'dim']],
  bar: [['x', 'Bars', 'dim'], ['y', 'Values', 'measures'], ['color', 'Split by color', 'dim']],
  line: [['x', 'X axis', 'dim'], ['y', 'Values', 'measures'], ['color', 'One line for each', 'dim']],
  area: [['x', 'X axis', 'dim'], ['y', 'Values', 'measures'], ['color', 'Split by color', 'dim']],
  scatter: [['x', 'Across', 'num'], ['y', 'Up', 'measure'], ['color', 'Color by', 'dim'], ['detail', 'One dot for each', 'dim']],
  bubble: [['x', 'Across', 'num'], ['y', 'Up', 'measure'], ['size', 'Size', 'num'], ['color', 'Color by', 'dim'], ['detail', 'One dot for each', 'dim']],
  donut: [['x', 'Slices', 'dim'], ['y', 'Value', 'measure']],
  pie: [['x', 'Slices', 'dim'], ['y', 'Value', 'measure']],
  segmented: [['x', 'Parts', 'dim'], ['y', 'Value', 'measure']],
  treemap: [['x', 'Boxes', 'dim'], ['y', 'Size', 'measure'], ['color', 'Group boxes by', 'dim']],
  histogram: [['x', 'Values', 'num']],
  box: [['y', 'Values', 'measure'], ['x', 'Group by', 'dim']],
  heatmap: [['x', 'Across', 'dim'], ['color', 'Down', 'dim'], ['y', 'Value', 'measure']],
  correlation: [],
  kpi: [['y', 'Value', 'measure'], ['x', 'Compare over time', 'date']],
};
const NUM_AGGS = ['sum', 'avg', 'median', 'min', 'max', 'stdev', 'count', 'countd'];
// the short word on a value's pill: “Total · sum”, “Price · average”
const AGG_BADGE = { sum: 'sum', avg: 'average', median: 'median', min: 'smallest', max: 'largest', stdev: 'spread', count: 'count', countd: 'distinct', first: 'first', last: 'last' };
const OTHER_AGGS = ['count', 'countd'];

export function createChartView(env) {
  const el = h('div.dcv');
  const fieldsBox = h('div.dcv-fields', { dataset: { drawer: 'left', drawerLabel: 'Fields', drawerIcon: 'list' } });
  const shelvesBox = h('div.dcv-shelves');
  const card = h('div.dcv-card');
  const titleIn = h('input.dcv-title', { placeholder: 'Chart title', spellcheck: true, 'aria-label': 'Chart title' });
  const subEl = h('div.dcv-sub');
  const modeSeg = segmented({ options: [{ value: 'chart', icon: 'chart-column', label: 'Chart' }, { value: 'table', icon: 'table', label: 'Table' }], value: 'chart', onChange: (v) => { mode = v; drawChart(); } });
  const stage = h('div.dcv-stage');
  const notesEl = h('div.dcv-notes');
  const side = h('div.dcv-side', { dataset: { drawer: 'right', drawerLabel: 'Chart settings', drawerIcon: 'sliders-horizontal' } });
  card.append(h('div.dcv-head', h('div.dcv-titles', titleIn, subEl), modeSeg), stage, notesEl);
  el.append(fieldsBox, h('div.dcv-center', shelvesBox, card), side);

  let view = null, tb = null, T = null, chart = null, model = null, mode = 'chart', fieldQuery = '';
  const spec = () => view.spec;

  titleIn.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') titleIn.blur(); if (e.key === 'Escape') { titleIn.value = view.name || ''; titleIn.blur(); } });
  titleIn.addEventListener('change', () => { const v = titleIn.value.trim(); env.edit('Rename chart', () => { view.name = v || ''; view.spec.name = v || undefined; }); });

  const ro = new ResizeObserver(debounce(() => { if (chart && mode === 'chart' && stage.clientWidth > 50) chart.redraw(size()); }, 60));
  ro.observe(stage);
  const size = () => ({ width: Math.max(240, stage.clientWidth - 4), height: Math.max(220, stage.clientHeight - 4) });

  /* ---------------------------------------------------------- changes */
  const change = (label, fn) => env.edit(label, () => { fn(view.spec); view.spec = normalizeSpec(view.spec); if (!view.name) view.spec.name = undefined; });
  function show(v) { view = v; refresh(); }
  function refresh() {
    if (!view) return;
    tb = env.table(view.table); const r = tb ? env.result(tb) : null; T = r?.table || null;
    drawFields(); drawShelves(); drawChart(); drawSide();
  }

  /* ---------------------------------------------------------- fields */
  function drawFields() {
    clear(fieldsBox);
    const tables = env.book().tables;
    const tableSel = h('select.select.dcv-tsel', { title: 'The table this chart uses' }, ...tables.map((x) => h('option', { value: x.id }, x.name)));
    tableSel.value = view.table; tableSel.addEventListener('change', () => env.edit('Change table', () => { view.table = tableSel.value; }));
    const search = h('input.input.dcv-search', { placeholder: 'Find a column', spellcheck: false }); search.value = fieldQuery;
    search.addEventListener('input', () => { fieldQuery = search.value; drawFieldList(list); }); search.addEventListener('keydown', (e) => e.stopPropagation());
    const list = h('div.dcv-flist');
    fieldsBox.append(h('div.dcv-fh', icon('table', 14), tables.length > 1 ? tableSel : h('b', tb?.name || '')), T && T.cols.length > 10 ? search : '', list,
      h('div.dcv-fhint', 'Drag a column onto the chart, or click it.'));
    drawFieldList(list);
  }
  function drawFieldList(list) {
    clear(list); if (!T) { list.append(h('div.dim.small', env.loadError(tb) || 'Loading…')); return; }
    const q = fieldQuery.trim().toLowerCase();
    const groups = [['Dates', T.cols.filter((c) => c.type === 'date')], ['Categories', T.cols.filter((c) => c.type !== 'date' && !isMeasureCol(c))], ['Numbers', T.cols.filter(isMeasureCol)]];
    const used = usedCols();
    for (const [name, cols] of groups) {
      const shown = cols.filter((c) => !q || c.name.toLowerCase().includes(q)); if (!shown.length && name !== 'Numbers') continue;
      list.append(h('div.dcv-fg', name));
      for (const c of shown) list.append(fieldEl(c.name, c.type === 'date' ? 'calendar' : isMeasureCol(c) ? 'hash' : TYPES[c.type]?.icon || 'type', used.has(c.name.toLowerCase())));
      if (name === 'Numbers' && (!q || 'number of rows'.includes(q))) list.append(fieldEl(null, 'list-ordered', spec().y.some((y) => !y.col), 'Number of rows'));
    }
  }
  function fieldEl(name, ic, used, label) {
    const text = h('span'); text.textContent = label || name;
    const el = h('button.dcv-field', { type: 'button', class: `dcv-field${used ? ' used' : ''}`, draggable: true, title: name ? `Add ${name} to the chart` : 'Count the rows' }, icon(ic, 13), text);
    el.addEventListener('click', () => autoAdd(name));
    el.addEventListener('dragstart', (e) => { e.dataTransfer.setData(FIELD_MIME, name ?? '#rows'); e.dataTransfer.effectAllowed = 'copy'; document.body.classList.add('dcv-dragging'); });
    el.addEventListener('dragend', () => document.body.classList.remove('dcv-dragging'));
    el.addEventListener('contextmenu', (e) => contextMenu(e, (SHELVES[spec().type] || []).map(([key, lab]) => ({ label: `Put on “${lab}”`, onClick: () => drop(key, name) }))));
    return el;
  }
  function usedCols() {
    const s = spec(); const out = new Set();
    for (const k of ['x', 'color', 'size', 'detail']) if (s[k]?.col) out.add(s[k].col.toLowerCase());
    for (const y of s.y) if (y.col) out.add(y.col.toLowerCase());
    return out;
  }

  /* ---------------------------------------------------------- placing fields */
  const col = (name) => (name && T ? T.cols[colIndex(T, name)] : null);
  const measureFor = (c) => (!c ? { agg: 'count', as: 'Rows' } : isMeasureCol(c) ? { col: c.name, agg: isAdditive(c) ? 'sum' : 'avg' } : c.type === 'bool' ? { col: c.name, agg: 'avg' } : { col: c.name, agg: 'countd' });
  /** Click on a field: put it where it most likely belongs, and pick a chart type that fits. */
  function autoAdd(name) {
    if (!T) return; const c = col(name); const s = spec();
    if (s.type === 'correlation' || s.type === 'histogram' && c && (c.type === 'number' || c.type === 'date')) { drop('x', name); return; }
    const names = [...usedCols()].map((n) => col(n)?.name).filter(Boolean);
    if (c && names.some((n) => n.toLowerCase() === c.name.toLowerCase())) { toast(`${c.name} is already on the chart.`); return; }
    if (!names.length && !s.y.length) {
      const sug = c ? suggestChart(T, [c.name]) : { type: 'kpi', y: [{ agg: 'count', as: 'Rows' }] };
      change(`Add ${name || 'number of rows'}`, (sp) => { const keep = { name: sp.name, filters: sp.filters }; Object.keys(sp).forEach((k) => delete sp[k]); Object.assign(sp, sug, keep); }); return;
    }
    const all = [...names, ...(c ? [c.name] : [])];
    if (c && isMeasureCol(c) && !['scatter', 'bubble', 'kpi', 'donut', 'pie', 'segmented', 'treemap', 'box', 'histogram', 'heatmap'].includes(s.type) && s.x) { drop('y', name); return; }
    if (!c) { drop('y', null); return; }
    const sug = suggestChart(T, all);
    if (sug && sug.type) {
      change(`Add ${c.name}`, (sp) => {
        const keep = { name: sp.name, filters: sp.filters, sort: sp.sort, top: sp.top, labels: sp.labels };
        const ys = sp.y.filter((y) => y.col);
        Object.keys(sp).forEach((k) => delete sp[k]); Object.assign(sp, sug, keep);
        // keep how the person chose to add numbers up
        if (sug.y && ys.length) sp.y = sug.y.map((y) => ys.find((o) => o.col && y.col && o.col.toLowerCase() === y.col.toLowerCase()) || y);
      });
    }
  }
  /** Drop a field on a zone. name null = number of rows. */
  function drop(key, name) {
    if (!T) return; const c = col(name); const s = spec();
    const fits = (SHELVES[s.type] || []).find((x) => x[0] === key)?.[2];
    if (key === 'y') {
      if (fits === 'measures') change(`Add ${name || 'number of rows'}`, (sp) => { if (!sp.y.some((y) => (y.col || null) === (c?.name || null))) sp.y.push(measureFor(c)); });
      else change(`Use ${name || 'number of rows'}`, (sp) => { sp.y = [fits === 'measure' && ['scatter', 'bubble', 'box'].includes(sp.type) && c && isMeasureCol(c) && !sp.detail ? { col: c.name, agg: 'none' } : measureFor(c)]; });
      return;
    }
    if (!c) { toast('Number of rows can only go on Values.'); return; }
    if (fits === 'num' && c.type !== 'number' && !(s.type === 'histogram' && c.type === 'date')) { toast(`${CHART_TYPES[s.type].name} need a number column here. ${c.name} is ${TYPES[c.type].name.toLowerCase()}.`, { kind: 'warn' }); return; }
    if (fits === 'date' && c.type !== 'date') { toast('Put a date column here to compare with the period before.', { kind: 'warn' }); return; }
    change(`Use ${c.name}`, (sp) => {
      if (key === 'x' && (sp.type === 'scatter' || sp.type === 'bubble')) sp.x = { col: c.name, bin: false, ...(sp.detail ? { agg: isAdditive(c) ? 'sum' : 'avg' } : {}) };
      else if (key === 'x' && c.type === 'date') sp.x = { col: c.name, part: sp.x?.col === c.name ? sp.x.part : 'auto' };
      else if (key === 'x' && c.type === 'number' && sp.type !== 'histogram') sp.x = { col: c.name, bin: c.role === 'dim' ? false : undefined };
      else if (key === 'detail') { sp.detail = { col: c.name }; sp.y = sp.y.map((y) => (y.agg === 'none' ? { ...y, agg: isAdditive(col(y.col)) ? 'sum' : 'avg' } : y)); if (sp.x) sp.x = { ...sp.x, agg: sp.x.agg || (isAdditive(col(sp.x.col)) ? 'sum' : 'avg') }; }
      else sp[key] = { col: c.name, ...(c.type === 'date' ? { part: key === 'color' ? 'year' : 'auto' } : {}) };
    });
  }
  function removeFrom(key, i) {
    change('Remove field', (sp) => {
      if (key === 'y') sp.y.splice(i, 1);
      else if (key === 'detail') { sp.detail = null; sp.y = sp.y.map((y) => (y.col && ['sum', 'avg', 'median'].includes(y.agg) ? { ...y, agg: 'none' } : y)); if (sp.x) { const { agg, ...rest } = sp.x; sp.x = rest; } }
      else if (key === 'filters') sp.filters.splice(i, 1);
      else sp[key] = null;
    });
  }

  /* ---------------------------------------------------------- shelves */
  function drawShelves() {
    clear(shelvesBox); const s = spec();
    const shelves = SHELVES[s.type] || [];
    for (const [key, label, fits] of shelves) {
      const zone = h('div.dcv-zone', { 'data-key': key });
      const pills = key === 'y' ? s.y.map((y, i) => measurePill(y, i, fits)) : s[key] ? [dimPill(key, s[key])] : [];
      const add = h('button.dcv-add', { type: 'button', title: `Choose a column for “${label}”`, onclick: (e) => pickFor(e.currentTarget, key, fits) }, icon('plus', 13), pills.length && fits !== 'measures' ? null : h('span', pills.length ? '' : hintFor(fits)));
      zone.append(...pills, fits === 'measures' || !pills.length ? add : '');
      zone.addEventListener('dragover', (e) => { if ([...e.dataTransfer.types].includes(FIELD_MIME)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; zone.classList.add('over'); } });
      zone.addEventListener('dragleave', () => zone.classList.remove('over'));
      zone.addEventListener('drop', (e) => { e.preventDefault(); zone.classList.remove('over'); const n = e.dataTransfer.getData(FIELD_MIME); if (n) drop(key, n === '#rows' ? null : n); });
      shelvesBox.append(h('div.dcv-shelf', h('span.dcv-sl', label), zone));
    }
    // filters
    const fz = h('div.dcv-zone', { 'data-key': 'filters' }, ...s.filters.map((f, i) => filterPill(f, i)),
      h('button.dcv-add', { type: 'button', title: 'Show only some rows in this chart', onclick: (e) => pickFor(e.currentTarget, 'filters', 'any') }, icon('plus', 13), s.filters.length ? null : h('span', 'Show only some rows')));
    fz.addEventListener('dragover', (e) => { if ([...e.dataTransfer.types].includes(FIELD_MIME)) { e.preventDefault(); fz.classList.add('over'); } });
    fz.addEventListener('dragleave', () => fz.classList.remove('over'));
    fz.addEventListener('drop', (e) => { e.preventDefault(); fz.classList.remove('over'); const n = e.dataTransfer.getData(FIELD_MIME); if (n && n !== '#rows') addFilter(n, fz); });
    shelvesBox.append(h('div.dcv-shelf', h('span.dcv-sl', 'Filters'), fz));
  }
  const hintFor = (fits) => ({ dim: 'Drop a column', measures: 'Drop a number', measure: 'Drop a number', num: 'Drop a number column', date: 'Drop a date (optional)', any: 'Drop a column' })[fits] || 'Drop a column';
  function pickFor(anchor, key, fits) {
    if (!T) return;
    const ok = (c) => fits === 'num' ? c.type === 'number' || (spec().type === 'histogram' && c.type === 'date') : fits === 'date' ? c.type === 'date' : fits === 'measure' || fits === 'measures' ? true : true;
    const cols = T.cols.filter(ok);
    const items = cols.map((c) => ({ label: c.name, icon: c.type === 'date' ? 'calendar' : isMeasureCol(c) ? 'hash' : TYPES[c.type]?.icon, onClick: () => (key === 'filters' ? addFilter(c.name, anchor) : drop(key, c.name)) }));
    if (key === 'y') items.push('-', { label: 'Number of rows', icon: 'list-ordered', onClick: () => drop('y', null) });
    dropdown(anchor, items.length ? items : [{ label: 'No column fits here.', disabled: true }], { minWidth: 220 });
  }
  function measurePill(y, i, fits) {
    const c = y.col ? col(y.col) : null;
    const label = !y.col ? (y.as || 'Number of rows') : y.agg === 'none' ? y.col : `${y.as || y.col}`;
    const aggLabel = !y.col || y.agg === 'none' ? '' : c?.type === 'bool' && y.agg === 'avg' ? 'share yes' : AGG_BADGE[y.agg] || (AGGS[y.agg] || y.agg).toLowerCase();
    const missing = y.col && !c;
    const text = h('span.dcv-pt'); text.textContent = label;
    const pill = h('button.dcv-pill.m', { type: 'button', class: `dcv-pill m${missing ? ' gone' : ''}`, title: missing ? `There is no column called “${y.col}” any more.` : 'Click to change how it is added up' }, icon(missing ? 'circle-alert' : 'hash', 12), text, aggLabel ? h('span.dcv-pa', aggLabel) : null, y.show && y.show !== 'value' ? h('span.dcv-pa', SHOW_AS[y.show].toLowerCase()) : null);
    pill.addEventListener('click', (e) => {
      const items = [];
      if (c && y.agg !== 'none') {
        const aggs = c.type === 'number' ? NUM_AGGS : c.type === 'bool' ? ['avg', 'sum', 'count', 'countd'] : c.type === 'date' ? ['min', 'max', 'count', 'countd'] : OTHER_AGGS;
        items.push({ header: 'Add up with' }, ...aggs.map((a) => ({ label: c.type === 'bool' && a === 'avg' ? 'Share that are yes' : c.type === 'bool' && a === 'sum' ? 'Number that are yes' : AGGS[a], checked: y.agg === a, onClick: () => change('Change how values add up', (sp) => { sp.y[i] = { ...sp.y[i], agg: a }; }) })));
      }
      if (y.agg !== 'none' && !['scatter', 'bubble', 'kpi', 'histogram', 'box'].includes(spec().type)) items.push('-', { label: 'Show as', icon: 'percent', submenu: Object.entries(SHOW_AS).map(([k, v]) => ({ label: v, checked: (y.show || 'value') === k, onClick: () => change('Show values as', (sp) => { sp.y[i] = { ...sp.y[i], show: k === 'value' ? undefined : k }; }) })) });
      items.push('-', { label: 'Remove', icon: 'x', onClick: () => removeFrom('y', i) });
      dropdown(e.currentTarget, items, { minWidth: 210 });
    });
    pill.append(h('span.dcv-px', { role: 'button', title: 'Remove', onclick: (e) => { e.stopPropagation(); removeFrom('y', i); } }, icon('x', 11)));
    return pill;
  }
  function dimPill(key, d) {
    const c = col(d.col); const missing = !c;
    const part = c?.type === 'date' ? (DATE_PARTS[d.part || 'auto'] || '').toLowerCase() : c?.type === 'number' && key === 'x' && !['scatter', 'bubble', 'histogram'].includes(spec().type) ? (d.bin === false || c.role === 'dim' && !d.bin ? 'each value' : 'ranges') : d.agg ? (AGGS[d.agg] || d.agg).toLowerCase() : '';
    const text = h('span.dcv-pt'); text.textContent = d.col;
    const pill = h('button', { type: 'button', class: `dcv-pill${missing ? ' gone' : ''}`, title: missing ? `There is no column called “${d.col}” any more.` : '' }, icon(missing ? 'circle-alert' : c.type === 'date' ? 'calendar' : TYPES[c.type]?.icon || 'type', 12), text, part ? h('span.dcv-pa', part) : null);
    pill.addEventListener('click', (e) => {
      const items = [];
      if (c?.type === 'date') items.push({ header: 'Group dates by' }, ...Object.entries(DATE_PARTS).map(([k, v]) => ({ label: v, checked: (d.part || 'auto') === k, onClick: () => change('Group dates', (sp) => { sp[key] = { ...sp[key], part: k }; }) })));
      else if (c?.type === 'number' && key === 'x' && !['scatter', 'bubble', 'histogram'].includes(spec().type)) items.push({ label: 'Each value', checked: d.bin === false || (c.role === 'dim' && !d.bin), onClick: () => change('Each value', (sp) => { sp.x = { ...sp.x, bin: false }; }) }, { label: 'Ranges of values', checked: !(d.bin === false || (c.role === 'dim' && !d.bin)), onClick: () => change('Ranges', (sp) => { sp.x = { ...sp.x, bin: { count: 12 } }; }) });
      else if (d.agg && c) items.push({ header: 'Add up with' }, ...NUM_AGGS.map((a) => ({ label: AGGS[a], checked: d.agg === a, onClick: () => change('Change how values add up', (sp) => { sp[key] = { ...sp[key], agg: a }; }) })));
      if (items.length) items.push('-');
      items.push({ label: 'Filter…', icon: 'list-filter', disabled: !c, onClick: () => addFilter(d.col, pill) }, { label: 'Remove', icon: 'x', onClick: () => removeFrom(key) });
      dropdown(e.currentTarget, items, { minWidth: 200 });
    });
    pill.append(h('span.dcv-px', { role: 'button', title: 'Remove', onclick: (e) => { e.stopPropagation(); removeFrom(key); } }, icon('x', 11)));
    return pill;
  }
  function filterPill(f, i) {
    const text = h('span.dcv-pt'); text.textContent = filterText(f);
    const pill = h('button.dcv-pill.f', { type: 'button', title: 'Click to change this filter' }, icon('list-filter', 12), text);
    pill.addEventListener('click', () => { if (!T) return; filterEditor(pill, T, f.col, f, (c) => change(c ? 'Change filter' : 'Remove filter', (sp) => { if (c) sp.filters[i] = c; else sp.filters.splice(i, 1); })); });
    pill.append(h('span.dcv-px', { role: 'button', title: 'Remove', onclick: (e) => { e.stopPropagation(); removeFrom('filters', i); } }, icon('x', 11)));
    return pill;
  }
  function addFilter(name, anchor) { if (!T) return; filterEditor(anchor, T, name, null, (c) => { if (c) change('Add filter', (sp) => { sp.filters.push(c); }); }, { removable: false }); }

  /* ---------------------------------------------------------- the chart */
  function drawChart() {
    if (chart) { chart.destroy(); chart = null; }
    clear(stage); clear(notesEl);
    titleIn.value = view.name || '';
    if (!T) { stage.append(h('div.dcv-empty', h('div.dim', env.loadError(tb) || 'Loading the data…'))); subEl.textContent = ''; return; }
    const s = spec();
    titleIn.placeholder = specTitle(T, { ...s, name: '' }) || 'Chart title';
    if (!hasFields(s)) { subEl.textContent = ''; stage.append(emptyState()); return; }
    try { model = chartModel(T, s, { ctx: {} }); } catch (e) { model = null; stage.append(h('div.dcv-empty', icon('circle-alert', 22), h('div', e.message || String(e)))); return; }
    subEl.textContent = explainSpec(T, s);
    if (mode === 'table') stage.append(tableOf(model));
    else {
      const sz = size();
      chart = renderChart(model, { ...sz, theme: currentTheme(), label: view.name || titleIn.placeholder, labels: s.labels });
      stage.append(chart.el);
    }
    const notes = [...(model.notes || [])];
    for (const n of notes) notesEl.append(h('div.dcv-note', icon('info', 13), h('span', n)));
    if (model.rows === 0 && model.totalRows) notesEl.append(h('div.dcv-note', icon('circle-alert', 13), h('span', 'No rows match the filters, so there is nothing to draw.')));
  }
  const hasFields = (s) => s.type === 'correlation' || s.y.length || s.x || s.color;
  function emptyState() {
    const qs = T ? exampleQuestions(T, 4) : [];
    return h('div.dcv-empty',
      icon('chart-column', 34),
      h('div.dcv-emptyt', 'Drag a column here to start'),
      h('div.dim', 'Or click a column on the left. Enterprise picks a chart that fits, and you can change anything.'),
      qs.length ? h('div.dcv-chips', ...qs.map((q) => h('button.dcv-chip', { type: 'button', onclick: () => env.askInto(view, q) }, icon('sparkles', 12), h('span', q)))) : null);
  }
  function tableOf(m) {
    const t = modelTable(m); const box = h('div.dcv-tablewrap');
    const table = h('table.dcv-table', { role: 'table' });
    const head = h('tr'); for (const x of t.head) { const th = h('th'); th.textContent = x; head.append(th); }
    table.append(h('thead', head));
    const body = h('tbody');
    for (const r of t.rows.slice(0, 2000)) { const tr = h('tr'); r.forEach((x, j) => { const td = h('td', { class: j > 0 && /^[−\-$€£¥]?[\d.,]+[%KMB]?$/.test(String(x).trim()) ? 'dcv-n' : '' }); td.textContent = x; tr.append(td); }); body.append(tr); }
    table.append(body); box.append(table);
    if (t.rows.length > 2000) box.append(h('div.dim.small', `Showing 2,000 of ${t.rows.length.toLocaleString()} rows.`));
    for (const n of t.notes || []) box.append(h('div.dim.small', n));
    return box;
  }

  /* ---------------------------------------------------------- the right side: type and options */
  function drawSide() {
    clear(side); const s = spec();
    let rec = null; try { if (T) { const names = [...usedCols()].map((n) => col(n)?.name).filter(Boolean); if (names.length) rec = suggestChart(T, names)?.type; } } catch { rec = null; }
    const grid = h('div.dcv-types', ...Object.entries(CHART_TYPES).map(([k, v]) => {
      const b = h('button', { type: 'button', class: `dcv-type${s.type === k ? ' on' : ''}${rec === k && s.type !== k ? ' rec' : ''}`, title: `${v.name}: ${v.hint}${rec === k ? ' (suggested for these columns)' : ''}`, 'aria-pressed': String(s.type === k), onclick: () => setType(k) }, icon(v.icon, 18));
      const lab = h('span'); lab.textContent = v.name; b.append(lab); return b;
    }));
    side.append(h('div.dcv-sh', 'Chart type'), grid);
    const opts = options(s); if (opts.length) side.append(h('div.dcv-sh', 'Options'), ...opts);
    if (model && T) { const d = h('div.dcv-desc'); try { d.textContent = describeModel(model); } catch { d.textContent = ''; } if (d.textContent) side.append(h('div.dcv-sh', 'What it shows'), d); }
  }
  function setType(k) {
    change(`Make it ${CHART_TYPES[k].name.toLowerCase()}`, (sp) => {
      const from = sp.type; sp.type = k;
      const point = k === 'scatter' || k === 'bubble';
      if (point && !(from === 'scatter' || from === 'bubble')) {
        // two numbers: the first value goes across, the second up; with a category, one dot for each of it
        const nums = sp.y.filter((y) => y.col && col(y.col)?.type === 'number');
        const xNum = sp.x && col(sp.x.col)?.type === 'number' ? sp.x : null;
        if (nums.length >= 2) { sp.x = { col: nums[1].col, bin: false }; sp.y = [{ col: nums[0].col, agg: 'none' }]; }
        else if (xNum && nums[0]) { sp.x = { col: xNum.col, bin: false }; sp.y = [{ col: nums[0].col, agg: 'none' }]; }
        else if (sp.x && nums[0] && col(sp.x.col)?.type !== 'date') { const other = T.cols.find((c) => isMeasureCol(c) && c.name !== nums[0].col); sp.detail = { col: sp.x.col }; sp.x = other ? { col: other.name, agg: isAdditive(other) ? 'sum' : 'avg' } : null; sp.y = [{ ...nums[0] }]; }
        sp.color = sp.color && col(sp.color.col)?.type !== 'number' ? sp.color : null;
      } else if (!point && (from === 'scatter' || from === 'bubble')) {
        const yc = sp.y[0]?.col ? col(sp.y[0].col) : null;
        if (sp.detail) { sp.x = { col: sp.detail.col }; sp.detail = null; }
        else if (sp.x && col(sp.x.col)?.type === 'number') sp.x = { col: sp.x.col };
        sp.y = yc ? [{ col: yc.name, agg: isAdditive(yc) ? 'sum' : 'avg' }] : sp.y.map((y) => ({ ...y, agg: y.agg === 'none' ? 'sum' : y.agg }));
      }
      if (k === 'histogram') { const c = sp.y[0]?.col && col(sp.y[0].col)?.type === 'number' ? sp.y[0].col : sp.x && ['number', 'date'].includes(col(sp.x.col)?.type) ? sp.x.col : T?.cols.find(isMeasureCol)?.name; sp.x = c ? { col: c } : null; sp.y = []; sp.color = null; }
      if (k === 'box') { const c = sp.y[0]?.col && col(sp.y[0].col)?.type === 'number' ? sp.y[0].col : T?.cols.find(isMeasureCol)?.name; if (c) sp.y = [{ col: c, agg: 'none' }]; if (sp.x && col(sp.x.col)?.type === 'number' && sp.x.col === c) sp.x = null; }
      if (from === 'histogram' || from === 'box') { if (k !== 'histogram' && k !== 'box') { const c = from === 'histogram' ? sp.x?.col : sp.y[0]?.col; const cc = c ? col(c) : null; if (cc && cc.type === 'number') { sp.y = [{ col: cc.name, agg: isAdditive(cc) ? 'sum' : 'avg' }]; if (from === 'histogram') sp.x = null; } else if (from === 'box') sp.y = sp.y.map((y) => ({ ...y, agg: y.agg === 'none' ? 'avg' : y.agg })); } }
      if (k === 'kpi') { sp.color = null; if (sp.x && col(sp.x.col)?.type !== 'date') { const d = T?.cols.find((c) => c.type === 'date'); sp.x = d ? { col: d.name, part: 'month' } : null; } sp.y = sp.y.slice(0, 1).map((y) => ({ ...y, agg: y.agg === 'none' ? 'sum' : y.agg })); }
      if (['donut', 'pie', 'segmented', 'treemap'].includes(k)) { if (!sp.x && sp.color) { sp.x = sp.color; sp.color = null; } if (k !== 'treemap') sp.color = null; sp.y = sp.y.slice(0, 1).map((y) => ({ ...y, agg: y.agg === 'none' ? 'sum' : y.agg })); if (sp.x && col(sp.x.col)?.type === 'date') sp.x = { ...sp.x, part: sp.x.part && sp.x.part !== 'auto' ? sp.x.part : 'year' }; }
      if (k === 'heatmap') { if (!sp.color) { const c2 = T?.cols.find((c) => !isMeasureCol(c) && c.type !== 'date' && c.name !== sp.x?.col); if (c2) sp.color = { col: c2.name }; } sp.y = sp.y.slice(0, 1).map((y) => ({ ...y, agg: y.agg === 'none' ? 'sum' : y.agg })); }
      if (k === 'correlation') { sp.color = null; }
      if (['column', 'bar', 'line', 'area'].includes(k)) { sp.y = sp.y.map((y) => ({ ...y, agg: y.agg === 'none' ? (isAdditive(col(y.col)) ? 'sum' : 'avg') : y.agg })); if (k !== 'bar' && k !== 'column') delete sp.sort; }
    });
  }
  function options(s) {
    const out = []; const xc = s.x ? col(s.x.col) : null; const time = xc?.type === 'date' && !/Of$/.test(s.x.part || '');
    const row = (label, ctl) => h('div.dcv-opt', h('span.dcv-ol', label), ctl);
    const sel = (value, items, onChange) => { const e = h('select.select', ...items.map(([v, l]) => h('option', { value: v }, l))); e.value = value ?? items[0][0]; e.addEventListener('change', () => onChange(e.value)); return e; };
    const xy = ['column', 'bar', 'line', 'area'].includes(s.type);
    const nominal = xc && (xc.type === 'text' || xc.type === 'bool') && !xc.order;
    if ((s.type === 'bar' || s.type === 'column') && xc && xc.type !== 'date') out.push(row('Order', sel(s.sort || (nominal ? 'value-desc' : 'keys'), [['value-desc', 'Biggest first'], ['value-asc', 'Smallest first'], ['label', 'A to Z'], ['keys', 'Natural order']], (v) => change('Sort', (sp) => { sp.sort = v; }))));
    if ((xy || ['donut', 'pie', 'segmented', 'treemap'].includes(s.type)) && xc && xc.type !== 'date') {
      const n = h('input.input.dcv-num', { type: 'number', min: 1, max: 100, placeholder: 'All' }); n.value = s.top || '';
      n.addEventListener('change', () => change('Show the top values', (sp) => { const v = Math.round(+n.value); sp.top = v > 0 ? Math.min(100, v) : undefined; })); n.addEventListener('keydown', (e) => e.stopPropagation());
      out.push(row('Show the top', n));
    }
    if ((xy && s.type !== 'line') && (s.color || s.y.length > 1)) out.push(row('Bars and areas', sel(s.stack || 'stacked', [['stacked', 'Stacked'], ['grouped', 'Side by side'], ['percent', '100% stacked']], (v) => change('Stacking', (sp) => { sp.stack = v; }))));
    if (xy || ['donut', 'pie', 'segmented', 'treemap', 'heatmap', 'histogram'].includes(s.type)) out.push(row('Value labels', sel(s.labels || 'auto', [['auto', 'Where they fit'], ['all', 'On every mark'], ['none', 'None']], (v) => change('Labels', (sp) => { sp.labels = v === 'auto' ? undefined : v; }))));
    if ((xy && time) || s.type === 'scatter' || s.type === 'bubble') out.push(row('Trend line', sel(s.trend || '', [['', 'None'], ...Object.entries(TREND_KINDS).filter(([k]) => k !== 'moving' || time)], (v) => change('Trend line', (sp) => { sp.trend = v || undefined; }))));
    if (xy && time && s.type !== 'bar') out.push(row('Forecast', sel(String(s.forecast || ''), [['', 'Off'], ['3', 'Next 3 periods'], ['6', 'Next 6 periods'], ['12', 'Next 12 periods']], (v) => change('Forecast', (sp) => { sp.forecast = v ? +v : undefined; }))));
    if (xy || s.type === 'histogram') {
      const refNow = Array.isArray(s.ref) ? s.ref[0] : s.ref;
      out.push(row('Reference line', sel(refNow || '', [['', 'None'], ['average', 'Average'], ['median', 'Median'], ['target', 'A target…']], (v) => {
        if (v === 'target') { ask({ title: 'Target value', label: 'A dashed line is drawn at this value.', value: s.target != null ? String(s.target) : '', okLabel: 'Draw line' }).then((val) => { if (val == null || val.trim() === '' || !Number.isFinite(+val)) { drawSide(); return; } change('Target line', (sp) => { sp.ref = 'target'; sp.target = +val; }); }); }
        else change('Reference line', (sp) => { sp.ref = v || undefined; });
      })));
      if (refNow === 'target') { const tv = h('input.input.dcv-num', { type: 'number' }); tv.value = s.target ?? ''; tv.addEventListener('change', () => change('Target', (sp) => { sp.target = +tv.value; })); tv.addEventListener('keydown', (e) => e.stopPropagation()); out.push(row('Target', tv)); }
    }
    if (s.type === 'histogram') { const n = h('input.input.dcv-num', { type: 'number', min: 3, max: 80, placeholder: 'Auto' }); n.value = s.bins || ''; n.addEventListener('change', () => change('Bins', (sp) => { const v = Math.round(+n.value); sp.bins = v >= 3 ? Math.min(80, v) : undefined; })); n.addEventListener('keydown', (e) => e.stopPropagation()); out.push(row('Number of bars', n)); }
    if (s.type === 'kpi') out.push(row('Going up is', sel(s.upIsGood === false ? 'bad' : s.upIsGood === true ? 'good' : '', [['', 'Decide for me'], ['good', 'Good (green)'], ['bad', 'Bad (red)']], (v) => change('Up is good', (sp) => { sp.upIsGood = v === '' ? undefined : v === 'good'; }))));
    return out;
  }

  return {
    el, show, refresh,
    model: () => model, table: () => T,
    redraw: () => drawChart(),
    focusChart: () => chart?.el.focus(),
    destroy: () => { ro.disconnect(); chart?.destroy(); },
  };
}
