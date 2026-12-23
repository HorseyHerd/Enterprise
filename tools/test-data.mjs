// Tests Enterprise Data:
//  1. the engine (reading files, column types, clean-up steps, formulas, SQL, statistics, charts, plain-words questions),
//  2. the app in the real suite window (needs Playwright): samples, tables, steps, charts, dashboards,
//     cross-filtering, SQL, insights, export, AI tools, other apps sending data, saving and reopening.
// Run: npm run test:data            (add --no-ui to skip the browser part, --shots to save screenshots)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { parseCSV, parseJSON, toCSV, toXLSX, readDataFile, rowsFromPaste, tableFromRows } from '../src/apps/data/io.js';
import { fmt, colIndex, inferColumn, readNumber, readDate, makeTable } from '../src/apps/data/table.js';
import { runSteps, describeStep } from '../src/apps/data/steps.js';
import { runSql } from '../src/apps/data/sql.js';
import { insights, keyDrivers, forecast, profile, duplicateRows } from '../src/apps/data/stats.js';
import { encodeTable, decodeTable } from '../src/apps/data/store.js';
import { groupBy, OTHER } from '../src/apps/data/aggregate.js';
import { chartModel, modelTable, describeModel, suggestChart, normalizeSpec, CHART_TYPES } from '../src/apps/data/chart-model.js';
import { questionToSpec, exampleQuestions, readAiSpec } from '../src/apps/data/ask.js';
import { SAMPLES } from '../src/apps/data/samples.js';
import { startServer } from '../server/enterprise-server.js';

const args = process.argv.slice(2);
let fails = 0, passed = 0, skipped = 0;
const ok = (c, msg, extra = '') => { if (c) passed++; else fails++; console.log(`${c ? 'ok  ' : 'FAIL'} ${msg}${!c && extra !== '' ? `\n     ${(typeof extra === 'string' ? extra : JSON.stringify(extra)).slice(0, 700)}` : ''}`); };
const skip = (msg) => { skipped++; console.log(`skip ${msg}`); };
const col = (t, name) => t.cols[colIndex(t, name)];
const cells = (t, name) => { const c = col(t, name); return c ? Array.from({ length: t.n }, (_, i) => fmt(c.v[i], c)) : null; };

/* ---------- 1. Reading files and column types ---------- */
const messy = `Sales report 2026
Order ID,Order Date,Customer,Region,Product,Units,Unit Price,Discount
1001,2026-01-05, ada lovelace ,North,Widget,3,"$1,200.00",10%
1002,2026-01-09,Alan Turing,south,Gadget,,$45.50,0%
1003,01/15/2026,Grace Hopper,North,Widget,5,"$1,200.00",
1003,01/15/2026,Grace Hopper,North,Widget,5,"$1,200.00",
1004,2026-02-01,Linus T,East,Gizmo,2,$99.99,5%
1005,2026-02-14,ada lovelace,West,Gadget,7,$45.50,0%
`;
const pr = parseCSV(messy, 'Orders'); const orders = pr.table;
ok(pr.skipped === 1 && orders.n === 6 && orders.cols.length === 8, 'CSV: skips the title row above the table', { skipped: pr.skipped, n: orders.n, cols: orders.cols.length });
ok(col(orders, 'Order Date').type === 'date', 'CSV: mixed date styles become one date column', col(orders, 'Order Date').type);
ok(col(orders, 'Unit Price').type === 'number' && col(orders, 'Unit Price').fmt?.kind === 'currency' && col(orders, 'Unit Price').v[0] === 1200, 'CSV: "$1,200.00" is the number 1200 shown as money', col(orders, 'Unit Price'));
ok(col(orders, 'Discount').fmt?.kind === 'percent' && Math.abs(col(orders, 'Discount').v[0] - 0.1) < 1e-9, 'CSV: "10%" is the number 0.1 shown as a percent');
ok(col(orders, 'Units').v[1] === null, 'CSV: an empty cell is missing, not zero');
ok(col(orders, 'Order ID').type !== 'number' || col(orders, 'Order ID').role !== 'measure', 'CSV: an ID column is not treated as an amount to add up', col(orders, 'Order ID').role);
{
  const semi = parseCSV('Name;Price;When\nTea;1,50;03.02.2026\nCake;12,25;14.02.2026\n', 'EU');
  ok(semi.table.cols.length === 3 && col(semi.table, 'Price').v[1] === 12.25 && col(semi.table, 'When').type === 'date', 'CSV: semicolons and comma decimals (European files)', cells(semi.table, 'Price'));
  const j = parseJSON(JSON.stringify([{ a: 1, b: { c: 'x' } }, { a: 2, b: { c: 'y' }, d: true }]), 'J');
  ok(j.n === 2 && j.cols.some((c) => c.name === 'b.c') && col(j, 'd').v[0] === null, 'JSON: nested objects become columns and gaps stay missing', j.cols.map((c) => c.name));
  const pasted = rowsFromPaste({ text: 'City\tPeople\nOslo\t709000\nBergen\t291000\n' });
  ok(pasted.length === 3 && pasted[1][0] === 'Oslo', 'Paste: tab-separated text from a spreadsheet', pasted);
  const fromRows = tableFromRows('Sheet', [['Item', 'Qty'], ['A', '3'], ['B', '4']]).table;
  ok(fromRows.n === 2 && col(fromRows, 'Qty').type === 'number', 'Rows from another app become a typed table');
  const csvOut = toCSV(orders); ok(csvOut.startsWith('Order ID,Order Date,Customer') && csvOut.includes('1200'), 'Export: CSV keeps the header and plain numbers', csvOut.slice(0, 120));
  const again = parseCSV(csvOut, 'Again').table; ok(again.n === orders.n && col(again, 'Unit Price').v[0] === 1200, 'Export: a CSV reads back the same');
  const xb = await toXLSX([orders]); const bytes = new Uint8Array(await new Blob([xb]).arrayBuffer());
  ok(bytes[0] === 0x50 && bytes[1] === 0x4b, 'Export: XLSX is a real workbook (zip)');
  const viaFile = await readDataFile(new File([messy], 'orders.csv'));
  ok(viaFile[0].table.n === 6 && /title row/.test(viaFile[0].note), 'Open: a CSV file explains the skipped title row', viaFile[0].note);
  let threw = ''; try { await readDataFile(new File(['x'], 'old.xls')); } catch (e) { threw = e.message; }
  ok(/xlsx|csv/i.test(threw), 'Open: an old .xls file explains what to do', threw);
}

