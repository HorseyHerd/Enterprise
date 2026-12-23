// Blocks for Enterprise Code block apps: definitions, toolbox, themes and the code they turn into.
// The code is plain JavaScript that calls the runtime in app-runtime.js (app.*, pen.*, sprite(), Button1.onClick…).
import { Blockly, javascriptGenerator as G, Order } from 'blockly';
import { COMPONENTS, COMPONENT_ORDER, EVENT_LABELS, PALETTE, COLOR_NAMES, SOUNDS, NOTES, KEYS, EMOJI, allComponents, blockProps } from './app-model.js';

export { Blockly };
let CURRENT = null; // the app being edited, for dropdowns that are made before a block has a workspace
export const setCurrentApp = (app) => { CURRENT = app; };
export const appOf = (block) => { const ws = block?.workspace; return ws?.eapp || ws?.targetWorkspace?.eapp || CURRENT || { screens: [], images: {} }; };
const comps = (app) => allComponents(app).map((x) => x.c);
const typeOf = (app, name) => comps(app).find((c) => c.name === name)?.type || null;
const propDef = (type, key) => COMPONENTS[type]?.props[key] || null;
export const propKind = (app, name, key) => propDef(typeOf(app, name), key)?.kind || 'text';
const anyPropLabel = (key) => { for (const t of COMPONENT_ORDER) { const p = COMPONENTS[t].props[key]; if (p) return p.label.replace(/ \(one per line\)/, ''); } return key; };

/* ---------- colors for blocks and categories ---------- */
export const COLORS = { events: '#E09F1F', things: '#3478D4', control: '#E36F2C', logic: '#5866D6', loops: '#2B9A57', math: '#7059D6', text: '#0F9E9E', lists: '#B84D94', variables: '#DD4B70', functions: '#8E52C6', drawing: '#5E9C30', sprites: '#CB4C37', sound: '#2E95C7', memory: '#5F7685' };
const BLOCK_STYLES = {
  event_blocks: { colourPrimary: COLORS.events, hat: 'cap' }, things_blocks: { colourPrimary: COLORS.things }, control_blocks: { colourPrimary: COLORS.control },
  logic_blocks: { colourPrimary: COLORS.logic }, loop_blocks: { colourPrimary: COLORS.loops }, math_blocks: { colourPrimary: COLORS.math }, text_blocks: { colourPrimary: COLORS.text },
  list_blocks: { colourPrimary: COLORS.lists }, variable_blocks: { colourPrimary: COLORS.variables }, variable_dynamic_blocks: { colourPrimary: COLORS.variables }, procedure_blocks: { colourPrimary: COLORS.functions },
  drawing_blocks: { colourPrimary: COLORS.drawing }, sprite_blocks: { colourPrimary: COLORS.sprites }, sound_blocks: { colourPrimary: COLORS.sound }, memory_blocks: { colourPrimary: COLORS.memory },
  hat_blocks: { colourPrimary: COLORS.events, hat: 'cap' }, colour_blocks: { colourPrimary: COLORS.things },
};
const CATEGORY_STYLES = Object.fromEntries(Object.entries(COLORS).map(([k, c]) => [k + '_category', { colour: c }]));
let themes = null;
export function theme(dark) {
  if (!themes) {
    const base = { base: Blockly.Themes.Classic, blockStyles: BLOCK_STYLES, categoryStyles: CATEGORY_STYLES, fontStyle: { family: 'Inter, system-ui, -apple-system, "Segoe UI", sans-serif', weight: '600', size: 11.5 }, startHats: true };
    themes = {
      light: Blockly.Theme.defineTheme('enterprise-light', { ...base, componentStyles: { workspaceBackgroundColour: '#f7f8fb', toolboxBackgroundColour: '#ffffff', toolboxForegroundColour: '#2a2f38', flyoutBackgroundColour: '#eef1f6', flyoutForegroundColour: '#4a515e', flyoutOpacity: 0.97, scrollbarColour: '#c5cbd5', scrollbarOpacity: 0.8, insertionMarkerColour: '#000000', insertionMarkerOpacity: 0.22, cursorColour: '#4f6bff', selectedGlowColour: '#ffd34d', selectedGlowOpacity: 0.7 } }),
      dark: Blockly.Theme.defineTheme('enterprise-dark', { ...base, componentStyles: { workspaceBackgroundColour: '#15171c', toolboxBackgroundColour: '#1b1e24', toolboxForegroundColour: '#dfe3ea', flyoutBackgroundColour: '#20242b', flyoutForegroundColour: '#c7ccd6', flyoutOpacity: 0.97, scrollbarColour: '#4a505c', scrollbarOpacity: 0.7, insertionMarkerColour: '#ffffff', insertionMarkerOpacity: 0.28, cursorColour: '#8ea2ff', selectedGlowColour: '#ffd34d', selectedGlowOpacity: 0.75 } }),
    };
  }
  return dark ? themes.dark : themes.light;
}

