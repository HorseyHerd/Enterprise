// Enterprise Diagrams: themes and colors. A theme decides how every shape, line and label looks. Colors are
// chosen by name (blue, green and so on), so switching themes keeps what the colors mean while changing the look.
// Pure module (no DOM).
import { shapeOf } from './shapes.js';

export const TONES = [['gray', 'Gray', '#6b7280'], ['red', 'Red', '#ef4444'], ['orange', 'Orange', '#f97316'], ['yellow', 'Yellow', '#eab308'], ['green', 'Green', '#22c55e'], ['teal', 'Teal', '#14b8a6'], ['blue', 'Blue', '#3b82f6'], ['purple', 'Purple', '#8b5cf6'], ['pink', 'Pink', '#ec4899']];
const BASE = Object.fromEntries(TONES.map(([k, , c]) => [k, c]));
export const toneColor = (t) => BASE[t] || null;
/** Branch colors for mind maps, in order. */
export const BRANCH_TONES = ['blue', 'green', 'orange', 'purple', 'pink', 'teal', 'red', 'yellow'];

/* ---------------- Color math ---------------- */
export function hexToRgb(hex) {
  let s = String(hex || '#000').replace('#', ''); if (s.length === 3) s = s.split('').map((c) => c + c).join('');
  const n = parseInt(s.slice(0, 6), 16) || 0; return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}
export const rgbToHex = (r, g, b) => '#' + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
/** t = 0 gives a, t = 1 gives b. */
export function mix(a, b, t) { const x = hexToRgb(a), y = hexToRgb(b); return rgbToHex(x.r + (y.r - x.r) * t, x.g + (y.g - x.g) * t, x.b + (y.b - x.b) * t); }
export function luminance(hex) { const { r, g, b } = hexToRgb(hex); const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); }
export const readableOn = (bg, dark = '#111827', light = '#ffffff') => (luminance(bg) > 0.42 ? dark : light);
export const isHex = (c) => /^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(String(c || ''));

/* ---------------- Themes ---------------- */
function theme(o) {
  const T = { dark: false, font: 'Inter', size: 14, sw: 1.6, lineW: 1.6, shadow: false, sketch: false, accent: 'blue', r: 0, ...o };
  T.labelBg = T.labelBg || T.bg;
  T.tone = T.tone || ((t) => { const c = BASE[t]; return { fill: mix(c, T.bg, 0.86), stroke: mix(c, '#000000', 0.08), text: T.text }; });
  T.strong = T.strong || ((t) => { const c = BASE[t]; return { fill: c, stroke: mix(c, '#000000', 0.18), text: readableOn(c) }; });
  T.sticky = T.sticky || ((t) => { const c = BASE[t] || BASE.yellow; return { fill: mix(c, '#ffffff', 0.6), text: '#1f2937' }; });
  T.area = T.area || ((t) => { const c = BASE[t] || T.stroke; return { fill: mix(c, T.bg, t ? 0.93 : 0.965), stroke: mix(c, T.bg, t ? 0.3 : 0.55), text: T.text, head: mix(c, T.bg, t ? 0.82 : 0.9) }; });
  return T;
}
export const THEMES = [
  theme({ id: 'clean', name: 'Clean', bg: '#ffffff', grid: '#e6e8ec', stroke: '#2b3340', text: '#1a1f29', muted: '#6b7280', line: '#4b5563', fill: '#ffffff' }),
  theme({ id: 'soft', name: 'Soft', bg: '#f6f7fb', grid: '#e2e5ee', stroke: '#c3cad6', text: '#1e293b', muted: '#64748b', line: '#64748b', fill: '#ffffff', sw: 1.3, shadow: true,
    tone: (t) => { const c = BASE[t]; return { fill: mix(c, '#ffffff', 0.8), stroke: mix(c, '#ffffff', 0.4), text: mix(c, '#000000', 0.6) }; } }),
  theme({ id: 'bold', name: 'Bold', bg: '#ffffff', grid: '#eceef2', stroke: '#111827', text: '#111827', muted: '#4b5563', line: '#111827', fill: '#ffffff', sw: 2.4, lineW: 2.2,
    tone: (t) => { const c = BASE[t]; return { fill: c, stroke: mix(c, '#000000', 0.3), text: readableOn(c) }; } }),
  theme({ id: 'dark', name: 'Dark', dark: true, bg: '#16181d', grid: '#252930', stroke: '#5b6577', text: '#e8ebf0', muted: '#9aa3b1', line: '#8b95a7', fill: '#23262d', sw: 1.5,
    tone: (t) => { const c = BASE[t]; return { fill: mix(c, '#16181d', 0.72), stroke: mix(c, '#ffffff', 0.12), text: '#f3f4f6' }; },
    sticky: (t) => { const c = BASE[t] || BASE.yellow; return { fill: mix(c, '#ffffff', 0.55), text: '#1f2937' }; } }),
  theme({ id: 'blueprint', name: 'Blueprint', dark: true, bg: '#0f3a6b', grid: '#1d4f8a', stroke: '#e3eeff', text: '#f4f8ff', muted: '#b6cbe8', line: '#cfe0ff', fill: '#11427a', font: 'JetBrains Mono', size: 13, sw: 1.4,
    tone: (t) => { const c = BASE[t]; return { fill: mix(c, '#0f3a6b', 0.72), stroke: mix(c, '#ffffff', 0.5), text: '#f4f8ff' }; },
    sticky: (t) => { const c = BASE[t] || BASE.yellow; return { fill: mix(c, '#ffffff', 0.45), text: '#0f2340' }; } }),
  theme({ id: 'sketch', name: 'Sketch', bg: '#fffdf7', grid: '#eee8da', stroke: '#2f2f2f', text: '#262626', muted: '#5f5f5f', line: '#2f2f2f', fill: '#ffffff', font: 'Caveat', size: 21, sw: 1.7, lineW: 1.7, sketch: true,
    tone: (t) => { const c = BASE[t]; return { fill: mix(c, '#ffffff', 0.68), stroke: '#2f2f2f', text: '#262626' }; } }),
  theme({ id: 'mono', name: 'Black and white', bg: '#ffffff', grid: '#ebebeb', stroke: '#1c1c1c', text: '#111111', muted: '#555555', line: '#1c1c1c', fill: '#ffffff', font: 'Space Grotesk', sw: 1.5,
    tone: () => ({ fill: '#eeeeee', stroke: '#1c1c1c', text: '#111111' }), strong: () => ({ fill: '#1c1c1c', stroke: '#000000', text: '#ffffff' }), sticky: () => ({ fill: '#f1f1f1', text: '#111111' }),
    area: () => ({ fill: '#fafafa', stroke: '#9a9a9a', text: '#111111', head: '#efefef' }) }),
];
export const themeById = (id) => THEMES.find((t) => t.id === id) || THEMES[0];

