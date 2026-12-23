// Sample data for Enterprise Data. Every dataset is made up and generated here from a fixed seed, so it is
// the same each time and belongs to no one. Each has real-looking patterns (seasons, trends, groups that
// differ, a few odd values) so charts and insights have something to find.
import { makeTable, guessRole } from './table.js';

function rng(seed) { let a = seed >>> 0; return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const DAY = 864e5;
const col = (name, type, v, fmt, extra) => { const c = { name, type, v, fmt, ...extra }; c.role = extra?.role || guessRole(c); return c; };
const pickW = (r, items) => { const total = items.reduce((s, x) => s + x[1], 0); let u = r() * total; for (const [v, w] of items) { u -= w; if (u <= 0) return v; } return items[items.length - 1][0]; };
const gauss = (r) => { let u = 0, v = 0; while (!u) u = r(); while (!v) v = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
const round = (x, d = 2) => Math.round(x * 10 ** d) / 10 ** d;

function coffee() {
  const r = rng(2026); const start = Date.UTC(2025, 0, 1), end = Date.UTC(2026, 11, 31);
  const stores = [['Downtown', 1.25], ['Riverside', 1], ['University', 0.9], ['Airport', 0.8]];
  const products = [
    ['Espresso', 'Coffee', 2.8, 1], ['Latte', 'Coffee', 4.6, 1.6], ['Cappuccino', 'Coffee', 4.3, 1.2], ['Cold brew', 'Coffee', 4.9, 0.7], ['Mocha', 'Coffee', 5.1, 0.6],
    ['Green tea', 'Tea', 3.4, 0.5], ['Chai latte', 'Tea', 4.5, 0.55], ['Croissant', 'Food', 3.2, 0.8], ['Blueberry muffin', 'Food', 3.6, 0.6], ['Breakfast sandwich', 'Food', 6.9, 0.5],
  ];
  const D = [], S = [], P = [], C = [], Q = [], U = [], T = [], PAY = [], CUST = [], HOUR = [];
  for (let t = start; t <= end; t += DAY) {
    const d = new Date(t); const dow = d.getUTCDay(); const month = d.getUTCMonth(); const year = d.getUTCFullYear();
    const growth = 1 + ((t - start) / (end - start)) * 0.35;
    const weekend = dow === 0 || dow === 6;
    for (const [store, sw] of stores) {
      if (store === 'Airport' && t < Date.UTC(2025, 5, 1)) continue; // opened in June 2025
      let base = 9 * sw * growth * (weekend ? (store === 'University' ? 0.55 : store === 'Downtown' ? 0.8 : 1.2) : 1);
      if (store === 'University' && (month === 6 || month === 7)) base *= 0.45; // summer break
      if (month === 11) base *= 1.15;
      const orders = Math.max(0, Math.round(base + gauss(r) * 2));
      for (let i = 0; i < orders; i++) {
        const summer = month >= 5 && month <= 8;
        const [name, cat, price0] = pickW(r, products.map((p) => [p, p[3] * (p[0] === 'Cold brew' ? (summer ? 2.6 : 0.4) : p[0] === 'Chai latte' || p[0] === 'Mocha' ? (summer ? 0.6 : 1.4) : 1)]));
        const price = round(price0 * (year === 2026 ? 1.06 : 1) * (store === 'Airport' ? 1.18 : 1), 2);
        const qty = pickW(r, [[1, 70], [2, 22], [3, 6], [4, 2]]);
        const hour = pickW(r, [[7, 14], [8, 18], [9, 12], [10, 8], [11, 7], [12, 10], [13, 8], [14, 6], [15, 6], [16, 5], [17, 4], [18, 2]]);
        D.push(t + hour * 36e5 + Math.floor(r() * 60) * 6e4); S.push(store); P.push(name); C.push(cat); Q.push(qty); U.push(price); T.push(round(qty * price, 2));
        PAY.push(pickW(r, [['Card', 55], ['App', year === 2026 ? 30 : 18], ['Cash', year === 2026 ? 15 : 27]])); CUST.push(r() < (store === 'University' ? 0.55 : 0.38) ? 'Member' : 'Guest'); HOUR.push(hour);
      }
    }
  }
  // a few refunds and typing slips to find
  for (let k = 0; k < 6; k++) { const i = Math.floor(r() * T.length); T[i] = -T[i]; Q[i] = -Q[i]; }
  return makeTable('Coffee sales', [
    col('Time', 'date', D, { kind: 'datetime' }), col('Store', 'text', S), col('Product', 'text', P), col('Category', 'text', C),
    col('Quantity', 'number', Q, { kind: 'number', dec: 0 }), col('Unit price', 'number', U, { kind: 'currency', cur: '$', dec: 2 }), col('Total', 'number', T, { kind: 'currency', cur: '$', dec: 2 }),
    col('Payment', 'text', PAY), col('Customer', 'text', CUST),
  ]);
}

function traffic() {
  const r = rng(77); const start = Date.UTC(2025, 6, 1), end = Date.UTC(2026, 11, 31);
  const channels = [['Search', 420, 0.035], ['Social', 260, 0.018], ['Email', 120, 0.06], ['Direct', 180, 0.045], ['Referral', 70, 0.05]];
  const devices = [['Desktop', 0.42, 1.25], ['Mobile', 0.5, 0.8], ['Tablet', 0.08, 1]];
  const D = [], CH = [], DEV = [], V = [], SU = [], B = [], MIN = [];
  for (let t = start; t <= end; t += DAY) {
    const d = new Date(t); const dow = d.getUTCDay(); const g = 1 + ((t - start) / (end - start)) * 0.8; const wk = dow === 0 || dow === 6 ? 0.7 : 1;
    const launch = t >= Date.UTC(2026, 2, 10) && t < Date.UTC(2026, 2, 24) ? 2.2 : 1; // a launch campaign in March 2026
    for (const [ch, base, conv] of channels) for (const [dev, share, cq] of devices) {
      const chBoost = ch === 'Social' ? g * 1.3 : ch === 'Email' && dow === 2 ? 2.4 : g;
      const visits = Math.max(0, Math.round(base * share * chBoost * wk * (ch === 'Social' || ch === 'Email' ? launch : 1) * (1 + gauss(r) * 0.12)));
      const rate = conv * cq * (1 + gauss(r) * 0.15);
      D.push(t); CH.push(ch); DEV.push(dev); V.push(visits); SU.push(Math.max(0, Math.round(visits * rate))); B.push(round(Math.min(0.95, Math.max(0.1, (dev === 'Mobile' ? 0.58 : 0.42) + (ch === 'Social' ? 0.12 : ch === 'Email' ? -0.1 : 0) + gauss(r) * 0.04)), 3));
      MIN.push(round(Math.max(0.2, (dev === 'Desktop' ? 3.4 : 2.1) * (ch === 'Email' ? 1.3 : 1) + gauss(r) * 0.4), 1));
    }
  }
  return makeTable('Website traffic', [
    col('Date', 'date', D, { kind: 'date' }), col('Channel', 'text', CH), col('Device', 'text', DEV), col('Visits', 'number', V, { kind: 'number', dec: 0 }),
    col('Sign-ups', 'number', SU, { kind: 'number', dec: 0 }), col('Bounce rate', 'number', B, { kind: 'percent', dec: 1 }), col('Minutes on site', 'number', MIN, { kind: 'number', dec: 1 }),
  ]);
}

function students() {
  const r = rng(314);
  const first = ['Maya', 'Leo', 'Aisha', 'Noah', 'Sofia', 'Ethan', 'Zara', 'Lucas', 'Priya', 'Omar', 'Chloe', 'Mateo', 'Hana', 'Felix', 'Amara', 'Jonah', 'Nina', 'Kai', 'Ruby', 'Theo', 'Isla', 'Arjun', 'Lena', 'Diego', 'Mila', 'Sami', 'Grace', 'Emil', 'Yara', 'Owen'];
  const classes = [['Biology', 'Ms. Okafor'], ['History', 'Mr. Lindqvist'], ['Math', 'Mrs. Tanaka'], ['English', 'Mr. Alvarez'], ['Chemistry', 'Dr. Byrne'], ['Art', 'Ms. Moreau']];
  const N = [], CL = [], TE = [], HRS = [], ATT = [], HW = [], EX = [], GR = [], PASS = [], TERM = [];
  let id = 0;
  for (const term of ['Fall 2025', 'Spring 2026']) for (const [cls, teacher] of classes) for (let i = 0; i < 26; i++) {
    const name = `${first[(i * 7 + id) % first.length]} ${String.fromCharCode(65 + ((i * 11 + id * 3) % 26))}.`; id++;
    const hours = Math.max(0, round(3 + r() * 9 + (cls === 'Math' || cls === 'Chemistry' ? 1.5 : 0), 1));
    const att = round(Math.min(1, Math.max(0.55, 0.88 + gauss(r) * 0.08)), 2);
    const hw = Math.round(Math.min(100, Math.max(20, 55 + hours * 3.2 + att * 15 + gauss(r) * 8)));
    let exam = Math.round(Math.min(100, Math.max(15, 18 + hours * 4.1 + att * 35 + (cls === 'Art' ? 8 : cls === 'Chemistry' ? -6 : 0) + (term === 'Spring 2026' ? 3 : 0) + gauss(r) * 9)));
    if (r() < 0.01) exam = Math.round(exam * 0.3);
    const score = Math.round(exam * 0.6 + hw * 0.4);
    N.push(name); CL.push(cls); TE.push(teacher); HRS.push(hours); ATT.push(att); HW.push(hw); EX.push(exam); TERM.push(term);
    GR.push(score >= 90 ? 'A' : score >= 80 ? 'B' : score >= 70 ? 'C' : score >= 60 ? 'D' : 'F'); PASS.push(score >= 60);
  }
  return makeTable('Student results', [
    col('Student', 'text', N), col('Term', 'text', TERM), col('Class', 'text', CL), col('Teacher', 'text', TE), col('Study hours per week', 'number', HRS, { kind: 'number', dec: 1 }),
    col('Attendance', 'number', ATT, { kind: 'percent', dec: 0 }), col('Homework', 'number', HW, { kind: 'number', dec: 0 }), col('Exam', 'number', EX, { kind: 'number', dec: 0 }),
    col('Grade', 'text', GR, undefined, { order: ['A', 'B', 'C', 'D', 'F'] }), col('Passed', 'bool', PASS),
  ]);
}

function homes() {
  const r = rng(1999);
  const areas = [['Old Town', 1.35, 1925], ['Lakeside', 1.5, 1985], ['Maple Hill', 1.1, 1970], ['Riverbend', 0.95, 2000], ['Northfield', 0.8, 2012], ['Station Park', 1.05, 1995]];
  const A = [], NB = [], BED = [], BATH = [], YR = [], GAR = [], PR = [], SOLD = [], TYPE = [], DAYS = [];
  for (let i = 0; i < 640; i++) {
    const [nb, mult, era] = areas[Math.floor(r() * areas.length)];
    const type = pickW(r, [['House', 60], ['Townhouse', 22], ['Apartment', 18]]);
    const size = Math.round(Math.max(420, (type === 'Apartment' ? 850 : type === 'Townhouse' ? 1350 : 1900) + gauss(r) * (type === 'House' ? 520 : 260)));
    const beds = Math.max(1, Math.min(6, Math.round(size / 520 + gauss(r) * 0.5)));
    const baths = Math.max(1, Math.min(4, Math.round(beds * 0.6 + r() * 0.8)));
    const year = Math.round(Math.min(2025, Math.max(1890, era + gauss(r) * 18)));
    const garage = type === 'Apartment' ? r() < 0.25 : r() < 0.75;
    const sold = Date.UTC(2024, 0, 1) + Math.floor(r() * 1095) * DAY;
    const market = 1 + ((sold - Date.UTC(2024, 0, 1)) / (1095 * DAY)) * 0.12;
    const price = Math.round((size * 215 * mult * market + beds * 6500 + baths * 9000 + (garage ? 18000 : 0) - Math.max(0, 1990 - year) * 450 + gauss(r) * 28000) / 500) * 500;
    A.push(size); NB.push(nb); BED.push(beds); BATH.push(baths); YR.push(year); GAR.push(garage); PR.push(Math.max(95000, price)); SOLD.push(sold); TYPE.push(type);
    DAYS.push(Math.max(3, Math.round(32 + gauss(r) * 18 + (price > 600000 ? 20 : 0) - (nb === 'Lakeside' ? 8 : 0))));
  }
  return makeTable('Home sales', [
    col('Sold on', 'date', SOLD, { kind: 'date' }), col('Neighborhood', 'text', NB), col('Type', 'text', TYPE), col('Size (sq ft)', 'number', A, { kind: 'number', dec: 0 }),
    col('Bedrooms', 'number', BED, { kind: 'number', dec: 0 }, { role: 'dim' }), col('Bathrooms', 'number', BATH, { kind: 'number', dec: 0 }, { role: 'dim' }), col('Year built', 'number', YR, { kind: 'number', dec: 0 }, { role: 'dim' }),
    col('Garage', 'bool', GAR), col('Price', 'number', PR, { kind: 'currency', cur: '$', dec: 0 }), col('Days on market', 'number', DAYS, { kind: 'number', dec: 0 }),
  ]);
}

function budget() {
  const r = rng(42);
  const D = [], CAT = [], DESC = [], AMT = [], ACC = [], KIND = [];
  const add = (t, cat, desc, amt, acc, kind = 'Expense') => { D.push(t); CAT.push(cat); DESC.push(desc); AMT.push(round(amt, 2)); ACC.push(acc); KIND.push(kind); };
  for (let m = 0; m < 24; m++) {
    const y = 2025 + Math.floor(m / 12), mo = m % 12; const first = Date.UTC(y, mo, 1); const days = new Date(Date.UTC(y, mo + 1, 0)).getUTCDate();
    add(first, 'Income', 'Salary', 4200 + (y === 2026 ? 250 : 0), 'Checking', 'Income');
    if (r() < 0.35) add(first + 14 * DAY, 'Income', 'Freelance work', 300 + r() * 900, 'Checking', 'Income');
    add(first + DAY, 'Housing', 'Rent', 1450 + (y === 2026 ? 60 : 0), 'Checking');
    add(first + 5 * DAY, 'Bills', 'Electricity', 55 + (mo <= 1 || mo >= 10 ? 60 : mo >= 6 && mo <= 7 ? 35 : 0) + r() * 15, 'Checking');
    add(first + 8 * DAY, 'Bills', 'Phone and internet', 79.99, 'Credit card');
    add(first + 10 * DAY, 'Subscriptions', 'Streaming', 15.49, 'Credit card');
    add(first + 12 * DAY, 'Subscriptions', 'Gym', 39, 'Credit card');
    for (let k = 0; k < 8 + Math.floor(r() * 4); k++) add(first + Math.floor(r() * days) * DAY, 'Groceries', pickW(r, [['Supermarket', 6], ['Farmers market', 1], ['Corner shop', 2]]), 25 + r() * 95, pickW(r, [['Credit card', 3], ['Debit card', 2]]));
    for (let k = 0; k < 6 + Math.floor(r() * 6); k++) add(first + Math.floor(r() * days) * DAY, 'Eating out', pickW(r, [['Cafe', 4], ['Restaurant', 3], ['Takeaway', 3]]), 8 + r() * (mo === 11 ? 90 : 55), 'Credit card');
    for (let k = 0; k < 4; k++) add(first + Math.floor(r() * days) * DAY, 'Transport', pickW(r, [['Fuel', 3], ['Train ticket', 2], ['Parking', 1]]), 12 + r() * 50, 'Debit card');
    if (r() < 0.5) add(first + Math.floor(r() * days) * DAY, 'Fun', pickW(r, [['Concert', 1], ['Cinema', 2], ['Books', 2], ['Games', 1]]), 15 + r() * 80, 'Credit card');
    if (mo === 6 || (mo === 11 && y === 2025)) add(first + 15 * DAY, 'Travel', mo === 6 ? 'Summer trip' : 'Holiday flights', 650 + r() * 900, 'Credit card');
    if (mo === 10 || mo === 11) for (let k = 0; k < 3; k++) add(first + Math.floor(r() * days) * DAY, 'Gifts', 'Presents', 30 + r() * 120, 'Credit card');
    add(first + 25 * DAY, 'Savings', 'Transfer to savings', 400 + (y === 2026 ? 150 : 0), 'Checking', 'Savings');
  }
  const order = D.map((_, i) => i).sort((a, b) => D[a] - D[b]);
  const pick = (a) => order.map((i) => a[i]);
  return makeTable('Budget', [
    col('Date', 'date', pick(D), { kind: 'date' }), col('Type', 'text', pick(KIND)), col('Category', 'text', pick(CAT)), col('Description', 'text', pick(DESC)),
    col('Amount', 'number', pick(AMT), { kind: 'currency', cur: '$', dec: 2 }), col('Account', 'text', pick(ACC)),
  ]);
}

/**
 * The samples, each with a starter set of charts and a dashboard that the app builds when it is opened.
 * Chart specs use the same shape as charts made in the app.
 */
export const SAMPLES = [
  {
    id: 'coffee', name: 'Coffee shop sales', icon: 'shopping-cart', desc: 'Two years of orders at four cafés: products, stores, payment and time of day.', make: coffee,
    charts: [
      { name: 'Sales by month', type: 'line', x: { col: 'Time', part: 'month' }, y: [{ col: 'Total', agg: 'sum' }], color: { col: 'Store' } },
      { name: 'Top products', type: 'bar', x: { col: 'Product' }, y: [{ col: 'Total', agg: 'sum' }], sort: 'value-desc' },
      { name: 'Sales by category', type: 'donut', x: { col: 'Category' }, y: [{ col: 'Total', agg: 'sum' }] },
      { name: 'Busy hours', type: 'column', x: { col: 'Time', part: 'hourOfDay' }, y: [{ agg: 'count', as: 'Orders' }] },
      { name: 'Total sales', type: 'kpi', y: [{ col: 'Total', agg: 'sum' }], x: { col: 'Time', part: 'month' } },
      { name: 'Orders', type: 'kpi', y: [{ agg: 'count', as: 'Orders' }], x: { col: 'Time', part: 'month' } },
      { name: 'Average order', type: 'kpi', y: [{ col: 'Total', agg: 'avg' }], x: { col: 'Time', part: 'month' } },
    ],
    dashboard: { name: 'Café overview', filters: ['Store', 'Category'], layout: [[4, 0, 0, 4, 2], [5, 4, 0, 4, 2], [6, 8, 0, 4, 2], [0, 0, 2, 8, 4], [2, 8, 2, 4, 4], [1, 0, 6, 6, 4], [3, 6, 6, 6, 4]] },
  },
  {
    id: 'traffic', name: 'Website traffic', icon: 'activity', desc: 'Daily visits and sign-ups by channel and device for a year and a half, with a launch campaign.', make: traffic,
    charts: [
      { name: 'Visits over time', type: 'area', x: { col: 'Date', part: 'week' }, y: [{ col: 'Visits', agg: 'sum' }], color: { col: 'Channel' }, stack: 'stacked' },
      { name: 'Sign-ups by channel', type: 'bar', x: { col: 'Channel' }, y: [{ col: 'Sign-ups', agg: 'sum' }], sort: 'value-desc' },
      { name: 'Bounce rate by device', type: 'column', x: { col: 'Device' }, y: [{ col: 'Bounce rate', agg: 'avg' }] },
      { name: 'Visits', type: 'kpi', y: [{ col: 'Visits', agg: 'sum' }], x: { col: 'Date', part: 'month' } },
      { name: 'Sign-ups', type: 'kpi', y: [{ col: 'Sign-ups', agg: 'sum' }], x: { col: 'Date', part: 'month' } },
      { name: 'Visits forecast', type: 'line', x: { col: 'Date', part: 'month' }, y: [{ col: 'Visits', agg: 'sum' }], forecast: 6 },
    ],
    dashboard: { name: 'Traffic overview', filters: ['Channel', 'Device'], layout: [[3, 0, 0, 6, 2], [4, 6, 0, 6, 2], [0, 0, 2, 12, 4], [1, 0, 6, 4, 4], [2, 4, 6, 4, 4], [5, 8, 6, 4, 4]] },
  },
  {
    id: 'students', name: 'Student results', icon: 'notebook-pen', desc: 'Grades in six classes over two terms, with study hours and attendance.', make: students,
    charts: [
      { name: 'Study hours and exam score', type: 'scatter', x: { col: 'Study hours per week', bin: false }, y: [{ col: 'Exam', agg: 'none' }], color: { col: 'Class' }, trend: 'linear' },
      { name: 'Average exam by class', type: 'column', x: { col: 'Class' }, y: [{ col: 'Exam', agg: 'avg' }], sort: 'value-desc', ref: 'average' },
      { name: 'Grades', type: 'column', x: { col: 'Grade' }, y: [{ agg: 'count', as: 'Students' }] },
      { name: 'Exam scores', type: 'histogram', x: { col: 'Exam' } },
      { name: 'Pass rate', type: 'kpi', y: [{ col: 'Passed', agg: 'avg', as: 'Pass rate' }] },
    ],
    dashboard: { name: 'Class results', filters: ['Term', 'Class'], layout: [[4, 0, 0, 4, 2], [0, 4, 0, 8, 6], [1, 0, 2, 4, 4], [2, 0, 6, 6, 4], [3, 6, 6, 6, 4]] },
  },
  {
    id: 'homes', name: 'Home sales', icon: 'house', desc: 'Three years of home sales in six neighborhoods: size, rooms, age and price.', make: homes,
    charts: [
      { name: 'Price and size', type: 'scatter', x: { col: 'Size (sq ft)', bin: false }, y: [{ col: 'Price', agg: 'none' }], color: { col: 'Type' }, trend: 'linear' },
      { name: 'Median price by neighborhood', type: 'bar', x: { col: 'Neighborhood' }, y: [{ col: 'Price', agg: 'median' }], sort: 'value-desc' },
      { name: 'Prices', type: 'box', x: { col: 'Type' }, y: [{ col: 'Price', agg: 'none' }] },
      { name: 'Sales per quarter', type: 'column', x: { col: 'Sold on', part: 'quarter' }, y: [{ agg: 'count', as: 'Homes sold' }] },
      { name: 'Median price', type: 'kpi', y: [{ col: 'Price', agg: 'median' }] },
    ],
    dashboard: { name: 'Market overview', filters: ['Neighborhood', 'Type'], layout: [[4, 0, 0, 4, 2], [3, 4, 0, 8, 2], [0, 0, 2, 7, 5], [1, 7, 2, 5, 5], [2, 0, 7, 12, 4]] },
  },
  {
    id: 'budget', name: 'Personal budget', icon: 'briefcase', desc: 'Two years of income, bills and spending, by category and account.', make: budget,
    charts: [
      { name: 'Spending by category', type: 'treemap', x: { col: 'Category' }, y: [{ col: 'Amount', agg: 'sum' }], filters: [{ col: 'Type', op: 'is', values: ['Expense'] }] },
      { name: 'Income and spending', type: 'column', x: { col: 'Date', part: 'month' }, y: [{ col: 'Amount', agg: 'sum' }], color: { col: 'Type' }, stack: 'grouped' },
      { name: 'Eating out per month', type: 'line', x: { col: 'Date', part: 'month' }, y: [{ col: 'Amount', agg: 'sum' }], filters: [{ col: 'Category', op: 'is', values: ['Eating out'] }], ref: 'average' },
      { name: 'Spent', type: 'kpi', y: [{ col: 'Amount', agg: 'sum' }], filters: [{ col: 'Type', op: 'is', values: ['Expense'] }], x: { col: 'Date', part: 'month' } },
      { name: 'Saved', type: 'kpi', y: [{ col: 'Amount', agg: 'sum' }], filters: [{ col: 'Type', op: 'is', values: ['Savings'] }], x: { col: 'Date', part: 'month' } },
    ],
    dashboard: { name: 'Money overview', filters: ['Account'], layout: [[3, 0, 0, 6, 2], [4, 6, 0, 6, 2], [1, 0, 2, 12, 4], [0, 0, 6, 6, 5], [2, 6, 6, 6, 5]] },
  },
];
export const sampleById = (id) => SAMPLES.find((s) => s.id === id);
