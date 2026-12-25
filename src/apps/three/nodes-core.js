// Visual scripting for Enterprise Engine: node types and a compiler that turns a node graph into
// the same JavaScript the runtime runs for typed scripts. No DOM here (the editor UI is in node-editor.js).

const EXEC = 'exec';
const ex = (id = 'next', label = '') => ({ id, kind: EXEC, label });
const n = (id, label, def = 0) => ({ id, kind: 'number', label, default: def });
const t = (id, label, def = '') => ({ id, kind: 'text', label, default: def });
const SFX = ['coin', 'jump', 'hit', 'explosion', 'laser', 'powerup', 'win', 'lose', 'click'];
const KEYS = ['space', 'w', 'a', 's', 'd', 'up', 'down', 'left', 'right', 'shift', 'enter', 'e', 'q', 'f', 'r', '1', '2', '3', 'mouse0'];
/** The usual actions (the editor lists the game's own ones too). They work with keys, any controller and on-screen buttons. */
const ACTIONS = [{ value: 'jump', label: 'Jump' }, { value: 'run', label: 'Run' }, { value: 'shoot', label: 'Shoot' }, { value: 'reset', label: 'Flip back over' }, { value: 'turnLeft', label: 'Turn the camera left' }, { value: 'turnRight', label: 'Turn the camera right' }];
const action = { id: 'action', type: 'action', options: ACTIONS, default: 'jump' };
/** Controller buttons by where they sit, so a block works on Xbox, PlayStation and Nintendo controllers alike. */
const PAD = [['a', 'Bottom button (A / ✕ / B)'], ['b', 'Right button (B / ○ / A)'], ['x', 'Left button (X / □ / Y)'], ['y', 'Top button (Y / △ / X)'], ['lb', 'Left shoulder'], ['rb', 'Right shoulder'], ['lt', 'Left trigger'], ['rt', 'Right trigger'], ['start', 'Start / Options / +'], ['select', 'View / Create / −'], ['up', 'D-pad up'], ['down', 'D-pad down'], ['left', 'D-pad left'], ['right', 'D-pad right'], ['ls', 'Left stick press'], ['rs', 'Right stick press']].map(([value, label]) => ({ value, label }));
const PLAYERS = [{ value: '1', label: 'Player 1' }, { value: '2', label: 'Player 2' }, { value: '3', label: 'Player 3' }, { value: '4', label: 'Player 4' }];
const STICKS = [{ value: 'lx', label: 'Left stick ← →' }, { value: 'ly', label: 'Left stick ↓ ↑' }, { value: 'rx', label: 'Right stick ← →' }, { value: 'ry', label: 'Right stick ↓ ↑' }, { value: 'lt', label: 'Left trigger' }, { value: 'rt', label: 'Right trigger' }];
const okPad = (b) => (PAD.some((p) => p.value === b) ? b : 'a');
const okPlayer = (v) => Math.max(1, Math.min(4, parseInt(v, 10) || 1));

export const CATEGORIES = { Events: '#e5484d', Actions: '#3e7bfa', Physics: '#8e4ec6', Game: '#d6409f', Logic: '#f5a524', Values: '#30a46c', Math: '#12a594' };
/** Things that happen in a game, as a block offers them, and the game event each one listens for. */
const GAME_EVENTS = { 'an enemy is beaten': 'defeated', 'something breaks': 'broken', 'an item is picked up': 'item', 'a power-up is picked up': 'powerup', 'a checkpoint is reached': 'checkpoint', 'a switch is used': 'switch', 'a door opens': 'doorOpened', 'everything is collected': 'allCollected' };
/** Usual clip names (the editor lists the model's own clips instead). */
const CLIPS = ['idle', 'walk', 'run', 'jump', 'attack', 'dance', 'wave', 'die'];
const EFFECTS = ['stars', 'sparks', 'confetti', 'magic', 'explosion', 'puff', 'splash', 'hit'];
const who = { id: 'target', kind: 'object', label: 'who (this one if empty)' };
/** Where a tile block looks: at the x and y given, where the object is, or just under its feet. */
const TILE_PLACES = ['at x and y', 'where this object is', 'below this object'];
const tileXY = (v, E) => (v.where === 'where this object is' ? 'self.position.x, self.position.y' : v.where === 'below this object' ? 'self.position.x, self.position.y - (self.body?.size?.y || 1) / 2 - 0.5' : `${E('x')}, ${E('y')}`);
const tileLit = (t) => { const s = String(t ?? '').trim(); return !s ? 'null' : /^\d+$/.test(s) ? String(+s) : JSON.stringify(s); };

