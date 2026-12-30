// Enterprise 3D: assistant tools for the film effects (scatter). The on-device assistant (or any model the person chose)
// can spread copies of objects over a surface and change how they are spread. Each call is one undoable change and says
// plainly what it did.
import { SCATTER_DEFAULTS, scatterInfo } from './scatter.js';

export function fxTools(E, T, { findRec, fx }) {
  if (!fx) return [];
  const tools = [];
  const names = (v) => (Array.isArray(v) ? v : v == null || v === '' ? [] : [v]).map((x) => (typeof x === 'object' ? x : String(x)));
  const num = (v, lo, hi) => (v == null || v === '' || !isFinite(+v) ? undefined : Math.max(lo, Math.min(hi, +v)));
  /** The settings an assistant gave, checked and limited, in the scatter's own words. */
  function settingsFrom(a) {
    const out = {};
    const put = (k, v) => { if (v !== undefined) out[k] = v; };
    put('count', num(a.count, 0, 20000)); put('spacing', num(a.spacing, 0, 1000)); put('seed', num(a.seed, 0, 1e9));
    if (Array.isArray(a.size) && a.size.length === 2) { const lo = num(a.size[0], 0.01, 100), hi = num(a.size[1], 0.01, 100); if (lo && hi) out.size = [Math.min(lo, hi), Math.max(lo, hi)]; }
    else if (a.size != null) { const v = num(a.size, 0.01, 100); if (v) out.size = [v, v]; }
    put('stretch', num(a.stretch, 0, 1)); put('turn', num(a.turn, 0, 360)); put('lean', num(a.lean, 0, 90)); put('align', num(a.align, 0, 1));
    put('slope', num(a.slope, 0, 90)); put('sink', num(a.sink, -10, 10));
    if ('low' in a) out.low = a.low == null ? null : +a.low; if ('high' in a) out.high = a.high == null ? null : +a.high;
    if (a.base != null) out.base = !!a.base;
    return out;
  }
  tools.push(T('scatter', 'Spread copies over a surface', `Spread many copies of objects over a surface: trees or grass on a landscape, stones on a beach, chairs in a hall. Copies are drawn quickly as instances, and the same settings always give the same copies (seed picks another pattern). action: add (default: objects to copy and the surface to spread them over), change (an existing scatter, by name), to_objects (every copy becomes an object of its own, at most 2000). objects: names, or [{ name, weight }] (a higher weight is used more often). Settings (all optional): count (copies, default about as many as fit; up to 20000), spacing (meters between copies), size [smallest, largest] (1 = the object's own size), stretch (0-1: taller or squatter copies), turn (degrees each copy turns, default ${SCATTER_DEFAULTS.turn}), lean (degrees), align (0 = stand straight up, 1 = stand out from the surface), slope (steepest ground in degrees, default 90 = anywhere), low and high (only between these heights in meters), sink (meters into the ground), seed. The objects copied are hidden; the copies follow the surface when it moves.`,
    { action: { type: 'string', enum: ['add', 'change', 'to_objects'] }, scatter: { type: 'string' }, objects: { type: 'array', items: {} }, surface: { type: 'string' }, count: { type: 'number' }, spacing: { type: 'number' }, size: {}, stretch: { type: 'number' }, turn: { type: 'number' }, lean: { type: 'number' }, align: { type: 'number' }, slope: { type: 'number' }, low: { type: 'number' }, high: { type: 'number' }, sink: { type: 'number' }, seed: { type: 'number' }, hide_objects: { type: 'boolean' } },
    async (a) => {
      const action = a.action || (a.scatter && !a.surface ? 'change' : 'add');
      const objs = names(a.objects); const weights = new Map();
      const ids = [];
      for (const o of objs) { const n = typeof o === 'object' ? o.name : o; const r = findRec(n); if (!r) return { error: `No object named "${n}". Use list_objects to see names.` }; ids.push(r.id); if (typeof o === 'object' && o.weight != null) weights.set(r.id, Math.max(0, +o.weight || 0)); }
      if (action === 'add') {
        const surf = findRec(a.surface); if (!surf) return { error: a.surface ? `No object named "${a.surface}".` : 'Give the surface to spread the copies over.' };
        if (!ids.length) return { error: 'Give the objects to copy.' };
        const settings = settingsFrom(a);
        const res = fx.addScatter([...ids, surf.id], { count: settings.count, spacing: settings.spacing, settings, hideSources: a.hide_objects !== false });
        if (res.error) return res;
        if (weights.size) { const r = E.rec(res.id); E.edit('AI: scatter weights', () => { r.scatter = { ...r.scatter, sources: r.scatter.sources.map((x) => ({ ...x, weight: weights.get(x.id) ?? x.weight })) }; }); }
        return { ok: true, scatter: res.name, copies: scatterInfo(E.vp, res.id).copies, of: res.sources, over: res.surface };
      }
      const sc = a.scatter ? findRec(a.scatter) : E.doc.objects.find((o) => o.type === 'scatter' && E.selIds().includes(o.id)) || [...E.doc.objects].reverse().find((o) => o.type === 'scatter');
      if (sc?.type !== 'scatter') return { error: a.scatter ? `"${a.scatter}" is not a scatter.` : 'There is no scatter yet: use action add.' };
      if (action === 'to_objects') { const res = fx.scatterToObjects(sc.id); return res.error ? res : { ok: true, objects: res.objects }; }
      // change
      const patch = settingsFrom(a);
      if (a.surface) { const s = findRec(a.surface); if (!s) return { error: `No object named "${a.surface}".` }; patch.surface = s.id; }
      if (ids.length) patch.sources = ids.map((id) => ({ id, weight: weights.get(id) ?? sc.scatter.sources?.find((x) => x.id === id)?.weight ?? 1 }));
      else if (weights.size) patch.sources = (sc.scatter.sources || []).map((x) => ({ ...x, weight: weights.get(x.id) ?? x.weight }));
      if (!Object.keys(patch).length) return { error: 'Nothing to change: give settings such as count, spacing, size, slope or objects.' };
      E.edit('AI: change scatter', () => { sc.scatter = { ...sc.scatter, ...patch }; if (ids.length && a.hide_objects !== false) for (const id of ids) { const r = E.rec(id); if (r) r.visible = false; } });
      const info = scatterInfo(E.vp, sc.id);
      return { ok: true, scatter: sc.name, copies: info.copies, ...(info.copies < info.wanted ? { note: `Only ${info.copies} of ${info.wanted} fit: lower the spacing, or allow steeper or higher ground.` } : {}) };
    }, []));
  return tools;
}
