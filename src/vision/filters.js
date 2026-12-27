// More filters for Enterprise Photo (and any app that wants them): a blur gallery (box, surface, lens, spin,
// tilt-shift, iris), smart sharpening (with a deconvolution option for soft lenses), distortions, stylize,
// pixelate and render effects, minimum/maximum, a custom kernel, lens correction and dehaze.
// Every filter takes a canvas and returns a new canvas of the same size. Pixel sizes are canvas pixels.
// Extra inputs the app passes in the parameters: `_box` {x, y, w, h}, the area a filter centers on (the
// selection's bounds, or the whole picture), and `_fg` / `_bg`, the current colors as #rrggbb.

const mk = (w, h) => (typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h }));
const ctx = (c) => c.getContext('2d', { willReadFrequently: true });
const read = (c) => ctx(c).getImageData(0, 0, c.width, c.height);
const fromData = (img) => { const c = mk(img.width, img.height); ctx(c).putImageData(img, 0, 0); return c; };
const copyOf = (src) => { const c = mk(src.width, src.height); ctx(c).drawImage(src, 0, 0); return c; };
const clampi = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (a, b, x) => { const t = clampi((x - a) / (b - a || 1e-6), 0, 1); return t * t * (3 - 2 * t); };
const rgbOf = (s, dflt) => { const m = /^#?([0-9a-f]{6})$/i.exec(String(s || '')); const n = m ? parseInt(m[1], 16) : dflt; return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
/** A small seeded random number generator (the same seed gives the same picture while you drag a slider). */
function rng(seed) { let a = (seed >>> 0) || 1; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const boxOf = (p, w, h) => { const b = p._box; return b && b.w > 0 && b.h > 0 ? b : { x: 0, y: 0, w, h }; };

const PX = true;
const center = [{ id: 'cx', label: 'Center left–right', min: 0, max: 100, value: 50 }, { id: 'cy', label: 'Center top–bottom', min: 0, max: 100, value: 50 }];
/** The filters this module adds. `px: true` marks sizes in pixels (scaled down for the small live preview). */
export const MORE_FILTERS = [
  { id: 'blur', name: 'Gaussian blur', desc: 'A soft, even blur.', params: [{ id: 'radius', label: 'Radius', min: 0.5, max: 100, value: 6, step: 0.5, px: PX }] },
  { id: 'boxblur', name: 'Box blur', desc: 'An even blur with a squarer, flatter look.', params: [{ id: 'radius', label: 'Radius', min: 1, max: 100, value: 8, px: PX }] },
  { id: 'surface', name: 'Surface blur', desc: 'Smooths flat areas and keeps edges sharp: skin, skies, noise.', params: [{ id: 'radius', label: 'Radius', min: 1, max: 40, value: 6, px: PX }, { id: 'threshold', label: 'Threshold', min: 2, max: 100, value: 15 }] },
  { id: 'lensblur', name: 'Lens blur', desc: 'Out-of-focus blur like a camera lens: bright spots turn into discs.', params: [{ id: 'radius', label: 'Radius', min: 1, max: 100, value: 12, px: PX }, { id: 'shape', label: 'Shape', type: 'select', value: 'circle', options: [['circle', 'Round'], ['hexagon', 'Six-sided']] }, { id: 'bright', label: 'Bright spots', min: 0, max: 100, value: 40 }, { id: 'threshold', label: 'Bright from', min: 128, max: 255, value: 200 }] },
  { id: 'motion', name: 'Motion blur', desc: 'A streaky blur, as if things moved fast.', params: [{ id: 'length', label: 'Length', min: 2, max: 400, value: 24, px: PX }, { id: 'angle', label: 'Angle', min: 0, max: 180, value: 0 }] },
  { id: 'spin', name: 'Spin blur', desc: 'Blurs around a center, like a spinning wheel. Click the picture to place the center.', params: [{ id: 'angle', label: 'Angle', min: 1, max: 90, value: 15 }, ...center] },
  { id: 'tiltshift', name: 'Tilt-shift', desc: 'A sharp band with blur above and below it: the miniature look.', params: [{ id: 'radius', label: 'Blur', min: 1, max: 80, value: 16, px: PX }, { id: 'pos', label: 'Sharp band position', min: 0, max: 100, value: 55 }, { id: 'band', label: 'Sharp band height', min: 0, max: 80, value: 16 }, { id: 'fade', label: 'Transition', min: 1, max: 80, value: 24 }, { id: 'angle', label: 'Angle', min: -90, max: 90, value: 0 }] },
  { id: 'irisblur', name: 'Iris blur', desc: 'Keeps an oval sharp and blurs around it. Click the picture to place it.', params: [{ id: 'radius', label: 'Blur', min: 1, max: 80, value: 14, px: PX }, ...center, { id: 'size', label: 'Sharp area', min: 2, max: 100, value: 30 }, { id: 'fade', label: 'Transition', min: 1, max: 100, value: 30 }, { id: 'round', label: 'Width', min: 20, max: 300, value: 100 }] },
  { id: 'smartsharpen', name: 'Smart sharpen', desc: 'Sharpens detail without sharpening noise or making halos. "Lens softness" undoes a soft focus.', params: [{ id: 'amount', label: 'Amount', min: 0, max: 500, value: 150 }, { id: 'radius', label: 'Radius', min: 0.3, max: 10, value: 1.2, step: 0.1, px: PX }, { id: 'noise', label: 'Ignore noise', min: 0, max: 100, value: 10 }, { id: 'halo', label: 'Prevent halos', min: 0, max: 100, value: 60 }, { id: 'method', label: 'Remove', type: 'select', value: 'gauss', options: [['gauss', 'Blur (fast)'], ['lens', 'Lens softness (slower)']] }] },
  { id: 'pinch', name: 'Pinch', desc: 'Squeezes the middle in, or puffs it out below 0.', params: [{ id: 'amount', label: 'Amount', min: -100, max: 100, value: 50 }] },
  { id: 'twirl', name: 'Twirl', desc: 'Swirls the middle around.', params: [{ id: 'angle', label: 'Angle', min: -720, max: 720, value: 90 }] },
  { id: 'spherize', name: 'Spherize', desc: 'Wraps the picture around a ball (or squeezes it below 0).', params: [{ id: 'amount', label: 'Amount', min: -100, max: 100, value: 60 }, { id: 'mode', label: 'Direction', type: 'select', value: 'normal', options: [['normal', 'Both ways'], ['h', 'Side to side only'], ['v', 'Up and down only']] }] },
  { id: 'wave', name: 'Wave', desc: 'Bends the picture in waves.', params: [{ id: 'length', label: 'Wavelength', min: 4, max: 600, value: 80, px: PX }, { id: 'amp', label: 'Height', min: 0, max: 200, value: 12, px: PX }, { id: 'dir', label: 'Direction', type: 'select', value: 'h', options: [['h', 'Side to side'], ['v', 'Up and down'], ['both', 'Both']] }, { id: 'kind', label: 'Shape', type: 'select', value: 'sine', options: [['sine', 'Smooth'], ['tri', 'Zigzag'], ['square', 'Square']] }] },
  { id: 'ripple', name: 'Ripple', desc: 'Small ripples, like a reflection in water.', params: [{ id: 'amount', label: 'Amount', min: 0, max: 300, value: 100 }, { id: 'size', label: 'Size', type: 'select', value: 'm', options: [['s', 'Small'], ['m', 'Medium'], ['l', 'Large']] }] },
  { id: 'polar', name: 'Polar coordinates', desc: 'Rolls the picture into a circle (a "tiny planet"), or back out.', params: [{ id: 'mode', label: 'Change', type: 'select', value: 'topolar', options: [['topolar', 'Rectangle to circle'], ['torect', 'Circle to rectangle']] }] },
  { id: 'offset', name: 'Offset', desc: 'Shifts the picture. Wrap around to make seamless, repeating textures.', params: [{ id: 'dx', label: 'Across', min: -2000, max: 2000, value: 100, px: PX }, { id: 'dy', label: 'Down', min: -2000, max: 2000, value: 0, px: PX }, { id: 'edge', label: 'Edges', type: 'select', value: 'wrap', options: [['wrap', 'Wrap around'], ['repeat', 'Repeat edge pixels'], ['clear', 'Leave transparent']] }] },
  { id: 'glowedges', name: 'Glowing edges', desc: 'Neon outlines on black.', params: [{ id: 'width', label: 'Edge width', min: 1, max: 14, value: 2, px: PX }, { id: 'bright', label: 'Brightness', min: 1, max: 20, value: 6 }, { id: 'smooth', label: 'Smoothness', min: 1, max: 15, value: 5, px: PX }] },
  { id: 'contour', name: 'Trace contour', desc: 'Thin lines where the brightness crosses a level, like a contour map.', params: [{ id: 'level', label: 'Level', min: 0, max: 255, value: 128 }, { id: 'side', label: 'Edge', type: 'select', value: 'upper', options: [['upper', 'Upper'], ['lower', 'Lower']] }] },
  { id: 'solarize', name: 'Solarize', desc: 'Turns the bright tones negative, like an overexposed print.', params: [{ id: 'level', label: 'Level', min: 0, max: 255, value: 128 }] },
  { id: 'wind', name: 'Wind', desc: 'Streaks off the edges, as if blown by the wind.', params: [{ id: 'strength', label: 'Length', min: 1, max: 200, value: 30, px: PX }, { id: 'dir', label: 'Blows toward', type: 'select', value: 'right', options: [['right', 'The right'], ['left', 'The left']] }, { id: 'method', label: 'Kind', type: 'select', value: 'wind', options: [['wind', 'Wind'], ['blast', 'Blast'], ['stagger', 'Gusts']] }] },
  { id: 'diffuse', name: 'Diffuse', desc: 'Scatters pixels for a frosted-glass look.', params: [{ id: 'radius', label: 'Spread', min: 1, max: 20, value: 2, px: PX }, { id: 'mode', label: 'Mode', type: 'select', value: 'normal', options: [['normal', 'Normal'], ['darken', 'Darken only'], ['lighten', 'Lighten only'], ['aniso', 'Along edges']] }] },
  { id: 'tiles', name: 'Tiles', desc: 'Breaks the picture into slightly shifted tiles.', params: [{ id: 'count', label: 'Tiles across', min: 2, max: 99, value: 10 }, { id: 'offset', label: 'Shift', min: 1, max: 99, value: 10 }, { id: 'fill', label: 'Gaps', type: 'select', value: 'bg', options: [['bg', 'Background color'], ['fg', 'Foreground color'], ['inverse', 'Negative'], ['image', 'The picture']] }] },
  { id: 'crystallize', name: 'Crystallize', desc: 'Turns the picture into flat crystal-shaped cells.', params: [{ id: 'size', label: 'Cell size', min: 3, max: 300, value: 14, px: PX }] },
  { id: 'pointillize', name: 'Pointillize', desc: 'Paints the picture with dots on the background color.', params: [{ id: 'size', label: 'Dot size', min: 3, max: 300, value: 10, px: PX }] },
  { id: 'colorhalftone', name: 'Color halftone', desc: 'Printed-magazine dots in cyan, magenta, yellow and black.', params: [{ id: 'radius', label: 'Dot size', min: 2, max: 127, value: 6, px: PX }] },
  { id: 'clouds', name: 'Clouds', desc: 'Soft clouds in the foreground and background colors.', params: [{ id: 'scale', label: 'Size', min: 8, max: 2000, value: 300, px: PX }, { id: 'seed', label: 'Variation', min: 1, max: 999, value: 7 }] },
  { id: 'diffclouds', name: 'Difference clouds', desc: 'Clouds mixed into the picture with Difference; repeat for marble-like veins.', params: [{ id: 'scale', label: 'Size', min: 8, max: 2000, value: 300, px: PX }, { id: 'seed', label: 'Variation', min: 1, max: 999, value: 7 }] },
  { id: 'lensflare', name: 'Lens flare', desc: 'The glow and rings a bright light makes in a lens. Click the picture to place the light.', params: [...center.map((c) => ({ ...c, value: 25 })), { id: 'bright', label: 'Brightness', min: 10, max: 300, value: 100 }, { id: 'kind', label: 'Lens', type: 'select', value: 'zoom', options: [['zoom', 'Zoom lens'], ['p35', 'Wide lens'], ['p105', 'Long lens'], ['movie', 'Movie lens (streak)']] }] },
  { id: 'minimum', name: 'Minimum', desc: 'Spreads the dark areas (shrinks the light ones). On a mask: makes white smaller.', params: [{ id: 'radius', label: 'Radius', min: 1, max: 100, value: 2, px: PX }] },
  { id: 'maximum', name: 'Maximum', desc: 'Spreads the light areas (shrinks the dark ones). On a mask: makes white bigger.', params: [{ id: 'radius', label: 'Radius', min: 1, max: 100, value: 2, px: PX }] },
  { id: 'custom', name: 'Custom', desc: 'Your own 3×3 or 5×5 kernel: type 9 or 25 numbers.', params: [{ id: 'kernel', label: 'Kernel', type: 'text', value: '0 -1 0 -1 5 -1 0 -1 0' }, { id: 'scale', label: 'Divide by (0 = sum)', min: 0, max: 100, value: 0 }, { id: 'offset', label: 'Add', min: -255, max: 255, value: 0 }] },
  { id: 'lenscorr', name: 'Lens correction', desc: 'Straightens bent lines, removes color fringes and evens out dark corners.', params: [{ id: 'distort', label: 'Fix bending (+ barrel, − pincushion)', min: -100, max: 100, value: 0 }, { id: 'red', label: 'Red/cyan fringe', min: -100, max: 100, value: 0 }, { id: 'blue', label: 'Blue/yellow fringe', min: -100, max: 100, value: 0 }, { id: 'vig', label: 'Corners (− darker, + lighter)', min: -100, max: 100, value: 0 }, { id: 'mid', label: 'Corner reach', min: 0, max: 100, value: 50 }, { id: 'scale', label: 'Scale', min: 50, max: 150, value: 100 }, { id: 'edge', label: 'Edges', type: 'select', value: 'auto', options: [['auto', 'Scale up to fill'], ['repeat', 'Repeat edge pixels'], ['clear', 'Leave transparent']] }] },
  { id: 'dehaze', name: 'Dehaze', desc: 'Cuts through haze, fog and smog. Below 0 it adds haze.', params: [{ id: 'amount', label: 'Amount', min: -100, max: 100, value: 50 }] },
];

/** The Filter menu's groups, in order. Ids without a definition here come from the older list in adjust.js. */
export const FILTER_GROUPS = [
  { id: 'blur', name: 'Blur', icon: 'droplet', ids: ['blur', 'boxblur', 'surface', 'lensblur', 'motion', 'zoomblur', 'spin', 'tiltshift', 'irisblur'] },
  { id: 'sharpen', name: 'Sharpen', icon: 'triangle', ids: ['sharpen', 'unsharp', 'smartsharpen', 'highpass'] },
  { id: 'noise', name: 'Noise', icon: 'sparkles', ids: ['denoise', 'noise', 'median'] },
  { id: 'distort', name: 'Distort', icon: 'waves', ids: ['pinch', 'twirl', 'spherize', 'wave', 'ripple', 'polar', 'offset'] },
  { id: 'stylize', name: 'Stylize', icon: 'brush', ids: ['emboss', 'edges', 'glowedges', 'contour', 'solarize', 'wind', 'diffuse', 'tiles', 'oil'] },
  { id: 'pixelate', name: 'Pixelate', icon: 'grid-2x2', ids: ['pixelate', 'crystallize', 'pointillize', 'halftone', 'colorhalftone'] },
  { id: 'render', name: 'Render', icon: 'sun', ids: ['clouds', 'diffclouds', 'lensflare', 'vignette'] },
  { id: 'photo', name: 'Photo fixes', icon: 'camera', ids: ['dehaze', 'lenscorr'] },
  { id: 'other', name: 'Other', icon: 'sliders-horizontal', ids: ['posterize', 'threshold', 'invert', 'minimum', 'maximum', 'custom'] },
];

/* ---------- Building blocks ---------- */

/** Gaussian blur on the GPU that repeats the edge pixels outward first, so the picture's edges don't fade. */
export function blurCanvas(src, r) {
  const w = src.width, h = src.height; if (!(r > 0)) return copyOf(src);
  const p = Math.ceil(r * 3) + 2; const big = mk(w + 2 * p, h + 2 * p); const b = big.getContext('2d');
  b.imageSmoothingEnabled = false; b.drawImage(src, p, p);
  b.drawImage(src, 0, 0, 1, h, 0, p, p, h); b.drawImage(src, w - 1, 0, 1, h, p + w, p, p, h);
  b.drawImage(src, 0, 0, w, 1, p, 0, w, p); b.drawImage(src, 0, h - 1, w, 1, p, p + h, w, p);
  b.drawImage(src, 0, 0, 1, 1, 0, 0, p, p); b.drawImage(src, w - 1, 0, 1, 1, p + w, 0, p, p);
  b.drawImage(src, 0, h - 1, 1, 1, 0, p + h, p, p); b.drawImage(src, w - 1, h - 1, 1, 1, p + w, p + h, p, p);
  const out = mk(w, h); const o = out.getContext('2d'); o.filter = `blur(${r}px)`; o.drawImage(big, -p, -p); o.filter = 'none';
  return out;
}

/** Mean of a (2r+1)² box around each value (edges repeat). */
export function boxMean(a, w, h, r) {
  const n = w * h; const tmp = new Float32Array(n), out = new Float32Array(n); r = Math.round(r);
  if (r < 1) { out.set(a); return out; }
  const k = 1 / (2 * r + 1);
  for (let y = 0; y < h; y++) {
    const o = y * w; let s = 0; for (let i = -r; i <= r; i++) s += a[o + clampi(i, 0, w - 1)];
    for (let x = 0; x < w; x++) { tmp[o + x] = s * k; s += a[o + Math.min(x + r + 1, w - 1)] - a[o + Math.max(x - r, 0)]; }
  }
  const col = new Float64Array(w);
  for (let i = -r; i <= r; i++) { const o = clampi(i, 0, h - 1) * w; for (let x = 0; x < w; x++) col[x] += tmp[o + x]; }
  for (let y = 0; y < h; y++) {
    const o = y * w; for (let x = 0; x < w; x++) out[o + x] = col[x] * k;
    const add = Math.min(y + r + 1, h - 1) * w, sub = Math.max(y - r, 0) * w; for (let x = 0; x < w; x++) col[x] += tmp[add + x] - tmp[sub + x];
  }
  return out;
}

/** Gaussian blur of a float array: an exact kernel for small sizes, three box passes for big ones. */
export function gaussF(a, w, h, s) {
  if (!(s > 0.05)) return Float32Array.from(a);
  if (s > 3) { const r = Math.max(1, Math.round((Math.sqrt((12 * s * s) / 3 + 1) - 1) / 2)); return boxMean(boxMean(boxMean(a, w, h, r), w, h, r), w, h, r); }
  const R = Math.ceil(s * 3); const k = new Float32Array(2 * R + 1); let sum = 0;
  for (let i = -R; i <= R; i++) { k[i + R] = Math.exp(-(i * i) / (2 * s * s)); sum += k[i + R]; }
  for (let i = 0; i < k.length; i++) k[i] /= sum;
  const n = w * h, tmp = new Float32Array(n), out = new Float32Array(n);
  for (let y = 0; y < h; y++) {
    const o = y * w;
    for (let x = 0; x < w; x++) {
      let v = 0;
      if (x >= R && x < w - R) { const b = o + x - R; for (let i = 0; i < k.length; i++) v += a[b + i] * k[i]; }
      else for (let i = -R; i <= R; i++) v += a[o + clampi(x + i, 0, w - 1)] * k[i + R];
      tmp[o + x] = v;
    }
  }
  for (let i = -R; i <= R; i++) { const kv = k[i + R]; for (let y = 0; y < h; y++) { const src = clampi(y + i, 0, h - 1) * w, o = y * w; for (let x = 0; x < w; x++) out[o + x] += tmp[src + x] * kv; } }
  return out;
}

/** Square minimum or maximum filter (van Herk/Gil-Werman: the same speed for any radius). */
export function rankFilter(a, w, h, r, isMax) {
  r = Math.round(r); if (r < 1) return Float32Array.from(a);
  const n = w * h, tmp = new Float32Array(n), out = new Float32Array(n), k = 2 * r + 1;
  const L = Math.max(w, h) + 2 * r; const buf = new Float32Array(L), g = new Float32Array(L), hb = new Float32Array(L), res = new Float32Array(Math.max(w, h));
  const run = (len) => {
    const LL = len + 2 * r;
    for (let i = 0; i < LL; i++) g[i] = i % k === 0 ? buf[i] : isMax ? (g[i - 1] > buf[i] ? g[i - 1] : buf[i]) : (g[i - 1] < buf[i] ? g[i - 1] : buf[i]);
    for (let i = LL - 1; i >= 0; i--) hb[i] = i === LL - 1 || (i + 1) % k === 0 ? buf[i] : isMax ? (hb[i + 1] > buf[i] ? hb[i + 1] : buf[i]) : (hb[i + 1] < buf[i] ? hb[i + 1] : buf[i]);
    for (let i = 0; i < len; i++) { const p = hb[i], q = g[i + k - 1]; res[i] = isMax ? (p > q ? p : q) : (p < q ? p : q); }
  };
  for (let y = 0; y < h; y++) { const o = y * w; for (let i = 0; i < w + 2 * r; i++) buf[i] = a[o + clampi(i - r, 0, w - 1)]; run(w); tmp.set(res.subarray(0, w), o); }
  for (let x = 0; x < w; x++) { for (let i = 0; i < h + 2 * r; i++) buf[i] = tmp[clampi(i - r, 0, h - 1) * w + x]; run(h); for (let y = 0; y < h; y++) out[y * w + x] = res[y]; }
  return out;
}

/** Minimum and maximum of each 3×3 neighborhood (edges repeat). */
function minMax3(a, w, h) {
  const n = w * h, hmn = new Float32Array(n), hmx = new Float32Array(n), mn = new Float32Array(n), mx = new Float32Array(n);
  for (let y = 0; y < h; y++) { const o = y * w; for (let x = 0; x < w; x++) { const l = a[o + (x > 0 ? x - 1 : 0)], c = a[o + x], r = a[o + (x < w - 1 ? x + 1 : x)]; hmn[o + x] = l < c ? (l < r ? l : r) : c < r ? c : r; hmx[o + x] = l > c ? (l > r ? l : r) : c > r ? c : r; } }
  for (let y = 0; y < h; y++) { const u = (y > 0 ? y - 1 : 0) * w, o = y * w, dn = (y < h - 1 ? y + 1 : y) * w; for (let x = 0; x < w; x++) { const p = hmn[u + x], q = hmn[o + x], s = hmn[dn + x]; mn[o + x] = p < q ? (p < s ? p : s) : q < s ? q : s; const P = hmx[u + x], Q = hmx[o + x], S = hmx[dn + x]; mx[o + x] = P > Q ? (P > S ? P : S) : Q > S ? Q : S; } }
  return [mn, mx];
}

/** Guided filter (He et al.): smooths `P` while following the edges of the guide `I`. */
export function guided(I, P, w, h, r, eps) {
  const n = w * h; const same = I === P; const mI = boxMean(I, w, h, r), mP = same ? mI : boxMean(P, w, h, r);
  const t1 = new Float32Array(n), t2 = new Float32Array(n); for (let i = 0; i < n; i++) { t1[i] = I[i] * I[i]; if (!same) t2[i] = I[i] * P[i]; }
  const mII = boxMean(t1, w, h, r), mIP = same ? mII : boxMean(t2, w, h, r);
  for (let i = 0; i < n; i++) { const v = mII[i] - mI[i] * mI[i]; const A = (mIP[i] - mI[i] * mP[i]) / (v + eps); t1[i] = A; t2[i] = mP[i] - A * mI[i]; }
  const mA = boxMean(t1, w, h, r), mB = boxMean(t2, w, h, r); const q = new Float32Array(n);
  for (let i = 0; i < n; i++) q[i] = mA[i] * I[i] + mB[i];
  return q;
}

/** One channel (0-2) or luminance ('l') of image data as floats 0..1. */
function channel(d, n, c) {
  const a = new Float32Array(n);
  if (c === 'l') for (let i = 0; i < n; i++) a[i] = (d[i * 4] * 0.2126 + d[i * 4 + 1] * 0.7152 + d[i * 4 + 2] * 0.0722) / 255;
  else for (let i = 0; i < n; i++) a[i] = d[i * 4 + c] / 255;
  return a;
}

/** Bilinear sample with premultiplied alpha into o[j..j+3]. `wrap` repeats the picture instead of its edge. */
function sample(d, w, h, sx, sy, o, j, wrap) {
  let x0 = Math.floor(sx), y0 = Math.floor(sy); const fx = sx - x0, fy = sy - y0; let x1 = x0 + 1, y1 = y0 + 1;
  if (wrap) { x0 = ((x0 % w) + w) % w; x1 = ((x1 % w) + w) % w; y0 = ((y0 % h) + h) % h; y1 = ((y1 % h) + h) % h; }
  else { x0 = clampi(x0, 0, w - 1); x1 = clampi(x1, 0, w - 1); y0 = clampi(y0, 0, h - 1); y1 = clampi(y1, 0, h - 1); }
  const a = (y0 * w + x0) * 4, b = (y0 * w + x1) * 4, c = (y1 * w + x0) * 4, e = (y1 * w + x1) * 4;
  const wa = (1 - fx) * (1 - fy) * d[a + 3], wb = fx * (1 - fy) * d[b + 3], wc = (1 - fx) * fy * d[c + 3], we = fx * fy * d[e + 3];
  const al = wa + wb + wc + we;
  if (al <= 0.001) { o[j] = o[j + 1] = o[j + 2] = o[j + 3] = 0; return; }
  o[j] = (d[a] * wa + d[b] * wb + d[c] * wc + d[e] * we) / al;
  o[j + 1] = (d[a + 1] * wa + d[b + 1] * wb + d[c + 1] * wc + d[e + 1] * we) / al;
  o[j + 2] = (d[a + 2] * wa + d[b + 2] * wb + d[c + 2] * wc + d[e + 2] * we) / al;
  o[j + 3] = al;
}

/** Move pixels: fn(x, y, out) writes where (pixel centers) each output pixel comes from. */
function remap(img, fn, edge = 'clamp') {
  const { width: w, height: h, data: d } = img; const out = new ImageData(w, h); const o = out.data; const pt = [0, 0];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    fn(x + 0.5, y + 0.5, pt); const sx = pt[0] - 0.5, sy = pt[1] - 0.5;
    if (edge === 'none' && (sx < -0.5 || sy < -0.5 || sx > w - 0.5 || sy > h - 0.5)) continue;
    sample(d, w, h, sx, sy, o, (y * w + x) * 4, edge === 'wrap');
  }
  return out;
}

/** Box blur of RGBA with premultiplied alpha (transparent pixels don't darken the edges). */
function boxRGBA(img, r) {
  const { width: w, height: h, data: d } = img; const n = w * h; const out = new ImageData(w, h); const o = out.data;
  const ch = [0, 1, 2, 3].map(() => new Float32Array(n));
  for (let i = 0; i < n; i++) { const a = d[i * 4 + 3] / 255; ch[3][i] = a; ch[0][i] = d[i * 4] * a; ch[1][i] = d[i * 4 + 1] * a; ch[2][i] = d[i * 4 + 2] * a; }
  const b = ch.map((c) => boxMean(c, w, h, r));
  for (let i = 0; i < n; i++) { const a = b[3][i]; o[i * 4 + 3] = a * 255; if (a > 1e-5) { o[i * 4] = b[0][i] / a; o[i * 4 + 1] = b[1][i] / a; o[i * 4 + 2] = b[2][i] / a; } }
  return out;
}

const LIN = Float32Array.from({ length: 256 }, (_, i) => { const v = i / 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
const SRGB = Uint8ClampedArray.from({ length: 4096 }, (_, i) => { const v = i / 4095; return Math.round((v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055) * 255); });
const toSRGB = (v) => SRGB[v >= 1 ? 4095 : v <= 0 ? 0 : (v * 4095) | 0];

/** The average of moved copies of the picture (on the GPU). Copies moved past the edges would let transparency in,
 * so the same moves are made with a plain white sheet and the transparency is divided by how much of it stayed:
 * each pixel ends up the average of the samples that fell inside the picture. */
function averageCopies(src, moves) {
  const w = src.width, h = src.height;
  const run = (img) => { const out = mk(w, h); const x = out.getContext('2d'); moves.forEach((m, i) => { x.globalAlpha = 1 / (i + 1); x.setTransform(m[0], m[1], m[2], m[3], m[4], m[5]); x.drawImage(img, 0, 0); }); x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; return out; };
  const A = read(run(src)); const sheet = mk(w, h); const sx = sheet.getContext('2d'); sx.fillStyle = '#fff'; sx.fillRect(0, 0, w, h); const W = read(run(sheet)).data; const d = A.data;
  for (let i = 3; i < d.length; i += 4) { const c = W[i]; if (c > 0 && c < 255) d[i] = Math.min(255, (d[i] * 255) / c); }
  return fromData(A);
}

/* ---------- Blur ---------- */

function lensBlur(src, p) {
  const W = src.width, H = src.height; const R = Math.max(1, p.radius ?? 12);
  // Big blurs are worked out on f×f blocks (averaged in linear light after the bright spots are boosted, so
  // highlights keep their energy) and scaled back up: the blur hides the lost detail.
  const f = Math.max(1, Math.ceil(R / 6)); const w = Math.ceil(W / f), h = Math.ceil(H / f); const r = Math.max(1, Math.round(R / f));
  const d = read(src).data; const n = w * h;
  const bright = (p.bright ?? 40) / 100, th = LIN[clampi(Math.round(p.threshold ?? 200), 0, 255)];
  const ch = [0, 1, 2, 3].map(() => new Float32Array(n)); const area = new Float32Array(n);
  for (let y = 0; y < H; y++) {
    const by = ((y / f) | 0) * w;
    for (let x = 0; x < W; x++) {
      const j = (y * W + x) * 4, b = by + ((x / f) | 0); const a = d[j + 3] / 255, lr = LIN[d[j]], lg = LIN[d[j + 1]], lb = LIN[d[j + 2]];
      const L = 0.2126 * lr + 0.7152 * lg + 0.0722 * lb; const t = L > th ? (L - th) / (1 - th + 1e-6) : 0; const boost = (1 + bright * 14 * t * t) * a;
      ch[0][b] += lr * boost; ch[1][b] += lg * boost; ch[2][b] += lb * boost; ch[3][b] += a; area[b]++;
    }
  }
  for (let i = 0; i < n; i++) { const k = area[i] ? 1 / area[i] : 0; ch[0][i] *= k; ch[1][i] *= k; ch[2][i] *= k; ch[3][i] *= k; }
  // The disc (or hexagon) as a half-width per row.
  const hw = []; const hex = p.shape === 'hexagon';
  for (let dy = -r; dy <= r; dy++) {
    if (hex) { const lim = (r * Math.sqrt(3)) / 2; hw.push(Math.abs(dy) <= lim + 0.01 ? Math.max(0, Math.round(r - Math.abs(dy) / Math.sqrt(3))) : -1); }
    else hw.push(Math.round(Math.sqrt(Math.max(0, r * r - dy * dy))));
  }
  const spans = hw.map((s, j) => [j - r, s]).filter((q) => q[1] >= 0); const rows = new Int32Array(spans.length);
  const P = new Float64Array((w + 1) * h); const res = [0, 1, 2, 3].map(() => new Float32Array(n)); const cnt = new Float32Array(w);
  for (let x = 0; x < w; x++) { let c = 0; for (let j = 0; j < hw.length; j++) { const s = hw[j]; if (s < 0) continue; c += Math.min(w - 1, x + s) - Math.max(0, x - s) + 1; } cnt[x] = c; }
  for (let c = 0; c < 4; c++) {
    const a = ch[c]; for (let y = 0; y < h; y++) { const o = y * (w + 1); P[o] = 0; for (let x = 0; x < w; x++) P[o + x + 1] = P[o + x] + a[y * w + x]; }
    const out = res[c];
    for (let y = 0; y < h; y++) {
      for (let j = 0; j < spans.length; j++) rows[j] = clampi(y + spans[j][0], 0, h - 1) * (w + 1);
      for (let x = 0; x < w; x++) {
        let s = 0; for (let j = 0; j < spans.length; j++) { const half = spans[j][1], row = rows[j]; s += P[row + (x + half + 1 < w ? x + half + 1 : w)] - P[row + (x - half > 0 ? x - half : 0)]; }
        out[y * w + x] = s / cnt[x];
      }
    }
  }
  const o = new ImageData(w, h); const od = o.data;
  for (let i = 0; i < n; i++) { const a = res[3][i]; od[i * 4 + 3] = a * 255; if (a > 1e-5) { od[i * 4] = toSRGB(res[0][i] / a); od[i * 4 + 1] = toSRGB(res[1][i] / a); od[i * 4 + 2] = toSRGB(res[2][i] / a); } }
  const outC = fromData(o); if (f === 1) return outC;
  const big = mk(W, H); const bx = big.getContext('2d'); bx.imageSmoothingQuality = 'high'; bx.drawImage(outC, 0, 0, w * f, h * f); return big;
}

function spinBlur(src, p) {
  const w = src.width, h = src.height; const b = boxOf(p, w, h); const cx = b.x + (b.w * (p.cx ?? 50)) / 100, cy = b.y + (b.h * (p.cy ?? 50)) / 100;
  const a = ((p.angle ?? 15) * Math.PI) / 180; const steps = clampi(Math.round((p.angle ?? 15) * 1.5), 8, 96); const moves = [];
  for (let i = 0; i < steps; i++) { const t = (i / (steps - 1) - 0.5) * a; const c = Math.cos(t), s = Math.sin(t); moves.push([c, s, -s, c, cx - cx * c + cy * s, cy - cx * s - cy * c]); }
  return averageCopies(src, moves);
}
function motionBlur(src, p) {
  const L = Math.max(0, p.length ?? 24), a = ((p.angle ?? 0) * Math.PI) / 180; if (L < 1) return copyOf(src);
  const steps = clampi(Math.round(L), 6, 96); const dx = Math.cos(a), dy = -Math.sin(a); const moves = [];
  for (let i = 0; i < steps; i++) { const t = (i / (steps - 1) - 0.5) * L; moves.push([1, 0, 0, 1, dx * t, dy * t]); }
  return averageCopies(src, moves);
}

/** Blur that grows with distance from a sharp area: three blur levels faded in by gradient masks (all on the GPU). */
function bandBlur(src, p, gradientFor) {
  const w = src.width, h = src.height; const R = Math.max(1, p.radius ?? 16); const out = copyOf(src); const ox = out.getContext('2d');
  for (let i = 0; i < 3; i++) {
    const b = blurCanvas(src, (R * (i + 1)) / 3); const bx = b.getContext('2d');
    bx.globalCompositeOperation = 'destination-in'; gradientFor(bx, i / 3, (i + 1) / 3); bx.globalCompositeOperation = 'source-over';
    ox.drawImage(b, 0, 0);
  }
  return out;
}
function tiltShift(src, p) {
  const w = src.width, h = src.height; const b = boxOf(p, w, h);
  const th = ((p.angle ?? 0) * Math.PI) / 180; const nx = -Math.sin(th), ny = Math.cos(th);
  const cx = b.x + b.w / 2, cy = b.y + (b.h * (p.pos ?? 55)) / 100; const B = ((p.band ?? 16) / 100) * b.h / 2, F = Math.max(1, ((p.fade ?? 24) / 100) * b.h);
  const D = Math.hypot(w, h) + Math.abs(cy) + Math.abs(cx);
  return bandBlur(src, p, (x, t0, t1) => {
    const g = x.createLinearGradient(cx - nx * D, cy - ny * D, cx + nx * D, cy + ny * D); const u = (s) => clampi((s + D) / (2 * D), 0, 1);
    const s0 = B + F * t0, s1 = Math.max(s0 + 0.5, B + F * t1);
    g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(u(-s1), 'rgba(0,0,0,1)'); g.addColorStop(u(-s0), 'rgba(0,0,0,0)');
    g.addColorStop(u(s0), 'rgba(0,0,0,0)'); g.addColorStop(u(s1), 'rgba(0,0,0,1)'); g.addColorStop(1, 'rgba(0,0,0,1)');
    x.fillStyle = g; x.fillRect(0, 0, w, h);
  });
}
function irisBlur(src, p) {
  const w = src.width, h = src.height; const b = boxOf(p, w, h);
  const cx = b.x + (b.w * (p.cx ?? 50)) / 100, cy = b.y + (b.h * (p.cy ?? 50)) / 100; const half = Math.min(b.w, b.h) / 2;
  const rIn = ((p.size ?? 30) / 100) * half, F = Math.max(1, ((p.fade ?? 30) / 100) * half); const sx = clampi((p.round ?? 100) / 100, 0.2, 3);
  return bandBlur(src, p, (x, t0, t1) => {
    const rMax = rIn + F + 1; const g = x.createRadialGradient(cx, cy, 0, cx, cy, rMax);
    const a = (rIn + F * t0) / rMax, c = Math.max(a + 0.001, (rIn + F * t1) / rMax);
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(clampi(a, 0, 1), 'rgba(0,0,0,0)'); g.addColorStop(clampi(c, 0, 1), 'rgba(0,0,0,1)'); g.addColorStop(1, 'rgba(0,0,0,1)');
    x.setTransform(sx, 0, 0, 1, cx - cx * sx, 0); x.fillStyle = g; x.fillRect(cx - (cx + 2) / sx, -2, (w + 4) / sx, h + 4); x.setTransform(1, 0, 0, 1, 0, 0);
  });
}

/* ---------- Sharpen ---------- */

/** Deconvolution of luminance with a Gaussian lens blur (Van Cittert): puts back detail a soft lens smeared. */
export function deconvolve(L, w, h, sigma, iters = 6) {
  const n = w * h; const u = Float32Array.from(L);
  for (let k = 0; k < iters; k++) {
    const cu = gaussF(u, w, h, sigma);
    for (let i = 0; i < n; i++) { const v = u[i] + (L[i] - cu[i]); u[i] = v < -0.5 ? -0.5 : v > 1.5 ? 1.5 : v; }
  }
  return u;
}
function smartSharpen(src, p) {
  const img = read(src); const { width: w, height: h, data: d } = img; const n = w * h; const out = new ImageData(w, h); const od = out.data;
  const amt = (p.amount ?? 150) / 100, r = Math.max(0.3, p.radius ?? 1.2), noise = ((p.noise ?? 10) / 100) * 24, halo = clampi((p.halo ?? 60) / 100, 0, 1);
  let det;
  if (p.method === 'lens') { const L = channel(d, n, 'l'); const U = deconvolve(L, w, h, r, 6); det = new Float32Array(n); for (let i = 0; i < n; i++) det[i] = (U[i] - L[i]) * 255; }
  const bl = det ? null : read(blurCanvas(src, r)).data;
  const lims = halo > 0 ? [0, 1, 2].map((c) => minMax3(channel(d, n, c), w, h)) : null; const slack = (1 - halo) * 80;
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < 3; c++) {
      const j = i * 4 + c; let dv = det ? det[i] : d[j] - bl[j]; const m = Math.abs(dv) - noise; dv = m > 0 ? Math.sign(dv) * m : 0;
      let v = d[j] + dv * amt;
      if (lims) { const lo = lims[c][0][i] * 255 - slack, hi = lims[c][1][i] * 255 + slack; v = v < lo ? lo : v > hi ? hi : v; }
      od[j] = v;
    }
    od[i * 4 + 3] = d[i * 4 + 3];
  }
  return fromData(out);
}

/* ---------- Distort ---------- */

function inEllipse(p, w, h) { const b = boxOf(p, w, h); return { cx: b.x + b.w / 2, cy: b.y + b.h / 2, rx: b.w / 2, ry: b.h / 2 }; }
function pinch(src, p) {
  const img = read(src); const { cx, cy, rx, ry } = inEllipse(p, img.width, img.height); const a = clampi((p.amount ?? 50) / 100, -1, 1);
  return fromData(remap(img, (x, y, o) => {
    const nx = (x - cx) / rx, ny = (y - cy) / ry, d = Math.hypot(nx, ny); o[0] = x; o[1] = y; if (d >= 1) return;
    // Smooth at the middle and at the rim (the power formula some editors use tears the very center).
    const f = 1 + 0.9 * a * (1 - d) * (1 - d); o[0] = cx + nx * f * rx; o[1] = cy + ny * f * ry;
  }));
}
function twirl(src, p) {
  const img = read(src); const { cx, cy, rx, ry } = inEllipse(p, img.width, img.height); const A = ((p.angle ?? 90) * Math.PI) / 180;
  return fromData(remap(img, (x, y, o) => {
    const nx = (x - cx) / rx, ny = (y - cy) / ry, d = Math.hypot(nx, ny); o[0] = x; o[1] = y; if (d >= 1) return;
    const t = A * (1 - d) * (1 - d), c = Math.cos(t), s = Math.sin(t); o[0] = cx + (nx * c - ny * s) * rx; o[1] = cy + (nx * s + ny * c) * ry;
  }));
}
function spherize(src, p) {
  const img = read(src); const { cx, cy, rx, ry } = inEllipse(p, img.width, img.height); const a = clampi((p.amount ?? 60) / 100, -1, 1); const mode = p.mode || 'normal';
  const map = (d) => (a >= 0 ? d + a * ((2 / Math.PI) * Math.asin(d) - d) : d + -a * (Math.sin((d * Math.PI) / 2) - d));
  return fromData(remap(img, (x, y, o) => {
    const nx = (x - cx) / rx, ny = (y - cy) / ry; o[0] = x; o[1] = y;
    if (mode === 'h') { const d = Math.abs(nx); if (d < 1 && Math.abs(ny) <= 1) o[0] = cx + Math.sign(nx) * map(d) * rx; return; }
    if (mode === 'v') { const d = Math.abs(ny); if (d < 1 && Math.abs(nx) <= 1) o[1] = cy + Math.sign(ny) * map(d) * ry; return; }
    const d = Math.hypot(nx, ny); if (d >= 1 || d === 0) return; const k = map(d) / d; o[0] = cx + nx * k * rx; o[1] = cy + ny * k * ry;
  }));
}
const waveFn = (kind) => (kind === 'tri' ? (t) => (2 / Math.PI) * Math.asin(Math.sin(t)) : kind === 'square' ? (t) => Math.tanh(5 * Math.sin(t)) / Math.tanh(5) : Math.sin);
function wave(src, p) {
  const img = read(src); const L = Math.max(2, p.length ?? 80), A = p.amp ?? 12, f = waveFn(p.kind), dir = p.dir || 'h'; const k = (2 * Math.PI) / L;
  return fromData(remap(img, (x, y, o) => { o[0] = x + (dir !== 'v' ? A * f(y * k) : 0); o[1] = y + (dir !== 'h' ? A * f(x * k) : 0); }));
}
function ripple(src, p) {
  const img = read(src); const L = { s: 9, m: 20, l: 44 }[p.size] || 20; const A = ((p.amount ?? 100) / 100) * L * 0.22; const k = (2 * Math.PI) / L;
  return fromData(remap(img, (x, y, o) => { o[0] = x + A * (Math.sin(y * k) + 0.45 * Math.sin(y * k * 2.37 + 1.3)); o[1] = y + A * (Math.sin(x * k) + 0.45 * Math.sin(x * k * 2.11 + 0.7)); }));
}
function polar(src, p) {
  const img = read(src); const w = img.width, h = img.height; const b = boxOf(p, w, h); const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  if (p.mode === 'torect') return fromData(remap(img, (x, y, o) => {
    const u = (x - b.x) / b.w, v = (y - b.y) / b.h; const t = u * 2 * Math.PI - Math.PI; o[0] = cx + v * Math.sin(t) * (b.w / 2); o[1] = cy - v * Math.cos(t) * (b.h / 2);
  }));
  return fromData(remap(img, (x, y, o) => {
    const nx = (x - cx) / (b.w / 2), ny = (y - cy) / (b.h / 2); const t = Math.atan2(nx, -ny); o[0] = b.x + ((t + Math.PI) / (2 * Math.PI)) * b.w; o[1] = b.y + Math.min(1, Math.hypot(nx, ny)) * b.h;
  }));
}
function offset(src, p) {
  const img = read(src); const { width: w, height: h } = img; const s = new Uint32Array(img.data.buffer); const out = new ImageData(w, h); const o = new Uint32Array(out.data.buffer);
  const dx = Math.round(p.dx ?? 100), dy = Math.round(p.dy ?? 0), edge = p.edge || 'wrap';
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let sx = x - dx, sy = y - dy;
    if (edge === 'wrap') { sx = ((sx % w) + w) % w; sy = ((sy % h) + h) % h; } else if (edge === 'repeat') { sx = clampi(sx, 0, w - 1); sy = clampi(sy, 0, h - 1); } else if (sx < 0 || sy < 0 || sx >= w || sy >= h) continue;
    o[y * w + x] = s[sy * w + sx];
  }
  return fromData(out);
}
function lensCorrection(src, p) {
  const img = read(src); const { width: w, height: h, data: d } = img; const b = boxOf(p, w, h); const cx = b.x + b.w / 2, cy = b.y + b.h / 2, hd = Math.hypot(b.w, b.h) / 2;
  const k = (-(p.distort ?? 0) / 100) * 0.25, sc = clampi((p.scale ?? 100) / 100, 0.2, 5), cr = ((p.red ?? 0) / 100) * 0.006, cb = ((p.blue ?? 0) / 100) * 0.006;
  const vig = (p.vig ?? 0) / 100, mid = clampi((p.mid ?? 50) / 100, 0, 0.98) * 0.9; const edge = p.edge || 'auto';
  // "Scale up to fill": zoom in just enough that no corner reaches past the picture (the farthest point is a corner
  // when bending is fixed outward, else the middle of the nearer edge).
  const mmax = Math.max(1, 1 + cr, 1 + cb), rm = Math.min(b.w, b.h) / 2 / hd;
  const fill = edge === 'auto' ? Math.max(1, mmax * (k > 0 ? 1 + k : 1 + k * rm * rm)) : 1;
  const out = new ImageData(w, h); const o = out.data; const t = new Float32Array(12);
  // Sample where a pixel comes from, scaled by m for one color (fringes); outside the picture it is transparent (or the edge repeats).
  const at = (nx, ny, f, m, i) => {
    const sx = cx + nx * f * m * hd - 0.5, sy = cy + ny * f * m * hd - 0.5;
    if (edge === 'clear' && (sx < -0.5 || sy < -0.5 || sx > w - 0.5 || sy > h - 0.5)) { t[i] = t[i + 1] = t[i + 2] = t[i + 3] = 0; return; }
    sample(d, w, h, sx, sy, t, i, false);
  };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const nx = (x + 0.5 - cx) / hd, ny = (y + 0.5 - cy) / hd, r2 = nx * nx + ny * ny; const f = (1 + k * r2) / (sc * fill); const j = (y * w + x) * 4;
    at(nx, ny, f, 1, 4); if (t[7] <= 0) continue;
    if (cr) at(nx, ny, f, 1 + cr, 0); else { t[0] = t[4]; t[3] = t[7]; }
    if (cb) at(nx, ny, f, 1 + cb, 8); else { t[10] = t[6]; t[11] = t[7]; }
    const v = vig ? 1 + vig * smooth(mid, 1, Math.sqrt(r2)) : 1;
    o[j] = (t[3] > 0 ? t[0] : t[4]) * v; o[j + 1] = t[5] * v; o[j + 2] = (t[11] > 0 ? t[10] : t[6]) * v; o[j + 3] = t[7];
  }
  return fromData(out);
}

