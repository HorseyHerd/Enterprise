// The updater inside real Electron, with Chromium's network code (net.fetch), as the desktop app uses it: the GitHub
// check, a second check, and a real release file streamed from GitHub's download servers and verified.
// Run: npm run test:updates:electron   (on Linux without a display: xvfb-run -a npm run test:updates:electron)
import { app, net } from 'electron';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { createUpdater } from '../desktop/updater.js';
import * as L from '../src/core/update-logic.js';

let fails = 0, passed = 0;
const ok = (c, msg, extra = '') => { if (c) passed++; else fails++; console.log(`${c ? 'ok  ' : 'FAIL'} ${msg}${!c && extra !== '' ? `\n     ${(typeof extra === 'string' ? extra : JSON.stringify(extra)).slice(0, 600)}` : ''}`); };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ent-upd-el-'));
const fetch = (u, o) => net.fetch(u, o);

app.whenReady().then(async () => {
  try {
    const a = createUpdater({ version: '2.0.0-dev.5', kind: 'appimage', arch: 'x64', env: { APPIMAGE: path.join(tmp, 'missing', 'x.AppImage') }, tmpDir: tmp, fetch });
    const s = await a.check();
    ok(s.status === 'available' && s.update?.canInstall && L.compareVersions(s.update.version, '2.0.0-dev.6') >= 0, `net.fetch: the check finds ${s.update?.version} on GitHub`, s);
    const s2 = await a.check();
    ok(s2.status === 'available' && s2.update?.version === s.update?.version, 'net.fetch: a second check gives the same answer (GitHub may answer “not changed”)', s2);

    // A real file (the Android app, 16 MB: the smallest) streamed through the updater as if it were the .deb.
    const rels = await (await fetch(L.RELEASES_API, { headers: L.UPDATE_HEADERS })).json();
    const apk = L.pickUpdate(rels, { current: '2.0.0-dev.5', kind: 'android' });
    const rel = rels.find((r) => r.tag_name === 'v' + apk.version);
    const states = [];
    const mk = (digest) => createUpdater({
      version: '2.0.0-dev.5', kind: 'deb', arch: 'x64', platform: 'linux', tmpDir: tmp, onState: (x) => states.push(x),
      fetch: (url, o) => url === L.RELEASES_API
        ? Promise.resolve(new Response(JSON.stringify([{ ...rel, assets: [{ ...rel.assets.find((x) => x.name === apk.asset.name), name: `Enterprise-${apk.version}-linux-amd64.deb`, digest }] }]), { status: 200 }))
        : net.fetch(url, o),
    });
    const good = mk('sha256:' + apk.asset.sha256);
    await good.check();
    const t0 = Date.now();
    const r = await good.download();
    const f = good.downloadedFile();
    const sum = f ? crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex') : '';
    ok(r.status === 'ready' && f && fs.statSync(f).size === apk.asset.size && sum === apk.asset.sha256,
      `net.fetch: the real file (${(apk.asset.size / 1048576).toFixed(1)} MB) streams from GitHub’s download servers and matches its checksum (${((Date.now() - t0) / 1000).toFixed(1)} s)`, r);
    ok(states.filter((x) => x.status === 'downloading' && x.received > 0).length >= 1, 'net.fetch: progress is reported while it downloads');
    if (f) fs.rmSync(f);
    const bad = mk('sha256:' + '0'.repeat(64));
    await bad.check();
    const rb = await bad.download();
    ok(rb.status === 'error' && /checksum/.test(rb.error) && !fs.readdirSync(path.join(tmp, 'enterprise-update')).length, 'net.fetch: a wrong checksum is refused and nothing is kept', rb);
  } catch (e) { ok(false, 'the Electron updater test ran', e?.stack || String(e)); }
  console.log(`\n${passed} passed, ${fails} failed`);
  fs.rmSync(tmp, { recursive: true, force: true });
  app.exit(fails ? 1 : 0);
});
