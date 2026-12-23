// "Check my app" and step-by-step lessons for block apps. Everything here works offline, without AI.
import { allComponents, findByName, COMPONENTS, EVENT_LABELS } from './app-model.js';
// Blockly is not imported here (lesson cards are shown before it loads): block fields are read by duck typing.
const usedNames = (ws) => { const out = []; for (const b of ws.getAllBlocks(false)) for (const input of b.inputList) for (const f of input.fieldRow) if (typeof f.source === 'string' && f.getValue()) out.push({ block: b, field: f.name, source: f.source, value: f.getValue() }); return out; };

const HATS = new Set(['ea_on_start', 'ea_on_event', 'ea_on_screen', 'ea_on_key', 'ea_every', 'ea_on_sprite_click']);
const live = (ws) => ws.getAllBlocks(false).filter((b) => b.isEnabled() && !b.isInFlyout);
const keyName = (k) => (k === ' ' ? 'space' : k === 'any' ? 'any key' : k.replace('Arrow', '') + (k.startsWith('Arrow') ? ' arrow' : ''));
function hatLabel(b) {
  switch (b.type) {
    case 'ea_on_start': return '“when the app starts”';
    case 'ea_on_event': return `“when ${b.getFieldValue('COMP')} ${EVENT_LABELS[b.getFieldValue('EVENT')] || b.getFieldValue('EVENT')}”`;
    case 'ea_on_screen': return `“when screen ${b.getFieldValue('SCREEN')} opens”`;
    case 'ea_on_key': return `“when key ${keyName(b.getFieldValue('KEY'))} is pressed”`;
    case 'ea_every': return `“every ${b.getFieldValue('SECS')} seconds”`;
    case 'ea_on_sprite_click': return `“when sprite ${b.getFieldValue('NAME')} is clicked”`;
    default: return 'this block';
  }
}

/**
 * Look for mistakes and things that may not work as expected.
 * Returns [{ level: 'error'|'warn'|'tip'|'ok', text, blockId?, compId? }], the most important first.
 */