/* ---------- 2. Clean-up steps and formulas ---------- */
{
  const others = { cust: parseCSV('Customer,Segment\nAda Lovelace,Consumer\nAlan Turing,Corporate\nGrace Hopper,Corporate\n', 'Customers').table };
  const steps = [
    { type: 'dedupe' },
    { type: 'text', col: 'Customer', how: 'trim' },
    { type: 'text', col: 'Customer', how: 'proper' },
    { type: 'text', col: 'Region', how: 'proper' },
    { type: 'fill', col: 'Units', how: 'zero' },
    { type: 'fill', col: 'Discount', how: 'value', value: '0' },
    { type: 'calc', name: 'Revenue', formula: '[Units] * [Unit Price] * (1 - [Discount])' },
    { type: 'join', table: 'cust', left: 'Customer', right: 'Customer' },
    { type: 'filter', col: 'Region', op: 'is', values: ['North', 'West', 'South'] },
    { type: 'sort', keys: [{ col: 'Revenue', desc: true }] },
    { type: 'rename', col: 'Nope', to: 'X' },
  ];
  const out = runSteps(orders, steps, { table: (id) => others[id] }, { keep: true }); const T = out.table;
  ok(out.at[0].n === 5, 'Steps: remove duplicate rows', out.at[0].n);
  ok(cells(T, 'Customer').includes('Ada Lovelace') && cells(T, 'Region').includes('South'), 'Steps: trim spaces and fix capitals', cells(T, 'Customer'));
  ok(col(T, 'Revenue') && Math.abs(col(T, 'Revenue').v[0] - 6000) < 1e-6, 'Steps: a formula column ([Units] * [Unit Price] * (1 - [Discount]))', cells(T, 'Revenue'));
  ok(col(T, 'Segment') && cells(T, 'Segment').filter(Boolean).length >= 3, 'Steps: join another table by a matching column', cells(T, 'Segment'));
  ok(T.n === 4 && !cells(T, 'Region').includes('East'), 'Steps: keep only some regions', cells(T, 'Region'));
  ok(out.errors.has(10) && /Nope/.test(out.errors.get(10)) && out.errors.size === 1, 'Steps: a broken step says why and the others still run', [...out.errors.entries()]);
  ok(steps.slice(0, 10).every((s) => describeStep(s, (id) => others[id]?.name).length > 6), 'Steps: every step has a plain description', steps.map((s) => describeStep(s, (id) => others[id]?.name)).join(' / '));
  const ex = runSteps(T, [{ type: 'filter', col: 'Region', op: 'is', values: ['North'], exclude: true }]).table;
  ok(ex.n === T.n - cells(T, 'Region').filter((r) => r === 'North').length, 'Steps: an inverted filter keeps the other rows');
  const g = runSteps(T, [{ type: 'group', by: ['Region'], aggs: [{ col: 'Revenue', fn: 'sum' }, { fn: 'count' }] }]).table;
  ok(g.n === 3 && g.cols.length === 3, 'Steps: group and total', g.cols.map((c) => c.name));
  const p = runSteps(T, [{ type: 'pivot', rows: 'Customer', cols: 'Region', values: 'Revenue', fn: 'sum' }]).table;
  ok(p.cols.length >= 3 && p.cols[0].name === 'Customer', 'Steps: pivot regions into columns', p.cols.map((c) => c.name));
  const u = runSteps(T, [{ type: 'keepCols', cols: ['Customer', 'Units', 'Revenue'] }, { type: 'unpivot', cols: ['Units', 'Revenue'] }]).table;
  ok(u.n === T.n * 2, 'Steps: unpivot columns into rows', u.n);
  const sp = runSteps(T, [{ type: 'split', col: 'Customer', by: 'space', names: ['First', 'Last'] }]).table;
  ok(col(sp, 'First') && col(sp, 'Last') && cells(sp, 'First').includes('Grace'), 'Steps: split a column by spaces');
  const f = runSteps(orders, [
    { type: 'calc', name: 'Big', formula: 'IF([Units] >= 5, "big", "small")' },
    { type: 'calc', name: 'Month', formula: 'MONTH([Order Date])' },
    { type: 'calc', name: 'Initials', formula: 'UPPER(LEFT(TRIM([Customer]), 1))' },
    { type: 'calc', name: 'Price2', formula: 'ROUND([Unit Price] / 3, 2)' },
  ], {}, { keep: true });
  ok(!f.errors.size && cells(f.table, 'Big')[2] === 'big' && col(f.table, 'Month').v[4] === 2 && cells(f.table, 'Initials')[0] === 'A' && col(f.table, 'Price2').v[0] === 400, 'Formulas: IF, MONTH, UPPER/LEFT/TRIM and ROUND', [...f.errors.values(), cells(f.table, 'Big'), cells(f.table, 'Month')]);
  const bad = runSteps(orders, [{ type: 'calc', name: 'X', formula: '[Unitz] * 2' }], {}, { keep: true });
  ok(bad.errors.size === 1 && /Unitz/.test(bad.errors.get(0)), 'Formulas: a misspelled column name is named in the error', [...bad.errors.values()]);
}

