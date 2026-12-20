// Playback engine: turns the sequence into composited frames and mixed audio.
import { Compositor } from './compositor.js';
import { makeCanvas, loadImage, hexToRgb } from '../../core/dom.js';
import { evalProp } from './sequence.js';

export class Engine {
  constructor(canvas, seqCtx, project) {
    this.seqCtx = seqCtx; this.project = project; this.canvas = canvas;
    this.media = new Map();   // clipId -> {el, kind, src, gain, node}
    this.images = new Map();  // assetId -> ImageBitmap
    this.textCanvases = new Map(); this.particles = new Map(); this.masks = new Map();
    this.playing = false; this.time = 0; this.rate = 1; this.loop = false; this.quality = 0.5;
    this.comp = new Compositor(canvas, 960, 540);
    this.audio = null; this.listeners = new Set();
    this.applySize();
  }
  get seq() { return this.seqCtx.seq; }
  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit(ev) { for (const f of this.listeners) f(ev); }
  applySize(quality = this.quality) {
    this.quality = quality; const s = this.seq;
    this.comp.setSize(s.w * quality, s.h * quality, s.w, s.h);
  }
  ensureAudio() {
    if (this.audio) return this.audio;
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const master = ctx.createGain(); master.connect(ctx.destination);
    this.audio = { ctx, master, recordDest: null };
    return this.audio;
  }

  /* ---------- Media management ---------- */
  async mediaFor(clip) {
    let m = this.media.get(clip.id);
    if (m && m.assetId === clip.assetId) return m;
    if (m) this.dropMedia(clip.id);
    const url = await this.project.assets.url(clip.assetId); if (!url) return null;
    const el = document.createElement(clip.type === 'audio' ? 'audio' : 'video');
    el.src = url; el.preload = 'auto'; el.crossOrigin = 'anonymous'; el.playsInline = true; el.muted = false;
    m = { el, assetId: clip.assetId, kind: clip.type, ready: false };
    el.addEventListener('loadeddata', () => { m.ready = true; this.requestRender(); });
    el.addEventListener('seeked', () => this.requestRender());
    try {
      const a = this.ensureAudio(); m.node = a.ctx.createMediaElementSource(el); m.gain = a.ctx.createGain(); m.node.connect(m.gain); m.gain.connect(a.master);
    } catch { /* audio routing unavailable */ }
    this.media.set(clip.id, m);
    return m;
  }
  dropMedia(id) { const m = this.media.get(id); if (!m) return; try { m.el.pause(); m.node?.disconnect(); m.gain?.disconnect(); } catch { } m.el.removeAttribute('src'); m.el.load(); this.media.delete(id); }
  async imageFor(assetId) {
    if (this.images.has(assetId)) return this.images.get(assetId);
    const b = await this.project.assets.blob(assetId); if (!b) return null;
    const bmp = await createImageBitmap(b); this.images.set(assetId, bmp); return bmp;
  }
  async maskFor(clip) {
    const mk = clip.mask; if (!mk?.assetId) return null;
    let rec = this.masks.get(mk.assetId);
    if (!rec) {
      rec = { loading: true }; this.masks.set(mk.assetId, rec);
      const b = await this.project.assets.blob(mk.assetId); if (!b) return null;
      const img = await createImageBitmap(b, { imageOrientation: 'none' });
      const gl = this.comp.gl; const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      Object.assign(rec, { loading: false, tex, aw: img.width, ah: img.height }); this.requestRender();
    }
    if (rec.loading) return null;
    return rec;
  }
  forgetMask(assetId) { const r = this.masks.get(assetId); if (r?.tex) this.comp.gl.deleteTexture(r.tex); this.masks.delete(assetId); }