/* ---------- dropdowns that list the app's own things ---------- */
const spriteNames = (block) => {
  const ws = block?.workspace?.targetWorkspace || block?.workspace; const out = new Set();
  if (ws) for (const b of ws.getBlocksByType('ea_sprite_make', false)) { const n = b.getFieldValue('NAME'); if (n) out.add(n); }
  return [...out];
};
const named = (list) => list.map((c) => [c.name, c.name]);
const SOURCES = {
  'comp:event': (app) => named(comps(app).filter((c) => COMPONENTS[c.type]?.events.length)),
  'comp:rw': (app) => named(comps(app).filter((c) => blockProps(c.type, 'rw').length)),
  'comp:r': (app) => named(comps(app).filter((c) => blockProps(c.type, 'r').length)),
  'comp:num': (app) => named(comps(app).filter((c) => numProps(c.type).length)),
  'comp:any': (app) => named(comps(app).filter((c) => c.type !== 'space')),
  'comp:list': (app) => named(comps(app).filter((c) => c.type === 'list')),
  'comp:canvas': (app) => named(comps(app).filter((c) => c.type === 'canvas')),
  screen: (app) => app.screens.map((s) => [s.name, s.name]),
  event: (app, block) => (COMPONENTS[typeOf(app, block?.getFieldValue('COMP'))]?.events || ['click']).map((e) => [EVENT_LABELS[e], e]),
  'prop:rw': (app, block) => blockProps(typeOf(app, block?.getFieldValue('COMP')) || 'label', 'rw'),
  'prop:r': (app, block) => blockProps(typeOf(app, block?.getFieldValue('COMP')) || 'label', 'r'),
  'prop:num': (app, block) => numProps(typeOf(app, block?.getFieldValue('COMP')) || 'label'),
  sprite: (app, block) => spriteNames(block).map((n) => [n, n]),
  'sprite+': (app, block) => [...spriteNames(block).map((n) => [n, n]), ['the edge', 'edge'], ['the mouse', 'mouse']],
  'sprite+mouse': (app, block) => [...spriteNames(block).map((n) => [n, n]), ['the mouse', 'mouse']],
  image: (app) => Object.entries(app.images || {}).map(([id, im]) => [im.name || id, id]),
};
const EMPTY = { 'comp:event': '(add a button first)', 'comp:list': '(add a list first)', 'comp:canvas': '(add a drawing area first)', sprite: 'cat', 'sprite+': 'the edge', 'sprite+mouse': 'the mouse', image: '(add a picture in Design)' };
function numProps(type) {
  const d = COMPONENTS[type]; if (!d) return [];
  return Object.entries(d.props).filter(([k, p]) => p.block === 'rw' && (p.kind === 'number' || (k === 'text' && (type === 'label' || type === 'textbox')))).map(([k, p]) => [p.label, k]);
}
function missingLabel(src, v) {
  if (src.startsWith('comp:') || src === 'screen') return `${v} (missing)`;
  if (src.startsWith('prop:')) return anyPropLabel(v);
  if (src === 'event') return EVENT_LABELS[v] || v;
  if (src === 'image') return '(missing picture)';
  return v;
}
function eaOptions(f) {
  const block = f.getSourceBlock?.() || null;
  let opts = [];
  try { opts = (SOURCES[f.source]?.(appOf(block), block) || []).slice(); } catch { opts = []; }
  const cur = f.pending_ !== undefined ? f.pending_ : f.getValue?.();
  if (cur != null && cur !== '' && !opts.some((o) => o[1] === cur)) opts.push([missingLabel(f.source || '', cur), cur]);
  if (!opts.length) opts.push([EMPTY[f.source] || '(none)', f.source === 'sprite' ? 'cat' : f.source === 'sprite+' ? 'edge' : f.source === 'sprite+mouse' ? 'mouse' : '']);
  return opts;
}
class FieldEA extends Blockly.FieldDropdown {
  constructor(source, config) {
    super(Blockly.Field.SKIP_SETUP);
    this.source = source;
    this.setOptions(function () { return eaOptions(this); });
    if (config) this.configure_(config);
  }
  doClassValidation_(v) { return v == null ? null : String(v); }
  doValueUpdate_(v) { this.pending_ = v; try { this.getOptions(false); } finally { this.pending_ = undefined; } super.doValueUpdate_(v); }
  static fromJson(o) { return new FieldEA(o.source, o); }
}
/** A dropdown whose menu is a grid (colors, emoji). */
class FieldGrid extends Blockly.FieldDropdown {
  showEditor_(e) {
    super.showEditor_(e);
    const content = Blockly.DropDownDiv.getContentDiv(); const menu = content.querySelector('.blocklyDropdownMenu');
    if (menu) { menu.classList.add('ea-grid-menu', this.gridClass || ''); content.style.height = 'auto'; Blockly.DropDownDiv.showPositionedByField(this, this.dropdownDispose_.bind(this)); }
  }
}
const swatchSrc = (c) => 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22"><rect x="1.5" y="1.5" width="19" height="19" rx="6" fill="${c}" stroke="rgba(0,0,0,.28)" stroke-width="1.2"/></svg>`);
class FieldSwatch extends FieldGrid {
  constructor(value) { super(PALETTE.map((c) => [{ src: swatchSrc(c), width: 20, height: 20, alt: COLOR_NAMES[c] || c }, c])); this.gridClass = 'ea-swatches'; if (value) this.setValue(value); }
  doClassValidation_(v) { return typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : null; }
  doValueUpdate_(v) { // colors that are not in the palette (from code or older files) still show
    if (!this.getOptions(true).some((o) => o[1] === v)) this.setOptions([...PALETTE.map((c) => [{ src: swatchSrc(c), width: 20, height: 20, alt: COLOR_NAMES[c] || c }, c]), [{ src: swatchSrc(v), width: 20, height: 20, alt: v }, v]]);
    super.doValueUpdate_(v);
  }
  static fromJson(o) { return new FieldSwatch(o.value); }
}
class FieldEmoji extends FieldGrid {
  constructor(value) { super(EMOJI.map((e) => [e, e])); this.gridClass = 'ea-emojis'; if (value) this.setValue(value); }
  doClassValidation_(v) { return v ? String(v) : null; }
  doValueUpdate_(v) { if (!this.getOptions(true).some((o) => o[1] === v)) this.setOptions([...EMOJI.map((e) => [e, e]), [v, v]]); super.doValueUpdate_(v); }
  static fromJson(o) { return new FieldEmoji(o.value); }
}

/* ---------- block definitions ---------- */
const F = (name, source) => ({ type: 'field_ea', name, source });
const VAL = (name, check) => (check ? { type: 'input_value', name, check } : { type: 'input_value', name });
const DD = (name, options) => ({ type: 'field_dropdown', name, options });
const NUMF = (name, value, min, max, precision) => ({ type: 'field_number', name, value, min, max, precision });
const TXT = (name, text) => ({ type: 'field_input', name, text });
const STMT = { previousStatement: null, nextStatement: null };
const hatDef = (type, message, args, tooltip, extra = {}) => ({ type, message0: message, args0: args, message1: '%1', args1: [{ type: 'input_statement', name: 'DO' }], style: 'event_blocks', tooltip, ...extra });
const stmt = (type, style, message, args, tooltip, extra = {}) => ({ type, message0: message, args0: args, ...STMT, style, tooltip, inputsInline: true, ...extra });
const val = (type, style, message, args, tooltip, output = null, extra = {}) => ({ type, message0: message, args0: args, output, style, tooltip, inputsInline: true, ...extra });

