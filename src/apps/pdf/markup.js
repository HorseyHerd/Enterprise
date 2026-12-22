// Draws markups as SVG, in page units (PDF points, unrotated, top-left origin). The same drawing is used on the
// pages, in thumbnails and (rasterized) wherever a picture of a page is needed.
import { escapeHtml } from '../../core/dom.js';
import * as M from './model.js';

const esc = escapeHtml;
const f = (n) => Math.round(n * 100) / 100;
let mctx;
/** Width of a string in page units at a font size (canvas measurement with the same fonts the page shows). */
export function measure(str, size, font = 'sans', bold = false) {
  mctx ||= document.createElement('canvas').getContext('2d');
  mctx.font = `${bold ? 'bold ' : ''}100px ${M.fontCSS(font).replace(/^bold /, '')}`;
  return mctx.measureText(str).width * size / 100;
}
export const textLines = (m) => M.wrapLines(m.text || '', Math.max(4, m.w - 4), (s) => measure(s, m.size || 12, m.font, m.bold));
export const textHeight = (m) => Math.max(1, textLines(m).length) * (m.size || 12) * 1.2 + 4;
/** Font size that fits a stamp's label in its box. */
export function stampFit(m) {
  const [label] = M.STAMPS[m.kind] || [m.label || 'STAMP']; const sub = m.sub || '';
  const L = M.stampLayout(m.w, m.h, !!sub, measure(label, 1, 'sans', true), sub ? measure(sub, 1) : 0);
  return { label, sub, ...L };
}
export function stampWidth(kind, h, sub) { const [label] = M.STAMPS[kind] || ['STAMP']; return Math.max(measure(label, h * (sub ? M.STAMP_LABEL : 0.6), 'sans', true), sub ? measure(sub, h * M.STAMP_SUB) : 0) + h * 0.5; }

function inkPath(p) {
  if (!p.length) return '';
  if (p.length === 1) return `M${f(p[0][0])} ${f(p[0][1])}l0.01 0`;
  if (p.length === 2) return `M${f(p[0][0])} ${f(p[0][1])}L${f(p[1][0])} ${f(p[1][1])}`;
  let d = `M${f(p[0][0])} ${f(p[0][1])}`;
  for (let i = 1; i < p.length - 1; i++) { const mx = (p[i][0] + p[i + 1][0]) / 2, my = (p[i][1] + p[i + 1][1]) / 2; d += `Q${f(p[i][0])} ${f(p[i][1])} ${f(mx)} ${f(my)}`; }
  const L = p[p.length - 1]; return d + `L${f(L[0])} ${f(L[1])}`;
}
export const inkPathD = inkPath;
/** Arrow head: [shortened line end x, y, triangle points] */
export function arrowHead(m) {
  const w = m.width || 2, L = Math.max(7, w * 4.2), ang = Math.atan2(m.y2 - m.y1, m.x2 - m.x1), spread = 0.46;
  const len = Math.hypot(m.x2 - m.x1, m.y2 - m.y1); const l = Math.min(L, len * 0.6);
  const bx = m.x2 - Math.cos(ang) * l * 0.82, by = m.y2 - Math.sin(ang) * l * 0.82;
  const p1 = [m.x2 - Math.cos(ang - spread) * l, m.y2 - Math.sin(ang - spread) * l], p2 = [m.x2 - Math.cos(ang + spread) * l, m.y2 - Math.sin(ang + spread) * l];
  return { bx, by, pts: [[m.x2, m.y2], p1, p2] };
}
export function squigglePath(r) {
  const [x, y, w, hh] = r; const a = Math.max(0.6, hh * 0.07), per = Math.max(2.4, hh * 0.28), yb = y + hh - a;
  let d = `M${f(x)} ${f(yb)}`; for (let t = 0, k = 0; t < w; t += per / 2, k++) d += `L${f(Math.min(x + w, x + t + per / 2))} ${f(yb + (k % 2 ? -a : a))}`;
  return d;
}
export const NOTE_ICON = 'M3 3.5h14a1.5 1.5 0 0 1 1.5 1.5v8a1.5 1.5 0 0 1-1.5 1.5H9l-4 3.5v-3.5H3A1.5 1.5 0 0 1 1.5 13V5A1.5 1.5 0 0 1 3 3.5z';
const CHECK = (x, y, w, h) => `M${f(x + w * 0.12)} ${f(y + h * 0.55)}L${f(x + w * 0.4)} ${f(y + h * 0.82)}L${f(x + w * 0.9)} ${f(y + h * 0.18)}`;
const CROSS = (x, y, w, h) => `M${f(x + w * 0.15)} ${f(y + h * 0.15)}L${f(x + w * 0.85)} ${f(y + h * 0.85)}M${f(x + w * 0.85)} ${f(y + h * 0.15)}L${f(x + w * 0.15)} ${f(y + h * 0.85)}`;
export const CHECK_PATH = CHECK, CROSS_PATH = CROSS;

