// Reads PDFs with pdf.js (in a worker) and keeps what it learns cached: page sizes, text, form fields, links and
// bookmarks. Scripts inside PDFs are never run.
import { h } from '../../core/dom.js';
import { modal, textInput } from '../../core/ui.js';
import { project } from '../../core/project.js';

let libP;
const base = (p) => new URL(p, document.baseURI).href;
export function pdfjs() {
  return libP ||= import('pdfjs-dist').then((m) => { m.GlobalWorkerOptions.workerSrc = base('vendor/pdfjs/pdf.worker.min.mjs'); return m; });
}
const OPTS = () => ({ cMapUrl: base('vendor/pdfjs/cmaps/'), cMapPacked: true, standardFontDataUrl: base('vendor/pdfjs/standard_fonts/'), wasmUrl: base('vendor/pdfjs/wasm/'), iccUrl: base('vendor/pdfjs/iccs/'), isEvalSupported: false, enableScripting: false, enableXfa: false });

const cache = new Map(); // assetId -> Promise<Source>
const passwords = new Map(); // assetId -> password (this session only; never saved)
export const passwordFor = (assetId) => passwords.get(assetId);

function askPassword(name, wrong) {
  return new Promise((resolve) => {
    let done = false; const inp = textInput({ type: 'password', placeholder: 'Password' });
    modal({
      title: 'This PDF is protected', icon: 'lock', width: 400,
      body: h('div.stack', h('div.muted', (wrong ? 'That password didn’t work. ' : '') + `“${name}” needs a password to open.`), inp),
      actions: [{ label: 'Cancel', onClick: () => { done = true; resolve(null); } }, { label: 'Open', primary: true, onClick: () => { done = true; resolve(inp.value); } }],
      onClose: () => { if (!done) resolve(null); },
    });
    setTimeout(() => inp.focus(), 40);
  });
}

export async function bytesOf(assetId) {
  const b = await project.assets.blob(assetId); if (!b) throw new Error('This PDF’s file is missing from the project.');
  return new Uint8Array(await b.arrayBuffer());
}

/** Opens (or returns the cached) pdf.js document for a project asset. prompt: false fails instead of asking for a password. */
export function open(assetId, name = 'PDF', { prompt = true } = {}) {
  if (cache.has(assetId)) return cache.get(assetId);
  const p = (async () => {
    const lib = await pdfjs(); const data = await bytesOf(assetId);
    const task = lib.getDocument({ data: data.slice(), ...OPTS() });
    task.onPassword = async (update, reason) => {
      const known = passwords.get(assetId);
      if (known != null && reason === 1) { update(known); return; }
      if (!prompt) { task.destroy(); return; }
      const pw = await askPassword(name, reason === 2);
      if (pw == null) { task.destroy(); return; }
      passwords.set(assetId, pw); update(pw);
    };
    let pdf;
    try { pdf = await task.promise; } catch (e) { cache.delete(assetId); if (/password|destroy/i.test(e.name + e.message)) throw new Error('This PDF needs its password to open.'); throw new Error('This file couldn’t be opened as a PDF (' + (e.message || e.name) + ').'); }
    const S = { assetId, pdf, n: pdf.numPages, info: [], text: [], widgets: [], links: [], outline: null, lib, encrypted: passwords.has(assetId) };
    return S;
  })();
  cache.set(assetId, p); p.catch(() => cache.delete(assetId));
  return p;
}
/** Opens PDF bytes that aren't a project file (a freshly saved copy, for printing or pictures). Call close(pdf) when done. */
export async function openBytes(bytes) { const lib = await pdfjs(); return lib.getDocument({ data: bytes.slice ? bytes.slice() : bytes, ...OPTS() }).promise; }
export const close = (pdf) => pdf?.loadingTask?.destroy().catch(() => {});
export function forget(assetId) { const p = cache.get(assetId); cache.delete(assetId); p?.then((S) => close(S.pdf)).catch(() => {}); }
export const isOpen = (assetId) => cache.has(assetId);

