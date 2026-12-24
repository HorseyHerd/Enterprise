// The left side of Enterprise PDF: page thumbnails, bookmarks, search, comments, the form and Ask AI.
import { h, clear, debounce, escapeHtml, fmtDate, copyText } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { button, iconBtn, emptyState, select, toggle, textInput, textArea, toast, spinner, contextMenu } from '../../core/ui.js';
import { ai } from '../../ai/ai.js';
import { device } from '../../core/device.js';
import * as M from './model.js';
import * as AI from './pdf-ai.js';

const TABS = [['pages', 'layout-grid', 'Pages'], ['outline', 'bookmark', 'Bookmarks'], ['search', 'search', 'Search'], ['comments', 'message-square', 'Comments'], ['form', 'list-checks', 'Form'], ['ask', 'sparkles', 'Ask AI']];
const MARK_ICONS = { highlight: 'highlighter', underline: 'underline', strike: 'strikethrough', squiggly: 'spell-check', ink: 'pencil', rect: 'square', ellipse: 'circle', line: 'minus', arrow: 'move-right', text: 'type', note: 'sticky-note', stamp: 'stamp', image: 'image', check: 'check', cross: 'x', dot: 'circle-dot', redact: 'redact' };
const esc = escapeHtml;

export function createSidebar(P) {
  const rail = h('div.ps-rail'); const panel = h('div.ps-panel'); const head = h('div.ps-head'); const body = h('div.ps-body'); panel.append(head, body);
  const el = h('div.ps', rail, panel);
  // On phones the panel covers the page, so it starts closed and closes again once a page is picked.
  let tab = P.settings.get('pdf.sidebar', 'pages'); let open = device.phone ? false : P.settings.get('pdf.sidebarOpen', true); const dirty = new Set(TABS.map((t) => t[0]));
  const btns = {};
  for (const [id, ic, label] of TABS) { const b = h('button', { type: 'button', title: label, onclick: () => show(id, true) }, icon(ic, 18), h('span', label)); btns[id] = b; rail.append(b); }
  function show(id, fromRail = false) {
    if (fromRail && id === tab && open) { open = false; } else { tab = id; open = true; }
    P.settings.set('pdf.sidebar', tab); if (!device.phone) P.settings.set('pdf.sidebarOpen', open);
    for (const [k, b] of Object.entries(btns)) b.classList.toggle('on', open && k === tab);
    panel.classList.toggle('hidden', !open); P.onResize?.();
    if (open) { dirty.add(tab); render(); }
  }
  let seq = 0; // each render gets a number, so a slow one that finishes after a newer one adds nothing
  function render() {
    if (!open || !dirty.has(tab)) return; dirty.delete(tab);
    const r = RENDER[tab]; clear(head); clear(body); seq++; r();
  }
  /** Something changed: 'pages' | 'marks' | 'page' | 'fields' | 'doc' | 'outline' */
  function refresh(what = 'doc') {
    if (what === 'page') { markCurrent(); if (device.phone && open && tab !== 'form' && tab !== 'ask') show(tab, true); return; }
    if (what === 'marks') { if (tab === 'pages' && open && body.querySelector('.ps-thumbs')) P.thumbs.redraw(body); dirty.add('comments'); if (tab === 'comments') render(); return; }
    if (what === 'fields') { dirty.add('form'); if (tab === 'form' && !document.activeElement?.closest?.('.ps-form')) render(); return; }
    if (what === 'pages') { for (const k of ['pages', 'comments', 'outline', 'search', 'form']) dirty.add(k); }
    else for (const t of TABS) dirty.add(t[0]);
    if (what === 'doc') { find = { q: '', results: [], cur: -1 }; chat = []; P.setFind(null); }
    render();
  }

  /* ---------------- Pages ---------------- */
  let pageSel = new Set();
  function renderPages() {
    const d = P.doc(); head.append(h('div.ps-title', 'Pages'), h('span.ps-count', d ? `${d.pages.length}` : ''), h('div.spacer'), iconBtn('layout-grid', 'Organize pages (rotate, reorder, delete, split…)', () => P.organize()));
    if (!d) return;
    const list = h('div.ps-thumbs'); body.append(list);
    d.pages.forEach((pe, k) => {
      const item = h('div.ps-th', { draggable: true, dataset: { k } }, P.thumbs.thumb(pe, 128), h('div.ps-thn', String(k + 1)));
      item.classList.toggle('cur', k === P.current()); item.classList.toggle('sel', pageSel.has(pe.id));
      item.addEventListener('click', (e) => {
        if (e.ctrlKey || e.metaKey) { pageSel.has(pe.id) ? pageSel.delete(pe.id) : pageSel.add(pe.id); }
        else if (e.shiftKey) { const cur = P.current(); const [a, b] = [Math.min(cur, k), Math.max(cur, k)]; for (let i = a; i <= b; i++) pageSel.add(d.pages[i].id); }
        else { pageSel = new Set(); P.goTo(k); }
        for (const t of list.children) t.classList.toggle('sel', pageSel.has(d.pages[+t.dataset.k]?.id));
      });
      item.addEventListener('contextmenu', (e) => { const ids = pageSel.has(pe.id) ? [...pageSel] : [pe.id]; P.pageMenu(e, ids.map((id) => d.pages.findIndex((p) => p.id === id)).filter((i) => i >= 0)); });
      item.addEventListener('dragstart', (e) => { e.dataTransfer.setData('application/x-enterprise-page', String(k)); e.dataTransfer.effectAllowed = 'move'; item.classList.add('dragging'); });
      item.addEventListener('dragend', () => item.classList.remove('dragging'));
      item.addEventListener('dragover', (e) => { if (!e.dataTransfer.types.includes('application/x-enterprise-page')) return; e.preventDefault(); const r = item.getBoundingClientRect(); const after = e.clientY > r.top + r.height / 2; item.classList.toggle('drop-before', !after); item.classList.toggle('drop-after', after); });
      item.addEventListener('dragleave', () => item.classList.remove('drop-before', 'drop-after'));
      item.addEventListener('drop', (e) => {
        e.preventDefault(); e.stopPropagation(); item.classList.remove('drop-before', 'drop-after');
        const from = +e.dataTransfer.getData('application/x-enterprise-page'); if (Number.isNaN(from)) return;
        const r = item.getBoundingClientRect(); const to = k + (e.clientY > r.top + r.height / 2 ? 1 : 0);
        const ids = pageSel.has(d.pages[from].id) && pageSel.size > 1 ? d.pages.map((p, i) => (pageSel.has(p.id) ? i : -1)).filter((i) => i >= 0) : [from];
        P.movePages(ids, to);
      });
      list.append(item);
    });
    requestAnimationFrame(markCurrent);
  }
  function markCurrent() {
    if (tab !== 'pages' || !open) return; const cur = P.current(); let target = null;
    for (const t of body.querySelectorAll('.ps-th')) { const on = +t.dataset.k === cur; t.classList.toggle('cur', on); if (on) target = t; }
    if (target) { const r = target.getBoundingClientRect(), b = body.getBoundingClientRect(); if (r.top < b.top || r.bottom > b.bottom) target.scrollIntoView({ block: 'nearest' }); }
  }

  /* ---------------- Bookmarks ---------------- */
  async function renderOutline() {
    head.append(h('div.ps-title', 'Bookmarks'));
    const d = P.doc(); if (!d) return; body.append(h('div.ps-loading', spinner(16)));
    const my = seq; const trees = await P.outline(); if (tab !== 'outline' || my !== seq) return; clear(body);
    if (!trees.length) { body.append(emptyState({ icon: 'bookmark', title: 'No bookmarks', text: 'This PDF has no table of contents. Use the Pages tab or Search to find your way around.' })); return; }
    const walk = (items, depth) => items.map((o) => {
      const kids = o.items?.length ? h('div.ps-ol-kids', walk(o.items, depth + 1)) : null; let openK = depth < 1;
      if (kids && !openK) kids.style.display = 'none';
      const tw = kids ? h('button.ps-ol-tw', { type: 'button', onclick: (e) => { e.stopPropagation(); openK = !openK; kids.style.display = openK ? '' : 'none'; tw.classList.toggle('open', openK); } }, icon('chevron-right', 13)) : h('span.ps-ol-tw');
      if (openK) tw.classList.add('open');
      const row = h('div.ps-ol-row', { title: o.title, onclick: () => { if (o.docPage != null) P.goTo(o.docPage); else if (o.url) P.openLink(o.url); }, style: { paddingLeft: 4 + depth * 14 + 'px' } }, tw, h('span.ps-ol-t', o.title), o.docPage != null ? h('span.ps-ol-p', String(o.docPage + 1)) : null);
      if (o.docPage == null && !o.url) row.classList.add('dim');
      return h('div', row, kids);
    });
    for (const t of trees) { if (trees.length > 1) body.append(h('div.ps-ol-file', icon('file-text', 13), t.name)); body.append(...walk(t.items, 0)); }
  }

  /* ---------------- Search ---------------- */
  let find = { q: '', results: [], cur: -1, caseS: false, whole: false };
  const rectCache = new Map(); // `${pageId}:${start}:${end}` -> rects
  function renderSearch() {
    head.append(h('div.ps-title', 'Search'));
    const d = P.doc(); if (!d) return;
    const inp = textInput({ value: find.q, placeholder: 'Find in this PDF', onEnter: (v, e) => { if (v !== find.q) run(v); else step(e.shiftKey ? -1 : 1); } });
    inp.addEventListener('input', debounce(() => run(inp.value), 260));
    inp.addEventListener('keydown', (e) => { if (e.key === 'Escape') { inp.value = ''; run(''); } });
    const opts = h('div.ps-row', toggle({ value: find.caseS, label: 'Match case', onChange: (v) => { find.caseS = v; run(inp.value, true); } }), toggle({ value: find.whole, label: 'Whole words', onChange: (v) => { find.whole = v; run(inp.value, true); } }));
    const status = h('div.ps-status'); const list = h('div.ps-results'); const actions = h('div.ps-row.ps-actions');
    body.append(h('div.ps-search', icon('search', 14, 'ico'), inp), opts, status, actions, list);
    setTimeout(() => { inp.focus(); inp.select(); }, 30);
    const draw = () => {
      clear(list); clear(actions); const n = find.results.length;
      status.textContent = !find.q ? 'Type a word or phrase. Press Enter for the next match.' : find.busy ? 'Searching…' : n ? `${n >= 2000 ? '2000+' : n} match${n === 1 ? '' : 'es'} on ${new Set(find.results.map((r) => r.k)).size} page${new Set(find.results.map((r) => r.k)).size === 1 ? '' : 's'}` : 'No matches. Scanned pages have no text to search.';
      if (n) actions.append(
        button({ icon: 'chevron-up', size: 'sm', title: 'Previous (Shift+Enter)', onClick: () => step(-1) }), button({ icon: 'chevron-down', size: 'sm', title: 'Next (Enter)', onClick: () => step(1) }), h('div.spacer'),
        button({ icon: 'highlighter', label: 'Highlight all', size: 'sm', onClick: () => markAll('highlight') }), button({ icon: 'redact', label: 'Redact all', size: 'sm', title: 'Mark every match for removal (apply redactions to really remove them)', onClick: () => markAll('redact') }));
      let lastK = -1;
      find.results.slice(0, 500).forEach((r, idx) => {
        if (r.k !== lastK) { list.append(h('div.ps-res-page', `Page ${r.k + 1}`)); lastK = r.k; }
        list.append(h('div.ps-res' + (idx === find.cur ? '.cur' : ''), { html: r.snip, onclick: () => go(idx) }));
      });
      if (n > 500) list.append(h('div.ps-status', `Showing the first 500. Refine your search to see the rest.`));
    };
    find.draw = draw; draw();
  }
  async function run(q, force) {
    if (q === find.q && !force) return; find.q = q; find.results = []; find.cur = -1; rectCache.clear();
    if (!q.trim()) { P.setFind(null); find.draw?.(); return; }
    const token = (find.token = {}); find.busy = true; find.draw?.();
    const texts = await P.allText(); if (find.token !== token) return;
    const src = q.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
    const re = new RegExp(find.whole ? `(?<![\\p{L}\\p{N}])${src}(?![\\p{L}\\p{N}])` : src, 'gu' + (find.caseS ? '' : 'i'));
    const d = P.doc();
    texts.forEach((t, k) => {
      if (find.results.length >= 2000) return; re.lastIndex = 0; let m;
      while ((m = re.exec(t)) && find.results.length < 2000) {
        const a = Math.max(0, m.index - 40), z = Math.min(t.length, m.index + m[0].length + 60);
        const snip = (a ? '…' : '') + esc(t.slice(a, m.index)).replace(/\s+/g, ' ') + '<b>' + esc(m[0]).replace(/\s+/g, ' ') + '</b>' + esc(t.slice(m.index + m[0].length, z)).replace(/\s+/g, ' ') + (z < t.length ? '…' : '');
        find.results.push({ k, page: d.pages[k].id, start: m.index, end: m.index + m[0].length, snip });
        if (!m[0].length) re.lastIndex++;
      }
    });
    find.busy = false;
    // Start at the first match on or after the page you're reading.
    const cur = P.current(); const first = find.results.findIndex((r) => r.k >= cur);
    find.draw?.(); if (find.results.length) go(first >= 0 ? first : 0, true); else P.setFind(null);
  }
  async function rectsOf(r) { const key = `${r.page}:${r.start}:${r.end}`; if (!rectCache.has(key)) rectCache.set(key, await P.textRects(r.page, r.start, r.end)); return rectCache.get(key); }
  async function go(idx, quiet = false) {
    if (!find.results.length) return; idx = (idx + find.results.length) % find.results.length; find.cur = idx; const r = find.results[idx];
    // Boxes for every match on this page and its neighbours.
    const byPage = new Map(); const near = find.results.filter((x) => Math.abs(x.k - r.k) <= 1);
    for (const x of near) { const rs = await rectsOf(x); const arr = byPage.get(x.page) || []; for (const q of rs) arr.push(q); byPage.set(x.page, arr); }
    if (find.cur !== idx) return;
    const pageRects = byPage.get(r.page) || []; const mine = await rectsOf(r); const k = pageRects.findIndex((q) => mine.length && q[0] === mine[0][0] && q[1] === mine[0][1]);
    P.setFind({ byPage: new Map([...byPage].map(([p, rs]) => [p, rs])), cur: { page: r.page, k } });
    P.goTo(r.k, { v: mine[0] ? mine[0][1] + mine[0][3] / 2 : null, center: true, smooth: !quiet });
    for (const [i, e] of [...body.querySelectorAll('.ps-res')].entries()) { e.classList.toggle('cur', i === idx); if (i === idx) e.scrollIntoView({ block: 'nearest' }); }
  }
  const step = (dir) => go(find.cur + dir);
  async function markAll(type) {
    const list = find.results; if (!list.length) return; const busy = toast(`Marking ${list.length} matches…`, { ms: 0 });
    try {
      const marks = []; const style = P.style(type);
      for (const r of list) { const rs = await rectsOf(r); if (rs.length) marks.push({ type, page: r.page, rects: rs, color: style.color, opacity: style.opacity, text: r.snip.replace(/<[^>]+>/g, '').slice(0, 200) }); }
      P.addMarks(marks, type === 'redact' ? 'Redact matches' : 'Highlight matches');
      toast(type === 'redact' ? `${marks.length} matches marked for redaction. Click “Apply redactions” to remove them for good.` : `${marks.length} matches highlighted.`, { kind: 'ok' });
    } finally { busy(); }
  }

  /* ---------------- Comments ---------------- */
  let filter = 'all';
  const FILTERS = { all: () => true, notes: (m) => m.type === 'note' || !!m.note, text: (m) => M.TEXT_MARKUPS.includes(m.type), draw: (m) => ['ink', 'rect', 'ellipse', 'line', 'arrow'].includes(m.type), boxes: (m) => m.type === 'text', stamps: (m) => m.type === 'stamp' || m.type === 'image', redact: (m) => m.type === 'redact' };
  function renderComments() {
    const d = P.doc(); head.append(h('div.ps-title', 'Comments'), h('div.spacer'),
      select({ value: filter, options: [{ value: 'all', label: 'All' }, { value: 'notes', label: 'Notes' }, { value: 'text', label: 'Highlights and lines' }, { value: 'draw', label: 'Drawings and shapes' }, { value: 'boxes', label: 'Text boxes' }, { value: 'stamps', label: 'Stamps and signatures' }, { value: 'redact', label: 'Redactions' }], onChange: (v) => { filter = v; dirty.add('comments'); render(); }, cls: 'select-sm' }),
      iconBtn('copy', 'Copy all comments as text', copyAll));
    if (!d) return;
    const order = new Map(d.pages.map((p, k) => [p.id, k]));
    const ms = d.marks.filter((m) => order.has(m.page) && FILTERS[filter](m)).sort((a, b) => order.get(a.page) - order.get(b.page) || M.markBox(a).y - M.markBox(b).y);
    if (!ms.length) { body.append(emptyState({ icon: 'message-square', title: filter === 'all' ? 'No comments yet' : 'Nothing here', text: 'Highlight text, add notes, draw or stamp, and everything shows up here so you can find it again.' })); return; }
    const sel = new Set(P.selected()); let lastK = -1;
    for (const m of ms) {
      const k = order.get(m.page); if (k !== lastK) { body.append(h('div.ps-res-page', `Page ${k + 1}`)); lastK = k; }
      const quote = M.TEXT_MARKUPS.includes(m.type) || m.type === 'redact' ? m.text : m.type === 'text' ? m.text : '';
      const card = h('div.ps-cm' + (sel.has(m.id) ? '.sel' : ''), { onclick: (e) => { if (e.target.closest('button, textarea')) return; P.select([m.id]); P.goTo(k, { v: M.markBox(m).y + M.markBox(m).h / 2, center: true, smooth: true }); } },
        h('div.ps-cm-top', h('span.ps-cm-ic', { style: { color: m.color && m.type !== 'redact' ? m.color : null } }, icon(MARK_ICONS[m.type] || 'circle-dot', 14)), h('span.ps-cm-type', M.markName(m)), h('span.ps-cm-meta', [m.author, m.date ? fmtDate(m.date) : ''].filter(Boolean).join(' · ')), h('div.spacer'),
          iconBtn('message-square', m.note ? 'Edit note' : 'Add a note', () => P.editNote(m)), iconBtn('trash', 'Delete', () => P.deleteMarks([m.id]))),
        quote ? h('div.ps-cm-quote', quote.length > 220 ? quote.slice(0, 217) + '…' : quote) : null,
        m.note ? h('div.ps-cm-note', m.note) : null);
      body.append(card);
    }
  }
  function copyAll() {
    const d = P.doc(); if (!d) return; const order = new Map(d.pages.map((p, k) => [p.id, k]));
    const lines = d.marks.filter((m) => order.has(m.page)).sort((a, b) => order.get(a.page) - order.get(b.page)).map((m) => `Page ${order.get(m.page) + 1} · ${M.markName(m)}${m.author ? ' · ' + m.author : ''}${m.text ? `\n  “${m.text}”` : ''}${m.note ? `\n  ${m.note}` : ''}`);
    copyText(`Comments on ${d.name}\n\n${lines.join('\n\n')}`); toast('Comments copied.', { kind: 'ok' });
  }

  /* ---------------- Form ---------------- */
  async function renderForm() {
    head.append(h('div.ps-title', 'Form'));
    const d = P.doc(); if (!d) return; body.append(h('div.ps-loading', spinner(16)));
    const my = seq; const fields = await P.fields(); if (tab !== 'form' || my !== seq) return; clear(body);
    if (!fields.length) {
      body.append(emptyState({ icon: 'list-checks', title: 'No fillable fields', text: 'You can still fill in this PDF: use Text to type anywhere, the date tool for today’s date, and ✓ ✗ • to tick boxes. Sign with Sign.', actions: [button({ icon: 'type', label: 'Add text', size: 'sm', onClick: () => P.setTool('text') }), button({ icon: 'signature', label: 'Sign', size: 'sm', onClick: () => P.sign() })] }));
      return;
    }
    const req = fields.filter((f) => f.required); const empty = req.filter((f) => isEmpty(f));
    head.append(h('span.ps-count', `${fields.length}`), h('div.spacer'), iconBtn('wand', 'Fill in from my details', () => P.autofill(fields)), iconBtn('eraser', 'Clear the form', () => P.clearForm(fields)));
    if (req.length) body.append(h('div.ps-status' + (empty.length ? '.warn' : '.ok'), empty.length ? `${empty.length} required field${empty.length === 1 ? '' : 's'} still empty.` : 'All required fields are filled in.'));
    const wrap = h('div.ps-form'); body.append(wrap);
    for (const f of fields) {
      const label = (f.label || f.name).replace(/[_.]+/g, ' ').replace(/\s+/g, ' ').trim();
      let ctl;
      if (f.type === 'text') { const value = Array.isArray(f.value) ? f.value.join(', ') : String(f.value ?? ''); ctl = f.multiLine ? textArea({ value, rows: 3, onInput: (v) => P.setField(f.key, v, 'text') }) : textInput({ value, onInput: (v) => P.setField(f.key, v, 'text') }); ctl.disabled = f.readOnly; }
      else if (f.type === 'checkbox') ctl = toggle({ value: !!f.value && f.value !== 'Off', onChange: (v) => P.setField(f.key, v ? f.on : false, 'check') });
      else if (f.type === 'radio' || f.type === 'choice') ctl = select({ value: Array.isArray(f.value) ? f.value[0] : f.value ?? '', options: [{ value: '', label: '—' }, ...f.options.map((o) => ({ value: o, label: o }))], onChange: (v) => P.setField(f.key, f.type === 'radio' ? v || 'Off' : v, f.type === 'radio' ? 'check' : 'choice') });
      else continue;
      const row = h('label.ps-field' + (f.required && isEmpty(f) ? '.empty' : ''), h('div.ps-field-l', h('span', label + (f.required ? ' *' : '')), h('button.ps-field-p', { type: 'button', title: 'Show on the page', onclick: (e) => { e.preventDefault(); P.goTo(f.page); P.focusField(f.key); } }, `p. ${f.page + 1}`)), ctl);
      wrap.append(row);
    }
  }
  const isEmpty = (f) => f.type === 'checkbox' || f.type === 'radio' ? !f.value || f.value === 'Off' : !String(Array.isArray(f.value) ? f.value.join('') : f.value ?? '').trim();

  /* ---------------- Ask AI ---------------- */
  let chat = [];
  function renderAsk() {
    head.append(h('div.ps-title', 'Ask AI'), h('div.spacer'), iconBtn('rotate-ccw', 'Clear the conversation', () => { chat = []; dirty.add('ask'); render(); }));
    const d = P.doc(); if (!d) return;
    const has = ai.hasAny('chat');
    const tools = h('div.ps-ask-tools',
      button({ icon: 'list', label: 'Summarize', size: 'sm', onClick: () => summarize() }),
      button({ icon: 'calendar', label: 'Dates & amounts', size: 'sm', onClick: () => facts() }));
    const log = h('div.ps-chat'); const inp = textInput({ placeholder: 'Ask about this PDF…', onEnter: (v) => { if (v.trim()) { inp.value = ''; ask(v.trim()); } } });
    body.append(...[tools, has ? null : h('div.ps-note', icon('info', 13), h('span', 'No AI model is set up, so answers show the matching parts of the PDF. ', h('a', { href: '#', onclick: (e) => { e.preventDefault(); P.runCommand('settings.ai'); } }, 'Set up AI'))), log, h('div.ps-ask-input', inp, iconBtn('send', 'Ask', () => { if (inp.value.trim()) { const v = inp.value.trim(); inp.value = ''; ask(v); } }))].filter(Boolean));
    const draw = () => {
      clear(log);
      if (!chat.length) log.append(h('div.ps-ask-empty', h('div', 'Ask anything about this document. Answers point to the pages they come from, so you can check them.'), ...['What is this document about?', 'What are the deadlines?', 'Who are the people or companies involved?'].map((q) => h('button.ps-ask-chip', { type: 'button', onclick: () => ask(q) }, q))));
      for (const m of chat) log.append(m.role === 'user' ? h('div.ps-msg.user', m.text) : h('div.ps-msg.ai', m.busy ? h('span.ps-dots', spinner(14), ' Reading…') : m.node || renderAnswer(m.text)));
      log.scrollTop = log.scrollHeight;
    };
    chatDraw = draw; draw();
  }
  let chatDraw = null;
  const say = (msg) => { chat.push(msg); chatDraw?.(); return msg; };
  function renderAnswer(text) {
    const out = h('div.ps-ans');
    for (const para of text.split(/\n{2,}/)) {
      const p = h(/^\s*[-•*]\s/m.test(para) ? 'div.ps-ans-list' : 'p');
      for (const line of para.split('\n')) {
        const ln = h('div'); for (const part of AI.citeParts(line.replace(/^\s*[-•*]\s+/, '• '))) ln.append(part.page != null ? h('button.ps-cite', { type: 'button', title: 'Go to the page', onclick: () => P.goTo(Math.min(P.doc().pages.length - 1, part.page)) }, `p. ${part.page + 1}`) : document.createTextNode(part.text));
        p.append(ln);
      }
      out.append(p);
    }
    out.append(h('div.ps-ans-actions', iconBtn('copy', 'Copy', () => { copyText(text); toast('Copied.', { kind: 'ok' }); }), iconBtn('file-text', 'Send to Writings', () => P.shell.send('writings', { kind: 'markdown', title: 'Notes on ' + P.doc().name, markdown: text }))));
    return out;
  }
  async function ask(q) {
    say({ role: 'user', text: q }); const m = say({ role: 'ai', busy: true });
    try {
      const texts = await P.allText(); const passages = AI.bestPassages(AI.chunks(texts), q, 6);
      if (!passages.length) { m.text = texts.join('').trim() ? 'I couldn’t find anything about that in this PDF.' : 'This PDF has no text I can read (it may be a scan).'; }
      else if (ai.hasAny('chat')) m.text = (await ai.complete(AI.askPrompt(q, passages, P.doc().name), { temperature: 0.2, maxTokens: 700 })).trim();
      else { m.node = h('div.ps-ans', h('p', 'These parts of the PDF match your question best:'), ...passages.slice(0, 4).map((p) => h('div.ps-pass', h('button.ps-cite', { type: 'button', onclick: () => P.goTo(p.page) }, `p. ${p.page + 1}`), h('span', p.text.length > 300 ? p.text.slice(0, 297) + '…' : p.text)))); }
    } catch (e) { m.text = 'Something went wrong: ' + e.message; }
    m.busy = false; chatDraw?.();
  }
  async function summarize() {
    say({ role: 'user', text: 'Summarize this PDF' }); const m = say({ role: 'ai', busy: true });
    try {
      const texts = await P.allText();
      if (!texts.join('').trim()) m.text = 'This PDF has no text I can read (it may be a scan).';
      else if (ai.hasAny('chat')) {
        const parts = AI.summaryParts(texts); const name = P.doc().name; const outs = [];
        for (let i = 0; i < parts.length && i < 12; i++) outs.push((await ai.complete(AI.summaryPrompt(parts[i], name, { part: i + 1, parts: parts.length }), { temperature: 0.2, maxTokens: 600 })).trim());
        m.text = outs.length > 1 ? (await ai.complete(AI.combinePrompt(outs, name), { temperature: 0.2, maxTokens: 800 })).trim() : outs[0];
      } else { const s = AI.quickSummary(texts, 7); m.text = 'The most important sentences (picked on this computer, no AI model needed):\n\n' + s.map((x) => `- ${x.text} (p. ${x.page + 1})`).join('\n'); }
    } catch (e) { m.text = 'Something went wrong: ' + e.message; }
    m.busy = false; chatDraw?.();
  }
  async function facts() {
    say({ role: 'user', text: 'Find the dates, amounts and contacts' }); const m = say({ role: 'ai', busy: true });
    const F = AI.keyFacts(await P.allText()); const node = h('div.ps-ans');
    let any = false;
    for (const k of ['deadlines', 'dates', 'money', 'percent', 'emails', 'phones', 'links']) {
      const g = F[k]; if (!g?.items.length) continue; any = true;
      node.append(h('div.ps-fact-h', g.label));
      for (const it of g.items.slice(0, 15)) node.append(h('div.ps-fact', { title: it.context }, h('span', it.value), h('span.spacer'), ...it.pages.slice(0, 4).map((p) => h('button.ps-cite', { type: 'button', onclick: () => P.goTo(p) }, `p. ${p + 1}`))));
    }
    if (!any) node.append(h('p', 'I didn’t find any dates, amounts, email addresses or phone numbers.'));
    m.node = node; m.busy = false; chatDraw?.();
  }

  const RENDER = { pages: renderPages, outline: renderOutline, search: renderSearch, comments: renderComments, form: renderForm, ask: renderAsk };
  show(tab); if (!open) panel.classList.add('hidden');
  for (const [k, b] of Object.entries(btns)) b.classList.toggle('on', open && k === tab);
  return { el, refresh, show: (id) => show(id), get tab() { return open ? tab : null; }, find: (q) => { show('search'); if (q != null) setTimeout(() => { const i = body.querySelector('.ps-search input'); if (i) { i.value = q; run(q); } }, 40); }, ask: (q) => { show('ask'); setTimeout(() => ask(q), 30); }, summarize: () => { show('ask'); setTimeout(summarize, 30); }, facts: () => { show('ask'); setTimeout(facts, 30); }, searchState: () => find, clearPageSel: () => { pageSel = new Set(); } };
}

