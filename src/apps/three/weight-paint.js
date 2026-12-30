// Paint skin weights in Enterprise 3D: how strongly each joint moves each point of a bound shape, painted with a brush.
// The shape shows the chosen joint's pull as colors (dark blue: none, then green and yellow, red: all of it), posed the
// way the joints are now, so a bend can be checked while painting. Weights change on a live copy; every finished stroke
// is saved as one undo step.
import * as THREE from 'three';
import { h, injectCSS, clamp, mod } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { button, iconBtn, slider, toast, toggle, segmented, select } from '../../core/ui.js';
import * as M from './mesh.js';
import { baseMesh } from './build.js';
import { DEPTH_VS, DEPTH_FS } from './edit-mode.js';
import * as R from './rig.js';

export const WEIGHT_BRUSHES = {
  add: { label: 'Add', icon: 'plus', desc: 'More pull from the joint. Hold Ctrl to take it away.' },
  remove: { label: 'Remove', icon: 'minus', desc: 'Less pull from the joint; the other joints take it. Hold Ctrl to add.' },
  set: { label: 'Set', icon: 'pipette', desc: 'Paint toward an exact amount.' },
  smooth: { label: 'Smooth', icon: 'waves', desc: 'Even out the weights for softer bends. Hold Shift with any brush to smooth.' },
};
const ORDER = Object.keys(WEIGHT_BRUSHES);
const KEY = 'enterprise.weightPaint';
const VIEWS = { heat: 'Colors', gray: 'Gray', all: 'Every joint' };

const CSS = `
.wp-joints { max-height: 280px; overflow: auto; border: 1px solid var(--line); border-radius: 8px; padding: 3px; }
.wp-j { display: flex; align-items: center; gap: 6px; padding: 3px 6px; border-radius: 6px; cursor: pointer; font-size: 12.5px; color: var(--text-2); }
.wp-j:hover { background: var(--bg-2); color: var(--text); }
.wp-j.on { background: rgba(var(--accent-rgb), .16); color: var(--accent); }
.wp-j .nm { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wp-j .sw { width: 10px; height: 10px; border-radius: 3px; flex: none; }
.wp-j .lk { display: inline-flex; opacity: .3; padding: 2px; border-radius: 4px; }
.wp-j .lk:hover { opacity: .8; background: var(--bg-3); }
.wp-j .lk.on { opacity: 1; color: var(--warn); }
.wp-scale { height: 8px; border-radius: 4px; margin: 2px 0 0; }
.wp-scale-l { display: flex; justify-content: space-between; font-size: 10.5px; color: var(--text-3); }
.wp-bar .em-title { display: inline-flex; align-items: center; gap: 5px; }
.wp-bar .slider { width: 92px; margin: 0 6px; }
.wp-bar .slider-head { font-size: 11.5px; }
.wp-bar select { max-width: 150px; }
@container se-view (max-width: 980px) { .wp-bar .em-title span, .wp-bar .wp-str { display: none; } }
@container se-view (max-width: 820px) { .wp-bar .slider { width: 70px; margin: 0 4px; } }
@container se-view (max-width: 600px) { .wp-bar .slider, .wp-bar .wp-ops { display: none; } }
`;

const HEAT = [[0, [0.06, 0.08, 0.32]], [0.2, [0.05, 0.38, 0.85]], [0.45, [0.1, 0.78, 0.32]], [0.7, [0.96, 0.85, 0.12]], [1, [0.92, 0.12, 0.06]]];
function heat(v, out, o) { let i = 1; while (i < HEAT.length - 1 && v > HEAT[i][0]) i++; const [a, ca] = HEAT[i - 1], [b, cb] = HEAT[i]; const t = clamp((v - a) / (b - a || 1), 0, 1); for (let k = 0; k < 3; k++) out[o + k] = ca[k] + (cb[k] - ca[k]) * t; }
export const HEAT_CSS = `linear-gradient(90deg, ${HEAT.map(([t, c]) => `rgb(${c.map((x) => Math.round(x * 255)).join(',')}) ${t * 100}%`).join(', ')})`;
/** A color of its own for each joint (for the every-joint view and the joint list). */
const jointColor = (k) => new THREE.Color().setHSL(((k * 0.618034) % 1), 0.72, 0.56);
const fall = (t) => (t >= 1 ? 0 : 1 - t * t * (3 - 2 * t));
function loadOpts() { try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { return {}; } }

/** A soft gray look painted on a sphere (lit the same in any scene), tinted by the weight colors. */
let shadeTex = null;
function shadeMatcap() {
  if (shadeTex) return shadeTex;
  const S = 128, c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d'); const img = g.createImageData(S, S);
  const L = [-0.4, 0.55, 0.73]; const l = Math.hypot(...L); L.forEach((x, i) => { L[i] = x / l; });
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    let nx = ((x + 0.5) / S) * 2 - 1, ny = 1 - ((y + 0.5) / S) * 2; const r2 = nx * nx + ny * ny; if (r2 > 1) { const q = Math.sqrt(r2); nx /= q; ny /= q; }
    const nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny)); const d = Math.max(0, nx * L[0] + ny * L[1] + nz * L[2]); const v = clamp(0.42 + 0.62 * d + Math.pow(1 - nz, 3) * 0.12, 0, 1.05);
    const o = (y * S + x) * 4; img.data[o] = img.data[o + 1] = img.data[o + 2] = Math.min(255, v * 243); img.data[o + 3] = 255;
  }
  g.putImageData(img, 0, 0); shadeTex = new THREE.CanvasTexture(c); shadeTex.colorSpace = THREE.SRGBColorSpace; return shadeTex;
}

