// Enterprise Floor Plan: starter plans. Each is built with the same wall tools people use, so everything in
// it can be changed. Sizes are in centimetres.
import * as G from './geom.js';
import * as M from './model.js';
import { newItem } from './catalog.js';

/** A small helper for writing plans: rooms, walls, doors that swing into a given point, furniture. */
function builder(plan) {
  const lv = M.levelOf(plan); let n = 0; const mkId = () => `w${++n}`; const names = [];
  const b = {
    lv,
    rect: (x, y, w, hh, t = plan.wallT, ext = false) => G.addLoop(lv, [[x, y], [x + w, y], [x + w, y + hh], [x, y + hh]], { t, ...(ext ? { ext: true } : {}) }, { mkId }),
    wall: (a, c, t = plan.wallT) => G.addWall(lv, a, c, { t }, { mkId }),
    opening(p, kind, o = {}) { const op = M.openingAt(lv, p, kind, plan.units, o); if (!op) throw new Error(`No wall at ${p}`); return op; },
    door: (p, into, o = {}) => b.opening(p, o.kind || 'door', { ...o, ...(into ? { into } : {}) }),
    win: (p, o = {}) => b.opening(p, o.kind || 'window', o),
    // furniture keeps the metric sizes the layouts were drawn with, so it fits whatever the units
    item(type, x, y, rot = 0, extra = {}) { const it = newItem(type, x, y, 'metric', { rot, ...extra }); if (it) lv.items.push(it); return it; },
    room: (p, name, floor) => names.push({ p, name, floor }),
    done() {
      G.normalize(lv, { mkId }); G.clampOpenings(lv); const shapes = M.syncRooms(lv);
      for (const { p, name, floor } of names) { const r = lv.rooms.find((x) => { const s = shapes.get(x.id); return s && G.inPoly(p, s.inner); }); if (r) { r.name = name; if (floor) r.floor = floor; } }
      return plan;
    },
  };
  return b;
}

const T = { ext: 25, int: 12 };

function studio(plan) {
  const b = builder(plan);
  b.rect(0, 0, 700, 500, T.ext, true); b.wall([480, 0], [480, 230], T.int); b.wall([480, 230], [700, 230], T.int);
  b.door([700, 330], [600, 330], { w: 90 }); b.door([480, 170], [560, 170], { w: 80 });
  b.win([150, 0], { w: 120 }); b.win([330, 0], { w: 120 }); b.win([0, 300], { kind: 'wide', w: 150 }); b.win([700, 110], { w: 60, h: 60, sill: 140 });
  b.room([200, 300], 'Studio', 'wood'); b.room([580, 120], 'Bathroom', 'tiles');
  b.item('bed-double', 150, 115, 0); b.item('nightstand', 47.5, 32.5, 0); b.item('nightstand', 252.5, 32.5, 0); b.item('wardrobe', 444, 80, 90);
  b.item('sofa', 58.5, 330, -90); b.item('rug', 175, 330, 90); b.item('coffee-table', 175, 330, 90); b.item('armchair', 270, 330, 90); b.item('floor-lamp', 35, 195, 0); b.item('plant', 40, 460, 0);
  b.item('table-round', 400, 330, 0, { w: 90, d: 90 }); b.item('chair', 400, 265, 0); b.item('chair', 400, 395, 180);
  b.item('counter', 360, 456.5, 180, { w: 160 }); b.item('sink', 480, 456.5, 180); b.item('stove', 550, 456.5, 180); b.item('fridge', 615, 452.5, 180);
  b.item('bathtub', 602.5, 50, 0); b.item('toilet', 653.5, 150, 90); b.item('basin', 605, 201.5, 180, { w: 60, d: 45 });
  b.item('ceiling-light', 200, 300, 0); b.item('ceiling-light', 585, 120, 0);
  return b.done();
}

