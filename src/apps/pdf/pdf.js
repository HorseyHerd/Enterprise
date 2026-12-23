// Enterprise PDF: open, read, mark up, fill in, sign, organize, combine and protect PDFs. The original files never
// change: your markups, form answers and page changes are kept in the project, and you download a new PDF when
// you're ready. AI helps (summaries, answers with page references, finding dates and amounts), but you decide.
import { h, clear, injectCSS, clamp, debounce, isTyping, pickFiles, fmtDate, uid, copyText, loadImage } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { button, iconBtn, sep, dropdown, contextMenu, showMenu, popover, modal, ask, confirmDialog, toast, select as selectBox, num, toggle, textInput, textArea, slider, progress, closePopovers } from '../../core/ui.js';
import { JsonHistory, restoreInto } from '../../core/history.js';
import { settings } from '../../core/settings.js';
import { commands } from '../../core/commands.js';
import { registerFonts } from '../../core/fonts.js';
import { ai } from '../../ai/ai.js';
import { learn } from '../../core/learn.js';
import { zip } from '../../core/zip.js';
import * as M from './model.js';
import * as K from './markup.js';
import * as E from './engine.js';
import * as X from './save.js';
import * as AI from './pdf-ai.js';
import { createViewer, TEXT_TOOLS } from './viewer.js';
import { createThumbs, THUMB_CSS } from './thumbs.js';
import { createSidebar, SIDEBAR_CSS } from './sidebar.js';
import { createOrganizer, ORGANIZE_CSS } from './organize.js';
import { signatureDialog, savedSignatures, removeSignature, SIGN_CSS } from './sign.js';

const TOOLS = {
  select: ['mouse-pointer-2', 'Select', 'V'], hand: ['hand', 'Hand (drag to move around)', 'H'],
  highlight: ['highlighter', 'Highlight', 'U'], underline: ['underline', 'Underline'], strike: ['strikethrough', 'Strikethrough'], squiggly: ['spell-check', 'Squiggly underline'],
  text: ['type', 'Text box', 'T'], date: ['calendar', 'Today’s date'], note: ['sticky-note', 'Note', 'N'],
  pen: ['pencil', 'Pen', 'P'], marker: ['brush', 'Marker', 'M'],
  rect: ['square', 'Rectangle', 'R'], ellipse: ['circle', 'Oval', 'O'], line: ['minus', 'Line', 'L'], arrow: ['move-right', 'Arrow', 'A'],
  check: ['check', 'Check mark'], cross: ['x', 'Cross'], dot: ['circle-dot', 'Dot'],
  stamp: ['stamp', 'Stamp', 'K'], redact: ['redact', 'Redact'],
};
const GROUPS = [['highlight', 'underline', 'strike', 'squiggly'], ['text', 'date', 'note'], ['pen', 'marker'], ['rect', 'ellipse', 'line', 'arrow'], ['check', 'cross', 'dot']];
const GROUP_LABELS = ['Highlight', 'Text', 'Draw', 'Shapes', 'Fill'];
const ONCE = new Set(['text', 'date', 'note', 'stamp']); // go back to Select after one use
const KEYS = { v: 'select', h: 'hand', u: 'highlight', t: 'text', n: 'note', p: 'pen', m: 'marker', r: 'rect', o: 'ellipse', l: 'line', a: 'arrow', k: 'stamp' };
const DEFAULT_STYLES = {
  highlight: { color: '#ffd84d', opacity: 1 }, underline: { color: '#2f6fdf', opacity: 1 }, strike: { color: '#d93636', opacity: 1 }, squiggly: { color: '#e0731a', opacity: 1 }, redact: { color: '#000000', opacity: 1 },
  pen: { color: '#1a3d8f', width: 2, opacity: 1 }, marker: { color: '#ffd84d', width: 14, opacity: 1 },
  rect: { color: '#d93636', width: 2, opacity: 1, fill: null }, ellipse: { color: '#d93636', width: 2, opacity: 1, fill: null }, line: { color: '#d93636', width: 2, opacity: 1 }, arrow: { color: '#d93636', width: 2, opacity: 1 },
  text: { color: '#111111', size: 12, font: 'sans', bold: false }, note: { color: '#ffd84d' }, stamp: { kind: 'approved', withDate: true, name: '' },
  check: { color: '#111111', size: 14 }, cross: { color: '#111111', size: 14 }, dot: { color: '#111111', size: 14 },
};
const HL_COLORS = ['#ffd84d', '#8be38f', '#7cc8ff', '#ff94cc', '#ffb35c', '#c7a2ff'];
const INK_COLORS = ['#111111', '#1a3d8f', '#d93636', '#1f9d55', '#e0731a', '#7c4dd8', '#ffffff'];
const LANGS = ['English', 'Spanish', 'French', 'German', 'Portuguese', 'Italian', 'Chinese', 'Japanese', 'Korean', 'Arabic', 'Hindi', 'Russian'];
const PROFILE = [['name', 'Full name'], ['first', 'First name'], ['last', 'Last name'], ['email', 'Email'], ['phone', 'Phone'], ['company', 'Company'], ['title', 'Job title'], ['street', 'Street address'], ['city', 'City'], ['region', 'State or region'], ['postal', 'ZIP or postal code'], ['country', 'Country']];
const GUESS = [[/e-?mail/i, 'email'], [/phone|mobile|cell|\btel\b|telephone/i, 'phone'], [/first.?name|given.?name|\bfname\b|forename/i, 'first'], [/last.?name|surname|family.?name|\blname\b/i, 'last'], [/company|organi[sz]ation|employer|business.?name/i, 'company'], [/job.?title|position|occupation/i, 'title'], [/zip|postal|post.?code/i, 'postal'], [/country/i, 'country'], [/city|town/i, 'city'], [/\bstate\b|province|region|county/i, 'region'], [/street|address/i, 'street'], [/full.?name|your.?name|applicant|^name\b|\bname$/i, 'name'], [/^date$|today|date.?signed|signature.?date|^date\b/i, 'today']];

let pdfFontsP;
function registerPdfFonts() {
  if (pdfFontsP) return pdfFontsP;
  const base = new URL('vendor/pdfjs/standard_fonts/', document.baseURI).href;
  pdfFontsP = Promise.all([['Regular', 'normal', 'normal'], ['Bold', 'bold', 'normal'], ['Italic', 'normal', 'italic'], ['BoldItalic', 'bold', 'italic']].map(([f, weight, style]) => {
    const face = new FontFace('EPDF Sans', `url("${base}LiberationSans-${f}.ttf")`, { weight, style }); document.fonts.add(face); return face.load().catch(() => null);
  }));
  return pdfFontsP;
}
const isPdf = (f) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name || '');
const stripExt = (n) => String(n || 'Document').replace(/\.[a-z0-9]{2,5}$/i, '');
const safeName = (n) => stripExt(n).replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Document';
const clone = (o) => JSON.parse(JSON.stringify(o));

