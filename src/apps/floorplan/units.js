// Enterprise Floor Plan: lengths. Everything is kept in centimetres; these turn lengths into the text people
// read (metres and centimetres, or feet and inches) and read what they type back. Pure module (no DOM).

export const CM_PER_IN = 2.54;
export const CM_PER_FT = 30.48;

/** Metric everywhere except the few places that build in feet and inches. */
export function defaultUnits(lang = (typeof navigator !== 'undefined' && navigator.language) || 'en-GB') {
  return /^(en-us|en-lr|my)\b/i.test(lang) ? 'imperial' : 'metric';
}

const trim0 = (s) => s.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
const FRACTIONS = { 0.125: '⅛', 0.25: '¼', 0.375: '⅜', 0.5: '½', 0.625: '⅝', 0.75: '¾', 0.875: '⅞' };

/** Inches with a fraction sign: 8.5 → "8½". */
function inchText(v, step) {
  const r = Math.round(v / step) * step; const whole = Math.floor(r + 1e-9); const frac = Math.round((r - whole) * 1000) / 1000;
  return `${whole || !frac ? whole : ''}${frac ? FRACTIONS[frac] || trim0(frac.toFixed(3)).slice(1) : ''}`;
}

/**
 * A length as text. Metric: "85 cm" under a metre, "3.45 m" from a metre. Imperial: 11′ 6½″.
 * opts.precise shows one more step (1 mm or ⅛ inch); opts.plain leaves out the unit marks for tight spots.
 */
export function fmtLen(cm, units = 'metric', { precise = false } = {}) {
  if (!Number.isFinite(cm)) return '';
  const neg = cm < 0 ? '−' : ''; cm = Math.abs(cm);
  if (units === 'imperial') {
    const step = precise ? 0.125 : 0.5;
    let totalIn = Math.round(cm / CM_PER_IN / step) * step; let ft = Math.floor(totalIn / 12 + 1e-9); let inch = totalIn - ft * 12;
    if (inch >= 12 - 1e-9) { ft++; inch = 0; }
    if (!ft) return `${neg}${inchText(inch, step)}″`;
    return `${neg}${ft}′ ${inchText(inch, step)}″`;
  }
  if (cm < 100) return `${neg}${trim0(cm.toFixed(precise ? 1 : 0))} cm`;
  // millimetres only when there are any: 2.60 m, but 2.605 m
  return `${neg}${(cm / 100).toFixed(precise && Math.abs(cm - Math.round(cm)) > 0.05 ? 3 : 2)} m`;
}

/** An area (given in square centimetres) as text: "12.4 m²" or "133 sq ft". */
export function fmtArea(cm2, units = 'metric') {
  if (!Number.isFinite(cm2)) return '';
  if (units === 'imperial') { const sf = cm2 / (CM_PER_FT * CM_PER_FT); return `${sf >= 100 ? Math.round(sf).toLocaleString('en-US') : trim0(sf.toFixed(1))} sq ft`; }
  const m2 = cm2 / 10000; return `${m2 >= 100 ? Math.round(m2).toLocaleString() : trim0(m2.toFixed(1))} m²`;
}

/** A short size for room labels: "3.40 × 3.65 m" or "11′ 2″ × 12′". */
export function fmtSize(w, d, units = 'metric') {
  if (units === 'imperial') return `${fmtLen(w, units)} × ${fmtLen(d, units)}`.replace(/ 0″/g, '');
  return `${(w / 100).toFixed(2)} × ${(d / 100).toFixed(2)} m`;
}

const UNIT_CM = { mm: 0.1, cm: 1, m: 100, km: 100000, in: CM_PER_IN, inch: CM_PER_IN, inches: CM_PER_IN, '"': CM_PER_IN, '″': CM_PER_IN, ft: CM_PER_FT, foot: CM_PER_FT, feet: CM_PER_FT, "'": CM_PER_FT, '′': CM_PER_FT, yd: 91.44, yard: 91.44, yards: 91.44 };

