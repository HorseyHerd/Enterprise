// Saves an Enterprise PDF document as a real PDF file: pages in your order and rotation, form values, markups
// (as comments other PDF apps can still edit, or drawn into the page), page numbers, header, watermark and an
// optional password. Also: true redaction (the page is re-made as a picture, so the hidden text is really gone).
import * as M from './model.js';
import * as K from './markup.js';
import * as E from './engine.js';
import { project } from '../../core/project.js';

let libP, fkP;
export const lib = () => (libP ||= import('pdf-lib'));
const fontkit = () => (fkP ||= import(new URL('vendor/fontkit.js', document.baseURI).href).then((m) => m.default || m));
const fontBytes = (name) => fetch(new URL('vendor/pdfjs/standard_fonts/' + name, document.baseURI)).then((r) => r.arrayBuffer());

const rgb01 = (c) => { const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(c || '#000000').trim()); let x = m ? m[1] : '000000'; if (x.length === 3) x = x.replace(/./g, (d) => d + d); const n = parseInt(x, 16); return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; };
const WINANSI_EXTRA = new Set([0x20ac, 0x201a, 0x0192, 0x201e, 0x2026, 0x2020, 0x2021, 0x02c6, 0x2030, 0x0160, 0x2039, 0x0152, 0x017d, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014, 0x02dc, 0x2122, 0x0161, 0x203a, 0x0153, 0x017e, 0x0178]);
/** Can the 14 standard PDF fonts show this text? (otherwise a font with more characters is embedded) */
export const winAnsiOK = (s) => { for (const ch of String(s || '')) { const c = ch.codePointAt(0); if (c === 10 || c === 13 || c === 9) continue; if (!((c >= 0x20 && c <= 0x7e) || (c >= 0xa0 && c <= 0xff) || WINANSI_EXTRA.has(c))) return false; } return true; };

/* ---------------- Paths -> PDF operators ---------------- */
function pathOps(L, d, T) {
  const ops = []; const toks = String(d).match(/[MLQCZmlqcz]|-?\d*\.?\d+(?:e-?\d+)?/g) || []; let i = 0, cmd = '', cur = [0, 0], start = [0, 0];
  const num = () => +toks[i++];
  while (i < toks.length) {
    if (/[A-Za-z]/.test(toks[i])) cmd = toks[i++];
    if (cmd === 'M') { cur = [num(), num()]; start = cur; ops.push(L.moveTo(...T(...cur))); cmd = 'L'; }
    else if (cmd === 'L') { cur = [num(), num()]; ops.push(L.lineTo(...T(...cur))); }
    else if (cmd === 'Q') { const q = [num(), num()], p = [num(), num()]; const c1 = [cur[0] + (q[0] - cur[0]) * 2 / 3, cur[1] + (q[1] - cur[1]) * 2 / 3], c2 = [p[0] + (q[0] - p[0]) * 2 / 3, p[1] + (q[1] - p[1]) * 2 / 3]; ops.push(L.appendBezierCurve(...T(...c1), ...T(...c2), ...T(...p))); cur = p; }
    else if (cmd === 'C') { const a = [num(), num()], b = [num(), num()], p = [num(), num()]; ops.push(L.appendBezierCurve(...T(...a), ...T(...b), ...T(...p))); cur = p; }
    else if (cmd === 'Z' || cmd === 'z') { ops.push(L.closePath()); cur = start; }
    else i++;
  }
  return ops;
}
const rectPath = (x, y, w, h) => `M${x} ${y}L${x + w} ${y}L${x + w} ${y + h}L${x} ${y + h}Z`;
const roundRectPath = (x, y, w, h, r) => { r = Math.min(r, w / 2, h / 2); const k = r * 0.5523; return `M${x + r} ${y}L${x + w - r} ${y}C${x + w - r + k} ${y} ${x + w} ${y + r - k} ${x + w} ${y + r}L${x + w} ${y + h - r}C${x + w} ${y + h - r + k} ${x + w - r + k} ${y + h} ${x + w - r} ${y + h}L${x + r} ${y + h}C${x + r - k} ${y + h} ${x} ${y + h - r + k} ${x} ${y + h - r}L${x} ${y + r}C${x} ${y + r - k} ${x + r - k} ${y} ${x + r} ${y}Z`; };
const ellipsePath = (cx, cy, rx, ry) => { const kx = rx * 0.5523, ky = ry * 0.5523; return `M${cx - rx} ${cy}C${cx - rx} ${cy - ky} ${cx - kx} ${cy - ry} ${cx} ${cy - ry}C${cx + kx} ${cy - ry} ${cx + rx} ${cy - ky} ${cx + rx} ${cy}C${cx + rx} ${cy + ky} ${cx + kx} ${cy + ry} ${cx} ${cy + ry}C${cx - kx} ${cy + ry} ${cx - rx} ${cy + ky} ${cx - rx} ${cy}Z`; };

