// Enterprise Code block apps (.eapp files): screens, components and their properties.
// No DOM here. The designer, the blocks, the runtime and the checks all read this one description.

export const DEVICES = {
  phone: { label: 'Phone', icon: 'smartphone', w: 360, h: 700 },
  tablet: { label: 'Tablet', icon: 'tablet', w: 720, h: 960 },
  desktop: { label: 'Computer', icon: 'monitor', w: 960, h: 620 },
};

export const PALETTE = ['#ef4444', '#f97316', '#f59e0b', '#eab308', '#84cc16', '#22c55e', '#14b8a6', '#06b6d4', '#3b82f6', '#6366f1', '#8b5cf6', '#d946ef', '#ec4899', '#78350f', '#111827', '#6b7280', '#d1d5db', '#ffffff'];
export const COLOR_NAMES = { '#ef4444': 'red', '#f97316': 'orange', '#f59e0b': 'amber', '#eab308': 'yellow', '#84cc16': 'lime', '#22c55e': 'green', '#14b8a6': 'teal', '#06b6d4': 'cyan', '#3b82f6': 'blue', '#6366f1': 'indigo', '#8b5cf6': 'violet', '#d946ef': 'pink-purple', '#ec4899': 'pink', '#78350f': 'brown', '#111827': 'black', '#6b7280': 'gray', '#d1d5db': 'light gray', '#ffffff': 'white' };
export const SOUNDS = ['pop', 'click', 'coin', 'jump', 'hit', 'laser', 'powerup', 'win', 'lose', 'bell', 'whoosh', 'drum'];
export const NOTES = ['C4', 'D4', 'E4', 'F4', 'G4', 'A4', 'B4', 'C5', 'D5', 'E5', 'F5', 'G5', 'A5', 'B5', 'C6'];
export const KEYS = [['space', ' '], ['up arrow', 'ArrowUp'], ['down arrow', 'ArrowDown'], ['left arrow', 'ArrowLeft'], ['right arrow', 'ArrowRight'], ['Enter', 'Enter'],
  ...'abcdefghijklmnopqrstuvwxyz'.split('').map((c) => [c, c]), ...'0123456789'.split('').map((c) => [c, c]), ['any key', 'any']];
export const EMOJI = ['🐱', '🐶', '🐰', '🦊', '🐼', '🐸', '🐵', '🦄', '🐢', '🐝', '🦋', '🐠', '🐙', '🦖', '👾', '🤖', '👻', '🚀', '🛸', '⭐', '🌟', '💎', '🍎', '🍕', '🍩', '🎈', '⚽', '🏀', '🎁', '❤️', '🔥', '⚡', '🌈', '☁️', '🌳', '🌸', '🏠', '🚗', '🎵', '🔔', '😀', '😎', '🥳', '😮', '👋', '👍', '🎯', '🏆', '🪙', '🧱'];

/* Property kinds: text, longtext (one item per line), number, color, bool, select (options), size ('auto' | 'fill' | px), emoji, image.
   block: 'rw' can be read and changed by blocks, 'r' read only, absent: only in the designer. */
const visible = { label: 'Visible', kind: 'bool', default: true, block: 'rw' };
const enabled = { label: 'Can be used', kind: 'bool', default: true, block: 'rw' };
const width = (d = 'auto') => ({ label: 'Width', kind: 'size', default: d });
const fontSize = (d) => ({ label: 'Text size', kind: 'number', default: d, min: 8, max: 120, block: 'rw' });