/** SVG markup for one mark. url(assetId) gives picture URLs. */
export function markSVG(m, { url = () => '', ui = true } = {}) {
  const id = ` data-id="${m.id}"`, op = m.opacity != null && m.opacity < 1 ? ` opacity="${f(m.opacity)}"` : '';
  switch (m.type) {
    case 'highlight': return `<g${id}${op}>${m.rects.map((r) => `<rect x="${f(r[0])}" y="${f(r[1])}" width="${f(r[2])}" height="${f(r[3])}" fill="${m.color}"/>`).join('')}</g>`;
    case 'underline': return `<g${id}${op} stroke="${m.color}" stroke-width="${f(Math.max(0.8, (m.rects[0]?.[3] || 10) * 0.07))}">${m.rects.map((r) => `<line x1="${f(r[0])}" x2="${f(r[0] + r[2])}" y1="${f(r[1] + r[3] * 0.94)}" y2="${f(r[1] + r[3] * 0.94)}"/>`).join('')}</g>`;
    case 'strike': return `<g${id}${op} stroke="${m.color}" stroke-width="${f(Math.max(0.8, (m.rects[0]?.[3] || 10) * 0.08))}">${m.rects.map((r) => `<line x1="${f(r[0])}" x2="${f(r[0] + r[2])}" y1="${f(r[1] + r[3] * 0.54)}" y2="${f(r[1] + r[3] * 0.54)}"/>`).join('')}</g>`;
    case 'squiggly': return `<g${id}${op} stroke="${m.color}" fill="none" stroke-width="${f(Math.max(0.6, (m.rects[0]?.[3] || 10) * 0.055))}" stroke-linejoin="round">${m.rects.map((r) => `<path d="${squigglePath(r)}"/>`).join('')}</g>`;
    case 'ink': return `<g${id}${op} fill="none" stroke="${m.color}" stroke-width="${f(m.width || 2)}" stroke-linecap="round" stroke-linejoin="round">${m.paths.map((p) => `<path d="${inkPath(p)}"/>`).join('')}</g>`;
    case 'rect': return `<rect${id}${op} x="${f(m.x)}" y="${f(m.y)}" width="${f(m.w)}" height="${f(m.h)}" fill="${m.fill || 'none'}" stroke="${m.color || 'none'}" stroke-width="${f(m.color ? m.width || 2 : 0)}"/>`;
    case 'ellipse': return `<ellipse${id}${op} cx="${f(m.x + m.w / 2)}" cy="${f(m.y + m.h / 2)}" rx="${f(m.w / 2)}" ry="${f(m.h / 2)}" fill="${m.fill || 'none'}" stroke="${m.color || 'none'}" stroke-width="${f(m.color ? m.width || 2 : 0)}"/>`;
    case 'line': return `<line${id}${op} x1="${f(m.x1)}" y1="${f(m.y1)}" x2="${f(m.x2)}" y2="${f(m.y2)}" stroke="${m.color}" stroke-width="${f(m.width || 2)}" stroke-linecap="round"/>`;
    case 'arrow': { const a = arrowHead(m); return `<g${id}${op}><line x1="${f(m.x1)}" y1="${f(m.y1)}" x2="${f(a.bx)}" y2="${f(a.by)}" stroke="${m.color}" stroke-width="${f(m.width || 2)}" stroke-linecap="round"/><polygon points="${a.pts.map((p) => f(p[0]) + ',' + f(p[1])).join(' ')}" fill="${m.color}" stroke="${m.color}" stroke-width="${f((m.width || 2) * 0.5)}" stroke-linejoin="round"/></g>`; }
    case 'text': {
      const size = m.size || 12, lines = textLines(m); const ax = m.align === 'center' ? m.x + m.w / 2 : m.align === 'right' ? m.x + m.w - 2 : m.x + 2; const anchor = m.align === 'center' ? 'middle' : m.align === 'right' ? 'end' : 'start';
      const bg = m.bg ? `<rect x="${f(m.x)}" y="${f(m.y)}" width="${f(m.w)}" height="${f(m.h)}" fill="${m.bg}"/>` : '';
      const ph = !m.text && ui ? `<text x="${f(m.x + 2)}" y="${f(m.y + 2 + size * 0.95)}" font-size="${f(size)}" fill="#9aa0aa" style="font:${f(size)}px ${M.fontCSS(m.font)}">Type here</text>` : '';
      return `<g${id}${op}>${bg}${ph}<text font-size="${f(size)}" fill="${m.color || '#111111'}" text-anchor="${anchor}" style="font:${m.bold ? 'bold ' : ''}${f(size)}px ${M.fontCSS(m.font)};white-space:pre">${lines.map((l, k) => `<tspan x="${f(ax)}" y="${f(m.y + 2 + size * 0.95 + k * size * 1.2)}">${esc(l)}</tspan>`).join('')}</text></g>`;
    }
    case 'note': { const s = m.w / 20; return `<g${id}${op} transform="translate(${f(m.x)} ${f(m.y)}) scale(${f(s)})"><path d="${NOTE_ICON}" fill="${m.color || '#ffd84d'}" stroke="rgba(0,0,0,.55)" stroke-width="1"/><path d="M5 7.5h10M5 10.5h7" stroke="rgba(0,0,0,.55)" stroke-width="1.2" stroke-linecap="round"/></g>`; }
    case 'stamp': {
      const c = m.color || (M.STAMPS[m.kind] || [])[1] || '#d93636'; const fit = stampFit(m); const sw = Math.max(1, m.h * 0.06), rx = m.h * 0.14;
      const cy = m.y + fit.base;
      return `<g${id}${op}><rect x="${f(m.x + sw / 2)}" y="${f(m.y + sw / 2)}" width="${f(m.w - sw)}" height="${f(m.h - sw)}" rx="${f(rx)}" fill="${c}" fill-opacity="0.06" stroke="${c}" stroke-width="${f(sw)}"/><text x="${f(m.x + m.w / 2)}" y="${f(cy)}" text-anchor="middle" fill="${c}" style="font:bold ${f(fit.size)}px ${M.fontCSS('sans')};letter-spacing:.02em">${esc(fit.label)}</text>${fit.sub ? `<text x="${f(m.x + m.w / 2)}" y="${f(m.y + fit.subBase)}" text-anchor="middle" fill="${c}" style="font:${f(fit.subSize)}px ${M.fontCSS('sans')}">${esc(fit.sub)}</text>` : ''}</g>`;
    }
    case 'image': return `<image${id}${op} x="${f(m.x)}" y="${f(m.y)}" width="${f(m.w)}" height="${f(m.h)}" preserveAspectRatio="none" href="${esc(url(m.asset) || '')}"/>`;
    case 'check': return `<path${id}${op} d="${CHECK(m.x, m.y, m.w, m.h)}" fill="none" stroke="${m.color || '#111111'}" stroke-width="${f(Math.max(1, m.w * 0.12))}" stroke-linecap="round" stroke-linejoin="round"/>`;
    case 'cross': return `<path${id}${op} d="${CROSS(m.x, m.y, m.w, m.h)}" fill="none" stroke="${m.color || '#111111'}" stroke-width="${f(Math.max(1, m.w * 0.12))}" stroke-linecap="round"/>`;
    case 'dot': return `<circle${id}${op} cx="${f(m.x + m.w / 2)}" cy="${f(m.y + m.h / 2)}" r="${f(Math.min(m.w, m.h) * 0.32)}" fill="${m.color || '#111111'}"/>`;
    case 'redact': return ui ? `<g${id}>${m.rects.map((r) => `<rect x="${f(r[0])}" y="${f(r[1])}" width="${f(r[2])}" height="${f(r[3])}" fill="url(#pv-hatch)" stroke="#e5484d" stroke-width="1.2"/>`).join('')}</g>` : `<g${id}>${m.rects.map((r) => `<rect x="${f(r[0])}" y="${f(r[1])}" width="${f(r[2])}" height="${f(r[3])}" fill="#000"/>`).join('')}</g>`;
  }
  return '';
}
export const isHighlightLayer = (m) => m.type === 'highlight' || (m.type === 'ink' && m.marker);
const DEFS = '<defs><pattern id="pv-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill="rgba(229,72,77,.14)"/><line x1="0" y1="0" x2="0" y2="6" stroke="rgba(229,72,77,.55)" stroke-width="2"/></pattern></defs>';

