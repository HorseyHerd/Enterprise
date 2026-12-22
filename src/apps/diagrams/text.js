// Enterprise Diagrams: fitting text. Wraps labels into lines and grows shapes so their text fits.
// The measuring function comes from the page (a canvas) in the app; tests and imports in Node use an estimate.
import { shapeOf } from './shapes.js';
import { styleOf } from './themes.js';
import { tableParts, TABLE_HEAD, TABLE_ROW } from './model.js';

export const LINE = 1.25;
const NARROW = new Set(['Caveat', 'Permanent Marker']);
/** An estimate of text width when no canvas is around. */
export function approxMeasure(str, font) {
  const m = /(\d+(?:\.\d+)?)px\s+(.+)$/.exec(font || ''); const size = m ? +m[1] : 14; const fam = (m?.[2] || '').split(',')[0].replace(/["']/g, '').trim();
  const bold = /\bbold\b|\b[6-9]00\b/.test(font || '');
  let w = 0;
  for (const ch of String(str)) w += /[ il.,:;'|!]/.test(ch) ? 0.3 : /[mwMW@]/.test(ch) ? 0.85 : /[A-Z0-9]/.test(ch) ? 0.64 : /[\u3000-\u9fff\uac00-\ud7af]/.test(ch) ? 1 : 0.53;
  return w * size * (bold ? 1.06 : 1) * (NARROW.has(fam) ? 0.78 : fam === 'JetBrains Mono' ? 1.12 : 1);
}
export const fontCSS = (st) => `${st.italic ? 'italic ' : ''}${st.bold ? '700 ' : '400 '}${st.size}px ${st.font}`;

/** Splits text into lines no wider than maxW. */
export function wrap(text, maxW, measure = approxMeasure, font = '400 14px Inter') {
  const out = [];
  for (const para of String(text ?? '').split('\n')) {
    if (!para.trim()) { out.push(''); continue; }
    const words = para.split(/(\s+)/).filter((w) => w.length);
    let line = '';
    for (const w of words) {
      const next = line + w;
      if (!line || measure(next.trimEnd(), font) <= maxW) { line = next; continue; }
      out.push(line.trimEnd()); line = /^\s+$/.test(w) ? '' : w;
      while (measure(line, font) > maxW && line.length > 1) { // a single word longer than the line
        let k = line.length - 1; while (k > 1 && measure(line.slice(0, k), font) > maxW) k--;
        out.push(line.slice(0, k)); line = line.slice(k);
      }
    }
    while (measure(line.trimEnd(), font) > maxW && line.length > 1) { let k = line.length - 1; while (k > 1 && measure(line.slice(0, k), font) > maxW) k--; out.push(line.slice(0, k)); line = line.slice(k); }
    out.push(line.trimEnd());
  }
  return out;
}
/** The width of the widest line. */
export const widest = (lines, measure, font) => lines.reduce((m, l) => Math.max(m, measure(l, font)), 0);

/** Grows (and for topics and text, shrinks) a node so its text fits. x: { depth, branch } for trees. */
export function fitNode(n, T, measure = approxMeasure, x = {}, { maxText = 220, grow = true, keepW = false } = {}) {
  const S = shapeOf(n);
  if (S.role === 'mind' && x.depth == null) x = { ...x, depth: n.parent ? 1 : 0 };
  const st = styleOf(n, T, x), font = fontCSS(st), lh = st.size * LINE, text = n.text || '';
  if (S.role === 'container' || S.role === 'icon' || S.role === 'image' || S.role === 'actor') return n;
  if (S.role === 'table') {
    const p = tableParts(text); const head = `700 ${st.size}px ${st.font}`, row = `400 ${Math.max(10, st.size - 1)}px ${st.font}`;
    const w = Math.max(measure(p.title, head) + 28, ...p.sections.flat().map((l) => measure(l, row) + 24), S.w * 0.7);
    n.w = Math.max(n.w, Math.ceil(Math.min(420, w) / 2) * 2);
    const rows = p.sections.reduce((s, sec) => s + Math.max(1, sec.length), 0);
    n.h = TABLE_HEAD + (p.stereo ? 14 : 0) + rows * TABLE_ROW + p.sections.length * 6 + 4;
    return n;
  }
  if (!S.tb || !text.trim()) return n;
  const tb0 = S.tb(n.w, n.h, n, x);
  if (tb0.y >= n.h - 1) return n; // the text sits under the shape (icons, points)
  const lines1 = text.split('\n'); const natural = widest(lines1, measure, font);
  const want = Math.min(natural, maxText);
  if (S.role === 'mind' || S.role === 'text') {
    const pad = S.tb(200, 100, n, x); const padW = 200 - pad.w, padH = 100 - pad.h;
    const lines = wrap(text, want + 1, measure, font);
    n.w = Math.max(S.role === 'mind' ? 40 : 20, Math.ceil(widest(lines, measure, font) + padW + 2));
    n.h = Math.max(S.role === 'mind' ? 28 : 20, Math.ceil(lines.length * lh + padH));
    return n;
  }
  if (!grow) return n;
  let w = n.w, h = n.h, guard = 0;
  if (!keepW) while (S.tb(w, h, n, x).w < want - 0.5 && guard++ < 150) w += 4;
  const tbw = S.tb(w, h, n, x).w; const lines = wrap(text, tbw, measure, font);
  const needH = lines.length * lh;
  guard = 0; while (S.tb(w, h, n, x).h < needH - 0.5 && guard++ < 150) h += 4;
  if (S.outline === 'ellipse' && n.shape === 'ellipse' && Math.abs(n.w - n.h) < 1) { const s = Math.max(w, h); w = s; h = s; } // circles stay round
  n.w = Math.ceil(w / 2) * 2; n.h = Math.ceil(h / 2) * 2;
  return n;
}