export default async function create(ctx) {
  injectCSS('pdf', CSS + THUMB_CSS + SIDEBAR_CSS + ORGANIZE_CSS + SIGN_CSS); registerFonts(); registerPdfFonts();
  const { project, shell, platform } = ctx;
  const blank = () => ({ docs: [], active: null, sigAssets: {} });
  let st = project.data('pdf', blank); st.sigAssets ||= {};
  let doc = null, tool = 'select', selection = [], placing = null, clip = null, pasteN = 0, curText = { k: -1, text: '' };
  const opened = new Map(); // assetId -> engine source
  const styles = settings.get('pdf.styles', {});
  const groupLast = settings.get('pdf.groupLast', {});
  const author = () => settings.get('pdf.author', '') || settings.get('pdf.profile', {}).name || '';

  /* ---------------- Sources ---------------- */
  const sourceOf = (srcId, d = doc) => { const s = d?.sources[srcId]; return s ? opened.get(s.assetId) || null : null; };
  async function sourceAsync(srcId, d = doc) {
    const s = d?.sources[srcId]; if (!s) throw new Error('A file this PDF uses is missing.');
    if (opened.has(s.assetId)) return opened.get(s.assetId);
    const S = await E.open(s.assetId, s.name); opened.set(s.assetId, S); if (S.encrypted) s.locked = true;
    return S;
  }
  async function openSources(d) {
    const bad = [];
    for (const id of Object.keys(d.sources)) { try { await sourceAsync(id, d); } catch (e) { bad.push(d.sources[id].name + ': ' + e.message); } }
    if (bad.length) toast(bad.length === 1 ? bad[0] : `${bad.length} files couldn’t be opened.`, { kind: 'error', ms: 7000 });
  }
  const relayoutSoon = debounce(() => { if (!doc) return; viewer.refit(); viewer.layout(); sidebar.refresh('pages'); }, 300);
  async function loadInfo(d) {
    // Sizes of the pages you'll see first, then everything else in the background.
    const first = d.pages.slice(Math.max(0, (d.view?.page || 0) - 2), (d.view?.page || 0) + 6).filter((p) => !p.blank);
    await Promise.all(first.map(async (pe) => { const S = sourceOf(pe.src, d); if (S) await E.pageInfo(S, pe.i).catch(() => {}); }));
    for (const id of Object.keys(d.sources)) { const S = sourceOf(id, d); if (S) E.allInfo(S, () => { if (doc === d) relayoutSoon(); }).catch(() => {}); }
  }
  async function pageText(k, d = doc) { const pe = d?.pages[k]; if (!pe || pe.blank) return ''; const S = await sourceAsync(pe.src, d); return (await E.text(S, pe.i)).str; }
  async function allText() { const d = doc; const out = []; for (let k = 0; k < (d?.pages.length || 0); k++) out.push(await pageText(k, d).catch(() => '')); return out; }
  const pageTextSoon = debounce(async () => { if (!doc) return; const k = viewer.current; curText = { k, text: await pageText(k).catch(() => '') }; }, 300);
  async function ensureUrls(d = doc) { const ids = [...new Set((d?.marks || []).filter((m) => m.asset).map((m) => m.asset))]; const fresh = ids.filter((id) => !project.assets.urlSync(id)); if (!fresh.length) return; await Promise.all(fresh.map((id) => project.assets.url(id))); if (doc === d) { viewer.drawMarks(); sidebar.refresh('marks'); } }

  /* ---------------- History and editing ---------------- */
  const history = new JsonHistory(() => doc, (d) => { restoreInto(doc, d); afterRestore(); }, { limit: 200, onChange: () => updateUndo() });
  const touch = () => { if (!doc) return; doc.updated = Date.now(); project.touch('pdf'); };
  function afterRestore() {
    const ids = new Set(doc.marks.map((m) => m.id)); selection = selection.filter((id) => ids.has(id));
    openSources(doc).then(() => { viewer.layout(); viewer.invalidate(); });
    viewer.layout(); viewer.drawMarks(); viewer.syncAll(); sidebar.refresh('pages'); sidebar.refresh('fields'); organizer.refresh(); renderOptions(); updatePill(); titleInput.value = doc.name; touch(); ensureUrls();
  }
  function marksChanged(ids) { sidebar.refresh('marks'); organizer.redraw(ids); updateRedactCount(); }
  /** For the viewer: label = take an undo step first (null = the change is done, just redraw). */
  function commit(label, fn, ids) {
    if (!doc) return; if (label) history.checkpoint(label, { merge: false }); fn?.(); touch();
    if (label == null) { viewer.drawMarks(ids?.length ? ids : undefined); marksChanged(ids); if (selection.length) renderOptions(); }
  }
  function addMark(m, { label } = {}) {
    if (!doc) return null; const mk = { id: uid('mk'), date: Date.now(), author: author() || undefined, ...m };
    history.checkpoint(label || 'Add ' + M.markName(mk).toLowerCase(), { merge: false }); doc.marks.push(mk); touch();
    viewer.drawMarks([mk.page]); marksChanged([mk.page]);
    if (ONCE.has(tool)) setTool('select', { keepSel: true });
    learn.signal('pdf.markup'); if (mk.asset) ensureUrls();
    return mk;
  }
  function addMarks(list, label) {
    if (!doc || !list.length) return []; history.checkpoint(label || 'Add markups', { merge: false });
    const made = list.map((m) => ({ id: uid('mk'), date: Date.now(), author: author() || undefined, ...m })); doc.marks.push(...made); touch();
    const pages = [...new Set(made.map((m) => m.page))]; viewer.drawMarks(pages); marksChanged(pages); return made;
  }
  function deleteMarks(ids) {
    if (!doc || !ids.length) return; const set = new Set(ids); const pages = [...new Set(doc.marks.filter((m) => set.has(m.id)).map((m) => m.page))];
    history.checkpoint('Delete', { merge: false }); doc.marks = doc.marks.filter((m) => !set.has(m.id)); selection = selection.filter((id) => !set.has(id)); touch();
    viewer.drawMarks(pages); marksChanged(pages); renderOptions();
  }
  function editMarks(label, ids, fn, { merge = false } = {}) {
    const ms = doc.marks.filter((m) => ids.includes(m.id)); if (!ms.length) return;
    history.checkpoint(label, { merge }); for (const m of ms) { fn(m); if (m.type === 'text') m.h = K.textHeight(m); } touch();
    const pages = [...new Set(ms.map((m) => m.page))]; viewer.drawMarks(pages); marksChanged(pages);
  }
  function select(ids) { selection = [...new Set(ids)]; viewer.drawMarks(); renderOptions(); if (sidebar.tab === 'comments') sidebar.refresh('marks'); }
  const selectedMarks = () => (doc ? doc.marks.filter((m) => selection.includes(m.id)) : []);
  function pagesEdit(label, fn) { if (!doc) return; viewer.finishEdit(); history.checkpoint(label, { merge: false }); fn(); touch(); pagesChanged(); }
  function pagesChanged() {
    const ids = new Set(doc.pages.map((p) => p.id)); doc.marks = doc.marks.filter((m) => ids.has(m.page)); selection = selection.filter((id) => doc.marks.some((m) => m.id === id));
    viewer.layout(); sidebar.refresh('pages'); organizer.refresh(); updatePill(); renderOptions(); updateRedactCount();
  }

  /* ---------------- Styles ---------------- */
  const styleKey = (t) => (t === 'date' ? 'text' : t);
  const style = (t) => ({ ...DEFAULT_STYLES[styleKey(t)], ...(styles[styleKey(t)] || {}) });
  function setStyle(t, patch) { const k = styleKey(t); styles[k] = { ...style(k), ...patch }; settings.set('pdf.styles', styles); }

  /* ---------------- Layout ---------------- */
  const el = h('div.pdfapp');
  const start = h('div.pf-start'); const editor = h('div.pf-editor'); el.append(start, editor);
  const thumbs = createThumbs({ doc: () => doc, source: (id) => sourceOf(id), sourceAsync: (id) => sourceAsync(id), url: (id) => project.assets.urlSync(id) });

  const viewer = createViewer({
    doc: () => doc, source: (id) => sourceOf(id), url: (id) => project.assets.urlSync(id), tool: () => tool, style, commit,
    add: (m) => addMark(m), selected: () => selection, select,
    onPage: (k) => { if (doc) doc.view.page = k; updatePill(); sidebar.refresh('page'); pageTextSoon(); }, onZoom: () => updatePill(),
    context: onContext, placing: () => placing, place: placeAt, field: (key) => doc?.fields[key], setField, editNote,
    goToSource: (srcId, i) => { const k = doc.pages.findIndex((p) => p.src === srcId && p.i === i); if (k >= 0) goTo(k, { smooth: true }); },
    openLink,
  });
  viewer.el.dataset.tool = 'select';
  const P = {
    doc: () => doc, settings, thumbs, source: (id) => sourceOf(id), sourceAsync: (id) => sourceAsync(id), url: (id) => project.assets.urlSync(id), shell,
    runCommand: (id) => commands.run(id), current: () => viewer.current, goTo, openLink, organize: () => organizer.open(), pageMenu, movePages,
    rotatePages, deletePages, duplicatePages, insertBlank, insertFiles, extractMenu, splitDialog,
    outline: docOutline, allText, textRects: (id, a, b) => viewer.textRects(id, a, b), setFind: (f) => viewer.setFind(f), style, addMarks,
    selected: () => selection, select, editNote, deleteMarks, fields: () => viewer.allFields(), setField, focusField, autofill, clearForm,
    setTool: (t) => setTool(t), sign: () => signMenu(signBtn), onResize: () => requestAnimationFrame(() => { viewer.refit(); viewer.layout(); }),
    onOrganize: (on) => { if (!on) { viewer.layout(); viewer.el.focus({ preventScroll: true }); } },
  };
  const sidebar = createSidebar(P);
  const organizer = createOrganizer(P);

  // Toolbar
  const homeBtn = iconBtn('chevron-left', 'All PDFs', () => showStart());
  const titleInput = h('input.pf-title', { spellcheck: false, title: 'Rename this PDF' });
  titleInput.addEventListener('change', () => { if (!doc) return; const v = titleInput.value.trim(); if (v && v !== doc.name) { history.checkpoint('Rename', { merge: false }); doc.name = v; touch(); } else titleInput.value = doc.name; });
  titleInput.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter' || e.key === 'Escape') { if (e.key === 'Escape') titleInput.value = doc?.name || ''; titleInput.blur(); } });
  const toolEls = [];
  const toolBtn = (t) => { const [ic, name, key] = TOOLS[t]; const b = h('button', { type: 'button', title: name + (key ? ` (${key})` : ''), onclick: () => setTool(t) }, icon(ic, 17)); b.update = () => b.classList.toggle('on', tool === t); toolEls.push(b); return b; };
  const groupBtn = (members, label) => {
    let cur = groupLast[members[0]] && members.includes(groupLast[members[0]]) ? groupLast[members[0]] : members[0];
    const main = h('button.pf-gmain', { type: 'button', onclick: () => setTool(cur) });
    const wrap = h('div.pf-group');
    const caret = h('button.pf-gcaret', { type: 'button', title: 'More ' + label.toLowerCase() + ' tools', onclick: () => dropdown(wrap, members.map((t) => ({ label: TOOLS[t][1], icon: TOOLS[t][0], shortcut: TOOLS[t][2], checked: tool === t, onClick: () => setTool(t) }))) }, icon('chevron-down', 11));
    wrap.append(main, caret);
    wrap.update = () => { if (members.includes(tool)) { cur = tool; groupLast[members[0]] = tool; } const [ic, name, key] = TOOLS[cur]; main.replaceChildren(icon(ic, 17), h('span.pf-glbl', label)); main.title = name + (key ? ` (${key})` : ''); wrap.classList.toggle('on', members.includes(tool)); };
    toolEls.push(wrap); return wrap;
  };
  const signBtn = button({ icon: 'signature', label: 'Sign', size: 'sm', cls: 'pf-tb-lbl', title: 'Sign or add initials (S)', onClick: (e) => signMenu(e.currentTarget) });
  const stampBtn = button({ icon: 'stamp', label: 'Stamp', size: 'sm', cls: 'pf-tb-lbl pf-extra', iconRight: 'chevron-down', title: 'Stamp (K)', onClick: (e) => stampMenu(e.currentTarget) });
  const redactBtn = button({ icon: 'redact', label: 'Redact', size: 'sm', cls: 'pf-tb-lbl pf-extra2', title: 'Hide text or areas for good', onClick: () => setTool('redact') });
  const undoBtn = iconBtn('undo-2', 'Undo (Ctrl+Z)', () => { viewer.finishEdit(); history.undo(); });
  const redoBtn = iconBtn('redo-2', 'Redo (Ctrl+Shift+Z)', () => history.redo());
  const toolbar = h('div.app-toolbar.pf-bar', homeBtn, titleInput, sep(),
    h('div.pf-tools', toolBtn('select'), toolBtn('hand'), h('span.pf-tsep'), ...GROUPS.map((g, i) => groupBtn(g, GROUP_LABELS[i]))),
    signBtn, stampBtn, redactBtn,
    h('div.spacer'), h('div.pf-hist', undoBtn, redoBtn), sep(),
    button({ icon: 'layout-grid', label: 'Organize', size: 'sm', cls: 'pf-tb-lbl pf-extra', title: 'Organize pages: reorder, rotate, delete, split', onClick: () => organizer.open() }),
    iconBtn('printer', 'Print', () => printDoc()),
    button({ icon: 'download', label: 'Download', variant: 'primary', size: 'sm', cls: 'pf-tb-dl', onClick: () => downloadDialog() }));
  const optsBar = h('div.pf-opts');
  const pageIn = h('input.pf-pagein', { type: 'text', inputMode: 'numeric', title: 'Go to page' });
  pageIn.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') { const n = parseInt(pageIn.value, 10); if (n) goTo(n - 1); pageIn.blur(); } if (e.key === 'Escape') { updatePill(); pageIn.blur(); } });
  pageIn.addEventListener('focus', () => pageIn.select());
  const pageTotal = h('span.pf-total'); const zoomLbl = h('button.pf-zoom', { type: 'button', title: 'Zoom', onclick: (e) => zoomMenu(e.currentTarget) });
  const pill = h('div.pf-pill',
    iconBtn('chevron-up', 'Previous page', () => goTo(viewer.current - 1)), pageIn, pageTotal, iconBtn('chevron-down', 'Next page', () => goTo(viewer.current + 1)), h('span.pf-psep'),
    iconBtn('zoom-out', 'Zoom out', () => viewer.setZoom(viewer.zoom / 1.2)), zoomLbl, iconBtn('zoom-in', 'Zoom in', () => viewer.setZoom(viewer.zoom * 1.2)), h('span.pf-psep'),
    iconBtn('scan', 'Fit the width', () => { viewer.fit('width'); settings.set('pdf.fit', 'width'); }), iconBtn('maximize', 'Fit the whole page', () => { viewer.fit('page'); settings.set('pdf.fit', 'page'); }));
  const center = h('div.pf-center', viewer.el, pill);
  const body = h('div.pf-body', h('div.pf-main', sidebar.el, center), organizer.el);
  editor.append(toolbar, optsBar, body);

  function updatePill() {
    if (!doc) return; const n = doc.pages.length; if (document.activeElement !== pageIn) pageIn.value = String(Math.min(n, viewer.current + 1)); pageTotal.textContent = `/ ${n}`;
    zoomLbl.textContent = Math.round(viewer.zoom * 100) + '%';
  }
  function zoomMenu(anchor) {
    dropdown(anchor, [{ label: 'Fit the width', onClick: () => { viewer.fit('width'); settings.set('pdf.fit', 'width'); } }, { label: 'Fit the whole page', onClick: () => { viewer.fit('page'); settings.set('pdf.fit', 'page'); } }, '-',
      ...[0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4].map((z) => ({ label: Math.round(z * 100) + '%', checked: Math.abs(viewer.zoom - z) < 0.01, onClick: () => viewer.setZoom(z) }))]);
  }
  function updateUndo() { undoBtn.disabled = !history.undoStack.length; redoBtn.disabled = !history.redoStack.length; }
  function goTo(k, opts = {}) { if (!doc) return; viewer.scrollToPage(clamp(k, 0, doc.pages.length - 1), opts); }
  async function openLink(url) {
    if (!/^https?:\/\//i.test(url) && !/^mailto:/i.test(url)) { toast('That link can’t be opened from here.', { kind: 'warn' }); return; }
    if (await confirmDialog({ title: 'Open this link?', message: url.length > 160 ? url.slice(0, 157) + '…' : url, okLabel: 'Open link' })) platform.openExternal?.(url);
  }

  /* ---------------- Tools ---------------- */
  const toolKind = (t) => (t === 'select' ? 'select' : t === 'hand' ? 'hand' : TEXT_TOOLS.has(t) ? 'text' : ['pen', 'marker', 'rect', 'ellipse', 'line', 'arrow'].includes(t) ? 'draw' : 'click');
  function setTool(t, { keepSel = false } = {}) {
    if (!doc) return; const prev = tool;
    if (TEXT_TOOLS.has(t) && prev === 'select') { const info = viewer.selectionInfo(); if (info) { markSelection(t, info); return; } }
    if (t !== tool) viewer.finishEdit();
    tool = t; placing = null; if (!keepSel && t !== 'select' && selection.length) select([]);
    viewer.el.dataset.tool = toolKind(t); for (const b of toolEls) b.update();
    settings.set('pdf.groupLast', groupLast); redactBtn.classList.toggle('on', t === 'redact'); stampBtn.classList.toggle('on', t === 'stamp');
    renderOptions();
  }
  function markSelection(type, info, extra = {}) {
    const st0 = style(type); getSelection()?.removeAllRanges();
    return addMarks(info.pages.map((p) => ({ type, page: p.page, rects: p.rects, color: st0.color, opacity: st0.opacity, text: info.text, ...extra })), M.MARK_NAMES[type] || 'Markup');
  }

  /* ---------------- Tool options strip ---------------- */
  const colorRow = (colors, value, onPick, { none = false } = {}) => {
    const row = h('div.pf-colors');
    if (none) row.append(h('button.pf-sw.none' + (!value ? '.on' : ''), { type: 'button', title: 'None', onclick: () => onPick(null) }));
    for (const c of colors) row.append(h('button.pf-sw' + (value && c.toLowerCase() === String(value).toLowerCase() ? '.on' : ''), { type: 'button', title: c, style: { background: c }, onclick: () => onPick(c) }));
    const custom = h('input', { type: 'color', value: /^#[0-9a-f]{6}$/i.test(value || '') ? value : '#000000' }); custom.addEventListener('change', () => onPick(custom.value));
    row.append(h('label.pf-sw.custom', { title: 'Other color' }, icon('plus', 12), custom)); return row;
  };
  const lbl = (t) => h('span.pf-olbl', t);
  const widthCtl = (v, on) => h('div.pf-octl', lbl('Width'), num({ value: v, min: 0.5, max: 40, step: 0.5, width: 56, onChange: on }));
  const opacityCtl = (v, on) => h('div.pf-octl', lbl('Opacity'), slider({ min: 10, max: 100, step: 5, value: Math.round((v ?? 1) * 100), format: (x) => x + '%', onInput: (x) => on(x / 100) }).el);
  const fontCtls = (s, on) => [
    selectBox({ value: s.font || 'sans', options: Object.entries(M.FONTS).map(([value, label]) => ({ value, label })), onChange: (v) => on({ font: v }), cls: 'select-sm', title: 'Font' }),
    num({ value: s.size || 12, min: 4, max: 96, step: 1, width: 56, title: 'Size', onChange: (v) => on({ size: v }) }),
    h('button.pf-obtn' + (s.bold ? '.on' : ''), { type: 'button', title: 'Bold', onclick: () => on({ bold: !s.bold }) }, icon('bold', 15)),
  ];
  function renderOptions() {
    clear(optsBar); if (!doc) return;
    const sel = selectedMarks();
    if (tool === 'select' && sel.length) return selectionOptions(sel);
    const t = tool, s = style(t); const set = (patch) => { setStyle(t, patch); renderOptions(); };
    const row = [h('span.pf-oname', icon(TOOLS[t]?.[0] || 'mouse-pointer-2', 14), (TOOLS[t]?.[1] || 'Select').replace(/ \(.*\)$/, ''))];
    if (t === 'select') row.push(h('span.pf-ohint', doc.marks.some((m) => m.type === 'redact') ? 'Select text to copy or mark it up. Right-click for more.' : 'Select text to copy, highlight or ask AI about it. Click a markup to change it. Right-click for more.'));
    else if (t === 'hand') row.push(h('span.pf-ohint', 'Drag to move around. Hold Ctrl and scroll to zoom.'));
    else if (['highlight', 'underline', 'strike', 'squiggly'].includes(t)) row.push(colorRow(t === 'highlight' ? HL_COLORS : INK_COLORS.slice(0, 6), s.color, (c) => set({ color: c })), opacityCtl(s.opacity, (o) => setStyle(t, { opacity: o })), h('span.pf-ohint', t === 'highlight' ? 'Select text, or drag a box over a picture.' : 'Select the text to mark.'));
    else if (t === 'pen' || t === 'marker') row.push(colorRow(t === 'marker' ? HL_COLORS : INK_COLORS, s.color, (c) => set({ color: c })), widthCtl(s.width, (v) => set({ width: v })), opacityCtl(s.opacity, (o) => setStyle(t, { opacity: o })));
    else if (['rect', 'ellipse', 'line', 'arrow'].includes(t)) { row.push(lbl('Line'), colorRow(INK_COLORS, s.color, (c) => set({ color: c }), { none: t === 'rect' || t === 'ellipse' }), widthCtl(s.width, (v) => set({ width: v }))); if (t === 'rect' || t === 'ellipse') row.push(lbl('Fill'), colorRow(['#ffffff', ...HL_COLORS.slice(0, 4), '#111111'], s.fill, (c) => set({ fill: c }), { none: true })); row.push(opacityCtl(s.opacity, (o) => setStyle(t, { opacity: o })), h('span.pf-ohint', 'Hold Shift for squares, circles and straight lines.')); }
    else if (t === 'text' || t === 'date') row.push(...fontCtls(s, set), colorRow(INK_COLORS.slice(0, 6), s.color, (c) => set({ color: c })), h('span.pf-ohint', t === 'date' ? 'Click where today’s date should go.' : 'Click where you want to type. Great for filling in forms that aren’t fillable.'));
    else if (t === 'note') row.push(colorRow(HL_COLORS, s.color, (c) => set({ color: c })), h('span.pf-ohint', 'Click to pin a note to the page.'));
    else if (t === 'check' || t === 'cross' || t === 'dot') row.push(colorRow(INK_COLORS.slice(0, 6), s.color, (c) => set({ color: c })), h('div.pf-octl', lbl('Size'), num({ value: s.size, min: 6, max: 60, width: 56, onChange: (v) => set({ size: v }) })), h('span.pf-ohint', 'Click each box you want to tick.'));
    else if (t === 'stamp') {
      const [label, c] = M.STAMPS[s.kind] || ['STAMP', '#d93636'];
      row.push(button({ label, size: 'sm', iconRight: 'chevron-down', cls: 'pf-stamp-pick', onClick: (e) => stampMenu(e.currentTarget, true) }), toggle({ value: !!s.withDate, label: 'Add date', onChange: (v) => setStyle('stamp', { withDate: v }) }),
        s.withDate ? textInput({ value: s.name || author(), placeholder: 'Your name (optional)', onChange: (v) => setStyle('stamp', { name: v }) }) : null, h('span.pf-ohint', 'Click on the page to stamp it.'));
      row[1].style.color = c;
    } else if (t === 'redact') {
      const n = doc.marks.filter((m) => m.type === 'redact').length;
      row.push(h('span.pf-ohint', 'Select text or drag a box over what should disappear. Nothing is removed until you apply.'),
        button({ icon: 'search', label: 'Find & redact', size: 'sm', onClick: () => sidebar.find() }),
        h('div.spacer'), n ? button({ label: 'Clear marks', size: 'sm', onClick: () => deleteMarks(doc.marks.filter((m) => m.type === 'redact').map((m) => m.id)) }) : null,
        button({ icon: 'redact', label: n ? `Apply redactions (${n})` : 'Apply redactions', variant: 'danger', size: 'sm', disabled: !n, onClick: applyRedactions }));
    }
    optsBar.append(...row.filter(Boolean));
  }
  function updateRedactCount() { if (tool === 'redact') renderOptions(); }
  function selectionOptions(sel) {
    const ids = sel.map((m) => m.id); const one = sel.length === 1 ? sel[0] : null; const types = new Set(sel.map((m) => m.type));
    const t0 = one?.type || (types.size === 1 ? [...types][0] : null); const s = one || sel[0];
    const apply = (patch, label = 'Change markup', merge = false) => { editMarks(label, ids, (m) => Object.assign(m, patch), { merge }); if (t0) setStyle(t0 === 'ink' ? (s.marker ? 'marker' : 'pen') : t0, patch); renderOptions(); };
    const row = [h('span.pf-oname', icon('mouse-pointer-2', 14), sel.length > 1 ? `${sel.length} markups` : M.markName(one))];
    const colorable = sel.every((m) => !['image', 'redact', 'stamp'].includes(m.type));
    if (colorable) row.push(colorRow(types.has('highlight') || (types.has('ink') && s.marker) || types.has('note') ? HL_COLORS : INK_COLORS, s.color, (c) => apply({ color: c }), { none: sel.every((m) => m.type === 'rect' || m.type === 'ellipse') }));
    if (sel.every((m) => ['ink', 'rect', 'ellipse', 'line', 'arrow'].includes(m.type))) row.push(widthCtl(s.width || 2, (v) => apply({ width: v })));
    if (sel.every((m) => m.type === 'rect' || m.type === 'ellipse')) row.push(lbl('Fill'), colorRow(['#ffffff', ...HL_COLORS.slice(0, 4), '#111111'], s.fill, (c) => apply({ fill: c }), { none: true }));
    if (sel.every((m) => m.type === 'text')) row.push(...fontCtls(s, (patch) => apply(patch)), selectBox({ value: s.align || 'left', options: [{ value: 'left', label: 'Left' }, { value: 'center', label: 'Center' }, { value: 'right', label: 'Right' }], cls: 'select-sm', title: 'Align', onChange: (v) => apply({ align: v }) }));
    if (one?.type === 'stamp') row.push(button({ label: (M.STAMPS[one.kind] || ['Stamp'])[0], size: 'sm', iconRight: 'chevron-down', onClick: (e) => stampMenu(e.currentTarget, false, (kind) => editMarks('Change stamp', ids, (m) => { m.kind = kind; m.color = M.STAMPS[kind][1]; const H = m.h; const W = K.stampWidth(kind, H, m.sub); m.x += (m.w - W) / 2; m.w = W; })) }));
    if (sel.every((m) => !['image', 'redact', 'note'].includes(m.type))) row.push(opacityCtl(s.opacity, (o) => apply({ opacity: o }, 'Change opacity', true)));
    row.push(h('div.spacer'));
    if (one) row.push(button({ icon: 'message-square', label: one.note ? 'Edit note' : 'Add note', size: 'sm', onClick: () => editNote(one) }));
    if (one?.type === 'text') row.push(button({ icon: 'type', label: 'Edit text', size: 'sm', onClick: () => viewer.startEdit(one) }));
    row.push(iconBtn('copy', 'Duplicate (Ctrl+D)', duplicateMarks), iconBtn('trash', 'Delete (Del)', () => deleteMarks(ids)));
    optsBar.append(...row.filter(Boolean));
  }

  /* ---------------- Notes ---------------- */
  function markClientPoint(m) {
    const sl = viewer.slot(m.page); if (!sl) return { x: innerWidth / 2, y: innerHeight / 2 };
    const b = M.markBox(m); const r = sl.el.getBoundingClientRect(); const s = viewer.zoom * M.CSS_PER_PT;
    const pts = [[b.x, b.y], [b.x + b.w, b.y], [b.x, b.y + b.h], [b.x + b.w, b.y + b.h]].map(([u, v]) => M.uvToScreen(sl.R, sl.w, sl.h, s, u, v));
    return { x: r.left + Math.max(...pts.map((p) => p[0])), y: r.top + Math.min(...pts.map((p) => p[1])) };
  }
  function editNote(m, fresh = false) {
    if (!doc) return; const mk = doc.marks.find((x) => x.id === m.id); if (!mk) return;
    const pt = markClientPoint(mk); const anchor = h('div', { style: { position: 'fixed', left: clamp(pt.x, 0, innerWidth - 300) + 'px', top: pt.y + 'px', width: '1px', height: '1px' } }); document.body.append(anchor);
    const ta = textArea({ value: mk.note || '', rows: 5, placeholder: mk.type === 'note' ? 'Write your note…' : 'Add a comment about this…' });
    let removed = false;
    const content = h('div.pf-notepop',
      h('div.pf-note-head', icon(mk.type === 'note' ? 'sticky-note' : 'message-square', 14), h('span', M.markName(mk)), h('span.muted', [mk.author, mk.date ? fmtDate(mk.date) : ''].filter(Boolean).join(' · '))),
      ta,
      h('div.pf-note-foot', button({ icon: 'trash', size: 'sm', title: mk.type === 'note' ? 'Delete the note' : 'Remove the comment', onClick: () => { removed = true; pop.close(); } }), h('div.spacer'), button({ label: 'Done', variant: 'primary', size: 'sm', onClick: () => pop.close() })));
    ta.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); pop.close(); } if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) pop.close(); });
    const pop = popover(anchor, content, {
      placement: 'right', width: 290, cls: 'pf-pop',
      onClose: () => {
        anchor.remove(); const cur = doc?.marks.find((x) => x.id === mk.id); if (!cur) return;
        const v = removed ? '' : ta.value;
        if (cur.type === 'note' && (removed || (fresh && !v.trim()))) { if (fresh) { doc.marks = doc.marks.filter((x) => x.id !== cur.id); touch(); viewer.drawMarks([cur.page]); marksChanged([cur.page]); } else deleteMarks([cur.id]); return; }
        if (v !== (cur.note || '')) editMarks(v ? 'Edit note' : 'Remove note', [cur.id], (x) => { if (v) x.note = v; else delete x.note; });
      },
    });
    setTimeout(() => ta.focus(), 30);
  }

  /* ---------------- Clipboard ---------------- */
  function copyMarks() { const ms = selectedMarks(); if (!ms.length) return false; clip = clone(ms); pasteN = 0; toast(`${ms.length} markup${ms.length === 1 ? '' : 's'} copied.`, { ms: 1400 }); return true; }
  function pasteMarks() {
    if (!clip?.length || !doc) return false; const page = doc.pages[viewer.current]?.id; if (!page) return false; pasteN++;
    const made = addMarks(clip.map((m) => { const c = M.cloneMark(m, page); const off = m.page === page ? 10 * pasteN : 0; M.moveMark(c, off, off); delete c.id; return c; }), 'Paste'); select(made.map((m) => m.id)); return true;
  }
  function duplicateMarks() { const ms = selectedMarks(); if (!ms.length) return; const made = addMarks(ms.map((m) => { const c = M.cloneMark(m); M.moveMark(c, 10, 10); delete c.id; return c; }), 'Duplicate'); select(made.map((m) => m.id)); }
  function invertSelection() { if (!doc) return; const page = doc.pages[viewer.current]?.id; const on = doc.marks.filter((m) => m.page === page).map((m) => m.id); const cur = new Set(selection); if (tool !== 'select') setTool('select'); select(on.filter((id) => !cur.has(id))); }

  /* ---------------- Signatures, pictures and stamps ---------------- */
  async function sigAsset(sig) {
    const known = st.sigAssets[sig.id]; if (known && project.assets.get(known)) return known;
    const blob = await (await fetch(sig.url)).blob(); const rec = await project.assets.add(blob, { name: (sig.kind === 'initials' ? 'Initials' : 'Signature') + '.png', type: 'image', internal: true });
    st.sigAssets[sig.id] = rec.id; project.touch('pdf'); return rec.id;
  }
  async function startPlacing({ asset, w, h: hh, sig, url, label }) {
    await project.assets.url(asset); if (!doc) return;
    if (tool !== 'select') setTool('select');
    placing = { w, h: hh, asset, sig, svg: `<img src="${project.assets.urlSync(asset) || url}" style="width:100%;height:100%;opacity:.85" draggable="false">` };
    viewer.el.dataset.tool = 'click';
    toast(label || 'Click on the page where it should go. Esc cancels.', { ms: 3500 });
  }
  function placeAt(pageId, u, v) {
    const p = placing; if (!p) return; placing = null; viewer.el.dataset.tool = toolKind(tool);
    const m = addMark({ type: 'image', page: pageId, asset: p.asset, sig: p.sig || undefined, x: u - p.w / 2, y: v - p.h / 2, w: p.w, h: p.h }, { label: p.sig ? 'Sign' : 'Add picture' });
    if (p.sig && learn.pref('pdf.signDate') === 'yes') { const ts = style('text'); const txt = new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }); const size = clamp(p.h * 0.32, 8, 14); const dm = { type: 'text', page: pageId, x: m.x + m.w + 10, y: m.y + m.h - size * 1.5, w: K.measure(txt, size, ts.font) + 8, text: txt, size, font: ts.font, color: '#111111', align: 'left', flat: true }; dm.h = K.textHeight(dm); doc.marks.push({ id: uid('mk'), date: Date.now(), ...dm }); viewer.drawMarks([pageId]); marksChanged([pageId]); }
    if (p.sig) learn.signal('pdf.sign');
    select([m.id]);
  }
  async function useSignature(sig) { const asset = await sigAsset(sig); const W = sig.kind === 'initials' ? 54 : 150; const H = W * sig.h / sig.w; startPlacing({ asset, w: W, h: Math.min(H, sig.kind === 'initials' ? 40 : 70), sig: sig.kind, url: sig.url, label: 'Click where you want to sign. You can move and resize it after.' }); }
  async function newSignature(kind) { const sig = await signatureDialog({ kind, name: settings.get('pdf.profile', {}).name || author() }); if (!sig) return; const saved = savedSignatures(kind)[0]; useSignature(saved && saved.url === sig.url ? saved : { id: uid('sig'), kind, ...sig }); }
  function signMenu(anchor) {
    if (!doc) return; const sigs = savedSignatures();
    const grid = h('div.pf-sigs', sigs.length ? sigs.map((s) => h('div.pf-sig', { title: 'Click to sign with this', onclick: () => { pop.close(); useSignature(s); } }, h('img', { src: s.url, alt: s.kind }), h('span.pf-sig-k', s.kind === 'initials' ? 'Initials' : 'Signature'), h('button.pf-sig-x', { type: 'button', title: 'Forget this signature', onclick: (e) => { e.stopPropagation(); removeSignature(s.id); pop.close(); signMenu(anchor); } }, icon('x', 12)))) : h('div.muted', 'No saved signatures yet.'));
    const pop = popover(anchor, h('div.pf-signpop', h('div.pf-pop-h', 'Sign this PDF'), grid,
      h('div.pf-sign-actions', button({ icon: 'signature', label: 'New signature', size: 'sm', onClick: () => { pop.close(); newSignature('signature'); } }), button({ icon: 'type', label: 'New initials', size: 'sm', onClick: () => { pop.close(); newSignature('initials'); } })),
      h('div.pf-pop-note', icon('lock', 12), 'Signatures are saved on this computer only. This adds a picture of your signature, which is how most forms are signed. It isn’t a certificate-based digital signature.')), { width: 320, cls: 'pf-pop' });
  }
  function stampMenu(anchor, onlyPick = false, onPick) {
    dropdown(anchor, Object.entries(M.STAMPS).map(([k, [label, c]]) => ({ label: h('span.pf-stamp-item', { style: { color: c } }, label), checked: style('stamp').kind === k, onClick: () => { if (onPick) return onPick(k); setStyle('stamp', { kind: k }); if (!onlyPick || tool !== 'stamp') setTool('stamp'); else renderOptions(); } })));
  }
  async function placeImage(blob, name = 'Picture') {
    if (!doc) return; const rec = await project.assets.add(blob, { name: name.replace(/\.[a-z0-9]+$/i, '') + '.png', type: 'image', internal: true });
    const url = await project.assets.url(rec.id); const img = await loadImage(url); const k = Math.min(1, 220 / Math.max(img.width, img.height));
    startPlacing({ asset: rec.id, w: Math.max(20, img.width * k), h: Math.max(20, img.height * k), url, label: 'Click on the page where the picture should go.' });
  }

  /* ---------------- Forms ---------------- */
  function setField(key, value) {
    if (!doc) return; history.checkpoint('Fill in the form', { merge: true });
    if (value === '' || value == null) doc.fields[key] = value ?? ''; else doc.fields[key] = value;
    touch(); viewer.syncField(key); sidebar.refresh('fields'); learn.signal('pdf.form');
  }
  async function focusField(key) {
    for (let t = 0; t < 20; t++) { const inp = viewer.el.querySelector(`.pv-field[data-key="${CSS.escape(key)}"]`); if (inp) { inp.scrollIntoView({ block: 'center', behavior: 'smooth' }); inp.focus({ preventScroll: true }); inp.classList.add('flash'); setTimeout(() => inp.classList.remove('flash'), 1200); return; } await new Promise((r) => setTimeout(r, 80)); }
  }
  function autofill(fields) {
    const prof = { ...settings.get('pdf.profile', {}) }; const ins = {};
    const bodyEl = h('div.pf-prof', h('div.muted', 'Your details are saved on this computer only. Empty fields in the form that match them get filled in. Check everything before you send the form.'),
      h('div.pf-prof-grid', PROFILE.map(([k, label]) => { ins[k] = textInput({ value: prof[k] || '', placeholder: label }); return h('label', h('span', label), ins[k]); })));
    modal({ title: 'Fill in from my details', icon: 'wand', width: 560, body: bodyEl, actions: [{ label: 'Cancel' }, { label: 'Fill in', primary: true, onClick: () => {
      for (const [k] of PROFILE) prof[k] = ins[k].value.trim();
      if (!prof.name && (prof.first || prof.last)) prof.name = [prof.first, prof.last].filter(Boolean).join(' ');
      settings.set('pdf.profile', prof);
      const today = new Date().toLocaleDateString(); let n = 0; history.checkpoint('Fill in from my details', { merge: false });
      for (const f of fields) {
        if (f.type !== 'text' || f.readOnly || String(f.value ?? '').trim()) continue;
        const words = `${f.name} ${f.label}`.replace(/[_.\-[\]]+/g, ' '); const g = GUESS.find(([re]) => re.test(words)); if (!g) continue;
        const v = g[1] === 'today' ? today : prof[g[1]]; if (!v) continue; doc.fields[f.key] = v; viewer.syncField(f.key); n++;
      }
      touch(); sidebar.refresh('fields');
      toast(n ? `Filled in ${n} field${n === 1 ? '' : 's'}. Please check them.` : 'No empty fields matched your details.', { kind: n ? 'ok' : 'info', action: n ? { label: 'Undo', onClick: () => history.undo() } : undefined });
    } }] });
  }
  async function clearForm(fields) {
    if (!(await confirmDialog({ title: 'Clear the form?', message: 'Every answer you typed or picked in this form goes back to how the PDF had it. You can undo this.', okLabel: 'Clear form', danger: true }))) return;
    history.checkpoint('Clear the form', { merge: false }); for (const f of fields) doc.fields[f.key] = f.type === 'checkbox' ? false : f.type === 'radio' ? 'Off' : ''; touch(); viewer.syncAll(); sidebar.refresh('fields');
  }

  /* ---------------- Pages ---------------- */
  function rotatePages(idx, delta) { if (!idx.length) return; pagesEdit(delta < 0 ? 'Rotate left' : 'Rotate right', () => { for (const k of idx) { const pe = doc.pages[k]; if (pe) pe.rot = M.norm360((pe.rot || 0) + delta); } }); }
  async function deletePages(idx) {
    if (!idx.length || !doc) return; if (idx.length >= doc.pages.length) { toast('A PDF needs at least one page.', { kind: 'warn' }); return; }
    const has = doc.marks.some((m) => idx.some((k) => doc.pages[k]?.id === m.page));
    if (idx.length > 3 || has) { if (!(await confirmDialog({ title: `Delete ${idx.length} page${idx.length === 1 ? '' : 's'}?`, message: (has ? 'Their markups go too. ' : '') + 'You can undo this.', okLabel: 'Delete', danger: true }))) return; }
    pagesEdit(idx.length === 1 ? 'Delete page' : 'Delete pages', () => { const gone = new Set(idx.map((k) => doc.pages[k].id)); doc.pages = doc.pages.filter((p) => !gone.has(p.id)); });
  }
  function duplicatePages(idx) {
    if (!idx.length) return; pagesEdit('Duplicate pages', () => {
      for (const k of [...idx].sort((a, b) => b - a)) { const pe = doc.pages[k]; const cp = { ...clone(pe), id: uid('pg') }; doc.pages.splice(k + 1, 0, cp); for (const m of doc.marks.filter((x) => x.page === pe.id)) doc.marks.push(M.cloneMark(m, cp.id)); }
    });
  }
  function movePages(idx, to) {
    if (!idx.length) return; const set = new Set(idx); const moving = idx.map((k) => doc.pages[k]); const before = idx.filter((k) => k < to).length;
    const rest = doc.pages.filter((_, k) => !set.has(k)); const at = clamp(to - before, 0, rest.length);
    if (rest.slice(0, at).length === idx[0] && idx.every((k, i) => k === idx[0] + i)) return; // nothing moves
    pagesEdit(idx.length === 1 ? 'Move page' : 'Move pages', () => { rest.splice(at, 0, ...moving); doc.pages = rest; });
    organizer.selectIds?.(moving.map((p) => p.id));
  }
  function insertBlank(at) {
    const near = doc.pages[Math.max(0, at - 1)]; let w = 612, hh = 792;
    if (near) { const inf = near.blank ? { w: near.blank[0], h: near.blank[1], rotate: 0 } : sourceOf(near.src)?.info[near.i]; if (inf) { const R = M.norm360((inf.rotate || 0) + (near.rot || 0)); [w, hh] = R % 180 ? [inf.h, inf.w] : [inf.w, inf.h]; } }
    pagesEdit('Insert blank page', () => doc.pages.splice(at, 0, M.blankPage(w, hh))); goTo(at);
  }
  async function importFile(f) {
    let rec;
    if (isPdf(f)) rec = await project.assets.add(f, { name: f.name || 'Document.pdf', type: 'pdf' });
    else if (f.type?.startsWith('image/')) rec = await project.assets.add(await X.imageToPDF(f), { name: stripExt(f.name || 'Picture') + '.pdf', type: 'pdf', internal: true });
    else throw new Error(`“${f.name}” isn’t a PDF or a picture.`);
    const S = await E.open(rec.id, rec.name); opened.set(rec.id, S);
    return { assetId: rec.id, name: rec.name, n: S.n, locked: !!S.encrypted };
  }
  async function insertFiles(files, at) {
    if (!doc) return; const busy = toast(`Adding ${files.length} file${files.length === 1 ? '' : 's'}…`, { ms: 0 }); const add = [];
    try { for (const f of files) { try { const r = await importFile(f); add.push(r); } catch (e) { toast(e.message, { kind: 'error' }); } } } finally { busy(); }
    if (!add.length) return;
    pagesEdit('Insert pages', () => { const pages = []; for (const r of add) { const id = M.addSource(doc, r.assetId, r.name, r.n); if (r.locked) doc.sources[id].locked = true; pages.push(...M.pagesOf(id, r.n)); } doc.pages.splice(clamp(at, 0, doc.pages.length), 0, ...pages); });
    loadInfo(doc); toast(`Added ${add.reduce((a, r) => a + r.n, 0)} pages.`, { kind: 'ok' });
  }
  function pageMenu(e, idx, { inOrganizer = false } = {}) {
    if (!doc || !idx.length) return; const n = idx.length; const one = n === 1 ? idx[0] : null; const s = n === 1 ? '' : 's';
    contextMenu(e, [
      { header: n === 1 ? `Page ${one + 1}` : `${n} pages` },
      !inOrganizer && one != null ? { label: 'Go to page', icon: 'arrow-right', onClick: () => goTo(one) } : null,
      { label: 'Rotate left', icon: 'rotate-ccw', onClick: () => rotatePages(idx, -90) }, { label: 'Rotate right', icon: 'rotate-cw', onClick: () => rotatePages(idx, 90) },
      { label: `Duplicate page${s}`, icon: 'copy', onClick: () => duplicatePages(idx) },
      { label: 'Insert', icon: 'plus', submenu: [{ label: 'Blank page after', icon: 'file-plus', onClick: () => insertBlank(idx[n - 1] + 1) }, { label: 'Pages from a PDF after…', icon: 'file-input', onClick: async () => { const f = await pickFiles({ accept: 'application/pdf,.pdf', multiple: true }); if (f?.length) insertFiles(f, idx[n - 1] + 1); } }, { label: 'Pictures after…', icon: 'image-plus', onClick: async () => { const f = await pickFiles({ accept: 'image/*', multiple: true }); if (f?.length) insertFiles(f, idx[n - 1] + 1); } }] },
      { label: `Extract page${s}…`, icon: 'file-output', onClick: () => extractMenu(null, idx, e) },
      { label: `Copy text of page${s}`, icon: 'clipboard', onClick: async () => { const t = []; for (const k of idx) t.push(await pageText(k)); copyText(t.join('\n\n')); toast('Text copied.', { kind: 'ok' }); } },
      '-', { label: `Delete page${s}`, icon: 'trash', danger: true, onClick: () => deletePages(idx) },
    ].filter(Boolean));
  }
  function extractMenu(anchor, idx, e) {
    const items = [
      { header: `${idx.length} page${idx.length === 1 ? '' : 's'}: ${M.pagesLabel(idx)}` },
      { label: 'Download as a new PDF', icon: 'download', onClick: () => downloadDialog({ pages: idx }) },
      { label: 'Open as a new PDF here', icon: 'file-plus', onClick: () => extractToDoc(idx, false) },
      { label: 'Move to a new PDF (remove from this one)', icon: 'scissors', disabled: idx.length >= doc.pages.length, onClick: () => extractToDoc(idx, true) },
    ];
    if (anchor) dropdown(anchor, items); else showMenu(e?.clientX ?? innerWidth / 2, e?.clientY ?? innerHeight / 2, items);
  }
  function extractToDoc(idx, remove) {
    const d = M.newDoc(`${doc.name} (pages ${M.pagesLabel(idx)})`); const pages = idx.map((k) => doc.pages[k]);
    for (const pe of pages) { if (!pe.blank && !d.sources[pe.src]) d.sources[pe.src] = clone(doc.sources[pe.src]); const cp = { ...clone(pe), id: uid('pg') }; d.pages.push(cp); for (const m of doc.marks.filter((x) => x.page === pe.id)) d.marks.push(M.cloneMark(m, cp.id)); }
    for (const [k, v] of Object.entries(doc.fields)) if (d.sources[k.split('|')[0]]) d.fields[k] = v;
    if (remove) pagesEdit('Move pages out', () => { const gone = new Set(pages.map((p) => p.id)); doc.pages = doc.pages.filter((p) => !gone.has(p.id)); });
    st.docs.unshift(d); project.touch('pdf');
    toast(`Made “${d.name}”.`, { kind: 'ok', action: { label: 'Open it', onClick: () => openDoc(d.id) } });
  }
  function splitDialog() {
    if (!doc) return; const n = doc.pages.length; let mode = 'every';
    const every = num({ value: Math.min(2, n), min: 1, max: n, width: 64 }); const at = textInput({ placeholder: 'e.g. 4, 9' });
    const radio = (v, label, extra) => h('label.pf-radio', h('input', { type: 'radio', name: 'pf-split', checked: v === mode, onchange: () => { mode = v; } }), h('span', label), extra || null);
    modal({ title: 'Split into separate PDFs', icon: 'scissors', width: 460,
      body: h('div.stack', h('div.muted', `“${doc.name}” has ${n} pages. The parts download together in a .zip file.`),
        radio('every', 'Every', h('span.pf-inline', every, h('span', 'pages'))), radio('at', 'Start a new part at pages', at), radio('each', 'Each page as its own PDF')),
      actions: [{ label: 'Cancel' }, { label: 'Split', primary: true, onClick: async () => {
        let parts = [];
        if (mode === 'each') parts = doc.pages.map((_, k) => [k]);
        else if (mode === 'every') { const k = clamp(Math.round(every.value ? +every.value : 1) || 1, 1, n); for (let i = 0; i < n; i += k) parts.push(Array.from({ length: Math.min(k, n - i) }, (_, j) => i + j)); }
        else { const cuts = M.parsePages(at.value, n).filter((i) => i > 0); if (!cuts.length) { toast('Type the page numbers where new parts start.', { kind: 'warn' }); return false; } let s0 = 0; for (const c of [...cuts, n]) { if (c > s0) parts.push(Array.from({ length: c - s0 }, (_, j) => s0 + j)); s0 = c; } }
        if (parts.length < 2) { toast('That makes just one part, so there’s nothing to split.', { kind: 'warn' }); return false; }
        const pr = progress({ title: 'Splitting…' }); const files = [];
        try {
          for (const [i, part] of parts.entries()) { if (pr.signal.aborted) return; pr.set(i / parts.length, `Part ${i + 1} of ${parts.length}`); files.push({ name: `${safeName(doc.name)} - pages ${M.pagesLabel(part).replace(/, /g, ',')}.pdf`, data: await exportPDF(part, { comments: 'keep' }), compress: false }); }
          platform.download(await zip(files), safeName(doc.name) + ' (split).zip'); toast(`Split into ${parts.length} PDFs.`, { kind: 'ok' });
        } catch (e) { toast(e.message, { kind: 'error' }); } finally { pr.close(); }
      } }] });
  }
  async function docOutline() {
    const out = [];
    for (const [srcId, s] of Object.entries(doc.sources)) {
      const S = sourceOf(srcId); if (!S || !doc.pages.some((p) => p.src === srcId)) continue;
      const tree = await E.outline(S).catch(() => []); if (!tree.length) continue;
      const map = (items) => items.map((o) => ({ ...o, docPage: o.page != null ? (() => { const k = doc.pages.findIndex((p) => p.src === srcId && p.i === o.page); return k >= 0 ? k : null; })() : null, items: map(o.items || []) }));
      out.push({ name: s.name, items: map(tree) });
    }
    return out;
  }

  /* ---------------- Redaction ---------------- */
  async function applyRedactions() {
    const rs = doc.marks.filter((m) => m.type === 'redact'); if (!rs.length) { toast('Nothing is marked for redaction yet.'); return; }
    const pageIds = [...new Set(rs.map((m) => m.page))];
    if (!(await confirmDialog({ title: 'Apply redactions?', message: `The marked parts of ${pageIds.length} page${pageIds.length === 1 ? '' : 's'} are removed for good and covered in black. Those pages become pictures, so their text can’t be selected or searched anymore. You can undo this until you close the PDF; the original file stays in this project.`, okLabel: 'Apply redactions', danger: true }))) return;
    const pr = progress({ title: 'Removing the marked content…', cancellable: false });
    try {
      const made = [];
      for (const [i, id] of pageIds.entries()) {
        pr.set(i / pageIds.length, `Page ${doc.pages.findIndex((p) => p.id === id) + 1}`);
        const pe = doc.pages.find((p) => p.id === id); if (!pe) continue; const rects = rs.filter((m) => m.page === id).flatMap((m) => m.rects);
        if (pe.blank) { made.push({ pe, black: rects }); continue; }
        const S = await sourceAsync(pe.src); const blob = await X.redactedPage(S, pe.i, rects);
        const rec = await project.assets.add(blob, { name: `${safeName(doc.name)} page (redacted).pdf`, type: 'pdf', internal: true });
        const S2 = await E.open(rec.id, rec.name); opened.set(rec.id, S2); await E.pageInfo(S2, 0); made.push({ pe, rec });
      }
      history.checkpoint('Apply redactions', { merge: false });
      for (const x of made) {
        if (x.rec) { const id = M.addSource(doc, x.rec.assetId || x.rec.id, 'Redacted page', 1); doc.sources[id].redacted = true; x.pe.src = id; x.pe.i = 0; }
        else for (const r of x.black) doc.marks.push({ id: uid('mk'), type: 'rect', page: x.pe.id, x: r[0], y: r[1], w: r[2], h: r[3], fill: '#000000', color: null, width: 0, flat: true, date: Date.now() });
      }
      doc.marks = doc.marks.filter((m) => m.type !== 'redact'); touch(); pagesChanged(); viewer.invalidate();
      toast(`Redacted ${pageIds.length} page${pageIds.length === 1 ? '' : 's'}. Download to get the cleaned PDF.`, { kind: 'ok' }); learn.signal('pdf.redact');
    } catch (e) { toast('Redaction failed: ' + e.message, { kind: 'error' }); } finally { pr.close(); }
  }

  /* ---------------- Saving, pictures, printing ---------------- */
  async function exportPDF(pages, opts = {}) {
    await openSources(doc); const list = (pages || doc.pages.map((_, k) => k)).map((k) => doc.pages[k]).filter(Boolean);
    for (const pe of list) if (!pe.blank) { const S = sourceOf(pe.src); if (!S) throw new Error(`“${doc.sources[pe.src]?.name}” couldn’t be opened, so its pages can’t be saved.`); await E.pageInfo(S, pe.i); }
    await registerPdfFonts();
    return X.buildPDF(doc, (id) => sourceOf(id), { pages, author: author(), title: doc.name, ...opts });
  }
  async function renderBytesToImages(bytes, { scale = 2, type = 'image/png', quality = 0.92, onEach } = {}) {
    const pdf = await E.openBytes(bytes); const out = [];
    try { for (let i = 1; i <= pdf.numPages; i++) { const p = await pdf.getPage(i); const vp = p.getViewport({ scale }); const c = document.createElement('canvas'); c.width = Math.floor(vp.width); c.height = Math.floor(vp.height); await p.render({ canvas: c, canvasContext: c.getContext('2d', { alpha: false }), viewport: vp, background: '#ffffff' }).promise; out.push(await new Promise((r) => c.toBlob(r, type, quality))); onEach?.(i, pdf.numPages); } }
    finally { E.close(pdf); }
    return out;
  }
  async function pagePNG(k, scale = 2) { const bytes = await exportPDF([k], { comments: 'flatten' }); return (await renderBytesToImages(bytes, { scale }))[0]; }
  function downloadDialog(pre = {}) {
    if (!doc) return; const n = doc.pages.length; const redacts = doc.marks.filter((m) => m.type === 'redact').length;
    let fmt = pre.format || 'pdf', range = pre.pages ? 'custom' : 'all', comments = settings.get('pdf.dl.comments', 'keep'), lockForms = false, usePw = false, dpi = settings.get('pdf.dl.dpi', 150);
    const nameIn = textInput({ value: safeName(doc.name) + (pre.pages ? ` (pages ${M.pagesLabel(pre.pages)})` : '') });
    const rangeIn = textInput({ value: pre.pages ? M.pagesLabel(pre.pages) : '', placeholder: `e.g. 1-3, 5 (of ${n})` }); rangeIn.addEventListener('input', () => { range = 'custom'; drawRange(); });
    const pw = textInput({ type: 'password', placeholder: 'Password' }), pw2 = textInput({ type: 'password', placeholder: 'Type it again' });
    const rangeSel = selectBox({ value: range, options: [{ value: 'all', label: `All ${n} pages` }, { value: 'current', label: `This page (${viewer.current + 1})` }, { value: 'custom', label: 'Choose pages' }], onChange: (v) => { range = v; drawRange(); } });
    const drawRange = () => { rangeSel.value = range; rangeIn.style.display = range === 'custom' ? '' : 'none'; };
    const pdfOpts = h('div.stack');
    const drawPdf = () => {
      clear(pdfOpts); if (fmt !== 'pdf') { if (fmt === 'png' || fmt === 'jpg') pdfOpts.append(h('label.pf-dlrow', h('span', 'Quality'), selectBox({ value: String(dpi), options: [{ value: '72', label: 'Screen (72 dpi)' }, { value: '150', label: 'Good (150 dpi)' }, { value: '300', label: 'Print (300 dpi)' }], onChange: (v) => { dpi = +v; settings.set('pdf.dl.dpi', dpi); } }))); return; }
      pdfOpts.append(
        h('label.pf-dlrow', h('span', 'Markups'), selectBox({ value: comments, options: [{ value: 'keep', label: 'Keep as comments (others can edit them)' }, { value: 'flatten', label: 'Merge into the page (can’t be changed)' }], onChange: (v) => { comments = v; settings.set('pdf.dl.comments', v); } })),
        h('label.pf-dlrow', h('span', 'Form'), toggle({ value: lockForms, label: 'Lock the answers so they can’t be edited', onChange: (v) => { lockForms = v; } })),
        h('label.pf-dlrow', h('span', 'Password'), toggle({ value: usePw, label: 'Require a password to open', onChange: (v) => { usePw = v; pwRow.style.display = v ? '' : 'none'; } })), pwRow);
      pwRow.style.display = usePw ? '' : 'none';
    };
    const pwRow = h('div.pf-pwrow', pw, pw2, h('div.pf-pop-note', icon('info', 12), 'Uses strong AES encryption. Keep the password somewhere safe: it can’t be recovered.'));
    const fmtSel = selectBox({ value: fmt, options: [{ value: 'pdf', label: 'PDF' }, { value: 'png', label: 'Pictures (PNG)' }, { value: 'jpg', label: 'Pictures (JPG)' }, { value: 'txt', label: 'Text only (.txt)' }], onChange: (v) => { fmt = v; drawPdf(); } });
    drawRange(); drawPdf();
    modal({ title: 'Download', icon: 'download', width: 500,
      body: h('div.stack', redacts ? h('div.pf-warnbox', icon('triangle-alert', 14), `${redacts} redaction mark${redacts === 1 ? ' isn’t' : 's aren’t'} applied yet. Apply them first, or they won’t be in the file.`) : null,
        h('label.pf-dlrow', h('span', 'File name'), nameIn), h('label.pf-dlrow', h('span', 'Save as'), fmtSel), h('label.pf-dlrow', h('span', 'Pages'), h('div.pf-inline', rangeSel, rangeIn)), pdfOpts),
      actions: [{ label: 'Cancel' }, { label: 'Download', primary: true, onClick: async () => {
        let pages = null;
        if (range === 'current') pages = [viewer.current];
        else if (range === 'custom') { pages = M.parsePages(rangeIn.value, n); if (!pages.length) { toast('Type which pages to save, like 1-3, 5.', { kind: 'warn' }); return false; } }
        if (fmt === 'pdf' && usePw) { if (pw.value.length < 4) { toast('Use a password of at least 4 characters.', { kind: 'warn' }); return false; } if (pw.value !== pw2.value) { toast('The two passwords don’t match.', { kind: 'warn' }); return false; } }
        const name = safeName(nameIn.value || doc.name);
        if (redacts && fmt === 'pdf' && (pages || doc.pages.map((_, k) => k)).some((k) => doc.marks.some((m) => m.type === 'redact' && m.page === doc.pages[k].id))) { toast('Apply or clear the redaction marks first.', { kind: 'warn' }); return false; }
        const pr = progress({ title: 'Preparing your download…', cancellable: false });
        try {
          if (fmt === 'txt') { const all = await allText(); const ks = pages || all.map((_, k) => k); platform.download(new Blob([ks.map((k) => `--- Page ${k + 1} ---\n${all[k]}`).join('\n\n')], { type: 'text/plain' }), name + '.txt'); }
          else {
            const bytes = await exportPDF(pages, fmt === 'pdf' ? { comments, lockForms, password: usePw ? pw.value : '', onProgress: (p) => pr.set(p * 0.9, 'Building the PDF…') } : { comments: 'flatten', onProgress: (p) => pr.set(p * 0.3, 'Preparing pages…') });
            if (fmt === 'pdf') platform.download(new Blob([bytes], { type: 'application/pdf' }), name + '.pdf');
            else {
              const imgs = await renderBytesToImages(bytes, { scale: dpi / 72, type: fmt === 'jpg' ? 'image/jpeg' : 'image/png', onEach: (i, t) => pr.set(0.3 + 0.7 * i / t, `Page ${i} of ${t}`) });
              const ks = pages || doc.pages.map((_, k) => k);
              if (imgs.length === 1) platform.download(imgs[0], `${name}.${fmt}`);
              else platform.download(await zip(imgs.map((b, i) => ({ name: `${name} - page ${ks[i] + 1}.${fmt}`, data: b, compress: false }))), name + ` (${fmt.toUpperCase()}).zip`);
            }
          }
          learn.signal('pdf.download');
        } catch (e) { toast(/PDF\/A/.test(e.message) ? 'This PDF is an archive (PDF/A) file, and those can’t have a password. Download it without one.' : 'Download failed: ' + e.message, { kind: 'error', ms: 8000 }); return false; }
        finally { pr.close(); }
      } }] });
  }
  async function printDoc() {
    if (!doc) return; const pr = progress({ title: 'Getting ready to print…', cancellable: false });
    try {
      const bytes = await exportPDF(null, { comments: 'flatten', onProgress: (p) => pr.set(p * 0.3, 'Preparing pages…') });
      const scale = doc.pages.length > 120 ? 1.3 : 2;
      const imgs = await renderBytesToImages(bytes, { scale, type: 'image/jpeg', quality: 0.9, onEach: (i, t) => pr.set(0.3 + 0.7 * i / t, `Page ${i} of ${t}`) });
      const urls = imgs.map((b) => URL.createObjectURL(b));
      const frame = h('iframe', { style: { position: 'fixed', width: '0', height: '0', border: '0', right: '0', bottom: '0' } }); document.body.append(frame);
      const d = frame.contentDocument; d.open(); d.write(`<!doctype html><html><head><title>${safeName(doc.name)}</title><style>@page{margin:0}html,body{margin:0;padding:0}img{display:block;width:100vw;height:100vh;object-fit:contain;page-break-after:always;break-after:page}img:last-child{page-break-after:auto;break-after:auto}</style></head><body>${urls.map((u) => `<img src="${u}">`).join('')}</body></html>`); d.close();
      await Promise.all([...d.images].map((im) => (im.complete ? 0 : new Promise((r) => { im.onload = im.onerror = r; }))));
      pr.close(); frame.contentWindow.focus(); frame.contentWindow.print();
      setTimeout(() => { frame.remove(); urls.forEach((u) => URL.revokeObjectURL(u)); }, 60000);
    } catch (e) { pr.close(); toast('Printing failed: ' + e.message + '. You can download the PDF and print it from there.', { kind: 'error', ms: 8000 }); }
  }

  /* ---------------- Page numbers, header, watermark ---------------- */
  function decorDialog(kind) {
    if (!doc) return; const prev = clone(doc[kind]);
    const defaults = { numbers: { format: 'Page {n} of {total}', pos: 'bottom-center', size: 10, color: '#333333', start: 1, skipFirst: false }, header: { text: doc.name, pos: 'top-center', size: 10, color: '#333333' }, watermark: { text: 'DRAFT', color: '#d93636', opacity: 0.18, diagonal: true } }[kind];
    const cur = { ...defaults, ...(doc[kind] || {}) }; const live = () => { doc[kind] = clone(cur); viewer.drawMarks(); };
    const posOpts = Object.entries(M.NUMBER_POSITIONS).map(([value, label]) => ({ value, label }));
    const rows = [];
    if (kind === 'numbers') rows.push(h('label.pf-dlrow', h('span', 'Style'), selectBox({ value: cur.format, options: M.NUMBER_FORMATS.map(([value, label]) => ({ value, label })), onChange: (v) => { cur.format = v; live(); } })), h('label.pf-dlrow', h('span', 'Start at'), num({ value: cur.start || 1, min: 0, max: 99999, width: 80, onChange: (v) => { cur.start = v; live(); } })), h('label.pf-dlrow', h('span', 'Cover page'), toggle({ value: cur.skipFirst, label: 'Don’t number the first page', onChange: (v) => { cur.skipFirst = v; live(); } })));
    if (kind !== 'numbers') rows.push(h('label.pf-dlrow', h('span', 'Text'), textInput({ value: cur.text, onInput: (v) => { cur.text = v; live(); } })));
    if (kind !== 'watermark') rows.push(h('label.pf-dlrow', h('span', 'Position'), selectBox({ value: cur.pos, options: posOpts, onChange: (v) => { cur.pos = v; live(); } })), h('label.pf-dlrow', h('span', 'Size'), num({ value: cur.size, min: 5, max: 48, width: 70, onChange: (v) => { cur.size = v; live(); } })));
    else rows.push(h('label.pf-dlrow', h('span', 'Opacity'), slider({ min: 5, max: 80, step: 1, value: Math.round(cur.opacity * 100), format: (x) => x + '%', onInput: (x) => { cur.opacity = x / 100; live(); } }).el), h('label.pf-dlrow', h('span', 'Angle'), toggle({ value: cur.diagonal !== false, label: 'Diagonal', onChange: (v) => { cur.diagonal = v; live(); } })));
    rows.push(h('label.pf-dlrow', h('span', 'Color'), colorRowSimple(cur.color, (c) => { cur.color = c; live(); })));
    let done = false;
    modal({ title: { numbers: 'Page numbers', header: 'Header or footer', watermark: 'Watermark' }[kind], icon: { numbers: 'list-ordered', header: 'type', watermark: 'droplet' }[kind], width: 460,
      body: h('div.stack', h('div.muted', 'You see it on the pages right away. It’s added to every page when you download.'), ...rows),
      actions: [prev ? { label: 'Remove', danger: true, onClick: () => { done = true; doc[kind] = prev; history.checkpoint('Remove ' + kind, { merge: false }); doc[kind] = null; touch(); viewer.drawMarks(); sidebar.refresh('marks'); } } : null, { label: 'Cancel' }, { label: 'Apply', primary: true, onClick: () => { done = true; doc[kind] = prev; history.checkpoint({ numbers: 'Page numbers', header: 'Header', watermark: 'Watermark' }[kind], { merge: false }); doc[kind] = clone(cur); touch(); viewer.drawMarks(); sidebar.refresh('marks'); organizer.redraw(); } }].filter(Boolean),
      onClose: () => { if (!done) { doc[kind] = prev; viewer.drawMarks(); } } });
    live();
  }
  const colorRowSimple = (value, onPick) => { const c = h('input', { type: 'color', value: /^#[0-9a-f]{6}$/i.test(value) ? value : '#333333' }); c.addEventListener('input', () => onPick(c.value)); return h('div.pf-inline', ...['#333333', '#111111', '#d93636', '#2f6fdf', '#1f9d55', '#9aa0aa'].map((x) => h('button.pf-sw', { type: 'button', style: { background: x }, onclick: () => { c.value = x; onPick(x); } })), c); };

  /* ---------------- Context menu ---------------- */
  function onContext(e, info) {
    if (!doc) return; e.preventDefault();
    const at = info.page ? { page: info.page, u: info.u, v: info.v } : null;
    if (info.sel) {
      const t = info.sel.text; const short = t.length > 28 ? t.slice(0, 26) + '…' : t;
      contextMenu(e, [
        { label: 'Copy', icon: 'copy', shortcut: 'Ctrl+C', onClick: () => { copyText(t); } },
        '-', { label: 'Highlight', icon: 'highlighter', onClick: () => markSelection('highlight', info.sel) }, { label: 'Underline', icon: 'underline', onClick: () => markSelection('underline', info.sel) }, { label: 'Strikethrough', icon: 'strikethrough', onClick: () => markSelection('strike', info.sel) },
        { label: 'Highlight and add a note', icon: 'message-square', onClick: () => { const [m] = markSelection('highlight', info.sel); if (m) setTimeout(() => editNote(m, false), 30); } },
        { label: 'Change this text…', icon: 'type', onClick: () => replaceText(info.sel) },
        { label: 'Redact', icon: 'redact', onClick: () => markSelection('redact', info.sel) },
        '-', { label: 'Explain this', icon: 'sparkles', onClick: () => explain('explain', t) }, { label: 'Say it more simply', icon: 'sparkles', onClick: () => explain('simplify', t) },
        { label: 'Translate', icon: 'languages', submenu: LANGS.map((l) => ({ label: l, onClick: () => explain('translate', t, l) })) },
        t.split(/\s+/).length <= 4 ? { label: `Define “${short}”`, icon: 'book-open', onClick: () => explain('define', t) } : null,
        { label: `Search for “${short}”`, icon: 'search', onClick: () => sidebar.find(t.slice(0, 120)) },
      ].filter(Boolean));
      return;
    }
    if (info.mark) {
      const m = info.mark; if (!selection.includes(m.id)) { if (tool !== 'select') setTool('select'); select([m.id]); }
      const ids = selection.length ? selection : [m.id];
      contextMenu(e, [
        { header: ids.length > 1 ? `${ids.length} markups` : M.markName(m) },
        { label: m.note ? 'Edit note' : 'Add a note', icon: 'message-square', onClick: () => editNote(m) },
        m.type === 'text' ? { label: 'Edit text', icon: 'type', onClick: () => viewer.startEdit(m) } : null,
        !['image', 'redact', 'stamp'].includes(m.type) ? { label: 'Color', icon: 'palette', submenu: (M.TEXT_MARKUPS.includes(m.type) && m.type === 'highlight' || m.type === 'note' ? HL_COLORS : INK_COLORS).map((c) => ({ label: c, icon: 'circle', onClick: () => editMarks('Change color', ids, (x) => { x.color = c; }) })) } : null,
        '-', { label: 'Copy', icon: 'copy', shortcut: 'Ctrl+C', onClick: copyMarks }, { label: 'Duplicate', icon: 'copy-plus', shortcut: 'Ctrl+D', onClick: duplicateMarks },
        { label: 'Bring to front', icon: 'bring-to-front', onClick: () => { history.checkpoint('Bring to front', { merge: false }); const set = new Set(ids); const ms = doc.marks.filter((x) => set.has(x.id)); doc.marks = doc.marks.filter((x) => !set.has(x.id)).concat(ms); touch(); viewer.drawMarks(); } },
        '-', { label: 'Delete', icon: 'trash', danger: true, shortcut: 'Del', onClick: () => deleteMarks(ids) },
      ].filter(Boolean));
      return;
    }
    if (!at) return;
    const k = doc.pages.findIndex((p) => p.id === at.page); const sigs = savedSignatures();
    const addHere = (t) => simulateClick(at, t);
    contextMenu(e, [
      clip?.length ? { label: 'Paste', icon: 'clipboard-paste', shortcut: 'Ctrl+V', onClick: pasteMarks } : null,
      { label: 'Add a note here', icon: 'sticky-note', onClick: () => addHere('note') }, { label: 'Add text here', icon: 'type', onClick: () => addHere('text') }, { label: 'Add today’s date here', icon: 'calendar', onClick: () => addHere('date') },
      { label: 'Sign here', icon: 'signature', submenu: [...sigs.map((s) => ({ label: s.kind === 'initials' ? 'My initials' : 'My signature', icon: s.kind === 'initials' ? 'type' : 'signature', onClick: async () => { const asset = await sigAsset(s); const W = s.kind === 'initials' ? 54 : 150; const H = Math.min(W * s.h / s.w, s.kind === 'initials' ? 40 : 70); placing = { w: W, h: H, asset, sig: s.kind }; placeAt(at.page, at.u, at.v); } })), sigs.length ? '-' : null, { label: 'New signature…', icon: 'plus', onClick: () => newSignature('signature') }].filter(Boolean) },
      { label: 'Stamp here', icon: 'stamp', submenu: Object.entries(M.STAMPS).map(([key, [label]]) => ({ label, onClick: () => { setStyle('stamp', { kind: key }); addHere('stamp'); } })) },
      '-', { label: `Page ${k + 1}`, icon: 'file-text', submenu: [{ label: 'Rotate left', icon: 'rotate-ccw', onClick: () => rotatePages([k], -90) }, { label: 'Rotate right', icon: 'rotate-cw', onClick: () => rotatePages([k], 90) }, { label: 'Insert a blank page after', icon: 'file-plus', onClick: () => insertBlank(k + 1) }, { label: 'Copy the page’s text', icon: 'clipboard', onClick: async () => { copyText(await pageText(k)); toast('Text copied.', { kind: 'ok' }); } }, '-', { label: 'Delete this page', icon: 'trash', danger: true, onClick: () => deletePages([k]) }] },
      { label: 'Select all text on this page', icon: 'text-cursor', onClick: () => selectPageText(k) },
    ].filter(Boolean));
  }
  function simulateClick(at, t) {
    const st0 = style(t); const today = new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }); let m;
    if (t === 'text' || t === 'date') { const size = st0.size || 12; const txt = t === 'date' ? today : ''; m = { type: 'text', page: at.page, x: at.u - 2, y: at.v - size * 0.75, w: t === 'date' ? K.measure(txt, size, st0.font, st0.bold) + 8 : 180, text: txt, size, font: st0.font || 'sans', bold: !!st0.bold, color: st0.color || '#111111', align: 'left' }; m.h = K.textHeight(m); }
    else if (t === 'note') m = { type: 'note', page: at.page, x: at.u - 10, y: at.v - 10, w: 20, h: 20, color: st0.color || '#ffd84d', note: '' };
    else if (t === 'stamp') { const H = 34, sub = st0.withDate ? `${st0.name ? st0.name + ' · ' : ''}${today}` : ''; const W = K.stampWidth(st0.kind, H, sub); m = { type: 'stamp', page: at.page, kind: st0.kind, sub, x: at.u - W / 2, y: at.v - H / 2, w: W, h: H, color: (M.STAMPS[st0.kind] || [])[1] }; }
    if (!m) return; const made = addMark(m);
    if (t === 'text') setTimeout(() => viewer.startEdit(made, true), 0); if (t === 'note') setTimeout(() => editNote(made, true), 0);
  }
  function selectPageText(k) { const sl = viewer.slot(doc.pages[k]?.id); const tl = sl?.el.querySelector('.textLayer'); if (!tl) { toast('This page has no text to select (it may be a scan).'); return; } const r = document.createRange(); r.selectNodeContents(tl); const s = getSelection(); s.removeAllRanges(); s.addRange(r); }
  async function replaceText(sel) {
    const v = await ask({ title: 'Change this text', label: 'The old text is covered with white and your new text goes on top. (This doesn’t change the words hidden underneath: use Redact to remove words for good.)', value: sel.text, multiline: sel.text.length > 60, okLabel: 'Change text' });
    if (v == null || v === sel.text) return; getSelection()?.removeAllRanges();
    const first = sel.pages[0]; const r = first.rects[0]; const size = clamp(r[3] * 0.8, 5, 72); const ts = style('text');
    const list = [];
    for (const p of sel.pages) for (const q of p.rects) list.push({ type: 'rect', page: p.page, x: q[0] - 0.5, y: q[1] - 0.5, w: q[2] + 1, h: q[3] + 1, fill: '#ffffff', color: null, width: 0, flat: true });
    const tm = { type: 'text', page: first.page, x: r[0] - 2, y: r[1] + r[3] / 2 - size * 0.6 - 2, w: Math.max(r[2] + 8, K.measure(v.split('\n')[0], size, ts.font) + 10), text: v, size, font: ts.font, bold: false, color: '#111111', align: 'left', flat: true }; tm.h = K.textHeight(tm);
    list.push(tm); const made = addMarks(list, 'Change text'); select([made[made.length - 1].id]);
  }
  async function explain(kind, text, lang) {
    if (!ai.hasAny('chat')) { toast('Set up an AI model first (Settings → AI models & keys). It can run on this computer for free.', { kind: 'warn', ms: 7000, action: { label: 'Set up AI', onClick: () => commands.run('settings.ai') } }); return; }
    const title = { explain: 'Explanation', simplify: 'In simpler words', translate: `In ${lang}`, define: 'Definition' }[kind];
    const out = h('div.pf-ai-out', h('span.muted', 'Thinking…'));
    let result = '';
    const m = modal({ title, icon: 'sparkles', width: 520, body: h('div.stack', h('div.pf-ai-quote', text.length > 400 ? text.slice(0, 397) + '…' : text), out),
      actions: [{ label: 'Copy', onClick: () => { if (result) copyText(result); return false; } }, { label: 'Close', primary: true }] });
    try { result = (await ai.complete(AI.explainPrompt(kind, text, lang), { temperature: 0.3, maxTokens: 600 })).trim(); out.replaceChildren(h('div', { style: { whiteSpace: 'pre-wrap' } }, result)); learn.signal('pdf.ai'); }
    catch (e) { out.replaceChildren(h('span', { style: { color: 'var(--danger)' } }, e.message)); }
    void m;
  }

  /* ---------------- Keyboard ---------------- */
  window.addEventListener('keydown', (e) => {
    if (shell.current !== 'pdf' || !doc || editor.style.display === 'none' || organizer.isOpen || e.defaultPrevented || document.querySelector('.modal-backdrop:not(.closing), .palette-backdrop')) return;
    if (isTyping(e) || viewer.isEditing()) return;
    const k = e.key, ctrl = e.ctrlKey || e.metaKey, lower = k.length === 1 ? k.toLowerCase() : k;
    const done = () => { e.preventDefault(); e.stopPropagation(); };
    if (k === 'Escape') { closePopovers(); if (placing) { placing = null; viewer.el.dataset.tool = toolKind(tool); } else if (selection.length) select([]); else if (tool !== 'select') setTool('select'); else { getSelection()?.removeAllRanges(); viewer.setFind(null); } return done(); }
    if ((k === 'Delete' || k === 'Backspace') && selection.length) { deleteMarks(selection); return done(); }
    if (k.startsWith('Arrow') && selection.length && !ctrl) { const d = e.shiftKey ? 10 : 1; const dx = k === 'ArrowLeft' ? -d : k === 'ArrowRight' ? d : 0, dy = k === 'ArrowUp' ? -d : k === 'ArrowDown' ? d : 0; editMarks('Nudge', selection, (m) => M.moveMark(m, dx, dy), { merge: true }); return done(); }
    if (ctrl) {
      if (lower === 'c' && selection.length && !viewer.selectionInfo()) { copyMarks(); return done(); }
      if (lower === 'v' && clip?.length) { pasteMarks(); return done(); }
      if (lower === 'd') { duplicateMarks(); return done(); }
      if (lower === 'f') { const t = viewer.selectionInfo()?.text; sidebar.find(t && t.length < 120 ? t : null); return done(); }
      if (lower === 'a' && !e.shiftKey) { const page = doc.pages[viewer.current]?.id; const ids = doc.marks.filter((m) => m.page === page).map((m) => m.id); if (tool === 'select' && ids.length && !viewer.selectionInfo()) select(ids); else selectPageText(viewer.current); return done(); }
      if (lower === 'i' && e.shiftKey) { invertSelection(); return done(); }
      if (lower === 'p') { printDoc(); return done(); }
      if (k === '=' || k === '+') { viewer.setZoom(viewer.zoom * 1.2); return done(); }
      if (k === '-') { viewer.setZoom(viewer.zoom / 1.2); return done(); }
      if (k === '0') { viewer.fit('width'); return done(); }
      return;
    }
    if (e.altKey) return;
    if (k === 'PageDown' || (k === 'ArrowRight' && !selection.length)) { goTo(viewer.current + 1); return done(); }
    if (k === 'PageUp' || (k === 'ArrowLeft' && !selection.length)) { goTo(viewer.current - 1); return done(); }
    if (k === 'Home') { goTo(0); return done(); }
    if (k === 'End') { goTo(doc.pages.length - 1); return done(); }
    if (lower === 's' && !e.shiftKey) { signMenu(signBtn); return done(); }
    const t = KEYS[lower]; if (t && !e.shiftKey) { setTool(t); return done(); }
  });

  /* ---------------- Documents ---------------- */
  async function newDocFromFiles(files, { name, organize = false } = {}) {
    const busy = toast(`Opening ${files.length === 1 ? '“' + (files[0].name || 'file') + '”' : files.length + ' files'}…`, { ms: 0 });
    const d = M.newDoc(name || stripExt(files[0]?.name || 'Untitled PDF'));
    try {
      for (const f of files) { try { const r = await importFile(f); const id = M.addSource(d, r.assetId, r.name, r.n); if (r.locked) d.sources[id].locked = true; d.pages.push(...M.pagesOf(id, r.n)); } catch (e) { toast(e.message, { kind: 'error' }); } }
    } finally { busy(); }
    if (!d.pages.length) return null;
    if (files.length > 1 && !name) d.name = 'Combined PDF';
    st.docs.unshift(d); project.touch('pdf'); await openDoc(d.id); learn.signal('pdf.open');
    if (organize) organizer.open();
    return d;
  }
  async function docFromAssets(ids) {
    const d = M.newDoc(stripExt(project.assets.get(ids[0])?.name || 'PDF'));
    for (const id of ids) { try { const a = project.assets.get(id); const S = await E.open(id, a?.name); opened.set(id, S); const sid = M.addSource(d, id, a?.name || 'PDF', S.n); if (S.encrypted) d.sources[sid].locked = true; d.pages.push(...M.pagesOf(sid, S.n)); } catch (e) { toast(e.message, { kind: 'error' }); } }
    if (!d.pages.length) return null; st.docs.unshift(d); project.touch('pdf'); await openDoc(d.id); return d;
  }
  function newBlankDoc() { const d = M.newDoc('Untitled PDF'); d.pages.push(M.blankPage()); st.docs.unshift(d); project.touch('pdf'); openDoc(d.id); }
  async function openDoc(id) {
    const d = st.docs.find((x) => x.id === id); if (!d) return;
    viewer.finishEdit(); organizer.close(); closePopovers();
    doc = d; st.active = id; selection = []; placing = null; clip = clip || null; history.undoStack.length = 0; history.redoStack.length = 0; updateUndo();
    d.view ||= { page: 0 }; d.fields ||= {}; d.marks ||= [];
    start.style.display = 'none'; editor.style.display = ''; titleInput.value = d.name; viewer.reset(); sidebar.clearPageSel(); sidebar.refresh('doc');
    await registerPdfFonts(); await openSources(d); if (doc !== d) return;
    await loadInfo(d); if (doc !== d) return;
    setTool('select'); viewer.fit(settings.get('pdf.fit', 'width')); viewer.scrollToPage(d.view.page || 0); updatePill(); ensureUrls(d); sidebar.refresh('doc'); pageTextSoon();
    d.opened = Date.now(); project.touch('pdf');
    requestAnimationFrame(() => viewer.el.focus({ preventScroll: true }));
  }
  function showStart() { viewer.finishEdit(); organizer.close(); closePopovers(); if (doc && st.covers) delete st.covers[doc.id]; doc = null; st.active = null; editor.style.display = 'none'; start.style.display = ''; drawStart(); project.touch('pdf'); }

  /* ---------------- Start screen ---------------- */
  function drawStart() {
    clear(start);
    const openBtn = button({ icon: 'file-text', label: 'Open a PDF', variant: 'primary', onClick: async () => { const f = await pickFiles({ accept: 'application/pdf,.pdf,image/*', multiple: true }); if (f?.length) newDocFromFiles(f, { organize: f.length > 1 }); } });
    const card = (ic, title, text, onClick, color) => h('button.pf-qcard', { type: 'button', onclick: onClick }, h('span.pf-qic', { style: { background: color } }, icon(ic, 20)), h('span.pf-qt', title), h('span.pf-qd', text));
    const drop = h('div.pf-drop', icon('upload', 26), h('div.pf-drop-t', 'Drop PDFs or pictures here'), h('div.muted', 'or'), openBtn);
    drop.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); drop.classList.add('over'); } });
    drop.addEventListener('dragleave', () => drop.classList.remove('over'));
    drop.addEventListener('drop', (e) => { e.preventDefault(); e.stopPropagation(); drop.classList.remove('over'); const f = [...e.dataTransfer.files].filter((x) => isPdf(x) || x.type.startsWith('image/')); if (f.length) newDocFromFiles(f, { organize: f.length > 1 }); });
    const quick = h('div.pf-quick',
      card('signature', 'Fill in & sign', 'Type into forms and add your signature.', async () => { const f = await pickFiles({ accept: 'application/pdf,.pdf' }); if (f?.[0]) { const d = await newDocFromFiles([f[0]]); if (d) { sidebar.show('form'); toast('Click a field to type in it (or use Text to type anywhere), then click Sign.', { ms: 6000 }); } } }, 'linear-gradient(135deg,#7c4dd8,#c04de0)'),
      card('combine', 'Combine files', 'Put PDFs and pictures together into one PDF.', async () => { const f = await pickFiles({ accept: 'application/pdf,.pdf,image/*', multiple: true }); if (f?.length) newDocFromFiles(f, { name: f.length > 1 ? 'Combined PDF' : undefined, organize: true }); }, 'linear-gradient(135deg,#0f9b8e,#36c98d)'),
      card('image-plus', 'Pictures to PDF', 'Turn photos or scans into one PDF.', async () => { const f = await pickFiles({ accept: 'image/*', multiple: true }); if (f?.length) newDocFromFiles(f, { name: 'Pictures', organize: f.length > 1 }); }, 'linear-gradient(135deg,#ff7a45,#e8467c)'),
      card('file-plus', 'Blank PDF', 'Start with an empty page to write or draw on.', newBlankDoc, 'linear-gradient(135deg,#2f6fdf,#43a3ff)'));
    const recent = st.docs.slice().sort((a, b) => (b.opened || b.updated) - (a.opened || a.updated));
    const grid = h('div.pf-recent');
    for (const d of recent.slice(0, 24)) {
      const prev = h('div.pf-rprev'); const c = h('div.pf-rcard', { title: d.name, onclick: () => openDoc(d.id) }, prev, h('div.pf-rname', d.name), h('div.pf-rmeta', `${d.pages.length} page${d.pages.length === 1 ? '' : 's'} · ${fmtDate(d.updated)}`));
      c.addEventListener('contextmenu', (e) => contextMenu(e, [{ label: 'Open', icon: 'file-text', onClick: () => openDoc(d.id) }, { label: 'Rename…', icon: 'pencil', onClick: async () => { const v = await ask({ title: 'Rename', value: d.name }); if (v?.trim()) { d.name = v.trim(); project.touch('pdf'); drawStart(); } } }, { label: 'Make a copy', icon: 'copy', onClick: () => { const c2 = { ...clone(d), id: uid('pdf'), name: d.name + ' (copy)', created: Date.now(), updated: Date.now() }; st.docs.unshift(c2); project.touch('pdf'); drawStart(); } }, '-', { label: 'Remove', icon: 'trash', danger: true, onClick: () => removeDoc(d) }]));
      grid.append(c); preview(d, prev);
    }
    start.append(...[h('div.pf-hero', h('div.pf-hero-t', icon('file-text', 26), h('span', 'Enterprise PDF')), h('div.pf-hero-s', 'Read, mark up, fill in, sign, organize and combine PDFs. Your original files are never changed.')), drop, quick,
      recent.length ? h('div.pf-sec', h('div.pf-sec-t', 'Recent PDFs in this project'), grid) : null].filter(Boolean));
  }
  // The start screen shows a small picture of each PDF's first page. It's kept in the project so the list opens
  // instantly, but never for password-protected files: those show a lock, so nothing of them is stored unprotected.
  async function preview(d, box) {
    const pe = d.pages[0]; if (!pe) return;
    if (pe.blank) { box.append(h('div.pf-rpaper', { style: { aspectRatio: `${pe.blank[0]} / ${pe.blank[1]}` } })); return; }
    const s = d.sources[pe.src]; if (!s) return; if (s.locked) { box.append(h('div.pf-rlock', icon('lock', 22))); return; }
    st.covers ||= {};
    let url = st.covers[d.id];
    if (!url) {
      try {
        const had = opened.has(s.assetId); const S = opened.get(s.assetId) || await E.open(s.assetId, s.name, { prompt: false });
        if (S.encrypted) { s.locked = true; if (!had) E.forget(s.assetId); box.append(h('div.pf-rlock', icon('lock', 22))); return; }
        const inf = await E.pageInfo(S, pe.i); const R = M.norm360((inf.rotate || 0) + (pe.rot || 0)); const c = document.createElement('canvas');
        await E.render(S, pe.i, c, { scale: 240 / (R % 180 ? inf.h : inf.w), rotation: R }).promise;
        url = c.toDataURL('image/jpeg', 0.75); st.covers[d.id] = url; project.touch('pdf');
        if (!had && !doc) E.forget(s.assetId); else if (!had) opened.set(s.assetId, S);
      } catch { box.append(h('div.pf-rlock', icon('file-text', 22))); return; }
    }
    box.append(h('img.pf-rimg', { src: url, alt: '', draggable: false }));
  }
  async function removeDoc(d) {
    if (!(await confirmDialog({ title: `Remove “${d.name}”?`, message: 'Its markups and form answers are removed from this project. The original files stay in the project’s media.', okLabel: 'Remove', danger: true }))) return;
    st.docs = st.docs.filter((x) => x.id !== d.id); if (st.covers) delete st.covers[d.id];
    const stillUsed = new Set(st.docs.flatMap((x) => Object.values(x.sources).map((s) => s.assetId)));
    for (const s of Object.values(d.sources)) { const a = project.assets.get(s.assetId); if (a?.internal && !stillUsed.has(s.assetId)) { E.forget(s.assetId); opened.delete(s.assetId); project.assets.remove(s.assetId); } }
    project.touch('pdf'); if (doc?.id === d.id) showStart(); else drawStart();
  }

  /* ---------------- Properties ---------------- */
  async function propertiesDialog() {
    if (!doc) return; const pe = doc.pages[viewer.current]; const inf = pe?.blank ? { w: pe.blank[0], h: pe.blank[1] } : sourceOf(pe?.src)?.info[pe?.i];
    const sz = inf ? `${(inf.w / 72).toFixed(2)} × ${(inf.h / 72).toFixed(2)} in (${Math.round(inf.w / 72 * 25.4)} × ${Math.round(inf.h / 72 * 25.4)} mm)` : '—';
    const rows = [['Pages', String(doc.pages.length)], ['This page’s size', sz], ['Markups', String(doc.marks.length)], ['Created here', fmtDate(doc.created)]];
    const files = await Promise.all(Object.entries(doc.sources).filter(([id]) => doc.pages.some((p) => p.src === id)).map(async ([id, s]) => { const S = sourceOf(id); const m = S ? await E.meta(S) : {}; return h('div.pf-file', icon(s.locked ? 'lock' : 'file-text', 14), h('div', h('div', s.name + (s.redacted ? ' (redacted)' : '')), h('div.muted', [S ? `${S.n} page${S.n === 1 ? '' : 's'}` : 'not open', m.Title ? `“${m.Title}”` : '', m.Author ? 'by ' + m.Author : '', m.Producer ? 'made with ' + m.Producer : ''].filter(Boolean).join(' · ')))); }));
    modal({ title: 'About this PDF', icon: 'info', width: 480, body: h('div.stack', h('div.pf-props', rows.map(([a, b]) => h('div.info-row', h('span.muted', a), h('span', b)))), h('div.pf-sec-t', 'Files'), ...files), actions: [{ label: 'Close', primary: true }] });
  }

  /* ---------------- AI ---------------- */
  const T = (name, title, description, properties, run, { mutates = true, required } = {}) => ({ name, title, description, parameters: { type: 'object', properties, required }, run, mutates, summarize: (a) => a.text || a.query || a.pages || a.name || (a.page ? 'page ' + a.page : '') });
  const needDoc = () => { if (!doc) throw new Error('No PDF is open. Ask the user to open one first.'); };
  const pageArg = (p) => { const k = Math.round(Number(p)) - 1; if (!(k >= 0 && k < doc.pages.length)) throw new Error(`There is no page ${p}. The PDF has ${doc.pages.length} pages.`); return k; };
  async function findText(q, onPage = null) {
    const texts = await allText(); const out = []; const re = new RegExp(q.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+'), 'gi');
    for (const [k, t] of texts.entries()) { if (onPage != null && k !== onPage) continue; re.lastIndex = 0; let m; while ((m = re.exec(t)) && out.length < 40) { out.push({ k, start: m.index, end: m.index + m[0].length, snip: t.slice(Math.max(0, m.index - 50), m.index + m[0].length + 50).replace(/\s+/g, ' ') }); if (!m[0].length) re.lastIndex++; } }
    return out;
  }
  const aiTools = () => [
    T('pdf_info', 'Look at the PDF', 'Name, number of pages, the page being read, markups and form fields.', {}, async () => { needDoc(); const fields = await viewer.allFields(); return { name: doc.name, pages: doc.pages.length, currentPage: viewer.current + 1, files: Object.values(doc.sources).map((s) => s.name), markups: doc.marks.length, formFields: fields.length, pageNumbers: !!doc.numbers, watermark: doc.watermark?.text || null }; }, { mutates: false }),
    T('read_pages', 'Read pages', 'Read the text of pages (1-based, at most 8 pages per call).', { from: { type: 'number' }, to: { type: 'number' } }, async (a) => { needDoc(); const f = pageArg(a.from || 1), t = clamp(Math.round(a.to || a.from || 1) - 1, f, Math.min(doc.pages.length - 1, f + 7)); const out = []; for (let k = f; k <= t; k++) out.push({ page: k + 1, text: (await pageText(k)).slice(0, 6000) }); return { pages: out }; }, { mutates: false, required: ['from'] }),
    T('search_text', 'Search the PDF', 'Find a word or phrase. Returns the pages and a bit of text around each match.', { query: { type: 'string' } }, async (a) => { needDoc(); const r = await findText(String(a.query || '')); return { matches: r.slice(0, 30).map((x) => ({ page: x.k + 1, text: x.snip })), total: r.length }; }, { mutates: false, required: ['query'] }),
    T('go_to_page', 'Go to a page', 'Show a page to the user.', { page: { type: 'number' } }, async (a) => { needDoc(); goTo(pageArg(a.page), { smooth: true }); return { ok: true }; }, { mutates: false, required: ['page'] }),
    T('highlight_text', 'Highlight text', 'Highlight every place a phrase appears (or only on one page). Optional color as hex.', { text: { type: 'string' }, page: { type: 'number' }, color: { type: 'string' }, note: { type: 'string' } }, async (a) => {
      needDoc(); const r = await findText(String(a.text || ''), a.page ? pageArg(a.page) : null); if (!r.length) return { error: 'That text isn’t in the PDF (or the page has no text).' };
      const c = /^#[0-9a-f]{6}$/i.test(a.color || '') ? a.color : style('highlight').color; const list = [];
      for (const x of r.slice(0, 25)) { const rects = await viewer.textRects(doc.pages[x.k].id, x.start, x.end); if (rects.length) list.push({ type: 'highlight', page: doc.pages[x.k].id, rects, color: c, opacity: 1, text: a.text, note: a.note || undefined }); }
      addMarks(list, 'AI highlight'); if (list[0]) goTo(doc.pages.findIndex((p) => p.id === list[0].page), { smooth: true }); return { ok: true, highlighted: list.length };
    }, { required: ['text'] }),
    T('add_note', 'Add a note', 'Pin a note to a page. x, y in points from the top-left (a page is about 612 × 792); leave them out to use the top-right margin.', { page: { type: 'number' }, text: { type: 'string' }, x: { type: 'number' }, y: { type: 'number' } }, async (a) => { needDoc(); const k = pageArg(a.page || viewer.current + 1); const pe = doc.pages[k]; const inf = pe.blank ? { w: pe.blank[0] } : sourceOf(pe.src)?.info[pe.i] || { w: 612 }; const m = addMark({ type: 'note', page: pe.id, x: a.x ?? inf.w - 40, y: a.y ?? 24, w: 20, h: 20, color: style('note').color, note: String(a.text || '') }, { label: 'AI note' }); return { ok: true, id: m.id }; }, { required: ['text'] }),
    T('add_text', 'Type on a page', 'Put text on a page (for forms that aren’t fillable). x, y in points from the top-left.', { page: { type: 'number' }, text: { type: 'string' }, x: { type: 'number' }, y: { type: 'number' }, size: { type: 'number' } }, async (a) => { needDoc(); const k = pageArg(a.page || viewer.current + 1); const ts = style('text'); const size = clamp(a.size || ts.size || 12, 5, 72); const m = { type: 'text', page: doc.pages[k].id, x: a.x ?? 72, y: a.y ?? 72, w: Math.max(60, K.measure(String(a.text).split('\n')[0], size, ts.font) + 10), text: String(a.text || ''), size, font: ts.font, bold: false, color: ts.color, align: 'left' }; m.h = K.textHeight(m); const made = addMark(m, { label: 'AI text' }); return { ok: true, id: made.id }; }, { required: ['text', 'x', 'y'] }),
    T('list_form_fields', 'List the form fields', 'Every fillable field with its current value and options.', {}, async () => { needDoc(); const f = await viewer.allFields(); return { fields: f.map((x) => ({ name: x.name, label: x.label || undefined, type: x.type, value: x.value, options: x.options?.length ? x.options : undefined, page: x.page + 1, required: x.required || undefined })) }; }, { mutates: false }),
    T('fill_form_field', 'Fill in a field', 'Set a form field by name. Checkboxes: true/false. Radio buttons and lists: one of the options.', { name: { type: 'string' }, value: { type: 'string' } }, async (a) => { needDoc(); const f = (await viewer.allFields()).find((x) => x.name === a.name || x.label === a.name); if (!f) return { error: `No field called “${a.name}”. Use list_form_fields.` }; if (f.readOnly) return { error: 'That field is read-only.' }; let v = a.value; if (f.type === 'checkbox') v = /^(true|yes|on|1|x|checked)$/i.test(String(v)) ? f.on : false; else if (f.type === 'radio' || f.type === 'choice') { const o = f.options.find((x) => x.toLowerCase() === String(v).toLowerCase()); if (!o && f.options.length) return { error: 'Pick one of: ' + f.options.join(', ') }; v = o ?? v; } setField(f.key, v); return { ok: true }; }, { required: ['name', 'value'] }),
    T('rotate_pages', 'Rotate pages', 'Rotate pages like "1-3, 5" by 90, -90 or 180 degrees.', { pages: { type: 'string' }, degrees: { type: 'number' } }, async (a) => { needDoc(); const idx = M.parsePages(String(a.pages || ''), doc.pages.length); if (!idx.length) return { error: 'No such pages.' }; rotatePages(idx, [90, -90, 180, 270].includes(a.degrees) ? a.degrees : 90); return { ok: true, rotated: idx.length }; }, { required: ['pages'] }),
    T('delete_pages', 'Delete pages', 'Delete pages like "2, 4-6".', { pages: { type: 'string' } }, async (a) => { needDoc(); const idx = M.parsePages(String(a.pages || ''), doc.pages.length); if (!idx.length) return { error: 'No such pages.' }; if (idx.length >= doc.pages.length) return { error: 'A PDF needs at least one page.' }; pagesEdit('AI delete pages', () => { const gone = new Set(idx.map((k) => doc.pages[k].id)); doc.pages = doc.pages.filter((p) => !gone.has(p.id)); }); return { ok: true, pages: doc.pages.length }; }, { required: ['pages'] }),
    T('move_page', 'Move a page', 'Move one page so it ends up at a new position (1-based).', { from: { type: 'number' }, to: { type: 'number' } }, async (a) => { needDoc(); const f = pageArg(a.from), t = clamp(Math.round(a.to) - 1, 0, doc.pages.length - 1); movePages([f], t > f ? t + 1 : t); return { ok: true }; }, { required: ['from', 'to'] }),
    T('insert_blank_page', 'Insert a blank page', 'Insert a blank page after a page (0 = at the start).', { after: { type: 'number' } }, async (a) => { needDoc(); insertBlank(clamp(Math.round(a.after ?? doc.pages.length), 0, doc.pages.length)); return { ok: true, pages: doc.pages.length }; }),
    T('add_page_numbers', 'Add page numbers', 'Number the pages. format uses {n} and {total}, e.g. "Page {n} of {total}". position: bottom-center, bottom-right, bottom-left, top-center, top-right, top-left.', { format: { type: 'string' }, position: { type: 'string' }, skipFirst: { type: 'boolean' } }, async (a) => { needDoc(); history.checkpoint('AI page numbers', { merge: false }); doc.numbers = { format: a.format || 'Page {n} of {total}', pos: M.NUMBER_POSITIONS[a.position] ? a.position : 'bottom-center', size: 10, color: '#333333', start: 1, skipFirst: !!a.skipFirst }; touch(); viewer.drawMarks(); return { ok: true }; }),
    T('add_watermark', 'Add a watermark', 'Put a big faint word across every page, like DRAFT or CONFIDENTIAL.', { text: { type: 'string' }, color: { type: 'string' } }, async (a) => { needDoc(); history.checkpoint('AI watermark', { merge: false }); doc.watermark = { text: String(a.text || 'DRAFT').slice(0, 40), color: /^#[0-9a-f]{6}$/i.test(a.color || '') ? a.color : '#d93636', opacity: 0.18, diagonal: true }; touch(); viewer.drawMarks(); return { ok: true }; }, { required: ['text'] }),
    T('mark_for_redaction', 'Mark text for redaction', 'Mark every place a phrase appears for redaction. This only marks it: the user reviews and applies redactions themselves.', { text: { type: 'string' } }, async (a) => { needDoc(); const r = await findText(String(a.text || '')); const list = []; for (const x of r) { const rects = await viewer.textRects(doc.pages[x.k].id, x.start, x.end); if (rects.length) list.push({ type: 'redact', page: doc.pages[x.k].id, rects, color: '#000000', opacity: 1, text: a.text }); } addMarks(list, 'AI redaction marks'); if (list.length) setTool('redact'); return { ok: true, marked: list.length, note: 'Tell the user to review the marks and click Apply redactions.' }; }, { required: ['text'] }),
  ];
  function contextText() {
    if (!doc) return 'Enterprise PDF is open on its start screen (no PDF open yet).';
    const counts = {}; for (const m of doc.marks) counts[M.markName(m)] = (counts[M.markName(m)] || 0) + 1;
    const sel = viewer.selectionInfo(); const k = viewer.current;
    const text = curText.k === k ? curText.text.replace(/\s+/g, ' ').slice(0, 1800) : '';
    return `PDF “${doc.name}”: ${doc.pages.length} pages from ${Object.keys(doc.sources).length || 'no'} file(s); the user is on page ${k + 1}. Markups: ${Object.entries(counts).map(([a, b]) => `${b} ${a}`).join(', ') || 'none'}.${selection.length ? ` Selected markups: ${selection.length}.` : ''}${sel ? ` Selected text: “${sel.text.slice(0, 400)}”.` : ''}${text ? `\nText of page ${k + 1}: ${text}` : `\nPage ${k + 1} has no text layer yet (or is a scan).`}`;
  }
  function aiMenu() {
    return [{ label: 'Summarize this PDF', icon: 'list', disabled: !doc, onClick: () => sidebar.summarize() }, { label: 'Find dates, amounts and contacts', icon: 'calendar', disabled: !doc, onClick: () => sidebar.facts() },
      { label: 'Ask about this PDF…', icon: 'sparkles', disabled: !doc, onClick: () => sidebar.show('ask') }, '-',
      { label: 'Explain the selected text', icon: 'sparkles', disabled: !doc, onClick: () => { const s = viewer.selectionInfo(); if (s) explain('explain', s.text); else toast('Select some text first.'); } },
      { label: 'Check the form for empty fields', icon: 'list-checks', disabled: !doc, onClick: () => sidebar.show('form') }];
  }

  /* ---------------- Boot ---------------- */
  function boot() { st = project.data('pdf', blank); st.sigAssets ||= {}; doc = null; const d = st.docs.find((x) => x.id === st.active); if (d) openDoc(d.id); else showStart(); }
  editor.style.display = 'none'; boot(); updateUndo();

  return {
    el,
    onShow: () => { if (doc) { viewer.refit(); viewer.layout(); } else drawStart(); },
    onProject: () => { opened.clear(); thumbs.clear(); boot(); },
    undo: () => { viewer.finishEdit(); return history.undo(); }, redo: () => history.redo(), invertSelection,
    acceptFiles: async (files, e) => {
      const ok = files.filter((f) => isPdf(f) || f.type?.startsWith('image/')); if (!ok.length) return false;
      if (!doc) { await newDocFromFiles(ok, { organize: ok.length > 1 }); return true; }
      showMenu(e?.clientX ?? innerWidth / 2, e?.clientY ?? innerHeight / 2, [
        { header: ok.length === 1 ? ok[0].name : `${ok.length} files` },
        { label: 'Open as a new PDF', icon: 'file-text', onClick: () => newDocFromFiles(ok, { organize: ok.length > 1 }) },
        { label: 'Add the pages at the end', icon: 'file-plus', onClick: () => insertFiles(ok, doc.pages.length) },
        { label: `Insert after page ${viewer.current + 1}`, icon: 'file-input', onClick: () => insertFiles(ok, viewer.current + 1) },
        ok.length === 1 && ok[0].type.startsWith('image/') ? { label: 'Place the picture on a page', icon: 'image', onClick: () => placeImage(ok[0], ok[0].name) } : null,
      ].filter(Boolean));
      return true;
    },
    receive: async (p) => {
      if (p.kind === 'asset') { const a = project.assets.get(p.assetId); if (a?.type === 'pdf' || /pdf/i.test(a?.mime || '')) await docFromAssets([p.assetId]); else if (a?.type === 'image') { const b = await project.assets.blob(p.assetId); if (doc) placeImage(b, a.name); else newDocFromFiles([new File([b], a.name, { type: b.type })]); } }
      else if (p.kind === 'pdf') await newDocFromFiles([new File([p.blob], /\.pdf$/i.test(p.name || '') ? p.name : (p.name || 'Document') + '.pdf', { type: 'application/pdf' })]);
      else if (p.kind === 'image') { if (doc) placeImage(p.blob, p.name || 'Picture'); else newDocFromFiles([new File([p.blob], (p.name || 'Picture') + '.png', { type: p.blob.type || 'image/png' })]); }
      else if (p.kind === 'new') showStart();
    },
    sendTargets: () => doc ? [
      { app: 'writings', label: 'Send the text to Writings', run: async () => { const t = await allText(); shell.send('writings', { kind: 'markdown', title: doc.name, markdown: `# ${doc.name}\n\n` + t.map((x, k) => `## Page ${k + 1}\n\n${x.replace(/\n{3,}/g, '\n\n')}`).join('\n\n') }); } },
      { app: 'photo', label: 'Edit this page as a picture in Photo', run: async () => shell.send('photo', { kind: 'image', blob: await pagePNG(viewer.current), name: `${doc.name} p${viewer.current + 1}` }) },
      { app: 'design', label: 'Use this page in Design', run: async () => shell.send('design', { kind: 'image', blob: await pagePNG(viewer.current), name: `${doc.name} p${viewer.current + 1}` }) },
      { app: 'presents', label: 'Put this page on a slide', run: async () => shell.send('presents', { kind: 'image', blob: await pagePNG(viewer.current) }) },
      { app: 'learn', label: 'Make practice questions from this PDF', run: async () => { const text = (await allText()).join('\n\n').trim(); if (!text) { toast('This PDF has no text to make questions from. It may be a scanned picture.'); return; } shell.send('learn', { kind: 'text', title: doc.name, text }); } },
      { app: 'floorplan', label: 'Trace this page as a floor plan', run: async () => shell.send('floorplan', { kind: 'image', blob: await pagePNG(viewer.current), name: `${doc.name} p${viewer.current + 1}` }) },
    ] : [],
    menus: () => [
      { label: 'File', items: [
        { label: 'Open a PDF…', icon: 'file-text', onClick: async () => { const f = await pickFiles({ accept: 'application/pdf,.pdf,image/*', multiple: true }); if (f?.length) newDocFromFiles(f, { organize: f.length > 1 }); } },
        { label: 'Combine files…', icon: 'combine', onClick: async () => { const f = await pickFiles({ accept: 'application/pdf,.pdf,image/*', multiple: true }); if (f?.length) newDocFromFiles(f, { name: 'Combined PDF', organize: true }); } },
        { label: 'New blank PDF', icon: 'file-plus', onClick: newBlankDoc }, { label: 'All PDFs', icon: 'layout-grid', onClick: showStart }, '-',
        { label: 'Download…', icon: 'download', disabled: !doc, onClick: () => downloadDialog() }, { label: 'Download as pictures…', icon: 'image', disabled: !doc, onClick: () => downloadDialog({ format: 'png' }) },
        { label: 'Protect with a password…', icon: 'lock', disabled: !doc, onClick: () => downloadDialog() }, { label: 'Print…', icon: 'printer', shortcut: 'Ctrl+P', disabled: !doc, onClick: printDoc }, '-',
        { label: 'About this PDF', icon: 'info', disabled: !doc, onClick: propertiesDialog }, { label: 'Remove this PDF', icon: 'trash', danger: true, disabled: !doc, onClick: () => removeDoc(doc) }] },
      { label: 'Edit', items: [{ label: 'Undo', icon: 'undo-2', shortcut: 'Ctrl+Z', onClick: () => history.undo() }, { label: 'Redo', icon: 'redo-2', shortcut: 'Ctrl+Shift+Z', onClick: () => history.redo() }, '-',
        { label: 'Copy', icon: 'copy', shortcut: 'Ctrl+C', disabled: !selection.length, onClick: copyMarks }, { label: 'Paste', icon: 'clipboard-paste', shortcut: 'Ctrl+V', disabled: !clip?.length, onClick: pasteMarks },
        { label: 'Duplicate', icon: 'copy-plus', shortcut: 'Ctrl+D', disabled: !selection.length, onClick: duplicateMarks }, { label: 'Delete', icon: 'trash', shortcut: 'Del', disabled: !selection.length, onClick: () => deleteMarks(selection) }, '-',
        { label: 'Select all markups on this page', shortcut: 'Ctrl+A', disabled: !doc, onClick: () => { const page = doc.pages[viewer.current]?.id; setTool('select'); select(doc.marks.filter((m) => m.page === page).map((m) => m.id)); } },
        { label: 'Invert selection', icon: 'contrast', shortcut: 'Ctrl+Shift+I', disabled: !doc, onClick: invertSelection }, '-', { label: 'Find…', icon: 'search', shortcut: 'Ctrl+F', disabled: !doc, onClick: () => sidebar.find() },
        { label: 'Your name on comments…', icon: 'user', onClick: async () => { const v = await ask({ title: 'Your name on comments', label: 'Shown on the notes and markups you add, so others know who wrote them.', value: author() }); if (v != null) settings.set('pdf.author', v.trim()); } }] },
      { label: 'View', items: [{ label: 'Fit the width', icon: 'scan', onClick: () => viewer.fit('width') }, { label: 'Fit the whole page', icon: 'maximize', onClick: () => viewer.fit('page') }, { label: 'Actual size', onClick: () => viewer.setZoom(1) }, '-',
        { label: 'Zoom in', icon: 'zoom-in', shortcut: 'Ctrl+=', onClick: () => viewer.setZoom(viewer.zoom * 1.2) }, { label: 'Zoom out', icon: 'zoom-out', shortcut: 'Ctrl+-', onClick: () => viewer.setZoom(viewer.zoom / 1.2) }, '-',
        ...[['pages', 'Pages', 'layout-grid'], ['outline', 'Bookmarks', 'bookmark'], ['comments', 'Comments', 'message-square'], ['form', 'Form', 'list-checks']].map(([id, l, ic]) => ({ label: l, icon: ic, onClick: () => sidebar.show(id) }))] },
      { label: 'Pages', items: [
        { label: 'Organize pages…', icon: 'layout-grid', disabled: !doc, onClick: () => organizer.open() },
        { label: 'Rotate this page left', icon: 'rotate-ccw', disabled: !doc, onClick: () => rotatePages([viewer.current], -90) }, { label: 'Rotate this page right', icon: 'rotate-cw', disabled: !doc, onClick: () => rotatePages([viewer.current], 90) },
        { label: 'Insert a blank page', icon: 'file-plus', disabled: !doc, onClick: () => insertBlank(viewer.current + 1) },
        { label: 'Insert pages from a file…', icon: 'file-input', disabled: !doc, onClick: async () => { const f = await pickFiles({ accept: 'application/pdf,.pdf,image/*', multiple: true }); if (f?.length) insertFiles(f, viewer.current + 1); } },
        { label: 'Extract pages…', icon: 'file-output', disabled: !doc, onClick: () => extractMenu(null, [viewer.current]) }, { label: 'Split into separate PDFs…', icon: 'scissors', disabled: !doc, onClick: splitDialog },
        { label: 'Delete this page', icon: 'trash', danger: true, disabled: !doc, onClick: () => deletePages([viewer.current]) }, '-',
        { label: 'Page numbers…', icon: 'list-ordered', disabled: !doc, onClick: () => decorDialog('numbers') }, { label: 'Header or footer…', icon: 'type', disabled: !doc, onClick: () => decorDialog('header') }, { label: 'Watermark…', icon: 'droplet', disabled: !doc, onClick: () => decorDialog('watermark') }] },
      { label: 'Tools', items: [...['highlight', 'underline', 'strike', 'text', 'note', 'pen', 'rect', 'arrow', 'check'].map((t) => ({ label: TOOLS[t][1], icon: TOOLS[t][0], shortcut: TOOLS[t][2], disabled: !doc, onClick: () => setTool(t) })), '-',
        { label: 'Sign…', icon: 'signature', shortcut: 'S', disabled: !doc, onClick: () => signMenu(signBtn) }, { label: 'Add a picture…', icon: 'image-plus', disabled: !doc, onClick: async () => { const [f] = await pickFiles({ accept: 'image/*' }); if (f) placeImage(f, f.name); } },
        { label: 'Stamp', icon: 'stamp', disabled: !doc, onClick: () => setTool('stamp') }, '-', { label: 'Redact', icon: 'redact', disabled: !doc, onClick: () => setTool('redact') }, { label: 'Apply redactions', icon: 'redact', disabled: !doc?.marks.some((m) => m.type === 'redact'), onClick: applyRedactions }] },
      { label: 'AI', items: aiMenu() },
    ],
    commands: [
      { id: 'pdf.open', title: 'Open a PDF', icon: 'file-text', keywords: ['pdf', 'read pdf', 'view pdf', 'acrobat', 'document'], run: async () => { shell.open?.('pdf'); const f = await pickFiles({ accept: 'application/pdf,.pdf,image/*', multiple: true }); if (f?.length) newDocFromFiles(f, { organize: f.length > 1 }); } },
      { id: 'pdf.combine', title: 'Combine files into one PDF', icon: 'combine', keywords: ['merge pdf', 'join pdf', 'combine pdf'], run: async () => { shell.open?.('pdf'); const f = await pickFiles({ accept: 'application/pdf,.pdf,image/*', multiple: true }); if (f?.length) newDocFromFiles(f, { name: 'Combined PDF', organize: true }); } },
      { id: 'pdf.images', title: 'Make a PDF from pictures', icon: 'image-plus', keywords: ['jpg to pdf', 'png to pdf', 'scan to pdf', 'photos to pdf'], run: async () => { shell.open?.('pdf'); const f = await pickFiles({ accept: 'image/*', multiple: true }); if (f?.length) newDocFromFiles(f, { name: 'Pictures', organize: f.length > 1 }); } },
      { id: 'pdf.sign', title: 'Sign this PDF', icon: 'signature', keywords: ['signature', 'e-sign', 'fill and sign'], run: () => signMenu(signBtn), when: () => !!doc },
      { id: 'pdf.download', title: 'Download this PDF', icon: 'download', keywords: ['save pdf', 'export pdf', 'password protect', 'encrypt'], run: () => downloadDialog(), when: () => !!doc },
      { id: 'pdf.organize', title: 'Organize PDF pages', icon: 'layout-grid', keywords: ['reorder pages', 'rotate pages', 'delete pages', 'split pdf'], run: () => organizer.open(), when: () => !!doc },
      { id: 'pdf.redact', title: 'Redact the PDF', icon: 'redact', keywords: ['black out', 'hide text', 'remove sensitive'], run: () => setTool('redact'), when: () => !!doc },
      { id: 'pdf.summarize', title: 'Summarize this PDF', icon: 'sparkles', keywords: ['summary', 'tl;dr', 'what is this pdf about'], run: () => sidebar.summarize(), when: () => !!doc },
    ],
    aiPlaceholder: 'Ask about this PDF, or ask AI to highlight, fill in or organize it…',
    aiSuggestions: ['Summarize this PDF in five bullet points', 'What are the deadlines and amounts in here?', 'Highlight every mention of the payment terms', 'Fill in this form with my details'],
    aiGuide: 'You help with the open PDF. Read pages with read_pages before answering questions about them, and always say which page a fact comes from, like (p. 3). Page numbers are 1-based. Positions are in points from the top-left of the page (a Letter page is 612 × 792). Never make up content that isn’t in the document. For redaction, only mark text (mark_for_redaction); the user reviews and applies it. Ask before deleting pages.',
    getContext: contextText,
    aiTools,
  };
}

const CSS = `
.pdfapp { height: 100%; min-height: 0; position: relative; display: flex; flex-direction: column; }
.pf-editor { display: flex; flex-direction: column; flex: 1; min-height: 0; container-type: inline-size; }
.pf-bar { flex-wrap: nowrap; min-width: 0; overflow-x: auto; scrollbar-width: none; gap: 6px; }
.pf-bar::-webkit-scrollbar { display: none; }
.pf-title { background: transparent; border: 1px solid transparent; color: var(--text); font-weight: 600; font-size: 13px; padding: 4px 8px; border-radius: 6px; flex: 0 1 190px; width: 190px; min-width: 70px; text-overflow: ellipsis; }
.pf-title:hover { border-color: var(--line-2); } .pf-title:focus { border-color: var(--accent); background: var(--bg-2); outline: none; }
.pf-tools { display: inline-flex; align-items: center; gap: 2px; padding: 2px; background: var(--bg-3); border-radius: 9px; border: 1px solid var(--line); flex: none; }
.pf-tools > button, .pf-gmain { height: 28px; min-width: 32px; border: 0; border-radius: 7px; background: none; color: var(--text-2); display: inline-flex; align-items: center; justify-content: center; gap: 5px; padding: 0 7px; font-size: 12px; }
.pf-tools > button:hover, .pf-gmain:hover { color: var(--text); }
.pf-tools > button.on, .pf-group.on .pf-gmain { background: var(--bg-5, var(--bg-4)); color: var(--text); box-shadow: var(--shadow-sm); }
.pf-tsep { width: 1px; height: 18px; background: var(--line-2); margin: 0 3px; }
.pf-group { display: inline-flex; align-items: center; border-radius: 7px; }
.pf-gcaret { width: 14px; height: 28px; border: 0; background: none; color: var(--text-3); padding: 0; display: inline-flex; align-items: center; justify-content: center; border-radius: 5px; margin-left: -3px; }
.pf-gcaret:hover { color: var(--text); background: var(--bg-4); }
.pf-tb-lbl.on { background: rgba(var(--accent-rgb), .18); color: var(--text); }
.pf-hist { display: inline-flex; gap: 2px; }
@container (max-width: 1240px) { .pf-glbl { display: none; } .pf-gmain { padding: 0 6px; } }
@container (max-width: 1060px) { .pf-tb-lbl > span { display: none; } .pf-tb-lbl { padding-left: 8px; padding-right: 8px; } }
@container (max-width: 900px) { .pf-extra2 { display: none; } .pf-title { flex-basis: 120px; width: 120px; } }
@container (max-width: 800px) { .pf-extra { display: none; } }
@container (max-width: 680px) { .pf-tb-dl > span { display: none; } .pf-hist { display: none; } }
.pf-opts { display: flex; align-items: center; gap: 10px; padding: 0 12px; height: 40px; border-bottom: 1px solid var(--line); background: var(--bg-1); overflow-x: auto; scrollbar-width: none; flex: none; font-size: 12px; white-space: nowrap; }
.pf-opts::-webkit-scrollbar { display: none; }
.pf-oname { display: inline-flex; align-items: center; gap: 6px; font-weight: 600; color: var(--text); }
.pf-ohint { color: var(--text-3); overflow: hidden; text-overflow: ellipsis; min-width: 0; }
.pf-olbl { color: var(--text-3); }
.pf-octl { display: inline-flex; align-items: center; gap: 6px; }
.pf-octl .slider { width: 120px; } .pf-octl .slider-label { display: none; }
.pf-colors { display: inline-flex; align-items: center; gap: 4px; }
.pf-sw { width: 20px; height: 20px; border-radius: 50%; border: 2px solid var(--bg-1); box-shadow: 0 0 0 1px var(--line-2); padding: 0; position: relative; flex: none; cursor: pointer; }
.pf-sw.on { box-shadow: 0 0 0 2px var(--accent); }
.pf-sw.none { background: linear-gradient(135deg, transparent 45%, #e5484d 45% 55%, transparent 55%), var(--bg-2); }
.pf-sw.custom { display: inline-flex; align-items: center; justify-content: center; background: var(--bg-3); color: var(--text-2); overflow: hidden; }
.pf-sw.custom input { position: absolute; inset: 0; opacity: 0; cursor: pointer; }
.pf-obtn { width: 28px; height: 26px; border: 1px solid var(--line-2); border-radius: 6px; background: var(--bg-2); color: var(--text-2); display: inline-flex; align-items: center; justify-content: center; }
.pf-obtn.on { background: rgba(var(--accent-rgb), .2); color: var(--text); border-color: var(--accent); }
.pf-opts .input { height: 28px; width: 170px; }
.pf-body { flex: 1; min-height: 0; position: relative; display: flex; }
.pf-main { flex: 1; display: flex; min-width: 0; min-height: 0; }
.pf-center { flex: 1; position: relative; min-width: 0; min-height: 0; display: flex; }
.pf-pill { position: absolute; left: 50%; bottom: 14px; transform: translateX(-50%); display: flex; align-items: center; gap: 2px; padding: 4px 6px; background: color-mix(in srgb, var(--bg-1) 92%, transparent); border: 1px solid var(--line-2); border-radius: 12px; box-shadow: var(--shadow); backdrop-filter: blur(8px); z-index: 5; font-size: 12px; }
.pf-pill .icon-btn { width: 28px; height: 28px; }
.pf-pagein { width: 38px; height: 26px; text-align: center; border: 1px solid var(--line-2); background: var(--bg-2); color: var(--text); border-radius: 6px; font-size: 12px; }
.pf-total { color: var(--text-3); padding: 0 4px 0 3px; }
.pf-zoom { min-width: 48px; height: 26px; border: 0; background: none; color: var(--text); font-size: 12px; border-radius: 6px; }
.pf-zoom:hover { background: var(--bg-3); }
.pf-psep { width: 1px; height: 18px; background: var(--line-2); margin: 0 4px; }

/* Page view */
.pv { flex: 1; overflow: auto; background: var(--bg); outline: none; position: relative; }
.pv-pages { display: flex; flex-direction: column; align-items: center; gap: 14px; padding: 24px 24px 90px; width: max-content; min-width: 100%; box-sizing: border-box; }
.pv-page { position: relative; background: #fff; box-shadow: 0 1px 3px rgba(0,0,0,.3), 0 6px 18px rgba(0,0,0,.18); flex: none; --scale-round-x: 1px; --scale-round-y: 1px; }
.pv-page:not(.ready)::after { content: ''; position: absolute; inset: 0; background: linear-gradient(100deg, transparent 30%, rgba(0,0,0,.04) 50%, transparent 70%) 0 0 / 200% 100%; animation: pv-shimmer 1.2s linear infinite; pointer-events: none; }
@keyframes pv-shimmer { to { background-position: -200% 0; } }
.pv-canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
.pv-hl-layer, .pv-layer { position: absolute; left: 0; top: 0; transform-origin: 0 0; pointer-events: none; }
.pv-hl-layer { mix-blend-mode: multiply; }
.pv-svg, .pv-svg > svg { position: absolute; left: 0; top: 0; overflow: visible; }
.pv-unit { position: absolute; left: 0; top: 0; transform-origin: 0 0; }
.pv-unit > * { pointer-events: auto; }
.pv-svg .pv-handle { pointer-events: auto; fill: #fff; stroke: var(--accent, #4f8cff); }
.pv-selbox { stroke: var(--accent, #4f8cff); stroke-dasharray: 4 3; }
.pv-find { fill: rgba(255, 200, 0, .35); stroke: rgba(230, 160, 0, .9); stroke-width: .6; }
.pv-find.cur { fill: rgba(255, 120, 0, .45); stroke: #e25c00; stroke-width: 1.2; }
.pv-preview { fill: rgba(79, 140, 255, .15); stroke: #4f8cff; stroke-width: 1; stroke-dasharray: 3 2; }
.pv-pnum { position: absolute; right: -34px; bottom: 2px; font-size: 11px; color: var(--text-3); }
.pv-link { position: absolute; cursor: pointer; border-radius: 2px; }
.pv-link:hover { background: rgba(79, 140, 255, .14); outline: 1px solid rgba(79, 140, 255, .5); }
.pv-field { position: absolute; box-sizing: border-box; border: 1px solid rgba(79, 140, 255, .45); background: rgba(219, 232, 255, .55); color: #111; font-family: Helvetica, Arial, sans-serif; padding: 0 2px; margin: 0; border-radius: 1px; outline: none; resize: none; line-height: 1.15; }
.pv-field:hover { border-color: rgba(79, 140, 255, .9); }
.pv-field:focus { background: rgba(255, 255, 255, .95); border-color: #2f6fdf; box-shadow: 0 0 0 2px rgba(47, 111, 223, .25); }
.pv-field.req { border-color: rgba(229, 72, 77, .55); } .pv-field.req.empty { background: rgba(255, 226, 226, .6); }
.pv-field.flash { animation: pv-flash 1.2s ease; }
@keyframes pv-flash { 0%, 60% { box-shadow: 0 0 0 4px rgba(255, 170, 0, .7); } 100% { box-shadow: none; } }
.pv-field.check, .pv-field.radio { display: flex; align-items: center; justify-content: center; padding: 0; cursor: pointer; line-height: 1; }
.pv-field.radio { border-radius: 50%; }
.pv-field.check.on::after { content: '✓'; font-weight: 700; }
.pv-field.radio.on::after { content: ''; width: 50%; height: 50%; border-radius: 50%; background: #111; }
.pv-field:disabled { background: rgba(230, 230, 230, .4); border-color: transparent; }
textarea.pv-field { padding: 1px 2px; }
select.pv-field { padding: 0; }
.pv-edit { position: absolute; box-sizing: border-box; border: 1.5px solid #2f6fdf; border-radius: 2px; padding: 2px; margin: 0; outline: none; resize: none; overflow: hidden; z-index: 3; white-space: pre-wrap; }
.pv-ghost { position: fixed; pointer-events: none; z-index: 1000; display: none; outline: 1.5px dashed #2f6fdf; outline-offset: 2px; }
.pv-ghost img { display: block; }
.pv[data-tool="hand"] { cursor: grab; } .pv.panning { cursor: grabbing; }
.pv[data-tool="hand"] .textLayer, .pv[data-tool="draw"] .textLayer, .pv[data-tool="click"] .textLayer { pointer-events: none; }
.pv[data-tool="draw"] .pv-page, .pv[data-tool="click"] .pv-page { cursor: crosshair; }
.pv[data-tool="hand"] .pv-page { cursor: grab; }
.pv[data-hover="mark"] .pv-page, .pv[data-hover="mark"] .textLayer span { cursor: move; }
.pv[data-hover="soft"] .pv-page { cursor: pointer; }

/* pdf.js text layer: adapted from pdf.js's viewer stylesheet (Apache-2.0, Mozilla Foundation) */
.textLayer { color-scheme: only light; position: absolute; text-align: initial; inset: 0; overflow: clip; opacity: 1; line-height: 1; letter-spacing: normal; word-spacing: normal; text-size-adjust: none; forced-color-adjust: none; transform-origin: 0 0; caret-color: CanvasText; z-index: 0; --min-font-size: 1; --text-scale-factor: calc(var(--total-scale-factor) * var(--min-font-size)); --min-font-size-inv: calc(1 / var(--min-font-size)); }
.textLayer :is(span, br) { color: transparent; position: absolute; white-space: pre; cursor: text; transform-origin: 0% 0%; user-select: text; }
.textLayer > :not(.markedContent), .textLayer .markedContent span:not(.markedContent) { z-index: 1; --font-height: 0; font-size: calc(var(--text-scale-factor) * var(--font-height)); --scale-x: 1; --rotate: 0deg; transform: rotate(var(--rotate)) scaleX(var(--scale-x)) scale(var(--min-font-size-inv)); }
.textLayer .markedContent { display: contents; }
.textLayer span[role="img"] { user-select: none; cursor: default; }
.textLayer ::selection { background: rgba(0, 90, 255, .28); color: transparent; }
.textLayer br::selection { background: transparent; }
.textLayer .endOfContent { display: block; position: absolute; inset: 100% 0 0; z-index: 0; cursor: default; user-select: none; }
.textLayer.selecting .endOfContent { top: 0; }
.textLayer[data-main-rotation="90"] { transform: rotate(90deg) translateY(-100%); }
.textLayer[data-main-rotation="180"] { transform: rotate(180deg) translate(-100%, -100%); }
.textLayer[data-main-rotation="270"] { transform: rotate(270deg) translateX(-100%); }
.pf-stamp-item { font-weight: 700; letter-spacing: .04em; }

/* Popovers and dialogs */
.pf-pop { padding: 12px; }
.pf-notepop { display: flex; flex-direction: column; gap: 8px; }
.pf-notepop textarea { width: 100%; min-height: 90px; resize: vertical; }
.pf-note-head { display: flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 600; }
.pf-note-head .muted { font-weight: 400; margin-left: auto; font-size: 11px; }
.pf-note-foot { display: flex; align-items: center; gap: 6px; }
.pf-pop-h { font-weight: 600; font-size: 13px; margin-bottom: 8px; }
.pf-pop-note { display: flex; gap: 6px; font-size: 11px; color: var(--text-3); line-height: 1.4; align-items: flex-start; margin-top: 8px; }
.pf-pop-note svg { flex: none; margin-top: 1px; }
.pf-signpop { display: flex; flex-direction: column; }
.pf-sigs { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.pf-sig { position: relative; background: #fff; border: 1px solid var(--line-2); border-radius: 8px; height: 70px; display: flex; align-items: center; justify-content: center; cursor: pointer; padding: 6px; }
.pf-sig:hover { border-color: var(--accent); }
.pf-sig img { max-width: 100%; max-height: 44px; }
.pf-sig-k { position: absolute; left: 6px; bottom: 3px; font-size: 9.5px; color: #8a909a; }
.pf-sig-x { position: absolute; right: 3px; top: 3px; width: 18px; height: 18px; border: 0; border-radius: 50%; background: rgba(0,0,0,.06); color: #555; display: none; align-items: center; justify-content: center; padding: 0; }
.pf-sig:hover .pf-sig-x { display: inline-flex; }
.pf-sign-actions { display: flex; gap: 6px; margin-top: 10px; }
.pf-dlrow { display: grid; grid-template-columns: 96px 1fr; align-items: center; gap: 10px; font-size: 12.5px; }
.pf-dlrow > span:first-child { color: var(--text-2); }
.pf-dlrow .input, .pf-dlrow .select { width: 100%; }
.pf-inline { display: flex; align-items: center; gap: 6px; min-width: 0; }
.pf-inline .input { flex: 1; min-width: 0; }
.pf-pwrow { display: flex; flex-direction: column; gap: 6px; margin-left: 106px; }
.pf-warnbox { display: flex; gap: 8px; align-items: flex-start; font-size: 12px; color: var(--warn); background: rgba(247, 185, 62, .1); border: 1px solid rgba(247, 185, 62, .35); border-radius: 8px; padding: 8px 10px; }
.pf-radio { display: flex; align-items: center; gap: 8px; font-size: 13px; }
.pf-radio .input { width: 120px; }
.pf-prof-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px 12px; margin-top: 10px; }
.pf-prof-grid label { display: flex; flex-direction: column; gap: 3px; font-size: 11.5px; color: var(--text-2); }
.pf-ai-quote { font-size: 12px; color: var(--text-3); border-left: 2px solid var(--line-2); padding-left: 10px; font-style: italic; max-height: 120px; overflow: auto; }
.pf-ai-out { font-size: 13.5px; line-height: 1.55; }
.pf-props { display: flex; flex-direction: column; gap: 4px; }
.pf-file { display: flex; gap: 8px; align-items: flex-start; font-size: 12.5px; }
.pf-file svg { margin-top: 2px; flex: none; }

/* Start screen */
.pf-start { flex: 1; overflow-y: auto; padding: 36px 40px 60px; display: flex; flex-direction: column; gap: 22px; align-items: center; }
.pf-start > * { width: min(980px, 100%); }
.pf-hero-t { display: flex; align-items: center; gap: 10px; font-size: 24px; font-weight: 700; }
.pf-hero-s { color: var(--text-2); margin-top: 6px; font-size: 14px; }
.pf-drop { border: 2px dashed var(--line-2); border-radius: 16px; padding: 30px; display: flex; flex-direction: column; align-items: center; gap: 8px; color: var(--text-2); background: var(--bg-1); transition: border-color .12s, background .12s; }
.pf-drop.over { border-color: var(--accent); background: rgba(var(--accent-rgb), .08); }
.pf-drop-t { font-size: 15px; font-weight: 600; color: var(--text); }
.pf-quick { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 12px; }
.pf-qcard { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; text-align: left; padding: 14px; border-radius: 12px; border: 1px solid var(--line); background: var(--bg-1); color: var(--text); cursor: pointer; }
.pf-qcard:hover { border-color: var(--line-3); background: var(--bg-2); }
.pf-qic { width: 38px; height: 38px; border-radius: 10px; display: inline-flex; align-items: center; justify-content: center; color: #fff; margin-bottom: 4px; }
.pf-qt { font-weight: 600; font-size: 13.5px; }
.pf-qd { font-size: 12px; color: var(--text-3); line-height: 1.4; }
.pf-sec-t { font-size: 12px; font-weight: 600; color: var(--text-3); text-transform: uppercase; letter-spacing: .05em; margin-bottom: 10px; }
.pf-recent { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 16px; }
.pf-rcard { display: flex; flex-direction: column; gap: 6px; cursor: pointer; padding: 8px; border-radius: 10px; }
.pf-rcard:hover { background: var(--bg-2); }
.pf-rprev { height: 170px; display: flex; align-items: center; justify-content: center; background: var(--bg-2); border-radius: 8px; overflow: hidden; }
.pf-rimg, .pf-rpaper { max-width: 86%; max-height: 92%; background: #fff; box-shadow: 0 1px 4px rgba(0,0,0,.3); }
.pf-rpaper { height: 92%; }
.pf-rlock { color: var(--text-3); }
.pf-rname { font-size: 12.5px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.pf-rmeta { font-size: 11px; color: var(--text-3); }
`;
