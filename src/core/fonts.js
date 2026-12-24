// Fonts every Enterprise app can use. They ship inside the app (no internet needed) and are free for any use,
// including commercial work (SIL Open Font License or Apache 2.0; see vendor/LICENSES.txt).
// Design uses all of them; Presents, Photo, Video and Effects share the same list.
// Keep this module free of imports and top-level DOM access: tools/vendor.mjs imports FONTS in Node.

const RAW = [
  // family, file in vendor/fonts, weight range, category; pkg + src say where tools/vendor.mjs copies it from
  ['Inter', 'inter.woff2', [100, 900], 'sans', null],
  ['Montserrat', 'design/montserrat.woff2', [100, 900], 'sans', ['@fontsource-variable/montserrat', 'montserrat-latin-wght-normal.woff2']],
  ['Raleway', 'design/raleway.woff2', [100, 900], 'sans', ['@fontsource-variable/raleway', 'raleway-latin-wght-normal.woff2']],
  ['Nunito', 'design/nunito.woff2', [200, 1000], 'sans', ['@fontsource-variable/nunito', 'nunito-latin-wght-normal.woff2']],
  ['Josefin Sans', 'design/josefin-sans.woff2', [100, 700], 'sans', ['@fontsource-variable/josefin-sans', 'josefin-sans-latin-wght-normal.woff2']],
  ['Space Grotesk', 'design/space-grotesk.woff2', [300, 700], 'sans', ['@fontsource-variable/space-grotesk', 'space-grotesk-latin-wght-normal.woff2']],
  ['Oswald', 'design/oswald.woff2', [200, 700], 'sans', ['@fontsource-variable/oswald', 'oswald-latin-wght-normal.woff2']],
  ['Playfair Display', 'design/playfair-display.woff2', [400, 900], 'serif', ['@fontsource-variable/playfair-display', 'playfair-display-latin-wght-normal.woff2']],
  ['Lora', 'design/lora.woff2', [400, 700], 'serif', ['@fontsource-variable/lora', 'lora-latin-wght-normal.woff2']],
  ['Roboto Slab', 'design/roboto-slab.woff2', [100, 900], 'serif', ['@fontsource-variable/roboto-slab', 'roboto-slab-latin-wght-normal.woff2']],
  ['Cinzel', 'design/cinzel.woff2', [400, 900], 'serif', ['@fontsource-variable/cinzel', 'cinzel-latin-wght-normal.woff2']],
  ['DM Serif Display', 'design/dm-serif-display.woff2', [400, 400], 'serif', ['@fontsource/dm-serif-display', 'dm-serif-display-latin-400-normal.woff2']],
  ['Bebas Neue', 'design/bebas-neue.woff2', [400, 400], 'display', ['@fontsource/bebas-neue', 'bebas-neue-latin-400-normal.woff2']],
  ['Anton', 'design/anton.woff2', [400, 400], 'display', ['@fontsource/anton', 'anton-latin-400-normal.woff2']],
  ['Archivo Black', 'design/archivo-black.woff2', [400, 400], 'display', ['@fontsource/archivo-black', 'archivo-black-latin-400-normal.woff2']],
  ['Abril Fatface', 'design/abril-fatface.woff2', [400, 400], 'display', ['@fontsource/abril-fatface', 'abril-fatface-latin-400-normal.woff2']],
  ['Lobster', 'design/lobster.woff2', [400, 400], 'script', ['@fontsource/lobster', 'lobster-latin-400-normal.woff2']],
  ['Pacifico', 'design/pacifico.woff2', [400, 400], 'script', ['@fontsource/pacifico', 'pacifico-latin-400-normal.woff2']],
  ['Dancing Script', 'design/dancing-script.woff2', [400, 700], 'script', ['@fontsource-variable/dancing-script', 'dancing-script-latin-wght-normal.woff2']],
  ['Great Vibes', 'design/great-vibes.woff2', [400, 400], 'script', ['@fontsource/great-vibes', 'great-vibes-latin-400-normal.woff2']],
  ['Caveat', 'design/caveat.woff2', [400, 700], 'script', ['@fontsource-variable/caveat', 'caveat-latin-wght-normal.woff2']],
  ['Permanent Marker', 'design/permanent-marker.woff2', [400, 400], 'script', ['@fontsource/permanent-marker', 'permanent-marker-latin-400-normal.woff2']],
  ['JetBrains Mono', 'jetbrains-mono.woff2', [100, 800], 'mono', null],
];
export const FONTS = RAW.map(([family, file, w, cat, from]) => ({ family, file, w, cat, pkg: from?.[0] || null, src: from?.[1] || null }));
// Fonts that come with Windows and macOS (Linux shows a look-alike). Bundled fonts look the same everywhere.
export const SYSTEM_FONTS = ['Arial', 'Georgia', 'Times New Roman', 'Verdana', 'Trebuchet MS', 'Impact', 'Courier New'].map((family) => ({ family, w: [400, 700], cat: 'system', system: true }));
export const ALL_FONTS = [...FONTS, ...SYSTEM_FONTS];
export const FONT_CATEGORIES = [['sans', 'Sans serif'], ['serif', 'Serif'], ['display', 'Display'], ['script', 'Script and handwriting'], ['mono', 'Monospace'], ['system', 'System']];

