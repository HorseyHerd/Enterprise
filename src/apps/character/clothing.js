// Enterprise Character: clothes made from the body itself. A garment is the part of the body's surface it
// covers, lifted off the skin by the cloth's thickness and smoothed so small body details (fingers of
// muscle, the navel) don't show through, with a turned-in hem at every edge. Skirts and dresses add a
// tube that hangs from the waist. Garments keep the body's texture layout and bone weights, so they bend
// with the body. Plain math: it runs in the mesh worker next to the body's distance field.
import { lerp, clamp, smoothstep } from './rigmath.js';

/** Garment kinds: how thick and loose the cloth is (m) and which texture it gets (0 knit, 1 woven, 2 denim, 3 fleece, 4 stretch). */
export const GARMENTS = {
  tshirt: { sleeve: 0.5, thick: 0.004, loose: 0.006, fabric: 0, neck: 'crew', span: 0.09 },
  longsleeve: { sleeve: 1.93, thick: 0.004, loose: 0.005, fabric: 0, neck: 'crew', span: 0.08 },
  tank: { sleeve: 0, thick: 0.003, loose: 0.004, fabric: 0, neck: 'scoop', armhole: true, span: 0.07 },
  sweater: { sleeve: 1.95, thick: 0.008, loose: 0.01, fabric: 3, neck: 'crew', span: 0.1 },
  hoodie: { sleeve: 1.95, thick: 0.009, loose: 0.012, fabric: 3, neck: 'crew', hood: true, span: 0.1 },
  shirt: { sleeve: 1.93, thick: 0.004, loose: 0.007, fabric: 1, neck: 'collar', span: 0.09 },
  dress: { sleeve: 0.32, thick: 0.004, loose: 0.005, fabric: 1, neck: 'scoop', dress: true, span: 0.08 },
  pants: { leg: 1.975, thick: 0.004, loose: 0.009, fabric: 1, span: 0.015, hang: 'thigh' },
  jeans: { leg: 1.975, thick: 0.004, loose: 0.006, fabric: 2, span: 0.012, hang: 'knee' },
  shorts: { leg: 0.5, thick: 0.004, loose: 0.009, fabric: 1, span: 0.015, hang: 'thigh' },
  leggings: { leg: 1.96, thick: 0.0015, loose: 0, fabric: 4 },
  skirt: { skirt: true, thick: 0.004, fabric: 1 },
};

/**
 * Build the clothes for a human. mesh: buildMesh's result (with weld and ev); scene: the build's scene (parts,
 * bones); marks: places on the body. Returns [{ name, garment, fabric, position, normal, uv, skinIndex, skinWeight, index }].
 */
export function buildClothes(p, mesh, scene, marks) {
  const out = [];
  const names = scene.parts.map((x) => x.name);
  const top = GARMENTS[p.top], bottom = GARMENTS[p.bottom];
  const under = new Map(); // how far out the trousers or shorts stand, for the top over them
  if (bottom) {
    if (bottom.skirt) { out.push(lift('bottom', p.bottom, mesh, names, marks, coverBottom(mesh, names, marks, { leg: -1 }), bottom, 0.0035)); out.push(skirtTube('skirt', p.bottom, mesh, scene, marks, p.skirtLength, bottom, marks.hipY + 0.07 * marks.H)); }
    else out.push(lift('bottom', p.bottom, mesh, names, marks, coverBottom(mesh, names, marks, bottom), bottom, 0, null, under));
  }
  if (top) {
    const lay = bottom && !bottom.skirt ? 0.003 : 0.0015;
    out.push(lift('top', p.top, mesh, names, marks, coverTop(mesh, names, marks, top), top, lay, under.size ? under : null));
    if (top.dress) out.push(skirtTube('dress', p.top, mesh, scene, marks, p.skirtLength, top, marks.waistY + 0.01 * marks.H));
  }
  return out.filter(Boolean);
}

/* ---------- where a garment ends: a smooth field, inside > 0 (edges are cut where it crosses 0) ---------- */
function coverTop(m, names, M, g) {
  const nv = m.position.length / 3; const s = new Float32Array(nv); const H = M.H;
  const hemY = g.dress ? M.waistY : M.hipY + 0.035 * H;
  // a crew neck sits close round the base of the neck and dips a little in front
  const nb = M.neckBase; const neckR = M.neckW * (g.neck === 'collar' ? 1.2 : 1.27);
  const scoop = g.neck === 'scoop' ? 0.06 * H : 0.016 * H;
  for (let i = 0; i < nv; i++) {
    const n = names[m.part[i]]; const x = m.position[i * 3], y = m.position[i * 3 + 1], z = m.position[i * 3 + 2];
    if (n === 'head' || n === 'lidL' || n === 'lidR' || n === 'earL' || n === 'earR') { s[i] = -1; continue; }
    const arm = m.coords[i * 6], leg = m.coords[i * 6 + 1], front = Math.max(0, m.coords[i * 6 + 5]);
    let v = y - hemY;
    const r = Math.hypot(x - nb[0], z - nb[2]); const yN = nb[1] - 0.006 * H - front * scoop;
    v = Math.min(v, Math.max(yN - y, r - neckR - front * (scoop * 0.6 + 0.01 * H)));
    v = Math.min(v, (g.sleeve + 0.02 - arm) * 0.1);
    if (leg > 0.05) v = Math.min(v, -0.01);
    if (g.armhole) v = Math.min(v, Math.max(M.chestHW * 0.8 - Math.abs(x), M.chestY - 0.035 * H - y));
    s[i] = v;
  }
  return s;
}
function coverBottom(m, names, M, g) {
  const nv = m.position.length / 3; const s = new Float32Array(nv); const H = M.H;
  const band = M.hipY + 0.085 * H;
  for (let i = 0; i < nv; i++) {
    const n = names[m.part[i]]; const y = m.position[i * 3 + 1];
    const arm = m.coords[i * 6], leg = m.coords[i * 6 + 1];
    let v = band - y;
    if (arm > 0.02 || n === 'tail') v = Math.min(v, -0.01);
    v = Math.min(v, ((g.leg > 0 ? g.leg : 0.04) - leg) * 0.1);
    s[i] = v;
  }
  return s;
}

