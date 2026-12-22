// Enterprise Diagrams: the shapes. Each shape draws its outline with a small pen (moves, lines and curves), so the
// same outline can be drawn crisp or hand-drawn (the Sketch theme), and every export matches the editor exactly.
// Pure module (no DOM): the layout code and the tests use it in Node too.

const f = (v) => (Number.isFinite(v) ? Math.round(v * 100) / 100 : 0);
const K = 0.5522847498; // circle-from-cubics constant
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export class Pen {
  constructor() { this.c = []; }
  M(x, y) { this.c.push(['M', x, y]); return this; }
  L(x, y) { this.c.push(['L', x, y]); return this; }
  C(a, b, c, d, x, y) { this.c.push(['C', a, b, c, d, x, y]); return this; }
  Q(a, b, x, y) { this.c.push(['Q', a, b, x, y]); return this; }
  Z() { this.c.push(['Z']); return this; }
  get empty() { return !this.c.length; }
  line(x1, y1, x2, y2) { return this.M(x1, y1).L(x2, y2); }
  ellipse(cx, cy, rx, ry) {
    return this.M(cx + rx, cy).C(cx + rx, cy + ry * K, cx + rx * K, cy + ry, cx, cy + ry).C(cx - rx * K, cy + ry, cx - rx, cy + ry * K, cx - rx, cy)
      .C(cx - rx, cy - ry * K, cx - rx * K, cy - ry, cx, cy - ry).C(cx + rx * K, cy - ry, cx + rx, cy - ry * K, cx + rx, cy).Z();
  }
  rect(x, y, w, h, r = 0) {
    r = clamp(r, 0, Math.min(w, h) / 2);
    if (r < 0.5) return this.M(x, y).L(x + w, y).L(x + w, y + h).L(x, y + h).Z();
    const k = r * (1 - K);
    return this.M(x + r, y).L(x + w - r, y).C(x + w - k, y, x + w, y + k, x + w, y + r).L(x + w, y + h - r).C(x + w, y + h - k, x + w - k, y + h, x + w - r, y + h)
      .L(x + r, y + h).C(x + k, y + h, x, y + h - k, x, y + h - r).L(x, y + r).C(x, y + k, x + k, y, x + r, y).Z();
  }
  poly(pts, r = 0) {
    const n = pts.length; if (!n) return this;
    if (r <= 0.5) { pts.forEach(([x, y], i) => (i ? this.L(x, y) : this.M(x, y))); return this.Z(); }
    for (let i = 0; i < n; i++) {
      const p = pts[(i - 1 + n) % n], c = pts[i], q = pts[(i + 1) % n];
      const d1 = Math.hypot(p[0] - c[0], p[1] - c[1]) || 1, d2 = Math.hypot(q[0] - c[0], q[1] - c[1]) || 1; const rr = Math.min(r, d1 / 2, d2 / 2);
      const a = [c[0] + (p[0] - c[0]) / d1 * rr, c[1] + (p[1] - c[1]) / d1 * rr], b = [c[0] + (q[0] - c[0]) / d2 * rr, c[1] + (q[1] - c[1]) / d2 * rr];
      if (i) this.L(a[0], a[1]); else this.M(a[0], a[1]);
      this.Q(c[0], c[1], b[0], b[1]);
    }
    return this.Z();
  }
  /** SVG path data, moved by (ox, oy). */
  d(ox = 0, oy = 0) {
    let s = '';
    for (const [k, ...a] of this.c) { s += k; for (let i = 0; i < a.length; i++) s += (i ? ' ' : '') + f(a[i] + (i % 2 ? oy : ox)); }
    return s;
  }
  /** The outline as polylines (curves flattened), for the hand-drawn look. */
  flat() {
    const out = []; let cur = null, x = 0, y = 0;
    for (const [k, ...a] of this.c) {
      if (k === 'M') { cur = { pts: [[a[0], a[1]]], closed: false }; out.push(cur); x = a[0]; y = a[1]; }
      else if (k === 'L') { cur.pts.push([a[0], a[1]]); x = a[0]; y = a[1]; }
      else if (k === 'C' || k === 'Q') {
        const P = k === 'C' ? [[x, y], [a[0], a[1]], [a[2], a[3]], [a[4], a[5]]] : [[x, y], [a[0], a[1]], [a[2], a[3]]];
        let len = 0; for (let i = 1; i < P.length; i++) len += Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]);
        const n = clamp(Math.ceil(len / 10), 2, 24);
        for (let i = 1; i <= n; i++) cur.pts.push(bez(P, i / n));
        x = P[P.length - 1][0]; y = P[P.length - 1][1];
      } else if (k === 'Z' && cur) { cur.closed = true; x = cur.pts[0][0]; y = cur.pts[0][1]; }
    }
    return out;
  }
}
/** A point on a quadratic or cubic Bezier curve. */
export function bez(P, t) {
  const u = 1 - t;
  if (P.length === 3) return [u * u * P[0][0] + 2 * u * t * P[1][0] + t * t * P[2][0], u * u * P[0][1] + 2 * u * t * P[1][1] + t * t * P[2][1]];
  return [u * u * u * P[0][0] + 3 * u * u * t * P[1][0] + 3 * u * t * t * P[2][0] + t * t * t * P[3][0], u * u * u * P[0][1] + 3 * u * u * t * P[1][1] + 3 * u * t * t * P[2][1] + t * t * t * P[3][1]];
}

