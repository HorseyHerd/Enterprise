// Enterprise's service worker, for the web app only (the desktop and Android apps load their files from the device).
// It keeps the app working without a connection: the shell is cached when the app is installed, everything else the
// first time it is used. A new version waits until the page says to switch (Enterprise asks first, so nothing open
// is lost). Requests to other sites (AI services you added keys for, for example) never pass through it.
// tools/build-web.mjs fills in the version and the shell files.
const VERSION = '__VERSION__';
const SHELL = /*__SHELL__*/[];
const CACHE = 'enterprise-' + VERSION;

self.addEventListener('install', (e) => {
  // Straight from the server, not from the browser's own cache, so a new version never mixes in old files.
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))));
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('enterprise-') && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('message', (e) => { if (e.data === 'update') self.skipWaiting(); });

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || req.headers.has('range')) return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    const nav = req.mode === 'navigate';
    const hit = await c.match(nav ? 'index.html' : req);
    if (hit) return hit;
    try {
      const res = await fetch(nav ? req : new Request(req, { cache: 'no-cache' }));
      if (res.ok && res.type === 'basic' && !nav) c.put(req, res.clone());
      return res;
    } catch (err) {
      if (req.mode === 'navigate') { const page = await c.match('./'); if (page) return page; }
      throw err;
    }
  })());
});
