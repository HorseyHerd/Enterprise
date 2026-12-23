// Enterprise Floor Plan: drawing a level as SVG. Shapes are built as markup from numbers and fixed class
// names only; every piece of text people typed (room names, labels) is added with textContent.
import * as G from './geom.js';
import { ITEMS, itemPlanSVG } from './catalog.js';
import { isDoor } from './model.js';
import { fmtLen, fmtArea, fmtSize, gridMajor, snapSteps } from './units.js';

const NS = 'http://www.w3.org/2000/svg';
const f1 = (v) => Math.round(v * 10) / 10;
const P = (pts) => pts.map((p) => `${f1(p[0])},${f1(p[1])}`).join(' ');
const D = (pts, close = true) => pts.map((p, i) => `${i ? 'L' : 'M'}${f1(p[0])} ${f1(p[1])}`).join('') + (close ? 'Z' : '');
export const safeColor = (c, fb = '#9aa3ad') => (typeof c === 'string' && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(c.trim()) ? c.trim() : fb);

/* ------------------------------------------------------------- floors */
export const FLOORS = {
  wood: { name: 'Wood', color: '#d8b98e', pattern: 'planks' },
  oak: { name: 'Dark wood', color: '#9a734d', pattern: 'planks' },
  tiles: { name: 'Tiles', color: '#e3e6e8', pattern: 'tiles' },
  stone: { name: 'Stone', color: '#d2cabe', pattern: 'slabs' },
  marble: { name: 'Marble', color: '#efece7', pattern: 'slabs' },
  carpet: { name: 'Carpet', color: '#bdb3a7', pattern: null },
  concrete: { name: 'Concrete', color: '#c4c4bf', pattern: null },
  vinyl: { name: 'Vinyl', color: '#cfd6dc', pattern: 'planks' },
  deck: { name: 'Decking', color: '#a97f57', pattern: 'planks' },
  grass: { name: 'Grass', color: '#9cc283', pattern: null },
  none: { name: 'Plain', color: null, pattern: null },
};
export const floorColor = (r) => (r?.floorColor ? safeColor(r.floorColor) : FLOORS[r?.floor]?.color || null);
const PATTERNS = `<defs>
<pattern id="fp-pat-planks" patternUnits="userSpaceOnUse" width="120" height="15"><path d="M0 15H120M60 0V15M0 0V0" class="fp-pl"/></pattern>
<pattern id="fp-pat-tiles" patternUnits="userSpaceOnUse" width="30" height="30"><path d="M0 30H30V0" class="fp-pl"/></pattern>
<pattern id="fp-pat-slabs" patternUnits="userSpaceOnUse" width="60" height="40"><path d="M0 40H60M0 20H60M30 0V20M0 20V40" class="fp-pl"/></pattern>
<marker id="fp-arrow" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 1L9 5L0 9z" class="fp-arrowhead"/></marker>
</defs>`;

/* ------------------------------------------------------ what's on a level */
/** Everything the drawing and the hit testing need, worked out once per change. */
export function scene(lv, shapes) {
  const J = G.wallJoints(lv.walls);
  const walls = lv.walls.map((w) => { const poly = G.wallPoly(w, J); const spans = G.solidSpans(w, lv.openings); return { w, poly, parts: spans.map(([s0, s1]) => G.spanPoly(w, poly, s0, s1)).filter((p) => p.length >= 3) }; });
  // which side of each wall is outside (walls with a room on one side only)
  const count = new Map(); const roomOf = new Map();
  for (const [id, s] of shapes) for (const wid of s.walls) { count.set(wid, (count.get(wid) || 0) + 1); roomOf.set(wid, s); }
  const outside = new Map();
  for (const { w } of walls) {
    if (count.get(w.id) !== 1) continue;
    const s = roomOf.get(w.id); const d = G.wallDir(w), n = G.perp(d); const mid = G.lerp(w.a, w.b, 0.5);
    const test = G.add(mid, G.mul(n, (w.t || 10) / 2 + 2));
    outside.set(w.id, G.inPoly(test, s.poly) ? -1 : 1);
  }
  return { J, walls, shapes, outside, byId: new Map(walls.map((x) => [x.w.id, x])) };
}

