// Enterprise 3D: cloth for film. A shape made cloth hangs, drapes, flaps and folds. It is worked out step by step along the
// timeline from where it stands at the start, the same way every time, so scrubbing, playing and rendering agree.
// - Pinned where it should hold (its top edge, corners, a side, its edge all around, or points chosen in Edit mode); pinned
//   points follow the cloth's own keys and parents, or another object (which may itself be falling).
// - Lands on the ground and on the objects near it, by their real shapes: a distance field around each one (boxes, balls,
//   floors and landscapes are exact), moving with their keys. Objects the rigid-body simulation moves push it too.
// - Slowed by the air (a falling sheet floats down, crumpled cloth drops faster) and blown by the scene's force fields.
// - Keeps from passing through itself (mostly), and slides or holds on what it touches by its friction.
// The method: position-based dynamics in many small steps a frame (forces, then stretch, bend and tether limits, then
// collisions). Frames are kept as they are worked out, so going back is instant and going on picks up where it stopped.
import * as THREE from 'three';
import { worldAt, chainSig, makeNoise, FIELD_KINDS, makeCollider, heightAt } from './particle-sim.js';
import { partsOf, surfaceTriangles } from './scatter.js';
import { animSettings } from './anim.js';
import { simOf } from './rigid-sim.js';
import { isRigged, shownModifiers, geometryCacheKey } from './build.js';

/**
 * Fabrics: weight in grams a square meter; stretch, bend (stiffness) 0-1; friction 0-1; air (how much it catches the air);
 * thickness in meters; damping 0-1 (how soon it settles: the fibres rubbing on each other).
 */
export const CLOTH_PRESETS = {
  cotton: { label: 'Cotton (tablecloths, sheets)', weight: 150, stretch: 0.95, bend: 0.3, friction: 0.5, air: 1, thickness: 0.006, damping: 0.4 },
  silk: { label: 'Silk (light and slippery)', weight: 60, stretch: 0.92, bend: 0.08, friction: 0.15, air: 1, thickness: 0.003, damping: 0.2 },
  denim: { label: 'Denim (heavy, holds its folds)', weight: 400, stretch: 0.98, bend: 0.6, friction: 0.6, air: 1, thickness: 0.009, damping: 0.55 },
  wool: { label: 'Wool blanket', weight: 350, stretch: 0.9, bend: 0.45, friction: 0.8, air: 1, thickness: 0.012, damping: 0.55 },
  velvet: { label: 'Velvet (heavy curtains)', weight: 450, stretch: 0.95, bend: 0.35, friction: 0.7, air: 1, thickness: 0.01, damping: 0.5 },
  leather: { label: 'Leather', weight: 900, stretch: 0.98, bend: 0.75, friction: 0.7, air: 1, thickness: 0.012, damping: 0.65 },
  flag: { label: 'Flag (polyester)', weight: 110, stretch: 0.97, bend: 0.15, friction: 0.3, air: 1, thickness: 0.004, damping: 0.12 },
  rubber: { label: 'Rubber sheet (stretchy)', weight: 1000, stretch: 0.3, bend: 0.4, friction: 1, air: 1, thickness: 0.008, damping: 0.6 },
  paper: { label: 'Paper', weight: 80, stretch: 1, bend: 0.9, friction: 0.4, air: 1, thickness: 0.002, damping: 0.5 },
};
export const CLOTH_MATERIAL_KEYS = ['weight', 'stretch', 'bend', 'friction', 'air', 'thickness', 'damping'];
const fabric = (k) => Object.fromEntries(CLOTH_MATERIAL_KEYS.map((x) => [x, CLOTH_PRESETS[k][x]]));
/** colliders: 'auto' (every shape near it) or a list of object ids; steps: small steps a second (more: stiffer, more exact). */
export const CLOTH_DEFAULTS = { preset: 'cotton', ...fabric('cotton'), pin: 'none', points: [], pinTo: null, ground: true, colliders: 'auto', self: true, steps: 600 };
export const PIN_KINDS = { none: 'Nothing (it falls freely)', top: 'Its top edge', 'top-corners': 'Its two top corners', left: 'Its left side', right: 'Its right side', corners: 'Its four corners', border: 'Its edge all around', middle: 'Its middle', points: 'Chosen points (from Edit mode)' };
export const STEP_CHOICES = { 300: '300 (fastest)', 600: '600', 1200: '1200 (most exact)' };
const NO_CLOTH_KINDS = new Set(['text', 'terrain']);
/** Can this object be cloth (a shape of its own, not one that follows joints)? */
export const canBeCloth = (rec) => rec?.type === 'mesh' && !NO_CLOTH_KINDS.has(rec.geometry?.kind) && !isRigged(rec);
export const clothOf = (rec) => (rec?.cloth ? { ...CLOTH_DEFAULTS, ...(CLOTH_PRESETS[rec.cloth.preset] ? fabric(rec.cloth.preset) : {}), ...rec.cloth } : null);
const SOLID = new Set(['mesh', 'model', 'character']);
const H0 = 1 / 600; // the step the stiffness settings are measured at
const RHO = 1.2; // air, kg/m³
const MAX_FRAMES = 36000;
const FRAME_BYTES = 320e6; // memory for the positions of every frame worked out (beyond it, frames are worked out again from saved steps)
const REST = new WeakMap(); // geometry -> its points before the cloth moved them

const _m = new THREE.Matrix4(), _m2 = new THREE.Matrix4(), _v = new THREE.Vector3();
const hasKeys = (byId, id) => { let r = byId.get(id), guard = 0; while (r && guard++ < 64) { if (['position', 'rotation', 'scale'].some((c) => r.keys?.[c]?.length)) return true; r = r.parent ? byId.get(r.parent) : null; } return false; };
const shapeSig = (vp, r) => (r?.type === 'mesh' ? geometryCacheKey(r) : vp.sigs.get(r?.id));
const smooth01 = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/* ------------------------------ Distance fields ------------------------------ */
/** The closest point on a triangle (writes it to out) and the squared distance to it. */
function closestOnTri(px, py, pz, ax, ay, az, bx, by, bz, cx, cy, cz, out) {
  const abx = bx - ax, aby = by - ay, abz = bz - az, acx = cx - ax, acy = cy - ay, acz = cz - az; const apx = px - ax, apy = py - ay, apz = pz - az;
  const d1 = abx * apx + aby * apy + abz * apz, d2 = acx * apx + acy * apy + acz * apz; let qx, qy, qz;
  if (d1 <= 0 && d2 <= 0) { qx = ax; qy = ay; qz = az; } else {
    const bpx = px - bx, bpy = py - by, bpz = pz - bz; const d3 = abx * bpx + aby * bpy + abz * bpz, d4 = acx * bpx + acy * bpy + acz * bpz;
    if (d3 >= 0 && d4 <= d3) { qx = bx; qy = by; qz = bz; } else {
      const vc = d1 * d4 - d3 * d2;
      if (vc <= 0 && d1 >= 0 && d3 <= 0) { const v = d1 / (d1 - d3); qx = ax + abx * v; qy = ay + aby * v; qz = az + abz * v; } else {
        const cpx = px - cx, cpy = py - cy, cpz = pz - cz; const d5 = abx * cpx + aby * cpy + abz * cpz, d6 = acx * cpx + acy * cpy + acz * cpz;
        if (d6 >= 0 && d5 <= d6) { qx = cx; qy = cy; qz = cz; } else {
          const vb = d5 * d2 - d1 * d6;
          if (vb <= 0 && d2 >= 0 && d6 <= 0) { const w = d2 / (d2 - d6); qx = ax + acx * w; qy = ay + acy * w; qz = az + acz * w; } else {
            const va = d3 * d6 - d5 * d4;
            if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { const w = (d4 - d3) / ((d4 - d3) + (d5 - d6)); qx = bx + (cx - bx) * w; qy = by + (cy - by) * w; qz = bz + (cz - bz) * w; }
            else { const den = 1 / (va + vb + vc); const v = vb * den, w = vc * den; qx = ax + abx * v + acx * w; qy = ay + aby * v + acy * w; qz = az + abz * v + acz * w; }
          }
        }
      }
    }
  }
  out[0] = qx; out[1] = qy; out[2] = qz; const dx = px - qx, dy = py - qy, dz = pz - qz; return dx * dx + dy * dy + dz * dz;
}
/**
 * How far each point of a grid over `box` is from the surface (triangles in the object's own space; below 0: inside).
 * Exact near the surface; inside and outside come from flooding in from the sides (so shapes made of overlapping parts
 * work, and small holes do not leak). A surface with nothing inside it (an open sheet) gets plain distances: it is thin.
 */
