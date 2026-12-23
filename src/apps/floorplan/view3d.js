// Enterprise Floor Plan: the plan in 3D. Walls rise from the plan with real openings, floors get their
// materials, furniture is built from simple shapes, and the sun casts shadows. Orbit around it like a doll's
// house, or walk through it at eye height. Pictures and 3D models (glTF, OBJ) can be saved.
import * as THREE from 'three';
import { OrbitControls, PointerLockControls, RoomEnvironment, GLTFExporter, OBJExporter, RoundedBoxGeometry } from 'three/addons';
import { h } from '../../core/dom.js';
import { segmented, iconBtn, toast } from '../../core/ui.js';
import * as G from './geom.js';
import * as M from './model.js';
import { ITEMS } from './catalog.js';
import { FLOORS, floorColor, safeColor, openingFrame } from './render2d.js';

const DEG = Math.PI / 180;
const DOOR_ANGLE = 28;
const SLAB = 18;

/* ----------------------------------------------------------- materials */
const NAMED = {
  wood: { color: '#b08a62', roughness: 0.6 }, darkwood: { color: '#5e4430', roughness: 0.55 }, metal: { color: '#9aa1a9', metalness: 0.6, roughness: 0.38 },
  chrome: { color: '#dde1e5', metalness: 1, roughness: 0.14 }, black: { color: '#222428', roughness: 0.5 }, white: { color: '#f4f4f2', roughness: 0.55 }, offwhite: { color: '#ece7dc', roughness: 0.8 },
  stone: { color: '#d8d4cc', roughness: 0.35 }, glass: { color: '#cfe8f3', roughness: 0.04, transparent: true, opacity: 0.28, metalness: 0 }, mirror: { color: '#eef3f6', metalness: 1, roughness: 0.03 },
  screen: { color: '#0d0e11', roughness: 0.18, metalness: 0.2 }, ceramic: { color: '#fbfbfb', roughness: 0.12 }, water: { color: '#4fb6d6', roughness: 0.04, transparent: true, opacity: 0.75 },
  rubber: { color: '#1e1f22', roughness: 0.92 }, bark: { color: '#6b4f36', roughness: 0.9 }, pot: { color: '#b5654a', roughness: 0.8 }, lampshade: { color: '#f3ead8', roughness: 0.9, emissive: '#fff2d6', emissiveIntensity: 0.0 }, canvas: { color: '#e9e2d3', roughness: 0.9 },
};
function shade(hex, k) { const c = new THREE.Color(hex); const hsl = {}; c.getHSL(hsl); c.setHSL(hsl.h, hsl.s, Math.max(0, Math.min(1, hsl.l + k))); return '#' + c.getHexString(); }

/* ------------------------------------------- procedural floor textures */
// Simple original patterns drawn on a canvas: boards, tiles and stone slabs (nothing downloaded).
const texCache = new Map();
function floorTexture(kind, color) {
  const key = kind + color; if (texCache.has(key)) return texCache.get(key);
  const S = 512; const c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d');
  const base = new THREE.Color(color); x.fillStyle = '#' + base.getHexString(); x.fillRect(0, 0, S, S);
  let rnd = 1; const rand = () => { rnd = (rnd * 16807) % 2147483647; return rnd / 2147483647; };
  if (kind === 'planks') {
    const rows = 8; const hgt = S / rows;
    for (let r = 0; r < rows; r++) {
      let px = -rand() * S * 0.5; while (px < S) { const len = S * (0.45 + rand() * 0.5); const k = (rand() - 0.5) * 0.09; x.fillStyle = '#' + base.clone().offsetHSL(0, 0, k).getHexString(); x.fillRect(px + 1, r * hgt + 1, len - 2, hgt - 2);
        x.strokeStyle = 'rgba(60,40,20,0.08)'; for (let g = 0; g < 5; g++) { x.beginPath(); const gy = r * hgt + 3 + rand() * (hgt - 6); x.moveTo(px + 4, gy); x.bezierCurveTo(px + len * 0.3, gy + (rand() - 0.5) * 6, px + len * 0.7, gy + (rand() - 0.5) * 6, px + len - 4, gy); x.stroke(); }
        px += len; }
      x.fillStyle = 'rgba(40,25,10,0.35)'; x.fillRect(0, r * hgt, S, 1.5);
    }
  } else if (kind === 'tiles') {
    const n = 4; const t = S / n; x.fillStyle = 'rgba(90,90,90,0.35)';
    for (let i = 0; i <= n; i++) { x.fillRect(i * t - 1.5, 0, 3, S); x.fillRect(0, i * t - 1.5, S, 3); }
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { x.fillStyle = `rgba(255,255,255,${0.04 + rand() * 0.06})`; x.fillRect(i * t + 2, j * t + 2, t - 4, t - 4); }
  } else if (kind === 'slabs') {
    for (let j = 0; j < 4; j++) for (let i = 0; i < 3; i++) { const off = j % 2 ? S / 6 : 0; x.fillStyle = '#' + base.clone().offsetHSL(0, 0, (rand() - 0.5) * 0.06).getHexString(); x.fillRect(((i * S) / 3 + off) % S + 2, (j * S) / 4 + 2, S / 3 - 4, S / 4 - 4); }
    x.fillStyle = 'rgba(80,70,60,0.3)'; for (let j = 0; j <= 4; j++) x.fillRect(0, (j * S) / 4 - 1, S, 2);
  } else {
    for (let i = 0; i < 4000; i++) { x.fillStyle = `rgba(${rand() > 0.5 ? '255,255,255' : '0,0,0'},${rand() * 0.05})`; x.fillRect(rand() * S, rand() * S, 2, 2); }
  }
  const tex = new THREE.CanvasTexture(c); tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  texCache.set(key, tex); return tex;
}
const TEX_SIZE = { planks: 240, tiles: 120, slabs: 180, null: 200 };

