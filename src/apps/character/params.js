// Enterprise Character: every setting a character has, with its slider range and default.
// The app builds its panels from these lists, the AI tools check values against them, and saved
// characters are filled in with the defaults when they load (so older files keep working).

const n = (k, label, min, max, def, extra = {}) => ({ k, label, type: 'num', min, max, def, step: 1, ...extra });
const c = (k, label, def, extra = {}) => ({ k, label, type: 'color', def, ...extra });
const e = (k, label, options, def, extra = {}) => ({ k, label, type: 'enum', options, def, ...extra });
const pct = { unit: '%' };
const lr = (a, b) => ({ ends: [a, b] });

export const SKIN_TONES = [
  ['#f7dfcf', 'Porcelain'], ['#f1cbb1', 'Fair'], ['#ebc19f', 'Light golden'], ['#e2b190', 'Light'], ['#d49c74', 'Light medium'], ['#c78a60', 'Medium'],
  ['#b5774e', 'Tan'], ['#9e6340', 'Medium brown'], ['#875234', 'Brown'], ['#6e3f26', 'Dark brown'], ['#57301d', 'Deep'], ['#432415', 'Very deep'],
];
export const EYE_COLORS = [['#5a3a22', 'Brown'], ['#2f1d10', 'Dark brown'], ['#7c6b3a', 'Hazel'], ['#4f7a48', 'Green'], ['#4a7bb0', 'Blue'], ['#7f8f9c', 'Gray'], ['#a8762a', 'Amber'], ['#6b4f8a', 'Violet']];
export const HAIR_COLORS = [
  ['#141110', 'Black'], ['#2a1e17', 'Dark brown'], ['#4b3222', 'Brown'], ['#74522f', 'Light brown'], ['#9c7a4f', 'Dark blond'], ['#cdac72', 'Blond'],
  ['#e8ddc2', 'Platinum'], ['#7e2f17', 'Auburn'], ['#b0522a', 'Copper'], ['#9a9895', 'Gray'], ['#e9e7e2', 'White'], ['#2c3e8f', 'Blue'],
];
export const FABRIC_COLORS = ['#1f2937', '#f8fafc', '#2563eb', '#dc2626', '#16a34a', '#a16207', '#7c3aed', '#0f766e', '#f59e0b', '#64748b', '#9d174d', '#3f3f46'];

export const HAIR_STYLES = [
  ['bald', 'Bald'], ['buzz', 'Buzz cut'], ['crop', 'Short crop'], ['side', 'Side part'], ['slick', 'Slicked back'], ['quiff', 'Quiff'], ['spiky', 'Spiky'],
  ['curlytop', 'Curly top'], ['mohawk', 'Mohawk'], ['bob', 'Bob'], ['shoulder', 'Shoulder length'], ['long', 'Long'], ['ponytail', 'Ponytail'],
  ['bun', 'Bun'], ['pigtails', 'Two ponytails'], ['braid', 'Braid'], ['afro', 'Afro'], ['locs', 'Locs'], ['undercut', 'Undercut'],
];
export const BEARDS = [['none', 'None'], ['stubble', 'Stubble'], ['mustache', 'Mustache'], ['goatee', 'Goatee'], ['short', 'Short beard'], ['full', 'Full beard'], ['chinstrap', 'Chin strap']];
export const TOPS = [['tshirt', 'T-shirt'], ['longsleeve', 'Long sleeves'], ['tank', 'Tank top'], ['sweater', 'Sweater'], ['hoodie', 'Hoodie'], ['shirt', 'Button shirt'], ['dress', 'Dress']];
export const BOTTOMS = [['pants', 'Pants'], ['jeans', 'Jeans'], ['shorts', 'Shorts'], ['skirt', 'Skirt'], ['leggings', 'Leggings']];
export const SHOES = [['sneakers', 'Sneakers'], ['boots', 'Boots'], ['dress', 'Dress shoes'], ['barefoot', 'Barefoot']];
// socks: Auto picks what suits the shoes (white with sneakers, black with dress shoes, none with boots or bare feet)
export const SOCKS = [['auto', 'Auto'], ['white', 'White'], ['gray', 'Gray'], ['black', 'Black'], ['color', 'Shoe color'], ['none', 'None']];
export const PATTERNS = [['solid', 'Solid'], ['stripes', 'Stripes'], ['checks', 'Checks'], ['dots', 'Dots'], ['camo', 'Camouflage']];
export const EXPRESSIONS = {
  neutral: { label: 'Neutral', smile: 0, browsUp: 0, browsDown: 0, squint: 0, mouthOpen: 0, eyeOpen: 0 },
  smile: { label: 'Smile', smile: 55, browsUp: 8, browsDown: 0, squint: 18, mouthOpen: 0, eyeOpen: 0 },
  grin: { label: 'Big smile', smile: 95, browsUp: 12, browsDown: 0, squint: 35, mouthOpen: 30, eyeOpen: 0 },
  sad: { label: 'Sad', smile: -55, browsUp: 40, browsDown: 0, squint: 10, mouthOpen: 0, eyeOpen: -15 },
  angry: { label: 'Angry', smile: -30, browsUp: 0, browsDown: 85, squint: 35, mouthOpen: 8, eyeOpen: 0 },
  surprised: { label: 'Surprised', smile: 0, browsUp: 90, browsDown: 0, squint: 0, mouthOpen: 55, eyeOpen: 45 },
  sleepy: { label: 'Sleepy', smile: 0, browsUp: 0, browsDown: 10, squint: 10, mouthOpen: 0, eyeOpen: -70 },
};

