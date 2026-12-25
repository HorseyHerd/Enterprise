// Enterprise Engine: turn 3D scenes into games with no-code behaviors, visual blocks or JavaScript.
import * as CM from 'codemirror';
import { h, clear, injectCSS, debounce, escapeHtml } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { button, iconBtn, select, dropdown, modal, ask, confirmDialog, toast, slider, toggle, textInput, field, sep, tabs, num, segmented } from '../../core/ui.js';
import { bus } from '../../core/bus.js';
import { createSceneEditor } from './scene-editor.js';
import { newRecord, newScene, PRIMITIVES, geometryCacheKey, ENV_PRESETS } from './build.js';
import { BEHAVIORS } from './runtime.js';
import { BEHAVIOR_GROUPS } from './systems.js';
import { QUALITY, QUALITY_ORDER, LOOKS } from './gfx.js';
import { controlsSection } from './controls-editor.js';
import { resolveActions, DEFAULT_ACTIONS, actionId, normKey, padButton } from './gamepad.js';
import { PARTICLE_PRESETS } from './fx.js';
const fmtCount = (n) => (n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? Math.round(n / 1e3) + 'k' : String(n || 0));
import { compileGraph } from './nodes-core.js';
import { createNodeEditor } from './node-editor.js';
import { gameHTML } from './bundle.js';
import { createLayouts } from './engine-layouts.js';
import { createAssetsPanel } from './assets-panel.js';
import { guessClip } from './clips.js';
import { BUILTIN_ART } from './sprites.js';
import { tileIndex, tileName } from './tiles.js';
import { pictureOf, sizeFor } from './sprite-editor.js';

export const SCRIPT_API = `Scripts belong to an object. Write any of these functions:
  start()               once, when the game starts
  update(dt)            every frame (dt = seconds since the last frame)
  onCollision(other)    when this bumps into another object
  onTrigger(other)      when something enters a trigger area (or this enters one)
  onTriggerExit(other)  when it leaves the area
  onClick()             when the player clicks this object
  onDestroy()           right before it is removed
  onDamage(amount, from)  when it is hurt     onDeath()  when its health runs out
  onActivate(on)        when a switch turns it on (true) or off (false)     onRespawn()  after the player starts again
  onAnimationEnd(name)  when an animation set to play once finishes
  onArrive(target)      when self.moveTo gets there

self (this object)
  self.position  self.rotation (radians)  self.scale     three.js vectors you can change
  self.velocity  self.onGround  self.visible  self.name  self.tags  self.data (your own values)
  self.move(x, z, speed)  self.jump(force)  self.push(x, y, z)  self.turn(degrees)
physics (real rigid bodies: things fall, tumble, stack, roll and bounce)
  self.angularVelocity (spin speed)  self.spin(x, y, z) (degrees per second)  self.applyForce(x, y, z) (every frame, like an engine)
  self.pushAt(force, point) (a push at a point; off-center pushes make it spin)  self.physics ('dynamic', 'kinematic', 'static', 'trigger', 'none')
  self.setPhysics('dynamic' | 'kinematic' | 'static' | 'none')  (e.g. a platform that falls when stepped on)
  self.connect(other or null, { type: 'hinge' | 'ball' | 'rope' | 'spring' | 'fixed' | 'slider', point, axis, length, limits, motor })
  self.face(target)  self.lookAt(target)  self.forward()  self.distanceTo(o)  self.directionTo(o)
  self.moveTo(target, speed, { stopAt })  walk to an object, its name, the player or a point (vec3), finding a way around walls;
            it keeps following something that moves, and returns true once there   self.stopMoving()   self.path (the corners ahead)
  self.setColor('#ff0000')  self.setEmissive(color, strength)
models (animations from the model's file, or borrowed from other files in its Animation clips section)
  self.playAnimation(nameOrIndex, { loop, speed, fade })  (fade = seconds to blend from the last one; safe to call every frame)
  self.stopAnimation(fade)  self.animation (playing now)  self.animations (names)  self.animationSpeed = 1.5
  The "Animate as it moves" behavior plays idle, walk, run, jump and fall by itself; it waits while a script plays one.
characters (people, mannequins and robots stand, walk, run and jump by themselves as they move)
  self.playAnimation('wave' | 'nod' | 'clap' | 'cheer' | 'jump' | 'dance' | 'punch' | 'kick' | 'sitDown', { loop, speed })
  self.setPose('sit' | 'wave' | 'hero' | ... or { head: [x, y, z] })  self.stopAnimation()  self.animations (names)
  self.autoAnimate = false  (stop it animating by itself, to pose it from your script)
  self.clone({ position })  self.destroy()  self.has(tag)  self.every(seconds, fn)  self.after(seconds, fn)
2D games (Scene settings ▸ 2D or 3D: things move across the screen, x to the right and y up)
  game.is2D  game.view2D ('side': things fall down the screen, or 'top': seen from above)   camera.zoom (2 = twice as close)
  self.move(x, y, speed)  in 2D moves across the screen (seen from the side, only x: jumping is up to physics or the Player behavior)
  sprites   self.flipX (true: faces left)  self.flipY  self.frame (the picture shown; setting it stops the animation)
            self.playAnimation('Run', { loop })  self.stopAnimation()  self.animation  self.animations  self.animationSpeed = 2
            self.face(other) turns it left or right toward the other
  tile maps scene.tileAt(x, y) (-1 when empty)  scene.tileNameAt(x, y) ('Grass', 'Bricks' …)  x and y are positions in the world
            scene.solidAt(x, y) true where a solid tile blocks the way (scenery tiles such as Bush don't)
            scene.setTile(x, y, 'Bricks' or a number, or null to clear it, 'Map name')  solid tiles start or stop blocking at once
            a tile map's own script: self.tileAt(x, y)  self.tileNameAt(x, y)  self.setTile(x, y, tile)
scene
  scene.find(name)  scene.findAll(tagOrName)  scene.player  scene.entities  scene.gravity
  scene.spawn('box' | 'sphere' | 'Name of an object', { position, color, physics, tags, velocity })
  scene.raycast(from, direction, distance)  ->  { entity, point, normal, distance }
  scene.findPath(from, to)  ->  the corners of the shortest way around walls, ending at "to" (null: no way there; not in 2D seen from the side)
  scene.explode(position or entity, { radius, force, effect })  ->  the things it pushed   scene.overlap(position, radius)  ->  things there
  scene.burst('explosion' | 'sparks' | 'stars' | 'splash' | 'hit' | 'puff' | 'confetti' | …, position or entity, { count, color, size })
  scene.timeOfDay (0-24, sky scenes: 6 sunrise, 12 noon, 18 sunset)  scene.dayLength (minutes a whole day takes)  scene.look ('natural', 'noir', 'pixel', …)
health and game pieces
  self.health  self.maxHealth (set them, or add the Health behavior)  self.damage(amount, from)  self.heal(amount)
  self.invincible  self.makeInvincible(seconds)  self.isTouching(other)  self.activate(on)  self.teleport(target or position)
  scene.activate(name, on)  (open a door, switch a light or effect, start or stop a moving platform, show or hide something)
  scene.explode(..., { radius, force, damage })  hurts what is near and sets off other explosives
  game.give('gold')  game.has('gold')  game.take('gold')  game.items  game.checkpoint  game.respawn()  game.timeLeft (seconds)
  game.on('defeated' | 'broken' | 'checkpoint' | 'item' | 'powerup' | 'switch' | 'doorOpened' | 'allCollected', fn)
effects and water
  self.particles (particle effects only)  .start()  .stop()  .burst(count)  .configure({ rate, color, color2, size, speed, gravity })
  self.inWater (0 = dry … 1 = under)   things float in water objects; set Physics ▸ Floats below 1 to make them sink
input
  input.key('w') (held)  input.pressed('space') (this frame)  input.released('e')
  input.action('jump') (held)  input.pressed('jump')   actions (Scene settings ▸ Controls) work with keys, every
                        brand of controller and the on-screen buttons: 'jump' 'run' 'shoot' 'reset' 'menu' or your own
  input.axis('horizontal' | 'vertical' | 'lookX' | 'lookY')  ->  -1..1 from WASD, arrow keys, a controller or the joystick
  input.mouse  { x, y, dx, dy, left, right, wheel }   input.lockPointer()
controllers (Xbox, PlayStation, Nintendo and others all work the same way)
  buttons go by where they sit: 'a' bottom (A, ✕, Nintendo B)  'b' right  'x' left  'y' top  'lb' 'rb' 'lt' 'rt'
                        'select' 'start' 'ls' 'rs' (stick presses)  'up' 'down' 'left' 'right' (d-pad)
  input.pad.held('a')  input.pad.pressed('rt')  input.pad.trigger('right') (0..1)  input.pad.stick('left') -> { x, y }
  input.rumble(strength 0..1, seconds)   shakes the controller, or the phone with on-screen controls
  input.device ('keyboard' | 'controller' | 'touch')   input.family ('xbox' | 'playstation' | 'nintendo' | 'generic')
  input.glyph('jump').text -> 'Space', 'A', '✕' or 'B': what to press on the device in use, for your own hints
  input.player(2).axis('horizontal')  input.player(2).pressed('jump')  input.player(2).rumble(0.5, 0.2)  one controller per player
  input.pads -> [{ player, type, name }]   input.touch (on-screen controls showing)
  input.touchButton('e', 'Use') adds a button on phones and tablets
  controller buttons also press keys, so key checks work too: A space · B shift · X f · Y r · bumpers q/e · right trigger mouse0
time     time.dt  time.elapsed  time.scale (set below 1 for slow motion)
camera   camera.follow(entity, { distance, height })  camera.chase(entity) (behind it, like a car)  camera.firstPerson(entity)  camera.topDown(entity)
         camera.fixed(position, lookAt)  camera.shake(amount, seconds)  camera.forward()  camera.right()
ui       ui.text(id, text, { x, y, right, bottom, size, color, center })  ui.message(text, seconds)
         ui.bar(id, 0..1, { x, y, width, color })  ui.button(id, label, onClick)  ui.remove(id)
audio    audio.sfx('coin' | 'jump' | 'hit' | 'explosion' | 'laser' | 'powerup' | 'win' | 'lose' | 'click')
         audio.play('sound name', { volume, loop })  audio.beep(frequency, seconds)  audio.stop(name)  audio.volume (0..2)
         { at: self } (or a position) places a sound in the world: louder close by, from the side it comes from
game     game.score  game.lives  game.state (shared variables)  game.win(message)  game.over(message)
         game.restart()  game.pause()  game.resume()  game.emit(event, data)  game.on(event, fn)  game.quality ('auto', 'low', 'medium', 'high', 'ultra')
         game.save('level', 3)  game.load('level', 1)  game.clearSave()   saved progress that is still there next time
         game.nextLevel()  game.goTo('Boss room')  game.level (1 for the first)  game.levelName  game.levels  game.hasNextLevel
         (levels: Scene settings ▸ Levels; the score, lives and game.state carry on to the next level)
net      net.syncPlayer(entity)  net.send(type, data)  net.on(type, (data, from) => ...)
         net.players  net.id  net.onJoin(fn)  net.onLeave(fn)
helpers  vec3(x, y, z)  random(min, max)  random([a, b, c])  log(...)  await wait(seconds)  THREE`;

const NEW_SCRIPT = `// Runs once when the game starts.
function start() {

}

// Runs every frame. dt = seconds since the last frame.
function update(dt) {
  // Example: spin slowly
  // self.rotation.y += dt;
}

// Called when this object bumps into another one.
function onCollision(other) {
  // log('Bumped into', other.name);
}
`;
export const SNIPPETS = [
  ['Spin', 'function update(dt) {\n  self.rotation.y += 2 * dt;\n}\n'],
  ['Follow the player', 'function update(dt) {\n  const p = scene.player;\n  if (!p) return;\n  if (self.distanceTo(p) > 1.5) {\n    const d = self.directionTo(p);\n    self.move(d.x, d.z, 3);\n    self.face(p, dt * 6);\n  }\n}\n'],
  ['Collect when touched', "function onTrigger(other) {\n  if (other === scene.player) {\n    game.score += 1;\n    audio.sfx('coin');\n    self.destroy();\n  }\n}\n"],
  ['Countdown timer', "let timeLeft = 60;\nfunction update(dt) {\n  timeLeft -= dt;\n  ui.text('timer', 'Time: ' + Math.ceil(timeLeft), { right: 16, y: 14 });\n  if (timeLeft <= 0) game.over('Out of time!');\n}\n"],
  ['Health bar', "let health = 1;\nfunction start() { ui.bar('hp', health, { x: 16, y: 50, width: 180, color: '#4ade80' }); }\nfunction onCollision(other) {\n  if (other.has('enemy')) {\n    health -= 0.25; ui.bar('hp', health);\n    camera.shake(0.3, 0.25); audio.sfx('hit');\n    if (health <= 0) game.over('You ran out of health');\n  }\n}\n"],
  ['Shoot on click', "function update() {\n  if (input.pressed('mouse0')) {\n    const dir = camera.forward();\n    const b = scene.spawn('sphere', { position: self.position.clone().add(vec3(0, 1, 0)).addScaledVector(dir, 1), color: '#ffd84d', tags: ['bullet'], velocity: dir.multiplyScalar(20) });\n    b.scale.setScalar(0.25);\n    b.after(3, () => b.destroy());\n    audio.sfx('laser');\n  }\n}\n"],
  ['Spawn things over time', "function start() {\n  self.every(2, () => {\n    scene.spawn('box', { position: vec3(random(-5, 5), 8, random(-5, 5)), color: random(['#e5484d', '#3e7bfa', '#f5a524']) });\n  });\n}\n"],
  ['Open a door with a key', "// Put this on the door. Give the key object the tag \"key\".\nfunction onCollision(other) {\n  if (other === scene.player && game.state.hasKey) {\n    ui.message('The door opens!');\n    self.destroy();\n  }\n}\n// On the key: function onTrigger(o) { if (o === scene.player) { game.state.hasKey = true; self.destroy(); } }\n"],
  ['Attack animation, then back to moving', "// Needs a model with an \"attack\" clip (and \"Animate as it moves\" for the rest).\nfunction update() {\n  if (input.pressed('f')) self.playAnimation('attack', { loop: false, fade: 0.1 });\n}\nfunction onAnimationEnd(name) {\n  if (name.toLowerCase().includes('attack')) log('Attack done');\n}\n"],
  ['2D: break bricks from below', "// Put this on the 2D player: jumping into a brick from below breaks it.\nfunction update() {\n  if (self.body.velocity.y > 0.5) {\n    const top = self.position.y + self.body.size.y / 2 + 0.1;\n    if (scene.tileNameAt(self.position.x, top) === 'Bricks') {\n      scene.setTile(self.position.x, top, null);\n      audio.sfx('hit');\n      game.score += 1;\n    }\n  }\n}\n"],
  ['2D: turn around at walls and edges', "// Put this on a 2D enemy (with no Patrol behavior): it walks until a wall or a drop, then turns.\nlet dir = 1;\nfunction update() {\n  const ahead = self.position.x + dir * 0.7;\n  const feet = self.position.y - self.body.size.y / 2;\n  const wall = scene.solidAt(ahead, self.position.y);\n  const floor = scene.solidAt(ahead, feet - 0.5);\n  if (wall || !floor) dir = -dir;\n  self.move(dir, 0, 2);\n}\n"],
  ['Walk around walls to a place', "// Walks to the object called Flag, finding a way around walls, then cheers.\nfunction start() {\n  self.moveTo('Flag', 3);\n}\nfunction onArrive() {\n  ui.message('Made it!', 2);\n  self.jump(6);\n}\n"],
  ['Guard: walk from point to point', "// Walks around walls from one point to the next, forever (in 2D seen from above use vec3(x, y, 0)).\nconst stops = [vec3(-6, 0, -6), vec3(6, 0, -6), vec3(6, 0, 6), vec3(-6, 0, 6)];\nlet next = 0;\nfunction start() {\n  self.moveTo(stops[next], 2.5);\n}\nfunction onArrive() {\n  next = (next + 1) % stops.length;\n  self.moveTo(stops[next], 2.5);\n}\n"],
  ['Multiplayer: see other players', 'function start() {\n  net.syncPlayer(self);\n}\n'],
  ['Your own action (any controller)', "// Add a \"Use\" action in Scene settings ▸ Controls ▸ Edit controls first.\nfunction update() {\n  if (input.pressed('use') && self.distanceTo(scene.player) < 2) {\n    self.activate(true);\n    input.rumble(0.4, 0.15);\n  }\n  // Shows E on a keyboard, the right symbol on any controller, and Use on a phone.\n  const g = input.glyph('use');\n  ui.text('tip', self.distanceTo(scene.player) < 2 ? 'Press ' + g.text + ' to use' : '', { center: true, bottom: 60 });\n}\n"],
  ['Two players, one controller each', "// Put this on the second player's character.\nfunction update(dt) {\n  const p2 = input.player(2);\n  if (!p2.connected) return;\n  self.move(p2.axis('horizontal'), -p2.axis('vertical'), 5);\n  if (p2.pressed('jump')) self.jump(6);\n}\n"],
];

