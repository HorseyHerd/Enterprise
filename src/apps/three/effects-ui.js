// Enterprise 3D: effects for film work (the Effects menus, the shelf and the Attributes panel). Scatter: copies of objects
// over a surface. Each effect is one undoable change, and every effect gives the same picture each time it is rendered.
import * as THREE from 'three';
import { h, injectCSS } from '../../core/dom.js';
import { button, iconBtn, select, slider, toggle, num, field, toast, confirmDialog } from '../../core/ui.js';
import { newRecord } from './build.js';
import { SCATTER_DEFAULTS, MAX_COPIES, scatterInfo, copyPlacements } from './scatter.js';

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

  /* ================= Menus, shelf and panels ================= */
  function report(res, msg) { if (res?.error) toast(res.error, { kind: 'warn', ms: 4500 }); else if (msg) toast(typeof msg === 'function' ? msg(res) : msg, { kind: 'ok' }); return res; }
  function items() {
    return [
      { header: 'Scatter', fx: true },
      { label: 'Scatter over a surface', icon: 'trees', fx: true, hint: 'objects, then the surface', onClick: () => report(addScatter(), (x) => `${x.copies} copies of ${x.sources.join(', ')} over ${x.surface}.`) },
    ];
  }
  function shelf(item) {
    return [item('fx.scatter', 'trees', 'Scatter: copies of the selected objects over the surface selected last', () => report(addScatter(), (x) => `${x.copies} copies of ${x.sources.join(', ')} over ${x.surface}.`))];
  }
  function sections(r, env) {
    if (r.type === 'scatter') return scatterSection(r, env);
    return [];
  }
  return { addScatter, scatterToObjects, items, shelf, sections };
}
