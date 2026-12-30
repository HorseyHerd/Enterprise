// Enterprise 3D: assistant tools for the film effects. The on-device assistant (or any model the person chose) can spread
// copies of objects over a surface, set up particle effects worked out along the timeline, and add force fields that push
// them. Each call is one undoable change and says plainly what it did.
import * as THREE from 'three';
import { SCATTER_DEFAULTS, scatterInfo } from './scatter.js';
import { PARTICLE_PRESETS } from './fx.js';
import { FIELD_KINDS, collideDefaults } from './particle-sim.js';
import { newRecord } from './build.js';
import { rotationFor, BLOW_TOWARD } from './effects-ui.js';

/** A rotation (degrees) that turns an object's up (+Y) along d. */
function rotationUp(d) {
  const v = new THREE.Vector3(...d); if (v.lengthSq() < 1e-9) return [0, 0, 0]; v.normalize();
  const e = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), v));
  return [e.x, e.y, e.z].map((x) => Math.round(((x * 180) / Math.PI) * 1000) / 1000);
}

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

  /* ---------------- Particles worked out along the timeline ---------------- */
  const vec3 = (v) => (Array.isArray(v) && v.length === 3 && v.every((x) => isFinite(+x)) ? v.map(Number) : undefined);
  const color = (v) => (typeof v === 'string' && /^#?[0-9a-f]{3}([0-9a-f]{3})?$/i.test(v.trim()) ? (v.trim().startsWith('#') ? v.trim() : '#' + v.trim()) : typeof v === 'string' && v ? (() => { try { return '#' + new THREE.Color(v.trim().toLowerCase().replace(/\s+/g, '')).getHexString(); } catch { return undefined; } })() : undefined);
  const shapeRec = (n) => { const r = findRec(n); return r && ['mesh', 'model', 'character', 'group'].includes(r.type) ? r : null; };
  if (E.vp.opts.film) tools.push(T('particles', 'Set up a particle effect', `Add or change a particle effect (fire, smoke, sparks, rain, snow, dust, confetti, explosions and more). In the 3D app particles are worked out along the timeline, the same every time, so renders match. They can start and stop at set times, come off the surface of an object, be pushed by force fields (see force_field), bump into the ground and objects (bounce, stick or vanish), and be drawn as copies of an object (leaves, debris, coins), which also show in Photoreal renders. effect: one of ${Object.keys(PARTICLE_PRESETS).join(', ')} (explosion, puff, splash, hit and stars come out all at once). Times are seconds on the timeline. spread is in degrees (0 a thin jet, 180 every way); rises: positive rises, negative falls.`,
    { action: { type: 'string', enum: ['add', 'change'] }, name: { type: 'string', description: 'the particle effect to change (or the name for a new one)' }, effect: { type: 'string' }, position: { type: 'array', items: { type: 'number' } },
      amount: { type: 'number', description: 'particles a second' }, lasts: { type: 'number', description: 'seconds each one lasts' }, lasts_vary: { type: 'number', description: '0-0.9: how much that varies' }, speed: { type: 'number' }, spread: { type: 'number' }, size: { type: 'number' }, size_end: { type: 'number' }, color: { type: 'string' }, color_end: { type: 'string' }, rises: { type: 'number' }, glow: { type: 'boolean' }, area: { type: 'array', items: { type: 'number' } },
      start: { type: 'number' }, stop: { type: ['number', 'null'] }, already_going: { type: 'boolean' }, at_once: { type: 'number', description: 'how many come out at once, at the start' }, seed: { type: 'number' }, steps: { type: 'number' },
      comes_from: { type: 'string', description: 'an object: particles leave its surface ("" for the effect\'s own area)' }, keeps_speed: { type: 'number', description: '0-1: share of the effect\'s own speed they carry on with' }, fields: { type: 'boolean', description: 'pushed by force fields (default true)' },
      collide: { description: 'true, false, or { ground, height, objects: [names], bounce 0-1, friction 0-1, hit: bounce|stick|vanish }' },
      copies_of: { type: 'string', description: 'draw each particle as a copy of this object ("" for dots)' }, copy_size: {}, spin: { type: 'number', description: 'degrees a second copies turn, at most' }, point_along_motion: { type: 'boolean' } },
    async (a) => {
      const found = a.name ? findRec(a.name) : null;
      const action = a.action || (found?.type === 'particles' ? 'change' : a.effect || !found ? 'add' : 'change');
      if (a.effect && !PARTICLE_PRESETS[a.effect]) return { error: `There is no "${a.effect}" effect. Choose one of: ${Object.keys(PARTICLE_PRESETS).join(', ')}.` };
      const p = {}; const put = (k, v) => { if (v !== undefined) p[k] = v; };
      put('rate', num(a.amount, 0, 20000)); put('life', num(a.lasts, 0.05, 120)); put('lifeVar', num(a.lasts_vary, 0, 0.9)); put('speed', num(a.speed, 0, 200));
      if (a.spread != null) put('spread', num(+a.spread / 180, 0, 1)); put('size', num(a.size, 0.005, 50)); put('sizeEnd', num(a.size_end, 0, 100)); put('color', color(a.color)); put('color2', color(a.color_end));
      put('gravity', num(a.rises, -100, 100)); if (a.glow != null) p.blend = a.glow ? 'add' : 'normal'; const ar = vec3(a.area); if (ar) p.area = ar.map((x) => Math.max(0, Math.min(1000, x)));
      put('start', num(a.start, -600, 36000)); if (a.stop === null) p.stop = null; else put('stop', num(a.stop, -600, 36000)); if (a.already_going != null) p.warm = !!a.already_going; put('burst', a.at_once != null ? Math.round(num(a.at_once, 0, 50000)) : undefined); put('seed', num(a.seed, 0, 1e9)); if (a.steps != null) p.steps = [1, 2, 4, 8].reduce((b, x) => (Math.abs(x - a.steps) < Math.abs(b - a.steps) ? x : b), 2);
      if (a.comes_from != null) { if (a.comes_from === '') p.from = null; else { const r = shapeRec(a.comes_from); if (!r) return { error: `No shape named "${a.comes_from}" for the particles to come from.` }; p.from = r.id; } }
      put('inherit', num(a.keeps_speed, 0, 1)); if (a.fields != null) p.fields = !!a.fields;
      if (a.collide != null) {
        if (a.collide === false) p.collide = null;
        else { const c = typeof a.collide === 'object' ? a.collide : {}; const out = collideDefaults(a.effect || found?.particles?.preset);
          if (c.ground != null) out.ground = !!c.ground; if (c.height != null && isFinite(+c.height)) out.height = +c.height; if (c.bounce != null) out.bounce = num(c.bounce, 0, 1); if (c.friction != null) out.friction = num(c.friction, 0, 1);
          if (c.hit) { const hit = { vanish: 'die', die: 'die', stick: 'stick', bounce: 'bounce' }[String(c.hit).toLowerCase()]; if (!hit) return { error: 'hit is one of bounce, stick or vanish.' }; out.hit = hit; }
          if (c.objects) { out.objects = []; for (const n of names(c.objects)) { const r = shapeRec(n); if (!r) return { error: `No shape named "${n}" to bump into.` }; out.objects.push(r.id); } }
          p.collide = out; }
      }
      if (a.copies_of != null) { if (a.copies_of === '') p.copies = null; else { const r = shapeRec(a.copies_of); if (!r) return { error: `No shape named "${a.copies_of}" to draw the particles as.` }; p.copies = r.id; } }
      if (Array.isArray(a.copy_size) && a.copy_size.length === 2) { const lo = num(a.copy_size[0], 0.01, 100), hi = num(a.copy_size[1], 0.01, 100); if (lo && hi) p.copySize = [Math.min(lo, hi), Math.max(lo, hi)]; } else if (a.copy_size != null) { const v = num(a.copy_size, 0.01, 100); if (v) p.copySize = [v, v]; }
      put('spin', num(a.spin, 0, 5000)); if (a.point_along_motion != null) p.faceMotion = !!a.point_along_motion;
      const pos = vec3(a.position);
      let r;
      if (action === 'add') {
        const preset = a.effect || 'fire';
        r = newRecord('particles', { preset, name: a.name ? E.uniqueName(a.name) : E.uniqueName(PARTICLE_PRESETS[preset].label), ...(pos ? { position: pos } : {}) });
        r.particles = { preset, ...p }; E.addObject(r, { select: true, ground: false });
      } else {
        r = found?.type === 'particles' ? found : !a.name ? E.doc.objects.find((o) => o.type === 'particles' && E.selIds().includes(o.id)) || [...E.doc.objects].reverse().find((o) => o.type === 'particles') : null;
        if (!r) return { error: a.name ? `"${a.name}" is not a particle effect.` : 'There is no particle effect yet: use action add.' };
        if (!Object.keys(p).length && !a.effect && !pos) return { error: 'Nothing to change: give settings such as amount, start, collide, comes_from or copies_of.' };
        E.edit('AI: change particles', () => { const x = E.rec(r.id); x.particles = { ...(a.effect ? { preset: a.effect } : x.particles), ...p }; if (pos) x.position = pos; });
        r = E.rec(r.id);
      }
      const o = E.vp.objects.get(r.id); const info = o?.info?.() || {};
      return { ok: true, effect: r.name, kind: r.particles.preset, particles_now: info.alive ?? 0, time: E.vp.time, ...(r.particles.copies ? { drawn_as: E.rec(r.particles.copies)?.name } : {}) };
    }, []));

  /* ---------------- Force fields ---------------- */
  const KIND_OF = { wind: 'wind', turbulence: 'turbulence', vortex: 'vortex', attract: 'attract', repel: 'attract', drag: 'drag', slow_down: 'drag', 'slow down': 'drag' };
  if (E.vp.opts.film) tools.push(T('force_field', 'Add or change a force field', `Force fields push the particle effects in the scene (all effects, unless an effect has fields turned off). kind: wind (blows along a direction; strength is the wind speed in m/s, gusts 0-1), turbulence (swirls; swirl_size in m, change: how fast it changes), vortex (spins particles around its up direction; pull draws them in), attract (pulls toward it; a negative strength or kind repel pushes away), slow_down (slows them). radius: how far it reaches (0 = everywhere). direction: for wind where it blows, for a vortex its axis: right, left, away, toward, up, down, or [x, y, z].`,
    { action: { type: 'string', enum: ['add', 'change', 'remove'] }, field: { type: 'string', description: 'the field to change or remove (or the name for a new one)' }, kind: { type: 'string' }, strength: { type: 'number' }, gusts: { type: 'number' }, pull: { type: 'number' }, swirl_size: { type: 'number' }, change: { type: 'number' }, radius: { type: 'number' }, position: { type: 'array', items: { type: 'number' } }, direction: {}, near: { type: 'string', description: 'a particle effect to put it next to' } },
    async (a) => {
      const found = a.field ? findRec(a.field) : null;
      const action = a.action || (found?.type === 'field' ? 'change' : 'add');
      const kind = a.kind ? KIND_OF[String(a.kind).toLowerCase()] : undefined; if (a.kind && !kind) return { error: `There is no "${a.kind}" force field. Choose one of: wind, turbulence, vortex, attract, repel, slow_down.` };
      const params = {}; const put = (k, v) => { if (v !== undefined) params[k] = v; };
      put('strength', num(a.strength, -200, 200)); if (String(a.kind).toLowerCase() === 'repel' && params.strength == null) params.strength = -FIELD_KINDS.attract.params.strength; else if (String(a.kind).toLowerCase() === 'repel') params.strength = -Math.abs(params.strength);
      put('gust', num(a.gusts, 0, 1)); put('pull', num(a.pull, 0, 10)); put('size', num(a.swirl_size, 0.05, 500)); put('change', num(a.change, 0, 20)); put('radius', num(a.radius, 0, 10000));
      let dir; if (a.direction != null) { dir = typeof a.direction === 'string' ? BLOW_TOWARD[a.direction.toLowerCase().replace(/^toward the front$/, 'toward')] : vec3(a.direction); if (!dir) return { error: 'direction is right, left, away, toward, up, down, or [x, y, z].' }; }
      const pos = vec3(a.position);
      if (action === 'add') {
        const k = kind || 'wind'; const near = a.near ? findRec(a.near) : null;
        const res = fx.addField(k, { ...params, name: a.field || undefined, near: near?.id, position: pos, rotation: dir ? (k === 'vortex' ? rotationUp(dir) : rotationFor(dir)) : undefined, select: true });
        if (res.error) return res;
        return { ok: true, field: res.name, kind: res.kind, pushes: res.effects + ' particle effect' + (res.effects === 1 ? '' : 's') };
      }
      const r = found?.type === 'field' ? found : !a.field ? E.doc.objects.find((o) => o.type === 'field' && E.selIds().includes(o.id)) || [...E.doc.objects].reverse().find((o) => o.type === 'field') : null;
      if (!r) return { error: a.field ? `"${a.field}" is not a force field.` : 'There is no force field yet: use action add.' };
      if (action === 'remove') { E.edit('AI: remove force field', () => { E.doc.objects = E.doc.objects.filter((o) => o.id !== r.id); }); return { ok: true, removed: r.name }; }
      if (!Object.keys(params).length && !kind && !dir && !pos) return { error: 'Nothing to change: give strength, radius, direction, position or kind.' };
      E.edit('AI: change force field', () => { const x = E.rec(r.id); x.field = { ...(kind && kind !== x.field?.kind ? { kind } : x.field), ...params }; if (pos) x.position = pos; if (dir) x.rotation = (x.field.kind === 'vortex' ? rotationUp : rotationFor)(dir); });
      const x = E.rec(r.id); return { ok: true, field: x.name, kind: x.field.kind, settings: { ...FIELD_KINDS[x.field.kind].params, ...x.field } };
    }, []));
  return tools;
}