  /* ---------- Frame building ---------- */
  activeClips(t) {
    const s = this.seq; const out = [];
    for (const track of s.tracks) {
      if (track.hidden || track.kind === 'audio') continue;
      const clips = s.clips.filter((c) => c.track === track.id).sort((a, b) => a.start - b.start);
      for (let i = 0; i < clips.length; i++) {
        const c = clips[i];
        if (t >= c.start && t < c.start + c.dur) {
          const tin = c.transitionIn; const prev = clips[i - 1];
          if (tin && tin.type !== 'none' && t < c.start + tin.dur && prev && Math.abs(prev.start + prev.dur - c.start) < 0.05) out.push({ clip: prev, track, hold: true, local: prev.dur - 0.001 + 0 * (t - c.start) });
          out.push({ clip: c, track, local: t - c.start, transP: tin && tin.type !== 'none' && t < c.start + tin.dur ? (t - c.start) / tin.dur : null });
        }
      }
    }
    return out;
  }
  async buildLayers(t, { forExport = false } = {}) {
    const layers = [];
    for (const a of this.activeClips(t)) {
      const c = a.clip; const local = a.local;
      const tr = {
        x: evalProp(c, 'transform.x', local, c.transform?.x || 0), y: evalProp(c, 'transform.y', local, c.transform?.y || 0),
        scale: evalProp(c, 'transform.scale', local, c.transform?.scale ?? 1), rotation: evalProp(c, 'transform.rotation', local, c.transform?.rotation || 0),
        opacity: evalProp(c, 'transform.opacity', local, c.transform?.opacity ?? 1), flipH: !!c.transform?.flipH,
      };
      // Text/clip intro & outro animations
      if (c.anim?.in && c.anim.in !== 'none') applyAnim(tr, c.anim.in, Math.min(1, local / (c.anim.inDur || 0.6)), this.seq);
      if (c.anim?.out && c.anim.out !== 'none') applyAnim(tr, c.anim.out, Math.min(1, (c.dur - local) / (c.anim.outDur || 0.5)), this.seq);
      const L = { key: c.id, transform: tr, fit: c.fit || 'contain', crop: c.crop, blend: c.blend || 'normal', grade: c.color || null, effects: (c.effects || []).map((e) => ({ id: e.type, enabled: e.enabled, params: resolveParams(c, e, local) })) };
      if (a.transP != null) {
        const ty = c.transitionIn.type; L.transition = { type: ty, p: easeInOut(a.transP) };
        if (ty.startsWith('slide')) { const d = { slide: [1, 0], 'slide-left': [1, 0], 'slide-right': [-1, 0], 'slide-up': [0, 1] }[ty] || [1, 0]; L.transform.x += d[0] * this.seq.w * (1 - L.transition.p); L.transform.y += d[1] * this.seq.h * (1 - L.transition.p); L.transition.type = 'none'; }
        if (ty === 'zoom') L.transform.scale *= 1.25 - 0.25 * L.transition.p;
      }
      if (c.type === 'video') {
        const m = await this.mediaFor(c); if (!m) continue;
        const el = m.el; if (!el.videoWidth) { continue; }
        Object.assign(L, { source: el, sw: el.videoWidth, sh: el.videoHeight, dynamic: true });
      } else if (c.type === 'image') {
        const bmp = await this.imageFor(c.assetId); if (!bmp) continue;
        Object.assign(L, { source: bmp, sw: bmp.width, sh: bmp.height });
      } else if (c.type === 'text') {
        const cv = this.textCanvas(c, local); Object.assign(L, { source: cv, sw: cv.width, sh: cv.height, fit: 'none' });
      } else if (c.type === 'color') {
        const cv = this.colorCanvas(c); Object.assign(L, { source: cv, sw: this.seq.w, sh: this.seq.h, fit: 'fill' });
      } else if (c.type === 'particles') {
        const cv = this.particleCanvas(c, local); Object.assign(L, { source: cv, sw: this.seq.w, sh: this.seq.h, fit: 'fill', dynamic: true });
      } else if (c.type === 'adjustment') {
        continue; // adjustment layers are applied below as a full-frame pass
      }
      if (c.mask?.assetId) {
        const mk = await this.maskFor(c);
        if (mk) {
          const meta = c.mask; const srcT = (c.in || 0) + local * (c.speed || 1);
          let idx = Math.round((srcT - meta.start) * meta.fps); idx = Math.max(0, Math.min(meta.count - 1, idx));
          const col = idx % meta.cols, row = Math.floor(idx / meta.cols);
          L.mask = { tex: mk.tex, cell: [col * meta.fw / mk.aw, row * meta.fh / mk.ah, meta.fw / mk.aw, meta.fh / mk.ah] };
          // Mask atlas rows are stored top-down; flip the cell vertically within itself
          L.mask.cell = [L.mask.cell[0], L.mask.cell[1] + L.mask.cell[3], L.mask.cell[2], -L.mask.cell[3]];
        }
      }
      layers.push(L);
    }
    return layers;
  }

