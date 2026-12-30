// The Assets panel of Enterprise Engine: everything a game can use in one place.
// Scenes, scripts, models, images, sounds and ready-made objects. Double-click to use one, drag it into the scene to place it.
// Shown as tiles with folders (the Project, Content Browser and Enterprise layouts) or as a file tree (the Godot-style FileSystem dock).
import { h, clear, injectCSS, debounce } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { button, iconBtn, contextMenu, ask, confirmDialog, toast } from '../../core/ui.js';
import { bus } from '../../core/bus.js';
import { newRecord } from './build.js';
import { isModelFile, MODEL_PICK_ACCEPT, FORMATS_TEXT } from './model-import.js';
import { spriteFromAsset, pictureOf } from './sprite-editor.js';
import { guessTilePixels } from './tiles.js';

export const ASSET_DND = 'application/x-enterprise-asset';
const FOLDERS = [
  { id: 'scenes', label: 'Scenes', icon: 'clapperboard', color: '#e5a50a' },
  { id: 'scripts', label: 'Scripts', icon: 'file-code', color: '#3e7bfa' },
  { id: 'models', label: 'Models', icon: 'box', color: '#30a46c' },
  { id: 'animations', label: 'Animations', icon: 'film', color: '#f76b15' },
  { id: 'sprites', label: 'Sprites', icon: 'film', color: '#e93d82' },
  { id: 'tilesets', label: 'Tilesets', icon: 'grid-2x2', color: '#ad7f58' },
  { id: 'images', label: 'Images', icon: 'image', color: '#e5484d' },
  { id: 'sounds', label: 'Sounds', icon: 'music', color: '#8e4ec6' },
  { id: 'ready', label: 'Ready-made', icon: 'shapes', color: '#12a594' },
];
const round = (v) => Math.round(v * 100) / 100;
const folderOf = (a) => (a.type === 'model' ? (a.meta?.animationOnly ? 'animations' : 'models') : a.type === 'image' ? (a.meta?.tileset ? 'tilesets' : a.meta?.sprite ? 'sprites' : 'images') : a.type === 'audio' ? 'sounds' : null);
const sizeText = (n) => (n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round((n || 0) / 1024)) + ' KB');
const typeOf = (f) => (isModelFile(f) ? 'model' : f.type.startsWith('image/') ? 'image' : f.type.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|flac)$/i.test(f.name) ? 'audio' : null);

const CSS = `
.eas { display: flex; flex-direction: column; min-height: 0; flex: 1; }
.eas-head { display: flex; align-items: center; gap: 6px; padding: 5px 8px; border-bottom: 1px solid var(--line); flex: none; }
.eas-search { flex: 1; min-width: 60px; max-width: 260px; height: 26px; font-size: 12px; }
.eas-main { display: flex; flex: 1; min-height: 0; }
.eas-side { width: 150px; flex: none; border-right: 1px solid var(--line); overflow-y: auto; padding: 4px; }
.eas-folder { display: flex; align-items: center; gap: 6px; height: 26px; padding: 0 8px; border-radius: 6px; font-size: 12px; color: var(--text-2); cursor: pointer; user-select: none; }
.eas-folder:hover { background: var(--bg-3); } .eas-folder.on { background: color-mix(in srgb, var(--accent) 22%, transparent); color: var(--text); }
.eas-folder .n { margin-left: auto; font-size: 10.5px; color: var(--text-3); }
.eas-body { flex: 1; min-width: 0; overflow-y: auto; padding: 8px; }
.eas-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(86px, 1fr)); gap: 8px; }
.eas-tile { display: flex; flex-direction: column; border-radius: 7px; background: var(--bg-2); border: 1px solid var(--line); cursor: pointer; user-select: none; overflow: hidden; min-width: 0; }
.eas-tile:hover { border-color: var(--line-2, var(--text-3)); } .eas-tile.on { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent); }
.eas-thumb { height: 62px; display: grid; place-items: center; background: var(--bg-3); color: var(--text-2); position: relative; }
.eas-thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
.eas-stripe { height: 3px; flex: none; }
.eas-name { font-size: 11.5px; padding: 4px 6px 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--text); }
.eas-sub { font-size: 10px; padding: 0 6px 5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--text-3); }
.eas-play { position: absolute; right: 4px; bottom: 4px; }
.eas-empty { color: var(--text-3); font-size: 12.5px; padding: 18px 8px; text-align: center; line-height: 1.5; }
.eas-group { font-size: 10.5px; font-weight: 700; letter-spacing: .04em; text-transform: uppercase; color: var(--text-3); margin: 10px 2px 6px; }
.eas-group:first-child { margin-top: 0; }
/* the file tree (Godot-style FileSystem dock) */
.eas[data-mode="list"] .eas-side { display: none; }
.eas[data-mode="list"] .eas-body { padding: 4px 4px 20px; }
.eas[data-mode="list"] .eas-head { padding: 4px 6px; }
.eas[data-mode="list"] .eas-search { max-width: none; }
.eas-row { display: flex; align-items: center; gap: 6px; height: 24px; padding: 0 6px; border-radius: 5px; font-size: 12px; color: var(--text-2); cursor: pointer; user-select: none; white-space: nowrap; }
.eas-row:hover { background: var(--bg-3); } .eas-row.on { background: color-mix(in srgb, var(--accent) 22%, transparent); color: var(--text); }
.eas-row .nm { overflow: hidden; text-overflow: ellipsis; min-width: 0; } .eas-row .sub { color: var(--text-3); font-size: 10.5px; margin-left: auto; padding-left: 8px; }
.eas-row.dir { color: var(--text); font-weight: 600; }
`;

