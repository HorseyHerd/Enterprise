// Enterprise Design: turning pages into files. Every export draws the same SVG the editor shows, with the
// fonts and photos packed inside, so what you see is exactly what you get (PNG, JPG, SVG and PDF).
import * as R from './render.js';
import { embeddedFontCSS, ensureFonts } from '../../core/fonts.js';
import { blobToDataURL } from '../../core/dom.js';

const dataURLs = new Map(); // asset id -> data: URL (photos packed into exports)
export function forgetAsset(id) { if (id) dataURLs.delete(id); else dataURLs.clear(); }
async function assetDataURLs(project, pages) {
  const out = new Map();
  await Promise.all(R.assetsUsed(pages).map(async (id) => {
    if (!dataURLs.has(id)) { const b = await project.assets.blob(id); if (b) dataURLs.set(id, await blobToDataURL(b)); }
    if (dataURLs.has(id)) out.set(id, dataURLs.get(id));
  }));
  return out;
}
async function fontsReady(pages) {
  const list = []; for (const pg of pages) for (const it of allText(pg.items)) list.push({ family: it.font, weight: it.weight, style: it.italic ? 'italic' : 'normal' });
  await ensureFonts(list);
}
function allText(items, out = []) { for (const it of items) { if (it.type === 'text') out.push(it); else if (it.type === 'group') allText(it.children, out); } return out; }

/** A standalone SVG document for one page (fonts and photos inside it). */
export async function standaloneSVG(page, { project, icons, scale = 1, transparent = false, skip = null, embedFonts = true, idp = 'x' } = {}) {
  await fontsReady([page]);
  const urls = await assetDataURLs(project, [page]);
  const pg = transparent ? { ...page, bg: { type: 'none' } } : page;
  const style = embedFonts ? await embeddedFontCSS(R.fontsUsed([page])) : '';
  return R.pageSVG(pg, { idp, icons, assetURL: (id) => urls.get(id), skip }, { width: page.w * scale, height: page.h * scale, style });
}

/** Draws a page onto a new canvas at the given scale. */
export async function pageCanvas(page, opts = {}) {
  const scale = opts.scale || 1; const W = Math.max(1, Math.round(page.w * scale)), H = Math.max(1, Math.round(page.h * scale));
  const svg = await standaloneSVG(page, opts);
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const img = new Image(); img.src = url; await img.decode();
    // Fonts packed in an SVG image finish loading a moment after it decodes; a frame later they are there.
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d');
    if (opts.background) { x.fillStyle = opts.background; x.fillRect(0, 0, W, H); }
    x.drawImage(img, 0, 0, W, H); return c;
  } finally { URL.revokeObjectURL(url); }
}

export async function pageImage(page, { type = 'png', quality = 0.92, ...opts } = {}) {
  const jpg = type === 'jpg' || type === 'jpeg';
  const c = await pageCanvas(page, { ...opts, transparent: jpg ? false : opts.transparent, background: jpg ? '#ffffff' : null });
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('This page is too large to export at that size. Try a smaller size.'))), jpg ? 'image/jpeg' : 'image/png', quality));
}

/** One HTML document with every page at its real size, for printing to PDF. */
export async function pdfHTML(pages, { project, icons }) {
  await fontsReady(pages);
  const W = pages[0].w, H = pages[0].h;
  const fontCSS = await embeddedFontCSS(R.fontsUsed(pages));
  const urls = await assetDataURLs(project, pages);
  const svgs = pages.map((pg, i) => R.pageSVG(pg, { idp: 'p' + i + '_', icons, assetURL: (id) => urls.get(id) }, { width: pg.w, height: pg.h }));
  return `<!doctype html><html><head><meta charset="utf-8"><style>@page { size: ${W}px ${H}px; margin: 0; } html, body { margin: 0; padding: 0; background: #fff; } .pg { width: ${W}px; height: ${H}px; overflow: hidden; break-after: page; } .pg:last-child { break-after: auto; } .pg svg { display: block; } ${fontCSS}</style></head><body>${svgs.map((s) => `<div class="pg">${s}</div>`).join('')}</body></html>`;
}

/** Average color of an area of a page (used to check whether text is easy to read on what is behind it). */
export async function colorBehind(page, box, skipId, opts) {
  const scale = Math.min(1, 300 / Math.max(page.w, page.h));
  const c = await pageCanvas(page, { ...opts, scale, skip: new Set([skipId]), background: '#ffffff' });
  const x = c.getContext('2d', { willReadFrequently: true });
  const x0 = Math.max(0, Math.floor(box.x * scale)), y0 = Math.max(0, Math.floor(box.y * scale));
  const w = Math.max(1, Math.min(c.width - x0, Math.ceil(box.w * scale))), h = Math.max(1, Math.min(c.height - y0, Math.ceil(box.h * scale)));
  const d = x.getImageData(x0, y0, w, h).data; let r = 0, g = 0, b = 0, n = 0;
  for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; }
  const hx = (v) => Math.round(v / n).toString(16).padStart(2, '0');
  return '#' + hx(r) + hx(g) + hx(b);
}