/* -------------------------------------------------------------- openings */
/** The frame of an opening: centre, direction along the wall, normal, ends and wall faces. */
export function openingFrame(w, o) {
  const d = G.wallDir(w), n = G.perp(d), c = G.wallAt(w, o.at), hw = o.w / 2, ht = (w.t || 10) / 2;
  const s0 = G.sub(c, G.mul(d, hw)), s1 = G.add(c, G.mul(d, hw));
  return { d, n, c, s0, s1, ht, box: [G.add(s0, G.mul(n, ht)), G.add(s1, G.mul(n, ht)), G.sub(s1, G.mul(n, ht)), G.sub(s0, G.mul(n, ht))] };
}
function openingSVG(w, o, cls = '') {
  const F = openingFrame(w, o); const { d, n, s0, s1, ht } = F; const side = o.flip ? -1 : 1; const k = isDoor(o) ? 'door' : 'win';
  let s = `<g class="fp-op fp-op-${k}${cls}">`;
  const face = (p, sd) => G.add(p, G.mul(n, sd * ht));
  // jambs: short lines closing the wall ends at the opening
  s += `<path class="fp-jamb" d="${D([face(s0, 1), face(s0, -1)], false)}${D([face(s1, 1), face(s1, -1)], false)}"/>`;
  const leaf = (hinge, other, len) => {
    const h = face(hinge, side), e = G.add(h, G.mul(n, side * len)), q = face(other, side);
    const sweep = G.cross(G.sub(e, h), G.sub(q, h)) > 0 ? 1 : 0;
    return `<path class="fp-leaf" d="${D([h, e], false)}"/><path class="fp-swing" d="M${f1(e[0])} ${f1(e[1])}A${f1(len)} ${f1(len)} 0 0 ${sweep} ${f1(q[0])} ${f1(q[1])}"/>`;
  };
  switch (o.kind) {
    case 'double': case 'french': { const c = F.c; s += leaf(s0, c, o.w / 2) + leaf(s1, c, o.w / 2); break; }
    case 'sliding': {
      const ov = Math.min(10, o.w * 0.08); const a = G.add(F.c, G.mul(d, ov)), b = G.sub(F.c, G.mul(d, ov)); const off = Math.min(ht * 0.45, 2.5);
      const panel = (p0, p1, o2) => { const q0 = G.add(p0, G.mul(n, o2)), q1 = G.add(p1, G.mul(n, o2)); const t = 1.6; return `<path class="fp-slide" d="${D([G.add(q0, G.mul(n, t)), G.add(q1, G.mul(n, t)), G.sub(q1, G.mul(n, t)), G.sub(q0, G.mul(n, t))])}"/>`; };
      s += panel(s0, a, -off) + panel(b, s1, off); break;
    }
    case 'opening': s += `<path class="fp-gap" d="${D([face(s0, 1), face(s1, 1)], false)}${D([face(s0, -1), face(s1, -1)], false)}"/>`; break;
    case 'garage': s += `<path class="fp-gap" d="${D(F.box)}"/><path class="fp-leaf" d="${D([face(s0, -side), face(s1, -side)], false)}"/>`; break;
    case 'window': case 'wide': case 'tall': {
      s += `<path class="fp-win" d="${D(F.box)}"/>`;
      const g = Math.min(ht * 0.35, 3); s += `<path class="fp-glass" d="${D([G.add(s0, G.mul(n, g)), G.add(s1, G.mul(n, g))], false)}${D([G.sub(s0, G.mul(n, g)), G.sub(s1, G.mul(n, g))], false)}"/>`;
      break;
    }
    default: { const hinge = o.hinge === 'end' ? s1 : s0, other = o.hinge === 'end' ? s0 : s1; s += leaf(hinge, other, o.w); }
  }
  return s + '</g>';
}

/* --------------------------------------------------------- dimension lines */
function dimSVG(a, b, off, text, z, cls = 'fp-dim') {
  const d = G.norm(G.sub(b, a)); if (!d) return { svg: '', label: null };
  const n = G.perp(d); const A = G.add(a, G.mul(n, off)), B = G.add(b, G.mul(n, off));
  const ext = Math.sign(off || 1) * 4 / z; const tick = 5 / z;
  const tk = (p) => D([G.add(p, G.mul(G.add(d, n), tick * 0.7)), G.sub(p, G.mul(G.add(d, n), tick * 0.7))], false);
  const svg = `<path class="${cls}" d="${off ? D([a, G.add(A, G.mul(n, ext))], false) + D([b, G.add(B, G.mul(n, ext))], false) : ''}${D([A, B], false)}${tk(A)}${tk(B)}"/>`;
  let ang = (Math.atan2(d[1], d[0]) * 180) / Math.PI; if (ang > 90.01 || ang < -89.99) ang += 180;
  const mid = G.lerp(A, B, 0.5); const up = G.mul(n, (ang === (Math.atan2(d[1], d[0]) * 180) / Math.PI ? -1 : 1) * 3 / z);
  return { svg, label: { p: G.add(mid, up), ang, text, len: G.dist(a, b) * z } };
}

