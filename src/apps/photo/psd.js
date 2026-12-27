// PSD documents: write layered files and read them back. 8-bit RGB with transparency, layer names, visibility,
// opacity, fill opacity, blend modes, layer masks, folders (with pass-through) and clipping masks. Files from other
// apps may also be 16-bit, grayscale or CMYK. Things Enterprise has no equivalent for (most adjustment layers,
// smart objects, layer effects) come in as plain layers or are left out, and are listed in `notes`.

const BLEND_TO_PSD = { 'source-over': 'norm', multiply: 'mul ', screen: 'scrn', overlay: 'over', darken: 'dark', lighten: 'lite', 'color-dodge': 'div ', 'color-burn': 'idiv', 'hard-light': 'hLit', 'soft-light': 'sLit', difference: 'diff', exclusion: 'smud', hue: 'hue ', saturation: 'sat ', color: 'colr', luminosity: 'lum ',
  dissolve: 'diss', 'linear-burn': 'lbrn', 'darker-color': 'dkCl', 'linear-dodge': 'lddg', 'lighter-color': 'lgCl', 'vivid-light': 'vLit', 'linear-light': 'lLit', 'pin-light': 'pLit', 'hard-mix': 'hMix', subtract: 'fsub', divide: 'fdiv', 'pass-through': 'pass' };
const PSD_TO_BLEND = Object.fromEntries(Object.entries(BLEND_TO_PSD).map(([k, v]) => [v, k]));
const SECTION = { open: 1, closed: 2, end: 3 };

/* ---------- byte helpers ---------- */
class Writer {
  constructor() { this.chunks = []; this.buf = new Uint8Array(1 << 16); this.pos = 0; this.total = 0; }
  ensure(n) { if (this.pos + n > this.buf.length) this.flush(Math.max(n, 1 << 16)); }
  flush(next = 1 << 16) { if (this.pos) this.chunks.push(this.buf.slice(0, this.pos)); this.total += this.pos; this.buf = new Uint8Array(next); this.pos = 0; }
  u8(v) { this.ensure(1); this.buf[this.pos++] = v & 255; }
  u16(v) { this.ensure(2); this.buf[this.pos++] = (v >> 8) & 255; this.buf[this.pos++] = v & 255; }
  i16(v) { this.u16(v < 0 ? v + 65536 : v); }
  u32(v) { this.ensure(4); this.buf[this.pos++] = (v >>> 24) & 255; this.buf[this.pos++] = (v >>> 16) & 255; this.buf[this.pos++] = (v >>> 8) & 255; this.buf[this.pos++] = v & 255; }
  i32(v) { this.u32(v >>> 0); }
  str(s) { for (const c of s) this.u8(c.charCodeAt(0)); }
  bytes(b) { if (b.length > 1 << 15) { this.flush(); this.chunks.push(b); this.total += b.length; return; } this.ensure(b.length); this.buf.set(b, this.pos); this.pos += b.length; }
  get length() { return this.total + this.pos; }
  blob(type) { this.flush(); return new Blob(this.chunks, { type }); }
}
/** Length-prefixed section: writes a placeholder, runs fn, then fills in the length (padded to `pad`). */
function section(w, fn, pad = 1) {
  const sub = new Writer(); fn(sub); sub.flush();
  let len = sub.total; const extra = (pad - (len % pad)) % pad;
  w.u32(len + extra); for (const c of sub.chunks) w.bytes(c); for (let i = 0; i < extra; i++) w.u8(0);
}