/* ---------- lifting the covered surface off the skin ---------- */
/**
 * under: for a top over trousers, how far out the trousers stand at each body point (by weld), so the top stays
 * outside them; record: a map this garment fills with how far out it stands, for the garment worn over it.
 */
function lift(name, garment, m, names, M, cover, g, layer, under = null, record = null) {
  const ev = m.ev; const P = m.position, N = m.normal, UV = m.uv, SI = m.skinIndex, SW = m.skinWeight, Wd = m.weld, idx = m.index;
  // the garment's points: body points inside it, plus new points where its edge cuts the body's triangles
  const V = { pos: [], nrm: [], uv: [], si: [], sw: [], w: [], src: [] }; const outMap = new Map(), weldMap = new Map(), edgeMap = new Map();
  const wid = (key) => { let k = weldMap.get(key); if (k === undefined) { k = weldMap.size; weldMap.set(key, k); } return k; };
  const pushV = (pos, nrm, uv, wfrom) => { V.pos.push(...pos); V.nrm.push(...nrm); V.uv.push(...uv); V.src.push(wfrom); for (let j = 0; j < 4; j++) { V.si.push(SI[wfrom * 4 + j]); V.sw.push(SW[wfrom * 4 + j]); } return V.w.length; };
  const orig = (v) => { let r = outMap.get(v); if (r !== undefined) return r; r = pushV([P[v * 3], P[v * 3 + 1], P[v * 3 + 2]], [N[v * 3], N[v * 3 + 1], N[v * 3 + 2]], [UV[v * 2], UV[v * 2 + 1]], v); V.w.push(wid(Wd[v])); outMap.set(v, r); return r; };
  const cut = (a, b) => { // a inside, b outside
    const key = a < b ? a * 4194304 + b : b * 4194304 + a; let r = edgeMap.get(key); if (r !== undefined) return r;
    const t = cover[a] / (cover[a] - cover[b]); const L = (A, B, k) => A + (B - A) * t;
    const pos = [0, 1, 2].map((k) => L(P[a * 3 + k], P[b * 3 + k])); const nrm = [0, 1, 2].map((k) => L(N[a * 3 + k], N[b * 3 + k])); const uv = [0, 1].map((k) => L(UV[a * 2 + k], UV[b * 2 + k]));
    r = pushV(pos, nrm, uv, t < 0.5 ? a : b); const wa = Wd[a], wb = Wd[b]; V.w.push(wid(wa < wb ? 'e' + wa + ',' + wb : 'e' + wb + ',' + wa)); edgeMap.set(key, r); return r;
  };
  const tris = [];
  for (let t = 0; t < idx.length; t += 3) {
    let a = idx[t], b = idx[t + 1], c = idx[t + 2]; const ia = cover[a] > 0, ib = cover[b] > 0, ic = cover[c] > 0; const n = ia + ib + ic;
    if (n === 0) continue;
    if (n === 3) { tris.push(orig(a), orig(b), orig(c)); continue; }
    if (n === 1) { if (ib) [a, b, c] = [b, c, a]; else if (ic) [a, b, c] = [c, a, b]; tris.push(orig(a), cut(a, b), cut(a, c)); continue; }
    if (!ia) [a, b, c] = [b, c, a]; else if (!ib) [a, b, c] = [c, a, b];
    const q = cut(b, c), r = cut(a, c); tris.push(orig(a), orig(b), q, orig(a), q, r);
  }
  if (tris.length < 30) return null;
  const nv = V.w.length; const wOf = Int32Array.from(V.w); const nw = weldMap.size; const rep = new Int32Array(nw).fill(-1);
  for (let v = 0; v < nv; v++) if (rep[wOf[v]] < 0) rep[wOf[v]] = v;
  const pos = new Float64Array(nw * 3); const nrm = new Float64Array(nw * 3);
  const edges = new Map(); const nb = Array.from({ length: nw }, () => new Set());
  for (let t = 0; t < tris.length; t += 3) for (let k = 0; k < 3; k++) {
    const a = wOf[tris[t + k]], b = wOf[tris[t + ((k + 1) % 3)]]; if (a === b) continue; nb[a].add(b); nb[b].add(a);
    const key = a < b ? a * 4194304 + b : b * 4194304 + a; edges.set(key, (edges.get(key) || 0) + 1);
  }
  const onEdge = new Uint8Array(nw); const rimEdges = [];
  for (let t = 0; t < tris.length; t += 3) for (let k = 0; k < 3; k++) {
    const va = tris[t + k], vb = tris[t + ((k + 1) % 3)]; const a = wOf[va], b = wOf[vb]; if (a === b) continue; const key = a < b ? a * 4194304 + b : b * 4194304 + a;
    if (edges.get(key) === 1) { onEdge[a] = 1; onEdge[b] = 1; rimEdges.push(va, vb); }
  }
  const H = M.H;
  for (let k = 0; k < nw; k++) {
    const v = rep[k]; const y = V.pos[v * 3 + 1];
    let off = g.thick + layer + (g.loose || 0) * (0.6 + 0.4 * smoothstep(M.hipY - 0.1 * H, M.chestY, y));
    if (onEdge[k]) off *= 0.85;
    for (let a = 0; a < 3; a++) pos[k * 3 + a] = V.pos[v * 3 + a] + V.nrm[v * 3 + a] * off;
  }
  // smooth: inner points with all neighbors, edge points only along the edge (keeps hems straight)
  const tmp = new Float64Array(nw * 3); const iters = g.fabric === 4 ? 2 : 6;
  for (let it = 0; it < iters; it++) {
    for (let k = 0; k < nw; k++) {
      let sx = 0, sy = 0, sz = 0, c = 0;
      for (const j of nb[k]) { if (onEdge[k] && !onEdge[j]) continue; sx += pos[j * 3]; sy += pos[j * 3 + 1]; sz += pos[j * 3 + 2]; c++; }
      if (!c) { tmp[k * 3] = pos[k * 3]; tmp[k * 3 + 1] = pos[k * 3 + 1]; tmp[k * 3 + 2] = pos[k * 3 + 2]; continue; }
      const lam = onEdge[k] ? 0.3 : 0.5;
      tmp[k * 3] = pos[k * 3] + (sx / c - pos[k * 3]) * lam; tmp[k * 3 + 1] = pos[k * 3 + 1] + (sy / c - pos[k * 3 + 1]) * lam; tmp[k * 3 + 2] = pos[k * 3 + 2] + (sz / c - pos[k * 3 + 2]) * lam;
    }
    pos.set(tmp);
    // hems and necklines get more smoothing along themselves: the cut through the body's triangles leaves
    // small waves in them that read as a scalloped edge
    if (it === iters - 1) for (let e = 0; e < 16; e++) {
      for (let k = 0; k < nw; k++) {
        tmp[k * 3] = pos[k * 3]; tmp[k * 3 + 1] = pos[k * 3 + 1]; tmp[k * 3 + 2] = pos[k * 3 + 2];
        if (!onEdge[k]) continue;
        let sx = 0, sy = 0, sz = 0, c = 0; for (const j of nb[k]) { if (!onEdge[j]) continue; sx += pos[j * 3]; sy += pos[j * 3 + 1]; sz += pos[j * 3 + 2]; c++; }
        if (c !== 2) continue;
        tmp[k * 3] += (sx / c - pos[k * 3]) * 0.5; tmp[k * 3 + 1] += (sy / c - pos[k * 3 + 1]) * 0.5; tmp[k * 3 + 2] += (sz / c - pos[k * 3 + 2]) * 0.5;
      }
      pos.set(tmp);
    }
    const minOff = g.thick * 0.6 + layer;
    for (let k = 0; k < nw; k++) {
      const x = pos[k * 3], y = pos[k * 3 + 1], z = pos[k * 3 + 2]; const d = ev.dist(x, y, z);
      if (d < minOff) { const gr = [0, 0, 0]; ev.grad(x, y, z, 0.002, gr); const l = Math.hypot(gr[0], gr[1], gr[2]) || 1; const s = (minOff - d) / l; pos[k * 3] += gr[0] * s; pos[k * 3 + 1] += gr[1] * s; pos[k * 3 + 2] += gr[2] * s; }
    }
  }
  // cloth spans hollows instead of following the skin into them (see spanHollows)
  if (g.span > 0) spanHollows(pos, tris, wOf, nb, nw, rep, V, m, names, M, g.span * H / 1.75, g.leg != null);
  // spanning the hollows moves points in the steps of its height map, which put small teeth back into the
  // neckline and the waist hem: they are smoothed along themselves once more
  if (g.span > 0) for (let e = 0; e < 20; e++) {
    tmp.set(pos);
    for (let k = 0; k < nw; k++) {
      if (!onEdge[k]) continue;
      let sx = 0, sy = 0, sz = 0, c = 0; for (const j of nb[k]) { if (!onEdge[j]) continue; sx += pos[j * 3]; sy += pos[j * 3 + 1]; sz += pos[j * 3 + 2]; c++; }
      if (c !== 2) continue;
      tmp[k * 3] += (sx / c - pos[k * 3]) * 0.5; tmp[k * 3 + 1] += (sy / c - pos[k * 3 + 1]) * 0.5; tmp[k * 3 + 2] += (sz / c - pos[k * 3 + 2]) * 0.5;
    }
    pos.set(tmp);
  }
  // trousers hang: below the knee (jeans) or from the top of the thigh (trousers, shorts) each leg is a tube that
  // falls straight, as wide as the knee or the thigh, instead of following the calf and the shin in to the ankle
  // (cloth that clung all the way down read as leggings). Hung points keep the weights of the leg they came from.
  const hung = new Uint8Array(nw);
  if (g.hang && M.kneeL && M.hipL && M.ankleL) hangLegs(pos, nw, M, g.hang === 'thigh', hung, ev, g.thick * 0.6 + layer);
  // over trousers or shorts the top stays outside them: their waist can stand further out than the top's own
  // lift (a loose pair of shorts showed through a tank top). It eases out over them rather than stepping
  const need = new Float64Array(nw).fill(-1);
  if (under) {
    for (let k = 0; k < nw; k++) { const u = under.get(Wd[V.src[rep[k]]]); if (u !== undefined) need[k] = u + 0.0025; }
    const push = new Float64Array(nw);
    for (let k = 0; k < nw; k++) if (need[k] > 0) { const d = ev.dist(pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]); if (isFinite(d)) push[k] = Math.max(0, need[k] - d); }
    const p2 = new Float64Array(nw);
    for (let it = 0; it < 6; it++) {
      p2.set(push);
      for (let k = 0; k < nw; k++) { let mx = 0; for (const j of nb[k]) if (push[j] > mx) mx = push[j]; if (mx * 0.75 > p2[k]) p2[k] = mx * 0.75; }
      push.set(p2);
    }
    for (let k = 0; k < nw; k++) {
      if (push[k] <= 0) continue;
      const x = pos[k * 3], y = pos[k * 3 + 1], z = pos[k * 3 + 2]; const gr = [0, 0, 0]; ev.grad(x, y, z, 0.002, gr);
      const l = Math.hypot(gr[0], gr[1], gr[2]) || 1; pos[k * 3] += (gr[0] / l) * push[k]; pos[k * 3 + 1] += (gr[1] / l) * push[k]; pos[k * 3 + 2] += (gr[2] / l) * push[k];
    }
  }
  if (record) for (let k = 0; k < nw; k++) {
    const d = ev.dist(pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]); if (!isFinite(d)) continue;
    const key = Wd[V.src[rep[k]]]; record.set(key, Math.max(record.get(key) || 0, d));
  }
  // skin weights from the body where each point ended up: smoothing slides points along the body, and points
  // that kept the weights of where they started swung out when the arms came down (sleeves puffed up like
  // balloons over the shoulders)
  const wts = weightsAt(m, pos, nw, 0.0125 * H / 1.75);
  for (let k = 0; k < nw; k++) if (hung[k]) wts.ok[k] = 0;
  for (let t = 0; t < tris.length; t += 3) {
    const a = wOf[tris[t]] * 3, b = wOf[tris[t + 1]] * 3, c = wOf[tris[t + 2]] * 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const q of [a, b, c]) { nrm[q] += nx; nrm[q + 1] += ny; nrm[q + 2] += nz; }
  }
  for (let k = 0; k < nw; k++) { const l = Math.hypot(nrm[k * 3], nrm[k * 3 + 1], nrm[k * 3 + 2]) || 1; nrm[k * 3] /= l; nrm[k * 3 + 1] /= l; nrm[k * 3 + 2] /= l; }
  // along a hem or neckline the thin triangles of the cut tip the normals back and forth; the turned-in hem is
  // pushed in along them, so they are evened out along the edge first (or the hem's inner edge is saw-toothed)
  { const t2 = new Float64Array(nw * 3);
    for (let it = 0; it < 10; it++) {
      t2.set(nrm);
      for (let k = 0; k < nw; k++) {
        if (!onEdge[k]) continue;
        let sx = nrm[k * 3], sy = nrm[k * 3 + 1], sz = nrm[k * 3 + 2];
        for (const j of nb[k]) { if (!onEdge[j]) continue; sx += nrm[j * 3]; sy += nrm[j * 3 + 1]; sz += nrm[j * 3 + 2]; }
        const l = Math.hypot(sx, sy, sz) || 1; t2[k * 3] = sx / l; t2[k * 3 + 1] = sy / l; t2[k * 3 + 2] = sz / l;
      }
      nrm.set(t2);
    } }
  // the hem strip faces into the opening (at a neckline, toward the neck): its own normal, in the cloth's
  // plane and away from the cloth, so it is lit like the edge it is (with the outer normal the far side of
  // a neckline faced away from every light and showed as a black line)
  const stripN = new Map();
  for (let e = 0; e < rimEdges.length; e += 2) {
    const a = wOf[rimEdges[e]], b = wOf[rimEdges[e + 1]];
    const ex = pos[b * 3] - pos[a * 3], ey = pos[b * 3 + 1] - pos[a * 3 + 1], ez = pos[b * 3 + 2] - pos[a * 3 + 2];
    for (const k of [a, b]) {
      const nx = nrm[k * 3], ny = nrm[k * 3 + 1], nz = nrm[k * 3 + 2];
      const m = stripN.get(k) || [0, 0, 0]; m[0] += ey * nz - ez * ny; m[1] += ez * nx - ex * nz; m[2] += ex * ny - ey * nx; stripN.set(k, m);
    }
  }
  const map = new Map(); const o = new Out();
  const vert = (v, inset, strip) => {
    const key = strip ? (inset ? -1 - v : -1e9 - v) : v; let r = map.get(key); if (r !== undefined) return r;
    const k = wOf[v]; r = o.n++;
    // the turned-in hem reaches right down to the skin, so no gap shows between cloth and body
    let s = 0;
    if (inset) { const d = ev.dist(pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]); s = -Math.max(g.thick * 0.5, (isFinite(d) ? d : g.thick + layer) - 0.0006 - (need[k] > 0 ? need[k] - 0.0025 : 0)); if (hung[k]) s = Math.max(s, -0.009); }
    o.pos.push(pos[k * 3] + nrm[k * 3] * s, pos[k * 3 + 1] + nrm[k * 3 + 1] * s, pos[k * 3 + 2] + nrm[k * 3 + 2] * s);
    let nx = nrm[k * 3], ny = nrm[k * 3 + 1], nz = nrm[k * 3 + 2];
    if (strip) { const m = stripN.get(k); if (m) { const l = Math.hypot(m[0], m[1], m[2]) || 1; nx = m[0] / l * 0.85 + nx * 0.15; ny = m[1] / l * 0.85 + ny * 0.15; nz = m[2] / l * 0.85 + nz * 0.15; const l2 = Math.hypot(nx, ny, nz) || 1; nx /= l2; ny /= l2; nz /= l2; } }
    o.nrm.push(nx, ny, nz); o.uv.push(V.uv[v * 2], V.uv[v * 2 + 1]);
    if (wts.ok[k]) for (let j = 0; j < 4; j++) { o.si.push(wts.si[k * 4 + j]); o.sw.push(wts.sw[k * 4 + j]); }
    else for (let j = 0; j < 4; j++) { o.si.push(V.si[v * 4 + j]); o.sw.push(V.sw[v * 4 + j]); }
    map.set(key, r); if (strip) { const main = map.get(v); if (main !== undefined) (o.aoFrom ||= new Map()).set(r, main); }
    return r;
  };
  for (let t = 0; t < tris.length; t++) o.idx.push(vert(tris[t], false, false));
  for (let e = 0; e < rimEdges.length; e += 2) {
    const a = rimEdges[e], b = rimEdges[e + 1];
    const A = vert(a, false, true), B = vert(b, false, true), A2 = vert(a, true, true), B2 = vert(b, true, true);
    o.idx.push(B, A, A2, B, A2, B2);
  }
  const res = o.result(name, garment, g.fabric); if (g.hang) res.hang = true; return res;
}

