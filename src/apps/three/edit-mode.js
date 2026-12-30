// Edit mode for Enterprise 3D and Enterprise Engine: change a shape point by point, edge by edge or face by face.
// The live mesh is edited in memory; every finished action is saved to the scene as one undo step.
import * as THREE from 'three';
import { LineSegments2, LineSegmentsGeometry, LineMaterial } from 'three/addons';
import { h, clear, injectCSS, clamp, mod } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { button, iconBtn, segmented, slider, toast, contextMenu, num, field, toggle } from '../../core/ui.js';
import * as M from './mesh.js';
import * as T from './mesh-tools.js';
import * as UV from './uv.js';
import { carryUVs } from './uv.js';
import { baseMesh, meshGeometry, shownModifiers } from './build.js';

const CSS = `
.em-bar { position: absolute; top: 8px; left: 50%; transform: translateX(-50%); width: max-content; display: flex; gap: 3px; align-items: center; padding: 4px 6px; background: var(--bg-1); border: 1px solid var(--line); border-radius: 10px; z-index: 3; box-shadow: 0 6px 20px rgba(0,0,0,.28); max-width: calc(100% - 180px); overflow-x: auto; }
.em-bar .sep { height: 18px; }
.em-bar .em-title { font-size: 12px; font-weight: 600; padding: 0 6px 0 2px; white-space: nowrap; color: var(--accent); }
.em-adjust { position: absolute; left: 10px; bottom: 36px; width: 250px; background: var(--bg-1); border: 1px solid var(--line); border-radius: 10px; padding: 8px 10px 10px; z-index: 3; display: flex; flex-direction: column; gap: 6px; box-shadow: 0 6px 20px rgba(0,0,0,.28); }
.em-adjust-h { display: flex; align-items: center; gap: 6px; font-weight: 600; font-size: 12px; }
.em-box { position: absolute; border: 1px dashed var(--accent); background: color-mix(in srgb, var(--accent) 14%, transparent); pointer-events: none; z-index: 2; }
.em-tools { display: grid; grid-template-columns: 1fr 1fr; gap: 4px; }
.em-tools .btn { justify-content: flex-start; }
.em-tools .btn kbd { margin-left: auto; }
.em-group-h { font-size: 11px; font-weight: 600; color: var(--text-3); text-transform: uppercase; letter-spacing: .04em; margin: 6px 0 1px; }
.em-group-h:first-child { margin-top: 0; }
.em-stats { display: grid; grid-template-columns: repeat(4, 1fr); gap: 4px; text-align: center; }
.em-stats b { display: block; font-size: 14px; } .em-stats span { font-size: 11px; opacity: .65; }
.em-xyz { display: grid; grid-template-columns: 54px 1fr 1fr 1fr; gap: 4px; align-items: center; font-size: 12px; }
.em-xyz input { width: 100% !important; }
`;

const SEAM = new THREE.Color('#ff5a5f');
const SEL = new THREE.Color('#ffa03a'), DARK = new THREE.Color('#15171c'), WIRE_X = new THREE.Color('#9aa3b2'), HOVER = new THREE.Color('#ffffff'), CUT = new THREE.Color('#ffd84d'), BAD = new THREE.Color('#ff5a4f'), CREASE = new THREE.Color('#e254ff'), HARD = new THREE.Color('#3fa7ff');
const emptySel = (mode) => ({ mode, verts: new Set(), edges: new Set(), faces: new Set() });
const cloneSel = (s) => ({ mode: s.mode, verts: new Set(s.verts), edges: new Set(s.edges), faces: new Set(s.faces) });
const count = (s) => (s.mode === 'vert' ? s.verts.size : s.mode === 'edge' ? s.edges.size : s.faces.size);
const NOUN = { vert: ['point', 'points'], edge: ['edge', 'edges'], face: ['face', 'faces'] };
const r3 = (v) => Math.round(v * 1000) / 1000;

/** Faces covered by a selection. */
export function facesOf(m, s) { return s.mode === 'face' ? new Set([...s.faces].filter((i) => m.f[i])) : M.convertSelection(m, s, 'face').faces; }
/** Edges covered by a selection (in face mode: every edge of the selected faces). */
export function edgesOf(m, s) {
  if (s.mode === 'edge') return new Set(s.edges);
  if (s.mode === 'face') { const out = new Set(); for (const fi of s.faces) { const f = m.f[fi]; if (f) for (let i = 0; i < f.length; i++) out.add(M.ekey(f[i], f[(i + 1) % f.length])); } return out; }
  return M.convertSelection(m, s, 'edge').edges;
}
const avgEdge = (m, faces) => { let t = 0, n = 0; for (const fi of faces) { const f = m.f[fi]; for (let i = 0; i < f.length; i++) { t += M.vec.len(M.vec.sub(m.v[f[i]], m.v[f[(i + 1) % f.length]])); n++; } } return n ? t / n : 0.5; };
const minEdge = (m, faces) => { let t = Infinity; for (const fi of faces) { const f = m.f[fi]; for (let i = 0; i < f.length; i++) t = Math.min(t, M.vec.len(M.vec.sub(m.v[f[i]], m.v[f[(i + 1) % f.length]]))); } return Number.isFinite(t) ? t : 0.5; };
const avgEdgeAt = (m, verts) => { let t = 0, n = 0; const set = new Set(verts); for (const f of m.f) for (let i = 0; i < f.length; i++) { const a = f[i], b = f[(i + 1) % f.length]; if (set.has(a) || set.has(b)) { t += M.vec.len(M.vec.sub(m.v[a], m.v[b])); n++; } } return n ? t / (n) : 0.5; };
const edgeSel = (m, s, edges) => M.convertSelection(m, { mode: 'edge', edges, verts: new Set(), faces: new Set() }, s.mode === 'face' ? 'edge' : s.mode);
const AXES = [{ value: 'x', label: 'X' }, { value: 'y', label: 'Y' }, { value: 'z', label: 'Z' }];
const pct = (v) => Math.round(v * 100) + '%';
const reach = (m) => { const b = M.bounds(m); return Math.max(0.5, ...b.min.map(Math.abs), ...b.max.map(Math.abs)) * 1.1; };
const toMode = (m, s, faces) => M.convertSelection(m, { mode: 'face', faces, verts: new Set(), edges: new Set() }, s.mode);

/**
 * The editing actions. run(mesh, selection, params) changes the mesh and returns { sel } (the new selection)
 * or { error } (a sentence for the person). defaults(mesh, selection) gives starting values for the Adjust panel.
 */
