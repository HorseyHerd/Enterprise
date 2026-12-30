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
export async function encodePNG({ width, height, data, channels = 4, bitDepth = 8, text = null }) {
  const type = { 1: 0, 2: 4, 3: 2, 4: 6 }[channels]; if (type == null) throw new Error('PNG: channels must be 1–4');
  if (bitDepth !== 8 && bitDepth !== 16) throw new Error('PNG: bit depth must be 8 or 16');
  const bpp = channels * (bitDepth / 8), stride = width * bpp;
  const raw = new Uint8Array((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const o = y * (stride + 1); raw[o] = 0; // no filter
    if (bitDepth === 8) raw.set(data.subarray(y * width * channels, (y + 1) * width * channels), o + 1);
    else for (let i = 0, s = y * width * channels; i < width * channels; i++) { const v = data[s + i]; raw[o + 1 + i * 2] = v >> 8; raw[o + 2 + i * 2] = v & 255; } // big-endian samples
  }
  const ihdr = new Uint8Array(13); const hv = new DataView(ihdr.buffer);
  hv.setUint32(0, width); hv.setUint32(4, height); ihdr[8] = bitDepth; ihdr[9] = type; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr)];
  for (const [k, v] of Object.entries(text || {})) { const latin = (s) => String(s).replace(/[^\x20-\x7e]/g, '?'); parts.push(chunk('tEXt', new TextEncoder().encode(latin(k).slice(0, 79) + '\0' + latin(v)))); }
  parts.push(chunk('IDAT', await zlib(raw)), chunk('IEND', new Uint8Array(0)));
  return new Blob(parts, { type: 'image/png' });
}