/* ---------------------------------------------------------- geometry */
/** A straight-sided solid from a plan outline (cm), between heights y0 and y1. Plan y is world z. */
function prism(poly, y0, y1) {
  let pts = poly.filter((p, i) => !G.same(p, poly[(i + 1) % poly.length], 0.01)); if (pts.length < 3) return null;
  if (G.polyArea(pts) > 0) pts = pts.slice().reverse();
  const pos = []; const tri = THREE.ShapeUtils.triangulateShape(pts.map((p) => new THREE.Vector2(p[0], p[1])), []);
  const push = (a, b, c) => pos.push(...a, ...b, ...c);
  for (const [i, j, k] of tri) {
    let a = pts[i], b = pts[j], c = pts[k];
    const up = (b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1]);
    if (up < 0) [b, c] = [c, b];
    push([a[0], y1, a[1]], [b[0], y1, b[1]], [c[0], y1, c[1]]);
  }
  const topCount = pos.length / 3;
  for (const [i, j, k] of tri) {
    let a = pts[i], b = pts[j], c = pts[k];
    const up = (b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1]);
    if (up > 0) [b, c] = [c, b];
    push([a[0], y0, a[1]], [b[0], y0, b[1]], [c[0], y0, c[1]]);
  }
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length];
    push([p[0], y0, p[1]], [q[0], y0, q[1]], [q[0], y1, q[1]]); push([p[0], y0, p[1]], [q[0], y1, q[1]], [p[0], y1, p[1]]);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals();
  g.addGroup(0, topCount, 1); g.addGroup(topCount, pos.length / 3 - topCount, 0);
  return g;
}
/** A flat floor (or ceiling) shape at height y, facing up (or down). */
function flat(outline, holes, y, down = false) {
  const shape = new THREE.Shape(outline.map((p) => new THREE.Vector2(p[0], -p[1])));
  for (const hh of holes) shape.holes.push(new THREE.Path(hh.map((p) => new THREE.Vector2(p[0], -p[1]))));
  const g = new THREE.ShapeGeometry(shape); g.rotateX(-Math.PI / 2); if (down) g.rotateX(Math.PI); g.translate(0, y, 0);
  // world-size texture coordinates (cm)
  const pos = g.attributes.position; const uv = new Float32Array(pos.count * 2); for (let i = 0; i < pos.count; i++) { uv[i * 2] = pos.getX(i); uv[i * 2 + 1] = pos.getZ(i); }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); return g;
}

/* ------------------------------------------------------- the 3D model */
/**
 * Builds a plan as a three.js group (in centimetres; scale it by 0.01 for metres). opts: { upTo (last level
 * index shown), low (walls cut at a low height to see in), night (lamps on), ceilings, shapesOf(lv) }.
 */