/* ------------------------------------------------------------------ draw */
/**
 * Draws a level into an SVG group. ctx: { z (screen pixels per cm), units, show, sel (Set of ids), hover,
 * box ([x0, y0, x1, y1] visible area), sc (from scene()), below (scene of the level underneath, drawn faint),
 * print (for export), issues ([{ p, text, id }]) }.
 */
export function drawPlan(g, plan, lv, ctx) {
  const { z, units, sel = new Set(), hover = null, sc, show = plan.show || {}, print = false } = ctx;
  const out = [PATTERNS];
  // grid
  if (show.grid !== false && !print && ctx.box) out.push(gridSVG(ctx.box, z, units));
  // the floor below, faint, to line things up
  if (ctx.below) { out.push('<g class="fp-below">'); for (const x of ctx.below.walls) for (const p of x.parts) out.push(`<polygon points="${P(p)}"/>`); out.push('</g>'); }
  // floors
  out.push('<g class="fp-floors">');
  for (const r of lv.rooms) {
    const s = sc.shapes.get(r.id); if (!s) continue; const col = floorColor(r); const pat = FLOORS[r.floor]?.pattern; const on = sel.has(r.id) ? ' fp-on' : hover === r.id ? ' fp-hov' : '';
    const d = D(s.inner) + s.holes.map((h) => D(h)).join('');
    out.push(`<path class="fp-floor${on}" d="${d}"${col ? ` style="fill:${col}"` : ''}/>`);
    if (pat && z * 15 > 3) out.push(`<path class="fp-floor-pat" d="${d}" fill="url(#fp-pat-${pat})"/>`);
  }
  for (const [id, s] of sc.shapes) if (id.startsWith('~')) out.push(`<path class="fp-floor" d="${D(s.inner)}"/>`);
  out.push('</g>');
  // rugs and pools under the furniture
  const items = show.items === false ? [] : lv.items;
  const itemSVG = (it, extra = '') => `<g class="fp-it${extra}${sel.has(it.id) ? ' fp-on' : hover === it.id ? ' fp-hov' : ''}" transform="translate(${f1(it.x)} ${f1(it.y)})${it.rot ? ` rotate(${f1(it.rot)})` : ''}${it.flip ? ' scale(-1 1)' : ''}" style="--c:${safeColor(it.color, ITEMS[it.type]?.color)}">${itemPlanSVG(it)}</g>`;
  out.push('<g class="fp-items">');
  for (const it of items) if (ITEMS[it.type]?.below) out.push(itemSVG(it, ' fp-low'));
  for (const it of items) { const def = ITEMS[it.type]; if (!def?.below && !def?.above) out.push(itemSVG(it)); }
  out.push('</g>');
  // walls: outlines first, then fills, so the seams where walls join disappear
  out.push('<g class="fp-walls">');
  for (const x of sc.walls) for (const p of x.parts) out.push(`<polygon class="fp-wo" points="${P(p)}"/>`);
  for (const x of sc.walls) {
    const on = sel.has(x.w.id) ? ' fp-on' : hover === x.w.id ? ' fp-hov' : ''; const col = x.w.color ? ` style="fill:${safeColor(x.w.color)}"` : '';
    for (const p of x.parts) out.push(`<polygon class="fp-wf${x.w.ext ? ' fp-ext' : ''}${on}"${col} points="${P(p)}"/>`);
  }
  out.push('</g>');
  // doors and windows
  out.push('<g class="fp-ops">');
  for (const o of lv.openings) { const x = sc.byId.get(o.wall); if (x) out.push(openingSVG(x.w, o, sel.has(o.id) ? ' fp-on' : hover === o.id ? ' fp-hov' : '')); }
  out.push('</g>');
  // things up on the wall or ceiling (dashed)
  out.push('<g class="fp-items fp-high">');
  for (const it of items) if (ITEMS[it.type]?.above) out.push(itemSVG(it, ' fp-up'));
  out.push('</g>');
  // measurements
  const labels = [];
  if (show.dims !== false) {
    out.push('<g class="fp-dims">');
    for (const x of sc.walls) {
      const side = sc.outside.get(x.w.id); if (!side) continue;
      const j = sc.J.get(x.w.id) || {}; const d = G.wallDir(x.w), n = G.perp(d);
      // the wall's outside face, from corner to corner
      const ends = [j.a ? (side > 0 ? j.a.l : j.a.r) : G.add(x.w.a, G.mul(n, side * x.w.t / 2)), j.b ? (side > 0 ? j.b.r : j.b.l) : G.add(x.w.b, G.mul(n, side * x.w.t / 2))];
      const s0 = G.dot(G.sub(ends[0], x.w.a), d), s1 = G.dot(G.sub(ends[1], x.w.a), d);
      const a = G.add(G.wallAt(x.w, s0), G.mul(n, side * x.w.t / 2)), b = G.add(G.wallAt(x.w, s1), G.mul(n, side * x.w.t / 2));
      if (G.dist(a, b) * z < 28) continue;
      const r = dimSVG(a, b, side * 22 / z, fmtLen(G.dist(a, b), units), z, 'fp-dim fp-auto'); out.push(r.svg); if (r.label) labels.push({ ...r.label, cls: 'fp-dimt' });
    }
    for (const m of lv.dims) {
      const r = dimSVG(m.a, m.b, m.off || 0, fmtLen(G.dist(m.a, m.b), units, { precise: true }), z, `fp-dim fp-user${sel.has(m.id) ? ' fp-on' : hover === m.id ? ' fp-hov' : ''}`);
      out.push(r.svg); if (r.label) labels.push({ ...r.label, cls: 'fp-dimt fp-usert', id: m.id });
    }
    out.push('</g>');
  }
  // problems found by "Check plan"
  if (ctx.issues?.length) { out.push('<g class="fp-issues">'); for (const i of ctx.issues) out.push(`<circle class="fp-issue" cx="${f1(i.p[0])}" cy="${f1(i.p[1])}" r="${f1(9 / z)}"/><path class="fp-issue-x" d="M${f1(i.p[0])} ${f1(i.p[1] - 4.5 / z)}V${f1(i.p[1] + 1 / z)}M${f1(i.p[0])} ${f1(i.p[1] + 3 / z)}v${f1(0.4 / z)}"/>`); out.push('</g>'); }
  g.innerHTML = out.join('');

  // text: room names and areas, measurements, labels (all added as text nodes)
  const T = document.createElementNS(NS, 'g'); T.setAttribute('class', 'fp-texts'); g.appendChild(T);
  const text = (x, y, str, cls, size, ang = 0, id = null) => {
    const t = document.createElementNS(NS, 'text'); t.setAttribute('x', f1(x)); t.setAttribute('y', f1(y)); t.setAttribute('class', cls); t.setAttribute('font-size', f1(size));
    if (ang) t.setAttribute('transform', `rotate(${f1(ang)} ${f1(x)} ${f1(y)})`); if (id) t.dataset.id = id; t.textContent = str; T.appendChild(t); return t;
  };
  if (show.labels !== false) for (const r of lv.rooms) {
    const s = sc.shapes.get(r.id); if (!s) continue;
    const bb = G.bounds(s.inner); const span = Math.min(bb.w, bb.h) * z; if (span < 34) continue;
    const big = Math.max(11, Math.min(16, span / 9)) / z; const small = big * 0.8;
    const name = r.name || (print ? '' : 'Room'); const cls = r.name ? 'fp-rname' : 'fp-rname fp-unnamed';
    const lines = [[name, cls, big]];
    if (show.area !== false) lines.push([fmtArea(s.area, units), 'fp-rarea', small]);
    if (show.size && s.inner.length === 4) { const e1 = G.dist(s.inner[0], s.inner[1]), e2 = G.dist(s.inner[1], s.inner[2]); lines.push([fmtSize(e1, e2, units), 'fp-rarea', small]); }
    let y = r.at[1] - ((lines.length - 1) * big * 1.15) / 2 + big * 0.35;
    for (const [str, c, size] of lines) { if (str) text(r.at[0], y, str, c, size, 0, r.id); y += big * 1.2; }
  }
  for (const l of labels) if (l.len > l.text.length * 6.5 + 8) text(l.p[0], l.p[1], l.text, l.cls, 11 / z, l.ang, l.id);
  // labels are written on the plan itself: their size is in centimetres, so they grow and shrink with it
  for (const lb of lv.labels) {
    const t = text(lb.x, lb.y, lb.text || ' ', `fp-label${sel.has(lb.id) ? ' fp-on' : hover === lb.id ? ' fp-hov' : ''}`, lb.size || 24, lb.rot || 0, lb.id);
    if (lb.color) t.style.fill = safeColor(lb.color, '#333');
  }
}

