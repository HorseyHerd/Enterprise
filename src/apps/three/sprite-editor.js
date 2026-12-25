// Enterprise Engine's 2D tools in the editor: the sprite Inspector (picture, sheet, frames, size, mirroring, layer,
// animations), bringing pictures in (a sheet sliced into frames, several pictures as the frames of one sprite,
// animated GIF and WebP), the sprite-sheet dialog, and the starter art.
import { h, injectCSS } from '../../core/dom.js';
import { button, iconBtn, select, num, field, toggle, slider, colorInput, textInput, modal, toast, dropdown } from '../../core/ui.js';
import { BUILTIN_ART, builtinCanvas, isBuiltin, builtinName, frameCount, parseFrames, formatFrames, showFrame } from './sprites.js';

injectCSS('sprite-editor', `
.spr-thumb { width: 56px; height: 56px; flex: none; border-radius: 6px; background: repeating-conic-gradient(#2a2f38 0 25%, #20242b 0 50%) 0 0 / 12px 12px; image-rendering: pixelated; border: 1px solid var(--line); }
.spr-pic { display: flex; gap: 10px; align-items: center; }
.spr-pic .small { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.spr-anim { display: grid; grid-template-columns: 28px minmax(0, 1.25fr) minmax(0, 1fr) 46px 28px 28px; gap: 3px; align-items: center; margin-bottom: 4px; }
.spr-anim input { min-width: 0; width: 100% !important; padding-left: 6px; padding-right: 4px; }
.spr-anim .num, .spr-anim .num input { min-width: 0; width: 100% !important; }
.spr-size { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) auto; gap: 8px; align-items: end; }
.spr-size input[type=number] { width: 100% !important; }
.spr-slice { display: grid; grid-template-columns: minmax(0, 1fr) 150px; gap: 14px; }
.spr-slice-view { position: relative; background: repeating-conic-gradient(#2a2f38 0 25%, #20242b 0 50%) 0 0 / 16px 16px; border-radius: 8px; overflow: auto; max-height: 52vh; display: flex; align-items: center; justify-content: center; padding: 8px; }
.spr-slice-view canvas { image-rendering: pixelated; max-width: 100%; }
.spr-slice-prev { width: 150px; height: 150px; border-radius: 8px; background: repeating-conic-gradient(#2a2f38 0 25%, #20242b 0 50%) 0 0 / 12px 12px; image-rendering: pixelated; }
@media (max-width: 640px) { .spr-slice { grid-template-columns: 1fr; } }
`);

/* ---------------- Reading pictures ---------------- */
const loadImg = (src) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('That picture could not be read.')); i.src = src; });
/** The picture of a sprite or tile map (an asset or starter art), ready to draw. */
export async function pictureOf(image, project) {
  if (isBuiltin(image)) return builtinCanvas(builtinName(image));
  const url = await project.assets.url(image); return url ? loadImg(url) : null;
}
const canvasOf = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
const pixelsOf = (img) => { const c = canvasOf(img.width, img.height); const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0); return g.getImageData(0, 0, img.width, img.height).data; };

/**
 * Finds the frames of a sprite sheet: the smallest even grid where each drawing sits in a cell of its own (frames are
 * usually separated by see-through gaps), or square frames side by side. Also counts the cells that hold a drawing.
 */
export function detectGrid(img) {
  const W = img.width, H = img.height; if (!W || !H) return { cols: 1, rows: 1, count: 1 };
  const px = pixelsOf(img); const colFull = new Uint8Array(W), rowFull = new Uint8Array(H); let anyClear = false;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { if (px[(y * W + x) * 4 + 3] > 10) { colFull[x] = 1; rowFull[y] = 1; } else anyClear = true; }
  const segs = (full) => { const out = []; let s = -1; for (let i = 0; i <= full.length; i++) { const f = i < full.length && full[i]; if (f && s < 0) s = i; if (!f && s >= 0) { out.push([s, i]); s = -1; } } return out; };
  const fit = (n, ss) => { if (ss.length < 2) return 1; for (let k = ss.length; k <= Math.min(128, n); k++) { if (n % k) continue; const c = n / k; if (ss.every(([a, b]) => Math.floor(a / c) === Math.floor((b - 1) / c))) return k; } return 1; };
  let cols = anyClear ? fit(W, segs(colFull)) : 1, rows = anyClear ? fit(H, segs(rowFull)) : 1;
  if (cols === 1 && rows === 1) { if (W > H && W % H === 0 && W / H <= 64) cols = W / H; else if (H > W && H % W === 0 && H / W <= 64) rows = H / W; }
  // Cells with nothing drawn at the end of the sheet are not frames.
  const cw = W / cols, ch = H / rows; let count = cols * rows;
  if (anyClear) while (count > 1) {
    const i = count - 1, cx = (i % cols) * cw, cy = Math.floor(i / cols) * ch; let used = false;
    for (let y = cy; y < cy + ch && !used; y++) for (let x = cx; x < cx + cw; x++) if (px[(y * W + x) * 4 + 3] > 10) { used = true; break; }
    if (used) break; count--;
  }
  return { cols, rows, count };
}