/* ---------------- Helpers for the outlines ---------------- */
const inset = (l, t = l, r = l, b = t) => (w, h) => ({ x: l, y: t, w: Math.max(4, w - l - r), h: Math.max(4, h - t - b) });
const below = (pad = 50, hh = 34) => (w, h) => ({ x: -pad, y: h + 4, w: w + pad * 2, h: hh });
const sk = (w, h) => Math.min(w * 0.22, h * 0.6);
function regular(w, h, n, inner = 0) { // star (inner > 0) or regular polygon, stretched to fill w x h
  const pts = [], steps = inner ? n * 2 : n, raw = [];
  for (let i = 0; i < steps; i++) { const a = (-90 + i * 360 / steps) * Math.PI / 180, r = inner && i % 2 ? inner : 1; raw.push([Math.cos(a) * r, Math.sin(a) * r]); }
  const xs = raw.map((p) => p[0]), ys = raw.map((p) => p[1]); const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  for (const [x, y] of raw) pts.push([(x - x0) / (x1 - x0) * w, (y - y0) / (y1 - y0) * h]);
  return pts;
}
function docWave(p, x, y, w, h) { // the document shape: a box with a wavy bottom
  const a = h * 0.1;
  return p.M(x, y).L(x + w, y).L(x + w, y + h - a).C(x + w * 0.75, y + h - a * 3, x + w * 0.3, y + h + a * 1.4, x, y + h - a).Z();
}
function halfRound(p, x0, w, h, rx, move = true) { // a box whose right end is a half ellipse (delay, display)
  if (move) p.M(x0, 0); else p.L(x0, 0);
  return p.L(w - rx, 0).C(w - rx + rx * K, 0, w, h / 2 - h / 2 * K, w, h / 2).C(w, h / 2 + h / 2 * K, w - rx + rx * K, h, w - rx, h).L(x0, h);
}
const CLOUD = [[0.25, 0.88], [0.08, 0.88, 0.02, 0.7, 0.12, 0.58], [0.04, 0.42, 0.18, 0.26, 0.33, 0.32], [0.38, 0.12, 0.62, 0.08, 0.7, 0.26], [0.86, 0.2, 0.98, 0.36, 0.92, 0.52], [1.02, 0.66, 0.92, 0.88, 0.76, 0.88]];
function cloud(p, w, h) {
  const X = (v) => (v - 0.06) / 0.91 * w, Y = (v) => (v - 0.13) / 0.75 * h;
  p.M(X(CLOUD[0][0]), Y(CLOUD[0][1]));
  for (const c of CLOUD.slice(1)) p.C(X(c[0]), Y(c[1]), X(c[2]), Y(c[3]), X(c[4]), Y(c[5]));
  return p.Z();
}

/* ---------------- The shapes ----------------
   body: the outline (filled and outlined)          back/front: extra filled pieces behind/in front of it
   deco: lines drawn on top (outline color)         dots: small shapes filled with the outline color
   tb: where the text goes                          ports: where lines attach (n, e, s, w), when not the middle of each side
   outline: rect, ellipse or diamond (where a straight line meets the shape)
   role: shape, text, sticky, container, icon, image, table, person, actor, mind */
export const SHAPES = {};
const def = (id, o) => { SHAPES[id] = { id, cat: 'basic', w: 140, h: 70, outline: 'rect', role: 'shape', tb: inset(8), keys: '', defaults: {}, ...o }; };