/* ---------- PackBits (RLE) ---------- */
function packRow(src, start, len, out) { // appends to out (array of numbers); returns bytes written
  let i = 0; const begin = out.length;
  while (i < len) {
    let run = 1; while (i + run < len && run < 128 && src[start + i + run] === src[start + i]) run++;
    if (run >= 3) { out.push(257 - run, src[start + i]); i += run; continue; }
    let lit = 1; while (i + lit < len && lit < 128) { const j = i + lit; if (j + 2 < len && src[start + j] === src[start + j + 1] && src[start + j] === src[start + j + 2]) break; lit++; }
    out.push(lit - 1); for (let k = 0; k < lit; k++) out.push(src[start + i + k]); i += lit;
  }
  return out.length - begin;
}
/** One channel (planar bytes, w×h) as PSD RLE: {counts: Uint16Array(h), data: Uint8Array}. */
function rleChannel(plane, w, h) {
  const counts = new Uint16Array(h); const out = [];
  for (let y = 0; y < h; y++) counts[y] = packRow(plane, y * w, w, out);
  return { counts, data: Uint8Array.from(out) };
}
function unpackBits(src, pos, end, out, outPos, outLen) {
  let o = outPos; const stop = outPos + outLen;
  while (pos < end && o < stop) {
    let n = src[pos++]; if (n > 127) n -= 256;
    if (n >= 0) { const c = Math.min(n + 1, stop - o); out.set(src.subarray(pos, pos + c), o); pos += n + 1; o += c; }
    else if (n !== -128) { const c = Math.min(1 - n, stop - o); out.fill(src[pos++], o, o + c); o += c; }
  }
  return pos;
}

/* ---------- Writing ---------- */
function bounds(data, w, h) {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) { const row = y * w * 4; for (let x = 0; x < w; x++) if (data[row + x * 4 + 3]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; y1 = y; } }
  return x1 < 0 ? null : { x0, y0, x1: x1 + 1, y1: y1 + 1 };
}
function planes(data, w, r) { // straight RGBA -> 4 planes (R, G, B, A) cropped to r
  const cw = r.x1 - r.x0, ch = r.y1 - r.y0; const P = [0, 1, 2, 3].map(() => new Uint8Array(cw * ch));
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) { const s = ((r.y0 + y) * w + r.x0 + x) * 4, d = y * cw + x; P[0][d] = data[s]; P[1][d] = data[s + 1]; P[2][d] = data[s + 2]; P[3][d] = data[s + 3]; }
  return P;
}
function pascalName(name) { const ascii = Array.from(String(name || 'Layer')).map((c) => (c.charCodeAt(0) < 128 ? c : '?')).join('').slice(0, 255); return ascii; }

/**
 * Write a layered PSD. `layers` (bottom first): {name, imageData (doc size, straight RGBA) | null, opacity 0..1, blend, hidden,
 * mask: Uint8Array alpha (doc size) | null, maskDisabled, clip, fillOpacity, lockAlpha, section: 'open'|'closed'|'end'}.
 * A folder is written as an 'end' marker, then the layers in it, then the folder itself ('open' or 'closed').
 * `merged`: ImageData of the whole picture (shown by apps that do not read layers).
 */