export const NODE_TYPES = {
  // ---- Events (start a chain) ----
  'event.start': { cat: 'Events', label: 'When the game starts', outs: [ex()] },
  'event.update': { cat: 'Events', label: 'Every frame', outs: [ex(), n('dt', 'seconds')] },
  'event.key': { cat: 'Events', label: 'When a key is pressed', fields: [{ id: 'key', type: 'select', options: KEYS, default: 'space' }], outs: [ex()] },
  'event.keyHeld': { cat: 'Events', label: 'While a key is held', fields: [{ id: 'key', type: 'select', options: KEYS, default: 'w' }], outs: [ex()] },
  'event.click': { cat: 'Events', label: 'When clicked', outs: [ex()] },
  'event.action': { cat: 'Events', label: 'When an action is pressed', fields: [action], outs: [ex()] },
  'event.actionHeld': { cat: 'Events', label: 'While an action is held', fields: [action], outs: [ex()] },
  'event.button': { cat: 'Events', label: 'When a controller button is pressed', fields: [{ id: 'button', type: 'select', options: PAD, default: 'a' }, { id: 'player', type: 'select', options: PLAYERS, default: '1' }], outs: [ex()] },
  'event.touch': { cat: 'Events', label: 'When it touches something', fields: [{ id: 'tag', type: 'text', default: '', placeholder: 'name or tag (any)' }], outs: [ex(), { id: 'other', kind: 'object', label: 'other object' }] },
  'event.timer': { cat: 'Events', label: 'Every few seconds', fields: [{ id: 'seconds', type: 'number', default: 1 }], outs: [ex()] },
  'event.message': { cat: 'Events', label: 'When a message arrives', fields: [{ id: 'name', type: 'text', default: 'hello' }], outs: [ex(), { id: 'data', kind: 'any', label: 'data' }] },
  'event.damaged': { cat: 'Events', label: 'When it gets hurt', outs: [ex(), n('amount', 'amount'), { id: 'from', kind: 'object', label: 'hurt by' }] },
  'event.defeated': { cat: 'Events', label: 'When its health runs out', outs: [ex()] },
  'event.animEnd': { cat: 'Events', label: 'When an animation ends', fields: [{ id: 'name', type: 'text', default: '', placeholder: 'animation name (any)' }], outs: [ex(), { id: 'name', kind: 'text', label: 'animation' }] },
  'event.switched': { cat: 'Events', label: 'When a switch turns it on or off', outs: [ex('on', 'on'), ex('off', 'off')] },
  'event.respawn': { cat: 'Events', label: 'When I respawn (player)', outs: [ex()] },
  'event.arrive': { cat: 'Events', label: 'When it gets there (after Walk to)', outs: [ex()] },
  'event.game': { cat: 'Events', label: 'When something happens in the game', fields: [{ id: 'event', type: 'select', options: Object.keys(GAME_EVENTS), default: 'an enemy is beaten' }], outs: [ex(), { id: 'thing', kind: 'any', label: 'what' }] },
  // ---- Actions ----
  'act.moveSpeed': { cat: 'Actions', label: 'Move at speed', ins: [ex('in'), n('x', 'x / sec'), n('y', 'y / sec'), n('z', 'z / sec')], outs: [ex()] },
  'act.moveBy': { cat: 'Actions', label: 'Move by', ins: [ex('in'), n('x', 'x'), n('y', 'y'), n('z', 'z')], outs: [ex()] },
  'act.setPos': { cat: 'Actions', label: 'Go to position', ins: [ex('in'), n('x', 'x'), n('y', 'y', 1), n('z', 'z')], outs: [ex()] },
  'act.rotate': { cat: 'Actions', label: 'Spin', ins: [ex('in'), n('x', '° x / sec'), n('y', '° y / sec', 90), n('z', '° z / sec')], outs: [ex()] },
  'act.jump': { cat: 'Actions', label: 'Jump', ins: [ex('in'), n('force', 'force', 7)], outs: [ex()] },
  'act.push': { cat: 'Actions', label: 'Push', ins: [ex('in'), n('x', 'x'), n('y', 'y', 5), n('z', 'z')], outs: [ex()] },
  'act.toward': { cat: 'Actions', label: 'Move toward the player', ins: [ex('in'), n('speed', 'speed', 3)], outs: [ex()] },
  'act.face': { cat: 'Actions', label: 'Face the player', ins: [ex('in')], outs: [ex()] },
  'act.walkTo': { cat: 'Actions', label: 'Walk to (finds a way around walls)', fields: [{ id: 'target', type: 'text', default: 'the player', placeholder: 'the player, or an object’s name' }], ins: [ex('in'), n('speed', 'speed', 3)], outs: [ex()] },
  'act.stopWalking': { cat: 'Actions', label: 'Stop walking', ins: [ex('in')], outs: [ex()] },
  'act.color': { cat: 'Actions', label: 'Set color', fields: [{ id: 'color', type: 'color', default: '#ff4d5e' }], ins: [ex('in')], outs: [ex()] },
  'act.randomColor': { cat: 'Actions', label: 'Random color', ins: [ex('in')], outs: [ex()] },
  'act.anim': { cat: 'Actions', label: 'Play animation', fields: [{ id: 'name', type: 'clip', options: CLIPS, default: 'walk' }, { id: 'mode', type: 'select', options: ['loop', 'once'], default: 'loop' }], ins: [ex('in'), n('speed', 'speed', 1)], outs: [ex()] },
  'act.animStop': { cat: 'Actions', label: 'Stop animation', ins: [ex('in')], outs: [ex()] },
  'act.face2d': { cat: 'Actions', label: '2D: face left or right', fields: [{ id: 'dir', type: 'select', options: ['left', 'right', 'the other way', 'the player'], default: 'left' }], ins: [ex('in')], outs: [ex()] },
  'act.setTile': { cat: 'Actions', label: '2D: set a tile', fields: [{ id: 'tile', type: 'text', default: 'Bricks', placeholder: 'tile name or number (empty clears it)' }, { id: 'where', type: 'select', options: TILE_PLACES, default: 'at x and y' }], ins: [ex('in'), n('x', 'x'), n('y', 'y')], outs: [ex()] },
  'act.visible': { cat: 'Actions', label: 'Show or hide', fields: [{ id: 'visible', type: 'select', options: ['show', 'hide'], default: 'hide' }], ins: [ex('in')], outs: [ex()] },
  'act.destroy': { cat: 'Actions', label: 'Remove object', ins: [ex('in'), { id: 'target', kind: 'object', label: 'object (this one if empty)' }], outs: [ex()] },
  'act.spawn': { cat: 'Actions', label: 'Spawn', fields: [{ id: 'what', type: 'text', default: 'sphere', placeholder: 'shape or object name' }], ins: [ex('in'), n('x', 'offset x'), n('y', 'offset y', 2), n('z', 'offset z')], outs: [ex()] },
  'act.sound': { cat: 'Actions', label: 'Play sound', fields: [{ id: 'sound', type: 'select', options: SFX, default: 'coin', allowText: true }], ins: [ex('in')], outs: [ex()] },
  'act.message': { cat: 'Actions', label: 'Show message', ins: [ex('in'), t('text', 'text', 'Hello!')], outs: [ex()] },
  'act.hud': { cat: 'Actions', label: 'Show text on screen', fields: [{ id: 'slot', type: 'text', default: 'info' }], ins: [ex('in'), t('text', 'text', 'Hi')], outs: [ex()] },
  'act.score': { cat: 'Actions', label: 'Add to score', ins: [ex('in'), n('amount', 'amount', 1)], outs: [ex()] },
  'act.setVar': { cat: 'Actions', label: 'Set variable', fields: [{ id: 'name', type: 'text', default: 'count' }], ins: [ex('in'), { id: 'value', kind: 'any', label: 'value', default: 0 }], outs: [ex()] },
  'act.changeVar': { cat: 'Actions', label: 'Change variable by', fields: [{ id: 'name', type: 'text', default: 'count' }], ins: [ex('in'), n('amount', 'amount', 1)], outs: [ex()] },
  'act.win': { cat: 'Actions', label: 'Win the game', ins: [ex('in'), t('text', 'message', 'You win!')], outs: [] },
  'game.nextLevel': { cat: 'Game', label: 'Go to the next level', ins: [ex('in')], outs: [] },
  'game.goTo': { cat: 'Game', label: 'Go to scene', ins: [ex('in'), t('scene', 'scene', 'Level 2')], outs: [] },
  'act.lose': { cat: 'Actions', label: 'Game over', ins: [ex('in'), t('text', 'message', 'Game over')], outs: [] },
  'act.camera': { cat: 'Actions', label: 'Camera follows this', ins: [ex('in')], outs: [ex()] },
  'act.shake': { cat: 'Actions', label: 'Shake the camera', ins: [ex('in'), n('amount', 'amount', 0.3)], outs: [ex()] },
  'act.rumble': { cat: 'Actions', label: 'Vibrate the controller', fields: [{ id: 'player', type: 'select', options: PLAYERS, default: '1' }], ins: [ex('in'), n('strength', 'strength (0 to 1)', 0.6), n('seconds', 'seconds', 0.25)], outs: [ex()] },
  'act.prompt': { cat: 'Actions', label: 'Show what to press', fields: [action], ins: [ex('in'), t('text', 'to…', 'to open the door')], outs: [ex()] },
  'act.send': { cat: 'Actions', label: 'Send message (multiplayer)', fields: [{ id: 'name', type: 'text', default: 'hello' }], ins: [ex('in'), { id: 'data', kind: 'any', label: 'data', default: '' }], outs: [ex()] },
  'phys.explode': { cat: 'Physics', label: 'Explode here', ins: [ex('in'), n('radius', 'radius', 5), n('force', 'force', 12), n('damage', 'damage', 1)], outs: [ex()] },
  'phys.spin': { cat: 'Physics', label: 'Give it a spin', ins: [ex('in'), n('x', '° x / sec'), n('y', '° y / sec', 360), n('z', '° z / sec')], outs: [ex()] },
  'phys.force': { cat: 'Physics', label: 'Push steadily (use every frame)', ins: [ex('in'), n('x', 'x'), n('y', 'y', 12), n('z', 'z')], outs: [ex()] },
  'phys.velocity': { cat: 'Physics', label: 'Set speed', ins: [ex('in'), n('x', 'x / sec'), n('y', 'y / sec'), n('z', 'z / sec')], outs: [ex()] },
  'phys.mode': { cat: 'Physics', label: 'Physics: make it…', fields: [{ id: 'mode', type: 'select', options: ['fall', 'stay still', 'move only by scripts', 'pass through things'], default: 'fall' }], ins: [ex('in')], outs: [ex()] },
  'phys.gravity': { cat: 'Physics', label: 'Set gravity', ins: [ex('in'), n('value', 'strength', 9.81)], outs: [ex()] },
  'act.log': { cat: 'Actions', label: 'Print to console', ins: [ex('in'), { id: 'value', kind: 'any', label: 'value', default: 'hi' }], outs: [ex()] },
  // ---- Game pieces: health, items, switches ----
  'game.damage': { cat: 'Game', label: 'Hurt', ins: [ex('in'), n('amount', 'amount', 1), who], outs: [ex()] },
  'game.heal': { cat: 'Game', label: 'Heal', ins: [ex('in'), n('amount', 'amount', 1), who], outs: [ex()] },
  'game.setHealth': { cat: 'Game', label: 'Set health', ins: [ex('in'), n('value', 'health', 3)], outs: [ex()] },
  'game.invincible': { cat: 'Game', label: 'Can’t be hurt for a while', ins: [ex('in'), n('seconds', 'seconds', 3)], outs: [ex()] },
  'game.give': { cat: 'Game', label: 'Give an item', fields: [{ id: 'item', type: 'text', default: 'gold', placeholder: 'item name' }], ins: [ex('in')], outs: [ex()] },
  'game.take': { cat: 'Game', label: 'Use up an item', fields: [{ id: 'item', type: 'text', default: 'gold', placeholder: 'item name' }], ins: [ex('in')], outs: [ex()] },
  'game.activate': { cat: 'Game', label: 'Switch something', fields: [{ id: 'name', type: 'text', default: 'Door', placeholder: 'object name' }, { id: 'mode', type: 'select', options: ['on', 'off', 'on or off (flip)'], default: 'on' }], ins: [ex('in')], outs: [ex()] },
  'game.teleport': { cat: 'Game', label: 'Teleport to', fields: [{ id: 'target', type: 'text', default: 'Home pad', placeholder: 'object name' }], ins: [ex('in')], outs: [ex()] },
  'game.respawn': { cat: 'Game', label: 'Player back to the checkpoint', ins: [ex('in')], outs: [ex()] },
  'game.lives': { cat: 'Game', label: 'Change lives by', ins: [ex('in'), n('amount', 'amount', 1)], outs: [ex()] },
  'game.time': { cat: 'Game', label: 'Add time (time limit)', ins: [ex('in'), n('seconds', 'seconds', 10)], outs: [ex()] },
  'game.burst': { cat: 'Game', label: 'Effect burst', fields: [{ id: 'effect', type: 'select', options: EFFECTS, default: 'stars' }], ins: [ex('in')], outs: [ex()] },
  'game.timeOfDay': { cat: 'Game', label: 'Set time of day', ins: [ex('in'), n('hour', 'hour (0-24)', 18)], outs: [ex()] },
  // ---- Logic ----
  'logic.if': { cat: 'Logic', label: 'If', ins: [ex('in'), { id: 'cond', kind: 'boolean', label: 'condition' }], outs: [ex('then', 'yes'), ex('else', 'no')] },
  'logic.chance': { cat: 'Logic', label: 'Random chance', fields: [{ id: 'percent', type: 'number', default: 50 }], ins: [ex('in')], outs: [ex('then', 'yes'), ex('else', 'no')] },
  'logic.compare': { cat: 'Logic', label: 'Compare', fields: [{ id: 'op', type: 'select', options: ['>', '<', '=', '≥', '≤', '≠'], default: '>' }], ins: [n('a', 'a'), n('b', 'b')], outs: [{ id: 'value', kind: 'boolean', label: 'result' }] },
  'logic.and': { cat: 'Logic', label: 'And', ins: [{ id: 'a', kind: 'boolean', label: 'a' }, { id: 'b', kind: 'boolean', label: 'b' }], outs: [{ id: 'value', kind: 'boolean', label: 'both' }] },
  'logic.or': { cat: 'Logic', label: 'Or', ins: [{ id: 'a', kind: 'boolean', label: 'a' }, { id: 'b', kind: 'boolean', label: 'b' }], outs: [{ id: 'value', kind: 'boolean', label: 'either' }] },
  'logic.not': { cat: 'Logic', label: 'Not', ins: [{ id: 'a', kind: 'boolean', label: 'a' }], outs: [{ id: 'value', kind: 'boolean', label: 'opposite' }] },
  // ---- Values ----
  'val.number': { cat: 'Values', label: 'Number', fields: [{ id: 'value', type: 'number', default: 1 }], outs: [{ id: 'value', kind: 'number', label: '' }] },
  'val.text': { cat: 'Values', label: 'Text', fields: [{ id: 'value', type: 'text', default: 'Hello' }], outs: [{ id: 'value', kind: 'text', label: '' }] },
  'val.random': { cat: 'Values', label: 'Random number', ins: [n('min', 'min', 0), n('max', 'max', 10)], outs: [{ id: 'value', kind: 'number', label: '' }] },
  'val.var': { cat: 'Values', label: 'Variable', fields: [{ id: 'name', type: 'text', default: 'count' }], outs: [{ id: 'value', kind: 'any', label: '' }] },
  'val.score': { cat: 'Values', label: 'Score', outs: [{ id: 'value', kind: 'number', label: '' }] },
  'val.level': { cat: 'Values', label: 'Level number', outs: [{ id: 'value', kind: 'number', label: '' }] },
  'val.time': { cat: 'Values', label: 'Game time', outs: [{ id: 'value', kind: 'number', label: 'seconds' }] },
  'val.tileAt': { cat: 'Values', label: '2D: tile at', fields: [{ id: 'where', type: 'select', options: TILE_PLACES, default: 'below this object' }], ins: [n('x', 'x'), n('y', 'y')], outs: [{ id: 'value', kind: 'text', label: 'its name (empty: none)' }] },
  'val.position': { cat: 'Values', label: 'My position', outs: [n('x', 'x'), n('y', 'y'), n('z', 'z')] },
  'val.distance': { cat: 'Values', label: 'Distance to player', outs: [{ id: 'value', kind: 'number', label: '' }] },
  'val.keyHeld': { cat: 'Values', label: 'Is key held?', fields: [{ id: 'key', type: 'select', options: KEYS, default: 'space' }], outs: [{ id: 'value', kind: 'boolean', label: '' }] },
  'val.actionHeld': { cat: 'Values', label: 'Is action held?', fields: [action], outs: [{ id: 'value', kind: 'boolean', label: '' }] },
  'val.stick': { cat: 'Values', label: 'Controller stick or trigger', fields: [{ id: 'stick', type: 'select', options: STICKS, default: 'lx' }, { id: 'player', type: 'select', options: PLAYERS, default: '1' }], outs: [{ id: 'value', kind: 'number', label: '-1 to 1' }] },
  'val.onGround': { cat: 'Values', label: 'Is on the ground?', outs: [{ id: 'value', kind: 'boolean', label: '' }] },
  'val.speed': { cat: 'Values', label: 'My speed', outs: [{ id: 'value', kind: 'number', label: 'meters / sec' }] },
  'val.player': { cat: 'Values', label: 'The player', outs: [{ id: 'value', kind: 'object', label: '' }] },
  'val.find': { cat: 'Values', label: 'Object named', fields: [{ id: 'name', type: 'text', default: 'Player', placeholder: 'object name' }], outs: [{ id: 'value', kind: 'object', label: '' }] },
  'val.health': { cat: 'Values', label: 'My health', outs: [{ id: 'value', kind: 'number', label: '' }] },
  'val.hasItem': { cat: 'Values', label: 'Has the item?', fields: [{ id: 'item', type: 'text', default: 'gold', placeholder: 'item name' }], outs: [{ id: 'value', kind: 'boolean', label: '' }] },
  'val.lives': { cat: 'Values', label: 'Lives left', outs: [{ id: 'value', kind: 'number', label: '' }] },
  'val.timeLeft': { cat: 'Values', label: 'Time left', outs: [{ id: 'value', kind: 'number', label: 'seconds' }] },
  'val.join': { cat: 'Values', label: 'Join text', ins: [t('a', 'a', 'Score: '), { id: 'b', kind: 'any', label: 'b', default: '' }], outs: [{ id: 'value', kind: 'text', label: '' }] },
  // ---- Math ----
  'math.add': { cat: 'Math', label: 'Add', ins: [n('a', 'a'), n('b', 'b', 1)], outs: [n('value', '')] },
  'math.sub': { cat: 'Math', label: 'Subtract', ins: [n('a', 'a'), n('b', 'b', 1)], outs: [n('value', '')] },
  'math.mul': { cat: 'Math', label: 'Multiply', ins: [n('a', 'a', 1), n('b', 'b', 2)], outs: [n('value', '')] },
  'math.div': { cat: 'Math', label: 'Divide', ins: [n('a', 'a', 1), n('b', 'b', 2)], outs: [n('value', '')] },
  'math.round': { cat: 'Math', label: 'Round', ins: [n('a', 'a', 1.5)], outs: [n('value', '')] },
};