// Basic
def('rect', { name: 'Rectangle', keys: 'box square process step', body: (p, w, h, n) => p.rect(0, 0, w, h, n.r ?? 0) });
def('rounded', { name: 'Rounded rectangle', keys: 'box step rounded', body: (p, w, h, n) => p.rect(0, 0, w, h, n.r ?? Math.min(14, h / 3)) });
def('ellipse', { name: 'Ellipse', keys: 'circle oval round use case', w: 120, h: 80, outline: 'ellipse', body: (p, w, h) => p.ellipse(w / 2, h / 2, w / 2, h / 2), tb: (w, h) => ({ x: w * 0.15, y: h * 0.15, w: w * 0.7, h: h * 0.7 }) });
def('diamond', { name: 'Diamond', keys: 'decision rhombus question choice if', w: 130, h: 90, outline: 'diamond', body: (p, w, h, n) => p.poly([[w / 2, 0], [w, h / 2], [w / 2, h], [0, h / 2]], n.r ?? 0), tb: (w, h) => ({ x: w * 0.2, y: h * 0.3, w: w * 0.6, h: h * 0.4 }) });
def('triangle', { name: 'Triangle', keys: 'extract warning', w: 110, h: 90, body: (p, w, h, n) => p.poly([[w / 2, 0], [w, h], [0, h]], n.r ?? 0), tb: (w, h) => ({ x: w * 0.25, y: h * 0.45, w: w * 0.5, h: h * 0.5 }), ports: (w, h) => ({ n: [w / 2, 0], e: [w * 0.75, h / 2], s: [w / 2, h], w: [w * 0.25, h / 2] }) });
def('hexagon', { name: 'Hexagon', keys: 'preparation setup', w: 140, h: 80, body: (p, w, h, n) => { const s = Math.min(w * 0.25, h * 0.5); p.poly([[s, 0], [w - s, 0], [w, h / 2], [w - s, h], [s, h], [0, h / 2]], n.r ?? 0); }, tb: (w, h) => { const s = Math.min(w * 0.25, h * 0.5); return { x: s * 0.7, y: 6, w: w - s * 1.4, h: h - 12 }; } });
def('parallelogram', { name: 'Parallelogram', keys: 'input output data io', body: (p, w, h, n) => { const s = sk(w, h); p.poly([[s, 0], [w, 0], [w - s, h], [0, h]], n.r ?? 0); }, tb: (w, h) => { const s = sk(w, h); return { x: s * 0.8, y: 6, w: w - s * 1.6, h: h - 12 }; }, ports: (w, h) => { const s = sk(w, h); return { n: [w / 2, 0], e: [w - s / 2, h / 2], s: [w / 2, h], w: [s / 2, h / 2] }; } });
def('trapezoid', { name: 'Trapezoid', keys: 'funnel', body: (p, w, h, n) => { const s = sk(w, h); p.poly([[s, 0], [w - s, 0], [w, h], [0, h]], n.r ?? 0); }, tb: (w, h) => { const s = sk(w, h); return { x: s * 0.8, y: 6, w: w - s * 1.6, h: h - 12 }; }, ports: (w, h) => { const s = sk(w, h); return { n: [w / 2, 0], e: [w - s / 2, h / 2], s: [w / 2, h], w: [s / 2, h / 2] }; } });
def('pentagon', { name: 'Pentagon', w: 100, h: 95, body: (p, w, h, n) => p.poly(regular(w, h, 5), n.r ?? 0), tb: (w, h) => ({ x: w * 0.2, y: h * 0.3, w: w * 0.6, h: h * 0.55 }), ports: (w, h) => ({ n: [w / 2, 0], e: [w * 0.91, h * 0.5], s: [w / 2, h], w: [w * 0.09, h * 0.5] }) });
def('octagon', { name: 'Octagon', keys: 'stop sign', w: 100, h: 100, body: (p, w, h, n) => { const c = Math.min(w, h) * 0.29; p.poly([[c, 0], [w - c, 0], [w, c], [w, h - c], [w - c, h], [c, h], [0, h - c], [0, c]], n.r ?? 0); }, tb: inset(12) });
def('star', { name: 'Star', keys: 'favorite rating', w: 110, h: 105, body: (p, w, h, n) => p.poly(regular(w, h, 5, 0.42), n.r ?? 0), tb: (w, h) => ({ x: w * 0.3, y: h * 0.38, w: w * 0.4, h: h * 0.3 }), ports: (w, h) => ({ n: [w / 2, 0], e: [w, h * 0.38], s: [w / 2, h * 0.78], w: [0, h * 0.38] }) });
def('cloud', { name: 'Cloud', keys: 'internet weather online saas', w: 150, h: 95, outline: 'ellipse', body: (p, w, h) => cloud(p, w, h), tb: (w, h) => ({ x: w * 0.18, y: h * 0.3, w: w * 0.64, h: h * 0.55 }) });
def('cylinder', { name: 'Cylinder', keys: 'database storage data store disk db', w: 100, h: 110, body: (p, w, h) => { const ry = Math.min(h * 0.12, w * 0.2); p.M(0, ry).C(0, ry - ry * K, w / 2 - w / 2 * K, 0, w / 2, 0).C(w / 2 + w / 2 * K, 0, w, ry - ry * K, w, ry).L(w, h - ry).C(w, h - ry + ry * K, w / 2 + w / 2 * K, h, w / 2, h).C(w / 2 - w / 2 * K, h, 0, h - ry + ry * K, 0, h - ry).Z(); },
  deco: (p, w, h) => { const ry = Math.min(h * 0.12, w * 0.2); p.M(0, ry).C(0, ry + ry * K, w / 2 - w / 2 * K, ry * 2, w / 2, ry * 2).C(w / 2 + w / 2 * K, ry * 2, w, ry + ry * K, w, ry); },
  tb: (w, h) => { const ry = Math.min(h * 0.12, w * 0.2); return { x: 6, y: ry * 2 + 4, w: w - 12, h: h - ry * 3 - 6 }; } });