/* ---------- Stylize ---------- */

function glowingEdges(src, p) {
  const img = read(blurCanvas(src, Math.max(0.3, (p.smooth ?? 5) * 0.35))); const { width: w, height: h, data: d } = img; const out = new ImageData(w, h); const o = out.data;
  const s = Math.max(1, Math.round((p.width ?? 2) / 2)), k = (p.bright ?? 6) * 0.5; const a0 = read(src).data;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const l = (y * w + Math.max(0, x - s)) * 4, r = (y * w + Math.min(w - 1, x + s)) * 4, u = (Math.max(0, y - s) * w + x) * 4, dn = (Math.min(h - 1, y + s) * w + x) * 4, j = (y * w + x) * 4;
    for (let c = 0; c < 3; c++) { const gx = d[r + c] - d[l + c], gy = d[dn + c] - d[u + c]; o[j + c] = Math.hypot(gx, gy) * k; }
    o[j + 3] = a0[j + 3];
  }
  return fromData(out);
}
function contour(src, p) {
  const img = read(src); const { width: w, height: h, data: d } = img; const out = new ImageData(w, h); const o = out.data; const L = p.level ?? 128, upper = p.side !== 'lower';
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const j = (y * w + x) * 4, r = (y * w + Math.min(w - 1, x + 1)) * 4, b = (Math.min(h - 1, y + 1) * w + x) * 4;
    for (let c = 0; c < 3; c++) { const v = d[j + c] >= L, vr = d[r + c] >= L, vb = d[b + c] >= L; const line = upper ? v && (!vr || !vb) : !v && (vr || vb); o[j + c] = line ? 0 : 255; }
    o[j + 3] = d[j + 3];
  }
  return fromData(out);
}
function solarize(src, p) {
  const img = read(src); const d = img.data; const L = p.level ?? 128;
  for (let i = 0; i < d.length; i += 4) for (let c = 0; c < 3; c++) if (d[i + c] >= L) d[i + c] = 255 - d[i + c];
  return fromData(img);
}
function wind(src, p) {
  const img = read(src); const { width: w, height: h, data: d } = img; const out = new ImageData(new Uint8ClampedArray(d), w, h); const o = out.data;
  const method = p.method || 'wind'; const base = Math.max(1, (p.strength ?? 30) * (method === 'blast' ? 2.5 : 1)); const right = p.dir !== 'left'; const R = rng(91);
  for (let y = 0; y < h; y++) {
    const len = method === 'stagger' ? base * (0.25 + 1.5 * R()) : base * (0.8 + 0.4 * R()); const k = Math.exp(-1 / len);
    for (let c = 0; c < 3; c++) {
      let s = d[(y * w + (right ? 0 : w - 1)) * 4 + c];
      for (let i = 0; i < w; i++) {
        const x = right ? i : w - 1 - i; const j = (y * w + x) * 4 + c; const v = d[j]; s = v + (s - v) * k;
        o[j] = method === 'blast' ? s : v + (s - v) * Math.min(1, Math.abs(s - v) / 24);
      }
    }
  }
  return fromData(out);
}
function diffuse(src, p) {
  const img = read(src); const { width: w, height: h, data: d } = img; const out = new ImageData(w, h); const o = out.data; const r = Math.max(1, Math.round(p.radius ?? 2)); const mode = p.mode || 'normal'; const R = rng(5);
  const lum = (j) => d[j] * 0.299 + d[j + 1] * 0.587 + d[j + 2] * 0.114; const pick = (x, y) => (clampi(y + Math.round((R() * 2 - 1) * r), 0, h - 1) * w + clampi(x + Math.round((R() * 2 - 1) * r), 0, w - 1)) * 4;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const j = (y * w + x) * 4; let q = pick(x, y);
    if (mode === 'darken' && lum(q) > lum(j)) q = j; else if (mode === 'lighten' && lum(q) < lum(j)) q = j;
    else if (mode === 'aniso') { const lj = lum(j); let best = Math.abs(lum(q) - lj); for (let t = 0; t < 3; t++) { const c = pick(x, y), e = Math.abs(lum(c) - lj); if (e < best) { best = e; q = c; } } }
    o[j] = d[q]; o[j + 1] = d[q + 1]; o[j + 2] = d[q + 2]; o[j + 3] = d[q + 3];
  }
  return fromData(out);
}
function tiles(src, p) {
  const w = src.width, h = src.height; const s = Math.max(4, Math.floor(Math.min(w, h) / clampi(p.count ?? 10, 2, 99))); const off = (s * clampi(p.offset ?? 10, 1, 99)) / 100; const R = rng(17);
  const out = mk(w, h); const x = out.getContext('2d'); const fill = p.fill || 'bg';
  if (fill === 'image') x.drawImage(src, 0, 0);
  else if (fill === 'inverse') { x.filter = 'invert(1)'; x.drawImage(src, 0, 0); x.filter = 'none'; }
  else { const c = rgbOf(fill === 'fg' ? p._fg : p._bg, fill === 'fg' ? 0x000000 : 0xffffff); x.fillStyle = `rgb(${c})`; x.fillRect(0, 0, w, h); }
  for (let ty = 0; ty < h; ty += s) for (let tx = 0; tx < w; tx += s) { const dx = (R() * 2 - 1) * off, dy = (R() * 2 - 1) * off; const tw = Math.min(s, w - tx), th = Math.min(s, h - ty); x.drawImage(src, tx, ty, tw, th, tx + dx, ty + dy, tw, th); }
  return out;
}

