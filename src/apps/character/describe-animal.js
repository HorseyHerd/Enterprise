// Enterprise Character: turn a few words into an animal's settings, on this device and without a language model.
// "Fluffy orange cat with green eyes", "black and white spotted horse", "big shaggy dog with floppy ears",
// "make it fatter with a bushy tail". It knows the species presets, sizes, builds, coats, colors, patterns,
// markings, eyes, ears, tails, horns and manes; whatever it doesn't know it reports back.
import { ANIMAL_DEFAULTS, fillAnimal, animalParam, ANIMAL_PRESETS } from './animal-params.js';

/** Words that name each species preset (longer names are tried first). */
const SPECIES = [
  ['labrador', ['golden retriever', 'labrador retriever', 'labrador', 'retriever', 'lab puppy', 'black lab', 'yellow lab', 'chocolate lab']],
  ['shepherd', ['german shepherd', 'shepherd dog', 'alsatian', 'police dog']], ['husky', ['siberian husky', 'husky', 'malamute', 'sled dog']],
  ['corgi', ['corgi']], ['dachshund', ['dachshund', 'wiener dog', 'sausage dog', 'doxie']], ['dalmatian', ['dalmatian', 'spotted dog', 'fire dog']],
  ['pug', ['pug', 'bulldog', 'french bulldog', 'frenchie']], ['wolf', ['wolf', 'wolves', 'timber wolf', 'gray wolf', 'werewolf']], ['fox', ['fox', 'foxes', 'vixen']],
  ['siamese', ['siamese', 'pointed cat', 'ragdoll']], ['calico', ['calico', 'tortoiseshell', 'tortie']], ['tuxedo', ['tuxedo cat', 'tuxedo']],
  ['blackcat', ['black cat', 'panther cat']], ['ginger', ['ginger cat', 'orange cat', 'marmalade cat', 'orange tabby', 'ginger tabby']],
  ['lion', ['lion', 'lioness', 'lions']], ['tiger', ['tiger', 'tigress', 'tigers']], ['leopard', ['leopard', 'jaguar', 'panther', 'snow leopard', 'ocelot']], ['cheetah', ['cheetah']],
  ['zebra', ['zebra', 'zebras']], ['pinto', ['pinto', 'paint horse', 'piebald horse', 'skewbald']], ['pony', ['pony', 'shetland', 'ponies']], ['donkey', ['donkey', 'mule', 'burro']],
  ['horse', ['horse', 'stallion', 'mare', 'foal', 'colt', 'filly', 'steed', 'mustang', 'unicorn', 'horses']],
  ['bull', ['bull', 'ox', 'bison', 'buffalo']], ['cow', ['cow', 'cattle', 'calf', 'heifer', 'cows']], ['deer', ['deer', 'stag', 'doe', 'fawn deer', 'reindeer', 'elk', 'moose', 'caribou']],
  ['goat', ['goat', 'goats', 'kid goat', 'billy goat', 'ibex']], ['sheep', ['sheep', 'lamb', 'ram', 'ewe']], ['pig', ['pig', 'piglet', 'boar', 'hog', 'swine', 'warthog']],
  ['polarbear', ['polar bear']], ['bear', ['bear', 'grizzly', 'brown bear', 'black bear', 'bear cub']], ['rabbit', ['rabbit', 'bunny', 'hare', 'bunnies']], ['giraffe', ['giraffe']],
  ['cat', ['cat', 'kitten', 'kitty', 'tabby', 'tomcat', 'house cat', 'feline', 'cats']], ['dog', ['dog', 'puppy', 'pup', 'hound', 'doggy', 'doggo', 'mutt', 'canine', 'dogs', 'beagle', 'terrier', 'poodle']],
];
const BABY = ['puppy', 'pup', 'kitten', 'kitty', 'foal', 'colt', 'filly', 'calf', 'lamb', 'piglet', 'cub', 'kid', 'fawn', 'baby', 'young', 'bunny', 'little one'];
const FUR_HEX = {
  black: '#121011', 'jet black': '#0b0a0a', white: '#f2efe9', 'snow white': '#f7f5f0', cream: '#e9dcc4', beige: '#d8c7a6', fawn: '#d8b98a', tan: '#b88a5a', golden: '#c9a063', gold: '#c9a063',
  yellow: '#d6b26a', blond: '#d6b26a', sandy: '#c8aa7a', ginger: '#c46a2b', orange: '#c8692a', red: '#a0522d', rust: '#8f4320', copper: '#a65a2a', chestnut: '#6b3a1e', bay: '#6a3a1f', sorrel: '#9a5428',
  palomino: '#d4b06a', buckskin: '#c09a5e', brown: '#5a3a22', 'light brown': '#8b6a47', 'dark brown': '#2b1d16', chocolate: '#4e2f1f', liver: '#7a4a2a', sable: '#6b4f36', gray: '#8a8c8e',
  'dark gray': '#4a4c4e', 'light gray': '#b9b7b0', silver: '#b9b7b0', blue: '#5b6168', 'blue gray': '#5b6168', slate: '#5b6168', charcoal: '#3a3a3c', roan: '#8a7a72', pink: '#e0a8a0', lilac: '#a89aa0',
};
const EYE_HEX = { brown: '#7a4a1c', 'dark brown': '#3a2412', amber: '#b07a22', gold: '#c9a227', golden: '#c9a227', yellow: '#d8c24a', green: '#8fa53a', 'light green': '#a6c25a', blue: '#5e8fc2', 'ice blue': '#9cc3e6', 'light blue': '#8ab4dc', black: '#1c1410', hazel: '#8a7a3a', orange: '#c98a2a', copper: '#a86a2a', red: '#b3261e' };
const PATTERN_WORDS = [
  ['spots', ['spotted', 'spots', 'spotty', 'dotted', 'dots', 'polka dot']], ['tiger', ['tiger striped', 'tiger stripes']], ['zebra', ['zebra striped', 'zebra stripes']],
  ['tabby', ['tabby', 'mackerel']], ['calico', ['calico', 'tortoiseshell', 'tortie']], ['tuxedo', ['tuxedo']], ['patches', ['patches', 'patched', 'patchy', 'piebald', 'pinto', 'skewbald', 'pied', 'splotches', 'blotches']],
  ['brindle', ['brindle', 'brindled']], ['merle', ['merle', 'dapple dog', 'blue merle']], ['dapple', ['dapple', 'dappled', 'dapple gray']], ['sable', ['sable']], ['ticked', ['ticked', 'agouti', 'wild colored']],
  ['rosettes', ['rosettes', 'rosetted', 'leopard print', 'leopard spots']], ['points', ['pointed', 'points', 'colorpoint', 'color point']], ['saddle', ['saddle', 'saddleback', 'black and tan']],
  ['giraffe', ['giraffe print', 'giraffe pattern']], ['bicolor', ['two tone', 'two toned', 'bicolor', 'bi color']], ['solid', ['solid', 'plain', 'one color', 'single color']],
];
const STOP = new Set('a an the and or with of in on at to for from by as is are was be very really quite little bit some make made give it its them they their has have having her his him he she i me my your you our we but that who which this one look looks looking like kind sort animal animals creature fur coat colored coloured color colour skin body'.split(' '));
const clampN = (v, a, b) => Math.max(a, Math.min(b, Math.round(v)));

