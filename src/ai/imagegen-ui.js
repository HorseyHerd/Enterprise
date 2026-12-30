// The "Make a picture" window shared by Photo, Design, Video, Effects, 3D and Character.
// It shows the picture as it is being drawn, lets people stop it, keeps the last few results to choose from,
// and remembers the style, shape and quality they like. AI helps here: people still choose, edit and place.
import { h, clear } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { button, textArea, textInput, select, segmented, modal, toast, num } from '../core/ui.js';
import { settings } from '../core/settings.js';
import { platform } from '../core/platform.js';
import { ai } from './ai.js';
import { localImageStatus } from './localimage.js';

/** Looks people can start from. Each adds words to the description; "None" leaves it as typed. */
export const IMAGE_STYLES = [
  { id: 'none', name: 'None', add: '' },
  { id: 'photo', name: 'Photo', add: 'professional photograph, natural light, sharp focus, realistic detail' },
  { id: 'film', name: 'Film still', add: 'cinematic film still, anamorphic lens, shallow depth of field, film grain, dramatic lighting, color graded' },
  { id: 'portrait', name: 'Portrait', add: 'portrait photograph, 85mm lens, soft key light, detailed skin texture, blurred background' },
  { id: 'product', name: 'Product', add: 'studio product photograph, clean seamless background, softbox lighting, crisp reflections' },
  { id: 'concept', name: 'Concept art', add: 'concept art, matte painting, epic scale, atmospheric perspective, detailed environment' },
  { id: 'illustration', name: 'Illustration', add: 'digital illustration, clean lines, rich flat colors' },
  { id: 'watercolor', name: 'Watercolor', add: 'watercolor painting on textured paper, soft washes, gentle edges' },
  { id: 'render3d', name: '3D render', add: 'high quality 3D render, global illumination, physically based materials, soft shadows' },
  { id: 'sketch', name: 'Sketch', add: 'pencil sketch, graphite shading, hand drawn on paper' },
  { id: 'anime', name: 'Anime', add: 'anime style illustration, cel shading, vibrant colors' },
  { id: 'storyboard', name: 'Storyboard', add: 'storyboard frame, loose black ink drawing, grayscale marker shading, clear staging' },
];

/** Picture shapes. Sizes are multiples of 64 and close to one megapixel, which suits the image models best. */
export const IMAGE_ASPECTS = [
  { id: '1:1', name: 'Square', w: 1024, h: 1024 },
  { id: '4:3', name: '4:3', w: 1152, h: 896 },
  { id: '3:4', name: '3:4', w: 896, h: 1152 },
  { id: '16:9', name: '16:9', w: 1344, h: 768 },
  { id: '9:16', name: '9:16', w: 768, h: 1344 },
  { id: '2.39:1', name: 'Cinema 2.39', w: 1536, h: 640 },
  { id: '3:2', name: '3:2', w: 1216, h: 832 },
];
const QUALITY = { fast: { name: 'Fast', scale: 0.6 }, balanced: { name: 'Balanced', scale: 1 }, best: { name: 'Best', scale: 1.6 } };

/** The choices people made in this window (quality, how many pictures, words to leave out, which image AI), for tools
    that make pictures without opening it, such as Photo's generate bar. */
export function imagePrefs() {
  const p = settings.get('ai.imagegen') || {};
  const engine = ai.engines('image').some((e) => `${e.provider}:${e.model}` === p.engine) ? p.engine : undefined;
  return { quality: (QUALITY[p.quality] || QUALITY.balanced).scale, count: [1, 2, 4].includes(p.count) ? p.count : 1, negative: p.negative || '', engine };
}

/** The aspect nearest to w:h. */
export function nearestAspect(w, hh) {
  const r = w / hh; let best = IMAGE_ASPECTS[0];
  for (const a of IMAGE_ASPECTS) if (Math.abs(Math.log(a.w / a.h / r)) < Math.abs(Math.log(best.w / best.h / r))) best = a;
  return best;
}
/** A size with the shape w:h near one megapixel (multiples of 64). */
export function sizeFor(w, hh, mp = 1) {
  const r = w / hh; const H = Math.sqrt((mp * 1024 * 1024) / r); const W = H * r;
  const snap = (v) => Math.max(256, Math.min(2048, Math.round(v / 64) * 64));
  return { w: snap(W), h: snap(H) };
}

