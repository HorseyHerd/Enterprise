// Ready-made block apps to start from. Each one is built fresh (new ids) when it is picked.
import { newApp, newComponent, newScreen } from './app-model.js';

/* ---------- a small builder for Blockly's saved-blocks format ---------- */
function builder() {
  const vars = new Set();
  const B = (type, fields, inputs, extra) => { const b = { type }; if (fields) b.fields = fields; if (inputs) b.inputs = Object.fromEntries(Object.entries(inputs).filter(([, v]) => v)); return Object.assign(b, extra || {}); };
  const seq = (...list) => { const a = list.flat(9).filter(Boolean).map((x) => (x.block ? x.block : x)); for (let i = a.length - 2; i >= 0; i--) a[i].next = { block: a[i + 1] }; return a.length ? { block: a[0] } : undefined; };
  const n = (v) => ({ shadow: { type: 'math_number', fields: { NUM: v } } });
  const t = (v) => ({ shadow: { type: 'text', fields: { TEXT: v } } });
  const blk = (b) => ({ block: b });
  const color = (c) => ({ shadow: { type: 'ea_color', fields: { COLOR: c } } });
  const emoji = (e) => ({ shadow: { type: 'ea_emoji', fields: { EMOJI: e } } });
  const vid = (name) => { vars.add(name); return { id: 'v_' + name }; };
  const get = (name) => blk(B('variables_get', { VAR: vid(name) }));
  const setv = (name, value) => B('variables_set', { VAR: vid(name) }, { VALUE: value });
  const change = (name, by) => B('math_change', { VAR: vid(name) }, { DELTA: by });
  const prop = (comp, p) => blk(B('ea_get', { COMP: comp, PROP: p }));
  const set = (comp, p, value) => B('ea_set', { COMP: comp, PROP: p }, { VALUE: value });
  const on = (comp, event, ...body) => B('ea_on_event', { COMP: comp, EVENT: event }, { DO: seq(body) });
  const start = (...body) => B('ea_on_start', null, { DO: seq(body) });
  const every = (secs, ...body) => B('ea_every', { SECS: secs }, { DO: seq(body) });
  const key = (k, ...body) => B('ea_on_key', { KEY: k }, { DO: seq(body) });
  const join = (...parts) => blk(B('text_join', null, Object.fromEntries(parts.map((p, i) => ['ADD' + i, typeof p === 'string' ? t(p) : p])), { extraState: { itemCount: parts.length } }));
  const list = (...items) => blk(B('lists_create_with', null, Object.fromEntries(items.map((x, i) => ['ADD' + i, typeof x === 'string' ? t(x) : x])), { extraState: { itemCount: items.length } }));
  const item = (listV, at) => blk(B('lists_getIndex', { MODE: 'GET', WHERE: 'FROM_START' }, { VALUE: listV, AT: at }));
  const rand = (a, b) => blk(B('math_random_int', null, { FROM: n(a), TO: n(b) }));
  const math = (op, a, b) => blk(B('math_arithmetic', { OP: op }, { A: a, B: b }));
  const cmp = (op, a, b) => blk(B('logic_compare', { OP: op }, { A: a, B: b }));
  const iff = (cond, then, otherwise) => B('controls_if', null, { IF0: cond, DO0: seq(then), ELSE: otherwise ? seq(otherwise) : undefined }, otherwise ? { extraState: { hasElse: true } } : undefined);
  const ifElseIf = (c1, d1, c2, d2, d3) => B('controls_if', null, { IF0: c1, DO0: seq(d1), IF1: c2, DO1: seq(d2), ELSE: seq(d3) }, { extraState: { elseIfCount: 1, hasElse: true } });
  const repeat = (times, ...body) => B('controls_repeat_ext', null, { TIMES: n(times), DO: seq(body) });
  const sound = (s) => B('ea_sound_play', { SOUND: s });
  const message = (m) => B('ea_message', null, { TEXT: typeof m === 'string' ? t(m) : m });
  const proc = (name, ...body) => B('procedures_defnoreturn', { NAME: name }, { STACK: seq(body) });
  const call = (name) => B('procedures_callnoreturn', null, null, { extraState: { name } });
  const sp = (name) => ({ NAME: name });
  /** Lay out the top blocks in a column (two columns when there are many) so they never overlap. */
  function workspace(...tops) {
    const count = (b) => { if (!b) return 0; let k = 1; for (const v of Object.values(b.inputs || {})) if (v?.block) k += count(v.block) * (v.block.next || ['DO', 'DO0', 'DO1', 'ELSE', 'STACK'].some(() => false) ? 1 : 0.35); if (b.next) k += count(b.next.block); return k; };
    let y = [24, 24]; tops.forEach((b, i) => { const col = tops.length > 3 && i % 2 ? 1 : 0; b.x = col ? 520 : 24; b.y = y[col]; y[col] += 70 + count(b) * 34; });
    return { blocks: { languageVersion: 0, blocks: tops }, variables: [...vars].map((name) => ({ name, id: 'v_' + name })) };
  }
  return { B, seq, n, t, blk, color, emoji, get, setv, change, prop, set, on, start, every, key, join, list, item, rand, math, cmp, iff, ifElseIf, repeat, sound, message, proc, call, sp, workspace };
}
const C = (app, type, name, props) => { const c = newComponent(app, type, props); c.name = name; return c; };
const row = (app, name, kids, props) => { const r = C(app, 'row', name, props); r.children = kids; return r; };