/** Two SVG layers for a page: highlights (shown with multiply blending, like a real highlighter) and everything else. */
export function pageSVGs(marks, w, h, s, opts = {}) {
  const hl = [], rest = [];
  for (const m of marks) (isHighlightLayer(m) ? hl : rest).push(markSVG(m, opts));
  const head = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${f(w)} ${f(h)}" width="${f(w * s)}" height="${f(h * s)}"`;
  return { hl: `${head} class="pv-hl">${hl.join('')}</svg>`, marks: `${head} class="pv-marks">${DEFS}${rest.join('')}${opts.extra || ''}</svg>` };
}

/** Selection outline and resize handles for selected marks (handle size is in screen pixels). */
export function selectionSVG(marks, s) {
  const hs = 7 / s, out = [];
  for (const m of marks) {
    const b = M.markBox(m), pad = 2 / s;
    out.push(`<rect class="pv-selbox" x="${f(b.x - pad)}" y="${f(b.y - pad)}" width="${f(b.w + pad * 2)}" height="${f(b.h + pad * 2)}" fill="none" stroke-width="${f(1.25 / s)}"/>`);
    if (marks.length !== 1 || M.TEXT_MARKUPS.includes(m.type) || m.type === 'redact' || m.type === 'note') continue;
    const handle = (x, y, k, cur) => `<rect class="pv-handle" data-handle="${k}" style="cursor:${cur}" x="${f(x - hs / 2)}" y="${f(y - hs / 2)}" width="${f(hs)}" height="${f(hs)}" rx="${f(hs * 0.2)}" stroke-width="${f(1.25 / s)}"/>`;
    if (m.type === 'line' || m.type === 'arrow') { out.push(handle(m.x1, m.y1, 'p1', 'move'), handle(m.x2, m.y2, 'p2', 'move')); continue; }
    const X = [b.x, b.x + b.w / 2, b.x + b.w], Y = [b.y, b.y + b.h / 2, b.y + b.h];
    const keys = [['nw', 0, 0, 'nwse-resize'], ['n', 1, 0, 'ns-resize'], ['ne', 2, 0, 'nesw-resize'], ['e', 2, 1, 'ew-resize'], ['se', 2, 2, 'nwse-resize'], ['s', 1, 2, 'ns-resize'], ['sw', 0, 2, 'nesw-resize'], ['w', 0, 1, 'ew-resize']];
    for (const [k, xi, yi, cur] of keys) { if (m.type === 'text' && k !== 'e' && k !== 'w') continue; out.push(handle(X[xi], Y[yi], k, cur)); }
  }
  return out.join('');
}

