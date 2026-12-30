// Editable polygon meshes: the data behind Edit mode, Sculpt mode and modifiers in Enterprise 3D.
// A mesh is { v: [[x, y, z], ...], f: [[i, j, k, ...], ...] }. Faces wind counter-clockwise seen from outside.
// No DOM and no app imports: Enterprise Engine games and the tests use this file too.
import * as THREE from 'three';

/* ============================== Small vector helpers ============================== */
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const norm = (a) => { const l = len(a); return l > 1e-12 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 0, 0]; };
const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const AX = { x: 0, y: 1, z: 2 };
export const vec = { sub, add, mul, dot, cross, len, norm, lerp };
const lerp2 = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

/* ============================== Topology ============================== */
const EK = 4194304; // 2^22: edge keys stay exact for meshes under four million points
export const ekey = (a, b) => (a < b ? a * EK + b : b * EK + a);
export const ekeyVerts = (k) => [Math.floor(k / EK), k % EK];
export const cloneMesh = (m) => { const o = { v: m.v.map((p) => p.slice()), f: m.f.map((f) => f.slice()) }; if (m.ed?.size) o.ed = new Map([...m.ed].map(([k, d]) => [k, { ...d }])); if (m.uv && m.fu) { o.uv = m.uv.map((q) => q.slice()); o.fu = m.fu.map((x) => (x ? x.slice() : null)); } return o; };

/* ---------- Texture coordinates (UVs) ----------
   m.uv: [[u, v]] UV points, and m.fu: for each face, the UV point at each of its corners (in the order of m.f).
   Optional: a shape without them is box-projected (one texture repeat per meter). Faces that share UV points are
   joined in the layout; where neighbors don't share, there is a seam. A face whose fu is null is box-projected. */
export const hasUV = (m) => !!(m?.uv && m.fu && m.fu.length === m.f.length && m.fu.every((x, i) => x && x.length === m.f[i].length));
/** The box projection shapes without UVs show: along the face's main axis, one repeat per meter. */
export function boxUVOf(p, n) {
  const a = Math.abs(n[0]) >= Math.abs(n[1]) && Math.abs(n[0]) >= Math.abs(n[2]) ? 0 : Math.abs(n[1]) >= Math.abs(n[2]) ? 1 : 2;
  return a === 0 ? [n[0] > 0 ? -p[2] : p[2], p[1]] : a === 1 ? [p[0], n[1] > 0 ? -p[2] : p[2]] : [n[2] > 0 ? p[0] : -p[0], p[1]];
}
/** Give faces UVs: cornerUV(face index, face) -> [[u, v] per corner]. Neighbors whose UVs agree all along their shared
 *  edge are joined in the layout; elsewhere there is a seam. The faces given are cut loose from the others' layout.
 *  Faces not given keep theirs (or get none, if the shape had none). */
export function setCornerUVs(m, cornerUV, faceList = null) {
  if (!m.uv || !m.fu) { m.uv = []; m.fu = m.f.map(() => null); }
  if (m.fu.length !== m.f.length) m.fu = m.f.map((_, i) => m.fu[i] || null);
  const faces = (faceList ? [...faceList] : [...m.f.keys()]).filter((fi) => m.f[fi]);
  const raw = new Map(), off = new Map(); let n = 0;
  for (const fi of faces) { const f = m.f[fi]; const cs = cornerUV(fi, f) || []; raw.set(fi, f.map((_, k) => { const q = cs[k] || [0, 0]; return [Number.isFinite(q[0]) ? q[0] : 0, Number.isFinite(q[1]) ? q[1] : 0]; })); off.set(fi, n); n += f.length; }
  const par = new Int32Array(n); for (let i = 0; i < n; i++) par[i] = i;
  const find = (x) => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; };
  const join = (x, y) => { x = find(x); y = find(y); if (x !== y) par[x] = y; };
  const eq = (p, q) => Math.abs(p[0] - q[0]) < 1e-6 && Math.abs(p[1] - q[1]) < 1e-6;
  const seen = new Map();
  for (const fi of faces) {
    const f = m.f[fi], L = f.length, rf = raw.get(fi);
    for (let k = 0; k < L; k++) {
      const a = f[k], k2 = (k + 1) % L; const key = ekey(a, f[k2]); const o = seen.get(key); if (!o) { seen.set(key, [fi, k]); continue; }
      const [gi, j] = o; const g = m.f[gi], Lg = g.length, rg = raw.get(gi); const ga = g[j] === a ? j : (j + 1) % Lg, gb = g[j] === a ? (j + 1) % Lg : j;
      if (eq(rf[k], rg[ga]) && eq(rf[k2], rg[gb])) { join(off.get(fi) + k, off.get(gi) + ga); join(off.get(fi) + k2, off.get(gi) + gb); }
    }
  }
  const pt = new Map();
  for (const fi of faces) { const o = off.get(fi); m.fu[fi] = raw.get(fi).map((q, k) => { const r = find(o + k); let j = pt.get(r); if (j === undefined) { j = m.uv.length; m.uv.push(q.slice()); pt.set(r, j); } return j; }); }
  return compactUV(m);
}
/** Drop UV points no face uses (and broken corner lists). */
export function compactUV(m) {
  if (!m.uv || !m.fu) return m;
  if (m.fu.length !== m.f.length) m.fu = m.f.map((_, i) => m.fu[i] || null);
  const map = new Int32Array(m.uv.length).fill(-1); const uv = [];
  m.fu = m.fu.map((fu, fi) => {
    const f = m.f[fi]; if (!fu || !f || fu.length !== f.length || fu.some((j) => !(j >= 0 && j < m.uv.length))) return null;
    return fu.map((j) => { if (map[j] < 0) { map[j] = uv.length; uv.push(m.uv[j]); } return map[j]; });
  });
  m.uv = uv; if (!m.fu.some(Boolean)) { delete m.uv; delete m.fu; }
  return m;
}
const TAU = Math.PI * 2;
const turn = (y, x) => { let a = Math.atan2(y, x) / TAU; if (a < 0) a += 1; return a >= 1 ? 0 : a; };
/** Around a seam: a face's corners stay together (0.95 and 0.02 become 0.95 and 1.02); corners on the axis (flags) take the others' middle. */
export function wrapCorners(us, onAxis = null, mode = 'avg') {
  const idx = us.map((_, k) => k).filter((k) => !onAxis?.[k]); let vals = idx.map((k) => us[k]);
  if (vals.length && Math.max(...vals) - Math.min(...vals) > 0.5) vals = vals.map((u) => (u < 0.5 ? u + 1 : u));
  const out = us.slice(); idx.forEach((k, j) => { out[k] = vals[j]; });
  if (onAxis) { const at = !vals.length ? 0.5 : mode === 'max' ? Math.max(...vals) : mode === 'min' ? Math.min(...vals) : vals.reduce((s, x) => s + x, 0) / vals.length; onAxis.forEach((a, k) => { if (a) out[k] = at; }); }
  return out;
}
const domAxis = (n) => (Math.abs(n[0]) >= Math.abs(n[1]) && Math.abs(n[0]) >= Math.abs(n[2]) ? 0 : Math.abs(n[1]) >= Math.abs(n[2]) ? 1 : 2);
/** UVs for the built-in shapes, laid out as their ready-made versions are (so making one editable keeps its texture in place). */
function primitiveUVs(kind, m, d) {
  const C = (x) => Math.max(-1, Math.min(1, x));
  const fns = {
    box: (f, n) => f.map((i) => { const [x, y, z] = m.v[i]; const a = domAxis(n); return a === 0 ? (n[0] > 0 ? [0.5 - z / d.D, 0.5 + y / d.H] : [0.5 + z / d.D, 0.5 + y / d.H]) : a === 1 ? (n[1] > 0 ? [0.5 + x / d.W, 0.5 - z / d.D] : [0.5 + x / d.W, 0.5 + z / d.D]) : n[2] > 0 ? [0.5 + x / d.W, 0.5 + y / d.H] : [0.5 - x / d.W, 0.5 + y / d.H]; }),
    plane: (f) => f.map((i) => [0.5 + m.v[i][0] / d.W, 0.5 - m.v[i][2] / d.D]),
    cylinder: (f, n) => {
      const c = Math.cos(d.rotY || 0), s = Math.sin(d.rotY || 0); const P = f.map((i) => { const [x, y, z] = m.v[i]; return [x * c - z * s, y, x * s + z * c]; }); // as it was before the ready-made shape was turned
      if (Math.abs(n[1]) > 0.999) { const r = Math.max(1e-9, ...P.map((q) => Math.hypot(q[0], q[2]))); return P.map(([x, , z]) => (n[1] > 0 ? [0.5 + (0.5 * z) / r, 0.5 + (0.5 * x) / r] : [0.5 + (0.5 * z) / r, 0.5 - (0.5 * x) / r])); }
      const ax = P.map((q) => Math.hypot(q[0], q[2]) < 1e-7); const k0 = ax.indexOf(true); const ym = P.reduce((t, q) => t + q[1], 0) / P.length;
      const us = wrapCorners(P.map((q) => turn(q[0], q[2])), ax, k0 >= 0 && P[k0][1] > ym ? 'max' : 'min'); return P.map((q, k) => [us[k], 0.5 + q[1] / d.H]);
    },
    sphere: (f) => { const us = wrapCorners(f.map((i) => turn(m.v[i][2], -m.v[i][0])), f.map((i) => Math.hypot(m.v[i][0], m.v[i][2]) < 1e-7 * d.R)); return f.map((i, k) => [us[k], 1 - Math.acos(C(m.v[i][1] / d.R)) / Math.PI]); },
    torus: (f) => { const us = wrapCorners(f.map((i) => turn(m.v[i][1], m.v[i][0]))); const vs = wrapCorners(f.map((i) => turn(m.v[i][2], Math.hypot(m.v[i][0], m.v[i][1]) - d.R))); return f.map((_, k) => [us[k], vs[k]]); },
    capsule: (f) => {
      const { R: r, L: length } = d; const cb = -length / 2, ct = length / 2; const total = Math.PI * r + length;
      const arc = (y) => (y <= cb ? r * Math.acos(C(-(y - cb) / r)) : y >= ct ? (r * Math.PI) / 2 + length + r * Math.asin(C((y - ct) / r)) : (r * Math.PI) / 2 + (y - cb));
      const us = wrapCorners(f.map((i) => turn(m.v[i][0], m.v[i][2])), f.map((i) => Math.hypot(m.v[i][0], m.v[i][2]) < 1e-7)); return f.map((i, k) => [us[k], arc(m.v[i][1]) / total]);
    },
    ico: (f) => { const us = wrapCorners(f.map((i) => (turn(m.v[i][2], -m.v[i][0]) + 0.5) % 1), f.map((i) => Math.hypot(m.v[i][0], m.v[i][2]) < 1e-7 * d.R)); return f.map((i, k) => [us[k], 0.5 + Math.atan2(m.v[i][1], Math.hypot(m.v[i][0], m.v[i][2])) / Math.PI]); },
    quadsphere: (f) => { // a cross of six squares, one per side of the cube it was blown up from
      const c = faceCenter(m, f); const a = domAxis(c); const sg = c[a] > 0 ? 1 : -1; const cell = { '0,1': [2, 1], '0,-1': [0, 1], '1,1': [1, 2], '1,-1': [1, 0], '2,1': [1, 1], '2,-1': [3, 1] }[a + ',' + sg];
      return f.map((i) => { const q = mul(m.v[i], 1 / Math.max(1e-9, Math.abs(m.v[i][a]))); const [x, y, z] = q; const uv = a === 0 ? (sg > 0 ? [0.5 - z / 2, 0.5 + y / 2] : [0.5 + z / 2, 0.5 + y / 2]) : a === 1 ? (sg > 0 ? [0.5 + x / 2, 0.5 - z / 2] : [0.5 + x / 2, 0.5 + z / 2]) : sg > 0 ? [0.5 + x / 2, 0.5 + y / 2] : [0.5 - x / 2, 0.5 + y / 2]; return [(cell[0] + uv[0]) / 4, 0.125 + (cell[1] + uv[1]) / 4]; });
    },
  };
  const fn = fns[kind]; if (!fn) return m;
  return setCornerUVs(m, (fi, f) => fn(f, faceNormal(m, f)));
}

/* ---------- Per-edge settings: creases (how sharp smoothing keeps an edge) and hard or soft shading ----------
   m.ed: Map(edge key -> { c: crease 0..1 (1 = always sharp), h: 1 hard | -1 soft | 0 }). Optional; most meshes have none. */
export function edgeInfo(m, k) { return m.ed?.get(k) || null; }
/** Change the settings of some edges: patch { c } and/or { h }. Settings that end up empty are dropped. */
export function setEdgeInfo(m, keys, patch) {
  if (!m.ed) m.ed = new Map();
  for (const k of keys) { const d = { c: 0, h: 0, ...(m.ed.get(k) || {}), ...patch }; if (d.c > 0 || d.h) m.ed.set(k, d); else m.ed.delete(k); }
  if (!m.ed.size) delete m.ed;
}
/** Renumber edge settings after points move to new numbers: map(old point) -> new point (-1 or undefined = gone). */
export function remapEdgeInfo(m, map) {
  if (!m.ed?.size) return;
  const get = typeof map === 'function' ? map : (i) => map[i]; const out = new Map();
  for (const [k, d] of m.ed) { const [a, b] = ekeyVerts(k); const na = get(a), nb = get(b); if (na == null || nb == null || na < 0 || nb < 0 || na === nb) continue; const nk = ekey(na, nb); const was = out.get(nk); out.set(nk, was ? { c: Math.max(was.c || 0, d.c || 0), h: was.h || d.h || 0 } : d); }
  if (out.size) m.ed = out; else delete m.ed;
}
/** An edge a-b was split at point mid: both halves keep its settings. */
export function splitEdgeInfo(m, a, b, mid) { const d = m.ed?.get(ekey(a, b)); if (!d) return; m.ed.set(ekey(a, mid), { ...d }); m.ed.set(ekey(mid, b), { ...d }); m.ed.delete(ekey(a, b)); }