def('callout', { name: 'Speech bubble', keys: 'comment say talk quote message', w: 150, h: 95, body: (p, w, h) => { const bh = h * 0.78, r = Math.min(12, bh / 3); p.M(r, 0).L(w - r, 0).Q(w, 0, w, r).L(w, bh - r).Q(w, bh, w - r, bh).L(w * 0.36, bh).L(w * 0.16, h).L(w * 0.22, bh).L(r, bh).Q(0, bh, 0, bh - r).L(0, r).Q(0, 0, r, 0).Z(); }, tb: (w, h) => ({ x: 10, y: 6, w: w - 20, h: h * 0.78 - 12 }), ports: (w, h) => ({ n: [w / 2, 0], e: [w, h * 0.39], s: [w * 0.16, h], w: [0, h * 0.39] }) });
def('arrow', { name: 'Block arrow', keys: 'right next direction forward', w: 150, h: 70, body: (p, w, h) => { const hl = Math.min(h * 0.75, w * 0.45); p.poly([[0, h * 0.28], [w - hl, h * 0.28], [w - hl, 0], [w, h / 2], [w - hl, h], [w - hl, h * 0.72], [0, h * 0.72]]); }, tb: (w, h) => ({ x: 6, y: h * 0.28, w: w - Math.min(h * 0.75, w * 0.45) * 0.6 - 6, h: h * 0.44 }) });
def('arrow2', { name: 'Double arrow', keys: 'both ways exchange two-way', w: 160, h: 70, body: (p, w, h) => { const hl = Math.min(h * 0.7, w * 0.3); p.poly([[0, h / 2], [hl, 0], [hl, h * 0.28], [w - hl, h * 0.28], [w - hl, 0], [w, h / 2], [w - hl, h], [w - hl, h * 0.72], [hl, h * 0.72], [hl, h]]); }, tb: (w, h) => { const hl = Math.min(h * 0.7, w * 0.3); return { x: hl * 0.6, y: h * 0.28, w: w - hl * 1.2, h: h * 0.44 }; } });
def('chevron', { name: 'Chevron', keys: 'step stage phase timeline process', w: 150, h: 60, body: (p, w, h) => { const s = Math.min(h * 0.5, w * 0.3); p.poly([[0, 0], [w - s, 0], [w, h / 2], [w - s, h], [0, h], [s, h / 2]]); }, tb: (w, h) => { const s = Math.min(h * 0.5, w * 0.3); return { x: s + 2, y: 4, w: w - s * 1.6 - 4, h: h - 8 }; } });
def('plus', { name: 'Plus', keys: 'cross add', w: 90, h: 90, body: (p, w, h) => { const t = Math.min(w, h) * 0.32, a = w / 2 - t / 2, b = w / 2 + t / 2, c = h / 2 - t / 2, d = h / 2 + t / 2; p.poly([[a, 0], [b, 0], [b, c], [w, c], [w, d], [b, d], [b, h], [a, h], [a, d], [0, d], [0, c], [a, c]]); }, tb: (w, h) => { const t = Math.min(w, h) * 0.32; return { x: w / 2 - t / 2, y: h / 2 - t / 2, w: t, h: t }; } });
def('note', { name: 'Note', keys: 'comment memo folded page', w: 150, h: 110, defaults: { tone: 'yellow', align: 'left', valign: 'top' }, body: (p, w, h) => { const c = Math.min(w, h) * 0.18; p.poly([[0, 0], [w - c, 0], [w, c], [w, h], [0, h]]); }, deco: (p, w, h) => { const c = Math.min(w, h) * 0.18; p.M(w - c, 0).L(w - c, c).L(w, c); }, tb: (w, h) => { const c = Math.min(w, h) * 0.18; return { x: 10, y: 10, w: w - c - 14, h: h - 20 }; } });
def('sticky', { name: 'Sticky note', keys: 'post-it idea brainstorm', w: 160, h: 160, role: 'sticky', defaults: { tone: 'yellow' }, body: (p, w, h) => p.rect(0, 0, w, h, 3), tb: inset(14) });
def('text', { name: 'Text', keys: 'label words title heading caption', w: 160, h: 40, role: 'text', body: (p, w, h) => p.rect(0, 0, w, h), tb: inset(2) });
def('image', { name: 'Picture', keys: 'image photo picture screenshot', w: 220, h: 150, role: 'image', body: (p, w, h, n) => p.rect(0, 0, w, h, n.r ?? 0), tb: (w, h) => ({ x: 0, y: h + 4, w, h: 30 }), defaults: { valign: 'top' } });
def('icon', { cat: 'net', name: 'Icon', keys: 'symbol', w: 64, h: 64, role: 'icon', body: (p, w, h) => p.rect(0, 0, w, h, Math.min(14, w / 4)), tb: below(40), defaults: { valign: 'top' } });

