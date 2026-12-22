// Enterprise Diagrams: reading and writing other formats. Mermaid flowcharts and mind maps (text that many tools
// and AI models write), draw.io files (.drawio, .xml), outlines, org charts from spreadsheets (CSV) and plain lists
// of steps. Pure module (no DOM), so it is tested in Node.
import { newPage, newNode, newConn, uid, nodeById, kids, isTree, containedIn, depthOf, treeInfo, unionBounds } from './model.js';
import { SHAPES, shapeOf, isContainer } from './shapes.js';
import { layered, relayoutTree } from './layout.js';
import { themeById, styleOf, connStyleOf, BRANCH_TONES, isHex } from './themes.js';
import { fitNode, approxMeasure } from './text.js';

/* ================= Text clean-up ================= */
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', laquo: '«', raquo: '»', copy: '©', reg: '®', trade: '™', bull: '•', middot: '·', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“' };
export function decodeEntities(s) {
  return String(s).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => { if (e[0] === '#') { const c = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1); return Number.isFinite(c) ? String.fromCodePoint(c) : m; } return ENT[e.toLowerCase()] ?? m; });
}
/** HTML labels (draw.io) to plain text with line breaks. */
export function htmlToText(s) {
  // Block tags (div, p, li...) start a new line once, however many of them meet.
  const t = String(s ?? '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/?(div|p|li|h\d|tr|ul|ol)\b[^>]*>/gi, '\u0001').replace(/<[^>]+>/g, '');
  return decodeEntities(t).replace(/\u00a0/g, ' ').replace(/\u0001+/g, '\u0001').replace(/\n?\u0001\n?/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}
const escXml = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/\n/g, '&#10;');
const escHtml = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/* ================= A small XML reader (for draw.io files) ================= */
export function parseXML(src) {
  const root = { name: '#root', attrs: {}, children: [], text: '' }; const stack = [root]; let i = 0; const s = String(src);
  while (i < s.length) {
    if (s[i] !== '<') { const j = s.indexOf('<', i); const txt = s.slice(i, j < 0 ? s.length : j); if (txt.trim()) stack[stack.length - 1].text += decodeEntities(txt); i = j < 0 ? s.length : j; continue; }
    if (s.startsWith('<!--', i)) { const j = s.indexOf('-->', i); i = j < 0 ? s.length : j + 3; continue; }
    if (s.startsWith('<![CDATA[', i)) { const j = s.indexOf(']]>', i); stack[stack.length - 1].text += s.slice(i + 9, j < 0 ? s.length : j); i = j < 0 ? s.length : j + 3; continue; }
    if (s.startsWith('<?', i) || s.startsWith('<!', i)) { const j = s.indexOf('>', i); i = j < 0 ? s.length : j + 1; continue; }
    if (s[i + 1] === '/') { const j = s.indexOf('>', i); const name = s.slice(i + 2, j).trim(); for (let k = stack.length - 1; k > 0; k--) if (stack[k].name === name) { stack.length = k; break; } i = j < 0 ? s.length : j + 1; continue; }
    // an opening tag: read the name and attributes (values may contain '>')
    let j = i + 1; while (j < s.length && !/[\s/>]/.test(s[j])) j++;
    const el = { name: s.slice(i + 1, j), attrs: {}, children: [], text: '' };
    for (;;) {
      while (j < s.length && /\s/.test(s[j])) j++;
      if (s[j] === '/' || s[j] === '>' || j >= s.length) break;
      let k = j; while (k < s.length && !/[\s=/>]/.test(s[k])) k++;
      const an = s.slice(j, k); j = k; while (/\s/.test(s[j])) j++;
      if (s[j] === '=') { j++; while (/\s/.test(s[j])) j++; const q = s[j]; if (q === '"' || q === "'") { const e = s.indexOf(q, j + 1); el.attrs[an] = decodeEntities(s.slice(j + 1, e < 0 ? s.length : e)); j = e < 0 ? s.length : e + 1; } else { let e = j; while (e < s.length && !/[\s>]/.test(s[e])) e++; el.attrs[an] = decodeEntities(s.slice(j, e)); j = e; } }
      else el.attrs[an] = '';
    }
    stack[stack.length - 1].children.push(el);
    if (s[j] === '/') { i = s.indexOf('>', j) + 1 || s.length; continue; }
    i = j + 1; stack.push(el);
  }
  return root;
}
const find = (el, name) => { if (!el) return null; for (const c of el.children) { if (c.name === name) return c; const r = find(c, name); if (r) return r; } return null; };
const childrenNamed = (el, name) => (el ? el.children.filter((c) => c.name === name) : []);

/* ================= Mermaid flowcharts ================= */
const MM_SHAPES = [ // [open, close(s), shape]
  ['(((', [')))'], 'ellipse'], ['((', ['))'], 'ellipse'], ['([', ['])'], 'terminator'], ['[[', [']]'], 'predefined'], ['[(', [')]'], 'cylinder'], ['{{', ['}}'], 'hexagon'],
  ['[/', ['/]', '\\]'], 'lean'], ['[\\', ['\\]', '/]'], 'leanl'], ['>', [']'], 'chevron'], ['(', [')'], 'rounded'], ['[', [']'], 'rect'], ['{', ['}'], 'diamond'],
];
const V11 = { rect: 'rect', rectangle: 'rect', proc: 'rect', process: 'rect', rounded: 'rounded', event: 'rounded', stadium: 'terminator', pill: 'terminator', terminal: 'terminator', subproc: 'predefined', subprocess: 'predefined', subroutine: 'predefined', 'fr-rect': 'predefined', 'framed-rectangle': 'predefined', 'lin-rect': 'predefined', 'lined-rectangle': 'predefined', cyl: 'cylinder', cylinder: 'cylinder', database: 'cylinder', db: 'cylinder', 'lin-cyl': 'cylinder', disk: 'cylinder', 'h-cyl': 'cylinder', das: 'cylinder', 'bow-rect': 'cylinder', 'stored-data': 'cylinder', circle: 'ellipse', circ: 'ellipse', 'dbl-circ': 'ellipse', 'double-circle': 'ellipse', diam: 'diamond', diamond: 'diamond', decision: 'diamond', question: 'diamond', hex: 'hexagon', hexagon: 'hexagon', prepare: 'hexagon', 'lean-r': 'parallelogram', 'lean-right': 'parallelogram', 'in-out': 'parallelogram', 'lean-l': 'parallelogram', 'lean-left': 'parallelogram', 'out-in': 'parallelogram', 'trap-b': 'trapezoid', trapezoid: 'trapezoid', priority: 'trapezoid', 'trapezoid-bottom': 'trapezoid', 'trap-t': 'manualop', 'inv-trapezoid': 'manualop', manual: 'manualop', 'trapezoid-top': 'manualop', doc: 'document', document: 'document', 'lin-doc': 'document', docs: 'multidoc', documents: 'multidoc', 'st-doc': 'multidoc', 'stacked-document': 'multidoc', 'st-rect': 'multidoc', processes: 'multidoc', delay: 'delay', 'half-rounded-rectangle': 'delay', 'sl-rect': 'manual', 'manual-input': 'manual', 'sloped-rectangle': 'manual', 'curv-trap': 'display', display: 'display', 'curved-trapezoid': 'display', brace: 'comment', 'brace-l': 'comment', 'brace-r': 'comment', braces: 'comment', comment: 'comment', cloud: 'cloud', tri: 'triangle', triangle: 'triangle', extract: 'triangle', 'flip-tri': 'merge', 'flipped-triangle': 'merge', 'manual-file': 'merge', hourglass: 'merge', collate: 'merge', 'sm-circ': 'dot', start: 'dot', 'small-circle': 'dot', 'f-circ': 'dot', junction: 'dot', 'filled-circle': 'dot', 'fr-circ': 'target', stop: 'target', 'framed-circle': 'target', text: 'text', fork: 'bar', join: 'bar', odd: 'chevron', flag: 'chevron', 'paper-tape': 'document', 'notch-pent': 'hexagon', 'loop-limit': 'hexagon', 'notch-rect': 'rect', card: 'rect', 'win-pane': 'rect', 'internal-storage': 'rect', 'div-rect': 'rect', 'divided-process': 'rect', bolt: 'rect', 'com-link': 'rect' };

/** Mermaid label text to plain text. */
export function mmText(s) {
  let t = String(s ?? '').trim();
  if (t.length >= 2 && t[0] === '"' && t[t.length - 1] === '"') t = t.slice(1, -1);
  if (t.length >= 2 && t[0] === '`' && t[t.length - 1] === '`') t = t.slice(1, -1).replace(/\*\*(.+?)\*\*/g, '$1').replace(/\*(.+?)\*/g, '$1');
  t = t.replace(/<br\s*\/?>/gi, '\n').replace(/#(quot|amp|lt|gt|nbsp|apos);/g, (m, e) => ({ quot: '"', amp: '&', lt: '<', gt: '>', nbsp: ' ', apos: "'" }[e])).replace(/#(\d+);/g, (m, d) => String.fromCodePoint(+d));
  t = t.replace(/\bfa[bsrl]?:fa-[\w-]+\s*/g, '').replace(/<\/?(b|i|u|em|strong|span|small|big|sub|sup)\b[^>]*>/gi, '');
  return decodeEntities(t).replace(/\\n/g, '\n').trim();
}

const ID = /^[\p{L}\p{N}_]+(?:[-.][\p{L}\p{N}_]+)*/u;
function splitStatements(src) { // lines, and ';' outside quotes and brackets
  const out = [];
  for (const raw of String(src).replace(/\r/g, '').split('\n')) {
    const line = raw.replace(/^\s*%%.*$/, '');
    let cur = '', q = false, depth = 0;
    for (const ch of line) {
      if (ch === '"') q = !q;
      if (!q && '([{'.includes(ch)) depth++; else if (!q && ')]}'.includes(ch)) depth = Math.max(0, depth - 1);
      if (ch === ';' && !q && !depth) { if (cur.trim()) out.push(cur.trim()); cur = ''; } else cur += ch;
    }
    if (cur.trim()) out.push(cur.trim());
  }
  return out;
}

/** Reads a Mermaid flowchart into { dir, nodes, edges, groups }. */
export function parseMermaidFlow(src) {
  const st = splitStatements(src);
  const g = { dir: 'TB', nodes: new Map(), edges: [], groups: [], classDefs: {}, warnings: [] };
  const head = st.shift() || '';
  const hm = /^(?:graph|flowchart(?:-elk)?)\b\s*(TB|TD|BT|RL|LR)?/i.exec(head);
  if (!hm) throw new Error('This is not a Mermaid flowchart (it should start with "flowchart" or "graph").');
  g.dir = ({ TD: 'TB', TB: 'TB', BT: 'BT', RL: 'RL', LR: 'LR' })[(hm[1] || 'TB').toUpperCase()];
  const gstack = [];
  const touch = (id) => {
    let n = g.nodes.get(id);
    if (!n) { n = { id, text: id, shape: 'rect', group: null }; g.nodes.set(id, n); }
    if (gstack.length && !n.group && !g.groups.some((x) => x.id === id)) n.group = gstack[gstack.length - 1].id;
    return n;
  };
  const styleOfDecl = (decl) => { const o = {}; for (const part of String(decl).split(',')) { const [k, v] = part.split(':').map((x) => x && x.trim()); if (!v) continue; if (k === 'fill' && isHex(v)) o.fill = v; else if (k === 'stroke' && isHex(v)) o.stroke = v; else if (k === 'color' && isHex(v)) o.color = v; else if (k === 'stroke-dasharray') o.dash = 'dash'; else if (k === 'stroke-width') o.sw = parseFloat(v) || undefined; else if (k === 'font-weight' && /bold|[6-9]00/.test(v)) o.bold = true; } return o; };
  for (const s of st) {
    let m;
    if ((m = /^subgraph\s+(.*)$/i.exec(s))) {
      let rest = m[1].trim(), id, title;
      const bm = /^([\p{L}\p{N}_-]+)\s*\[(.*)\]\s*$/u.exec(rest);
      if (bm) { id = bm[1]; title = mmText(bm[2]); } else if (/^"/.test(rest)) { title = mmText(rest); id = 'sg' + g.groups.length; } else if (/\s/.test(rest)) { title = mmText(rest); id = rest; } else { id = rest; title = rest; }
      const grp = { id, title, parent: gstack.length ? gstack[gstack.length - 1].id : null, dir: null };
      g.groups.push(grp); gstack.push(grp); continue;
    }
    if (/^end$/i.test(s)) { gstack.pop(); continue; }
    if ((m = /^direction\s+(TB|TD|BT|RL|LR)/i.exec(s))) { if (gstack.length) gstack[gstack.length - 1].dir = m[1].toUpperCase(); continue; }
    if ((m = /^classDef\s+([\w,-]+)\s+(.*)$/i.exec(s))) { for (const c of m[1].split(',')) g.classDefs[c] = styleOfDecl(m[2]); continue; }
    if ((m = /^class\s+([^\s]+)\s+([\w-]+)/i.exec(s))) { for (const id of m[1].split(',')) { const n = touch(id.trim()); n.cls = m[2]; } continue; }
    if ((m = /^style\s+([^\s]+)\s+(.*)$/i.exec(s))) { const n = g.nodes.get(m[1]) || touch(m[1]); Object.assign((n.style ||= {}), styleOfDecl(m[2])); continue; }
    if (/^(linkStyle|click|accTitle|accDescr|title)\b/i.test(s)) continue;
    try { chain(s); } catch (e) { g.warnings.push(`Skipped "${s.slice(0, 60)}": ${e.message}`); }
  }
  for (const n of g.nodes.values()) if (n.cls && g.classDefs[n.cls]) n.style = { ...g.classDefs[n.cls], ...(n.style || {}) };
  g.nodes = [...g.nodes.values()].filter((n) => !g.groups.some((x) => x.id === n.id) || n.defined);
  return g;

  function chain(s) {
    let i = 0;
    const ws = () => { while (s[i] === ' ' || s[i] === '\t') i++; };
    const nodeGroup = () => { const ids = [node()]; ws(); while (s[i] === '&') { i++; ws(); ids.push(node()); ws(); } return ids; };
    const node = () => {
      ws(); const m = ID.exec(s.slice(i)); if (!m) throw new Error('expected a name');
      const id = m[0]; i += id.length;
      const n = touch(id);
      if (s.startsWith('@{', i)) { // Mermaid 11: A@{ shape: doc, label: "Text" }
        const e = s.indexOf('}', i); const body = s.slice(i + 2, e < 0 ? s.length : e); i = e < 0 ? s.length : e + 1;
        const sh = /shape\s*:\s*([\w-]+)/.exec(body); const lb = /label\s*:\s*("(?:[^"\\]|\\.)*"|[^,}]+)/.exec(body);
        if (sh) n.shape = V11[sh[1].toLowerCase()] || 'rect'; if (lb) n.text = mmText(lb[1]); n.defined = true;
      } else {
        for (const [open, closes, shape] of MM_SHAPES) {
          if (!s.startsWith(open, i)) continue;
          let j = i + open.length, text;
          if (s[j] === '"') { const e = s.indexOf('"', j + 1); text = s.slice(j, e + 1); j = e + 1; }
          let best = -1, bc = null;
          for (const c of closes) { const k = s.indexOf(c, j); if (k >= 0 && (best < 0 || k < best)) { best = k; bc = c; } }
          if (best < 0) throw new Error('a shape is not closed');
          if (text == null) text = s.slice(j, best);
          i = best + bc.length;
          let sh = shape;
          if (shape === 'lean') sh = bc === '/]' ? 'parallelogram' : 'trapezoid';
          if (shape === 'leanl') sh = bc === '\\]' ? 'parallelogram' : 'manualop';
          n.shape = sh; n.text = mmText(text); n.defined = true;
          if (open === '((' || open === '(((') n.circle = true;
          break;
        }
      }
      const cm = /^:::([\w-]+)/.exec(s.slice(i)); if (cm) { n.cls = cm[1]; i += cm[0].length; }
      return id;
    };
    const edge = () => {
      ws(); const rest = s.slice(i);
      // "A -- text --> B" (the label sits inside the line) or a plain line ("-->", "-.->", "==>", "---", "<-->", "--o", "--x")
      let m = /^([<ox])?(--|==|-\.)\s+(.+?)\s+(-{2,}|={2,}|\.+-+)(>|[ox](?![\p{L}\p{N}_]))?/u.exec(rest);
      let text = '', inline = false;
      if (m && !/^[-=.>]/.test(m[3])) { text = mmText(m[3]); inline = true; }
      else { m = /^(?:[\p{L}\p{N}_]+@)?([<ox](?=[-=.]))?(-{2,}|={2,}|-\.+-?)(>|[ox](?![\p{L}\p{N}_]))?/u.exec(rest); if (!m) return null; }
      i += m[0].length;
      const op = m[2] + (inline ? m[4] : '');
      const startMark = m[1] || '', eMark = (inline ? m[5] : m[3]) || '';
      ws(); if (s[i] === '|') { const e = s.indexOf('|', i + 1); text = mmText(s.slice(i + 1, e < 0 ? s.length : e)); i = e < 0 ? s.length : e + 1; }
      const head = (c) => (c === '>' || c === '<' ? 'arrow' : c === 'o' ? 'circle' : c === 'x' ? 'cross' : 'none');
      return { text, dash: op.includes('.') ? 'dash' : 'solid', sw: op.includes('=') ? 3 : undefined, start: head(startMark), end: head(eMark) };
    };
    let left = nodeGroup();
    for (;;) {
      ws(); if (i >= s.length) break;
      const e = edge(); if (!e) throw new Error('unexpected "' + s.slice(i, i + 12) + '"');
      const right = nodeGroup();
      for (const a of left) for (const b of right) g.edges.push({ from: a, to: b, ...e });
      left = right;
    }
  }
}

/* ================= Mermaid mind maps ================= */
export function parseMermaidMind(src) {
  const lines = String(src).replace(/\r/g, '').split('\n');
  const head = lines.findIndex((l) => l.trim() && !/^\s*%%/.test(l));
  if (head < 0 || !/^\s*mindmap\b/i.test(lines[head])) throw new Error('This is not a Mermaid mind map (it should start with "mindmap").');
  const root = { text: '', children: [], indent: -1 }; const stack = [root];
  for (const raw of lines.slice(head + 1)) {
    if (!raw.trim() || /^\s*%%/.test(raw) || /^\s*::icon\(/.test(raw) || /^\s*:::/.test(raw)) continue;
    const indent = raw.match(/^\s*/)[0].replace(/\t/g, '    ').length;
    let t = raw.trim(), shape = null;
    const m = /^([\p{L}\p{N}_-]*)\s*(\(\(|\)\)|\(|\)|\[|\{\{)(.*?)(\)\)|\(\(|\)|\(|\]|\}\})\s*$/u.exec(t);
    if (m) { t = m[3]; shape = { '((': 'circle', '))': 'bang', '(': 'rounded', ')': 'cloud', '[': 'square', '{{': 'hexagon' }[m[2]]; }
    const node = { text: mmText(t), shape, children: [], indent };
    while (stack.length > 1 && stack[stack.length - 1].indent >= indent) stack.pop();
    stack[stack.length - 1].children.push(node); stack.push(node);
  }
  const tops = root.children;
  if (tops.length === 1) return tops[0];
  return { text: 'Mind map', children: tops };
}

/* ================= Outlines, lists and spreadsheets ================= */
/** Indented text, bullets or headings to a tree { text, children }. */
export function parseOutline(src, { title } = {}) {
  const root = { text: title || '', children: [], level: -1 }; const stack = [root]; let headDepth = -1;
  for (const raw of String(src).replace(/\r/g, '').split('\n')) {
    if (!raw.trim()) continue;
    let level, t = raw.trim();
    const hm = /^(#{1,6})\s+(.*)$/.exec(t);
    if (hm) { level = hm[1].length - 1; headDepth = level; t = hm[2]; }
    else {
      const ind = raw.match(/^\s*/)[0].replace(/\t/g, '    ').length;
      level = (headDepth >= 0 ? headDepth + 1 : 0) + Math.floor(ind / 2);
      t = t.replace(/^([-*+•]|\d+[.)])\s+/, '').replace(/^\[[ xX]\]\s+/, '');
    }
    const node = { text: t.replace(/\*\*(.+?)\*\*/g, '$1').trim(), children: [], level };
    while (stack.length > 1 && stack[stack.length - 1].level >= level) stack.pop();
    stack[stack.length - 1].children.push(node); stack.push(node);
  }
  const clean = (n) => ({ text: n.text, children: n.children.map(clean) });
  if (!title && root.children.length === 1) return clean(root.children[0]);
  return clean({ ...root, text: root.text || 'Main idea' });
}
export function parseCSV(text) {
  const rows = []; let row = [], cur = '', q = false; const s = String(text).replace(/\r\n?/g, '\n');
  const delim = (s.split('\n')[0].match(/\t/g) || []).length > (s.split('\n')[0].match(/,/g) || []).length ? '\t' : (s.split('\n')[0].match(/;/g) || []).length > (s.split('\n')[0].match(/,/g) || []).length ? ';' : ',';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '"') { if (s[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; continue; }
    if (c === '"' && !cur) q = true; else if (c === delim) { row.push(cur); cur = ''; } else if (c === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; } else cur += c;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows.filter((r) => r.some((v) => v.trim()));
}
/** An org chart from rows with a name, a title and who each person reports to. Returns a list of trees. */
export function parseOrgCSV(text) {
  const rows = parseCSV(text); if (!rows.length) return [];
  const head = rows[0].map((h) => h.trim().toLowerCase());
  const col = (re) => head.findIndex((h) => re.test(h));
  let ni = col(/^(full )?name$|^employee|^person|^who$/), ti = col(/title|role|position|job/), mi = col(/manager|reports? ?to|boss|supervisor|parent|lead/), ii = col(/^(employee )?id$/), di = col(/dep(t|artment)|team/);
  let body = rows.slice(1);
  if (ni < 0 && mi < 0) { body = rows; ni = 0; ti = rows[0].length > 2 ? 1 : -1; mi = rows[0].length > 2 ? 2 : 1; ii = -1; di = -1; }
  if (ni < 0) ni = 0;
  const people = body.map((r, k) => ({ key: k, id: ii >= 0 ? r[ii]?.trim() : null, name: (r[ni] || '').trim(), title: ti >= 0 ? (r[ti] || '').trim() : '', mgr: mi >= 0 ? (r[mi] || '').trim() : '', dept: di >= 0 ? (r[di] || '').trim() : '', children: [] })).filter((p) => p.name);
  const byKey = new Map();
  for (const p of people) { byKey.set(p.name.toLowerCase(), p); if (p.id) byKey.set('#' + p.id.toLowerCase(), p); }
  const roots = [];
  for (const p of people) {
    const boss = p.mgr && (byKey.get('#' + p.mgr.toLowerCase()) || byKey.get(p.mgr.toLowerCase()));
    if (boss && boss !== p) boss.children.push(p); else roots.push(p);
  }
  // guard against loops (someone reporting to their own report)
  const seen = new Set(); const walk = (p) => { seen.add(p); p.children = p.children.filter((c) => !seen.has(c)); p.children.forEach(walk); }; roots.forEach(walk);
  for (const p of people) if (!seen.has(p)) { roots.push(p); walk(p); }
  const toTree = (p) => ({ text: p.title ? `${p.name}\n${p.title}` : p.name, children: p.children.map(toTree), dept: p.dept });
  return roots.map(toTree);
}
/** A plain list of steps to a Mermaid flowchart (questions become decisions). */
export function stepsToMermaid(src, { dir = 'TB' } = {}) {
  const steps = String(src).replace(/\r/g, '').split('\n').map((l) => l.trim().replace(/^([-*+•]|\d+[.)]|step \d+[:.)]?)\s*/i, '')).filter(Boolean);
  if (!steps.length) return '';
  const q = (t) => '"' + t.replace(/"/g, '#quot;') + '"';
  const out = [`flowchart ${dir}`, `  s0([${q('Start')}])`];
  let prev = 's0', pendingNo = null;
  steps.forEach((t, k) => {
    const id = 's' + (k + 1); const isQ = /\?$/.test(t);
    out.push(isQ ? `  ${id}{${q(t)}}` : `  ${id}[${q(t)}]`);
    out.push(`  ${prev} -->${pendingNo ? '|Yes|' : ''} ${id}`);
    pendingNo = isQ ? id : null; prev = id;
  });
  out.push(`  e0([${q('End')}])`, `  ${prev} -->${pendingNo ? '|Yes|' : ''} e0`);
  return out.join('\n');
}

/* ================= Building pages ================= */
const defaultsFor = (shape) => ({ ...(SHAPES[shape]?.defaults || {}) });
/** A flowchart graph (from Mermaid or the AI) to positioned nodes and connectors on a page. */
export function buildFlow(g, { page = newPage(), theme = 'clean', measure = approxMeasure, at = [0, 0] } = {}) {
  const T = themeById(theme); const ids = new Map(); const made = [];
  const dir = g.dir || 'TB'; const flowDir = dir === 'LR' || dir === 'RL' ? 'LR' : 'TB'; const reverse = dir === 'BT' || dir === 'RL';
  for (const gn of g.nodes) {
    const shape = SHAPES[gn.shape] ? gn.shape : 'rect';
    const n = newNode(shape, { text: gn.text ?? '' });
    if (gn.circle) { n.w = 90; n.h = 90; }
    if (gn.style) { if (gn.style.fill) n.fill = gn.style.fill; if (gn.style.stroke) n.stroke = gn.style.stroke; if (gn.style.color) n.color = gn.style.color; if (gn.style.dash) n.dash = gn.style.dash; if (gn.style.bold) n.bold = true; if (gn.style.sw) n.sw = gn.style.sw; }
    if (gn.tone) n.tone = gn.tone;
    fitNode(n, T, measure);
    ids.set(gn.id, n); made.push(n);
  }
  // Groups (subgraphs) are laid out on their own first, then placed like one big shape.
  const groups = (g.groups || []).filter((x) => x && x.id);
  const groupOf = new Map(); for (const gn of g.nodes) if (gn.group) groupOf.set(gn.id, gn.group);
  const childGroups = (pid) => groups.filter((x) => (x.parent || null) === pid);
  const edges = g.edges.filter((e) => (ids.has(e.from) || groups.some((x) => x.id === e.from)) && (ids.has(e.to) || groups.some((x) => x.id === e.to)));
  const PAD = 18, TITLE = 58; const frames = new Map(); // the frame's title band is 36 high, then room for lines to come in
  const isGroup = (id) => groups.some((x) => x.id === id);
  const ancestorIn = (id, pid) => { // the member of block pid that holds id: the node itself, or the group around it
    if (!isGroup(id) && (groupOf.get(id) ?? null) === pid) return id;
    let cur = isGroup(id) ? id : (groupOf.get(id) ?? null);
    while (cur != null) { const grp = groups.find((x) => x.id === cur); if (!grp) return null; if ((grp.parent || null) === pid) return 'g:' + grp.id; cur = grp.parent || null; }
    return null;
  };
  const block = (pid) => {
    const items = [];
    for (const gn of g.nodes) if ((groupOf.get(gn.id) ?? null) === pid) { const n = ids.get(gn.id); items.push({ id: gn.id, w: n.w, h: n.h, x: 0, y: 0 }); }
    for (const grp of childGroups(pid)) { const b = block(grp.id); frames.set(grp.id, b); items.push({ id: 'g:' + grp.id, w: Math.max(b.w + PAD * 2, 160), h: b.h + PAD + TITLE, x: 0, y: 0 }); }
    const es = [];
    for (const e of edges) { const a = ancestorIn(e.from, pid), b = ancestorIn(e.to, pid); if (a && b && a !== b) es.push(reverse ? { from: b, to: a } : { from: a, to: b }); }
    const pos = layered(items, es, { dir: flowDir, gapMain: flowDir === 'LR' ? 70 : 56, gapCross: 40 });
    let w = 0, h = 0; for (const it of items) { const p = pos.get(it.id); it.x = p.x; it.y = p.y; w = Math.max(w, p.x + it.w); h = Math.max(h, p.y + it.h); }
    return { items, w, h };
  };
  const top = block(null);
  const frameNodes = [];
  const place = (b, ox, oy, depth) => {
    for (const it of b.items) {
      if (it.id.startsWith('g:')) {
        const gid = it.id.slice(2); const grp = groups.find((x) => x.id === gid); const inner = frames.get(gid);
        const f = newNode('frame', { x: ox + it.x, y: oy + it.y, w: it.w, h: it.h, text: grp.title || '' });
        if (depth % 2) f.tone = 'gray';
        frameNodes.push({ f, depth }); ids.set(gid, f);
        place(inner, ox + it.x + (it.w - inner.w) / 2, oy + it.y + TITLE, depth + 1);
      } else { const n = ids.get(it.id); n.x = Math.round(ox + it.x); n.y = Math.round(oy + it.y); }
    }
  };
  place(top, at[0], at[1], 0);
  frameNodes.sort((p, q) => p.depth - q.depth);
  page.items.push(...frameNodes.map((x) => x.f), ...made);
  for (const e of edges) {
    const a = ids.get(e.from), b = ids.get(e.to); if (!a || !b) continue;
    const c = newConn(a.id, b.id, { text: e.text || '' });
    if (e.dash && e.dash !== 'solid') c.dash = e.dash; if (e.sw) c.sw = e.sw;
    if (e.start && e.start !== 'none') c.start = e.start; c.end = e.end ?? 'arrow';
    page.conns.push(c);
  }
  return { page, nodes: made, frames: frameNodes.map((x) => x.f), dir: flowDir };
}

/** A tree to a mind map (or, with kind 'org', an org chart) on a page. Returns the root node. */
export function buildTree(tree, { page = newPage(), theme = 'clean', measure = approxMeasure, kind = 'mind', at = [0, 0] } = {}) {
  const T = themeById(theme);
  const mk = (t, parent, depth) => {
    const n = kind === 'mind' ? newNode('mind', { tree: 'mind', text: t.text || '' }) : newNode('person', { tree: 'org', text: t.text || '' });
    if (parent) n.parent = parent.id;
    if (kind === 'mind' && t.shape === 'cloud') n.shape = 'mind';
    page.items.push(n);
    (t.children || []).forEach((c, k) => { const ch = mk(c, n, depth + 1); ch.y = k; });
    return n;
  };
  const root = mk(tree, null, 0);
  if (kind === 'mind') { root.w = 160; root.h = 60; root.x = at[0]; root.y = at[1]; }
  else { root.x = at[0]; root.y = at[1]; }
  const info = treeInfo(page, BRANCH_TONES);
  const mine = new Set(); const walk = (id) => { mine.add(id); for (const k of kids(page, id)) walk(k.id); }; walk(root.id);
  for (const n of page.items) if (mine.has(n.id) && info.has(n.id)) fitNode(n, T, measure, info.get(n.id));
  if (kind !== 'mind') { // org charts read best with cards of one size
    const cards = page.items.filter((n) => mine.has(n.id));
    const w = Math.min(280, Math.max(...cards.map((n) => n.w))), h = Math.max(66, ...cards.map((n) => n.h));
    for (const n of cards) { n.w = w; n.h = h; }
  }
  relayoutTree(page, root);
  return root;
}
/** Several org chart trees side by side. */
export function buildOrg(forest, opts = {}) {
  const page = opts.page || newPage(); let x = opts.at?.[0] ?? 0; const roots = [];
  for (const t of forest) {
    const root = buildTree(t, { ...opts, page, kind: 'org', at: [x, opts.at?.[1] ?? 0] });
    const ids = new Set(); const walk = (id) => { ids.add(id); for (const k of kids(page, id)) walk(k.id); }; walk(root.id);
    const b = unionBounds(page.items.filter((n) => ids.has(n.id)));
    const shift = x - b.x; if (shift) for (const n of page.items) if (ids.has(n.id)) n.x += shift;
    x += b.w + 70; roots.push(root);
  }
  return { page, roots };
}

/* ================= Writing Mermaid ================= */
const MM_OUT = { rect: ['[', ']'], rounded: ['(', ')'], terminator: ['([', '])'], predefined: ['[[', ']]'], cylinder: ['[(', ')]'], ellipse: ['((', '))'], connector: ['((', '))'], diamond: ['{', '}'], hexagon: ['{{', '}}'], parallelogram: ['[/', '/]'], trapezoid: ['[/', '\\]'], manualop: ['[\\', '/]'], chevron: ['>', ']'], process: ['[', ']'] };
const MM_V11 = { document: 'doc', multidoc: 'docs', delay: 'delay', manual: 'sl-rect', display: 'curv-trap', cloud: 'cloud', triangle: 'tri', merge: 'flip-tri', comment: 'brace', text: 'text', dot: 'sm-circ', target: 'fr-circ', bar: 'fork', note: 'rect', sticky: 'rect' };
const mmQuote = (t) => '"' + String(t ?? '').replace(/"/g, '#quot;').replace(/\n/g, '<br>') + '"';
function mmId(k) { const L = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'; return k < 26 ? L[k] : 'N' + (k + 1); }

/** The page as Mermaid text: a mind map when the page is one, otherwise a flowchart. */
export function toMermaid(page, { dir = 'TB', theme = 'clean' } = {}) {
  const roots = page.items.filter((n) => n.tree === 'mind' && !n.parent);
  const flowItems = page.items.filter((n) => !isTree(n));
  if (roots.length && !flowItems.some((n) => !isContainer(n))) return toMermaidMind(page, roots[0]);
  const T = themeById(theme);
  const ids = new Map(); let k = 0;
  const nodes = page.items.filter((n) => !isContainer(n));
  for (const n of nodes) ids.set(n.id, mmId(k++));
  const lines = [`flowchart ${dir === 'LR' ? 'LR' : 'TD'}`];
  const decl = (n) => {
    const id = ids.get(n.id), t = n.text || (n.shape === 'text' ? ' ' : '');
    if (MM_OUT[n.shape]) { const [a, b] = MM_OUT[n.shape]; return `${id}${a}${mmQuote(t)}${b}`; }
    if (MM_V11[n.shape]) return `${id}@{ shape: ${MM_V11[n.shape]}, label: ${mmQuote(t)} }`;
    return `${id}[${mmQuote(t)}]`;
  };
  // Containers become subgraphs (each shape goes in the smallest container that holds it).
  const conts = page.items.filter((n) => isContainer(n));
  const owner = new Map(); // node id -> container
  for (const c of conts) for (const n of containedIn(page, c)) { const cur = owner.get(n.id); if (!cur || (c.w * c.h < cur.w * cur.h)) owner.set(n.id, c); }
  let sg = 0; const sgIds = new Map();
  const emit = (container, indent) => {
    const pad = '  '.repeat(indent);
    for (const n of nodes) if ((owner.get(n.id) || null) === container) lines.push(pad + decl(n));
    for (const c of conts) if ((owner.get(c.id) || null) === container) {
      const sid = 'sg' + (++sg); sgIds.set(c.id, sid);
      lines.push(`${pad}subgraph ${sid}[${mmQuote(c.text || ' ')}]`); emit(c, indent + 1); lines.push(pad + 'end');
    }
  };
  emit(null, 1);
  // Tree branches (org charts) become plain lines.
  for (const n of page.items) if (n.parent && ids.has(n.parent) && ids.has(n.id)) lines.push(`  ${ids.get(n.parent)} --- ${ids.get(n.id)}`);
  for (const c of page.conns) {
    const a = c.from.id && (ids.get(c.from.id) || sgIds.get(c.from.id)), b = c.to.id && (ids.get(c.to.id) || sgIds.get(c.to.id)); if (!a || !b) continue;
    const mark = (h, left) => (h === 'none' || !h ? '' : h === 'circle' || h === 'circle-o' ? 'o' : h === 'cross' ? 'x' : left ? '<' : '>');
    const dotted = c.dash && c.dash !== 'solid', thick = (c.sw ?? 0) >= 2.8;
    const sm = mark(c.start, true), em = mark(c.end, false);
    let op = dotted ? '-.-' : thick ? '==' : '--';
    if (!em && !dotted) op += thick ? '=' : '-';
    lines.push(`  ${a} ${sm}${op}${em}${c.text ? `|${mmQuote(c.text)}|` : ''} ${b}`);
  }
  // Colors
  for (const n of nodes) {
    if (!n.tone && !n.fill && !n.stroke && !n.color) continue;
    const s = styleOf(n, T); const parts = [];
    if (s.fill && s.fill !== 'none') parts.push(`fill:${s.fill}`); if (s.stroke && s.stroke !== 'none') parts.push(`stroke:${s.stroke}`); if (n.color || n.strong) parts.push(`color:${s.text}`);
    if (parts.length) lines.push(`  style ${ids.get(n.id)} ${parts.join(',')}`);
  }
  return lines.join('\n') + '\n';
}
export function toMermaidMind(page, root) {
  const lines = ['mindmap'];
  const safe = (t) => /^[^()[\]{}]+$/.test(t) && !/\n/.test(t);
  const walk = (n, d) => {
    const t = (n.text || ' ').replace(/\n/g, ' ');
    const pad = '  '.repeat(d + 1);
    if (d === 0) lines.push(`${pad}root((${t.replace(/[()]/g, '')}))`);
    else lines.push(pad + (safe(t) ? t : `n${lines.length}[${t.replace(/[[\]]/g, '')}]`));
    for (const k of kids(page, n.id).sort((a, b) => (a.side === b.side ? a.y - b.y : a.side === 'r' ? -1 : 1))) walk(k, d + 1);
  };
  walk(root, 0);
  return lines.join('\n') + '\n';
}

/* ================= draw.io ================= */
async function inflate(b64) {
  const bin = typeof atob === 'function' ? atob(b64) : Buffer.from(b64, 'base64').toString('binary');
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const txt = await new Response(stream).text();
  try { return decodeURIComponent(txt); } catch { return txt; }
}
async function deflate(str) {
  const stream = new Blob([new TextEncoder().encode(encodeURIComponent(str))]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  const buf = new Uint8Array(await new Response(stream).arrayBuffer()); let bin = ''; for (const b of buf) bin += String.fromCharCode(b);
  return typeof btoa === 'function' ? btoa(bin) : Buffer.from(bin, 'binary').toString('base64');
}
const DIO_TONES = { '#dae8fc': 'blue', '#d5e8d4': 'green', '#ffe6cc': 'orange', '#fff2cc': 'yellow', '#f8cecc': 'red', '#e1d5e7': 'purple', '#f5f5f5': 'gray', '#b1ddf0': 'teal', '#d0cee2': 'purple', '#bac8d3': 'gray', '#fad9d5': 'red', '#fad7ac': 'orange', '#cdeb8b': 'green', '#ffcccc': 'red', '#cce5ff': 'blue', '#e6d0de': 'pink' };
const DIO_SHAPE = { ellipse: 'ellipse', rhombus: 'diamond', triangle: 'triangle', hexagon: 'hexagon', parallelogram: 'parallelogram', trapezoid: 'trapezoid', document: 'document', process: 'predefined', cylinder: 'cylinder', cylinder3: 'cylinder', datastore: 'cylinder', note: 'note', note2: 'note', card: 'rect', delay: 'delay', display: 'display', manualInput: 'manual', step: 'chevron', singleArrow: 'arrow', doubleArrow: 'arrow2', callout: 'callout', umlActor: 'actor', component: 'component', module: 'component', folder: 'package', cross: 'plus', plus: 'plus', offPageConnector: 'offpage', cloud: 'cloud', star: 'star', text: 'text', image: 'image', swimlane: 'frame', label: 'rect', rectangle: 'rect',
  'mxgraph.flowchart.terminator': 'terminator', 'mxgraph.flowchart.decision': 'diamond', 'mxgraph.flowchart.document': 'document', 'mxgraph.flowchart.multi-document': 'multidoc', 'mxgraph.flowchart.predefined_process': 'predefined', 'mxgraph.flowchart.manual_input': 'manual', 'mxgraph.flowchart.delay': 'delay', 'mxgraph.flowchart.display': 'display', 'mxgraph.flowchart.manual_operation': 'manualop', 'mxgraph.flowchart.on-page_reference': 'connector', 'mxgraph.flowchart.off-page_reference': 'offpage', 'mxgraph.flowchart.database': 'cylinder', 'mxgraph.flowchart.stored_data': 'cylinder', 'mxgraph.flowchart.direct_data': 'cylinder', 'mxgraph.flowchart.preparation': 'hexagon', 'mxgraph.flowchart.start_1': 'ellipse', 'mxgraph.flowchart.start_2': 'ellipse', 'mxgraph.flowchart.merge_or_storage': 'merge', 'mxgraph.flowchart.extract_or_measurement': 'triangle', 'mxgraph.flowchart.annotation_1': 'comment', 'mxgraph.flowchart.annotation_2': 'comment', 'mxgraph.flowchart.data': 'parallelogram', 'mxgraph.flowchart.process': 'rect', 'mxgraph.flowchart.loop_limit': 'hexagon', 'mxgraph.basic.star': 'star', 'mxgraph.basic.pentagon': 'pentagon', 'mxgraph.basic.octagon2': 'octagon', 'mxgraph.basic.rect': 'rect' };
const DIO_HEAD = { classic: 'arrow', classicThin: 'arrow', block: 'arrow', blockThin: 'arrow', open: 'open', openThin: 'open', openAsync: 'open', async: 'arrow', diamond: 'diamond', diamondThin: 'diamond', oval: 'circle', dash: 'bar', cross: 'cross', ERone: 'one', ERmandOne: 'only-one', ERmany: 'many', ERoneToMany: 'one-many', ERzeroToMany: 'zero-many', ERzeroToOne: 'zero-one', none: 'none', '': 'none' };
function dioStyle(s) {
  const o = {}; String(s || '').split(';').forEach((part, k) => { if (!part) return; const e = part.indexOf('='); if (e < 0) { o[part] = '1'; if (k === 0) o._first = part; } else o[part.slice(0, e)] = part.slice(e + 1); });
  return o;
}

/** Reads a draw.io file into pages. Images embedded in the file come back as data URLs in node.src. */
export async function parseDrawio(xml) {
  let doc = parseXML(xml);
  const diagrams = [];
  const file = find(doc, 'mxfile');
  if (file) for (const d of childrenNamed(file, 'diagram')) {
    let model = find(d, 'mxGraphModel');
    if (!model && d.text.trim()) { const inner = await inflate(d.text.trim()); model = find(parseXML(inner), 'mxGraphModel'); }
    if (model) diagrams.push({ name: d.attrs.name || `Page ${diagrams.length + 1}`, model });
  } else { const model = find(doc, 'mxGraphModel'); if (model) diagrams.push({ name: 'Page 1', model }); }
  if (!diagrams.length) throw new Error('No diagram was found in this file.');
  return diagrams.map(({ name, model }) => readModel(name, model));
}
function readModel(name, model) {
  const page = newPage(name); const rootEl = find(model, 'root'); const cells = [];
  const collect = (el) => {
    for (const c of el.children) {
      if (c.name === 'mxCell') cells.push({ ...c.attrs, _el: c });
      else if (c.name === 'UserObject' || c.name === 'object') { const inner = find(c, 'mxCell'); if (inner) cells.push({ ...inner.attrs, id: c.attrs.id, value: c.attrs.label ?? '', _el: inner }); }
    }
  };
  collect(rootEl || model);
  const byId = new Map(cells.map((c) => [c.id, c]));
  const layers = new Set(cells.filter((c) => !c.parent || (byId.get(c.parent) && !byId.get(c.parent).parent)).map((c) => c.id));
  const geo = (c) => { const g = find(c._el, 'mxGeometry') || { attrs: {} }; return { x: +g.attrs.x || 0, y: +g.attrs.y || 0, w: +g.attrs.width || 0, h: +g.attrs.height || 0, el: g }; };
  const abs = new Map();
  const absPos = (id) => {
    if (abs.has(id)) return abs.get(id); const c = byId.get(id); if (!c || layers.has(id) || !c.vertex) { abs.set(id, [0, 0]); return [0, 0]; }
    const g = geo(c); const [px, py] = c.parent && !layers.has(c.parent) ? absPos(c.parent) : [0, 0]; const p = [px + g.x, py + g.y]; abs.set(id, p); return p;
  };
  const made = new Map(); const labels = [];
  for (const c of cells) {
    if (layers.has(c.id) || c.vertex !== '1') continue;
    const st = dioStyle(c.style);
    if (st.edgeLabel === '1' || (c.parent && byId.get(c.parent)?.edge === '1')) { labels.push(c); continue; }
    if (st._first === 'group' || st.group === '1') continue;
    const g = geo(c); const [x, y] = absPos(c.id);
    let shape = DIO_SHAPE[st.shape] || DIO_SHAPE[st._first] || 'rect';
    if (shape === 'rect' && st.rounded === '1') shape = 'rounded';
    if (shape === 'triangle' && (st.direction === 'south')) shape = 'merge';
    if (shape === 'trapezoid' && (st.flipV === '1' || st.direction === 'south')) shape = 'manualop';
    if (shape === 'ellipse' && st.shape === 'mxgraph.flowchart.on-page_reference') shape = 'connector';
    const n = newNode(shape, { x: Math.round(x), y: Math.round(y), w: Math.max(4, Math.round(g.w)), h: Math.max(4, Math.round(g.h)), text: st.html === '1' || /<[a-z][\s\S]*>/i.test(c.value || '') ? htmlToText(c.value) : String(c.value || '') });
    const fill = (st.fillColor || '').toLowerCase(), stroke = (st.strokeColor || '').toLowerCase();
    if (DIO_TONES[fill]) n.tone = DIO_TONES[fill];
    else if (fill === 'none') n.fill = 'none';
    else if (isHex(fill) && fill !== '#ffffff') { n.fill = fill; if (isHex(stroke)) n.stroke = stroke; }
    if (stroke === 'none') n.stroke = 'none';
    if (isHex(st.fontColor) && st.fontColor.toLowerCase() !== '#000000') n.color = st.fontColor;
    if (st.fontSize && +st.fontSize !== 12) n.size = Math.round(+st.fontSize * 1.1);
    const fs = +st.fontStyle || 0; if (fs & 1) n.bold = true; if (fs & 2) n.italic = true;
    if (st.dashed === '1') n.dash = 'dash';
    if (st.strokeWidth && +st.strokeWidth !== 1) n.sw = +st.strokeWidth * 1.2;
    if (st.align && st.align !== 'center') n.align = st.align;
    if (st.verticalAlign && st.verticalAlign !== 'middle') n.valign = st.verticalAlign;
    if (st.opacity && +st.opacity < 100) n.opacity = +st.opacity / 100;
    if (st.rounded === '1' && shape !== 'rounded' && shape !== 'rect') n.r = 8;
    if (st.shadow === '1') n.shadow = true;
    if (shape === 'image' && st.image) { const src = st.image.replace(/^data:image\/(\w+),/, 'data:image/$1;base64,'); if (/^data:image\//.test(src)) n.src = src; }
    if (shape === 'frame' && st.horizontal === '0') { n.shape = 'pool'; n.lanes = [{ name: n.text || 'Lane' }]; n.text = ''; }
    made.set(c.id, n);
  }
  // Containers first so they stay behind what they hold.
  const nodes = [...made.values()];
  page.items.push(...nodes.filter((n) => isContainer(n)).sort((a, b) => b.w * b.h - a.w * a.h), ...nodes.filter((n) => !isContainer(n)));
  const conns = new Map();
  for (const c of cells) {
    if (c.edge !== '1') continue;
    const st = dioStyle(c.style); const g = geo(c);
    const pt = (as) => { const p = g.el.children?.find((k) => k.name === 'mxPoint' && k.attrs.as === as); return p ? { x: +p.attrs.x || 0, y: +p.attrs.y || 0 } : { x: 0, y: 0 }; };
    const A = made.get(c.source), B = made.get(c.target);
    const [ox, oy] = c.parent && !layers.has(c.parent) ? absPos(c.parent) : [0, 0];
    const from = A ? A.id : (() => { const p = pt('sourcePoint'); return { x: p.x + ox, y: p.y + oy }; })();
    const to = B ? B.id : (() => { const p = pt('targetPoint'); return { x: p.x + ox, y: p.y + oy }; })();
    const k = newConn(from, to, { text: st.html === '1' ? htmlToText(c.value) : String(c.value || '') });
    k.route = /orthogonal|elbow|entityRelation|isometric/i.test(st.edgeStyle || '') ? 'ortho' : st.curved === '1' ? 'curve' : 'straight';
    const pts = find(g.el, 'Array'); if (pts && k.route === 'ortho') { const list = childrenNamed(pts, 'mxPoint').map((p) => ({ x: (+p.attrs.x || 0) + ox, y: (+p.attrs.y || 0) + oy })); if (list.length) k.pts = list; }
    const head = (name, fill) => { let h = DIO_HEAD[name] ?? 'arrow'; if (fill === '0') h = h === 'arrow' ? 'triangle' : h === 'diamond' ? 'diamond-o' : h === 'circle' ? 'circle-o' : h; return h; };
    k.end = head(st.endArrow ?? 'classic', st.endFill); k.start = head(st.startArrow ?? 'none', st.startFill);
    const stroke = (st.strokeColor || '').toLowerCase(); if (isHex(stroke) && stroke !== '#000000') k.stroke = stroke;
    if (st.dashed === '1') k.dash = st.dashPattern && /^1 /.test(st.dashPattern) ? 'dot' : 'dash';
    if (st.strokeWidth && +st.strokeWidth !== 1) k.sw = +st.strokeWidth * 1.3;
    if (st.fontColor && isHex(st.fontColor) && st.fontColor !== '#000000') k.color = st.fontColor;
    conns.set(c.id, k); page.conns.push(k);
  }
  for (const c of labels) { const k = conns.get(c.parent); if (!k) continue; const g = geo(c); const t = htmlToText(c.value); if (t) { k.text = k.text ? k.text + '\n' + t : t; k.textAt = Math.min(0.95, Math.max(0.05, (g.x + 1) / 2)); } }
  page.conns = page.conns.filter((k) => !(k.from.id == null && k.to.id == null && !k.text && k.from.x === k.to.x && k.from.y === k.to.y));
  return page;
}

const DIO_OUT = { rect: 'rounded=0', rounded: 'rounded=1', ellipse: 'ellipse', diamond: 'rhombus', triangle: 'triangle', hexagon: 'shape=hexagon;perimeter=hexagonPerimeter2;size=0.25', parallelogram: 'shape=parallelogram;perimeter=parallelogramPerimeter;size=0.2', trapezoid: 'shape=trapezoid;perimeter=trapezoidPerimeter;size=0.2', pentagon: 'shape=mxgraph.basic.pentagon', octagon: 'shape=mxgraph.basic.octagon2;dx=15', star: 'shape=mxgraph.basic.star', cloud: 'ellipse;shape=cloud', cylinder: 'shape=cylinder3;boundedLbl=1;size=12', callout: 'shape=callout;perimeter=calloutPerimeter;position2=0.2', arrow: 'shape=singleArrow;arrowWidth=0.44;arrowSize=0.35', arrow2: 'shape=doubleArrow;arrowWidth=0.44;arrowSize=0.3', chevron: 'shape=step;perimeter=stepPerimeter;fixedSize=1;size=20', plus: 'shape=cross;size=0.34', note: 'shape=note;size=18', sticky: 'rounded=0;shadow=1', text: 'text;align=center;verticalAlign=middle', image: 'shape=image', icon: 'rounded=1', terminator: 'rounded=1;arcSize=50', predefined: 'shape=process;size=0.1', document: 'shape=document;boundedLbl=1;size=0.2', multidoc: 'shape=mxgraph.flowchart.multi-document', manual: 'shape=manualInput;size=18', delay: 'shape=delay', display: 'shape=display;size=0.16', manualop: 'shape=trapezoid;perimeter=trapezoidPerimeter;flipV=1;size=0.2', connector: 'ellipse', offpage: 'shape=offPageConnector;size=0.38', merge: 'triangle;direction=south', comment: 'shape=mxgraph.flowchart.annotation_1;align=left;pointerEvents=1', mind: 'rounded=1', person: 'rounded=1;arcSize=14;align=left;spacingLeft=10', class: 'swimlane;fontStyle=1;childLayout=stackLayout;horizontal=1;startSize=28', entity: 'swimlane;fontStyle=1;childLayout=stackLayout;horizontal=1;startSize=28;rounded=1', actor: 'shape=umlActor;verticalLabelPosition=bottom;verticalAlign=top', package: 'shape=folder;tabWidth=70;tabHeight=18;tabPosition=left', component: 'shape=component;align=left;spacingLeft=36', dot: 'ellipse;fillColor=#000000', target: 'ellipse;shape=endState', bar: 'rounded=0;fillColor=#000000', frame: 'swimlane;rounded=1;startSize=30;horizontal=1', pool: 'swimlane;startSize=30;horizontal=1', groupbox: 'rounded=1;dashed=1;fillColor=none;verticalAlign=top;align=left;spacingLeft=8', browser: 'rounded=1;verticalAlign=top', phone: 'rounded=1;arcSize=12;verticalAlign=top', card: 'rounded=1;verticalAlign=top;align=left;spacingLeft=10;shadow=1', button: 'rounded=1;fontStyle=1', field: 'rounded=1;align=left;spacingLeft=8;fontColor=#808080', select: 'rounded=1;align=left;spacingLeft=8', checkbox: 'text;align=left', switch: 'text;align=left', slider: 'text', avatar: 'ellipse', lines: 'text', imgph: 'rounded=0' };
const HEAD_OUT = { arrow: ['classic', 1], open: ['open', 0], triangle: ['block', 0], diamond: ['diamond', 1], 'diamond-o': ['diamond', 0], circle: ['oval', 1], 'circle-o': ['oval', 0], bar: ['dash', 0], cross: ['cross', 0], one: ['ERone', 0], 'only-one': ['ERmandOne', 0], many: ['ERmany', 0], 'one-many': ['ERoneToMany', 0], 'zero-many': ['ERzeroToMany', 0], 'zero-one': ['ERzeroToOne', 0], none: ['none', 0] };

/** The diagram as a draw.io file (uncompressed, so it is readable and diff-friendly). */
export function toDrawio(doc, { compress = false } = {}) {
  void compress;
  const T = themeById(doc.theme === 'sketch' || doc.theme === 'dark' || doc.theme === 'blueprint' ? 'clean' : doc.theme);
  const out = ['<mxfile host="Enterprise Diagrams" type="device">'];
  for (const page of doc.pages) {
    out.push(`  <diagram id="${escXml(page.id)}" name="${escXml(page.name)}">`, '    <mxGraphModel grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="0" pageScale="1" math="0" shadow="0">', '      <root>', '        <mxCell id="0" />', '        <mxCell id="1" parent="0" />');
    const info = treeInfo(page, BRANCH_TONES);
    for (const n of page.items) {
      const s = styleOf(n, T, info.get(n.id) || {});
      const parts = [DIO_OUT[n.shape] || 'rounded=0', 'whiteSpace=wrap', 'html=1'];
      if (s.fill && s.fill !== 'none') parts.push(`fillColor=${s.fill}`); else parts.push('fillColor=none');
      parts.push(`strokeColor=${s.stroke && s.stroke !== 'none' ? s.stroke : 'none'}`, `fontColor=${s.text}`, `fontSize=${Math.round(s.size / 1.1)}`, `fontFamily=${s.font}`);
      if (s.bold || s.italic) parts.push(`fontStyle=${(s.bold ? 1 : 0) + (s.italic ? 2 : 0)}`);
      if (s.dash !== 'solid') parts.push('dashed=1'); if (s.sw !== T.sw) parts.push(`strokeWidth=${Math.round(s.sw / 1.2 * 10) / 10}`);
      if (s.align !== 'center' && !/align=/.test(parts[0])) parts.push(`align=${s.align}`); if (s.valign !== 'middle' && !/verticalAlign=/.test(parts[0])) parts.push(`verticalAlign=${s.valign}`);
      if (s.opacity < 1) parts.push(`opacity=${Math.round(s.opacity * 100)}`);
      if (n.shape === 'image' && n.src) parts.push(`image=${n.src.replace(';base64', '')}`);
      let label = escHtml(shapeOf(n).role === 'table' ? (n.text || '').split('\n')[0] : n.text || '').replace(/\n/g, '<br>');
      if (n.shape === 'pool' && n.lanes?.length) label = escHtml(n.text || n.lanes.map((l) => l.name).join(' / '));
      out.push(`        <mxCell id="${escXml(n.id)}" value="${escXml(label)}" style="${escXml(parts.join(';') + ';')}" vertex="1" parent="1">`, `          <mxGeometry x="${Math.round(n.x)}" y="${Math.round(n.y)}" width="${Math.round(n.w)}" height="${Math.round(n.h)}" as="geometry" />`, '        </mxCell>');
      if (shapeOf(n).role === 'table') { // table rows as child cells
        const rows = (n.text || '').split('\n').slice(1).filter((l) => !/^\s*-{3,}\s*$/.test(l)); let y = 28;
        for (const r of rows) { out.push(`        <mxCell id="${escXml(n.id + '-' + y)}" value="${escXml(escHtml(r))}" style="text;align=left;verticalAlign=middle;spacingLeft=6;fontColor=${s.text};" vertex="1" parent="${escXml(n.id)}">`, `          <mxGeometry y="${y}" width="${Math.round(n.w)}" height="22" as="geometry" />`, '        </mxCell>'); y += 22; }
      }
    }
    const edges = [...page.conns.map((c) => ({ c })), ...page.items.filter((n) => n.parent && nodeById(page, n.parent)).map((n) => ({ tree: n }))];
    for (const { c, tree } of edges) {
      if (tree) { const curved = tree.tree === 'mind'; out.push(`        <mxCell id="${escXml('t' + tree.id)}" style="${curved ? 'curved=1;' : 'edgeStyle=orthogonalEdgeStyle;'}endArrow=none;html=1;strokeColor=${T.line};" edge="1" parent="1" source="${escXml(tree.parent)}" target="${escXml(tree.id)}">`, '          <mxGeometry relative="1" as="geometry" />', '        </mxCell>'); continue; }
      const s = connStyleOf(c, T);
      const [eh, ef] = HEAD_OUT[c.end || 'none'] || HEAD_OUT.arrow, [sh, sf] = HEAD_OUT[c.start || 'none'] || HEAD_OUT.none;
      const parts = [c.route === 'ortho' ? 'edgeStyle=orthogonalEdgeStyle;rounded=1' : c.route === 'curve' ? 'curved=1' : 'rounded=0', 'html=1', `endArrow=${eh}`, `endFill=${ef}`, `startArrow=${sh}`, `startFill=${sf}`, `strokeColor=${s.stroke}`, `fontColor=${s.text}`];
      if (c.dash && c.dash !== 'solid') parts.push('dashed=1'); if (c.sw && c.sw !== T.lineW) parts.push(`strokeWidth=${Math.round(c.sw / 1.3 * 10) / 10}`);
      const attrs = [`id="${escXml(c.id)}"`, `value="${escXml(escHtml(c.text || '').replace(/\n/g, '<br>'))}"`, `style="${escXml(parts.join(';') + ';')}"`, 'edge="1"', 'parent="1"'];
      if (c.from.id) attrs.push(`source="${escXml(c.from.id)}"`); if (c.to.id) attrs.push(`target="${escXml(c.to.id)}"`);
      out.push(`        <mxCell ${attrs.join(' ')}>`, '          <mxGeometry relative="1" as="geometry">');
      if (!c.from.id) out.push(`            <mxPoint x="${Math.round(c.from.x)}" y="${Math.round(c.from.y)}" as="sourcePoint" />`);
      if (!c.to.id) out.push(`            <mxPoint x="${Math.round(c.to.x)}" y="${Math.round(c.to.y)}" as="targetPoint" />`);
      if (c.pts?.length) { out.push('            <Array as="points">'); for (const p of c.pts) out.push(`              <mxPoint x="${Math.round(p.x)}" y="${Math.round(p.y)}" />`); out.push('            </Array>'); }
      out.push('          </mxGeometry>', '        </mxCell>');
    }
    out.push('      </root>', '    </mxGraphModel>', '  </diagram>');
  }
  out.push('</mxfile>');
  return out.join('\n') + '\n';
}
export { deflate as _deflate };

/* ================= What kind of text is this? ================= */
export function sniff(text) {
  const t = String(text || '').trim(); if (!t) return null;
  const first = t.split('\n').find((l) => l.trim() && !/^\s*%%/.test(l))?.trim() || '';
  if (/^<mxfile|^<mxGraphModel|^<\?xml[\s\S]{0,200}<mxfile/i.test(t)) return 'drawio';
  if (/^(graph|flowchart(-elk)?)\b/i.test(first)) return 'mermaid';
  if (/^mindmap\b/i.test(first)) return 'mindmap';
  const lines = t.split('\n').filter((l) => l.trim());
  const head = lines[0].toLowerCase();
  if (lines.length >= 2 && /[,\t;]/.test(head) && /(manager|reports? ?to|boss|supervisor|parent)/.test(head)) return 'org';
  if (lines.some((l) => /^\s*#{1,6}\s/.test(l)) || lines.filter((l) => /^\s+\S/.test(l)).length >= Math.max(1, lines.length / 4) && lines.length >= 3) return 'outline';
  if (lines.length >= 2) return 'steps';
  return null;
}
export const depth = depthOf;
