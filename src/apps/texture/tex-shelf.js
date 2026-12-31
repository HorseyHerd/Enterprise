// Enterprise Texture: the shelf of ready-made things to drop on the model (smart materials, materials, mask
// patterns, adjustments), each shown on a small ball made on this device the first time and kept for next time.
import * as THREE from 'three';
import { h, clear } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { tabs } from '../../core/ui.js';
import { TexGPU } from './tex-gpu.js';
import { Baker } from './tex-bake.js';
import { buildSample, prepareModel, bakeScales } from './tex-model.js';
import { setupEnvironment } from '../three/build.js';
import { MATERIALS, MATERIAL_GROUPS, GENERATORS, FILTERS, SMART_MATERIALS } from './tex-materials.js';
import { materialLayer, smartLayer, generator, makeMask, plainFill } from './tex-library.js';

const THUMBS_KEY = 'enterprise.texture.balls.v1';
const THUMB_VERSION = 4; // bump when materials change their look (4: balls drawn whole on 2x screens)
const readCache = () => { try { const o = JSON.parse(localStorage.getItem(THUMBS_KEY) || '{}'); return o.v === THUMB_VERSION ? o : { v: THUMB_VERSION, pics: {} }; } catch { return { v: THUMB_VERSION, pics: {} }; } };

/** Renders little material balls with the app's own graphics (one at a time, in the background). */
export class Thumbs {
  constructor(renderer) { this.r = renderer; this.cache = readCache(); this.queue = []; this.running = false; this.waiters = new Map(); this.failed = false; }
  pic(key) { return this.cache.pics[key] || null; }
  /** Asks for a picture: cb(url) runs now if it is ready, or once it is made. */
  want(key, layersFn, cb) {
    const have = this.pic(key); if (have) { cb(have); return; }
    if (this.failed) return;
    if (!this.waiters.has(key)) { this.waiters.set(key, []); this.queue.push({ key, layersFn }); }
    this.waiters.get(key).push(cb); this.pump();
  }
  async init() {
    if (this.ready) return this.ready;
    this.ready = (async () => {
      const model = prepareModel(buildSample('sphere')); this.model = model;
      this.gpu = new TexGPU(this.r); this.baker = new Baker(this.r); await this.baker.setModel(model);
      const st = {}; this.baker.rasterSet(model, 0, 256, st); st.box = { min: model.box.min.clone(), size: model.size.clone() };
      this.baker.begin(st, bakeScales(model, {}), 'draft');
      while (st.samples < st.target) { this.baker.step(st, { publish: false }); await new Promise((r) => requestAnimationFrame(r)); }
      this.baker.publish(st); st.acc.forEach((t) => t.dispose()); st.acc = null; this.st = st;
      const scene = new THREE.Scene(); const tm = this.r.toneMapping, te = this.r.toneMappingExposure, sh = this.r.shadowMap.enabled;
      this.env = setupEnvironment(scene, this.r, { env: 'studio', toneMapping: 'neutral', exposure: 1, shadows: false }, null);
      this.r.toneMapping = tm; this.r.toneMappingExposure = te; this.r.shadowMap.enabled = sh;
      scene.background = new THREE.Color('#2a2e36');
      this.mat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 1, metalness: 1, emissive: 0xffffff });
      const mesh = new THREE.Mesh(model.geometry, this.mat); scene.add(mesh); this.scene = scene;
      const c = model.box.getCenter(new THREE.Vector3()); const rad = model.diag / 2;
      this.cam = new THREE.PerspectiveCamera(28, 1, rad * 0.05, rad * 20); this.cam.position.set(c.x + rad * 1.2, c.y + rad * 1.05, c.z + rad * 3.55); this.cam.lookAt(c);
      this.rt = new THREE.WebGLRenderTarget(192, 192, { samples: 4, colorSpace: THREE.SRGBColorSpace });
    })();
    return this.ready;
  }
  async pump() {
    if (this.running) return; this.running = true;
    try {
      await this.init();
      while (this.queue.length) {
        const { key, layersFn } = this.queue.shift(); let url = null;
        try { url = this.render(layersFn()); } catch (err) { console.warn('Texture: material picture', key, err); }
        if (url) { this.cache.pics[key] = url; try { localStorage.setItem(THUMBS_KEY, JSON.stringify(this.cache)); } catch { /* storage full: keep in memory */ } }
        for (const cb of this.waiters.get(key) || []) if (url) cb(url);
        this.waiters.delete(key);
        await new Promise((r) => setTimeout(r, 16));
      }
    } catch (err) { console.warn('Texture: material pictures are off', err); this.failed = true; }
    finally { this.running = false; }
  }
  /** One ball with these layers (bottom first) on it, as a picture. */
  render(layers) {
    const st = this.st; const unit = 1;
    this.gpu.compose({ layers }, st, { paintOf: () => null, maskOf: () => null, imagesOf: () => ({}), unit, matScale: 1, uvWorld: this.model.diag * 0.9, depthK: 0.5 * st.size / 256, aoStrength: 1 });
    const [c, o, n, e] = st.finals.maps.textures;
    Object.assign(this.mat, { map: c, roughnessMap: o, metalnessMap: o, aoMap: o, normalMap: n, emissiveMap: e }); this.mat.needsUpdate = true;
    // the target's own viewport covers it: renderer.setViewport would be scaled by the screen's pixel density (a corner, zoomed, on 2x screens)
    const r = this.r; const prev = r.getRenderTarget(); r.setRenderTarget(this.rt); r.render(this.scene, this.cam); r.setRenderTarget(prev);
    const px = new Uint8Array(192 * 192 * 4); r.readRenderTargetPixels(this.rt, 0, 0, 192, 192, px);
    const big = document.createElement('canvas'); big.width = big.height = 192; const im = new ImageData(192, 192);
    for (let y = 0; y < 192; y++) im.data.set(px.subarray((191 - y) * 768, (192 - y) * 768), y * 768);
    big.getContext('2d').putImageData(im, 0, 0);
    const small = document.createElement('canvas'); small.width = small.height = 96; const x = small.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(big, 0, 0, 96, 96);
    return small.toDataURL('image/jpeg', 0.86);
  }
  dispose() { this.queue = []; this.gpu?.dispose(); this.baker?.dispose(); this.rt?.dispose(); this.env?.dispose?.(); this.mat?.dispose(); }
}

