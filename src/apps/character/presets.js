// Enterprise Character: ready-made starting points (everyday people, film roles, fantasy folk), a maker of
// random people, and named spots on the body for scars. A preset only lists what differs from the defaults;
// everything stays adjustable with the sliders afterwards.
import { SKIN_TONES, HAIR_COLORS, EYE_COLORS, FABRIC_COLORS, HAIR_STYLES, TOPS, BOTTOMS, SHOES, HUMAN_PARAMS, HUMAN_DEFAULTS } from './params.js';
import { typicalHeight } from './human.js';

const P = (id, label, group, params, extra = {}) => ({ id, label, group, kind: 'human', params, ...extra });

export const PRESET_GROUPS = [['people', 'Everyday people'], ['roles', 'Film roles'], ['fantasy', 'Fantasy'], ['animals', 'Animals']];

export const HUMAN_PRESETS = [
  P('woman', 'Woman', 'people', { sex: 12, age: 30, height: 165, weight: 32, muscle: 30, bust: 45, hairStyle: 'shoulder', hairLength: 45, hairColor: '#4b3222', skinColor: '#d49c74', lipstick: 15, top: 'tshirt', topColor: '#9d174d', bottom: 'jeans' }),
  P('man', 'Man', 'people', { sex: 88, age: 32, height: 178, weight: 38, muscle: 45, hairStyle: 'side', hairColor: '#2a1e17', skinColor: '#c78a60', beard: 'stubble', top: 'tshirt', topColor: '#1f2937', bottom: 'jeans' }),
  P('girl', 'Girl', 'people', { sex: 15, age: 8, height: 128, weight: 28, hairStyle: 'pigtails', hairLength: 40, hairColor: '#9c7a4f', skinColor: '#ebc19f', freckles: 40, top: 'tshirt', topColor: '#f59e0b', bottom: 'shorts', shoeColor: '#dc2626' }),
  P('boy', 'Boy', 'people', { sex: 85, age: 9, height: 133, weight: 30, hairStyle: 'crop', hairColor: '#4b3222', skinColor: '#9e6340', top: 'tshirt', topColor: '#16a34a', bottom: 'shorts', bottomColor: '#1f2937' }),
  P('teen', 'Teenager', 'people', { sex: 70, age: 16, height: 172, weight: 25, muscle: 30, hairStyle: 'curlytop', hairCurl: 70, hairColor: '#141110', skinColor: '#875234', top: 'hoodie', topColor: '#64748b', bottom: 'jeans' }),
  P('curly', 'Curly hair', 'people', { sex: 15, age: 27, height: 168, weight: 35, bust: 40, skinColor: '#6e3f26', hairStyle: 'afro', hairCurl: 95, hairVolume: 60, hairColor: '#141110', lipstick: 25, lipstickColor: '#7a2333', top: 'longsleeve', topColor: '#f59e0b', bottom: 'jeans' }),
  P('grandma', 'Grandmother', 'people', { sex: 10, age: 74, height: 158, weight: 48, muscle: 20, bust: 40, posture: 30, hairStyle: 'bun', hairColor: '#9a9895', hairGray: 90, skinColor: '#f1cbb1', wrinkles: 30, ageSpots: 30, top: 'sweater', topColor: '#7c3aed', bottom: 'skirt', bottomColor: '#3f3f46', skirtLength: 75, shoes: 'dress', shoeColor: '#3f3f46' }),
  P('grandpa', 'Grandfather', 'people', { sex: 90, age: 78, height: 172, weight: 45, muscle: 25, posture: 35, hairStyle: 'crop', hairlineHeight: 75, hairColor: '#9a9895', hairGray: 95, beard: 'mustache', beardLength: 40, skinColor: '#e2b190', wrinkles: 30, ageSpots: 40, top: 'shirt', topColor: '#f8fafc', bottom: 'pants', bottomColor: '#64748b', shoes: 'dress', shoeColor: '#3a2a1f' }),
  P('athlete', 'Athlete', 'people', { sex: 78, age: 26, height: 186, weight: 22, muscle: 88, hairStyle: 'buzz', hairColor: '#141110', skinColor: '#57301d', top: 'tank', topColor: '#dc2626', bottom: 'shorts', bottomColor: '#f8fafc' }),
  P('bigtall', 'Big and tall', 'people', { sex: 88, age: 45, height: 192, weight: 82, muscle: 50, neckWidth: 125, hairStyle: 'crop', hairColor: '#74522f', beard: 'full', beardLength: 45, skinColor: '#e2b190', redness: 50, top: 'shirt', topPattern: 'checks', topColor: '#1e3a5f', topColor2: '#f8fafc', bottom: 'jeans', shoes: 'boots', shoeColor: '#5a3d26' }),

  P('hero', 'Action hero', 'roles', { sex: 94, age: 35, height: 186, weight: 28, muscle: 82, jawWidth: 115, jawShape: 60, chinWidth: 115, cheekbones: 112, hairStyle: 'crop', hairColor: '#2a1e17', beard: 'stubble', skinColor: '#c78a60', top: 'tshirt', topColor: '#3f3f46', bottom: 'jeans', shoes: 'boots', shoeColor: '#3a2a1f' }),
  P('heroine', 'Action heroine', 'roles', { sex: 14, age: 30, height: 173, weight: 22, muscle: 65, bust: 38, cheekbones: 115, hairStyle: 'ponytail', hairLength: 55, hairColor: '#141110', skinColor: '#b5774e', eyeliner: 35, top: 'tank', topColor: '#1f2937', bottom: 'pants', bottomColor: '#3f3f46', shoes: 'boots', shoeColor: '#1f1f1f' }),
  P('villain', 'Villain', 'roles', { sex: 90, age: 52, height: 184, weight: 22, cheeks: 72, cheekbones: 128, browsDown: 35, browRidge: 40, noseHump: 40, eyeDepth: 40, hairStyle: 'slick', hairColor: '#141110', hairGray: 25, beard: 'goatee', beardLength: 25, skinColor: '#ebc19f', top: 'shirt', topColor: '#141110', bottom: 'pants', bottomColor: '#141110', shoes: 'dress', shoeColor: '#0c0c0c' },
    { scars: [{ at: 'cheekL', type: 'cut', length: 7, age: 85 }] }),
  P('detective', 'Detective', 'roles', { sex: 85, age: 46, height: 180, weight: 40, hairStyle: 'side', hairColor: '#4b3222', hairGray: 30, beard: 'stubble', skinColor: '#d49c74', wrinkles: 20, top: 'shirt', topColor: '#a16207', bottom: 'pants', bottomColor: '#3a3127', shoes: 'dress', shoeColor: '#3a2a1f' }),
  P('scientist', 'Scientist', 'roles', { sex: 30, age: 55, height: 168, weight: 35, hairStyle: 'bob', hairColor: '#74522f', hairGray: 55, skinColor: '#e2b190', top: 'shirt', topColor: '#f8fafc', bottom: 'pants', bottomColor: '#1f2937', shoes: 'dress', shoeColor: '#1f1f1f' }),
  P('soldier', 'Soldier', 'roles', { sex: 86, age: 27, height: 181, weight: 30, muscle: 70, hairStyle: 'buzz', hairColor: '#2a1e17', skinColor: '#9e6340', top: 'tshirt', topPattern: 'camo', topColor: '#56603f', topColor2: '#2f3526', bottom: 'pants', bottomColor: '#4d5538', shoes: 'boots', shoeColor: '#2a241c' }),
  P('office', 'Office worker', 'roles', { sex: 28, age: 34, height: 167, weight: 33, bust: 40, hairStyle: 'bob', hairLength: 30, hairColor: '#2a1e17', skinColor: '#ebc19f', lipstick: 30, top: 'shirt', topColor: '#dbeafe', bottom: 'skirt', bottomColor: '#1f2937', skirtLength: 55, shoes: 'dress', shoeColor: '#141110' }),
  P('farmer', 'Farmer', 'roles', { sex: 82, age: 56, height: 177, weight: 50, muscle: 55, hairStyle: 'crop', hairColor: '#74522f', hairGray: 35, beard: 'short', skinColor: '#e2b190', redness: 65, freckles: 20, wrinkles: 25, top: 'shirt', topPattern: 'checks', topColor: '#b91c1c', topColor2: '#1f2937', bottom: 'jeans', shoes: 'boots', shoeColor: '#5a3d26' }),

  P('elf', 'Elf', 'fantasy', { sex: 30, age: 26, height: 184, weight: 12, muscle: 30, earPoint: 90, earSize: 118, earAngle: 20, faceLength: 108, cheekbones: 125, jawWidth: 88, eyeTilt: 40, eyeSize: 108, noseWidth: 85, hairStyle: 'long', hairLength: 80, hairColor: '#e8ddc2', hairCurl: 0, skinColor: '#f1cbb1', eyeColor: '#4f7a48', top: 'longsleeve', topColor: '#0f766e', bottom: 'leggings', bottomColor: '#3a3127', shoes: 'boots', shoeColor: '#5a3d26' }),
  P('dwarf', 'Dwarf', 'fantasy', { sex: 94, age: 62, height: 136, weight: 62, muscle: 78, headSize: 112, legLength: 88, armLength: 92, shoulders: 118, noseWidth: 125, noseTip: 125, browRidge: 60, hairStyle: 'long', hairLength: 45, hairColor: '#7e2f17', beard: 'full', beardLength: 95, skinColor: '#e2b190', redness: 60, top: 'sweater', topColor: '#a16207', bottom: 'pants', bottomColor: '#3a3127', shoes: 'boots', shoeColor: '#3a2a1f' }),
  P('orc', 'Orc', 'fantasy', { sex: 92, age: 35, height: 196, weight: 55, muscle: 92, skinColor: '#5d7a3a', redness: 0, tusks: 70, jawWidth: 126, jawShape: 70, chinWidth: 125, browRidge: 85, browsDown: 30, noseWidth: 132, noseBridge: -60, noseLength: 90, earPoint: 45, earSize: 110, hairStyle: 'mohawk', hairColor: '#141110', eyeColor: '#a8762a', top: 'tank', topColor: '#3a3127', bottom: 'pants', bottomColor: '#2a241c', shoes: 'boots', shoeColor: '#2a241c' }),
  P('goblin', 'Goblin', 'fantasy', { sex: 72, age: 30, height: 108, weight: 8, muscle: 25, headSize: 124, earSize: 140, earPoint: 100, earAngle: 85, noseLength: 125, noseTip: 125, noseTipAngle: -40, eyeSize: 115, mouthWidth: 120, skinColor: '#7a8f3a', redness: 0, eyeColor: '#d4b02a', hairStyle: 'bald', tusks: 15, top: 'tank', topColor: '#5a4a32', bottom: 'shorts', bottomColor: '#3a3127', shoes: 'barefoot' }),
  P('troll', 'Troll', 'fantasy', { sex: 82, age: 55, height: 226, weight: 80, muscle: 70, posture: 50, headSize: 92, skinColor: '#6f7a72', redness: 0, noseLength: 125, noseWidth: 140, noseTip: 135, browRidge: 100, tusks: 45, earSize: 125, hairStyle: 'locs', hairLength: 40, hairColor: '#3a3a2a', top: 'tank', topColor: '#4b3a26', bottom: 'shorts', bottomColor: '#3a2a1a', shoes: 'barefoot' }),
  P('vampire', 'Vampire', 'fantasy', { sex: 66, age: 32, height: 182, weight: 12, cheeks: 66, cheekbones: 132, earPoint: 28, skinColor: '#f2e6e0', redness: 5, eyeColor: '#9a1b1b', eyeGlow: 20, hairStyle: 'slick', hairColor: '#141110', lipColor: '#6e1b26', top: 'shirt', topColor: '#141110', bottom: 'pants', bottomColor: '#141110', shoes: 'dress', shoeColor: '#0c0c0c' }),
  P('zombie', 'Zombie', 'fantasy', { sex: 75, age: 40, height: 176, weight: 15, cheeks: 62, posture: 45, skinColor: '#8a9a7a', redness: 0, wrinkles: 60, moles: 0, eyeColor: '#c9c2a8', pupil: 22, hairStyle: 'crop', hairColor: '#4b3222', hairDensity: 45, lipColor: '#5a5a52', mouthOpen: 25, top: 'shirt', topColor: '#6b6f5a', bottom: 'pants', bottomColor: '#3a3a32', shoes: 'barefoot' },
    { scars: [{ at: 'forehead', type: 'stitched', length: 9, age: 10 }, { at: 'cheekR', type: 'cut', length: 6, age: 5 }, { at: 'forearmL', type: 'claw', length: 9, age: 15 }] }),
  P('alien', 'Alien', 'fantasy', { sex: 50, age: 30, height: 150, weight: 4, muscle: 15, headSize: 125, headWidth: 112, faceLength: 92, eyeSize: 130, eyeTilt: 45, earSize: 78, noseLength: 80, noseWidth: 76, noseBridge: -90, noseTip: 72, mouthWidth: 85, lipUpper: 60, lipLower: 60, chinWidth: 75, skinColor: '#8fb3c9', redness: 0, moles: 0, eyeColor: '#0a0a0a', pupil: 80, hairStyle: 'bald', lashLength: 0, browThick: 0, top: 'longsleeve', topColor: '#cbd5e1', bottom: 'leggings', bottomColor: '#cbd5e1', shoes: 'barefoot' }),
  P('demon', 'Demon', 'fantasy', { sex: 86, age: 35, height: 190, weight: 20, muscle: 75, skinColor: '#8c2a22', redness: 0, horns: 'curved', hornLength: 70, hornColor: '#1c1714', tail: 'thin', tailLength: 85, earPoint: 70, cheekbones: 125, browsDown: 30, eyeColor: '#ffcc33', eyeGlow: 60, hairStyle: 'slick', hairColor: '#141110', beard: 'goatee', top: 'tank', topColor: '#141110', bottom: 'pants', bottomColor: '#141110', shoes: 'boots', shoeColor: '#0c0c0c' }),
  P('faun', 'Faun', 'fantasy', { sex: 80, age: 28, height: 172, weight: 20, muscle: 45, horns: 'small', hornLength: 40, hornColor: '#5a4a3a', earPoint: 60, earSize: 115, tail: 'tuft', tailLength: 35, hairStyle: 'curlytop', hairCurl: 80, hairColor: '#4b3222', beard: 'short', beardLength: 20, skinColor: '#d49c74', top: 'tank', topColor: '#6b8f3a', bottom: 'shorts', bottomColor: '#5a3d26', shoes: 'barefoot' }),
];

