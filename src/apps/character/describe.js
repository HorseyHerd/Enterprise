// Enterprise Character: turn a few words into slider settings, on this device and without a language model.
// "Old fisherman with a gray beard", "elf archer with long silver hair", "make her taller with curly red hair
// and a scar on the left cheek". It knows ages, heights, builds, hair styles, lengths, curls and colors, beards,
// eyes, skin, faces, expressions, clothes, fantasy features and scars; whatever it doesn't know it reports back.
import { HUMAN_DEFAULTS, fillHuman, EXPRESSIONS } from './params.js';
import { HUMAN_PRESETS, spotLabel } from './presets.js';
import { typicalHeight } from './human.js';

export const EXAMPLES = ['Old fisherman with a gray beard', 'Elf archer with long silver hair', 'Young woman with curly red hair and freckles', 'Tall muscular man with a shaved head', 'Orc warrior with a scar over the left eye', 'Little girl with pigtails'];

const HAIR_HEX = {
  black: '#141110', 'jet black': '#0b0a0a', 'dark brown': '#2a1e17', brown: '#4b3222', brunette: '#3a271b', chestnut: '#5a3420', 'light brown': '#74522f', 'dark blond': '#9c7a4f', 'dirty blond': '#9c7a4f',
  blond: '#cdac72', golden: '#d2a650', honey: '#b8863f', platinum: '#e8ddc2', silver: '#c9c9cf', red: '#b0522a', ginger: '#b8592a', copper: '#b0522a', auburn: '#7e2f17', strawberry: '#c98552',
  gray: '#9a9895', white: '#e9e7e2', blue: '#2c3e8f', green: '#2f7a4a', pink: '#e26fa8', purple: '#6b3fa0', violet: '#6b3fa0', teal: '#1f8a8a', orange: '#d9772b',
};
const EYE_HEX = { brown: '#5a3a22', 'dark brown': '#2f1d10', hazel: '#7c6b3a', green: '#4f7a48', blue: '#4a7bb0', 'light blue': '#7aa7d6', 'ice blue': '#a9c9e8', gray: '#7f8f9c', amber: '#a8762a', violet: '#6b4f8a', purple: '#6b4f8a', red: '#b3261e', yellow: '#c9a227', gold: '#c9a227', golden: '#c9a227', black: '#141110', white: '#e9e7e2', orange: '#d9772b', pink: '#d86a9a' };
const SKIN_HEX = {
  porcelain: '#f7dfcf', pale: '#f1cbb1', fair: '#f1cbb1', light: '#e2b190', olive: '#c09060', medium: '#c78a60', tan: '#b5774e', tanned: '#b5774e', bronze: '#9e6340', brown: '#875234', 'dark brown': '#6e3f26',
  dark: '#6e3f26', deep: '#57301d', ebony: '#432415', black: '#432415', green: '#5d7a3a', blue: '#4a6fa5', gray: '#8a8d91', red: '#a0392b', purple: '#6b4f8a', white: '#e8e4df', gold: '#c9a24a', golden: '#c9a24a', orange: '#d9772b', pink: '#e3a1a8', yellow: '#d9c26a',
};
const CLOTH_HEX = {
  black: '#141110', white: '#f8fafc', gray: '#64748b', 'dark gray': '#3f3f46', 'light gray': '#cbd5e1', silver: '#cbd5e1', red: '#dc2626', 'dark red': '#7f1d1d', maroon: '#7f1d1d', burgundy: '#7a1f33', crimson: '#b91c1c',
  pink: '#ec4899', orange: '#f97316', yellow: '#facc15', gold: '#ca8a04', golden: '#ca8a04', green: '#16a34a', 'dark green': '#14532d', olive: '#56603f', khaki: '#a89a6a', lime: '#84cc16', teal: '#0f766e', turquoise: '#14b8a6',
  blue: '#2563eb', 'light blue': '#93c5fd', 'dark blue': '#1e3a8a', navy: '#1e3a5f', purple: '#7c3aed', violet: '#7c3aed', lavender: '#c4b5fd', brown: '#7c4a25', tan: '#c8a27a', beige: '#e7d8bd', cream: '#f5efe0',
  denim: '#3b5b8a', charcoal: '#333842',
};
const COLOR_WORDS = new Set([...Object.keys(HAIR_HEX), ...Object.keys(EYE_HEX), ...Object.keys(SKIN_HEX), ...Object.keys(CLOTH_HEX), 'grey', 'blonde', 'redhead']);
const SINGLE_COLORS = [...COLOR_WORDS].filter((w) => !w.includes(' '));

const STOP = new Set('a an the and or with of in on at to for from by as is are was be been being who that which this these those very really quite little bit some few more less much much make made give it its them they their there here has have having her his him he she i me my your you our we but so than then into onto over under like look looks looking person someone character also plus about just kind sort type style wearing wears wear dressed dressing has been one two side both new old-looking ish pair set'.split(' '));
const NUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const DECADE = { teens: 15, twenties: 25, thirties: 35, forties: 45, fifties: 55, sixties: 65, seventies: 75, eighties: 85, nineties: 92 };