/** Map edge key -> { a, b, faces: [face index] }. */
export function edgeMap(m) {
  const map = new Map();
  for (let fi = 0; fi < m.f.length; fi++) {
    const f = m.f[fi];
    for (let i = 0; i < f.length; i++) {
      const a = f[i], b = f[(i + 1) % f.length]; const k = ekey(a, b);
      let e = map.get(k); if (!e) map.set(k, (e = { a: Math.min(a, b), b: Math.max(a, b), faces: [] }));
      e.faces.push(fi);
    }
  }
  return map;
}
/** For each point, the faces that use it. */
export function vertexFaces(m) {
  const out = Array.from({ length: m.v.length }, () => []);
  m.f.forEach((f, fi) => { for (const i of f) out[i].push(fi); });
  return out;
}
/** For each point, its neighbors along edges. */
export function neighbors(m) {
  const out = Array.from({ length: m.v.length }, () => new Set());
  for (const f of m.f) for (let i = 0; i < f.length; i++) { const a = f[i], b = f[(i + 1) % f.length]; out[a].add(b); out[b].add(a); }
  return out.map((s) => [...s]);
}
/** Newell normal (length = twice the area). */
export function faceNormalRaw(m, f) {
  let x = 0, y = 0, z = 0;
  for (let i = 0; i < f.length; i++) { const p = m.v[f[i]], q = m.v[f[(i + 1) % f.length]]; x += (p[1] - q[1]) * (p[2] + q[2]); y += (p[2] - q[2]) * (p[0] + q[0]); z += (p[0] - q[0]) * (p[1] + q[1]); }
  return [x, y, z];
}
export const faceNormal = (m, f) => norm(faceNormalRaw(m, f));
export function faceCenter(m, f) { const c = [0, 0, 0]; for (const i of f) { const p = m.v[i]; c[0] += p[0]; c[1] += p[1]; c[2] += p[2]; } return mul(c, 1 / f.length); }
export function bounds(m) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const p of m.v) for (let k = 0; k < 3; k++) { if (p[k] < min[k]) min[k] = p[k]; if (p[k] > max[k]) max[k] = p[k]; }
  if (!m.v.length) return { min: [0, 0, 0], max: [0, 0, 0], size: [0, 0, 0], center: [0, 0, 0] };
  return { min, max, size: sub(max, min), center: lerp(min, max, 0.5) };
}
export function stats(m) { let tris = 0; for (const f of m.f) tris += f.length - 2; return { verts: m.v.length, edges: edgeMap(m).size, faces: m.f.length, tris }; }

/** Drop unused points and broken faces. Returns old->new point index (-1 = removed). */
export function compact(m) {
  const uvOn = !!(m.uv && m.fu); const nf = [], nfu = [];
  for (let fi = 0; fi < m.f.length; fi++) {
    const f = m.f[fi]; const keep = f.map((v, i) => v !== f[(i + 1) % f.length]); const face = f.filter((_, i) => keep[i]);
    if (face.length < 3 || new Set(face).size !== face.length) continue;
    nf.push(face); if (uvOn) { const fu = m.fu[fi]; nfu.push(fu && fu.length === f.length ? fu.filter((_, i) => keep[i]) : null); }
  }
  m.f = nf; if (uvOn) m.fu = nfu;
  const used = new Uint8Array(m.v.length); for (const f of m.f) for (const i of f) used[i] = 1;
  const remap = new Int32Array(m.v.length).fill(-1); const v = [];
  for (let i = 0; i < m.v.length; i++) if (used[i]) { remap[i] = v.length; v.push(m.v[i]); }
  m.v = v; m.f = m.f.map((f) => f.map((i) => remap[i])); remapEdgeInfo(m, remap);
  if (uvOn) compactUV(m);
  return remap;
}

/* ============================== Storing meshes in scene records ============================== */
export function toB64(u8) {
  if (typeof Buffer !== 'undefined' && typeof btoa === 'undefined') return Buffer.from(u8.buffer, u8.byteOffset, u8.byteLength).toString('base64');
  let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s);
}
export function fromB64(s) {
  if (typeof Buffer !== 'undefined' && typeof atob === 'undefined') { const b = Buffer.from(s, 'base64'); const out = new Uint8Array(b.length); out.set(b); return out; }
  const bin = atob(s); const out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out;
}
/** { v, f } as compact text: 32-bit floats for points, and [count, i0, i1, …] per face. */
export function encodeMesh(m) {
  const pos = new Float32Array(m.v.length * 3); m.v.forEach((p, i) => pos.set(p, i * 3));
  let n = 0; for (const f of m.f) n += f.length + 1;
  const fs = new Uint32Array(n); let k = 0; for (const f of m.f) { fs[k++] = f.length; for (const i of f) fs[k++] = i; }
  const out = { v: toB64(new Uint8Array(pos.buffer)), f: toB64(new Uint8Array(fs.buffer)) };
  let list = m.ed?.size ? [...m.ed].filter(([, d]) => d.c > 0 || d.h) : [];
  if (list.length) { const live = new Set(); for (const f of m.f) for (let i = 0; i < f.length; i++) live.add(ekey(f[i], f[(i + 1) % f.length])); list = list.filter(([key]) => live.has(key)); } // settings of edges that are gone
  if (list.length) { const e = new Float32Array(list.length * 4); list.forEach(([key, d], i) => { const [a, b] = ekeyVerts(key); e.set([a, b, d.c || 0, d.h || 0], i * 4); }); out.e = toB64(new Uint8Array(e.buffer)); }
  if (m.uv?.length && m.fu?.length === m.f.length && m.fu.some(Boolean)) { // UVs: points as float pairs, then one UV point per face corner (none: 0xffffffff)
    const ua = new Float32Array(m.uv.length * 2); m.uv.forEach((q, i) => { ua[i * 2] = q[0]; ua[i * 2 + 1] = q[1]; });
    const fa = new Uint32Array(n - m.f.length); let o = 0;
    m.f.forEach((f, fi) => { const fu = m.fu[fi]; const ok = fu && fu.length === f.length; for (let c = 0; c < f.length; c++) fa[o++] = ok ? fu[c] : 0xffffffff; });
    out.uv = toB64(new Uint8Array(ua.buffer)); out.fu = toB64(new Uint8Array(fa.buffer));
  }
  return out;
}
/** Just the points, from a flat Float32Array [x, y, z, …] (sculpting changes points but never faces). */
export function encodePoints(pos) { const f = pos instanceof Float32Array ? pos : Float32Array.from(pos); return toB64(new Uint8Array(f.buffer, f.byteOffset, f.byteLength)); }
export function decodeMesh(g) {
  if (!g?.v || !g?.f) return { v: [], f: [] };
  let pb, fb; try { pb = fromB64(g.v); fb = fromB64(g.f); } catch { return { v: [], f: [] }; }
  const pos = new Float32Array(pb.buffer, pb.byteOffset, pb.byteLength >> 2), fs = new Uint32Array(fb.buffer, fb.byteOffset, fb.byteLength >> 2);
  const v = []; for (let i = 0; i + 2 < pos.length; i += 3) v.push([pos[i], pos[i + 1], pos[i + 2]]);
  let uvPts = null, fa = null; // UVs, when the shape has a layout
  if (g.uv && g.fu) { try { const ub = fromB64(g.uv), cb = fromB64(g.fu); const ua = new Float32Array(ub.buffer, ub.byteOffset, ub.byteLength >> 2); uvPts = []; for (let i = 0; i + 1 < ua.length; i += 2) uvPts.push([ua[i], ua[i + 1]]); fa = new Uint32Array(cb.buffer, cb.byteOffset, cb.byteLength >> 2); } catch { uvPts = fa = null; } }
  const f = [], fu = []; let fo = 0;
  for (let i = 0; i < fs.length;) {
    const n = fs[i++]; if (!n || i + n > fs.length) break; const face = []; for (let j = 0; j < n; j++) face.push(fs[i++]);
    let cu = null; if (fa) { if (fo + n <= fa.length) { cu = Array.from(fa.subarray(fo, fo + n)); if (cu.some((x) => x >= uvPts.length)) cu = null; } fo += n; }
    if (n >= 3 && face.every((x) => x < v.length)) { f.push(face); fu.push(cu); }
  }
  const m = { v, f }; if (uvPts && fu.some(Boolean)) { m.uv = uvPts; m.fu = fu; }
  if (g.e) { try { const eb = fromB64(g.e); const e = new Float32Array(eb.buffer, eb.byteOffset, eb.byteLength >> 2); const ed = new Map(); for (let i = 0; i + 3 < e.length; i += 4) { const a = e[i], b = e[i + 1]; if (a < v.length && b < v.length && a !== b) ed.set(ekey(a, b), { c: e[i + 2], h: e[i + 3] }); } if (ed.size) m.ed = ed; } catch { /* old or damaged: no edge settings */ } }
  return m;
}

