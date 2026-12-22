// Sculpt mode for Enterprise 3D and Enterprise Engine: push, pull, smooth and pinch a detailed surface with brushes, like clay.
// Brushes work on a live copy of the points (typed arrays), a spatial grid finds the points under the brush and a
// one-pixel depth picture finds where the brush touches the shape. Every finished stroke is saved as one undo step.
import * as THREE from 'three';
import { LineSegments2, LineSegmentsGeometry, LineMaterial } from 'three/addons';
import { h, injectCSS, clamp, mod } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { button, slider, toast, toggle } from '../../core/ui.js';
import * as M from './mesh.js';
import { baseMesh, meshGeometry, PRIMITIVES } from './build.js';
import { DEPTH_VS, DEPTH_FS } from './edit-mode.js';

export const BRUSHES = {
  draw: { label: 'Draw', icon: 'pencil', strength: 0.5, desc: 'Raise the surface where you paint. Hold Ctrl to dig in.' },
  clay: { label: 'Clay', icon: 'layers', strength: 0.5, desc: 'Build up flat layers, like pressing on clay. Hold Ctrl to carve.' },
  smooth: { label: 'Smooth', icon: 'waves', strength: 0.5, desc: 'Even out bumps. Hold Shift with any brush to smooth.' },
  grab: { label: 'Grab', icon: 'hand', strength: 1, desc: 'Pull a whole area to a new place.' },
  inflate: { label: 'Inflate', icon: 'circle-plus', strength: 0.5, desc: 'Puff the surface out. Hold Ctrl to shrink it.' },
  flatten: { label: 'Flatten', icon: 'minus', strength: 0.5, desc: 'Level the surface. Hold Ctrl to add contrast.' },
  pinch: { label: 'Pinch', icon: 'shrink', strength: 0.5, desc: 'Pull the surface together for sharp edges. Hold Ctrl to spread it.' },
  crease: { label: 'Crease', icon: 'slash', strength: 0.5, desc: 'Cut sharp grooves, like wrinkles. Hold Ctrl for ridges.' },
};
const ORDER = Object.keys(BRUSHES);
export const SCULPT_LIMITS = { start: 24000, soft: 150000, max: 400000 }; // faces
const SETTINGS_KEY = 'enterprise.sculpt';

const CSS = `
.sc-brushes { display: grid; grid-template-columns: repeat(4, 1fr); gap: 4px; }
.sc-brush { display: flex; flex-direction: column; align-items: center; gap: 3px; padding: 8px 2px 6px; border: 1px solid var(--line); border-radius: 8px; background: var(--bg-2); color: var(--text-2); font: inherit; font-size: 11px; cursor: pointer; position: relative; }
.sc-brush:hover { border-color: var(--line-3); color: var(--text); }
.sc-brush.on { border-color: var(--accent); color: var(--accent); background: rgba(var(--accent-rgb), .1); }
.sc-brush .sc-key { position: absolute; top: 3px; right: 5px; font-size: 9px; opacity: .5; }
.sc-bar .slider { width: 112px; margin: 0 8px; }
.sc-bar .slider-head { font-size: 11.5px; }
.sc-bar .em-title { display: inline-flex; align-items: center; gap: 5px; min-width: 64px; }
@container se-view (max-width: 760px) { .sc-bar .slider { width: 78px; margin: 0 5px; } .sc-bar .em-title { min-width: 0; } .sc-bar .em-title span { display: none; } }
@container se-view (max-width: 520px) { .sc-bar .slider { display: none; } }
.sc-tools { position: absolute; left: 8px; top: 50px; display: flex; flex-direction: column; gap: 2px; padding: 4px; background: var(--bg-1); border: 1px solid var(--line); border-radius: 10px; z-index: 3; box-shadow: 0 6px 20px rgba(0,0,0,.28); max-height: calc(100% - 110px); overflow-y: auto; }
.sc-tools .btn { width: 32px; height: 32px; padding: 0; justify-content: center; }
.sc-tools .btn.active { background: rgba(var(--accent-rgb), .16); color: var(--accent); }
.sc-axes { display: flex; gap: 4px; align-items: center; }
.sc-axes .btn { min-width: 34px; justify-content: center; }
.sc-stats { display: grid; grid-template-columns: 1fr 1fr; gap: 4px; text-align: center; }
.sc-stats b { display: block; font-size: 14px; } .sc-stats span { font-size: 11px; opacity: .65; }
`;

const fall = (t) => (t >= 1 ? 0 : 1 - t * t * (3 - 2 * t)); // soft edge: full strength in the middle, nothing at the rim
const hash3 = (x, y, z) => (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) >>> 0;
const newRev = () => Math.random().toString(36).slice(2, 10);
const pct = (v) => Math.round(v * 100) + '%';

function loadSettings() { try { return JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') || {}; } catch { return {}; } }

/** A matte clay look (a "matcap": lighting painted on a sphere), so the form reads clearly while sculpting. */
let clayTex = null;
function clayMatcap() {
  if (clayTex) return clayTex;
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d'); const img = g.createImageData(S, S);
  const nrm = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); };
  const L = nrm([-0.45, 0.6, 0.66]), L2 = nrm([0.65, -0.25, 0.45]); const base = [0.8, 0.7, 0.62];
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    let nx = ((x + 0.5) / S) * 2 - 1, ny = 1 - ((y + 0.5) / S) * 2; const r2 = nx * nx + ny * ny; if (r2 > 1) { const l = Math.sqrt(r2); nx /= l; ny /= l; }
    const nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
    const d1 = nx * L[0] + ny * L[1] + nz * L[2], d2 = Math.max(0, nx * L2[0] + ny * L2[1] + nz * L2[2]);
    const spec = Math.pow(Math.max(0, 2 * d1 * nz - L[2]), 18) * 0.2, rim = Math.pow(1 - nz, 3) * 0.16, shade = 0.2 + 0.74 * Math.max(0, d1) + 0.14 * d2;
    const o = (y * S + x) * 4; for (let k = 0; k < 3; k++) img.data[o + k] = clamp((base[k] * shade + spec + rim) * 255, 0, 255); img.data[o + 3] = 255;
  }
  g.putImageData(img, 0, 0); clayTex = new THREE.CanvasTexture(c); clayTex.colorSpace = THREE.SRGBColorSpace; return clayTex;
}