/** Presets a description can start from, by the words that name them. */
const PRESET_WORDS = [
  ['elf', ['elf', 'elven', 'elvish', 'elves']], ['dwarf', ['dwarf', 'dwarven', 'dwarves']], ['orc', ['orc', 'orcs', 'orcish']], ['goblin', ['goblin', 'goblins', 'imp']], ['troll', ['troll', 'trolls', 'ogre']],
  ['vampire', ['vampire', 'vampires', 'vampiric']], ['zombie', ['zombie', 'zombies', 'undead', 'ghoul']], ['alien', ['alien', 'aliens', 'extraterrestrial']], ['demon', ['demon', 'demons', 'devil', 'demonic', 'fiend']],
  ['faun', ['faun', 'satyr']], ['villain', ['villain', 'bad guy', 'evil mastermind', 'henchman']], ['detective', ['detective', 'investigator', 'inspector', 'sleuth']], ['scientist', ['scientist', 'professor', 'researcher', 'inventor']],
  ['soldier', ['soldier', 'marine', 'army', 'military', 'commando', 'trooper']], ['office', ['office worker', 'secretary', 'clerk', 'accountant', 'receptionist']], ['farmer', ['farmer', 'rancher']],
  ['heroine', ['heroine', 'action heroine', 'superheroine']], ['hero', ['action hero', 'hero', 'superhero']], ['athlete', ['athlete', 'sprinter', 'bodybuilder']], ['grandma', ['grandma', 'grandmother', 'granny', '(?<!years? )old lady', '(?<!years? )old woman']],
  ['grandpa', ['grandpa', 'grandfather', '(?<!years? )old man', 'grandad', 'granddad']], ['bigtall', ['big and tall']],
];
/** Jobs and types that suggest clothes and a look, without a preset of their own. */
const ROLES = [
  [['fisherman', 'sailor', 'sea captain', 'captain', 'fisher'], { top: 'sweater', topColor: '#1e3a5f', bottom: 'pants', bottomColor: '#3f3f46', shoes: 'boots', shoeColor: '#2a241c', beard: 'full', redness: 55, wrinkles: 25 }, { age: 58, sex: 88 }],
  [['cowboy', 'cowgirl', 'rancher'], { top: 'shirt', topPattern: 'checks', topColor: '#7f1d1d', topColor2: '#e7d8bd', bottom: 'jeans', shoes: 'boots', shoeColor: '#7c4a25', skinColor: '#c78a60' }],
  [['pirate', 'buccaneer'], { top: 'shirt', topColor: '#f5efe0', bottom: 'pants', bottomColor: '#3a2a1f', shoes: 'boots', shoeColor: '#1f1f1f', beard: 'full', beardLength: 55 }, { sex: 85 }],
  [['knight', 'warrior', 'gladiator', 'barbarian', 'viking'], { muscle: 78, top: 'longsleeve', topColor: '#3f3f46', bottom: 'pants', bottomColor: '#3a2a1f', shoes: 'boots', shoeColor: '#2a241c' }],
  [['archer', 'ranger', 'hunter'], { muscle: 55, top: 'longsleeve', topColor: '#14532d', bottom: 'pants', bottomColor: '#3a2a1f', shoes: 'boots', shoeColor: '#3a2a1f' }],
  [['wizard', 'sorcerer', 'mage', 'warlock'], { top: 'dress', topColor: '#312e81', bottom: 'pants', shoes: 'boots', shoeColor: '#3a2a1f', beard: 'full', beardLength: 95, hairStyle: 'long', hairLength: 75, hairGray: 90, wrinkles: 40 }, { age: 75, sex: 90 }],
  [['witch', 'sorceress', 'enchantress'], { top: 'dress', topColor: '#141110', bottom: 'leggings', bottomColor: '#141110', shoes: 'boots', shoeColor: '#141110', hairStyle: 'long', hairLength: 75 }, { sex: 10 }],
  [['nurse', 'doctor', 'surgeon', 'medic', 'paramedic'], { top: 'tshirt', topColor: '#0f766e', bottom: 'pants', bottomColor: '#0f766e', shoes: 'sneakers', shoeColor: '#f8fafc' }],
  [['chef', 'cook', 'baker'], { top: 'shirt', topColor: '#f8fafc', bottom: 'pants', bottomColor: '#141110', shoes: 'dress', shoeColor: '#141110' }],
  [['businessman', 'businesswoman', 'executive', 'ceo', 'lawyer', 'banker', 'politician', 'manager', 'boss'], { top: 'shirt', topColor: '#f8fafc', bottom: 'pants', bottomColor: '#1f2937', shoes: 'dress', shoeColor: '#141110' }],
  [['student', 'gamer', 'programmer', 'coder', 'hacker'], { top: 'hoodie', topColor: '#64748b', bottom: 'jeans', shoes: 'sneakers' }],
  [['runner', 'jogger', 'basketball player', 'footballer', 'soccer player', 'tennis player'], { muscle: 65, weight: 22, top: 'tank', bottom: 'shorts', shoes: 'sneakers' }],
  [['punk', 'rocker', 'rock star', 'biker'], { top: 'tshirt', topColor: '#141110', bottom: 'jeans', bottomColor: '#1f2937', shoes: 'boots', shoeColor: '#141110' }],
  [['goth'], { top: 'longsleeve', topColor: '#141110', bottom: 'skirt', bottomColor: '#141110', shoes: 'boots', shoeColor: '#141110', skinColor: '#f1cbb1', eyeliner: 80, lipstick: 70, lipstickColor: '#3b0d1a', hairColor: '#141110' }],
  [['surfer', 'lifeguard', 'beach'], { top: 'tank', bottom: 'shorts', shoes: 'barefoot', skinColor: '#b5774e', hairColor: '#cdac72' }],
  [['hipster', 'lumberjack'], { top: 'shirt', topPattern: 'checks', topColor: '#991b1b', topColor2: '#141110', bottom: 'jeans', shoes: 'boots', shoeColor: '#7c4a25', beard: 'full', beardLength: 50 }],
  [['blacksmith', 'smith', 'miner', 'woodcutter', 'farmhand'], { muscle: 78, top: 'tank', topColor: '#3f3f46', bottom: 'pants', bottomColor: '#3a2a1f', shoes: 'boots', shoeColor: '#2a241c', redness: 50 }],
  [['teacher', 'librarian'], { top: 'sweater', topColor: '#a16207', bottom: 'pants', bottomColor: '#3f3f46', shoes: 'dress', shoeColor: '#3a2a1f' }],
  [['mechanic', 'builder', 'construction worker', 'plumber', 'worker'], { muscle: 60, top: 'tshirt', topColor: '#64748b', bottom: 'jeans', shoes: 'boots', shoeColor: '#7c4a25' }],
  [['king', 'queen', 'prince', 'princess', 'royal', 'noble'], { top: 'dress', topColor: '#7a1f33', bottom: 'pants', bottomColor: '#141110', shoes: 'dress', shoeColor: '#141110' }],
  [['monk', 'priest', 'nun'], { top: 'dress', topColor: '#7c4a25', bottom: 'pants', bottomColor: '#3a2a1f', shoes: 'barefoot' }],
  [['dancer', 'ballerina', 'gymnast', 'yoga'], { weight: 15, muscle: 50, top: 'tank', bottom: 'leggings', shoes: 'barefoot' }],
];

const SPOT_WORDS = [
  ['forehead', ['forehead', 'brow line', 'temple']], ['eye', ['eye', 'eyes', 'eyelid']], ['brow', ['eyebrow', 'brow', 'eyebrows']], ['cheek', ['cheek', 'cheekbone', 'face']], ['nose', ['nose']],
  ['lip', ['lip', 'lips', 'mouth']], ['chin', ['chin']], ['jaw', ['jaw', 'jawline']], ['neck', ['neck', 'throat']], ['chest', ['chest', 'pec', 'breast']], ['belly', ['belly', 'stomach', 'abdomen', 'tummy', 'side']],
  ['back', ['back', 'shoulder blade']], ['forearm', ['forearm', 'wrist']], ['arm', ['arm', 'arms', 'upper arm', 'bicep', 'shoulder']], ['hand', ['hand', 'hands', 'knuckles']], ['knee', ['knee', 'knees']], ['thigh', ['thigh', 'leg', 'legs']],
];
const PAIRED = { eye: 'eyeL', brow: 'browL', cheek: 'cheekL', jaw: 'jawL', forearm: 'forearmL', arm: 'armL', hand: 'handL', knee: 'kneeL', thigh: 'thighL' }; // L becomes R for "right"

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const clampN = (v, a, b) => Math.max(a, Math.min(b, Math.round(v)));

/**
 * Settings from a description. base: the settings to start from (defaults for a new character, the current
 * ones for edit). opts.edit: words like "older" and "taller" change the current values, and the presets aren't
 * used. Returns { params, scars: [{ at, type, length?, age? }], name, preset, understood: [...], unknown: [...] }.
 */