export const COMPONENTS = {
  button: {
    label: 'Button', icon: 'rectangle-horizontal', prefix: 'Button', events: ['click'], desc: 'Something to click or tap.',
    props: { text: { label: 'Text', kind: 'text', default: 'Click me', block: 'rw' }, background: { label: 'Color', kind: 'color', default: '', block: 'rw' }, color: { label: 'Text color', kind: 'color', default: '#ffffff', block: 'rw' }, fontSize: fontSize(17), shape: { label: 'Shape', kind: 'select', default: 'rounded', options: [['rounded', 'Rounded'], ['pill', 'Pill'], ['square', 'Square']] }, width: width(), enabled, visible },
  },
  label: {
    label: 'Text', icon: 'type', prefix: 'Text', events: ['click'], desc: 'Words, numbers and answers.',
    props: { text: { label: 'Text', kind: 'longtext', default: 'Hello!', block: 'rw' }, color: { label: 'Color', kind: 'color', default: '', block: 'rw' }, fontSize: fontSize(20), bold: { label: 'Bold', kind: 'bool', default: false, block: 'rw' }, align: { label: 'Line up', kind: 'select', default: 'center', options: [['left', 'Left'], ['center', 'Center'], ['right', 'Right']] }, background: { label: 'Background', kind: 'color', default: '', block: 'rw' }, width: width('fill'), visible },
  },
  textbox: {
    label: 'Text box', icon: 'text-cursor-input', prefix: 'TextBox', events: ['change', 'enter'], desc: 'A place to type.',
    props: { text: { label: 'Text', kind: 'text', default: '', block: 'rw' }, hint: { label: 'Hint', kind: 'text', default: 'Type here', block: 'rw' }, numbers: { label: 'Numbers only', kind: 'bool', default: false }, fontSize: fontSize(17), width: width('fill'), enabled, visible },
  },
  checkbox: {
    label: 'Checkbox', icon: 'square-check', prefix: 'Checkbox', events: ['change'], desc: 'Yes or no, on or off.',
    props: { text: { label: 'Text', kind: 'text', default: 'Yes, please', block: 'rw' }, checked: { label: 'Checked', kind: 'bool', default: false, block: 'rw' }, color: { label: 'Text color', kind: 'color', default: '', block: 'rw' }, fontSize: fontSize(17), enabled, visible },
  },
  slider: {
    label: 'Slider', icon: 'sliders-horizontal', prefix: 'Slider', events: ['change'], desc: 'Pick a number by sliding.',
    props: { value: { label: 'Value', kind: 'number', default: 50, block: 'rw' }, min: { label: 'Smallest', kind: 'number', default: 0, block: 'rw' }, max: { label: 'Biggest', kind: 'number', default: 100, block: 'rw' }, step: { label: 'Step', kind: 'number', default: 1 }, width: width('fill'), enabled, visible },
  },
  dropdown: {
    label: 'Dropdown', icon: 'list-filter', prefix: 'Dropdown', events: ['change'], desc: 'Pick one from a list.',
    props: { items: { label: 'Choices (one per line)', kind: 'longtext', default: 'Red\nGreen\nBlue', block: 'rw' }, value: { label: 'Picked', kind: 'text', default: 'Red', block: 'rw' }, width: width('fill'), enabled, visible },
  },
  image: {
    label: 'Picture', icon: 'image', prefix: 'Picture', events: ['click'], desc: 'An emoji or a picture.',
    props: { emoji: { label: 'Emoji', kind: 'emoji', default: '🐱', block: 'rw' }, image: { label: 'Picture', kind: 'image', default: '' }, size: { label: 'Size', kind: 'number', default: 120, min: 16, max: 900, block: 'rw' }, rounded: { label: 'Round corners', kind: 'bool', default: false }, visible },
  },
  list: {
    label: 'List', icon: 'list', prefix: 'List', events: ['pick'], desc: 'Lines you can add to and pick from.',
    props: { items: { label: 'Items (one per line)', kind: 'longtext', default: 'Apples\nBananas\nCherries', block: 'rw' }, picked: { label: 'Picked item', kind: 'text', default: '', block: 'r', hidden: true }, count: { label: 'Number of items', kind: 'number', default: 0, block: 'r', hidden: true }, height: { label: 'Height', kind: 'number', default: 200, min: 60, max: 1200 }, fontSize: fontSize(17), width: width('fill'), visible },
  },
  canvas: {
    label: 'Drawing area', icon: 'brush', prefix: 'Drawing', events: ['click'], desc: 'Draw with the pen and move sprites.',
    props: { background: { label: 'Background', kind: 'color', default: '#ffffff', block: 'rw' }, height: { label: 'Height', kind: 'number', default: 320, min: 80, max: 1600 }, turtle: { label: 'Show the pen', kind: 'bool', default: true, block: 'rw' }, width: width('fill'), visible },
  },
  progress: {
    label: 'Progress bar', icon: 'gauge', prefix: 'Progress', events: [], desc: 'Shows how far along something is.',
    props: { value: { label: 'Value', kind: 'number', default: 30, block: 'rw' }, max: { label: 'Full at', kind: 'number', default: 100, block: 'rw' }, color: { label: 'Color', kind: 'color', default: '', block: 'rw' }, width: width('fill'), visible },
  },
  row: {
    label: 'Row', icon: 'columns-3', prefix: 'Row', events: [], container: true, desc: 'Puts things side by side.',
    props: { gap: { label: 'Space between', kind: 'number', default: 10, min: 0, max: 80 }, align: { label: 'Line up', kind: 'select', default: 'center', options: [['start', 'Left'], ['center', 'Center'], ['end', 'Right'], ['between', 'Spread out']] }, visible },
  },
  space: {
    label: 'Space', icon: 'space', prefix: 'Space', events: [], desc: 'Empty room between things.',
    props: { height: { label: 'Height', kind: 'number', default: 24, min: 2, max: 600 } },
  },
};
export const COMPONENT_ORDER = ['button', 'label', 'textbox', 'image', 'canvas', 'list', 'checkbox', 'slider', 'dropdown', 'progress', 'row', 'space'];
export const EVENT_LABELS = { click: 'is clicked', change: 'changes', enter: 'gets Enter pressed', pick: 'has an item picked' };

