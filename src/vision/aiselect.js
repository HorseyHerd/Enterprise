// AI Select: one tool, several AIs. Right-click the tool (or the canvas) to choose which AI selects.
// Shared by Enterprise Photo, Video and Effects.
import { settings } from '../core/settings.js';
import { ai } from '../ai/ai.js';
import { selectObject } from './segment.js';
import { resizeMask, feather } from './core.js';
import { SmartImage, fullMask, unionMasks, SMART_DOWNLOAD_MB } from './smartselect.js';
import { toast } from '../core/ui.js';

export const AI_SELECT_ENGINES = [
  { id: 'smart', name: 'Enterprise Smart Select', desc: `People, animals and objects, on this computer (${SMART_DOWNLOAD_MB} MB, first use)`, icon: 'sparkles' },
  { id: 'subject', name: 'Enterprise Subject', desc: 'Instant, runs on this computer', icon: 'scan-face' },
  { id: 'precise', name: 'Enterprise Precise', desc: 'Cleaner edges, a little slower', icon: 'focus' },
  { id: 'sam', name: 'Segment Anything', desc: 'Neural model on this computer (14 MB, first use)', icon: 'brain' },
  { id: 'portrait', name: 'Portrait matting', desc: 'People and hair, on this computer (26 MB, first use)', icon: 'user' },
];

export const currentEngine = () => settings.get('aiSelect.engine', 'smart');
export const setEngine = (id) => settings.set('aiSelect.engine', id);
export function engineLabel(id = currentEngine()) {
  const e = AI_SELECT_ENGINES.find((x) => x.id === id); if (e) return e.name;
  if (id.startsWith('vision:')) { const v = ai.engines('vision').find((x) => x.id === id.slice(7)); return 'Vision AI · ' + (v?.label || 'model'); }
  return 'Enterprise Smart Select';
}

/** Menu items for choosing the AI (used for right-click on the AI Select tool). */
export function engineMenu(onPick) {
  const cur = currentEngine();
  const items = [{ header: 'Choose the AI that selects' }];
  for (const e of AI_SELECT_ENGINES) items.push({ label: e.name, hint: e.desc, icon: e.icon, checked: cur === e.id, onClick: () => { setEngine(e.id); onPick?.(e.id); } });
  const vis = ai.engines('vision');
  items.push('-', { header: 'Vision AI (finds the object, then refines on this computer)' });
  if (vis.length) for (const v of vis.slice(0, 8)) items.push({ label: v.label, hint: v.providerName + (v.local ? ' · local' : ''), icon: v.local ? 'cpu' : 'cloud', checked: cur === 'vision:' + v.id, onClick: () => { setEngine('vision:' + v.id); onPick?.('vision:' + v.id); } });
  else items.push({ label: 'Add a vision model in Settings…', icon: 'key-round', onClick: () => import('../core/shell.js').then(({ shell }) => shell.openSettings('ai')) });
  return items;
}

/**
 * Run AI Select.
 * image: ImageData (full res); canvas: same pixels as a canvas (for neural models)
 * points: [{x, y, positive}] in image pixels; prompt: optional text ("the dog")
 * Returns Float32Array mask (0..1) at image size.
 */
export async function runAISelect({ edge = 'natural', ...opts }) {
  const m = await selectWith(opts, edge);
  return m && !m.edgeDone ? edgeStyle(m, opts.image.width, opts.image.height, edge) : m;
}
/**
 * How selection edges look (a preference the user can give): 'natural' leaves the AI's edges as they are,
 * 'sharp' makes the transition crisper, 'soft' feathers it a little.
 */
