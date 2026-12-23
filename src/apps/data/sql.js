// SQL for Enterprise Data. Queries run on the tables of the analysis (after their clean-up steps):
//   SELECT Store, SUM(Total) AS Sales FROM "Coffee sales" WHERE Category = 'Coffee'
//   GROUP BY Store HAVING SUM(Total) > 1000 ORDER BY Sales DESC LIMIT 10
// Supported: SELECT [DISTINCT], *, expressions with AS, FROM with [INNER|LEFT|RIGHT|FULL|CROSS] JOIN … ON/USING,
// subqueries in FROM, WITH, WHERE, GROUP BY (names, aliases or positions), HAVING, ORDER BY (… NULLS FIRST/LAST),
// LIMIT/OFFSET, UNION [ALL], CASE, CAST, IN, BETWEEN, LIKE, IS NULL and every formula function.
import { tokenize, parser, compile, aggregateValues, AGGS, FormulaError } from './expr.js';
import { makeTable, guessRole } from './table.js';

export class SqlError extends Error { constructor(msg, pos) { super(msg); this.pos = pos; } }
const CLAUSE = new Set(['SELECT', 'FROM', 'WHERE', 'GROUP', 'BY', 'HAVING', 'ORDER', 'LIMIT', 'OFFSET', 'JOIN', 'INNER', 'LEFT', 'RIGHT', 'FULL', 'OUTER', 'CROSS', 'ON', 'USING', 'UNION', 'ALL', 'WITH', 'ASC', 'DESC', 'NULLS', 'FIRST', 'LAST', 'AS', 'DISTINCT', 'WHEN', 'THEN', 'ELSE', 'END', 'AND', 'OR', 'NOT', 'IS', 'IN', 'LIKE', 'BETWEEN', 'EXCEPT', 'INTERSECT']);
const STARTERS = new Set(['FROM', 'WHERE', 'GROUP', 'HAVING', 'ORDER', 'LIMIT', 'UNION', 'OFFSET']);
const isAggCall = (n) => n.k === 'call' && AGGS[n.fn] && (!(n.fn === 'MIN' || n.fn === 'MAX') || n.args.length === 1 || n.star);
function hasAgg(n) {
  if (!n || typeof n !== 'object') return false;
  if (n.k === 'call' && isAggCall(n)) return true;
  for (const v of Object.values(n)) {
    if (Array.isArray(v)) { for (const x of v) if (Array.isArray(x) ? x.some(hasAgg) : hasAgg(x)) return true; }
    else if (v && typeof v === 'object' && hasAgg(v)) return true;
  }
  return false;
}