function twoBed(plan) {
  const b = builder(plan);
  b.rect(0, 0, 1000, 800, T.ext, true);
  b.wall([0, 380], [1000, 380], T.int); b.wall([400, 0], [400, 380], T.int); b.wall([620, 0], [620, 380], T.int); b.wall([700, 380], [700, 800], T.int); b.wall([700, 620], [1000, 620], T.int);
  b.door([1000, 500], [900, 500], { w: 90 }); b.door([700, 450], null, { kind: 'opening', w: 100 });
  b.door([780, 380], [780, 300]); b.door([900, 620], [900, 700]); b.door([500, 380], [500, 300]); b.door([300, 380], [300, 300]);
  b.win([200, 0], { w: 140 }); b.win([0, 190], { w: 120 }); b.win([510, 0], { w: 60, h: 60, sill: 140 }); b.win([810, 0], { w: 140 }); b.win([1000, 190], { w: 120 });
  b.win([180, 800], { kind: 'wide', w: 200 }); b.win([480, 800], { kind: 'wide', w: 160 }); b.win([0, 460], { w: 140 }); b.win([850, 800], { w: 60, h: 60, sill: 140 });
  b.room([200, 190], 'Bedroom', 'wood'); b.room([510, 190], 'Bathroom', 'tiles'); b.room([800, 190], 'Bedroom', 'wood'); b.room([350, 600], 'Living room', 'oak'); b.room([850, 500], 'Hall', 'stone'); b.room([850, 710], 'Laundry', 'tiles');
  // bedroom 1
  b.item('bed-double', 291.5, 190, 90); b.item('nightstand', 374, 87.5, 90); b.item('nightstand', 374, 292.5, 90); b.item('wardrobe', 120, 344, 180, { w: 150 }); b.item('rug', 200, 190, 90, { w: 180, d: 120 }); b.item('ceiling-light', 200, 190);
  // bathroom
  b.item('bathtub', 510, 50, 0); b.item('toilet', 440, 200, -90); b.item('basin', 589, 200, 90); b.item('towel-rail', 432, 300, -90); b.item('ceiling-light', 510, 200);
  // bedroom 2
  b.item('bed-double', 728.5, 190, -90); b.item('nightstand', 646, 87.5, -90); b.item('nightstand', 646, 292.5, -90); b.item('wardrobe', 957.5, 310, 90); b.item('dresser', 900, 36.5, 0, { w: 90 }); b.item('ceiling-light', 800, 190);
  // living room and kitchen
  b.item('fridge', 659, 752.5, 90); b.item('counter', 663, 677.5, 90, { w: 80 }); b.item('stove', 663, 607.5, 90); b.item('sink', 663, 542.5, 90, { w: 70 });
  b.item('wall-cabinet', 676.5, 677.5, 90); b.item('range-hood', 669, 607.5, 90);
  b.item('dining-set-4', 470, 600, 90); b.item('pendant', 470, 600);
  b.item('tv-stand', 35, 680, -90); b.item('sofa', 270, 680, 90); b.item('rug', 150, 680, 90); b.item('coffee-table', 150, 680, 90); b.item('armchair', 150, 470, 0); b.item('plant', 40, 420); b.item('ceiling-light', 200, 600);
  // hall and laundry
  b.item('sideboard', 780, 591.5, 180, { w: 120 }); b.item('plant-tall', 955, 580); b.item('washer', 760, 757.5, 180); b.item('dryer', 825, 757.5, 180); b.item('shelf', 950, 757.5, 180, { w: 60 }); b.item('ceiling-light', 850, 500);
  return b.done();
}