export function buildPlan3D(plan, opts = {}) {
  const root = new THREE.Group(); root.name = plan.title || 'Floor plan';
  const mats = opts.mats || new Map(); const lights = [];
  const mat = (name, color) => {
    const key = name + '|' + (color || ''); if (mats.has(key)) return mats.get(key);
    let m;
    if (name === 'main' || name === 'main2' || name.startsWith('#')) m = new THREE.MeshStandardMaterial({ color: name.startsWith('#') ? name : name === 'main2' ? shade(color, 0.08) : color, roughness: 0.75 });
    else { const d = NAMED[name] || NAMED.white; m = d.transparent ? new THREE.MeshPhysicalMaterial({ ...d, depthWrite: false }) : new THREE.MeshStandardMaterial(d); if (name === 'lampshade' && opts.night) { m.emissiveIntensity = 0.9; } }
    mats.set(key, m); return m;
  };
  const mesh = (geo, m, { cast = true, receive = true } = {}) => { const x = new THREE.Mesh(geo, m); x.castShadow = cast; x.receiveShadow = receive; return x; };
  const upTo = opts.upTo ?? plan.levels.length - 1;
  plan.levels.forEach((lv, li) => {
    if (li > upTo) return;
    const LG = new THREE.Group(); LG.name = lv.name || `Floor ${li + 1}`; LG.position.y = lv.elev || 0; root.add(LG);
    const shapes = opts.shapesOf ? opts.shapesOf(lv) : M.roomShapes(lv);
    const wallH = (w) => (opts.low ? Math.min(w.h ?? lv.h, 110) : w.h ?? lv.h);
    // floors
    for (const r of lv.rooms) {
      const s = shapes.get(r.id); if (!s) continue; const f = FLOORS[r.floor] || FLOORS.wood; const col = floorColor(r) || '#e8e4dc';
      const key = `floor|${r.floor || ''}|${col}`; let m = mats.get(key);
      if (!m) { m = new THREE.MeshStandardMaterial({ color: '#ffffff', map: floorTexture(f.pattern, col), roughness: r.floor === 'tiles' || r.floor === 'marble' ? 0.25 : r.floor === 'carpet' || r.floor === 'grass' ? 0.95 : 0.6 }); mats.set(key, m); }
      const sz = TEX_SIZE[f.pattern] || 200; const g = flat(s.inner, s.holes, 0.2);
      const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / sz, uv.getY(i) / sz);
      const fm = mesh(g, m, { cast: false }); fm.name = r.name || 'Room'; LG.add(fm);
      if (li > 0 || opts.slabs) { const slab = prism(s.poly, -SLAB, 0); if (slab) LG.add(mesh(slab, [mat('offwhite'), mat('offwhite')], { cast: true })); }
      if (opts.ceilings) LG.add(mesh(flat(s.inner, s.holes, lv.h - 0.5, true), mat('white'), { cast: false }));
    }
    // walls, with openings cut out
    const J = G.wallJoints(lv.walls); const cap = mat('#3a3f47');
    for (const w of lv.walls) {
      const H = wallH(w); const poly = G.wallPoly(w, J); const wm = mat(safeColor(w.color, w.ext ? '#e9e4da' : '#efebe3')); const ms = [wm, opts.low ? cap : wm];
      const WG = new THREE.Group(); WG.name = 'Wall';
      for (const [s0, s1] of G.solidSpans(w, lv.openings)) { const g = prism(G.spanPoly(w, poly, s0, s1), 0, H); if (g) WG.add(mesh(g, ms)); }
      for (const o of lv.openings.filter((x) => x.wall === w.id)) {
        const part = G.spanPoly(w, poly, Math.max(0, o.at - o.w / 2), Math.min(G.wallLen(w), o.at + o.w / 2));
        const bottom = M.isDoor(o) ? 0 : Math.min(o.sill ?? 90, H); const top = Math.min(bottom + o.h, H);
        if (bottom > 0.5) { const g = prism(part, 0, bottom); if (g) WG.add(mesh(g, ms)); }
        if (top < H - 0.5) { const g = prism(part, top, H); if (g) WG.add(mesh(g, ms)); }
        if (!opts.low || top <= H) LG.add(openingModel(w, o, bottom, Math.min(top, H), mat, mesh));
      }
      LG.add(WG);
    }
    // furniture and fixtures
    for (const it of lv.items) {
      const def = ITEMS[it.type]; if (!def) continue; if (opts.low && (def.above && (it.elev ?? def.elev ?? 0) > 100)) continue;
      const color = safeColor(it.color, def.color);
      const kit = makeKit((name) => mat(name, color), mesh, (p, intensity, c) => lights.push({ p, intensity, color: c }));
      let parts = []; try { parts = def.model(kit, it.w, it.d, it.h) || []; } catch (e) { console.warn('model', it.type, e); }
      const IG = new THREE.Group(); IG.name = it.label || def.name; for (const p of parts) if (p) IG.add(p);
      IG.position.set(it.x, it.elev ?? def.elev ?? 0, it.y); IG.rotation.y = -(it.rot || 0) * DEG; if (it.flip) IG.scale.x = -1;
      IG.userData.item = it.id; LG.add(IG);
      // where the lamps are (in the level's space), for evening light
      IG.updateMatrix(); for (const l of lights) if (!l.done) { l.done = true; l.p.applyMatrix4(IG.matrix); l.p.y += LG.position.y; }
    }
  });
  if (opts.night && lights.length) {
    const pick = lights.slice(0, 12);
    for (const l of pick) { const pl = new THREE.PointLight(l.color || '#ffd7a0', 120 * (l.intensity || 0.5), 0, 2); pl.position.copy(l.p); pl.castShadow = false; root.add(pl); }
  }
  return root;
}

