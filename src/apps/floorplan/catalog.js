// Enterprise Floor Plan: furniture and fixtures. Each item has a size in centimetres, a drawing seen from
// above for the plan, and a 3D model made of simple shapes. All drawings are original, in the plain style of
// building plans. In an item's own coordinates the back is up (−y) and the front faces down (+y); in 3D,
// x goes right, z comes to the front and y goes up from the floor. Pure module (no DOM, no three.js).

const r1 = (v) => Math.round(v * 10) / 10;
const R = (x, y, w, h, r = 0, c = 'o') => `<rect class="fp-${c}" x="${r1(x)}" y="${r1(y)}" width="${r1(Math.max(0.1, w))}" height="${r1(Math.max(0.1, h))}"${r ? ` rx="${r1(Math.min(r, w / 2, h / 2))}"` : ''}/>`;
const C = (x, y, r, c = 'o') => `<circle class="fp-${c}" cx="${r1(x)}" cy="${r1(y)}" r="${r1(Math.max(0.1, r))}"/>`;
const E = (x, y, rx, ry, c = 'o') => `<ellipse class="fp-${c}" cx="${r1(x)}" cy="${r1(y)}" rx="${r1(Math.max(0.1, rx))}" ry="${r1(Math.max(0.1, ry))}"/>`;
const L = (x1, y1, x2, y2, c = 'l') => `<line class="fp-${c}" x1="${r1(x1)}" y1="${r1(y1)}" x2="${r1(x2)}" y2="${r1(y2)}"/>`;
const P = (d, c = 'o') => `<path class="fp-${c}" d="${d}"/>`;
const pts = (a) => a.map((p) => `${r1(p[0])} ${r1(p[1])}`).join(' L ');

/* ------------------------------------------------------------- shared parts */
// A sofa seen from above: arms, back and seat cushions.
function sofaPlan(w, d, seats) {
  const arm = Math.min(20, w * 0.14), back = Math.min(22, d * 0.26);
  const n = seats || Math.max(1, Math.round((w - 2 * arm) / 62));
  let s = R(-w / 2, -d / 2, w, d, 8) + R(-w / 2, -d / 2, arm, d, 6, 's') + R(w / 2 - arm, -d / 2, arm, d, 6, 's') + R(-w / 2 + arm, -d / 2, w - 2 * arm, back, 4, 's');
  const cw = (w - 2 * arm) / n;
  for (let i = 0; i < n; i++) s += R(-w / 2 + arm + i * cw + 1.5, -d / 2 + back + 1.5, cw - 3, d - back - 5, 5, 't');
  return s;
}
function sofaModel(k, w, d, h, seats) {
  const arm = Math.min(20, w * 0.14), back = Math.min(22, d * 0.26), seatH = Math.min(44, h * 0.52), n = seats || Math.max(1, Math.round((w - 2 * arm) / 62));
  const out = [k.box(0, 6, 0, w - 4, seatH - 18, d - 4, 'main'), k.rbox(-w / 2 + arm / 2, 6, 0, arm, h * 0.72 - 6, d, 5, 'main'), k.rbox(w / 2 - arm / 2, 6, 0, arm, h * 0.72 - 6, d, 5, 'main'), k.rbox(0, 6, -d / 2 + back / 2, w - 2 * arm, h - 6, back, 6, 'main')];
  const cw = (w - 2 * arm) / n;
  for (let i = 0; i < n; i++) {
    const x = -w / 2 + arm + cw * (i + 0.5);
    out.push(k.rbox(x, seatH - 12, back / 2 + 1, cw - 2, 14, d - back - 4, 5, 'main2'));
    out.push(k.rbox(x, seatH, -d / 2 + back + 7, cw - 6, h - seatH - 4, 14, 6, 'main2'));
  }
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) out.push(k.cyl(x * (w / 2 - 8), 0, z * (d / 2 - 8), 2.5, 6, 'darkwood'));
  return out;
}
function bedPlan(w, d, pillows) {
  const head = Math.min(8, d * 0.05);
  let s = R(-w / 2, -d / 2, w, head, 2, 's') + R(-w / 2 + 1.5, -d / 2 + head, w - 3, d - head - 1.5, 5);
  const pw = (w - 12 - (pillows - 1) * 6) / pillows;
  for (let i = 0; i < pillows; i++) s += R(-w / 2 + 6 + i * (pw + 6), -d / 2 + head + 6, pw, Math.min(36, d * 0.16), 8, 's');
  const fold = -d / 2 + head + Math.min(36, d * 0.16) + 18;
  s += L(-w / 2 + 2, fold, w / 2 - 2, fold) + P(`M ${r1(w / 2 - 2)} ${r1(fold)} L ${r1(w / 2 - 2 - Math.min(40, w * 0.3))} ${r1(fold + Math.min(40, w * 0.3))} L ${r1(w / 2 - 2)} ${r1(fold + Math.min(40, w * 0.3))}`, 'l');
  return s;
}
function bedModel(k, w, d, h, pillows, headH = Math.max(h, 95)) {
  const head = Math.min(8, d * 0.05), base = 30, mat = 22;
  const out = [k.box(0, 0, head / 2, w, base, d - head, 'wood'), k.rbox(0, base, head / 2, w - 4, mat, d - head - 4, 5, 'offwhite'), k.box(0, 0, -d / 2 + head / 2, w, headH, head, 'main')];
  out.push(k.rbox(0, base + mat - 4, d * 0.12, w - 2, 7, d * 0.66, 3, 'main2'));
  const pw = (w - 12 - (pillows - 1) * 6) / pillows;
  for (let i = 0; i < pillows; i++) out.push(k.rbox(-w / 2 + 6 + pw / 2 + i * (pw + 6), base + mat - 2, -d / 2 + head + 6 + 17, pw, 12, 34, 6, 'white'));
  return out;
}
function chairPlan(w, d) { return R(-w / 2, -d / 2 + 6, w, d - 6, 5) + R(-w / 2 + 2, -d / 2, w - 4, 7, 3, 's'); }
function chairModel(k, w, d, h, mat = 'main') {
  const seat = 46; const out = [k.rbox(0, seat - 4, 3, w, 5, d - 6, 2, mat), k.rbox(0, seat, -d / 2 + 3, w - 2, h - seat, 4, 2, mat)];
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) out.push(k.box(x * (w / 2 - 3), 0, z * (d / 2 - 4) + 3, 3, seat - 4, 3, 'darkwood'));
  return out;
}
function tableModel(k, w, d, h, top = 'wood', legs = 'darkwood', round = false) {
  const out = round ? [k.cyl(0, h - 4, 0, w / 2, 4, top, { seg: 40 }), k.cyl(0, 0, 0, 5, h - 4, legs), k.cyl(0, 0, 0, Math.min(25, w / 4), 2, legs)] : [k.box(0, h - 4, 0, w, 4, d, top)];
  if (!round) for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) out.push(k.box(x * (w / 2 - 5), 0, z * (d / 2 - 5), 5, h - 4, 5, legs));
  return out;
}
function cabinetModel(k, w, d, h, { top = 'stone', body = 'white', handle = 'metal', doors = Math.max(1, Math.round(w / 50)) } = {}) {
  const out = [k.box(0, 10, 1, w - 1, h - 14, d - 3, body), k.box(0, 0, 2, w - 6, 10, d - 8, 'black'), k.box(0, h - 4, 0, w, 4, d, top)];
  for (let i = 0; i < doors; i++) { const x = -w / 2 + (w / doors) * (i + 0.5); out.push(k.box(x + (i % 2 ? -1 : 1) * (w / doors / 2 - 5), h - 20, d / 2 - 1, 1.5, 1.5, 1.5, handle)); out.push(k.box(x, 11, d / 2 - 1.2, w / doors - 1, h - 17, 0.6, body)); }
  return out;
}

/* ------------------------------------------------------------------ the list */
export const CATS = [
  { id: 'living', name: 'Living room', icon: 'sofa' },
  { id: 'bedroom', name: 'Bedroom', icon: 'bed-double' },
  { id: 'kitchen', name: 'Kitchen', icon: 'stove' },
  { id: 'dining', name: 'Dining', icon: 'utensils' },
  { id: 'bath', name: 'Bathroom and laundry', icon: 'bath' },
  { id: 'office', name: 'Office', icon: 'briefcase' },
  { id: 'structure', name: 'Stairs and building', icon: 'stairs' },
  { id: 'outdoor', name: 'Outdoor and garage', icon: 'trees' },
  { id: 'decor', name: 'Lights and decor', icon: 'lamp' },
];