/* ------------------------------------------------------------------ grid */
export function gridSVG([x0, y0, x1, y1], z, units) {
  const major = gridMajor(units); let minor = snapSteps(units).find((s) => s * z >= 9) || major;
  if (minor >= major) minor = 0;
  const lines = (step, cls) => {
    if (!step || (x1 - x0) / step > 600 || (y1 - y0) / step > 600) return '';
    let d = '';
    for (let x = Math.ceil(x0 / step) * step; x <= x1; x += step) d += `M${f1(x)} ${f1(y0)}V${f1(y1)}`;
    for (let y = Math.ceil(y0 / step) * step; y <= y1; y += step) d += `M${f1(x0)} ${f1(y)}H${f1(x1)}`;
    return `<path class="${cls}" d="${d}"/>`;
  };
  let big = major; while (big * z < 24) big *= units === 'imperial' ? 5 : 5;
  return `<g class="fp-grid">${lines(minor && minor * z >= 9 && big === major ? minor : 0, 'fp-g1')}${lines(big, 'fp-g2')}</g>`;
}

/* --------------------------------------------------------------- overlay */
/**
 * Selection outlines, handles, guides and the shape being drawn, in a second group on top. ctx: { z, units,
 * sel: [{ kind, obj }], sc, guides, draft: { pts, cur, t, closed }, rect: { a, b, inside }, marquee, ghost
 * (an item or opening following the cursor), snap ({ p, kind }), measure ({ a, b }), tip }.
 */