export function edgeStyle(mask, W, H, edge = 'natural') {
  if (!mask || edge === 'natural') return mask;
  if (edge === 'sharp') { const out = new Float32Array(mask.length); for (let i = 0; i < out.length; i++) out[i] = Math.min(1, Math.max(0, (mask[i] - 0.5) * 2.2 + 0.5)); return out; }
  return feather(mask, W, H, Math.max(1, Math.round(Math.max(W, H) / 600)));
}
async function selectWith({ engine = currentEngine(), image, canvas, points = [], box = null, prompt, onProgress, cacheKey }, edge) {
  const W = image.width, H = image.height;
  if (engine === 'smart') {
    try { const m = await smartSelect({ image, canvas, points, box, prompt, onProgress, cacheKey, edge }); if (m) m.edgeDone = true; return m; }
    catch (e) {
      if (!e.fallback) throw e;
      if (!smartWarned) { smartWarned = true; toast(e.message + ' Using Enterprise Subject for now.', { kind: 'warn', ms: 8000 }); }
      engine = 'subject';
    }
  }
  if (engine === 'subject' || engine === 'precise') {
    if (prompt && !points.length) return visionSelect({ image, canvas, prompt, onProgress });
    return (await selectObject(image, { points, mode: engine === 'precise' ? 'precise' : 'fast' })).mask;
  }
  if (engine === 'sam') {
    const { samSegment } = await import('../ai/ml.js');
    const pts = points.length ? points : [{ x: W / 2, y: H / 2, positive: true }];
    const work = scaledCanvas(canvas, 1024);
    const s = work.width / W;
    const r = await samSegment(work, pts.map((p) => ({ ...p, x: p.x * s, y: p.y * s })), { onProgress, cacheKey });
    return resizeMask(r.mask, r.width, r.height, W, H);
  }
  if (engine === 'portrait') {
    const { modnetMatte } = await import('../ai/ml.js');
    const work = scaledCanvas(canvas, 1024);
    const r = await modnetMatte(work, { onProgress });
    return resizeMask(r.mask, r.width, r.height, W, H);
  }
  if (engine.startsWith('vision:')) return visionSelect({ image, canvas, points, prompt, engineId: engine.slice(7), onProgress });
  return (await selectObject(image, { points })).mask;
}

/* ---------------- Enterprise Smart Select ---------------- */
let smartWarned = false;
const smartImages = new Map(); // cacheKey -> SmartImage (the last few pictures stay analyzed)
/** The analyzed picture for a canvas (shared by hover previews and clicks). Pass the same cacheKey while it is unchanged. */
export function smartImageFor(canvas, cacheKey) {
  let si = cacheKey ? smartImages.get(cacheKey) : null;
  if (si && !si.disposed) return si;
  si = new SmartImage(canvas);
  if (cacheKey) {
    smartImages.set(cacheKey, si);
    while (smartImages.size > 3) { const [k, old] = smartImages.entries().next().value; old.dispose(); smartImages.delete(k); }
  }
  return si;
}
/**
 * Smart Select on any picture (a video frame, a canvas…): the shape at a point or in a box (source pixels), or the
 * main subjects when neither is given. Resolves with {data 0..255, w, h, area} at analysis size, or null.
 * Errors that mean Smart Select can't run here (offline on first use…) carry fallback: true.
 */