/**
 * id → { name, cat, w, d, h, elev (height above the floor), wall (stands against a wall), color, imperial
 * ([w, d, h] in inches where sizes differ there), keywords, plan(w, d), model(k, w, d, h) }
 */
export const ITEMS = {
  /* ---------- living room ---------- */
  sofa: { name: 'Sofa', cat: 'living', w: 210, d: 92, h: 85, wall: true, color: '#7d8796', keywords: 'couch settee three seater', plan: (w, d) => sofaPlan(w, d), model: (k, w, d, h) => sofaModel(k, w, d, h) },
  loveseat: { name: 'Two-seat sofa', cat: 'living', w: 150, d: 88, h: 85, wall: true, color: '#8b7d6b', keywords: 'loveseat couch small sofa', plan: (w, d) => sofaPlan(w, d, 2), model: (k, w, d, h) => sofaModel(k, w, d, h, 2) },
  'sofa-corner': {
    name: 'Corner sofa', cat: 'living', w: 260, d: 200, h: 85, wall: true, color: '#6f7a86', keywords: 'sectional l-shaped couch chaise',
    plan: (w, d) => { const s = 92; return P(`M ${-w / 2} ${-d / 2} L ${w / 2} ${-d / 2} L ${w / 2} ${d / 2} L ${w / 2 - s} ${d / 2} L ${w / 2 - s} ${-d / 2 + s} L ${-w / 2} ${-d / 2 + s} Z`) + R(-w / 2, -d / 2, w, 22, 4, 's') + R(w / 2 - 22, -d / 2, 22, d, 4, 's') + R(-w / 2, -d / 2, 18, s, 5, 's') + L(-w / 2 + 18 + (w - 18 - s) / 2, -d / 2 + 24, -w / 2 + 18 + (w - 18 - s) / 2, -d / 2 + s - 4) + L(w / 2 - s, -d / 2 + s, w / 2 - 22, -d / 2 + s) + L(w / 2 - s + 2, d / 2 - 4, w / 2 - 24, d / 2 - 4); },
    model: (k, w, d, h) => { const s = 92; return [k.box(-s / 2 + 1, 0, -d / 2 + s / 2, w - s, 42, s, 'main'), k.box(w / 2 - s / 2, 0, 0, s, 42, d, 'main'), k.rbox(0, 0, -d / 2 + 11, w, h, 22, 6, 'main'), k.rbox(w / 2 - 11, 0, 0, 22, h, d, 6, 'main'), k.rbox(-w / 2 + 9, 0, -d / 2 + s / 2, 18, h * 0.7, s, 5, 'main'), k.rbox(-s / 2, 40, -d / 2 + s / 2 + 8, w - s - 30, 12, s - 26, 5, 'main2'), k.rbox(w / 2 - s / 2 - 8, 40, s / 2 - 6, s - 26, 12, d - s - 4, 5, 'main2')]; },
  },
  armchair: { name: 'Armchair', cat: 'living', w: 85, d: 85, h: 85, color: '#a4785a', keywords: 'chair lounge chair accent chair', plan: (w, d) => sofaPlan(w, d, 1), model: (k, w, d, h) => sofaModel(k, w, d, h, 1) },
  'coffee-table': { name: 'Coffee table', cat: 'living', w: 110, d: 60, h: 42, color: '#a9825a', keywords: 'low table center table', plan: (w, d) => R(-w / 2, -d / 2, w, d, 4) + R(-w / 2 + 5, -d / 2 + 5, w - 10, d - 10, 2, 't'), model: (k, w, d, h) => tableModel(k, w, d, h, 'main', 'darkwood') },
  'side-table': { name: 'Side table', cat: 'living', w: 50, d: 50, h: 55, color: '#a9825a', keywords: 'end table round table lamp table', plan: (w, d) => E(0, 0, w / 2, d / 2) + E(0, 0, w / 2 - 4, d / 2 - 4, 't'), model: (k, w, d, h) => tableModel(k, w, d, h, 'main', 'darkwood', true) },
  'tv-stand': {
    name: 'TV and stand', cat: 'living', w: 180, d: 45, h: 50, wall: true, color: '#3a3f47', keywords: 'television tv unit media console entertainment',
    plan: (w, d) => R(-w / 2, -d / 2, w, d, 2) + R(-w * 0.4, -d / 2 + 6, w * 0.8, 5, 1, 'f') + L(-w / 2 + 3, d / 2 - 3, w / 2 - 3, d / 2 - 3),
    model: (k, w, d, h) => [...cabinetModel(k, w, d, h, { top: 'main', body: 'main', doors: 3 }), k.box(0, h + 5, -d / 2 + 10, w * 0.8, w * 0.8 * 0.56, 3, 'screen'), k.box(0, h, -d / 2 + 10, 20, 6, 12, 'black')],
  },
  bookshelf: {
    name: 'Bookshelf', cat: 'living', w: 90, d: 35, h: 200, wall: true, color: '#c9b08b', keywords: 'bookcase shelves shelving library',
    plan: (w, d) => { let s = R(-w / 2, -d / 2, w, d, 1); const n = Math.max(1, Math.round(w / 40)); for (let i = 1; i < n; i++) s += L(-w / 2 + (w / n) * i, -d / 2, -w / 2 + (w / n) * i, d / 2); return s + L(-w / 2 + 2, d / 2 - 3, w / 2 - 2, d / 2 - 3); },
    model: (k, w, d, h) => { const out = [k.box(-w / 2 + 1, 0, 0, 2, h, d, 'main'), k.box(w / 2 - 1, 0, 0, 2, h, d, 'main'), k.box(0, 0, -d / 2 + 0.5, w, h, 1, 'main')]; const n = Math.max(3, Math.round(h / 38)); const colors = ['#8c3b2f', '#2f5d8c', '#d9a441', '#3b7a57', '#6b4c8a', '#c0c0b8']; for (let i = 0; i <= n; i++) { const y = (h - 2) * (i / n); out.push(k.box(0, y, 0, w - 4, 2, d, 'main')); if (i < n) for (let j = 0, x = -w / 2 + 4; x < w / 2 - 8 && j < 40; j++) { const bw = 3 + ((i * 7 + j * 3) % 4); const bh = Math.min((h - 2) / n - 6, 18 + ((i + j * 5) % 9)); out.push(k.box(x + bw / 2, y + 2, 1, bw, bh, d * 0.7, colors[(i + j) % colors.length])); x += bw + 0.6; } } return out; },
  },
  rug: { name: 'Rug', cat: 'living', w: 200, d: 140, h: 1, color: '#b9a48c', keywords: 'carpet mat area rug', below: true, plan: (w, d) => R(-w / 2, -d / 2, w, d, 2, 'rg') + R(-w / 2 + 8, -d / 2 + 8, w - 16, d - 16, 1, 'rd'), model: (k, w, d) => [k.box(0, 0, 0, w, 1, d, 'main')] },
  'floor-lamp': { name: 'Floor lamp', cat: 'living', w: 40, d: 40, h: 160, color: '#e8dcc0', keywords: 'standing lamp light', plan: (w, d) => C(0, 0, Math.min(w, d) / 2, 't') + C(0, 0, Math.min(w, d) / 6, 'f') + L(-w / 3, 0, w / 3, 0) + L(0, -d / 3, 0, d / 3), model: (k, w, d, h) => [k.cyl(0, 0, 0, w / 2 - 6, 2, 'black'), k.cyl(0, 2, 0, 1.2, h - 30, 'black'), k.cyl(0, h - 32, 0, w / 2, 30, 'lampshade', { rt: w / 3 }), k.light(0, h - 22, 0, 0.55)] },
  plant: { name: 'Plant', cat: 'living', w: 50, d: 50, h: 110, color: '#4f8a4b', keywords: 'pot plant greenery houseplant ficus', plan: (w) => { let s = C(0, 0, w / 2, 'g'); for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; s += E(Math.cos(a) * w * 0.22, Math.sin(a) * w * 0.22, w * 0.18, w * 0.09, 'l').replace('<ellipse', `<ellipse transform="rotate(${r1((a * 180) / Math.PI)} ${r1(Math.cos(a) * w * 0.22)} ${r1(Math.sin(a) * w * 0.22)})"`); } return s + C(0, 0, w * 0.12, 't'); }, model: (k, w, d, h) => [k.cyl(0, 0, 0, w * 0.32, h * 0.3, 'pot', { rt: w * 0.38 }), k.sphere(0, h * 0.62, 0, w * 0.5, 'main', { sy: 1.2 }), k.sphere(w * 0.12, h * 0.85, -w * 0.08, w * 0.34, 'main'), k.sphere(-w * 0.15, h * 0.5, w * 0.1, w * 0.3, 'main')] },
  piano: { name: 'Piano', cat: 'living', w: 150, d: 60, h: 125, wall: true, color: '#1d1d1f', keywords: 'upright piano music keyboard', plan: (w, d) => { let s = R(-w / 2, -d / 2, w, d, 2) + R(-w / 2 + 6, d / 2 - 20, w - 12, 14, 1, 't'); for (let x = -w / 2 + 6 + 2.3; x < w / 2 - 6; x += 2.3) s += L(x, d / 2 - 20, x, d / 2 - 6); return s; }, model: (k, w, d, h) => [k.box(0, 0, -d / 2 + 18, w, h, 36, 'main'), k.box(0, 70, 4, w - 12, 5, 26, 'main'), k.box(0, 75, 6, w - 16, 2, 16, 'white'), k.box(-w / 2 + 4, 0, 6, 6, 75, 24, 'main'), k.box(w / 2 - 4, 0, 6, 6, 75, 24, 'main')] },
  fireplace: { name: 'Fireplace', cat: 'living', w: 120, d: 40, h: 110, wall: true, color: '#d6d0c4', keywords: 'hearth stove chimney', plan: (w, d) => R(-w / 2, -d / 2, w, d, 1) + P(`M ${-w * 0.3} ${d / 2} L ${-w * 0.22} ${-d / 2 + 8} L ${w * 0.22} ${-d / 2 + 8} L ${w * 0.3} ${d / 2}`, 'f'), model: (k, w, d, h) => [k.box(-w / 2 + w * 0.12, 0, 0, w * 0.24, h, d, 'main'), k.box(w / 2 - w * 0.12, 0, 0, w * 0.24, h, d, 'main'), k.box(0, h * 0.62, 0, w * 0.52, h * 0.38, d, 'main'), k.box(0, 0, -2, w * 0.52, h * 0.62, d - 4, 'black'), k.box(0, h, 2, w + 10, 5, d + 6, 'main'), k.light(0, 18, 0, 0.35, '#ff9a3c')] },

  /* ---------- bedroom ---------- */
  'bed-double': { name: 'Double bed', cat: 'bedroom', w: 160, d: 205, h: 100, wall: true, color: '#8fa3b8', imperial: [60, 80, 40], keywords: 'queen bed double bed', plan: (w, d) => bedPlan(w, d, 2), model: (k, w, d, h) => bedModel(k, w, d, h, 2) },
  'bed-king': { name: 'King bed', cat: 'bedroom', w: 180, d: 205, h: 105, wall: true, color: '#b0a08a', imperial: [76, 80, 42], keywords: 'king size bed large bed', plan: (w, d) => bedPlan(w, d, 2), model: (k, w, d, h) => bedModel(k, w, d, h, 2) },
  'bed-single': { name: 'Single bed', cat: 'bedroom', w: 90, d: 200, h: 90, wall: true, color: '#9db58c', imperial: [39, 75, 36], keywords: 'twin bed single kids bed', plan: (w, d) => bedPlan(w, d, 1), model: (k, w, d, h) => bedModel(k, w, d, h, 1) },
  'bunk-bed': { name: 'Bunk bed', cat: 'bedroom', w: 95, d: 205, h: 165, wall: true, color: '#c7a36b', keywords: 'bunk beds kids double decker', plan: (w, d) => bedPlan(w, d, 1) + L(-w / 2, -d / 2, w / 2, d / 2, 'l') + L(w / 2, -d / 2, -w / 2, d / 2, 'l'), model: (k, w, d, h) => [...bedModel(k, w, d, 60, 1, 60), ...bedModel(k, w, d, 60, 1, 40).map((m) => k.lift(m, 95)), ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, z]) => k.box(x * (w / 2 - 3), 0, z * (d / 2 - 3), 5, h, 5, 'wood')), k.box(0, 125, d / 2 - 2, w, 14, 3, 'wood')] },
  crib: { name: 'Baby crib', cat: 'bedroom', w: 70, d: 130, h: 95, wall: true, color: '#f2eee6', keywords: 'cot baby bed nursery', plan: (w, d) => { let s = R(-w / 2, -d / 2, w, d, 3) + R(-w / 2 + 5, -d / 2 + 5, w - 10, d - 10, 4, 's'); for (let y = -d / 2 + 10; y < d / 2 - 6; y += 8) s += L(-w / 2, y, -w / 2 + 4, y) + L(w / 2 - 4, y, w / 2, y); return s; }, model: (k, w, d, h) => { const out = [k.box(0, 25, 0, w - 4, 14, d - 4, 'offwhite'), k.box(0, 20, 0, w, 5, d, 'main')]; for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) out.push(k.box(x * (w / 2 - 2), 0, z * (d / 2 - 2), 4, h, 4, 'main')); for (let z = -d / 2 + 8; z < d / 2 - 4; z += 9) { out.push(k.box(-w / 2 + 2, 25, z, 2, h - 30, 2, 'main')); out.push(k.box(w / 2 - 2, 25, z, 2, h - 30, 2, 'main')); } out.push(k.box(-w / 2 + 2, h - 5, 0, 3, 3, d, 'main'), k.box(w / 2 - 2, h - 5, 0, 3, 3, d, 'main')); return out; } },
  nightstand: { name: 'Bedside table', cat: 'bedroom', w: 45, d: 40, h: 55, wall: true, color: '#b08a62', keywords: 'nightstand night table bedside cabinet', plan: (w, d) => R(-w / 2, -d / 2, w, d, 2) + C(0, -2, Math.min(w, d) * 0.22, 't') + L(-w / 2 + 3, d / 2 - 3, w / 2 - 3, d / 2 - 3), model: (k, w, d, h) => [...cabinetModel(k, w, d, h, { top: 'main', body: 'main', doors: 1 }), k.cyl(0, h, -2, 6, 3, 'black'), k.cyl(0, h + 3, -2, 1, 22, 'black'), k.cyl(0, h + 20, -2, 11, 16, 'lampshade', { rt: 7 }), k.light(0, h + 28, -2, 0.25)] },
  wardrobe: { name: 'Wardrobe', cat: 'bedroom', w: 120, d: 60, h: 210, wall: true, color: '#e6e1d8', keywords: 'closet armoire clothes cupboard', plan: (w, d) => R(-w / 2, -d / 2, w, d, 1) + L(-w / 2 + 2, d / 2 - 3, w / 2 - 2, d / 2 - 3) + L(-w / 2 + 6, 0, w / 2 - 6, 0, 'rd') + L(0, d / 2 - 3, 0, d / 2), model: (k, w, d, h) => cabinetModel(k, w, d, h, { top: 'main', body: 'main', doors: Math.max(2, Math.round(w / 55)) }) },
  dresser: { name: 'Chest of drawers', cat: 'bedroom', w: 100, d: 48, h: 85, wall: true, color: '#c4a27a', keywords: 'dresser drawers commode', plan: (w, d) => R(-w / 2, -d / 2, w, d, 1) + L(-w / 2 + 2, d / 2 - 3, w / 2 - 2, d / 2 - 3), model: (k, w, d, h) => { const out = [k.box(0, 0, 0, w, h, d - 2, 'main')]; const n = 4; for (let i = 0; i < n; i++) { const y = 6 + ((h - 10) / n) * i; out.push(k.box(0, y + 1, d / 2 - 1, w - 4, (h - 10) / n - 2, 1, 'main2'), k.box(0, y + (h - 10) / n / 2, d / 2 + 0.5, 14, 1.5, 1.5, 'metal')); } return out; } },
  vanity: { name: 'Dressing table', cat: 'bedroom', w: 100, d: 45, h: 76, wall: true, color: '#efe9e1', keywords: 'makeup table mirror dresser', plan: (w, d) => R(-w / 2, -d / 2, w, d, 2) + R(-w * 0.25, -d / 2, w * 0.5, 3, 1, 'f'), model: (k, w, d, h) => [...tableModel(k, w, d, h, 'main', 'main'), k.box(0, h, -d / 2 + 2, w * 0.5, 60, 2, 'mirror')] },

  /* ---------- kitchen ---------- */
  counter: { name: 'Kitchen counter', cat: 'kitchen', w: 240, d: 62, h: 90, wall: true, color: '#f4f2ee', keywords: 'worktop cabinets base units kitchen cabinets', plan: (w, d) => { let s = R(-w / 2, -d / 2, w, d, 0); const n = Math.max(1, Math.round(w / 60)); for (let i = 1; i < n; i++) s += L(-w / 2 + (w / n) * i, d / 2 - 4, -w / 2 + (w / n) * i, d / 2); return s + L(-w / 2, d / 2 - 4, w / 2, d / 2 - 4); }, model: (k, w, d, h) => cabinetModel(k, w, d, h, { body: 'main' }) },
  'counter-corner': { name: 'Corner counter', cat: 'kitchen', w: 100, d: 100, h: 90, wall: true, color: '#f4f2ee', keywords: 'kitchen corner unit l-shaped', plan: (w, d) => P(`M ${-w / 2} ${-d / 2} L ${w / 2} ${-d / 2} L ${w / 2} ${d / 2} L ${w / 2 - 62} ${d / 2} L ${w / 2 - 62} ${-d / 2 + 62} L ${-w / 2} ${-d / 2 + 62} Z`), model: (k, w, d, h) => [...cabinetModel(k, w - 62, 62, h, { body: 'main', doors: 1 }).map((m) => k.shift(m, -31, -d / 2 + 31)), ...cabinetModel(k, 62, d, h, { body: 'main', doors: 1 }).map((m) => k.shift(m, w / 2 - 31, 0))] },
  sink: { name: 'Kitchen sink', cat: 'kitchen', w: 80, d: 62, h: 90, wall: true, color: '#f4f2ee', keywords: 'sink unit basin tap faucet', plan: (w, d) => R(-w / 2, -d / 2, w, d, 0) + R(-w / 2 + 8, -d / 2 + 12, w - 16, d - 22, 5, 't') + C(0, -d / 2 + 6, 2.5, 'f') + L(-w / 2, d / 2 - 4, w / 2, d / 2 - 4), model: (k, w, d, h) => [...cabinetModel(k, w, d, h, { body: 'main' }), k.box(0, h - 1, 3, w - 18, 1.5, d - 24, 'metal'), k.cyl(0, h, -d / 2 + 6, 2, 28, 'chrome'), k.box(0, h + 26, -d / 2 + 13, 3, 3, 16, 'chrome')] },
  stove: { name: 'Cooker', cat: 'kitchen', w: 60, d: 62, h: 90, wall: true, color: '#d9dadc', keywords: 'stove range oven hob cooktop', plan: (w, d) => R(-w / 2, -d / 2, w, d, 1) + C(-w / 4, -d / 4, w * 0.15, 't') + C(w / 4, -d / 4, w * 0.11, 't') + C(-w / 4, d / 6, w * 0.11, 't') + C(w / 4, d / 6, w * 0.15, 't') + L(-w / 2, d / 2 - 5, w / 2, d / 2 - 5), model: (k, w, d, h) => [k.box(0, 0, 0, w, h - 2, d - 2, 'main'), k.box(0, h - 2, 0, w, 2, d, 'black'), k.box(0, 15, d / 2 - 1, w - 8, 45, 1, 'glass'), k.box(0, 65, d / 2, w - 10, 1.5, 1.5, 'metal'), ...[[-1, -1, 9], [1, -1, 7], [-1, 1, 7], [1, 1, 9]].map(([x, z, r]) => k.cyl(x * w / 4, h, z * d / 5, r, 0.6, 'metal'))] },
  fridge: { name: 'Fridge', cat: 'kitchen', w: 70, d: 70, h: 185, wall: true, color: '#e3e5e8', keywords: 'refrigerator freezer fridge freezer', plan: (w, d) => R(-w / 2, -d / 2, w, d, 2) + R(-w / 2 + 4, -d / 2 + 4, w - 8, d - 12, 2, 't') + L(-w / 2 + 3, d / 2 - 3, w / 2 - 3, d / 2 - 3) + L(w / 2 - 10, d / 2 - 3, w / 2 - 10, d / 2), model: (k, w, d, h) => [k.rbox(0, 0, 0, w, h, d, 3, 'main'), k.box(0, h * 0.62, d / 2, w - 2, 0.8, 0.8, 'black'), k.box(w / 2 - 8, h * 0.68, d / 2 + 1.5, 2, 30, 2, 'metal'), k.box(w / 2 - 8, h * 0.42, d / 2 + 1.5, 2, 30, 2, 'metal')] },
  dishwasher: { name: 'Dishwasher', cat: 'kitchen', w: 60, d: 62, h: 85, wall: true, color: '#d9dadc', keywords: 'dish washer', plan: (w, d) => R(-w / 2, -d / 2, w, d, 1) + R(-w / 2 + 6, -d / 2 + 6, w - 12, d - 16, 2, 't') + L(-w / 2 + 10, -d / 2 + 10, w / 2 - 10, d / 2 - 14, 'rd') + L(w / 2 - 10, -d / 2 + 10, -w / 2 + 10, d / 2 - 14, 'rd'), model: (k, w, d, h) => [k.box(0, 0, 0, w, h, d - 2, 'main'), k.box(0, h - 8, d / 2 - 1, w - 2, 6, 1, 'black'), k.box(0, h - 14, d / 2, 30, 1.5, 1.5, 'metal')] },
  'wall-cabinet': { name: 'Wall cupboard', cat: 'kitchen', w: 80, d: 35, h: 70, elev: 145, wall: true, above: true, color: '#f4f2ee', keywords: 'upper cabinet kitchen wall unit', plan: (w, d) => R(-w / 2, -d / 2, w, d, 0, 'd') + L(-w / 2, -d / 2, w / 2, d / 2, 'rd') + L(w / 2, -d / 2, -w / 2, d / 2, 'rd'), model: (k, w, d, h) => { const out = [k.box(0, 0, 0, w, h, d - 2, 'main')]; const n = Math.max(1, Math.round(w / 45)); for (let i = 0; i < n; i++) { const x = -w / 2 + (w / n) * (i + 0.5); out.push(k.box(x, 1, d / 2 - 1, w / n - 1, h - 2, 1, 'main'), k.box(x + (i % 2 ? -1 : 1) * (w / n / 2 - 5), 6, d / 2 + 0.5, 1.5, 10, 1.5, 'metal')); } return out; } },
  'range-hood': { name: 'Cooker hood', cat: 'kitchen', w: 60, d: 50, h: 80, elev: 150, wall: true, above: true, color: '#c9cbcf', keywords: 'extractor hood vent', plan: (w, d) => R(-w / 2, -d / 2, w, d, 0, 'd') + R(-w * 0.18, -d / 2, w * 0.36, d * 0.45, 0, 'd'), model: (k, w, d, h) => [k.box(0, 0, 0, w, 12, d, 'main'), k.box(0, 12, -d / 2 + d * 0.22, w * 0.36, h - 12, d * 0.44, 'main')] },
  island: { name: 'Kitchen island', cat: 'kitchen', w: 180, d: 90, h: 90, color: '#f4f2ee', keywords: 'kitchen island breakfast bar', plan: (w, d) => R(-w / 2, -d / 2, w, d, 2) + R(-w / 2 + 3, -d / 2 + 3, w - 6, d - 6 - 25, 1, 't') + L(-w / 2, d / 2 - 25, w / 2, d / 2 - 25, 'rd'), model: (k, w, d, h) => [k.box(0, 0, -12.5, w - 4, h - 4, d - 25, 'main'), k.box(0, h - 4, 0, w, 4, d, 'stone')] },
  microwave: { name: 'Microwave', cat: 'kitchen', w: 50, d: 38, h: 30, elev: 90, wall: true, color: '#2f3237', keywords: 'microwave oven', plan: (w, d) => R(-w / 2, -d / 2, w, d, 2) + R(-w / 2 + 4, d / 2 - 6, w * 0.62, 3, 1, 'f'), model: (k, w, d, h) => [k.rbox(0, 0, 0, w, h, d, 2, 'main'), k.box(-w * 0.12, 4, d / 2, w * 0.62, h - 8, 0.6, 'glass')] },

  /* ---------- dining ---------- */
  'dining-table': { name: 'Dining table', cat: 'dining', w: 160, d: 90, h: 75, color: '#a9825a', keywords: 'table kitchen table rectangular table', plan: (w, d) => R(-w / 2, -d / 2, w, d, 3) + R(-w / 2 + 4, -d / 2 + 4, w - 8, d - 8, 2, 't'), model: (k, w, d, h) => tableModel(k, w, d, h, 'main') },
  'table-round': { name: 'Round table', cat: 'dining', w: 110, d: 110, h: 75, color: '#a9825a', keywords: 'round dining table circular table', plan: (w, d) => E(0, 0, w / 2, d / 2) + E(0, 0, w / 2 - 4, d / 2 - 4, 't'), model: (k, w, d, h) => tableModel(k, w, d, h, 'main', 'darkwood', true) },
  'dining-set-4': {
    name: 'Table with 4 chairs', cat: 'dining', w: 140, d: 180, h: 90, color: '#a9825a', keywords: 'dining set table chairs four',
    plan: (w, d) => { const tw = w, td = d - 100; let s = ''; for (const sx of [-1, 1]) for (const sy of [-1, 1]) s += `<g transform="translate(${r1(sx * tw / 4)} ${r1(sy * (td / 2 + 26))}) rotate(${sy > 0 ? 180 : 0})">${chairPlan(44, 48)}</g>`; return s + R(-tw / 2, -td / 2, tw, td, 3) + R(-tw / 2 + 4, -td / 2 + 4, tw - 8, td - 8, 2, 't'); },
    model: (k, w, d, h) => { const td = d - 100; const out = tableModel(k, w, td, 75, 'main'); for (const sx of [-1, 1]) for (const sy of [-1, 1]) out.push(...chairModel(k, 44, 48, 90, 'wood').map((m) => k.place(m, sx * w / 4, sy * (td / 2 + 26), sy > 0 ? 180 : 0))); return out; },
  },
  'dining-set-6': {
    name: 'Table with 6 chairs', cat: 'dining', w: 200, d: 190, h: 90, color: '#7a5a3c', keywords: 'dining set table chairs six',
    plan: (w, d) => { const tw = w, td = d - 100; let s = ''; for (const sx of [-1, 0, 1]) for (const sy of [-1, 1]) s += `<g transform="translate(${r1(sx * tw / 3)} ${r1(sy * (td / 2 + 26))}) rotate(${sy > 0 ? 180 : 0})">${chairPlan(44, 48)}</g>`; return s + R(-tw / 2, -td / 2, tw, td, 3) + R(-tw / 2 + 4, -td / 2 + 4, tw - 8, td - 8, 2, 't'); },
    model: (k, w, d, h) => { const td = d - 100; const out = tableModel(k, w, td, 75, 'main'); for (const sx of [-1, 0, 1]) for (const sy of [-1, 1]) out.push(...chairModel(k, 44, 48, 90, 'wood').map((m) => k.place(m, sx * w / 3, sy * (td / 2 + 26), sy > 0 ? 180 : 0))); return out; },
  },
  chair: { name: 'Chair', cat: 'dining', w: 45, d: 50, h: 90, color: '#a9825a', keywords: 'dining chair seat', plan: (w, d) => chairPlan(w, d), model: (k, w, d, h) => chairModel(k, w, d, h) },
  'bar-stool': { name: 'Bar stool', cat: 'dining', w: 40, d: 40, h: 75, color: '#3a3f47', keywords: 'stool counter stool high chair', plan: (w) => C(0, 0, w / 2) + C(0, 0, w / 2 - 6, 't'), model: (k, w, d, h) => [k.cyl(0, h - 6, 0, w / 2, 6, 'main'), k.cyl(0, 0, 0, 2.5, h - 6, 'chrome'), k.cyl(0, 0, 0, w / 2 - 4, 2, 'chrome'), k.cyl(0, 28, 0, w / 2 - 8, 1.5, 'chrome')] },
  sideboard: { name: 'Sideboard', cat: 'dining', w: 160, d: 45, h: 80, wall: true, color: '#7a5a3c', keywords: 'buffet credenza cabinet', plan: (w, d) => R(-w / 2, -d / 2, w, d, 1) + L(-w / 2 + 2, d / 2 - 3, w / 2 - 2, d / 2 - 3), model: (k, w, d, h) => cabinetModel(k, w, d, h, { top: 'main', body: 'main', doors: 4 }) },

  /* ---------- bathroom and laundry ---------- */
  toilet: { name: 'Toilet', cat: 'bath', w: 40, d: 68, h: 78, wall: true, color: '#fbfbfb', keywords: 'wc lavatory loo commode', plan: (w, d) => R(-w / 2, -d / 2, w, d * 0.27, 3) + E(0, -d / 2 + d * 0.27 + d * 0.33, w * 0.45, d * 0.36) + E(0, -d / 2 + d * 0.27 + d * 0.33, w * 0.3, d * 0.24, 't'), model: (k, w, d, h) => [k.rbox(0, 40, -d / 2 + d * 0.14, w, h - 40, d * 0.27, 3, 'ceramic'), k.cyl(0, 0, d * 0.1, w * 0.3, 40, 'ceramic', { rt: w * 0.42 }), k.cyl(0, 38, d * 0.1, w * 0.46, 4, 'ceramic')].map((m, i) => (i ? k.scaleZ(m, 1.25) : m)) },
  basin: { name: 'Washbasin', cat: 'bath', w: 80, d: 50, h: 85, wall: true, color: '#fbfbfb', keywords: 'sink vanity bathroom sink wash basin', plan: (w, d) => R(-w / 2, -d / 2, w, d, 3) + E(0, 2, w * 0.32, d * 0.3, 't') + C(0, -d / 2 + 6, 2, 'f'), model: (k, w, d, h) => [...cabinetModel(k, w, d, h - 4, { top: 'ceramic', body: 'wood', doors: 2 }), k.box(0, h - 4, 0, w, 4, d, 'ceramic'), k.cyl(0, h, -d / 2 + 6, 1.8, 18, 'chrome'), k.box(0, h + 16, -d / 2 + 11, 2.5, 2.5, 12, 'chrome'), k.box(0, h + 20, -d / 2 + 1, Math.min(w, 70), 70, 2, 'mirror')] },
  bathtub: { name: 'Bathtub', cat: 'bath', w: 170, d: 75, h: 58, wall: true, color: '#fbfbfb', keywords: 'bath tub', plan: (w, d) => R(-w / 2, -d / 2, w, d, 4) + R(-w / 2 + 8, -d / 2 + 8, w - 16, d - 16, Math.min(28, d / 2 - 8), 't') + C(w / 2 - 22, 0, 3, 'f'), model: (k, w, d, h) => [k.rbox(0, 0, 0, w, h, d, 4, 'ceramic'), k.rbox(0, h - 18, 0, w - 16, 18.5, d - 16, 10, 'water'), k.cyl(w / 2 - 6, h, -d / 2 + 4, 1.8, 18, 'chrome')] },
  shower: { name: 'Shower', cat: 'bath', w: 90, d: 90, h: 205, color: '#dfe9ef', keywords: 'shower cabin shower tray enclosure', plan: (w, d) => R(-w / 2, -d / 2, w, d, 1) + L(-w / 2, -d / 2, w / 2, d / 2) + L(w / 2, -d / 2, -w / 2, d / 2) + C(0, 0, 3, 'f'), model: (k, w, d, h) => [k.box(0, 0, 0, w, 5, d, 'ceramic'), k.box(-w / 2 + 0.5, 5, 0, 1, h - 5, d, 'glass'), k.box(0, 5, d / 2 - 0.5, w, h - 5, 1, 'glass'), k.cyl(w / 2 - 8, 5, -d / 2 + 8, 1.2, h - 20, 'chrome'), k.cyl(w / 2 - 8, h - 18, -d / 2 + 8, 8, 2, 'chrome')] },
  washer: { name: 'Washing machine', cat: 'bath', w: 60, d: 60, h: 85, wall: true, color: '#f1f2f4', keywords: 'washer laundry washing machine', plan: (w, d) => R(-w / 2, -d / 2, w, d, 2) + C(0, 3, Math.min(w, d) * 0.32, 't') + L(-w / 2 + 3, -d / 2 + 8, w / 2 - 3, -d / 2 + 8), model: (k, w, d, h) => [k.rbox(0, 0, 0, w, h, d, 3, 'main'), k.cyl(0, h * 0.44, d / 2, w * 0.3, 1.5, 'glass', { axis: 'z' }), k.box(0, h - 12, d / 2, w - 6, 8, 0.6, 'black')] },
  dryer: { name: 'Tumble dryer', cat: 'bath', w: 60, d: 60, h: 85, wall: true, color: '#f1f2f4', keywords: 'dryer laundry', plan: (w, d) => R(-w / 2, -d / 2, w, d, 2) + C(0, 3, Math.min(w, d) * 0.28, 't') + C(0, 3, Math.min(w, d) * 0.12, 't'), model: (k, w, d, h) => [k.rbox(0, 0, 0, w, h, d, 3, 'main'), k.cyl(0, h * 0.44, d / 2, w * 0.28, 1.5, 'glass', { axis: 'z' })] },
  'towel-rail': { name: 'Towel radiator', cat: 'bath', w: 50, d: 10, h: 120, elev: 20, wall: true, color: '#f4f4f4', keywords: 'towel warmer heated rail', plan: (w, d) => R(-w / 2, -d / 2, w, d, 1, 'd'), model: (k, w, d, h) => { const out = [k.box(-w / 2 + 1.5, 0, 0, 3, h, 3, 'main'), k.box(w / 2 - 1.5, 0, 0, 3, h, 3, 'main')]; for (let y = 6; y < h; y += 10) out.push(k.cyl(0, y, 0, 1.2, w - 3, 'main', { axis: 'x' })); return out; } },

  /* ---------- office ---------- */
  desk: { name: 'Desk', cat: 'office', w: 140, d: 70, h: 75, wall: true, color: '#d8c3a5', keywords: 'writing desk computer desk work table', plan: (w, d) => R(-w / 2, -d / 2, w, d, 2) + R(-w * 0.2, -d / 2 + 6, w * 0.4, 4, 1, 'f') + R(-w * 0.16, d * 0.05, w * 0.32, d * 0.18, 1, 't'), model: (k, w, d, h) => [...tableModel(k, w, d, h, 'main', 'metal'), k.box(0, h + 8, -d / 2 + 10, w * 0.4, w * 0.4 * 0.56, 2, 'screen'), k.box(0, h, -d / 2 + 12, 10, 8, 10, 'black'), k.box(0, h, d * 0.12, w * 0.32, 1.5, d * 0.18, 'black')] },
  'office-chair': { name: 'Office chair', cat: 'office', w: 62, d: 62, h: 105, color: '#2d3137', keywords: 'desk chair swivel chair task chair', plan: (w, d) => { let s = ''; for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2 - Math.PI / 2; s += L(0, 0, Math.cos(a) * w * 0.46, Math.sin(a) * d * 0.46, 'l'); } return s + R(-w * 0.36, -d * 0.3, w * 0.72, d * 0.64, 10) + P(`M ${-w * 0.38} ${-d * 0.32} Q 0 ${-d * 0.52} ${w * 0.38} ${-d * 0.32}`, 's'); }, model: (k, w, d, h) => { const out = [k.rbox(0, 44, 2, w * 0.72, 8, d * 0.64, 4, 'main'), k.rbox(0, 52, -d * 0.3, w * 0.66, h - 52, 7, 4, 'main'), k.cyl(0, 8, 0, 2.5, 36, 'chrome')]; for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2; out.push(k.place(k.box(0, 6, w * 0.22, 4, 3, w * 0.44, 'black'), 0, 0, (a * 180) / Math.PI), k.sphere(-Math.sin(a) * w * 0.44, 3, Math.cos(a) * w * 0.44, 3, 'black')); } return out; } },
  'filing-cabinet': { name: 'Filing cabinet', cat: 'office', w: 45, d: 60, h: 100, wall: true, color: '#8a9099', keywords: 'file cabinet drawers storage', plan: (w, d) => R(-w / 2, -d / 2, w, d, 1) + L(-w / 2 + 2, d / 2 - 3, w / 2 - 2, d / 2 - 3), model: (k, w, d, h) => { const out = [k.box(0, 0, 0, w, h, d - 1, 'main')]; for (let i = 0; i < 3; i++) out.push(k.box(0, 6 + i * 32, d / 2 - 0.5, w - 4, 30, 1, 'main2'), k.box(0, 28 + i * 32, d / 2, 12, 1.5, 1.5, 'metal')); return out; } },
  'meeting-table': { name: 'Meeting table', cat: 'office', w: 240, d: 110, h: 75, color: '#d8c3a5', keywords: 'conference table boardroom', plan: (w, d) => R(-w / 2, -d / 2, w, d, d / 2) + R(-w / 2 + 5, -d / 2 + 5, w - 10, d - 10, d / 2 - 5, 't'), model: (k, w, d, h) => [k.rbox(0, h - 4, 0, w, 4, d, d / 2 - 1, 'main'), k.box(-w / 4, 0, 0, 8, h - 4, d * 0.5, 'metal'), k.box(w / 4, 0, 0, 8, h - 4, d * 0.5, 'metal')] },
  shelf: { name: 'Shelving unit', cat: 'office', w: 100, d: 40, h: 180, wall: true, color: '#9aa0a8', keywords: 'shelves storage rack', plan: (w, d) => R(-w / 2, -d / 2, w, d, 1) + L(-w / 2, -d / 2, w / 2, d / 2) + L(w / 2, -d / 2, -w / 2, d / 2), model: (k, w, d, h) => { const out = []; for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) out.push(k.box(x * (w / 2 - 1.5), 0, z * (d / 2 - 1.5), 3, h, 3, 'main')); for (let i = 0; i < 5; i++) out.push(k.box(0, 4 + (i * (h - 8)) / 4, 0, w, 2, d, 'main2')); return out; } },

  /* ---------- stairs and building ---------- */
  stairs: {
    name: 'Stairs', cat: 'structure', w: 100, d: 300, h: 280, color: '#c9b08b', keywords: 'staircase steps straight stairs',
    plan: (w, d) => { const n = Math.max(3, Math.round(d / 27)); let s = R(-w / 2, -d / 2, w, d, 0); for (let i = 1; i < n; i++) s += L(-w / 2, -d / 2 + (d / n) * i, w / 2, -d / 2 + (d / n) * i); return s + L(0, d / 2 - 10, 0, -d / 2 + 16, 'a') + P(`M ${-8} ${-d / 2 + 26} L 0 ${-d / 2 + 12} L 8 ${-d / 2 + 26}`, 'a'); },
    model: (k, w, d, h) => { const n = Math.max(3, Math.round(d / 27)); const out = []; const rise = h / n; for (let i = 0; i < n; i++) { const z = d / 2 - (d / n) * (i + 0.5); out.push(k.box(0, 0, z, w, rise * (i + 1), d / n, i % 2 ? 'main' : 'main2')); } out.push(k.box(w / 2 - 2, 0, 0, 4, 0.1, d, 'main')); return [...out, ...rail(k, w, d, h, n)]; },
  },
  'stairs-spiral': {
    name: 'Spiral stairs', cat: 'structure', w: 160, d: 160, h: 280, color: '#7d8590', keywords: 'spiral staircase round stairs',
    plan: (w) => { const r = w / 2; let s = C(0, 0, r) + C(0, 0, 10, 'f'); const n = 14; for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; s += L(Math.cos(a) * 10, Math.sin(a) * 10, Math.cos(a) * r, Math.sin(a) * r); } return s + P(`M ${r * 0.6} 0 A ${r * 0.6} ${r * 0.6} 0 1 1 0 ${-r * 0.6}`, 'a'); },
    model: (k, w, d, h) => { const n = 14; const out = [k.cyl(0, 0, 0, 6, h, 'metal')]; for (let i = 0; i < n; i++) out.push(k.place(k.box(0, (h / n) * (i + 1) - 4, w / 4, 18, 4, w / 2 - 4, 'main'), 0, 0, (i / n) * 330)); return out; },
  },
  column: { name: 'Column', cat: 'structure', w: 30, d: 30, h: 260, color: '#d9d6d0', keywords: 'pillar post support', solid: true, plan: (w, d) => R(-w / 2, -d / 2, w, d, 0, 'f'), model: (k, w, d, h) => [k.box(0, 0, 0, w, h, d, 'main')] },
  radiator: { name: 'Radiator', cat: 'structure', w: 100, d: 10, h: 60, elev: 15, wall: true, color: '#f4f4f4', keywords: 'heater heating radiator', plan: (w, d) => { let s = R(-w / 2, -d / 2, w, d, 1); for (let x = -w / 2 + 5; x < w / 2; x += 5) s += L(x, -d / 2, x, d / 2); return s; }, model: (k, w, d, h) => { const out = []; for (let x = -w / 2 + 2.5; x < w / 2; x += 5) out.push(k.box(x, 0, 0, 4, h, d, 'main')); return out; } },
  'built-in': { name: 'Built-in cupboard', cat: 'structure', w: 120, d: 60, h: 240, wall: true, color: '#efece6', keywords: 'closet cupboard storage built in', plan: (w, d) => R(-w / 2, -d / 2, w, d, 0) + L(-w / 2, -d / 2, w / 2, d / 2) + L(-w / 2, d / 2, w / 2, -d / 2), model: (k, w, d, h) => cabinetModel(k, w, d, h, { top: 'main', body: 'main', doors: Math.max(2, Math.round(w / 55)) }) },

  /* ---------- outdoor and garage ---------- */
  car: {
    name: 'Car', cat: 'outdoor', w: 185, d: 450, h: 150, color: '#3d6fb6', keywords: 'vehicle automobile parking garage',
    plan: (w, d) => R(-w / 2, -d / 2, w, d, 40) + P(`M ${-w * 0.42} ${d * 0.12} L ${-w * 0.36} ${-d * 0.02} L ${w * 0.36} ${-d * 0.02} L ${w * 0.42} ${d * 0.12} Z`, 's') + R(-w * 0.4, -d * 0.24, w * 0.8, d * 0.24, 8, 't') + P(`M ${-w * 0.38} ${-d * 0.24} L ${-w * 0.34} ${-d * 0.32} L ${w * 0.34} ${-d * 0.32} L ${w * 0.38} ${-d * 0.24}`, 's') + R(-w / 2 - 10, d * 0.06, 12, 8, 2) + R(w / 2 - 2, d * 0.06, 12, 8, 2),
    model: (k, w, d, h) => { const out = [k.rbox(0, 18, 0, w, h * 0.42, d, 18, 'main'), k.rbox(0, 18 + h * 0.38, -d * 0.1, w * 0.84, h * 0.5, d * 0.5, 16, 'glass'), k.rbox(0, 18 + h * 0.4, -d * 0.1, w * 0.86, h * 0.44, d * 0.34, 12, 'main')]; for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) out.push(k.cyl(x * (w / 2 - 12), 33, z * d * 0.32, 33, 22, 'rubber', { axis: 'x' })); return out; },
  },
  bike: { name: 'Bicycle', cat: 'outdoor', w: 60, d: 180, h: 100, color: '#c23b3b', keywords: 'bike cycle', plan: (w, d) => R(-3, -d / 2, 6, d * 0.34, 3, 'f') + R(-3, d / 2 - d * 0.34, 6, d * 0.34, 3, 'f') + L(0, -d * 0.2, 0, d * 0.3, 'o') + L(-w / 2, d * 0.28, w / 2, d * 0.28, 'o') + R(-6, -d * 0.12, 12, 20, 4), model: (k, w, d, h) => [k.cyl(0, 34, -d * 0.32, 34, 3, 'rubber', { axis: 'x' }), k.cyl(0, 34, d * 0.32, 34, 3, 'rubber', { axis: 'x' }), k.box(0, 34, 0, 3, 3, d * 0.64, 'main'), k.box(0, 34, d * 0.2, 3, 55, 3, 'main'), k.box(0, 88, d * 0.24, w, 3, 3, 'black'), k.box(0, 34, -d * 0.12, 3, 50, 3, 'main'), k.box(0, 84, -d * 0.12, 10, 4, 24, 'black')] },
  tree: { name: 'Tree', cat: 'outdoor', w: 300, d: 300, h: 500, color: '#3f7d3a', keywords: 'garden tree plant', plan: (w) => { const r = w / 2; let d = ''; const n = 14; for (let i = 0; i <= n; i++) { const a = (i / n) * Math.PI * 2; const rr = r * (i % 2 ? 0.86 : 1); d += `${i ? ' L' : 'M'} ${r1(Math.cos(a) * rr)} ${r1(Math.sin(a) * rr)}`; } return P(d + ' Z', 'g') + C(0, 0, r * 0.08, 'f') + L(-r * 0.5, 0, r * 0.5, 0) + L(0, -r * 0.5, 0, r * 0.5); }, model: (k, w, d, h) => [k.cyl(0, 0, 0, w * 0.06, h * 0.45, 'bark', { rt: w * 0.04 }), k.sphere(0, h * 0.62, 0, w * 0.42, 'main', { sy: 1.15 }), k.sphere(w * 0.18, h * 0.5, w * 0.1, w * 0.26, 'main'), k.sphere(-w * 0.16, h * 0.55, -w * 0.12, w * 0.28, 'main')] },
  bush: { name: 'Bush', cat: 'outdoor', w: 100, d: 100, h: 90, color: '#4b8b44', keywords: 'shrub hedge garden plant', plan: (w) => C(0, 0, w / 2, 'g') + C(-w * 0.15, -w * 0.1, w * 0.2, 'l') + C(w * 0.18, w * 0.08, w * 0.16, 'l'), model: (k, w, d, h) => [k.sphere(0, h / 2, 0, w / 2, 'main', { sy: h / w }), k.sphere(w * 0.2, h * 0.35, w * 0.1, w * 0.3, 'main')] },
  'patio-set': { name: 'Patio table and chairs', cat: 'outdoor', w: 200, d: 200, h: 90, color: '#5b6470', keywords: 'garden furniture outdoor table terrace', plan: (w, d) => { let s = ''; for (let i = 0; i < 4; i++) s += `<g transform="rotate(${i * 90}) translate(0 ${r1(-d * 0.36)})">${chairPlan(48, 50)}</g>`; return s + C(0, 0, w * 0.27) + C(0, 0, 4, 'f'); }, model: (k, w, d, h) => { const out = tableModel(k, w * 0.54, w * 0.54, 74, 'main', 'main', true); for (let i = 0; i < 4; i++) out.push(...chairModel(k, 48, 50, 90, 'main').map((m) => k.place(m, Math.sin((i * Math.PI) / 2) * d * 0.36, -Math.cos((i * Math.PI) / 2) * d * 0.36, i * 90))); out.push(k.cyl(0, 0, 0, 2, 240, 'metal'), k.cyl(0, 220, 0, w * 0.6, 22, 'canvas', { rt: 4 })); return out; } },
  grill: { name: 'Barbecue', cat: 'outdoor', w: 120, d: 60, h: 110, color: '#2b2e33', keywords: 'bbq grill barbecue', plan: (w, d) => R(-w / 2, -d / 2, w, d, 4) + E(0, 0, w * 0.28, d * 0.36, 't') + L(-w * 0.22, -d * 0.12, w * 0.22, -d * 0.12) + L(-w * 0.22, d * 0.12, w * 0.22, d * 0.12), model: (k, w, d, h) => [...tableModel(k, w, d, 86, 'metal', 'main'), k.rbox(0, 86, 0, w * 0.56, 24, d * 0.72, 10, 'main')] },
  lounger: { name: 'Sun lounger', cat: 'outdoor', w: 70, d: 195, h: 60, color: '#e2d6c2', keywords: 'deck chair sunbed lounge chair', plan: (w, d) => { let s = R(-w / 2, -d / 2, w, d, 6); for (let y = -d / 2 + 60; y < d / 2 - 4; y += 12) s += L(-w / 2 + 4, y, w / 2 - 4, y); return s + R(-w / 2 + 4, -d / 2 + 4, w - 8, 52, 4, 's'); }, model: (k, w, d, h) => [k.box(0, 28, d * 0.1, w, 6, d * 0.8, 'main'), k.place(k.box(0, 0, 0, w, 6, d * 0.32, 'main'), 0, 0, 0, { tilt: 40, y: 34, z: -d * 0.36 }), ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, z]) => k.box(x * (w / 2 - 3), 0, z * d * 0.38, 4, 28, 4, 'wood'))] },
  pool: { name: 'Swimming pool', cat: 'outdoor', w: 800, d: 400, h: 2, color: '#56b7d6', below: true, keywords: 'pool swimming garden', plan: (w, d) => R(-w / 2 - 25, -d / 2 - 25, w + 50, d + 50, 20, 'o') + R(-w / 2, -d / 2, w, d, 16, 'w') + L(-w / 2 + 40, -d / 2 + 30, -w / 2 + 40, -d / 2 + 90, 'l'), model: (k, w, d) => [k.box(0, 0, 0, w + 50, 2, d + 50, 'stone'), k.box(0, 0.5, 0, w, 2, d, 'water')] },
  'hot-tub': { name: 'Hot tub', cat: 'outdoor', w: 210, d: 210, h: 90, color: '#7c6b5a', keywords: 'jacuzzi spa whirlpool', plan: (w, d) => R(-w / 2, -d / 2, w, d, 30) + R(-w / 2 + 16, -d / 2 + 16, w - 32, d - 32, 22, 'w'), model: (k, w, d, h) => [k.rbox(0, 0, 0, w, h, d, 20, 'main'), k.rbox(0, h - 12, 0, w - 30, 12.5, d - 30, 16, 'water')] },

  /* ---------- lights and decor ---------- */
  'ceiling-light': { name: 'Ceiling light', cat: 'decor', w: 40, d: 40, h: 12, elev: 245, above: true, light: true, color: '#f7f3ea', keywords: 'lamp light fixture downlight', plan: (w) => C(0, 0, w / 2, 'd') + L(-w * 0.35, -w * 0.35, w * 0.35, w * 0.35, 'rd') + L(w * 0.35, -w * 0.35, -w * 0.35, w * 0.35, 'rd'), model: (k, w, d, h) => [k.cyl(0, 0, 0, w / 2, h, 'lampshade', { rt: w / 2.4 }), k.light(0, -4, 0, 0.9)] },
  pendant: { name: 'Pendant lamp', cat: 'decor', w: 35, d: 35, h: 30, elev: 170, above: true, light: true, color: '#2d3137', keywords: 'hanging lamp light dining light', plan: (w) => C(0, 0, w / 2, 'd') + C(0, 0, w / 6, 'd'), model: (k, w, d, h) => [k.cyl(0, 0, 0, w / 2, h, 'main', { rt: 4 }), k.cyl(0, h, 0, 0.4, 120, 'black'), k.light(0, 4, 0, 0.7)] },
  'wall-light': { name: 'Wall light', cat: 'decor', w: 20, d: 14, h: 22, elev: 170, wall: true, light: true, color: '#f7f3ea', keywords: 'sconce wall lamp', plan: (w, d) => P(`M ${-w / 2} ${-d / 2} L ${w / 2} ${-d / 2} L ${w * 0.3} ${d / 2} L ${-w * 0.3} ${d / 2} Z`, 'd'), model: (k, w, d, h) => [k.box(0, 0, -d / 2 + 1, w * 0.5, h * 0.6, 2, 'metal'), k.cyl(0, 2, 0, w / 2, h - 4, 'lampshade', { rt: w / 3 }), k.light(0, h / 2, 2, 0.35)] },
  mirror: { name: 'Mirror', cat: 'decor', w: 70, d: 4, h: 100, elev: 100, wall: true, color: '#c9d6df', keywords: 'wall mirror', plan: (w, d) => R(-w / 2, -d / 2, w, d, 1, 'f'), model: (k, w, d, h) => [k.box(0, 0, 0, w, h, d, 'main'), k.box(0, 3, d / 2, w - 6, h - 6, 0.4, 'mirror')] },
  artwork: { name: 'Picture', cat: 'decor', w: 80, d: 4, h: 60, elev: 130, wall: true, color: '#d6a35b', keywords: 'painting artwork frame poster', plan: (w, d) => R(-w / 2, -d / 2, w, d, 0, 'f'), model: (k, w, d, h) => [k.box(0, 0, 0, w, h, d, 'black'), k.box(0, 4, d / 2, w - 8, h - 8, 0.4, 'main')] },
  'tv-wall': { name: 'Wall TV', cat: 'decor', w: 140, d: 6, h: 80, elev: 110, wall: true, color: '#111214', keywords: 'television screen flat tv', plan: (w, d) => R(-w / 2, -d / 2, w, d, 1, 'f'), model: (k, w, d, h) => [k.box(0, 0, 0, w, h, d, 'screen')] },
  curtains: { name: 'Curtains', cat: 'decor', w: 200, d: 12, h: 250, elev: 0, wall: true, color: '#c8b9a6', keywords: 'drapes window curtains blinds', plan: (w, d) => { let s = ''; const n = Math.max(4, Math.round(w / 14)); let dd = `M ${-w / 2} 0`; for (let i = 0; i < n; i++) dd += ` Q ${r1(-w / 2 + (w / n) * (i + 0.5))} ${i % 2 ? -d / 2 : d / 2} ${r1(-w / 2 + (w / n) * (i + 1))} 0`; s += P(dd, 'l'); return s; }, model: (k, w, d, h) => { const out = [k.cyl(0, h - 4, 0, 1.2, w, 'metal', { axis: 'x' })]; for (const side of [-1, 1]) for (let i = 0; i < 6; i++) out.push(k.cyl(side * (w / 2 - 8 - i * 6), 0, (i % 2 ? 2 : -2), 4, h - 6, 'main')); return out; } },
  'plant-tall': { name: 'Tall plant', cat: 'decor', w: 60, d: 60, h: 170, color: '#3f7d3a', keywords: 'palm tree indoor tree', plan: (w) => { let s = C(0, 0, w / 2, 'g'); for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; s += L(0, 0, Math.cos(a) * w * 0.48, Math.sin(a) * w * 0.48); } return s; }, model: (k, w, d, h) => [k.cyl(0, 0, 0, w * 0.3, h * 0.22, 'pot', { rt: w * 0.34 }), k.cyl(0, h * 0.22, 0, 2, h * 0.5, 'bark'), k.sphere(0, h * 0.78, 0, w * 0.45, 'main', { sy: 0.8 })] },
};

