// Small shared pieces of Enterprise Data: forms in dialogs, the filter picker and the formula editor.
import { h, clear, debounce } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { button, modal, popover, toast } from '../../core/ui.js';
import { TYPES, fmt, colIndex, isoDate } from './table.js';
import { FILTER_OPS, describeCond, compileFormula } from './steps.js';
import { FUNCTION_HELP } from './expr.js';

/**
 * A dialog with a few fields. fields: [{ key, label, type: 'text'|'number'|'select'|'checks'|'toggle', options, value, hint, placeholder }].
 * Resolves with the values, or null when cancelled.
 */
export function formDialog({ title, icon: ic, intro, fields, okLabel = 'OK', width = 460, validate }) {
  return new Promise((resolve) => {
    let done = false; const get = {};
    const err = h('div.dtf-err'); err.hidden = true;
    const rows = fields.map((f) => {
      let ctl;
      if (f.type === 'select') {
        ctl = h('select.select', ...f.options.map((o) => { const v = typeof o === 'object' ? o.value : o; const opt = h('option', { value: v }); opt.textContent = typeof o === 'object' ? o.label : o; return opt; }));
        ctl.value = f.value ?? (typeof f.options[0] === 'object' ? f.options[0].value : f.options[0]); get[f.key] = () => ctl.value;
        if (f.onChange) ctl.addEventListener('change', () => f.onChange(ctl.value, get));
      } else if (f.type === 'checks') {
        const boxes = f.options.map((o) => { const v = typeof o === 'object' ? o.value : o; const cb = h('input', { type: 'checkbox', checked: (f.value || []).includes(v) }); const lab = h('span'); lab.textContent = typeof o === 'object' ? o.label : o; return [v, cb, h('label.dtf-check', cb, lab)]; });
        ctl = h('div.dtf-checks', ...boxes.map((b) => b[2]));
        get[f.key] = () => boxes.filter((b) => b[1].checked).map((b) => b[0]);
      } else if (f.type === 'toggle') {
        const cb = h('input', { type: 'checkbox', checked: !!f.value }); const lab = h('span'); lab.textContent = f.text || '';
        ctl = h('label.dtf-check', cb, lab); get[f.key] = () => cb.checked;
      } else {
        ctl = h('input.input', { type: f.type === 'number' ? 'number' : 'text', placeholder: f.placeholder || '', spellcheck: false });
        ctl.value = f.value ?? ''; if (f.step) ctl.step = f.step; get[f.key] = () => (f.type === 'number' ? (ctl.value === '' ? null : +ctl.value) : ctl.value);
        ctl.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); m.box.querySelector('.modal-foot .btn-primary')?.click(); } });
      }
      const lab = h('div.dtf-label'); lab.textContent = f.label || '';
      const hint = f.hint ? h('div.dtf-hint', f.hint) : null;
      return h('div.dtf-row', f.label ? lab : null, ctl, hint);
    });
    const m = modal({
      title, icon: ic, width,
      body: h('div.dtf', intro ? h('div.muted', intro) : null, ...rows, err),
      actions: [{ label: 'Cancel', onClick: () => { done = true; resolve(null); } }, {
        label: okLabel, primary: true, onClick: () => {
          const out = Object.fromEntries(Object.entries(get).map(([k, g]) => [k, g()]));
          const problem = validate?.(out); if (problem) { err.textContent = problem; err.hidden = false; return false; }
          done = true; resolve(out);
        },
      }],
      onClose: () => { if (!done) resolve(null); },
    });
  });
}

/* ------------------------------------------------------------------ filters */
const distinctCounts = (col, limit = 1000) => {
  const m = new Map(); let missing = 0;
  for (const x of col.v) { if (x == null || x === '') { missing++; continue; } m.set(x, (m.get(x) || 0) + 1); }
  let list = [...m.entries()].sort((a, b) => b[1] - a[1]);
  const more = Math.max(0, list.length - limit); list = list.slice(0, limit);
  if (col.order) { const rank = new Map(col.order.map((x, i) => [x, i])); list.sort((a, b) => (rank.get(a[0]) ?? 1e9) - (rank.get(b[0]) ?? 1e9)); }
  else if (col.type === 'number' || col.type === 'bool') list.sort((a, b) => (a[0] < b[0] ? -1 : 1));
  return { list, missing, more, distinct: m.size };
};
/** Text that says what a filter keeps, for chips and step lists. */
export function filterText(f) {
  if (!f) return '';
  if (f.op === 'key') return `${f.col}: ${(f.labels || f.keys || []).join(', ')}`;
  if (f.op === 'is' || f.op === 'isnot') { const v = (f.values || []).map((x) => (x === null ? '(missing)' : x === true ? 'Yes' : x === false ? 'No' : String(x))); return `${f.col} ${f.op === 'is' ? 'is' : 'is not'} ${v.length <= 2 ? v.join(' or ') : `${v.slice(0, 2).join(', ')} +${v.length - 2}`}`; }
  return describeCond(f);
}