export const presetById = (id, list = HUMAN_PRESETS) => list.find((p) => p.id === id) || null;

/* ---------- random people ---------- */
export function rng(seed = Date.now()) { let s = (seed >>> 0) || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
const pick = (r, a) => a[Math.floor(r() * a.length)];
const gauss = (r) => (r() + r() + r() - 1.5) / 1.5; // about -1..1, most near 0

/** A believable random person. Kinds: 'all' (everything), 'face' (only the face), 'colors' (only colors). */
export function randomHuman(base = HUMAN_DEFAULTS, what = 'all', seed) {
  const r = rng(seed ?? Math.floor(Math.random() * 2 ** 31)); const o = { ...base };
  const faceKeys = new Set(HUMAN_PARAMS.filter((q) => q.type === 'num' && FACE.has(q.k)).map((q) => q.k));
  if (what === 'all') {
    o.sex = r() < 0.5 ? Math.round(5 + r() * 25) : Math.round(70 + r() * 25);
    const ageRoll = r(); o.age = Math.round(ageRoll < 0.12 ? 4 + r() * 12 : ageRoll < 0.8 ? 18 + r() * 42 : 60 + r() * 30);
    o.height = Math.round(typicalHeight(o.age, o.sex / 100) * (1 + gauss(r) * 0.05));
    o.weight = Math.round(Math.max(0, Math.min(100, 35 + gauss(r) * 30))); o.muscle = Math.round(Math.max(0, Math.min(100, 40 + gauss(r) * 30)));
    o.bust = o.sex < 50 && o.age > 13 ? Math.round(25 + r() * 40) : 10;
    for (const k of ['shoulders', 'waist', 'hips', 'torsoLength', 'legLength', 'neckLength']) o[k] = Math.round(100 + gauss(r) * 8);
  }
  if (what === 'all' || what === 'face') {
    for (const q of HUMAN_PARAMS) {
      if (!faceKeys.has(q.k)) continue;
      const span = q.max - q.min; const mid = q.min < 0 ? 0 : q.def;
      o[q.k] = Math.round(Math.max(q.min, Math.min(q.max, mid + gauss(r) * span * (q.min < 0 ? 0.22 : 0.12))));
    }
  }
  if (what === 'all' || what === 'colors') {
    o.skinColor = pick(r, SKIN_TONES)[0]; o.eyeColor = pick(r, EYE_COLORS)[0];
    const old = o.age > 55; o.hairColor = pick(r, HAIR_COLORS.slice(0, 9))[0]; o.hairGray = old ? Math.round(40 + r() * 60) : 0;
    o.freckles = r() < 0.2 ? Math.round(20 + r() * 50) : 0; o.moles = Math.round(r() * 30); o.redness = Math.round(15 + r() * 40);
    o.topColor = pick(r, FABRIC_COLORS); o.topColor2 = pick(r, FABRIC_COLORS); o.bottomColor = pick(r, ['#1e3a5f', '#1f2937', '#3f3f46', '#64748b', '#a16207', '#f8fafc', '#141110']); o.shoeColor = pick(r, ['#f8fafc', '#141110', '#3a2a1f', '#64748b', '#dc2626']);
    o.topPattern = r() < 0.7 ? 'solid' : pick(r, ['stripes', 'checks', 'dots']);
  }
  if (what === 'all') {
    const fem = o.sex < 50; const child = o.age < 13;
    const styles = fem ? ['bob', 'shoulder', 'long', 'ponytail', 'bun', 'afro', 'braid', 'locs', 'curlytop', 'side', 'pigtails'] : ['crop', 'side', 'slick', 'quiff', 'buzz', 'curlytop', 'undercut', 'afro', 'locs', 'spiky'];
    o.hairStyle = o.age > 60 && !fem && r() < 0.3 ? pick(r, ['bald', 'crop']) : pick(r, child && !fem ? ['crop', 'side', 'spiky', 'curlytop'] : styles);
    o.hairLength = Math.round(15 + r() * 55); o.hairCurl = o.hairStyle === 'afro' || o.hairStyle === 'curlytop' ? Math.round(70 + r() * 30) : Math.round(r() * 40);
    o.hairlineHeight = !fem && o.age > 35 ? Math.round(r() * 70) : 0;
    o.beard = !fem && o.age > 17 && r() < 0.55 ? pick(r, ['stubble', 'stubble', 'mustache', 'goatee', 'short', 'full', 'chinstrap']) : 'none';
    o.top = pick(r, fem ? TOPS.map((t) => t[0]) : TOPS.map((t) => t[0]).filter((t) => t !== 'dress'));
    o.bottom = o.top === 'dress' ? 'leggings' : pick(r, BOTTOMS.map((b) => b[0]).filter((b) => fem || b !== 'skirt'));
    o.shoes = pick(r, SHOES.map((s) => s[0]).filter((s) => s !== 'barefoot'));
    o.wrinkles = o.age > 45 ? Math.round(r() * 40) : 0; o.ageSpots = o.age > 60 ? Math.round(r() * 50) : 0;
  }
  return o;
}
const FACE = new Set(['faceWidth', 'faceLength', 'headWidth', 'jawWidth', 'jawShape', 'jawHeight', 'chinLength', 'chinWidth', 'chinForward', 'cheekbones', 'cheekboneHeight', 'cheeks', 'forehead',
  'foreheadSlope', 'browRidge', 'eyeSize', 'eyeSpacing', 'eyeHeight', 'eyeTilt', 'eyeDepth', 'browHeight', 'browArch', 'browThick', 'noseLength', 'noseWidth', 'noseBridge', 'noseBridgeWidth', 'noseHump',
  'noseTip', 'noseTipAngle', 'noseProjection', 'nostrils', 'mouthWidth', 'lipUpper', 'lipLower', 'cupidsBow', 'mouthHeight', 'mouthCorners', 'earSize', 'earAngle', 'earLobe', 'earHeight']);
export const FACE_KEYS = FACE;

/* ---------- named places for scars ---------- */
// at: a point near the spot (from the body's marks and joints), n: which way the skin there faces, dir: which
// way the scar runs. The app finds the exact spot on the skin from these.
const mid = (a, b, t = 0.5) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const off = (a, x, y, z) => [a[0] + x, a[1] + y, a[2] + z];
export const SCAR_SPOTS = [
  ['forehead', 'Forehead', (M) => ({ at: off(M.forehead, 0.03 * M.h, -0.04 * M.h, 0), n: [0, 0.25, 1], dir: [1, 0.25, 0] })],
  ['browL', 'Through the left eyebrow', (M) => ({ at: off(M.browL, 0.01 * M.h, 0, 0), n: [0.15, 0.2, 1], dir: [0.2, 1, 0] })],
  ['browR', 'Through the right eyebrow', (M) => ({ at: off(M.browR, -0.01 * M.h, 0, 0), n: [-0.15, 0.2, 1], dir: [-0.2, 1, 0] })],
  ['eyeL', 'Across the left eye', (M) => ({ at: off(M.eyeL, 0.0, 0.0, 0.01 * M.h), n: [0.1, 0, 1], dir: [0.12, 1, 0], length: 11 })],
  ['eyeR', 'Across the right eye', (M) => ({ at: off(M.eyeR, 0.0, 0.0, 0.01 * M.h), n: [-0.1, 0, 1], dir: [-0.12, 1, 0], length: 11 })],
  ['cheekL', 'Left cheek', (M) => ({ at: M.cheekL, n: [0.6, 0, 0.8], dir: [0.35, -1, 0] })],
  ['cheekR', 'Right cheek', (M) => ({ at: M.cheekR, n: [-0.6, 0, 0.8], dir: [-0.35, -1, 0] })],
  ['nose', 'Bridge of the nose', (M) => ({ at: mid(M.O, M.noseTip, 0.45), n: [0, 0.2, 1], dir: [1, 0.25, 0], length: 3 })],
  ['lip', 'Upper lip', (M) => ({ at: off(M.mouth, 0.012 * M.h, 0.03 * M.h, 0), n: [0, 0, 1], dir: [0.1, 1, 0], length: 2.5 })],
  ['chin', 'Chin', (M) => ({ at: M.chin, n: [0, -0.3, 1], dir: [1, 0.1, 0], length: 3.5 })],
  ['jawL', 'Left jaw', (M) => ({ at: M.jawL, n: [1, -0.3, 0.3], dir: [0.3, 0.2, 1] })],
  ['jawR', 'Right jaw', (M) => ({ at: M.jawR, n: [-1, -0.3, 0.3], dir: [-0.3, 0.2, 1] })],
  ['neck', 'Throat', (M) => ({ at: off(M.neckBase, 0, 0.04 * M.H, 0.06 * M.H), n: [0, 0, 1], dir: [1, 0, 0], length: 8 })],
  ['chest', 'Chest', (M) => ({ at: [0, M.nippleY, 0.3], n: [0, 0, 1], dir: [0.7, -0.7, 0], length: 14 })],
  ['belly', 'Belly', (M) => ({ at: [0.05, M.waistY, 0.3], n: [0, 0, 1], dir: [1, 0.25, 0], length: 10 })],
  ['back', 'Back', (M) => ({ at: [0.02, M.chestY, -0.3], n: [0, 0, -1], dir: [0.8, -0.6, 0], length: 16 })],
  ['armL', 'Left upper arm', (M, J) => ({ at: mid(J('upperArmL'), J('lowerArmL')), n: [0.5, 0, 0.85], dir: dirOf(J('upperArmL'), J('lowerArmL')), length: 8 })],
  ['armR', 'Right upper arm', (M, J) => ({ at: mid(J('upperArmR'), J('lowerArmR')), n: [-0.5, 0, 0.85], dir: dirOf(J('upperArmR'), J('lowerArmR')), length: 8 })],
  ['forearmL', 'Left forearm', (M, J) => ({ at: mid(J('lowerArmL'), J('handL'), 0.55), n: [0.3, 0, 1], dir: dirOf(J('lowerArmL'), J('handL')), length: 8 })],
  ['forearmR', 'Right forearm', (M, J) => ({ at: mid(J('lowerArmR'), J('handR'), 0.55), n: [-0.3, 0, 1], dir: dirOf(J('lowerArmR'), J('handR')), length: 8 })],
  ['handL', 'Back of the left hand', (M, J) => ({ at: off(J('handL'), 0, -0.04 * M.H, 0), n: [1, 0, 0.2], dir: [0, 1, 0.3], length: 4 })],
  ['handR', 'Back of the right hand', (M, J) => ({ at: off(J('handR'), 0, -0.04 * M.H, 0), n: [-1, 0, 0.2], dir: [0, 1, 0.3], length: 4 })],
  ['thighL', 'Left thigh', (M, J) => ({ at: mid(J('upperLegL'), J('lowerLegL'), 0.55), n: [0.2, 0, 1], dir: [0.15, 1, 0], length: 12 })],
  ['thighR', 'Right thigh', (M, J) => ({ at: mid(J('upperLegR'), J('lowerLegR'), 0.55), n: [-0.2, 0, 1], dir: [-0.15, 1, 0], length: 12 })],
  ['kneeL', 'Left knee', (M, J) => ({ at: J('lowerLegL'), n: [0, 0, 1], dir: [0.1, 1, 0], length: 7 })],
  ['kneeR', 'Right knee', (M, J) => ({ at: J('lowerLegR'), n: [0, 0, 1], dir: [-0.1, 1, 0], length: 7 })],
];
const dirOf = (a, b) => { const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]; const l = Math.hypot(...d) || 1; return d.map((x) => x / l); };
export const spotLabel = (id) => SCAR_SPOTS.find((s) => s[0] === id)?.[1] || 'Body';
