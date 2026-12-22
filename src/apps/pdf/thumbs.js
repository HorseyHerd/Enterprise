// Small pictures of pages (sidebar, page organizer, start screen). They render only when they scroll into view,
// a couple at a time, and are kept so scrolling back is instant. Markups are drawn on top, so they always match.
import { h } from '../../core/dom.js';
import * as M from './model.js';
import * as K from './markup.js';
import * as E from './engine.js';

export function createThumbs(P) {
  const cache = new Map(); // key -> ImageBitmap | canvas
  const queue = []; let running = 0;
  const io = new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) { io.unobserve(e.target); e.target._want?.(); } }, { rootMargin: '300px' });
  const pump = () => {
    while (running < 2 && queue.length) {
      const job = queue.shift(); if (!job.el.isConnected) continue; running++;
      job.run().catch((e) => console.warn('Thumbnail', e)).finally(() => { running--; pump(); });
    }
  };
  function infoOf(pe) {
    if (pe.blank) return { w: pe.blank[0], h: pe.blank[1], rotate: 0 };
    const S = P.source(pe.src); return S?.info[pe.i] || null;
  }
  /** A page picture `width` CSS pixels wide. */
  function thumb(pe, width = 120) {
    const box = h('div.pt-thumb'); const paper = h('div.pt-paper'); box.append(paper);
    const marks = h('div.pt-marks'), hl = h('div.pt-hl');
    const fill = async () => {
      let inf = infoOf(pe); let S = null;
      if (!pe.blank) { S = await P.sourceAsync(pe.src).catch(() => null); if (!S) { paper.classList.add('missing'); return; } inf = await E.pageInfo(S, pe.i); }
      const R = M.norm360(inf.rotate + (pe.rot || 0)); const vw = R % 180 ? inf.h : inf.w, vh = R % 180 ? inf.w : inf.h; const s = width / vw;
      Object.assign(paper.style, { width: width + 'px', height: vh * s + 'px' });
      const key = `${pe.blank ? 'b' + pe.blank : pe.src + ':' + pe.i}:${R}:${width}`;
      if (!pe.blank) {
        // Pictures are kept as small JPEG files rather than canvases, so long PDFs don't fill up memory.
        let url = cache.get(key);
        if (!url) {
          const c = document.createElement('canvas'); const dpr = Math.min(2, window.devicePixelRatio || 1);
          await E.render(S, pe.i, c, { scale: s * dpr, rotation: R }).promise;
          const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.86)); c.width = c.height = 1;
          url = URL.createObjectURL(blob); cache.set(key, url);
          if (cache.size > 800) { const k0 = cache.keys().next().value; URL.revokeObjectURL(cache.get(k0)); cache.delete(k0); }
        }
        paper.replaceChildren(h('img.pt-canvas', { src: url, alt: '', draggable: false }), hl, marks);
      } else paper.replaceChildren(hl, marks);
      drawMarks(pe, inf, R, s, hl, marks); box.classList.add('ready');
    };
    // Size the box right away when the page size is known, so lists don't jump while pictures load.
    const inf0 = infoOf(pe);
    if (inf0) { const R = M.norm360(inf0.rotate + (pe.rot || 0)); const vw = R % 180 ? inf0.h : inf0.w, vh = R % 180 ? inf0.w : inf0.h; Object.assign(paper.style, { width: width + 'px', height: vh * width / vw + 'px' }); }
    else Object.assign(paper.style, { width: width + 'px', height: width * 1.294 + 'px' });
    box._want = () => { queue.push({ el: box, run: fill }); pump(); };
    box._redraw = () => { const inf = infoOf(pe); if (!inf || !box.classList.contains('ready')) return; const R = M.norm360(inf.rotate + (pe.rot || 0)); const vw = R % 180 ? inf.h : inf.w; drawMarks(pe, inf, R, width / vw, hl, marks); };
    box.dataset.page = pe.id; io.observe(box);
    return box;
  }
  function drawMarks(pe, inf, R, s, hl, marks) {
    const d = P.doc(); if (!d) return; const ms = d.marks.filter((m) => m.page === pe.id);
    const svgs = K.pageSVGs(ms, inf.w, inf.h, s, { url: P.url, ui: false, extra: K.overlaySVG(d, d.pages.indexOf(pe), d.pages.length, inf.w, inf.h, R) });
    for (const [L, html] of [[hl, svgs.hl], [marks, svgs.marks]]) { L.innerHTML = html; Object.assign(L.style, { width: inf.w * s + 'px', height: inf.h * s + 'px', transform: M.layerMatrix(R, inf.w, inf.h, s) }); }
  }
  /** Redraws the markups on every thumbnail of these pages (or all) without re-rendering the page pictures. */
  function redraw(root, ids) { for (const t of root.querySelectorAll('.pt-thumb')) if (!ids || ids.includes(t.dataset.page)) t._redraw?.(); }
  /** A page picture `width` CSS pixels wide on a canvas (no markups). */
  async function picture(S, i, width) { const inf = await E.pageInfo(S, i); const c = document.createElement('canvas'); await E.render(S, i, c, { scale: width / (inf.rotate % 180 ? inf.h : inf.w), rotation: inf.rotate }).promise; return c; }
  const drop = (k) => { URL.revokeObjectURL(cache.get(k)); cache.delete(k); };
  return { thumb, redraw, picture, forget: (src) => { for (const k of [...cache.keys()]) if (k.startsWith(src + ':')) drop(k); }, clear: () => { for (const k of [...cache.keys()]) drop(k); } };
}

export const THUMB_CSS = `
.pt-thumb { display: flex; justify-content: center; }
.pt-paper { position: relative; background: #fff; box-shadow: 0 1px 3px rgba(0,0,0,.35); border-radius: 2px; overflow: hidden; flex: none; }
.pt-paper.missing { background: repeating-linear-gradient(45deg, #f4f4f6 0 8px, #e9e9ee 8px 16px); }
.pt-canvas { position: absolute; inset: 0; width: 100%; height: 100%; }
.pt-hl, .pt-marks { position: absolute; left: 0; top: 0; transform-origin: 0 0; pointer-events: none; }
.pt-hl { mix-blend-mode: multiply; }
.pt-hl svg, .pt-marks svg { display: block; }
`;
