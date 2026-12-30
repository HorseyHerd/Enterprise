// Material textures and surface details for Enterprise 3D's Attributes panel, and image-based lighting (HDRI).
// Textures: a picture for each part of a physically based material (color, bumps, roughness, metal, shadowed
// corners, height, glow, see-through), with one shared placement. "Load a texture set" takes a folder's worth of
// pictures and puts each where its file name says (base color, normal, roughness, ORM packs and more).
import * as THREE from 'three';
import { h } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { button, iconBtn, field, num, select, toggle, slider, colorInput, toast, ask, contextMenu } from '../../core/ui.js';
import { materialMaps, hdriSun, hdriTexture, makeMaterial, setupEnvironment, whenMaterialReady, MATERIAL_PRESETS } from './build.js';

/* ---------- Material previews: a ball in a small soft-box studio, rendered once per look ---------- */
let rig = null; const thumbs = new Map(); let queue = Promise.resolve();
function thumbRig() {
  if (rig) return rig;
  const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); r.setPixelRatio(1);
  r.toneMapping = THREE.ACESFilmicToneMapping; r.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene(); setupEnvironment(scene, r, { env: 'softbox' });
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'); // a checked card behind, so glass shows what it bends
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { g.fillStyle = (x + y) % 2 ? '#3a3e46' : '#2a2d33'; g.fillRect(x * 8, y * 8, 8, 8); }
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.magFilter = THREE.NearestFilter; tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(3, 3);
  const back = new THREE.Mesh(new THREE.PlaneGeometry(7, 7), new THREE.MeshBasicMaterial({ map: tex })); back.position.z = -2.4; scene.add(back);
  const key = new THREE.DirectionalLight('#ffffff', 1.4); key.position.set(-2.5, 3, 3); scene.add(key);
  const cam = new THREE.PerspectiveCamera(27, 1, 0.1, 20); cam.position.set(0, 0.4, 4.6); cam.lookAt(0, 0, 0);
  const ball = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 40), new THREE.MeshBasicMaterial()); scene.add(ball);
  rig = { r, scene, cam, ball }; return rig;
}
const TEX_PROPS = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'bumpMap', 'displacementMap', 'emissiveMap', 'alphaMap'];
/** A preview picture (data URL) of a material on a ball. Renders one at a time; the same look is rendered once. */
export function materialThumb(m, ctx = {}, size = 112) {
  const key = size + JSON.stringify(m); const hit = thumbs.get(key); if (hit) return hit;
  const p = (queue = queue.then(async () => {
    const T = thumbRig(); await whenMaterialReady(m, ctx);
    const mat = makeMaterial(m, ctx); T.ball.material = mat; T.r.setSize(size, size, false); T.r.render(T.scene, T.cam);
    const url = T.r.domElement.toDataURL('image/png'); TEX_PROPS.forEach((k) => mat[k]?.dispose?.()); mat.dispose(); return url;
  }).catch(() => null));
  thumbs.set(key, p); if (thumbs.size > 300) thumbs.delete(thumbs.keys().next().value);
  return p;
}
const showThumb = (el, m, ctx) => materialThumb(m, ctx).then((u) => { if (u) { el.style.background = `center / cover no-repeat url("${u}")`; el.classList.add('img'); } });