  textCanvas(c, local) {
    const t = c.text || {}; const s = this.seq;
    const key = JSON.stringify(t) + '|' + (t.anim === 'typewriter' ? Math.floor(local * 30) : '');
    let rec = this.textCanvases.get(c.id);
    if (rec && rec.key === key) return rec.canvas;
    const cv = rec?.canvas || makeCanvas(s.w, s.h); if (cv.width !== s.w || cv.height !== s.h) { cv.width = s.w; cv.height = s.h; }
    drawText(cv, t, local, s);
    cv._version = (cv._version || 0) + 1;
    this.textCanvases.set(c.id, { key, canvas: cv });
    return cv;
  }
  colorCanvas(c) {
    let rec = this.textCanvases.get(c.id); const key = JSON.stringify(c.fill || {});
    if (rec && rec.key === key) return rec.canvas;
    const cv = rec?.canvas || makeCanvas(64, 64); const x = cv.getContext('2d'); const f = c.fill || { type: 'solid', color: '#000000' };
    if (f.type === 'gradient') { const g = x.createLinearGradient(0, 0, 0, 64); g.addColorStop(0, f.from || '#1b2a4a'); g.addColorStop(1, f.to || '#0a0f1a'); x.fillStyle = g; } else x.fillStyle = f.color || '#000';
    x.fillRect(0, 0, 64, 64); cv._version = (cv._version || 0) + 1; this.textCanvases.set(c.id, { key, canvas: cv }); return cv;
  }
  particleCanvas(c, local) {
    const s = this.seq; let P = this.particles.get(c.id);
    const cfg = c.particles || { kind: 'snow', amount: 60, speed: 50, size: 50, color: '#ffffff' };
    if (!P || P.kind !== cfg.kind) { P = new ParticleSystem(cfg, s.w, s.h); this.particles.set(c.id, P); }
    P.cfg = cfg; P.renderAt(local); P.canvas._version = (P.canvas._version || 0) + 1;
    return P.canvas;
  }

  async renderFrame(t = this.time, opts) {
    const layers = await this.buildLayers(t, opts);
    // adjustment clips grade everything beneath them
    const adj = this.seq.clips.filter((c) => c.type === 'adjustment' && t >= c.start && t < c.start + c.dur && !this.seq.tracks.find((tr) => tr.id === c.track)?.hidden);
    this.comp.render(t, layers, { background: hexToRgb(this.seq.background || '#000000').map((v) => v / 255) });
    if (adj.length) {
      // re-render with the adjustment grade applied as a final full-frame layer
      for (const a of adj) {
        const snapshot = this.comp.canvas;
        this.comp.render(t, [{ key: 'adj', source: snapshot, sw: this.seq.w, sh: this.seq.h, fit: 'fill', dynamic: true, grade: a.color, effects: (a.effects || []).map((e) => ({ id: e.type, enabled: e.enabled, params: resolveParams(a, e, t - a.start) })), transform: { opacity: 1 } }]);
      }
    }
    this.emit({ type: 'frame', t });
  }

  /* ---------- Seeking & playback ---------- */
  requestRender() { if (this.playing || this._pending) return; this._pending = requestAnimationFrame(() => { this._pending = null; this.renderFrame(this.time); }); }
  async seek(t, { exact = true } = {}) {
    this.time = Math.max(0, Math.min(t, this.duration()));
    const waits = [];
    for (const a of this.activeClips(this.time)) {
      const c = a.clip; if (c.type !== 'video') continue;
      const m = await this.mediaFor(c); if (!m) continue;
      const target = (c.in || 0) + a.local * (c.speed || 1);
      if (Math.abs(m.el.currentTime - target) > 0.02) {
        m.el.currentTime = Math.min(target, (m.el.duration || 1e9) - 0.01);
        if (exact) waits.push(new Promise((res) => { const done = () => { m.el.removeEventListener('seeked', done); res(); }; m.el.addEventListener('seeked', done); setTimeout(done, 600); }));
      }
    }
    if (waits.length) await Promise.all(waits);
    await this.renderFrame(this.time);
    this.emit({ type: 'time', t: this.time });
  }
  duration() { return Math.max(0, ...this.seq.clips.map((c) => c.start + c.dur)); }

