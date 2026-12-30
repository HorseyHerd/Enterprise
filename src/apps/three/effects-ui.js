// Enterprise 3D: effects for film work (the Effects menus, the shelf and the Attributes panel). Scatter: copies of objects
// over a surface. Particles worked out along the timeline, force fields that push them, and what they bump into.
// Rigid bodies: things that fall, tumble and collide, objects broken into pieces, and baking it all to keys.
// Each effect is one undoable change, and every effect gives the same picture each time it is rendered.
import * as THREE from 'three';
import { h, injectCSS } from '../../core/dom.js';
import { button, iconBtn, select, slider, toggle, num, field, toast, confirmDialog } from '../../core/ui.js';
import { newRecord } from './build.js';
import { SCATTER_DEFAULTS, MAX_COPIES, scatterInfo, copyPlacements } from './scatter.js';
import { FIELD_KINDS, COLLIDE_DEFAULTS, collideDefaults, simSettings } from './particle-sim.js';
import { animSettings, nearAngles } from './anim.js';
import { meshGeometry } from './build.js';
import { fracture } from './csg.js';
import { ekey } from './mesh.js';
import { worldAt } from './particle-sim.js';
import { RIGID_DEFAULTS, BREAK_DEFAULTS, RIGID_SHAPES, HOLD_KINDS, canBeRigid, rigidOf, breakOf, simOf } from './rigid-sim.js';

/** A rotation (degrees) that turns an object's +Z arrow to point along d ([x, y, z]). */
export function rotationFor(d) {
  const v = new THREE.Vector3(...d); if (v.lengthSq() < 1e-9) return [0, 0, 0]; v.normalize();
  const y = Math.asin(Math.max(-1, Math.min(1, v.x))), p = Math.atan2(-v.y, v.z); const r2 = (x) => Math.round(x * 1000) / 1000;
  return [r2((p * 180) / Math.PI), r2((y * 180) / Math.PI), 0];
}
export const BLOW_TOWARD = { right: [1, 0, 0], left: [-1, 0, 0], away: [0, 0, -1], toward: [0, 0, 1], up: [0, 1, 0], down: [0, -1, 0] };
const BLOW_LABELS = { right: 'Right (+X)', left: 'Left (−X)', away: 'Away from the front (−Z)', toward: 'Toward the front (+Z)', up: 'Up', down: 'Down' };

const CSS = `
.fx-src { display: grid; grid-template-columns: minmax(0, 1fr) auto auto; gap: 6px; align-items: center; padding: 2px 0; }
.fx-src > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.fx-pair { display: flex; gap: 6px; align-items: center; }
.fx-pair > span { color: var(--text-3); font-size: 12px; }
.fx-note { font-size: 12px; color: var(--text-3); }
.fx-note.warn { color: var(--warn); }
`;

