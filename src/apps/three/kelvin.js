// Color temperature: the color of light from a lamp, a flame or the sky, by its temperature in kelvin.
import * as THREE from 'three';

/** The color of light at a color temperature (kelvin), like a lamp or the sky: warm below 4000 K, white near 6500 K, blue above.
 *  Follows the black-body curve (Kim et al. fit of the Planckian locus), converted to linear sRGB with its brightest channel at 1. */
export function kelvinColor(kelvin) {
  const T = THREE.MathUtils.clamp(+kelvin || 6500, 1000, 25000);
  const x = T <= 4000 ? -0.2661239e9 / T ** 3 - 0.2343589e6 / T ** 2 + 0.8776956e3 / T + 0.17991 : -3.0258469e9 / T ** 3 + 2.1070379e6 / T ** 2 + 0.2226347e3 / T + 0.24039;
  const y = T <= 2222 ? -1.1063814 * x ** 3 - 1.3481102 * x ** 2 + 2.18555832 * x - 0.20219683 : T <= 4000 ? -0.9549476 * x ** 3 - 1.37418593 * x ** 2 + 2.09137015 * x - 0.16748867 : 3.081758 * x ** 3 - 5.8733867 * x ** 2 + 3.75112997 * x - 0.37001483;
  const X = x / y, Z = (1 - x - y) / y; // Y = 1
  let r = 3.2404542 * X - 1.5371385 - 0.4985314 * Z, g = -0.969266 * X + 1.8760108 + 0.041556 * Z, b = 0.0556434 * X - 0.2040259 + 1.0572252 * Z;
  r = Math.max(0, r); g = Math.max(0, g); b = Math.max(0, b); const m = Math.max(r, g, b) || 1;
  return new THREE.Color().setRGB(r / m, g / m, b / m, THREE.LinearSRGBColorSpace);
}
/** Familiar light sources by their color temperature. */
export const KELVIN_PRESETS = [[1900, 'Candle flame'], [2700, 'Household bulb'], [3200, 'Film tungsten lamp'], [4100, 'Moonlight'], [5600, 'Daylight lamp'], [6500, 'Overcast sky'], [9000, 'Blue shade']];