/** Fonts and pictures for one output file, embedded once each. */
function resources(L, out) {
  const fonts = new Map(), imgs = new Map();
  return {
    async font(kind = 'sans', bold = false, text = '') {
      const uni = !winAnsiOK(text); const key = (uni ? 'uni' : kind) + (bold ? 'B' : '');
      if (!fonts.has(key)) fonts.set(key, (async () => {
        if (uni) { out.registerFontkit(await fontkit()); return out.embedFont(await fontBytes(bold ? 'LiberationSans-Bold.ttf' : 'LiberationSans-Regular.ttf'), { subset: true }); }
        const SF = L.StandardFonts; return out.embedFont(kind === 'serif' ? (bold ? SF.TimesRomanBold : SF.TimesRoman) : kind === 'mono' ? (bold ? SF.CourierBold : SF.Courier) : bold ? SF.HelveticaBold : SF.Helvetica);
      })());
      return fonts.get(key);
    },
    async image(assetId) {
      if (!imgs.has(assetId)) imgs.set(assetId, (async () => {
        let blob = await project.assets.blob(assetId); if (!blob) return null;
        if (!/png|jpe?g/i.test(blob.type)) { const bmp = await createImageBitmap(blob); const c = new OffscreenCanvas(bmp.width, bmp.height); c.getContext('2d').drawImage(bmp, 0, 0); blob = await c.convertToBlob({ type: 'image/png' }); }
        const bytes = new Uint8Array(await blob.arrayBuffer()); return /jpe?g/i.test(blob.type) ? out.embedJpg(bytes) : out.embedPng(bytes);
      })());
      return imgs.get(assetId);
    },
  };
}

/**
 * PDF drawing operators for one mark, in page space. T maps page units to PDF user space. N names resources:
 * N.gs({ca, CA, BM}) -> name, N.font(pdfFont) -> name, N.img(pdfImage) -> name.
 */