export function buildSDF(tris, nrms, nT, box, cell0) {
  const size = box.getSize(new THREE.Vector3()); const pad = 3; let cell = Math.max(1e-4, cell0); let nx, ny, nz;
  for (;;) { nx = Math.ceil(size.x / cell) + 2 * pad + 1; ny = Math.ceil(size.y / cell) + 2 * pad + 1; nz = Math.ceil(size.z / cell) + 2 * pad + 1; if (nx * ny * nz <= 360000) break; cell *= 1.2; }
  const ox = box.min.x - pad * cell, oy = box.min.y - pad * cell, oz = box.min.z - pad * cell; const nxy = nx * ny, total = nxy * nz;
  const D = new Float32Array(total).fill(Infinity); const S = new Int8Array(total); const band = 1.5 * cell, band2 = band * band; const q = [0, 0, 0];
  for (let t = 0; t < nT; t++) {
    const o = t * 9; const ax = tris[o], ay = tris[o + 1], az = tris[o + 2], bx = tris[o + 3], by = tris[o + 4], bz = tris[o + 5], cx = tris[o + 6], cy = tris[o + 7], cz = tris[o + 8];
    const i0 = Math.max(0, Math.floor((Math.min(ax, bx, cx) - band - ox) / cell)), i1 = Math.min(nx - 1, Math.ceil((Math.max(ax, bx, cx) + band - ox) / cell));
    const j0 = Math.max(0, Math.floor((Math.min(ay, by, cy) - band - oy) / cell)), j1 = Math.min(ny - 1, Math.ceil((Math.max(ay, by, cy) + band - oy) / cell));
    const k0 = Math.max(0, Math.floor((Math.min(az, bz, cz) - band - oz) / cell)), k1 = Math.min(nz - 1, Math.ceil((Math.max(az, bz, cz) + band - oz) / cell));
    if (i0 > i1 || j0 > j1 || k0 > k1) continue;
    const fx = nrms[t * 3], fy = nrms[t * 3 + 1], fz = nrms[t * 3 + 2];
    for (let k = k0; k <= k1; k++) { const pz = oz + k * cell; for (let j = j0; j <= j1; j++) { const py = oy + j * cell; let id = k * nxy + j * nx + i0; for (let i = i0; i <= i1; i++, id++) {
      const px = ox + i * cell; const d2 = closestOnTri(px, py, pz, ax, ay, az, bx, by, bz, cx, cy, cz, q);
      if (d2 < band2 && d2 < D[id]) { D[id] = d2; S[id] = (px - q[0]) * fx + (py - q[1]) * fy + (pz - q[2]) * fz >= 0 ? 1 : -1; }
    } } }
  }
  for (let id = 0; id < total; id++) if (D[id] !== Infinity) D[id] = Math.sqrt(D[id]);
  // outside: flooded in from the sides through cells the surface does not pass through
  const wall = cell * 0.87; const OUT = new Uint8Array(total); const stack = new Int32Array(total); let sp = 0;
  const isWall = (id) => D[id] <= wall;
  const push = (id) => { if (!OUT[id] && !isWall(id)) { OUT[id] = 1; stack[sp++] = id; } };
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) if (i === 0 || j === 0 || k === 0 || i === nx - 1 || j === ny - 1 || k === nz - 1) push(k * nxy + j * nx + i);
  while (sp) { const id = stack[--sp]; const i = id % nx, j = ((id / nx) | 0) % ny, k = (id / nxy) | 0; if (i > 0) push(id - 1); if (i < nx - 1) push(id + 1); if (j > 0) push(id - nx); if (j < ny - 1) push(id + nx); if (k > 0) push(id - nxy); if (k < nz - 1) push(id + nxy); }
  let inside = 0; for (let id = 0; id < total; id++) if (!OUT[id] && !isWall(id)) inside++;
  const thin = inside === 0;
  const W0 = D.slice(); // distances before spreading (the wall cells)
  // distances everywhere: spread from the band, a cell at a time (two sweeps over the grid)
  const W1 = cell, W2 = cell * Math.SQRT2, W3 = cell * Math.sqrt(3); const offs = [];
  for (let dz = -1; dz <= 0; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { if (dz === 0 && (dy > 0 || (dy === 0 && dx >= 0))) continue; const n = Math.abs(dx) + Math.abs(dy) + Math.abs(dz); offs.push([dx, dy, dz, n === 1 ? W1 : n === 2 ? W2 : W3]); }
  const sweep = (dir) => {
    const ks = dir > 0 ? 0 : nz - 1, ke = dir > 0 ? nz : -1, js = dir > 0 ? 0 : ny - 1, je = dir > 0 ? ny : -1, is = dir > 0 ? 0 : nx - 1, ie = dir > 0 ? nx : -1;
    for (let k = ks; k !== ke; k += dir) for (let j = js; j !== je; j += dir) for (let i = is; i !== ie; i += dir) {
      const id = k * nxy + j * nx + i; let d = D[id];
      for (const [dx0, dy0, dz0, w] of offs) { const ii = i + dx0 * dir, jj = j + dy0 * dir, kk = k + dz0 * dir; if (ii < 0 || jj < 0 || kk < 0 || ii >= nx || jj >= ny || kk >= nz) continue; const c = D[kk * nxy + jj * nx + ii] + w; if (c < d) d = c; }
      D[id] = d;
    }
  };
  sweep(1); sweep(-1);
  if (!thin) {
    for (let id = 0; id < total; id++) {
      if (OUT[id]) continue;
      if (!(W0[id] <= wall)) { D[id] = -D[id]; continue; } // deep inside
      // a cell the surface passes through: by its neighbours when they agree, else by the nearest face
      const i = id % nx, j = ((id / nx) | 0) % ny, k = (id / nxy) | 0; let out = 0, inn = 0;
      const look = (n) => { if (OUT[n]) out++; else if (!(W0[n] <= wall)) inn++; };
      if (i > 0) look(id - 1); if (i < nx - 1) look(id + 1); if (j > 0) look(id - nx); if (j < ny - 1) look(id + nx); if (k > 0) look(id - nxy); if (k < nz - 1) look(id + nxy);
      const s = out && !inn ? 1 : inn && !out ? -1 : S[id] || 1; if (s < 0) D[id] = -D[id];
    }
  }
  return { type: 'sdf', nx, ny, nz, ox, oy, oz, cell, d: D, thin, min: new THREE.Vector3(ox, oy, oz), max: new THREE.Vector3(ox + (nx - 1) * cell, oy + (ny - 1) * cell, oz + (nz - 1) * cell) };
}
/** Distance (in the object's own units) and the way out at a point of a distance field: writes [d, nx, ny, nz] to out, or returns false when it is off the grid. */
function sampleSDF(f, x, y, z, out) {
  const gx = (x - f.ox) / f.cell, gy = (y - f.oy) / f.cell, gz = (z - f.oz) / f.cell;
  if (gx < 0 || gy < 0 || gz < 0 || gx > f.nx - 1 || gy > f.ny - 1 || gz > f.nz - 1) return false;
  const i = Math.min(f.nx - 2, gx | 0), j = Math.min(f.ny - 2, gy | 0), k = Math.min(f.nz - 2, gz | 0); const u = gx - i, v = gy - j, w = gz - k;
  const D = f.d, nx = f.nx, nxy = f.nx * f.ny; const o = k * nxy + j * nx + i;
  const d000 = D[o], d100 = D[o + 1], d010 = D[o + nx], d110 = D[o + nx + 1], d001 = D[o + nxy], d101 = D[o + nxy + 1], d011 = D[o + nxy + nx], d111 = D[o + nxy + nx + 1];
  const x00 = d000 + (d100 - d000) * u, x10 = d010 + (d110 - d010) * u, x01 = d001 + (d101 - d001) * u, x11 = d011 + (d111 - d011) * u;
  const y0 = x00 + (x10 - x00) * v, y1 = x01 + (x11 - x01) * v;
  out[0] = y0 + (y1 - y0) * w;
  let gxd = ((d100 - d000) * (1 - v) + (d110 - d010) * v) * (1 - w) + ((d101 - d001) * (1 - v) + (d111 - d011) * v) * w;
  let gyd = (x10 - x00) * (1 - w) + (x11 - x01) * w; let gzd = y1 - y0;
  const l = Math.hypot(gxd, gyd, gzd); if (l < 1e-12) { gxd = 0; gyd = 1; gzd = 0; } else { gxd /= l; gyd /= l; gzd /= l; }
  out[1] = gxd; out[2] = gyd; out[3] = gzd; return true;
}

/* ------------------------------ Small helpers ------------------------------ */
/** Eigenvectors of a symmetric 3x3 matrix (rows), largest first. */
function principalAxes(c) {
  const a = [[c[0], c[1], c[2]], [c[1], c[3], c[4]], [c[2], c[4], c[5]]]; const v = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let sweep = 0; sweep < 24; sweep++) {
    let p = 0, q = 1, big = Math.abs(a[0][1]); if (Math.abs(a[0][2]) > big) { p = 0; q = 2; big = Math.abs(a[0][2]); } if (Math.abs(a[1][2]) > big) { p = 1; q = 2; big = Math.abs(a[1][2]); }
    if (big < 1e-14) break;
    const th = 0.5 * Math.atan2(2 * a[p][q], a[q][q] - a[p][p]); const cs = Math.cos(th), sn = Math.sin(th);
    for (let k = 0; k < 3; k++) { const akp = a[k][p], akq = a[k][q]; a[k][p] = cs * akp - sn * akq; a[k][q] = sn * akp + cs * akq; }
    for (let k = 0; k < 3; k++) { const apk = a[p][k], aqk = a[q][k]; a[p][k] = cs * apk - sn * aqk; a[q][k] = sn * apk + cs * aqk; }
    for (let k = 0; k < 3; k++) { const vkp = v[k][p], vkq = v[k][q]; v[k][p] = cs * vkp - sn * vkq; v[k][q] = sn * vkp + cs * vkq; }
  }
  return [0, 1, 2].map((i) => ({ val: a[i][i], dir: new THREE.Vector3(v[0][i], v[1][i], v[2][i]).normalize() })).sort((x, y) => y.val - x.val).map((x) => x.dir);
}
/** Distances along the cloth from the nearest pinned point (through its edges), and which point that is. */
function pathFromPins(N, ea, eb, len, pins) {
  const adj = new Array(N); for (let i = 0; i < N; i++) adj[i] = [];
  for (let e = 0; e < ea.length; e++) { adj[ea[e]].push(eb[e], len[e]); adj[eb[e]].push(ea[e], len[e]); }
  const dist = new Float64Array(N).fill(Infinity), src = new Int32Array(N).fill(-1); const heapN = [], heapD = [];
  const up = (i) => { while (i > 0) { const p = (i - 1) >> 1; if (heapD[p] <= heapD[i]) break; [heapD[p], heapD[i]] = [heapD[i], heapD[p]]; [heapN[p], heapN[i]] = [heapN[i], heapN[p]]; i = p; } };
  const down = (i) => { for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heapD.length && heapD[l] < heapD[m]) m = l; if (r < heapD.length && heapD[r] < heapD[m]) m = r; if (m === i) break; [heapD[m], heapD[i]] = [heapD[i], heapD[m]]; [heapN[m], heapN[i]] = [heapN[i], heapN[m]]; i = m; } };
  for (const p of pins) { dist[p] = 0; src[p] = p; heapN.push(p); heapD.push(0); up(heapN.length - 1); }
  while (heapN.length) {
    const n = heapN[0], d = heapD[0]; const ln = heapN.pop(), ld = heapD.pop(); if (heapN.length) { heapN[0] = ln; heapD[0] = ld; down(0); }
    if (d > dist[n]) continue; const a = adj[n];
    for (let k = 0; k < a.length; k += 2) { const m = a[k], nd = d + a[k + 1]; if (nd < dist[m]) { dist[m] = nd; src[m] = src[n]; heapN.push(m); heapD.push(nd); up(heapN.length - 1); } }
  }
  return { dist, src };
}