const CSS = `
.en-bottom-head { display: flex; align-items: center; gap: 6px; padding: 0 8px; border-bottom: 1px solid var(--line); flex: none; height: 36px; }
.en-bottom-head .tabs { border: 0; }
.en-pane { flex: 1; min-height: 0; display: flex; flex-direction: column; }
.en-console { flex: 1; overflow-y: auto; font: 12px/1.6 var(--mono); padding: 6px 12px; }
.en-line { display: flex; gap: 8px; align-items: flex-start; padding: 2px 0; border-bottom: 1px solid color-mix(in srgb, var(--line) 50%, transparent); }
.en-line .t { color: var(--text-3); flex: none; } .en-line.error { color: #ff6b6b; } .en-line .msg { flex: 1; white-space: pre-wrap; word-break: break-word; }
.en-scriptbar { display: flex; align-items: center; gap: 6px; padding: 6px 8px; flex: none; border-bottom: 1px solid var(--line); overflow-x: auto; }
.en-scripttab { display: inline-flex; align-items: center; gap: 4px; padding: 3px 8px; border-radius: 6px; background: var(--bg-3); font-size: 12px; cursor: pointer; white-space: nowrap; }
.en-scripttab.on { background: color-mix(in srgb, var(--accent) 25%, transparent); color: var(--text); }
.en-code { flex: 1; min-height: 0; overflow: hidden; } .en-code .cm-editor { height: 100%; }
.en-empty { flex: 1; display: grid; place-items: center; color: var(--text-3); font-size: 13px; text-align: center; padding: 20px; }
.en-play { position: absolute; inset: 0; z-index: 5; display: flex; background: #000; }
.en-play iframe { flex: 1; border: 0; min-width: 0; background: #000; }
.en-play iframe + iframe { border-left: 2px solid #333; }
.en-playbar { position: absolute; top: 8px; right: 8px; z-index: 6; display: flex; gap: 4px; }
.en-playbar .btn { background: rgba(20,22,27,.8); color: #fff; border-color: rgba(255,255,255,.1); }
.en-playbar .btn.active, .en-playbar .btn.active:not(.btn-ghost):not(.btn-subtle) { background: var(--accent); border-color: var(--accent); color: #0b0c0f; }
.en-perf { display: flex; align-items: center; gap: 10px; padding: 8px 10px; border-radius: 8px; background: var(--bg-2); font-size: 13px; line-height: 1.45; } .en-perf > .ico { color: var(--ok, #3ecf8e); flex: none; } .en-perf.warn > .ico { color: var(--warn, #f5a524); }
.en-playbar .en-quality { height: 28px; font-size: 12px; background: rgba(20,22,27,.8); color: #fff; border-color: rgba(255,255,255,.1); }
.en-stats { position: absolute; top: 44px; right: 8px; max-width: calc(100% - 16px); z-index: 6; font: 600 11px var(--mono); color: rgba(255,255,255,.7); background: rgba(0,0,0,.4); padding: 3px 8px; border-radius: 6px; pointer-events: none; }
.en-lvs { display: flex; flex-direction: column; gap: 2px; margin-bottom: 6px; }
.en-lv { display: flex; align-items: center; gap: 6px; padding: 3px 4px 3px 6px; border-radius: 7px; min-height: 30px; }
.en-lv.on { background: var(--bg-3); }
.en-lv-n { flex: none; width: 20px; height: 20px; border-radius: 50%; display: grid; place-items: center; font: 700 11px var(--font); background: var(--bg-4, var(--bg-3)); color: var(--text-2); }
.en-lv.on .en-lv-n { background: var(--accent); color: #fff; }
.en-lv-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12.5px; }
.en-ref { font: 12px/1.55 var(--mono); white-space: pre; overflow: auto; max-height: 60vh; background: var(--bg-3); padding: 12px; border-radius: 8px; }
`;