async function markOps(L, m, T, N, res) {
  const ops = []; const op = m.opacity ?? 1; const [r, g, b] = rgb01(m.color || '#111111'); const w = m.width || 2;
  const P = (d) => pathOps(L, d, T);
  const gs = (o) => { const n = N.gs(o); if (n) ops.push(L.setGraphicsState(n)); };
  ops.push(L.pushGraphicsState());
  const strokeStyle = (lw, cap = 'round') => { ops.push(L.setStrokingRgbColor(r, g, b), L.setLineWidth(lw), L.setLineCap(cap === 'round' ? L.LineCapStyle.Round : L.LineCapStyle.Butt), L.setLineJoin(L.LineJoinStyle.Round)); };
  switch (m.type) {
    case 'highlight': gs({ ca: op, CA: op, BM: 'Multiply' }); ops.push(L.setFillingRgbColor(r, g, b)); for (const q of m.rects) ops.push(...P(rectPath(...q))); ops.push(L.fill()); break;
    case 'underline': case 'strike': { if (op < 1) gs({ CA: op, ca: op }); const lw = Math.max(0.8, (m.rects[0]?.[3] || 10) * (m.type === 'strike' ? 0.08 : 0.07)); strokeStyle(lw, 'butt'); for (const q of m.rects) { const y = q[1] + q[3] * (m.type === 'strike' ? 0.54 : 0.94); ops.push(...P(`M${q[0]} ${y}L${q[0] + q[2]} ${y}`)); } ops.push(L.stroke()); break; }
    case 'squiggly': { if (op < 1) gs({ CA: op, ca: op }); strokeStyle(Math.max(0.6, (m.rects[0]?.[3] || 10) * 0.055), 'butt'); for (const q of m.rects) ops.push(...P(K.squigglePath(q))); ops.push(L.stroke()); break; }
    case 'ink': { if (op < 1 || m.marker) gs({ CA: op, ca: op, BM: m.marker ? 'Multiply' : undefined }); strokeStyle(w); for (const p of m.paths) ops.push(...P(K.inkPathD(p))); ops.push(L.stroke()); break; }
    case 'rect': case 'ellipse': {
      if (op < 1) gs({ CA: op, ca: op }); const d = m.type === 'rect' ? rectPath(m.x, m.y, m.w, m.h) : ellipsePath(m.x + m.w / 2, m.y + m.h / 2, m.w / 2, m.h / 2);
      if (m.fill) { const [fr, fg, fb] = rgb01(m.fill); ops.push(L.setFillingRgbColor(fr, fg, fb)); }
      if (m.color) strokeStyle(w, 'butt'); ops.push(...P(d), m.fill && m.color ? L.fillAndStroke() : m.fill ? L.fill() : L.stroke()); break;
    }
    case 'line': if (op < 1) gs({ CA: op, ca: op }); strokeStyle(w); ops.push(...P(`M${m.x1} ${m.y1}L${m.x2} ${m.y2}`), L.stroke()); break;
    case 'arrow': { if (op < 1) gs({ CA: op, ca: op }); const a = K.arrowHead(m); strokeStyle(w); ops.push(...P(`M${m.x1} ${m.y1}L${a.bx} ${a.by}`), L.stroke(), L.setFillingRgbColor(r, g, b), L.setLineWidth(w * 0.5), ...P(`M${a.pts[0][0]} ${a.pts[0][1]}L${a.pts[1][0]} ${a.pts[1][1]}L${a.pts[2][0]} ${a.pts[2][1]}Z`), L.fillAndStroke()); break; }
    case 'check': case 'cross': if (op < 1) gs({ CA: op, ca: op }); strokeStyle(Math.max(1, m.w * 0.12)); ops.push(...P((m.type === 'check' ? K.CHECK_PATH : K.CROSS_PATH)(m.x, m.y, m.w, m.h)), L.stroke()); break;
    case 'dot': { if (op < 1) gs({ CA: op, ca: op }); const rr = Math.min(m.w, m.h) * 0.32; ops.push(L.setFillingRgbColor(r, g, b), ...P(ellipsePath(m.x + m.w / 2, m.y + m.h / 2, rr, rr)), L.fill()); break; }
    case 'note': { const s = m.w / 20; const tf = (x, y) => T(m.x + x * s, m.y + y * s); const [nr, ng, nb] = rgb01(m.color || '#ffd84d'); ops.push(L.setFillingRgbColor(nr, ng, nb), L.setStrokingRgbColor(0.3, 0.3, 0.3), L.setLineWidth(s), ...pathOps(L, 'M3 3.5L17 3.5L18.5 5L18.5 13L17 14.5L9 14.5L5 18L5 14.5L3 14.5L1.5 13L1.5 5Z', tf), L.fillAndStroke(), L.setLineWidth(1.2 * s), ...pathOps(L, 'M5 7.5L15 7.5M5 10.5L12 10.5', tf), L.stroke()); break; }
    case 'text': {
      if (m.bg) { const [br, bg2, bb] = rgb01(m.bg); ops.push(L.setFillingRgbColor(br, bg2, bb), ...P(rectPath(m.x, m.y, m.w, m.h)), L.fill()); }
      if (op < 1) gs({ CA: op, ca: op });
      const f = await res.font(m.font, m.bold, m.text); const fname = N.font(f); const size = m.size || 12;
      const lines = M.wrapLines(m.text || '', Math.max(4, m.w - 4), (s) => f.widthOfTextAtSize(s, size));
      ops.push(L.beginText(), L.setFontAndSize(fname, size), L.setFillingRgbColor(r, g, b));
      lines.forEach((ln, k) => { if (!ln) return; const tw = f.widthOfTextAtSize(ln, size); const u = m.align === 'center' ? m.x + m.w / 2 - tw / 2 : m.align === 'right' ? m.x + m.w - 2 - tw : m.x + 2; const [x, y] = T(u, m.y + 2 + size * 0.95 + k * size * 1.2); ops.push(L.setTextMatrix(1, 0, 0, 1, x, y), L.showText(f.encodeText(ln))); });
      ops.push(L.endText()); break;
    }
    case 'stamp': {
      const [label, c0] = M.STAMPS[m.kind] || [m.label || 'STAMP', '#d93636']; const [sr, sg, sb] = rgb01(m.color || c0); const sw = Math.max(1, m.h * 0.06);
      const d = roundRectPath(m.x + sw / 2, m.y + sw / 2, m.w - sw, m.h - sw, m.h * 0.14);
      gs({ ca: 0.06 * op, CA: op }); ops.push(L.setFillingRgbColor(sr, sg, sb), ...P(d), L.fill());
      gs({ CA: op, ca: op });
      ops.push(L.setStrokingRgbColor(sr, sg, sb), L.setLineWidth(sw), ...P(d), L.stroke());
      const fb = await res.font('sans', true, label); const fr = m.sub ? await res.font('sans', false, m.sub) : null;
      const S = M.stampLayout(m.w, m.h, !!m.sub, fb.widthOfTextAtSize(label, 1), fr ? fr.widthOfTextAtSize(m.sub, 1) : 0); const size = S.size;
      const tw = fb.widthOfTextAtSize(label, size); const base = m.y + S.base;
      ops.push(L.beginText(), L.setFontAndSize(N.font(fb), size), L.setFillingRgbColor(sr, sg, sb), L.setTextMatrix(1, 0, 0, 1, ...T(m.x + m.w / 2 - tw / 2, base)), L.showText(fb.encodeText(label)), L.endText());
      if (m.sub) { const ss = S.subSize; const sw2 = fr.widthOfTextAtSize(m.sub, ss); ops.push(L.beginText(), L.setFontAndSize(N.font(fr), ss), L.setFillingRgbColor(sr, sg, sb), L.setTextMatrix(1, 0, 0, 1, ...T(m.x + m.w / 2 - sw2 / 2, m.y + S.subBase)), L.showText(fr.encodeText(m.sub)), L.endText()); }
      break;
    }
    case 'image': {
      const img = await res.image(m.asset); if (!img) break; if (op < 1) gs({ CA: op, ca: op });
      const [x1, y1] = T(m.x, m.y + m.h), [x2, y2] = T(m.x + m.w, m.y); // T may rotate nothing (page space); the image fills the box
      ops.push(L.concatTransformationMatrix(x2 - x1, 0, 0, y2 - y1, x1, y1), L.drawObject(N.img(img))); break;
    }
  }
  ops.push(L.popGraphicsState());
  return ops;
}

