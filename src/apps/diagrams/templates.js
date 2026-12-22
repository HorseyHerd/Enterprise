// Enterprise Diagrams: starting points. Each template builds a real, editable diagram (no pictures), written for
// this app; the words are placeholders to replace with your own.
import { newPage, newNode, newConn } from './model.js';
import { parseMermaidFlow, parseMermaidMind, parseOrgCSV, buildFlow, buildTree, buildOrg } from './io.js';
import { themeById } from './themes.js';
import { fitNode, approxMeasure } from './text.js';
import { tidy } from './layout.js';

const flow = (src, o) => { const g = parseMermaidFlow(src); const r = buildFlow(g, o); return { pages: [r.page], flow: r.dir }; };
function placed(list, o, page = newPage()) { // [shape, props] with x/y given; fits text
  const T = themeById(o.theme); const out = [];
  for (const [shape, p] of list) { const n = newNode(shape, p); if (!p.w && !p.h) fitNode(n, T, o.measure || approxMeasure); page.items.push(n); out.push(n); }
  return { page, nodes: out };
}
const link = (page, a, b, p = {}) => { const c = newConn(a.id, b.id, p); page.conns.push(c); return c; };

export const TEMPLATES = [
  { id: 'blank', name: 'Blank', icon: 'square-dashed', desc: 'An empty page', build: () => ({ pages: [newPage()] }) },
  { id: 'flowchart', name: 'Flowchart', icon: 'workflow', desc: 'Steps, a decision and a loop', build: (o) => flow(`flowchart TD
    A([Start]) --> B[Receive the request]
    B --> C{Is it complete?}
    C -->|Yes| D[Review and approve]
    C -->|No| E[Ask for missing details]
    E --> B
    D --> F[Tell the requester]
    F --> G([End])`, o) },
  { id: 'decision', name: 'Decision tree', icon: 'git-fork', desc: 'Questions that lead to answers', build: (o) => flow(`flowchart TD
    A{Is it urgent?} -->|Yes| B{Is it important?}
    A -->|No| C{Is it important?}
    B -->|Yes| D([Do it now])
    B -->|No| E([Hand it to someone])
    C -->|Yes| F([Plan a time for it])
    C -->|No| G([Drop it])
    style D fill:#dcfce7
    style G fill:#fee2e2`, o) },
  { id: 'mindmap', name: 'Mind map', icon: 'brain', desc: 'Ideas branching from one topic', build: (o) => { const page = newPage(); buildTree(parseMermaidMind(`mindmap
  root((Project kickoff))
    Goals
      What success looks like
      Must-haves
    Team
      Who does what
      Who decides
    Timeline
      Key dates
      Milestones
    Risks
      What could go wrong
      Plan B
    Ideas
      Quick wins
      Later`), { ...o, page }); return { pages: [page] }; } },
  { id: 'org', name: 'Org chart', icon: 'network', desc: 'Who reports to whom', build: (o) => ({ pages: [buildOrg(parseOrgCSV(`Name,Title,Manager
Alex Rivera,Chief Executive,
Sam Lee,Head of Product,Alex Rivera
Jordan Kim,Head of Engineering,Alex Rivera
Taylor Moss,Head of Sales,Alex Rivera
Riley Chen,Designer,Sam Lee
Casey Park,Product Manager,Sam Lee
Morgan Diaz,Engineer,Jordan Kim
Jamie Fox,Engineer,Jordan Kim
Avery Gold,Engineer,Jordan Kim
Quinn Shaw,Account Manager,Taylor Moss`), o).page] }) },
  { id: 'swimlane', name: 'Swimlane process', icon: 'rows-3', desc: 'Who does each step', build: (o) => {
    const page = newPage(); const pool = newNode('pool', { x: 0, y: 0, w: 1060, h: 450, text: '', lanes: [{ name: 'Customer' }, { name: 'Sales' }, { name: 'Warehouse' }] }); page.items.push(pool);
    const { nodes: [a, b, c, d, e, f] } = placed([
      ['terminator', { x: 70, y: 47, w: 140, h: 56, text: 'Place an order' }], ['rect', { x: 260, y: 190, w: 150, h: 70, text: 'Check the order' }],
      ['diamond', { x: 470, y: 180, w: 140, h: 90, text: 'Paid?' }], ['rect', { x: 670, y: 340, w: 150, h: 70, text: 'Pack the items' }],
      ['rect', { x: 870, y: 340, w: 150, h: 70, text: 'Ship the order' }], ['terminator', { x: 875, y: 47, w: 140, h: 56, text: 'Receive the order' }],
    ], o, page);
    link(page, a, b); link(page, b, c); link(page, c, d, { text: 'Yes' }); link(page, c, a, { text: 'No: send a reminder' }); link(page, d, e); link(page, e, f);
    return { pages: [page], flow: 'LR' };
  } },
  { id: 'network', name: 'Network', icon: 'server', desc: 'Servers, users and the internet', build: (o) => {
    const page = newPage(); const zone = newNode('groupbox', { x: 230, y: 250, w: 520, h: 330, text: 'Private network' }); page.items.push(zone);
    const I = (icon, text, x, y, tone) => ['icon', { icon, text, x, y, w: 64, h: 64, ...(tone ? { tone } : {}) }];
    const { nodes: [users, net, fw, lb, w1, w2, db, cache] } = placed([I('users', 'Users', 458, 0), I('globe', 'Internet', 458, 140, 'blue'), I('shield', 'Firewall', 458, 290, 'red'), I('split', 'Load balancer', 458, 400),
      I('server', 'Web server 1', 300, 490), I('server', 'Web server 2', 616, 490), I('database', 'Database', 300, 660, 'purple'), I('memory-stick', 'Cache', 616, 660, 'teal')], o, page);
    zone.h = 470;
    link(page, users, net); link(page, net, fw); link(page, fw, lb); link(page, lb, w1); link(page, lb, w2); link(page, w1, db); link(page, w2, db); link(page, w1, cache, { dash: 'dash' }); link(page, w2, cache, { dash: 'dash' });
    return { pages: [page] };
  } },
  { id: 'sitemap', name: 'Website map', icon: 'folder-tree', desc: 'Pages of a website', build: (o) => flow(`flowchart TD
    H[Home] --> A[About us]
    H --> P[Products]
    H --> B[Blog]
    H --> C[Contact]
    P --> P1[Product one]
    P --> P2[Product two]
    P --> PR[Pricing]
    A --> T[Our team]
    B --> B1[Latest posts]`, o) },
  { id: 'er', name: 'Database', icon: 'database', desc: 'Tables and how they link', build: (o) => {
    const { page, nodes: [cu, or, oi, pr] } = placed([
      ['entity', { x: 0, y: 0, text: 'Customer\n---\nid: int PK\nname: text\nemail: text UK\ncreated: date' }],
      ['entity', { x: 360, y: 0, tone: 'purple', text: 'Order\n---\nid: int PK\ncustomer_id: int FK\nplaced: date\ntotal: money' }],
      ['entity', { x: 360, y: 260, tone: 'teal', text: 'Order item\n---\nid: int PK\norder_id: int FK\nproduct_id: int FK\nquantity: int' }],
      ['entity', { x: 0, y: 260, tone: 'orange', text: 'Product\n---\nid: int PK\nname: text\nprice: money' }]], o);
    link(page, cu, or, { start: 'only-one', end: 'zero-many', text: 'places' }); link(page, or, oi, { start: 'only-one', end: 'one-many', text: 'contains' }); link(page, pr, oi, { start: 'only-one', end: 'zero-many', text: 'appears in' });
    return { pages: [page] };
  } },
  { id: 'uml', name: 'Class diagram', icon: 'boxes', desc: 'Classes and how they relate', build: (o) => {
    const { page, nodes: [an, dog, cat, ow] } = placed([
      ['class', { x: 230, y: 0, text: '«abstract»\nAnimal\n---\n# name: string\n# age: int\n---\n+ speak(): string' }],
      ['class', { x: 60, y: 270, text: 'Dog\n---\n- breed: string\n---\n+ speak(): string\n+ fetch()' }],
      ['class', { x: 400, y: 270, text: 'Cat\n---\n- indoor: bool\n---\n+ speak(): string' }],
      ['class', { x: 690, y: 20, text: 'Owner\n---\n+ name: string\n---\n+ adopt(a: Animal)' }]], o);
    link(page, dog, an, { end: 'triangle' }); link(page, cat, an, { end: 'triangle' }); link(page, ow, an, { start: 'diamond-o', end: 'open', text: 'has 0..*' });
    return { pages: [page] };
  } },
  { id: 'state', name: 'States', icon: 'git-commit-horizontal', desc: 'States and what changes them', build: (o) => {
    const { page, nodes: [st, idle, run, pause, done] } = placed([['dot', { x: 0, y: 103 }], ['rounded', { x: 100, y: 90, w: 140, h: 56, r: 18, text: 'Idle' }], ['rounded', { x: 340, y: 90, w: 140, h: 56, r: 18, text: 'Running' }], ['rounded', { x: 340, y: 260, w: 140, h: 56, r: 18, text: 'Paused' }], ['target', { x: 620, y: 101 }]], o);
    link(page, st, idle); link(page, idle, run, { text: 'start' }); link(page, run, pause, { text: 'pause' }); link(page, pause, run, { text: 'resume' }); link(page, run, done, { text: 'finish' }); link(page, pause, idle, { text: 'stop' });
    return { pages: [page], flow: 'LR' };
  } },
  { id: 'brainstorm', name: 'Brainstorm', icon: 'sticky-note', desc: 'Sticky notes in groups', build: (o) => {
    const page = newPage(); const f1 = newNode('frame', { x: 0, y: 0, w: 590, h: 440, text: 'Ideas' }), f2 = newNode('frame', { x: 640, y: 0, w: 400, h: 440, text: 'Questions', tone: 'purple' }); page.items.push(f1, f2);
    const S = (x, y, text, tone = 'yellow') => ['sticky', { x, y, w: 160, h: 160, text, tone }];
    placed([S(30, 60, 'Write your idea here'), S(215, 60, 'One idea per note', 'green'), S(400, 60, 'Group similar ideas', 'blue'), S(30, 250, 'Vote with a dot', 'pink'), S(215, 250, 'Keep it short', 'orange'),
      S(670, 60, 'What problem are we solving?', 'purple'), S(855, 60, 'Who is it for?', 'purple'), S(670, 250, 'How will we know it worked?', 'purple')], { ...o }, page);
    return { pages: [page] };
  } },
  { id: 'swot', name: 'SWOT', icon: 'grid-2x2', desc: 'Strengths, weaknesses, opportunities, threats', build: (o) => {
    const page = newPage(); const F = (x, y, text, tone) => newNode('frame', { x, y, w: 420, h: 300, text, tone });
    page.items.push(F(0, 0, 'Strengths', 'green'), F(440, 0, 'Weaknesses', 'orange'), F(0, 320, 'Opportunities', 'blue'), F(440, 320, 'Threats', 'red'));
    const S = (x, y, text, tone) => ['sticky', { x, y, w: 170, h: 110, text, tone }];
    placed([S(25, 60, 'What we do well', 'green'), S(215, 60, 'What makes us different', 'green'), S(465, 60, 'Where we fall short', 'orange'), S(655, 60, 'What others do better', 'orange'),
      S(25, 380, 'Trends we can use', 'blue'), S(215, 380, 'Gaps in the market', 'blue'), S(465, 380, 'What could hurt us', 'red'), S(655, 380, 'What competitors are doing', 'red')], o, page);
    return { pages: [page] };
  } },
  { id: 'userflow', name: 'App screens', icon: 'smartphone', desc: 'Screens of an app and how they link', build: (o) => {
    const page = newPage(); const P = (x, text) => newNode('phone', { x, y: 0, w: 210, h: 420, text }); const p1 = P(0, 'Sign in'), p2 = P(330, 'Home'), p3 = P(660, 'Settings'); page.items.push(p1, p2, p3);
    const { nodes } = placed([
      ['field', { x: 22, y: 90, w: 166, h: 38, text: 'Email address' }], ['field', { x: 22, y: 140, w: 166, h: 38, text: 'Password' }], ['button', { x: 22, y: 200, w: 166, h: 42, text: 'Sign in' }], ['checkbox', { x: 22, y: 256, w: 166, h: 28, text: 'Remember me' }],
      ['avatar', { x: 352, y: 76, w: 48, h: 48 }], ['text', { x: 410, y: 86, w: 110, h: 28, text: 'Hi there!', bold: true, align: 'left' }], ['card', { x: 352, y: 140, w: 166, h: 110, text: 'Today' }], ['lines', { x: 366, y: 184, w: 138, h: 40 }], ['button', { x: 352, y: 270, w: 166, h: 40, text: 'Open settings', strong: false }],
      ['switch', { x: 682, y: 90, w: 166, h: 28, text: 'Notifications' }], ['switch', { x: 682, y: 130, w: 166, h: 28, text: 'Dark mode' }], ['select', { x: 682, y: 176, w: 166, h: 38, text: 'Language' }], ['button', { x: 682, y: 350, w: 166, h: 40, text: 'Sign out', tone: 'red' }]], o, page);
    link(page, nodes[2], p2, { text: 'signed in' }); link(page, nodes[8], p3); link(page, nodes[12], p1, { text: 'sign out', dash: 'dash' });
    return { pages: [page] };
  } },
  { id: 'roadmap', name: 'Roadmap', icon: 'milestone', desc: 'Stages from now to later', build: (o) => {
    const T = ['Q1: Research', 'Q2: Build', 'Q3: Test', 'Q4: Launch'], tones = ['blue', 'purple', 'orange', 'green'];
    const list = T.flatMap((t, i) => [['chevron', { x: i * 230, y: 0, w: 240, h: 64, text: t, tone: tones[i], strong: true, bold: true }], ['note', { x: i * 230 + 30, y: 100, w: 170, h: 110, text: ['Talk to 10 users\nList the must-haves', 'First version\nWeekly demos', 'Beta with 50 people\nFix what they find', 'Announce it\nTrain support'][i], tone: tones[i] }]]);
    return { pages: [placed(list, o).page] };
  } },
];
export const templateById = (id) => TEMPLATES.find((t) => t.id === id) || null;
/** Builds a template into pages (layout included). */
export function buildTemplate(t, { theme = 'clean', measure = approxMeasure } = {}) {
  const r = t.build({ theme, measure }); for (const pg of r.pages) if (t.tidy) tidy(pg, { dir: r.flow || 'TB' });
  return r;
}