/**
 * The filter picker for one column: a list of values to tick for text and yes/no columns, conditions for
 * numbers and dates. onApply(condition | null) — null means “no filter”.
 */
export function filterEditor(anchor, t, colName, existing, onApply, { removable = true } = {}) {
  const ci = colIndex(t, colName); if (ci < 0) { toast(`There is no column called “${colName}”.`, { kind: 'warn' }); return; }
  const col = t.cols[ci];
  const pickable = col.type === 'text' || col.type === 'bool' || (col.type === 'number' && col.role === 'dim');
  let mode = pickable && !(existing && !['is', 'isnot'].includes(existing.op)) ? 'pick' : 'cond';
  const body = h('div.dfe'); let pop = null;
  const head = h('div.dfe-h', icon(TYPES[col.type]?.icon || 'type', 14), h('b', col.name));
  const modeBtns = pickable && col.type !== 'bool' ? h('div.dfe-modes', ...['pick', 'cond'].map((k) => h('button', { type: 'button', class: mode === k ? 'on' : '', onclick: () => { mode = k; draw(); } }, k === 'pick' ? 'Pick values' : 'Condition'))) : null;
  const foot = h('div.dfe-f');
  function draw() {
    clear(body); clear(foot);
    if (modeBtns) for (const b of modeBtns.children) b.classList.toggle('on', (b.textContent === 'Pick values') === (mode === 'pick'));
    if (mode === 'pick') drawPick(); else drawCond();
  }
  function drawPick() {
    const { list, missing, more } = distinctCounts(col);
    const keys = list.map(([v]) => v); if (missing) keys.push(null);
    const chosen = new Set(existing?.op === 'is' ? existing.values : existing?.op === 'isnot' ? keys.filter((k) => !(existing.values || []).some((x) => same(x, k))) : keys);
    const has = (k) => [...chosen].some((x) => same(x, k));
    const search = h('input.input.dfe-search', { placeholder: `Search ${list.length.toLocaleString()} value${list.length === 1 ? '' : 's'}`, spellcheck: false });
    const box = h('div.dfe-list', { role: 'listbox', 'aria-multiselectable': 'true' });
    const label = (v) => (v === null ? '(missing)' : col.type === 'bool' ? (v ? 'Yes' : 'No') : fmt(v, col));
    const counts = new Map(list); if (missing) counts.set(null, missing);
    const drawList = () => {
      clear(box); const q = search.value.trim().toLowerCase(); let shown = 0;
      for (const k of keys) {
        const text = label(k); if (q && !text.toLowerCase().includes(q)) continue; if (++shown > 400) break;
        const cb = h('input', { type: 'checkbox', checked: has(k) });
        cb.addEventListener('change', () => { if (cb.checked) chosen.add(k); else for (const x of [...chosen]) if (same(x, k)) chosen.delete(x); });
        const name = h('span.dfe-v'); name.textContent = text;
        box.append(h('label.dfe-item', cb, name, h('span.dfe-n', (counts.get(k) || 0).toLocaleString())));
      }
      if (!shown) box.append(h('div.dfe-none', 'Nothing matches.'));
    };
    search.addEventListener('input', debounce(drawList, 80)); search.addEventListener('keydown', (e) => e.stopPropagation());
    const all = h('button.dfe-link', { type: 'button', onclick: () => { const q = search.value.trim().toLowerCase(); for (const k of keys) if (!q || label(k).toLowerCase().includes(q)) chosen.add(k); drawList(); } }, 'Select all');
    const none = h('button.dfe-link', { type: 'button', onclick: () => { const q = search.value.trim().toLowerCase(); for (const k of keys) if (!q || label(k).toLowerCase().includes(q)) for (const x of [...chosen]) if (same(x, k)) chosen.delete(x); drawList(); } }, 'Clear');
    body.append(keys.length > 8 ? search : '', h('div.dfe-links', all, none, more ? h('span.dim', `+${more.toLocaleString()} rarer values not listed`) : ''), box);
    drawList(); setTimeout(() => (keys.length > 8 ? search : box).focus?.(), 30);
    foot.append(removable && existing ? button({ label: 'Remove filter', size: 'sm', variant: 'ghost', onClick: () => { pop.close(); onApply(null); } }) : h('span'), h('span.spacer'),
      button({ label: 'Cancel', size: 'sm', onClick: () => pop.close() }),
      button({ label: 'Apply', size: 'sm', variant: 'primary', onClick: () => {
        const yes = keys.filter((k) => has(k)); const no = keys.filter((k) => !has(k));
        pop.close();
        if (!no.length) onApply(null);
        else if (!yes.length) toast('Pick at least one value to keep.', { kind: 'warn' });
        else onApply(yes.length <= no.length || more ? { col: col.name, op: 'is', values: yes } : { col: col.name, op: 'isnot', values: no });
      } }));
  }
  function drawCond() {
    const ops = col.type === 'number' ? ['between', '>', '>=', '<', '<=', '=', '!=', 'top', 'bottom', 'aboveavg', 'belowavg', 'empty', 'notempty']
      : col.type === 'date' ? ['between', 'inlast', '>=', '<=', 'empty', 'notempty']
        : ['contains', 'notcontains', 'starts', 'ends', '=', '!=', 'empty', 'notempty'];
    const opSel = h('select.select', ...ops.map((k) => { const o = h('option', { value: k }); o.textContent = FILTER_OPS[k]; return o; }));
    opSel.value = existing && ops.includes(existing.op) ? existing.op : ops[0];
    const area = h('div.dfe-cond');
    const vals = {};
    const inp = (key, v, type = 'text', ph = '') => { const i = h('input.input', { type: col.type === 'date' && type !== 'number' ? 'date' : type, placeholder: ph, spellcheck: false }); i.value = v ?? ''; i.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); apply(); } }); vals[key] = i; return i; };
    let mn = null, mx = null; if (col.type !== 'text') for (const x of col.v) if (x != null) { if (mn == null || x < mn) mn = x; if (mx == null || x > mx) mx = x; }
    const show = (v) => (v == null ? '' : col.type === 'date' ? isoDate(v) : String(+v.toFixed(6)));
    const drawArea = () => {
      clear(area); const op = opSel.value; for (const k of Object.keys(vals)) delete vals[k];
      const ex = existing && existing.op === op ? existing : null;
      if (op === 'between') area.append(inp('value', ex?.value != null ? String(ex.value).slice(0, col.type === 'date' ? 10 : 99) : show(mn), 'number', 'From'), h('span.dim', 'to'), inp('value2', ex?.value2 != null ? String(ex.value2).slice(0, col.type === 'date' ? 10 : 99) : show(mx), 'number', 'To'));
      else if (op === 'top' || op === 'bottom') { const pct = h('select.select', h('option', { value: '' }, 'rows'), h('option', { value: '1' }, 'percent')); pct.value = ex?.percent ? '1' : ''; vals.percent = pct; area.append(inp('value', ex?.value ?? 10, 'number'), pct); }
      else if (op === 'inlast') { const unit = h('select.select', ...['day', 'week', 'month', 'year'].map((u) => h('option', { value: u }, `${u}s`))); unit.value = ex?.unit || 'month'; vals.unit = unit; area.append(inp('value', ex?.value ?? 3, 'number'), unit); }
      else if (!['empty', 'notempty', 'aboveavg', 'belowavg'].includes(op)) area.append(inp('value', ex?.value ?? '', col.type === 'number' ? 'number' : 'text', col.type === 'text' ? 'Text' : 'Value'));
      if (mn != null && col.type !== 'text') area.append(h('div.dfe-range.dim', `From ${fmt(mn, col)} to ${fmt(mx, col)}`));
      setTimeout(() => Object.values(vals)[0]?.focus?.(), 20);
    };
    opSel.addEventListener('change', drawArea);
    body.append(opSel, area); drawArea();
    const apply = () => {
      const op = opSel.value; const c = { col: col.name, op };
      const num = (x) => (x === '' || x == null ? null : col.type === 'number' ? +x : x);
      if (vals.value) c.value = num(vals.value.value);
      if (vals.value2) { c.value2 = num(vals.value2.value); if (col.type === 'date' && c.value2) c.value2 = `${c.value2} 23:59:59`; }
      if (vals.unit) c.unit = vals.unit.value; if (vals.percent) c.percent = vals.percent.value === '1';
      if (['between'].includes(op) && c.value == null && c.value2 == null) { toast('Type where the range starts or ends.', { kind: 'warn' }); return; }
      if (!['between', 'empty', 'notempty', 'aboveavg', 'belowavg'].includes(op) && (c.value == null || c.value === '')) { toast('Type a value first.', { kind: 'warn' }); return; }
      pop.close(); onApply(c);
    };
    foot.append(removable && existing ? button({ label: 'Remove filter', size: 'sm', variant: 'ghost', onClick: () => { pop.close(); onApply(null); } }) : h('span'), h('span.spacer'),
      button({ label: 'Cancel', size: 'sm', onClick: () => pop.close() }), button({ label: 'Apply', size: 'sm', variant: 'primary', onClick: apply }));
  }
  draw();
  pop = popover(anchor, h('div.dfe-wrap', head, modeBtns, body, foot), { width: 320 });
  pop.el.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); pop.close(); } });
  return pop;
}
const same = (a, b) => (a === b) || (a != null && b != null && typeof a === 'string' && typeof b === 'string' && a.toLowerCase() === b.toLowerCase());