export const OPS = {
  extrude: {
    label: 'Extrude', icon: 'arrow-up-from-line', key: 'Ctrl+E', desc: 'Pull faces out to make new parts (arms, handles, legs).',
    params: { distance: { label: 'Distance', min: -5, max: 5, step: 0.01 }, individual: { label: 'Each face on its own', type: 'bool' } },
    defaults: (m, s) => ({ distance: r3(Math.max(0.05, avgEdge(m, facesOf(m, s)) * 0.5)) || 0.25, individual: false }),
    run(m, s, p) {
      const faces = facesOf(m, s);
      if (faces.size) {
        if (faces.size === m.f.length && !p.individual) return { error: 'Extruding every face does nothing. Select some faces first.' };
        const r = M.extrudeFaces(m, faces, p.distance, { individual: p.individual }); return { sel: toMode(m, s, r.faces) };
      }
      const em = M.edgeMap(m); const open = new Set([...edgesOf(m, s)].filter((k) => em.get(k)?.faces.length === 1));
      if (open.size) { const r = M.extrudeEdges(m, open, p.distance); const out = M.convertSelection(m, { mode: 'edge', edges: r.edges, verts: new Set(), faces: new Set() }, s.mode); return { sel: out }; }
      return { error: 'Select faces (or edges on an open border) to extrude.' };
    },
  },
  inset: {
    label: 'Inset', icon: 'square-dashed', key: 'I', desc: 'Make a smaller face inside each selected face (for panels, windows, screens).',
    params: { thickness: { label: 'Thickness', min: 0, max: 2, step: 0.005 }, depth: { label: 'Push in or out', min: -2, max: 2, step: 0.005 } },
    defaults: (m, s) => ({ thickness: r3(Math.max(0.01, minEdge(m, facesOf(m, s)) * 0.2)), depth: 0 }),
    run(m, s, p) { const faces = facesOf(m, s); if (!faces.size) return { error: 'Select faces to inset.' }; const r = M.insetFaces(m, faces, p.thickness, p.depth); return { sel: toMode(m, s, r.faces) }; },
  },
  bevel: {
    label: 'Bevel', icon: 'squircle', key: 'Ctrl+B', desc: 'Round off or cut sharp edges, so things look real.',
    params: { width: { label: 'Width', min: 0.001, max: 2, step: 0.005 }, segments: { label: 'Roundness (steps)', min: 1, max: 12, step: 1 } },
    defaults: (m, s) => ({ width: r3(Math.max(0.01, avgEdge(m, M.convertSelection(m, s, 'face').faces.size ? M.convertSelection(m, s, 'face').faces : new Set(m.f.map((_, i) => i))) * 0.1)), segments: 3 }),
    run(m, s, p) { const edges = edgesOf(m, s); if (!edges.size) return { error: 'Select edges (or faces) to bevel.' }; const r = M.bevelEdges(m, edges, p.width, p.segments); if (!r.faces.size) return { error: 'Only edges between two faces can be beveled.' }; return { sel: toMode(m, s, r.faces) }; },
  },
  loopcut: {
    label: 'Loop cut', icon: 'scissors-line-dashed', key: 'Ctrl+R', desc: 'Add a ring of edges around the shape, for more detail where you need it.',
    params: { cuts: { label: 'Number of cuts', min: 1, max: 32, step: 1 }, slide: { label: 'Slide', min: -1, max: 1, step: 0.01 } },
    defaults: () => ({ cuts: 1, slide: 0 }),
    run(m, s, p) { if (p.edge == null) return { error: 'Point at an edge to cut across it.' }; const r = M.loopCut(m, p.edge, p.cuts, p.slide); if (!r.edges.size) return { error: 'There is no ring of four-sided faces to cut here.' }; return { sel: M.convertSelection(m, { mode: 'edge', edges: r.edges, verts: new Set(), faces: new Set() }, s.mode === 'face' ? 'edge' : s.mode) }; },
  },
  subdivide: {
    label: 'Subdivide', icon: 'grid-2x2', desc: 'Split the selected faces into smaller ones.',
    params: { times: { label: 'Times', min: 1, max: 4, step: 1 } }, defaults: () => ({ times: 1 }),
    run(m, s, p) { let faces = facesOf(m, s); if (!faces.size) faces = new Set(m.f.map((_, i) => i)); for (let t = 0; t < p.times; t++) faces = M.subdivideFaces(m, faces).faces; return { sel: toMode(m, s, faces) }; },
  },
  merge: {
    label: 'Merge points', icon: 'merge', key: 'M', desc: 'Join the selected points into one.',
    params: { at: { label: 'Where', type: 'choice', options: [{ value: 'center', label: 'In the middle' }, { value: 'first', label: 'At the first' }, { value: 'last', label: 'At the last' }, { value: 'distance', label: 'Only close ones' }] }, distance: { label: 'Closer than', min: 0.0001, max: 1, step: 0.001 } },
    defaults: () => ({ at: 'center', distance: 0.001 }),
    run(m, s, p) {
      const verts = M.selectedVerts(m, s); if (verts.size < 2) return { error: 'Select two or more points to merge.' };
      if (p.at === 'distance') { const n = M.weld(m, p.distance, verts); return { sel: emptySel(s.mode), note: `Merged ${n} point${n === 1 ? '' : 's'}` }; }
      const order = s.mode === 'vert' ? [...s.verts] : [...verts]; const r = M.mergeVerts(m, new Set(order), p.at); return { sel: M.convertSelection(m, { mode: 'vert', verts: r.verts, edges: new Set(), faces: new Set() }, s.mode) };
    },
  },
  fill: {
    label: 'Fill', icon: 'paint-bucket', key: 'Shift+F', desc: 'Make a face between the selected points (closes holes).',
    run(m, s, p, view) { const verts = M.selectedVerts(m, s); if (verts.size < 3) return { error: 'Select three or more points around a hole to fill it.' }; const r = M.fillFace(m, verts, view); return { sel: toMode(m, s, r.faces) }; },
  },
  delete: {
    label: 'Delete', icon: 'trash-2', key: 'Del', desc: 'Remove the selection.',
    run(m, s, p) { if (!count(s)) return { error: 'Select something to delete.' }; M.deleteSelection(m, s, p?.what); return { sel: emptySel(s.mode) }; },
  },
  dissolve: {
    label: 'Dissolve', icon: 'eraser', desc: 'Remove edges but keep the surface (joins faces into one).',
    run(m, s) { const edges = s.mode === 'face' ? innerEdges(m, s.faces) : edgesOf(m, s); if (!edges.size) return { error: s.mode === 'face' ? 'Select faces that touch each other to join them.' : 'Select edges to dissolve.' }; M.dissolveEdges(m, edges); return { sel: emptySel(s.mode) }; },
  },
  duplicate: {
    label: 'Duplicate', icon: 'copy', key: 'Ctrl+D', desc: 'Copy the selected faces (then move the copy).',
    run(m, s) { const faces = facesOf(m, s); if (!faces.size) return { error: 'Select faces to duplicate.' }; const r = M.duplicateFaces(m, faces); return { sel: toMode(m, s, r.faces) }; },
  },
  flip: {
    label: 'Flip faces', icon: 'flip-vertical-2', desc: 'Turn faces inside out (if they look dark or see-through).',
    run(m, s) { let faces = facesOf(m, s); if (!faces.size) faces = new Set(m.f.map((_, i) => i)); M.flipFaces(m, faces); return { sel: cloneSel(s) }; },
  },
  recalc: {
    label: 'Fix inside-out', icon: 'refresh-cw', key: 'Shift+N', desc: 'Make every face point outward.',
    run(m, s) { M.recalcNormals(m); return { sel: cloneSel(s) }; },
  },
  smooth: {
    label: 'Smooth points', icon: 'waves', desc: 'Even out bumps between the selected points.',
    params: { iterations: { label: 'Passes', min: 1, max: 30, step: 1 }, factor: { label: 'Strength', min: 0, max: 1, step: 0.01 } },
    defaults: () => ({ iterations: 3, factor: 0.5 }),
    run(m, s, p) { const verts = M.selectedVerts(m, s); if (!verts.size) return { error: 'Select points to smooth.' }; M.smoothVerts(m, verts, p.iterations, p.factor, { keepBorder: false }); return { sel: cloneSel(s) }; },
  },
  separate: {
    label: 'Separate', icon: 'split', key: 'P', desc: 'Move the selected faces into a new object.',
    run(m, s) { const faces = facesOf(m, s); if (!faces.size) return { error: 'Select faces to separate.' }; if (faces.size === m.f.length) return { error: 'That is the whole shape. Select only part of it.' }; const part = M.separateFaces(m, faces); return { sel: emptySel(s.mode), part }; },
  },
  bridge: {
    label: 'Bridge', icon: 'git-merge', desc: 'Join two openings, or two groups of faces, with a tube of new faces (handles, tunnels, joining parts).',
    params: { divisions: { label: 'Rings in between', min: 0, max: 40, step: 1 }, curve: { label: 'Bend', min: 0, max: 1.5, step: 0.01 }, twist: { label: 'Twist', min: -16, max: 16, step: 1 } },
    defaults: () => ({ divisions: 0, curve: 0, twist: 0 }),
    run(m, s, p) { const r = T.bridge(m, s, p); return r.error ? r : { sel: toMode(m, s, r.faces) }; },
  },
  poke: {
    label: 'Poke', icon: 'pyramid', desc: 'Put a point in the middle of each face, with triangles fanning out to it (spikes, studs, gems).',
    params: { offset: { label: 'Push out', min: -2, max: 2, step: 0.005 } }, defaults: () => ({ offset: 0 }),
    run(m, s, p) { const faces = facesOf(m, s); if (!faces.size) return { error: 'Select faces to poke.' }; return { sel: toMode(m, s, T.poke(m, faces, p.offset).faces) }; },
  },
  wedge: {
    label: 'Wedge', icon: 'rotate-3d', desc: 'Swing faces out around one of their edges, like a bent arm, a curved pipe or a horn.',
    params: { angle: { label: 'Angle', min: -360, max: 360, step: 1, unit: '°' }, divisions: { label: 'Steps', min: 1, max: 64, step: 1 }, hinge: { label: 'Turn around edge', min: 0, max: 15, step: 1 } },
    defaults: (m, s) => ({ angle: 90, divisions: 8, hinge: T.wedgeHinge(m, facesOf(m, s)) }),
    run(m, s, p) { const faces = facesOf(m, s); if (!faces.size) return { error: 'Select faces to wedge.' }; const r = T.wedge(m, faces, p); return r.error ? r : { sel: toMode(m, s, r.faces) }; },
  },
  chamfer: {
    label: 'Chamfer points', icon: 'hexagon', desc: 'Cut off corners: each selected point becomes a small face.',
    params: { width: { label: 'Size', min: 0.001, max: 2, step: 0.005 } },
    defaults: (m, s) => ({ width: r3(Math.max(0.005, avgEdgeAt(m, M.selectedVerts(m, s)) * 0.2)) }),
    run(m, s, p) { const verts = M.selectedVerts(m, s); if (!verts.size) return { error: 'Select points to chamfer.' }; return { sel: toMode(m, s, T.chamferVerts(m, verts, p.width).faces) }; },
  },
  knife: {
    label: 'Multi-cut', icon: 'scissors', key: 'K', desc: 'Draw a cut across faces: click on edges, points or inside faces, then press Enter.',
    run(m, s, p) {
      if (!p.path || p.path.length < 2) return { error: 'Click two or more spots on the shape to cut between them.' };
      const r = T.knife(m, p.path); if (!r.edges.size) return { error: 'Spots next to each other need to share a face. Click on each edge the cut crosses.' };
      return { sel: M.convertSelection(m, { mode: 'edge', edges: r.edges, verts: new Set(), faces: new Set() }, s.mode === 'face' ? 'edge' : s.mode) };
    },
  },
  connect: {
    label: 'Connect', icon: 'link', key: 'J', desc: 'Split faces between selected points, or across selected edges (an edge ring becomes a new loop).',
    run(m, s) {
      if (s.mode === 'face') return { error: 'Select points or edges to connect.' };
      const r = T.connect(m, s); if (!r.edges.size) return { error: s.mode === 'edge' ? 'Select edges on the same faces (an edge ring) to connect them.' : 'Select two points on the same face to connect them.' };
      return { sel: edgeSel(m, s, r.edges) };
    },
  },
  slice: {
    label: 'Slice', icon: 'slice', desc: 'Cut straight across the shape all the way round, and remove one side if you like.',
    params: { axis: { label: 'Across', type: 'choice', options: AXES }, pos: { label: 'Where', min: -10, max: 10, step: 0.005, range: (m) => { const r = reach(m); return [-r, r]; } }, keep: { label: 'Keep', type: 'choice', options: [{ value: 'both', label: 'Both' }, { value: 'above', label: '+ side' }, { value: 'below', label: '− side' }] } },
    defaults: (m, s) => { const v = [...M.selectedVerts(m, s)]; const c = v.length ? v.reduce((acc, i) => acc + m.v[i][0], 0) / v.length : M.bounds(m).center[0]; return { axis: 'x', pos: r3(c), keep: 'both' }; },
    run(m, s, p) { const faces = s.mode === 'face' && s.faces.size ? facesOf(m, s) : null; const r = T.slice(m, { ...p, faces }); if (!r.edges.size && p.keep === 'both') return { error: 'That cut does not cross the shape. Move it with Where.' }; return { sel: edgeSel(m, s, r.edges) }; },
  },
  collapse: {
    label: 'Collapse', icon: 'shrink', desc: 'Shrink each selected edge, or each group of faces, to a single point.',
    run(m, s) { if (!count(s)) return { error: 'Select edges or faces to collapse.' }; const r = T.collapse(m, s); return { sel: s.mode === 'vert' ? { mode: 'vert', verts: r.verts, edges: new Set(), faces: new Set() } : emptySel(s.mode) }; },
  },
  weld: {
    label: 'Weld to target', icon: 'target', key: 'Shift+M', desc: 'Move one point onto another and join them: click the point to move, then the point to join it to.',
    run(m, s, p) {
      let { src, dst } = p;
      if (src == null || dst == null) { const order = [...s.verts]; if (s.mode !== 'vert' || order.length !== 2) return { error: 'Click the point to move, then the point to join it to.' }; [src, dst] = order; }
      const r = T.targetWeld(m, src, dst); return r.error ? r : { sel: M.convertSelection(m, { mode: 'vert', verts: r.verts, edges: new Set(), faces: new Set() }, s.mode) };
    },
  },
  mirror: {
    label: 'Mirror', icon: 'flip-horizontal-2', desc: 'Add a mirror image of the whole shape across its middle, joined where the halves meet.',
    params: { axis: { label: 'Across', type: 'choice', options: AXES }, merge: { label: 'Join at the middle', type: 'bool' } }, defaults: () => ({ axis: 'x', merge: true }),
    run(m, s, p) { T.mirrorMesh(m, p); return { sel: emptySel(s.mode) }; },
  },
  symmetrize: {
    label: 'Symmetrize', icon: 'columns-2', desc: 'Make both sides match: one side is copied over the other.',
    params: { axis: { label: 'Across', type: 'choice', options: AXES }, keep: { label: 'Copy from', type: 'choice', options: [{ value: '+', label: '+ side' }, { value: '-', label: '− side' }] } }, defaults: () => ({ axis: 'x', keep: '+' }),
    run(m, s, p) { const r = T.symmetrize(m, p); return r.error ? r : { sel: emptySel(s.mode) }; },
  },
  reduce: {
    label: 'Reduce', icon: 'minimize-2', desc: 'Use fewer faces while keeping the overall shape (for heavy scans and downloaded models).',
    params: { keep: { label: 'Keep', min: 0.02, max: 1, step: 0.01, format: pct, live: false }, quads: { label: 'Prefer four-sided faces', type: 'bool' } }, defaults: () => ({ keep: 0.5, quads: true }),
    run(m, s, p) { const r = T.reduce(m, p); return { sel: emptySel(s.mode), note: r.note }; },
  },
  crease: {
    label: 'Crease', icon: 'gem', desc: 'Keep edges sharp when the shape is smoothed (hard-surface models with smooth preview or Smooth).',
    params: { amount: { label: 'Sharpness', min: 0, max: 1, step: 0.01, format: pct } },
    defaults: (m, s) => { let c = 0; for (const k of edgesOf(m, s)) c = Math.max(c, M.edgeInfo(m, k)?.c || 0); return { amount: c > 0 && c < 1 ? c : 1 }; },
    run(m, s, p) { const edges = edgesOf(m, s); if (!edges.size) return { error: 'Select edges (or faces) to crease.' }; T.crease(m, edges, p.amount); return { sel: cloneSel(s) }; },
  },
  harden: {
    label: 'Hard edges', icon: 'square', desc: 'Shade the selected edges sharp. With nothing selected: every edge.',
    run(m, s) { const e = edgesOf(m, s); T.hardness(m, e.size ? e : new Set(M.edgeMap(m).keys()), 'hard'); return { sel: cloneSel(s) }; },
  },
  soften: {
    label: 'Soft edges', icon: 'circle', desc: 'Shade the selected edges smooth. With nothing selected: every edge.',
    run(m, s) { const e = edgesOf(m, s); T.hardness(m, e.size ? e : new Set(M.edgeMap(m).keys()), 'soft'); return { sel: cloneSel(s) }; },
  },
  autoedges: {
    label: 'Shade by angle', icon: 'refresh-cw', desc: 'Forget hard and soft marks on the selected edges (nothing selected: every edge); the shape’s angle setting decides.',
    run(m, s) { const e = edgesOf(m, s); T.hardness(m, e.size ? e : new Set(M.edgeMap(m).keys()), 'auto'); return { sel: cloneSel(s) }; },
  },
  detach: {
    label: 'Detach', icon: 'unlink', desc: 'Split the selected faces off from the rest, keeping them in this shape.',
    run(m, s) {
      const faces = facesOf(m, s); if (!faces.size) return { error: 'Select faces to detach.' }; if (faces.size === m.f.length) return { error: 'That is the whole shape. Select only part of it.' };
      const r = M.duplicateFaces(m, faces); const n = r.faces.size; m.f = m.f.filter((_, i) => !faces.has(i)); M.compact(m);
      const out = new Set(); for (let i = m.f.length - n; i < m.f.length; i++) out.add(i); return { sel: toMode(m, s, out) };
    },
  },
  /* ----- Texture layout (UVs): these change only where the picture goes on the faces ----- */
  uvcut: {
    label: 'Cut UVs', icon: 'scissors', desc: 'Cut the texture layout along the selected edges (a seam), or cut the selected faces off as their own piece.',
    run(m, s) {
      UV.ensureUV(m);
      if (s.mode === 'face') { const faces = facesOf(m, s); if (!faces.size) return { error: 'Select faces or edges to cut.' }; UV.cutLoose(m, faces); }
      else { const keys = [...edgesOf(m, s)]; if (!keys.length) return { error: 'Select the edges to cut along.' }; UV.cutEdges(m, keys); }
      m.uvFresh = true; return { sel: s };
    },
  },
  uvsew: {
    label: 'Sew UVs', icon: 'link-2', desc: 'Join the texture layout back together along the selected edges (or wherever the selected faces meet).',
    params: { move: { label: 'Move the smaller piece to join', type: 'bool' } }, defaults: () => ({ move: true }),
    run(m, s, p) {
      UV.ensureUV(m); let keys;
      if (s.mode === 'face') { const faces = facesOf(m, s); keys = [...M.edgeMap(m)].filter(([, e]) => e.faces.length === 2 && e.faces.every((fi) => faces.has(fi))).map(([k]) => k); }
      else keys = [...edgesOf(m, s)];
      const n = keys.length ? UV.sewEdges(m, keys, { move: !!p.move }) : 0; if (!n) return { error: 'Nothing to sew here: select edges along a seam (red lines).' };
      m.uvFresh = true; return { sel: s, note: n === 1 ? 'Sewed 1 edge.' : `Sewed ${n} edges.` };
    },
  },
  unwrap: {
    label: 'Unwrap', icon: 'scan', desc: 'Lay the selected faces (or the whole shape) out flat for texturing: finds seams, unfolds and packs the pieces.',
    params: { angle: { label: 'Seams where it bends more than', min: 20, max: 89, step: 1, unit: '°' } }, defaults: () => ({ angle: 66 }),
    run(m, s, p) { const faces = facesOf(m, s); const r = UV.autoUnwrap(m, faces.size ? faces : null, { angle: p.angle }); m.uvFresh = true; return { sel: s, note: r.shells === 1 ? 'Laid out as 1 piece.' : `Laid out as ${r.shells} pieces.` }; },
  },
  unfold: {
    label: 'Unfold UVs', icon: 'expand', desc: 'Flatten the texture layout of the selected faces (or the whole shape) with as little stretching as possible, keeping its seams.',
    run(m, s) { const faces = facesOf(m, s); const r = UV.unfold(m, faces.size ? faces : null); m.uvFresh = true; return { sel: s, note: r.opened ? `Cut ${r.opened} closed piece${r.opened === 1 ? '' : 's'} open first.` : undefined }; },
  },
};
function innerEdges(m, faces) { const em = M.edgeMap(m); const out = new Set(); for (const [k, e] of em) if (e.faces.length === 2 && faces.has(e.faces[0]) && faces.has(e.faces[1])) out.add(k); return out; }