/* ---------- Pixelate ---------- */

function crystallize(src, p) {
  const img = read(src); const { width: w, height: h, data: d } = img; const s = Math.max(3, Math.round(p.size ?? 14)); const gw = Math.ceil(w / s) + 1, gh = Math.ceil(h / s) + 1; const R = rng(23);
  const sx = new Float32Array(gw * gh), sy = new Float32Array(gw * gh); for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) { sx[gy * gw + gx] = (gx + R()) * s; sy[gy * gw + gx] = (gy + R()) * s; }
  const n = w * h; const lab = new Int32Array(n); const sum = new Float64Array(gw * gh * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const gx = Math.floor(x / s), gy = Math.floor(y / s); let best = Infinity, bi = 0;
    for (let yy = Math.max(0, gy - 1); yy <= Math.min(gh - 1, gy + 1); yy++) for (let xx = Math.max(0, gx - 1); xx <= Math.min(gw - 1, gx + 1); xx++) { const i = yy * gw + xx; const e = (sx[i] - x) ** 2 + (sy[i] - y) ** 2; if (e < best) { best = e; bi = i; } }
    const i = y * w + x; lab[i] = bi; const a = d[i * 4 + 3]; sum[bi * 4] += d[i * 4] * a; sum[bi * 4 + 1] += d[i * 4 + 1] * a; sum[bi * 4 + 2] += d[i * 4 + 2] * a; sum[bi * 4 + 3] += a;
  }
  const out = new ImageData(w, h); const o = out.data;
  for (let i = 0; i < n; i++) { const b = lab[i] * 4, a = sum[b + 3]; if (a > 0) { o[i * 4] = sum[b] / a; o[i * 4 + 1] = sum[b + 1] / a; o[i * 4 + 2] = sum[b + 2] / a; } o[i * 4 + 3] = d[i * 4 + 3]; }
  return fromData(out);
}
function pointillize(src, p) {
  const w = src.width, h = src.height; const s = Math.max(3, p.size ?? 10); const R = rng(31);
  const sw = Math.max(1, Math.round(w / s)), sh = Math.max(1, Math.round(h / s)); const small = mk(sw, sh); const sc = small.getContext('2d', { willReadFrequently: true }); sc.imageSmoothingQuality = 'high'; sc.drawImage(src, 0, 0, sw, sh); const sd = sc.getImageData(0, 0, sw, sh).data;
  const out = mk(w, h); const x = out.getContext('2d'); const bg = rgbOf(p._bg, 0xffffff); x.fillStyle = `rgb(${bg})`; x.fillRect(0, 0, w, h);
  const step = s * 0.75;
  for (let y = 0; y < h + step; y += step) for (let xx = 0; xx < w + step; xx += step) {
    const px = xx + (R() - 0.5) * step, py = y + (R() - 0.5) * step; const j = (clampi(Math.floor(py / s), 0, sh - 1) * sw + clampi(Math.floor(px / s), 0, sw - 1)) * 4; if (sd[j + 3] < 8) continue;
    x.fillStyle = `rgb(${sd[j]},${sd[j + 1]},${sd[j + 2]})`; x.beginPath(); x.arc(px, py, s * (0.42 + 0.18 * R()), 0, Math.PI * 2); x.fill();
  }
  x.globalCompositeOperation = 'destination-in'; x.drawImage(src, 0, 0); x.globalCompositeOperation = 'source-over';
  return out;
}
function colorHalftone(src, p) {
  const w = src.width, h = src.height; const r = Math.max(2, p.radius ?? 6); const cell = r * 2;
  const blur = read(blurCanvas(src, r * 0.6)).data;
  const out = mk(w, h); const x = out.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.globalCompositeOperation = 'multiply';
  const inks = [['rgb(0,255,255)', 108], ['rgb(255,0,255)', 162], ['rgb(255,255,0)', 90], ['rgb(0,0,0)', 45]];
  const D = Math.hypot(w, h) / 2 + cell, cx0 = w / 2, cy0 = h / 2;
  inks.forEach(([color, deg], ci) => {
    const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a); x.fillStyle = color; x.beginPath();
    for (let v = -D; v <= D; v += cell) for (let u = -D; u <= D; u += cell) {
      const px = cx0 + u * c - v * s, py = cy0 + u * s + v * c; if (px < -cell || py < -cell || px > w + cell || py > h + cell) continue;
      const j = (clampi(Math.round(py), 0, h - 1) * w + clampi(Math.round(px), 0, w - 1)) * 4; const R0 = blur[j] / 255, G0 = blur[j + 1] / 255, B0 = blur[j + 2] / 255;
      const k = 1 - Math.max(R0, G0, B0); const val = ci === 3 ? k : k >= 1 ? 0 : (1 - (ci === 0 ? R0 : ci === 1 ? G0 : B0) - k) / (1 - k); if (val <= 0.02) continue;
      const rad = (cell / 2) * Math.SQRT2 * Math.sqrt(Math.min(1, val)); x.moveTo(px + rad, py); x.arc(px, py, rad, 0, Math.PI * 2);
    }
    x.fill();
  });
  x.globalCompositeOperation = 'destination-in'; x.drawImage(src, 0, 0); x.globalCompositeOperation = 'source-over';
  return out;
}