/* ------------------------------ The simulation ------------------------------ */
export class ClothSim {
  constructor(vp, id) { this.vp = vp; this.id = id; this.key = null; this.obj = null; this.reset(); }
  reset() {
    clearTimeout(this.timer); this.timer = null;
    this.built = false; this.frames = []; this.snaps = new Map(); this.at = -1; this.upTo = -1; this.ms = 0; this.error = null; this.P = null;
  }
  /** Settings and objects as they are now: start again when anything that matters changed. */
  prepare({ doc, byId }) {
    const vp = this.vp; const rec = byId.get(this.id); const c = clothOf(rec); const st = animSettings(doc), sim = simOf(doc);
    const o = vp.objects.get(this.id); if (o && o !== this.obj && o.isMesh) this.bind(o);
    const fields = doc.objects.filter((r) => r.type === 'field' && r.visible !== false);
    const colIds = this.colliderIds(doc, byId, rec, c, sim.start);
    const rig = vp.rigid; const rigidOn = (id) => { try { return !!rig?.has?.(id); } catch { return false; } };
    const moved = colIds.filter(rigidOn).concat(c.pinTo && rigidOn(c.pinTo) ? [c.pinTo] : []);
    const key = JSON.stringify([c, sim.start, sim.gravity, st.fps, shapeSig(vp, rec), chainSig(byId, this.id), c.pinTo ? [shapeSig(vp, byId.get(c.pinTo)), chainSig(byId, c.pinTo)] : null,
      colIds.map((id) => [id, shapeSig(vp, byId.get(id)), chainSig(byId, id), !!vp.objects.get(id)?.userData?.modelLoaded]), fields.map((f) => [f.field, chainSig(byId, f.id)]), moved.length ? rig.key : null]);
    this.env = { doc, byId, rec, c, st, sim, fields, colIds, moved: new Set(moved) };
    if (key !== this.key) { this.reset(); this.key = key; }
    return this;
  }
  /** Keeps a copy of the shape as it is drawn before the cloth moves it (kept with the geometry, so it survives a new simulation). */
  bind(o) {
    this.hideDots(); this.obj = o; const g = o.geometry; this.geo = g; let rest = REST.get(g);
    if (!rest) { rest = { pos: g.attributes.position.array.slice(), nrm: g.attributes.normal ? g.attributes.normal.array.slice() : null }; REST.set(g, rest); }
    this.rest = rest; this.shown = false;
    if (this.built) this.mapPoints(); // the same shape drawn again (a new color): the simulation stands
  }
  /** Which objects it can land on: those listed, or every solid shape near enough to reach. */
  colliderIds(doc, byId, rec, c, t0) {
    const vp = this.vp; const ok = (r) => r && r.id !== rec.id && SOLID.has(r.type) && r.visible !== false && !r.cloth && vp.objects.get(r.id);
    if (Array.isArray(c.colliders)) return c.colliders.filter((id) => ok(byId.get(id)));
    if (c.colliders === 'none') return [];
    const reach = this.reachBox(byId, t0, c); if (!reach) return [];
    const out = [];
    for (const r of doc.objects) {
      if (!ok(r)) continue; const b = this.startBox(byId, r.id, t0); if (!b || b.isEmpty()) continue;
      if (hasKeys(byId, r.id) || vp.rigid?.unitOf?.has?.(r.id)) { out.push([r.id, 0]); continue; } // things that move may come to it
      if (b.intersectsBox(reach)) out.push([r.id, b.distanceToPoint(reach.getCenter(_v))]);
    }
    return out.sort((a, b) => a[1] - b[1]).slice(0, 32).map((x) => x[0]).sort();
  }
  /** Where an object's shapes are at the start (from its own parts, placed by its record). */
  startBox(byId, id, t0) {
    const o = this.vp.objects.get(id); if (!o) return null; const parts = partsOf(o); if (!parts.length) return null;
    const W = worldAt(byId, id, t0, _m2); const box = new THREE.Box3(), b = new THREE.Box3();
    for (const p of parts) { const g = id === this.id ? null : p.mesh.geometry; if (g && !g.boundingBox) g.computeBoundingBox(); b.copy(g ? g.boundingBox : this.restBox()).applyMatrix4(_m.multiplyMatrices(W, p.rel)); box.union(b); }
    return box;
  }
  restBox() { const b = new THREE.Box3(); const R = this.rest.pos; for (let i = 0; i < R.length; i += 3) b.expandByPoint(_v.set(R[i], R[i + 1], R[i + 2])); return b; }
  /** Where the cloth can get to: around it, and everything below it. */
  reachBox(byId, t0, c = this.env?.c) {
    if (!this.rest) return null; const b = this.restBox().applyMatrix4(worldAt(byId, this.id, t0, _m2)); const s = b.getSize(_v); const m = Math.max(0.3, s.x, s.y, s.z);
    let box = b.clone(); box.min.x -= m; box.min.z -= m; box.max.x += m; box.max.z += m; box.max.y += m; box.min.y -= 1000;
    if (c?.pinTo) box = box.union(new THREE.Box3().setFromCenterAndSize(box.getCenter(_v), box.getSize(new THREE.Vector3()).multiplyScalar(4)));
    return box;
  }
  /** Where an object is at time t: its keys, or the rigid-body simulation when it moves it. */
  poseOf(id, t, out) {
    if (this.env.moved.has(id)) { const W = this.vp.rigid.worldPose(id, t); if (W) return out.copy(W); }
    return worldAt(this.env.byId, id, t, out);
  }
  /** Points, triangles and edges of the shape as it is drawn (each drawn corner is one of its points). */
  mapPoints() {
    const g = this.obj.geometry, R = this.rest.pos; const nV = R.length / 3; const vo = g.userData.vertOf; const ptOf = new Int32Array(nV); const meshIdx = [];
    if (vo && vo.length === nV) { const map = new Map(); for (let c = 0; c < nV; c++) { let k = map.get(vo[c]); if (k === undefined) { k = map.size; map.set(vo[c], k); meshIdx.push(vo[c]); } ptOf[c] = k; } }
    else { const map = new Map(); for (let c = 0; c < nV; c++) { const key = `${Math.round(R[c * 3] * 1e5)},${Math.round(R[c * 3 + 1] * 1e5)},${Math.round(R[c * 3 + 2] * 1e5)}`; let k = map.get(key); if (k === undefined) { k = map.size; map.set(key, k); meshIdx.push(-1); } ptOf[c] = k; } }
    this.ptOf = ptOf; this.meshIdx = Int32Array.from(meshIdx); return meshIdx.length;
  }
  /** Builds the cloth as it stands at the start. */
  build() {
    const t0 = performance.now(); this.built = true;
    const { byId, c, sim, st } = this.env; const g = this.obj.geometry, R = this.rest.pos;
    const N = this.mapPoints(); const ptOf = this.ptOf; this.N = N;
    const L0 = new Float32Array(N * 3); for (let k = 0; k < ptOf.length; k++) { const p = ptOf[k]; L0[p * 3] = R[k * 3]; L0[p * 3 + 1] = R[k * 3 + 1]; L0[p * 3 + 2] = R[k * 3 + 2]; }
    this.L0 = L0; const W0 = worldAt(byId, this.id, sim.start, new THREE.Matrix4()); this.W0 = W0;
    const R0 = new Float32Array(N * 3); const e = W0.elements;
    for (let i = 0; i < N; i++) { const x = L0[i * 3], y = L0[i * 3 + 1], z = L0[i * 3 + 2]; R0[i * 3] = e[0] * x + e[4] * y + e[8] * z + e[12]; R0[i * 3 + 1] = e[1] * x + e[5] * y + e[9] * z + e[13]; R0[i * 3 + 2] = e[2] * x + e[6] * y + e[10] * z + e[14]; }
    this.R0 = R0;
    // triangles
    const idx = g.index; const nc = idx ? idx.count : ptOf.length; const tri = [];
    for (let k = 0; k + 2 < nc; k += 3) { const a = ptOf[idx ? idx.getX(k) : k], b = ptOf[idx ? idx.getX(k + 1) : k + 1], cc = ptOf[idx ? idx.getX(k + 2) : k + 2]; if (a === b || b === cc || a === cc) continue; tri.push(a, b, cc); }
    const T = Int32Array.from(tri); this.T = T; const nT = T.length / 3;
    // weight: each point carries a third of the cloth around it
    const area = new Float64Array(N), w = Math.max(1, +c.weight || 150) / 1000;
    for (let t = 0; t < nT; t++) {
      const a = T[t * 3] * 3, b = T[t * 3 + 1] * 3, cc = T[t * 3 + 2] * 3; const ux = R0[b] - R0[a], uy = R0[b + 1] - R0[a + 1], uz = R0[b + 2] - R0[a + 2], vx = R0[cc] - R0[a], vy = R0[cc + 1] - R0[a + 1], vz = R0[cc + 2] - R0[a + 2];
      const A = 0.5 * Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 3; area[a / 3] += A; area[b / 3] += A; area[cc / 3] += A;
    }
    // edges (stretch) and the points across each edge (bend)
    const emap = new Map(); const ea = [], eb = [], opp = [];
    for (let t = 0; t < nT; t++) for (let s = 0; s < 3; s++) {
      const p = T[t * 3 + s], q = T[t * 3 + ((s + 1) % 3)], o = T[t * 3 + ((s + 2) % 3)]; const lo = Math.min(p, q), hi = Math.max(p, q); const key = lo * N + hi;
      let ei = emap.get(key); if (ei === undefined) { ei = ea.length; emap.set(key, ei); ea.push(lo); eb.push(hi); opp.push(o, -1); } else if (opp[ei * 2 + 1] < 0 && opp[ei * 2] !== o) opp[ei * 2 + 1] = o;
    }
    const dist = (a, b) => Math.hypot(R0[a * 3] - R0[b * 3], R0[a * 3 + 1] - R0[b * 3 + 1], R0[a * 3 + 2] - R0[b * 3 + 2]);
    const elen = ea.map((a, i) => dist(a, eb[i])); this.EA = Int32Array.from(ea); this.EB = Int32Array.from(eb); this.EL = Float32Array.from(elen);
    const ba = [], bb = [], bl = []; const border = new Uint8Array(N);
    for (let i = 0; i < ea.length; i++) { const o1 = opp[i * 2], o2 = opp[i * 2 + 1]; if (o2 < 0) { border[ea[i]] = border[eb[i]] = 1; continue; } if (o1 === o2) continue; ba.push(o1); bb.push(o2); bl.push(dist(o1, o2)); }
    this.BA = Int32Array.from(ba); this.BB = Int32Array.from(bb); this.BL = Float32Array.from(bl);
    const avgEdge = elen.length ? elen.reduce((a, x) => a + x, 0) / elen.length : 0.05; this.avgEdge = avgEdge;
    const spacing = elen.length ? Float32Array.from(elen).sort()[elen.length >> 1] : avgEdge; this.spacing = spacing;
    // pinned points
    const pinned = this.pinsFor(c, R0, border, avgEdge, N); this.pinIdx = Int32Array.from(pinned);
    const W = new Float32Array(N); for (let i = 0; i < N; i++) W[i] = area[i] > 0 ? 1 / (area[i] * w) : 0; for (const p of pinned) W[p] = 0; this.invM = W;
    // tethers: no point drifts further from its nearest pin than the cloth between them allows
    if (pinned.length && pinned.length < N) {
      const { dist: dd, src } = pathFromPins(N, ea, eb, elen, pinned); const slack = 1.01 + (1 - Math.max(0, Math.min(1, +c.stretch))) * 0.6; const ta = [], tl = [], tp = [];
      for (let i = 0; i < N; i++) if (W[i] > 0 && src[i] >= 0 && Number.isFinite(dd[i])) { tp.push(i); ta.push(src[i]); tl.push(dd[i] * slack); }
      this.TP = Int32Array.from(tp); this.TA = Int32Array.from(ta); this.TL = Float32Array.from(tl);
    } else { this.TP = new Int32Array(0); this.TA = new Int32Array(0); this.TL = new Float32Array(0); }
    // stiffness at the reference step
    this.cS = 10 ** (0.3 - 4.3 * Math.max(0, Math.min(1, +c.stretch))); this.cB = 10 ** (2.5 - 4.2 * Math.max(0, Math.min(1, +c.bend)));
    this.th = Math.max(0.002, +c.thickness || 0.006); this.rSelf = Math.max(this.th, 0.25 * avgEdge); this.weight = w;
    this.subs = Math.max(2, Math.round(Math.max(60, +c.steps || 600) / st.fps));
    // how it moves the pins: with its own keys and parents, or with another object
    const pinBy = c.pinTo && byId.has(c.pinTo) && c.pinTo !== this.id ? c.pinTo : null; this.pinBy = pinBy;
    this.pinsMove = pinned.length > 0 && (pinBy ? hasKeys(byId, pinBy) || this.env.moved.has(pinBy) : hasKeys(byId, this.id));
    this.pinBase = pinBy ? this.poseOf(pinBy, sim.start, new THREE.Matrix4()).invert() : W0.clone().invert();
    // what it lands on
    this.cols = this.env.colIds.map((id) => this.collider(id)).filter(Boolean);
    // working arrays
    this.P = R0.slice(); this.V = new Float32Array(N * 3); this.Q = new Float32Array(N * 3); this.DV = new Float32Array(N * 3); this.WS = new Float32Array(N);
    this.U = new Float32Array(N * 3); this.A = new Float32Array(N * 3); this.K = new Float32Array(N); this.local = new Float32Array(N * 3); this.PN = new Float32Array(N * 3);
    this.Pc = new Float32Array(N * 3); this.Ps = new Float32Array(N * 3); this.CN = new Float32Array(N * 3); this.CF = new Uint8Array(N);
    this.hashSize = 1 << Math.ceil(Math.log2(Math.max(64, N * 2))); this.hStart = new Int32Array(this.hashSize + 1); this.hEnt = new Int32Array(N); this.hCell = new Int32Array(N);
    this.noise = makeNoise(7); this.gust = makeNoise(13);
    this.frames = [R0.slice()]; this.snaps = new Map([[0, { P: R0.slice(), V: new Float32Array(N * 3) }]]); this.at = 0; this.upTo = 0;
    this.stride = Math.max(1, Math.min(16, Math.round(N / 2500))); this.keepFrames = Math.max(32, Math.floor(FRAME_BYTES / (N * 12)));
    this.ms += performance.now() - t0;
  }
  /** Which points hold still (or follow what they are pinned to). */
  pinsFor(c, R0, border, avgEdge, N) {
    const kind = c.pin || 'none'; if (kind === 'none') return [];
    if (kind === 'points') { const want = new Set((c.points || []).map(Number)); const out = []; for (let i = 0; i < N; i++) if (want.has(this.meshIdx[i])) out.push(i); return out; }
    if (kind === 'border') { const out = []; for (let i = 0; i < N; i++) if (border[i]) out.push(i); return out; }
    const P = (i) => _v.set(R0[i * 3], R0[i * 3 + 1], R0[i * 3 + 2]);
    let cx = 0, cy = 0, cz = 0; for (let i = 0; i < N; i++) { cx += R0[i * 3]; cy += R0[i * 3 + 1]; cz += R0[i * 3 + 2]; } cx /= N; cy /= N; cz /= N;
    const cov = [0, 0, 0, 0, 0, 0]; for (let i = 0; i < N; i++) { const x = R0[i * 3] - cx, y = R0[i * 3 + 1] - cy, z = R0[i * 3 + 2] - cz; cov[0] += x * x; cov[1] += x * y; cov[2] += x * z; cov[3] += y * y; cov[4] += y * z; cov[5] += z * z; }
    const [a1, a2] = principalAxes(cov); // the two directions the cloth spreads in
    let side = Math.abs(a1.y) <= Math.abs(a2.y) ? a1.clone() : a2.clone(); const other = side === a1 ? a2.clone() : a1.clone();
    if (side.x < -1e-6 || (Math.abs(side.x) <= 1e-6 && side.z < 0)) side.negate(); if (other.y < -1e-6 || (Math.abs(other.y) <= 1e-6 && other.z < 0)) other.negate();
    const tol = Math.max(1e-4, avgEdge * 0.6); const along = (dir) => { const v = new Float64Array(N); for (let i = 0; i < N; i++) v[i] = P(i).dot(dir); return v; };
    const extreme = (vals, max, set = null) => { let best = max ? -Infinity : Infinity; for (let i = 0; i < N; i++) if (!set || set.has(i)) best = max ? Math.max(best, vals[i]) : Math.min(best, vals[i]); const out = []; for (let i = 0; i < N; i++) if ((!set || set.has(i)) && Math.abs(vals[i] - best) <= tol) out.push(i); return out; };
    const one = (vals, max, set) => { let bi = -1; for (const i of set) if (bi < 0 || (max ? vals[i] > vals[bi] : vals[i] < vals[bi])) bi = i; return bi; };
    const ys = along(new THREE.Vector3(0, 1, 0)); const flat = Math.max(...ys) - Math.min(...ys) < avgEdge * 0.5;
    const top = () => (flat ? extreme(along(new THREE.Vector3(0, 0, -1)), true) : extreme(ys, true)); // lying flat: its far edge
    if (kind === 'top') return top();
    const sv = along(side);
    if (kind === 'left') return extreme(sv, false);
    if (kind === 'right') return extreme(sv, true);
    if (kind === 'top-corners') { const t = new Set(top()); if (!t.size) return []; return [...new Set([one(sv, false, t), one(sv, true, t)])]; }
    if (kind === 'corners') { const ov = along(other); const all = new Set(Array.from({ length: N }, (_, i) => i)); const out = new Set(); for (const [s1, s2] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) { const v = new Float64Array(N); for (let i = 0; i < N; i++) v[i] = s1 * sv[i] + s2 * ov[i]; out.add(one(v, true, all)); } return [...out]; }
    if (kind === 'middle') { let bi = 0, bd = Infinity; for (let i = 0; i < N; i++) { const d = (R0[i * 3] - cx) ** 2 + (R0[i * 3 + 1] - cy) ** 2 + (R0[i * 3 + 2] - cz) ** 2; if (d < bd) { bd = d; bi = i; } } const out = []; for (let i = 0; i < N; i++) { const d = (R0[i * 3] - R0[bi * 3]) ** 2 + (R0[i * 3 + 1] - R0[bi * 3 + 1]) ** 2 + (R0[i * 3 + 2] - R0[bi * 3 + 2]) ** 2; if (d <= (avgEdge * 1.05) ** 2) out.push(i); } return out; }
    return [];
  }
  /** Something it lands on: its shape in its own space (exact for boxes, balls, floors and landscapes; a distance field otherwise). */
  collider(id) {
    const vp = this.vp, { byId, sim } = this.env; const r = byId.get(id), o = vp.objects.get(id); if (!r || !o) return null;
    const parts = partsOf(o).map((p) => ({ geometry: p.mesh.geometry, matrix: p.rel })); if (!parts.length) return null;
    const W0 = this.poseOf(id, sim.start, new THREE.Matrix4()); const moving = hasKeys(byId, id) || this.env.moved.has(id);
    const kind = r.geometry?.kind; const plain = r.type === 'mesh' && !shownModifiers(r).length;
    const local = new THREE.Box3(); for (const p of parts) { if (!p.geometry.boundingBox) p.geometry.computeBoundingBox(); local.union(p.geometry.boundingBox.clone().applyMatrix4(p.matrix)); }
    let shape = null;
    if (plain && (kind === 'plane' || kind === 'circle')) shape = makeCollider(parts, 'flat');
    else if (plain && kind === 'box') shape = { type: 'box', min: local.min.clone(), max: local.max.clone() };
    else if (plain && kind === 'sphere') shape = makeCollider(parts, 'round');
    else {
      // a distance field over the part of it the cloth can reach (all of it when it moves)
      let region = local.clone();
      if (!moving) { const reach = this.reachBox(byId, sim.start); if (reach) { reach.applyMatrix4(W0.clone().invert()); region = region.intersect(reach); } }
      if (region.isEmpty()) return null;
      const cloth = this.restBox().applyMatrix4(this.W0).getSize(new THREE.Vector3()); const clothScale = Math.max(cloth.x, cloth.y, cloth.z, 0.1);
      const rs = region.getSize(new THREE.Vector3()); const scale = colScale(W0);
      const cell = Math.max(0.002 / scale, Math.min(Math.max(rs.x, rs.y, rs.z) / 64, clothScale / scale / 40));
      const key = JSON.stringify([shapeSig(vp, r), region.min.toArray().map((x) => +x.toFixed(3)), region.max.toArray().map((x) => +x.toFixed(3)), +cell.toFixed(5)]);
      const cache = (vp._clothSDF ||= new Map()); shape = cache.get(key);
      if (!shape) {
        const tri = surfaceTriangles(parts); const pad = cell * 3; const keep = new Float32Array(tri.n * 9), kn = new Float32Array(tri.n * 3); let n = 0; const rb = region.clone().expandByScalar(pad);
        for (let t = 0; t < tri.n; t++) { const p = tri.pos; const o9 = t * 9; if (Math.max(p[o9], p[o9 + 3], p[o9 + 6]) < rb.min.x || Math.min(p[o9], p[o9 + 3], p[o9 + 6]) > rb.max.x || Math.max(p[o9 + 1], p[o9 + 4], p[o9 + 7]) < rb.min.y || Math.min(p[o9 + 1], p[o9 + 4], p[o9 + 7]) > rb.max.y || Math.max(p[o9 + 2], p[o9 + 5], p[o9 + 8]) < rb.min.z || Math.min(p[o9 + 2], p[o9 + 5], p[o9 + 8]) > rb.max.z) continue; keep.set(p.subarray(o9, o9 + 9), n * 9); kn.set(tri.nrm.subarray(t * 3, t * 3 + 3), n * 3); n++; }
        if (!n) return null;
        shape = buildSDF(keep, kn, n, region, cell); cache.set(key, shape); if (cache.size > 24) cache.delete(cache.keys().next().value);
      }
    }
    if (!shape) return null;
    const box = shape.type === 'sdf' ? new THREE.Box3(shape.min, shape.max) : shape.type === 'sphere' ? new THREE.Box3().setFromCenterAndSize(shape.c, _v.setScalar(shape.r * 2)) : shape.type === 'box' ? new THREE.Box3(shape.min, shape.max) : local.clone();
    if (shape.type === 'height') { box.min.y -= shape.depth; }
    return { id, shape, moving, W: W0.clone(), Wi: W0.clone().invert(), Wp: W0.clone(), s: colScale(W0), box };
  }
  get fps() { return this.env.st.fps; }
  /** The force fields where they are at time t (the same reading of their settings as particles use). */
  fieldsAt(t) {
    const { byId, fields } = this.env;
    return fields.map((r) => {
      const f = { ...(FIELD_KINDS[r.field?.kind]?.params || {}), ...(r.field || {}) }; const M = worldAt(byId, r.id, t, new THREE.Matrix4()); const e = M.elements;
      return { kind: f.kind || r.field?.kind, strength: +f.strength || 0, pull: +f.pull || 0, gust: +f.gust || 0, size: Math.max(0.05, +f.size || 1), change: +f.change || 0, radius: Math.max(0, +f.radius || 0),
        c: new THREE.Vector3(e[12], e[13], e[14]), z: new THREE.Vector3(e[8], e[9], e[10]).normalize(), y: new THREE.Vector3(e[4], e[5], e[6]).normalize() };
    });
  }
  /** For one frame: the air's speed at each point (wind, swirls), pulls (attract) and slowing (slow down). */
  airFor(t) {
    const F = this.fieldsAt(t); const N = this.N, P = this.P, U = this.U, A = this.A, K = this.K; U.fill(0); A.fill(0); K.fill(0); this.calm = !F.length; if (!F.length) return;
    for (let i = 0; i < N; i++) {
      const px = P[i * 3], py = P[i * 3 + 1], pz = P[i * 3 + 2]; let ux = 0, uy = 0, uz = 0, ax = 0, ay = 0, az = 0, k = 0;
      for (const f of F) {
        let dx = px - f.c.x, dy = py - f.c.y, dz = pz - f.c.z;
        if (f.kind === 'vortex') { const al = dx * f.y.x + dy * f.y.y + dz * f.y.z; dx -= f.y.x * al; dy -= f.y.y * al; dz -= f.y.z * al; }
        const d = Math.hypot(dx, dy, dz); const w = f.radius > 0 ? 1 - smooth01(f.radius * 0.6, f.radius, d) : 1; if (w <= 0) continue;
        if (f.kind === 'wind') {
          const sp = f.strength * (1 + f.gust * this.gust(px * 0.15, t * 0.6, pz * 0.15) * 1.5) * w; ux += f.z.x * sp; uy += f.z.y * sp; uz += f.z.z * sp;
          // the small eddies real wind carries along (about 0.7 m across, drifting with it): they make a flag ripple and a sheet billow
          const ed = Math.abs(f.strength) * w * (0.25 + f.gust); if (ed > 0) { const run = f.strength * t, q = 1 / 0.7, ex = (px - f.z.x * run) * q, ey = (py - f.z.y * run) * q, ez = (pz - f.z.z * run) * q, tt = t * 0.7;
            ux += this.noise(ex + 11.3, ey + tt, ez) * ed; uy += this.noise(ex + tt, ey + 41.7, ez + 5.2) * ed; uz += this.noise(ex + 3.1, ey + 7.9, ez + tt + 23.4) * ed; }
        }
        else if (f.kind === 'turbulence') { const q = 1 / f.size, tt = t * f.change, s = f.strength * w; ux += this.noise(px * q + 11.3, py * q + tt, pz * q) * s; uy += this.noise(px * q + tt, py * q + 41.7, pz * q + 5.2) * s; uz += this.noise(px * q + 3.1, py * q + 7.9, pz * q + tt + 23.4) * s; }
        else if (f.kind === 'vortex') { if (d > 1e-5) { const nx = dx / d, ny = dy / d, nz = dz / d; const s = f.strength * w; ux += (f.y.y * nz - f.y.z * ny) * s - nx * f.pull * s; uy += (f.y.z * nx - f.y.x * nz) * s - ny * f.pull * s; uz += (f.y.x * ny - f.y.y * nx) * s - nz * f.pull * s; } }
        else if (f.kind === 'attract') { if (d > 1e-4) { const s = (f.strength * w) / d; ax -= dx * s; ay -= dy * s; az -= dz * s; } }
        else if (f.kind === 'drag') k += f.strength * w;
      }
      U[i * 3] = ux; U[i * 3 + 1] = uy; U[i * 3 + 2] = uz; A[i * 3] = ax; A[i * 3 + 1] = ay; A[i * 3 + 2] = az; K[i] = k;
    }
  }
  /** Works one frame out (frame k to k + 1) in small steps. */
  stepFrame(k) {
    const { sim } = this.env; const fps = this.fps, S = this.subs; const t0 = sim.start + k / fps; const h = 1 / (fps * S);
    this.airFor(t0 + 0.5 / fps);
    for (let s = 0; s < S; s++) this.substep(h, t0 + (s + 1) * h, k * S + s);
  }
  substep(h, ts, gs) {
    const N = this.N, P = this.P, V = this.V, Q = this.Q, W = this.invM, c = this.env.c;
    // the air: drag on each triangle by how it faces the air going past it (a flat sheet floats, an edge cuts through)
    const air = Math.max(0, +c.air || 0);
    if (air > 0) {
      const T = this.T, DV = this.DV, WS = this.WS, U = this.U, nT = T.length / 3; DV.fill(0); WS.fill(0);
      const kn0 = 0.5 * RHO * 1.0 * air / this.weight, kt0 = 0.5 * RHO * 0.04 * air / this.weight;
      for (let t = 0; t < nT; t++) {
        const a = T[t * 3] * 3, b = T[t * 3 + 1] * 3, cc = T[t * 3 + 2] * 3;
        const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[cc] - P[a], vy = P[cc + 1] - P[a + 1], vz = P[cc + 2] - P[a + 2];
        let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const len = Math.hypot(nx, ny, nz); if (len < 1e-14) continue; nx /= len; ny /= len; nz /= len; const A = len * 0.5;
        const rx = (U[a] + U[b] + U[cc] - V[a] - V[b] - V[cc]) / 3, ry = (U[a + 1] + U[b + 1] + U[cc + 1] - V[a + 1] - V[b + 1] - V[cc + 1]) / 3, rz = (U[a + 2] + U[b + 2] + U[cc + 2] - V[a + 2] - V[b + 2] - V[cc + 2]) / 3;
        const vn = rx * nx + ry * ny + rz * nz; const fn = vn * (1 - Math.exp(-kn0 * Math.abs(vn) * h));
        const tx = rx - vn * nx, ty = ry - vn * ny, tz = rz - vn * nz; const ft = 1 - Math.exp(-kt0 * Math.hypot(tx, ty, tz) * h);
        const dx = (nx * fn + tx * ft) * A, dy = (ny * fn + ty * ft) * A, dz = (nz * fn + tz * ft) * A;
        DV[a] += dx; DV[a + 1] += dy; DV[a + 2] += dz; DV[b] += dx; DV[b + 1] += dy; DV[b + 2] += dz; DV[cc] += dx; DV[cc + 1] += dy; DV[cc + 2] += dz; WS[a / 3] += A; WS[b / 3] += A; WS[cc / 3] += A;
      }
      for (let i = 0; i < N; i++) { const ws = WS[i]; if (ws > 0 && W[i] > 0) { V[i * 3] += DV[i * 3] / ws; V[i * 3 + 1] += DV[i * 3 + 1] / ws; V[i * 3 + 2] += DV[i * 3 + 2] / ws; } }
    }
    // gravity, pulls, slowing; then move
    const gh = Math.max(0, +this.env.sim.gravity || 0) * h; const damp = Math.exp(-0.05 * h); const A = this.A, K = this.K, calm = this.calm;
    for (let i = 0; i < N; i++) {
      const o = i * 3; Q[o] = P[o]; Q[o + 1] = P[o + 1]; Q[o + 2] = P[o + 2]; if (W[i] === 0) continue;
      let vx = V[o], vy = V[o + 1] - gh, vz = V[o + 2];
      if (!calm) { vx += A[o] * h; vy += A[o + 1] * h; vz += A[o + 2] * h; if (K[i] > 0) { const f = Math.exp(-K[i] * h); vx *= f; vy *= f; vz *= f; } }
      vx *= damp; vy *= damp; vz *= damp; V[o] = vx; V[o + 1] = vy; V[o + 2] = vz;
      P[o] += vx * h; P[o + 1] += vy * h; P[o + 2] += vz * h;
    }
    // pinned points: where what holds them is now
    if (this.pinsMove) {
      const M = (this.pinBy ? this.poseOf(this.pinBy, ts, _m) : worldAt(this.env.byId, this.id, ts, _m)).multiply(this.pinBase); const e = M.elements; const R0 = this.R0;
      for (const p of this.pinIdx) { const o = p * 3, x = R0[o], y = R0[o + 1], z = R0[o + 2]; P[o] = e[0] * x + e[4] * y + e[8] * z + e[12]; P[o + 1] = e[1] * x + e[5] * y + e[9] * z + e[13]; P[o + 2] = e[2] * x + e[6] * y + e[10] * z + e[14]; }
    }
    // stretch and bend (each pulled toward its length, softer for softer cloth), always in the same order: changing it from
    // step to step makes points jitter where the cloth is squeezed (around a table's corner)
    const r2 = (H0 / h) ** 2; const kS = 1 / (1 + this.cS * r2), kB = 1 / (1 + this.cB * r2);
    this.solve(this.EA, this.EB, this.EL, kS); this.solve(this.BA, this.BB, this.BL, kB);
    // tethers
    const TP = this.TP, TA = this.TA, TL = this.TL;
    for (let k = 0; k < TP.length; k++) { const i = TP[k] * 3, a = TA[k] * 3; const dx = P[i] - P[a], dy = P[i + 1] - P[a + 1], dz = P[i + 2] - P[a + 2]; const d = Math.hypot(dx, dy, dz); const L = TL[k]; if (d > L && d > 1e-12) { const f = (d - L) / d; P[i] -= dx * f; P[i + 1] -= dy * f; P[i + 2] -= dz * f; } }
    // collisions
    // where it meets itself (every step: skipping some makes it shiver), then collisions, which have the last word
    const self = !!c.self, Ps = this.Ps; if (self) { Ps.set(P); this.selfCollide(); }
    const Pc = this.Pc; Pc.set(P); this.collide(h, ts);
    // speeds from where the points went; being pushed out of something stops a point going in, it does not throw it out
    const ih = 1 / h; for (let o = 0; o < N * 3; o++) V[o] = (P[o] - Q[o]) * ih;
    const CF = this.CF, CN = this.CN;
    for (let i = 0; i < N; i++) {
      if (!CF[i]) continue; const o = i * 3; const nx = CN[o], ny = CN[o + 1], nz = CN[o + 2];
      const vn = V[o] * nx + V[o + 1] * ny + V[o + 2] * nz; const before = Math.max(0, ((Pc[o] - Q[o]) * nx + (Pc[o + 1] - Q[o + 1]) * ny + (Pc[o + 2] - Q[o + 2]) * nz) * ih);
      if (vn > before) { const x = vn - before; V[o] -= nx * x; V[o + 1] -= ny * x; V[o + 2] -= nz * x; }
    }
    // the fibres rub on each other: neighbours' speeds are drawn together a little, so the cloth settles (it falls no slower)
    const kd = Math.min(0.5, 100 * Math.max(0, Math.min(1, +c.damping || 0)) * h);
    if (kd > 0) { const EA = this.EA, EB = this.EB; for (let e = 0; e < EA.length; e++) { const a = EA[e], b = EB[e]; const wa = W[a], wb = W[b], ws = wa + wb; if (ws === 0) continue; const ao = a * 3, bo = b * 3, f = kd / ws; for (let q = 0; q < 3; q++) { const dv = V[bo + q] - V[ao + q]; V[ao + q] += dv * f * wa; V[bo + q] -= dv * f * wb; } } }
    if (self) for (let i = 0; i < N; i++) { // the same for points pushed apart where the cloth meets itself
      const o = i * 3; let nx = Pc[o] - Ps[o], ny = Pc[o + 1] - Ps[o + 1], nz = Pc[o + 2] - Ps[o + 2]; const l = Math.hypot(nx, ny, nz); if (l < 1e-9) continue; nx /= l; ny /= l; nz /= l;
      const vn = V[o] * nx + V[o + 1] * ny + V[o + 2] * nz; const before = Math.max(0, ((Ps[o] - Q[o]) * nx + (Ps[o + 1] - Q[o + 1]) * ny + (Ps[o + 2] - Q[o + 2]) * nz) * ih);
      if (vn > before) { const x = vn - before; V[o] -= nx * x; V[o + 1] -= ny * x; V[o + 2] -= nz * x; }
    }
  }
  solve(EA, EB, EL, k) {
    const P = this.P, W = this.invM; const n = EA.length;
    for (let e = 0; e < n; e++) {
      const a = EA[e], b = EB[e]; const wa = W[a], wb = W[b], ws = wa + wb; if (ws === 0) continue;
      const ao = a * 3, bo = b * 3; const dx = P[bo] - P[ao], dy = P[bo + 1] - P[ao + 1], dz = P[bo + 2] - P[ao + 2]; const d = Math.sqrt(dx * dx + dy * dy + dz * dz); if (d < 1e-12) continue;
      const f = (k * (d - EL[e])) / (ws * d); const fa = f * wa, fb = f * wb;
      P[ao] += dx * fa; P[ao + 1] += dy * fa; P[ao + 2] += dz * fa; P[bo] -= dx * fb; P[bo + 1] -= dy * fb; P[bo + 2] -= dz * fb;
    }
  }
  /**
   * Is a point (world) inside something it lands on, or within the cloth's thickness of it? Writes where it should be
   * instead (world) and the way out there to out[0..5] and returns how far that is inside (0: clear). near[0] is set
   * when the point is close (it may touch soon).
   */
  probe(col, px, py, pz, th, out, near) {
    const e = col.Wi.elements; const x = e[0] * px + e[4] * py + e[8] * pz + e[12], y = e[1] * px + e[5] * py + e[9] * pz + e[13], z = e[2] * px + e[6] * py + e[10] * pz + e[14];
    const tl = th / col.s; const b = col.box; if (x < b.min.x - tl || y < b.min.y - tl || z < b.min.z - tl || x > b.max.x + tl || y > b.max.y + tl || z > b.max.z + tl) return 0;
    const s = col.shape; let d, nx, ny, nz; const q = this._q;
    if (s.type === 'sdf') { if (!sampleSDF(s, x, y, z, q)) return 0; d = q[0]; nx = q[1]; ny = q[2]; nz = q[3]; }
    else if (s.type === 'box') {
      const cx = (s.min.x + s.max.x) / 2, cy = (s.min.y + s.max.y) / 2, cz = (s.min.z + s.max.z) / 2; const ex = (s.max.x - s.min.x) / 2, ey = (s.max.y - s.min.y) / 2, ez = (s.max.z - s.min.z) / 2;
      const ox = x - cx, oy = y - cy, oz = z - cz; const qx = Math.abs(ox) - ex, qy = Math.abs(oy) - ey, qz = Math.abs(oz) - ez;
      if (qx > 0 || qy > 0 || qz > 0) {
        const mx = Math.max(qx, 0), my = Math.max(qy, 0), mz = Math.max(qz, 0); d = Math.hypot(mx, my, mz); nx = (Math.sign(ox) * mx) / d; ny = (Math.sign(oy) * my) / d; nz = (Math.sign(oz) * mz) / d;
      } else { d = Math.max(qx, qy, qz); nx = ny = nz = 0; if (d === qy) ny = Math.sign(oy) || 1; else if (d === qx) nx = Math.sign(ox) || 1; else nz = Math.sign(oz) || 1; }
    } else if (s.type === 'sphere') { const dx = x - s.c.x, dy = y - s.c.y, dz = z - s.c.z; const l = Math.hypot(dx, dy, dz); d = l - s.r; if (l > 1e-9) { nx = dx / l; ny = dy / l; nz = dz / l; } else { nx = 0; ny = 1; nz = 0; } }
    else { const hh = heightAt(s, x, z); if (!hh || y > hh.y + tl * 4 || y < hh.y - s.depth) return 0; const l = Math.hypot(hh.dx, 1, hh.dz); nx = -hh.dx / l; ny = 1 / l; nz = -hh.dz / l; d = (y - hh.y) * ny; }
    if (near && d < tl + this.avgEdge / col.s) near[0] = 1;
    if (!(d < tl)) return 0;
    const push = tl - d; const lx = x + nx * push, ly = y + ny * push, lz = z + nz * push; const w = col.W.elements;
    out[0] = w[0] * lx + w[4] * ly + w[8] * lz + w[12]; out[1] = w[1] * lx + w[5] * ly + w[9] * lz + w[13]; out[2] = w[2] * lx + w[6] * ly + w[10] * lz + w[14];
    let gx = w[0] * nx + w[4] * ny + w[8] * nz, gy = w[1] * nx + w[5] * ny + w[9] * nz, gz = w[2] * nx + w[6] * ny + w[10] * nz; const gl = Math.hypot(gx, gy, gz) || 1; // (fine for even scales)
    out[3] = gx / gl; out[4] = gy / gl; out[5] = gz / gl; out[6] = lx; out[7] = ly; out[8] = lz;
    return push * col.s;
  }
  /** Out of the ground and the objects it touches, holding or sliding by its friction. */
  collide(h, ts) {
    const N = this.N, P = this.P, Q = this.Q, W = this.invM, c = this.env.c, th = this.th; const mk = Math.max(0, Math.min(1.5, +c.friction || 0)), ms = mk * 1.3;
    const cols = this.cols; const out = this._out ||= new Float64Array(9); this._q ||= new Float64Array(4); const near = this._near ||= new Uint8Array(N); const nf = [0];
    for (const col of cols) if (col.moving) { col.Wp.copy(col.W); this.poseOf(col.id, ts, col.W); col.Wi.copy(col.W).invert(); col.s = colScale(col.W); }
    const ground = c.ground !== false;
    const friction = (o, nx, ny, nz, depth, cdx, cdy, cdz) => {
      const rx = P[o] - Q[o] - cdx, ry = P[o + 1] - Q[o + 1] - cdy, rz = P[o + 2] - Q[o + 2] - cdz; const rn = rx * nx + ry * ny + rz * nz;
      const tx = rx - rn * nx, ty = ry - rn * ny, tz = rz - rn * nz; const tl = Math.hypot(tx, ty, tz); if (tl < 1e-14) return;
      const f = tl < ms * depth ? 1 : Math.min(1, (mk * depth) / tl); P[o] -= tx * f; P[o + 1] -= ty * f; P[o + 2] -= tz * f;
    };
    const CF = this.CF, CN = this.CN; near.fill(0); CF.fill(0);
    for (let i = 0; i < N; i++) {
      if (W[i] === 0) continue; const o = i * 3;
      if (ground && P[o + 1] < th) { const depth = th - P[o + 1]; P[o + 1] = th; friction(o, 0, 1, 0, depth, 0, 0, 0); CF[i] = 1; CN[o] = 0; CN[o + 1] = 1; CN[o + 2] = 0; }
      nf[0] = 0;
      for (let ci = 0; ci < cols.length; ci++) {
        const col = cols[ci]; const px = P[o], py = P[o + 1], pz = P[o + 2];
        if (!this.probe(col, px, py, pz, th, out, nf)) continue;
        const depth = Math.hypot(out[0] - px, out[1] - py, out[2] - pz); P[o] = out[0]; P[o + 1] = out[1]; P[o + 2] = out[2];
        let cdx = 0, cdy = 0, cdz = 0;
        if (col.moving) { const q = col.Wp.elements, lx = out[6], ly = out[7], lz = out[8]; cdx = out[0] - (q[0] * lx + q[4] * ly + q[8] * lz + q[12]); cdy = out[1] - (q[1] * lx + q[5] * ly + q[9] * lz + q[13]); cdz = out[2] - (q[2] * lx + q[6] * ly + q[10] * lz + q[14]); }
        friction(o, out[3], out[4], out[5], depth, cdx, cdy, cdz); CF[i] = 1; CN[o] = out[3]; CN[o + 1] = out[4]; CN[o + 2] = out[5];
      }
      near[i] = nf[0];
    }
  }
  /** Points of the cloth that come too close (but were not close to begin with) push apart. */
  selfCollide() {
    const N = this.N, P = this.P, W = this.invM, R0 = this.R0; const r = this.rSelf, d2min = 4 * r * r, rest2 = d2min * 2.25, inv = 1 / (2 * r);
    const size = this.hashSize, mask = size - 1, start = this.hStart, ent = this.hEnt, cellOf = this.hCell;
    const hash = (x, y, z) => (Math.imul(x, 92837111) ^ Math.imul(y, 689287499) ^ Math.imul(z, 283923481)) & mask;
    start.fill(0);
    for (let i = 0; i < N; i++) { const h = hash(Math.floor(P[i * 3] * inv), Math.floor(P[i * 3 + 1] * inv), Math.floor(P[i * 3 + 2] * inv)); cellOf[i] = h; start[h + 1]++; }
    for (let k = 0; k < size; k++) start[k + 1] += start[k];
    const fill = start.slice(0, size); for (let i = 0; i < N; i++) ent[fill[cellOf[i]]++] = i;
    for (let i = 0; i < N; i++) {
      const wi = W[i]; const cx = Math.floor(P[i * 3] * inv), cy = Math.floor(P[i * 3 + 1] * inv), cz = Math.floor(P[i * 3 + 2] * inv);
      for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const h = hash(cx + dx, cy + dy, cz + dz);
        for (let e = start[h], end = start[h + 1]; e < end; e++) {
          const j = ent[e]; if (j <= i) continue; const wj = W[j], ws = wi + wj; if (ws === 0) continue;
          const ox = P[j * 3] - P[i * 3], oy = P[j * 3 + 1] - P[i * 3 + 1], oz = P[j * 3 + 2] - P[i * 3 + 2]; const dd = ox * ox + oy * oy + oz * oz; if (dd >= d2min || dd < 1e-20) continue;
          const rx = R0[j * 3] - R0[i * 3], ry = R0[j * 3 + 1] - R0[i * 3 + 1], rz = R0[j * 3 + 2] - R0[i * 3 + 2]; if (rx * rx + ry * ry + rz * rz < rest2) continue;
          const d = Math.sqrt(dd); const f = (2 * r - d) / d / ws;
          P[i * 3] -= ox * f * wi; P[i * 3 + 1] -= oy * f * wi; P[i * 3 + 2] -= oz * f * wi; P[j * 3] += ox * f * wj; P[j * 3 + 1] += oy * f * wj; P[j * 3 + 2] += oz * f * wj;
        }
      }
    }
  }
  /**
   * The cloth as it is now, to be shown. Its points stay off what it lies on, but a straight edge between two of them can
   * still cut across a corner (a table's edge would show through the cloth). The shown shape lifts those edges clear, each
   * end along its own way out (a point lying on the top goes up, not sideways); the working cloth is not changed.
   */
  framed() {
    const F = this.P.slice(); const cols = this.cols; if (!cols.length) return F;
    const N = this.N, P = this.P, near = this._near, CF = this.CF, CN = this.CN, W = this.invM, th = this.th, out = this._out, EA = this.EA, EB = this.EB; if (!near || !out) return F;
    const lift = (this._lift ||= new Float32Array(N)), dir = (this._dir ||= new Float32Array(N * 3)), has = (this._hasDir ||= new Uint8Array(N)); lift.fill(0); has.fill(0);
    const T = [0.25, 0.5, 0.75], hi = this.spacing * 1.5;
    const way = (i, ci) => { // which way a point goes out: the way it was pushed, or away from the nearest surface
      if (has[i]) return true; const o = i * 3;
      if (CF[i]) { dir[o] = CN[o]; dir[o + 1] = CN[o + 1]; dir[o + 2] = CN[o + 2]; has[i] = 1; return true; }
      if (!this.probe(cols[ci], P[o], P[o + 1], P[o + 2], th + hi, out, null)) return false; dir[o] = out[3]; dir[o + 1] = out[4]; dir[o + 2] = out[5]; has[i] = 1; return true;
    };
    const inside = (ao, bo, la, lb, ci) => { // does the edge, its ends moved out by la and lb, still cut into collider ci?
      const ax = P[ao] + dir[ao] * la, ay = P[ao + 1] + dir[ao + 1] * la, az = P[ao + 2] + dir[ao + 2] * la, bx = P[bo] + dir[bo] * lb, by = P[bo + 1] + dir[bo + 1] * lb, bz = P[bo + 2] + dir[bo + 2] * lb;
      for (const t of T) if (this.probe(cols[ci], ax + (bx - ax) * t, ay + (by - ay) * t, az + (bz - az) * t, th * 0.75, out, null)) return true;
      return false;
    };
    for (let e = 0; e < EA.length; e++) {
      const a = EA[e], b = EB[e]; if (!near[a] && !near[b]) continue; const ua = W[a] > 0, ub = W[b] > 0; if (!ua && !ub) continue;
      const ao = a * 3, bo = b * 3;
      for (let ci = 0; ci < cols.length; ci++) {
        if (!(way(a, ci) && way(b, ci))) continue;
        if (!inside(ao, bo, 0, 0, ci)) continue;
        // the smallest lift (the same for both ends; a pinned end stays) that takes the edge clear
        let lo = 0, up = hi; if (!inside(ao, bo, ua ? up : 0, ub ? up : 0, ci)) { for (let k = 0; k < 7; k++) { const m = (lo + up) / 2; if (inside(ao, bo, ua ? m : 0, ub ? m : 0, ci)) lo = m; else up = m; } }
        if (ua && up > lift[a]) lift[a] = up; if (ub && up > lift[b]) lift[b] = up;
      }
    }
    // a corner can also poke through the middle of a triangle (where three faces of a box meet)
    const TT = this.T, S3 = [[1 / 3, 1 / 3, 1 / 3], [0.6, 0.2, 0.2], [0.2, 0.6, 0.2], [0.2, 0.2, 0.6]];
    const poke = (ao, bo, co, l, ci) => {
      for (const [wa, wb, wc] of S3) {
        let x = 0, y = 0, z = 0; for (const [o, w] of [[ao, wa], [bo, wb], [co, wc]]) { const m = lift[o / 3] > l ? lift[o / 3] : l; x += (P[o] + dir[o] * m) * w; y += (P[o + 1] + dir[o + 1] * m) * w; z += (P[o + 2] + dir[o + 2] * m) * w; }
        if (this.probe(cols[ci], x, y, z, th * 0.75, out, null)) return true;
      }
      return false;
    };
    for (let t = 0; t < TT.length; t += 3) {
      const a = TT[t], b = TT[t + 1], c = TT[t + 2]; if (!near[a] && !near[b] && !near[c]) continue; if (!(W[a] > 0 && W[b] > 0 && W[c] > 0)) continue;
      for (let ci = 0; ci < cols.length; ci++) {
        if (!(way(a, ci) && way(b, ci) && way(c, ci))) continue; if (!poke(a * 3, b * 3, c * 3, 0, ci)) continue;
        let lo = 0, up = hi; if (!poke(a * 3, b * 3, c * 3, up, ci)) { for (let k = 0; k < 7; k++) { const m = (lo + up) / 2; if (poke(a * 3, b * 3, c * 3, m, ci)) lo = m; else up = m; } }
        if (up > lift[a]) lift[a] = up; if (up > lift[b]) lift[b] = up; if (up > lift[c]) lift[c] = up;
      }
    }
    // the points next to lifted ones come up part of the way, so the cloth rounds over an edge instead of forming a ridge
    const L2 = (this._lift2 ||= new Float32Array(N)); L2.set(lift);
    for (let pass = 0; pass < 2; pass++) {
      for (let e = 0; e < EA.length; e++) {
        const a = EA[e], b = EB[e]; const la = lift[a] * 0.5, lb = lift[b] * 0.5;
        if (lb > L2[a] && W[a] > 0 && (has[a] || CF[a])) { if (!has[a]) { const o = a * 3; dir[o] = CN[o]; dir[o + 1] = CN[o + 1]; dir[o + 2] = CN[o + 2]; has[a] = 1; } L2[a] = lb; }
        if (la > L2[b] && W[b] > 0 && (has[b] || CF[b])) { if (!has[b]) { const o = b * 3; dir[o] = CN[o]; dir[o + 1] = CN[o + 1]; dir[o + 2] = CN[o + 2]; has[b] = 1; } L2[b] = la; }
      }
      lift.set(L2);
    }
    for (let i = 0; i < N; i++) { const l = lift[i]; if (l > 0) { const o = i * 3; F[o] += dir[o] * l; F[o + 1] += dir[o + 1] * l; F[o + 2] += dir[o + 2] * l; } }
    return F;
  }
  /** Works the cloth out up to frame n (from the nearest saved step). Stops early after `budget` ms: false then. */
  stepTo(n, budget = Infinity) {
    n = Math.min(n, MAX_FRAMES); if (this.frames[n]) return true;
    const t0 = performance.now();
    if (!(this.at >= 0 && this.at <= n && this.P)) { let best = 0; for (const k of this.snaps.keys()) if (k <= n && k > best) best = k; const s = this.snaps.get(best); this.P.set(s.P); this.V.set(s.V); this.at = best; }
    else { // going on from here, unless a saved step is closer
      let best = this.at; for (const k of this.snaps.keys()) if (k <= n && k > best) best = k; if (best > this.at) { const s = this.snaps.get(best); this.P.set(s.P); this.V.set(s.V); this.at = best; }
    }
    while (this.at < n) {
      this.stepFrame(this.at); this.at++;
      const keep = this.frames.filter(Boolean).length < this.keepFrames; if (keep || this.at % this.stride === 0) this.frames[this.at] = this.framed();
      if (this.at % this.stride === 0 && !this.snaps.has(this.at)) this.snaps.set(this.at, { P: this.P.slice(), V: this.V.slice() });
      this.upTo = Math.max(this.upTo, this.at);
      if (performance.now() - t0 > budget && this.at < n) { this.ms += performance.now() - t0; return false; }
    }
    this.ms += performance.now() - t0;
    if (!this.frames[n]) this.frames[n] = this.framed();
    return true;
  }
  /** Shows the cloth as it is at time t. With a budget (ms), a far jump shows the furthest frame worked out so far and goes on in the background. */
  apply(t, budget = Infinity) {
    const vp = this.vp; const o = vp.objects.get(this.id); if (!o?.isMesh || o.isSkinnedMesh) return;
    if (o !== this.obj) this.bind(o);
    if (o.geometry !== this.geo) return; // Edit mode shows a live shape of its own while points move
    if (vp.tool?.holds?.(this.id)) return; // Sculpt mode shows its own shape
    if (vp.tool?.editing?.(this.id)) { this.showRest(); return; } // Edit mode: the shape as it is, under the points being edited
    const { sim } = this.env;
    if (this.error || t < sim.start - 1e-9) { this.showRest(); return; }
    try { if (!this.built) this.build(); } catch (e) { console.error('Cloth', e); this.error = e.message; this.showRest(); return; }
    const x = Math.max(0, (t - sim.start) * this.fps); let k = Math.floor(x + 1e-6); let f = x - k; if (f < 1e-6) f = 0; k = Math.min(k, MAX_FRAMES - 1);
    let done = true; try { done = this.stepTo(f > 0 ? k + 1 : k, budget); } catch (e) { console.error('Cloth', e); this.error = e.message; this.showRest(); return; }
    let A = this.frames[k], B = f > 0 ? this.frames[k + 1] : null;
    if (!done || !A) { let j = Math.min(k, this.upTo); while (j > 0 && !this.frames[j]) j--; A = this.frames[j]; B = null; f = 0; this.later(); }
    this.show(A, B, f);
  }
  /** Goes on working in the background, a little at a time, then shows the frame that was asked for. */
  later() {
    if (this.timer) return;
    this.timer = setTimeout(() => { this.timer = null; const vp = this.vp; if (vp.cloths?.get(this.id) !== this) return; this.apply(vp.time || 0, 60); vp.request(); vp.opts.onCloth?.(this.id); }, 0);
  }
  /** Writes positions (world, from frame A, blended toward B) into the shape as it is drawn, in its own space. */
  show(A, B, f) {
    const o = this.obj, g = o.geometry, N = this.N; o.updateWorldMatrix(true, false); _m.copy(o.matrixWorld).invert(); const e = _m.elements; const L = this.local, PN = this.PN;
    for (let i = 0; i < N; i++) {
      const j = i * 3; let x = A[j], y = A[j + 1], z = A[j + 2]; if (B) { x += (B[j] - x) * f; y += (B[j + 1] - y) * f; z += (B[j + 2] - z) * f; }
      L[j] = e[0] * x + e[4] * y + e[8] * z + e[12]; L[j + 1] = e[1] * x + e[5] * y + e[9] * z + e[13]; L[j + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
    }
    const T = this.T; PN.fill(0);
    for (let t = 0; t < T.length; t += 3) {
      const a = T[t] * 3, b = T[t + 1] * 3, c = T[t + 2] * 3; const ux = L[b] - L[a], uy = L[b + 1] - L[a + 1], uz = L[b + 2] - L[a + 2], vx = L[c] - L[a], vy = L[c + 1] - L[a + 1], vz = L[c + 2] - L[a + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; PN[a] += nx; PN[a + 1] += ny; PN[a + 2] += nz; PN[b] += nx; PN[b + 1] += ny; PN[b + 2] += nz; PN[c] += nx; PN[c + 1] += ny; PN[c + 2] += nz;
    }
    if (o.matrixWorld.determinant() < 0) for (let j = 0; j < PN.length; j++) PN[j] = -PN[j];
    for (let i = 0; i < N; i++) { const j = i * 3; const l = Math.hypot(PN[j], PN[j + 1], PN[j + 2]) || 1; PN[j] /= l; PN[j + 1] /= l; PN[j + 2] /= l; }
    const pos = g.attributes.position.array, nrm = g.attributes.normal?.array, ptOf = this.ptOf; const flat = this.env.rec.geometry?.shading === 'flat' && !g.index;
    for (let cI = 0; cI < ptOf.length; cI++) { const p = ptOf[cI] * 3, j = cI * 3; pos[j] = L[p]; pos[j + 1] = L[p + 1]; pos[j + 2] = L[p + 2]; if (nrm && !flat) { nrm[j] = PN[p]; nrm[j + 1] = PN[p + 1]; nrm[j + 2] = PN[p + 2]; } }
    if (flat && nrm) for (let j = 0; j + 8 < pos.length; j += 9) { const ux = pos[j + 3] - pos[j], uy = pos[j + 4] - pos[j + 1], uz = pos[j + 5] - pos[j + 2], vx = pos[j + 6] - pos[j], vy = pos[j + 7] - pos[j + 1], vz = pos[j + 8] - pos[j + 2]; let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l; for (let q = 0; q < 9; q += 3) { nrm[j + q] = nx; nrm[j + q + 1] = ny; nrm[j + q + 2] = nz; } }
    g.attributes.position.needsUpdate = true; if (g.attributes.normal) g.attributes.normal.needsUpdate = true; g.computeBoundingSphere(); g.computeBoundingBox(); this.shown = true;
    this.showDots(A, B, f);
  }
  /** Puts the shape back as it was drawn before the cloth moved it. */
  showRest() {
    this.hideDots(); if (!this.shown || !this.obj) return; const g = this.obj.geometry; if (REST.get(g) !== this.rest) { this.shown = false; return; }
    g.attributes.position.array.set(this.rest.pos); g.attributes.position.needsUpdate = true; if (this.rest.nrm && g.attributes.normal) { g.attributes.normal.array.set(this.rest.nrm); g.attributes.normal.needsUpdate = true; }
    g.computeBoundingSphere(); g.computeBoundingBox(); this.shown = false;
  }
  /** Orange dots on the pinned points while the cloth is selected (editor only). */
  showDots(A, B, f) {
    const vp = this.vp; const sel = vp.selected === this.id || vp.extraIds?.includes?.(this.id); const n = this.pinIdx?.length || 0;
    if (!sel || !n) { this.hideDots(); return; }
    if (!this.dots || this.dots.geometry.attributes.position.count !== n) {
      this.hideDots(); const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
      this.dots = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xff9a1f, size: 7, sizeAttenuation: false, depthTest: false, transparent: true })); this.dots.renderOrder = 999; this.dots.userData.helper = true; this.dots.frustumCulled = false; vp.helpers.add(this.dots);
    }
    const arr = this.dots.geometry.attributes.position.array;
    this.pinIdx.forEach((p, k) => { const j = p * 3; for (let q = 0; q < 3; q++) arr[k * 3 + q] = B ? A[j + q] + (B[j + q] - A[j + q]) * f : A[j + q]; });
    this.dots.geometry.attributes.position.needsUpdate = true; this.dots.visible = true;
  }
  hideDots() { if (this.dots) { this.dots.parent?.remove(this.dots); this.dots.geometry.dispose(); this.dots.material.dispose(); this.dots = null; } }
  dispose() { clearTimeout(this.timer); this.timer = null; this.showRest(); this.hideDots(); }
  /** The cloth's shape as shown now, in its own space: [index of the mesh point, x, y, z] for each point (for keeping that shape). */
  shapeNow() { if (!this.shown) return null; const out = []; for (let i = 0; i < this.N; i++) out.push([this.meshIdx[i], this.local[i * 3], this.local[i * 3 + 1], this.local[i * 3 + 2]]); return out; }
  /** How far it is worked out: { points, upTo (seconds on the timeline), ms, colliders, pins }. */
  info() { return { points: this.N || 0, upTo: this.env.sim.start + Math.max(0, this.upTo) / this.fps, ms: Math.round(this.ms), colliders: (this.cols || []).length, pins: this.pinIdx?.length || 0, error: this.error }; }
}
const colScale = (M) => { const e = M.elements; return (Math.hypot(e[0], e[1], e[2]) + Math.hypot(e[4], e[5], e[6]) + Math.hypot(e[8], e[9], e[10])) / 3 || 1; };