/* ---------- The material library: the presets in groups, and the project's own saved materials ---------- */
export const LIBRARY = [
  ['Basics', ['plastic', 'matte', 'rubber', 'ceramic', 'velvet', 'carpaint', 'neon']],
  ['Metal', ['chrome', 'mirror', 'gold', 'copper', 'steel', 'aluminum']],
  ['Glass', ['glass', 'frosted', 'bottle', 'diamond', 'ice', 'water', 'bubble']],
  ['Building', ['concrete', 'asphalt', 'bricks', 'stone', 'wood', 'grass', 'checker', 'grid']],
];
const myList = (project) => project.data('materials3d', () => ({ list: [] })).list;
const presetLook = (k) => { const p = { ...MATERIAL_PRESETS[k], preset: k }; delete p.label; return p; };
let lastGroup = null;
/** env: { edit, project, getAssetURL } */
export function materialLibrary(r, env) {
  const { edit, project } = env; const m = r.material || {}; const ctx = { getAssetURL: env.getAssetURL };
  const mine = myList(project);
  const groupOf = (k) => LIBRARY.find(([, ks]) => ks.includes(k))?.[0];
  let group = lastGroup || groupOf(m.preset) || 'Basics';
  const grid = h('div.se-presets.mtl-lib'); const tabs = h('div.mtl-tabs');
  const applyPreset = (k) => edit('Material', () => { const p = presetLook(k); const maps = { ...materialMaps(m) }; if (p.pattern) delete maps.color; r.material = { ...p, ...(Object.keys(maps).length ? { maps, ...(m.uv ? { uv: m.uv } : {}) } : {}) }; });
  const item = (label, look, on, onClick, onMenu) => { const ball = h('div.se-ball'); const el = h('div', { class: 'se-preset' + (on ? ' on' : ''), title: label, onclick: onClick, oncontextmenu: onMenu }, ball, h('span', label)); ball.style.background = look.color || '#888'; showThumb(ball, look, ctx); return el; };
  const draw = () => {
    tabs.replaceChildren(...[...LIBRARY.map(([g]) => g), 'Mine'].map((g) => h('button', { class: g === group ? 'on' : '', onclick: () => { group = lastGroup = g; draw(); } }, g === 'Mine' ? `Mine${mine.length ? ' · ' + mine.length : ''}` : g)));
    if (group === 'Mine') {
      grid.replaceChildren(...mine.map((x) => item(x.name, x.material, false, () => edit('Material: ' + x.name, () => { r.material = JSON.parse(JSON.stringify(x.material)); }),
        (e) => { e.preventDefault(); contextMenu(e, [
          { label: 'Update from this shape', icon: 'refresh-cw', onClick: () => { x.material = JSON.parse(JSON.stringify(r.material)); project.touch(); draw(); } },
          { label: 'Rename…', icon: 'pencil', onClick: async () => { const n = await ask({ title: 'Rename material', value: x.name, okLabel: 'Rename' }); if (n?.trim()) { x.name = n.trim(); project.touch(); draw(); } } },
          { label: 'Remove from my materials', icon: 'trash-2', danger: true, onClick: () => { mine.splice(mine.indexOf(x), 1); project.touch(); draw(); } }]); })),
        h('div.se-preset.mtl-save', { title: 'Keep this shape’s material to use again in this project', onclick: () => saveMine(r, env).then((ok) => ok && draw()) }, h('div.se-ball.mtl-plus', icon('plus', 18)), h('span', 'Save this one')));
    } else grid.replaceChildren(...(LIBRARY.find(([g]) => g === group)?.[1] || []).map((k) => item(MATERIAL_PRESETS[k].label, presetLook(k), m.preset === k, () => applyPreset(k))));
  };
  draw();
  return h('div.mtl-libwrap', tabs, grid);
}
/** Keep a shape's material in the project's "Mine" list. */
export async function saveMine(r, env) {
  const name = await ask({ title: 'Save to my materials', label: 'A name to find it by', value: MATERIAL_PRESETS[r.material?.preset]?.label || 'My material', okLabel: 'Save' }); if (!name?.trim()) return false;
  myList(env.project).push({ id: 'mat' + Date.now().toString(36), name: name.trim(), material: JSON.parse(JSON.stringify(r.material || {})) }); env.project.touch();
  lastGroup = 'Mine'; toast(`Saved “${name.trim()}”. Find it under Mine in the material library.`, { ms: 2600 }); return true;
}

