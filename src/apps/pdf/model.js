// Enterprise PDF document model. A document is a list of pages taken from one or more PDF files (nothing in the
// original files changes until you download), plus markups, form values, page numbers and a watermark.
// Geometry is in PDF points on the unrotated page with the origin at the top-left (u to the right, v down).
import { uid, clamp } from '../../core/dom.js';

export const CSS_PER_PT = 96 / 72; // 100% zoom shows a page at its real size on screen

export function newDoc(name = 'Untitled PDF') {
  return { id: uid('pdf'), name, sources: {}, pages: [], marks: [], fields: {}, numbers: null, watermark: null, header: null, created: Date.now(), updated: Date.now(), view: { page: 0 } };
}
export function addSource(doc, assetId, name, pages) { const id = uid('src'); doc.sources[id] = { assetId, name, pages }; return id; }
export const pagesOf = (srcId, n, from = 0) => Array.from({ length: n - from }, (_, k) => ({ id: uid('pg'), src: srcId, i: from + k, rot: 0 }));
export const blankPage = (w = 612, h = 792) => ({ id: uid('pg'), blank: [w, h], rot: 0 });
export const norm360 = (a) => ((Math.round(a / 90) * 90) % 360 + 360) % 360;

/* ---------------- Page geometry: unrotated page units <-> screen ---------------- */
export const screenSize = (R, w, h, s) => (R % 180 ? [h * s, w * s] : [w * s, h * s]);
export function uvToScreen(R, w, h, s, u, v) {
  switch (R) { case 90: return [(h - v) * s, u * s]; case 180: return [(w - u) * s, (h - v) * s]; case 270: return [v * s, (w - u) * s]; default: return [u * s, v * s]; }
}
export function screenToUV(R, w, h, s, sx, sy) {
  const x = sx / s, y = sy / s;
  switch (R) { case 90: return [y, h - x]; case 180: return [w - x, h - y]; case 270: return [w - y, x]; default: return [x, y]; }
}
/** CSS transform that puts an unrotated layer (w*s by h*s) exactly over a page shown with rotation R. */
export function layerMatrix(R, w, h, s) {
  switch (R) { case 90: return `matrix(0,1,-1,0,${h * s},0)`; case 180: return `matrix(-1,0,0,-1,${w * s},${h * s})`; case 270: return `matrix(0,-1,1,0,0,${w * s})`; default: return 'none'; }
}
/** A screen-space rectangle (relative to the page box) as an unrotated page rectangle. */
export function screenRectToUV(R, w, h, s, r) {
  const a = screenToUV(R, w, h, s, r.left, r.top), b = screenToUV(R, w, h, s, r.left + r.width, r.top + r.height);
  return { x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), w: Math.abs(a[0] - b[0]), h: Math.abs(a[1] - b[1]) };
}

/* ---------------- Markups ---------------- */
export const TEXT_MARKUPS = ['highlight', 'underline', 'strike', 'squiggly'];
export const BOX_MARKS = ['rect', 'ellipse', 'text', 'stamp', 'image', 'check', 'cross', 'dot', 'note', 'redact-area'];
export const MARK_NAMES = { highlight: 'Highlight', underline: 'Underline', strike: 'Strikethrough', squiggly: 'Squiggly underline', ink: 'Drawing', rect: 'Rectangle', ellipse: 'Oval', line: 'Line', arrow: 'Arrow', text: 'Text', note: 'Note', stamp: 'Stamp', image: 'Picture', check: 'Check mark', cross: 'Cross', dot: 'Dot', redact: 'Redaction' };
export const markName = (m) => (m.type === 'image' && m.sig ? (m.sig === 'initials' ? 'Initials' : 'Signature') : MARK_NAMES[m.type] || 'Markup');
export const STAMPS = {
  approved: ['APPROVED', '#1f9d55'], rejected: ['REJECTED', '#d93636'], draft: ['DRAFT', '#2f6fdf'], final: ['FINAL', '#4b5563'],
  confidential: ['CONFIDENTIAL', '#d93636'], reviewed: ['REVIEWED', '#2f6fdf'], received: ['RECEIVED', '#7c4dd8'], paid: ['PAID', '#1f9d55'],
  urgent: ['URGENT', '#d93636'], void: ['VOID', '#d93636'], copy: ['COPY', '#4b5563'], signhere: ['SIGN HERE', '#e0731a'],
};
export const FONTS = { sans: 'Sans (Helvetica)', serif: 'Serif (Times)', mono: 'Monospace (Courier)' };
/** Where a stamp's label and date go in its box. labelW1/subW1: text widths at size 1. Offsets are from the top. */
export const STAMP_LABEL = 0.44, STAMP_SUB = 0.24;
export function stampLayout(w, h, hasSub, labelW1, subW1) {
  const pad = h * 0.18, room = Math.max(1, w - pad * 2);
  const size = Math.max(4, Math.min(h * (hasSub ? STAMP_LABEL : 0.6), room / Math.max(0.01, labelW1)));
  if (!hasSub) return { size, base: h / 2 + size * 0.35, subSize: 0, subBase: 0 };
  return { size, base: h * 0.54, subSize: Math.max(3, Math.min(h * STAMP_SUB, room / Math.max(0.01, subW1))), subBase: h * 0.84 };
}
// Single quotes: this goes inside double-quoted style="" attributes of the markup drawings.
export const fontCSS = (f, bold) => `${bold ? 'bold ' : ''}${f === 'serif' ? "'Times New Roman', Times, 'Liberation Serif', Tinos, serif" : f === 'mono' ? "'Courier New', Courier, 'Liberation Mono', Cousine, monospace" : "'EPDF Sans', Helvetica, Arial, sans-serif"}`;