/**
 * Trouser legs hanging as tubes (see lift). Each point below the start (the knee, or the top of the thigh) is
 * moved straight out from the leg's middle line (hip, knee and ankle joints) to at least the tube's radius at its
 * height: the knee's (or the calf's, if wider) narrowing a little to the hem, or from the thigh's down to the
 * knee's. Near the crotch the inner side is left alone (the legs' tubes would cross there). hung: marks the
 * points moved; minOff: how far off the body (or the shoes) cloth must stay.
 */
function hangLegs(pos, nw, M, fromThigh, hung, ev, minOff) {
  const H = M.H;
  for (const [side, sg] of [['L', 1], ['R', -1]]) {
    const hip = M['hip' + side], knee = M['knee' + side], ank = M['ankle' + side];
    const axisAt = (y) => {
      const [a, b] = y > knee[1] ? [hip, knee] : [knee, ank]; const t = clamp((y - a[1]) / (b[1] - a[1] || 1), -0.5, 1.5);
      return [a[0] + (b[0] - a[0]) * t, a[2] + (b[2] - a[2]) * t];
    };
    const top = M.crotchY - 0.01 * H;
    const rad = new Float64Array(nw).fill(-1);
    let kS = 0, kN = 0, calf = 0, tS = 0, tN = 0;
    for (let k = 0; k < nw; k++) {
      const x = pos[k * 3], y = pos[k * 3 + 1], z = pos[k * 3 + 2];
      if (x * sg <= 0 || y > top) continue;
      const c = axisAt(y); const r = Math.hypot(x - c[0], z - c[1]); rad[k] = r;
      if (Math.abs(y - M.kneeY) < 0.015 * H) { kS += r; kN++; }
      if (y < M.kneeY - 0.03 * H && y > M.kneeY - 0.13 * H) calf = Math.max(calf, r);
      if (y < M.crotchY - 0.02 * H && y > M.crotchY - 0.05 * H) { tS += r; tN++; }
    }
    if (!kN) continue;
    const rKnee = kS / kN, rTop = tN ? tS / tN : rKnee * 1.3;
    const rK = Math.max(rKnee, calf * 0.97, fromThigh ? rTop * 0.74 : 0);
    const span = Math.max(1e-3, M.kneeY - M.ankleY);
    for (let k = 0; k < nw; k++) {
      if (rad[k] < 0) continue;
      const x = pos[k * 3], y = pos[k * 3 + 1], z = pos[k * 3 + 2];
      let T, w;
      const below = clamp((M.kneeY - y) / span, 0, 1);
      if (fromThigh) {
        T = y > M.kneeY ? rK + (rTop * 0.98 - rK) * clamp((y - M.kneeY) / Math.max(1e-3, M.crotchY - M.kneeY), 0, 1) : rK * (1 - 0.06 * below);
        w = 1 - smoothstep(M.crotchY - 0.06 * H, M.crotchY - 0.015 * H, y);
      } else {
        T = rK * (1 - 0.07 * below);
        w = 1 - smoothstep(M.kneeY - 0.01 * H, M.kneeY + 0.05 * H, y);
      }
      if (w <= 0) continue;
      const c = axisAt(y); const dx = x - c[0], dz = z - c[1]; const r = rad[k] || 1e-6;
      const d = T - r; let push = 0.5 * (d + Math.sqrt(d * d + 0.004 * 0.004)) * w;
      // toward the other leg, only away from the middle (the tubes would cross near the crotch)
      if (dx * sg < 0) push *= clamp((Math.abs(x) - 0.008) / 0.035, 0, 1);
      if (push < 0.0005) continue;
      let nx = x + (dx / r) * push; const nz = z + (dz / r) * push;
      if (nx * sg < 0.004) nx = 0.004 * sg;
      pos[k * 3] = nx; pos[k * 3 + 2] = nz; hung[k] = 1;
      // off the body and the shoes (a hem over a shoe's instep sits on it)
      const dd = ev.dist(nx, y, nz);
      if (isFinite(dd) && dd < minOff) { const gr = [0, 0, 0]; ev.grad(nx, y, nz, 0.002, gr); const l = Math.hypot(gr[0], gr[1], gr[2]) || 1; const s2 = (minOff - dd) / l; pos[k * 3] += gr[0] * s2; pos[k * 3 + 1] += gr[1] * s2; pos[k * 3 + 2] += gr[2] * s2; }
    }
  }
}

