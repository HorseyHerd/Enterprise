// Enterprise Diagrams: drawing. Turns a page into SVG markup: the editor shows it, and exports (PNG, SVG, PDF,
// pictures sent to other apps) use the very same markup, so what you see is what you get.
import { Pen, shapeOf, SHAPES } from './shapes.js';
import { styleOf, connStyleOf, DASH, toneColor, BRANCH_TONES, mix } from './themes.js';
import { treeInfo, nodeById, kids, tableParts, TABLE_HEAD, TABLE_ROW, isTree } from './model.js';
import { wrap, fontCSS, LINE, approxMeasure } from './text.js';

const f = (v) => (Number.isFinite(v) ? Math.round(v * 100) / 100 : 0);
export const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const fam = (font) => `${esc(font)}, Inter, 'Segoe UI', system-ui, sans-serif`.replace(/"/g, "'");

/* ---------------- Hand-drawn look ---------------- */
function rng(seed) { let s = 0; for (const ch of String(seed)) s = (s * 31 + ch.charCodeAt(0)) | 0; return () => { s = (s * 1103515245 + 12345) | 0; return ((s >>> 16) & 0x7fff) / 0x7fff; }; }
function roughPath(polys, seed, amp = 1.1) { // wobbly lines through the outline's points
  const R = rng(seed); let d = '';
  for (const { pts, closed } of polys) {
    const P = closed ? [...pts, pts[0]] : pts; const out = [];
    for (let i = 0; i < P.length - 1; i++) {
      const [x0, y0] = P[i], [x1, y1] = P[i + 1]; const len = Math.hypot(x1 - x0, y1 - y0); const n = Math.max(1, Math.round(len / 28));
      const nx = -(y1 - y0) / (len || 1), ny = (x1 - x0) / (len || 1);
      for (let k = 0; k < n; k++) { const t = k / n, j = (R() - 0.5) * 2 * amp; out.push([x0 + (x1 - x0) * t + nx * j, y0 + (y1 - y0) * t + ny * j]); }
    }
    const last = P[P.length - 1]; out.push([last[0] + (R() - 0.5) * amp, last[1] + (R() - 0.5) * amp]);
    if (closed) { const o = 1 + R() * 3; const a = out[0], b = out[1] || a; out.push([a[0] + (b[0] - a[0]) * o / 20, a[1] + (b[1] - a[1]) * o / 20]); }
    d += 'M' + out.map((p) => f(p[0]) + ' ' + f(p[1])).join('L');
  }
  return d;
}

/* ---------------- Text ---------------- */
const WRAP = new Map();
/** Forget wrapped lines (call when fonts finish loading, so text is measured again). */
export function clearTextCache() { WRAP.clear(); }
function lines(text, w, measure, font) {
  const k = text + '\u0001' + Math.round(w) + '\u0001' + font;
  let v = WRAP.get(k); if (v) return v;
  if (WRAP.size > 6000) WRAP.clear();
  v = wrap(text, Math.max(8, w), measure, font); WRAP.set(k, v); return v;
}
/** Text inside a box: { x, y, w, h }. */
function textBlock(text, box, st, measure, { color, anchor, valign, weightFirst } = {}) {
  if (!text) return '';
  const font = fontCSS(st), lh = st.size * LINE; const ls = lines(text, box.w, measure, font);
  const H = ls.length * lh; const va = valign || st.valign;
  const top = va === 'top' ? box.y : va === 'bottom' ? box.y + box.h - H : box.y + (box.h - H) / 2;
  const al = anchor || st.align; const x = al === 'left' ? box.x : al === 'right' ? box.x + box.w : box.x + box.w / 2;
  const ta = al === 'left' ? 'start' : al === 'right' ? 'end' : 'middle';
  const base = (lh - st.size) / 2 + st.size * 0.8;
  let out = `<text x="${f(x)}" y="${f(top + base)}" font-family="${fam(st.font)}" font-size="${f(st.size)}" font-weight="${st.bold ? 700 : 400}"${st.italic ? ' font-style="italic"' : ''} text-anchor="${ta}" fill="${color || st.muted || st.text}">`;
  ls.forEach((l, i) => {
    const w8 = weightFirst && i > 0 ? ' font-weight="400" fill-opacity="0.72"' : '';
    out += `<tspan x="${f(x)}" ${i ? `dy="${f(lh)}"` : 'dy="0"'}${w8}>${esc(l) || ' '}</tspan>`;
  });
  return out + '</text>';
}

/* ---------------- Shapes ---------------- */
function paintPen(p, { fill, stroke, sw, dash, sketch, seed, cls = '' }) {
  if (p.empty) return '';
  const da = dash && DASH[dash] ? ` stroke-dasharray="${DASH[dash](sw)}"` : '';
  if (sketch) {
    const polys = p.flat(); let s = '';
    if (fill && fill !== 'none') s += `<path d="${roughPath(polys, seed + 'f', 0.8)}" fill="${fill}" stroke="none"${cls}/>`;
    if (stroke && stroke !== 'none') s += `<path d="${roughPath(polys, seed + 'a', 1.2)}" fill="none" stroke="${stroke}" stroke-width="${f(sw)}" stroke-linecap="round" stroke-linejoin="round"${da}/><path d="${roughPath(polys, seed + 'b', 1.6)}" fill="none" stroke="${stroke}" stroke-width="${f(sw * 0.6)}" stroke-linecap="round" stroke-linejoin="round" opacity="0.7"${da}/>`;
    return s;
  }
  return `<path d="${p.d()}" fill="${fill || 'none'}" stroke="${stroke || 'none'}"${stroke && stroke !== 'none' ? ` stroke-width="${f(sw)}" stroke-linejoin="round"${da}` : ''}${cls}/>`;
}
const initials = (t) => String(t || '').split('\n')[0].trim().split(/\s+/).slice(0, 2).map((w) => w[0] || '').join('').toUpperCase();

/** One node as SVG (in page coordinates). */
export function nodeSVG(n, T, x = {}, o = {}) {
  const S = shapeOf(n), st = styleOf(n, T, x), w = n.w, h = n.h, measure = o.measure || approxMeasure;
  const sketch = T.sketch, seed = n.id;
  let s = `<g${o.editor ? ` data-id="${esc(n.id)}" class="dn"` : ''} transform="translate(${f(n.x)} ${f(n.y)})"${st.opacity < 1 ? ` opacity="${f(st.opacity)}"` : ''}>`;
  const shadow = st.shadow && !sketch ? ` filter="url(#${o.prefix || ''}ds)"` : '';
  if (o.editor && (st.fill === 'none' || S.role === 'container')) s += `<rect class="hit" width="${f(Math.max(w, 6))}" height="${f(Math.max(h, 6))}" x="${f(Math.min(0, w))}" fill="transparent"/>`;
  if (S.back) for (const p of S.back(w, h, n, x)) s += paintPen(p, { fill: st.fill, stroke: st.stroke, sw: st.sw, dash: st.dash, sketch, seed: seed + 'k' });
  const body = new Pen(); S.body(body, w, h, n, x);
  if (shadow && st.fill !== 'none') s += `<g${shadow}>${paintPen(body, { fill: st.fill, stroke: st.stroke, sw: st.sw, dash: st.dash, sketch, seed })}</g>`;
  else s += paintPen(body, { fill: st.fill, stroke: st.stroke, sw: st.sw, dash: st.dash, sketch, seed });
  // Special looks
  if (S.role === 'table' && !o.hideText?.has(n.id)) s += tableSVG(n, st, T, measure);
  if (S.id === 'frame') { const hb = new Pen().rect(0, 0, w, 36, 0); const head = T.area(st.tone).head; s += `<path d="M${f(Math.min(10, w / 2))} 0H${f(w - Math.min(10, w / 2))}Q${f(w)} 0 ${f(w)} ${f(Math.min(10, w / 2))}V36H0V${f(Math.min(10, w / 2))}Q0 0 ${f(Math.min(10, w / 2))} 0Z" fill="${head}" stroke="none"/><path d="M0 36H${f(w)}" stroke="${st.stroke}" stroke-width="${f(st.sw * 0.8)}"/>`; void hb; }
  if (S.id === 'pool') s += poolSVG(n, st, T, measure);
  if (S.role === 'person') s += personSVG(n, st, T, o);
  if (S.role === 'icon') s += iconSVG(n, st, T, o);
  if (S.role === 'image') s += imageSVG(n, st, T, o);
  if (S.front) for (const p of S.front(w, h, n, x)) s += paintPen(p, { fill: st.fill === 'none' ? T.bg : st.fill, stroke: st.ink, sw: st.sw, sketch, seed: seed + 'r' });
  if (S.deco) { const p = new Pen(); S.deco(p, w, h, n, x); s += paintPen(p, { fill: 'none', stroke: st.ink, sw: S.role === 'mind' ? (x.depth >= 2 ? 2.4 : st.sw) : st.sw, sketch, seed: seed + 'd' }); }
  if (S.dots) { const p = new Pen(); S.dots(p, w, h, n, x); s += paintPen(p, { fill: S.id === 'browser' ? mix(st.ink, T.bg, 0.45) : S.id === 'lines' ? mix(st.ink, T.bg, 0.78) : st.ink, stroke: 'none', sw: 0, sketch: false, seed }); }
  // Text
  if (S.role !== 'table' && S.id !== 'pool' && S.tb && n.text && !o.hideText?.has(n.id)) {
    const tb = S.tb(w, h, n, x);
    if (S.role === 'person') s += textBlock(n.text, tb, { ...st, align: 'left' }, measure, { weightFirst: true });
    else if (S.id === 'frame' || S.id === 'card' || S.id === 'groupbox') s += textBlock(n.text.split('\n')[0], tb, st, measure, { valign: 'middle' });
    else s += textBlock(n.text, tb, st, measure);
  }
  return s + '</g>';
}
function tableSVG(n, st, T, measure) {
  const p = tableParts(n.text), w = n.w; let s = ''; let y = 0;
  const entity = n.shape === 'entity';
  const headH = TABLE_HEAD + (p.stereo ? 14 : 0);
  const headFill = entity ? (st.tone ? T.strong(st.tone).fill : T.strong(T.accent).fill) : (st.tone ? T.tone(st.tone).fill : 'none');
  const headText = entity ? (st.tone ? T.strong(st.tone).text : T.strong(T.accent).text) : st.text;
  const r = Math.min(n.r ?? (entity ? 8 : 4), headH / 2);
  if (headFill !== 'none') s += `<path d="M0 ${f(r)}Q0 0 ${f(r)} 0H${f(w - r)}Q${f(w)} 0 ${f(w)} ${f(r)}V${f(headH)}H0Z" fill="${headFill}"/>`;
  if (p.stereo) s += textBlock(p.stereo, { x: 8, y: 4, w: w - 16, h: 14 }, { ...st, size: Math.max(9, st.size - 3), bold: false, italic: true }, measure, { color: headText, valign: 'middle', anchor: 'center' });
  s += textBlock(p.title, { x: 8, y: p.stereo ? 16 : 0, w: w - 16, h: TABLE_HEAD }, { ...st, bold: true }, measure, { color: headText, valign: 'middle', anchor: 'center' });
  y = headH; const row = { ...st, size: Math.max(10, st.size - 1), bold: false, align: 'left' };
  p.sections.forEach((sec) => {
    s += `<path d="M0 ${f(y)}H${f(w)}" stroke="${st.stroke}" stroke-width="${f(st.sw * 0.7)}"/>`; y += 3;
    for (const l of (sec.length ? sec : [''])) {
      const m = /^(.*?)(?:\s+(PK|FK|UK|PK,\s*FK|NN))?\s*$/i.exec(l); const badge = m?.[2]?.toUpperCase(); let main = (m?.[1] ?? l).trim();
      let type = ''; const tm = entity && /^([^:]+):\s*(.+)$/.exec(main); if (tm) { main = tm[1].trim(); type = tm[2].trim(); }
      const font = fontCSS(row);
      s += textBlock(main, { x: 10, y, w: w - 20, h: TABLE_ROW }, { ...row, bold: badge && /PK/.test(badge) }, measure, { valign: 'middle', anchor: 'left' });
      let right = w - 10;
      if (badge) { const bw = measure(badge, `700 ${row.size - 3}px ${row.font}`) + 8; right -= bw; s += `<rect x="${f(right)}" y="${f(y + 4)}" width="${f(bw)}" height="${f(TABLE_ROW - 8)}" rx="4" fill="${mix(st.stroke, T.bg, 0.8)}"/><text x="${f(right + bw / 2)}" y="${f(y + TABLE_ROW / 2 + (row.size - 3) * 0.36)}" font-family="${fam(row.font)}" font-size="${f(row.size - 3)}" font-weight="700" text-anchor="middle" fill="${st.text}">${esc(badge)}</text>`; right -= 6; }
      if (type) s += `<text x="${f(right)}" y="${f(y + TABLE_ROW / 2 + row.size * 0.36)}" font-family="${fam(row.font)}" font-size="${f(row.size - 1)}" text-anchor="end" fill="${T.muted}">${esc(type)}</text>`;
      void font; y += TABLE_ROW;
    }
    y += 3;
  });
  return s;
}
function poolSVG(n, st, T, measure) {
  const lanes = n.lanes?.length ? n.lanes : [{ name: 'Lane' }]; const w = n.w, h = n.h, vert = n.dir === 'v'; let s = '';
  const titleH = n.text ? 30 : 0, headSize = 32; const head = T.area(st.tone).head;
  if (vert) {
    const top = titleH; const each = w / lanes.length;
    if (titleH) s += textBlock(n.text, { x: 10, y: 2, w: w - 20, h: titleH - 4 }, { ...st, bold: true }, measure, { valign: 'middle' }) + `<path d="M0 ${f(titleH)}H${f(w)}" stroke="${st.stroke}" stroke-width="${f(st.sw * 0.8)}"/>`;
    s += `<rect x="0.5" y="${f(top)}" width="${f(w - 1)}" height="${headSize}" fill="${head}"/><path d="M0 ${f(top + headSize)}H${f(w)}" stroke="${st.stroke}" stroke-width="${f(st.sw * 0.8)}"/>`;
    lanes.forEach((l, i) => { if (i) s += `<path d="M${f(each * i)} ${f(top)}V${f(h)}" stroke="${st.stroke}" stroke-width="${f(st.sw * 0.8)}"/>`; s += textBlock(l.name || '', { x: each * i + 8, y: top, w: each - 16, h: headSize }, { ...st, bold: true }, measure, { valign: 'middle' }); });
  } else {
    const left = titleH; const each = h / lanes.length;
    if (titleH) s += `<g transform="translate(${f(titleH / 2 + 1)} ${f(h / 2)}) rotate(-90)">${textBlock(n.text, { x: -h / 2 + 10, y: -titleH / 2, w: h - 20, h: titleH }, { ...st, bold: true }, measure, { valign: 'middle' })}</g><path d="M${f(titleH)} 0V${f(h)}" stroke="${st.stroke}" stroke-width="${f(st.sw * 0.8)}"/>`;
    s += `<rect x="${f(left + 0.5)}" y="0.5" width="${headSize}" height="${f(h - 1)}" fill="${head}"/><path d="M${f(left + headSize)} 0V${f(h)}" stroke="${st.stroke}" stroke-width="${f(st.sw * 0.8)}"/>`;
    lanes.forEach((l, i) => { if (i) s += `<path d="M${f(left)} ${f(each * i)}H${f(w)}" stroke="${st.stroke}" stroke-width="${f(st.sw * 0.8)}"/>`; s += `<g transform="translate(${f(left + headSize / 2)} ${f(each * i + each / 2)}) rotate(-90)">${textBlock(l.name || '', { x: -each / 2 + 6, y: -headSize / 2, w: each - 12, h: headSize }, { ...st, bold: true }, measure, { valign: 'middle' })}</g>`; });
  }
  return s;
}
function personSVG(n, st, T, o) {
  const d = Math.min(40, n.h - 16), cx = 12 + d / 2, cy = n.h / 2; const tone = st.tone || T.accent;
  const c = T.strong(tone);
  const url = n.img && o.imageUrl?.(n.img);
  if (url) return `<clipPath id="${o.prefix || ''}av${esc(n.id)}"><circle cx="${f(cx)}" cy="${f(cy)}" r="${f(d / 2)}"/></clipPath><image href="${esc(url)}" x="${f(cx - d / 2)}" y="${f(cy - d / 2)}" width="${f(d)}" height="${f(d)}" preserveAspectRatio="xMidYMid slice" clip-path="url(#${o.prefix || ''}av${esc(n.id)})"/>`;
  return `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(d / 2)}" fill="${c.fill}"/><text x="${f(cx)}" y="${f(cy + d * 0.15)}" font-family="${fam(st.font)}" font-size="${f(d * 0.38)}" font-weight="700" text-anchor="middle" fill="${c.text}">${esc(initials(n.text))}</text>`;
}
function iconSVG(n, st, T, o) {
  const inner = o.icons?.[n.icon || 'box']; const w = n.w, h = n.h, sz = Math.min(w, h) * 0.56;
  const color = st.tone ? (T.strong(st.tone).fill === st.fill ? st.text : toneColor(st.tone)) : st.ink;
  if (!inner) return `<rect x="${f(w / 2 - sz / 4)}" y="${f(h / 2 - sz / 4)}" width="${f(sz / 2)}" height="${f(sz / 2)}" rx="3" fill="none" stroke="${color}" stroke-width="2"/>`;
  return `<g transform="translate(${f(w / 2 - sz / 2)} ${f(h / 2 - sz / 2)}) scale(${f(sz / 24)})" fill="none" stroke="${T.id === 'mono' ? st.ink : color}" stroke-width="${f(Math.max(1.5, 2 * 24 / sz * 0.9))}" stroke-linecap="round" stroke-linejoin="round">${inner}</g>`;
}
function imageSVG(n, st, T, o) {
  const url = (n.img && o.imageUrl?.(n.img)) || n.src;
  if (!url) return `<path d="M0 0L${f(n.w)} ${f(n.h)}M${f(n.w)} 0L0 ${f(n.h)}" stroke="${mix(st.stroke, T.bg, 0.6)}" stroke-width="1"/>`;
  const r = n.r ?? 0; const id = `${o.prefix || ''}im${n.id}`;
  return `<clipPath id="${esc(id)}"><rect width="${f(n.w)}" height="${f(n.h)}" rx="${f(r)}"/></clipPath><image href="${esc(url)}" width="${f(n.w)}" height="${f(n.h)}" preserveAspectRatio="${n.fit === 'contain' ? 'xMidYMid meet' : 'xMidYMid slice'}" clip-path="url(#${esc(id)})"/>`;
}

/* ---------------- Connectors ---------------- */
function roundedPath(pts, r) {
  if (pts.length < 2) return '';
  let d = `M${f(pts[0][0])} ${f(pts[0][1])}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i - 1], c = pts[i], q = pts[i + 1];
    const d1 = Math.hypot(c[0] - p[0], c[1] - p[1]) || 1, d2 = Math.hypot(q[0] - c[0], q[1] - c[1]) || 1; const rr = Math.min(r, d1 / 2, d2 / 2);
    d += `L${f(c[0] + (p[0] - c[0]) / d1 * rr)} ${f(c[1] + (p[1] - c[1]) / d1 * rr)}Q${f(c[0])} ${f(c[1])} ${f(c[0] + (q[0] - c[0]) / d2 * rr)} ${f(c[1] + (q[1] - c[1]) / d2 * rr)}`;
  }
  const l = pts[pts.length - 1]; return d + `L${f(l[0])} ${f(l[1])}`;
}
const SHORTEN = { arrow: 0.75, triangle: 1, diamond: 1.2, 'diamond-o': 1.2, circle: 0.84, 'circle-o': 0.84 };
/** An arrowhead at point p, pointing along unit vector d. */
export function headSVG(kind, p, d, sw, color, bg) {
  if (!kind || kind === 'none') return '';
  const L = 6.5 + sw * 2.4, W = L * 0.78, nx = -d[1], ny = d[0];
  const P = (along, side) => [p[0] - d[0] * along + nx * side, p[1] - d[1] * along + ny * side];
  const poly = (pts, fill) => `<path d="M${pts.map((q) => f(q[0]) + ' ' + f(q[1])).join('L')}Z" fill="${fill}" stroke="${color}" stroke-width="${f(Math.max(1, sw * 0.8))}" stroke-linejoin="round"/>`;
  const line = (pts) => `<path d="M${pts.map((q) => f(q[0]) + ' ' + f(q[1])).join('L')}" fill="none" stroke="${color}" stroke-width="${f(sw)}" stroke-linecap="round" stroke-linejoin="round"/>`;
  const circ = (along, r, fill) => { const c = P(along, 0); return `<circle cx="${f(c[0])}" cy="${f(c[1])}" r="${f(r)}" fill="${fill}" stroke="${color}" stroke-width="${f(Math.max(1, sw * 0.8))}"/>`; };
  const crow = (at) => line([P(at, 0), P(0, W * 0.62)]) + line([P(at, 0), P(0, -W * 0.62)]) + line([P(at, 0), P(0, 0)]);
  switch (kind) {
    case 'arrow': return poly([P(0, 0), P(L, W / 2), P(L * 0.78, 0), P(L, -W / 2)], color);
    case 'open': return line([P(L, W / 2), P(0, 0), P(L, -W / 2)]);
    case 'triangle': return poly([P(0, 0), P(L * 1.1, W * 0.62), P(L * 1.1, -W * 0.62)], bg);
    case 'diamond': return poly([P(0, 0), P(L * 0.65, W * 0.48), P(L * 1.3, 0), P(L * 0.65, -W * 0.48)], color);
    case 'diamond-o': return poly([P(0, 0), P(L * 0.65, W * 0.48), P(L * 1.3, 0), P(L * 0.65, -W * 0.48)], bg);
    case 'circle': return circ(W * 0.45, W * 0.42, color);
    case 'circle-o': return circ(W * 0.45, W * 0.42, bg);
    case 'bar': return line([P(1.5, W * 0.6), P(1.5, -W * 0.6)]);
    case 'cross': return line([P(L * 0.25, W * 0.45), P(L * 1.05, -W * 0.45)]) + line([P(L * 0.25, -W * 0.45), P(L * 1.05, W * 0.45)]);
    case 'one': return line([P(L * 0.9, W * 0.6), P(L * 0.9, -W * 0.6)]);
    case 'only-one': return line([P(L * 0.7, W * 0.6), P(L * 0.7, -W * 0.6)]) + line([P(L * 1.2, W * 0.6), P(L * 1.2, -W * 0.6)]);
    case 'many': return crow(L * 1.1);
    case 'one-many': return crow(L * 1.1) + line([P(L * 1.45, W * 0.6), P(L * 1.45, -W * 0.6)]);
    case 'zero-many': return crow(L * 1.1) + circ(L * 1.1 + W * 0.42 + 2, W * 0.36, bg);
    case 'zero-one': return line([P(L * 0.7, W * 0.6), P(L * 0.7, -W * 0.6)]) + circ(L * 0.7 + W * 0.42 + 3, W * 0.36, bg);
    default: return '';
  }
}
/** One connector as SVG, from its route. */
export function connSVG(c, r, T, o = {}) {
  if (!r) return '';
  const st = connStyleOf(c, T), measure = o.measure || approxMeasure; const da = st.dash && DASH[st.dash] ? ` stroke-dasharray="${DASH[st.dash](st.sw)}"` : '';
  const L = 6.5 + st.sw * 2.4;
  let d, labelAt = r.mid;
  if (r.kind === 'curve') {
    const P = r.pts.map((p) => p.slice());
    const sa = (SHORTEN[c.start] || 0) * L, sb = (SHORTEN[c.end] || 0) * L;
    if (sb) { P[3] = [P[3][0] - r.endDir[0] * sb, P[3][1] - r.endDir[1] * sb]; }
    if (sa) { P[0] = [P[0][0] - r.startDir[0] * sa, P[0][1] - r.startDir[1] * sa]; }
    d = T.sketch ? roughPath(new Pen().M(P[0][0], P[0][1]).C(P[1][0], P[1][1], P[2][0], P[2][1], P[3][0], P[3][1]).flat(), c.id, 1) : `M${f(P[0][0])} ${f(P[0][1])}C${f(P[1][0])} ${f(P[1][1])} ${f(P[2][0])} ${f(P[2][1])} ${f(P[3][0])} ${f(P[3][1])}`;
  } else {
    const P = r.pts.map((p) => p.slice()); const n = P.length;
    const cut = (i, j, amt) => { const seg = Math.hypot(P[j][0] - P[i][0], P[j][1] - P[i][1]); if (seg < 1) return; const k = Math.min(amt, seg - 0.5) / seg; P[i] = [P[i][0] + (P[j][0] - P[i][0]) * k, P[i][1] + (P[j][1] - P[i][1]) * k]; };
    if (SHORTEN[c.end]) cut(n - 1, n - 2, SHORTEN[c.end] * L);
    if (SHORTEN[c.start]) cut(0, 1, SHORTEN[c.start] * L);
    d = T.sketch ? roughPath([{ pts: P, closed: false }], c.id, 0.9) : roundedPath(P, c.route === 'ortho' ? 9 : 0);
  }
  let s = `<g${o.editor ? ` data-id="${esc(c.id)}" class="dc"` : ''}>`;
  if (o.editor) s += `<path class="chit" d="${r.kind === 'curve' ? `M${r.pts[0].map(f).join(' ')}C${r.pts.slice(1).map((p) => p.map(f).join(' ')).join(' ')}` : roundedPath(r.pts, 0)}" fill="none" stroke="transparent" stroke-width="14" stroke-linecap="round"/>`;
  s += `<path d="${d}" fill="none" stroke="${st.stroke}" stroke-width="${f(st.sw)}" stroke-linecap="round" stroke-linejoin="round"${da}/>`;
  s += headSVG(c.end, r.b, r.endDir, st.sw, st.stroke, T.bg);
  s += headSVG(c.start, r.a, r.startDir, st.sw, st.stroke, T.bg);
  if (c.text && !o.hideText?.has(c.id)) {
    const font = `400 ${st.size}px ${st.font}`, lh = st.size * LINE; const ls = lines(c.text, 180, measure, font);
    const w = Math.max(...ls.map((l) => measure(l, font))) + 10, h = ls.length * lh + 4;
    const [x, y] = labelAt;
    s += `<g${o.editor ? ` data-label="${esc(c.id)}"` : ''}><rect x="${f(x - w / 2)}" y="${f(y - h / 2)}" width="${f(w)}" height="${f(h)}" rx="4" fill="${T.labelBg}" fill-opacity="0.94"/>`;
    s += textBlock(c.text, { x: x - w / 2 + 5, y: y - h / 2 + 2, w: w - 10, h: h - 4 }, { font: st.font, size: st.size, bold: false, italic: false, align: 'center', valign: 'middle', text: st.text }, measure, { color: st.text }) + '</g>';
  }
  return s + '</g>';
}

/* ---------------- Mind map and org chart branches ---------------- */
export function branchSVG(pg, n, T, info) {
  const p = nodeById(pg, n.parent); if (!p) return '';
  const xi = info.get(n.id) || { depth: 1 }, pi = info.get(p.id) || { depth: 0 };
  if (n.tree === 'mind') {
    const right = n.side ? n.side !== 'l' : (n.x + n.w / 2 >= p.x + p.w / 2);
    const tone = xi.branch || T.accent; const color = T.id === 'mono' ? T.line : (toneColor(tone) || T.line);
    const px = pi.depth >= 2 ? (right ? p.x + p.w : p.x) : (right ? p.x + p.w : p.x), py = pi.depth >= 2 ? p.y + p.h : p.y + p.h / 2;
    const cx = right ? n.x : n.x + n.w, cy = xi.depth >= 2 ? n.y + n.h : n.y + n.h / 2;
    const dx = cx - px; const sw = xi.depth <= 1 ? 3.4 : xi.depth === 2 ? 2.4 : 1.8;
    const d = `M${f(px)} ${f(py)}C${f(px + dx * 0.55)} ${f(py)} ${f(cx - dx * 0.45)} ${f(cy)} ${f(cx)} ${f(cy)}`;
    return `<path d="${T.sketch ? roughPath(new Pen().M(px, py).C(px + dx * 0.55, py, cx - dx * 0.45, cy, cx, cy).flat(), n.id, 0.8) : d}" fill="none" stroke="${color}" stroke-width="${sw}" stroke-linecap="round"/>`;
  }
  // org chart: tidy elbow lines
  const color = T.line, sw = Math.max(1.2, T.lineW * 0.9);
  const root = (() => { let r = p, g = 0; while (r.parent && g++ < 400) { const q = nodeById(pg, r.parent); if (!q) break; r = q; } return r; })();
  let d;
  if (p.stack) { const lx = p.x + 13; d = `M${f(lx)} ${f(p.y + p.h)}V${f(n.y + n.h / 2)}H${f(n.x)}`; }
  else if (root.dir === 'LR') { const mx = (p.x + p.w + n.x) / 2; d = `M${f(p.x + p.w)} ${f(p.y + p.h / 2)}H${f(mx)}V${f(n.y + n.h / 2)}H${f(n.x)}`; }
  else { const sib = kids(pg, p.id); const top = Math.min(...sib.map((k) => k.y)); const my = (p.y + p.h + top) / 2; d = `M${f(p.x + p.w / 2)} ${f(p.y + p.h)}V${f(my)}H${f(n.x + n.w / 2)}V${f(n.y)}`; }
  return `<path d="${d}" fill="none" stroke="${color}" stroke-width="${f(sw)}" stroke-linejoin="round"/>`;
}

/* ---------------- Whole pages ---------------- */
export function defsSVG(T, prefix = '') {
  return `<defs><filter id="${prefix}ds" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="${T.dark ? 2 : 2}" stdDeviation="${T.dark ? 3 : 3.2}" flood-color="#000" flood-opacity="${T.dark ? 0.45 : 0.14}"/></filter></defs>`;
}
/** The page's shapes, branches and lines as SVG markup (no outer <svg>). */
export function pageSVG(pg, T, o = {}) {
  const info = treeInfo(pg, BRANCH_TONES); const only = o.only || null;
  const routes = o.routes || new Map();
  let back = '', mid = '', front = '';
  // Containers sit behind everything, the biggest at the back (so a frame inside a frame stays visible).
  const conts = pg.items.filter((n) => shapeOf(n).role === 'container' && (!only || only.has(n.id))).sort((a, b) => b.w * b.h - a.w * a.h);
  for (const n of conts) back += nodeSVG(n, T, info.get(n.id) || {}, o);
  for (const n of pg.items) {
    if (only && !only.has(n.id)) continue;
    if (shapeOf(n).role !== 'container') front += nodeSVG(n, T, info.get(n.id) || {}, o);
    if (n.parent && (!only || only.has(n.parent))) mid += branchSVG(pg, n, T, info);
  }
  for (const c of pg.conns) {
    if (only && !((c.from.id ? only.has(c.from.id) : true) && (c.to.id ? only.has(c.to.id) : true)) && !only.has(c.id)) continue;
    mid += connSVG(c, routes.get(c.id), T, o);
  }
  return `<g class="d-back">${back}</g><g class="d-mid">${mid}</g><g class="d-front">${front}</g>`;
}
/** The area everything on the page covers (including labels under shapes and line routes). */
export function contentBounds(pg, routes, only = null) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const add = (x, y) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); };
  for (const n of pg.items) {
    if (only && !only.has(n.id)) continue;
    add(n.x, n.y); add(n.x + n.w, n.y + n.h);
    const S = shapeOf(n); if (S.tb && n.text) { const tb = S.tb(n.w, n.h, n, {}); if (tb.y >= n.h - 1) { add(n.x + tb.x, n.y + tb.y); add(n.x + tb.x + tb.w, n.y + tb.y + tb.h); } }
    if (S.id === 'component') add(n.x - 8, n.y);
  }
  for (const c of pg.conns) { if (only && !only.has(c.id) && !(c.from.id && only.has(c.from.id) && c.to.id && only.has(c.to.id))) continue; const r = routes?.get(c.id); if (r) for (const p of r.pts) add(p[0], p[1]); }
  if (!Number.isFinite(x0)) return { x: 0, y: 0, w: 400, h: 300 };
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
/** A standalone SVG document of the page (or of some items), for exports and sending to other apps. */
export function standaloneSVG(pg, T, { routes, measure, icons, imageUrl, only = null, margin = 32, background = true, fontCSS: css = '', scale = 1 } = {}) {
  const b = contentBounds(pg, routes, only);
  const x = Math.floor(b.x - margin), y = Math.floor(b.y - margin), w = Math.ceil(b.w + margin * 2), h = Math.ceil(b.h + margin * 2);
  const body = pageSVG(pg, T, { routes, measure, icons, imageUrl, only, prefix: 'x' });
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${Math.round(w * scale)}" height="${Math.round(h * scale)}" viewBox="${x} ${y} ${w} ${h}">${css ? `<style>${css}</style>` : ''}${defsSVG(T, 'x')}${background ? `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${T.bg}"/>` : ''}${body}</svg>`;
}
/** A small picture of a shape for the library panel. */
export function swatchSVG(shape, T, extra = {}, size = 40) {
  const S = SHAPES[shape]; if (!S) return '';
  const n = { id: 'sw' + shape, shape, x: 0, y: 0, w: extra.w ?? S.w, h: extra.h ?? S.h, text: '', ...extra, ...(S.role === 'table' ? { text: (extra.text || '').split('\n').slice(0, 3).join('\n') } : {}) };
  if (S.role === 'mind') { n.w = 120; n.h = 44; }
  const k = Math.min(size / n.w, size / n.h) * 0.92; const vw = size / k, vh = size / k;
  const ox = (vw - n.w) / 2, oy = (vh - n.h) / 2; n.x = ox; n.y = oy;
  if (S.role === 'text') return `<svg viewBox="0 0 40 40" width="${size}" height="${size}" aria-hidden="true"><text x="20" y="27" text-anchor="middle" font-family="${esc(T.font)}, sans-serif" font-size="19" font-weight="600" fill="${T.text}">Aa</text></svg>`;
  if (S.id === 'comment') { n.text = 'Note'; n.size = 30; }
  const tx = S.role === 'icon' || S.role === 'actor' || S.id === 'dot' || S.id === 'target' || S.id === 'avatar' ? { ...n, text: '' } : { ...n, text: S.role === 'table' || S.role === 'person' || S.id === 'comment' ? n.text : '' };
  return `<svg viewBox="0 0 ${f(vw)} ${f(vh)}" width="${size}" height="${size}" aria-hidden="true">${nodeSVG(tx, T, { depth: 1, branch: 'blue' }, { icons: extra.icons, measure: approxMeasure })}</svg>`;
}
export { isTree };
