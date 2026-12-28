// Enterprise Character: every setting an animal (a four-legged mammal) has, with its slider range and default,
// the species presets, and what each setting needs redone when it changes. Like the human settings, the app
// builds its panels from these lists, the AI tools check values against them, and saved animals are filled in
// with the defaults when they load.

const n = (k, label, min, max, def, extra = {}) => ({ k, label, type: 'num', min, max, def, step: 1, ...extra });
const c = (k, label, def, extra = {}) => ({ k, label, type: 'color', def, ...extra });
const e = (k, label, options, def, extra = {}) => ({ k, label, type: 'enum', options, def, ...extra });
const pct = { unit: '%' };
const lr = (a, b) => ({ ends: [a, b] });

export const COAT_COLORS = [
  ['#121011', 'Black'], ['#2b1d16', 'Dark brown'], ['#4e2f1f', 'Chocolate'], ['#7a4a2a', 'Liver'], ['#a0522d', 'Red'], ['#c46a2b', 'Ginger'],
  ['#c9a063', 'Golden'], ['#d8b98a', 'Fawn'], ['#e9dcc4', 'Cream'], ['#f2efe9', 'White'], ['#8a8c8e', 'Gray'], ['#5b6168', 'Blue gray'],
  ['#b9b7b0', 'Silver'], ['#8b6a47', 'Tan'], ['#6b4f36', 'Sable'],
];
export const ANIMAL_EYE_COLORS = [['#7a4a1c', 'Brown'], ['#3a2412', 'Dark brown'], ['#b07a22', 'Amber'], ['#c9a227', 'Gold'], ['#8fa53a', 'Green'], ['#5e8fc2', 'Blue'], ['#d8c24a', 'Yellow'], ['#1c1410', 'Black']];
export const NOSE_COLORS = [['#1b1615', 'Black'], ['#4a3229', 'Brown'], ['#d58a8a', 'Pink'], ['#6a5f5a', 'Gray'], ['#b0705a', 'Brick']];

/** Fur patterns: what the painter lays out over the coat. */
export const FUR_PATTERNS = [
  ['solid', 'Solid'], ['bicolor', 'Two-tone'], ['tuxedo', 'Tuxedo'], ['patches', 'Patches'], ['calico', 'Calico'], ['tabby', 'Tabby'],
  ['tiger', 'Tiger stripes'], ['zebra', 'Zebra stripes'], ['rosettes', 'Rosettes'], ['spots', 'Spots'], ['giraffe', 'Giraffe'], ['points', 'Points'],
  ['saddle', 'Saddle'], ['sable', 'Sable'], ['merle', 'Merle'], ['brindle', 'Brindle'], ['dapple', 'Dapple'], ['ticked', 'Ticked'],
];
export const FEET = [['paws', 'Paws'], ['bigpaws', 'Big paws'], ['hooves', 'Hooves'], ['cloven', 'Split hooves']];
export const TAILS = [['none', 'None'], ['thin', 'Thin'], ['bushy', 'Bushy'], ['horse', 'Long hair'], ['tuft', 'Tufted'], ['stub', 'Short'], ['curled', 'Curled']];
export const ANIMAL_HORNS = [['none', 'None'], ['horns', 'Horns'], ['ram', 'Ram horns'], ['antlers', 'Antlers'], ['straight', 'Straight horns'], ['unicorn', 'One horn']];
export const MANES = [['none', 'None'], ['horse', 'Horse mane'], ['lion', 'Lion mane'], ['ruff', 'Neck ruff']];
export const PUPILS = [['round', 'Round'], ['slit', 'Slit'], ['bar', 'Bar']];

