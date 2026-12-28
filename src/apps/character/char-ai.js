// Enterprise Character: what the AI assistant can see and do. It reads the open character, changes sliders,
// makes new characters from presets or descriptions, places scars, poses and lights them, and sends them on.
import { HUMAN_TABS, HUMAN_PARAMS, fillHuman } from './params.js';
import { HUMAN_PRESETS, SCAR_SPOTS } from './presets.js';
import { ANIMAL_TABS, ANIMAL_PRESETS } from './animal-params.js';

const ALL_PRESETS = [...HUMAN_PRESETS, ...ANIMAL_PRESETS];

export const GUIDE = 'You can make and change characters (people, fantasy folk and four-legged animals such as dogs, cats, horses, deer and bears) in Enterprise Character. ' +
  'An animal is made from a description that names it (“fluffy orange cat with green eyes”) or from an animal preset; its sliders cover size, build, legs, tail, head, muzzle, ' +
  'eyes, ears, horns, mane, fur length and fluffiness, coat colors, the fur pattern (spots, stripes, tabby, calico, patches, brindle…) and markings. For plain-language changes ' +
  'call character_describe with the person’s words; it understands ages, heights, builds, hairstyles with length, curl and color, beards, eyes, ' +
  'skin, face features, expressions, clothes, horns, tusks, tails and scars. For exact values call character_set with slider names from ' +
  'character_read or character_options: sex runs 0 (feminine) to 100 (masculine), age is years, height is cm, weight and muscle are 0-100, ' +
  'percent sliders are 100 for average, colors are #rrggbb. To start over use character_new with a preset or a description. ' +
  'Scars go on named spots with character_add_scar. Help the person shape the character; don’t replace choices they already made.';

const SCAR_TYPES = ['cut', 'stitched', 'burn', 'claw', 'puncture'];
const KEY_SUMMARY = ['sex', 'age', 'height', 'weight', 'muscle', 'hairStyle', 'hairLength', 'hairCurl', 'hairColor', 'beard', 'eyeColor', 'skinColor', 'top', 'bottom', 'shoes'];

/** One line about the open character for the assistant's context. */
export function contextOf(ch) {
  if (!ch) return 'Enterprise Character is open on its start screen (presets and saved characters). No character is open.';
  if (ch.kind === 'animal') {
    const p = ch.params;
    return `Open character: “${ch.name}”, an animal (shoulder height ${p.height} cm, length ${p.length}%, weight ${p.weight}/100, feet ${p.feet}, tail ${p.tail}, ears ${p.earDroop > 50 ? 'floppy' : 'upright'}, horns ${p.horns}, ` +
      `fur length ${p.furLength}/100, pattern ${p.pattern}, colors ${p.furColor} ${p.furColor2}, eyes ${p.eyeColor}; ${ch.scars?.length || 0} scar(s); pose ${ch.pose || 'stand'}).`;
  }
  const p = ch.params; const g = p.sex < 35 ? 'feminine' : p.sex > 65 ? 'masculine' : 'androgynous';
  return `Open character: “${ch.name}” (${g}, ${p.age} years, ${p.height} cm, weight ${p.weight}/100, muscle ${p.muscle}/100, hair ${p.hairStyle} length ${p.hairLength} curl ${p.hairCurl} color ${p.hairColor}` +
    `${p.beard !== 'none' ? `, ${p.beard} beard` : ''}, eyes ${p.eyeColor}, skin ${p.skinColor}, wearing ${p.top}, ${p.bottom}, ${p.shoes}; ${ch.scars?.length || 0} scar(s); pose ${ch.pose || 'stand'}).`;
}