/** E: the scene editor; ops: the rigging operations (rig-ops.js). Returns the weight painting controller. */
export function createWeightPaint(E, ops) {
  injectCSS('weight-paint', CSS);
  const vp = E.vp; const canvas = vp.renderer.domElement;
  const s0 = loadOpts();
  const opt = { op: ORDER.includes(s0.op) ? s0.op : 'add', size: clamp(+s0.size || 50, 4, 400), strength: clamp(s0.strength ?? 0.5, 0.01, 1), value: clamp(s0.value ?? 1, 0, 1), mirror: s0.mirror !== false, wire: !!s0.wire, view: VIEWS[s0.view] ? s0.view : 'heat' };
  const saveOpts = () => { try { localStorage.setItem(KEY, JSON.stringify(opt)); } catch { /* not saved */ } };

  let id = null, rec = null, held = null, origMat = null, base = null, nv = 0, W = null, joints = [], cur = 0, locked = new Set();
  let parentOf = [], adj = null, mirrorP = null, mirrorJ = null, mirrorOK = false, mirrorWhy = '';
  let rest = null, posed = null, ptN = null, vertOf = null, vStart = null, vList = null, grid = null, poseSig = '', B = [];
  let geo = null, mesh = null, wire = null, barEl = null, stroke = null, pendingHover = null, pendingMove = null, lastHit = null;
  const hiddenMat = new THREE.MeshBasicMaterial({ visible: false });
  const mat = new THREE.MeshMatcapMaterial({ matcap: shadeMatcap(), vertexColors: true });
  const wireMat = new THREE.LineBasicMaterial({ color: 0x0b0d12, transparent: true, opacity: 0.35, depthWrite: false });
  const group = new THREE.Group(); group.name = '__weights';

  /* ---------- Loading a skin ---------- */
  function load(r) {
    base = baseMesh(r.geometry || {}); nv = base.v.length; joints = r.skin.joints.slice();
    W = R.fillNewPoints(R.decodeSkin(r.skin, nv), base.v); held = r.skin.rev;
    parentOf = joints.map((jid) => { const p = E.rec(jid)?.parent; const k = p ? joints.indexOf(p) : -1; if (k >= 0) return k; const c = joints.findIndex((x) => E.rec(x)?.parent === jid); return c; });
    adj = R.adjacencyOf(base); rest = new Float32Array(nv * 3); base.v.forEach((p, i) => { rest[i * 3] = p[0]; rest[i * 3 + 1] = p[1]; rest[i * 3 + 2] = p[2]; });
    // The shape as triangles, and which drawn corners show each point
    geo?.dispose(); geo = M.toGeometry(base, { shading: 'smooth' }); vertOf = geo.userData.vertOf; const nr = vertOf.length;
    vStart = new Uint32Array(nv + 1); for (let v = 0; v < nr; v++) vStart[vertOf[v] + 1]++; for (let i = 0; i < nv; i++) vStart[i + 1] += vStart[i];
    vList = new Uint32Array(nr); const fillAt = vStart.slice(0, nv); for (let v = 0; v < nr; v++) vList[fillAt[vertOf[v]]++] = v;
    for (const k of ['uv', 'uv1', 'tangent']) geo.deleteAttribute(k);
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(nr * 3), 3));
    geo.attributes.position.setUsage(THREE.DynamicDrawUsage); geo.attributes.normal.setUsage(THREE.DynamicDrawUsage); geo.attributes.color.setUsage(THREE.DynamicDrawUsage);
    if (!mesh) { mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.matrixAutoUpdate = false; mesh.userData.editorOnly = true; group.add(mesh); } else mesh.geometry = geo;
    // Edges, for seeing the points
    const seen = new Set(), E2 = []; for (const f of base.f) for (let k = 0; k < f.length; k++) { const a = f[k], b = f[(k + 1) % f.length]; const key = a < b ? a * nv + b : b * nv + a; if (!seen.has(key)) { seen.add(key); E2.push(a, b); } }
    const wg = new THREE.BufferGeometry(); wg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(E2.length * 3), 3)); wg.userData.pairs = Uint32Array.from(E2);
    if (wire) { wire.geometry.dispose(); wire.geometry = wg; } else { wire = new THREE.LineSegments(wg, wireMat); wire.frustumCulled = false; wire.matrixAutoUpdate = false; wire.renderOrder = 2; group.add(wire); }
    posed = new Float32Array(nv * 3); ptN = new Float32Array(nv * 3); poseSig = ''; buildMirror();
    cur = clamp(cur, 0, joints.length - 1); repose(true); recolor();
  }
  /** Which point and which joint are the mirror image of each (left and right, across the shape's own X = 0). */
  function buildMirror() {
    mirrorP = new Int32Array(nv).fill(-1); let lo = Infinity, hi = -Infinity; for (let i = 0; i < nv; i++) { lo = Math.min(lo, rest[i * 3 + 1], rest[i * 3], rest[i * 3 + 2]); hi = Math.max(hi, rest[i * 3 + 1], rest[i * 3], rest[i * 3 + 2]); }
    const tol = Math.max(1e-5, (hi - lo) * 0.004); const cell = tol * 4; const map = new Map(); const keyOf = (x, y, z) => `${Math.floor(x / cell)},${Math.floor(y / cell)},${Math.floor(z / cell)}`;
    for (let i = 0; i < nv; i++) { const k = keyOf(rest[i * 3], rest[i * 3 + 1], rest[i * 3 + 2]); (map.get(k) || map.set(k, []).get(k)).push(i); }
    let found = 0;
    for (let i = 0; i < nv; i++) {
      const x = -rest[i * 3], y = rest[i * 3 + 1], z = rest[i * 3 + 2]; let best = -1, bd = tol * tol; const cx = Math.floor(x / cell), cy = Math.floor(y / cell), cz = Math.floor(z / cell);
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) for (const j of map.get(`${cx + a},${cy + b},${cz + c}`) || []) { const d = (rest[j * 3] - x) ** 2 + (rest[j * 3 + 1] - y) ** 2 + (rest[j * 3 + 2] - z) ** 2; if (d <= bd) { bd = d; best = j; } }
      mirrorP[i] = best; if (best >= 0) found++;
    }
    const names = joints.map((jid) => E.rec(jid)?.name || ''); mirrorJ = joints.map((_, k) => { const mn = R.mirrorName(names[k]); const m = mn && mn !== names[k] ? names.indexOf(mn) : -1; return m >= 0 ? m : k; });
    const pairs = mirrorJ.some((m, k) => m !== k); mirrorOK = found >= nv * 0.85 && pairs; // a shape the same on both sides, with left and right joints
    mirrorWhy = mirrorOK ? '' : !pairs ? 'no left and right joints' : 'the shape is not the same on both sides';
  }

  /* ---------- The posed shape ---------- */
  /** Each joint's change since binding (its world matrix now times the inverse at binding, times the shape's bind matrix). */
  function jointMatrices() {
    const bm = rec.skin.bind?.mesh ? new THREE.Matrix4().fromArray(rec.skin.bind.mesh) : new THREE.Matrix4(); const inv = rec.skin.bind?.joints || [];
    return joints.map((jid, k) => { const o = vp.objects.get(jid); if (!o || !inv[k]) return bm.clone(); o.updateWorldMatrix(true, false); return o.matrixWorld.clone().multiply(new THREE.Matrix4().fromArray(inv[k])).multiply(bm); });
  }
  function posePoint(i) {
    const x = rest[i * 3], y = rest[i * 3 + 1], z = rest[i * 3 + 2]; let px = 0, py = 0, pz = 0, s = 0;
    for (let q = 0; q < 4; q++) { const w = W.w[i * 4 + q]; if (w <= 0) continue; const e = B[W.idx[i * 4 + q]]?.elements; if (!e) continue; px += (e[0] * x + e[4] * y + e[8] * z + e[12]) * w; py += (e[1] * x + e[5] * y + e[9] * z + e[13]) * w; pz += (e[2] * x + e[6] * y + e[10] * z + e[14]) * w; s += w; }
    if (s < 1e-6) { const e = B[0]?.elements; if (e) { px = e[0] * x + e[4] * y + e[8] * z + e[12]; py = e[1] * x + e[5] * y + e[9] * z + e[13]; pz = e[2] * x + e[6] * y + e[10] * z + e[14]; } else { px = x; py = y; pz = z; } s = 1; }
    posed[i * 3] = px / s; posed[i * 3 + 1] = py / s; posed[i * 3 + 2] = pz / s;
  }
  /** Pose every point again when a joint moved (or force). Returns true if anything changed. */
  function repose(force = false) {
    B = jointMatrices(); const sig = B.map((m) => m.elements.map((v) => v.toFixed(5)).join(',')).join(';');
    if (!force && sig === poseSig) return false; poseSig = sig;
    for (let i = 0; i < nv; i++) posePoint(i);
    normals(); upload(true); buildGrid(); return true;
  }
  function normals() {
    ptN.fill(0); const P = posed;
    for (const f of base.f) {
      if (f.length < 3) continue; let nx = 0, ny = 0, nz = 0; // Newell's method: works for any polygon
      for (let k = 0; k < f.length; k++) { const a = f[k] * 3, b = f[(k + 1) % f.length] * 3; nx += (P[a + 1] - P[b + 1]) * (P[a + 2] + P[b + 2]); ny += (P[a + 2] - P[b + 2]) * (P[a] + P[b]); nz += (P[a] - P[b]) * (P[a + 1] + P[b + 1]); }
      for (const v of f) { ptN[v * 3] += nx; ptN[v * 3 + 1] += ny; ptN[v * 3 + 2] += nz; }
    }
    for (let i = 0; i < nv; i++) { const l = Math.hypot(ptN[i * 3], ptN[i * 3 + 1], ptN[i * 3 + 2]) || 1; ptN[i * 3] /= l; ptN[i * 3 + 1] /= l; ptN[i * 3 + 2] /= l; }
  }
  /** Copy posed points (all, or only some) to the drawn shape. */
  function upload(all, only = null) {
    const pos = geo.attributes.position.array, nrm = geo.attributes.normal.array;
    const put = (i) => { for (let a = vStart[i]; a < vStart[i + 1]; a++) { const v = vList[a] * 3; pos[v] = posed[i * 3]; pos[v + 1] = posed[i * 3 + 1]; pos[v + 2] = posed[i * 3 + 2]; nrm[v] = ptN[i * 3]; nrm[v + 1] = ptN[i * 3 + 1]; nrm[v + 2] = ptN[i * 3 + 2]; } };
    if (all || !only) for (let i = 0; i < nv; i++) put(i); else for (const i of only) put(i);
    geo.attributes.position.needsUpdate = true; geo.attributes.normal.needsUpdate = true; geo.computeBoundingSphere();
    const wp = wire.geometry.attributes.position.array, pairs = wire.geometry.userData.pairs; for (let e = 0; e < pairs.length; e++) { const i = pairs[e]; wp[e * 3] = posed[i * 3]; wp[e * 3 + 1] = posed[i * 3 + 1]; wp[e * 3 + 2] = posed[i * 3 + 2]; }
    wire.geometry.attributes.position.needsUpdate = true; wire.visible = opt.wire; vp.request();
  }
  /** Colors from the weights (all points, or only some). */
  function recolor(only = null) {
    const col = geo.attributes.color.array; const tmp = new Float32Array(3); const jc = opt.view === 'all' ? joints.map((_, k) => jointColor(k)) : null;
    const put = (i) => {
      if (jc) { tmp[0] = tmp[1] = tmp[2] = 0; for (let q = 0; q < 4; q++) { const w = W.w[i * 4 + q]; if (w > 0) { const c = jc[W.idx[i * 4 + q]]; if (c) { tmp[0] += c.r * w; tmp[1] += c.g * w; tmp[2] += c.b * w; } } } }
      else { const v = weightOf(i, cur); if (opt.view === 'gray') tmp[0] = tmp[1] = tmp[2] = 0.06 + v * 0.94; else heat(v, tmp, 0); }
      for (let a = vStart[i]; a < vStart[i + 1]; a++) { const v = vList[a] * 3; col[v] = tmp[0]; col[v + 1] = tmp[1]; col[v + 2] = tmp[2]; }
    };
    if (only) for (const i of only) put(i); else for (let i = 0; i < nv; i++) put(i);
    geo.attributes.color.needsUpdate = true; vp.request();
  }
  const weightOf = (i, k) => { let v = 0; for (let q = 0; q < 4; q++) if (W.idx[i * 4 + q] === k) v += W.w[i * 4 + q]; return v; };

  /* ---------- Finding the points under the brush ---------- */
  function buildGrid() {
    let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < nv; i++) for (let k = 0; k < 3; k++) { const v = posed[i * 3 + k]; if (v < lo[k]) lo[k] = v; if (v > hi[k]) hi[k] = v; }
    const span = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2], 1e-4); const cell = span / Math.max(8, Math.cbrt(nv) * 1.6); const cells = new Map();
    for (let i = 0; i < nv; i++) { const k = `${Math.floor(posed[i * 3] / cell)},${Math.floor(posed[i * 3 + 1] / cell)},${Math.floor(posed[i * 3 + 2] / cell)}`; let a = cells.get(k); if (!a) cells.set(k, (a = [])); a.push(i); }
    grid = { cell, cells };
  }
  function near(p, r, fn) {
    const { cell, cells } = grid; const n = Math.ceil(r / cell); const cx = Math.floor(p.x / cell), cy = Math.floor(p.y / cell), cz = Math.floor(p.z / cell); const r2 = r * r;
    if (n > 40) { for (let i = 0; i < nv; i++) { const d = (posed[i * 3] - p.x) ** 2 + (posed[i * 3 + 1] - p.y) ** 2 + (posed[i * 3 + 2] - p.z) ** 2; if (d < r2) fn(i, Math.sqrt(d)); } return; }
    for (let a = -n; a <= n; a++) for (let b = -n; b <= n; b++) for (let c = -n; c <= n; c++) {
      const list = cells.get(`${cx + a},${cy + b},${cz + c}`); if (!list) continue;
      for (const i of list) { const d = (posed[i * 3] - p.x) ** 2 + (posed[i * 3 + 1] - p.y) ** 2 + (posed[i * 3 + 2] - p.z) ** 2; if (d < r2) fn(i, Math.sqrt(d)); }
    }
  }

  /* ---------- Where the brush touches (a one-pixel depth picture of the posed shape) ---------- */
  const pickRT = new THREE.WebGLRenderTarget(1, 1); const pickBuf = new Uint8Array(4);
  const pickMat = new THREE.ShaderMaterial({ vertexShader: DEPTH_VS, fragmentShader: DEPTH_FS, uniforms: { uNear: { value: 0.1 }, uFar: { value: 100 } }, side: THREE.DoubleSide });
  const pickScene = new THREE.Scene(); const pickMesh = new THREE.Mesh(new THREE.BufferGeometry(), pickMat); pickMesh.matrixAutoUpdate = false; pickMesh.frustumCulled = false; pickScene.add(pickMesh);
  const ndc = new THREE.Vector2(), tv = new THREE.Vector3(), tv2 = new THREE.Vector3(), rc = new THREE.Raycaster();
  function pickWorld(cx, cy) {
    if (!geo) return null; const rect = canvas.getBoundingClientRect(); const x = Math.floor(cx - rect.left), y = Math.floor(cy - rect.top); if (x < 0 || y < 0 || x >= rect.width || y >= rect.height) return null;
    pickMesh.geometry = geo; const cam = vp.camera; cam.updateMatrixWorld(); const fwd = cam.getWorldDirection(tv2); const bs = geo.boundingSphere; if (!bs) return null;
    const dc = tv.copy(bs.center).sub(cam.position).dot(fwd); const near2 = Math.max(1e-4, dc - bs.radius * 1.2 - 1e-3), far = Math.max(near2 + 1e-3, dc + bs.radius * 1.2 + 1e-3);
    pickMat.uniforms.uNear.value = near2; pickMat.uniforms.uFar.value = far;
    const r = vp.renderer; const prevT = r.getRenderTarget(), prevC = r.getClearColor(new THREE.Color()), prevA = r.getClearAlpha();
    cam.setViewOffset(rect.width, rect.height, x, y, 1, 1);
    try { r.setRenderTarget(pickRT); r.setClearColor(0xffffff, 1); r.clear(); r.render(pickScene, cam); r.readRenderTargetPixels(pickRT, 0, 0, 1, 1, pickBuf); }
    finally { cam.clearViewOffset(); r.setRenderTarget(prevT); r.setClearColor(prevC, prevA); }
    if (pickBuf[0] === 255 && pickBuf[1] === 255 && pickBuf[2] === 255) return null;
    const depth = near2 + (pickBuf[0] / 255 + pickBuf[1] / 65025 + pickBuf[2] / 16581375) * (far - near2);
    ndc.set(((x + 0.5) / rect.width) * 2 - 1, -((y + 0.5) / rect.height) * 2 + 1); rc.setFromCamera(ndc, cam);
    const { origin, direction } = rc.ray; const t = (depth - tv.copy(origin).sub(cam.position).dot(fwd)) / direction.dot(fwd);
    return origin.clone().addScaledVector(direction, t);
  }
  function radiusAt(p) {
    const cam = vp.camera, H = canvas.getBoundingClientRect().height || 1;
    const wpp = cam.isPerspectiveCamera ? (2 * Math.max(1e-4, tv.copy(p).sub(cam.position).dot(cam.getWorldDirection(tv2))) * Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2)) / H : (cam.top - cam.bottom) / cam.zoom / H;
    return opt.size * wpp;
  }

  /* ---------- Brush outline ---------- */
  const circ = []; for (let i = 0; i <= 64; i++) { const a = (i / 64) * Math.PI * 2; circ.push(Math.cos(a), Math.sin(a), 0); }
  const ringGeo = new THREE.BufferGeometry(); ringGeo.setAttribute('position', new THREE.Float32BufferAttribute(circ, 3));
  const ringDark = new THREE.Line(ringGeo, new THREE.LineBasicMaterial({ color: 0x15171c, depthTest: false, transparent: true, opacity: 0.85 })); ringDark.scale.setScalar(1.03);
  const ringLight = new THREE.Line(ringGeo, new THREE.LineBasicMaterial({ color: 0xffffff, depthTest: false, transparent: true }));
  const ring = new THREE.Group(); ring.add(ringDark, ringLight); ring.renderOrder = 999; ringDark.renderOrder = ringLight.renderOrder = 999; ring.visible = false; group.add(ring);
  const Z = new THREE.Vector3(0, 0, 1);
  function placeRing(p, e) {
    let nx = 0, ny = 0, nz = 0, c = 0; const r = radiusAt(p); near(p, r, (i) => { nx += ptN[i * 3]; ny += ptN[i * 3 + 1]; nz += ptN[i * 3 + 2]; c++; });
    const n = c ? new THREE.Vector3(nx, ny, nz).normalize() : vp.camera.getWorldDirection(tv).negate();
    ring.position.copy(p).addScaledVector(n, r * 0.02); ring.quaternion.setFromUnitVectors(Z, n); ring.scale.setScalar(r); ring.visible = true;
    const o = opOf(e); ringLight.material.color.set(o === 'smooth' ? '#8ee6a0' : o === 'remove' ? '#7cc4ff' : o === 'set' ? '#ffd166' : '#ffffff'); vp.request();
  }
  const opOf = (e) => { if (e?.shiftKey) return 'smooth'; if (e && mod(e)) return opt.op === 'add' ? 'remove' : opt.op === 'remove' ? 'add' : opt.op; return opt.op; };

  /* ---------- Changing weights ---------- */
  /** Set joint k's weight at point i, sharing the rest among the point's other unlocked joints (all four add up to 1). */
  function setWeight(i, k, target) {
    if (locked.has(k)) return false; const o = i * 4; let s = -1;
    for (let q = 0; q < 4; q++) if (W.idx[o + q] === k && W.w[o + q] > 0) { s = q; break; }
    if (s < 0) {
      if (target <= 1e-4) return false; let best = -1, bw = Infinity;
      for (let q = 0; q < 4; q++) { const wq = W.w[o + q]; if (wq > 0 && locked.has(W.idx[o + q])) continue; if (wq < bw) { bw = wq; best = q; } }
      if (best < 0) return false; s = best; W.idx[o + s] = k; W.w[o + s] = 0; // a weak joint makes room; its share goes to the others below
    }
    let lockedSum = 0, others = 0; for (let q = 0; q < 4; q++) { if (q === s) continue; const wq = W.w[o + q]; if (wq <= 0) continue; if (locked.has(W.idx[o + q])) lockedSum += wq; else others += wq; }
    const free = Math.max(0, 1 - lockedSum); let v = clamp(target, 0, free); const restW = free - v;
    if (others > 1e-6) { const f = restW / others; for (let q = 0; q < 4; q++) if (q !== s && W.w[o + q] > 0 && !locked.has(W.idx[o + q])) W.w[o + q] *= f; }
    else if (restW > 1e-6) { // nothing else pulls this point: the joint next to it in the chain takes the rest
      const p = parentOf[k]; let q2 = -1; if (p >= 0 && !locked.has(p)) for (let q = 0; q < 4; q++) if (q !== s && W.w[o + q] <= 0) { q2 = q; break; }
      if (q2 >= 0) { W.idx[o + q2] = p; W.w[o + q2] = restW; } else v = free;
    }
    W.w[o + s] = v; return true;
  }
  /** Mix point i's weights toward its neighbors' (by f), keeping locked joints as they are. */
  function smoothPoint(i, f) {
    const nb = adj[i]; if (!nb?.length) return false; const mix = new Map(); let lockedSum = 0; const own = new Map();
    for (let q = 0; q < 4; q++) { const w = W.w[i * 4 + q]; if (w > 0) own.set(W.idx[i * 4 + q], w); }
    for (const [j, w] of own) { if (locked.has(j)) { mix.set(j, w); lockedSum += w; } else mix.set(j, w * (1 - f)); }
    for (const n of nb) for (let q = 0; q < 4; q++) { const w = W.w[n * 4 + q]; if (w <= 0) continue; const j = W.idx[n * 4 + q]; if (locked.has(j)) continue; mix.set(j, (mix.get(j) || 0) + (w * f) / nb.length); }
    let un = 0; for (const [j, w] of mix) if (!locked.has(j)) un += w; const want = Math.max(0, 1 - lockedSum);
    if (un > 1e-9) for (const [j, w] of mix) if (!locked.has(j)) mix.set(j, (w * want) / un);
    const top = [...mix].filter(([, w]) => w > 1e-5).sort((a, b) => b[1] - a[1]).slice(0, 4); let s = 0; for (const [, w] of top) s += w; if (!top.length) return false;
    for (let q = 0; q < 4; q++) { const e = top[q]; W.idx[i * 4 + q] = e ? e[0] : 0; W.w[i * 4 + q] = e ? e[1] / s : 0; }
    return true;
  }
  /** One touch of the brush at p (world), radius r. */
  function dab(p, r, op, amount, touched) {
    const k = cur, amt = clamp(amount, 0, 1);
    const one = (i, kk, f) => {
      let ok;
      if (op === 'smooth') ok = smoothPoint(i, Math.min(1, f * 0.9));
      else { const w = weightOf(i, kk); const t = op === 'add' ? w + (1 - w) * f * 0.5 : op === 'remove' ? w - w * f * 0.5 - f * 0.02 : w + (opt.value - w) * Math.min(1, f * 0.8); ok = setWeight(i, kk, clamp(t, 0, 1)); }
      if (ok) touched.add(i);
    };
    near(p, r, (i, d) => { const f = fall(d / r) * amt; if (f <= 1e-4) return; one(i, k, f); if (opt.mirror && mirrorOK) { const m = mirrorP[i]; if (m >= 0 && m !== i) one(m, mirrorJ[k], f); } });
  }

  /* ---------- Strokes ---------- */
  const pressureOf = (ev) => (ev.pointerType === 'pen' && ev.pressure > 0 ? ev.pressure : 1);
  function startStroke(e, p) {
    stroke = { op: opOf(e), last: p, touched: new Set(), dabs: 0 };
    const r = radiusAt(p); paintAlong(p, p, r, pressureOf(e)); placeRing(p, e);
  }
  function moveStroke(e) {
    const p = pickWorld(e.clientX, e.clientY); if (!p) return; const r = radiusAt(p);
    if (p.distanceTo(stroke.last) < r * 0.12) { placeRing(p, e); return; }
    paintAlong(stroke.last, p, r, pressureOf(e)); stroke.last = p; placeRing(p, e);
  }
  function paintAlong(a, b, r, pressure) {
    const steps = Math.max(1, Math.ceil(a.distanceTo(b) / (r * 0.25))); const t = new Set();
    for (let s = 1; s <= steps; s++) { const p = a.clone().lerp(b, s / steps); dab(p, r, stroke.op, opt.strength * pressure * 0.55, t); stroke.dabs++; }
    if (!t.size) return; for (const i of t) { stroke.touched.add(i); posePoint(i); }
    recolor(t); upload(false, t);
  }
  function endStroke() {
    if (!stroke) return; const s = stroke; stroke = null; window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp); window.removeEventListener('pointercancel', onUp);
    if (!s.touched.size) return; save('Paint skin weights'); normals(); upload(true); buildGrid();
  }
  const onMove = (e) => { if (stroke) { pendingMove = e; vp.request(); } };
  const onUp = () => endStroke();
  /** Store the live weights in the scene (one undo step). */
  function save(label) { const r = E.rec(id); if (!r?.skin) return; E.edit(label, () => { R.encodeSkin(r.skin, W.idx, W.w); }); held = r.skin.rev; }

  /* ---------- Whole-shape actions ---------- */
  function smoothAll(passes = 2) { for (let p = 0; p < passes; p++) for (let i = 0; i < nv; i++) smoothPoint(i, 0.5); afterAll('Smooth skin weights'); }
  /** Drop influences under min (they barely move the point) and share their weight among the rest. */
  function prune(min = 0.05) {
    let n = 0;
    for (let i = 0; i < nv; i++) { let s = 0, cut = false; for (let q = 0; q < 4; q++) { const w = W.w[i * 4 + q]; if (w > 0 && w < min && !locked.has(W.idx[i * 4 + q])) { W.w[i * 4 + q] = 0; cut = true; n++; } s += W.w[i * 4 + q]; } if (cut && s > 1e-6) for (let q = 0; q < 4; q++) W.w[i * 4 + q] /= s; }
    afterAll('Prune small weights'); return n;
  }
  /** Copy the weights of one side to the other (the side the shape's +X points to, onto the -X side, or the other way). */
  function mirrorWeights(fromPositive = true) {
    if (!mirrorOK) return false; let n = 0;
    for (let i = 0; i < nv; i++) {
      const x = rest[i * 3]; const m = mirrorP[i]; if (m < 0 || m === i || Math.abs(x) < 1e-6 || (fromPositive ? x <= 0 : x >= 0)) continue;
      for (let q = 0; q < 4; q++) { const w = W.w[i * 4 + q]; W.idx[m * 4 + q] = w > 0 ? mirrorJ[W.idx[i * 4 + q]] : 0; W.w[m * 4 + q] = w; } n++;
    }
    afterAll('Mirror skin weights'); return n > 0;
  }
  /** Give the chosen joint an exact amount on every point (or take it away with 0). */
  function flood(value = opt.value) { for (let i = 0; i < nv; i++) setWeight(i, cur, value); afterAll('Fill skin weights'); }
  function afterAll(label) { for (let i = 0; i < nv; i++) posePoint(i); normals(); upload(true); buildGrid(); recolor(); save(label); }

  /* ---------- Entering and leaving ---------- */
  function enter(objId) {
    const r = E.rec(objId); if (!r?.skin?.joints?.length) { toast('Select a shape that is bound to joints (Skin ▸ Bind skin) to paint its weights.', { ms: 3200 }); return false; }
    if (E.tool && E.tool !== api) E.tool.exit(); if (id) exit();
    id = objId; rec = r; locked = new Set(); cur = 0;
    const sel = E.selIds().map((x) => r.skin.joints.indexOf(x)).find((k) => k >= 0); if (sel != null) cur = sel;
    vp.tool = tool; load(r); const o = vp.objects.get(id); if (o) { origMat = o.material; o.material = hiddenMat; } // our posed copy shows instead
    vp.helpers.add(group); vp.select(null); vp.gizmo.detach(); E.setTool(api); bar();
    E.hint('Drag on the shape to paint the chosen joint’s pull · Ctrl takes it away · Shift smooths · Click a joint to paint it · [ ] brush size · Tab when done');
    return true;
  }
  function exit() {
    if (!id) return; if (stroke) endStroke();
    const was = id; const o = vp.objects.get(was); if (o && origMat && o.material === hiddenMat) o.material = origMat;
    id = null; rec = null; origMat = null; pendingHover = pendingMove = null; lastHit = null; ring.visible = false;
    vp.helpers.remove(group); barEl?.remove(); barEl = null; canvas.style.cursor = ''; vp.tool = null; E.setTool(null); E.hint(null);
    vp.sigs.delete(was); E.refresh(); E.select(was);
  }
  function refresh() {
    if (!id || stroke) return; const r = E.rec(id);
    if (!r?.skin?.joints?.length) { exit(); return; } // undone back to before binding
    rec = r; if (r.skin.rev !== held || r.skin.joints.join() !== joints.join() || baseMesh(r.geometry || {}).v.length !== nv) { load(r); bar(); }
    const o = vp.objects.get(id); if (o && o.material !== hiddenMat) { origMat = o.material; o.material = hiddenMat; }
  }
  function setJoint(k) { if (k < 0 || k >= joints.length) return; cur = k; recolor(); bar(); E.refreshPanel(); vp.request(); }
  function setOption(k, v) { opt[k] = v; saveOpts(); if (k === 'view') recolor(); if (k === 'wire' && wire) { wire.visible = !!v; vp.request(); } bar(); E.refreshPanel(); }
  function toggleLock(k) { if (locked.has(k)) locked.delete(k); else locked.add(k); E.refreshPanel(); }
  function key(e) {
    if (!id) return false; const go = (fn) => { e.preventDefault(); fn(); return true; };
    if (e.key === 'Tab' || e.key === 'Escape' || e.key === 'Enter') return go(exit);
    if (e.key === '[' || e.key === ']') return go(() => setOption('size', clamp(Math.round(opt.size * (e.key === ']' ? 1.15 : 1 / 1.15)), 4, 400)));
    if (!mod(e) && !e.altKey && ['1', '2', '3', '4'].includes(e.key)) return go(() => setOption('op', ORDER[+e.key - 1]));
    if (!mod(e) && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) return go(() => setJoint(clamp(cur + (e.key === 'ArrowDown' ? 1 : -1), 0, joints.length - 1)));
    return false;
  }

  /* ---------- Bar and panel ---------- */
  const jointName = (k) => E.rec(joints[k])?.name || 'Missing joint';
  function bar() {
    if (!id) return; const old = barEl;
    const jsel = select({ options: treeOrder().map(({ k, depth }) => ({ value: String(k), label: '\u2002'.repeat(depth) + jointName(k) })), value: String(cur), onChange: (v) => setJoint(+v) });
    barEl = h('div.em-bar.wp-bar', h('span.em-title', icon('paintbrush', 14), h('span', 'Weights')), jsel,
      h('span.wp-ops', segmented({ options: ORDER.map((k, i) => ({ value: k, icon: WEIGHT_BRUSHES[k].icon, title: `${WEIGHT_BRUSHES[k].label} (${i + 1}): ${WEIGHT_BRUSHES[k].desc}` })), value: opt.op, onChange: (v) => setOption('op', v) })),
      slider({ label: 'Size', min: 4, max: 400, step: 1, value: opt.size, onInput: (v) => { opt.size = v; saveOpts(); } }).el,
      h('span.wp-str', slider({ label: opt.op === 'set' ? 'Amount' : 'Strength', min: 0, max: 1, step: 0.01, value: opt.op === 'set' ? opt.value : opt.strength, format: (v) => Math.round(v * 100) + '%', onInput: (v) => { if (opt.op === 'set') opt.value = v; else opt.strength = v; saveOpts(); } }).el),
      h('div.sep'), button({ icon: 'check', label: 'Done', title: 'Finish (Tab)', size: 'sm', variant: 'primary', onClick: exit }));
    if (old) old.replaceWith(barEl); else vp.container.append(barEl);
  }
  /** The skin's joints in skeleton order, with their depth. */
  function treeOrder() {
    const set = new Set(joints); const out = []; const seen = new Set();
    const walk = (jid, depth) => { if (seen.has(jid)) return; seen.add(jid); const k = joints.indexOf(jid); if (k >= 0) out.push({ k, depth }); for (const c of E.doc.objects) if (c.parent === jid && set.has(c.id)) walk(c.id, depth + 1); };
    for (const jid of joints) { const p = E.rec(jid)?.parent; if (!p || !set.has(p)) walk(jid, 0); }
    for (let k = 0; k < joints.length; k++) if (!seen.has(joints[k])) out.push({ k, depth: 0 });
    return out;
  }
  function inspector() {
    if (!id) return [];
    const sec = (title, ...kids) => h('div.se-sec', h('div.se-sec-h', typeof title === 'string' ? h('span.grow', title) : title), ...kids.filter(Boolean));
    const list = h('div.wp-joints', ...treeOrder().map(({ k, depth }) => {
      const lk = h('span.lk' + (locked.has(k) ? '.on' : ''), { title: locked.has(k) ? 'Locked: painting leaves this joint’s weights as they are. Click to unlock.' : 'Lock: keep this joint’s weights as they are while painting others', onclick: (e) => { e.stopPropagation(); toggleLock(k); } }, icon(locked.has(k) ? 'lock' : 'lock-open', 12));
      return h('div.wp-j' + (k === cur ? '.on' : ''), { style: { paddingLeft: 6 + depth * 12 + 'px' }, onclick: () => setJoint(k) }, h('span.sw', { style: { background: '#' + jointColor(k).getHexString() } }), h('span.nm', jointName(k)), lk);
    }));
    queueMicrotask(() => list.querySelector('.wp-j.on')?.scrollIntoView({ block: 'nearest' }));
    return [
      sec(h('span.grow', h('span.row', icon('paintbrush', 14), ' Paint skin weights')),
        h('div.small.muted', `${E.rec(id)?.name || 'Shape'} · painting `, h('b', jointName(cur))),
        h('div.wp-scale', { style: { background: opt.view === 'gray' ? 'linear-gradient(90deg,#101010,#fff)' : HEAT_CSS } }), h('div.wp-scale-l', h('span', 'No pull'), h('span', 'Half'), h('span', 'All of it')),
        h('div.row.wrap', ...ORDER.map((k, i) => button({ icon: WEIGHT_BRUSHES[k].icon, label: WEIGHT_BRUSHES[k].label, title: `${WEIGHT_BRUSHES[k].desc} (${i + 1})`, size: 'sm', variant: opt.op === k ? 'primary' : 'subtle', onClick: () => setOption('op', k) }))),
        h('div.small.muted', WEIGHT_BRUSHES[opt.op].desc),
        slider({ label: 'Brush size', min: 4, max: 400, step: 1, value: opt.size, format: (v) => v + ' px', onInput: (v) => { opt.size = v; saveOpts(); } }).el,
        slider({ label: 'Strength', min: 0.01, max: 1, step: 0.01, value: opt.strength, format: (v) => Math.round(v * 100) + '%', onInput: (v) => { opt.strength = v; saveOpts(); } }).el,
        opt.op === 'set' ? slider({ label: 'Amount to paint', min: 0, max: 1, step: 0.01, value: opt.value, format: (v) => Math.round(v * 100) + '%', onInput: (v) => { opt.value = v; saveOpts(); } }).el : null,
        h('label.row.small', (() => { const t = toggle({ value: opt.mirror && mirrorOK, onChange: (v) => setOption('mirror', v) }); if (!mirrorOK) t.querySelector('input').disabled = true; return t; })(), mirrorOK ? 'Mirror: paint both sides at once (left and right joints)' : `Mirror (${mirrorWhy})`),
        h('div.rg-row', h('span.small.grow', 'Show'), segmented({ options: Object.entries(VIEWS).map(([value, label]) => ({ value, label })), value: opt.view, onChange: (v) => setOption('view', v) })),
        h('label.row.small', toggle({ value: opt.wire, onChange: (v) => setOption('wire', v) }), 'Show the edges')),
      sec(h('span.grow', `Joints (${joints.length})`), h('div.small.muted', 'Click a joint here or in the view to paint it. Lock joints whose weights are right.'), list,
        h('div.row.wrap', button({ icon: 'lock', label: 'Lock all but this', size: 'sm', variant: 'ghost', onClick: () => { locked = new Set(joints.map((_, k) => k).filter((k) => k !== cur)); E.refreshPanel(); } }), button({ icon: 'lock-open', label: 'Unlock all', size: 'sm', variant: 'ghost', onClick: () => { locked.clear(); E.refreshPanel(); } }))),
      sec('Whole shape', h('div.row.wrap',
        button({ icon: 'waves', label: 'Smooth all', title: 'Soften every bend a little', size: 'sm', onClick: () => smoothAll(2) }),
        button({ icon: 'scissors', label: 'Prune small', title: 'Remove pulls under 5% (they only add wobble) and share them out', size: 'sm', onClick: () => { const n = prune(0.05); toast(n ? `Removed ${n} small pulls.` : 'Nothing small enough to remove.'); } }),
        button({ icon: 'flip-horizontal-2', label: 'Mirror +X to −X', title: 'Copy the weights of one side to the other', size: 'sm', disabled: !mirrorOK, onClick: () => { if (mirrorWeights(true)) toast('Weights copied to the other side.'); } }),
        button({ icon: 'flip-horizontal-2', label: 'Mirror −X to +X', size: 'sm', disabled: !mirrorOK, onClick: () => { if (mirrorWeights(false)) toast('Weights copied to the other side.'); } }),
        button({ icon: 'paint-bucket', label: `Fill with ${Math.round(opt.value * 100)}%`, title: 'Give the chosen joint this amount on every point', size: 'sm', onClick: () => flood(opt.value) })),
        h('div.row.wrap', button({ icon: 'check', label: 'Done', size: 'sm', variant: 'primary', onClick: exit }))),
    ];
  }

  /* ---------- Viewport hooks ---------- */
  const rayAt = (e) => { const rect = canvas.getBoundingClientRect(); ndc.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1); rc.setFromCamera(ndc, vp.camera); return rc; };
  const tool = {
    ownsGizmo: true,
    holds: (oid) => oid === id,
    rebuilt: (oid, o) => { if (oid === id) { origMat = o.material; o.material = hiddenMat; } },
    capture(e) {
      if (e.button !== 0 || !geo) return false;
      const jid = vp.rigDisplay?.pick(rayAt(e)); const k = jid ? joints.indexOf(jid) : -1; if (k >= 0) { setJoint(k); return true; } // a joint: paint that one
      const p = pickWorld(e.clientX, e.clientY); if (!p) return false; // beside the shape: turn the view as usual
      startStroke(e, p); window.addEventListener('pointermove', onMove); window.addEventListener('pointerup', onUp); window.addEventListener('pointercancel', onUp); return true;
    },
    hover(e) { if (!stroke) { pendingHover = e; vp.request(); } },
    leave() { pendingHover = null; ring.visible = false; canvas.style.cursor = ''; vp.request(); },
    tick() {
      if (!id) return false; let did = false;
      if (!stroke && repose()) did = true; // a joint moved (or the time changed): show the new pose
      if (stroke && pendingMove) { const ev = pendingMove; pendingMove = null; moveStroke(ev); return true; }
      if (!stroke && pendingHover) {
        const ev = pendingHover; pendingHover = null; const jid = vp.rigDisplay?.pick(rayAt(ev)); if (jid && joints.includes(jid)) { ring.visible = false; canvas.style.cursor = 'pointer'; return true; }
        const p = pickWorld(ev.clientX, ev.clientY); lastHit = p; if (!p) { if (ring.visible) { ring.visible = false; canvas.style.cursor = ''; } return true; }
        placeRing(p, ev); canvas.style.cursor = 'crosshair'; return true;
      }
      return did;
    },
  };
  const api = {
    name: 'weights', get active() { return !!id; }, get id() { return id; }, tool, timelineKeys: true,
    enter, exit, key, refresh, inspector, setJoint, setOption, toggleLock, smoothAll, prune, mirrorWeights, flood, pickWorld,
    get joint() { return joints[cur] || null; }, get options() { return { ...opt }; }, get mirrorable() { return mirrorOK; },
    /** For tests and the AI: the weight of a joint (id) at a point. */
    weightAt: (i, jid) => (W ? weightOf(i, joints.indexOf(jid)) : 0),
    /** For tests: paint one stroke between two world points as if dragged. */
    strokeWorld(a, b, { op = opt.op, radius = 0.2, strength = opt.strength } = {}) {
      if (!id) return 0; stroke = { op, last: a, touched: new Set(), dabs: 0 }; const was = opt.strength; opt.strength = strength;
      try { paintAlong(new THREE.Vector3(...a), new THREE.Vector3(...b), radius, 1); } finally { opt.strength = was; }
      const n = stroke.touched.size; endStroke(); return n;
    },
  };
  return api;
}