const ANNOT_TYPES = { highlight: 'Highlight', underline: 'Underline', strike: 'StrikeOut', squiggly: 'Squiggly', ink: 'Ink', rect: 'Square', ellipse: 'Circle', line: 'Line', arrow: 'Line', note: 'Text', text: 'FreeText', stamp: 'Stamp' };
/** Should this mark stay an editable comment in the saved file (when comments are kept)? */
export const isComment = (m) => !m.flat && !!ANNOT_TYPES[m.type];

async function addAnnotation(L, out, page, m, T, res, author) {
  const ctx = out.context; const b = M.markBox(m); const pad = (m.width || 2) + 2;
  const [x1, y1] = T(b.x - pad, b.y + b.h + pad), [x2, y2] = T(b.x + b.w + pad, b.y - pad); const rect = [Math.min(x1, x2), Math.min(y1, y2), Math.max(x1, x2), Math.max(y1, y2)];
  const resDict = { ExtGState: {}, Font: {}, XObject: {} }; let n = 0;
  const N = { gs: (o) => { const k = 'G' + n++; resDict.ExtGState[k] = ctx.obj({ Type: 'ExtGState', ...Object.fromEntries(Object.entries(o).filter(([, v]) => v != null)) }); return k; }, font: (f) => { const k = 'F' + n++; resDict.Font[k] = f.ref; return k; }, img: (im) => { const k = 'I' + n++; resDict.XObject[k] = im.ref; return k; } };
  const ops = await markOps(L, m, T, N, res);
  const ap = ctx.register(ctx.formXObject(ops, { BBox: rect, Resources: ctx.obj(resDict) }));
  const [r, g, b2] = rgb01(m.color || (m.type === 'stamp' ? (M.STAMPS[m.kind] || [])[1] : '#ffd84d'));
  const txt = (s) => L.PDFHexString.fromText(String(s || ''));
  const d = { Type: 'Annot', Subtype: ANNOT_TYPES[m.type], Rect: rect, F: 4, C: [r, g, b2], AP: { N: ap }, P: page.ref, NM: txt(m.id), T: txt(m.author || author || ''), M: L.PDFString.fromDate(new Date(m.date || Date.now())), Contents: txt(m.type === 'text' ? m.text : m.note || '') };
  if (m.opacity != null && m.opacity < 1) d.CA = m.opacity;
  if (m.rects) d.QuadPoints = m.rects.flatMap((q) => { const [ax, ay] = T(q[0], q[1]), [bx, by] = T(q[0] + q[2], q[1]), [cx, cy] = T(q[0], q[1] + q[3]), [dx, dy] = T(q[0] + q[2], q[1] + q[3]); return [ax, ay, bx, by, cx, cy, dx, dy]; });
  if (m.type === 'ink') { d.InkList = m.paths.map((p) => p.flatMap((q) => T(q[0], q[1]))); d.BS = { W: m.width || 2, S: 'S' }; }
  if (m.type === 'rect' || m.type === 'ellipse') { d.BS = { W: m.color ? m.width || 2 : 0, S: 'S' }; if (m.fill) d.IC = rgb01(m.fill); if (!m.color) d.C = []; }
  if (m.type === 'line' || m.type === 'arrow') { d.L = [...T(m.x1, m.y1), ...T(m.x2, m.y2)]; d.BS = { W: m.width || 2, S: 'S' }; if (m.type === 'arrow') { d.LE = ['None', 'ClosedArrow']; d.IC = [r, g, b2]; } }
  if (m.type === 'note') { d.Name = 'Comment'; d.Open = false; }
  if (m.type === 'text') { d.DA = L.PDFString.of(`/Helv ${m.size || 12} Tf ${r.toFixed(3)} ${g.toFixed(3)} ${b2.toFixed(3)} rg`); d.Q = m.align === 'center' ? 1 : m.align === 'right' ? 2 : 0; delete d.C; }
  if (m.type === 'stamp') d.Name = (M.STAMPS[m.kind]?.[0] || 'Draft').replace(/\s+/g, '');
  page.node.addAnnot(ctx.register(ctx.obj(d)));
}