// Flowchart
def('terminator', { cat: 'flow', name: 'Start / end', keys: 'terminal begin finish stop oval pill', w: 140, h: 56, body: (p, w, h) => p.rect(0, 0, w, h, h / 2), tb: (w, h) => ({ x: h * 0.3, y: 4, w: Math.max(4, w - h * 0.6), h: h - 8 }) });
def('predefined', { cat: 'flow', name: 'Subprocess', keys: 'predefined process function routine call', body: (p, w, h) => p.rect(0, 0, w, h), deco: (p, w, h) => { const d = Math.min(14, w * 0.1); p.line(d, 0, d, h).line(w - d, 0, w - d, h); }, tb: (w, h) => { const d = Math.min(14, w * 0.1); return { x: d + 4, y: 6, w: w - d * 2 - 8, h: h - 12 }; } });
def('document', { cat: 'flow', name: 'Document', keys: 'file report paper letter', w: 140, h: 84, body: (p, w, h) => docWave(p, 0, 0, w, h), tb: (w, h) => ({ x: 8, y: 6, w: w - 16, h: h * 0.8 - 6 }), ports: (w, h) => ({ n: [w / 2, 0], e: [w, h * 0.45], s: [w / 2, h - h * 0.085], w: [0, h * 0.45] }) });
def('multidoc', { cat: 'flow', name: 'Documents', keys: 'multiple files reports', w: 150, h: 94, back: (w, h) => [docWave(new Pen(), 12, 0, w - 12, h - 12), docWave(new Pen(), 6, 6, w - 12, h - 12)], body: (p, w, h) => docWave(p, 0, 12, w - 12, h - 12), tb: (w, h) => ({ x: 8, y: 18, w: w - 28, h: (h - 12) * 0.8 - 10 }) });
def('manual', { cat: 'flow', name: 'Manual input', keys: 'keyboard enter type form', body: (p, w, h) => p.poly([[0, h * 0.28], [w, 0], [w, h], [0, h]]), tb: (w, h) => ({ x: 8, y: h * 0.28 + 2, w: w - 16, h: h * 0.72 - 8 }), ports: (w, h) => ({ n: [w / 2, h * 0.14], e: [w, h / 2], s: [w / 2, h], w: [0, h * 0.64] }) });
def('delay', { cat: 'flow', name: 'Delay', keys: 'wait pause', w: 130, h: 70, body: (p, w, h) => halfRound(p, 0, w, h, Math.min(w / 2, h / 2)).Z(), tb: (w, h) => ({ x: 8, y: 6, w: w - 8 - Math.min(w / 2, h / 2) * 0.6, h: h - 12 }) });
def('display', { cat: 'flow', name: 'Display', keys: 'screen monitor show output', w: 140, h: 70, body: (p, w, h) => { const rx = Math.min(w * 0.18, h / 2), s = Math.min(w * 0.16, h * 0.5); p.M(0, h / 2).L(s, 0); halfRound(p, s, w, h, rx, false).Z(); }, tb: (w, h) => { const s = Math.min(w * 0.16, h * 0.5); return { x: s, y: 6, w: w - s * 1.9, h: h - 12 }; } });
def('manualop', { cat: 'flow', name: 'Manual operation', keys: 'trapezoid hand by hand', body: (p, w, h) => { const s = sk(w, h); p.poly([[0, 0], [w, 0], [w - s, h], [s, h]]); }, tb: (w, h) => { const s = sk(w, h); return { x: s * 0.8, y: 6, w: w - s * 1.6, h: h - 12 }; }, ports: (w, h) => { const s = sk(w, h); return { n: [w / 2, 0], e: [w - s / 2, h / 2], s: [w / 2, h], w: [s / 2, h / 2] }; } });
def('connector', { cat: 'flow', name: 'Connector', keys: 'on-page circle junction', w: 40, h: 40, outline: 'ellipse', body: (p, w, h) => p.ellipse(w / 2, h / 2, w / 2, h / 2), tb: inset(3) });
def('offpage', { cat: 'flow', name: 'Off-page link', keys: 'off-page connector continue next page', w: 60, h: 60, body: (p, w, h) => p.poly([[0, 0], [w, 0], [w, h * 0.62], [w / 2, h], [0, h * 0.62]]), tb: (w, h) => ({ x: 4, y: 4, w: w - 8, h: h * 0.62 - 6 }) });
def('merge', { cat: 'flow', name: 'Merge', keys: 'triangle down combine', w: 90, h: 70, body: (p, w, h) => p.poly([[0, 0], [w, 0], [w / 2, h]]), tb: (w, h) => ({ x: w * 0.2, y: 4, w: w * 0.6, h: h * 0.45 }), ports: (w, h) => ({ n: [w / 2, 0], e: [w * 0.75, h / 2], s: [w / 2, h], w: [w * 0.25, h / 2] }) });
def('comment', { cat: 'flow', name: 'Annotation', keys: 'comment bracket remark explain', w: 150, h: 60, fill: false, stroke: false, body: (p, w, h) => p.rect(0, 0, w, h), deco: (p, w, h) => { const d = Math.min(16, w * 0.15); p.M(d, 0).L(0, 0).L(0, h).L(d, h); }, tb: (w, h) => ({ x: 10, y: 4, w: w - 14, h: h - 8 }), defaults: { align: 'left' } });

// Mind maps and org charts (their look depends on their place in the tree)
def('mind', { cat: 'mind', name: 'Topic', keys: 'mind map idea branch topic', w: 130, h: 40, role: 'mind',
  body: (p, w, h, n, x) => { const d = x?.depth ?? (n?.parent ? 1 : 0); p.rect(0, 0, w, h, d === 0 ? h / 2 : d === 1 ? Math.min(10, h / 3) : 4); },
  deco: (p, w, h, n, x) => { if ((x?.depth ?? (n?.parent ? 1 : 0)) >= 2) p.line(0, h, w, h); },
  tb: (w, h, n, x) => { const d = x?.depth ?? (n?.parent ? 1 : 0); return d === 0 ? inset(18, 6)(w, h) : d === 1 ? inset(12, 4)(w, h) : inset(4, 2)(w, h); } });
def('person', { cat: 'org', name: 'Person', keys: 'employee manager staff team member org chart people', w: 210, h: 66, role: 'person', body: (p, w, h, n) => p.rect(0, 0, w, h, n.r ?? 10), tb: (w, h) => ({ x: 62, y: 6, w: Math.max(10, w - 70), h: h - 12 }), defaults: { align: 'left' } });

// UML and databases
def('class', { cat: 'uml', name: 'Class', keys: 'uml object type fields methods interface', w: 200, h: 124, role: 'table', body: (p, w, h, n) => p.rect(0, 0, w, h, n.r ?? 4) });
def('entity', { cat: 'er', name: 'Table', keys: 'entity database er sql columns schema', w: 210, h: 130, role: 'table', defaults: { tone: 'blue' }, body: (p, w, h, n) => p.rect(0, 0, w, h, n.r ?? 8) });
def('actor', { cat: 'uml', name: 'Actor', keys: 'user person stick figure role customer', w: 44, h: 84, role: 'actor', body: (p, w, h) => { const r = Math.min(w * 0.3, h * 0.13); p.ellipse(w / 2, r + 1, r, r); },
  deco: (p, w, h) => { const r = Math.min(w * 0.3, h * 0.13), top = r * 2 + 1; p.line(w / 2, top, w / 2, h * 0.64).line(w * 0.06, h * 0.4, w * 0.94, h * 0.4).line(w / 2, h * 0.64, w * 0.08, h).line(w / 2, h * 0.64, w * 0.92, h); },
  tb: below(50), defaults: { valign: 'top' } });