/* ------------------------------------------------------------------ formulas */
/**
 * The new-column dialog: a name, a formula with column and function helpers, and a live preview of the
 * first values (or what is wrong). Resolves with { name, formula } or null.
 */
export function formulaDialog(t, { name = '', formula = '', title = 'New column from a formula', ctx = {} } = {}) {
  return new Promise((resolve) => {
    let done = false;
    const nameIn = h('input.input', { placeholder: 'Name of the new column', spellcheck: false }); nameIn.value = name;
    const fIn = h('textarea.input.dtx-f', { rows: 3, spellcheck: false, placeholder: 'Like [Price] * [Quantity]   or   IF([Score] >= 50, "Pass", "Fail")' }); fIn.value = formula;
    const prev = h('div.dtx-prev');
    const insert = (s) => { const a = fIn.selectionStart ?? fIn.value.length, b = fIn.selectionEnd ?? a; fIn.value = fIn.value.slice(0, a) + s + fIn.value.slice(b); fIn.focus(); const p = a + s.length; fIn.setSelectionRange(p, p); check(); };
    const cols = h('div.dtx-cols', ...t.cols.map((c) => { const b = h('button.dtx-chip', { type: 'button', title: `Insert [${c.name}]`, onclick: () => insert(`[${c.name}]`) }, icon(TYPES[c.type]?.icon || 'type', 12)); const s = h('span'); s.textContent = c.name; b.append(s); return b; }));
    const help = h('div.dtx-help', ...FUNCTION_HELP.map(([group, items]) => h('details.dtx-g', h('summary', group), ...items.map(([sig, what, ex]) => h('button.dtx-fn', { type: 'button', title: `Insert ${ex}`, onclick: () => insert(ex) }, h('code', sig), h('span', what))))));
    const check = debounce(() => {
      clear(prev); const f = fIn.value.trim();
      if (!f) { prev.append(h('div.dim', 'Type a formula to see the first values here.')); return; }
      try {
        const c = compileFormula(t, f, ctx); const out = [];
        for (let r = 0; r < Math.min(t.n, 6); r++) { const v = c.fn(r); out.push(v == null ? '–' : typeof v === 'number' ? (Number.isInteger(v) ? v.toLocaleString() : (+v.toFixed(4)).toLocaleString()) : c.type === 'date' ? isoDate(v) : typeof v === 'boolean' ? (v ? 'Yes' : 'No') : String(v)); }
        prev.append(h('div.dtx-ok', icon('circle-check', 14), h('span', `Makes ${c.type === 'bool' ? 'yes/no values' : c.type === 'date' ? 'dates' : c.type === 'text' ? 'text' : 'numbers'}. First rows:`)), h('div.dtx-vals', ...out.map((v) => { const s = h('span'); s.textContent = v; return s; })));
      } catch (e) { prev.append(h('div.dtx-bad', icon('circle-alert', 14), h('span', e.message || String(e)))); }
    }, 120);
    fIn.addEventListener('input', check); fIn.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); m.box.querySelector('.modal-foot .btn-primary')?.click(); } });
    nameIn.addEventListener('keydown', (e) => e.stopPropagation());
    const m = modal({
      title, icon: 'sigma', width: 720,
      body: h('div.dtx', h('div.dtx-main', h('div.dtf-label', 'Name'), nameIn, h('div.dtf-label', 'Formula'), fIn, h('div.dtf-label', 'Columns (click to add)'), cols, prev), h('div.dtx-side', h('div.dtf-label', 'Functions'), help)),
      actions: [{ label: 'Cancel', onClick: () => { done = true; resolve(null); } }, {
        label: formula ? 'Save' : 'Add column', primary: true, onClick: () => {
          const f = fIn.value.trim(); const n = nameIn.value.trim() || guessName(f);
          if (!f) { toast('Type a formula first.', { kind: 'warn' }); return false; }
          try { compileFormula(t, f, ctx); } catch (e) { toast(e.message || String(e), { kind: 'error', ms: 5000 }); return false; }
          done = true; resolve({ name: n, formula: f });
        },
      }],
      onClose: () => { if (!done) resolve(null); },
    });
    check(); setTimeout(() => (name ? fIn : nameIn).focus(), 40);
  });
}
const guessName = (f) => { const refs = [...f.matchAll(/\[([^\]]+)\]/g)].map((m) => m[1]); return refs.length ? `${refs.slice(0, 2).join(' and ')} result` : 'New column'; };