/** The parts of a material that can take a picture. linear: the picture holds numbers (not colors). */
export const MAP_SLOTS = [
  { key: 'color', label: 'Base color', hint: 'The surface’s own colors (albedo)' },
  { key: 'normal', label: 'Normal', hint: 'Fine bumps and dents that catch the light (purple-blue picture)', linear: true },
  { key: 'roughness', label: 'Roughness', hint: 'Where it is matte (white) or glossy (black)', linear: true },
  { key: 'metalness', label: 'Metal', hint: 'Where it is metal (white) or not (black)', linear: true },
  { key: 'ao', label: 'Occlusion', hint: 'Shadowed cracks and corners (ambient occlusion)', linear: true },
  { key: 'height', label: 'Height', hint: 'Raised (white) and sunken (black) parts', linear: true },
  { key: 'emissive', label: 'Glow', hint: 'Parts that give off light' },
  { key: 'opacity', label: 'Cut-out', hint: 'Where it is solid (white) or see-through (black): leaves, fences, lace', linear: true },
];

/* ---------- Texture sets: which file is which map ---------- */
const WORD = (w) => new RegExp(`(^|[^a-z])(${w})([^a-z]|$)`, 'i');
const RULES = [
  ['orm', WORD('orm|arm|rma|occlusion[-_ ]?roughness[-_ ]?metal(lic|ness)?')],
  ['normal', /normal|(^|[^a-z])(nrm|nor|nml|norm)([^a-z]|$)|(^|[_\-. ])n$/i],
  ['gloss', /gloss/i],
  ['roughness', /rough|(^|[^a-z])rgh([^a-z]|$)/i],
  ['metalness', /metal|(^|[^a-z])(mtl|met)([^a-z]|$)/i],
  ['ao', /ambient[-_ ]?occlusion|occlusion|(^|[^a-z])ao([^a-z]|$)/i],
  ['height', /height|displace|(^|[^a-z])(disp|bump|depth|hgt)([^a-z]|$)/i],
  ['emissive', /emissi|emission|(^|[^a-z])(glow|illum|emit)([^a-z]|$)/i],
  ['opacity', /opacity|alpha|transparen|(^|[^a-z])(mask|cutout)([^a-z]|$)/i],
  ['color', /base[-_ ]?colou?r|albedo|diffuse|(^|[^a-z])(diff|col|colou?r|basecol|base|tex)([^a-z]|$)/i],
];
/** Sort picture files into maps by their names. Returns { maps: { key: File }, flags, unknown: [File], skipped: [File] }. */
/** The part of each name that differs: "metal_albedo", "metal_gloss" -> "albedo", "gloss" (so a material called "metal" is not a metal map). */
function distinctParts(names) {
  if (names.length < 2) return names;
  const low = names.map((n) => n.toLowerCase()); let pre = low[0];
  for (const n of low) while (!n.startsWith(pre)) pre = pre.slice(0, -1);
  const cut = pre.search(/[-_ .][^-_ .]*$/); const p = cut >= 0 ? cut + 1 : 0; // only whole words
  let suf = low[0].slice(p); for (const n of low) while (!n.endsWith(suf)) suf = suf.slice(1);
  const sc = suf.search(/[-_ .]/); const sLen = sc >= 0 ? suf.length - sc : 0;
  return names.map((n) => n.slice(p, n.length - sLen) || n);
}
export function classifyTextureFiles(files) {
  const maps = {}; const flags = {}; const unknown = []; const skipped = [];
  const parts = distinctParts(files.map((f) => f.name.replace(/\.[^.]+$/, '')));
  for (const [fi, f] of files.entries()) {
    const n = parts[fi];
    if (/(^|[^a-z])(spec|specular|preview|thumb|thumbnail)([^a-z]|$)/i.test(n) && !/gloss/i.test(n)) { skipped.push(f); continue; } // other workflows, and previews
    const hit = RULES.find(([, re]) => re.test(n)); if (!hit) { unknown.push(f); continue; }
    let k = hit[0];
    if (k === 'gloss') { k = 'roughness'; flags.gloss = true; }
    if (k === 'normal') { if (/(^|[^a-z])(dx|directx|d3d)([^a-z]|$)/i.test(n)) flags.normalFlipY = true; else if (/(^|[^a-z])(gl|opengl|ogl)([^a-z]|$)/i.test(n)) flags.normalFlipY = false; }
    if (k === 'orm') { for (const x of ['ao', 'roughness', 'metalness']) maps[x] ||= f; continue; } // one picture: occlusion in red, roughness in green, metal in blue
    if (!maps[k] || (k === 'normal' && /gl/i.test(n))) maps[k] = f; else skipped.push(f);
  }
  if (!maps.color && unknown.length === 1) maps.color = unknown.shift(); // a lone picture is the color
  return { maps, flags, unknown, skipped };
}

