// TIFF export: 8-bit RGB (RGBA when the picture has transparency), lossless, optionally Deflate-compressed
// with a horizontal predictor. Opens in every pro photo, print and layout app.

async function deflate(bytes) {
  const cs = new CompressionStream('deflate'); // zlib stream, which is what TIFF's "Adobe Deflate" expects
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(cs)).arrayBuffer());
}

/**
 * @param {ImageData} img straight (not premultiplied) RGBA
 * @param {{compress?: boolean, dpi?: number}} opts
 * @returns {Promise<Blob>}
 */
export async function writeTIFF(img, { compress = true, dpi = 72 } = {}) {
  const { width: w, height: h, data } = img;
  let alpha = false; for (let i = 3; i < data.length; i += 4) if (data[i] !== 255) { alpha = true; break; }
  const spp = alpha ? 4 : 3; const rowBytes = w * spp;
  const rowsPerStrip = Math.max(1, Math.min(h, Math.floor(262144 / rowBytes)));
  const strips = [];
  for (let y0 = 0; y0 < h; y0 += rowsPerStrip) {
    const rows = Math.min(rowsPerStrip, h - y0); const s = new Uint8Array(rows * rowBytes);
    for (let y = 0; y < rows; y++) {
      const src = (y0 + y) * w * 4, dst = y * rowBytes;
      if (alpha) s.set(data.subarray(src, src + w * 4), dst);
      else for (let x = 0; x < w; x++) { s[dst + x * 3] = data[src + x * 4]; s[dst + x * 3 + 1] = data[src + x * 4 + 1]; s[dst + x * 3 + 2] = data[src + x * 4 + 2]; }
      if (compress) for (let x = rowBytes - 1; x >= spp; x--) s[dst + x] = (s[dst + x] - s[dst + x - spp]) & 255; // predictor 2
    }
    strips.push(s);
  }
  const body = compress ? await Promise.all(strips.map(deflate)) : strips;

  // Layout: header | strips | IFD | values that do not fit in a tag
  const software = 'Enterprise Photo\0';
  const tags = [
    [256, 4, 1, w], [257, 4, 1, h], [258, 3, spp, 'bps'], [259, 3, 1, compress ? 8 : 1], [262, 3, 1, 2],
    [273, 4, body.length, 'offsets'], [277, 3, 1, spp], [278, 4, 1, rowsPerStrip], [279, 4, body.length, 'counts'],
    [282, 5, 1, 'xres'], [283, 5, 1, 'yres'], [284, 3, 1, 1], [296, 3, 1, 2], [305, 2, software.length, 'sw'],
    ...(compress ? [[317, 3, 1, 2]] : []), ...(alpha ? [[338, 3, 1, 2]] : []),
  ];
  let pos = 8; const stripOffsets = body.map((b) => { const o = pos; pos += b.length + (b.length & 1); return o; });
  const ifdAt = pos; const ifdSize = 2 + tags.length * 12 + 4; let extra = ifdAt + ifdSize;
  const extras = []; const place = (bytes) => { const o = extra; extras.push(bytes); extra += bytes.length + (bytes.length & 1); return o; };
  const u16s = (arr) => { const b = new Uint8Array(arr.length * 2); const v = new DataView(b.buffer); arr.forEach((x, i) => v.setUint16(i * 2, x, true)); return b; };
  const u32s = (arr) => { const b = new Uint8Array(arr.length * 4); const v = new DataView(b.buffer); arr.forEach((x, i) => v.setUint32(i * 4, x, true)); return b; };
  const values = {
    bps: spp > 2 ? place(u16s(new Array(spp).fill(8))) : null,
    offsets: body.length > 1 ? place(u32s(stripOffsets)) : stripOffsets[0],
    counts: body.length > 1 ? place(u32s(body.map((b) => b.length))) : body[0].length,
    xres: place(u32s([dpi, 1])), yres: place(u32s([dpi, 1])),
    sw: place(new TextEncoder().encode(software)),
  };
  const ifd = new Uint8Array(ifdSize); const v = new DataView(ifd.buffer);
  v.setUint16(0, tags.length, true);
  tags.forEach(([tag, type, count, val], i) => {
    const o = 2 + i * 12; v.setUint16(o, tag, true); v.setUint16(o + 2, type, true); v.setUint32(o + 4, count, true);
    const value = typeof val === 'string' ? values[val] : val;
    if (type === 3 && count === 1) v.setUint16(o + 8, value, true); else v.setUint32(o + 8, value, true);
  });
  v.setUint32(2 + tags.length * 12, 0, true); // no next IFD
  const header = new Uint8Array(8); const hv = new DataView(header.buffer); header[0] = 0x49; header[1] = 0x49; hv.setUint16(2, 42, true); hv.setUint32(4, ifdAt, true);
  const parts = [header]; const pad = new Uint8Array(1);
  for (const b of body) { parts.push(b); if (b.length & 1) parts.push(pad); }
  parts.push(ifd); for (const b of extras) { parts.push(b); if (b.length & 1) parts.push(pad); }
  return new Blob(parts, { type: 'image/tiff' });
}
