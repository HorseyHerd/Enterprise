// Tests the desktop app's PDF printing (desktop/print.js) in real Electron: a small page, a very large one (a long
// score is several MB, far over the 2 MB a data: URL may be), exact page sizes with one page per sheet, two jobs at
// once, no JavaScript and no access to files on the computer.
// Run: npm run test:print            (on Linux without a display: xvfb-run -a npm run test:print)
import { app } from 'electron';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { pathToFileURL } from 'node:url';
import { htmlToPDF } from '../desktop/print.js';

app.commandLine.appendSwitch('enable-unsafe-swiftshader');
let fails = 0, passed = 0;
const ok = (c, msg, extra = '') => { if (c) passed++; else fails++; console.log(`${c ? 'ok  ' : 'FAIL'} ${msg}${!c && extra !== '' ? `\n     ${typeof extra === 'string' ? extra : JSON.stringify(extra)}` : ''}`); };
const text = (pdf) => pdf.toString('latin1');
const pages = (pdf) => (text(pdf).match(/\/Type\s*\/Page(?![a-zA-Z])/g) || []).length;
const box = (pdf) => { const m = text(pdf).match(/\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/); return m ? [Math.round(+m[1]), Math.round(+m[2])] : null; };

// The same page structure as sheet music (src/apps/music/notation.js partHTML): one SVG per sheet.
function scoreHTML(n, { w = 8.5, h = 11, pathsPerPage = 1500 } = {}) {
  const line = (k) => `<path d="M${(72 + (k % 9) * 0.123456).toFixed(6)} ${(100 + k * 0.811).toFixed(6)} L${(1028 - (k % 7) * 0.654321).toFixed(6)} ${(100 + k * 0.811).toFixed(6)} C300.123456 ${(110 + k).toFixed(4)} 500.654321 ${(90 + k).toFixed(4)} 700.987654 ${(100 + k).toFixed(4)}" stroke="#000" fill="none"/>`;
  const page = (i) => `<div class="pg"><svg xmlns="http://www.w3.org/2000/svg" width="${w}in" height="${h}in" viewBox="0 0 1100 ${(1100 * h / w).toFixed(1)}">${Array.from({ length: pathsPerPage }, (_, k) => line(k)).join('')}<text x="550" y="1380" text-anchor="middle" font-family="Georgia" font-size="16">${i} / ${n}</text></svg></div>`;
  return `<!doctype html><html><head><meta charset="utf-8"><title>Score</title><style>@page { size: ${w}in ${h}in; margin: 0; } html, body { margin: 0; padding: 0; background: #fff; } .pg { width: ${w}in; height: ${h}in; overflow: hidden; page-break-after: always; break-after: page; } .pg:last-child { page-break-after: auto; break-after: auto; } svg { display: block; }</style></head><body>${Array.from({ length: n }, (_, i) => page(i + 1)).join('')}</body></html>`;
}

// A 300 x 300 PNG of noise (it cannot be compressed), to see whether a page could pull a local file into its PDF.
function noisePNG(file) {
  const W = 300, H = 300, raw = Buffer.alloc((W * 3 + 1) * H);
  for (let i = 0; i < raw.length; i++) raw[i] = i % (W * 3 + 1) === 0 ? 0 : (Math.random() * 256) | 0;
  const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const t = Buffer.from(type); const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const c = Buffer.alloc(4); c.writeUInt32BE(crc(Buffer.concat([t, data]))); return Buffer.concat([len, t, data, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 2;
  fs.writeFileSync(file, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
}

app.whenReady().then(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ent-print-'));
  try {
    const small = await htmlToPDF('<!doctype html><meta charset="utf-8"><p>Hello from Enterprise</p>');
    ok(small.subarray(0, 5).toString() === '%PDF-' && pages(small) === 1 && JSON.stringify(box(small)) === '[596,843]', 'a small page prints on one A4 sheet', { pages: pages(small), box: box(small) });

    const bigHTML = scoreHTML(14);
    const t0 = Date.now(); const big = await htmlToPDF(bigHTML, { pageSize: { width: 8.5, height: 11 } });
    ok(bigHTML.length > 3e6 && pages(big) === 14 && JSON.stringify(box(big)) === '[612,792]', `a ${(bigHTML.length / 1e6).toFixed(1)} MB score prints: 14 Letter pages, one per sheet, none blank (${Date.now() - t0} ms)`, { pages: pages(big), box: box(big) });

    const [a4, slides] = await Promise.all([htmlToPDF(scoreHTML(3, { w: 8.27, h: 11.69, pathsPerPage: 200 }), { pageSize: { width: 8.27, height: 11.69 } }), htmlToPDF('<!doctype html><style>@page{size:1280px 720px;margin:0}</style><p>Slide</p>', { landscape: true })]);
    ok(pages(a4) === 3 && JSON.stringify(box(a4)) === '[595,842]' && pages(slides) === 1 && JSON.stringify(box(slides)) === '[960,540]', 'two jobs at once: an A4 score and a 16:9 slide page', { a4: [pages(a4), box(a4)], slides: [pages(slides), box(slides)] });

    const js = await htmlToPDF('<!doctype html><p>One page</p><script>for (let i = 0; i < 5; i++) { const d = document.createElement("div"); d.style.breakBefore = "page"; d.textContent = "Added by a script"; document.body.append(d); }</script>');
    ok(pages(js) === 1, 'scripts in the page do not run', { pages: pages(js) });

    const png = path.join(tmp, 'private.png'); noisePNG(png);
    const base = await htmlToPDF('<!doctype html><p>Picture:</p>');
    const withFile = await htmlToPDF(`<!doctype html><p>Picture:</p><img src="${pathToFileURL(png).href}" width="300" height="300">`);
    const withData = await htmlToPDF(`<!doctype html><p>Picture:</p><img src="data:image/png;base64,${fs.readFileSync(png).toString('base64')}" width="300" height="300">`);
    ok(withData.length > base.length + 150000, 'pictures inside the page are printed', { base: base.length, withData: withData.length });
    ok(withFile.length < base.length + 20000, 'a page cannot pull a file from the computer into the PDF', { base: base.length, withFile: withFile.length });
  } catch (e) {
    ok(false, 'the print test ran to the end', e.stack || e.message);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
    console.log(`\n${passed} passed, ${fails} failed`);
    app.exit(fails ? 1 : 0);
  }
});
