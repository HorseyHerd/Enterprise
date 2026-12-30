// Enterprise 3D: assistant tools for the film effects. The on-device assistant (or any model the person chose) can spread
// copies of objects over a surface, set up particle effects worked out along the timeline, add force fields that push
// them, make objects fall and collide, break them apart, bake it all to keys, and make cloth (sheets, drapes, flags,
// curtains). Each call is one undoable change and
// says plainly what it did.
import * as THREE from 'three';
import { SCATTER_DEFAULTS, scatterInfo } from './scatter.js';
import { PARTICLE_PRESETS } from './fx.js';
import { FIELD_KINDS, collideDefaults } from './particle-sim.js';
import { newRecord } from './build.js';
import { rotationFor, BLOW_TOWARD } from './effects-ui.js';
import { simOf, rigidOf } from './rigid-sim.js';
import { CLOTH_PRESETS, PIN_KINDS } from './cloth-sim.js';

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
  /* ---------------- Rigid bodies and breaking ---------------- */
  const SHAPE_OF = { auto: 'auto', box: 'box', ball: 'sphere', sphere: 'sphere', cylinder: 'cylinder', capsule: 'capsule', wrapped: 'hull', hull: 'hull', convex: 'hull', exact: 'mesh', mesh: 'mesh' };
  const objsOf = (v) => { const list = names(v).map((n) => (typeof n === 'object' ? null : findRec(n))); return list; };
  if (E.vp.opts.film) tools.push(T('rigid_body', 'Make objects fall and collide, or bake the simulation to keys', `Rigid bodies for film: objects that fall, bounce, tumble and stack ("falls"), and objects they land on and bounce off ("collider": stays put, or follows its own keys and pushes things along, like a paddle or a moving car). The simulation is worked out along the timeline, the same every time, so renders match. Making the first things fall also makes the floor a collider. action: add (default; role falls or collider), change (settings of objects that already take part), remove (they stop taking part), bake (turns the simulation into keys for the objects, or for all when none are named: they then follow their keys and can be edited by hand). Settings: shape (auto, box, ball, cylinder, capsule, wrapped = a convex wrap that fits most shapes, exact = every face, for colliders only: floors, stairs, landscapes), mass in kg (only the ratio between objects matters), bounce 0-1, friction 0-1.5, air_drag 0-3, velocity [x,y,z] m/s and spin [x,y,z] degrees a second at the start, starts_at (seconds: it follows its own keys until then and flies on with the speed they gave it, for a throw; use linear keys), wait_until_hit (it hangs still until something hits it). Scene settings: gravity (m/s², default 9.81), accuracy (steps a second: 60, 120, 240 or 480; more for fast or small things and tall stacks), sim_start (seconds: before this, everything stays where it was put).`,
    { action: { type: 'string', enum: ['add', 'change', 'remove', 'bake'] }, objects: { type: 'array', items: { type: 'string' }, description: 'object names (default: the selected objects)' }, role: { type: 'string', enum: ['falls', 'collider'] }, shape: { type: 'string' }, mass: { type: 'number' }, bounce: { type: 'number' }, friction: { type: 'number' }, air_drag: { type: 'number' }, velocity: { type: 'array', items: { type: 'number' } }, spin: { type: 'array', items: { type: 'number' } }, starts_at: { type: 'number' }, wait_until_hit: { type: 'boolean' }, gravity: { type: 'number' }, accuracy: { type: 'number' }, sim_start: { type: 'number' } },
    async (a) => {
      const action = a.action || 'add';
      const recs = a.objects != null ? objsOf(a.objects) : E.selIds().map((id) => E.rec(id));
      const missing = a.objects != null ? names(a.objects).filter((n, i) => !recs[i]) : [];
      if (missing.length) return { error: `There is no object called ${missing.map((n) => `"${n}"`).join(', ')}.` };
      const ids = recs.filter(Boolean).map((r) => r.id);
      const scene = {}; if (num(a.gravity, 0, 100) !== undefined) scene.gravity = num(a.gravity, 0, 100);
      if (a.accuracy != null) { const n = [60, 120, 240, 480].reduce((b, x) => (Math.abs(x - +a.accuracy) < Math.abs(b - +a.accuracy) ? x : b), 120); scene.steps = n; }
      if (num(a.sim_start, 0, 36000) !== undefined) scene.start = num(a.sim_start, 0, 36000);
      if (action === 'bake') {
        const res = fx.bakeRigid(a.objects != null ? ids : [], 'AI: bake rigid bodies'); if (res.error) return res; // none named: all of them
        return { ok: true, baked: res.objects + ' object' + (res.objects === 1 ? '' : 's'), keys: res.keys, note: 'They follow their keys now; anything still falling keeps hitting them.' };
      }
      if (action === 'remove') { if (!ids.length) return { error: 'Name the objects, or select them first.' }; const res = fx.setRigid(ids, null, { label: 'AI: stop simulating' }); return res.error ? res : { ok: true, stopped: res.objects }; }
      const o = {}; const put = (k, v) => { if (v !== undefined) o[k] = v; };
      if (a.shape != null) { const sh = SHAPE_OF[String(a.shape).toLowerCase()]; if (!sh) return { error: `There is no "${a.shape}" shape. Choose one of: auto, box, ball, cylinder, capsule, wrapped, exact.` }; o.shape = sh; }
      put('mass', num(a.mass, 0.001, 1e6)); put('bounce', num(a.bounce, 0, 1)); put('friction', num(a.friction, 0, 1.5)); put('damping', num(a.air_drag, 0, 3));
      if (a.velocity != null) { const v = vec3(a.velocity); if (!v) return { error: 'velocity is [x, y, z] in metres a second.' }; o.velocity = v; }
      if (a.spin != null) { const v = vec3(a.spin); if (!v) return { error: 'spin is [x, y, z] in degrees a second.' }; o.spin = v; }
      if (a.starts_at !== undefined) o.startAt = a.starts_at == null ? null : num(a.starts_at, 0, 36000);
      if (a.wait_until_hit != null) o.sleep = !!a.wait_until_hit;
      // only scene settings: the objects stay as they are
      if (a.objects == null && a.role == null && !Object.keys(o).length && Object.keys(scene).length) { const res = fx.setRigidSim(scene, 'AI: simulation settings'); return res.error ? res : { ok: true, simulation: res.settings }; }
      if (!ids.length) return { error: 'Name the objects, or select them first.' };
      let role;
      if (action === 'change') {
        const off = recs.filter((r) => r && !r.rigid); if (off.length) return { error: `${off.map((r) => r.name).join(', ')} ${off.length === 1 ? 'does' : 'do'} not take part yet: use action add.` };
        role = a.role ? (a.role === 'collider' ? 'passive' : 'active') : rigidOf(recs[0]).role;
      } else role = a.role === 'collider' ? 'passive' : 'active';
      if (role === 'active' && o.shape === 'mesh') return { error: 'Falling objects collide as simple shapes: exact is for colliders. Use wrapped.' };
      const res = fx.setRigid(ids, role, { ...o, scene: Object.keys(scene).length ? scene : undefined, label: action === 'change' ? 'AI: change rigid bodies' : role === 'active' ? 'AI: make it fall' : 'AI: make it a collider' });
      if (res.error) return res;
      const st = E.vp.rigidState;
      return { ok: true, objects: res.objects, role: role === 'active' ? 'falls' : 'collider', ...(res.ground ? { also_a_collider: res.ground } : {}), simulation: simOf(E.doc), ...(st === 'loading' ? { note: 'The physics engine is loading; the view shows the result in a moment.' } : {}) };
    }, []));
  if (E.vp.opts.film) tools.push(T('cloth', 'Make shapes cloth: sheets, drapes, flags and curtains', `Cloth for film: shapes that hang, drape, flap and fold. It is worked out along the timeline the same way every time, so renders match; it lands on the floor and on solid objects near it (moving ones and falling rigid bodies too), slides or holds by its friction, catches the air and is blown by force fields. action: add (default: the named or selected shapes become cloth; a floor plane becomes a fine grid, other shapes are split for more points), change (settings of shapes that are cloth already), remove (it stops being cloth and goes back to the shape it was made), drape (a new cloth falls over the named object: a sheet over a table, a cover over a car or a sofa), flag (a flag on a pole; a wind is added when the scene has none), curtain (a curtain with soft folds hanging from a rail), keep_shape (the cloth keeps the shape it has at the current time as its own and stops being cloth: for a draped cloth that should stay still). preset (the fabric): cotton (default), silk, denim, wool, velvet, leather, flag, rubber, paper. Any of its values can be set: weight (grams a square metre), stretch (0-1: how well it holds its length; 1 does not stretch), stiffness (0-1: how much it resists bending), settles (0-1: how soon it stops moving), friction (0-1.5), air (0-3: how much it catches the air), thickness (millimetres). pin (what holds still): none (it falls freely), top, top-corners, left, right, corners, border (its edge all around), middle; pin_to: an object the pinned points follow (a cape on a character, a flag on a moving car; default: the cloth's own keys and parent). ground (lands on the floor at height 0; default true), collide_with: all (every solid object it can reach; default) or none, self (keeps from passing through itself; default true), accuracy (small steps a second: 300, 600 or 1200; more is firmer and slower). detail: squares along a plane's longer side when it becomes cloth (8-128, default 48: more folds finer but takes longer). For flag and curtain: position [x, y, z] (where it stands on the ground), width and height in metres, color.`,
    { action: { type: 'string', enum: ['add', 'change', 'remove', 'drape', 'flag', 'curtain', 'keep_shape'] }, objects: { type: 'array', items: { type: 'string' }, description: 'object names (default: the selected objects); for drape: the object to drape over' }, preset: { type: 'string', enum: Object.keys(CLOTH_PRESETS) }, weight: { type: 'number' }, stretch: { type: 'number' }, stiffness: { type: 'number' }, settles: { type: 'number' }, friction: { type: 'number' }, air: { type: 'number' }, thickness: { type: 'number', description: 'millimetres' }, pin: { type: 'string', enum: Object.keys(PIN_KINDS).filter((k) => k !== 'points') }, pin_to: { type: 'string' }, ground: { type: 'boolean' }, collide_with: { type: 'string', enum: ['all', 'none'] }, self: { type: 'boolean' }, accuracy: { type: 'number' }, detail: { type: 'number' }, position: { type: 'array', items: { type: 'number' } }, width: { type: 'number' }, height: { type: 'number' }, color: { type: 'string' } },
    async (a) => {
      const action = a.action || 'add';
      const o = {}; const put = (k, v) => { if (v !== undefined) o[k] = v; };
      if (a.preset != null) { if (!CLOTH_PRESETS[a.preset]) return { error: `There is no "${a.preset}" fabric. Choose one of: ${Object.keys(CLOTH_PRESETS).join(', ')}.` }; o.preset = a.preset; }
      put('weight', num(a.weight, 20, 3000)); put('stretch', num(a.stretch, 0, 1)); put('bend', num(a.stiffness, 0, 1)); put('damping', num(a.settles, 0, 1)); put('friction', num(a.friction, 0, 1.5)); put('air', num(a.air, 0, 3));
      const mm = num(a.thickness, 0.5, 100); if (mm !== undefined) o.thickness = mm / 1000;
      if (a.pin != null) { if (!PIN_KINDS[a.pin] || a.pin === 'points') return { error: `pin is one of: ${Object.keys(PIN_KINDS).filter((k) => k !== 'points').join(', ')}.` }; o.pin = a.pin; }
      if (a.pin_to !== undefined) { if (a.pin_to == null || a.pin_to === '') o.pinTo = null; else { const t = findRec(a.pin_to); if (!t) return { error: `There is no object called "${a.pin_to}".` }; o.pinTo = t.id; } }
      if (a.ground != null) o.ground = !!a.ground; if (a.collide_with != null) o.colliders = a.collide_with === 'none' ? 'none' : 'auto'; if (a.self != null) o.self = !!a.self;
      if (a.accuracy != null && isFinite(+a.accuracy)) o.steps = [300, 600, 1200].reduce((b, x) => (Math.abs(x - +a.accuracy) < Math.abs(b - +a.accuracy) ? x : b), 600);
      const detail = num(a.detail, 8, 128); const play = 'Play the timeline to see it.';
      const shown = (id) => { const i = E.vp.cloths?.get(id)?.info?.(); return i?.points ? { points: i.points } : {}; };
      if (action === 'flag' || action === 'curtain') {
        const pos = a.position != null ? vec3(a.position) : undefined; if (a.position != null && !pos) return { error: 'position is [x, y, z] in metres.' };
        const args = { ...o, position: pos, width: num(a.width, 0.1, 30), height: num(a.height, 0.1, 30), color: typeof a.color === 'string' ? a.color : undefined, detail, label: action === 'flag' ? 'AI: add a flag' : 'AI: add a curtain' };
        for (const k of Object.keys(args)) if (args[k] === undefined) delete args[k];
        const res = action === 'flag' ? fx.addFlag(args) : fx.addCurtain(args); if (res.error) return res;
        return action === 'flag' ? { ok: true, flag: res.name, ...(res.wind ? { added: 'a wind to blow it' } : {}), note: play } : { ok: true, curtain: res.name, ...(res.rail ? { rail: 'a rail along its top' } : {}), note: play };
      }
      const recs = a.objects != null ? objsOf(a.objects) : E.selIds().map((id) => E.rec(id));
      const missing = a.objects != null ? names(a.objects).filter((n, i) => !recs[i]) : [];
      if (missing.length) return { error: `There is no object called ${missing.map((n) => `"${n}"`).join(', ')}.` };
      const ok = recs.filter(Boolean); if (!ok.length) return { error: action === 'drape' ? 'Name the object to drape a cloth over, or select it first.' : 'Name the shapes, or select them first.' };
      if (action === 'drape') { const res = fx.drapeOver(ok[0].id, { ...o, detail, color: typeof a.color === 'string' ? a.color : undefined, label: 'AI: drape a cloth' }); if (res.error) return res; return { ok: true, cloth: res.name, over: res.over, size_m: res.size, ...shown(res.id), note: play }; }
      if (action === 'keep_shape') {
        const out = []; for (const r of ok) { const res = fx.keepClothShape(r.id, 'AI: keep the cloth shape'); if (res.error) return res; out.push(res.name); }
        return { ok: true, kept: out, note: 'They keep the shape they had at this time and are no longer cloth.' };
      }
      if (action === 'remove') { const res = fx.setCloth(ok.map((r) => r.id), false, { label: 'AI: stop being cloth' }); return res.error ? res : { ok: true, no_longer_cloth: res.objects }; }
      if (action === 'change') { const off = ok.filter((r) => !r.cloth); if (off.length) return { error: `${off.map((r) => r.name).join(', ')} ${off.length === 1 ? 'is' : 'are'} not cloth yet: use action add.` }; }
      const res = fx.setCloth(ok.map((r) => r.id), true, { ...o, detail, label: action === 'change' ? 'AI: change cloth' : 'AI: make it cloth' }); if (res.error) return res;
      return { ok: true, cloth: res.objects, ...(res.notes.length ? { shape: res.notes } : {}), points: res.points, note: play };
    }, []));
  if (E.vp.opts.film) tools.push(T('break_apart', 'Break an object into pieces that fall', `Breaks one shape into pieces (each a falling rigid body, in a group named after it; the shape is hidden but kept). Until the first piece breaks off, the object shows whole, exactly as it was made. hold: hit (default: it holds together until something hits it hard enough, then the pieces near the hit break off), time (all pieces let go at "at" seconds), none (it falls apart at once). strength: how hard a hit must be, in times its own weight (default 3). reach: how much one hit breaks off, as a share of its size (0.05-1, default 0.3). blast: speed in m/s the pieces fly out with when they let go. stays_put: the rest stands still until pieces break off (a wall fixed to the ground). pieces: how many (2-300, default 20). near: [x, y, z] or an object name: more, smaller pieces there (where it will be hit). action: break (default) or undo (put it back together: the pieces go and the object shows again). Only a closed shape can break; combine parts first, and give flat planes thickness.`,
    { action: { type: 'string', enum: ['break', 'undo'] }, object: { type: 'string', description: 'the object (default: the selected one)' }, pieces: { type: 'number' }, near: { description: '[x, y, z] in the scene, or an object name' }, hold: { type: 'string', enum: ['hit', 'time', 'none'] }, strength: { type: 'number' }, reach: { type: 'number' }, at: { type: 'number' }, blast: { type: 'number' }, stays_put: { type: 'boolean' }, seed: { type: 'number' } },
    async (a) => {
      const r = a.object ? findRec(a.object) : E.selected; if (!r) return { error: a.object ? `There is no object called "${a.object}".` : 'Name the object, or select it first.' };
      if (a.action === 'undo') {
        const g = r.breakable ? r : E.doc.objects.find((x) => x.breakable?.from === r.id) || (r.piece ? E.rec(r.parent) : null);
        if (!g?.breakable) return { error: `${r.name} is not broken.` };
        const res = fx.unbreak(g.id, 'AI: put back together'); return res.error ? res : { ok: true, whole_again: res.object };
      }
      let near; if (a.near != null) { near = vec3(a.near); if (!near && typeof a.near === 'string') { const t = findRec(a.near); const o = t && E.vp.objects.get(t.id); if (!o) return { error: `There is no object called "${a.near}".` }; near = o.getWorldPosition(new THREE.Vector3()).toArray(); } if (!near) return { error: 'near is [x, y, z] or an object name.' }; }
      if (a.hold != null && !['hit', 'time', 'none'].includes(a.hold)) return { error: 'hold is hit, time or none.' };
      const res = fx.breakApart(r.id, { pieces: num(a.pieces, 2, 300) ?? 20, seed: num(a.seed, 0, 1e9) ?? Math.floor(Math.random() * 1e6), near, hold: a.hold, strength: num(a.strength, 0.1, 1000), reach: num(a.reach, 0.05, 1), at: num(a.at, 0, 36000), blast: num(a.blast, 0, 200), anchored: a.stays_put, label: 'AI: break apart' });
      if (res.error) return res;
      return { ok: true, pieces: res.pieces, group: res.group, holds: { hit: 'until something hits it hard enough', time: 'until the set time', none: 'not at all' }[res.hold], note: 'Each piece is a falling rigid body. Play the timeline to see it.' };
    }, []));
  return tools;
}