def('package', { cat: 'uml', name: 'Package', keys: 'module namespace folder', w: 170, h: 110, body: (p, w, h) => { const tw = Math.min(w * 0.42, 90); p.M(0, 0).L(tw, 0).L(tw, 18).L(w, 18).L(w, h).L(0, h).Z(); }, deco: (p, w) => p.line(0, 18, Math.min(w * 0.42, 90), 18), tb: (w, h) => ({ x: 8, y: 24, w: w - 16, h: h - 30 }) });
def('component', { cat: 'uml', name: 'Component', keys: 'module service part', w: 170, h: 80, body: (p, w, h) => p.rect(0, 0, w, h, 4), front: (w, h) => [new Pen().rect(-8, h * 0.28 - 6, 16, 12, 2).rect(-8, h * 0.64 - 6, 16, 12, 2)], tb: inset(14, 6, 8, 6) });
def('dot', { cat: 'uml', name: 'Start point', keys: 'initial state begin', w: 30, h: 30, outline: 'ellipse', defaults: { ink: true }, body: (p, w, h) => p.ellipse(w / 2, h / 2, w / 2, h / 2), tb: below(40, 26) });
def('target', { cat: 'uml', name: 'End point', keys: 'final state finish', w: 34, h: 34, outline: 'ellipse', body: (p, w, h) => p.ellipse(w / 2, h / 2, w / 2, h / 2), dots: (p, w, h) => p.ellipse(w / 2, h / 2, w * 0.3, h * 0.3), tb: below(40, 26) });
def('bar', { cat: 'uml', name: 'Fork / join', keys: 'parallel sync split', w: 160, h: 10, defaults: { ink: true }, body: (p, w, h) => p.rect(0, 0, w, h, 2), tb: (w, h) => ({ x: w + 6, y: -10, w: 120, h: h + 20 }), });

// Containers
def('frame', { cat: 'box', name: 'Frame', keys: 'container section area group zone', w: 420, h: 280, role: 'container', body: (p, w, h, n) => p.rect(0, 0, w, h, n.r ?? 10), tb: (w) => ({ x: 14, y: 8, w: Math.max(10, w - 28), h: 24 }), defaults: { align: 'left', valign: 'middle', bold: true } });
def('pool', { cat: 'box', name: 'Swimlanes', keys: 'lanes pool process roles departments cross-functional', w: 720, h: 390, role: 'container', body: (p, w, h) => p.rect(0, 0, w, h, 4), tb: (w) => ({ x: 12, y: 4, w: Math.max(10, w - 24), h: 26 }), defaults: { bold: true } });
def('groupbox', { cat: 'box', name: 'Group box', keys: 'dashed boundary zone network vpc subnet', w: 360, h: 240, role: 'container', defaults: { dash: 'dash', align: 'left', valign: 'middle' }, body: (p, w, h, n) => p.rect(0, 0, w, h, n.r ?? 8), tb: (w) => ({ x: 12, y: 6, w: Math.max(10, w - 24), h: 22 }) });

// Wireframes
def('browser', { cat: 'wire', name: 'Browser window', keys: 'website page web app screen desktop', w: 440, h: 300, role: 'container', body: (p, w, h) => p.rect(0, 0, w, h, 8), deco: (p, w) => { p.line(0, 30, w, 30); p.rect(64, 8, Math.max(20, w - 76), 14, 7); }, dots: (p) => { p.ellipse(16, 15, 4.5, 4.5).ellipse(30, 15, 4.5, 4.5).ellipse(44, 15, 4.5, 4.5); }, tb: (w) => ({ x: 74, y: 8, w: Math.max(10, w - 96), h: 14 }), defaults: { size: 10, align: 'left' } });
def('phone', { cat: 'wire', name: 'Phone', keys: 'mobile app screen smartphone', w: 210, h: 420, role: 'container', body: (p, w, h) => p.rect(0, 0, w, h, 28), deco: (p, w, h) => p.rect(10, 10, w - 20, h - 20, 20), dots: (p, w) => p.rect(w / 2 - 24, 16, 48, 10, 5), tb: (w) => ({ x: 20, y: 34, w: w - 40, h: 22 }), defaults: { size: 12 } });
def('button', { cat: 'wire', name: 'Button', keys: 'cta click submit action', w: 130, h: 42, body: (p, w, h, n) => p.rect(0, 0, w, h, n.r ?? 8), defaults: { tone: 'blue', strong: true, bold: true } });
def('field', { cat: 'wire', name: 'Text field', keys: 'input form textbox search', w: 230, h: 40, body: (p, w, h) => p.rect(0, 0, w, h, 6), tb: (w, h) => ({ x: 12, y: 4, w: w - 24, h: h - 8 }), defaults: { align: 'left', muted: true } });
def('select', { cat: 'wire', name: 'Dropdown', keys: 'select menu picker combo', w: 230, h: 40, body: (p, w, h) => p.rect(0, 0, w, h, 6), deco: (p, w, h) => p.M(w - 25, h / 2 - 3).L(w - 19, h / 2 + 3).L(w - 13, h / 2 - 3), tb: (w, h) => ({ x: 12, y: 4, w: w - 44, h: h - 8 }), defaults: { align: 'left' } });
def('checkbox', { cat: 'wire', name: 'Checkbox', keys: 'tick option check', w: 170, h: 28, fill: false, stroke: false, body: (p, w, h) => p.rect(0, 0, w, h), deco: (p, w, h) => { p.rect(1, h / 2 - 9, 18, 18, 4); p.M(5, h / 2).L(9, h / 2 + 4).L(15, h / 2 - 4); }, tb: (w, h) => ({ x: 28, y: 0, w: Math.max(4, w - 28), h }), defaults: { align: 'left' } });
def('switch', { cat: 'wire', name: 'Switch', keys: 'toggle on off', w: 170, h: 28, fill: false, stroke: false, body: (p, w, h) => p.rect(0, 0, w, h), deco: (p, w, h) => p.rect(1, h / 2 - 10, 36, 20, 10), dots: (p, w, h) => p.ellipse(27, h / 2, 6.5, 6.5), tb: (w, h) => ({ x: 46, y: 0, w: Math.max(4, w - 46), h }), defaults: { align: 'left' } });
def('slider', { cat: 'wire', name: 'Slider', keys: 'range volume', w: 200, h: 24, fill: false, stroke: false, body: (p, w, h) => p.rect(0, 0, w, h), deco: (p, w, h) => p.line(0, h / 2, w, h / 2), dots: (p, w, h) => p.ellipse(w * 0.6, h / 2, 8, 8), tb: null });
def('avatar', { cat: 'wire', name: 'Avatar', keys: 'profile picture user photo account', w: 56, h: 56, outline: 'ellipse', body: (p, w, h) => p.ellipse(w / 2, h / 2, w / 2, h / 2), deco: (p, w, h) => { p.ellipse(w / 2, h * 0.4, w * 0.16, h * 0.16); p.M(w * 0.24, h * 0.8).C(w * 0.3, h * 0.6, w * 0.7, h * 0.6, w * 0.76, h * 0.8); }, tb: below(40, 26) });
def('lines', { cat: 'wire', name: 'Text lines', keys: 'paragraph placeholder copy body text', w: 220, h: 56, fill: false, stroke: false, body: (p, w, h) => p.rect(0, 0, w, h), dots: (p, w, h) => { const n = Math.max(1, Math.floor((h + 8) / 16)); for (let i = 0; i < n; i++) p.rect(0, i * 16, i === n - 1 && n > 1 ? w * 0.6 : w, 8, 4); }, tb: null });
def('card', { cat: 'wire', name: 'Card', keys: 'panel tile box section', w: 240, h: 170, role: 'container', body: (p, w, h, n) => p.rect(0, 0, w, h, n.r ?? 12), tb: (w) => ({ x: 14, y: 10, w: Math.max(10, w - 28), h: 24 }), defaults: { shadow: true, align: 'left', bold: true } });
def('imgph', { cat: 'wire', name: 'Image placeholder', keys: 'picture photo media', w: 200, h: 130, body: (p, w, h) => p.rect(0, 0, w, h, 6), deco: (p, w, h) => p.line(0, 0, w, h).line(w, 0, 0, h), tb: null });