// The parts kit the catalog's models are written against (sizes in cm; see catalog.js).
function makeKit(mat, mesh, addLight) {
  const at = (m, x, y, z) => { m.position.set(x, y, z); return m; };
  return {
    box: (x, y, z, w, hh, d, m) => at(mesh(new THREE.BoxGeometry(Math.max(0.1, w), Math.max(0.1, hh), Math.max(0.1, d)), mat(m)), x, y + hh / 2, z),
    rbox: (x, y, z, w, hh, d, r, m) => { w = Math.max(0.2, w); hh = Math.max(0.2, hh); d = Math.max(0.2, d); const rr = Math.max(0.05, Math.min(r, w / 2 - 0.05, hh / 2 - 0.05, d / 2 - 0.05)); return at(mesh(new RoundedBoxGeometry(w, hh, d, 2, rr), mat(m)), x, y + hh / 2, z); },
    cyl: (x, y, z, r, hh, m, o = {}) => {
      const g = new THREE.CylinderGeometry(Math.max(0.05, o.rt ?? r), Math.max(0.05, r), Math.max(0.05, hh), o.seg || 24);
      if (o.axis === 'x') { g.rotateZ(Math.PI / 2); return at(mesh(g, mat(m)), x, y, z); }
      if (o.axis === 'z') { g.rotateX(Math.PI / 2); return at(mesh(g, mat(m)), x, y, z); }
      return at(mesh(g, mat(m)), x, y + hh / 2, z);
    },
    sphere: (x, y, z, r, m, o = {}) => { const s = at(mesh(new THREE.SphereGeometry(Math.max(0.1, r), 20, 14), mat(m)), x, y, z); if (o.sy) s.scale.y = o.sy; return s; },
    light: (x, y, z, intensity = 0.5, color) => { addLight(new THREE.Vector3(x, y, z), intensity, color); return new THREE.Object3D(); },
    lift: (m, dy) => { m.position.y += dy; return m; },
    shift: (m, dx, dz) => { m.position.x += dx; m.position.z += dz; return m; },
    place: (m, x, z, deg = 0, o = {}) => { const inner = new THREE.Group(); inner.add(m); inner.rotation.x = (o.tilt || 0) * DEG; inner.position.set(0, o.y || 0, o.z || 0); const g = new THREE.Group(); g.add(inner); g.rotation.y = -deg * DEG; g.position.set(x, 0, z); return g; },
    scaleZ: (m, s) => { m.scale.z *= s; return m; },
  };
}