/**
 * Cloth spans hollows instead of following the skin into them: straight across the cleavage and down from the
 * bust, over the breastbone, the small of the back and the cleft of the seat (a shirt pulled into every hollow
 * reads as painted on). The front and the back of the torso are each a height map: each row is pulled tight
 * like a string (its upper hull), then the cloth hangs from what is above it, falling back toward the body no
 * faster than a set slope (tops only). Points only ever move outward, at most span, and not by the armpits (where
 * it would web them), on the arms or the legs, nor (for trousers) near the crotch.
 */
function spanHollows(pos, tris, wOf, nb, nw, rep, V, m, names, M, span, lower) {
  const H = M.H, torso = names.indexOf('torso'); const cs = 0.005 * H / 1.75;
  const y0 = (M.crotchY || M.hipY - 0.055 * H) - 0.04 * H, y1 = M.neckBase[1] + 0.03 * H, ny = Math.ceil((y1 - y0) / cs) + 1;
  // how much a point faces along an axis, from its normal's horizontal direction only: the underside of the
  // bust faces down, and leaving it out made a ledge under it
  const facing = (v, a) => { const x = V.nrm[v * 3], z = V.nrm[v * 3 + 2]; const l = Math.hypot(x, z); return l > 0.15 ? V.nrm[v * 3 + a] / l : 0; };
  const pts = []; let zLo = Infinity, zHi = -Infinity;
  for (let k = 0; k < nw; k++) {
    const v = rep[k]; if (m.part[V.src[v]] !== torso) continue;
    const y = pos[k * 3 + 1]; if (y < y0 || y > y1) continue;
    let w = 1; if (lower) w *= smoothstep(M.crotchY + 0.02 * H, M.crotchY + 0.06 * H, y);
    if (w > 0) { pts.push(k, w); zLo = Math.min(zLo, pos[k * 3 + 2]); zHi = Math.max(zHi, pos[k * 3 + 2]); }
  }
  if (!pts.length) return;
  const hwMax = Math.max(M.chestHW, M.hipHW) * 1.25;
  // height maps: the front and back (heights along z, across x) and, for tops, the left and right sides below
  // the armpits (heights along x, across z), where the cloth hangs straight down from the bust and ribs
  const maps = [[2, 0, 1, -hwMax, hwMax, y1], [2, 0, -1, -hwMax, hwMax, y1]];
  if (!lower) { const top = M.chestY + 0.03 * H; maps.push([0, 2, 1, zLo - cs, zHi + cs, top], [0, 2, -1, zLo - cs, zHi + cs, top]); }
  const zMid = (zLo + zHi) / 2, hwAt = (y) => lerp(M.hipHW, M.chestHW, smoothstep(M.hipY, M.chestY, y));
  for (const [hA, uA, side, u0, u1, yTop] of maps) {
    const nu = Math.ceil((u1 - u0) / cs) + 1; const F = new Float32Array(nu * ny).fill(NaN);
    // only points on this face of the torso (the inner side of a breast faces sideways too)
    const onFace = (k) => (hA === 2 ? side * (pos[k * 3 + 2] - zMid) > 0 : side * pos[k * 3] > 0.55 * hwAt(pos[k * 3 + 1]));
    const fadeY = (y) => (yTop >= y1 ? 1 : 1 - smoothstep(yTop - 0.02 * H, yTop, y));
    for (let i = 0; i < pts.length; i += 2) {
      const k = pts[i]; const v = rep[k]; if (side * facing(v, hA) < 0.25 || fadeY(pos[k * 3 + 1]) <= 0 || !onFace(k)) continue;
      const iu = Math.round((pos[k * 3 + uA] - u0) / cs), iy = Math.round((pos[k * 3 + 1] - y0) / cs); if (iu < 0 || iu >= nu || iy < 0 || iy >= ny) continue;
      const z = side * pos[k * 3 + hA], c = iy * nu + iu; if (!(F[c] >= z)) F[c] = z;
    }
    // each row pulled tight like a string: its upper hull (gaps between filled cells are bridged by it too)
    const G = new Float32Array(nu * ny).fill(NaN); const hx = new Float64Array(Math.max(nu, ny)), hz = new Float64Array(Math.max(nu, ny));
    for (let iy = 0; iy < ny; iy++) {
      let n = 0;
      for (let iu = 0; iu < nu; iu++) {
        const z = F[iy * nu + iu]; if (z !== z) continue;
        while (n >= 2 && (hx[n - 1] - hx[n - 2]) * (z - hz[n - 2]) - (hz[n - 1] - hz[n - 2]) * (iu - hx[n - 2]) >= 0) n--;
        hx[n] = iu; hz[n] = z; n++;
      }
      if (n === 1) G[iy * nu + hx[0]] = hz[0];
      for (let j = 0; j + 1 < n; j++) for (let iu = hx[j]; iu <= hx[j + 1]; iu++) G[iy * nu + iu] = hz[j] + (hz[j + 1] - hz[j]) * (iu - hx[j]) / (hx[j + 1] - hx[j]);
    }
    // tops are pulled tight from top to bottom as well (from the collarbones over the bust to the belly, from
    // the shoulder blades over the small of the back), then hang from what is above them where they fall away
    if (!lower) {
      for (let iu = 0; iu < nu; iu++) {
        let n = 0;
        for (let iy = 0; iy < ny; iy++) {
          const z = G[iy * nu + iu]; if (z !== z) continue;
          while (n >= 2 && (hx[n - 1] - hx[n - 2]) * (z - hz[n - 2]) - (hz[n - 1] - hz[n - 2]) * (iy - hx[n - 2]) >= 0) n--;
          hx[n] = iy; hz[n] = z; n++;
        }
        for (let j = 0; j + 1 < n; j++) for (let iy = hx[j] + 1; iy < hx[j + 1]; iy++) { const c = iy * nu + iu; if (G[c] === G[c]) G[c] = Math.max(G[c], hz[j] + (hz[j + 1] - hz[j]) * (iy - hx[j]) / (hx[j + 1] - hx[j])); }
      }
      const slope = (side > 0 ? 0.32 : 0.45) * cs;
      for (let iu = 0; iu < nu; iu++) { let prev = NaN; for (let iy = ny - 1; iy >= 0; iy--) { const c = iy * nu + iu; let z = G[c]; if (z !== z) { prev = NaN; continue; } if (prev - slope > z) z = prev - slope; G[c] = z; prev = z; } }
    }
    for (let i = 0; i < pts.length; i += 2) {
      const k = pts[i], w0 = pts[i + 1]; const v = rep[k]; const f = side * facing(v, hA); if (f < 0.25 || !onFace(k)) continue;
      const iu = Math.round((pos[k * 3 + uA] - u0) / cs), iy = Math.round((pos[k * 3 + 1] - y0) / cs); if (iu < 0 || iu >= nu || iy < 0 || iy >= ny) continue;
      const g = G[iy * nu + iu]; if (g !== g) continue;
      const w = w0 * smoothstep(0.25, 0.6, f) * fadeY(pos[k * 3 + 1]);
      pos[k * 3 + hA] += side * Math.min(span, Math.max(0, g - side * pos[k * 3 + hA])) * w;
    }
  }
  // soften where the cloth leaves the body
  const tmp = new Float64Array(nw * 3);
  for (let it = 0; it < 3; it++) {
    tmp.set(pos);
    for (let i = 0; i < pts.length; i += 2) {
      const k = pts[i]; let sx = 0, sy = 0, sz = 0, c = 0; for (const j of nb[k]) { sx += pos[j * 3]; sy += pos[j * 3 + 1]; sz += pos[j * 3 + 2]; c++; }
      if (!c) continue; tmp[k * 3] = pos[k * 3] + (sx / c - pos[k * 3]) * 0.4; tmp[k * 3 + 1] = pos[k * 3 + 1] + (sy / c - pos[k * 3 + 1]) * 0.4; tmp[k * 3 + 2] = pos[k * 3 + 2] + (sz / c - pos[k * 3 + 2]) * 0.4;
    }
    pos.set(tmp);
  }
}