export async function smartPick(source, { point = null, box = null, cacheKey = null, onProgress } = {}) {
  const si = smartImageFor(source, cacheKey);
  try { await si.analyze({ onProgress }); } catch (e) { throw Object.assign(new Error(e.message), { fallback: true }); }
  if (box) { const o = si.objectForBox(box); return o ? si.shapeOf(o) : si.segment({ box, prio: 5 }); }
  if (point) { const o = si.objectAt(point.x, point.y); return o ? pickedAt(si, o, point) : si.segment({ points: [{ x: point.x, y: point.y, positive: true }], prio: 5 }); }
  const subs = si.subjects(); if (!subs.length) return null;
  return unionMasks((await Promise.all(subs.map((o) => si.shapeOf(o)))).filter(Boolean));
}
/** The shape of the found one clicked, once told apart from those it overlaps (it may turn out to be one of them). */
async function pickedAt(si, o, p) {
  const m = await si.shapeOf(o);
  const now = si.objectAt(p.x, p.y);
  return now && now !== o ? (await si.shapeOf(now)) || m : m;
}
async function smartSelect({ image, canvas, points, box, prompt, onProgress, cacheKey, edge }) {
  const W = image.width, H = image.height;
  const si = smartImageFor(canvas, cacheKey);
  try { await si.analyze({ onProgress }); }
  catch (e) { throw Object.assign(new Error(e.message), { fallback: true }); }
  let m = null;
  if (box || points.length) {
    const pos = points.filter((p) => p.positive !== false);
    const o = !box && points.length === 1 && pos.length === 1 ? si.objectAt(pos[0].x, pos[0].y) : box && !points.length ? si.objectForBox(box) : null;
    onProgress?.(0.5, 'Selecting…');
    m = o ? (box ? await si.shapeOf(o) : await pickedAt(si, o, pos[0])) : await si.segment({ points, box });
  } else if (prompt) {
    const found = si.match(prompt);
    if (!found.length) {
      if (ai.engines('vision').length) return edgeStyle(await visionSelect({ image, canvas, prompt, onProgress }), W, H, edge);
      throw new Error(`Could not find "${prompt}" in the picture. Click it instead, or add a vision AI in Settings to select by description.`);
    }
    m = unionMasks((await Promise.all(found.map((o) => si.shapeOf(o)))).filter(Boolean));
  } else {
    const subj = si.subjects();
    if (!subj.length) return edgeStyle((await selectObject(image, { points: [] })).mask, W, H, edge); // no person, animal or object found: the classic subject finder
    m = unionMasks((await Promise.all(subj.map((o) => si.shapeOf(o)))).filter(Boolean));
  }
  if (!m || !m.area) throw new Error('Nothing was found there. Try clicking nearer the middle of it.');
  return fullMask(m, W, H, canvas, { edge });
}

function scaledCanvas(src, max) {
  const s = Math.min(1, max / Math.max(src.width, src.height));
  if (s === 1 && src instanceof HTMLCanvasElement) return src;
  const c = document.createElement('canvas'); c.width = Math.round(src.width * s); c.height = Math.round(src.height * s);
  c.getContext('2d').drawImage(src, 0, 0, c.width, c.height); return c;
}

/** The vision model finds a bounding box; Enterprise's graph cut then cuts out the exact shape. */
async function visionSelect({ image, canvas, points = [], prompt, engineId, onProgress }) {
  const W = image.width, H = image.height;
  // Resize within every model's image limits so returned pixel coordinates map back exactly.
  const s = Math.min(1, 1092 / Math.max(W, H));
  const c = document.createElement('canvas'); c.width = Math.round(W * s); c.height = Math.round(H * s);
  c.getContext('2d').drawImage(canvas, 0, 0, c.width, c.height);
  const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9));
  onProgress?.(0.3, 'Asking the vision AI…');
  const where = points.length ? `The user clicked at pixel (${Math.round(points[0].x * s)}, ${Math.round(points[0].y * s)}) on the object they want.` : '';
  const what = prompt ? `They want: "${prompt}".` : '';
  const ask = `This image is ${c.width}x${c.height} pixels. ${where} ${what}\nFind that single object and reply with JSON only: {"label": "short name", "box": [x_min, y_min, x_max, y_max]} using absolute pixel coordinates in this image.`;
  const engine = engineId ? ai.engines('vision').find((e) => e.id === engineId) : null;
  const txt = await ai.vision(blob, ask, { engine: engine || undefined, maxTokens: 300 });
  const m = txt.match(/\[\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*\]/);
  if (!m) throw new Error('The vision AI did not return a location. Try another engine or click closer to the object.');
  let [x0, y0, x1, y1] = m.slice(1, 5).map(Number).map((v) => v / s);
  x0 = Math.max(0, Math.min(W - 1, x0)); x1 = Math.max(x0 + 2, Math.min(W, x1)); y0 = Math.max(0, Math.min(H - 1, y0)); y1 = Math.max(y0 + 2, Math.min(H, y1));
  onProgress?.(0.7, 'Cutting out the shape…');
  const pad = 0.04; const bw = x1 - x0, bh = y1 - y0;
  const box = { x: Math.max(0, x0 - bw * pad), y: Math.max(0, y0 - bh * pad), w: Math.min(W, bw * (1 + 2 * pad)), h: Math.min(H, bh * (1 + 2 * pad)) };
  return (await selectObject(image, { box, points, mode: 'precise' })).mask;
}