/* ---------------- How a node looks ----------------
   x: { depth, branch } for mind maps and org charts. Returns the colors and text settings to draw it with. */
export function styleOf(n, T, x = {}) {
  const S = shapeOf(n), d = S.defaults || {}, role = S.role;
  const depth = x.depth ?? (n.parent ? 1 : 0);
  let tone = n.tone !== undefined ? n.tone : d.tone !== undefined ? d.tone : null;
  if (role === 'mind' && n.tone === undefined) tone = depth === 0 ? (n.tone ?? T.accent) : x.branch || T.accent;
  const strong = n.strong ?? d.strong ?? (role === 'mind' && depth === 0);
  let fill = T.fill, stroke = T.stroke, text = T.text, ink;
  if (role === 'sticky') { const c = T.sticky(tone || 'yellow'); fill = c.fill; stroke = 'none'; text = c.text; }
  else if (role === 'container') { const c = T.area(tone); fill = c.fill; stroke = c.stroke; text = c.text; }
  else if (tone && strong) { const c = T.strong(tone); fill = c.fill; stroke = c.stroke; text = c.text; }
  else if (tone) { const c = T.tone(tone); fill = c.fill; stroke = c.stroke; text = c.text; }
  else if (strong) { const c = T.strong(T.accent); fill = c.fill; stroke = c.stroke; text = c.text; }
  ink = stroke === 'none' ? text : stroke;
  if (role === 'mind' && depth >= 2) { ink = tone ? (T.id === 'mono' ? T.stroke : BASE[tone]) : T.line; fill = 'none'; stroke = 'none'; text = T.text; }
  if (role === 'text' || S.fill === false) fill = 'none';
  if (role === 'text' || S.stroke === false) stroke = 'none';
  if (S.id === 'groupbox') fill = n.fill || 'none';
  if (n.ink ?? d.ink) { fill = ink; }
  if (isHex(n.fill)) fill = n.fill; else if (n.fill === 'none') fill = 'none';
  if (isHex(n.stroke)) { stroke = n.stroke; ink = n.stroke; } else if (n.stroke === 'none') stroke = 'none';
  if (isHex(n.color)) text = n.color;
  const base = T.size;
  let size = n.size ?? d.size ?? base;
  if (n.size == null && d.size == null) {
    if (role === 'mind') size = depth === 0 ? base + 6 : depth === 1 ? base + 1 : base - 1;
    else if (role === 'sticky') size = base + 2;
    else if (role === 'icon' || role === 'actor' || S.id === 'dot' || S.id === 'target') size = base - 1;
  }
  const bold = n.bold ?? d.bold ?? (role === 'mind' && depth <= 1);
  return {
    fill, stroke, ink, text, tone,
    sw: n.sw ?? (role === 'container' ? Math.min(T.sw, 1.4) : T.sw),
    dash: n.dash ?? d.dash ?? 'solid',
    font: n.font || T.font, size, bold, italic: !!(n.italic ?? d.italic),
    align: n.align ?? d.align ?? 'center', valign: n.valign ?? d.valign ?? 'middle',
    shadow: !!(n.shadow ?? d.shadow ?? (role === 'sticky' || (T.shadow && role !== 'text' && role !== 'container' && fill !== 'none'))),
    opacity: n.opacity ?? 1, muted: d.muted ? T.muted : null,
  };
}

/** How a connector looks. */
export function connStyleOf(c, T) {
  const stroke = isHex(c.stroke) ? c.stroke : c.tone ? (T.id === 'mono' ? T.line : BASE[c.tone]) : T.line;
  return { stroke, sw: c.sw ?? T.lineW, dash: c.dash || 'solid', text: isHex(c.color) ? c.color : T.text, size: c.size ?? Math.max(10, T.size - 2), font: T.font };
}
export const DASH = { solid: null, dash: (sw) => `${sw * 4} ${sw * 3}`, dot: (sw) => `${Math.max(0.5, sw * 0.2)} ${sw * 2.6}`, long: (sw) => `${sw * 8} ${sw * 4}` };