/* ============================== Making meshes ============================== */
/** Quad-based meshes that match the built-in shapes (so a cube stays six faces when you edit it). Null if the shape has no generator. */
export function meshFromPrimitive(kind, p = {}) {
  const n = (v, d) => (v !== '' && v != null && Number.isFinite(+v) && +v > 0 ? +v : d);
  const z = (v, d) => (v !== '' && v != null && Number.isFinite(+v) && +v >= 0 ? +v : d);
  const segs = (v, d, lo = 3, hi = 64) => Math.max(lo, Math.min(hi, Math.round(n(v, d))));
  switch (kind) {
    case 'box': { const W = n(p.width, 1), H = n(p.height, 1), D = n(p.depth, 1); return primitiveUVs('box', box(W, H, D), { W, H, D }); }
    case 'plane': { const W = n(p.width, 10), D = n(p.depth, 10); return primitiveUVs('plane', grid(W, D, 1, 1), { W, D }); }
    case 'cylinder': { const H = n(p.height, 1); return primitiveUVs('cylinder', cylinder(z(p.radiusTop, 0.5), z(p.radiusBottom, 0.5), H, segs(p.detail, 32)), { H }); }
    case 'cone': { const H = n(p.height, 1); return primitiveUVs('cylinder', cylinder(0, n(p.radius, 0.5), H, segs(p.detail, 32)), { H }); }
    case 'pyramid': { const H = n(p.height, 1); const m = cylinder(0, n(p.radius, 0.7), H, 4); const c = Math.SQRT1_2; m.v = m.v.map(([x, y, z]) => [x * c - z * c, y, x * c + z * c]); return primitiveUVs('cylinder', m, { H, rotY: Math.PI / 4 }); }
    case 'sphere': { const w = segs(p.detail, 32); const R = n(p.radius, 0.5); return primitiveUVs('sphere', uvSphere(R, w, Math.max(4, w >> 1)), { R }); }
    case 'torus': { const t = segs(p.detail, 32); const R = n(p.radius, 0.5); return primitiveUVs('torus', torus(R, n(p.tube, 0.18), Math.max(8, t >> 1), t), { R }); }
    case 'capsule': { const R = n(p.radius, 0.35), L = z(p.length, 0.9); return primitiveUVs('capsule', capsule(R, L, segs(p.detail, 16)), { R, L }); }
    case 'icosahedron': { const R = n(p.radius, 0.6); return primitiveUVs('ico', icosphere(R, Math.max(0, Math.min(4, Math.round(+p.detail || 0)))), { R }); }
    case 'quadsphere': return primitiveUVs('quadsphere', quadSphere(n(p.radius, 0.5), Math.max(1, Math.min(64, Math.round(+p.divisions || 8)))), {});
  }
  return null;
}
export function box(w = 1, h = 1, d = 1) {
  const x = w / 2, y = h / 2, z = d / 2;
  return { v: [[-x, -y, z], [x, -y, z], [x, y, z], [-x, y, z], [-x, -y, -z], [x, -y, -z], [x, y, -z], [-x, y, -z]],
    f: [[0, 1, 2, 3], [5, 4, 7, 6], [3, 2, 6, 7], [4, 5, 1, 0], [1, 5, 6, 2], [4, 0, 3, 7]] };
}
/** A flat grid on the ground (normal +Y), centered. */
export function grid(w = 2, d = 2, sx = 1, sz = 1) {
  const v = [], f = [];
  for (let j = 0; j <= sz; j++) for (let i = 0; i <= sx; i++) v.push([(i / sx - 0.5) * w, 0, (j / sz - 0.5) * d]);
  for (let j = 0; j < sz; j++) for (let i = 0; i < sx; i++) { const a = j * (sx + 1) + i; f.push([a, a + sx + 1, a + sx + 2, a + 1]); }
  return { v, f };
}
export function cylinder(rt = 0.5, rb = 0.5, h = 1, n = 32) {
  const v = [], f = []; const y = h / 2;
  const ring = (r, yy) => { const s = v.length; for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; v.push([Math.sin(a) * r, yy, Math.cos(a) * r]); } return s; };
  if (rb <= 1e-6 && rt > 1e-6) { const m = cylinder(0, rt, h, n); m.v = m.v.map(([x, yy, zz]) => [x, -yy, -zz]); return m; } // upside-down cone
  const b = ring(Math.max(rb, 1e-6), -y);
  if (rt > 1e-6) {
    const t = ring(rt, y);
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; f.push([b + i, b + j, t + j, t + i]); }
    f.push(Array.from({ length: n }, (_, i) => t + i)); // top cap, counter-clockwise from above
  } else {
    const apex = v.length; v.push([0, y, 0]);
    for (let i = 0; i < n; i++) f.push([b + i, b + ((i + 1) % n), apex]);
  }
  f.push(Array.from({ length: n }, (_, i) => b + (n - 1 - i))); // bottom cap faces down
  return { v, f };
}
export function uvSphere(r = 0.5, w = 32, hs = 16) {
  const v = [[0, r, 0]], f = [];
  for (let j = 1; j < hs; j++) { const phi = (j / hs) * Math.PI; for (let i = 0; i < w; i++) { const th = (i / w) * Math.PI * 2; v.push([Math.sin(phi) * Math.sin(th) * r, Math.cos(phi) * r, Math.sin(phi) * Math.cos(th) * r]); } }
  const bottom = v.length; v.push([0, -r, 0]);
  const at = (j, i) => 1 + (j - 1) * w + ((i + w) % w);
  for (let i = 0; i < w; i++) f.push([0, at(1, i), at(1, i + 1)]);
  for (let j = 1; j < hs - 1; j++) for (let i = 0; i < w; i++) f.push([at(j, i), at(j + 1, i), at(j + 1, i + 1), at(j, i + 1)]);
  for (let i = 0; i < w; i++) f.push([at(hs - 1, i), bottom, at(hs - 1, i + 1)]);
  return { v, f };
}
export function torus(R = 0.5, r = 0.18, rs = 16, ts = 32) {
  const v = [], f = [];
  for (let i = 0; i < ts; i++) { const u = (i / ts) * Math.PI * 2; for (let j = 0; j < rs; j++) { const a = (j / rs) * Math.PI * 2; const d = R + r * Math.cos(a); v.push([Math.cos(u) * d, Math.sin(u) * d, r * Math.sin(a)]); } }
  const at = (i, j) => ((i + ts) % ts) * rs + ((j + rs) % rs);
  for (let i = 0; i < ts; i++) for (let j = 0; j < rs; j++) f.push([at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)]);
  return { v, f };
}
export function capsule(r = 0.35, length = 0.9, n = 16) {
  const v = [[0, length / 2 + r, 0]], f = []; const rings = []; const cap = Math.max(2, Math.round(n / 4));
  const profile = [];
  for (let j = 1; j <= cap; j++) { const a = (j / cap) * (Math.PI / 2); profile.push([Math.sin(a) * r, length / 2 + Math.cos(a) * r]); }
  for (let j = 0; j <= cap - 1; j++) { const a = Math.PI / 2 + (j / cap) * (Math.PI / 2); profile.push([Math.sin(a) * r, -length / 2 + Math.cos(a) * r]); } // from the bottom's widest ring to just above its tip
  for (const [rad, y] of profile) { const s = v.length; rings.push(s); for (let i = 0; i < n; i++) { const t = (i / n) * Math.PI * 2; v.push([Math.sin(t) * rad, y, Math.cos(t) * rad]); } }
  const bottom = v.length; v.push([0, -length / 2 - r, 0]);
  const at = (k, i) => rings[k] + ((i + n) % n);
  for (let i = 0; i < n; i++) f.push([0, at(0, i), at(0, i + 1)]);
  for (let k = 0; k < rings.length - 1; k++) for (let i = 0; i < n; i++) f.push([at(k, i), at(k + 1, i), at(k + 1, i + 1), at(k, i + 1)]);
  for (let i = 0; i < n; i++) f.push([at(rings.length - 1, i), bottom, at(rings.length - 1, i + 1)]);
  return { v, f };
}
/** A cube blown up into a ball: even quads everywhere, the best start for sculpting. */
export function quadSphere(r = 0.5, div = 8) {
  const m = box(2, 2, 2); let s = m;
  // subdivide the cube faces into div×div grids, then push every point onto the sphere
  const v = [], f = []; const key = new Map(); const pt = (p) => { const k = p.map((x) => Math.round(x * 1e5)).join(','); let i = key.get(k); if (i === undefined) { i = v.length; v.push(p); key.set(k, i); } return i; };
  for (const face of s.f) {
    const [a, b, c, d] = face.map((i) => s.v[i]);
    const idx = [];
    for (let j = 0; j <= div; j++) { idx.push([]); for (let i = 0; i <= div; i++) { const u = i / div, w = j / div; const p = lerp(lerp(a, b, u), lerp(d, c, u), w); idx[j].push(pt(p)); } }
    for (let j = 0; j < div; j++) for (let i = 0; i < div; i++) f.push([idx[j][i], idx[j][i + 1], idx[j + 1][i + 1], idx[j + 1][i]]);
  }
  return { v: v.map((p) => mul(norm(p), r)), f };
}
export function icosphere(r = 0.6, detail = 0) {
  const t = (1 + Math.sqrt(5)) / 2;
  let v = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map((p) => norm(p));
  let f = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  for (let d = 0; d < detail; d++) {
    const mid = new Map(); const nf = [];
    const m = (a, b) => { const k = ekey(a, b); let i = mid.get(k); if (i === undefined) { i = v.length; v.push(norm(lerp(v[a], v[b], 0.5))); mid.set(k, i); } return i; };
    for (const [a, b, c] of f) { const ab = m(a, b), bc = m(b, c), ca = m(c, a); nf.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]); }
    f = nf;
  }
  return { v: v.map((p) => mul(p, r)), f };
}

/** Any three.js geometry as an editable mesh: points are welded, and flat triangle pairs become quads. */
export function meshFromGeometry(geo, { quads = true, tol = 1e-5 } = {}) {
  const pos = geo.attributes.position; if (!pos) return { v: [], f: [] };
  const v = [], remap = new Int32Array(pos.count), seen = new Map(); const q = 1 / tol;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i); const k = Math.round(x * q) + ',' + Math.round(y * q) + ',' + Math.round(z * q);
    let j = seen.get(k); if (j === undefined) { j = v.length; v.push([x, y, z]); seen.set(k, j); } remap[i] = j;
  }
  const idx = geo.index ? Array.from(geo.index.array) : Array.from({ length: pos.count }, (_, i) => i);
  const ua = geo.attributes.uv; const raw = []; // its UVs come along
  let f = [];
  for (let i = 0; i + 2 < idx.length; i += 3) { const a = remap[idx[i]], b = remap[idx[i + 1]], c = remap[idx[i + 2]]; if (a !== b && b !== c && a !== c) { f.push([a, b, c]); if (ua) raw.push([idx[i], idx[i + 1], idx[i + 2]].map((s) => [ua.getX(s), ua.getY(s)])); } }
  const m = { v, f }; if (ua && f.length) setCornerUVs(m, (fi) => raw[fi]);
  if (quads) trisToQuads(m);
  return m;
}
/** Join pairs of neighboring triangles back into quads (the shared edge must be the longest side of both, like a quad's diagonal). */
export function trisToQuads(m, maxAngle = 30) {
  const cosMax = Math.cos((maxAngle * Math.PI) / 180);
  const em = edgeMap(m); const used = new Uint8Array(m.f.length); const out = [];
  const longest = (t, l) => { for (let i = 0; i < 3; i++) if (len(sub(m.v[t[i]], m.v[t[(i + 1) % 3]])) > l * (1 + 1e-6)) return false; return true; };
  const cand = [];
  for (const e of em.values()) {
    if (e.faces.length !== 2) continue; const [f0, f1] = e.faces; if (m.f[f0].length !== 3 || m.f[f1].length !== 3) continue;
    const l = len(sub(m.v[e.a], m.v[e.b])); if (!longest(m.f[f0], l) || !longest(m.f[f1], l)) continue;
    const n0 = faceNormal(m, m.f[f0]), n1 = faceNormal(m, m.f[f1]); const c = dot(n0, n1); if (c < cosMax) continue;
    cand.push({ e, f0, f1, s: c * 1000 + l });
  }
  cand.sort((a, b) => b.s - a.s); // flattest pairs first
  const uvOn = !!(m.uv && m.fu && m.fu.length === m.f.length); const outU = [];
  const uvAt = (fi, vi) => m.fu[fi]?.[m.f[fi].indexOf(vi)];
  for (const c of cand) {
    if (used[c.f0] || used[c.f1]) continue;
    const t0 = m.f[c.f0], t1 = m.f[c.f1];
    if (uvOn && (uvAt(c.f0, c.e.a) !== uvAt(c.f1, c.e.a) || uvAt(c.f0, c.e.b) !== uvAt(c.f1, c.e.b) || !m.fu[c.f0] || !m.fu[c.f1])) continue; // a UV seam runs along the diagonal
    const o0 = t0.find((x) => x !== c.e.a && x !== c.e.b), o1 = t1.find((x) => x !== c.e.a && x !== c.e.b);
    const i = t0.indexOf(o0); const quad = [o0, t0[(i + 1) % 3], o1, t0[(i + 2) % 3]];
    if (!convexQuad(m, quad)) continue;
    used[c.f0] = used[c.f1] = 1; out.push(quad); if (uvOn) outU.push([uvAt(c.f0, o0), uvAt(c.f0, quad[1]), uvAt(c.f1, o1), uvAt(c.f0, quad[3])]);
  }
  if (uvOn) m.fu = m.fu.filter((_, i) => !used[i]).concat(outU);
  m.f = m.f.filter((_, i) => !used[i]).concat(out);
  return m;
}
function convexQuad(m, q) {
  const n = faceNormalRaw(m, q); let sign = 0;
  for (let i = 0; i < 4; i++) { const a = m.v[q[i]], b = m.v[q[(i + 1) % 4]], c = m.v[q[(i + 2) % 4]]; const s = dot(cross(sub(b, a), sub(c, b)), n); if (Math.abs(s) < 1e-14) return false; if (!sign) sign = Math.sign(s); else if (Math.sign(s) !== sign) return false; }
  return true;
}

/* ============================== Turning meshes into three.js geometry ============================== */
/** Triangles for one face, as point indices. n: the face normal. */
export function triangulate(m, f, n = faceNormal(m, f)) {
  if (f.length === 3) return [[f[0], f[1], f[2]]];
  if (f.length === 4) {
    const P = f.map((i) => m.v[i]);
    const reflex = (k) => dot(cross(sub(P[k], P[(k + 3) % 4]), sub(P[(k + 1) % 4], P[k])), n) < 0;
    const k = [0, 1, 2, 3].find(reflex);
    if (k !== undefined) { const a = k, b = (k + 1) % 4, c = (k + 2) % 4, d = (k + 3) % 4; return [[f[a], f[b], f[c]], [f[a], f[c], f[d]]]; }
    // split along the shorter diagonal
    return len(sub(P[0], P[2])) <= len(sub(P[1], P[3])) ? [[f[0], f[1], f[2]], [f[0], f[2], f[3]]] : [[f[1], f[2], f[3]], [f[1], f[3], f[0]]];
  }
  // ear clipping in the face's plane
  const ax = Math.abs(n[0]) > Math.abs(n[1]) ? (Math.abs(n[0]) > Math.abs(n[2]) ? 0 : 2) : Math.abs(n[1]) > Math.abs(n[2]) ? 1 : 2;
  const u = (ax + 1) % 3, w = (ax + 2) % 3; const flip = n[ax] < 0;
  const p2 = f.map((i) => (flip ? [m.v[i][w], m.v[i][u]] : [m.v[i][u], m.v[i][w]]));
  const idx = f.map((_, i) => i); const tris = [];
  const area2 = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const inside = (p, a, b, c) => area2(a, b, p) >= 0 && area2(b, c, p) >= 0 && area2(c, a, p) >= 0;
  let guard = 0;
  while (idx.length > 3 && guard++ < 5000) {
    let cut = false;
    for (let i = 0; i < idx.length; i++) {
      const ia = idx[(i + idx.length - 1) % idx.length], ib = idx[i], ic = idx[(i + 1) % idx.length];
      const a = p2[ia], b = p2[ib], c = p2[ic]; if (area2(a, b, c) <= 1e-14) continue;
      let ok = true; for (const j of idx) { if (j === ia || j === ib || j === ic) continue; if (inside(p2[j], a, b, c)) { ok = false; break; } }
      if (!ok) continue;
      tris.push([f[ia], f[ib], f[ic]]); idx.splice(i, 1); cut = true; break;
    }
    if (!cut) break;
  }
  if (idx.length === 3) tris.push(idx.map((i) => f[i]));
  else if (idx.length > 3) for (let i = 1; i + 1 < idx.length; i++) tris.push([f[idx[0]], f[idx[i]], f[idx[i + 1]]]); // give up gracefully
  return tris;
}

/**
 * three.js geometry with normals and box-projected UVs (one texture repeat per meter).
 * shading: 'smooth' | 'flat' | 'auto' (smooth, but edges sharper than `angle` degrees stay crisp).
 */