// a handrail along the open side of straight stairs
function rail(k, w, d, h, n) {
  const out = []; const len = Math.hypot(d, h); const ang = (Math.atan2(h, d) * 180) / Math.PI;
  out.push(k.place(k.box(0, 0, 0, 4, 4, len, 'darkwood'), -w / 2 + 3, 0, 0, { tilt: ang, y: h / 2 + 90, z: 0 }));
  for (let i = 0; i < n; i += 2) { const z = d / 2 - (d / n) * (i + 0.5); out.push(k.box(-w / 2 + 3, (h / n) * (i + 1), z, 2, 90, 2, 'metal')); }
  return out;
}

export const itemDef = (type) => ITEMS[type] || null;
export const itemName = (it) => it.name || ITEMS[it.type]?.name || 'Item';

/** A new item of a kind, at a place, sized for the plan's units. */
export function newItem(type, x, y, units = 'metric', p = {}) {
  const def = ITEMS[type]; if (!def) return null;
  const [w, d, h] = units === 'imperial' && def.imperial ? def.imperial.map((v) => Math.round(v * 2.54 * 10) / 10) : [def.w, def.d, def.h];
  return { id: 'it' + Math.random().toString(36).slice(2, 10), type, x, y, w, d, h, rot: 0, ...(def.elev ? { elev: def.elev } : {}), ...p };
}

/** Items that match a search: names, categories and keywords (also other words people use for them). */
export function searchItems(q) {
  const words = String(q || '').toLowerCase().split(/\s+/).filter(Boolean);
  const list = Object.entries(ITEMS).map(([id, def]) => ({ id, ...def }));
  if (!words.length) return list;
  return list.map((it) => { const hay = `${it.name} ${it.keywords} ${CATS.find((c) => c.id === it.cat)?.name || ''}`.toLowerCase(); let s = 0; for (const w of words) { if (it.name.toLowerCase().startsWith(w)) s += 3; else if (hay.includes(w)) s += 1; else return null; } return { it, s }; }).filter(Boolean).sort((a, b) => b.s - a.s).map((x) => x.it);
}

/** The drawing of an item seen from above, in its own coordinates (centred on 0, 0). */
export function itemPlanSVG(it) {
  const def = ITEMS[it.type];
  if (!def) return R(-it.w / 2, -it.d / 2, it.w, it.d, 2) + L(-it.w / 2, -it.d / 2, it.w / 2, it.d / 2) + L(it.w / 2, -it.d / 2, -it.w / 2, it.d / 2);
  return def.plan(it.w, it.d);
}