export const shapeOf = (n) => SHAPES[n?.shape] || SHAPES.rect;
export const roleOf = (n) => shapeOf(n).role;
export const isContainer = (n) => roleOf(n) === 'container';

/** Where a side's attachment point is, in the shape's own coordinates. t (0..1) slides it along the side. */
export function localPort(n, side, t = 0.5, x) {
  const s = shapeOf(n), w = n.w, h = n.h;
  if (t === 0.5 || t == null) { const P = s.ports?.(w, h, n, x); if (P?.[side]) return P[side]; t = 0.5; }
  // Round and pointed outlines: slide along the side and meet the outline itself.
  if (s.outline === 'ellipse' || s.outline === 'diamond') {
    const vert = side === 'n' || side === 's', u = (t - 0.5) * 2; // -1 .. 1 along the side
    const k = s.outline === 'ellipse' ? 1 - Math.sqrt(Math.max(0, 1 - u * u)) : Math.abs(u); // 0 at the tip, 1 at the far corner
    if (vert) { const px = w / 2 + u * w / 2, py = side === 'n' ? k * h / 2 : h - k * h / 2; return [px, py]; }
    const py = h / 2 + u * h / 2, px = side === 'w' ? k * w / 2 : w - k * w / 2; return [px, py];
  }
  if (side === 'n') return [w * t, 0]; if (side === 's') return [w * t, h];
  if (side === 'e') return [w, h * t]; return [0, h * t];
}

/** Where a straight line from the shape's center toward (px, py) leaves its outline (in page coordinates). */
export function boundaryPoint(n, px, py) {
  const cx = n.x + n.w / 2, cy = n.y + n.h / 2, dx = px - cx, dy = py - cy;
  if (!dx && !dy) return [cx, cy];
  const rx = n.w / 2, ry = n.h / 2, o = shapeOf(n).outline;
  let t;
  if (o === 'ellipse') t = 1 / Math.sqrt((dx * dx) / (rx * rx) + (dy * dy) / (ry * ry));
  else if (o === 'diamond') t = 1 / (Math.abs(dx) / rx + Math.abs(dy) / ry);
  else t = Math.min(dx ? rx / Math.abs(dx) : Infinity, dy ? ry / Math.abs(dy) : Infinity);
  return [cx + dx * t, cy + dy * t];
}

/* ---------------- The shape library (what the left panel shows) ----------------
   Each item: [shape, name, extra properties]. Icons (network and more) come from the icon set. */