/** Text drawn upright for the reader on a rotated page (page numbers, header, watermark). */
async function visualText(L, page, res, str, { sx, sy, anchor = 'start', size, color = '#333333', opacity = 1, extraDeg = 0, bold = false }, geo) {
  const f = await res.font('sans', bold, str); const tw = f.widthOfTextAtSize(str, size);
  const th = -extraDeg * Math.PI / 180; const dir = [Math.cos(th), Math.sin(th)]; // visual (y-down) direction of the text
  const shift = anchor === 'middle' ? -tw / 2 : anchor === 'end' ? -tw : 0;
  const vx = sx + dir[0] * shift, vy = sy + dir[1] * shift;
  const [u, v] = M.screenToUV(geo.R, geo.w, geo.h, 1, vx, vy), [u2, v2] = M.screenToUV(geo.R, geo.w, geo.h, 1, vx + dir[0], vy + dir[1]);
  const [x, y] = geo.T(u, v), [x2, y2] = geo.T(u2, v2); const ang = Math.atan2(y2 - y, x2 - x), c = Math.cos(ang), s = Math.sin(ang);
  const [r, g, b] = rgb01(color); const name = page.node.newFontDictionary('EPF', f.ref);
  const ops = [L.pushGraphicsState()];
  if (opacity < 1) ops.push(L.setGraphicsState(page.node.newExtGState('EPG', page.doc.context.obj({ Type: 'ExtGState', ca: opacity, CA: opacity }))));
  ops.push(L.beginText(), L.setFontAndSize(name, size), L.setFillingRgbColor(r, g, b), L.setTextMatrix(c, s, -s, c, x, y), L.showText(f.encodeText(str)), L.endText(), L.popGraphicsState());
  page.pushOperators(...ops);
}

/**
 * Removes every object nothing points to any more (old versions, deleted pages, their pictures and fonts), so a
 * deleted or redacted page can't hide inside the saved file.
 */
function pruneUnreachable(L, out) {
  const ctx = out.context; const seen = new Set(); const stack = [];
  const push = (o) => { if (o) stack.push(o); };
  const t = ctx.trailerInfo; push(t.Root); push(t.Info); push(t.Encrypt);
  while (stack.length) {
    const o = stack.pop();
    if (o instanceof L.PDFRef) { const k = o.tag || o.toString(); if (seen.has(k)) continue; seen.add(k); push(ctx.lookup(o)); }
    else if (o instanceof L.PDFDict) { for (const [, v] of o.entries()) push(v); }
    else if (o instanceof L.PDFArray) { for (let i = 0; i < o.size(); i++) push(o.get(i)); }
    else if (o instanceof L.PDFStream) push(o.dict);
  }
  let removed = 0;
  for (const [ref] of ctx.enumerateIndirectObjects()) if (!seen.has(ref.tag || ref.toString())) { ctx.delete(ref); removed++; }
  return removed;
}
/** Points links on these pages that lead to pages not in the file at nothing, so copying a page never drags others along. */
function cutDanglingLinks(L, out) {
  const ctx = out.context; const keep = new Set(out.getPages().map((p) => p.ref.tag || p.ref.toString()));
  const destOK = (d) => { const a = d instanceof L.PDFRef ? ctx.lookup(d) : d; if (!(a instanceof L.PDFArray) || !a.size()) return true; const r = a.get(0); return !(r instanceof L.PDFRef) || keep.has(r.tag || r.toString()); };
  for (const page of out.getPages()) {
    const annots = page.node.Annots(); if (!annots) continue;
    for (let i = annots.size() - 1; i >= 0; i--) {
      const a = annots.lookup(i); if (!(a instanceof L.PDFDict)) continue;
      if (a.get(L.PDFName.of('Subtype'))?.toString() !== '/Link') continue;
      const dest = a.get(L.PDFName.of('Dest')); const act = a.lookup(L.PDFName.of('A'));
      const bad = (dest && !destOK(dest)) || (act instanceof L.PDFDict && act.get(L.PDFName.of('D')) && !destOK(act.get(L.PDFName.of('D'))));
      if (bad) annots.remove(i);
    }
  }
}