  async play() {
    if (this.playing) return; const a = this.ensureAudio(); if (a.ctx.state === 'suspended') await a.ctx.resume();
    if (this.time >= this.duration() - 0.02) this.time = 0;
    this.playing = true; this.t0 = performance.now(); this.start0 = this.time; this.emit({ type: 'play' });
    const tick = async () => {
      if (!this.playing) return;
      const t = this.start0 + ((performance.now() - this.t0) / 1000) * this.rate;
      if (t >= (this.playEnd ?? this.duration())) { if (this.loop) { this.start0 = this.playStart ?? 0; this.t0 = performance.now(); } else { this.time = this.playEnd ?? this.duration(); this.pause(); this.emit({ type: 'ended' }); return; } }
      this.time = t; this.syncMedia(t);
      await this.renderFrame(t);
      this.emit({ type: 'time', t });
      this.raf = requestAnimationFrame(tick);
    };
    this.syncMedia(this.time, true);
    this.raf = requestAnimationFrame(tick);
  }
  pause() {
    this.playing = false; cancelAnimationFrame(this.raf);
    for (const m of this.media.values()) { try { m.el.pause(); } catch { } }
    this.emit({ type: 'pause' }); this.requestRender();
  }
  toggle() { this.playing ? this.pause() : this.play(); }
  syncMedia(t, force) {
    const s = this.seq; const active = new Set();
    for (const c of s.clips) {
      if (c.type !== 'video' && c.type !== 'audio') continue;
      const track = s.tracks.find((tr) => tr.id === c.track);
      const inRange = t >= c.start - 0.25 && t < c.start + c.dur;
      if (!inRange) continue;
      active.add(c.id);
      this.mediaFor(c).then((m) => {
        if (!m) return; const el = m.el; const local = t - c.start; const target = (c.in || 0) + Math.max(0, local) * (c.speed || 1);
        const muted = track?.muted || c.muted || (track?.kind === 'video' && track?.hidden);
        if (m.gain) { let v = muted ? 0 : (c.volume ?? 1); if (c.fadeIn && local < c.fadeIn) v *= Math.max(0, local / c.fadeIn); if (c.fadeOut && c.dur - local < c.fadeOut) v *= Math.max(0, (c.dur - local) / c.fadeOut); m.gain.gain.value = v; } else el.muted = !!muted;
        el.playbackRate = (c.speed || 1) * this.rate;
        if (local < 0) { if (Math.abs(el.currentTime - (c.in || 0)) > 0.05) el.currentTime = c.in || 0; return; }
        if (force || Math.abs(el.currentTime - target) > 0.18) el.currentTime = target;
        if (el.paused && this.playing) el.play().catch(() => { });
      });
    }
    for (const [id, m] of this.media) if (!active.has(id) && !m.el.paused) m.el.pause();
  }
  dispose() { this.pause(); for (const id of [...this.media.keys()]) this.dropMedia(id); this.comp.dispose(); this.audio?.ctx.close(); }
}

/* ---------- Helpers ---------- */
function resolveParams(clip, e, local) { const out = { ...(e.params || {}) }; for (const k of Object.keys(out)) out[k] = evalProp(clip, `fx.${e.id}.${k}`, local, out[k]); return out; }
export function easeInOut(t) { return t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2; }
const easeOut = (t) => 1 - (1 - t) ** 3;
function applyAnim(tr, kind, p, seq) {
  const e = easeOut(Math.max(0, Math.min(1, p)));
  switch (kind) {
    case 'fade': tr.opacity *= e; break;
    case 'pop': tr.scale *= 0.6 + 0.4 * (p < 1 ? 1 - (1 - e) * Math.cos(e * 7) * 0.6 : 1); tr.opacity *= Math.min(1, p * 3); break;
    case 'slide-up': tr.y += (1 - e) * seq.h * 0.12; tr.opacity *= e; break;
    case 'slide-left': tr.x += (1 - e) * seq.w * 0.15; tr.opacity *= e; break;
    case 'zoom': tr.scale *= 1.4 - 0.4 * e; tr.opacity *= e; break;
    case 'blur-in': tr.opacity *= e; tr.scale *= 1.08 - 0.08 * e; break;
    case 'spin': tr.rotation += (1 - e) * -90; tr.scale *= 0.5 + 0.5 * e; tr.opacity *= e; break;
  }
}