// Frames, door leaves and glass for one opening, in the wall's space.
function openingModel(w, o, bottom, top, mat, mesh) {
  const F = openingFrame(w, o); const g = new THREE.Group(); g.name = M.OPENINGS[o.kind]?.name || 'Opening';
  g.position.set(F.c[0], 0, F.c[1]); g.rotation.y = Math.atan2(-F.d[1], F.d[0]);
  const t = w.t, hw = o.w / 2, H = top - bottom; const fr = mat('white'), fw = 5;
  const box = (x, y, z, sx, sy, sz, m) => { const b = mesh(new THREE.BoxGeometry(sx, sy, sz), m); b.position.set(x, y, z); g.add(b); return b; };
  if (H <= 1) return g;
  const door = M.isDoor(o);
  // frame (casing) around the opening
  if (o.kind !== 'opening') { box(-hw + fw / 2, bottom + H / 2, 0, fw, H, t + 1, fr); box(hw - fw / 2, bottom + H / 2, 0, fw, H, t + 1, fr); box(0, top - fw / 2, 0, o.w, fw, t + 1, fr); if (!door) box(0, bottom + fw / 2, 0, o.w, fw, t + 1, fr); }
  const side = o.flip ? -1 : 1;
  const leaf = (hingeX, len, dirX, glass = false) => {
    const pivot = new THREE.Group(); pivot.position.set(hingeX, bottom, side * (t / 2 - 2)); g.add(pivot);
    const L = new THREE.Group(); pivot.add(L); const lw = len - fw * 0.6, lh = H - fw - 1;
    const panel = mesh(new THREE.BoxGeometry(lw, lh, 4), glass ? mat('glass') : mat('#f2efe9')); panel.position.set(dirX * (lw / 2 + 1), lh / 2, 0); L.add(panel);
    if (glass) { for (const [x, y, sx, sy] of [[dirX * 3, lh / 2, 5, lh], [dirX * (lw - 2), lh / 2, 5, lh], [dirX * lw / 2, 3, lw, 6], [dirX * lw / 2, lh - 3, lw, 6]]) { const b = mesh(new THREE.BoxGeometry(sx, sy, 4.5), mat('white')); b.position.set(x, y, 0); L.add(b); } }
    const knob = mesh(new THREE.SphereGeometry(2.4, 12, 8), mat('chrome')); knob.position.set(dirX * (lw - 6), 100, side * 4); L.add(knob);
    pivot.rotation.y = (dirX > 0 ? -1 : 1) * side * DOOR_ANGLE * DEG; // opened a little, toward the side it swings to
  };
  switch (o.kind) {
    case 'door': if (o.hinge === 'end') leaf(hw - fw, o.w - fw * 2, -1); else leaf(-hw + fw, o.w - fw * 2, 1); break;
    case 'double': leaf(-hw + fw, hw - fw, 1); leaf(hw - fw, hw - fw, -1); break;
    case 'french': leaf(-hw + fw, hw - fw, 1, true); leaf(hw - fw, hw - fw, -1, true); break;
    case 'sliding': {
      // two glass panels on their own tracks, the second slid a little open
      const pw = hw + 4, ph = H - fw, y = bottom + ph / 2;
      for (const [x, z] of [[-hw / 2 + fw / 2, -2.5], [hw / 2 - fw / 2 - pw * 0.3, 2.5]]) { const p = mesh(new THREE.BoxGeometry(pw - 4, ph, 2), mat('glass')); p.position.set(x, y, z); g.add(p); box(x - pw / 2 + 2, y, z, 4, ph, 3, mat('metal')); box(x + pw / 2 - 2, y, z, 4, ph, 3, mat('metal')); }
      break;
    }
    case 'garage': { const p = mesh(new THREE.BoxGeometry(o.w - fw * 2, H - fw, 4), mat('#d9dadc')); p.position.set(0, bottom + (H - fw) / 2, side * -(t / 2 - 3)); g.add(p); for (let y = bottom + 45; y < top - 10; y += 45) box(0, y, side * -(t / 2 - 5.2), o.w - fw * 2, 1.2, 0.6, mat('#b9bbbe')); break; }
    case 'opening': break;
    default: {
      // windows: glass in the middle of the wall, with a cross bar and a sill inside
      const gl = mesh(new THREE.BoxGeometry(o.w - fw * 2, H - fw * 2, 1), mat('glass'), { cast: false }); gl.position.set(0, bottom + H / 2, 0); g.add(gl);
      if (o.w > 90) box(0, bottom + H / 2, 0, 4, H - fw * 2, 3, fr);
      if (o.kind !== 'tall') box(0, bottom - 1.5, 0, o.w + 8, 3, t + 6, mat('white')); // the sill
    }
  }
  return g;
}

