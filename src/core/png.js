// PNG files written by hand, for what a canvas cannot save: 16 bits per channel (depth passes, film work)
// and text notes inside the file (like the distances a depth picture covers).

const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(bytes, crc = 0xffffffff) { for (let i = 0; i < bytes.length; i++) crc = CRC[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8); return crc; }

function chunk(type, data) {
  const out = new Uint8Array(12 + data.length); const v = new DataView(out.buffer);
  v.setUint32(0, data.length); for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8); v.setUint32(8 + data.length, (crc32(out.subarray(4, 8 + data.length)) ^ 0xffffffff) >>> 0);
  return out;
}

async function zlib(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate')); // zlib-wrapped, as PNG wants
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/**
 * Encode a picture as PNG.
 * data: rows from the top; 8-bit pictures take a Uint8Array/Uint8ClampedArray, 16-bit ones a Uint16Array (0–65535).
 * channels: 1 (gray), 2 (gray + alpha), 3 (RGB) or 4 (RGBA). text: { key: value } notes stored in the file.
 */
export async function encodePNG({ width, height, data, channels = 4, bitDepth = 8, text = null, filter = 'none' }) {
  const type = { 1: 0, 2: 4, 3: 2, 4: 6 }[channels]; if (type == null) throw new Error('PNG: channels must be 1–4');
  if (bitDepth !== 8 && bitDepth !== 16) throw new Error('PNG: bit depth must be 8 or 16');
  const bpp = channels * (bitDepth / 8), stride = width * bpp;
  const raw = new Uint8Array((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const o = y * (stride + 1); raw[o] = 0; // no filter
    if (bitDepth === 8) raw.set(data.subarray(y * width * channels, (y + 1) * width * channels), o + 1);
    else for (let i = 0, s = y * width * channels; i < width * channels; i++) { const v = data[s + i]; raw[o + 1 + i * 2] = v >> 8; raw[o + 2 + i * 2] = v & 255; } // big-endian samples
  }
  if (filter !== 'none') applyFilters(raw, height, stride, bpp, filter); // smaller files for smooth pictures (paint layers, maps)
  const ihdr = new Uint8Array(13); const hv = new DataView(ihdr.buffer);
  hv.setUint32(0, width); hv.setUint32(4, height); ihdr[8] = bitDepth; ihdr[9] = type; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr)];
  for (const [k, v] of Object.entries(text || {})) { const latin = (s) => String(s).replace(/[^\x20-\x7e]/g, '?'); parts.push(chunk('tEXt', new TextEncoder().encode(latin(k).slice(0, 79) + '\0' + latin(v)))); }
  parts.push(chunk('IDAT', await zlib(raw)), chunk('IEND', new Uint8Array(0)));
  return new Blob(parts, { type: 'image/png' });
}

/** Filters each row in place (PNG filter types 1–4), choosing per row the one that leaves the smallest numbers. */
function applyFilters(raw, height, stride, bpp, mode) {
  const row = stride + 1; const prev = new Uint8Array(stride), cur = new Uint8Array(stride), best = new Uint8Array(stride), tryRow = new Uint8Array(stride);
  for (let y = 0; y < height; y++) {
    const o = y * row; cur.set(raw.subarray(o + 1, o + row));
    const kinds = mode === 'up' ? [2] : [0, 1, 2, 4]; let bestKind = 0, bestScore = Infinity;
    for (const k of kinds) {
      let score = 0;
      for (let i = 0; i < stride; i++) {
        const a = i >= bpp ? cur[i - bpp] : 0, b = prev[i], c = i >= bpp ? prev[i - bpp] : 0; let pr = 0;
        if (k === 1) pr = a; else if (k === 2) pr = b; else if (k === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); pr = pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
        const v = (cur[i] - pr) & 255; tryRow[i] = v; score += v < 128 ? v : 256 - v;
        if (score >= bestScore) break;
      }
      if (score < bestScore) { bestScore = score; bestKind = k; best.set(tryRow); }
    }
    raw[o] = bestKind; raw.set(best, o + 1); prev.set(cur);
  }
}

async function unzlib(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
/**
 * Reads a PNG exactly, 16 bits included (a browser would round those to 8). Gray, gray + alpha, RGB and RGBA at 8 or
 * 16 bits, not interlaced: what encodePNG writes and what most programs save. Returns rows from the top:
 * { width, height, channels, bitDepth, data } with data a Uint8Array (8-bit) or Uint16Array (16-bit); null if this
 * reader can't read the file (then a browser decoder can still show it).
 */
export async function decodePNG(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input instanceof Blob ? await input.arrayBuffer() : input);
  const sig = [137, 80, 78, 71, 13, 10, 26, 10]; if (bytes.length < 33 || sig.some((v, i) => bytes[i] !== v)) return null;
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength); let pos = 8, width = 0, height = 0, bitDepth = 0, type = -1, interlace = 0; const idat = [];
  while (pos + 8 <= bytes.length) {
    const len = dv.getUint32(pos), t = String.fromCharCode(bytes[pos + 4], bytes[pos + 5], bytes[pos + 6], bytes[pos + 7]); const d = pos + 8;
    if (d + len > bytes.length) return null;
    if (t === 'IHDR') { width = dv.getUint32(d); height = dv.getUint32(d + 4); bitDepth = bytes[d + 8]; type = bytes[d + 9]; interlace = bytes[d + 12]; }
    else if (t === 'IDAT') idat.push(bytes.subarray(d, d + len));
    else if (t === 'IEND') break;
    pos = d + len + 4;
  }
  const channels = { 0: 1, 4: 2, 2: 3, 6: 4 }[type];
  if (!channels || (bitDepth !== 8 && bitDepth !== 16) || interlace || !width || !height || width * height > 16384 * 16384) return null;
  const total = idat.reduce((n, c) => n + c.length, 0); const z = new Uint8Array(total); let k = 0; for (const c of idat) { z.set(c, k); k += c.length; }
  let raw; try { raw = await unzlib(z); } catch { return null; }
  const bpp = channels * bitDepth / 8, stride = width * bpp; if (raw.length < (stride + 1) * height) return null;
  const out = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)], src = y * (stride + 1) + 1, o = y * stride, up = o - stride;
    for (let i = 0; i < stride; i++) {
      const x = raw[src + i], a = i >= bpp ? out[o + i - bpp] : 0, b = y ? out[up + i] : 0, c = y && i >= bpp ? out[up + i - bpp] : 0; let v;
      if (f === 0) v = x; else if (f === 1) v = x + a; else if (f === 2) v = x + b; else if (f === 3) v = x + ((a + b) >> 1);
      else if (f === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v = x + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c); }
      else return null;
      out[o + i] = v & 255;
    }
  }
  if (bitDepth === 8) return { width, height, channels, bitDepth, data: out };
  const d16 = new Uint16Array(width * height * channels); for (let i = 0; i < d16.length; i++) d16[i] = (out[i * 2] << 8) | out[i * 2 + 1];
  return { width, height, channels, bitDepth, data: d16 };
}