export const LIBRARY = [
  { id: 'basic', title: 'Basic shapes', items: [['rect'], ['rounded'], ['ellipse', 'Circle', { w: 90, h: 90 }], ['ellipse'], ['diamond'], ['triangle'], ['hexagon'], ['parallelogram'], ['trapezoid'], ['pentagon'], ['octagon'], ['star'], ['cloud'], ['cylinder'], ['callout'], ['arrow'], ['arrow2'], ['chevron'], ['plus'], ['note'], ['sticky'], ['text', 'Text', { text: 'Text' }], ['image']] },
  { id: 'flow', title: 'Flowchart', items: [['terminator', 'Start / end', { text: 'Start' }], ['rect', 'Process', { r: 4 }], ['diamond', 'Decision'], ['parallelogram', 'Input / output'], ['predefined'], ['document'], ['multidoc'], ['manual'], ['hexagon', 'Preparation'], ['cylinder', 'Stored data'], ['delay'], ['display'], ['manualop'], ['connector'], ['offpage'], ['merge'], ['comment']] },
  { id: 'mind', title: 'Mind map and org chart', items: [['mind', 'Mind map', { mindmap: true }], ['person', 'Person', { text: 'Name\nJob title' }], ['person', 'Team', { text: 'Team name\n3 people', tone: 'teal' }]] },
  { id: 'net', title: 'Network and cloud', items: [['icon', 'Server', { icon: 'server', text: 'Server' }], ['icon', 'Database', { icon: 'database', text: 'Database' }], ['icon', 'Computer', { icon: 'monitor', text: 'Computer' }], ['icon', 'Laptop', { icon: 'laptop', text: 'Laptop' }], ['icon', 'Phone', { icon: 'smartphone', text: 'Phone' }], ['icon', 'Router', { icon: 'router', text: 'Router' }], ['icon', 'Switch', { icon: 'network', text: 'Switch' }], ['icon', 'Firewall', { icon: 'shield', text: 'Firewall' }], ['icon', 'Cloud', { icon: 'cloud', text: 'Cloud' }], ['icon', 'Internet', { icon: 'globe', text: 'Internet' }], ['icon', 'User', { icon: 'user', text: 'User' }], ['icon', 'Users', { icon: 'users', text: 'Users' }], ['icon', 'Printer', { icon: 'printer', text: 'Printer' }], ['icon', 'Storage', { icon: 'hard-drive', text: 'Storage' }], ['icon', 'Wi-Fi', { icon: 'wifi', text: 'Wi-Fi' }], ['icon', 'Load balancer', { icon: 'split', text: 'Load balancer' }], ['icon', 'Container', { icon: 'box', text: 'Container' }], ['icon', 'Function', { icon: 'zap', text: 'Function' }], ['icon', 'Queue', { icon: 'inbox', text: 'Queue' }], ['icon', 'Cache', { icon: 'memory-stick', text: 'Cache' }], ['icon', 'API', { icon: 'webhook', text: 'API' }], ['icon', 'Email', { icon: 'mail', text: 'Email' }], ['icon', 'Payments', { icon: 'credit-card', text: 'Payments' }], ['icon', 'AI model', { icon: 'bot', text: 'AI model' }], ['icon', 'Key', { icon: 'key-round', text: 'Keys' }], ['icon', 'Files', { icon: 'folder', text: 'Files' }], ['groupbox', 'Network zone', { text: 'Private network' }]] },
  { id: 'uml', title: 'UML', items: [['class', 'Class', { text: 'Customer\n---\n+ name: string\n+ email: string\n---\n+ placeOrder(): Order' }], ['class', 'Interface', { text: '«interface»\nPayment\n---\n+ pay(amount): bool' }], ['actor', 'Actor', { text: 'Customer' }], ['ellipse', 'Use case', { text: 'Place order', w: 150, h: 70 }], ['rounded', 'State', { r: 18, text: 'Waiting' }], ['dot'], ['target'], ['bar'], ['package', 'Package', { text: 'Billing' }], ['component', 'Component', { text: 'Payments service' }], ['note']] },
  { id: 'er', title: 'Database', items: [['entity', 'Table', { text: 'Customer\n---\nid: int PK\nname: text\nemail: text' }], ['entity', 'Linked table', { text: 'Order\n---\nid: int PK\ncustomer_id: int FK\ntotal: money', tone: 'purple' }], ['cylinder', 'Database', { text: 'Database' }]] },
  { id: 'box', title: 'Containers', items: [['frame', 'Frame', { text: 'Frame' }], ['pool', 'Swimlanes', { text: '', lanes: [{ name: 'Customer' }, { name: 'Sales' }, { name: 'Warehouse' }] }], ['pool', 'Columns', { text: '', dir: 'v', w: 660, h: 420, lanes: [{ name: 'To do' }, { name: 'Doing' }, { name: 'Done' }] }], ['groupbox', 'Group box', { text: 'Group' }]] },
  { id: 'wire', title: 'Wireframes', items: [['browser', 'Browser window', { text: 'example.com' }], ['phone', 'Phone', { text: '' }], ['button', 'Button', { text: 'Continue' }], ['field', 'Text field', { text: 'Email address' }], ['select', 'Dropdown', { text: 'Choose one' }], ['checkbox', 'Checkbox', { text: 'Remember me' }], ['switch', 'Switch', { text: 'Notifications' }], ['slider'], ['avatar'], ['lines'], ['imgph'], ['card', 'Card', { text: 'Card title' }], ['text', 'Heading', { text: 'Heading', size: 24, bold: true, w: 220, h: 40 }]] },
];
export function libraryItem([shape, name, extra = {}]) { const s = SHAPES[shape]; return { shape, name: name || s.name, extra, keys: (s.keys + ' ' + s.name + ' ' + (name || '')).toLowerCase() }; }

/** Sizes that make text fit for shapes whose size follows their text (mind map topics, plain text). */
export const AUTO_SIZE = new Set(['mind']);
