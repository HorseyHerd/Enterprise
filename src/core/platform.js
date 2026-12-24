// Platform layer. Enterprise is a desktop app (Electron) whose window talks to a built-in local
// service (server/enterprise-server.js) on 127.0.0.1. That service runs code in any language,
// starts servers, relays multiplayer, proxies AI requests and hosts the native local AI models.
// The same UI also runs in a normal browser pointed at the service (handy for development).
import { downloadBlobLocal, uid, pickFiles } from './dom.js';
import { bus } from './bus.js';
import { settings } from './settings.js';
import { native, nativeSave, nativePrint } from './native.js';

const D = window.enterpriseDesktop || null;          // exposed by desktop/preload.cjs
const S = window.__ENTERPRISE_SERVER__ || null;      // injected when a browser opens the service directly
const token = D?.token || S?.token || null;

export const platform = {
  kind: D ? 'desktop' : token ? 'browser' : 'web',
  desktop: D,
  service: token ? { token, info: null } : null,
  os: D?.platform || (/Mac/.test(navigator.platform) ? 'darwin' : /Win/.test(navigator.platform) ? 'win32' : 'linux'),
  version: D?.version || S?.version || 'dev',
  /** The Android app (web files on the phone, with a few native helpers). Its kind is 'web': there is no local service. */
  native: native.available,
  get online() { return navigator.onLine !== false; },
};

