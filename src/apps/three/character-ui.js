// The Character panel for Enterprise 3D and Enterprise Engine: look, body, colors, clothes and hair, and poses.
import { h, injectCSS } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { button, slider, colorInput, segmented, field, toggle, toast } from '../../core/ui.js';
import { STYLES, BODIES, SKIN_TONES, HAIR_COLORS, OUTFIT, COLOR_LABELS, POSES, characterOf, presetPose, mirrorPose } from './character.js';
import * as A from './anim.js';

const CSS = `
.ch-looks { display: grid; grid-template-columns: repeat(3, 1fr); gap: 4px; }
.ch-look { display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 8px 2px 7px; border: 1px solid var(--line); border-radius: 8px; background: var(--bg-2); color: var(--text-2); font: inherit; font-size: 11.5px; cursor: pointer; }
.ch-look:hover, .ch-chip:hover { border-color: var(--line-3); color: var(--text); }
.ch-look.on, .ch-chip.on { border-color: var(--accent); color: var(--accent); background: rgba(var(--accent-rgb), .1); }
.ch-chips { display: flex; flex-wrap: wrap; gap: 4px; }
.ch-chip { padding: 3px 9px; border: 1px solid var(--line); border-radius: 999px; background: var(--bg-2); color: var(--text-2); font: inherit; font-size: 11.5px; cursor: pointer; }
.ch-swatches { display: flex; gap: 4px; flex-wrap: wrap; align-items: center; }
.ch-sw { width: 17px; height: 17px; border-radius: 50%; border: 1.5px solid rgba(0,0,0,.28); cursor: pointer; padding: 0; flex: none; }
.ch-sw.on { outline: 2px solid var(--accent); outline-offset: 1px; }
.ch-sec .slider { margin-top: 2px; }
.ch-sub { font-size: 11px; color: var(--text-3); margin: 6px 0 2px; }
`;
const BODY_NUMS = ['height', 'build', 'head', 'legs', 'arms'];
const DEFAULT_NAME = new RegExp(`^(${[...Object.values(STYLES), ...Object.values(BODIES)].map((x) => x.label).join('|')})( \\d+)?$`);
const pct = (v) => Math.round(v * 100) + '%';

/**
 * The inspector sections for a selected character.
 * ctx: { edit, sec, keyBtn, poseMode, mode, uniqueName }
 */
