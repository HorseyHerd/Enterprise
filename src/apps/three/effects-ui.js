// Enterprise 3D: effects for film work (the Effects menus, the shelf and the Attributes panel). Scatter: copies of objects
// over a surface. Particles worked out along the timeline, force fields that push them, and what they bump into.
// Each effect is one undoable change, and every effect gives the same picture each time it is rendered.
import * as THREE from 'three';
import { h, injectCSS } from '../../core/dom.js';
import { button, iconBtn, select, slider, toggle, num, field, toast, confirmDialog } from '../../core/ui.js';
import { newRecord } from './build.js';
import { SCATTER_DEFAULTS, MAX_COPIES, scatterInfo, copyPlacements } from './scatter.js';
import { FIELD_KINDS, COLLIDE_DEFAULTS, collideDefaults, simSettings } from './particle-sim.js';
import { animSettings } from './anim.js';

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

  /* ================= Menus, shelf and panels ================= */
  function report(res, msg) { if (res?.error) toast(res.error, { kind: 'warn', ms: 4500 }); else if (msg) toast(typeof msg === 'function' ? msg(res) : msg, { kind: 'ok' }); return res; }
  function items() {
    return [
      { header: 'Scatter', fx: true },
      { label: 'Scatter over a surface', icon: 'trees', fx: true, hint: 'objects, then the surface', onClick: () => report(addScatter(), (x) => `${x.copies} copies of ${x.sources.join(', ')} over ${x.surface}.`) },
      ...(vp.opts.film ? [{ header: 'Force fields', fx: true }, ...Object.entries(FIELD_KINDS).map(([k, K]) => ({ label: K.label, icon: K.icon, fx: true, title: K.desc[0].toUpperCase() + K.desc.slice(1), onClick: () => report(addField(k)) }))] : []),
    ];
  }
  function shelf(item) {
    return [item('fx.scatter', 'trees', 'Scatter: copies of the selected objects over the surface selected last', () => report(addScatter(), (x) => `${x.copies} copies of ${x.sources.join(', ')} over ${x.surface}.`)),
      ...(vp.opts.film ? ['wind', 'turbulence', 'vortex', 'attract'].map((k) => item('fx.' + k, FIELD_KINDS[k].icon, FIELD_KINDS[k].label + ' force field: ' + FIELD_KINDS[k].desc, () => report(addField(k)))) : [])];
  }
  function sections(r, env) {
    if (r.type === 'scatter') return scatterSection(r, env);
    if (r.type === 'field') return fieldSection(r, env);
    if (r.type === 'particles') return simSections(r, env);
    return [];
  }
  return { addScatter, scatterToObjects, addField, items, shelf, sections };
}