export function toGeometry(m, { shading = 'auto', angle = 35 } = {}) {
  const fnRaw = m.f.map((f) => faceNormalRaw(m, f)); const fn = fnRaw.map(norm);
  const vf = shading === 'flat' ? null : vertexFaces(m); const cosA = Math.cos((Math.min(180, Math.max(0, angle)) * Math.PI) / 180);
  let triCount = 0; const tris = m.f.map((f, fi) => { const t = triangulate(m, f, fn[fi]); triCount += t.length; return t; });
  const P = new Float32Array(triCount * 9), N = new Float32Array(triCount * 9), U = new Float32Array(triCount * 6); const faceOfTri = new Uint32Array(triCount);
  const vertOf = new Uint32Array(triCount * 3); // which mesh point each drawn corner is (skins and blend shapes follow the points)
  let o = 0, t = 0;
  // Points on edges marked hard or soft: the faces around them form groups that meet at smooth edges, and each group shades on its own.
  const marked = shading !== 'flat' && m.ed?.size ? new Uint8Array(m.v.length) : null;
  if (marked) for (const [k, d] of m.ed) if (d.h) { const [a, b] = ekeyVerts(k); if (a < marked.length && b < marked.length) marked[a] = marked[b] = 1; }
  const groupCache = new Map();
  const groupNormal = (vi, fi) => {
    let g = groupCache.get(vi);
    if (!g) {
      const fs = vf[vi]; const parent = new Map(fs.map((x) => [x, x])); const find = (x) => { while (parent.get(x) !== x) x = parent.get(x); return x; };
      const byEdge = new Map();
      for (const gi of fs) { const f = m.f[gi]; const k = f.indexOf(vi); for (const o of [f[(k - 1 + f.length) % f.length], f[(k + 1) % f.length]]) { let l = byEdge.get(o); if (!l) byEdge.set(o, (l = [])); if (!l.includes(gi)) l.push(gi); } }
      for (const [o, l] of byEdge) {
        if (l.length !== 2) continue; const h = m.ed.get(ekey(vi, o))?.h || 0;
        const sharpHere = h === 1 ? true : h === -1 ? false : shading === 'auto' && dot(fn[l[0]], fn[l[1]]) < cosA;
        if (!sharpHere) parent.set(find(l[0]), find(l[1]));
      }
      const sums = new Map(); for (const gi of fs) { const r = find(gi); const acc = sums.get(r) || [0, 0, 0]; const q = fnRaw[gi]; acc[0] += q[0]; acc[1] += q[1]; acc[2] += q[2]; sums.set(r, acc); }
      g = new Map(fs.map((gi) => { const acc = sums.get(find(gi)); const l = len(acc); return [gi, l > 1e-12 ? mul(acc, 1 / l) : fn[gi]]; }));
      groupCache.set(vi, g);
    }
    return g.get(fi) || fn[fi];
  };
  const cornerNormal = (vi, fi) => {
    if (shading === 'flat') return fn[fi];
    if (marked && marked[vi]) return groupNormal(vi, fi);
    const s = [0, 0, 0]; const own = fn[fi];
    for (const g of vf[vi]) { if (shading === 'auto' && g !== fi && dot(fn[g], own) < cosA) continue; const r = fnRaw[g]; s[0] += r[0]; s[1] += r[1]; s[2] += r[2]; }
    const l = len(s); return l > 1e-12 ? mul(s, 1 / l) : own;
  };
  const uvOn = !!(m.uv && m.fu);
  for (let fi = 0; fi < m.f.length; fi++) {
    const n = fn[fi]; const a = Math.abs(n[0]) >= Math.abs(n[1]) && Math.abs(n[0]) >= Math.abs(n[2]) ? 0 : Math.abs(n[1]) >= Math.abs(n[2]) ? 1 : 2;
    const face = m.f[fi]; const fu = uvOn && m.fu[fi] && m.fu[fi].length === face.length ? m.fu[fi] : null; // its own UVs, else box-projected
    const cache = new Map();
    for (const tri of tris[fi]) {
      for (const vi of tri) {
        const p = m.v[vi]; P[o] = p[0]; P[o + 1] = p[1]; P[o + 2] = p[2]; vertOf[o / 3] = vi;
        let cn = cache.get(vi); if (!cn) cache.set(vi, (cn = cornerNormal(vi, fi)));
        N[o] = cn[0]; N[o + 1] = cn[1]; N[o + 2] = cn[2];
        const uo = (o / 3) * 2;
        if (fu) { const q = m.uv[fu[face.indexOf(vi)]]; U[uo] = q ? q[0] : 0; U[uo + 1] = q ? q[1] : 0; }
        else if (a === 0) { U[uo] = n[0] > 0 ? -p[2] : p[2]; U[uo + 1] = p[1]; } else if (a === 1) { U[uo] = p[0]; U[uo + 1] = n[1] > 0 ? -p[2] : p[2]; } else { U[uo] = n[2] > 0 ? p[0] : -p[0]; U[uo + 1] = p[1]; }
        o += 3;
      }
      faceOfTri[t++] = fi;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.BufferAttribute(U, 2));
  g.userData.faceOfTri = faceOfTri; g.userData.vertOf = vertOf; g.computeBoundingSphere(); g.computeBoundingBox();
  return g;
}
/** Geometry that shares points between faces (one buffer point per mesh point), for sculpting and editing. */
export function toIndexedGeometry(m) {
  const P = new Float32Array(m.v.length * 3); m.v.forEach((p, i) => P.set(p, i * 3));
  const idx = []; const faceOfTri = [];
  m.f.forEach((f, fi) => { for (const t of triangulate(m, f)) { idx.push(t[0], t[1], t[2]); faceOfTri.push(fi); } });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3));
  g.setIndex(m.v.length > 65535 ? new THREE.Uint32BufferAttribute(idx, 1) : new THREE.Uint16BufferAttribute(idx, 1));
  g.computeVertexNormals(); g.userData.faceOfTri = Uint32Array.from(faceOfTri); g.computeBoundingSphere();
  return g;
}

/* ============================== Selections ============================== */
/** Points used by a selection: { mode: 'vert'|'edge'|'face', verts, edges, faces } (Sets). */
export function selectedVerts(m, sel) {
  const out = new Set();
  if (sel.mode === 'vert') for (const i of sel.verts) out.add(i);
  else if (sel.mode === 'edge') for (const k of sel.edges) { const [a, b] = ekeyVerts(k); out.add(a); out.add(b); }
  else for (const fi of sel.faces) for (const i of m.f[fi] || []) out.add(i);
  return out;
}
/** Convert a selection to another mode, keeping what it covers. */
export function convertSelection(m, sel, mode) {
  const own = mode === 'vert' ? sel.verts : mode === 'edge' ? sel.edges : sel.faces;
  if (sel.mode === mode && own) return { mode, verts: new Set(mode === 'vert' ? own : []), edges: new Set(mode === 'edge' ? own : []), faces: new Set(mode === 'face' ? own : []) }; // same mode: keep exactly what was picked
  const verts = selectedVerts(m, sel); const out = { mode, verts: new Set(), edges: new Set(), faces: new Set() };
  if (mode === 'vert') out.verts = verts;
  else if (mode === 'edge') { for (const [k, e] of edgeMap(m)) if (verts.has(e.a) && verts.has(e.b)) out.edges.add(k); }
  else m.f.forEach((f, fi) => { if (f.every((i) => verts.has(i))) out.faces.add(fi); });
  return out;
}
/** Everything connected to the selection. */
export function selectLinked(m, sel) {
  const vf = vertexFaces(m); const start = selectedVerts(m, sel); const seenF = new Set(); const stack = [...start]; const seenV = new Set(start);
  while (stack.length) { const v = stack.pop(); for (const fi of vf[v]) { if (seenF.has(fi)) continue; seenF.add(fi); for (const w of m.f[fi]) if (!seenV.has(w)) { seenV.add(w); stack.push(w); } } }
  return convertSelection(m, { mode: 'vert', verts: seenV }, sel.mode);
}
export function growSelection(m, sel) {
  const verts = selectedVerts(m, sel); const vf = vertexFaces(m); const more = new Set(verts);
  for (const v of verts) for (const fi of vf[v]) for (const w of m.f[fi]) more.add(w);
  return convertSelection(m, { mode: 'vert', verts: more }, sel.mode);
}
export function shrinkSelection(m, sel) {
  const verts = selectedVerts(m, sel); const vf = vertexFaces(m); const keep = new Set();
  for (const v of verts) if (vf[v].every((fi) => m.f[fi].every((w) => verts.has(w)))) keep.add(v);
  return convertSelection(m, { mode: 'vert', verts: keep }, sel.mode);
}
/** The loop of edges through an edge (across points with four edges, or along an open border). */
export function edgeLoop(m, key) {
  const em = edgeMap(m); const vf = vertexFaces(m); const nb = neighbors(m); const out = new Set([key]);
  const start = em.get(key); if (!start) return out;
  const walk = (from, at) => {
    for (let guard = 0; guard < 100000; guard++) {
      const e = em.get(ekey(from, at)); const boundary = e.faces.length === 1;
      let next = null;
      if (boundary) { // follow the border
        const cands = nb[at].filter((w) => w !== from && em.get(ekey(at, w))?.faces.length === 1); if (cands.length === 1) next = cands[0];
      } else if (nb[at].length === 4 && vf[at].length === 4) { // the edge that shares no face with this one
        const faces = new Set(e.faces); next = nb[at].find((w) => w !== from && !em.get(ekey(at, w)).faces.some((fi) => faces.has(fi))) ?? null;
      }
      if (next === null) return; const k = ekey(at, next); if (out.has(k)) return; out.add(k); from = at; at = next;
    }
  };
  walk(start.a, start.b); walk(start.b, start.a);
  return out;
}
/** The ring of quads crossed by a loop cut through an edge: { edges: [[sideA, sideB]], faces, closed }. */
export function edgeRing(m, key) {
  const em = edgeMap(m); const e0 = em.get(key); if (!e0) return { edges: [], faces: [], closed: false };
  const across = (a, b, fi) => { // the opposite edge of quad fi, matched side to side
    const f = m.f[fi]; if (f.length !== 4) return null;
    const ia = f.indexOf(a), ib = f.indexOf(b); if (ia < 0 || ib < 0) return null;
    const step = (ib - ia + 4) % 4 === 1 ? -1 : 1; // walk away from b
    const a2 = f[(ia + step + 4) % 4], b2 = f[(ib - step + 4) % 4];
    return [a2, b2];
  };
  const edges = [[e0.a, e0.b]]; const faces = []; let closed = false;
  const go = (dirFace, prepend) => {
    let [a, b] = [e0.a, e0.b], fi = dirFace; const visited = new Set();
    for (let guard = 0; guard < 100000 && fi !== undefined && fi !== null; guard++) {
      if (visited.has(fi)) break; visited.add(fi);
      const nx = across(a, b, fi); if (!nx) break;
      if (prepend) { faces.unshift(fi); } else faces.push(fi);
      const [a2, b2] = nx; const k = ekey(a2, b2);
      if (k === key) { closed = true; break; }
      if (prepend) edges.unshift([a2, b2]); else edges.push([a2, b2]);
      const e = em.get(k); fi = e.faces.find((x) => x !== fi); a = a2; b = b2;
      if (fi === undefined) break;
    }
  };
  go(e0.faces[0], false);
  if (!closed && e0.faces[1] !== undefined) go(e0.faces[1], true);
  return { edges, faces, closed };
}

/* ============================== Edit operations ============================== */
// Each changes the mesh in place and returns what should be selected afterwards.

