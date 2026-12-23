// QR codes (ISO/IEC 18004), written for Enterprise: byte mode, error correction level M, versions 1 to 10 (up to 213
// bytes, plenty for a web address). qrMatrix(text) → rows of booleans (true = dark); qrSVG(text) → an <svg> element.

// [version] → { ec: error correction codewords per block, blocks: [[count, data codewords per block], ...] } for level M
const M_LEVEL = [null,
  { ec: 10, blocks: [[1, 16]] }, { ec: 16, blocks: [[1, 28]] }, { ec: 26, blocks: [[1, 44]] }, { ec: 18, blocks: [[2, 32]] }, { ec: 24, blocks: [[2, 43]] },
  { ec: 16, blocks: [[4, 27]] }, { ec: 18, blocks: [[4, 31]] }, { ec: 22, blocks: [[2, 38], [2, 39]] }, { ec: 22, blocks: [[3, 36], [2, 37]] }, { ec: 26, blocks: [[4, 43], [1, 44]] }];
const ALIGN = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];

/* Reed–Solomon over GF(256), polynomial x^8 + x^4 + x^3 + x^2 + 1 */
function gfMul(x, y) { let z = 0; for (let i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >>> 7) * 0x11d); z ^= ((y >>> i) & 1) * x; } return z & 0xff; }
function rsGenerator(degree) {
  const g = new Array(degree).fill(0); g[degree - 1] = 1; let root = 1; // coefficients, highest power first (the leading 1 left out)
  for (let i = 0; i < degree; i++) { for (let j = 0; j < degree; j++) { g[j] = gfMul(g[j], root); if (j + 1 < degree) g[j] ^= g[j + 1]; } root = gfMul(root, 2); }
  return g;
}
function rsRemainder(data, gen) {
  const r = new Array(gen.length).fill(0);
  for (const b of data) { const f = b ^ r.shift(); r.push(0); for (let i = 0; i < gen.length; i++) r[i] ^= gfMul(gen[i], f); }
  return r;
}

/** The codewords for the text: data in blocks with error correction, interleaved as the standard says. */
function codewords(bytes, ver) {
  const spec = M_LEVEL[ver]; const capacity = spec.blocks.reduce((n, [c, d]) => n + c * d, 0);
  const bits = []; const put = (v, n) => { for (let i = n - 1; i >= 0; i--) bits.push((v >>> i) & 1); };
  put(0b0100, 4); put(bytes.length, ver < 10 ? 8 : 16); for (const b of bytes) put(b, 8);
  put(0, Math.min(4, capacity * 8 - bits.length)); while (bits.length % 8) bits.push(0);
  const data = []; for (let i = 0; i < bits.length; i += 8) data.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0));
  for (let pad = 0xec; data.length < capacity; pad ^= 0xec ^ 0x11) data.push(pad);
  const gen = rsGenerator(spec.ec); const blocks = []; let k = 0;
  for (const [count, len] of spec.blocks) for (let i = 0; i < count; i++) { const d = data.slice(k, k + len); k += len; blocks.push({ d, e: rsRemainder(d, gen) }); }
  const out = []; const maxD = Math.max(...blocks.map((b) => b.d.length));
  for (let i = 0; i < maxD; i++) for (const b of blocks) if (i < b.d.length) out.push(b.d[i]);
  for (let i = 0; i < spec.ec; i++) for (const b of blocks) out.push(b.e[i]);
  return out;
}