/**
 * env: { edit, sec, project, platform, shell, refresh }. Returns the Textures and Surface details sections for a shape.
 */
export function materialExtraSections(r, env) {
  const { edit, sec, project, platform } = env;
  const m = r.material ||= { color: '#cccccc' }; const maps = materialMaps(m);
  const set = (patch, label = 'Material', soft = false) => edit(label, () => { r.material = { ...r.material, ...patch }; for (const k of Object.keys(patch)) if (patch[k] === undefined) delete r.material[k]; }, { merge: true, soft });
  const setMap = (key, id, label) => edit(label, () => {
    const mm = { ...r.material }; const next = { ...materialMaps(mm) }; delete mm.map; // the old single picture becomes the color map
    if (id) next[key] = id; else delete next[key];
    if (id && key === 'roughness' && mm.roughness == null) mm.roughness = 1; // a map is multiplied by the slider: start from all of it
    if (id && key === 'metalness') mm.metalness = 1;
    if (id && key === 'color' && !mm.tintMap) mm.color = '#ffffff';
    if (Object.keys(next).length) mm.maps = next; else delete mm.maps;
    r.material = mm;
  });
  const pick = async (key) => { const [f] = await platform.openFiles({ accept: 'image/*' }); if (!f) return; const a = await project.assets.add(f, { type: 'image' }); setMap(key, a.id, 'Texture: ' + MAP_SLOTS.find((x) => x.key === key).label.toLowerCase()); };
  const thumb = (id) => { const t = h('span.mtl-thumb'); if (id) Promise.resolve(project.assets.url?.(id)).then((u) => { if (u) t.style.backgroundImage = `url("${u}")`; }); return t; };
  const rows = MAP_SLOTS.map((slot) => {
    const id = maps[slot.key]; const a = id ? project.assets.get(id) : null;
    return h('div.mtl-row', { title: slot.hint }, thumb(id), h('span.mtl-name', h('b', slot.label), h('span.small.muted', a ? a.name : 'None')),
      button({ label: id ? 'Change' : 'Add', size: 'sm', variant: 'ghost', onClick: () => pick(slot.key) }),
      id ? iconBtn('x', 'Remove this picture', () => setMap(slot.key, null, 'Remove texture'), { size: 'sm' }) : null);
  });
  const uv = m.uv || {}; const rep = Array.isArray(uv.repeat) ? uv.repeat : [+uv.repeat || +m.repeat || 1, +uv.repeat || +m.repeat || 1];
  const setUV = (patch) => set({ uv: { ...uv, repeat: rep, ...patch }, repeat: undefined }, 'Texture placement', true);
  const any = Object.keys(maps).length > 0;
  const textures = sec('Textures',
    h('div.row.wrap', button({ label: 'Load a texture set…', icon: 'images', size: 'sm', title: 'Pick all the pictures of one material at once; each goes where its file name says (base color, normal, roughness…)', onClick: () => loadTextureSet(r, env) })),
    h('div.mtl-list', ...rows),
    any ? h('div.se-grid2',
      field('Repeat across', num({ value: rep[0], min: 0.01, max: 1000, step: 0.25, onChange: (v) => setUV({ repeat: [v, rep[1]] }) })),
      field('Repeat up', num({ value: rep[1], min: 0.01, max: 1000, step: 0.25, onChange: (v) => setUV({ repeat: [rep[0], v] }) })),
      field('Shift across', num({ value: (uv.offset || [0, 0])[0], step: 0.05, onChange: (v) => setUV({ offset: [v, (uv.offset || [0, 0])[1]] }) })),
      field('Shift up', num({ value: (uv.offset || [0, 0])[1], step: 0.05, onChange: (v) => setUV({ offset: [(uv.offset || [0, 0])[0], v] }) })),
      field('Turn', num({ value: uv.rotation || 0, step: 5, suffix: '°', onChange: (v) => setUV({ rotation: v }) }))) : null,
    maps.normal ? slider({ label: 'Bump strength (normal map)', min: 0, max: 3, step: 0.05, value: m.normalStrength ?? 1, onInput: (v) => set({ normalStrength: v }, 'Normal strength', true) }).el : null,
    maps.normal ? h('label.row.small', { title: 'Some normal maps are made with green pointing down (DirectX style). Turn this on if bumps look dented.' }, toggle({ value: !!m.normalFlipY, onChange: (v) => set({ normalFlipY: v || undefined }, 'Normal map style') }), 'Green points down (DirectX style)') : null,
    maps.roughness ? h('label.row.small', { title: 'A gloss map is white where it is shiny: the opposite of roughness.' }, toggle({ value: !!m.gloss, onChange: (v) => set({ gloss: v || undefined }, 'Gloss map') }), 'This is a gloss map (white = shiny)') : null,
    maps.ao ? slider({ label: 'Occlusion strength', min: 0, max: 2, step: 0.05, value: m.aoStrength ?? 1, onInput: (v) => set({ aoStrength: v }, 'Occlusion strength', true) }).el : null,
    maps.height ? field('Height makes', select({ options: [{ value: 'bump', label: 'Bumps in the shading' }, { value: 'displace', label: 'Real raised shape (needs many faces)' }], value: m.heightMode || 'bump', onChange: (v) => set({ heightMode: v === 'bump' ? undefined : v, heightAmount: undefined }, 'Height mode') })) : null,
    maps.height ? slider({ label: m.heightMode === 'displace' ? 'Height (m)' : 'Bump amount', min: 0, max: m.heightMode === 'displace' ? 0.5 : 4, step: m.heightMode === 'displace' ? 0.005 : 0.05, value: m.heightAmount ?? (m.heightMode === 'displace' ? 0.05 : 1), onInput: (v) => set({ heightAmount: v }, 'Height amount', true) }).el : null,
    maps.opacity ? h('label.row.small', toggle({ value: m.cutout !== false, onChange: (v) => set({ cutout: v ? undefined : false }, 'Cut-out') }), 'Cut out cleanly (off: soft see-through)') : null,
    any && r.smooth?.on !== true && m.heightMode === 'displace' ? h('div.small.muted', 'Tip: turn on Smooth preview (key 3) or add a Smooth modifier so the height has faces to move.') : null);

  const pane = (label, on, body) => h('details.mtl-more', { open: on }, h('summary', label), ...body);
  const physKeys = ['sheen', 'iridescence', 'anisotropy', 'specular', 'tint', 'dispersion', 'clearcoat', 'transmission'];
  const surface = sec('Surface details',
    pane('Cloth sheen (velvet, fabric)', m.sheen > 0, [slider({ label: 'Sheen', min: 0, max: 1, step: 0.01, value: m.sheen ?? 0, onInput: (v) => set({ sheen: v || undefined }, 'Sheen', true) }).el,
      h('div.row', field('Sheen color', colorInput({ value: m.sheenColor || '#ffffff', onInput: (v) => set({ sheenColor: v }, 'Sheen color', true) })), slider({ label: 'Softness', min: 0, max: 1, step: 0.01, value: m.sheenRoughness ?? 0.6, onInput: (v) => set({ sheenRoughness: v }, 'Sheen softness', true) }).el)]),
    pane('Clear coat (car paint, varnish)', m.clearcoat > 0, [slider({ label: 'Clear coat', min: 0, max: 1, step: 0.01, value: m.clearcoat ?? 0, onInput: (v) => set({ clearcoat: v || undefined }, 'Clear coat', true) }).el,
      slider({ label: 'Coat roughness', min: 0, max: 1, step: 0.01, value: m.clearcoatRoughness ?? 0.1, onInput: (v) => set({ clearcoatRoughness: v }, 'Coat roughness', true) }).el]),
    pane('Brushed metal (stretched highlights)', m.anisotropy > 0, [slider({ label: 'Brushing', min: 0, max: 1, step: 0.01, value: m.anisotropy ?? 0, onInput: (v) => set({ anisotropy: v || undefined }, 'Brushing', true) }).el,
      slider({ label: 'Direction', min: 0, max: 180, step: 1, unit: '°', value: m.anisotropyRotation ?? 0, onInput: (v) => set({ anisotropyRotation: v }, 'Brushing direction', true) }).el]),
    pane('Rainbow film (soap bubbles, oil, beetles)', m.iridescence > 0, [slider({ label: 'Film', min: 0, max: 1, step: 0.01, value: m.iridescence ?? 0, onInput: (v) => set({ iridescence: v || undefined }, 'Rainbow film', true) }).el,
      slider({ label: 'Film thickness', min: 100, max: 1200, step: 10, unit: ' nm', value: m.iridescenceThickness ?? 400, onInput: (v) => set({ iridescenceThickness: v }, 'Film thickness', true) }).el]),
    pane('Glass and liquids', m.transmission > 0 || !!m.tint, [slider({ label: 'See-through (light passes)', min: 0, max: 1, step: 0.01, value: m.transmission ?? 0, onInput: (v) => set({ transmission: v || undefined, thickness: m.thickness ?? 0.5 }, 'See-through', true) }).el,
      h('div.se-grid2', field('Refraction (IOR)', num({ value: m.ior ?? 1.45, min: 1, max: 2.5, step: 0.01, title: 'Water 1.33, glass 1.5, diamond 2.42', onChange: (v) => set({ ior: v }, 'Refraction') })),
        field('Thickness (m)', num({ value: m.thickness ?? 0.5, min: 0, max: 10, step: 0.05, onChange: (v) => set({ thickness: v }, 'Thickness') }))),
      h('div.row', field('Tint inside', colorInput({ value: m.tint || '#ffffff', onInput: (v) => set({ tint: v === '#ffffff' ? undefined : v }, 'Tint', true) })), field('Tint depth (m)', num({ value: m.tintDistance ?? 0.5, min: 0.01, max: 100, step: 0.05, onChange: (v) => set({ tintDistance: v }, 'Tint depth') }))),
      slider({ label: 'Color split (dispersion)', min: 0, max: 1, step: 0.01, value: m.dispersion ?? 0, onInput: (v) => set({ dispersion: v || undefined }, 'Dispersion', true) }).el]),
    pane('Reflection strength', m.specular != null, [slider({ label: 'Reflections', min: 0, max: 1, step: 0.01, value: m.specular ?? 1, onInput: (v) => set({ specular: v }, 'Reflections', true) }).el,
      h('div.row', field('Reflection tint', colorInput({ value: m.specularColor || '#ffffff', onInput: (v) => set({ specularColor: v }, 'Reflection tint', true) })), m.specular != null ? button({ label: 'Reset', size: 'sm', variant: 'ghost', onClick: () => set({ specular: undefined, specularColor: undefined }, 'Reflections') }) : null)]),
    physKeys.some((k) => m[k] > 0 || (k === 'tint' && m.tint)) ? h('div.small.muted', 'These need more work from the graphics card; the photoreal renderer shows them best.') : null);
  return [textures, surface];
}