/** Pull faces out. individual: each face on its own; otherwise touching faces move as one piece. */
export function extrudeFaces(m, faces, dist = 0.25, { individual = false } = {}) {
  const list = [...faces].filter((fi) => m.f[fi]); if (!list.length) return { faces: new Set() };
  const groups = individual ? list.map((fi) => [fi]) : [list];
  for (const g of groups) {
    const inG = new Set(g); const em = edgeMap(m);
    const dir = norm(g.reduce((s, fi) => add(s, faceNormalRaw(m, m.f[fi])), [0, 0, 0]));
    const dup = new Map(); const nv = (i) => { let j = dup.get(i); if (j === undefined) { j = m.v.length; m.v.push(add(m.v[i], mul(dir, dist))); dup.set(i, j); } return j; };
    const sides = [];
    for (const fi of g) {
      const f = m.f[fi];
      for (let i = 0; i < f.length; i++) {
        const a = f[i], b = f[(i + 1) % f.length]; const e = em.get(ekey(a, b));
        const inner = e.faces.filter((x) => inG.has(x)).length > 1; if (!inner) sides.push([a, b]);
      }
    }
    for (const fi of g) m.f[fi] = m.f[fi].map(nv);
    for (const [a, b] of sides) m.f.push([a, b, nv(b), nv(a)]);
  }
  removeUnused(m);
  return { faces: new Set(list) };
}
// Points no face uses any more (inside an extruded piece) are dropped; face numbers are kept stable by removing points only.
function removeUnused(m) {
  const used = new Uint8Array(m.v.length); for (const f of m.f) for (const i of f) used[i] = 1;
  if (used.every((x) => x)) return;
  const remap = new Int32Array(m.v.length).fill(-1); const v = [];
  for (let i = 0; i < m.v.length; i++) if (used[i]) { remap[i] = v.length; v.push(m.v[i]); }
  m.v = v; m.f = m.f.map((f) => f.map((i) => remap[i])); remapEdgeInfo(m, remap);
}
/** Pull open border edges outward into new faces. */
export function extrudeEdges(m, edges, dist = 0.25) {
  const em = edgeMap(m); const list = [...edges].map((k) => em.get(k)).filter((e) => e && e.faces.length === 1); if (!list.length) return { edges: new Set() };
  const off = new Map(); const addOff = (i, d) => { const o = off.get(i) || [0, 0, 0, 0]; off.set(i, [o[0] + d[0], o[1] + d[1], o[2] + d[2], o[3] + 1]); };
  const dirs = list.map((e) => {
    const f = m.f[e.faces[0]]; const n = faceNormal(m, f); const ia = f.indexOf(e.a), ib = f.indexOf(e.b);
    const [a, b] = (ib - ia + f.length) % f.length === 1 ? [e.a, e.b] : [e.b, e.a]; // the face goes a -> b
    const out = norm(cross(sub(m.v[b], m.v[a]), n)); addOff(a, out); addOff(b, out); return [a, b];
  });
  const nvMap = new Map(); const nv = (i) => { let j = nvMap.get(i); if (j === undefined) { const o = off.get(i); j = m.v.length; m.v.push(add(m.v[i], mul(norm([o[0], o[1], o[2]]), dist))); nvMap.set(i, j); } return j; };
  const out = new Set();
  for (const [a, b] of dirs) { m.f.push([b, a, nv(a), nv(b)]); out.add(ekey(nv(a), nv(b))); }
  return { edges: out };
}
/** Shrink copies of faces inside them (each face on its own), optionally pushed in or out by depth. */
export function insetFaces(m, faces, thickness = 0.1, depth = 0) {
  const list = [...faces].filter((fi) => m.f[fi]);
  for (const fi of list) {
    const f = m.f[fi]; const n = faceNormal(m, f); const k = f.length; const inner = [];
    for (let i = 0; i < k; i++) {
      const p = m.v[f[i]], prev = m.v[f[(i - 1 + k) % k]], next = m.v[f[(i + 1) % k]];
      const n1 = norm(cross(n, norm(sub(p, prev)))), n2 = norm(cross(n, norm(sub(next, p))));
      const bis = norm(add(n1, n2)); const c = Math.max(0.2, dot(bis, n1));
      inner.push(m.v.length); m.v.push(add(add(p, mul(bis, thickness / c)), mul(n, depth)));
    }
    for (let i = 0; i < k; i++) m.f.push([f[i], f[(i + 1) % k], inner[(i + 1) % k], inner[i]]);
    m.f[fi] = inner;
  }
  return { faces: new Set(list) };
}
/** Cut new edge loops across the ring of quads through an edge. slide: -1..1 moves a single cut toward one side. */
export function loopCut(m, key, cuts = 1, slide = 0) {
  const ring = edgeRing(m, key); if (!ring.faces.length) return { edges: new Set(), verts: new Set() };
  cuts = Math.max(1, Math.min(32, Math.round(cuts)));
  const fr = Array.from({ length: cuts }, (_, i) => (cuts === 1 ? 0.5 + Math.max(-0.95, Math.min(0.95, slide)) * 0.5 : (i + 1) / (cuts + 1)));
  const made = new Map(); // edge key -> { A, pts (from A) }
  for (const [A, B] of ring.edges) { const pts = fr.map((t) => { m.v.push(lerp(m.v[A], m.v[B], t)); return m.v.length - 1; }); made.set(ekey(A, B), { A, pts }); }
  const ptsFrom = (a, b) => { const r = made.get(ekey(a, b)); return r.A === a ? r.pts : r.pts.slice().reverse(); };
  const ringFaces = new Set(ring.faces); const newFaces = [];
  for (const fi of ring.faces) {
    const f = m.f[fi];
    // rotate so the first edge is a ring edge
    let s = 0; for (; s < 4; s++) if (made.has(ekey(f[s], f[(s + 1) % 4])) && made.has(ekey(f[(s + 2) % 4], f[(s + 3) % 4]))) break;
    if (s === 4) continue;
    const u = [0, 1, 2, 3].map((i) => f[(s + i) % 4]);
    const L = [u[0], ...ptsFrom(u[0], u[1]), u[1]], R = [u[3], ...ptsFrom(u[3], u[2]), u[2]];
    const parts = []; for (let k = 0; k <= cuts; k++) parts.push([L[k], L[k + 1], R[k + 1], R[k]]);
    m.f[fi] = parts[0]; newFaces.push(...parts.slice(1));
  }
  // faces that touch a cut edge but are not in the ring get the new points too (no cracks)
  for (let fi = 0; fi < m.f.length; fi++) {
    if (ringFaces.has(fi)) continue; const f = m.f[fi]; let changed = false; const out = [];
    for (let i = 0; i < f.length; i++) { const a = f[i], b = f[(i + 1) % f.length]; out.push(a); if (made.has(ekey(a, b))) { out.push(...ptsFrom(a, b)); changed = true; } }
    if (changed) m.f[fi] = out;
  }
  m.f.push(...newFaces);
  const verts = new Set(); for (const r of made.values()) r.pts.forEach((p) => verts.add(p));
  const edges = new Set(); const list = ring.edges.map(([A, B]) => made.get(ekey(A, B)));
  for (let c = 0; c < cuts; c++) { for (let i = 0; i + 1 < list.length; i++) edges.add(ekey(list[i].pts[c], list[i + 1].pts[c])); if (ring.closed && list.length > 1) edges.add(ekey(list[list.length - 1].pts[c], list[0].pts[c])); }
  return { verts, edges };
}
/** Where loop cuts would go, as lines of points (for a preview). */
export function loopCutPreview(m, key, cuts = 1, slide = 0) {
  const ring = edgeRing(m, key); if (!ring.faces.length) return [];
  const fr = Array.from({ length: cuts }, (_, i) => (cuts === 1 ? 0.5 + Math.max(-0.95, Math.min(0.95, slide)) * 0.5 : (i + 1) / (cuts + 1)));
  return fr.map((t) => { const line = ring.edges.map(([A, B]) => lerp(m.v[A], m.v[B], t)); if (ring.closed) line.push(line[0]); return line; });
}
/** Split faces into smaller ones (quads into four). Neighbors get the new edge points so nothing cracks. */
export function subdivideFaces(m, faces) {
  const list = [...faces].filter((fi) => m.f[fi]); const mids = new Map(); const sel = new Set(list);
  const mid = (a, b) => { const k = ekey(a, b); let i = mids.get(k); if (i === undefined) { i = m.v.length; m.v.push(lerp(m.v[a], m.v[b], 0.5)); mids.set(k, i); } return i; };
  const out = new Set(); const extra = [];
  for (const fi of list) {
    const f = m.f[fi]; const k = f.length; const M = f.map((a, i) => mid(a, f[(i + 1) % k]));
    let parts;
    if (k === 3) parts = [[f[0], M[0], M[2]], [M[0], f[1], M[1]], [M[2], M[1], f[2]], [M[0], M[1], M[2]]];
    else { const c = m.v.length; m.v.push(faceCenter(m, f)); parts = f.map((a, i) => [a, M[i], c, M[(i - 1 + k) % k]]); }
    m.f[fi] = parts[0]; out.add(fi); for (const p of parts.slice(1)) { extra.push(p); }
  }
  for (let fi = 0; fi < m.f.length; fi++) {
    if (sel.has(fi)) continue; const f = m.f[fi]; let changed = false; const o = [];
    for (let i = 0; i < f.length; i++) { const a = f[i], b = f[(i + 1) % f.length]; o.push(a); const mm = mids.get(ekey(a, b)); if (mm !== undefined) { o.push(mm); changed = true; } }
    if (changed) m.f[fi] = o;
  }
  const start = m.f.length; m.f.push(...extra); for (let i = start; i < m.f.length; i++) out.add(i);
  return { faces: out };
}
/** Round off edges. segments: 1 = a flat chamfer, more = rounder. Only edges between two faces are rounded. */
export function bevelEdges(m, edges, width = 0.1, segments = 1) {
  const em = edgeMap(m); const sel = new Set([...edges].filter((k) => em.get(k)?.faces.length === 2));
  segments = Math.max(1, Math.min(12, Math.round(+segments || 1)));
  const vf = vertexFaces(m);
  // the corners around a point in order (each next face shares the edge this one leaves by)
  const fanOf = (v) => {
    const corners = vf[v].map((fi) => { const f = m.f[fi]; const i = f.indexOf(v); return { fi, p: f[(i - 1 + f.length) % f.length], q: f[(i + 1) % f.length] }; });
    const byP = new Map(corners.map((c) => [c.p, c])); if (byP.size !== corners.length) return null;
    const start = corners.find((c) => !corners.some((o) => o.q === c.p));
    const order = []; const seen = new Set(); let cur = start || corners[0];
    while (cur && !seen.has(cur)) { seen.add(cur); order.push(cur); cur = byP.get(cur.q); }
    return order.length === corners.length ? { order, closed: !start } : null;
  };
  const fans = new Map();
  for (const k of [...sel]) { const e = em.get(k); for (const v of [e.a, e.b]) { if (!fans.has(v)) fans.set(v, fanOf(v)); if (!fans.get(v)) sel.delete(k); } }
  if (!sel.size) return { faces: new Set() };
  const touched = new Set(); for (const k of sel) { const e = em.get(k); touched.add(e.a); touched.add(e.b); }
  let minLen = Infinity; for (const v of touched) for (const c of fans.get(v).order) minLen = Math.min(minLen, len(sub(m.v[c.p], m.v[v])), len(sub(m.v[c.q], m.v[v])));
  const d = Math.max(1e-6, Math.min(+width || 0.1, minLen * 0.49));
  const nv0 = m.v.length; const tol = d * 1e-4; const spot = new Map();
  const newPt = (p) => { // points that land in the same place are shared (where two rounded edges meet)
    const k = p.map((x) => Math.round(x / tol)).join(','); const hit = spot.get(k); if (hit !== undefined) return hit;
    m.v.push(p); spot.set(k, m.v.length - 1); return m.v.length - 1;
  };
  const dirTo = (v, w) => norm(sub(m.v[w], m.v[v]));
  const sinOf = (u, w) => Math.max(0.2, len(cross(u, w)));
  const isSel = (a, b) => sel.has(ekey(a, b));
  const slide = new Map(); const corner = new Map();
  for (const v of touched) {
    const { order } = fans.get(v);
    for (const c of order) { // a point slides along each plain edge, far enough to leave the rounded edge `d` wide
      const sIn = isSel(v, c.p), sOut = isSel(v, c.q); if (sIn === sOut) continue;
      const other = sIn ? c.q : c.p, s = sIn ? c.p : c.q; const key = v + ':' + other; if (slide.has(key)) continue;
      const u = dirTo(v, other); slide.set(key, newPt(add(m.v[v], mul(u, Math.min(d / sinOf(u, dirTo(v, s)), len(sub(m.v[other], m.v[v])) * 0.49)))));
    }
    for (const c of order) for (const w of [c.p, c.q]) { const key = v + ':' + w; if (!isSel(v, w) && !slide.has(key)) slide.set(key, newPt(add(m.v[v], mul(dirTo(v, w), Math.min(d, len(sub(m.v[w], m.v[v])) * 0.49))))); }
    for (const c of order) {
      const sIn = isSel(v, c.p), sOut = isSel(v, c.q); let seq;
      if (sIn && sOut) { const u1 = dirTo(v, c.p), u2 = dirTo(v, c.q); seq = [newPt(add(m.v[v], mul(add(u1, u2), d / sinOf(u1, u2))))]; }
      else if (sIn) seq = [slide.get(v + ':' + c.q)];
      else if (sOut) seq = [slide.get(v + ':' + c.p)];
      else seq = [slide.get(v + ':' + c.p), slide.get(v + ':' + c.q)];
      corner.set(c.fi + ':' + v, seq);
    }
  }
  // strips along each rounded edge (a quarter-ellipse profile through `segments` steps)
  const strips = []; const profile = new Map();
  const arc = (v, P0, P1) => {
    const pts = [P0]; const C = m.v[v], A = m.v[P0], B = m.v[P1]; const O = sub(add(A, B), C);
    for (let s = 1; s < segments; s++) { const th = (s / segments) * (Math.PI / 2); pts.push(newPt(add(add(O, mul(sub(C, B), Math.cos(th))), mul(sub(C, A), Math.sin(th))))); }
    pts.push(P1); return pts;
  };
  for (const k of sel) {
    const e = em.get(k); const [f0, g0] = e.faces; const F = m.f[f0];
    const [a, b] = F[(F.indexOf(e.a) + 1) % F.length] === e.b ? [e.a, e.b] : [e.b, e.a]; // F runs a -> b
    const pa = arc(a, corner.get(f0 + ':' + a)[0], corner.get(g0 + ':' + a)[0]), pb = arc(b, corner.get(f0 + ':' + b)[0], corner.get(g0 + ':' + b)[0]);
    for (let s = 0; s < segments; s++) strips.push([pb[s], pa[s], pa[s + 1], pb[s + 1]]);
    profile.set(a + ':' + k, pa); profile.set(b + ':' + k, pb);
  }
  // patches where the rounded edges around a point leave a hole
  const patches = [];
  for (const v of touched) {
    const { order, closed } = fans.get(v); if (!closed) continue;
    const selHere = order.filter((c) => isSel(v, c.q));
    if (selHere.length === 1 && order.length === 3) { // the end of a single rounded edge: the profile joins the face opposite it
      const k = ekey(v, selHere[0].q); const plain = order.find((c) => !isSel(v, c.p) && !isSel(v, c.q));
      if (plain) { const seq = corner.get(plain.fi + ':' + v); const prof = profile.get(v + ':' + k); const pts = prof[0] === seq[0] ? prof : prof.slice().reverse(); if (pts[0] === seq[0] && pts[pts.length - 1] === seq[seq.length - 1]) corner.set(plain.fi + ':' + v, pts.slice()); }
      continue;
    }
    const ring = []; const push = (i) => { if (ring[ring.length - 1] !== i) ring.push(i); };
    for (const c of order) {
      const seq = corner.get(c.fi + ':' + v); seq.forEach(push);
      const k = ekey(v, c.q); if (!sel.has(k)) continue;
      const prof = profile.get(v + ':' + k); const from = seq[seq.length - 1];
      (prof[0] === from ? prof : prof.slice().reverse()).slice(1, -1).forEach(push);
    }
    while (ring.length > 1 && ring[0] === ring[ring.length - 1]) ring.pop();
    if (ring.length >= 3 && new Set(ring).size === ring.length) patches.push(ring.reverse());
  }
  m.f = m.f.map((f, fi) => { const out = []; for (const v of f) { const s = touched.has(v) ? corner.get(fi + ':' + v) : null; if (s) for (const x of s) { if (out[out.length - 1] !== x) out.push(x); } else out.push(v); } if (out.length > 1 && out[0] === out[out.length - 1]) out.pop(); return out; });
  const start = m.f.length; m.f.push(...strips.filter((q) => new Set(q).size >= 3).map((q) => q.filter((x, i) => x !== q[(i + 1) % q.length])), ...patches);
  removeUnused(m);
  const out = new Set(); for (let i = start; i < m.f.length; i++) out.add(i);
  return { faces: out, width: d, created: m.v.length - nv0 };
}
/** Delete points, edges or faces. what: 'verts' | 'edges' | 'faces' | 'only-faces'. */
export function deleteSelection(m, sel, what = sel.mode === 'vert' ? 'verts' : sel.mode === 'edge' ? 'edges' : 'faces') {
  if (what === 'verts') { const vs = selectedVerts(m, sel); m.f = m.f.filter((f) => !f.some((i) => vs.has(i))); }
  else if (what === 'edges') { const ks = sel.mode === 'edge' ? sel.edges : convertSelection(m, sel, 'edge').edges; m.f = m.f.filter((f) => !f.some((a, i) => ks.has(ekey(a, f[(i + 1) % f.length])))); }
  else { const fs = sel.mode === 'face' ? sel.faces : convertSelection(m, sel, 'face').faces; m.f = m.f.filter((_, i) => !fs.has(i)); }
  compact(m);
}
/** Remove edges between faces, joining the faces around them into one. Points left on a straight run are removed too. */
export function dissolveEdges(m, edges, { cleanPoints = true } = {}) {
  const em = edgeMap(m); const parent = m.f.map((_, i) => i);
  const find = (i) => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
  const touched = new Set();
  for (const k of edges) { const e = em.get(k); if (!e || e.faces.length !== 2) continue; parent[find(e.faces[0])] = find(e.faces[1]); touched.add(e.a); touched.add(e.b); }
  const groups = new Map(); m.f.forEach((_, i) => { const r = find(i); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(i); });
  const drop = new Set(); const add = [];
  for (const g of groups.values()) {
    if (g.length < 2) continue;
    const dir = new Map(); // directed edges of the region; shared ones cancel out
    for (const fi of g) { const f = m.f[fi]; for (let i = 0; i < f.length; i++) dir.set(f[i] + ',' + f[(i + 1) % f.length], [f[i], f[(i + 1) % f.length]]); }
    const next = new Map(); let ok = true;
    for (const [a, b] of dir.values()) { if (dir.has(b + ',' + a)) continue; if (next.has(a)) { ok = false; break; } next.set(a, b); }
    if (!ok || next.size < 3) continue;
    const start = next.keys().next().value; const loop = [start]; let cur = next.get(start);
    while (cur !== start && loop.length <= next.size) { loop.push(cur); cur = next.get(cur); }
    if (cur !== start || loop.length !== next.size) continue; // a region with a hole can't be one face
    g.forEach((fi) => drop.add(fi)); add.push(loop);
  }
  m.f = m.f.filter((_, i) => !drop.has(i)).concat(add);
  if (cleanPoints && touched.size) {
    const nb = neighbors(m); const gone = new Set();
    for (const v of touched) if (nb[v].length === 2) gone.add(v);
    if (gone.size) m.f = m.f.map((f) => { const out = f.filter((v) => !gone.has(v)); return out.length >= 3 ? out : f; });
  }
  compact(m);
}
/** Merge points into one. at: 'center' | 'first' | 'last'. */
export function mergeVerts(m, verts, at = 'center') {
  const list = [...verts]; if (list.length < 2) return { verts: new Set(list) };
  const target = at === 'first' ? m.v[list[0]] : at === 'last' ? m.v[list[list.length - 1]] : mul(list.reduce((s, i) => add(s, m.v[i]), [0, 0, 0]), 1 / list.length);
  const keep = list[0]; m.v[keep] = target.slice(); const set = new Set(list);
  m.f = m.f.map((f) => f.map((i) => (set.has(i) ? keep : i))); remapEdgeInfo(m, (i) => (set.has(i) ? keep : i));
  const remap = compact(m); return { verts: new Set([remap[keep]].filter((x) => x >= 0)) };
}
/** Merge points closer than dist (all of them, or only those in `only`). */
export function weld(m, dist = 1e-4, only = null) {
  const cell = Math.max(dist, 1e-9); const grid = new Map(); const rep = new Int32Array(m.v.length).map((_, i) => i);
  const keyOf = (p) => p.map((x) => Math.floor(x / cell));
  for (let i = 0; i < m.v.length; i++) {
    if (only && !only.has(i)) continue; const p = m.v[i]; const [cx, cy, cz] = keyOf(p); let found = -1;
    for (let dx = -1; dx <= 1 && found < 0; dx++) for (let dy = -1; dy <= 1 && found < 0; dy++) for (let dz = -1; dz <= 1 && found < 0; dz++) {
      const list = grid.get(`${cx + dx},${cy + dy},${cz + dz}`); if (!list) continue; for (const j of list) if (len(sub(m.v[j], p)) <= dist) { found = j; break; }
    }
    if (found >= 0) rep[i] = found; else { const k = `${cx},${cy},${cz}`; if (!grid.has(k)) grid.set(k, []); grid.get(k).push(i); }
  }
  let merged = 0; for (let i = 0; i < rep.length; i++) if (rep[i] !== i) merged++;
  if (!merged) return 0;
  m.f = m.f.map((f) => f.map((i) => rep[i])); remapEdgeInfo(m, rep); compact(m); return merged;
}
/** Make a face from points (in order around a border, or around their middle). viewDir helps choose which way it faces. */
export function fillFace(m, verts, viewDir = null) {
  const list = [...verts]; if (list.length < 3) return { faces: new Set() };
  const em = edgeMap(m); const set = new Set(list);
  // walk along open border edges between the chosen points, if they form a chain
  const bnb = new Map(list.map((v) => [v, []]));
  for (const e of em.values()) if (e.faces.length === 1 && set.has(e.a) && set.has(e.b)) { bnb.get(e.a).push(e.b); bnb.get(e.b).push(e.a); }
  let order = null;
  if (list.every((v) => bnb.get(v).length >= 1 && bnb.get(v).length <= 2)) {
    const start = list.find((v) => bnb.get(v).length === 1) ?? list[0]; order = [start]; let prev = -1, cur = start;
    while (order.length < list.length) { const nx = bnb.get(cur).find((w) => w !== prev && !order.includes(w)); if (nx === undefined) break; order.push(nx); prev = cur; cur = nx; }
    if (order.length !== list.length) order = null;
  }
  if (!order) { // sort around the middle in the best-fit plane
    const c = mul(list.reduce((s, i) => add(s, m.v[i]), [0, 0, 0]), 1 / list.length);
    let n = [0, 0, 0]; for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) { const cr = cross(sub(m.v[list[i]], c), sub(m.v[list[j]], c)); n = add(n, dot(cr, n) < 0 ? mul(cr, -1) : cr); }
    n = norm(n); if (len(n) < 0.5) n = [0, 1, 0];
    const u = norm(Math.abs(n[0]) < 0.9 ? cross(n, [1, 0, 0]) : cross(n, [0, 1, 0])), w = cross(n, u);
    order = list.slice().sort((a, b) => { const pa = sub(m.v[a], c), pb = sub(m.v[b], c); return Math.atan2(dot(pa, w), dot(pa, u)) - Math.atan2(dot(pb, w), dot(pb, u)); });
  }
  // face the same way as the neighbors: a border edge a->b in its face must run b->a in the new one
  let flip = null;
  for (let i = 0; i < order.length && flip === null; i++) {
    const a = order[i], b = order[(i + 1) % order.length]; const e = em.get(ekey(a, b)); if (!e || e.faces.length !== 1) continue;
    const f = m.f[e.faces[0]]; const ia = f.indexOf(a); flip = f[(ia + 1) % f.length] === b;
  }
  if (flip === null && viewDir) flip = dot(faceNormal({ v: m.v, f: [order] }, order), viewDir) > 0;
  if (flip) order.reverse();
  m.f.push(order); return { faces: new Set([m.f.length - 1]) };
}
export function flipFaces(m, faces) { for (const fi of faces) if (m.f[fi]) m.f[fi].reverse(); }
/** Make every face point outward (fixes inside-out parts). */
export function recalcNormals(m) {
  const em = edgeMap(m); const seen = new Uint8Array(m.f.length);
  for (let s = 0; s < m.f.length; s++) {
    if (seen[s]) continue; const comp = [s]; seen[s] = 1; const q = [s];
    while (q.length) {
      const fi = q.pop(); const f = m.f[fi];
      for (let i = 0; i < f.length; i++) {
        const a = f[i], b = f[(i + 1) % f.length]; const e = em.get(ekey(a, b)); if (e.faces.length !== 2) continue;
        const g = e.faces[0] === fi ? e.faces[1] : e.faces[0]; if (seen[g]) continue;
        const G = m.f[g]; const j = G.indexOf(a); if (G[(j + 1) % G.length] === b) G.reverse(); // neighbors must run the shared edge the other way
        seen[g] = 1; comp.push(g); q.push(g);
      }
    }
    // closed or not, the piece should face away from its middle
    const pts = new Set(); for (const fi of comp) for (const i of m.f[fi]) pts.add(i);
    const c = mul([...pts].reduce((acc, i) => add(acc, m.v[i]), [0, 0, 0]), 1 / pts.size);
    let vol = 0; for (const fi of comp) vol += dot(faceNormalRaw(m, m.f[fi]), sub(faceCenter(m, m.f[fi]), c));
    if (vol < 0) for (const fi of comp) m.f[fi].reverse();
  }
}
/** Copy faces as a separate piece (selected afterwards). */
export function duplicateFaces(m, faces) {
  const map = new Map(); const out = new Set();
  for (const fi of faces) { const f = m.f[fi]; if (!f) continue; m.f.push(f.map((i) => { let j = map.get(i); if (j === undefined) { j = m.v.length; m.v.push(m.v[i].slice()); map.set(i, j); } return j; })); out.add(m.f.length - 1); }
  return { faces: out };
}
/** Take faces out into their own mesh (removes them from m). */
export function separateFaces(m, faces) {
  const part = { v: m.v.map((p) => p.slice()), f: [...faces].filter((fi) => m.f[fi]).map((fi) => m.f[fi].slice()) };
  m.f = m.f.filter((_, i) => !faces.has(i)); compact(m); compact(part); return part;
}
/** Even out bumps in the selected points (or everywhere). */
export function smoothVerts(m, verts = null, iterations = 1, factor = 0.5, { keepBorder = true } = {}) {
  const nb = neighbors(m); const em = keepBorder ? edgeMap(m) : null; const border = new Uint8Array(m.v.length);
  if (em) for (const e of em.values()) if (e.faces.length === 1) border[e.a] = border[e.b] = 1;
  const list = verts ? [...verts] : m.v.map((_, i) => i);
  for (let it = 0; it < iterations; it++) {
    const next = new Map();
    for (const i of list) { if (border[i] || !nb[i].length) continue; const avg = mul(nb[i].reduce((s, j) => add(s, m.v[j]), [0, 0, 0]), 1 / nb[i].length); next.set(i, lerp(m.v[i], avg, factor)); }
    for (const [i, p] of next) m.v[i] = p;
  }
}
/** For each point, its mirror image across the plane at 0 on an axis (-1 when there is none). */
export function mirrorMap(m, axis = 'x', tol = 1e-4) {
  const a = AX[axis] ?? 0; const grid = new Map(); const key = (p) => p.map((x) => Math.round(x / tol)).join(',');
  m.v.forEach((p, i) => grid.set(key(p), i));
  return m.v.map((p) => { const q = p.slice(); q[a] = -q[a]; const j = grid.get(key(q)); return j === undefined ? -1 : j; });
}

