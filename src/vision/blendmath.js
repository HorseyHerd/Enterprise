// Math for the blend modes the canvas does not have (linear burn, vivid light, hard mix, subtract, divide…),
// shared by Enterprise Photo's layer compositor and its adjustment layers. GLSL and CPU versions match.
export const EXTRA_BLEND_INDEX = { dissolve: 0, 'linear-burn': 1, 'darker-color': 2, 'linear-dodge': 3, 'lighter-color': 4, 'vivid-light': 5, 'linear-light': 6, 'pin-light': 7, 'hard-mix': 8, subtract: 9, divide: 10 };
export const EXTRA_BLEND_GLSL = `
float lumX(vec3 c) { return dot(c, vec3(0.3, 0.59, 0.11)); }
float vividX(float b, float s) {
  if (s <= 0.5) { float s2 = 2.0 * s; return s2 <= 0.0 ? (b >= 1.0 ? 1.0 : 0.0) : 1.0 - min(1.0, (1.0 - b) / s2); }
  float s2 = 2.0 * (s - 0.5); return s2 >= 1.0 ? (b <= 0.0 ? 0.0 : 1.0) : min(1.0, b / (1.0 - s2));
}
vec3 blendX(int m, vec3 b, vec3 s) {
  if (m == 1) return max(b + s - 1.0, 0.0);
  if (m == 2) return lumX(s) < lumX(b) ? s : b;
  if (m == 3) return min(b + s, 1.0);
  if (m == 4) return lumX(s) > lumX(b) ? s : b;
  if (m == 5) return vec3(vividX(b.r, s.r), vividX(b.g, s.g), vividX(b.b, s.b));
  if (m == 6) return clamp(b + 2.0 * s - 1.0, 0.0, 1.0);
  if (m == 7) return mix(min(b, 2.0 * s), max(b, 2.0 * s - 1.0), step(0.5, s));
  if (m == 8) return step(1.0, b + s + 1e-4);
  if (m == 9) return max(b - s, 0.0);
  if (m == 10) { vec3 r; for (int i = 0; i < 3; i++) r[i] = s[i] <= 0.0 ? (b[i] > 0.0 ? 1.0 : 0.0) : min(1.0, b[i] / s[i]); return r; }
  return s;
}`;

const lumX = (r, g, b) => 0.3 * r + 0.59 * g + 0.11 * b;
const vividX = (b, s) => {
  if (s <= 0.5) { const s2 = 2 * s; return s2 <= 0 ? (b >= 1 ? 1 : 0) : 1 - Math.min(1, (1 - b) / s2); }
  const s2 = 2 * (s - 0.5); return s2 >= 1 ? (b <= 0 ? 0 : 1) : Math.min(1, b / (1 - s2));
};
/** One pixel of the extra modes (b, s: [r, g, b] in 0..1) for mode index m (EXTRA_BLEND_INDEX). */
export function blendXPixel(m, b, s) {
  switch (m) {
    case 1: return b.map((v, i) => Math.max(v + s[i] - 1, 0));
    case 2: return lumX(...s) < lumX(...b) ? s : b;
    case 3: return b.map((v, i) => Math.min(v + s[i], 1));
    case 4: return lumX(...s) > lumX(...b) ? s : b;
    case 5: return b.map((v, i) => vividX(v, s[i]));
    case 6: return b.map((v, i) => Math.min(1, Math.max(0, v + 2 * s[i] - 1)));
    case 7: return b.map((v, i) => (s[i] < 0.5 ? Math.min(v, 2 * s[i]) : Math.max(v, 2 * s[i] - 1)));
    case 8: return b.map((v, i) => (v + s[i] + 1e-4 >= 1 ? 1 : 0));
    case 9: return b.map((v, i) => Math.max(v - s[i], 0));
    case 10: return b.map((v, i) => (s[i] <= 0 ? (v > 0 ? 1 : 0) : Math.min(1, v / s[i])));
    default: return s;
  }
}
