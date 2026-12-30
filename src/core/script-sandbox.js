// Runs JavaScript that may come from anywhere (a scene file, a download, a friend) away from the app.
//
// The code runs in a Worker made inside a sandboxed iframe:
// - the iframe has an opaque origin ("null"): no cookies, storage, IndexedDB or the app's saved work;
// - its Content-Security-Policy allows no network at all (no fetch, WebSocket or importScripts from anywhere);
// - the Worker has no page to change, and a busy loop in it never freezes the app; Stop removes the frame, which ends it.
// The script talks to the app only through named calls the host allows (`api`), over a private MessageChannel.

const CSP = "default-src 'none'; script-src 'unsafe-inline' blob:; worker-src blob:";

// The frame only starts the Worker, hands it its channel and reports errors that the Worker cannot (a script that does not parse).
const FRAME = `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${CSP}"><script>
addEventListener('message', function (e) {
  var d = e.data; if (!d || d.t !== 'start' || e.ports.length < 2) return;
  var status = e.ports[0], rpc = e.ports[1], w;
  status.onmessage = function (m) { if (m.data && m.data.t === 'ping') status.postMessage({ t: 'pong' }); }; // the app checks that this frame is still alive
  try { w = new Worker(URL.createObjectURL(new Blob([d.src], { type: 'text/javascript' }))); }
  catch (err) { status.postMessage({ t: 'error', message: String(err && err.message || err) }); return; }
  w.onerror = function (ev) { ev.preventDefault(); status.postMessage({ t: 'error', message: String(ev.message || 'The script failed'), line: ev.lineno || 0, col: ev.colno || 0 }); };
  w.postMessage({ t: 'port' }, [rpc]);
}, { once: true });
<\/script>`;

/** The code the script's own lines are put into. Its line count is taken off error lines. */
function workerSource(code, names) {
  const head = `"use strict";
var __port = null, __seq = 0, __wait = new Map(), __fmt = function (v) { if (typeof v === 'string') return v; try { var s = JSON.stringify(v, function (k, x) { return typeof x === 'number' && !isFinite(x) ? String(x) : x; }); return s === undefined ? String(v) : s; } catch (e) { return String(v); } };
var __call = function (name, args) { var where = new Error(); return new Promise(function (res, rej) { var id = ++__seq; __wait.set(id, { res: res, rej: function (msg) { var e = new Error(msg); e.stack = 'Error: ' + msg + '\\n' + String(where.stack || '').split('\\n').slice(1).join('\\n'); rej(e); } }); __flush(); __port.postMessage({ t: 'call', id: id, name: name, args: args }); }); };
var __out = [], __timer = 0, __flush = function () { if (__timer) { clearTimeout(__timer); __timer = 0; } if (__out.length) { __port.postMessage({ t: 'print', lines: __out }); __out = []; } };
var __say = function (kind, args) { __out.push([kind, Array.prototype.map.call(args, __fmt).join(' ')]); if (__out.length >= 200) __flush(); else if (!__timer) __timer = setTimeout(__flush, 40); };
var print = function () { __say('out', arguments); };
var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, Math.max(0, +ms || 0)); }); };
console.log = console.info = console.debug = print; console.warn = function () { __say('warn', arguments); }; console.error = function () { __say('error', arguments); };
self.addEventListener('unhandledrejection', function (e) { e.preventDefault(); var r = e.reason; __say('error', ['A call without await failed: ' + String(r && r.message || r)]); });
var __api = ${JSON.stringify(names)}, __make = function (prefix) { var o = {}; __api.forEach(function (n) { if (prefix ? n.indexOf(prefix + '.') === 0 : n.indexOf('.') < 0) o[prefix ? n.slice(prefix.length + 1) : n] = function () { return __call(n, Array.prototype.slice.call(arguments)); }; }); return o; };
var __groups = {}; __api.forEach(function (n) { var i = n.indexOf('.'); if (i > 0) __groups[n.slice(0, i)] = 1; });
Object.keys(__groups).forEach(function (g) { self[g] = __make(g); }); Object.assign(self, __make(''));
self.onmessage = function (e) {
  if (!e.data || e.data.t !== 'port') return; __port = e.ports[0]; self.onmessage = null;
  __port.onmessage = function (m) { var d = m.data, w = d && __wait.get(d.id); if (!w) return; __wait.delete(d.id); if (d.ok) w.res(d.value); else w.rej(String(d.error)); };
  __main().then(function () { __flush(); __port.postMessage({ t: 'done' }); }, function (err) { __flush(); __port.postMessage({ t: 'error', message: String(err && err.message || err), stack: String(err && err.stack || '') }); });
};
async function __main() {
`;
  return { src: head + code + '\n}\n', offset: head.split('\n').length - 1 };
}

/**
 * Runs `code` in the sandbox.
 * api: { name: async (...args) => value } — the only things the script can ask the app to do ("scene.add" shows up as scene.add(...)).
 * print(text, kind): output; onEnd({ ok, error?, line?, stopped? }) once, when it ends.
 * Returns { stop(), done: Promise }.
 */