/* ============================== Smooth subdivision (Catmull-Clark) ============================== */
/** Creased edges keep their shape for some levels of smoothing: crease 1 = always sharp, 0.5 = sharp for one and a half levels. */
const creaseLevels = (c) => (c >= 0.999 ? Infinity : Math.max(0, c) * 3);
export function catmullClark(m, levels = 1, { smooth = true } = {}) {
  let cur = m;
  let sharp = new Map(), hard = new Map(); // edge key -> sharpness in levels; edge key -> hard (1) or soft (-1)
  if (m.ed) for (const [k, d] of m.ed) { if (d.c > 0) sharp.set(k, creaseLevels(d.c)); if (d.h) hard.set(k, d.h); }
  for (let l = 0; l < levels; l++) {
    const V = cur.v, F = cur.f; const nv = V.length; const em = edgeMap(cur); const ek = [...em.keys()]; const eIndex = new Map(ek.map((k, i) => [k, nv + i]));
    const fp = F.map((f) => faceCenter(cur, f));
    const vfaces = vertexFaces(cur); const vedges = Array.from({ length: nv }, () => []);
    for (const [k, e] of em) { vedges[e.a].push(k); vedges[e.b].push(k); }
    const sOf = (k) => { const e = em.get(k); return e.faces.length !== 2 ? Infinity : sharp.get(k) || 0; }; // open borders are always sharp
    const ep = ek.map((k) => {
      const e = em.get(k); const mid = lerp(V[e.a], V[e.b], 0.5); const s = sOf(k); if (!smooth || s >= 1) return mid;
      const sm = mul(add(add(V[e.a], V[e.b]), add(fp[e.faces[0]], fp[e.faces[1]])), 0.25); return s > 0 ? lerp(sm, mid, s) : sm;
    });
    const vp = V.map((p, i) => {
      if (!smooth || !vfaces[i].length) return p.slice();
      const n = vedges[i].length;
      const smoothRule = () => {
        if (n < 3) return p.slice();
        const Fa = mul(vfaces[i].reduce((acc, fi) => add(acc, fp[fi]), [0, 0, 0]), 1 / vfaces[i].length);
        const Ra = mul(vedges[i].reduce((acc, k) => { const e = em.get(k); return add(acc, lerp(V[e.a], V[e.b], 0.5)); }, [0, 0, 0]), 1 / n);
        return mul(add(add(Fa, mul(Ra, 2)), mul(p, n - 3)), 1 / n);
      };
      const sh = []; let sum = 0, inf = false;
      for (const k of vedges[i]) { const s = sOf(k); if (s > 0) { sh.push(k); if (s === Infinity) inf = true; else sum += s; } }
      if (sh.length < 2) return smoothRule(); // no crease, or a crease that fades out here
      let hardP;
      if (sh.length === 2) { const o = sh.map((k) => { const e = em.get(k); return V[e.a === i ? e.b : e.a]; }); hardP = mul(add(mul(p, 6), add(o[0], o[1])), 1 / 8); } // along the crease
      else hardP = p.slice(); // a corner
      const vs = inf ? Infinity : sum / sh.length;
      return vs >= 1 ? hardP : lerp(smoothRule(), hardP, vs);
    });
    const v = vp.concat(ep, fp); const f = []; const base = nv + ek.length;
    F.forEach((face, fi) => { const k = face.length; for (let i = 0; i < k; i++) f.push([face[i], eIndex.get(ekey(face[i], face[(i + 1) % k])), base + fi, eIndex.get(ekey(face[(i - 1 + k) % k], face[i]))]); });
    let uv = null, fuN = null;
    if (hasUV(cur)) { // each face's UVs split straight: corners keep theirs, edges take the middle, the face its average
      uv = cur.uv.map((q) => q.slice()); fuN = []; const mid = new Map();
      const midOf = (a, b) => { const key = a < b ? a * 4194304 + b : b * 4194304 + a; let j = mid.get(key); if (j === undefined) { j = uv.length; uv.push(lerp2(cur.uv[a], cur.uv[b])); mid.set(key, j); } return j; };
      F.forEach((face, fi) => { const cu = cur.fu[fi]; const k = face.length; const c = uv.length; uv.push([cu.reduce((s, j) => s + cur.uv[j][0], 0) / k, cu.reduce((s, j) => s + cur.uv[j][1], 0) / k]); for (let i = 0; i < k; i++) fuN.push([cu[i], midOf(cu[i], cu[(i + 1) % k]), c, midOf(cu[(i - 1 + k) % k], cu[i])]); });
    }
    const nsharp = new Map(), nhard = new Map(); // both halves of a split edge keep what is left of its crease, and its hardness
    if (sharp.size || hard.size) for (const k of ek) {
      const s = sharp.get(k), hf = hard.get(k); if (!s && !hf) continue; const e = em.get(k), mi = eIndex.get(k);
      if (s) { const s2 = s === Infinity ? Infinity : s - 1; if (s2 > 0) { nsharp.set(ekey(e.a, mi), s2); nsharp.set(ekey(mi, e.b), s2); } }
      if (hf) { nhard.set(ekey(e.a, mi), hf); nhard.set(ekey(mi, e.b), hf); }
    }
    sharp = nsharp; hard = nhard;
    cur = uv ? { v, f, uv, fu: fuN } : { v, f };
  }
  if (cur === m) return cloneMesh(m);
  if (cur.uv) cur.uvFresh = true; // its UVs were split along with it (tools need not carry them over)
  if (sharp.size || hard.size) {
    cur.ed = new Map(); for (const [k, s] of sharp) cur.ed.set(k, { c: s === Infinity ? 1 : Math.min(0.99, s / 3), h: 0 });
    for (const [k, hf] of hard) { const d = cur.ed.get(k); if (d) d.h = hf; else cur.ed.set(k, { c: 0, h: hf }); }
  }
  return cur;
}
/** Subdivide until the mesh has about `target` points (for sculpting). */
export function addDetail(m, target = 20000, smooth = true) {
  let cur = m; while (cur.v.length * 3.6 < target && cur.v.length < 400000) cur = catmullClark(cur, 1, { smooth });
  return cur;
}