// Ready-made heading + body pairs that work well together (Design's "Font pairs").
export const FONT_PAIRS = [
  { name: 'Modern', head: 'Montserrat', headW: 800, body: 'Inter', bodyW: 400 },
  { name: 'Elegant', head: 'Playfair Display', headW: 700, body: 'Raleway', bodyW: 400 },
  { name: 'Loud', head: 'Bebas Neue', headW: 400, body: 'Montserrat', bodyW: 500 },
  { name: 'Editorial', head: 'DM Serif Display', headW: 400, body: 'Inter', bodyW: 400 },
  { name: 'Friendly', head: 'Nunito', headW: 900, body: 'Nunito', bodyW: 400 },
  { name: 'Classic', head: 'Cinzel', headW: 700, body: 'Lora', bodyW: 400 },
  { name: 'Tech', head: 'Space Grotesk', headW: 700, body: 'Inter', bodyW: 400 },
  { name: 'Handmade', head: 'Caveat', headW: 700, body: 'Nunito', bodyW: 500 },
  { name: 'Wedding', head: 'Great Vibes', headW: 400, body: 'Cinzel', bodyW: 400 },
  { name: 'Retro', head: 'Abril Fatface', headW: 400, body: 'Josefin Sans', bodyW: 400 },
  { name: 'Poster', head: 'Anton', headW: 400, body: 'Roboto Slab', bodyW: 400 },
  { name: 'Fun', head: 'Pacifico', headW: 400, body: 'Nunito', bodyW: 600 },
];

export const fontInfo = (family) => ALL_FONTS.find((f) => f.family === family) || null;
const FALLBACK = { sans: 'Inter, system-ui, sans-serif', serif: 'Georgia, "Times New Roman", serif', display: 'Impact, Inter, sans-serif', script: '"Segoe Script", cursive', mono: '"JetBrains Mono", monospace', system: 'Inter, sans-serif' };
/** CSS font-family value with sensible fallbacks. */
export function fontStack(family) {
  const f = fontInfo(family);
  return `"${String(family || 'Inter').replace(/"/g, '')}", ${FALLBACK[f?.cat || 'sans']}`;
}
/** The nearest weight this font really has (variable fonts cover a range; others have one weight). */
export function nearestWeight(family, weight = 400) {
  const f = fontInfo(family); if (!f) return weight;
  return Math.max(f.w[0], Math.min(f.w[1], weight));
}

const base = () => new URL('../../vendor/fonts/', import.meta.url).href;
let registered = false;
/** Makes every bundled font usable by name in CSS, canvas and SVG. Safe to call many times. */
export function registerFonts() {
  if (registered || typeof document === 'undefined') return; registered = true;
  const css = FONTS.filter((f) => f.pkg).map((f) => `@font-face { font-family: '${f.family}'; src: url('${base()}${f.file}') format('woff2'); font-weight: ${f.w[0]} ${f.w[1]}; font-display: swap; }`).join('\n');
  const st = document.createElement('style'); st.id = 'enterprise-fonts'; st.textContent = css; document.head.appendChild(st);
}
/** Waits until a font (and weight) can draw text. Resolves even if it cannot load. */
export async function ensureFont(family, weight = 400, style = 'normal') {
  registerFonts();
  try { await document.fonts.load(`${style} ${nearestWeight(family, weight)} 32px "${family}"`); } catch { /* falls back */ }
}
export function ensureFonts(list) { return Promise.all(list.map((x) => (typeof x === 'string' ? ensureFont(x) : ensureFont(x.family, x.weight, x.style)))); }

