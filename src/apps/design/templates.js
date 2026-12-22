// Enterprise Design: ready-made designs to start from. Every template is ordinary items (text, shapes, icons,
// photo frames), so anything in it can be changed. Photo frames are empty: drop a photo on one to fill it.
import * as M from './model.js';

const solid = M.solid;
const T = (text, x, y, w, { color, ...o } = {}) => M.newItem('text', { text, x, y, w, h: (o.size || 40) * (o.lineHeight || 1.2), font: 'Inter', weight: 400, size: 40, ...o, fill: o.fill || solid(color || '#16181d') });
const S = (shape, x, y, w, h, { color, ...o } = {}) => M.newItem('shape', { shape, x, y, w, h, ...o, fill: o.fill || solid(color || '#4f86ff') });
const I = (icon, x, y, size, color, o = {}) => M.newItem('icon', { icon, x, y, w: size, h: size, color, sw: 2, ...o });
const F = (x, y, w, h, o = {}) => M.newItem('image', { x, y, w, h, ...o });
const L = (x1, y1, x2, y2, color, width = 2, o = {}) => M.normalizeLine(M.newItem('line', { x: 0, y: 0, pts: [[x1, y1], [x2, y2]], stroke: { color, width, dash: 'solid' }, ...o }));
const outline = (color, width) => ({ fill: { type: 'none' }, stroke: { color, width, dash: 'solid' } });
const page = (w, h, bg, items) => ({ ...M.newPage(w, h), bg: typeof bg === 'string' ? solid(bg) : bg, items });
const center = (text, y, W, o) => T(text, 0, y, W, { align: 'center', ...o });

export const TEMPLATE_CATEGORIES = [['all', 'All'], ['social', 'Social media'], ['video', 'Thumbnails'], ['print', 'Posters and flyers'], ['card', 'Cards and invitations'], ['brand', 'Logos'], ['other', 'Banners and slides']];