export function writePSD({ width, height, layers, merged }) {
  const w = new Writer();
  w.str('8BPS'); w.u16(1); for (let i = 0; i < 6; i++) w.u8(0); w.u16(4); w.u32(height); w.u32(width); w.u16(8); w.u16(3);
  w.u32(0); // color mode data
  w.u32(0); // image resources
  // Prepare channel data per layer.
  const prepared = layers.map((L) => {
    const r = L.imageData ? bounds(L.imageData.data, width, height) : null;
    const chans = [];
    if (r) { const P = planes(L.imageData.data, width, r); const cw = r.x1 - r.x0, ch = r.y1 - r.y0; for (const [id, plane] of [[-1, P[3]], [0, P[0]], [1, P[1]], [2, P[2]]]) chans.push({ id, rle: rleChannel(plane, cw, ch) }); }
    else for (const id of [-1, 0, 1, 2]) chans.push({ id, empty: true });
    if (L.mask) chans.push({ id: -2, rle: rleChannel(L.mask, width, height) });
    return { L, r: r || { x0: 0, y0: 0, x1: 0, y1: 0 }, chans };
  });
  const chanLen = (c) => (c.empty ? 2 : 2 + c.rle.counts.length * 2 + c.rle.data.length);
  section(w, (s) => { // layer and mask information
    section(s, (li) => { // layer info
      li.i16(-prepared.length); // negative: the merged image's first alpha channel is its transparency
      for (const { L, r, chans } of prepared) {
        li.i32(r.y0); li.i32(r.x0); li.i32(r.y1); li.i32(r.x1);
        li.u16(chans.length); for (const c of chans) { li.i16(c.id); li.u32(chanLen(c)); }
        li.str('8BIM'); li.str(BLEND_TO_PSD[L.blend] || 'norm');
        li.u8(Math.round(Math.max(0, Math.min(1, L.opacity ?? 1)) * 255)); li.u8(L.clip ? 1 : 0); li.u8((L.lockAlpha ? 1 : 0) | (L.hidden ? 2 : 0) | (L.section ? 0x18 : 0)); li.u8(0);
        section(li, (ex) => {
          if (L.mask) section(ex, (m) => { m.i32(0); m.i32(0); m.i32(height); m.i32(width); m.u8(0); m.u8(L.maskDisabled ? 2 : 0); m.u16(0); });
          else ex.u32(0);
          ex.u32(0); // blending ranges
          const nm = pascalName(L.name); const padded = 4 - ((nm.length + 1) % 4 || 4); ex.u8(nm.length); ex.str(nm); for (let i = 0; i < padded % 4; i++) ex.u8(0);
          // Unicode name
          ex.str('8BIM'); ex.str('luni'); const uni = String(L.name || 'Layer'); section(ex, (u) => { u.u32(uni.length); for (let i = 0; i < uni.length; i++) u.u16(uni.charCodeAt(i)); }, 4);
          if (L.section) { ex.str('8BIM'); ex.str('lsct'); if (L.section === 'end') { ex.u32(4); ex.u32(SECTION.end); } else { ex.u32(12); ex.u32(SECTION[L.section] || 1); ex.str('8BIM'); ex.str(BLEND_TO_PSD[L.blend] || 'pass'); } }
          if (L.fillOpacity != null && L.fillOpacity < 1) { ex.str('8BIM'); ex.str('iOpa'); ex.u32(4); ex.u8(Math.round(Math.max(0, L.fillOpacity) * 255)); ex.u8(0); ex.u8(0); ex.u8(0); }
        });
      }
      for (const { chans } of prepared) for (const c of chans) { if (c.empty) { li.u16(0); continue; } li.u16(1); for (const n of c.rle.counts) li.u16(n); li.bytes(c.rle.data); }
    }, 2);
    s.u32(0); // global layer mask info
  });
  // Merged image (RLE, planar R G B A).
  const P = planes(merged.data, width, { x0: 0, y0: 0, x1: width, y1: height }); const R = P.map((p) => rleChannel(p, width, height));
  w.u16(1); for (const r of R) for (const n of r.counts) w.u16(n); for (const r of R) w.bytes(r.data);
  return w.blob('image/vnd.adobe.photoshop');
}

