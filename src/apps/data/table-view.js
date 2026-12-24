// The table view of Enterprise Data: the rows, what is in each column, and the clean-up steps. Every change
// (a filter, a renamed column, a formula) is a step on the right that can be turned off, changed or removed,
// so the original data is never lost.
import { h, clear, debounce } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { button, iconBtn, dropdown, contextMenu, toast, confirmDialog, ask } from '../../core/ui.js';
import { TYPES, fmt, colIndex, MONTH_NAMES } from './table.js';
import { describeStep, STEP_ICON, DATE_PART_NAMES, AGG_NAMES } from './steps.js';
import { profile } from './stats.js';
import { createGrid } from './grid.js';
import { formDialog, filterEditor, formulaDialog, filterText } from './bits.js';

// Every row is counted (a sample of every nth row can miss values in data that repeats in a pattern).
// Big tables show their rows first; the pictures under the column names follow a column at a time.
const profiles = new WeakMap();
const PROFILE_NOW = 200000;
function profileOf(col) {
  let p = profiles.get(col); if (p) return p;
  p = profile(col); profiles.set(col, p); return p;
}

export function createTableView(env) {
  let profJob = 0;
  function headerProfiles(t, onMore) {
    const list = t.cols.map((c) => profiles.get(c) || (t.n <= PROFILE_NOW ? profileOf(c) : null));
    const job = ++profJob; if (list.every(Boolean)) return list;
    const next = () => {
      if (job !== profJob) return; // the table changed since
      const i = list.findIndex((p) => !p); if (i < 0) return;
      list[i] = profileOf(t.cols[i]); onMore(list.slice());
      if (list.some((p) => !p)) setTimeout(next, 0);
    };
    setTimeout(next, 30);
    return list;
  }
  const el = h('div.dtv');
  const bar = h('div.dtv-bar');
  const banner = h('div.dtv-banner'); banner.hidden = true;
  const gridHost = h('div.dtv-grid');
  const side = h('div.dtv-side', { dataset: { drawer: 'right', drawerLabel: 'Column details', drawerIcon: 'table' } });
  const colBox = h('div.dtv-colbox');
  const stepsBox = h('div.dtv-steps');
  side.append(colBox, stepsBox);
  el.append(h('div.dtv-center', bar, banner, gridHost), side);

  let view = null, tb = null, res = null, T = null, active = -1, preview = null;
  const grid = createGrid({
    label: 'Table rows',
    onColumn: (i) => { active = active === i ? -1 : i; drawSide(); drawGrid(false); },
    onColumnMenu: (i, e, anchor) => columnMenu(i, e, anchor),
    onColumnRename: (i) => rename(i),
    onCellMenu: (r, c, e) => cellMenu(r, c, e),
    onResize: (name, w) => { view.widths = { ...(view.widths || {}), [name]: w }; env.touch(); },
    onNote: (msg) => toast(msg),
  });
  gridHost.append(grid.el);

  const addStep = (step, label) => { if (preview != null) preview = null; env.edit(label || describeStep(step, tableName), () => { tb.steps.push(step); }); };
  const tableName = (id) => env.book().tables.find((t) => t.id === id)?.name || 'another table';
  const anchorFor = (i) => grid.el.querySelectorAll('.dgr-hrow .dgr-hc')[i + 1] || grid.el;

  /* ---------------------------------------------------------- drawing */
  function show(v) {
    if (view?.id !== v.id) { preview = null; active = -1; }
    view = v; tb = env.table(v.table); refresh();
  }
  function refresh(resetScroll = false) {
    if (!view) return;
    tb = env.table(view.table);
    if (!tb) { clear(bar); grid.set(null, { emptyText: 'This table was removed.' }); clear(colBox); clear(stepsBox); return; }
    res = env.result(tb, preview != null ? { upto: preview + 1 } : {});
    if (!res) { grid.set(null, { emptyText: env.loadError(tb) || 'Loading…' }); clear(bar); clear(colBox); clear(stepsBox); drawSteps(); return; }
    const prevName = T?.cols[active]?.name; T = res.table;
    active = prevName ? colIndex(T, prevName) : active < T.cols.length ? active : -1;
    drawBar(); drawBanner(); drawGrid(true); drawSide();
    if (resetScroll) grid.scrollTop();
  }
  function drawGrid() {
    const sortStep = [...tb.steps].reverse().find((s) => s.type === 'sort' && !s.off);
    const key = sortStep ? (sortStep.keys?.[0] || { col: sortStep.col, desc: sortStep.desc }) : null;
    const t = T;
    grid.set(T, { widths: view.widths, sort: key, active, profiles: headerProfiles(T, (ps) => { if (T === t) grid.setProfiles(ps); }), bad: true, showProfile: env.prefs().profile !== false });
  }
  function drawBar() {
    clear(bar);
    const n = T.n; const src = res.source.n;
    const count = h('span.dtv-count'); count.textContent = `${n.toLocaleString()} row${n === 1 ? '' : 's'}${n !== src ? ` of ${src.toLocaleString()}` : ''} · ${T.cols.length} column${T.cols.length === 1 ? '' : 's'}`;
    bar.append(
      button({ icon: 'list-filter', label: 'Filter', size: 'sm', title: 'Keep only the rows you want', onClick: (e) => pickColumn(e.currentTarget, 'Filter by', (name, a) => openFilter(name, a)) }),
      button({ icon: 'arrow-up-down', label: 'Sort', size: 'sm', title: 'Sort the rows', onClick: (e) => pickColumn(e.currentTarget, 'Sort by', (name) => sortBy(name, colOfName(name).type !== 'text')) }),
      button({ icon: 'sigma', label: 'New column', size: 'sm', title: 'Add a column worked out with a formula', onClick: () => newColumn() }),
      button({ icon: 'sparkles', label: 'Clean up', size: 'sm', iconRight: 'chevron-down', onClick: (e) => dropdown(e.currentTarget, cleanMenu()) }),
      button({ icon: 'combine', label: 'Combine', size: 'sm', iconRight: 'chevron-down', title: 'Bring in columns or rows from another table', onClick: (e) => dropdown(e.currentTarget, combineMenu()) }),
      button({ icon: 'chart-column', label: 'Chart it', size: 'sm', title: 'Make a chart of this table', onClick: () => env.quickChart(tb, active >= 0 ? T.cols[active].name : null) }),
      h('span.spacer'), count,
    );
  }
  function drawBanner() {
    banner.hidden = preview == null; clear(banner);
    if (preview == null) return;
    banner.append(icon('eye', 14), h('span', `Showing the table after step ${preview + 1} of ${tb.steps.length}. Later steps are not applied here.`), button({ label: 'Show all steps', size: 'sm', variant: 'subtle', onClick: () => { preview = null; refresh(); } }));
  }
  function drawSide() { drawColumn(); drawSteps(); }

  /* ---------------------------------------------------------- the column panel */
  function drawColumn() {
    clear(colBox);
    if (active < 0 || !T?.cols[active]) {
      colBox.append(h('div.dtv-hint', icon('mouse-pointer-click', 15), h('span', 'Click a column name to see what is in it. Its menu (▾) can filter, sort, rename and clean it up.')));
      return;
    }
    const c = T.cols[active]; const p = profileOf(c);
    const title = h('div.dtv-colname'); title.textContent = c.name;
    const typeSel = h('select.select.dtv-type', { title: 'What kind of values the column holds' }, ...Object.entries(TYPES).map(([k, v]) => h('option', { value: k }, v.name)));
    typeSel.value = c.type; typeSel.addEventListener('change', () => addStep({ type: 'retype', col: c.name, to: typeSel.value }));
    const stats = h('div.dtv-stats');
    const stat = (label, value, title) => { const v = h('b'); v.textContent = value; stats.append(h('div.dtv-stat', { title: title || '' }, h('span', label), v)); };
    stat('Values', p.filled.toLocaleString()); stat('Missing', p.missing ? `${p.missing.toLocaleString()} (${Math.round((p.missing / Math.max(1, p.n)) * 100) || '<1'}%)` : 'None');
    stat('Different', p.distinct.toLocaleString(), p.unique ? 'Every value is different, like an ID' : '');
    if (c.type === 'number') {
      stat('Smallest', fmt(p.min, c)); stat('Largest', fmt(p.max, c)); stat('Average', fmt(p.mean, c, { dec: Math.max(c.fmt?.dec ?? 0, p.mean != null && Math.abs(p.mean) < 100 ? 2 : 0) })); stat('Median', fmt(p.median, c)); stat('Total', fmt(p.sum, c));
    } else if (c.type === 'date') { stat('Earliest', fmt(p.min, c)); stat('Latest', fmt(p.max, c)); }
    if (p.bad) stat('Unreadable', p.bad.toLocaleString(), 'Values that could not be read as this type. They count as missing; the original text is kept.');
    const top = p.top ? h('div.dtv-top', ...p.top.slice(0, 6).map((x) => { const name = h('span.dtv-topv'); name.textContent = c.type === 'bool' ? (x.value ? 'Yes' : 'No') : String(x.value); const f = x.count / Math.max(1, p.filled); return h('button.dtv-topr', { type: 'button', title: `Keep only rows where ${c.name} is ${name.textContent}`, onclick: () => addStep({ type: 'filter', col: c.name, op: 'is', values: [x.value] }) }, h('span.dtv-topb', { style: { width: `${Math.max(2, f * 100)}%` } }), name, h('span.dtv-topn', `${Math.round(f * 100) || '<1'}%`)); })) : null;
    const actions = h('div.dtv-colacts',
      button({ icon: 'list-filter', label: 'Filter', size: 'sm', onClick: (e) => openFilter(c.name, e.currentTarget) }),
      button({ icon: 'chart-column', label: 'Chart', size: 'sm', onClick: () => env.quickChart(tb, c.name) }),
      button({ icon: 'ellipsis', title: 'More', size: 'sm', onClick: (e) => columnMenu(active, e, e.currentTarget) }));
    colBox.append(h('div.dtv-colh', icon(c.formula ? 'sigma' : TYPES[c.type]?.icon || 'type', 15), title, iconBtn('x', 'Close', () => { active = -1; drawSide(); drawGrid(); }, { size: 'sm' })),
      h('div.dtv-row2', typeSel, c.type === 'number' ? roleToggle(c) : null), c.formula ? h('div.dtv-formula', h('code', `= ${c.formula}`)) : null, stats, top, actions);
  }
  function roleToggle(c) {
    const sel = h('select.select', { title: 'In charts, add this number up, or use each value as a group' }, h('option', { value: 'measure' }, 'Add it up'), h('option', { value: 'dim' }, 'Use as groups'));
    sel.value = c.role === 'dim' ? 'dim' : 'measure'; sel.addEventListener('change', () => addStep({ type: 'role', col: c.name, role: sel.value }));
    return sel;
  }

  /* ---------------------------------------------------------- steps */
  function drawSteps() {
    clear(stepsBox);
    const src = tb?.src || {};
    const srcRow = h('div.dtv-step.src', icon(src.sample ? 'flask-conical' : 'sheet', 15), h('div.dtv-stept', h('b', src.sample ? 'Sample data' : src.file || 'Imported data'), h('span.dim', res ? `${res.source.n.toLocaleString()} rows, ${res.source.cols.length} columns` : '')));
    if (!src.sample) srcRow.append(iconBtn('refresh-cw', 'Replace with a newer file (your steps run again on it)', () => env.replaceSource(tb), { size: 'sm' }));
    stepsBox.append(h('div.dtv-sech', h('span', 'Steps'), h('span.spacer'), tb?.steps.length ? iconBtn('plus', 'Add a step', (e) => dropdown(e.currentTarget, [...cleanMenu(), '-', ...combineMenu()]), { size: 'sm' }) : null), srcRow);
    if (!tb) return;
    tb.steps.forEach((s, i) => {
      const err = res?.errors?.get(i);
      const text = h('span.dtv-stepd'); text.textContent = describeStep(s, tableName);
      const row = h('div', { class: `dtv-step${s.off ? ' off' : ''}${preview === i ? ' on' : ''}${err ? ' err' : ''}`, tabIndex: 0, role: 'button', title: err || 'Click to see the table at this step. Double-click to change it.' },
        icon(STEP_ICON[s.type] || 'wand', 15), h('div.dtv-stept', text, err ? h('span.dtv-steperr', icon('circle-alert', 12), err) : null),
        h('div.dtv-stepb',
          iconBtn(s.off ? 'eye-off' : 'eye', s.off ? 'Turn this step on' : 'Turn this step off', (e) => { e.stopPropagation(); env.edit(s.off ? 'Turn on step' : 'Turn off step', () => { s.off = !s.off; }); }, { size: 'sm' }),
          iconBtn('trash-2', 'Remove this step', (e) => { e.stopPropagation(); if (preview != null && preview >= i) preview = null; env.edit('Remove step', () => { tb.steps.splice(i, 1); }); }, { size: 'sm' })));
      row.addEventListener('click', () => { preview = preview === i || i === tb.steps.length - 1 ? null : i; refresh(); });
      row.addEventListener('dblclick', () => editStep(i));
      row.addEventListener('keydown', (e) => { if (e.key === 'Enter') editStep(i); else if (e.key === 'Delete' || e.key === 'Backspace') { e.stopPropagation(); env.edit('Remove step', () => { tb.steps.splice(i, 1); }); } });
      row.addEventListener('contextmenu', (e) => contextMenu(e, [
        { label: 'Change…', icon: 'pencil', disabled: !editable(s), onClick: () => editStep(i) },
        { label: s.off ? 'Turn on' : 'Turn off', icon: s.off ? 'eye' : 'eye-off', onClick: () => env.edit('Turn step', () => { s.off = !s.off; }) },
        { label: 'Move up', icon: 'arrow-up', disabled: i === 0, onClick: () => env.edit('Move step', () => { tb.steps.splice(i - 1, 0, tb.steps.splice(i, 1)[0]); }) },
        { label: 'Move down', icon: 'arrow-down', disabled: i === tb.steps.length - 1, onClick: () => env.edit('Move step', () => { tb.steps.splice(i + 1, 0, tb.steps.splice(i, 1)[0]); }) },
        '-', { label: 'Remove', icon: 'trash-2', danger: true, onClick: () => env.edit('Remove step', () => { tb.steps.splice(i, 1); }) },
        { label: 'Remove this and all later steps', icon: 'list-x', danger: true, onClick: () => env.edit('Remove steps', () => { tb.steps.splice(i); }) },
      ]));
      stepsBox.append(row);
    });
    if (!tb.steps.length) stepsBox.append(h('div.dtv-hint', icon('info', 15), h('span', 'Filters, sorting, new columns and fixes show up here as steps. Turn one off or remove it to undo just that change.')));
  }
  const editable = (s) => ['filter', 'calc', 'rename', 'replace', 'group', 'join', 'limit', 'round', 'fill'].includes(s.type);
  async function editStep(i) {
    const s = tb.steps[i]; if (!editable(s)) { toast('This step has nothing to change. Turn it off or remove it instead.'); return; }
    const before = env.result(tb, { upto: i }); const t = before?.table; if (!t) return;
    if (s.type === 'filter' && (!s.conds || s.conds.length === 1)) {
      const cond = s.conds ? s.conds[0] : s; const cellEl = stepsBox.querySelectorAll('.dtv-step:not(.src)')[i];
      filterEditor(cellEl || stepsBox, t, cond.col, cond, (c) => env.edit('Change filter', () => { if (!c) tb.steps.splice(i, 1); else tb.steps[i] = { type: 'filter', ...c }; }));
    } else if (s.type === 'calc') { const r = await formulaDialog(t, { name: s.name, formula: s.formula, title: 'Change the formula' }); if (r) env.edit('Change formula', () => { Object.assign(s, r); }); }
    else if (s.type === 'rename') { const to = await ask({ title: `Rename “${s.col}”`, value: s.to, okLabel: 'Rename' }); if (to?.trim()) env.edit('Rename column', () => { s.to = to.trim(); }); }
    else if (s.type === 'replace') replaceDialog(s.col, s, i, t);
    else if (s.type === 'group') groupDialog(s, i, t);
    else if (s.type === 'join') joinDialog(s, i, t);
    else if (s.type === 'limit') { const n = await ask({ title: 'How many rows to keep?', value: String(s.n), okLabel: 'Keep' }); if (n && +n > 0) env.edit('Change step', () => { s.n = Math.round(+n); }); }
    else if (s.type === 'round') { const d = await ask({ title: 'How many decimals?', value: String(s.digits || 0), okLabel: 'Round' }); if (d != null && d !== '' && +d >= 0) env.edit('Change step', () => { s.digits = Math.min(10, Math.round(+d)); }); }
    else if (s.type === 'fill') { const v = await ask({ title: `Fill missing ${s.col} with`, value: String(s.value ?? ''), okLabel: 'Fill' }); if (v != null) env.edit('Change step', () => { s.how = 'value'; s.value = v; }); }
  }

  /* ---------------------------------------------------------- column actions */
  const colOfName = (name) => T.cols[colIndex(T, name)];
  function pickColumn(anchor, header, fn) {
    dropdown(anchor, [{ header }, ...T.cols.map((c) => ({ label: c.name, icon: TYPES[c.type]?.icon, onClick: () => fn(c.name, anchor) }))], { minWidth: 220 });
  }
  function openFilter(name, anchor) {
    filterEditor(anchor || anchorFor(colIndex(T, name)), T, name, null, (c) => { if (c) addStep({ type: 'filter', ...c }); }, { removable: false });
  }
  function sortBy(name, desc) {
    const last = tb.steps[tb.steps.length - 1];
    if (last?.type === 'sort' && !last.off && (last.keys?.[0]?.col || last.col) === name) env.edit('Sort', () => { tb.steps[tb.steps.length - 1] = { type: 'sort', keys: [{ col: name, desc }] }; });
    else addStep({ type: 'sort', keys: [{ col: name, desc }] });
  }
  async function rename(i) {
    const c = T.cols[i]; const to = await ask({ title: `Rename “${c.name}”`, value: c.name, okLabel: 'Rename' });
    if (to && to.trim() && to.trim() !== c.name) addStep({ type: 'rename', col: c.name, to: to.trim() });
  }
  async function newColumn(formula = '') {
    const r = await formulaDialog(T, { formula, ctx: {} }); if (!r) return;
    addStep({ type: 'calc', name: r.name, formula: r.formula }, `Add column “${r.name}”`);
    setTimeout(() => { const i = colIndex(T, r.name); if (i >= 0) { active = i; drawSide(); grid.scrollToColumn(i); drawGrid(); } }, 30);
  }
  async function replaceDialog(name, existing, index, t = T) {
    const v = await formDialog({ title: `Replace values in “${name}”`, icon: 'replace', okLabel: existing ? 'Save' : 'Replace', fields: [
      { key: 'find', label: 'Find', value: existing?.find ?? '' }, { key: 'with', label: 'Replace with', value: existing?.with ?? '', hint: 'Leave empty to remove the text.' },
      { key: 'whole', type: 'toggle', text: 'Only when it is the whole value', value: existing?.whole }, { key: 'matchCase', type: 'toggle', text: 'Match upper and lower case', value: existing?.matchCase },
    ], validate: (o) => (!o.find ? 'Type what to find.' : null) });
    if (!v) return;
    if (existing) env.edit('Change step', () => { Object.assign(tb.steps[index], v); }); else addStep({ type: 'replace', col: name, ...v });
  }
  async function binDialog(name) {
    const c = colOfName(name);
    const v = await formDialog({ title: `Group “${name}” into ranges`, icon: 'chart-histogram', intro: `Adds a column that puts each ${name} into a range, like ${fmt(0, c)}–${fmt(10, c)}.`, okLabel: 'Add column', fields: [
      { key: 'size', label: 'Size of each range (leave empty to choose for me)', type: 'number', value: '' },
      { key: 'count', label: 'Or about how many ranges', type: 'number', value: 10 },
    ] });
    if (v) addStep({ type: 'bin', col: name, size: v.size || undefined, count: v.count || 10 });
  }
  function fillMenu(c) {
    const items = [{ label: 'With the value above', icon: 'arrow-down', onClick: () => addStep({ type: 'fill', col: c.name, how: 'down' }) }, { label: 'With the value below', icon: 'arrow-up', onClick: () => addStep({ type: 'fill', col: c.name, how: 'up' }) }];
    if (c.type === 'number') items.push({ label: 'With zero', onClick: () => addStep({ type: 'fill', col: c.name, how: 'zero' }) }, { label: 'With the average', onClick: () => addStep({ type: 'fill', col: c.name, how: 'mean' }) }, { label: 'With the median', onClick: () => addStep({ type: 'fill', col: c.name, how: 'median' }) });
    items.push({ label: 'With the most common value', onClick: () => addStep({ type: 'fill', col: c.name, how: 'mode' }) },
      { label: 'With a value…', icon: 'pencil', onClick: async () => { const v = await ask({ title: `Fill missing ${c.name} with`, okLabel: 'Fill' }); if (v != null && v !== '') addStep({ type: 'fill', col: c.name, how: 'value', value: c.type === 'number' ? +v : v }); } });
    return items;
  }
  function formatMenu(c) {
    const f = c.fmt || {}; const set = (fmtv) => addStep({ type: 'format', col: c.name, fmt: fmtv });
    if (c.type === 'date') return [{ label: 'Date', checked: f.kind !== 'datetime', onClick: () => set({ kind: 'date' }) }, { label: 'Date and time', checked: f.kind === 'datetime', onClick: () => set({ kind: 'datetime' }) }];
    return [
      { label: 'Number', checked: !f.kind || f.kind === 'number', onClick: () => set({ kind: 'number' }) },
      { label: 'Money ($)', checked: f.kind === 'currency' && (f.cur || '$') === '$', onClick: () => set({ kind: 'currency', cur: '$', dec: 2 }) },
      { label: 'Money (€)', checked: f.kind === 'currency' && f.cur === '€', onClick: () => set({ kind: 'currency', cur: '€', dec: 2 }) },
      { label: 'Money (£)', checked: f.kind === 'currency' && f.cur === '£', onClick: () => set({ kind: 'currency', cur: '£', dec: 2 }) },
      { label: 'Percent (0.25 → 25%)', checked: f.kind === 'percent', onClick: () => set({ kind: 'percent', dec: 1 }) },
      '-', ...[0, 1, 2, 3].map((d) => ({ label: `${d} decimal${d === 1 ? '' : 's'}`, checked: f.dec === d, onClick: () => set({ dec: d }) })),
    ];
  }
  function columnMenu(i, e, anchor) {
    const c = T.cols[i]; if (!c) return; const p = profileOf(c);
    const word = c.type === 'text' ? ['A to Z', 'Z to A'] : c.type === 'date' ? ['oldest first', 'newest first'] : c.type === 'bool' ? ['No first', 'Yes first'] : ['smallest first', 'largest first'];
    const items = [
      { header: c.name },
      { label: `Sort ${word[0]}`, icon: 'sort-asc', onClick: () => sortBy(c.name, false) },
      { label: `Sort ${word[1]}`, icon: 'arrow-down-wide-narrow', onClick: () => sortBy(c.name, true) },
      { label: 'Filter…', icon: 'list-filter', onClick: () => openFilter(c.name, anchor || anchorFor(i)) },
      '-',
      { label: 'Rename…', icon: 'text-cursor-input', onClick: () => rename(i) },
      { label: 'Change type', icon: TYPES[c.type]?.icon, submenu: Object.entries(TYPES).map(([k, v]) => ({ label: v.name, icon: v.icon, checked: c.type === k, onClick: () => k !== c.type && addStep({ type: 'retype', col: c.name, to: k }) })) },
      c.type === 'number' || c.type === 'date' ? { label: 'Show as', icon: 'eye', submenu: formatMenu(c) } : null,
      c.type === 'number' ? { label: c.role === 'dim' ? 'Add it up in charts' : 'Use each value as a group', icon: c.role === 'dim' ? 'sigma' : 'tag', onClick: () => addStep({ type: 'role', col: c.name, role: c.role === 'dim' ? 'measure' : 'dim' }) } : null,
      '-',
      { label: 'Fill missing values', icon: 'paint-bucket', disabled: !p.missing, submenu: p.missing ? fillMenu(c) : undefined },
      { label: 'Replace values…', icon: 'replace', onClick: () => replaceDialog(c.name) },
      c.type === 'text' ? { label: 'Clean up text', icon: 'type', submenu: [['trim', 'Remove extra spaces'], ['clean', 'Remove odd characters'], ['proper', 'Capitalize Each Word'], ['upper', 'UPPER CASE'], ['lower', 'lower case']].map(([how, label]) => ({ label, onClick: () => addStep({ type: 'text', col: c.name, how }) })) } : null,
      c.type === 'number' ? { label: 'Round', icon: 'hash', submenu: [0, 1, 2].map((d) => ({ label: `To ${d} decimal${d === 1 ? '' : 's'}`, onClick: () => addStep({ type: 'round', col: c.name, digits: d }) })) } : null,
      c.type === 'text' ? { label: 'Split into columns', icon: 'split', submenu: [['space', 'At spaces'], ['comma', 'At commas'], ['semicolon', 'At semicolons'], ['dash', 'At dashes'], ['slash', 'At slashes'], ['pipe', 'At | bars']].map(([by, label]) => ({ label, onClick: () => addStep({ type: 'split', col: c.name, by }) })) } : null,
      c.type === 'date' ? { label: 'Add a column from the date', icon: 'calendar-plus', submenu: Object.entries(DATE_PART_NAMES).map(([part, label]) => ({ label, onClick: () => addStep({ type: 'extract', col: c.name, part }) })) } : null,
      c.type === 'number' ? { label: 'Group into ranges…', icon: 'chart-histogram', onClick: () => binDialog(c.name) } : null,
      { label: 'Copy to a new column…', icon: 'copy-plus', onClick: () => newColumn(`[${c.name}]`) },
      '-',
      { label: 'Remove rows where it is missing', icon: 'list-x', disabled: !p.missing, onClick: () => addStep({ type: 'removeEmpty', cols: [c.name] }) },
      { label: 'Keep one row per value', icon: 'copy-minus', disabled: p.unique, onClick: () => addStep({ type: 'dedupe', cols: [c.name] }) },
      '-',
      { label: 'Chart this column', icon: 'chart-column', onClick: () => env.quickChart(tb, c.name) },
      { label: 'Move left', icon: 'arrow-left', disabled: i === 0, onClick: () => addStep({ type: 'moveCol', col: c.name, to: i - 1 }) },
      { label: 'Move right', icon: 'arrow-right', disabled: i === T.cols.length - 1, onClick: () => addStep({ type: 'moveCol', col: c.name, to: i + 1 }) },
      { label: 'Remove column', icon: 'trash-2', danger: true, onClick: () => addStep({ type: 'removeCols', cols: [c.name] }) },
    ].filter(Boolean);
    if (anchor) dropdown(anchor, items, { minWidth: 230 }); else contextMenu(e, items, { minWidth: 230 });
  }
  function cellMenu(r, ci, e) {
    const c = T.cols[ci]; const v = c.v[r]; const shown = v == null ? '(missing)' : fmt(v, c);
    const short = shown.length > 28 ? shown.slice(0, 27) + '…' : shown;
    const sel = grid.selection(); const many = sel && (sel.r1 > sel.r0 || sel.c1 > sel.c0);
    const items = [
      { label: many ? 'Copy cells' : 'Copy', icon: 'copy', shortcut: 'Ctrl+C', onClick: () => grid.copy() },
      '-',
      v == null ? { label: `Keep rows where ${c.name} is missing`, icon: 'list-filter', onClick: () => addStep({ type: 'filter', col: c.name, op: 'empty' }) }
        : { label: `Keep only “${short}”`, icon: 'list-filter', onClick: () => addStep({ type: 'filter', col: c.name, op: 'is', values: [v] }) },
      v == null ? { label: 'Remove rows where it is missing', icon: 'list-x', onClick: () => addStep({ type: 'filter', col: c.name, op: 'notempty' }) }
        : { label: `Remove “${short}”`, icon: 'list-x', onClick: () => addStep({ type: 'filter', col: c.name, op: 'isnot', values: [v] }) },
    ];
    if (v != null && (c.type === 'number' || c.type === 'date')) items.push(
      { label: `Keep ${c.type === 'date' ? 'on or after' : 'at least'} ${short}`, icon: 'chevron-right', onClick: () => addStep({ type: 'filter', col: c.name, op: '>=', value: c.type === 'date' ? new Date(v).toISOString().slice(0, 19).replace('T', ' ') : v }) },
      { label: `Keep ${c.type === 'date' ? 'on or before' : 'at most'} ${short}`, icon: 'chevron-left', onClick: () => addStep({ type: 'filter', col: c.name, op: '<=', value: c.type === 'date' ? new Date(v).toISOString().slice(0, 19).replace('T', ' ') : v }) });
    if (v == null) items.push({ label: 'Fill missing values', icon: 'paint-bucket', submenu: fillMenu(c) });
    if (c.type === 'text' && v != null) items.push({ label: `Replace “${short}”…`, icon: 'replace', onClick: () => replaceDialogFor(c.name, v) });
    items.push('-', { label: 'Column options', icon: 'sliders-horizontal', submenu: undefined, onClick: () => { active = ci; drawSide(); drawGrid(); } });
    contextMenu(e, items, { minWidth: 240 });
  }
  async function replaceDialogFor(name, value) {
    const v = await formDialog({ title: `Replace “${value}”`, icon: 'replace', okLabel: 'Replace', fields: [{ key: 'with', label: 'With', value: String(value) }] });
    if (v) addStep({ type: 'replace', col: name, find: String(value), with: v.with, whole: true, matchCase: true });
  }

  /* ---------------------------------------------------------- whole-table actions */
  function cleanMenu() {
    return [
      { header: 'Clean up' },
      { label: 'Remove duplicate rows', icon: 'copy-minus', onClick: () => addStep({ type: 'dedupe' }) },
      { label: 'Remove empty rows', icon: 'list-x', onClick: () => addStep({ type: 'removeEmpty' }) },
      { label: 'Remove extra spaces in all text', icon: 'type', onClick: () => env.edit('Remove extra spaces', () => { for (const c of T.cols) if (c.type === 'text') tb.steps.push({ type: 'text', col: c.name, how: 'trim' }); }) },
      { label: 'Use the first row as column names', icon: 'heading-1', onClick: () => addStep({ type: 'header' }) },
      { label: 'Keep the first rows…', icon: 'list-ordered', onClick: async () => { const n = await ask({ title: 'How many rows to keep?', value: '100', okLabel: 'Keep' }); if (n && +n > 0) addStep({ type: 'limit', n: Math.round(+n) }); } },
      { label: 'Keep a random sample…', icon: 'shuffle', onClick: async () => { const n = await ask({ title: 'How many random rows to keep?', value: '1000', okLabel: 'Keep' }); if (n && +n > 0) addStep({ type: 'limit', n: Math.round(+n), from: 'random', seed: (Date.now() % 100000) + 1 }); } },
      '-',
      { header: 'Reshape' },
      { label: 'Group and summarize…', icon: 'group', onClick: () => groupDialog() },
      { label: 'Turn columns into rows…', icon: 'rotate-ccw', onClick: () => unpivotDialog() },
      { label: 'Spread values into columns…', icon: 'columns-3', onClick: () => pivotDialog() },
      { label: 'Choose columns to keep…', icon: 'columns-3', onClick: () => keepDialog() },
    ];
  }
  function combineMenu() {
    const others = env.book().tables.filter((x) => x.id !== tb.id);
    if (!others.length) return [{ label: 'Add another table first (Data ▸ Add data). Then you can join or append it here.', disabled: true }];
    return [
      { header: 'Combine with another table' },
      { label: 'Add columns from another table (join)…', icon: 'merge', onClick: () => joinDialog() },
      { label: 'Add rows from another table (append)…', icon: 'rows-3', onClick: () => appendDialog() },
    ];
  }
  async function groupDialog(existing, index, t = T) {
    const cols = t.cols.map((c) => c.name);
    const measures = t.cols.filter((c) => c.type === 'number' && c.role !== 'dim').map((c) => c.name);
    const v = await formDialog({
      title: 'Group and summarize', icon: 'group', width: 520, okLabel: existing ? 'Save' : 'Group',
      intro: 'Makes one row for each group, with totals or averages. Charts can do this on their own; use this when you want the grouped table itself.',
      fields: [
        { key: 'by', label: 'One row for each', type: 'checks', options: cols.filter((n) => !measures.includes(n) || colIndex(t, n) < 0), value: existing?.by || [] },
        { key: 'sum', label: 'Add up', type: 'checks', options: measures, value: (existing?.aggs || []).filter((a) => (a.fn || 'sum') === 'sum').map((a) => a.col) },
        { key: 'avg', label: 'Average', type: 'checks', options: measures, value: (existing?.aggs || []).filter((a) => a.fn === 'avg').map((a) => a.col) },
        { key: 'count', type: 'toggle', text: 'Count the rows in each group', value: existing ? (existing.aggs || []).some((a) => a.fn === 'count' && !a.col) : true },
      ],
      validate: (o) => (!o.by.length && !o.sum.length && !o.avg.length && !o.count ? 'Pick what to group by or what to add up.' : null),
    });
    if (!v) return;
    const aggs = [...v.sum.map((col) => ({ col, fn: 'sum', as: col })), ...v.avg.map((col) => ({ col, fn: 'avg', as: `Average ${col}` })), ...(v.count ? [{ fn: 'count', as: 'Rows' }] : [])];
    const step = { type: 'group', by: v.by, aggs };
    if (existing) env.edit('Change grouping', () => { tb.steps[index] = step; }); else addStep(step);
  }
  async function unpivotDialog() {
    const v = await formDialog({ title: 'Turn columns into rows', icon: 'rotate-ccw', width: 500, okLabel: 'Turn into rows',
      intro: 'For a table with a column per month (Jan, Feb, Mar…): each row becomes several rows, one per column, with the column name and its value. Charts work best with tables shaped this way.',
      fields: [{ key: 'cols', label: 'Columns to turn into rows', type: 'checks', options: T.cols.map((c) => c.name), value: T.cols.filter((c) => MONTH_NAMES.some((m) => c.name.toLowerCase().startsWith(m.toLowerCase())) || /^\d{4}$/.test(c.name)).map((c) => c.name) },
        { key: 'name', label: 'Name for the column of names', value: 'Attribute' }, { key: 'value', label: 'Name for the column of values', value: 'Value' }],
      validate: (o) => (!o.cols.length ? 'Pick the columns to turn into rows.' : null) });
    if (v) addStep({ type: 'unpivot', cols: v.cols, name: v.name || 'Attribute', value: v.value || 'Value' });
  }
  async function pivotDialog() {
    const names = T.cols.map((c) => c.name); const nums = T.cols.filter((c) => c.type === 'number').map((c) => c.name);
    const v = await formDialog({ title: 'Spread values into columns', icon: 'columns-3', width: 480, okLabel: 'Spread',
      fields: [{ key: 'rows', label: 'One row for each', type: 'select', options: names }, { key: 'cols', label: 'A column for each', type: 'select', options: names, value: names[1] },
        { key: 'values', label: 'Values', type: 'select', options: [{ value: '', label: 'Count the rows' }, ...nums.map((n) => ({ value: n, label: n }))], value: nums[0] || '' },
        { key: 'fn', label: 'Combine values with', type: 'select', options: ['sum', 'avg', 'min', 'max', 'median'].map((k) => ({ value: k, label: AGG_NAMES[k] })) }],
      validate: (o) => (o.rows === o.cols ? 'Pick two different columns.' : null) });
    if (v) addStep({ type: 'pivot', rows: [v.rows], cols: v.cols, values: v.values || undefined, fn: v.values ? v.fn : 'count' });
  }
  async function keepDialog() {
    const v = await formDialog({ title: 'Choose columns to keep', icon: 'columns-3', okLabel: 'Keep these', fields: [{ key: 'cols', type: 'checks', options: T.cols.map((c) => c.name), value: T.cols.map((c) => c.name) }], validate: (o) => (!o.cols.length ? 'Keep at least one column.' : null) });
    if (v && v.cols.length < T.cols.length) addStep({ type: 'keepCols', cols: v.cols });
  }
  async function joinDialog(existing, index, t = T) {
    const others = env.book().tables.filter((x) => x.id !== tb.id);
    const otherOf = (id) => others.find((o) => o.id === id) || others[0];
    let other = otherOf(existing?.table); let ot = env.result(other)?.table;
    const guess = (o) => { if (!o) return [t.cols[0]?.name, o?.cols[0]?.name]; for (const c of t.cols) { const j = colIndex(o, c.name); if (j >= 0) return [c.name, o.cols[j].name]; } return [t.cols[0].name, o.cols[0]?.name]; };
    const [gl, gr] = existing ? [existing.left, existing.right] : guess(ot);
    const v = await formDialog({
      title: 'Add columns from another table', icon: 'merge', width: 520, okLabel: existing ? 'Save' : 'Add columns',
      intro: 'Matches each row here with the row in the other table that has the same value, and brings its columns over. Like looking up a product’s price by its code.',
      fields: [
        { key: 'table', label: 'From the table', type: 'select', options: others.map((o) => ({ value: o.id, label: o.name })), value: other?.id },
        { key: 'left', label: 'Match this column here', type: 'select', options: t.cols.map((c) => c.name), value: gl },
        { key: 'right', label: 'With this column there', type: 'select', options: (ot?.cols || []).map((c) => c.name), value: gr, hint: other && !ot ? 'That table is still loading.' : '' },
        { key: 'how', label: 'Rows with no match', type: 'select', options: [{ value: 'left', label: 'Keep them (with empty new columns)' }, { value: 'inner', label: 'Remove them' }], value: existing?.how || 'left' },
      ],
      validate: (o) => (!o.right ? 'Pick the column to match in the other table.' : null),
    });
    if (!v) return;
    other = otherOf(v.table); ot = env.result(other)?.table;
    if (ot && colIndex(ot, v.right) < 0) { toast(`“${other.name}” has no column called “${v.right}”. Open the dialog again and pick its column.`, { kind: 'warn', ms: 5000 }); return; }
    const step = { type: 'join', table: other.id, left: v.left, right: v.right, how: v.how };
    if (existing) env.edit('Change join', () => { tb.steps[index] = step; }); else addStep(step);
  }
  async function appendDialog() {
    const others = env.book().tables.filter((x) => x.id !== tb.id);
    const v = await formDialog({ title: 'Add rows from another table', icon: 'rows-3', okLabel: 'Add rows', intro: 'Puts the other table’s rows under these. Columns are matched by name; columns only one table has are kept, with empty values in the other rows.',
      fields: [{ key: 'table', label: 'Table', type: 'select', options: others.map((o) => ({ value: o.id, label: o.name })) }] });
    if (v) addStep({ type: 'append', table: v.table });
  }

  return {
    el, show, refresh,
    grid,
    focus: () => grid.focus(),
    selectAll: () => grid.selectAll(),
    copy: () => grid.copy(),
    table: () => T,
    activeColumn: () => (active >= 0 ? T?.cols[active]?.name : null),
    newColumn, addStep, openFilter,
    commands: () => [
      { label: 'Filter rows…', icon: 'list-filter', onClick: () => pickColumn(bar.children[0], 'Filter by', (n) => openFilter(n, bar.children[0])) },
      { label: 'New column from a formula…', icon: 'sigma', onClick: () => newColumn() },
      ...cleanMenu().filter((x) => x && x.onClick), ...combineMenu().filter((x) => x && x.onClick),
    ],
    destroy: () => grid.destroy(),
    debounceRefresh: debounce(() => refresh(), 60),
    confirmRemoveAllSteps: async () => { if (!tb?.steps.length) return; if (await confirmDialog({ title: 'Remove every step?', message: 'The table goes back to how it was imported. You can undo this.', okLabel: 'Remove steps', danger: true })) env.edit('Remove all steps', () => { tb.steps.length = 0; }); },
  };
}