/* ---------- Render ---------- */

function hash2(ix, iy, seed) { let h = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041); h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296; }
function valueNoise(x, y, seed) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy; const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const a = hash2(ix, iy, seed), b = hash2(ix + 1, iy, seed), c = hash2(ix, iy + 1, seed), d = hash2(ix + 1, iy + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
/** Fractal clouds between two colors, worked out small (they are soft) and scaled up. */
export function cloudsCanvas(w, h, p) {
  const k = Math.min(1, Math.sqrt(1.2e6 / (w * h))); const sw = Math.max(1, Math.round(w * k)), sh = Math.max(1, Math.round(h * k));
  const seed = Math.round(p.seed ?? 7); const base = Math.max(2, (p.scale ?? 300) * k); const fg = rgbOf(p._fg, 0x000000), bg = rgbOf(p._bg, 0xffffff);
  const img = new ImageData(sw, sh); const d = img.data;
  for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) {
    let v = 0, amp = 1, tot = 0, sc = base, o = 0; while (sc >= 1.5 && o < 9) { v += valueNoise(x / sc + o * 17.3, y / sc - o * 9.1, seed + o) * amp; tot += amp; amp *= 0.5; sc /= 2; o++; }
    v = tot ? v / tot : 0.5; v = clampi((v - 0.5) * 1.7 + 0.5, 0, 1); const j = (y * sw + x) * 4;
    d[j] = fg[0] + (bg[0] - fg[0]) * v; d[j + 1] = fg[1] + (bg[1] - fg[1]) * v; d[j + 2] = fg[2] + (bg[2] - fg[2]) * v; d[j + 3] = 255;
  }
  const c = fromData(img); if (k === 1) return c; const out = mk(w, h); const x = out.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(c, 0, 0, w, h); return out;
}
function lensFlare(src, p) {
  const w = src.width, h = src.height; const b = boxOf(p, w, h); const out = copyOf(src); const x = out.getContext('2d');
  const fx = b.x + (b.w * (p.cx ?? 25)) / 100, fy = b.y + (b.h * (p.cy ?? 25)) / 100; const D = Math.hypot(w, h); const k = clampi((p.bright ?? 100) / 100, 0.1, 3); const kind = p.kind || 'zoom';
  const disc = (cx, cy, r, stops) => { const g = x.createRadialGradient(cx, cy, 0, cx, cy, Math.max(0.5, r)); for (const [t, c] of stops) g.addColorStop(t, c); x.fillStyle = g; x.beginPath(); x.arc(cx, cy, Math.max(0.5, r), 0, Math.PI * 2); x.fill(); };
  x.globalCompositeOperation = 'screen';
  disc(fx, fy, D * 0.32 * k, [[0, 'rgba(255,225,190,0.3)'], [1, 'rgba(255,200,150,0)']]);
  disc(fx, fy, D * 0.09 * k, [[0, 'rgba(255,255,255,1)'], [0.12, 'rgba(255,250,235,0.95)'], [0.4, 'rgba(255,205,140,0.35)'], [1, 'rgba(255,170,90,0)']]);
  if (kind === 'movie') { // a long horizontal streak
    x.save(); x.translate(fx, fy); x.scale(14, 1); disc(0, 0, D * 0.05 * k, [[0, 'rgba(170,205,255,0.85)'], [0.35, 'rgba(110,160,255,0.35)'], [1, 'rgba(80,120,255,0)']]); x.restore();
  } else { // thin rays
    const rays = kind === 'p105' ? 6 : 10; x.lineWidth = Math.max(1, D * 0.0012 * k);
    for (let i = 0; i < rays; i++) { const a = (i / rays) * Math.PI * 2 + 0.3; const L = D * (0.08 + 0.06 * ((i * 7) % 3)) * k; const g = x.createLinearGradient(fx, fy, fx + Math.cos(a) * L, fy + Math.sin(a) * L); g.addColorStop(0, 'rgba(255,245,225,0.7)'); g.addColorStop(1, 'rgba(255,230,200,0)'); x.strokeStyle = g; x.beginPath(); x.moveTo(fx, fy); x.lineTo(fx + Math.cos(a) * L, fy + Math.sin(a) * L); x.stroke(); }
  }
  if (kind === 'zoom') { // a faint rainbow ring
    const rr = D * 0.075 * k; const g = x.createRadialGradient(fx, fy, rr * 0.86, fx, fy, rr * 1.08); g.addColorStop(0, 'rgba(255,80,80,0)'); g.addColorStop(0.35, 'rgba(255,150,60,0.22)'); g.addColorStop(0.6, 'rgba(90,255,140,0.18)'); g.addColorStop(0.85, 'rgba(90,140,255,0.2)'); g.addColorStop(1, 'rgba(120,90,255,0)');
    x.fillStyle = g; x.beginPath(); x.arc(fx, fy, rr * 1.1, 0, Math.PI * 2); x.fill();
  }
  // Ghosts along the line through the middle of the picture.
  const mx = w / 2, my = h / 2; const ghosts = kind === 'p105' ? [[0.7, 0.02], [1.3, 0.035], [1.9, 0.05]] : [[0.45, 0.018], [0.75, 0.032], [1.15, 0.06], [1.4, 0.022], [1.75, 0.085], [2.05, 0.04]];
  const tints = ['255,170,90', '120,255,150', '120,170,255', '220,120,255', '255,220,120', '140,220,255'];
  ghosts.forEach(([t, s], i) => { const gx = fx + (mx - fx) * t, gy = fy + (my - fy) * t; disc(gx, gy, D * s * k, [[0, `rgba(${tints[i % 6]},0.2)`], [0.7, `rgba(${tints[i % 6]},0.12)`], [1, `rgba(${tints[i % 6]},0)`]]); });
  x.globalCompositeOperation = 'source-over';
  return out;
}