export const SCREEN_PROPS = {
  title: { label: 'Title bar', kind: 'text', default: '' },
  background: { label: 'Background', kind: 'color', default: '#ffffff' },
  align: { label: 'Things start at', kind: 'select', default: 'top', options: [['top', 'Top'], ['center', 'Middle']] },
  gap: { label: 'Space between', kind: 'number', default: 14, min: 0, max: 80 },
  padding: { label: 'Edge space', kind: 'number', default: 18, min: 0, max: 80 },
};

const RESERVED = new Set(('break case catch class const continue debugger default delete do else export extends false finally for function if import in instanceof new null return super switch this throw true try typeof var void while with yield let static enum await implements package protected interface private public '
  + 'app pen sound storage sprite sprites ask wait tick random math Math window document console Object Array String Number Boolean Date JSON undefined NaN Infinity eval parent self top globalThis').split(' '));

export const uid = (p = 'c') => p + '_' + Math.random().toString(36).slice(2, 9);
export const defaultsOf = (type) => Object.fromEntries(Object.entries(COMPONENTS[type].props).map(([k, d]) => [k, d.default]));

/** A name blocks and code can use: letters, digits and _, starting with a letter, not a word JavaScript or the app already uses. */
export function cleanName(s) {
  let n = String(s || '').normalize('NFKD').replace(/[^\w]+/g, '_').replace(/^_+|_+$/g, '');
  if (!n) return '';
  if (/^\d/.test(n)) n = 'N' + n;
  return RESERVED.has(n) ? n + '1' : n;
}
export function nameTaken(app, name, exceptId = null) {
  const low = name.toLowerCase();
  return allComponents(app).some((x) => x.c.id !== exceptId && x.c.name.toLowerCase() === low) || app.screens.some((s) => s.id !== exceptId && s.name.toLowerCase() === low);
}
export function uniqueName(app, prefix) { let i = 1; while (nameTaken(app, prefix + i)) i++; return prefix + i; }

export function newComponent(app, type, props = {}) {
  const c = { id: uid('c'), type, name: uniqueName(app, COMPONENTS[type].prefix), props: { ...defaultsOf(type), ...props } };
  if (COMPONENTS[type].container) c.children = [];
  return c;
}
export function newScreen(app, name) {
  return { id: uid('s'), name: name || uniqueName(app, 'Screen'), ...Object.fromEntries(Object.entries(SCREEN_PROPS).map(([k, d]) => [k, d.default])), components: [] };
}
export function newApp({ name = 'My app', device = 'phone' } = {}) {
  const app = { kind: 'enterprise-app', version: 1, name, device, accent: '#4f6bff', screens: [], blocks: null, images: {} };
  app.screens.push(newScreen(app, 'Screen1'));
  return app;
}