export async function page(S, i) { return S.pdf.getPage(i + 1); }
/** Unrotated size, built-in rotation and visible box of page i. */
export async function pageInfo(S, i) {
  if (S.info[i]) return S.info[i];
  const p = await page(S, i); const [x0, y0, x1, y1] = p.view;
  return (S.info[i] = { w: x1 - x0, h: y1 - y0, rotate: p.rotate || 0, view: p.view, userUnit: p.userUnit || 1 });
}
/** Loads every page size (in the background, a few at a time). */
export async function allInfo(S, onEach) {
  for (let i = 0; i < S.n; i += 8) { await Promise.all(Array.from({ length: Math.min(8, S.n - i) }, (_, k) => pageInfo(S, i + k))); onEach?.(i); }
}

/** Renders page i into a canvas at a scale (canvas pixels per point) and total rotation. Returns a cancellable task. */
export function render(S, i, canvas, { scale, rotation = 0, forms = false } = {}) {
  let task = null, cancelled = false;
  const promise = (async () => {
    const p = await page(S, i); if (cancelled) throw Object.assign(new Error('cancelled'), { name: 'RenderingCancelledException' });
    const vp = p.getViewport({ scale, rotation });
    canvas.width = Math.max(1, Math.floor(vp.width)); canvas.height = Math.max(1, Math.floor(vp.height));
    task = p.render({ canvas, canvasContext: canvas.getContext('2d', { alpha: false }), viewport: vp, annotationMode: forms ? S.lib.AnnotationMode.ENABLE_FORMS : S.lib.AnnotationMode.ENABLE, background: '#ffffff' });
    await task.promise; return vp;
  })();
  return { promise, cancel() { cancelled = true; try { task?.cancel(); } catch { } } };
}

/** Text items of page i (cached), and the page's plain text with each item's start offset. */
export async function text(S, i) {
  if (S.text[i]) return S.text[i];
  const p = await page(S, i); const tc = await p.getTextContent({ includeMarkedContent: false });
  let str = ''; const items = [];
  for (const it of tc.items) {
    if (!('str' in it)) continue;
    items.push({ start: str.length, it }); str += it.str;
    if (it.hasEOL) str += '\n'; else if (it.str && !/\s$/.test(it.str)) { /* items that touch need no space */ }
  }
  return (S.text[i] = { items, str, styles: tc.styles, raw: tc });
}

/** Form fields (widget annotations) on page i. */
export async function widgets(S, i) {
  if (S.widgets[i]) return S.widgets[i];
  const p = await page(S, i); const anns = await p.getAnnotations({ intent: 'display' });
  S.links[i] = anns.filter((a) => a.subtype === 'Link' && (a.url || a.dest || a.action)).map((a) => ({ rect: a.rect, url: a.url || a.unsafeUrl || null, dest: a.dest || null }));
  return (S.widgets[i] = anns.filter((a) => a.subtype === 'Widget' && a.fieldName && !a.hidden && !a.pushButton && a.fieldType !== 'Sig'));
}
export async function links(S, i) { if (!S.links[i]) await widgets(S, i); return S.links[i] || []; }

/** Turns a link destination into a page index in this file. */
export async function destPage(S, dest) {
  try {
    const d = typeof dest === 'string' ? await S.pdf.getDestination(dest) : dest; if (!Array.isArray(d)) return null;
    const ref = d[0]; return typeof ref === 'number' ? ref : await S.pdf.getPageIndex(ref);
  } catch { return null; }
}

/** Bookmarks as a tree: [{title, page (0-based or null), items}] */
export async function outline(S) {
  if (S.outline) return S.outline;
  const raw = (await S.pdf.getOutline().catch(() => null)) || [];
  const walk = async (list, depth = 0) => Promise.all(list.slice(0, 400).map(async (o) => ({ title: o.title || 'Untitled', page: o.dest ? await destPage(S, o.dest) : null, url: o.url || null, items: depth < 6 && o.items?.length ? await walk(o.items, depth + 1) : [] })));
  return (S.outline = await walk(raw));
}

/** Document metadata (title, author…) */
export async function meta(S) { try { const m = await S.pdf.getMetadata(); return m.info || {}; } catch { return {}; } }

/** The real font behind a text item (bold/italic/serif), when pdf.js has loaded it. */
export async function fontOf(S, i, fontName) {
  try { const p = await page(S, i); const f = p.commonObjs.has(fontName) ? p.commonObjs.get(fontName) : null; return f ? { name: f.name || '', bold: !!f.bold || /bold|black|heavy/i.test(f.name || ''), italic: !!f.italic || /italic|oblique/i.test(f.name || '') } : null; } catch { return null; }
}