/** Ask for a texture set's pictures and put each on the shape's material. Also used for several dropped pictures. */
export async function loadTextureSet(r, env, files) {
  const { project, platform, edit } = env;
  files ||= await platform.openFiles({ accept: 'image/*', multiple: true }); if (!files?.length) return false;
  const { maps, flags, unknown, skipped } = classifyTextureFiles([...files]);
  const keys = Object.keys(maps); if (!keys.length) { toast('None of those file names say what they are (like “wood_basecolor.png” or “wood_normal.png”). Add each picture to its slot instead.', { kind: 'warn', ms: 6000 }); return false; }
  const ids = {}; const added = new Map();
  for (const k of keys) { const f = maps[k]; if (!added.has(f)) added.set(f, (await project.assets.add(f, { type: 'image' })).id); ids[k] = added.get(f); }
  edit('Texture set', () => {
    const mm = { ...r.material }; delete mm.map; delete mm.pattern; delete mm.preset;
    mm.maps = ids; mm.color = '#ffffff'; delete mm.tintMap;
    mm.roughness = 1; if (ids.metalness) mm.metalness = 1; else mm.metalness = mm.metalness ?? 0;
    for (const k of ['gloss', 'normalFlipY']) { if (flags[k]) mm[k] = true; else delete mm[k]; }
    if (ids.height && !ids.normal) mm.heightAmount = mm.heightAmount ?? 1;
    r.material = mm;
  });
  const names = keys.map((k) => MAP_SLOTS.find((s) => s.key === k)?.label.toLowerCase()).filter(Boolean);
  toast(`Texture set: ${names.join(', ')}.${unknown.length ? ` Not sure about ${unknown.map((f) => f.name).join(', ')}: add ${unknown.length > 1 ? 'them' : 'it'} to a slot yourself.` : ''}${skipped.length ? ` Left out ${skipped.length} (previews, extra copies or specular maps).` : ''}`, { ms: 6500 });
  return true;
}