/* ---------- Local service API ---------- */
async function api(path, body, opts = {}) {
  if (!platform.service) throw new Error('The Enterprise local service is not running.');
  const res = await fetch(path, {
    method: opts.method || (body ? 'POST' : 'GET'), signal: opts.signal,
    headers: { 'content-type': 'application/json', 'x-enterprise-token': platform.service.token },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) { let msg = res.statusText; try { const j = await res.json(); msg = j.error || msg; } catch { } throw new Error(msg); }
  return opts.raw ? res : res.json();
}
platform.api = api;
platform.serviceHeaders = () => (platform.service ? { 'x-enterprise-token': platform.service.token } : {});
if (platform.service) api('/api/info').then((info) => { platform.service.info = info; bus.emit('platform:service', info); }).catch((e) => console.warn('service info', e));

/* ---------- Files ---------- */
/** Save a file. On desktop this shows the native Save dialog. */
platform.download = async function (data, filename, { filters } = {}) {
  const blob = data instanceof Blob ? data : new Blob([data]);
  if (D?.saveFile) {
    try {
      const path = await D.saveFile({ defaultPath: filename, data: new Uint8Array(await blob.arrayBuffer()), filters });
      if (path) bus.emit('toast', { message: 'Saved ' + path.split(/[\\/]/).pop(), kind: 'ok', action: D.showItemInFolder ? { label: 'Show', onClick: () => D.showItemInFolder(path) } : null });
      return !!path;
    } catch (e) { bus.emit('toast', { message: 'Could not save: ' + e.message, kind: 'error' }); return false; }
  }
  if (native.has('EnterpriseFiles')) {
    try {
      const saved = await nativeSave(blob, filename);
      if (saved) bus.emit('toast', { message: 'Saved ' + filename, kind: 'ok' });
      return saved;
    } catch (e) { bus.emit('toast', { message: 'Could not save: ' + (e?.message || e), kind: 'error' }); return false; }
  }
  downloadBlobLocal(blob, filename); return true;
};
/** Pick files to open. Returns File[] (works the same on desktop and browser). */
platform.openFiles = (opts) => pickFiles(opts);
/** Save HTML as a PDF (native PDF printing on desktop; print dialog in a browser). */
platform.savePDF = async function (html, filename = 'Document.pdf', { landscape = false, pageSize = null } = {}) {
  if (D?.printPDF) { const p = await D.printPDF({ html, defaultPath: filename, landscape, pageSize }); if (p) bus.emit('toast', { message: 'Saved ' + p.split(/[\\/]/).pop(), kind: 'ok', action: D.showItemInFolder ? { label: 'Show', onClick: () => D.showItemInFolder(p) } : null }); return !!p; }
  if (native.has('EnterprisePrint')) {
    try { return await nativePrint(html, filename, { landscape, pageSize }); }
    catch (e) { bus.emit('toast', { message: 'Could not print: ' + (e?.message || e), kind: 'error' }); return false; }
  }
  bus.emit('toast', { message: 'Choose “Save as PDF” in the print window to save it.', kind: 'info' });
  return printInFrame(html);
};
// Browsers print the page from a hidden frame where its scripts cannot run (as in the desktop app's print window).
let printFrame = null;
function printInFrame(html) {
  return new Promise((resolve) => {
    printFrame?.remove();
    const f = printFrame = document.createElement('iframe');
    f.setAttribute('sandbox', 'allow-modals allow-same-origin');
    f.setAttribute('aria-hidden', 'true'); f.tabIndex = -1;
    f.style.cssText = 'position:fixed;left:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
    f.onload = () => setTimeout(() => {
      try { f.contentWindow.focus(); f.contentWindow.print(); resolve(true); }
      catch {
        const w = window.open('', '_blank'); if (!w) { resolve(false); return; }
        w.document.write(html); w.document.close(); setTimeout(() => w.print(), 400); resolve(true);
      }
    }, 300);
    f.srcdoc = html; document.body.append(f);
  });
}
platform.pickFolder = async () => (D?.pickFile ? D.pickFile({ directory: true }) : null);
platform.openExternal = (url) => { if (D?.openExternal) D.openExternal(url); else window.open(url, '_blank', 'noopener'); };
platform.setTitle = (t) => { document.title = t; };

/* ---------- Fetch with CORS fallback through the local service ---------- */
platform.fetch = async function (url, init = {}) {
  try { return await fetch(url, init); }
  catch (e) {
    if (platform.service && /^https?:/.test(url) && !(init.body instanceof FormData) && !(init.body instanceof Blob)) return platform.proxyFetch(url, init);
    throw e;
  }
};
/** Send a request through the local service (no CORS limits). Streams the response body. */
platform.proxyFetch = async function (url, init = {}) {
  const headers = {}; new Headers(init.headers || {}).forEach((v, k) => { headers[k] = v; });
  let body = init.body; if (body && typeof body !== 'string') body = await new Response(body).text();
  return api('/api/proxy', { url, method: init.method || 'GET', headers, body }, { raw: true, signal: init.signal });
};

/* ---------- Code execution (native, any installed language) ---------- */
platform.exec = {
  get available() { return !!platform.service; },
  async run({ lang, files, entry, stdin = '', timeout = 60000, signal }) {
    if (!platform.service) throw new Error('Running this language needs the Enterprise desktop app.');
    return api('/api/run', { lang, files, entry, stdin, timeout }, { signal });
  },
  async tools() { return api('/api/tools'); },
};

/* ---------- Building apps (compile to a real program, desktop app only) ---------- */
const buildCall = (name) => (body = {}) => {
  if (!platform.service) return Promise.reject(new Error('Building apps needs the Enterprise desktop app.'));
  return api('/api/build/' + name, body);
};
platform.build = {
  get available() { return !!platform.service; },
  compilers: buildCall('compilers'), plan: buildCall('plan'), start: buildCall('start'), poll: buildCall('poll'), stop: buildCall('stop'),
  clean: buildCall('clean'), install: buildCall('install'), uninstall: buildCall('uninstall'), export: buildCall('export'), terminal: buildCall('terminal'),
  /** Save a copy of a built app where the person chooses (desktop), else into Downloads. Returns the new path or null. */
  async saveCopy({ id, path: from, name }) {
    if (platform.desktop?.saveCopy) return platform.desktop.saveCopy({ from, defaultName: name });
    const r = await api('/api/build/export', { id }); if (r.error) throw new Error(r.error); return r.path;
  },
};

/* ---------- Multiplayer transport ---------- */
// net.join(room) -> { id, kind, send(data), on(fn), onPeers(fn), peers(), leave() }
// Order: a relay server you set (internet play) > the built-in service (this computer / LAN) > same-device channel.
platform.net = {
  transports() {
    const t = [];
    if (settings.get('net.relayUrl')) t.push('relay');
    if (platform.service) t.push('service');
    t.push('local');
    return t;
  },
  async join(room, { name = 'Player', prefer } = {}) {
    for (const kind of prefer ? [prefer] : platform.net.transports()) {
      try {
        if (kind === 'relay') return await wsTransport(settings.get('net.relayUrl'), room, name, 'relay');
        if (kind === 'service') return await wsTransport(`ws://${location.host}/ws`, room, name, 'service', platform.service.token);
        if (kind === 'local') return localTransport(room, name);
      } catch (e) { console.warn('net transport failed', kind, e); }
    }
    return localTransport(room, name);
  },
};

function makeHub(kind, id) {
  const msgFns = new Set(), peerFns = new Set(); let peers = new Map();
  return {
    kind, id,
    on(fn) { msgFns.add(fn); return () => msgFns.delete(fn); },
    onPeers(fn) { peerFns.add(fn); fn([...peers.values()]); return () => peerFns.delete(fn); },
    peers: () => [...peers.values()],
    _setPeers(m) { peers = m; peerFns.forEach((f) => f([...peers.values()])); },
    _emit(from, data) { msgFns.forEach((f) => { try { f(data, from); } catch (e) { console.error(e); } }); },
  };
}

function wsTransport(base, room, name, kind, tok) {
  return new Promise((resolve, reject) => {
    const id = uid('p');
    const url = new URL(base.replace(/^http/, 'ws')); url.searchParams.set('room', room); url.searchParams.set('id', id); url.searchParams.set('name', name); if (tok) url.searchParams.set('token', tok);
    const ws = new WebSocket(url.toString()); const hub = makeHub(kind, id);
    const timer = setTimeout(() => { try { ws.close(); } catch { } reject(new Error('Connection timed out')); }, 5000);
    ws.onopen = () => { clearTimeout(timer); hub._setPeers(new Map([[id, { id, name, me: true }]])); resolve(hub); };
    ws.onerror = () => { clearTimeout(timer); reject(new Error('Could not connect')); };
    ws.onmessage = (ev) => {
      let m; try { m = JSON.parse(ev.data); } catch { return; }
      if (m.t === 'peers') { const mp = new Map(); for (const p of m.peers) mp.set(p.id, { ...p, me: p.id === id }); hub._setPeers(mp); }
      else if (m.t === 'msg' && m.from !== id) hub._emit(m.from, m.data);
    };
    ws.onclose = () => { hub._setPeers(new Map([[id, { id, name, me: true }]])); bus.emit('net:closed', { room, kind }); };
    hub.send = (data) => { if (ws.readyState === 1) ws.send(JSON.stringify({ t: 'msg', data })); };
    hub.leave = () => { try { ws.close(); } catch { } };
  });
}

function localTransport(room, name) {
  const id = uid('p'); const hub = makeHub('local', id);
  const bc = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('enterprise-net-' + room) : null;
  const peers = new Map([[id, { id, name, me: true, seen: Date.now() }]]);
  const publish = () => hub._setPeers(new Map(peers));
  const hello = () => bc?.postMessage({ t: 'hello', id, name });
  if (bc) bc.onmessage = (ev) => {
    const m = ev.data; if (!m || m.id === id) return;
    if (m.t === 'hello') { const isNew = !peers.has(m.id); peers.set(m.id, { id: m.id, name: m.name, seen: Date.now() }); if (isNew) { hello(); publish(); } }
    else if (m.t === 'bye') { peers.delete(m.id); publish(); }
    else if (m.t === 'msg') { if (!peers.has(m.id)) { peers.set(m.id, { id: m.id, name: m.name || 'Player', seen: Date.now() }); publish(); } else peers.get(m.id).seen = Date.now(); hub._emit(m.id, m.data); }
  };
  hello(); publish();
  const beat = setInterval(() => { hello(); const now = Date.now(); let changed = false; for (const [k, p] of peers) if (k !== id && now - p.seen > 6000) { peers.delete(k); changed = true; } if (changed) publish(); }, 2000);
  hub.send = (data) => bc?.postMessage({ t: 'msg', id, name, data });
  hub.leave = () => { clearInterval(beat); bc?.postMessage({ t: 'bye', id }); bc?.close(); };
  addEventListener('beforeunload', () => hub.leave());
  return hub;
}

/* ---------- Speech ---------- */
platform.speak = function (text, { voice, rate = 1 } = {}) {
  if (!('speechSynthesis' in window)) return Promise.reject(new Error('Speech is not available on this system.'));
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text); u.rate = rate;
  if (voice) { const v = speechSynthesis.getVoices().find((x) => x.name === voice); if (v) u.voice = v; }
  speechSynthesis.speak(u);
  return new Promise((r) => { u.onend = r; u.onerror = r; });
};

platform.describe = function () {
  return {
    desktop: 'Enterprise desktop app. Every feature is available: native local AI, running code in any installed language, hosting servers and LAN multiplayer.',
    browser: 'Opened in a browser through the Enterprise local service. Everything works except native file dialogs.',
    web: 'Running without the local service. AI keys work, but running other languages, servers and native local AI need the desktop app.',
  }[platform.kind];
};