/** Rectangles covering a mark, for hit tests and selection boxes. */
export function markBox(m) {
  if (m.rects) { const xs = m.rects.flatMap((r) => [r[0], r[0] + r[2]]), ys = m.rects.flatMap((r) => [r[1], r[1] + r[3]]); return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) }; }
  if (m.paths) { const pts = m.paths.flat(); const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]); const pad = (m.width || 2) / 2; return { x: Math.min(...xs) - pad, y: Math.min(...ys) - pad, w: Math.max(...xs) - Math.min(...xs) + pad * 2, h: Math.max(...ys) - Math.min(...ys) + pad * 2 }; }
  if (m.type === 'line' || m.type === 'arrow') { const pad = Math.max(2, (m.width || 2) * 2); return { x: Math.min(m.x1, m.x2) - pad, y: Math.min(m.y1, m.y2) - pad, w: Math.abs(m.x2 - m.x1) + pad * 2, h: Math.abs(m.y2 - m.y1) + pad * 2 }; }
  return { x: m.x, y: m.y, w: m.w, h: m.h };
}
const distSeg = (px, py, ax, ay, bx, by) => { const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy; const t = L ? clamp(((px - ax) * dx + (py - ay) * dy) / L, 0, 1) : 0; return Math.hypot(px - ax - t * dx, py - ay - t * dy); };
/** Is page point (u, v) on this mark? tol is in page units. */
export function hitMark(m, u, v, tol = 3) {
  if (m.rects) return m.rects.some((r) => u >= r[0] - 1 && u <= r[0] + r[2] + 1 && v >= r[1] - 1 && v <= r[1] + r[3] + 1);
  if (m.paths) return m.paths.some((p) => p.some((q, k) => k && distSeg(u, v, p[k - 1][0], p[k - 1][1], q[0], q[1]) <= tol + (m.width || 2) / 2) || (p.length === 1 && Math.hypot(u - p[0][0], v - p[0][1]) <= tol + (m.width || 2)));
  if (m.type === 'line' || m.type === 'arrow') return distSeg(u, v, m.x1, m.y1, m.x2, m.y2) <= tol + (m.width || 2) / 2;
  if (m.type === 'ellipse' && !m.fill) { const cx = m.x + m.w / 2, cy = m.y + m.h / 2, rx = m.w / 2, ry = m.h / 2; const d = Math.hypot((u - cx) / Math.max(rx, 1), (v - cy) / Math.max(ry, 1)); return Math.abs(d - 1) * Math.min(rx, ry) <= tol + (m.width || 2); }
  if (m.type === 'rect' && !m.fill) { const inO = u >= m.x - tol && u <= m.x + m.w + tol && v >= m.y - tol && v <= m.y + m.h + tol; const e = tol + (m.width || 2); const inI = u > m.x + e && u < m.x + m.w - e && v > m.y + e && v < m.y + m.h - e; return inO && !inI; }
  return u >= m.x - tol && u <= m.x + m.w + tol && v >= m.y - tol && v <= m.y + m.h + tol;
}
export function moveMark(m, dx, dy) {
  if (m.rects) m.rects = m.rects.map((r) => [r[0] + dx, r[1] + dy, r[2], r[3]]);
  else if (m.paths) m.paths = m.paths.map((p) => p.map((q) => [q[0] + dx, q[1] + dy]));
  else if (m.x1 != null) { m.x1 += dx; m.y1 += dy; m.x2 += dx; m.y2 += dy; }
  else { m.x += dx; m.y += dy; }
}
/** Fit a mark into a new bounding box (resizing). */
export function fitMark(m, from, to) {
  const sx = from.w ? to.w / from.w : 1, sy = from.h ? to.h / from.h : 1;
  const X = (x) => to.x + (x - from.x) * sx, Y = (y) => to.y + (y - from.y) * sy;
  if (m.paths) m.paths = m.paths.map((p) => p.map((q) => [X(q[0]), Y(q[1])]));
  else if (m.x1 != null) { m.x1 = X(m.x1); m.y1 = Y(m.y1); m.x2 = X(m.x2); m.y2 = Y(m.y2); }
  else if (!m.rects) { m.x = to.x; m.y = to.y; m.w = Math.max(2, to.w); m.h = Math.max(2, to.h); }
}
export const cloneMark = (m, page) => ({ ...JSON.parse(JSON.stringify(m)), id: uid('mk'), page: page || m.page, date: Date.now() });