export const TEMPLATES = [
  { id: 'big-sale', name: 'Big sale', cat: 'social', format: 'ig-post', tags: 'sale discount shop store offer promo', build: () => page(1080, 1080, M.linear(120, '#f7256f', '#ff7a45'), [
    S('ellipse', -160, -160, 520, 520, { color: '#ffffff', opacity: 0.12 }),
    S('ellipse', 760, 700, 480, 480, { color: '#ffffff', opacity: 0.1 }),
    S('ring', 850, 110, 130, 130, { color: '#ffffff', opacity: 0.4, inner: 0.72 }),
    center('WEEKEND ONLY', 250, 1080, { font: 'Montserrat', weight: 700, size: 34, spacing: 0.3, color: '#ffffff' }),
    center('BIG SALE', 300, 1080, { font: 'Anton', size: 230, lineHeight: 1.05, color: '#ffffff', shadow: { kind: 'drop', x: 0, y: 14, blur: 30, color: '#7a0030', opacity: 0.35 } }),
    S('rect', 290, 600, 500, 110, { color: '#ffffff', radius: 55 }),
    T('UP TO 50% OFF', 290, 627, 500, { font: 'Montserrat', weight: 800, size: 46, align: 'center', color: '#f7256f' }),
    center('Shop online or in store', 800, 1080, { font: 'Montserrat', weight: 500, size: 30, color: '#ffffffe6' }),
    S('burst', 70, 760, 190, 190, { color: '#ffe066', points: 16, inner: 0.8, rot: -12 }),
    T('NEW', 70, 823, 190, { font: 'Anton', size: 54, align: 'center', color: '#f7256f', rot: -12 }),
  ]) },
  { id: 'quote', name: 'Quote', cat: 'social', format: 'ig-post', tags: 'quote saying words inspiration motivation', build: () => page(1080, 1080, '#f4efe6', [
    S('rect', 50, 50, 980, 980, outline('#d9cfbf', 2)),
    I('quote', 450, 190, 180, '#c8553d', { sw: 1.5 }),
    T('Good design is a quiet kind of confidence.', 130, 420, 820, { font: 'Playfair Display', italic: true, size: 64, lineHeight: 1.25, align: 'center', color: '#2b2621' }),
    L(500, 640, 580, 640, '#c8553d', 4),
    center('YOUR NAME', 672, 1080, { font: 'Montserrat', weight: 600, size: 26, spacing: 0.25, color: '#6d6359' }),
  ]) },
  { id: 'new-arrival', name: 'New arrival', cat: 'social', format: 'ig-post', tags: 'product shop fashion collection photo store', build: () => page(1080, 1080, '#eef1f6', [
    F(0, 0, 540, 1080),
    S('rect', 620, 300, 120, 46, { color: '#1f2937', radius: 23 }),
    T('NEW', 620, 310, 120, { font: 'Montserrat', weight: 700, size: 22, spacing: 0.2, align: 'center', color: '#ffffff' }),
    T('Spring\nCollection', 620, 372, 420, { font: 'DM Serif Display', size: 88, lineHeight: 1.05, color: '#111827' }),
    T('Light layers and fresh colors for the new season.', 620, 600, 380, { size: 26, lineHeight: 1.45, color: '#4b5563' }),
    S('rect', 620, 770, 250, 72, { color: '#111827', radius: 36 }),
    T('Shop now', 620, 790, 250, { weight: 600, size: 26, align: 'center', color: '#ffffff' }),
    S('ellipse', 450, 830, 180, 180, { color: '#f59e0b' }),
    T('from', 450, 870, 180, { weight: 600, size: 20, align: 'center', color: '#ffffff' }),
    T('$49', 450, 892, 180, { font: 'Anton', size: 66, align: 'center', color: '#ffffff' }),
  ]) },
  { id: 'hiring', name: 'We’re hiring', cat: 'social', format: 'ig-post', tags: 'job hiring career work team recruit', build: () => page(1080, 1080, '#fef3c7', [
    S('ellipse', 610, 130, 560, 560, { color: '#fbbf24' }),
    I('briefcase', 780, 300, 220, '#1c1917', { sw: 1.5 }),
    T('We’re\nhiring!', 90, 170, 700, { font: 'Nunito', weight: 900, size: 150, lineHeight: 0.95, color: '#1c1917' }),
    T('Join our team as a', 90, 520, 700, { size: 34, color: '#44403c' }),
    T('Graphic Designer', 90, 570, 900, { font: 'Nunito', weight: 900, size: 66, color: '#1c1917' }),
    S('rect', 90, 730, 330, 86, { color: '#1c1917', radius: 43 }),
    T('Apply now', 90, 754, 330, { weight: 700, size: 32, align: 'center', color: '#fef3c7' }),
    T('Send your portfolio to jobs@example.com', 90, 900, 900, { size: 28, color: '#57534e' }),
  ]) },
  { id: 'webinar', name: 'Webinar', cat: 'social', format: 'ig-portrait', tags: 'event webinar live online talk class course', build: () => page(1080, 1350, '#0b1020', [
    S('blob', 560, -160, 700, 700, { fill: M.radial('#6d5dfccc', '#6d5dfc00'), seed: 'w1' }),
    S('blob', -260, 860, 760, 760, { fill: M.radial('#22d3ee99', '#22d3ee00'), seed: 'w2' }),
    S('rect', 90, 160, 300, 58, { fill: solid('#ffffff14'), stroke: { color: '#ffffff33', width: 1.5, dash: 'solid' }, radius: 29 }),
    S('ellipse', 114, 182, 14, 14, { color: '#ff4d5e' }),
    T('LIVE WEBINAR', 140, 174, 240, { font: 'Space Grotesk', weight: 600, size: 24, spacing: 0.12, color: '#ffffff' }),
    T('Design systems that scale', 90, 270, 900, { font: 'Space Grotesk', weight: 700, size: 112, lineHeight: 1.0, color: '#ffffff' }),
    T('Learn how small teams build consistent products faster.', 90, 530, 760, { size: 34, lineHeight: 1.4, color: '#aab3c5' }),
    I('calendar', 90, 700, 44, '#8b9cff'), T('Thursday, March 12', 152, 703, 700, { weight: 600, size: 34, color: '#ffffff' }),
    I('clock', 90, 776, 44, '#8b9cff'), T('6:00 PM · 45 minutes', 152, 779, 700, { weight: 600, size: 34, color: '#ffffff' }),
    I('user', 90, 852, 44, '#8b9cff'), T('Hosted by Your Name', 152, 855, 700, { weight: 600, size: 34, color: '#ffffff' }),
    S('rect', 90, 1000, 380, 100, { fill: M.linear(0, '#6d5dfc', '#22d3ee'), radius: 50 }),
    T('Save your seat', 90, 1029, 380, { weight: 700, size: 35, align: 'center', color: '#ffffff' }),
    T('Free · Online · Link in bio', 90, 1180, 700, { size: 28, color: '#7c879c' }),
  ]) },
  { id: 'tips-story', name: 'Tips list', cat: 'social', format: 'story', tags: 'tips list steps how to advice story health', build: () => {
    const items = [
      ['Keep a schedule', 'Same bedtime, even on weekends.', '#ff8fab', 'calendar'], ['Cut late caffeine', 'No coffee after 2 PM.', '#ffb703', 'coffee'],
      ['Dim the screens', 'Put your phone away an hour before bed.', '#8ecae6', 'moon'], ['Cool, dark room', 'Around 18 °C (65 °F) suits most people.', '#90be6d', 'snowflake'],
      ['Wind down', 'Read, stretch or breathe slowly.', '#b392f0', 'heart'],
    ];
    const rows = items.flatMap(([t, d, c], i) => { const y = 720 + i * 196; return [S('ellipse', 100, y, 112, 112, { color: c }), T(String(i + 1), 100, y + 22, 112, { font: 'Nunito', weight: 900, size: 56, align: 'center', color: '#ffffff' }), T(t, 250, y + 6, 740, { font: 'Nunito', weight: 800, size: 46, color: '#1f2a44' }), T(d, 250, y + 64, 740, { font: 'Nunito', weight: 500, size: 32, color: '#6b7280' })]; });
    return page(1080, 1920, '#fdf6ec', [
      S('blob', 640, -180, 600, 600, { color: '#ffd6a5', seed: 't1' }), S('ellipse', -140, 1560, 440, 440, { color: '#caffbf', opacity: 0.8 }),
      T('5 tips for\nbetter sleep', 100, 240, 880, { font: 'Nunito', weight: 900, size: 124, lineHeight: 1.02, color: '#1f2a44' }),
      T('Small habits, big difference.', 100, 520, 880, { font: 'Nunito', weight: 600, size: 44, color: '#6b7280' }),
      ...rows,
      center('@yourname', 1760, 1080, { font: 'Nunito', weight: 800, size: 38, color: '#1f2a44' }),
    ]);
  } },
  { id: 'flash-sale-story', name: 'Flash sale', cat: 'social', format: 'story', tags: 'sale flash discount offer story promo shop', build: () => page(1080, 1920, '#ffd43b', [
    center('FLASH SALE', 140, 1080, { font: 'Bebas Neue', size: 200, lineHeight: 1, color: '#111111' }),
    center('24 HOURS ONLY', 360, 1080, { font: 'Montserrat', weight: 800, size: 44, spacing: 0.3, color: '#111111' }),
    S('burst', 140, 480, 800, 800, { color: '#ff3d3d', points: 20, inner: 0.84 }),
    center('40%', 610, 1080, { font: 'Anton', size: 300, lineHeight: 1, color: '#ffffff' }),
    center('OFF', 920, 1080, { font: 'Anton', size: 130, lineHeight: 1, color: '#ffffff' }),
    S('rect', 240, 1420, 600, 124, { color: '#111111', radius: 62 }),
    T('SHOP NOW', 240, 1452, 600, { font: 'Montserrat', weight: 800, size: 50, spacing: 0.15, align: 'center', color: '#ffd43b' }),
    I('chevrons-up', 500, 1600, 80, '#111111', { sw: 2.5 }),
    center('Swipe up', 1690, 1080, { font: 'Montserrat', weight: 600, size: 34, color: '#111111' }),
  ]) },
  { id: 'yt-challenge', name: '30-day challenge', cat: 'video', format: 'yt-thumb', tags: 'youtube thumbnail video vlog challenge face photo', build: () => page(1280, 720, M.linear(110, '#00c6ff', '#0072ff'), [
    S('ellipse', 700, 40, 640, 640, { color: '#ffffff', opacity: 0.14 }),
    F(760, 90, 540, 540, { mask: 'ellipse', stroke: { color: '#ffffff', width: 14, dash: 'solid' } }),
    T('I TRIED IT\nFOR 30 DAYS', 60, 140, 760, { font: 'Anton', size: 132, lineHeight: 1.0, color: '#ffffff', stroke: { color: '#001a4d', width: 12, dash: 'solid' }, shadow: { kind: 'drop', x: 8, y: 10, blur: 0, color: '#001a4d', opacity: 1 } }),
    S('arrow', 600, 470, 210, 115, { color: '#ffe600', rot: -18, stroke: { color: '#001a4d', width: 6, dash: 'solid' } }),
    S('burst', 60, 500, 180, 180, { color: '#ff2d55', points: 16, inner: 0.78, rot: -10 }),
    T('WOW', 60, 562, 180, { font: 'Anton', size: 50, align: 'center', color: '#ffffff', rot: -10 }),
  ]) },
  { id: 'yt-tutorial', name: 'Tutorial', cat: 'video', format: 'yt-thumb', tags: 'youtube thumbnail tutorial how to course lesson', build: () => page(1280, 720, '#0f0f13', [
    S('ellipse', 560, -300, 1000, 1000, { fill: M.radial('#7c3aed80', '#7c3aed00') }),
    S('rect', 80, 168, 176, 52, { color: '#7c3aed', radius: 26 }),
    T('HOW TO', 80, 180, 176, { font: 'Montserrat', weight: 800, size: 24, spacing: 0.15, align: 'center', color: '#ffffff' }),
    T('Edit like\na pro', 80, 240, 720, { font: 'Montserrat', weight: 900, size: 142, lineHeight: 0.95, fill: M.linear(90, '#ffffff', '#c4b5fd') }),
    S('rect', 850, 170, 340, 340, { fill: M.linear(45, '#7c3aed', '#ec4899'), radius: 80, shadow: { kind: 'glow', x: 0, y: 0, blur: 60, color: '#ec4899', opacity: 0.55 } }),
    I('wand-sparkles', 935, 255, 170, '#ffffff', { sw: 1.6 }),
    T('in 10 minutes', 80, 575, 720, { font: 'Montserrat', weight: 600, size: 42, color: '#a1a1aa' }),
  ]) },
  { id: 'festival', name: 'Music festival', cat: 'print', format: 'a3', tags: 'poster music festival concert event summer party', build: () => page(1123, 1587, M.linear(90, '#160c33', '#5b1a6e', '#ff7a45'), [
    center('SUMMER\nSOUND', 110, 1123, { font: 'Bebas Neue', size: 260, lineHeight: 0.88, spacing: 0.03, color: '#ffffff' }),
    S('ellipse', 311, 560, 500, 500, { fill: M.linear(90, '#ffd166', '#ff5e62'), shadow: { kind: 'glow', x: 0, y: 0, blur: 90, color: '#ff9e5e', opacity: 0.55 } }),
    S('triangle', -140, 830, 760, 470, { color: '#2a1550' }),
    S('triangle', 380, 760, 860, 540, { color: '#1f1040' }),
    S('rect', 0, 1180, 1123, 407, { color: '#140a2e' }),
    S('triangle', 140, 1000, 640, 200, { color: '#140a2e' }),
    center('FRIDAY · SATURDAY · SUNDAY', 1232, 1123, { font: 'Montserrat', weight: 700, size: 30, spacing: 0.3, color: '#ffd166' }),
    center('Artist One · Artist Two · Artist Three\nArtist Four · Artist Five · Artist Six', 1296, 1123, { font: 'Montserrat', weight: 800, size: 42, lineHeight: 1.5, color: '#ffffff' }),
    center('AUG 14–16 · RIVERSIDE PARK', 1470, 1123, { font: 'Montserrat', weight: 600, size: 32, spacing: 0.2, color: '#ffffffcc' }),
  ]) },
  { id: 'business-flyer', name: 'Business flyer', cat: 'print', format: 'a4', tags: 'flyer business service agency marketing company', build: () => {
    const rows = [['Brand design', 'Logos, colors and a look people remember.'], ['Social media', 'Posts and ads that bring in customers.'], ['Websites', 'Fast, simple sites that work on every phone.']];
    return page(794, 1123, '#ffffff', [
      S('rect', 0, 0, 794, 430, { color: '#1e3a8a' }),
      S('ellipse', 520, -140, 440, 440, { color: '#2563eb', opacity: 0.55 }),
      T('Grow your business with us', 60, 110, 360, { font: 'Montserrat', weight: 800, size: 50, lineHeight: 1.1, color: '#ffffff' }),
      T('Marketing, design and strategy for small teams.', 60, 310, 340, { size: 18, lineHeight: 1.5, color: '#c7d2fe' }),
      F(440, 230, 294, 330, { radius: 20, shadow: { kind: 'drop', x: 0, y: 14, blur: 30, color: '#0f172a', opacity: 0.25 } }),
      T('What we do', 60, 610, 600, { font: 'Montserrat', weight: 800, size: 30, color: '#1e3a8a' }),
      ...rows.flatMap(([t, d], i) => { const y = 672 + i * 100; return [I('circle-check', 60, y, 36, '#2563eb'), T(t, 112, y - 2, 600, { font: 'Montserrat', weight: 700, size: 22, color: '#111827' }), T(d, 112, y + 30, 600, { size: 16, color: '#6b7280' })]; }),
      S('rect', 0, 1003, 794, 120, { color: '#f1f5f9' }),
      I('phone', 60, 1051, 22, '#1e3a8a'), T('(555) 123-4567', 90, 1052, 190, { size: 15, color: '#334155' }),
      I('mail', 280, 1051, 22, '#1e3a8a'), T('hello@example.com', 310, 1052, 210, { size: 15, color: '#334155' }),
      I('globe', 540, 1051, 22, '#1e3a8a'), T('www.example.com', 570, 1052, 190, { size: 15, color: '#334155' }),
    ]);
  } },
  { id: 'gallery-poster', name: 'Minimal poster', cat: 'print', format: 'a3', tags: 'poster exhibition art gallery minimal swiss typography event', build: () => page(1123, 1587, '#f2efe9', [
    T('24', 60, 60, 900, { font: 'DM Serif Display', size: 640, lineHeight: 1, color: '#1a1a1a', autoW: true }),
    S('ellipse', 930, 140, 120, 120, { color: '#e63946' }),
    L(70, 780, 1053, 780, '#1a1a1a', 3),
    T('EXHIBITION', 70, 820, 900, { font: 'Montserrat', weight: 700, size: 30, spacing: 0.4, color: '#1a1a1a' }),
    T('Form & Light', 70, 870, 1000, { font: 'DM Serif Display', size: 120, color: '#1a1a1a' }),
    T('Photographs by Your Name', 70, 1030, 900, { size: 32, color: '#555555' }),
    T('OPENING', 70, 1380, 440, { font: 'Montserrat', weight: 700, size: 20, spacing: 0.3, color: '#1a1a1a' }),
    T('March 24, 7 PM', 70, 1414, 440, { size: 28, color: '#1a1a1a' }),
    T('VENUE', 560, 1380, 480, { font: 'Montserrat', weight: 700, size: 20, spacing: 0.3, color: '#1a1a1a' }),
    T('Gallery Name, Your City', 560, 1414, 480, { size: 28, color: '#1a1a1a' }),
  ]) },
  { id: 'card-dark', name: 'Business card, dark', cat: 'card', format: 'card', tags: 'business card contact name dark modern', build: () => page(336, 192, '#111827', [
    S('rect', 0, 0, 8, 192, { fill: M.linear(90, '#22d3ee', '#6366f1') }),
    T('Your Name', 28, 32, 220, { font: 'Montserrat', weight: 700, size: 22, color: '#ffffff' }),
    T('Product Designer', 28, 62, 220, { size: 12, spacing: 0.05, color: '#9ca3af' }),
    L(28, 92, 120, 92, '#374151', 1),
    I('phone', 28, 106, 12, '#22d3ee'), T('(555) 123-4567', 46, 105, 200, { size: 11, color: '#e5e7eb' }),
    I('mail', 28, 126, 12, '#22d3ee'), T('you@example.com', 46, 125, 200, { size: 11, color: '#e5e7eb' }),
    I('globe', 28, 146, 12, '#22d3ee'), T('www.example.com', 46, 145, 200, { size: 11, color: '#e5e7eb' }),
    S('polygon', 254, 30, 54, 54, { sides: 6, ...outline('#22d3ee', 2) }),
    T('Y', 254, 43, 54, { font: 'Montserrat', weight: 800, size: 22, align: 'center', color: '#22d3ee' }),
  ]) },
  { id: 'card-elegant', name: 'Business card, elegant', cat: 'card', format: 'card', tags: 'business card contact name elegant classic gold', build: () => page(336, 192, '#fbf8f3', [
    S('rect', 10, 10, 316, 172, outline('#c9a96e', 1)),
    center('YOUR NAME', 56, 336, { font: 'Cinzel', weight: 700, size: 22, spacing: 0.12, color: '#2d2a26' }),
    L(138, 96, 198, 96, '#c9a96e', 1.5),
    center('Interior Designer', 104, 336, { font: 'Lora', italic: true, size: 13, color: '#6b645a' }),
    center('you@example.com · (555) 123-4567', 140, 336, { size: 10, color: '#6b645a' }),
  ]) },
  { id: 'invitation', name: 'Invitation', cat: 'card', format: 'invite', tags: 'invitation wedding party celebrate event rsvp', build: () => page(480, 672, '#fffaf5', [
    S('rect', 20, 20, 440, 632, outline('#d8a7a7', 1.5)),
    S('rect', 28, 28, 424, 616, outline('#d8a7a7', 0.75)),
    I('flower-2', 210, 72, 60, '#c97c7c', { sw: 1.25 }),
    center('You’re invited', 148, 480, { font: 'Great Vibes', size: 66, color: '#a65d5d' }),
    center('TO CELEBRATE', 250, 480, { font: 'Montserrat', weight: 600, size: 13, spacing: 0.4, color: '#6b5b5b' }),
    center('Emma & Liam', 280, 480, { font: 'Playfair Display', size: 42, color: '#2f2626' }),
    L(200, 352, 280, 352, '#d8a7a7', 1),
    center('SATURDAY, JUNE 20\nAT FOUR O’CLOCK', 376, 480, { font: 'Montserrat', weight: 600, size: 14, spacing: 0.25, lineHeight: 1.8, color: '#6b5b5b' }),
    center('The Garden House\n12 Rose Lane, Springfield', 450, 480, { font: 'Lora', italic: true, size: 17, lineHeight: 1.5, color: '#6b5b5b' }),
    center('KINDLY REPLY BY MAY 20', 574, 480, { font: 'Montserrat', weight: 500, size: 11, spacing: 0.25, color: '#9b8a8a' }),
  ]) },
  { id: 'certificate', name: 'Certificate', cat: 'print', format: 'certificate', tags: 'certificate award achievement diploma school course', build: () => page(1123, 794, '#fffdf7', [
    S('rect', 30, 30, 1063, 734, outline('#1f3a5f', 10)),
    S('rect', 54, 54, 1015, 686, outline('#c9a227', 2)),
    center('CERTIFICATE', 112, 1123, { font: 'Cinzel', weight: 700, size: 66, spacing: 0.15, color: '#1f3a5f' }),
    center('OF ACHIEVEMENT', 200, 1123, { font: 'Montserrat', weight: 600, size: 22, spacing: 0.5, color: '#c9a227' }),
    center('This certificate is proudly presented to', 268, 1123, { font: 'Lora', italic: true, size: 22, color: '#555555' }),
    center('Recipient Name', 306, 1123, { font: 'Great Vibes', size: 96, color: '#1f3a5f' }),
    L(311, 452, 812, 452, '#c9a227', 1.5),
    T('For outstanding work and dedication in 2026.', 211, 476, 700, { font: 'Lora', size: 21, align: 'center', color: '#555555' }),
    L(180, 640, 420, 640, '#1f3a5f', 1), T('SIGNATURE', 180, 654, 240, { font: 'Montserrat', weight: 600, size: 14, spacing: 0.3, align: 'center', color: '#1f3a5f' }),
    L(703, 640, 943, 640, '#1f3a5f', 1), T('DATE', 703, 654, 240, { font: 'Montserrat', weight: 600, size: 14, spacing: 0.3, align: 'center', color: '#1f3a5f' }),
    S('badge', 486, 556, 150, 150, { color: '#c9a227', points: 18 }),
    S('ellipse', 511, 581, 100, 100, { color: '#1f3a5f' }),
    I('award', 531, 601, 60, '#c9a227', { sw: 1.6 }),
  ]) },
  { id: 'logo-bakery', name: 'Bakery logo', cat: 'brand', format: 'logo', tags: 'logo brand bakery cafe food restaurant badge', build: () => page(1000, 1000, '#fff8ef', [
    S('ellipse', 350, 210, 300, 300, { color: '#7a4b2a' }),
    I('croissant', 420, 280, 160, '#fff8ef', { sw: 1.5 }),
    center('HEARTH', 560, 1000, { font: 'Cinzel', weight: 700, size: 98, spacing: 0.12, color: '#3d2616' }),
    center('BAKERY · EST. 2026', 694, 1000, { font: 'Montserrat', weight: 600, size: 26, spacing: 0.35, color: '#a0714f' }),
  ]) },
  { id: 'logo-monogram', name: 'Monogram logo', cat: 'brand', format: 'logo', tags: 'logo brand monogram initials luxury gold', build: () => page(1000, 1000, '#0e1a2b', [
    S('polygon', 300, 220, 400, 400, { sides: 6, rot: 30, ...outline('#d4af37', 6) }),
    T('AB', 300, 330, 400, { font: 'Cinzel', weight: 700, size: 150, align: 'center', color: '#d4af37' }),
    center('ATELIER BRAND', 700, 1000, { font: 'Montserrat', weight: 600, size: 34, spacing: 0.45, color: '#e8e3d3' }),
  ]) },
  { id: 'linkedin', name: 'Profile banner', cat: 'other', format: 'li-banner', tags: 'linkedin banner header profile cover professional', build: () => page(1584, 396, M.linear(0, '#0f172a', '#1e3a8a'), [
    S('ring', 1230, -170, 520, 520, { color: '#3b82f6', opacity: 0.3, inner: 0.78 }),
    S('ellipse', 1400, 210, 280, 280, { color: '#60a5fa', opacity: 0.2 }),
    T('Helping teams ship better products', 560, 112, 800, { font: 'Montserrat', weight: 800, size: 52, lineHeight: 1.1, color: '#ffffff' }),
    T('Product Manager · Speaker · Mentor', 560, 256, 800, { size: 26, color: '#93c5fd' }),
  ]) },
  { id: 'title-slide', name: 'Title slide', cat: 'other', format: 'slide', tags: 'presentation slide title deck report meeting', build: () => page(1920, 1080, '#0d1117', [
    S('rect', 1150, 0, 770, 1080, { fill: M.linear(90, '#ff7a45', '#e8467c') }),
    S('ellipse', 1010, 620, 300, 300, { color: '#ffd166' }),
    S('rect', 140, 290, 120, 10, { color: '#ff7a45' }),
    T('Quarterly\nReview', 140, 330, 900, { font: 'Montserrat', weight: 800, size: 150, lineHeight: 1.0, color: '#ffffff' }),
    T('Q3 2026 · Team Name', 140, 670, 900, { size: 40, color: '#9aa4b2' }),
  ]) },
];

/** Fonts the templates use (loaded before previews are measured). */
export function templateFonts() { const set = new Set(); for (const t of TEMPLATES) M.walk(t.build().items, (it) => { if (it.type === 'text') set.add(it.font + '|' + it.weight + '|' + (it.italic ? 1 : 0)); }); return [...set].map((k) => { const [family, weight, it] = k.split('|'); return { family, weight: +weight, style: it === '1' ? 'italic' : 'normal' }; }); }
export const templateById = (id) => TEMPLATES.find((t) => t.id === id) || null;