const DEFS = [
  // Events
  hatDef('ea_on_start', 'when the app starts', [], 'Runs once, as soon as the app opens.'),
  hatDef('ea_on_event', 'when %1 %2', [F('COMP', 'comp:event'), F('EVENT', 'event')], 'Runs every time this happens.', { extensions: ['ea_follow_comp'] }),
  hatDef('ea_on_screen', 'when screen %1 opens', [F('SCREEN', 'screen')], 'Runs every time this screen is shown.'),
  hatDef('ea_on_key', 'when key %1 is pressed', [DD('KEY', KEYS)], 'Runs when someone presses this key on the keyboard.'),
  hatDef('ea_every', 'every %1 seconds', [NUMF('SECS', 1, 0.02, 3600)], 'Runs again and again, with this much time in between. Good for games and clocks.'),
  hatDef('ea_on_sprite_click', 'when sprite %1 is clicked', [F('NAME', 'sprite')], 'Runs when someone clicks this sprite.'),
  // Screen and things
  stmt('ea_set', 'things_blocks', 'set %1 %2 to %3', [F('COMP', 'comp:rw'), F('PROP', 'prop:rw'), VAL('VALUE')], 'Changes something about a thing on the screen.', { extensions: ['ea_follow_comp'] }),
  val('ea_get', 'things_blocks', '%1 %2', [F('COMP', 'comp:r'), F('PROP', 'prop:r')], 'What a thing on the screen has right now, like the text in a text box.', null, { extensions: ['ea_follow_comp'] }),
  stmt('ea_change', 'things_blocks', 'change %1 %2 by %3', [F('COMP', 'comp:num'), F('PROP', 'prop:num'), VAL('BY')], 'Adds to a number. Use a minus number to take away.', { extensions: ['ea_follow_comp'] }),
  stmt('ea_show', 'things_blocks', '%1 %2', [DD('ACTION', [['show', 'show'], ['hide', 'hide']]), F('COMP', 'comp:any')], 'Shows or hides a thing on the screen.'),
  stmt('ea_screen_set', 'things_blocks', 'set screen %1 %2 to %3', [F('SCREEN', 'screen'), DD('PROP', [['title', 'title'], ['background', 'background']]), VAL('VALUE')], 'Changes the title or background of a screen.'),
  stmt('ea_goto_screen', 'things_blocks', 'go to screen %1', [F('SCREEN', 'screen')], 'Shows another screen of your app.'),
  stmt('ea_list_add', 'things_blocks', 'add %1 to %2', [VAL('ITEM'), F('LIST', 'comp:list')], 'Adds a new line at the end of a list.'),
  stmt('ea_list_remove', 'things_blocks', 'remove %1 from %2', [VAL('ITEM'), F('LIST', 'comp:list')], 'Takes a line out of a list.'),
  stmt('ea_list_clear', 'things_blocks', 'empty the list %1', [F('LIST', 'comp:list')], 'Takes everything out of a list.'),
  // Control
  stmt('ea_message', 'control_blocks', 'show message %1', [VAL('TEXT')], 'Pops up a short message at the bottom of the app.'),
  val('ea_ask', 'control_blocks', 'ask %1 and wait', [VAL('QUESTION')], 'Asks a question and waits for the answer.'),
  stmt('ea_print', 'control_blocks', 'print %1', [VAL('VALUE')], 'Writes in the console under the preview. Good for checking what your program is doing.'),
  stmt('ea_wait', 'control_blocks', 'wait %1 seconds', [VAL('SECS', 'Number')], 'Waits before doing the next block.'),
  { type: 'ea_forever', message0: 'forever', message1: '%1', args1: [{ type: 'input_statement', name: 'DO' }], previousStatement: null, style: 'loop_blocks', tooltip: 'Does the blocks inside again and again, until the app stops.' },
  { type: 'ea_stop', message0: 'stop these blocks', previousStatement: null, style: 'control_blocks', tooltip: 'Stops the blocks that are running here. Other events keep working.' },
  val('ea_key_down', 'control_blocks', 'key %1 is down?', [DD('KEY', KEYS)], 'True while this key is held down.', 'Boolean'),
  val('ea_timer', 'control_blocks', 'seconds since the start', [], 'How long the app has been running.', 'Number'),
  val('ea_now', 'control_blocks', 'current %1', [DD('PART', [['hour', 'hour'], ['minute', 'minute'], ['second', 'second'], ['day', 'day'], ['month', 'month'], ['year', 'year'], ['day of the week', 'weekday']])], 'The time or date right now.'),
  // Drawing
  stmt('ea_pen_move', 'drawing_blocks', 'move %1 %2 steps', [DD('DIR', [['forward', 'forward'], ['back', 'back']]), VAL('STEPS', 'Number')], 'Moves the pen. If the pen is down, it draws a line.'),
  stmt('ea_pen_turn', 'drawing_blocks', 'turn %1 %2 degrees', [DD('DIR', [['right ↻', 'right'], ['left ↺', 'left']]), VAL('DEG', 'Number')], 'Turns the pen. 90 degrees is a corner, 360 is all the way around.'),
  stmt('ea_pen_goto', 'drawing_blocks', 'go to x %1 y %2', [VAL('X', 'Number'), VAL('Y', 'Number')], 'Moves the pen to a spot. The middle is x 0, y 0. Up is a bigger y.'),
  stmt('ea_pen_heading', 'drawing_blocks', 'point in direction %1', [VAL('DEG', 'Number')], '0 is up, 90 is right, 180 is down and 270 is left.'),
  stmt('ea_pen_home', 'drawing_blocks', 'go back to the middle', [], 'Moves the pen to the middle and points it up.'),
  stmt('ea_pen_updown', 'drawing_blocks', 'pen %1', [DD('STATE', [['down (draws)', 'down'], ['up (does not draw)', 'up']])], 'With the pen up, moving does not draw.'),
  stmt('ea_pen_color', 'drawing_blocks', 'set pen color to %1', [VAL('COLOR')], 'The color of lines, shapes and words you draw.'),
  stmt('ea_pen_size', 'drawing_blocks', 'set pen size to %1', [VAL('SIZE', 'Number')], 'How thick the lines are.'),
  stmt('ea_pen_fill', 'drawing_blocks', 'fill shapes with %1', [VAL('COLOR')], 'Circles and rectangles are filled with this color.'),
  stmt('ea_pen_nofill', 'drawing_blocks', 'stop filling shapes', [], 'Circles and rectangles are drawn as outlines.'),
  stmt('ea_pen_circle', 'drawing_blocks', 'draw a circle, radius %1', [VAL('R', 'Number')], 'Draws a circle around the pen.'),
  stmt('ea_pen_rect', 'drawing_blocks', 'draw a rectangle %1 wide %2 tall', [VAL('W', 'Number'), VAL('H', 'Number')], 'Draws a rectangle around the pen.'),
  stmt('ea_pen_dot', 'drawing_blocks', 'draw a dot, size %1', [VAL('SIZE', 'Number')], 'Draws a round dot where the pen is.'),
  stmt('ea_pen_write', 'drawing_blocks', 'write %1 size %2', [VAL('TEXT'), VAL('SIZE', 'Number')], 'Writes words where the pen is.'),
  stmt('ea_pen_stamp', 'drawing_blocks', 'stamp %1 size %2', [VAL('EMOJI'), VAL('SIZE', 'Number')], 'Draws an emoji where the pen is.'),
  stmt('ea_pen_clear', 'drawing_blocks', 'clear the drawing', [], 'Wipes everything you drew. The pen stays where it is.'),
  stmt('ea_pen_speed', 'drawing_blocks', 'set drawing speed to %1', [DD('SPEED', [['slow', 'slow'], ['normal', 'normal'], ['fast', 'fast'], ['instant', 'instant']])], 'How fast the pen moves.'),
  stmt('ea_pen_look', 'drawing_blocks', 'make the pen look like %1', [DD('LOOK', [['an arrow', 'arrow'], ['a turtle 🐢', 'turtle'], ['a rocket 🚀', 'rocket'], ['a pencil ✏️', 'pencil'], ['a cat 🐱', 'cat'], ['a bee 🐝', 'bee'], ['nothing (hidden)', 'none']])], 'Changes how the pen looks. It still draws the same.'),
  stmt('ea_pen_use', 'drawing_blocks', 'draw on %1', [F('CANVAS', 'comp:canvas')], 'Picks the drawing area the pen draws on, if you have more than one.'),
  val('ea_pen_get', 'drawing_blocks', 'pen %1', [DD('PART', [['x', 'x'], ['y', 'y'], ['direction', 'heading']])], 'Where the pen is, or which way it points.', 'Number'),
  val('ea_mouse', 'drawing_blocks', '%1 mouse %2', [F('CANVAS', 'comp:canvas'), DD('PART', [['x', 'mouseX'], ['y', 'mouseY'], ['is pressed?', 'mouseDown']])], 'Where the mouse is over a drawing area.'),
  // Sprites
  stmt('ea_sprite_make', 'sprite_blocks', 'make sprite %1 look like %2 at x %3 y %4', [TXT('NAME', 'cat'), VAL('LOOK'), VAL('X', 'Number'), VAL('Y', 'Number')], 'Puts a sprite on the drawing area. Sprites can move, bump into each other and talk.'),
  stmt('ea_sprite_move', 'sprite_blocks', 'move sprite %1 by x %2 y %3', [F('NAME', 'sprite'), VAL('X', 'Number'), VAL('Y', 'Number')], 'Moves a sprite a little. Use minus numbers to go left or down.'),
  stmt('ea_sprite_goto', 'sprite_blocks', 'move sprite %1 to x %2 y %3', [F('NAME', 'sprite'), VAL('X', 'Number'), VAL('Y', 'Number')], 'Moves a sprite to a spot.'),
  stmt('ea_sprite_forward', 'sprite_blocks', 'move sprite %1 forward %2', [F('NAME', 'sprite'), VAL('STEPS', 'Number')], 'Moves a sprite the way it is pointing.'),
  stmt('ea_sprite_turn', 'sprite_blocks', 'turn sprite %1 by %2 degrees', [F('NAME', 'sprite'), VAL('DEG', 'Number')], 'Turns a sprite to the right. Minus numbers turn it left.'),
  stmt('ea_sprite_point', 'sprite_blocks', 'point sprite %1 towards %2', [F('NAME', 'sprite'), F('TARGET', 'sprite+mouse')], 'Points a sprite at another sprite or at the mouse.'),
  stmt('ea_sprite_set', 'sprite_blocks', 'set sprite %1 %2 to %3', [F('NAME', 'sprite'), DD('PROP', [['x', 'x'], ['y', 'y'], ['size', 'size'], ['direction', 'direction'], ['look', 'look'], ['visible', 'visible']]), VAL('VALUE')], 'Changes where a sprite is, how big it is or how it looks.'),
  stmt('ea_sprite_change', 'sprite_blocks', 'change sprite %1 %2 by %3', [F('NAME', 'sprite'), DD('PROP', [['x', 'x'], ['y', 'y'], ['size', 'size'], ['direction', 'direction']]), VAL('BY', 'Number')], 'Adds to a sprite’s x, y, size or direction.'),
  val('ea_sprite_get', 'sprite_blocks', 'sprite %1 %2', [F('NAME', 'sprite'), DD('PROP', [['x', 'x'], ['y', 'y'], ['size', 'size'], ['direction', 'direction'], ['look', 'look']])], 'Where a sprite is, how big it is or how it looks.'),
  stmt('ea_sprite_bounce', 'sprite_blocks', 'if sprite %1 is at the edge, bounce', [F('NAME', 'sprite')], 'Turns the sprite around when it reaches the edge.'),
  val('ea_sprite_touching', 'sprite_blocks', 'sprite %1 touches %2 ?', [F('NAME', 'sprite'), F('TARGET', 'sprite+')], 'True when a sprite bumps into another sprite, the edge or the mouse.', 'Boolean'),
  val('ea_sprite_distance', 'sprite_blocks', 'distance from sprite %1 to %2', [F('NAME', 'sprite'), F('TARGET', 'sprite+mouse')], 'How far apart they are.', 'Number'),
  stmt('ea_sprite_say', 'sprite_blocks', 'sprite %1 says %2 for %3 seconds', [F('NAME', 'sprite'), VAL('TEXT'), VAL('SECS', 'Number')], 'Shows a speech bubble over a sprite.'),
  stmt('ea_sprite_remove', 'sprite_blocks', 'remove sprite %1', [F('NAME', 'sprite')], 'Takes a sprite away.'),
  val('ea_sprite_exists', 'sprite_blocks', 'sprite %1 is there?', [F('NAME', 'sprite')], 'True if the sprite was made and not removed.', 'Boolean'),
  stmt('ea_sprite_clear', 'sprite_blocks', 'remove all sprites', [], 'Takes every sprite away.'),
  // Sound
  stmt('ea_sound_play', 'sound_blocks', 'play sound %1', [DD('SOUND', SOUNDS.map((s) => [s, s]))], 'Plays a short sound effect.'),
  stmt('ea_sound_note', 'sound_blocks', 'play note %1 for %2 beats', [DD('NOTE', NOTES.map((n) => [n, n])), VAL('BEATS', 'Number')], 'Plays a musical note and waits until it ends. One beat is half a second.'),
  stmt('ea_sound_speak', 'sound_blocks', 'say out loud %1', [VAL('TEXT')], 'Reads words out loud with the computer’s voice.'),
  // Memory
  stmt('ea_store_save', 'memory_blocks', 'remember %1 as %2', [VAL('VALUE'), TXT('KEY', 'high score')], 'Keeps a value even after the app is closed.'),
  val('ea_store_load', 'memory_blocks', 'remembered %1', [TXT('KEY', 'high score')], 'A value the app remembered. Empty if nothing was remembered yet.'),
  stmt('ea_store_forget', 'memory_blocks', 'forget %1', [TXT('KEY', 'high score')], 'Forgets a remembered value.'),
  // Values
  val('ea_color', 'things_blocks', '%1', [{ type: 'field_ea_swatch', name: 'COLOR', value: '#3b82f6' }], 'A color.', 'Colour'),
  val('ea_color_random', 'things_blocks', 'random color', [], 'A different color each time.', 'Colour'),
  val('ea_emoji', 'sprite_blocks', '%1', [{ type: 'field_ea_emoji', name: 'EMOJI', value: '🐱' }], 'An emoji. Sprites and pictures can look like it.'),
  val('ea_picture', 'sprite_blocks', 'picture %1', [F('IMAGE', 'image')], 'A picture you added in the Design tab.'),
];