/** Every component with the screen and the list it sits in. */
export function allComponents(app) {
  const out = [];
  const walk = (list, screen, parent) => { for (const c of list || []) { out.push({ c, screen, parent, list }); if (c.children) walk(c.children, screen, c); } };
  for (const s of app.screens || []) walk(s.components, s, null);
  return out;
}
export const findComponent = (app, id) => allComponents(app).find((x) => x.c.id === id) || null;
export const findByName = (app, name) => allComponents(app).find((x) => x.c.name === name) || null;
export const screenOf = (app, id) => app.screens.find((s) => s.id === id) || null;
/** Components that have an event or a property blocks can use, for the dropdowns in blocks. */
export function componentsFor(app, { event, prop, types } = {}) {
  return allComponents(app).map((x) => x.c).filter((c) => {
    const d = COMPONENTS[c.type]; if (!d) return false;
    if (types && !types.includes(c.type)) return false;
    if (event && !d.events.includes(event)) return false;
    if (prop && !d.props[prop]) return false;
    return true;
  });
}
export function blockProps(type, mode = 'rw') {
  const d = COMPONENTS[type]; if (!d) return [];
  return Object.entries(d.props).filter(([, p]) => p.block && (mode === 'r' || p.block === 'rw')).map(([k, p]) => [p.label.replace(/ \(one per line\)/, ''), k]);
}

/** Read a .eapp file, filling in anything missing (older or hand-edited files). */
export function parseApp(text) {
  let a; try { a = typeof text === 'string' ? JSON.parse(text || '{}') : text; } catch { a = {}; }
  if (!a || typeof a !== 'object') a = {};
  const app = { ...newApp(), ...a, kind: 'enterprise-app', version: 1 };
  if (!DEVICES[app.device]) app.device = 'phone';
  if (!Array.isArray(app.screens) || !app.screens.length) app.screens = newApp().screens;
  if (!app.images || typeof app.images !== 'object') app.images = {};
  const fixList = (list) => (Array.isArray(list) ? list : []).filter((c) => c && COMPONENTS[c.type]).map((c) => {
    const out = { id: c.id || uid('c'), type: c.type, name: cleanName(c.name) || 'Thing', props: { ...defaultsOf(c.type), ...(c.props || {}) } };
    if (COMPONENTS[c.type].container) out.children = fixList(c.children);
    return out;
  });
  app.screens = app.screens.map((s, i) => ({ ...Object.fromEntries(Object.entries(SCREEN_PROPS).map(([k, d]) => [k, d.default])), ...s, id: s.id || uid('s'), name: cleanName(s.name) || 'Screen' + (i + 1), components: fixList(s.components) }));
  // names must be unique (blocks and code refer to things by name)
  const seen = new Set();
  for (const x of [...app.screens.map((s) => ({ c: s })), ...allComponents(app)]) {
    let n = x.c.name, i = 2; while (seen.has(n.toLowerCase())) n = x.c.name + i++; x.c.name = n; seen.add(n.toLowerCase());
  }
  return app;
}
export const serializeApp = (app) => JSON.stringify(app, null, 1);

/** A short description of the app for AI helpers and checks. */
export function describeApp(app) {
  const lines = [`App "${app.name}" for a ${DEVICES[app.device].label.toLowerCase()}, ${app.screens.length} screen${app.screens.length > 1 ? 's' : ''}.`];
  for (const s of app.screens) {
    lines.push(`Screen ${s.name}${s.title ? ` (title "${s.title}")` : ''}:`);
    const walk = (list, depth) => { for (const c of list) { const d = COMPONENTS[c.type]; const p = c.props; const bits = []; if (p.text) bits.push(`text "${String(p.text).slice(0, 40)}"`); if (c.type === 'image' && !p.image) bits.push(`emoji ${p.emoji}`); if (p.items) bits.push(`items ${JSON.stringify(String(p.items).split('\n').slice(0, 6))}`); lines.push(`${'  '.repeat(depth)}- ${c.name}: ${d.label}${bits.length ? ', ' + bits.join(', ') : ''}`); if (c.children) walk(c.children, depth + 1); } };
    walk(s.components, 1);
  }
  return lines.join('\n');
}