export function drawOverlay(g, lv, ctx) {
  const { z, units, sc } = ctx; const out = []; const hs = 4.5 / z; const tags = [];
  // what the pointer is over
  const hv = ctx.hover;
  if (hv && !(ctx.sel || []).some((x) => x.obj === hv.obj)) {
    if (hv.kind === 'item') out.push(`<polygon class="fp-hovbox" points="${P(G.boxCorners(hv.obj.x, hv.obj.y, hv.obj.w, hv.obj.d, hv.obj.rot))}"/>`);
    else if (hv.kind === 'wall') { const x = sc.byId.get(hv.obj.id); if (x) out.push(`<polygon class="fp-hovbox" points="${P(x.poly)}"/>`); }
    else if (hv.kind === 'opening') { const w = lv.walls.find((x) => x.id === hv.obj.wall); if (w) out.push(`<polygon class="fp-hovbox" points="${P(openingFrame(w, hv.obj).box)}"/>`); }
    else if (hv.kind === 'room') { const s = sc.shapes.get(hv.obj.id); if (s) out.push(`<path class="fp-hovroom" d="${D(s.inner)}"/>`); }
    else if (hv.kind === 'dim') { const d = G.norm(G.sub(hv.obj.b, hv.obj.a)); if (d) { const n = G.perp(d); out.push(`<path class="fp-hovbox" d="${D([G.add(hv.obj.a, G.mul(n, hv.obj.off || 0)), G.add(hv.obj.b, G.mul(n, hv.obj.off || 0))], false)}"/>`); } }
  }
  if (hv?.kind === 'node') out.push(`<circle class="fp-handle fp-node" cx="${f1(hv.p[0])}" cy="${f1(hv.p[1])}" r="${f1(hs * 1.15)}"/>`);
  for (const { kind, obj } of ctx.sel || []) {
    if (kind === 'item') {
      const c = G.boxCorners(obj.x, obj.y, obj.w, obj.d, obj.rot); out.push(`<polygon class="fp-selbox" points="${P(c)}"/>`);
      if (!ctx.multi) {
        for (const p of c) out.push(`<rect class="fp-handle" x="${f1(p[0] - hs)}" y="${f1(p[1] - hs)}" width="${f1(hs * 2)}" height="${f1(hs * 2)}"/>`);
        for (let i = 0; i < 4; i++) { const m = G.lerp(c[i], c[(i + 1) % 4], 0.5); out.push(`<rect class="fp-handle fp-edge" x="${f1(m[0] - hs * 0.8)}" y="${f1(m[1] - hs * 0.8)}" width="${f1(hs * 1.6)}" height="${f1(hs * 1.6)}"/>`); }
        const top = G.lerp(c[0], c[1], 0.5); const r = rotHandle(obj, z); out.push(`<path class="fp-selbox" d="${D([top, r], false)}"/><circle class="fp-handle fp-rot" cx="${f1(r[0])}" cy="${f1(r[1])}" r="${f1(hs * 1.1)}"/>`);
      }
    } else if (kind === 'wall') {
      const x = sc.byId.get(obj.id); if (x) out.push(`<polygon class="fp-selwall" points="${P(x.poly)}"/>`);
      if (!ctx.multi) {
        for (const p of [obj.a, obj.b]) out.push(`<circle class="fp-handle fp-node" cx="${f1(p[0])}" cy="${f1(p[1])}" r="${f1(hs * 1.15)}"/>`);
        const mid = G.lerp(obj.a, obj.b, 0.5); tags.push({ p: mid, text: fmtLen(G.wallLen(obj), units, { precise: true }), off: (obj.t / 2) * z + 14, n: G.perp(G.wallDir(obj)) });
      }
    } else if (kind === 'opening') {
      const w = lv.walls.find((x) => x.id === obj.wall); if (!w) continue; const F = openingFrame(w, obj);
      out.push(`<polygon class="fp-selbox" points="${P(F.box)}"/>`);
      if (!ctx.multi) {
        for (const p of [F.s0, F.s1]) out.push(`<rect class="fp-handle fp-edge" x="${f1(p[0] - hs * 0.8)}" y="${f1(p[1] - hs * 0.8)}" width="${f1(hs * 1.6)}" height="${f1(hs * 1.6)}"/>`);
        // distances to the wall's ends, so a door can be placed exactly
        const L = G.wallLen(w); const a0 = obj.at - obj.w / 2, a1 = L - (obj.at + obj.w / 2); const n = G.perp(F.d); const off = -(w.t / 2 + 16 / z);
        if (a0 * z > 30) tags.push({ p: G.add(G.wallAt(w, a0 / 2), G.mul(n, off)), text: fmtLen(a0, units, { precise: true }), small: true });
        if (a1 * z > 30) tags.push({ p: G.add(G.wallAt(w, L - a1 / 2), G.mul(n, off)), text: fmtLen(a1, units, { precise: true }), small: true });
        tags.push({ p: G.add(F.c, G.mul(n, -off)), text: fmtLen(obj.w, units, { precise: true }), small: true });
      }
    } else if (kind === 'room') {
      const s = sc.shapes.get(obj.id); if (s) out.push(`<path class="fp-selroom" d="${D(s.inner)}${s.holes.map((h) => D(h)).join('')}"/>`);
    } else if (kind === 'label') {
      const t = g.ownerSVGElement?.querySelector(`.fp-texts [data-id="${obj.id}"]`); const b = t?.getBBox?.();
      if (b) out.push(`<rect class="fp-selbox" x="${f1(b.x - 3 / z)}" y="${f1(b.y - 2 / z)}" width="${f1(b.width + 6 / z)}" height="${f1(b.height + 4 / z)}"/>`);
    } else if (kind === 'dim') {
      const d = G.norm(G.sub(obj.b, obj.a)); if (!d) continue; const n = G.perp(d); const A = G.add(obj.a, G.mul(n, obj.off || 0)), B = G.add(obj.b, G.mul(n, obj.off || 0));
      out.push(`<path class="fp-selbox" d="${D([A, B], false)}"/>`);
      for (const p of [A, B]) out.push(`<circle class="fp-handle fp-node" cx="${f1(p[0])}" cy="${f1(p[1])}" r="${f1(hs)}"/>`);
    }
  }
  // the walls being drawn
  if (ctx.draft) {
    const { pts, cur, t } = ctx.draft; const all = cur ? [...pts, cur] : pts;
    for (let i = 0; i < all.length - 1; i++) {
      const a = all[i], b = all[i + 1]; const d = G.norm(G.sub(b, a)); if (!d) continue; const n = G.mul(G.perp(d), t / 2);
      out.push(`<polygon class="fp-draft" points="${P([G.add(a, n), G.add(b, n), G.sub(b, n), G.sub(a, n)])}"/>`);
      if (i === all.length - 2 && cur) tags.push({ p: G.lerp(a, b, 0.5), text: fmtLen(G.dist(a, b), units, { precise: true }), off: (t / 2) * z + 14, n: G.perp(d), strong: true });
    }
    for (const p of pts) out.push(`<circle class="fp-dot" cx="${f1(p[0])}" cy="${f1(p[1])}" r="${f1(3 / z)}"/>`);
  }
  if (ctx.rect) {
    const { a, b, t } = ctx.rect; const pts = [a, [b[0], a[1]], b, [a[0], b[1]]];
    out.push(`<polygon class="fp-draftroom" points="${P(pts)}"/>`);
    const iw = Math.abs(b[0] - a[0]) - t, id = Math.abs(b[1] - a[1]) - t;
    if (iw > 0 && id > 0) tags.push({ p: G.lerp(a, b, 0.5), text: `${fmtSize(iw, id, units)} inside · ${fmtArea(iw * id, units)}`, strong: true });
  }
  if (ctx.marquee) { const { a, b } = ctx.marquee; out.push(`<rect class="fp-marquee" x="${f1(Math.min(a[0], b[0]))}" y="${f1(Math.min(a[1], b[1]))}" width="${f1(Math.abs(b[0] - a[0]))}" height="${f1(Math.abs(b[1] - a[1]))}"/>`); }
  if (ctx.measure) {
    const { a, b } = ctx.measure; const r = dimSVG(a, b, 0, fmtLen(G.dist(a, b), units, { precise: true }), z, 'fp-dim fp-user fp-live');
    out.push(r.svg); tags.push({ p: G.lerp(a, b, 0.5), text: fmtLen(G.dist(a, b), units, { precise: true }), strong: true, off: 14, n: G.perp(G.norm(G.sub(b, a)) || [1, 0]) });
  }
  for (const [a, b] of ctx.guides || []) out.push(`<path class="fp-guide" d="M${f1(a[0])} ${f1(a[1])}L${f1(b[0])} ${f1(b[1])}"/>`);
  if (ctx.snap && ctx.snap.kind !== 'free') { const p = ctx.snap.p; const r = 5 / z; out.push(ctx.snap.kind === 'corner' ? `<rect class="fp-snap" x="${f1(p[0] - r)}" y="${f1(p[1] - r)}" width="${f1(r * 2)}" height="${f1(r * 2)}"/>` : `<circle class="fp-snap" cx="${f1(p[0])}" cy="${f1(p[1])}" r="${f1(r * 0.8)}"/>`); }
  // a door, window or piece of furniture following the cursor
  if (ctx.ghost?.item) { const it = ctx.ghost.item; out.push(`<g class="fp-it fp-ghost${ITEMS[it.type]?.above ? ' fp-up' : ''}" transform="translate(${f1(it.x)} ${f1(it.y)}) rotate(${f1(it.rot || 0)})" style="--c:${safeColor(it.color, ITEMS[it.type]?.color)}">${itemPlanSVG(it)}</g>`); }
  if (ctx.ghost?.opening && ctx.ghost.wall) out.push(openingSVG(ctx.ghost.wall, ctx.ghost.opening, ctx.ghost.bad ? ' fp-ghost fp-bad' : ' fp-ghost'));
  for (const s of ctx.suggest || []) out.push(`<g class="fp-it fp-ghost fp-sug${ITEMS[s.type]?.above ? ' fp-up' : ''}" transform="translate(${f1(s.x)} ${f1(s.y)}) rotate(${f1(s.rot || 0)})" style="--c:${safeColor(s.color, ITEMS[s.type]?.color)}">${itemPlanSVG(s)}</g>`);
  g.innerHTML = out.join('');
  for (const tg of tags) {
    const p = tg.n ? G.add(tg.p, G.mul(tg.n, (tg.off || 0) / z)) : tg.p;
    const t = document.createElementNS(NS, 'text'); t.setAttribute('x', f1(p[0])); t.setAttribute('y', f1(p[1] + 4 / z)); t.setAttribute('font-size', f1((tg.small ? 10.5 : 12) / z));
    t.setAttribute('class', `fp-tag${tg.strong ? ' fp-tag-strong' : ''}`); t.textContent = tg.text; g.appendChild(t);
  }
}
/** Where an item's turn handle is (above its back edge). */
export function rotHandle(it, z) { const c = G.boxCorners(it.x, it.y, it.w, it.d, it.rot); const top = G.lerp(c[0], c[1], 0.5); const up = G.norm(G.sub(top, [it.x, it.y])) || [0, -1]; return G.add(top, G.mul(up, 22 / z)); }

