// The runtime for Enterprise Code block apps. It runs the live preview (in a sandboxed frame), exported apps,
// and (design: true) draws screens for the designer. EnterpriseAppRuntime must stay self-contained:
// it is sent to the frame and into exported files as text, so it may not use anything from outside itself.

export function EnterpriseAppRuntime(APP, CODE, ENV) {
  ENV = ENV || {};
  const D = ENV.document || document; const W = D.defaultView || window;
  const ROOT = ENV.root || D.getElementById('app');
  const DESIGN = !!ENV.design;
  const ACCENT = APP.accent || '#4f6bff';
  const post = (m) => { if (ENV.post) return ENV.post(m); try { W.parent.postMessage(Object.assign({ __eapp: true }, m), '*'); } catch (e) { /* no parent */ } };
  const STOP = new Error('The app was stopped'); STOP.__stop = true;
  const S = { stopped: false, t0: performance.now(), screens: new Map(), current: null, recs: [], byName: new Map(), start: [], keyH: [], every: [], timers: [], keys: new Set(),
    dirty: false, speed: 'normal', lastBlock: null, pen: null, sprites: new Map(), spriteClicks: [], store: Object.assign({}, ENV.store || {}), seen: new Set(), trace: new Set() };

  /* ---------- helpers ---------- */
  const E = (tag, cls, parent) => { const e = D.createElement(tag); if (cls) e.className = cls; if (parent) parent.appendChild(e); return e; };
  const num = (v) => { if (typeof v === 'number') return isFinite(v) ? v : 0; if (typeof v === 'boolean') return v ? 1 : 0; const n = Number(String(v ?? '').trim()); return isFinite(n) ? n : 0; };
  const isNumText = (v) => typeof v === 'string' && v.trim() !== '' && isFinite(Number(v.trim()));
  const truthy = (v) => !(v === false || v === 0 || v === '' || v == null || v === 'false' || v === '0' || v === 'no');
  const lines = (v) => Array.isArray(v) ? v.map((x) => (x == null ? '' : x)) : String(v ?? '').split('\n').map((x) => x.trim()).filter((x) => x !== '');
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const frame = () => new Promise((r) => { let done = false; const go = () => { if (!done) { done = true; r(); } }; W.requestAnimationFrame(go); setTimeout(go, 40); });
  const show = (v) => (typeof v === 'number' ? String(Math.round(v * 1e6) / 1e6) : Array.isArray(v) ? v.join(', ') : v === true ? 'true' : v === false ? 'false' : String(v ?? ''));
  const say = (text) => post({ type: 'print', text: show(text) });
  const friendly = (msg) => { const e = new Error(msg); e.__friendly = true; return e; };

  /* ---------- components ---------- */
  function widthOf(el, w, inRow) {
    el.style.flex = ''; el.style.alignSelf = ''; el.style.width = ''; el.style.maxWidth = '';
    if (w === 'fill') { if (inRow) { el.style.flex = '1 1 0'; el.style.minWidth = '0'; } else el.style.alignSelf = 'stretch'; }
    else if (typeof w === 'number' || (typeof w === 'string' && /^\d+$/.test(w))) { el.style.width = num(w) + 'px'; el.style.maxWidth = '100%'; el.style.flex = '0 0 auto'; }
  }
  function make(c, inRow, screen) {
    const p = Object.assign({}, c.props);
    const rec = { id: c.id, name: c.name, type: c.type, p, el: null, h: { click: [], change: [], enter: [], pick: [] }, screen, inRow, items: [], picked: '' };
    let el;
    switch (c.type) {
      case 'button': el = E('button', 'ea-btn'); el.type = 'button'; el.addEventListener('click', () => fire(rec, 'click')); break;
      case 'label': el = E('div', 'ea-label'); el.addEventListener('click', () => fire(rec, 'click')); break;
      case 'textbox': el = E('input', 'ea-input'); el.type = 'text'; el.spellcheck = false;
        el.addEventListener('input', () => { rec.p.text = el.value; fire(rec, 'change'); });
        el.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); fire(rec, 'enter'); } }); break;
      case 'checkbox': el = E('label', 'ea-check'); rec.input = E('input', null, el); rec.input.type = 'checkbox'; rec.text = E('span', null, el);
        rec.input.addEventListener('change', () => { rec.p.checked = rec.input.checked; fire(rec, 'change'); }); break;
      case 'slider': el = E('div', 'ea-slider'); rec.input = E('input', null, el); rec.input.type = 'range'; rec.out = E('span', 'ea-slider-v', el);
        rec.input.addEventListener('input', () => { rec.p.value = Number(rec.input.value); rec.out.textContent = show(rec.p.value); fire(rec, 'change'); }); break;
      case 'dropdown': el = E('select', 'ea-select'); el.addEventListener('change', () => { rec.p.value = el.value; fire(rec, 'change'); }); break;
      case 'image': el = E('div', 'ea-img'); el.addEventListener('click', () => fire(rec, 'click')); break;
      case 'list': el = E('div', 'ea-list'); rec.items = lines(p.items); break;
      case 'canvas': el = E('div', 'ea-canvas'); rec.c1 = E('canvas', null, el); rec.c2 = E('canvas', 'ea-canvas-top', el);
        rec.pen = { x: 0, y: 0, h: 0, down: true, color: '#1f2937', size: 3, fill: '', look: 'arrow' }; rec.mouse = { x: 0, y: 0, down: false }; break;
      case 'progress': el = E('div', 'ea-progress'); rec.bar = E('div', null, el); break;
      case 'row': el = E('div', 'ea-row'); for (const ch of c.children || []) el.appendChild(make(ch, true, screen).el); break;
      case 'space': el = E('div', 'ea-space'); break;
      default: el = E('div', 'ea-label'); el.textContent = '?';
    }
    el.classList.add('ea-c'); el.dataset.id = c.id; if (DESIGN) { el.dataset.type = c.type; if (c.type === 'row') el.dataset.container = '1'; }
    rec.el = el; if (c.type === 'canvas' && !DESIGN) canvasInput(rec);
    if (DESIGN && c.type === 'canvas') { const hint = E('div', 'ea-design-hint', el); hint.textContent = '✏️ ' + c.name; }
    if (DESIGN && c.type === 'row' && !(c.children || []).length) { const ph = E('div', 'ea-row-empty', el); ph.textContent = 'Drop things here to put them side by side'; }
    apply(rec); S.recs.push(rec); if (!DESIGN) S.byName.set(c.name, rec);
    return rec;
  }
  function apply(rec) {
    const p = rec.p, el = rec.el;
    switch (rec.type) {
      case 'button': el.textContent = show(p.text); el.style.background = p.background || ACCENT; el.style.color = p.color || '#ffffff'; el.style.fontSize = num(p.fontSize) + 'px';
        el.style.borderRadius = p.shape === 'pill' ? '999px' : p.shape === 'square' ? '4px' : '12px'; el.disabled = !truthy(p.enabled); widthOf(el, p.width, rec.inRow); break;
      case 'label': el.textContent = show(p.text); el.style.color = p.color || ''; el.style.fontSize = num(p.fontSize) + 'px'; el.style.fontWeight = truthy(p.bold) ? '700' : '400';
        el.style.textAlign = p.align || 'center'; el.style.background = p.background || ''; el.classList.toggle('ea-boxed', !!p.background); widthOf(el, p.width, rec.inRow); break;
      case 'textbox': if (el.value !== String(p.text ?? '')) el.value = String(p.text ?? ''); el.placeholder = String(p.hint ?? ''); el.inputMode = p.numbers ? 'decimal' : 'text';
        el.style.fontSize = num(p.fontSize) + 'px'; el.disabled = !truthy(p.enabled); widthOf(el, p.width, rec.inRow); break;
      case 'checkbox': rec.input.checked = truthy(p.checked); rec.text.textContent = show(p.text); el.style.color = p.color || ''; el.style.fontSize = num(p.fontSize) + 'px'; rec.input.disabled = !truthy(p.enabled); break;
      case 'slider': rec.input.min = num(p.min); rec.input.max = num(p.max); rec.input.step = num(p.step) || 1; rec.input.value = num(p.value); rec.out.textContent = show(num(p.value));
        rec.input.disabled = !truthy(p.enabled); rec.input.style.accentColor = ACCENT; widthOf(el, p.width, rec.inRow); break;
      case 'dropdown': { const items = lines(p.items); el.textContent = ''; for (const it of items) { const o = E('option', null, el); o.value = it; o.textContent = it; }
        if (items.includes(String(p.value))) el.value = String(p.value); else if (items.length) { el.value = items[0]; p.value = items[0]; } el.disabled = !truthy(p.enabled); widthOf(el, p.width, rec.inRow); break; }
      case 'image': { el.textContent = ''; const size = Math.max(8, num(p.size)); el.style.width = size + 'px'; el.style.height = size + 'px'; el.style.borderRadius = truthy(p.rounded) ? Math.round(size / 6) + 'px' : '';
        const img = p.image && APP.images && APP.images[p.image]; if (img) { const i = E('img', null, el); i.src = img.data; i.alt = img.name || ''; } else { const s = E('span', 'ea-emoji', el); s.textContent = p.emoji || '🙂'; s.style.fontSize = Math.round(size * 0.8) + 'px'; } break; }
      case 'list': { el.textContent = ''; el.style.height = num(p.height) + 'px'; el.style.fontSize = num(p.fontSize) + 'px'; widthOf(el, p.width, rec.inRow);
        if (DESIGN) rec.items = lines(p.items);
        rec.items.forEach((it) => { const r = E('div', 'ea-item' + (String(it) === String(rec.picked) && rec.picked !== '' ? ' on' : ''), el); r.textContent = show(it); if (!DESIGN) r.addEventListener('click', () => { rec.picked = it; apply(rec); fire(rec, 'pick'); }); });
        if (!rec.items.length) { const r = E('div', 'ea-item ea-empty', el); r.textContent = DESIGN ? 'Empty list' : ''; } break; }
      case 'canvas': el.style.height = num(p.height) + 'px'; widthOf(el, p.width, rec.inRow); el.style.background = p.background || '#ffffff'; sizeCanvas(rec); break;
      case 'progress': rec.bar.style.width = Math.max(0, Math.min(100, (num(p.value) / (num(p.max) || 100)) * 100)) + '%'; rec.bar.style.background = p.color || ACCENT; widthOf(el, p.width, rec.inRow); break;
      case 'row': el.style.gap = num(p.gap) + 'px'; el.style.justifyContent = { start: 'flex-start', center: 'center', end: 'flex-end', between: 'space-between' }[p.align] || 'center'; break;
      case 'space': el.style.height = num(p.height) + 'px'; break;
    }
    if (p.visible === false || p.visible === 'false') el.style.display = 'none'; else if (rec.type !== 'space') el.style.display = '';
    S.dirty = true;
  }
  const KIND = {}; // prop -> kind, filled from the app's own components
  function getProp(rec, k) {
    if (rec.type === 'list' && k === 'items') return rec.items.slice();
    if (rec.type === 'list' && k === 'picked') return rec.picked;
    if (rec.type === 'list' && k === 'count') return rec.items.length;
    if (rec.type === 'textbox' && k === 'text') { const v = rec.el.value; return rec.p.numbers ? (v.trim() === '' ? '' : num(v)) : v; }
    if (rec.type === 'dropdown' && k === 'items') return lines(rec.p.items);
    const v = rec.p[k];
    if (rec.type === 'label' && k === 'text' && isNumText(show(v))) return Number(show(v)); // numbers you put in a Text come back as numbers
    return v;
  }
  function setProp(rec, k, v) {
    if (!(k in rec.p) && !(rec.type === 'list' && k === 'items')) throw friendly(`${rec.name} has no “${k}”.`);
    if (rec.type === 'list' && k === 'items') { rec.items = Array.isArray(v) ? v.slice() : lines(v); if (!rec.items.includes(rec.picked)) rec.picked = ''; apply(rec); return; }
    if (rec.type === 'dropdown' && k === 'items') v = Array.isArray(v) ? v.join('\n') : String(v ?? '');
    const kind = KIND[rec.type + '.' + k] || 'text';
    rec.p[k] = kind === 'number' ? num(v) : kind === 'bool' ? truthy(v) : kind === 'text' || kind === 'longtext' ? show(v) : v;
    apply(rec);
  }
  function apiFor(rec) {
    const api = {};
    for (const k of Object.keys(rec.p)) Object.defineProperty(api, k, { get: () => getProp(rec, k), set: (v) => setProp(rec, k, v), enumerable: true, configurable: true });
    Object.defineProperty(api, 'name', { value: rec.name });
    const on = (ev) => (fn) => { if (typeof fn === 'function') rec.h[ev].push(fn); };
    api.onClick = on('click'); api.onChange = on('change'); api.onEnter = on('enter'); api.onPick = on('pick');
    api.show = () => setProp(rec, 'visible', true); api.hide = () => setProp(rec, 'visible', false);
    if (rec.type === 'list') {
      api.add = (x) => { rec.items.push(x); apply(rec); }; api.clear = () => { rec.items = []; rec.picked = ''; apply(rec); };
      api.remove = (x) => { const i = rec.items.findIndex((y) => String(y) === String(x)); if (i >= 0) rec.items.splice(i, 1); if (String(rec.picked) === String(x)) rec.picked = ''; apply(rec); };
    }
    if (rec.type === 'textbox') { api.clear = () => setProp(rec, 'text', ''); api.focus = () => rec.el.focus(); }
    if (rec.type === 'canvas') {
      Object.defineProperty(api, 'mouseX', { get: () => Math.round(rec.mouse.x) }); Object.defineProperty(api, 'mouseY', { get: () => Math.round(rec.mouse.y) });
      Object.defineProperty(api, 'mouseDown', { get: () => rec.mouse.down });
    }
    rec.api = api; return api;
  }
  function fire(rec, ev) {
    if (DESIGN || S.stopped) return;
    post({ type: 'event', name: rec.name, event: ev });
    for (const fn of rec.h[ev] || []) run(fn);
  }
  function run(fn, ...args) { Promise.resolve().then(() => fn(...args)).catch(report); }
  function report(e) {
    if (!e || e.__stop || S.stopped) return;
    const msg = e.__friendly ? e.message : explain(e);
    post({ type: 'error', message: msg, raw: String(e && e.message || e), blockId: S.lastBlock });
    if (!ENV.post && !ENV.quietErrors) toast('Something went wrong: ' + msg, true);
  }
  function explain(e) {
    const m = String(e && e.message || e);
    let r;
    if ((r = m.match(/^(\w+) is not defined/))) return `The program used “${r[1]}”, but nothing has that name. Was it renamed or deleted?`;
    if ((r = m.match(/reading '([^']+)'/))) return `Something was empty when the program tried to use its “${r[1]}”.`;
    if ((r = m.match(/setting '([^']+)'/))) return `Something was empty when the program tried to change its “${r[1]}”.`;
    if ((r = m.match(/([\w.$]+) is not a function/))) return `“${r[1]}” can't be used like that.`;
    if (/call stack/i.test(m)) return 'A function kept calling itself and never stopped.';
    return m;
  }

  /* ---------- screens ---------- */
  function buildScreen(s) {
    const root = E('div', 'ea-screen'); root.dataset.screen = s.id;
    const title = E('div', 'ea-title', root); const body = E('div', 'ea-body', root);
    const rec = { id: s.id, name: s.name, s: Object.assign({}, s), root, title, body, open: [] };
    const paint = () => { root.style.background = rec.s.background || '#ffffff'; title.textContent = rec.s.title || ''; title.style.display = rec.s.title ? '' : 'none'; title.style.background = ACCENT;
      body.style.gap = num(rec.s.gap) + 'px'; body.style.padding = num(rec.s.padding) + 'px'; body.style.justifyContent = rec.s.align === 'center' ? 'center' : 'flex-start'; };
    rec.paint = paint; paint();
    for (const c of s.components || []) body.appendChild(make(c, false, rec).el);
    if (DESIGN && !(s.components || []).length) { const hint = E('div', 'ea-design-empty', body); hint.textContent = 'Drag things here from the left'; }
    S.screens.set(s.id, rec); return rec;
  }
  function screenApi(rec) {
    const api = { name: rec.name, onOpen: (fn) => { if (typeof fn === 'function') rec.open.push(fn); } };
    for (const k of ['title', 'background']) Object.defineProperty(api, k, { get: () => rec.s[k], set: (v) => { rec.s[k] = show(v); rec.paint(); S.dirty = true; }, enumerable: true });
    rec.api = api; return api;
  }
  function goTo(target) {
    const rec = target && target.name && [...S.screens.values()].find((r) => r.name === target.name) || S.screens.get(target) || [...S.screens.values()].find((r) => r.name === target);
    if (!rec) throw friendly('There is no screen like that.');
    if (S.current === rec) return;
    for (const r of S.screens.values()) r.root.style.display = r === rec ? '' : 'none';
    S.current = rec; S.pen = null; S.dirty = true;
    for (const c of S.recs) if (c.type === 'canvas' && c.screen === rec) sizeCanvas(c);
    if (!DESIGN) { post({ type: 'event', name: rec.name, event: 'open' }); for (const fn of rec.open) run(fn); }
  }

  /* ---------- drawing area: pen and sprites ---------- */
  function sizeCanvas(rec) {
    if (!rec.c1) return; const w = Math.round(rec.el.clientWidth), h = Math.round(num(rec.p.height));
    if (!w || !h) return; const dpr = Math.min(2, W.devicePixelRatio || 1);
    if (rec.w === w && rec.h === h) return;
    const old = rec.w ? rec.c1 : null; let keep = null;
    if (old) { keep = D.createElement('canvas'); keep.width = old.width; keep.height = old.height; keep.getContext('2d').drawImage(old, 0, 0); }
    for (const c of [rec.c1, rec.c2]) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); c.style.width = w + 'px'; c.style.height = h + 'px'; }
    rec.w = w; rec.h = h; rec.dpr = dpr; rec.g = rec.c1.getContext('2d'); rec.t = rec.c2.getContext('2d');
    if (keep) rec.g.drawImage(keep, 0, 0, keep.width, keep.height, (rec.c1.width - keep.width) / 2, (rec.c1.height - keep.height) / 2, keep.width, keep.height);
    drawTop(rec);
  }
  const X = (rec, x) => rec.w / 2 + x, Y = (rec, y) => rec.h / 2 - y;
  function canvasInput(rec) {
    const at = (e) => { const b = rec.el.getBoundingClientRect(); rec.mouse.x = e.clientX - b.left - b.width / 2; rec.mouse.y = b.height / 2 - (e.clientY - b.top); };
    rec.el.addEventListener('pointermove', at);
    rec.el.addEventListener('pointerdown', (e) => { at(e); rec.mouse.down = true; });
    W.addEventListener('pointerup', () => { rec.mouse.down = false; });
    rec.el.addEventListener('click', (e) => {
      at(e); fire(rec, 'click');
      const hit = [...S.sprites.values()].reverse().find((s) => s.canvas === rec && s.visible && Math.hypot(s.x - rec.mouse.x, s.y - rec.mouse.y) < s.size * 0.55);
      if (hit) for (const h of S.spriteClicks) if (h.name === hit.name) run(h.fn);
    });
  }
  function needCanvas() {
    if (S.pen && S.pen.screen === S.current) return S.pen;
    const c = S.recs.find((r) => r.type === 'canvas' && r.screen === S.current) || S.recs.find((r) => r.type === 'canvas');
    if (!c) throw friendly('Add a Drawing area to the screen to use the pen and sprites.');
    if (!c.w) sizeCanvas(c); S.pen = c; return c;
  }
  function line(rec, x1, y1, x2, y2) { const g = rec.g; if (!g) return; const d = rec.dpr; g.save(); g.scale(d, d); g.strokeStyle = rec.pen.color; g.lineWidth = rec.pen.size; g.lineCap = 'round'; g.beginPath(); g.moveTo(X(rec, x1), Y(rec, y1)); g.lineTo(X(rec, x2), Y(rec, y2)); g.stroke(); g.restore(); }
  function shape(rec, fn) { const g = rec.g; if (!g) return; g.save(); g.scale(rec.dpr, rec.dpr); fn(g); g.restore(); S.dirty = true; }
  const penLooks = { arrow: null, turtle: '🐢', rocket: '🚀', pencil: '✏️', cat: '🐱', bee: '🐝', none: '' };
  function drawTop(rec) {
    const t = rec.t; if (!t) return; t.setTransform(1, 0, 0, 1, 0, 0); t.clearRect(0, 0, rec.c2.width, rec.c2.height); t.scale(rec.dpr, rec.dpr);
    for (const s of S.sprites.values()) {
      if (s.canvas !== rec || !s.visible) continue;
      t.save(); t.translate(X(rec, s.x), Y(rec, s.y)); t.font = `${s.size}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`; t.textAlign = 'center'; t.textBaseline = 'middle';
      if (s.img) { const im = s.img; const k = s.size / Math.max(im.width, im.height); t.drawImage(im, -im.width * k / 2, -im.height * k / 2, im.width * k, im.height * k); } else t.fillText(s.look, 0, 0);
      t.restore();
      if (s.sayText && performance.now() < s.sayUntil) bubble(t, X(rec, s.x), Y(rec, s.y) - s.size * 0.6, s.sayText);
    }
    const p = rec.pen;
    if (truthy(rec.p.turtle) && p.look !== 'none') {
      t.save(); t.translate(X(rec, p.x), Y(rec, p.y));
      if (p.look === 'arrow' || !penLooks[p.look]) { t.rotate(p.h * Math.PI / 180); t.beginPath(); t.moveTo(0, -11); t.lineTo(8, 8); t.lineTo(0, 4); t.lineTo(-8, 8); t.closePath(); t.fillStyle = p.color; t.strokeStyle = '#ffffff'; t.lineWidth = 2; t.stroke(); t.fill(); }
      else { t.rotate(p.h * Math.PI / 180); t.font = '28px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif'; t.textAlign = 'center'; t.textBaseline = 'middle'; t.fillText(penLooks[p.look], 0, 0); }
      t.restore();
    }
  }
  function bubble(t, x, y, text) {
    t.save(); t.font = '600 14px system-ui, sans-serif'; const w = Math.min(220, t.measureText(text).width + 18), h = 28;
    t.fillStyle = '#ffffff'; t.strokeStyle = 'rgba(0,0,0,.25)'; t.lineWidth = 1.5; t.beginPath(); t.roundRect(x - w / 2, y - h - 8, w, h, 10); t.moveTo(x - 6, y - 8); t.lineTo(x, y); t.lineTo(x + 6, y - 8); t.fill(); t.stroke();
    t.fillStyle = '#111827'; t.textAlign = 'center'; t.textBaseline = 'middle'; t.fillText(text.length > 28 ? text.slice(0, 27) + '…' : text, x, y - h / 2 - 8); t.restore();
  }
  function loopTop() { if (S.stopped) return; for (const r of S.recs) if (r.type === 'canvas' && r.screen === S.current && r.w) drawTop(r); W.requestAnimationFrame(loopTop); }

  const pen = {
    use(area) { const r = area && S.byName.get(area.name); if (!r || r.type !== 'canvas') throw friendly('Pick a Drawing area to draw on.'); if (!r.w) sizeCanvas(r); S.pen = r; },
    forward(n) { const r = needCanvas(), p = r.pen; const a = p.h * Math.PI / 180; const nx = p.x + num(n) * Math.sin(a), ny = p.y + num(n) * Math.cos(a); if (p.down) line(r, p.x, p.y, nx, ny); p.x = nx; p.y = ny; S.dirty = true; return tick(); },
    back(n) { return pen.forward(-num(n)); },
    turnRight(d) { const p = needCanvas().pen; p.h = (((p.h + num(d)) % 360) + 360) % 360; S.dirty = true; return tick(); },
    turnLeft(d) { return pen.turnRight(-num(d)); },
    goTo(x, y) { const r = needCanvas(), p = r.pen; if (p.down) line(r, p.x, p.y, num(x), num(y)); p.x = num(x); p.y = num(y); S.dirty = true; return tick(); },
    setHeading(d) { needCanvas().pen.h = ((num(d) % 360) + 360) % 360; S.dirty = true; return tick(); },
    home() { const r = needCanvas(), p = r.pen; if (p.down) line(r, p.x, p.y, 0, 0); p.x = 0; p.y = 0; p.h = 0; S.dirty = true; return tick(); },
    up() { needCanvas().pen.down = false; }, down() { needCanvas().pen.down = true; },
    setColor(c) { needCanvas().pen.color = String(c || '#1f2937'); S.dirty = true; },
    setSize(n) { needCanvas().pen.size = Math.max(0.5, num(n)); },
    setFill(c) { needCanvas().pen.fill = c ? String(c) : ''; },
    look(l) { needCanvas().pen.look = String(l || 'arrow'); S.dirty = true; },
    circle(rad) { const r = needCanvas(), p = r.pen; shape(r, (g) => { g.beginPath(); g.arc(X(r, p.x), Y(r, p.y), Math.abs(num(rad)), 0, Math.PI * 2); if (p.fill) { g.fillStyle = p.fill; g.fill(); } g.strokeStyle = p.color; g.lineWidth = p.size; g.stroke(); }); return tick(); },
    rectangle(w, h) { const r = needCanvas(), p = r.pen; shape(r, (g) => { const ww = num(w), hh = num(h); g.beginPath(); g.rect(X(r, p.x) - ww / 2, Y(r, p.y) - hh / 2, ww, hh); if (p.fill) { g.fillStyle = p.fill; g.fill(); } g.strokeStyle = p.color; g.lineWidth = p.size; g.stroke(); }); return tick(); },
    dot(size) { const r = needCanvas(), p = r.pen; shape(r, (g) => { g.beginPath(); g.arc(X(r, p.x), Y(r, p.y), Math.max(0.5, num(size) / 2), 0, Math.PI * 2); g.fillStyle = p.color; g.fill(); }); return tick(); },
    write(text, size) { const r = needCanvas(), p = r.pen; shape(r, (g) => { g.font = `600 ${Math.max(6, num(size) || 20)}px system-ui, sans-serif`; g.fillStyle = p.color; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(show(text), X(r, p.x), Y(r, p.y)); }); return tick(); },
    stamp(emoji, size) { const r = needCanvas(), p = r.pen; shape(r, (g) => { g.font = `${Math.max(6, num(size) || 40)}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(emoji), X(r, p.x), Y(r, p.y)); }); return tick(); },
    clear() { const r = needCanvas(); if (!r.g) return; r.g.setTransform(1, 0, 0, 1, 0, 0); r.g.clearRect(0, 0, r.c1.width, r.c1.height); S.dirty = true; },
    get x() { return Math.round(needCanvas().pen.x * 100) / 100; }, get y() { return Math.round(needCanvas().pen.y * 100) / 100; }, get heading() { return needCanvas().pen.h; },
    get speed() { return S.speed; }, set speed(v) { S.speed = ['slow', 'normal', 'fast', 'instant'].includes(v) ? v : 'normal'; },
  };

  function spriteApi(s) {
    const r = s.canvas; const api = {};
    const prop = (k, get, set) => Object.defineProperty(api, k, { get, set, enumerable: true });
    prop('x', () => Math.round(s.x * 100) / 100, (v) => { s.x = num(v); S.dirty = true; }); prop('y', () => Math.round(s.y * 100) / 100, (v) => { s.y = num(v); S.dirty = true; });
    prop('size', () => s.size, (v) => { s.size = Math.max(4, num(v)); S.dirty = true; }); prop('direction', () => s.dir, (v) => { s.dir = ((num(v) % 360) + 360) % 360; S.dirty = true; });
    prop('look', () => s.look, (v) => { setLook(s, v); S.dirty = true; }); prop('visible', () => s.visible, (v) => { s.visible = truthy(v); S.dirty = true; });
    Object.defineProperty(api, 'name', { value: s.name });
    api.goTo = (x, y) => { s.x = num(x); s.y = num(y); S.dirty = true; };
    api.moveBy = (dx, dy) => { s.x += num(dx); s.y += num(dy); S.dirty = true; };
    api.forward = (n) => { const a = s.dir * Math.PI / 180; s.x += num(n) * Math.sin(a); s.y += num(n) * Math.cos(a); S.dirty = true; };
    api.turn = (d) => { s.dir = (((s.dir + num(d)) % 360) + 360) % 360; S.dirty = true; };
    api.pointTowards = (other) => { const o = other === 'mouse' ? { x: r.mouse.x, y: r.mouse.y } : getSprite(other); s.dir = ((Math.atan2(o.x - s.x, o.y - s.y) * 180 / Math.PI) + 360) % 360; S.dirty = true; };
    api.touching = (other) => {
      if (!s.visible) return false;
      if (other === 'edge') return api.touchingEdge();
      if (other === 'mouse') return Math.hypot(r.mouse.x - s.x, r.mouse.y - s.y) < s.size * 0.5;
      const o = S.sprites.get(String(other)); if (!o || !o.visible || o === s) return false;
      return Math.hypot(o.x - s.x, o.y - s.y) < (o.size + s.size) * 0.4;
    };
    api.touchingEdge = () => { const hw = r.w / 2, hh = r.h / 2, m = s.size * 0.45; return s.x - m < -hw || s.x + m > hw || s.y - m < -hh || s.y + m > hh; };
    api.bounceOnEdge = () => { const hw = r.w / 2, hh = r.h / 2, m = s.size * 0.45; let b = false;
      if (s.x - m < -hw) { s.x = -hw + m; s.dir = (360 - s.dir) % 360; b = true; } else if (s.x + m > hw) { s.x = hw - m; s.dir = (360 - s.dir) % 360; b = true; }
      if (s.y - m < -hh) { s.y = -hh + m; s.dir = (540 - s.dir) % 360; b = true; } else if (s.y + m > hh) { s.y = hh - m; s.dir = (540 - s.dir) % 360; b = true; }
      if (b) S.dirty = true; return b; };
    api.distanceTo = (other) => { const o = other === 'mouse' ? r.mouse : getSprite(other); return Math.round(Math.hypot(o.x - s.x, o.y - s.y) * 100) / 100; };
    api.say = (text, secs) => { s.sayText = show(text); s.sayUntil = performance.now() + (secs == null ? 2 : num(secs)) * 1000; S.dirty = true; };
    api.remove = () => { S.sprites.delete(s.name); S.dirty = true; };
    s.api = api; return api;
  }
  function setLook(s, v) {
    const img = APP.images && APP.images[v];
    if (img) { s.look = v; s.img = new W.Image(); s.img.src = img.data; } else { s.look = String(v || '⭐'); s.img = null; }
  }
  function getSprite(name) { const s = S.sprites.get(String(name)); if (!s) throw friendly(`There is no sprite called “${name}” yet. Make it first with the “make sprite” block.`); return s.api; }
  const sprite = (name) => getSprite(name);
  sprite.make = (name, look, x, y) => {
    const r = needCanvas(); const key = String(name || 'sprite');
    const s = S.sprites.get(key) || { name: key, size: 48, dir: 90, visible: true, sayText: '', sayUntil: 0 };
    s.canvas = r; s.x = num(x); s.y = num(y); s.visible = true; setLook(s, look); S.sprites.delete(key); S.sprites.set(key, s); S.dirty = true;
    return spriteApi(s);
  };
  sprite.exists = (name) => S.sprites.has(String(name));
  sprite.onClick = (name, fn) => { if (typeof fn === 'function') S.spriteClicks.push({ name: String(name), fn }); };
  sprite.removeAll = () => { S.sprites.clear(); S.dirty = true; };

  /* ---------- sound ---------- */
  let AC = null; const ac = () => { if (!AC) { const A = W.AudioContext || W.webkitAudioContext; AC = A ? new A() : null; } if (AC && AC.state === 'suspended') AC.resume(); return AC; };
  function tone(f, t, dur, type, vol, f2) { const a = ac(); if (!a) return; const o = a.createOscillator(), g = a.createGain(); o.type = type || 'sine'; o.frequency.setValueAtTime(f, t); if (f2) o.frequency.exponentialRampToValueAtTime(Math.max(20, f2), t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol || 0.25, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); o.connect(g).connect(a.destination); o.start(t); o.stop(t + dur + 0.05); }
  function noise(t, dur, vol, fc) { const a = ac(); if (!a) return; const b = a.createBuffer(1, Math.ceil(a.sampleRate * dur), a.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
    const s = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain(); s.buffer = b; f.type = 'lowpass'; f.frequency.value = fc || 2400; g.gain.value = vol || 0.3; s.connect(f).connect(g).connect(a.destination); s.start(t); }
  const SFX = {
    pop: (t) => tone(600, t, 0.09, 'sine', 0.3, 1300), click: (t) => tone(1500, t, 0.03, 'square', 0.12),
    coin: (t) => { tone(988, t, 0.08, 'square', 0.15); tone(1319, t + 0.08, 0.28, 'square', 0.15); }, jump: (t) => tone(260, t, 0.25, 'square', 0.16, 820),
    hit: (t) => { noise(t, 0.18, 0.4, 1200); tone(160, t, 0.15, 'sawtooth', 0.15, 60); }, laser: (t) => tone(1600, t, 0.22, 'sawtooth', 0.12, 180),
    powerup: (t) => [523, 659, 784, 1047].forEach((f, i) => tone(f, t + i * 0.07, 0.14, 'square', 0.13)), win: (t) => [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, t + i * 0.11, 0.3, 'triangle', 0.25)),
    lose: (t) => [392, 330, 262, 196].forEach((f, i) => tone(f, t + i * 0.16, 0.3, 'triangle', 0.25)), bell: (t) => { tone(1568, t, 1.4, 'sine', 0.22); tone(3136, t, 0.7, 'sine', 0.06); },
    whoosh: (t) => noise(t, 0.4, 0.35, 900), drum: (t) => { tone(150, t, 0.3, 'sine', 0.7, 45); noise(t, 0.05, 0.15, 3000); },
  };
  const NOTE = (n) => { const m = String(n).match(/^([A-Ga-g])(#|b)?(\d)$/); if (!m) return num(n) || 440; const k = { c: -9, d: -7, e: -5, f: -4, g: -2, a: 0, b: 2 }[m[1].toLowerCase()] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + (Number(m[3]) - 4) * 12; return 440 * Math.pow(2, k / 12); };
  const sound = {
    play(name) { const a = ac(); if (!a) return; (SFX[name] || SFX.pop)(a.currentTime + 0.01); },
    async note(n, beats) { const a = ac(); const dur = Math.max(0.05, num(beats) * 0.5); if (a) { const t = a.currentTime + 0.01; tone(NOTE(n), t, dur * 0.95, 'triangle', 0.3); tone(NOTE(n) * 2, t, dur * 0.5, 'sine', 0.05); } await wait(dur); },
    speak(text) { try { const u = new W.SpeechSynthesisUtterance(show(text)); W.speechSynthesis.cancel(); W.speechSynthesis.speak(u); } catch (e) { /* no voices */ } },
  };

  /* ---------- memory (remembered between runs) ---------- */
  const storage = {
    save(key, value) { key = show(key); S.store[key] = value; post({ type: 'store', key, value }); try { if (!ENV.store) W.localStorage.setItem('eapp:' + APP.name + ':' + key, JSON.stringify(value)); } catch (e) { /* not allowed here */ } },
    load(key) { key = show(key); if (key in S.store) return S.store[key]; try { const v = W.localStorage.getItem('eapp:' + APP.name + ':' + key); if (v != null) return JSON.parse(v); } catch (e) { /* not allowed here */ } return ''; },
    forget(key) { key = show(key); delete S.store[key]; post({ type: 'store', key, value: undefined }); try { W.localStorage.removeItem('eapp:' + APP.name + ':' + key); } catch (e) { /* not allowed here */ } },
  };

  /* ---------- messages and questions ---------- */
  function toast(text, bad) { const t = E('div', 'ea-toast' + (bad ? ' bad' : ''), ROOT); t.textContent = show(text); setTimeout(() => t.classList.add('out'), Math.min(6000, 1800 + show(text).length * 45)); setTimeout(() => t.remove(), Math.min(6400, 2200 + show(text).length * 45)); }
  function ask(question) {
    return new Promise((resolve, reject) => {
      if (S.stopped) return reject(STOP);
      const back = E('div', 'ea-ask', ROOT); const card = E('div', 'ea-ask-card', back); const q = E('div', 'ea-ask-q', card); q.textContent = show(question);
      const inp = E('input', 'ea-input', card); inp.spellcheck = false; const ok = E('button', 'ea-btn', card); ok.type = 'button'; ok.textContent = 'OK'; ok.style.background = ACCENT;
      const done = () => { const v = inp.value; back.remove(); post({ type: 'event', name: 'ask', event: 'answer' }); resolve(isNumText(v) ? Number(v.trim()) : v); };
      ok.addEventListener('click', done); inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') done(); e.stopPropagation(); }); setTimeout(() => inp.focus(), 30);
      S.asks = (S.asks || []).concat([() => { back.remove(); reject(STOP); }]);
    });
  }

  /* ---------- time, loops and the app ---------- */
  async function wait(s) { if (S.stopped) throw STOP; await sleep(Math.max(0, num(s)) * 1000); if (S.stopped) throw STOP; S.slice = performance.now(); }
  let fastCount = 0;
  async function tick() {
    if (S.stopped) throw STOP;
    const now = performance.now();
    if (S.dirty && S.speed !== 'instant') {
      S.dirty = false;
      if (S.speed === 'fast' && ++fastCount % 12) { if (now - S.slice > 30) { await sleep(0); S.slice = performance.now(); } }
      else { await (S.speed === 'slow' ? sleep(140) : frame()); S.slice = performance.now(); }
    } else if (now - (S.slice || 0) > 30) { await sleep(0); S.slice = performance.now(); }
    if (S.stopped) throw STOP;
  }
  function $b(id) { S.lastBlock = id; if (ENV.trace) S.trace.add(id); }
  const keyName = (k) => (k && k.length === 1 ? k.toLowerCase() : k);
  const app = {
    onStart(fn) { if (typeof fn === 'function') S.start.push(fn); },
    onKey(key, fn) { if (typeof fn === 'function') S.keyH.push({ key: keyName(key), fn }); },
    every(secs, fn) { if (typeof fn === 'function') S.every.push({ secs: Math.max(0.02, num(secs)), fn }); },
    goTo(screen) { goTo(screen); },
    message(text) { toast(text); },
    print(v) { say(v); },
    stop() { stopAll(); throw STOP; },
    isKeyDown(k) { k = keyName(k); return k === 'any' ? S.keys.size > 0 : S.keys.has(k); },
    get seconds() { return Math.round((performance.now() - S.t0) / 10) / 100; },
    now(part) { const d = new Date(); return { hour: d.getHours(), minute: d.getMinutes(), second: d.getSeconds(), year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate(), weekday: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][d.getDay()] }[part] ?? d.toLocaleTimeString(); },
    randomColor() { return '#' + Math.floor(Math.random() * 0xffffff).toString(16).padStart(6, '0'); },
  };
  function stopAll() {
    if (S.stopped) return; S.stopped = true; for (const t of S.timers) clearInterval(t); S.timers = [];
    for (const f of S.asks || []) f(); try { W.speechSynthesis && W.speechSynthesis.cancel(); } catch (e) { /* none */ } try { AC && AC.close(); } catch (e) { /* none */ }
    post({ type: 'stopped' });
  }

  /* ---------- design mode: draw screens for the designer and stop there ---------- */
  for (const c of [].concat(...(APP.screens || []).map((s) => flat(s.components)))) for (const k of Object.keys(c.props || {})) KIND[c.type + '.' + k] = typeof c.props[k] === 'number' ? 'number' : typeof c.props[k] === 'boolean' ? 'bool' : 'text';
  function flat(list) { const out = []; for (const c of list || []) { out.push(c); if (c.children) out.push(...flat(c.children)); } return out; }
  if (DESIGN) {
    return {
      render(screenId) { S.recs = []; S.screens.clear(); const s = (APP.screens || []).find((x) => x.id === screenId) || APP.screens[0]; const rec = buildScreen(s); rec.root.style.display = ''; S.current = rec;
        for (const f of rec.root.querySelectorAll('input, select, textarea, button')) { f.tabIndex = -1; if (f.tagName === 'INPUT' || f.tagName === 'TEXTAREA') f.readOnly = true; }
        requestAnimationFrame(() => { for (const c of S.recs) if (c.type === 'canvas') { sizeCanvas(c); drawTop(c); } }); return rec.root; },
    };
  }

  /* ---------- run ---------- */
  ROOT.textContent = ''; ROOT.classList.add('ea-app');
  for (const s of APP.screens || []) ROOT.appendChild(buildScreen(s).root);
  const names = {}; for (const r of S.recs) names[r.name] = apiFor(r); for (const r of S.screens.values()) names[r.name] = screenApi(r);
  W.addEventListener('keydown', (e) => {
    if (S.stopped || (e.target && /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName))) return;
    const k = keyName(e.key); S.keys.add(k);
    if (!e.repeat) post({ type: 'event', name: 'key', event: e.key });
    const hs = S.keyH.filter((h) => h.key === k || h.key === 'any'); if (hs.length || [' ', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) e.preventDefault();
    if (!e.repeat || hs.length) for (const h of hs) run(h.fn);
  });
  W.addEventListener('keyup', (e) => S.keys.delete(keyName(e.key)));
  W.addEventListener('blur', () => S.keys.clear());
  W.addEventListener('message', (e) => { if (e.data && e.data.__eapp && e.data.type === 'stop') stopAll(); });
  W.addEventListener('resize', () => { for (const c of S.recs) if (c.type === 'canvas' && c.screen === S.current) { c.w = 0; sizeCanvas(c); } });
  const first = S.screens.get((APP.screens[0] || {}).id); for (const r of S.screens.values()) r.root.style.display = r === first ? '' : 'none'; S.current = first;
  if (ENV.trace) setInterval(() => { if (S.trace.size) { post({ type: 'trace', ids: [...S.trace] }); S.trace.clear(); } }, 150);
  const API = Object.assign({}, names, { app, pen, sound, storage, sprite, ask, wait, tick, num, $b, $err: report });
  try {
    if (typeof CODE === 'function') CODE(API); // code files: function myApp({ app, pen, Button1, … }) { … }
    else new Function(...Object.keys(API), '"use strict";\n' + (CODE || ''))(...Object.values(API));
  } catch (e) { report(e); }
  W.requestAnimationFrame(() => {
    for (const c of S.recs) if (c.type === 'canvas') sizeCanvas(c);
    for (const fn of S.start) run(fn);
    if (first) for (const fn of first.open) run(fn);
    for (const t of S.every) { let busy = false; S.timers.push(setInterval(() => { if (busy || S.stopped) return; busy = true; Promise.resolve().then(t.fn).catch(report).finally(() => { busy = false; }); }, t.secs * 1000)); }
    loopTop(); post({ type: 'ready' });
  });
  return { stop: stopAll };
}

/** Styles for block apps (scoped to .ea-app), shared by the preview, exported apps and the designer. */
export const APP_CSS = `
.ea-app{position:relative;width:100%;height:100%;overflow:hidden;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#1f2937;-webkit-font-smoothing:antialiased}
.ea-app *{box-sizing:border-box}
.ea-screen{position:absolute;inset:0;display:flex;flex-direction:column}
.ea-title{flex:none;color:#fff;font-weight:700;font-size:18px;padding:14px 18px;letter-spacing:.2px}
.ea-body{flex:1;display:flex;flex-direction:column;align-items:center;overflow:auto;min-height:0}
.ea-c{flex:none;max-width:100%}
.ea-btn{border:0;cursor:pointer;font:inherit;font-weight:650;padding:.62em 1.25em;line-height:1.2;box-shadow:0 1px 2px rgba(0,0,0,.12);transition:transform .06s,filter .15s}
.ea-btn:hover{filter:brightness(1.07)}.ea-btn:active{transform:translateY(1px) scale(.98)}.ea-btn:disabled{opacity:.45;cursor:default;transform:none}
.ea-label{white-space:pre-wrap;word-break:break-word;line-height:1.35}
.ea-label.ea-boxed{padding:10px 14px;border-radius:12px}
.ea-input{font:inherit;padding:.55em .8em;border:1.5px solid #cbd5e1;border-radius:10px;background:#fff;color:#111827;outline:none;min-width:0}
.ea-input:focus{border-color:#6b8cff;box-shadow:0 0 0 3px rgba(79,107,255,.18)}
.ea-check{display:flex;align-items:center;gap:10px;cursor:pointer;user-select:none}
.ea-check input{width:20px;height:20px;accent-color:#4f6bff}
.ea-slider{display:flex;align-items:center;gap:10px;min-width:160px}
.ea-slider input{flex:1;min-width:0}.ea-slider-v{min-width:2.5em;text-align:right;font-variant-numeric:tabular-nums;font-weight:600}
.ea-select{font:inherit;padding:.5em .7em;border:1.5px solid #cbd5e1;border-radius:10px;background:#fff;color:#111827}
.ea-img{display:flex;align-items:center;justify-content:center;overflow:hidden;cursor:default}
.ea-img img{width:100%;height:100%;object-fit:contain}.ea-emoji{line-height:1;font-family:"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif}
.ea-list{overflow:auto;border:1.5px solid #e2e8f0;border-radius:12px;background:#fff;min-width:160px}
.ea-item{padding:.6em .9em;border-bottom:1px solid #f1f5f9;cursor:pointer}.ea-item:hover{background:#f8fafc}.ea-item.on{background:#e0e7ff;font-weight:600}.ea-empty{color:#94a3b8;cursor:default}
.ea-canvas{position:relative;border-radius:12px;overflow:hidden;box-shadow:inset 0 0 0 1.5px #e2e8f0;touch-action:none;min-width:120px}
.ea-canvas canvas{position:absolute;left:0;top:0}
.ea-progress{height:14px;border-radius:999px;background:#e2e8f0;overflow:hidden;min-width:120px}.ea-progress>div{height:100%;border-radius:999px;transition:width .25s}
.ea-row{display:flex;flex-direction:row;align-items:center;align-self:stretch;flex-wrap:nowrap}
.ea-space{flex:none}
.ea-toast{position:absolute;left:50%;bottom:22px;transform:translateX(-50%);max-width:86%;background:#111827;color:#fff;padding:10px 16px;border-radius:12px;font-weight:600;box-shadow:0 6px 20px rgba(0,0,0,.25);z-index:20;transition:opacity .35s;text-align:center}
.ea-toast.bad{background:#b91c1c}.ea-toast.out{opacity:0}
.ea-ask{position:absolute;inset:0;background:rgba(15,23,42,.45);display:flex;align-items:center;justify-content:center;z-index:30;padding:18px}
.ea-ask-card{background:#fff;border-radius:16px;padding:18px;width:100%;max-width:340px;display:flex;flex-direction:column;gap:12px;box-shadow:0 12px 40px rgba(0,0,0,.3)}
.ea-ask-q{font-weight:650;font-size:17px}.ea-ask-card .ea-btn{color:#fff;align-self:flex-end}
.ea-design-empty{margin:auto;color:#94a3b8;border:2px dashed #cbd5e1;border-radius:14px;padding:28px 20px;text-align:center;font-weight:600}
`;

/** One HTML page that runs an app: for the preview frame and for exported apps. */
export function appPage(app, code, { store = null, trace = false, quiet = false, title } = {}) {
  const json = (v) => JSON.stringify(v).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const env = { store, trace, quietErrors: quiet }; if (!store) delete env.store;
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title || app.name || 'App')}</title>
<style>html,body{margin:0;height:100%;background:#fff}${APP_CSS}</style></head>
<body><div id="app" class="ea-app"></div>
<script>
(${EnterpriseAppRuntime.toString()})(${json(app)}, ${json(code || '')}, ${json(env)});
</script></body></html>`;
}