/* ---------- the templates ---------- */
export const BLOCK_TEMPLATES = [
  { id: 'blank', name: 'Blank app', icon: 'plus', color: '#94a3b8', desc: 'An empty screen. Drag things on and give them blocks.', make: () => newApp({ name: 'My app' }) },
  {
    id: 'hello', name: 'Hello button', level: 'First steps', icon: 'hand', color: '#3b82f6', desc: 'A button that changes some words. The best place to start.',
    make() {
      const app = newApp({ name: 'Hello button' }); const s = app.screens[0]; s.align = 'center'; s.title = 'Hello!';
      s.components.push(C(app, 'image', 'Wave', { emoji: '👋', size: 110 }), C(app, 'label', 'Message', { text: 'Press the button', fontSize: 26, bold: true }), C(app, 'button', 'HelloButton', { text: 'Say hello', fontSize: 19 }));
      const k = builder();
      app.blocks = k.workspace(k.on('HelloButton', 'click', k.set('Message', 'text', k.t('Hello, world!')), k.set('Message', 'color', k.color('#8b5cf6')), k.sound('pop')));
      return app;
    },
  },
  {
    id: 'counter', name: 'Click counter', level: 'First steps', icon: 'hash', color: '#22c55e', desc: 'Count up and down with buttons. Learn about numbers that change.',
    make() {
      const app = newApp({ name: 'Click counter' }); const s = app.screens[0]; s.align = 'center'; s.title = 'Counter';
      s.components.push(C(app, 'label', 'Count', { text: '0', fontSize: 96, bold: true }),
        row(app, 'Buttons', [C(app, 'button', 'Minus', { text: '− 1', background: '#ef4444', fontSize: 22, width: 110 }), C(app, 'button', 'Plus', { text: '+ 1', background: '#22c55e', fontSize: 22, width: 110 })], { gap: 14 }),
        C(app, 'button', 'Reset', { text: 'Start again', background: '#6b7280', shape: 'pill' }));
      const k = builder();
      app.blocks = k.workspace(
        k.on('Plus', 'click', k.B('ea_change', { COMP: 'Count', PROP: 'text' }, { BY: k.n(1) }), k.sound('click')),
        k.on('Minus', 'click', k.B('ea_change', { COMP: 'Count', PROP: 'text' }, { BY: k.n(-1) }), k.sound('click')),
        k.on('Reset', 'click', k.set('Count', 'text', k.t('0'))));
      return app;
    },
  },
  {
    id: 'turtle', name: 'Turtle art', level: 'First steps', icon: 'brush', color: '#f59e0b', desc: 'Make the pen draw a colorful pattern with repeat loops.',
    make() {
      const app = newApp({ name: 'Turtle art' }); const s = app.screens[0]; s.title = 'Turtle art'; s.padding = 12;
      s.components.push(C(app, 'canvas', 'Paper', { height: 520 }), C(app, 'button', 'Draw', { text: 'Draw!', width: 'fill' }));
      const k = builder();
      app.blocks = k.workspace(
        k.on('Draw', 'click', k.B('ea_pen_clear'), k.B('ea_pen_home'), k.B('ea_pen_look', { LOOK: 'turtle' }), k.B('ea_pen_speed', { SPEED: 'fast' }), k.B('ea_pen_size', null, { SIZE: k.n(2) }),
          k.repeat(36, k.B('ea_pen_color', null, { COLOR: k.blk(k.B('ea_color_random')) }), k.repeat(4, k.B('ea_pen_move', { DIR: 'forward' }, { STEPS: k.n(110) }), k.B('ea_pen_turn', { DIR: 'right' }, { DEG: k.n(90) })), k.B('ea_pen_turn', { DIR: 'right' }, { DEG: k.n(10) }))));
      return app;
    },
  },
  {
    id: 'piano', name: 'Mini piano', level: 'First steps', icon: 'piano', color: '#ec4899', desc: 'Eight buttons that play notes. Make up a song!',
    make() {
      const app = newApp({ name: 'Mini piano' }); const s = app.screens[0]; s.align = 'center'; s.title = 'Mini piano';
      const colors = ['#ef4444', '#f97316', '#eab308', '#22c55e', '#06b6d4', '#3b82f6', '#8b5cf6', '#ec4899'];
      const notes = [['C', 'C4'], ['D', 'D4'], ['E', 'E4'], ['F', 'F4'], ['G', 'G4'], ['A', 'A4'], ['B', 'B4'], ['High_C', 'C5']];
      const key = (i) => C(app, 'button', notes[i][0], { text: notes[i][0].replace('High_', 'high '), background: colors[i], fontSize: 20, width: 'fill', shape: 'square' });
      s.components.push(C(app, 'label', 'Tip', { text: 'Tap the keys to play', fontSize: 20, bold: true }), row(app, 'Keys1', [0, 1, 2, 3].map(key), { gap: 8 }), row(app, 'Keys2', [4, 5, 6, 7].map(key), { gap: 8 }),
        C(app, 'button', 'Song', { text: '♪ Play a tune', shape: 'pill', background: '#111827' }));
      const k = builder();
      const tune = ['C4', 'C4', 'G4', 'G4', 'A4', 'A4', 'G4'];
      app.blocks = k.workspace(...notes.map(([name, note]) => k.on(name, 'click', k.B('ea_sound_note', { NOTE: note }, { BEATS: k.n(0.5) }))),
        k.on('Song', 'click', ...tune.map((nt, i) => k.B('ea_sound_note', { NOTE: nt }, { BEATS: k.n(i === tune.length - 1 ? 1 : 0.5) }))));
      return app;
    },
  },
  {
    id: 'dice', name: 'Dice roller', level: 'First steps', icon: 'dices', color: '#14b8a6', desc: 'Roll a dice with random numbers and a list of dice faces.',
    make() {
      const app = newApp({ name: 'Dice roller' }); const s = app.screens[0]; s.align = 'center'; s.title = 'Dice roller';
      s.components.push(C(app, 'label', 'Die', { text: '⚀', fontSize: 150 }), C(app, 'label', 'Result', { text: 'Roll the dice!', fontSize: 22, bold: true }), C(app, 'button', 'Roll', { text: 'Roll', fontSize: 20, shape: 'pill', width: 160 }));
      const k = builder();
      app.blocks = k.workspace(k.on('Roll', 'click', k.setv('roll', k.rand(1, 6)), k.set('Die', 'text', k.item(k.list('⚀', '⚁', '⚂', '⚃', '⚄', '⚅'), k.get('roll'))), k.set('Result', 'text', k.join('You rolled a ', k.get('roll'))), k.sound('pop')));
      return app;
    },
  },
  {
    id: 'todo', name: 'To-do list', level: 'Next steps', icon: 'list-todo', color: '#6366f1', desc: 'Add tasks, tick them off, and the app remembers them next time.',
    make() {
      const app = newApp({ name: 'To-do list' }); const s = app.screens[0]; s.title = 'To-do list';
      s.components.push(row(app, 'AddRow', [C(app, 'textbox', 'NewTask', { hint: 'Something to do', width: 'fill' }), C(app, 'button', 'Add', { text: 'Add' })], { gap: 8 }),
        C(app, 'list', 'Tasks', { items: '', height: 380 }), C(app, 'label', 'Help', { text: 'Click a task when it is done.', fontSize: 14, color: '#6b7280' }));
      const k = builder();
      const saveTasks = k.B('ea_store_save', { KEY: 'tasks' }, { VALUE: k.prop('Tasks', 'items') });
      app.blocks = k.workspace(
        k.start(k.iff(k.blk(k.B('logic_negate', null, { BOOL: k.blk(k.B('text_isEmpty', null, { VALUE: k.blk(k.B('ea_store_load', { KEY: 'tasks' })) })) })), [k.set('Tasks', 'items', k.blk(k.B('ea_store_load', { KEY: 'tasks' })))])),
        k.on('Add', 'click', k.iff(k.blk(k.B('logic_negate', null, { BOOL: k.blk(k.B('text_isEmpty', null, { VALUE: k.prop('NewTask', 'text') })) })), [k.B('ea_list_add', { LIST: 'Tasks' }, { ITEM: k.prop('NewTask', 'text') }), k.set('NewTask', 'text', k.t('')), saveTasks])),
        k.on('NewTask', 'enter', k.iff(k.blk(k.B('logic_negate', null, { BOOL: k.blk(k.B('text_isEmpty', null, { VALUE: k.prop('NewTask', 'text') })) })), [k.B('ea_list_add', { LIST: 'Tasks' }, { ITEM: k.prop('NewTask', 'text') }), k.set('NewTask', 'text', k.t('')), k.B('ea_store_save', { KEY: 'tasks' }, { VALUE: k.prop('Tasks', 'items') })])),
        k.on('Tasks', 'pick', k.message(k.join('Done: ', k.prop('Tasks', 'picked'))), k.B('ea_list_remove', { LIST: 'Tasks' }, { ITEM: k.prop('Tasks', 'picked') }), k.sound('coin'), k.B('ea_store_save', { KEY: 'tasks' }, { VALUE: k.prop('Tasks', 'items') })));
      return app;
    },
  },
  {
    id: 'guess', name: 'Guess the number', level: 'Next steps', icon: 'circle-help', color: '#f97316', desc: 'The app picks a secret number. Use if blocks to say higher or lower.',
    make() {
      const app = newApp({ name: 'Guess the number' }); const s = app.screens[0]; s.title = 'Guess the number';
      s.components.push(C(app, 'label', 'Question', { text: 'I am thinking of a number from 1 to 100.', fontSize: 20, bold: true }),
        row(app, 'GuessRow', [C(app, 'textbox', 'Guess', { hint: 'Your guess', numbers: true, width: 'fill' }), C(app, 'button', 'Check', { text: 'Guess' })], { gap: 8 }),
        C(app, 'label', 'Hint', { text: '', fontSize: 30, bold: true }), C(app, 'label', 'Tries', { text: '', fontSize: 15, color: '#6b7280' }));
      const k = builder();
      const guess = () => k.prop('Guess', 'text');
      app.blocks = k.workspace(
        k.start(k.setv('secret', k.rand(1, 100)), k.setv('tries', k.n(0))),
        k.on('Check', 'click', k.change('tries', k.n(1)), k.set('Tries', 'text', k.join('Tries: ', k.get('tries'))),
          k.ifElseIf(k.cmp('LT', guess(), k.get('secret')), [k.set('Hint', 'text', k.t('Higher! ⬆️')), k.sound('click')],
            k.cmp('GT', guess(), k.get('secret')), [k.set('Hint', 'text', k.t('Lower! ⬇️')), k.sound('click')],
            [k.set('Hint', 'text', k.join('You got it in ', k.get('tries'), ' tries! 🎉')), k.sound('win'), k.setv('secret', k.rand(1, 100)), k.setv('tries', k.n(0))]),
          k.set('Guess', 'text', k.t(''))));
      return app;
    },
  },
  {
    id: 'paint', name: 'Drawing pad', level: 'Next steps', icon: 'paintbrush', color: '#84cc16', desc: 'Draw with the mouse or your finger. Pick colors and pen sizes.',
    make() {
      const app = newApp({ name: 'Drawing pad' }); const s = app.screens[0]; s.title = 'Drawing pad'; s.padding = 12; s.gap = 10;
      const sw = (name, c) => C(app, 'button', name, { text: ' ', background: c, width: 44, shape: 'pill' });
      s.components.push(C(app, 'canvas', 'Pad', { height: 470, turtle: false }),
        row(app, 'Colors', [sw('Black', '#111827'), sw('Red', '#ef4444'), sw('Blue', '#3b82f6'), sw('Green', '#22c55e'), sw('Yellow', '#eab308'), C(app, 'button', 'Clear', { text: 'Clear', background: '#6b7280' })], { gap: 8, align: 'between' }),
        C(app, 'slider', 'Size', { value: 6, min: 1, max: 40 }));
      const k = builder();
      const mouse = (part) => k.blk(k.B('ea_mouse', { CANVAS: 'Pad', PART: part }));
      app.blocks = k.workspace(
        k.start(k.B('ea_pen_speed', { SPEED: 'instant' }), k.B('ea_pen_size', null, { SIZE: k.n(6) })),
        k.every(0.02, k.iff(mouse('mouseDown'), [k.B('ea_pen_goto', null, { X: mouse('mouseX'), Y: mouse('mouseY') }), k.B('ea_pen_updown', { STATE: 'down' })], [k.B('ea_pen_updown', { STATE: 'up' }), k.B('ea_pen_goto', null, { X: mouse('mouseX'), Y: mouse('mouseY') })])),
        ...[['Black', '#111827'], ['Red', '#ef4444'], ['Blue', '#3b82f6'], ['Green', '#22c55e'], ['Yellow', '#eab308']].map(([name, c]) => k.on(name, 'click', k.B('ea_pen_color', null, { COLOR: k.color(c) }))),
        k.on('Clear', 'click', k.B('ea_pen_clear')),
        k.on('Size', 'change', k.B('ea_pen_size', null, { SIZE: k.prop('Size', 'value') })));
      return app;
    },
  },
  {
    id: 'quiz', name: 'Quiz', level: 'Next steps', icon: 'graduation-cap', color: '#8b5cf6', desc: 'Questions from a list, a score, and a second screen at the end.',
    make() {
      const app = newApp({ name: 'Quiz' }); const s = app.screens[0]; s.title = 'Quiz';
      s.components.push(C(app, 'label', 'Number', { text: 'Question 1', fontSize: 14, color: '#6b7280' }), C(app, 'label', 'Question', { text: '', fontSize: 24, bold: true }),
        C(app, 'textbox', 'Answer', { hint: 'Your answer' }), C(app, 'button', 'Check', { text: 'Check', width: 'fill' }), C(app, 'label', 'Feedback', { text: '', fontSize: 18 }), C(app, 'label', 'Score', { text: 'Score: 0', fontSize: 15, color: '#6b7280' }));
      const end = newScreen(app, 'Done'); end.title = 'All done!'; end.align = 'center'; app.screens.push(end);
      end.components.push(C(app, 'image', 'Trophy', { emoji: '🏆', size: 130 }), C(app, 'label', 'Final', { text: '', fontSize: 26, bold: true }), C(app, 'button', 'Again', { text: 'Play again', shape: 'pill' }));
      const k = builder();
      const at = (name) => k.item(k.get(name), k.get('index'));
      const lower = (v) => k.blk(k.B('text_changeCase', { CASE: 'LOWERCASE' }, { TEXT: k.blk(k.B('text_trim', { MODE: 'BOTH' }, { TEXT: v })) }));
      app.blocks = k.workspace(
        k.start(k.setv('questions', k.list('What color do you get when you mix blue and yellow?', 'How many legs does a spider have?', 'What is 7 + 5?', 'Which planet is called the red planet?')),
          k.setv('answers', k.list('green', '8', '12', 'mars')), k.call('start quiz')),
        k.proc('start quiz', k.setv('index', k.n(1)), k.setv('score', k.n(0)), k.set('Score', 'text', k.t('Score: 0')), k.set('Feedback', 'text', k.t('')), k.call('show question')),
        k.proc('show question', k.set('Number', 'text', k.join('Question ', k.get('index'), ' of ', k.blk(k.B('lists_length', null, { VALUE: k.get('questions') })))), k.set('Question', 'text', at('questions')), k.set('Answer', 'text', k.t(''))),
        k.on('Check', 'click',
          k.iff(k.cmp('EQ', lower(k.prop('Answer', 'text')), at('answers')), [k.change('score', k.n(1)), k.set('Feedback', 'text', k.t('Correct! ✅')), k.sound('coin')], [k.set('Feedback', 'text', k.join('Not quite. It was ', at('answers'))), k.sound('lose')]),
          k.set('Score', 'text', k.join('Score: ', k.get('score'))), k.change('index', k.n(1)),
          k.iff(k.cmp('GT', k.get('index'), k.blk(k.B('lists_length', null, { VALUE: k.get('questions') }))), [k.B('ea_wait', null, { SECS: k.n(1) }), k.set('Final', 'text', k.join('You scored ', k.get('score'), ' out of ', k.blk(k.B('lists_length', null, { VALUE: k.get('questions') })))), k.B('ea_goto_screen', { SCREEN: 'Done' }), k.sound('win')], [k.call('show question')])),
        k.on('Again', 'click', k.B('ea_goto_screen', { SCREEN: 'Screen1' }), k.call('start quiz')));
      return app;
    },
  },
  {
    id: 'catch', name: 'Catch the stars', level: 'Game', icon: 'star', color: '#eab308', desc: 'A game with sprites: move the basket with the arrow keys or buttons.',
    make() {
      const app = newApp({ name: 'Catch the stars' }); const s = app.screens[0]; s.title = 'Catch the stars'; s.padding = 10; s.gap = 8; s.background = '#0f172a';
      s.components.push(C(app, 'label', 'Score', { text: 'Score: 0', fontSize: 20, bold: true, color: '#ffffff' }), C(app, 'canvas', 'Sky', { height: 500, background: '#1e293b', turtle: false }),
        row(app, 'Controls', [C(app, 'button', 'Left', { text: '◀', width: 'fill', fontSize: 22 }), C(app, 'button', 'Right', { text: '▶', width: 'fill', fontSize: 22 })], { gap: 10 }));
      const k = builder();
      const star = (prop) => k.blk(k.B('ea_sprite_get', { NAME: 'star', PROP: prop }));
      const toTop = k.B('ea_sprite_goto', k.sp('star'), { X: k.rand(-150, 150), Y: k.n(240) });
      app.blocks = k.workspace(
        k.start(k.B('ea_sprite_make', { NAME: 'basket' }, { LOOK: k.emoji('🧺'), X: k.n(0), Y: k.n(-210) }), k.B('ea_sprite_make', { NAME: 'star' }, { LOOK: k.emoji('⭐'), X: k.rand(-150, 150), Y: k.n(240) }),
          k.B('ea_sprite_set', { NAME: 'star', PROP: 'size' }, { VALUE: k.n(40) }), k.setv('score', k.n(0)), k.setv('speed', k.n(4))),
        k.every(0.03, k.B('ea_sprite_move', k.sp('star'), { X: k.n(0), Y: k.blk(k.B('math_single', { OP: 'NEG' }, { NUM: k.get('speed') })) }),
          k.iff(k.blk(k.B('ea_sprite_touching', { NAME: 'star', TARGET: 'basket' })), [k.change('score', k.n(1)), k.set('Score', 'text', k.join('Score: ', k.get('score'))), k.sound('coin'), k.change('speed', k.n(0.3)), toTop]),
          k.iff(k.cmp('LT', star('y'), k.n(-260)), [k.sound('hit'), k.B('ea_sprite_goto', k.sp('star'), { X: k.rand(-150, 150), Y: k.n(240) })])),
        k.key('ArrowLeft', k.B('ea_sprite_change', { NAME: 'basket', PROP: 'x' }, { BY: k.n(-30) })), k.key('ArrowRight', k.B('ea_sprite_change', { NAME: 'basket', PROP: 'x' }, { BY: k.n(30) })),
        k.on('Left', 'click', k.B('ea_sprite_change', { NAME: 'basket', PROP: 'x' }, { BY: k.n(-40) })), k.on('Right', 'click', k.B('ea_sprite_change', { NAME: 'basket', PROP: 'x' }, { BY: k.n(40) })));
      return app;
    },
  },
];
export { builder as blocksBuilder };