/** Loads a source file into pdf-lib (with its password when it has one). */
async function loadSource(L, assetId) {
  const bytes = await E.bytesOf(assetId); const pw = E.passwordFor(assetId);
  try { return await L.PDFDocument.load(bytes, { ...(pw != null ? { password: pw } : {}), updateMetadata: false }); }
  catch (e) {
    if (!/encrypt/i.test(e.message)) throw e;
    // Many PDFs are locked only against changes (no password to open): an empty password unlocks them.
    try { return await L.PDFDocument.load(bytes, { password: pw ?? '', updateMetadata: false }); } catch { throw new Error('This PDF is password-protected. Close it, open it again and enter its password first.'); }
  }
}

/**
 * Builds the output file. opts: {pages: [indexes] | null, comments: 'keep' | 'flatten', lockForms, password, author, title, onProgress}
 */
export async function buildPDF(doc, sources, opts = {}) {
  const L = await lib(); const list = (opts.pages || doc.pages.map((_, k) => k)).map((k) => doc.pages[k]).filter(Boolean);
  if (!list.length) throw new Error('There are no pages to save.');
  if (doc.marks.some((m) => m.type === 'redact' && list.some((p) => p.id === m.page))) throw new Error('Apply or remove the redaction marks before saving.');
  const used = [...new Set(list.filter((p) => !p.blank).map((p) => p.src))];
  const docs = new Map(); for (const id of used) docs.set(id, await loadSource(L, doc.sources[id].assetId));
  // Form values go into each source file first.
  for (const [srcId, sd] of docs) {
    const entries = Object.entries(doc.fields).filter(([k]) => k.startsWith(srcId + '|'));
    let form; try { form = sd.getForm(); } catch { continue; }
    let uni = false;
    for (const [k, v] of entries) {
      const name = k.slice(srcId.length + 1); const f = form.getFieldMaybe(name); if (!f) continue;
      try {
        if (f instanceof L.PDFTextField) { const s = Array.isArray(v) ? v.join(', ') : String(v ?? ''); if (!winAnsiOK(s)) uni = true; f.setText(s); }
        else if (f instanceof L.PDFCheckBox) { if (v && v !== 'Off') f.check(); else f.uncheck(); }
        else if (f instanceof L.PDFRadioGroup) { if (v && v !== 'Off') f.select(String(v)); else f.clear(); }
        else if (f instanceof L.PDFDropdown) { if (v) { if (!f.getOptions().includes(v)) f.enableEditing(); if (!winAnsiOK(v)) uni = true; f.select(String(v)); } else f.clear(); }
        else if (f instanceof L.PDFOptionList) { const arr = (Array.isArray(v) ? v : [v]).filter(Boolean).map(String); if (arr.length) f.select(arr); else f.clear(); }
      } catch (e) { console.warn('Field', name, e); }
    }
    if (uni) { sd.registerFontkit(await fontkit()); form.updateFieldAppearances(await sd.embedFont(await fontBytes('LiberationSans-Regular.ttf'), { subset: true })); }
    const isBase = srcId === (list.find((p) => !p.blank)?.src);
    if (opts.lockForms || !isBase) { try { if (form.getFields().length) form.flatten(); } catch (e) { console.warn('Flatten', e); } }
  }
  // Pages, in order, in one file (the first page's file is the base, so its bookmarks and metadata stay).
  const baseSrc = list.find((p) => !p.blank)?.src; const out = baseSrc ? docs.get(baseSrc) : await L.PDFDocument.create();
  const baseCount = baseSrc ? out.getPageCount() : 0; const basePages = baseSrc ? out.getPages() : [];
  const same = baseSrc && list.length === baseCount && list.every((p, k) => p.src === baseSrc && p.i === k);
  // Pages of the base file that aren't kept (deleted, redacted, or not in the chosen range): their form fields go
  // first (while the pages still exist), and afterwards the pages themselves are emptied so nothing of them stays.
  const usedIdx = new Set(list.filter((p) => p.src === baseSrc).map((p) => p.i));
  const dropped = baseSrc ? basePages.map((_, i) => i).filter((i) => !usedIdx.has(i)) : [];
  if (dropped.length) {
    const gone = new Set(dropped.map((i) => basePages[i].ref.tag));
    try { const form = out.getForm(); for (const f of form.getFields()) { const ws = f.acroField.getWidgets(); if (ws.length && ws.every((w) => { const pr = w.P(); return pr && gone.has(pr.tag); })) form.removeField(f); } } catch (e) { console.warn('Fields on removed pages', e); }
  }
  let pages;
  if (same) pages = basePages;
  else {
    const usedBase = new Set(); const seq = [];
    const foreign = new Map(); // srcId -> [page indexes]
    for (const p of list) if (!p.blank && p.src !== baseSrc) { const a = foreign.get(p.src) || []; a.push(p.i); foreign.set(p.src, a); }
    const copied = new Map(); for (const [srcId, idx] of foreign) { const cps = await out.copyPages(docs.get(srcId), idx); copied.set(srcId, cps); }
    const taken = new Map();
    for (const p of list) {
      if (p.blank) seq.push({ blank: p.blank });
      else if (p.src === baseSrc) { if (!usedBase.has(p.i)) { usedBase.add(p.i); seq.push(basePages[p.i]); } else { const [cp] = await out.copyPages(out, [p.i]); seq.push(cp); } }
      else { const k = taken.get(p.src) || 0; taken.set(p.src, k + 1); seq.push(copied.get(p.src)[k]); }
    }
    // removePage also deletes the page's object, so the pages that are kept are put back right after.
    const keep = basePages.map((p) => [p.ref, p.node]);
    for (let k = out.getPageCount() - 1; k >= 0; k--) out.removePage(k);
    for (const [ref, node] of keep) out.context.assign(ref, node);
    pages = seq.map((x) => (x.blank ? out.addPage(x.blank) : out.addPage(x)));
    for (const i of dropped) out.context.assign(basePages[i].ref, out.context.obj({}));
  }
  // Tagged-PDF structure can quote text from pages that are gone, so it goes when pages were removed or redacted.
  if (dropped.length || list.some((p) => !p.blank && doc.sources[p.src]?.redacted)) { out.catalog.delete(L.PDFName.of('StructTreeRoot')); out.catalog.delete(L.PDFName.of('MarkInfo')); }
  const author = opts.author || '';
  const res = resources(L, out);
  for (let k = 0; k < list.length; k++) {
    opts.onProgress?.(k / list.length);
    const pe = list[k], page = pages[k];
    const inf = pe.blank ? { w: pe.blank[0], h: pe.blank[1], rotate: 0, view: [0, 0, pe.blank[0], pe.blank[1]] } : (sources(pe.src)?.info[pe.i] || null);
    const rot0 = pe.blank ? 0 : (inf?.rotate ?? page.getRotation().angle);
    const R = M.norm360(rot0 + (pe.rot || 0)); page.setRotation(L.degrees(R));
    let view = inf?.view; if (!view) { const cb = page.getCropBox(); view = [cb.x, cb.y, cb.x + cb.width, cb.y + cb.height]; }
    const w = view[2] - view[0], h = view[3] - view[1]; const T = (u, v) => [view[0] + u, view[3] - v];
    const marks = doc.marks.filter((m) => m.page === pe.id && m.type !== 'redact');
    // Marks drawn into the page.
    const flat = marks.filter((m) => opts.comments === 'flatten' || !isComment(m));
    if (flat.length) {
      const N = { gs: (o) => page.node.newExtGState('EPG', out.context.obj({ Type: 'ExtGState', ...Object.fromEntries(Object.entries(o).filter(([, v]) => v != null)) })), font: (f) => page.node.newFontDictionary('EPF', f.ref), img: (im) => page.node.newXObject('EPI', im.ref) };
      const ops = []; for (const m of flat) ops.push(...await markOps(L, m, T, N, res));
      page.pushOperators(...ops);
    }
    if (opts.comments !== 'flatten') for (const m of marks.filter(isComment)) await addAnnotation(L, out, page, m, T, res, author);
    // Page numbers, header and watermark, upright for the reader.
    const geo = { R, w, h, T }; const VW = R % 180 ? h : w, VH = R % 180 ? w : h; const n = list.length;
    if (doc.watermark?.text) { const wm = doc.watermark; const size = wm.size || Math.min(VW, VH) * 0.12; const deg = wm.diagonal === false ? 0 : Math.atan2(VH, VW) * 180 / Math.PI; const th = -deg * Math.PI / 180; await visualText(L, page, res, wm.text, { sx: VW / 2 - Math.sin(th) * size * 0.35, sy: VH / 2 + Math.cos(th) * size * 0.35, anchor: 'middle', size, color: wm.color || '#d93636', opacity: wm.opacity ?? 0.18, extraDeg: deg, bold: true }, geo); }
    for (const key of ['numbers', 'header']) {
      const c = doc[key]; if (!c || (key === 'header' && !c.text)) continue; if (key === 'numbers' && c.skipFirst && k === 0) continue;
      const [x, y, anchor] = M.numberSpot(c.pos || (key === 'header' ? 'top-center' : 'bottom-center'), VW, VH, c.margin || 28); const size = c.size || 10;
      const label = key === 'numbers' ? M.numberText(c.format, k - (c.skipFirst ? 1 : 0) + (c.start ? c.start - 1 : 0), n - (c.skipFirst ? 1 : 0) + (c.start ? c.start - 1 : 0)) : c.text;
      await visualText(L, page, res, label, { sx: x, sy: y + (y < VH / 2 ? size * 0.8 : 0), anchor, size, color: c.color || '#333333' }, geo);
    }
  }
  if (opts.title) out.setTitle(opts.title, { showInWindowTitleBar: false });
  out.setModificationDate(new Date()); out.setProducer('Enterprise PDF');
  cutDanglingLinks(L, out); pruneUnreachable(L, out);
  if (opts.password) out.encrypt({ userPassword: opts.password, ownerPassword: opts.password, permissions: { printing: 'highResolution', modifying: true, copying: true, annotating: true, fillingForms: true, contentAccessibility: true, documentAssembly: true } });
  opts.onProgress?.(1);
  return out.save({ useObjectStreams: true });
}