/**
 * env: { showScript(r, scriptId), showBlocks(r) }
 * Returns { el, refresh(), setMode('grid'|'list'), get mode(), attachDrop(viewEl), items(), use(key), placeItem(key, point, hitId) }
 */
export function createAssetsPanel(ctx, E, env = {}) {
  injectCSS('engine-assets', CSS);
  const { project } = ctx;
  let folder = 'ready', mode = 'grid', query = '', selKey = null, current = new Map();
  const openDirs = new Set(['scenes', 'scripts', 'models', 'animations', 'sprites', 'tilesets', 'images', 'sounds']);
  const search = h('input.input.eas-search', { type: 'search', placeholder: 'Search assets', 'aria-label': 'Search assets', oninput: () => { query = search.value.trim().toLowerCase(); render(); } });
  search.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') { search.value = ''; query = ''; render(); search.blur(); } });
  const fileInput = h('input', { type: 'file', multiple: true, accept: MODEL_PICK_ACCEPT + ',.e3d,image/*,audio/*', style: 'display:none', onchange: async () => { await importFiles([...fileInput.files]); fileInput.value = ''; } });
  const importBtn = button({ icon: 'upload', label: 'Import', size: 'sm', variant: 'subtle', title: 'Add models (GLB, glTF, FBX, OBJ, STL), animations, images and sounds to this project (or drop files here)', onClick: () => fileInput.click() });
  const head = h('div.eas-head', importBtn, search, fileInput);
  const side = h('div.eas-side'); const body = h('div.eas-body');
  const el = h('div.eas', { dataset: { mode } }, head, h('div.eas-main', side, body));
  // Files dropped on the panel only go into the project (dropped on the scene they are placed too)
  el.addEventListener('dragover', (e) => { if (e.dataTransfer?.types?.includes('Files')) e.preventDefault(); });
  el.addEventListener('drop', async (e) => { const files = [...(e.dataTransfer?.files || [])]; if (!files.length) return; e.preventDefault(); e.stopPropagation(); await importFiles(files); });

  async function importFiles(files) {
    let n = 0, last = null;
    const scenes = files.filter((f) => /\.e3d$/i.test(f.name)); // scene files open as scenes (levels) of their own
    if (scenes.length) { for (const f of scenes) await E.openSceneFile(f); files = files.filter((f) => !scenes.includes(f)); if (!files.length) return; }
    if (files.some((f) => isModelFile(f) || /\.zip$/i.test(f.name))) { // models, with the pictures and side files picked with them (or in their zip)
      const r = await E.importModelFiles(files); for (const a of r.assets) { last = a; n++; } files = r.others;
    }
    for (const f of files) { const type = typeOf(f); if (!type || type === 'model') continue; const a = await project.assets.add(f, { type }); if (a) { last = a; n++; } }
    if (!n) { if (!files.some((f) => typeOf(f))) toast(`Enterprise Engine can import 3D models (${FORMATS_TEXT}), images and sounds.`, { kind: 'warn', ms: 6000 }); return; }
    folder = folderOf(last); openDirs.add(folder);
    toast(n === 1 ? `Imported “${last.name}”. Drag it into the scene to use it.` : `Imported ${n} files. Drag them into the scene to use them.`, { kind: 'ok' }); render();
  }

  /* ---------- What each folder holds ---------- */
  function readyItems() {
    const out = []; let group = 'Shapes';
    const walk = (list, grp) => {
      for (const it of list || []) {
        if (!it || it === '-' || typeof it !== 'object') continue;
        if (it.header) { group = it.header; continue; }
        if (/^(import|from media)/i.test(it.label || '')) continue;
        if (Array.isArray(it.submenu)) { walk(it.submenu, it.label); continue; }
        if (it.onClick && !it.disabled) out.push({ key: 'ready:' + (grp || group) + ':' + it.label, kind: 'ready', folder: 'ready', group: grp || group, name: it.label, icon: it.icon || 'box', run: it.onClick });
      }
    };
    walk(E.addMenu()); return out;
  }
  function allItems() {
    const out = []; const doc = E.doc;
    for (const d of E.scenes || []) out.push({ key: 'scene:' + d.id, kind: 'scene', folder: 'scenes', name: d.name || 'Scene', sub: d === doc ? 'Open now' : `${(d.objects || []).length} objects`, icon: 'clapperboard', thumb: d.thumb || null, open: () => E.openScene(d.id) });
    for (const r of doc?.objects || []) {
      for (const s of r.scripts || []) out.push({ key: `script:${r.id}:${s.id}`, kind: 'script', folder: 'scripts', name: s.name, sub: 'on ' + r.name, icon: 'file-code', open: () => env.showScript?.(r, s.id), obj: r.id });
      if (r.graph?.nodes?.length) out.push({ key: `blocks:${r.id}`, kind: 'blocks', folder: 'scripts', name: 'Blocks', sub: 'on ' + r.name, icon: 'blocks', open: () => env.showBlocks?.(r), obj: r.id });
    }
    for (const a of project.assets.list()) {
      const f = folderOf(a); if (!f) continue; const clips = a.meta?.clips || [];
      const sub = f === 'animations' ? (clips.length === 1 ? `${clips[0].duration} s` : `${clips.length} clips`) + ' · ' + sizeText(a.size)
        : (a.name.split('.').pop() || '').toUpperCase() + (a.type === 'model' && clips.length ? ` · ${clips.length} clip${clips.length === 1 ? '' : 's'}` : '') + ' · ' + sizeText(a.size);
      const extra = f === 'sprites' && a.meta?.sprite?.anims?.length ? `${a.meta.sprite.anims.length} animation${a.meta.sprite.anims.length === 1 ? '' : 's'} · ` : '';
      out.push({ key: 'asset:' + a.id, kind: a.type, folder: f, name: a.name, sub: extra + sub, icon: f === 'animations' || f === 'sprites' ? 'film' : f === 'tilesets' ? 'grid-2x2' : a.type === 'model' ? 'box' : a.type === 'image' ? 'image' : 'music', asset: a });
    }
    out.push(...readyItems());
    return out;
  }

  /* ---------- Using an item ---------- */
  function placeAt(r, p, onTop) {
    if (!r || !p) return;
    E.edit('Place ' + r.name, () => { r.position = [round(p.x), round((r.position?.[1] || 0) + (onTop ? p.y : 0)), round(p.z)]; }, { merge: true });
  }
  function addSound(a, target) {
    const name = a.name.replace(/\.\w+$/, '');
    let r = target ? E.rec(target) : E.selected;
    if (!r) r = E.addObject(newRecord('empty', { name: 'Music' }), { ground: false });
    E.edit('Add sound', () => { r.behaviors = [...(r.behaviors || []).filter((b) => !(b.type === 'music' && b.sound === name)), { type: 'music', sound: name, volume: 0.6, loop: true }]; });
    E.select(r.id); toast(`“${r.name}” plays ${name} when the game starts. Scripts can play it with audio.play("${name}").`, { ms: 4200 });
    return r;
  }
  async function use(it, { point = null, hit = null } = {}) {
    if (!it) return null;
    if (it.open) { it.open(); return null; }
    if (it.kind === 'ready') {
      const n = E.doc?.objects.length || 0; it.run(); const r = E.selected;
      if (point && r && (E.doc?.objects.length || 0) > n) placeAt(r, point, !!hit);
      return r;
    }
    const a = it.asset; if (!a) return null;
    if (a.meta?.animationOnly) return lendClips(a, hit ? E.rec(hit) : E.selected);
    if (a.type === 'model') { const r = E.addModel(a); if (point) placeAt(r, point, !!hit); return r; }
    if (a.type === 'image' && a.meta?.tileset) return addTileset(a);
    const flat = !!E.doc?.settings?.game2d?.on;
    if (a.type === 'image' && (a.meta?.sprite || (flat && !hit))) { // a sprite (in a 2D game, any picture becomes one)
      const made = await spriteFromAsset(a, project); const r = E.addObject(newRecord('sprite', { name: made.name, sprite: made.sprite, anims: made.anims, play: made.play }), { at: point && flat ? point : undefined });
      if (point && !flat) placeAt(r, point, !!hit); return r;
    }
    if (a.type === 'image') {
      const target = hit ? E.rec(hit) : point ? null : E.selected;
      if (target && (target.type === 'mesh' || target.type === 'model' || target.type === 'character')) { E.select(target.id); await E.applyTexture(a.id); return target; }
      const r = await E.addImagePlane(a); if (point && r) placeAt(r, point, !!hit); return r;
    }
    if (a.type === 'audio') { const r = addSound(a, hit); if (point && !hit && r && r.name === 'Music') placeAt(r, point, false); return r; }
    return null;
  }
  /** A tileset picture: a new tile map painting with it (or the selected map takes it). */
  async function addTileset(a) {
    const pic = await pictureOf(a.id, project).catch(() => null); if (!pic) { toast('That picture could not be read', { kind: 'error' }); return null; }
    const px = guessTilePixels(pic.width, pic.height); const grid = { image: a.id, cols: Math.max(1, Math.round(pic.width / px)), rows: Math.max(1, Math.round(pic.height / px)), px, ...(px <= 32 ? { filter: 'pixel' } : {}) };
    const sel = E.selected;
    if (sel?.type === 'tilemap') { E.edit('Change tileset', () => { sel.tilemap = { ...sel.tilemap, ...grid, solid: undefined }; }); toast(`“${sel.name}” now paints with ${a.name}.`); return sel; }
    return E.addTilemap({ name: a.name.replace(/\.\w+$/, ''), image: a.id, cols: grid.cols, rows: grid.rows, tilemap: { px, ...(grid.filter ? { filter: grid.filter } : {}) } });
  }
  /** An animation file dropped on (or used with) a model lends it its clips. */
  async function lendClips(a, target) {
    if (target?.type !== 'model') { toast(`“${a.name}” holds only animations: drop it on a model made for the same skeleton (or select the model first).`, { ms: 5500 }); return null; }
    E.select(target.id); await E.addClipFile(target, a); return target;
  }
  let previewAudio = null;
  async function preview(a, btn) {
    if (previewAudio && !previewAudio.paused) { previewAudio.pause(); previewAudio = null; btn?.classList.remove('active'); return; }
    const url = await project.assets.url(a.id); if (!url) return;
    previewAudio = new Audio(url); previewAudio.volume = 0.7; btn?.classList.add('active'); previewAudio.onended = () => btn?.classList.remove('active');
    previewAudio.play().catch(() => btn?.classList.remove('active'));
  }
  function menuFor(it) {
    const items = [];
    if (it.kind === 'scene') items.push({ label: 'Open scene', icon: 'folder-open', onClick: it.open });
    else if (it.kind === 'script' || it.kind === 'blocks') items.push({ label: it.kind === 'script' ? 'Open script' : 'Open blocks', icon: it.icon, onClick: it.open }, { label: 'Select the object', icon: 'mouse-pointer-2', onClick: () => E.select(it.obj) });
    else if (it.kind === 'ready') items.push({ label: 'Add to the scene', icon: 'plus', onClick: () => use(it) });
    else if (it.asset) {
      const a = it.asset;
      if (a.meta?.animationOnly) items.push({ label: E.selected?.type === 'model' ? `Add to “${E.selected.name}”` : 'Add to the selected model', icon: 'film', disabled: E.selected?.type !== 'model', onClick: () => lendClips(a, E.selected) });
      else if (a.type === 'model') items.push({ label: 'Add to the scene', icon: 'plus', onClick: () => use(it) });
      if (a.type === 'model' && !a.meta?.animationOnly && a.meta?.clips?.length && E.selected?.type === 'model' && E.selected.model?.assetId !== a.id) items.push({ label: `Lend its animations to “${E.selected.name}”`, icon: 'film', onClick: () => lendClips(a, E.selected) });
      if (a.type === 'image' && a.meta?.tileset) items.push({ label: 'New tile map with it', icon: 'grid-2x2', onClick: () => use(it) }, ...(E.selected?.type === 'tilemap' ? [{ label: `Use for “${E.selected.name}”`, icon: 'paintbrush', onClick: () => addTileset(a) }] : []));
      else if (a.type === 'image' && a.meta?.sprite) items.push({ label: 'Add to the scene', icon: 'plus', onClick: () => use(it) });
      else if (a.type === 'image') items.push({ label: 'Put on the selected object', icon: 'paintbrush', disabled: !E.selected, onClick: async () => { await E.applyTexture(a.id); } }, { label: 'Add as a picture', icon: 'image', onClick: async () => { await E.addImagePlane(a); } });
      if (a.type === 'audio') items.push({ label: 'Play on start (selected object)', icon: 'music', onClick: () => addSound(a) }, { label: 'Listen', icon: 'play', onClick: () => preview(a) }, { label: 'Copy the script line', icon: 'copy', onClick: () => { navigator.clipboard?.writeText(`audio.play("${a.name.replace(/\.\w+$/, '')}");`); toast('Copied'); } });
      items.push('-', { label: 'Rename…', icon: 'pencil', onClick: async () => { const n = await ask({ title: 'Rename', value: a.name }); if (n?.trim()) { project.assets.rename(a.id, n.trim()); render(); } } },
        { label: 'Delete from the project…', icon: 'trash-2', danger: true, onClick: async () => { const used = (E.doc?.objects || []).filter((r) => r.model?.assetId === a.id || r.material?.map === a.id || Object.values(r.material?.maps || {}).includes(a.id) || (r.clips?.extra || []).some((x) => x.assetId === a.id)).length; if (await confirmDialog({ title: `Delete “${a.name}”?`, message: used ? `${used} ${used === 1 ? 'object uses' : 'objects use'} it in this scene and will lose it.` : 'It is not used in this scene.', okLabel: 'Delete', danger: true })) { await project.assets.remove(a.id); render(); } } });
    }
    return items;
  }

  /* ---------- Drawing ---------- */
  function thumbFor(it) {
    const box = h('div.eas-thumb', icon(it.icon, 24));
    if (it.thumb) { const img = h('img', { alt: '', src: it.thumb, draggable: false }); box.replaceChildren(img); }
    else if (it.asset?.type === 'image') { const img = h('img', { alt: '', draggable: false }); const u = project.assets.urlSync(it.asset.id); if (u) { img.src = u; box.replaceChildren(img); } else project.assets.url(it.asset.id).then((url) => { if (url) { img.src = url; box.replaceChildren(img); } }); }
    if (it.asset?.type === 'audio') { const b = iconBtn('play', 'Listen', (e) => { e.stopPropagation(); preview(it.asset, b); }, { size: 'sm', cls: 'eas-play' }); box.append(b); }
    return box;
  }
  const colorOf = (it) => FOLDERS.find((f) => f.id === it.folder)?.color || 'var(--text-3)';
  function bind(node, it) {
    node.draggable = !!(it.kind === 'ready' || it.asset);
    node.addEventListener('click', () => { selKey = it.key; for (const x of body.querySelectorAll('.on')) x.classList.remove('on'); node.classList.add('on'); });
    node.addEventListener('dblclick', () => use(it));
    node.addEventListener('contextmenu', (e) => { selKey = it.key; contextMenu(e, menuFor(it)); });
    node.addEventListener('dragstart', (e) => { if (!node.draggable) return; e.dataTransfer.setData(ASSET_DND, it.key); e.dataTransfer.setData('text/plain', it.name); e.dataTransfer.effectAllowed = 'copy'; });
    if (it.key === selKey) node.classList.add('on');
    return node;
  }
  const tile = (it) => bind(h('div.eas-tile', { title: it.name + (it.sub ? ' — ' + it.sub : ''), dataset: { key: it.key } }, thumbFor(it), h('div.eas-stripe', { style: { background: colorOf(it) } }), h('div.eas-name', it.name), h('div.eas-sub', it.sub || it.group || '')), it);
  const row = (it, depth) => bind(h('div.eas-row', { style: { paddingLeft: 6 + depth * 14 + 'px' }, title: it.name + (it.sub ? ' — ' + it.sub : ''), dataset: { key: it.key } }, icon(it.icon, 14), h('span.nm', it.name), it.sub ? h('span.sub', it.sub) : null), it);
  const matches = (it) => !query || (it.name + ' ' + (it.sub || '') + ' ' + (it.group || '')).toLowerCase().includes(query);
  function emptyText(f) {
    return { scenes: 'No scenes yet.', scripts: 'No scripts in this scene yet. Select an object and give it a script or blocks.', models: 'No models yet. Import GLB, glTF, OBJ or STL files, or drop them here.', images: 'No images yet. Import pictures to use as textures, posters or sprites.', sounds: 'No sounds yet. Import music and sound effects (MP3, WAV, OGG).' }[f] || 'Nothing here yet.';
  }
  function render() {
    if (!el.isConnected && !pendingFirst) return; pendingFirst = false;
    const list = allItems(); current = new Map(list.map((it) => [it.key, it]));
    el.dataset.mode = mode; clear(body);
    if (mode === 'list') return renderTree(list);
    clear(side);
    for (const f of FOLDERS) {
      const n = list.filter((it) => it.folder === f.id).length;
      side.append(h('div', { class: 'eas-folder' + (f.id === folder && !query ? ' on' : ''), onclick: () => { folder = f.id; query = ''; search.value = ''; render(); } }, icon(f.icon, 14), h('span', f.label), h('span.n', String(n))));
    }
    if (query) {
      const found = list.filter(matches);
      if (!found.length) { body.append(h('div.eas-empty', `Nothing matches “${query}”.`)); return; }
      for (const f of FOLDERS) { const its = found.filter((it) => it.folder === f.id); if (its.length) body.append(h('div.eas-group', f.label), h('div.eas-grid', its.map(tile))); }
      return;
    }
    const its = list.filter((it) => it.folder === folder);
    if (!its.length) { body.append(h('div.eas-empty', emptyText(folder))); return; }
    if (folder === 'ready') { const groups = [...new Set(its.map((it) => it.group))]; for (const g of groups) body.append(h('div.eas-group', g), h('div.eas-grid', its.filter((it) => it.group === g).map(tile))); return; }
    body.append(h('div.eas-grid', its.map(tile)));
  }
  function renderTree(list) {
    body.append(h('div.eas-row.dir', icon('folder-open', 14), h('span.nm', 'res://')));
    for (const f of FOLDERS) {
      const its = list.filter((it) => it.folder === f.id && matches(it)); if (query && !its.length) continue;
      const open = query ? true : openDirs.has(f.id);
      body.append(h('div.eas-row.dir', { style: { paddingLeft: '20px' }, onclick: () => { if (openDirs.has(f.id)) openDirs.delete(f.id); else openDirs.add(f.id); render(); } }, icon(open ? 'chevron-down' : 'chevron-right', 13), icon(open ? 'folder-open' : 'folder', 14), h('span.nm', f.label.toLowerCase().replace(/[^a-z]+/g, '_')), h('span.sub', String(its.length))));
      if (open) for (const it of its) body.append(row(it, 3));
    }
  }
  let pendingFirst = true;
  const refresh = debounce(() => render(), 120);
  bus.on('assets:changed', refresh); bus.on('scene:changed', refresh); bus.on('project:open', refresh);

  /** Things dragged from the panel onto the scene are placed where they land. */
  function attachDrop(view) {
    view.addEventListener('dragover', (e) => { if (e.dataTransfer?.types?.includes(ASSET_DND)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
    view.addEventListener('drop', async (e) => {
      const key = e.dataTransfer?.getData(ASSET_DND); if (!key) return; e.preventDefault(); e.stopPropagation();
      const it = current.get(key) || allItems().find((x) => x.key === key); if (!it) return;
      const hit = E.vp.pick(e); const point = E.vp.groundPoint(e.clientX, e.clientY);
      await use(it, { point, hit });
    });
  }

  return {
    el, refresh: () => render(), attachDrop,
    get mode() { return mode; }, setMode(m) { mode = m === 'list' ? 'list' : 'grid'; render(); },
    setFolder(f) { if (FOLDERS.some((x) => x.id === f)) { folder = f; query = ''; search.value = ''; render(); } },
    focusSearch() { search.focus(); search.select(); },
    items: () => allItems(), use: (key, o) => use(current.get(key) || allItems().find((x) => x.key === key), o),
    importFiles,
  };
}