export function tools(api) {
  const T = (name, title, description, properties, run, required = [], mutates = true) => ({ name, title, description, parameters: { type: 'object', properties, required }, run, mutates, summarize: (a) => a.text || a.preset || a.spot || a.pose || a.what || (a.settings ? Object.keys(a.settings).slice(0, 4).join(', ') : '') });
  const need = () => (api.char() ? null : { error: 'No character is open. Use character_new first.' });
  return [
    T('character_read', 'Read the character', 'Read the open character: its name, every slider value, its scars, pose and lighting.', {}, async () => {
      const ch = api.char(); if (!ch) return { error: 'No character is open.', presets: ALL_PRESETS.map((p) => p.id) };
      return { name: ch.name, kind: ch.kind, settings: ch.params, scars: (ch.scars || []).map((s) => ({ spot: s.spot || 'placed by hand', type: s.type, length_cm: s.length, age: s.age })), pose: ch.pose || 'stand', lighting: ch.light || 'studio' };
    }, [], false),
    T('character_options', 'List the sliders', 'List every slider of the open character with its range or choices, grouped as in the app (for people: body, face, hair, skin, clothes, extras; for animals: body, head, coat). Optionally only one group.', {
      group: { type: 'string', enum: [...new Set([...HUMAN_TABS, ...ANIMAL_TABS].map((t) => t.id))] } }, async (a) => {
      const tabsList = (api.char()?.kind === 'animal' ? ANIMAL_TABS : HUMAN_TABS).filter((t) => !a.group || t.id === a.group);
      return Object.fromEntries(tabsList.map((t) => [t.id, Object.fromEntries(t.sections.flatMap((s) => s.params).map((q) => [q.k, q.type === 'num' ? `${q.label}: ${q.min}..${q.max}${q.unit || ''} (default ${q.def})` : q.type === 'enum' ? `${q.label}: ${q.options.map((o) => o[0]).join('|')}` : `${q.label}: #rrggbb${q.matchHair ? ' or "" for same as hair' : q.auto ? ' or "" for automatic' : ''}`]))]));
    }, [], false),
    T('character_set', 'Change sliders', 'Set sliders on the open character to exact values, as { name: value }. Numbers are kept inside each slider’s range; colors are #rrggbb. One undo step.', {
      settings: { type: 'object', description: 'Slider names and values, for example { "age": 45, "hairStyle": "bob", "hairColor": "#7e2f17" }' } }, async (a) => {
      const bad = need(); if (bad) return bad;
      const s = a.settings && typeof a.settings === 'object' ? a.settings : {};
      const unknown = Object.keys(s).filter((k) => !api.param(k)); const known = Object.fromEntries(Object.entries(s).filter(([k]) => api.param(k)));
      if (!Object.keys(known).length) return { error: 'None of those are slider names. Call character_options for the list.', unknown };
      const before = { ...api.params() }; api.setMany(known, 'AI changed sliders'); const after = api.params();
      const changed = Object.keys(known).filter((k) => before[k] !== after[k]).map((k) => ({ name: k, value: after[k] }));
      const adjusted = Object.keys(known).filter((k) => api.param(k).type === 'num' && +known[k] !== after[k]).map((k) => `${k} kept at ${after[k]} (range ${api.param(k).min}..${api.param(k).max})`);
      return { ok: true, changed, ...(unknown.length ? { unknown } : {}), ...(adjusted.length ? { adjusted } : {}) };
    }, ['settings']),
    T('character_describe', 'Change by description', 'Change the open character from plain words, worked out on this device: “older with curly red hair”, “taller and more muscular”, “square jaw, thick eyebrows”, “scar across the left eye”, “wearing a striped sweater and boots”. Reports what it understood and what it didn’t.', {
      text: { type: 'string' } }, async (a) => {
      const bad = need(); if (bad) return bad; if (!a.text?.trim()) return { error: 'Give the words to apply.' };
      const r = api.applyText(String(a.text).slice(0, 600)); return { ok: true, understood: r.understood, not_understood: r.unknown };
    }, ['text']),
    T('character_new', 'New character', 'Make a new character and open it, from a preset or from a description (or both: the preset first, then the words). A description that names an animal makes an animal. Presets: ' + ALL_PRESETS.map((p) => `${p.id} (${p.label})`).join(', ') + '.', {
      preset: { type: 'string', enum: ALL_PRESETS.map((p) => p.id) }, description: { type: 'string' }, name: { type: 'string' } }, async (a) => {
      let r;
      if (a.description?.trim()) { r = api.fromText(String(a.description).slice(0, 600), a.preset, a.name); }
      else if (a.preset) { const p = ALL_PRESETS.find((x) => x.id === a.preset); if (!p) return { error: 'Unknown preset.' }; api.fromPreset(p, a.name); r = { name: a.name || p.label }; }
      else { api.fromPreset({ label: a.name || 'Character', params: {} }); r = { name: a.name || 'Character' }; }
      return { ok: true, name: r.name, ...(r.understood ? { understood: r.understood, not_understood: r.unknown } : {}) };
    }),
    T('character_add_scar', 'Add a scar', 'Add a scar on a named spot. spot: ' + SCAR_SPOTS.map((s) => s[0]).join(', ') + '. type: ' + SCAR_TYPES.join(', ') + '. length_cm 1-30, age 0 (fresh) to 100 (old and faded), angle in degrees.', {
      spot: { type: 'string', enum: SCAR_SPOTS.map((s) => s[0]) }, type: { type: 'string', enum: SCAR_TYPES }, length_cm: { type: 'number' }, age: { type: 'number' }, angle: { type: 'number' } }, async (a) => {
      const bad = need(); if (bad) return bad;
      if (api.char().kind === 'animal') return { error: 'Named spots are for people. On an animal the person places a scar by clicking on the body (Coat tab, Scars, Click to place).' };
      if (!(await api.ready())) return { error: 'The character is still being built. Try again in a moment.' };
      const extra = { type: SCAR_TYPES.includes(a.type) ? a.type : 'cut' };
      if (Number.isFinite(+a.length_cm)) extra.length = Math.max(1, Math.min(30, +a.length_cm));
      if (Number.isFinite(+a.age)) extra.age = Math.max(0, Math.min(100, +a.age));
      if (Number.isFinite(+a.angle)) extra.angle = Math.max(-90, Math.min(90, +a.angle));
      const s = api.addScarAt(a.spot, extra); return s ? { ok: true, scars: api.scars().length } : { error: 'Couldn’t find that spot on the body.' };
    }, ['spot']),
    T('character_remove_scars', 'Remove scars', 'Remove every scar from the open character.', {}, async () => { const bad = need(); if (bad) return bad; api.removeScars(); return { ok: true }; }),
    T('character_pose', 'Pose and light', 'Set the pose and/or the lighting of the view. Poses: ' + (api.poses().map((p) => p[0]).join(', ') || 'stand, idle, walk, run, tpose') + '. Lighting: ' + (api.lights().map((l) => l[0]).join(', ') || 'studio, outdoor, soft, dramatic, night') + '.', {
      pose: { type: 'string' }, lighting: { type: 'string' } }, async (a) => {
      const bad = need(); if (bad) return bad; const out = {};
      if (a.pose) { const ok = api.poses().some((p) => p[0] === a.pose); if (!ok) return { error: 'Unknown pose.', poses: api.poses().map((p) => p[0]) }; api.setPose(a.pose); out.pose = a.pose; }
      if (a.lighting) { const ok = api.lights().some((l) => l[0] === a.lighting); if (!ok) return { error: 'Unknown lighting.', lighting: api.lights().map((l) => l[0]) }; api.setLight(a.lighting); out.lighting = a.lighting; }
      return { ok: true, ...out };
    }),
    T('character_random', 'Randomize', 'Randomize the open character: what = all (a whole new person, or for an animal a new animal), face, or colors. One undo step.', { what: { type: 'string', enum: ['all', 'face', 'colors'] } }, async (a) => {
      const bad = need(); if (bad) return bad; api.randomize(['all', 'face', 'colors'].includes(a.what) ? a.what : 'face'); return { ok: true };
    }),
    T('character_send', 'Send the character', 'Send the open character to another app: 3d (as a rigged model with walk, run and idle motions), engine (to use in a game), or photo (a picture to edit).', {
      app: { type: 'string', enum: ['3d', 'engine', 'photo'] } }, async (a) => {
      const bad = need(); if (bad) return bad; if (!(await api.ready())) return { error: 'The character is still being built. Try again in a moment.' };
      if (a.app === 'photo') { await api.sendPicture('photo'); return { ok: true }; }
      if (a.app !== '3d' && a.app !== 'engine') return { error: 'app must be 3d, engine or photo.' };
      await api.sendModel(a.app); return { ok: true };
    }, ['app']),
  ];
}

/** Every setting the AI may set on a person, for validation elsewhere. */
export const SETTING_KEYS = HUMAN_PARAMS.map((q) => q.k);
export const summaryOf = (p) => Object.fromEntries(KEY_SUMMARY.map((k) => [k, fillHuman(p)[k]]));