/* ------------------------------------------------------------------- parse */
export function parseSql(src) {
  const toks = tokenize(String(src || ''), true);
  const P = parser(toks, true);
  const word = (w, k = 0) => { const t = P.peek(k); return (t.t === 'id' && !t.quoted && t.v.toUpperCase() === w) || (t.t === 'kw' && t.v === w); };
  const eatWord = (w) => { if (word(w)) { P.next(); return true; } return false; };
  const needWord = (w, what) => { if (!eatWord(w)) { const t = P.peek(); throw new SqlError(`Expected ${what || w} ${t.t === 'eof' ? 'at the end' : `before “${t.v}”`}.`, t.pos); } };
  const text = (a, b) => src.slice(a, b).trim();
  const ident = (what) => { const t = P.next(); if (t.t !== 'id') throw new SqlError(`Expected ${what} ${t.t === 'eof' ? 'at the end' : `before “${t.v}”`}.`, t.pos); return t.v; };
  const aliasNext = () => { const t = P.peek(); return t.t === 'id' && (t.quoted || !CLAUSE.has(t.v.toUpperCase())); };

  function query() {
    const ctes = [];
    if (eatWord('WITH')) { do { const name = ident('a name after WITH'); needWord('AS', 'AS'); P.expect('('); const q = query(); P.expect(')'); ctes.push({ name, q }); } while (P.eat(',')); }
    const parts = [{ sel: select() }];
    while (word('UNION')) { P.next(); const all = eatWord('ALL'); parts.push({ sel: select(), all }); }
    // ORDER BY / LIMIT after a UNION apply to the whole result
    let order = null, limit = null, offset = null;
    if (parts.length > 1) { ({ order, limit, offset } = tail()); }
    return { ctes, parts, order, limit, offset };
  }
  function tail() {
    let order = null, limit = null, offset = null;
    if (word('ORDER')) { P.next(); needWord('BY', 'BY after ORDER'); order = []; do { const a = P.peek().pos; const e = P.expr(); const desc = eatWord('DESC') ? true : (eatWord('ASC'), false); let nulls = null; if (eatWord('NULLS')) { nulls = eatWord('FIRST') ? 'first' : (needWord('LAST', 'FIRST or LAST'), 'last'); } order.push({ e, desc, nulls, text: text(a, P.peek().pos) }); } while (P.eat(',')); }
    if (eatWord('LIMIT')) { const t = P.next(); if (t.t !== 'num') throw new SqlError('LIMIT needs a number.', t.pos); limit = t.v; if (P.eat(',')) { const t2 = P.next(); offset = limit; limit = t2.v; } }
    if (eatWord('OFFSET')) { const t = P.next(); if (t.t !== 'num') throw new SqlError('OFFSET needs a number.', t.pos); offset = t.v; }
    return { order, limit, offset };
  }
  function source() {
    if (P.isOp('(')) { P.next(); const q = query(); P.expect(')', '“)”'); eatWord('AS'); const alias = aliasNext() ? ident('a name') : 'subquery'; return { q, alias }; }
    const start = P.peek().pos; const name = ident('a table name'); void start;
    eatWord('AS'); const alias = aliasNext() ? ident('a name') : name;
    return { name, alias };
  }
  function select() {
    needWord('SELECT', 'SELECT');
    const distinct = eatWord('DISTINCT'); eatWord('ALL');
    const items = [];
    do {
      const a = P.peek().pos;
      { const t = P.peek(); if (t.t === 'id' && !t.quoted && STARTERS.has(t.v.toUpperCase())) throw new SqlError(`Expected a column before “${t.v}”. Is there an extra comma?`, t.pos); if (t.t === 'eof') throw new SqlError('The SELECT list ends too soon.', t.pos); }
      if (P.isOp('*')) { P.next(); items.push({ star: true }); continue; }
      const e = P.expr();
      if (e.k === 'star') { items.push({ star: true, q: e.q }); continue; }
      const b = P.peek().pos; let alias = null;
      if (eatWord('AS')) alias = ident('a name after AS'); else if (aliasNext()) alias = ident('a name');
      items.push({ e, alias, text: text(a, b) });
    } while (P.eat(','));
    let from = null; const joins = [];
    if (eatWord('FROM')) {
      from = source();
      for (;;) {
        if (P.eat(',')) { joins.push({ kind: 'cross', src: source() }); continue; }
        let kind = null;
        if (word('JOIN')) kind = 'inner';
        else if (word('INNER') && word('JOIN', 1)) { P.next(); kind = 'inner'; }
        else if ((word('LEFT') || word('RIGHT') || word('FULL')) && (word('JOIN', 1) || (word('OUTER', 1) && word('JOIN', 2)))) { kind = P.next().v.toLowerCase(); eatWord('OUTER'); }
        else if (word('CROSS') && word('JOIN', 1)) { P.next(); kind = 'cross'; }
        if (!kind) break;
        needWord('JOIN', 'JOIN'); const src2 = source(); let on = null, using = null;
        if (eatWord('ON')) on = P.expr(); else if (eatWord('USING')) { P.expect('('); using = [ident('a column')]; while (P.eat(',')) using.push(ident('a column')); P.expect(')'); }
        else if (kind !== 'cross') throw new SqlError('A JOIN needs ON … (how the rows match) or USING (column).', P.peek().pos);
        joins.push({ kind, src: src2, on, using });
      }
    }
    const where = eatWord('WHERE') ? P.expr() : null;
    let group = null; if (word('GROUP')) { P.next(); needWord('BY', 'BY after GROUP'); group = [P.expr()]; while (P.eat(',')) group.push(P.expr()); }
    const having = eatWord('HAVING') ? P.expr() : null;
    const { order, limit, offset } = word('UNION') ? { order: null, limit: null, offset: null } : tail();
    return { distinct, items, from, joins, where, group, having, order, limit, offset };
  }
  const q = query();
  P.eat(';');
  const t = P.peek(); if (t.t !== 'eof') throw new SqlError(`“${t.v}” is not expected here.`, t.pos);
  return q;
}