/**
 * Reads a typed length. Understands "3.5m", "3,5 m", "350cm", "3500 mm", "11'6\"", "11 ft 6 in", "11.5ft",
 * "6 1/2 in" and plain numbers. A plain number is read in `plain` units: 'm' or 'cm' for metric fields,
 * 'ft' or 'in' for imperial ones (the caller knows which suits the field). Returns null when it can't read it.
 */
export function parseLen(text, units = 'metric', { plain } = {}) {
  if (typeof text === 'number') text = String(text);
  let s = String(text || '').trim().toLowerCase().replace(/[’`]/g, "'").replace(/[”“]/g, '"').replace(/−/g, '-');
  if (!s) return null;
  // decimal commas ("3,5 m"), but not thousands ("1,200 cm" stays 1200)
  s = s.replace(/(\d),(\d{1,2})(?!\d)/g, '$1.$2').replace(/(\d),(\d{3})(?!\d)/g, '$1$2');
  // fractions: "8½", "6 1/2" and a lone "1/2" become one number
  const UF = { '½': 0.5, '¼': 0.25, '¾': 0.75, '⅛': 0.125, '⅜': 0.375, '⅝': 0.625, '⅞': 0.875 };
  s = s.replace(/(\d+)\s*([½¼¾⅛⅜⅝⅞])/g, (m, a, f) => String(+a + UF[f])).replace(/[½¼¾⅛⅜⅝⅞]/g, (f) => ' ' + UF[f] + ' ');
  s = s.replace(/(\d+)\s+(\d+)\s*\/\s*(\d+)/g, (m, a, b, c) => (+c ? String(+a + +b / +c) : m)).replace(/(\d+)\s*\/\s*(\d+)/g, (m, a, b) => (+b ? String(+a / +b) : m));
  const parts = []; const re = /(-?\d*\.?\d+(?:e-?\d+)?)\s*(mm|cm|km|m|inches|inch|in|feet|foot|ft|yards|yard|yd|'|"|′|″)?/g; let m; let rest = s;
  while ((m = re.exec(s))) { parts.push([+m[1], m[2] || '']); rest = rest.replace(m[0], ' '); }
  if (!parts.length || /[a-z]/.test(rest.replace(/\band\b/g, ''))) return null;
  const plainUnit = plain || (units === 'imperial' ? 'ft' : 'm');
  let cm = 0; let lastUnit = ''; let lastBare = false;
  for (let i = 0; i < parts.length; i++) {
    const [v, u] = parts[i];
    if (!Number.isFinite(v)) return null;
    let unit = u;
    if (!unit) {
      if (lastBare) return null; // "2 3" or "2 by 3" is not one length
      // "11' 6" or "11 ft 6": a bare number after feet is inches; a bare fraction after inches adds to them
      if (lastUnit === 'ft' || lastUnit === "'" || lastUnit === '′' || lastUnit === 'feet' || lastUnit === 'foot') unit = 'in';
      else if (lastUnit && UNIT_CM[lastUnit] === CM_PER_IN) unit = 'in';
      else if (lastUnit === 'm') unit = 'cm'; // "3 m 40"
      else unit = plainUnit;
    }
    const k = UNIT_CM[unit]; if (!k) return null;
    cm += v * k; lastBare = !u; lastUnit = unit;
  }
  return Math.round(cm * 1000) / 1000;
}

/** Steps a drawn point can snap to, finest first: centimetres, or inches. The editor picks one by zoom. */
export const snapSteps = (units) => (units === 'imperial' ? [1, 3, 6, 12, 24, 60].map((x) => x * CM_PER_IN) : [1, 5, 10, 25, 50, 100]);
/** The grid drawn on the plan: lines every metre (or foot), with finer lines between when zoomed in. */
export const gridMajor = (units) => (units === 'imperial' ? CM_PER_FT : 100);
export const gridMinor = (units) => (units === 'imperial' ? CM_PER_IN * 6 : 10);