export const SIDEBAR_CSS = `
.ps { display: flex; flex: none; min-height: 0; }
.ps-rail { width: 64px; flex: none; background: var(--bg-1); border-right: 1px solid var(--line); display: flex; flex-direction: column; padding: 6px 0; gap: 2px; }
.ps-rail button { display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 9px 2px 8px; border: 0; background: none; color: var(--text-3); font-size: 10.5px; position: relative; }
.ps-rail button:hover { color: var(--text); background: var(--bg-2); }
.ps-rail button.on { color: var(--text); background: var(--bg-2); }
.ps-rail button.on::before { content: ''; position: absolute; left: 0; top: 8px; bottom: 8px; width: 3px; border-radius: 0 3px 3px 0; background: var(--accent); }
.ps-panel { width: 272px; flex: none; background: var(--bg-1); border-right: 1px solid var(--line); display: flex; flex-direction: column; min-height: 0; }
.ps-panel.hidden { display: none; }
@media (max-width: 760px) and (min-height: 501px) { .ps { position: relative; z-index: 30; } .ps-rail { width: 56px; } .ps-rail button { font-size: 9.5px; } .ps-panel { position: absolute; left: 56px; top: 0; bottom: 0; width: min(300px, calc(100vw - 72px)); box-shadow: var(--shadow); } }
.ps-head { display: flex; align-items: center; gap: 6px; padding: 8px 10px 8px 14px; border-bottom: 1px solid var(--line); min-height: 42px; }
.ps-title { font-weight: 600; font-size: 13px; }
.ps-count { font-size: 11px; color: var(--text-3); background: var(--bg-3); border-radius: 9px; padding: 1px 7px; }
.ps-body { flex: 1; overflow-y: auto; padding: 10px; display: flex; flex-direction: column; gap: 8px; min-height: 0; }
.ps-loading { display: grid; place-items: center; padding: 30px; }
.ps-thumbs { display: flex; flex-direction: column; gap: 12px; padding: 6px 0 20px; }
.ps-th { display: flex; flex-direction: column; align-items: center; gap: 5px; cursor: pointer; padding: 6px 4px; border-radius: 8px; position: relative; }
.ps-th:hover { background: var(--bg-2); }
.ps-th .pt-paper { outline: 2px solid transparent; outline-offset: 2px; }
.ps-th.cur .pt-paper { outline-color: var(--accent); }
.ps-th.sel { background: rgba(var(--accent-rgb), .14); }
.ps-th.dragging { opacity: .4; }
.ps-th.drop-before::before, .ps-th.drop-after::after { content: ''; position: absolute; left: 10px; right: 10px; height: 3px; border-radius: 2px; background: var(--accent); }
.ps-th.drop-before::before { top: -7px; } .ps-th.drop-after::after { bottom: -7px; }
.ps-thn { font-size: 11px; color: var(--text-3); }
.ps-th.cur .ps-thn { color: var(--text); font-weight: 600; }
.ps-ol-file { display: flex; align-items: center; gap: 6px; font-size: 11px; color: var(--text-3); text-transform: uppercase; letter-spacing: .04em; margin: 8px 0 2px; }
.ps-ol-row { display: flex; align-items: center; gap: 2px; padding: 5px 6px; border-radius: 6px; cursor: pointer; font-size: 12.5px; }
.ps-ol-row:hover { background: var(--bg-2); }
.ps-ol-row.dim { color: var(--text-3); cursor: default; }
.ps-ol-tw { width: 18px; height: 18px; flex: none; border: 0; background: none; color: var(--text-3); display: inline-flex; align-items: center; justify-content: center; padding: 0; }
.ps-ol-tw svg { transition: transform .12s; } .ps-ol-tw.open svg { transform: rotate(90deg); }
.ps-ol-t { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ps-ol-p { font-size: 11px; color: var(--text-3); }
.ps-search { position: relative; }
.ps-search .input { width: 100%; padding-left: 30px; }
.ps-search .ico { position: absolute; left: 9px; top: 50%; transform: translateY(-50%); color: var(--text-3); pointer-events: none; }
.ps-row { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; font-size: 12px; }
.ps-actions { gap: 4px; }
.ps-status { font-size: 12px; color: var(--text-3); }
.ps-status.warn { color: var(--warn); } .ps-status.ok { color: var(--ok); }
.ps-results { display: flex; flex-direction: column; gap: 2px; }
.ps-res-page { font-size: 11px; font-weight: 600; color: var(--text-3); text-transform: uppercase; letter-spacing: .04em; margin: 8px 2px 2px; }
.ps-res { font-size: 12px; line-height: 1.45; padding: 6px 8px; border-radius: 6px; cursor: pointer; color: var(--text-2); word-break: break-word; }
.ps-res b { color: var(--text); background: rgba(255, 196, 0, .35); border-radius: 2px; font-weight: 600; }
.ps-res:hover { background: var(--bg-2); } .ps-res.cur { background: rgba(var(--accent-rgb), .16); color: var(--text); }
.ps-cm { background: var(--bg-2); border: 1px solid var(--line); border-radius: 8px; padding: 8px 8px 8px 10px; display: flex; flex-direction: column; gap: 5px; cursor: pointer; }
.ps-cm:hover { border-color: var(--line-2); } .ps-cm.sel { border-color: var(--accent); }
.ps-cm-top { display: flex; align-items: center; gap: 6px; font-size: 12px; }
.ps-cm-top .icon-btn { width: 24px; height: 24px; opacity: 0; } .ps-cm:hover .ps-cm-top .icon-btn { opacity: 1; }
.ps-cm-ic { display: inline-flex; color: var(--text-2); }
.ps-cm-type { font-weight: 600; }
.ps-cm-meta { color: var(--text-3); font-size: 11px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
.ps-cm-quote { font-size: 12px; color: var(--text-2); border-left: 2px solid var(--line-2); padding-left: 8px; font-style: italic; word-break: break-word; }
.ps-cm-note { font-size: 12.5px; white-space: pre-wrap; word-break: break-word; }
.ps-form { display: flex; flex-direction: column; gap: 10px; }
.ps-field { display: flex; flex-direction: column; gap: 4px; font-size: 12px; }
.ps-field .input, .ps-field .select { width: 100%; }
.ps-field textarea.input { resize: vertical; min-height: 54px; font: inherit; line-height: 1.4; }
.ps-field-l { display: flex; align-items: center; gap: 6px; color: var(--text-2); }
.ps-field-l > span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ps-field.empty .ps-field-l > span { color: var(--warn); }
.ps-field-p { border: 0; background: var(--bg-3); color: var(--text-3); font-size: 10.5px; border-radius: 5px; padding: 1px 6px; }
.ps-field-p:hover { color: var(--text); }
.ps-ask-tools { display: flex; gap: 6px; flex-wrap: wrap; }
.ps-note { display: flex; gap: 6px; font-size: 11.5px; color: var(--text-3); background: var(--bg-2); border-radius: 8px; padding: 7px 9px; align-items: flex-start; }
.ps-note a { color: var(--accent); }
.ps-chat { flex: 1; display: flex; flex-direction: column; gap: 8px; min-height: 120px; }
.ps-msg { font-size: 12.5px; line-height: 1.5; border-radius: 10px; padding: 8px 10px; word-break: break-word; }
.ps-msg.user { align-self: flex-end; background: rgba(var(--accent-rgb), .2); max-width: 88%; }
.ps-msg.ai { background: var(--bg-2); border: 1px solid var(--line); }
.ps-ans p { margin: 0 0 6px; } .ps-ans-list { display: flex; flex-direction: column; gap: 4px; margin-bottom: 6px; }
.ps-ans-actions { display: flex; gap: 2px; justify-content: flex-end; margin-top: 2px; }
.ps-ans-actions .icon-btn { width: 24px; height: 24px; }
.ps-cite { border: 0; background: rgba(var(--accent-rgb), .18); color: var(--text); font-size: 10.5px; border-radius: 5px; padding: 0 5px; margin: 0 2px; line-height: 17px; cursor: pointer; }
.ps-cite:hover { background: rgba(var(--accent-rgb), .32); }
.ps-pass { display: flex; gap: 6px; align-items: flex-start; font-size: 12px; color: var(--text-2); margin: 6px 0; }
.ps-fact-h { font-weight: 600; font-size: 12px; margin: 8px 0 3px; }
.ps-fact { display: flex; align-items: center; gap: 4px; font-size: 12px; padding: 2px 0; }
.ps-fact > span:first-child { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.ps-ask-empty { display: flex; flex-direction: column; gap: 6px; font-size: 12px; color: var(--text-3); }
.ps-ask-chip { text-align: left; border: 1px solid var(--line-2); background: var(--bg-2); color: var(--text-2); border-radius: 8px; padding: 6px 9px; font-size: 12px; }
.ps-ask-chip:hover { color: var(--text); border-color: var(--accent); }
.ps-ask-input { display: flex; gap: 4px; position: sticky; bottom: -10px; background: var(--bg-1); padding: 6px 0 2px; }
.ps-ask-input .input { flex: 1; }
.ps-dots { display: inline-flex; align-items: center; gap: 6px; color: var(--text-3); }
`;