export const isExec = (p) => p?.kind === EXEC;
export const portsOf = (node) => { const d = NODE_TYPES[node.type] || {}; return { ins: d.ins || [], outs: d.outs || [] }; };
export const newNode = (type, x, y) => { const d = NODE_TYPES[type]; const values = {}; for (const f of d.fields || []) values[f.id] = f.default; for (const p of d.ins || []) if (!isExec(p) && p.default !== undefined) values[p.id] = p.default; return { id: 'n' + Math.random().toString(36).slice(2, 8), type, x: Math.round(x), y: Math.round(y), values }; };

const lit = (v) => (typeof v === 'number' ? String(v) : typeof v === 'boolean' ? String(v) : JSON.stringify(v ?? ''));
const numLit = (v) => { const x = Number(v); return Number.isFinite(x) ? String(x) : '0'; };

/** Compile a graph { nodes, links:[{from:[nodeId, port], to:[nodeId, port]}] } to script source. */
export function compileGraph(graph) {
  const nodes = new Map((graph?.nodes || []).map((x) => [x.id, x])); const links = graph?.links || [];
  const into = (id, port) => links.find((l) => l.to[0] === id && l.to[1] === port);
  const outs = (id, port) => links.filter((l) => l.from[0] === id && l.from[1] === port).map((l) => nodes.get(l.to[0])).filter(Boolean);
  const warnings = [];
  // Expression for a data input.
  const expr = (node, portId, depth = 0) => {
    const def = (NODE_TYPES[node.type]?.ins || []).find((p) => p.id === portId);
    const link = into(node.id, portId);
    if (!link) { const v = node.values?.[portId] ?? def?.default; if (def?.kind === 'object') return 'null'; if (def?.kind === 'boolean') return 'false'; return def?.kind === 'number' ? numLit(v) : lit(v); }
    if (depth > 40) return '0';
    const src = nodes.get(link.from[0]); if (!src) return '0'; const p = link.from[1]; const v = src.values || {}; const E = (pid) => expr(src, pid, depth + 1);
    switch (src.type) {
      case 'event.update': return p === 'dt' ? 'time.dt' : '0';
      case 'event.touch': return p === 'other' ? '__other' : 'null';
      case 'event.message': return p === 'data' ? '__data' : 'null';
      case 'event.damaged': return p === 'amount' ? '__amount' : p === 'from' ? '__from' : 'null';
      case 'event.animEnd': return p === 'name' ? '__anim' : 'null';
      case 'event.game': return p === 'thing' ? '__ev' : 'null';
      case 'val.player': return 'scene.player';
      case 'val.find': return `scene.find(${lit(String(v.name || ''))})`;
      case 'val.health': return '(self.health ?? 0)';
      case 'val.hasItem': return `game.has(${lit(String(v.item || 'gold'))})`;
      case 'val.lives': return '(game.lives ?? 0)';
      case 'val.timeLeft': return '(game.timeLeft ?? 0)';
      case 'val.number': return numLit(v.value);
      case 'val.text': return lit(String(v.value ?? ''));
      case 'val.random': return `random(${E('min')}, ${E('max')})`;
      case 'val.tileAt': return `(scene.tileNameAt(${tileXY(v, E)}) || '')`;
      case 'val.var': return `(game.state[${lit(v.name)}] ?? 0)`;
      case 'val.score': return 'game.score';
      case 'val.level': return 'game.level';
      case 'val.time': return 'time.elapsed';
      case 'val.position': return `self.position.${p === 'y' ? 'y' : p === 'z' ? 'z' : 'x'}`;
      case 'val.distance': return '(scene.player && scene.player !== self ? self.distanceTo(scene.player) : 9999)';
      case 'val.keyHeld': return `input.key(${lit(v.key)})`;
      case 'val.actionHeld': return `input.action(${lit(v.action || 'jump')})`;
      case 'val.stick': { const pl = `input.player(${okPlayer(v.player)}).pad`; const k = String(v.stick || 'lx');
        if (k === 'lt' || k === 'rt') return `${pl}.trigger(${lit(k === 'lt' ? 'left' : 'right')})`;
        return `${pl}.stick(${lit(k[0] === 'r' ? 'right' : 'left')}).${k[1] === 'y' ? 'y' : 'x'}`; }
      case 'val.onGround': return 'self.onGround';
      case 'val.speed': return 'self.velocity.length()';
      case 'val.join': return `(String(${E('a')}) + String(${E('b')}))`;
      case 'math.add': return `(${E('a')} + ${E('b')})`;
      case 'math.sub': return `(${E('a')} - ${E('b')})`;
      case 'math.mul': return `(${E('a')} * ${E('b')})`;
      case 'math.div': return `(${E('b')} === 0 ? 0 : ${E('a')} / ${E('b')})`;
      case 'math.round': return `Math.round(${E('a')})`;
      case 'logic.compare': { const op = { '>': '>', '<': '<', '=': '===', '≥': '>=', '≤': '<=', '≠': '!==' }[v.op] || '>'; return `(${E('a')} ${op} ${E('b')})`; }
      case 'logic.and': return `(${E('a')} && ${E('b')})`;
      case 'logic.or': return `(${E('a')} || ${E('b')})`;
      case 'logic.not': return `(!${E('a')})`;
    }
    warnings.push(`"${NODE_TYPES[src.type]?.label || src.type}" cannot be used as a value`); return '0';
  };
  // Statements for an exec chain starting at a node's exec output.
  const chain = (node, port, seen, ind) => outs(node.id, port).map((next) => stmt(next, seen, ind)).join('');
  const stmt = (node, seen, ind) => {
    if (seen.has(node.id)) { warnings.push('A loop in the graph was ignored'); return ''; }
    const s2 = new Set(seen).add(node.id); const v = node.values || {}; const E = (p) => expr(node, p); const pad = '  '.repeat(ind); let code = '';
    switch (node.type) {
      case 'act.moveSpeed': code = `__moveSpeed(${E('x')}, ${E('y')}, ${E('z')});`; break;
      case 'act.moveBy': code = `self.position.add(vec3(${E('x')}, ${E('y')}, ${E('z')}));`; break;
      case 'act.setPos': code = `self.position.set(${E('x')}, ${E('y')}, ${E('z')}); if (self.body) self.body.velocity.set(0, 0, 0);`; break;
      case 'act.rotate': code = `self.rotation.x += ${E('x')} * Math.PI / 180 * time.dt; self.rotation.y += ${E('y')} * Math.PI / 180 * time.dt; self.rotation.z += ${E('z')} * Math.PI / 180 * time.dt;`; break;
      case 'act.jump': code = `if (self.jump(${E('force')})) audio.sfx('jump');`; break;
      case 'act.push': code = `self.push(${E('x')}, ${E('y')}, ${E('z')});`; break;
      case 'act.toward': code = `{ const p = scene.player; if (p && p !== self) { const d = self.directionTo(p); self.move(d.x, game.is2D ? (game.view2D === 'top' ? d.y : 0) : d.z, ${E('speed')}); } }`; break;
      case 'act.walkTo': { const who = String(v.target ?? '').trim(); code = `self.moveTo(${!who || /^(the )?player$/i.test(who) ? 'scene.player' : `scene.find(${lit(who)})`}, ${E('speed')});`; break; }
      case 'act.stopWalking': code = 'self.stopMoving();'; break;
      case 'act.face': code = `{ const p = scene.player; if (p && p !== self) self.face(p, 0.25); }`; break;
      case 'act.color': code = `self.setColor(${lit(v.color || '#ff4d5e')});`; break;
      case 'act.anim': code = `self.playAnimation(${lit(String(v.name || 'walk'))}, { loop: ${v.mode !== 'once'}, speed: ${E('speed')} });`; break;
      case 'act.animStop': code = 'self.stopAnimation();'; break;
      case 'act.face2d': code = v.dir === 'right' ? 'self.flipX = false;' : v.dir === 'the other way' ? 'self.flipX = !self.flipX;' : v.dir === 'the player' ? '{ const p = scene.player; if (p && p !== self) self.flipX = p.position.x < self.position.x; }' : 'self.flipX = true;'; break;
      case 'act.setTile': code = `scene.setTile(${tileXY(v, E)}, ${tileLit(v.tile)});`; break;
      case 'act.randomColor': code = `self.setColor('#' + new THREE.Color().setHSL(Math.random(), 0.7, 0.55).getHexString());`; break;
      case 'act.visible': code = `self.visible = ${v.visible === 'show'};`; break;
      case 'act.destroy': { const tg = into(node.id, 'target') ? E('target') : 'self'; code = `(${tg} || self).destroy();`; break; }
      case 'act.spawn': code = `scene.spawn(${lit(v.what || 'sphere')}, { position: self.position.clone().add(vec3(${E('x')}, ${E('y')}, ${E('z')})) });`; break;
      case 'act.sound': code = `audio.play(${lit(v.sound || 'coin')});`; break;
      case 'act.message': code = `ui.message(String(${E('text')}), 2);`; break;
      case 'act.hud': code = `ui.text(${lit('hud-' + (v.slot || 'info'))}, String(${E('text')}));`; break;
      case 'act.score': code = `game.score += ${E('amount')};`; break;
      case 'act.setVar': code = `game.state[${lit(v.name || 'count')}] = ${E('value')};`; break;
      case 'act.changeVar': code = `game.state[${lit(v.name || 'count')}] = (Number(game.state[${lit(v.name || 'count')}]) || 0) + ${E('amount')};`; break;
      case 'act.win': code = `game.win(String(${E('text')}));`; break;
      case 'game.nextLevel': code = 'game.nextLevel();'; break;
      case 'game.goTo': code = `game.goTo(String(${E('scene')}));`; break;
      case 'act.lose': code = `game.over(String(${E('text')}));`; break;
      case 'act.camera': code = 'camera.follow(self);'; break;
      case 'act.shake': code = `camera.shake(${E('amount')}, 0.3);`; break;
      case 'act.rumble': code = `input.player(${okPlayer(v.player)}).rumble(${E('strength')}, ${E('seconds')});`; break;
      case 'act.prompt': code = `ui.message('Press ' + input.glyph(${lit(v.action || 'jump')}).text + ' ' + String(${E('text')}), 2);`; break;
      case 'act.send': code = `net.send(${lit(v.name || 'hello')}, ${E('data')});`; break;
      case 'act.log': code = `log(${E('value')});`; break;
      case 'phys.explode': code = `scene.explode(self, { radius: ${E('radius')}, force: ${E('force')}, damage: ${E('damage')} }); audio.sfx('explosion', { at: self });`; break;
      case 'game.damage': { const tg = into(node.id, 'target') ? E('target') : 'null'; code = `{ const __t = ${tg} || self; __t.damage(${E('amount')}, __t === self ? null : self); }`; break; }
      case 'game.heal': { const tg = into(node.id, 'target') ? E('target') : 'null'; code = `(${tg} || self).heal(${E('amount')});`; break; }
      case 'game.setHealth': code = `self.health = ${E('value')};`; break;
      case 'game.invincible': code = `self.makeInvincible(${E('seconds')});`; break;
      case 'game.give': code = `game.give(${lit(String(v.item || 'gold'))});`; break;
      case 'game.take': code = `game.take(${lit(String(v.item || 'gold'))});`; break;
      case 'game.activate': code = `if (!scene.activate(${lit(String(v.name || ''))}${v.mode === 'off' ? ', false' : v.mode === 'on' || v.mode == null ? ', true' : ''})) __once(${lit(`Nothing called “${v.name || ''}” to switch`)});`; break;
      case 'game.teleport': code = `self.teleport(${lit(String(v.target || ''))});`; break;
      case 'game.respawn': code = 'game.respawn();'; break;
      case 'game.lives': code = `game.lives = (game.lives ?? 0) + ${E('amount')};`; break;
      case 'game.time': code = `if (game.timeLeft != null) game.timeLeft = game.timeLeft + ${E('seconds')};`; break;
      case 'game.burst': code = `scene.burst(${lit(EFFECTS.includes(v.effect) ? v.effect : 'stars')}, self);`; break;
      case 'game.timeOfDay': code = `scene.timeOfDay = ${E('hour')}; if (scene.timeOfDay == null) __once('“Set time of day” needs a sky: select nothing and pick Daylight, Sunset or Night under Environment');`; break;
      case 'phys.spin': code = `self.spin(${E('x')}, ${E('y')}, ${E('z')});`; break;
      case 'phys.force': code = `self.applyForce(${E('x')}, ${E('y')}, ${E('z')});`; break;
      case 'phys.velocity': code = `self.velocity.set(${E('x')}, ${E('y')}, ${E('z')});`; break;
      case 'phys.mode': code = `self.setPhysics(${lit({ fall: 'dynamic', 'stay still': 'static', 'move only by scripts': 'kinematic', 'pass through things': 'none' }[v.mode] || 'dynamic')});`; break;
      case 'phys.gravity': code = `scene.gravity = -(${E('value')});`; break;
      case 'logic.if': return `${pad}if (${E('cond')}) {\n${chain(node, 'then', s2, ind + 1)}${pad}} else {\n${chain(node, 'else', s2, ind + 1)}${pad}}\n`;
      case 'logic.chance': return `${pad}if (Math.random() * 100 < ${numLit(v.percent ?? 50)}) {\n${chain(node, 'then', s2, ind + 1)}${pad}} else {\n${chain(node, 'else', s2, ind + 1)}${pad}}\n`;
      default: if (NODE_TYPES[node.type]?.cat === 'Events') warnings.push('An event block cannot be in the middle of a chain'); return '';
    }
    return `${pad}${code}\n${chain(node, 'next', s2, ind)}`;
  };
  const hooks = { start: '', update: '', click: '', touch: '', top: '', damage: '', death: '', respawn: '', on: '', off: '', animEnd: '', arrive: '' }; let timers = 0;
  for (const node of nodes.values()) {
    const v = node.values || {};
    switch (node.type) {
      case 'event.start': hooks.start += chain(node, 'next', new Set([node.id]), 2); break;
      case 'event.update': hooks.update += chain(node, 'next', new Set([node.id]), 2); break;
      case 'event.key': hooks.update += `    if (input.pressed(${lit(v.key || 'space')})) {\n${chain(node, 'next', new Set([node.id]), 3)}    }\n`; break;
      case 'event.keyHeld': hooks.update += `    if (input.key(${lit(v.key || 'w')})) {\n${chain(node, 'next', new Set([node.id]), 3)}    }\n`; break;
      case 'event.action': hooks.update += `    if (input.pressed(${lit(v.action || 'jump')})) {\n${chain(node, 'next', new Set([node.id]), 3)}    }\n`; break;
      case 'event.actionHeld': hooks.update += `    if (input.action(${lit(v.action || 'jump')})) {\n${chain(node, 'next', new Set([node.id]), 3)}    }\n`; break;
      case 'event.button': hooks.update += `    if (input.player(${okPlayer(v.player)}).pad.pressed(${lit(okPad(v.button))})) {\n${chain(node, 'next', new Set([node.id]), 3)}    }\n`; break;
      case 'event.timer': { const i = timers++; const secs = Math.max(0.05, Number(v.seconds) || 1); hooks.update += `    __timers[${i}] += time.dt; if (__timers[${i}] >= ${secs}) { __timers[${i}] -= ${secs};\n${chain(node, 'next', new Set([node.id]), 3)}    }\n`; break; }
      case 'event.click': hooks.click += chain(node, 'next', new Set([node.id]), 2); break;
      case 'event.touch': { const tag = String(v.tag || '').trim(); hooks.touch += `    if (${tag ? `__other && (__other.has(${lit(tag)}) || __other.name === ${lit(tag)})` : '__other'}) {\n${chain(node, 'next', new Set([node.id]), 3)}    }\n`; break; }
      case 'event.message': hooks.top += `net.on(${lit(v.name || 'hello')}, (__data) => {\n${chain(node, 'next', new Set([node.id]), 1)}});\n`; break;
      case 'event.game': hooks.top += `game.on(${lit(GAME_EVENTS[v.event] || 'defeated')}, (__ev) => {\n${chain(node, 'next', new Set([node.id]), 1)}});\n`; break;
      case 'event.damaged': hooks.damage += chain(node, 'next', new Set([node.id]), 1); break;
      case 'event.defeated': hooks.death += chain(node, 'next', new Set([node.id]), 1); break;
      case 'event.animEnd': { const want = String(v.name || '').trim().toLowerCase(); hooks.animEnd += `  if (${want ? `String(__anim).toLowerCase().includes(${lit(want)})` : 'true'}) {\n${chain(node, 'next', new Set([node.id]), 2)}  }\n`; break; }
      case 'event.respawn': hooks.respawn += chain(node, 'next', new Set([node.id]), 1); break;
      case 'event.arrive': hooks.arrive += chain(node, 'next', new Set([node.id]), 1); break;
      case 'event.switched': hooks.on += chain(node, 'on', new Set([node.id]), 2); hooks.off += chain(node, 'off', new Set([node.id]), 2); break;
    }
  }
  let src = '// Generated from the visual script. Edit the blocks, not this code.\n';
  src += `const __timers = [${Array(timers).fill(0).join(', ')}];\nconst __other = null, __amount = 0, __from = null, __ev = null, __anim = ''; void [__other, __amount, __from, __ev, __anim];\nconst __said = new Set(); function __once(text) { if (!__said.has(text)) { __said.add(text); log(text); } }\n`;
  src += 'function __moveSpeed(x, y, z) { if (self.body && self.body.type === "dynamic") { self.move(x === 0 && z === 0 ? 0 : x / Math.max(1e-6, Math.hypot(x, z)), x === 0 && z === 0 ? 0 : z / Math.max(1e-6, Math.hypot(x, z)), Math.hypot(x, z)); if (y) self.body.velocity.y = y; } else self.position.add(vec3(x, y, z).multiplyScalar(time.dt)); }\n';
  src += hooks.top;
  if (hooks.start) src += `function start() {\n${hooks.start}}\n`;
  if (hooks.update) src += `function update(dt) {\n${hooks.update}}\n`;
  if (hooks.click) src += `function onClick() {\n${hooks.click}}\n`;
  if (hooks.touch) { const body = hooks.touch.replace(/__other/g, 'other'); src += `function onCollision(other) {\n${body}}\nfunction onTrigger(other) {\n${body}}\n`; }
  if (hooks.damage) src += `function onDamage(__amount, __from) {\n${hooks.damage}}\n`;
  if (hooks.death) src += `function onDeath() {\n${hooks.death}}\n`;
  if (hooks.respawn) src += `function onRespawn() {\n${hooks.respawn}}\n`;
  if (hooks.animEnd) src += `function onAnimationEnd(__anim) {\n${hooks.animEnd}}\n`;
  if (hooks.arrive) src += `function onArrive() {\n${hooks.arrive}}\n`;
  if (hooks.on || hooks.off) src += `let __switchedOn = false;\nfunction onActivate(on) {\n  __switchedOn = on ?? !__switchedOn;\n  if (__switchedOn) {\n${hooks.on}  } else {\n${hooks.off}  }\n}\n`;
  return { code: src, warnings: [...new Set(warnings)], empty: !(hooks.start || hooks.update || hooks.click || hooks.touch || hooks.top || hooks.damage || hooks.death || hooks.respawn || hooks.on || hooks.off || hooks.animEnd) };
}