const MASKS = [(x, y) => (x + y) % 2 === 0, (x, y) => y % 2 === 0, (x) => x % 3 === 0, (x, y) => (x + y) % 3 === 0, (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0, (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0];

function build(ver, cw, mask) {
  const n = 17 + 4 * ver; const m = Array.from({ length: n }, () => new Array(n).fill(false)); const fn = Array.from({ length: n }, () => new Array(n).fill(false));
  const set = (x, y, dark) => { m[y][x] = dark; fn[y][x] = true; };
  const finder = (cx, cy) => { for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) { const x = cx + dx, y = cy + dy; if (x < 0 || y < 0 || x >= n || y >= n) continue; const d = Math.max(Math.abs(dx), Math.abs(dy)); set(x, y, d !== 2 && d !== 4); } };
  for (let i = 0; i < n; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  finder(3, 3); finder(n - 4, 3); finder(3, n - 4);
  const al = ALIGN[ver];
  for (const ay of al) for (const ax of al) { if ((ax === 6 && ay === 6) || (ax === 6 && ay === al[al.length - 1]) || (ax === al[al.length - 1] && ay === 6)) continue; for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(ax + dx, ay + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1); }
  // format information (level M = 00) with its BCH code, in both places
  const fdata = (0b00 << 3) | mask; let rem = fdata; for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  const fbits = ((fdata << 10) | rem) ^ 0x5412; const fb = (i) => ((fbits >>> i) & 1) === 1;
  for (let i = 0; i <= 5; i++) set(8, i, fb(i)); set(8, 7, fb(6)); set(8, 8, fb(7)); set(7, 8, fb(8)); for (let i = 9; i < 15; i++) set(14 - i, 8, fb(i));
  for (let i = 0; i < 8; i++) set(n - 1 - i, 8, fb(i)); for (let i = 8; i < 15; i++) set(8, n - 15 + i, fb(i)); set(8, n - 8, true);
  if (ver >= 7) { let r = ver; for (let i = 0; i < 12; i++) r = (r << 1) ^ ((r >>> 11) * 0x1f25); const vb = (ver << 12) | r; for (let i = 0; i < 18; i++) { const d = ((vb >>> i) & 1) === 1; const a = n - 11 + (i % 3), b = Math.floor(i / 3); set(a, b, d); set(b, a, d); } }
  // data, in two-column strips from the bottom right, skipping the timing column
  let bit = 0; const total = cw.length * 8;
  for (let right = n - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let v = 0; v < n; v++) for (let j = 0; j < 2; j++) {
      const x = right - j; const up = ((right + 1) & 2) === 0; const y = up ? n - 1 - v : v;
      if (fn[y][x]) continue;
      let dark = false; if (bit < total) { dark = ((cw[bit >>> 3] >>> (7 - (bit & 7))) & 1) === 1; bit++; }
      m[y][x] = dark !== MASKS[mask](x, y);
    }
  }
  return m;
}

/** The standard's penalty for a finished symbol: lower is easier to scan. */
function penalty(m) {
  const n = m.length; let p = 0; let dark = 0;
  const lines = [...m, ...m[0].map((_, x) => m.map((row) => row[x]))];
  for (const line of lines) {
    let run = 1; for (let i = 1; i <= n; i++) { if (i < n && line[i] === line[i - 1]) run++; else { if (run >= 5) p += 3 + run - 5; run = 1; } }
    const s = line.map((d) => (d ? '1' : '0')).join(''); for (const pat of ['10111010000', '00001011101']) { let at = s.indexOf(pat); while (at >= 0) { p += 40; at = s.indexOf(pat, at + 1); } }
  }
  for (let y = 0; y < n - 1; y++) for (let x = 0; x < n - 1; x++) { const c = m[y][x]; if (c === m[y][x + 1] && c === m[y + 1][x] && c === m[y + 1][x + 1]) p += 3; }
  for (const row of m) for (const d of row) if (d) dark++;
  p += Math.floor(Math.abs((dark * 100) / (n * n) - 50) / 5) * 10;
  return p;
}

export function qrMatrix(text) {
  const bytes = Array.from(new TextEncoder().encode(String(text)));
  let ver = 1; while (ver <= 10 && 4 + (ver < 10 ? 8 : 16) + bytes.length * 8 > M_LEVEL[ver].blocks.reduce((n, [c, d]) => n + c * d, 0) * 8) ver++;
  if (ver > 10) throw new Error('Too long for a QR code');
  const cw = codewords(bytes, ver);
  let best = null, bestP = Infinity;
  for (let mask = 0; mask < 8; mask++) { const m = build(ver, cw, mask); const p = penalty(m); if (p < bestP) { best = m; bestP = p; } }
  return best;
}

/** An <svg> of the QR code with a quiet zone, dark on light whatever the theme. */
export function qrSVG(text, { size = 220, margin = 4, dark = '#111', light = '#fff' } = {}) {
  const m = qrMatrix(text); const n = m.length + margin * 2; const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg'); svg.setAttribute('viewBox', `0 0 ${n} ${n}`); svg.setAttribute('width', size); svg.setAttribute('height', size); svg.setAttribute('shape-rendering', 'crispEdges');
  svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', 'QR code: ' + text);
  const bg = document.createElementNS(NS, 'rect'); bg.setAttribute('width', n); bg.setAttribute('height', n); bg.setAttribute('fill', light); svg.append(bg);
  let d = ''; m.forEach((row, y) => row.forEach((on, x) => { if (on) d += `M${x + margin} ${y + margin}h1v1h-1z`; }));
  const path = document.createElementNS(NS, 'path'); path.setAttribute('d', d); path.setAttribute('fill', dark); svg.append(path);
  return svg;
}