export default async function create(ctx) {
  injectCSS('engine', CSS);
  const { project, shell, platform, settings } = ctx;
  let bottomTab = 'console', activeScript = null, playing = null, logs = [], lastRun = null;
  let L = null; // the editor layout (Enterprise, Unity-style, Unreal-style or Godot-style)

  /* ---------- Bottom panel: console, script, blocks ---------- */
  const bottom = h('div.se-bottom');
  const bottomBody = h('div.en-pane');
  const bottomTitle = h('span.small.muted', { style: 'margin-left:auto' });
  const tabsSlot = h('div.en-tabs-slot'); // the layout puts its tabs (or the open panel's name) here
  const bottomHead = h('div.en-bottom-head', tabsSlot, bottomTitle, iconBtn('book-open', 'Scripting reference', () => showReference(), { size: 'sm' }));
  bottom.append(bottomHead, bottomBody);

  const consoleEl = h('div.en-console');
  const nodeEditor = createNodeEditor({ actions: () => resolveActions(E.doc?.settings?.controls).filter((a) => !a.hidden && a.id !== 'menu'), clips: () => (E.vp.objects.get(E.selected?.id)?.userData.animations || []).map((c) => c.name), onChange: (graph) => { const r = E.selected; if (!r) return; const c = compileGraph(graph); E.edit('Edit blocks', () => { r.graph = JSON.parse(JSON.stringify(graph)); r.graphCode = c.empty ? null : c.code; }, { merge: true, soft: true }); } });

  // Script editor (CodeMirror) with completions for the game API.
  const isDark = () => document.documentElement.dataset.theme !== 'light';
  const themeC = new CM.Compartment();
  const themeExt = () => isDark() ? [CM.oneDark] : [CM.syntaxHighlighting(CM.defaultHighlightStyle, { fallback: true }), CM.EditorView.theme({ '&': { backgroundColor: '#ffffff' }, '.cm-gutters': { backgroundColor: '#f6f7f9', borderRight: '1px solid #e3e6eb' } })];
  const API_WORDS = { self: ['position', 'rotation', 'scale', 'velocity', 'onGround', 'visible', 'name', 'tags', 'data', 'move(', 'jump(', 'push(', 'turn(', 'face(', 'lookAt(', 'forward()', 'distanceTo(', 'directionTo(', 'moveTo(', 'stopMoving()', 'path', 'setColor(', 'setEmissive(', 'playAnimation(', 'setPose(', 'stopAnimation()', 'animations', 'animation', 'animationSpeed', 'autoAnimate', 'clone(', 'destroy()', 'has(', 'every(', 'after(', 'flipX', 'flipY', 'frame', 'tileAt(', 'tileNameAt(', 'setTile('], scene: ['find(', 'findAll(', 'player', 'entities', 'spawn(', 'raycast(', 'findPath(', 'gravity', 'tileAt(', 'tileNameAt(', 'solidAt(', 'setTile('], input: ['key(', 'pressed(', 'released(', 'axis(', 'mouse', 'lockPointer()'], time: ['dt', 'elapsed', 'scale'], camera: ['follow(', 'firstPerson(', 'topDown(', 'fixed(', 'shake(', 'forward()', 'right()', 'lookAt(', 'zoom'], ui: ['text(', 'message(', 'bar(', 'button(', 'remove('], audio: ['sfx(', 'play(', 'beep(', 'stop('], game: ['score', 'lives', 'state', 'win(', 'over(', 'restart()', 'pause()', 'resume()', 'emit(', 'on(', 'is2D', 'view2D', 'nextLevel()', 'goTo(', 'level', 'levelName', 'levels', 'hasNextLevel'], net: ['syncPlayer(', 'send(', 'on(', 'players', 'id', 'onJoin(', 'onLeave('] };
  const apiComplete = (c) => {
    const m = c.matchBefore(/(\w+)\.(\w*)$/);
    if (m) { const [obj, part] = m.text.split('.'); const words = API_WORDS[obj]; if (!words) return null; return { from: m.from + obj.length + 1, options: words.map((w) => ({ label: w, type: w.endsWith(')') || w.endsWith('(') ? 'method' : 'property' })), validFor: /^\w*$/ }; }
    const w = c.matchBefore(/\w+$/); if (!w && !c.explicit) return null;
    return { from: w ? w.from : c.pos, options: [...Object.keys(API_WORDS), 'vec3(', 'random(', 'log(', 'wait(', 'THREE', 'function start() {', 'function update(dt) {', 'function onCollision(other) {', 'function onTrigger(other) {', 'function onClick() {', 'function onAnimationEnd(name) {', 'function onArrive(target) {'].map((l) => ({ label: l, type: 'keyword' })) };
  };
  const codeHost = h('div.en-code');
  const saveCode = debounce((text) => { const r = E.selected; const s = r?.scripts?.find((x) => x.id === activeScript); if (!s || s.code === text) return; E.edit('Edit script', () => { s.code = text; }, { merge: true, soft: true }); }, 400);
  const cm = new CM.EditorView({ parent: codeHost, state: CM.EditorState.create({ doc: '', extensions: [
    CM.lineNumbers(), CM.highlightActiveLineGutter(), CM.history(), CM.drawSelection(), CM.indentOnInput(), CM.bracketMatching(), CM.closeBrackets(), CM.highlightActiveLine(), CM.highlightSelectionMatches(),
    CM.autocompletion({ override: [apiComplete] }), CM.javascript(), themeC.of(themeExt()),
    CM.keymap.of([...CM.closeBracketsKeymap, ...CM.defaultKeymap, ...CM.historyKeymap, ...CM.completionKeymap, CM.indentWithTab, { key: 'Mod-Enter', run: () => { play(); return true; } }]),
    CM.EditorView.updateListener.of((u) => { if (u.docChanged) saveCode(u.state.doc.toString()); }),
    CM.EditorView.theme({ '&': { height: '100%', fontSize: '13px' }, '.cm-scroller': { fontFamily: 'var(--mono)', lineHeight: '1.6' } }),
  ] }) });
  bus.on('theme', () => cm.dispatch({ effects: themeC.reconfigure(themeExt()) }));
  codeHost.addEventListener('keydown', (e) => e.stopPropagation());

  /** The bottom panel (and, in the Godot-style layout, the Script or Blocks workspace). */
  function renderBottom() {
    if (!L) return;
    const list = L.tabs().map((t) => t.value); if (!list.includes(bottomTab)) bottomTab = list[0];
    L.syncTab(bottomTab);
    if (L.workspace === 'script' || L.workspace === 'blocks') renderPane(L.wsBody, L.workspace, L.wsTitle, false);
    const open = L.bottomOpen();
    if (E.timeline) E.timeline.active = open && bottomTab === 'timeline';
    if (open) renderPane(bottomBody, bottomTab, bottomTitle, true); else { clear(bottomBody); bottomTitle.textContent = ''; }
  }
  /** Shows a tab: in the bottom panel, or as a workspace where the layout has one for it. */
  function showPane(tab) {
    if (L?.wantsWorkspace(tab)) { L.setWorkspace(tab); return; }
    if (tab === 'assets' && L?.id === 'godot') { assets.focusSearch(); return; } // the FileSystem dock is always there
    bottomTab = tab; L?.openBottom(); renderBottom();
  }
  function renderPane(bottomBody, bottomTab, bottomTitle, inBottom) {
    clear(bottomBody); const r = E.selected;
    bottomTitle.textContent = bottomTab === 'console' ? (playing ? 'Game running' : '') : bottomTab === 'timeline' ? 'Keyframes play in the game too' : bottomTab === 'assets' ? 'Double-click to use · drag into the scene to place it' : !inBottom ? (bottomTab === 'script' ? 'Script' : 'Blocks') + (r ? ' · ' + r.name : '') : r ? r.name : '';
    if (bottomTab === 'assets') { bottomBody.append(assets.el); assets.refresh(); return; }
    if (bottomTab === 'timeline') { bottomBody.append(E.timeline.el); E.timeline.refresh(); return; }
    if (bottomTab === 'console') { bottomBody.append(h('div.en-scriptbar', button({ icon: 'trash-2', label: 'Clear', size: 'sm', variant: 'ghost', onClick: () => { logs = []; renderConsole(); } }), h('span.small.muted', 'Messages from log(...) and any script errors appear here while the game runs.')), consoleEl); renderConsole(); return; }
    if (!r) { bottomBody.append(h('div.en-empty', 'Select an object in the scene to give it a script or blocks.')); return; }
    if (bottomTab === 'script') {
      r.scripts ||= [];
      if (!r.scripts.length) { bottomBody.append(h('div.en-empty', h('div.stack', { style: 'align-items:center' }, h('div', `“${r.name}” has no script yet.`), h('div.row', button({ icon: 'plus', label: 'New script', variant: 'primary', onClick: () => addScript(r) }), button({ icon: 'sparkles', label: 'Ask AI to write one', onClick: () => bus.emit('ai:panel-ask', `Write a script for "${r.name}" that `) }))))); return; }
      if (!r.scripts.some((s) => s.id === activeScript)) activeScript = r.scripts[0].id;
      const bar = h('div.en-scriptbar', ...r.scripts.map((s) => h('span', { class: 'en-scripttab' + (s.id === activeScript ? ' on' : ''), onclick: () => { activeScript = s.id; renderBottom(); }, ondblclick: async () => { const n = await ask({ title: 'Rename script', value: s.name }); if (n?.trim()) E.edit('Rename script', () => { s.name = n.trim(); }); } }, icon('file-code', 13), s.name, s.enabled === false ? h('span.small.dim', '(off)') : null)),
        iconBtn('plus', 'New script', () => addScript(r), { size: 'sm' }), h('div.spacer'),
        button({ label: 'Insert example', size: 'sm', variant: 'ghost', iconRight: 'chevron-down', onClick: (e) => dropdown(e.currentTarget, SNIPPETS.map(([label, code]) => ({ label, onClick: () => { cm.dispatch({ changes: { from: cm.state.doc.length, insert: (cm.state.doc.length ? '\n' : '') + code } }); cm.focus(); } })), { minWidth: 220 }) }),
        button({ icon: 'sparkles', label: 'AI help', size: 'sm', variant: 'subtle', onClick: (e) => dropdown(e.currentTarget, [{ label: 'Explain this script', onClick: () => bus.emit('ai:panel-ask', `Explain this Enterprise Engine script on "${r.name}" in simple words:\n\n\`\`\`js\n${cm.state.doc.toString()}\n\`\`\``) }, { label: 'Find problems', onClick: () => bus.emit('ai:panel-ask', `Check this Enterprise Engine script on "${r.name}" for bugs and suggest fixes:\n\n\`\`\`js\n${cm.state.doc.toString()}\n\`\`\``) }, { label: 'Add a feature…', onClick: async () => { const t = await ask({ title: 'What should it do?', placeholder: 'make it jump when I press E' }); if (t) bus.emit('ai:panel-ask', `Change the script "${s0().name}" on "${r.name}" so that it will ${t}. Use set_script to update it.\n\nCurrent code:\n\`\`\`js\n${cm.state.doc.toString()}\n\`\`\``); } }]) }),
        iconBtn('ellipsis', 'More', (e) => dropdown(e.currentTarget, [{ label: s0().enabled === false ? 'Turn script on' : 'Turn script off', onClick: () => E.edit('Toggle script', () => { s0().enabled = s0().enabled === false; }) }, { label: 'Delete script', icon: 'trash-2', danger: true, onClick: async () => { if (await confirmDialog({ title: `Delete “${s0().name}”?`, okLabel: 'Delete', danger: true })) E.edit('Delete script', () => { r.scripts = r.scripts.filter((x) => x.id !== activeScript); }); } }]), { size: 'sm' }));
      const s0 = () => r.scripts.find((x) => x.id === activeScript) || r.scripts[0];
      bottomBody.append(bar, codeHost);
      if (cm.state.doc.toString() !== s0().code) cm.dispatch({ changes: { from: 0, to: cm.state.doc.length, insert: s0().code || '' } });
      requestAnimationFrame(() => cm.requestMeasure());
      return;
    }
    // Blocks (give the canvas some room)
    if (inBottom && bottom.getBoundingClientRect().height < 340) bottom.style.height = Math.min(380, innerHeight * 0.45) + 'px';
    bottomBody.append(nodeEditor.el); nodeEditor.load(r.graph ? JSON.parse(JSON.stringify(r.graph)) : { nodes: [], links: [] });
  }
  function addScript(r) { const s = { id: 'scr_' + Math.random().toString(36).slice(2, 8), name: r.scripts?.length ? `Script ${r.scripts.length + 1}` : 'Script', code: NEW_SCRIPT }; E.edit('New script', () => { r.scripts = [...(r.scripts || []), s]; }); activeScript = s.id; showPane('script'); cm.focus(); }
  function renderConsole() {
    clear(consoleEl);
    if (!logs.length) { consoleEl.append(h('div.small.muted', { style: 'padding:6px 0' }, 'Nothing yet. Press Play to run your game.')); return; }
    for (const l of logs.slice(-400)) consoleEl.append(h('div', { class: 'en-line ' + l.level }, h('span.t', l.time), h('span.msg', l.text + (l.stack ? '\n' + l.stack : '')), l.level === 'error' ? button({ label: 'Ask AI to fix', size: 'sm', variant: 'ghost', onClick: () => askFix(l) }) : null));
    consoleEl.scrollTop = consoleEl.scrollHeight;
  }
  function askFix(l) {
    const m = /^(.*?) - (.*?):/.exec(l.text) || []; const obj = E.findRec(m[1]); const s = obj?.scripts?.find((x) => x.name === m[2]);
    bus.emit('ai:panel-ask', `My Enterprise Engine game shows this error:\n${l.text}${l.stack ? '\n' + l.stack : ''}${s ? `\n\nThe script "${s.name}" on "${obj.name}":\n\`\`\`js\n${s.code}\n\`\`\`` : ''}\n\nExplain the problem simply and fix it (use set_script).`);
  }
  function log(level, text, stack) { const d = new Date(); logs.push({ level, text, stack, time: d.toTimeString().slice(0, 8) }); if (logs.length > 1000) logs.splice(0, 200); if (bottomTab === 'console' && L?.bottomOpen()) renderConsole(); else if (level === 'error') { if (L && !L.bottomOpen()) L.alert('console'); else { bottomTab = 'console'; renderBottom(); } } }
  /** Remembers how the last test run went (for Check performance). */
  function trackRun(m) {
    if (!lastRun || lastRun.scene !== E.doc?.id) lastRun = { scene: E.doc?.id, n: 0, sum: 0, min: Infinity };
    if (m.fps > 0 && m.fps < 1000) { lastRun.n++; lastRun.sum += m.fps; if (lastRun.n > 2) lastRun.min = Math.min(lastRun.min, m.fps); }
    Object.assign(lastRun, { calls: m.calls, triangles: m.triangles, quality: m.quality, instanced: m.instanced, physics: m.physics });
  }
  /** What could slow a game down, in plain words, with quick fixes where there is one. */
  function perfFindings() {
    const doc = E.doc; const objs = doc.objects; const out = []; const vpObjs = E.vp.objects;
    const own = (r) => { const o = vpObjs.get(r.id); let n = 0; o?.traverse((m) => { if (!m.isMesh || !m.geometry || m.userData.helper) return; let p = m; while (p && !p.userData.id) p = p.parent; if (p !== o) return; const g = m.geometry; n += (g.index ? g.index.count : g.attributes.position?.count || 0) / 3; }); return Math.round(n); };
    const tris = objs.map((r) => ({ r, n: own(r) })); const total = tris.reduce((a, x) => a + x.n, 0);
    const meshes = objs.filter((r) => r.type === 'mesh' || r.type === 'model' || r.type === 'character');
    // What the game draws together (the same rule as the game: repeated static scenery with no scripts).
    const groups = new Map();
    for (const r of objs) {
      if (r.type !== 'mesh' || r.geometry?.kind === 'text' || r.behaviors?.length || r.graphCode || r.keys || r.anim?.length || r.material?.preset === 'water' || (r.scripts || []).some((x) => x.code?.trim() && x.enabled !== false)) continue;
      const b = r.physics?.body || 'auto'; if (b === 'dynamic' || b === 'kinematic' || b === 'trigger' || (r.material?.opacity ?? 1) < 1) continue;
      const k = geometryCacheKey(r) + '|' + JSON.stringify(r.material || {}) + (r.castShadow !== false) + (r.receiveShadow !== false); groups.set(k, (groups.get(k) || 0) + 1);
    }
    let together = 0, groupCount = 0; for (const n of groups.values()) if (n >= 3) { together += n; groupCount++; }
    const calls = meshes.length - together + groupCount;
    const shadowLights = objs.filter((r) => r.type === 'light' && r.light?.castShadow !== false && !['hemisphere', 'ambient'].includes(r.light?.kind));
    const bulbs = shadowLights.filter((r) => r.light?.kind === 'point');
    const lights = objs.filter((r) => r.type === 'light' && ['point', 'spot'].includes(r.light?.kind));
    const particles = objs.filter((r) => r.type === 'particles').reduce((a, r) => { const p = { ...PARTICLE_PRESETS[r.particles?.preset], ...r.particles }; return a + (p.rate || 0) * (p.life || 1); }, 0);
    const movers = objs.filter((r) => r.physics?.body === 'dynamic' || (r.behaviors || []).some((b) => ['player', 'topdown', 'player2d', 'chase', 'car'].includes(b.type))).length;
    const seeThrough = objs.filter((r) => (r.material?.opacity ?? 1) < 1 || ['glass', 'ice'].includes(r.material?.preset)).length;
    const fmt = fmtCount;
    out.push({ ok: true, text: `${objs.length} objects: about ${fmt(total)} triangles, drawn in about ${calls} step${calls === 1 ? '' : 's'} (draw calls)${together ? `; ${together} repeated pieces of scenery are drawn together in ${groupCount} step${groupCount === 1 ? '' : 's'}` : ''}.` });
    for (const x of tris.filter((x) => x.n > 250000).sort((a, b) => b.n - a.n).slice(0, 4)) out.push({ warn: true, text: `“${x.r.name}” has ${fmt(x.n)} triangles. ${x.r.type === 'model' ? 'A lighter version of the model (fewer polygons) will play much faster.' : 'Fewer segments or a lower Smooth level will play much faster.'}`, fix: { label: 'Select it', run: () => E.select(x.r.id) } });
    if (total > 2e6) out.push({ warn: true, text: `About ${fmt(total)} triangles in all. Slower computers and laptops may struggle above 1–2 million.` });
    if (bulbs.length > 2) out.push({ warn: true, text: `${bulbs.length} light bulbs cast shadows. Each one draws the scene six more times. Keep shadows on one or two that matter.`, fix: { label: 'Turn off light bulb shadows', run: () => E.edit('Light bulb shadows off', () => { for (const r of bulbs) r.light = { ...r.light, castShadow: false }; }) } });
    else if (shadowLights.length > 4) out.push({ warn: true, text: `${shadowLights.length} lights cast shadows. Each one draws the scene again; two or three is plenty.` });
    if (lights.length > 12) out.push({ warn: true, text: `${lights.length} light bulbs and spotlights. Every shape works out each light, so dozens of lights slow everything down. Glowing materials (Neon glow) look similar and cost nothing.` });
    if (particles > 6000) out.push({ warn: true, text: `Effects keep about ${fmt(particles)} particles alive at once. Lower the Amount (or how long each one lasts) on the biggest ones.` });
    if (movers > 300) out.push({ warn: true, text: `${movers} objects fall and tumble. Physics stays smooth on most computers up to about 300.` });
    if (seeThrough > 60) out.push({ warn: true, text: `${seeThrough} see-through objects. They are drawn one by one, back to front; make the ones you can't see through solid.` });
    if (meshes.length - together > 800) out.push({ warn: true, text: `${meshes.length - together} objects are drawn one by one. Copies of the same shape with the same material (Duplicate) are drawn together automatically, as long as they don't have scripts.` });
    if (lastRun?.n) out.push({ ok: lastRun.min >= 45, warn: lastRun.min < 45, text: `Last test: ${Math.round(lastRun.sum / lastRun.n)} frames a second on average${isFinite(lastRun.min) ? `, ${lastRun.min} at the slowest` : ''}${lastRun.calls ? `, ${lastRun.calls} draw calls in all (with shadows and effects)` : ''}${lastRun.quality ? `, ${QUALITY[lastRun.quality]?.label.replace(/ \(.*\)/, '')} quality` : ''}.` });
    if (!out.some((x) => x.warn)) out.push({ ok: true, text: 'Nothing here should slow the game down.' });
    return out;
  }
  function showPerformance() {
    const list = h('div.stack');
    const fill = () => { clear(list); for (const f of perfFindings()) list.append(h('div.en-perf' + (f.warn ? '.warn' : ''), icon(f.warn ? 'triangle-alert' : 'circle-check', 16), h('div.grow', f.text), f.fix ? button({ label: f.fix.label, size: 'sm', onClick: () => { f.fix.run(); fill(); } }) : null)); };
    fill();
    modal({ title: 'Performance', width: 620, icon: 'gauge', body: h('div.stack', list, h('div.small.muted', 'Automatic graphics quality also keeps games smooth while they play: it draws a little less sharply, then turns effects down, on computers that need it.')), actions: [{ label: 'Close', primary: true }] });
  }
  function showReference() { modal({ title: 'Scripting reference', width: 820, body: h('div.stack', h('div.small.muted', 'Scripts are JavaScript. Each object’s scripts can use these names. Press Ctrl+Space in the editor for suggestions.'), h('div.en-ref', SCRIPT_API)), actions: [{ label: 'Close', primary: true }] }); }

  /* ---------- Inspector additions ---------- */
  const isWalker = (r) => r.type === 'character' || (r.behaviors || []).some((b) => ['player', 'topdown', 'player2d', 'chase'].includes(b.type));
  const JOINTS = [{ value: '', label: 'Nothing (free)' }, { value: 'hinge', label: 'Hinge (doors, wheels, flaps)' }, { value: 'ball', label: 'Ball joint (swings any way)' }, { value: 'rope', label: 'Rope' }, { value: 'spring', label: 'Spring' }, { value: 'fixed', label: 'Glue (stuck on)' }, { value: 'slider', label: 'Slider (slides along a line)' }];
  const POINTS = [['center', 'Middle'], ['top', 'Top'], ['bottom', 'Bottom'], ['left', 'Left side'], ['right', 'Right side'], ['front', 'Front'], ['back', 'Back']].map(([value, label]) => ({ value, label }));
  // Joints tie an object to another object or to the world: a swinging sign, a door, a wrecking ball, a bridge.
  function jointFields(r, p, setP) {
    const j = p.joint || null; const setJ = (patch, soft = false) => setP({ joint: patch === null ? undefined : { ...(p.joint || {}), ...patch } }, soft);
    const out = [field('Attached with', select({ options: JOINTS, value: j?.type || '', onChange: (v) => setJ(v ? { type: v } : null) }))];
    if (!j) return out;
    const others = E.doc.objects.filter((o) => o.id !== r.id && (o.type === 'mesh' || o.type === 'model' || o.type === 'character'));
    const stretchy = j.type === 'rope' || j.type === 'spring', turns = j.type === 'hinge' || j.type === 'slider';
    out.push(h('div.se-grid2', field('To', select({ options: [{ value: '', label: 'The world (stays put)' }, ...others.map((o) => ({ value: o.id, label: o.name }))], value: j.to || '', onChange: (v) => setJ({ to: v || undefined }) })),
      field(stretchy ? 'Tied at its' : 'Held at its', select({ options: POINTS, value: j.point || (stretchy ? 'top' : 'center'), onChange: (v) => setJ({ point: v }) }))));
    if (turns) out.push(h('div.se-grid2', field(j.type === 'hinge' ? 'Turns around' : 'Slides along', select({ options: [{ value: 'x', label: 'Left–right (x)' }, { value: 'y', label: 'Up–down (y)' }, { value: 'z', label: 'Front–back (z)' }], value: j.axis || 'y', onChange: (v) => setJ({ axis: v }) })),
      field(j.type === 'hinge' ? 'Motor (°/s)' : 'Motor (m/s)', num({ value: j.motor || 0, step: j.type === 'hinge' ? 10 : 0.5, title: '0 = no motor. A motor keeps it turning (fans, windmills) or sliding.', onChange: (v) => setJ({ motor: v || undefined }, true) }))),
      h('div.se-grid2', h('label.row.small', toggle({ value: !!j.limits, onChange: (v) => setJ({ limits: v ? (j.type === 'hinge' ? [-90, 90] : [-1, 1]) : undefined }) }), 'Limit how far'),
        j.limits ? h('div.row', num({ value: j.limits[0], step: j.type === 'hinge' ? 5 : 0.1, width: 56, onChange: (v) => setJ({ limits: [v, j.limits[1]] }, true) }), h('span.small.muted', 'to'), num({ value: j.limits[1], step: j.type === 'hinge' ? 5 : 0.1, width: 56, onChange: (v) => setJ({ limits: [j.limits[0], v] }, true) }), h('span.small.muted', j.type === 'hinge' ? '°' : 'm')) : null));
    const to = j.to && E.doc.objects.find((o) => o.id === j.to); const gap = to ? Math.hypot(...to.position.map((v, i) => v - r.position[i])) : 3;
    if (stretchy) out.push(h('div.se-grid2', field('Length', num({ value: +(j.length ?? gap).toFixed(2), min: 0.05, step: 0.1, onChange: (v) => setJ({ length: v }, true) })),
      j.type === 'spring' ? field('Stiffness', num({ value: j.stiffness ?? 40, min: 1, step: 5, onChange: (v) => setJ({ stiffness: v }, true) })) : null,
      j.type === 'spring' ? field('Damping', num({ value: j.damping ?? 2, min: 0, step: 0.5, title: 'How quickly the bouncing dies down', onChange: (v) => setJ({ damping: v }, true) })) : null));
    out.push(h('div.small.muted', j.to ? 'Both objects move with physics, held together.' : stretchy ? 'It hangs from a point above it.' : 'It stays held at that point and moves around it.'));
    return out;
  }
  function objectSections(r, { edit, sec }) {
    if (r.type !== 'mesh' && r.type !== 'model' && r.type !== 'group') return [];
    const out = [];
    if (r.type !== 'group') {
      const p = r.physics ||= { body: 'auto' };
      const setP = (patch, soft = true) => edit('Physics', () => { r.physics = { ...r.physics, ...patch }; }, { merge: true, soft });
      out.push(sec('Physics',
        field('Behaves like', select({ options: [{ value: 'auto', label: 'Automatic' }, { value: 'static', label: 'Solid, never moves' }, { value: 'dynamic', label: 'Falls and can be pushed' }, { value: 'kinematic', label: 'Moved by scripts (pushes others)' }, { value: 'trigger', label: 'Trigger area (not solid)' }, { value: 'none', label: 'No collisions' }], value: p.body || 'auto', onChange: (v) => setP({ body: v }, false) })),
        p.body === 'dynamic' || p.body === 'auto' ? h('div.se-grid2', field('Weight', num({ value: p.mass ?? 1, min: 0.05, max: 1000, step: 0.5, onChange: (v) => setP({ mass: v }) })), field('Bounciness', num({ value: p.bounciness ?? 0.1, min: 0, max: 1, step: 0.1, onChange: (v) => setP({ bounciness: v }) })), field('Grip', num({ value: p.friction ?? 0.6, min: 0, max: 1, step: 0.1, onChange: (v) => setP({ friction: v }) })), field('Gravity', num({ value: p.gravity ?? 1, min: -2, max: 5, step: 0.1, onChange: (v) => setP({ gravity: v }) }))) : null,
        field('Collision shape', select({ options: [{ value: 'auto', label: 'Automatic' }, { value: 'box', label: 'Box' }, { value: 'sphere', label: 'Ball' }, { value: 'capsule', label: 'Capsule (characters)' }, { value: 'cylinder', label: 'Cylinder' }, { value: 'hull', label: 'Wrapped around it' }, { value: 'mesh', label: 'Exact (scenery that never moves)' }], value: p.shape || 'auto', onChange: (v) => setP({ shape: v }, false) })),
        p.body === 'dynamic' || p.body === 'auto' ? h('div.se-grid2', field('Gravity', num({ value: p.gravity ?? 1, min: -5, max: 5, step: 0.1, title: '1 = normal, 0 = floats, below 0 = rises', onChange: (v) => setP({ gravity: v }) })),
          h('label.row.small', { title: 'Players, chasers and characters never tip over' }, toggle({ value: p.upright ?? isWalker(r), onChange: (v) => setP({ upright: v }) }), 'Never tips over')) : null,
        (p.body === 'dynamic' || p.body === 'auto') && E.doc?.objects.some((o) => o.material?.preset === 'water') ? field('Floats', num({ value: p.floats ?? (isWalker(r) ? 1.1 : 1.5), min: 0, max: 5, step: 0.1, title: 'In water: above 1 floats (higher rides higher), below 1 sinks slowly', onChange: (v) => setP({ floats: v }) })) : null,
        ...jointFields(r, p, setP),
        h('div.small.muted', 'Automatic: scenery is solid, players and chasers fall and move, collectibles and goals are trigger areas.')));
    }
    const list = r.behaviors ||= [];
    out.push(sec(h('span.grow', 'Behaviors (no code)'),
      ...list.map((b, i) => { const def = BEHAVIORS[b.type]; return h('div.se-item', { dataset: { behavior: b.type } }, h('div.se-item-h', icon(def?.icon || 'zap', 14), h('span.grow', def?.label || b.type), iconBtn('x', 'Remove', () => edit('Remove behavior', () => { r.behaviors = list.filter((_, j) => j !== i); }), { size: 'sm' })), E.paramFields(def?.params || {}, b, (k, v) => edit('Behavior', () => { r.behaviors = list.map((x, j) => (j === i ? { ...x, [k]: v } : x)); }, { merge: true, soft: true }), b.type === 'animator' ? clipChoices(r, b) : def?.options || {}, def?.labels || {})); }),
      h('div.row', (() => { const btn = button({ icon: 'plus', label: 'Add a behavior', size: 'sm', onClick: () => dropdown(btn, behaviorMenu(r, list, edit), { minWidth: 260 }) }); return btn; })())));
    out.push(sec('Code & blocks', h('div.row.wrap', button({ icon: 'code', label: r.scripts?.length ? `Edit script (${r.scripts.length})` : 'Add a script', size: 'sm', onClick: () => { if (!r.scripts?.length) addScript(r); else showPane('script'); } }), button({ icon: 'blocks', label: r.graph?.nodes?.length ? 'Edit blocks' : 'Use blocks', size: 'sm', onClick: () => showPane('blocks') })),
      field('Tags', textInput({ value: (r.tags || []).join(', '), placeholder: 'enemy, coin, …', onChange: (v) => edit('Tags', () => { r.tags = v.split(',').map((x) => x.trim()).filter(Boolean); }, { soft: true }) }))));
    return out;
  }
  /** "Animate as it moves" picks from the model's own clips (guessed from their names when left empty). */
  function clipChoices(r, b) {
    const names = (E.vp.objects.get(r.id)?.userData.animations || []).map((c) => c.name);
    const out = {};
    for (const k of ['idle', 'walk', 'run', 'jump', 'fall']) {
      const guess = guessClip(names, k);
      out[k] = [{ value: '', label: guess ? `Guess (${guess})` : '(none)' }, ...names.map((n) => ({ value: n, label: n })), ...(b[k] && !names.includes(b[k]) ? [{ value: b[k], label: b[k] + ' (not found)' }] : [])];
    }
    return out;
  }
  /** Every behavior, grouped (the ones it already has are left out). */
  function behaviorMenu(r, list, edit) {
    const add = (k) => edit('Add behavior', () => { r.behaviors = [...list, { type: k, ...BEHAVIORS[k].params }]; });
    const items = []; const placed = new Set();
    for (const grp of BEHAVIOR_GROUPS) {
      const types = grp.types.filter((k) => BEHAVIORS[k] && !list.some((b) => b.type === k)); types.forEach((k) => placed.add(k));
      if (!types.length) continue; items.push({ header: grp.label }, ...types.map((k) => ({ label: BEHAVIORS[k].label, icon: BEHAVIORS[k].icon, onClick: () => add(k) })));
    }
    const rest = Object.keys(BEHAVIORS).filter((k) => !placed.has(k) && !list.some((b) => b.type === k));
    if (rest.length) items.push({ header: 'More' }, ...rest.map((k) => ({ label: BEHAVIORS[k].label, icon: BEHAVIORS[k].icon, onClick: () => add(k) })));
    return items;
  }
  let ctlPreview = 'xbox'; // which controller the Controls panel shows
  /** Going 2D: a floor laid flat (seen edge-on from the side) becomes a strip of ground across the screen, its top where the floor was. */
  function flatGround(doc) {
    for (const r of doc.objects) {
      if (r.type !== 'mesh' || r.geometry?.kind !== 'plane' || r.parent || (r.rotation || []).some((a) => Math.abs(a || 0) > 1)) continue; // a floor plane lies flat on its own
      const p = r.geometry.params || {}; const w = (p.width || 1) * (r.scale?.[0] || 1);
      r.geometry = { kind: 'box', params: { width: w, height: 1, depth: 1 } }; r.rotation = [0, 0, 0]; r.scale = [1, 1, 1];
      r.position = [r.position[0], (r.position[1] || 0) - 0.5, 0];
    }
  }
  function sceneSections(doc, { sec, set }) {
    const s = doc.settings; const timed = typeof s.timeOfDay === 'number' && !s.background && ['daylight', 'sunset'].includes(s.env);
    const g2 = s.game2d || {}; const kind = g2.on ? (g2.view === 'top' ? 'top' : 'side') : '3d';
    const dims = sec('2D or 3D',
      segmented({ options: [{ value: '3d', label: '3D', icon: 'box' }, { value: 'side', label: '2D side', icon: 'footprints', title: '2D seen from the side: platformers' }, { value: 'top', label: '2D above', icon: 'grid-2x2', title: '2D seen from above: adventures, puzzles, racing' }], value: kind,
        onChange: (v) => {
          if (v === '3d') return set({ game2d: g2.on ? { ...g2, on: false } : undefined }, '3D game');
          const first = !s.game2d; // the first time only: lay the floor across the screen and show everything (later, the 2D view is where it was)
          E.edit('2D game', () => { doc.settings.game2d = { ...g2, on: true, view: v }; if (first) { flatGround(doc); if ((doc.settings.env || 'studio') === 'studio' && !doc.settings.background) Object.assign(doc.settings, { env: 'color', background: '#8ecbf0' }); } }); // a sky to play against
          if (first) setTimeout(() => E.frame(null), 30);
        } }),
      g2.on ? field('Screen height', num({ value: g2.height || 12, min: 3, max: 200, step: 1, width: 64, onChange: (v) => set({ game2d: { ...g2, height: v > 0 ? v : undefined } }, 'Screen height') }), { hint: 'meters shown from the bottom of the screen to the top (a tile is 1 m)' }) : null,
      g2.on ? h('label.row.small', toggle({ value: !!g2.pixel, onChange: (v) => set({ game2d: { ...g2, pixel: v || undefined } }, 'Pixel art') }), 'Pixel art: sharp pixels, no smoothing') : null,
      h('div.small.muted', g2.on ? (g2.view === 'top' ? 'Seen from above: nothing falls, and things move in every direction across the screen.' : 'Seen from the side: things fall down the screen and turn only around it.') + ' Pictures you drop in become sprites.' : 'Switch to 2D for platformers and games seen from above.'));
    const graphics = sec('Graphics',
      field('Quality', select({ options: [{ value: 'auto', label: 'Automatic (suits each computer)' }, ...QUALITY_ORDER.map((k) => ({ value: k, label: QUALITY[k].label }))], value: s.quality || 'auto', onChange: (v) => set({ quality: v === 'auto' ? undefined : v }, 'Graphics quality') })),
      field('Look', select({ options: Object.entries(LOOKS).map(([k, l]) => ({ value: k, label: l.label })), value: s.look || 'natural', onChange: (v) => set({ look: v === 'natural' ? undefined : v, vignette: undefined }, 'Look') })),
      slider({ label: 'Dark edges', min: 0, max: 1, step: 0.05, value: s.vignette ?? LOOKS[s.look || 'natural']?.vignette ?? 0, onChange: (v) => set({ vignette: v }, 'Dark edges') }).el,
      h('label.row.small', toggle({ value: s.ao !== false, onChange: (v) => set({ ao: v ? undefined : false }, 'Contact shadows') }), 'Soft contact shadows (High and Ultra quality)'),
      ENV_PRESETS[s.env || 'studio']?.sky && !s.background ? h('label.row.small', toggle({ value: s.sunRays !== false, onChange: (v) => set({ sunRays: v ? undefined : false }, 'Sun rays') }), 'Sun rays when the sun is in view (High and Ultra)') : null,
      h('label.row.small', toggle({ value: !!s.dof, onChange: (v) => set({ dof: v || undefined, dofStrength: undefined }, 'Background blur') }), 'Background blur: keep what the camera follows sharp (High and Ultra)'),
      s.dof ? slider({ label: 'Blur strength', min: 0.3, max: 3, step: 0.1, value: s.dofStrength ?? 1, onChange: (v) => set({ dofStrength: v }, 'Blur strength') }).el : null,
      field('Sharpening', select({ options: [{ value: 'auto', label: 'Automatic' }, { value: '0', label: 'Off' }, { value: '0.15', label: 'Light' }, { value: '0.35', label: 'Medium' }, { value: '0.6', label: 'Strong' }], value: s.sharpen == null ? 'auto' : String(s.sharpen), onChange: (v) => set({ sharpen: v === 'auto' ? undefined : +v }, 'Sharpening') })),
      timed ? field('A day lasts', num({ value: s.dayMinutes || 0, min: 0, max: 600, step: 1, width: 64, onChange: (v) => set({ dayMinutes: v || undefined }, 'Day length') }), { hint: 'minutes while playing (0: the sun stays put)' }) : null,
      h('div.row', button({ icon: 'gauge', label: 'Check performance', size: 'sm', onClick: () => showPerformance() })),
      h('div.small.muted', 'Press Play to see the finished look. On slower computers, Automatic quality turns effects down to keep the game smooth.'));
    const controls = controlsSection(doc, { sec, set, previewFamily: ctlPreview, onPreview: (f) => { ctlPreview = f; } });
    return [dims, levelsSection(doc, sec), graphics, controls, sec('Game', slider({ label: 'Gravity', min: 0, max: 30, step: 0.5, value: -(s.gravity ?? -9.81), onChange: (v) => set({ gravity: -v }) }).el,
      h('div.se-grid2', field('Lives', num({ value: s.lives || 0, min: 0, max: 99, step: 1, title: '0 = no lives: the first catch ends the game (or goes back to a checkpoint)', onChange: (v) => set({ lives: v > 0 ? Math.round(v) : undefined }, 'Lives') })),
        field('Time limit (s)', num({ value: s.timeLimit || 0, min: 0, max: 3600, step: 5, title: '0 = no time limit', onChange: (v) => set({ timeLimit: v > 0 ? v : undefined }, 'Time limit') }))),
      h('label.row.small', toggle({ value: !!s.winWhenCollected, onChange: (v) => set({ winWhenCollected: v || undefined }, 'Win when collected') }), 'Win when everything is collected'),
      h('label.row.small', toggle({ value: !!s.saveBest, onChange: (v) => set({ saveBest: v || undefined }, 'Remember the best score') }), 'Remember the best score'),
      (() => { const n = Object.keys(readGameSave()).length; return h('div.row', h('span.small.muted', { style: 'flex:1' }, n ? `Saved progress from testing: ${n} ${n === 1 ? 'value' : 'values'}` : 'No saved progress yet'), button({ label: 'Clear', icon: 'trash-2', size: 'sm', variant: 'ghost', disabled: !n, title: 'Forget what game.save and the best score kept while testing', onClick: () => { clearGameSave(); toast('Saved progress cleared'); E.refreshPanel(); } })); })(),
      field('Player name', textInput({ value: s.playerName || settings.get('net.name') || 'Player', onChange: (v) => set({ playerName: v.trim() || 'Player' }) })),
      field('Multiplayer server', textInput({ value: s.relayUrl || '', placeholder: 'ws://192.168.1.20:7777/ws (for exported games)', onChange: (v) => set({ relayUrl: v.trim() }) })),
      h('div.small.muted', 'Inside Enterprise, multiplayer uses Settings → Multiplayer. Exported games connect to the server above. Start one on your network in Enterprise Server → Multiplayer.'))];
  }

  /* ---------- Toolbar ---------- */
  let playBtn, play2Btn;
  const E = createSceneEditor(ctx, {
    mode: 'engine', bottom,
    toolbarItems: () => [sep(), button({ icon: 'layout-template', label: 'Templates', title: 'Start from a game template', size: 'sm', variant: 'ghost', cls: 'se-tb-minor', onClick: () => E.templatePicker() })],
    toolbarRight: () => [iconBtn('download', 'Export game', (e) => dropdown(e.currentTarget, exportMenu(), { alignRight: true, minWidth: 270 }), { size: 'sm' }),
      (play2Btn = button({ icon: 'users', title: 'Play with 2 players (split screen)', size: 'sm', variant: 'ghost', onClick: () => (playing ? stop() : play({ players: 2 })) })),
      (playBtn = button({ icon: 'play', label: 'Play', size: 'sm', variant: 'primary', kbd: 'F5', title: 'Play the game', onClick: () => (playing ? stop() : play()) }))],
    objectSections, sceneSections,
    onSelect: () => renderBottom(),
    onMode: () => L?.syncTools(), onSnap: () => L?.syncSnap(), onSpace: () => L?.syncSpace(), onNavSpeed: () => L?.syncSpeed(),
    keyGuard: (e) => { if (e.key === 'F5' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) { e.preventDefault(); playing ? stop() : play(); return true; } if (playing && e.key === 'Escape') { stop(); return true; } if (L?.key(e)) return true; return !!playing; },
  });
  const view = E.el.querySelector('.se-view');
  const assets = createAssetsPanel(ctx, E, { showScript: (r, id) => { E.select(r.id); activeScript = id; showPane('script'); }, showBlocks: (r) => { E.select(r.id); showPane('blocks'); } });
  assets.attachDrop(view);
  L = createLayouts({ E, settings, tabsSlot, bottomHead, assets, toast, getTab: () => bottomTab, setTab: (t) => { bottomTab = t; }, renderBottom,
    play: (o) => play(o), stop: () => stop(), togglePlay: () => (playing ? stop() : play()), togglePause: () => togglePause(), step: () => stepFrame(), isPlaying: () => !!playing, isPaused: () => !!playing?.paused, exportMenu: () => exportMenu() });
  L.apply();

  /* ---------- Play ---------- */
  /* ---------- Levels: scenes joined in order (settings.next), and a title screen on the first ---------- */
  const sceneById = (id) => (id ? (E.scenes || []).find((s) => s.id === id) || null : null);
  const prevLevel = (d) => (E.scenes || []).find((s) => s !== d && s.settings?.next === d.id) || null;
  function firstLevel(d) { const seen = new Set([d.id]); let f = d; for (let p = prevLevel(f); p && !seen.has(p.id); p = prevLevel(p)) { seen.add(p.id); f = p; } return f; }
  function levelChain(d) { const out = []; const seen = new Set(); for (let x = firstLevel(d); x && !seen.has(x.id); x = sceneById(x.settings?.next)) { seen.add(x.id); out.push(x); } return out; }
  /** The scenes a game can reach: its levels, and scenes named by a Goal, a "Go to scene" block or game.goTo('…') in a script. */
  function reachableScenes(start) {
    const chain = levelChain(start); const found = new Map([[start.id, start], ...chain.map((d) => [d.id, d])]); const queue = [...found.values()];
    const byName = (n) => { const w = String(n || '').trim().toLowerCase(); return (E.scenes || []).find((s) => (s.name || '').trim().toLowerCase() === w) || null; };
    while (queue.length) {
      const d = queue.shift(); const names = [];
      for (const r of d.objects || []) {
        for (const b of r.behaviors || []) if (b.type === 'goal' && String(b.scene || '').trim()) names.push(b.scene);
        for (const nd of r.graph?.nodes || []) if (nd.type === 'game.goTo') names.push(nd.values?.scene ?? 'Level 2');
        for (const sc of r.scripts || []) for (const m of String(sc.code || '').matchAll(/goTo\(\s*(['"`])([^'"`\n]{1,80})\1/g)) names.push(m[2]);
      }
      for (const n of names) { const s = byName(n); if (s && !found.has(s.id)) { found.set(s.id, s); queue.push(s); } }
    }
    return { levels: chain, scenes: [...found.values()] };
  }
  /** What a game needs besides the scene it starts in: its levels, the scenes it can go to and (starting from the first level) its title screen. */
  function gamePack(start) {
    const { levels, scenes } = reachableScenes(start); const first = levels[0];
    return { levels: levels.length > 1 ? levels.map((d) => compiledScene(d)) : null, scenes: scenes.filter((d) => d !== start).map((d) => compiledScene(d)), titleScreen: start === first && first.settings?.title?.on ? first.settings.title : null };
  }
  function nextLevelName(name) {
    const names = new Set((E.scenes || []).map((s) => s.name)); const m = /^(.*?)(\d+)\s*$/.exec(name || '');
    const base = m ? m[1] : (name || 'Level') + ' '; let n = m ? +m[2] + 1 : 2; while (names.has(base + n)) n++; return base + n;
  }
  /** Adds a level after `after`: a copy of it, an empty one (with its player and look), or a scene made before. */
  function addLevel(after, how = 'copy', name = '') {
    const scenes = E.scenes; let lv;
    if (how === 'copy') { lv = JSON.parse(JSON.stringify(after)); lv.id = 'scn_' + Math.random().toString(36).slice(2, 10); lv.name = nextLevelName(after.name); delete lv.thumb; delete lv.settings.title; delete lv.settings.next; }
    else if (how === 'empty') {
      lv = newScene(nextLevelName(after.name));
      for (const k of ['game2d', 'env', 'background', 'controls', 'quality', 'look', 'vignette', 'gravity', 'fog', 'timeOfDay', 'lives']) if (after.settings?.[k] !== undefined) lv.settings[k] = JSON.parse(JSON.stringify(after.settings[k]));
      const players = (after.objects || []).filter((r) => !r.parent && (r.behaviors || []).some((b) => ['player', 'topdown', 'player2d', 'car'].includes(b.type)));
      for (const r of players) { const c = JSON.parse(JSON.stringify(r)); c.id = 'obj_' + Math.random().toString(36).slice(2, 10); lv.objects.push(c); }
      if (lv.settings.game2d?.on) flatGround(lv);
      if (after.camera) lv.camera = JSON.parse(JSON.stringify(after.camera));
    } else {
      lv = how; const prev = prevLevel(lv); // a scene made before: out of wherever it was, into this game
      if (prev) { if (lv.settings.next && lv.settings.next !== prev.id) prev.settings.next = lv.settings.next; else delete prev.settings.next; }
      delete lv.settings.next;
    }
    lv.settings ||= {}; if (name && String(name).trim()) lv.name = String(name).trim().slice(0, 60);
    if (after.settings?.next && after.settings.next !== lv.id) lv.settings.next = after.settings.next;
    if (how === 'copy' || how === 'empty') scenes.splice(Math.max(0, scenes.indexOf(after)) + 1, 0, lv);
    const link = () => { after.settings.next = lv.id; };
    if (after === E.doc) E.edit('Add a level', link); else link();
    project.touch('scenes'); E.openScene(lv.id);
    toast(`“${lv.name}” comes after “${after.name}”: reaching a Goal there brings the player here.`, { ms: 4200 });
    return lv;
  }
  /** Takes a scene out of the game's levels (the scene itself stays in the project). */
  function unlinkLevel(d) {
    const prev = prevLevel(d); const next = d.settings?.next;
    const fix = (x, v) => { const apply = () => { if (v) x.settings.next = v; else delete x.settings.next; }; if (x === E.doc) E.edit('Levels', apply); else apply(); };
    if (prev) fix(prev, next); if (next) fix(d, null); project.touch('scenes'); E.refresh();
  }
  function setTitle(first, o) {
    const t = { ...(first.settings.title || {}), ...o }; for (const k of Object.keys(t)) if (t[k] === undefined || t[k] === '') delete t[k];
    const apply = () => { if (Object.keys(t).length) first.settings.title = t; else delete first.settings.title; };
    if (first === E.doc) E.edit('Title screen', apply); else { apply(); project.touch('scenes'); } E.refresh();
  }
  function levelsSection(doc, sec) {
    const chain = levelChain(doc); const first = chain[0] || doc; const t = first.settings?.title || {};
    const others = (E.scenes || []).filter((s) => !chain.includes(s));
    const menu = [{ label: 'A copy of this level', icon: 'copy', onClick: () => addLevel(doc, 'copy') }, { label: 'An empty level (with the player)', icon: 'file-plus', onClick: () => addLevel(doc, 'empty') },
      ...(others.length ? ['-', { header: 'A scene you made before' }, ...others.map((s) => ({ label: s.name || 'Scene', icon: 'box', onClick: () => addLevel(doc, s) }))] : [])];
    return sec('Levels',
      chain.length > 1 ? h('div.en-lvs', chain.map((d, i) => h('div.en-lv' + (d === doc ? '.on' : ''), h('span.en-lv-n', String(i + 1)), h('span.en-lv-name', { title: d.name }, d.name || 'Scene'),
        d === doc ? h('span.small.muted', 'open') : iconBtn('folder-open', `Open “${d.name}”`, () => E.openScene(d.id), { size: 'sm' }),
        iconBtn('unlink', 'Take it out of the levels (the scene stays in the project)', () => unlinkLevel(d), { size: 'sm' }))))
        : h('div.small.muted', 'One level so far. Add the next one, and reaching a Goal takes the player there.'),
      h('div.row', button({ label: 'Add the next level', icon: 'plus', size: 'sm', onClick: (e) => dropdown(e.currentTarget, menu, { minWidth: 240 }) })),
      h('label.row.small', toggle({ value: !!t.on, onChange: (v) => setTitle(first, { on: v || undefined }) }), chain.length > 1 && first !== doc ? `Title screen before “${first.name}”` : 'Title screen when the game starts'),
      t.on ? field('Title', textInput({ value: t.text || first.name || '', onChange: (v) => setTitle(first, { text: v.trim() || undefined }) })) : null,
      t.on ? field('Subtitle', textInput({ value: t.subtitle || '', placeholder: 'A line under the title', onChange: (v) => setTitle(first, { subtitle: v.trim() || undefined }) })) : null,
      h('div.small.muted', chain.length > 1 ? 'A Goal leads to the next level; on the last one the player wins. The score, lives and game.state carry on, and keys stay in their level. Play starts from the open level; a saved game starts from the first.' : 'Scripts and blocks can also open any scene by name: game.goTo(\'Boss room\').'));
  }
  function compiledScene(d = E.doc) {
    const doc = JSON.parse(JSON.stringify(d));
    for (const r of doc.objects) { if (r.graph?.nodes?.length) { const c = compileGraph(r.graph); r.graphCode = c.empty ? null : c.code; } delete r.graph; }
    doc.settings = { ...doc.settings, playerName: doc.settings.playerName || settings.get('net.name') || 'Player' }; delete doc.thumb;
    return doc;
  }
  async function play({ players = 1 } = {}) {
    if (playing) stop(); if (!E.doc) return; E.timeline?.pause(); if (L && L.workspace !== 'view') L.setWorkspace('view'); // the game shows where the 3D view is
    const busy = toast('Starting your game…', { ms: 0 });
    let html; try { html = await gameHTML(compiledScene(), { ...gamePack(E.doc), assets: project.assets.list().concat((project.current.assets || []).filter((a) => a.internal)), getBlob: (id) => project.assets.blob(id), bridge: true, save: readGameSave(), prefs: readPlayerPrefs() }); } catch (e) { busy(); toast('Could not start: ' + e.message, { kind: 'error' }); return; }
    busy(); logs = []; log('info', `▶ ${E.doc.name} started${players > 1 ? ' with 2 players' : ''}`);
    const wrap = h('div.en-play'); const stats = h('div.en-stats');
    const frames = Array.from({ length: players }, (_, i) => { const f = document.createElement('iframe'); f.setAttribute('sandbox', 'allow-scripts allow-pointer-lock'); f.setAttribute('allow', 'fullscreen; gamepad; autoplay'); f.title = 'Game' + (players > 1 ? ' player ' + (i + 1) : ''); f.srcdoc = html; wrap.append(f); return f; });
    let shapes = false; const shapesBtn = button({ icon: 'scan', title: 'Show collision shapes (what the physics sees)', size: 'sm', onClick: () => { shapes = !shapes; shapesBtn.classList.toggle('active', shapes); frames.forEach((f) => post(f, { type: 'debug', physics: shapes })); } });
    const qualityPick = select({ title: 'Graphics quality for this test', cls: 'en-quality', options: [{ value: 'auto', label: 'Graphics: Automatic' }, ...QUALITY_ORDER.map((k) => ({ value: k, label: 'Graphics: ' + QUALITY[k].label }))], value: E.doc.settings?.quality || 'auto', onChange: (v) => frames.forEach((f) => post(f, { type: 'quality', value: v })) });
    const pauseBtn = button({ icon: 'pause', label: 'Pause', title: 'Pause or resume the game', size: 'sm', onClick: () => togglePause() });
    const bar = h('div.en-playbar', button({ icon: 'rotate-ccw', label: 'Restart', size: 'sm', onClick: () => { frames.forEach((f) => post(f, { type: 'restart' })); if (playing?.paused) { playing.paused = false; syncPause(); } } }), pauseBtn, shapesBtn, qualityPick, button({ icon: 'maximize', title: 'Full screen', size: 'sm', onClick: () => wrap.requestFullscreen?.() }), button({ icon: 'square', label: 'Stop', size: 'sm', onClick: () => stop() }));
    view.append(wrap, bar, stats);
    const nets = new Map(); // frame -> hub
    const onMsg = async (e) => {
      const f = frames.find((x) => x.contentWindow === e.source); if (!f || !e.data?.__enterprise) return; const m = e.data;
      if (m.type === 'log') log(m.level === 'error' ? 'error' : 'info', String(m.text).slice(0, 4000), m.stack ? String(m.stack).slice(0, 2000) : '');
      else if (m.type === 'stats' && f === frames[0] && (trackRun(m), true)) stats.textContent = `${m.fps} fps · ${m.entities} objects` + (m.calls ? ` · ${m.calls} draw calls, ${fmtCount(m.triangles)} triangles` : '') + (m.physics?.bodies ? ` · physics ${m.physics.awake}/${m.physics.bodies} moving, ${(+m.physics.ms || 0).toFixed(1)} ms` : '') + (m.quality ? ` · ${QUALITY[m.quality]?.label.replace(/ \(.*\)/, '') || m.quality} quality` + (m.scale && m.scale < 1 ? ` at ${Math.round(m.scale * 100)}% sharpness` : '') : '');
      else if (m.type === 'ready') { if (players > 1) post(f, { type: 'input', player: frames.indexOf(f), players }); if (f === frames[0]) f.focus(); }
      else if (m.type === 'prefs' && m.data && typeof m.data === 'object') writePlayerPrefs(m.data);
      else if (m.type === 'stop') stop();
      else if (m.type === 'key') { // the editor's play keys, pressed while the game had the keyboard
        const ev = { key: String(m.key || ''), code: String(m.code || ''), ctrlKey: !!m.ctrl, metaKey: !!m.meta, shiftKey: !!m.shift, altKey: !!m.alt, preventDefault() { } };
        if (ev.key === 'F5' || (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey))) stop(); else L?.playKey(ev);
      }
      else if (m.type === 'save' && m.data && typeof m.data === 'object') writeGameSave(m.data);
      else if (m.type === 'net' && m.op === 'join' && !nets.has(f)) {
        try {
          const hub = await platform.net.join('game-' + String(m.room).slice(0, 80), { name: String(m.name || 'Player').slice(0, 40) }); nets.set(f, hub);
          hub.on((data, from) => post(f, { type: 'net', op: 'msg', data, from }));
          hub.onPeers((peers) => post(f, { type: 'net', op: 'peers', id: hub.id, peers: peers.map((p) => ({ id: p.id, name: p.name, me: p.me })) }));
          log('info', `Multiplayer: joined room using ${hub.kind === 'relay' ? 'your relay server' : hub.kind === 'service' ? 'this computer' : 'this device only'}`);
        } catch (err) { log('error', 'Multiplayer could not connect: ' + err.message); }
      } else if (m.type === 'net' && m.op === 'send') { const hub = nets.get(f); if (hub && m.data && typeof m.data.type === 'string') hub.send(m.data); }
    };
    window.addEventListener('message', onMsg);
    playing = { wrap, bar, stats, frames, nets, onMsg, paused: false, pauseBtn };
    playBtn.querySelector('span').textContent = 'Stop'; playBtn.querySelector('svg')?.replaceWith(icon('square', 16)); play2Btn.disabled = true; L?.syncPlay();
    frames[0].focus(); renderBottom();
  }
  function post(f, m) { f.contentWindow?.postMessage({ __enterprise: true, ...m }, '*'); }
  function togglePause() { if (!playing) return; playing.paused = !playing.paused; for (const f of playing.frames) post(f, { type: playing.paused ? 'pause' : 'resume' }); syncPause(); }
  function stepFrame() { if (!playing) return; playing.paused = true; for (const f of playing.frames) post(f, { type: 'step' }); syncPause(); }
  function syncPause() { const p = playing; if (p?.pauseBtn) { p.pauseBtn.querySelector('span').textContent = p.paused ? 'Resume' : 'Pause'; p.pauseBtn.querySelector('svg')?.replaceWith(icon(p.paused ? 'play' : 'pause', 16)); p.pauseBtn.classList.toggle('active', p.paused); } L?.syncPlay(); }
  /* Saved progress while testing (game.save, the best score): kept on this computer for each project and scene. */
  const saveKey = () => 'enterprise.gameSave.' + (project.current?.id || 'project') + '.' + (E.doc?.id || 'scene');
  function readGameSave() { try { const v = JSON.parse(localStorage.getItem(saveKey()) || '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch { return {}; } }
  function writeGameSave(data) { try { const json = JSON.stringify(data); if (json.length <= 200000) localStorage.setItem(saveKey(), json); } catch { /* storage full: keep playing */ } }
  function clearGameSave() { try { localStorage.removeItem(saveKey()); } catch { } }
  /* The tester's own settings in games (controls, look speed, controller setups, graphics): kept for every game on this computer. */
  function readPlayerPrefs() { try { const v = JSON.parse(localStorage.getItem('enterprise.engine.playerPrefs') || '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch { return {}; } }
  function writePlayerPrefs(data) { try { const json = JSON.stringify(data); if (json.length <= 100000) localStorage.setItem('enterprise.engine.playerPrefs', json); } catch { /* storage full */ } }
  function stop() {
    if (!playing) return; const p = playing; playing = null;
    window.removeEventListener('message', p.onMsg); for (const hub of p.nets.values()) try { hub.leave(); } catch { }
    p.wrap.remove(); p.bar.remove(); p.stats.remove(); log('info', '■ Stopped');
    playBtn.querySelector('span').textContent = 'Play'; playBtn.querySelector('svg')?.replaceWith(icon('play', 16)); play2Btn.disabled = false; L?.syncPlay();
    E.vp.request(); renderBottom(); E.refreshPanel?.(); // shows saved progress from the test
  }

  /* ---------- Export ---------- */
  async function exportHTML() { const first = firstLevel(E.doc); const doc = compiledScene(first); const html = await gameHTML(doc, { ...gamePack(first), assets: project.assets.list(), getBlob: (id) => project.assets.blob(id), bridge: false }); return { doc, html }; }
  function exportMenu() {
    return [{ header: 'Share your game' },
      { label: 'Save as a web game (.html)', icon: 'globe', hint: 'one file, runs in any browser', onClick: async () => { const { doc, html } = await exportHTML(); await platform.download(new Blob([html], { type: 'text/html' }), doc.name.replace(/[^\w\- ]+/g, '') + '.html'); toast('Saved. Double-click the file to play, or upload it to any website.', { kind: 'ok', ms: 4000 }); } },
      { label: 'Host on my network…', icon: 'wifi', disabled: !platform.service, hint: platform.service ? 'friends on your Wi-Fi can play' : 'needs the desktop app', onClick: hostGame },
      { label: 'Send to Enterprise Server', icon: 'server', disabled: !platform.service, onClick: async () => { const { doc, html } = await exportHTML(); shell.send('server', { kind: 'host', name: doc.name, files: { 'index.html': html } }); } },
      '-', { label: 'Export the scene as a 3D model (GLB)', icon: 'package', onClick: () => E.exportModel('glb') }];
  }
  async function hostGame() {
    const { doc, html } = await exportHTML();
    try {
      const r = await platform.api('/api/host/start', { name: doc.name, files: { 'index.html': html }, lan: true });
      const urls = [r.url, ...(r.lanUrls || [])];
      modal({ title: 'Your game is online on this network', width: 520, body: h('div.stack', h('div.muted', 'Anyone on the same Wi-Fi can open one of these addresses in a browser:'), ...urls.map((u) => h('div.row', h('code', { style: 'flex:1;font-size:13px' }, u), iconBtn('copy', 'Copy', () => navigator.clipboard?.writeText(u), { size: 'sm' }), iconBtn('external-link', 'Open', () => platform.openExternal(u), { size: 'sm' }))), h('div.small.muted', 'For multiplayer between devices, also start the relay in Enterprise Server → Multiplayer and put its address in the Game settings of this scene. Stop hosting in Enterprise Server.')), actions: [{ label: 'Done', primary: true }] });
    } catch (e) { toast('Could not host: ' + e.message, { kind: 'error' }); }
  }

  /* ---------- AI tools ---------- */
  const T = (name, title, description, properties, run, required = []) => ({ name, title, description, parameters: { type: 'object', properties, required }, run, mutates: true, summarize: (a) => [a.object, a.behavior || a.name || a.body].filter(Boolean).join(' · '), preview: name === 'set_script' ? (a) => h('div.stack', h('div.small.muted', `Script “${a.name || 'Script'}” on ${a.object}`), h('pre', { style: 'max-height:260px;overflow:auto;font:12px/1.5 var(--mono);background:var(--bg-3);padding:8px;border-radius:6px;white-space:pre-wrap' }, a.code || '')) : undefined });
  function engineTools() {
    return [
      { name: 'set_editor_layout', title: 'Change the editor layout', description: 'Arrange the Enterprise Engine editor like another engine the person knows: enterprise (the usual layout), unity (Unity-style), unreal (Unreal-style) or godot (Godot-style). Each brings that engine\'s panel places, camera controls and shortcuts. Only when the person asks for it.',
        parameters: { type: 'object', properties: { layout: { type: 'string', enum: ['enterprise', 'unity', 'unreal', 'godot'] } }, required: ['layout'] }, mutates: false, summarize: (a) => a.layout,
        run: async ({ layout }) => { if (!['enterprise', 'unity', 'unreal', 'godot'].includes(layout)) return { error: 'Use enterprise, unity, unreal or godot' }; L.set(layout); return { ok: true, layout, note: L.id !== layout ? 'Saved; this screen is too small, so the phone layout stays until a bigger screen.' : undefined }; } },
      T('set_model_animation', 'Set up a model\'s animations', 'For an imported model with animation clips: which clip plays when the game starts (start: a clip name, "first" or "none"), loop, speed, and animateByMovement: true to add "Animate as it moves" (idle, walk, run, jump, fall picked from how it moves; clip names are guessed, or give idle/walk/run/jump/fall). Returns the model\'s clip names. Use list_clips first when unsure of the names.',
        { object: { type: 'string' }, start: { type: 'string' }, loop: { type: 'boolean' }, speed: { type: 'number' }, animateByMovement: { type: 'boolean' }, idle: { type: 'string' }, walk: { type: 'string' }, run: { type: 'string' }, jump: { type: 'string' }, fall: { type: 'string' } },
        async (a) => {
          const r = E.findRec(a.object); if (!r) return { error: 'No object named ' + a.object }; if (r.type !== 'model') return { error: `${r.name} is not an imported model (characters animate by themselves)` };
          const names = (E.vp.objects.get(r.id)?.userData.animations || []).map((c) => c.name); if (!names.length) return { error: `${r.name} has no animation clips. Add some from a file made for the same skeleton (Animation clips ▸ Add animations).` };
          const bad = ['start', 'idle', 'walk', 'run', 'jump', 'fall'].filter((k) => a[k] && !['first', 'none'].includes(k === 'start' ? a[k] : '') && !names.includes(a[k])); if (bad.length) return { error: `No clip named ${bad.map((k) => a[k]).join(', ')}. Clips: ${names.join(', ')}` };
          E.edit('AI: model animation', () => {
            const c = { ...(r.clips || {}) }; if (a.start) c.play = a.start === 'first' ? 0 : a.start === 'none' ? '' : a.start; if (typeof a.loop === 'boolean') c.loop = a.loop; if (a.speed > 0) c.speed = a.speed; r.clips = c;
            if (a.animateByMovement === false) r.behaviors = (r.behaviors || []).filter((b) => b.type !== 'animator');
            else if (a.animateByMovement || ['idle', 'walk', 'run', 'jump', 'fall'].some((k) => a[k])) {
              const old = (r.behaviors || []).find((b) => b.type === 'animator') || { type: 'animator', ...BEHAVIORS.animator.params };
              const b = { ...old }; for (const k of ['idle', 'walk', 'run', 'jump', 'fall']) b[k] = a[k] || b[k] || guessClip(names, k);
              r.behaviors = [...(r.behaviors || []).filter((x) => x.type !== 'animator'), b];
            }
          });
          return { ok: true, clips: names };
        }, ['object']),
      { name: 'list_clips', title: 'List a model\'s animations', description: 'The animation clips an imported model has (names and lengths in seconds), including ones borrowed from other files.', parameters: { type: 'object', properties: { object: { type: 'string' } }, required: ['object'] }, mutates: false, summarize: (a) => a.object,
        run: async ({ object }) => { const r = E.findRec(object); if (!r) return { error: 'No object named ' + object }; const o = E.vp.objects.get(r.id); if (r.type !== 'model') return { error: `${r.name} is not an imported model` }; if (!o?.userData.modelLoaded) return { error: 'The model is still loading; try again in a moment' }; return { clips: (o.userData.animations || []).map((c) => ({ name: c.name, seconds: Math.round(c.duration * 100) / 100 })) }; } },
      T('add_behavior', 'Add a behavior', `Give an object a ready-made behavior (no code). behavior: ${Object.keys(BEHAVIORS).join(', ')}. params override defaults, e.g. {"speed": 8}. Linking: switch {target: object name(s), press: step|touch|click, action: toggle|on|off|hold} and teleporter {target: object name}; a key {name} opens a door {key} with the same name (door.key empty = only switches open it). health {health, whenOut: auto|respawn|over|destroy}; enemy {speed, range, damage, health, points, stomp}; powerup {kind: heal|life|speed|jump|shield|points}; breakable {strength}; explosive {radius, force, damage}; crumble {delay, comesBack}.`, { object: { type: 'string' }, behavior: { type: 'string' }, params: { type: 'object' } },
        async ({ object, behavior, params }) => { const r = E.findRec(object); if (!r) return { error: 'No object named ' + object }; if (!BEHAVIORS[behavior]) return { error: 'Unknown behavior. Options: ' + Object.keys(BEHAVIORS).join(', ') }; E.edit('AI: add behavior', () => { r.behaviors = [...(r.behaviors || []).filter((b) => b.type !== behavior), { type: behavior, ...BEHAVIORS[behavior].params, ...(params || {}) }]; }); return { ok: true }; }, ['object', 'behavior']),
      T('remove_behavior', 'Remove a behavior', 'Remove a behavior from an object.', { object: { type: 'string' }, behavior: { type: 'string' } }, async ({ object, behavior }) => { const r = E.findRec(object); if (!r) return { error: 'Not found' }; E.edit('AI: remove behavior', () => { r.behaviors = (r.behaviors || []).filter((b) => b.type !== behavior); }); return { ok: true }; }, ['object', 'behavior']),
      T('set_script', 'Write a script', 'Create or replace a JavaScript script on an object. Use only the Enterprise Engine scripting API from your instructions (start, update(dt), onCollision(other), …). name defaults to "Script".', { object: { type: 'string' }, name: { type: 'string' }, code: { type: 'string' } },
        async ({ object, name = 'Script', code }) => {
          const r = E.findRec(object); if (!r) return { error: 'No object named ' + object };
          try { new Function('self', 'scene', 'input', 'time', 'ui', 'audio', 'camera', 'game', 'net', 'THREE', 'vec3', 'random', 'log', 'wait', 'every', 'after', String(code)); } catch (e) { return { error: 'The code has a syntax error: ' + e.message }; } // eslint-disable-line no-new-func
          let s; E.edit('AI: script', () => { r.scripts ||= []; s = r.scripts.find((x) => x.name === name); if (s) s.code = code; else { s = { id: 'scr_' + Math.random().toString(36).slice(2, 8), name, code }; r.scripts.push(s); } });
          E.select(r.id); activeScript = s.id; showPane('script'); return { ok: true };
        }, ['object', 'code']),
      T('set_controls', 'Controls', 'Set how players control the game. Controllers of every brand (Xbox, PlayStation, Nintendo and others) work on their own, and each player sees their own controller’s symbols. Controller buttons go by where they sit, the same on every brand: a = bottom (A, ✕, Nintendo B), b = right, x = left, y = top, lb, rb, lt, rt, start, select, ls, rs (stick presses), up, down, left, right (d-pad). actions: a list of actions to add or change, each { id (jump, run, shoot, reset, turnLeft, turnRight, menu, or a new name such as "use"), label, keys (like ["e"], ["space"], ["mouse0"]), buttons (like ["x"]), touch (true: a button for it on phones and tablets; false: none; leave out for automatic), remove (true: delete one of the game’s own actions) }. Scripts read actions with input.action("use") and input.pressed("use"). pause_menu (on by default: Esc, or Start on a controller, pauses with Resume, Controls and Graphics), nintendo ("position": buttons by where they sit, or "letters": Nintendo A does what Xbox A does), touch_style ("stick" or "dpad"), touch_controls (on-screen controls on phones and tablets), reset (true: back to the usual controls).',
        { actions: { type: 'array', items: { type: 'object' } }, pause_menu: { type: 'boolean' }, nintendo: { type: 'string' }, touch_style: { type: 'string' }, touch_controls: { type: 'boolean' }, reset: { type: 'boolean' } },
        async (a) => {
          const problems = [];
          E.edit('AI: controls', () => {
            const st = (E.doc.settings ||= {}); const c = a.reset ? {} : { ...(st.controls || {}) };
            let list = Array.isArray(c.actions) ? c.actions.map((x) => ({ ...x })) : [];
            for (const x of Array.isArray(a.actions) ? a.actions.slice(0, 24) : []) {
              if (!x || typeof x !== 'object') continue;
              const builtIn = DEFAULT_ACTIONS.find((d) => d.id === x.id);
              const id = builtIn ? builtIn.id : actionId(x.id || x.label || '');
              if (x.remove) { if (builtIn) problems.push(`${id} is built in: give it other keys or buttons instead`); list = list.filter((o) => o.id !== id); continue; }
              const o = list.find((y) => y.id === id) || (list.push({ id }), list[list.length - 1]);
              if (x.label != null) o.label = String(x.label).slice(0, 40);
              if (Array.isArray(x.keys)) o.keys = x.keys.map(normKey).filter(Boolean).slice(0, 4);
              const btns = Array.isArray(x.buttons) ? x.buttons : Array.isArray(x.pad) ? x.pad : null;
              if (btns) { o.pad = btns.map(padButton).filter(Boolean).slice(0, 4); const bad = btns.filter((b) => !padButton(b)); if (bad.length) problems.push(`unknown controller buttons: ${bad.join(', ')}`); }
              if (x.touch != null) o.touch = !!x.touch;
              if (!builtIn && !o.label) o.label = String(x.label || x.id || 'Action').slice(0, 40);
            }
            c.actions = list.length ? list : undefined;
            if (a.pause_menu != null) c.pauseMenu = a.pause_menu ? undefined : false;
            if (a.nintendo != null) c.nintendo = a.nintendo === 'letters' ? 'letters' : undefined;
            if (a.touch_style != null) c.touchStyle = a.touch_style === 'dpad' ? 'dpad' : undefined;
            for (const k of Object.keys(c)) if (c[k] === undefined) delete c[k];
            st.controls = Object.keys(c).length ? c : undefined; if (!st.controls) delete st.controls;
            if (a.touch_controls != null) st.touchControls = a.touch_controls ? undefined : false;
          });
          const c = E.doc.settings.controls || {};
          return { ok: true, problems: problems.length ? problems : undefined, pause_menu: c.pauseMenu !== false, nintendo: c.nintendo || 'position', touch_style: c.touchStyle || 'stick', touch_controls: E.doc.settings.touchControls !== false,
            actions: resolveActions(c).filter((x) => !x.hidden).map((x) => ({ id: x.id, label: x.label, keys: x.keys, buttons: x.pad, ...(x.touch != null ? { touch: x.touch } : {}) })) };
        }),
      T('set_game_rules', 'Game rules', 'Rules for the whole game: lives (0 = none: the first catch ends the game or goes back to a checkpoint), time_limit in seconds (0 = none), win_when_collected (win once every collectible is picked up), gravity in m/s² (9.81 is normal), remember_best_score (keep the best score between plays), touch_controls (on-screen joystick and buttons on phones and tablets; on by default).', { lives: { type: 'number' }, time_limit: { type: 'number' }, win_when_collected: { type: 'boolean' }, remember_best_score: { type: 'boolean' }, touch_controls: { type: 'boolean' }, gravity: { type: 'number' } },
        async (a) => {
          E.edit('AI: game rules', () => { const st = (E.doc.settings ||= {}); if (a.lives != null) st.lives = a.lives > 0 ? Math.round(a.lives) : undefined; if (a.time_limit != null) st.timeLimit = a.time_limit > 0 ? +a.time_limit : undefined; if (a.win_when_collected != null) st.winWhenCollected = a.win_when_collected ? true : undefined; if (a.remember_best_score != null) st.saveBest = a.remember_best_score ? true : undefined; if (a.touch_controls != null) st.touchControls = a.touch_controls ? undefined : false; if (a.gravity != null && isFinite(+a.gravity)) st.gravity = -Math.abs(+a.gravity); });
          const st = E.doc.settings; return { ok: true, lives: st.lives || 0, time_limit: st.timeLimit || 0, win_when_collected: !!st.winWhenCollected, remember_best_score: !!st.saveBest, touch_controls: st.touchControls !== false, gravity: -(st.gravity ?? -9.81) };
        }),
      T('set_2d_mode', '2D or 3D', 'Make the game 2D or 3D. mode: "side" (2D seen from the side, for platformers: things fall down the screen), "top" (2D seen from above, for adventure and maze games: nothing falls) or "3d". In 2D, x runs across the screen and y up it; z is only the layer (0: where the player plays, negative: behind, -10: far background). screen_height: meters shown from the bottom of the screen to the top (default 12; a tile is 1 m). pixel_art: sharp pixels, no smoothing.',
        { mode: { type: 'string', enum: ['side', 'top', '3d'] }, screen_height: { type: 'number' }, pixel_art: { type: 'boolean' } },
        async (a) => {
          const st = E.doc.settings; const g2 = st.game2d || {};
          if (a.mode === '3d') { E.edit('AI: 3D game', () => { if (st.game2d) st.game2d = { ...g2, on: false }; }); return { ok: true, mode: '3d' }; }
          if (!['side', 'top'].includes(a.mode)) return { error: 'mode: side, top or 3d' };
          const first = !st.game2d;
          E.edit('AI: 2D game', () => {
            st.game2d = { ...g2, on: true, view: a.mode, ...(a.screen_height > 0 ? { height: a.screen_height } : {}) }; if (typeof a.pixel_art === 'boolean') { if (a.pixel_art) st.game2d.pixel = true; else delete st.game2d.pixel; }
            if (first) { flatGround(E.doc); if ((st.env || 'studio') === 'studio' && !st.background) Object.assign(st, { env: 'color', background: '#8ecbf0' }); }
          });
          if (first) setTimeout(() => E.frame(null), 30);
          return { ok: true, mode: a.mode, note: 'Build the level with add_sprite and paint_tiles. A Hero sprite is a ready player.' };
        }, ['mode']),
      T('add_sprite', 'Add a 2D sprite', `Add a 2D picture to the game. art: starter art drawn for Enterprise: ${Object.keys(BUILTIN_ART).filter((k) => !BUILTIN_ART[k].tileset).join(', ')}. Each comes with its animations and behaviors: hero is a player that runs and jumps (or walks around, seen from above); slime walks to and fro and is beaten by jumping on it; coin and gem are collected; flag is the goal; heart heals; spikes hurt; crate can be pushed; sky, hills and clouds are background scenery that scrolls slower than the level. Or image: the name of a picture already in the project's assets (columns and rows when it is a sprite sheet). x, y: where its middle goes (y = half its height stands it on ground whose top is at 0). layer: 0 plays with the player, negative is behind it, positive in front. size: [width, height] in meters (a tile is 1 m).`,
        { art: { type: 'string' }, image: { type: 'string' }, name: { type: 'string' }, x: { type: 'number' }, y: { type: 'number' }, layer: { type: 'number' }, size: { type: 'array', items: { type: 'number' } }, columns: { type: 'number' }, rows: { type: 'number' } },
        async (a) => {
          const starter = Object.keys(BUILTIN_ART).filter((k) => !BUILTIN_ART[k].tileset); const o = {};
          if (a.art) { const k = String(a.art).toLowerCase(); if (!starter.includes(k)) return { error: 'Starter art: ' + starter.join(', ') }; o.art = k; }
          else if (a.image) {
            const asset = E.project.assets.list('image').find((x) => x.name === a.image || x.id === a.image || x.name.replace(/\.[^.]+$/, '') === a.image); if (!asset) return { error: `No picture named ${a.image} in the assets` };
            const cols = Math.max(1, a.columns | 0 || 1), rows = Math.max(1, a.rows | 0 || 1); const img = await pictureOf(asset.id, E.project);
            Object.assign(o, { image: asset.id, cols, rows, name: asset.name.replace(/\.[^.]+$/, ''), size: img ? sizeFor(img.width / cols, img.height / rows) : [1, 1] });
          } else return { error: 'Give art (one of the starter pictures) or image (a picture in the assets)' };
          if (a.name) o.name = a.name; if (Array.isArray(a.size) && a.size.length === 2 && a.size.every((v) => v > 0)) o.size = a.size.map(Number);
          const r = newRecord('sprite', o); const sz = r.sprite.size;
          r.position = [Number.isFinite(a.x) ? a.x : r.position[0], Number.isFinite(a.y) ? a.y : r.sprite.parallax != null ? r.position[1] : sz[1] / 2, Number.isFinite(a.layer) ? a.layer : r.position[2]];
          const names = new Set(E.doc.objects.map((x) => x.name)); let nm = r.name || 'Sprite', i = 2; while (names.has(nm)) nm = `${r.name} ${i++}`; r.name = nm;
          E.edit('AI: add sprite', () => { E.doc.objects.push(r); }); E.select(r.id);
          return { ok: true, name: r.name, position: r.position, size: sz, behaviors: (r.behaviors || []).map((b) => b.type), animations: (r.anims || []).map((x) => x.name) };
        }),
      T('paint_tiles', 'Paint tiles', `Paint or clear tiles on a 2D tile map. map: its name (made on the play layer if there is none yet: "Ground" with the starter tiles). Starter tiles: Grass, Dirt, Stone, Bricks, Planks, Sand, Water and Hedge are solid (stood on, bumped into); Bush, Flowers, Meadow (grass seen from above) and Path are scenery. tile: a name, or "none" to clear. rect: {x, y, width, height} in cells, x and y the bottom-left cell; a tile is 1 m and cell (x, y) covers x to x+1 and y to y+1. cells: [[x, y], …] for single tiles. A side-view ground is a rect of Grass with its top row at y -1 (so its top is at 0) and Dirt below. layer: for a new map, 0 plays, -1 is a background (nothing collides with it).`,
        { map: { type: 'string' }, tile: { type: 'string' }, rect: { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' }, width: { type: 'number' }, height: { type: 'number' } } }, cells: { type: 'array', items: { type: 'array', items: { type: 'number' } } }, layer: { type: 'number' } },
        async (a) => {
          let r = a.map ? E.findRec(a.map) : E.doc.objects.find((x) => x.type === 'tilemap' && Math.abs(x.position?.[2] || 0) < 0.25);
          if (r && r.type !== 'tilemap') return { error: `${r.name} is not a tile map` };
          const clear = a.tile == null || ['', 'none', 'clear', 'empty'].includes(String(a.tile).trim().toLowerCase());
          const probe = r?.tilemap || newRecord('tilemap', {}).tilemap; const t = clear ? -1 : tileIndex(probe, a.tile);
          if (!clear && t < 0) { const n = Math.max(1, probe.cols | 0) * Math.max(1, probe.rows | 0); return { error: `No tile called ${a.tile}. Tiles: ${Array.from({ length: n }, (_, i) => tileName(probe, i)).join(', ')}` }; }
          const list = [];
          if (a.rect) { const x0 = Math.round(+a.rect.x || 0), y0 = Math.round(+a.rect.y || 0), w = Math.round(+a.rect.width || 1), hh = Math.round(+a.rect.height || 1); if (w * hh > 40000) return { error: 'At most 40000 tiles at once' }; for (let y = y0; y < y0 + hh; y++) for (let x = x0; x < x0 + w; x++) list.push([x, y]); }
          for (const c of Array.isArray(a.cells) ? a.cells.slice(0, 40000) : []) if (Array.isArray(c) && c.length >= 2) list.push([Math.round(+c[0] || 0), Math.round(+c[1] || 0)]);
          if (!list.length) return { error: 'Give rect or cells' };
          if (!r) r = E.addTilemap({ name: a.map || 'Ground', z: Number.isFinite(a.layer) ? a.layer : 0, paint: false, ...(Number.isFinite(a.layer) && Math.abs(a.layer) >= 0.25 ? { physics: { body: 'none' } } : {}) });
          E.edit('AI: paint tiles', () => { const cells = { ...(r.tilemap.cells || {}) }; for (const [x, y] of list) { const k = `${x},${y}`; if (t < 0) delete cells[k]; else cells[k] = t; } r.tilemap = { ...r.tilemap, cells }; });
          return { ok: true, map: r.name, changed: list.length, tiles: Object.keys(r.tilemap.cells).length, tile: clear ? 'cleared' : tileName(r.tilemap, t) };
        }, ['tile']),
      T('add_level', 'Add a level', 'Add the next level after the open scene and open it. how: "copy" (a copy of this level to change: usually best), "empty" (just the player, the ground and the look) or the name of a scene made before. Reaching a Goal moves the player on to the next level; on the last level the player wins. name: optional.',
        { how: { type: 'string' }, name: { type: 'string' } },
        async (a) => {
          const how = String(a.how || 'copy').trim(); let mode = how.toLowerCase();
          if (!['copy', 'empty'].includes(mode)) { const s = (E.scenes || []).find((x) => (x.name || '').trim().toLowerCase() === mode); if (!s) return { error: `how: copy, empty or a scene's name. Scenes: ${(E.scenes || []).map((x) => x.name).join(', ')}` }; if (levelChain(E.doc).includes(s)) return { error: `“${s.name}” is already one of this game's levels` }; mode = s; }
          const lv = addLevel(E.doc, mode, a.name);
          return { ok: true, level: lv.name, number: levelChain(lv).indexOf(lv) + 1, levels: levelChain(lv).map((d) => d.name), note: 'The new level is open: change it with the other tools. Make sure the level before it has a Goal.' };
        }, []),
      T('set_title_screen', 'Title screen', 'Show a title screen before the game starts (on its first level), with a Play button. on: true or false. title: the big text (default: the scene name). subtitle: a line under it.',
        { on: { type: 'boolean' }, title: { type: 'string' }, subtitle: { type: 'string' } },
        async (a) => {
          const first = firstLevel(E.doc); const o = { on: a.on === false ? undefined : true };
          if (a.title != null) o.text = String(a.title).trim().slice(0, 120) || undefined; if (a.subtitle != null) o.subtitle = String(a.subtitle).trim().slice(0, 200) || undefined;
          setTitle(first, o); return { ok: true, scene: first.name, title: first.settings.title || null };
        }, []),
      T('set_physics', 'Change physics', 'Set how an object collides. body: auto, static (solid scenery), dynamic (falls, tumbles, can be pushed), kinematic (moved by scripts, pushes others), trigger (area, not solid), none. Optional mass, bounciness (0-1), friction (0-1), gravity (scale: 1 normal, 0 floats), shape (auto, box, sphere, capsule, cylinder, hull = wrapped around it, mesh = exact, for scenery), upright (true: never tips over).', { object: { type: 'string' }, body: { type: 'string' }, mass: { type: 'number' }, bounciness: { type: 'number' }, friction: { type: 'number' }, gravity: { type: 'number' }, shape: { type: 'string' }, upright: { type: 'boolean' } },
        async (a) => { const r = E.findRec(a.object); if (!r) return { error: 'Not found' }; E.edit('AI: physics', () => { const p = { ...(r.physics || {}) }; for (const k of ['body', 'mass', 'bounciness', 'friction', 'gravity', 'shape', 'upright']) if (a[k] != null) p[k] = a[k]; r.physics = p; }); return { ok: true }; }, ['object']),
      T('connect_objects', 'Connect with a joint', 'Tie an object to another object or to the world with a physics joint. type: hinge (doors, wheels, flaps; axis x|y|z, optional limits [min, max] in degrees and motor in degrees per second), ball (swings any way), rope (length), spring (length, stiffness, damping), fixed (glued on), slider (axis, limits in meters, motor), or none to remove it. to: the other object name; leave it out to hold it in place in the world. point: center, top, bottom, left, right, front or back of the object. The object is made to fall with physics.', { object: { type: 'string' }, type: { type: 'string' }, to: { type: 'string' }, point: { type: 'string' }, axis: { type: 'string' }, limits: { type: 'array', items: { type: 'number' } }, motor: { type: 'number' }, length: { type: 'number' }, stiffness: { type: 'number' }, damping: { type: 'number' } },
        async (a) => {
          const r = E.findRec(a.object); if (!r) return { error: 'No object named ' + a.object };
          if (a.type === 'none') { E.edit('AI: remove joint', () => { const p = { ...(r.physics || {}) }; delete p.joint; r.physics = p; }); return { ok: true }; }
          if (!['hinge', 'ball', 'rope', 'spring', 'fixed', 'slider'].includes(a.type)) return { error: 'type must be hinge, ball, rope, spring, fixed, slider or none' };
          const other = a.to ? E.findRec(a.to) : null; if (a.to && !other) return { error: 'No object named ' + a.to };
          if (other === r) return { error: 'An object cannot be connected to itself' };
          const j = { type: a.type }; if (other) j.to = other.id;
          for (const k of ['point', 'axis', 'motor', 'length', 'stiffness', 'damping']) if (a[k] != null) j[k] = a[k];
          if (Array.isArray(a.limits) && a.limits.length === 2) j.limits = a.limits.map(Number);
          E.edit('AI: connect', () => { r.physics = { ...(r.physics || {}), body: 'dynamic', joint: j }; });
          return { ok: true };
        }, ['object', 'type']),
      { name: 'play_game', title: 'Play the game', description: 'Start the game so the user can try it. Errors appear in the console.', parameters: { type: 'object', properties: {} }, run: async () => { await play(); return { ok: true, note: 'The game is running. Check the console for errors.' }; } },
    ];
  }

  return {
    el: E.el,
    onShow: () => { E.onShow(); renderBottom(); L.onShow(); }, onHide: () => { stop(); E.onHide(); }, onProject: () => { stop(); E.onProject(); },
    undo: () => E.undo(), redo: () => E.redo(), invertSelection: () => E.invertSelection(),
    editor: E, // the scene editor (selection, objects)
    layout: L, assets, // the editor layout and the Assets panel
    showPane: (tab) => showPane(tab), get playing() { return !!playing; }, togglePause: () => togglePause(), step: () => stepFrame(),
    exportGame: () => exportHTML(), levelNames: () => (E.doc ? levelChain(E.doc).map((d) => d.name) : []), // the whole game as one web page, and the open scene's levels
    acceptFiles: (files) => E.acceptFiles(files),
    receive: async (p) => {
      if (p.kind === 'script' && p.code) { let r = E.selected; if (!r) { r = E.addObject(newRecord('empty', { name: p.name || 'Script holder' }), { ground: false }); } const s = { id: 'scr_' + Math.random().toString(36).slice(2, 8), name: p.name || 'Script', code: p.code }; E.edit('Add script', () => { r.scripts = [...(r.scripts || []), s]; }); E.select(r.id); activeScript = s.id; showPane('script'); }
      else if (p.kind === 'texture' && p.assetId) await E.applyTexture(p.assetId);
      else if (p.kind === 'asset' && p.assetId) { const a = project.assets.get(p.assetId); if (a?.type === 'model') E.addModel(a); else if (a?.type === 'image') await E.applyTexture(a.id); }
    },
    sendTargets: () => [{ app: '3d', label: 'Edit this scene in 3D (render, materials)', run: () => shell.open('3d') }, { app: 'code', label: 'Open the selected script in Code', run: () => { const s = E.selected?.scripts?.find((x) => x.id === activeScript) || E.selected?.scripts?.[0]; if (s) shell.send('code', { kind: 'code', lang: 'js', file: s.name.replace(/\W+/g, '_') + '.js', code: s.code }); else toast('Select an object with a script first.'); } }],
    menus: () => [
      { label: 'Game', items: [{ label: playing ? 'Stop' : 'Play', icon: playing ? 'square' : 'play', shortcut: 'F5', onClick: () => (playing ? stop() : play()) }, { label: 'Play with 2 players (split screen)', icon: 'users', onClick: () => play({ players: 2 }) }, '-', { label: 'New game from template…', icon: 'layout-template', onClick: () => E.templatePicker() }, ...exportMenu().filter((x) => !x?.header)] },
      { label: 'Add', items: E.addMenu() },
      { label: 'Script', items: [{ label: 'New script on selection', icon: 'code', disabled: !E.selected, onClick: () => E.selected && addScript(E.selected) }, { label: 'Use blocks on selection', icon: 'blocks', disabled: !E.selected, onClick: () => showPane('blocks') }, '-', { label: 'Scripting reference', icon: 'book-open', onClick: showReference }] },
      { label: 'View', items: () => [...L.menuItems(), '-', { header: 'Panels' }, ...(L.id === 'godot' ? [{ label: 'FileSystem', icon: 'folder', onClick: () => showPane('assets') }] : []), ...L.tabs().map((t) => ({ label: t.label, icon: t.icon, onClick: () => showPane(t.value) }))] },
    ],
    commands: [
      { id: 'engine.play', title: 'Play the game', icon: 'play', shortcut: 'F5', run: () => (playing ? stop() : play()) },
      { id: 'engine.play2', title: 'Play with 2 players (split screen)', icon: 'users', run: () => play({ players: 2 }) },
      { id: 'engine.templates', title: 'New game from a template', icon: 'layout-template', run: () => E.templatePicker() },
      { id: 'engine.export', title: 'Export game as a web page', icon: 'globe', run: () => exportMenu()[1].onClick() },
      { id: 'engine.reference', title: 'Scripting reference', icon: 'book-open', run: showReference },
      { id: 'engine.assets', title: 'Show the game’s assets', icon: 'folder-open', run: () => showPane('assets') },
      ...L.commands(),
      ...['box', 'sphere', 'capsule', 'plane'].map((k) => ({ id: 'engine.add.' + k, title: 'Add ' + PRIMITIVES[k].label.toLowerCase(), icon: PRIMITIVES[k].icon, run: () => E.addObject(newRecord(k, { physics: { body: 'auto' } })) })),
    ],
    aiPlaceholder: 'Ask for game ideas, behaviors or scripts…',
    aiSuggestions: ['Make the coins bob up and down', 'Add an enemy that chases the player', 'Turn this into a 2D pixel-art platformer', 'Write a script that counts down 60 seconds', 'Why is my player falling through the floor?'],
    aiGuide: `You help people make games in Enterprise Engine. If someone wants the editor to look or work like Unity, Unreal or Godot, use set_editor_layout. For a 2D game (platformer, pixel art, top-down adventure), set_2d_mode first, then paint_tiles for the ground and walls and add_sprite for the hero, coins, enemies, goal and scenery (the starter art already behaves: the hero runs and jumps, slimes can be stomped, coins are collected, the flag wins); in 2D, x is across the screen, y is up it and z is only the layer. For an imported model with animations, list_clips shows its clips and set_model_animation picks what plays (animateByMovement makes a walking character stand, walk, run and jump by itself). Prefer no-code behaviors (add_behavior) when one fits; write scripts (set_script) only when needed, and keep them short and commented for beginners. Use list_objects first. Units are meters, y is up. Physics is real (Rapier): set_physics makes things fall, tumble, float or stay solid; connect_objects makes doors, swings, ropes, springs and chains; the car behavior makes a drivable car out of a box. add_object can add water (things float in it) and particle effects (fire, smoke, sparks, rain, snow, magic…); set_environment sets the time of day, a day/night cycle, the look (color grading, pixel art), haze, sun rays, background blur and graphics quality. Controllers of every brand and on-screen controls on phones work without setup; set_controls changes keys and buttons, adds the game's own actions (scripts read them with input.action) and turns the pause menu on or off. For game rules, use the ready-made pieces before scripts: health (players and enemies can be hurt), checkpoint, key + door (same name), switch (target: what it controls), teleporter, crumble (falls when stepped on), breakable, explosive (chain reactions), enemy (chases, hurts, can be stomped or shot), powerup; set_game_rules sets lives, a time limit and winning when everything is collected. For a game with several levels, add_level adds the next one after the open scene (a copy of the current level is a good start: then change it) and each level needs a Goal to move on (the last level's Goal wins the game); set_title_screen shows a title with a Play button before the first level. Chase and Enemy behaviors find their way around walls by themselves (their \"Finds a way around walls\" setting; turn it off for a straight-line chase); in scripts self.moveTo(target, speed) walks anything to an object, its name or a point around walls, and onArrive(target) runs when it gets there.\n\nScripting API (the only names scripts can use):\n${SCRIPT_API}`,
    getContext: () => { const r = E.selected; const s = r?.scripts?.find((x) => x.id === activeScript) || r?.scripts?.[0]; const errs = logs.filter((l) => l.level === 'error').slice(-5).map((l) => l.text); return `${E.sceneSummary()}${s ? `\n\nOpen script "${s.name}" on ${r.name}:\n\`\`\`js\n${s.code.slice(0, 4000)}\n\`\`\`` : ''}${errs.length ? '\n\nRecent errors:\n' + errs.join('\n') : ''}`; },
    aiTools: () => [...E.baseTools(), ...engineTools()],
  };
}