/** Human settings, grouped into tabs and sections. */
export const HUMAN_TABS = [
  { id: 'body', label: 'Body', icon: 'person-standing', sections: [
    { label: 'Basics', params: [
      n('sex', 'Gender', 0, 100, 50, lr('Feminine', 'Masculine')), n('age', 'Age', 2, 100, 30, { unit: ' years' }), n('height', 'Height', 60, 230, 175, { unit: ' cm', height: true }),
      n('weight', 'Weight', 0, 100, 35, lr('Thin', 'Heavy')), n('muscle', 'Muscle', 0, 100, 40, lr('Soft', 'Muscular')),
    ] },
    { label: 'Proportions', params: [
      n('headSize', 'Head size', 80, 125, 100, pct), n('neckLength', 'Neck length', 60, 150, 100, pct), n('neckWidth', 'Neck thickness', 70, 150, 100, pct),
      n('shoulders', 'Shoulders', 75, 135, 100, pct), n('chest', 'Chest', 75, 140, 100, pct), n('bust', 'Chest shape', 0, 100, 35), n('waist', 'Waist', 70, 150, 100, pct),
      n('hips', 'Hips', 75, 140, 100, pct), n('torsoLength', 'Torso length', 85, 115, 100, pct), n('armLength', 'Arm length', 85, 115, 100, pct), n('legLength', 'Leg length', 85, 118, 100, pct),
      n('handSize', 'Hand size', 80, 125, 100, pct), n('footSize', 'Foot size', 80, 125, 100, pct), n('posture', 'Posture', -100, 100, 0, lr('Upright', 'Stooped')),
    ] },
  ] },
  { id: 'face', label: 'Face', icon: 'smile', sections: [
    { label: 'Expression', expression: true, params: [
      n('smile', 'Smile', -100, 100, 0, lr('Frown', 'Smile')), n('browsUp', 'Raise brows', 0, 100, 0), n('browsDown', 'Furrow brows', 0, 100, 0), n('squint', 'Squint', 0, 100, 0), n('mouthOpen', 'Open mouth', 0, 100, 0),
    ] },
    { label: 'Face shape', params: [
      n('faceWidth', 'Face width', 80, 120, 100, pct), n('faceLength', 'Face length', 85, 118, 100, pct), n('headWidth', 'Head width', 85, 115, 100, pct),
      n('jawWidth', 'Jaw width', 75, 130, 100, pct), n('jawShape', 'Jaw shape', -100, 100, 0, lr('Round', 'Square')), n('jawHeight', 'Jaw line', -100, 100, 0, lr('High', 'Low')),
      n('chinLength', 'Chin length', -100, 100, 0), n('chinWidth', 'Chin width', 70, 140, 100, pct), n('chinForward', 'Chin forward', -100, 100, 0),
      n('cheekbones', 'Cheekbones', 60, 150, 100, pct), n('cheekboneHeight', 'Cheekbone height', -100, 100, 0), n('cheeks', 'Cheeks', 60, 160, 100, lr('Hollow', 'Full')),
      n('forehead', 'Forehead height', -100, 100, 0), n('foreheadSlope', 'Forehead slope', -100, 100, 0), n('browRidge', 'Brow ridge', -100, 100, 0),
    ] },
    { label: 'Eyes', params: [
      c('eyeColor', 'Eye color', '#5a3a22', { swatches: EYE_COLORS }), n('pupil', 'Pupil size', 20, 80, 42),
      n('eyeSize', 'Eye size', 75, 130, 100, pct), n('eyeSpacing', 'Eye spacing', 85, 118, 100, pct), n('eyeHeight', 'Eye height', -100, 100, 0), n('eyeTilt', 'Eye tilt', -100, 100, 0, lr('Down', 'Up')),
      n('eyeDepth', 'Eye depth', -100, 100, 0, lr('Forward', 'Deep set')), n('eyeOpen', 'Eye opening', -100, 100, 0, lr('Narrow', 'Wide')), n('lidFold', 'Upper lid', 0, 100, 25, lr('Crease', 'Full')),
      n('eyeGlow', 'Glow', 0, 100, 0),
    ] },
    { label: 'Eyebrows', params: [n('browThick', 'Thickness', 0, 100, 50), n('browHeight', 'Height', -100, 100, 0), n('browArch', 'Arch', -100, 100, 0, lr('Straight', 'Arched')), c('browColor', 'Color', '', { matchHair: true })] },
    { label: 'Nose', params: [
      n('noseLength', 'Length', 80, 125, 100, pct), n('noseWidth', 'Width', 75, 140, 100, pct), n('noseBridge', 'Bridge height', -100, 100, 0), n('noseBridgeWidth', 'Bridge width', 70, 150, 100, pct),
      n('noseHump', 'Hump', 0, 100, 0), n('noseTip', 'Tip size', 70, 140, 100, pct), n('noseTipAngle', 'Tip angle', -100, 100, 0, lr('Down', 'Up')), n('noseProjection', 'Projection', -100, 100, 0), n('nostrils', 'Nostrils', -100, 100, 0),
    ] },
    { label: 'Mouth', params: [
      n('mouthWidth', 'Width', 80, 125, 100, pct), n('lipUpper', 'Upper lip', 50, 160, 100, pct), n('lipLower', 'Lower lip', 50, 160, 100, pct), n('cupidsBow', "Lip peak", 60, 150, 100, pct),
      n('mouthHeight', 'Height', -100, 100, 0), n('mouthCorners', 'Corners', -100, 100, 0, lr('Down', 'Up')), c('lipColor', 'Lip color', '', { auto: 'From skin' }),
    ] },
    { label: 'Ears', params: [n('earSize', 'Size', 75, 140, 100, pct), n('earAngle', 'Stick out', -100, 100, 0), n('earPoint', 'Pointed', 0, 100, 0), n('earLobe', 'Lobes', 60, 150, 100, pct), n('earHeight', 'Height', -100, 100, 0)] },
  ] },
  { id: 'hair', label: 'Hair', icon: 'scissors', sections: [
    { label: 'Hair', params: [
      e('hairStyle', 'Style', HAIR_STYLES, 'side'), n('hairLength', 'Length', 0, 100, 25), n('hairCurl', 'Curliness', 0, 100, 10, lr('Straight', 'Coily')), n('hairVolume', 'Volume', 0, 100, 40),
      c('hairColor', 'Color', '#3b2a20', { swatches: HAIR_COLORS }), n('hairHighlight', 'Highlights', 0, 100, 0), c('hairHighlightColor', 'Highlight color', '#b9935c', { swatches: HAIR_COLORS }),
      n('hairGray', 'Gray', 0, 100, 0), n('bangs', 'Bangs', 0, 100, 0), n('hairPart', 'Part', -100, 100, -40, lr('Left', 'Right')), n('hairlineHeight', 'Hairline', -100, 100, 0, lr('Low', 'Receding')),
      n('hairDensity', 'Thickness', 20, 100, 80), n('hairFrizz', 'Frizz', 0, 100, 15),
    ] },
    { label: 'Facial hair', params: [e('beard', 'Style', BEARDS, 'none'), n('beardLength', 'Length', 0, 100, 30), c('beardColor', 'Color', '', { matchHair: true }), n('beardDensity', 'Thickness', 10, 100, 75)] },
    { label: 'Lashes', params: [n('lashLength', 'Eyelashes', 0, 100, 45)] },
  ] },
  { id: 'skin', label: 'Skin', icon: 'palette', sections: [
    { label: 'Skin', params: [
      c('skinColor', 'Skin tone', '#c78a60', { swatches: SKIN_TONES, skin: true }), n('redness', 'Redness', 0, 100, 30), n('freckles', 'Freckles', 0, 100, 0), n('moles', 'Moles', 0, 100, 12),
      n('wrinkles', 'Wrinkles', -100, 100, 0, lr('Fewer', 'More')), n('ageSpots', 'Age spots', 0, 100, 0), n('skinShine', 'Shine', 0, 100, 35, lr('Matte', 'Glossy')), n('skinDetail', 'Pores', 0, 100, 50), n('blush', 'Blush', 0, 100, 0),
    ] },
    { label: 'Makeup', params: [n('eyeshadow', 'Eye shadow', 0, 100, 0), c('eyeshadowColor', 'Shadow color', '#7a5a8a'), n('eyeliner', 'Eyeliner', 0, 100, 0), n('lipstick', 'Lipstick', 0, 100, 0), c('lipstickColor', 'Lipstick color', '#a8323e')] },
  ] },
  { id: 'clothes', label: 'Clothes', icon: 'shirt', sections: [
    { label: 'Top', params: [e('top', 'Top', TOPS, 'tshirt'), c('topColor', 'Color', '#2563eb', { swatches: FABRIC_COLORS }), e('topPattern', 'Pattern', PATTERNS, 'solid'), c('topColor2', 'Second color', '#f8fafc', { swatches: FABRIC_COLORS })] },
    { label: 'Bottom', params: [e('bottom', 'Bottom', BOTTOMS, 'jeans'), c('bottomColor', 'Color', '#1e3a5f', { swatches: FABRIC_COLORS }), n('skirtLength', 'Skirt length', 0, 100, 45)] },
    { label: 'Shoes', params: [e('shoes', 'Shoes', SHOES, 'sneakers'), c('shoeColor', 'Color', '#f8fafc', { swatches: FABRIC_COLORS }), e('socks', 'Socks', SOCKS, 'auto')] },
  ] },
  { id: 'extras', label: 'Extras', icon: 'sparkles', sections: [
    { label: 'Fantasy', params: [
      e('horns', 'Horns', [['none', 'None'], ['small', 'Small'], ['curved', 'Curved'], ['long', 'Long'], ['ram', 'Ram']], 'none'), n('hornLength', 'Horn length', 0, 100, 50), c('hornColor', 'Horn color', '#3a2e26'),
      n('tusks', 'Tusks', 0, 100, 0), e('tail', 'Tail', [['none', 'None'], ['thin', 'Thin'], ['thick', 'Thick'], ['tuft', 'Tufted']], 'none'), n('tailLength', 'Tail length', 0, 100, 60),
    ] },
  ] },
];