/* ============================== what the shelf holds ============================== */
const black = () => plainFill({ color: '#16181c', rough: 0.9, metal: 0 }, { name: 'Black' });
export const SHELF_TABS = [
  { value: 'smart', label: 'Smart materials', icon: 'sparkles' }, { value: 'materials', label: 'Materials', icon: 'swatch-book' },
  { value: 'masks', label: 'Mask patterns', icon: 'square-dashed' }, { value: 'filters', label: 'Adjustments', icon: 'sliders-horizontal' },
];
/** Every shelf entry: { id, tab, group, label, hint, key (picture), layers() (for the picture), make() (the layer to add) }. */
export function shelfItems() {
  const out = [];
  for (const s of SMART_MATERIALS) out.push({ id: s.id, tab: 'smart', label: s.label, hint: s.hint, key: 'smart:' + s.id, layers: () => [smartLayer(s.id)], make: () => smartLayer(s.id) });
  for (const g of MATERIAL_GROUPS) for (const m of MATERIALS.filter((x) => x.group === g)) out.push({ id: m.id, tab: 'materials', group: g, label: m.label, hint: m.hint || '', key: 'mat:' + m.id, layers: () => [materialLayer(m.id)], make: () => materialLayer(m.id) });
  for (const g of GENERATORS.filter((x) => x.id !== 'parts')) {
    out.push({ id: g.id, tab: 'masks', label: g.label, hint: g.hint, key: 'gen:' + g.id, gen: true,
      layers: () => [black(), plainFill({ color: '#f2f2f2', rough: 0.5 }, { mask: makeMask([generator(g.id, g.id === 'noise' ? { amount: 0.5 } : {})]) })],
      make: () => generator(g.id) });
  }
  for (const f of FILTERS) out.push({ id: f.id, tab: 'filters', label: f.label, hint: f.hint || '', icon: f.icon, filter: true });
  return out;
}

/** The shelf UI. o: { thumbs, onPick(item, e), onDragStart(item, e), tab } */
export function createShelf(o) {
  const items = shelfItems(); let tab = o.tab || 'smart'; let q = '';
  const body = h('div.tex-shelf-body');
  const search = h('input', { placeholder: 'Find…', spellcheck: false, 'aria-label': 'Find on the shelf' });
  search.addEventListener('input', () => { q = search.value.trim().toLowerCase(); render(); });
  search.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') { search.value = ''; q = ''; render(); search.blur(); } });
  const tabsEl = tabs({ items: SHELF_TABS, value: tab, onChange: (v) => { tab = v; render(); body.scrollTop = 0; } });
  const el = h('div.tex-shelf', { dataset: { drawer: 'bottom', drawerLabel: 'Materials', drawerIcon: 'swatch-book' } },
    h('div.tex-shelf-top', tabsEl, h('label.tex-shelf-search', icon('search', 14), search)), body);
  function card(it) {
    const ball = h('div', { class: 'tex-ball' + (it.filter ? ' square' : '') }, icon(it.icon || (it.tab === 'masks' ? 'square-dashed' : 'circle'), 22));
    const b = h('button.tex-item', { type: 'button', title: it.hint ? `${it.label}: ${it.hint}` : it.label, draggable: true }, ball, h('span', it.label));
    b.addEventListener('click', (e) => o.onPick?.(it, e));
    b.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/x-enterprise-texture', JSON.stringify({ tab: it.tab, id: it.id })); e.dataTransfer.effectAllowed = 'copy'; o.onDragStart?.(it, e); });
    if (it.layers && o.thumbs) o.thumbs.want(it.key, it.layers, (url) => { ball.replaceChildren(h('img', { src: url, alt: '' })); });
    return b;
  }
  function render() {
    clear(body); const grid = h('div.tex-shelf-grid');
    const list = items.filter((it) => (q ? (it.label + ' ' + (it.hint || '') + ' ' + (it.group || '')).toLowerCase().includes(q) : it.tab === tab));
    if (!list.length) { body.appendChild(h('div.tex-shelf-none', q ? 'Nothing on the shelf matches that.' : 'Nothing here yet.')); return; }
    let group = null;
    for (const it of list) {
      const g = q ? SHELF_TABS.find((t) => t.value === it.tab)?.label : it.group;
      if (g && g !== group) { group = g; grid.appendChild(h('div.tex-shelf-group', g)); }
      grid.appendChild(card(it));
    }
    body.appendChild(grid);
  }
  render();
  return { el, render, setTab: (t) => { tab = t; tabsEl.set(t); render(); }, items };
}