export function checkApp(app, ws) {
  const out = []; const add = (level, text, extra) => out.push({ level, text, ...extra });
  const blocks = live(ws); const all = ws.getAllBlocks(false);
  const comps = allComponents(app);
  if (!all.length) {
    add('tip', 'Your app has no blocks yet, so nothing happens when you use it. Open Blocks and start with an event, like “when … is clicked”.');
  }
  // names that point at nothing
  const spriteNames = new Set(ws.getBlocksByType('ea_sprite_make', false).map((b) => b.getFieldValue('NAME')).filter(Boolean));
  const seenMissing = new Set();
  for (const u of usedNames(ws)) {
    if (!u.block.isEnabled()) continue;
    const key = u.source + ':' + u.value;
    if (u.source.startsWith('comp:') && !findByName(app, u.value) && !seenMissing.has(key)) { seenMissing.add(key); add('error', `A block uses “${u.value}”, but nothing on your screens has that name. Was it renamed or deleted? Pick something else in the block’s list.`, { blockId: u.block.id }); }
    else if (u.source === 'screen' && !app.screens.some((s) => s.name === u.value) && !seenMissing.has(key)) { seenMissing.add(key); add('error', `A block uses the screen “${u.value}”, but there is no screen with that name.`, { blockId: u.block.id }); }
    else if (u.source.startsWith('sprite') && !['mouse', 'edge'].includes(u.value) && !spriteNames.has(u.value) && !seenMissing.has(key)) { seenMissing.add(key); add('error', `No block makes a sprite called “${u.value}”. Add “make sprite ${u.value}” inside “when the app starts”.`, { blockId: u.block.id }); }
    else if (u.source === 'image' && u.value && !(app.images || {})[u.value] && !seenMissing.has(key)) { seenMissing.add(key); add('error', `The picture “${u.value}” is missing. Add it again in Design (click the empty screen, then Pictures).`, { blockId: u.block.id }); }
  }
  // drawing and sprites need a drawing area
  const canvases = comps.filter((x) => x.c.type === 'canvas');
  const penBlock = blocks.find((b) => b.type.startsWith('ea_pen_') || b.type === 'ea_mouse');
  const spriteBlock = blocks.find((b) => b.type.startsWith('ea_sprite_') || b.type === 'ea_on_sprite_click');
  if (!canvases.length && penBlock) add('error', 'Drawing blocks draw on a Drawing area, but your app doesn’t have one. Add a Drawing area in Design.', { blockId: penBlock.id });
  if (!canvases.length && spriteBlock) add('error', 'Sprites live on a Drawing area, but your app doesn’t have one. Add a Drawing area in Design.', { blockId: spriteBlock.id });
  // the same event twice
  const hatKey = (b) => b.type === 'ea_on_event' ? `${b.getFieldValue('COMP')}|${b.getFieldValue('EVENT')}` : b.type === 'ea_on_key' ? 'key|' + b.getFieldValue('KEY') : b.type === 'ea_on_screen' ? 'screen|' + b.getFieldValue('SCREEN') : b.type === 'ea_on_sprite_click' ? 'sprite|' + b.getFieldValue('NAME') : b.type === 'ea_on_start' ? 'start' : null;
  const hats = ws.getTopBlocks(true).filter((b) => HATS.has(b.type) && b.isEnabled());
  const byKey = new Map(); for (const b of hats) { const k = hatKey(b); if (k) byKey.set(k, [...(byKey.get(k) || []), b]); }
  for (const list of byKey.values()) if (list.length > 1) add('warn', `There are ${list.length} ${hatLabel(list[0])} blocks. All of them run, one after the other, which can be confusing. Try putting everything into one.`, { blockId: list[1].id });
  // empty events
  for (const b of hats) if (!b.getInputTargetBlock('DO')) add('tip', `${hatLabel(b)} has nothing inside it yet, so nothing happens. Snap some blocks into it.`, { blockId: b.id });
  // loose blocks never run
  const loose = ws.getTopBlocks(true).filter((b) => (b.previousConnection || b.outputConnection) && !b.isShadow());
  if (loose.length) add('tip', loose.length === 1 ? 'One block isn’t inside a “when …” block, so it never runs. It looks faded. Drag it into an event.' : `${loose.length} blocks aren’t inside a “when …” block, so they never run. They look faded. Drag them into an event.`, { blockId: loose[0].id });
  // variables used before they get a value
  const setVars = new Set(); const getVars = new Map();
  for (const b of blocks) {
    if (['variables_set', 'math_change', 'controls_for', 'controls_forEach'].includes(b.type)) setVars.add(b.getFieldValue('VAR'));
    else if (b.type === 'variables_get') { const id = b.getFieldValue('VAR'); if (!getVars.has(id)) getVars.set(id, b); }
  }
  for (const [id, b] of getVars) if (!setVars.has(id)) { const v = ws.getVariableMap().getVariableById(id); add('warn', `The variable “${v ? v.getName() : id}” is used but never given a value, so it is empty. Add a “set ${v ? v.getName() : 'variable'} to” block first, for example in “when the app starts”.`, { blockId: b.id }); }
  // functions that are never used
  for (const b of blocks.filter((x) => x.type === 'procedures_defnoreturn' || x.type === 'procedures_defreturn')) {
    const name = b.getFieldValue('NAME'); const used = blocks.some((x) => (x.type === 'procedures_callnoreturn' || x.type === 'procedures_callreturn') && x.getFieldValue('NAME') === name);
    if (!used) add('tip', `The function “${name}” is never used. Find its block in Functions and put it where it should run.`, { blockId: b.id });
  }
  // screens nobody opens
  const gotos = new Set(blocks.filter((b) => b.type === 'ea_goto_screen').map((b) => b.getFieldValue('SCREEN')));
  for (const s of app.screens.slice(1)) if (!gotos.has(s.name)) add('tip', `Nothing opens ${s.name}. Use a “go to screen ${s.name}” block, for example when a button is clicked.`);
  // buttons that do nothing
  const handled = new Set(hats.filter((b) => b.type === 'ea_on_event').map((b) => b.getFieldValue('COMP')));
  for (const x of comps.filter((x) => x.c.type === 'button' && !handled.has(x.c.name))) add('tip', `${x.c.name} doesn’t do anything yet. In Blocks, open ${x.screen.name} → ${x.c.name} and use “when ${x.c.name} is clicked”.`, { compId: x.c.id });
  // clear names
  const plain = comps.filter((x) => /^[A-Za-z]+\d+$/.test(x.c.name) && x.c.type !== 'space' && x.c.type !== 'row');
  if (plain.length >= 4) add('tip', `Tip: give things names that say what they do, like ScoreText or PlayButton, instead of ${plain.slice(0, 2).map((x) => x.c.name).join(' and ')}. Click one in Design and change its name at the top right. Blocks update by themselves.`, { compId: plain[0].c.id });
  const order = { error: 0, warn: 1, tip: 2 };
  out.sort((a, b) => order[a.level] - order[b.level]);
  if (!out.some((x) => x.level === 'error' || x.level === 'warn')) out.unshift({ level: 'ok', text: all.length ? 'No problems found. Press Run to try your app!' : 'No problems found.' });
  return out;
}