/** Every human setting in one flat list. */
export const HUMAN_PARAMS = HUMAN_TABS.flatMap((t) => t.sections.flatMap((s) => s.params));
export const HUMAN_DEFAULTS = Object.fromEntries(HUMAN_PARAMS.map((q) => [q.k, q.def]));
const BY_KEY = new Map(HUMAN_PARAMS.map((q) => [q.k, q]));
export const humanParam = (k) => BY_KEY.get(k);

/** A human's settings with defaults filled in and every number inside its range. */
export function fillHuman(p = {}) {
  const o = { ...HUMAN_DEFAULTS };
  for (const [k, v] of Object.entries(p || {})) {
    const q = BY_KEY.get(k); if (!q) continue;
    if (q.type === 'num') { const x = +v; if (Number.isFinite(x)) o[k] = Math.min(q.max, Math.max(q.min, x)); }
    else if (q.type === 'color') o[k] = typeof v === 'string' && (/^#[0-9a-f]{6}$/i.test(v) || v === '') ? v.toLowerCase() : q.def;
    else if (q.type === 'enum') o[k] = q.options.some(([id]) => id === v) ? v : q.def;
  }
  return o;
}

/* ---------- what a change needs ---------- */
// Changing a setting can need a new body shape (slowest), new hair, new clothes, a repaint of the skin and
// clothes (fast) or only new eyes. The app looks this up so a color slider never waits for a new body.
export const SHAPE_KEYS = new Set(['sex', 'age', 'height', 'weight', 'muscle', 'headSize', 'neckLength', 'neckWidth', 'shoulders', 'chest', 'bust', 'waist', 'hips', 'torsoLength',
  'armLength', 'legLength', 'handSize', 'footSize', 'posture', 'smile', 'browsUp', 'browsDown', 'squint', 'mouthOpen', 'faceWidth', 'faceLength', 'headWidth', 'jawWidth', 'jawShape',
  'jawHeight', 'chinLength', 'chinWidth', 'chinForward', 'cheekbones', 'cheekboneHeight', 'cheeks', 'forehead', 'foreheadSlope', 'browRidge', 'eyeSize', 'eyeSpacing', 'eyeHeight',
  'eyeTilt', 'eyeDepth', 'eyeOpen', 'lidFold', 'browHeight', 'noseLength', 'noseWidth', 'noseBridge', 'noseBridgeWidth', 'noseHump', 'noseTip', 'noseTipAngle', 'noseProjection',
  'nostrils', 'mouthWidth', 'lipUpper', 'lipLower', 'cupidsBow', 'mouthHeight', 'mouthCorners', 'earSize', 'earAngle', 'earPoint', 'earLobe', 'earHeight', 'shoes', 'horns',
  'hornLength', 'tusks', 'tail', 'tailLength']);
export const HAIR_KEYS = new Set(['hairStyle', 'hairLength', 'hairCurl', 'hairVolume', 'bangs', 'hairPart', 'hairlineHeight', 'hairDensity', 'hairFrizz', 'beard', 'beardLength', 'beardDensity', 'lashLength', 'browThick', 'browArch']);
export const CLOTH_KEYS = new Set(['top', 'bottom', 'skirtLength']);
export const EYE_KEYS = new Set(['eyeColor', 'pupil', 'eyeGlow']);
const HAIR_COLOR_KEYS = new Set(['hairColor', 'hairHighlight', 'hairHighlightColor', 'hairGray', 'beardColor', 'browColor']);
const ALSO_PAINT = new Set(['hairStyle', 'hairDensity', 'hairlineHeight', 'beard', 'beardDensity', 'browThick', 'browArch', 'hairColor', 'hairGray', 'beardColor', 'browColor']);
const CLOTH_PAINT = new Set(['topColor', 'topColor2', 'topPattern', 'bottomColor']);

/** The settings that decide a human's body shape (what the mesh worker remembers its last body by). */
export const humanShape = (p) => Object.fromEntries([...SHAPE_KEYS].map((k) => [k, p[k]]));

/** What has to be redone after these settings change. */
export function humanNeeds(keys) {
  const n = { shape: false, hair: false, clothes: false, skin: false, cloth: false, hairColor: false, eyes: false };
  for (const k of keys) {
    if (SHAPE_KEYS.has(k)) n.shape = true;
    if (HAIR_KEYS.has(k)) n.hair = true;
    if (CLOTH_KEYS.has(k)) n.clothes = true;
    if (EYE_KEYS.has(k)) n.eyes = true;
    if (HAIR_COLOR_KEYS.has(k)) n.hairColor = true;
    if (CLOTH_PAINT.has(k)) n.cloth = true;
    if (ALSO_PAINT.has(k) || !(SHAPE_KEYS.has(k) || HAIR_KEYS.has(k) || CLOTH_KEYS.has(k) || EYE_KEYS.has(k) || HAIR_COLOR_KEYS.has(k) || CLOTH_PAINT.has(k))) n.skin = true;
  }
  if (n.shape) Object.assign(n, { hair: true, clothes: true, skin: true, cloth: true, hairColor: true });
  return n;
}