/** Does this text describe an animal (a species name, or "animal")? */
export function isAnimalText(text) {
  const s = ' ' + String(text || '').toLowerCase().replace(/[^a-z\s]/g, ' ').replace(/\s+/g, ' ') + ' ';
  if (/ (?:animal|quadruped|four legged) /.test(s)) return true;
  return SPECIES.some(([, words]) => words.some((w) => s.includes(` ${w} `)));
}

/**
 * Settings from a description. base: the settings to start from (a preset is picked from the words for a new
 * animal). opts.edit: words like "bigger" and "fatter" change the current values and no preset is used.
 * Returns { params, name, preset, understood: [...], unknown: [...] }.
 */
export function describeAnimal(text, base = ANIMAL_DEFAULTS, { edit = false } = {}) {
  const raw = String(text || '').slice(0, 600);
  let s = ' ' + raw.toLowerCase().replace(/grey/g, 'gray').replace(/blonde/g, 'blond').replace(/colour/g, 'color').replace(/-/g, ' ').replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ') + ' ';
  const used = []; const understood = [];
  const take = (re, fn) => {
    const rx = new RegExp(re.source, 'g'); let m;
    while ((m = rx.exec(s))) { const end = m.index + m[0].length; if (fn(m) === false) { rx.lastIndex = m.index + 1; continue; } used.push([m.index, end]); rx.lastIndex = Math.max(m.index + 1, end - 1); }
  };
  const alt = (list) => list.map((x) => x.replace(/ /g, '\\s')).join('|');
  let p = { ...fillAnimal(base) }; let preset = null, name = '';
  const say = (t) => { if (!understood.includes(t)) understood.push(t); };
  const num = (k, v) => { const q = animalParam(k); if (q) p[k] = clampN(v, q.min, q.max); };

  // the species (a new animal starts from its preset)
  for (const [id, words] of SPECIES) {
    let hit = false;
    take(new RegExp(` (?:${alt(words)}) `), () => { hit = true; });
    if (hit && !preset) {
      preset = ANIMAL_PRESETS.find((x) => x.id === id) || null;
      if (preset && !edit) { p = fillAnimal({ ...preset.params }); name = preset.label; }
      say(preset?.label || id);
    }
  }
  if (/ unicorn /.test(s)) { p.horns = 'unicorn'; p.hornLength = 120; p.hornColor = '#e8dcc0'; if (!/ (?:black|brown|gray|dark) /.test(s)) { p.furColor = '#f2efe9'; p.pattern = 'solid'; } name = 'Unicorn'; say('a unicorn horn'); }
  if (/ (?:lioness|doe|ewe|mare|heifer|vixen|tigress) /.test(s)) { if (/ lioness /.test(s)) p.mane = 'none'; if (/ doe /.test(s)) p.horns = 'none'; }
  if (/ (?:stag|reindeer|elk|moose|caribou) /.test(s)) { p.horns = 'antlers'; p.hornLength = Math.max(p.hornLength, /moose|elk/.test(s) ? 150 : 110); }
  if (/ ram /.test(s)) { p.horns = 'ram'; p.hornLength = 120; }
  if (/ (?:ox|bison|buffalo) /.test(s)) { p.hump = Math.max(p.hump, /bison|buffalo/.test(s) ? 70 : 20); if (/bison|buffalo/.test(s)) { p.furColor = '#3a2416'; p.furLength = 55; p.mane = 'ruff'; } }
  if (/ (?:boar|warthog) /.test(s)) { p.furColor = '#3a2a20'; p.furMess = 70; p.furLength = Math.max(p.furLength, 35); }
  if (/ (?:black bear) /.test(s)) p.furColor = '#121011';

  // age
  take(new RegExp(` (?:${alt(BABY)}) `), () => { num('age', 8); say('young'); });
  take(/ (?:old|elderly|aged|senior|ancient) /, () => { num('age', 85); p.gray = Math.max(p.gray, 45); say('old'); });

  // size and build
  const bump = (k, d, ...r) => { const q = animalParam(k); if (!q) return; const v = edit ? p[k] + d : (r.length ? r[0] : p[k] + d); num(k, v); };
  take(/ (?:tiny|teacup|miniature|mini) /, () => { num('height', p.height * 0.55); say('tiny'); });
  take(/ (?:small|little|short|smaller) /, (m) => { if (/ short (?:hair|haired|fur|furred|coat|legs|legged|tail|tailed|ears|snout|muzzle|nose) /.test(s.slice(m.index, m.index + 24))) return false; num('height', p.height * 0.78); say('smaller'); });
  take(/ (?:big|large|huge|giant|bigger|larger|enormous|massive) /, (m) => { if (/ (?:big|large|bigger|huge|giant|massive|enormous) (?:ears|eyes|paws|feet|nose|head|tail|antlers|horns|mane|teeth|belly) /.test(s.slice(m.index, m.index + 24))) return false; num('height', p.height * (/huge|giant|enormous|massive/.test(m[0]) ? 1.5 : 1.25)); say('bigger'); });
  take(/ (?:tall|taller) /, () => { num('legLength', p.legLength + 20); say('taller'); });
  take(/ (?:fat|chubby|plump|heavy|fatter|overweight|chunky|round|stocky|tubby) /, () => { bump('weight', 25, Math.max(p.weight, 75)); say('heavier'); });
  take(/ (?:thin|skinny|slim|lean|slender|thinner|scrawny|lanky) /, () => { bump('weight', -25, Math.min(p.weight, 12)); say('leaner'); });
  take(/ (?:muscular|strong|athletic|powerful|buff|brawny) /, () => { bump('muscle', 25, Math.max(p.muscle, 80)); say('more muscular'); });
  take(/ (?:long|longer) (?:body|bodied) /, () => { num('length', p.length + 25); say('longer body'); });
  take(/ (?:long|longer) legs? | long legged /, () => { num('legLength', p.legLength + 25); say('longer legs'); });
  take(/ (?:short|shorter|stubby) legs? | short legged /, () => { num('legLength', p.legLength - 30); say('shorter legs'); });
  take(/ (?:long|longer) neck(?:ed)? /, () => { num('neckLength', p.neckLength + 40); say('longer neck'); });

  // the coat
  take(/ (?:fluffy|fluffier|furry|shaggy|shaggier|long haired|longhaired|long hair|long fur|long furred|hairy|woolly|wooly|thick fur|thick coat|plush) /, (m) => {
    num('furLength', Math.max(p.furLength + (edit ? 25 : 0), 65)); num('furFluff', Math.max(p.furFluff, /fluff|plush|woolly|wooly/.test(m[0]) ? 75 : 55)); num('furDensity', Math.max(p.furDensity, 70)); say('long, fluffy fur');
  });
  take(/ (?:short haired|shorthaired|short hair|short fur|sleek|smooth coat|smooth|glossy|shiny) /, (m) => { num('furLength', Math.min(p.furLength, 12)); num('furFluff', Math.min(p.furFluff, 15)); if (/sleek|glossy|shiny/.test(m[0])) num('furShine', 70); say('short, sleek fur'); });
  take(/ (?:curly|curly haired|curly coat|poodle|wavy) /, () => { num('furCurl', 80); num('furLength', Math.max(p.furLength, 45)); say('curly fur'); });
  take(/ (?:scruffy|messy|wiry|wild|unkempt|matted|scraggly) /, () => { num('furMess', 75); say('messy fur'); });
  take(/ (?:hairless|bald|naked) /, () => { num('furLength', 0); num('furDensity', 0); say('hairless'); });

  // patterns and markings
  for (const [id, words] of PATTERN_WORDS) take(new RegExp(` (?:${alt(words)}) `), () => { p.pattern = id; say(`${id} pattern`); });
  take(/ (?:white|light) (?:socks|paws|feet|boots|stockings|legs) /, () => { num('socks', 70); say('white socks'); });
  take(/ (?:white|light) (?:chest|bib|throat) /, () => { num('chestPatch', 75); say('white chest'); });
  take(/ (?:white )?blaze /, () => { num('blaze', 75); say('a face blaze'); });
  take(/ (?:black|dark) (?:mask|face|muzzle) /, () => { num('mask', 70); say('a dark mask'); });
  take(/ (?:white|light) (?:tail tip|tipped tail|tip) /, () => { num('tailTip', 80); say('a white tail tip'); });
  take(/ (?:black|dark) (?:ears|ear tips|tipped ears) /, () => { num('earTips', 80); say('dark ear tips'); });
  take(/ (?:black|dark) (?:legs|stockings|points) /, () => { num('legDark', 75); say('dark legs'); });
  take(/ (?:light|pale|white) (?:belly|underside|tummy) /, () => { num('countershade', 85); say('a light belly'); });
  take(/ (?:gray|grey|graying|grizzled) (?:muzzle|hairs|face) /, () => { num('gray', 60); say('gray hairs'); });

  // eyes (before colors, so "blue eyes" doesn't color the coat)
  const eyeWords = alt(Object.keys(EYE_HEX).sort((a, b) => b.length - a.length));
  take(new RegExp(` (${eyeWords}) eyed? | (${eyeWords}) eyes `), (m) => { const w = (m[1] || m[2]).trim(); p.eyeColor = EYE_HEX[w]; say(`${w} eyes`); });
  take(/ (?:big|large|huge) eyes /, () => { num('eyeSize', p.eyeSize + 30); say('bigger eyes'); });
  take(/ (?:small|little|beady) eyes /, () => { num('eyeSize', p.eyeSize - 25); say('smaller eyes'); });
  take(/ (?:slit|cat like|catlike) (?:pupils?|eyes) /, () => { p.pupil = 'slit'; say('slit pupils'); });
  take(/ (?:goat like|goatlike|bar|horizontal) (?:pupils?|eyes) /, () => { p.pupil = 'bar'; say('bar pupils'); });

  // ears, muzzle, tail, horns, mane
  take(/ (?:floppy|droopy|hanging|long floppy|lop|lop eared|drop) ears? | lop eared | floppy eared /, () => { num('earDroop', 90); say('floppy ears'); });
  take(/ (?:pointy|pointed|upright|erect|perky|prick|perked) ears? /, () => { num('earDroop', 0); num('earTip', Math.max(p.earTip, 55)); say('upright, pointed ears'); });
  take(/ (?:big|large|huge|long) ears? /, () => { num('earSize', p.earSize + 45); say('bigger ears'); });
  take(/ (?:small|little|tiny|short) ears? /, () => { num('earSize', p.earSize - 30); say('smaller ears'); });
  take(/ (?:long|longer|pointy|pointed) (?:snout|muzzle|nose|face) /, () => { num('muzzleLength', p.muzzleLength + 35); say('a longer muzzle'); });
  take(/ (?:flat|short|squashed|pushed in|smushed|shorter) (?:snout|muzzle|nose|face) | flat faced /, () => { num('muzzleLength', Math.min(p.muzzleLength - 30, 40)); say('a shorter muzzle'); });
  take(/ (?:no tail|tailless|without a tail) /, () => { p.tail = 'none'; say('no tail'); });
  take(/ (?:bushy|fluffy|plumed|feathery) tail(?:ed)? /, () => { p.tail = 'bushy'; num('tailThickness', Math.max(p.tailThickness, 140)); say('a bushy tail'); });
  take(/ (?:curly|curled|curved up|pig) tail(?:ed)? /, () => { p.tail = p.tail === 'none' ? 'curled' : p.tail; num('tailCurl', 85); say('a curly tail'); });
  take(/ (?:long|longer) tail(?:ed)? /, () => { num('tailLength', p.tailLength + 40); say('a longer tail'); });
  take(/ (?:short|stubby|bob|bobbed|docked) tail(?:ed)? | bobtail /, () => { p.tail = 'stub'; num('tailLength', Math.min(p.tailLength, 20)); say('a short tail'); });
  take(/ (?:big|large|huge|long|giant|massive) (?:antlers|horns) /, (m) => { num('hornLength', p.hornLength + 45); if (/antlers/.test(m[0])) p.horns = 'antlers'; say('bigger horns'); });
  take(/ (?:with )?antlers /, () => { p.horns = 'antlers'; say('antlers'); });
  take(/ (?:curled|curly|ram) horns /, () => { p.horns = 'ram'; say('ram horns'); });
  take(/ (?:straight|long|pointed) horns /, () => { p.horns = 'straight'; say('straight horns'); });
  take(/ (?:with )?horns? | horned /, () => { if (p.horns === 'none') p.horns = 'horns'; say('horns'); });
  take(/ (?:no horns?|hornless|polled) /, () => { p.horns = 'none'; say('no horns'); });
  // "a black mane", "dark mane and tail", "flaxen mane": the mane's own color (before the plain mane rule takes the word)
  take(new RegExp(` (${alt(Object.keys(FUR_HEX).sort((a, b) => b.length - a.length))}|flaxen|blond) (?:mane and tail|tail and mane|mane) `), (m) => {
    const w = m[1]; p.maneColor = w === 'flaxen' || w === 'blond' ? '#e0c890' : FUR_HEX[w];
    if (p.mane === 'none') p.mane = /lion|cat|tiger/.test(s) ? 'lion' : 'horse';
    say(`a ${w} mane`);
  });
  take(/ (?:big |long |thick |flowing )?mane(?:d)? /, (m) => { if (p.mane === 'none') p.mane = /lion|cat|tiger/.test(s) ? 'lion' : 'horse'; if (/big|long|thick|flowing/.test(m[0])) num('maneLength', 85); say('a mane'); });
  take(/ (?:no mane|maneless) /, () => { p.mane = 'none'; say('no mane'); });
  take(/ (?:open mouth|mouth open|panting|snarling|growling|yawning|roaring) /, () => { num('mouthOpen', 70); say('an open mouth'); });
  take(/ (?:pink|black|brown) nose /, (m) => { const w = m[0].trim().split(' ')[0]; p.noseColor = w === 'pink' ? '#d58a8a' : w === 'brown' ? '#4a3229' : '#1b1615'; say(`a ${w} nose`); });

  // coat colors: "black and white", "brown with white", "golden", "ginger and cream"
  const colorWords = alt(Object.keys(FUR_HEX).sort((a, b) => b.length - a.length));
  const colors = [];
  take(new RegExp(` (${colorWords})(?: (?:and|with|&) (${colorWords}))?(?: (?:and|with|&) (${colorWords}))? `), (m) => {
    // a color that names something else ("white paws", "blue eyes") is taken by the rules above
    const rest = s.slice(m.index + m[0].length - 1, m.index + m[0].length + 14);
    if (/^ (?:eyes?|eyed|nose|socks|paws|feet|chest|bib|mask|blaze|tip|tail tip|ears|ear tips|legs|belly|underside|muzzle|stockings|boots|points|throat|horns?|mane) /.test(rest)) return false;
    for (const w of [m[1], m[2], m[3]]) if (w && colors.length < 3) colors.push(w);
  });
  if (colors.length) {
    p.furColor = FUR_HEX[colors[0]];
    if (colors[1]) { p.furColor2 = FUR_HEX[colors[1]]; if (p.pattern === 'solid' || (!edit && preset && !PATTERN_WORDS.some(([id]) => id === p.pattern && understood.includes(`${id} pattern`)))) { if (!understood.some((u) => u.endsWith(' pattern'))) p.pattern = colors[1] === 'white' || colors[0] === 'white' ? 'patches' : 'bicolor'; } }
    if (colors[2]) { p.furColor3 = FUR_HEX[colors[2]]; if (!understood.some((u) => u.endsWith(' pattern'))) p.pattern = 'calico'; }
    // pattern-only words leave the main color; a single color on a patterned preset becomes its main color
    say(`${colors.join(' and ')} coat`);
    // a new coat color takes the mane with it unless the mane's color was named (a bay keeps its black mane)
    if (!understood.some((u) => u.endsWith(' mane') && u !== 'a mane')) p.maneColor = colors[0] === 'bay' ? '#17110f' : '';
  }
  if (p.pattern === 'spots' && colors.length === 1 && FUR_HEX[colors[0]] === FUR_HEX.white) p.furColor2 = p.furColor2 === FUR_HEX.white ? FUR_HEX.black : p.furColor2;

  // what was left over
  const covered = (i) => used.some(([a, b]) => i >= a && i < b);
  const unknown = []; const re = /[a-z0-9]+/g; let m;
  while ((m = re.exec(s))) { if (covered(m.index) || STOP.has(m[0]) || m[0].length < 3) continue; if (!unknown.includes(m[0])) unknown.push(m[0]); }
  if (!name) name = preset?.label || 'Animal';
  // "Black and white horse", "Golden labrador"; a preset already named by its color keeps its name ("Ginger cat")
  if (colors.length && !edit && !Object.keys(FUR_HEX).some((w) => name.toLowerCase().includes(w))) {
    const c2 = colors.slice(0, 2).join(' and '); name = `${c2[0].toUpperCase()}${c2.slice(1)} ${name.toLowerCase()}`;
  }
  return { params: fillAnimal(p), name, preset: preset?.id || null, understood, unknown };
}

export const ANIMAL_EXAMPLES = ['Fluffy orange cat with green eyes', 'Big shaggy dog with floppy ears', 'Black and white spotted horse', 'Little gray rabbit'];