/* ---------- lessons ---------- */
// A step is done when its check returns true. Checks get { app, ws, comps(type), blocks(type), inside(block, type), handlers(type, event), ran, events, clicks(name) }.
// "ran", "events" and "clicks" only count what happened since that step started, so "run it" steps need a fresh run.
export function lessonContext(app, ws, since) {
  const all = live(ws); const comps = allComponents(app);
  const ctx = {
    app, ws,
    comps: (type) => comps.filter((x) => x.c.type === type).map((x) => x.c),
    blocks: (type) => all.filter((b) => b.type === type),
    inside: (block, type) => (block ? block.getDescendants(false).filter((b) => b !== block && b.type === type && b.isEnabled()) : []),
    handlers: (compType, event) => all.filter((b) => b.type === 'ea_on_event' && b.getFieldValue('EVENT') === event && comps.some((x) => x.c.type === compType && x.c.name === b.getFieldValue('COMP'))),
    compOf: (b, field = 'COMP') => findByName(app, b.getFieldValue(field))?.c,
    ran: since.runs > 0,
    events: since.events,
    clicks: (name) => since.events.filter((e) => e.event === 'click' && (!name || e.name === name)).length,
    keys: (key) => since.events.filter((e) => e.name === 'key' && (!key || e.event === key)).length,
  };
  return ctx;
}
const setText = (c, b, type) => c.inside(b, 'ea_set').some((s) => s.getFieldValue('PROP') === 'text' && c.compOf(s)?.type === type);