/* ---------------------------------------------------------------- run */
/**
 * Runs a query. tables: { name → table } (names are matched without caring about case). Returns a table.
 */
export function runSql(src, tables, { maxRows = 1_000_000, now } = {}) {
  let ast; try { ast = parseSql(src); } catch (e) {
    if (!(e instanceof SqlError || e instanceof FormulaError)) throw e;
    const inner = innerSelect(String(src || ''));
    if (inner >= 0) throw new SqlError('A query inside a condition, like “> (SELECT AVG(…) …)”, is not supported. Work it out first with WITH, then JOIN it, for example: WITH avg AS (SELECT AVG(Total) AS a FROM sales) SELECT * FROM sales, avg WHERE Total > avg.a', inner);
    throw new SqlError(e.message, e.pos);
  }
  const named = new Map(Object.entries(tables).map(([k, v]) => [k.toLowerCase(), v]));
  try { return runQuery(ast, named, { maxRows, now, names: Object.keys(tables) }); }
  catch (e) { if (e instanceof SqlError) throw e; if (e instanceof FormulaError) throw new SqlError(e.message, e.pos); throw e; }
}
// Where a SELECT in brackets is used as a value (after =, >, IN, AND…) rather than as a table (after FROM, JOIN, AS, UNION); -1 if nowhere.
function innerSelect(src) {
  const plain = src.replace(/'(?:[^']|'')*'|"(?:[^"]|"")*"/g, (m) => ' '.repeat(m.length));
  for (const m of plain.matchAll(/\(\s*SELECT\b/gi)) {
    const before = plain.slice(0, m.index).trimEnd();
    if (!before || /(?:\bFROM|\bJOIN|\bAS|\bUNION(?:\s+ALL)?|\(|,\s*\w+\s+AS)$/i.test(before) || /\bFROM\s*(?:\([^()]*\)\s*\w*\s*,\s*)+$/i.test(before)) continue;
    return m.index;
  }
  return -1;
}
function runQuery(q, named, opt) {
  const scope = new Map(named);
  for (const c of q.ctes) scope.set(c.name.toLowerCase(), runQuery(c.q, scope, opt));
  const results = q.parts.map((p) => runSelect(p.sel, scope, opt));
  if (results.length === 1) return results[0].table;
  // UNION
  const width = results[0].table.cols.length;
  for (const r of results) if (r.table.cols.length !== width) throw new SqlError(`Every SELECT in a UNION needs the same number of columns (${width}).`);
  let rows = []; for (const r of results) rows = rows.concat(r.rows);
  if (q.parts.slice(1).some((p) => !p.all)) { const seen = new Set(); rows = rows.filter((row) => { const k = JSON.stringify(row); if (seen.has(k)) return false; seen.add(k); return true; }); }
  const cols = results[0].table.cols.map((c) => ({ ...c }));
  if (q.order) {
    const keyFns = q.order.map((o) => { const e = o.e; let idx = -1; if (e.k === 'num') idx = e.v - 1; else if (e.k === 'col') idx = cols.findIndex((c) => c.name.toLowerCase() === e.name.toLowerCase()); if (idx < 0 || idx >= cols.length) throw new SqlError('After a UNION, ORDER BY must name a result column or its position.'); return { idx, desc: o.desc, nulls: o.nulls }; });
    rows.sort((a, b) => cmpRows(a, b, keyFns));
  }
  const off = q.offset || 0; if (q.limit != null || off) rows = rows.slice(off, q.limit != null ? off + q.limit : undefined);
  return toTable(cols, rows);
}
function cmpRows(a, b, keys) {
  for (const k of keys) {
    const x = a[k.idx], y = b[k.idx];
    if (x == null || y == null) { if (x == null && y == null) continue; const nullsFirst = k.nulls ? k.nulls === 'first' : k.desc; return (x == null ? -1 : 1) * (nullsFirst ? 1 : -1); }
    const c = typeof x === 'string' || typeof y === 'string' ? String(x).localeCompare(String(y), undefined, { numeric: true }) : x < y ? -1 : x > y ? 1 : 0;
    if (c) return k.desc ? -c : c;
  }
  return 0;
}
const tableNamesOf = (names) => names.map((k) => `“${k}”`).join(', ');
function relationOf(src, scope, opt) {
  let t;
  if (src.q) t = runQuery(src.q, scope, opt);
  else { t = scope.get(src.name.toLowerCase()) || scope.get(src.name.toLowerCase().replace(/_/g, ' ')); if (!t) throw new SqlError(`There is no table called “${src.name}”. The tables are ${tableNamesOf(opt.names || [...scope.keys()])}. Put names with spaces in double quotes: "Coffee sales".`); }
  const cols = t.cols.map((c) => ({ name: c.name, q: src.alias, type: c.type, fmt: c.fmt, order: c.order, role: c.role }));
  const rows = new Array(t.n); for (let r = 0; r < t.n; r++) { const row = new Array(cols.length); for (let j = 0; j < cols.length; j++) row[j] = t.cols[j].v[r]; rows[r] = row; }
  return { cols, rows };
}
function resolver(cols) {
  return (name, q) => {
    const low = String(name).toLowerCase(); const ql = q ? String(q).toLowerCase() : null;
    const hits = []; cols.forEach((c, i) => { if (c.name.toLowerCase() === low && (!ql || String(c.q).toLowerCase() === ql)) hits.push(i); });
    if (!hits.length && !ql) { const sq = (s) => s.toLowerCase().replace(/[\s_-]+/g, ''); cols.forEach((c, i) => { if (sq(c.name) === sq(String(name))) hits.push(i); }); }
    if (!hits.length) throw new SqlError(`There is no column called “${q ? q + '.' : ''}${name}”.${cols.length ? ` Columns: ${[...new Set(cols.map((c) => c.name))].slice(0, 12).join(', ')}${cols.length > 12 ? '…' : ''}.` : ''}`);
    if (hits.length > 1 && !ql) { const qs = [...new Set(hits.map((i) => cols[i].q))]; if (qs.length > 1) throw new SqlError(`“${name}” is in more than one table. Write ${qs.map((x) => `${quoteId(x)}.${quoteId(name)}`).join(' or ')}.`); }
    return hits[0];
  };
}
function join(L, R, j, opt) {
  const cols = [...L.cols, ...R.cols]; const resolve = resolver(cols);
  const nl = L.cols.length, nr = R.cols.length; const out = [];
  const nullL = new Array(nl).fill(null), nullR = new Array(nr).fill(null);
  if (j.kind === 'cross') { for (const a of L.rows) for (const b of R.rows) { out.push(a.concat(b)); if (out.length > opt.maxRows) throw new SqlError('This join makes too many rows. Add a condition with ON.'); } return { cols, rows: out }; }
  // find column = column pairs for a fast hash join
  const pairs = [];
  if (j.using) for (const name of j.using) pairs.push([resolver(L.cols)(name), resolver(R.cols)(name)]);
  let rest = null;
  if (j.on) {
    const conj = []; const walk = (n) => { if (n.k === 'bin' && n.op === 'and') { walk(n.a); walk(n.b); } else conj.push(n); }; walk(j.on);
    const leftovers = [];
    for (const c of conj) {
      if (c.k === 'bin' && c.op === '=' && c.a.k === 'col' && c.b.k === 'col') {
        let a, b; try { a = resolve(c.a.name, c.a.q); b = resolve(c.b.name, c.b.q); } catch { leftovers.push(c); continue; }
        if (a < nl && b >= nl) { pairs.push([a, b - nl]); continue; } if (b < nl && a >= nl) { pairs.push([b, a - nl]); continue; }
      }
      leftovers.push(c);
    }
    if (leftovers.length) { const cond = leftovers.reduce((x, y) => ({ k: 'bin', op: 'and', a: x, b: y })); rest = compile(cond, { sql: true, col: (name, q) => { const i = resolve(name, q); return { name, type: cols[i].type, get: (row) => row[i] }; }, now: opt.now }).fn; }
  }
  const key = (row, idx) => { if (idx.length === 1) { const v = row[idx[0]]; return v == null ? null : typeof v === 'string' ? 's' + v : 'n' + v; } const parts = idx.map((i) => row[i]); return parts.some((v) => v == null) ? null : JSON.stringify(parts); };
  const usedR = new Set();
  if (pairs.length) {
    const li = pairs.map((p) => p[0]), ri = pairs.map((p) => p[1]);
    const map = new Map(); R.rows.forEach((row, i) => { const k = key(row, ri); if (k == null) return; let a = map.get(k); if (!a) map.set(k, (a = [])); a.push(i); });
    for (const a of L.rows) {
      const k = key(a, li); const hits = k == null ? null : map.get(k); let matched = false;
      if (hits) for (const i of hits) { const row = a.concat(R.rows[i]); if (rest && !truthyVal(rest(row))) continue; out.push(row); usedR.add(i); matched = true; if (out.length > opt.maxRows) throw new SqlError('This join makes too many rows.'); }
      if (!matched && (j.kind === 'left' || j.kind === 'full')) out.push(a.concat(nullR));
    }
  } else {
    if (L.rows.length * R.rows.length > 25_000_000) throw new SqlError('This join compares too many rows. Match columns with = in ON (like a.id = b.id) so it can run fast.');
    for (const a of L.rows) { let matched = false; R.rows.forEach((b, i) => { const row = a.concat(b); if (rest && !truthyVal(rest(row))) return; out.push(row); usedR.add(i); matched = true; }); if (!matched && (j.kind === 'left' || j.kind === 'full')) out.push(a.concat(nullR)); }
  }
  if (j.kind === 'right' || j.kind === 'full') R.rows.forEach((b, i) => { if (!usedR.has(i)) out.push(nullL.concat(b)); });
  return { cols, rows: out };
}
const quoteId = (x) => (/^[A-Za-z_]\w*$/.test(x) ? x : `"${String(x).replace(/"/g, '""')}"`);
const truthyVal = (v) => v != null && v !== false && v !== 0 && v !== '';

function runSelect(s, scope, opt) {
  // FROM and JOINs
  let rel = s.from ? relationOf(s.from, scope, opt) : { cols: [], rows: [[]] };
  for (const j of s.joins) rel = join(rel, relationOf(j.src, scope, opt), j, opt);
  const resolve = resolver(rel.cols);
  const rowEnv = { sql: true, now: opt.now, col: (name, q) => { const i = resolve(name, q); return { name: rel.cols[i].name, type: rel.cols[i].type, get: (row) => row[i] }; } };
  // WHERE
  let rows = rel.rows;
  if (s.where) {
    if (hasAgg(s.where)) throw new SqlError('WHERE cannot use SUM, COUNT and the like. Use HAVING for conditions on totals.');
    const f = compile(s.where, rowEnv).fn; rows = rows.filter((r) => truthyVal(f(r)));
  }
  // expand SELECT *
  const items = [];
  for (const it of s.items) {
    if (it.star) { rel.cols.forEach((c, i) => { if (!it.q || String(c.q).toLowerCase() === it.q.toLowerCase()) items.push({ e: { k: 'idx', i }, alias: c.name, text: c.name, col: c }); }); if (it.q && !rel.cols.some((c) => String(c.q).toLowerCase() === it.q.toLowerCase())) throw new SqlError(`There is no table called “${it.q}” in FROM.`); }
    else items.push(it);
  }
  const aliasMap = new Map(items.filter((it) => it.alias).map((it) => [it.alias.toLowerCase(), it]));
  const aggregate = !!s.group || items.some((it) => it.e && hasAgg(it.e)) || (s.having && hasAgg(s.having));
  const compileIn = (e, env) => (e.k === 'idx' ? { fn: env === rowEnv ? (row) => row[e.i] : (g) => (g.first ? g.first[e.i] : null), type: rel.cols[e.i].type } : compile(e, env));
  let srcs; let env;
  if (aggregate) {
    // GROUP BY: names, select aliases or positions
    const groupExprs = (s.group || []).map((g) => {
      if (g.k === 'num') { const it = items[g.v - 1]; if (!it) throw new SqlError(`GROUP BY ${g.v}: there is no column ${g.v} in SELECT.`); return it.e; }
      if (g.k === 'col' && !g.q) { try { resolve(g.name); return g; } catch { const it = aliasMap.get(g.name.toLowerCase()); if (it) return it.e; throw new SqlError(`GROUP BY: there is no column called “${g.name}”.`); } }
      return g;
    });
    const keyFns = groupExprs.map((g) => compileIn(g, rowEnv).fn);
    const groupKeys = groupExprs.map((g) => JSON.stringify(strip(g)));
    const groupCols = new Set(groupExprs.filter((g) => g.k === 'col').map((g) => safeResolve(resolve, g)));
    const checkGrouped = (e) => {
      if (!e || typeof e !== 'object') return;
      if (groupKeys.includes(JSON.stringify(strip(e)))) return;
      if (e.k === 'col') { if (!groupCols.has(safeResolve(resolve, e))) throw new SqlError(`“${e.name}” needs to be in GROUP BY, or inside a total such as COUNT(…), SUM(…) or MAX(…).`); return; }
      if (e.k === 'idx') { if (!groupCols.has(e.i)) throw new SqlError(`SELECT * cannot be used with totals. Name the columns and put them in GROUP BY.`); return; }
      if (e.k === 'call' && isAggCall(e)) return;
      for (const v of Object.values(e)) { if (Array.isArray(v)) v.forEach((x) => (Array.isArray(x) ? x.forEach(checkGrouped) : checkGrouped(x))); else if (v && typeof v === 'object') checkGrouped(v); }
    };
    for (const it of items) checkGrouped(it.e);
    const map = new Map(); const groups = [];
    for (const r of rows) { const k = keyFns.length === 1 ? keyStr(keyFns[0](r)) : JSON.stringify(keyFns.map((f) => f(r))); let g = map.get(k); if (!g) { g = { rows: [], first: r }; map.set(k, g); groups.push(g); } g.rows.push(r); }
    if (!groupExprs.length && !groups.length) groups.push({ rows: [], first: null });
    env = {
      sql: true, now: opt.now,
      col: (name, q) => { const i = resolve(name, q); return { name: rel.cols[i].name, type: rel.cols[i].type, get: (g) => (g.first ? g.first[i] : null) }; },
      agg: (n, fn, C) => {
        if (n.star || (!n.args.length && fn === 'count')) return { f: (g) => g.rows.length, t: 'number' };
        const inner = compile(n.args[0], rowEnv); const extra = n.args[1] ? compile(n.args[1], rowEnv).fn(null) : undefined; void C;
        const f = inner.fn; const useFn = n.distinct && fn === 'count' ? 'countd' : fn;
        const t = ['count', 'countd', 'sum', 'avg', 'median', 'stdev', 'var', 'pct'].includes(useFn) ? 'number' : useFn === 'concat' ? 'text' : inner.type;
        return { f: (g) => { let vals = g.rows.map(f); if (n.distinct && useFn !== 'countd') vals = [...new Set(vals)]; return aggregateValues(useFn, vals, extra); }, t };
      },
    };
    srcs = groups;
    if (s.having) { const hf = compileHaving(s.having, env, aliasMap); srcs = srcs.filter((g) => truthyVal(hf(g))); }
  } else { env = rowEnv; srcs = rows; }
  // SELECT
  const compiled = items.map((it) => { try { return compileIn(it.e, env); } catch (e) { if (aggregate && e instanceof SqlError && /no column/.test(e.message)) throw e; throw e; } });
  const meta = (e) => {
    if (!e) return {};
    if (e.k === 'idx') return rel.cols[e.i];
    if (e.k === 'col') { const i = safeResolve(resolve, e); return i >= 0 ? rel.cols[i] : {}; }
    if (e.k === 'call') {
      const fn = e.fn;
      if (['YEAR', 'MONTH', 'DAY', 'QUARTER', 'WEEK', 'WEEKDAY', 'HOUR', 'MINUTE', 'ISOWEEK'].includes(fn)) return { role: 'dim', fmt: { kind: 'number', dec: 0 } };
      if (fn === 'COUNT' || fn === 'COUNTD' || fn === 'ROWNUMBER' || fn === 'RANK') return { fmt: { kind: 'number', dec: 0 } };
      if (['SUM', 'MIN', 'MAX', 'FIRST', 'LAST', 'MEDIAN', 'MODE', 'PERCENTILE', 'RUNNINGSUM', 'CUMSUM', 'PREVIOUS', 'LAG', 'NEXT', 'LEAD', 'MOVINGAVG', 'RUNNINGAVG', 'ABS', 'COALESCE', 'IFNULL', 'NVL'].includes(fn) && e.args[0]) { const m = meta(e.args[0]); return { fmt: m.fmt, order: m.order }; }
      if (['AVG', 'AVERAGE', 'MEAN', 'STDEV', 'VAR'].includes(fn) && e.args[0]) { const m = meta(e.args[0]); return { fmt: m.fmt ? { ...m.fmt, dec: Math.max(m.fmt.dec ?? 0, m.fmt.kind === 'percent' ? 1 : 2) } : { kind: 'number', dec: 2 } }; }
      if (['ROUND', 'ROUNDUP', 'ROUNDDOWN', 'FLOOR', 'CEILING', 'TRUNC'].includes(fn) && e.args[0]) { const m = meta(e.args[0]); const d = e.args[1]?.k === 'num' ? Math.max(0, e.args[1].v) : 0; return { fmt: m.fmt && m.fmt.kind !== 'date' && m.fmt.kind !== 'datetime' ? { ...m.fmt, dec: d } : { kind: 'number', dec: d } }; }
      if (fn === 'PERCENTOFTOTAL' || fn === 'PCTCHANGE') return { fmt: { kind: 'percent', dec: 1 } };
    }
    if (e.k === 'bin' && (e.op === '+' || e.op === '-')) { const a = meta(e.a), b = meta(e.b); if (a.fmt?.kind === 'currency' || b.fmt?.kind === 'currency') return { fmt: a.fmt?.kind === 'currency' ? a.fmt : b.fmt }; return {}; }
    if (e.k === 'bin' && e.op === '*') { const a = meta(e.a), b = meta(e.b); const cur = a.fmt?.kind === 'currency' ? a.fmt : b.fmt?.kind === 'currency' ? b.fmt : null; return cur ? { fmt: cur } : {}; }
    return {};
  };
  const outCols = items.map((it, j) => {
    const base = it.col || meta(it.e);
    return { name: it.alias || (it.e?.k === 'col' ? it.e.name : it.text || `Column ${j + 1}`), type: compiled[j].type || 'text', fmt: base?.fmt, order: base?.order, role: base?.role };
  });
  dedupeNames(outCols);
  let out = srcs.map((src) => ({ src, row: compiled.map((c) => c.fn(src)) }));
  if (s.distinct) { const seen = new Set(); out = out.filter((o) => { const k = JSON.stringify(o.row); if (seen.has(k)) return false; seen.add(k); return true; }); }
  if (s.order) {
    const keys = s.order.map((o) => {
      const e = o.e;
      if (e.k === 'num') { const idx = e.v - 1; if (idx < 0 || idx >= outCols.length) throw new SqlError(`ORDER BY ${e.v}: there is no column ${e.v} in SELECT.`); return { get: (x) => x.row[idx], desc: o.desc, nulls: o.nulls }; }
      if (e.k === 'col' && !e.q) { const idx = outCols.findIndex((c) => c.name.toLowerCase() === e.name.toLowerCase()); if (idx >= 0) return { get: (x) => x.row[idx], desc: o.desc, nulls: o.nulls }; }
      const f = (aggregate ? compileHaving(e, env, aliasMap) : compile(e, env).fn); return { get: (x) => f(x.src), desc: o.desc, nulls: o.nulls };
    });
    const vals = out.map((x) => keys.map((k) => k.get(x)));
    const idx = out.map((_, i) => i).sort((a, b) => cmpRows(vals[a], vals[b], keys.map((k, i) => ({ idx: i, desc: k.desc, nulls: k.nulls }))) || a - b);
    out = idx.map((i) => out[i]);
  }
  const off = s.offset || 0; if (s.limit != null || off) out = out.slice(off, s.limit != null ? off + s.limit : undefined);
  const rowsOut = out.map((o) => o.row);
  return { table: toTable(outCols, rowsOut), rows: rowsOut };
}
const strip = (n) => { if (!n || typeof n !== 'object') return n; if (Array.isArray(n)) return n.map(strip); const o = {}; for (const [k, v] of Object.entries(n)) if (k !== 'pos') o[k] = strip(v); if (o.k === 'col') { o.name = String(o.name).toLowerCase(); if (o.q) o.q = String(o.q).toLowerCase(); } return o; };
const keyStr = (v) => (v == null ? '\u0000' : typeof v === 'string' ? 's' + v : 'n' + v);
const safeResolve = (resolve, e) => { try { return resolve(e.name, e.q); } catch { return -1; } };
function compileHaving(e, env, aliasMap) {
  // HAVING and ORDER BY may name a select alias: Sales > 100
  const sub = (n) => { if (!n || typeof n !== 'object') return n; if (n.k === 'col' && !n.q && aliasMap.has(n.name.toLowerCase())) { try { env.col(n.name); return n; } catch { return aliasMap.get(n.name.toLowerCase()).e; } } const o = Array.isArray(n) ? [] : {}; for (const [k, v] of Object.entries(n)) o[k] = Array.isArray(v) ? v.map((x) => (Array.isArray(x) ? x.map(sub) : sub(x))) : v && typeof v === 'object' ? sub(v) : v; return o; };
  return compile(sub(e), env).fn;
}
function dedupeNames(cols) { const seen = new Map(); for (const c of cols) { const k = c.name.toLowerCase(); const n = seen.get(k) || 0; seen.set(k, n + 1); if (n) c.name = `${c.name} ${n + 1}`; } }
function toTable(cols, rows) {
  const out = cols.map((c, j) => {
    const v = rows.map((r) => r[j]);
    let type = c.type;
    if (!type || type === 'any') { const s = v.find((x) => x != null); type = typeof s === 'number' ? 'number' : typeof s === 'boolean' ? 'bool' : 'text'; }
    if (type === 'text') for (let i = 0; i < v.length; i++) if (v[i] != null && typeof v[i] !== 'string') v[i] = String(v[i]);
    const col = { name: c.name, type, v, fmt: c.fmt || (type === 'number' ? { kind: 'number', dec: v.some((x) => typeof x === 'number' && !Number.isInteger(x)) ? 2 : 0 } : type === 'date' ? { kind: 'date' } : undefined), order: c.order };
    col.role = c.role && type === 'number' ? c.role : guessRole(col);
    if (col.fmt && type !== 'number' && type !== 'date') delete col.fmt;
    if (type === 'date' && col.fmt && col.fmt.kind !== 'date' && col.fmt.kind !== 'datetime') col.fmt = { kind: 'date' };
    return col;
  });
  return makeTable('Query', out);
}
export const SQL_KEYWORDS = ['SELECT', 'DISTINCT', 'FROM', 'WHERE', 'GROUP BY', 'HAVING', 'ORDER BY', 'ASC', 'DESC', 'LIMIT', 'OFFSET', 'JOIN', 'LEFT JOIN', 'RIGHT JOIN', 'FULL JOIN', 'INNER JOIN', 'CROSS JOIN', 'ON', 'USING', 'UNION', 'UNION ALL', 'WITH', 'AS', 'AND', 'OR', 'NOT', 'IN', 'BETWEEN', 'LIKE', 'IS NULL', 'IS NOT NULL', 'CASE', 'WHEN', 'THEN', 'ELSE', 'END', 'CAST', 'NULLS FIRST', 'NULLS LAST'];