/* ---------- Other ---------- */

function minMax(src, p, isMax) {
  const img = read(src); const { width: w, height: h, data: d } = img; const n = w * h; const r = Math.max(1, Math.round(p.radius ?? 2));
  for (let c = 0; c < 3; c++) { const a = new Float32Array(n); for (let i = 0; i < n; i++) a[i] = d[i * 4 + c]; const m = rankFilter(a, w, h, r, isMax); for (let i = 0; i < n; i++) d[i * 4 + c] = m[i]; }
  return fromData(img);
}
function custom(src, p) {
  const k = String(p.kernel ?? '').split(/[\s,;]+/).filter(Boolean).map(Number); if (!(k.length === 9 || k.length === 25) || k.some((v) => !Number.isFinite(v))) return copyOf(src);
  const s = k.length === 9 ? 1 : 2; const sum = k.reduce((a, b) => a + b, 0); const div = p.scale > 0 ? p.scale : sum || 1; const add = p.offset ?? 0;
  const img = read(src); const { width: w, height: h, data: d } = img; const out = new ImageData(w, h); const o = out.data; const S = 2 * s + 1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let r = 0, g = 0, b = 0; for (let ky = -s; ky <= s; ky++) for (let kx = -s; kx <= s; kx++) { const kv = k[(ky + s) * S + kx + s]; if (!kv) continue; const j = (clampi(y + ky, 0, h - 1) * w + clampi(x + kx, 0, w - 1)) * 4; r += d[j] * kv; g += d[j + 1] * kv; b += d[j + 2] * kv; }
    const j = (y * w + x) * 4; o[j] = r / div + add; o[j + 1] = g / div + add; o[j + 2] = b / div + add; o[j + 3] = d[j + 3];
  }
  return fromData(out);
}