/* ----------------------------------------------------------------- export */
/** A complete SVG document of a level, sized to fit, for saving as SVG, PNG or PDF. */
export function planSVGDocument(plan, lv, shapes, { units = plan.units, title = '', scale = 1.2, pad = 60, show } = {}) {
  const sc = scene(lv, shapes); const pts = [];
  for (const w of lv.walls) pts.push(w.a, w.b); for (const it of lv.items) pts.push(...G.boxCorners(it.x, it.y, it.w, it.d, it.rot)); for (const l of lv.labels) pts.push([l.x, l.y]); for (const m of lv.dims) pts.push(m.a, m.b);
  const bb = pts.length ? G.bounds(pts) : { x0: 0, y0: 0, w: 400, h: 300 };
  const z = scale; const P0 = pad + 40 / z; const W = (bb.w + P0 * 2) * z, H = (bb.h + P0 * 2) * z + (title ? 40 : 0);
  const svg = document.createElementNS(NS, 'svg'); svg.setAttribute('xmlns', NS); svg.setAttribute('width', Math.round(W)); svg.setAttribute('height', Math.round(H)); svg.setAttribute('viewBox', `0 0 ${Math.round(W)} ${Math.round(H)}`); svg.setAttribute('class', 'fp-svg fp-print');
  const style = document.createElementNS(NS, 'style'); style.textContent = PRINT_CSS; svg.appendChild(style);
  const bg = document.createElementNS(NS, 'rect'); bg.setAttribute('width', '100%'); bg.setAttribute('height', '100%'); bg.setAttribute('fill', '#ffffff'); svg.appendChild(bg);
  if (title) { const t = document.createElementNS(NS, 'text'); t.setAttribute('x', 24); t.setAttribute('y', 32); t.setAttribute('class', 'fp-title'); t.textContent = title; svg.appendChild(t); }
  const g = document.createElementNS(NS, 'g'); g.setAttribute('transform', `translate(${f1((P0 - bb.x0) * z)} ${f1((P0 - bb.y0) * z + (title ? 40 : 0))}) scale(${z})`); svg.appendChild(g);
  const holder = document.createElement('div'); holder.style.cssText = 'position:fixed;left:-99999px;top:0'; holder.appendChild(svg); document.body.appendChild(holder);
  try { drawPlan(g, plan, lv, { z, units, sc, show: { ...(plan.show || {}), ...(show || {}), grid: false }, print: true }); } finally { holder.remove(); }
  // scale bar
  const unit = units === 'imperial' ? 304.8 : 100; const bar = document.createElementNS(NS, 'g'); bar.setAttribute('transform', `translate(24 ${Math.round(H - 22)})`);
  const n = units === 'imperial' ? 10 : 5; const len = unit * n * z; const fitN = len > W * 0.4 ? Math.max(1, Math.floor((W * 0.4) / (unit * z))) : n;
  const bl = unit * fitN * z; const pth = document.createElementNS(NS, 'path'); pth.setAttribute('d', `M0 0H${f1(bl)}M0 -5V5M${f1(bl)} -5V5`); pth.setAttribute('class', 'fp-scale'); bar.appendChild(pth);
  const st = document.createElementNS(NS, 'text'); st.setAttribute('x', f1(bl + 8)); st.setAttribute('y', 4); st.setAttribute('class', 'fp-scalet'); st.textContent = units === 'imperial' ? `${fitN} ft` : `${fitN} m`; bar.appendChild(st); svg.appendChild(bar);
  return { svg, width: Math.round(W), height: Math.round(H) };
}

