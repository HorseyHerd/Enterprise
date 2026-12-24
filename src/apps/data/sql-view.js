// SQL queries in Enterprise Data, for people who like writing them: every table of the workbook can be queried
// by name (after its clean-up steps), and the result can be saved as a new table to chart.
import { h, clear, debounce } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { button, dropdown, toast } from '../../core/ui.js';
import { TYPES } from './table.js';
import { runSql } from './sql.js';
import { createGrid } from './grid.js';
import { sqlName } from './store.js';

export function createSqlView(env) {
  const el = h('div.dsv');
  const left = h('div.dsv-left', { dataset: { drawer: 'left', drawerLabel: 'Tables', drawerIcon: 'table' } });
  const editor = h('textarea.dsv-ed', { spellcheck: false, 'aria-label': 'SQL query', placeholder: 'SELECT * FROM table LIMIT 100' });
  const status = h('div.dsv-status');
  const bar = h('div.dsv-bar');
  const out = h('div.dsv-out');
  el.append(left, h('div.dsv-center', bar, editor, status, out));
  let view = null, result = null;
  const grid = createGrid({ label: 'Query result', onNote: (m) => toast(m) });
  out.append(grid.el);

  const save = debounce(() => { if (view && view.sql !== editor.value) { view.sql = editor.value; env.touch(); } }, 300);
  editor.addEventListener('input', save);
  editor.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); run(); }
    else if (e.key === 'Tab' && !e.shiftKey) { e.preventDefault(); const a = editor.selectionStart, b = editor.selectionEnd; editor.setRangeText('  ', a, b, 'end'); save(); }
  });

  function show(v) { const changed = view?.id !== v.id; view = v; if (changed || editor.value !== (v.sql || '')) editor.value = v.sql || ''; drawLeft(); drawBar(); if (changed) { result = null; grid.set(null, { emptyText: 'Run the query to see the result here (Ctrl+Enter).' }); status.textContent = ''; status.className = 'dsv-status'; } }
  const refresh = () => { if (view) { drawLeft(); drawBar(); } };
  function tables() {
    const out = {};
    for (const tb of env.book().tables) { const r = env.result(tb); if (r) out[tb.name] = r.table; }
    return out;
  }
  function drawLeft() {
    clear(left); left.append(h('div.ddv-lh', h('span', 'Tables')));
    for (const tb of env.book().tables) {
      const r = env.result(tb); const name = h('b'); name.textContent = tb.name;
      const box = h('details.dsv-t', { open: env.book().tables.length <= 3 }, h('summary', icon('table', 13), name, h('span.dim', r ? r.table.n.toLocaleString() : '…')));
      box.querySelector('summary').addEventListener('dblclick', (e) => { e.preventDefault(); insert(sqlName(tb.name)); });
      for (const c of r?.table.cols || []) { const s = h('span'); s.textContent = c.name; box.append(h('button.dsv-c', { type: 'button', title: `Insert ${c.name}`, onclick: () => insert(sqlName(c.name)) }, icon(TYPES[c.type]?.icon || 'type', 12), s)); }
      left.append(box);
    }
    left.append(h('div.dcv-fhint', 'Click a column to add it to the query. Double-click a table name to add it.'));
  }
  function insert(s) { const a = editor.selectionStart ?? editor.value.length, b = editor.selectionEnd ?? a; editor.setRangeText(s, a, b, 'end'); editor.focus(); save(); }
  function drawBar() {
    clear(bar);
    bar.append(
      button({ icon: 'play', label: 'Run', size: 'sm', variant: 'primary', kbd: 'Ctrl+Enter', title: 'Run the query', onClick: run }),
      button({ icon: 'book-open', label: 'Examples', size: 'sm', iconRight: 'chevron-down', onClick: (e) => dropdown(e.currentTarget, starters().map(([label, sql]) => ({ label, onClick: () => { editor.value = sql; save(); run(); } })), { minWidth: 260 }) }),
      h('span.spacer'),
      button({ icon: 'table-2', label: 'Save as a table', size: 'sm', disabled: !result, title: 'Keep the result as a new table you can chart', onClick: () => env.saveResult(result, view.name) }),
      button({ icon: 'download', label: 'Download', size: 'sm', iconRight: 'chevron-down', disabled: !result, onClick: (e) => env.downloadTable(result, view.name || 'Query', e.currentTarget) }));
  }
  function starters() {
    const tb = env.book().tables[0]; const r = tb ? env.result(tb) : null; if (!r) return [['SELECT * FROM … LIMIT 100', 'SELECT *\nFROM table\nLIMIT 100']];
    const t = r.table; const T = sqlName(tb.name);
    const num = t.cols.find((c) => c.type === 'number' && c.role !== 'dim'); const cat = t.cols.find((c) => c.type === 'text' && c.role !== 'measure'); const date = t.cols.find((c) => c.type === 'date');
    const out = [['The first 100 rows', `SELECT *\nFROM ${T}\nLIMIT 100`]];
    if (cat && num) out.push([`Total ${num.name} by ${cat.name}`, `SELECT ${sqlName(cat.name)}, SUM(${sqlName(num.name)}) AS total\nFROM ${T}\nGROUP BY ${sqlName(cat.name)}\nORDER BY total DESC`]);
    if (cat) out.push([`How many rows for each ${cat.name}`, `SELECT ${sqlName(cat.name)}, COUNT(*) AS rows\nFROM ${T}\nGROUP BY ${sqlName(cat.name)}\nORDER BY rows DESC`]);
    if (date && num) out.push([`${num.name} by month`, `SELECT YEARMONTH(${sqlName(date.name)}) AS month, SUM(${sqlName(num.name)}) AS total\nFROM ${T}\nGROUP BY month\nORDER BY month`]);
    if (num) out.push([`The 10 largest ${num.name}`, `SELECT *\nFROM ${T}\nORDER BY ${sqlName(num.name)} DESC\nLIMIT 10`]);
    if (num && cat) out.push([`Average ${num.name} for groups with over 100 rows`, `SELECT ${sqlName(cat.name)}, AVG(${sqlName(num.name)}) AS average, COUNT(*) AS rows\nFROM ${T}\nGROUP BY ${sqlName(cat.name)}\nHAVING COUNT(*) > 100\nORDER BY average DESC`]);
    if (num) out.push([`Rows with ${num.name} above the average`, `WITH avg AS (\n  SELECT AVG(${sqlName(num.name)}) AS average FROM ${T}\n)\nSELECT ${T}.*\nFROM ${T}, avg\nWHERE ${sqlName(num.name)} > avg.average\nLIMIT 100`]);
    return out;
  }
  function run() {
    const sql = editor.value.trim(); if (!sql) { toast('Write a query first, or pick one from Examples.'); return; }
    view.sql = editor.value; env.touch();
    const t0 = performance.now();
    try {
      result = runSql(sql, tables(), { maxRows: 2_000_000 }); result.name = view.name || 'Query result';
      const ms = performance.now() - t0;
      status.className = 'dsv-status ok'; clear(status);
      status.append(icon('circle-check', 14), h('span', `${result.n.toLocaleString()} row${result.n === 1 ? '' : 's'} · ${result.cols.length} column${result.cols.length === 1 ? '' : 's'} · ${ms < 1000 ? `${Math.max(1, Math.round(ms))} ms` : `${(ms / 1000).toFixed(1)} s`}`));
      grid.set(result, { showProfile: false, emptyText: 'The query returned no rows.' });
    } catch (e) {
      result = null; status.className = 'dsv-status bad'; clear(status);
      status.append(icon('circle-alert', 14), h('span', e.message || String(e)));
      if (Number.isFinite(e.pos)) { editor.focus(); editor.setSelectionRange(e.pos, Math.min(editor.value.length, e.pos + 1)); }
      grid.set(null, { emptyText: 'Fix the query and run it again.' });
    }
    drawBar();
  }
  return { el, show, refresh, run, result: () => result, destroy: () => grid.destroy() };
}