/* ---------- 3. SQL ---------- */
const coffee = SAMPLES.find((s) => s.id === 'coffee').make();
{
  const tables = { 'Coffee shop sales': coffee, coffee_sales: coffee };
  const a = runSql('SELECT Store, SUM(Total) AS Sales, COUNT(*) AS Orders FROM "Coffee shop sales" GROUP BY Store ORDER BY Sales DESC', tables);
  ok(a.n === 4 && a.cols.map((c) => c.name).join() === 'Store,Sales,Orders' && a.cols[1].v[0] >= a.cols[1].v[3], 'SQL: GROUP BY with ORDER BY', a.cols.map((c) => c.name));
  const m = runSql('SELECT YEARMONTH(Time) AS Month, ROUND(SUM(Total), 2) AS Sales FROM coffee_sales GROUP BY YEARMONTH(Time) ORDER BY Month', tables);
  ok(m.n === 24, 'SQL: YEARMONTH() month totals', m.n);
  const hv = runSql('SELECT Product, COUNT(*) AS n FROM coffee_sales GROUP BY Product HAVING COUNT(*) > 3000 ORDER BY n DESC LIMIT 5', tables);
  ok(hv.n >= 1 && hv.n <= 5 && hv.cols[1].v.every((v) => v > 3000), 'SQL: HAVING and LIMIT', hv.n);
  const cs = runSql('SELECT CASE WHEN Total >= 10 THEN \'big\' ELSE \'small\' END AS Size, COUNT(*) AS n FROM coffee_sales WHERE Store = \'Airport\' GROUP BY 1', tables);
  ok(cs.n === 2, 'SQL: CASE, WHERE and GROUP BY 1', cs.n);
  const jn = runSql('SELECT o.Customer, c.Segment FROM orders o LEFT JOIN cust c ON TRIM(o.Customer) = c.Customer', { orders, cust: parseCSV('Customer,Segment\nAlan Turing,Corporate\n', 'c').table });
  ok(jn.n === 6 && jn.cols[1].v.filter(Boolean).length === 1, 'SQL: LEFT JOIN', jn.n);
  let msg = ''; try { runSql('SELECT Nope FROM coffee_sales', tables); } catch (e) { msg = e.message; }
  ok(/Nope/.test(msg), 'SQL: an unknown column is named in the error', msg);
  msg = ''; try { runSql('SELECT Store FROM coffee_sales WHERE Total > (SELECT AVG(Total) FROM coffee_sales)', tables); } catch (e) { msg = e.message; }
  ok(/WITH/.test(msg), 'SQL: a query inside a condition explains how to use WITH instead', msg);
  const w = runSql('WITH avg AS (SELECT AVG(Total) AS a FROM coffee_sales) SELECT COUNT(*) AS n FROM coffee_sales, avg WHERE Total > avg.a', tables);
  ok(w.n === 1 && w.cols[0].v[0] > 1000 && w.cols[0].v[0] < coffee.n, 'SQL: WITH and a join answer “above average” questions', w.cols[0].v[0]);
  const sub = runSql('SELECT * FROM (SELECT Store, SUM(Total) AS s FROM coffee_sales GROUP BY Store) x WHERE s > 0 UNION ALL SELECT \'All\', SUM(Total) FROM coffee_sales', tables);
  ok(sub.n === 5, 'SQL: a query after FROM, and UNION ALL', sub.n);
  msg = ''; try { runSql('DELETE FROM coffee_sales', tables); } catch (e) { msg = e.message; }
  ok(msg.length > 0, 'SQL: only reading queries run', msg);
}

/* ---------- 4. Statistics, charts and questions ---------- */
for (const s of SAMPLES) {
  const t = s.make(); const ins = insights(t);
  ok(ins.length >= 3 && ins.every((i) => i.title && i.text), `Insights: ${s.name} (${ins.length} found)`, ins.map((i) => i.title));
  let bad = '';
  for (const c of s.charts) { try { const m = chartModel(t, c); const tb = modelTable(m); if (!tb.rows.length && c.type !== 'number') bad += `${c.name}: no rows; `; if (!describeModel(m)) bad += `${c.name}: no description; `; } catch (e) { bad += `${c.name}: ${e.message}; `; } }
  ok(!bad, `Charts: every chart in the ${s.name} sample builds, with a table and a description`, bad);
}
{
  const homes = SAMPLES.find((s) => s.id === 'homes').make();
  const kd = keyDrivers(homes, 'Price');
  ok(kd.length >= 3 && /size|sq|area/i.test(kd[0].col), 'Key drivers: home size goes with price the most', kd.slice(0, 3).map((d) => d.col));
  const monthly = groupBy(SAMPLES.find((s) => s.id === 'traffic').make(), { dims: [{ col: 'Date', part: 'month' }], measures: [{ col: 'Visits', agg: 'sum' }] }).groups.map((x) => x.v[0]);
  const fc = forecast(monthly, 6, 12); ok(fc && fc.values.length === 6 && fc.values.every((v) => Number.isFinite(v)), 'Forecast: six months ahead', fc && fc.method);
  const spec = { type: 'line', x: { col: 'Time', part: 'month' }, y: [{ col: 'Total' }], color: { col: 'Store' } };
  const a = chartModel(coffee, spec), b = chartModel(coffee, spec, { filters: [{ col: 'Store', op: 'is', values: ['Airport', 'University'] }] });
  const colorOf = (m, name) => JSON.stringify(m.series.find((x) => x.name === name)?.color);
  ok(colorOf(a, 'Airport') === colorOf(b, 'Airport') && colorOf(a, 'University') === colorOf(b, 'University'), 'Charts: a filter does not repaint the series that stay');
  const fcm = chartModel(coffee, { type: 'line', x: { col: 'Time', part: 'month' }, y: [{ col: 'Total', agg: 'sum' }], trend: 'linear', forecast: 6 });
  ok(fcm.forecast?.future.length === 6 && fcm.forecast.series[0]?.values.length === 6 && fcm.trend?.length === 1 && fcm.trend[0].r2 >= 0, 'Charts: trend line and forecast on a line chart', { forecast: fcm.forecast && Object.keys(fcm.forecast), trend: fcm.trend });
  const top = chartModel(coffee, { type: 'bar', x: { col: 'Product' }, y: [{ col: 'Total', agg: 'sum' }], top: 5 });
  ok(top.cats.filter((c) => c.k !== OTHER).length === 5 && top.cats.length === 6 && top.cats[5].k === OTHER, 'Charts: show the top 5, with the rest added up as “Other”', top.cats.map((c) => c.label));
  ok(suggestChart(coffee, ['Time', 'Total']).type === 'line' && suggestChart(coffee, ['Store', 'Total']).type !== 'line', 'Charts: dates suggest a line, categories suggest bars');
  ok(Object.keys(CHART_TYPES).length >= 15, 'Charts: fifteen chart types', Object.keys(CHART_TYPES).length);
  const Q = { 'sales by month': 'line', 'top 5 products by total': 'bar', 'how many orders': 'kpi', 'share of total by category': null, 'average total by store': null, 'total by store and category': null, 'unit price vs quantity': 'scatter' };
  let qbad = '';
  for (const [q, want] of Object.entries(Q)) { const r = questionToSpec(coffee, q); if (r.error) qbad += `${q}: ${r.error}; `; else if (want && r.spec.type !== want) qbad += `${q}: got ${r.spec.type}; `; else { try { chartModel(coffee, normalizeSpec(coffee, r.spec)); } catch (e) { qbad += `${q}: ${e.message}; `; } } }
  ok(!qbad, 'Questions: plain words become the right chart without AI', qbad);
  ok(exampleQuestions(coffee, 4).length === 4, 'Questions: example questions for a table');
  const ai = readAiSpec(coffee, 'Here it is:\n```json\n{"type":"column","x":{"col":"store"},"y":[{"col":"total","agg":"sum"}]}\n```');
  ok(ai && ai.x.col === 'Store' && ai.y[0].col === 'Total', 'Questions: an AI answer is checked against the real column names', ai);
  ok(readAiSpec(coffee, '{"type":"column","x":{"col":"Nope"},"y":[{"col":"Total"}]}') === null, 'Questions: an AI answer with a made-up column is refused');
}

