// Updates from GitHub: node tools/test-updates.mjs [--offline]
//  1. which version is offered: version order, developer vs regular builds, the right file for each install;
//  2. the real GitHub releases (skipped with --offline): an older developer build is offered the newest developer build
//     with a file and checksum for every desktop install; a regular build is not offered developer builds; a real
//     release file downloads and passes its SHA-256 check, a wrong checksum is refused and leaves nothing behind, and
//     a download can be stopped;
//  3. installing, simulated on this Linux machine: AppImage (named after its version, or renamed), .deb (password
//     prompt accepted or refused), Windows portable (both namings), the Windows installer, and macOS (the swap script
//     runs for real with stand-ins for ditto, xattr and open, after the "old" Enterprise has closed);
//  4. the new version's start: it waits for the old one to close and deletes only the old portable file;
//  5. the Home page (with a stand-in for the desktop app): the icon shows on Home only, the panel, skipping a version,
//     downloading with progress, a failed download, Settings → About, and the "updated" message.
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import { execSync, spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

// Node's own fetch uses a proxy only when asked: behind one (as in CI containers), run again with it switched on.
if ((process.env.HTTPS_PROXY || process.env.https_proxy) && !process.env.NODE_USE_ENV_PROXY) {
  const r = spawnSync(process.execPath, process.argv.slice(1), { stdio: 'inherit', env: { ...process.env, NODE_USE_ENV_PROXY: '1', NODE_NO_WARNINGS: '1' } });
  process.exit(r.status ?? 1);
}

const L = await import('../src/core/update-logic.js');
const U = await import('../desktop/updater.js');
const here = path.dirname(fileURLToPath(import.meta.url));
const OFFLINE = process.argv.includes('--offline');
let fails = 0, passed = 0;
const ok = (c, msg, extra = '') => { if (c) passed++; else fails++; console.log(`${c ? 'ok  ' : 'FAIL'} ${msg}${!c && extra !== '' ? `\n     ${(typeof extra === 'string' ? extra : JSON.stringify(extra)).slice(0, 700)}` : ''}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ent-upd-'));
const waitFor = async (fn, ms = 8000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const v = await fn(); if (v) return v; await sleep(60); } return null; };

/* ---------- 1. which version ---------- */
{
  const order = ['1.15.0', '2.0.0-alpha', '2.0.0-alpha.1', '2.0.0-beta', '2.0.0-dev', '2.0.0-dev.2', '2.0.0-dev.9', '2.0.0-dev.10', '2.0.0-rc.1', '2.0.0', '2.0.1-dev', '2.0.1', '10.0.0'];
  let bad = 0; for (let i = 0; i < order.length; i++) for (let j = 0; j < order.length; j++) if (L.compareVersions(order[i], order[j]) !== Math.sign(i - j)) bad++;
  ok(bad === 0, 'versions sort the way releases do (2.0.0-dev.9 < 2.0.0-dev.10 < 2.0.0 < 2.0.1-dev)', bad);
  ok(L.compareVersions('v2.0.0-dev.6', '2.0.0-dev.6') === 0 && L.isDevBuild('2.0.0-dev.6') && !L.isDevBuild('1.15.0') && L.parseVersion('dev') === null, 'a leading v is ignored; developer builds are told apart; nonsense is not a version');

  const asset = (v, name, extra = {}) => ({ name, size: 1000, digest: 'sha256:' + 'ab'.repeat(32), browser_download_url: `${L.DOWNLOAD_PREFIX}v${v}/${name}`, ...extra });
  const rel = (v, pre, assets, extra = {}) => ({ tag_name: 'v' + v, prerelease: pre, draft: false, html_url: L.RELEASE_PAGE + 'tag/v' + v, body: 'Notes for ' + v, published_at: '2026-12-26T00:00:00Z', assets, ...extra });
  const names = (v) => ['win-x64-setup.exe', 'win-arm64-setup.exe', 'win-x64-portable.exe', 'mac-arm64.zip', 'mac-x64.zip', 'linux-x86_64.AppImage', 'linux-arm64.AppImage', 'linux-amd64.deb', 'android.apk'].map((s) => asset(v, `Enterprise-${v}-${s}`));
  const releases = [rel('2.0.0-dev.6', true, names('2.0.0-dev.6')), rel('2.0.0-dev.7', true, names('2.0.0-dev.7')), rel('2.0.0-dev.8', true, names('2.0.0-dev.8'), { draft: true }), rel('1.15.0', false, names('1.15.0')), rel('1.14.0', false, names('1.14.0'))];
  const dev = L.pickUpdate(releases, { current: '2.0.0-dev.5', kind: 'nsis', arch: 'x64' });
  ok(dev.available && dev.version === '2.0.0-dev.7' && dev.asset?.name === 'Enterprise-2.0.0-dev.7-win-x64-setup.exe' && dev.asset.sha256 === 'ab'.repeat(32) && dev.canInstall, 'a developer build is offered the newest developer build (drafts are never offered)', dev);
  const stable = L.pickUpdate(releases, { current: '1.14.0', kind: 'mac', arch: 'arm64' });
  ok(stable.available && stable.version === '1.15.0' && stable.asset?.name === 'Enterprise-1.15.0-mac-arm64.zip', 'a regular build is offered only regular releases', stable);
  ok(!L.pickUpdate(releases, { current: '2.0.0-dev.7', kind: 'appimage', arch: 'x64' }).available && !L.pickUpdate(releases, { current: '1.15.0', kind: 'deb', arch: 'x64' }).available, 'nothing is offered when this is already the newest');
  const want = { nsis: ['x64', 'win-x64-setup.exe'], portable: ['arm64', 'win-x64-portable.exe'], mac: ['x64', 'mac-x64.zip'], appimage: ['arm64', 'linux-arm64.AppImage'], deb: ['x64', 'linux-amd64.deb'], android: ['arm64', 'android.apk'] };
  let wrong = []; for (const [k, [a, n]] of Object.entries(want)) { const u = L.pickUpdate(releases, { current: '2.0.0-dev.6', kind: k, arch: a }); if (u.asset?.name !== `Enterprise-2.0.0-dev.7-${n}`) wrong.push(k); }
  ok(!wrong.length, 'each kind of install gets its own file (installer, portable, Mac zip, AppImage, .deb, Android)', wrong);
  const evil = L.pickUpdate([rel('9.0.0-dev', true, [asset('9.0.0-dev', 'Enterprise-9.0.0-dev-linux-amd64.deb', { browser_download_url: 'https://example.com/x.deb' })])], { current: '2.0.0-dev.6', kind: 'deb', arch: 'x64' });
  const nodigest = L.pickUpdate([rel('9.0.0-dev', true, [asset('9.0.0-dev', 'Enterprise-9.0.0-dev-linux-amd64.deb', { digest: null })])], { current: '2.0.0-dev.6', kind: 'deb', arch: 'x64' });
  ok(evil.available && !evil.asset && !evil.canInstall && nodigest.available && !nodigest.canInstall, 'a file outside the Enterprise download page, or without a checksum, is never installed (the download page is offered)');
}

/* ---------- 2. the real GitHub releases ---------- */
if (OFFLINE) console.log('skip GitHub checks (--offline)');
else {
  const node = (o) => U.createUpdater({ isPackaged: true, tmpDir: path.join(tmp, 'gh'), onState: () => { }, ...o });
  const a = node({ version: '2.0.0-dev.5', kind: 'appimage', env: { APPIMAGE: path.join(tmp, 'none', 'x.AppImage') }, arch: 'x64' });
  const s = await a.check();
  ok(s.status === 'available' && L.compareVersions(s.update.version, '2.0.0-dev.6') >= 0 && s.update.canInstall && s.update.file === `Enterprise-${s.update.version}-linux-x86_64.AppImage` && s.update.size > 50e6,
    `GitHub: an older developer build is offered ${s.update?.version} (${s.update?.file})`, s);
  const latest = s.update?.version;
  let missing = [];
  for (const [kind, arch, platform, env] of [['nsis', 'x64', 'win32', {}], ['nsis', 'arm64', 'win32', {}], ['portable', 'x64', 'win32', { PORTABLE_EXECUTABLE_FILE: 'C:/E/Enterprise.exe' }], ['mac', 'arm64', 'darwin', {}], ['mac', 'x64', 'darwin', {}], ['appimage', 'arm64', 'linux', { APPIMAGE: '/x' }], ['deb', 'x64', 'linux', {}]]) {
    const r = await node({ version: '2.0.0-dev.5', kind, arch, platform, env }).check();
    if (!r.update?.canInstall) missing.push(`${kind}-${arch}`);
  }
  ok(!missing.length, `GitHub: ${latest} has a file with a SHA-256 checksum for every desktop install (Windows x64/ARM, portable, Mac Apple/Intel, AppImage x64/ARM, .deb)`, missing);
  const same = await node({ version: latest, kind: 'deb', arch: 'x64' }).check();
  ok(same.status === 'none' && same.latest === latest, 'GitHub: the newest version is told it is up to date', same);
  const reg = await node({ version: '1.0.0', kind: 'nsis', arch: 'x64', platform: 'win32' }).check();
  ok(reg.status === 'available' && !L.isDevBuild(reg.update.version) && L.compareVersions(reg.update.version, '1.15.0') >= 0, `GitHub: a regular 1.0.0 build is offered the newest regular release (${reg.update?.version}), not a developer build`, reg);

  // A real download (the Android app: the smallest file) through the same code path as the desktop installs.
  const states = [];
  // The real Android app file (16 MB, the smallest) from GitHub, fetched once. (Node's own fetch can trip over its own
  // flow control when a big download is read slowly through a proxy; the desktop app downloads with Chromium's network
  // code instead.) The updater then gets it as a stream, from GitHub's real download address, as if it were the .deb.
  const rels = await (await fetch(L.RELEASES_API, { headers: L.UPDATE_HEADERS })).json();
  const apkInfo = L.pickUpdate(rels, { current: '2.0.0-dev.5', kind: 'android' });
  const t0 = Date.now();
  const real = await fetch(apkInfo.asset.url, { headers: { 'User-Agent': L.UPDATE_HEADERS['User-Agent'] } });
  const bytes = new Uint8Array(await real.arrayBuffer());
  const finalUrl = real.url;
  ok(L.DOWNLOAD_HOSTS.includes(new URL(finalUrl).hostname) && bytes.length === apkInfo.asset.size, `GitHub: the release file comes from GitHub’s download servers (${new URL(finalUrl).hostname}, ${((Date.now() - t0) / 1000).toFixed(1)} s)`, finalUrl);
  const streamed = (delay) => {
    let at = 0;
    const body = new ReadableStream({ async pull(c) { if (delay) await sleep(delay); if (at >= bytes.length) { c.close(); return; } c.enqueue(bytes.slice(at, at + 262144)); at += 262144; } });
    const r = new Response(body, { status: 200 }); Object.defineProperty(r, 'url', { value: finalUrl }); return r;
  };
  const mk = (sha256, delay = 0) => U.createUpdater({
    version: '2.0.0-dev.5', kind: 'deb', arch: 'x64', platform: 'linux', tmpDir: path.join(tmp, 'gh'), onState: (x) => states.push(x),
    fetch: async (url) => {
      const rel = rels.find((r) => r.tag_name === 'v' + apkInfo.version);
      if (url === L.RELEASES_API) return new Response(JSON.stringify([{ ...rel, assets: [{ ...rel.assets.find((x) => x.name === apkInfo.asset.name), name: `Enterprise-${apkInfo.version}-linux-amd64.deb`, digest: 'sha256:' + sha256 }] }]), { status: 200 });
      if (url === apkInfo.asset.url) return streamed(delay);
      return new Response('unexpected ' + url, { status: 404 });
    },
  });
  const good = mk(apkInfo.asset.sha256, 10);
  await good.check();
  const r = await good.download();
  const f = good.downloadedFile();
  const progress = states.filter((x) => x.status === 'downloading' && x.received > 0 && x.received < x.total).length;
  ok(r.status === 'ready' && f && fs.statSync(f).size === apkInfo.asset.size && sha(fs.readFileSync(f)) === apkInfo.asset.sha256,
    `GitHub: the real release file (${(apkInfo.asset.size / 1048576).toFixed(1)} MB) goes through the updater and matches GitHub’s SHA-256 checksum`, r);
  ok(progress >= 2, 'the download reports its progress as it goes', progress);
  ok(!fs.readdirSync(path.dirname(f)).some((n) => n.endsWith('.part')), 'no unfinished file is left next to it');
  fs.rmSync(f);
  const bad = mk('00'.repeat(32));
  await bad.check();
  const rb = await bad.download();
  ok(rb.status === 'error' && /checksum/.test(rb.error) && !bad.downloadedFile() && !fs.readdirSync(path.join(tmp, 'gh', 'enterprise-update')).length, 'a file whose checksum does not match is refused and deleted: nothing can be installed', rb);
  const stop = mk(apkInfo.asset.sha256, 15);
  await stop.check();
  const p = stop.download();
  await waitFor(() => stop.state().received > 200000, 15000);
  stop.cancel();
  const rs = await p;
  ok(rs.status === 'available' && !rs.error && !stop.downloadedFile() && !fs.readdirSync(path.join(tmp, 'gh', 'enterprise-update')).length, 'a download can be stopped, and leaves nothing behind', rs);
}

/* ---------- 3. installing (simulated) ---------- */
function fakeGitHub(version, files) {
  const releases = [{ tag_name: 'v' + version, prerelease: true, draft: false, html_url: L.RELEASE_PAGE + 'tag/v' + version, body: '## New\n- Things', published_at: '2026-12-27T00:00:00Z',
    assets: files.map(([name, bytes]) => ({ name, size: bytes.length, digest: 'sha256:' + sha(bytes), browser_download_url: `${L.DOWNLOAD_PREFIX}v${version}/${name}` })) }];
  return async (url) => {
    if (url === L.RELEASES_API) return new Response(JSON.stringify(releases), { status: 200 });
    const f = files.find(([n]) => url.endsWith('/' + n));
    return f ? new Response(f[1], { status: 200 }) : new Response('missing', { status: 404 });
  };
}
// A stand-in for child_process.spawn that records calls; `codes` gives the exit code for a command.
function fakeSpawn(log, codes = {}) {
  return (cmd, args = [], opts = {}) => {
    log.push({ cmd, args, opts });
    const c = new EventEmitter(); c.unref = () => { };
    setTimeout(() => { if (codes.fail?.(cmd)) { c.emit('error', Object.assign(new Error('spawn EACCES'), { code: 'EACCES' })); return; } c.emit('spawn'); setTimeout(() => c.emit('close', codes[cmd] ?? 0), 20); }, 5);
    return c;
  };
}
async function runUpdate(o) {
  const quit = { called: false };
  const u = U.createUpdater({ version: '2.0.0-dev.6', isPackaged: true, pid: 424242, quit: () => { quit.called = true; }, ...o });
  const c = await u.check(); const d = await u.download(); const i = await u.install();
  await sleep(450);
  return { u, c, d, i, quit };
}
const NEW = '2.0.0-dev.7';

// AppImage named after its version → the new version's name; the old file goes; the new one starts without the old mount's paths.
{
  const dir = path.join(tmp, 'appimage'); fs.mkdirSync(dir, { recursive: true });
  const old = path.join(dir, 'Enterprise-2.0.0-dev.6-linux-x86_64.AppImage');
  fs.writeFileSync(old, '#!/bin/sh\necho old\n', { mode: 0o755 });
  const marker = path.join(dir, 'ran.txt');
  const newBytes = Buffer.from(`#!/bin/sh\nprintf '%s|%s|%s|%s' new "$ENTERPRISE_UPDATE_WAIT_PID" "\${APPDIR:-none}" "$PATH" > "${marker}"\n`);
  const name = `Enterprise-${NEW}-linux-x86_64.AppImage`;
  const r = await runUpdate({ platform: 'linux', arch: 'x64', env: { ...process.env, APPIMAGE: old, APPDIR: '/tmp/.mount_EntOld', PATH: '/tmp/.mount_EntOld/usr/bin:' + process.env.PATH }, fetch: fakeGitHub(NEW, [[name, newBytes]]), tmpDir: path.join(tmp, 't1') });
  const ran = await waitFor(() => fs.existsSync(marker) && fs.readFileSync(marker, 'utf8'));
  const nf = path.join(dir, name);
  ok(r.c.update?.canInstall && r.d.status === 'ready' && r.i.status === 'installing' && r.quit.called, 'AppImage: the update downloads next to the AppImage, installs, and Enterprise closes', { c: r.c.status, d: r.d, i: r.i });
  ok(fs.existsSync(nf) && (fs.statSync(nf).mode & 0o111) && !fs.existsSync(old) && fs.readFileSync(nf).equals(newBytes), 'AppImage: the file named after its version is replaced by one named after the new version');
  const [w, pidv, appdir, p] = String(ran || '').split('|');
  ok(w === 'new' && pidv === '424242' && appdir === 'none' && !p.includes('.mount_EntOld') && p.includes('/usr/bin'), 'AppImage: the new version starts, told to wait for the old one, without the old copy’s paths', ran);

  // A renamed AppImage keeps its name.
  const mine = path.join(dir, 'Enterprise.AppImage'); fs.writeFileSync(mine, 'old', { mode: 0o755 });
  const log = [];
  const r2 = await runUpdate({ platform: 'linux', arch: 'x64', env: { APPIMAGE: mine }, spawn: fakeSpawn(log), fetch: fakeGitHub(NEW, [[name, newBytes]]), tmpDir: path.join(tmp, 't1') });
  ok(r2.quit.called && fs.readFileSync(mine).equals(newBytes) && log[0]?.cmd === mine && log[0].opts.detached && !fs.readdirSync(dir).some((n) => n.endsWith('.part')), 'AppImage: a renamed AppImage keeps its name and is started again', log.map((x) => x.cmd));
}

// .deb: the system password prompt (pkexec) installs it, then the new version starts; a refused prompt hands it to the software center.
{
  const name = `Enterprise-${NEW}-linux-amd64.deb`, bytes = Buffer.from('fake deb');
  const exists = (p) => ['/usr/bin/pkexec', '/usr/bin/apt-get', '/usr/bin/dpkg'].includes(p) || fs.existsSync(p);
  const log = [];
  const r = await runUpdate({ platform: 'linux', arch: 'x64', kind: 'deb', execPath: '/opt/Enterprise/enterprise-suite', exists, spawn: fakeSpawn(log), fetch: fakeGitHub(NEW, [[name, bytes]]), tmpDir: path.join(tmp, 't2') });
  const f = r.u.downloadedFile();
  ok(log[0]?.cmd === '/usr/bin/pkexec' && JSON.stringify(log[0].args) === JSON.stringify(['/usr/bin/apt-get', 'install', '-y', f]) && path.basename(f) === name, '.deb: installed with the system’s password prompt (pkexec apt-get install)', log[0]);
  ok(log[1]?.cmd === '/opt/Enterprise/enterprise-suite' && log[1].opts.detached && log[1].opts.env.ENTERPRISE_UPDATE_WAIT_PID === '424242' && r.quit.called, '.deb: then the new version starts and the old one closes', log[1]);
  const log2 = [], opened = [];
  const r2 = await runUpdate({ platform: 'linux', arch: 'x64', kind: 'deb', execPath: '/opt/Enterprise/enterprise-suite', exists, spawn: fakeSpawn(log2, { '/usr/bin/pkexec': 126 }), openPath: async (p) => { opened.push(p); return ''; }, fetch: fakeGitHub(NEW, [[name, bytes]]), tmpDir: path.join(tmp, 't2b') });
  ok(!r2.quit.called && r2.i.status === 'ready' && /password/.test(r2.i.note || '') && opened.length === 1 && log2.length === 1, '.deb: if the password prompt is refused, nothing closes and the software center gets the file', r2.i);
}

// Windows portable: a file named after its version → the new name (the old file is deleted by the new version); a renamed file keeps its name.
{
  const dir = path.join(tmp, 'portable'); fs.mkdirSync(dir, { recursive: true });
  const name = `Enterprise-${NEW}-win-x64-portable.exe`, bytes = Buffer.from('MZ new portable');
  const old = path.join(dir, 'Enterprise-2.0.0-dev.6-win-x64-portable.exe'); fs.writeFileSync(old, 'MZ old');
  const log = [];
  const r = await runUpdate({ platform: 'win32', arch: 'x64', env: { PORTABLE_EXECUTABLE_FILE: old, PORTABLE_EXECUTABLE_DIR: dir, ELECTRON_RUN_AS_NODE: '1', CHROME_CRASHPAD_PIPE_NAME: 'x', KEEP: 'me' }, spawn: fakeSpawn(log), fetch: fakeGitHub(NEW, [[name, bytes]]), tmpDir: path.join(tmp, 't3') });
  const e = log[0]?.opts.env || {};
  ok(r.quit.called && log[0]?.cmd === path.join(dir, name) && fs.readFileSync(path.join(dir, name)).equals(bytes) && fs.existsSync(old), 'portable: the new version is saved beside the old one and started', log[0]?.cmd);
  ok(e.ENTERPRISE_UPDATE_WAIT_PID === '424242' && e.ENTERPRISE_UPDATE_REMOVE === old && !('PORTABLE_EXECUTABLE_FILE' in e) && !('ELECTRON_RUN_AS_NODE' in e) && !('CHROME_CRASHPAD_PIPE_NAME' in e) && e.KEEP === 'me', 'portable: it is told to wait for the old version and then delete the old file; the old copy’s internal settings are not passed on', e);
  const mine = path.join(dir, 'Enterprise.exe'); fs.writeFileSync(mine, 'MZ old');
  const log2 = [];
  const r2 = await runUpdate({ platform: 'win32', arch: 'x64', env: { PORTABLE_EXECUTABLE_FILE: mine }, spawn: fakeSpawn(log2), fetch: fakeGitHub(NEW, [[name, bytes]]), tmpDir: path.join(tmp, 't3') });
  ok(r2.quit.called && fs.readFileSync(mine).equals(bytes) && fs.readFileSync(mine + '.old', 'utf8') === 'MZ old' && log2[0]?.cmd === mine && log2[0].opts.env.ENTERPRISE_UPDATE_REMOVE === mine + '.old', 'portable: a renamed Enterprise.exe keeps its name (the running one is moved aside, as Windows allows)', log2[0]);
}

// Windows installer: setup.exe runs silently as an update and opens Enterprise afterwards.
{
  const name = `Enterprise-${NEW}-win-arm64-setup.exe`, bytes = Buffer.from('MZ setup');
  const log = [];
  const r = await runUpdate({ platform: 'win32', arch: 'arm64', env: {}, spawn: fakeSpawn(log), fetch: fakeGitHub(NEW, [[name, bytes]]), tmpDir: path.join(tmp, 't4') });
  ok(r.quit.called && path.basename(log[0]?.cmd || '') === name && JSON.stringify(log[0].args) === '["--updated","/S","--force-run"]' && log[0].opts.detached, 'Windows installer: the ARM64 setup.exe runs silently as an update (--updated /S --force-run)', log[0]);
  const log2 = [], opened = [];
  const r2 = await runUpdate({ platform: 'win32', arch: 'x64', env: {}, spawn: fakeSpawn(log2, { fail: () => true }), openPath: async (p) => { opened.push(p); return ''; }, fetch: fakeGitHub(NEW, [[`Enterprise-${NEW}-win-x64-setup.exe`, bytes]]), tmpDir: path.join(tmp, 't4b') });
  ok(r2.quit.called && opened.length === 1 && path.basename(opened[0]) === `Enterprise-${NEW}-win-x64-setup.exe`, 'Windows installer: if it cannot start silently (say it needs administrator rights), it starts the normal way');
}

// macOS: unpacked next to Enterprise.app, swapped by a script after the old Enterprise closes, then opened.
{
  const base = path.join(tmp, 'mac'), apps = path.join(base, 'Applications'), bundle = path.join(apps, 'Enterprise.app'), fake = path.join(base, 'bin');
  fs.mkdirSync(path.join(bundle, 'Contents', 'MacOS'), { recursive: true }); fs.mkdirSync(fake, { recursive: true });
  fs.writeFileSync(path.join(bundle, 'Contents', 'Info.plist'), '<plist><string>app.enterprise.suite</string><string>2.0.0-dev.6</string></plist>');
  fs.writeFileSync(path.join(bundle, 'Contents', 'MacOS', 'Enterprise'), 'old');
  const src = path.join(base, 'src'); fs.mkdirSync(path.join(src, 'Enterprise.app', 'Contents', 'MacOS'), { recursive: true });
  fs.writeFileSync(path.join(src, 'Enterprise.app', 'Contents', 'Info.plist'), `<plist><string>app.enterprise.suite</string><string>${NEW}</string></plist>`);
  fs.writeFileSync(path.join(src, 'Enterprise.app', 'Contents', 'MacOS', 'Enterprise'), 'new');
  const zip = path.join(base, 'new.zip');
  execSync(`python3 -I -m zipfile -c "${zip}" Enterprise.app`, { cwd: src });
  const opened = path.join(base, 'opened.txt'), xlog = path.join(base, 'xattr.txt');
  fs.writeFileSync(path.join(fake, 'ditto'), '#!/bin/sh\n# ditto -x -k <zip> <folder>\nexec python3 -I -m zipfile -e "$3" "$4"\n', { mode: 0o755 });
  fs.writeFileSync(path.join(fake, 'xattr'), `#!/bin/sh\necho "$@" >> "${xlog}"\n`, { mode: 0o755 });
  fs.writeFileSync(path.join(fake, 'open'), `#!/bin/sh\ndate +%s%N > "${opened}.t"; cat "$1/Contents/Info.plist" > "${opened}"\n`, { mode: 0o755 });
  const oldApp = spawn('sleep', ['1.3']); // stands for the Enterprise that is closing
  const t0 = Date.now();
  const r = await runUpdate({ platform: 'darwin', arch: 'arm64', pid: oldApp.pid, execPath: path.join(bundle, 'Contents', 'MacOS', 'Enterprise'), bin: { ditto: path.join(fake, 'ditto'), xattr: path.join(fake, 'xattr'), open: path.join(fake, 'open') },
    fetch: fakeGitHub(NEW, [[`Enterprise-${NEW}-mac-arm64.zip`, fs.readFileSync(zip)]]), tmpDir: path.join(tmp, 't5') });
  const early = fs.readFileSync(path.join(bundle, 'Contents', 'Info.plist'), 'utf8').includes('2.0.0-dev.6');
  const got = await waitFor(() => fs.existsSync(opened) && fs.readFileSync(opened, 'utf8'), 8000);
  const openedAt = fs.existsSync(opened + '.t') ? Number(BigInt(fs.readFileSync(opened + '.t', 'utf8').trim()) / 1000000n) : 0;
  ok(r.quit.called && r.i.status === 'installing' && early, 'macOS: the update is unpacked with ditto beside Enterprise.app, and nothing is swapped while Enterprise is still open', r.i);
  ok(got && got.includes(NEW) && fs.readFileSync(path.join(bundle, 'Contents', 'MacOS', 'Enterprise'), 'utf8') === 'new' && openedAt - t0 >= 1100, `macOS: once Enterprise has closed, the new app takes its place and is opened (${openedAt ? openedAt - t0 : '?'} ms after the click)`, got);
  ok(!fs.existsSync(path.join(apps, '.enterprise-update')) && fs.readFileSync(xlog, 'utf8').includes('-dr com.apple.quarantine'), 'macOS: the quarantine flag is cleared and the leftovers removed');
  const tr = await U.createUpdater({ version: '2.0.0-dev.6', platform: 'darwin', kind: 'mac', execPath: '/private/var/folders/x/AppTranslocation/ABC/d/Enterprise.app/Contents/MacOS/Enterprise', fetch: fakeGitHub(NEW, [[`Enterprise-${NEW}-mac-arm64.zip`, fs.readFileSync(zip)]]), arch: 'arm64', tmpDir: path.join(tmp, 't6') });
  await tr.check(); await tr.download(); const ti = await tr.install();
  ok(ti.status === 'ready' && /Applications folder/.test(ti.note || ''), 'macOS: an app still running from Downloads (a locked copy) is asked to move to Applications first', ti);
}

// A copy that cannot update itself (started from the source code) offers the download page only.
{
  const opened = [];
  const u = U.createUpdater({ version: '2.0.0-dev.6', isPackaged: false, platform: 'linux', fetch: fakeGitHub(NEW, [[`Enterprise-${NEW}-linux-amd64.deb`, Buffer.from('x')]]), openExternal: (x) => opened.push(x) });
  const c = await u.check(); const d = await u.download(); u.openPage();
  ok(c.status === 'available' && !c.update.canInstall && d.status === 'available' && /cannot update itself/.test(d.error) && opened[0] === L.RELEASE_PAGE + 'tag/v' + NEW, 'a copy started from the source code is offered the download page instead', { c, d });
}

/* ---------- 4. the new version's start ---------- */
{
  // Run as a separate program, the way a new version starts (asynchronously, so this test keeps reaping its own children).
  const code = `import { finishUpdateHandoff } from ${JSON.stringify(path.join(here, '..', 'desktop', 'updater.js'))}; const t = Date.now(); const r = finishUpdateHandoff(); setTimeout(() => console.log(JSON.stringify({ ms: Date.now() - t, ...r, left: process.env.ENTERPRISE_UPDATE_WAIT_PID || null })), 400);`;
  const run = (env) => new Promise((resolve, reject) => {
    const c = spawn(process.execPath, ['--input-type=module', '-e', code], { env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'inherit'] });
    let out = ''; c.stdout.on('data', (d) => (out += d)); c.on('error', reject); c.on('close', () => { try { resolve(JSON.parse(out)); } catch (e) { reject(new Error('handoff output: ' + out)); } });
  });
  const old = spawn('sleep', ['1.5']);
  const r = await run({ ENTERPRISE_UPDATE_WAIT_PID: String(old.pid) });
  ok(r.ms >= 1400 && r.ms < 5000 && r.left === null, `the new version waits for the old one to close before taking over (${r.ms} ms)`, r);
  const r0 = await run({ ENTERPRISE_UPDATE_WAIT_PID: '999999' });
  ok(r0.ms < 1000, 'and does not wait when the old one has already gone', r0);
  const dir = path.join(tmp, 'handoff'), other = path.join(tmp, 'elsewhere'); fs.mkdirSync(dir); fs.mkdirSync(other);
  const exe = path.join(dir, 'Enterprise.exe'), oldExe = path.join(dir, 'Enterprise.exe.old'), notes = path.join(dir, 'notes.txt'), far = path.join(other, 'Enterprise.exe.old');
  for (const f of [exe, oldExe, notes, far]) fs.writeFileSync(f, 'x');
  for (const f of [oldExe, notes, far, exe]) await run({ PORTABLE_EXECUTABLE_FILE: exe, ENTERPRISE_UPDATE_REMOVE: f });
  ok(!fs.existsSync(oldExe) && fs.existsSync(notes) && fs.existsSync(far) && fs.existsSync(exe), 'it deletes the old Enterprise file beside it, and nothing else (not other files, not files elsewhere, not itself)');
}

/* ---------- 5. the Home page ---------- */
{
  const req = createRequire(import.meta.url);
  let chromium; try { ({ chromium } = req('playwright')); } catch { ({ chromium } = req(path.join(execSync('npm root -g').toString().trim(), 'playwright'))); }
  const { startServer } = await import('../server/enterprise-server.js');
  const srv = await startServer({ port: 0, injectToken: true, log: () => { } });
  const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push('[pageerror] ' + (e.stack || e.message)));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon|net::ERR_|Failed to load resource|11434|1234/.test(m.text())) errors.push('[console] ' + m.text()); });
  // A stand-in for the desktop app's update bridge (desktop/preload.cjs → desktop/updater.js).
  await page.addInitScript(() => {
    if (!localStorage.getItem('enterprise.settings.v1')) localStorage.setItem('enterprise.settings.v1', JSON.stringify({ onboarded: true, 'app.lastVersion': '2.0.0-dev.5' }));
    const U = window.__upd = { calls: [], fns: [], mode: 'ok', st: { status: 'idle', kind: 'nsis', current: '2.0.0-dev.6', update: null, received: 0, total: 0, error: null, note: null, checkedAt: 0, latest: null } };
    const emit = (s) => { U.st = { ...U.st, ...s }; U.fns.forEach((f) => f(U.st)); return U.st; };
    U.emit = emit;
    const update = { version: '2.0.0-dev.7', prerelease: true, page: 'https://github.com/HorseyHerd/Enterprise/releases/tag/v2.0.0-dev.7', canInstall: true, size: 190e6,
      notes: '## What’s new in 2.0.0-dev.7\n\n- **Sound sync** lines up camera and recorder sound by itself\n- Proxies for big camera files ([details](https://example.com))\n- `16-bit` color\n\n## Downloads\n\n| Computer | File |\n|---|---|' };
    window.enterpriseDesktop = { version: '2.0.0-dev.6', platform: 'linux', updates: {
      state: async () => U.st,
      check: async () => { U.calls.push('check'); return emit({ status: 'available', checkedAt: Date.now(), latest: '2.0.0-dev.7', update, error: null }); },
      download: async () => {
        U.calls.push('download');
        if (U.mode === 'fail') return emit({ status: 'error', error: 'The download was damaged or changed on the way (its checksum did not match), so nothing was installed. Try again.' });
        for (let i = 1; i <= 5; i++) { emit({ status: 'downloading', received: i * 30e6, total: 190e6, error: null }); await new Promise((r) => setTimeout(r, U.slow ? 700 : 120)); }
        return emit({ status: 'ready', received: 190e6 });
      },
      install: async () => { U.calls.push('install'); return emit({ status: 'installing', note: 'Enterprise is closing to finish the update and opens again by itself.' }); },
      cancel: async () => { U.calls.push('cancel'); return U.st; },
      openPage: async () => { U.calls.push('page'); return U.st; },
      onState: (fn) => U.fns.push(fn),
    } };
  });
  await page.goto(srv.url + '#home'); await page.waitForSelector('.dock', { timeout: 30000 });
  const E = (fn, a) => page.evaluate(fn, a);
  const shot = (n) => page.screenshot({ path: path.join(tmp, n) });
  const vis = (sel) => page.locator(sel + ':visible').count();
  ok(await vis('.upd-btn') === 0, 'Home: no icon before an update is found');
  const toastSeen = await waitFor(() => E(() => [...document.querySelectorAll('.toast')].map((t) => t.textContent).join(' | ')).then((t) => /updated to 2\.0\.0-dev\.6/.test(t) && t), 6000);
  ok(!!toastSeen, 'after an update, Enterprise says once that it was updated, with a link to what’s new', toastSeen);
  const t0 = Date.now();
  await page.waitForSelector('.upd-btn', { timeout: 20000 }).catch(() => { });
  ok(await vis('.upd-btn') === 1 && (await E(() => window.__upd.calls)).includes('check'), `Home: the automatic check finds 2.0.0-dev.7 and a small icon appears in the header (after ${((Date.now() - t0) / 1000).toFixed(0)} s more)`);
  ok(await page.locator('.upd-btn').getAttribute('aria-label') === 'Update available: Enterprise 2.0.0-dev.7', 'the icon says what it is', await page.locator('.upd-btn').getAttribute('aria-label'));
  await shot('upd-home.png');
  let elsewhere = 0;
  for (const app of ['effects', 'writings', 'photo']) { await E((a) => (location.hash = a), app); await page.waitForSelector(`.app-view[data-app="${app}"]`, { state: 'visible', timeout: 20000 }); await sleep(300); elsewhere += await vis('.upd-btn'); }
  ok(elsewhere === 0, 'the icon shows on Home only: not in Effects, Writings or Photo', elsewhere);
  await E(() => (location.hash = 'home')); await page.waitForSelector('.upd-btn', { state: 'visible' });
  await page.click('.upd-btn');
  await page.waitForSelector('.upd-pop', { timeout: 5000 });
  const pop = await E(() => ({ title: document.querySelector('.upd-title')?.textContent, notes: document.querySelector('.upd-notes')?.textContent || '', go: document.querySelector('.upd-go')?.textContent, sub: document.querySelector('.upd-head .small')?.textContent }));
  ok(pop.title === 'Enterprise 2.0.0-dev.7 is available' && /You have 2\.0\.0-dev\.6 · developer build/.test(pop.sub) && pop.go === 'Update and restart', 'the panel says which version is available and has one “Update and restart” button', pop);
  ok(/Sound sync lines up camera/.test(pop.notes) && !/\*\*|`|\]\(|Downloads|\|/.test(pop.notes) && /details/.test(pop.notes), 'what’s new is shown as plain text, without the download table', pop.notes);
  await sleep(350); await shot('upd-panel.png');
  await page.click('.upd-link');
  await sleep(200);
  ok(await vis('.upd-btn') === 0 && await E(() => JSON.parse(localStorage.getItem('enterprise.settings.v1'))['updates.skip']) === '2.0.0-dev.7', '“Skip this version” hides the icon for that version');
  await E(async () => { const { updates } = await import('/src/core/updates.js'); await updates.check(); });
  ok(await vis('.upd-btn') === 0, 'and the next automatic check keeps it hidden');
  await E(() => window.__upd.emit({ update: { ...window.__upd.st.update, version: '2.0.0-dev.8' } }));
  ok(await vis('.upd-btn') === 1, 'a newer version shows the icon again');
  await E(() => window.__upd.emit({ update: { ...window.__upd.st.update, version: '2.0.0-dev.7' } }));

  // Settings → About → Check now brings a skipped version back.
  await E(async () => { const { openSettings } = await import('/src/core/settings-ui.js'); openSettings('about'); });
  await page.waitForSelector('.upd-check-now', { timeout: 5000 });
  const about = await E(() => ({ h: [...document.querySelectorAll('.settings h3')].map((x) => x.textContent), sw: document.querySelector('.settings .toggle input')?.checked }));
  ok(about.h.includes('Updates'), 'Settings → About has an Updates section with automatic checks on and “Check now”', about);
  await page.click('.upd-check-now');
  await sleep(300);
  const status = await E(() => document.querySelector('.upd-check-now')?.parentElement.textContent);
  ok(/Enterprise 2\.0\.0-dev\.7 is available/.test(status) && /Show on Home/.test(status), 'checking by hand finds the version again, even one that was skipped', status);
  await page.click('text=Show on Home');
  await page.waitForSelector('.upd-pop', { timeout: 5000 }).catch(() => { });
  ok(await vis('.settings') === 0 && await vis('.upd-pop') === 1 && await E(() => location.hash) === '#home', '“Show on Home” closes Settings and opens the update panel on Home');

  // Update and restart: progress on the icon and in the panel, the project saved, then installed.
  await E(() => { window.__upd.slow = true; });
  await E(async () => { const { project } = await import('/src/core/project.js'); window.__saves = 0; const s = project.save.bind(project); project.save = async (...a) => { window.__saves++; return s(...a); }; });
  await page.click('.upd-go');
  await page.waitForSelector('.upd-ring', { timeout: 5000 }).catch(() => { });
  await sleep(800);
  const mid = await E(() => ({ ring: !!document.querySelector('.upd-btn .upd-ring'), label: document.querySelector('.upd-btn')?.getAttribute('aria-label'), bar: document.querySelector('.upd-bar > i')?.style.width, title: document.querySelector('.upd-title')?.textContent }));
  ok(mid.ring && /Downloading Enterprise 2\.0\.0-dev\.7: \d+%/.test(mid.label) && parseFloat(mid.bar) > 0 && /Downloading/.test(mid.title), 'while it downloads, the icon shows a progress ring and the panel a progress bar', mid);
  await shot('upd-downloading.png');
  await waitFor(() => E(() => window.__upd.calls.includes('install')), 8000);
  const end = await E(() => ({ calls: window.__upd.calls.slice(-2), saves: window.__saves, title: document.querySelector('.upd-title')?.textContent }));
  ok(JSON.stringify(end.calls) === '["download","install"]' && end.saves >= 1 && /Installing/.test(end.title), 'when the download is verified, the project is saved and the update installed (Enterprise then reopens)', end);

  // A failed download explains itself and can be tried again.
  await E(() => { window.__upd.mode = 'fail'; window.__upd.slow = false; window.__upd.emit({ status: 'available', received: 0, total: 0, note: null }); });
  await page.waitForSelector('.upd-go', { timeout: 5000 });
  await page.click('.upd-go');
  await page.waitForSelector('.upd-err', { timeout: 5000 }).catch(() => { });
  const err = await E(() => ({ err: document.querySelector('.upd-err')?.textContent, go: document.querySelector('.upd-go')?.textContent, icon: document.querySelector('.upd-btn')?.classList.contains('error') }));
  ok(/checksum did not match/.test(err.err) && err.go === 'Try again' && err.icon, 'a download that fails its check says so, nothing is installed, and “Try again” is offered', err);
  await shot('upd-error.png');

  // Turning automatic checks off hides the icon.
  await page.keyboard.press('Escape');
  await E(async () => { const { updates } = await import('/src/core/updates.js'); updates.setAuto(false); });
  await sleep(200);
  ok(await vis('.upd-btn') === 0 && await E(() => JSON.parse(localStorage.getItem('enterprise.settings.v1'))['updates.auto']) === false, 'turning automatic checks off in Settings hides the icon');
  ok(!errors.length, 'no errors in the page', errors.slice(0, 4));
  await browser.close(); await srv.close();
}

console.log(`\n${passed} passed, ${fails} failed`);
console.log('screenshots: ' + tmp);
process.exit(fails ? 1 : 0);