/** Lays frames out on one sheet (bottom-centred in equal cells, so feet stay on the ground). */
function packSheet(frames) {
  const fw = Math.max(...frames.map((f) => f.width)), fh = Math.max(...frames.map((f) => f.height)); const n = frames.length;
  const cols = n <= 8 ? n : Math.ceil(Math.sqrt(n)), rows = Math.ceil(n / cols);
  const c = canvasOf(fw * cols, fh * rows); const g = c.getContext('2d'); g.imageSmoothingEnabled = false;
  frames.forEach((f, i) => g.drawImage(f, (i % cols) * fw + Math.floor((fw - f.width) / 2), Math.floor(i / cols) * fh + (fh - f.height)));
  return { canvas: c, cols, rows, count: n, fw, fh };
}
const toBlob = (canvas) => new Promise((res) => canvas.toBlob(res, 'image/png'));
const natural = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
const titleCase = (s) => s.replace(/[_\-.]+/g, ' ').trim().replace(/\s+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
const baseOf = (n) => n.replace(/\.\w+$/, '').replace(/[\s_\-.]*\(?\d+\)?$/, '');
/** The name the pictures share: knight_run_1 and knight_idle_1 → Knight. */
function commonName(names) {
  const bases = names.map(baseOf); if (new Set(bases).size === 1) return titleCase(bases[0]);
  let pre = bases[0]; for (const b of bases) while (pre && !b.startsWith(pre)) pre = pre.slice(0, -1);
  return titleCase(pre.replace(/[^\s_\-.]*$/, ''));
}
/** Pictures named run_1, run_2, idle_1… make the animations Run and Idle. */
function animsFromNames(names, fps = 10) {
  const bases = names.map(baseOf);
  let pre = bases[0] || ''; for (const b of bases) while (pre && !b.startsWith(pre)) pre = pre.slice(0, -1);
  if (new Set(bases).size === 1) pre = ''; // one animation: keep its whole name
  else pre = pre.replace(/[^\s_\-.]*$/, ''); // cut only at a separator
  const groups = new Map(); bases.forEach((b, i) => { const k = titleCase(b.slice(pre.length)) || 'Animation'; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(i); });
  return [...groups].map(([name, frames]) => ({ name, frames, fps, loop: true }));
}
/** An animated GIF, WebP or PNG as frames (null if the browser cannot read animations or it has one frame). */
async function decodeAnimated(file) {
  if (typeof ImageDecoder === 'undefined' || !/gif|webp|png|apng/i.test(file.type)) return null;
  try {
    const dec = new ImageDecoder({ data: await file.arrayBuffer(), type: file.type }); await dec.tracks.ready;
    const n = dec.tracks.selectedTrack?.frameCount || 1; if (n < 2) { dec.close(); return null; }
    const frames = [], ms = [];
    for (let i = 0; i < Math.min(n, 256); i++) { const { image } = await dec.decode({ frameIndex: i }); frames.push(await createImageBitmap(image)); ms.push((image.duration || 100000) / 1000); image.close(); }
    dec.close(); const avg = ms.reduce((a, b) => a + b, 0) / ms.length; return { frames, fps: Math.round(Math.min(60, Math.max(1, 1000 / Math.max(10, avg))) * 10) / 10 };
  } catch { return null; }
}

/** How big a frame is in the world: pixels ÷ the scene's pixels per meter, kept to a sensible size. */
/** A sprite record's settings from a picture in the project: as it was imported (frames and animations), or the whole picture. */
export async function spriteFromAsset(a, project) {
  const m = a.meta?.sprite; const name = titleCase(a.name.replace(/\.\w+$/, '')) || 'Sprite';
  if (m && typeof m === 'object') { const { anims = [], play, ...sprite } = m; return { name, sprite: { image: a.id, ...sprite }, anims: anims.map((x) => ({ ...x, frames: [...(x.frames || [])] })), play }; }
  const pic = await pictureOf(a.id, project).catch(() => null); const w = pic?.width || 32, hh = pic?.height || 32;
  return { name, sprite: { image: a.id, cols: 1, rows: 1, size: sizeFor(w, hh), ...(Math.max(w, hh) <= 64 ? { filter: 'pixel' } : {}) }, anims: [] };
}
export function sizeFor(fw, fh, ppm) {
  ppm = ppm || (Math.max(fw, fh) <= 24 ? 16 : 32); let w = fw / ppm, hh = fh / ppm;
  const big = Math.max(w, hh); if (big > 3) { w = (w / big) * 2; hh = (hh / big) * 2; }
  return [Math.round(w * 1000) / 1000, Math.round(hh * 1000) / 1000];
}

/**
 * Pictures dropped into a 2D scene become sprites. One picture: a sprite sheet when its frames can be found, else a picture.
 * Several pictures of the same size: the frames of one sprite (animations from their names). An animated GIF or WebP: its frames.
 * Returns [{ name, sprite, anims, play }] ready for newRecord('sprite').
 */
export async function importSprites(files, { project, ppm } = {}) {
  const imgs = files.filter((f) => f.type.startsWith('image/')); const out = [];
  const add = async (blob, name, sheet, anims) => {
    const small = Math.max(sheet.fw, sheet.fh) <= 64;
    const sprite = { cols: sheet.cols, rows: sheet.rows, ...(sheet.count < sheet.cols * sheet.rows ? { count: sheet.count } : {}), size: sizeFor(sheet.fw, sheet.fh, ppm), ...(small ? { filter: 'pixel' } : {}) };
    const a = await project.assets.add(blob, { name, type: 'image', meta: { sprite: { ...sprite, anims, play: anims[0]?.name } } }); // the Assets panel makes the same sprite again from it
    out.push({ name: titleCase(name.replace(/\.\w+$/, '')) || 'Sprite', sprite: { image: a.id, ...sprite }, anims, play: anims[0]?.name });
  };
  const stills = [];
  for (const f of imgs) {
    const anim = await decodeAnimated(f);
    if (anim) { const s = packSheet(anim.frames); await add(await toBlob(s.canvas), f.name.replace(/\.\w+$/, '') + '.png', s, [{ name: 'Animation', frames: [...Array(s.count).keys()], fps: anim.fps, loop: true }]); continue; }
    stills.push({ f, img: await loadImg(URL.createObjectURL(f)) });
  }
  const sameSize = stills.length > 1 && stills.every((s) => s.img.width === stills[0].img.width && s.img.height === stills[0].img.height);
  if (sameSize) { // the frames of one sprite
    stills.sort((a, b) => natural(a.f.name, b.f.name)); const s = packSheet(stills.map((x) => x.img));
    const names = stills.map((x) => x.f.name); const base = commonName(names) || 'Sprite';
    await add(await toBlob(s.canvas), base + '.png', s, animsFromNames(names));
  } else for (const { f, img } of stills) {
    const g = detectGrid(img); const fw = img.width / g.cols, fh = img.height / g.rows;
    await add(f, f.name, { cols: g.cols, rows: g.rows, count: g.count, fw, fh }, g.count > 1 ? [{ name: 'Animation', frames: [...Array(g.count).keys()], fps: 8, loop: true }] : []);
  }
  for (const s of stills) URL.revokeObjectURL(s.img.src);
  return out;
}

/* ---------------- The sprite-sheet dialog ---------------- */
/** Slice a sheet into frames: the grid (found for you), how many cells are frames, and the animation playing as you set it. */
export async function sliceDialog(r, { project, edit }) {
  const img = await pictureOf(r.sprite?.image, project); if (!img) return toast('This sprite has no picture yet', { kind: 'warn' });
  const st = { cols: r.sprite.cols || 1, rows: r.sprite.rows || 1, count: frameCount(r.sprite), fps: r.anims?.[0]?.fps || 8 };
  const scale = Math.max(1, Math.min(12, Math.floor(Math.min(520 / img.width, 400 / img.height)))); const view = canvasOf(img.width * scale, img.height * scale);
  const prev = canvasOf(150, 150); prev.className = 'spr-slice-prev';
  const info = h('div.small.muted');
  const draw = () => {
    const g = view.getContext('2d'); g.imageSmoothingEnabled = false; g.clearRect(0, 0, view.width, view.height); g.drawImage(img, 0, 0, view.width, view.height);
    const cw = view.width / st.cols, ch = view.height / st.rows; g.lineWidth = 1;
    for (let i = 0; i < st.cols * st.rows; i++) { const x = (i % st.cols) * cw, y = Math.floor(i / st.cols) * ch; g.strokeStyle = i < st.count ? 'rgba(163,230,53,.9)' : 'rgba(255,255,255,.18)'; g.strokeRect(x + 0.5, y + 0.5, cw - 1, ch - 1); if (i < st.count) { g.fillStyle = 'rgba(0,0,0,.55)'; g.fillRect(x + 1, y + 1, 18, 13); g.fillStyle = '#fff'; g.font = '10px sans-serif'; g.fillText(String(i + 1), x + 3, y + 11); } }
    info.textContent = `${st.count} frame${st.count === 1 ? '' : 's'} of ${Math.round(img.width / st.cols)} × ${Math.round(img.height / st.rows)} pixels`;
  };
  let t0 = performance.now(), raf = 0;
  const play = () => { const g = prev.getContext('2d'); g.imageSmoothingEnabled = false; g.clearRect(0, 0, 150, 150); const fw = img.width / st.cols, fh = img.height / st.rows; const f = Math.floor(((performance.now() - t0) / 1000) * st.fps) % Math.max(1, st.count); const k = Math.min(150 / fw, 150 / fh); g.drawImage(img, (f % st.cols) * fw, Math.floor(f / st.cols) * fh, fw, fh, (150 - fw * k) / 2, (150 - fh * k) / 2, fw * k, fh * k); raf = requestAnimationFrame(play); };
  const colsIn = num({ value: st.cols, min: 1, max: 128, step: 1, width: 56, onChange: (v) => { st.cols = Math.max(1, v | 0); st.count = st.cols * st.rows; countIn.value = st.count; draw(); } });
  const rowsIn = num({ value: st.rows, min: 1, max: 128, step: 1, width: 56, onChange: (v) => { st.rows = Math.max(1, v | 0); st.count = st.cols * st.rows; countIn.value = st.count; draw(); } });
  const countIn = num({ value: st.count, min: 1, max: 16384, step: 1, width: 64, onChange: (v) => { st.count = Math.max(1, Math.min(st.cols * st.rows, v | 0)); draw(); } });
  const fpsIn = num({ value: st.fps, min: 1, max: 60, step: 1, width: 56, onChange: (v) => { st.fps = Math.max(1, v); } });
  const find = () => { const g = detectGrid(img); Object.assign(st, g); colsIn.value = g.cols; rowsIn.value = g.rows; countIn.value = g.count; draw(); };
  draw(); play();
  const m = modal({
    title: 'Slice the sprite sheet', icon: 'grid-3x3', width: 760, onClose: () => cancelAnimationFrame(raf),
    body: h('div.spr-slice', h('div.spr-slice-view', view), h('div.col', { style: 'gap:10px' },
      h('div.small.muted', 'Frames are counted left to right, top to bottom.'),
      field('Columns', colsIn), field('Rows', rowsIn), field('Frames', countIn), button({ icon: 'scan', label: 'Find the frames', size: 'sm', onClick: find }),
      h('div.small', 'Preview'), prev, field('Frames a second', fpsIn), info)),
    actions: [{ label: 'Cancel' }, { label: 'Use these frames', primary: true, onClick: () => {
      edit('Slice sprite sheet', () => {
        const all = [...Array(st.count).keys()]; const sp = { ...r.sprite, cols: st.cols, rows: st.rows }; if (st.count < st.cols * st.rows) sp.count = st.count; else delete sp.count;
        const fw = img.width / st.cols, fh = img.height / st.rows; const old = r.sprite.cols * r.sprite.rows === 1 ? null : r.sprite;
        if (!old) sp.size = sizeFor(fw, fh); // a picture turned into a sheet: one frame's size
        sp.frame = Math.min(sp.frame | 0, st.count - 1); r.sprite = sp;
        const clips = (r.anims || []).map((a) => ({ ...a, frames: a.frames.filter((f) => f < st.count) })).filter((a) => a.frames.length);
        r.anims = clips.length ? clips : st.count > 1 ? [{ name: 'Animation', frames: all, fps: st.fps, loop: true }] : [];
        if (r.anims.length === 1) r.anims[0].fps = st.fps;
        if (!r.anims.some((a) => a.name === r.play)) r.play = r.anims[0]?.name;
      });
    } }],
  });
  return m;
}

/* ---------------- The Inspector ---------------- */
const LAYERS = [{ value: '-10', label: 'Far background' }, { value: '-2', label: 'Background' }, { value: '0', label: 'Play layer (things touch)' }, { value: '2', label: 'Foreground' }];
/** A small picture of the frame a sprite shows. */
async function thumbInto(cv, sp, project) {
  const img = await pictureOf(sp.image, project).catch(() => null); const g = cv.getContext('2d'); g.clearRect(0, 0, cv.width, cv.height); if (!img) return;
  const cols = sp.cols || 1, rows = sp.rows || 1, fw = img.width / cols, fh = img.height / rows; const f = Math.min(sp.frame | 0, frameCount(sp) - 1);
  const k = Math.min(cv.width / fw, cv.height / fh); g.imageSmoothingEnabled = !(Math.max(fw, fh) <= 64);
  g.drawImage(img, (f % cols) * fw, Math.floor(f / cols) * fh, fw, fh, (cv.width - fw * k) / 2, (cv.height - fh * k) / 2, fw * k, fh * k);
}
/** Starter art and pictures already in the project, as menu items that set a sprite's picture. */
export function pictureMenu(project, onPick, { tilesets = false } = {}) {
  const pics = project.assets.list?.().filter((a) => a.type === 'image' && !a.internal) || [];
  return [
    { label: 'From my computer…', icon: 'upload', onClick: () => { const inp = h('input', { type: 'file', accept: 'image/*' }); inp.onchange = () => inp.files[0] && onPick({ file: inp.files[0] }); inp.click(); } },
    { header: 'Starter art' }, ...Object.entries(BUILTIN_ART).filter(([, a]) => !!a.tileset === tilesets).map(([k, a]) => ({ label: a.label, icon: a.tileset ? 'grid-2x2' : a.anims.length ? 'film' : 'image', onClick: () => onPick({ image: 'builtin:' + k, art: a }) })),
    ...(pics.length ? [{ header: 'In this project' }, ...pics.slice(-12).reverse().map((a) => ({ label: a.name, icon: 'image', onClick: () => onPick({ image: a.id }) }))] : []),
  ];
}

/** The sections a sprite shows in the Inspector. */
export function spriteSections(r, { edit, sec, project, vp, scene }) {
  const sp = r.sprite || {}; const n = frameCount(sp); const set = (o, label = 'Sprite', soft = false) => edit(label, () => { r.sprite = { ...r.sprite, ...o }; }, { merge: soft, soft });
  const thumb = canvasOf(112, 112); thumb.className = 'spr-thumb'; thumbInto(thumb, sp, project);
  const picName = isBuiltin(sp.image) ? BUILTIN_ART[builtinName(sp.image)]?.label || 'Starter art' : project.assets.get?.(sp.image)?.name || (sp.image ? 'Picture' : 'No picture');
  const usePicture = async ({ file, image, art }) => {
    if (file) { const [made] = await importSprites([file], { project, ppm: scene?.settings?.game2d?.ppm }); if (!made) return; edit('Change picture', () => { r.sprite = { ...r.sprite, ...made.sprite }; r.anims = made.anims; r.play = made.play; }); return; }
    edit('Change picture', () => {
      if (art) { r.sprite = { ...r.sprite, image, cols: art.cols, rows: art.rows, size: [...art.size], count: undefined, frame: 0 }; r.anims = art.anims.map((a) => ({ ...a, frames: [...a.frames] })); r.play = art.play; }
      else r.sprite = { ...r.sprite, image, frame: 0 };
    });
  };
  const sizeW = num({ value: sp.size?.[0] ?? 1, min: 0.01, max: 1000, step: 0.1, width: 60, onChange: (v) => { const k = lock.checked && sp.size?.[0] ? v / sp.size[0] : 0; set({ size: [v, k ? Math.round(sp.size[1] * k * 1000) / 1000 : sp.size?.[1] ?? 1] }, 'Sprite size'); } });
  const sizeH = num({ value: sp.size?.[1] ?? 1, min: 0.01, max: 1000, step: 0.1, width: 60, onChange: (v) => { const k = lock.checked && sp.size?.[1] ? v / sp.size[1] : 0; set({ size: [k ? Math.round(sp.size[0] * k * 1000) / 1000 : sp.size?.[0] ?? 1, v] }, 'Sprite size'); } });
  const lock = h('input', { type: 'checkbox', checked: true, title: 'Keep its shape' });
  const hb = Array.isArray(sp.hitbox) && sp.hitbox.length === 2 ? sp.hitbox : [1, 1];
  const setHb = (i, v) => { const next = [...hb]; next[i] = Math.min(100, Math.max(5, +v || 100)) / 100; set({ hitbox: next[0] >= 0.999 && next[1] >= 0.999 ? undefined : next }, 'Hitbox'); };
  const pixelSize = async () => { const img = await pictureOf(sp.image, project); if (!img) return; set({ size: sizeFor(img.width / (sp.cols || 1), img.height / (sp.rows || 1), scene?.settings?.game2d?.ppm) }, 'Sprite size'); };
  const main = sec('Sprite',
    h('div.spr-pic', thumb, h('div.col', { style: 'gap:6px;min-width:0' }, h('div.small', picName), h('div.row.wrap', { style: 'gap:4px' },
      button({ label: sp.image ? 'Change…' : 'Choose picture…', size: 'sm', icon: 'image', onClick: (e) => dropdown(e.currentTarget, pictureMenu(project, usePicture), { minWidth: 220 }) }),
      sp.image ? button({ label: 'Slice…', size: 'sm', icon: 'grid-3x3', title: 'Split a sprite sheet into frames', onClick: () => sliceDialog(r, { project, edit }) }) : null))),
    h('div.se-grid2', field('Columns', num({ value: sp.cols || 1, min: 1, max: 128, step: 1, width: 56, onChange: (v) => set({ cols: Math.max(1, v | 0), count: undefined }, 'Sheet') })), field('Rows', num({ value: sp.rows || 1, min: 1, max: 128, step: 1, width: 56, onChange: (v) => set({ rows: Math.max(1, v | 0), count: undefined }, 'Sheet') }))),
    n > 1 ? slider({ label: 'Frame shown', min: 1, max: n, step: 1, value: (sp.frame | 0) + 1, onInput: (v) => { const o = vp.objects.get(r.id); o?.userData.sprite?.setFrame(v - 1); vp.request(); }, onChange: (v) => set({ frame: v - 1 }, 'Frame') }).el : null,
    h('div.spr-size', field('Width (m)', sizeW, { inline: false }), field('Height (m)', sizeH, { inline: false }), h('label.row.small', { title: 'Keep its shape', style: 'padding-bottom:6px' }, lock, 'Keep shape')),
    h('div.row', button({ label: 'Size from pixels', size: 'sm', variant: 'ghost', icon: 'ruler', title: 'As big as its pixels at the scene’s pixels per meter', onClick: pixelSize })),
    h('div.se-grid2', field('Hitbox width %', num({ value: Math.round(hb[0] * 100), min: 5, max: 100, step: 5, width: 56, onChange: (v) => setHb(0, v) }), { hint: 'How much of the picture touches things (in the middle)' }), field('Hitbox height %', num({ value: Math.round(hb[1] * 100), min: 5, max: 100, step: 5, width: 56, onChange: (v) => setHb(1, v) }), { hint: 'From its feet up' })),
    h('div.row.wrap', { style: 'gap:14px' }, h('label.row.small', toggle({ value: !!sp.flipX, onChange: (v) => set({ flipX: v || undefined }, 'Mirror') }), 'Mirror'), h('label.row.small', toggle({ value: !!sp.flipY, onChange: (v) => set({ flipY: v || undefined }, 'Upside down') }), 'Upside down')),
    field('Drawn facing', select({ options: [{ value: 'right', label: 'Right' }, { value: 'left', label: 'Left' }], value: sp.faces === 'left' ? 'left' : 'right', title: 'Which way the picture looks: games turn it to face the way it moves', onChange: (v) => set({ faces: v === 'left' ? 'left' : undefined }, 'Facing') })),
    h('div.row', { style: 'gap:8px;align-items:end' }, field('Tint', colorInput({ value: sp.color || '#ffffff', onInput: (v) => set({ color: v }, 'Tint', true) })), h('div.grow', slider({ label: 'Opacity', min: 0, max: 1, step: 0.05, value: sp.opacity ?? 1, onChange: (v) => set({ opacity: v }, 'Opacity') }).el)),
    field('Pixels', select({ options: [{ value: 'auto', label: 'As the scene (Pixel art setting)' }, { value: 'pixel', label: 'Sharp (pixel art)' }, { value: 'smooth', label: 'Smooth' }], value: sp.filter || 'auto', onChange: (v) => set({ filter: v === 'auto' ? undefined : v }, 'Pixels') })),
    h('label.row.small', toggle({ value: !!sp.lit, onChange: (v) => set({ lit: v || undefined }, 'Lit') }), 'Lit by the scene’s lights (and shadows)'));

  const z = r.position?.[2] || 0; const layerVal = LAYERS.find((l) => +l.value === z)?.value || 'custom';
  const layer = sec('Layer',
    field('Layer', select({ options: [...LAYERS, ...(layerVal === 'custom' ? [{ value: 'custom', label: `Depth ${z}` }] : [])], value: layerVal, title: 'Things on the same layer touch; scenery behind or in front does not', onChange: (v) => v !== 'custom' && edit('Layer', () => { r.position = [r.position[0], r.position[1], +v]; if (+v !== 0 && (r.physics?.body || 'auto') === 'auto') r.physics = { ...(r.physics || {}), body: 'none' }; }) })),
    h('div.row', button({ label: 'Bring forward', icon: 'arrow-up', size: 'sm', variant: 'ghost', onClick: () => edit('Bring forward', () => { r.position = [r.position[0], r.position[1], Math.round(((r.position[2] || 0) + 0.01) * 1000) / 1000]; }) }), button({ label: 'Send backward', icon: 'arrow-down', size: 'sm', variant: 'ghost', onClick: () => edit('Send backward', () => { r.position = [r.position[0], r.position[1], Math.round(((r.position[2] || 0) - 0.01) * 1000) / 1000]; }) })),
    h('label.row.small', toggle({ value: sp.parallax != null, onChange: (v) => set({ parallax: v ? 0.5 : undefined }, 'Drifts with the view') }), 'Far away: drifts slower than the world (parallax)'),
    sp.parallax != null ? slider({ label: 'How far', min: 0, max: 1, step: 0.05, value: 1 - sp.parallax, format: (v) => (v <= 0 ? 'with the world' : v >= 1 ? 'stays on screen' : Math.round(v * 100) + '%'), onChange: (v) => set({ parallax: Math.round((1 - v) * 100) / 100 }, 'Parallax') }).el : null,
    n === 1 ? h('div.se-grid2', field('Repeat across', num({ value: sp.repeat?.[0] || 1, min: 1, max: 200, step: 1, width: 56, onChange: (v) => set({ repeat: v > 1 || (sp.repeat?.[1] || 1) > 1 ? [v, sp.repeat?.[1] || 1] : undefined }, 'Repeat') })), field('Repeat up', num({ value: sp.repeat?.[1] || 1, min: 1, max: 200, step: 1, width: 56, onChange: (v) => set({ repeat: v > 1 || (sp.repeat?.[0] || 1) > 1 ? [sp.repeat?.[0] || 1, v] : undefined }, 'Repeat') }))) : null,
    n === 1 && sp.parallax != null && (sp.repeat?.[0] || 1) > 1 ? h('label.row.small', toggle({ value: sp.endless !== false, onChange: (v) => set({ endless: v ? undefined : false }, 'Never ends') }), 'Never ends: keeps repeating sideways as the camera moves') : null);

  const anims = r.anims || []; const playing = vp.clipPrev?.id === r.id ? vp.clipPrev.name : null;
  const setAnim = (i, o, label = 'Animation', soft = false) => edit(label, () => { r.anims = anims.map((a, k) => (k === i ? { ...a, ...o } : a)); if (o.name && r.play === anims[i].name) r.play = o.name; }, { merge: soft, soft });
  const rows = anims.map((a, i) => h('div.spr-anim',
    iconBtn(playing === a.name ? 'square' : 'play', playing === a.name ? 'Stop' : 'Play in the view', () => { if (playing === a.name) vp.stopClip(); else vp.previewClip(r.id, a.name); }, { size: 'sm', active: playing === a.name }),
    textInput({ value: a.name, onChange: (v) => v.trim() && setAnim(i, { name: v.trim() }, 'Rename animation', true) }),
    textInput({ value: formatFrames(a.frames), placeholder: '1-4', title: 'Frames, counting from 1: "1-4" or "1, 2, 5"', onChange: (v) => { const f = parseFrames(v, n); if (f.length) setAnim(i, { frames: f }, 'Animation frames', true); } }),
    num({ value: a.fps || 8, min: 0.5, max: 60, step: 1, width: 48, title: 'Frames a second', onChange: (v) => setAnim(i, { fps: v }, 'Animation speed', true) }),
    iconBtn(a.loop === false ? 'arrow-right' : 'repeat', a.loop === false ? 'Plays once (click to loop)' : 'Loops (click to play once)', () => setAnim(i, { loop: a.loop === false }), { size: 'sm' }),
    iconBtn('x', 'Delete animation', () => edit('Delete animation', () => { r.anims = anims.filter((_, k) => k !== i); if (r.play === a.name) r.play = r.anims[0]?.name; }), { size: 'sm' })));
  const hasAnimator = (r.behaviors || []).some((b) => b.type === 'animator');
  const animSec = sec('Animations',
    anims.length ? h('div.small.dim', 'Name · frames · frames a second') : h('div.small.muted', n > 1 ? 'Make animations from the frames of the sheet.' : 'A sheet with several frames can be animated (Slice… splits a sheet into frames).'),
    ...rows,
    h('div.row.wrap', { style: 'gap:4px' }, button({ label: 'Add animation', icon: 'plus', size: 'sm', disabled: n < 2 && !anims.length, onClick: () => { const used = new Set(anims.flatMap((a) => a.frames)); const free = [...Array(n).keys()].filter((f) => !used.has(f)); const names = ['Idle', 'Run', 'Jump', 'Fall', 'Walk', 'Attack', 'Hurt']; const name = names.find((x) => !anims.some((a) => a.name === x)) || `Animation ${anims.length + 1}`; edit('Add animation', () => { r.anims = [...anims, { name, frames: free.length ? free : [...Array(n).keys()], fps: 8, loop: true }]; if (!r.play) r.play = name; }); } })),
    anims.length ? field('Plays when the game starts', select({ options: [{ value: 'none', label: 'None' }, ...anims.map((a) => ({ value: a.name, label: a.name }))], value: r.play === 'none' ? 'none' : anims.some((a) => a.name === r.play) ? r.play : anims[0].name, onChange: (v) => edit('Starting animation', () => { r.play = v; }) })) : null,
    anims.length > 1 && !hasAnimator ? h('div.row', button({ label: 'Animate as it moves', icon: 'footprints', size: 'sm', title: 'Idle, Run, Jump and Fall switch by themselves as it moves, and it faces the way it goes', onClick: () => edit('Animate as it moves', () => { r.behaviors = [...(r.behaviors || []), { type: 'animator' }]; }) })) : null);
  return [main, layer, animSec];
}

/** Starter art for the Add menu (sprites ready to use, animations included). */
export function starterItems(add) {
  return Object.entries(BUILTIN_ART).filter(([, a]) => !a.tileset).map(([k, a]) => ({ label: a.label, icon: a.anims.length ? 'film' : 'image', onClick: () => add(k) }));
}
export { showFrame };