/* ---------- Reading ---------- */
class Reader {
  constructor(buf) { this.b = new Uint8Array(buf); this.v = new DataView(this.b.buffer, this.b.byteOffset, this.b.byteLength); this.p = 0; }
  u8() { return this.b[this.p++]; }
  u16() { const v = this.v.getUint16(this.p); this.p += 2; return v; }
  i16() { const v = this.v.getInt16(this.p); this.p += 2; return v; }
  u32() { const v = this.v.getUint32(this.p); this.p += 4; return v; }
  i32() { const v = this.v.getInt32(this.p); this.p += 4; return v; }
  str(n) { let s = ''; for (let i = 0; i < n; i++) s += String.fromCharCode(this.b[this.p++]); return s; }
  skip(n) { this.p += n; }
}
async function inflate(bytes) {
  const ds = new DecompressionStream('deflate'); const out = new Response(new Blob([bytes]).stream().pipeThrough(ds));
  return new Uint8Array(await out.arrayBuffer());
}
/** Decode one channel's pixels to 8 bits (w×h bytes). */
async function readChannelData(rd, end, cw, ch, depth) {
  const bpc = depth === 16 ? 2 : depth === 32 ? 4 : 1; const rowBytes = cw * bpc; const raw = new Uint8Array(rowBytes * ch);
  const comp = rd.u16();
  if (comp === 0) raw.set(rd.b.subarray(rd.p, rd.p + raw.length));
  else if (comp === 1) { const counts = []; for (let y = 0; y < ch; y++) counts.push(rd.u16()); let pos = rd.p; for (let y = 0; y < ch; y++) { unpackBits(rd.b, pos, pos + counts[y], raw, y * rowBytes, rowBytes); pos += counts[y]; } }
  else if (comp === 2 || comp === 3) {
    const z = await inflate(rd.b.subarray(rd.p, end)); raw.set(z.subarray(0, raw.length));
    if (comp === 3) { // undo the per-row prediction
      if (bpc === 1) for (let y = 0; y < ch; y++) for (let x = 1; x < cw; x++) raw[y * rowBytes + x] = (raw[y * rowBytes + x] + raw[y * rowBytes + x - 1]) & 255;
      else if (bpc === 2) for (let y = 0; y < ch; y++) { let prev = 0; for (let x = 0; x < cw; x++) { const i = y * rowBytes + x * 2; const v = (((raw[i] << 8) | raw[i + 1]) + prev) & 65535; raw[i] = v >> 8; raw[i + 1] = v & 255; prev = v; } }
    }
  }
  rd.p = end;
  if (bpc === 1) return raw;
  const out = new Uint8Array(cw * ch);
  if (bpc === 2) for (let i = 0; i < out.length; i++) out[i] = raw[i * 2];
  else { const dv = new DataView(raw.buffer); for (let i = 0; i < out.length; i++) out[i] = Math.max(0, Math.min(255, Math.round(Math.pow(Math.max(0, dv.getFloat32(i * 4)), 1 / 2.2) * 255))); }
  return out;
}
function toRGBA(chans, n, mode) { // chans: map id -> Uint8Array
  const out = new Uint8ClampedArray(n * 4); const a = chans[-1];
  for (let i = 0; i < n; i++) {
    let r, g, b;
    if (mode === 1 || mode === 8) { r = g = b = chans[0]?.[i] ?? 0; }
    else if (mode === 4) { const c = 255 - (chans[0]?.[i] ?? 255), m = 255 - (chans[1]?.[i] ?? 255), y = 255 - (chans[2]?.[i] ?? 255), k = 255 - (chans[3]?.[i] ?? 255); r = 255 - Math.min(255, c + k); g = 255 - Math.min(255, m + k); b = 255 - Math.min(255, y + k); } // stored inverted
    else { r = chans[0]?.[i] ?? 0; g = chans[1]?.[i] ?? 0; b = chans[2]?.[i] ?? 0; }
    out[i * 4] = r; out[i * 4 + 1] = g; out[i * 4 + 2] = b; out[i * 4 + 3] = a ? a[i] : 255;
  }
  return out;
}
const ADJ_KEYS = { levl: 'Levels', curv: 'Curves', hue2: 'Hue/Saturation', hue: 'Hue/Saturation', brit: 'Brightness/Contrast', blnc: 'Color balance', blwh: 'Black & white', mixr: 'Channel mixer', selc: 'Selective color', phfl: 'Photo filter', vibA: 'Vibrance', expA: 'Exposure', grdm: 'Gradient map', clrL: 'Color lookup', SoCo: 'Solid color fill', GdFl: 'Gradient fill', PtFl: 'Pattern fill', nvrt: 'Invert', post: 'Posterize', thrs: 'Threshold' };

