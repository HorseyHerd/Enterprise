// Enterprise Engine: painting tile maps in the 2D editor. Paint, fill a rectangle, erase and pick tiles from a palette;
// each stroke is one undo step. Also the tile map's Inspector and the ways to make one.
import * as THREE from 'three';
import { h, injectCSS, mod } from '../../core/dom.js';
import { button, iconBtn, num, field, toggle, segmented, toast, dropdown, select, ask } from '../../core/ui.js';
import { BUILTIN_ART, isBuiltin, builtinName } from './sprites.js';
import { solidTiles, isSolidTile, tileName, guessTilePixels, parseKey } from './tiles.js';
import { pictureOf, pictureMenu } from './sprite-editor.js';

injectCSS('tile-mode', `
.tm-pal { display: grid; grid-template-columns: repeat(auto-fill, minmax(44px, 1fr)); gap: 4px; max-height: 280px; overflow: auto; padding: 2px; }
.tm-pal button { position: relative; aspect-ratio: 1; padding: 0; border-radius: 6px; border: 2px solid transparent; background: repeating-conic-gradient(#2a2f38 0 25%, #20242b 0 50%) 0 0 / 10px 10px; cursor: pointer; overflow: hidden; }
.tm-pal button canvas { width: 100%; height: 100%; display: block; image-rendering: pixelated; }
.tm-pal button.on { border-color: var(--accent); box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent) 35%, transparent); }
.tm-pal button .tm-solid { position: absolute; right: 2px; bottom: 2px; width: 9px; height: 9px; border-radius: 2px; background: #111c; border: 1px solid #fff9; }
.tm-sel { display: flex; gap: 10px; align-items: center; }
.tm-sel canvas { width: 48px; height: 48px; border-radius: 6px; image-rendering: pixelated; background: repeating-conic-gradient(#2a2f38 0 25%, #20242b 0 50%) 0 0 / 10px 10px; flex: none; }
.tm-modes { display: flex; width: 100%; box-sizing: border-box; }
.tm-modes button { flex: 1; justify-content: center; padding: 0 4px; }
.tm-keys { display: grid; grid-template-columns: auto 1fr; gap: 3px 10px; font-size: 12px; color: var(--text-2); }
.tm-keys b { font-weight: 600; color: var(--text-1); white-space: nowrap; }
`);

const MODES = [
  { value: 'paint', label: 'Paint', icon: 'paintbrush', title: 'Paint tiles (B)' },
  { value: 'rect', label: 'Box', icon: 'square', title: 'Fill a rectangle (R, or Shift-drag)' },
  { value: 'erase', label: 'Erase', icon: 'eraser', title: 'Take tiles away (E, or right-drag)' },
  { value: 'pick', label: 'Pick', icon: 'pipette', title: 'Pick the tile you click (I)' },
  { value: 'pan', label: 'Move view', icon: 'hand', title: 'Drag to move the view (H)' },
];
const KEYS = { b: 'paint', r: 'rect', e: 'erase', i: 'pick', h: 'pan' };

/** Draws tile t of a tileset picture into a canvas. */
function drawTile(cv, img, tm, t) {
  const g = cv.getContext('2d'); g.clearRect(0, 0, cv.width, cv.height); if (!img || t < 0) return;
  const cols = Math.max(1, tm.cols | 0), rows = Math.max(1, tm.rows | 0), tw = img.width / cols, th = img.height / rows;
  g.imageSmoothingEnabled = Math.max(tw, th) > 64; g.drawImage(img, (t % cols) * tw, Math.floor(t / cols) * th, tw, th, 0, 0, cv.width, cv.height);
}
const canvasOf = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });

/** Every cell on the line between two cells (so a quick stroke leaves no gaps). */
function line([x0, y0], [x1, y1]) {
  const out = []; const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1; let err = dx + dy;
  for (let i = 0; i < 4096; i++) { out.push([x0, y0]); if (x0 === x1 && y0 === y1) break; const e2 = 2 * err; if (e2 >= dy) { err += dy; x0 += sx; } if (e2 <= dx) { err += dx; y0 += sy; } }
  return out;
}