let defined = false;
export function defineBlocks() {
  if (defined) return; defined = true;
  Blockly.fieldRegistry.register('field_ea', FieldEA);
  Blockly.fieldRegistry.register('field_ea_swatch', FieldSwatch);
  Blockly.fieldRegistry.register('field_ea_emoji', FieldEmoji);
  Blockly.Extensions.register('ea_follow_comp', function () {
    this.setOnChange(function (e) {
      if (e.type !== Blockly.Events.BLOCK_CHANGE || e.blockId !== this.id || e.element !== 'field') return;
      if (e.name === 'COMP') followComp(this);
      if (e.name === 'COMP' || e.name === 'PROP') followProp(this);
    });
  });
  Blockly.common.defineBlocksWithJsonArray(DEFS);
  friendlierWords();
  defineGenerators();
}
function followComp(block) {
  const app = appOf(block);
  for (const name of ['PROP', 'EVENT']) {
    const f = block.getField(name); if (!f?.source) continue;
    const opts = SOURCES[f.source](app, block);
    if (opts.length && !opts.some((o) => o[1] === f.getValue())) f.setValue(opts[0][1]);
  }
}
/** When "set X [property] to" switches to a property of another kind, the empty value slot follows (color, number, yes/no…). */
function followProp(block) {
  if (block.type !== 'ea_set' || block.isInFlyout) return;
  const conn = block.getInput('VALUE')?.connection; if (!conn) return;
  const target = conn.targetBlock(); if (target && !target.isShadow()) return;
  const app = appOf(block); const kind = propKind(app, block.getFieldValue('COMP'), block.getFieldValue('PROP'));
  const want = shadowFor(kind, propDef(typeOf(app, block.getFieldValue('COMP')), block.getFieldValue('PROP'))?.default);
  if (target?.type === want.type) return;
  conn.setShadowState(want);
}
export function shadowFor(kind, value) {
  switch (kind) {
    case 'number': return { type: 'math_number', fields: { NUM: Number(value) || 0 } };
    case 'color': return { type: 'ea_color', fields: { COLOR: /^#[0-9a-f]{6}$/i.test(value || '') ? value.toLowerCase() : '#3b82f6' } };
    case 'bool': return { type: 'logic_boolean', fields: { BOOL: value === false ? 'FALSE' : 'TRUE' } };
    case 'emoji': return { type: 'ea_emoji', fields: { EMOJI: value || '🐱' } };
    case 'image': return { type: 'ea_picture', fields: { IMAGE: value || '' } };
    default: return { type: 'text', fields: { TEXT: value == null ? '' : String(value) } };
  }
}
function friendlierWords() {
  const M = Blockly.Msg;
  Object.assign(M, {
    CONTROLS_IF_MSG_THEN: 'then', CONTROLS_REPEAT_INPUT_DO: '', CONTROLS_WHILEUNTIL_INPUT_DO: '', CONTROLS_FOR_INPUT_DO: '', CONTROLS_FOREACH_INPUT_DO: '',
    PROCEDURES_DEFNORETURN_PROCEDURE: 'do something', PROCEDURES_DEFRETURN_PROCEDURE: 'work out something', PROCEDURES_DEFNORETURN_TITLE: 'to', PROCEDURES_DEFRETURN_TITLE: 'to',
    PROCEDURES_BEFORE_PARAMS: 'with:', PROCEDURES_CALL_BEFORE_PARAMS: 'with:', NEW_VARIABLE: 'Make a variable…', NEW_VARIABLE_TITLE: 'Name of the new variable:',
    TEXT_PRINT_TITLE: 'print %1', LISTS_CREATE_WITH_INPUT_WITH: 'make a list with', TEXT_JOIN_TITLE_CREATEWITH: 'join',
  });
}

/* ---------- code ---------- */
const API_NAMES = ['app', 'pen', 'sound', 'storage', 'sprite', 'ask', 'wait', 'tick', 'num', '$b', '$err'];
const NUMERIC = new Set(['math_number', 'math_arithmetic', 'math_single', 'math_trig', 'math_constant', 'math_round', 'math_modulo', 'math_random_int', 'math_random_float', 'math_constrain', 'math_on_list', 'math_atan2', 'lists_length', 'text_length', 'ea_pen_get', 'ea_timer', 'ea_sprite_distance']);
function isNumeric(b) {
  if (!b) return true; // empty slot: the default is a number
  if (NUMERIC.has(b.type)) return true;
  if (b.type === 'ea_get') return propKind(appOf(b), b.getFieldValue('COMP'), b.getFieldValue('PROP')) === 'number';
  if (b.type === 'ea_sprite_get') return b.getFieldValue('PROP') !== 'look';
  if (b.type === 'ea_mouse') return b.getFieldValue('PART') !== 'mouseDown';
  if (b.type === 'ea_now') return b.getFieldValue('PART') !== 'weekday';
  return false;
}
/** A number from an input: things that might be text (a text box, a variable) go through num(), so "5" + 1 is 6, not "51". */
function N(b, name, order, g) {
  const t = b.getInputTargetBlock(name);
  if (isNumeric(t)) return g.valueToCode(b, name, order) || '0';
  return 'num(' + (g.valueToCode(b, name, Order.NONE) || '0') + ')';
}
const V = (b, name, g, dflt = "''") => g.valueToCode(b, name, Order.NONE) || dflt;
const Q = (s) => G.quote_(String(s ?? ''));
const ON = { click: 'onClick', change: 'onChange', enter: 'onEnter', pick: 'onPick' };
const hat = (b, g, head, args = '') => `${head}(${args}async () => {\n${g.statementToCode(b, 'DO')}});\n`;
const need = (name, what) => (name ? null : `// This block needs ${what}.\n`);

function defineGenerators() {
  const f = G.forBlock;
  f.ea_on_start = (b, g) => hat(b, g, 'app.onStart');
  f.ea_on_event = (b, g) => { const c = b.getFieldValue('COMP'); return need(c, 'a thing to watch') || hat(b, g, `${c}.${ON[b.getFieldValue('EVENT')] || 'onClick'}`); };
  f.ea_on_screen = (b, g) => { const s = b.getFieldValue('SCREEN'); return need(s, 'a screen') || hat(b, g, `${s}.onOpen`); };
  f.ea_on_key = (b, g) => hat(b, g, 'app.onKey', `${Q(b.getFieldValue('KEY'))}, `);
  f.ea_every = (b, g) => hat(b, g, 'app.every', `${Number(b.getFieldValue('SECS')) || 1}, `);
  f.ea_on_sprite_click = (b, g) => hat(b, g, 'sprite.onClick', `${Q(b.getFieldValue('NAME'))}, `);

  f.ea_set = (b, g) => { const c = b.getFieldValue('COMP'), p = b.getFieldValue('PROP'); return need(c, 'a thing to change') || `${c}.${p} = ${V(b, 'VALUE', g)};\n`; };
  f.ea_get = (b) => { const c = b.getFieldValue('COMP'); return [c ? `${c}.${b.getFieldValue('PROP')}` : "''", Order.MEMBER]; };
  f.ea_change = (b, g) => { const c = b.getFieldValue('COMP'), p = b.getFieldValue('PROP'); return need(c, 'a thing to change') || `${c}.${p} = num(${c}.${p}) + ${N(b, 'BY', Order.ADDITION, g)};\n`; };
  f.ea_show = (b) => { const c = b.getFieldValue('COMP'); return need(c, 'a thing to show or hide') || `${c}.${b.getFieldValue('ACTION') === 'hide' ? 'hide' : 'show'}();\n`; };
  f.ea_screen_set = (b, g) => { const s = b.getFieldValue('SCREEN'); return need(s, 'a screen') || `${s}.${b.getFieldValue('PROP')} = ${V(b, 'VALUE', g)};\n`; };
  f.ea_goto_screen = (b) => { const s = b.getFieldValue('SCREEN'); return need(s, 'a screen') || `app.goTo(${s});\n`; };
  f.ea_list_add = (b, g) => { const l = b.getFieldValue('LIST'); return need(l, 'a list') || `${l}.add(${V(b, 'ITEM', g)});\n`; };
  f.ea_list_remove = (b, g) => { const l = b.getFieldValue('LIST'); return need(l, 'a list') || `${l}.remove(${V(b, 'ITEM', g)});\n`; };
  f.ea_list_clear = (b) => { const l = b.getFieldValue('LIST'); return need(l, 'a list') || `${l}.clear();\n`; };

  f.ea_message = (b, g) => `app.message(${V(b, 'TEXT', g)});\n`;
  f.ea_ask = (b, g) => [`(await ask(${V(b, 'QUESTION', g)}))`, Order.ATOMIC];
  f.ea_print = (b, g) => `app.print(${V(b, 'VALUE', g)});\n`;
  f.ea_wait = (b, g) => `await wait(${N(b, 'SECS', Order.NONE, g)});\n`;
  f.ea_forever = (b, g) => `while (true) {\n${g.INDENT}await tick();\n${g.statementToCode(b, 'DO')}}\n`;
  f.ea_stop = () => 'return;\n';
  f.ea_key_down = (b) => [`app.isKeyDown(${Q(b.getFieldValue('KEY'))})`, Order.FUNCTION_CALL];
  f.ea_timer = () => ['app.seconds', Order.MEMBER];
  f.ea_now = (b) => [`app.now(${Q(b.getFieldValue('PART'))})`, Order.FUNCTION_CALL];

  f.ea_pen_move = (b, g) => `await pen.${b.getFieldValue('DIR') === 'back' ? 'back' : 'forward'}(${N(b, 'STEPS', Order.NONE, g)});\n`;
  f.ea_pen_turn = (b, g) => `await pen.${b.getFieldValue('DIR') === 'left' ? 'turnLeft' : 'turnRight'}(${N(b, 'DEG', Order.NONE, g)});\n`;
  f.ea_pen_goto = (b, g) => `await pen.goTo(${N(b, 'X', Order.COMMA, g)}, ${N(b, 'Y', Order.COMMA, g)});\n`;
  f.ea_pen_heading = (b, g) => `await pen.setHeading(${N(b, 'DEG', Order.NONE, g)});\n`;
  f.ea_pen_home = () => 'await pen.home();\n';
  f.ea_pen_updown = (b) => `pen.${b.getFieldValue('STATE') === 'up' ? 'up' : 'down'}();\n`;
  f.ea_pen_color = (b, g) => `pen.setColor(${V(b, 'COLOR', g, "'#1f2937'")});\n`;
  f.ea_pen_size = (b, g) => `pen.setSize(${N(b, 'SIZE', Order.NONE, g)});\n`;
  f.ea_pen_fill = (b, g) => `pen.setFill(${V(b, 'COLOR', g, "'#3b82f6'")});\n`;
  f.ea_pen_nofill = () => "pen.setFill('');\n";
  f.ea_pen_circle = (b, g) => `await pen.circle(${N(b, 'R', Order.NONE, g)});\n`;
  f.ea_pen_rect = (b, g) => `await pen.rectangle(${N(b, 'W', Order.COMMA, g)}, ${N(b, 'H', Order.COMMA, g)});\n`;
  f.ea_pen_dot = (b, g) => `await pen.dot(${N(b, 'SIZE', Order.NONE, g)});\n`;
  f.ea_pen_write = (b, g) => `await pen.write(${V(b, 'TEXT', g)}, ${N(b, 'SIZE', Order.COMMA, g)});\n`;
  f.ea_pen_stamp = (b, g) => `await pen.stamp(${V(b, 'EMOJI', g, "'⭐'")}, ${N(b, 'SIZE', Order.COMMA, g)});\n`;
  f.ea_pen_clear = () => 'pen.clear();\n';
  f.ea_pen_speed = (b) => `pen.speed = ${Q(b.getFieldValue('SPEED'))};\n`;
  f.ea_pen_look = (b) => `pen.look(${Q(b.getFieldValue('LOOK'))});\n`;
  f.ea_pen_use = (b) => { const c = b.getFieldValue('CANVAS'); return need(c, 'a drawing area') || `pen.use(${c});\n`; };
  f.ea_pen_get = (b) => [`pen.${b.getFieldValue('PART')}`, Order.MEMBER];
  f.ea_mouse = (b) => { const c = b.getFieldValue('CANVAS'); return [c ? `${c}.${b.getFieldValue('PART')}` : '0', Order.MEMBER]; };

  const S = (b) => `sprite(${Q(b.getFieldValue('NAME'))})`;
  f.ea_sprite_make = (b, g) => `sprite.make(${Q(b.getFieldValue('NAME'))}, ${V(b, 'LOOK', g, "'🐱'")}, ${N(b, 'X', Order.COMMA, g)}, ${N(b, 'Y', Order.COMMA, g)});\n`;
  f.ea_sprite_move = (b, g) => `${S(b)}.moveBy(${N(b, 'X', Order.COMMA, g)}, ${N(b, 'Y', Order.COMMA, g)});\n`;
  f.ea_sprite_goto = (b, g) => `${S(b)}.goTo(${N(b, 'X', Order.COMMA, g)}, ${N(b, 'Y', Order.COMMA, g)});\n`;
  f.ea_sprite_forward = (b, g) => `${S(b)}.forward(${N(b, 'STEPS', Order.NONE, g)});\n`;
  f.ea_sprite_turn = (b, g) => `${S(b)}.turn(${N(b, 'DEG', Order.NONE, g)});\n`;
  f.ea_sprite_point = (b) => `${S(b)}.pointTowards(${Q(b.getFieldValue('TARGET'))});\n`;
  f.ea_sprite_set = (b, g) => { const p = b.getFieldValue('PROP'); const v = ['look', 'visible'].includes(p) ? V(b, 'VALUE', g) : N(b, 'VALUE', Order.ASSIGNMENT, g); return `${S(b)}.${p} = ${v};\n`; };
  f.ea_sprite_change = (b, g) => `${S(b)}.${b.getFieldValue('PROP')} += ${N(b, 'BY', Order.ASSIGNMENT, g)};\n`;
  f.ea_sprite_get = (b) => [`${S(b)}.${b.getFieldValue('PROP')}`, Order.MEMBER];
  f.ea_sprite_bounce = (b) => `${S(b)}.bounceOnEdge();\n`;
  f.ea_sprite_touching = (b) => [`${S(b)}.touching(${Q(b.getFieldValue('TARGET'))})`, Order.FUNCTION_CALL];
  f.ea_sprite_distance = (b) => [`${S(b)}.distanceTo(${Q(b.getFieldValue('TARGET'))})`, Order.FUNCTION_CALL];
  f.ea_sprite_say = (b, g) => `${S(b)}.say(${V(b, 'TEXT', g)}, ${N(b, 'SECS', Order.COMMA, g)});\n`;
  f.ea_sprite_remove = (b) => `${S(b)}.remove();\n`;
  f.ea_sprite_exists = (b) => [`sprite.exists(${Q(b.getFieldValue('NAME'))})`, Order.FUNCTION_CALL];
  f.ea_sprite_clear = () => 'sprite.removeAll();\n';

  f.ea_sound_play = (b) => `sound.play(${Q(b.getFieldValue('SOUND'))});\n`;
  f.ea_sound_note = (b, g) => `await sound.note(${Q(b.getFieldValue('NOTE'))}, ${N(b, 'BEATS', Order.COMMA, g)});\n`;
  f.ea_sound_speak = (b, g) => `sound.speak(${V(b, 'TEXT', g)});\n`;
  f.ea_store_save = (b, g) => `storage.save(${Q(b.getFieldValue('KEY'))}, ${V(b, 'VALUE', g)});\n`;
  f.ea_store_load = (b) => [`storage.load(${Q(b.getFieldValue('KEY'))})`, Order.FUNCTION_CALL];
  f.ea_store_forget = (b) => `storage.forget(${Q(b.getFieldValue('KEY'))});\n`;
  f.ea_color = (b) => [Q(b.getFieldValue('COLOR')), Order.ATOMIC];
  f.ea_color_random = () => ['app.randomColor()', Order.FUNCTION_CALL];
  f.ea_emoji = (b) => [Q(b.getFieldValue('EMOJI')), Order.ATOMIC];
  f.ea_picture = (b) => [Q(b.getFieldValue('IMAGE')), Order.ATOMIC];

  // Standard blocks, made friendlier: math treats "5" as 5, asking uses the app's own box, functions can wait.
  const ARITH = { ADD: [' + ', Order.ADDITION], MINUS: [' - ', Order.SUBTRACTION], MULTIPLY: [' * ', Order.MULTIPLICATION], DIVIDE: [' / ', Order.DIVISION], POWER: [null, Order.NONE] };
  f.math_arithmetic = (b, g) => {
    const op = b.getFieldValue('OP'); const [sym, order] = ARITH[op] || ARITH.ADD;
    if (op === 'POWER') return [`Math.pow(${N(b, 'A', Order.COMMA, g)}, ${N(b, 'B', Order.COMMA, g)})`, Order.FUNCTION_CALL];
    return [N(b, 'A', order, g) + sym + N(b, 'B', order, g), order];
  };
  const CMP = { LT: ' < ', LTE: ' <= ', GT: ' > ', GTE: ' >= ' };
  const stdCompare = f.logic_compare;
  f.logic_compare = (b, g) => {
    const op = b.getFieldValue('OP'); if (!CMP[op]) return stdCompare(b, g);
    return [N(b, 'A', Order.RELATIONAL, g) + CMP[op] + N(b, 'B', Order.RELATIONAL, g), Order.RELATIONAL];
  };
  f.math_change = (b, g) => { const v = g.getVariableName(b.getFieldValue('VAR')); return `${v} = num(${v}) + ${N(b, 'DELTA', Order.ADDITION, g)};\n`; };
  f.text_print = (b, g) => `app.print(${V(b, 'TEXT', g)});\n`;
  f.text_prompt_ext = (b, g) => { const q = V(b, 'TEXT', g); return [b.getFieldValue('TYPE') === 'NUMBER' ? `num(await ask(${q}))` : `(await ask(${q}))`, b.getFieldValue('TYPE') === 'NUMBER' ? Order.FUNCTION_CALL : Order.ATOMIC]; };
  f.text_prompt = (b) => [b.getFieldValue('TYPE') === 'NUMBER' ? `num(await ask(${Q(b.getFieldValue('TEXT'))}))` : `(await ask(${Q(b.getFieldValue('TEXT'))}))`, Order.ATOMIC];
  const stdDef = f.procedures_defreturn, stdCall = f.procedures_callreturn;
  f.procedures_defreturn = f.procedures_defnoreturn = (b, g) => {
    stdDef(b, g); const key = '%' + g.getProcedureName(b.getFieldValue('NAME'));
    if (g.definitions_[key]) g.definitions_[key] = g.definitions_[key].replace(/^((?:\/\/.*\n)*)function /, '$1async function ');
    return null;
  };
  f.procedures_callreturn = (b, g) => [`(await ${stdCall(b, g)[0]})`, Order.ATOMIC];
  f.procedures_callnoreturn = (b, g) => `await ${stdCall(b, g)[0]};\n`;
}

/**
 * Turn a workspace into code. mode 'read' is for people (no hidden helpers), 'run' is for the preview
 * (marks each block so errors point at it), 'export' is for apps that run on their own.
 */
export function generate(ws, mode = 'read') {
  defineBlocks();
  const app = ws.eapp || CURRENT || { screens: [] };
  G.STATEMENT_PREFIX = mode === 'run' ? '$b(%1);\n' : null;
  G.INFINITE_LOOP_TRAP = mode === 'read' ? null : 'await tick();\n';
  G.addReservedWords([...API_NAMES, ...allComponents(app).map((x) => x.c.name), ...(app.screens || []).map((s) => s.name)].join(','));
  G.nameDB_ = undefined; // reserved words are read when the name list is made
  G.init(ws);
  const parts = [];
  for (const b of ws.getTopBlocks(true)) {
    if (b.outputConnection || b.previousConnection || !b.isEnabled()) continue; // loose blocks never run
    let code = G.blockToCode(b); if (Array.isArray(code)) code = code[0];
    if (!code) continue;
    parts.push(mode === 'run' && !b.type.startsWith('procedures_') ? `try {\n${G.prefixLines(code, G.INDENT)}} catch (e) { $err(e); }\n` : code);
  }
  let code = G.finish(parts.join('\n'));
  code = code.replace(/^\s+\n/, '').replace(/\n\s+$/, '\n').replace(/[ \t]+\n/g, '\n');
  G.STATEMENT_PREFIX = null; G.INFINITE_LOOP_TRAP = null;
  return code.trim() ? code : '';
}

/** Make the code for an app without showing its blocks (for exports, checks and AI tools). */
export function codeFor(app, mode = 'export') {
  const ws = headless(app);
  try { return generate(ws, mode); } finally { ws.dispose(); }
}
export function headless(app) {
  defineBlocks();
  const ws = new Blockly.Workspace(); ws.eapp = app;
  if (app.blocks) Blockly.serialization.workspaces.load(app.blocks, ws, { recordUndo: false });
  return ws;
}

/** After a thing is renamed in the designer, blocks that use it follow. */
export function renameInWorkspace(ws, oldName, newName) {
  let n = 0;
  for (const b of ws.getAllBlocks(false)) for (const input of b.inputList) for (const f of input.fieldRow) {
    if (f instanceof FieldEA && (f.source.startsWith('comp:') || f.source === 'screen') && f.getValue() === oldName) { f.setValue(newName); n++; }
  }
  return n;
}
/** Names the blocks use, for checks. */
/** A compact list of the blocks, for the AI (it writes blocks as Blockly JSON). */
export function blockReference() {
  const SRC = { 'comp:event': 'a thing on a screen that has events', 'comp:rw': 'a thing on a screen', 'comp:r': 'a thing on a screen', 'comp:num': 'a thing with a number', 'comp:any': 'a thing on a screen', 'comp:list': 'a List', 'comp:canvas': 'a Drawing area', screen: 'a screen name', event: 'an event of COMP', 'prop:rw': 'a property key of COMP', 'prop:r': 'a property key of COMP', 'prop:num': 'a number property key of COMP', sprite: 'a sprite name made with ea_sprite_make', 'sprite+': 'a sprite name or "edge"', 'sprite+mouse': 'a sprite name, "edge" or "mouse"', image: 'a picture id from app_describe' };
  const lines = [];
  for (const d of DEFS) {
    const args = [...(d.args0 || []), ...(d.args1 || [])];
    let msg = d.message0; (d.args0 || []).map((a, i) => [a, i + 1]).reverse().forEach(([a, i]) => { msg = msg.split('%' + i).join('[' + a.name + ']'); });
    const fields = args.filter((a) => a.type.startsWith('field')).map((a) => a.name + (a.type === 'field_dropdown' ? ' = ' + a.options.map((o) => JSON.stringify(o[1])).join('|') : a.type === 'field_ea' ? ' = ' + (SRC[a.source] || a.source) : a.type === 'field_number' ? ' = number' : a.type === 'field_input' ? ' = text' : ''));
    const inputs = args.filter((a) => a.type === 'input_value').map((a) => a.name + (a.check ? ':' + [].concat(a.check).join('/') : ''));
    const stmts = args.filter((a) => a.type === 'input_statement').map((a) => a.name);
    const kind = d.output !== undefined ? 'value' : 'previousStatement' in d ? 'statement' : 'event (top block)';
    lines.push(`${d.type} [${kind}] "${msg}"${fields.length ? ' | fields: ' + fields.join('; ') : ''}${inputs.length ? ' | inputs: ' + inputs.join(', ') : ''}${stmts.length ? ' | statements: ' + stmts.join(', ') : ''}`);
  }
  return lines.join('\n');
}

export function usedNames(ws) {
  const out = []; for (const b of ws.getAllBlocks(false)) for (const input of b.inputList) for (const f of input.fieldRow) if (f instanceof FieldEA && f.getValue()) out.push({ block: b, field: f.name, source: f.source, value: f.getValue() });
  return out;
}

/* ---------- toolbox ---------- */
const blk = (type, fields, inputs) => {
  const o = { kind: 'block', type }; if (fields) o.fields = fields;
  if (inputs) o.inputs = Object.fromEntries(Object.entries(inputs).map(([k, v]) => [k, { shadow: v }]));
  return o;
};
const num = (n) => ({ type: 'math_number', fields: { NUM: n } });
const txt = (t) => ({ type: 'text', fields: { TEXT: t } });
const color = (c) => ({ type: 'ea_color', fields: { COLOR: c } });
const emoji = (e) => ({ type: 'ea_emoji', fields: { EMOJI: e } });
const label = (text) => ({ kind: 'label', text });
const SAMPLE = { text: 'Hello!', items: 'One\nTwo', hint: 'Type here', value: 50, emoji: '⭐' };
function setBlock(c, key) {
  const p = COMPONENTS[c.type].props[key]; const v = key in SAMPLE && p.kind !== 'number' && p.kind !== 'bool' ? SAMPLE[key] : key === 'value' && p.kind === 'number' ? 50 : p.default;
  return blk('ea_set', { COMP: c.name, PROP: key }, { VALUE: shadowFor(p.kind, p.kind === 'color' ? (c.props[key] || '#ef4444') : v) });
}
const MAIN = { button: ['text', 'background'], label: ['text', 'color', 'fontSize'], textbox: ['text', 'hint'], checkbox: ['checked'], slider: ['value'], dropdown: ['value', 'items'], image: ['emoji', 'size'], list: ['items'], canvas: ['background'], progress: ['value'], row: [], space: [] };
const MAIN_GET = { button: 'text', label: 'text', textbox: 'text', checkbox: 'checked', slider: 'value', dropdown: 'value', image: 'emoji', list: 'picked', progress: 'value' };
function componentBlocks(c) {
  const d = COMPONENTS[c.type]; const out = [];
  for (const e of d.events) out.push(blk('ea_on_event', { COMP: c.name, EVENT: e }));
  for (const k of MAIN[c.type] || []) if (d.props[k]?.block === 'rw') out.push(setBlock(c, k));
  if (c.type === 'label' || c.type === 'progress') out.push(blk('ea_change', { COMP: c.name, PROP: c.type === 'label' ? 'text' : 'value' }, { BY: num(1) }));
  if (c.type === 'list') { out.push(blk('ea_list_add', { LIST: c.name }, { ITEM: txt('New item') }), blk('ea_list_remove', { LIST: c.name }, { ITEM: txt('New item') }), blk('ea_list_clear', { LIST: c.name })); out.push(blk('ea_get', { COMP: c.name, PROP: 'count' })); }
  if (c.type === 'canvas') out.push(blk('ea_pen_use', { CANVAS: c.name }), blk('ea_mouse', { CANVAS: c.name, PART: 'mouseX' }), blk('ea_mouse', { CANVAS: c.name, PART: 'mouseY' }), blk('ea_mouse', { CANVAS: c.name, PART: 'mouseDown' }));
  if (MAIN_GET[c.type]) out.push(blk('ea_get', { COMP: c.name, PROP: MAIN_GET[c.type] }));
  const rw = blockProps(c.type, 'rw'); const extra = rw.find(([, k]) => !(MAIN[c.type] || []).includes(k));
  if (extra) { out.push(label('Anything else about ' + c.name)); out.push(setBlock(c, extra[1])); }
  const r = blockProps(c.type, 'r'); const extraGet = r.find(([, k]) => k !== MAIN_GET[c.type]);
  if (extraGet && c.type !== 'list') out.push(blk('ea_get', { COMP: c.name, PROP: extraGet[1] }));
  if (c.type !== 'space') out.push(blk('ea_show', { ACTION: 'hide', COMP: c.name }), blk('ea_show', { ACTION: 'show', COMP: c.name }));
  return out;
}

/** The toolbox for an app: screens and their things first, then everything else. */
export function toolbox(app) {
  defineBlocks();
  const screens = app.screens.map((s) => {
    const kids = [];
    const walk = (list) => { for (const c of list) { if (c.type !== 'space') kids.push({ kind: 'category', name: c.name, categorystyle: 'things_category', contents: componentBlocks(c) }); if (c.children) walk(c.children); } };
    walk(s.components);
    return { kind: 'category', name: s.name, categorystyle: 'things_category', expanded: app.screens.length === 1 ? 'true' : undefined, contents: [
      blk('ea_on_screen', { SCREEN: s.name }), blk('ea_goto_screen', { SCREEN: s.name }), blk('ea_screen_set', { SCREEN: s.name, PROP: 'title' }, { VALUE: txt('My app') }), blk('ea_screen_set', { SCREEN: s.name, PROP: 'background' }, { VALUE: color('#fef3c7') }),
      ...kids] };
  });
  return { kind: 'categoryToolbox', contents: [
    { kind: 'category', name: 'Events', categorystyle: 'events_category', contents: [blk('ea_on_start'), blk('ea_on_event'), blk('ea_on_key', { KEY: ' ' }), blk('ea_every', { SECS: 1 }), blk('ea_on_sprite_click')] },
    ...screens,
    { kind: 'category', name: 'Control', categorystyle: 'control_category', contents: [
      blk('ea_wait', null, { SECS: num(1) }), blk('ea_message', null, { TEXT: txt('Well done!') }), blk('ea_ask', null, { QUESTION: txt('What is your name?') }), blk('ea_print', null, { VALUE: txt('Hello') }), blk('ea_stop'),
      blk('ea_key_down', { KEY: 'ArrowRight' }), blk('ea_timer'), blk('ea_now', { PART: 'hour' })] },
    { kind: 'category', name: 'Logic', categorystyle: 'logic_category', contents: [blk('controls_if'), { kind: 'block', type: 'controls_if', extraState: { hasElse: true } }, blk('logic_compare'), blk('logic_operation'), blk('logic_negate'), blk('logic_boolean'), blk('logic_ternary')] },
    { kind: 'category', name: 'Loops', categorystyle: 'loops_category', contents: [blk('controls_repeat_ext', null, { TIMES: num(10) }), blk('ea_forever'), blk('controls_whileUntil'), blk('controls_for', null, { FROM: num(1), TO: num(10), BY: num(1) }), blk('controls_forEach'), blk('controls_flow_statements')] },
    { kind: 'category', name: 'Math', categorystyle: 'math_category', contents: [blk('math_number', { NUM: 0 }), blk('math_arithmetic', null, { A: num(1), B: num(1) }), blk('math_random_int', null, { FROM: num(1), TO: num(10) }), blk('math_round', null, { NUM: num(3.1) }), blk('math_single', null, { NUM: num(9) }), blk('math_modulo', null, { DIVIDEND: num(10), DIVISOR: num(3) }), blk('math_number_property', null, { NUMBER_TO_CHECK: num(4) }), blk('math_constrain', null, { VALUE: num(50), LOW: num(1), HIGH: num(100) }), blk('math_trig', null, { NUM: num(45) }), blk('math_constant'), blk('math_random_float'), blk('math_on_list')] },
    { kind: 'category', name: 'Text', categorystyle: 'text_category', contents: [blk('text'), blk('text_join'), blk('text_length', null, { VALUE: txt('abc') }), blk('text_isEmpty', null, { VALUE: txt('') }), blk('text_indexOf', null, { FIND: txt('b') }), blk('text_charAt'), blk('text_getSubstring'), blk('text_changeCase', null, { TEXT: txt('abc') }), blk('text_trim', null, { TEXT: txt(' abc ') }), blk('text_count', null, { SUB: txt('a'), TEXT: txt('banana') }), blk('text_replace', null, { FROM: txt('a'), TO: txt('o'), TEXT: txt('banana') }), blk('text_reverse', null, { TEXT: txt('abc') })] },
    { kind: 'category', name: 'Lists', categorystyle: 'lists_category', contents: [blk('lists_create_empty'), blk('lists_create_with'), blk('lists_repeat', null, { NUM: num(5) }), blk('lists_length'), blk('lists_isEmpty'), blk('lists_indexOf'), blk('lists_getIndex'), blk('lists_setIndex'), blk('lists_getSublist'), blk('lists_split', null, { DELIM: txt(',') }), blk('lists_sort'), blk('lists_reverse')] },
    { kind: 'sep' },
    { kind: 'category', name: 'Drawing', categorystyle: 'drawing_category', contents: [
      blk('ea_pen_move', { DIR: 'forward' }, { STEPS: num(100) }), blk('ea_pen_turn', { DIR: 'right' }, { DEG: num(90) }), blk('ea_pen_goto', null, { X: num(0), Y: num(0) }), blk('ea_pen_heading', null, { DEG: num(90) }), blk('ea_pen_home'),
      blk('ea_pen_updown', { STATE: 'up' }), blk('ea_pen_updown', { STATE: 'down' }), blk('ea_pen_color', null, { COLOR: color('#ef4444') }), blk('ea_pen_size', null, { SIZE: num(5) }),
      blk('ea_pen_fill', null, { COLOR: color('#f59e0b') }), blk('ea_pen_nofill'), blk('ea_pen_circle', null, { R: num(50) }), blk('ea_pen_rect', null, { W: num(120), H: num(80) }), blk('ea_pen_dot', null, { SIZE: num(20) }),
      blk('ea_pen_write', null, { TEXT: txt('Hello!'), SIZE: num(24) }), blk('ea_pen_stamp', null, { EMOJI: emoji('⭐'), SIZE: num(40) }), blk('ea_pen_clear'), blk('ea_pen_speed', { SPEED: 'fast' }), blk('ea_pen_look', { LOOK: 'turtle' }),
      blk('ea_pen_get', { PART: 'x' }), blk('ea_pen_get', { PART: 'y' }), blk('ea_pen_get', { PART: 'heading' }), blk('ea_color_random')] },
    { kind: 'category', name: 'Sprites', categorystyle: 'sprites_category', contents: [
      blk('ea_sprite_make', { NAME: 'cat' }, { LOOK: emoji('🐱'), X: num(0), Y: num(0) }), blk('ea_sprite_move', null, { X: num(10), Y: num(0) }), blk('ea_sprite_goto', null, { X: num(0), Y: num(0) }), blk('ea_sprite_forward', null, { STEPS: num(10) }),
      blk('ea_sprite_turn', null, { DEG: num(15) }), blk('ea_sprite_point', { TARGET: 'mouse' }), blk('ea_sprite_set', { PROP: 'size' }, { VALUE: num(60) }), blk('ea_sprite_change', { PROP: 'x' }, { BY: num(10) }), blk('ea_sprite_get', { PROP: 'x' }),
      blk('ea_sprite_bounce'), blk('ea_sprite_touching', { TARGET: 'edge' }), blk('ea_sprite_distance', { TARGET: 'mouse' }), blk('ea_sprite_say', null, { TEXT: txt('Hi!'), SECS: num(2) }), blk('ea_sprite_remove'), blk('ea_sprite_exists'), blk('ea_sprite_clear'),
      blk('ea_emoji', { EMOJI: '🚀' }), blk('ea_picture')] },
    { kind: 'category', name: 'Sound', categorystyle: 'sound_category', contents: [blk('ea_sound_play', { SOUND: 'coin' }), blk('ea_sound_note', { NOTE: 'C4' }, { BEATS: num(1) }), blk('ea_sound_speak', null, { TEXT: txt('Hello!') })] },
    { kind: 'category', name: 'Memory', categorystyle: 'memory_category', contents: [blk('ea_store_save', { KEY: 'high score' }, { VALUE: num(0) }), blk('ea_store_load', { KEY: 'high score' }), blk('ea_store_forget', { KEY: 'high score' })] },
    { kind: 'sep' },
    { kind: 'category', name: 'Variables', categorystyle: 'variables_category', custom: 'VARIABLE' },
    { kind: 'category', name: 'Functions', categorystyle: 'functions_category', custom: 'PROCEDURE' },
  ] };
}

/** Styles for Blockly's menus and toolbox inside Enterprise. */
export const BLOCKS_CSS = `
.ea-grid-menu.blocklyDropdownMenu{display:grid!important;gap:2px;padding:6px!important}
.ea-grid-menu.ea-swatches{grid-template-columns:repeat(6,30px)}
.ea-grid-menu.ea-emojis{grid-template-columns:repeat(8,34px)}
.ea-grid-menu .blocklyMenuItem{padding:4px!important;min-width:0!important;display:flex;justify-content:center;border-radius:6px}
.ea-grid-menu.ea-emojis .blocklyMenuItem{font-size:20px;line-height:1.2}
.ea-grid-menu .blocklyMenuItemCheckbox{display:none!important}
.blk-host .blocklyToolbox{padding-top:6px}
.blk-host .blocklyTreeRow,.blk-host .blocklyToolboxCategory{border-radius:0 8px 8px 0;margin-bottom:2px;height:30px;line-height:30px}
.blk-host .blocklyTreeLabel,.blk-host .blocklyToolboxCategoryLabel{font:600 12.5px var(--font)}
.blk-host .blocklyFlyoutLabelText{font:600 12px var(--font);fill:var(--text-2)}
`;