/**
 * Skin weights for points near the body: a blend of the body's own weights at its points nearest to each one
 * (the nearest counts most, others within a centimetre or so less), keeping the four strongest bones.
 */
function weightsAt(m, pos, n, cell) {
  const P = m.position, SI = m.skinIndex, SW = m.skinWeight; const nb = P.length / 3;
  const grid = new Map(); const key = (x, y, z) => (x * 73856093) ^ (y * 19349663) ^ (z * 83492791);
  for (let i = 0; i < nb; i++) {
    const k = key(Math.floor(P[i * 3] / cell), Math.floor(P[i * 3 + 1] / cell), Math.floor(P[i * 3 + 2] / cell));
    let a = grid.get(k); if (!a) grid.set(k, (a = [])); a.push(i);
  }
  const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4), ok = new Uint8Array(n);
  const acc = new Map(); const near = []; const fall = cell * 0.8;
  for (let v = 0; v < n; v++) {
    const x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2]; const cx = Math.floor(x / cell), cy = Math.floor(y / cell), cz = Math.floor(z / cell);
    let dmin = Infinity; near.length = 0;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) {
      const L = grid.get(key(cx + a, cy + b, cz + c)); if (!L) continue;
      for (const i of L) { const d = Math.hypot(P[i * 3] - x, P[i * 3 + 1] - y, P[i * 3 + 2] - z); if (d < 2 * cell) { near.push(i, d); if (d < dmin) dmin = d; } }
    }
    if (!near.length) continue;
    acc.clear();
    for (let j = 0; j < near.length; j += 2) {
      const i = near[j], e = (near[j + 1] - dmin) / fall; if (e > 1.5) continue; const g = Math.exp(-e * e * 2.5);
      for (let q = 0; q < 4; q++) { const w = SW[i * 4 + q]; if (w > 0) acc.set(SI[i * 4 + q], (acc.get(SI[i * 4 + q]) || 0) + w * g); }
    }
    const top = [...acc.entries()].sort((p, q) => q[1] - p[1]).slice(0, 4); const sum = top.reduce((t, e) => t + e[1], 0);
    if (!(sum > 0)) continue;
    for (let q = 0; q < 4; q++) { si[v * 4 + q] = top[q] ? top[q][0] : 0; sw[v * 4 + q] = top[q] ? top[q][1] / sum : 0; }
    ok[v] = 1;
  }
  return { si, sw, ok };
}