export const TEXT_STYLES = [
  { id: 'title', name: 'Bold title', text: { font: 'Inter', size: 120, weight: 800, color: '#ffffff', shadow: true, align: 'center', y: 0.5 } },
  { id: 'lower', name: 'Lower third', text: { font: 'Inter', size: 54, weight: 700, color: '#ffffff', bg: true, bgColor: '#111827', bgOpacity: 0.82, align: 'left', x: 0.07, y: 0.82, sub: 'Subtitle goes here', subColor: '#cbd5e1' } },
  { id: 'caption', name: 'Caption', text: { font: 'Inter', size: 56, weight: 700, color: '#ffffff', stroke: true, strokeColor: '#000000', align: 'center', y: 0.86 } },
  { id: 'neon', name: 'Neon', text: { font: 'Inter', size: 110, weight: 800, color: '#7cf7ff', glow: true, glowColor: '#00d0ff', align: 'center', y: 0.5 } },
  { id: 'minimal', name: 'Minimal', text: { font: 'Georgia', size: 84, weight: 400, italic: true, color: '#f8fafc', align: 'center', y: 0.5 } },
  { id: 'box', name: 'Boxed', text: { font: 'Inter', size: 72, weight: 800, color: '#111111', bg: true, bgColor: '#ffd84d', bgOpacity: 1, align: 'center', y: 0.5 } },
  { id: 'cinema', name: 'Cinematic', text: { font: 'Georgia', size: 72, weight: 400, color: '#f3e9d2', letter: 0.35, align: 'center', y: 0.5, upper: true } },
  { id: 'social', name: 'Social pop', text: { font: 'Inter', size: 96, weight: 900, color: '#ffffff', stroke: true, strokeColor: '#ff2e7e', align: 'center', y: 0.3, upper: true } },
];

export function drawText(cv, t, local, seq) {
  const x = cv.getContext('2d'); x.clearRect(0, 0, cv.width, cv.height);
  const scale = (cv.width / seq.w) * (seq.h / 1080); // text sizes are in 1080p units
  let content = String(t.content ?? 'Title'); if (t.upper) content = content.toUpperCase();
  if (t.anim === 'typewriter') content = content.slice(0, Math.floor(local * (t.cps || 18)));
  const size = (t.size || 96) * scale; const family = t.font === 'Inter' || !t.font ? 'Inter, system-ui, sans-serif' : `${t.font}, serif`;
  x.font = `${t.italic ? 'italic ' : ''}${t.weight || 700} ${size}px ${family}`;
  if (t.letter) x.letterSpacing = (t.letter * size * 0.25) + 'px';
  x.textBaseline = 'middle'; const lines = content.split('\n'); const lh = size * 1.18;
  const align = t.align || 'center'; x.textAlign = align;
  const px = (t.x ?? (align === 'center' ? 0.5 : align === 'right' ? 0.93 : 0.07)) * cv.width;
  const py = (t.y ?? 0.5) * cv.height - ((lines.length - 1) * lh) / 2;
  const widths = lines.map((l) => x.measureText(l).width); const maxW = Math.max(...widths, 1);
  if (t.bg) {
    const padX = size * 0.45, padY = size * 0.28; const bx = align === 'center' ? px - maxW / 2 - padX : align === 'right' ? px - maxW - padX : px - padX;
    const subH = t.sub ? size * 0.62 : 0;
    x.save(); x.globalAlpha = t.bgOpacity ?? 0.85; x.fillStyle = t.bgColor || '#000'; x.beginPath(); x.roundRect(bx, py - lh / 2 - padY, maxW + padX * 2, lines.length * lh + padY * 2 + subH, size * 0.18); x.fill(); x.restore();
  }
  for (let i = 0; i < lines.length; i++) {
    const y = py + i * lh;
    if (t.glow) { x.save(); x.shadowColor = t.glowColor || t.color; x.shadowBlur = size * 0.45; x.fillStyle = t.color; x.fillText(lines[i], px, y); x.shadowBlur = size * 0.2; x.fillText(lines[i], px, y); x.restore(); }
    if (t.shadow) { x.save(); x.shadowColor = 'rgba(0,0,0,.6)'; x.shadowBlur = size * 0.18; x.shadowOffsetY = size * 0.05; x.fillStyle = t.color || '#fff'; x.fillText(lines[i], px, y); x.restore(); }
    if (t.stroke) { x.lineWidth = Math.max(2, size * 0.1); x.lineJoin = 'round'; x.strokeStyle = t.strokeColor || '#000'; x.strokeText(lines[i], px, y); }
    x.fillStyle = t.color || '#fff'; x.fillText(lines[i], px, y);
  }
  if (t.sub) { x.font = `500 ${size * 0.5}px ${family}`; x.fillStyle = t.subColor || '#ddd'; x.fillText(t.sub, px, py + lines.length * lh - lh * 0.1); }
}