/* ---------- Image-based lighting ---------- */
const HDRI_ACCEPT = '.hdr,.exr,image/jpeg,image/png,image/webp';
export const hdriKindOf = (name) => (/\.exr$/i.test(name) ? 'exr' : /\.hdr$/i.test(name) ? 'hdr' : 'image');
/** Pick (or take) a lighting picture and make it the scene's environment. */
export async function chooseHdri(env, file) {
  const { project, platform } = env;
  file ||= (await platform.openFiles({ accept: HDRI_ACCEPT }))?.[0]; if (!file) return false;
  const a = await project.assets.add(file, { type: /\.(hdr|exr)$/i.test(file.name) ? 'file' : 'image' });
  env.setSettings({ env: 'hdri', background: undefined, hdri: { ...(env.settings().hdri || {}), asset: a.id, kind: hdriKindOf(file.name), rotation: env.settings().hdri?.asset ? env.settings().hdri.rotation || 0 : 0 } }, 'Lighting image');
  return true;
}
/** The settings under the environment swatches when the scene is lit by a picture. env: { project, settings(), setSettings(patch, label, soft), addSun(info) } */
export function hdriFields(env) {
  const s = env.settings(); const hd = s.hdri || {}; const a = hd.asset ? env.project.assets.get(hd.asset) : null;
  const set = (patch, label = 'Lighting image', soft = false) => env.setSettings({ hdri: { ...hd, ...patch } }, label, soft);
  const out = [h('div.se-item', h('div.se-item-h', icon('sun', 14), h('span.grow', a ? a.name : 'No lighting picture yet'), button({ label: a ? 'Change…' : 'Choose…', size: 'sm', onClick: () => chooseHdri(env) })),
    h('div.small.muted', a ? 'The picture lights the scene from every side and shows in reflections.' : 'Pick a 360° picture: an HDR or EXR file lights most realistically; a JPEG or PNG panorama works too.'))];
  if (!a) return out;
  out.push(slider({ label: 'Turn', min: 0, max: 360, step: 1, unit: '°', value: hd.rotation || 0, onChange: (v) => set({ rotation: v }, 'Turn the lighting', true) }).el,
    slider({ label: 'Strength', min: 0, max: 5, step: 0.05, value: hd.intensity ?? 1, onChange: (v) => set({ intensity: v }, 'Lighting strength', true) }).el,
    field('Behind the scene', select({ options: [{ value: 'image', label: 'The picture' }, { value: 'blur', label: 'The picture, blurred' }, { value: 'color', label: 'A plain color' }], value: hd.background || 'image', onChange: (v) => set({ background: v }, 'Background') })),
    hd.background === 'blur' ? slider({ label: 'Blur', min: 0, max: 1, step: 0.01, value: hd.blur ?? 0.35, onChange: (v) => set({ blur: v }, 'Background blur', true) }).el : null,
    h('div.row.wrap', button({ label: 'Add a sun where it is brightest', icon: 'sun', size: 'sm', title: 'A light from the brightest spot of the picture gives crisp shadows that match it', onClick: async () => {
      try { await hdriTexture(hd.asset, { getAssetURL: (id) => env.project.assets.url?.(id) }, hd.kind).promise; } catch { /* reported below */ }
      const sun = hdriSun(hd.asset, hd.rotation || 0); if (!sun || sun.dir[1] < 0.02) { toast('The picture has no clear sun or lamp above the horizon.', { kind: 'warn' }); return; }
      env.addSun(sun);
    } })));
  return out;
}