function office(plan) {
  const b = builder(plan);
  b.rect(0, 0, 1200, 800, T.ext, true);
  b.wall([450, 0], [450, 350], T.int); b.wall([0, 350], [450, 350], T.int); b.wall([950, 0], [950, 500], T.int); b.wall([950, 250], [1200, 250], T.int); b.wall([950, 500], [1200, 500], T.int);
  b.door([1050, 800], [1050, 700], { kind: 'double', w: 140 }); b.door([450, 280], [400, 280], { kind: 'french', w: 90 }); b.door([950, 150], [1000, 150]); b.door([950, 310], null, { kind: 'opening', w: 100 });
  for (const x of [150, 320]) b.win([x, 0], { w: 120 }); for (const x of [560, 760]) b.win([x, 0], { w: 150 }); for (const x of [150, 400, 650, 850]) b.win([x, 800], { w: 150 });
  b.win([0, 550], { w: 150 }); b.win([1200, 650], { w: 120 }); b.win([1200, 120], { w: 60, h: 60, sill: 140 }); b.win([1200, 405], { w: 100, h: 100, sill: 110 });
  b.room([228, 178], 'Meeting room', 'wood'); b.room([600, 600], 'Office', 'carpet'); b.room([1075, 120], 'Toilet', 'tiles'); b.room([1075, 380], 'Kitchen', 'tiles');
  // meeting room
  b.item('meeting-table', 228, 178, 0); for (const x of [148, 228, 308]) { b.item('office-chair', x, 92, 180); b.item('office-chair', x, 264, 0); } b.item('tv-wall', 15.5, 178, -90); b.item('plant', 400, 50);
  // desks back to back, with chairs
  for (const x0 of [150, 290, 520, 660]) { b.item('desk', x0, 500, 180); b.item('office-chair', x0, 440, 180); b.item('desk', x0, 570, 0); b.item('office-chair', x0, 630, 0); }
  // lounge corner
  b.item('sofa', 700, 58.5, 0); b.item('rug', 700, 160, 0, { w: 220, d: 150 }); b.item('coffee-table', 700, 160, 0); b.item('armchair', 590, 160, -90); b.item('armchair', 810, 160, 90); b.item('filing-cabinet', 486, 250, -90); b.item('filing-cabinet', 486, 200, -90);
  b.item('plant-tall', 45, 750); b.item('plant-tall', 1155, 750); b.item('bookshelf', 1030, 524, 0); b.item('bookshelf', 1125, 524, 0);
  // kitchen and toilet
  b.item('fridge', 1152.5, 291, 90); b.item('counter', 1156.5, 366, 90, { w: 80 }); b.item('sink', 1156.5, 446, 90); b.item('table-round', 1045, 435, 0, { w: 80, d: 80 }); b.item('chair', 985, 435, -90); b.item('chair', 1095, 435, 90);
  b.item('toilet', 1100, 46.5, 0); b.item('basin', 1162.5, 180, 90, { w: 60, d: 45 });
  for (const p of [[228, 178], [300, 550], [650, 550], [700, 150], [1075, 120], [1075, 380]]) b.item('ceiling-light', p[0], p[1]);
  return b.done();
}

function emptyRoom(plan) {
  const b = builder(plan);
  b.rect(0, 0, 425, 325, T.ext, true); b.door([330, 325], [330, 250]); b.win([200, 0], { w: 140 });
  b.room([212, 162], 'Room', 'wood');
  return b.done();
}

export const TEMPLATES = [
  { id: 'blank', name: 'Blank plan', desc: 'Start from nothing and draw your own walls.', build: (p) => p },
  { id: 'room', name: 'One room', desc: 'A 4 × 3 m room with a door and a window, ready to furnish.', build: emptyRoom },
  { id: 'studio', name: 'Studio apartment', desc: 'One open room with a bed, a sofa, a small kitchen and a bathroom.', build: studio },
  { id: 'twobed', name: 'Two-bedroom apartment', desc: 'Two bedrooms, a bathroom, open living and kitchen, hall and laundry.', build: twoBed },
  { id: 'office', name: 'Small office', desc: 'Desks for eight, a meeting room, a lounge corner, a kitchen and a toilet.', build: office },
];

/** A new plan made from a template, in the given units. */
export function buildTemplate(t, { units, title } = {}) {
  const plan = M.newPlan(title || (t.id === 'blank' ? 'Untitled plan' : t.name), units ? { units } : {});
  t.build(plan); // walls are drawn with their own thicknesses, so the plan's defaults stay as they are for new walls
  return plan;
}
