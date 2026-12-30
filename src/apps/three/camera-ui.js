// The Camera section of Enterprise 3D's Attributes: a real lens (focal length on a sensor), depth of field with an
// f-stop and a focus distance, and guides for framing (safe areas, thirds, a mask for the final picture shape).
import { h } from '../../core/dom.js';
import { button, select, field, num, toggle } from '../../core/ui.js';
import { SENSORS, LENSES, FSTOPS, MASKS, sensorOf, sensorLabel, fovFromFocal, focalFromFov, hfovOf, sharpRange, metres, keepLens } from './lens.js';

const r3 = (v) => Math.round(v * 1000) / 1000;

/**
 * env: { edit, sec, keyBtn, vp, doc, aspect(), objects(), cameraToView(r), lookThrough(r), isLooking(r), setMain(r, v) }
 * Returns the section elements for a camera record.
 */
export function cameraSections(r, env) {
  const C = r.camera || {}; const sensor = sensorOf(C); const aspect = env.aspect();
  const focal = focalFromFov(C.fov || 60, sensor, aspect);
  const setLens = (label, mm, o) => env.edit(label, () => { r.camera = { ...r.camera, focal: r3(mm), fov: r3(fovFromFocal(mm, sensorOf(r.camera), aspect)) }; }, o);
  const cam = (label, fn, o) => env.edit(label, () => { r.camera = { ...r.camera }; fn(r.camera); }, o);
  const near = LENSES.reduce((a, b) => (Math.abs(b - focal) < Math.abs(a - focal) ? b : a));
  const lens = env.sec('Lens',
    field([env.keyBtn(r, 'fov'), 'Focal length'], num({ value: Math.round(focal * 10) / 10, min: 2, max: 2000, step: 1, width: 72, suffix: 'mm', title: 'Longer lenses see less and bring things closer; shorter ones see more', onChange: (v) => setLens('Focal length', v) })),
    field('Common lenses', select({ options: [{ value: '', label: Math.abs(near - focal) < 0.5 ? `${near} mm` : 'Choose…' }, ...LENSES.map((mm) => ({ value: String(mm), label: `${mm} mm${mm <= 18 ? ' (very wide)' : mm <= 28 ? ' (wide)' : mm <= 50 ? '' : mm <= 100 ? ' (portrait)' : ' (long)'}` }))], value: '', title: 'Pick a lens people use on set', onChange: (v) => v && setLens('Lens', +v) })),
    field('Sensor', select({ options: Object.keys(SENSORS).map((k) => ({ value: k, label: sensorLabel(k) })), value: C.sensor && SENSORS[C.sensor] ? C.sensor : 'ff', title: 'The size of the camera’s sensor or film (its film back). The lens keeps its focal length.',
      onChange: (v) => cam('Sensor', (c) => { const from = { sensor: sensorOf(c), aspect }; c.sensor = v; c.focal ??= r3(focal); keepLens(r, from, { sensor: sensorOf(c), aspect }); }) })),
    h('div.small.muted', `Sees ${Math.round(hfovOf(C.fov || 60, aspect) * 10) / 10}° across and ${Math.round((C.fov || 60) * 10) / 10}° up and down at the picture’s shape (${aspectName(aspect)}).`));

  const items = env.objects().filter((o) => o.id !== r.id && ['mesh', 'character', 'model', 'empty'].includes(o.type));
  const focusDist = C.focus ?? 5; const fstop = C.fstop || 2.8;
  const range = C.dof && !C.focusOn ? sharpRange({ focal, fstop, focus: focusDist, sensor }) : null;
  const dof = env.sec('Depth of field',
    h('label.row.small', { title: 'Renders keep what the lens is focused on sharp and blur what is nearer or farther, like a real lens' }, toggle({ value: !!C.dof, onChange: (v) => cam(v ? 'Depth of field on' : 'Depth of field off', (c) => { c.dof = v; if (v) { c.fstop ??= 2.8; c.focus ??= r3(env.focusNow(r)); } }) }), 'Blur by distance in renders'),
    C.dof ? field('Aperture', select({ options: [...new Set([...FSTOPS, fstop])].sort((a, b) => a - b).map((n) => ({ value: String(n), label: `f/${n}` })), value: String(fstop), title: 'Smaller numbers blur more (a wider opening); larger numbers keep more in focus', onChange: (v) => cam('Aperture', (c) => { c.fstop = +v; }) })) : null,
    C.dof ? field('Focus on', select({ options: [{ value: '', label: 'A distance' }, ...items.map((o) => ({ value: o.id, label: o.name }))], value: items.some((o) => o.id === C.focusOn) ? C.focusOn : '', title: 'Follow an object (the focus stays on it as things move), or set a distance you can animate', onChange: (v) => cam('Focus', (c) => { if (v) c.focusOn = v; else { delete c.focusOn; c.focus ??= r3(env.focusNow(r)); } }) })) : null,
    C.dof && !C.focusOn ? field([env.keyBtn(r, 'focus'), 'Distance'], h('div.row', num({ value: Math.round(focusDist * 100) / 100, min: 0.05, max: 100000, step: 0.1, width: 70, suffix: 'm', title: 'How far from the camera things are sharpest. Key it to pull focus.', onChange: (v) => cam('Focus distance', (c) => { c.focus = v; }) }),
      button({ icon: 'crosshair', size: 'sm', variant: 'ghost', title: 'Focus on what is in the middle of the picture', label: 'Middle', onClick: () => cam('Focus distance', (c) => { c.focus = r3(env.focusNow(r)); }) }))) : null,
    range ? h('div.small.muted', `Sharp from ${metres(range.near)} to ${metres(range.far)}. Everything from ${metres(range.hyperfocal / 2)} to ∞ is sharp when focused at ${metres(range.hyperfocal)}.`) : null,
    C.dof ? null : h('div.small.muted', 'Look through this camera to see its framing; the blur shows in Render image and Render animation.'));

  const G = C.guides || {}; const guide = (key, label, tip) => h('label.row.small', { title: tip }, toggle({ value: !!G[key], onChange: (v) => cam('Guides', (c) => { c.guides = { ...(c.guides || {}), [key]: v }; }) }), label);
  const guides = env.sec('Guides',
    h('div.small.muted', 'Shown while looking through this camera. They never appear in renders.'),
    h('div.se-grid2', guide('action', 'Safe action', 'The inner 90 %: keep action inside it, every screen shows it'), guide('title', 'Safe title', 'The inner 80 %: keep words inside it'), guide('thirds', 'Thirds', 'Lines a third of the way in, for composing'), guide('center', 'Centre', 'A cross in the middle')),
    field('Mask', select({ options: Object.entries(MASKS).map(([v, label]) => ({ value: v, label })), value: G.mask ? String(G.mask) : '', title: 'Darkens what will be cut away when the picture is cropped to another shape', onChange: (v) => cam('Guides', (c) => { c.guides = { ...(c.guides || {}) }; if (v) c.guides.mask = +v; else delete c.guides.mask; }) })));

  const use = env.sec('Camera',
    h('label.row.small', toggle({ value: C.main !== false, onChange: (v) => env.setMain(r, v) }), 'Use as the game camera'),
    h('div.row.wrap', button({ label: 'Match the editor view', icon: 'camera', size: 'sm', title: 'Move this camera to the view you see (saves a key at the playhead)', onClick: () => env.cameraToView(r) }),
      button({ label: env.isLooking(r) ? 'Stop looking through' : 'Look through', icon: 'scan-eye', size: 'sm', variant: 'ghost', onClick: () => env.lookThrough(r) })));
  return [use, lens, dof, guides];
}

function aspectName(a) {
  const known = [[16 / 9, '16:9'], [2.39, '2.39:1'], [1.85, '1.85:1'], [2, '2:1'], [4 / 3, '4:3'], [1, '1:1'], [9 / 16, '9:16'], [21 / 9, '21:9']];
  const k = known.find(([v]) => Math.abs(v - a) < 0.01); return k ? k[1] : `${Math.round(a * 100) / 100}:1`;
}