/** Depth test in a shader: packs the distance from the camera into a color, so visibility checks need no extra libraries. */
export const DEPTH_VS = 'varying float vD; void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vD = -mv.z; gl_Position = projectionMatrix * mv; }';
export const DEPTH_FS = 'uniform float uNear; uniform float uFar; varying float vD; void main() { float d = clamp((vD - uNear) / (uFar - uNear), 0.0, 0.99999); vec3 enc = fract(d * vec3(1.0, 255.0, 65025.0)); enc -= enc.yzz * vec3(1.0 / 255.0, 1.0 / 255.0, 0.0); gl_FragColor = vec4(enc, 1.0); }';

let dotTex = null;
function dotTexture() {
  if (dotTex) return dotTex;
  const c = document.createElement('canvas'); c.width = c.height = 32; const g = c.getContext('2d');
  g.fillStyle = '#ffffff'; g.beginPath(); g.arc(16, 16, 14, 0, Math.PI * 2); g.fill();
  return (dotTex = new THREE.CanvasTexture(c));
}

/**
 * E: the scene editor. Returns the Edit mode controller.
 * The scene editor calls key(), refresh() and inspector(); the viewport calls the tool hooks (capture, click, hover…).
 */
export function createEditMode(E) {
  injectCSS('edit-mode', CSS);
  const vp = E.vp; const canvas = vp.renderer.domElement;
  let id = null, mesh = null, sel = emptySel('face'), heldRev = null;
  const opt = { xray: false, prop: false, propR: 1, mirror: false, orient: 'world', seams: true };
  let knifeTool = null, weldTool = null;
  let last = null, loopTool = null, box = null, drag = null, hoverKey = '', armedBox = false, livePending = false, cageGeo = null;
  const rec = () => (id ? E.rec(id) : null);
  const obj = () => (id ? vp.objects.get(id) : null);

  /* ---------- Overlay (points, edges, selected faces) ---------- */
  const ov = new THREE.Group(); ov.name = '__edit_overlay'; ov.matrixAutoUpdate = false;
  // Lines are drawn with screen-space widths (plain WebGL lines are always 1px, too thin to see a selection)
  const res = new THREE.Vector2();
  const fat = (color, linewidth, extra = {}) => new LineMaterial({ color: new THREE.Color(color), linewidth, worldUnits: false, ...extra });
  const segs = (mat, order) => { const o = new LineSegments2(new LineSegmentsGeometry(), mat); o.renderOrder = order; o.frustumCulled = false; o.visible = false; o.onBeforeRender = (r) => { r.getSize(res); mat.resolution.copy(res); }; return o; };
  const ptsMat = new THREE.PointsMaterial({ size: 7, sizeAttenuation: false, color: DARK.clone(), alphaTest: 0.5 });
  const selPtsMat = new THREE.PointsMaterial({ size: 10, sizeAttenuation: false, color: SEL.clone(), alphaTest: 0.5 });
  const lineMat = fat(DARK, 1.4), selLineMat = fat(SEL, 3);
  const faceMat = new THREE.MeshBasicMaterial({ color: SEL, transparent: true, opacity: 0.36, side: THREE.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const hoverMat = fat(HOVER, 3, { depthTest: false, transparent: true });
  const hoverPtMat = new THREE.PointsMaterial({ size: 13, sizeAttenuation: false, color: HOVER, depthTest: false, transparent: true, alphaTest: 0.5 });
  const cutMat = fat(CUT, 2.5, { depthTest: false, transparent: true }), badMat = fat(BAD, 2.5, { depthTest: false, transparent: true });
  const creaseMat = fat(CREASE, 3), hardMat = fat(HARD, 2.2), seamMat = fat(SEAM, 2.4);
  const cutPtMat = new THREE.PointsMaterial({ size: 9, sizeAttenuation: false, color: CUT, depthTest: false, transparent: true, alphaTest: 0.5 });
  let ptsObj = null, selPtsObj = null, lineObj = null, selLineObj = null, faceObj = null, creaseObj = null, hardObj = null, seamObj = null;
  let edges = [], selEdgeList = [], selVertList = [], creaseList = [], hardList = [], seamList = []; // edges: [a, b, key]
  const hoverLine = segs(hoverMat, 20); hoverLine.name = '__hover';
  const hoverPt = new THREE.Points(new THREE.BufferGeometry(), hoverPtMat); hoverPt.renderOrder = 21;
  const cutLine = segs(cutMat, 22); cutLine.name = '__cut';
  const badLine = segs(badMat, 22); badLine.name = '__cut_bad';
  const cutPts = new THREE.Points(new THREE.BufferGeometry(), cutPtMat); cutPts.renderOrder = 23;
  ov.add(hoverLine, hoverPt, cutLine, badLine, cutPts);
  /** Put line segments (flat [x,y,z, x,y,z, …]) into a fat-line object; nothing to draw hides it. */
  function setSegs(o, flat) { o.geometry.dispose(); o.geometry = new LineSegmentsGeometry(); if (flat.length) o.geometry.setPositions(flat instanceof Float32Array ? flat : new Float32Array(flat)); o.visible = flat.length > 0; }
  /** Write current point positions into a fat-line object in place (no new buffers: used every frame while dragging). */
  function writeSegs(o, list) {
    const a = o.geometry.attributes.instanceStart; if (!a || !list.length) return;
    const arr = a.data.array; list.forEach(([x, y], i) => { arr.set(mesh.v[x], i * 6); arr.set(mesh.v[y], i * 6 + 3); }); a.data.needsUpdate = true;
  }

  function dropOverlay() { for (const o of [ptsObj, selPtsObj, lineObj, selLineObj, faceObj, creaseObj, hardObj, seamObj]) if (o) { ov.remove(o); o.geometry.dispose(); } ptsObj = selPtsObj = lineObj = selLineObj = faceObj = creaseObj = hardObj = seamObj = null; }
  function buildOverlay() {
    dropOverlay(); if (!mesh) return;
    ptsMat.map = selPtsMat.map = hoverPtMat.map = dotTexture();
    const em = M.edgeMap(mesh); edges = [...em.entries()].map(([k, e]) => [e.a, e.b, k]);
    ptsObj = new THREE.Points(new THREE.BufferGeometry(), ptsMat); ptsObj.renderOrder = 12; ptsObj.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(mesh.v.length * 3), 3));
    selPtsObj = new THREE.Points(new THREE.BufferGeometry(), selPtsMat); selPtsObj.renderOrder = 14;
    lineObj = segs(lineMat, 11); setSegs(lineObj, new Float32Array(edges.length * 6));
    selLineObj = segs(selLineMat, 13);
    faceObj = new THREE.Mesh(new THREE.BufferGeometry(), faceMat); faceObj.renderOrder = 10;
    // creased edges (pink) and hard edges (blue)
    const ed = mesh.ed; creaseList = ed?.size ? edges.filter(([, , k]) => ed.get(k)?.c > 0) : []; hardList = ed?.size ? edges.filter(([, , k]) => ed.get(k)?.h === 1) : [];
    hardObj = segs(hardMat, 12); setSegs(hardObj, new Float32Array(hardList.length * 6)); creaseObj = segs(creaseMat, 12.5); setSegs(creaseObj, new Float32Array(creaseList.length * 6));
    // UV seams (red): where the texture layout is cut, so neighbouring faces sit apart in the picture
    const seams = opt.seams !== false && mesh.fu ? UV.seamEdges(mesh) : null; seamList = seams?.size ? edges.filter(([, , k]) => seams.has(k)) : [];
    seamObj = segs(seamMat, 12.2); setSegs(seamObj, new Float32Array(seamList.length * 6));
    ov.add(faceObj, lineObj, hardObj, seamObj, creaseObj, selLineObj, ptsObj, selPtsObj); cageGeo?.dispose(); cageGeo = null;
    paint();
  }
  /** Write point positions into the overlay (cheap: used while dragging). */
  function positions() {
    if (!ptsObj) return;
    const P = ptsObj.geometry.attributes.position; mesh.v.forEach((p, i) => P.array.set(p, i * 3)); P.needsUpdate = true; ptsObj.geometry.computeBoundingSphere();
    const SP = selPtsObj.geometry.attributes.position; if (SP) { selVertList.forEach((i, j) => SP.array.set(mesh.v[i], j * 3)); SP.needsUpdate = true; selPtsObj.geometry.computeBoundingSphere(); }
    writeSegs(lineObj, edges); writeSegs(selLineObj, selEdgeList); writeSegs(hardObj, hardList); writeSegs(creaseObj, creaseList); writeSegs(seamObj, seamList);
    faceHighlight(); cageGeo = null; vp.request();
  }
  function faceHighlight() {
    if (!faceObj) return;
    const faces = sel.mode === 'face' ? [...sel.faces] : [...M.convertSelection(mesh, sel, 'face').faces];
    const arr = []; for (const fi of faces) { const f = mesh.f[fi]; if (!f) continue; for (const t of M.triangulate(mesh, f)) for (const i of t) arr.push(...mesh.v[i]); }
    faceObj.geometry.dispose(); faceObj.geometry = new THREE.BufferGeometry(); faceObj.geometry.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
  }
  /** Colors from the selection. */
  function paint() {
    if (!ptsObj) return;
    const verts = M.selectedVerts(mesh, sel); const selEdges = sel.mode === 'edge' ? sel.edges : edgesOf(mesh, sel.mode === 'face' ? sel : { ...sel, mode: 'vert' });
    selVertList = sel.mode === 'vert' ? [...verts] : []; selEdgeList = edges.filter(([, , k]) => selEdges.has(k));
    selPtsObj.geometry.dispose(); selPtsObj.geometry = new THREE.BufferGeometry();
    if (selVertList.length) selPtsObj.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(selVertList.length * 3), 3));
    selPtsObj.visible = selVertList.length > 0; ptsObj.visible = sel.mode === 'vert';
    setSegs(selLineObj, new Float32Array(selEdgeList.length * 6));
    lineMat.color.copy(opt.xray ? WIRE_X : DARK);
    for (const m of [ptsMat, selPtsMat, lineMat, selLineMat, creaseMat, hardMat, seamMat]) m.depthTest = !opt.xray;
    positions();
  }
  function setHover(kind, data) {
    const key = kind + ':' + (data?.key ?? ''); if (key === hoverKey) return; hoverKey = key;
    const lp = []; const pp = [];
    if (kind === 'vert') pp.push(...mesh.v[data.i]);
    else if (kind === 'edge') { const [a, b] = M.ekeyVerts(data.key); lp.push(...mesh.v[a], ...mesh.v[b]); }
    else if (kind === 'face') { const f = mesh.f[data.fi]; for (let i = 0; i < f.length; i++) lp.push(...mesh.v[f[i]], ...mesh.v[f[(i + 1) % f.length]]); }
    setSegs(hoverLine, lp);
    hoverPt.geometry.dispose(); hoverPt.geometry = new THREE.BufferGeometry(); hoverPt.geometry.setAttribute('position', new THREE.Float32BufferAttribute(pp, 3)); hoverPtMat.map = dotTexture();
    vp.request();
  }
  function setCutPreview(lines) {
    const arr = []; for (const line of lines) for (let i = 0; i + 1 < line.length; i++) arr.push(...line[i], ...line[i + 1]);
    setSegs(cutLine, arr); vp.request();
  }

  /* ---------- Showing the solid shape while it changes ---------- */
  function styleSolid(o) {
    if (!o?.isMesh) return; const mats = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of mats) { m.polygonOffset = true; m.polygonOffsetFactor = 1; m.polygonOffsetUnits = 1; if (opt.xray) { m.userData.emOpacity ??= m.opacity; m.userData.emTransparent ??= m.transparent; m.transparent = true; m.opacity = Math.min(m.opacity, 0.35); m.depthWrite = false; } else if (m.userData.emOpacity != null) { m.opacity = m.userData.emOpacity; m.transparent = m.userData.emTransparent; m.depthWrite = true; delete m.userData.emOpacity; delete m.userData.emTransparent; } m.needsUpdate = true; }
  }
  function liveSolid() {
    if (livePending) return; livePending = true;
    requestAnimationFrame(() => {
      livePending = false; const o = obj(), r = rec(); if (!o?.isMesh || !r || !mesh) return;
      const mods = shownModifiers(r); const shown = mods.length ? M.applyModifiers(mesh, mods) : mesh; // with the smooth preview, if it is on
      const g = M.toGeometry(shown, { shading: r.geometry?.shading || 'auto', angle: r.geometry?.angle ?? 35 });
      o.geometry.dispose(); o.geometry = g; vp.request();
    });
  }

  /* ---------- Saving ---------- */
  function commit(label, { noUndo = false, extra } = {}) {
    const r = rec(); if (!r || !mesh) return;
    E.edit(label, () => { r.geometry = meshGeometry(mesh, r.geometry?.kind === 'mesh' ? r.geometry : {}); extra?.(); }, { soft: true, noUndo });
    heldRev = rec()?.geometry?.rev; panel();
  }

  /* ---------- Entering and leaving ---------- */
  function enter(objId, { mode } = {}) {
    const r = E.rec(objId); if (!r || r.type !== 'mesh') { toast('Select a shape to edit it.', { kind: 'warn' }); return false; }
    if (id) exit();
    id = objId; drag = null; last = null; loopTool = null; knifeTool = null; weldTool = null;
    mesh = baseMesh(r.geometry || {}); heldRev = r.geometry?.kind === 'mesh' ? r.geometry.rev : null;
    if (r.geometry?.kind !== 'mesh') { // a built-in shape becomes an editable one (one undo step; modifiers stay)
      if (!mesh.f.length) { id = null; toast('This shape cannot be edited point by point.', { kind: 'warn' }); return false; }
      commit('Make editable');
    }
    sel = emptySel(mode || sel.mode || 'face');
    vp.helpers.add(ov); E.setTool(api); vp.tool = tool; vp.select(null); vp.gizmo.detach();
    vp.gizmo.addEventListener('dragging-changed', onDragChange); vp.gizmo.addEventListener('objectChange', onObjChange);
    styleSolid(obj()); buildOverlay(); bar(); E.hint('Click to select · Shift+click to add · Shift+drag to box select · Alt+click for a loop · Tab when done');
    E.refreshPanel(); tell('enter'); return true;
  }
  function exit() {
    if (!id) return;
    const was = id; id = null; drag = null; loopTool = null; knifeTool = null; weldTool = null; armedBox = false; hideAdjust(); clearCut();
    vp.gizmo.removeEventListener('dragging-changed', onDragChange); vp.gizmo.removeEventListener('objectChange', onObjChange);
    if (vp.gizmo.object === pivot) vp.gizmo.detach(); vp.setSpace(false);
    dropOverlay(); vp.helpers.remove(ov); hoverKey = ''; setHover('', null);
    barEl?.remove(); barEl = null; boxEl?.remove(); boxEl = null;
    vp.tool = null; E.setTool(null); E.hint(null);
    vp.sigs.delete(was); E.refresh(); E.select(was); // fresh material, gizmo back on the object
    tell('exit');
  }

  /* ---------- Selection helpers ---------- */
  function setSel(s, { keepAdjust = false } = {}) { sel = s; if (!keepAdjust) hideAdjust(); paint(); placePivot(); panel(); tell('select'); }
  const watchers = new Set(); const tell = (what) => { for (const f of watchers) { try { f(what); } catch (e) { console.warn(e); } } };
  function setMode(mode) { if (sel.mode === mode) return; setSel(M.convertSelection(mesh, sel, mode)); bar(); }
  function selectAll() { setSel(M.convertSelection(mesh, { mode: 'vert', verts: new Set(mesh.v.map((_, i) => i)), edges: new Set(), faces: new Set() }, sel.mode)); }
  function selectNone() { setSel(emptySel(sel.mode)); }
  function invert() {
    const s = emptySel(sel.mode);
    if (sel.mode === 'vert') mesh.v.forEach((_, i) => { if (!sel.verts.has(i)) s.verts.add(i); });
    else if (sel.mode === 'edge') for (const [, , k] of edges) { if (!sel.edges.has(k)) s.edges.add(k); }
    else mesh.f.forEach((_, i) => { if (!sel.faces.has(i)) s.faces.add(i); });
    setSel(s); toast(count(s) ? `Selected the other ${count(s)} ${NOUN[s.mode][count(s) === 1 ? 0 : 1]}` : 'Nothing else to select', { ms: 1800 });
  }
  const linked = () => setSel(M.selectLinked(mesh, sel));
  const grow = () => setSel(M.growSelection(mesh, sel));
  const shrink = () => setSel(M.shrinkSelection(mesh, sel));
  function loopAt(e, add) {
    const k = pickEdge(e); if (k == null) return;
    const loop = M.edgeLoop(mesh, k);
    let s;
    if (sel.mode === 'face') { // a ring of faces along the loop's direction
      const ring = M.edgeRing(mesh, k); const faces = new Set(ring.faces); s = add ? cloneSel(sel) : emptySel('face'); faces.forEach((f) => s.faces.add(f));
    } else { const ls = M.convertSelection(mesh, { mode: 'edge', edges: loop, verts: new Set(), faces: new Set() }, sel.mode); s = add ? cloneSel(sel) : emptySel(sel.mode); for (const x of ls.verts) s.verts.add(x); for (const x of ls.edges) s.edges.add(x); }
    setSel(s);
  }

  /* ---------- Picking ---------- */
  const ray = new THREE.Raycaster(); const tmp = new THREE.Vector3();
  function worldMatrix() { const o = obj(); o?.updateWorldMatrix(true, false); return o ? o.matrixWorld : new THREE.Matrix4(); }
  function cage() {
    if (!cageGeo) cageGeo = M.toGeometry(mesh, { shading: 'flat' });
    const m = new THREE.Mesh(cageGeo, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })); m.matrixAutoUpdate = false; m.matrix.copy(worldMatrix()); m.matrixWorld.copy(m.matrix); return m;
  }
  /** Screen positions of every point: [x, y, w] in page pixels (w > 0: in front of the camera). */
  function screen() {
    const rect = canvas.getBoundingClientRect(); const mvp = new THREE.Matrix4().multiplyMatrices(vp.camera.projectionMatrix, vp.camera.matrixWorldInverse).multiply(worldMatrix()); const e = mvp.elements;
    const out = new Float32Array(mesh.v.length * 3);
    mesh.v.forEach(([x, y, z], i) => { const cx = e[0] * x + e[4] * y + e[8] * z + e[12], cy = e[1] * x + e[5] * y + e[9] * z + e[13], cw = e[3] * x + e[7] * y + e[11] * z + e[15]; out[i * 3] = rect.left + (cx / cw * 0.5 + 0.5) * rect.width; out[i * 3 + 1] = rect.top + (0.5 - cy / cw * 0.5) * rect.height; out[i * 3 + 2] = cw; });
    return out;
  }
  /** Nothing of the shape stands between the camera and this point (in shape space). */
  function visible(local, cg) {
    if (opt.xray) return true;
    const pw = tmp.fromArray(local).applyMatrix4(worldMatrix()).clone(); const cam = vp.camera.position; const dir = pw.clone().sub(cam); const dist = dir.length(); if (dist < 1e-6) return true;
    ray.set(cam, dir.divideScalar(dist)); ray.near = 0; ray.far = dist; const hits = ray.intersectObject(cg, false);
    return !hits.length || hits[0].distance >= dist * 0.992 - 1e-4;
  }
  function pickVert(e) {
    const sp = screen(); const c = []; for (let i = 0; i < mesh.v.length; i++) { if (sp[i * 3 + 2] <= 0) continue; const d = Math.hypot(sp[i * 3] - e.clientX, sp[i * 3 + 1] - e.clientY); if (d < 14) c.push([d, i]); }
    c.sort((a, b) => a[0] - b[0]); const cg = cage(); for (const [, i] of c.slice(0, 12)) if (visible(mesh.v[i], cg)) return i; return null;
  }
  const pickEdge = (e) => pickEdgeHit(e)?.k ?? null;
  /** The ray under the pointer, in shape space. */
  function localRay(e) { ray.setFromCamera(vp.ndc(e), vp.camera); const inv = worldMatrix().clone().invert(); const o = ray.ray.origin.clone().applyMatrix4(inv); const d = ray.ray.direction.clone().transformDirection(inv); return { o: o.toArray(), d: d.toArray() }; }
  /** Where along edge a-b the pointer's ray passes closest (0 at a, 1 at b). */
  function edgeT(e, a, b, fallback) {
    const { o, d } = localRay(e); const p = mesh.v[a], q = mesh.v[b]; const u = M.vec.sub(q, p), w = M.vec.sub(o, p);
    const A = M.vec.dot(d, d), B = M.vec.dot(d, u), C = M.vec.dot(u, u), D = M.vec.dot(d, w), Ee = M.vec.dot(u, w); const den = A * C - B * B;
    return Math.abs(den) < 1e-12 ? fallback : clamp((A * Ee - B * D) / den, 0, 1);
  }
  function pickFaceHit(e) {
    ray.setFromCamera(vp.ndc(e), vp.camera); ray.near = 0; ray.far = Infinity; const cg = cage(); const hit = ray.intersectObject(cg, false)[0]; if (!hit) return null;
    const p = hit.point.clone().applyMatrix4(worldMatrix().clone().invert()); return { fi: cg.geometry.userData.faceOfTri[hit.faceIndex], p: p.toArray() };
  }
  /** The edge under the pointer and where along it (t from its lower-numbered point). */
  function pickEdgeHit(e) {
    const sp = screen(); const c = [];
    for (const [a, b, k] of edges) {
      if (sp[a * 3 + 2] <= 0 || sp[b * 3 + 2] <= 0) continue;
      const ax = sp[a * 3], ay = sp[a * 3 + 1], bx = sp[b * 3], by = sp[b * 3 + 1]; const dx = bx - ax, dy = by - ay; const L2 = dx * dx + dy * dy;
      const t = L2 ? clamp(((e.clientX - ax) * dx + (e.clientY - ay) * dy) / L2, 0, 1) : 0; const d = Math.hypot(ax + dx * t - e.clientX, ay + dy * t - e.clientY);
      if (d < 10) c.push([d, k, t, a, b]);
    }
    c.sort((x, y) => x[0] - y[0]); const cg = cage();
    for (const [, k, t, a, b] of c.slice(0, 12)) if (visible(M.vec.lerp(mesh.v[a], mesh.v[b], t), cg)) return { k, t: edgeT(e, a, b, t) };
    return null;
  }
  function pickFace(e) {
    ray.setFromCamera(vp.ndc(e), vp.camera); ray.near = 0; ray.far = Infinity; const cg = cage(); const hit = ray.intersectObject(cg, false)[0];
    return hit ? cg.geometry.userData.faceOfTri[hit.faceIndex] : null;
  }
  /** Visible points among `locals` for a box selection, using one depth picture of the shape. */
  function depthVisible(locals) {
    const out = new Uint8Array(locals.length); if (opt.xray) return out.fill(1);
    const W = Math.max(1, canvas.clientWidth), H = Math.max(1, canvas.clientHeight); const r = vp.renderer;
    const cg = cage(); cg.geometry.computeBoundingSphere(); const bs = cg.geometry.boundingSphere.clone().applyMatrix4(cg.matrixWorld);
    const dc = vp.camera.position.distanceTo(bs.center); const near = Math.max(1e-3, dc - bs.radius * 1.1), far = dc + bs.radius * 1.1;
    const mat = new THREE.ShaderMaterial({ vertexShader: DEPTH_VS, fragmentShader: DEPTH_FS, uniforms: { uNear: { value: near }, uFar: { value: far } }, side: THREE.DoubleSide });
    cg.material = mat; const scene = new THREE.Scene(); scene.add(cg); cg.matrixWorld.copy(cg.matrix);
    const rt = new THREE.WebGLRenderTarget(W, H); const prevColor = r.getClearColor(new THREE.Color()), prevAlpha = r.getClearAlpha(), prevTarget = r.getRenderTarget();
    const buf = new Uint8Array(W * H * 4);
    try { r.setRenderTarget(rt); r.setClearColor(0xffffff, 1); r.clear(); r.render(scene, vp.camera); r.readRenderTargetPixels(rt, 0, 0, W, H, buf); }
    finally { r.setRenderTarget(prevTarget); r.setClearColor(prevColor, prevAlpha); rt.dispose(); mat.dispose(); }
    const vm = vp.camera.matrixWorldInverse; const proj = new THREE.Matrix4().multiplyMatrices(vp.camera.projectionMatrix, vm); const wm = worldMatrix(); const tol = 0.006;
    const depthAt = (x, y) => { if (x < 0 || y < 0 || x >= W || y >= H) return 2; const o = (y * W + x) * 4; return buf[o] / 255 + buf[o + 1] / 65025 + buf[o + 2] / 16581375; };
    locals.forEach((p, i) => {
      const w = new THREE.Vector3().fromArray(p).applyMatrix4(wm); const v = w.clone().applyMatrix4(vm); const dist = -v.z; const n = w.applyMatrix4(proj);
      const px = Math.round((n.x * 0.5 + 0.5) * W - 0.5), py = Math.round((n.y * 0.5 + 0.5) * H - 0.5); const d = (dist - near) / (far - near);
      let best = -1; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) best = Math.max(best, depthAt(px + dx, py + dy));
      out[i] = d <= best + tol ? 1 : 0;
    });
    return out;
  }
  function boxSelect(x0, y0, x1, y1, how) {
    const sp = screen(); const L = Math.min(x0, x1), R = Math.max(x0, x1), T = Math.min(y0, y1), B = Math.max(y0, y1);
    const inside = (x, y, w) => w > 0 && x >= L && x <= R && y >= T && y <= B;
    let s = how === 'set' ? emptySel(sel.mode) : cloneSel(sel); const put = (set, x) => (how === 'sub' ? set.delete(x) : set.add(x));
    if (sel.mode === 'vert' || sel.mode === 'edge') {
      const cand = []; for (let i = 0; i < mesh.v.length; i++) if (inside(sp[i * 3], sp[i * 3 + 1], sp[i * 3 + 2])) cand.push(i);
      const vis = depthVisible(cand.map((i) => mesh.v[i])); const ok = new Set(cand.filter((_, j) => vis[j]));
      if (sel.mode === 'vert') ok.forEach((i) => put(s.verts, i)); else for (const [a, b, k] of edges) if (ok.has(a) && ok.has(b)) put(s.edges, k);
    } else {
      const centers = mesh.f.map((f) => M.faceCenter(mesh, f)); const rect = canvas.getBoundingClientRect(); const mvp = new THREE.Matrix4().multiplyMatrices(vp.camera.projectionMatrix, vp.camera.matrixWorldInverse).multiply(worldMatrix());
      const cand = []; centers.forEach((c, fi) => { const v = new THREE.Vector4(c[0], c[1], c[2], 1).applyMatrix4(mvp); if (v.w <= 0) return; const x = rect.left + (v.x / v.w * 0.5 + 0.5) * rect.width, y = rect.top + (0.5 - v.y / v.w * 0.5) * rect.height; if (inside(x, y, v.w)) cand.push(fi); });
      const vis = depthVisible(cand.map((fi) => centers[fi])); cand.forEach((fi, j) => { if (vis[j]) put(s.faces, fi); });
    }
    setSel(s);
  }

  /* ---------- Moving the selection with the gizmo ---------- */
  const pivot = new THREE.Object3D(); pivot.name = '__edit_pivot';
  function placePivot() {
    if (drag) return;
    const verts = [...M.selectedVerts(mesh || { v: [], f: [] }, sel)];
    if (!id || !verts.length) { if (vp.gizmo.object === pivot) vp.gizmo.detach(); return; }
    const wm = worldMatrix(); const c = new THREE.Vector3(); for (const i of verts) c.add(tmp.fromArray(mesh.v[i]).applyMatrix4(wm)); c.divideScalar(verts.length);
    if (!pivot.parent) vp.helpers.add(pivot);
    pivot.position.copy(c); pivot.scale.set(1, 1, 1); pivot.quaternion.identity();
    if (opt.orient === 'normal') { const n = selectionNormal(); if (n) pivot.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), n); }
    vp.setSpace(opt.orient === 'normal'); pivot.updateMatrixWorld(true);
    if (vp.gizmo.object !== pivot) vp.gizmo.attach(pivot); vp.request();
  }
  function selectionNormal() {
    const faces = facesOf(mesh, sel); let n = [0, 0, 0];
    if (faces.size) for (const fi of faces) n = M.vec.add(n, M.faceNormalRaw(mesh, mesh.f[fi]));
    else { const pn = M.pointNormals(mesh); for (const i of M.selectedVerts(mesh, sel)) n = M.vec.add(n, pn[i]); }
    const v = new THREE.Vector3().fromArray(n).transformDirection(worldMatrix()); return v.lengthSq() > 1e-12 ? v.normalize() : null;
  }
  function onDragChange(ev) { if (vp.gizmo.object !== pivot) return; if (ev.value) dragStart(); else dragEnd(); }
  function onObjChange() { if (drag && vp.gizmo.object === pivot) dragMove(); }
  function dragStart() {
    const verts = [...M.selectedVerts(mesh, sel)]; if (!verts.length) return;
    const wm = worldMatrix().clone(); const inv = wm.clone().invert();
    const start = mesh.v.map((p) => p.slice()); const moving = new Map(verts.map((i) => [i, 1]));
    if (opt.prop) weights(moving, wm);
    let mirror = null;
    if (opt.mirror) { const mm = M.mirrorMap(mesh, 'x'); mirror = []; for (const i of moving.keys()) { const j = mm[i]; if (j >= 0 && j !== i && !moving.has(j)) mirror.push([i, j]); } }
    drag = { start, moving, wm, inv, P0: pivot.matrixWorld.clone(), mirror, mode: vp.gizmo.mode };
  }
  function weights(moving, wm) { // soft falloff around the selection (proportional editing)
    const R = Math.max(1e-4, opt.propR); const cell = R; const grid = new Map(); const key = (x, y, z) => `${Math.floor(x / cell)},${Math.floor(y / cell)},${Math.floor(z / cell)}`;
    const world = mesh.v.map((p) => new THREE.Vector3().fromArray(p).applyMatrix4(wm));
    for (const i of moving.keys()) { const w = world[i]; const k = key(w.x, w.y, w.z); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(w); }
    world.forEach((w, i) => {
      if (moving.has(i)) return; let best = Infinity; const cx = Math.floor(w.x / cell), cy = Math.floor(w.y / cell), cz = Math.floor(w.z / cell);
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) { const list = grid.get(`${cx + dx},${cy + dy},${cz + dz}`); if (list) for (const s of list) best = Math.min(best, w.distanceTo(s)); }
      if (best < R) { const t = 1 - best / R; moving.set(i, t * t * (3 - 2 * t)); }
    });
  }
  function dragMove() {
    if (!drag) return;
    const D = pivot.matrixWorld.clone().multiply(drag.P0.clone().invert()); const L = drag.inv.clone().multiply(D).multiply(drag.wm);
    const v = new THREE.Vector3();
    for (const [i, w] of drag.moving) { const p = drag.start[i]; v.fromArray(p).applyMatrix4(L); mesh.v[i] = w >= 1 ? [v.x, v.y, v.z] : [p[0] + (v.x - p[0]) * w, p[1] + (v.y - p[1]) * w, p[2] + (v.z - p[2]) * w]; }
    if (drag.mirror) for (const [i, j] of drag.mirror) { const q = mesh.v[i]; mesh.v[j] = [-q[0], q[1], q[2]]; }
    positions(); liveSolid();
  }
  function dragEnd() {
    if (!drag) return; const label = { translate: 'Move points', rotate: 'Rotate points', scale: 'Scale points' }[drag.mode] || 'Move points';
    const moved = drag.start.some((p, i) => p[0] !== mesh.v[i][0] || p[1] !== mesh.v[i][1] || p[2] !== mesh.v[i][2]); drag = null;
    if (moved) commit(label); hideAdjust(); placePivot();
  }
  /** Move the selection so its middle lands on a spot (world coordinates). */
  function moveCenterTo(axis, value) {
    const verts = [...M.selectedVerts(mesh, sel)]; if (!verts.length) return; const wm = worldMatrix(); const inv = wm.clone().invert();
    const c = new THREE.Vector3(); for (const i of verts) c.add(tmp.fromArray(mesh.v[i]).applyMatrix4(wm)); c.divideScalar(verts.length);
    const d = new THREE.Vector3(); d.setComponent(axis, value - c.getComponent(axis));
    for (const i of verts) { const w = tmp.fromArray(mesh.v[i]).applyMatrix4(wm).add(d).applyMatrix4(inv); mesh.v[i] = [w.x, w.y, w.z]; }
    positions(); commit('Move points'); liveSolid(); placePivot();
  }

  /* ---------- Running actions ---------- */
  function run(name, params = {}, { adjust = false } = {}) {
    const op = OPS[name]; if (!op || !mesh) return false;
    if (!adjust) last = { name, before: M.cloneMesh(mesh), selBefore: cloneSel(sel), params: { ...(op.defaults?.(mesh, sel) || {}), ...params } };
    else if (last?.name === name) { mesh = M.cloneMesh(last.before); Object.assign(last.params, params); }
    else return false;
    const s0 = adjust ? cloneSel(last.selBefore) : cloneSel(sel);
    const view = vp.camera.getWorldDirection(new THREE.Vector3()).transformDirection(new THREE.Matrix4().copy(worldMatrix()).invert());
    delete mesh.uvFresh; let res; try { res = op.run(mesh, s0, last.params, [view.x, view.y, view.z]); } catch (e) { console.warn(e); res = { error: 'That did not work on this selection.' }; }
    if (!res || res.error) { mesh = M.cloneMesh(last.before); if (!adjust) last = null; if (res?.error) toast(res.error, { kind: 'warn', ms: 2600 }); positions(); return false; }
    if (last.before.fu) { try { carryUVs(last.before, mesh); if (res.part) carryUVs(last.before, res.part); } catch (e) { console.warn('Could not keep the UVs', e); } } // the texture layout follows the change
    delete mesh.uvFresh;
    let extra;
    if (res.part) { const r = rec(); const copy = JSON.parse(JSON.stringify(r)); copy.id = 'obj_' + Math.random().toString(36).slice(2, 10); copy.name = E.uniqueName(r.name.replace(/ part( \d+)?$/, '') + ' part'); copy.geometry = meshGeometry(res.part, r.geometry); copy.keys = undefined; extra = () => E.doc.objects.push(copy); toast(`Separated into “${copy.name}”`, { ms: 2200 }); }
    sel = res.sel || emptySel(sel.mode);
    commit(op.label, { noUndo: adjust, extra });
    buildOverlay(); placePivot(); tell('mesh');
    if (res.note) toast(res.note, { ms: 1800 });
    if (op.params) showAdjust(); else hideAdjust();
    return true;
  }
  /** Change the texture layout (UVs) of the shape being edited: fn(mesh) changes mesh.uv / mesh.fu. One undo step unless noUndo (live dragging). */
  function applyUV(label, fn, { noUndo = false, seams = true } = {}) {
    if (!mesh) return false; last = null; hideAdjust();
    try { UV.ensureUV(mesh); fn?.(mesh); } catch (e) { console.warn(e); toast('That did not work on this selection.', { kind: 'warn' }); return false; }
    delete mesh.uvFresh; commit(label, { noUndo }); if (seams) buildOverlay(); tell('uv'); return true;
  }

  /* ---------- Adjust the last action ---------- */
  let adjustEl = null, adjustRaf = 0;
  function hideAdjust() { adjustEl?.remove(); adjustEl = null; }
  function showAdjust() {
    hideAdjust(); if (!last) return; const op = OPS[last.name]; const view = vp.container;
    const set = (k, v) => { last.params[k] = v; cancelAnimationFrame(adjustRaf); adjustRaf = requestAnimationFrame(() => run(last.name, { [k]: v }, { adjust: true })); };
    const rows = Object.entries(op.params).map(([k, d]) => {
      if (d.type === 'bool') return h('label.row.small', toggle({ value: !!last.params[k], onChange: (v) => set(k, v) }), d.label);
      if (d.type === 'choice') return field(d.label, segmented({ options: d.options, value: last.params[k], onChange: (v) => set(k, v) }));
      const [min, max] = d.range ? d.range(last.before, last.selBefore) : [d.min, d.max]; const fix = (v) => (d.step >= 1 ? Math.round(v) : v);
      const s = slider({ label: d.label, min, max, step: d.step, value: last.params[k], unit: d.unit, format: d.format, ...(d.live === false ? { onChange: (v) => set(k, fix(v)) } : { onInput: (v) => set(k, fix(v)) }) });
      return s.el;
    });
    adjustEl = h('div.em-adjust', h('div.em-adjust-h', icon(op.icon, 14), h('span.grow', op.label), iconBtn('x', 'Close', hideAdjust, { size: 'sm' })), ...rows);
    view.append(adjustEl);
  }

  /* ---------- Loop cut tool ---------- */
  function startLoopCut() {
    loopTool = { cuts: last?.name === 'loopcut' ? last.params.cuts : 1, edge: null }; setCutPreview([]); hideAdjust();
    E.hint('Point at an edge to cut across it · Scroll for more cuts · Click to cut · Esc to stop'); canvas.style.cursor = 'crosshair';
  }
  function stopLoopCut() { loopTool = null; setCutPreview([]); canvas.style.cursor = ''; idleHint(); }
  const idleHint = () => E.hint('Click to select · Shift+click to add · Shift+drag to box select · Alt+click for a loop · Tab when done');
  function clearCut() { setCutPreview([]); setSegs(badLine, []); cutPts.geometry.dispose(); cutPts.geometry = new THREE.BufferGeometry(); vp.request(); }
  function showCutPoints(list) { cutPts.geometry.dispose(); cutPts.geometry = new THREE.BufferGeometry(); cutPts.geometry.setAttribute('position', new THREE.Float32BufferAttribute(list.flat(), 3)); cutPtMat.map = dotTexture(); vp.request(); }

  /* ---------- Multi-cut tool ---------- */
  function startKnife() {
    if (!mesh) return; stopLoopCut(); stopWeld(); hideAdjust();
    const vf = new Map(); mesh.f.forEach((f, fi) => { for (const v of f) { let l = vf.get(v); if (!l) vf.set(v, (l = [])); l.push(fi); } });
    knifeTool = { path: [], spot: null, vf, em: M.edgeMap(mesh) }; canvas.style.cursor = 'crosshair';
    E.hint('Click on edges, points or inside faces to draw a cut · Shift snaps to the middle of an edge · Enter or right-click to cut · Backspace takes back a spot · Esc to stop');
  }
  function stopKnife() { if (!knifeTool) return; knifeTool = null; clearCut(); canvas.style.cursor = ''; idleHint(); }
  function finishKnife() {
    if (!knifeTool) return; const path = knifeTool.path.map((s) => ({ ...s, p: s.p.slice() })); stopKnife();
    if (path.length >= 2) run('knife', { path }); else toast('Click two or more spots to cut between them.', { ms: 1800 });
  }
  function pickSpot(e, snapMid) {
    const i = pickVert(e); if (i != null) return { kind: 'vert', i, p: mesh.v[i].slice() };
    const pe = pickEdgeHit(e); if (pe) { const [a, b] = M.ekeyVerts(pe.k); const t = snapMid ? 0.5 : pe.t; if (t > 0.002 && t < 0.998) return { kind: 'edge', k: pe.k, t, p: M.vec.lerp(mesh.v[a], mesh.v[b], t) }; return { kind: 'vert', i: t <= 0.002 ? a : b, p: mesh.v[t <= 0.002 ? a : b].slice() }; }
    const fh = pickFaceHit(e); if (fh && fh.fi != null) return { kind: 'face', fi: fh.fi, p: fh.p };
    return null;
  }
  const sameSpot = (a, b) => a && b && a.kind === b.kind && (a.kind === 'vert' ? a.i === b.i : a.kind === 'edge' ? a.k === b.k && Math.abs(a.t - b.t) < 1e-3 : a.fi === b.fi && M.vec.len(M.vec.sub(a.p, b.p)) < 1e-6);
  function spotFaces(s) { const kt = knifeTool; return s.kind === 'vert' ? kt.vf.get(s.i) || [] : s.kind === 'edge' ? kt.em.get(s.k)?.faces || [] : [s.fi]; }
  function spotsShare(a, b) {
    if ((a.kind === 'edge' && b.kind === 'edge' && a.k === b.k) || (a.kind === 'vert' && b.kind === 'vert' && a.i === b.i)) return false;
    const fb = new Set(spotFaces(b)); return spotFaces(a).some((f) => fb.has(f));
  }
  function knifePreview() {
    const kt = knifeTool; if (!kt) return; const spots = kt.spot && !sameSpot(kt.spot, kt.path[kt.path.length - 1]) ? [...kt.path, kt.spot] : kt.path;
    const good = [], bad = []; for (let i = 0; i + 1 < spots.length; i++) (spotsShare(spots[i], spots[i + 1]) ? good : bad).push([spots[i].p, spots[i + 1].p]);
    setCutPreview(good); setSegs(badLine, bad.flatMap(([a, b]) => [...a, ...b])); showCutPoints(spots.map((s) => s.p));
  }

  /* ---------- Weld to target tool ---------- */
  function startWeld() {
    if (!mesh) return;
    if (sel.mode === 'vert' && sel.verts.size === 2) { run('weld'); return; }
    stopLoopCut(); stopKnife(); hideAdjust(); weldTool = { src: null }; canvas.style.cursor = 'crosshair';
    E.hint('Click the point to move · then the point to join it to · Esc to stop');
  }
  function stopWeld() { if (!weldTool) return; weldTool = null; clearCut(); setHover('', null); canvas.style.cursor = ''; idleHint(); }
  function weldClick(e) {
    const i = pickVert(e); if (i == null) return;
    if (weldTool.src == null || weldTool.src === i) { weldTool.src = i; showCutPoints([mesh.v[i]]); E.hint('Now click the point to join it to · Esc to stop'); return; }
    const src = weldTool.src; stopWeld(); run('weld', { src, dst: i });
  }

  /* ---------- Viewport hooks ---------- */
  let boxEl = null;
  const tool = {
    ownsGizmo: true,
    editing: (oid) => oid === id, // cloth shows the shape at rest while it is being edited
    capture(e) {
      if (e.button !== 0) return false;
      if (knifeTool) { const sp = pickSpot(e, e.shiftKey); if (sp && !sameSpot(sp, knifeTool.path[knifeTool.path.length - 1])) { knifeTool.path.push(sp); knifeTool.spot = null; knifePreview(); } return true; }
      if (weldTool) { weldClick(e); return true; }
      if (loopTool) { if (loopTool.edge != null) { const k = loopTool.edge, cuts = loopTool.cuts; stopLoopCut(); run('loopcut', { edge: k, cuts }); } return true; }
      if (vp.gizmo.axis && vp.gizmo.object === pivot) return false;
      if (!(e.shiftKey || mod(e) || armedBox)) return false;
      const how = armedBox ? 'set' : mod(e) ? 'sub' : 'add'; armedBox = false;
      const rect = vp.container.getBoundingClientRect(); box = { x0: e.clientX, y0: e.clientY, how };
      boxEl = h('div.em-box'); vp.container.append(boxEl);
      const move = (ev) => { const x = Math.min(box.x0, ev.clientX) - rect.left, y = Math.min(box.y0, ev.clientY) - rect.top; Object.assign(boxEl.style, { left: x + 'px', top: y + 'px', width: Math.abs(ev.clientX - box.x0) + 'px', height: Math.abs(ev.clientY - box.y0) + 'px' }); };
      const up = (ev) => {
        window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); boxEl?.remove(); boxEl = null;
        const b = box; box = null; if (!b || !mesh) return;
        if (Math.hypot(ev.clientX - b.x0, ev.clientY - b.y0) < 4) { tool.click(ev); return; }
        boxSelect(b.x0, b.y0, ev.clientX, ev.clientY, b.how);
      };
      window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
      return true;
    },
    click(e) {
      if (!mesh) return;
      if (e.altKey) { loopAt(e, e.shiftKey); return; }
      const add = e.shiftKey || mod(e); let s = add ? cloneSel(sel) : emptySel(sel.mode);
      const toggleIn = (set, x) => { if (add && set.has(x)) set.delete(x); else set.add(x); };
      if (sel.mode === 'vert') { const i = pickVert(e); if (i != null) toggleIn(s.verts, i); else if (add) return; }
      else if (sel.mode === 'edge') { const k = pickEdge(e); if (k != null) toggleIn(s.edges, k); else if (add) return; }
      else { const fi = pickFace(e); if (fi != null) toggleIn(s.faces, fi); else if (add) return; }
      setSel(s);
    },
    dbl(e) { if (knifeTool) { finishKnife(); return; } if (weldTool) return; if (mesh) loopAt(e, e.shiftKey); },
    context(e) { if (knifeTool) { finishKnife(); return; } if (weldTool) { stopWeld(); return; } if (mesh) contextMenu(e, menu()); },
    hover(e) {
      if (!mesh || drag || box) return;
      if (mesh.f.length > 60000) return;
      if (knifeTool) { knifeTool.spot = pickSpot(e, e.shiftKey); knifePreview(); return; }
      if (weldTool) { const i = pickVert(e); setHover(i == null ? '' : 'vert', { i, key: i }); if (weldTool.src != null) setCutPreview(i == null || i === weldTool.src ? [] : [[mesh.v[weldTool.src], mesh.v[i]]]); return; }
      if (loopTool) { const k = pickEdge(e); loopTool.edge = k; setCutPreview(k == null ? [] : M.loopCutPreview(mesh, k, loopTool.cuts)); return; }
      if (sel.mode === 'vert') { const i = pickVert(e); setHover(i == null ? '' : 'vert', { i, key: i }); }
      else if (sel.mode === 'edge') { const k = pickEdge(e); setHover(k == null ? '' : 'edge', { key: k }); }
      else { const fi = pickFace(e); setHover(fi == null ? '' : 'face', { fi, key: fi }); }
    },
    leave() { setHover('', null); },
    wheel(e) {
      if (loopTool) { loopTool.cuts = clamp(loopTool.cuts + (e.deltaY < 0 ? 1 : -1), 1, 32); if (loopTool.edge != null) setCutPreview(M.loopCutPreview(mesh, loopTool.edge, loopTool.cuts)); toast(`${loopTool.cuts} cut${loopTool.cuts === 1 ? '' : 's'}`, { ms: 700 }); return true; }
      if (drag && opt.prop) { opt.propR = clamp(opt.propR * (e.deltaY < 0 ? 1.12 : 1 / 1.12), 0.01, 100); drag.moving = new Map([...drag.moving].filter(([, w]) => w >= 1)); weights(drag.moving, drag.wm); dragMove(); return true; }
      return false;
    },
    tick() { const o = obj(); if (!o) return false; o.updateWorldMatrix(true, false); if (ov.matrix.equals(o.matrixWorld)) return false; ov.matrix.copy(o.matrixWorld); ov.matrixWorldNeedsUpdate = true; return true; },
    rebuilt(objId, o) { if (objId === id) styleSolid(o); },
  };

  /* ---------- Keys ---------- */
  function key(e) {
    if (!id) return false;
    const k = e.key.toLowerCase(); const c = mod(e);
    const go = (fn) => { e.preventDefault(); fn(); return true; };
    if (knifeTool) {
      if (e.key === 'Enter') return go(finishKnife);
      if (e.key === 'Backspace' || e.key === 'Delete') return go(() => { knifeTool.path.pop(); knifePreview(); });
    }
    if (e.key === 'Tab') return go(exit);
    if (e.key === 'Escape') return go(() => { if (knifeTool) stopKnife(); else if (weldTool) stopWeld(); else if (loopTool) stopLoopCut(); else if (armedBox) armedBox = false; else if (count(sel)) selectNone(); else exit(); });
    if (!c && !e.altKey && ['1', '2', '3'].includes(e.key)) return go(() => setMode({ 1: 'vert', 2: 'edge', 3: 'face' }[e.key]));
    if (c && k === 'e') return go(() => run('extrude'));
    if (c && k === 'b') return go(() => run('bevel'));
    if (c && k === 'r') return go(startLoopCut);
    if (c && k === 'd') return go(() => run('duplicate'));
    if (c && k === 'a') return go(selectAll);
    if (c && !e.shiftKey && k === 'i') return go(invert);
    if (c && k === 'l') return go(linked);
    if (c && (k === '=' || k === '+')) return go(grow);
    if (c && k === '-') return go(shrink);
    if (c && k === 'z') return false; // undo is handled by the app
    if (e.altKey && k === 'a') return go(selectNone);
    if (e.altKey && k === 'z') return go(() => setOpt('xray', !opt.xray));
    if (c || e.altKey) return false;
    if (e.key === 'Delete' || e.key === 'Backspace' || k === 'x') return go(() => run('delete'));
    if (e.shiftKey && k === 'f') return go(() => run('fill'));
    if (e.shiftKey && k === 'n') return go(() => run('recalc'));
    if (k === 'i') return go(() => run('inset'));
    if (e.shiftKey && k === 'm') return go(startWeld);
    if (k === 'm') return go(() => run('merge'));
    if (k === 'k') return go(startKnife);
    if (k === 'j') return go(() => run('connect'));
    if (k === 'p') return go(() => run('separate'));
    if (k === 'l') return go(linked);
    if (k === 'a') return go(selectAll);
    if (k === 'b') return go(() => { armedBox = true; toast('Drag a box to select', { ms: 1200 }); });
    if (k === 'o') return go(() => setOpt('prop', !opt.prop));
    if (k === 'f') return go(frameSelection);
    return false; // W, E, R and G work as everywhere else
  }
  function frameSelection() {
    const verts = [...M.selectedVerts(mesh, sel)]; if (!verts.length) { vp.frame(id); return; }
    const wm = worldMatrix(); const b = new THREE.Box3(); for (const i of verts) b.expandByPoint(tmp.fromArray(mesh.v[i]).applyMatrix4(wm));
    const c = b.getCenter(new THREE.Vector3()); const size = Math.max(0.3, b.getSize(new THREE.Vector3()).length());
    const dir = vp.camera.position.clone().sub(vp.orbit.target).normalize(); vp.orbit.target.copy(c); vp.camera.position.copy(c).addScaledVector(dir, size * 1.6 + 0.6); vp.request();
  }
  function setOpt(k, v) { opt[k] = v; if (k === 'seams') { buildOverlay(); tell('options'); return; } if (k === 'xray') { styleSolid(obj()); paint(); } if (k === 'orient') placePivot(); bar(); panel(); if (k === 'prop' || k === 'mirror' || k === 'xray') toast(`${{ prop: 'Soft selection', mirror: 'Mirror editing', xray: 'See-through' }[k]} ${v ? 'on' : 'off'}`, { ms: 1000 }); }

  /* ---------- Menus, bar, inspector ---------- */
  const opItem = (name, extra = {}) => ({ label: OPS[name].label, icon: OPS[name].icon, shortcut: OPS[name].key, onClick: () => run(name, extra) });
  function menu() {
    const n = count(sel);
    return [{ header: n ? `${n} ${NOUN[sel.mode][n === 1 ? 0 : 1]} selected` : 'Edit shape' },
      opItem('extrude'), opItem('inset'), opItem('bevel'), { label: 'Loop cut', icon: 'scissors-line-dashed', shortcut: 'Ctrl+R', onClick: startLoopCut }, { ...opItem('knife'), onClick: startKnife }, opItem('bridge'), opItem('subdivide'), '-',
      { label: 'Cut and connect', icon: 'scissors', submenu: [opItem('connect'), opItem('slice'), opItem('chamfer'), opItem('poke'), opItem('wedge')] },
      { label: 'Join and collapse', icon: 'merge', submenu: [opItem('merge'), { ...opItem('weld'), onClick: startWeld }, opItem('collapse'), opItem('dissolve'), opItem('fill')] },
      { label: 'Whole shape', icon: 'box', submenu: [opItem('mirror'), opItem('symmetrize'), opItem('reduce'), opItem('smooth'), opItem('flip'), opItem('recalc')] },
      { label: 'Edges', icon: 'gem', submenu: [opItem('crease'), opItem('crease', { amount: 0 }), '-', opItem('harden'), opItem('soften'), opItem('autoedges')].map((x, i) => (i === 1 ? { ...x, label: 'Remove crease', icon: 'eraser' } : x)) }, '-',
      opItem('duplicate'), opItem('detach'), opItem('separate'), '-',
      { label: 'Texture layout (UVs)', icon: 'layout-grid', submenu: [opItem('unwrap'), opItem('unfold'), opItem('uvcut'), opItem('uvsew'), '-', { label: 'Open the UV editor', icon: 'layout-grid', onClick: () => E.openUVEditor?.() }, { label: opt.seams ? 'Hide UV seams' : 'Show UV seams', onClick: () => setOpt('seams', !opt.seams) }] }, '-',
      { label: 'Delete', icon: 'trash-2', danger: true, submenu: [{ label: 'Points', onClick: () => run('delete', { what: 'verts' }) }, { label: 'Edges', onClick: () => run('delete', { what: 'edges' }) }, { label: 'Faces', onClick: () => run('delete', { what: 'faces' }) }] }, '-',
      { label: 'Select all', shortcut: 'A', onClick: selectAll }, { label: 'Select none', shortcut: 'Alt+A', onClick: selectNone }, { label: 'Invert selection', icon: 'contrast', shortcut: 'Ctrl+I', onClick: invert },
      { label: 'Select connected', shortcut: 'L', onClick: linked }, { label: 'Grow selection', shortcut: 'Ctrl+=', onClick: grow }, { label: 'Shrink selection', shortcut: 'Ctrl+-', onClick: shrink }, '-',
      { label: 'Done editing', icon: 'check', shortcut: 'Tab', onClick: exit }];
  }
  let barEl = null;
  function bar() {
    if (!id) return; const old = barEl;
    const seg = segmented({ options: [{ value: 'vert', icon: 'dot', title: 'Points (1)' }, { value: 'edge', icon: 'minus', title: 'Edges (2)' }, { value: 'face', icon: 'square', title: 'Faces (3)' }], value: sel.mode, onChange: setMode });
    const tb = (name, onClick) => iconBtn(OPS[name]?.icon || name, `${OPS[name]?.label || ''}${OPS[name]?.key ? ' (' + OPS[name].key + ')' : ''} – ${OPS[name]?.desc || ''}`, onClick || (() => run(name)), { size: 'sm' });
    barEl = h('div.em-bar', h('span.em-title', 'Edit shape'), seg, h('div.sep'),
      tb('extrude'), tb('inset'), tb('bevel'), iconBtn('scissors-line-dashed', 'Loop cut (Ctrl+R) – add a ring of edges', startLoopCut, { size: 'sm' }), tb('knife', startKnife), tb('bridge'), tb('subdivide'), tb('merge'), tb('delete'), h('div.sep'),
      button({ icon: 'eye', title: 'See through the shape (Alt+Z)', size: 'sm', variant: 'ghost', active: opt.xray, onClick: () => setOpt('xray', !opt.xray) }),
      button({ icon: 'circle-dashed', title: 'Soft selection: nearby points follow (O). Scroll while dragging to change its size.', size: 'sm', variant: 'ghost', active: opt.prop, onClick: () => setOpt('prop', !opt.prop) }),
      button({ icon: 'flip-horizontal-2', title: 'Mirror editing: the other side (across X) moves too', size: 'sm', variant: 'ghost', active: opt.mirror, onClick: () => setOpt('mirror', !opt.mirror) }), h('div.sep'),
      button({ icon: 'check', label: 'Done', title: 'Finish editing (Tab)', size: 'sm', variant: 'primary', onClick: exit }));
    if (old) old.replaceWith(barEl); else vp.container.append(barEl);
  }
  function panel() { if (id) E.refreshPanel(); }
  function inspector() {
    const r = rec(); if (!r || !mesh) return [];
    const sec = (title, ...kids) => h('div.se-sec', h('div.se-sec-h', typeof title === 'string' ? h('span.grow', title) : title), ...kids.filter(Boolean));
    const st = M.stats(mesh); const n = count(sel);
    const out = [sec(h('span.grow', h('span.row', icon('pen-tool', 14), ' Editing ', h('b', r.name))), h('div.small.muted', 'Click points, edges or faces to select them, then move them with the arrows or use a tool below. Every action can be undone.'),
      segmented({ options: [{ value: 'vert', label: 'Points', icon: 'dot' }, { value: 'edge', label: 'Edges', icon: 'minus' }, { value: 'face', label: 'Faces', icon: 'square' }], value: sel.mode, onChange: setMode }),
      button({ icon: 'check', label: 'Done editing', size: 'sm', variant: 'primary', onClick: exit }))];
    if (n) {
      const verts = [...M.selectedVerts(mesh, sel)]; const wm = worldMatrix(); const c = new THREE.Vector3(); for (const i of verts) c.add(tmp.fromArray(mesh.v[i]).applyMatrix4(wm)); c.divideScalar(verts.length);
      out.push(sec(`${n} ${NOUN[sel.mode][n === 1 ? 0 : 1]} selected`, h('div.em-xyz', h('span.small.muted', 'Middle'), ...[0, 1, 2].map((a) => num({ value: r3(c.getComponent(a)), step: 0.05, title: 'XYZ'[a], onChange: (v) => moveCenterTo(a, v) }))),
        h('div.row.wrap', h('span.small.muted', 'Arrows point'), segmented({ options: [{ value: 'world', label: 'With the world' }, { value: 'normal', label: 'Along the surface' }], value: opt.orient, onChange: (v) => setOpt('orient', v) }))));
    }
    const tb = (name, onClick) => button({ icon: OPS[name].icon, label: OPS[name].label, title: OPS[name].desc, size: 'sm', variant: 'subtle', kbd: OPS[name].key, onClick: onClick || (() => run(name)) });
    const grp = (title, ...btns) => [h('div.em-group-h', title), h('div.em-tools', ...btns)];
    out.push(sec('Tools',
      ...grp('Build', tb('extrude'), tb('inset'), tb('bevel'), button({ icon: 'scissors-line-dashed', label: 'Loop cut', title: OPS.loopcut.desc, size: 'sm', variant: 'subtle', kbd: 'Ctrl+R', onClick: startLoopCut }), tb('knife', startKnife), tb('bridge'), tb('poke'), tb('wedge'), tb('subdivide'), tb('fill'), tb('duplicate')),
      ...grp('Cut and join', tb('connect'), tb('slice'), tb('chamfer'), tb('merge'), tb('weld', startWeld), tb('collapse'), tb('dissolve'), tb('detach'), tb('separate'), tb('delete')),
      ...grp('Whole shape', tb('mirror'), tb('symmetrize'), tb('reduce'), tb('smooth'), tb('flip'), tb('recalc')),
      ...grp('Edges', tb('crease'), tb('harden'), tb('soften'), tb('autoedges')),
      ...grp('Texture layout (UVs)', tb('unwrap'), tb('unfold'), tb('uvcut'), tb('uvsew'), button({ icon: 'layout-grid', label: 'UV editor', title: 'Open the UV editor to see and arrange where the picture goes', size: 'sm', variant: 'subtle', onClick: () => E.openUVEditor?.() })),
      h('div.small.muted', 'Creased edges show in pink, hard edges in blue, UV seams in red. Creases keep edges sharp in the smooth preview and in Smooth.')));
    out.push(sec('Select', h('div.row.wrap', button({ label: 'All', size: 'sm', onClick: selectAll }), button({ label: 'None', size: 'sm', onClick: selectNone }), button({ label: 'Invert', icon: 'contrast', size: 'sm', onClick: invert }), button({ label: 'Connected', size: 'sm', onClick: linked }), button({ label: 'Grow', icon: 'plus', size: 'sm', onClick: grow }), button({ label: 'Shrink', icon: 'minus', size: 'sm', onClick: shrink })),
      h('div.small.muted', 'Alt+click or double-click an edge for a whole loop. Shift+drag draws a box; Ctrl+drag removes from the selection.')));
    out.push(sec('Options', h('label.row.small', toggle({ value: opt.xray, onChange: (v) => setOpt('xray', v) }), 'See through (select hidden parts too)'),
      h('label.row.small', toggle({ value: opt.mirror, onChange: (v) => setOpt('mirror', v) }), 'Mirror editing across X'),
      h('label.row.small', toggle({ value: opt.prop, onChange: (v) => setOpt('prop', v) }), 'Soft selection (nearby points follow)'),
      opt.prop ? slider({ label: 'Soft size', min: 0.05, max: 10, step: 0.05, value: opt.propR, onInput: (v) => { opt.propR = v; } }).el : null));
    out.push(sec('Shading', segmented({ options: [{ value: 'auto', label: 'Auto' }, { value: 'smooth', label: 'Smooth' }, { value: 'flat', label: 'Flat' }], value: r.geometry?.shading || 'auto', onChange: (v) => E.edit('Shading', () => { r.geometry = { ...r.geometry, shading: v }; }, { soft: true }) }),
      (r.geometry?.shading || 'auto') === 'auto' ? slider({ label: 'Sharp above', min: 1, max: 180, step: 1, unit: '°', value: r.geometry?.angle ?? 35, onChange: (v) => E.edit('Shading', () => { r.geometry = { ...r.geometry, angle: v }; }, { soft: true }) }).el : null));
    out.push(sec('Shape', h('div.em-stats', h('div', h('b', st.verts), h('span', 'points')), h('div', h('b', st.edges), h('span', 'edges')), h('div', h('b', st.faces), h('span', 'faces')), h('div', h('b', st.tris), h('span', 'triangles')))));
    return out;
  }

  /* ---------- After undo, redo or changes from elsewhere ---------- */
  function refresh() {
    if (!id) return;
    const r = rec(); if (!r || r.type !== 'mesh') { exit(); return; }
    const rev = r.geometry?.kind === 'mesh' ? r.geometry.rev : null;
    if (rev !== heldRev || r.geometry?.kind !== 'mesh') {
      mesh = baseMesh(r.geometry || {}); heldRev = rev; last = null; hideAdjust(); if (knifeTool) stopKnife(); if (weldTool) stopWeld();
      const s = cloneSel(sel); s.verts = new Set([...s.verts].filter((i) => i < mesh.v.length)); s.faces = new Set([...s.faces].filter((i) => i < mesh.f.length));
      const em = M.edgeMap(mesh); s.edges = new Set([...s.edges].filter((k) => em.has(k))); sel = s; buildOverlay(); tell('mesh');
    }
    styleSolid(obj()); placePivot(); bar();
  }

  /* ---------- Public ---------- */
  const api = {
    get active() { return !!id; }, get id() { return id; }, get mode() { return sel.mode; }, get selection() { return cloneSel(sel); }, get mesh() { return mesh; }, get options() { return { ...opt }; },
    name: 'edit', enter, exit, key, refresh, inspector, run, setMode, selectAll, selectNone, invertSelection: invert, selectLinked: linked, grow, shrink, startLoopCut, startKnife, startWeld, setOption: setOpt,
    get knifePath() { return knifeTool ? knifeTool.path.map((x) => ({ ...x })) : null; },
    /** Select by indices (used by tests and the AI). */
    setSelection(mode, list) { const s = emptySel(mode); for (const x of list) (mode === 'vert' ? s.verts : mode === 'edge' ? s.edges : s.faces).add(x); setSel(s); bar(); },
    /** Faces whose outward direction points along `dir` (shape space), e.g. [0, 1, 0] = the top. */
    facesFacing(dir, minDot = 0.7) { const d = M.vec.norm(dir); return mesh.f.map((f, i) => [i, M.vec.dot(M.faceNormal(mesh, f), d)]).filter(([, x]) => x >= minDot).map(([i]) => i); },
    adjust(params) { return last ? run(last.name, params, { adjust: true }) : false; },
    applyUV, watch(fn) { watchers.add(fn); return () => watchers.delete(fn); },
    get lastAction() { return last ? { name: last.name, params: { ...last.params } } : null; },
    boxSelect, pickAt: (e) => ({ vert: pickVert(e), edge: pickEdge(e), face: pickFace(e) }), tool, pivot,
  };
  return api;
}