/* ---------- Particles (deterministic, scrubbable) ---------- */
class ParticleSystem {
  constructor(cfg, w, h) { this.kind = cfg.kind; this.cfg = cfg; this.canvas = makeCanvas(w / 2, h / 2); this.w = w / 2; this.h = h / 2; this.seed = Array.from({ length: 400 }, (_, i) => [rnd(i * 3.1), rnd(i * 7.7), rnd(i * 1.9), rnd(i * 5.3)]); }
  renderAt(t) {
    const { w, h, cfg } = this; const x = this.canvas.getContext('2d'); x.clearRect(0, 0, w, h);
    const n = Math.round((cfg.amount ?? 60) * 4); const sp = (cfg.speed ?? 50) / 50; const sz = (cfg.size ?? 50) / 50; const col = cfg.color || '#ffffff';
    for (let i = 0; i < Math.min(n, this.seed.length); i++) {
      const [a, b, c, d] = this.seed[i];
      let px, py, r, alpha = 0.9, color = col;
      switch (this.kind) {
        case 'rain': px = ((a * w + t * 60 * sp) % w); py = ((b * h + t * (500 + c * 300) * sp) % (h + 40)) - 20; x.strokeStyle = 'rgba(200,220,255,.55)'; x.lineWidth = 1 * sz; x.beginPath(); x.moveTo(px, py); x.lineTo(px - 3 * sp, py + 14 * sz); x.stroke(); continue;
        case 'sparks': { const life = (t * sp * 0.8 + a) % 1; const ang = b * Math.PI - Math.PI; px = w * (0.3 + c * 0.4) + Math.cos(ang) * life * w * 0.35; py = h * 0.85 + Math.sin(ang) * life * h * 0.6 + life * life * h * 0.5; r = (1 - life) * 2.5 * sz; color = `hsl(${30 + d * 25},100%,${60 + (1 - life) * 30}%)`; alpha = 1 - life; break; }
        case 'confetti': { px = (a * w + Math.sin(t * 2 + d * 10) * 20) % w; py = ((b * h + t * (90 + c * 80) * sp) % (h + 20)) - 10; x.save(); x.translate(px, py); x.rotate(t * 3 + d * 10); x.fillStyle = `hsl(${Math.floor(d * 360)},90%,60%)`; x.fillRect(-3 * sz, -1.5 * sz, 6 * sz, 3 * sz); x.restore(); continue; }
        case 'dust': px = (a * w + Math.sin(t * 0.3 + d * 6) * 30 * sp) % w; py = (b * h + Math.cos(t * 0.25 + c * 6) * 20 * sp) % h; r = (0.6 + c * 1.6) * sz; alpha = 0.25 + 0.35 * Math.sin(t + d * 6) ** 2; break;
        case 'embers': px = (a * w + Math.sin(t + d * 6) * 25) % w; py = h - ((b * h + t * (30 + c * 50) * sp) % (h + 20)); r = (0.8 + c * 1.8) * sz; color = `hsl(${18 + d * 20},100%,${55 + c * 20}%)`; alpha = 0.5 + 0.5 * Math.sin(t * 4 + d * 9) ** 2; break;
        case 'bubbles': px = (a * w + Math.sin(t * 1.3 + d * 6) * 15) % w; py = h - ((b * h + t * (40 + c * 40) * sp) % (h + 30)); r = (3 + c * 8) * sz; x.strokeStyle = 'rgba(255,255,255,.6)'; x.lineWidth = 1; x.beginPath(); x.arc(px, py, r, 0, 7); x.stroke(); continue;
        case 'hearts': px = (a * w + Math.sin(t + d * 6) * 20) % w; py = h - ((b * h + t * (50 + c * 30) * sp) % (h + 30)); x.font = `${(12 + c * 14) * sz}px sans-serif`; x.fillStyle = col; x.globalAlpha = 0.85; x.fillText('♥', px, py); x.globalAlpha = 1; continue;
        default: /* snow */ px = (a * w + Math.sin(t * 0.8 + d * 6) * 18 * sp) % w; py = ((b * h + t * (25 + c * 35) * sp) % (h + 10)) - 5; r = (0.8 + c * 2.2) * sz; alpha = 0.6 + c * 0.4;
      }
      x.globalAlpha = Math.max(0, alpha); x.fillStyle = color; x.beginPath(); x.arc(px, py, Math.max(0.3, r), 0, Math.PI * 2); x.fill();
    }
    x.globalAlpha = 1;
  }
}
function rnd(s) { const v = Math.sin(s * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); }