export function createTileMode(E) {
  const vp = E.vp; const canvas = vp.renderer.domElement; const project = E.project;
  let id = null, mode = 'paint', tile = 0, stroke = null, img = null, imgFor = null;
  const rec = () => (id ? E.rec(id) : null);
  const map = () => vp.objects.get(id)?.userData.tilemap || null;

  /* ---------- What the pointer is over ---------- */
  const ray = new THREE.Raycaster(), plane = new THREE.Plane(), hit = new THREE.Vector3(), nrm = new THREE.Vector3(), q = new THREE.Quaternion();
  function cellOf(e) {
    const o = vp.objects.get(id); const tm = map(); if (!o || !tm) return null;
    const r = canvas.getBoundingClientRect(); ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), vp.camera);
    o.updateWorldMatrix(true, false); o.getWorldQuaternion(q); nrm.set(0, 0, 1).applyQuaternion(q); plane.setFromNormalAndCoplanarPoint(nrm, o.getWorldPosition(new THREE.Vector3()));
    if (!ray.ray.intersectPlane(plane, hit)) return null;
    return tm.cellAt(hit);
  }

  /* ---------- The ghost tile under the pointer, and the outline of a box being drawn ---------- */
  const ghostMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.6, depthTest: false, toneMapped: false });
  const ghost = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), ghostMat); ghost.renderOrder = 997; ghost.visible = false;
  const boxMat = new THREE.LineBasicMaterial({ color: 0xa3e635, depthTest: false, transparent: true });
  const box = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(1, 0, 0), new THREE.Vector3(1, 1, 0), new THREE.Vector3(0, 1, 0)]), boxMat); box.renderOrder = 998; box.visible = false;
  function ghostTexture() {
    const tm = map(); const t = tm?.texture; if (!t) return null;
    if (ghostMat.map?.source !== t.source) { ghostMat.map?.dispose(); ghostMat.map = t.clone(); ghostMat.needsUpdate = true; }
    const d = tm.data, cols = Math.max(1, d.cols | 0), rows = Math.max(1, d.rows | 0), c = tile % cols, r = Math.floor(tile / cols);
    const [u0, v0, u1, v1] = tm.uvOf ? tm.uvOf(tile) : [c / cols, 1 - (r + 1) / rows, (c + 1) / cols, 1 - r / rows]; ghostMat.map.repeat.set(u1 - u0, v1 - v0); ghostMat.map.offset.set(u0, v0); return ghostMat.map;
  }
  /** Shows where the next tile goes: the tile itself, or an outline (erasing, picking, or the box from a to b). */
  function showAt(a, b = a, erase = false) {
    const tm = map(); const o = vp.objects.get(id); if (!tm || !o || !a) { ghost.visible = box.visible = false; vp.request(); return; }
    const s = tm.tileSize; const x0 = Math.min(a[0], b[0]), y0 = Math.min(a[1], b[1]), x1 = Math.max(a[0], b[0]) + 1, y1 = Math.max(a[1], b[1]) + 1;
    o.getWorldQuaternion(q); const p0 = o.localToWorld(new THREE.Vector3(x0 * s, y0 * s, 0.02));
    box.position.copy(p0); box.quaternion.copy(q); box.scale.set((x1 - x0) * s, (y1 - y0) * s, 1); box.visible = true; boxMat.color.set(erase ? 0xf87171 : mode === 'pick' ? 0x60a5fa : 0xa3e635);
    const single = x1 - x0 === 1 && y1 - y0 === 1; const tex = !erase && mode !== 'pick' && single ? ghostTexture() : null;
    ghost.visible = !!tex; if (tex) { ghost.position.copy(o.localToWorld(new THREE.Vector3((x0 + 0.5) * s, (y0 + 0.5) * s, 0.02))); ghost.quaternion.copy(q); ghost.scale.set(s, s, 1); }
    vp.request();
  }

  /* ---------- Strokes ---------- */
  function begin(e, kind) {
    const c = cellOf(e); if (!c) return false;
    const tm = map(); if (!tm) return false;
    if (kind === 'pick') { const t = tm.get(c[0], c[1]); if (t >= 0) { tile = t; E.refreshPanel(); toast(`Picked ${tileName(tm.data, t)}`, { ms: 1200 }); } return true; }
    stroke = { kind, start: c, last: c, changes: 0 };
    if (kind === 'paint' || kind === 'erase') apply([c], kind === 'erase' ? -1 : tile);
    else showAt(c, c, false);
    window.addEventListener('pointermove', onMove); window.addEventListener('pointerup', onUp); window.addEventListener('pointercancel', onUp);
    return true;
  }
  function apply(cells, t) {
    const tm = map(); if (!tm) return; const list = cells.filter(([x, y]) => tm.get(x, y) !== t).map(([x, y]) => [x, y, t]);
    if (!list.length) return; tm.set(list); stroke.changes += list.length; vp.selBox?.update(); vp.request();
  }
  function onMove(e) {
    if (!stroke) return; const c = cellOf(e); if (!c) return;
    if (stroke.kind === 'rect' || stroke.kind === 'rectErase') { stroke.last = c; showAt(stroke.start, c, stroke.kind === 'rectErase'); return; }
    if (c[0] === stroke.last[0] && c[1] === stroke.last[1]) return;
    apply(line(stroke.last, c), stroke.kind === 'erase' ? -1 : tile); stroke.last = c; showAt(c, c, stroke.kind === 'erase');
  }
  function onUp() {
    window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp); window.removeEventListener('pointercancel', onUp);
    const s = stroke; stroke = null; if (!s) return;
    if (s.kind === 'rect' || s.kind === 'rectErase') {
      const [a, b] = [s.start, s.last]; const cells = []; for (let y = Math.min(a[1], b[1]); y <= Math.max(a[1], b[1]); y++) for (let x = Math.min(a[0], b[0]); x <= Math.max(a[0], b[0]); x++) cells.push([x, y]);
      if (cells.length > 40000) { toast('That box is too big to fill at once', { kind: 'warn' }); showAt(b); return; }
      stroke = s; apply(cells, s.kind === 'rectErase' ? -1 : tile); stroke = null; showAt(b);
    }
    if (!s.changes) return;
    const tm = map(); const r = rec(); if (!tm || !r) return;
    const cells = { ...tm.data.cells }; const n = s.changes;
    E.edit(s.kind.includes('rase') ? 'Erase tiles' : 'Paint tiles', () => { r.tilemap = { ...r.tilemap, cells }; }, { soft: true });
    status(n);
  }
  function status() { const tm = map(); const el = panelInfo; if (el && tm) el.textContent = `${tm.count} tile${tm.count === 1 ? '' : 's'} painted`; }

  /* ---------- Viewport hooks ---------- */
  const hooks = {
    ownsGizmo: true,
    capture(e) {
      if (!id || e.altKey || e.button === 1 || (mode === 'pan' && e.button === 0)) return false; // the view moves as usual
      if (e.button === 2) return begin(e, mode === 'rect' ? 'rectErase' : 'erase');
      if (e.button !== 0) return false;
      if (e.shiftKey && mode !== 'pick') return begin(e, mode === 'erase' ? 'rectErase' : 'rect');
      return begin(e, mode);
    },
    hover(e) { if (!stroke && id) { const c = cellOf(e); showAt(mode === 'pan' ? null : c, c, mode === 'erase'); canvas.style.cursor = mode === 'pan' ? 'grab' : 'crosshair'; } },
    leave() { if (!stroke) { ghost.visible = box.visible = false; canvas.style.cursor = ''; vp.request(); } },
  };

  /* ---------- Entering and leaving ---------- */
  function enter(objId) {
    const r = E.rec(objId); if (!r || r.type !== 'tilemap') { toast('Select a tile map to paint it.', { kind: 'warn' }); return false; }
    if (E.tool && E.tool !== api) E.tool.exit();
    id = objId; vp.tool = hooks; vp.select(null); vp.gizmo.detach(); vp.helpers.add(ghost, box);
    const n = Math.max(1, (r.tilemap.cols | 0) * (r.tilemap.rows | 0)); if (tile >= n) tile = 0;
    E.setTool(api); E.hint('Drag to paint · Right-drag erases · Shift-drag fills a box · Alt-drag or middle-drag moves the view · Esc when done');
    return true;
  }
  function exit() {
    if (!id) return; if (stroke) onUp();
    const was = id; id = null; ghost.visible = box.visible = false; vp.helpers.remove(ghost, box); canvas.style.cursor = '';
    vp.tool = null; E.setTool(null); E.hint(null); E.select(was);
  }
  function setMode(m) { if (!MODES.some((x) => x.value === m)) return; mode = m; E.refreshPanel(); }
  function setTile(t) { const r = rec(); if (!r) return; const n = Math.max(1, (r.tilemap.cols | 0) * (r.tilemap.rows | 0)); tile = Math.max(0, Math.min(n - 1, t | 0)); if (mode === 'erase' || mode === 'pick' || mode === 'pan') mode = 'paint'; E.refreshPanel(); }
  function key(e) {
    if (!id) return false;
    const go = (fn) => { e.preventDefault(); fn(); return true; };
    if (stroke) return go(() => { });
    if (e.key === 'Escape' || e.key === 'Enter' || e.key === 'Tab') return go(exit);
    if (mod(e)) { const k = e.key.toLowerCase(); return k === 'z' || k === 'y' || k === 's' ? false : go(() => { }); } // undo, redo and save still work
    if (e.altKey || /^F\d+$/.test(e.key) || e.key === 'Shift' || e.key === 'Control' || e.key === 'Meta' || e.key === 'Alt') return false;
    const k = e.key.toLowerCase();
    if (KEYS[k]) return go(() => setMode(KEYS[k]));
    if (/^[1-9]$/.test(e.key)) return go(() => setTile(+e.key - 1));
    if (e.key === '[' || e.key === ']') return go(() => setTile(tile + (e.key === ']' ? 1 : -1)));
    if (k === 'f') return go(() => vp.frame(id));
    return go(() => { }); // other keys act on whole objects: not while painting
  }

  /* ---------- The panel ---------- */
  let panelInfo = null;
  /** The tools as a row of icons (each says what it is). */
  function modes() { const el = segmented({ options: MODES.map((m) => ({ value: m.value, icon: m.icon, title: m.title })), value: mode, onChange: setMode, cls: 'tm-modes' }); [...el.children].forEach((b, i) => b.setAttribute('aria-label', MODES[i].label)); return el; }
  function toggleSolid(t) {
    const r = rec(); if (!r) return; const d = r.tilemap; const n = Math.max(1, (d.cols | 0) * (d.rows | 0));
    const set = solidTiles(d) || new Set([...Array(n).keys()]); if (set.has(t)) set.delete(t); else set.add(t);
    E.edit('Solid tiles', () => { r.tilemap = { ...r.tilemap, solid: set.size === n ? 'all' : set.size ? [...set].sort((a, b) => a - b) : 'none' }; });
  }
  function inspector() {
    const r = rec(); if (!r) return [];
    const d = r.tilemap; const n = Math.max(1, (d.cols | 0) * (d.rows | 0)); const solid = solidTiles(d);
    const pal = h('div.tm-pal'); const cvs = [];
    for (let t = 0; t < n && t < 1024; t++) {
      const cv = canvasOf(40, 40); cvs.push([cv, t]);
      pal.append(h('button', { class: t === tile ? 'on' : '', title: `${tileName(d, t)}${isSolidTile(d, t, solid) ? ' (solid)' : ''} · ${t < 9 ? 'key ' + (t + 1) : ''}`.replace(/ · $/, ''), 'aria-label': tileName(d, t), onclick: () => setTile(t) }, cv, isSolidTile(d, t, solid) ? h('span.tm-solid') : null));
    }
    const selCv = canvasOf(48, 48);
    const draw = (pic) => { for (const [cv, t] of cvs) drawTile(cv, pic, d, t); drawTile(selCv, pic, d, tile); };
    if (img && imgFor === d.image) draw(img); else pictureOf(d.image, project).then((pic) => { img = pic; imgFor = d.image; draw(pic); }).catch(() => { });
    panelInfo = h('div.small.muted');
    const out = [
      h('div.se-sec', h('div.se-sec-h', h('span.grow', 'Painting tiles'), button({ label: 'Done', icon: 'check', size: 'sm', variant: 'primary', onClick: exit })),
        modes(), h('div.small', MODES.find((m) => m.value === mode)?.title || ''),
        h('div.small.dim', `${r.name} · ${d.cols} × ${d.rows} tiles in the set`), pal,
        h('div.tm-sel', selCv, h('div.col', { style: 'gap:6px;min-width:0' }, h('div.small', tileName(d, tile)),
          h('label.row.small', toggle({ value: isSolidTile(d, tile, solid), onChange: () => toggleSolid(tile) }), 'Solid: things stand on it and bump into it'))),
        panelInfo),
      h('div.se-sec', h('div.se-sec-h', h('span.grow', 'Keys')),
        h('div.tm-keys', h('b', 'Drag'), h('span', 'paint (or the chosen tool)'), h('b', 'Right-drag'), h('span', 'erase'), h('b', 'Shift-drag'), h('span', 'fill a box'),
          h('b', 'Alt-drag'), h('span', 'move the view (also the middle button)'), h('b', '1–9, [ ]'), h('span', 'choose a tile'), h('b', 'B R E I H'), h('span', 'paint, box, erase, pick, move view'), h('b', 'Esc'), h('span', 'done'))),
    ];
    status(); return out;
  }

  const api = {
    name: 'tiles', get active() { return !!id; }, get id() { return id; }, get mode() { return mode; }, get tile() { return tile; },
    enter, exit, key, inspector, setMode, setTile, tool: hooks,
    /** For tests and the AI: paint (or erase with -1) a list of cells [[x, y], …] as one undo step. */
    paint(cells, t = tile, label = 'Paint tiles') { const r = rec() || null; const tm = map(); if (!r || !tm) return 0; stroke = { kind: 'paint', changes: 0 }; apply(cells, t); const n = stroke.changes; stroke = null; if (n) { const c = { ...tm.data.cells }; E.edit(label, () => { r.tilemap = { ...r.tilemap, cells: c }; }, { soft: true }); } return n; },
    cellOf,
  };
  return api;
}