const embedCache = new Map();
/**
 * @font-face rules with the fonts inside (data: URLs), for SVG files and for drawing SVG to a canvas
 * (an SVG drawn as an image cannot load fonts from files). Only the families asked for are included.
 */
export async function embeddedFontCSS(families) {
  const out = [];
  for (const fam of new Set(families)) {
    const f = fontInfo(fam); if (!f?.file) continue;
    if (!embedCache.has(f.file)) {
      embedCache.set(f.file, (async () => {
        const r = await fetch(base() + f.file); if (!r.ok) return '';
        const b = new Uint8Array(await r.arrayBuffer()); let s = '';
        for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
        return `@font-face { font-family: '${f.family}'; src: url(data:font/woff2;base64,${btoa(s)}) format('woff2'); font-weight: ${f.w[0]} ${f.w[1]}; }`;
      })().catch(() => ''));
    }
    out.push(await embedCache.get(f.file));
  }
  return out.filter(Boolean).join('\n');
}

/**
 * A font chooser: a button that shows the current font in its own face and opens a searchable list
 * grouped by style, each name drawn in its font. ui: { h, popover, icon } from the caller (keeps this module import-free).
 */
export function fontPicker({ value = 'Inter', onChange, ui, title = 'Font', width = 170, cls = '' }) {
  registerFonts();
  const { h, popover, icon } = ui;
  const label = h('span.fpick-name', value);
  const btn = h('button', { type: 'button', class: 'select fpick-btn ' + cls, title, style: { width: width + 'px', fontFamily: fontStack(value) } }, label, icon('chevron-down', 14));
  const set = (v) => { value = v; label.textContent = v; btn.style.fontFamily = fontStack(v); };
  btn.onclick = () => {
    const search = h('input.input', { placeholder: 'Search fonts', spellcheck: false });
    const list = h('div.fpick-list');
    const draw = () => {
      list.replaceChildren(); const q = search.value.trim().toLowerCase();
      for (const [cat, name] of FONT_CATEGORIES) {
        const fs = ALL_FONTS.filter((f) => f.cat === cat && (!q || f.family.toLowerCase().includes(q) || name.toLowerCase().includes(q)));
        if (!fs.length) continue;
        list.append(h('div.fpick-head', name));
        for (const f of fs) list.append(h('button', { type: 'button', class: 'fpick-item' + (f.family === value ? ' on' : ''), style: { fontFamily: fontStack(f.family) }, onclick: () => { set(f.family); p.close(); onChange?.(f.family); } }, f.family));
      }
      if (!list.children.length) list.append(h('div.muted', { style: { padding: '8px' } }, 'No font matches “' + search.value + '”.'));
    };
    search.oninput = draw; draw();
    const p = popover(btn, h('div.fpick', search, list), { width: 260 });
    setTimeout(() => { search.focus(); list.querySelector('.fpick-item.on')?.scrollIntoView({ block: 'center' }); }, 0);
    search.onkeydown = (e) => { if (e.key === 'Enter') { list.querySelector('.fpick-item')?.click(); } else if (e.key === 'Escape') p.close(); };
  };
  btn.setValue = set;
  return btn;
}
export const FONT_PICKER_CSS = `
.fpick-btn { display: inline-flex; align-items: center; justify-content: space-between; gap: 6px; text-align: left; font-size: 13px; }
.fpick-btn .fpick-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.fpick { display: flex; flex-direction: column; gap: 8px; }
.fpick-list { max-height: 360px; overflow-y: auto; display: flex; flex-direction: column; }
.fpick-head { font-size: 11px; font-weight: 600; color: var(--text-3); text-transform: uppercase; letter-spacing: .05em; padding: 8px 6px 4px; font-family: Inter, sans-serif; }
.fpick-item { border: 0; background: transparent; color: var(--text); text-align: left; padding: 6px 8px; border-radius: 6px; font-size: 17px; cursor: pointer; }
.fpick-item:hover { background: var(--bg-3); } .fpick-item.on { background: var(--accent-bg, rgba(79,134,255,.18)); color: var(--accent); }
`;