/** Joins selection rectangles that sit on the same line into one rectangle per line. */
export function mergeLineRects(rects) {
  const rs = rects.filter((r) => r.w > 0.3 && r.h > 0.3).sort((a, b) => a.y - b.y || a.x - b.x); const out = [];
  for (const r of rs) {
    const hit = out.find((o) => { const ov = Math.min(o.y + o.h, r.y + r.h) - Math.max(o.y, r.y); return ov > Math.min(o.h, r.h) * 0.55 && r.x <= o.x + o.w + Math.max(o.h, r.h) * 0.6 && r.x + r.w >= o.x - Math.max(o.h, r.h) * 0.6; });
    if (hit) { const x = Math.min(hit.x, r.x), y = Math.min(hit.y, r.y); hit.w = Math.max(hit.x + hit.w, r.x + r.w) - x; hit.h = Math.max(hit.y + hit.h, r.y + r.h) - y; hit.x = x; hit.y = y; }
    else out.push({ ...r });
  }
  return out.map((r) => [r.x, r.y, r.w, r.h]);
}

/** Simplifies a freehand line (Ramer-Douglas-Peucker) so drawings stay small. */
export function simplify(pts, tol = 0.35) {
  if (pts.length < 3) return pts;
  let max = 0, idx = 0; const a = pts[0], b = pts[pts.length - 1];
  for (let i = 1; i < pts.length - 1; i++) { const d = distSeg(pts[i][0], pts[i][1], a[0], a[1], b[0], b[1]); if (d > max) { max = d; idx = i; } }
  if (max <= tol) return [a, b];
  return [...simplify(pts.slice(0, idx + 1), tol).slice(0, -1), ...simplify(pts.slice(idx), tol)];
}
export const round2 = (pts) => pts.map((p) => [Math.round(p[0] * 100) / 100, Math.round(p[1] * 100) / 100]);

/** Word-wraps text into lines no wider than maxW, using measure(str) for widths. */
export function wrapLines(text, maxW, measure) {
  const out = [];
  for (const para of String(text || '').split('\n')) {
    let line = '';
    for (const tok of para.match(/\S+\s*|\s+/g) || ['']) {
      if (line && measure((line + tok).trimEnd()) > maxW + 0.01) { out.push(line.trimEnd()); line = ''; }
      if (!line && measure(tok.trimEnd()) > maxW + 0.01) { let part = ''; for (const ch of tok) { if (part && measure(part + ch) > maxW) { out.push(part); part = ''; } part += ch; } line = part; }
      else line += tok;
    }
    out.push(line.trimEnd());
  }
  return out;
}

/** "1-3, 5, 9-" style page lists -> 0-based page indexes (sorted, unique, in range). */
export function parsePages(str, total) {
  const out = new Set();
  for (const part of String(str || '').split(/[,;\s]+/).filter(Boolean)) {
    const m = part.match(/^(\d*)\s*[-–]\s*(\d*)$/);
    if (m) { const a = m[1] ? +m[1] : 1, b = m[2] ? +m[2] : total; for (let i = Math.max(1, Math.min(a, b)); i <= Math.min(total, Math.max(a, b)); i++) out.add(i - 1); }
    else if (/^\d+$/.test(part) && +part >= 1 && +part <= total) out.add(+part - 1);
  }
  return [...out].sort((a, b) => a - b);
}
/** Page indexes (0-based) as a short human list: [0,1,2,4] -> "1-3, 5". */
export function pagesLabel(list) {
  const s = [...new Set(list)].sort((a, b) => a - b); const out = [];
  for (let i = 0; i < s.length; i++) { let j = i; while (j + 1 < s.length && s[j + 1] === s[j] + 1) j++; out.push(j > i ? `${s[i] + 1}-${s[j] + 1}` : `${s[i] + 1}`); i = j; }
  return out.join(', ');
}

/** Page number / header text for page i (0-based) of n. */
export function numberText(fmt, i, n) { return String(fmt || 'Page {n} of {total}').replace(/\{n\}/g, i + 1).replace(/\{total\}/g, n); }
export const NUMBER_FORMATS = [['{n}', '1'], ['Page {n}', 'Page 1'], ['Page {n} of {total}', 'Page 1 of 9'], ['{n} / {total}', '1 / 9'], ['- {n} -', '- 1 -']];
export const NUMBER_POSITIONS = { 'bottom-center': 'Bottom center', 'bottom-right': 'Bottom right', 'bottom-left': 'Bottom left', 'top-center': 'Top center', 'top-right': 'Top right', 'top-left': 'Top left' };
/** Where page numbers/headers go, in visual (rotated) page units: returns [x, y, anchor]. */
export function numberSpot(pos, VW, VH, margin = 28) {
  const [vert, horiz] = pos.split('-');
  const x = horiz === 'left' ? margin : horiz === 'right' ? VW - margin : VW / 2, y = vert === 'top' ? margin : VH - margin;
  return [x, y, horiz === 'left' ? 'start' : horiz === 'right' ? 'end' : 'middle'];
}