/** Page numbers, header and watermark as SVG, drawn upright for the page's rotation. */
export function overlaySVG(doc, idx, total, w, h, R) {
  const out = []; const VW = R % 180 ? h : w, VH = R % 180 ? w : h;
  const place = (vx, vy) => { const [u, v] = M.screenToUV(R, w, h, 1, vx, vy); return [u, v]; };
  const text = (str, vx, vy, anchor, size, color, extra = '') => { const [u, v] = place(vx, vy); return `<text x="${f(u)}" y="${f(v)}" text-anchor="${anchor}" fill="${color}" transform="rotate(${-R} ${f(u)} ${f(v)})" style="font:${f(size)}px ${M.fontCSS('sans')}"${extra}>${esc(str)}</text>`; };
  if (doc.watermark?.text) {
    const wm = doc.watermark; const size = wm.size || Math.min(VW, VH) * 0.12; const [u, v] = place(VW / 2, VH / 2);
    out.push(`<text x="${f(u)}" y="${f(v + size * 0.35)}" text-anchor="middle" fill="${wm.color || '#d93636'}" opacity="${f(wm.opacity ?? 0.18)}" transform="rotate(${-R + (wm.diagonal === false ? 0 : -Math.round(Math.atan2(VH, VW) * 180 / Math.PI))} ${f(u)} ${f(v)})" style="font:bold ${f(size)}px ${M.fontCSS('sans')}">${esc(wm.text)}</text>`);
  }
  for (const key of ['numbers', 'header']) {
    const c = doc[key]; if (!c || (key === 'header' && !c.text)) continue;
    if (key === 'numbers' && c.skipFirst && idx === 0) continue;
    const [x, y, anchor] = M.numberSpot(c.pos || (key === 'header' ? 'top-center' : 'bottom-center'), VW, VH, c.margin || 28);
    const size = c.size || 10; out.push(text(key === 'numbers' ? M.numberText(c.format, idx - (c.skipFirst ? 1 : 0) + (c.start ? c.start - 1 : 0), total - (c.skipFirst ? 1 : 0) + (c.start ? c.start - 1 : 0)) : c.text, x, y + (y < VH / 2 ? size * 0.8 : 0), anchor, size, c.color || '#333333'));
  }
  return out.join('');
}