/* ---------------- The Inspector of a tile map (when not painting) ---------------- */
const LAYERS = [{ value: '-10', label: 'Far background' }, { value: '-1', label: 'Background (nothing touches)' }, { value: '0', label: 'Play layer (things touch)' }, { value: '1', label: 'Foreground (in front)' }];
export function tilemapSections(r, { edit, sec, project, tileMode }) {
  const d = r.tilemap || {}; const n = Math.max(1, (d.cols | 0) * (d.rows | 0)); const count = Object.keys(d.cells || {}).length;
  const thumb = canvasOf(112, 112); thumb.className = 'spr-thumb';
  pictureOf(d.image, project).then((pic) => { if (!pic) return; const g = thumb.getContext('2d'); const k = Math.min(112 / pic.width, 112 / pic.height); g.imageSmoothingEnabled = false; g.drawImage(pic, (112 - pic.width * k) / 2, (112 - pic.height * k) / 2, pic.width * k, pic.height * k); }).catch(() => { });
  const name = isBuiltin(d.image) ? BUILTIN_ART[builtinName(d.image)]?.label || 'Starter tiles' : project.assets.get?.(d.image)?.name || 'Tileset';
  const usePicture = async ({ file, image, art }) => {
    if (art) return edit('Change tileset', () => { r.tilemap = { ...r.tilemap, image, cols: art.cols, rows: art.rows, solid: undefined }; });
    let id = image; if (file) { const a = await project.assets.add(file, { name: file.name, type: 'image', meta: { tileset: true } }); id = a.id; }
    const pic = await pictureOf(id, project).catch(() => null); if (!pic) return toast('That picture could not be read', { kind: 'error' });
    const px = guessTilePixels(pic.width, pic.height);
    edit('Change tileset', () => { r.tilemap = { ...r.tilemap, image: id, cols: Math.max(1, Math.round(pic.width / px)), rows: Math.max(1, Math.round(pic.height / px)), px, solid: undefined, ...(px <= 32 ? { filter: 'pixel' } : {}) }; });
    toast(`Cut into ${Math.round(pic.width / px)} × ${Math.round(pic.height / px)} tiles of ${px} pixels. Change the tile size below if that is not right.`, { ms: 4200 });
  };
  const setPx = async (px) => { const pic = await pictureOf(d.image, project).catch(() => null); if (!pic) return; px = Math.max(2, px | 0); edit('Tile size', () => { r.tilemap = { ...r.tilemap, px, cols: Math.max(1, Math.floor(pic.width / px)), rows: Math.max(1, Math.floor(pic.height / px)) }; }); };
  const z = r.position?.[2] || 0; const layerVal = LAYERS.find((l) => +l.value === z)?.value || 'custom';
  return [
    sec('Tile map',
      h('div.spr-pic', thumb, h('div.col', { style: 'gap:6px;min-width:0' }, h('div.small', name), h('div.small.dim', `${d.cols} × ${d.rows} tiles in the set · ${count} painted`),
        button({ label: 'Change tileset…', size: 'sm', icon: 'grid-2x2', onClick: (e) => dropdown(e.currentTarget, pictureMenu(project, usePicture, { tilesets: true }), { minWidth: 220 }) }))),
      h('div.row', button({ label: 'Paint tiles', icon: 'paintbrush', variant: 'primary', onClick: () => tileMode.enter(r.id) }), count ? button({ label: 'Clear all', icon: 'trash-2', size: 'sm', variant: 'ghost', onClick: () => edit('Clear tiles', () => { r.tilemap = { ...r.tilemap, cells: {} }; }) }) : null),
      field('Tile size (m)', num({ value: d.tile || 1, min: 0.05, max: 100, step: 0.25, width: 70, onChange: (v) => edit('Tile size', () => { r.tilemap = { ...r.tilemap, tile: v }; }) })),
      isBuiltin(d.image) ? null : field('Tile size in the picture (px)', num({ value: d.px || 16, min: 2, max: 1024, step: 1, width: 70, onChange: setPx })),
      field('Pixels', select({ options: [{ value: 'auto', label: 'As the scene (Pixel art setting)' }, { value: 'pixel', label: 'Sharp (pixel art)' }, { value: 'smooth', label: 'Smooth' }], value: d.filter || 'auto', onChange: (v) => edit('Pixels', () => { r.tilemap = { ...r.tilemap, filter: v === 'auto' ? undefined : v }; }) }))),
    sec('Layer',
      field('Layer', select({ options: [...LAYERS, ...(layerVal === 'custom' ? [{ value: 'custom', label: `Depth ${z}` }] : [])], value: layerVal, onChange: (v) => v !== 'custom' && edit('Layer', () => { r.position = [r.position[0], r.position[1], +v]; r.physics = { ...(r.physics || {}), body: +v === 0 ? 'auto' : 'none' }; }) })),
      h('div.small.muted', 'Paint walls and ground on the play layer, and scenery on a background map behind it.')),
  ];
}

/** A tileset picture made into a new tile map record's settings ({ image, cols, rows, px, filter }). */
export async function tilesetFromFile(file, project) {
  const a = await project.assets.add(file, { name: file.name, type: 'image', meta: { tileset: true } });
  const pic = await pictureOf(a.id, project); const px = guessTilePixels(pic.width, pic.height);
  return { image: a.id, cols: Math.max(1, Math.round(pic.width / px)), rows: Math.max(1, Math.round(pic.height / px)), tilemap: { px, ...(px <= 32 ? { filter: 'pixel' } : {}) }, name: file.name.replace(/\.\w+$/, '') };
}
export { parseKey };