/** Makes a page into a picture with black boxes over the redacted areas (the text underneath is really removed). */
export async function redactedPage(S, i, rects, dpi = 200) {
  const L = await lib(); const inf = await E.pageInfo(S, i);
  const scale = dpi / 72; const canvas = document.createElement('canvas');
  await E.render(S, i, canvas, { scale, rotation: 0 }).promise;
  const c = canvas.getContext('2d'); c.fillStyle = '#000';
  for (const r of rects) c.fillRect(Math.floor(r[0] * scale) - 1, Math.floor(r[1] * scale) - 1, Math.ceil(r[2] * scale) + 2, Math.ceil(r[3] * scale) + 2);
  const blob = await new Promise((res) => canvas.toBlob(res, 'image/jpeg', 0.9));
  const out = await L.PDFDocument.create(); const img = await out.embedJpg(new Uint8Array(await blob.arrayBuffer()));
  const pg = out.addPage([inf.w, inf.h]); pg.drawImage(img, { x: 0, y: 0, width: inf.w, height: inf.h }); pg.setRotation(L.degrees(inf.rotate || 0));
  out.setProducer('Enterprise PDF'); return new Blob([await out.save()], { type: 'application/pdf' });
}

/** Pictures (PNG or JPG) or a single-page PDF made from a picture file. */
export async function imageToPDF(blob, { maxSide = 0 } = {}) {
  const L = await lib(); const bmp = await createImageBitmap(blob); let W = bmp.width, H = bmp.height;
  if (maxSide && Math.max(W, H) > maxSide) { const k = maxSide / Math.max(W, H); W = Math.round(W * k); H = Math.round(H * k); }
  const c = new OffscreenCanvas(W, H); const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, W, H); x.drawImage(bmp, 0, 0, W, H);
  const jpg = /jpe?g/i.test(blob.type) && W === bmp.width; const bytes = jpg ? new Uint8Array(await blob.arrayBuffer()) : new Uint8Array(await (await c.convertToBlob({ type: 'image/jpeg', quality: 0.92 })).arrayBuffer());
  const out = await L.PDFDocument.create(); const img = await out.embedJpg(bytes);
  // Fit the picture on a Letter/A4-like page at 150 DPI, or keep its own size when it is small.
  const ptW = bmp.width * 72 / 150, ptH = bmp.height * 72 / 150; const k = Math.min(1, 1000 / Math.max(ptW, ptH)); const pw = Math.max(72, ptW * k), ph = Math.max(72, ptH * k);
  const pg = out.addPage([pw, ph]); pg.drawImage(img, { x: 0, y: 0, width: pw, height: ph }); out.setProducer('Enterprise PDF');
  return new Blob([await out.save()], { type: 'application/pdf' });
}

/** A new PDF with blank pages. */
export async function blankPDF(n = 1, w = 612, h = 792) { const L = await lib(); const out = await L.PDFDocument.create(); for (let k = 0; k < n; k++) out.addPage([w, h]); out.setProducer('Enterprise PDF'); return new Blob([await out.save()], { type: 'application/pdf' }); }