export const LESSONS = [
  {
    id: 'first-app', title: 'Your first app', icon: 'hand', color: '#3b82f6', level: 'Start here', mins: 5,
    desc: 'Make a button that changes some words when you click it.',
    steps: [
      { text: 'In **Design**, drag a **Button** from the left onto the phone.', hint: 'Press and hold on “Button”, move it onto the white screen, then let go.', done: (c) => c.comps('button').length > 0 },
      { text: 'Click the button on the phone. On the right, change its **Text** to something like “Press me”.', hint: 'The right side shows everything you can change about the selected thing.', done: (c) => c.comps('button').some((b) => b.props.text && b.props.text !== 'Click me') },
      { text: 'Now drag a **Text** onto the phone, under the button.', hint: '“Text” shows words on the screen. Your blocks can change them.', done: (c) => c.comps('label').length > 0 },
      { text: 'Open **Blocks** at the top. On the left, click your button’s name, then drag “**when … is clicked**” into the big empty space.', hint: 'Things on your screen are listed under Screen1. Each one has its own blocks.', view: 'blocks', done: (c) => c.handlers('button', 'click').length > 0 },
      { text: 'Click your Text’s name on the left. Drag “**set … Text to**” inside the “when … is clicked” block, then type something fun in it.', hint: 'Blocks snap together like puzzle pieces. Drop it into the gap inside the orange block.', done: (c) => c.handlers('button', 'click').some((b) => setText(c, b, 'label')) },
      { text: 'Press **Run** (top right), then click your button in the preview. 🎉', hint: 'The preview is your real app. Click the button inside the phone on the right.', done: (c) => c.ran && c.clicks() > 0 },
    ],
    next: 'Change the text color too: add “set … Color to” in the same event.',
  },
  {
    id: 'counter', title: 'Count the clicks', icon: 'hash', color: '#22c55e', level: 'Start here', mins: 5,
    desc: 'Use numbers that change: every click adds one.',
    steps: [
      { text: 'Add a **Text** to the screen and change its Text to **0**.', hint: 'Click the Text on the phone, then type 0 in “Text” on the right.', done: (c) => c.comps('label').some((l) => String(l.props.text).trim() === '0') },
      { text: 'Add a **Button** and make its Text say “+1”.', hint: 'Drag Button from the left, then change its Text on the right.', done: (c) => c.comps('button').length > 0 },
      { text: 'In **Blocks**, add “**when … is clicked**” for your button.', hint: 'Click your button’s name under Screen1 on the left.', view: 'blocks', done: (c) => c.handlers('button', 'click').length > 0 },
      { text: 'From your Text’s blocks, put “**change … Text by 1**” inside it.', hint: '“change … by” adds a number to what is already there. 0 becomes 1, then 2, then 3…', done: (c) => c.handlers('button', 'click').some((b) => c.inside(b, 'ea_change').some((s) => c.compOf(s)?.type === 'label')) },
      { text: 'Press **Run** and click your button **3 times**.', hint: 'Watch the number go up in the preview.', done: (c) => c.ran && c.clicks() >= 3 },
    ],
    next: 'Add a second button that changes the Text by -1, and a third that sets it back to 0.',
  },
  {
    id: 'square', title: 'Draw with a loop', icon: 'brush', color: '#f59e0b', level: 'Next', mins: 6,
    desc: 'Make the turtle draw a square, then any shape you like.',
    steps: [
      { text: 'Add a **Drawing area** to the screen.', hint: 'It’s in the list on the left in Design.', done: (c) => c.comps('canvas').length > 0 },
      { text: 'In **Blocks** → **Events**, drag in “**when the app starts**”.', hint: 'This runs once, as soon as the app opens.', view: 'blocks', done: (c) => c.blocks('ea_on_start').length > 0 },
      { text: 'From **Loops**, put “**repeat 10 times**” inside it, and change 10 to **4**.', hint: 'A square has 4 sides, so we repeat 4 times.', done: (c) => c.blocks('ea_on_start').some((b) => c.inside(b, 'controls_repeat_ext').length || c.inside(b, 'controls_repeat').length) },
      { text: 'From **Drawing**, put “**move forward**” and then “**turn right 90°**” inside the repeat.', hint: 'Move, turn, move, turn… four times makes a square.', done: (c) => c.blocks('ea_on_start').some((b) => [...c.inside(b, 'controls_repeat_ext'), ...c.inside(b, 'controls_repeat')].some((r) => c.inside(r, 'ea_pen_move').length && c.inside(r, 'ea_pen_turn').length)) },
      { text: 'Press **Run** and watch the turtle draw!', hint: 'If it looks wrong, check that both blocks are inside the repeat.', done: (c) => c.ran },
    ],
    next: 'Try repeat 5 and turn 72° for a pentagon, or repeat 36 with turn 10° for a circle.',
  },
  {
    id: 'choice', title: 'Make a choice with if', icon: 'split', color: '#8b5cf6', level: 'Next', mins: 8,
    desc: 'The app answers differently depending on what someone types.',
    steps: [
      { text: 'Add a **Text box**, a **Button** and a **Text** to the screen.', hint: 'The Text box is where people type. Turn on “Numbers only” for it on the right.', done: (c) => c.comps('textbox').length > 0 && c.comps('button').length > 0 && c.comps('label').length > 0 },
      { text: 'In **Blocks**, add “**when … is clicked**” for the button.', hint: 'Click the button’s name under Screen1 on the left.', view: 'blocks', done: (c) => c.handlers('button', 'click').length > 0 },
      { text: 'From **Logic**, put “**if … do … else**” inside it.', hint: 'Use the “if … else” block (two gaps), or click the gear on “if” and drag “else” in.', done: (c) => c.handlers('button', 'click').some((b) => c.inside(b, 'controls_if').some((i) => i.getInput('ELSE'))) },
      { text: 'Snap a compare block (**=  <  >**) from Logic into the if. Compare your Text box’s **Text** with a number, like 10.', hint: 'The Text box’s “Text” block is in its list of blocks. Type a number into the other side.', done: (c) => c.handlers('button', 'click').some((b) => c.inside(b, 'controls_if').some((i) => { const cond = i.getInputTargetBlock('IF0'); return cond && cond.type === 'logic_compare' && [cond, ...c.inside(cond, 'ea_get')].some((g) => g.type === 'ea_get' && c.compOf(g)?.type === 'textbox'); })) },
      { text: 'Put a “**set … Text to**” block in **both** parts (do and else), so the app answers either way.', hint: 'For example “That’s a big number!” and “That’s a small number.”', done: (c) => c.handlers('button', 'click').some((b) => c.inside(b, 'controls_if').some((i) => { const d = i.getInputTargetBlock('DO0'), e = i.getInputTargetBlock('ELSE'); const has = (x) => x && [x, ...x.getDescendants(false)].some((s) => s.type === 'ea_set'); return has(d) && has(e); })) },
      { text: 'Press **Run**, type a number and click the button. Try a big one and a small one.', hint: 'Both answers should show up, depending on the number.', done: (c) => c.ran && c.clicks() >= 2 },
    ],
    next: 'Add “else if” (with the gear) for a third answer, like “Exactly 10!”.',
  },
  {
    id: 'sprite', title: 'Move a sprite with keys', icon: 'gamepad-2', color: '#ef4444', level: 'Games', mins: 8,
    desc: 'The start of every game: a character you can move.',
    steps: [
      { text: 'Add a **Drawing area** to the screen. Sprites live there.', hint: 'Drag it from the list on the left in Design.', done: (c) => c.comps('canvas').length > 0 },
      { text: 'In **Blocks**, add “**when the app starts**” and put “**make sprite**” inside it (from **Sprites**). Pick an emoji for it.', hint: 'Click the emoji in the block to choose how your sprite looks.', view: 'blocks', done: (c) => c.blocks('ea_on_start').some((b) => c.inside(b, 'ea_sprite_make').length) },
      { text: 'From **Events**, add “**when key … is pressed**” and choose the **→ right arrow**.', hint: 'Click the key name in the block to pick another key.', done: (c) => c.blocks('ea_on_key').some((b) => b.getFieldValue('KEY') === 'ArrowRight') },
      { text: 'Inside it, put “**change sprite … x by 10**” from Sprites.', hint: 'x is left and right. Bigger x means further right.', done: (c) => c.blocks('ea_on_key').some((b) => b.getFieldValue('KEY') === 'ArrowRight' && (c.inside(b, 'ea_sprite_change').some((s) => s.getFieldValue('PROP') === 'x') || c.inside(b, 'ea_sprite_move').length)) },
      { text: 'Do the same for the **← left arrow**, but change x by **-10**.', hint: 'Right-click the key block and choose Duplicate to save time.', done: (c) => c.blocks('ea_on_key').some((b) => b.getFieldValue('KEY') === 'ArrowLeft' && (c.inside(b, 'ea_sprite_change').length || c.inside(b, 'ea_sprite_move').length)) },
      { text: 'Press **Run**, click inside the preview, and press the arrow keys. 🎮', hint: 'Click the preview first so it hears your keys.', done: (c) => c.ran && c.keys() >= 2 },
    ],
    next: 'Add up and down arrows (change y), or use “bounce on edge” so it stays on the screen.',
  },
];
export const lessonById = (id) => LESSONS.find((l) => l.id === id);
