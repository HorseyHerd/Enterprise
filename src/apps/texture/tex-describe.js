// Enterprise Texture: a description in plain words becomes layers (“rusty red metal with peeling paint”), here on the
// device with no model needed. Pure: no page or graphics card, so it is tested in Node too.
import { SMART_MATERIALS, materialById } from './tex-materials.js';
import { materialLayer, smartLayer, generator, makeMask, plainFill } from './tex-library.js';
import { allLayers } from './tex-doc.js';

const COLORS = [
  ['dark red', '#6e1f1a'], ['maroon', '#5e1a1a'], ['crimson', '#9b1b30'], ['red', '#a8322a'], ['orange', '#cf6a2c'], ['yellow', '#d9b32c'],
  ['dark green', '#24452a'], ['olive', '#6b6b2e'], ['lime', '#8bc34a'], ['green', '#3f7a3a'], ['teal', '#2b7a78'], ['turquoise', '#2fa7a0'],
  ['light blue', '#7fb2e0'], ['sky blue', '#7fb2e0'], ['dark blue', '#1d3a66'], ['navy', '#1b2a4a'], ['blue', '#2f6db5'], ['cyan', '#2fb5c4'],
  ['purple', '#6a3d8f'], ['violet', '#7d4fb0'], ['pink', '#d97a9a'], ['magenta', '#b0336f'], ['dark brown', '#3e2716'], ['brown', '#6a4426'],
  ['tan', '#b8946a'], ['beige', '#cdbb9a'], ['cream', '#e8dfc8'], ['ivory', '#ece6d4'], ['off-white', '#e4e0d6'], ['white', '#e9e9e6'], ['black', '#1b1b1c'],
  ['dark grey', '#4a4c50'], ['dark gray', '#4a4c50'], ['light grey', '#b9bbbe'], ['light gray', '#b9bbbe'], ['grey', '#808285'], ['gray', '#808285'],
];
/** Words for each material (the first word that appears wins the base). */
const WORDS = [
  ['car paint', 'carpaint'], ['cast iron', 'iron'], ['carbon fiber', 'carbon'], ['carbon fibre', 'carbon'], ['steel', 'steel'], ['iron', 'iron'], ['aluminium', 'aluminium'], ['aluminum', 'aluminium'],
  ['chrome', 'chrome'], ['gold', 'gold'], ['copper', 'copper'], ['brass', 'brass'], ['bronze', 'bronze'], ['patina', 'patina'], ['verdigris', 'patina'],
  ['plastic', 'plastic'], ['rubber', 'rubber'], ['ceramic', 'tiles'], ['tiles', 'tiles'], ['tile', 'tiles'], ['concrete', 'concrete'], ['cement', 'concrete'],
  ['marble', 'marble'], ['bricks', 'bricks'], ['brick', 'bricks'], ['stone', 'stone'], ['rock', 'stone'], ['planks', 'planks'], ['plank', 'planks'], ['boards', 'planks'],
  ['wooden', 'wood'], ['wood', 'wood'], ['oak', 'wood'], ['pine', 'wood'], ['walnut', 'wood'], ['leather', 'leather'], ['fabric', 'fabric'], ['cloth', 'fabric'], ['canvas', 'fabric'],
  ['cotton', 'fabric'], ['scales', 'scales'], ['scaly', 'scales'], ['snow', 'snow'], ['sand', 'sand'], ['mud', 'mud'], ['moss', 'moss'], ['glowing', 'glow'], ['neon', 'glow'], ['lava', 'glow'],
  ['metal', 'steel'], ['metallic', 'steel'], ['paint', 'paint'], ['painted', 'paint'],
];
/** Things that build up on a surface: each becomes its own layer with a mask that puts it where it collects. */
const EFFECTS = {
  rust: { words: ['rust', 'rusty', 'rusted', 'rusting'], mat: 'rust', label: 'Rust', gens: [['dirt', { amount: 0.5, breakup: 0.7 }, 'replace'], ['noise', { type: 'clouds', amount: 0.45, sharp: 0.4 }, 'max']] },
  dust: { words: ['dust', 'dusty'], mat: 'dust', label: 'Dust', opacity: 0.7, keepHeight: true, gens: [['up', { amount: 0.3, breakup: 0.5 }, 'replace'], ['noise', { type: 'clouds', amount: 0.6, sharp: 0.2 }, 'multiply']] },
  dirt: { words: ['dirt', 'dirty', 'grime', 'grimy', 'grunge', 'filthy'], mat: 'ground', label: 'Dirt', opacity: 0.85, keepHeight: true, gens: [['dirt', { amount: 0.45 }, 'replace']] },
  moss: { words: ['moss', 'mossy', 'overgrown'], mat: 'moss', label: 'Moss', gens: [['up', { amount: 0.35, breakup: 0.6 }, 'replace'], ['ao', { amount: 0.45 }, 'max'], ['noise', { type: 'clouds', amount: 0.55, sharp: 0.5 }, 'multiply']] },
  snow: { words: ['snow', 'snowy', 'frost', 'frosted', 'icy'], mat: 'snow', label: 'Snow', gens: [['up', { amount: 0.45, breakup: 0.4 }, 'replace']] },
  mud: { words: ['mud', 'muddy'], mat: 'mud', label: 'Mud', gens: [['ground', { amount: 0.35 }, 'replace'], ['noise', { type: 'clouds', amount: 0.5 }, 'multiply']] },
  edges: { words: ['bare edges', 'worn edges', 'bare metal edges', 'scuffed edges', 'chipped edges'], mat: 'steel', label: 'Bare edges', params: { rough: 0.25 }, opacity: 0.9, gens: [['edges', { amount: 0.3, sharp: 0.8 }, 'replace']] },
};
const WEAR = ['worn', 'old', 'aged', 'weathered', 'chipped', 'peeling', 'cracked', 'scratched', 'battle', 'used', 'beaten', 'damaged', 'abandoned', 'vintage', 'antique', 'grungy', 'rough-looking'];
const words = (t) => ` ${String(t).toLowerCase().replace(/[^a-z0-9\s-]/g, ' ').replace(/\s+/g, ' ')} `;
const has = (t, w) => t.includes(` ${w} `);
function colorIn(t, raw = '') { for (const [w, hex] of COLORS) if (has(t, w)) return { word: w, hex }; const m = raw.match(/#([0-9a-f]{6})\b/); return m ? { word: '#' + m[1], hex: '#' + m[1] } : null; }
/** How well a smart material fits the words: its name, description and the materials inside it. */
function smartScore(sm, t) {
  const bag = words(`${sm.id.replace(/-/g, ' ')} ${sm.label} ${sm.hint} ${sm.layers.map((L) => (L.fill?.mat || '') + ' ' + (L.name || '')).join(' ')}`);
  let s = 0; for (const w of t.trim().split(' ')) { if (w.length < 3) continue; if (bag.includes(` ${w} `)) s += 2; else if (bag.includes(` ${w.slice(0, Math.max(4, w.length - 2))}`)) s += 1; }
  if (t.includes(sm.label.toLowerCase())) s += 6; return s;
}
/** The layer inside a group (or the layer itself) that the description’s color should go to. */
export function colorTarget(L) {
  const list = L.kind === 'group' ? L.children : [L];
  const pref = ['painted', 'paint', 'carpaint', 'plastic', 'leather', 'fabric', 'rubber', 'tiles'];
  for (const id of pref) { const x = list.find((c) => c.fill?.mat === id); if (x) return x; }
  return list.find((c) => c.fill?.mat && (materialById(c.fill.mat)?.params || []).some((p) => p.id === 'color')) || null;
}
function effectLayer(e) {
  const L = materialLayer(e.mat, { name: e.label, opacity: e.opacity ?? 1, params: e.params || {} }); if (!L) return null;
  if (e.keepHeight) L.chans = { ...L.chans, height: false };
  L.mask = makeMask(e.gens.map(([k, p, mode]) => generator(k, p, mode))); return L;
}
/**
 * Turns a description into layers: { layers: [...], summary } (nothing is added here). The best smart material
 * when the words talk about wear, otherwise a material; a color word colors it; build-up words add their own layers.
 */
export function planFromText(text, { hasLayers = false } = {}) {
  const t = words(text); const color = colorIn(t, String(text).toLowerCase()); const out = []; const said = [];
  const effects = Object.entries(EFFECTS).filter(([, e]) => e.words.some((w) => has(t, w))).map(([k]) => k);
  const worn = WEAR.some((w) => has(t, w)) || effects.includes('edges');
  const base = WORDS.find(([w]) => has(t, w)); const baseId = base?.[1] || null;
  const onlyEffects = effects.length && (!baseId || EFFECTS[Object.keys(EFFECTS).find((k) => EFFECTS[k].mat === baseId)]?.words.some((w) => has(t, w))) && hasLayers;
  if (onlyEffects) {
    for (const k of effects) { const L = effectLayer(EFFECTS[k]); if (L) { out.push(L); said.push(EFFECTS[k].label.toLowerCase()); } }
    return { layers: out, summary: `Added ${said.join(' and ')} where ${said.length > 1 ? 'they collect' : 'it collects'}.` };
  }
  let main = null;
  if (worn || effects.length) { // a smart material, if one fits well
    const ranked = SMART_MATERIALS.map((sm) => ({ sm, s: smartScore(sm, t) })).sort((a, b) => b.s - a.s);
    if (ranked[0]?.s >= 3) { main = smartLayer(ranked[0].sm.id); said.push(`“${ranked[0].sm.label}”`); }
  }
  if (!main && baseId) {
    const id = baseId === 'paint' ? (has(t, 'metal') || has(t, 'steel') || has(t, 'iron') ? 'painted' : 'paint') : baseId;
    main = materialLayer(id); if (main) said.push(materialById(id).label.toLowerCase());
  }
  if (!main && color) { main = plainFill({ color: color.hex, rough: 0.5, metal: 0 }, { name: color.word[0].toUpperCase() + color.word.slice(1) }); said.push('a plain color'); }
  if (!main) return { layers: [], summary: 'I couldn’t tell which material that is. Try words like steel, rust, wood, leather, concrete, stone or plastic, maybe with a color and how worn it is.' };
  // color and finish
  if (color) { const c = colorTarget(main); if (c?.fill?.mat) { c.fill.params = { ...c.fill.params, color: color.hex }; said.push(`in ${color.word}`); } else if (main.fill && !main.fill.mat) main.fill.values.color = color.hex; }
  const shiny = ['shiny', 'glossy', 'polished', 'wet', 'lacquered', 'varnished'].some((w) => has(t, w)), matte = ['matte', 'matt', 'dull', 'chalky', 'rough'].some((w) => has(t, w));
  if (shiny || matte) { const c = colorTarget(main) || (main.fill ? main : null); if (c?.fill) { if (c.fill.mat) c.fill.params = { ...c.fill.params, rough: shiny ? 0.15 : 0.8 }; else c.fill.values.rough = shiny ? 0.15 : 0.8; said.push(shiny ? 'glossy' : 'matte'); } }
  out.push(main);
  // build-up the main layer doesn’t already have
  const inMain = new Set(allLayers([main]).map((L) => L.fill?.mat));
  for (const k of effects) { const e = EFFECTS[k]; if (inMain.has(e.mat) || e.mat === baseId) continue; const L = effectLayer(e); if (L) { out.push(L); said.push(`with ${e.label.toLowerCase()}`); } }
  return { layers: out, summary: `Added ${said.join(', ')}.` };
}