export const MATERIAL_UI_CSS = `
.mtl-list { display: flex; flex-direction: column; gap: 2px; margin: 6px 0; }
.mtl-row { display: grid; grid-template-columns: 30px 1fr auto auto; align-items: center; gap: 8px; padding: 3px 4px; border-radius: 6px; }
.mtl-row:hover { background: var(--bg-2); }
.mtl-thumb { width: 28px; height: 28px; border-radius: 5px; background: var(--bg-3) center / cover no-repeat; box-shadow: inset 0 0 0 1px var(--line); }
.mtl-name { display: flex; flex-direction: column; min-width: 0; line-height: 1.2; }
.mtl-name b { font-weight: 500; font-size: 12.5px; }
.mtl-name .small { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mtl-more { border-top: 1px solid var(--line); padding: 4px 0; }
.mtl-more > summary { cursor: pointer; font-size: 12.5px; color: var(--text-2); padding: 4px 0; list-style-position: inside; }
.mtl-more[open] > summary { color: var(--text); }
.mtl-more > :not(summary) { margin: 4px 0 6px; }
.mtl-tabs { display: flex; gap: 2px; margin-bottom: 6px; flex-wrap: wrap; }
.mtl-tabs button { font: inherit; font-size: 11.5px; padding: 3px 8px; border-radius: 6px; border: 0; background: transparent; color: var(--text-2); cursor: pointer; }
.mtl-tabs button:hover { background: var(--bg-3); } .mtl-tabs button.on { background: var(--bg-3); color: var(--text); font-weight: 500; }
.mtl-lib { grid-template-columns: repeat(4, minmax(0, 1fr)); }
.mtl-lib .se-preset span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 100%; }
.se-ball.img { width: 48px; height: 48px; border-radius: 8px; box-shadow: none; }
.mtl-plus { display: grid; place-items: center; width: 48px; height: 48px; border-radius: 8px; box-shadow: none; border: 1px dashed var(--line); color: var(--text-2); background: transparent; }
`;