/**
 * Open the window. Resolves to {blobs:[Blob], chosen: Blob, prompt, seed, width, height} when people press the
 * main button, or null if they close it.
 * opts: {title, prompt, aspect ('16:9' or {w,h}), lockAspect, image (Blob: restyle/variations of it), strength,
 *        mask (Blob, transparent = change), mode ('edit' for edit models), useLabel, style, styleHint, note,
 *        beforeMake({prompt}) -> {prompt?, image?, strength?, negative?} (a tool's last word on what is sent)}
 * With a mask, the description may be empty: the tool says what that means (Photo's fill removes what is there).
 */
export function imageDialog(opts = {}) {
  return new Promise((resolve) => {
    const pref = settings.get('ai.imagegen') || {};
    const st = {
      prompt: opts.prompt || '', negative: pref.negative || '', style: opts.style || pref.style || 'photo',
      aspect: typeof opts.aspect === 'string' ? opts.aspect : opts.aspect ? null : (pref.aspect || '1:1'),
      custom: typeof opts.aspect === 'object' ? sizeFor(opts.aspect.w, opts.aspect.h) : null,
      quality: pref.quality || 'balanced', count: pref.count || 1, seed: -1, lockSeed: false,
      strength: opts.strength ?? 0.55, engine: pref.engine || '',
      running: null, results: [], chosen: 0, lastSeed: null,
    };
    const restyle = !!opts.image && !opts.mask;
    let done = false;

    const preview = h('img.ig-preview', { alt: '' });
    const placeholder = h('div.ig-empty', icon('image', 40), h('div', opts.note || 'Describe the picture, then press Make.'));
    const bar = h('div.progress-fill'); const barLabel = h('div.small.muted.ig-status', '');
    const progressRow = h('div.ig-progress', { hidden: true }, h('div.progress', bar), barLabel);
    const thumbs = h('div.ig-thumbs');
    const stage = h('div.ig-stage', placeholder, preview, progressRow);
    preview.hidden = true;

    const promptBox = textArea({ value: st.prompt, placeholder: restyle ? 'How should the picture change? e.g. "at night, neon signs, rain"' : 'e.g. a lighthouse on a cliff at sunset, waves crashing, seagulls', rows: 4 });
    promptBox.setAttribute('autofocus', '');
    promptBox.addEventListener('input', () => { st.prompt = promptBox.value; });
    promptBox.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); make(); } });
    const negBox = textInput({ value: st.negative, placeholder: 'e.g. text, watermark, blurry', onInput: (v) => { st.negative = v; } });

    const styleRow = h('div.ig-styles', IMAGE_STYLES.map((s) => h('button', { type: 'button', class: 'ig-chip' + (s.id === st.style ? ' on' : ''), onclick: (e) => { st.style = s.id; styleRow.querySelectorAll('.ig-chip').forEach((b) => b.classList.remove('on')); e.currentTarget.classList.add('on'); } }, s.name)));
    const aspectSel = opts.lockAspect ? null : select({
      options: [...(st.custom ? [{ value: 'custom', label: `Match (${st.custom.w}×${st.custom.h})` }] : []), ...IMAGE_ASPECTS.map((a) => ({ value: a.id, label: `${a.name} (${a.w}×${a.h})` }))],
      value: st.aspect || 'custom', onChange: (v) => { st.aspect = v === 'custom' ? null : v; },
    });
    const qualitySeg = segmented({ options: Object.entries(QUALITY).map(([value, q]) => ({ value, label: q.name })), value: st.quality, onChange: (v) => { st.quality = v; } });
    const countSeg = segmented({ options: [1, 2, 4].map((n) => ({ value: n, label: String(n) })), value: st.count, onChange: (v) => { st.count = +v; } });
    const seedNum = num({ value: -1, min: -1, max: 2147483647, step: 1, width: 110, title: 'Seed: the same seed and description give the same picture (-1 = new each time)', onChange: (v) => { st.seed = v; } });
    const strengthRow = restyle ? h('div.ig-field', h('label.small.muted', 'How much it may change'), (() => {
      const r = h('input', { type: 'range', min: 5, max: 100, value: Math.round(st.strength * 100), oninput: (e) => { st.strength = e.target.value / 100; lab.textContent = Math.round(st.strength * 100) + '%'; } });
      const lab = h('span.small', Math.round(st.strength * 100) + '%'); return h('div.row', r, lab);
    })()) : null;

    // Which image AI: Automatic picks the one on this computer first.
    const engineOptions = () => [{ value: '', label: 'Automatic' }, ...ai.engines('image').map((e) => ({ value: `${e.provider}:${e.model}`, label: e.label + (e.local ? ' (on this computer)' : '') }))];
    const engineSel = select({ options: engineOptions(), value: ai.engines('image').some((e) => `${e.provider}:${e.model}` === st.engine) ? st.engine : '', onChange: (v) => { st.engine = v; } });

    const moreBody = h('div.stack', { hidden: true },
      h('div.ig-field', h('label.small.muted', 'Leave out'), negBox),
      h('div.ig-field', h('label.small.muted', 'Seed (the same seed and description give the same picture; -1 = new each time)'), h('div.row', seedNum,
        button({ label: 'Keep this picture\'s seed', size: 'sm', variant: 'ghost', onClick: () => { const r = st.results[st.chosen]; const sd = r?.seed ?? st.lastSeed; if (sd == null) return; seedNum.value = sd; st.seed = sd; toast('Seed ' + sd + ' kept: change the words to adjust this picture.'); } }),
        button({ label: 'New each time', size: 'sm', variant: 'ghost', onClick: () => { seedNum.value = -1; st.seed = -1; } }))));
    const moreBtn = button({ label: 'More options', icon: 'chevron-down', size: 'sm', variant: 'ghost', onClick: () => { moreBody.hidden = !moreBody.hidden; } });

    // Without a graphics card the processor makes the pictures: say so, and that Fast and Balanced make them smaller.
    const info = ai.detected.localImageInfo;
    const cpuHint = h('div.small.muted.ig-hint', icon('cpu', 13), h('span', 'No graphics card found, so this computer\'s processor makes the pictures: a few minutes each. Fast and Balanced make them smaller (enlarged to fit); Best makes them full size.'));
    const showCpuHint = () => {
      const eng = st.engine ? st.engine.split(':')[0] : ai.resolve('image')?.provider;
      cpuHint.hidden = !(eng === 'localimage' && info?.devices && !info.devices.gpu);
    };
    showCpuHint();
    engineSel.addEventListener('change', showCpuHint);

    const makeBtn = button({ label: restyle ? 'Restyle' : 'Make', icon: 'sparkles', variant: 'primary', onClick: () => make() });
    const stopBtn = button({ label: 'Stop', icon: 'square', onClick: () => st.running?.abort() });
    stopBtn.hidden = true;
    const useBtn = button({ label: opts.useLabel || 'Use this picture', icon: 'check', variant: 'primary', disabled: true, onClick: () => finish() });
    const saveBtn = button({ icon: 'download', title: 'Save the picture as a file', disabled: true, onClick: () => saveChosen() });

    const controls = h('div.ig-controls',
      h('div.ig-field', h('label.small.muted', restyle ? 'Change' : 'Describe the picture'), promptBox),
      h('div.ig-field', h('label.small.muted', 'Style'), styleRow),
      aspectSel ? h('div.ig-field', h('label.small.muted', 'Shape'), aspectSel) : null,
      strengthRow,
      h('div.ig-row2', h('div.ig-field', h('label.small.muted', 'Quality'), qualitySeg), opts.single ? null : h('div.ig-field', h('label.small.muted', 'Pictures'), countSeg)),
      h('div.ig-field', h('label.small.muted', 'Image AI'), engineSel),
      cpuHint,
      moreBtn, moreBody,
      h('div.row.ig-go', makeBtn, stopBtn));

    const m = modal({
      title: opts.title || 'Make a picture with AI', icon: 'sparkles', width: 980, cls: 'ig-modal',
      body: h('div.ig-body', controls, h('div.ig-right', stage, thumbs)),
      actions: [saveBtn, h('div.spacer'), button({ label: 'Close', onClick: () => m.close() }), useBtn],
      onClose: () => { st.running?.abort(); remember(); if (!done) resolve(null); },
    });

    // First use: Enterprise Image AI needs its model once (too big for the installers). Offer it right here.
    checkSetup();
    async function checkSetup() {
      if (ai.hasAny('image')) return;
      if (!platform.service) return showNoEngine('Pictures are made on the computer by the Enterprise desktop app. Here, add an OpenAI, Gemini or Stability key in Settings → AI models & keys.');
      let s; try { s = await localImageStatus({ fresh: true }); } catch (e) { return showNoEngine('Could not reach the image engine: ' + e.message); }
      if (!s.available) return showNoEngine(s.reason);
      if (s.models.some((x) => x.ready)) { await ai.detect(); engineSel.setOptions(engineOptions()); return; }
      showSetup(s);
    }
    function showNoEngine(text) {
      makeBtn.disabled = true;
      stage.append(h('div.ig-setup', h('div.ig-setup-card', icon('info', 26), h('div', text))));
    }
    function showSetup(s) {
      makeBtn.disabled = true;
      // A download already running (started here before, or in Settings) carries on where it is.
      const running = s.models.find((x) => x.download && !x.download.done && !x.download.error);
      let pick = running?.id || (s.models.some((x) => x.id === s.suggested) ? s.suggested : s.models[0]?.id);
      const gb = (b) => (b / 1e9).toFixed(1) + ' GB';
      const device = s.devices ? (s.devices.gpu ? `This computer's graphics card (${s.devices.gpu}) makes the pictures: a few seconds each.`
        : 'No graphics card was found, so the processor makes the pictures: a few minutes each. The lighter model is quicker.') : '';
      const choices = h('div.ig-choices', s.models.map((x) => {
        const row = h('label.ig-choice', h('input', { type: 'radio', name: 'ig-model', value: x.id, checked: x.id === pick, onchange: () => { pick = x.id; } }),
          h('div', h('div.ig-choice-title', x.name, x.id === s.suggested ? h('span.badge.ok', { style: 'margin-left:6px' }, 'Suggested for this computer') : null, h('span.small.muted', ' · ' + gb(x.bytes))),
            h('div.small.muted', x.about), h('div.small.dim', `${x.by} · ${x.license}`)));
        return row;
      }));
      const bar = h('div.progress-fill'); const lab = h('div.small.muted', '');
      const prog = h('div.stack', { hidden: true }, h('div.progress', bar), lab);
      const go = button({ label: 'Download and set up', icon: 'download', variant: 'primary', onClick: () => start() });
      const card = h('div.ig-setup', h('div.ig-setup-card.wide',
        h('div.ig-setup-head', icon('sparkles', 22), h('div', h('b', 'Set up Enterprise Image AI'), h('div.small.muted', 'Pictures are made on this computer: private, free, unlimited and offline. The model is downloaded once (from Hugging Face, checked before use) and kept across updates. You can keep working while it downloads.'))),
        device ? h('div.small.ig-hint', { style: 'color:var(--text-2)' }, icon(s.devices?.gpu ? 'zap' : 'cpu', 14), h('span', device)) : null,
        choices, prog, h('div.row', go)));
      stage.append(card);
      let timer = null;
      if (running) queueMicrotask(() => start());
      async function start() {
        go.disabled = true; prog.hidden = false; choices.querySelectorAll('input').forEach((i) => { i.disabled = true; });
        try { await platform.api('/api/image/download', { id: pick }); } catch (e) { toast(e.message, { kind: 'error' }); go.disabled = false; return; }
        const poll = async () => {
          if (!card.isConnected) return;
          let ss; try { ss = await localImageStatus({ fresh: true }); } catch { timer = setTimeout(poll, 2000); return; }
          const mm = ss.models.find((x) => x.id === pick); const d = mm?.download;
          if (mm?.ready) {
            await ai.detect(); engineSel.setOptions(engineOptions()); card.remove(); makeBtn.disabled = false;
            toast(mm.name + ' is ready. Describe a picture and press Make.', { kind: 'ok', ms: 4000 }); promptBox.focus(); return;
          }
          if (d?.error) { lab.textContent = d.error; go.disabled = false; go.querySelector('span') && (go.querySelector('span').textContent = 'Try again'); choices.querySelectorAll('input').forEach((i) => { i.disabled = false; }); return; }
          const f = d?.total ? d.received / d.total : 0;
          bar.style.width = Math.round(f * 100) + '%'; lab.textContent = d?.total ? `Downloading ${mm.name}: ${Math.round(f * 100)}% of ${gb(d.total)}` : 'Starting the download…';
          timer = setTimeout(poll, 1000);
        };
        poll();
      }
      m.el.addEventListener('remove', () => clearTimeout(timer));
    }

    function remember() { settings.set('ai.imagegen', { style: st.style, aspect: st.aspect || pref.aspect || '1:1', quality: st.quality, count: st.count, negative: st.negative, engine: st.engine }); }
    function size() {
      const base = st.aspect ? IMAGE_ASPECTS.find((a) => a.id === st.aspect) : null;
      return base ? { w: base.w, h: base.h } : st.custom || { w: 1024, h: 1024 };
    }
    function fullPrompt() {
      const s = IMAGE_STYLES.find((x) => x.id === st.style);
      return [st.prompt.trim(), s?.add, opts.styleHint].filter(Boolean).join(', ');
    }
    function setBusy(on) { makeBtn.hidden = on; stopBtn.hidden = !on; progressRow.hidden = !on; promptBox.disabled = on; }
    function showChosen() {
      const r = st.results[st.chosen]; if (!r) return;
      preview.src = r.url; preview.hidden = false; placeholder.hidden = true; useBtn.disabled = false; saveBtn.disabled = false;
      thumbs.querySelectorAll('.ig-thumb').forEach((t, i) => t.classList.toggle('on', i === st.chosen));
    }
    function addResults(blobs, meta) {
      for (const b of blobs) st.results.unshift({ blob: b, url: URL.createObjectURL(b), ...meta });
      st.results = st.results.slice(0, 12); st.chosen = 0;
      clear(thumbs);
      st.results.forEach((r, i) => thumbs.append(h('button', { type: 'button', class: 'ig-thumb', title: r.prompt, onclick: () => { st.chosen = i; showChosen(); } }, h('img', { src: r.url, alt: '' }))));
      showChosen();
    }

    async function make() {
      if (st.running) return;
      if (!st.prompt.trim() && !restyle && !opts.mask) { toast('Describe the picture first.', { kind: 'warn' }); promptBox.focus(); return; }
      const sz = size(); const ctrl = new AbortController(); st.running = ctrl; setBusy(true);
      bar.style.width = '2%'; barLabel.textContent = 'Starting…';
      try {
        const extra = (await opts.beforeMake?.({ prompt: st.prompt.trim() })) || {};
        if (ctrl.signal.aborted) throw new DOMException('Cancelled', 'AbortError');
        const blobs = await ai.image({
          prompt: extra.prompt || fullPrompt() || 'the same picture', engine: st.engine || undefined, size: `${sz.w}x${sz.h}`, n: st.count,
          image: extra.image || opts.image, mask: opts.mask, mode: opts.mode, strength: extra.strength ?? (restyle ? st.strength : undefined),
          negative: [st.negative, extra.negative].filter(Boolean).join(', '), seed: st.seed >= 0 ? st.seed : undefined, quality: QUALITY[st.quality]?.scale, signal: ctrl.signal,
          onProgress: (p) => {
            bar.style.width = Math.round((p.fraction || 0) * 100) + '%'; barLabel.textContent = p.label || '';
            if (p.seed != null) st.lastSeed = p.seed;
            if (p.preview) { preview.src = p.preview; preview.hidden = false; placeholder.hidden = true; }
          },
        });
        addResults(blobs, { prompt: st.prompt, seed: st.lastSeed, width: sz.w, height: sz.h });
      } catch (e) {
        if (e.name !== 'AbortError' && !ctrl.signal.aborted) toast(e.message, { kind: 'error', ms: 8000 });
        if (st.results.length) showChosen(); else { preview.hidden = true; placeholder.hidden = false; }
      } finally { st.running = null; setBusy(false); }
    }

    async function saveChosen() {
      const r = st.results[st.chosen]; if (!r) return;
      const a = h('a', { href: r.url, download: (r.prompt || 'picture').slice(0, 40).replace(/[^\w -]+/g, '').trim().replace(/\s+/g, '-') + '.png' });
      document.body.append(a); a.click(); a.remove();
    }
    function finish() {
      const r = st.results[st.chosen]; if (!r) return;
      done = true; remember();
      resolve({ blobs: st.results.map((x) => x.blob), chosen: r.blob, prompt: r.prompt, seed: r.seed, width: r.width, height: r.height });
      m.close();
    }
  });
}