/** Read a PSD file. Returns {width, height, layers (bottom first), merged: ImageData|null, notes: string[]}. */
export async function readPSD(buffer) {
  const rd = new Reader(buffer);
  if (rd.str(4) !== '8BPS') throw new Error('This is not a PSD file.');
  const version = rd.u16(); if (version !== 1) throw new Error('Large documents (.psb) are not supported yet. Save it as .psd in your other app.');
  rd.skip(6); const nch = rd.u16(), height = rd.u32(), width = rd.u32(), depth = rd.u16(), mode = rd.u16();
  if (![1, 3, 4, 8].includes(mode)) throw new Error('This PSD uses a color mode Enterprise can not open (only RGB, grayscale and CMYK).');
  if (![8, 16, 32].includes(depth)) throw new Error('This PSD uses ' + depth + '-bit color, which Enterprise can not open.');
  rd.skip(rd.u32()); rd.skip(rd.u32()); // color mode data, image resources
  const notes = new Set(); const layers = [];
  const lmLen = rd.u32(); const lmEnd = rd.p + lmLen;
  if (lmLen > 0) {
    const liLen = rd.u32(); const liEnd = rd.p + liLen;
    if (liLen > 0) {
      const count = Math.abs(rd.i16()); const recs = [];
      for (let i = 0; i < count; i++) {
        const top = rd.i32(), left = rd.i32(), bottom = rd.i32(), right = rd.i32();
        const nc = rd.u16(); const chans = []; for (let c = 0; c < nc; c++) chans.push({ id: rd.i16(), len: rd.u32() });
        rd.skip(4); const key = rd.str(4); const opacity = rd.u8() / 255; const clipping = rd.u8(); const flags = rd.u8(); rd.skip(1);
        const exLen = rd.u32(); const exEnd = rd.p + exLen;
        const mLen = rd.u32(); let mask = null;
        if (mLen >= 20) { const t = rd.i32(), l = rd.i32(), b = rd.i32(), r = rd.i32(); const def = rd.u8(); const mf = rd.u8(); mask = { top: t, left: l, bottom: b, right: r, def, disabled: !!(mf & 2) }; rd.skip(mLen - 18); } else rd.skip(mLen);
        rd.skip(rd.u32()); // blending ranges
        const nl = rd.u8(); let name = rd.str(nl); rd.skip((4 - ((nl + 1) % 4)) % 4);
        let divider = 0; let sectionBlend = null; let fillOpacity = 1; let adj = null;
        while (rd.p + 12 <= exEnd) {
          const sig = rd.str(4); if (sig !== '8BIM' && sig !== '8B64') break; const k = rd.str(4); const len = rd.u32(); const start = rd.p;
          if (k === 'luni') { const n = rd.u32(); let s = ''; for (let j = 0; j < n; j++) s += String.fromCharCode(rd.u16()); name = s.replace(/\0+$/, '') || name; }
          else if (k === 'lsct' || k === 'lsdk') { divider = rd.u32(); if (len >= 12 && rd.str(4) === '8BIM') sectionBlend = rd.str(4); }
          else if (k === 'iOpa' && len >= 1) fillOpacity = rd.u8() / 255;
          else if (ADJ_KEYS[k]) adj = adj || { key: k, data: rd.b.subarray(start, start + len) };
          else if (k === 'SoLd' || k === 'PlLd' || k === 'SoLE') notes.add('Smart objects came in as normal layers.');
          else if (k === 'lfx2' || k === 'lrFX') notes.add('Layer effects (shadows, strokes, glows) were left out.');
          else if (k === 'TySh' || k === 'tySh') notes.add('Text layers came in as pictures.');
          rd.p = start + len + (len % 2);
        }
        rd.p = exEnd;
        recs.push({ top, left, bottom, right, chans, key, opacity, clipping, hidden: !!(flags & 2), lockAlpha: !!(flags & 1), mask, name, divider, sectionBlend, fillOpacity, adj });
      }
      for (const L of recs) {
        const cw = Math.max(0, L.right - L.left), ch = Math.max(0, L.bottom - L.top); const data = {};
        for (const c of L.chans) {
          const end = rd.p + c.len; if (c.len < 2) { rd.p = end; continue; }
          if (c.id === -2 && L.mask) { const mw = Math.max(0, L.mask.right - L.mask.left), mh = Math.max(0, L.mask.bottom - L.mask.top); L.mask.data = mw && mh ? await readChannelData(rd, end, mw, mh, depth) : null; rd.p = end; continue; }
          if (c.id < -2 || !cw || !ch) { rd.p = end; continue; } // real user mask (-3) etc.
          data[c.id] = await readChannelData(rd, end, cw, ch, depth);
        }
        L.pixels = cw && ch ? toRGBA(data, cw * ch, mode) : null;
      }
      // Bottom first. A folder is a marker record, then its layers, then the folder record: each layer gets the key of
      // its folder (parentKey), and folders come after the layers in them.
      const open = []; let nextKey = 1;
      const maskOf = (L) => (L.mask ? { left: L.mask.left, top: L.mask.top, width: L.mask.right - L.mask.left, height: L.mask.bottom - L.mask.top, data: L.mask.data, def: L.mask.def, disabled: L.mask.disabled } : null);
      for (const L of recs) {
        if (L.divider === 3) { open.push(nextKey++); continue; } // the bottom of a folder
        if (L.divider === 1 || L.divider === 2) {
          const key = open.length ? open.pop() : nextKey++;
          const bk = L.key === 'pass' || L.sectionBlend === 'pass' ? 'pass' : L.key;
          layers.push({ group: true, key, parentKey: open.length ? open[open.length - 1] : null, name: L.name, opacity: L.opacity, hidden: L.hidden, collapsed: L.divider === 2,
            blend: PSD_TO_BLEND[bk] || 'pass-through', clip: !!L.clipping, fillOpacity: L.fillOpacity, mask: maskOf(L) });
          continue;
        }
        let adj = null;
        if (L.adj) {
          if (L.adj.key === 'nvrt') adj = { kind: 'invert', params: {} };
          else if (L.adj.key === 'post' && L.adj.data.length >= 2) adj = { kind: 'posterize', params: { levels: (L.adj.data[0] << 8) | L.adj.data[1] } };
          else if (L.adj.key === 'thrs' && L.adj.data.length >= 2) adj = { kind: 'threshold', params: { level: (L.adj.data[0] << 8) | L.adj.data[1] } };
          else { notes.add(`${ADJ_KEYS[L.adj.key]} adjustment layers are not supported yet and were left out (the merged look may differ).`); continue; }
        }
        let blend = PSD_TO_BLEND[L.key] || 'source-over'; if (!PSD_TO_BLEND[L.key]) notes.add('Some blend modes were changed to Normal.'); if (blend === 'pass-through') blend = 'source-over';
        layers.push({ name: L.name, left: L.left, top: L.top, width: L.right - L.left, height: L.bottom - L.top, pixels: L.pixels, opacity: L.opacity, hidden: L.hidden, blend, adj,
          parentKey: open.length ? open[open.length - 1] : null, clip: !!L.clipping, fillOpacity: L.fillOpacity, lockAlpha: L.lockAlpha, mask: maskOf(L) });
      }
    }
    rd.p = lmEnd;
  }
  // Merged image
  let merged = null;
  try {
    const comp = rd.u16(); const n = width * height; const bpc = depth === 16 ? 2 : depth === 32 ? 4 : 1; const chans = {};
    const ids = mode === 4 ? [0, 1, 2, 3] : mode === 1 || mode === 8 ? [0] : [0, 1, 2]; const all = [...ids]; if (nch > ids.length) all.push(-1);
    if (comp === 1) {
      const counts = []; for (let i = 0; i < height * nch; i++) counts.push(rd.u16()); let pos = rd.p;
      for (let c = 0; c < nch; c++) { const plane = new Uint8Array(width * height * bpc); for (let y = 0; y < height; y++) { unpackBits(rd.b, pos, pos + counts[c * height + y], plane, y * width * bpc, width * bpc); pos += counts[c * height + y]; } if (c < all.length) chans[all[c]] = bpc === 1 ? plane : Uint8Array.from({ length: n }, (_, i) => plane[i * bpc]); }
    } else if (comp === 0) { for (let c = 0; c < nch; c++) { const plane = rd.b.subarray(rd.p, rd.p + n * bpc); rd.p += n * bpc; if (c < all.length) chans[all[c]] = bpc === 1 ? plane : Uint8Array.from({ length: n }, (_, i) => plane[i * bpc]); } }
    if (Object.keys(chans).length) merged = new ImageData(toRGBA(chans, n, mode), width, height);
  } catch { merged = null; }
  return { width, height, layers, merged, notes: [...notes] };
}
