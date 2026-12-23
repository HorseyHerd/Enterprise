// Enterprise Data workbooks. A workbook holds tables (each one a source plus the clean-up steps applied to it)
// and views of them: table views, charts, dashboards and SQL queries. A table's source data is kept as a hidden
// project file (a sample is made again from its seed instead), so the workbook itself stays small and every
// clean-up step can be changed or undone later without losing the original data.
import { uid } from '../../core/dom.js';
import { makeTable } from './table.js';
import { runSteps } from './steps.js';
import { sampleById } from './samples.js';

export const newBook = (title = 'Untitled workbook') => { const now = Date.now(); return { id: uid('dbk'), title, created: now, updated: now, tables: [], views: [], active: null }; };
export const newView = (kind, props = {}) => ({ id: uid('dvw'), kind, ...props });
export const VIEW_ICON = { table: 'table', chart: 'chart-column', dash: 'layout-dashboard', sql: 'database' };

/**
 * A table as text for storage: column arrays, with dates kept as numbers. Text that repeats (stores,
 * products, countries…) is kept once in a list, and each row stores its place in that list.
 */
export function encodeTable(t) {
  return JSON.stringify({ v: 2, name: t.name, cols: t.cols.map(({ v, ...rest }) => {
    if (rest.type === 'text' && v.length > 64) {
      const ids = new Map(); const dict = []; const idx = new Array(v.length); const most = v.length / 2; let ok = true;
      for (let i = 0; i < v.length; i++) {
        const x = v[i]; if (x == null) { idx[i] = -1; continue; }
        let k = ids.get(x); if (k === undefined) { if (dict.length >= most) { ok = false; break; } k = dict.length; dict.push(x); ids.set(x, k); }
        idx[i] = k;
      }
      if (ok) return { ...rest, dict, idx };
    }
    return { ...rest, v: Array.from(v) };
  }) });
}
export function decodeTable(text) {
  const o = typeof text === 'string' ? JSON.parse(text) : text;
  if (!o || !Array.isArray(o.cols)) throw new Error('This table’s data could not be read.');
  const cols = o.cols.map((c) => {
    if (!Array.isArray(c.dict) || !Array.isArray(c.idx)) return c;
    const { dict, idx, ...rest } = c; const v = new Array(idx.length);
    for (let i = 0; i < idx.length; i++) { const k = idx[i]; v[i] = k >= 0 ? dict[k] ?? null : null; }
    return { ...rest, v };
  });
  return makeTable(o.name, cols);
}

/** Every table a step reads from another table (joins and appends). */
const depsOf = (tb) => tb.steps.filter((s) => !s.off && (s.type === 'join' || s.type === 'append') && s.table).map((s) => s.table);

/**
 * Loads sources and keeps the results of the clean-up steps, so views only re-run the steps when something
 * changed. Everything after load() is synchronous.
 */
export function createStore(project) {
  const sources = new Map(); // table id → { key, table }
  const results = new Map(); // `${table id}#${upto}` → { key, table, errors, source }
  const srcKey = (tb) => (tb.src?.sample ? `s:${tb.src.sample}` : `a:${tb.src?.asset}`);

  async function loadOne(tb) {
    const key = srcKey(tb); const have = sources.get(tb.id); if (have && have.key === key) return have.table;
    let t;
    if (tb.src?.sample) { const s = sampleById(tb.src.sample); if (!s) throw new Error('This sample is no longer available.'); t = s.make(); }
    else {
      const blob = tb.src?.asset ? await project.assets.blob(tb.src.asset) : null;
      if (!blob) throw new Error(`The data for “${tb.name}” is missing from this project.`);
      t = decodeTable(await blob.text());
    }
    sources.set(tb.id, { key, table: t }); return t;
  }
  /** Loads every table of a workbook. Returns a map of table id → error message for tables that failed. */
  async function load(book) {
    const failed = new Map();
    await Promise.all(book.tables.map(async (tb) => { try { await loadOne(tb); } catch (e) { failed.set(tb.id, e.message || String(e)); } }));
    return failed;
  }
  const loaded = (tb) => sources.get(tb.id)?.key === srcKey(tb);
  function keyOf(book, tb, seen = new Set()) {
    if (seen.has(tb.id)) return '↻'; seen.add(tb.id);
    let k = `${srcKey(tb)}|${JSON.stringify(tb.steps)}|${tb.name}`;
    for (const id of depsOf(tb)) { const o = book.tables.find((x) => x.id === id); k += `|${o ? keyOf(book, o, seen) : 'gone'}`; }
    return k;
  }
  /** The table after its steps (or after the first `upto` steps). null while the source is not loaded. */
  function result(book, tb, { upto = Infinity } = {}, seen = new Set()) {
    const src = sources.get(tb.id); if (!src || src.key !== srcKey(tb)) return null;
    const ck = `${tb.id}#${upto}`; const key = keyOf(book, tb);
    const hit = results.get(ck); if (hit && hit.key === key) return hit;
    const inner = new Set(seen); inner.add(tb.id);
    const ctx = {
      table: (id) => { if (inner.has(id)) return null; const o = book.tables.find((x) => x.id === id); return o ? result(book, o, {}, inner)?.table || null : null; },
    };
    const r = runSteps(src.table, tb.steps, ctx, { upto });
    const out = { key, table: { ...r.table, name: tb.name }, errors: r.errors, source: src.table };
    if (results.size > 40) results.clear();
    results.set(ck, out); return out;
  }
  /** Keeps a new table's data as a hidden project file. Returns the table's src. */
  async function save(t, { file } = {}) {
    const blob = new Blob([encodeTable(t)], { type: 'application/json' });
    const rec = await project.assets.add(blob, { name: `${(file || t.name || 'data').replace(/\.[^.]+$/, '')}.data.json`, type: 'data', internal: true });
    return { asset: rec.id, file: file || null, rows: t.n, cols: t.cols.length, at: Date.now() };
  }
  const forget = (tb) => { sources.delete(tb.id); for (const k of [...results.keys()]) if (k.startsWith(tb.id + '#')) results.delete(k); };
  /** A table that was just read or made: no need to read its file back. */
  const prime = (tb, t) => { sources.set(tb.id, { key: srcKey(tb), table: t }); };
  return { load, loadOne, loaded, result, save, forget, prime, source: (tb) => sources.get(tb.id)?.table || null };
}

/** Which tables use this one (so deleting it can warn). */
export const usersOf = (book, id) => book.tables.filter((t) => depsOf(t).includes(id));
export const viewsOfTable = (book, id) => book.views.filter((v) => v.table === id);
/** Names a copy so it doesn’t clash: “Sales”, “Sales 2”… */
export function freeName(names, base) {
  const low = new Set(names.map((n) => n.toLowerCase())); if (!low.has(base.toLowerCase())) return base;
  const stem = base.replace(/\s+\d+$/, ''); let k = 2; while (low.has(`${stem} ${k}`.toLowerCase())) k++; return `${stem} ${k}`;
}
/** A name that works in SQL without quotes where possible. */
export const sqlName = (name) => (/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) ? name : `"${name.replace(/"/g, '""')}"`);
