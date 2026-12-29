// Enterprise Image AI's model downloader inside real Electron, with Chromium's network code (net.fetch), as the
// desktop app uses it. A local server stands in for Hugging Face: carrying on a partial download (also after a
// redirect, as Hugging Face sends one), a server that can't carry on, a failed check, a dropped connection, Cancel.
// Add --real to also download a real 239 MB model file from Hugging Face and check it against its SHA-256.
// Run: npm run test:imagegen:electron   (on Linux without a display: xvfb-run -a npm run test:imagegen:electron)
import { app, net } from 'electron';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fetchPinnedFile } from '../server/imagegen.js';
import { IMAGE_MODELS } from '../server/image-models.js';

let fails = 0, passed = 0;
const ok = (c, msg, extra = '') => { if (c) passed++; else fails++; console.log(`${c ? 'ok  ' : 'FAIL'} ${msg}${!c && extra !== '' ? `\n     ${String(extra).slice(0, 600)}` : ''}`); };
const fetch = (u, o) => net.fetch(u, o);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ent-img-el-'));

app.whenReady().then(async () => {
  const server = http.createServer();
  try {
    const body = Buffer.alloc(3_000_000); for (let i = 0; i < body.length; i++) body[i] = (i * 2654435761) >>> 24;
    const sha256 = crypto.createHash('sha256').update(body).digest('hex');
    const seen = [];
    server.on('request', (req, res) => {
      const mode = req.url.slice(1); seen.push(req.headers.range || null);
      const m = /^bytes=(\d+)-$/.exec(req.headers.range || '');
      if (mode === 'missing') { res.writeHead(404); return res.end(); }
      if (mode === 'redirect') { res.writeHead(302, { location: '/ok' }); return res.end(); }
      if (mode === 'ok' && m) {
        const from = +m[1]; res.writeHead(206, { 'content-length': body.length - from, 'content-range': `bytes ${from}-${body.length - 1}/${body.length}` });
        return res.end(body.subarray(from));
      }
      if (mode === 'wrong') { const bad = Buffer.from(body); bad[123456] ^= 1; res.writeHead(200, { 'content-length': bad.length }); return res.end(bad); }
      if (mode === 'drop') { res.writeHead(200, { 'content-length': body.length }); res.write(body.subarray(0, 1_000_000)); return setTimeout(() => res.destroy(), 50); }
      if (mode === 'slow') {
        res.writeHead(200, { 'content-length': body.length }); let at = 0;
        const tick = () => { if (res.destroyed || at >= body.length) return res.end(); res.write(body.subarray(at, at += 65536)); setTimeout(tick, 20); };
        return tick();
      }
      res.writeHead(200, { 'content-length': body.length }); res.end(body);
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const base = `http://127.0.0.1:${server.address().port}/`;
    const dest = path.join(tmp, 'model.bin'), part = dest + '.part';
    const file = (mode) => ({ name: 'model.bin', url: base + mode, bytes: body.length, sha256 });
    const same = () => { try { return fs.readFileSync(dest).equals(body); } catch { return false; } };
    const reset = () => { fs.rmSync(dest, { force: true }); fs.rmSync(part, { force: true }); seen.length = 0; };
    const result = async (p) => { try { await p; return 'ok'; } catch (e) { return e.message; } };

    let r = await result(fetchPinnedFile(file('ok'), dest, { fetch }));
    ok(r === 'ok' && same() && !fs.existsSync(part), 'net.fetch: a download is checked and takes its name', r);
    reset(); fs.writeFileSync(part, body.subarray(0, 1_000_000));
    r = await result(fetchPinnedFile(file('ok'), dest, { fetch }));
    ok(r === 'ok' && same() && seen[0] === 'bytes=1000000-', 'net.fetch: a partial download carries on where it stopped', `${r} ${seen}`);
    reset(); fs.writeFileSync(part, body.subarray(0, 500_000));
    r = await result(fetchPinnedFile(file('redirect'), dest, { fetch }));
    ok(r === 'ok' && same() && seen.length === 2 && seen.every((x) => x === 'bytes=500000-'), 'net.fetch: it carries on through a redirect', `${r} ${seen}`);
    reset(); fs.writeFileSync(part, body.subarray(0, 1_000_000));
    r = await result(fetchPinnedFile(file('norange'), dest, { fetch }));
    ok(r === 'ok' && same() && seen.length === 1, "net.fetch: a server that can't carry on: it starts over from the same answer", `${r} ${seen.length}`);
    reset();
    r = await result(fetchPinnedFile(file('wrong'), dest, { fetch }));
    ok(/failed its check/.test(r) && !fs.existsSync(dest) && !fs.existsSync(part), 'net.fetch: a file that fails its SHA-256 check is deleted', r);
    reset();
    r = await result(fetchPinnedFile(file('missing'), dest, { fetch }));
    ok(/HTTP 404/.test(r), 'net.fetch: a missing file reports the HTTP status', r);
    reset();
    r = await result(fetchPinnedFile(file('drop'), dest, { fetch }));
    const kept = fs.existsSync(part) ? fs.statSync(part).size : 0;
    ok(/connection to Hugging Face failed \(net::/.test(r) && kept > 0, 'net.fetch: a dropped connection is explained and the partial download kept', `${r} (${kept} bytes)`);
    seen.length = 0; r = await result(fetchPinnedFile(file('ok'), dest, { fetch }));
    ok(r === 'ok' && same() && seen[0] === `bytes=${kept}-`, 'net.fetch: and the next try carries on from it', `${r} ${seen}`);
    reset();
    const ctrl = new AbortController();
    r = await result(fetchPinnedFile(file('slow'), dest, { fetch, signal: ctrl.signal, onBytes: (n) => { if (n > 200_000) ctrl.abort(); } }));
    ok(/abort/i.test(r) && !fs.existsSync(dest), 'net.fetch: Cancel stops a download', r);

    if (process.argv.includes('--real')) {
      const lora = IMAGE_MODELS['vega-rt'].files.find((f) => f.role === 'lora');
      const realDest = path.join(tmp, lora.name), t0 = Date.now();
      let last = 0; r = await result(fetchPinnedFile(lora, realDest, { fetch, onBytes: (n) => { last = n; } }));
      ok(r === 'ok' && fs.statSync(realDest).size === lora.bytes && last === lora.bytes,
        `net.fetch: the real ${lora.name} (${(lora.bytes / 1e6).toFixed(0)} MB) downloads from Hugging Face and passes its SHA-256 check (${((Date.now() - t0) / 1000).toFixed(1)} s)`, r);
    }
  } catch (e) { ok(false, 'the Electron download test ran', e?.stack || String(e)); }
  server.close();
  console.log(`\n${passed} passed, ${fails} failed`);
  fs.rmSync(tmp, { recursive: true, force: true });
  app.exit(fails ? 1 : 0);
});