export function runSandboxed(code, { api = {}, print = () => {}, onEnd = () => {}, mount = document.body } = {}) {
  const names = Object.keys(api).filter((n) => /^[A-Za-z_$][\w$]*(\.[A-Za-z_$][\w$]*)?$/.test(n));
  const { src, offset } = workerSource(String(code ?? ''), names);
  const frame = document.createElement('iframe');
  frame.setAttribute('sandbox', 'allow-scripts'); // never allow-same-origin: that would give the script the app's own origin
  frame.setAttribute('aria-hidden', 'true'); frame.tabIndex = -1; frame.title = 'Script sandbox';
  frame.style.cssText = 'position:fixed;width:1px;height:1px;left:-10px;top:-10px;border:0;opacity:0;pointer-events:none';
  frame.srcdoc = FRAME;
  const status = new MessageChannel(), rpc = new MessageChannel();
  let ended = false, resolveDone;
  const done = new Promise((r) => { resolveDone = r; });
  const userLine = (line) => (line > offset ? line - offset : 0);
  // the first place in the script's own lines (not the lines put around them) that a stack names
  const fromStack = (stack) => { for (const m of String(stack || '').matchAll(/blob:[^\s)]*?:(\d+):(\d+)/g)) if (+m[1] > offset) return { line: +m[1] - offset, col: +m[2] }; return { line: 0, col: 0 }; };
  // A script cannot freeze the app with output or calls: past these it is stopped.
  const LIMITS = { perSecond: 20000, pending: 20000, lines: 5000 };
  let second = 0, inSecond = 0, pending = 0, lines = 0, cut = false;
  // The frame answers a ping every second. If it stops answering, its process ended (a script that used up its memory does
  // that when the frame runs in a process of its own, as in the desktop app): the script is over.
  let awaiting = false, pingAt = 0, beat = 0;
  const startBeat = () => { beat = setInterval(() => {
    const now = performance.now();
    if (awaiting) { if (now - pingAt > 6000) end({ ok: false, error: 'The script stopped answering (it may have used up its memory) and was stopped.' }); return; }
    awaiting = true; pingAt = now; try { status.port1.postMessage({ t: 'ping' }); } catch { /* closed */ }
  }, 1000); };
  const end = (result) => {
    if (ended) return; ended = true; clearInterval(beat);
    try { status.port1.close(); rpc.port1.close(); } catch { /* already closed */ }
    frame.remove(); onEnd(result); resolveDone(result);
  };
  status.port1.onmessage = (e) => { const d = e.data || {}; if (d.t === 'pong') { awaiting = false; return; } if (d.t === 'error') end({ ok: false, error: String(d.message || 'The script failed').replace(/^Uncaught /, '').slice(0, 2000), line: userLine(d.line), col: d.col || 0 }); };
  rpc.port1.onmessage = async (e) => {
    const d = e.data || {}; if (ended) return;
    const now = Math.floor(performance.now() / 1000); if (now !== second) { second = now; inSecond = 0; }
    if (++inSecond > LIMITS.perSecond) { end({ ok: false, error: 'The script sent too much too fast and was stopped (use await on each call).' }); return; }
    if (d.t === 'print') {
      for (const [kind, text] of (Array.isArray(d.lines) ? d.lines : []).slice(0, 500)) {
        if (++lines > LIMITS.lines) { if (!cut) { cut = true; print(`(More output was left out after ${LIMITS.lines} lines.)`, 'warn'); } break; }
        print(String(text ?? '').slice(0, 4000), kind === 'warn' || kind === 'error' ? kind : 'out');
      }
      return;
    }
    if (d.t === 'done') { end({ ok: true }); return; }
    if (d.t === 'error') { const at = fromStack(d.stack); end({ ok: false, error: String(d.message || 'The script failed').slice(0, 2000), ...at }); return; }
    if (d.t !== 'call') return;
    if (++pending > LIMITS.pending) { end({ ok: false, error: 'The script asked for too much at once and was stopped (use await on each call).' }); return; }
    const fn = Object.prototype.hasOwnProperty.call(api, d.name) && names.includes(d.name) ? api[d.name] : null;
    let reply;
    try {
      if (!fn) throw new Error(`There is no ${d.name}().`);
      const value = await fn(...(Array.isArray(d.args) ? d.args : []));
      reply = { id: d.id, ok: true, value: value === undefined ? null : JSON.parse(JSON.stringify(value)) };
    } catch (err) { reply = { id: d.id, ok: false, error: String(err?.message || err) }; }
    pending--;
    if (!ended) try { rpc.port1.postMessage(reply); } catch { /* the script has ended */ }
  };
  frame.addEventListener('load', () => {
    // '*' because the frame's origin is opaque; the message holds only the script, and the channels are private to it
    frame.contentWindow?.postMessage({ t: 'start', src }, '*', [status.port2, rpc.port2]); startBeat();
  }, { once: true });
  mount.append(frame);
  return { stop: () => end({ ok: false, stopped: true, error: 'Stopped' }), done, get running() { return !ended; } };
}