/* ---------- 4b. Big files and data that repeats in a pattern ---------- */
{
  const n = 300000; const stores = ['Downtown', 'Riverside', 'Airport', 'University'];
  const t = makeTable('pattern', [
    { name: 'Store', type: 'text', v: Array.from({ length: n }, (_, i) => stores[i % 4]) },
    { name: 'Units', type: 'number', v: Array.from({ length: n }, (_, i) => (i % 8 === 0 ? null : i % 4)), fmt: { kind: 'number', dec: 0 } },
  ]);
  const ps = profile(t.cols[0]), pn = profile(t.cols[1]);
  ok(ps.distinct === 4 && ps.top[0].count === n / 4, 'Big tables: column summaries count every row (4 stores that repeat every 4 rows)', ps.top);
  ok(pn.distinct === 4 && pn.missing === n / 8 && pn.min === 0 && pn.max === 3, 'Big tables: number summaries are exact (values, gaps, smallest and largest)', { d: pn.distinct, m: pn.missing, min: pn.min, max: pn.max });
  const mixed = inferColumn('Code', Array.from({ length: 80000 }, (_, i) => (i % 2 ? `A-${i}` : String(i))));
  ok(mixed.type === 'text' && mixed.v[1] === 'A-1', 'Types: numbers and words taking turns are kept as text, not read as numbers with half the values lost', mixed.type);
  ok(readNumber('1.234', ',').v === 1234 && readNumber('1.5', '.').v === 1.5 && readNumber('$4.60').cur === '$', 'Numbers: the quick path still knows decimal commas and currency signs');
  ok(readDate('2026-02-30') == null && readDate('2024-02-29') === Date.UTC(2024, 1, 29) && readDate('2026-03-14 10:30') === Date.UTC(2026, 2, 14, 10, 30), 'Dates: the quick path checks days in the month and reads times');
  const dupT = makeTable('d', [{ name: 'a', type: 'text', v: ['x', 'y', 'x', null, null, 'x'] }, { name: 'b', type: 'number', v: [1, 2, 1, null, null, 2] }]);
  ok(duplicateRows(dupT) === 2, 'Insights: duplicate rows are counted exactly', duplicateRows(dupT));
  const enc = encodeTable(t); const back = decodeTable(enc);
  ok(enc.length < JSON.stringify(t.cols.map((c) => c.v)).length * 0.8 && back.cols[0].v[5] === 'Riverside' && back.cols[1].v[8] === null && back.n === n, 'Saving: repeated text is stored once and reads back the same', enc.length);
  ok(decodeTable(JSON.stringify({ v: 1, name: 'old', cols: [{ name: 'a', type: 'text', v: ['x', null] }] })).cols[0].v[0] === 'x', 'Saving: tables saved by the last version still open');
  const g2 = groupBy(t, { dims: [{ col: 'Store' }, { col: 'Units', bin: false }], measures: [{ agg: 'count' }] });
  ok(g2.groups.length === 5 && g2.groups.reduce((a, x) => a + x.v[0], 0) === n, 'Charts: grouping by two columns finds every pair, with missing values as their own group', g2.groups.map((x) => x.k.join('/') + '=' + x.v[0]));
}

/* ---------- 5. The app in the suite window ---------- */
if (args.includes('--no-ui')) skip('the app window (--no-ui)');
else {
  const req = createRequire(import.meta.url); let chromium = null;
  try { ({ chromium } = req('playwright')); } catch { try { ({ chromium } = req(path.join(execSync('npm root -g').toString().trim(), 'playwright'))); } catch { /* none */ } }
  if (!chromium) skip('the app window (Playwright is not installed)');
  else await uiTests(chromium);
}