/* ---------- skirts: a tube hanging from the waist ---------- */
function skirtTube(name, garment, m, scene, M, lengthPct, g, topY) {
  const ev = m.ev; const H = M.H; const segs = 56;
  const hemY = lerp(M.crotchY - 0.03 * H, M.ankleY + 0.03 * H, clamp((lengthPct ?? 45) / 100, 0, 1));
  const rings = Math.max(6, Math.round((topY - hemY) / (0.012 * H)));
  const cz = M.neckBase[2] * 0.3; const radii = new Float64Array(segs);
  const bones = scene.bones; const bi = (n) => Math.max(0, bones.findIndex((b) => b.name === n));
  const hips = bi('hips'), legL = bi('upperLegL'), legR = bi('upperLegR');
  const o = new Out(); const rowsIdx = [];
  for (let r = 0; r <= rings; r++) {
    const t = r / rings; const y = lerp(topY, hemY, t); const row = [];
    for (let s = 0; s < segs; s++) {
      const a = (s / segs) * Math.PI * 2; const dx = Math.sin(a), dz = Math.cos(a);
      // how far out the body reaches in this direction at this height (march in from outside)
      let lo = 0, hi = 0.35 * H / 1.75;
      for (let k = 0; k < 18; k++) { const mid = (lo + hi) / 2; const d = ev.dist(dx * mid, y, cz + dz * mid); if (d > 0.004) hi = mid; else lo = mid; }
      const need = hi + g.thick + 0.004 + 0.02 * smoothstep(0.1, 1, t) * (0.6 + 0.4 * Math.abs(dz));
      radii[s] = r === 0 ? need : Math.max(need, radii[s] + 0.0015 * smoothstep(0, 0.3, t));
    }
    // even out round the ring
    const sm = Float64Array.from(radii); for (let s = 0; s < segs; s++) sm[s] = (radii[(s + segs - 1) % segs] + 2 * radii[s] + radii[(s + 1) % segs]) / 4; radii.set(sm);
    for (let s = 0; s <= segs; s++) {
      const a = (s / segs) * Math.PI * 2; const rr = radii[s % segs]; const x = Math.sin(a) * rr, z = cz + Math.cos(a) * rr;
      o.pos.push(x, y, z); o.nrm.push(Math.sin(a), 0.15, Math.cos(a)); o.uv.push(s / segs, t);
      const legW = 0.55 * smoothstep(0.05, 1, t); const left = x > 0 ? 1 : 0;
      o.si.push(hips, left ? legL : legR, 0, 0); o.sw.push(1 - legW, legW, 0, 0);
      row.push(o.n++);
    }
    rowsIdx.push(row);
  }
  for (let r = 0; r < rings; r++) for (let s = 0; s < segs; s++) { const a = rowsIdx[r][s], b = rowsIdx[r][s + 1], c = rowsIdx[r + 1][s], d = rowsIdx[r + 1][s + 1]; o.idx.push(a, c, b, b, c, d); }
  // turned-in hem and a lining so the inside is not see-through
  const last = rowsIdx[rings]; const inner = [];
  for (let s = 0; s <= segs; s++) { const v = last[s]; const x = o.pos[v * 3], y = o.pos[v * 3 + 1], z = o.pos[v * 3 + 2]; const a = (s / segs) * Math.PI * 2; o.pos.push(x - Math.sin(a) * 0.004, y + 0.012, z - Math.cos(a) * 0.004); o.nrm.push(-Math.sin(a), 0, -Math.cos(a)); o.uv.push(o.uv[v * 2], o.uv[v * 2 + 1]); for (let j = 0; j < 4; j++) { o.si.push(o.si[v * 4 + j]); o.sw.push(o.sw[v * 4 + j]); } inner.push(o.n++); }
  for (let s = 0; s < segs; s++) { const a = last[s], b = last[s + 1], c = inner[s], d = inner[s + 1]; o.idx.push(a, b, c, b, d, c); }
  return o.result(name, garment, g.fabric, true);
}

class Out {
  constructor() { this.pos = []; this.nrm = []; this.uv = []; this.si = []; this.sw = []; this.idx = []; this.n = 0; this.aoFrom = null; }
  result(name, garment, fabric, ownUV = false) {
    const r = { name, garment, fabric, ownUV, position: Float32Array.from(this.pos), normal: Float32Array.from(this.nrm), uv: Float32Array.from(this.uv), skinIndex: Uint16Array.from(this.si), skinWeight: Float32Array.from(this.sw), index: Uint32Array.from(this.idx) };
    // hem points take their shading from the edge they hang from (their own spot, against the skin, is dark)
    if (this.aoFrom) { const a = new Int32Array(this.n); for (let i = 0; i < this.n; i++) a[i] = this.aoFrom.get(i) ?? i; r.aoFrom = a; }
    return r;
  }
}