/** Animal settings, grouped into tabs and sections. */
export const ANIMAL_TABS = [
  { id: 'body', label: 'Body', icon: 'paw-print', sections: [
    { label: 'Size', params: [
      n('height', 'Shoulder height', 10, 350, 55, { unit: ' cm', height: true }), n('length', 'Body length', 60, 220, 100, pct),
      n('weight', 'Weight', 0, 100, 35, lr('Lean', 'Heavy')), n('muscle', 'Muscle', 0, 100, 45, lr('Soft', 'Muscular')), n('age', 'Age', 0, 100, 40, lr('Baby', 'Old')),
    ] },
    { label: 'Body shape', params: [
      n('chest', 'Chest depth', 60, 150, 100, pct), n('chestWidth', 'Chest width', 60, 170, 100, pct), n('belly', 'Belly', -100, 100, 0, lr('Tucked up', 'Round')),
      n('back', 'Back line', -100, 100, 0, lr('Rises to the rear', 'Slopes to the rear')), n('hump', 'Shoulder hump', 0, 100, 0),
      n('neckLength', 'Neck length', 40, 350, 100, pct), n('neckWidth', 'Neck thickness', 60, 170, 100, pct), n('neckAngle', 'Neck raised', 0, 100, 45, lr('Level', 'Upright')),
    ] },
    { label: 'Legs and feet', params: [
      n('legLength', 'Leg length', 40, 170, 100, pct), n('legThickness', 'Leg thickness', 50, 180, 100, pct), n('hindLegs', 'Back legs', -100, 100, 0, lr('Shorter', 'Longer')),
      e('feet', 'Feet', FEET, 'paws'), n('pawSize', 'Paw size', 60, 170, 100, pct),
      n('heels', 'Hind feet', 0, 100, 0, lr('On the toes', 'Flat on the ground')), n('footLength', 'Hind foot length', 50, 300, 100, pct),
    ] },
    { label: 'Tail', params: [
      e('tail', 'Tail', TAILS, 'thin'), n('tailLength', 'Tail length', 5, 200, 100, pct), n('tailThickness', 'Tail thickness', 40, 220, 100, pct),
      n('tailCarriage', 'Tail carriage', -100, 100, 0, lr('Down', 'Up')), n('tailCurl', 'Tail curl', 0, 100, 0),
    ] },
  ] },
  { id: 'head', label: 'Head', icon: 'scan-face', sections: [
    { label: 'Head', params: [
      n('headSize', 'Head size', 60, 170, 100, pct), n('skullWidth', 'Skull width', 60, 160, 100, pct), n('forehead', 'Forehead', -100, 100, 0, lr('Flat', 'Domed')),
      n('stop', 'Brow step', 0, 100, 40, lr('Straight profile', 'Steep')), n('cheeks', 'Cheeks', 0, 100, 25),
    ] },
    { label: 'Muzzle and mouth', params: [
      n('muzzleLength', 'Muzzle length', 15, 260, 100, pct), n('muzzleWidth', 'Muzzle width', 50, 180, 100, pct), n('muzzleDepth', 'Muzzle depth', 50, 180, 100, pct),
      n('jowls', 'Jowls', 0, 100, 15, lr('Tight lips', 'Droopy')), n('noseSize', 'Nose size', 50, 180, 100, pct), n('mouthOpen', 'Mouth open', 0, 100, 0),
    ] },
    { label: 'Eyes', params: [
      n('eyeSize', 'Eye size', 60, 170, 100, pct), n('eyeFront', 'Eyes face', -100, 100, 0, lr('Sideways', 'Forward')), e('pupil', 'Pupils', PUPILS, 'round'),
      c('eyeColor', 'Eye color', '#7a4a1c', { swatches: ANIMAL_EYE_COLORS }),
    ] },
    { label: 'Ears', params: [
      n('earSize', 'Ear size', 30, 260, 100, pct), n('earWidth', 'Ear width', 50, 170, 100, pct), n('earTip', 'Ear tips', -100, 100, 30, lr('Rounded', 'Pointed')),
      n('earDroop', 'Ears', 0, 100, 0, lr('Upright', 'Floppy')), n('earAngle', 'Ear angle', -100, 100, 0, lr('Forward', 'Out to the sides')),
    ] },
    { label: 'Extras', params: [
      e('horns', 'Horns', ANIMAL_HORNS, 'none'), n('hornLength', 'Horn length', 10, 200, 100, pct), c('hornColor', 'Horn color', '#5a4a3a', { swatches: ['#5a4a3a', '#2a2420', '#d9ccb4', '#8a7a64', '#1c1714'] }),
      n('whiskers', 'Whiskers', 0, 100, 40), e('mane', 'Mane', MANES, 'none'), n('maneLength', 'Mane length', 0, 100, 50),
    ] },
  ] },
  { id: 'coat', label: 'Coat', icon: 'palette', sections: [
    { label: 'Fur', params: [
      n('furLength', 'Fur length', 0, 100, 25, lr('Sleek', 'Long')), n('furDensity', 'Fur thickness', 0, 100, 60, lr('Thin', 'Dense')), n('furFluff', 'Fluffiness', 0, 100, 30, lr('Lies flat', 'Fluffy')),
      n('furCurl', 'Curliness', 0, 100, 0), n('furShine', 'Shine', 0, 100, 35, lr('Matte', 'Glossy')), n('furMess', 'Messiness', 0, 100, 20),
    ] },
    { label: 'Colors and pattern', params: [
      e('pattern', 'Pattern', FUR_PATTERNS, 'solid'), c('furColor', 'Main color', '#8b6a47', { swatches: COAT_COLORS }), c('furColor2', 'Pattern color', '#2b1d16', { swatches: COAT_COLORS }),
      c('furColor3', 'Third color', '#f2efe9', { swatches: COAT_COLORS }), c('bellyColor', 'Belly color', '', { swatches: COAT_COLORS, auto: 'A lighter main color' }),
      c('maneColor', 'Mane and tail hair', '', { swatches: COAT_COLORS, auto: 'Same as the coat' }),
      n('patternScale', 'Pattern size', 30, 300, 100, pct), n('patternAmount', 'Pattern amount', 0, 100, 50), n('patternSoft', 'Pattern edges', 0, 100, 30, lr('Sharp', 'Soft')),
      n('patternSeed', 'Pattern variation', 0, 100, 0),
    ] },
    { label: 'Markings', params: [
      n('countershade', 'Lighter belly', 0, 100, 40), n('socks', 'White socks', 0, 100, 0), n('blaze', 'Face blaze', 0, 100, 0), n('chestPatch', 'White chest', 0, 100, 0),
      n('tailTip', 'Tail tip', 0, 100, 0), n('mask', 'Dark mask', 0, 100, 0), n('earTips', 'Dark ear tips', 0, 100, 0), n('legDark', 'Dark legs', 0, 100, 0), n('gray', 'Gray hairs', 0, 100, 0),
    ] },
    { label: 'Skin', params: [
      c('noseColor', 'Nose and pads', '#1b1615', { swatches: NOSE_COLORS }), c('skinColor', 'Skin', '#c9a592', { swatches: [['#c9a592', 'Pink'], ['#6a5f5a', 'Gray'], ['#2a2422', 'Dark'], ['#e3c7b5', 'Pale']] }),
    ] },
  ] },
];

