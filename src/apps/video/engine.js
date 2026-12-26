// Playback engine: turns the sequence into composited frames and mixed audio.
import { Compositor, placeMatrix } from './compositor.js';
import { mul3, inv3 } from '../../vision/camtrack.js';
import { sampleFrame, sourceToQuad, stabPre, hom8 } from './motion.js';
import { makeCanvas, loadImage, hexToRgb } from '../../core/dom.js';
import { evalProp } from './sequence.js';
import { clipAudible, clipGainAt, trackVolume, trackPan, masterOf } from './audio-mix.js';
import { loadLimiter, masterLimit } from '../music/instruments.js';
import { shapeSize, drawShape, drawMasks } from './shapes.js';
import { EASES } from './easing.js';

/** The size a video clip's picture stands for: the original file's, also while the preview plays its proxy (a smaller
 * copy), so everything placed on the picture lands where it does in the export. [width, height]. */
export const mediaSize = (m) => !m?.el ? [0, 0] : m.proxy ? [m.proxy.ow || m.el.videoWidth, m.proxy.oh || m.el.videoHeight] : [m.el.videoWidth, m.el.videoHeight];

export class Engine {
  constructor(canvas, seqCtx, project) {
    this.seqCtx = seqCtx; this.project = project; this.canvas = canvas;
    this.media = new Map();   // clipId -> {el, kind, src, gain, node}
    this.images = new Map();  // assetId -> the picture (a canvas, see imageFor)
    this.textCanvases = new Map(); this.particles = new Map(); this.masks = new Map(); this.data = new Map(); this.maskCanvases = new Map();
    this.playing = false; this.time = 0; this.rate = 1; this.loop = false; this.quality = 0.5;
    this.exporting = false; this.offline = null; // offline: { frames: Map(clipId -> {canvas, pts}) } while exporting
    this.useProxies = true; // play a video's proxy (a smaller copy) in the preview where one exists; export never does
    this.comp = new Compositor(canvas, 960, 540); this.comp.project = project; this.comp.onAsync = () => this.requestRender();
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
  /**
   * The sound graph: each clip → its track (volume, pan, level meter) → master volume → limiter → speakers.
   * audio.master is the very end (export by recording listens there).
   */
  ensureAudio() {
    if (this.audio) return this.audio;
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const master = ctx.createGain(); master.connect(ctx.destination);
    const sum = ctx.createGain(); const meter = ctx.createAnalyser(); meter.fftSize = 2048; master.connect(meter);
    this.audio = { ctx, master, sum, meter, buses: new Map(), limiter: null, limiterOn: null, recordDest: null };
    loadLimiter(ctx).then(() => { this.audio.limiterOn = null; this.updateMix(); });
    this.updateMix();
    return this.audio;
  }
  /** The bus (gain → pan → meter) of a track, made on first use. */
  bus(trackId) {
    const a = this.ensureAudio(); let b = a.buses.get(trackId);
    if (!b) {
      const gain = a.ctx.createGain(), pan = a.ctx.createStereoPanner(), meter = a.ctx.createAnalyser(); meter.fftSize = 2048;
      gain.connect(pan); pan.connect(a.sum); pan.connect(meter); b = { gain, pan, meter }; a.buses.set(trackId, b);
    }
    return b;
  }
  /** Apply track volumes, pans, master volume and the limiter switch to the live sound graph. */
  updateMix() {
    const a = this.audio; if (!a) return; const s = this.seq; const m = masterOf(s);
    for (const tr of s.tracks) { const b = a.buses.get(tr.id); if (!b) continue; b.gain.gain.value = trackVolume(tr); b.pan.pan.value = trackPan(tr); }
    a.sum.gain.value = m.volume ?? 1;
    const want = m.limiter !== false;
    if (a.limiterOn !== want) {
      try { a.sum.disconnect(); } catch { }
      if (want) { if (!a.limiter) a.limiter = masterLimit(a.ctx, a.master); a.sum.connect(a.limiter); } else a.sum.connect(a.master);
      a.limiterOn = want;
    }
  }

  /* ---------- Media management ---------- */
  /** The proxy the preview plays for a video clip ({ id, ow, oh, ... }), or null to play the original. */
  proxyOf(clip) {
    if (!this.useProxies || clip.type !== 'video') return null; // (export decodes the originals itself)
    const p = this.project.assets.get(clip.assetId)?.meta?.proxy;
    return p?.id && this.project.assets.get(p.id) ? p : null;
  }
  /** Reload the players whose picture changed: proxies turned on or off, or a proxy made or removed. */
  refreshProxies() {
    let changed = false;
    for (const [id, m] of [...this.media]) {
      if (m.kind !== 'video') continue; const c = this.seq.clips.find((x) => x.id === id);
      if (!c || (this.proxyOf(c)?.id || c.assetId) !== m.srcId) { this.dropMedia(id); changed = true; }
    }
    if (!changed) return;
    // the new players start at their first frame: bring them to the playhead
    if (this.playing) this.syncMedia(this.time, true); else this.seek(this.time).catch(() => this.requestRender());
  }
  async mediaFor(clip) {
    let m = this.media.get(clip.id);
    const px = this.proxyOf(clip), srcId = px?.id || clip.assetId;
    if (m && m.assetId === clip.assetId && m.srcId === srcId) return m;
    if (m) this.dropMedia(clip.id);
    const url = await this.project.assets.url(srcId); if (!url) return null;
    if (this.media.get(clip.id)?.srcId === srcId) return this.media.get(clip.id); // made meanwhile by another call
    const el = document.createElement(clip.type === 'audio' ? 'audio' : 'video');
    el.src = url; el.preload = 'auto'; el.crossOrigin = 'anonymous'; el.playsInline = true; el.muted = false;
    m = { el, assetId: clip.assetId, srcId, proxy: px, kind: clip.type, ready: false };
    el.addEventListener('loadeddata', () => { m.ready = true; this.requestRender(); });
    el.addEventListener('seeked', () => this.requestRender());
    if (clip.type === 'video' && 'requestVideoFrameCallback' in el) {
      // Remember which frame is on screen (the browser reports its timestamp), so stabilizing, pinning and AI
      // masks line up with that exact frame, also while playing and exporting.
      // With motion data, keep a copy of that frame taken right now, so the picture drawn and the timestamp used for
      // its motion can never be one frame apart (the video may move on before the next frame is composited).
      const onFrame = (now, md) => {
        if (this.media.get(clip.id) !== m) return;
        el.requestVideoFrameCallback(onFrame);
        const uses = this.usesFrames(clip.id);
        if (uses && el.videoWidth) {
          let cv = m.snap; if (!cv || cv.width !== el.videoWidth || cv.height !== el.videoHeight) cv = m.snap = makeCanvas(el.videoWidth, el.videoHeight);
          cv.getContext('2d').drawImage(el, 0, 0); cv._version = (cv._version || 0) + 1;
        } else m.snap = null;
        m.pts = md.mediaTime;
        if (!this.playing && uses) this.requestRender(); // a seek landed: redraw with the exact frame
      };
      el.requestVideoFrameCallback(onFrame);
    }
    try {
      const a = this.ensureAudio(); m.node = a.ctx.createMediaElementSource(el); m.gain = a.ctx.createGain(); m.node.connect(m.gain);
      m.track = clip.track; m.gain.connect(this.bus(clip.track).gain);
    } catch { /* audio routing unavailable */ }
    this.media.set(clip.id, m);
    return m;
  }
  dropMedia(id) { const m = this.media.get(id); if (!m) return; try { m.el.pause(); m.node?.disconnect(); m.gain?.disconnect(); } catch { } m.el.removeAttribute('src'); m.el.load(); this.media.delete(id); }
  async imageFor(assetId) {
    if (this.images.has(assetId)) return this.images.get(assetId);
    const b = await this.project.assets.blob(assetId); if (!b) return null;
    // A canvas, not the decoded ImageBitmap itself: WebGL leaves an ImageBitmap the way up it was decoded (it ignores
    // UNPACK_FLIP_Y_WEBGL there), so image clips came out upside down. A canvas is turned over like video frames are.
    const bmp = await createImageBitmap(b);
    const cv = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(bmp.width, bmp.height) : Object.assign(document.createElement('canvas'), { width: bmp.width, height: bmp.height });
    cv.getContext('2d').drawImage(bmp, 0, 0); bmp.close?.();
    this.images.set(assetId, cv); return cv;
  }
  async maskFor(clip, wait = false) { return clip.mask?.assetId ? this.maskTex(clip.mask.assetId, wait) : null; }
  /**
   * A subject-mask picture (the tracked atlas, or one frame touched up with the Selection brush) as a texture.
   * Null while it loads (the preview redraws once it is in), unless `wait` (an export waits for it).
   */
  async maskTex(assetId, wait = false) {
    let rec = this.masks.get(assetId);
    if (!rec) {
      rec = { loading: true }; this.masks.set(assetId, rec);
      rec.ready = (async () => {
        try {
          const b = await this.project.assets.blob(assetId); if (!b) throw new Error('missing');
          const img = await createImageBitmap(b, { imageOrientation: 'none' });
          const gl = this.comp.gl; const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
          gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
          Object.assign(rec, { loading: false, tex, aw: img.width, ah: img.height }); img.close?.(); this.requestRender();
        } catch { rec.loading = false; } // a picture that is gone: no mask
      })();
    }
    if (rec.loading && wait) await rec.ready;
    return rec.tex ? rec : null;
  }
  forgetMask(assetId) { const r = this.masks.get(assetId); if (r?.tex) this.comp.gl.deleteTexture(r.tex); this.masks.delete(assetId); }
  /**
   * While the Selection brush paints: show this shape (alpha bytes, the mask's cell size) on frame idx of the clip
   * right away, before it is saved.
   */
  liveMask(clip, idx, alpha) {
    const gl = this.comp.gl; const w = clip.mask.fw, h = clip.mask.fh; let lv = this.live;
    if (!lv || lv.clipId !== clip.id || lv.idx !== idx || lv.w !== w || lv.h !== h) {
      this.dropLiveMask();
      const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      lv = this.live = { clipId: clip.id, idx, tex, w, h, buf: new Uint8Array(w * h * 4).fill(255) };
    }
    for (let i = 0; i < alpha.length; i++) lv.buf[i * 4 + 3] = alpha[i];
    gl.bindTexture(gl.TEXTURE_2D, lv.tex); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, lv.buf);
    this.requestRender();
  }
  /** A touched-up frame was saved as assetId with this shape (alpha bytes, w × h): use it without reading the file back. */
  putMaskTex(assetId, alpha, w, h) {
    const gl = this.comp.gl; const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const buf = new Uint8Array(w * h * 4).fill(255); for (let i = 0; i < alpha.length; i++) buf[i * 4 + 3] = alpha[i];
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, buf);
    const old = this.masks.get(assetId); if (old?.tex) gl.deleteTexture(old.tex);
    this.masks.set(assetId, { loading: false, tex, aw: w, ah: h }); this.requestRender();
  }
  dropLiveMask() { const lv = this.live; if (!lv) return; this.live = null; this.comp.gl.deleteTexture(lv.tex); this.requestRender(); }
  /** Per-frame motion data (Float32 rows) from a hidden asset. The first call waits for it; later calls are instant. */
  async dataFor(assetId) {
    let rec = this.data.get(assetId); if (rec) return rec.loading ? rec.loading : rec.arr;
    rec = { arr: null }; this.data.set(assetId, rec);
    rec.loading = (async () => { try { const b = await this.project.assets.blob(assetId); rec.arr = b ? new Float32Array(await b.arrayBuffer()) : null; } catch { rec.arr = null; } rec.loading = null; this.requestRender(); return rec.arr; })();
    return rec.loading;
  }
  dataSync(assetId) { const rec = this.data.get(assetId); if (!rec) { this.dataFor(assetId); return null; } return rec.loading ? null : rec.arr; }
  forgetData(assetId) { this.data.delete(assetId); }

  /* ---------- Motion: stabilizing and pinning to tracked surfaces ---------- */
  clipTransform(c, local) {
    const tr = {
      x: evalProp(c, 'transform.x', local, c.transform?.x || 0), y: evalProp(c, 'transform.y', local, c.transform?.y || 0),
      scale: evalProp(c, 'transform.scale', local, c.transform?.scale ?? 1), rotation: evalProp(c, 'transform.rotation', local, c.transform?.rotation || 0),
      opacity: evalProp(c, 'transform.opacity', local, c.transform?.opacity ?? 1), flipH: !!c.transform?.flipH,
    };
    if (c.anim?.in && c.anim.in !== 'none') applyAnim(tr, c.anim.in, Math.min(1, local / (c.anim.inDur || 0.6)), this.seq);
    if (c.anim?.out && c.anim.out !== 'none') applyAnim(tr, c.anim.out, Math.min(1, (c.dur - local) / (c.anim.outDur || 0.5)), this.seq);
    if (c.wiggle?.on) applyWiggle(tr, c, local);
    return tr;
  }
  /** A clip's source size and how it is fitted: {sw, sh, fit} (the size the masks and the on-screen box use). */
  layerSize(c, local = 0) {
    const s = this.seq;
    if (c.type === 'video') { const f = this.offline?.frames.get(c.id)?.canvas; const [mw, mh] = mediaSize(this.media.get(c.id)); return { sw: f?.width || mw || c.camera?.vw || s.w, sh: f?.height || mh || c.camera?.vh || s.h, fit: c.fit || 'contain' }; }
    if (c.type === 'image') { const b = this.images.get(c.assetId); return { sw: b?.width || s.w, sh: b?.height || s.h, fit: c.fit || 'contain' }; }
    if (c.type === 'shape') { const [sw, sh] = shapeSize(this.evalShape(c, local)); return { sw, sh, fit: 'none' }; }
    if (c.type === 'text') return { sw: s.w, sh: s.h, fit: 'none' };
    return { sw: s.w, sh: s.h, fit: 'fill' };
  }
  /** Matrix from clip c's normalized source coordinates (0..1, y down) to frame pixels (y up), any clip type. */
  sourceToFrame(c, local) {
    if (c.type === 'video') return this.sourcePixels(c, local, (c.in || 0) + local * (c.speed || 1));
    const z = this.layerSize(c, local); const Lf = { transform: this.clipTransform(c, local), fit: z.fit, crop: c.crop, sw: z.sw, sh: z.sh };
    if (c.follow?.assetId) Lf.post = this.followPost(c, c.start + local);
    return mul3(placeMatrix(Lf, this.seq.w, this.seq.h).A, sourceToQuad(Lf));
  }
  /** Shape settings at this moment (keyframed ones evaluated). */
  evalShape(c, local) {
    const sh = { ...(c.shape || {}) };
    for (const k of Object.keys(c.keyframes || {})) if (k.startsWith('shape.')) { const p = k.slice(6); sh[p] = evalProp(c, k, local, sh[p]); }
    return sh;
  }
  /** Masks at this moment (paths, feather, expansion and opacity can be keyframed). */
  evalMasks(c, local) {
    return (c.masks || []).filter((m) => m.on !== false).map((m) => ({ ...m,
      points: evalProp(c, `mask.${m.id}.points`, local, m.points), feather: evalProp(c, `mask.${m.id}.feather`, local, m.feather || 0),
      expand: evalProp(c, `mask.${m.id}.expand`, local, m.expand || 0), opacity: evalProp(c, `mask.${m.id}.opacity`, local, m.opacity ?? 1) }));
  }
  /** Motion blur: the layer's placement at several moments while the virtual shutter is open (null when it hardly moves). */
  blurSamples(c, local, adjust = (tr) => tr) {
    const mb = c.motionBlur; const fps = this.seq.fps || 30;
    const open = (Math.max(0, Math.min(720, mb.shutter ?? 180)) / 360) / fps; if (open <= 0) return null;
    const T = (lt) => adjust(this.clipTransform(c, Math.max(0, Math.min(c.dur - 1e-4, lt))), lt);
    const a = T(local - open / 2), m = T(local), b = T(local + open / 2);
    const z = this.layerSize(c, local); const rad = Math.hypot(Math.min(z.sw, this.seq.w), Math.min(z.sh, this.seq.h)) / 2 * Math.max(a.scale, b.scale, 0.01);
    const travel = (p, q) => Math.hypot(q.x - p.x, q.y - p.y) + Math.abs(q.rotation - p.rotation) * (Math.PI / 180) * rad + Math.abs(q.scale - p.scale) / Math.max(0.01, p.scale) * rad;
    const move = travel(a, m) + travel(m, b);
    if (move < 0.75) return null;
    const n = Math.max(3, Math.min(32, Math.ceil(move / 1.5) + 1));
    return Array.from({ length: n }, (_, i) => T(local + open * (i / (n - 1) - 0.5)));
  }
  /** The frame of clip c's video on screen: {pts, trust} (trust: playing, so it is surely the frame drawn), or null. */
  shownFrame(c) {
    if (this.offline) { const f = this.offline.frames.get(c.id); return f ? { pts: f.pts, trust: true } : null; }
    const m = this.media.get(c.id); return m?.pts != null ? { pts: m.pts, trust: this.playing } : null;
  }
  usesFrames(id) { return this.seq.clips.some((c) => (c.id === id && (c.stab || c.mask)) || c.follow?.clipId === id); }
  /** The stabilizing L.pre for clip c at source time srcT (null when off or not loaded yet). */
  stabFor(c, L, srcT, shown = this.shownFrame(c)) {
    const st = c.stab; if (!st?.assetId || st.on === false) return null;
    const d = this.dataSync(st.assetId); if (!d) return null;
    return stabPre(L, sampleFrame(d, 7, st, srcT, shown), st.autoZoom === false ? 1 : st.zoom || 1);
  }
  /** Matrix from a video clip's normalized source coordinates to frame pixels (y up) at its local time. */
  sourcePixels(fc, local, srcT, shown = this.shownFrame(fc)) {
    const [mw, mh] = mediaSize(this.media.get(fc.id)); const f = this.offline?.frames.get(fc.id)?.canvas;
    const sw = f?.width || mw || fc.camera?.vw || this.seq.w, sh = f?.height || mh || fc.camera?.vh || this.seq.h;
    const Lf = { transform: this.clipTransform(fc, local), fit: fc.fit || 'contain', crop: fc.crop, sw, sh };
    Lf.pre = this.stabFor(fc, Lf, srcT, shown);
    return mul3(placeMatrix(Lf, this.seq.w, this.seq.h).A, sourceToQuad(Lf));
  }
  /** L.post for a clip pinned to a surface tracked in another clip, at timeline time t (null if unavailable). */
  followPost(c, t) {
    const f = c.follow; if (!f?.assetId) return null;
    const fc = this.seq.clips.find((x) => x.id === f.clipId); if (!fc) return null;
    const d = this.dataSync(f.assetId); if (!d) return null;
    const sp = fc.speed || 1, fin = fc.in || 0;
    const lt = Math.max(0, Math.min(fc.dur - 1e-3, t - fc.start)), srcT = fin + lt * sp;
    const lref = Math.max(0, Math.min(fc.dur - 1e-3, (f.ref - fin) / sp));
    const shown = this.shownFrame(fc);
    const H = hom8(sampleFrame(d, 9, f, srcT, shown)); if (!H) return null;
    // Where the footage sat when the pin was made (in frame fractions), else where it sits now at the reference frame.
    const P0 = inv3(f.place ? f.place.map((v, i) => (i % 3 === 0 ? v * this.seq.w : i % 3 === 1 ? v * this.seq.h : v)) : this.sourcePixels(fc, lref, f.ref, null)); if (!P0) return null;
    return mul3(mul3(this.sourcePixels(fc, lt, srcT, shown), H), P0);
  }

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
      const tr = this.clipTransform(c, local); // includes intro & outro animations
      const L = { key: c.id, transform: tr, fit: c.fit || 'contain', crop: c.crop, blend: c.blend || 'normal', grade: c.color || null, pro: c.colorPro || null, effects: (c.effects || []).map((e) => { const params = resolveParams(c, e, local); const view = !forExport && !this.exporting && this.fxView?.get(e.id); return { id: e.type, enabled: e.enabled, params: view ? { ...params, view } : params }; }) }; // view: the Matte / Status preview of a green screen
      const slideOf = (ty) => ({ slide: [1, 0], 'slide-left': [1, 0], 'slide-right': [-1, 0], 'slide-up': [0, 1] }[ty] || [1, 0]);
      const adjust = (tr0, lt) => { // the transition's movement at local time lt (for motion blur samples)
        if (a.transP == null) return tr0; const ty = c.transitionIn.type; const p = easeInOut(Math.max(0, Math.min(1, lt / c.transitionIn.dur)));
        if (ty.startsWith('slide')) { const d = slideOf(ty); tr0.x += d[0] * this.seq.w * (1 - p); tr0.y += d[1] * this.seq.h * (1 - p); }
        if (ty === 'zoom') tr0.scale *= 1.25 - 0.25 * p;
        return tr0;
      };
      if (a.transP != null) {
        const ty = c.transitionIn.type; L.transition = { type: ty, p: easeInOut(a.transP) };
        if (ty.startsWith('slide')) { const d = slideOf(ty); L.transform.x += d[0] * this.seq.w * (1 - L.transition.p); L.transform.y += d[1] * this.seq.h * (1 - L.transition.p); L.transition.type = 'none'; }
        if (ty === 'zoom') L.transform.scale *= 1.25 - 0.25 * L.transition.p;
      }
      if (c.type === 'video' && this.offline) { // exporting: the exact decoded frame for this moment
        const f = this.offline.frames.get(c.id); if (!f?.canvas) continue;
        Object.assign(L, { source: f.canvas, sw: f.canvas.width, sh: f.canvas.height }); // uploaded again only when a new frame is drawn (_version)
      } else if (c.type === 'video') {
        const m = await this.mediaFor(c); if (!m) continue;
        const el = m.el; if (!el.videoWidth) { continue; }
        const snap = m.snap && this.usesFrames(c.id) ? m.snap : null; // the exact frame shown, with motion data
        const [mw, mh] = mediaSize(m); // a proxy is drawn at the original's size
        Object.assign(L, { source: snap || el, sw: mw, sh: mh, dynamic: !snap });
      } else if (c.type === 'image') {
        const bmp = await this.imageFor(c.assetId); if (!bmp) continue;
        Object.assign(L, { source: bmp, sw: bmp.width, sh: bmp.height });
      } else if (c.type === 'text') {
        const cv = this.textCanvas(c, local); Object.assign(L, { source: cv, sw: cv.width, sh: cv.height, fit: 'none' });
      } else if (c.type === 'shape') {
        const { cv, w, h } = this.shapeCanvas(c, local, tr.scale); Object.assign(L, { source: cv, sw: w, sh: h, fit: 'none' });
      } else if (c.type === 'color') {
        const cv = this.colorCanvas(c); Object.assign(L, { source: cv, sw: this.seq.w, sh: this.seq.h, fit: 'fill' });
      } else if (c.type === 'particles') {
        const cv = this.particleCanvas(c, local); Object.assign(L, { source: cv, sw: this.seq.w, sh: this.seq.h, fit: 'fill', dynamic: true });
      } else if (c.type === 'adjustment') {
        continue; // adjustment layers are applied below as a full-frame pass
      }
      if (c.masks?.length) { const mc = this.maskCanvas(c, local, L.sw, L.sh); if (mc) L.smask = mc; }
      if (c.motionBlur?.on && !a.hold) { const smp = this.blurSamples(c, local, adjust); if (smp) L.mblur = smp; }
      // Motion: stabilize this clip, and/or keep it pinned to a surface tracked in another clip.
      if (c.stab?.assetId && c.stab.on !== false) { await this.dataFor(c.stab.assetId); L.pre = this.stabFor(c, L, (c.in || 0) + local * (c.speed || 1)); }
      if (c.follow?.assetId) {
        await this.dataFor(c.follow.assetId); const fc = this.seq.clips.find((x) => x.id === c.follow.clipId);
        if (fc?.stab?.assetId) await this.dataFor(fc.stab.assetId);
        L.post = this.followPost(c, t);
      }
      if (c.mask?.assetId) {
        const meta = c.mask; const srcT = (c.in || 0) + local * (c.speed || 1);
        const sh = this.shownFrame(c); const ft = sh?.trust ? sh.pts : srcT; // while playing: the frame on screen
        let idx = Math.round((ft - meta.start) * meta.fps); idx = Math.max(0, Math.min(meta.count - 1, idx));
        const lv = this.live?.clipId === c.id && this.live.idx === idx ? this.live : null; // being painted now
        const fix = !lv && meta.fixes?.[idx]; // touched up with the Selection brush: its own picture
        const fm = fix ? await this.maskTex(fix, forExport) : null; // (the tracked shape shows while it loads)
        const mk = lv || fm ? null : await this.maskFor(c, forExport);
        if (lv || fm) L.mask = { tex: lv ? lv.tex : fm.tex, cell: [0, 1, 1, -1] };
        else if (mk) {
          const col = idx % meta.cols, row = Math.floor(idx / meta.cols);
          L.mask = { tex: mk.tex, cell: [col * meta.fw / mk.aw, row * meta.fh / mk.ah, meta.fw / mk.aw, meta.fh / mk.ah] };
          // Mask atlas rows are stored top-down; flip the cell vertically within itself
          L.mask.cell = [L.mask.cell[0], L.mask.cell[1] + L.mask.cell[3], L.mask.cell[2], -L.mask.cell[3]];
        }
        if (L.mask) L.mask.invert = !!meta.invert; // Invert selection: the effects work on everything except the subject
      }
      layers.push(L);
    }
    return layers;
  }

  /** A shape drawn at its size times the layer's scale (so it stays sharp when scaled up). */
  shapeCanvas(c, local, scale = 1) {
    const sh = this.evalShape(c, local); const [w, h] = shapeSize(sh);
    const k = Math.min(4, Math.max(1, Math.ceil(Math.abs(scale) * 2) / 2), 4096 / Math.max(w, h));
    const key = JSON.stringify(sh) + '|' + k;
    let rec = this.textCanvases.get(c.id);
    if (rec && rec.key === key) return { cv: rec.canvas, w, h };
    const cw = Math.max(2, Math.round(w * k)), ch = Math.max(2, Math.round(h * k));
    const cv = rec?.canvas || makeCanvas(cw, ch); if (cv.width !== cw || cv.height !== ch) { cv.width = cw; cv.height = ch; }
    drawShape(cv, sh, k); cv._version = (cv._version || 0) + 1; this.textCanvases.set(c.id, { key, canvas: cv });
    return { cv, w, h };
  }
  /** The clip's shape masks as an alpha image over its source (null when it has none switched on). */
  maskCanvas(c, local, sw, sh) {
    const masks = this.evalMasks(c, local).filter((m) => m.points?.length > 2); if (!masks.length) return null;
    const sc = Math.min(1, 1024 / Math.max(sw, sh)); const w = Math.max(2, Math.round(sw * sc)), h = Math.max(2, Math.round(sh * sc));
    const key = JSON.stringify(masks) + '|' + w + 'x' + h + (c.maskInvert ? '|inv' : '');
    const rec = this.maskCanvases.get(c.id); if (rec?.key === key) return rec.canvas;
    const cv = rec?.canvas || makeCanvas(w, h); if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    drawMasks(cv, masks, sw, sh, { invert: !!c.maskInvert }); cv._version = (cv._version || 0) + 1; this.maskCanvases.set(c.id, { key, canvas: cv });
    return cv;
  }
  textCanvas(c, local) {
    const t = c.text || {}; const s = this.seq;
    const an = t.animator?.type && t.animator.type !== 'none';
    const moving = an && textAnimating(t, local, c.dur);
    const key = JSON.stringify(t) + '|' + (t.anim === 'typewriter' ? Math.floor(local * 30) : '') + '|' + (moving ? Math.round(local * 120) : an ? (local < c.dur / 2 ? 'in' : 'out') : '');
    let rec = this.textCanvases.get(c.id);
    if (rec && rec.key === key) return rec.canvas;
    const cv = rec?.canvas || makeCanvas(s.w, s.h); if (cv.width !== s.w || cv.height !== s.h) { cv.width = s.w; cv.height = s.h; }
    drawText(cv, t, local, s, c.dur);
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
    if (this.exporting && !opts?.forExport) return; // the export owns the picture while it runs
    const layers = await this.buildLayers(t, opts);
    // adjustment clips grade everything beneath them
    const adj = this.seq.clips.filter((c) => c.type === 'adjustment' && t >= c.start && t < c.start + c.dur && !this.seq.tracks.find((tr) => tr.id === c.track)?.hidden);
    this.comp.render(t, layers, { background: hexToRgb(this.seq.background || '#000000').map((v) => v / 255) });
    if (adj.length) {
      // re-render with the adjustment grade applied as a final full-frame layer
      for (const a of adj) {
        const snapshot = this.comp.canvas;
        this.comp.render(t, [{ key: 'adj', source: snapshot, sw: this.seq.w, sh: this.seq.h, fit: 'fill', dynamic: true, grade: a.color, pro: a.colorPro || null, effects: (a.effects || []).map((e) => ({ id: e.type, enabled: e.enabled, params: resolveParams(a, e, t - a.start) })), transform: { opacity: 1 } }]);
      }
    }
    this.emit({ type: 'frame', t });
  }

  /* ---------- Seeking & playback ---------- */
  requestRender() { if (this.playing || this._pending || this.exporting) return; this._pending = requestAnimationFrame(() => { this._pending = null; this.renderFrame(this.time); }); }
  async seek(t, { exact = true } = {}) {
    this.time = Math.max(0, Math.min(t, this.duration()));
    const waits = [];
    for (const a of this.activeClips(this.time)) {
      const c = a.clip; if (c.type !== 'video') continue;
      const m = await this.mediaFor(c); if (!m) continue;
      const target = (c.in || 0) + a.local * (c.speed || 1);
      if (Math.abs(m.el.currentTime - target) > 0.003) {
        // With motion data (stabilizing, pins, masks), also wait until the browser says which frame is shown.
        if (exact && 'requestVideoFrameCallback' in m.el && this.usesFrames(c.id)) waits.push(new Promise((res) => { m.el.requestVideoFrameCallback(() => res()); setTimeout(res, 250); }));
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
    // with Loop on and In / Out points set, play just that part over and over
    const s = this.seq; const io = this.loop && this.playEnd == null && s.inPoint != null && s.outPoint != null && s.outPoint > s.inPoint + 0.05 ? [s.inPoint, s.outPoint] : null;
    if (io && (this.time < io[0] || this.time >= io[1] - 0.02)) this.time = io[0];
    else if (this.time >= this.duration() - 0.02) this.time = 0;
    this.playing = true; this.emit({ type: 'play' }); const token = (this.playToken = (this.playToken || 0) + 1);
    await this.primeMedia(this.time); if (!this.playing || token !== this.playToken) return; // paused (or played again) while getting ready
    this.t0 = performance.now(); this.start0 = this.time;
    const tick = async () => {
      if (!this.playing) return;
      const t = this.start0 + ((performance.now() - this.t0) / 1000) * this.rate;
      const end = this.playEnd ?? io?.[1] ?? this.duration();
      if (t >= end) { if (this.loop) { this.start0 = this.playStart ?? io?.[0] ?? 0; this.t0 = performance.now(); this.syncMedia(this.start0, true); this.raf = requestAnimationFrame(tick); return; } else { this.time = end; this.pause(); this.emit({ type: 'ended' }); return; } }
      this.time = t; this.syncMedia(t);
      await this.renderFrame(t);
      this.emit({ type: 'time', t });
      this.raf = requestAnimationFrame(tick);
    };
    this.syncMedia(this.time);
    this.raf = requestAnimationFrame(tick);
  }
  /** Before playing: puts the video and sound that play at t in place and waits (briefly) until they can start, so
   * they all start together. */
  async primeMedia(t) {
    const waits = [];
    const once = (el, ev) => new Promise((res) => { const done = () => { el.removeEventListener(ev, done); res(); }; el.addEventListener(ev, done); });
    for (const c of this.seq.clips) {
      if ((c.type !== 'video' && c.type !== 'audio') || t < c.start || t >= c.start + c.dur) continue;
      const m = await this.mediaFor(c).catch(() => null); if (!m) continue;
      const el = m.el, target = (c.in || 0) + (t - c.start) * (c.speed || 1);
      el.playbackRate = (c.speed || 1) * this.rate; m.steer = 0;
      if (Math.abs(el.currentTime - target) > 0.003) { el.currentTime = target; waits.push(once(el, 'seeked')); }
      else if (el.readyState < 3) waits.push(once(el, 'canplay'));
    }
    if (waits.length) await Promise.race([Promise.all(waits), new Promise((r) => setTimeout(r, 350))]);
  }
  pause() {
    this.playing = false; cancelAnimationFrame(this.raf);
    for (const m of this.media.values()) { try { m.el.pause(); } catch { } }
    this.emit({ type: 'pause' }); this.requestRender();
  }
  toggle() { this.playing ? this.pause() : this.play(); }
  syncMedia(t, force) {
    const s = this.seq; const active = new Set(); this.updateMix();
    for (const c of s.clips) {
      if (c.type !== 'video' && c.type !== 'audio') continue;
      const inRange = t >= c.start - 0.25 && t < c.start + c.dur;
      if (!inRange) continue;
      active.add(c.id);
      this.mediaFor(c).then((m) => {
        if (!m) return; const el = m.el; const local = t - c.start; const target = (c.in || 0) + Math.max(0, local) * (c.speed || 1);
        const heard = clipAudible(s, c);
        if (m.gain) {
          if (m.track !== c.track) { try { m.gain.disconnect(); } catch { } m.gain.connect(this.bus(c.track).gain); m.track = c.track; } // moved to another track
          m.gain.gain.value = heard ? clipGainAt(s, c, Math.max(t, c.start)) : 0;
        } else el.muted = !heard;
        const base = (c.speed || 1) * this.rate;
        if (local < 0) { el.playbackRate = base; m.steer = 0; if (Math.abs(el.currentTime - (c.in || 0)) > 0.05) el.currentTime = c.in || 0; return; }
        const err = el.currentTime - target; // + = ahead of the timeline
        if (force || Math.abs(err) > 0.25) { el.currentTime = target; m.steer = 0; el.playbackRate = base; }
        else if (this.playing && !el.paused && !el.seeking) {
          // A little ahead or behind: steer the speed by up to 3% until it is back within 10 ms, instead of jumping
          // (a jump is heard as a click and takes a moment). Keeps picture and separately recorded sound together.
          const steer = Math.abs(err) < 0.01 ? 0 : Math.max(-0.03, Math.min(0.03, Math.round((-err * 2) / 0.005) * 0.005));
          if (steer !== (m.steer || 0) || Math.abs(el.playbackRate - base * (1 + steer)) > 1e-9) { m.steer = steer; el.playbackRate = base * (1 + steer); }
        } else if (Math.abs(el.playbackRate - base) > 1e-9) { m.steer = 0; el.playbackRate = base; }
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

/* ---------- Text: letter-by-letter animation ---------- */
export const TEXT_ANIMATORS = [
  ['none', 'None'], ['fade', 'Fade in'], ['rise', 'Rise up'], ['drop', 'Drop and bounce'], ['pop', 'Pop'], ['spin', 'Spin in'],
  ['blur', 'Blur in'], ['together', 'Come together'], ['decode', 'Decode'], ['wave', 'Wave (keeps moving)'], ['jitter', 'Jitter (keeps moving)'],
];
const LOOPING = new Set(['wave', 'jitter']);
function textUnits(content, by) { // how many letters, words or lines animate one after another
  if (by === 'line') return content.split('\n').length;
  if (by === 'word') return content.split(/\s+/).filter(Boolean).length;
  return Array.from(content.replace(/\s/g, '')).length;
}
function animatorSpan(t, n) { const a = t.animator; return Math.max(0, n - 1) * (a.stagger ?? 0.05) + (a.speed ?? 0.5); }
/** Is the text still moving at this moment (so it has to be drawn again)? */
export function textAnimating(t, local, dur = Infinity) {
  const a = t.animator; if (!a?.type || a.type === 'none') return false; if (LOOPING.has(a.type)) return true;
  const span = animatorSpan(t, textUnits(String(t.content ?? ''), a.by));
  return local < span + 0.02 || (a.out && dur - local < span + 0.02);
}
const unitOrder = (n, order, seed = 1) => { // rank of each unit in the order they move
  const idx = Array.from({ length: n }, (_, i) => i);
  if (order === 'backward') idx.reverse();
  else if (order === 'center') idx.sort((p, q) => Math.abs(p - (n - 1) / 2) - Math.abs(q - (n - 1) / 2));
  else if (order === 'random') { for (let i = n - 1; i > 0; i--) { const j = Math.floor(rnd(i * 13.7 + seed) * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]]; } }
  const rank = new Array(n); idx.forEach((u, r) => { rank[u] = r; }); return rank;
};
const GLYPHS = 'ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#$%&*+=?';

export function drawText(cv, t, local, seq, dur = Infinity) {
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
  const run = (str, X, Y) => { // one piece of text with its glow, shadow and outline
    if (t.glow) { x.save(); x.shadowColor = t.glowColor || t.color; x.shadowBlur = size * 0.45; x.fillStyle = t.color; x.fillText(str, X, Y); x.shadowBlur = size * 0.2; x.fillText(str, X, Y); x.restore(); }
    if (t.shadow) { x.save(); x.shadowColor = 'rgba(0,0,0,.6)'; x.shadowBlur = size * 0.18; x.shadowOffsetY = size * 0.05; x.fillStyle = t.color || '#fff'; x.fillText(str, X, Y); x.restore(); }
    if (t.stroke) { x.lineWidth = Math.max(2, size * 0.1); x.lineJoin = 'round'; x.strokeStyle = t.strokeColor || '#000'; x.strokeText(str, X, Y); }
    x.fillStyle = t.color || '#fff'; x.fillText(str, X, Y);
  };
  const an = t.animator;
  if (!an?.type || an.type === 'none') {
    for (let i = 0; i < lines.length; i++) run(lines[i], px, py + i * lh);
  } else {
    // Lay out every letter, then move each one by its own progress.
    x.textAlign = 'left'; const by = an.by || 'char';
    const glyphs = []; let word = -1, letter = -1;
    lines.forEach((line, li) => {
      const chars = Array.from(line); const x0 = align === 'center' ? px - widths[li] / 2 : align === 'right' ? px - widths[li] : px; let prev = 0, inWord = false;
      chars.forEach((ch, ci) => {
        const next = x.measureText(chars.slice(0, ci + 1).join('')).width; const space = /\s/.test(ch);
        if (!space) { letter++; if (!inWord) word++; }
        inWord = !space;
        glyphs.push({ ch, x: x0 + prev, w: next - prev, y: py + li * lh, line: li, unit: by === 'line' ? li : by === 'word' ? word : letter, space });
        prev = next;
      });
    });
    const n = by === 'line' ? lines.length : by === 'word' ? word + 1 : letter + 1;
    const rank = unitOrder(Math.max(1, n), an.order || 'forward', an.seed || 1);
    const speed = Math.max(0.02, an.speed ?? 0.5), stagger = an.stagger ?? 0.05;
    const centers = new Map(); for (const g of glyphs) { if (g.space) continue; const c = centers.get(g.unit) || { x0: Infinity, x1: -Infinity, y: g.y }; c.x0 = Math.min(c.x0, g.x); c.x1 = Math.max(c.x1, g.x + g.w); centers.set(g.unit, c); }
    const lineMid = lines.map((_, li) => (align === 'center' ? px : align === 'right' ? px - widths[li] / 2 : px + widths[li] / 2));
    for (const g of glyphs) {
      if (g.space) continue;
      const r = rank[g.unit] ?? 0;
      const pin = Math.max(0, Math.min(1, (local - r * stagger) / speed));
      const pout = an.out ? Math.max(0, Math.min(1, (dur - local - (n - 1 - r) * stagger) / speed)) : 1;
      const p = LOOPING.has(an.type) ? 1 : Math.min(pin, pout);
      if (p <= 0 && an.type !== 'decode') continue;
      const e = EASES.out(p); const u = centers.get(g.unit); const cx = (u.x0 + u.x1) / 2, cy = g.y;
      let alpha = 1, dx = 0, dy = 0, sc = 1, rot = 0, blur = 0, ch = g.ch;
      switch (an.type) {
        case 'fade': alpha = e; break;
        case 'rise': alpha = e; dy = (1 - e) * size * 0.6; break;
        case 'drop': alpha = Math.min(1, p * 4); dy = -(1 - EASES.bounce(p)) * size * 1.2; break;
        case 'pop': alpha = Math.min(1, p * 3); sc = Math.max(0, EASES.back(p)); break;
        case 'spin': alpha = e; rot = (1 - e) * -Math.PI; sc = e; break;
        case 'blur': alpha = e; blur = (1 - e) * size * 0.22; sc = 1 + (1 - e) * 0.15; break;
        case 'together': alpha = e; dx = (cx - lineMid[g.line]) * (1 - e) * 0.9; break;
        case 'decode': if (pin <= 0 || pout <= 0) continue; if (p < 1) ch = GLYPHS[Math.floor(rnd(r * 7.1 + Math.floor(local * 24) * 1.3) * GLYPHS.length)]; break;
        case 'wave': dy = Math.sin(local * (an.waveSpeed ?? 4) - r * 0.45) * size * (an.amount ?? 0.18); break;
        case 'jitter': { const k = Math.floor(local * 12); dx = (rnd(r * 3.3 + k * 1.7) - 0.5) * size * 0.08; dy = (rnd(r * 5.1 + k * 2.9) - 0.5) * size * 0.08; rot = (rnd(r * 9.7 + k * 0.7) - 0.5) * 0.12; break; }
      }
      if (alpha <= 0.002 || sc <= 0.002) continue;
      x.save(); x.globalAlpha = alpha; x.translate(cx + dx, cy + dy); if (rot) x.rotate(rot); if (sc !== 1) x.scale(sc, sc); x.translate(-cx, -cy);
      if (blur > 0.3) x.filter = `blur(${blur.toFixed(1)}px)`;
      run(ch, g.x, g.y); x.restore();
    }
  }
  if (t.sub) { x.textAlign = align; x.font = `500 ${size * 0.5}px ${family}`; x.fillStyle = t.subColor || '#ddd'; x.fillText(t.sub, px, py + lines.length * lh - lh * 0.1); }
}

/* ---------- Wiggle: smooth random motion (handheld camera, shaking, floating) ---------- */
function noise1(t, seed) { // smooth gradient noise, about −1…1
  const i = Math.floor(t), f = t - i; const g = (n) => { const v = Math.sin(n * 127.1 + seed * 311.7) * 43758.5453; return (v - Math.floor(v)) * 2 - 1; };
  const u = f * f * f * (f * (f * 6 - 15) + 10); const a = g(i) * f, b = g(i + 1) * (f - 1);
  return (a + (b - a) * u) * 2;
}
const wig = (t, seed) => (noise1(t, seed) + 0.5 * noise1(t * 2.07 + 17.3, seed + 3.7)) / 1.1;
export function applyWiggle(tr, c, local) {
  const w = c.wiggle; const ev = (k, d) => evalProp(c, 'wiggle.' + k, local, w[k] ?? d);
  const f = Math.max(0.01, ev('freq', 2)), pos = ev('pos', 20), rot = ev('rot', 0), sc = ev('scale', 0), seed = (w.seed ?? 1) * 7.31;
  const t = local * f;
  if (pos) { tr.x += pos * wig(t, seed + 1); tr.y += pos * wig(t, seed + 2); }
  if (rot) tr.rotation += rot * wig(t, seed + 3);
  if (sc) tr.scale *= Math.max(0.01, 1 + (sc / 100) * wig(t, seed + 4));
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