/* ---------- Photo fixes ---------- */

/** Dehaze with the dark channel prior (He, Sun & Tang): estimates how much haze each spot has and takes it out. */
function dehaze(src, p) {
  const img = read(src); const { width: w, height: h, data: d } = img; const n = w * h; const amt = clampi((p.amount ?? 50) / 100, -1, 1); if (!amt) return fromData(img);
  const patch = Math.max(2, Math.round(Math.min(w, h) / 90));
  const dark0 = new Float32Array(n); for (let i = 0; i < n; i++) dark0[i] = Math.min(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]) / 255;
  const dc = rankFilter(dark0, w, h, patch, false);
  // The haze color: the average of the haziest 0.1% of the picture.
  const hist = new Uint32Array(1024); for (let i = 0; i < n; i++) hist[Math.min(1023, (dc[i] * 1023) | 0)]++;
  let need = Math.max(1, Math.round(n * 0.001)), cut = 1023; while (cut > 0 && need > hist[cut]) { need -= hist[cut]; cut--; }
  const A = [0, 0, 0]; let cnt = 0; for (let i = 0; i < n; i++) if (((dc[i] * 1023) | 0) >= cut) { A[0] += d[i * 4]; A[1] += d[i * 4 + 1]; A[2] += d[i * 4 + 2]; cnt++; }
  for (let c = 0; c < 3; c++) A[c] = clampi(A[c] / Math.max(1, cnt) / 255, 0.05, 1);
  const norm = new Float32Array(n); for (let i = 0; i < n; i++) norm[i] = Math.min(d[i * 4] / 255 / A[0], d[i * 4 + 1] / 255 / A[1], d[i * 4 + 2] / 255 / A[2]);
  const dn = rankFilter(norm, w, h, patch, false); const t = new Float32Array(n); for (let i = 0; i < n; i++) t[i] = 1 - 0.95 * dn[i];
  const tr = guided(channel(d, n, 'l'), t, w, h, patch * 4, 1e-3);
  for (let i = 0; i < n; i++) {
    const ti = clampi(tr[i], 0, 1); const j = i * 4;
    if (amt > 0) { const tt = Math.max(0.12, 1 - amt * (1 - ti)); for (let c = 0; c < 3; c++) d[j + c] = ((d[j + c] / 255 - A[c]) / tt + A[c]) * 255; }
    else { const k = -amt * 0.75 * (0.35 + 0.65 * (1 - ti)); for (let c = 0; c < 3; c++) d[j + c] = d[j + c] * (1 - k) + A[c] * 255 * k; }
  }
  return fromData(img);
}