/**
 * E: the scene editor. Returns the Sculpt mode controller (same hooks as Edit mode: key, refresh, inspector, exit).
 */
export function createSculptMode(E) {
  injectCSS('sculpt-mode', CSS);
  const vp = E.vp; const canvas = vp.renderer.domElement;
  const s0 = loadSettings();
  const opt = {
    brush: ORDER.includes(s0.brush) ? s0.brush : 'draw', size: clamp(+s0.size || 60, 4, 400),
    strength: { ...Object.fromEntries(ORDER.map((b) => [b, BRUSHES[b].strength])), ...(s0.strength || {}) },
    sym: { x: true, y: false, z: false, ...(s0.sym || {}) }, front: s0.front !== false, clay: s0.clay !== false,
  };
  const saveSettings = () => { try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(opt)); } catch { } };

  let id = null, heldRev = null, fStr = null, mesh = null, origMat = null, clayMat = null, barEl = null, toolsEl = null;
  // The live shape: points P, point normals N, triangles T, per-triangle normals, point→triangle and point→neighbor lists.
  let P = null, N = null, T = null, triN = null, VT = null, VTo = null, NB = null, NBo = null, nv = 0, nt = 0, geo = null;
  let G = null, drift = 0, bStamp = null, stampQ = 0; // spatial grid of points
  let nStamp = null, tStamp = null, stampN = 0;
  let qList = new Uint32Array(4096), qD = new Float32Array(4096), qW = new Float32Array(4096), qn = 0; // points under the brush
  let moved = new Uint32Array(4096), mn = 0; // points moved by the current dab
  let touched = new Uint32Array(8192), tn = 0; // points to send to the graphics card
  let tlist = new Uint32Array(8192), tmp3 = new Float32Array(4096 * 3);
  let stroke = null, pendingMove = null, pendingHover = null, lastHoverHit = null;
  const rec = () => (id ? E.rec(id) : null); const obj = () => (id ? vp.objects.get(id) : null);
  const grow = (a, n, T2) => { if (a.length >= n) return a; const b = new T2(Math.max(n, a.length * 2)); b.set(a); return b; };

  /* ---------- Loading a shape into typed arrays ---------- */
  function load(m, g) {
    mesh = m; fStr = g?.kind === 'mesh' && g.f ? g.f : M.encodeMesh(m).f; heldRev = g?.rev ?? null;
    nv = m.v.length; P = new Float32Array(nv * 3); for (let i = 0; i < nv; i++) { const p = m.v[i]; P[i * 3] = p[0]; P[i * 3 + 1] = p[1]; P[i * 3 + 2] = p[2]; }
    const tris = []; for (const f of m.f) { if (f.length === 3) tris.push(f[0], f[1], f[2]); else for (const t of M.triangulate(m, f)) tris.push(t[0], t[1], t[2]); }
    T = Uint32Array.from(tris); nt = T.length / 3;
    VTo = new Uint32Array(nv + 1); for (let i = 0; i < T.length; i++) VTo[T[i] + 1]++; for (let i = 0; i < nv; i++) VTo[i + 1] += VTo[i];
    VT = new Uint32Array(T.length); { const fill = VTo.slice(0, nv); for (let t = 0; t < nt; t++) for (let k = 0; k < 3; k++) VT[fill[T[t * 3 + k]]++] = t; }
    const nb = Array.from({ length: nv }, () => []);
    for (const f of m.f) for (let i = 0; i < f.length; i++) { const a = f[i], b = f[(i + 1) % f.length]; if (!nb[a].includes(b)) nb[a].push(b); if (!nb[b].includes(a)) nb[b].push(a); }
    NBo = new Uint32Array(nv + 1); for (let i = 0; i < nv; i++) NBo[i + 1] = NBo[i] + nb[i].length; NB = new Uint32Array(NBo[nv]); for (let i = 0; i < nv; i++) NB.set(nb[i], NBo[i]);
    triN = new Float32Array(nt * 3); N = new Float32Array(nv * 3); nStamp = new Uint32Array(nv); tStamp = new Uint32Array(nt); stampN = 0; allNormals();
    geo?.dispose(); geo = new THREE.BufferGeometry(); geo.setIndex(new THREE.BufferAttribute(T, 1));
    geo.setAttribute('position', new THREE.BufferAttribute(P, 3).setUsage(THREE.DynamicDrawUsage)); geo.setAttribute('normal', new THREE.BufferAttribute(N, 3).setUsage(THREE.DynamicDrawUsage)); geo.setAttribute('uv', boxUV());
    geo.computeBoundingSphere(); geo.computeBoundingBox();
    const o = obj(); if (o?.isMesh) { if (o.geometry !== geo) o.geometry.dispose(); o.geometry = geo; o.frustumCulled = false; }
    buildGrid(); vp.request();
  }
  function boxUV() { const uv = new Float32Array(nv * 2); for (let i = 0; i < nv; i++) { const ax = Math.abs(N[i * 3]), ay = Math.abs(N[i * 3 + 1]), az = Math.abs(N[i * 3 + 2]); const [a, b] = ax >= ay && ax >= az ? [2, 1] : ay >= az ? [0, 2] : [0, 1]; uv[i * 2] = P[i * 3 + a]; uv[i * 2 + 1] = P[i * 3 + b]; } return new THREE.BufferAttribute(uv, 2); }
  /** Puts the live points back into the editable mesh (before a change of faces, like adding detail). */
  function syncMesh() { for (let i = 0; i < nv; i++) { const p = mesh.v[i]; p[0] = P[i * 3]; p[1] = P[i * 3 + 1]; p[2] = P[i * 3 + 2]; } }

  /* ---------- Normals ---------- */
  function triNormal(t) {
    const a = T[t * 3] * 3, b = T[t * 3 + 1] * 3, c = T[t * 3 + 2] * 3;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    triN[t * 3] = uy * vz - uz * vy; triN[t * 3 + 1] = uz * vx - ux * vz; triN[t * 3 + 2] = ux * vy - uy * vx;
  }
  function pointNormal(v) {
    let x = 0, y = 0, z = 0; for (let j = VTo[v]; j < VTo[v + 1]; j++) { const t = VT[j] * 3; x += triN[t]; y += triN[t + 1]; z += triN[t + 2]; }
    const l = Math.hypot(x, y, z); if (l > 0) { N[v * 3] = x / l; N[v * 3 + 1] = y / l; N[v * 3 + 2] = z / l; } else { N[v * 3] = 0; N[v * 3 + 1] = 1; N[v * 3 + 2] = 0; }
  }
  function allNormals() { for (let t = 0; t < nt; t++) triNormal(t); for (let v = 0; v < nv; v++) pointNormal(v); }
  /** New normals around the points that moved; marks every changed point for upload. */
  function refreshNormals() {
    if (++stampN > 0xfffffff0) { nStamp.fill(0); tStamp.fill(0); stampN = 1; }
    let k = 0;
    for (let i = 0; i < mn; i++) { const v = moved[i]; for (let j = VTo[v]; j < VTo[v + 1]; j++) { const t = VT[j]; if (tStamp[t] !== stampN) { tStamp[t] = stampN; triNormal(t); tlist = grow(tlist, k + 1, Uint32Array); tlist[k++] = t; } } }
    for (let i = 0; i < k; i++) { const t = tlist[i]; for (let c = 0; c < 3; c++) { const u = T[t * 3 + c]; if (nStamp[u] !== stampN) { nStamp[u] = stampN; pointNormal(u); touched = grow(touched, tn + 1, Uint32Array); touched[tn++] = u; } } }
  }
  /** Sends only the changed parts of the points to the graphics card. */
  function upload() {
    if (!tn || !geo) return;
    const list = touched.subarray(0, tn).sort(); const pa = geo.attributes.position, na = geo.attributes.normal;
    let gap = 32, runs; do { runs = []; let s = list[0], e = list[0]; for (let i = 1; i < tn; i++) { const v = list[i]; if (v <= e + gap) e = v; else { runs.push(s, e); s = e = v; } } runs.push(s, e); gap *= 4; } while (runs.length > 64);
    pa.clearUpdateRanges(); na.clearUpdateRanges();
    for (let i = 0; i < runs.length; i += 2) { pa.addUpdateRange(runs[i] * 3, (runs[i + 1] - runs[i] + 1) * 3); na.addUpdateRange(runs[i] * 3, (runs[i + 1] - runs[i] + 1) * 3); }
    pa.needsUpdate = true; na.needsUpdate = true; tn = 0; vp.request();
  }

  /* ---------- Finding the points under the brush ---------- */
  function buildGrid() {
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    for (let i = 0; i < nv * 3; i += 3) { const x = P[i], y = P[i + 1], z = P[i + 2]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (z < z0) z0 = z; if (z > z1) z1 = z; }
    const hh = Math.max((Math.hypot(x1 - x0, y1 - y0, z1 - z0) || 1) / 48, 1e-6);
    let buckets = 1024; while (buckets < nv) buckets <<= 1; const mask = buckets - 1;
    const start = new Uint32Array(buckets + 1), cell = new Uint32Array(nv);
    for (let v = 0; v < nv; v++) { const b = hash3(Math.floor((P[v * 3] - x0) / hh), Math.floor((P[v * 3 + 1] - y0) / hh), Math.floor((P[v * 3 + 2] - z0) / hh)) & mask; cell[v] = b; start[b + 1]++; }
    for (let b = 0; b < buckets; b++) start[b + 1] += start[b];
    const items = new Uint32Array(nv); const fill = start.slice(0, buckets); for (let v = 0; v < nv; v++) items[fill[cell[v]]++] = v;
    G = { x: x0, y: y0, z: z0, h: hh, mask, buckets, start, items }; bStamp = new Uint32Array(buckets); stampQ = 0; drift = 0;
  }
  function query(cx, cy, cz, R) {
    qn = 0; if (!G || R <= 0) return 0; if (++stampQ > 0xfffffff0) { bStamp.fill(0); stampQ = 1; }
    const r2 = R * R, RR = R + drift, hh = G.h;
    const add = (v) => { const o = v * 3, dx = P[o] - cx, dy = P[o + 1] - cy, dz = P[o + 2] - cz, d2 = dx * dx + dy * dy + dz * dz; if (d2 <= r2) { if (qn >= qList.length) { qList = grow(qList, qn + 1, Uint32Array); qD = grow(qD, qn + 1, Float32Array); qW = grow(qW, qn + 1, Float32Array); } qList[qn] = v; qD[qn++] = d2; } };
    const ix0 = Math.floor((cx - RR - G.x) / hh), ix1 = Math.floor((cx + RR - G.x) / hh), iy0 = Math.floor((cy - RR - G.y) / hh), iy1 = Math.floor((cy + RR - G.y) / hh), iz0 = Math.floor((cz - RR - G.z) / hh), iz1 = Math.floor((cz + RR - G.z) / hh);
    if ((ix1 - ix0 + 1) * (iy1 - iy0 + 1) * (iz1 - iz0 + 1) > Math.min(G.buckets, nv)) { for (let v = 0; v < nv; v++) add(v); return qn; } // a huge brush: just look at every point
    for (let ix = ix0; ix <= ix1; ix++) for (let iy = iy0; iy <= iy1; iy++) for (let iz = iz0; iz <= iz1; iz++) {
      const b = hash3(ix, iy, iz) & G.mask; if (bStamp[b] === stampQ) continue; bStamp[b] = stampQ;
      for (let j = G.start[b], e = G.start[b + 1]; j < e; j++) add(G.items[j]);
    }
    return qn;
  }
  /** Average direction and middle of the surface under the brush (only the side facing `view`, so thin parts work). */
  function area(cx, cy, cz, R, view) {
    const n = query(cx, cy, cz, R); if (!n) return null;
    let nx = 0, ny = 0, nz = 0, px = 0, py = 0, pz = 0, ws = 0, ax = 0, ay = 0, az = 0;
    for (let i = 0; i < n; i++) {
      const v = qList[i] * 3, w = fall(Math.sqrt(qD[i]) / R); qW[i] = w;
      ax += N[v] * w; ay += N[v + 1] * w; az += N[v + 2] * w;
      if (view && N[v] * view[0] + N[v + 1] * view[1] + N[v + 2] * view[2] < 0) continue;
      nx += N[v] * w; ny += N[v + 1] * w; nz += N[v + 2] * w; px += P[v] * w; py += P[v + 1] * w; pz += P[v + 2] * w; ws += w;
    }
    if (ws <= 0) { nx = ax; ny = ay; nz = az; px = cx; py = cy; pz = cz; ws = 1; }
    const l = Math.hypot(nx, ny, nz) || 1; return { n: [nx / l, ny / l, nz / l], c: [px / ws, py / ws, pz / ws], count: n };
  }

  /* ---------- Brushes ---------- */
  function markMoved(v) { if (mn >= moved.length) moved = grow(moved, mn + 1, Uint32Array); moved[mn++] = v; }
  function dab(cx, cy, cz, R, brush, inv, k, view) {
    const a = area(cx, cy, cz, R, view); if (!a) return;
    const n = a.count, [anx, any, anz] = a.n, [acx, acy, acz] = a.c, sgn = inv ? -1 : 1; let most = 0; mn = 0;
    if (brush === 'smooth') {
      tmp3 = grow(tmp3, n * 3, Float32Array);
      for (let i = 0; i < n; i++) { const v = qList[i]; let x = 0, y = 0, z = 0; const s = NBo[v], e = NBo[v + 1]; for (let j = s; j < e; j++) { const u = NB[j] * 3; x += P[u]; y += P[u + 1]; z += P[u + 2]; } const c = e - s; if (c) { tmp3[i * 3] = x / c; tmp3[i * 3 + 1] = y / c; tmp3[i * 3 + 2] = z / c; } else { tmp3[i * 3] = P[v * 3]; tmp3[i * 3 + 1] = P[v * 3 + 1]; tmp3[i * 3 + 2] = P[v * 3 + 2]; } }
      for (let i = 0; i < n; i++) { const v = qList[i], o = v * 3, f = Math.min(1, k * qW[i] * 0.85); if (f <= 0) continue; const dx = (tmp3[i * 3] - P[o]) * f, dy = (tmp3[i * 3 + 1] - P[o + 1]) * f, dz = (tmp3[i * 3 + 2] - P[o + 2]) * f; P[o] += dx; P[o + 1] += dy; P[o + 2] += dz; most = Math.max(most, Math.abs(dx) + Math.abs(dy) + Math.abs(dz)); markMoved(v); }
    } else {
      const planeOff = R * 0.18 * sgn, pcx = acx + anx * planeOff, pcy = acy + any * planeOff, pcz = acz + anz * planeOff;
      for (let i = 0; i < n; i++) {
        const w = qW[i]; if (w <= 0) continue; const v = qList[i], o = v * 3;
        if (opt.front && N[o] * anx + N[o + 1] * any + N[o + 2] * anz < -0.05) continue; // leave the far side of thin parts alone
        let dx = 0, dy = 0, dz = 0;
        if (brush === 'draw') { const d = R * 0.06 * k * w * sgn; dx = anx * d; dy = any * d; dz = anz * d; }
        else if (brush === 'inflate') { const d = R * 0.05 * k * w * sgn; dx = N[o] * d; dy = N[o + 1] * d; dz = N[o + 2] * d; }
        else if (brush === 'clay') { const dist = ((pcx - P[o]) * anx + (pcy - P[o + 1]) * any + (pcz - P[o + 2]) * anz) * sgn; if (dist > 0) { const d = Math.min(dist, R * 0.05 * k) * w * sgn; dx = anx * d; dy = any * d; dz = anz * d; } }
        else if (brush === 'flatten') { const dist = (P[o] - acx) * anx + (P[o + 1] - acy) * any + (P[o + 2] - acz) * anz; const f = inv ? -0.25 * k * w : Math.min(1, 0.5 * k * w); dx = -anx * dist * f; dy = -any * dist * f; dz = -anz * dist * f; }
        else if (brush === 'pinch' || brush === 'crease') {
          let qx = cx - P[o], qy = cy - P[o + 1], qz = cz - P[o + 2]; const dn = qx * anx + qy * any + qz * anz; qx -= anx * dn; qy -= any * dn; qz -= anz * dn;
          if (brush === 'pinch') { const f = 0.3 * k * w * sgn; dx = qx * f; dy = qy * f; dz = qz * f; }
          else { const f = 0.25 * k * w, d = -R * 0.035 * k * w * sgn; dx = qx * f + anx * d; dy = qy * f + any * d; dz = qz * f + anz * d; }
        }
        if (!dx && !dy && !dz) continue;
        P[o] += dx; P[o + 1] += dy; P[o + 2] += dz; most = Math.max(most, Math.abs(dx) + Math.abs(dy) + Math.abs(dz)); markMoved(v);
      }
    }
    if (!mn) return;
    drift += most; refreshNormals();
    if (drift > G.h * 0.75) buildGrid(); // points wandered: re-sort them so the brush keeps finding them
  }
  /** Mirror copies of a point for symmetry (in the shape's own space). */
  function mirrors() { const out = [[1, 1, 1]]; ['x', 'y', 'z'].forEach((ax, i) => { if (!opt.sym[ax]) return; const n = out.length; for (let j = 0; j < n; j++) { const s = out[j].slice(); s[i] = -1; out.push(s); } }); return out; }

  /* ---------- Where the brush touches (one-pixel depth picture) ---------- */
  const pickRT = new THREE.WebGLRenderTarget(1, 1); const pickBuf = new Uint8Array(4);
  const pickMat = new THREE.ShaderMaterial({ vertexShader: DEPTH_VS, fragmentShader: DEPTH_FS, uniforms: { uNear: { value: 0.1 }, uFar: { value: 100 } }, side: THREE.DoubleSide });
  const pickScene = new THREE.Scene(); const pickMesh = new THREE.Mesh(new THREE.BufferGeometry(), pickMat); pickMesh.matrixAutoUpdate = false; pickMesh.frustumCulled = false; pickScene.add(pickMesh);
  const raycaster = new THREE.Raycaster(); const ndc = new THREE.Vector2(); const tv = new THREE.Vector3(), tv2 = new THREE.Vector3(), inv = new THREE.Matrix4();
  function pickWorld(cx, cy) {
    const o = obj(); if (!o || !geo) return null;
    const rect = canvas.getBoundingClientRect(); const x = Math.floor(cx - rect.left), y = Math.floor(cy - rect.top); if (x < 0 || y < 0 || x >= rect.width || y >= rect.height) return null;
    o.updateWorldMatrix(true, false); pickMesh.geometry = geo; pickMesh.matrix.copy(o.matrixWorld); pickMesh.matrixWorld.copy(o.matrixWorld);
    const cam = vp.camera; cam.updateMatrixWorld(); const fwd = cam.getWorldDirection(tv2);
    const bs = geo.boundingSphere.clone().applyMatrix4(o.matrixWorld); const reach = bs.radius * 1.6 + drift * scaleOf(o) + 1e-3;
    const dc = tv.copy(bs.center).sub(cam.position).dot(fwd); const near = Math.max(1e-4, dc - reach), far = Math.max(near + 1e-3, dc + reach);
    pickMat.uniforms.uNear.value = near; pickMat.uniforms.uFar.value = far;
    const r = vp.renderer; const prevT = r.getRenderTarget(), prevC = r.getClearColor(new THREE.Color()), prevA = r.getClearAlpha();
    cam.setViewOffset(rect.width, rect.height, x, y, 1, 1);
    try { r.setRenderTarget(pickRT); r.setClearColor(0xffffff, 1); r.clear(); r.render(pickScene, cam); r.readRenderTargetPixels(pickRT, 0, 0, 1, 1, pickBuf); }
    finally { cam.clearViewOffset(); r.setRenderTarget(prevT); r.setClearColor(prevC, prevA); }
    if (pickBuf[0] === 255 && pickBuf[1] === 255 && pickBuf[2] === 255) return null;
    const depth = near + (pickBuf[0] / 255 + pickBuf[1] / 65025 + pickBuf[2] / 16581375) * (far - near);
    ndc.set(((x + 0.5) / rect.width) * 2 - 1, -((y + 0.5) / rect.height) * 2 + 1); raycaster.setFromCamera(ndc, cam);
    const { origin, direction } = raycaster.ray; const t = (depth - tv.copy(origin).sub(cam.position).dot(fwd)) / direction.dot(fwd);
    return origin.clone().addScaledVector(direction, t);
  }
  const scaleOf = (o) => { const e = o.matrixWorld.elements; return (Math.hypot(e[0], e[1], e[2]) + Math.hypot(e[4], e[5], e[6]) + Math.hypot(e[8], e[9], e[10])) / 3 || 1; };
  const toLocal = (w) => { inv.copy(obj().matrixWorld).invert(); return w.clone().applyMatrix4(inv); };
  /** Brush size in world units and in the shape's own units, from its size on screen at that depth. */
  function radiusAt(hitW) {
    const cam = vp.camera, H = canvas.getBoundingClientRect().height || 1; let wpp;
    if (cam.isPerspectiveCamera) wpp = (2 * Math.max(1e-4, tv.copy(hitW).sub(cam.position).dot(cam.getWorldDirection(tv2))) * Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2)) / H;
    else wpp = (cam.top - cam.bottom) / cam.zoom / H;
    const worldR = opt.size * wpp; return { worldR, localR: worldR / scaleOf(obj()) };
  }
  /** Direction from the surface toward the camera, in the shape's own space. */
  function viewDirLocal(hitL) { const camL = toLocal(vp.camera.position); const d = [camL.x - hitL.x, camL.y - hitL.y, camL.z - hitL.z]; const l = Math.hypot(...d) || 1; return d.map((x) => x / l); }

  /* ---------- Brush outline ---------- */
  const res = new THREE.Vector2(); const ring = new THREE.Group(); ring.name = '__sculpt_cursor'; ring.visible = false;
  const circle = []; for (let i = 0; i < 72; i++) { const a = (i / 72) * Math.PI * 2, b = ((i + 1) / 72) * Math.PI * 2; circle.push(Math.cos(a), Math.sin(a), 0, Math.cos(b), Math.sin(b), 0); }
  const ringPart = (color, linewidth, order) => { const m = new LineMaterial({ color: new THREE.Color(color), linewidth, worldUnits: false, depthTest: false, transparent: true }); const l = new LineSegments2(new LineSegmentsGeometry().setPositions(circle), m); l.renderOrder = order; l.frustumCulled = false; l.onBeforeRender = (r) => { r.getSize(res); m.resolution.copy(res); }; return l; };
  const ringDark = ringPart('#15171c', 3.5, 30), ringLight = ringPart('#ffffff', 1.6, 31); ring.add(ringDark, ringLight);
  const Z = new THREE.Vector3(0, 0, 1);
  function ringColor(e) { const smooth = e?.shiftKey && opt.brush !== 'grab', invert = e && mod(e) && opt.brush !== 'grab' && opt.brush !== 'smooth'; ringLight.material.color.set(smooth ? '#8ee6a0' : invert ? '#7cc4ff' : '#ffffff'); vp.request(); }
  function placeRing(hitW, localR, worldR) {
    const o = obj(); const hl = toLocal(hitW); const a = area(hl.x, hl.y, hl.z, localR, viewDirLocal(hl));
    const nW = a ? new THREE.Vector3(...a.n).transformDirection(o.matrixWorld) : vp.camera.getWorldDirection(tv).negate();
    ring.position.copy(hitW).addScaledVector(nW, worldR * 0.02); ring.quaternion.setFromUnitVectors(Z, nW); ring.scale.setScalar(worldR); ring.visible = true; ring.updateMatrixWorld(true); vp.request();
  }

  /* ---------- Strokes ---------- */
  const pressureOf = (ev) => (ev.pointerType === 'pen' && ev.pressure > 0 ? ev.pressure : 1);
  function startStroke(e, hitW) {
    const brush = e.shiftKey && opt.brush !== 'grab' ? 'smooth' : opt.brush; const { localR, worldR } = radiusAt(hitW); const hl = toLocal(hitW);
    stroke = { brush, inv: mod(e), mirrors: mirrors(), last: hl, dabs: 0, R: localR };
    if (brush === 'grab') {
      const cam = vp.camera; stroke.plane = new THREE.Plane().setFromNormalAndCoplanarPoint(cam.getWorldDirection(new THREE.Vector3()), hitW); stroke.startL = hl.clone(); stroke.sets = [];
      for (const s of stroke.mirrors) {
        const n = query(hl.x * s[0], hl.y * s[1], hl.z * s[2], localR); const verts = qList.slice(0, n), w = new Float32Array(n), p0 = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) { w[i] = fall(Math.sqrt(qD[i]) / localR); const o = verts[i] * 3; p0[i * 3] = P[o]; p0[i * 3 + 1] = P[o + 1]; p0[i * 3 + 2] = P[o + 2]; }
        stroke.sets.push({ s, verts, w, p0 });
      }
      if (stroke.sets.length > 1) { // where mirrored areas overlap (near the middle), share the pull so those points move once, not twice
        const sum = new Map(), most = new Map();
        for (const set of stroke.sets) for (let i = 0; i < set.verts.length; i++) { const v = set.verts[i]; sum.set(v, (sum.get(v) || 0) + set.w[i]); most.set(v, Math.max(most.get(v) || 0, set.w[i])); }
        for (const set of stroke.sets) for (let i = 0; i < set.verts.length; i++) { const v = set.verts[i], t = sum.get(v); if (t > 0) set.w[i] *= most.get(v) / t; }
      }
    } else applyDab(hl, localR, pressureOf(e));
    placeRing(hitW, localR, worldR); upload();
  }
  function applyDab(c, R, pr) {
    const ms = stroke.mirrors; let k = clamp(opt.strength[stroke.brush] ?? 0.5, 0, 1) * pr;
    // Mirror copies that overlap this dab add up (a stroke along the middle would be twice as strong): share the strength between them.
    let over = 1; for (let j = 1; j < ms.length; j++) { const s = ms[j]; over += Math.max(0, 1 - Math.hypot(c.x * (1 - s[0]), c.y * (1 - s[1]), c.z * (1 - s[2])) / (2 * R)); }
    k /= over;
    for (const s of ms) { const x = c.x * s[0], y = c.y * s[1], z = c.z * s[2]; const view = viewDirLocal(new THREE.Vector3(x, y, z)); dab(x, y, z, R, stroke.brush, stroke.inv, k, view); } stroke.dabs++; }
  function moveStroke(ev) {
    if (stroke.brush === 'grab') {
      const rect = canvas.getBoundingClientRect(); ndc.set(((ev.clientX - rect.left) / rect.width) * 2 - 1, -((ev.clientY - rect.top) / rect.height) * 2 + 1); raycaster.setFromCamera(ndc, vp.camera);
      const pW = raycaster.ray.intersectPlane(stroke.plane, new THREE.Vector3()); if (!pW) return;
      const pL = toLocal(pW); const d = [pL.x - stroke.startL.x, pL.y - stroke.startL.y, pL.z - stroke.startL.z]; const k = clamp(opt.strength.grab ?? 1, 0, 1); mn = 0;
      for (const set of stroke.sets) for (let i = 0; i < set.verts.length; i++) { const o = set.verts[i] * 3; P[o] = set.p0[i * 3]; P[o + 1] = set.p0[i * 3 + 1]; P[o + 2] = set.p0[i * 3 + 2]; }
      for (const set of stroke.sets) for (let i = 0; i < set.verts.length; i++) { const o = set.verts[i] * 3, f = set.w[i] * k; P[o] += d[0] * set.s[0] * f; P[o + 1] += d[1] * set.s[1] * f; P[o + 2] += d[2] * set.s[2] * f; markMoved(set.verts[i]); }
      refreshNormals(); upload(); stroke.dabs++; ring.visible = false; return;
    }
    const hitW = pickWorld(ev.clientX, ev.clientY); if (!hitW) return;
    const { localR, worldR } = radiusAt(hitW); const c = toLocal(hitW); const from = stroke.last.clone(); const dist = from.distanceTo(c); const spacing = Math.max(localR * 0.15, 1e-6);
    if (dist >= spacing) { const steps = Math.min(200, Math.floor(dist / spacing)); for (let i = 1; i <= steps; i++) applyDab(from.clone().lerp(c, (i * spacing) / dist), localR, pressureOf(ev)); stroke.last.copy(from.lerp(c, Math.min(1, (steps * spacing) / dist))); }
    placeRing(hitW, localR, worldR); upload();
  }
  function endStroke() {
    window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp); window.removeEventListener('pointercancel', onUp);
    if (pendingMove && stroke) { moveStroke(pendingMove); } pendingMove = null;
    const s = stroke; stroke = null; if (!s || !geo) return;
    upload(); geo.computeBoundingSphere(); geo.computeBoundingBox(); buildGrid();
    if (s.dabs) commit('Sculpt: ' + BRUSHES[s.brush].label.toLowerCase());
  }
  const onMove = (ev) => { if (stroke) { pendingMove = ev; vp.request(); } };
  const onUp = () => endStroke();
  const onKeyUp = (e) => { if (e.key === 'Control' || e.key === 'Meta' || e.key === 'Shift') ringColor(e); };

  /* ---------- Saving ---------- */
  function commit(label) {
    const r = rec(); if (!r) return;
    const g = { ...(r.geometry || {}), kind: 'mesh', v: M.encodePoints(P), f: fStr, rev: newRev() }; delete g.params;
    E.edit(label, () => { r.geometry = g; }, { soft: true }); heldRev = g.rev; panel();
  }
  async function addDetail(smooth = false) {
    if (!id || !mesh) return;
    if (mesh.f.length * 4 > SCULPT_LIMITS.max) { toast('This shape already has as much detail as sculpting can handle.', { kind: 'warn' }); return; }
    syncMesh(); const done = toast('Adding detail…', { ms: 60000 }); await new Promise((r) => setTimeout(r, 30));
    try {
      const m2 = M.catmullClark(mesh, 1, { smooth }); const r = rec(); const g = meshGeometry(m2, r.geometry);
      E.edit(smooth ? 'Smooth and add detail' : 'Add detail', () => { r.geometry = g; }, { soft: true }); load(m2, g); applyLook(); panel();
      if (m2.f.length > SCULPT_LIMITS.soft) toast(`${m2.f.length.toLocaleString()} faces: very detailed shapes can make brushes slower.`, { ms: 3500 });
    } finally { if (typeof done === 'function') done(); }
  }

  /* ---------- Look ---------- */
  function applyLook() {
    const o = obj(); if (!o?.isMesh) return;
    if (!origMat) origMat = o.material;
    if (opt.clay) { clayMat ||= new THREE.MeshMatcapMaterial({ matcap: clayMatcap() }); o.material = clayMat; } else o.material = origMat;
    vp.request();
  }

  /* ---------- Entering and leaving ---------- */
  function enter(objId) {
    const r = E.rec(objId); if (!r || r.type !== 'mesh') { toast('Select a shape to sculpt it.', { kind: 'warn' }); return false; }
    if (E.tool && E.tool !== api) E.tool.exit();
    if (id) exit();
    let m = baseMesh(r.geometry || {}); if (!m.f.length) { toast('This shape cannot be sculpted.', { kind: 'warn' }); return false; }
    id = objId; vp.tool = tool; // the viewport keeps showing our live shape from here on
    let label = null;
    if (m.f.length < SCULPT_LIMITS.start / 4) { // too few points to sculpt: add even detail (spheres become a smooth "cube sphere")
      if (r.geometry?.kind === 'sphere') { const p = { ...PRIMITIVES.sphere.params, ...(r.geometry.params || {}) }; m = M.meshFromPrimitive('quadsphere', { radius: p.radius, divisions: 64 }); }
      else while (m.f.length < SCULPT_LIMITS.start && m.f.length * 4 <= SCULPT_LIMITS.max) m = M.catmullClark(m, 1, { smooth: false });
      label = 'Add detail for sculpting';
    }
    if (label || r.geometry?.kind !== 'mesh') { const g = meshGeometry(m, r.geometry?.kind === 'mesh' ? r.geometry : {}); E.edit(label || 'Make editable', () => { r.geometry = g; }, { soft: true }); }
    load(m, E.rec(objId).geometry); origMat = null; applyLook();
    vp.select(null); vp.gizmo.detach(); vp.helpers.add(ring); window.addEventListener('keyup', onKeyUp);
    E.setTool(api); bar(); E.hint('Drag on the shape to sculpt · Drag beside it to turn the view · Ctrl reverses · Shift smooths · [ ] size · Tab when done');
    if (label) toast('Added detail so the shape can be sculpted. Undo takes it back.', { ms: 3200 });
    else if (r.modifiers?.some((x) => x && x.enabled !== false)) toast('Modifiers are hidden while you sculpt. They come back when you are done.', { ms: 3200 });
    return true;
  }
  function exit() {
    if (!id) return;
    if (stroke) endStroke();
    const was = id; const o = vp.objects.get(was); if (o && origMat) o.material = origMat;
    id = null; origMat = null; pendingHover = pendingMove = null; lastHoverHit = null;
    window.removeEventListener('keyup', onKeyUp); ring.visible = false; vp.helpers.remove(ring); barEl?.remove(); toolsEl?.remove(); barEl = toolsEl = null; canvas.style.cursor = '';
    vp.tool = null; E.setTool(null); E.hint(null);
    P = N = T = triN = VT = VTo = NB = NBo = null; G = null; mesh = null; geo = null; // the shape is rebuilt from the scene below
    vp.sigs.delete(was); E.refresh(); E.select(was);
  }
  function refresh() {
    if (!id || stroke) return;
    const r = rec(); if (!r || r.type !== 'mesh' || r.geometry?.kind !== 'mesh') { exit(); return; } // undone back to before sculpting
    if (r.geometry.rev !== heldRev) { const m = baseMesh(r.geometry); if (!m.f.length) { exit(); return; } load(m, r.geometry); applyLook(); panel(); }
    else applyLook();
  }

  /* ---------- Settings ---------- */
  function setBrush(b) { if (!BRUSHES[b]) return; opt.brush = b; saveSettings(); bar(); panel(); ringColor(); }
  function setSize(v, redraw = true) { opt.size = clamp(Math.round(v), 4, 400); saveSettings(); if (redraw) { bar(); panel(); } if (lastHoverHit && !stroke) { const { localR, worldR } = radiusAt(lastHoverHit); placeRing(lastHoverHit, localR, worldR); } }
  function setStrength(v, redraw = true) { opt.strength[opt.brush] = clamp(Math.round(v * 100) / 100, 0.01, 1); saveSettings(); if (redraw) { bar(); panel(); } }
  function setOption(k, v) {
    if (k === 'sym') Object.assign(opt.sym, v); else if (k in opt) opt[k] = v;
    saveSettings(); if (k === 'clay') applyLook(); bar(); panel();
  }
  const panel = () => { if (id) E.refreshPanel(); };

  /* ---------- Keys ---------- */
  function key(e) {
    if (!id) return false;
    const go = (fn) => { e.preventDefault(); fn(); return true; };
    if (e.key === 'Control' || e.key === 'Meta' || e.key === 'Shift') { ringColor(e); return false; }
    if (e.key === 'Alt') return false;
    if (stroke) return go(() => { });
    if (e.key === 'Tab' || e.key === 'Escape' || e.key === 'Enter') return go(exit);
    if (!mod(e) && !e.altKey && /^[1-8]$/.test(e.key)) return go(() => setBrush(ORDER[+e.key - 1]));
    if (e.code === 'BracketLeft' || e.code === 'BracketRight') { const up = e.code === 'BracketRight'; return go(() => (e.shiftKey ? setStrength(opt.strength[opt.brush] + (up ? 0.05 : -0.05)) : setSize(opt.size * (up ? 1.15 : 1 / 1.15)))); }
    if (!mod(e) && !e.altKey && e.key.toLowerCase() === 'x') return go(() => setOption('sym', { x: !opt.sym.x }));
    if (!mod(e) && !e.altKey && e.key.toLowerCase() === 'f') return go(() => vp.frame(id));
    if (/^F\d+$/.test(e.key)) return false;
    return go(() => { }); // other keys would act on whole objects (delete, duplicate, move tools): not while sculpting
  }

  /* ---------- Panels ---------- */
  function bar() {
    if (!id) return; const old = barEl, oldTools = toolsEl; const cur = BRUSHES[opt.brush];
    toolsEl = h('div.sc-tools', ...ORDER.map((b, i) => button({ icon: BRUSHES[b].icon, title: `${BRUSHES[b].label} (${i + 1}): ${BRUSHES[b].desc}`, size: 'sm', variant: 'ghost', active: opt.brush === b, onClick: () => setBrush(b) })));
    barEl = h('div.em-bar.sc-bar', h('span.em-title', { title: 'Sculpting with ' + cur.label }, icon(cur.icon, 14), h('span', cur.label)),
      slider({ label: 'Size', min: 4, max: 400, step: 1, value: Math.round(opt.size), unit: 'px', onInput: (v) => setSize(v, false), onChange: () => panel() }).el,
      slider({ label: 'Strength', min: 0.01, max: 1, step: 0.01, value: opt.strength[opt.brush], format: pct, onInput: (v) => setStrength(v, false), onChange: () => panel() }).el,
      h('div.sep'),
      button({ icon: 'flip-horizontal-2', title: 'Mirror across X: both sides change together (X)', size: 'sm', variant: 'ghost', active: opt.sym.x, onClick: () => setOption('sym', { x: !opt.sym.x }) }),
      button({ icon: 'check', label: 'Done', title: 'Finish sculpting (Tab)', size: 'sm', variant: 'primary', onClick: exit }));
    if (old?.isConnected) old.replaceWith(barEl); else { old?.remove(); vp.container.append(barEl); }
    if (oldTools?.isConnected) oldTools.replaceWith(toolsEl); else { oldTools?.remove(); vp.container.append(toolsEl); }
  }
  function inspector() {
    const r = rec(); if (!r || !mesh) return [];
    const sec = (title, ...kids) => h('div.se-sec', h('div.se-sec-h', typeof title === 'string' ? h('span.grow', title) : title), ...kids.filter(Boolean));
    const b = BRUSHES[opt.brush]; const faces = mesh.f.length;
    return [
      sec(h('span.grow', h('span.row', icon('brush', 14), ' Sculpting ', h('b', r.name))), h('div.small.muted', 'Drag on the shape to sculpt it. Drag beside it to turn the view. Every stroke can be undone.'), button({ icon: 'check', label: 'Done sculpting', size: 'sm', variant: 'primary', onClick: exit })),
      sec('Brush', h('div.sc-brushes', ...ORDER.map((k, i) => h('button.sc-brush' + (opt.brush === k ? '.on' : ''), { type: 'button', title: BRUSHES[k].desc, onclick: () => setBrush(k) }, h('span.sc-key', String(i + 1)), icon(BRUSHES[k].icon, 18), BRUSHES[k].label))),
        h('div.small.muted', b.desc),
        slider({ label: 'Size', min: 4, max: 400, step: 1, value: Math.round(opt.size), unit: 'px', onInput: (v) => setSize(v, false), onChange: () => bar() }).el,
        slider({ label: 'Strength', min: 0.01, max: 1, step: 0.01, value: opt.strength[opt.brush], format: pct, onInput: (v) => setStrength(v, false), onChange: () => bar() }).el,
        h('label.row.small', toggle({ value: opt.front, onChange: (v) => setOption('front', v) }), 'Only the side facing you'),
        h('div.small.muted', '[ and ] change the size; Shift+[ and Shift+] the strength. Pen pressure works too.')),
      sec('Symmetry', h('div.sc-axes', h('span.small.muted', 'Mirror across'), ...['x', 'y', 'z'].map((ax) => button({ label: ax.toUpperCase(), size: 'sm', variant: opt.sym[ax] ? 'subtle' : 'ghost', active: opt.sym[ax], title: `Both sides across ${ax.toUpperCase()} change together`, onClick: () => setOption('sym', { [ax]: !opt.sym[ax] }) }))),
        h('div.small.muted', 'Works best when the shape is centered on its own middle.')),
      sec('Detail', h('div.sc-stats', h('div', h('b', nv.toLocaleString()), h('span', 'points')), h('div', h('b', faces.toLocaleString()), h('span', 'faces'))),
        h('div.row.wrap', button({ icon: 'grid-2x2', label: 'Add detail', title: 'Split every face in four, keeping the form (for finer details)', size: 'sm', disabled: faces * 4 > SCULPT_LIMITS.max, onClick: () => addDetail(false) }),
          button({ icon: 'circle-dot', label: 'Smooth and add detail', title: 'Split every face in four and round the form', size: 'sm', variant: 'ghost', disabled: faces * 4 > SCULPT_LIMITS.max, onClick: () => addDetail(true) })),
        faces * 4 > SCULPT_LIMITS.max ? h('div.small.muted', 'This is as much detail as sculpting can handle.') : null),
      sec('Look', h('label.row.small', toggle({ value: opt.clay, onChange: (v) => setOption('clay', v) }), 'Clay look while sculpting (shows the form clearly)')),
    ];
  }

  /* ---------- Viewport hooks ---------- */
  const tool = {
    ownsGizmo: true,
    holds: (oid) => oid === id,
    capture(e) {
      if (e.button !== 0 || !geo) return false;
      const hitW = pickWorld(e.clientX, e.clientY); if (!hitW) return false; // beside the shape: turn the view as usual
      startStroke(e, hitW);
      window.addEventListener('pointermove', onMove); window.addEventListener('pointerup', onUp); window.addEventListener('pointercancel', onUp);
      return true;
    },
    hover(e) { if (!stroke) { pendingHover = e; vp.request(); } },
    leave() { pendingHover = null; lastHoverHit = null; ring.visible = false; canvas.style.cursor = ''; vp.request(); },
    tick() {
      if (stroke && pendingMove) { const ev = pendingMove; pendingMove = null; moveStroke(ev); return true; }
      if (!stroke && pendingHover) {
        const ev = pendingHover; pendingHover = null; const hitW = pickWorld(ev.clientX, ev.clientY); lastHoverHit = hitW;
        if (!hitW) { if (ring.visible) { ring.visible = false; canvas.style.cursor = ''; } return true; }
        const { localR, worldR } = radiusAt(hitW); placeRing(hitW, localR, worldR); ringColor(ev); canvas.style.cursor = 'crosshair'; return true;
      }
      return false;
    },
  };

  const api = {
    name: 'sculpt', get active() { return !!id; }, get id() { return id; }, get options() { return JSON.parse(JSON.stringify(opt)); },
    get stats() { return mesh ? { points: nv, faces: mesh.f.length, triangles: nt } : null; },
    enter, exit, key, refresh, inspector, setBrush, setSize, setStrength, setOption, addDetail, tool,
    /** For tests and the AI: the live points (flat x, y, z array in the shape's own space). */
    get points() { return P; },
    pickWorld, radiusAt,
  };
  return api;
}