export function describeToParams(text, base = HUMAN_DEFAULTS, { edit = false } = {}) {
  const raw = String(text || '').slice(0, 600);
  const s = ' ' + raw.toLowerCase().replace(/[’‘`]/g, "'").replace(/[“”]/g, '"').replace(/grey/g, 'gray').replace(/blonde/g, 'blond').replace(/moustache/g, 'mustache').replace(/-/g, ' ')
    .replace(/[^a-z0-9'".\s]/g, ' ').replace(/(?<!\d)\.|\.(?!\d)/g, ' ').replace(/(?<![a-z0-9])'|'(?![a-z0-9"])/g, ' ').replace(/(?<![\d'])"/g, ' ').replace(/\s+/g, ' ') + ' ';
  const used = []; // [start, end] spans of s that some rule understood
  const understood = [];
  const take = (re, fn) => {
    const rx = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g'); let m;
    while ((m = rx.exec(s))) {
      const end = m.index + m[0].length;
      if (fn(m) === false) { rx.lastIndex = m.index + 1; continue; }
      used.push([m.index, end]); rx.lastIndex = Math.max(m.index + 1, m[0].endsWith(' ') ? end - 1 : end);
    }
  };
  const no = (word) => has(new RegExp(` (?:no|without(?: a| an| any)?|not) (?:${word}) `));
  const has = (re) => re.test(s);
  const w = (list) => new RegExp(` (?:${list.map((x) => x.replace(/ /g, '\\s')).join('|')}) `);

  let p = { ...fillHuman(base) }; let preset = null; const scars = [];
  if (!edit) {
    for (const [id, words] of PRESET_WORDS) if (has(w(words))) { preset = HUMAN_PRESETS.find((x) => x.id === id); break; }
    if (preset) { p = fillHuman({ ...HUMAN_DEFAULTS, ...preset.params }); for (const sc of preset.scars || []) scars.push({ ...sc }); understood.push(preset.label); for (const [id, words] of PRESET_WORDS) if (id === preset.id) take(w(words), () => {}); }
  }
  const start = { ...p };
  const set = (o, label) => { Object.assign(p, o); if (label) understood.push(label); };

  /* ----- who: gender and age ----- */
  const FEM = ['woman', 'women', 'female', 'girl', 'girls', 'lady', 'ladies', 'mother', 'mom', 'mum', 'daughter', 'wife', 'queen', 'princess', 'sister', 'aunt', 'grandma', 'grandmother', 'granny', 'actress', 'heroine', 'witch', 'sorceress', 'businesswoman', 'cowgirl', 'nun', 'ballerina', 'feminine', 'gal', 'maiden', 'bride'];
  const MASC = ['man', 'men', 'male', 'boy', 'boys', 'guy', 'gentleman', 'father', 'dad', 'son', 'husband', 'king', 'prince', 'brother', 'uncle', 'grandpa', 'grandfather', 'actor', 'hero', 'wizard', 'businessman', 'fisherman', 'cowboy', 'monk', 'masculine', 'dude', 'lad', 'groom', 'lumberjack', 'sorcerer', 'warlock', 'viking'];
  let sexSet = false;
  take(/ (?:androgynous|non ?binary|gender neutral|genderless) /, () => { set({ sex: 50 }, 'androgynous'); sexSet = true; });
  if (!sexSet) take(w(FEM), (m) => { if (sexSet) return; set({ sex: m[0].includes('feminine') && edit ? Math.min(p.sex, 25) : 12 }, 'female'); sexSet = true; });
  if (!sexSet) take(w(MASC), (m) => { if (sexSet) return; set({ sex: m[0].includes('masculine') && edit ? Math.max(p.sex, 75) : 88 }, 'male'); sexSet = true; });
  if (!sexSet && !edit) { if (has(/ (?:she|her|hers|herself) /)) set({ sex: 12 }); else if (has(/ (?:he|him|his|himself) /)) set({ sex: 88 }); }

  let ageSet = false;
  const setAge = (a, label) => { p.age = clampN(a, 2, 100); ageSet = true; understood.push(label || `${p.age} years old`); };
  take(/ (\d{1,3}|[a-z]+(?: [a-z]+)?) ?(?:years? old|yrs? old|year old|yo|years of age) /, (m) => { const n = toNum(m[1]); if (n == null) return false; setAge(n); });
  take(/ (?:aged?|age) (\d{1,3}) /, (m) => setAge(+m[1]));
  take(/ (?:in (?:her|his|their|the) )?(?:early |late |mid )?(\d0)s /, (m) => { const d = +m[1]; if (d < 10 || d > 90) return false; setAge(d + (m[0].includes('early') ? 2 : m[0].includes('late') ? 8 : 5)); });
  take(/ (?:in (?:her|his|their|the) )?(?:early |late |mid )?(teens|twenties|thirties|forties|fifties|sixties|seventies|eighties|nineties) /, (m) => setAge(DECADE[m[1]] + (m[0].includes('early') ? -3 : m[0].includes('late') ? 3 : 0)));
  if (!ageSet) {
    const notThing = '(?! (?:scars?|wounds?|burns?|injury|injuries|clothes|shirt|jeans|sweater|boots|shoes|coat|jacket|hat|man|woman|lady))';
    const A = [[/ (?:newborn|infant|baby|babies) /, 2, 'baby'], [/ (?:toddler) /, 3, 'toddler'], [/ (?:little (?:girl|boy|kid|child)|small child) /, 7, 'young child'], [/ (?:child|kid|kids|children|schoolgirl|schoolboy) /, 9, 'child'],
      [/ (?:pre ?teen|tween) /, 12, 'preteen'], [/ (?:teen|teenager|teenage|adolescent|high school(?:er)?) /, 16, 'teenager'], [/ (?:middle aged|middle age|mature) /, 48, 'middle-aged'], [/ (?:young adult|college) /, 21, 'young adult'],
      [new RegExp(` (?:very old|ancient|elderly|aged|centenarian)${notThing} `), 84, 'elderly'], [new RegExp(` (?:old|senior|retired|retiree|grandma|grandpa|grandmother|grandfather|granny)${notThing} `), 70, 'old']];
    for (const [re, a, label] of A) { if (has(re)) { if (!edit || !/older|younger/.test(s)) { take(re, () => {}); setAge(a, label); } break; } }
    if (!ageSet && !edit) {
      if (has(/ (?:girl|boy) /) && !preset) { take(/ (?:girl|boy) /, () => {}); setAge(9, 'child'); }
      else if (has(/ young /)) { take(/ young /, () => {}); setAge(23, 'young'); }
    }
  }
  if (edit) {
    take(/ (?:much|a lot|way) older /, () => setAge(p.age + 25, 'much older'));
    take(/ (?:much|a lot|way) younger /, () => setAge(p.age - 20, 'much younger'));
    take(/ (?:a (?:bit|little) )?older /, (m) => { if (ageSet && !m[0].includes('bit')) return false; setAge(p.age + (m[0].includes('bit') || m[0].includes('little') ? 7 : 15), 'older'); });
    take(/ (?:a (?:bit|little) )?younger /, (m) => setAge(p.age - (m[0].includes('bit') || m[0].includes('little') ? 6 : 12), 'younger'));
    if (!ageSet) take(/ young /, () => setAge(Math.min(p.age, 24), 'young'));
  }
  // grown-ups and children have different heights: follow the new age at the same tallness
  if (p.age !== start.age || p.sex !== start.sex) {
    const was = typicalHeight(start.age, start.sex / 100), now = typicalHeight(p.age, p.sex / 100);
    const rel = !edit && !preset ? 1 : Math.max(0.85, Math.min(1.15, start.height / was)); p.height = clampN(now * rel, 60, 230);
    if (p.age < 13 && start.age >= 13) { p.bust = 10; if (p.beard !== 'none') p.beard = 'none'; p.wrinkles = Math.min(p.wrinkles, 0); }
    if (p.age > 55 && start.age <= 55) { p.wrinkles = Math.max(p.wrinkles, Math.round((p.age - 50) * 0.8)); p.hairGray = Math.max(p.hairGray, Math.round((p.age - 45) * 1.6)); }
  }

  /* ----- size ----- */
  const typ = () => typicalHeight(p.age, p.sex / 100); let heightSet = false; const setH = (cm) => { p.height = clampN(cm, 60, 230); heightSet = true; understood.push(`${p.height} cm tall`); };
  take(/ (\d)(?:'| ?ft| ?foot| ?feet)(?: ?(\d{1,2})(?:"|''| ?in| ?inches?)?)? /, (m) => { const cm = (+m[1] * 12 + (+m[2] || 0)) * 2.54; if (cm < 60 || cm > 240) return false; setH(cm); });
  take(/ (\d{2,3}) ?(?:cm|centimeters?|centimetres?) /, (m) => { const v = +m[1]; if (v < 60 || v > 240) return false; setH(v); });
  take(/ ([12][.,]\d{1,2}) ?(?:m|meters?|metres?) /, (m) => { const v = parseFloat(m[1].replace(',', '.')) * 100; if (v < 60 || v > 240) return false; setH(v); });
  const sizeWord = (fn) => (m) => { if (heightSet) return; fn(m); };
  const notBody = '(?! ?(?:hair|haired|beard|bearded|sleeves?|sleeved|skirt|dress|nails|lashes|stubble|mustache|cut|bob|crop|tail|horns?|neck|legs?|arms?|torso|nose|chin|face|ears?|tusks?))';
  take(new RegExp(` (?:very|extremely|really) (?:tall|towering)${notBody} `), sizeWord(() => { p.height = clampN(typ() * 1.13, 60, 230); understood.push('very tall'); }));
  take(new RegExp(` (?:giant|gigantic|huge|enormous)${notBody} `), sizeWord(() => { p.height = clampN(Math.max(typ() * 1.2, 205), 60, 230); p.weight = Math.max(p.weight, 55); understood.push('giant'); }));
  take(new RegExp(` (?:tall|lanky|towering)${notBody} `), sizeWord(() => { if (!edit || p.height < typ() * 1.06) p.height = clampN(typ() * 1.07, 60, 230); understood.push('tall'); }));
  take(new RegExp(` (?:very|extremely|really) (?:short|small|petite)${notBody} `), sizeWord(() => { p.height = clampN(typ() * 0.86, 60, 230); understood.push('very short'); }));
  take(new RegExp(` (?:tiny|miniature|halfling)${notBody} `), sizeWord(() => { p.height = clampN(typ() * 0.72, 60, 230); understood.push('tiny'); }));
  take(new RegExp(` (?:short|petite)${notBody}(?! ?(?:and|with)? ?(?:curly|straight|wavy|spiky|black|brown|blond|red|gray|white|dark|light) ?hair) `), sizeWord(() => { if (!edit || p.height > typ() * 0.95) p.height = clampN(typ() * 0.93, 60, 230); understood.push('short'); }));
  take(/ (?:a (?:bit|little) )?taller /, (m) => { p.height = clampN(p.height + (m[0].includes('bit') || m[0].includes('little') ? 4 : 9), 60, 230); understood.push('taller'); });
  take(/ (?:a (?:bit|little) )?shorter(?! ?(?:hair|beard|skirt|sleeves)) /, (m) => { p.height = clampN(p.height - (m[0].includes('bit') || m[0].includes('little') ? 4 : 9), 60, 230); understood.push('shorter'); });

  /* ----- build ----- */
  take(/ (?:very |extremely )?(?:skinny|thin|slim|slender|lean|skeletal|gaunt|scrawny|wiry)(?! ?(?:lips|nose|eyebrows|brows|mustache|beard|hair|face)) /, (m) => { set({ weight: m[0].includes('very') || /skeletal|gaunt|scrawny/.test(m[0]) ? 4 : 14 }, 'thin'); if (/gaunt|skeletal/.test(m[0])) p.cheeks = 70; });
  take(/ (?:chubby|plump|curvy|round|portly|pudgy|stout)(?! ?(?:face|cheeks|nose|eyes)) /, (m) => { set({ weight: 62 }, m[0].trim()); if (m[0].includes('curvy')) { p.hips = 118; p.bust = Math.max(p.bust, 55); p.waist = 100; } });
  take(/ (?:very |extremely )?(?:fat|heavy|heavyset|overweight|obese|bulky|rotund|beer belly)(?! ?(?:nose|eyes|ears|lips|hair|beard|smile|grin|head|hands|feet|chin|forehead|cheeks|horns|tusks|eyebrows|brows|lidded|boots|metal)) /, (m) => set({ weight: m[0].includes('very') || /obese|rotund/.test(m[0]) ? 92 : 76 }, 'heavy'));
  take(/ (?:big|large|huge) (?:man|guy|woman|lady|person|fellow|build|frame|body) /, () => set({ weight: Math.max(p.weight, 62), muscle: Math.max(p.muscle, 55) }, 'big build'));
  take(/ (?:stocky|burly|thickset|broad|brawny)(?! ?(?:nose|face|shoulders?|shouldered|chest)) /, () => set({ weight: Math.max(p.weight, 52), muscle: Math.max(p.muscle, 62), shoulders: 112 }, 'stocky'));
  take(/ (?:very |extremely )?(?:muscular|buff|ripped|jacked|strong|athletic|toned|bodybuilder|powerful|beefy|hulking)(?! ?(?:jaw|chin|nose|brows?)) /, (m) => set({ muscle: m[0].includes('very') || /ripped|jacked|bodybuilder|hulking/.test(m[0]) ? 95 : /toned|athletic/.test(m[0]) ? 65 : 82 }, 'muscular'));
  take(/ (?:weak|frail|feeble|soft|delicate|fragile)(?! ?(?:jaw|chin|features|skin|voice)) /, () => set({ muscle: 12 }, 'frail'));
  take(/ (?:broad|wide) shoulders?(?:ed)? /, () => set({ shoulders: 120 }, 'broad shoulders'));
  take(/ (?:narrow|small) shoulders?(?:ed)? /, () => set({ shoulders: 85 }, 'narrow shoulders'));
  take(/ (?:hunched|stooped|slouch(?:ing|ed)?|hunchback) /, () => set({ posture: 70 }, 'stooped'));
  take(/ (?:upright|straight backed|good posture|proud) /, () => set({ posture: -40 }, 'upright'));
  take(/ long legs?(?:ged)? /, () => set({ legLength: 112 }, 'long legs'));
  take(/ short legs?(?:ged)? /, () => set({ legLength: 90 }, 'short legs'));
  take(/ long arms? /, () => set({ armLength: 110 }, 'long arms'));
  take(/ (?:big|large) head /, () => set({ headSize: 116 }, 'big head'));
  take(/ (?:small|tiny) head /, () => set({ headSize: 88 }, 'small head'));
  take(/ (?:long|thick|thin|short) neck /, (m) => set(m[0].includes('long') ? { neckLength: 130 } : m[0].includes('thick') ? { neckWidth: 130 } : m[0].includes('thin') ? { neckWidth: 82 } : { neckLength: 75 }, m[0].trim()));
  if (edit) {
    take(/ (?:a (?:bit|little) )?(?:thinner|slimmer|skinnier|leaner) /, (m) => set({ weight: clampN(p.weight - (m[0].includes('bit') ? 8 : 16), 0, 100) }, 'thinner'));
    take(/ (?:a (?:bit|little) )?(?:heavier|fatter|bigger|chubbier|larger) /, (m) => set({ weight: clampN(p.weight + (m[0].includes('bit') ? 8 : 16), 0, 100) }, 'heavier'));
    take(/ (?:more muscular|stronger|more muscle|buffer) /, () => set({ muscle: clampN(p.muscle + 20, 0, 100) }, 'more muscular'));
    take(/ (?:less muscular|weaker|less muscle) /, () => set({ muscle: clampN(p.muscle - 20, 0, 100) }, 'less muscular'));
    take(/ more (?:feminine|female) /, () => set({ sex: clampN(p.sex - 25, 0, 100) }, 'more feminine'));
    take(/ more (?:masculine|male|manly) /, () => set({ sex: clampN(p.sex + 25, 0, 100) }, 'more masculine'));
  }

  /* ----- hair ----- */
  const STYLE = [[/ (?:bald|bald headed|hairless|no hair|shaved head|shaven head|shaved scalp|clean shaven head) /, 'bald'], [/ (?:buzz ?cut|crew ?cut|buzzed|military cut|cropped short) /, 'buzz'],
    [/ (?:mohawk|mohican) /, 'mohawk'], [/ undercut /, 'undercut'], [/ (?:slicked back|slick(?:ed)?|greased back) /, 'slick'], [/ (?:quiff|pompadour) /, 'quiff'], [/ (?:spiky|spikes|spiked) /, 'spiky'],
    [/ (?:afro|fro) /, 'afro'], [/ (?:locs|dreadlocks|dreads|locks of dread) /, 'locs'], [/ (?:pigtails|two ponytails|bunches|twin tails) /, 'pigtails'], [/ (?:ponytail|pony tail) /, 'ponytail'],
    [/ (?:bun|top ?knot|chignon|updo) /, 'bun'], [/ (?:braid|braids|braided|plait|plaits|plaited|cornrows)(?!(?: [a-z]+)? (?:beard|mustache)) /, 'braid'], [/ (?:bob|bob cut|bobbed) /, 'bob'], [/ (?:side part(?:ed)?|parted|combed) /, 'side'],
    [/ (?:shoulder length|medium length|mid length) /, 'shoulder'], [/ (?:curly top) /, 'curlytop']];
  let styleSet = false;
  for (const [re, id] of STYLE) take(re, () => { if (styleSet && id !== 'bald') return false; p.hairStyle = id; styleSet = true; understood.push(`${id === 'side' ? 'side part' : id} hair`); if (id === 'shoulder') p.hairLength = Math.max(p.hairLength, 45); });
  const hairNoun = '(?:hair|haired|locks|mane|tresses|hairstyle|hairdo)';
  take(new RegExp(` (?:very |extremely |really )?long(?: [a-z]+){0,2}? ${hairNoun} `), (m) => { const vl = /very|extremely|really/.test(m[0]); if (!styleSet || !['ponytail', 'braid', 'pigtails', 'locs', 'bun'].includes(p.hairStyle)) p.hairStyle = p.hairStyle === 'locs' ? 'locs' : 'long'; p.hairLength = vl ? 95 : 75; styleSet = true; lengthSet = true; understood.push(vl ? 'very long hair' : 'long hair'); });
  let lengthSet = false;
  take(new RegExp(` (?:very |extremely )?short(?: [a-z]+){0,2}? ${hairNoun} `), (m) => { if (!styleSet && (['long', 'shoulder', 'ponytail', 'braid', 'pigtails', 'bun'].includes(p.hairStyle) || (p.sex < 45 && p.hairStyle === 'side'))) p.hairStyle = p.sex < 45 ? 'bob' : 'crop'; p.hairLength = /very|extremely/.test(m[0]) ? 5 : 15; lengthSet = true; understood.push('short hair'); });
  take(/ (?:longer) (?:hair)? /, () => { p.hairLength = clampN(p.hairLength + 20, 0, 100); if (['bald', 'buzz', 'crop'].includes(p.hairStyle)) p.hairStyle = 'shoulder'; understood.push('longer hair'); });
  take(/ shorter hair /, () => { p.hairLength = clampN(p.hairLength - 20, 0, 100); understood.push('shorter hair'); });
  take(/ (?:very curly|tight curls|coily|kinky|corkscrew|ringlets) /, () => { p.hairCurl = 95; understood.push('coily hair'); curlStyle(); });
  const curlStyle = () => { if (styleSet || !['side', 'slick', 'crop', 'quiff'].includes(p.hairStyle)) return; if (p.sex < 45) { p.hairStyle = 'shoulder'; p.hairLength = Math.max(p.hairLength, 45); } else p.hairStyle = 'curlytop'; };
  take(/ (?:curly|curls|curled|permed) /, () => { p.hairCurl = Math.max(p.hairCurl, 75); understood.push('curly hair'); curlStyle(); });
  take(/ (?:wavy|waves|tousled|beachy) /, () => { p.hairCurl = 42; understood.push('wavy hair'); });
  take(/ (?:straight|sleek|silky)(?= ?(?:[a-z]+ )?(?:hair|locks)) /, () => { p.hairCurl = 3; p.hairFrizz = 5; understood.push('straight hair'); });
  take(/ (?:messy|frizzy|wild|unkempt|scruffy|disheveled|dishevelled|bed ?head|windswept) /, () => { p.hairFrizz = 70; p.hairVolume = Math.max(p.hairVolume, 60); understood.push('messy hair'); });
  take(/ (?:big|voluminous|full|thick|bushy|poofy) (?:hair|locks|mane) /, () => { p.hairVolume = 80; p.hairDensity = 100; understood.push('full hair'); });
  take(/ (?:thin|thinning|sparse|wispy) hair /, () => { p.hairDensity = 35; understood.push('thin hair'); });
  take(/ (?:receding|balding|receding hairline|widow's peak) /, () => { p.hairlineHeight = 70; understood.push('receding hairline'); });
  take(/ (?:bangs|fringe) /, () => { p.bangs = 70; understood.push('bangs'); });
  take(/ (?:highlights|streaks|streaked|frosted tips) /, () => { p.hairHighlight = 55; understood.push('highlights'); });

  // a woman or girl described without a hairstyle gets a longer one than the default side part
  if (!edit && !preset && !styleSet && !lengthSet && p.sex < 40 && p.hairStyle === HUMAN_DEFAULTS.hairStyle) { p.hairStyle = p.age < 13 ? 'ponytail' : 'shoulder'; p.hairLength = Math.max(p.hairLength, 45); }
  if (!edit && !preset && sexSet && p.sex < 40 && p.age >= 15 && p.bust === HUMAN_DEFAULTS.bust) p.bust = 45;

  /* ----- colors: each color goes with the next thing it describes ----- */
  const colorRe = new RegExp(` (?:(very|light|dark|bright|pale|deep|jet|ice|dirty|strawberry|salt and pepper) )?(${SINGLE_COLORS.join('|')}|salt and pepper)(?:ish|ed)?((?: (?:and )?[a-z]+){0,3}?) (hair|haired|beard|bearded|mustache|goatee|stubble|eyes?|eyed|skin|skinned|complexion|eyebrows?|brows|lips|lipstick|eyeshadow|horns?|shirt|t ?shirt|tee|top|blouse|sweater|jumper|hoodie|jacket|coat|dress|gown|robe|tank top|vest|pants|trousers|jeans|shorts|skirt|leggings|tights|shoes|boots|sneakers|trainers|heels|outfit|clothes|scales|fur) `);
  take(colorRe, (m) => {
    const mod = m[1] || '', col = m[2], between = m[3] || '', noun = m[4];
    if (between.split(' ').some((x) => ['with', 'in', 'wearing', 'has', 'a', 'the', 'of'].includes(x))) return false; // "red with a black shirt": not one phrase
    const key = (dict) => dict[`${mod} ${col}`] || dict[col] || null;
    if (/^(hair|haired)$/.test(noun)) { if (col === 'salt and pepper' || m[0].includes('salt and pepper')) { p.hairColor = '#4b4643'; p.hairGray = 55; understood.push('salt-and-pepper hair'); return; } const c = col === 'red' && mod === 'dark' ? '#7e2f17' : key(HAIR_HEX); if (!c) return false; p.hairColor = c; if (col === 'gray' || col === 'white' || col === 'silver') p.hairGray = Math.max(p.hairGray, col === 'gray' ? 80 : 95); else p.hairGray = Math.min(p.hairGray, 20); understood.push(`${mod ? mod + ' ' : ''}${col} hair`); return; }
    if (/^(beard|bearded|mustache|goatee|stubble)$/.test(noun)) { const c = col === 'salt and pepper' ? '#5e5955' : key(HAIR_HEX); if (!c) return false; p.beardColor = c; if (p.beard === 'none') p.beard = noun === 'mustache' ? 'mustache' : noun === 'goatee' ? 'goatee' : noun === 'stubble' ? 'stubble' : 'full'; understood.push(`${col} beard`); return; }
    if (/^(eyes?|eyed)$/.test(noun)) { const c = key(EYE_HEX); if (!c) return false; p.eyeColor = c; if (/red|yellow|gold|golden|orange|white/.test(col)) p.eyeGlow = Math.max(p.eyeGlow, 25); understood.push(`${col} eyes`); return; }
    if (/^(skin|skinned|complexion|scales)$/.test(noun)) { const c = key(SKIN_HEX); if (!c) return false; p.skinColor = c; understood.push(`${mod ? mod + ' ' : ''}${col} skin`); return; }
    if (/^(eyebrows?|brows)$/.test(noun)) { const c = key(HAIR_HEX); if (!c) return false; p.browColor = c; understood.push(`${col} eyebrows`); return; }
    if (/^(lips|lipstick)$/.test(noun)) { const c = key(CLOTH_HEX); if (!c) return false; p.lipstickColor = c; p.lipstick = Math.max(p.lipstick, 70); understood.push(`${col} lipstick`); return; }
    if (noun === 'eyeshadow') { const c = key(CLOTH_HEX); if (!c) return false; p.eyeshadowColor = c; p.eyeshadow = Math.max(p.eyeshadow, 60); understood.push(`${col} eye shadow`); return; }
    if (/^horns?$/.test(noun)) { const c = key(CLOTH_HEX); if (!c) return false; p.hornColor = c; if (p.horns === 'none') p.horns = 'curved'; understood.push(`${col} horns`); return; }
    if (noun === 'fur') return false;
    const c = key(CLOTH_HEX); if (!c) return false;
    const garment = clothingOf(noun); if (garment) Object.assign(p, garment.set);
    if (garment?.slot === 'bottom') p.bottomColor = noun === 'jeans' && col === 'blue' && !mod ? '#33507a' : c; else if (garment?.slot === 'shoes') p.shoeColor = c;
    else if (noun === 'outfit' || noun === 'clothes') { p.topColor = c; p.bottomColor = c; } else p.topColor = c;
    understood.push(`${col} ${noun}`);
  });
  // hair words that carry their own color
  take(/ (?:redhead|red head|ginger|redheaded) /, () => { p.hairColor = HAIR_HEX.ginger; p.freckles = Math.max(p.freckles, 25); understood.push('red hair'); });
  take(/ (?:blond|brunette|platinum blond)(?! ?(?:hair|beard)) /, (m) => { p.hairColor = m[0].includes('brunette') ? HAIR_HEX.brunette : m[0].includes('platinum') ? HAIR_HEX.platinum : HAIR_HEX.blond; understood.push(m[0].trim()); });
  take(/ (?:gray|white|silver) haired /, (m) => { p.hairColor = m[0].includes('gray') ? HAIR_HEX.gray : HAIR_HEX.white; p.hairGray = 90; understood.push(m[0].trim()); });
  take(/ (?:graying|greying|gray streaks|salt and pepper) /, () => { p.hairGray = Math.max(p.hairGray, 45); understood.push('graying'); });
  take(/ (?:glowing|luminous|shining|glowy)(?: [a-z]+)? eyes /, (m) => { p.eyeGlow = 80; const c = Object.keys(EYE_HEX).find((k) => m[0].includes(` ${k} `)); if (c) p.eyeColor = EYE_HEX[c]; understood.push('glowing eyes'); });

  /* ----- beard ----- */
  const noBeard = has(/ (?:clean shaven|clean shaved|beardless|smooth faced|shaved face) /) || no('beard|facial hair');
  take(/ (?:clean shaven|clean shaved|beardless|no beard|without (?:a )?beard|smooth faced|shaved face|no facial hair) /, () => { p.beard = 'none'; understood.push('clean-shaven'); });
  take(/ (?:stubble|stubbly|unshaven|five o'?clock shadow|scruff) /, () => { if (noBeard) return; p.beard = 'stubble'; understood.push('stubble'); });
  take(/ (?:handlebar |pencil |walrus |thick )?mustache /, (m) => { if (!['full', 'short'].includes(p.beard)) p.beard = 'mustache'; p.beardLength = m[0].includes('walrus') || m[0].includes('handlebar') ? 70 : m[0].includes('pencil') ? 10 : p.beardLength; understood.push('mustache'); });
  take(/ (?:goatee|van ?dyke|soul patch) /, () => { p.beard = 'goatee'; understood.push('goatee'); });
  take(/ (?:chin ?strap|chinstrap) /, () => { p.beard = 'chinstrap'; understood.push('chin strap beard'); });
  take(/ (?:(very|really|huge|long|big|bushy|full|thick|short|neat|trimmed|small|scraggly) )?(?:[a-z]+ ){0,2}(?:beard|bearded) /, (m) => {
    const q = m[1] || ''; if (noBeard) return;
    if (/short|neat|trimmed|small/.test(q)) { p.beard = 'short'; p.beardLength = 25; }
    else { p.beard = 'full'; if (/very|really|huge|long|big/.test(q)) p.beardLength = 85; else if (/bushy|full|thick/.test(q)) { p.beardLength = Math.max(p.beardLength, 55); p.beardDensity = 100; } }
    if (p.sex < 50 && !sexSet) p.sex = 85; understood.push(`${q ? q + ' ' : ''}beard`);
  });

  /* ----- eyes and skin ----- */
  take(/ (?:freckles|freckled|freckly) /, () => { p.freckles = Math.max(p.freckles, 60); understood.push('freckles'); });
  take(/ (?:wrinkles|wrinkled|wrinkly|weathered|lined face|crow's feet) /, () => { p.wrinkles = Math.max(p.wrinkles, 60); understood.push('wrinkles'); });
  take(/ (?:smooth skin|flawless|youthful) /, () => { p.wrinkles = -60; p.moles = 0; understood.push('smooth skin'); });
  take(/ (?:moles?|beauty mark|beauty spot) /, () => { p.moles = Math.max(p.moles, 45); understood.push('moles'); });
  take(/ (?:rosy|flushed|ruddy|red faced|blushing|rosy cheeks) /, () => { p.blush = 45; p.redness = Math.max(p.redness, 55); understood.push('rosy'); });
  take(/ (?:sun ?tanned|suntanned|sun kissed|weather beaten) /, () => { p.skinColor = SKIN_HEX.tan; understood.push('tanned'); });
  take(/ (?:oily|sweaty|shiny|glistening) /, () => { p.skinShine = 80; understood.push('shiny skin'); });
  take(/ (?:pale|pallid|ghostly|ashen|fair skinned|pale skinned)(?! ?(?:blue|green|pink|yellow|hair|eyes)) /, () => { p.skinColor = p.skinColor === SKIN_HEX.green ? p.skinColor : SKIN_HEX.pale; understood.push('pale skin'); });
  take(/ (?:dark skinned|darker skin) /, () => { p.skinColor = SKIN_HEX.dark; understood.push('dark skin'); });
  take(/ (?:light skinned|lighter skin) /, () => { p.skinColor = SKIN_HEX.light; understood.push('light skin'); });
  take(/ (?:makeup|made up|glamorous|glam) /, () => { p.eyeliner = Math.max(p.eyeliner, 45); p.eyeshadow = Math.max(p.eyeshadow, 35); p.lipstick = Math.max(p.lipstick, 55); p.blush = Math.max(p.blush, 25); understood.push('makeup'); });
  take(/ (?:lipstick) /, () => { p.lipstick = Math.max(p.lipstick, 70); understood.push('lipstick'); });
  take(/ (?:eyeliner|smoky eyes|winged liner) /, () => { p.eyeliner = Math.max(p.eyeliner, 70); understood.push('eyeliner'); });
  take(/ (?:no makeup|bare faced) /, () => { Object.assign(p, { eyeliner: 0, eyeshadow: 0, lipstick: 0, blush: 0 }); understood.push('no makeup'); });

  /* ----- face ----- */
  // [adjectives, the feature, settings, what it means]; one more word may sit between ("big brown eyes")
  const FACE = [
    ['big|large|long|prominent', 'nose', { noseLength: 116, noseWidth: 118, noseTip: 118 }, 'big nose'], ['small|little|tiny|petite', 'nose', { noseLength: 88, noseWidth: 86, noseTip: 85 }, 'small nose'],
    ['button|upturned|snub', 'nose', { noseLength: 88, noseTip: 118, noseTipAngle: 55, noseBridge: -40 }, 'button nose'], ['hooked|roman|aquiline|beak|beaked|crooked|broken', 'nose', { noseHump: 75, noseTipAngle: -40, noseBridge: 45 }, 'hooked nose'],
    ['wide|broad|flat', 'nose', { noseWidth: 130, noseBridge: -30, nostrils: 40 }, 'wide nose'], ['narrow|thin|pointy|pointed', 'nose', { noseWidth: 84, noseBridgeWidth: 80, noseTip: 85 }, 'narrow nose'],
    ['pointed|pointy|elf|elven|elfin', 'ears', { earPoint: 90 }, 'pointed ears'], ['big|large|jug|protruding', 'ears', { earSize: 126, earAngle: 55 }, 'big ears'], ['small|little|tiny', 'ears', { earSize: 84 }, 'small ears'],
    ['square|strong|chiseled|chiselled|angular|lantern', 'jaw|jawline|chin', { jawWidth: 118, jawShape: 75, chinWidth: 118 }, 'strong jaw'], ['weak|receding|small', 'jaw|chin', { jawWidth: 88, chinForward: -55, chinLength: -30 }, 'small chin'],
    ['pointed|pointy|sharp', 'chin', { chinWidth: 78, jawShape: -30, chinLength: 40 }, 'pointed chin'], ['cleft|dimpled', 'chin', { chinWidth: 112 }, 'cleft chin'], ['double', 'chin', { weight: Math.max(p.weight, 60) }, 'double chin'],
    ['round|moon|baby', 'face', { jawShape: -70, cheeks: 128, faceLength: 92 }, 'round face'], ['long|narrow|horse|thin', 'face', { faceLength: 112, faceWidth: 90, cheeks: 85 }, 'long face'], ['wide|broad', 'face', { faceWidth: 114, jawWidth: 112 }, 'wide face'],
    ['square|angular', 'face', { jawWidth: 116, jawShape: 70 }, 'square face'], ['heart shaped', 'face', { jawWidth: 86, cheekbones: 118, chinWidth: 80 }, 'heart-shaped face'],
    ['high|prominent|sharp|defined', 'cheekbones', { cheekbones: 128, cheekboneHeight: 45, cheeks: 85 }, 'high cheekbones'],
    ['hollow|sunken|gaunt', 'cheeks', { cheeks: 65 }, 'hollow cheeks'], ['chubby|full|puffy|round', 'cheeks', { cheeks: 140 }, 'full cheeks'],
    ['full|thick|plump|big|pouty', 'lips', { lipUpper: 132, lipLower: 138 }, 'full lips'], ['thin|narrow', 'lips', { lipUpper: 68, lipLower: 72 }, 'thin lips'], ['wide|big', 'mouth', { mouthWidth: 116 }, 'wide mouth'], ['small|little', 'mouth', { mouthWidth: 87 }, 'small mouth'],
    ['big|large|wide|doe', 'eyes', { eyeSize: 118, eyeOpen: 30 }, 'big eyes'], ['small|beady|narrow', 'eyes', { eyeSize: 86, eyeOpen: -35 }, 'small eyes'], ['deep set|sunken', 'eyes', { eyeDepth: 70 }, 'deep-set eyes'],
    ['wide set|far apart', 'eyes', { eyeSpacing: 112 }, 'wide-set eyes'], ['close set|close together', 'eyes', { eyeSpacing: 90 }, 'close-set eyes'], ['almond|upturned|cat|catlike|cat like', 'eyes', { eyeTilt: 55 }, 'upturned eyes'],
    ['droopy|downturned|sad|puppy', 'eyes', { eyeTilt: -50 }, 'downturned eyes'], ['hooded|heavy lidded|monolid|sleepy', 'eyes', { lidFold: 85, eyeOpen: -20 }, 'hooded eyes'],
    ['thick|bushy|heavy|big', 'eyebrows|brows', { browThick: 92 }, 'thick eyebrows'], ['thin|light|plucked|faint', 'eyebrows|brows', { browThick: 18 }, 'thin eyebrows'], ['arched', 'eyebrows|brows', { browArch: 70 }, 'arched eyebrows'],
    ['straight', 'eyebrows|brows', { browArch: -60 }, 'straight eyebrows'], ['unibrow|monobrow', '', { browThick: 100 }, 'unibrow'], ['heavy|prominent|strong', 'brow|brow ridge', { browRidge: 70 }, 'heavy brow'],
    ['high|big|large|tall', 'forehead', { forehead: 70 }, 'high forehead'], ['low|small', 'forehead', { forehead: -60 }, 'low forehead'],
  ];
  for (const [adj, noun, o, label] of FACE) take(new RegExp(noun ? ` (?:${adj})(?: [a-z]+)? (?:${noun}) ` : ` (?:${adj}) `), () => set(o, label));

  /* ----- expression ----- */
  const EXP = [[/ (?:grinning|laughing|beaming|big smile|huge smile|overjoyed|ecstatic) /, 'grin'], [/ (?:smiling|smile|smiles|happy|cheerful|friendly|joyful|jolly|pleasant) /, 'smile'], [/ (?:sad|crying|unhappy|melancholy|gloomy|depressed|sorrowful|mournful|upset) /, 'sad'],
    [/ (?:angry|mad|furious|grumpy|scowling|scowl|frowning|frown|mean|menacing|fierce|stern|sinister|evil) /, 'angry'], [/ (?:surprised|shocked|astonished|amazed|scared|startled|frightened|afraid) /, 'surprised'], [/ (?:sleepy|tired|drowsy|exhausted|bored) /, 'sleepy'], [/ (?:neutral|serious|calm|expressionless|blank) /, 'neutral']];
  let exprSet = false;
  for (const [re, id] of EXP) take(re, () => { const ex = EXPRESSIONS[id]; if (exprSet) return false; exprSet = true; set({ smile: ex.smile, browsUp: ex.browsUp, browsDown: ex.browsDown, squint: ex.squint, mouthOpen: ex.mouthOpen, eyeOpen: ex.eyeOpen }, { grin: 'big smile', smile: 'smiling', sad: 'sad', angry: 'angry', surprised: 'surprised', sleepy: 'sleepy', neutral: 'neutral face' }[id]); });

  /* ----- clothes ----- */
  for (const [words, look, who] of ROLES) {
    const re = w(words); if (!has(re)) continue;
    let said = words[0]; take(re, (mm) => { said = mm[0].trim(); }); const o = { ...look };
    if (who && !edit) { if (!sexSet && who.sex != null) p.sex = who.sex; if (!ageSet && who.age != null) { p.age = who.age; p.height = clampN(typicalHeight(p.age, p.sex / 100), 60, 230); } }
    if ((p.sex < 50 || noBeard) && o.beard) { delete o.beard; delete o.beardLength; }
    if (p.age < 16) { delete o.beard; delete o.beardLength; delete o.wrinkles; }
    if (o.hairGray && p.age < 50) delete o.hairGray;
    for (const [k, v] of Object.entries(o)) if (!changedFrom(k)) p[k] = v;
    understood.push(said);
  }
  take(/ (?:t ?shirt|tee|tees|t ?shirts) /, () => { p.top = 'tshirt'; understood.push('T-shirt'); });
  take(/ (?:long sleeves?|long sleeved|turtleneck|base layer) /, () => { p.top = 'longsleeve'; understood.push('long sleeves'); });
  take(/ (?:tank top|tank|singlet|sleeveless|vest top|crop top) /, () => { p.top = 'tank'; understood.push('tank top'); });
  take(/ (?:sweater|jumper|pullover|cardigan|knit|knitted) /, () => { p.top = 'sweater'; understood.push('sweater'); });
  take(/ (?:hoodie|hooded sweatshirt|sweatshirt|hoody) /, () => { p.top = 'hoodie'; understood.push('hoodie'); });
  take(/ (?:button ?(?:up|down)? shirt|dress shirt|blouse|shirt and tie|collared shirt|flannel|suit|tuxedo|blazer|lab coat|uniform) /, (m) => { p.top = 'shirt'; if (m[0].includes('flannel')) { p.topPattern = 'checks'; } if (/suit|tuxedo|blazer/.test(m[0])) { p.bottom = 'pants'; p.shoes = 'dress'; } understood.push(m[0].trim()); });
  take(/ (?:dress|gown|robe|robes|sundress|frock|tunic|cloak|kimono) /, (m) => { p.top = 'dress'; if (/gown|robe|robes|cloak/.test(m[0])) p.bottom = 'leggings'; understood.push(m[0].trim()); });
  take(/ (?:shirtless|bare chested|topless) /, () => { p.top = 'tank'; understood.push('tank top (closest to shirtless)'); });
  take(/ (?:jeans|denim) /, () => { p.bottom = 'jeans'; understood.push('jeans'); });
  take(/ (?:pants|trousers|slacks|chinos|cargo pants|khakis|sweatpants|joggers) /, () => { p.bottom = 'pants'; understood.push('pants'); });
  take(/ (?:shorts|board shorts|swim trunks) /, () => { p.bottom = 'shorts'; understood.push('shorts'); });
  take(/ (?:(mini|short|long|maxi|knee length|pencil|midi) )?skirt /, (m) => { p.bottom = 'skirt'; p.skirtLength = { mini: 12, short: 25, long: 85, maxi: 98, 'knee length': 50, pencil: 50, midi: 70 }[m[1]] ?? p.skirtLength; understood.push(`${m[1] ? m[1] + ' ' : ''}skirt`); });
  take(/ (?:leggings|tights|yoga pants|stockings) /, () => { p.bottom = 'leggings'; understood.push('leggings'); });
  take(/ (?:sneakers|trainers|running shoes|tennis shoes|kicks) /, () => { p.shoes = 'sneakers'; understood.push('sneakers'); });
  take(/ (?:boots|boot|work boots|combat boots|riding boots|cowboy boots) /, () => { p.shoes = 'boots'; understood.push('boots'); });
  take(/ (?:dress shoes|loafers|heels|high heels|oxfords|formal shoes|pumps|flats) /, () => { p.shoes = 'dress'; understood.push('dress shoes'); });
  take(/ (?:barefoot|bare feet|no shoes|shoeless) /, () => { p.shoes = 'barefoot'; understood.push('barefoot'); });
  take(/ (?:striped|stripes|stripy|pinstripe) /, () => { p.topPattern = 'stripes'; understood.push('stripes'); });
  take(/ (?:plaid|checked|checkered|chequered|tartan|gingham) /, () => { p.topPattern = 'checks'; understood.push('checks'); });
  take(/ (?:polka dots?|polka dotted|spotted|dotted) /, () => { p.topPattern = 'dots'; understood.push('dots'); });
  take(/ (?:camo|camouflage) /, () => { p.topPattern = 'camo'; if (p.topColor === start.topColor) { p.topColor = '#56603f'; p.topColor2 = '#2f3526'; } understood.push('camouflage'); });

  /* ----- fantasy ----- */
  take(/ (?:(small|little|tiny|curved|curling|long|huge|big|ram|ram's|goat) )?horns? /, (m) => { if (no('horns?')) return; const q = m[1] || ''; p.horns = /ram|goat/.test(q) ? 'ram' : /long|huge|big/.test(q) ? 'long' : /small|little|tiny/.test(q) ? 'small' : 'curved'; if (/huge|big/.test(q)) p.hornLength = 85; understood.push(`${q ? q + ' ' : ''}horns`); });
  if (no('horns?')) p.horns = 'none'; if (no('tail')) p.tail = 'none'; if (no('tusks?|fangs')) p.tusks = 0;
  take(/ (?:no horns|without horns|hornless|no tail|without a tail|tailless|no tusks|no fangs) /, () => {});
  take(/ (?:(big|large|long|small) )?(?:tusks?|fangs) /, (m) => { if (no('tusks?|fangs')) return; p.tusks = /big|large|long/.test(m[1] || '') ? 85 : /small/.test(m[1] || '') ? 30 : 60; understood.push('tusks'); });
  take(/ (?:(thin|thick|long|short|fluffy|tufted|lion|devil|demon) )?tail /, (m) => { if (no('tail')) return; const q = m[1] || ''; p.tail = /thick|fluffy/.test(q) ? 'thick' : /tufted|lion/.test(q) ? 'tuft' : 'thin'; if (/long/.test(q)) p.tailLength = 90; if (/short/.test(q)) p.tailLength = 25; understood.push(`${q ? q + ' ' : ''}tail`); });

  /* ----- scars ----- */
  take(/ (?:(\w+) )?(?:(\w+) )?(?:scar|scars|scarred|scarring|burn mark|burn marks|claw marks|scratches|stitches|wound|gash) ?(?:(?:on|across|over|through|along|down|under|near|by|at|of) (?:(?:his|her|their|the|a|my) )?((?:left|right) )?((?:upper |lower |back of the )?[a-z]+(?: [a-z]+)?))? /, (m) => {
    const words = `${m[1] || ''} ${m[2] || ''} ${m[0]}`; if (/\b(?:no|without)\b/.test(words)) return;
    const type = /burn/.test(words) ? 'burn' : /claw|scratch/.test(words) ? 'claw' : /stitch/.test(words) ? 'stitched' : /bullet|stab|puncture|bite/.test(words) ? 'puncture' : 'cut';
    let spot = null; const where = ` ${m[4] || ''} `;
    for (const [id, names] of SPOT_WORDS) if (names.some((nm) => where.includes(` ${nm} `))) { spot = id; break; }
    const side = m[3]?.trim() === 'right' ? 'R' : 'L';
    const finalAt = !spot ? 'cheekL' : PAIRED[spot] ? PAIRED[spot].slice(0, -1) + side : spot === 'brow' ? `brow${side}` : spot;
    const sc = { at: finalAt, type };
    if (/long|large|big|huge|deep/.test(words)) sc.lengthScale = 1.6; if (/small|little|tiny|faint/.test(words)) sc.lengthScale = 0.6;
    if (/fresh|new|recent|red|angry/.test(words)) sc.age = 10; if (/old|faded|faint|pale|healed/.test(words)) sc.age = 90;
    if (!scars.some((x) => x.at === sc.at)) scars.push(sc);
    understood.push(`${type === 'cut' ? '' : type + ' '}scar: ${spotLabel(finalAt).toLowerCase()}`);
  });

  /* ----- what was not understood ----- */
  const cover = new Uint8Array(s.length); for (const [a, b] of used) cover.fill(1, a, b);
  const unknown = []; const re = /[a-z0-9']+/g; let m;
  while ((m = re.exec(s))) {
    if (cover.slice(m.index, m.index + m[0].length).some((x) => x)) continue;
    const t = m[0]; if (STOP.has(t) || t.length < 3 || /^\d+$/.test(t) || COLOR_WORDS.has(t)) continue;
    if (!unknown.includes(t)) unknown.push(t);
  }
  function changedFrom(k) { return p[k] !== start[k]; }

  const params = fillHuman(p);
  if (params.sex < 50 && params.beard !== 'none' && !understood.some((u) => /beard|mustache|goatee|stubble|chin strap/.test(u))) params.beard = 'none';
  return { params, scars, name: edit ? null : nameOf(raw, preset), preset: preset?.id || null, understood, unknown };
}

function toNum(t) {
  if (/^\d+$/.test(t)) return +t;
  const parts = t.split(' '); let n = 0; for (const x of parts) { if (NUM[x] == null) return null; n += NUM[x]; } return n;
}
function clothingOf(noun) {
  if (/^(pants|trousers|jeans|shorts|skirt|leggings|tights)$/.test(noun)) return { slot: 'bottom', set: { bottom: noun === 'trousers' ? 'pants' : noun === 'tights' ? 'leggings' : noun } };
  if (noun === 'shoes') return { slot: 'shoes', set: {} };
  if (/^(boots|sneakers|trainers|heels)$/.test(noun)) return { slot: 'shoes', set: { shoes: noun === 'boots' ? 'boots' : noun === 'heels' ? 'dress' : 'sneakers' } };
  if (/^(t ?shirt|tee)$/.test(noun)) return { slot: 'top', set: { top: 'tshirt' } };
  if (/^(shirt|blouse)$/.test(noun)) return { slot: 'top', set: { top: 'shirt' } };
  if (/^(sweater|jumper)$/.test(noun)) return { slot: 'top', set: { top: 'sweater' } };
  if (noun === 'hoodie') return { slot: 'top', set: { top: 'hoodie' } };
  if (/^(dress|gown|robe)$/.test(noun)) return { slot: 'top', set: { top: 'dress' } };
  if (/^(tank top|vest)$/.test(noun)) return { slot: 'top', set: { top: 'tank' } };
  if (/^(jacket|coat|top)$/.test(noun)) return { slot: 'top', set: {} };
  return null;
}
/** A short name from the description: "Old fisherman with a gray beard" -> "Old fisherman". */
function nameOf(raw, preset) {
  let t = raw.trim().replace(/^(?:make|create|build|design|generate|give me|i want|show me)\s+(?:me\s+)?/i, '').replace(/^(?:a|an|the|some)\s+/i, '');
  t = t.split(/\s+(?:with|who|that|wearing|in a|in an|in|and|,|having|whose)\s+|[,.;:!?]/i)[0].trim();
  if (!t || t.length > 40) return preset?.label || 'Character';
  return cap(t);
}