export const ANIMAL_PARAMS = ANIMAL_TABS.flatMap((t) => t.sections.flatMap((s) => s.params));
export const ANIMAL_DEFAULTS = Object.fromEntries(ANIMAL_PARAMS.map((q) => [q.k, q.def]));
const BY_KEY = new Map(ANIMAL_PARAMS.map((q) => [q.k, q]));
export const animalParam = (k) => BY_KEY.get(k);

/** An animal's settings with defaults filled in and every number inside its range. */
export function fillAnimal(p = {}) {
  const o = { ...ANIMAL_DEFAULTS };
  for (const [k, v] of Object.entries(p || {})) {
    const q = BY_KEY.get(k); if (!q) continue;
    if (q.type === 'num') { const x = +v; if (Number.isFinite(x)) o[k] = Math.min(q.max, Math.max(q.min, x)); }
    else if (q.type === 'color') o[k] = typeof v === 'string' && (/^#[0-9a-f]{6}$/i.test(v) || v === '') ? v.toLowerCase() : q.def;
    else if (q.type === 'enum') o[k] = q.options.some(([id]) => id === v) ? v : q.def;
  }
  return o;
}

/* ---------- what a change needs ---------- */
// Shape settings need a new body; fur length and the mane need new fur (fast, no new body); colors, the
// pattern and the markings only a repaint; eye settings only new eyes.
export const ANIMAL_SHAPE_KEYS = new Set(['height', 'length', 'weight', 'muscle', 'age', 'chest', 'chestWidth', 'belly', 'back', 'hump', 'neckLength', 'neckWidth', 'neckAngle',
  'legLength', 'legThickness', 'hindLegs', 'feet', 'pawSize', 'heels', 'footLength', 'tail', 'tailLength', 'tailThickness', 'tailCarriage', 'tailCurl', 'headSize', 'skullWidth', 'forehead', 'stop', 'cheeks',
  'muzzleLength', 'muzzleWidth', 'muzzleDepth', 'jowls', 'noseSize', 'mouthOpen', 'eyeSize', 'eyeFront', 'earSize', 'earWidth', 'earTip', 'earDroop', 'earAngle', 'horns', 'hornLength']);
const FUR_KEYS = new Set(['furLength', 'furDensity', 'furFluff', 'furCurl', 'furMess', 'mane', 'maneLength', 'whiskers']);
const FUR_LOOK_KEYS = new Set(['furShine']);
const EYE_KEYS = new Set(['eyeColor', 'pupil']);
const POSE_KEYS = new Set([]);

/** The settings that decide an animal's body shape (what the mesh worker remembers its last body by). */
export const animalShape = (p) => Object.fromEntries([...ANIMAL_SHAPE_KEYS].map((k) => [k, p[k]]));

/** What has to be redone after these settings change (the same answer shape as for humans). */
export function animalNeeds(keys) {
  const r = { shape: false, hair: false, clothes: false, skin: false, cloth: false, hairColor: false, eyes: false, pose: false };
  for (const k of keys) {
    if (ANIMAL_SHAPE_KEYS.has(k)) r.shape = true;
    else if (FUR_KEYS.has(k)) { r.hair = true; r.skin = true; }
    else if (EYE_KEYS.has(k)) r.eyes = true;
    else if (POSE_KEYS.has(k)) r.pose = true;
    else if (FUR_LOOK_KEYS.has(k)) r.skin = true;
    else { r.skin = true; r.hairColor = true; }
  }
  return r;
}

/* ---------- species presets ---------- */
const A = (id, label, params, extra = {}) => ({ id, label, group: 'animals', kind: 'animal', params, ...extra });
const DOG = { feet: 'paws', pupil: 'round', eyeFront: 25, earTip: 20, neckAngle: 55, stop: 45, muzzleWidth: 108 };
const CAT = { feet: 'paws', pupil: 'slit', eyeFront: 45, muzzleLength: 26, muzzleDepth: 75, forehead: 30, muzzleWidth: 96, stop: 55, earTip: 55, earSize: 74, earWidth: 125, earAngle: 15, noseSize: 62, skullWidth: 118, whiskers: 85, length: 128, legLength: 104, headSize: 105, neckLength: 70, neckAngle: 45, tail: 'thin', tailLength: 145, tailThickness: 85, eyeSize: 165, cheeks: 50, jowls: 0, furLength: 22, eyeColor: '#c9a227' };
const HORSE = { feet: 'hooves', pupil: 'bar', eyeFront: -55, length: 102, legLength: 118, neckLength: 140, neckAngle: 50, countershade: 0, hornColor: '#2a2420', headSize: 92, muzzleLength: 205, muzzleWidth: 80, muzzleDepth: 120, stop: 0, eyeSize: 140, earSize: 110, earTip: 55, earWidth: 100, tail: 'horse', tailLength: 90, mane: 'horse', maneLength: 60, furLength: 0, furShine: 70, eyeColor: '#3a2412', whiskers: 10, chestWidth: 85 };
const CATTLE = { feet: 'cloven', pupil: 'bar', eyeFront: -60, length: 125, legLength: 78, neckLength: 85, neckAngle: 15, headSize: 100, muzzleLength: 150, muzzleWidth: 125, muzzleDepth: 120, stop: 5, eyeSize: 150, earSize: 80, earTip: -30, earAngle: 80, tail: 'tuft', tailLength: 110, furLength: 6, weight: 60, belly: 45, chest: 120, chestWidth: 125, eyeColor: '#2a1a10', jowls: 0, whiskers: 0 };

export const ANIMAL_PRESETS = [
  A('dog', 'Dog', { ...DOG, height: 56, furColor: '#c9a063', furColor2: '#8b6a47', countershade: 45, earDroop: 75, earSize: 105, earTip: -40, tail: 'thin', tailLength: 95, furLength: 18, eyeColor: '#5a3416' }),
  A('labrador', 'Labrador', { ...DOG, height: 57, weight: 45, furColor: '#121011', furLength: 12, furShine: 55, earDroop: 85, earSize: 95, earTip: -60, muzzleWidth: 115, tail: 'thin', tailThickness: 130, eyeColor: '#4a2a12', countershade: 0 }),
  A('shepherd', 'Shepherd dog', { ...DOG, height: 63, length: 112, back: 35, pattern: 'saddle', furColor: '#a8743c', furColor2: '#141112', mask: 70, countershade: 20, earSize: 135, earTip: 65, earDroop: 0, muzzleLength: 118, tail: 'bushy', tailLength: 105, tailCarriage: -45, furLength: 34, eyeColor: '#5a3416' }),
  A('husky', 'Husky', { ...DOG, height: 56, pattern: 'bicolor', patternAmount: 30, furColor: '#4f555c', furColor2: '#f2efe9', countershade: 70, blaze: 30, muzzleLength: 92, muzzleWidth: 112, mask: 0, earTip: 60, earSize: 100, tail: 'curled', tailCurl: 70, tailCarriage: 60, furLength: 42, furFluff: 55, eyeColor: '#5e8fc2' }),
  A('corgi', 'Corgi', { ...DOG, height: 28, length: 165, legLength: 52, legThickness: 125, pattern: 'bicolor', furColor: '#c46a2b', furColor2: '#f2efe9', countershade: 80, chestPatch: 70, socks: 40, blaze: 30, earSize: 140, earTip: 50, tail: 'stub', tailLength: 20, furLength: 30, eyeColor: '#4a2a12' }),
  A('dachshund', 'Dachshund', { ...DOG, height: 22, length: 200, legLength: 45, chest: 120, furColor: '#a0522d', furLength: 8, earDroop: 100, earSize: 130, earTip: -70, muzzleLength: 135, tail: 'thin', tailLength: 85, eyeColor: '#3a2412', furShine: 60 }),
  A('dalmatian', 'Spotted dog', { ...DOG, height: 58, weight: 25, muscle: 60, pattern: 'spots', furColor: '#f2efe9', furColor2: '#121011', patternScale: 110, patternAmount: 45, patternSoft: 5, earDroop: 85, earTip: -50, furLength: 5, furShine: 50, countershade: 0, eyeColor: '#5a3416', noseColor: '#1b1615' }),
  A('pug', 'Pug', { ...DOG, height: 30, length: 95, weight: 60, legLength: 75, headSize: 125, muzzleLength: 18, muzzleWidth: 130, stop: 100, jowls: 70, furColor: '#d8b98a', mask: 90, earSize: 70, earDroop: 70, earTip: -60, tail: 'curled', tailCurl: 100, tailCarriage: 80, eyeSize: 140, eyeFront: 60, furLength: 6, eyeColor: '#2a1a10' }),
  A('wolf', 'Wolf', { ...DOG, height: 80, length: 110, legLength: 112, pattern: 'sable', furColor: '#8a8c8e', furColor2: '#3d3631', furColor3: '#e9dcc4', countershade: 80, mask: 20, earTip: 55, earSize: 95, muzzleLength: 125, tail: 'bushy', tailLength: 90, tailCarriage: -55, furLength: 45, furFluff: 45, eyeColor: '#c9a227' }),
  A('fox', 'Fox', { ...DOG, height: 38, length: 130, weight: 15, legLength: 105, furColor: '#c46a2b', countershade: 95, bellyColor: '#f2efe9', legDark: 75, earTips: 80, tailTip: 70, chestPatch: 60, earSize: 150, earTip: 75, muzzleLength: 125, muzzleWidth: 75, tail: 'bushy', tailLength: 115, tailThickness: 150, tailCarriage: -20, furLength: 40, furFluff: 50, pupil: 'slit', eyeColor: '#c9a227' }),
  A('cat', 'Cat', { ...CAT, height: 25, pattern: 'tabby', furColor: '#8a7a64', furColor2: '#2b2420', countershade: 35, patternAmount: 55, noseColor: '#b0706a' }),
  A('ginger', 'Ginger cat', { ...CAT, height: 26, pattern: 'tabby', furColor: '#d88a3c', furColor2: '#a0522d', patternAmount: 45, patternSoft: 45, countershade: 55, eyeColor: '#c9a227', noseColor: '#d58a8a' }),
  A('blackcat', 'Black cat', { ...CAT, height: 25, furColor: '#121011', countershade: 0, furShine: 60, eyeColor: '#d8c24a' }),
  A('tuxedo', 'Tuxedo cat', { ...CAT, height: 25, pattern: 'tuxedo', furColor: '#121011', furColor2: '#f2efe9', socks: 50, chestPatch: 80, blaze: 40, eyeColor: '#8fa53a' }),
  A('calico', 'Calico cat', { ...CAT, height: 24, pattern: 'calico', furColor: '#f2efe9', furColor2: '#c46a2b', furColor3: '#1b1615', patternAmount: 55, patternScale: 140, eyeColor: '#c9a227', noseColor: '#d58a8a' }),
  A('siamese', 'Pointed cat', { ...CAT, height: 25, weight: 20, pattern: 'points', furColor: '#e9dcc4', furColor2: '#3a2a22', earSize: 135, eyeColor: '#5e8fc2', furLength: 10 }),
  A('lion', 'Lion', { ...CAT, height: 110, length: 145, weight: 40, muscle: 70, legLength: 100, legThickness: 125, furColor: '#c9a063', countershade: 55, earSize: 46, earWidth: 165, earTip: -95, earAngle: 45, muzzleLength: 62, muzzleWidth: 140, muzzleDepth: 100, headSize: 116, skullWidth: 125, stop: 30, forehead: 10, cheeks: 70, noseSize: 76, tail: 'tuft', tailLength: 96, mane: 'lion', maneLength: 85, maneColor: '#6a4224', furLength: 8, eyeColor: '#b07a22', noseColor: '#8e5646', whiskers: 70, pupil: 'round' }),
  A('tiger', 'Tiger', { ...CAT, height: 100, length: 160, weight: 40, muscle: 70, legThickness: 125, pattern: 'tiger', furColor: '#d9792b', furColor2: '#141112', countershade: 95, bellyColor: '#f2efe9', patternAmount: 55, earSize: 70, earTip: -70, muzzleLength: 70, muzzleWidth: 120, tail: 'thin', tailLength: 110, tailThickness: 110, furLength: 12, eyeColor: '#b07a22', noseColor: '#b0705a', pupil: 'round' }),
  A('leopard', 'Leopard', { ...CAT, height: 65, length: 155, muscle: 65, pattern: 'rosettes', furColor: '#cfa257', furColor2: '#1c1714', countershade: 80, bellyColor: '#efe4cf', patternAmount: 55, earSize: 75, earTip: -55, muzzleLength: 60, tail: 'thin', tailLength: 120, tailThickness: 105, furLength: 8, eyeColor: '#c9a227', pupil: 'round' }),
  A('cheetah', 'Cheetah', { ...CAT, height: 80, length: 140, weight: 5, legLength: 125, headSize: 85, pattern: 'spots', furColor: '#d6ad62', furColor2: '#1c1714', patternScale: 55, countershade: 70, bellyColor: '#f2e8d6', earSize: 65, earTip: -70, tail: 'thin', tailLength: 115, tailTip: 50, furLength: 8, eyeColor: '#b07a22', pupil: 'round' }),
  A('horse', 'Horse', { ...HORSE, height: 160, furColor: '#6b3a1f', maneColor: '#17110f', legDark: 85, socks: 0, blaze: 0, noseColor: '#2a2422' }),
  A('pinto', 'Pinto horse', { ...HORSE, height: 155, hornColor: '#8a7a64', pattern: 'patches', furColor: '#f2efe9', furColor2: '#4e2f1f', patternScale: 180, patternAmount: 50, noseColor: '#4a3229' }),
  A('zebra', 'Zebra', { ...HORSE, height: 135, neckLength: 115, pattern: 'zebra', furColor: '#f2efe9', furColor2: '#121011', patternAmount: 50, patternSoft: 10, earSize: 105, mane: 'ruff', maneLength: 25, tail: 'tuft', noseColor: '#1b1615', countershade: 0 }),
  A('pony', 'Pony', { ...HORSE, height: 110, length: 105, legLength: 95, weight: 55, headSize: 105, muzzleLength: 170, furColor: '#e9dcc4', furLength: 10, maneLength: 90, maneColor: '#d4cdc2', pattern: 'dapple', furColor2: '#8a8c8e', noseColor: '#6a5f5a' }),
  A('donkey', 'Donkey', { ...HORSE, height: 115, length: 100, legLength: 95, headSize: 110, earSize: 185, earWidth: 95, earTip: 10, furColor: '#8a8c8e', countershade: 70, bellyColor: '#e9dcc4', mane: 'ruff', maneLength: 30, maneColor: '#4f4a47', tail: 'tuft', furLength: 14, muzzleLength: 175, noseColor: '#e9dcc4' }),
  A('cow', 'Cow', { ...CATTLE, height: 140, pattern: 'patches', furColor: '#f2efe9', furColor2: '#121011', patternScale: 170, patternAmount: 50, noseColor: '#d58a8a', horns: 'horns', hornLength: 45, hornColor: '#d9ccb4' }),
  A('bull', 'Bull', { ...CATTLE, height: 150, weight: 55, muscle: 90, hump: 45, neckWidth: 150, furColor: '#2b1d16', noseColor: '#1b1615', horns: 'horns', hornLength: 90, hornColor: '#d9ccb4' }),
  A('deer', 'Deer', { feet: 'cloven', pupil: 'bar', eyeFront: -60, height: 100, length: 100, weight: 15, legLength: 130, legThickness: 75, neckLength: 120, neckAngle: 55, headSize: 85, muzzleLength: 140, muzzleWidth: 75, stop: 5, earSize: 160, earTip: 30, earWidth: 90, earAngle: 40, tail: 'stub', tailLength: 25, furColor: '#8b5a35', countershade: 70, bellyColor: '#efe4cf', tailTip: 0, furLength: 8, horns: 'antlers', hornLength: 110, hornColor: '#8a7a64', eyeColor: '#1c1410', eyeSize: 150, whiskers: 10 }),
  A('goat', 'Goat', { feet: 'cloven', pupil: 'bar', eyeFront: -55, height: 70, length: 105, legLength: 95, neckLength: 90, neckAngle: 50, headSize: 95, muzzleLength: 130, muzzleWidth: 80, stop: 10, earSize: 115, earAngle: 85, earTip: 20, tail: 'stub', tailLength: 25, tailCarriage: 70, furColor: '#e9dcc4', furLength: 20, horns: 'straight', hornLength: 70, hornColor: '#8a7a64', eyeColor: '#c9a227', whiskers: 0 }),
  A('sheep', 'Sheep', { feet: 'cloven', pupil: 'bar', eyeFront: -55, height: 75, length: 110, weight: 70, legLength: 75, neckLength: 75, neckAngle: 35, muzzleLength: 120, stop: 10, earSize: 90, earAngle: 95, earDroop: 42, earTip: -10, tail: 'stub', tailLength: 30, furColor: '#efe8d8', furLength: 85, furFluff: 95, furCurl: 90, furDensity: 90, eyeColor: '#b07a22', whiskers: 0, noseColor: '#4a3229' }),
  A('pig', 'Pig', { feet: 'cloven', pupil: 'round', eyeFront: -10, height: 75, length: 135, weight: 80, legLength: 55, neckLength: 45, neckAngle: 10, neckWidth: 150, headSize: 105, muzzleLength: 120, muzzleWidth: 95, stop: 10, earSize: 120, earDroop: 55, earTip: 30, tail: 'curled', tailLength: 35, tailCurl: 100, furColor: '#e8b5a2', skinColor: '#e8b5a2', noseColor: '#d58a8a', furLength: 2, furDensity: 15, eyeSize: 80, belly: 70, whiskers: 0 }),
  A('bear', 'Bear', { feet: 'bigpaws', pupil: 'round', eyeFront: 30, height: 100, length: 120, weight: 75, muscle: 70, legLength: 80, legThickness: 160, heels: 100, footLength: 115, hump: 55, neckLength: 70, neckAngle: 25, neckWidth: 140, headSize: 105, muzzleLength: 80, muzzleWidth: 118, stop: 45, forehead: 40, skullWidth: 128, cheeks: 80, earSize: 62, earWidth: 160, earAngle: 40, earTip: -100, tail: 'stub', tailLength: 12, furColor: '#4e2f1f', furLength: 55, furFluff: 55, countershade: 10, eyeColor: '#2a1a10', eyeSize: 75, whiskers: 0 }),
  A('polarbear', 'Polar bear', { feet: 'bigpaws', pupil: 'round', eyeFront: 30, height: 130, length: 135, weight: 70, muscle: 65, legLength: 85, legThickness: 160, heels: 100, footLength: 120, neckLength: 105, neckAngle: 25, headSize: 90, muzzleLength: 110, muzzleWidth: 105, stop: 15, skullWidth: 110, cheeks: 50, earSize: 50, earWidth: 160, earAngle: 40, earTip: -100, tail: 'stub', tailLength: 10, furColor: '#efe8d8', furLength: 50, furFluff: 45, countershade: 0, eyeColor: '#1c1410', eyeSize: 70, whiskers: 0 }),
  A('rabbit', 'Rabbit', { feet: 'paws', pupil: 'round', eyeFront: -55, height: 18, length: 100, weight: 55, legLength: 60, hindLegs: 60, heels: 100, footLength: 260, back: -55, neckLength: 45, neckAngle: 40, headSize: 120, muzzleLength: 45, muzzleWidth: 110, muzzleDepth: 105, jowls: 0, noseSize: 60, stop: 5, earSize: 225, earWidth: 72, earTip: -40, tail: 'stub', tailLength: 30, tailCarriage: 70, furColor: '#8b6a47', countershade: 70, bellyColor: '#efe4cf', tailTip: 100, pattern: 'ticked', furLength: 30, furFluff: 60, eyeColor: '#2a1a10', eyeSize: 145, whiskers: 75, noseColor: '#d58a8a' }),
  A('giraffe', 'Giraffe', { feet: 'cloven', pupil: 'bar', eyeFront: -50, height: 280, length: 70, legLength: 165, neckLength: 350, neckAngle: 70, headSize: 75, muzzleLength: 170, muzzleWidth: 75, stop: 0, earSize: 80, earTip: 20, earAngle: 70, tail: 'tuft', tailLength: 90, pattern: 'giraffe', furColor: '#f0dfbc', furColor2: '#8b4a1f', patternScale: 140, patternAmount: 55, furLength: 4, horns: 'straight', hornLength: 25, hornColor: '#4e2f1f', mane: 'ruff', maneLength: 15, maneColor: '#7a4a26', eyeColor: '#1c1410', eyeSize: 120, whiskers: 0, back: 60 }),
];

/** A random but believable animal: a species preset with its sizes, colors and markings varied a little. */
export function randomAnimal(seed = Math.floor(Math.random() * 2 ** 31), what = 'all', base = null) {
  let s = (seed >>> 0) || 1; const r = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  const g = () => (r() + r() + r() - 1.5) / 1.5;
  const pr = ANIMAL_PRESETS[Math.floor(r() * ANIMAL_PRESETS.length)];
  const o = what === 'all' ? fillAnimal(pr.params) : fillAnimal(base || pr.params);
  const vary = (k, span) => { const q = BY_KEY.get(k); if (q) o[k] = Math.round(Math.min(q.max, Math.max(q.min, o[k] + g() * span))); };
  if (what === 'all' || what === 'face') for (const k of ['muzzleLength', 'muzzleWidth', 'earSize', 'eyeSize', 'headSize', 'stop', 'cheeks']) vary(k, k === 'muzzleLength' ? 12 : 8);
  if (what === 'all') for (const k of ['height', 'length', 'weight', 'muscle', 'legLength', 'tailLength', 'furLength']) vary(k, k === 'height' ? o.height * 0.08 : 8);
  if (what === 'all' || what === 'colors') { o.patternSeed = Math.floor(r() * 100); for (const k of ['countershade', 'socks', 'blaze', 'chestPatch']) if (r() < 0.25) vary(k, 30); }
  return o;
}
export const animalPresetById = (id) => ANIMAL_PRESETS.find((p) => p.id === id) || null;