/* ============================== Smooth noise (for Displace) ============================== */
function makeNoise(seed = 1) {
  const p = new Uint8Array(512); const r = (() => { let a = (seed * 2654435761) >>> 0; return () => ((a = (a + 0x6d2b79f5) >>> 0), (((a ^ (a >>> 15)) * (a | 1)) >>> 0) / 4294967296); })();
  const perm = Array.from({ length: 256 }, (_, i) => i); for (let i = 255; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [perm[i], perm[j]] = [perm[j], perm[i]]; }
  for (let i = 0; i < 512; i++) p[i] = perm[i & 255];
  const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10); const L = (a, b, t) => a + t * (b - a);
  const grad = (h, x, y, z) => { const u = h < 8 ? x : y, v = h < 4 ? y : h === 12 || h === 14 ? x : z; return ((h & 1) ? -u : u) + ((h & 2) ? -v : v); };
  return (x, y, z) => {
    const X = Math.floor(x) & 255, Y = Math.floor(y) & 255, Z = Math.floor(z) & 255; x -= Math.floor(x); y -= Math.floor(y); z -= Math.floor(z);
    const u = fade(x), v = fade(y), w = fade(z); const A = p[X] + Y, AA = p[A] + Z, AB = p[A + 1] + Z, B = p[X + 1] + Y, BA = p[B] + Z, BB = p[B + 1] + Z;
    return L(L(L(grad(p[AA] & 15, x, y, z), grad(p[BA] & 15, x - 1, y, z), u), L(grad(p[AB] & 15, x, y - 1, z), grad(p[BB] & 15, x - 1, y - 1, z), u), v),
      L(L(grad(p[AA + 1] & 15, x, y, z - 1), grad(p[BA + 1] & 15, x - 1, y, z - 1), u), L(grad(p[AB + 1] & 15, x, y - 1, z - 1), grad(p[BB + 1] & 15, x - 1, y - 1, z - 1), u), v), w);
  };
}
/** Area-weighted point normals. */
export function pointNormals(m) {
  const out = m.v.map(() => [0, 0, 0]);
  for (const f of m.f) { const n = faceNormalRaw(m, f); for (const i of f) { const o = out[i]; o[0] += n[0]; o[1] += n[1]; o[2] += n[2]; } }
  return out.map(norm);
}

/* ============================== Modifiers ============================== */
// Non-destructive changes applied on top of a shape, in order. Each takes a mesh and returns a mesh.
export const MODIFIERS = {
  subdivide: { label: 'Smooth (subdivide)', icon: 'circle-dot', params: { levels: 2, smooth: true }, desc: 'Rounds the shape by splitting every face. Two levels is a good start.' },
  mirror: { label: 'Mirror', icon: 'flip-horizontal-2', params: { axis: 'x', merge: true }, desc: 'Model one half; the other half follows.' },
  array: { label: 'Repeat (array)', icon: 'copy', params: { count: 3, axis: 'x', gap: 0.2 }, desc: 'Copies in a row, like fence posts or stairs.' },
  solidify: { label: 'Thickness', icon: 'layers', params: { thickness: 0.05 }, desc: 'Gives thin surfaces a real thickness.' },
  bend: { label: 'Bend', icon: 'spline', params: { angle: 90, axis: 'x' }, desc: 'Curves the shape along an axis.' },
  twist: { label: 'Twist', icon: 'rotate-cw', params: { angle: 90, axis: 'y' }, desc: 'Twists the shape around an axis.' },
  taper: { label: 'Taper', icon: 'triangle', params: { amount: 0.5, axis: 'y' }, desc: 'Makes one end smaller than the other.' },
  displace: { label: 'Bumpy surface', icon: 'mountain', params: { strength: 0.08, scale: 2, seed: 1 }, desc: 'Natural bumps, like rock or bark.' },
  smooth: { label: 'Relax', icon: 'waves', params: { iterations: 4, factor: 0.5 }, desc: 'Evens out lumps without adding detail.' },
  weld: { label: 'Merge close points', icon: 'merge', params: { distance: 0.001 }, desc: 'Joins points that sit on top of each other.' },
  flare: { label: 'Flare', icon: 'cone', params: { start: 1, end: 0.6, curve: 0.3, axis: 'y' }, desc: 'Widens or narrows the shape from one end to the other, with a bulge (or a pinch) in the middle: vases, columns, tree trunks.' },
  squash: { label: 'Squash and stretch', icon: 'shrink', params: { amount: -0.4, expand: 1, axis: 'y', base: true }, desc: 'Squashes or stretches the shape along an axis and bulges it out the other ways, so it keeps its volume.' },
  wave: { label: 'Wave', icon: 'waves', params: { amplitude: 0.15, length: 1, offset: 0, axis: 'x', up: 'z', pin: false }, labels: { axis: 'Along', up: 'Moves' }, desc: 'Ripples the shape like a wave: flags, cloth, water, tentacles.' },
  lattice: { label: 'Lattice', icon: 'grid-3x3', params: {}, custom: true, desc: 'A cage of points around the shape: move the points and the shape bends smoothly with them.' },
  path: { label: 'Follow a curve', icon: 'route', params: { axis: 'x', fit: true, offset: 0, twist: 0 }, custom: true, labels: { axis: 'Length along' }, desc: 'Bends the shape along a curve, like a train on its track or a cable along a wall. It follows when the curve changes.' },
};
export const MOD_PARAM_LABELS = { levels: 'Levels', smooth: 'Round (not just split)', axis: 'Axis', merge: 'Join at the middle', count: 'Count', gap: 'Gap', thickness: 'Thickness', angle: 'Angle', amount: 'Amount', strength: 'Strength', scale: 'Size of bumps', seed: 'Variation', iterations: 'Passes', factor: 'Strength', distance: 'Distance', start: 'Size at the start', end: 'Size at the end', curve: 'Bulge', expand: 'Bulge out', base: 'Keep the bottom in place', amplitude: 'Height', length: 'Wavelength', offset: 'Shift', up: 'Moves', pin: 'Keep the start still', fit: 'Stretch along the whole curve', twist: 'Twist' };

/* ---------- Lattice: an open uniform B-spline volume over a box (a Bezier volume up to 4 points a side) ----------
   Its rest points sit at the Greville spots, so moving every point the same way moves (or turns, or scales) the shape exactly.
   A lattice modifier is { div: [x, y, z], box: { min, max }, pts: [dx, dy, dz, ...] } with offsets in the shape's own space. */
export const latticeDiv = (d) => [0, 1, 2].map((i) => Math.max(2, Math.min(10, Math.round(+(Array.isArray(d) ? d[i] : 3)) || 2)));
function latticeKnots(n) { const d = Math.min(3, n - 1); const inner = n - d - 1; const k = []; for (let i = 0; i <= d; i++) k.push(0); for (let i = 1; i <= inner; i++) k.push(i / (inner + 1)); for (let i = 0; i <= d; i++) k.push(1); return { k, d }; }
/** Where the n points along one side rest, from 0 to 1. */
export function latticeRest(n) { const { k, d } = latticeKnots(n); const out = []; for (let i = 0; i < n; i++) { let s = 0; for (let j = 1; j <= d; j++) s += k[i + j]; out.push(s / d); } return out; }
function latticeBasis(n, t, K) {
  const { k, d } = K; t = Math.min(1, Math.max(0, t)); const N = new Float64Array(n);
  let s = d; while (s < n - 1 && t >= k[s + 1]) s++;
  const Nd = new Float64Array(d + 1), left = new Float64Array(d + 1), right = new Float64Array(d + 1); Nd[0] = 1;
  for (let j = 1; j <= d; j++) { left[j] = t - k[s + 1 - j]; right[j] = k[s + j] - t; let saved = 0; for (let r = 0; r < j; r++) { const tmp = Nd[r] / (right[r + 1] + left[j - r]); Nd[r] = saved + right[r + 1] * tmp; saved = left[j - r] * tmp; } Nd[j] = saved; }
  for (let j = 0; j <= d; j++) N[s - d + j] = Nd[j];
  return N;
}
/** How much each of the n points along a side pulls at t (0 to 1). */
export function latticeWeights(n, t) { return Array.from(latticeBasis(n, t, latticeKnots(n))); }
/** p → where the lattice moves it (points outside the box move with its nearest side). */
export function latticeField(box, div, off) {
  const [nu, nv, nw] = latticeDiv(div); const mn = box.min, sz = [0, 1, 2].map((i) => Math.max(1e-9, box.max[i] - mn[i]));
  const Ku = latticeKnots(nu), Kv = latticeKnots(nv), Kw = latticeKnots(nw);
  return (q) => {
    const Bu = latticeBasis(nu, (q[0] - mn[0]) / sz[0], Ku), Bv = latticeBasis(nv, (q[1] - mn[1]) / sz[1], Kv), Bw = latticeBasis(nw, (q[2] - mn[2]) / sz[2], Kw);
    let dx = 0, dy = 0, dz = 0;
    for (let i = 0; i < nu; i++) { if (!Bu[i]) continue; for (let j = 0; j < nv; j++) { const bij = Bu[i] * Bv[j]; if (!bij) continue; for (let k = 0; k < nw; k++) { const b = bij * Bw[k]; if (!b) continue; const o = ((i * nv + j) * nw + k) * 3; dx += b * (off[o] || 0); dy += b * (off[o + 1] || 0); dz += b * (off[o + 2] || 0); } } }
    return [q[0] + dx, q[1] + dy, q[2] + dz];
  };
}
/** The box a new lattice gets: the shape's bounds with a little room. */
export function latticeBox(m) { const b = bounds(m); const pad = Math.max(1e-3, Math.max(...b.size) * 0.02); return { min: b.min.map((x) => x - pad), max: b.max.map((x) => x + pad) }; }