/* ------------------------------ The viewport's side ------------------------------ */
/** Keeps a simulation for every cloth in the scene (film scenes only), each shown as it is at the current time. */
export function syncCloth(vp) {
  const doc = vp.doc; vp.cloths ||= new Map();
  const recs = vp.opts.film && doc ? doc.objects.filter((r) => r.cloth && canBeCloth(r) && r.visible !== false) : [];
  const ids = new Set(recs.map((r) => r.id));
  for (const [id, sim] of vp.cloths) if (!ids.has(id) || vp.objects.get(id) !== sim.obj && !vp.objects.get(id)?.isMesh) { sim.dispose(); vp.cloths.delete(id); }
  if (!recs.length) return;
  const byId = new Map(doc.objects.map((r) => [r.id, r])); vp.content.updateMatrixWorld(true);
  for (const r of recs) {
    let sim = vp.cloths.get(r.id); if (!sim) vp.cloths.set(r.id, (sim = new ClothSim(vp, r.id)));
    try { sim.prepare({ doc, byId }); sim.apply(vp.time || 0, 150); } catch (e) { console.error('Cloth', e); sim.error = e.message; }
  }
}
/** Every cloth as it is at time t (budget: ms to spend before showing what is worked out so far). */
export function applyCloth(vp, t, budget = Infinity) {
  if (!vp.cloths?.size) return;
  for (const sim of vp.cloths.values()) { try { sim.apply(t, budget); } catch (e) { console.error('Cloth', e); sim.error = e.message; } }
}
/** Before a picture is made: every cloth worked out exactly for the current time. */
export function finishCloth(vp) { applyCloth(vp, vp.time || 0, Infinity); }