export function characterSections(r, { edit, sec, keyBtn, poseMode, mode, uniqueName }) {
  injectCSS('character-ui', CSS);
  const c = characterOf(r); const style = c.style;
  const keyed = A.keysOf(r, 'pose').length > 0;
  const refit = () => { if (r.posePreset && !A.keysOf(r, 'pose').length) r.pose = presetPose(r.character, r.posePreset); }; // ready-made poses fit the new body
  const setChar = (patch, label, live = false) => edit(label, () => { r.character = { ...r.character, ...patch }; refit(); }, { merge: live, soft: live });
  const setColor = (k, v, live) => edit('Change color', () => { r.character = { ...r.character, colors: { ...(r.character?.colors || {}), [k]: v } }; }, { merge: live, soft: live });
  const setStyle = (k) => edit('Look: ' + STYLES[k].label, () => {
    r.character = { ...r.character, style: k, colors: { ...STYLES[k].colors } }; // each look has its own colors
    if (DEFAULT_NAME.test(r.name || '')) r.name = uniqueName ? uniqueName(c.body !== 'adult' ? BODIES[c.body].label : STYLES[k].label) : STYLES[k].label;
  });
  const setBody = (k) => { const b = BODIES[k]; const nums = {}; for (const n of BODY_NUMS) nums[n] = b[n]; setChar({ body: k, ...nums }, 'Body: ' + b.label); };
  const num = (key, label, min, max, step, format, title) => slider({ label, min, max, step, value: c[key], format, reset: BODIES[c.body][key], onInput: (v) => setChar({ [key]: v }, 'Change ' + label.toLowerCase(), true) }).el;
  const swatches = (k, list) => h('div.ch-swatches', ...list.map((col) => h('button.ch-sw' + ((c.colors[k] || '').toLowerCase() === col ? '.on' : ''), { type: 'button', title: col, style: { background: col }, onclick: () => setColor(k, col, false) })));

  const out = [];
  out.push(h('div.se-sec.ch-sec', h('div.se-sec-h', h('span.grow', 'Look and body')),
    h('div.ch-looks', ...Object.entries(STYLES).map(([k, s]) => h('button.ch-look' + (style === k ? '.on' : ''), { type: 'button', title: s.label, onclick: () => style !== k && setStyle(k) }, icon(s.icon, 18), s.label))),
    h('div.ch-sub', 'Body'),
    h('div.ch-chips', ...Object.entries(BODIES).map(([k, b]) => h('button.ch-chip' + (c.body === k ? '.on' : ''), { type: 'button', onclick: () => setBody(k) }, b.label))),
    num('height', 'Height', 0.4, 2.6, 0.01, (v) => v.toFixed(2) + ' m'),
    num('build', 'Build', 0, 1, 0.01, (v) => (v < 0.3 ? 'Slim ' : v > 0.7 ? 'Broad ' : '') + pct(v)),
    num('head', 'Head size', 0.7, 2.6, 0.01, (v) => '×' + v.toFixed(2)),
    num('legs', 'Leg length', 0.6, 1.4, 0.01, (v) => '×' + v.toFixed(2)),
    num('arms', 'Arm length', 0.7, 1.3, 0.01, (v) => '×' + v.toFixed(2)),
    mode === 'engine' ? h('label.row.small', { style: 'margin-top:6px' }, toggle({ value: r.autoAnimate !== false, onChange: (v) => edit('Animate by itself', () => { if (v) delete r.autoAnimate; else r.autoAnimate = false; }, { soft: true }) }), 'Moves its arms and legs by itself (stands, walks, runs and jumps as it moves)') : null));

  const colorRows = Object.entries(COLOR_LABELS[style]).map(([k, label]) => field(label, h('div.row', { style: 'gap:6px;align-items:center' },
    colorInput({ value: c.colors[k] || '#ffffff', title: label, onInput: (v) => setColor(k, v, true) }),
    k === 'skin' && style === 'person' ? swatches(k, SKIN_TONES) : k === 'hair' ? swatches(k, HAIR_COLORS) : null)));
  out.push(sec('Colors', ...colorRows));

  if (style === 'person') {
    const seg = (key, label) => field(label, segmented({ options: Object.entries(OUTFIT[key]).map(([v, l]) => ({ value: v, label: l.replace(/ sleeves$/, '') })), value: c[key], onChange: (v) => setChar({ [key]: v }, label + ': ' + OUTFIT[key][v].toLowerCase()) }));
    out.push(sec('Clothes and hair', seg('hair', 'Hair'), seg('sleeves', 'Sleeves'), seg('legwear', 'Legs')));
  }

  const posKeys = A.keysOf(r, 'position').length;
  const applyPreset = (k) => edit('Pose: ' + POSES[k].label, () => { r.pose = presetPose(r.character, k); r.posePreset = k; });
  out.push(sec(h('span.grow', h('span.row', keyBtn(r, 'pose'), 'Pose')),
    h('div.pm-poses', ...Object.entries(POSES).map(([k, p]) => h('button.pm-pose' + (r.posePreset === k ? '.on' : ''), { type: 'button', title: 'Pose: ' + p.label, onclick: () => applyPreset(k) }, icon(p.icon, 16), p.label))),
    h('div.row.wrap', { style: 'margin-top:4px' },
      button({ icon: 'person-standing', label: 'Pose by hand', size: 'sm', variant: 'primary', title: 'Drag hands and feet, turn any joint (Tab)', onClick: () => poseMode.enter(r.id) }),
      button({ icon: 'flip-horizontal-2', label: 'Mirror', size: 'sm', variant: 'ghost', title: 'Swap left and right', onClick: () => edit('Mirror pose', () => { r.pose = mirrorPose(r.pose); delete r.posePreset; }) }),
      button({ icon: 'rotate-ccw', label: 'Reset', size: 'sm', variant: 'ghost', title: 'Stand straight', onClick: () => edit('Reset pose', () => { r.pose = {}; delete r.posePreset; }) })),
    keyed ? h('div.small.muted', 'The pose is animated: a change adds a key at the playhead.') : h('div.small.muted', 'To animate, pick a motion below (walk, wave, dance…), or pose at different times and press K.'),
    posKeys >= 2 ? button({ icon: 'footprints', label: 'Walk along its path', size: 'sm', title: 'Steps that match how fast it moves between its position keys, turning to face the way it goes', onClick: () => { let n = 0; edit('Walk along path', () => { n = A.walkAlongPath(r); }); toast(n ? `Added ${n} steps along the path. Change the position keys and do it again to follow.` : 'Move it between two position keys first.', { ms: 3200 }); } })
      : h('div.small.muted', 'Tip: key two places at different times, then “Walk along its path” makes it step and turn the whole way.')));
  return out;
}