export function applyModifiers(base, mods = []) {
  let m = cloneMesh(base);
  for (const mod of mods || []) {
    if (!mod || mod.enabled === false || !MODIFIERS[mod.type]) continue;
    const p = { ...MODIFIERS[mod.type].params, ...mod };
    try { m = MOD_FN[mod.type](m, p) || m; } catch (e) { console.warn('Modifier failed', mod.type, e); }
    if (m.f.length > 1500000) break; // safety: stop before the computer runs out of memory
  }
  return m;
}
const MOD_FN = {
  subdivide(m, p) { const levels = Math.max(0, Math.min(5, Math.round(p.levels))); let budget = m.f.length; let l = 0; while (l < levels && budget * 4 < 1200000) { budget *= 4; l++; } return catmullClark(m, l, { smooth: p.smooth !== false }); },
  mirror(m, p) {
    const a = AX[p.axis] ?? 0; const tol = 1e-4; const n = m.v.length; const map = new Int32Array(n);
    const v = m.v.map((q) => q.slice());
    for (let i = 0; i < n; i++) { if (p.merge !== false && Math.abs(m.v[i][a]) <= tol) { map[i] = i; v[i][a] = 0; } else { const q = m.v[i].slice(); q[a] = -q[a]; map[i] = v.length; v.push(q); } }
    const f = m.f.map((x) => x.slice()); const uvOn = hasUV(m); const fu = uvOn ? m.fu.map((x) => x.slice()) : null; const uv = uvOn ? m.uv.map((q) => q.slice()) : null; const copyOf = new Map();
    m.f.forEach((face, fi) => { // the mirrored half lies on the same UVs (with its own UV points, joined to the original along the middle)
      if (face.every((i) => map[i] === i)) return; f.push(face.map((i) => map[i]).reverse());
      if (uvOn) fu.push(m.fu[fi].map((j, k) => { if (map[face[k]] === face[k]) return j; let c = copyOf.get(j); if (c === undefined) { c = uv.length; uv.push(m.uv[j].slice()); copyOf.set(j, c); } return c; }).reverse());
    });
    const out = { v, f }; if (uvOn) { out.uv = uv; out.fu = fu; }
    if (m.ed?.size) { out.ed = new Map(); for (const [k, d] of m.ed) { const [x, y] = ekeyVerts(k); out.ed.set(k, { ...d }); out.ed.set(ekey(map[x], map[y]), { ...d }); } }
    return out;
  },
  array(m, p) {
    const count = Math.max(1, Math.min(200, Math.round(p.count))); const a = AX[p.axis] ?? 0; const b = bounds(m); const step = b.size[a] + (+p.gap || 0);
    const out = { v: [], f: [] }; const uvOn = hasUV(m); if (uvOn) { out.uv = []; out.fu = []; } // every copy lies on the same UVs
    for (let c = 0; c < count; c++) { const o = out.v.length, uo = uvOn ? out.uv.length : 0; for (const q of m.v) { const r = q.slice(); r[a] += step * c; out.v.push(r); } if (uvOn) for (const q of m.uv) out.uv.push(q.slice()); m.f.forEach((face, fi) => { out.f.push(face.map((i) => i + o)); if (uvOn) out.fu.push(m.fu[fi].map((j) => j + uo)); }); }
    return out;
  },
  solidify(m, p) {
    const t = +p.thickness || 0; if (!t) return m; const n = m.v.length; const pn = pointNormals(m); const em = edgeMap(m);
    const v = m.v.concat(m.v.map((q, i) => sub(q, mul(pn[i], t)))); const f = m.f.map((x) => x.slice()); const uvOn = hasUV(m); const fu = uvOn ? m.fu.map((x) => x.slice()) : null;
    const U = uvOn ? m.uv.length : 0;
    m.f.forEach((face, fi) => { f.push(face.map((i) => i + n).reverse()); if (uvOn) fu.push(m.fu[fi].map((j) => j + U).reverse()); }); // the back lies on the front's UVs (its own UV points)
    for (const e of em.values()) {
      if (e.faces.length !== 1) continue; const fi = e.faces[0]; const face = m.f[fi]; const ia = face.indexOf(e.a);
      const [a, b] = face[(ia + 1) % face.length] === e.b ? [e.a, e.b] : [e.b, e.a];
      f.push([b, a, a + n, b + n]); if (uvOn) { const ua = m.fu[fi][face.indexOf(a)], ub = m.fu[fi][face.indexOf(b)]; fu.push([ub, ua, ua + U, ub + U]); } // a thin strip along the border's UVs
    }
    return uvOn ? { v, f, uv: m.uv.concat(m.uv).map((q) => q.slice()), fu } : { v, f };
  },
  bend(m, p) {
    const ang = ((+p.angle || 0) * Math.PI) / 180; if (Math.abs(ang) < 1e-6) return m;
    const a = AX[p.axis] ?? 0, up = a === 1 ? 2 : 1; const b = bounds(m); const L = b.size[a] || 1; const R = L / ang; const c0 = b.center[a], u0 = b.center[up];
    m.v = m.v.map((q) => { const th = (q[a] - c0) / R; const dy = q[up] - u0; const r = q.slice(); r[a] = c0 + Math.sin(th) * (R - dy); r[up] = u0 + R - Math.cos(th) * (R - dy); return r; });
    return m;
  },
  twist(m, p) {
    const ang = ((+p.angle || 0) * Math.PI) / 180; const a = AX[p.axis] ?? 1; const u = (a + 1) % 3, w = (a + 2) % 3; const b = bounds(m); const L = b.size[a] || 1;
    m.v = m.v.map((q) => { const th = ((q[a] - b.min[a]) / L - 0.5) * ang; const x = q[u] - b.center[u], z = q[w] - b.center[w]; const r = q.slice(); r[u] = b.center[u] + x * Math.cos(th) - z * Math.sin(th); r[w] = b.center[w] + x * Math.sin(th) + z * Math.cos(th); return r; });
    return m;
  },
  taper(m, p) {
    const k = +p.amount || 0; const a = AX[p.axis] ?? 1; const u = (a + 1) % 3, w = (a + 2) % 3; const b = bounds(m); const L = b.size[a] || 1;
    m.v = m.v.map((q) => { const t = (q[a] - b.min[a]) / L; const s = Math.max(0, 1 - k * t); const r = q.slice(); r[u] = b.center[u] + (q[u] - b.center[u]) * s; r[w] = b.center[w] + (q[w] - b.center[w]) * s; return r; });
    return m;
  },
  displace(m, p) {
    const noise = makeNoise(Math.round(+p.seed || 1)); const s = +p.scale || 1; const k = +p.strength || 0; const pn = pointNormals(m);
    m.v = m.v.map((q, i) => { let h = 0, amp = 1, fr = s, tot = 0; for (let o = 0; o < 4; o++) { h += noise(q[0] * fr + 11.3, q[1] * fr + 7.1, q[2] * fr + 3.7) * amp; tot += amp; amp *= 0.5; fr *= 2.03; } return add(q, mul(pn[i], (h / tot) * k * 2)); });
    return m;
  },
  smooth(m, p) { smoothVerts(m, null, Math.max(1, Math.min(50, Math.round(p.iterations))), Math.max(0, Math.min(1, +p.factor)), { keepBorder: true }); return m; },
  weld(m, p) { weld(m, Math.max(1e-6, +p.distance || 0.001)); return m; },
  flare(m, p) {
    const s0 = Number.isFinite(+p.start) ? +p.start : 1, s1 = Number.isFinite(+p.end) ? +p.end : 1, c = +p.curve || 0; if (s0 === 1 && s1 === 1 && !c) return m;
    const a = AX[p.axis] ?? 1; const u = (a + 1) % 3, w = (a + 2) % 3; const b = bounds(m); const L = b.size[a] || 1;
    m.v = m.v.map((q) => { const t = (q[a] - b.min[a]) / L; const s = Math.max(0, s0 + (s1 - s0) * t + c * Math.sin(Math.PI * t)); const r = q.slice(); r[u] = b.center[u] + (q[u] - b.center[u]) * s; r[w] = b.center[w] + (q[w] - b.center[w]) * s; return r; });
    return m;
  },
  squash(m, p) {
    const k = Math.max(-0.95, +p.amount || 0); if (!k) return m; const a = AX[p.axis] ?? 1; const u = (a + 1) % 3, w = (a + 2) % 3; const b = bounds(m); const L = b.size[a] || 1;
    const base = p.base !== false ? b.min[a] : b.center[a]; const e = Math.max(0, Number.isFinite(+p.expand) ? +p.expand : 1); const full = 1 / Math.sqrt(1 + k) - 1; // the width that keeps the volume
    m.v = m.v.map((q) => { const t = (q[a] - b.min[a]) / L; const s = Math.max(0, 1 + full * e * (0.35 + 0.65 * Math.sin(Math.PI * t))); const r = q.slice(); r[a] = base + (q[a] - base) * (1 + k); r[u] = b.center[u] + (q[u] - b.center[u]) * s; r[w] = b.center[w] + (q[w] - b.center[w]) * s; return r; });
    return m;
  },
  wave(m, p) {
    const A = +p.amplitude || 0; if (!A) return m; const a = AX[p.axis] ?? 0; let d = AX[p.up] ?? 2; if (d === a) d = (a + 2) % 3;
    const b = bounds(m); const L = Math.max(1e-4, +p.length || 1); const off = +p.offset || 0; const size = b.size[a] || 1;
    m.v = m.v.map((q) => { const x = q[a] - b.min[a]; const amp = p.pin ? A * Math.min(1, x / size) : A; const r = q.slice(); r[d] += amp * Math.sin((x / L + off) * Math.PI * 2); return r; });
    return m;
  },
  lattice(m, p) {
    const off = p.pts; if (!p.box || !Array.isArray(off) || !off.length || !off.some((x) => x)) return m; // nothing moved yet
    const move = latticeField(p.box, p.div, off); m.v = m.v.map(move); return m;
  },
  path(m, p) {
    const P = p.path?.pts; if (!Array.isArray(P) || P.length < 2) return m;
    const closed = !!p.path.closed && P.length > 2; const pts = closed ? [...P, P[0]] : P; const n = pts.length;
    const S = new Float64Array(n); for (let i = 1; i < n; i++) S[i] = S[i - 1] + len(sub(pts[i], pts[i - 1])); const total = S[n - 1]; if (total < 1e-6) return m;
    const T = pts.map((_, i) => norm(sub(pts[closed && i === n - 1 ? 1 : Math.min(n - 1, i + 1)], pts[closed && i === 0 ? n - 2 : Math.max(0, i - 1)])));
    let N0 = Math.abs(T[0][1]) < 0.95 ? [0, 1, 0] : [1, 0, 0]; N0 = norm(sub(N0, mul(T[0], dot(N0, T[0])))); // up, as far as the curve allows
    const Nn = [N0]; for (let i = 1; i < n; i++) { const pr = Nn[i - 1]; const v = sub(pr, mul(T[i], dot(pr, T[i]))); const l = len(v); Nn.push(l > 1e-8 ? mul(v, 1 / l) : pr); } // carried along without twisting
    const a = AX[p.axis] ?? 0; const up = a === 1 ? 2 : 1; const side = 3 - a - up; const e = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]; const sgn = dot(cross(e[a], e[up]), e[side]) < 0 ? -1 : 1;
    const b = bounds(m); const Lsh = b.size[a] || 1; const scale = p.fit !== false ? total / Lsh : 1; const off = (+p.offset || 0) * total; const tw = ((+p.twist || 0) * Math.PI) / 180;
    m.v = m.v.map((q) => {
      let s = (q[a] - b.min[a]) * scale + off; if (closed) s = ((s % total) + total) % total;
      let pos, t0, n0;
      if (s <= 0) { pos = add(pts[0], mul(T[0], s)); t0 = T[0]; n0 = Nn[0]; }
      else if (s >= total) { pos = add(pts[n - 1], mul(T[n - 1], s - total)); t0 = T[n - 1]; n0 = Nn[n - 1]; }
      else { let lo = 0, hi = n - 1; while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (S[mid] <= s) lo = mid; else hi = mid; } const f = (s - S[lo]) / ((S[hi] - S[lo]) || 1); pos = lerp(pts[lo], pts[hi], f); t0 = norm(lerp(T[lo], T[hi], f)); n0 = lerp(Nn[lo], Nn[hi], f); }
      n0 = norm(sub(n0, mul(t0, dot(n0, t0)))); const b0 = cross(t0, n0);
      const y = q[up] - b.center[up], z = (q[side] - b.center[side]) * sgn; const ang = tw * (s / total); const c = Math.cos(ang), si = Math.sin(ang);
      return add(add(pos, mul(n0, y * c - z * si)), mul(b0, y * si + z * c));
    });
    return m;
  },
};