/* ------------------------------------------------------------ the view */
export function createView3D(E) {
  const el = h('div.fp3');
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(2, devicePixelRatio)); renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.92;
  const canvas = renderer.domElement; canvas.className = 'fp3-canvas'; canvas.tabIndex = -1; el.appendChild(canvas);
  const scene = new THREE.Scene(); const pmrem = new THREE.PMREMGenerator(renderer); const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture; scene.environment = envTex; scene.environmentIntensity = 0.45;
  const camera = new THREE.PerspectiveCamera(50, 1, 0.05, 2000);
  const hemi = new THREE.HemisphereLight('#f4f7ff', '#8f877b', 0.55); scene.add(hemi);
  const sun = new THREE.DirectionalLight('#fff1dc', 1.9); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02; scene.add(sun, sun.target);
  const ground = new THREE.Mesh(new THREE.CircleGeometry(400, 64), new THREE.MeshStandardMaterial({ color: '#cfd6c6', roughness: 1 })); ground.rotation.x = -Math.PI / 2; ground.position.y = -0.003; ground.receiveShadow = true; ground.userData.noExport = true; scene.add(ground);
  const orbit = new OrbitControls(camera, canvas); orbit.enableDamping = false; orbit.maxPolarAngle = Math.PI * 0.495; orbit.screenSpacePanning = true; orbit.addEventListener('change', () => request());
  const walk = new PointerLockControls(camera, canvas);
  const mats = new Map(); let model = null; let dirty = true; let visible = false; let raf = 0; let bounds = null; let mode = 'orbit'; let framedFor = '';
  const opts = { low: localStorage.getItem('enterprise.floorplan.low') !== '0', night: false, all: false }; // walls are cut low to see inside, until someone turns that off

  /* toolbar on top of the 3D view */
  const modeSeg = segmented({ value: 'orbit', onChange: (v) => setMode(v), options: [{ value: 'orbit', icon: 'orbit', label: 'Look around' }, { value: 'walk', icon: 'footprints', label: 'Walk through' }] });
  const lowBtn = iconBtn('scan', 'Lower the walls to see inside', () => { opts.low = !opts.low; localStorage.setItem('enterprise.floorplan.low', opts.low ? '1' : '0'); lowBtn.classList.toggle('active', opts.low); rebuild(); });
  const nightBtn = iconBtn('moon', 'Evening light (lamps on)', () => { opts.night = !opts.night; nightBtn.classList.toggle('active', opts.night); rebuild(); });
  const allBtn = iconBtn('layers', 'Show the floors above too', () => { opts.all = !opts.all; allBtn.classList.toggle('active', opts.all); rebuild(); });
  lowBtn.classList.toggle('active', opts.low);
  const resetBtn = iconBtn('scan-search', 'Look at the whole plan', () => frameAll());
  const shotBtn = iconBtn('camera', 'Save a picture of this view', () => E.saveShot?.());
  const bar = h('div.fp3-bar', modeSeg.el || modeSeg, h('span.fp3-sep'), lowBtn, nightBtn, allBtn, resetBtn, shotBtn);
  const hint = h('div.fp3-hint', 'Drag to turn around the plan. Right-drag or Shift-drag to slide. Scroll to zoom.');
  const lockCover = h('div.fp3-lock', { style: { display: 'none' } }, h('div', h('b', 'Click to walk'), h('span', 'Move with W A S D or the arrow keys. Look with the mouse. Esc to stop.')));
  lockCover.addEventListener('click', () => { try { walk.lock(); } catch { /* no pointer lock */ } });
  el.append(bar, hint, lockCover);
  walk.addEventListener('lock', () => { lockCover.style.display = 'none'; loop(); });
  walk.addEventListener('unlock', () => { if (mode === 'walk') lockCover.style.display = ''; keys.clear(); });

  function size() { const r = el.getBoundingClientRect(); const w = Math.max(10, r.width), hh = Math.max(10, r.height); renderer.setSize(w, hh, false); camera.aspect = w / hh; camera.updateProjectionMatrix(); request(); }
  new ResizeObserver(() => { if (visible) size(); }).observe(el);
  function request() { if (!visible || raf) return; raf = requestAnimationFrame(() => { raf = 0; renderer.render(scene, camera); }); }

  function rebuild() {
    if (!visible) { dirty = true; return; }
    dirty = false; const P = E.plan(); if (!P) return;
    if (model) { scene.remove(model); disposeGeo(model); }
    const upTo = opts.all ? P.levels.length - 1 : P.li;
    model = buildPlan3D(P, { upTo, low: opts.low && mode !== 'walk', night: opts.night, ceilings: mode === 'walk', mats, shapesOf: (lv) => (lv === E.level() ? E.shapes() : M.roomShapes(lv)) });
    model.scale.setScalar(0.01); scene.add(model);
    const box = new THREE.Box3().setFromObject(model); bounds = box.isEmpty() ? new THREE.Box3(new THREE.Vector3(-3, 0, -3), new THREE.Vector3(3, 2.6, 3)) : box;
    const c = bounds.getCenter(new THREE.Vector3()), s = bounds.getSize(new THREE.Vector3()); const R = Math.max(4, s.x, s.z) * 0.75;
    sun.position.set(c.x + R * 0.8, R * 1.6 + 6, c.z + R * 0.6); sun.target.position.copy(c);
    const cam = sun.shadow.camera; cam.left = -R * 1.3; cam.right = R * 1.3; cam.top = R * 1.3; cam.bottom = -R * 1.3; cam.near = 0.5; cam.far = R * 5 + 20; cam.updateProjectionMatrix();
    ground.position.x = c.x; ground.position.z = c.z;
    hemi.intensity = opts.night ? 0.12 : 0.9; sun.intensity = opts.night ? 0.06 : 2.2; scene.environmentIntensity = opts.night ? 0.12 : 1;
    scene.background = new THREE.Color(opts.night ? '#151a24' : '#dfe7ee'); ground.material.color.set(opts.night ? '#2a2e35' : '#e7e4dd');
    request();
  }
  function disposeGeo(o) { o.traverse((x) => { if (x.geometry) x.geometry.dispose(); }); }
  function frameAll() {
    if (!bounds) return; const c = bounds.getCenter(new THREE.Vector3()), s = bounds.getSize(new THREE.Vector3()); const R = Math.max(3, s.x, s.z);
    camera.position.set(c.x + R * 0.55, Math.max(R * 0.95, 4), c.z + R * 0.85); orbit.target.set(c.x, Math.min(1, s.y / 3), c.z); camera.near = 0.05; camera.updateProjectionMatrix(); orbit.update(); request();
  }
  /* walking */
  const keys = new Set(); let lastT = 0;
  const onKey = (e, down) => { if (mode !== 'walk' || !walk.isLocked) return; const k = e.key.toLowerCase(); if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'shift'].includes(k)) { if (down) keys.add(k); else keys.delete(k); e.preventDefault(); e.stopPropagation(); } };
  document.addEventListener('keydown', (e) => onKey(e, true), true); document.addEventListener('keyup', (e) => onKey(e, false), true);
  function loop(t = performance.now()) {
    if (mode !== 'walk' || !visible || !walk.isLocked) return;
    const dt = Math.min(0.05, (t - (lastT || t)) / 1000); lastT = t;
    const speed = keys.has('shift') ? 3.2 : 1.6; const f = (keys.has('w') || keys.has('arrowup') ? 1 : 0) - (keys.has('s') || keys.has('arrowdown') ? 1 : 0); const r = (keys.has('d') || keys.has('arrowright') ? 1 : 0) - (keys.has('a') || keys.has('arrowleft') ? 1 : 0);
    if (f || r) { const before = camera.position.clone(); walk.moveForward(f * speed * dt); walk.moveRight(r * speed * dt); collide(before); }
    renderer.render(scene, camera); requestAnimationFrame(loop);
  }
  // keeps the walker out of walls (doorways are open, windows are not)
  function collide() {
    const L = E.level(); const p = [camera.position.x * 100, camera.position.z * 100]; const rad = 22;
    for (let pass = 0; pass < 2; pass++) for (const w of L.walls) {
      const doors = L.openings.filter((o) => o.wall === w.id && M.isDoor(o));
      for (const [s0, s1] of G.solidSpans(w, doors)) {
        const a = G.wallAt(w, s0), b = G.wallAt(w, s1); const pr = G.project(p, a, b); const lim = w.t / 2 + rad;
        if (pr.d < lim) { const away = G.norm(G.sub(p, pr.q)) || G.perp(G.wallDir(w)); const q = G.add(pr.q, G.mul(away, lim)); p[0] = q[0]; p[1] = q[1]; }
      }
    }
    camera.position.x = p[0] / 100; camera.position.z = p[1] / 100;
  }
  /**
   * Where to stand to see the most of a room: a spot clear of walls and furniture, looking along the
   * longest clear line across it (so usually from near a corner, towards the far one).
   */
  function viewpoint(L, shape) {
    if (!shape?.inner) return null; const poly = shape.inner, holes = shape.holes || []; const b = G.bounds(poly);
    const segs = L.walls.map((w) => [w.a, w.b]); const solid = L.items.filter((it) => { const d = ITEMS[it.type]; return d && !d.below && (it.elev ?? d.elev ?? 0) < 200; }) // anything you would walk into, low lamps too.map((it) => G.boxCorners(it.x, it.y, it.w + 30, it.d + 30, it.rot || 0));
    const free = (p) => G.inPoly(p, poly) && !holes.some((hh) => G.inPoly(p, hh)) && G.edgeDist(p, poly, holes) >= 45 && !solid.some((bx) => G.inPoly(p, bx));
    const ray = (p, d) => { let best = 3000; const q = G.add(p, G.mul(d, 3000)); for (const [a, c] of segs) { const x = G.segX(p, q, a, c); if (x && x.t * 3000 > 1) best = Math.min(best, x.t * 3000); } return best; };
    const step = Math.max(25, Math.min(b.w, b.h) / 8); let best = null;
    for (let x = b.x0 + step / 2; x < b.x1; x += step) for (let y = b.y0 + step / 2; y < b.y1; y += step) {
      const p = [x, y]; if (!free(p)) continue;
      for (let k = 0; k < 24; k++) {
        const a = (k / 24) * Math.PI * 2; const d = [Math.cos(a), Math.sin(a)];
        // the view takes in a cone, so the rays either side count too
        const l = ray(p, d) + 0.5 * (ray(p, [Math.cos(a - 0.35), Math.sin(a - 0.35)]) + ray(p, [Math.cos(a + 0.35), Math.sin(a + 0.35)]));
        if (!best || l > best.l) best = { l, at: p, dir: d };
      }
    }
    return best;
  }
  function setMode(m) {
    mode = m; modeSeg.set?.(m);
    if (m === 'walk') {
      orbit.enabled = false; hint.style.display = 'none'; lockCover.style.display = '';
      const L = E.level(); const shapes = E.shapes(); const selRoom = [...E.sel].map((id) => M.roomById(L, id)).find(Boolean);
      const r = selRoom || L.rooms.slice().sort((a, b) => (shapes.get(b.id)?.area || 0) - (shapes.get(a.id)?.area || 0))[0];
      const c = bounds ? bounds.getCenter(new THREE.Vector3()) : new THREE.Vector3(); const vp = viewpoint(L, r && shapes.get(r.id)) || { at: r ? r.at : [c.x * 100, c.z * 100], dir: [0, -1] };
      const eye = ((L.elev || 0) + 160) / 100; camera.position.set(vp.at[0] / 100, eye, vp.at[1] / 100); camera.near = 0.05; camera.updateProjectionMatrix();
      camera.lookAt(camera.position.x + vp.dir[0], eye - 0.12, camera.position.z + vp.dir[1]); // a little downward, to take in the furniture
      rebuild();
    } else {
      try { walk.unlock(); } catch { /* fine */ }
      orbit.enabled = true; hint.style.display = ''; lockCover.style.display = 'none'; rebuild(); frameAll();
    }
  }
  /** A picture of the current view, larger than the screen if asked. */
  async function shot(scale = 2) {
    const r = el.getBoundingClientRect(); const w = Math.round(Math.max(320, r.width) * scale), hh = Math.round(Math.max(240, r.height) * scale);
    const pr = renderer.getPixelRatio(); renderer.setPixelRatio(1); renderer.setSize(w, hh, false); camera.aspect = w / hh; camera.updateProjectionMatrix();
    renderer.render(scene, camera); const blob = await new Promise((res) => canvas.toBlob(res, 'image/png'));
    renderer.setPixelRatio(pr); size(); return blob;
  }
  /** The plan as a 3D file (binary glTF, in metres). */
  async function exportGLB() {
    const P = E.plan(); const g = buildPlan3D(P, { upTo: P.levels.length - 1, mats: new Map(), slabs: false }); g.scale.setScalar(0.01);
    const out = await new Promise((res, rej) => new GLTFExporter().parse(g, res, rej, { binary: true }));
    return new Blob([out], { type: 'model/gltf-binary' });
  }
  function exportOBJ() { const P = E.plan(); const g = buildPlan3D(P, { upTo: P.levels.length - 1, mats: new Map() }); g.scale.setScalar(0.01); g.updateMatrixWorld(true); return new Blob([new OBJExporter().parse(g)], { type: 'text/plain' }); }

  return {
    el,
    show() { visible = true; size(); const key = `${E.plan()?.id}:${E.plan()?.li}`; if (dirty || !model) { rebuild(); if (key !== framedFor) { framedFor = key; frameAll(); } } else request(); if (mode === 'walk') lockCover.style.display = walk.isLocked ? 'none' : ''; },
    hide() { visible = false; try { walk.unlock(); } catch { /* fine */ } },
    changed() { if (visible) { clearTimeout(this._t); this._t = setTimeout(() => rebuild(), 120); } else dirty = true; },
    get visible() { return visible; }, get walking() { return mode === 'walk' && walk.isLocked; }, setMode, frameAll, shot, exportGLB, exportOBJ,
    dispose() { renderer.dispose(); for (const m of mats.values()) m.dispose(); envTex.dispose(); pmrem.dispose(); },
  };
}