console.log(`\n${passed} passed, ${fails} failed${skipped ? `, ${skipped} skipped` : ''}`);
process.exit(fails ? 1 : 0);

async function uiTests(chromium) {
  const shots = args.includes('--shots') ? fs.mkdtempSync(path.join(os.tmpdir(), 'ent-data-shots-')) : null;
  const srv = await startServer({ port: 0, token: 'test', injectToken: true, log: () => { } });
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.stack || e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon|net::ERR_|Failed to load resource|11434|1234/.test(m.text())) errors.push(m.text()); });
  const wait = (ms = 300) => page.waitForTimeout(ms);
  const shot = async (n) => { if (shots) await page.screenshot({ path: path.join(shots, `${n}.png`) }); };
  const count = (sel) => page.locator(sel).count();
  const E = (fn, arg) => page.evaluate(fn, arg);
  const state = () => E(() => { const st = window.__P.data('data'); const b = st.books.find((x) => x.id === st.active); return b ? { title: b.title, tables: b.tables.map((t) => ({ name: t.name, steps: t.steps.length })), views: b.views.map((v) => ({ kind: v.kind, name: v.name || '', type: v.spec?.type, tiles: v.tiles?.length })) } : null; });
  const tool = (name, a) => E(async ([name, a]) => { const t = window.__inst().aiTools().find((x) => x.name === name); return t ? JSON.parse(JSON.stringify(await t.run(a || {}))) : { error: 'no tool ' + name }; }, [name, a]);
  const tab = (text) => page.locator('.dtw-tab', { hasText: text }).first();
  try {
    await page.goto(srv.url + '#data'); await page.waitForSelector('.dt .dts', { timeout: 30000 }); await wait(600);
    await E(async () => {
      const { project } = await import('/src/core/project.js'); const { shell } = await import('/src/core/shell.js'); const { platform } = await import('/src/core/platform.js');
      window.__P = project; window.__inst = () => shell.instance('data'); window.__dl = []; window.__pdf = [];
      platform.download = async (blob, name) => { const text = /csv|json|svg|text/.test(blob.type) || /\.(csv|json|svg)$/.test(name) ? await blob.text() : ''; const head = Array.from(new Uint8Array(await blob.slice(0, 8).arrayBuffer())); window.__dl.push({ name, size: blob.size, type: blob.type, text, head }); return true; };
      platform.savePDF = async (html, name, opts) => { window.__pdf.push({ name, len: html.length, imgs: (html.match(/<img/g) || []).length, opts }); return true; };
    });

    /* Excel files (reading them needs the browser's XML reader) */
    const xl = await E(async (csv) => {
      const io = await import('/src/apps/data/io.js');
      const t = io.parseCSV(csv, 'Orders').table; const blob = await io.toXLSX([t, { ...io.parseCSV('A,B\n1,x\n2,y\n', 'Second').table, name: 'Second' }]);
      const back = await io.readDataFile(new File([blob], 'orders.xlsx'));
      return back.map((b) => ({ name: b.name, n: b.table.n, cols: b.table.cols.map((c) => `${c.name}:${c.type}`), price: b.table.cols.find((c) => c.name === 'Unit Price')?.v[0] }));
    }, messy);
    ok(xl.length === 2 && xl[0].n === 6 && xl[0].price === 1200 && xl[0].cols.includes('Order Date:date') && xl[1].name === 'Second', 'Open: an Excel workbook opens with one table per sheet, numbers and dates', xl);

    /* start screen */
    ok(await count('.dts-sample') === SAMPLES.length, `start screen lists the ${SAMPLES.length} samples`, await count('.dts-sample'));
    await wait(800);
    ok(await count('.dts-sample .dts-thumb img') === SAMPLES.length, 'sample pictures are drawn', await count('.dts-sample .dts-thumb img'));
    await shot('01-start');

    /* a sample opens on its dashboard */
    await page.locator('.dts-sample', { hasText: 'Coffee shop sales' }).click(); await page.waitForSelector('.ddv-tile svg', { timeout: 20000 }); await wait(800);
    let s = await state();
    ok(s && s.tables.length === 1 && s.views.filter((v) => v.kind === 'chart').length === 7 && s.views.some((v) => v.kind === 'dash'), 'Coffee sample: one table, seven charts and a dashboard', s);
    ok(await page.locator('.dtw-tab.on').innerText() === 'Café overview', 'the sample opens on its dashboard', await page.locator('.dtw-tab.on').innerText());
    ok(await count('.ddv-tile') === 7 && await count('.ddv-tile svg') >= 7, 'every dashboard tile draws its chart', await count('.ddv-tile svg'));
    await shot('02-dashboard');
    const kpi = () => page.locator('.ddv-tile', { hasText: 'Total sales' }).locator('.dc-chart svg').first().textContent();
    const before = await kpi();
    // pick a bar: every other tile shows only that product
    await page.locator('.ddv-tile', { hasText: 'Top products' }).locator('svg [style*="cursor: pointer"]').first().click(); await wait(600);
    ok(await count('.ddv-chip.sel') === 1, 'clicking a bar picks it (a chip shows what is picked)', await count('.ddv-chip.sel'));
    const picked = await kpi(); ok(picked !== before, 'the other tiles show only the picked bar', [before, picked]);
    await page.keyboard.press('Escape'); await wait(400);
    ok(await count('.ddv-chip.sel') === 0 && await kpi() === before, 'Escape shows everything again');
    // a dashboard filter
    await page.locator('.ddv-chip', { hasText: 'Store' }).first().click(); await page.waitForSelector('.dfe-list', { timeout: 5000 });
    await page.locator('.dfe-link', { hasText: 'Clear' }).click(); await page.locator('.dfe-item', { hasText: 'Airport' }).locator('input').check();
    await page.locator('.popover .btn', { hasText: 'Apply' }).click(); await wait(600);
    ok(/Airport/.test(await page.locator('.ddv-chip', { hasText: 'Store' }).first().innerText()) && await kpi() !== before, 'a dashboard filter changes every tile', await page.locator('.ddv-chip', { hasText: 'Store' }).first().innerText());
    await page.locator('.ddv-filters .btn', { hasText: 'Clear all' }).click(); await wait(400);
    ok(await kpi() === before, '“Clear all” removes the filters');
    // edit layout: drag a tile
    await page.locator('.ddv-filters .btn', { hasText: 'Edit layout' }).click(); await wait(200);
    ok(await count('.ddv-grid.editing') === 1, 'Edit layout turns on moving and resizing');
    const tileBox = await page.locator('.ddv-tile', { hasText: 'Busy hours' }).boundingBox();
    const head = await page.locator('.ddv-tile', { hasText: 'Busy hours' }).locator('.ddv-th').boundingBox();
    await page.mouse.move(head.x + 40, head.y + head.height / 2); await page.mouse.down(); await page.mouse.move(head.x - 400, head.y - 600, { steps: 8 }); await page.mouse.up(); await wait(500);
    const moved = await page.locator('.ddv-tile', { hasText: 'Busy hours' }).boundingBox();
    ok(Math.abs(moved.y - tileBox.y) > 50 || Math.abs(moved.x - tileBox.x) > 50, 'dragging a tile moves it', [tileBox, moved]);
    const overlaps = await E(() => { const r = [...document.querySelectorAll('.ddv-tile')].map((t) => t.getBoundingClientRect()); let n = 0; for (let i = 0; i < r.length; i++) for (let j = i + 1; j < r.length; j++) { const a = r[i], b = r[j]; if (a.left < b.right - 2 && b.left < a.right - 2 && a.top < b.bottom - 2 && b.top < a.bottom - 2) n++; } return n; });
    ok(overlaps === 0, 'tiles never overlap after a move', overlaps);
    await E(() => window.__inst().undo()); await wait(400);
    const back = await page.locator('.ddv-tile', { hasText: 'Busy hours' }).boundingBox();
    ok(Math.abs(back.y - tileBox.y) < 4 && Math.abs(back.x - tileBox.x) < 4, 'undo puts the tile back', [tileBox, back]);
    await page.locator('.ddv-filters .btn', { hasText: 'Done' }).click(); await wait(200);
    // dashboard export
    await E(() => { window.__dl = []; window.__pdf = []; });
    await page.locator('.dtw-bar .btn', { hasText: 'Export' }).click(); await page.locator('.menu-item', { hasText: 'Picture (PNG)' }).first().click(); await wait(1500);
    let dl = await E(() => window.__dl);
    ok(dl.length === 1 && dl[0].type === 'image/png' && dl[0].size > 20000 && dl[0].head[1] === 0x50, 'dashboard: save as a picture', dl.map((d) => [d.name, d.type, d.size]));
    await page.locator('.dtw-bar .btn', { hasText: 'Export' }).click(); await page.locator('.menu-item', { hasText: 'PDF' }).first().click(); await wait(1500);
    const pdf = await E(() => window.__pdf);
    ok(pdf.length === 1 && pdf[0].imgs >= 1 && pdf[0].opts?.pageSize?.width > pdf[0].opts?.pageSize?.height, 'dashboard: save as a PDF (a wide dashboard on one landscape page)', pdf);

    /* the table */
    await tab('Coffee shop sales').click(); await page.waitForSelector('.dgr-row', { timeout: 10000 }); await wait(500);
    ok(await count('.dgr-hc') === 10 && await count('.dgr-row') > 15, 'the table shows its columns and rows', [await count('.dgr-hc'), await count('.dgr-row')]);
    ok(await E(() => [...document.querySelectorAll('.dgr-hn')].every((n) => n.scrollWidth <= n.clientWidth + 1)), 'column names fit their headers');
    ok(/28,386 rows/.test(await page.locator('.dtv-count').innerText()), 'the row count shows', await page.locator('.dtv-count').innerText());
    await page.locator('.dgr-hc', { hasText: 'Store' }).first().click(); await wait(300);
    ok(await count('.dtv-colbox') === 1 && /Downtown|Airport/.test(await page.locator('.dtv-side').innerText()), 'clicking a column name shows what is in it');
    // filter from the column panel's menu
    await page.locator('.dgr-hc', { hasText: 'Store' }).first().hover(); await page.locator('.dgr-hc', { hasText: 'Store' }).first().locator('.dgr-hm').click();
    await page.locator('.menu-item', { hasText: /^Filter/ }).first().click(); await page.waitForSelector('.dfe-list', { timeout: 5000 });
    await page.locator('.dfe-link', { hasText: 'Clear' }).click(); await page.locator('.dfe-item', { hasText: 'Airport' }).locator('input').check();
    await page.locator('.popover .btn', { hasText: 'Apply' }).click(); await wait(600);
    s = await state(); ok(s.tables[0].steps === 1, 'a filter becomes a step', s.tables[0]);
    const rowsNow = Number((/([\d,]+) rows/.exec(await page.locator('.dtv-count').innerText()) || [])[1]?.replace(/,/g, ''));
    ok(rowsNow > 3000 && rowsNow < 10000, 'the filter keeps only the Airport rows', await page.locator('.dtv-count').innerText());
    ok(await count('.dtv-step') === 2, 'the step shows in the list of steps', await count('.dtv-step'));
    // the dashboard follows the table's steps
    await tab('Café overview').click(); await wait(800);
    ok(await kpi() !== before, 'charts and dashboards use the cleaned-up table');
    await tab('Coffee shop sales').click(); await wait(400);
    // invert the filter
    await E(() => window.__inst().invertSelection()); await wait(400);
    const inv = await page.locator('.dtv-count').innerText();
    ok(/2[0-9],[0-9]{3} rows/.test(inv), 'Invert selection flips the filter to the other stores', inv);
    await E(() => window.__inst().undo()); await wait(200); await E(() => window.__inst().undo()); await wait(400);
    s = await state(); ok(s.tables[0].steps === 0 && /28,386 rows/.test(await page.locator('.dtv-count').innerText()), 'undo removes the steps again');
    await E(() => window.__inst().redo()); await wait(400);
    s = await state(); ok(s.tables[0].steps === 1, 'redo brings the step back');
    await E(() => window.__inst().undo()); await wait(300);
    await shot('03-table');

    /* a chart */
    await tab('Sales by month').click(); await page.waitForSelector('.dcv-stage svg', { timeout: 10000 }); await wait(500);
    ok(await count('.dcv-pill') >= 3, 'the chart builder shows the columns on the chart', await count('.dcv-pill'));
    ok(!/\bnull\b|undefined|NaN/.test(await page.locator('.dcv').innerText()), 'no “null”, “undefined” or “NaN” in the chart builder');
    await page.locator('.dcv-type', { hasText: 'Area' }).click(); await wait(500);
    s = await state(); ok(s.views.find((v) => v.name === 'Sales by month')?.type === 'area', 'choosing a chart type changes the chart', s.views.find((v) => v.name === 'Sales by month'));
    await page.locator('.dcv-card .segmented button', { hasText: 'Table' }).click(); await wait(300);
    ok(await count('.dcv-table tr') > 20, 'every chart has a table of its numbers', await count('.dcv-table tr'));
    await page.locator('.dcv-card .segmented button', { hasText: 'Chart' }).click(); await wait(300);
    // drag a column onto the chart
    const store = page.locator('.dcv-field', { hasText: 'Payment' }).first();
    await store.dragTo(page.locator('.dcv-zone').nth(2)); await wait(500);
    ok(/Payment/.test(await page.locator('.dcv-shelves').innerText()), 'dragging a column onto the chart adds it', await page.locator('.dcv-shelves').innerText());
    await E(() => window.__inst().undo()); await wait(200); await E(() => window.__inst().undo()); await wait(400);
    s = await state(); ok(s.views.find((v) => v.name === 'Sales by month')?.type === 'line', 'undo goes back to the line chart');
    await E(() => { window.__dl = []; });
    await page.locator('.dtw-bar .btn', { hasText: 'Export' }).click(); await page.locator('.menu-item', { hasText: '(SVG)' }).first().click(); await wait(800);
    dl = await E(() => window.__dl);
    ok(dl.length === 1 && /^<svg|^<\?xml/.test(dl[0].text) && dl[0].text.includes('Downtown'), 'chart: save as an SVG picture with its labels', dl.map((d) => [d.name, d.size]));
    await shot('04-chart');

    /* ask in plain words */
    await page.locator('.dtw-ask input').fill('top 5 products by total'); await page.keyboard.press('Enter'); await wait(1200);
    s = await state(); const asked = s.views.at(-1).kind === 'chart' ? s.views.at(-1) : s.views.find((v) => /product/i.test(v.name) && v.type === 'bar' && v.name !== 'Top products');
    ok(s.views.length === 10 && await page.locator('.dtw-tab.on').count() === 1 && /Product/i.test(await page.locator('.dtw-tab.on').innerText()), 'asking a question makes a chart', s.views.map((v) => v.name || v.type));
    await E(() => window.__inst().undo()); await wait(400);
    s = await state(); ok(s.views.length === 9, 'undo removes the asked chart', s.views.length);

    /* insights */
    await page.locator('.dtw-bar .btn', { hasText: 'Insights' }).click(); await page.waitForSelector('.dti-card', { timeout: 15000 }); await wait(800);
    ok(await count('.dti-card') >= 4, 'Insights lists what stands out', await count('.dti-card'));
    ok(await count('.dti-pv img, .dti-pv svg') >= 2, 'insight cards have small charts', await count('.dti-pv img, .dti-pv svg'));
    await page.locator('.dti-card .btn', { hasText: 'Make this chart' }).first().click(); await wait(800);
    s = await state(); ok(s.views.length === 10, '“Make this chart” adds the chart', s.views.length);
    await shot('05-insights');
    await page.locator('.dtw-bar .btn', { hasText: 'Insights' }).click(); await wait(200);

    /* SQL */
    await page.locator('.dtw-tabs [aria-label^="Add a chart"]').click(); await page.locator('.menu-item', { hasText: 'New SQL query' }).click(); await page.waitForSelector('.dsv textarea', { timeout: 5000 });
    await page.locator('.dsv textarea').fill('SELECT Store, SUM(Total) AS Sales\nFROM "Coffee shop sales"\nGROUP BY Store\nORDER BY Sales DESC'); await page.keyboard.press('Control+Enter'); await wait(800);
    ok(/4 rows/.test(await page.locator('.dsv').innerText()) && await count('.dsv .dgr-row') === 4, 'SQL: a query runs and shows its rows', await page.locator('.dsv-status, .dsv').first().innerText().catch(() => ''));
    await page.locator('.dsv .btn', { hasText: 'Save as a table' }).click(); await wait(800);
    s = await state(); ok(s.tables.length === 2, 'SQL: the result can be kept as a new table', s.tables);
    await shot('06-sql');

    /* AI tools (local, no model needed) */
    const schema = await tool('data_schema'); ok(Array.isArray(schema.tables) && schema.tables.length === 2 && schema.charts.length >= 8, 'AI tool data_schema reads the workbook', schema);
    const q = await tool('data_query', { sql: 'SELECT COUNT(*) AS n FROM "Coffee shop sales"' }); ok(q.rows === 1 && q.data?.[0]?.[0] === '28,386', 'AI tool data_query runs SQL', q);
    const qe = await tool('data_query', { sql: 'SELECT Nope FROM "Coffee shop sales"' }); ok(!!qe.error, 'AI tool data_query explains a bad query', qe);
    const ch = await tool('data_chart', { question: 'average unit price by product', table: 'Coffee shop sales' }); ok(ch.ok && /price/i.test(ch.chart), 'AI tool data_chart makes a chart', ch);
    const st1 = await tool('data_step', { table: 'Coffee shop sales', step: { type: 'filter', col: 'Payment', op: 'is', values: ['Card'] } }); ok(st1.ok && st1.rows < 28386, 'AI tool data_step adds a clean-up step', st1);
    const st2 = await tool('data_step', { table: 'Coffee shop sales', step: { type: 'rename', col: 'Nope', to: 'X' } }); s = await state();
    ok(!!st2.error && s.tables[0].steps === 1, 'AI tool data_step refuses a broken step and leaves the table as it was', [st2, s.tables[0]]);
    const ins = await tool('data_insights', { explain: 'Total' }); ok(ins.insights?.length >= 3 && Array.isArray(ins.drivers), 'AI tool data_insights', ins);
    const db = await tool('data_dashboard', { name: 'Overview 2', charts: ['Sales by month', 'Top products', 'Orders'] }); s = await state();
    ok(db.ok && s.views.some((v) => v.kind === 'dash' && v.name === 'Overview 2' && v.tiles === 3), 'AI tool data_dashboard lays out a dashboard', [db, s.views.filter((v) => v.kind === 'dash')]);
    await wait(500);
    ok(await count('.ddv-tile') === 3, 'the new dashboard shows its three charts', await count('.ddv-tile'));

    /* other apps send data in */
    await E(() => window.__inst().receive({ kind: 'table', name: 'From Sheets', rows: [['Item', 'Qty', 'Price'], ['Pens', '12', '1.5'], ['Paper', '3', '4.25']] })); await wait(600);
    s = await state(); ok(s.tables.some((t) => t.name === 'From Sheets'), 'a table sent from Enterprise Spreadsheets becomes a table', s.tables);
    await E(() => window.__inst().receive({ kind: 'text', name: 'Pasted', text: 'City,People\nOslo,709000\nBergen,291000\n' })); await wait(600);
    s = await state(); ok(s.tables.some((t) => t.name === 'Pasted'), 'pasted text becomes a table', s.tables);
    await E(async () => { await window.__inst().acceptFiles([new File(['Day,Visitors\n2026-01-01,10\n2026-01-02,14\n2026-01-03,9\n'], 'visitors.csv', { type: 'text/csv' })]); }); await wait(800);
    s = await state(); ok(s.tables.some((t) => t.name === 'visitors'), 'a dropped CSV file opens as a table', s.tables);
    const targets = await E(() => (window.__inst().sendTargets?.() || []).map((t) => t.app || t.id || t.label));
    ok(targets.length >= 1, 'the open table can be sent to other apps', targets);
    // send the dashboard picture to Presents
    await tab('Café overview').click(); await wait(800);
    const sent = await E(async () => { const { shell } = await import('/src/core/shell.js'); const got = []; const orig = shell.send; shell.send = (app, p) => { got.push({ app, kind: p.kind, type: p.blob?.type, size: p.blob?.size }); }; const ts = window.__inst().sendTargets(); const t = ts.find((x) => /present/i.test(x.app || x.label || '')); if (t) await t.run?.(); shell.send = orig; return got; });
    ok(sent.length === 1 && sent[0].kind === 'image' && sent[0].type === 'image/png', 'the dashboard can be sent to Presents as a picture', sent);

    /* themes and a small window */
    await E(async () => { const { settings } = await import('/src/core/settings.js'); settings.set('theme', 'light'); }); await wait(800);
    ok(await count('.ddv-tile svg') >= 7, 'switching to the light theme redraws the charts');
    await shot('07-light');
    await page.setViewportSize({ width: 1024, height: 680 }); await wait(800);
    const overflow = await E(() => { const bar = document.querySelector('.dtw-bar'); return bar.scrollWidth - bar.clientWidth; });
    ok(overflow <= 1, 'the top bar fits a small window', overflow);
    await tab('Sales by month').click(); await wait(600);
    ok(await E(() => document.querySelector('.dcv').scrollWidth <= document.querySelector('.dcv').clientWidth + 1), 'the chart builder fits a small window');
    await shot('08-small');
    await page.setViewportSize({ width: 1440, height: 900 }); await wait(300);

    /* saved and opened again */
    await E(async () => { await window.__P.save?.(); }); await wait(500);
    await page.reload(); await page.waitForSelector('.dt', { timeout: 30000 }); await wait(1500);
    await E(async () => { const { project } = await import('/src/core/project.js'); const { shell } = await import('/src/core/shell.js'); window.__P = project; window.__inst = () => shell.instance('data'); });
    const reopened = await E(() => document.querySelector('.dtw-tab.on')?.textContent || (document.querySelector('.dts-book') ? 'start' : ''));
    ok(reopened.length > 0, 'after a restart the workbook is still there', reopened);
    if (reopened === 'start') { await page.locator('.dts-book').first().click(); await wait(1200); }
    s = await state();
    ok(s && s.tables.length === 5 && s.views.length >= 15, 'every table, chart and dashboard was saved', s && { tables: s.tables.map((t) => t.name), views: s.views.length });
    await tab('Coffee shop sales').click(); await page.waitForSelector('.dgr-row', { timeout: 15000 }); await wait(400);
    ok(/rows/.test(await page.locator('.dtv-count').innerText()), 'the saved table opens with its data', await page.locator('.dtv-count').innerText());

    ok(!errors.length, 'no errors in the console', errors.slice(0, 8).join('\n'));
  } catch (e) {
    ok(false, 'the app window test ran to the end', e.stack || e.message);
    await shot('99-failed').catch(() => { });
    if (errors.length) console.log(errors.slice(0, 8).join('\n'));
  } finally {
    await browser.close(); await srv.close?.();
    if (shots) console.log(`screenshots: ${shots}`);
  }
}