// styles copied into exported SVG files (light paper, black walls)
export const PRINT_CSS = `
.fp-floor{fill:#fbfbfa;stroke:none}.fp-floor-pat{stroke:none}.fp-pl{fill:none;stroke:rgba(60,50,40,.16);stroke-width:.6}
.fp-wo{fill:#1d2025;stroke:#1d2025;stroke-width:2.4;stroke-linejoin:round}.fp-wf{fill:#2a2e35;stroke:none}.fp-wf.fp-ext{fill:#1d2025}
.fp-jamb{stroke:#1d2025;stroke-width:1.2;fill:none}.fp-leaf{stroke:#1d2025;stroke-width:1.6;fill:none}.fp-swing{stroke:#1d2025;stroke-width:.7;fill:none;stroke-dasharray:3 2}
.fp-slide{fill:#fff;stroke:#1d2025;stroke-width:.9}.fp-win{fill:#fff;stroke:#1d2025;stroke-width:1}.fp-glass{stroke:#1d2025;stroke-width:.6;fill:none}.fp-gap{fill:none;stroke:#1d2025;stroke-width:.7;stroke-dasharray:4 3}
.fp-it .fp-o{fill:#fff;stroke:#30343a;stroke-width:1}.fp-it .fp-s{fill:#f1f1ef;stroke:#30343a;stroke-width:.8}.fp-it .fp-t{fill:none;stroke:#30343a;stroke-width:.6}.fp-it .fp-f{fill:#30343a;stroke:none}
.fp-it .fp-l{fill:none;stroke:#30343a;stroke-width:.6}.fp-it .fp-d,.fp-up .fp-o,.fp-up .fp-s{fill:none;stroke:#30343a;stroke-width:.8;stroke-dasharray:4 3}.fp-it .fp-rd{fill:none;stroke:#30343a;stroke-width:.5;stroke-dasharray:3 3}
.fp-it .fp-g{fill:#e9f2e4;stroke:#3d6b3a;stroke-width:.8}.fp-it .fp-w{fill:#d8eef6;stroke:#30343a;stroke-width:.8}.fp-it .fp-a{fill:none;stroke:#30343a;stroke-width:.8}.fp-it .fp-rg{fill:#f6f3ee;stroke:#30343a;stroke-width:.6}
.fp-dim{fill:none;stroke:#555b66;stroke-width:.7}.fp-dimt{fill:#2d3138;font-family:Inter,Arial,sans-serif;font-weight:500;text-anchor:middle}
.fp-rname{fill:#15171b;font-family:Inter,Arial,sans-serif;font-weight:600;text-anchor:middle}.fp-rarea{fill:#4a515e;font-family:Inter,Arial,sans-serif;text-anchor:middle}
.fp-label{fill:#15171b;font-family:Inter,Arial,sans-serif;font-weight:500;text-anchor:middle}.fp-title{fill:#15171b;font:600 18px Inter,Arial,sans-serif}
.fp-scale{stroke:#15171b;stroke-width:1.4;fill:none}.fp-scalet{fill:#15171b;font:500 12px Inter,Arial,sans-serif}
.fp-svg *{vector-effect:non-scaling-stroke}`;