/* ---------- Entry point ---------- */

/** Run one of this module's filters, or return null when the id is not one of them. */
export function runMoreFilter(canvas, id, p = {}) {
  const w = canvas.width, h = canvas.height;
  switch (id) {
    case 'blur': return blurCanvas(canvas, p.radius ?? 6);
    case 'boxblur': return fromData(boxRGBA(read(canvas), p.radius ?? 8));
    case 'surface': {
      const img = read(canvas); const d = img.data; const n = w * h; const r = Math.max(1, Math.round(p.radius ?? 6)); const eps = (((p.threshold ?? 15) / 255) ** 2) * 1.5;
      for (let c = 0; c < 3; c++) { const a = channel(d, n, c); const q = guided(a, a, w, h, r, eps); for (let i = 0; i < n; i++) d[i * 4 + c] = q[i] * 255; }
      return fromData(img);
    }
    case 'lensblur': return lensBlur(canvas, p);
    case 'motion': return motionBlur(canvas, p);
    case 'spin': return spinBlur(canvas, p);
    case 'tiltshift': return tiltShift(canvas, p);
    case 'irisblur': return irisBlur(canvas, p);
    case 'smartsharpen': return smartSharpen(canvas, p);
    case 'pinch': return pinch(canvas, p);
    case 'twirl': return twirl(canvas, p);
    case 'spherize': return spherize(canvas, p);
    case 'wave': return wave(canvas, p);
    case 'ripple': return ripple(canvas, p);
    case 'polar': return polar(canvas, p);
    case 'offset': return offset(canvas, p);
    case 'lenscorr': return lensCorrection(canvas, p);
    case 'glowedges': return glowingEdges(canvas, p);
    case 'contour': return contour(canvas, p);
    case 'solarize': return solarize(canvas, p);
    case 'wind': return wind(canvas, p);
    case 'diffuse': return diffuse(canvas, p);
    case 'tiles': return tiles(canvas, p);
    case 'crystallize': return crystallize(canvas, p);
    case 'pointillize': return pointillize(canvas, p);
    case 'colorhalftone': return colorHalftone(canvas, p);
    case 'clouds': return cloudsCanvas(w, h, p);
    case 'diffclouds': { const out = copyOf(canvas); const x = out.getContext('2d'); x.globalCompositeOperation = 'difference'; x.drawImage(cloudsCanvas(w, h, p), 0, 0); x.globalCompositeOperation = 'destination-in'; x.drawImage(canvas, 0, 0); x.globalCompositeOperation = 'source-over'; return out; }
    case 'lensflare': return lensFlare(canvas, p);
    case 'minimum': return minMax(canvas, p, false);
    case 'maximum': return minMax(canvas, p, true);
    case 'custom': return custom(canvas, p);
    case 'dehaze': return dehaze(canvas, p);
    default: return null;
  }
}