export function createEffects(E) {
  injectCSS('fx-ui', CSS);
  const vp = E.vp;
  const isSurface = (r) => r?.type === 'mesh' || r?.type === 'model';
  const canCopy = (r) => r && ['mesh', 'model', 'group', 'character'].includes(r.type);
  const worldBox = (id) => { const o = vp.objects.get(id); return o ? new THREE.Box3().setFromObject(o) : new THREE.Box3(); };

  /* ================= Scatter ================= */
  /** Copies of the selected objects over the surface selected last. Returns { ok, id } or { error }. */
  function addScatter(ids = E.selOrder(), o = {}) {
    const recs = ids.map((x) => E.rec(x)).filter(Boolean);
    if (recs.length < 2) return { error: 'Select the objects to scatter first, then the surface to scatter them over (last, with Shift).' };
    const surf = recs[recs.length - 1]; if (!isSurface(surf)) return { error: `${surf.name} is not a shape to scatter over. Select the surface last.` };
    const srcs = recs.slice(0, -1).filter(canCopy); if (!srcs.length) return { error: 'Select one or more shapes, models or groups to scatter.' };
    // a first guess: copies a little apart (their width), as many as fit with room around them
    const sb = worldBox(surf.id).getSize(new THREE.Vector3()); const area = Math.max(0.01, sb.x * sb.z);
    const foot = srcs.map((x) => worldBox(x.id).getSize(new THREE.Vector3())).reduce((a, s) => Math.max(a, Math.max(s.x, s.z)), 0.05);
    const count = o.count ?? Math.round(Math.max(10, Math.min(1000, area / (foot * foot * 4))));
    const r = newRecord('scatter', { name: E.uniqueName(srcs.length === 1 ? srcs[0].name + ' scatter' : 'Scatter'), scatter: { surface: surf.id, sources: srcs.map((x) => ({ id: x.id, weight: 1 })), count, spacing: o.spacing ?? Math.round(foot * 0.7 * 100) / 100, ...(o.settings || {}) } });
    E.edit('Scatter ' + srcs.map((x) => x.name).join(', '), () => { E.doc.objects.push(r); if (o.hideSources !== false) for (const x of srcs) x.visible = false; });
    E.select(r.id); E.showDock?.('attributes');
    return { ok: true, id: r.id, name: r.name, copies: scatterInfo(vp, r.id).copies, surface: surf.name, sources: srcs.map((x) => x.name) };
  }
  /** The copies as objects of their own (to move one by hand), and the scatter gone. */
  function scatterToObjects(id) {
    const r = E.rec(id); if (r?.type !== 'scatter') return { error: 'Select a scatter.' };
    const list = copyPlacements(vp, id); if (!list.length) return { error: 'This scatter has no copies yet.' };
    if (list.length > 2000) return { error: `That would make ${list.length} objects: too many to work with one by one. Lower the number of copies first.` };
    const byId = new Map(E.doc.objects.map((x) => [x.id, x])); const t = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3(), e = new THREE.Euler();
    const kids = (pid) => E.doc.objects.filter((x) => x.parent === pid);
    const made = [];
    E.edit('Turn the copies into objects', () => {
      const group = newRecord('empty', { name: E.uniqueName(r.name) }); E.doc.objects.push(group);
      list.forEach((c, i) => {
        const src = byId.get(c.source); if (!src) return;
        // the source and everything under it, copied
        const map = new Map(); const walk = (x) => { map.set(x.id, 'obj_' + Math.random().toString(36).slice(2, 10)); for (const k of kids(x.id)) walk(k); }; walk(src);
        for (const [old, nid] of map) {
          const copy = JSON.parse(JSON.stringify(byId.get(old))); copy.id = nid; delete copy.keys;
          if (old === src.id) {
            c.matrix.decompose(t, q, s); e.setFromQuaternion(q);
            Object.assign(copy, { parent: group.id, name: `${src.name} ${i + 1}`, visible: true, position: t.toArray().map((v) => +v.toFixed(4)), rotation: [e.x, e.y, e.z].map((v) => +((v * 180) / Math.PI).toFixed(3)), scale: s.toArray().map((v) => +v.toFixed(4)) });
          } else copy.parent = map.get(copy.parent) || copy.parent;
          E.doc.objects.push(copy);
        }
        made.push(map.get(src.id));
      });
      E.doc.objects = E.doc.objects.filter((x) => x.id !== id);
    });
    E.select(null); return { ok: true, objects: made.length };
  }
  function scatterSection(r, { sec, edit }) {
    const s = { ...SCATTER_DEFAULTS, ...(r.scatter || {}) };
    const set = (patch, soft = true, label = 'Scatter') => edit(label, () => { r.scatter = { ...r.scatter, ...patch }; }, { merge: true, soft });
    const done = () => E.refreshPanel(); // after a drag: the count of copies and notes
    const info = scatterInfo(vp, r.id); const srcIds = new Set((s.sources || []).map((x) => x.id));
    const surfaces = E.doc.objects.filter((o) => isSurface(o) && o.id !== r.id);
    const candidates = E.doc.objects.filter((o) => canCopy(o) && o.id !== s.surface && !srcIds.has(o.id) && o.type !== 'scatter');
    const sources = (s.sources || []).map((x, i) => {
      const src = E.rec(x.id);
      return h('div.fx-src', h('span', { title: src?.name || 'Missing' }, src?.name || 'Missing object'),
        num({ value: x.weight ?? 1, min: 0, max: 100, step: 0.1, width: 56, title: 'How often this one is used, compared with the others', onChange: (v) => set({ sources: s.sources.map((y, j) => (j === i ? { ...y, weight: v } : y)) }, false) }),
        iconBtn('x', 'Stop scattering this one', () => set({ sources: s.sources.filter((_, j) => j !== i) }, false, 'Scatter: take one away'), { size: 'sm' }));
    });
    const tooFew = info.copies < Math.min(MAX_COPIES, info.wanted);
    const heightOn = s.low != null || s.high != null;
    return [sec('Spread',
      field('Over', select({ options: [{ value: '', label: 'Choose a surface…' }, ...surfaces.map((o) => ({ value: o.id, label: o.name }))], value: s.surface || '', onChange: (v) => set({ surface: v || null }, false, 'Scatter: surface') })),
      h('div.small.dim', 'Copies of'), ...sources,
      candidates.length ? select({ options: [{ value: '', label: 'Add an object…' }, ...candidates.map((o) => ({ value: o.id, label: o.name }))], value: '', onChange: (v) => { if (v) set({ sources: [...(s.sources || []), { id: v, weight: 1 }] }, false, 'Scatter: add an object'); } }) : null,
      slider({ label: 'Copies', min: 0, max: 5000, step: 1, value: Math.min(5000, s.count), onInput: (v) => set({ count: v }), onChange: done }).el,
      slider({ label: 'Keep apart by', min: 0, max: 20, step: 0.05, value: s.spacing, unit: ' m', onInput: (v) => set({ spacing: v }), onChange: done }).el,
      h('div.fx-note' + (tooFew ? '.warn' : ''), !s.surface ? 'Choose the surface to scatter over.' : !(s.sources || []).length ? 'Add an object to scatter.' : tooFew ? `${info.copies} of ${info.wanted} copies fit. Keep them closer, or let them onto steeper or higher ground, for more.` : `${info.copies} copies.`),
      h('div.fx-pair', field('Pattern', num({ value: s.seed, min: 0, max: 1e9, step: 1, width: 80, title: 'Another number gives other places', onChange: (v) => set({ seed: v }, false) })),
        button({ icon: 'dices', label: 'New pattern', size: 'sm', variant: 'subtle', onClick: () => set({ seed: Math.floor(Math.random() * 1e6) }, false, 'Scatter: new pattern') }))),
    sec('Each copy',
      h('div.fx-pair', field('Size', num({ value: s.size[0], min: 0.01, max: 100, step: 0.05, width: 60, onChange: (v) => set({ size: [v, Math.max(v, s.size[1])] }, false) })), h('span', 'to'), num({ value: s.size[1], min: 0.01, max: 100, step: 0.05, width: 60, onChange: (v) => set({ size: [Math.min(v, s.size[0]), v] }, false) })),
      slider({ label: 'Taller or squatter', min: 0, max: 1, step: 0.01, value: s.stretch, onInput: (v) => set({ stretch: v }) }).el,
      slider({ label: 'Turns by up to', min: 0, max: 360, step: 1, value: s.turn, unit: '°', onInput: (v) => set({ turn: v }) }).el,
      slider({ label: 'Leans by up to', min: 0, max: 60, step: 0.5, value: s.lean, unit: '°', onInput: (v) => set({ lean: v }) }).el,
      slider({ label: 'Stands out from the surface', min: 0, max: 1, step: 0.01, value: s.align, format: (v) => (v < 0.02 ? 'straight up' : v > 0.98 ? 'fully' : Math.round(v * 100) + '%'), onInput: (v) => set({ align: v }) }).el,
      slider({ label: 'Sinks in by', min: 0, max: 2, step: 0.01, value: s.sink, unit: ' m', onInput: (v) => set({ sink: v }) }).el,
      h('label.row.small', toggle({ value: s.base !== false, onChange: (v) => set({ base: v }, false) }), 'Stand on their lowest point')),
    sec('Where',
      slider({ label: 'Ground no steeper than', min: 0, max: 90, step: 1, value: s.slope, unit: '°', onInput: (v) => set({ slope: v }), onChange: done }).el,
      h('label.row.small', toggle({ value: heightOn, onChange: (v) => { const b = worldBox(s.surface); set(v ? { low: +(b.min.y.toFixed(2)), high: +(b.max.y.toFixed(2)) } : { low: null, high: null }, false); } }), 'Only between two heights'),
      heightOn ? h('div.fx-pair', field('From', num({ value: s.low ?? 0, step: 0.1, width: 64, onChange: (v) => set({ low: v }, false) })), h('span', 'to'), num({ value: s.high ?? 10, step: 0.1, width: 64, onChange: (v) => set({ high: v }, false) }), h('span', 'm')) : null,
      h('div.row.wrap',
        button({ icon: 'eye', label: 'Show the originals', size: 'sm', variant: 'ghost', onClick: () => edit('Show the originals', () => { for (const x of s.sources || []) { const o = E.rec(x.id); if (o) o.visible = true; } }) }),
        button({ icon: 'eye-off', label: 'Hide them', size: 'sm', variant: 'ghost', onClick: () => edit('Hide the originals', () => { for (const x of s.sources || []) { const o = E.rec(x.id); if (o) o.visible = false; } }) }),
        button({ icon: 'boxes', label: 'Turn into objects', title: 'Every copy becomes an object of its own (to move some by hand). The scatter goes.', size: 'sm', variant: 'ghost', onClick: async () => {
          const n = scatterInfo(vp, r.id).copies; if (n > 200 && !(await confirmDialog({ title: 'Turn into objects', message: `This makes ${n} objects.`, confirm: 'Make them' }))) return;
          const res = scatterToObjects(r.id); if (res.error) toast(res.error, { kind: 'warn' }); else toast(`${res.objects} objects, in a group.`, { kind: 'ok' });
        } })))];
  }

  /* ================= Force fields ================= */
  const round2 = (x) => Math.round(x * 100) / 100;
  const worldPos = (id) => { const o = vp.objects.get(id); return o ? o.getWorldPosition(new THREE.Vector3()) : new THREE.Vector3(); };
  /** A force field (wind, turbulence, vortex, attract, slow down) near the selected particle effect. Returns { ok, id } or { error }. */
  function addField(kind = 'wind', o = {}) {
    const K = FIELD_KINDS[kind]; if (!K) return { error: `There is no "${kind}" force field. Choose one of: ${Object.keys(FIELD_KINDS).join(', ')}.` };
    const sel = E.selected; const near = (o.near && E.rec(o.near)) || (sel?.type === 'particles' ? sel : null) || E.doc.objects.find((r) => r.type === 'particles');
    const at = o.position || (near ? worldPos(near.id).add(new THREE.Vector3(0, 1.5, 0)).toArray().map(round2) : [0, 1.5, 0]);
    const params = {}; for (const k of Object.keys(K.params)) if (o[k] != null && Number.isFinite(+o[k])) params[k] = +o[k];
    const r = newRecord('field', { name: E.uniqueName(o.name || K.label), field: { kind, ...params }, position: at, rotation: o.rotation || (kind === 'wind' ? rotationFor(BLOW_TOWARD.right) : [0, 0, 0]) });
    E.addObject(r, { select: o.select !== false, ground: false }); if (o.select !== false) E.showDock?.('attributes');
    return { ok: true, id: r.id, name: r.name, kind, effects: E.doc.objects.filter((x) => x.type === 'particles' && simSettings(x).fields !== false).length };
  }
  const pct = (v) => Math.round(v * 100) + '%';
  function fieldSection(r, { sec, edit }) {
    const kind = FIELD_KINDS[r.field?.kind] ? r.field.kind : 'wind'; const K = FIELD_KINDS[kind]; const f = { ...K.params, ...(r.field || {}), kind };
    const set = (patch, soft = true, label = 'Force field') => edit(label, () => { r.field = { ...r.field, ...patch }; }, { merge: true, soft });
    const users = E.doc.objects.filter((o) => o.type === 'particles' && simSettings(o).fields !== false).length;
    const [lo, hi, unit] = { wind: [0, 40, ' m/s'], turbulence: [0, 40, ''], vortex: [0, 40, ''], attract: [-40, 40, ''], drag: [0, 10, ''] }[kind];
    const blowsNow = (() => { const e = new THREE.Euler(...(r.rotation || [0, 0, 0]).map((x) => (x * Math.PI) / 180)); const z = new THREE.Vector3(0, 0, 1).applyEuler(e); return Object.keys(BLOW_TOWARD).find((k) => z.distanceTo(new THREE.Vector3(...BLOW_TOWARD[k])) < 0.02) || ''; })();
    return [sec('Pushes',
      field('Kind', select({ options: Object.entries(FIELD_KINDS).map(([k, x]) => ({ value: k, label: x.label })), value: kind, onChange: (k) => edit('Force field: ' + FIELD_KINDS[k].label, () => {
        const old = K.label; r.field = { kind: k }; if (!r.name || r.name === old || r.name.startsWith(old + ' ')) r.name = E.uniqueName(FIELD_KINDS[k].label);
      }) })),
      h('div.fx-note', K.desc[0].toUpperCase() + K.desc.slice(1) + '.'),
      slider({ label: kind === 'wind' ? 'Wind speed' : kind === 'attract' ? 'Pull (below 0: pushes away)' : 'Strength', min: lo, max: hi, step: 0.1, value: f.strength, unit, onInput: (v) => set({ strength: v }) }).el,
      kind === 'wind' ? field('Blows toward', select({ options: [...(blowsNow ? [] : [{ value: '', label: 'Where its arrow points' }]), ...Object.keys(BLOW_TOWARD).map((k) => ({ value: k, label: BLOW_LABELS[k] }))], value: blowsNow, onChange: (k) => { if (k) edit('Wind direction', () => { r.rotation = rotationFor(BLOW_TOWARD[k]); }); } })) : null,
      kind === 'wind' ? slider({ label: 'Takes hold', min: 0.05, max: 5, step: 0.05, value: f.pull, format: (v) => (v < 0.5 ? 'slowly' : v > 2.5 ? 'at once' : v.toFixed(2)), onInput: (v) => set({ pull: v }) }).el : null,
      kind === 'wind' ? slider({ label: 'Gusts', min: 0, max: 1, step: 0.01, value: f.gust, format: pct, onInput: (v) => set({ gust: v }) }).el : null,
      kind === 'turbulence' ? slider({ label: 'Swirl size', min: 0.1, max: 30, step: 0.1, value: f.size, unit: ' m', onInput: (v) => set({ size: v }) }).el : null,
      kind === 'turbulence' ? slider({ label: 'Changes over time', min: 0, max: 4, step: 0.05, value: f.change, onInput: (v) => set({ change: v }) }).el : null,
      kind === 'vortex' ? slider({ label: 'Draws in', min: 0, max: 2, step: 0.01, value: f.pull, onInput: (v) => set({ pull: v }) }).el : null,
      h('label.row.small', toggle({ value: f.radius > 0, onChange: (v) => set({ radius: v ? K.params.radius || 5 : 0 }, false) }), 'Only near it'),
      f.radius > 0 ? slider({ label: 'Reaches', min: 0.1, max: 100, step: 0.1, value: f.radius, unit: ' m', onInput: (v) => set({ radius: v }) }).el : null,
      h('div.fx-note', users ? `Pushes ${users === 1 ? 'the particle effect' : `the ${users} particle effects`} in the scene.` : 'There is no particle effect in the scene yet: add one from Effects.'),
      h('div.fx-note', kind === 'wind' ? 'It blows along its arrow: turn it to change where.' : kind === 'vortex' ? 'It spins particles around its up direction: tilt it to tilt the swirl.' : 'Move it to where it should act.'))];
  }

  /* ================= Particles worked out along the timeline ================= */
  function simSections(r, { sec, edit }) {
    if (!vp.opts.film) return [];
    const s = simSettings(r); const fps = animSettings(E.doc).fps || 30;
    const set = (patch, soft = true, label = 'Effect') => edit(label, () => { r.particles = { ...r.particles, ...patch }; }, { merge: true, soft });
    const done = () => E.refreshPanel();
    const col = s.collide; const setCol = (patch, label = 'Effect: collisions', soft = false) => set({ collide: { ...COLLIDE_DEFAULTS, ...(r.particles.collide || {}), ...patch } }, soft, label);
    const shapes = E.doc.objects.filter((o) => ['mesh', 'model', 'character', 'group'].includes(o.type) && o.id !== r.id);
    const fields = E.doc.objects.filter((o) => o.type === 'field');
    const alive = vp.objects.get(r.id)?.info?.().alive ?? 0;
    const sizes = Array.isArray(s.copySize) ? s.copySize : [1, 1]; const copyRec = s.copies ? E.rec(s.copies) : null;
    return [
      sec('Timing',
        h('div.fx-pair', field('Starts at', num({ value: s.start || 0, min: -600, max: 36000, step: 1 / fps, width: 70, title: 'Seconds on the timeline', onChange: (v) => set({ start: v }, false, 'Effect: start') })), h('span', 's'),
          h('label.row.small', toggle({ value: s.stop != null, onChange: (v) => set({ stop: v ? round2((s.start || 0) + 2) : null }, false, 'Effect: stop') }), 'Stops at'),
          s.stop != null ? num({ value: s.stop, min: -600, max: 36000, step: 1 / fps, width: 70, onChange: (v) => set({ stop: v }, false, 'Effect: stop') }) : null),
        s.burst ? slider({ label: 'How many at once', min: 1, max: 5000, step: 1, value: s.burst, onInput: (v) => set({ burst: v }), onChange: done }).el
          : h('label.row.small', toggle({ value: !!s.warm, onChange: (v) => set({ warm: v }, false) }), 'Already going when it starts'),
        slider({ label: 'Each lasts, give or take', min: 0, max: 0.9, step: 0.01, value: s.lifeVar ?? 0.25, format: pct, onInput: (v) => set({ lifeVar: v }) }).el,
        h('div.fx-pair', field('Pattern', num({ value: s.seed, min: 0, max: 1e9, step: 1, width: 80, title: 'Another number gives other particles', onChange: (v) => set({ seed: v }, false) })),
          button({ icon: 'dices', label: 'New pattern', size: 'sm', variant: 'subtle', onClick: () => set({ seed: Math.floor(Math.random() * 1e6) }, false, 'Effect: new pattern') })),
        field('Steps each frame', select({ options: [1, 2, 4, 8].map((n) => ({ value: String(n), label: n === 1 ? '1 (fastest)' : n === 8 ? '8 (most exact)' : String(n) })), value: String(s.steps || 2), onChange: (v) => set({ steps: +v }, false) }), { hint: 'More steps: fast particles bump into things more exactly.' }),
        h('div.fx-note', `${alive} particle${alive === 1 ? '' : 's'} at this frame. Each frame is worked out the same way every time, so renders match.`)),
      sec('Comes from',
        field('Comes from', select({ options: [{ value: '', label: 'Its own area (Starts in, above)' }, ...shapes.map((o) => ({ value: o.id, label: 'The surface of ' + o.name }))], value: s.from && E.rec(s.from) ? s.from : '', onChange: (v) => set({ from: v || null }, false, 'Effect: comes from') })),
        slider({ label: 'Carries on with the effect’s own speed', min: 0, max: 1, step: 0.01, value: s.inherit || 0, format: pct, onInput: (v) => set({ inherit: v }) }).el,
        h('div.fx-note', s.from ? 'Particles leave the surface the way it faces, and follow it when it moves.' : 'Animate the effect to leave a trail (smoke behind a car).')),
      sec('Forces',
        h('label.row.small', toggle({ value: s.fields !== false, onChange: (v) => set({ fields: v }, false) }), 'Pushed by force fields'),
        h('div.fx-note', fields.length ? 'In the scene: ' + fields.map((f) => f.name).join(', ') + '.' : 'There are no force fields yet. Add one:'),
        h('div.row.wrap', ...Object.entries(FIELD_KINDS).map(([k, K]) => button({ icon: K.icon, label: K.label, size: 'sm', variant: 'ghost', title: K.desc[0].toUpperCase() + K.desc.slice(1), onClick: () => report(addField(k, { near: r.id })) })))),
      sec('Collisions',
        h('label.row.small', toggle({ value: !!col, onChange: (v) => set({ collide: v ? collideDefaults(r.particles?.preset) : null }, false, v ? 'Effect: collisions on' : 'Effect: collisions off') }), 'Bump into the ground and objects'),
        ...(col ? [
          h('div.fx-pair', h('label.row.small', toggle({ value: col.ground !== false, onChange: (v) => setCol({ ground: v }) }), 'The ground, at'), num({ value: col.height || 0, step: 0.1, width: 64, onChange: (v) => setCol({ height: v }) }), h('span', 'm')),
          ...(col.objects || []).map((id, i) => h('div.fx-src', h('span', { title: E.rec(id)?.name || '' }, E.rec(id)?.name || 'Missing object'), h('span'), iconBtn('x', 'Stop bumping into this one', () => setCol({ objects: col.objects.filter((_, j) => j !== i) }, 'Effect: stop hitting an object'), { size: 'sm' }))),
          select({ options: [{ value: '', label: 'Add an object to bump into…' }, ...shapes.filter((o) => !(col.objects || []).includes(o.id)).map((o) => ({ value: o.id, label: o.name }))], value: '', onChange: (v) => { if (v) setCol({ objects: [...(col.objects || []), v] }, 'Effect: hit an object'); } }),
          field('When they hit', select({ options: [{ value: 'bounce', label: 'Bounce and slide' }, { value: 'stick', label: 'Stick' }, { value: 'die', label: 'Vanish' }], value: col.hit || 'bounce', onChange: (v) => setCol({ hit: v }) })),
          (col.hit || 'bounce') === 'bounce' ? slider({ label: 'Bounce', min: 0, max: 1, step: 0.01, value: col.bounce ?? 0.3, format: pct, onInput: (v) => setCol({ bounce: v }, 'Effect', true) }).el : null,
          (col.hit || 'bounce') === 'bounce' ? slider({ label: 'Friction', min: 0, max: 1, step: 0.01, value: col.friction ?? 0.2, format: pct, onInput: (v) => setCol({ friction: v }, 'Effect', true) }).el : null,
          h('div.fx-note', 'Round shapes count as balls, flat ones and landscapes by their top, and the rest as boxes.')] : [])),
      sec('Drawn as',
        field('Each particle is', select({ options: [{ value: '', label: 'A dot (its look is set above)' }, ...shapes.map((o) => ({ value: o.id, label: 'A copy of ' + o.name }))], value: copyRec ? s.copies : '', onChange: (v) => set({ copies: v || null }, false, 'Effect: drawn as') })),
        ...(copyRec ? [
          h('div.fx-pair', field('Size', num({ value: sizes[0], min: 0.01, max: 100, step: 0.05, width: 60, onChange: (v) => set({ copySize: [v, Math.max(v, sizes[1])] }, false) })), h('span', 'to'), num({ value: sizes[1], min: 0.01, max: 100, step: 0.05, width: 60, onChange: (v) => set({ copySize: [Math.min(v, sizes[0]), v] }, false) })),
          slider({ label: 'Spins by up to', min: 0, max: 1080, step: 1, value: s.spin ?? 120, unit: '°/s', onInput: (v) => set({ spin: v }) }).el,
          h('label.row.small', toggle({ value: !!s.faceMotion, onChange: (v) => set({ faceMotion: v }, false) }), 'Point along their motion'),
          copyRec.visible !== false ? button({ icon: 'eye-off', label: 'Hide the original', size: 'sm', variant: 'ghost', onClick: () => edit('Hide the original', () => { const o = E.rec(copyRec.id); if (o) o.visible = false; }) }) : null,
          h('div.fx-note', 'Copies show in Photoreal renders too.')]
          : [h('div.fx-note', 'Dots show in the view and in renders, but not in Photoreal ones: draw copies of an object to see particles there.')])),
    ];
  }

  /* ================= Rigid bodies: falling, colliding and breaking ================= */
  const RIGID_KEYS = ['shape', 'mass', 'bounce', 'friction', 'damping', 'velocity', 'spin', 'startAt', 'sleep'];
  const pickRigid = (o) => { const out = {}; for (const k of RIGID_KEYS) if (o[k] !== undefined) out[k] = o[k]; return out; };
  const groundOf = () => E.doc.objects.filter((x) => x.visible !== false && ['plane', 'terrain'].includes(x.geometry?.kind) && !x.rigid).sort((a, b) => (a.position?.[1] || 0) - (b.position?.[1] || 0))[0];
  const filmOnly = () => (vp.opts.film ? null : { error: 'Rigid bodies are for 3D scenes; games have physics of their own (Physics, in the panel).' });
  /**
   * Objects fall and tumble ('active'), stay put or follow their keys as colliders ('passive'), or stop taking part (null).
   * Making the first things fall makes the ground a collider too, so they land on it. Returns { ok, objects, ground } or { error }.
   */
  function setRigid(ids = E.selIds(), role = 'active', o = {}) {
    const no = filmOnly(); if (no) return no;
    const recs = ids.map((x) => E.rec(x)).filter(Boolean); const ok = recs.filter(canBeRigid);
    if (!ok.length) return { error: recs.length ? `${recs[0].name} has no shape to collide with.` : 'Select the objects first.' };
    const g = role === 'active' && !E.doc.objects.some((x) => x.rigid?.role === 'passive' && x.visible !== false) ? groundOf() : null;
    E.edit(o.label || (role === 'active' ? 'Make it fall' : role === 'passive' ? 'Make it a collider' : 'Stop simulating'), () => {
      for (const r of ok) { if (!role) { delete r.rigid; continue; } r.rigid = { ...(r.rigid || {}), role, ...pickRigid(o) }; if (role === 'passive') delete r.rigid.baked; }
      if (g && !ok.includes(g)) E.rec(g.id).rigid = { role: 'passive' };
      if (o.scene) E.doc.rigidSim = { ...(E.doc.rigidSim || {}), ...o.scene };
    });
    return { ok: true, objects: ok.map((r) => r.name), role, ground: g && !ok.includes(g) ? g.name : null };
  }
  /** The whole scene's simulation settings: { gravity (m/s²), steps (a second), start (seconds) }. */
  function setRigidSim(patch, label = 'Simulation settings') {
    const no = filmOnly(); if (no) return no;
    E.edit(label, () => { E.doc.rigidSim = { ...(E.doc.rigidSim || {}), ...patch }; }); return { ok: true, settings: simOf(E.doc) };
  }
  const r4 = (x) => Math.round(x * 10000) / 10000;
  /**
   * Breaks a shape into pieces (a group of them, each a falling body; the shape itself is hidden). o: { pieces, seed, near
   * (a point in the scene: more, smaller pieces there), hold: 'hit' | 'time' | 'none', strength, at, blast, reach, anchored }.
   */
  function breakApart(id = E.selectedId, o = {}) {
    const no = filmOnly(); if (no) return no;
    const r = E.rec(id); if (!r) return { error: 'Select the object to break.' };
    if (r.breakable) return { error: `${r.name} is already in pieces. Put it back together first to break it another way.` };
    const obj = vp.objects.get(r.id);
    if (!obj?.isMesh || !obj.geometry?.attributes?.position) return { error: `${r.name} is not a single shape. Only one shape can break: combine its parts first.` };
    let res; obj.updateWorldMatrix(true, false);
    try { const focus = Array.isArray(o.near) ? new THREE.Vector3(...o.near.map(Number)).applyMatrix4(obj.matrixWorld.clone().invert()).toArray() : null; res = fracture(obj.geometry, { pieces: Math.max(2, Math.min(300, Math.round(+o.pieces || 20))), seed: o.seed ?? 1, focus }); }
    catch (e) { return { error: e.message }; }
    if (res.pieces.length < 2) return { error: 'It did not break: try more pieces.' };
    const was = rigidOf(r); const mass = was?.mass ?? RIGID_DEFAULTS.mass;
    const hold = HOLD_KINDS[o.hold] ? o.hold : BREAK_DEFAULTS.hold; let gid = null, gname = '';
    E.edit(o.label || 'Break apart', () => {
      const g = newRecord('empty', { name: E.uniqueName(`${r.name} pieces`), parent: r.parent ?? null, position: (r.position || [0, 0, 0]).slice(), rotation: (r.rotation || [0, 0, 0]).slice(), scale: (r.scale || [1, 1, 1]).slice() });
      if (r.keys) g.keys = JSON.parse(JSON.stringify(Object.fromEntries(Object.entries(r.keys).filter(([k]) => ['position', 'rotation', 'scale'].includes(k)))));
      if (r.inf) g.inf = JSON.parse(JSON.stringify(r.inf));
      g.breakable = { hold, strength: +o.strength || BREAK_DEFAULTS.strength, at: o.at != null ? +o.at : BREAK_DEFAULTS.at, blast: +o.blast || 0, reach: +o.reach || BREAK_DEFAULTS.reach, anchored: o.anchored ?? was?.role === 'passive', from: r.id };
      E.doc.objects.push(g); gid = g.id; gname = g.name;
      res.pieces.forEach((p, i) => {
        const pr = newRecord('box', { name: `${r.name} piece ${i + 1}`, parent: g.id, position: p.center.map(r4) });
        const ed = new Map(); for (const fi of p.cut || []) { const f = p.f[fi]; for (let k = 0; k < f.length; k++) ed.set(ekey(f[k], f[(k + 1) % f.length]), { c: 0, h: 1 }); } // cut faces never blend into the outside's shading
        pr.geometry = meshGeometry({ v: p.v, f: p.f, uv: p.uv, fu: p.fu, ed }, { shading: 'auto', angle: 35 });
        if (r.material) pr.material = JSON.parse(JSON.stringify(r.material)); pr.castShadow = r.castShadow !== false; pr.receiveShadow = r.receiveShadow !== false;
        pr.rigid = { role: 'active', mass: Math.max(0.001, +(mass * p.volume / res.total).toFixed(4)), bounce: was?.bounce ?? RIGID_DEFAULTS.bounce, friction: was?.friction ?? RIGID_DEFAULTS.friction, damping: was?.damping ?? RIGID_DEFAULTS.damping };
        pr.piece = { of: r.id }; E.doc.objects.push(pr);
      });
      E.rec(r.id).visible = false;
      if (!E.doc.objects.some((x) => x.rigid?.role === 'passive' && x.visible !== false)) { const gr = groundOf(); if (gr) E.rec(gr.id).rigid = { role: 'passive' }; }
    });
    E.select(gid); E.showDock?.('attributes');
    return { ok: true, pieces: res.pieces.length, group: gname, hold };
  }
  /** Takes the pieces away and shows the object whole again. */
  function unbreak(gid = E.selectedId, label = 'Put back together') {
    const g = E.rec(gid); if (!g?.breakable) return { error: 'Select a broken object (its pieces group).' };
    const from = g.breakable.from && E.rec(g.breakable.from); const kill = new Set([g.id]);
    let grew = true; while (grew) { grew = false; for (const x of E.doc.objects) if (x.parent && kill.has(x.parent) && !kill.has(x.id)) { kill.add(x.id); grew = true; } }
    E.edit(label, () => { E.doc.objects = E.doc.objects.filter((x) => !kill.has(x.id)); if (from) E.rec(from.id).visible = true; });
    E.select(from ? from.id : null); return { ok: true, object: from?.name || null };
  }
  /** Keeps the curve's shape with fewer keys: drops keys that a straight line between their neighbours gives within tol. */
  function fewerKeys(list, get, tol) {
    if (list.length <= 2) return list; const keep = new Uint8Array(list.length); keep[0] = keep[list.length - 1] = 1; const stack = [[0, list.length - 1]];
    while (stack.length) {
      const [a, b] = stack.pop(); if (b - a < 2) continue; const A = get(list[a]), B = get(list[b]), ta = list[a].t, tb = list[b].t; let worst = -1, wi = -1;
      for (let i = a + 1; i < b; i++) { const u = (list[i].t - ta) / (tb - ta), V = get(list[i]); let d = 0; for (let c = 0; c < V.length; c++) d = Math.max(d, Math.abs(A[c] + (B[c] - A[c]) * u - V[c])); if (d > worst) { worst = d; wi = i; } }
      if (worst > tol) { keep[wi] = 1; stack.push([a, wi], [wi, b]); }
    }
    return list.filter((_, i) => keep[i]);
  }
  /**
   * Turns the simulation into keys (all moving objects, or those given; a pieces group means its pieces): every frame,
   * thinned where nothing changes. They then follow their keys as colliders, so whatever still falls keeps hitting them.
   */
  function bakeRigid(ids = [], label = 'Bake rigid bodies to keys') {
    const no = filmOnly(); if (no) return no;
    const sim = vp.rigid; if (!sim?.count) return { error: vp.rigidState === 'loading' ? 'The physics engine is still loading: try again in a moment.' : 'Nothing falls in this scene yet.' };
    let want = ids.flatMap((id) => (E.rec(id)?.breakable ? E.doc.objects.filter((x) => x.parent === id).map((x) => x.id) : [id])).filter((id) => sim.has(id));
    if (!ids.length) want = [...sim.unitOf.keys()];
    if (!want.length) return { error: 'None of those is simulated: select falling objects, or bake them all.' };
    const st = animSettings(E.doc), s0 = simOf(E.doc).start, fps = st.fps; const n = Math.max(1, Math.round((st.length - s0) * fps));
    const byId = new Map(E.doc.objects.map((x) => [x.id, x])); const tp = new THREE.Vector3(), tq = new THREE.Quaternion(), ts = new THREE.Vector3(), e = new THREE.Euler(); const D = 180 / Math.PI;
    const out = new Map();
    for (const id of want) {
      const rec = byId.get(id); const list = []; let prev = null;
      for (let f = 0; f <= n; f++) {
        const t = s0 + f / fps; const W = sim.worldPose(id, t); if (!W) continue;
        if (rec.parent && byId.has(rec.parent)) W.premultiply(worldAt(byId, rec.parent, t, new THREE.Matrix4()).invert());
        W.decompose(tp, tq, ts); e.setFromQuaternion(tq); let rot = [e.x * D, e.y * D, e.z * D]; if (prev) rot = nearAngles(prev, rot); prev = rot;
        list.push({ t, p: tp.toArray(), r: rot });
      }
      out.set(id, list);
    }
    // broken objects baked whole keep showing as the object itself until they first break
    const wholes = new Map();
    for (const g of E.doc.objects) if (g.breakable) { const kids = E.doc.objects.filter((x) => x.parent === g.id && sim.has(x.id)); if (kids.length && kids.every((x) => out.has(x.id))) { const w = sim.wholeUntil(g.id); if (w != null) wholes.set(g.id, +w.toFixed(4)); } }
    let keys = 0;
    E.edit(label, () => {
      for (const [gid, w] of wholes) { const g = E.rec(gid); if (g) g.breakable = { ...g.breakable, wholeUntil: w }; }
      for (const [id, list] of out) {
        const r = E.rec(id); if (!r || !list.length) continue; const t0 = list[0].t;
        const P = fewerKeys(list, (k) => k.p, 5e-4), Q = fewerKeys(list, (k) => k.r, 0.05); keys += P.length + Q.length;
        r.keys = { ...(r.keys || {}) };
        r.keys.position = [...(r.keys.position || []).filter((k) => k.t < t0 - 1e-6), ...P.map((k) => ({ t: r4(k.t), v: k.p.map(r4), e: 'linear' }))];
        r.keys.rotation = [...(r.keys.rotation || []).filter((k) => k.t < t0 - 1e-6), ...Q.map((k) => ({ t: r4(k.t), v: k.r.map((x) => Math.round(x * 1000) / 1000), e: 'linear' }))];
        r.rigid = { ...(r.rigid || {}), role: 'passive', baked: true };
      }
    });
    return { ok: true, objects: out.size, keys };
  }
  vp.opts.onRigid = () => E.refreshPanel?.(); // the engine finished loading: show its state
  const vec3 = (label, v, unit, onChange) => { const cur = (Array.isArray(v) ? v : [0, 0, 0]).slice(); return h('div.fx-pair', h('span', { style: 'min-width:92px' }, label), ...[0, 1, 2].map((i) => num({ value: cur[i] || 0, step: 0.5, width: 54, title: 'XYZ'[i], onChange: (x) => { cur[i] = x; onChange(cur.slice()); } })), h('span', unit)); };
  function rigidStatus(r) {
    if (vp.rigidState === 'loading') return 'Loading the physics engine…';
    if (vp.rigidState === 'error') return 'The physics engine could not load: ' + (vp.rigidError || 'unknown error');
    const s = rigidOf(r), i = vp.rigid?.info?.(); if (vp.rigid?.error) return 'The simulation stopped: ' + vp.rigid.error;
    if (s?.baked) return 'Baked to keys: it follows them now, and anything still falling hits it.';
    if (s?.role === 'passive') return 'Falling things land on it and bounce off it' + (r.keys && Object.keys(r.keys).length ? '; it follows its keys and pushes them along.' : '.');
    if (!i) return '';
    return `${i.moving} moving object${i.moving === 1 ? '' : 's'}, worked out to ${i.upTo.toFixed(2)} s${i.broken ? `, ${i.broken} piece${i.broken === 1 ? '' : 's'} broken off` : ''}. Every frame comes out the same each time, so renders match.`;
  }
  function rigidSection(r, { sec, edit }) {
    if (!vp.opts.film || !canBeRigid(r) || r.breakable) return [];
    const s = rigidOf(r), sim = simOf(E.doc), fps = animSettings(E.doc).fps || 30;
    const set = (patch, soft = true, label = 'Rigid body') => edit(label, () => { r.rigid = { ...(r.rigid || {}), ...patch }; }, { merge: true, soft });
    const setSim = (patch, label = 'Simulation') => edit(label, () => { E.doc.rigidSim = { ...(E.doc.rigidSim || {}), ...patch }; }, { merge: true, soft: true });
    const role = field('Takes part', select({ options: [{ value: '', label: 'No' }, { value: 'active', label: 'Falls and tumbles' }, { value: 'passive', label: 'Collider (stays put or follows its keys)' }], value: s?.role || '', onChange: (v) => report(setRigid([r.id], v || null), (x) => (x.ground ? `${x.ground} is a collider too, so things land on it.` : null)) }));
    let pieces = 20;
    const breakRow = r.type === 'mesh' && vp.objects.get(r.id)?.isMesh ? h('div.fx-pair', button({ icon: 'hammer', label: 'Break apart', size: 'sm', variant: 'subtle', title: 'Break it into pieces that fall', onClick: () => report(breakApart(r.id, { pieces, seed: Math.floor(Math.random() * 1e6) }), (x) => `${x.pieces} pieces. They hold together until something hits them hard.`) }),
      h('span', 'into'), num({ value: pieces, min: 2, max: 300, step: 1, width: 56, onChange: (v) => { pieces = v; } }), h('span', 'pieces')) : null;
    if (!s) return [sec('Rigid body', role, h('div.fx-note', 'Make it fall, bounce and tumble, or let falling things land on it.'), breakRow)];
    const active = s.role === 'active' && !s.baked;
    return [sec('Rigid body', role,
      field('Collision shape', select({ options: Object.entries(RIGID_SHAPES).filter(([k]) => !(active && k === 'mesh')).map(([k, l]) => ({ value: k, label: l })), value: active && s.shape === 'mesh' ? 'hull' : s.shape, onChange: (v) => set({ shape: v }, false) }), { hint: active ? 'Falling things collide as simple shapes; Wrapped fits most.' : 'Exact follows every face (best for floors, stairs and landscapes).' }),
      active ? h('div.fx-pair', field('Weight', num({ value: s.mass, min: 0.001, max: 1e6, step: 0.1, width: 80, onChange: (v) => set({ mass: v }, false) })), h('span', 'kg')) : null,
      slider({ label: 'Bounce', min: 0, max: 1, step: 0.01, value: s.bounce, format: pct, onInput: (v) => set({ bounce: v }) }).el,
      slider({ label: 'Friction', min: 0, max: 1.5, step: 0.01, value: s.friction, onInput: (v) => set({ friction: v }) }).el,
      active ? slider({ label: 'Air drag', min: 0, max: 3, step: 0.01, value: s.damping, onInput: (v) => set({ damping: v }) }).el : null,
      active ? vec3('Starts moving', s.velocity, 'm/s', (v) => set({ velocity: v }, false, 'Rigid body: push')) : null,
      active ? vec3('Spins', s.spin, '°/s', (v) => set({ spin: v }, false, 'Rigid body: spin')) : null,
      active ? h('div.fx-pair', h('label.row.small', toggle({ value: s.startAt != null, onChange: (v) => set({ startAt: v ? round2(Math.max(sim.start + 1 / fps, E.timeline?.time || 0)) : null }, false) }), 'Follows its keys until'),
        s.startAt != null ? num({ value: s.startAt, min: 0, max: 36000, step: 1 / fps, width: 66, onChange: (v) => set({ startAt: v }, false) }) : null, s.startAt != null ? h('span', 's') : null) : null,
      active && s.startAt != null ? h('div.fx-note', 'Then it flies on with the speed its keys gave it (linear keys make a clean throw).') : null,
      active ? h('label.row.small', toggle({ value: !!s.sleep, onChange: (v) => set({ sleep: v }, false) }), 'Waits until something hits it') : null,
      h('div.fx-note', rigidStatus(r)),
      h('div.row.wrap', button({ icon: 'diamond', label: 'Bake to keys', size: 'sm', variant: 'subtle', title: 'Turn the simulation into keys for the selected objects (for hand edits and exported animation)', onClick: () => report(bakeRigid(E.selIds()), (x) => `Baked ${x.objects} object${x.objects === 1 ? '' : 's'} to ${x.keys} keys.`) }), breakRow)),
      sec('Simulation (whole scene)',
        slider({ label: 'Gravity', min: 0, max: 30, step: 0.01, value: sim.gravity, unit: ' m/s²', onInput: (v) => setSim({ gravity: v }) }).el,
        field('Steps a second', select({ options: [60, 120, 240, 480].map((n) => ({ value: String(n), label: n === 60 ? '60 (fastest)' : n === 480 ? '480 (most exact)' : String(n) })), value: String(sim.steps), onChange: (v) => setSim({ steps: +v }) }), { hint: 'More steps: fast things hit more exactly and stacks stand steadier.' }),
        h('div.fx-pair', field('Starts at', num({ value: sim.start, min: 0, max: 36000, step: 1 / fps, width: 70, title: 'Seconds on the timeline: before this, everything is where you put it', onChange: (v) => setSim({ start: v }) })), h('span', 's')),
        button({ icon: 'diamond', label: 'Bake everything to keys', size: 'sm', variant: 'ghost', onClick: () => report(bakeRigid([]), (x) => `Baked ${x.objects} object${x.objects === 1 ? '' : 's'} to ${x.keys} keys.`) }))];
  }
  function breakSection(r, { sec, edit }) {
    if (!vp.opts.film) return [];
    const b = breakOf(r); const set = (patch, soft = true, label = 'Breaking') => edit(label, () => { r.breakable = { ...r.breakable, ...patch }; }, { merge: true, soft });
    const kids = E.doc.objects.filter((x) => x.parent === r.id && x.rigid); const n = kids.length; const baked = n && kids.every((x) => x.rigid.baked); const fps = animSettings(E.doc).fps || 30;
    return [sec('Breaks apart',
      field('Holds together', select({ options: Object.entries(HOLD_KINDS).map(([k, l]) => ({ value: k, label: l })), value: b.hold, onChange: (v) => set({ hold: v }, false) })),
      b.hold === 'hit' ? slider({ label: 'Strength (times its own weight)', min: 0.5, max: 200, step: 0.5, value: b.strength, onInput: (v) => set({ strength: v }) }).el : null,
      b.hold === 'hit' ? slider({ label: 'One hit breaks off', min: 0.05, max: 1, step: 0.01, value: b.reach, format: (v) => `${Math.round(v * 100)}% of its size`, onInput: (v) => set({ reach: v }) }).el : null,
      b.hold === 'time' ? h('div.fx-pair', field('Breaks at', num({ value: b.at, min: 0, max: 36000, step: 1 / fps, width: 70, onChange: (v) => set({ at: v }, false) })), h('span', 's')) : null,
      slider({ label: 'Blast (pieces fly out)', min: 0, max: 40, step: 0.1, value: b.blast, unit: ' m/s', onInput: (v) => set({ blast: v }) }).el,
      b.hold !== 'none' ? h('label.row.small', toggle({ value: !!b.anchored, onChange: (v) => set({ anchored: v }, false) }), 'Stays put until pieces break off') : null,
      h('div.fx-note', baked ? `${n} pieces, baked to keys: they follow them now, and it shows whole until it first breaks.` : `${n} pieces, each a falling body. ` + (b.hold === 'hit' ? 'A hard enough hit breaks off the pieces near it.' : b.hold === 'time' ? 'They all let go at once.' : 'They fall apart from the start.')),
      h('div.fx-note', rigidStatus(E.doc.objects.find((x) => x.parent === r.id && x.rigid) || r)),
      h('div.row.wrap', button({ icon: 'puzzle', label: 'Put back together', size: 'sm', variant: 'subtle', title: 'Take the pieces away and show it whole (to break it another way)', onClick: () => report(unbreak(r.id)) }),
        button({ icon: 'diamond', label: 'Bake to keys', size: 'sm', variant: 'ghost', onClick: () => report(bakeRigid([r.id]), (x) => `Baked ${x.objects} pieces to ${x.keys} keys.`) })))];
  }

  /* ================= Menus, shelf and panels ================= */
  function report(res, msg) { if (res?.error) toast(res.error, { kind: 'warn', ms: 4500 }); else if (msg) toast(typeof msg === 'function' ? msg(res) : msg, { kind: 'ok' }); return res; }
  function items() {
    return [
      { header: 'Scatter', fx: true },
      { label: 'Scatter over a surface', icon: 'trees', fx: true, hint: 'objects, then the surface', onClick: () => report(addScatter(), (x) => `${x.copies} copies of ${x.sources.join(', ')} over ${x.surface}.`) },
      ...(vp.opts.film ? [{ header: 'Force fields', fx: true }, ...Object.entries(FIELD_KINDS).map(([k, K]) => ({ label: K.label, icon: K.icon, fx: true, title: K.desc[0].toUpperCase() + K.desc.slice(1), onClick: () => report(addField(k)) }))] : []),
      ...(vp.opts.film ? [{ header: 'Rigid bodies', fx: true },
        { label: 'Falls and tumbles', icon: 'arrow-down-to-line', fx: true, title: 'The selected objects fall, bounce, tumble and stack', onClick: () => report(setRigid(E.selIds(), 'active'), (x) => `${x.objects.join(', ')} ${x.objects.length === 1 ? 'falls' : 'fall'}.${x.ground ? ` ${x.ground} is a collider too, so things land on it.` : ''} Play to see it.`) },
        { label: 'Collider', icon: 'brick-wall', fx: true, title: 'Falling things land on and bounce off the selected objects (they stay put or follow their keys)', onClick: () => report(setRigid(E.selIds(), 'passive'), (x) => `${x.objects.join(', ')}: falling things hit ${x.objects.length === 1 ? 'it' : 'them'} now.`) },
        { label: 'Break apart', icon: 'hammer', fx: true, title: 'Break the selected shape into 20 pieces that hold together until something hits them hard', onClick: () => report(breakApart(E.selectedId, { seed: Math.floor(Math.random() * 1e6) }), (x) => `${x.pieces} pieces. They hold together until something hits them hard.`) },
        { label: 'Bake to keys', icon: 'diamond', fx: true, title: 'Turn the simulation into keys (the selected objects, or all when nothing simulated is selected)', onClick: () => { const sel = E.selIds().filter((id) => vp.rigid?.has?.(id) || E.rec(id)?.breakable); report(bakeRigid(sel), (x) => `Baked ${x.objects} object${x.objects === 1 ? '' : 's'} to ${x.keys} keys.`); } },
        { label: 'Stop simulating', icon: 'x', fx: true, title: 'The selected objects no longer fall or collide', onClick: () => report(setRigid(E.selIds(), null)) }] : []),
    ];
  }
  function shelf(item) {
    return [item('fx.scatter', 'trees', 'Scatter: copies of the selected objects over the surface selected last', () => report(addScatter(), (x) => `${x.copies} copies of ${x.sources.join(', ')} over ${x.surface}.`)),
      ...(vp.opts.film ? ['wind', 'turbulence', 'vortex', 'attract'].map((k) => item('fx.' + k, FIELD_KINDS[k].icon, FIELD_KINDS[k].label + ' force field: ' + FIELD_KINDS[k].desc, () => report(addField(k)))) : []),
      ...(vp.opts.film ? [item('fx.fall', 'arrow-down-to-line', 'Falls and tumbles: the selected objects fall, bounce and stack', () => report(setRigid(E.selIds(), 'active'), (x) => `${x.objects.join(', ')} ${x.objects.length === 1 ? 'falls' : 'fall'}. Play to see it.`)),
        item('fx.collider', 'brick-wall', 'Collider: falling things land on the selected objects', () => report(setRigid(E.selIds(), 'passive'), (x) => `Falling things hit ${x.objects.join(', ')} now.`)),
        item('fx.break', 'hammer', 'Break apart: the selected shape into pieces that fall', () => report(breakApart(E.selectedId, { seed: Math.floor(Math.random() * 1e6) }), (x) => `${x.pieces} pieces.`))] : [])];
  }
  function sections(r, env) {
    if (r.type === 'scatter') return scatterSection(r, env);
    if (r.type === 'field') return fieldSection(r, env);
    if (r.type === 'particles') return simSections(r, env);
    if (r.breakable) return breakSection(r, env);
    return rigidSection(r, env);
  }
  return { addScatter, scatterToObjects, addField, setRigid, setRigidSim, breakApart, unbreak, bakeRigid, items, shelf, sections };
}
